# Changelog

## Unreleased

- **New:** dates of birth with Hindi month names ("जन्म तिथि: 12 मई 1998"), with common spellings and short forms.
- **Fixed:** full masking (`mask-all`, and birth dates in `mask` mode) left Hindi vowel signs visible, which could give
  away the month name.

## 0.4.1

- **Fixed:** `piilite/openai` and `piilite/anthropic` sent raw text when the client was not the official SDK class (an own
  wrapper or a mock object). Such clients are masked too, and their unsupported methods throw. The official SDKs were
  not affected.
- **New:** GitHub Action that checks pull requests for Aadhaar, PAN, UPI IDs, card numbers and API keys.

## 0.4.0

**Fixed: values that were missed or mixed up**

- OTPs before the word ("482913 is your OTP"), after a long sentence and next to an amount ("OTP for transaction of
  INR 2500.00 at FLIPKART is 482913").
- `redactObject()` and the Express middleware now mask long numbers (`{ phone: 9123456780 }`) and use field names
  (`password`, `firstName`, `otp` ...). `fieldNames: false` turns the field names off.
- Express: all fields of a request share placeholders. Before, `body` and `query` could both use `[PHONE_IN_1]` and
  restore the wrong value. `block: true` also works in `mask` and `remove` mode, and `query` works on Express 5.
- Streaming: private keys and long tokens no longer leak while they arrive; a cut-off private key is masked.
- `restore()` no longer fills in placeholders that were already in the input text, or, in `mask` mode, values that
  look the same once masked.
- `mask` mode hides passwords, keys, OTPs, CVVs and birth dates completely.
- PAN with spaces or dashes, Aadhaar with dots, "12 May 98", passports of every series, SSN without dashes, the surname
  Khan and others.
- `redactObject()` keeps `Map`, `Set`, `Error` and circular references, and follows `toJSON()`.

**Fixed: false alarms** on "Hello World", "Hi Everyone", "File name: ...", "moved to AWS", "lives in peace", links to
well-known open-source projects, `127.0.0.1` and more.

**New**

- Model integrations: `piilite/openai`, `piilite/anthropic`, `piilite/ai` (Vercel AI SDK), `piilite/langchain`. Requests
  are masked, replies restored, streams and tool calls included.
- Loggers: `piilite/pino` and `piilite/winston`.
- Command line: `npx piilite scan ./logs`, `npx piilite redact file.txt`.
- MCP server: `npx piilite mcp`.
- `mode: "hash"` with a secret `hashKey`: the same value always gives the same token.
- `recognizers` option and `piilite/ner` to add an AI name model; `detectAsync()`, `redactAsync()`, `redactObjectAsync()`.
- `restoreObject()`, `redactKeys`.

**Changed (check when upgrading)**

- Unknown `types`, `exclude`, `include` and `mode` values throw. Before, `types: ["AADHAR"]` silently detected nothing.
- Test numbers (`9876543210`, `1234 5678 9012` after "aadhaar") and `@example.com` are masked by default.
  `skipFakeNumbers: true` brings the old behaviour back.
- About 2 to 4 times faster on texts above 250 KB.

## 0.3.0

- **Sessions for RAG:** `shield.session()` shares one set of placeholders across the question, passages, history and
  the restored answer. `detectAll()` / `redactAll()` scan several texts first.
- **Known values are masked everywhere:** once a value is found, later occurrences are masked even with no clue
  around them, including parts of names ("rahul" after "Rahul Sharma"), mapped to the same placeholder. Turn off
  with `propagate: false`.
- **Placeholders ignore case and spacing again** ("Rahul Sharma" = "rahul sharma", `9123456780` = `+91 91234 56780`);
  restore uses the best-capitalised spelling. `matchCase: true` keeps the 0.2.1 behaviour.
- **Streaming restore:** `createRestoreStream()` / `restoreStream()` hold back a placeholder split across chunks, in
  every form piilite restores.
- `restore()` understands spaces inside type names ("[PHONE IN 1]") and has `fuzzy: "brackets"` to leave bare words
  like `EMAIL_1` alone.
- **Company addresses are masked again by default** (a home address can follow an employer's name);
  `keepCompanyAddresses: true` leaves them. The `strict` preset no longer changes this.
- Benchmark for a RAG answer: about 8 ms to mask 9 KB of question, passages and history.

## 0.2.1

- A company's own address ("Example Technologies Pvt Ltd, Sector 62, Noida") is no longer masked by default; the
  `strict` preset still masks it.
- Placeholders are case-exact: "RAHUL" and "Rahul" get their own placeholders, so `restore()` brings each back as
  written.
- New `skipFakeNumbers` option (default `true`). Set it to `false`, or use the `strict` preset, to also mask
  test-looking numbers such as `9876543210` and `9999999999`.
- README: tests and evaluation sets live in the GitHub repository, not the npm package.

## 0.2.0

- First npm release: India-first PII detection and masking, presets, streaming, fuzzy restore, Express and React
  entry points, CommonJS build, optional OpenRedaction bridge.
