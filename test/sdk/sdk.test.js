// The integrations against the real SDK packages, with a fake network.
// Needs Node 22 (the SDKs do), so it is run by `npm run test:sdk`.
import { test } from "node:test";
import assert from "node:assert/strict";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import pino from "pino";
import winston from "winston";
import { Writable } from "node:stream";
import { generateText, streamText, wrapLanguageModel, tool, stepCountIs } from "ai";
import { z } from "zod";
import { AIMessage, AIMessageChunk, HumanMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatGenerationChunk } from "@langchain/core/outputs";
import { StringOutputParser } from "@langchain/core/output_parsers";
import { ChatPromptTemplate } from "@langchain/core/prompts";
import { Piilite } from "../../src/index.js";
import { withPiilite as wrapOpenAI } from "../../src/openai.js";
import { withPiilite as wrapAnthropic } from "../../src/anthropic.js";
import { withPiilite as wrapLangChain } from "../../src/langchain.js";
import { piiliteMiddleware } from "../../src/ai.js";
import { piilitePino } from "../../src/pino.js";
import { piiliteFormat } from "../../src/winston.js";

const ASK = "My name is Rahul Sharma, call 9123456780";
const RAW = /Rahul|Sharma|9123456780|hunter2/;

function network(reply) {
  const sent = [];
  return {
    sent,
    fetch: async (url, init) => {
      sent.push(init.body);
      const r = reply(JSON.parse(init.body));
      if (typeof r === "string") return new Response(r, { headers: { "content-type": "text/event-stream" } });
      return new Response(JSON.stringify(r), { headers: { "content-type": "application/json" } });
    },
  };
}
const sse = (events, named) => events.map((e) => (named ? `event: ${e.type}\n` : "") + `data: ${JSON.stringify(e)}\n\n`).join("");
const clean = (sent) => {
  assert.ok(sent.length);
  for (const b of sent) assert.doesNotMatch(typeof b === "string" ? b : JSON.stringify(b), RAW);
};
const collect = async (it) => {
  const out = [];
  for await (const x of it) out.push(x);
  return out;
};
const split = (text, n = 3) => text.match(new RegExp(`[\\s\\S]{1,${n}}`, "g"));

// ------------------------------------------------------------------ OpenAI

const openai = (net, options) => wrapOpenAI(new OpenAI({ apiKey: "test", fetch: net.fetch }), options);

test("openai chat: request masked, answer and tool calls restored", async () => {
  const net = network(() => ({
    choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "Hi [NAME_1]!", tool_calls: [{ id: "c", type: "function", function: { name: "dial", arguments: '{"to":"[PHONE_IN_1]"}' } }] } }],
  }));
  const messages = [
    { role: "system", content: "Be kind" },
    { role: "user", content: [{ type: "text", text: ASK }] },
    { role: "assistant", content: null, tool_calls: [{ id: "x", type: "function", function: { name: "find", arguments: '{"phone":9123456780}' } }] },
    { role: "tool", tool_call_id: "x", content: '{"password":"hunter2","city":"Pune"}' },
  ];
  const before = JSON.stringify(messages);
  const r = await openai(net).chat.completions.create({ model: "m", messages });
  clean(net.sent);
  assert.equal(JSON.stringify(messages), before, "the caller's messages are not changed");
  assert.equal(r.choices[0].message.content, "Hi Rahul Sharma!");
  assert.equal(r.choices[0].message.tool_calls[0].function.arguments, '{"to":"9123456780"}');
});

test("openai chat stream", async () => {
  const chunk = (delta, finish_reason = null) => ({ choices: [{ index: 0, delta, finish_reason }] });
  const net = network(() =>
    sse([
      ...split("Hi [NAME_1], calling [PHONE_IN_1]").map((content) => chunk({ content })),
      ...split('{"to":"[PHONE_IN_1]"}').map((a) => chunk({ tool_calls: [{ index: 0, function: { arguments: a } }] })),
      chunk({}, "stop"),
    ]) + "data: [DONE]\n\n"
  );
  const chunks = await collect(await openai(net).chat.completions.create({ model: "m", stream: true, messages: [{ role: "user", content: ASK }] }));
  clean(net.sent);
  assert.equal(chunks.map((c) => c.choices[0].delta.content ?? "").join(""), "Hi Rahul Sharma, calling 9123456780");
  assert.equal(chunks.flatMap((c) => c.choices[0].delta.tool_calls ?? []).map((t) => t.function.arguments).join(""), '{"to":"9123456780"}');
});

test("openai responses: items, output_text, stream, stored chats", async () => {
  const output = [
    { type: "message", id: "m", role: "assistant", content: [{ type: "output_text", text: "Hi [NAME_1]", annotations: [] }] },
    { type: "function_call", call_id: "c", name: "dial", arguments: '{"to":"[PHONE_IN_1]"}' },
  ];
  const input = [
    { role: "user", content: ASK },
    { type: "function_call", call_id: "a", name: "f", arguments: '{"phone":"9123456780"}' },
    { type: "function_call_output", call_id: "a", output: "Rahul Sharma owes" },
    { type: "mcp_call", id: "z", name: "f", server_label: "s", arguments: "call 9123456780", output: "Rahul Sharma" },
  ];
  const net = network(() => ({ object: "response", output }));
  const r = await openai(net).responses.create({ model: "m", instructions: "User is Rahul Sharma", input });
  clean(net.sent);
  assert.match(net.sent[0], /"type":"mcp_call"/);
  assert.equal(r.output_text, "Hi Rahul Sharma");
  assert.equal(r.output[1].arguments, '{"to":"9123456780"}');

  const s = network(() =>
    sse([
      ...split("Hi [NAME_1]").map((delta) => ({ type: "response.output_text.delta", item_id: "m", content_index: 0, delta })),
      { type: "response.output_text.done", item_id: "m", content_index: 0, text: "Hi [NAME_1]" },
      { type: "response.output_item.done", item: output[1] },
      { type: "response.completed", response: { output } },
    ], true)
  );
  const events = await collect(await openai(s).responses.create({ model: "m", input: ASK, stream: true }));
  clean(s.sent);
  assert.equal(events.filter((e) => e.type.endsWith(".delta")).map((e) => e.delta).join(""), "Hi Rahul Sharma");
  assert.doesNotMatch(JSON.stringify(events), /\[NAME|\[PHONE/);

  await assert.rejects(openai(net).responses.create({ model: "m", input: ASK, previous_response_id: "r" }), /session/);
  await openai(net, { session: new Piilite().session() }).responses.create({ model: "m", input: ASK, previous_response_id: "r" });
});

test("openai: JSON answers stay valid JSON when a value has quotes", async () => {
  const shield = new Piilite({ customPatterns: [{ type: "NICK", regex: /Raj "The Rock"/g, priority: 99 }] });
  const net = network(() => ({ choices: [{ index: 0, message: { role: "assistant", content: '{"who":"[NICK_1]"}' } }] }));
  const r = await openai(net, { shield }).chat.completions.create({ model: "m", response_format: { type: "json_object" }, messages: [{ role: "user", content: 'I am Raj "The Rock"' }] });
  assert.equal(JSON.parse(r.choices[0].message.content).who, 'Raj "The Rock"');
});

test("openai and anthropic: calls that are not masked are refused, not sent", async () => {
  const net = network(() => ({}));
  const o = openai(net);
  assert.throws(() => o.embeddings.create({ model: "m", input: ASK }), /not masked/);
  assert.throws(() => o.chat.completions.stream({ model: "m", messages: [] }), /not masked|not a function/);
  assert.throws(() => o.post("/chat/completions", {}), /not masked/);
  assert.throws(() => o.withOptions({ timeout: 5 }).embeddings.create({ input: ASK }), /not masked/);
  const a = anthropic(net);
  assert.throws(() => a.messages.stream({ messages: [] }), /not masked|not a function/);
  assert.throws(() => a.messages.batches.create({ requests: [] }), /not masked/);
  assert.throws(() => a.beta.messages.create({ messages: [] }), /not masked/);
  assert.equal(net.sent.length, 0);
});

// ------------------------------------------------------------------ Anthropic

const anthropic = (net, options) => wrapAnthropic(new Anthropic({ apiKey: "test", fetch: net.fetch }), options);

test("anthropic: every text block masked, thinking blocks unchanged, reply restored", async () => {
  const thinking = { type: "thinking", thinking: "about [NAME_1]", signature: "sig" };
  const net = network((body) =>
    body.max_tokens
      ? { type: "message", role: "assistant", content: [thinking, { type: "text", text: "Hi [NAME_1]" }, { type: "tool_use", id: "t", name: "dial", input: { to: "[PHONE_IN_1]" } }] }
      : { input_tokens: 5 }
  );
  const params = {
    model: "m", max_tokens: 10, system: [{ type: "text", text: "Client: Rahul Sharma" }],
    messages: [
      { role: "user", content: [{ type: "text", text: ASK }, { type: "document", title: "Rahul Sharma CV", source: { type: "text", media_type: "text/plain", data: ASK } }] },
      { role: "assistant", content: [thinking, { type: "tool_use", id: "t", name: "f", input: { phone: 9123456780 } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: [{ type: "text", text: ASK }] }] },
    ],
  };
  const r = await anthropic(net).messages.create(params);
  await anthropic(net).messages.countTokens({ model: "m", system: params.system, messages: params.messages });
  clean(net.sent);
  assert.deepEqual(JSON.parse(net.sent[0]).messages[1].content[0], thinking);
  assert.deepEqual(r.content[0], thinking);
  assert.equal(r.content[1].text, "Hi Rahul Sharma");
  assert.deepEqual(r.content[2].input, { to: "9123456780" });
});

test("anthropic stream", async () => {
  const net = network(() =>
    sse([
      { type: "message_start", message: { content: [] } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      ...split("Hi [NAME_1]").map((text) => ({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } })),
      { type: "content_block_stop", index: 0 },
      { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "t", name: "dial", input: {} } },
      ...split('{"to":"[PHONE_IN_1]"}').map((partial_json) => ({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json } })),
      { type: "content_block_stop", index: 1 },
      { type: "message_stop" },
    ], true)
  );
  const events = await collect(await anthropic(net).messages.create({ model: "m", max_tokens: 10, stream: true, messages: [{ role: "user", content: ASK }] }));
  clean(net.sent);
  assert.equal(events.map((e) => e.delta?.text ?? "").join(""), "Hi Rahul Sharma");
  assert.equal(events.map((e) => e.delta?.partial_json ?? "").join(""), '{"to":"9123456780"}');
});

// ------------------------------------------------------------------ Vercel AI SDK

function fakeAiModel(steps) {
  const prompts = [];
  const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } };
  return {
    prompts, specificationVersion: "v4", provider: "fake", modelId: "fake", supportedUrls: {},
    async doGenerate({ prompt }) {
      prompts.push(prompt);
      const content = steps[prompts.length - 1];
      return { content, usage, warnings: [], finishReason: { unified: content.some((c) => c.type === "tool-call") ? "tool-calls" : "stop" } };
    },
    async doStream({ prompt }) {
      prompts.push(prompt);
      const parts = [{ type: "stream-start", warnings: [] }, { type: "text-start", id: "1" }];
      for (const delta of split(steps[0][0].text)) parts.push({ type: "text-delta", id: "1", delta });
      parts.push({ type: "text-end", id: "1" }, { type: "finish", usage, finishReason: { unified: "stop" } });
      return { stream: new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(p)); c.close(); } }) };
    },
  };
}

test("ai sdk: generateText with a tool loop", async () => {
  const model = fakeAiModel([[{ type: "tool-call", toolCallId: "1", toolName: "find", input: '{"phone":"[PHONE_IN_1]"}' }], [{ type: "text", text: "Done, [NAME_1]" }]]);
  let got;
  const r = await generateText({
    model: wrapLanguageModel({ model, middleware: piiliteMiddleware() }),
    system: "Help Rahul Sharma", prompt: ASK, stopWhen: stepCountIs(3),
    tools: { find: tool({ description: "x", inputSchema: z.object({ phone: z.string() }), execute: async (i) => ((got = i), { password: "hunter2", owner: "Rahul Sharma" }) }) },
  });
  assert.deepEqual(got, { phone: "9123456780" });
  assert.equal(r.text, "Done, Rahul Sharma");
  assert.equal(model.prompts.length, 2);
  clean(model.prompts);
});

test("ai sdk: streamText", async () => {
  const model = fakeAiModel([[{ text: "Hi [NAME_1], calling [PHONE_IN_1]" }]]);
  const r = streamText({ model: wrapLanguageModel({ model, middleware: piiliteMiddleware() }), prompt: ASK });
  assert.equal((await collect(r.textStream)).join(""), "Hi Rahul Sharma, calling 9123456780");
  clean(model.prompts);
});

// ------------------------------------------------------------------ LangChain

class FakeChat extends BaseChatModel {
  seen = [];
  _llmType() { return "fake"; }
  bindTools() { return this.withConfig({}); }
  async _generate(messages) {
    this.seen.push(JSON.stringify(messages));
    const message = new AIMessage({ content: "Hi [NAME_1]", tool_calls: [{ id: "1", name: "dial", args: { to: "[PHONE_IN_1]" } }] });
    return { generations: [{ text: "Hi [NAME_1]", message }] };
  }
  async *_streamResponseChunks(messages) {
    this.seen.push(JSON.stringify(messages));
    for (const text of split("Hi [NAME_1]")) yield new ChatGenerationChunk({ text, message: new AIMessageChunk(text) });
    for (const args of split('{"to":"[PHONE_IN_1]"}')) yield new ChatGenerationChunk({ text: "", message: new AIMessageChunk({ content: "", tool_call_chunks: [{ index: 0, id: "1", name: "dial", args, type: "tool_call_chunk" }] }) });
  }
}

test("langchain: invoke, batch, chains, bindTools, stream", async () => {
  const raw = new FakeChat({});
  const model = wrapLangChain(raw);
  const history = [
    new SystemMessage("Client is Rahul Sharma"), new HumanMessage(ASK),
    new AIMessage({ content: "", tool_calls: [{ id: "1", name: "f", args: { phone: 9123456780 } }], additional_kwargs: { tool_calls: [{ id: "1", type: "function", function: { name: "f", arguments: '{"phone":9123456780}' } }] } }),
    new ToolMessage({ tool_call_id: "1", content: '{"password":"hunter2"}' }),
  ];
  const r = await model.invoke(history);
  assert.ok(r instanceof AIMessage);
  assert.equal(r.content, "Hi Rahul Sharma");
  assert.deepEqual(r.tool_calls[0].args, { to: "9123456780" });
  assert.equal(history[1].content, ASK, "input messages are not changed");
  assert.equal((await model.batch([ASK, [["human", ASK]], [{ role: "user", content: ASK }]]))[2].content, "Hi Rahul Sharma");
  assert.equal((await model.bindTools([]).invoke(ASK)).content, "Hi Rahul Sharma");

  const chain = ChatPromptTemplate.fromMessages([["system", "Be kind"], ["human", "{q}"]]).pipe(model).pipe(new StringOutputParser());
  assert.equal(await chain.invoke({ q: ASK }), "Hi Rahul Sharma");
  assert.equal((await collect(await chain.stream({ q: ASK }))).join(""), "Hi Rahul Sharma");
  assert.equal(await model.pipe(new StringOutputParser()).invoke(ASK), "Hi Rahul Sharma");

  const chunks = await collect(await model.stream(ASK));
  const full = chunks.reduce((a, b) => a.concat(b));
  assert.equal(full.content, "Hi Rahul Sharma");
  assert.deepEqual(full.tool_calls[0].args, { to: "9123456780" });
  assert.throws(() => model.streamEvents(ASK), /not masked/);
  clean(raw.seen);
});

// ------------------------------------------------------------------ loggers

test("pino: message, objects, errors, child bindings; line stays valid", () => {
  const lines = [];
  const log = pino(piilitePino({ level: "info", serializers: { req: (r) => ({ url: r.url }) } }), { write: (l) => lines.push(l) });
  log.info({ user: { phone: 9123456780, password: "hunter2" }, req: { url: "/u?m=9123456780" } }, "I am Rahul Sharma");
  log.child({ customerName: "Rahul Sharma" }).error(new Error("failed for 9123456780"));
  clean(lines);
  for (const l of lines) {
    assert.ok(l.endsWith("}\n"));
    assert.equal(typeof JSON.parse(l).time, "number");
  }
  assert.equal(JSON.parse(lines[0]).req.url, "/u?m=[PHONE_IN_1]");
});

test("winston: message, meta, splat and errors", () => {
  const lines = [];
  const stream = new Writable({ write(c, _e, done) { lines.push(String(c)); done(); } });
  const { combine, json, splat, errors } = winston.format;
  const log = winston.createLogger({ format: combine(errors({ stack: true }), splat(), piiliteFormat(), json()), transports: [new winston.transports.Stream({ stream })] });
  log.info(ASK, { password: "hunter2" });
  log.info("user %s", "Rahul Sharma");
  log.error(new Error("failed for 9123456780"));
  assert.equal(lines.length, 3);
  clean(lines);
  assert.equal(JSON.parse(lines[0]).level, "info");
});
