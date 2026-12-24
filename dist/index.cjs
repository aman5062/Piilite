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

// src/index.js
var index_exports = {};
__export(index_exports, {
  PII_TYPES: () => PII_TYPES,
  Piilite: () => Piilite,
  RestoreStream: () => RestoreStream,
  StreamRedactor: () => StreamRedactor,
  aadhaar: () => aadhaar,
  builtinPatterns: () => builtinPatterns,
  default: () => index_default,
  detect: () => detect,
  gstin: () => gstin,
  gstinChecksum: () => gstinChecksum,
  hasPII: () => hasPII,
  luhn: () => luhn,
  pan: () => pan,
  presets: () => presets,
  redact: () => redact,
  restore: () => restore,
  restoreObject: () => restoreObject,
  scan: () => scan,
  verhoeff: () => verhoeff,
  verhoeffDigit: () => verhoeffDigit
});
module.exports = __toCommonJS(index_exports);

// src/text.js
var DIGIT_ZEROS = [2406, 2534, 2662, 2790, 2918, 3046, 3174, 3302, 3430, 65296];
function normalize(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    let ch = text[i];
    for (const zero of DIGIT_ZEROS) {
      if (code >= zero && code <= zero + 9) {
        ch = String(code - zero);
        break;
      }
    }
    if (code === 8203 || code === 65279 || code === 160 || code >= 8192 && code <= 8202) ch = " ";
    else if (code === 65312) ch = "@";
    else if (code === 8208 || code === 8209 || code === 8210 || code === 8211 || code === 8212) ch = "-";
    out += ch;
  }
  return out;
}
function contextAround(text, start, end, before = 40, after = 20) {
  return (text.slice(Math.max(0, start - before), start) + " \0 " + text.slice(end, end + after)).toLowerCase();
}
function contextBefore(text, start, before = 40) {
  return text.slice(Math.max(0, start - before), start).toLowerCase();
}
function keywords(list) {
  return new RegExp(`(?:^|[^a-z0-9])(?:${list.join("|")})(?![a-z0-9])`, "i");
}

// src/engine.js
var DEFAULT_CONFIDENCE = 0.8;
function runPattern(p, norm, opts) {
  const out = [];
  if (p.find) {
    for (const m2 of p.find(norm, opts)) out.push({ ...m2, conf: m2.confidence ?? p.confidence ?? DEFAULT_CONFIDENCE });
    return out;
  }
  let re = p.regex;
  const needIndices = p.group != null && !re.hasIndices;
  if (!re.global || needIndices) {
    const flags = new Set(re.flags.split(""));
    flags.add("g");
    if (p.group != null) flags.add("d");
    re = new RegExp(re.source, [...flags].join(""));
  }
  re.lastIndex = 0;
  let m;
  while (m = re.exec(norm)) {
    if (m[0] === "") {
      re.lastIndex++;
      continue;
    }
    let start = m.index;
    let end = start + m[0].length;
    if (p.group != null) {
      const span2 = m.indices?.[p.group];
      if (!span2) continue;
      [start, end] = span2;
    }
    if (end <= start) continue;
    const value = norm.slice(start, end);
    const ctx = p.contextOnly === "before" ? contextBefore(norm, start, p.contextWindow ?? 40) : contextAround(norm, start, end, p.contextWindow ?? 40, p.contextAfter ?? 20);
    const hasContext = p.context ? p.context.test(ctx) : false;
    if (p.requireContext && !hasContext) continue;
    if (p.negativeContext && !hasContext && p.negativeContext.test(contextBefore(norm, start, 30))) continue;
    let conf = p.confidence ?? DEFAULT_CONFIDENCE;
    if (p.validator && !p.validator(value, ctx, norm, start, end, opts)) {
      if (!(p.lenient && hasContext)) continue;
      conf = Math.min(conf, 0.7);
    } else if (hasContext) {
      conf = Math.min(1, conf + 0.15);
    }
    out.push({ start, end, conf });
  }
  return out;
}
var TRIM_HEAD = /^[\s,.;:\-–()/]+/;
var TRIM_TAIL = /[\s,;:\-–(/]+$/;
function trimSpan(text, start, end) {
  const s = text.slice(start, end);
  const head = s.match(TRIM_HEAD)?.[0].length ?? 0;
  const tail = s.slice(head).match(TRIM_TAIL)?.[0].length ?? 0;
  return [start + head, end - tail];
}
function subtract(start, end, accepted) {
  let pieces = [[start, end]];
  for (const a of accepted) {
    const next = [];
    for (const [s, e] of pieces) {
      if (a.end <= s || a.start >= e) next.push([s, e]);
      else {
        if (a.start > s) next.push([s, a.start]);
        if (a.end < e) next.push([a.end, e]);
      }
    }
    pieces = next;
  }
  return pieces;
}
function firstEndingAfter(spans, pos) {
  let lo = 0;
  let hi = spans.length;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    if (spans[mid].end > pos) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
var overlapsAny = (spans, start, end) => {
  const next = spans[firstEndingAfter(spans, start)];
  return next !== void 0 && next.start < end;
};
function findAll(text, patterns, opts) {
  if (opts.maxInputSize && text.length > opts.maxInputSize) {
    throw new RangeError(
      `piilite: input is ${text.length} characters, above maxInputSize (${opts.maxInputSize}). Split it or use the stream API.`
    );
  }
  const norm = normalize(text);
  const candidates = [];
  for (const p of patterns) {
    for (const m of runPattern(p, norm, opts)) {
      if (m.conf < opts.minConfidence) continue;
      candidates.push({ p, start: m.start, end: m.end, conf: m.conf });
    }
  }
  candidates.sort(
    (a, b) => (b.p.priority ?? 50) - (a.p.priority ?? 50) || b.end - b.start - (a.end - a.start) || a.start - b.start
  );
  const accepted = [];
  const accept = (c) => accepted.splice(firstEndingAfter(accepted, c.start), 0, c);
  for (const c of candidates) {
    if (!overlapsAny(accepted, c.start, c.end)) {
      accept(c);
      continue;
    }
    if (!c.p.region) continue;
    for (const [s, e] of subtract(c.start, c.end, accepted.filter((a) => a.start < c.end && a.end > c.start))) {
      const [ts, te] = trimSpan(norm, s, e);
      if (/[\p{L}\p{N}]{2}/u.test(norm.slice(ts, te))) accept({ ...c, start: ts, end: te });
    }
  }
  return accepted.map((a) => ({
    type: a.p.type,
    value: text.slice(a.start, a.end),
    start: a.start,
    end: a.end,
    severity: a.p.severity ?? "medium",
    confidence: Math.round(a.conf * 100) / 100,
    pattern: a.p
  }));
}

// src/validators.js
var digitsOf = (s) => s.replace(/\D/g, "");
var V_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
];
var V_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]
];
var V_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];
function verhoeff(num) {
  const d = digitsOf(num);
  if (!d) return false;
  let c = 0;
  for (let i = 0; i < d.length; i++) {
    c = V_D[c][V_P[i % 8][+d[d.length - 1 - i]]];
  }
  return c === 0;
}
function verhoeffDigit(num) {
  const d = digitsOf(num);
  let c = 0;
  for (let i = 0; i < d.length; i++) {
    c = V_D[c][V_P[(i + 1) % 8][+d[d.length - 1 - i]]];
  }
  return V_INV[c];
}
function luhn(num) {
  const d = digitsOf(num);
  if (d.length < 12) return false;
  let sum = 0;
  let dbl = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = +d[i];
    if (dbl) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}
function isJunkNumber(d) {
  if (/^(\d)\1+$/.test(d)) return true;
  return "01234567890".includes(d) || "09876543210".includes(d);
}
var isFake = (d, opts) => opts?.skipFakeNumbers === true && isJunkNumber(d);
var CARD_PREFIX = /^(?:4|5[0-8]|2[2-7]|3[47]|3[0689]|35|6|81|82)/;
function creditCard(value, _ctx, _text, _start, _end, opts) {
  const d = digitsOf(value);
  return d.length >= 13 && d.length <= 19 && CARD_PREFIX.test(d) && luhn(d) && !isFake(d, opts);
}
function aadhaar(value, _ctx, _text, _start, _end, opts) {
  const d = digitsOf(value);
  return d.length === 12 && /^[2-9]/.test(d) && !isFake(d, opts) && verhoeff(d);
}
function aadhaarVid(value, _ctx, _text, _start, _end, opts) {
  const d = digitsOf(value);
  return d.length === 16 && !isFake(d, opts) && verhoeff(d);
}
var PAN_HOLDER = "PCHFATBLJGE";
function pan(value) {
  const v = value.toUpperCase();
  return /^[A-Z]{3}[A-Z][A-Z]\d{4}[A-Z]$/.test(v) && PAN_HOLDER.includes(v[3]) && !/^0000/.test(v.slice(5, 9));
}
var GST_STATES = /* @__PURE__ */ new Set([
  ...Array.from({ length: 38 }, (_, i) => String(i + 1).padStart(2, "0")),
  "97",
  "99"
]);
var B36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
function gstinChecksum(value) {
  const v = value.toUpperCase();
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const prod = B36.indexOf(v[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(prod / 36) + prod % 36;
  }
  return B36[(36 - sum % 36) % 36];
}
function gstin(value) {
  const v = value.toUpperCase();
  return v.length === 15 && GST_STATES.has(v.slice(0, 2)) && pan(v.slice(2, 12)) && v[14] === gstinChecksum(v);
}
function iban(value) {
  const v = value.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(v)) return false;
  const re = (v.slice(4) + v.slice(0, 4)).replace(/[A-Z]/g, (c) => c.charCodeAt(0) - 55);
  let rem = 0;
  for (const ch of re) rem = (rem * 10 + +ch) % 97;
  return rem === 1;
}
function indianMobile(value, _ctx, _text, _start, _end, opts) {
  let d = digitsOf(value);
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 13 && d.startsWith("091")) d = d.slice(3);
  else if (d.length === 14 && d.startsWith("0091")) d = d.slice(4);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.length === 10 && /^[6-9]/.test(d) && !isFake(d, opts);
}
function indianLandline(value, _ctx, _text, _start, _end, opts) {
  let d = digitsOf(value);
  if (d.startsWith("91") && d.length === 12) d = d.slice(2);
  else if (d.startsWith("0") && d.length === 11) d = d.slice(1);
  else return false;
  return d.length === 10 && /^[1-5]/.test(d) && !isFake(d, opts);
}
function ipv4(value) {
  const parts = value.split(".");
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && +p <= 255 && !(p.length > 1 && p[0] === "0"));
}
function validDate(day, month, year) {
  const d = +day;
  const m = +month;
  let y = +year;
  if (String(year).length === 2) y += y > 30 ? 1900 : 2e3;
  if (m < 1 || m > 12 || d < 1 || y < 1900 || y > 2100) return false;
  return d <= new Date(y, m, 0).getDate();
}

// src/data/places.js
var STATES = [
  "andhra pradesh",
  "arunachal pradesh",
  "assam",
  "bihar",
  "chhattisgarh",
  "goa",
  "gujarat",
  "haryana",
  "himachal pradesh",
  "jharkhand",
  "karnataka",
  "kerala",
  "madhya pradesh",
  "maharashtra",
  "manipur",
  "meghalaya",
  "mizoram",
  "nagaland",
  "odisha",
  "orissa",
  "punjab",
  "rajasthan",
  "sikkim",
  "tamil nadu",
  "telangana",
  "tripura",
  "uttar pradesh",
  "uttarakhand",
  "uttaranchal",
  "west bengal",
  "andaman",
  "nicobar",
  "chandigarh",
  "dadra",
  "daman",
  "diu",
  "delhi",
  "new delhi",
  "jammu",
  "kashmir",
  "ladakh",
  "lakshadweep",
  "puducherry",
  "pondicherry",
  "ncr",
  "india"
];
var CITIES = [
  "mumbai",
  "bombay",
  "pune",
  "nagpur",
  "nashik",
  "thane",
  "navi mumbai",
  "aurangabad",
  "solapur",
  "kolhapur",
  "amravati",
  "bengaluru",
  "bangalore",
  "mysuru",
  "mysore",
  "mangaluru",
  "mangalore",
  "hubli",
  "dharwad",
  "belgaum",
  "belagavi",
  "chennai",
  "madras",
  "coimbatore",
  "madurai",
  "trichy",
  "tiruchirappalli",
  "salem",
  "tirunelveli",
  "vellore",
  "erode",
  "hyderabad",
  "secunderabad",
  "warangal",
  "vijayawada",
  "visakhapatnam",
  "vizag",
  "guntur",
  "nellore",
  "tirupati",
  "kurnool",
  "kochi",
  "cochin",
  "ernakulam",
  "thiruvananthapuram",
  "trivandrum",
  "kozhikode",
  "calicut",
  "thrissur",
  "kollam",
  "kannur",
  "kolkata",
  "calcutta",
  "howrah",
  "durgapur",
  "asansol",
  "siliguri",
  "kharagpur",
  "ahmedabad",
  "surat",
  "vadodara",
  "baroda",
  "rajkot",
  "bhavnagar",
  "jamnagar",
  "gandhinagar",
  "anand",
  "jaipur",
  "jodhpur",
  "udaipur",
  "kota",
  "ajmer",
  "bikaner",
  "alwar",
  "lucknow",
  "kanpur",
  "agra",
  "varanasi",
  "banaras",
  "prayagraj",
  "allahabad",
  "meerut",
  "ghaziabad",
  "noida",
  "greater noida",
  "bareilly",
  "aligarh",
  "moradabad",
  "gorakhpur",
  "jhansi",
  "mathura",
  "ayodhya",
  "faizabad",
  "saharanpur",
  "gurugram",
  "gurgaon",
  "faridabad",
  "panipat",
  "ambala",
  "karnal",
  "rohtak",
  "hisar",
  "sonipat",
  "ludhiana",
  "amritsar",
  "jalandhar",
  "patiala",
  "bathinda",
  "mohali",
  "bhopal",
  "indore",
  "jabalpur",
  "gwalior",
  "ujjain",
  "sagar",
  "rewa",
  "satna",
  "raipur",
  "bhilai",
  "bilaspur",
  "durg",
  "korba",
  "patna",
  "gaya",
  "bhagalpur",
  "muzaffarpur",
  "darbhanga",
  "purnia",
  "begusarai",
  "sitamarhi",
  "hajipur",
  "ara",
  "arrah",
  "chhapra",
  "motihari",
  "samastipur",
  "ranchi",
  "jamshedpur",
  "dhanbad",
  "bokaro",
  "hazaribagh",
  "deoghar",
  "bhubaneswar",
  "cuttack",
  "rourkela",
  "berhampur",
  "sambalpur",
  "puri",
  "guwahati",
  "dibrugarh",
  "silchar",
  "jorhat",
  "tezpur",
  "shillong",
  "imphal",
  "aizawl",
  "kohima",
  "dimapur",
  "agartala",
  "gangtok",
  "itanagar",
  "dehradun",
  "haridwar",
  "rishikesh",
  "haldwani",
  "roorkee",
  "nainital",
  "shimla",
  "dharamshala",
  "mandi",
  "solan",
  "srinagar",
  "leh",
  "panaji",
  "panjim",
  "margao",
  "vasco"
];
var escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
var PLACE_LIST = [...STATES, ...CITIES];
var CITY_OR_STATE = PLACE_LIST.map(escape).join("|");

// src/patterns/india.js
var STATE_CODES = "AN|AP|AR|AS|BR|CG|CH|DD|DL|DN|GA|GJ|HP|HR|JH|JK|KA|KL|LA|LD|MH|ML|MN|MP|MZ|NL|OD|OR|PB|PY|RJ|SK|TN|TR|TS|UK|UA|UP|WB";
var STATE_SET = new Set(STATE_CODES.split("|"));
var UPI_HANDLES = [
  "ok(?:axis|hdfcbank|icici|sbi)",
  "ybl",
  "ibl",
  "axl",
  "paytm",
  "pt(?:hdfc|sbi|yes|axis)",
  "upi",
  "apl",
  "yapl",
  "rapl",
  "axisbank",
  "axisb",
  "icici",
  "sbi",
  "hdfcbank",
  "kotak",
  "kmbl",
  "wa(?:icici|hdfcbank|axis|sbi)",
  "jupiteraxis",
  "fbl",
  "ikwik",
  "freecharge",
  "airtel",
  "jio",
  "idfcbank",
  "idfcfirst",
  "indus",
  "federal",
  "pnb",
  "barodampay",
  "cnrb",
  "boi",
  "unionbank",
  "uboi",
  "kbl",
  "rbl",
  "yesbank",
  "yesbankltd",
  "dbs",
  "hsbc",
  "sc",
  "citi",
  "citigold",
  "abfspay",
  "slice",
  "naviaxis",
  "superyes",
  "goaxb",
  "tapicici",
  "timecosmos",
  "postbank",
  "ippb",
  "mahb",
  "indianbank",
  "iob",
  "ucobank",
  "centralbank",
  "equitas",
  "aubank",
  "dlb",
  "kvb",
  "tmb",
  "csbpay",
  "jkb",
  "obc",
  "allbank",
  "andb",
  "vijb",
  "denabank",
  "syndicate",
  "corporation",
  "hdfcbankjd",
  "amazonpay",
  "apay",
  "okbizaxis",
  "pockets",
  "mobikwik",
  "ezeepay",
  "fam",
  "omni",
  "pingpay",
  "jarunion",
  "shriramhdfcbank",
  "yescred",
  "niyoicici",
  "cmsidfc"
].join("|");
var REFERENCE = keywords([
  "utr",
  "rrn",
  "upi ref",
  "ref",
  "ref no",
  "reference",
  "txn",
  "transaction",
  "txn id",
  "order",
  "order id",
  "invoice",
  "inv",
  "receipt",
  "ticket",
  "awb",
  "tracking",
  "pnr",
  "booking",
  "sku",
  "item",
  "product",
  "model",
  "part",
  "serial",
  "batch",
  "lot",
  "imei",
  "folio",
  "policy",
  "claim",
  "loan",
  "emi",
  "cust id"
]);
var REFERENCE_ID = keywords([
  "utr",
  "rrn",
  "upi ref",
  "ref",
  "ref no",
  "reference",
  "txn",
  "transaction",
  "txn id",
  "order",
  "order id",
  "invoice",
  "inv",
  "receipt",
  "ticket",
  "awb",
  "tracking",
  "pnr",
  "booking",
  "sku",
  "item",
  "product",
  "model",
  "part",
  "serial",
  "batch",
  "lot",
  "imei",
  "folio",
  "policy",
  "claim",
  "loan",
  "emi",
  "cust id",
  "request id",
  "req id",
  "trace id",
  "session id",
  "job id",
  "process id",
  "correlation id",
  "message id"
]);
var OTHER_CODE = keywords([
  "utr",
  "ref",
  "ref no",
  "reference",
  "txn",
  "transaction",
  "order",
  "order id",
  "invoice",
  "inv",
  "receipt",
  "ticket",
  "awb",
  "tracking",
  "pnr",
  "booking",
  "sku",
  "item",
  "product",
  "model",
  "part",
  "serial",
  "batch",
  "lot",
  "policy",
  "claim",
  "loan",
  "commit",
  "build",
  "release",
  "error",
  "error code",
  "asset",
  "coupon",
  "promo code",
  "employee id",
  "emp id",
  "employee code",
  "emp code",
  "student id",
  "roll no",
  "case",
  "case id",
  "job id"
]);
var BANKS = [
  "sbi",
  "state bank",
  "hdfc",
  "icici",
  "axis",
  "kotak",
  "pnb",
  "punjab national",
  "bob",
  "bank of baroda",
  "canara",
  "union bank",
  "boi",
  "bank of india",
  "idbi",
  "idfc",
  "indusind",
  "yes bank",
  "federal",
  "indian bank",
  "iob",
  "uco",
  "central bank",
  "bandhan",
  "au bank",
  "rbl",
  "south indian bank",
  "karnataka bank",
  "kvb",
  "city union",
  "dbs",
  "hsbc",
  "citi",
  "standard chartered",
  "paytm payments",
  "airtel payments",
  "india post",
  "ippb",
  "cooperative bank",
  "gramin bank"
];
var INSTITUTION = /\b(?:university|college|school|institute|academy|vidyalaya|vidya|mandir|road|street|nagar|sector|hospital|bank|ltd|limited|pvt|technologies|solutions|office)\b/i;
var MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
var BIRTH_LABEL = "\\bdob\\b|\\bd\\.o\\.b\\.?|date\\s+of\\s+birth|birth\\s*date|\\bborn(?:\\s+on)?|janm(?:\\s*tithi|\\s*din)?";
var HINDI_MONTHS = [
  "\u091C\u0928(?:\u0935\u0930\u0940)?",
  "(?:\u092B\u093C?|\u095E)\u0930(?:\u0935\u0930\u0940)?",
  "\u092E\u093E\u0930\u094D\u091A",
  "\u0905\u092A\u094D\u0930[\u0948\u0947]\u0932?",
  "\u092E\u0908",
  "\u091C\u0942\u0928",
  "\u091C[\u0941\u0942]\u0932(?:\u093E[\u0908\u0907])?",
  "\u0905\u0917(?:\u0938\u094D\u0924)?",
  "\u0938\u093F\u0924(?:\u0902\u092C\u0930|\u092E\u094D\u092C\u0930)?",
  "\u0905\u0915\u094D[\u091F\u0924][\u0942\u0941](?:\u092C\u0930)?",
  "\u0928\u0935(?:\u0902\u092C\u0930|\u092E\u094D\u092C\u0930)?",
  "\u0926\u093F\u0938(?:\u0902\u092C\u0930|\u092E\u094D\u092C\u0930)?"
];
var HINDI_MONTH = `(?:${HINDI_MONTHS.join("|")})[.\u0970]?`;
var DEVANAGARI = "[\u0900-\u0963\u0971-\u097F\u200C\u200D]";
var HINDI_BIRTH_LABEL = `(?<!${DEVANAGARI})\u091C\u0928\u094D\u092E(?!\\s*\u092A\u094D\u0930\u092E\u093E\u0923)(?:\\s*(?:\u0924\u093F\u0925[\u093F\u0940]|\u0926\u093F\u0928\u093E\u0902\u0915|\u0926\u093F\u0935\u0938|\u0926\u093F\u0928|\u0924\u093E\u0930\u0940\u0916)|[\u093E\u0947\u0940])?(?!${DEVANAGARI})`;
var noState = (value) => {
  const code = value.slice(0, 2).toUpperCase();
  return STATE_SET.has(code) ? code : null;
};
var plateCase = (value) => {
  const code = value.slice(0, 2);
  return code === code.toUpperCase() || !/\s/.test(value);
};
var AADHAAR_WORDS = keywords(["aadhaar", "aadhar", "adhaar", "adhar", "aadhaar card", "uid", "uidai", "\u0906\u0927\u093E\u0930", "\u0986\u09A7\u09BE\u09B0", "\u0B86\u0BA4\u0BBE\u0BB0\u0BCD", "\u0C06\u0C27\u0C3E\u0C30\u0C4D", "\u0C86\u0CA7\u0CBE\u0CB0\u0CCD", "\u0D06\u0D27\u0D3E\u0D7C", "\u0A86\u0AA7\u0ABE\u0AB0", "\u0A06\u0A27\u0A3E\u0A30"]);
var OTP_WORD = "\\botp\\b|one[\\s-]?time[\\s-]?pass(?:word|code)|\\b(?:verification|authentication|auth|login|sign-?in|security|confirmation|access) code|\u0913\u091F\u0940\u092A\u0940";
var MONEY = "(?:\\brs\\b|\\binr\\b|\u20B9)";
var NOT_MONEY = "(?<!(?:\\brs\\.?|\\binr|\u20B9)\\s*)";
var CODE = "(?<!\\d)(\\d{4,8})(?!\\d|[.,]\\d)";
var indiaPatterns = [
  // ---------------------------------------------------------------- secrets typed in chat
  {
    type: "OTP",
    regex: new RegExp(`(?:${OTP_WORD})(?:(?!${MONEY}|[.!?]\\s+[A-Za-z])[^0-9\\n]){0,24}?${NOT_MONEY}${CODE}`, "gid"),
    group: 1,
    priority: 98,
    severity: "critical",
    confidence: 0.95,
    placeholder: "[OTP_{n}]"
  },
  {
    // "OTP for transaction of INR 2500.00 at FLIPKART is 482913"
    type: "OTP",
    regex: new RegExp(`(?:${OTP_WORD})(?:(?![.!?]\\s)[^\\n]){1,120}?(?:\\b(?:is|hai)\\b|:)\\s*${CODE}`, "gid"),
    group: 1,
    priority: 98,
    severity: "critical",
    confidence: 0.9
  },
  {
    // "482913 is your OTP", "G-482913 is your Google verification code", "482913 aapka OTP hai"
    type: "OTP",
    regex: new RegExp(`(?<![\\w.,-]|\\b[A-Z]{1,3}-)(?:[A-Z]{1,3}-)?(\\d{4,8})\\s+(?:is|as|hai)?\\s*(?:(?:the|your|ur|a|my|aapka|apka|aapki|tumhara)\\s+)?(?:[A-Za-z]+\\s+){0,2}?(?:${OTP_WORD})`, "gid"),
    group: 1,
    priority: 98,
    severity: "critical",
    confidence: 0.95
  },
  {
    // "Use 482913 to login", "enter code 482913 to verify your number"
    type: "OTP",
    regex: /\b(?:use|enter|type)\s+(?:the\s+)?(?:code\s+|pin\s+)?(\d{4,8})\s+(?:to|for|as)\s+(?:your\s+|the\s+)?(?:log\s?-?in|sign\s?-?in|sign\s?-?up|verify|verification|authenticate|confirm|complete|reset|register|access)\b/gid,
    group: 1,
    priority: 98,
    severity: "critical",
    confidence: 0.9
  },
  {
    type: "PIN_SECRET",
    regex: /(?:\b(?:upi|atm|debit card|credit card|card|net ?banking)\s*pin|\bm-?pin|\bt-?pin)\b[^0-9\n]{0,16}?(\d{4,6})(?!\d)/gid,
    group: 1,
    priority: 98,
    severity: "critical",
    confidence: 0.95
  },
  // ---------------------------------------------------------------- UIDAI
  {
    // 16 digit Virtual ID, only with context because it is the same length as a card
    type: "AADHAAR_VID",
    regex: /(?<![\w])\d{4}([\s-]?)\d{4}\1\d{4}\1\d{4}(?![\w])/g,
    validator: aadhaarVid,
    context: keywords(["vid", "virtual id", "virtual-id", "aadhaar vid", "aadhar vid"]),
    requireContext: true,
    lenient: true,
    priority: 97,
    severity: "critical"
  },
  {
    type: "AADHAAR",
    regex: /(?<![A-Za-z0-9])[2-9]\d{3}([\s-]?)\d{4}\1\d{4}(?![A-Za-z0-9-])/g,
    validator: aadhaar,
    context: AADHAAR_WORDS,
    negativeContext: REFERENCE,
    lenient: true,
    priority: 93,
    severity: "critical",
    confidence: 0.85
  },
  {
    // any 12 digits right after an Aadhaar label: dots as separators, test numbers, typing mistakes
    type: "AADHAAR",
    regex: /(?<![A-Za-z0-9])\d{4}([\s.-]?)\d{4}\1\d{4}(?![A-Za-z0-9]|[\s.-]\d)/g,
    validator: (val, _ctx, _text, _start, _end, opts) => !isFake(digitsOf(val), opts),
    context: AADHAAR_WORDS,
    requireContext: true,
    contextOnly: "before",
    contextWindow: 30,
    priority: 92,
    severity: "critical",
    confidence: 0.7
  },
  // ---------------------------------------------------------------- employment / health IDs (context only)
  {
    type: "UAN",
    regex: /(?<![\w])\d{12}(?![\w])/g,
    context: keywords(["uan", "universal account number", "epf", "pf no", "pf number", "provident fund"]),
    requireContext: true,
    contextOnly: "before",
    priority: 96,
    severity: "high"
  },
  {
    type: "ESIC",
    regex: /(?<![\w])(?:\d{17}|\d{10})(?![\w])/g,
    context: keywords(["esic", "esi no", "esi number", "insurance number", "ip number"]),
    requireContext: true,
    contextOnly: "before",
    priority: 96,
    severity: "high"
  },
  {
    type: "ABHA",
    regex: /(?<![\w-])\d{2}-\d{4}-\d{4}-\d{4}(?![\w-])/g,
    context: keywords(["abha", "health id", "ndhm", "abdm", "ayushman"]),
    priority: 96,
    severity: "high"
  },
  {
    type: "ABHA",
    regex: /(?<![\w])\d{14}(?![\w])/g,
    context: keywords(["abha", "health id", "ndhm", "abdm", "ayushman"]),
    requireContext: true,
    priority: 96,
    severity: "high"
  },
  {
    type: "ABHA_ADDRESS",
    regex: /(?<![\w.\-])[a-z0-9][\w.]{2,31}@(?:abdm|sbx|ndhm)(?![\w@]|\.\w)/gi,
    priority: 95,
    severity: "high"
  },
  // ---------------------------------------------------------------- tax
  {
    type: "GSTIN",
    regex: /(?<![A-Za-z0-9])\d{2}[A-Za-z]{5}\d{4}[A-Za-z][1-9A-Za-z][Zz][0-9A-Za-z](?![A-Za-z0-9])/g,
    validator: gstin,
    context: keywords(["gst", "gstin", "gst no", "gst number"]),
    lenient: true,
    priority: 95,
    severity: "medium"
  },
  {
    type: "PAN",
    regex: /(?<![A-Za-z0-9])[A-Za-z]{5}\d{4}[A-Za-z](?![A-Za-z0-9])/g,
    validator: pan,
    context: keywords(["pan", "pan card", "pan no", "pan number", "permanent account", "\u092A\u0948\u0928"]),
    negativeContext: REFERENCE,
    lenient: true,
    priority: 90,
    severity: "critical",
    confidence: 0.85
  },
  {
    // "PAN: ABCPS 1234 K", "ABCPS-1234-K"
    type: "PAN",
    regex: /(?<![A-Za-z0-9])[A-Za-z]{5}[\s.-]{0,2}\d{4}[\s.-]{0,2}[A-Za-z](?![A-Za-z0-9])/g,
    validator: (val) => pan(val.replace(/[^A-Za-z0-9]/g, "")),
    context: keywords(["pan", "pan card", "pan no", "pan number", "permanent account", "\u092A\u0948\u0928"]),
    requireContext: true,
    contextOnly: "before",
    priority: 89,
    severity: "critical"
  },
  {
    type: "TAN",
    regex: /(?<![A-Za-z0-9])[A-Za-z]{4}\d{5}[A-Za-z](?![A-Za-z0-9])/g,
    context: keywords(["tan", "tan no", "tan number", "tax deduction"]),
    requireContext: true,
    priority: 89,
    severity: "medium"
  },
  {
    type: "CIN",
    regex: /(?<![A-Za-z0-9])[LUlu]\d{5}[A-Za-z]{2}\d{4}[A-Za-z]{3}\d{6}(?![A-Za-z0-9])/g,
    validator: (val) => STATE_SET.has(val.slice(6, 8).toUpperCase()),
    priority: 88,
    severity: "low"
  },
  // ---------------------------------------------------------------- banking
  {
    type: "UPI_ID",
    regex: new RegExp(`(?<![\\w.\\-])[\\w.\\-]{1,256}@(?:${UPI_HANDLES})(?![\\w@]|\\.\\w)`, "gi"),
    priority: 91,
    severity: "high",
    confidence: 0.9
  },
  {
    // any handle, but only when the text talks about UPI
    type: "UPI_ID",
    regex: /(?<![\w.\-])[\w.\-]{2,256}@[a-z]{2,20}(?![\w@]|\.\w)/gi,
    context: keywords(["upi", "vpa", "gpay", "google pay", "phonepe", "phone pe", "paytm", "bhim", "pay to", "send to", "upi id"]),
    requireContext: true,
    priority: 90,
    severity: "high"
  },
  {
    type: "BANK_ACCOUNT",
    regex: /(?<![\w])\d(?:[\s-]?\d){8,17}(?![\w])/g,
    validator: (val, _ctx, _text, _start, _end, opts) => !isFake(digitsOf(val), opts),
    context: keywords([
      "a/c",
      "a/c no",
      "ac no",
      "acc",
      "acc no",
      "acct",
      "account",
      "account no",
      "account number",
      "bank",
      "khata",
      "khata number",
      "saving",
      "savings",
      "current account",
      "\u092C\u0948\u0902\u0915",
      "\u0916\u093E\u0924\u093E",
      ...BANKS
    ]),
    requireContext: true,
    contextOnly: "before",
    contextWindow: 30,
    priority: 92,
    severity: "critical"
  },
  {
    type: "IFSC",
    regex: /(?<![A-Za-z0-9])[A-Za-z]{4}0[A-Za-z0-9]{6}(?![A-Za-z0-9])/g,
    validator: (val, ctx) => val === val.toUpperCase() || /ifsc/i.test(ctx),
    context: keywords(["ifsc", "ifsc code", "branch"]),
    priority: 70,
    severity: "medium"
  },
  // ---------------------------------------------------------------- phones
  {
    type: "PHONE_IN",
    regex: /(?:(?<![A-Za-z0-9+])|(?<=\.(?:com|in)))(?:(?:\+|00)\s?91[\s.-]*|91[\s.-]+|91(?=[6-9]\d{9}(?!\d))|0)?[6-9](?:[\s.-]?\d){9}(?![A-Za-z0-9])/g,
    validator: indianMobile,
    context: keywords(["phone", "mobile", "mob", "cell", "call", "contact", "whatsapp", "number", "no", "ph", "tel", "\u092B\u093C\u094B\u0928", "\u092E\u094B\u092C\u093E\u0907\u0932"]),
    negativeContext: REFERENCE_ID,
    priority: 80,
    severity: "high",
    confidence: 0.85
  },
  {
    type: "PHONE_IN",
    // landline: 0 + STD code (2-4 digits) + local number, 10 digits after the 0
    regex: /(?<![\w+])(?:\+91[\s-]?|0)[1-5]\d{1,3}[\s-]?\d{6,8}(?![\w])/g,
    validator: indianLandline,
    priority: 79,
    severity: "high"
  },
  {
    // "nine eight seven six ..." or Hinglish "nau aath saat ..."
    type: "PHONE_IN",
    regex: /(?<![a-z])(?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|double|triple|shunya|ek|do|teen|char|chaar|paanch|panch|chhe|chhah|chheh|saat|aath|nau)(?:[\s,.-]+|$)){8,}/gi,
    validator: (val) => {
      const tokens = val.toLowerCase().match(/[a-z]+/g) ?? [];
      const digits = tokens.filter((t) => t !== "double" && t !== "triple").length;
      return digits >= 7;
    },
    priority: 78,
    severity: "high"
  },
  // ---------------------------------------------------------------- government IDs
  {
    type: "VOTER_ID",
    regex: /(?<![A-Za-z0-9])[A-Za-z]{3}\d{7}(?![A-Za-z0-9])/g,
    validator: (val, ctx) => val === val.toUpperCase() || /voter|epic|election/i.test(ctx),
    negativeContext: OTHER_CODE,
    context: keywords(["voter", "voter id", "epic", "election card", "election id", "matdata", "\u092E\u0924\u0926\u093E\u0924\u093E"]),
    priority: 85,
    severity: "high",
    confidence: 0.7
  },
  {
    type: "PASSPORT_IN",
    // the label is required, so every series letter and last digit is accepted
    regex: /(?<![A-Za-z0-9])[A-Za-z][\s-]?\d{2}\s?\d{5}(?![A-Za-z0-9])/g,
    context: keywords(["passport", "passport no", "passport number", "\u092A\u093E\u0938\u092A\u094B\u0930\u094D\u091F"]),
    requireContext: true,
    priority: 87,
    severity: "critical"
  },
  {
    type: "DRIVING_LICENSE",
    regex: new RegExp(`(?<![A-Za-z0-9])(?:${STATE_CODES})[\\s-]?\\d{2}[\\s-]?(?:19|20)\\d{2}[\\s-]?\\d{7}(?!\\d)`, "gi"),
    validator: (val) => noState(val) !== null,
    context: keywords(["dl", "d.l", "driving", "licence", "license"]),
    priority: 88,
    severity: "high"
  },
  {
    // older / irregular licence numbers, only right after a licence label
    type: "DRIVING_LICENSE",
    regex: /(?:\bdl\b|\bd\.l\.|driving\s+licen[cs]e|\blicen[cs]e)\s*(?:no\.?|number|#)?\s*[:\-]?\s*([A-Za-z]{2}[\s-]?\d{1,2}[\sA-Za-z0-9\/-]{5,16}\d)(?![\w])/gid,
    group: 1,
    validator: (val) => noState(val) !== null,
    priority: 87,
    severity: "high"
  },
  {
    type: "VEHICLE_REG",
    regex: new RegExp(
      `(?<![A-Za-z0-9])(?:${STATE_CODES})[\\s-]?\\d{1,2}[\\s-]?(?:[A-Za-z]{1,3}[\\s-]?)?\\d{4}(?![A-Za-z0-9])`,
      "gi"
    ),
    validator: (val) => noState(val) !== null && plateCase(val),
    context: keywords(["vehicle", "car", "bike", "scooter", "gaadi", "gadi", "registration", "reg no", "number plate", "rc"]),
    priority: 70,
    severity: "medium"
  },
  {
    // Bharat series: 22 BH 1234 AA
    type: "VEHICLE_REG",
    regex: /(?<![A-Za-z0-9])\d{2}[\s-]?BH[\s-]?\d{4}[\s-]?[A-Z]{1,2}(?![A-Za-z0-9])/gi,
    priority: 71,
    severity: "medium"
  },
  {
    type: "RATION_CARD",
    regex: /(?:ration\s*card|राशन\s*कार्ड)\s*(?:no\.?|number|#)?\s*[:\-]?\s*([A-Za-z0-9\/-]{8,20})(?![\w])/gid,
    group: 1,
    validator: (val) => /\d{4}/.test(val),
    priority: 86,
    severity: "high"
  },
  // ---------------------------------------------------------------- dates of birth
  {
    type: "DATE_OF_BIRTH",
    regex: new RegExp(
      `(?:${BIRTH_LABEL}|\u091C\u0928\u094D\u092E(?:\\s*\u0924\u093F\u0925\u093F)?)[^0-9A-Za-z\\n]{0,12}?(?:is\\s+|hai\\s+)?(\\d{1,2}[\\/.\\-]\\d{1,2}[\\/.\\-](?:19|20)?\\d{2}|(?:19|20)\\d{2}-\\d{2}-\\d{2}|\\d{1,2}(?:st|nd|rd|th)?[\\s-]+(?:${MONTHS})[a-z]*[,'\u2019]?[\\s-]*['\u2019]?(?:19|20)?\\d{2}|(?:${MONTHS})[a-z]*\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+(?:19|20)\\d{2})(?!\\d)`,
      "gid"
    ),
    group: 1,
    validator: (val) => {
      const m = val.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
      if (m) return validDate(m[1], m[2], m[3]) || validDate(m[2], m[1], m[3]);
      const iso = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (iso) return validDate(iso[3], iso[2], iso[1]);
      return true;
    },
    priority: 75,
    severity: "high"
  },
  {
    // Hindi month names: "जन्म तिथि: 12 मई 1998", "जन्म: मई 12, 1998"
    type: "DATE_OF_BIRTH",
    regex: new RegExp(
      `(?:${BIRTH_LABEL}|${HINDI_BIRTH_LABEL})[^0-9A-Za-z\\n\u0964]{0,12}?(?:is\\s+|hai\\s+)?(\\d{1,2}[\\s.,\\/-]{0,3}${HINDI_MONTH}[\\s.,\\/-]{0,3}['\u2019]?(?:19|20)?\\d{2}|(?<!${DEVANAGARI})${HINDI_MONTH}[\\s-]{0,3}\\d{1,2}[\\s,]{1,3}(?:19|20)\\d{2})(?!\\d)`,
      "gid"
    ),
    group: 1,
    validator: (val) => {
      const [day, year] = val.match(/\d+/g);
      const name = val.match(/[\u0900-\u096f\u0971-\u097f]+/)[0];
      const month = HINDI_MONTHS.findIndex((m) => new RegExp(`^(?:${m})$`).test(name)) + 1;
      return validDate(day, month, year);
    },
    priority: 75,
    severity: "high"
  },
  // ---------------------------------------------------------------- location (opt-in)
  {
    // a city alone rarely identifies a person, and search / matching often needs it,
    // so LOCATION only runs when asked for: new Piilite({ include: ["LOCATION"] })
    type: "LOCATION",
    // each extra word must not start the next field: "Based in: Pune Open to: Full-time"
    regex: /\b(?:based\s+in|location|current\s+location|city|home\s*town|native\s+place|native|hometown|place\s+of\s+birth|birth\s*place|from|resides?\s+in)\s*[:\-]\s*([A-Z][A-Za-z.]+(?:[ \t]+(?![A-Za-z]+(?:[ \t]+[a-z]+)?[ \t]*:)[A-Z][A-Za-z.]+){0,3}(?:,[ \t]*[A-Z][A-Za-z.]+(?:[ \t]+(?![A-Za-z]+(?:[ \t]+[a-z]+)?[ \t]*:)[A-Z][A-Za-z.]+){0,2}){0,2})/gid,
    validator: (val) => /^[A-Z]/.test(val) && !INSTITUTION.test(val),
    group: 1,
    optIn: true,
    priority: 45,
    severity: "low"
  },
  {
    // "Kotputli, Rajasthan", "Andheri, Mumbai"
    type: "LOCATION",
    regex: new RegExp(`(?<![A-Za-z])[A-Z][a-z]+(?:[ \\t]+[A-Z][a-z]+)?,[ \\t]*(?:${CITY_OR_STATE})\\b(?:,[ \\t]*India\\b)?`, "gi"),
    validator: (val) => /^[A-Z]/.test(val) && /,\s*[A-Z]/.test(val) && !INSTITUTION.test(val),
    optIn: true,
    priority: 44,
    severity: "low"
  },
  // ---------------------------------------------------------------- PIN codes
  {
    type: "PINCODE",
    regex: /(?<![\w])[1-9]\d{2}\s?\d{3}(?![\w])/g,
    context: keywords(["pin", "pincode", "pin code", "postal code", "postal", "zip", "zipcode", "\u092A\u093F\u0928", "\u092A\u093F\u0928\u0915\u094B\u0921"]),
    requireContext: true,
    contextOnly: "before",
    contextWindow: 20,
    priority: 50,
    severity: "medium"
  },
  {
    // "Mumbai 400053", "Patna - 800001", "Delhi-110001"
    type: "PINCODE",
    regex: new RegExp(`(?<=\\b(?:${CITY_OR_STATE})[\\s,.-]{1,3})[1-9]\\d{2}\\s?\\d{3}(?![\\w])(?!\\s+(?:area|areas|region|zone|belt|circle|division))`, "gi"),
    priority: 50,
    severity: "medium"
  }
];

// src/patterns/global.js
var OBF_AT = String.raw`(?:\s*[\(\[\{<]\s*at\s*[\)\]\}>]\s*|\s+at\s+|\s*@\s*)`;
var OBF_DOT = String.raw`(?:\s*[\(\[\{<]\s*dot\s*[\)\]\}>]\s*|\s+dot\s+|\.)`;
var PART = "[a-z0-9_+-]{1,64}";
var PROJECT_ORG = /(?:github|gitlab|bitbucket)\.(?:com|org)\/(?:facebook|microsoft|google|googleapis|nodejs|npm|vercel|vuejs|angular|sveltejs|reactjs|kubernetes|docker|apache|openai|anthropics|huggingface|python|golang|rust-lang|tensorflow|pytorch|aws|awslabs|azure|elastic|grafana|prometheus|hashicorp|redis|mongodb|postgres|mysql|django|pallets|laravel|rails|spring-projects|expressjs|nestjs|webpack|vitejs|babel|eslint|prettier|jestjs|actions|github|gitlab-org|cloudflare|supabase|prisma|langchain-ai|razorpay|zerodha|features|topics|orgs|marketplace|collections|trending|sponsors|enterprise)\/?$/i;
var globalPatterns = [
  {
    type: "EMAIL",
    regex: /(?<![\w.+-])[a-z0-9](?:[a-z0-9._%+-]{0,63})@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,24}(?![a-z_]|-[a-z0-9])/gi,
    validator: (val, _ctx, _text, _start, _end, opts) => !/\.\./.test(val) && !(opts?.skipFakeNumbers === true && /@(?:example|test|sample)\.(?:com|org)$/i.test(val)),
    priority: 90,
    severity: "high",
    confidence: 0.95
  },
  {
    // "rahul dot sharma at gmail dot com", "rahul[at]gmail[dot]com"
    type: "EMAIL",
    regex: new RegExp(
      String.raw`(?<![\w.+-])${PART}(?:${OBF_DOT}${PART}){0,4}${OBF_AT}${PART}(?:${OBF_DOT}${PART}){0,4}${OBF_DOT}(?:com|in|co\.in|co|net|org|edu|gov|io|ai|me|info|biz|ac|nic|res|us|uk)(?![\w])`,
      "gi"
    ),
    // must actually be disguised; plain emails are handled above
    validator: (val) => /[\(\[\{<]\s*(?:at|dot)|\s(?:at|dot)\s|\s@|@\s/i.test(val),
    priority: 89,
    severity: "high"
  },
  {
    type: "CREDIT_CARD",
    regex: /(?<![\w])\d(?:[ -]?\d){12,18}(?![\w])/g,
    validator: creditCard,
    context: keywords(["card", "credit", "debit", "visa", "mastercard", "rupay", "amex", "cc"]),
    priority: 94,
    severity: "critical",
    confidence: 0.9
  },
  {
    type: "CVV",
    regex: /(?:\bcvv2?\b|\bcvc\b|card\s+verification|security\s+code)[^0-9\n]{0,12}?(\d{3,4})(?!\d)/gid,
    group: 1,
    priority: 98,
    severity: "critical",
    confidence: 0.95
  },
  {
    type: "CARD_EXPIRY",
    regex: /(?:\bexp(?:iry|iration)?\b|\bexpires\b|valid\s+(?:thru|through|till|upto|until))[^0-9\n]{0,10}?((?:0[1-9]|1[0-2])\s?[\/-]\s?(?:20)?\d{2})(?!\d)/gid,
    group: 1,
    priority: 76,
    severity: "high"
  },
  {
    type: "IBAN",
    regex: /(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?(?![A-Za-z0-9])/g,
    validator: iban,
    priority: 85,
    severity: "critical"
  },
  {
    type: "SWIFT_BIC",
    regex: /(?<![A-Za-z0-9])[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?(?![A-Za-z0-9])/g,
    context: keywords(["swift", "bic", "swift code", "bic code"]),
    requireContext: true,
    priority: 72,
    severity: "medium"
  },
  {
    type: "SSN",
    regex: /(?<![\w-])(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![\w-])/g,
    context: keywords(["ssn", "social security"]),
    priority: 84,
    severity: "critical"
  },
  {
    type: "SSN",
    regex: /(?<![\w-])(?!000|666|9\d\d)\d{3}[ -]?(?!00)\d{2}[ -]?(?!0000)\d{4}(?![\w-])/g,
    context: keywords(["ssn", "social security", "social security number"]),
    requireContext: true,
    contextOnly: "before",
    contextWindow: 30,
    priority: 83,
    severity: "critical"
  },
  {
    // international numbers other than +91 (those are handled by PHONE_IN)
    type: "PHONE",
    regex: /(?<![\w+])(?:\+|00)(?!91)[1-9]\d{0,2}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,5}){2,4}(?![\w])/g,
    validator: (val, _ctx, _text, _start, _end, opts) => {
      const d = digitsOf(val).replace(/^00/, "");
      return d.length >= 8 && d.length <= 15 && !isFake(d, opts);
    },
    priority: 77,
    severity: "high"
  },
  {
    // (415) 555-0132
    type: "PHONE",
    regex: /(?<![\w(])\(\d{3}\)\s?\d{3}[\s.-]\d{4}(?![\w])/g,
    priority: 76,
    severity: "high"
  },
  {
    type: "IP_ADDRESS",
    regex: /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])/g,
    validator: (val, ctx) => ipv4(val) && !/^(?:127\.|0\.0\.0\.0$)/.test(val) && !/\b(?:version|ver|v)\s*$/i.test(ctx.split("\0")[0]),
    priority: 60,
    severity: "medium"
  },
  {
    type: "IP_ADDRESS",
    regex: /(?<![\w:])(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}(?![\w:])|(?<![\w:])(?:[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4}(?![\w:])/gi,
    validator: (val) => /[0-9a-f]{3}/i.test(val) && (val.match(/:/g) ?? []).length >= 3,
    priority: 60,
    severity: "medium"
  },
  {
    type: "MAC_ADDRESS",
    regex: /(?<![\w:-])[0-9a-f]{2}(?:([:-])[0-9a-f]{2})(?:\1[0-9a-f]{2}){4}(?![\w:-])/gi,
    priority: 60,
    severity: "low"
  },
  {
    type: "SOCIAL_PROFILE",
    regex: /(?:https?:\/\/)?(?:www\.|[a-z]{2}\.)?(?:linkedin\.com\/in|github\.com|gitlab\.com|bitbucket\.org|twitter\.com|x\.com|instagram\.com|facebook\.com|fb\.com|t\.me|wa\.me|leetcode\.com(?:\/u)?|codechef\.com\/users|codeforces\.com\/profile|hackerrank\.com(?:\/profile)?|geeksforgeeks\.org\/user|auth\.geeksforgeeks\.org\/user|kaggle\.com|medium\.com|dev\.to|behance\.net|dribbble\.com|stackoverflow\.com\/users\/\d+|youtube\.com\/(?:@|c\/|channel\/)?|threads\.net\/@?|hashnode\.com\/@)\/?@?[A-Za-z0-9_.\-%]{2,100}(?:\/(?![A-Za-z0-9]))?/gi,
    validator: (val) => !PROJECT_ORG.test(val) && !/\/(?:login|signup|share|sharer|home|explore|search|about|help|settings|intent|hashtag|problems|contest|discuss|jobs|pricing|features)\b/i.test(val),
    priority: 86,
    severity: "medium"
  },
  {
    // "GitHub: handle", "Leetcode (handle)", "LinkedIn - handle"
    type: "SOCIAL_PROFILE",
    regex: /\b(?:github|gitlab|leetcode|linkedin|codechef|codeforces|hackerrank|hackerearth|kaggle|gfg|geeksforgeeks|twitter|insta(?:gram)?|medium|behance|dribbble|telegram|discord)\s*(?:id|handle|username|profile)?\s*(?::|-|\(|=)\s*@?([A-Za-z0-9][A-Za-z0-9_.\-]{2,60})(?=\)|[\s,|;]|$)/gid,
    group: 1,
    // a handle has a digit, "_", "-", ".", camelCase, or is a long lowercase word; "Projects" is not one
    validator: (val) => /\d|[_.-]|[a-z][A-Z]/.test(val) || val.length >= 6 && /^[a-z]+$/.test(val),
    priority: 85,
    severity: "medium"
  },
  {
    // LinkedIn vanity slug with its generated suffix: "first-last-a1b2c3d4e"
    type: "SOCIAL_PROFILE",
    regex: /(?<![\w\/-])[a-z]+(?:-[a-z]+){1,4}-[0-9a-f]{6,12}(?![\w-])/g,
    validator: (val) => /\d/.test(val.split("-").pop()),
    priority: 84,
    severity: "medium"
  },
  {
    type: "IMEI",
    regex: /(?<![\w])\d{15}(?![\w])/g,
    validator: (val) => luhn(val),
    context: keywords(["imei"]),
    requireContext: true,
    priority: 83,
    severity: "medium"
  }
];

// src/patterns/secrets.js
var secretPatterns = [
  { type: "PRIVATE_KEY", regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----[\s\S]+?-----END (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g },
  // a key that was cut off, or is still arriving in a stream, has no END line yet
  { type: "PRIVATE_KEY", regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----(?:\s|\\[rn])*(?:[A-Za-z-]+: [^\n]*\n\s*)*[A-Za-z0-9+/=]{16,}(?:(?:\s|\\[rn])+[A-Za-z0-9+/=]+)*/g, priority: 99 },
  { type: "API_KEY", regex: /(?<![\w-])sk-ant-[A-Za-z0-9_-]{20,}/g },
  { type: "API_KEY", regex: /(?<![\w-])sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}(?![\w-])/g },
  { type: "API_KEY", regex: /(?<![\w])(?:AKIA|ASIA)[0-9A-Z]{16}(?![\w])/g },
  { type: "API_KEY", regex: /(?<![\w])AIza[0-9A-Za-z_-]{35}(?![\w-])/g },
  { type: "API_KEY", regex: /(?<![\w])(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})(?![\w])/g },
  { type: "API_KEY", regex: /(?<![\w])(?:sk|rk|pk)_(?:live|test)_[0-9A-Za-z]{16,}(?![\w])/g },
  { type: "API_KEY", regex: /(?<![\w])rzp_(?:live|test)_[A-Za-z0-9]{14,}(?![\w])/g },
  { type: "API_KEY", regex: /(?<![\w])xox[abprs]-[A-Za-z0-9-]{10,}(?![\w])/g },
  { type: "API_KEY", regex: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9\/]+/g },
  { type: "API_KEY", regex: /(?<![\w])(?:npm_[A-Za-z0-9]{36}|pypi-[A-Za-z0-9_-]{50,}|glpat-[A-Za-z0-9_-]{20})(?![\w])/g },
  { type: "JWT", regex: /(?<![\w-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?![\w-])/g },
  { type: "BEARER_TOKEN", regex: /\bBearer\s+([A-Za-z0-9\-._~+/]{20,}=*)/gd, group: 1 },
  {
    type: "CONNECTION_STRING",
    regex: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?|mssql|sqlserver):\/\/[^\s:@\/]+:[^\s@\/]+@[^\s"'<>]+/gi
  },
  { type: "URL_CREDENTIALS", regex: /\bhttps?:\/\/[^\s:@\/]+:([^\s@\/]+)@/gid, group: 1 },
  {
    type: "PASSWORD",
    regex: /(?:\bpassword|\bpasswd|\bpwd|\bpasscode|\bpass\s?word)["']?\s*(?:is|hai|:|=|-)\s*["']?([^\s"',;]{4,64})/gid,
    group: 1,
    validator: (val) => !/^(?:incorrect|wrong|required|invalid|expired|weak|strong|changed|reset|empty|missing|mandatory|correct|same|different|updated|sent|not|too|the|your|my|is|hai|kya|ki|ke|ka|hidden|protected|string|text|null|undefined|true|false|none|optional|\*+|x+)$/i.test(val)
  },
  {
    type: "API_KEY",
    regex: /(?:api[_-]?key|api[_-]?secret|secret[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|private[_-]?key)["']?\s*[:=]\s*["']?([A-Za-z0-9_\-./+=]{16,})/gid,
    group: 1
  }
].map((p) => ({ priority: 100, severity: "critical", confidence: 0.95, ...p }));

// src/data/names.js
var FIRST_NAMES = new Set(`
aarav aarush aayush abhay abhijeet abhijit abhinav abhishek aditya adil afzal ajay ajit akash akhil akshay alok
aman amit amitabh amol anand anant aniket anil anirudh ankit ankur anmol anoop anshul anuj anup anurag arijit
arjun arnav arun arvind ashish ashok ashutosh ashwin atul avinash ayaan ayush azhar balaji bharat bhavesh bhushan
chetan chirag darshan deepesh devendra dhananjay dharmendra dheeraj dhruv dilip dinesh gaurav girish gopal govind
gurpreet harish harsh harshit hemant himanshu hitesh imran irfan ishaan jagdish jatin jayant jayesh jitendra karan
kartik kaushik keshav kishore krishnan kunal lalit lokesh madhav mahesh manish manoj mayank mihir mohit mohan mukesh
mukul nachiket nadeem naman narendra naresh naveen navin neeraj nikhil nilesh niraj nishant nitin nitesh omkar
pankaj paras parth pavan pawan piyush pradeep prakash pramod pranav prasad prashant prateek pratik praveen
prithvi pritam puneet rahul rajat rajeev rajendra rajesh rajiv rakesh ramesh ranjit ravi rishabh rishi ritesh
rohan rohit sachin sahil sai sameer samir sandeep sanjay sanjeev santosh sarthak satish saurabh shailesh shankar
shantanu sharad shashank shekhar shivam shreyas shubham siddharth siddhant sohail somnath subhash sudhir sujit
sumit sunil suraj suresh sushant swapnil tarun tushar uday umesh utkarsh vaibhav varun vedant vicky vijay vikas
vikram vinay vineet vinod vipin vishal vishnu vivek yash yashwant yogesh yuvraj zubair mohd mohammad mohammed
muhammad md abdul ahmad ahmed arif asif faisal farhan iqbal javed junaid kamran khalid mujeeb nasir rizwan
salman shahid shakeel shoaib tariq wasim yusuf zaid zakir aslam salim sajid rashid harpreet jaspreet manpreet
simranjeet gurdeep jaswinder kuldeep navdeep rajinder sukhwinder balwinder hardeep amandeep lovepreet
murali senthil karthik karthikeyan arumugam balu ganesan murugesan ramasamy saravanan selvaraj sivakumar
venkat venkatesh srinivas srinivasan sudhakar suresh raghav raghavendra ramana nagaraj manjunath basavaraj
chandrashekhar anoop biju shibu sreejith sreekanth subin vineeth jibin jithin arnab sourav soumya subhajit
debashish debasis partha pritam sayan sudip suman tanmay indranil anirban abhirup
aarti aditi aishwarya akanksha alka amrita ananya anita anjali ankita anu anupama anushka aparna archana
arpita arti bhavana bhavna chitra deepa deepika deepti devika divya diya gauri harshita isha ishita jaya
jyoti kajal kalpana kamala kavita kavya khushi komal kriti lata madhuri mamta manisha mansi meena meenakshi
megha meghna monika nandini neelam neha nidhi nikita nisha nishita pallavi pooja poonam prachi pragya
pratibha preeti preeti priya priyanka puja radha radhika rashmi reena rekha renu richa ritu riya rohini
ruchi rupali sadhana sakshi sangeeta sanjana sapna sarita shalini shikha shilpa shivani shraddha shreya
shruti simran sneha sonal sonali sonam sonia suman sunita supriya swati tanvi tanya trisha uma urmila
vandana varsha vidya vineeta yamini zoya ayesha farah fatima nazia noor rubina sana shabana shaheen
tabassum yasmin gurleen harleen jasleen navneet manjeet parminder kiranjeet lakshmi saraswati padma
revathi kavitha sangeetha anitha sumathi geetha latha malathi priyadarshini dhanya sreeja aswathy

aadarsh aakash aarnav abhimanyu achyut adarsh adinath advait agastya ajinkya akhilesh alankar ambar amitesh
amrit anay anirban anshuman antariksh anubhav apoorv arpit aryan ashwath atharv avdhesh balram bhanu bhaskar
bhupendra bipin brajesh chaitanya chandramohan charan daksh debojyoti deepanshu devansh devashish dhairya
dharam dushyant ganesh gaurang ghanshyam gopinath gulshan gyan hari haresh harinder hemendra hrithik indrajit
ishwar jagannath jagjit janardan jeevan jignesh kailash kalyan kamal kanhaiya kapil karthick kartikeya ketan
kirti krish kshitij lakshya laxman madhukar mahavir mahendra mangesh manohar manthan mayur milind mithun
mridul mrinal nagendra nakul nandan narayan navneet nihar nikunj nilay nimesh nirmal nitish ojas omprakash
pallav paramjit parag parikshit pradyumna prajwal pranay prashanth pravin prem prince pulkit purushottam
raghu raghunath rajan rajkumar rajnish rakshit ramakant ramesh ranveer ratan ravindra ritwik rohtash ronak
rudra rupesh sachchidanand sagar sahdev sameep samarth sanchit sandesh sangram sanket saransh sarvesh satyam
satyendra saurav shailendra shankar sharvan shashi shaurya shiv shivendra shrikant shyam siddhesh som subodh
sudarshan sudhanshu sujay sumeet sunny surendra suryansh susheel swaraj tanay tejas trilok tushar ujjwal
umang upendra utsav vaibhav vansh vasant vedprakash venkatesh vibhav vidyut vighnesh vikrant vimal vinayak
viraj virendra vishwas vivaan yatin yogendra yudhishthir
abhilash ajith anand anil aravind arjun ashwin bala chandran deepak dileep gokul gopi hari jayan jithesh
krishnakumar mahesh manoj midhun nandakumar pradeep prajith rahul rajeesh ranjith sajith sanal sanjay
santhosh sarath shaji shyam sibin sujith sunil sreenath unni vimal vinod vishnu
aravindan dinesh elango gopinath ilango jayakumar kannan kathir kumar madhavan manikandan muthu nandhakumar
prabhu ragul rajkumar ramesh sathish senthilkumar shankar sundar thangaraj thiru vasanth velu vignesh
anjaneyulu chiranjeevi gopalakrishna harikrishna koteswara lakshman mallikarjun nagarjuna narasimha prabhakar
rambabu ramu ravikiran satyanarayana srikanth srinu subbarao sudheer venkateswara
ayan biplab biswajit dipankar gautam kaushik prasenjit rajarshi saikat shubhankar soumitra subrata sukanta
tapas tathagata
ajmal altaf anwar arshad ashraf azad dawood ejaz fahad fardeen faraz feroz habib hamid haris hasan hassan
imtiaz ishaq jamal jawed kabir kaleem karim khalil mahmood majid mansoor masood mehboob moin mujahid mukhtar
murtaza mustafa nadeem naveed nawaz obaid omar parvez rafiq rahim rehan sadiq saeed saif sajjad sameer
saqib shabbir shadab shafiq shahnawaz shamim sharif shoeb sohail sufiyan tabrez taufiq umar usman wajid
waseem yaseen zafar zeeshan
amarjeet baljit bhupinder charanjit davinder gurjeet gurmeet gurnam harbhajan harjinder harvinder inderjit
jagmeet jarnail jasbir kanwaljit karamjit lakhwinder mandeep paramvir pritpal ranbir ranjit satnam sukhdev
sukhjinder surjit tejinder
aldrin anthony ashley benny binu chris cyril dennis derek elvis francis gilbert ivan jerry jince jobin
johnson jomon joseph joshy justin kevin linto melvin nelson noel peter reji robin roshan sabu shibu sijo
simon stanley stephen sunny thomas tony vinu wilson
aadhya aarohi aashna advika akshara alisha amisha amruta anamika anika anisha anjana ankita antara anupriya
anvi apeksha arundhati ashwini avani bhagyashree bhumika charu chhavi damini darshana deeksha devyani dhriti
disha drishti eesha ekta garima gayatri gunjan harsha hema himani indu ira ishani janhvi jasmine jhanvi juhi
kanak kanika kashish kaveri ketaki kirti krutika kumud lavanya leela madhavi mahima malini manju manvi
maya medha mehak mitali mohini mridula namita namrata nandita neelima neetu nikita nirmala niyati pakhi
pallavi parul payal poorva pranjal prarthana pratiksha preksha pritika purvi rachna ragini rajni ranjana
rashi ratna reema reshma ridhi rimjhim roshni rucha rupa saanvi sakshi saloni samiksha sanchita sandhya
sangita sanya sarika seema shaila shalu sharmila sheetal shilpi shobha shubhangi shweta siddhi smita
smriti snehal sonakshi srishti sudha sujata sukanya sulochana sushma swara tanisha tanuja trupti tulsi
urvashi vaishali vani vartika vedika vibha vinita vrinda yashika yogita
ambika anitha bindu deepthi divya gopika indira jayashree jyothi kalyani kavya lakshmi leena manjula
meera nithya parvathy prameela preetha radhika ramya rekha remya revathy saritha shanthi sindhu sreelakshmi
sruthi suja sumathi swapna thulasi usha vasantha vijayalakshmi
anwesha arpita barnali debjani dipika ishita moumita oindrila paromita piyali rituparna sanchari sayani
sharmistha sohini soma sreyashi sudeshna susmita tanushree
afreen aliya amna anam arshi asma bushra farheen fiza haleema hina humaira iram khadija mahira maryam
mehjabeen muskan nargis nasreen nida nilofar parveen rabia rehana ruksar rukhsana saba sadia safiya
saima samina sania shabnam shagufta shazia sumaiya tahira uzma zainab zeenat zubeda
amandeep gurpreet harmeet harpreet inderpreet jasmeet jaswinder kamaljeet kulwinder manjit navjot parmjit
rajwinder sarabjit sukhpreet
alisha angel ann anna annie beena celine christina daisy elizabeth jenny jessy jincy jismy julie liya
maria mary merin neethu nimmy reena riya rosamma rose sherin sneha sonia teresa tinu
`.trim().split(/\s+/));
var SURNAMES = new Set(`
sharma verma varma gupta singh kumar yadav patel shah mehta jain agarwal aggarwal agrawal bansal goyal goel
mittal singhal garg jindal khandelwal maheshwari rastogi srivastava shrivastava saxena mathur nigam tiwari
tripathi pandey mishra dubey dwivedi chaturvedi upadhyay upadhyaya shukla bajpai vajpayee awasthi dixit
trivedi pathak joshi bhatt reddy naidu nair menon pillai iyer iyengar krishnan subramanian ramachandran
narayanan swamy murthy hegde shetty kamath prabhu gowda patil deshmukh deshpande kulkarni gokhale apte bapat
sawant pawar jadhav shinde chavan kadam gaikwad bhosale salunkhe desai parekh modi thakkar chauhan rathore
rajput solanki parmar jadeja vaghela chaudhary choudhary chowdhury chowdary dutta datta ghosh basu banerjee
chatterjee mukherjee bhattacharya bhattacharjee chakraborty chakrabarti sengupta saha mondal mandal biswas
sarkar majumdar mazumdar haldar naskar behera mohanty panda patnaik pattnaik pradhan sahoo nayak jena barik
hussain hussein ansari qureshi siddiqui shaikh sheikh syed ahmed mirza baig pathan malik rizvi naqvi kazmi
abbasi farooqui chishti gill sandhu sidhu dhillon grewal brar bajwa randhawa bains cheema kaur ahuja arora
bhatia chopra kapoor khanna khurana malhotra mehra sethi sahni sood suri talwar tandon wadhwa bedi bakshi
chawla dhawan grover kohli luthra oberoi sabharwal sachdeva taneja thomas george joseph mathew varghese
kurian abraham jacob philip chacko cherian fernandes dsouza pereira rodrigues gomes lobo pinto almeida
coutinho naik gaonkar kamat prasad sinha jha thakur ojha choubey sahu kushwaha maurya paswan manjhi mahto
kashyap rawat negi bisht bhandari dobhal nautiyal bhardwaj bharadwaj vashisht kaushik vats gautam tomar
sengar bhadoria parihar chandel baghel lodhi meena gurjar jaiswal kesarwani keshri keshari varshney rustagi
tyagi bhargava sehgal handa marwah narang vohra bhalla babbar kalra lamba makkar krishnamurthy balakrishnan
raghavan rangarajan sundaram natarajan chandrasekhar chandrasekaran rajan kumaran selvam murugan pandian
chettiar mudaliar gounder nadar raju setty bora baruah barua gogoi saikia kalita singha sangma lyngdoh
rajagopal venkataraman ramakrishnan gopalakrishnan subramaniam sastry shastri acharya bhagat dhar kaul
raina razdan wani lone bhat mir dar ganguly sanyal lahiri bagchi roychowdhury kar nath sharma pandit

agnihotri ahluwalia ambedkar anand ansal arya asthana atre awasthy bajaj banerji barman bhalerao bhandarkar
bhasin bhatnagar bhattacharyya bhave bhonsle bhowmick bhuyan bisht bose chakravarty chandak chandra chaturvedi
chhabra chitnis choksi contractor dalal damle dange dasgupta dave deo deol desai dhadda dhamija dhanuka
dhoni dhupar dixit doshi dugar dutt gadgil gaikwad ganatra gandhi garewal ghatak godbole gokarn gola
goradia goswami guha gulati gupte halder hazarika hiremath iyengar jadhav jagtap jaitley jhaveri jhunjhunwala
joshi kabra kakkar kale kalia kanojia kapadia kapur karnik kathuria kaushal khandekar khanna kher khosla
kirloskar kochhar kothari kripalani kumawat lad lakhani lalwani lele lokhande loya mahajan maheshwari
mahindra majithia malviya mane manjrekar marathe mehrotra merchant mhatre mirchandani mistry mohanty
motwani mukherji munshi murthy nadkarni nagpal nambiar namboodiri nanavati narula nayar nayyar nehra
ogale oswal padukone pai palkar palsule pande pandya paranjape parikh parulekar patankar pathania
patwardhan phadke phadnis pillay poddar ponnappa poonawala purohit rajagopalan rajput ramaswamy ranade
rane rathi rathod raut rawal rege sabnis sachdev sahay sahgal saigal salvi samant sanghvi sant saraf
sarin sathe savarkar sawhney sehwag sekhon seth shah shenoy shroff sidhwani singla sodhi somani sonawane
subramanyam sule sundaresan suryavanshi swaminathan tagore talreja tamhane tata tendulkar thackeray
thakare thapar tikoo tilak toor tripathy vaid vakil vartak vasudevan vyas wadia wagh walia yadav zaveri
achari ayyar bhaskaran chandrasekharan devarajan eapen gopalan govindan jayaraman kannan krishnaswamy
kurup madhavan mahalingam muthuswamy nagarajan nambiar padmanabhan panicker parameswaran pisharody
ramakrishna ramanathan sankaran seshadri sivaraman srinath thampi unnikrishnan varier venugopal warrier
ahmad alam ansary azmi bukhari chaudhry dehlvi faruqui gilani haider hashmi husain jafri kidwai lari
mansoori mirza nadvi nomani quadri rahman rizvi saifi salmani shah shamsi siddiqi sultan usmani zaidi
ahluwalia atwal aulakh bal bhullar chahal chatha deol dhaliwal dhindsa gosal heer hundal johal kahlon
kang khaira khehra mann maan nijjar pannu sahota sangha sarai sekhon sohal sohi thind toor virk
alvares andrade barreto braganza carvalho correia costa crasto cunha dcosta dcruz dias dmello fonseca
furtado lewis lopes machado mascarenhas menezes miranda monteiro noronha rebello saldanha sequeira
silva soares vaz
khan khaan begum khatun khatoon bibi rao roy das dey pal sen shaik mohapatra behl lal ram raj dsilva dsa nanda rana
batliwala bharucha billimoria contractor daruwala engineer godrej irani jeejeebhoy mistry patel sethna
tata wadia
borah chetia deka dutta goswami hazarika kakati mahanta medhi phukan rajkhowa sarma talukdar
`.trim().split(/\s+/));
var AMBIGUOUS_SURNAMES = new Set(
  "raj dey dsa more ram rai ray roy pal paul engineer contractor merchant tata sultan dave lad mane deo bal heer maan mann kang sant gola dias costa silva lewis vaz sarin lal das sen ali rao pai dua rana bose nanda chand gill singh kumar kaur dar mir lone wani kar nath dhar bhat george thomas joseph mathew jacob philip abraham anand gautam bhagat naik modi shah jain pinto lobo".split(" ")
);
var AMBIGUOUS_FIRST = new Set(
  "asha kiran pooja puja deepak prem amar raja rani sagar sunny lucky ram shiva hari krishna ganesh laxmi lakshmi durga sita gita geeta jai raj dev om shanti shakti chanda suraj chandan moti heera hira param vijay sai uma jaya radha noor sana suman vicky anand prakash bharat uday arjun mohan gopal govind madhav keshav vishnu shankar sonam khushi simran meena vidya padma lata kamala diya ritu sapna jyoti rekha md prince sunny angel rose daisy jasmine maya gyan kirti ratna tulsi indu rupa usha hema leela vani ira kabir som shiv shyam lakshya ganesh mahavir kamal jeevan ishwar nirmal vimal ratan sudha shobha raghu mithun pakhi charu".split(" ")
);
var NOT_NAME = new Set(`
the this that these those there here hello hi hey dear sir madam mam team thanks thank regards best kind warm
yours sincerely please kindly note subject re fw fwd attached find mr mrs ms dr shri smt good morning evening
afternoon night today tomorrow yesterday monday tuesday wednesday thursday friday saturday sunday january
february march april may june july august september october november december india indian bank state
national new old north south east west central road street lane nagar colony sector phase block city district
village post office police station hospital school college university company private limited ltd pvt
government ministry department customer support service account card number phone mobile email address name
amount total balance payment order invoice ticket date time and or but if then also not yes no ok okay my your
our his her their its i we you he she they it is am are was were be been will shall can could would should
excel word office powerpoint outlook access teams sql azure aws google microsoft python java javascript react
node angular vue linux windows android ios figma canva tableau power bi git docker kubernetes resume curriculum
vitae profile summary objective education experience skills projects certifications achievements languages
everyone everybody folks guys friends world back valued user users member members admin administrator
hiring manager recruiter colleague colleagues both again default portal dashboard buddy there
software developer engineer intern student fresher full stack frontend backend data analyst scientist designer
`.trim().split(/\s+/));
var THING_WORDS = new Set(`
production staging development server database cluster container service status default budget report test demo sample
example untitled unknown none null undefined string text required optional project task template summary premium basic
standard free enterprise invoice settings config configuration dashboard homepage website app api module feature version
`.trim().split(/\s+/));

// src/finders/names.js
var PLACES = new Set(PLACE_LIST);
var STOP = new Set(`
is hai hu hoon hun hoo h and aur from se ka ki ke the a an i am my me here ji sir madam working studying live
living rehta rehti rahta rahti i'm im age aged years yrs contact phone mobile email call at in on with for to of
by kya kaise but or so please pls plz thanks thank hello hi hey good morning evening bhai sahab saab urf alias
also too only just main mein hum we you he she they it this that was were will can not no yes ok okay mera meri
mere naam name number no. s/o d/o w/o c/o son daughter wife husband father mother,
`.trim().split(/\s+/));
var NOT_PERSON = "file|user|host|domain|brand|company|product|variable|column|field|display|screen|app|application|project|class|function|table|database|db|business|shop|store|team|group|channel|code|bank|model|device|server|branch|course|package|key|event|plan|font|sheet|image|list|folder|item|tool|job|task|role|rule|policy|service|cluster|container|bucket|queue|topic|index|schema|template|campaign|category|tag|label|page|site|website|city|state|country|street|place|hotel|school|college|university|hospital|organi[sz]ation|org|firm|vendor|scheme|property|parameter|param|event|method|module|repo|repository|library|environment|env|region|resource|report|document|doc|workflow|pipeline|book|movie|song|medicine|drug|test|subject|game|network|wifi|printer|asset|metric|dataset|feature|component|section|layer|node|pod|namespace|space|room|building|project's|company's|product's";
var STRONG = new RegExp(
  [
    String.raw`\bmy\s+(?:full\s+|good\s+|first\s+|last\s+)?name\s*(?:is|'s|:|-|=)?`,
    String.raw`\b(?:mera|meri|apna|hamara)\s+(?:naam|name)(?:\s+(?:hai|h))?`,
    String.raw`\b(?:naam|name)\s+(?:hai|h)\b`,
    `(?<!\\b(?:${NOT_PERSON})\\s)` + String.raw`\b(?:(?:full|first|last|middle|sur|given|candidate'?s?|applicant'?s?|customer'?s?|patient'?s?|student'?s?|employee'?s?|account\s+holder'?s?|holder'?s?|father'?s?|mother'?s?|husband'?s?|wife'?s?|spouse'?s?|guardian'?s?|nominee'?s?|parent'?s?|contact)\s*)?name\s*(?::|-|=|\bis\b)`,
    String.raw`\b(?:naam|nam)\s*[:\-=]`,
    String.raw`(?:(?<![a-z])[a-z]{1,20}_|\b)(?:full_?|first_?|last_?|customer_?|cust_?|user_?|contact_?|display_?)?(?<!NOTPERSON)name"?\s*[:=]\s*"?(?=[A-Za-z])`.replace("NOTPERSON", `\\b(?:${NOT_PERSON})[\\s_-]`),
    String.raw`\b(?:s\/o|d\/o|w\/o|c\/o|son\s+of|daughter\s+of|wife\s+of|husband\s+of|father\s+name|mother\s+name)\s*[:\-]?`
  ].join("|"),
  "gi"
);
var MEDIUM = new RegExp(
  [
    String.raw`\bmyself\s*[,:\-]?\s*`,
    String.raw`\b(?:candidate|applicant|customer|client|patient|student|employee|member|holder|beneficiary|nominee|guardian|sender|receiver|recipient|payee|payer|tenant|landlord|owner|borrower|co-?applicant|insured|policyholder|passenger|guest|attn|attention|prepared\s+by|submitted\s+by|approved\s+by|signed\s+by|signed|contact\s+person|spoke\s+to|spoke\s+with|talked\s+to|met\s+with|referred\s+by|assigned\s+to)\s*(?::|-)\s*`,
    String.raw`\b(?:spoke\s+to|spoke\s+with|talked\s+to|met\s+with|referred\s+by|assigned\s+to|forwarded\s+to|reported\s+by|raised\s+by|on\s+behalf\s+of)\s+(?=[A-Z])`,
    String.raw`\b(?:caller|owner|driver|rider|agent|cc|bcc|attendee|speaker|host|interviewer|interviewee|reviewer|author|by)\s*(?::|-)?\s+(?=[A-Z])`,
    String.raw`\b(?:dear|hi|hello|hey|congratulations|congrats|welcome|thanks|thank\s+you|kudos|happy\s+birthday)\s*,?\s+(?=[A-Z])`,
    String.raw`\b(?:the\s+)?undersigned\s*,?\s*(?=[A-Z])`,
    String.raw`\b(?:interview|meeting|call|chat|session|appointment|demo|discussion)\s+(?:is\s+)?(?:scheduled\s+|fixed\s+|booked\s+)?with\s+(?=[A-Z])`,
    String.raw`\b(?:bro|bhai|bhaiya|didi|yaar|sir|madam|ma'am|ji)\s+(?=[A-Z][a-z]+\s+(?:se|ko|ka|ki|ke|ne|bhi|aur)\b)`
  ].join("|"),
  "gi"
);
var POST = /\b([A-Z][a-z]+(?:\s+[A-Z]\.?)?(?:\s+[A-Z][a-z]+){1,2})(?=\s+(?:joined|joins|said|says|wrote|writes|replied|asked|told|called|emailed|messaged|resigned|left|will\s+join|has\s+joined|is\s+joining|has\s+resigned|reported|confirmed|approved|signed)\b)/g;
var CSV_ROW = /^[ \t"]*([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){1,3})[ \t"]*[,;|\t][ \t"]*(?=\+?\d[\d \t-]{7,}|[\w.+-]+@[\w-]+\.)/gm;
var WEAK = /\b(?:i\s+am|i'm|im|this\s+is|call\s+me|it'?s|main|mai|me|hum|regards|thanks|thank\s+you|sincerely|cheers)\s*[,:\-]?\s*/gi;
var HONORIFIC = /\b(?:mr|mrs|ms|miss|mister|dr|shri|sri|shree|smt|shrimati|kumari|km|kum|prof|er|adv|late|sh|sushri|janab|sardar|captain|capt|col|maj|gen|lt|justice)\.?\s+/gi;
var SCRIPTS = [
  ["\u092E\u0947\u0930\u093E\\s+\u0928\u093E\u092E|\u092E\u0947\u0930\u0940\\s+\u0928\u093E\u092E|\u092E\u093E\u091D\u0947\\s+\u0928\u093E\u0935|\u092E\u093E\u091D\u0902\\s+\u0928\u093E\u0935", "\u0928\u093E\u092E|\u0928\u093E\u0935", "\\u0900-\\u097F", "\u0939\u0948|\u0939\u0942\u0901|\u0939\u0942\u0902|\u0939\u0948\u0902|\u0914\u0930|\u0915\u093E|\u0915\u0940|\u0915\u0947|\u0906\u0939\u0947|\u0906\u0923\u093F"],
  ["\u0986\u09AE\u09BE\u09B0\\s+\u09A8\u09BE\u09AE", "\u09A8\u09BE\u09AE", "\\u0980-\\u09FF", "\u098F\u09AC\u0982|\u0986\u09AE\u09BF|\u09B9\u09B2|\u09B9\u09B2\u09CB"],
  ["\u0A2E\u0A47\u0A30\u0A3E\\s+\u0A28\u0A3E\u0A2E|\u0A2E\u0A47\u0A30\u0A3E\\s+\u0A28\u0A3E\u0A02", "\u0A28\u0A3E\u0A2E|\u0A28\u0A3E\u0A02", "\\u0A00-\\u0A7F", "\u0A39\u0A48|\u0A05\u0A24\u0A47"],
  ["\u0AAE\u0ABE\u0AB0\u0AC1\u0A82\\s+\u0AA8\u0ABE\u0AAE|\u0AAE\u0ABE\u0AB0\u0AC1\\s+\u0AA8\u0ABE\u0AAE", "\u0AA8\u0ABE\u0AAE", "\\u0A80-\\u0AFF", "\u0A9B\u0AC7|\u0A85\u0AA8\u0AC7"],
  ["\u0B2E\u0B4B\u0B30\\s+\u0B28\u0B3E\u0B2E|\u0B2E\u0B4B\\s+\u0B28\u0B3E\u0B2E", "\u0B28\u0B3E\u0B2E", "\\u0B00-\\u0B7F", "\u0B0F\u0B2C\u0B02|\u0B05\u0B1F\u0B47"],
  ["\u0B8E\u0BA9\u0BCD\\s+\u0BAA\u0BC6\u0BAF\u0BB0\u0BCD|\u0B8E\u0BA9\u0BA4\u0BC1\\s+\u0BAA\u0BC6\u0BAF\u0BB0\u0BCD", "\u0BAA\u0BC6\u0BAF\u0BB0\u0BCD", "\\u0B80-\\u0BFF", "\u0BAE\u0BB1\u0BCD\u0BB1\u0BC1\u0BAE\u0BCD"],
  ["\u0C28\u0C3E\\s+\u0C2A\u0C47\u0C30\u0C41", "\u0C2A\u0C47\u0C30\u0C41", "\\u0C00-\\u0C7F", "\u0C2E\u0C30\u0C3F\u0C2F\u0C41"],
  ["\u0CA8\u0CA8\u0CCD\u0CA8\\s+\u0CB9\u0CC6\u0CB8\u0CB0\u0CC1", "\u0CB9\u0CC6\u0CB8\u0CB0\u0CC1", "\\u0C80-\\u0CFF", "\u0CAE\u0CA4\u0CCD\u0CA4\u0CC1"],
  ["\u0D0E\u0D28\u0D4D\u0D31\u0D46\\s+\u0D2A\u0D47\u0D30\u0D4D|\u0D0E\u0D28\u0D4D\u0D31\u0D46\\s+\u0D2A\u0D47\u0D30\u0D4D", "\u0D2A\u0D47\u0D30\u0D4D", "\\u0D00-\\u0D7F", "\u0D06\u0D23\u0D4D|\u0D09\u0D02"]
].map(([phrase, label, range, stop]) => ({
  re: new RegExp(`(?:${phrase}|(?:${label})\\s*[:\\-])\\s*[:\\-]?\\s*((?:[${range}]+[ \\t]*){1,4})`, "gu"),
  stop: new RegExp(`(?:^|\\s)(?:${stop})(?:\\s|$).*$`, "su")
}));
var HONOR_WORDS = new Set("mr mrs ms miss dr shri sri shree smt kumari km late sh sushri prof er adv janab sardar".split(" "));
var WORD = /[A-Za-z][A-Za-z'.]*(?![A-Za-z'.\/])/y;
function readWords(text, pos, max = 4) {
  const words = [];
  let i = pos;
  while (words.length < max) {
    while (i < text.length && (text[i] === " " || text[i] === "	" || text[i] === '"' || text[i] === "'")) i++;
    WORD.lastIndex = i;
    const m = WORD.exec(text);
    if (!m) break;
    const raw = m[0].replace(/\.+$/, (dots) => m[0].length <= 2 ? dots : "");
    const label = /^[ \t]*:/.test(text.slice(i + m[0].length, i + m[0].length + 3));
    words.push({ text: raw, start: i, end: i + raw.length, lower: raw.toLowerCase().replace(/\.$/, ""), label });
    i = i + m[0].length;
    if (/^[,;!?\n]/.test(text.slice(i, i + 1)) || /^\.\s/.test(text.slice(i - 1, i + 1)) && raw.length > 2) break;
  }
  return words;
}
var isCap = (w) => /^[A-Z]/.test(w.text);
var isInitial = (w) => /^[A-Za-z]\.?$/.test(w.text) && isCap(w);
var known = (w) => FIRST_NAMES.has(w.lower) || SURNAMES.has(w.lower);
function takeWhile(words, ok, { labelled = false } = {}) {
  const out = [];
  for (const w of words) {
    if (w.label) break;
    if (STOP.has(w.lower) || NOT_NAME.has(w.lower) && !known(w) && !(labelled && isCap(w))) break;
    if (!ok(w, out.length)) break;
    out.push(w);
  }
  return out;
}
function span(words, confidence) {
  if (!words.length) return null;
  return { start: words[0].start, end: words[words.length - 1].end, confidence };
}
function findNames(text) {
  const out = [];
  let m;
  STRONG.lastIndex = 0;
  while (m = STRONG.exec(text)) {
    const read = readWords(text, m.index + m[0].length, 5);
    while (read.length && HONOR_WORDS.has(read[0].lower)) read.shift();
    const words = takeWhile(read, (w) => w.text.length > 1 || isInitial(w), { labelled: true });
    if (words.length && (words.every((w) => THING_WORDS.has(w.lower)) || /^[^.]{2,}\.[a-z]{2,5}$/.test(words[0].text))) continue;
    const s = span(words, 0.95);
    if (s) out.push(s);
  }
  MEDIUM.lastIndex = 0;
  while (m = MEDIUM.exec(text)) {
    const words = readWords(text, m.index + m[0].length);
    while (words.length && HONOR_WORDS.has(words[0].lower)) words.shift();
    if (!words.length || !isCap(words[0])) continue;
    const taken = takeWhile(words, (w) => isCap(w) && !NOT_NAME.has(w.lower) || isInitial(w) || known(w));
    if (taken.length && PLACE_AFTER.has(taken[taken.length - 1].lower)) continue;
    if (taken.length && PLACES.has(taken.map((w) => w.lower).join(" "))) continue;
    const s = span(taken, 0.85);
    if (s) out.push(s);
  }
  WEAK.lastIndex = 0;
  while (m = WEAK.exec(text)) {
    const words = readWords(text, m.index + m[0].length);
    if (!words.length) continue;
    const first = words[0];
    const looksLikeName = FIRST_NAMES.has(first.lower) && (isCap(first) || !NOT_NAME.has(first.lower)) || isCap(first) && !NOT_NAME.has(first.lower) && words[1] && SURNAMES.has(words[1].lower) && isCap(words[1]);
    if (!looksLikeName) continue;
    const taken = takeWhile(words, (w, i) => i === 0 || known(w) || isCap(w) && !NOT_NAME.has(w.lower) || isInitial(w));
    const s = span(taken, 0.9);
    if (s) out.push(s);
  }
  HONORIFIC.lastIndex = 0;
  while (m = HONORIFIC.exec(text)) {
    if (/^(?:MS|MR|DR|SH|ER|KM)\s/.test(m[0])) continue;
    const taken = takeWhile(readWords(text, m.index + m[0].length), (w) => isCap(w) || known(w));
    const s = span(taken, 0.9);
    if (s) out.push(s);
  }
  for (const { re, stop } of SCRIPTS) {
    re.lastIndex = 0;
    while (m = re.exec(text)) {
      const name = m[1].replace(stop, "").replace(/[\s\u0964\u0965]+$/u, "").trim();
      if (!name) continue;
      const start = m.index + m[0].lastIndexOf(m[1]);
      out.push({ start, end: start + name.length, confidence: 0.9 });
    }
  }
  POST.lastIndex = 0;
  while (m = POST.exec(text)) {
    const first = m[1].split(/\s+/)[0].toLowerCase();
    if (NOT_NAME.has(first) || PLACES.has(m[1].toLowerCase())) continue;
    out.push({ start: m.index, end: m.index + m[1].length, confidence: 0.75 });
  }
  const header = text.match(/^[ \t]*((?:[A-Z][a-z]+|[A-Z]{2,})(?:[ \t]+(?:[A-Z][a-z]+|[A-Z]{2,}|[A-Z]\.)){1,3})[ \t]*(?:\n|[|•·]|$)/);
  if (header && /@|\+?\d[\d\s-]{9,}|linkedin|github/i.test(text.slice(0, 400))) {
    const words = header[1].split(/\s+/).map((w) => w.toLowerCase());
    if (!words.some((w) => NOT_NAME.has(w) || PLACE_AFTER.has(w) || PLACES.has(w))) {
      const start = header.index + header[0].indexOf(header[1]);
      out.push({ start, end: start + header[1].length, confidence: 0.85 });
    }
  }
  CSV_ROW.lastIndex = 0;
  while (m = CSV_ROW.exec(text)) {
    const start = m.index + m[0].indexOf(m[1]);
    if (NOT_NAME.has(m[1].split(/\s+/)[0].toLowerCase())) continue;
    out.push({ start, end: start + m[1].length, confidence: 0.8 });
  }
  out.push(...dictionaryNames(text));
  return out;
}
var PLACE_AFTER = new Set(`
nagar road rd marg chowk place colony vihar enclave park street st market bazar bazaar ganj puram pur layout
circle station hospital college school university institute stadium airport bridge setu bhawan bhavan sadan
hall maidan ground garden gardens gate temple mandir masjid church nagri basti chauraha tower towers complex
vidyalaya vidyapeeth vidyapith vidyapeetham academy convent mahavidyalaya vishwavidyalaya gurukul polytechnic
iti pvt ltd limited technologies solutions services industries enterprises infotech labs
society apartments residency memorial trust foundation award awards scheme yojana express mall cinema
`.trim().split(/\s+/));
var SURNAME_ENDING = /^[A-Z][a-z]{2,}(?:kar|ekar|wala|walla|wale|wani|vani|ani|iya|ariya|ariya|ji|appa|amma|esan|ayya|aiah|anna)$/;
var looksLikeSurname = (w) => SURNAME_ENDING.test(w.text) && !NOT_NAME.has(w.lower);
function dictionaryNames(text) {
  const out = [];
  const re = /[A-Za-z][A-Za-z']*/g;
  const words = [];
  let m;
  while (m = re.exec(text)) {
    words.push({ text: m[0], start: m.index, end: m.index + m[0].length, lower: m[0].toLowerCase() });
  }
  const adjacent = (a, b) => /^[ \t]+$/.test(text.slice(a.end, b.start)) || /^[ \t]*[A-Z]\.[ \t]*$/.test(text.slice(a.end, b.start));
  const caseMatch = (a, b) => isCap(a) === isCap(b);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const isFirst = FIRST_NAMES.has(w.lower);
    if (!isFirst && !(isCap(w) && !NOT_NAME.has(w.lower))) continue;
    let end = i;
    while (end - i < 3) {
      const nx = words[end + 1];
      if (!nx || !adjacent(words[end], nx) || !known(nx) || !caseMatch(w, nx)) break;
      if (!isFirst && end === i && !SURNAMES.has(nx.lower)) break;
      end++;
    }
    const run = words.slice(i, end + 1);
    const hasFirst = run.some((x) => FIRST_NAMES.has(x.lower));
    const hasSurname = run.slice(1).some((x) => SURNAMES.has(x.lower));
    const strongSurname = run.slice(1).some((x) => SURNAMES.has(x.lower) && !AMBIGUOUS_SURNAMES.has(x.lower));
    let start = w.start;
    for (let j = i - 1; j >= 0 && i - j <= 3; j--) {
      const gap = text.slice(words[j].end, j === i - 1 ? w.start : words[j + 1].start);
      if (!/^[A-Z]$/.test(words[j].text) || !/^\.?[ \t]*$/.test(gap) || text[words[j].start - 1] === "/") break;
      start = words[j].start;
    }
    const hasInitials = start < w.start;
    let confidence = 0;
    if (run.length === 1 && hasInitials && isCap(w) && known(w)) confidence = 0.8;
    else if (run.length === 1 && isCap(w) && !NOT_NAME.has(w.lower) && words[i + 1] && adjacent(w, words[i + 1]) && looksLikeSurname(words[i + 1])) {
      end = i + 1;
      confidence = 0.65;
    } else if (run.length > 1 && hasFirst && (hasSurname || run.length > 2)) confidence = 0.9;
    else if (run.length > 1 && hasFirst && isCap(w)) confidence = 0.8;
    else if (run.length > 1 && strongSurname && isCap(w)) confidence = 0.85;
    else if (run.length === 1 && isFirst && isCap(w)) {
      const nx = words[i + 1];
      if (nx && adjacent(w, nx) && isCap(nx) && !NOT_NAME.has(nx.lower) && !FIRST_NAMES.has(nx.lower)) {
        end = i + 1;
        confidence = 0.75;
        const third = words[i + 2];
        if (third && adjacent(nx, third) && isCap(third) && (SURNAMES.has(third.lower) || looksLikeSurname(third))) {
          end = i + 2;
          confidence = 0.85;
        }
      } else if (!AMBIGUOUS_FIRST.has(w.lower)) confidence = 0.65;
    }
    if (!confidence) continue;
    if (run.some((x, k) => k > 0 && PLACE_AFTER.has(x.lower)) || end > i && PLACE_AFTER.has(words[end].lower)) continue;
    const after = words[end + 1];
    if (after && adjacent(words[end], after) && PLACE_AFTER.has(after.lower)) continue;
    out.push({ start, end: words[end].end, confidence });
    i = end;
  }
  return out;
}

// src/finders/address.js
var LABEL = new RegExp(
  [
    // "Permanent address", "my address", or a bare "address" followed by ":" / "is"
    String.raw`(?<!\b(?:e-?mail|ip|mac|web|wallet|billing\s+e-?mail)\s)\b(?:(?:residential|permanent|current|present|correspondence|home|office|shipping|billing|delivery|postal|communication|my|our|his|her|their|your)\s+)(?:address|addr)\b\s*(?:is|:|-|=)?`,
    String.raw`(?<!\b(?:e-?mail|ip|mac|web|wallet)\s)\b(?:address|addr)\b\.?\s*(?::|-|=|\bis\b)`,
    String.raw`\b(?:shipping|delivery|billing|ship\s+to|deliver\s+to|send\s+to|courier\s+to)\s*[:\-]`,
    String.raw`\b(?:address|addr)\s+(?:to|as)\b`,
    String.raw`\b(?:shifted|moved|relocated|shifting|moving|relocating)\s+to\s+(?=[\w#])`,
    // "pata" alone also means "know" ("mujhe nahi pata"), so it needs ":" or an owner
    String.raw`\b(?:(?:ghar|office|dukaan|shop)\s+ka\s+pata|(?:mera|hamara|apna|uska)\s+pata)\s*(?:hai|h|:|-)?|\bpata\s*[:\-]`,
    String.raw`(?:(?:घर|ऑफिस|दुकान)\s+का\s+पता|(?:मेरा|हमारा|उसका)\s+पता)\s*(?:है|:|-)?|पता\s*[:\-]`,
    // address labels in Indian scripts
    String.raw`(?:ঠিকানা|முகவரி|చిరునామా|સરનામું|पत्ता|ਪਤਾ|ವಿಳಾಸ|വിലാസം|ଠିକଣା)\s*[:\-]`,
    String.raw`\b(?:r\/o|resident\s+of|residing\s+at|lives?\s+(?:in|at)|living\s+(?:in|at)|staying\s+(?:in|at)|stay\s+(?:in|at))`,
    String.raw`\b(?:rehta|rehti|rahta|rahti)\s+(?:hu|hoon|hun|hai)\s+(?=\S)`
  ].join("|"),
  "gi"
);
var MARKER = /\b(?:flat|house|plot|door|shop|quarter|qtr|bungalow)\s*(?:no\.?|number|#)?\s*[:\-]?\s*(?=[\w#])|\b(?:h|d)\.?\s?no\.?\s*[:\-]?\s*(?=\w)|\bhno\.?\s*(?=\d)|#\s?\d+[\w\/-]*\s*,|\b(?:vill(?:age)?|gram|grām)\.?\s*[:\-]?\s*(?=[A-Za-z])/gi;
var LANDMARK = /\b(?:near|nr\.?|opp\.?|opposite|behind|beside|next\s+to|in\s+front\s+of)\s+(?=[A-Za-z])|\b(?:sector|sec|phase|block|ward|gali|street|lane|khasra|survey|cross)\s*(?:no\.?|number)?\s*[-:]?\s*\d+[A-Za-z]?\b|\b\d+(?:st|nd|rd|th)\s+(?:cross|main|floor|block|stage|phase|sector)\b/gi;
var HAS_PLACE = new RegExp(`\\b(?:${CITY_OR_STATE})\\b`, "i");
var PIN_AFTER_PLACE = new RegExp(`\\b(?:${CITY_OR_STATE})[\\s,.-]{1,3}[1-9]\\d{2}\\s?\\d{3}(?![\\w])`, "gi");
var PIN = /(?<![\w])[1-9]\d{2}\s?\d{3}(?![\w])/g;
var BREAK = /\s+(?:and|but|aur|lekin|par|phone|mobile|mob|email|e-mail|call|contact|whatsapp|my|mera|meri|i|please|pls|since|for|because|is|are|was|were|will|has|have|had|hai|tha|thi)\b/i;
var ADDRESS_WORD = /\b(?:road|rd|street|st|lane|marg|path|nagar|colony|sector|sec|phase|block|cross|main|layout|hills?|salai|lines|chowk|bazar|bazaar|market|vihar|enclave|apartments?|apts?|society|soc|tower|floor|wing|near|opp|behind|post|p\.?o|dist|distt|district|village|vill|tehsil|taluk|taluka|mandal|ward|gali|mohalla|puram|pet|palya|halli|wadi|pada|ganj|bagh|garden|park|extension|extn|stage|town|city|nagri|basti|estate|complex|residency|heights|plaza|bhawan|bhavan|kunj|niwas|sadan|kutir|tola|mohalla)\b/i;
var NAME_LINK = /\b(?:s\/o|d\/o|w\/o|c\/o|son of|daughter of|wife of|husband of|name|mr|mrs|ms|shri|smt|dr)\b/i;
var ABBR = /(?:^|[\s,])(?:no|nr|opp|rd|st|h|d|flat|sec|ph|dist|distt|po|ps|p\.o|vill|teh|tq|tal|mg|ext|apt|bldg|blk|near|plot|old|new|jn|ave|marg|chs|soc|[a-z])$/i;
var MAX_LEN = 180;
var WEAK_MOVE = /^(?:shifted|moved|relocated|shifting|moving|relocating)\s/i;
var WEAK_LIVE = /^(?:lives?|living|stay|staying)\s/i;
var WEAK_SHIP = /^(?:shipping|delivery|billing|ship|deliver|send|courier)\b[^:]*-\s*$|^(?:shipping|delivery|billing)\s*:/i;
var NOT_A_PLACE = /^(?:the|an?|our|my|your|his|her|their|this|that|these|it|peace|hope|fear|harmony|poverty|denial|constant|prod|production|staging|dev|development|memory|sync|touch|line|front|between)\b/i;
function plausible(label, value, words) {
  if (/^0x[0-9a-f]+/i.test(value) || /^(?:\d{1,3}\.){3}\d{1,3}/.test(value)) return false;
  const digits = /\d/.test(value);
  const place = HAS_PLACE.test(value) || /(?<!\d)[1-9]\d{2}\s?\d{3}(?!\d)/.test(value);
  const structured = ADDRESS_WORD.test(value) && (digits || /,/.test(value) || /\b[A-Z][a-z]+\s+[A-Z][a-z]+/.test(value));
  if (WEAK_MOVE.test(label)) return place || structured;
  if (WEAK_LIVE.test(label)) return place || structured || !NOT_A_PLACE.test(value);
  if (WEAK_SHIP.test(label)) return place || structured || words.length > 1 && digits && /,/.test(value);
  return true;
}
var COMPANY = String.raw`(?:pvt\.?\s*ltd|private\s+limited|ltd|limited|llp|inc|corp|corporation|technologies|solutions|infotech|industries|enterprises|software|systems|consultancy)\.?`;
var COMPANY_BEFORE = new RegExp(`\\b${COMPANY}\\s*[,\\-\u2013:]?\\s*$`, "i");
var COMPANY_FIRST = new RegExp(`^[^,\\n]*\\b${COMPANY}\\s*(?:,|$)`, "i");
function isBusiness(text, start, end) {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const before = text.slice(Math.max(lineStart, start - 80), start);
  if (/\b(?:near|nr|opp|opposite|behind|beside)\s+[^,]*$/i.test(before)) return false;
  return COMPANY_BEFORE.test(before) || COMPANY_FIRST.test(text.slice(start, end));
}
function clauseEnd(text, from) {
  const limit = Math.min(text.length, from + MAX_LEN);
  let end = limit;
  for (let i = from; i < limit; i++) {
    const ch = text[i];
    if (ch === "\n" || ch === "@" || ch === ";" || ch === "!" || ch === "?" || ch === "|" || ch === "\u0964") {
      end = i;
      break;
    }
    if (ch === "." && /\s|$/.test(text[i + 1] ?? "") && !ABBR.test(text.slice(Math.max(from, i - 6), i))) {
      end = i;
      break;
    }
  }
  const tail = text.slice(from, end);
  const brk = tail.match(BREAK);
  if (brk && brk.index > 2) end = from + brk.index;
  const phone = text.slice(from, end).match(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/);
  if (phone && phone.index > 0) end = from + phone.index;
  return end;
}
function extend(text, start, from) {
  let end = clauseEnd(text, from);
  PIN.lastIndex = from;
  let pin;
  let lastPin = null;
  while ((pin = PIN.exec(text)) && pin.index < end) lastPin = pin;
  if (lastPin) end = lastPin.index + lastPin[0].length;
  const value = text.slice(start, end).replace(/[\s,.\-:]+$/, "");
  return { start, end: start + value.length, value };
}
function findAddresses(text, opts) {
  const found = [];
  let m;
  LABEL.lastIndex = 0;
  while (m = LABEL.exec(text)) {
    const from = m.index + m[0].length;
    const lead = text.slice(from).match(/^[\s:,-]*/)[0].length;
    const a = extend(text, from + lead, from + lead);
    const words = a.value.split(/[\s,]+/).filter(Boolean);
    if (a.value.length < 3 || words.length < 1 || !plausible(m[0], a.value, words)) continue;
    found.push({ start: a.start, end: a.end, confidence: words.length >= 2 || /\d/.test(a.value) ? 0.9 : 0.7 });
  }
  MARKER.lastIndex = 0;
  while (m = MARKER.exec(text)) {
    const a = extend(text, m.index, m.index + m[0].length);
    const tail = a.value.slice(m[0].length);
    const strong = /,/.test(a.value) && (/[1-9]\d{2}\s?\d{3}$/.test(a.value) || HAS_PLACE.test(tail) || ADDRESS_WORD.test(tail));
    if (!strong) continue;
    found.push({ start: a.start, end: a.end, confidence: 0.85 });
  }
  PIN_AFTER_PLACE.lastIndex = 0;
  while (m = PIN_AFTER_PLACE.exec(text)) {
    const end = m.index + m[0].length;
    if (found.some((a) => a.end === end)) continue;
    const lineStart = Math.max(text.lastIndexOf("\n", m.index) + 1, end - MAX_LEN);
    const head = text.slice(lineStart, end);
    const parts = head.split(/(?<=,)/);
    let take = 1;
    for (let k = parts.length - 2; k >= 0 && take < 7; k--) {
      const seg = parts[k].replace(/,$/, "").trim();
      if (!seg || NAME_LINK.test(seg) || /[.!?:;]\s/.test(seg) || seg.split(/\s+/).length > 5) break;
      const firstWord = seg.split(/\s+/)[0].toLowerCase();
      if (FIRST_NAMES.has(firstWord) || /^[a-z]/.test(seg) && !ADDRESS_WORD.test(seg)) break;
      if (!(/\d/.test(seg) || ADDRESS_WORD.test(seg) || HAS_PLACE.test(seg) || /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}$/.test(seg))) break;
      take++;
    }
    if (take < 3) continue;
    const startOffset = parts.slice(0, parts.length - take).join("").length;
    let start = lineStart + startOffset;
    while (start < end && /[\s,]/.test(text[start])) start++;
    found.push({ start, end, confidence: 0.8 });
  }
  LANDMARK.lastIndex = 0;
  while (m = LANDMARK.exec(text)) {
    const a = extend(text, m.index, m.index + m[0].length);
    const endsInPin = /[1-9]\d{2}\s?\d{3}$/.test(a.value);
    if (!/,/.test(a.value) || !(endsInPin || HAS_PLACE.test(a.value))) continue;
    found.push({ start: a.start, end: a.end, confidence: 0.75 });
  }
  return opts?.keepCompanyAddresses ? found.filter((a) => !isBusiness(text, a.start, a.end)) : found;
}

// src/presets.js
var CONTACT = ["NAME", "ADDRESS", "PINCODE", "PHONE_IN", "PHONE", "EMAIL", "SOCIAL_PROFILE"];
var INDIA_IDS = ["AADHAAR", "AADHAAR_VID", "PAN", "VOTER_ID", "PASSPORT_IN", "DRIVING_LICENSE", "RATION_CARD"];
var FINANCIAL = ["BANK_ACCOUNT", "UPI_ID", "CREDIT_CARD", "CVV", "CARD_EXPIRY", "IBAN", "OTP", "PIN_SECRET"];
var HEALTH = ["ABHA", "ABHA_ADDRESS"];
var EMPLOYMENT = ["UAN", "ESIC"];
var SECRETS = [
  "API_KEY",
  "PRIVATE_KEY",
  "JWT",
  "BEARER_TOKEN",
  "CONNECTION_STRING",
  "URL_CREDENTIALS",
  "PASSWORD",
  "OTP",
  "PIN_SECRET"
];
var DEVICE = ["IP_ADDRESS", "MAC_ADDRESS", "IMEI"];
var uniq = (...lists) => [...new Set(lists.flat())];
var presets = {
  // India's Digital Personal Data Protection Act, 2023: any data about an identifiable person
  dpdp: {
    types: uniq(CONTACT, INDIA_IDS, FINANCIAL, HEALTH, EMPLOYMENT, DEVICE, ["DATE_OF_BIRTH", "VEHICLE_REG", "GSTIN", "SSN"])
  },
  // identity verification flows
  kyc: {
    types: uniq(INDIA_IDS, ["NAME", "ADDRESS", "PINCODE", "DATE_OF_BIRTH", "PHONE_IN", "EMAIL"])
  },
  // payments, lending, banking support
  fintech: {
    types: uniq(FINANCIAL, ["PAN", "AADHAAR", "AADHAAR_VID", "GSTIN", "IFSC", "SWIFT_BIC", "PASSWORD", "NAME", "PHONE_IN", "EMAIL"])
  },
  // card data only (PCI DSS)
  pci: { types: ["CREDIT_CARD", "CVV", "CARD_EXPIRY", "PIN_SECRET"] },
  // hospitals, telemedicine, insurance
  healthcare: {
    types: uniq(HEALTH, CONTACT, ["AADHAAR", "DATE_OF_BIRTH", "PASSPORT_IN"])
  },
  // payroll, hiring, resumes
  hr: {
    types: uniq(EMPLOYMENT, CONTACT, ["AADHAAR", "PAN", "BANK_ACCOUNT", "IFSC", "PASSPORT_IN", "DATE_OF_BIRTH", "DRIVING_LICENSE"])
  },
  // credentials only, e.g. for logs and code
  secrets: { types: SECRETS },
  // EU GDPR personal data
  gdpr: {
    types: uniq(CONTACT, INDIA_IDS, FINANCIAL, HEALTH, DEVICE, ["DATE_OF_BIRTH", "IBAN", "SWIFT_BIC", "SSN"])
  },
  // US HIPAA identifiers that apply to text
  hipaa: {
    types: uniq(CONTACT, HEALTH, DEVICE, ["DATE_OF_BIRTH", "SSN", "VEHICLE_REG", "BANK_ACCOUNT", "CREDIT_CARD", "AADHAAR"])
  },
  // everything, including weaker matches: best for prompts sent to third-party models
  strict: { minConfidence: 0.4 },
  // only high-certainty matches, for analytics where false alarms are costly
  precise: { minConfidence: 0.8 }
};
function resolvePreset(name) {
  if (!name) return {};
  const p = presets[name];
  if (!p) throw new Error(`piilite: unknown preset "${name}". Use one of: ${Object.keys(presets).join(", ")}`);
  return p;
}

// src/known.js
var GENERIC_PARTS = new Set(
  "kumar singh kaur devi lal ram bai ben bhai md mohd mohammad muhammad mohammed sri shri smt kumari begum khan sheikh shaikh syed".split(" ")
);
function valueKey(type, value, matchCase) {
  if (matchCase) return value;
  if (type === "PHONE_IN") {
    const d = value.replace(/\D/g, "");
    if (d.length >= 10) return d.slice(-10);
  }
  if (/\d/.test(value) && !new RegExp("\\p{L}{3,}[\\s,]+\\p{L}{2,}", "u").test(value)) return value.replace(/[\s.\-\/()]/g, "").toUpperCase();
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}
function learn(found, known2) {
  for (const d of found) {
    if (d.value.length > 200) continue;
    const full = d.value.toLowerCase().replace(/\s+/g, " ").trim();
    if (full.length >= 3 && !known2.has(full)) known2.set(full, { type: d.type, alias: d.alias ?? d.value, severity: d.severity });
    if (d.type !== "NAME") continue;
    for (const part of full.split(/[\s.]+/)) {
      if (part.length < 3 || !new RegExp("^\\p{L}+$", "u").test(part) || NOT_NAME.has(part) || GENERIC_PARTS.has(part) || known2.has(part)) continue;
      known2.set(part, { type: "NAME", alias: d.alias ?? d.value, severity: d.severity, part: true });
    }
  }
}
var cache = /* @__PURE__ */ new WeakMap();
function knownRegex(known2) {
  const hit = cache.get(known2);
  if (hit && hit.size === known2.size) return hit.re;
  const alts = [...known2.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"));
  const re = alts.length ? new RegExp(`(?<![\\p{L}\\p{N}_@.])(?:${alts.join("|")})(?![\\p{L}\\p{N}_@])`, "giu") : null;
  cache.set(known2, { size: known2.size, re });
  return re;
}
function matchKnown(text, known2, found) {
  const re = knownRegex(known2);
  if (!re) return [];
  const out = [];
  re.lastIndex = 0;
  let m;
  while (m = re.exec(text)) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsAny(found, start, end)) continue;
    const k = known2.get(m[0].toLowerCase().replace(/\s+/g, " "));
    if (!k) continue;
    out.push({ type: k.type, value: m[0], alias: k.alias, start, end, severity: k.severity ?? "high", confidence: k.part ? 0.75 : 0.9 });
  }
  return out;
}

// src/stream.js
var DEFAULT_HOLD_BACK = 200;
var CONTEXT_KEEP = 80;
var MAX_WORD = 16384;
var StreamRedactor = class {
  constructor(shield, options = {}) {
    this.shield = shield;
    this.holdBack = options.holdBack ?? DEFAULT_HOLD_BACK;
    this.state = options.state ?? shield.newState();
    this.context = "";
    this.buffer = "";
    this.waitFor = 0;
  }
  get redactionMap() {
    return this.state.map;
  }
  /** Add a chunk. Returns the redacted text that is safe to emit now (may be ""). */
  push(chunk) {
    this.buffer += chunk;
    if (this.buffer.length <= Math.max(this.holdBack, this.waitFor)) return "";
    const out = this.#emit(false);
    this.waitFor = out ? 0 : this.buffer.length + 32;
    return out;
  }
  /** Flush everything that is left. */
  end() {
    return this.#emit(true);
  }
  // Like shield.find(), but values that may still be half a value are not remembered
  #find(text) {
    const found = this.shield.scan(text);
    if (this.shield.options.propagate === false) return found;
    const known2 = new Map(this.state.known);
    learn(found, known2);
    const extra = matchKnown(text, known2, found);
    return extra.length ? [...found, ...extra].sort((a, b) => a.start - b.start) : found;
  }
  #emit(final) {
    const full = this.context + this.buffer;
    const base = this.context.length;
    const found = this.#find(full).filter((d) => d.end > base);
    let cut = full.length;
    if (!final) {
      cut = full.length - this.holdBack;
      let ws = cut;
      while (ws > base && !/\s/.test(full[ws])) ws--;
      if (ws > base) cut = ws;
      else if (full.length - base < MAX_WORD) return "";
      for (const d of found) if (d.start < cut && d.end > cut) cut = d.start;
      if (cut <= base) return "";
    }
    const emitted = found.filter((d) => d.start >= base && d.end <= cut).map((d) => ({ ...d, start: d.start - base, end: d.end - base }));
    this.state.known ??= /* @__PURE__ */ new Map();
    learn(emitted, this.state.known);
    const piece = full.slice(base, cut);
    const out = this.shield.apply(piece, emitted, this.state).redacted;
    this.context = full.slice(Math.max(0, cut - CONTEXT_KEEP), cut);
    this.buffer = full.slice(cut);
    return out;
  }
};
async function* redactAsyncIterable(shield, source, options) {
  const r = new StreamRedactor(shield, options);
  for await (const chunk of source) {
    const out = r.push(typeof chunk === "string" ? chunk : String(chunk));
    if (out) yield out;
  }
  const rest = r.end();
  if (rest) yield rest;
}
function createTransformStream(shield, options) {
  const r = new StreamRedactor(shield, options);
  return new TransformStream({
    transform(chunk, controller) {
      const out = r.push(chunk);
      if (out) controller.enqueue(out);
    },
    flush(controller) {
      const rest = r.end();
      if (rest) controller.enqueue(rest);
    }
  });
}
var PARTIAL = /(?:\[[^\[\]\n]{0,48}|\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]*)*_?\d*)$/;
var RestoreStream = class {
  constructor(redactionMap, options = {}) {
    this.map = redactionMap;
    this.options = options;
    this.buffer = "";
  }
  push(chunk) {
    this.buffer += chunk;
    const m = this.buffer.match(PARTIAL);
    const cut = m ? m.index : this.buffer.length;
    if (cut === 0) return "";
    const out = restore(this.buffer.slice(0, cut), this.map, this.options);
    this.buffer = this.buffer.slice(cut);
    return out;
  }
  end() {
    const out = restore(this.buffer, this.map, this.options);
    this.buffer = "";
    return out;
  }
};
async function* restoreAsyncIterable(redactionMap, source, options) {
  const r = new RestoreStream(redactionMap, options);
  for await (const chunk of source) {
    const out = r.push(typeof chunk === "string" ? chunk : String(chunk));
    if (out) yield out;
  }
  const rest = r.end();
  if (rest) yield rest;
}

// src/hash.js
var K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
var bytes = (s) => new TextEncoder().encode(s);
function sha256(data) {
  const len = data.length;
  const padded = new Uint8Array(len + 72 >> 6 << 6);
  padded.set(data);
  padded[len] = 128;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(len / 536870912));
  view.setUint32(padded.length - 4, len << 3);
  const h = new Uint32Array([1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225]);
  const w = new Uint32Array(64);
  const rot = (x, n) => x >>> n | x << 32 - n;
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ w[i - 15] >>> 3;
      const s1 = rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ w[i - 2] >>> 10;
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    let [a, b, c, d, e, f, g, x] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = x + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] | 0;
      const t2 = (rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + (a & b ^ a & c ^ b & c) | 0;
      x = g;
      g = f;
      f = e;
      e = d + t1 | 0;
      d = c;
      c = b;
      b = a;
      a = t1 + t2 | 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += x;
  }
  const out = new Uint8Array(32);
  const o = new DataView(out.buffer);
  h.forEach((v, i) => o.setUint32(i * 4, v));
  return out;
}
function hmacHex(key, message) {
  let k = bytes(key);
  if (k.length > 64) k = sha256(k);
  const inner = new Uint8Array(64).fill(54);
  const outer = new Uint8Array(64).fill(92);
  k.forEach((b, i) => {
    inner[i] ^= b;
    outer[i] ^= b;
  });
  const join = (a, b) => {
    const r = new Uint8Array(a.length + b.length);
    r.set(a);
    r.set(b, a.length);
    return r;
  };
  return [...sha256(join(outer, sha256(join(inner, bytes(message)))))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// src/object.js
var LETTERS = new RegExp("\\p{L}{2}", "u");
var digitCount = (min, max) => (v) => {
  const n = digitsOf(v).length;
  return n >= min && n <= max && /^[\d\s+().\-\/]+$/.test(v);
};
var secret = (v) => v.length >= 4 && !/\s/.test(v.trim()) && !/^(?:true|false|null|undefined|none|string|text|\*+|x+|\[.*\])$/i.test(v.trim());
var person = (v) => LETTERS.test(v) && v.length <= 80 && !/[_@<>{}\/\\=]|\d/.test(v);
var FIELD_RULES = [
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
  [/^(?:ssn|socialsecuritynumber)$/, "SSN", digitCount(9, 9)]
];
var PERSON_FIELD = /^(?:email(?:id|address)?|phone(?:no|number)?|mobile(?:no|number)?|contact(?:no|number)?|dob|dateofbirth|age|gender|sex|aadhaar(?:no|number)?|pan(?:no|number)?|address|surname|relation(?:ship)?|designation|whatsapp)$/;
var keyId = (key) => String(key).toLowerCase().replace(/[^a-z0-9]/g, "");
var spaced = (key) => String(key).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_\-.]+/g, " ");
function fieldType(key, value, siblings = []) {
  const id = keyId(key);
  if (id === "name") return person(value) && siblings.some((k) => PERSON_FIELD.test(keyId(k))) ? "NAME" : void 0;
  for (const [re, type, ok] of FIELD_RULES) if (re.test(id)) return ok(value) ? type : void 0;
}
var setOwn = (o, k, value) => Object.defineProperty(o, k, { value, writable: true, enumerable: true, configurable: true });
function walk(value, onLeaf, { skipKeys = [], onKey } = {}) {
  const skip = new Set(skipKeys);
  const seen = /* @__PURE__ */ new Map();
  const visit = (v, set, key, siblings) => {
    if (typeof v === "string") return onLeaf({ text: v, key, siblings, set });
    if (typeof v === "number" || typeof v === "bigint") return onLeaf({ text: String(v), number: true, key, siblings, set });
    if (!v || typeof v !== "object" || v instanceof Date || v instanceof RegExp || ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return;
    if (seen.has(v)) return set(seen.get(v));
    if (Array.isArray(v)) {
      const out2 = v.slice();
      seen.set(v, out2);
      set(out2);
      v.forEach((x, i) => visit(x, (n) => out2[i] = n, typeof key === "string" ? key.replace(/s$/i, "") : key, []));
      return;
    }
    if (v instanceof Map) {
      const entries = [...v];
      const out2 = new Map(entries);
      seen.set(v, out2);
      set(out2);
      const names2 = entries.map(([k]) => k);
      for (const [k, x] of entries) if (!skip.has(k)) visit(x, (n) => out2.set(k, n), k, names2);
      return;
    }
    if (v instanceof Set) {
      const items = [...v];
      const out2 = /* @__PURE__ */ new Set();
      seen.set(v, out2);
      set(out2);
      items.forEach((x, i) => visit(x, (n) => items[i] = n, key, []));
      onLeaf({ done: () => items.forEach((x) => out2.add(x)) });
      return;
    }
    if (v instanceof Error) {
      const out2 = Object.create(Object.getPrototypeOf(v));
      seen.set(v, out2);
      set(out2);
      for (const k of Object.getOwnPropertyNames(v)) {
        Object.defineProperty(out2, k, { value: v[k], writable: true, configurable: true, enumerable: Object.prototype.propertyIsEnumerable.call(v, k) });
        if (!skip.has(k)) visit(v[k], (n) => out2[k] = n, k, []);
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
  visit(value, (n) => root = n);
  return () => root;
}
function renameKeys(obj, rename) {
  const entries = Object.entries(obj);
  const renamed = entries.map(([k, v]) => [rename(k), v]);
  if (renamed.every(([k], i) => k === entries[i][0])) return;
  for (const [k] of entries) delete obj[k];
  for (const [k, v] of renamed) setOwn(obj, k, v);
}
function scanLeaf(shield, leaf) {
  const { text, key, siblings, number } = leaf;
  const named = typeof key === "string" && shield.options.fieldNames !== false;
  const type = named ? fieldType(key, text, siblings) : void 0;
  if (number) {
    if (!type && text.length < 9) return [];
    const lead = named ? spaced(key) + ": " : "";
    if (!type) {
      return shield.scan(lead + text).filter((d) => d.start >= lead.length).map((d) => ({ ...d, start: d.start - lead.length, end: d.end - lead.length }));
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

// src/index.js
var finderPatterns = [
  { type: "NAME", find: findNames, priority: 66, severity: "high", region: true },
  { type: "ADDRESS", find: findAddresses, priority: 67, severity: "high", region: true }
];
var builtinPatterns = [...secretPatterns, ...indiaPatterns, ...globalPatterns, ...finderPatterns];
var PII_TYPES = [...new Set(builtinPatterns.map((p) => p.type))];
var DEFAULTS = {
  mode: "placeholder",
  minConfidence: 0.5,
  maskChar: "X",
  keepLast: 4,
  maxInputSize: 5e6,
  skipFakeNumbers: false
};
var MODES = ["placeholder", "mask", "mask-all", "remove", "hash"];
var FULLY_MASKED = /^(?:PASSWORD|API_KEY|PRIVATE_KEY|JWT|BEARER_TOKEN|CONNECTION_STRING|URL_CREDENTIALS|CVV|OTP|PIN_SECRET|DATE_OF_BIRTH|CARD_EXPIRY)$/;
function checkOptions(o, known2) {
  if (typeof o.mode !== "function" && !MODES.includes(o.mode)) {
    throw new TypeError(`piilite: unknown mode "${o.mode}". Use one of: ${MODES.join(", ")}, or a function`);
  }
  if (o.mode === "hash" && !(typeof o.hashKey === "string" && o.hashKey.length >= 16)) {
    throw new TypeError('piilite: mode "hash" needs a secret `hashKey` of at least 16 characters (phone numbers and IDs are easy to guess from an unkeyed hash)');
  }
  for (const name of ["types", "include", "exclude"]) {
    if (o[name] == null) continue;
    if (!Array.isArray(o[name])) throw new TypeError(`piilite: \`${name}\` must be an array of type names`);
    for (const t of o[name]) {
      if (known2.has(t)) continue;
      const near = [...known2].map((k) => [distance(String(t).toUpperCase(), k), k]).sort((a, b) => a[0] - b[0])[0];
      throw new TypeError(`piilite: unknown type "${t}" in \`${name}\`.${near && near[0] <= 3 ? ` Did you mean "${near[1]}"?` : ""} See PII_TYPES for the list`);
    }
  }
}
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function mask(value, type, opts) {
  const ch = opts.maskChar;
  if (opts.mode === "mask-all" || FULLY_MASKED.test(type)) return value.replace(/[\p{L}\p{M}\p{N}]/gu, ch);
  if (type === "EMAIL" && value.includes("@")) {
    const [user, domain] = value.split("@");
    return user[0] + ch.repeat(Math.max(1, user.length - 1)) + "@" + domain;
  }
  const alnum = value.replace(/[^\p{L}\p{N}]/gu, "").length;
  const numeric = /^[\d\s+().\-\/]+$/.test(value);
  if (numeric || /^(?:PAN|GSTIN|VOTER_ID|PASSPORT_IN|DRIVING_LICENSE|VEHICLE_REG|IFSC|UPI_ID)$/.test(type)) {
    const keep = alnum > opts.keepLast * 2 ? opts.keepLast : Math.floor(alnum / 3);
    let seen = 0;
    return value.replace(/[\p{L}\p{N}]/gu, (c) => ++seen > alnum - keep ? c : ch);
  }
  return value.replace(new RegExp("(\\p{L})(\\p{L}*)", "gu"), (_, first, rest) => first + ch.repeat(rest.length));
}
var Piilite = class {
  /**
   * @param {import("../index.d.ts").PiiliteOptions} [options]
   */
  constructor(options = {}) {
    const preset = resolvePreset(options.preset);
    this.options = { ...DEFAULTS, ...preset, ...options };
    const { types, exclude, include = [], customPatterns = [] } = this.options;
    checkOptions(this.options, /* @__PURE__ */ new Set([...PII_TYPES, ...customPatterns.map((p) => p.type)]));
    let patterns = [...builtinPatterns, ...customPatterns];
    patterns = patterns.filter((p) => !p.optIn || include.includes(p.type) || types?.includes(p.type));
    if (types?.length) patterns = patterns.filter((p) => types.includes(p.type) || include.includes(p.type));
    if (exclude?.length) patterns = patterns.filter((p) => !exclude.includes(p.type));
    this.patterns = patterns;
    this.allow = (this.options.allow ?? []).map((a) => a instanceof RegExp ? a : new RegExp(`^${escapeRe(a)}$`, "i"));
  }
  /** Find PII without changing the text. */
  scan(text) {
    if (typeof text !== "string" || !text) return [];
    return findAll(text, this.patterns, this.options).filter((d) => !this.isAllowed(d.value)).map(({ pattern, ...d }) => d);
  }
  /** True when this instance looks for `type`. */
  detects(type) {
    return (this.typeSet ??= new Set(this.patterns.map((p) => p.type))).has(type);
  }
  isAllowed(value) {
    return this.allow.some((re) => {
      re.lastIndex = 0;
      return re.test(value);
    });
  }
  isTestValue(value) {
    return this.options.skipFakeNumbers === true && /^[\d\s+().\-]{4,}$/.test(value) && isJunkNumber(digitsOf(value));
  }
  /** True when the text contains any PII. */
  hasPII(text) {
    return this.scan(text).length > 0;
  }
  /** Fresh placeholder state; share one across calls to keep numbering consistent. */
  newState() {
    return { counters: {}, seen: /* @__PURE__ */ new Map(), map: {}, known: /* @__PURE__ */ new Map(), reserved: /* @__PURE__ */ new Set(), ambiguous: /* @__PURE__ */ new Set(), total: 0 };
  }
  // Text may already contain something like "[NAME_1]" (an older answer, a
  // template). Those numbers are skipped, so restore() cannot fill them in.
  #reserve(text, state) {
    if (this.options.mode !== "placeholder" || !text.includes("_")) return;
    state.reserved ??= /* @__PURE__ */ new Set();
    for (const [p] of text.matchAll(/\[[A-Z][A-Z0-9_]*_\d+\]/g)) if (!Object.hasOwn(state.map, p)) state.reserved.add(p);
  }
  /**
   * Matches in `text`: what the rules find, plus every value this state has seen
   * before (or that appears elsewhere in the same text), even without a clue.
   */
  find(text, state = this.newState(), scanned) {
    const found = scanned ?? this.scan(text);
    state.known ??= /* @__PURE__ */ new Map();
    learn(found, state.known);
    if (this.options.propagate === false) return found;
    const extra = matchKnown(text, state.known, found);
    return extra.length ? [...found, ...extra].sort((a, b) => a.start - b.start) : found;
  }
  /** Replace already-found matches in `text`. Used by detect() and the stream API. */
  apply(text, found, state = this.newState()) {
    const opts = this.options;
    let out = "";
    let last = 0;
    const detections = [];
    for (const d of found) {
      const original = d.alias ?? d.value;
      const key = d.type + "\0" + valueKey(d.type, original, opts.matchCase);
      let placeholder = state.seen.get(key);
      if (placeholder === void 0) {
        if (typeof opts.mode === "function") placeholder = opts.mode(d);
        else if (opts.mode === "placeholder") {
          do {
            state.counters[d.type] = (state.counters[d.type] ?? 0) + 1;
            placeholder = opts.placeholder ? opts.placeholder(d.type, state.counters[d.type], d.value) : `[${d.type}_${state.counters[d.type]}]`;
          } while (!opts.placeholder && state.reserved?.has(placeholder));
        } else if (opts.mode === "hash") placeholder = `[${d.type}_${hmacHex(opts.hashKey, key).slice(0, 16)}]`;
        else if (opts.mode === "remove") placeholder = "";
        else placeholder = mask(d.value, d.type, opts);
        state.seen.set(key, placeholder);
        if (placeholder) {
          if (state.ambiguous?.has(placeholder)) {
          } else if (Object.hasOwn(state.map, placeholder)) {
            delete state.map[placeholder];
            (state.ambiguous ??= /* @__PURE__ */ new Set()).add(placeholder);
          } else state.map[placeholder] = original;
        }
      } else if (placeholder && Object.hasOwn(state.map, placeholder) && new RegExp("\\p{Lu}", "u").test(original) && state.map[placeholder] === state.map[placeholder].toLowerCase()) {
        state.map[placeholder] = original;
      }
      out += text.slice(last, d.start) + placeholder;
      last = d.end;
      state.total = (state.total ?? 0) + 1;
      detections.push({
        type: d.type,
        value: d.value,
        placeholder,
        position: [d.start, d.end],
        severity: d.severity,
        confidence: d.confidence
      });
    }
    out += text.slice(last);
    return { redacted: out, detections };
  }
  /**
   * Detect and redact PII. Returns the same shape as OpenRedaction's detect(),
   * so `await shield.detect(text)` works for both libraries.
   */
  detect(text, state = this.newState(), scanned) {
    const t0 = Date.now();
    const input = typeof text === "string" ? text : "";
    this.#reserve(input, state);
    const { redacted, detections } = this.apply(input, this.find(input, state, scanned), state);
    const byType = {};
    for (const d of detections) byType[d.type] = (byType[d.type] ?? 0) + 1;
    const result = {
      original: input,
      redacted,
      detections,
      redactionMap: state.map,
      stats: { piiCount: detections.length, processingTime: Date.now() - t0, byType }
    };
    this.options.onDetect?.(result);
    return result;
  }
  /** Shortcut that returns only the redacted string. */
  redact(text) {
    return this.detect(text).redacted;
  }
  /**
   * Detect in several texts with one set of placeholders. Every text is scanned
   * first, so a name found in a document is also masked in a question that only
   * says "rahul" (RAG: pass the question, the passages and the history together).
   */
  detectAll(texts, state = this.newState(), scanned) {
    const inputs = texts.map((t) => typeof t === "string" ? t : "");
    const scans = scanned ?? inputs.map((t) => this.scan(t));
    for (const t of inputs) this.#reserve(t, state);
    state.known ??= /* @__PURE__ */ new Map();
    for (const found of scans) learn(found, state.known);
    return inputs.map((t, i) => this.detect(t, state, scans[i]));
  }
  /**
   * scan() plus the async `recognizers` option (an AI name model, an internal
   * API). Rule matches win where both find something. A recognizer that fails
   * rejects the call, so unmasked text is never returned by accident.
   */
  async scanAsync(text, scanned) {
    if (typeof text !== "string" || !text) return [];
    const found = scanned ?? this.scan(text);
    const extra = (await Promise.all((this.options.recognizers ?? []).map((fn) => fn(text)))).flat();
    const { types, include = [], exclude = [], minConfidence } = this.options;
    extra.sort((a, b) => (b.confidence ?? 0.8) - (a.confidence ?? 0.8) || b.end - b.start - (a.end - a.start));
    const taken = [...found];
    for (const e of extra) {
      const confidence = e.confidence ?? 0.8;
      if (!e.type || !(e.end > e.start) || confidence < minConfidence) continue;
      if (exclude.includes(e.type) || types?.length && !types.includes(e.type) && !include.includes(e.type)) continue;
      const value = text.slice(e.start, e.end);
      if (this.isAllowed(value) || taken.some((d) => d.start < e.end && e.start < d.end)) continue;
      taken.push({ type: e.type, value, start: e.start, end: e.end, severity: e.severity ?? "high", confidence });
    }
    return taken.sort((a, b) => a.start - b.start);
  }
  /** detect() that also runs the async `recognizers`. */
  async detectAsync(text, state = this.newState()) {
    return this.detect(text, state, await this.scanAsync(text));
  }
  async redactAsync(text) {
    return (await this.detectAsync(text)).redacted;
  }
  async detectAllAsync(texts, state = this.newState(), scanned) {
    return this.detectAll(texts, state, await Promise.all(texts.map((t, i) => this.scanAsync(t, scanned?.[i]))));
  }
  /** detectAll() that returns only the redacted strings. */
  redactAll(texts, state) {
    return this.detectAll(texts, state).map((r) => r.redacted);
  }
  /**
   * Redact every string and long number inside an object or array (a chat
   * payload, a form, a tool result). All values are scanned first and share
   * placeholders. Field names count as clues: `{ phone: 9123456780 }` and
   * `{ password: "hunter2" }` are masked (`fieldNames: false` turns that off).
   * `skipKeys` leaves fields as they are; `redactKeys` also masks PII in keys.
   */
  redactObject(value, { skipKeys = [], redactKeys = false, state = this.newState() } = {}) {
    const job = this.#collect(value, { skipKeys, redactKeys, state });
    return job.finish(this.detectAll(job.texts, state, job.leaves.map((l) => scanLeaf(this, l))));
  }
  /** redactObject() that also runs the async `recognizers`. */
  async redactObjectAsync(value, { skipKeys = [], redactKeys = false, state = this.newState() } = {}) {
    const job = this.#collect(value, { skipKeys, redactKeys, state });
    return job.finish(await this.detectAllAsync(job.texts, state, job.leaves.map((l) => scanLeaf(this, l))));
  }
  #collect(value, { skipKeys, redactKeys, state }) {
    const leaves = [];
    const after = [];
    const onKey = redactKeys ? (k) => this.detect(k, state).redacted : void 0;
    const result = walk(value, (leaf) => leaf.done ? after.push(leaf.done) : leaves.push(leaf), { skipKeys, onKey });
    return {
      leaves,
      texts: leaves.map((l) => l.text),
      finish: (found) => {
        found.forEach((r, i) => {
          if (r.redacted !== leaves[i].text) leaves[i].set(r.redacted);
        });
        for (const done of after) done();
        return { value: result(), redactionMap: state.map };
      }
    };
  }
  /** Put the original values back into every string of an object. */
  restoreObject(value, redactionMap, options) {
    return restoreObject(value, redactionMap, options);
  }
  /**
   * A session keeps one set of placeholders across many calls: mask the
   * question, the passages and the history, then restore the answer (also as a
   * stream) with the same map.
   */
  session() {
    const state = this.newState();
    const self = this;
    return {
      state,
      get redactionMap() {
        return state.map;
      },
      detect: (text) => self.detect(text, state),
      redact: (text) => self.detect(text, state).redacted,
      detectAll: (texts) => self.detectAll(texts, state),
      redactAll: (texts) => self.redactAll(texts, state),
      detectAsync: (text) => self.detectAsync(text, state),
      redactObjectAsync: (value, options) => self.redactObjectAsync(value, { ...options, state }),
      redactObject: (value, options) => self.redactObject(value, { ...options, state }),
      restore: (text, options) => restore(text, state.map, options),
      restoreObject: (value, options) => restoreObject(value, state.map, options),
      createRestoreStream: (options) => new RestoreStream(state.map, options),
      restoreStream: (source, options) => restoreAsyncIterable(state.map, source, options),
      createStream: (options) => new StreamRedactor(self, { ...options, state })
    };
  }
  /** Put the original values back, e.g. into an LLM answer. */
  restore(text, redactionMap, options) {
    return restore(text, redactionMap, options);
  }
  /** Restore placeholders in a stream of model output, never emitting half a placeholder. */
  createRestoreStream(redactionMap, options) {
    return new RestoreStream(redactionMap, options);
  }
  /** restore() over an async iterable of text chunks. */
  restoreStream(source, redactionMap, options) {
    return restoreAsyncIterable(redactionMap, source, options);
  }
  /** Streaming redactor: push(chunk) → safe text, end() → the rest. */
  createStream(options) {
    return new StreamRedactor(this, options);
  }
  /** Redact an async iterable of text chunks (LLM token streams). */
  redactStream(source, options) {
    return redactAsyncIterable(this, source, options);
  }
  /** Web Streams TransformStream that redacts text passing through. */
  transformStream(options) {
    return createTransformStream(this, options);
  }
  // OpenRedaction compatibility, so its JSON / CSV / XLSX / streaming processors accept piilite
  getPatterns() {
    return this.patterns;
  }
  getCacheStats() {
    return { size: 0, maxSize: 0, enabled: false };
  }
};
function restore(text, redactionMap, { fuzzy = true } = {}) {
  const keys = Object.keys(redactionMap ?? {}).sort((a, b) => b.length - a.length);
  if (!keys.length || typeof text !== "string") return text;
  let out = text.replace(new RegExp(keys.map(escapeRe).join("|"), "g"), (k) => redactionMap[k]);
  if (!fuzzy) return out;
  const canonical = /* @__PURE__ */ new Map();
  for (const k of keys) {
    const m = k.match(/^\[([A-Z][A-Z0-9_]*?)_(\d+)\]$/);
    if (m) canonical.set(`${m[1]}_${m[2]}`, redactionMap[k]);
  }
  if (!canonical.size) return out;
  const re = fuzzy === "brackets" ? FUZZY_BRACKETS : FUZZY_ALL;
  re.lastIndex = 0;
  return out.replace(re, (whole, a, b, c, d) => {
    const key = `${(a ?? c).toUpperCase().replace(/[\s-]+/g, "_")}_${b ?? d}`;
    return canonical.get(key) ?? whole;
  });
}
function restoreObject(value, redactionMap, options) {
  const after = [];
  const result = walk(value, (leaf) => {
    if (leaf.done) after.push(leaf.done);
    else if (!leaf.number) leaf.set(restore(leaf.text, redactionMap, options));
  });
  for (const done of after) done();
  return result();
}
var FUZZY_BRACKETS = /\[\s*([A-Za-z][A-Za-z0-9_]*(?:[\s-]+[A-Za-z][A-Za-z0-9_]*)*?)[\s_-]+(\d+)\s*\]/g;
var FUZZY_ALL = new RegExp(`${FUZZY_BRACKETS.source}|\\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*?)_(\\d+)\\b`, "g");
var shared;
var defaultInstance = () => shared ??= new Piilite();
var redact = (text) => defaultInstance().redact(text);
var scan = (text) => defaultInstance().scan(text);
var detect = (text) => defaultInstance().detect(text);
var hasPII = (text) => defaultInstance().hasPII(text);
var index_default = Piilite;
