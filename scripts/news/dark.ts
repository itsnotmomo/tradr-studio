// tradr__app dark carousels (#432.5): renders every slide-<n>.html in a folder to slide-<n>.jpg, 1080x1350, with the
// house look (dark/base.css) injected first. The slide's own <style> comes after, so a remake can change anything.
//   npx tsx scripts/news/dark.ts <folder>          → <folder>/slide-1.jpg … and <folder>/sheet.jpg (all slides, small)
// Write each slide as a body fragment or a full HTML page. Check every slide at full size after rendering.
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";

async function main() {
  const dir = path.resolve(process.argv[2] || "");
  if (!process.argv[2]) throw new Error("usage: dark.ts <folder with slide-1.html …>");
  const base = path.join(path.dirname(new URL(import.meta.url).pathname), "dark", "base.css");
  const files = (await readdir(dir)).filter((f) => /^slide-\d+\.html$/.test(f)).sort((a, b) => parseInt(a.slice(6)) - parseInt(b.slice(6)));
  if (!files.length) throw new Error(`no slide-<n>.html in ${dir}`);
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 2 });
  const out: string[] = [];
  try {
    for (const f of files) {
      const src = await readFile(path.join(dir, f), "utf8");
      const link = `<link rel="stylesheet" href="file://${base}">`;
      const html = /<html/i.test(src) ? src.replace(/<head[^>]*>/i, (m) => m + link) : `<!doctype html><html><head><meta charset="utf-8">${link}</head><body>${src}</body></html>`;
      const tmp = path.join(dir, `.${f}`);
      await writeFile(tmp, html);
      await page.goto(`file://${tmp}`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(150);
      const png = path.join(dir, f.replace(/\.html$/, ".png"));
      await page.screenshot({ path: png, clip: { x: 0, y: 0, width: 1080, height: 1350 } });
      const jpg = png.replace(/\.png$/, ".jpg");
      // 2x for sharp text, then down to 1080x1350.
      execFileSync("sips", ["-z", "1350", "1080", "-s", "format", "jpeg", "-s", "formatOptions", "92", png, "--out", jpg], { stdio: "ignore" });
      execFileSync("rm", ["-f", png, tmp]);
      out.push(jpg);
    }
  } finally { await browser.close(); }
  // A contact sheet to look at the whole carousel at once.
  const tiles = out.map((f) => ["-i", f]).flat();
  const scaled = out.map((_, i) => `[${i}]scale=360:450[v${i}]`).join(";");
  const fc = out.length > 1 ? `${scaled};${out.map((_, i) => `[v${i}]`).join("")}hstack=inputs=${out.length}` : "[0]scale=360:450";
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...tiles, "-filter_complex", fc, "-frames:v", "1", path.join(dir, "sheet.jpg")]);
  console.log(JSON.stringify({ slides: out.map((f) => path.basename(f)), sheet: "sheet.jpg" }));
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
