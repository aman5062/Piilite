// OpenAI SDK wrapper, also for the many APIs that speak the OpenAI format.
//
//   import OpenAI from "openai";
//   import { withPiilite } from "piilite/openai";
//   const client = withPiilite(new OpenAI());
//   await client.chat.completions.create({ ... });   // or client.responses.create({ ... })
import { Exchange, Streams, makeShield, maskBlocks, restoreBlocks, mapStream, guardClient } from "./llm.js";

const isJsonFormat = (f) => f?.type === "json_object" || f?.type === "json_schema";

// ------------------------------------------------------------------ chat completions

function maskMessage(ex, message) {
  const m = { ...message };
  if (typeof m.content === "string") m.role === "tool" || m.role === "function" ? ex.jsonText(m, "content") : ex.text(m, "content");
  else if (m.content) m.content = maskBlocks(ex, m.content);
  if (m.refusal) ex.text(m, "refusal");
  if (m.function_call) ex.jsonText((m.function_call = { ...m.function_call }), "arguments");
  if (m.tool_calls) {
    m.tool_calls = m.tool_calls.map((call) => {
      const c = { ...call };
      if (c.function) ex.jsonText((c.function = { ...c.function }), "arguments");
      if (c.custom) ex.text((c.custom = { ...c.custom }), "input");
      return c;
    });
  }
  return m;
}

function restoreMessage(ex, message, json) {
  const m = { ...message, content: restoreBlocks(ex, message.content, json) };
  if (m.refusal) m.refusal = ex.restore(m.refusal);
  if (m.function_call) m.function_call = { ...m.function_call, arguments: ex.restore(m.function_call.arguments, true) };
  if (m.tool_calls) {
    m.tool_calls = m.tool_calls.map((c) => ({
      ...c,
      ...(c.function ? { function: { ...c.function, arguments: ex.restore(c.function.arguments, true) } } : {}),
      ...(c.custom ? { custom: { ...c.custom, input: ex.restore(c.custom.input) } } : {}),
    }));
  }
  return m;
}

async function* chatChunks(stream, ex, json) {
  const streams = new Streams(ex);
  for await (const chunk of stream) {
    const choices = (chunk.choices ?? []).map((choice) => {
      const i = choice.index;
      const delta = { ...choice.delta };
      const last = choice.finish_reason != null;
      for (const key of ["content", "refusal"]) {
        if (typeof delta[key] === "string") delta[key] = streams.push(`${i}.${key}`, delta[key], json && key === "content");
        if (last) {
          const rest = streams.end(`${i}.${key}`);
          if (rest) delta[key] = (delta[key] ?? "") + rest;
        }
      }
      if (delta.tool_calls) {
        delta.tool_calls = delta.tool_calls.map((c) => ({
          ...c,
          ...(c.function?.arguments != null
            ? { function: { ...c.function, arguments: streams.push(`${i}.tool.${c.index}`, c.function.arguments, true) } }
            : {}),
          ...(c.custom?.input != null ? { custom: { ...c.custom, input: streams.push(`${i}.custom.${c.index}`, c.custom.input) } } : {}),
        }));
      }
      if (last) {
        // arguments held back because they ended in something like a placeholder
        for (const id of [...streams.open.keys()]) {
          const [, kind, index] = id.match(new RegExp(`^${i}\\.(tool|custom)\\.(\\d+)$`)) ?? [];
          if (!kind) continue;
          const rest = streams.end(id);
          if (rest) (delta.tool_calls ??= []).push({ index: Number(index), ...(kind === "tool" ? { function: { arguments: rest } } : { custom: { input: rest } }) });
        }
      }
      return { ...choice, delta };
    });
    yield { ...chunk, choices };
  }
}

// ------------------------------------------------------------------ responses

function maskItem(ex, item) {
  const box = { item: { ...item } };
  const i = box.item;
  if (!i.type || i.type === "message") {
    if (typeof i.content === "string") ex.text(i, "content");
    else i.content = maskBlocks(ex, i.content);
  } else if (i.type === "function_call") ex.jsonText(i, "arguments");
  else if (i.type === "custom_tool_call") ex.text(i, "input");
  else if (i.type === "function_call_output" || i.type === "custom_tool_call_output") {
    if (typeof i.output === "string") ex.jsonText(i, "output");
    else i.output = maskBlocks(ex, i.output);
  } else if (i.type !== "reasoning" && i.type !== "compaction" && i.type !== "item_reference") {
    ex.unknown(box, "item");
    return () => box.item;
  }
  return () => i;
}

function restoreItem(ex, item, json) {
  if (item.type === "message") return { ...item, content: restoreBlocks(ex, item.content, json) };
  if (item.type === "function_call") return { ...item, arguments: ex.restore(item.arguments, true) };
  if (item.type === "custom_tool_call") return { ...item, input: ex.restore(item.input) };
  return item;
}

const restoreResponse = (ex, response, json) => ({
  ...response,
  ...(response.output ? { output: response.output.map((i) => restoreItem(ex, i, json)) } : {}),
  ...(typeof response.output_text === "string" ? { output_text: ex.restore(response.output_text, json) } : {}),
});

const DELTAS = {
  "response.output_text": ["text", false],
  "response.refusal": ["refusal", false],
  "response.function_call_arguments": ["arguments", true],
  "response.custom_tool_call_input": ["input", false],
};

async function* responseEvents(stream, ex, json) {
  const streams = new Streams(ex);
  for await (const event of stream) {
    const kind = event.type?.replace(/\.(?:delta|done)$/, "");
    const rule = DELTAS[kind];
    if (rule) {
      const [field, alwaysJson] = rule;
      const asJson = alwaysJson || (json && field === "text");
      const id = `${kind}.${event.item_id}.${event.content_index ?? 0}`;
      if (event.type.endsWith(".delta")) {
        const delta = streams.push(id, event.delta, asJson);
        if (delta) yield { ...event, delta };
      } else {
        const delta = streams.end(id);
        const { [field]: full, ...rest } = event;
        if (delta) yield { ...rest, type: `${kind}.delta`, delta };
        yield { ...event, [field]: ex.restore(full, asJson) };
      }
    } else if (event.response) yield { ...event, response: restoreResponse(ex, event.response, json) };
    else if (event.item) yield { ...event, item: restoreItem(ex, event.item, json) };
    else if (event.part) yield { ...event, part: restoreBlocks(ex, [event.part], json)[0] };
    else yield event;
  }
}

// ------------------------------------------------------------------ client

export function withPiilite(client, options = {}) {
  const shield = makeShield(options);
  return guardClient(
    client,
    "openai",
    {
      "chat.completions.create": async (create, [params, ...rest]) => {
        const ex = new Exchange(shield, options.session);
        const body = { ...params, messages: params.messages.map((m) => maskMessage(ex, m)) };
        if (body.prediction?.content) {
          body.prediction = { ...body.prediction };
          if (typeof body.prediction.content === "string") ex.text(body.prediction, "content");
          else body.prediction.content = maskBlocks(ex, body.prediction.content);
        }
        await ex.mask();
        const json = isJsonFormat(params.response_format);
        const result = await create(body, ...rest);
        if (params.stream) return mapStream(result, (s) => chatChunks(s, ex, json));
        return { ...result, choices: result.choices.map((c) => ({ ...c, message: restoreMessage(ex, c.message, json) })) };
      },

      "responses.create": async (create, [params, ...rest]) => {
        if ((params.previous_response_id || params.conversation) && !options.session) {
          throw new Error(
            "piilite: previous_response_id and conversation continue a chat stored by OpenAI, whose placeholders this request does not know. Pass one session per chat: withPiilite(client, { session: shield.session() })"
          );
        }
        const ex = new Exchange(shield, options.session);
        const body = { ...params };
        ex.text(body, "instructions");
        let items;
        if (typeof body.input === "string") ex.text(body, "input");
        else items = body.input?.map((i) => maskItem(ex, i));
        await ex.mask();
        if (items) body.input = items.map((get) => get());
        const json = isJsonFormat(params.text?.format);
        const result = await create(body, ...rest);
        if (params.stream) return mapStream(result, (s) => responseEvents(s, ex, json));
        return restoreResponse(ex, result, json);
      },
    },
    ["models"]
  );
}

export default withPiilite;
