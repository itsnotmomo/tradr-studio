// #432.7 (Mohamed, 4 Dec 2026): tradr__app posts no longer send a copy to X. Marks every tradr__app draft that hasn't
// tweeted yet as Instagram only (xOff), with a history line. Drafts that already tweeted keep their record as it is.
// Dry run by default; `apply` writes.
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/xoff-432-7.ts [apply]
import { listNews, mutateNews } from "../../src/lib/server/store";
import { isReel, type NewsDraft } from "../../src/lib/news";

const onTradrApp = (d: NewsDraft) =>
  d.home ? d.home === "tradr_app" : isReel(d) || !!d.post || !!d.plan || d.status === "posted";

async function main() {
const apply = process.argv[2] === "apply";
const all = await listNews();
const todo = all.filter((d) => onTradrApp(d) && !d.xOff && !d.post?.tweetUrl);
const queuedOrPlanned = todo.filter((d) => d.plan || d.post?.state === "queued" || d.post?.state === "running");
console.log(JSON.stringify({ drafts: all.length, tradrApp: all.filter(onTradrApp).length, toSwitch: todo.length, queuedOrPlanned: queuedOrPlanned.map((d) => d.id) }));
for (const d of todo) {
  console.log(`${apply ? "xOff" : "would xOff"}: ${d.id.slice(0, 8)} ${d.status} ${d.title}`);
  if (apply) await mutateNews(d.id, (x) => {
    if (x.xOff) return;
    x.xOff = true; x.history.push({ at: Date.now(), what: "X copy off for tradr__app posts (Mohamed, 4 Dec): Instagram only" });
  });
}
}
main().catch((e) => { console.error(e); process.exit(1); });
