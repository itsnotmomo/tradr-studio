// News clip reels for tradr markets (#432.5): a real clip of something that happened, NOT edited, with only a short
// title + caption card in the Tradr news look over the first seconds. 9:16 1080x1920, original sound, cropped to fill
// (rule: no bars, no blurred fill), centred on the person (`focus`).
//   npx tsx scripts/news/clip.ts <clip.json>
// clip.json: {url, start, end, title, sub, focus?, card?, source: {name, handle?, url}}
//   url    the video page (official/public: C-SPAN, government, company channels, press conferences; never Instagram)
//   start/end  seconds or "mm:ss" / "hh:mm:ss" of the moment (≤ 90 s)
//   title  2-7 words, the hook (League Gothic, white; *word* = red accent)   sub  one short line of context
//   focus  0..1, where the person is across a wide frame (0.5 = centre)   card  seconds the card stays (default 3.5)
// The card is placed by the FACE (Mohamed, 5 Dec 2026: "never over the person's head or face"): Apple Vision finds the
// face on 5 frames of the card's seconds; the card sits in the bottom third (its bottom at y 1560, above Instagram's
// caption area) when that is below the head, else above the head; if neither fits it stops (pick another moment or a
// shorter title). check-frame1.jpg, check-1.7s.jpg and check-end.jpg are written next to the clip: LOOK at them every time.
// Writes clip.mp4 + poster.jpg next to the json; deletes the download. Then: desk.ts reel <reel.json> with
// "video": "clip.mp4", "poster": "poster.jpg", "home": "tradr_social", "source": {…}.
// Sound (Mohamed, 6 Dec 2026: "audio is too low"): every clip gets loudness.ts's speech step (gentle compression, two-pass
// loudnorm to -12 LUFS, true peak -1 dBTP; picture copied), and a clip whose final loudness is outside -13 to -11 LUFS is refused.
import { readFile, writeFile, rm, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
import { fixLoudness, loudnessProblems, measure } from "./loudness";

const secs = (v: string | number) => typeof v === "number" ? v : String(v).split(":").reduce((a, x) => a * 60 + Number(x), 0);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

/** Renders the card with its box at y = top (px); returns the box's top and bottom. */
async function card(title: string, sub: string, out: string, top: number) {
  const fonts = path.join(path.dirname(new URL(import.meta.url).pathname), "fonts");
  const h1 = esc(title).replace(/\*([^*]+)\*/g, "<em>$1</em>");
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: LG; src: url(file://${fonts}/LeagueGothic.ttf); }
@font-face { font-family: In; src: url(file://${fonts}/Inter.ttf); font-weight: 100 900; }
html, body { margin: 0; width: 1080px; height: 1920px; background: transparent; }
.shade { position: absolute; left: 0; right: 0; }
.box { position: absolute; left: 70px; right: 70px; top: ${top}px; }
.tag { display: inline-block; background: #E5262B; color: #fff; font: 800 30px/1 In; letter-spacing: .06em; padding: 12px 18px; border-radius: 10px; text-transform: uppercase; }
h1 { margin: 26px 0 0; font: 400 128px/.9 LG; color: #fff; -webkit-text-stroke: .02em #fff; text-transform: uppercase; letter-spacing: .01em; text-wrap: balance; }
h1 em { font-style: normal; color: #ff3b40; -webkit-text-stroke-color: #ff3b40; }
p { margin: 26px 0 0; font: 600 40px/1.25 In; color: #f1f1f1; text-wrap: balance; text-shadow: 0 2px 12px rgba(0,0,0,.6); }
</style></head><body><div class="shade"></div><div class="box"><span class="tag">Watch</span><h1>${h1}</h1>${sub ? `<p>${esc(sub)}</p>` : ""}</div></body></html>`;
  const tmp = out.replace(/\.png$/, ".html");
  await writeFile(tmp, html);
  const b = await chromium.launch({ channel: "chrome" });
  try {
    const pg = await b.newPage({ viewport: { width: 1080, height: 1920 } });
    await pg.goto(`file://${tmp}`); await pg.evaluate(() => document.fonts.ready);
    // A dark band behind the text only, fading out above and below it (not over the face).
    const r = await pg.evaluate(() => {
      const b = document.querySelector(".box")!.getBoundingClientRect(); const sh = document.querySelector(".shade") as HTMLElement;
      const t = Math.max(0, b.top - 160), h = Math.min(1920, b.bottom + 140) - t;
      sh.style.top = `${t}px`; sh.style.height = `${h}px`;
      const a = ((b.top - t) / h) * 100, z = ((b.bottom - t) / h) * 100;
      sh.style.background = `linear-gradient(180deg, rgba(7,8,8,0) 0%, rgba(7,8,8,.8) ${a}%, rgba(7,8,8,.85) ${z}%, rgba(7,8,8,0) 100%)`;
      return { top: Math.round(b.top), bottom: Math.round(b.bottom) };
    });
    await pg.screenshot({ path: out, omitBackground: true });
    return r;
  } finally { await b.close(); await rm(tmp, { force: true }); }
}

const FACE_BIN = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "..", ".news", "bin", "face");
const SAFE_TOP = 160, SAFE_BOTTOM = 1560, GAP = 40;
type Head = { t: number; top: number; bottom: number } | null;
/** The head (face box + hair above, chin below) in px on the 1080x1920 frame at time t, or null when no face is found. */
function headAt(img: string, t: number): Head {
  const f = JSON.parse(execFileSync(FACE_BIN, [img], { encoding: "utf8" }).trim() || "{}");
  if (f.h == null) return null;
  return { t, top: Math.round((f.y - f.h * 0.55) * 1920), bottom: Math.round((f.y + f.h * 1.12) * 1920) };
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
    const frame = `scale=w='if(gt(a,9/16),-2,1080)':h='if(gt(a,9/16),1920,-2)':flags=lanczos,crop=1080:1920:(iw-1080)*${focus}:(ih-1920)/2,setsar=1`;
    // Where the head is during the card's seconds (5 frames), then where the card can go without touching it.
    const heads: Head[] = [];
    for (const t of [0, hold * 0.25, hold * 0.5, hold * 0.75, Math.max(0, hold - 0.1)]) {
      const f = path.join(dl, `face-${t.toFixed(2)}.jpg`);
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", t.toFixed(2), "-i", raw, "-vf", frame, "-frames:v", "1", "-q:v", "3", f]);
      heads.push(headAt(f, t));
    }
    const found = heads.filter(Boolean) as NonNullable<Head>[];
    const hTop = found.length ? Math.min(...found.map((h) => h.top)) : null, hBot = found.length ? Math.max(...found.map((h) => h.bottom)) : null;
    const size = await card(c.title, c.sub || "", png, 0); // measure the card
    const ch = size.bottom - size.top;
    let top: number, where: string;
    if (hBot == null) { top = SAFE_BOTTOM - ch; where = "bottom third (no face found: CHECK the frames by eye)"; }
    else if (SAFE_BOTTOM - ch >= hBot + GAP) { top = SAFE_BOTTOM - ch; where = "bottom third, below the face"; }
    else if (hTop! - GAP - ch >= SAFE_TOP) { top = SAFE_TOP; where = "top, above the head"; }
    else throw new Error(`the card (${ch}px) can't fit without covering the face (head ${hTop}-${hBot}px): pick another moment, a shorter title or sub`);
    const placed = await card(c.title, c.sub || "", png, top);
    if (hBot != null && placed.bottom > hTop! - GAP && placed.top < hBot + GAP) throw new Error(`card ${placed.top}-${placed.bottom}px would touch the head ${hTop}-${hBot}px`);
    const out = path.join(dir, "clip.mp4"), quiet = path.join(dl, "quiet.mov"); // lossless sound until the one AAC encode in loudness.ts
    const fc = [
      `[0:v]${frame},fps=30[v]`,
      `[1:v]format=rgba,fade=t=in:st=0:d=0.25:alpha=1,fade=t=out:st=${hold - 0.4}:d=0.4:alpha=1[o]`,
      `[v][o]overlay=0:0:enable='lt(t,${hold})':format=auto,format=yuv420p[out]`,
    ].join(";");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-loop", "1", "-t", String(hold), "-i", png, "-filter_complex", fc,
      "-map", "[out]", "-map", "0:a:0", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-c:a", "pcm_s16le",
      "-movflags", "+faststart", "-shortest", quiet], { stdio: "inherit", timeout: 20 * 60e3 });
    // Speech loudness to -12 LUFS / -1 dBTP (picture copied), then the check: refuse a clip outside -13 to -11 LUFS.
    const loud = fixLoudness(quiet, out);
    const final = measure(out), bad = loudnessProblems(final);
    if (bad.length) { await rm(out, { force: true }); throw new Error(`clip refused, sound: ${bad.join("; ")} (source was ${loud.before.i} LUFS)`); }
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", "1.2", "-i", out, "-frames:v", "1", "-q:v", "3", path.join(dir, "poster.jpg")]);
    // Frames to LOOK at every time: the first frame, the middle and the end of the card.
    for (const [name, t] of [["check-frame1.jpg", 0], ["check-1.7s.jpg", hold / 2], ["check-end.jpg", Math.max(0, hold - 0.5)]] as const)
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(t), "-i", out, "-frames:v", "1", "-q:v", "3", path.join(dir, name)]);
    const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", out], { encoding: "utf8" }));
    console.log(JSON.stringify({ video: "clip.mp4", poster: "poster.jpg", duration: Number(probe.format.duration), streams: probe.streams,
      loudness: { before: loud.before, after: final, denoise: loud.denoise, normalization: loud.normalization },
      card: { top: placed.top, bottom: placed.bottom, where }, head: hBot == null ? null : { top: hTop, bottom: hBot, framesWithFace: `${found.length}/5` },
      look: ["check-frame1.jpg", "check-1.7s.jpg", "check-end.jpg"] }));
  } finally { await rm(dl, { recursive: true, force: true }); }
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
