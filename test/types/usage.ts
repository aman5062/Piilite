// Compiled, not run: the published types must fit the real SDK types.
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import pino from "pino";
import winston from "winston";
import { wrapLanguageModel, type LanguageModel } from "ai";
import { FakeListChatModel } from "@langchain/core/utils/testing";
import { Piilite, restoreObject } from "piilite";
import { withPiilite as openai } from "piilite/openai";
import { withPiilite as anthropic } from "piilite/anthropic";
import { withPiilite as langchain } from "piilite/langchain";
import { piiliteMiddleware } from "piilite/ai";
import { piilitePino } from "piilite/pino";
import { piiliteFormat } from "piilite/winston";
import { nerRecognizer } from "piilite/ner";

const shield = new Piilite({ mode: "hash", hashKey: "0123456789abcdef", recognizers: [nerRecognizer(async () => [])] });
const { value } = shield.redactObject({ phone: "9123456780" }, { redactKeys: true });
const phone: string = restoreObject(value, {}).phone;
const later: Promise<string> = shield.redactAsync(phone);

const o: OpenAI = openai(new OpenAI(), { shield });
const a: Anthropic = anthropic(new Anthropic(), { session: shield.session() });
const l: FakeListChatModel = langchain(new FakeListChatModel({ responses: [] }), { preset: "dpdp" });
declare const model: Parameters<typeof wrapLanguageModel>[0]["model"];
const m: LanguageModel = wrapLanguageModel({ model, middleware: piiliteMiddleware() });
pino(piilitePino({ level: "info" }, { skipKeys: ["id"] }));
winston.createLogger({ format: winston.format.combine(piiliteFormat(), winston.format.json()) });
export { o, a, l, m, later };
