// #432.5 (4 Dec 2026): pushes to Mohamed's phone (his ntfy topic, text only). Never prints the topic or a secret.
// First through Tradr Media on Vercel (/api/cron/push), then straight to ntfy from the Mac if that fails.
//   npx tsx --env-file=.env.local --conditions=react-server scripts/news/push.ts send "<title>" "<message>" [path]
//   npx tsx --env-file=.env.local --conditions=react-server scripts/news/push.ts batch <sinceMs> <slot>   after a run
//   npx tsx --env-file=.env.local --conditions=react-server scripts/news/push.ts failed <slot> "<why>"     a run failed
import { listNews, getNewsDesk } from "@/lib/server/store";

const ORIGIN = (process.env.APP_URL || "https://tradr-studio.vercel.app").replace(/\/$/, "");

export async function sendPush(title: string, message: string, path = "/") {
  const errs: string[] = [];
  const secret = process.env.CRON_SECRET;
  if (secret) {
    try {
      const r = await fetch(`${ORIGIN}/api/cron/push`, {
        method: "POST", headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: JSON.stringify({ title, message, path }), signal: AbortSignal.timeout(20_000),
      });
      if (r.ok) return "sent (Tradr Media)";
      errs.push(`Tradr Media ${r.status}`);
    } catch (e) { errs.push(`Tradr Media ${(e as Error).name}`); }
  }
  const topic = process.env.NTFY_TOPIC;
  if (!topic) throw new Error(`push not sent: ${errs.join(", ")}; no topic on the Mac`);
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(`https://ntfy.sh/${topic}`, { method: "POST", body: message, headers: { Title: title, Click: `${ORIGIN}${path}` }, signal: AbortSignal.timeout(10_000) });
      if (r.ok) return "sent (from the Mac)";
      errs.push(`ntfy ${r.status}`);
    } catch (e) { errs.push(`ntfy ${(e as Error).name}`); }
    await new Promise((res) => setTimeout(res, 5000));
  }
  throw new Error(`push not sent: ${errs.join(", ")}`);
}

const pageName = (home?: string | null) => (home === "tradr_app" ? "tradr__app" : home === "range_fx" ? "range.fx" : "tradr markets");

/** The push for one run: "N new drafts ready" + one line per draft (page + title), tap → the page with drafts. */
async function batch(since: number, slot: string) {
  const [drafts, desk] = await Promise.all([listNews(), getNewsDesk()]);
  const made = drafts.filter((d) => d.scout && d.createdAt >= since && !d.trashedAt).sort((a, b) => a.createdAt - b.createdAt);
  if (!made.length) {
    const s = (desk.lastRunAt ?? 0) >= since ? desk.lastRunSummary || "" : "";
    const why = (/skipped:\s*([\s\S]*)$/i.exec(s)?.[1] ?? s ?? "").trim().slice(0, 300) || "the run didn't say why.";
    return sendPush("No new drafts this run", `The ${slot} run made nothing. Why: ${why}`, "/tradr-markets/review");
  }
  // #432 (5 Dec): tradr__app drafts say what they are: "remake @handle" or "original".
  const what = (d: (typeof made)[number]) => d.home !== "tradr_app" ? "" : d.original ? " original" : d.ref?.handle ? ` remake @${d.ref.handle}` : "";
  const lines = made.map((d) => `${pageName(d.home)}${d.kind === "reel" ? " reel" : ""}${what(d)} · ${d.title.replace(/\s+/g, " ").slice(0, 90)}`);
  const anyMarkets = made.some((d) => (d.home ?? "tradr_social") === "tradr_social");
  return sendPush(`${made.length} new draft${made.length === 1 ? "" : "s"} ready`, lines.join("\n"), anyMarkets ? "/tradr-markets/review" : "/tradr-app/posts");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, a, b, c] = process.argv.slice(2);
  (async () => {
    if (cmd === "send") { if (!a || !b) throw new Error('send "<title>" "<message>" [path]'); return sendPush(a, b, c || "/"); }
    if (cmd === "batch") return batch(Number(a), b || "");
    if (cmd === "failed") return sendPush("News run failed", `The ${a || ""} run didn't finish: ${(b || "no reason given").slice(0, 300)}. Sara has the details in HQ.`, "/tradr-markets/review");
    throw new Error("push.ts send|batch|failed");
  })().then((r) => { console.log(r); process.exit(0); }, (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
