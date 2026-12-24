import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, symlinkSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Piilite } from "../src/index.js";
import { createHandler } from "../src/mcp.js";

const BIN = fileURLToPath(new URL("../bin/piilite.js", import.meta.url));
const run = (args, options = {}) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8", ...options });

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), "piilite-"));
  t.after(() => rmSync(dir, { recursive: true }));
  mkdirSync(join(dir, "node_modules"));
  writeFileSync(join(dir, "a.log"), "ok\nline two\ncall 9123456780 now\n");
  writeFileSync(join(dir, "clean.txt"), "nothing here\n");
  writeFileSync(join(dir, "node_modules", "x.js"), "9123456780");
  writeFileSync(join(dir, "data.xyz"), Buffer.from([0, 1, 2]));
  return dir;
}

test("cli scan: position, hidden value, exit codes", (t) => {
  const dir = folder(t);
  const r = run(["scan", "."], { cwd: dir });
  assert.equal(r.stdout, "a.log:3:6  PHONE_IN  9*********\n");
  assert.match(r.stderr, /skipped data\.xyz: binary/);
  assert.match(r.stderr, /1 found in 1 file\n/);
  assert.equal(r.status, 0);
  assert.equal(run(["scan", ".", "--fail"], { cwd: dir }).status, 1);
  assert.equal(run(["scan", "clean.txt", "--fail"], { cwd: dir }).status, 0);
  assert.equal(JSON.parse(run(["scan", "a.log", "--json", "--show"], { cwd: dir }).stdout).value, "9123456780");
});

test("cli redact: file and stdin, bad input", (t) => {
  const dir = folder(t);
  assert.equal(run(["redact", "a.log"], { cwd: dir }).stdout, "ok\nline two\ncall [PHONE_IN_1] now\n");
  assert.equal(run(["redact", "--mode", "mask"], { input: "call 9123456780" }).stdout, "call XXXXXX6780");
  assert.equal(run(["redact", "--types", "aadhar"], { input: "x" }).status, 2);
  assert.equal(run(["redact", "missing.txt"], { cwd: dir }).status, 2);
  assert.equal(run(["nope"]).status, 2);
  assert.match(run(["--version"]).stdout, /^\d+\.\d+\.\d+/);
});

test("mcp: read masked, write restored, stay inside the root", (t) => {
  const dir = folder(t);
  const outside = mkdtempSync(join(tmpdir(), "piilite-out-"));
  t.after(() => rmSync(outside, { recursive: true }));
  symlinkSync(outside, join(dir, "link"));
  symlinkSync(join(outside, "new.txt"), join(dir, "broken"));
  const handle = createHandler({ shield: new Piilite(), root: dir });
  const call = (name, args) => handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }).result;
  assert.equal(call("read_redacted_file", { path: "a.log" }).content[0].text, "ok\nline two\ncall [PHONE_IN_1] now\n");
  assert.equal(call("scan_path", {}).content[0].text, "a.log:3:6 PHONE_IN");
  const written = call("write_restored_file", { path: "out/b.txt", text: "number: [PHONE_IN_1]" });
  assert.ok(!JSON.stringify(written).includes("9123456780"));
  assert.equal(readFileSync(join(dir, "out", "b.txt"), "utf8"), "number: 9123456780");
  assert.ok(call("write_restored_file", { path: "a.log", text: "x" }).isError, "no silent overwrite");
  for (const path of ["../x.txt", "/etc/passwd", "link/x.txt", "broken"]) {
    assert.ok(call("write_restored_file", { path, text: "x", overwrite: true }).isError, path);
    assert.ok(call("read_redacted_file", { path }).isError, path);
  }
  assert.ok(!existsSync(join(outside, "new.txt")));
});

test("mcp: protocol over stdio", () => {
  const send = (o) => JSON.stringify({ jsonrpc: "2.0", ...o }) + "\n";
  const r = run(["mcp", "--root", tmpdir()], {
    input:
      send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }) +
      send({ method: "notifications/initialized" }) +
      send({ id: 2, method: "tools/list" }) + "not json\n" + send({ id: 3, method: "nope" }),
  });
  const replies = r.stdout.trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(replies.map((x) => x.id), [1, 2, null, 3]);
  assert.equal(replies[0].result.serverInfo.name, "piilite");
  assert.equal(replies[1].result.tools.length, 4);
  assert.equal(replies[3].error.code, -32601);
});
