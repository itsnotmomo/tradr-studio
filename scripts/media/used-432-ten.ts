// #432 (Mohamed, 5 Dec 2026): 3 of the 6 TradeSpad remakes were posts he had already made. Their originals are marked used
// (Inspiration: done + tag posted-tradr__app + note with his post's link); the drafts stay in the Trash (he moved them there)
// with a line in their history saying why. Dry run by default; `apply` writes.
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/used-432-ten.ts [apply]
import { listInspo, listNews, mutateInspo, mutateNews } from "../../src/lib/server/store";

const USED = [
  { code: "DbJP8blDS-M", draft: "031fb768", his: "https://www.instagram.com/p/DeVwAl5ElYy/", why: "same post as his 11 Oct 'EMPLOYEE / BUSINESS OWNER / PROP FIRM TRADER' (P&L rows per role, prop firm trader losses then the big win)" },
  { code: "DaF2mzQt4sC", draft: "7b592894", his: "https://www.instagram.com/p/DeVwAl5ElYy/", why: "same idea as his 11 Oct 'EMPLOYEE / BUSINESS OWNER / PROP FIRM TRADER' (the trading path vs other careers' paths over time)" },
  { code: "Da5uNeDke0V", draft: "e3c01226", his: "https://www.instagram.com/p/DfUg7GKDIyQ/", why: "same post as his 4 Nov 'Top 10 best Tradingview chart colours' (same series and format, several of the same colour pairs)" },
];

async function main() {
  const apply = process.argv[2] === "apply";
  const inspo = await listInspo();
  const news = await listNews();
  for (const u of USED) {
    const i = inspo.find((x) => x.shortcode === u.code);
    if (!i) { console.log(`${u.code}: not in Inspiration`); continue; }
    const note = `Used: ${u.why}. His post: ${u.his} (#432, 5 Dec).`;
    console.log(`${apply ? "mark" : "would mark"} ${u.code} (@${i.username}) done: ${note}`);
    if (apply) await mutateInspo(i.id, (x) => {
      x.status = "done";
      if (!x.tags.includes("posted-tradr__app")) x.tags.push("posted-tradr__app");
      if (!x.notes.includes(u.his)) x.notes = [x.notes, note].filter(Boolean).join("\n");
    });
    const d = news.find((x) => x.id.startsWith(u.draft));
    if (!d) { console.log(`  draft ${u.draft}: not found`); continue; }
    console.log(`  draft ${d.id.slice(0, 8)} "${d.title}" trashed=${!!d.trashedAt}`);
    if (apply) await mutateNews(d.id, (x) => {
      if (!x.trashedAt) x.trashedAt = Date.now();
      x.plan = null; x.placed = null;
      if (!x.history.some((h) => h.what.includes(u.his))) x.history.push({ at: Date.now(), what: `Repeat (#432, 5 Dec): ${u.why}. His post: ${u.his}. Stays in the Trash.` });
    });
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
