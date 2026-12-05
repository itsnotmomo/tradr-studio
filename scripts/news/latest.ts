// #432 (Mohamed, 5 Dec 2026): "go over the latest TradeSpad, TradeZella and zcfxtrading, and make posts exactly like theirs
// from the last 24 hours". Each content run reads ONLY those 3 accounts' newest posts, a handful of pages, slowly, in the
// separate signed-out Chrome profile (.news/research/.profile432-anon; never @tradr__app, never the poster's profile),
// and stops at the first warning (#382). Everything read is saved (Inspiration item with every slide + .news/research/
// latest/seen.json), so nothing is ever read twice. Reels are noted, never opened (we only remake posts).
//   npx tsx --env-file=.env.local --conditions=react-server scripts/news/latest.ts read [maxPosts=3]
//      → JSON {reads, warning, fresh: [posts of the last 24 h, most liked first, not used yet], …}
//   npx tsx --env-file=.env.local --conditions=react-server scripts/news/latest.ts fresh   (no reading: what is saved)
//   npx tsx --env-file=.env.local --conditions=react-server scripts/news/latest.ts status
import { readFile, writeFile, mkdir, appendFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { put } from "@vercel/blob";
import { createInspo, listInspo, listNews, listPosts } from "@/lib/server/store";
import { ocr } from "./repeat";
import { DONT_MAKE, technicalKind } from "./technical";

const ACCOUNTS = ["tradespad", "tradezella", "zcfxtrading"];
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const MAIN = path.join(os.homedir(), "Code", "tradrig");
const NEWS = existsSync(path.join(ROOT, ".news", "research", ".profile432-anon")) ? path.join(ROOT, ".news") : path.join(MAIN, ".news");
const PROFILE = path.join(NEWS, "research", ".profile432-anon");
const DIR = path.join(NEWS, "research", "latest");
const SEEN = path.join(DIR, "seen.json");
const LOG = path.join(DIR, "reads.log");
const SKIP = path.join(NEWS, "dark-skip.json");
/** Pages opened per day across all runs (#382: Instagram refused reads after ~520 in one day; we stay far below). */
const DAY_CAP = 40;
const DAY = 24 * 3600 * 1000;
/** #432 (5 Dec): what the run does when no fresh (24 h) post passes (technical, "Don't make", repeat, facts…).
 *  Mohamed's answer (5 Dec): "definitely fall back" → "saved": remake the most liked unused saved post, so every run
 *  gives 2 tradr__app drafts. "original-only" = no remake (the Original only). */
const NOTHING_FRESH = "saved" as "original-only" | "saved";
const IF_NOTHING_FRESH = NOTHING_FRESH === "saved"
  ? "remake the most liked unused saved post from `desk.ts darkrefs` instead (`pool`: take the most liked one that passes, whatever account; never a technical one: darkrefs leaves them out; never one his \"Don't make\" list describes; never a repeat: repeatcheck + ideaCheck as always), and the summary says \"tradr__app remake: older saved post (no fresh one passed in 24 h)\""
  : "make NO remake: the Original only, and the summary says \"tradr__app: original only (no fresh non-technical post in 24 h)\"";

type Seen = { handle: string; kind: "post" | "reel"; day: string | null; firstSeen: string; read?: string; inspoId?: string; result?: string };
type State = { codes: Record<string, Seen>; profiles: { handle: string; at: string; posts: number }[] };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jitter = (a: number, b: number) => sleep(a + Math.random() * (b - a));
async function log(s: string) { await mkdir(DIR, { recursive: true }); await appendFile(LOG, `${new Date().toISOString()} ${s}\n`); }
async function loadState(): Promise<State> { try { return JSON.parse(await readFile(SEEN, "utf8")); } catch { return { codes: {}, profiles: [] }; } }
async function saveState(s: State) { await mkdir(DIR, { recursive: true }); await writeFile(SEEN, JSON.stringify(s, null, 1)); }
async function readsToday() {
  const today = new Date().toISOString().slice(0, 10);
  try { return (await readFile(LOG, "utf8")).split("\n").filter((l) => l.startsWith(today) && / (profile|post) /.test(l)).length; } catch { return 0; }
}
/** "Photo by TradeZella on December 04, 2026." → 2026-12-04 */
function dayOf(alt: string) {
  const m = alt.match(/on ([A-Z][a-z]+ \d{1,2}, \d{4})/);
  if (!m) return null;
  const d = new Date(m[1] + " 12:00 UTC");
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}
const num = (s: string) => { const m = s.replace(/,/g, "").match(/([\d.]+)\s*([KkMm])?/); if (!m) return null; return Math.round(parseFloat(m[1]) * (m[2] ? (/k/i.test(m[2]) ? 1e3 : 1e6) : 1)); };

/** The saved posts of the last 24 h from the 3 accounts that are not used yet, most liked first. */
async function fresh() {
  const [inspo, drafts, posts] = await Promise.all([listInspo(), listNews(), listPosts()]);
  const skip: Record<string, string> = await readFile(SKIP, "utf8").then(JSON.parse).catch(() => ({}));
  const usedIds = new Set([...drafts.map((d) => d.ref?.inspoId), ...posts.map((p) => (p as { inspoId?: string | null }).inspoId)].filter(Boolean) as string[]);
  const usedCodes = new Set(drafts.map((d) => d.ref?.url?.match(/\/(?:p|reel)\/([^/?#]+)/)?.[1]).filter(Boolean) as string[]);
  const since = Date.now() - DAY;
  const list = inspo
    .filter((i) => ACCOUNTS.includes(i.username ?? "") && i.postedAt && new Date(i.postedAt).getTime() >= since && i.images?.length)
    .map((i) => ({
      inspoId: i.id, handle: i.username, shortcode: i.shortcode, url: i.url, likes: i.likes, postedAt: i.postedAt, format: i.format,
      slides: i.images.length, text: (i.description || "").slice(0, 300), images: i.images.map((m) => m.url),
      used: i.status === "skip" ? "marked No" : i.status === "done" || i.postId ? "done" : usedIds.has(i.id) || usedCodes.has(i.shortcode ?? "") ? "drafted already"
        : skip[i.shortcode ?? ""] ? `skip list: ${skip[i.shortcode ?? ""]}` : null,
    }))
    .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0));
  // Mohamed 5 Dec: never technical chart posts for tradr__app (caption + words on the slides).
  for (const x of list) if (!x.used) { const k = technicalKind(inspo.find((i) => i.id === x.inspoId)?.description, ...(await ocr(x.images))); if (k) x.used = `technical chart post: ${k}`; }
  return list;
}

async function read(maxPosts: number) {
  const state = await loadState();
  const out = { reads: 0, warning: null as string | null, profiles: [] as { handle: string; seen: number; newPosts: string[] }[], saved: [] as string[], notRead: [] as string[] };
  let budget = DAY_CAP - (await readsToday());
  if (budget < ACCOUNTS.length + 1) { out.warning = `daily cap reached (${DAY_CAP} pages a day): nothing read`; return out; }
  const known = new Set([...Object.keys(state.codes), ...(await listInspo()).map((i) => i.shortcode).filter(Boolean) as string[]]);
  const require = createRequire(path.join(ROOT, "package.json"));
  const { chromium } = require("playwright-core");
  const ctx = await chromium.launchPersistentContext(PROFILE, {
    channel: "chrome", headless: false, timezoneId: "Europe/Rome", locale: "en-GB", viewport: { width: 1280, height: 900 },
    args: ["--disable-blink-features=AutomationControlled"],
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  // Any sign Instagram wants us to stop: log it, keep a picture, close, read nothing more today.
  const check = async (tag: string) => {
    const u = page.url(); const title = (await page.title().catch(() => "")).toLowerCase();
    const t = (await page.evaluate(() => [...document.querySelectorAll('[role="dialog"],[role="alertdialog"]')].map((d) => (d as HTMLElement).innerText).join(" \n ")).catch(() => "")).toLowerCase();
    if (/\/challenge\/|\/accounts\/suspended|\/checkpoint|\/accounts\/login/.test(u) || /suspicious|unusual activity|try again later|we restrict certain activity|confirm it'?s you|automated behaviou?r|help us confirm|rate limit|please wait a few minutes/.test(t + " " + title)) {
      out.warning = `${tag}: ${u} ${title} ${t.slice(0, 200).replace(/\n/g, " ")}`.trim();
      await page.screenshot({ path: path.join(DIR, `warning-${Date.now()}.jpg`), type: "jpeg", quality: 50 }).catch(() => {});
      await log(`${tag} WARNING ${out.warning}`);
      return false;
    }
    return true;
  };
  try {
    // 1. The 3 profile pages (one page each, no scrolling: signed out shows the newest 12, pinned first).
    const candidates: { code: string; handle: string; day: string }[] = [];
    const recent = new Set([new Date().toISOString().slice(0, 10), new Date(Date.now() - DAY).toISOString().slice(0, 10)]);
    for (const [k, handle] of ACCOUNTS.entries()) {
      if (k) await jitter(60_000, 110_000);
      await page.goto(`https://www.instagram.com/${handle}/`, { waitUntil: "domcontentloaded" });
      out.reads++; budget--;
      await jitter(5000, 8000);
      if (!(await check(`profile ${handle}`))) return out;
      const got: { href: string; alt: string }[] = await page.evaluate(() => [...document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]')]
        .map((a) => ({ href: a.getAttribute("href") || "", alt: a.querySelector("img")?.getAttribute("alt") || "" })));
      const newPosts: string[] = [];
      for (const g of got) {
        const m = g.href.match(/\/(p|reel)\/([^/?#]+)/); if (!m) continue;
        const code = m[2], day = dayOf(g.alt);
        if (!state.codes[code]) state.codes[code] = { handle, kind: m[1] === "reel" ? "reel" : "post", day, firstSeen: new Date().toISOString() };
        if (m[1] === "p" && !known.has(code) && day && recent.has(day) && !candidates.some((c) => c.code === code)) { candidates.push({ code, handle, day }); newPosts.push(code); }
      }
      state.profiles.push({ handle, at: new Date().toISOString(), posts: got.length });
      out.profiles.push({ handle, seen: got.length, newPosts });
      await log(`profile ${handle} ok ${got.length} seen, new in 24 h: ${newPosts.join(" ") || "none"}`);
      await saveState(state);
    }
    // 2. Every slide of the newest posts (embed page, like a person clicking Next), at most maxPosts per run.
    // Newest first within each account, then one account at a time (TradeSpad, TradeZella, zcfxtrading, TradeSpad…),
    // so each account gets read; the ones left over are read next run.
    candidates.sort((a, b) => b.day.localeCompare(a.day));
    const queue: typeof candidates = [];
    for (let r = 0; queue.length < candidates.length; r++)
      for (const h of ACCOUNTS) { const c = candidates.filter((x) => x.handle === h)[r]; if (c) queue.push(c); }
    for (const c of queue) {
      if (out.saved.length >= maxPosts || budget <= 0) { out.notRead.push(`${c.handle} ${c.code}`); continue; }
      await jitter(60_000, 110_000);
      const imgs = new Map<string, Buffer>();
      const onResp = async (r: { url(): string; body(): Promise<Buffer> }) => {
        try { const u = r.url(); if (!/cdninstagram|fbcdn/.test(u) || !/\.(jpg|webp|heic)/.test(new URL(u).pathname)) return;
          const b = await r.body(); if (b.length < 30000) return; const key = new URL(u).pathname.split("/").pop()!; const p = imgs.get(key); if (!p || p.length < b.length) imgs.set(key, b); } catch { /* ignore */ }
      };
      page.on("response", onResp);
      await page.goto(`https://www.instagram.com/p/${c.code}/embed/captioned/`, { waitUntil: "domcontentloaded" });
      out.reads++; budget--;
      await jitter(4000, 6500);
      if (!(await check(`post ${c.code}`))) return out;
      const data: { urls: string[]; taken: number | null; likes: number | null; video: boolean } = await page.evaluate(() => {
        const urls = new Set<string>(); let taken: number | null = null; let likes: number | null = null; let video = false;
        for (const s of document.querySelectorAll("script")) {
          const t = s.textContent || "";
          (t.match(/"display_url":"([^"]+)"/g) || []).forEach((x) => urls.add(JSON.parse(x.slice(14))));
          const tk = t.match(/"taken_at_timestamp":(\d+)/); if (tk && !taken) taken = Number(tk[1]);
          const lk = t.match(/"edge_liked_by":\{"count":(\d+)/) || t.match(/"edge_media_preview_like":\{"count":(\d+)/); if (lk && likes == null) likes = Number(lk[1]);
          if (/"is_video":true/.test(t)) video = true;
        }
        return { urls: [...urls], taken, likes, video };
      });
      const seen: string[] = [];
      for (let i = 0; i < 20; i++) {
        const src: string[] = await page.evaluate(() => [...document.querySelectorAll("img")].filter((im) => { const r = im.getBoundingClientRect(); return r.width > 250 && r.left >= 0 && r.right <= innerWidth + 2; }).map((im) => (im as HTMLImageElement).currentSrc || (im as HTMLImageElement).src));
        for (const s of src) if (!seen.includes(s)) seen.push(s);
        const next = page.locator('[aria-label="Next"], .coreSpriteRightChevron, button[aria-label*="Next" i]').first();
        if (!(await next.isVisible().catch(() => false))) break;
        await next.click().catch(() => {}); await jitter(1800, 3200);
        if (!(await check(`post ${c.code}`))) return out;
      }
      const body: string = await page.evaluate(() => document.body.innerText);
      const caption: string = await page.evaluate(() => (document.querySelector(".Caption") as HTMLElement | null)?.innerText || "");
      const likes = data.likes ?? num(body.match(/([\d.,]+\s*[KkMm]?)\s+likes?/)?.[1] ?? "");
      const urls = data.urls.length > 1 ? data.urls : seen;
      page.off("response", onResp);
      const folder = path.join(DIR, c.code); await mkdir(folder, { recursive: true });
      const images: { url: string }[] = [];
      for (const u of urls) {
        const res = await page.request.get(u); if (!res.ok()) continue;
        const buf = await res.body(); const n = images.length + 1;
        await writeFile(path.join(folder, `slide-${n}.jpg`), buf);
        images.push({ url: (await put(`inspo/${c.code}-${n}.jpg`, buf, { access: "public", addRandomSuffix: true, contentType: "image/jpeg" })).url });
        await jitter(500, 1200);
      }
      const postedAt = data.taken ? new Date(data.taken * 1000).toISOString() : new Date(c.day + "T12:00:00Z").toISOString();
      const cap = caption.replace(new RegExp(`^${c.handle}\\s*`), "").trim();
      await writeFile(path.join(folder, "meta.json"), JSON.stringify({ code: c.code, handle: c.handle, at: new Date().toISOString(), postedAt, timeExact: !!data.taken, likes, video: data.video, slides: images.length, caption: cap }, null, 1));
      if (!images.length || data.video) {
        state.codes[c.code] = { ...state.codes[c.code], read: new Date().toISOString(), result: data.video ? "video: not a post we remake" : "no slides found" };
        await log(`post ${c.code} ${state.codes[c.code].result}`); await saveState(state); continue;
      }
      const item = await createInspo({
        url: `https://www.instagram.com/p/${c.code}/`, shortcode: c.code, username: c.handle, description: cap,
        format: images.length > 1 ? "Carousel" : "Image", likes, postedAt, images, status: "todo", tags: ["latest-24h"],
        notes: `Read ${new Date().toISOString().slice(0, 16)} by the content run (#432, newest posts of the 3 accounts; signed-out profile). Likes ${likes ?? "?"} at read time.`,
      });
      state.codes[c.code] = { ...state.codes[c.code], read: new Date().toISOString(), inspoId: item.id, result: `saved ${images.length} slides, ${likes ?? "?"} likes` };
      out.saved.push(`${c.handle} ${c.code} (${images.length} slides, ${likes ?? "?"} likes)`);
      await log(`post ${c.code} ok ${images.length} slides, ${likes ?? "?"} likes`);
      await saveState(state);
    }
  } finally {
    await saveState(state);
    await ctx.close().catch(() => {});
  }
  return out;
}

const [cmd, arg] = process.argv.slice(2);
(async () => {
  if (cmd === "read") {
    const r = await read(Math.max(1, Math.min(5, Number(arg) || 3)));
    const f = await fresh();
    console.log(JSON.stringify({ ...r, readsToday: await readsToday(), fresh: f.filter((x) => !x.used), freshUsed: f.filter((x) => x.used).map((x) => `${x.handle} ${x.shortcode}: ${x.used}`),
      rule: (r.warning ? "WARNING: stop reading Instagram for today; use what is saved (fresh). " : "") + "remake the most liked of `fresh` (technical chart posts are already left out: never one for tradr__app, Mohamed 5 Dec) that is not on `dontMake`; if it is empty or every one fails the checks: follow `ifNothingFresh`", dontMake: DONT_MAKE, ifNothingFresh: IF_NOTHING_FRESH }, null, 1));
    process.exit(r.warning ? 3 : 0);
  }
  if (cmd === "fresh") { const f = await fresh(); console.log(JSON.stringify({ ifNothingFresh: IF_NOTHING_FRESH, dontMake: DONT_MAKE, fresh: f.filter((x) => !x.used), freshUsed: f.filter((x) => x.used).map((x) => `${x.handle} ${x.shortcode}: ${x.used}`) }, null, 1)); process.exit(0); }
  if (cmd === "status") { const s = await loadState(); console.log(JSON.stringify({ readsToday: await readsToday(), cap: DAY_CAP, codes: Object.keys(s.codes).length, lastProfiles: s.profiles.slice(-3) }, null, 1)); process.exit(0); }
  console.log("latest.ts read [maxPosts] | fresh | status"); process.exit(2);
})().catch((e) => { console.error(e instanceof Error ? e.stack : e); process.exit(1); });
