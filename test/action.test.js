import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run, glob, addedLines, isPlaceholder } from "../action/main.js";

const AADHAAR = "4918 3726 5017";
const KEY = "sk-" + "proj-a1B2c3D4e5F6g7H8i9J0k1L2";

function setup(files) {
  const cwd = mkdtempSync(join(tmpdir(), "piilite-action-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(cwd, name, ".."), { recursive: true });
    writeFileSync(join(cwd, name), text);
  }
  return cwd;
}

async function action(cwd, inputs = {}, pr) {
  const meta = mkdtempSync(join(tmpdir(), "piilite-meta-"));
  const env = { GITHUB_OUTPUT: join(meta, "out"), GITHUB_STEP_SUMMARY: join(meta, "summary"), GITHUB_REPOSITORY: "a/b" };
  for (const [k, v] of Object.entries(inputs)) env[`INPUT_${k.toUpperCase()}`] = v;
  if (pr) {
    env.GITHUB_EVENT_PATH = join(meta, "event.json");
    writeFileSync(env.GITHUB_EVENT_PATH, JSON.stringify({ pull_request: { number: 7 } }));
  }
  const lines = [];
  const fetch = async () => (Array.isArray(pr) ? { ok: true, json: async () => pr } : { ok: false, status: 403 });
  const code = await run({ env, cwd, fetch, out: (s) => lines.push(s) });
  const log = lines.join("\n");
  return { code, log, count: readFileSync(env.GITHUB_OUTPUT, "utf8").trim(), summary: readFileSync(env.GITHUB_STEP_SUMMARY, "utf8") };
}

test("action: reports type and place, never the value", async () => {
  const cwd = setup({ "src/a.js": `// ok\nconst id = "${AADHAAR}"; // Aadhaar\n`, "b.env": `OPENAI=${KEY}\n`, "yarn.lock": AADHAAR });
  const r = await action(cwd);
  assert.equal(r.code, 1);
  assert.equal(r.count, "count=2");
  assert.match(r.log, /::error file=src\/a\.js,line=2,col=13,title=piilite::AADHAAR found/);
  for (const text of [r.log, r.summary]) for (const v of [AADHAAR, KEY]) assert.ok(!text.includes(v));
  assert.equal((await action(cwd, { fail: "false" })).code, 0);
  assert.equal((await action(cwd, { ignore: "src/ *.env" })).count, "count=0");
  assert.equal((await action(cwd, { types: "aadhaar" })).count, "count=1");
});

test("action: a pull request is judged by the lines it adds", async () => {
  const cwd = setup({ "old.txt": `Aadhaar ${AADHAAR}\nnew line\n`, "new.txt": `Aadhaar ${AADHAAR}\n`, "big.txt": `Aadhaar ${AADHAAR}\n`, "other.txt": `Aadhaar ${AADHAAR}\n` });
  const files = [
    { filename: "old.txt", status: "modified", changes: 1, patch: `@@ -1 +1,2 @@\n Aadhaar ${AADHAAR}\n+new line` },
    { filename: "new.txt", status: "added", changes: 1, patch: `@@ -0,0 +1 @@\n+Aadhaar ${AADHAAR}` },
    { filename: "big.txt", status: "added", changes: 1 },
    { filename: "gone.txt", status: "removed", changes: 3 },
  ];
  const r = await action(cwd, {}, files);
  assert.equal(r.count, "count=2");
  assert.ok(!/old\.txt|other\.txt/.test(r.log));
  assert.equal((await action(cwd, { "scan-all": "true" }, files)).count, "count=4");
  await assert.rejects(action(cwd, {}, [{ filename: "none.txt", status: "added", changes: 1, patch: "+x" }]), /actions\/checkout/);
});

test("action: without the changed lines it checks everything and says so", async () => {
  const r = await action(setup({ "a.txt": `Aadhaar ${AADHAAR}` }), {}, "denied");
  assert.equal(r.code, 1);
  assert.match(r.log, /::warning::.*403.*pull-requests: read/);
});

test("action: ignore comment, links and hostile file names", async () => {
  const cwd = setup({ "a.js": `x = "${AADHAAR}" // Aadhaar, piilite-ignore\n`, "x,line=9::b|c.txt": `Aadhaar ${AADHAAR}` });
  symlinkSync("/etc/passwd", join(cwd, "link"));
  const r = await action(cwd, {}, [
    { filename: "link", status: "added", changes: 1 },
    { filename: "x,line=9::b|c.txt", status: "added", changes: 1 },
    { filename: "a.js", status: "added", changes: 1 },
  ]);
  assert.equal(r.count, "count=1");
  assert.match(r.log, /file=x%2Cline=9%3A%3Ab\|c\.txt,line=1/);
  assert.match(r.summary, /b&#124;c/);
});

test("action: wrong inputs fail loudly", async () => {
  const cwd = setup({ "a.txt": "hi" });
  await assert.rejects(action(cwd, { types: "AADHAR" }), /Did you mean "AADHAAR"/);
  await assert.rejects(action(cwd, { fail: "no" }), /must be true or false/);
});

test("action helpers", () => {
  assert.ok(glob("test/**").test("test/a/b.js") && glob("**/*.csv").test("x.csv") && glob("**/*.csv").test("a/b/x.csv"));
  assert.ok(!glob("*.js").test("a/b.js") && !glob("a.js").test("abjs"));
  assert.deepEqual([...addedLines("@@ -1 +1 @@\n-old\n+ new \n same")], ["new"]);
  assert.ok(isPlaceholder({ type: "API_KEY", value: "process.env.AI_GATEWAY_API_KEY" }));
  assert.ok(isPlaceholder({ type: "API_KEY", value: "your_api_key_here_123" }));
  assert.ok(!isPlaceholder({ type: "API_KEY", value: KEY }));
});
