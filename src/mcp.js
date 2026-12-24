// A small MCP server over stdio, no dependencies. It lets a coding agent work
// with files that contain personal data without reading the data itself:
// it reads masked text and writes answers back with the real values filled in.
import { createInterface } from "node:readline";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { listFiles, scanFile, MAX_FILE } from "./cli.js";

const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_FINDINGS = 500;

const str = (description) => ({ type: "string", description });
const TOOLS = [
  {
    name: "read_redacted_file",
    description:
      "Read a text file with personal data (Aadhaar, PAN, phones, emails, names, API keys ...) replaced by placeholders such as [NAME_1]. Use this instead of reading the file directly when it may contain personal data. The same value has the same placeholder in every file read in this session.",
    inputSchema: { type: "object", properties: { path: str("File path, relative to the server root") }, required: ["path"] },
    annotations: { readOnlyHint: true },
  },
  {
    name: "scan_path",
    description: "List where personal data and secrets are in a file or folder: file, line, column and type. Values are never returned.",
    inputSchema: { type: "object", properties: { path: str("File or folder, relative to the server root (default: the root)") } },
    annotations: { readOnlyHint: true },
  },
  {
    name: "redact_text",
    description: "Replace personal data in a text with placeholders.",
    inputSchema: { type: "object", properties: { text: str("Text to redact") }, required: ["text"] },
    annotations: { readOnlyHint: true },
  },
  {
    name: "write_restored_file",
    description:
      "Write a file, replacing the placeholders from this session ([NAME_1] ...) with the real values. The real values are not returned. Refuses to replace an existing file unless overwrite is true.",
    inputSchema: {
      type: "object",
      properties: { path: str("File path, relative to the server root"), text: str("Content with placeholders"), overwrite: { type: "boolean" } },
      required: ["path", "text"],
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
];

export function createHandler({ shield, root }) {
  const base = realpathSync(root);
  const session = shield.session();
  const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

  // the real location must be inside the root, links included
  const inside = (path) => {
    const full = resolve(base, String(path ?? "."));
    let existing = full;
    // lstat, so a broken link counts as existing and realpath() then rejects it
    while (!lstatSync(existing, { throwIfNoEntry: false })) existing = dirname(existing);
    const real = join(realpathSync(existing), relative(existing, full));
    if (real !== base && !real.startsWith(base.endsWith(sep) ? base : base + sep)) throw new Error("path is outside the server root");
    return real;
  };

  const run = {
    read_redacted_file({ path }) {
      const file = inside(path);
      if (statSync(file).size > MAX_FILE) throw new Error("file is larger than 20 MB");
      const buffer = readFileSync(file);
      if (buffer.subarray(0, 8000).includes(0)) throw new Error("binary file");
      return session.redact(buffer.toString("utf8"));
    },
    scan_path({ path }) {
      const lines = [];
      let total = 0;
      for (const file of listFiles(inside(path))) {
        for (const m of scanFile(shield, file).matches ?? []) {
          if (++total <= MAX_FINDINGS) lines.push(`${relative(base, file) || basename(file)}:${m.line}:${m.column} ${m.type}`);
        }
      }
      if (total > MAX_FINDINGS) lines.push(`... and ${total - MAX_FINDINGS} more`);
      return lines.join("\n") || "nothing found";
    },
    redact_text: ({ text }) => session.redact(String(text ?? "")),
    write_restored_file({ path, text, overwrite }) {
      const file = inside(path);
      if (existsSync(file) && overwrite !== true) throw new Error("file exists; set overwrite to true to replace it");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, session.restore(String(text ?? "")));
      return `written: ${relative(base, file)}`;
    },
  };

  return (message) => {
    const { id, method, params = {} } = message ?? {};
    // notifications get no answer
    if (id === undefined || typeof method !== "string") return undefined;
    const ok = (result) => ({ jsonrpc: "2.0", id, result });
    if (method === "initialize") {
      return ok({
        protocolVersion: PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "piilite", version },
      });
    }
    if (method === "ping") return ok({});
    if (method === "tools/list") return ok({ tools: TOOLS });
    if (method === "tools/call") {
      if (!Object.hasOwn(run, params.name)) return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${params.name}` } };
      try {
        return ok({ content: [{ type: "text", text: run[params.name](params.arguments ?? {}) }] });
      } catch (e) {
        return ok({ content: [{ type: "text", text: `Error: ${shield.redact(e.message)}` }], isError: true });
      }
    }
    return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
  };
}

export async function serve({ shield, root, stdin, stdout }) {
  const handle = createHandler({ shield, root });
  for await (const line of createInterface({ input: stdin })) {
    if (!line.trim()) continue;
    let reply;
    try {
      reply = handle(JSON.parse(line));
    } catch {
      reply = { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } };
    }
    if (reply) stdout.write(JSON.stringify(reply) + "\n");
  }
}
