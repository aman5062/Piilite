// Anthropic SDK wrapper.
//
//   import Anthropic from "@anthropic-ai/sdk";
//   import { withPiilite } from "piilite/anthropic";
//   const client = withPiilite(new Anthropic());
//   await client.messages.create({ ... });   // masked on the way out, restored on the way back
import { Exchange, Streams, makeShield, maskBlocks, restoreBlocks, mapStream, guardClient } from "./llm.js";

export function withPiilite(client, options = {}) {
  const shield = makeShield(options);

  const maskParams = async (params) => {
    const ex = new Exchange(shield, options.session);
    const body = { ...params };
    if (typeof body.system === "string") ex.text(body, "system");
    else if (body.system) body.system = maskBlocks(ex, body.system);
    body.messages = params.messages.map((message) => {
      const m = { ...message };
      if (typeof m.content === "string") ex.text(m, "content");
      else m.content = maskBlocks(ex, m.content);
      return m;
    });
    await ex.mask();
    return { ex, body, json: Boolean(params.output_config?.format ?? params.output_format) };
  };

  async function* events(stream, ex, json) {
    const streams = new Streams(ex);
    const kinds = new Map();
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        kinds.set(event.index, "text");
        const text = streams.push(event.index, event.delta.text, json);
        if (text) yield { ...event, delta: { ...event.delta, text } };
        continue;
      }
      if (event.type === "content_block_delta" && event.delta.type === "input_json_delta") {
        kinds.set(event.index, "json");
        const partial_json = streams.push(event.index, event.delta.partial_json, true);
        if (partial_json) yield { ...event, delta: { ...event.delta, partial_json } };
        continue;
      }
      if (event.type === "content_block_delta" && event.delta.type === "citations_delta") {
        yield { ...event, delta: ex.restoreObject(event.delta) };
        continue;
      }
      if (event.type === "content_block_stop") {
        const rest = streams.end(event.index);
        const delta = kinds.get(event.index) === "json" ? { type: "input_json_delta", partial_json: rest } : { type: "text_delta", text: rest };
        if (rest) yield { type: "content_block_delta", index: event.index, delta };
      }
      yield event;
    }
  }

  return guardClient(
    client,
    "anthropic",
    {
      "messages.create": async (create, [params, ...rest]) => {
        const { ex, body, json } = await maskParams(params);
        const result = await create(body, ...rest);
        if (params.stream) return mapStream(result, (s) => events(s, ex, json));
        return { ...result, content: restoreBlocks(ex, result.content, json) };
      },
      "messages.countTokens": async (count, [params, ...rest]) => count((await maskParams(params)).body, ...rest),
    },
    ["models"]
  );
}

export default withPiilite;
