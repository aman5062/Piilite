// GitHub Action: reports PII in the lines a pull request adds. The matched values are never printed.
import { appendFileSync, lstatSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { Piilite } from "../src/index.js";
import { listFiles, scanFile } from "../src/cli.js";

// Phone numbers, emails, names and generic passwords are left out: source code is full of look-alikes.
export const DEFAULT_TYPES = [
  "AADHAAR", "AADHAAR_VID", "PAN", "GSTIN", "UPI_ID", "BANK_ACCOUNT", "CREDIT_CARD", "VOTER_ID", "PASSPORT_IN",
  "DRIVING_LICENSE", "ABHA", "API_KEY", "PRIVATE_KEY", "JWT", "BEARER_TOKEN", "CONNECTION_STRING", "URL_CREDENTIALS",
];
const GENERATED = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|Cargo\.lock|poetry\.lock|go\.sum)$|\.min\.(?:js|css)$|\.(?:map|svg)$/;
const MAX_SHOWN = 200;

/** Glob to RegExp: ** crosses folders, * and ? do not. "docs/" means everything inside docs. */
export function glob(pattern) {
  let p = pattern.replace(/^\.?\//, "");
  if (p.endsWith("/")) p += "**";
  const body = p.replace(/\*\*\/|\*\*|\*|\?|[.+^${}()|[\]\\]/g, (t) =>
    t === "**/" ? "(?:.*/)?" : t === "**" ? ".*" : t === "*" ? "[^/]*" : t === "?" ? "[^/]" : `\\${t}`
  );
  return new RegExp(`^${body}$`);
}

/** Lines added by a unified diff patch, as text. */
export function addedLines(patch) {
  return new Set(patch.split("\n").filter((l) => l[0] === "+").map((l) => l.slice(1).trim()));
}

/** `apiKey: process.env.KEY` and `your_api_key_here` are code and examples, not keys. */
export function isPlaceholder({ type, value }) {
  if (type === "API_KEY") return !/\d/.test(value) || /^(?:process|import|os|env|config|secrets)\.|your[_-]?|example|x{6}/i.test(value);
  if (type === "CONNECTION_STRING" || type === "URL_CREDENTIALS") return /\$\{|\$\(|\{\{|@(?:localhost|127\.0\.0\.1)\b/.test(value);
  return false;
}

const words = (s) => (s ?? "").split(/[\s,]+/).filter(Boolean);
const flag = (name, s) => {
  if (!/^(?:true|false)$/i.test(s)) throw new Error(`input "${name}" must be true or false, got "${s}"`);
  return /^true$/i.test(s);
};
const escData = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const escProp = (s) => escData(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
const escCell = (s) => String(s).replace(/[&<>|`\r\n]/g, (c) => `&#${c.charCodeAt(0)};`);

async function changedFiles({ api, repo, number, token, fetch }) {
  const files = [];
  for (let page = 1; page <= 30; page++) {
    const res = await fetch(`${api}/repos/${repo}/pulls/${number}/files?per_page=100&page=${page}`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "piilite-action" },
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const batch = await res.json();
    files.push(...batch);
    if (batch.length < 100) return files;
  }
  throw new Error("more than 3,000 changed files");
}

export async function run({ env = process.env, cwd = process.cwd(), out = (s) => process.stdout.write(s + "\n"), fetch = globalThis.fetch } = {}) {
  const input = (name, fallback = "") => (env[`INPUT_${name.toUpperCase()}`] ?? "").trim() || fallback;
  const fail = flag("fail", input("fail", "true"));
  const scanAll = flag("scan-all", input("scan-all", "false"));
  const types = words(input("types")).map((t) => t.toUpperCase());
  const preset = input("preset");
  const shield = new Piilite({
    skipFakeNumbers: true,
    maxInputSize: Infinity,
    ...(preset ? { preset } : {}),
    ...(types.length ? { types } : preset ? {} : { types: DEFAULT_TYPES }),
  });
  const ignore = words(input("ignore")).map(glob);
  const skip = (file) => GENERATED.test(file) || ignore.some((re) => re.test(file));
  const name = (path) => relative(cwd, path).split(sep).join("/");
  const roots = words(input("paths", ".")).map((p) => resolve(cwd, p));
  const inRoots = (path) => roots.some((r) => path === r || path.startsWith(r.endsWith(sep) ? r : r + sep));

  // file -> added lines, or null for "the whole file"
  let targets = null;
  const event = env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")) : {};
  if (event.pull_request && !scanAll) {
    try {
      const files = await changedFiles({
        api: env.GITHUB_API_URL || "https://api.github.com", repo: env.GITHUB_REPOSITORY, number: event.pull_request.number, token: input("token"), fetch,
      });
      targets = new Map();
      for (const f of files) {
        const path = resolve(cwd, f.filename);
        if (f.status === "removed" || (!f.patch && !f.changes) || !inRoots(path)) continue;
        targets.set(path, f.patch ? addedLines(f.patch) : null);
      }
    } catch (e) {
      out(`::warning::${escData(`piilite could not read the changed lines (${e.message}), so it checked every file. Give the job "pull-requests: read" permission.`)}`);
    }
  }
  if (!targets) {
    targets = new Map();
    for (const root of roots) for (const path of listFiles(root)) targets.set(path, null);
  }

  const found = [];
  let checked = 0;
  for (const [path, added] of targets) {
    const file = name(path);
    if (skip(file)) continue;
    let stat;
    try {
      stat = lstatSync(path);
    } catch {
      throw new Error(`${file} is not in the workspace. Add actions/checkout before this step.`);
    }
    if (!stat.isFile()) continue; // links and submodules
    const result = scanFile(shield, path);
    if (result.skipped) {
      if (result.skipped !== "binary") out(`::warning file=${escProp(file)}::${escData(`piilite did not check this file: larger than 20 MB`)}`);
      continue;
    }
    checked++;
    if (!result.matches.length) continue;
    const lines = readFileSync(path, "utf8").split("\n");
    for (const m of result.matches) {
      const own = lines.slice(m.line - 1, m.line - 1 + m.value.split("\n").length);
      if (isPlaceholder(m) || own.some((l) => l.includes("piilite-ignore"))) continue;
      if (added && !own.some((l) => added.has(l.trim()))) continue;
      found.push({ file, line: m.line, column: m.column, type: m.type });
    }
  }

  const level = fail ? "error" : "warning";
  for (const f of found.slice(0, MAX_SHOWN)) {
    out(`::${level} file=${escProp(f.file)},line=${f.line},col=${f.column},title=piilite::${f.type} found. Remove it, or add "piilite-ignore" in a comment on this line if it is not real.`);
  }
  const headline = found.length ? `${found.length} possible ${found.length === 1 ? "leak" : "leaks"} found` : "No personal data or keys found";
  out(`${headline} in ${checked} file${checked === 1 ? "" : "s"}`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `count=${found.length}\n`);
  if (env.GITHUB_STEP_SUMMARY) {
    const rows = found.slice(0, MAX_SHOWN).map((f) => `| ${escCell(f.file)} | ${f.line} | ${f.type} |`);
    const more = found.length > MAX_SHOWN ? `\n\nShowing the first ${MAX_SHOWN}.` : "";
    appendFileSync(env.GITHUB_STEP_SUMMARY, `### piilite: ${headline}\n\n${rows.length ? `| File | Line | Type |\n|---|---:|---|\n${rows.join("\n")}${more}\n\nValues are not shown. If a key was real, replace it: it stays in the git history.` : `${checked} file${checked === 1 ? "" : "s"} checked.`}\n`);
  }
  return found.length && fail ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().then(
    (code) => (process.exitCode = code),
    (e) => {
      process.stdout.write(`::error::${escData(`piilite: ${e.message}`)}\n`);
      process.exitCode = 1;
    }
  );
}
