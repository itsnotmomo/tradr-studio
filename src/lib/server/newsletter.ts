import "server-only";
// The two newsletters in Tradr Media (#432.3 / #432.4, Mohamed 4 Dec 2026).
//
// The Mac's routines (Sunday 21:00 Monday Brief, Wednesday 21:00 Thursday email) make a DRAFT broadcast in Resend,
// parked on the "Staging test: newsletter" audience, and add it here as a Draft item with its broadcast id and send
// time. From then on, only Mohamed's buttons move it:
//   Approve    = his OK to send that exact email: the broadcast is pointed at the real audience and scheduled in Resend
//                for its send time (Monday or Thursday 10:00 Rome) → Scheduled.
//   Unschedule = before the send time: Resend's schedule is cancelled, the broadcast is parked on the test audience
//                again → Draft.
// The job (tick, every minute around the send times) only reads: a scheduled email that Resend has sent → Posted;
// a draft whose send time passed → stays a Draft, his phone gets ONE push "<name> not approved: nothing sent".
// Nothing here ever sends without his Approve. A draft not approved by its send time stays a Draft and is not sent by
// itself. #571 (Mohamed, 17 Dec 2026, replacing his 4 Dec "skip the week"): he may still approve it late, from its HQ
// chat, with the new send time he picks there (approve with sendAt). Without a new time, a late Approve is refused.
//
// "All contacts" (what he picks by hand in Resend) can't be chosen through Resend's API (it needs a segment id), so the
// real audience is the segment ALL_SEGMENT, a copy of All contacts that this file keeps full: every contact is added
// to it before an Approve and again 30 minutes before each send. Test emails (name "TEST …") only ever go to the
// test audience, and a preview deployment can only approve test emails.
import { redis } from "./redis";
import { getItem, listItems, mutateItem, UserError } from "./store";
import { sendNtfy } from "./notify";
import { NEWSLETTER, isNewsletter, missedTitle, type NewsletterType } from "../newsletter";
import type { MediaItem } from "../items";

const API = "https://api.resend.com";
export const TEST_SEGMENT = "Staging test: newsletter";
export const ALL_SEGMENT = "All contacts (Tradr Media)";
const PACE_MS = 600; // Resend allows 2 requests a second for the whole team (the app's own emails share it)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isProd = () => process.env.VERCEL_ENV === "production";

type Broadcast = { id: string; name: string; status: string; segment_id: string | null; scheduled_at: string | null; sent_at: string | null };

let last = 0;
async function resend<T>(method: string, path: string, body?: unknown): Promise<T> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new UserError("Resend isn't connected to Tradr Media yet (no key).");
  const wait = last + PACE_MS - Date.now();
  if (wait > 0) await sleep(wait);
  for (let i = 0; ; i++) {
    last = Date.now();
    const r = await fetch(API + path, {
      method, headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "user-agent": "tradr-media/1.0" },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000),
    });
    if (r.status === 429 && i < 3) { await sleep(1500 * (i + 1)); continue; }
    const j = (await r.json().catch(() => ({}))) as T & { message?: string };
    if (!r.ok) throw new Error(`Resend ${method} ${path.split("?")[0]}: ${r.status} ${j.message ?? ""}`.trim());
    return j;
  }
}

const getBroadcast = (id: string) => resend<Broadcast>("GET", `/broadcasts/${id}`);

async function segmentId(name: string): Promise<string | null> {
  const r = await resend<{ data: { id: string; name: string }[] }>("GET", "/segments");
  return r.data.find((s) => s.name === name)?.id ?? null;
}

async function contactIds(path: string): Promise<Set<string>> {
  const ids = new Set<string>();
  let after = "";
  for (let i = 0; i < 400; i++) {
    const r = await resend<{ data: { id: string }[]; has_more?: boolean }>("GET", `${path}?limit=100${after ? `&after=${after}` : ""}`);
    r.data.forEach((c) => ids.add(c.id));
    if (!r.has_more || !r.data.length) break;
    after = r.data[r.data.length - 1].id;
  }
  return ids;
}

/** Keeps ALL_SEGMENT a copy of All contacts: adds every contact that isn't in it yet (at most `max` per call). */
export async function syncAllContacts(max = 120): Promise<{ total: number; inSegment: number; added: number; missing: number }> {
  const seg = await segmentId(ALL_SEGMENT);
  if (!seg) throw new UserError(`The "${ALL_SEGMENT}" audience doesn't exist in Resend yet (it is made at go-live).`);
  const all = await contactIds("/contacts");
  const have = await contactIds(`/segments/${seg}/contacts`);
  const missing = [...all].filter((id) => !have.has(id));
  let added = 0;
  for (const id of missing.slice(0, max)) { await resend("POST", `/contacts/${id}/segments/${seg}`, {}); added++; }
  return { total: all.size, inSegment: have.size + added, added, missing: missing.length - added };
}

const rome = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(ms);

/** The checks every newsletter action starts with: an email with a broadcast, and the broadcast is the one we think. */
async function checked(id: string) {
  const it = await getItem(id);
  if (!it || !isNewsletter(it.type) || !it.broadcastId || !it.sendAt) throw new UserError("This email can't be scheduled from here.");
  if (it.trashedAt) throw new UserError("Restore it first.");
  const b = await getBroadcast(it.broadcastId);
  if (b.name !== it.title) throw new UserError(`The email in Resend is named "${b.name}", not "${it.title}". Nothing was changed.`);
  const monday = b.name.includes("Monday Brief");
  if ((it.type === "monday") !== monday) throw new UserError("This email's name doesn't match its newsletter. Nothing was changed.");
  if (!!it.test !== b.name.startsWith("TEST ")) throw new UserError("Test and real emails got mixed up. Nothing was changed.");
  return { it, b, type: it.type as NewsletterType };
}

/** The earliest and latest a send time he picks may be (#571): a few minutes out, at most a week. */
export const MIN_LEAD_MS = 5 * 60e3;
export const MAX_AHEAD_MS = 7 * 24 * 3600e3;

/** A send time he picked (#571), checked: a number of ms, a few minutes to a week from now. */
export function pickedSendAt(raw: unknown, now = Date.now()): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const at = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(at)) throw new UserError("That send time isn't a time.");
  if (at < now + MIN_LEAD_MS) throw new UserError("Pick a send time at least 5 minutes from now.");
  if (at > now + MAX_AHEAD_MS) throw new UserError("Pick a send time within the next 7 days.");
  return Math.round(at / 60e3) * 60e3;
}

/**
 * His Approve: the exact email in Resend is scheduled for its send time, to the real audience (test: test audience).
 * #571: `sendAt` = the new time he picked (late, or simply another time): the item's send time moves to it first.
 */
export async function approve(id: string, now = Date.now(), sendAt: number | null = null): Promise<MediaItem> {
  const { it: found, b, type } = await checked(id);
  if (found.state !== "draft") throw new UserError(found.state === "scheduled" ? "Already approved and scheduled." : "Already sent.");
  if (sendAt === null && (found.missedAt || found.sendAt! <= now + 2 * 60e3)) {
    throw new UserError(`Its send time (${rome(found.sendAt!)} Rome) has passed and nothing was sent. To send it late, approve it from its chat in Tradr HQ and pick the new time.`);
  }
  const it = sendAt === null ? found : await mutateItem(id, (d) => {
    (d.history ??= []).push({ at: Date.now(), what: `Send time moved from ${rome(d.sendAt!)} to ${rome(sendAt)} Rome` });
    d.sendAt = sendAt; d.missedAt = null;
  });
  if (b.status !== "draft") throw new UserError(`In Resend it is "${b.status}", not a draft. Nothing was changed.`);
  if (!it.test && !isProd()) throw new UserError("Approve real emails on tradr-studio.vercel.app, not on a preview.");
  let segName = TEST_SEGMENT;
  if (!it.test) {
    const s = await syncAllContacts();
    if (s.missing > 0) throw new UserError(`The audience is still being filled (${s.missing} contacts to add). Try again in a minute.`);
    segName = ALL_SEGMENT;
  }
  const seg = await segmentId(segName);
  if (!seg) throw new UserError(`The "${segName}" audience isn't in Resend.`);
  await resend("PATCH", `/broadcasts/${b.id}`, { segment_id: seg });
  await resend("POST", `/broadcasts/${b.id}/send`, { scheduled_at: new Date(it.sendAt!).toISOString() });
  const after = await getBroadcast(b.id);
  const okAt = after.scheduled_at && Math.abs(new Date(after.scheduled_at.replace(" ", "T").replace(/\+00$/, "Z")).getTime() - it.sendAt!) < 60e3;
  if (after.status !== "scheduled" || after.segment_id !== seg || !okAt) {
    // Never leave it half-done: put it back as a parked draft.
    if (after.status === "scheduled") await resend("POST", `/broadcasts/${b.id}/cancel`, {}).catch(() => {});
    throw new UserError(`Resend didn't confirm the schedule (it says "${after.status}"). It was put back as a draft; nothing will be sent.`);
  }
  const audience = it.test ? `${TEST_SEGMENT} (test)` : "All contacts";
  return mutateItem(id, (d) => {
    d.state = "scheduled"; d.scheduledAt = d.sendAt!; d.audience = audience;
    (d.history ??= []).push({ at: Date.now(), what: `Approved: Resend sends it ${rome(d.sendAt!)} Rome to ${audience}` });
  });
}

/** Back to Draft before the send time: Resend's schedule is cancelled and the broadcast parked on the test audience. */
export async function unschedule(id: string, now = Date.now()): Promise<MediaItem> {
  const { it, b } = await checked(id);
  if (it.state !== "scheduled") throw new UserError("It isn't scheduled.");
  if (it.sendAt! <= now + 60e3) throw new UserError("Too late: Resend is sending it now.");
  if (b.status === "scheduled") await resend("POST", `/broadcasts/${b.id}/cancel`, {});
  const after = await getBroadcast(b.id);
  if (after.status !== "draft") throw new UserError(`Resend says "${after.status}" after cancelling. Check it in Resend.`);
  const park = await segmentId(TEST_SEGMENT);
  if (park) await resend("PATCH", `/broadcasts/${b.id}`, { segment_id: park });
  return mutateItem(id, (d) => {
    d.state = "draft"; d.scheduledAt = null; d.audience = null;
    (d.history ??= []).push({ at: Date.now(), what: "Unscheduled: cancelled in Resend, back to Draft" });
  });
}

/** Trash only a draft (a scheduled email must be unscheduled first, so Resend never sends a trashed email). */
export const canTrash = (it: MediaItem) => !(isNewsletter(it.type) && it.broadcastId && it.state === "scheduled");

/** Around the send times (and on demand): Posted once Resend sent it; one push for a draft whose time passed. */
export async function newsletterJob(now = Date.now()): Promise<string[]> {
  const out: string[] = [];
  const items = (await listItems()).filter((it) => isNewsletter(it.type) && it.broadcastId && it.sendAt && !it.trashedAt);
  for (const it of items) {
    const type = it.type as NewsletterType;
    if (it.state === "scheduled" && it.sendAt! <= now) {
      const b = await getBroadcast(it.broadcastId!).catch(() => null);
      if (b?.status === "sent") {
        const at = b.sent_at ? new Date(b.sent_at.replace(" ", "T").replace(/\+00$/, "Z")).getTime() : it.sendAt!;
        await mutateItem(it.id, (d) => { d.state = "posted"; d.postedAt = at; d.scheduledAt = null; (d.history ??= []).push({ at: Date.now(), what: `Sent by Resend to ${d.audience ?? "its audience"}` }); });
        out.push(`posted ${it.id}`);
      }
    } else if (it.state === "draft" && it.sendAt! <= now && !it.missedAt) {
      // Claim it first (one push, ever), then push.
      let claimed = false;
      await mutateItem(it.id, (d) => { if (!d.missedAt && d.state === "draft") { d.missedAt = Date.now(); claimed = true; (d.history ??= []).push({ at: Date.now(), what: "Send time passed without Approve: nothing sent, stays a Draft" }); } });
      if (!claimed) continue;
      try {
        await sendNtfy(missedTitle(type, it.test), `${it.title}: nothing was sent. It stays a Draft: you can still approve it late from its chat in Tradr HQ.`, `/newsletter/${type}?id=${it.id}`);
        out.push(`missed ${it.id} (pushed)`);
      } catch (e) {
        await mutateItem(it.id, (d) => { (d.history ??= []).push({ at: Date.now(), what: `The "not approved" push failed: ${(e as Error).message}` }); });
        out.push(`missed ${it.id} (push failed)`);
      }
    }
  }
  // 30 minutes before a real send: top up the audience with contacts added since the Approve.
  const soon = items.find((it) => it.state === "scheduled" && !it.test && it.sendAt! - now <= 35 * 60e3 && it.sendAt! - now > 5 * 60e3);
  if (soon && (await redis().set(`job:nl-sync:${soon.id}`, "1", { nx: true, ex: 3600 }))) {
    const s = await syncAllContacts(200).catch((e) => ({ error: (e as Error).message }));
    out.push(`audience sync ${JSON.stringify(s)}`);
  }
  return out;
}

/**
 * Cheap gate for the every-minute tick: Mondays and Thursdays 09:25–13:00 Rome, and (#571: a late Approve can send at
 * any time he picks) every 5 minutes on any day, so a late send is marked Posted and its audience topped up.
 */
export function newsletterWindow(now: number) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const wd = p.find((x) => x.type === "weekday")?.value, h = Number(p.find((x) => x.type === "hour")?.value), m = Number(p.find((x) => x.type === "minute")?.value);
  const mins = h * 60 + m;
  return ((wd === "Mon" || wd === "Thu") && mins >= 9 * 60 + 25 && mins < 13 * 60) || m % 5 === 0;
}

/** #571: the newsletter whose Resend broadcast is this one (HQ knows the broadcast id from the routine's log). */
export async function itemByBroadcast(broadcastId: string): Promise<MediaItem | null> {
  const all = (await listItems()).filter((it) => isNewsletter(it.type) && it.broadcastId === broadcastId && !it.trashedAt);
  return all.sort((a, z) => (z.createdAt ?? 0) - (a.createdAt ?? 0))[0] ?? null;
}
