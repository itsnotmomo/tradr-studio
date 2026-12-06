// Clip reel covers (#432, Mohamed 6 Dec 2026): "Just the person being talked about, or if it's a company, the head of
// the company, in a very aesthetic way, so the reels section looks very nice." Like a music news page's reels tab:
// one big, sharp, real photo of the person, no headline, the face inside the 3:4 centre Instagram's grid shows.
//
//   npx tsx scripts/news/cover.ts <dir>/cover.json            renders the options → <dir>/cover-1.jpg …, check.jpg
//   npx tsx --env-file=.env.local --conditions=react-server scripts/news/cover.ts <dir>/cover.json --publish
//        renders, uploads every option to Blob and saves them on the draft (the best one chosen)
//
// cover.json: {
//   draftId, person: "Jensen Huang",
//   options: [{ src: <url or file>, what, credit, page, license?,
//               zoom?: 1 (bigger = closer), fx?/fy?: face centre override (0..1 of the photo),
//               faceY?: 0.36 (face height in the grid area; lower it for a tight portrait that ends at the shoulders),
//               bg?: "#hex" }],
//   best?: 0 (index; default = the sharpest, biggest face), line?: "2-3 words" (tiny, only if it really helps) }
//
// Same crop logic on every cover: the face is found with Apple Vision (face.swift), scaled so it fills about a third
// of the 3:4 grid area (zoom changes it), centred left/right and set at 36% of the 3:4 area from its top. A photo that
// doesn't reach an edge is extended with its own edge colour (studio portraits on a plain background). One gentle
// grade (contrast, clarity) on all, and the small tradr T at the bottom of the grid area. Never AI faces, never a
// different person: every option must be a real press / official photo of exactly this person (check it by eye
// against the clip, and that the source page names them).
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import sharp, { type OverlayOptions, type Sharp } from "sharp";
import type { CoverOption } from "../../src/lib/news";

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, "../..");
const FACE_BIN = path.join(ROOT, ".news/bin/face");
const UA = "TradrStudioNews/1.0 (https://tradr.me; news desk)";
export const CW = 1080, CH = 1920;
/** Instagram's profile grid shows the 3:4 centre of a 9:16 reel cover. */
export const GRID = { top: (CH - 1440) / 2, h: 1440 };
/** The face (Vision box, brows to chin) fills this share of the grid area's height at zoom 1. */
const FACE_SHARE = 0.25;
/** Where the face centre sits, from the grid area's top. */
const FACE_Y = 0.36;
/** More upscaling than this is soft: refused (pick a bigger photo, or lower zoom). */
const MAX_UPSCALE = 2.2;

type Opt = { src: string; what?: string; credit: string; page?: string; license?: string; zoom?: number; fx?: number; fy?: number; faceY?: number; bg?: string };
type Spec = { draftId: string; person: string; options: Opt[]; best?: number; line?: string };
type Made = { file: string; opt: Opt; scale: number; faceH: number; score: number; faces: number };

async function face(file: string) {
  if (!existsSync(FACE_BIN)) {
    await mkdir(path.dirname(FACE_BIN), { recursive: true });
    await run("swiftc", ["-O", path.join(import.meta.dirname, "face.swift"), "-o", FACE_BIN]);
  }
  const { stdout } = await run(FACE_BIN, [file]);
  const f = JSON.parse(stdout || "{}");
  return typeof f.w === "number" ? (f as { x: number; y: number; w: number; h: number; n: number }) : null;
}

async function local(dir: string, src: string, i: number) {
  if (!/^https?:/.test(src)) return path.resolve(dir, src);
  const out = path.join(dir, "photos", `${i + 1}${path.extname(src.split("?")[0]).toLowerCase() || ".jpg"}`);
  if (existsSync(out)) return out;
  await mkdir(path.dirname(out), { recursive: true });
  const r = await fetch(src, { headers: { "user-agent": UA } });
  if (!r.ok) throw new Error(`Photo ${i + 1}: download failed (${r.status}) ${src}`);
  await writeFile(out, Buffer.from(await r.arrayBuffer()));
  return out;
}

/** The average colour of a thin strip along one edge (to extend a plain studio background). */
async function edgeColour(img: Sharp, w: number, h: number, side: "top" | "bottom" | "left" | "right") {
  const s = Math.max(2, Math.round(Math.min(w, h) * 0.02));
  const r = side === "top" ? { left: 0, top: 0, width: w, height: s } : side === "bottom" ? { left: 0, top: h - s, width: w, height: s }
    : side === "left" ? { left: 0, top: 0, width: s, height: h } : { left: w - s, top: 0, width: s, height: h };
  const st = await img.clone().extract(r).stats();
  const [R, G, B] = st.channels.map((c: { mean: number }) => Math.round(c.mean));
  return { r: R, g: G, b: B, alpha: 1 };
}

const T_PATH = "M4 0H260L242 52H153L135 243L67 290L91 52H0Z"; // the tradr T (logo-t-green.svg)

function overlay(line?: string) {
  // A soft vignette (the light falls on the face), a gentle dark fade at the very bottom, and the small T just under
  // the grid area (white, quiet: the reels tab shows it, the 3:4 grid doesn't). The optional line: tiny, above the T.
  const tW = 30, tH = Math.round((tW * 290) / 260), tX = (CW - tW) / 2, tY = GRID.top + GRID.h + 40; // just below the grid area: seen in the reels tab, never on a face
  const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${CW}" height="${CH}">
  <defs>
    <radialGradient id="v" cx="50%" cy="40%" r="75%"><stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".34"/></radialGradient>
    <linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient>
    <filter id="s" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="1" stdDeviation="3" flood-opacity=".45"/></filter>
  </defs>
  <rect width="100%" height="100%" fill="url(#v)"/>
  <rect y="${GRID.top + GRID.h - 220}" width="100%" height="${CH - (GRID.top + GRID.h - 220)}" fill="url(#b)"/>
  <g filter="url(#s)" opacity=".92"><path transform="translate(${tX} ${tY}) scale(${tW / 260})" fill="#fff" d="${T_PATH}"/></g>
  ${line ? `<text x="${CW / 2}" y="${tY - 22}" text-anchor="middle" font-family="Inter, Helvetica, Arial" font-weight="600" font-size="26" letter-spacing="3" fill="#fff" opacity=".9" filter="url(#s)">${esc(line.toUpperCase())}</text>` : ""}
</svg>`);
}

async function make(dir: string, spec: Spec, opt: Opt, i: number): Promise<Made> {
  const file = await local(dir, opt.src, i);
  const src = sharp(file).rotate();
  const meta = await src.metadata();
  let W = meta.width!, H = meta.height!;
  if (meta.orientation && meta.orientation >= 5) [W, H] = [H, W];
  const flat = path.join(dir, "photos", `${i + 1}.flat.png`);
  await mkdir(path.dirname(flat), { recursive: true });
  await src.clone().png().toFile(flat);
  const f = await face(flat);
  if (!f && (opt.fx == null || opt.fy == null)) throw new Error(`Photo ${i + 1}: no face found. Give fx/fy, or pick another photo.`);
  const fcx = opt.fx ?? f!.x + f!.w / 2, fcy = opt.fy ?? f!.y + f!.h / 2;
  const fh = (f?.h ?? 0.2) * H;
  // Scale: the face fills FACE_SHARE of the grid area (× zoom), but the photo always covers the full width.
  let scale = (GRID.h * FACE_SHARE * (opt.zoom ?? 1)) / fh;
  // …and always reaches the bottom edge with the face where it belongs: a photo never stops above the bottom (a flat
  // band looks cut). Above the head a plain background may be extended (studio portraits).
  const faceAt = GRID.top + (opt.faceY ?? FACE_Y) * GRID.h;
  scale = Math.max(scale, CW / W, (CH - faceAt) / ((1 - fcy) * H));
  if (scale > MAX_UPSCALE) throw new Error(`Photo ${i + 1}: too small (needs ${scale.toFixed(2)}× upscaling, max ${MAX_UPSCALE}). Use a bigger photo or lower zoom.`);
  const sw = Math.round(W * scale), sh = Math.round(H * scale);
  // Where the photo goes on the 1080x1920 canvas: face centre at x 540, y GRID.top + FACE_Y × grid height.
  let left = Math.round(CW / 2 - fcx * sw), top = Math.round(faceAt - fcy * sh);
  left = Math.min(0, Math.max(CW - sw, left)); // never leaves a gap left or right
  if (sh >= CH) top = Math.min(0, Math.max(CH - sh, top));
  const resized = await src.clone().resize(sw, sh, { kernel: "lanczos3" }).toBuffer();
  const bg = opt.bg ? opt.bg : await edgeColour(sharp(file).rotate(), W, H, "top");
  // The canvas: the photo's own edge colour; then the photo, cut to what's on the canvas.
  const cut = { left: Math.max(0, -left), top: Math.max(0, -top) };
  const width = Math.min(sw - cut.left, CW - Math.max(0, left)), height = Math.min(sh - cut.top, CH - Math.max(0, top));
  const piece = await sharp(resized).extract({ left: cut.left, top: cut.top, width, height }).toBuffer();
  let canvas = sharp({ create: { width: CW, height: CH, channels: 3, background: bg } }).composite([{ input: piece, left: Math.max(0, left), top: Math.max(0, top) }]);
  // A photo that starts below the top (a studio head-and-shoulders): fade its upper edge into the extended background.
  const gapAbove = Math.max(0, top);
  const parts: OverlayOptions[] = [];
  if (gapAbove > 0) {
    const c = typeof bg === "string" ? bg : `rgb(${bg.r},${bg.g},${bg.b})`;
    parts.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${CW}" height="${CH}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs><rect y="${gapAbove - 1}" width="100%" height="120" fill="url(#g)"/></svg>`), left: 0, top: 0 });
  }
  canvas = sharp(await canvas.png().toBuffer());
  if (parts.length) canvas = sharp(await canvas.composite(parts).png().toBuffer());
  // One grade for every cover: a touch of contrast and clarity, colours kept natural.
  const graded = await canvas.linear(1.06, -6).modulate({ saturation: 1.04 }).sharpen({ sigma: scale > 1.2 ? 1.1 : 0.7 }).png().toBuffer();
  const out = path.join(dir, `cover-${i + 1}.jpg`);
  await sharp(graded).composite([{ input: overlay(spec.line), left: 0, top: 0 }]).jpeg({ quality: 92, mozjpeg: true }).toFile(out);
  // Score: a big, sharp face with little upscaling wins.
  const faceH = fh * scale;
  const score = Math.min(1, 1.3 / scale) * (f ? 1 : 0.7) * (gapAbove > 0 ? 0.95 : 1);
  return { file: out, opt, scale, faceH, score, faces: f?.n ?? 0 };
}

/** One picture to look at: every option full size side by side, with the 3:4 grid area marked. */
async function contact(dir: string, made: Made[], best: number) {
  const tw = 360, th = 640, pad = 16;
  const tiles = await Promise.all(made.map(async (m, i) => {
    const img = await sharp(m.file).resize(tw, th).toBuffer();
    const g = { top: Math.round((GRID.top / CH) * th), h: Math.round((GRID.h / CH) * th) };
    const mark = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${tw}" height="${th}"><rect x="1" y="${g.top}" width="${tw - 2}" height="${g.h}" fill="none" stroke="${i === best ? "#22c55e" : "#f59e0b"}" stroke-width="3" stroke-dasharray="8 6"/><rect width="${tw}" height="34" fill="rgba(0,0,0,.6)"/><text x="10" y="23" font-family="Helvetica" font-size="16" fill="#fff">${i + 1}${i === best ? " (best)" : ""}${m.faces > 1 && m.opt.fx == null ? " · CHECK FACE" : ""} · ${m.scale.toFixed(2)}x · ${m.opt.credit.replace(/[<&]/g, "")}</text></svg>`);
    return sharp(img).composite([{ input: mark, left: 0, top: 0 }]).png().toBuffer();
  }));
  const W = made.length * (tw + pad) + pad;
  await sharp({ create: { width: W, height: th + 2 * pad, channels: 3, background: "#111" } })
    .composite(tiles.map((t, i) => ({ input: t, left: pad + i * (tw + pad), top: pad }))).jpeg({ quality: 88 }).toFile(path.join(dir, "check.jpg"));
}

async function main() {
  const [specPath, flag] = process.argv.slice(2);
  if (!specPath) throw new Error("usage: cover.ts <dir>/cover.json [--publish]");
  const dir = path.dirname(path.resolve(specPath));
  const spec = JSON.parse(await readFile(specPath, "utf8")) as Spec;
  if (!spec.draftId || !spec.person || !spec.options?.length) throw new Error("cover.json needs draftId, person and options.");
  if (spec.options.length > 3) throw new Error("2-3 photo options, not more.");
  if (spec.line && spec.line.trim().split(/\s+/).length > 3) throw new Error("The line is 2-3 words at most (better none).");
  for (const [i, o] of spec.options.entries()) if (!o.credit || !(o.page || /^https?:/.test(o.src))) throw new Error(`Option ${i + 1}: needs credit and the page it's from.`);
  const made: Made[] = [];
  for (const [i, o] of spec.options.entries()) made.push(await make(dir, spec, o, i));
  // The best one: the run's pick by eye (`best`), else the least upscaled of the sharp ones (score), first on ties.
  const best = spec.best ?? made.reduce((b, m, i) => (m.score > made[b].score + 0.01 ? i : b), 0);
  await contact(dir, made, best);
  // Trap (6 Dec 2026): in a crowd photo the biggest face can be a blurred bystander in front. Several faces and no
  // fx/fy → flagged: look at check.jpg and give fx/fy (or pick another photo) before publishing.
  const summary = made.map((m, i) => ({ n: i + 1, file: m.file, upscale: +m.scale.toFixed(2), facePx: Math.round(m.faceH), score: +m.score.toFixed(2), best: i === best,
    ...(m.faces > 1 && m.opt.fx == null ? { warning: `${m.faces} faces in the photo: check it's the right person (else set fx/fy)` } : {}) }));
  if (flag !== "--publish") { console.log(JSON.stringify({ ok: true, check: path.join(dir, "check.jpg"), options: summary }, null, 1)); return; }

  const { put } = await import("@vercel/blob");
  const { mutateNews } = await import("../../src/lib/server/store");
  const { randomUUID } = await import("node:crypto");
  const options: CoverOption[] = [];
  for (const [i, m] of made.entries()) {
    const r = await put(`news/${spec.draftId}/cover-${i + 1}.jpg`, await readFile(m.file), { access: "public", contentType: "image/jpeg", addRandomSuffix: true });
    const o = m.opt;
    options.push({ id: randomUUID().slice(0, 8), url: r.url, w: CW, h: CH,
      photo: { what: `Cover photo: ${spec.person}${o.what ? `, ${o.what}` : ""}`, url: /^https?:/.test(o.src) ? o.src : o.page!, page: o.page, credit: o.credit, license: o.license } });
  }
  const chosen = options[best];
  const d = await mutateNews(spec.draftId, (d) => {
    if (d.kind !== "reel") throw new Error("Not a reel.");
    d.cover = { url: chosen.url, w: CW, h: CH, chosen: chosen.id, person: spec.person, options, madeAt: Date.now() };
    // The photo's source, kept with the draft's other sources (Mohamed: "Save the photo source on the draft").
    d.photos = [...(d.photos ?? []).filter((p) => !p.what.startsWith("Cover photo:")), chosen.photo];
    d.history.push({ at: Date.now(), what: `Cover made: ${spec.person} (${options.length} photo options)` });
  });
  await writeFile(path.join(dir, "cover.out.json"), JSON.stringify({ draftId: d.id, cover: d.cover }, null, 1));
  console.log(JSON.stringify({ ok: true, draftId: d.id, chosen: chosen.url, options: summary }, null, 1));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
