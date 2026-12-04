// News clip reels for tradr markets (#432.5): a real clip of something that happened, NOT edited, with only a short
// title + caption card in the Tradr news look over the first seconds. 9:16 1080x1920, original sound, cropped to fill
// (rule: no bars, no blurred fill), centred on the person (`focus`).
//   npx tsx scripts/news/clip.ts <clip.json>
// clip.json: {url, start, end, title, sub, focus?, card?, source: {name, handle?, url}}
//   url    the video page (official/public: C-SPAN, government, company channels, press conferences; never Instagram)
//   start/end  seconds or "mm:ss" / "hh:mm:ss" of the moment (≤ 90 s)
//   title  2-7 words, the hook (League Gothic, white; *word* = red accent)   sub  one short line of context
//   focus  0..1, where the person is across a wide frame (0.5 = centre)   card  seconds the card stays (default 3.5)
// Writes clip.mp4 + poster.jpg next to the json; deletes the download. Then: desk.ts reel <reel.json> with
// "video": "clip.mp4", "poster": "poster.jpg", "home": "tradr_social", "source": {…}.
import { readFile, writeFile, rm, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";

const secs = (v: string | number) => typeof v === "number" ? v : String(v).split(":").reduce((a, x) => a * 60 + Number(x), 0);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

async function card(title: string, sub: string, out: string) {
  const fonts = path.join(path.dirname(new URL(import.meta.url).pathname), "fonts");
  const h1 = esc(title).replace(/\*([^*]+)\*/g, "<em>$1</em>");
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: LG; src: url(file://${fonts}/LeagueGothic.ttf); }
@font-face { font-family: In; src: url(file://${fonts}/Inter.ttf); font-weight: 100 900; }
html, body { margin: 0; width: 1080px; height: 1920px; background: transparent; }
.top { position: absolute; left: 0; right: 0; top: 0; height: 900px; background: linear-gradient(180deg, rgba(7,8,8,.92) 0%, rgba(7,8,8,.78) 45%, rgba(7,8,8,0) 100%); }
.box { position: absolute; left: 70px; right: 70px; top: 230px; }
.tag { display: inline-block; background: #E5262B; color: #fff; font: 800 30px/1 In; letter-spacing: .06em; padding: 12px 18px; border-radius: 10px; text-transform: uppercase; }
h1 { margin: 26px 0 0; font: 400 128px/.9 LG; color: #fff; -webkit-text-stroke: .02em #fff; text-transform: uppercase; letter-spacing: .01em; text-wrap: balance; }
h1 em { font-style: normal; color: #ff3b40; -webkit-text-stroke-color: #ff3b40; }
p { margin: 26px 0 0; font: 600 40px/1.25 In; color: #f1f1f1; text-wrap: balance; text-shadow: 0 2px 12px rgba(0,0,0,.6); }
</style></head><body><div class="top"></div><div class="box"><span class="tag">Watch</span><h1>${h1}</h1>${sub ? `<p>${esc(sub)}</p>` : ""}</div></body></html>`;
  const tmp = out.replace(/\.png$/, ".html");
  await writeFile(tmp, html);
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const pg = await b.newPage({ viewport: { width: 1080, height: 1920 } });
    await pg.goto(`file://${tmp}`); await pg.evaluate(() => document.fonts.ready);
    await pg.screenshot({ path: out, omitBackground: true });
  } finally { await b.close(); await rm(tmp, { force: true }); }
}

async function main() {
  const jp = path.resolve(process.argv[2] || "");
  if (!process.argv[2]) throw new Error("usage: clip.ts <clip.json>");
  const dir = path.dirname(jp);
  const c = JSON.parse(await readFile(jp, "utf8"));
  if (!c.url || c.start == null || c.end == null || !c.title || !c.source?.name || !c.source?.url) throw new Error("clip.json needs url, start, end, title, source {name, url}");
  if (/instagram\.com/i.test(c.url + c.source.url)) throw new Error("Never Instagram for clips (#382).");
  const s = secs(c.start), e = secs(c.end), dur = e - s;
  if (!(dur > 3 && dur <= 90)) throw new Error(`clip length ${dur}s: 3-90 s`);
  const focus = Math.min(1, Math.max(0, Number(c.focus ?? 0.5)));
  const hold = Number(c.card ?? 3.5);
  const dl = path.join(dir, "dl"); await mkdir(dl, { recursive: true });
  try {
    execFileSync("yt-dlp", ["--no-playlist", "--quiet", "--no-warnings", "--download-sections", `*${s}-${e}`, "--force-keyframes-at-cuts",
      "-f", "bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b", "--merge-output-format", "mp4",
      "-o", path.join(dl, "raw.%(ext)s"), c.url], { stdio: "inherit", timeout: 15 * 60e3 });
    const raw = path.join(dl, (await readdir(dl)).find((f) => f.startsWith("raw."))!);
    const png = path.join(dir, "card.png");
    await card(c.title, c.sub || "", png);
    const out = path.join(dir, "clip.mp4");
    const fc = [
      `[0:v]scale=w='if(gt(a,9/16),-2,1080)':h='if(gt(a,9/16),1920,-2)':flags=lanczos,crop=1080:1920:(iw-1080)*${focus}:(ih-1920)/2,setsar=1,fps=30[v]`,
      `[1:v]format=rgba,fade=t=in:st=0:d=0.25:alpha=1,fade=t=out:st=${hold - 0.4}:d=0.4:alpha=1[o]`,
      `[v][o]overlay=0:0:enable='lt(t,${hold})':format=auto,format=yuv420p[out]`,
    ].join(";");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-loop", "1", "-t", String(hold), "-i", png, "-filter_complex", fc,
      "-map", "[out]", "-map", "0:a:0", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-c:a", "aac", "-b:a", "160k",
      "-movflags", "+faststart", "-shortest", out], { stdio: "inherit", timeout: 20 * 60e3 });
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", "1.2", "-i", out, "-frames:v", "1", "-q:v", "3", path.join(dir, "poster.jpg")]);
    const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", out], { encoding: "utf8" }));
    console.log(JSON.stringify({ video: "clip.mp4", poster: "poster.jpg", duration: Number(probe.format.duration), streams: probe.streams }));
  } finally { await rm(dl, { recursive: true, force: true }); }
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
