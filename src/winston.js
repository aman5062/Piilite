// winston format. Put it before the format that prints:
//
//   import { piiliteFormat } from "piilite/winston";
//   winston.createLogger({ format: winston.format.combine(piiliteFormat(), winston.format.json()) });
import { Piilite } from "./index.js";

const SKIP = ["level", "timestamp", "ms"];
const MESSAGE = Symbol.for("message");
const SPLAT = Symbol.for("splat");

export function piiliteFormat(options = {}) {
  const { shield, skipKeys = [], ...rest } = options;
  const s = shield ?? new Piilite(rest);
  return {
    options,
    transform(info) {
      const state = s.newState();
      // an Error logged directly keeps its message and stack in non-enumerable fields
      const plain = info instanceof Error ? { ...info, message: info.message, stack: info.stack } : { ...info };
      const out = s.redactObject(plain, { skipKeys: [...SKIP, ...skipKeys], state }).value;
      for (const sym of Object.getOwnPropertySymbols(info)) out[sym] = info[sym];
      if (typeof out[MESSAGE] === "string") out[MESSAGE] = s.detect(out[MESSAGE], state).redacted;
      if (out[SPLAT]) out[SPLAT] = s.redactObject(out[SPLAT], { state }).value;
      return out;
    },
  };
}

export default piiliteFormat;
