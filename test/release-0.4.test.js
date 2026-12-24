// Regressions found while testing 0.3.0 as a new user
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";
import { Piilite, restoreObject } from "../src/index.js";
import { hmacHex, sha256 } from "../src/hash.js";
import { piiliteMiddleware } from "../src/express.js";
import { nerRecognizer } from "../src/ner.js";

const s = new Piilite();
const same = (list) => {
  for (const t of list) assert.equal(s.redact(t), t);
};
const table = (rows) => {
  for (const [input, output] of rows) assert.equal(s.redact(input), output);
};

test("OTP in the usual SMS wordings", () => {
  table([
    ["482913 is your OTP for login", "[OTP_1] is your OTP for login"],
    ["482913 is the OTP for txn of Rs.500 at Amazon", "[OTP_1] is the OTP for txn of Rs.500 at Amazon"],
    ["OTP for transaction of INR 2500.00 at FLIPKART is 482913", "OTP for transaction of INR 2500.00 at FLIPKART is [OTP_1]"],
    ["Your OTP for SBI txn of Rs 5000 is 482913", "Your OTP for SBI txn of Rs 5000 is [OTP_1]"],
    ["Dear Customer, 482913 is your one time password", "Dear Customer, [OTP_1] is your one time password"],
    ["G-482913 is your Google verification code", "G-[OTP_1] is your Google verification code"],
    ["Use 482913 to login", "Use [OTP_1] to login"],
    ["482913 aapka OTP hai", "[OTP_1] aapka OTP hai"],
  ]);
  same(["OTP sent. Your balance is 5000", "OTP is valid for 10 minutes", "110001 is your pin code area"]);
});

test("more ways to write IDs and dates", () => {
  table([
    ["PAN: ABCPS 1234 K", "PAN: [PAN_1]"],
    ["PAN ABCPS-1234-K", "PAN [PAN_1]"],
    ["aadhaar 4918.3726.5017", "aadhaar [AADHAAR_1]"],
    ["my aadhaar is 1234 5678 9012", "my aadhaar is [AADHAAR_1]"],
    ["DOB: 12 May 98", "DOB: [DATE_OF_BIRTH_1]"],
    ["DOB 12-May-1998", "DOB [DATE_OF_BIRTH_1]"],
    ["Passport No: Z1234567", "Passport No: [PASSPORT_IN_1]"],
    ["Passport No: M1234560", "Passport No: [PASSPORT_IN_1]"],
    ["SSN 123456789", "SSN [SSN_1]"],
    ["user_9123456780", "user_[PHONE_IN_1]"],
    ["Mohammed Irfan Khan visited", "[NAME_1] visited"],
  ]);
});

test("everyday text is left alone", () => {
  same([
    "Hello World! My app", "Hi Everyone, meeting at 5", "Hi Folks, update", "Dear Hiring Manager", "Dear Valued Customer",
    "File name: Budget.xlsx", "Product Name: Galaxy Phone", "Event name: Summer Sale", "Name: Production Server", "name: report.pdf",
    "product_name = Galaxy", "We moved to AWS last year", "I moved to React from Angular", "I live in peace", "delivery - pending",
    "Address: 0x7ffe1234", "github.com/nodejs/node", "https://github.com/facebook/react", "server 127.0.0.1 is up", "password: string",
    "commit ABC1234567", "Employee ID ABC1234567",
  ]);
  table([
    ["I live in Patna", "I live in [ADDRESS_1]"],
    ["shifted to 12, MG Road, Pune 411045", "shifted to [ADDRESS_1]"],
    ["see github.com/devtester42/project", "see [SOCIAL_PROFILE_1]/project"],
  ]);
});

test("redactObject uses field names and masks numbers", () => {
  const { value, redactionMap } = s.redactObject({
    phone: 9123456780, password: "hunter2abc", firstName: "Kshama", aadhaar_no: 491837265017, otp: 4821,
    address: "12 Park Lane", age: 31, price: 125000, createdAt: 1730012345678, orderId: 9123456799, phones: ["9123456781"],
  });
  assert.deepEqual(value, {
    phone: "[PHONE_IN_1]", password: "[PASSWORD_1]", firstName: "[NAME_1]", aadhaar_no: "[AADHAAR_1]", otp: "[OTP_1]",
    address: "[ADDRESS_1]", age: 31, price: 125000, createdAt: 1730012345678, orderId: 9123456799, phones: ["[PHONE_IN_2]"],
  });
  assert.deepEqual(restoreObject({ to: ["[PHONE_IN_1]"], n: 1 }, redactionMap), { to: ["9123456780"], n: 1 });
});

test("a bare name field is a person only next to personal fields", () => {
  assert.equal(s.redactObject({ name: "Kshama", email: "k@mail.test" }).value.name, "[NAME_1]");
  assert.equal(s.redactObject({ name: "get_weather", phone: "9123456780" }).value.name, "get_weather");
  assert.equal(s.redactObject({ name: "Galaxy", price: 10 }).value.name, "Galaxy");
  assert.equal(new Piilite({ fieldNames: false }).redactObject({ password: "hunter2abc" }).value.password, "hunter2abc");
  assert.equal(new Piilite({ types: ["EMAIL"] }).redactObject({ password: "hunter2abc" }).value.password, "hunter2abc");
});

test("redactObject keeps circular, Map, Set, Error, Date, URL and binary values", () => {
  const date = new Date(0);
  const input = {
    map: new Map([["phone", "9123456780"]]), set: new Set(["9123456780"]), err: new TypeError("call 9123456780"),
    url: new URL("https://a.test/?p=9123456780"), date, bytes: new Uint8Array([1, 2]), big: 9123456780n,
  };
  input.self = input;
  const { value } = s.redactObject(input);
  assert.equal(value.self, value);
  assert.equal(value.map.get("phone"), "[PHONE_IN_1]");
  assert.deepEqual([...value.set], ["[PHONE_IN_1]"]);
  assert.ok(value.err instanceof TypeError);
  assert.equal(value.err.message, "call [PHONE_IN_1]");
  assert.ok(!value.err.stack.includes("9123456780"));
  assert.equal(value.url, "https://a.test/?p=[PHONE_IN_1]");
  assert.equal(value.date, date);
  assert.equal(value.bytes, input.bytes);
  assert.equal(value.big, "[PHONE_IN_1]");
  assert.equal(input.map.get("phone"), "9123456780", "input is not changed");
});

test("redactKeys masks PII used as a key; __proto__ stays data", () => {
  assert.deepEqual(s.redactObject({ 9123456780: { ok: true } }, { redactKeys: true }).value, { "[PHONE_IN_1]": { ok: true } });
  const { value } = s.redactObject(JSON.parse('{"__proto__": {"admin": true}}'));
  assert.equal(value.admin, undefined);
  assert.equal(Object.getPrototypeOf(value), Object.prototype);
});

test("restore never fills in placeholders that were already in the text", () => {
  const r = s.detect("Earlier: [NAME_1]. My name is Rahul Sharma");
  assert.equal(r.redacted, "Earlier: [NAME_1]. My name is [NAME_2]");
  assert.equal(s.restore(r.redacted, r.redactionMap), "Earlier: [NAME_1]. My name is Rahul Sharma");
});

test("mask mode: values that look the same once masked are not restored to the wrong one", () => {
  const m = new Piilite({ mode: "mask" });
  const r = m.detect("A 7123456780, B 8123456780, C 9111122222");
  assert.deepEqual(r.redactionMap, { XXXXXX2222: "9111122222" });
  assert.equal(m.restore(r.redacted, r.redactionMap), "A XXXXXX6780, B XXXXXX6780, C 9111122222");
});

test("mask mode shows nothing of secrets", () => {
  const m = new Piilite({ mode: "mask" });
  assert.equal(m.redact("password: hunter2abc, cvv 123, OTP is 482913"), "password: XXXXXXXXXX, cvv XXX, OTP is XXXXXX");
});

test("hash mode: stable, keyed, and checked against node:crypto", () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 200]) {
    const text = "x".repeat(n);
    assert.equal(Buffer.from(sha256(new TextEncoder().encode(text))).toString("hex"), createHash("sha256").update(text).digest("hex"));
    assert.equal(hmacHex("k".repeat(n + 1), "नमस्ते"), createHmac("sha256", "k".repeat(n + 1)).update("नमस्ते").digest("hex"));
  }
  const a = new Piilite({ mode: "hash", hashKey: "0123456789abcdef" });
  const b = new Piilite({ mode: "hash", hashKey: "another-secret-key" });
  const one = a.redact("call 9123456780");
  assert.match(one, /^call \[PHONE_IN_[0-9a-f]{16}\]$/);
  assert.equal(a.redact("call +91 91234 56780"), one);
  assert.notEqual(b.redact("call 9123456780"), one);
  assert.throws(() => new Piilite({ mode: "hash" }), /hashKey/);
});

test("misspelt options throw instead of turning protection off", () => {
  assert.throws(() => new Piilite({ types: ["AADHAR"] }), /Did you mean "AADHAAR"/);
  assert.throws(() => new Piilite({ exclude: ["EMIAL"] }), /Did you mean "EMAIL"/);
  assert.throws(() => new Piilite({ include: ["LOCATON"] }), /LOCATION/);
  assert.throws(() => new Piilite({ mode: "hsah" }), /unknown mode/);
  assert.doesNotThrow(() => new Piilite({ types: ["EMP"], customPatterns: [{ type: "EMP", regex: /E\d+/g }] }));
});

test("stream: long keys and tokens never leak while they arrive", () => {
  const pem = "-----BEGIN PRIVATE KEY-----\n" + "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n".repeat(30) + "-----END PRIVATE KEY-----";
  const jwt = "eyJhbGciOiJIUzI1NiJ9." + "eyJzdWIiOiIxMjM0" + "NTY3ODkwIn0".repeat(80) + ".c2lnbmF0dXJlc2lnbmF0dXJl";
  for (const [text, bad] of [[pem, "MIIEvQ"], [jwt, "eyJhbG"]]) {
    for (const size of [1, 7, 20, 300]) {
      const st = s.createStream();
      let out = "";
      const input = `before ${text} after`;
      for (let i = 0; i < input.length; i += size) out += st.push(input.slice(i, i + size));
      out += st.end();
      assert.ok(!out.includes(bad), `chunk ${size}`);
      assert.equal(out, s.redact(input));
    }
  }
  assert.ok(!s.redact(pem.slice(0, 300)).includes("MIIEvQ"), "a cut-off key");
});

test("express: one set of placeholders for body and query, numbers and passwords masked", () => {
  const run = (options, req) => {
    let status = "next";
    const res = { end: () => (status = "blocked"), setHeader() {} };
    piiliteMiddleware(options)(req, res, () => {});
    return { req, status };
  };
  const { req } = run({ fields: ["body", "query"] }, { body: { a: "call 9123456780", password: "hunter2abc" }, query: { b: "call 9123456781" } });
  assert.deepEqual(req.body, { a: "call [PHONE_IN_1]", password: "[PASSWORD_1]" });
  assert.deepEqual(req.query, { b: "call [PHONE_IN_2]" });
  assert.equal(req.pii.restore("[PHONE_IN_1] [PHONE_IN_2]"), "9123456780 9123456781");
  // blocking also works in modes that keep no map
  for (const mode of ["remove", "mask"]) {
    assert.equal(run({ block: true, mode }, { body: { a: "7123456780", b: "8123456780" } }).status, "blocked");
  }
});

test("express 5: a query getter is replaced", () => {
  class Req {
    get query() {
      return { b: "call 9123456781" };
    }
  }
  const req = new Req();
  piiliteMiddleware({ fields: ["query"] })(req, {}, () => {});
  assert.equal(req.query.b, "call [PHONE_IN_1]");
});

test("recognizers: rules win, options apply, failures reject", async () => {
  const text = "Kshama was upset, call 9123456780";
  const found = async () => [
    { type: "NAME", start: 0, end: 6, confidence: 0.9 },
    { type: "NAME", start: 7, end: 10, confidence: 0.2 },
    { type: "PLACE", start: 23, end: 33, confidence: 1 },
  ];
  assert.equal(await new Piilite({ recognizers: [found] }).redactAsync(text), "[NAME_1] was upset, call [PHONE_IN_1]");
  assert.equal(await new Piilite({ recognizers: [found], exclude: ["NAME"] }).redactAsync(text), "Kshama was upset, call [PHONE_IN_1]");
  assert.deepEqual((await new Piilite({ recognizers: [found] }).redactObjectAsync({ note: text })).value, { note: "[NAME_1] was upset, call [PHONE_IN_1]" });
  await assert.rejects(new Piilite({ recognizers: [async () => Promise.reject(new Error("model down"))] }).redactAsync(text), /model down/);
});

test("nerRecognizer joins word pieces and finds their positions", async () => {
  const t = (word, entity, score = 0.99) => ({ word, entity, score });
  const fake = async () => [t("Then", "O"), t("Ks", "B-PER"), t("##hama", "I-PER"), t("Go", "I-PER"), t("##dke", "O"), t("met", "O"), t("Ravi", "B-PER"), t(".", "O")];
  const text = "Then Kshama Godke met Ravi.";
  const out = await nerRecognizer(fake)(text);
  assert.deepEqual(out.map((e) => text.slice(e.start, e.end)), ["Kshama Godke", "Ravi"]);
});

test("a long text with many values stays fast", () => {
  let text = "";
  for (let i = 0; i < 12000; i++) text += `user ${i} phone ${9100000000 + i * 7919} ok. `;
  const t0 = performance.now();
  assert.equal(s.scan(text).length, 12000);
  assert.ok(performance.now() - t0 < 5000);
});
