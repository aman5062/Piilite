// Express / Connect middleware. No dependencies.
//
//   import { piiliteMiddleware } from "piilite/express";
//   app.use(express.json(), piiliteMiddleware({ preset: "dpdp" }));
//
// Redacts req.body (and optionally req.query) before your handlers see it.
// The original values stay on req.pii so you can restore an LLM answer.
import { Piilite, restore, restoreObject } from "./index.js";

export function piiliteMiddleware(options = {}) {
  const { shield = new Piilite(options), fields = ["body"], skipKeys = [], block = false, onBlock } = options;

  return function piilite(req, res, next) {
    // one set of placeholders for all fields, so [PHONE_IN_1] means one value in the whole request
    const state = shield.newState();
    for (const field of fields) {
      const input = req[field];
      if (input == null) continue;
      const { value } = shield.redactObject(input, { skipKeys, state });
      // req.query is a getter in Express 5 that parses the URL again on every
      // read, so an own property has to replace it
      Object.defineProperty(req, field, { value, writable: true, enumerable: true, configurable: true });
    }

    const count = state.total;
    req.pii = {
      count,
      redactionMap: state.map,
      restore: (text) => restore(text, state.map),
      restoreObject: (value) => restoreObject(value, state.map),
    };

    if (block && count > 0) {
      if (onBlock) return onBlock(req, res, next);
      res.statusCode = 422;
      res.setHeader?.("content-type", "application/json");
      return res.end(JSON.stringify({ error: "Request contains personal data", count }));
    }
    next();
  };
}

export default piiliteMiddleware;
