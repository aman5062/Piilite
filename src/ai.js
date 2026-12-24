// Vercel AI SDK middleware.
//
//   import { wrapLanguageModel, generateText } from "ai";
//   import { piiliteMiddleware } from "piilite/ai";
//   const model = wrapLanguageModel({ model: openai("..."), middleware: piiliteMiddleware() });
//
// The provider only sees placeholders; text, tool calls and streams come back restored.
import { Exchange, Streams, makeShield } from "./llm.js";

export function piiliteMiddleware(options = {}) {
  const shield = makeShield(options);
  const exchanges = new WeakMap();

  const maskPrompt = (ex, prompt) =>
    prompt.map((message) => {
      const m = { ...message };
      if (typeof m.content === "string") {
        ex.text(m, "content");
        return m;
      }
      m.content = m.content.map((part) => {
        const p = { ...part };
        if (p.type === "text") ex.text(p, "text");
        else if (p.type === "tool-call") typeof p.input === "string" ? ex.jsonText(p, "input") : ex.json(p, "input");
        else if (p.type === "tool-result" && p.output) {
          p.output = { ...p.output };
          const { type } = p.output;
          if (type === "text" || type === "error-text") ex.jsonText(p.output, "value");
          else if (type === "content") {
            p.output.value = p.output.value.map((v) => {
              const c = { ...v };
              if (c.type === "text") ex.text(c, "text");
              return c;
            });
          } else if (type === "execution-denied") ex.text(p.output, "reason");
          else ex.json(p.output, "value");
        }
        return p;
      });
      return m;
    });

  const restorePart = (ex, p, json) => {
    if (p.type === "text") return { ...p, text: ex.restore(p.text, json) };
    if (p.type === "tool-call") return { ...p, input: typeof p.input === "string" ? ex.restore(p.input, true) : ex.restoreObject(p.input) };
    if (p.type === "tool-result") return { ...p, result: ex.restoreObject(p.result) };
    return p;
  };
  const isJson = (params) => params.responseFormat?.type === "json";

  return {
    specificationVersion: "v4",

    async transformParams({ params }) {
      const ex = new Exchange(shield, options.session);
      const masked = { ...params, prompt: maskPrompt(ex, params.prompt) };
      await ex.mask();
      exchanges.set(masked, ex);
      return masked;
    },

    async wrapGenerate({ doGenerate, params }) {
      const ex = exchanges.get(params);
      const result = await doGenerate();
      return { ...result, content: result.content.map((p) => restorePart(ex, p, isJson(params))) };
    },

    async wrapStream({ doStream, params }) {
      const ex = exchanges.get(params);
      const streams = new Streams(ex);
      const { stream, ...rest } = await doStream();
      const transform = new TransformStream({
        transform(part, out) {
          if (part.type === "text-delta" || part.type === "tool-input-delta") {
            const delta = streams.push(part.type + part.id, part.delta, part.type !== "text-delta" || isJson(params));
            if (delta) out.enqueue({ ...part, delta });
            return;
          }
          if (part.type === "text-end" || part.type === "tool-input-end") {
            const type = part.type.replace("end", "delta");
            const delta = streams.end(type + part.id);
            if (delta) out.enqueue({ type, id: part.id, delta });
          }
          out.enqueue(restorePart(ex, part));
        },
      });
      return { ...rest, stream: stream.pipeThrough(transform) };
    },
  };
}

export default piiliteMiddleware;
