// One-off import for Tradr Media v3 (#432, 4 Dec 2026): fills the galleries with what we really have, as new
// "items" (stories, highlights, past Monday Briefs). It never changes an existing record: each item has a fixed id
// and is skipped if it is already there. Files go to Vercel Blob under media/432/.
//
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/import-432.ts [--dry]
//
// Sources (local, not in the repo): the #400 "What's New" stories, the #409 "What's Tradr" stories and highlight
// covers, and the Monday Briefs listed by Resend's broadcasts API (read only: GET /broadcasts and /broadcasts/<id>).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { put } from "@vercel/blob";
import sharp from "sharp";
import { createItem, getItem } from "../../src/lib/server/store";
import type { ItemMedia, MediaItem } from "../../src/lib/items";

const DRY = process.argv.includes("--dry");
const HOME = os.homedir();
const TRADRIG = path.join(HOME, "Code/tradrig");
const S400 = path.join(TRADRIG, ".news/stories-400");
const APPSTORE = path.join(HOME, "Code/tradr-appstore/build/out");
const S409 = path.join(HOME, "Documents/Tradr/Marketing work/tradr-409-sara");
const RESEND_ENV = path.join(HOME, "Code/Tradr/tradr/supabase/.env.staging");
const tmp = mkdtempSync(path.join(os.tmpdir(), "import-432-"));
const ROME = (iso: string) => new Date(iso).getTime();

async function upload(file: string, name: string): Promise<string> {
  if (DRY) return `dry://${name}`;
  const r = await put(`media/432/${name}`, readFileSync(file), { access: "public", addRandomSuffix: true });
  return r.url;
}

async function image(file: string, name: string): Promise<ItemMedia> {
  const m = await sharp(file).metadata();
  return { url: await upload(file, name), kind: "image", w: m.width ?? 1080, h: m.height ?? 1920 };
}

async function video(file: string, name: string): Promise<ItemMedia> {
  const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]).toString().trim().split(",").map(Number);
  const still = path.join(tmp, `${path.basename(file)}.jpg`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "0.5", "-i", file, "-frames:v", "1", "-q:v", "3", still]);
  return { url: await upload(file, name), kind: "video", w, h, poster: await upload(still, name.replace(/\.mp4$/, "-poster.jpg")) };
}

async function add(item: Omit<MediaItem, "rev" | "createdAt" | "updatedAt" | "history"> & { history?: MediaItem["history"] }) {
  if (await getItem(item.id)) { console.log("skip (already there):", item.id); return; }
  if (DRY) { console.log("would add:", item.id, item.media.length, "media"); return; }
  await createItem({ ...item, history: item.history ?? [{ at: Date.now(), what: `Imported (#432): ${item.source}` }] });
  console.log("added:", item.id);
}

async function stories() {
  // #409 "What's Tradr": the opening slide, the 7 feature stories (v2) and the Join slide with the arrow (v3).
  const whatsTradr: ItemMedia[] = [await image(path.join(S409, "tradr-story-00-intro-final.jpg"), "whats-tradr-00.jpg")];
  for (const f of ["01-post", "02-build", "03-paid", "04-follow", "05-connect", "06-climb", "07-ahead"]) {
    whatsTradr.push(await image(path.join(APPSTORE, "stories-1080x1920-v2", `tradr-story-${f}.png`), `whats-tradr-${f}.png`));
  }
  whatsTradr.push(await image(path.join(APPSTORE, "stories-1080x1920-v3", "tradr-story-08-join-arrow.png"), "whats-tradr-08-join.png"));
  // #400 "What's New" (1.3.1): the update poster, three screen videos, and closing slide B.
  const whatsNew: ItemMedia[] = [
    await image(path.join(S400, "v4/out/1-update.png"), "whats-new-1-update.png"),
    await video(path.join(S400, "v4/out/2-news-calendar.mp4"), "whats-new-2-news-calendar.mp4"),
    await video(path.join(S400, "v4/out/3-explore.mp4"), "whats-new-3-explore.mp4"),
    await video(path.join(S400, "v4/out/4-watchlist.mp4"), "whats-new-4-watchlist.mp4"),
    await image(path.join(S400, "cover/closing2-b.png"), "whats-new-5-closing.png"),
  ];
  const base = { page: "tradr_app" as const, text: "", state: "posted" as const, scheduledAt: null, cover: null, htmlUrl: null };
  await add({ ...base, id: "432-tradr-app-story-whats-tradr", type: "stories", title: "What's Tradr", media: whatsTradr, postedAt: ROME("2026-12-03T19:00:00+01:00"), source: "#409 stories, posted by Mohamed on 3 Dec" });
  await add({ ...base, id: "432-tradr-app-story-whats-new-131", type: "stories", title: "What's New · 1.3.1", media: whatsNew, postedAt: ROME("2026-12-02T21:00:00+01:00"), source: "#400 stories (v4 + closing slide B), posted by Mohamed on 2 Dec" });

  const hl = path.join(S409, "hl");
  await add({ ...base, id: "432-tradr-app-hl-whats-tradr", type: "highlights", title: "What's Tradr", media: whatsTradr, cover: await image(path.join(hl, "hl-white-t.jpg"), "hl-whats-tradr.jpg"), postedAt: null, source: "#409 highlight, live on @tradr__app" });
  await add({ ...base, id: "432-tradr-app-hl-whats-new", type: "highlights", title: "What's New", media: whatsNew, cover: await image(path.join(hl, "hl-white-updates.jpg"), "hl-whats-new.jpg"), postedAt: null, source: "#400 highlight, live on @tradr__app" });
  await add({ ...base, id: "432-tradr-app-hl-tradrs", type: "highlights", title: "Tradrs", media: [], cover: await image(path.join(hl, "hl-white-trades-c.jpg"), "hl-tradrs.jpg"), postedAt: null, source: "Highlight live on @tradr__app (trades people took on the app). Its stories aren't in Tradr Media yet." });
}

async function resend(p: string) {
  const key = readFileSync(RESEND_ENV, "utf8").split("\n").find((l) => l.startsWith("RESEND_FULL_ACCESS_KEY="))!.split("=", 2)[1].trim().replace(/^"|"$/g, "");
  const r = await fetch(`https://api.resend.com${p}`, { headers: { Authorization: `Bearer ${key}`, "User-Agent": "tradr-media-import/1.0" } });
  if (!r.ok) throw new Error(`Resend ${p}: ${r.status}`);
  return r.json();
}

async function briefs() {
  // The weekly market recaps that went out on Mondays (they were named differently before "Monday Brief").
  const list = (await resend("/broadcasts")).data as { id: string; name: string; status: string; sent_at: string | null }[];
  const want = list.filter((b) => b.status === "sent" && /^(Monday Brief|Weekly brief|this past week on the markets)/i.test(b.name));
  for (const b of want) {
    const id = `432-newsletter-monday-${b.id.slice(0, 8)}`;
    if (await getItem(id)) { console.log("skip (already there):", id); continue; }
    await new Promise((r) => setTimeout(r, 700)); // Resend allows 2 requests a second
    const full = await resend(`/broadcasts/${b.id}`) as { subject?: string; preview_text?: string; html?: string; name: string };
    const file = path.join(tmp, `${b.id}.html`);
    writeFileSync(file, full.html ?? "");
    const htmlUrl = full.html ? await upload(file, `monday-${b.sent_at!.slice(0, 10)}.html`) : null;
    await add({
      id, page: "newsletter", type: "monday", title: b.name, text: full.subject ?? b.name, preview: full.preview_text ?? "", media: [], cover: null, htmlUrl,
      state: "posted", scheduledAt: null, postedAt: new Date(b.sent_at!.replace(" ", "T").replace(/\+00$/, "Z")).getTime(),
      source: "Resend broadcast, sent (imported read-only on 4 Dec)",
    });
  }
}

(async () => {
  await stories();
  await briefs();
  console.log(DRY ? "dry run: nothing written" : "done");
})().catch((e) => { console.error(e); process.exit(1); });
