// pino (9 or newer): every log line is masked just before it is written, after
// serializers have run, so `logger.info({ req, user }, "...")` is covered.
//
//   import pino from "pino";
//   import { piilitePino } from "piilite/pino";
//   const logger = pino(piilitePino({ level: "info" }));
import { Piilite } from "./index.js";

const SKIP = ["level", "time", "pid", "hostname", "reqId", "responseTime"];

/**
 * @param {object} [pinoOptions] your normal pino options
 * @param {object} [options] piilite options, `shield`, `skipKeys`
 */
export function piilitePino(pinoOptions = {}, options = {}) {
  const { shield, skipKeys = [], ...rest } = options;
  const s = shield ?? new Piilite(rest);
  const skip = [...SKIP, ...skipKeys];
  const before = pinoOptions.hooks?.streamWrite;
  const streamWrite = (line) => {
    const text = before ? before(line) : line;
    try {
      return JSON.stringify(s.redactObject(JSON.parse(text), { skipKeys: skip }).value) + "\n";
    } catch {
      return s.redact(text);
    }
  };
  return { ...pinoOptions, hooks: { ...pinoOptions.hooks, streamWrite } };
}

export default piilitePino;
