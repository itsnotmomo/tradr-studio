// #432.5 (4 Dec 2026): put back what was filed under the wrong page (Mohamed's list, data only). Idempotent.
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/move-432-5.ts [dry|apply]
// - Every news carousel showing as posted under tradr__app → tradr markets (it went out on his old personal account,
//   now tradr markets): its top-level (tradr__app) placement moves to pages.tradr_social, home = tradr_social.
// - The "Shooting Star"/Candlesticks reel (17a914bb) and the "Buy or Sell" reel (6deeee6f) → range.fx, Posted; the
//   range.fx plan for 2 Dec is cleared (the poster no longer sees it as scheduled).
// The old record is copied, never dropped: pages.<page>.post keeps the poster's hand-over record, and history says so.
import { listNews, mutateNews } from "@/lib/server/store";
import { isReel, type NewsDraft } from "@/lib/news";
import { placeState } from "@/lib/pages";

const apply = process.argv[2] === "apply";
const REELS_TO_RANGE = ["17a914bb-e8bf-491c-b2a4-3ba5ca32d5ec", "6deeee6f-3ecc-441f-bae4-0e09be80b59b"];

function moveTo(d: NewsDraft, page: string, postedAt: number) {
  const old = { plan: d.plan ?? null, post: d.post ?? null, status: d.status };
  d.pages = d.pages ?? {};
  d.pages[page] = { plan: null, post: d.pages[page]?.post ?? old.post, postedAt };
  d.plan = null;
  d.post = null;
  d.placed = null;
  // Not "posted" on tradr__app any more; "approved" = made and approved, with no tradr__app placement.
  if (d.status === "posted") d.status = "approved";
  d.home = page;
  d.history.push({ at: Date.now(), what: `#432.5: moved to ${page === "range_fx" ? "range.fx" : "tradr markets"} as Posted (it went out there, not on tradr__app). Old tradr__app record (status ${old.status}) kept in pages.${page}.post` });
}

(async () => {
  const now = Date.now();
  const all = await listNews();
  const out: string[] = [];
  for (const d of all) {
    if (d.trashedAt || d.status === "rejected") continue;
    if (REELS_TO_RANGE.includes(d.id)) {
      if (d.home === "range_fx" && !d.plan && !d.post && d.pages?.range_fx?.postedAt) { out.push(`ok already  ${d.title}`); continue; }
      const when = d.pages?.range_fx?.postedAt ?? d.pages?.range_fx?.plan?.at ?? (d.post?.igScheduledAt ? d.post.igAt : d.postedAt ?? now);
      out.push(`reel → range.fx Posted ${new Date(when).toISOString()}  ${d.title}`);
      if (apply) await mutateNews(d.id, (x) => moveTo(x, "range_fx", when));
      continue;
    }
    if (isReel(d)) continue;
    if (placeState(d, "tradr_app", now) !== "posted") continue;
    const when = d.post?.igScheduledAt ? d.post.igAt : d.postedAt ?? now;
    out.push(`carousel → tradr markets Posted ${new Date(when).toISOString()}  ${d.title}`);
    if (apply) await mutateNews(d.id, (x) => moveTo(x, "tradr_social", when));
  }
  console.log(out.join("\n"));
  console.log(`${out.length} ${apply ? "moved" : "would move (dry run)"}`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
