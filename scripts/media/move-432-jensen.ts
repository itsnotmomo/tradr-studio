// #432 (Mohamed, 4 Dec 2026): the 2 old Jensen reels went out on tradr markets (his former personal account), not on
// tradr__app: move them to tradr markets → Reels as Posted. Data only, idempotent; same method as move-432-5.ts
// (the old tradr__app record is kept in pages.tradr_social.post, and history says so).
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/move-432-jensen.ts [dry|apply]
import { getNews, mutateNews } from "@/lib/server/store";
import type { NewsDraft } from "@/lib/news";

const apply = process.argv[2] === "apply";
const REELS = ["a0a98b27-bba7-4f0f-96a5-ed706dc135b3", "3a871fb8-0ee4-4f33-a963-d1780d8b0247"]; // Nvidia HQ, The Brilliant Idiots

function moveTo(d: NewsDraft, when: number) {
  const old = { post: d.post ?? null, status: d.status };
  d.pages = d.pages ?? {};
  d.pages.tradr_social = { plan: null, post: d.pages.tradr_social?.post ?? old.post, postedAt: when };
  d.plan = null; d.post = null; d.placed = null;
  if (d.status === "posted") d.status = "approved";
  d.home = "tradr_social";
  d.history.push({ at: Date.now(), what: `#432: moved to tradr markets → Reels as Posted (Mohamed, 4 Dec: it went out there). Old tradr__app record (status ${old.status}) kept in pages.tradr_social.post` });
}

(async () => {
  for (const id of REELS) {
    const d = await getNews(id);
    if (!d) { console.log("missing", id); continue; }
    if (d.home === "tradr_social" && d.pages?.tradr_social?.postedAt && !d.post) { console.log("ok already", d.title); continue; }
    const when = d.post?.igScheduledAt ? d.post.igAt : d.postedAt ?? Date.now();
    console.log(`${apply ? "moving" : "would move"} → tradr markets Reels, Posted ${new Date(when).toISOString()}  ${d.title}`);
    if (apply) await mutateNews(id, (x) => moveTo(x, when));
  }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
