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

// src/winston.js
var winston_exports = {};
__export(winston_exports, {
  default: () => winston_default,
  piiliteFormat: () => piiliteFormat
});
module.exports = __toCommonJS(winston_exports);
var import_index = require("./index.cjs");
var SKIP = ["level", "timestamp", "ms"];
var MESSAGE = Symbol.for("message");
var SPLAT = Symbol.for("splat");
function piiliteFormat(options = {}) {
  const { shield, skipKeys = [], ...rest } = options;
  const s = shield ?? new import_index.Piilite(rest);
  return {
    options,
    transform(info) {
      const state = s.newState();
      const plain = info instanceof Error ? { ...info, message: info.message, stack: info.stack } : { ...info };
      const out = s.redactObject(plain, { skipKeys: [...SKIP, ...skipKeys], state }).value;
      for (const sym of Object.getOwnPropertySymbols(info)) out[sym] = info[sym];
      if (typeof out[MESSAGE] === "string") out[MESSAGE] = s.detect(out[MESSAGE], state).redacted;
      if (out[SPLAT]) out[SPLAT] = s.redactObject(out[SPLAT], { state }).value;
      return out;
    }
  };
}
var winston_default = piiliteFormat;
