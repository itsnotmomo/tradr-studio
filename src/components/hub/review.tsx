"use client";

// tradr markets → To review (#432, 5 Dec 2026). Mohamed: "I don't see the old layout of the posts already made for me to
// approve and schedule." The old Studio's news board is back inside tradr markets, and opening tradr markets lands here:
// every draft the news run made, slides big, caption, sources and facts, and the one obvious action (Approve · schedule).
// Pitches keep "Make this real". The galleries (Posts, Reels) keep their 3 states: Draft · Scheduled · Posted.

import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Spinner } from "@/components/ui";
import { Icon } from "@/components/icons";
import { useToast } from "@/components/toast";
import { Carousel, DownloadVideo, Facts, TextBlock } from "@/components/media/board";
import { Confirm, ScheduleSheet } from "@/components/media/reels";
import { pageById, hrefOf } from "@/lib/hub";
import { isReel, type NewsSlide } from "@/lib/news";
import { relTime } from "@/lib/time";
import { ctxOf, reviewList, useActs, useHub, useNow, REVIEW_HREF, REVIEW_PAGE, type G, type HubData } from "./data";
import { PageHead, Pitches, TypeTabs } from "./hub";
import { dayTime } from "./fmt";

export function ReviewView() {
  return <Suspense><Review /></Suspense>;
}

function Review() {
  const page = pageById(REVIEW_PAGE)!;
  const { data, error } = useHub();
  const now = useNow(data?.now);
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get("tab") === "pitches" ? "pitches" : "review";
  const only = params.get("id");
  const list = useMemo(() => (data ? reviewList(data, now) : []), [data, now]);
  const shown = only ? list.filter((g) => g.id === only) : list;
  const pitches = (data?.pitches ?? []).filter((p) => p.status === "pitch").length;
  const desk = data?.desk;

  return (
    <div className="hb">
      <PageHead page={page} />
      <TypeTabs page={page} types={page.channels[0].types} active="review" />

      {desk?.lastRunAt ? (
        <p className="hb-facts">News run: last ran {relTime(desk.lastRunAt, now)}. Next at 08:00 and 17:00 Rome.</p>
      ) : null}

      <div className="hb-filters rvw-tabs" role="tablist" aria-label="Drafts or pitches">
        <button role="tab" aria-selected={tab === "review"} className="rg-chip" onClick={() => router.replace(REVIEW_HREF, { scroll: false })}>Drafts to review <span>{list.length}</span></button>
        <button role="tab" aria-selected={tab === "pitches"} className="rg-chip" onClick={() => router.replace(`${REVIEW_HREF}?tab=pitches`, { scroll: false })}>Pitches <span>{pitches}</span></button>
      </div>

      {error && !data && <div className="hb-empty">Couldn&apos;t load. Check the connection and pull to refresh.</div>}
      {!data && !error && <div className="hb-loading"><Spinner size={20} /></div>}

      {data && tab === "pitches" && <Pitches list={data.pitches ?? []} />}

      {data && tab === "review" && (
        <>
          {only && <p className="text-[13px] pb-3"><Link className="underline underline-offset-2" href={REVIEW_HREF}>← All drafts</Link></p>}
          {shown.length === 0 ? (
            <div className="hb-empty">
              <b>{only ? "This draft isn't waiting for review any more." : "Nothing to review."}</b>
              <span>The news run makes new drafts at 08:00 and 17:00 Rome. Scheduled and posted ones are under <Link className="rg-link" href={hrefOf(page, "posts")}>Posts</Link> and <Link className="rg-link" href={hrefOf(page, "reels")}>Reels</Link>.</span>
            </div>
          ) : (
            <div className="flex flex-col gap-5 rvw-list">
              {shown.map((g) => <ReviewCard key={g.key} g={g} data={data} now={now} />)}
            </div>
          )}
          <p className="hb-trash"><Link href={hrefOf(page, "posts")} className="rg-link">All posts</Link> · <Link href={hrefOf(page, "reels")} className="rg-link">All reels</Link> · <Link href="/trash" className="rg-link">Trash</Link></p>
        </>
      )}
    </div>
  );
}

// ---------- One draft, the old Studio way: slides big on the left (top on the phone), everything else beside it ----------

function ReviewCard({ g, data, now }: { g: G; data: HubData; now: number }) {
  const d = g.draft!;
  const { actNews } = useActs();
  const toast = useToast();
  const [mode, setMode] = useState<"view" | "changes">("view");
  const [sheet, setSheet] = useState<null | "schedule" | "trash">(null);
  const [note, setNote] = useState(d.changeNote || "");
  const [busy, setBusy] = useState<string | null>(null);
  const c = useMemo(() => ctxOf(data, now), [data, now]);
  const schedulable = useMemo(() => data.drafts.filter((x) => !x.trashedAt), [data.drafts]);
  const reel = isReel(d);
  const slides: (NewsSlide & { fixed?: boolean })[] = g.media.map((m, k) => ({ url: m.url, kind: m.kind, w: m.w ?? 1080, h: m.h ?? 1350, poster: m.poster ?? undefined, fixed: !reel && !d.noEnd && k === g.media.length - 1 && k >= d.slides.length }));
  const asked = d.status === "changes";
  const run = async (key: string, fn: () => Promise<unknown>) => { setBusy(key); try { await fn(); } finally { setBusy(null); } };
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast("Caption copied.", { ms: 1500 }); } catch { toast("Couldn't copy.", { tone: "error" }); }
  };
  const sources = (d.sources ?? []).filter((x) => x && typeof x.url === "string");

  return (
    <article className="media-card ig rvw-card" data-state={asked ? "changes" : "review"}>
      <div className="media-card-preview">
        <Carousel slides={slides} reel={reel} />
      </div>

      <div className="media-card-body">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="hb-pill" data-s="draft">{asked ? "Changes asked" : "Draft"}</span>
          {reel && <span className="media-chip">Reel</span>}
          {d.scout && <span className="media-chip">News run</span>}
          <span className="flex-1" />
          <span className="text-[12px] faint whitespace-nowrap">Drafted {relTime(d.createdAt, now)}</span>
        </div>
        <h2 className="media-title">{d.title}</h2>

        {asked && <div className="news-note"><b>Changes asked:</b> “{d.changeNote}” The next news run redoes it.</div>}
        {d.bestTime && d.bestTime.at > now && (
          <div className="media-line"><span className="muted">Best time</span> <b>{dayTime(d.bestTime.at, now)} Rome</b>{d.bestTime.why ? <span className="muted"> · {d.bestTime.why}</span> : null}</div>
        )}
        {reel && d.slides[0]?.kind === "video" && <DownloadVideo d={d} />}

        {mode === "changes" ? (
          <div className="flex flex-col gap-2">
            <textarea className="news-input" rows={3} autoFocus placeholder="What should change? e.g. shorter headline, a different photo"
              value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="news-actions">
              <button className="btn primary" disabled={!note.trim() || !!busy} onClick={() => run("changes", async () => {
                if (await actNews(d, "changes", { note })) { setMode("view"); toast("Saved. The next news run redoes it.", { ms: 2500 }); }
              })}>{busy === "changes" ? <Spinner /> : "Send note"}</button>
              <button className="btn ghost" onClick={() => setMode("view")}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="news-actions">
            <button className="btn primary" disabled={!!busy} onClick={() => setSheet("schedule")}>Approve · schedule</button>
            <button className="btn" disabled={!!busy} onClick={() => setMode("changes")}>{asked ? "Edit the note" : "Ask for changes"}</button>
            <button className="btn ghost" disabled={!!busy} onClick={() => run("posted", async () => {
              if (await actNews(d, "markPosted", { page: REVIEW_PAGE })) toast("Marked posted. It's under Posted now.", { ms: 2000 });
            })}>{busy === "posted" ? <Spinner /> : "Posted by hand"}</button>
            <button className="btn ghost danger" disabled={!!busy} onClick={() => setSheet("trash")}>Trash</button>
          </div>
        )}

        <TextBlock label="Caption" text={d.caption} onCopy={() => copy(d.caption)} />

        <details className="media-details">
          <summary>Sources and facts · {sources.length}</summary>
          <div className="flex flex-col gap-3 pt-2">
            {((d.confirmed?.length ?? 0) > 0 || (d.reported?.length ?? 0) > 0) && (
              <div className="grid gap-3 sm:grid-cols-2">
                {d.confirmed?.length > 0 && <Facts label="Confirmed" tone="var(--s-posted)" items={d.confirmed} />}
                {d.reported?.length > 0 && <Facts label="Reported, not confirmed" tone="var(--s-ready)" items={d.reported} />}
              </div>
            )}
            <ul className="flex flex-col gap-1">
              {sources.map((x) => (
                <li key={x.url} className="min-w-0"><a href={x.url} target="_blank" rel="noreferrer" className="news-src"><Icon name="ext" size={13} /> <span className="truncate">{x.label || x.url}</span></a></li>
              ))}
            </ul>
            {d.source && <div className="text-[12.5px] muted">Clip from <a href={d.source.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{d.source.name}{d.source.handle ? ` (${d.source.handle})` : ""}</a></div>}
            {(d.photos ?? []).length > 0 && (
              <ul className="flex flex-col gap-1 text-[12.5px] muted">
                {d.photos.map((p, i) => (
                  <li key={i} className="break-words"><span className="text-[var(--ink)]">{p.what}:</span> {p.credit}{p.license ? ` · ${p.license}` : ""} <a href={p.page || p.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">source</a></li>
                ))}
              </ul>
            )}
          </div>
        </details>
      </div>

      {sheet === "schedule" && (
        <ScheduleSheet items={[d]} reels={schedulable} c={c} initPage={REVIEW_PAGE}
          act={(x, action, extra, quiet) => actNews(x, action, extra, quiet)} onClose={() => setSheet(null)} />
      )}
      {sheet === "trash" && (
        <Confirm title="Move to Trash?" body="It leaves To review. Restore it any time from Trash." action="Move to Trash"
          onNo={() => setSheet(null)}
          onYes={() => run("trash", async () => {
            setSheet(null);
            if (await actNews(d, "trash")) toast("Moved to Trash.", { ms: 1600 });
          })} />
      )}
    </article>
  );
}
