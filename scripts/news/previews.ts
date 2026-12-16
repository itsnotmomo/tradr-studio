// Makes the small copies the phone plays (src/lib/previews.ts). Runs on the Mac every 5 minutes (me.tradr.media-previews).
//   npx tsx --env-file=.env.local --conditions=react-server scripts/news/previews.ts [--dry] [--limit N]
// Reads drafts and items, never writes to them; the originals are never changed or deleted.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { put } from "@vercel/blob";
import { getKv, listItems, listNews, mutateKv } from "@/lib/server/store";
import { redis } from "@/lib/server/redis";
import { PREVIEWS_KV, type Previews } from "@/lib/previews";

const DRY = process.argv.includes("--dry");
const at = process.argv.indexOf("--limit");
const LIMIT = at > 0 ? Number(process.argv[at + 1]) : 1000;
const STATE = path.join(os.homedir(), "Library/Application Support/TradrMediaPreviews.json");
const BLOB = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\//;
const log = (s: string) => console.log(`${new Date().toLocaleString("sv-SE")} ${s}`);
const mb = (n: number) => `${(n / 1e6).toFixed(1)} MB`;

async function main() {
  // A cheap look first (the revision lists only): nothing changed and nothing left over = stop here.
  const revs = await Promise.all([redis().hgetall("news:rev"), redis().hgetall("items:rev")]);
  const sig = createHash("sha256").update(JSON.stringify(revs)).digest("hex");
  const last = await readFile(STATE, "utf8").then((x) => JSON.parse(x) as { sig: string }, () => null);
  if (last?.sig === sig && !DRY) return;

  const [drafts, items, cur] = await Promise.all([listNews(), listItems(), getKv<Previews>(PREVIEWS_KV, () => ({ map: {} }))]);
  const urls = new Set<string>();
  for (const d of [...drafts].sort((a, b) => b.createdAt - a.createdAt)) if (!d.trashedAt && d.status !== "rejected") for (const s of d.slides) if (s.kind === "video") urls.add(s.url);
  for (const i of items) if (!i.trashedAt) for (const m of i.media) if (m.kind === "video") urls.add(m.url);
  const todo = [...urls].filter((u) => BLOB.test(u) && !cur.map[u]);
  if (todo.length || DRY) log(`${urls.size} videos, ${todo.length} without a small copy`);
  if (DRY) return;

  let failed = 0;
  for (const url of todo.slice(0, LIMIT)) {
    const dir = await mkdtemp(path.join(os.tmpdir(), "tradr-preview-"));
    try {
      const src = path.join(dir, "in.mp4"), out = path.join(dir, "out.mp4");
      const r = await fetch(url);
      if (!r.ok) throw new Error(`download ${r.status}`);
      await writeFile(src, Buffer.from(await r.arrayBuffer()));
      // 720 wide at most, about 1.5 Mbit/s at most, start-of-file index so it plays while it loads.
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", src, "-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale='min(720,iw)':-2",
        "-c:v", "libx264", "-preset", "medium", "-crf", "25", "-maxrate", "1500k", "-bufsize", "3000k", "-pix_fmt", "yuv420p", "-g", "60",
        "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out], { stdio: ["ignore", "ignore", "pipe"] });
      const a = (await stat(src)).size, b = (await stat(out)).size;
      const len = (f: string) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf8" }));
      if (Math.abs(len(src) - len(out)) > 0.5) throw new Error("the small copy has another length");
      // Hardly smaller: the original plays on the phone too (kept in the list so it isn't tried again).
      const small = b < a * 0.8
        ? (await put(`previews/${createHash("sha256").update(url).digest("hex").slice(0, 20)}.mp4`, await readFile(out), { access: "public", contentType: "video/mp4", addRandomSuffix: true })).url
        : url;
      await mutateKv<Previews>(PREVIEWS_KV, () => ({ map: {} }), (d) => { d.map[url] = small; });
      log(`${mb(a)} -> ${small === url ? "kept as it is" : mb(b)}  ${url.split("/").slice(-2).join("/").slice(0, 60)}`);
    } catch (e) { failed++; log(`failed: ${(e as Error).message.slice(0, 200)}  ${url}`); }
    finally { await rm(dir, { recursive: true, force: true }); }
  }
  if (!failed && todo.length <= LIMIT) await writeFile(STATE, JSON.stringify({ sig, at: Date.now() }));
}
main().catch((e) => { log(`stopped: ${(e as Error).message}`); process.exitCode = 1; });
