import { restore } from "./index.js";
import { learn, matchKnown } from "./known.js";

// Redact text that arrives in pieces (LLM token streams, sockets, log tails).
// Text is held back until it is safe: a PII value split across two chunks is
// only emitted once both halves have arrived.

// longer than the longest address the address finder emits (180)
const DEFAULT_HOLD_BACK = 200;
const CONTEXT_KEEP = 80;
// A word longer than this is emitted in parts; keys and tokens are shorter
const MAX_WORD = 16_384;

export class StreamRedactor {
  constructor(shield, options = {}) {
    this.shield = shield;
    this.holdBack = options.holdBack ?? DEFAULT_HOLD_BACK;
    this.state = options.state ?? shield.newState();
    this.context = ""; // already emitted original text, used only for keyword context
    this.buffer = "";
    this.waitFor = 0;
  }

  get redactionMap() {
    return this.state.map;
  }

  /** Add a chunk. Returns the redacted text that is safe to emit now (may be ""). */
  push(chunk) {
    this.buffer += chunk;
    if (this.buffer.length <= Math.max(this.holdBack, this.waitFor)) return "";
    const out = this.#emit(false);
    // a long value is still arriving: look again after some more text, not on every token
    this.waitFor = out ? 0 : this.buffer.length + 32;
    return out;
  }

  /** Flush everything that is left. */
  end() {
    return this.#emit(true);
  }

  // Like shield.find(), but values that may still be half a value are not remembered
  #find(text) {
    const found = this.shield.scan(text);
    if (this.shield.options.propagate === false) return found;
    const known = new Map(this.state.known);
    learn(found, known);
    const extra = matchKnown(text, known, found);
    return extra.length ? [...found, ...extra].sort((a, b) => a.start - b.start) : found;
  }

  #emit(final) {
    const full = this.context + this.buffer;
    const base = this.context.length;
    const found = this.#find(full).filter((d) => d.end > base);

    let cut = full.length;
    if (!final) {
      cut = full.length - this.holdBack;
      // cut at whitespace so a word is never split
      let ws = cut;
      while (ws > base && !/\s/.test(full[ws])) ws--;
      if (ws > base) cut = ws;
      // one long unbroken value (a JWT, a base64 key) may still be arriving
      else if (full.length - base < MAX_WORD) return "";
      for (const d of found) if (d.start < cut && d.end > cut) cut = d.start;
      if (cut <= base) return "";
    }

    const emitted = found
      .filter((d) => d.start >= base && d.end <= cut)
      .map((d) => ({ ...d, start: d.start - base, end: d.end - base }));
    this.state.known ??= new Map();
    learn(emitted, this.state.known);
    const piece = full.slice(base, cut);
    const out = this.shield.apply(piece, emitted, this.state).redacted;

    this.context = full.slice(Math.max(0, cut - CONTEXT_KEEP), cut);
    this.buffer = full.slice(cut);
    return out;
  }
}

/** Redact an async iterable of strings (e.g. an LLM SDK stream). */
export async function* redactAsyncIterable(shield, source, options) {
  const r = new StreamRedactor(shield, options);
  for await (const chunk of source) {
    const out = r.push(typeof chunk === "string" ? chunk : String(chunk));
    if (out) yield out;
  }
  const rest = r.end();
  if (rest) yield rest;
}

/** Web Streams TransformStream<string, string> (Node 18+, browsers, Deno, Bun). */
export function createTransformStream(shield, options) {
  const r = new StreamRedactor(shield, options);
  return new TransformStream({
    transform(chunk, controller) {
      const out = r.push(chunk);
      if (out) controller.enqueue(out);
    },
    flush(controller) {
      const rest = r.end();
      if (rest) controller.enqueue(rest);
    },
  });
}

// Trailing text that may be the first part of a placeholder: "[", "[NAME", "[NAME 1",
// or a bare "NAME_" / "NAME_1" that could still grow ("NAME_12")
const PARTIAL = /(?:\[[^\[\]\n]{0,48}|\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]*)*_?\d*)$/;

/**
 * Restores placeholders in model output that arrives in chunks. Text that could
 * be the start of a placeholder is held back until the next chunk shows how it
 * ends, so the reader never sees half of "[NAME_1]".
 */
export class RestoreStream {
  constructor(redactionMap, options = {}) {
    this.map = redactionMap;
    this.options = options;
    this.buffer = "";
  }

  push(chunk) {
    this.buffer += chunk;
    const m = this.buffer.match(PARTIAL);
    const cut = m ? m.index : this.buffer.length;
    if (cut === 0) return "";
    const out = restore(this.buffer.slice(0, cut), this.map, this.options);
    this.buffer = this.buffer.slice(cut);
    return out;
  }

  end() {
    const out = restore(this.buffer, this.map, this.options);
    this.buffer = "";
    return out;
  }
}

export async function* restoreAsyncIterable(redactionMap, source, options) {
  const r = new RestoreStream(redactionMap, options);
  for await (const chunk of source) {
    const out = r.push(typeof chunk === "string" ? chunk : String(chunk));
    if (out) yield out;
  }
  const rest = r.end();
  if (rest) yield rest;
}
