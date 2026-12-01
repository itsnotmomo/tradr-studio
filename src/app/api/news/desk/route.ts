import { body, route } from "@/lib/server/api";
import { allPlannedReelIds, getNews, mutateNews, mutateNewsDesk, uid, UserError } from "@/lib/server/store";
import { slotAt, slotTimes } from "@/lib/reels";
import { isValidHm } from "@/lib/time";

type B =
  | { action: "addRefs"; images: { url: string; w: number; h: number }[]; note?: string }
  | { action: "removeRef"; id: string }
  | { action: "noteRef"; id: string; note: string }
  | { action: "chooseEnd"; id: string }
  | { action: "reelSlots"; times: string[] };

export const POST = route(async (req) => {
  const b = await body<B>(req);
  if (b.action === "reelSlots") {
    // The planner's two daily times (Rome). Planned reels not yet released move with their slot.
    const t = (b.times || []).map(String);
    if (t.length !== 2 || !t.every(isValidHm)) throw new UserError("Two times, like 15:00 and 21:00.");
    const times = (t[0] <= t[1] ? [t[0], t[1]] : [t[1], t[0]]) as [string, string];
    if (times[0] === times[1]) throw new UserError("The two times must differ.");
    const desk = await mutateNewsDesk((d) => { d.reelSlots = times; });
    for (const id of await allPlannedReelIds()) {
      const cur = await getNews(id);
      if (!cur?.plan || cur.post || cur.plan.time) continue; // v2: a reel given its own time keeps it
      await mutateNews(id, (d) => { if (d.plan && !d.post) d.plan.at = slotAt(d.plan.day, d.plan.slot, slotTimes(times)); });
    }
    return desk;
  }
  return mutateNewsDesk((d) => {
    if (b.action === "addRefs") {
      const imgs = (b.images || []).filter((i) => /\.public\.blob\.vercel-storage\.com\//.test(i.url));
      if (!imgs.length) throw new UserError("Add a screenshot.");
      for (const i of imgs) d.refs.unshift({ id: uid(), url: i.url, w: i.w, h: i.h, note: String(b.note || "").slice(0, 1000), addedAt: Date.now() });
    } else if (b.action === "removeRef") {
      d.refs = d.refs.filter((r) => r.id !== b.id);
    } else if (b.action === "noteRef") {
      const r = d.refs.find((x) => x.id === b.id);
      if (r) r.note = String(b.note || "").slice(0, 1000);
    } else if (b.action === "chooseEnd") {
      if (!d.endOptions.some((o) => o.id === b.id)) throw new UserError("Unknown option");
      d.endChoice = b.id;
    } else throw new UserError("Unknown action");
  });
});
