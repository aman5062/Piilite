// Walks objects for redactObject() / restoreObject(), and knows which field
// names ("phone", "firstName", "password") say what their value is.
import { digitsOf } from "./validators.js";

const LETTERS = /\p{L}{2}/u;
const digitCount = (min, max) => (v) => {
  const n = digitsOf(v).length;
  return n >= min && n <= max && /^[\d\s+().\-\/]+$/.test(v);
};
const secret = (v) => v.length >= 4 && !/\s/.test(v.trim()) && !/^(?:true|false|null|undefined|none|string|text|\*+|x+|\[.*\])$/i.test(v.trim());
const person = (v) => LETTERS.test(v) && v.length <= 80 && !/[_@<>{}\/\\=]|\d/.test(v);

// field name (lowercase, letters and digits only) → [type, does the value look right?]
const FIELD_RULES = [
  [/^(?:(?:user|login|account|admin|db|old|new|current|confirm)?(?:password|passwd|pwd|passcode|passphrase)(?:confirm(?:ation)?)?)$/, "PASSWORD", secret],
  [/^(?:api(?:key|secret)|secretkey|clientsecret|(?:access|refresh|auth|id|bearer|session|csrf)token|privatekey|accesskeysecret|secretaccesskey|webhooksecret)$/, "API_KEY", (v) => v.length >= 8 && secret(v)],
  [/^(?:(?:user|customer|contact|home|work|office|primary|secondary|alt(?:ernate)?|emergency|guardian|father|mother|parent|registered|whatsapp|billing|shipping|receiver|sender)*(?:phone|mobile|telephone|whatsapp|cell(?:phone)?|landline)(?:no|num|number)?\d?|contact(?:no|num|number)|tel|msisdn)$/, "PHONE_IN", digitCount(7, 15)],
  [/^(?:aadh?aa?r|adhaa?r)(?:card)?(?:no|num|number|id)?$/, "AADHAAR", digitCount(12, 12)],
  [/^pan(?:card)?(?:no|num|number)?$/, "PAN", (v) => /^\s*[a-z]{5}[\s-]?\d{4}[\s-]?[a-z]\s*$/i.test(v)],
  [/^(?:first|last|middle|full|given|family|sur|father|mother|husband|wife|spouse|guardian|nominee|parent|customer|patient|student|employee|candidate|applicant|cardholder|accountholder|holder|beneficiary|contact|sender|receiver|recipient|passenger|guest|maiden|legal|owner|driver|person|billing|shipping)s?name$|^surname$/, "NAME", person],
  [/^(?:(?:home|office|permanent|current|residential|billing|shipping|delivery|postal|street|mailing|correspondence|communication|present|customer|full)?address(?:line)?\d?|addr(?:ess)?(?:line)?\d?)$/, "ADDRESS", (v) => LETTERS.test(v) && /\d|,|\s/.test(v.trim()) && !/^\s*(?:0x|https?:)|@/i.test(v)],
  [/^(?:otp|onetimepassword|verificationcode|otpcode)$/, "OTP", digitCount(4, 8)],
  [/^(?:cvv2?|cvc2?|securitycode)$/, "CVV", digitCount(3, 4)],
  [/^(?:upi|atm|card|m|t|debit|credit)pin$/, "PIN_SECRET", digitCount(4, 6)],
  [/^(?:pin|postal|zip)code$/, "PINCODE", digitCount(6, 6)],
  [/^(?:card|creditcard|debitcard)(?:no|num|number)$/, "CREDIT_CARD", digitCount(12, 19)],
  [/^(?:(?:bank)?acc(?:oun)?t(?:no|num|number)|ac(?:c)?no|accno|bankaccount|bankacc(?:oun)?t|beneficiaryaccount)$/, "BANK_ACCOUNT", digitCount(6, 20)],
  [/^(?:dob|dateofbirth|birthdate|birthday)$/, "DATE_OF_BIRTH", (v) => /\d/.test(v) && v.length <= 40],
  [/^(?:passport)(?:no|num|number)?$/, "PASSPORT_IN", (v) => /^\s*[a-z][\s-]?\d[\d\s]{5,8}\s*$/i.test(v)],
  [/^(?:voter(?:id)?|epic)(?:no|num|number|card)?$/, "VOTER_ID", (v) => /^\s*[a-z]{2,3}[\d\/]{6,14}\s*$/i.test(v)],
  [/^(?:dl|drivinglicen[cs]e|licen[cs]e)(?:no|num|number)$|^drivinglicen[cs]e$/, "DRIVING_LICENSE", (v) => /\d{5}/.test(v) && v.length <= 25],
  [/^uan(?:no|num|number)?$/, "UAN", digitCount(12, 12)],
  [/^(?:ssn|socialsecuritynumber)$/, "SSN", digitCount(9, 9)],
];

// "name" alone may be a product or a tool; it is a person when the record also has one of these
const PERSON_FIELD = /^(?:email(?:id|address)?|phone(?:no|number)?|mobile(?:no|number)?|contact(?:no|number)?|dob|dateofbirth|age|gender|sex|aadhaar(?:no|number)?|pan(?:no|number)?|address|surname|relation(?:ship)?|designation|whatsapp)$/;

const keyId = (key) => String(key).toLowerCase().replace(/[^a-z0-9]/g, "");
const spaced = (key) => String(key).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_\-.]+/g, " ");

/** The PII type a field name promises for this value, or undefined. */
export function fieldType(key, value, siblings = []) {
  const id = keyId(key);
  if (id === "name") return person(value) && siblings.some((k) => PERSON_FIELD.test(keyId(k))) ? "NAME" : undefined;
  for (const [re, type, ok] of FIELD_RULES) if (re.test(id)) return ok(value) ? type : undefined;
}

const setOwn = (o, k, value) => Object.defineProperty(o, k, { value, writable: true, enumerable: true, configurable: true });

/**
 * Copy `value` and report every string and number leaf as { text, key, siblings, number, set }.
 * The copy keeps Map, Set, Date, Error and binary values, follows toJSON() like
 * JSON.stringify does, and keeps circular references circular.
 */
export function walk(value, onLeaf, { skipKeys = [], onKey } = {}) {
  const skip = new Set(skipKeys);
  const seen = new Map();

  const visit = (v, set, key, siblings) => {
    if (typeof v === "string") return onLeaf({ text: v, key, siblings, set });
    if (typeof v === "number" || typeof v === "bigint") return onLeaf({ text: String(v), number: true, key, siblings, set });
    if (!v || typeof v !== "object" || v instanceof Date || v instanceof RegExp || ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return;
    if (seen.has(v)) return set(seen.get(v));

    if (Array.isArray(v)) {
      const out = v.slice();
      seen.set(v, out);
      set(out);
      // items of `phones: [...]` are judged by the field that holds the list
      v.forEach((x, i) => visit(x, (n) => (out[i] = n), typeof key === "string" ? key.replace(/s$/i, "") : key, []));
      return;
    }
    if (v instanceof Map) {
      const entries = [...v];
      const out = new Map(entries);
      seen.set(v, out);
      set(out);
      const names = entries.map(([k]) => k);
      for (const [k, x] of entries) if (!skip.has(k)) visit(x, (n) => out.set(k, n), k, names);
      return;
    }
    if (v instanceof Set) {
      const items = [...v];
      const out = new Set();
      seen.set(v, out);
      set(out);
      items.forEach((x, i) => visit(x, (n) => (items[i] = n), key, []));
      // filled in once every leaf has its final value
      onLeaf({ done: () => items.forEach((x) => out.add(x)) });
      return;
    }
    if (v instanceof Error) {
      const out = Object.create(Object.getPrototypeOf(v));
      seen.set(v, out);
      set(out);
      for (const k of Object.getOwnPropertyNames(v)) {
        Object.defineProperty(out, k, { value: v[k], writable: true, configurable: true, enumerable: Object.prototype.propertyIsEnumerable.call(v, k) });
        if (!skip.has(k)) visit(v[k], (n) => (out[k] = n), k, []);
      }
      return;
    }
    if (typeof v.toJSON === "function") {
      const json = v.toJSON();
      if (json !== v) {
        set(json);
        return visit(json, set, key, siblings);
      }
    }
    const names = Object.keys(v);
    const out = {};
    seen.set(v, out);
    set(out);
    for (const k of names) {
      setOwn(out, k, v[k]);
      if (!skip.has(k)) visit(v[k], (n) => setOwn(out, k, n), k, names);
    }
    if (onKey) onLeaf({ done: () => renameKeys(out, onKey) });
  };

  let root = value;
  visit(value, (n) => (root = n));
  return () => root;
}

function renameKeys(obj, rename) {
  const entries = Object.entries(obj);
  const renamed = entries.map(([k, v]) => [rename(k), v]);
  if (renamed.every(([k], i) => k === entries[i][0])) return;
  for (const [k] of entries) delete obj[k];
  for (const [k, v] of renamed) setOwn(obj, k, v);
}

/** Matches for one leaf: what its field name says, plus what the rules find in it. */
export function scanLeaf(shield, leaf) {
  const { text, key, siblings, number } = leaf;
  const named = typeof key === "string" && shield.options.fieldNames !== false;
  const type = named ? fieldType(key, text, siblings) : undefined;
  if (number) {
    // small numbers are counts and prices; long ones are read together with their field name
    if (!type && text.length < 9) return [];
    const lead = named ? spaced(key) + ": " : "";
    if (!type) {
      return shield
        .scan(lead + text)
        .filter((d) => d.start >= lead.length)
        .map((d) => ({ ...d, start: d.start - lead.length, end: d.end - lead.length }));
    }
  }
  const found = shield.scan(text);
  if (!type || !shield.detects(type)) return found;
  const start = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  if (found.some((d) => d.start <= start && d.end >= end)) return found;
  const value = text.slice(start, end);
  if (shield.isAllowed(value) || shield.isTestValue(value)) return found;
  return [{ type, value, start, end, severity: "high", confidence: 0.9 }];
}
