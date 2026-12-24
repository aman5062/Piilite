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

// src/pino.js
var pino_exports = {};
__export(pino_exports, {
  default: () => pino_default,
  piilitePino: () => piilitePino
});
module.exports = __toCommonJS(pino_exports);
var import_index = require("./index.cjs");
var SKIP = ["level", "time", "pid", "hostname", "reqId", "responseTime"];
function piilitePino(pinoOptions = {}, options = {}) {
  const { shield, skipKeys = [], ...rest } = options;
  const s = shield ?? new import_index.Piilite(rest);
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
var pino_default = piilitePino;
