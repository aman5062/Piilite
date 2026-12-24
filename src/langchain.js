// LangChain.js wrapper for any chat model or LLM.
//
//   import { withPiilite } from "piilite/langchain";
//   const model = withPiilite(new ChatOpenAI({ model: "..." }));
//   const chain = prompt.pipe(model).pipe(new StringOutputParser());
//
// invoke, stream and batch are masked and restored; so are models made with
// bindTools(), withStructuredOutput(), withConfig() and similar.
import { Exchange, Streams, makeShield, maskBlocks, restoreBlocks } from "./llm.js";

const KWARGS_SKIP = ["id", "type", "name", "index", "signature", "thinking", "reasoning", "reasoning_content", "encrypted_content"];
// These return another runnable around the same model
const DERIVE = new Set(["bind", "bindTools", "withConfig", "withRetry", "withStructuredOutput"]);
// These send text in ways this wrapper does not mask
const REFUSE = new Set([
  "call", "predict", "predictMessages", "callPrompt", "generate", "generatePrompt", "_generate", "_call", "_streamResponseChunks",
  "_streamChatModelEvents", "streamEvents", "streamLog", "streamV2", "withFallbacks", "asTool", "map", "assign", "pick",
]);

const isMessage = (m) => typeof m?._getType === "function" || typeof m?.getType === "function";

// same class, new fields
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
    finish.push(() => (f.additional_kwargs = { ...box.rest, ...(tool_calls ? { tool_calls } : {}) }));
  }
  return () => (isMessage(message) ? copy(message, f) : { ...message, ...f });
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
    tool_calls: kwargs.tool_calls.map((c) => (c.function ? { ...c, function: { ...c.function, arguments: ex.restore(c.function.arguments, true) } } : c)),
  };
}

function concat(a, b) {
  if (a === undefined) return b;
  if (typeof a === "string" && typeof b === "string") return a + b;
  if (typeof a?.concat === "function") return a.concat(b);
  return b;
}

export function withPiilite(model, options = {}) {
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
          const text = streams.push("text", chunk);
          last = chunk;
          if (text) yield text;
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
          args: typeof c.args === "string" ? streams.push(`tool.${c.index ?? i}`, c.args, true) : c.args,
        }));
        yield rebuild(chunk, { content, tool_call_chunks, additional_kwargs: chunk.additional_kwargs?.tool_calls ? {} : chunk.additional_kwargs });
      }
      // whatever was held back because it looked like the start of a placeholder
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
      batch: (inputs, config, batchOptions) =>
        Promise.all(
          inputs.map((input, i) => {
            const run = invoke(input, Array.isArray(config) ? config[i] : config);
            return batchOptions?.returnExceptions ? run.catch((e) => e) : run;
          })
        ),
    };

    const proxy = new Proxy(target, {
      get(t, prop) {
        if (Object.hasOwn(own, prop)) return own[prop];
        const v = Reflect.get(t, prop, t);
        if (typeof v !== "function" || prop === "constructor") return v;
        if (DERIVE.has(prop)) return (...args) => wrap(v.apply(t, args));
        // a chain must hold the wrapper, not the model inside it
        if (prop === "pipe") return (...args) => v.apply(proxy, args);
        if (REFUSE.has(prop)) {
          return () => {
            throw new Error(`piilite: ${prop}() is not masked by this wrapper, so it was not run. Use invoke(), stream() or batch().`);
          };
        }
        return v.bind(t);
      },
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
    usage_metadata: chunk.usage_metadata,
  });
}

// LangChain expects a stream that is both a ReadableStream and async iterable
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
    },
  });
  if (!stream[Symbol.asyncIterator]) stream[Symbol.asyncIterator] = () => generator;
  return stream;
}

export default withPiilite;
