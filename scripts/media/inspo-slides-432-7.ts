// #432.7 step 3 (Mohamed's OK, 4 Dec 2026): every slide read from Instagram (.news/research/slides432/<code>/) is saved
// on its Inspiration item (Blob inspo/<code>-<n>.jpg), so a carousel is never read twice and "needs full slides" clears.
// The first image already saved stays first only if the read has none. Dry run by default; `apply` writes.
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/inspo-slides-432-7.ts [apply]
import { readdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { put } from "@vercel/blob";
import { listInspo, mutateInspo } from "../../src/lib/server/store";

const DIR = process.env.SLIDES432_DIR || path.join(os.homedir(), "Code", "tradrig", ".news", "research", "slides432");

async function main() {
  const apply = process.argv[2] === "apply";
  const inspo = await listInspo();
  for (const code of (await readdir(DIR, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name)) {
    const meta = JSON.parse(await readFile(path.join(DIR, code, "meta.json"), "utf8").catch(() => "null"));
    if (!meta?.slides) { console.log(`${code}: no slides read, left alone`); continue; }
    const item = inspo.find((i) => i.shortcode === code);
    if (!item) { console.log(`${code}: not in Inspiration`); continue; }
    if ((item.images?.length ?? 0) >= meta.slides) { console.log(`${code}: already has ${item.images.length} images`); continue; }
    console.log(`${apply ? "save" : "would save"} ${code} (@${item.username}): ${meta.slides} slides`);
    if (!apply) continue;
    const images: { url: string }[] = [];
    for (let n = 1; n <= meta.slides; n++) {
      const body = await readFile(path.join(DIR, code, `slide-${n}.jpg`));
      const b = await put(`inspo/${code}-${n}.jpg`, body, { access: "public", addRandomSuffix: true, contentType: "image/jpeg" });
      images.push({ url: b.url });
    }
    await mutateInspo(item.id, (x) => {
      x.images = images;
      x.notes = [x.notes, `Full slides (${meta.slides}) read ${meta.at.slice(0, 10)} for #432.7 (signed-out profile).`].filter(Boolean).join("\n");
    });
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
