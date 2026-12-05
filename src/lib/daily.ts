// Mohamed's daily posting plan (5 Dec 2026, #432). The default slots Tradr Media offers when he schedules (one tap,
// he still chooses: nothing is scheduled by itself), the "best time" the runs put on drafts, and the Today card.
//   tradr markets: 2 news posts a day at 14:00 and 22:00 Rome, 1 news clip reel at 17:00.
//   tradr__app and range.fx: 1 black carousel a day at 14:00 (one shared post when both pages are picked), 1 reel each
//   at 19:00, a DIFFERENT reel on each page.
import { addDays, parseYmd, ymd } from "./time";
import { romeAt, romeDay, PLAN_MIN_LEAD_MS } from "./reels";

export type SlotKind = "posts" | "reels";

export const DAILY_SLOTS: Record<string, Record<SlotKind, string[]>> = {
  tradr_social: { posts: ["14:00", "22:00"], reels: ["17:00"] },
  tradr_app: { posts: ["14:00"], reels: ["19:00"] },
  range_fx: { posts: ["14:00"], reels: ["19:00"] },
};
/** The two pages that share black carousels and must get different reels. */
export const CAROUSEL_PAGES = ["tradr_app", "range_fx"];
export { SHARED_PAGE } from "./pages";

/** A page's default times for a kind of content (Rome). Pages outside the plan: none. */
export const dailySlots = (page: string, kind: SlotKind): string[] => DAILY_SLOTS[page]?.[kind] ?? [];

/** "post" / "reel" / "news post" / "clip reel", for lines like "19:00 reel: nothing scheduled". */
export const slotWord = (page: string, kind: SlotKind) =>
  page === "tradr_social" ? (kind === "posts" ? "news post" : "clip reel") : kind === "posts" ? "carousel" : "reel";

/** The next default slots of a page and kind that are still ahead (≥ PLAN_MIN_LEAD_MS) and not in `taken` (ms). */
export function nextFree(page: string, kind: SlotKind, now: number, taken: Set<number> | Map<number, unknown>, n = 1, days = 60) {
  const times = dailySlots(page, kind);
  const out: { day: string; time: string; at: number }[] = [];
  if (!times.length) return out;
  const start = romeDay(now);
  for (let i = 0; i < days && out.length < n; i++) {
    const day = ymd(addDays(parseYmd(start), i));
    for (const time of times) {
      const at = romeAt(day, time);
      if (at - now < PLAN_MIN_LEAD_MS || taken.has(at)) continue;
      out.push({ day, time, at });
      if (out.length >= n) break;
    }
  }
  return out;
}
