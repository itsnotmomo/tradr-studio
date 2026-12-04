// The newsletters in Tradr Media, from the Mac (#432.3 / #432.4, 4 Dec 2026).
//
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/newsletter.ts add <monday|thursday> <dir> <broadcastId> "<name>" [--test] [--send-at <ms>]
//       after a routine made its Resend DRAFT: the email (its HTML as it arrives) becomes a Draft in Tradr Media →
//       newsletter, with its send time (next Monday / Thursday 10:00 Rome). Prints the item id. Never sends anything.
//       A re-run for the same send day replaces a Draft (never a Scheduled or Posted one).
//   ... newsletter.ts fill       go-live, once: makes the "All contacts (Tradr Media)" audience in Resend and adds every
//       contact to it, slowly (the app's own emails share Resend's 2-a-second limit). Re-run safe.
//   ... newsletter.ts status     the audience count vs All contacts.
//   ... newsletter.ts job        run the send-time job now (Posted once sent; one push for a draft past its time).
//
// The Resend key is the full-access one the routines already use (~/Code/Tradr/tradr/supabase/.env.staging).
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { put } from "@vercel/blob";
import { createItem, getItem, mutateItem } from "../../src/lib/server/store";
import { nextSendAt, isNewsletter, type NewsletterType } from "../../src/lib/newsletter";
import type { MediaItem } from "../../src/lib/items";

const ENV = path.join(os.homedir(), "Code/Tradr/tradr/supabase/.env.staging");
process.env.RESEND_API_KEY ||= readFileSync(ENV, "utf8").split("\n").find((l) => l.startsWith("RESEND_FULL_ACCESS_KEY="))?.split("=", 2)[1].trim().replace(/^["']|["']$/g, "");

const romeDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);

async function add(type: NewsletterType, dir: string, broadcastId: string, name: string, test: boolean, sendAtArg?: number) {
  if (type === "monday" && !name.includes("Monday Brief")) throw new Error('a Monday name must contain "Monday Brief"');
  if (type === "thursday" && name.includes("Monday Brief")) throw new Error('a Thursday name must not contain "Monday Brief"');
  if (test !== name.startsWith("TEST ")) throw new Error('test emails, and only they, are named "TEST …"');
  const c = JSON.parse(readFileSync(path.join(dir, "content.json"), "utf8")) as { subject?: string; title: string; preheader: string };
  const html = readFileSync(path.join(dir, type === "monday" ? "weekly-brief.html" : "email.html"));
  const sendAt = sendAtArg ?? nextSendAt(type, Date.now());
  const id = test ? `nl-test-${type}-${Date.now().toString(36)}` : `nl-${type}-${romeDay(sendAt)}`;
  const up = await put(`media/newsletter/${id}.html`, html, { access: "public", addRandomSuffix: true, contentType: "text/html; charset=utf-8" });
  const fields = {
    title: name, text: type === "monday" ? "Your Monday Brief is here." : c.subject ?? c.title, preview: c.preheader,
    htmlUrl: up.url, broadcastId, sendAt, test, missedAt: null, audience: null, state: "draft" as const, scheduledAt: null, postedAt: null,
  };
  const old = await getItem(id);
  if (old) {
    if (old.state !== "draft") throw new Error(`${id} is already ${old.state}: not replaced`);
    await mutateItem(id, (d) => { Object.assign(d, fields); d.trashedAt = null; (d.history ??= []).push({ at: Date.now(), what: `Replaced by a new draft (${broadcastId})` }); });
  } else {
    const src = test ? "Test draft (#432 checks)" : type === "monday" ? "Drafted by the Sunday 21:00 routine" : "Drafted by the Wednesday 21:00 routine";
    await createItem({ id, page: "newsletter", type, media: [], cover: null, source: src, ...fields, history: [{ at: Date.now(), what: `${src}: Resend draft ${broadcastId}` }] } as Omit<MediaItem, "id" | "rev" | "createdAt" | "updatedAt"> & { id: string });
  }
  console.log(JSON.stringify({ id, sendAt: new Date(sendAt).toISOString(), path: `/newsletter/${type}?id=${id}` }));
}

async function fill() {
  const N = await import("../../src/lib/server/newsletter");
  const api = async (method: string, p: string, body?: unknown) => {
    const r = await fetch(`https://api.resend.com${p}`, { method, headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json", "user-agent": "tradr-media/1.0" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Resend ${method} ${p}: ${r.status} ${JSON.stringify(j)}`);
    return j as { data?: { id: string; name: string }[]; id?: string };
  };
  const segs = (await api("GET", "/segments")).data ?? [];
  if (!segs.some((s) => s.name === N.ALL_SEGMENT)) { const s = await api("POST", "/segments", { name: N.ALL_SEGMENT }); console.log("made the audience", s.id); }
  for (;;) {
    await new Promise((r) => setTimeout(r, 1000));
    const s = await N.syncAllContacts(200);
    console.log(JSON.stringify(s));
    if (s.missing === 0) break;
    await new Promise((r) => setTimeout(r, 5000)); // leave room for the app's own emails
  }
}

(async () => {
  const [cmd, ...a] = process.argv.slice(2);
  if (cmd === "add") {
    const [type, dir, bid, name] = a;
    const sa = a.indexOf("--send-at");
    if (!isNewsletter(type) || !dir || !bid || !name) throw new Error("add <monday|thursday> <dir> <broadcastId> <name> [--test] [--send-at ms]");
    return add(type, dir, bid, name, a.includes("--test"), sa >= 0 ? Number(a[sa + 1]) : undefined);
  }
  if (cmd === "fill") return fill();
  if (cmd === "status") { const N = await import("../../src/lib/server/newsletter"); return console.log(JSON.stringify(await N.syncAllContacts(0))); }
  if (cmd === "job") { const N = await import("../../src/lib/server/newsletter"); return console.log(JSON.stringify(await N.newsletterJob())); }
  throw new Error("newsletter.ts add|fill|status|job");
})().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
