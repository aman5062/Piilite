import { findAll } from "./engine.js";
import { indiaPatterns } from "./patterns/india.js";
import { globalPatterns } from "./patterns/global.js";
import { secretPatterns } from "./patterns/secrets.js";
import { findNames } from "./finders/names.js";
import { findAddresses } from "./finders/address.js";
import { resolvePreset } from "./presets.js";
import { StreamRedactor, redactAsyncIterable, createTransformStream, RestoreStream, restoreAsyncIterable } from "./stream.js";
import { valueKey, learn, matchKnown } from "./known.js";
import { hmacHex } from "./hash.js";
import { walk, scanLeaf } from "./object.js";
import { digitsOf, isJunkNumber } from "./validators.js";

const finderPatterns = [
  { type: "NAME", find: findNames, priority: 66, severity: "high", region: true },
  { type: "ADDRESS", find: findAddresses, priority: 67, severity: "high", region: true },
];

export const builtinPatterns = [...secretPatterns, ...indiaPatterns, ...globalPatterns, ...finderPatterns];

export const PII_TYPES = [...new Set(builtinPatterns.map((p) => p.type))];

const DEFAULTS = {
  mode: "placeholder",
  minConfidence: 0.5,
  maskChar: "X",
  keepLast: 4,
  maxInputSize: 5_000_000,
  skipFakeNumbers: false,
};

const MODES = ["placeholder", "mask", "mask-all", "remove", "hash"];

// Values that must not keep any character in "mask" mode
const FULLY_MASKED = /^(?:PASSWORD|API_KEY|PRIVATE_KEY|JWT|BEARER_TOKEN|CONNECTION_STRING|URL_CREDENTIALS|CVV|OTP|PIN_SECRET|DATE_OF_BIRTH|CARD_EXPIRY)$/;

// A misspelt option must never silently turn protection off
function checkOptions(o, known) {
  if (typeof o.mode !== "function" && !MODES.includes(o.mode)) {
    throw new TypeError(`piilite: unknown mode "${o.mode}". Use one of: ${MODES.join(", ")}, or a function`);
  }
  if (o.mode === "hash" && !(typeof o.hashKey === "string" && o.hashKey.length >= 16)) {
    throw new TypeError('piilite: mode "hash" needs a secret `hashKey` of at least 16 characters (phone numbers and IDs are easy to guess from an unkeyed hash)');
  }
  for (const name of ["types", "include", "exclude"]) {
    if (o[name] == null) continue;
    if (!Array.isArray(o[name])) throw new TypeError(`piilite: \`${name}\` must be an array of type names`);
    for (const t of o[name]) {
      if (known.has(t)) continue;
      const near = [...known].map((k) => [distance(String(t).toUpperCase(), k), k]).sort((a, b) => a[0] - b[0])[0];
      throw new TypeError(`piilite: unknown type "${t}" in \`${name}\`.${near && near[0] <= 3 ? ` Did you mean "${near[1]}"?` : ""} See PII_TYPES for the list`);
    }
  }
}

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mask(value, type, opts) {
  const ch = opts.maskChar;
  if (opts.mode === "mask-all" || FULLY_MASKED.test(type)) return value.replace(/[\p{L}\p{M}\p{N}]/gu, ch);
  if (type === "EMAIL" && value.includes("@")) {
    const [user, domain] = value.split("@");
    return user[0] + ch.repeat(Math.max(1, user.length - 1)) + "@" + domain;
  }
  const alnum = value.replace(/[^\p{L}\p{N}]/gu, "").length;
  const numeric = /^[\d\s+().\-\/]+$/.test(value);
  // numbers keep their last digits (like banks do); words keep their first letter
  if (numeric || /^(?:PAN|GSTIN|VOTER_ID|PASSPORT_IN|DRIVING_LICENSE|VEHICLE_REG|IFSC|UPI_ID)$/.test(type)) {
    const keep = alnum > opts.keepLast * 2 ? opts.keepLast : Math.floor(alnum / 3);
    let seen = 0;
    return value.replace(/[\p{L}\p{N}]/gu, (c) => (++seen > alnum - keep ? c : ch));
  }
  return value.replace(/(\p{L})(\p{L}*)/gu, (_, first, rest) => first + ch.repeat(rest.length));
}

export class Piilite {
  /**
   * @param {import("../index.d.ts").PiiliteOptions} [options]
   */
  constructor(options = {}) {
    const preset = resolvePreset(options.preset);
    this.options = { ...DEFAULTS, ...preset, ...options };
    const { types, exclude, include = [], customPatterns = [] } = this.options;
    checkOptions(this.options, new Set([...PII_TYPES, ...customPatterns.map((p) => p.type)]));
    let patterns = [...builtinPatterns, ...customPatterns];
    // opt-in types (LOCATION) only run when named in `types` or `include`
    patterns = patterns.filter((p) => !p.optIn || include.includes(p.type) || types?.includes(p.type));
    if (types?.length) patterns = patterns.filter((p) => types.includes(p.type) || include.includes(p.type));
    if (exclude?.length) patterns = patterns.filter((p) => !exclude.includes(p.type));
    this.patterns = patterns;
    this.allow = (this.options.allow ?? []).map((a) => (a instanceof RegExp ? a : new RegExp(`^${escapeRe(a)}$`, "i")));
  }

  /** Find PII without changing the text. */
  scan(text) {
    if (typeof text !== "string" || !text) return [];
    return findAll(text, this.patterns, this.options)
      .filter((d) => !this.isAllowed(d.value))
      .map(({ pattern, ...d }) => d);
  }

  /** True when this instance looks for `type`. */
  detects(type) {
    return (this.typeSet ??= new Set(this.patterns.map((p) => p.type))).has(type);
  }

  isAllowed(value) {
    return this.allow.some((re) => {
      re.lastIndex = 0;
      return re.test(value);
    });
  }

  isTestValue(value) {
    return this.options.skipFakeNumbers === true && /^[\d\s+().\-]{4,}$/.test(value) && isJunkNumber(digitsOf(value));
  }

  /** True when the text contains any PII. */
  hasPII(text) {
    return this.scan(text).length > 0;
  }

  /** Fresh placeholder state; share one across calls to keep numbering consistent. */
  newState() {
    return { counters: {}, seen: new Map(), map: {}, known: new Map(), reserved: new Set(), ambiguous: new Set(), total: 0 };
  }

  // Text may already contain something like "[NAME_1]" (an older answer, a
  // template). Those numbers are skipped, so restore() cannot fill them in.
  #reserve(text, state) {
    if (this.options.mode !== "placeholder" || !text.includes("_")) return;
    state.reserved ??= new Set();
    for (const [p] of text.matchAll(/\[[A-Z][A-Z0-9_]*_\d+\]/g)) if (!Object.hasOwn(state.map, p)) state.reserved.add(p);
  }

  /**
   * Matches in `text`: what the rules find, plus every value this state has seen
   * before (or that appears elsewhere in the same text), even without a clue.
   */
  find(text, state = this.newState(), scanned) {
    const found = scanned ?? this.scan(text);
    state.known ??= new Map();
    learn(found, state.known);
    if (this.options.propagate === false) return found;
    const extra = matchKnown(text, state.known, found);
    return extra.length ? [...found, ...extra].sort((a, b) => a.start - b.start) : found;
  }

  /** Replace already-found matches in `text`. Used by detect() and the stream API. */
  apply(text, found, state = this.newState()) {
    const opts = this.options;
    let out = "";
    let last = 0;
    const detections = [];

    for (const d of found) {
      // "Rahul Sharma", "rahul sharma" and a later bare "rahul" share one placeholder
      // (matchCase: true keeps each spelling apart); `alias` is the full value a part belongs to
      const original = d.alias ?? d.value;
      const key = d.type + "\u0000" + valueKey(d.type, original, opts.matchCase);
      let placeholder = state.seen.get(key);
      if (placeholder === undefined) {
        if (typeof opts.mode === "function") placeholder = opts.mode(d);
        else if (opts.mode === "placeholder") {
          do {
            state.counters[d.type] = (state.counters[d.type] ?? 0) + 1;
            placeholder = opts.placeholder
              ? opts.placeholder(d.type, state.counters[d.type], d.value)
              : `[${d.type}_${state.counters[d.type]}]`;
          } while (!opts.placeholder && state.reserved?.has(placeholder));
        } else if (opts.mode === "hash") placeholder = `[${d.type}_${hmacHex(opts.hashKey, key).slice(0, 16)}]`;
        else if (opts.mode === "remove") placeholder = "";
        else placeholder = mask(d.value, d.type, opts);
        state.seen.set(key, placeholder);
        if (placeholder) {
          // two numbers can mask to the same text ("XXXXXX6780"); neither can be restored then
          if (state.ambiguous?.has(placeholder)) {
            /* already dropped */
          } else if (Object.hasOwn(state.map, placeholder)) {
            delete state.map[placeholder];
            (state.ambiguous ??= new Set()).add(placeholder);
          } else state.map[placeholder] = original;
        }
      } else if (placeholder && Object.hasOwn(state.map, placeholder) && /\p{Lu}/u.test(original) && state.map[placeholder] === state.map[placeholder].toLowerCase()) {
        // restore the best spelling seen: "Rahul Sharma" from a document over "rahul sharma" from the question
        state.map[placeholder] = original;
      }
      out += text.slice(last, d.start) + placeholder;
      last = d.end;
      state.total = (state.total ?? 0) + 1;
      detections.push({
        type: d.type,
        value: d.value,
        placeholder,
        position: [d.start, d.end],
        severity: d.severity,
        confidence: d.confidence,
      });
    }
    out += text.slice(last);
    return { redacted: out, detections };
  }

  /**
   * Detect and redact PII. Returns the same shape as OpenRedaction's detect(),
   * so `await shield.detect(text)` works for both libraries.
   */
  detect(text, state = this.newState(), scanned) {
    const t0 = Date.now();
    const input = typeof text === "string" ? text : "";
    this.#reserve(input, state);
    const { redacted, detections } = this.apply(input, this.find(input, state, scanned), state);
    const byType = {};
    for (const d of detections) byType[d.type] = (byType[d.type] ?? 0) + 1;
    const result = {
      original: input,
      redacted,
      detections,
      redactionMap: state.map,
      stats: { piiCount: detections.length, processingTime: Date.now() - t0, byType },
    };
    // audit hook: receives types, counts and positions, never needs the raw text
    this.options.onDetect?.(result);
    return result;
  }

  /** Shortcut that returns only the redacted string. */
  redact(text) {
    return this.detect(text).redacted;
  }

  /**
   * Detect in several texts with one set of placeholders. Every text is scanned
   * first, so a name found in a document is also masked in a question that only
   * says "rahul" (RAG: pass the question, the passages and the history together).
   */
  detectAll(texts, state = this.newState(), scanned) {
    const inputs = texts.map((t) => (typeof t === "string" ? t : ""));
    const scans = scanned ?? inputs.map((t) => this.scan(t));
    for (const t of inputs) this.#reserve(t, state);
    state.known ??= new Map();
    for (const found of scans) learn(found, state.known);
    return inputs.map((t, i) => this.detect(t, state, scans[i]));
  }

  /**
   * scan() plus the async `recognizers` option (an AI name model, an internal
   * API). Rule matches win where both find something. A recognizer that fails
   * rejects the call, so unmasked text is never returned by accident.
   */
  async scanAsync(text, scanned) {
    if (typeof text !== "string" || !text) return [];
    const found = scanned ?? this.scan(text);
    const extra = (await Promise.all((this.options.recognizers ?? []).map((fn) => fn(text)))).flat();
    const { types, include = [], exclude = [], minConfidence } = this.options;
    extra.sort((a, b) => (b.confidence ?? 0.8) - (a.confidence ?? 0.8) || b.end - b.start - (a.end - a.start));
    const taken = [...found];
    for (const e of extra) {
      const confidence = e.confidence ?? 0.8;
      if (!e.type || !(e.end > e.start) || confidence < minConfidence) continue;
      if (exclude.includes(e.type) || (types?.length && !types.includes(e.type) && !include.includes(e.type))) continue;
      const value = text.slice(e.start, e.end);
      if (this.isAllowed(value) || taken.some((d) => d.start < e.end && e.start < d.end)) continue;
      taken.push({ type: e.type, value, start: e.start, end: e.end, severity: e.severity ?? "high", confidence });
    }
    return taken.sort((a, b) => a.start - b.start);
  }

  /** detect() that also runs the async `recognizers`. */
  async detectAsync(text, state = this.newState()) {
    return this.detect(text, state, await this.scanAsync(text));
  }

  async redactAsync(text) {
    return (await this.detectAsync(text)).redacted;
  }

  async detectAllAsync(texts, state = this.newState(), scanned) {
    return this.detectAll(texts, state, await Promise.all(texts.map((t, i) => this.scanAsync(t, scanned?.[i]))));
  }

  /** detectAll() that returns only the redacted strings. */
  redactAll(texts, state) {
    return this.detectAll(texts, state).map((r) => r.redacted);
  }

  /**
   * Redact every string and long number inside an object or array (a chat
   * payload, a form, a tool result). All values are scanned first and share
   * placeholders. Field names count as clues: `{ phone: 9123456780 }` and
   * `{ password: "hunter2" }` are masked (`fieldNames: false` turns that off).
   * `skipKeys` leaves fields as they are; `redactKeys` also masks PII in keys.
   */
  redactObject(value, { skipKeys = [], redactKeys = false, state = this.newState() } = {}) {
    const job = this.#collect(value, { skipKeys, redactKeys, state });
    return job.finish(this.detectAll(job.texts, state, job.leaves.map((l) => scanLeaf(this, l))));
  }

  /** redactObject() that also runs the async `recognizers`. */
  async redactObjectAsync(value, { skipKeys = [], redactKeys = false, state = this.newState() } = {}) {
    const job = this.#collect(value, { skipKeys, redactKeys, state });
    return job.finish(await this.detectAllAsync(job.texts, state, job.leaves.map((l) => scanLeaf(this, l))));
  }

  #collect(value, { skipKeys, redactKeys, state }) {
    const leaves = [];
    const after = [];
    const onKey = redactKeys ? (k) => this.detect(k, state).redacted : undefined;
    const result = walk(value, (leaf) => (leaf.done ? after.push(leaf.done) : leaves.push(leaf)), { skipKeys, onKey });
    return {
      leaves,
      texts: leaves.map((l) => l.text),
      finish: (found) => {
        found.forEach((r, i) => {
          // numbers without PII stay numbers
          if (r.redacted !== leaves[i].text) leaves[i].set(r.redacted);
        });
        for (const done of after) done();
        return { value: result(), redactionMap: state.map };
      },
    };
  }

  /** Put the original values back into every string of an object. */
  restoreObject(value, redactionMap, options) {
    return restoreObject(value, redactionMap, options);
  }

  /**
   * A session keeps one set of placeholders across many calls: mask the
   * question, the passages and the history, then restore the answer (also as a
   * stream) with the same map.
   */
  session() {
    const state = this.newState();
    const self = this;
    return {
      state,
      get redactionMap() {
        return state.map;
      },
      detect: (text) => self.detect(text, state),
      redact: (text) => self.detect(text, state).redacted,
      detectAll: (texts) => self.detectAll(texts, state),
      redactAll: (texts) => self.redactAll(texts, state),
      detectAsync: (text) => self.detectAsync(text, state),
      redactObjectAsync: (value, options) => self.redactObjectAsync(value, { ...options, state }),
      redactObject: (value, options) => self.redactObject(value, { ...options, state }),
      restore: (text, options) => restore(text, state.map, options),
      restoreObject: (value, options) => restoreObject(value, state.map, options),
      createRestoreStream: (options) => new RestoreStream(state.map, options),
      restoreStream: (source, options) => restoreAsyncIterable(state.map, source, options),
      createStream: (options) => new StreamRedactor(self, { ...options, state }),
    };
  }

  /** Put the original values back, e.g. into an LLM answer. */
  restore(text, redactionMap, options) {
    return restore(text, redactionMap, options);
  }

  /** Restore placeholders in a stream of model output, never emitting half a placeholder. */
  createRestoreStream(redactionMap, options) {
    return new RestoreStream(redactionMap, options);
  }

  /** restore() over an async iterable of text chunks. */
  restoreStream(source, redactionMap, options) {
    return restoreAsyncIterable(redactionMap, source, options);
  }

  /** Streaming redactor: push(chunk) → safe text, end() → the rest. */
  createStream(options) {
    return new StreamRedactor(this, options);
  }

  /** Redact an async iterable of text chunks (LLM token streams). */
  redactStream(source, options) {
    return redactAsyncIterable(this, source, options);
  }

  /** Web Streams TransformStream that redacts text passing through. */
  transformStream(options) {
    return createTransformStream(this, options);
  }

  // OpenRedaction compatibility, so its JSON / CSV / XLSX / streaming processors accept piilite
  getPatterns() {
    return this.patterns;
  }

  getCacheStats() {
    return { size: 0, maxSize: 0, enabled: false };
  }
}

/**
 * Replace placeholders with their original values. With `fuzzy` (default true)
 * it also understands how models rewrite them: "[NAME 1]", "[name_1]",
 * "[ NAME-1 ]" and the bare "NAME_1". `fuzzy: "brackets"` restores only
 * bracketed forms, for text that may contain words like EMAIL_1 on purpose.
 */
export function restore(text, redactionMap, { fuzzy = true } = {}) {
  const keys = Object.keys(redactionMap ?? {}).sort((a, b) => b.length - a.length);
  if (!keys.length || typeof text !== "string") return text;
  let out = text.replace(new RegExp(keys.map(escapeRe).join("|"), "g"), (k) => redactionMap[k]);
  if (!fuzzy) return out;

  const canonical = new Map();
  for (const k of keys) {
    const m = k.match(/^\[([A-Z][A-Z0-9_]*?)_(\d+)\]$/);
    if (m) canonical.set(`${m[1]}_${m[2]}`, redactionMap[k]);
  }
  if (!canonical.size) return out;
  const re = fuzzy === "brackets" ? FUZZY_BRACKETS : FUZZY_ALL;
  re.lastIndex = 0;
  return out.replace(re, (whole, a, b, c, d) => {
    const key = `${(a ?? c).toUpperCase().replace(/[\s-]+/g, "_")}_${b ?? d}`;
    return canonical.get(key) ?? whole;
  });
}

/** restore() for every string inside an object or array. */
export function restoreObject(value, redactionMap, options) {
  const after = [];
  const result = walk(value, (leaf) => {
    if (leaf.done) after.push(leaf.done);
    else if (!leaf.number) leaf.set(restore(leaf.text, redactionMap, options));
  });
  for (const done of after) done();
  return result();
}

// type words may be split by spaces or dashes too: "[PHONE IN 1]", "[phone-in-1]"
const FUZZY_BRACKETS = /\[\s*([A-Za-z][A-Za-z0-9_]*(?:[\s-]+[A-Za-z][A-Za-z0-9_]*)*?)[\s_-]+(\d+)\s*\]/g;
const FUZZY_ALL = new RegExp(`${FUZZY_BRACKETS.source}|\\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*?)_(\\d+)\\b`, "g");

let shared;
const defaultInstance = () => (shared ??= new Piilite());

/** Redact with default options. */
export const redact = (text) => defaultInstance().redact(text);
/** Scan with default options. */
export const scan = (text) => defaultInstance().scan(text);
/** Detect with default options. */
export const detect = (text) => defaultInstance().detect(text);
/** True when text contains PII (default options). */
export const hasPII = (text) => defaultInstance().hasPII(text);

export { presets } from "./presets.js";
export { StreamRedactor, RestoreStream } from "./stream.js";
export { verhoeff, verhoeffDigit, luhn, aadhaar, pan, gstin, gstinChecksum } from "./validators.js";

export default Piilite;
