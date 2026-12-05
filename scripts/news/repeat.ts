// #432 repeat check (Mohamed, 5 Dec 2026: "some of them we had already posted"). Before a tradr__app remake is made,
// its CONTENT is compared with every slide of every post on @tradr__app (Posted), every tradr__app Draft and the Trash:
// the words on each slide (macOS Vision OCR, .news/bin/ocr built from scripts/news/ocr.swift) and the picture (a small
// grey-scale hash, so a restyled copy of the same picture is caught too). The old check only compared the original's
// Instagram link, so the same post reworded, restyled, from another account, or as one slide of a bigger carousel got
// through. Ideas can't be matched by words alone (same idea, other words): every posted post's idea is listed next to the
// result and the maker writes ref.ideaCheck (the closest posted idea and why this one is different); `carousel` refuses
// without it. Grid record: .news/research/tradr__app-grid/content.json (words + idea of his 51 posts, never re-read).
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { listInspo, listNews } from "@/lib/server/store";

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const NEWS_DIR = existsSync(path.join(ROOT, ".news")) ? path.join(ROOT, ".news") : path.join(os.homedir(), "Code", "tradrig", ".news");
const GRID = path.join(NEWS_DIR, "research", "tradr__app-grid");
const CACHE = path.join(NEWS_DIR, "research", "repeat-cache");
const OCR_BIN = path.join(NEWS_DIR, "bin", "ocr");

/** Their / our own ad slides are left out: they say nothing about the post's content. */
const AD = /first social|trading goes beyond|trading can get lonely|join (tradr|the first)|you can.t improve what you don.t measure|follow tradespad|built for traders who take|start journaling your trades|link in bio|download the app/i;
const STOP = new Set(("a an the and or but if of to in on at for with by from as is are was were be been it its this that these those you your yours " +
  "we our i me my he she they them their his her not no do does did can can't cant will would should could just so than then there here what " +
  "when who how why all any every more most very too also only one per into out up down over about trade trades trading trader traders tradr " +
  "don't dont it's its you're youre i'm im").split(/\s+/));

export type Hit = { kind: "posted" | "draft" | "trash"; title: string; link: string | null; id: string; score: number; shared: string[]; slide?: number; imageDist?: number };
type Entry = { kind: Hit["kind"]; id: string; title: string; link: string | null; idea?: string; slides: { text: string; hash: string | null; n: number }[] };

const words = (t: string) => t.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9$#%:.'+\- ]+/g, " ").split(/\s+/)
  .map((w) => w.replace(/^[.:'+\-]+|[.:'+\-]+$/g, "")).filter((w) => w.length > 1 && !STOP.has(w));
/** Terms = words + word pairs (pairs catch "prop firm", "red and green" → "red green"). */
export function terms(t: string) {
  const w = words(t);
  const s = new Set(w);
  for (let i = 0; i + 1 < w.length; i++) s.add(`${w[i]} ${w[i + 1]}`);
  return s;
}

/** Cache key: a URL as is; a local file with its change time, so a re-rendered slide is read again (#432, 5 Dec). */
const ck = (s: string) => (/^https?:/.test(s) ? s : `${s}@${(() => { try { return statSync(s).mtimeMs; } catch { return 0; } })()}`);
async function cacheFile(name: string) { await mkdir(CACHE, { recursive: true }); return path.join(CACHE, name); }
async function loadJson<T>(f: string, d: T): Promise<T> { try { return JSON.parse(await readFile(f, "utf8")); } catch { return d; } }

/** Local file for a URL (downloaded once into the cache). */
async function local(src: string) {
  if (!/^https?:/.test(src)) return src;
  const f = await cacheFile(createHash("sha1").update(src).digest("hex").slice(0, 20) + ".jpg");
  if (!existsSync(f)) {
    const r = await fetch(src);
    if (!r.ok) throw new Error(`download failed ${r.status}: ${src.slice(0, 80)}`);
    await writeFile(f, Buffer.from(await r.arrayBuffer()));
  }
  return f;
}

/** Words on each image (cached by file/URL). */
export async function ocr(srcs: string[]) {
  if (!existsSync(OCR_BIN)) throw new Error(`no OCR tool: swiftc -O scripts/news/ocr.swift -o ${OCR_BIN}`);
  const cf = await cacheFile("ocr.json");
  const cache = await loadJson<Record<string, string>>(cf, {});
  const todo = srcs.filter((s) => cache[ck(s)] == null);
  for (let i = 0; i < todo.length; i += 40) {
    const part = todo.slice(i, i + 40);
    const files = await Promise.all(part.map(local));
    const res = JSON.parse(execFileSync(OCR_BIN, files, { encoding: "utf8", maxBuffer: 64 << 20 })) as Record<string, string>;
    part.forEach((s, k) => { cache[ck(s)] = res[files[k]] ?? ""; });
    await writeFile(cf, JSON.stringify(cache));
  }
  return srcs.map((s) => cache[ck(s)] ?? "");
}

/** 64-bit difference hash of the grey picture; the inverted one too (a dark remake of a light post). */
export async function hashes(srcs: string[]) {
  const cf = await cacheFile("hash.json");
  const cache = await loadJson<Record<string, string>>(cf, {});
  for (const s of srcs) {
    if (cache[ck(s)]) continue;
    const px = await sharp(await local(s)).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
    let bits = "";
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? "1" : "0";
    cache[ck(s)] = bits;
  }
  await writeFile(cf, JSON.stringify(cache));
  return srcs.map((s) => cache[ck(s)]);
}
const dist = (a: string, b: string) => { let d = 0; for (let i = 0; i < 64; i++) if (a[i] !== b[i]) d++; return d; };
const inv = (a: string) => a.replace(/[01]/g, (c) => (c === "1" ? "0" : "1"));

/** Everything already on tradr__app: his posted grid (words read once, record in content.json), Drafts and the Trash. */
export async function corpus(): Promise<Entry[]> {
  const grid = await loadJson<{ posts: { code: string; link: string; date: string; idea: string; slides: { n: number; file: string; text: string }[] }[] }>(path.join(GRID, "content.json"), { posts: [] });
  const out: Entry[] = [];
  const gridCodes = new Set<string>();
  for (const p of grid.posts) {
    gridCodes.add(p.code);
    const h = await hashes(p.slides.map((s) => path.join(GRID, s.file)));
    out.push({ kind: "posted", id: p.code, title: `${p.date} ${p.idea.slice(0, 70)}`, link: p.link, idea: p.idea, slides: p.slides.map((s, i) => ({ text: s.text, hash: h[i], n: s.n })) });
  }
  const news = (await listNews()).filter((d) => d.home === "tradr_app");
  for (const d of news) {
    const code = d.tag?.startsWith("grid432:") ? d.tag.slice(8) : null;
    if (code && gridCodes.has(code)) continue;
    const urls = d.slides.filter((s) => s.kind === "image" && s.url).map((s) => s.url!);
    const [texts, h] = [await ocr(urls), await hashes(urls)];
    const kind: Hit["kind"] = d.trashedAt ? "trash" : d.status === "posted" ? "posted" : "draft";
    out.push({ kind, id: d.id, title: d.title, link: d.sources?.[0]?.url ?? d.ref?.url ?? null, slides: urls.map((_, i) => ({ text: texts[i], hash: h[i], n: i + 1 })) });
  }
  return out;
}

/** Compare a post's slides (URLs or files) with everything on tradr__app. verdict: repeat (refused), close (look), new. */
export async function repeatCheck(srcs: string[], opts: { skipId?: string; skipLink?: string | null } = {}) {
  const texts = await ocr(srcs);
  const hs = await hashes(srcs);
  const mine = texts.map((t, i) => ({ t, h: hs[i], ad: AD.test(t) })).filter((s) => !s.ad);
  const all = await corpus();
  // Rare terms count more (idf over all posts), so "risk" alone never makes a repeat.
  const docs = all.map((e) => { const s = new Set<string>(); for (const x of e.slides) if (!AD.test(x.text)) for (const k of terms(x.text)) s.add(k); return s; });
  const df = new Map<string, number>();
  for (const s of docs) for (const k of s) df.set(k, (df.get(k) ?? 0) + 1);
  const idf = (k: string) => Math.log((all.length + 1) / ((df.get(k) ?? 0) + 1)) + 0.2;
  const C = new Set<string>(); for (const s of mine) for (const k of terms(s.t)) C.add(k);
  const total = [...C].reduce((a, k) => a + idf(k), 0) || 1;
  const hits: Hit[] = [];
  all.forEach((e, i) => {
    if (opts.skipId && e.id === opts.skipId) return;
    const shared = [...C].filter((k) => docs[i].has(k));
    const w = shared.reduce((a, k) => a + idf(k), 0);
    const score = Math.round((w / total) * 100) / 100;
    // One slide of a bigger carousel: the best single slide pair, both ways.
    let best = 0, bestSlide = 0;
    for (const s of mine) {
      const a = terms(s.t);
      if (a.size < 3) continue;
      for (const x of e.slides) {
        if (AD.test(x.text)) continue;
        const b = terms(x.text);
        const inter = [...a].filter((k) => b.has(k)).length;
        const r = inter / Math.min(a.size, b.size || 1);
        if (b.size >= 3 && r > best) { best = r; bestSlide = x.n; }
      }
    }
    let imageDist = 99;
    for (const s of mine) for (const x of e.slides) if (s.h && x.hash && !AD.test(x.text)) imageDist = Math.min(imageDist, dist(s.h, x.hash), dist(inv(s.h), x.hash));
    const sc = Math.max(score, Math.round(best * 100) / 100);
    // One shared word ("life") is never a match on its own.
    if ((sc >= 0.2 && (shared.length >= 2 || best >= 0.5)) || imageDist <= 3) hits.push({ kind: e.kind, title: e.title, link: e.link, id: e.id, score: sc, shared: shared.sort((a, b) => idf(b) - idf(a)).slice(0, 12), slide: bestSlide || undefined, imageDist: imageDist <= 3 ? imageDist : undefined });
  });
  hits.sort((a, b) => b.score - a.score);
  // Mostly black slides hash alike, so the picture only decides together with some shared words.
  const strong = hits.filter((h) => h.score >= 0.5 || ((h.imageDist ?? 99) <= 2 && h.score >= 0.2));
  const verdict = strong.length ? "repeat" : hits.some((h) => h.score >= 0.3 || (h.imageDist ?? 99) <= 3) ? "close" : "new";
  const ideas = all.filter((e) => e.idea).map((e) => `${e.title.slice(0, 10)} ${e.link} · ${e.idea}`);
  return { verdict, hits: hits.slice(0, 8), words: mine.map((s) => s.t).join(" / ").slice(0, 600), ideas };
}

/** The original's slides for an Inspiration item (id, shortcode or link). */
export async function inspoImages(key: string) {
  const code = key.match(/instagram\.com\/(?:p|reel)\/([^/?#]+)/)?.[1] ?? key;
  const i = (await listInspo()).find((x) => x.id === key || x.shortcode === code);
  if (!i) throw new Error(`not in Inspiration: ${key}`);
  return { item: i, images: (i.images ?? []).map((m) => m.url) };
}
