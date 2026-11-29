// Reels planner (29 Nov 2026): reels are grouped by look and planned into a week of 2 slots a day (Rome time).
// A reel dropped into a slot is approved and keeps its slot on the draft (`plan`); the Mac's poster releases it to the
// normal post flow (Instagram's scheduler) RELEASE_LEAD_MS before the slot, so until then it can be moved freely.
import { addDays, parseYmd, utcToZoned, weekStart, ymd, zonedToUtc } from "./time";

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
export type ReelPlan = { day: string; slot: 0 | 1; at: number };

export const DEFAULT_SLOTS: [string, string] = ["15:00", "21:00"];
export const SLOTS_PER_DAY = 2;
/** The poster hands a planned reel to Instagram's scheduler this long before its slot. */
export const RELEASE_LEAD_MS = 2 * 3600e3;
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
