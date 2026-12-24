// Records site/assets/demo.gif. The masked text and the restored reply are real piilite output.
// Needs playwright and ffmpeg: node site/demo/make.mjs
import { rmSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { Piilite } from "../../src/index.js";

const { chromium } = createRequire(join(process.env.PLAYWRIGHT_DIR ?? process.cwd(), "x.js"))("playwright");
const text = "Hi, I am Rahul Sharma. My Aadhaar is 4918 3726 5017 and PAN is ABCPS1234K. Please update my phone to 9123456780.";
const modelReply = "Done, [NAME_1]. Your phone number is now [PHONE_IN_1].";

const shield = new Piilite();
const r = shield.detect(text);
const input = [];
let pos = 0;
for (const d of r.detections) {
  input.push([text.slice(pos, d.position[0])], [d.value, d.placeholder]);
  pos = d.position[1];
}
input.push([text.slice(pos)]);
if (input.map((p) => p[1] ?? p[0]).join("") !== r.redacted) throw new Error("masked text differs");
const reply = modelReply.split(/(\[[A-Z_]+\d+\])/).map((p) => [shield.restore(p, r.redactionMap), p.startsWith("[")]);
if (reply.map((p) => p[0]).join("") !== shield.restore(modelReply, r.redactionMap)) throw new Error("reply differs");
console.log(r.redacted, "\n", reply.map((p) => p[0]).join(""));

const FPS = 10;
const SECONDS = 15;
const dir = mkdtempSync(join(tmpdir(), "demo-"));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 960, height: 520 } });
await page.addInitScript((d) => (globalThis.D = d), { input, reply });
await page.goto(new URL("demo.html", import.meta.url).href);
for (let i = 0; i < FPS * SECONDS; i++) {
  await page.evaluate((t) => frame(t), i / FPS);
  await page.screenshot({ path: join(dir, String(i).padStart(4, "0") + ".png") });
}
await browser.close();
const out = new URL("../assets/demo.gif", import.meta.url).pathname;
execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", String(FPS), "-i", join(dir, "%04d.png"), "-vf", "split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", "-loop", "0", out]);
rmSync(dir, { recursive: true });
