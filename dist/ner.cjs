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

// src/ner.js
var ner_exports = {};
__export(ner_exports, {
  default: () => ner_default,
  nerRecognizer: () => nerRecognizer
});
module.exports = __toCommonJS(ner_exports);
var LABELS = { PER: "NAME", PERSON: "NAME", GIVENNAME: "NAME", SURNAME: "NAME" };
function nerRecognizer(pipeline, { labels = LABELS, minScore = 0.6, chunkSize = 1e3 } = {}) {
  return async (text) => {
    const out = [];
    for (const [offset, part] of pieces(text, chunkSize)) {
      const tokens = await pipeline(part, { ignore_labels: [] });
      for (const e of group(part, tokens, labels)) {
        if (e.score < minScore) continue;
        out.push({ type: e.type, start: offset + e.start, end: offset + e.end, confidence: Math.round(e.score * 100) / 100 });
      }
    }
    return out;
  };
}
function* pieces(text, size) {
  let pos = 0;
  while (pos < text.length) {
    let end = Math.min(text.length, pos + size);
    if (end < text.length) {
      const part = text.slice(pos, end);
      const cut = Math.max(part.lastIndexOf("\n"), part.lastIndexOf(". ") + 1, part.lastIndexOf("\u0964 ") + 1);
      const space = part.lastIndexOf(" ");
      if (cut > size / 2) end = pos + cut + 1;
      else if (space > 0) end = pos + space + 1;
    }
    yield [pos, text.slice(pos, end)];
    pos = end;
  }
}
function group(text, tokens, labels) {
  const out = [];
  let pos = 0;
  let open = null;
  for (const t of tokens) {
    const piece = String(t.word ?? "").replace(/^##|^[▁Ġ]/, "").trim();
    if (!piece || /^\[(?:UNK|CLS|SEP|PAD)\]$/.test(piece)) {
      open = null;
      continue;
    }
    const start = t.start ?? find(text, piece, pos);
    if (start < 0) {
      open = null;
      continue;
    }
    const end = t.end ?? start + piece.length;
    pos = end;
    const [, prefix, name] = String(t.entity_group ?? t.entity ?? "O").match(/^(?:([BIELS])-)?(.*)$/);
    const type = labels[name.toUpperCase()];
    const gap = open ? text.slice(open.end, start) : "";
    const inWord = gap === "" && open;
    if (inWord || type && open?.type === type && prefix !== "B" && /^[ .'-]{1,2}$/.test(gap)) {
      if (type || inWord) {
        open.end = end;
        if (type) open.scores.push(t.score ?? 1);
        continue;
      }
    }
    open = type ? { type, start, end, scores: [t.score ?? 1] } : null;
    if (open) out.push(open);
  }
  return out.map((e) => ({ ...e, end: e.start + text.slice(e.start, e.end).replace(/[\s.,;:!?]+$/, "").length, score: e.scores.reduce((a, b) => a + b, 0) / e.scores.length })).filter((e) => e.end - e.start > 1);
}
function find(text, piece, from) {
  const exact = text.indexOf(piece, from);
  const loose = text.toLowerCase().indexOf(piece.toLowerCase(), from);
  const at = exact >= 0 && (loose < 0 || exact <= loose) ? exact : loose;
  return at >= 0 && at - from < 80 ? at : -1;
}
var ner_default = nerRecognizer;
