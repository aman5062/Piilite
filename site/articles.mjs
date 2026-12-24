// Articles. Every code result shown here is checked in build.mjs.
import { code, table, h2, h3, REPO } from "./layout.mjs";

const parent = { path: "articles/", crumb: "Articles" };
const RULES = "https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf";
const PIB = "https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf";

const questions = (list) => `${h2("Common questions")}\n${list.map(({ q, a }) => `${h3(q)}\n<p>${a}</p>`).join("\n")}`;

const AADHAAR_FAQ = [
  { q: "What is the regex for an Aadhaar number in JavaScript?", a: "Use <code>/(?&lt;!\\d)[2-9]\\d{3}([ -]?)\\d{4}\\1\\d{4}(?!\\d)/g</code>. It matches 12 digits starting with 2 to 9, with or without spaces or dashes. Check each match with the Verhoeff checksum, because a regex cannot do that." },
  { q: "How many digits of an Aadhaar number should stay visible?", a: "The usual format hides the first eight digits and shows the last four, as in XXXX XXXX 5017. UIDAI's own masked Aadhaar does the same." },
  { q: "Can I check offline that an Aadhaar number is real?", a: "No. The checksum only shows that a number is well formed. Whether it was issued, and to whom, can only be confirmed through UIDAI's own services." },
  { q: "Is masking the same as encryption?", a: "No. Masking throws digits away, so nobody can get them back from the masked text. Encrypted data can be read again with the key. Use masking for screens and logs, and encryption for the copy you must keep." },
];

const OPENAI_FAQ = [
  { q: "Does the answer get worse when names are masked?", a: "Usually not for support replies, summaries or classification, because <code>[NAME_1]</code> still reads as a person. It can matter when the value itself carries meaning, such as judging whether an address is complete. Test with your own prompts." },
  { q: "Does this work with Claude, Gemini or a local model?", a: "Yes. The manual way works with any model because it only changes text. There are also ready wrappers for Anthropic, the Vercel AI SDK and LangChain." },
  { q: "Can I ask a model to remove the PII instead?", a: "Only if that model runs on your own servers. If it is a hosted model, the personal data has already left by the time it answers." },
  { q: "How much time does masking add?", a: "Little. In our test, a question with eight passages and chat history took about 8 ms on a 4-core server, far less than the model call itself." },
];

const DPDP_FAQ = [
  { q: "When do the DPDP Rules apply to my app?", a: "Most duties start eighteen months after the rules were published in November 2025, which is mid-May 2027. The rules on the Data Protection Board already apply, and those on consent managers started in November 2026." },
  { q: "Does the DPDP Act apply to companies outside India?", a: "It can. The Act also covers processing outside India when it is connected to offering goods or services to people in India." },
  { q: "Is masking required by the DPDP Rules?", a: "Rule 6 requires appropriate data security measures and names masking as one example, next to encryption, obfuscation and virtual tokens. It does not say you must mask every field." },
  { q: "What is the penalty for a data breach under DPDP?", a: "Up to ₹250 crore for failing to keep reasonable security safeguards, and up to ₹200 crore for not notifying the Board or the affected people." },
  { q: "How long must logs be kept under the DPDP Rules?", a: "At least one year, unless another law requires something different." },
];

export const CHECKSUM = `const D = [
  [0,1,2,3,4,5,6,7,8,9], [1,2,3,4,0,6,7,8,9,5], [2,3,4,0,1,7,8,9,5,6], [3,4,0,1,2,8,9,5,6,7], [4,0,1,2,3,9,5,6,7,8],
  [5,9,8,7,6,0,4,3,2,1], [6,5,9,8,7,1,0,4,3,2], [7,6,5,9,8,2,1,0,4,3], [8,7,6,5,9,3,2,1,0,4], [9,8,7,6,5,4,3,2,1,0],
];
const P = [
  [0,1,2,3,4,5,6,7,8,9], [1,5,7,6,2,8,3,0,9,4], [5,8,0,3,7,9,6,1,4,2], [8,9,1,6,0,4,3,5,2,7],
  [9,4,5,3,1,2,6,8,7,0], [4,2,8,6,5,7,3,9,0,1], [2,7,9,3,8,0,6,4,1,5], [7,0,4,6,9,1,3,2,5,8],
];

const isAadhaar = (s) =>
  /^[2-9]\\d{11}$/.test(s) && [...s].reverse().reduce((c, n, i) => D[c][P[i % 8][n]], 0) === 0;

const maskAadhaar = (text) =>
  text.replace(/(?<!\\d)[2-9]\\d{3}([ -]?)\\d{4}\\1\\d{4}(?!\\d)/g, (match) => {
    const digits = match.replace(/\\D/g, "");
    return isAadhaar(digits) ? \`XXXX XXXX \${digits.slice(-4)}\` : match;
  });`;

export const articles = [
  {
    path: "articles/mask-aadhaar-nodejs/",
    image: "og-mask-aadhaar.png",
    parent,
    published: "2026-12-24",
    title: "How to mask Aadhaar numbers in Node.js (with working code)",
    description: "Mask Aadhaar numbers in JavaScript text, JSON and logs. Copy a dependency-free function with the Verhoeff checksum, and see where a regex alone goes wrong.",
    h1: "How to mask Aadhaar numbers in Node.js",
    crumb: "Mask Aadhaar in Node.js",
    summary: "A function you can copy, the checksum that makes it reliable, and how to cover logs and JSON.",
    faq: AADHAAR_FAQ,
    keywords: ["mask aadhaar nodejs", "aadhaar masking javascript", "aadhaar regex", "verhoeff algorithm javascript", "aadhaar validation"],
    body: () => `
<h1>How to mask Aadhaar numbers in Node.js</h1>
<p class="lead">To mask an Aadhaar number, find 12 digits that start with 2 to 9, confirm the last digit with the Verhoeff checksum, and keep only the last four. Here is code for that, and the cases it misses.</p>

${h2("A function you can copy")}
<p>This has no dependencies. It handles <code>491837265017</code>, <code>4918 3726 5017</code> and <code>4918-3726-5017</code>. The number is made up, but its checksum is valid.</p>
${code(CHECKSUM + `

maskAadhaar("Aadhaar: 4918 3726 5017");
// Aadhaar: XXXX XXXX 5017`)}

${h2("Aadhaar regex: why it is not enough alone")}
<p>Many other numbers have 12 digits: bank references, order numbers, some tracking codes. <code>/\\d{12}/</code> masks all of them, and your support team loses the reference they were looking for.</p>
<p>The last digit of an Aadhaar number is a checksum, calculated with the Verhoeff algorithm from the other eleven. Checking it removes about nine out of ten random 12-digit numbers. <strong>One in ten still passes by chance</strong>, so for free text you also need to look at the words nearby, such as &ldquo;UTR&rdquo; or &ldquo;order&rdquo;.</p>

${h2("What this function misses")}
${table(["Text", "Why it is missed"], [
  ["<code>4918.3726.5017</code>", "Dots between the groups"],
  ["<code>४९१८ ३७२६ ५०१७</code>", "Hindi digits: <code>\\d</code> in JavaScript only matches 0 to 9"],
  ["<code>UTR 4918 3726 5017</code>", "Masked although the label says it is a bank reference"],
  ["Aadhaar with one wrong digit", "The checksum fails, but a typo still reveals most of the number"],
])}

${h2("Using a library instead")}
<p><a href="../../">piilite</a> is an open-source library we build that handles these cases, along with PAN, UPI IDs, phone numbers and names.</p>
${code(`npm install piilite`, "bash")}
${code(`import { Piilite } from "piilite";

const shield = new Piilite({ types: ["AADHAAR"], mode: "mask" });

shield.redact("Aadhaar: 4918 3726 5017");  // Aadhaar: XXXX XXXX 5017
shield.redact("आधार ४९१८ ३७२६ ५०१७");      // the Aadhaar number is masked here too`)}

${h2("Masking JSON and API responses")}
<p><code>redactObject()</code> goes through every field, including free text such as notes:</p>
${code(`const { value } = shield.redactObject({
  name: "Priya",
  aadhaar: "491837265017",
  note: "verified 4918-3726-5017",
});
// { name: "Priya", aadhaar: "XXXXXXXX5017", note: "verified XXXXXXXX5017" }`)}
<p>The result also has a <code>redactionMap</code> with the original values. Do not log it or send it to the browser.</p>

${h2("Keeping Aadhaar out of logs")}
<p>Logs are where these numbers usually end up by accident. Mask them in the logger, so nobody has to remember:</p>
${code(`import pino from "pino";
import { piilitePino } from "piilite/pino";

const logger = pino(piilitePino({ level: "info" }));`)}

${h2("Before you ship")}
<ul>
<li>Mask on the server. If the browser gets the full number and hides it with CSS, it is not masked.</li>
<li>Do not use a plain hash as a mask. There are few enough 12-digit numbers to try them all, so use a keyed hash (HMAC).</li>
<li>Ask whether you need the number at all. Data you never stored cannot leak.</li>
<li>Test with made-up numbers, never a real person's.</li>
</ul>
${questions(AADHAAR_FAQ)}
<p>You can try your own examples in the <a href="../../playground/">playground</a>. It runs in your browser and sends nothing.</p>
`,
  },
  {
    path: "articles/remove-pii-before-openai/",
    image: "og-remove-pii.png",
    parent,
    published: "2026-12-24",
    title: "How to remove PII before calling the OpenAI API in Node.js",
    description: "Replace names, phone numbers and IDs with placeholders before a prompt leaves your server, then put the real values back in the answer. With Node.js code.",
    h1: "How to remove PII before calling OpenAI",
    crumb: "Remove PII before OpenAI",
    summary: "Swap personal data for placeholders, send the prompt, and restore the real values in the answer.",
    faq: OPENAI_FAQ,
    keywords: ["remove pii before openai", "redact pii openai nodejs", "anonymize prompt chatgpt api", "mask personal data llm"],
    body: () => `
<h1>How to remove PII before calling OpenAI</h1>
<p class="lead">Replace personal data with placeholders such as <code>[NAME_1]</code>, send that text to the model, then swap the real values back into the answer. The model can still do its job, and the real values stay on your server.</p>

${h2("What the model sees")}
${table(["Step", "Text"], [
  ["User writes", "I am Rahul Sharma, my refund is stuck. Call me on 9123456780."],
  ["Model receives", "I am [NAME_1], my refund is stuck. Call me on [PHONE_IN_1]."],
  ["Model answers", "Hi [NAME_1], we will call [PHONE_IN_1] today."],
  ["User reads", "Hi Rahul Sharma, we will call 9123456780 today."],
])}
<p>Numbered placeholders work better than <code>XXXX</code>. The model can tell two people apart, and you can reverse them.</p>

${h2("The short way: wrap the client")}
<p>These examples use <a href="../../">piilite</a>, an open-source library we build. It runs inside your app and makes no network calls of its own.</p>
${code(`npm install piilite openai`, "bash")}
${code(`import OpenAI from "openai";
import { withPiilite } from "piilite/openai";

const client = withPiilite(new OpenAI());

const res = await client.chat.completions.create({
  model: process.env.OPENAI_MODEL,
  messages: [{ role: "user", content: "I am Rahul Sharma, my refund is stuck. Call me on 9123456780." }],
});

console.log(res.choices[0].message.content); // real values are back`)}
<p>Streaming, tool calls and the Responses API work the same way. Calls it cannot mask, such as embeddings, throw an error instead of sending raw text.</p>

${h2("The manual way: any model")}
${code(`import { Piilite } from "piilite";
const shield = new Piilite();

const { redacted, redactionMap } = shield.detect(userMessage);
const answer = await callYourModel(redacted);
const reply = shield.restore(answer, redactionMap);`)}
<p>Keep <code>redactionMap</code> on the server. It holds the real values, so do not log it or send it with the prompt.</p>

${h2("Chat history and RAG")}
<p>If each message is masked separately, <code>[NAME_1]</code> can mean Rahul in one and Priya in the next. A session shares one set of placeholders:</p>
${code(`const session = shield.session();
const [question, ...passages] = session.redactAll([userQuestion, ...documents]);

const answer = await callYourModel(question, passages);
const reply = session.restore(answer);`)}

${h2("Places people forget")}
<ul>
<li><strong>Your logs and traces.</strong> Many tools store the full prompt. Mask before the logger, not only before the API.</li>
<li><strong>Embeddings.</strong> The text you index goes to a provider too.</li>
<li><strong>Tool results.</strong> A tool that reads your database can put a customer's record straight into the next request.</li>
<li><strong>Images and PDFs.</strong> Text tools like piilite do not see inside them.</li>
</ul>

${h2("What this does not solve")}
<p>No detector finds everything. On <a href="../../accuracy/">our own test set</a>, piilite's rules found every ID number, but about 72% of names and 50% of addresses. Unusual names with no clue around them are the hard case. Treat masking as one layer: also send the model only the fields it needs, and check your provider's data retention settings.</p>
<p>Details can also identify someone without a name. &ldquo;The only dentist in our village&rdquo; has nothing to mask.</p>
${questions(OPENAI_FAQ)}
<p>See the <a href="../../llm/">LLM guide</a> for Anthropic, the Vercel AI SDK, LangChain and streaming.</p>
`,
  },
  {
    path: "articles/dpdp-checklist-for-developers/",
    image: "og-dpdp.png",
    parent,
    published: "2026-12-24",
    title: "DPDP checklist for developers: what to build before May 2027",
    description: "India's DPDP Rules, 2025 turned into developer tasks: consent, masking, access logs, breach alerts, deletion and AI tools, with the rule number for each.",
    h1: "DPDP checklist for developers",
    crumb: "DPDP checklist",
    summary: "The DPDP Rules turned into engineering tasks, with the rule number and date for each.",
    faq: DPDP_FAQ,
    keywords: ["dpdp checklist developers", "dpdp rules 2025", "dpdp act compliance checklist", "dpdp rule 6 masking", "dpdp may 2027"],
    body: () => `
<h1>DPDP checklist for developers</h1>
<p class="lead">Most duties under India's data protection rules start in mid-May 2027. This page turns the ones that need code into tasks, with the rule number so you can check each one.</p>
<p><strong>This is a developer's reading of the rules, not legal advice.</strong> Exemptions and other laws may apply to you, so confirm your plan with a lawyer. The source is the <a href="${RULES}" rel="noopener">official text of the DPDP Rules, 2025</a>.</p>

${h2("The dates")}
<p>The rules are in the Gazette dated 13 November 2025, and rule 1 brings them in over three stages:</p>
${table(["When", "What starts"], [
  ["On publication, November 2025", "Definitions and the Data Protection Board (rules 1, 2, 17 to 21)"],
  ["One year later, November 2026", "Registration of consent managers (rule 4)"],
  ["Eighteen months later, mid-May 2027", "Notices, security, breach reporting, deletion and user rights (rules 3, 5 to 16, 22, 23)"],
])}
<p>Penalties can reach ₹250 crore for failing to keep reasonable security safeguards, and ₹200 crore for not reporting a breach (<a href="${PIB}" rel="noopener">government explainer, PDF</a>).</p>

${h2("1. Know what you store")}
<ul>
<li>List every table, bucket, log and third-party tool that holds personal data.</li>
<li>Write down why you need each field. Drop the ones with no answer.</li>
<li>Search the places nobody planned: log files, CSV exports, test fixtures and support chats.</li>
</ul>

${h2("2. Ask for consent properly (rule 3)")}
<ul>
<li>Show a notice that makes sense on its own, in plain language, with an itemised list of the data and the purpose.</li>
<li>Make withdrawing consent about as easy as giving it. One tap to agree means no email to leave.</li>
<li>Store which version of the notice each user accepted, and when. The rule does not spell this out, but you will need it to show what they agreed to.</li>
</ul>

${h2("3. Protect the data (rule 6)")}
<p>Rule 6 sets minimum safeguards. It names encryption, obfuscation, masking and virtual tokens as examples.</p>
<ul>
<li>Encrypt personal data, and mask it on screens and in exports where the full value is not needed.</li>
<li>Limit who and what can read it, including internal admin panels.</li>
<li>Log access to personal data and review those logs, so you can spot misuse.</li>
<li>Keep backups you have actually restored once.</li>
<li>Put security duties in your contracts with vendors who process data for you.</li>
</ul>

${h2("4. Keep the right logs for a year (rules 6 and 8)")}
<p>You must keep access logs for one year. Rule 8 also sets a one-year minimum for the personal data and processing logs themselves, even if the user deletes their account, unless another law says otherwise.</p>
<ul>
<li>Set log retention to at least one year, then delete. Many log tools default to far less.</li>
<li>Record <em>who accessed which record</em>, not the record's contents. A user ID is enough; an Aadhaar number in the log is a new problem.</li>
</ul>

${h2("5. Be ready for a breach (rule 7)")}
<ul>
<li>Tell affected users and the Board <strong>without delay</strong>.</li>
<li>Send the Board the detailed report <strong>within 72 hours</strong> of becoming aware.</li>
<li>Build the query now that answers &ldquo;which users were affected?&rdquo;, and draft the message in plain words.</li>
</ul>

${h2("6. Delete data, and let users ask (rules 8, 9 and 14)")}
<ul>
<li>Build deletion that also reaches search indexes, caches, analytics and vendors, and that respects the one-year minimum above.</li>
<li>Certain large platforms must also delete the data of inactive users after a set period, with at least 48 hours' warning. Check the Third Schedule to see if you are one.</li>
<li>Give users a way to see, correct and erase their data, and answer complaints within 90 days.</li>
<li>Publish a contact for privacy questions on your site or app.</li>
</ul>

${h2("7. Check for children (rule 10)")}
<p>A child is anyone under 18. You need a parent's verifiable consent before processing a child's data, with some exemptions listed in the rules. If students or gamers use your product, plan this early.</p>

${h2("8. Look at your AI features")}
<ul>
<li>A prompt sent to a hosted model is personal data leaving your system. List every place your code calls one.</li>
<li>Send only the fields the model needs, and <a href="../remove-pii-before-openai/">mask the rest first</a>.</li>
<li>Check what your provider stores and for how long.</li>
</ul>

${h2("Where a masking library helps, and where it does not")}
<p>We build <a href="../../">piilite</a>, a free library that finds and masks Indian personal data. It helps with parts of steps 1, 3, 4 and 8:</p>
${code(`npx piilite scan ./logs --preset dpdp          # find personal data in files
npx piilite scan . --preset secrets --fail     # stop a build that contains keys`, "bash")}
<p>It does not handle consent, breach reporting, deletion or children's data, and it misses some names and addresses. No library makes you compliant.</p>

${h2("If you only have one week")}
<ol>
<li>Scan your logs and exports for personal data, and stop it at the logger.</li>
<li>Set access log retention to one year.</li>
<li>Remove admin access people no longer need.</li>
<li>Write the breach message and decide who sends it.</li>
</ol>
${questions(DPDP_FAQ)}
<p>Found a mistake on this page? <a href="${REPO}/issues">Tell us</a> and we will correct it.</p>
`,
  },
];

export const articleIndex = {
  path: "articles/",
  title: "Articles on masking personal data in JavaScript | piilite",
  description: "Practical guides for developers: masking Aadhaar in Node.js, removing PII before calling OpenAI, and a DPDP checklist with rule numbers and dates.",
  h1: "Articles",
  crumb: "Articles",
  schemaType: "CollectionPage",
  body: () => `
<h1>Articles</h1>
<p class="lead">Practical guides to handling personal data in JavaScript apps, with code that is tested against the library.</p>
<ul class="articles">
${articles.map((a) => `<li><h2><a href="${a.path.replace("articles/", "")}">${a.h1}</a></h2><p>${a.summary}</p></li>`).join("\n")}
</ul>
`,
};
