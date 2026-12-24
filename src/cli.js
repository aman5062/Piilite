// Command line: piilite scan | redact | mcp
import { readFileSync, readdirSync, statSync, lstatSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { parseArgs } from "node:util";
import { StringDecoder } from "node:string_decoder";
import { Piilite, PII_TYPES } from "./index.js";

const HELP = `piilite - find and mask personal data (Aadhaar, PAN, UPI, phones, names, keys ...)

  piilite scan [paths...]     list PII in files and folders (or stdin)
  piilite redact [file]       print the text with PII replaced (or stdin)
  piilite mcp [--root dir]    MCP server for Claude Code, Cursor and other agents
  piilite types               list every type

Options
  -p, --preset <name>     dpdp, kyc, fintech, pci, healthcare, hr, secrets, gdpr, hipaa, strict, precise
  -t, --types <A,B>       only these types
  -x, --exclude <A,B>     all but these types
  -m, --mode <mode>       redact: placeholder (default), mask, mask-all, remove
      --json              scan: one JSON object per line
      --show              scan: print the real values (default: masked)
      --fail              scan: exit with code 1 when something is found (CI, git hooks)
  -v, --version, -h, --help

Examples
  npx piilite scan ./logs --preset secrets --fail
  tail -f app.log | npx piilite redact
`;

const SKIP_DIRS = new Set(["node_modules", ".git", ".hg", ".svn", ".next", ".venv", "venv", "__pycache__"]);
const BINARY = new Set(
  ".png .jpg .jpeg .gif .webp .ico .bmp .pdf .zip .gz .tgz .bz2 .xz .7z .rar .jar .class .so .dylib .dll .exe .bin .wasm .woff .woff2 .ttf .otf .eot .mp3 .mp4 .mov .avi .webm .ogg .wav .docx .xlsx .pptx .sqlite .db .pyc .node".split(" ")
);
export const MAX_FILE = 20_000_000;

export function* listFiles(path) {
  const stat = statSync(path);
  if (!stat.isDirectory()) {
    yield path;
    return;
  }
  for (const name of readdirSync(path).sort()) {
    const full = join(path, name);
    const s = lstatSync(full);
    // links are not followed: they can loop or leave the folder
    if (s.isSymbolicLink()) continue;
    if (s.isDirectory()) {
      if (!SKIP_DIRS.has(name)) yield* listFiles(full);
    } else if (s.isFile() && !BINARY.has(extname(name).toLowerCase())) yield full;
  }
}

/** Matches with line and column, or { skipped } for binary and very large files. */
export function scanFile(shield, path) {
  if (statSync(path).size > MAX_FILE) return { skipped: "larger than 20 MB, pipe it through `piilite redact`" };
  const buffer = readFileSync(path);
  if (buffer.subarray(0, 8000).includes(0)) return { skipped: "binary" };
  return { matches: locate(shield, buffer.toString("utf8")) };
}

function locate(shield, text) {
  const out = [];
  let line = 1;
  let lineStart = 0;
  let pos = 0;
  for (const d of scanLong(shield, text)) {
    for (let nl; (nl = text.indexOf("\n", pos)) >= 0 && nl < d.start; ) {
      line++;
      pos = lineStart = nl + 1;
    }
    out.push({ line, column: d.start - lineStart + 1, type: d.type, value: d.value, confidence: d.confidence });
  }
  return out;
}

// a very long file is scanned in parts cut at line ends
function* scanLong(shield, text, size = 1_000_000) {
  for (let from = 0; from < text.length; ) {
    let to = Math.min(text.length, from + size);
    if (to < text.length) {
      const nl = text.lastIndexOf("\n", to);
      if (nl > from) to = nl + 1;
    }
    for (const d of shield.scan(text.slice(from, to))) yield { ...d, start: d.start + from, end: d.end + from };
    from = to;
  }
}

export const hide = (value) => value.replace(/[\p{L}\p{N}]/gu, (c, i) => (i === 0 ? c : "*")).replace(/\s+/g, " ").slice(0, 60);

export async function main(argv, { stdin = process.stdin, stdout = process.stdout, stderr = process.stderr } = {}) {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        preset: { type: "string", short: "p" },
        types: { type: "string", short: "t" },
        exclude: { type: "string", short: "x" },
        mode: { type: "string", short: "m" },
        root: { type: "string" },
        json: { type: "boolean" },
        show: { type: "boolean" },
        fail: { type: "boolean" },
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (e) {
    stderr.write(`piilite: ${e.message}\n`);
    return 2;
  }
  const { values: o, positionals } = args;
  const [command, ...paths] = positionals;
  if (o.version) {
    stdout.write(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version + "\n");
    return 0;
  }
  if (o.help || !command) {
    stdout.write(HELP);
    return o.help ? 0 : 2;
  }

  const list = (s) => s?.split(",").map((t) => t.trim().toUpperCase()).filter(Boolean);
  const options = { maxInputSize: Infinity };
  if (o.preset) options.preset = o.preset;
  if (o.types) options.types = list(o.types);
  if (o.exclude) options.exclude = list(o.exclude);
  if (o.mode) options.mode = o.mode;

  try {
    const shield = new Piilite(options);
    if (command === "types") {
      stdout.write(PII_TYPES.join("\n") + "\n");
      return 0;
    }
    if (command === "mcp") {
      const { serve } = await import("./mcp.js");
      await serve({ shield, root: o.root ?? process.cwd(), stdin, stdout });
      return 0;
    }
    if (command === "redact") {
      if (paths.length > 1) throw new Error("redact takes one file");
      if (paths[0] && paths[0] !== "-") {
        const buffer = readFileSync(paths[0]);
        if (buffer.subarray(0, 8000).includes(0)) throw new Error(`${paths[0]} is a binary file`);
        stdout.write(shield.redact(buffer.toString("utf8")));
        return 0;
      }
      const stream = shield.createStream();
      const decoder = new StringDecoder("utf8");
      for await (const chunk of stdin) stdout.write(stream.push(decoder.write(Buffer.from(chunk))));
      stdout.write(stream.push(decoder.end()) + stream.end());
      return 0;
    }
    if (command === "scan") {
      let total = 0;
      let files = 0;
      const report = (file, matches) => {
        if (matches.length) files++;
        total += matches.length;
        for (const m of matches) {
          const value = o.show ? m.value : hide(m.value);
          stdout.write(o.json ? JSON.stringify({ file, ...m, value }) + "\n" : `${file}:${m.line}:${m.column}  ${m.type}  ${value.replace(/\n/g, " ")}\n`);
        }
      };
      if (!paths.length || paths[0] === "-") {
        const chunks = [];
        for await (const c of stdin) chunks.push(Buffer.from(c));
        report("stdin", locate(shield, Buffer.concat(chunks).toString("utf8")));
      } else {
        for (const path of paths) {
          for (const file of listFiles(path)) {
            const r = scanFile(shield, file);
            if (r.skipped) stderr.write(`skipped ${relative("", file)}: ${r.skipped}\n`);
            else report(relative("", file) || file, r.matches);
          }
        }
      }
      stderr.write(total ? `${total} found in ${files} file${files === 1 ? "" : "s"}\n` : "nothing found\n");
      return total && o.fail ? 1 : 0;
    }
    stderr.write(`piilite: unknown command "${command}"\n\n${HELP}`);
    return 2;
  } catch (e) {
    stderr.write(`${e.message.startsWith("piilite") ? "" : "piilite: "}${e.message}\n`);
    return 2;
  }
}
