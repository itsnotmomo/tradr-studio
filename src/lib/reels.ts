// Reels planner (29 Nov 2026): reels are grouped by look and planned into a week of 2 slots a day (Rome time).
// A reel dropped into a slot is approved and keeps its slot on the draft (`plan`); the Mac's poster releases it to the
// normal post flow (Instagram's scheduler) as soon as it is planned (Mohamed, 6 Dec 2026: "schedule reels even hours or
// days before"), so it shows in Instagram's Scheduled content right away. After that it is changed in the Instagram app.
import { addDays, parseYmd, utcToZoned, weekStart, ymd, zonedToUtc } from "./time";
import type { NewsDraft } from "./news";
import { LEGACY_PAGE, effPage, handedOver, liveAtOn, placementOn, placeState } from "./pages";

export const TZ = "Europe/Rome";
export type ReelLook = "dark" | "pill" | "cartoon";
export const LOOKS: { key: ReelLook; label: string; hint: string }[] = [
  { key: "dark", label: "Dark", hint: "Cinematic charts and line art on black" },
  { key: "pill", label: "Pill world", hint: "Pill figures in a glowing world" },
  { key: "cartoon", label: "Cartoon", hint: "Flat cartoon stories" },
];
export const LOOK_LABEL: Record<ReelLook, string> = { dark: "Dark", pill: "Pill world", cartoon: "Cartoon" };
export const isLook = (x: unknown): x is ReelLook => x === "dark" || x === "pill" || x === "cartoon";

/** A reel's place in the week: a Rome calendar day, slot 0 or 1, and the moment that is (recomputed if the slot times change). */
export type ReelPlan = { day: string; slot: 0 | 1; at: number; time?: string };

export const DEFAULT_SLOTS: [string, string] = ["15:00", "21:00"];
export const SLOTS_PER_DAY = 2;
/** The furthest ahead a post or reel can be planned: Instagram's scheduler takes up to 75 days. */
export const PLAN_MAX_LEAD_MS = 75 * 24 * 3600e3;
/** The poster hands a planned post or reel to Instagram's scheduler this long before its slot: anything planned within
 *  Instagram's limit, i.e. at once (#6 Dec 2026; it was 2 hours). */
export const RELEASE_LEAD_MS = PLAN_MAX_LEAD_MS;
/** What Tradr Media says once a post is with Instagram: the poster can't change or remove it there. */
export const ON_INSTAGRAM_MSG = "Already on Instagram: change it in the Instagram app.";
/** The latest a slot can be filled: Instagram needs 25 minutes; the poster needs a few more. */
export const PLAN_MIN_LEAD_MS = 35 * 60e3;

export const slotTimes = (s?: string[] | null): [string, string] =>
  Array.isArray(s) && s.length === 2 && s.every((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x)) ? [s[0], s[1]] : DEFAULT_SLOTS;
export const slotAt = (day: string, slot: 0 | 1, slots: [string, string]) => zonedToUtc(day, slots[slot], TZ);
export const romeDay = (ms: number) => utcToZoned(ms, TZ).date;
/** Monday (YYYY-MM-DD, Rome) of the week holding `ms`, shifted by `weeks`. */
export function weekOf(ms: number, weeks = 0) {
  const d = parseYmd(romeDay(ms));
  return ymd(addDays(weekStart(d), weeks * 7));
}
export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => ymd(addDays(parseYmd(monday), i)));

// ---------- Tradr Media v2 (1 Dec 2026, #377): the reels gallery ----------
// One place decides where a reel shows. It only READS the stored fields; nothing is rewritten.


export type Bucket = "review" | "kept" | "scheduled" | "posted" | "rejected" | "trash";
export const BUCKETS: { key: Bucket; label: string }[] = [
  { key: "review", label: "To review" },
  { key: "kept", label: "Kept" },
  { key: "scheduled", label: "Scheduled" },
  { key: "posted", label: "Posted" },
  { key: "rejected", label: "Rejected" },
  { key: "trash", label: "Trash" },
];
export const BUCKET_LABEL: Record<Bucket, string> = Object.fromEntries(BUCKETS.map((b) => [b.key, b.label])) as Record<Bucket, string>;

/** Where a reel shows. `page`: how it stands on that page (Scheduled / Posted there); without it, on any page (a reel
 *  scheduled on one page and posted on another is in Scheduled; its Posted pill shows on the page's own view). A reel
 *  that only ever lived on @tradr__app gets exactly the answer it got before the pages. */
export function bucketOf(d: NewsDraft, now: number, page?: string, pageIds: string[] = [LEGACY_PAGE]): Bucket {
  if (d.trashedAt) return "trash";
  if (d.status === "rejected") return "rejected";
  const states = (page ? [page] : pageIds).map((p) => placeState(d, p, now));
  if (states.includes("scheduled")) return "scheduled";
  if (states.includes("posted")) return "posted";
  if (d.status === "approved" || d.status === "posted" || d.keptAt || d.placed || states.includes("failed")) return "kept";
  return "review";
}

/** When it goes live: the planned slot, or the time already on Instagram's schedule. On a page: that page's. */
export const goesLiveAt = (d: NewsDraft, page = LEGACY_PAGE) => liveAtOn(d, page);

/** A planned reel can still be moved or unscheduled until the poster hands it to Instagram (then `post` is set). */
export const withInstagram = (d: NewsDraft, page = LEGACY_PAGE) => handedOver(placementOn(d, page));

/** Rome wall-clock day + "HH:MM" → ms. */
export const romeAt = (day: string, time: string) => zonedToUtc(day, time, TZ);

/** Times already taken on a page by a scheduled reel (planned or on Instagram's schedule), excluding `except`. Another
 *  page's times never count: two pages can go live at the same minute. */
export function takenTimes(reels: NewsDraft[], now: number, page: string, except: Set<string> = new Set()) {
  const out = new Map<number, NewsDraft>();
  for (const d of reels) {
    // A shared carousel (#432) takes range.fx's time too.
    const pg = effPage(d, page);
    if (except.has(d.id) || d.trashedAt || placeState(d, pg, now) !== "scheduled") continue;
    const at = liveAtOn(d, pg);
    if (at) out.set(at, d);
  }
  return out;
}

/** The next `n` free default slots (2 a day, Rome) from `fromDay` on, at least PLAN_MIN_LEAD_MS ahead. */
export function nextFreeSlots(n: number, opts: { now: number; slots: readonly string[]; taken: Map<number, unknown>; fromDay?: string; days?: number }) {
  const out: { day: string; time: string; at: number }[] = [];
  const start = opts.fromDay ?? romeDay(opts.now);
  const days = opts.days ?? 60;
  for (let i = 0; i < days && out.length < n; i++) {
    const day = ymd(addDays(parseYmd(start), i));
    for (const time of opts.slots) {
      const at = romeAt(day, time);
      if (at - opts.now < PLAN_MIN_LEAD_MS || opts.taken.has(at)) continue;
      out.push({ day, time, at });
      if (out.length >= n) break;
    }
  }
  return out;
}

/** The credit line in a caption ("🎥 Original by @x"), if any. */
export const creditOf = (caption: string) => caption.split("\n").map((l) => l.trim()).find((l) => /original by|credit|🎥/i.test(l)) ?? null;
