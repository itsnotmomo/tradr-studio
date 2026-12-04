import { addDays, parseYmd, ymd } from "@/lib/time";
import { romeDay } from "@/lib/reels";

const ROME = "Europe/Rome";
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: ROME, hour: "2-digit", minute: "2-digit" });
const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const DAY_Y = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const timeOf = (ms: number) => TIME.format(ms);
export const dayLabel = (day: string) => DAY.format(new Date(`${day}T12:00:00Z`));
export const plusDays = (day: string, n: number) => ymd(addDays(parseYmd(day), n));

/** "Today", "Tomorrow", "Yesterday", "Thu 3 Dec" (this year) or "3 Nov 2025". */
export function relDay(day: string, now: number) {
  const today = romeDay(now);
  if (day === today) return "Today";
  if (day === plusDays(today, 1)) return "Tomorrow";
  if (day === plusDays(today, -1)) return "Yesterday";
  return day.slice(0, 4) === today.slice(0, 4) ? dayLabel(day) : DAY_Y.format(new Date(`${day}T12:00:00Z`));
}
export const dayTime = (ms: number, now: number) => `${relDay(romeDay(ms), now)}, ${timeOf(ms)}`;
