import { body, route } from "@/lib/server/api";
import { allPlannedReelIds, getNews, getNewsDesk, mutateNews, mutateNewsDesk, uid, UserError } from "@/lib/server/store";
import { slotAt, slotTimes } from "@/lib/reels";
import { isValidHm } from "@/lib/time";
import { PAGE_COLORS, DEFAULT_TIMES, LEGACY_PAGE, cleanHandle, isPageId, pagesOf } from "@/lib/pages";
import type { ReelPage } from "@/lib/news";

type B =
  | { action: "addRefs"; images: { url: string; w: number; h: number }[]; note?: string }
  | { action: "removeRef"; id: string }
  | { action: "noteRef"; id: string; note: string }
  | { action: "chooseEnd"; id: string }
  | { action: "reelSlots"; times: string[] }
  | { action: "pages"; pages: { id?: string; name: string; handle: string; color: string; times?: string[] }[] };

// Settings → Pages reads only the desk (a few KB), not every draft.
export const GET = route(async () => getNewsDesk());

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
  if (b.action === "pages") {
    // Settings → Pages (#380): the list, in order. Pages are added, renamed, recoloured and reordered here; never removed
    // (their reels would lose their place). @tradr__app's times are the desk's reelSlots (set with "reelSlots").
    // `ready` is the poster's word, never the browser's: kept as it was, and dropped when the handle changes.
    const input = Array.isArray(b.pages) ? b.pages : [];
    if (input.length < 1 || input.length > 8) throw new UserError("Between 1 and 8 pages.");
    return mutateNewsDesk((d) => {
      const before = pagesOf(d);
      const out: ReelPage[] = [];
      for (const p of input) {
        const old = before.find((x) => x.id === p.id);
        const name = String(p.name ?? "").trim().slice(0, 30);
        if (!name) throw new UserError("Every page needs a name.");
        const handle = cleanHandle(p.handle);
        if (handle && !/^[A-Za-z0-9._]{1,30}$/.test(handle)) throw new UserError(`"${p.handle}" isn't an Instagram handle.`);
        if (handle && out.some((x) => x.handle.toLowerCase() === handle.toLowerCase())) throw new UserError(`Two pages have the handle @${handle}.`);
        let id = old?.id;
        if (!id) {
          const base = (name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "page").slice(0, 20);
          id = base; for (let i = 2; !isPageId(id) || before.some((x) => x.id === id) || out.some((x) => x.id === id); i++) id = `${base}_${i}`;
        }
        const t = (p.times ?? old?.times ?? DEFAULT_TIMES).map(String);
        if (t.length !== 2 || !t.every(isValidHm) || t[0] === t[1]) throw new UserError(`${name}: two different times, like 15:00 and 21:00.`);
        const times = (t[0] <= t[1] ? [t[0], t[1]] : [t[1], t[0]]) as [string, string];
        const color = /^#[0-9a-fA-F]{6}$/.test(String(p.color)) ? String(p.color) : PAGE_COLORS[out.length % PAGE_COLORS.length];
        const keepReady = old?.ready && old.ready.handle === handle ? old.ready : null;
        out.push({ id, name, handle, color, times: id === LEGACY_PAGE ? (old?.times ?? times) : times, ready: keepReady });
      }
      for (const o of before) if (!out.some((x) => x.id === o.id)) throw new UserError(`${o.name} can't be removed.`);
      d.pages = out;
    });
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
