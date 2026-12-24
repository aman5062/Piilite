var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/langchain.js
var langchain_exports = {};
__export(langchain_exports, {
  default: () => langchain_default,
  withPiilite: () => withPiilite
});
module.exports = __toCommonJS(langchain_exports);

// src/llm.js
var import_index2 = require("./index.cjs");

// src/validators.js
var digitsOf = (s) => s.replace(/\D/g, "");
var GST_STATES = /* @__PURE__ */ new Set([
  ...Array.from({ length: 38 }, (_, i) => String(i + 1).padStart(2, "0")),
  "97",
  "99"
]);

// src/object.js
var LETTERS = new RegExp("\\p{L}{2}", "u");
var digitCount = (min, max) => (v) => {
  const n = digitsOf(v).length;
  return n >= min && n <= max && /^[\d\s+().\-\/]+$/.test(v);
};
var secret = (v) => v.length >= 4 && !/\s/.test(v.trim()) && !/^(?:true|false|null|undefined|none|string|text|\*+|x+|\[.*\])$/i.test(v.trim());
var person = (v) => LETTERS.test(v) && v.length <= 80 && !/[_@<>{}\/\\=]|\d/.test(v);
var FIELD_RULES = [
  [/^(?:(?:user|login|account|admin|db|old|new|current|confirm)?(?:password|passwd|pwd|passcode|passphrase)(?:confirm(?:ation)?)?)$/, "PASSWORD", secret],
  [/^(?:api(?:key|secret)|secretkey|clientsecret|(?:access|refresh|auth|id|bearer|session|csrf)token|privatekey|accesskeysecret|secretaccesskey|webhooksecret)$/, "API_KEY", (v) => v.length >= 8 && secret(v)],
  [/^(?:(?:user|customer|contact|home|work|office|primary|secondary|alt(?:ernate)?|emergency|guardian|father|mother|parent|registered|whatsapp|billing|shipping|receiver|sender)*(?:phone|mobile|telephone|whatsapp|cell(?:phone)?|landline)(?:no|num|number)?\d?|contact(?:no|num|number)|tel|msisdn)$/, "PHONE_IN", digitCount(7, 15)],
  [/^(?:aadh?aa?r|adhaa?r)(?:card)?(?:no|num|number|id)?$/, "AADHAAR", digitCount(12, 12)],
  [/^pan(?:card)?(?:no|num|number)?$/, "PAN", (v) => /^\s*[a-z]{5}[\s-]?\d{4}[\s-]?[a-z]\s*$/i.test(v)],
  [/^(?:first|last|middle|full|given|family|sur|father|mother|husband|wife|spouse|guardian|nominee|parent|customer|patient|student|employee|candidate|applicant|cardholder|accountholder|holder|beneficiary|contact|sender|receiver|recipient|passenger|guest|maiden|legal|owner|driver|person|billing|shipping)s?name$|^surname$/, "NAME", person],
  [/^(?:(?:home|office|permanent|current|residential|billing|shipping|delivery|postal|street|mailing|correspondence|communication|present|customer|full)?address(?:line)?\d?|addr(?:ess)?(?:line)?\d?)$/, "ADDRESS", (v) => LETTERS.test(v) && /\d|,|\s/.test(v.trim()) && !/^\s*(?:0x|https?:)|@/i.test(v)],
  [/^(?:otp|onetimepassword|verificationcode|otpcode)$/, "OTP", digitCount(4, 8)],
  [/^(?:cvv2?|cvc2?|securitycode)$/, "CVV", digitCount(3, 4)],
  [/^(?:upi|atm|card|m|t|debit|credit)pin$/, "PIN_SECRET", digitCount(4, 6)],
  [/^(?:pin|postal|zip)code$/, "PINCODE", digitCount(6, 6)],
  [/^(?:card|creditcard|debitcard)(?:no|num|number)$/, "CREDIT_CARD", digitCount(12, 19)],
  [/^(?:(?:bank)?acc(?:oun)?t(?:no|num|number)|ac(?:c)?no|accno|bankaccount|bankacc(?:oun)?t|beneficiaryaccount)$/, "BANK_ACCOUNT", digitCount(6, 20)],
  [/^(?:dob|dateofbirth|birthdate|birthday)$/, "DATE_OF_BIRTH", (v) => /\d/.test(v) && v.length <= 40],
  [/^(?:passport)(?:no|num|number)?$/, "PASSPORT_IN", (v) => /^\s*[a-z][\s-]?\d[\d\s]{5,8}\s*$/i.test(v)],
  [/^(?:voter(?:id)?|epic)(?:no|num|number|card)?$/, "VOTER_ID", (v) => /^\s*[a-z]{2,3}[\d\/]{6,14}\s*$/i.test(v)],
  [/^(?:dl|drivinglicen[cs]e|licen[cs]e)(?:no|num|number)$|^drivinglicen[cs]e$/, "DRIVING_LICENSE", (v) => /\d{5}/.test(v) && v.length <= 25],
  [/^uan(?:no|num|number)?$/, "UAN", digitCount(12, 12)],
  [/^(?:ssn|socialsecuritynumber)$/, "SSN", digitCount(9, 9)]
];
var PERSON_FIELD = /^(?:email(?:id|address)?|phone(?:no|number)?|mobile(?:no|number)?|contact(?:no|number)?|dob|dateofbirth|age|gender|sex|aadhaar(?:no|number)?|pan(?:no|number)?|address|surname|relation(?:ship)?|designation|whatsapp)$/;
var keyId = (key) => String(key).toLowerCase().replace(/[^a-z0-9]/g, "");
var spaced = (key) => String(key).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_\-.]+/g, " ");
function fieldType(key, value, siblings = []) {
  const id = keyId(key);
  if (id === "name") return person(value) && siblings.some((k) => PERSON_FIELD.test(keyId(k))) ? "NAME" : void 0;
  for (const [re, type, ok] of FIELD_RULES) if (re.test(id)) return ok(value) ? type : void 0;
}
var setOwn = (o, k, value) => Object.defineProperty(o, k, { value, writable: true, enumerable: true, configurable: true });
function walk(value, onLeaf, { skipKeys = [], onKey } = {}) {
  const skip = new Set(skipKeys);
  const seen = /* @__PURE__ */ new Map();
  const visit = (v, set, key, siblings) => {
    if (typeof v === "string") return onLeaf({ text: v, key, siblings, set });
    if (typeof v === "number" || typeof v === "bigint") return onLeaf({ text: String(v), number: true, key, siblings, set });
    if (!v || typeof v !== "object" || v instanceof Date || v instanceof RegExp || ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return;
    if (seen.has(v)) return set(seen.get(v));
    if (Array.isArray(v)) {
      const out2 = v.slice();
      seen.set(v, out2);
      set(out2);
      v.forEach((x, i) => visit(x, (n) => out2[i] = n, typeof key === "string" ? key.replace(/s$/i, "") : key, []));
      return;
    }
    if (v instanceof Map) {
      const entries = [...v];
      const out2 = new Map(entries);
      seen.set(v, out2);
      set(out2);
      const names2 = entries.map(([k]) => k);
      for (const [k, x] of entries) if (!skip.has(k)) visit(x, (n) => out2.set(k, n), k, names2);
      return;
    }
    if (v instanceof Set) {
      const items = [...v];
      const out2 = /* @__PURE__ */ new Set();
      seen.set(v, out2);
      set(out2);
      items.forEach((x, i) => visit(x, (n) => items[i] = n, key, []));
      onLeaf({ done: () => items.forEach((x) => out2.add(x)) });
      return;
    }
    if (v instanceof Error) {
      const out2 = Object.create(Object.getPrototypeOf(v));
      seen.set(v, out2);
      set(out2);
      for (const k of Object.getOwnPropertyNames(v)) {
        Object.defineProperty(out2, k, { value: v[k], writable: true, configurable: true, enumerable: Object.prototype.propertyIsEnumerable.call(v, k) });
        if (!skip.has(k)) visit(v[k], (n) => out2[k] = n, k, []);
      }
      return;
    }
    if (typeof v.toJSON === "function") {
      const json = v.toJSON();
      if (json !== v) {
        set(json);
        return visit(json, set, key, siblings);
      }
    }
    const names = Object.keys(v);
    const out = {};
    seen.set(v, out);
    set(out);
    for (const k of names) {
      setOwn(out, k, v[k]);
      if (!skip.has(k)) visit(v[k], (n) => setOwn(out, k, n), k, names);
    }
    if (onKey) onLeaf({ done: () => renameKeys(out, onKey) });
  };
  let root = value;
  visit(value, (n) => root = n);
  return () => root;
}
function renameKeys(obj, rename) {
  const entries = Object.entries(obj);
  const renamed = entries.map(([k, v]) => [rename(k), v]);
  if (renamed.every(([k], i) => k === entries[i][0])) return;
  for (const [k] of entries) delete obj[k];
  for (const [k, v] of renamed) setOwn(obj, k, v);
}
function scanLeaf(shield, leaf) {
  const { text, key, siblings, number } = leaf;
  const named = typeof key === "string" && shield.options.fieldNames !== false;
  const type = named ? fieldType(key, text, siblings) : void 0;
  if (number) {
    if (!type && text.length < 9) return [];
    const lead = named ? spaced(key) + ": " : "";
    if (!type) {
      return shield.scan(lead + text).filter((d) => d.start >= lead.length).map((d) => ({ ...d, start: d.start - lead.length, end: d.end - lead.length }));
    }
  }
  const found = shield.scan(text);
  if (!type || !shield.detects(type)) return found;
  const start = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  if (found.some((d) => d.start <= start && d.end >= end)) return found;
  const value = text.slice(start, end);
  if (shield.isAllowed(value) || shield.isTestValue(value)) return found;
  return [{ type, value, start, end, severity: "high", confidence: 0.9 }];
}

// src/stream.js
var import_index = require("./index.cjs");
var PARTIAL = /(?:\[[^\[\]\n]{0,48}|\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]*)*_?\d*)$/;
var RestoreStream = class {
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
    const out = (0, import_index.restore)(this.buffer.slice(0, cut), this.map, this.options);
    this.buffer = this.buffer.slice(cut);
    return out;
  }
  end() {
    const out = (0, import_index.restore)(this.buffer, this.map, this.options);
    this.buffer = "";
    return out;
  }
};

// src/llm.js
var STRUCTURE = [
  "type",
  "role",
  "id",
  "status",
  "name",
  "tool_name",
  "toolName",
  "tool_use_id",
  "tool_call_id",
  "toolCallId",
  "call_id",
  "signature",
  "encrypted_content",
  "encrypted_index",
  "file_id",
  "media_type",
  "cache_control",
  "phase",
  "index"
];
function makeShield(options = {}) {
  const { shield, session, ...rest } = options;
  return shield ?? new import_index2.Piilite(rest);
}
var Exchange = class {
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
    if (typeof obj[key] === "string") this.leaves.push({ text: obj[key], set: (v) => obj[key] = v });
  }
  /** Mask every value inside obj[key] (tool arguments, tool results). */
  json(obj, key, skipKeys = []) {
    if (obj[key] == null) return;
    const result = walk(obj[key], (leaf) => leaf.done ? this.after.push(leaf.done) : this.leaves.push(leaf), { skipKeys });
    this.after.push(() => obj[key] = result());
  }
  /** Mask obj[key] when it is JSON in a string; other text is masked as text. */
  jsonText(obj, key) {
    const parsed = parseObject(obj[key]);
    if (!parsed) return this.text(obj, key);
    const box = { parsed };
    this.json(box, "parsed");
    this.after.push(() => obj[key] = JSON.stringify(box.parsed));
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
    if (!json) return (0, import_index2.restore)(text, this.map);
    const parsed = parseObject(text);
    return parsed ? JSON.stringify((0, import_index2.restoreObject)(parsed, this.map)) : (0, import_index2.restore)(text, this.escapedMap);
  }
  restoreObject(value) {
    return (0, import_index2.restoreObject)(value, this.map);
  }
  // values as they must appear inside a JSON string
  get escapedMap() {
    return Object.fromEntries(Object.entries(this.map).map(([k, v]) => [k, JSON.stringify(v).slice(1, -1)]));
  }
  stream(json = false) {
    return new RestoreStream(json ? this.escapedMap : this.map);
  }
};
function parseObject(text) {
  if (typeof text !== "string" || !/^\s*[[{]/.test(text)) return void 0;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" ? v : void 0;
  } catch {
    return void 0;
  }
}
var Streams = class {
  constructor(exchange) {
    this.exchange = exchange;
    this.open = /* @__PURE__ */ new Map();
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
};
function maskBlocks(ex, content) {
  if (!Array.isArray(content)) return content;
  return content.map((block) => {
    if (!block || typeof block !== "object") return block;
    const b = { ...block };
    switch (b.type) {
      case "text":
      case "input_text":
      case "output_text":
        ex.text(b, "text");
        if (b.citations) ex.json(b, "citations", [...STRUCTURE, "url", "source"]);
        break;
      case "tool_use":
      case "server_tool_use":
        ex.json(b, "input");
        break;
      case "tool_result":
        if (typeof b.content === "string") ex.jsonText(b, "content");
        else b.content = maskBlocks(ex, b.content);
        break;
      case "document":
        ex.text(b, "title");
        ex.text(b, "context");
        if (b.source?.type === "text") ex.text(b.source = { ...b.source }, "data");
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
function restoreBlocks(ex, content, json) {
  if (typeof content === "string") return ex.restore(content, json);
  if (!Array.isArray(content)) return content;
  return content.map((b) => {
    if (b?.type === "text" || b?.type === "output_text") {
      return { ...b, text: ex.restore(b.text, json), ...b.citations ? { citations: ex.restoreObject(b.citations) } : {} };
    }
    if (b?.type === "refusal") return { ...b, refusal: ex.restore(b.refusal) };
    if (b?.type === "tool_use" || b?.type === "server_tool_use") return { ...b, input: ex.restoreObject(b.input) };
    return b;
  });
}

// src/langchain.js
var KWARGS_SKIP = ["id", "type", "name", "index", "signature", "thinking", "reasoning", "reasoning_content", "encrypted_content"];
var DERIVE = /* @__PURE__ */ new Set(["bind", "bindTools", "withConfig", "withRetry", "withStructuredOutput"]);
var REFUSE = /* @__PURE__ */ new Set([
  "call",
  "predict",
  "predictMessages",
  "callPrompt",
  "generate",
  "generatePrompt",
  "_generate",
  "_call",
  "_streamResponseChunks",
  "_streamChatModelEvents",
  "streamEvents",
  "streamLog",
  "streamV2",
  "withFallbacks",
  "asTool",
  "map",
  "assign",
  "pick"
]);
var isMessage = (m) => typeof m?._getType === "function" || typeof m?.getType === "function";
function copy(message, fields) {
  const m = Object.assign(Object.create(Object.getPrototypeOf(message)), message, fields);
  if (message.lc_kwargs) m.lc_kwargs = { ...message.lc_kwargs, ...fields };
  return m;
}
function maskMessage(ex, message, finish) {
  if (Array.isArray(message)) {
    const pair = [...message];
    if (typeof pair[1] === "string") ex.text(pair, 1);
    else pair[1] = maskBlocks(ex, pair[1]);
    return () => pair;
  }
  if (typeof message === "string") {
    const box = { message };
    ex.text(box, "message");
    return () => box.message;
  }
  const f = { content: message.content };
  if (typeof f.content === "string") ex.jsonText(f, "content");
  else f.content = maskBlocks(ex, f.content);
  if (message.tool_calls?.length) {
    f.tool_calls = message.tool_calls.map((c) => {
      const call = { ...c };
      ex.json(call, "args");
      return call;
    });
  }
  if (message.additional_kwargs && Object.keys(message.additional_kwargs).length) {
    f.additional_kwargs = { ...message.additional_kwargs };
    if (f.additional_kwargs.tool_calls) {
      f.additional_kwargs.tool_calls = f.additional_kwargs.tool_calls.map((c) => {
        const call = { ...c, function: { ...c.function } };
        ex.jsonText(call.function, "arguments");
        return call;
      });
    }
    const { tool_calls, ...rest } = f.additional_kwargs;
    const box = { rest };
    ex.json(box, "rest", KWARGS_SKIP);
    finish.push(() => f.additional_kwargs = { ...box.rest, ...tool_calls ? { tool_calls } : {} });
  }
  return () => isMessage(message) ? copy(message, f) : { ...message, ...f };
}
async function maskInput(shield, session, input) {
  const ex = new Exchange(shield, session);
  const messages = typeof input?.toChatMessages === "function" ? input.toChatMessages() : input;
  const list = Array.isArray(messages) ? messages : [messages];
  const finish = [];
  const items = list.map((m) => maskMessage(ex, m, finish));
  await ex.mask();
  for (const f of finish) f();
  const masked = items.map((get) => get());
  return { ex, input: Array.isArray(messages) ? masked : masked[0] };
}
function restoreOutput(ex, out) {
  if (typeof out === "string") return ex.restore(out);
  if (!isMessage(out)) return ex.restoreObject(out);
  const f = { content: restoreBlocks(ex, out.content) };
  if (out.tool_calls) f.tool_calls = ex.restoreObject(out.tool_calls);
  if (out.additional_kwargs) f.additional_kwargs = restoreKwargs(ex, out.additional_kwargs);
  return copy(out, f);
}
function restoreKwargs(ex, kwargs) {
  if (!kwargs.tool_calls) return kwargs;
  return {
    ...kwargs,
    tool_calls: kwargs.tool_calls.map((c) => c.function ? { ...c, function: { ...c.function, arguments: ex.restore(c.function.arguments, true) } } : c)
  };
}
function concat(a, b) {
  if (a === void 0) return b;
  if (typeof a === "string" && typeof b === "string") return a + b;
  if (typeof a?.concat === "function") return a.concat(b);
  return b;
}
function withPiilite(model, options = {}) {
  const shield = makeShield(options);
  const { session } = options;
  const wrap = (target) => {
    const invoke = async (input, config) => {
      const m = await maskInput(shield, session, input);
      return restoreOutput(m.ex, await target.invoke(m.input, config));
    };
    async function* chunks(input, config) {
      const { ex, input: masked } = await maskInput(shield, session, input);
      const streams = new Streams(ex);
      let last;
      for await (const chunk of await target.stream(masked, config)) {
        if (typeof chunk === "string") {
          const text2 = streams.push("text", chunk);
          last = chunk;
          if (text2) yield text2;
          continue;
        }
        if (!isMessage(chunk)) {
          yield ex.restoreObject(chunk);
          continue;
        }
        last = chunk;
        let { content } = chunk;
        if (typeof content === "string") content = streams.push("text", content);
        else {
          content = content.map((b, i) => {
            const id = b.index ?? i;
            if (b.type === "text") return { ...b, text: streams.push(`block.${id}`, b.text ?? "") };
            if (b.type === "input_json_delta" || b.type === "tool_use") {
              return typeof b.input === "string" ? { ...b, input: streams.push(`input.${id}`, b.input, true) } : b;
            }
            return b;
          });
        }
        const tool_call_chunks = chunk.tool_call_chunks?.map((c, i) => ({
          ...c,
          args: typeof c.args === "string" ? streams.push(`tool.${c.index ?? i}`, c.args, true) : c.args
        }));
        yield rebuild(chunk, { content, tool_call_chunks, additional_kwargs: chunk.additional_kwargs?.tool_calls ? {} : chunk.additional_kwargs });
      }
      const calls = [];
      const blocks = [];
      let text = "";
      for (const id of [...streams.open.keys()]) {
        const rest = streams.end(id);
        if (!rest) continue;
        const [kind, index] = id.split(".");
        if (kind === "text") text = rest;
        else if (kind === "tool") calls.push({ index: Number(index), args: rest, type: "tool_call_chunk" });
        else blocks.push(kind === "block" ? { type: "text", index: Number(index), text: rest } : { type: "input_json_delta", index: Number(index), input: rest });
      }
      if (typeof last === "string") {
        if (text) yield text;
      } else if (text || calls.length || blocks.length) {
        yield new last.constructor({ content: blocks.length ? blocks : text, tool_call_chunks: calls, id: last.id });
      }
    }
    const stream = async (input, config) => toStream(chunks(input, config));
    const own = {
      invoke,
      stream,
      _streamIterator: chunks,
      async *transform(source, config) {
        let input;
        for await (const part of source) input = concat(input, part);
        yield* chunks(input, config);
      },
      batch: (inputs, config, batchOptions) => Promise.all(
        inputs.map((input, i) => {
          const run = invoke(input, Array.isArray(config) ? config[i] : config);
          return batchOptions?.returnExceptions ? run.catch((e) => e) : run;
        })
      )
    };
    const proxy = new Proxy(target, {
      get(t, prop) {
        if (Object.hasOwn(own, prop)) return own[prop];
        const v = Reflect.get(t, prop, t);
        if (typeof v !== "function" || prop === "constructor") return v;
        if (DERIVE.has(prop)) return (...args) => wrap(v.apply(t, args));
        if (prop === "pipe") return (...args) => v.apply(proxy, args);
        if (REFUSE.has(prop)) {
          return () => {
            throw new Error(`piilite: ${prop}() is not masked by this wrapper, so it was not run. Use invoke(), stream() or batch().`);
          };
        }
        return v.bind(t);
      }
    });
    return proxy;
  };
  return wrap(model);
}
function rebuild(chunk, fields) {
  if (!chunk.tool_call_chunks) return copy(chunk, { content: fields.content });
  return new chunk.constructor({
    ...fields,
    id: chunk.id,
    name: chunk.name,
    response_metadata: chunk.response_metadata,
    usage_metadata: chunk.usage_metadata
  });
}
function toStream(generator) {
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        const { value, done } = await generator.next();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (e) {
        controller.error(e);
      }
    },
    async cancel() {
      await generator.return?.();
    }
  });
  if (!stream[Symbol.asyncIterator]) stream[Symbol.asyncIterator] = () => generator;
  return stream;
}
var langchain_default = withPiilite;
