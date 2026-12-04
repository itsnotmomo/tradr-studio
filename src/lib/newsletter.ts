// The two newsletters (#432.3 / #432.4, Mohamed 4 Dec 2026). Each runs by itself:
//   Monday Brief: drafted Sunday 21:00 Rome (me.tradr.monday-brief), sent Monday 10:00 Rome.
//   Thursday email: drafted Wednesday 21:00 Rome (me.tradr.thursday-email), sent Thursday 10:00 Rome.
// His Approve in Tradr Media is his OK to send that exact email: it schedules the Resend broadcast for its send time.
// Without his Approve nothing is sent: at send time the draft stays a Draft and his phone gets one push.
// A draft not approved by its send time stays a Draft and is never scheduled or sent late: that week is skipped
// (Mohamed, 4 Dec 2026).
import { addDays, parseYmd, ymd, zonedToUtc, utcToZoned } from "./time";

export type NewsletterType = "monday" | "thursday";
export const TZ = "Europe/Rome";

/** ISO weekday (1 = Monday) of the send day, and the draft day/time (the evening before). */
export const NEWSLETTER = {
  monday: { name: "Monday Brief", sendDow: 1, sendTime: "10:00", draftLabel: "Sunday 21:00", sendLabel: "Monday 10:00" },
  thursday: { name: "Thursday email", sendDow: 4, sendTime: "10:00", draftLabel: "Wednesday 21:00", sendLabel: "Thursday 10:00" },
} as const;

export const isNewsletter = (t: string): t is NewsletterType => t === "monday" || t === "thursday";

const isoDow = (day: string) => { const d = parseYmd(day).getDay(); return d === 0 ? 7 : d; };

/** The next send time (ms) at or after `now` for this newsletter: Monday or Thursday 10:00 Rome. */
export function nextSendAt(type: NewsletterType, now: number): number {
  const cfg = NEWSLETTER[type];
  const today = utcToZoned(now, TZ).date;
  for (let i = 0; i < 8; i++) {
    const day = ymd(addDays(parseYmd(today), i));
    if (isoDow(day) !== cfg.sendDow) continue;
    const at = zonedToUtc(day, cfg.sendTime, TZ);
    if (at > now) return at;
  }
  throw new Error("no send day found");
}

/** When the routine drafts the email that goes out at `sendAt`: 13 hours before (21:00 the evening before). */
export const draftAtFor = (sendAt: number) => sendAt - 13 * 3600e3;

/** The Rome day (YYYY-MM-DD) of a send time. */
export const sendDay = (sendAt: number) => utcToZoned(sendAt, TZ).date;

/** The push when a send time passes without his Approve (wording from Mohamed's decision, 4 Dec). */
export const missedTitle = (type: NewsletterType, test?: boolean) => `${test ? "TEST " : ""}${NEWSLETTER[type].name} not approved: nothing sent`;
