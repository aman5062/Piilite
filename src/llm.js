// Shared by the model integrations: masks the text of one request and restores
// the reply, including streamed text and tool arguments.
import { Piilite, restore, restoreObject } from "./index.js";
import { walk, scanLeaf } from "./object.js";
import { RestoreStream } from "./stream.js";

// Structure, not content: masking these would break the request
const STRUCTURE = [
  "type", "role", "id", "status", "name", "tool_name", "toolName", "tool_use_id", "tool_call_id", "toolCallId", "call_id",
  "signature", "encrypted_content", "encrypted_index", "file_id", "media_type", "cache_control", "phase", "index",
];

export function makeShield(options = {}) {
  const { shield, session, ...rest } = options;
  return shield ?? new Piilite(rest);
}

export class Exchange {
  /** @param {object} [session] shield.session() shared across requests */
  constructor(shield, session) {
    this.shield = shield;
    this.state = session?.state ?? shield.newState();
    this.leaves = [];
    this.after = [];
  }

  get map() {
    return this.state.map;
  }

  /** Mask the string at obj[key]. */
  text(obj, key) {
    if (typeof obj[key] === "string") this.leaves.push({ text: obj[key], set: (v) => (obj[key] = v) });
  }

  /** Mask every value inside obj[key] (tool arguments, tool results). */
  json(obj, key, skipKeys = []) {
    if (obj[key] == null) return;
    const result = walk(obj[key], (leaf) => (leaf.done ? this.after.push(leaf.done) : this.leaves.push(leaf)), { skipKeys });
    this.after.push(() => (obj[key] = result()));
  }

  /** Mask obj[key] when it is JSON in a string; other text is masked as text. */
  jsonText(obj, key) {
    const parsed = parseObject(obj[key]);
    if (!parsed) return this.text(obj, key);
    const box = { parsed };
    this.json(box, "parsed");
    this.after.push(() => (obj[key] = JSON.stringify(box.parsed)));
  }

  /** Mask an item of a kind this version does not know, leaving its structure alone. */
  unknown(obj, key) {
    this.json(obj, key, STRUCTURE);
  }

  async mask() {
    const { shield, leaves, state } = this;
    const found = await shield.detectAllAsync(leaves.map((l) => l.text), state, leaves.map((l) => scanLeaf(shield, l)));
    found.forEach((r, i) => {
      if (r.redacted !== leaves[i].text) leaves[i].set(r.redacted);
    });
    for (const done of this.after) done();
  }

  restore(text, json = false) {
    if (typeof text !== "string") return text;
    if (!json) return restore(text, this.map);
    const parsed = parseObject(text);
    return parsed ? JSON.stringify(restoreObject(parsed, this.map)) : restore(text, this.escapedMap);
  }

  restoreObject(value) {
    return restoreObject(value, this.map);
  }

  // values as they must appear inside a JSON string
  get escapedMap() {
    return Object.fromEntries(Object.entries(this.map).map(([k, v]) => [k, JSON.stringify(v).slice(1, -1)]));
  }

  stream(json = false) {
    return new RestoreStream(json ? this.escapedMap : this.map);
  }
}

function parseObject(text) {
  if (typeof text !== "string" || !/^\s*[[{]/.test(text)) return undefined;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" ? v : undefined;
  } catch {
    return undefined;
  }
}

/** One RestoreStream per text block / tool call. */
export class Streams {
  constructor(exchange) {
    this.exchange = exchange;
    this.open = new Map();
  }
  push(id, chunk, json) {
    if (!this.open.has(id)) this.open.set(id, this.exchange.stream(json));
    return this.open.get(id).push(chunk);
  }
  /** The rest of a finished block, or "". */
  end(id) {
    const s = this.open.get(id);
    this.open.delete(id);
    return s ? s.end() : "";
  }
}

/** Content blocks as Anthropic and LangChain write them. Returns the masked copy (filled in by mask()). */
export function maskBlocks(ex, content) {
  if (!Array.isArray(content)) return content;
  return content.map((block) => {
    if (!block || typeof block !== "object") return block;
    const b = { ...block };
    switch (b.type) {
      case "text": case "input_text": case "output_text":
        ex.text(b, "text");
        if (b.citations) ex.json(b, "citations", [...STRUCTURE, "url", "source"]);
        break;
      case "tool_use": case "server_tool_use":
        ex.json(b, "input");
        break;
      case "tool_result":
        if (typeof b.content === "string") ex.jsonText(b, "content");
        else b.content = maskBlocks(ex, b.content);
        break;
      case "document":
        ex.text(b, "title");
        ex.text(b, "context");
        if (b.source?.type === "text") ex.text((b.source = { ...b.source }), "data");
        else if (b.source?.type === "content") {
          b.source = { ...b.source };
          if (typeof b.source.content === "string") ex.text(b.source, "content");
          else b.source.content = maskBlocks(ex, b.source.content);
        }
        break;
      case "search_result":
        ex.text(b, "title");
        b.content = maskBlocks(ex, b.content);
        break;
      // Signed or encrypted by the provider (must go back unchanged), or binary
      default:
    }
    return b;
  });
}

export function restoreBlocks(ex, content, json) {
  if (typeof content === "string") return ex.restore(content, json);
  if (!Array.isArray(content)) return content;
  return content.map((b) => {
    if (b?.type === "text" || b?.type === "output_text") {
      return { ...b, text: ex.restore(b.text, json), ...(b.citations ? { citations: ex.restoreObject(b.citations) } : {}) };
    }
    if (b?.type === "refusal") return { ...b, refusal: ex.restore(b.refusal) };
    if (b?.type === "tool_use" || b?.type === "server_tool_use") return { ...b, input: ex.restoreObject(b.input) };
    return b;
  });
}

/** An SDK stream whose events pass through `map` (a generator function). */
export function mapStream(stream, map) {
  return { controller: stream.controller, [Symbol.asyncIterator]: () => map(stream) };
}

/**
 * A client on which only the listed methods can be called. Everything else that
 * could send text throws, so nothing leaves unmasked without a warning.
 * @param {Record<string, Function>} methods path → (original, args) => result
 * @param {string[]} open resources that send no user text
 */
export function guardClient(client, name, methods, open) {
  const paths = Object.keys(methods);
  // The SDKs mark their resources with `_client`. Look-alike clients (own wrappers, mocks) do not, so an object that
  // holds a supported method, or has a create(), is guarded too: raw text must never pass because of the client's shape.
  const isResource = (v, full) =>
    v && typeof v === "object" && ("_client" in v || typeof v.create === "function" || paths.some((p) => p.startsWith(`${full}.`)));
  const refuse = (path) => () => {
    throw new Error(
      `piilite: ${name}.${path}() is not masked by this wrapper, so it was not sent. Supported: ${Object.keys(methods).join(", ")}. Use the original client if the text has no personal data.`
    );
  };
  const wrap = (target, path) =>
    new Proxy(target, {
      get(t, prop) {
        const v = Reflect.get(t, prop, t);
        if (typeof prop === "symbol" || prop === "constructor" || prop.startsWith("_")) return v;
        const full = path ? `${path}.${prop}` : prop;
        if (methods[full]) return (...args) => methods[full](v.bind(t), args);
        if (open.includes(full)) return v;
        if (isResource(v, full)) return wrap(v, full);
        if (typeof v !== "function") return v;
        if (!path && prop === "withOptions") return (...args) => wrap(v.apply(t, args), "");
        return refuse(full);
      },
    });
  return wrap(client, "");
}
