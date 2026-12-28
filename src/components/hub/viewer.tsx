"use client";

// The full-screen viewer (#432): big previews (carousels you swipe, videos that play, emails as they arrive, Telegram
// as Telegram shows it), the text, its time and page, and only these actions: schedule / change time / unschedule,
// mark posted / not posted, download, copy, trash. No editing.
import { usePlayback } from "@/lib/client/playback";
import { useEffect, useMemo, useRef, useState } from "react";
import { Spinner } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { useToast } from "@/components/toast";
import { Confirm, ScheduleSheet, SheetBox } from "@/components/media/reels";
import { romeAt, romeDay } from "@/lib/reels";
import { effPage } from "@/lib/pages";
import { STATE_LABEL, TYPE_ONE, POSTER_TYPES, channelOf, type HubPage } from "@/lib/hub";
import type { NewsDraft } from "@/lib/news";
import type { ItemMedia } from "@/lib/items";
import { NEWSLETTER, isNewsletter } from "@/lib/newsletter";
import { XStage, xLook } from "./xpost";
import { xLength, X_MAX } from "@/lib/x";
import { ctxOf, useActs, type G, type HubData } from "./data";
import { LAST_SLIDES_PAGE, beforeOf, canChange } from "@/lib/lastslides";
import { ChangeLast, useLastSlideActs } from "./lastslides";
import { dayLabel, dayTime, plusDays, relDay } from "./fmt";

type Props = { list: G[]; id: string; page: HubPage; now: number; drafts: NewsDraft[]; data: HubData; onMove: (id: string) => void; onClose: () => void };

export function Viewer({ list, id, page, now, drafts, data, onMove, onClose }: Props) {
  const i = Math.max(0, list.findIndex((g) => g.id === id));
  const g = list[i];
  const { actNews, actItem, actEmail } = useActs();
  const { back } = useLastSlideActs();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | "schedule" | "time" | "trash" | "approve" | "last">(null);
  const [capFor, setCapFor] = useState<string | null>(null);
  const capOpen = capFor === id;
  const c = useMemo(() => ctxOf(data, now), [data, now]);
  const schedulable = useMemo(() => drafts.filter((d) => !d.trashedAt), [drafts]);

  const go = (step: number) => { const j = i + step; if (j >= 0 && j < list.length) onMove(list[j].id); };
  useEffect(() => {
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = prev; };
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (sheet || (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA"))) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); go(1); }
      else if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); go(-1); }
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  // Swipe up/down on the stage = next/previous (left/right stays for the slides of a carousel).
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => { const p = e.touches[0]; touch.current = { x: p.clientX, y: p.clientY, t: Date.now() }; };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current; touch.current = null;
    if (!s) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - s.x, dy = p.clientY - s.y;
    if (Math.abs(dy) < 60 || Math.abs(dy) < Math.abs(dx) * 1.5 || Date.now() - s.t > 700) return;
    go(dy < 0 ? 1 : -1);
  };

  if (!g) return null;
  const news = g.kind === "news" ? g.draft! : null;
  const item = g.kind === "item" ? g.item! : null;
  // A shared carousel (#432): on range.fx its actions work on tradr__app's placement (one post, both pages).
  const ig = page.igPage && news ? effPage(news, page.igPage) : page.igPage;
  const run = async (key: string, fn: () => Promise<unknown>) => { setBusy(key); try { await fn(); } finally { setBusy(null); } };

  const lib = page.id === LAST_SLIDES_PAGE ? data.lastSlides : undefined;

  const actions = (() => {
    type A = { key: string; label: string; icon: IconName; onClick: () => void; tone?: "good" | "danger" };
    const schedule: A = { key: "schedule", label: g.state === "scheduled" ? "Change time" : "Schedule", icon: "planner", onClick: () => setSheet(news ? "schedule" : "time") };
    const unschedule: A = { key: "unschedule", label: "Unschedule", icon: "undo", onClick: () => run("unschedule", async () => {
      const ok = news ? await actNews(news, "unschedule", { page: ig }) : await actItem(item!, "unschedule");
      if (ok) toast("Unscheduled. It's a draft again.", { ms: 1800 });
    }) };
    const posted: A = { key: "posted", label: "Mark posted", icon: "posted", tone: "good", onClick: () => run("posted", async () => {
      const ok = news ? await actNews(news, "markPosted", { page: ig }) : await actItem(item!, "markPosted");
      if (ok) toast("Marked posted.", { ms: 1600 });
    }) };
    const notPosted: A = { key: "notposted", label: "Not posted", icon: "undo", onClick: () => run("notposted", async () => {
      const ok = news ? await actNews(news, "unmarkPosted", { page: ig }) : await actItem(item!, "unmarkPosted");
      if (ok) toast("Posted mark removed.", { ms: 1600 });
    }) };
    const primary: A[] = [], rest: A[] = [];
    // A routine's newsletter (#432.3/.4): only Approve (= send at its time) and Unschedule. No manual times or marks.
    const nl = !!(item && isNewsletter(item.type) && item.broadcastId);
    if (nl) {
      if (g.state === "draft" && !item!.missedAt) primary.push({ key: "approve", label: "Approve", icon: "send", tone: "good", onClick: () => setSheet("approve") });
      else if (g.state === "scheduled") primary.push({ key: "unschedule", label: "Unschedule", icon: "undo", onClick: () => run("unschedule", async () => {
        const ok = await actEmail(item!, "unschedule");
        if (ok) toast("Unscheduled: cancelled in Resend. It's a draft again.", { ms: 2500 });
      }) });
    } else if (g.state === "draft") primary.push(schedule, posted);
    else if (g.state === "scheduled" && !g.handed) { primary.push(schedule, unschedule); rest.push(posted); }
    else if (g.state === "posted" && g.markedByHand) rest.push(notPosted);
    // #626: only an unscheduled tradr__app picture draft that ends on one of our last slides.
    if (news && lib && canChange(news, lib)) {
      rest.push({ key: "last", label: "Change last slide", icon: "image", onClick: () => setSheet("last") });
      if (beforeOf(news)) rest.push({ key: "lastback", label: "Put back the one before", icon: "undo", onClick: () => run("lastback", async () => {
        const r = await back(news.id);
        if (r.error !== undefined) toast(r.error, { tone: "error" }); else toast("Last slide put back.", { ms: 1800 });
      }) });
    }
    if (g.media.length) rest.push({ key: "dl", label: g.media.length > 1 ? `Download ${g.media.length}` : "Download", icon: "download", onClick: () => run("dl", () => download(g, toast)) });
    if (g.text) rest.push({ key: "copy", label: g.type === "monday" || g.type === "thursday" ? "Copy subject" : "Copy text", icon: "copy", onClick: () => copy(g.text, toast) });
    if (!g.handed && !(nl && g.state === "scheduled")) rest.push({ key: "trash", label: "Trash", icon: "trash", tone: "danger", onClick: () => setSheet("trash") });
    return { primary, rest };
  })();

  const nlSend = item && isNewsletter(item.type) && item.broadcastId && item.sendAt ? item.sendAt : null;
  const where = g.state === "scheduled" && g.at ? `${dayTime(g.at, now)} Rome` : g.state === "posted" ? (g.at ? dayLabel(romeDay(g.at)) : "date not recorded")
    : nlSend ? (item!.missedAt ? `was for ${dayTime(nlSend, now)}` : `for ${dayTime(nlSend, now)} Rome, once approved`) : "not scheduled";
  const email = g.type === "monday" || g.type === "thursday";
  const tg = g.type === "group" || g.type === "bot" || g.type === "dms";
  const x = channelOf(g.type) === "x";

  return (
    <div className="rv hbv" role="dialog" aria-modal="true" aria-label={g.title}>
      <div className={`rv-stage hbv-stage${email ? " light" : ""}`} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {email ? <iframe key={g.id} className="hbv-mail" src={`/api/hub/email/${g.id}`} sandbox="" title={g.title} />
          : tg ? <TgBubble g={g} />
          : x ? <XStage key={g.id} g={g} look={xLook(data.items)} />
          : <Track key={g.id} media={g.media.length ? g.media : g.item?.cover ? [g.item.cover] : []} />}
        <div className="rv-top">
          <button className="rv-round" onClick={onClose} aria-label="Close"><Icon name="x" size={20} /></button>
          <span className="rv-count">{i + 1} / {list.length}</span>
          <span className="flex-1" />
          <button className="rv-round" onClick={() => go(-1)} disabled={i === 0} aria-label="Previous"><Icon name="left" size={18} /></button>
          <button className="rv-round" onClick={() => go(1)} disabled={i >= list.length - 1} aria-label="Next"><Icon name="right" size={18} /></button>
        </div>
      </div>

      <aside className="rv-panel">
        <div className="hbv-state"><span className="hb-pill" data-s={g.state}>{STATE_LABEL[g.state]}</span>{news?.original && <span className="hb-pill" style={{ background: "#2BB592", color: "#000" }}>Original</span>}<span>{where} · {page.name}</span></div>
        <div className="rv-title">{g.title}</div>
        {g.note && <div className="hbv-note">{g.note}</div>}
        {actions.primary.length > 0 && (
          <div className="rv-primary">
            {actions.primary.map((a) => (
              <button key={a.key} className="rv-big" data-tone={a.tone} disabled={busy === a.key} onClick={a.onClick}>
                {busy === a.key ? <Spinner /> : <Icon name={a.icon} size={18} />}{a.label}
              </button>
            ))}
          </div>
        )}
        <div className="rv-acts">
          {actions.rest.map((a) => (
            <button key={a.key} className="rv-act" data-tone={a.tone} disabled={busy === a.key} onClick={a.onClick}>
              {busy === a.key ? <Spinner /> : <Icon name={a.icon} size={19} />}<span>{a.label}</span>
            </button>
          ))}
        </div>
        {g.text && (
          <div className="rv-sec">
            <div className="rv-sechead"><span>{email ? "Subject" : tg ? "Text" : g.type === "tweets" ? "Tweet" : g.type === "xprofile" ? "Bio" : "Caption"}</span><button className="rg-link" onClick={() => copy(g.text, toast)}>Copy</button></div>
            <p className={`rv-caption${capOpen ? "" : " clamped"}`} onClick={() => setCapFor(id)}>{g.text}</p>
            {g.preview && <p className="rv-caption mt-2" style={{ color: "#a3a3a3" }}>{g.preview}</p>}
          </div>
        )}
        {news?.cover && <CoverPick d={news} locked={g.handed || g.state === "posted"} />}
        <div className="rv-facts">
          <div><span>Page</span>{page.name}</div>
          <div><span>Type</span>{TYPE_ONE[g.type]}{g.media.length > 1 ? ` · ${g.media.length} ${g.type === "posts" ? "slides" : x ? "files" : "frames"}` : ""}</div>
          {news && POSTER_TYPES.includes(g.type) && <div><span>Goes out</span>{news.collab?.shared ? "One shared post on tradr__app and range.fx (range.fx as collaborator), through the Mac's poster" : ig === "tradr_app" ? "Through the Mac's poster (Instagram's scheduler)" : "By the poster once this page is set up, else by hand"}</div>}
          {news?.source && (
            <div><span>Clip from</span><a href={news.source.url} target="_blank" rel="noreferrer" className="rg-link">{news.source.name}{news.source.handle ? ` (${news.source.handle})` : ""} <Icon name="ext" size={12} /></a></div>
          )}
          {news?.ref && (
            <div className="hbv-ref"><span>{news.ref.how === "exact" ? "Remake of" : "Inspired by"}</span>
              {news.ref.image && <img src={news.ref.image} alt="" />}
              {news.ref.url ? <a href={news.ref.url} target="_blank" rel="noreferrer" className="rg-link">@{news.ref.handle} <Icon name="ext" size={12} /></a> : <>@{news.ref.handle}</>}
              {news.ref.likes != null && <span className="hbv-likes">♥ {news.ref.likes.toLocaleString("en-US")}</span>}
            </div>
          )}
          {news?.original && <div><span>Made by</span>Us: an Original, not a remake</div>}
          {news && !news.ref && srcsOf(news).length > 0 && (
            <div className="hbv-srcs"><span>Sources</span>
              <span>{srcsOf(news).map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="rg-link">{s.label || hostOf(s.url)}</a>)}</span>
            </div>
          )}
          {g.type === "tweets" && <div><span>Length</span>{xLength(g.text)} of {X_MAX} characters</div>}
          {item?.source && <div><span>From</span>{item.source}</div>}
          <div><span>Added</span>{relDay(romeDay(g.createdAt), now)}</div>
        </div>
        {news?.ref && (news.ref.images?.length || news.ref.image) && <SideBySide orig={news.ref.images?.length ? news.ref.images : [news.ref.image!]} ours={g.media} handle={news.ref.handle} />}
        <p className="rv-keys">↑ ↓ next / previous · ← → slides · Esc close</p>
      </aside>

      {sheet === "schedule" && news && (
        <ScheduleSheet items={[news]} reels={schedulable} c={c} initPage={ig ?? undefined}
          act={(d, action, extra, quiet) => actNews(d, action, extra, quiet)} onClose={() => setSheet(null)} />
      )}
      {sheet === "time" && item && (
        <TimeSheet title={g.state === "scheduled" ? "Change the time" : `Schedule this ${TYPE_ONE[g.type]}`} now={now} at={g.at}
          hint={g.type === "stories" || g.type === "highlights" ? "Instagram can't schedule stories from the web: Tradr Media keeps the time and you post it from the phone, then mark it posted."
            : tg ? "Telegram sending isn't built yet: Tradr Media keeps the time and you send it, then mark it posted."
            : x ? "Nothing posts to X by itself: Tradr Media keeps the time and you post it on X, then mark it posted."
            : "Newsletter sending isn't built here yet: Tradr Media keeps the time and you send it from Resend, then mark it posted."}
          onSave={async (at) => { const ok = await actItem(item, "schedule", { at }); if (ok) { toast(`Scheduled ${dayTime(at, now)} Rome.`, { ms: 2000 }); setSheet(null); } }}
          onClose={() => setSheet(null)} />
      )}
      {sheet === "approve" && item && item.sendAt && (
        <SheetBox title={`Approve this ${NEWSLETTER[item.type as "monday" | "thursday"].name}?`} onClose={() => setSheet(null)}>
          <p className="text-[14px] muted mb-2">Approve = your OK to send this exact email. Resend sends it <b>{dayTime(item.sendAt, now)} Rome</b> to <b>{item.test ? "the test audience only" : "All contacts"}</b>.</p>
          <p className="text-[13px] muted mb-4">Until then you can Unschedule it here and nothing goes out.</p>
          <div className="flex gap-2 justify-end">
            <button className="btn" onClick={() => setSheet(null)}>Cancel</button>
            <button className="btn primary" disabled={busy === "approve"} onClick={() => run("approve", async () => {
              const ok = await actEmail(item, "approve");
              setSheet(null);
              if (ok) toast(`Approved. Scheduled for ${dayTime(item.sendAt!, now)} Rome.`, { ms: 3000 });
            })}>{busy === "approve" ? <Spinner /> : "Approve and schedule"}</button>
          </div>
        </SheetBox>
      )}
      {sheet === "last" && news && lib && <ChangeLast draft={news} lib={lib} onClose={() => setSheet(null)} />}
      {sheet === "trash" && (
        <Confirm title="Move to Trash?" body="It leaves this gallery. Restore it any time from Trash." action="Move to Trash"
          onNo={() => setSheet(null)}
          onYes={() => run("trash", async () => {
            setSheet(null);
            const ok = news ? await actNews(news, "trash") : await actItem(item!, "trash");
            if (ok) { toast("Moved to Trash.", { ms: 1600 }); if (list.length > 1) go(i < list.length - 1 ? 1 : -1); else onClose(); }
          })} />
      )}
    </div>
  );
}

/** #432.8: the original (left) next to ours (right), slide for slide. Our extra slides (the ending slide) sit next to
 *  an empty space, so it's clear they're ours only. */
function SideBySide({ orig, ours, handle }: { orig: string[]; ours: ItemMedia[]; handle: string }) {
  const rows = Math.max(orig.length, ours.length);
  return (
    <div className="rv-sec hbv-sbs">
      <div className="rv-sechead"><span>Original next to ours</span></div>
      <div className="hbv-sbs-h"><span>@{handle}</span><span>Ours</span></div>
      {Array.from({ length: rows }, (_, k) => (
        <div className="hbv-sbs-row" key={k}>
          {orig[k] ? <a href={orig[k]} target="_blank" rel="noreferrer"><img src={orig[k]} alt={`Original ${k + 1}`} loading="lazy" /></a> : <i>{k === rows - 1 ? "Our ending slide" : "Not in the original"}</i>}
          {ours[k] ? (ours[k].kind === "video" ? <i>Video</i> : <a href={ours[k].url} target="_blank" rel="noreferrer"><img src={ours[k].url} alt={`Ours ${k + 1}`} loading="lazy" /></a>) : <i>Missing</i>}
        </div>
      ))}
    </div>
  );
}

/** Sources as {label, url}; older reels stored plain links. */
const srcsOf = (d: NewsDraft) => (d.sources ?? []).map((x) => (typeof x === "string" ? { label: "", url: x as string } : x)).filter((x) => x && typeof x.url === "string" && /^https?:/.test(x.url));
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

// ---------- Media: a swipeable track of images and videos ----------

function Track({ media }: { media: ItemMedia[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(0);
  const onScroll = () => { const el = ref.current; if (el) setN(Math.round(el.scrollLeft / el.clientWidth)); };
  const to = (k: number) => { const el = ref.current; if (el) el.scrollTo({ left: k * el.clientWidth, behavior: "smooth" }); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") { e.preventDefault(); to(Math.min(media.length - 1, n + 1)); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); to(Math.max(0, n - 1)); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  if (!media.length) return <div className="hbv-none">Nothing to show yet.</div>;
  return (
    <>
      <div className="hbv-track" ref={ref} onScroll={onScroll}>
        {media.map((m, k) => (
          <div className="hbv-slide" key={m.url + k}>
            {m.kind === "video" ? <Vid src={m.url} poster={m.poster} active={k === n} /> : <img src={m.url} alt={`${k + 1}`} draggable={false} />}
          </div>
        ))}
      </div>
      {media.length > 1 && (
        <>
          <div className="hbv-dots">{media.map((_, k) => <i key={k} data-on={k === n || undefined} />)}</div>
          {n > 0 && <button className="rv-nav l" onClick={() => to(n - 1)} aria-label="Previous slide"><Icon name="left" size={22} /></button>}
          {n < media.length - 1 && <button className="rv-nav r" onClick={() => to(n + 1)} aria-label="Next slide"><Icon name="right" size={22} /></button>}
        </>
      )}
    </>
  );
}

/** A video that plays (with sound when the browser allows, else muted) while it is the slide on screen. */
function Vid({ src, poster, active }: { src: string; poster?: string | null; active: boolean }) {
  const v = useRef<HTMLVideoElement>(null);
  const play = usePlayback(src);
  useEffect(() => {
    const el = v.current;
    if (!el) return;
    if (!active) { el.pause(); return; }
    el.play().catch(() => { el.muted = true; el.play().catch(() => {}); });
  }, [active]);
  return <video ref={v} {...play} poster={poster ?? undefined} controls playsInline loop preload="metadata" />;
}

/** Telegram, the way Telegram shows a channel post: media on top, the text under it, the time in the corner. */
function TgBubble({ g }: { g: G }) {
  const m = g.media[0];
  const play = usePlayback(m?.kind === "video" ? m.url : null);
  return (
    <div className="hbv-tg">
      <div className="hbv-tg-b">
        {m && (m.kind === "video" ? <video {...play} poster={m.poster ?? undefined} controls playsInline /> : <img src={m.url} alt="" />)}
        {g.text && <p>{g.text}</p>}
        <span className="hbv-tg-t">{g.at ? new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" }).format(g.at) : ""}</span>
      </div>
    </div>
  );
}

// ---------- Time picker for things the poster doesn't schedule (stories, Telegram, email) ----------

function TimeSheet({ title, now, at, hint, onSave, onClose }: { title: string; now: number; at: number | null; hint: string; onSave: (at: number) => Promise<void>; onClose: () => void }) {
  const today = romeDay(now);
  const [day, setDay] = useState(at ? romeDay(at) : today);
  const [time, setTime] = useState(at ? new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" }).format(at) : "18:00");
  const [busy, setBusy] = useState(false);
  const days = Array.from({ length: 28 }, (_, k) => plusDays(today, k));
  const ms = /^\d\d:\d\d$/.test(time) ? romeAt(day, time) : NaN;
  const bad = !Number.isFinite(ms) || ms < now;
  return (
    <SheetBox title={title} onClose={onClose}>
      <div className="sc-label">Day</div>
      <div className="sc-days">
        {days.map((x) => (
          <button key={x} className="sc-day" aria-pressed={day === x} onClick={() => setDay(x)}>
            <b>{x === today ? "Today" : x === plusDays(today, 1) ? "Tmrw" : dayLabel(x).split(" ")[0]}</b>
            <span>{dayLabel(x).split(" ").slice(1).join(" ")}</span>
          </button>
        ))}
      </div>
      <div className="sc-label">Time <span className="faint">(Rome)</span></div>
      <div className="sc-times">
        {["09:00", "13:00", "18:00", "21:00"].map((t) => (
          <button key={t} className="sc-time" aria-pressed={time === t} onClick={() => setTime(t)}><b>{t}</b></button>
        ))}
        <label className="sc-time sc-other"><b>Other</b><input type="time" value={time} step={300} onChange={(e) => setTime(e.target.value)} aria-label="Other time" /></label>
      </div>
      {bad && <p className="sc-warn">Pick a time that is still ahead.</p>}
      <p className="sc-foot">{hint}</p>
      <button className="btn primary sc-go" disabled={bad || busy} onClick={async () => { setBusy(true); try { await onSave(ms); } finally { setBusy(false); } }}>
        {busy ? <Spinner /> : `Schedule · ${relDay(day, now)}, ${time}`}
      </button>
    </SheetBox>
  );
}

// ---------- Download and copy ----------

type Toast = ReturnType<typeof useToast>;
const isTouch = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
const safe = (s: string) => s.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 50) || "tradr";

async function download(g: G, toast: Toast) {
  try {
    const files = await Promise.all(g.media.map(async (m, k) => {
      const blob = await (await fetch(m.url)).blob();
      const ext = m.kind === "video" ? "mp4" : (m.url.match(/\.(png|jpe?g|webp)(\?|$)/i)?.[1] ?? "jpg");
      return new File([blob], `${safe(g.title)}${g.media.length > 1 ? `-${String(k + 1).padStart(2, "0")}` : ""}.${ext}`, { type: blob.type });
    }));
    if (isTouch() && typeof navigator.canShare === "function" && navigator.canShare({ files })) {
      // After a long download the phone may refuse the share sheet (the tap is too old): then save the file instead of doing nothing.
      try { await navigator.share({ files }); return; }
      catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    for (const f of files) {
      const u = URL.createObjectURL(f);
      const a = document.createElement("a");
      a.href = u; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 10_000);
    }
  } catch { toast("Couldn't download. Try again.", { tone: "error" }); }
}

async function copy(text: string, toast: Toast) {
  try { await navigator.clipboard.writeText(text); toast("Copied.", { ms: 1500 }); }
  catch { toast("Couldn't copy. Select the text instead.", { tone: "error" }); }
}

// ---------- A clip reel's cover (#432, Mohamed 6 Dec 2026): the photo in use and the other options the run saved ----------

function CoverPick({ d, locked }: { d: NewsDraft; locked: boolean }) {
  const { actNews } = useActs();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const cov = d.cover!;
  const cur = cov.options.find((o) => o.id === cov.chosen) ?? cov.options[0];
  const pick = async (id: string) => {
    if (locked || id === cov.chosen || busy) return;
    setBusy(id);
    try { if (await actNews(d, "cover", { option: id })) toast("Cover changed.", { ms: 1500 }); } finally { setBusy(null); }
  };
  return (
    <div className="rv-sec">
      <div className="rv-sechead"><span>Cover · {cov.person}</span>{cov.options.length > 1 && !locked && <span className="faint text-[12px]">Tap one to use it</span>}</div>
      <div className="hbv-cov">
        {cov.options.map((o) => (
          <button key={o.id} aria-pressed={o.id === cov.chosen} disabled={locked && o.id !== cov.chosen} onClick={() => pick(o.id)} aria-label={`Cover option: ${o.photo.credit}`}>
            <img src={o.url} alt="" loading="lazy" />
            {busy === o.id && <span className="absolute inset-0 grid place-items-center bg-black/40"><Spinner /></span>}
          </button>
        ))}
      </div>
      {cur && <p className="hbv-cov-c">Photo: {cur.photo.credit}{cur.photo.license ? ` · ${cur.photo.license}` : ""} · <a href={cur.photo.page || cur.photo.url} target="_blank" rel="noreferrer" className="rg-link">source</a>{locked ? " · already with Instagram, can't change here" : ""}</p>}
    </div>
  );
}
