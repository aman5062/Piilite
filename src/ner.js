// Optional AI name detection. Rules cannot know every name; a small NER model
// finds the rest ("Kshama was upset"). Runs locally with transformers.js:
//
//   import { pipeline } from "@huggingface/transformers";
//   import { nerRecognizer } from "piilite/ner";
//   const ner = await pipeline("token-classification", "Xenova/bert-base-multilingual-cased-ner-hrl");
//   const shield = new Piilite({ recognizers: [nerRecognizer(ner)] });
//   await shield.redactAsync("Spoke to her, Kshama was upset");

const LABELS = { PER: "NAME", PERSON: "NAME", GIVENNAME: "NAME", SURNAME: "NAME" };

/**
 * @param {(text: string, options?: object) => Promise<Array<object>>} pipeline a token-classification pipeline
 * @param {{ labels?: Record<string, string>, minScore?: number, chunkSize?: number }} [options]
 *   labels: model label → piilite type, e.g. { PER: "NAME", LOC: "LOCATION" }
 */
export function nerRecognizer(pipeline, { labels = LABELS, minScore = 0.6, chunkSize = 1000 } = {}) {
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

// Models read about 512 tokens; split long text at a line or sentence end
function* pieces(text, size) {
  let pos = 0;
  while (pos < text.length) {
    let end = Math.min(text.length, pos + size);
    if (end < text.length) {
      const part = text.slice(pos, end);
      const cut = Math.max(part.lastIndexOf("\n"), part.lastIndexOf(". ") + 1, part.lastIndexOf("। ") + 1);
      const space = part.lastIndexOf(" ");
      if (cut > size / 2) end = pos + cut + 1;
      else if (space > 0) end = pos + space + 1;
    }
    yield [pos, text.slice(pos, end)];
    pos = end;
  }
}

// transformers.js returns word pieces without positions: "Ks", "##hama"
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
    if (inWord || (type && open?.type === type && prefix !== "B" && /^[ .'-]{1,2}$/.test(gap))) {
      // the rest of a word belongs to its first piece, whatever the model says about it
      if (type || inWord) {
        open.end = end;
        if (type) open.scores.push(t.score ?? 1);
        continue;
      }
    }
    open = type ? { type, start, end, scores: [t.score ?? 1] } : null;
    if (open) out.push(open);
  }
  return out
    .map((e) => ({ ...e, end: e.start + text.slice(e.start, e.end).replace(/[\s.,;:!?]+$/, "").length, score: e.scores.reduce((a, b) => a + b, 0) / e.scores.length }))
    .filter((e) => e.end - e.start > 1);
}

function find(text, piece, from) {
  const exact = text.indexOf(piece, from);
  const loose = text.toLowerCase().indexOf(piece.toLowerCase(), from);
  const at = exact >= 0 && (loose < 0 || exact <= loose) ? exact : loose;
  // a far-away hit means the token was changed by the tokenizer
  return at >= 0 && at - from < 80 ? at : -1;
}

export default nerRecognizer;
