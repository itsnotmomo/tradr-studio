// Tests the reel-cover step (igcover.ts) on a LOCAL copy of Instagram's Edit step, in a fresh headless browser with no
// profile and no account (#432, Mohamed 6 Dec 2026: never test in a real Instagram account).
//   npx tsx --test scripts/news/igcover.test.ts
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { readFile, mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { chromium, type Browser } from "playwright-core";
import sharp from "sharp";
import { coverFile, setCover } from "./igcover";

let server: Server, base = "", browser: Browser, jpg: Buffer;

// A local model of the composer's Edit step for a video (NOT checked against the live page: never opened in a real account): a dialog with "Cover photo",
// "Select from computer", the composer's video input, and the cover's image-only input. Variants per test.
const page = (v: "input" | "chooser" | "nocover" | "nopreview") => `<!doctype html><html><body>
<div role="dialog"><h2>Edit</h2><input type="file" accept="video/mp4,video/quicktime" style="display:none">
${v === "nocover" ? "<p>Trim</p>" : `<section><h3>Cover photo</h3>
  ${v === "chooser" ? `<button id="sel">Select from computer</button><input id="f" type="file" style="display:none">` : `<span>Select from computer</span><input id="f" type="file" accept="image/jpeg,image/png,image/heic" style="display:none">`}
  <div id="prev"></div></section>`}
</div>
<script>
const f = document.getElementById("f"), s = document.getElementById("sel");
if (s) s.onclick = () => f.click();
if (f) f.onchange = () => { ${v === "nopreview" ? "" : `const im = new Image(); im.src = URL.createObjectURL(f.files[0]); document.getElementById("prev").appendChild(im);`} };
</script></body></html>`;

before(async () => {
  jpg = await sharp({ create: { width: 108, height: 192, channels: 3, background: "#335" } }).jpeg().toBuffer();
  server = createServer((req, res) => {
    if (req.url === "/cover.jpg") { res.writeHead(200, { "content-type": "image/jpeg" }); res.end(jpg); return; }
    if (req.url === "/missing.jpg") { res.writeHead(404); res.end(); return; }
    const v = (req.url ?? "").slice(1) as "input";
    res.writeHead(200, { "content-type": "text/html" }); res.end(page(v));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  browser = await chromium.launch({ channel: "chrome", headless: true });
});
after(async () => { await browser?.close(); server?.close(); });

async function run(v: "input" | "chooser" | "nocover" | "nopreview") {
  const dir = await mkdtemp(path.join(os.tmpdir(), "igcover-test-"));
  const file = await coverFile("t", { url: `${base}/cover.jpg`, person: "Test" }, dir);
  const p = await browser.newPage();
  await p.goto(`${base}/${v}`);
  try { await setCover(p, file, { waitMs: 1500, settleMs: 300 }); return p; } catch (e) { await p.close(); throw e; }
}

test("downloads the cover exactly", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "igcover-test-"));
  const f = await coverFile("t", { url: `${base}/cover.jpg`, person: "Test" }, dir);
  assert.deepEqual(await readFile(f), jpg);
  await assert.rejects(coverFile("t", { url: `${base}/missing.jpg`, person: "Test" }, dir), /Couldn't download the cover \(404\)/);
});

test("sets the cover through the image-only input, not the video input", async () => {
  const p = await run("input");
  const got = await p.evaluate(() => ({ video: (document.querySelector('input[accept^="video"]') as HTMLInputElement).files!.length, cover: (document.getElementById("f") as HTMLInputElement).files![0]?.name, shown: document.querySelectorAll("#prev img").length }));
  assert.deepEqual(got, { video: 0, cover: "cover.jpg", shown: 1 });
  await p.close();
});

test("uses 'Select from computer' when the input doesn't say it takes images", async () => {
  const p = await run("chooser");
  assert.equal(await p.evaluate(() => (document.getElementById("f") as HTMLInputElement).files![0]?.name), "cover.jpg");
  await p.close();
});

test("stops the hand-over when there is no Cover photo section", async () => {
  await assert.rejects(run("nocover"), /no Cover photo section: cover not set/);
});

test("stops the hand-over when Instagram doesn't show the cover after the upload", async () => {
  await assert.rejects(run("nopreview"), /didn't show the cover after the upload/);
});
