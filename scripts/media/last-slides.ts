// Last slides library (#626): tradr__app → Last slides in Tradr Media. Sara reads what Mohamed said here and adds new
// ones, which wait for him in "To judge". Only the library changes here, never a post.
//
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/last-slides.ts            the library and his notes
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/last-slides.ts json       the same as JSON
//   … last-slides.ts add <1080x1350.jpg> "Name" ["idea it was made for"]   new one in To judge (no idea = fits any post)
//   … last-slides.ts copy <id> <picture url>                               another upload of the same picture
import { existsSync, readFileSync } from "node:fs";
import { put } from "@vercel/blob";
import sharp from "sharp";
import { LAST_SLIDES_KV, emptyLastSlides, usedBy, type LastSlides } from "../../src/lib/lastslides";
import { getKv, listNews, mutateKv, uid } from "../../src/lib/server/store";

(async () => {
  const [cmd, a, b, c] = process.argv.slice(2);
  if (cmd === "add") {
    if (!a || !b || !existsSync(a)) throw new Error('usage: last-slides.ts add <1080x1350.jpg> "Name" ["idea it was made for"]');
    const file = readFileSync(a), m = await sharp(file).metadata();
    if (m.format !== "jpeg" || m.width !== 1080 || m.height !== 1350) throw new Error(`Needs a 1080x1350 JPEG, got ${m.format} ${m.width}x${m.height}`);
    const id = uid();
    const { url } = await put(`last-slides/${id}.jpg`, file, { access: "public", contentType: "image/jpeg", addRandomSuffix: true });
    await mutateKv<LastSlides>(LAST_SLIDES_KV, emptyLastSlides, (l) => {
      l.slides.push({ id, name: b, url, w: 1080, h: 1350, group: "judge", fit: c ? "one" : "any", madeFor: c || null, aliases: [], addedAt: Date.now() });
    });
    console.log(`Added to To judge: ${id} ${b}`);
    return;
  }
  if (cmd === "copy") {
    if (!a || !b?.startsWith("https://")) throw new Error("usage: last-slides.ts copy <id> <picture url>");
    await mutateKv<LastSlides>(LAST_SLIDES_KV, emptyLastSlides, (l) => {
      const s = l.slides.find((x) => x.id === a);
      if (!s) throw new Error(`No last slide ${a}`);
      if (l.old.includes(b) || l.slides.some((x) => x.url === b || x.aliases.includes(b))) throw new Error("That picture is already in the library.");
      s.aliases.push(b);
    });
    console.log(`Copy added to ${a}`);
    return;
  }
  if (cmd && cmd !== "json") throw new Error(`Unknown command: ${cmd}`);
  const [l, drafts] = await Promise.all([getKv<LastSlides>(LAST_SLIDES_KV, emptyLastSlides), listNews()]);
  if (cmd === "json") { console.log(JSON.stringify(l, null, 1)); return; }
  for (const g of ["liked", "judge", "out"] as const) {
    const list = l.slides.filter((s) => s.group === g);
    console.log(`\n${{ liked: "Liked", judge: "To judge", out: "Out" }[g]} ${list.length}`);
    for (const s of list) console.log(`  ${s.id} · ${s.name} · ${s.fit === "any" ? "fits any post" : `made for ${s.madeFor ?? "one post"}`} · on ${usedBy(s, drafts).length}${s.note ? ` · his note: "${s.note}"` : ""}`);
  }
  console.log(`\n${l.old.length} pictures of the old ending known`);
})().then(() => process.exit(0), (e) => { console.error(e.message ?? e); process.exit(1); });
