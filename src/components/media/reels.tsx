"use client";

// Tradr Media v2 (1 Dec 2026, #377, Mohamed: "a proper viewer, a proper organiser" for reels, phone and desktop).
// - Reels: a gallery of 9:16 covers, newest first, filtered by where each reel stands (To review, Kept, Scheduled,
//   Posted, Rejected, Trash). Tap = full-screen viewer; Select = act on several at once.
// - The viewer plays with sound; swipe (phone) or arrow keys (desktop) to the next; every action is right there.
// - Schedule: a day + time picker (Rome), and a day-by-day calendar with the free default times to fill.
// Scheduling writes the same `plan` as before, so the Mac's poster hands the reel to Instagram's scheduler 2 h before
// its time, unchanged. Delete = Trash (Restore); only "Delete forever" in the Trash removes a draft, after a confirm.
// Taps only, no drag and drop (it failed on his iPhone). Data: useNews (on opening, on coming back, every 2 minutes).

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Spinner } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { useToast } from "@/components/toast";
import { api } from "@/lib/client/api";
import { isReel, type NewsDesk, type NewsDraft, type ReelPage } from "@/lib/news";
import {
  BUCKETS, BUCKET_LABEL, PLAN_MIN_LEAD_MS, RELEASE_LEAD_MS, bucketOf, creditOf, nextFreeSlots, romeAt, romeDay,
  takenTimes, type Bucket,
} from "@/lib/reels";
import { LEGACY_PAGE, byHand, effPage, handedOver, liveAtOn, pageReady, pagesOf, pageTimes, placeState, placementOn } from "@/lib/pages";
import { CAROUSEL_PAGES, SHARED_PAGE, dailySlots } from "@/lib/daily";
import { addDays, parseYmd, ymd } from "@/lib/time";
import { useNews, type Data } from "./board";

const KEY = "/api/news";
const ROME = "Europe/Rome";
const WHEN = new Intl.DateTimeFormat("en-GB", { timeZone: ROME, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: ROME, hour: "2-digit", minute: "2-digit" });
const SHORT = new Intl.DateTimeFormat("en-GB", { timeZone: ROME, weekday: "short", hour: "2-digit", minute: "2-digit" });
const DAY_FMT = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const DAY_LONG = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const dayLabel = (day: string) => DAY_FMT.format(new Date(`${day}T12:00:00Z`));
const plusDays = (day: string, n: number) => ymd(addDays(parseYmd(day), n));
const when = (ms: number) => `${WHEN.format(ms)} Rome`;
/** "Today", "Tomorrow" or "Thu 3 Dec". */
function relDay(day: string, now: number) {
  const today = romeDay(now);
  if (day === today) return "Today";
  if (day === plusDays(today, 1)) return "Tomorrow";
  return dayLabel(day);
}
const dur = (s?: number | null) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");
const fileName = (d: NewsDraft) => `${(d.title || "reel").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "reel"}.mp4`;
const videoOf = (d: NewsDraft) => d.slides[0]?.url ?? null;
const coverOf = (d: NewsDraft) => d.slides[0]?.poster ?? (d.slides[0]?.kind === "image" ? d.slides[0].url : null);
const isTouch = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

/** The page ids, in the order Settings gives them. */
export type Ctx = { pages: ReelPage[]; ids: string[]; desk: NewsDesk; now: number };
const pageOf = (c: Ctx, id: string) => c.pages.find((p) => p.id === id);
/** "Tradr App" → "TA", "range.fx" → "RF". */
const initials = (name: string) => (name.split(/[\s._\-]+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2) || "?").toUpperCase();

/** Where a reel stands: on one page, or (no page) anywhere. */
const bucketIn = (c: Ctx, d: NewsDraft, page: string | null) => bucketOf(d, c.now, page ?? undefined, c.ids);
/** The soonest time a reel goes live (on a page, or on any page) that is still ahead; null if none. */
function nextLive(c: Ctx, d: NewsDraft, page: string | null) {
  let best: number | null = null;
  for (const id of page ? [page] : c.ids) {
    if (placeState(d, id, c.now) !== "scheduled") continue;
    const at = liveAtOn(d, id);
    if (at != null && (best == null || at < best)) best = at;
  }
  return best;
}

/** Sort inside a filter: Scheduled = soonest first; everything else = newest first. */
function sortFor(c: Ctx, b: Bucket | "all" | "unused", list: NewsDraft[], page: string | null) {
  if (b === "scheduled") return [...list].sort((x, y) => (nextLive(c, x, page) ?? 0) - (nextLive(c, y, page) ?? 0));
  if (b === "trash") return [...list].sort((x, y) => (y.trashedAt ?? 0) - (x.trashedAt ?? 0));
  return [...list].sort((x, y) => y.createdAt - x.createdAt);
}

/** The words on a reel's status pill. */
function pillText(c: Ctx, d: NewsDraft, b: Bucket, page: string | null) {
  if (b === "scheduled") { const at = nextLive(c, d, page); return at ? SHORT.format(at) : "Scheduled"; }
  if (b === "review" && d.status === "changes") return "Changes asked";
  if (b === "kept" && c.ids.some((id) => placeState(d, id, c.now) === "failed")) return "Post failed";
  return BUCKET_LABEL[b];
}

/** One line on one page's placement, in words. */
function placeLine(c: Ctx, d: NewsDraft, page: ReelPage): string {
  const st = placeState(d, page.id, c.now);
  const pl = placementOn(d, page.id);
  const p = pl.post;
  if (st === "posted") return p?.igScheduledAt ? `Went live ${when(p.igAt)}.` : `Marked posted${pl.postedAt ? ` ${dayLabel(romeDay(pl.postedAt))}` : ""}.`;
  if (st === "failed") return `Posting failed: ${p?.error ?? "unknown error"}. Schedule it again, or post it by hand.`;
  if (st === "scheduled") {
    if (p && (p.state === "queued" || p.state === "running")) return `Being handed to Instagram now · goes live ${when(p.igAt)}.`;
    if (p) return `On Instagram's schedule · goes live ${when(p.igAt)}. To change it, use Instagram (Scheduled content).`;
    if (pl.plan) {
      if (byHand(pl, page)) return pl.plan.at <= c.now ? `Post it by hand now (${when(pl.plan.at)}).` : `Post by hand ${when(pl.plan.at)}. ${page.handle ? "The poster isn't set up for this page yet." : "This page has no handle yet."}`;
      const handoff = pl.plan.at - RELEASE_LEAD_MS;
      return `Goes live ${when(pl.plan.at)}. Handed to Instagram ${handoff > c.now ? `at ${TIME.format(handoff)}` : "within a minute"}; until then you can change it.`;
    }
    return "Scheduled.";
  }
  return "Not scheduled here.";
}

/** One line on where a reel stands, in words. */
function statusLine(c: Ctx, d: NewsDraft, b: Bucket) {
  switch (b) {
    case "review": return d.status === "changes" ? `Changes asked: “${d.changeNote}”` : "Waiting for your review.";
    case "kept":
      if (d.placed) return `Placed on ${dayLabel(d.placed.day)} (old planner), not scheduled.`;
      return "Kept. Not scheduled yet.";
    case "scheduled": return "Scheduled. Each page is listed below.";
    case "posted": return "Posted. Each page is listed below.";
    case "rejected": return "Rejected. Restore puts it back in To review.";
    case "trash": return `In the Trash since ${dayLabel(romeDay(d.trashedAt ?? c.now))}. Restore brings it back.`;
  }
}

// ---------- Data and actions ----------

export type ActFn = (d: NewsDraft, action: string, extra?: Record<string, unknown>, quiet?: boolean) => Promise<NewsDraft | null>;

function useReelsData() {
  const { data, error, mutate } = useNews();
  const toast = useToast();
  const [clock, setClock] = useState(0);
  useEffect(() => { const t = setInterval(() => setClock(Date.now()), 60e3); return () => clearInterval(t); }, []);
  const now = Math.max(data?.now ?? 0, clock);
  const reels = useMemo(() => (data?.drafts ?? []).filter(isReel), [data]);
  const desk = data?.desk;
  const c: Ctx = useMemo(() => {
    const pages = pagesOf(desk);
    return { pages, ids: pages.map((p) => p.id), desk: (desk ?? {}) as NewsDesk, now };
  }, [desk, now]);

  const act: ActFn = useCallback(async (d, action, extra, quiet) => {
    try {
      const next = await api<NewsDraft>(`${KEY}/${d.id}`, { method: "POST", body: { action, ...extra } });
      await mutate((x) => x && { ...x, drafts: x.drafts.map((y) => (y.id === d.id ? next : y)) }, { revalidate: false });
      return next;
    } catch (e) {
      if (!quiet) toast(`${d.title}: ${(e as Error).message}`, { tone: "error" });
      await mutate();
      return null;
    }
  }, [mutate, toast]);

  const forget = useCallback(async (d: NewsDraft) => {
    try {
      await api(`${KEY}/${d.id}`, { method: "DELETE" });
      await mutate((x) => x && { ...x, drafts: x.drafts.filter((y) => y.id !== d.id) }, { revalidate: false });
      return true;
    } catch (e) { toast((e as Error).message, { tone: "error" }); return false; }
  }, [mutate, toast]);

  /** A page's two default times (@tradr__app's are the old "reelSlots", so its scheduled reels keep following them). */
  const setTimes = useCallback(async (page: ReelPage, times: string[]) => {
    try {
      const body = page.id === LEGACY_PAGE ? { action: "reelSlots", times }
        : { action: "pages", pages: c.pages.map((p) => ({ id: p.id, name: p.name, handle: p.handle, color: p.color, times: p.id === page.id ? times : p.times })) };
      const next = await api<Data["desk"]>("/api/news/desk", { method: "POST", body });
      await mutate((x) => x && { ...x, desk: next }, { revalidate: true });
      toast(`${page.name}: default times ${times.join(" and ")} Rome.`, { ms: 2200 });
    } catch (e) { toast((e as Error).message, { tone: "error" }); }
  }, [mutate, toast, c.pages]);

  return { data, error, reels, now, c, act, forget, setTimes };
}

// ---------- Downloads and copying ----------

const fileCache = new Map<string, File>();
async function fileFor(d: NewsDraft) {
  const url = videoOf(d)!;
  let f = fileCache.get(url);
  if (!f) {
    const blob = await (await fetch(url)).blob();
    f = new File([blob], fileName(d), { type: "video/mp4" });
    if (fileCache.size >= 6) fileCache.delete(fileCache.keys().next().value!);
    fileCache.set(url, f);
  }
  return f;
}
function anchorDownload(href: string, name: string) {
  const a = document.createElement("a");
  a.href = href; a.download = name; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
}
const captionsText = (list: NewsDraft[]) => list.map((d) => (list.length > 1 ? `${d.title}\n\n${d.caption}` : d.caption)).join("\n\n————————\n\n");

/** Phone: the share sheet ("Save N Videos" puts them in Photos). Desktop: plain downloads, plus captions.txt for several. */
function useDownload() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (list: NewsDraft[]) => {
    const items = list.filter((d) => videoOf(d));
    if (!items.length) return;
    if (isTouch() && typeof navigator.canShare === "function") {
      setBusy(true);
      try {
        const files = await Promise.all(items.map(fileFor));
        if (!navigator.canShare({ files })) throw new Error("noshare");
        await navigator.share({ files });
      } catch (e) {
        const n = (e as Error).name;
        if (n === "NotAllowedError") toast(`Ready. Tap Download again to save ${items.length === 1 ? "it" : "them"}.`, { ms: 4000 });
        else if (n !== "AbortError") { for (const d of items) anchorDownload(`${videoOf(d)}?download=1`, fileName(d)); }
      } finally { setBusy(false); }
      return;
    }
    // Desktop: fetched first so each file is saved under the reel's name (the storage name is a code).
    setBusy(true);
    toast(items.length === 1 ? "Downloading the video." : `Downloading ${items.length} videos and captions.txt.`, { ms: 2500 });
    try {
      for (const d of items) {
        try {
          const url = URL.createObjectURL(await fileFor(d));
          anchorDownload(url, fileName(d));
          setTimeout(() => URL.revokeObjectURL(url), 60e3);
        } catch { anchorDownload(`${videoOf(d)}?download=1`, fileName(d)); }
      }
      if (items.length > 1) {
        const url = URL.createObjectURL(new Blob([captionsText(items)], { type: "text/plain" }));
        anchorDownload(url, "captions.txt"); setTimeout(() => URL.revokeObjectURL(url), 60e3);
      }
    } finally { setBusy(false); }
  };
  return { run, busy };
}

function useCopy() {
  const toast = useToast();
  return async (list: NewsDraft[]) => {
    try {
      await navigator.clipboard.writeText(captionsText(list));
      toast(list.length === 1 ? "Caption copied." : `${list.length} captions copied.`, { ms: 1800 });
    } catch { toast("Couldn't copy. Select the caption text instead.", { tone: "error" }); }
  };
}

// ---------- Pages: the switcher, the small badges, and the reminder ----------

const PAGE_KEY = "media:reels-page";
/** The page the gallery and the Schedule are showing (null = all pages), kept on this device. */
function usePage(c: Ctx, ready: boolean): [string | null, (p: string | null) => void] {
  const [p, setP] = useState<string | null | undefined>(undefined);
  // Read only once data is there, which is only ever in the browser (no server/browser mismatch).
  const saved = ready ? (() => { try { return localStorage.getItem(PAGE_KEY); } catch { return null; } })() : null;
  const cur = p !== undefined ? p : (saved && c.ids.includes(saved) ? saved : null);
  const set = (x: string | null) => { setP(x); try { localStorage.setItem(PAGE_KEY, x ?? ""); } catch { /* fine */ } };
  return [cur && c.ids.includes(cur) ? cur : null, set];
}

function PageBar({ c, page, onPage, label = "Page" }: { c: Ctx; page: string | null; onPage: (p: string | null) => void; label?: string }) {
  return (
    <div className="pg-bar" role="tablist" aria-label={label}>
      <button role="tab" className="pg-tab" aria-selected={page === null} onClick={() => onPage(null)}>All pages</button>
      {c.pages.map((p) => (
        <button key={p.id} role="tab" className="pg-tab" aria-selected={page === p.id} onClick={() => onPage(p.id)} style={{ "--pc": p.color } as React.CSSProperties}>
          <i className="pg-dot" />{p.name}
        </button>
      ))}
    </div>
  );
}

/** Small round badges on a reel: one per page it's scheduled, posted or failed on (full colour = scheduled, ring + tick = posted). */
function Badges({ c, d, size = "sm" }: { c: Ctx; d: NewsDraft; size?: "sm" | "lg" }) {
  const marks = c.pages.map((p) => ({ p, st: placeState(d, p.id, c.now) })).filter((x) => x.st !== "none");
  if (!marks.length) return null;
  return (
    <span className={`pg-badges ${size}`}>
      {marks.map(({ p, st }) => (
        <span key={p.id} className="pg-badge" data-st={st} style={{ "--pc": p.color } as React.CSSProperties}
          title={`${p.name}: ${st === "scheduled" ? `scheduled ${liveAtOn(d, p.id) ? SHORT.format(liveAtOn(d, p.id)!) : ""}` : st === "posted" ? "posted" : "posting failed"}`}>
          {size === "lg" ? p.name : initials(p.name)}{st === "posted" ? " ✓" : ""}
        </span>
      ))}
    </span>
  );
}

/** Post by hand: reels scheduled on a page the poster isn't set up for, close to their time (or past it). */
function HandDue({ c, reels, act, onOpen }: { c: Ctx; reels: NewsDraft[]; act: ActFn; onOpen: (d: NewsDraft) => void }) {
  const dl = useDownload();
  const copy = useCopy();
  const toast = useToast();
  const due = useMemo(() => {
    const out: { d: NewsDraft; p: ReelPage; at: number }[] = [];
    for (const d of reels) {
      if (d.trashedAt) continue;
      for (const p of c.pages) {
        const pl = placementOn(d, p.id);
        if (pl.plan && byHand(pl, p) && placeState(d, p.id, c.now) === "scheduled" && pl.plan.at - c.now < 60 * 60e3) out.push({ d, p, at: pl.plan.at });
      }
    }
    return out.sort((a, b) => a.at - b.at);
  }, [reels, c]);
  if (!due.length) return null;
  return (
    <div className="pg-due" role="region" aria-label="Post by hand">
      <b>Post by hand</b>
      {due.map(({ d, p, at }) => (
        <div key={`${d.id}@${p.id}`} className="pg-due-row" style={{ "--pc": p.color } as React.CSSProperties}>
          <button className="pg-due-t" onClick={() => onOpen(d)}><i className="pg-dot" />{p.name} · {TIME.format(at)} · {d.title}<small>{at <= c.now ? "Now" : `At ${TIME.format(at)} Rome`}</small></button>
          <button className="btn sm" onClick={() => dl.run([d])}>{dl.busy ? "…" : "Download"}</button>
          <button className="btn sm" onClick={() => copy([d])}>Copy caption</button>
          <button className="btn sm primary" onClick={async () => { if (await act(d, "markPosted", { page: p.id })) toast(`Marked posted on ${p.name}.`, { ms: 2000 }); }}>I posted it</button>
        </div>
      ))}
    </div>
  );
}

// ---------- The gallery ----------

export function Reels() {
  return <Suspense><Gallery /></Suspense>;
}

type Filter = Bucket | "all" | "unused";
const FILTER_KEY = "media:reels-filter";
function savedFilter(): Filter | null {
  try {
    const x = localStorage.getItem(FILTER_KEY);
    return x && (x === "all" || x === "unused" || BUCKETS.some((b) => b.key === x)) ? (x as Filter) : null;
  } catch { return null; }
}

function Gallery() {
  const { data, error, reels, now, c, act, forget } = useReelsData();
  const toast = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const [page, setPage] = usePage(c, !!data);
  const pageCfg = page ? pageOf(c, page) ?? null : null;
  const [filter, setFilterState] = useState<Filter | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [viewer, setViewer] = useState<{ ids: string[]; id: string } | null>(null);
  const [scheduling, setScheduling] = useState<{ items: NewsDraft[]; page?: string } | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState<NewsDraft[] | null>(null);
  const dl = useDownload();
  const copy = useCopy();

  const buckets = useMemo(() => {
    const m = new Map<string, Bucket>();
    for (const d of reels) m.set(d.id, bucketIn(c, d, page));
    return m;
  }, [reels, c, page]);
  const counts = useMemo(() => {
    const k: Record<Filter, number> = { all: 0, review: 0, kept: 0, scheduled: 0, posted: 0, rejected: 0, trash: 0, unused: 0 };
    for (const b of buckets.values()) { k[b]++; if (b !== "trash") k.all++; if (b === "review" || b === "kept") k.unused++; }
    return k;
  }, [buckets]);

  // First visit: To review when something waits, else All. After that, the last filter used on this device.
  // (Read only once data is there, which is only ever in the browser.)
  const saved = data ? savedFilter() : null;
  const wanted: Filter = filter ?? saved ?? (counts.review > 0 ? "review" : "all");
  const f: Filter = wanted === "unused" && !page ? "all" : wanted;
  const setFilter = (x: Filter) => {
    setFilterState(x); setSel([]);
    try { localStorage.setItem(FILTER_KEY, x); } catch { /* fine */ }
  };
  const choosePage = (p: string | null) => { setPage(p); setSel([]); };

  const list = useMemo(() => sortFor(c, f, reels.filter((d) => {
    const b = buckets.get(d.id);
    return f === "all" ? b !== "trash" : f === "unused" ? b === "review" || b === "kept" : b === f;
  }), page), [reels, buckets, f, c, page]);
  const byId = useMemo(() => new Map(reels.map((d) => [d.id, d])), [reels]);

  // Old links (ntfy pushes, the previous screen) open a reel with ?id=.
  const linked = params.get("id");
  const [dismissed, setDismissed] = useState<string | null>(null);
  const view = viewer ?? (linked && linked !== dismissed && byId.has(linked)
    ? { ids: list.some((d) => d.id === linked) ? list.map((d) => d.id) : [linked], id: linked } : null);
  const closeViewer = () => {
    setViewer(null);
    if (linked) { setDismissed(linked); router.replace("/reels", { scroll: false }); }
  };

  const selected = sel.map((id) => byId.get(id)).filter(Boolean) as NewsDraft[];
  const toggle = (d: NewsDraft) => setSel((s) => (s.includes(d.id) ? s.filter((x) => x !== d.id) : [...s, d.id]));
  const stopSelect = () => { setSelecting(false); setSel([]); };
  const open = (d: NewsDraft, e?: React.MouseEvent) => {
    if (selecting) return toggle(d);
    if (e && (e.metaKey || e.ctrlKey || e.shiftKey)) { setSelecting(true); return toggle(d); }
    setViewer({ ids: list.map((x) => x.id), id: d.id });
  };

  const bulk = async (action: string, done: string, items = selected) => {
    let ok = 0;
    for (const d of items) if (await act(d, action)) ok++;
    if (ok) toast(`${ok} ${done}.`, { ms: 2200 });
    stopSelect();
  };
  const trash = async (items: NewsDraft[]) => {
    const moved: NewsDraft[] = [];
    for (const d of items) if (await act(d, "trash")) moved.push(d);
    if (moved.length) toast(moved.length === 1 ? "Moved to Trash." : `${moved.length} moved to Trash.`, {
      ms: 6000, action: { label: "Undo", fn: () => { void Promise.all(moved.map((d) => act(d, "restore"))); } },
    });
    stopSelect();
  };

  const nextUp = useMemo(() => reels.map((d) => ({ d, at: nextLive(c, d, page) ?? 0 })).filter((x) => x.at > now).sort((a, b) => a.at - b.at)[0], [reels, c, page, now]);
  const chips: { key: Filter; label: string }[] = [
    ...BUCKETS.slice(0, 2), ...(page ? [{ key: "unused" as const, label: `Not on ${pageCfg?.name ?? ""}` }] : []),
    ...BUCKETS.slice(2, 5), { key: "all" as const, label: "All" }, BUCKETS[5],
  ];

  return (
    <div className="rg mx-auto w-full max-w-[1680px] px-3 md:px-8 pt-4 md:pt-8 pb-28">
      <header className="rg-head">
        <div className="flex-1 min-w-0">
          <h1 className="serif text-[30px] md:text-[34px] leading-none">Reels</h1>
          <p className="text-[12.5px] muted mt-1 truncate">
            {pageCfg ? `${pageCfg.name}${pageCfg.handle ? ` · @${pageCfg.handle}` : ""}` : `${c.pages.length} pages`}{counts.review ? ` · ${counts.review} to review` : ""}{nextUp ? ` · next live ${when(nextUp.at)}` : ""}
          </p>
        </div>
        {data && (selecting
          ? <button className="btn" onClick={stopSelect}>Done</button>
          : <button className="btn" onClick={() => setSelecting(true)} disabled={!list.length}>Select</button>)}
      </header>

      <div className="rg-sticky">
        <PageBar c={c} page={page} onPage={choosePage} />
        <div className="rg-filters" role="tablist" aria-label="Show">
          {chips.map((b) => (
            <button key={b.key} role="tab" aria-selected={f === b.key} className="rg-chip" data-b={b.key} onClick={() => setFilter(b.key)}>
              {b.key === "trash" && <Icon name="trash" size={13} />}{b.label}<span>{counts[b.key]}</span>
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-[13px] text-[var(--danger)] py-6">{error.message}</p>}
      {!data && !error && <div className="py-24 flex justify-center muted"><Spinner size={20} /></div>}

      {data && <HandDue c={c} reels={reels} act={act} onOpen={(d) => setViewer({ ids: [d.id], id: d.id })} />}

      {data && selecting && (
        <div className="rg-selhint">
          <span className="flex-1">{sel.length ? `${sel.length} selected` : "Tap reels to select them"}</span>
          {sel.length < list.length
            ? <button className="rg-link" onClick={() => setSel(list.map((d) => d.id))}>Select all {list.length}</button>
            : <button className="rg-link" onClick={() => setSel([])}>Clear</button>}
        </div>
      )}

      {data && f === "trash" && list.length > 0 && !selecting && (
        <div className="rg-trashbar">
          <span className="flex-1">Reels here are kept until you empty the Trash.</span>
          <button className="btn sm danger" onClick={() => setConfirmEmpty(list)}>Empty Trash</button>
        </div>
      )}

      {data && (list.length === 0
        ? <div className="media-empty mt-4">{f === "unused" ? `Every reel is already on ${pageCfg?.name ?? "this page"}.` : EMPTY[f]}</div>
        : (
          <div className="rg-grid">
            {list.map((d) => (
              <Tile key={d.id} c={c} d={d} b={buckets.get(d.id)!} page={page} selecting={selecting} selected={sel.includes(d.id)} onTap={open} />
            ))}
          </div>
        ))}

      {selecting && sel.length > 0 && (
        <div className="rg-bar" role="toolbar" aria-label="Selected reels">
          <span className="rg-bar-n">{sel.length}</span>
          {f === "trash" ? (
            <>
              <BarBtn icon="undo" label="Restore" onClick={() => bulk("restore", "restored")} />
              <BarBtn icon="trash" label="Delete forever" tone="danger" onClick={() => setConfirmEmpty(selected)} />
            </>
          ) : (
            <>
              {selected.some((d) => buckets.get(d.id) === "review") && <BarBtn icon="check" label="Keep" onClick={() => bulk("keep", "kept", selected.filter((d) => buckets.get(d.id) === "review"))} />}
              {selected.some((d) => buckets.get(d.id) === "rejected") && <BarBtn icon="undo" label="Restore" onClick={() => bulk("restore", "restored", selected.filter((d) => buckets.get(d.id) === "rejected"))} />}
              <BarBtn icon="planner" label="Schedule" onClick={() => {
                const ok = selected.filter((d) => !["rejected", "trash"].includes(bucketOf(d, now)));
                if (!ok.length) toast("None of these can be scheduled here.", { ms: 2500 });
                else setScheduling({ items: ok, page: page ?? undefined });
              }} />
              <BarBtn icon="download" label={dl.busy ? "Preparing…" : "Download"} onClick={() => dl.run(selected)} />
              <BarBtn icon="copy" label="Captions" onClick={() => copy(selected)} />
              <BarBtn icon="trash" label="Trash" tone="danger" onClick={() => trash(selected)} />
            </>
          )}
        </div>
      )}

      {view && (
        <Viewer ids={view.ids} id={view.id} byId={byId} c={c} act={act}
          onMove={(id) => setViewer({ ids: view.ids, id })} onClose={closeViewer}
          onSchedule={(d, p) => setScheduling({ items: [d], page: p })} onForget={(d) => setConfirmEmpty([d])} onTrash={(d) => trash([d])} />
      )}

      {scheduling && <ScheduleSheet items={scheduling.items} initPage={scheduling.page} reels={reels} c={c} act={act} onClose={(ok) => { setScheduling(null); if (ok) stopSelect(); }} />}

      {confirmEmpty && (
        <Confirm title={confirmEmpty.length === 1 ? "Delete this reel forever?" : `Delete ${confirmEmpty.length} reels forever?`}
          body="They leave Tradr Media for good. This can't be undone." action="Delete forever"
          onNo={() => setConfirmEmpty(null)}
          onYes={async () => {
            const items = confirmEmpty; setConfirmEmpty(null);
            let n = 0; for (const d of items) if (await forget(d)) n++;
            if (n) toast(n === 1 ? "Deleted forever." : `${n} deleted forever.`, { ms: 2200 });
            if (view && items.some((d) => d.id === view.id)) closeViewer();
            stopSelect();
          }} />
      )}
    </div>
  );
}

const EMPTY: Record<Filter, string> = {
  review: "Nothing to review. New reels land here.",
  kept: "No kept reels waiting. Keep one from To review.",
  scheduled: "Nothing scheduled.",
  posted: "Nothing posted yet.",
  rejected: "No rejected reels.",
  trash: "The Trash is empty.",
  all: "No reels yet.",
  unused: "Nothing here.",
};

function BarBtn({ icon, label, onClick, tone }: { icon: IconName | "check"; label: string; onClick: () => void; tone?: "danger" }) {
  return (
    <button className="rg-barbtn" data-tone={tone} onClick={onClick}>
      {icon === "check" ? <Check /> : <Icon name={icon} size={19} />}<span>{label}</span>
    </button>
  );
}
const Check = ({ size = 19 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);

function Tile({ c, d, b, page, selecting, selected, onTap }: { c: Ctx; d: NewsDraft; b: Bucket; page: string | null; selecting: boolean; selected: boolean; onTap: (d: NewsDraft, e: React.MouseEvent) => void }) {
  const cover = coverOf(d);
  return (
    <button type="button" className="rg-tile" data-sel={selected || undefined} aria-pressed={selecting ? selected : undefined} aria-label={`${d.title}, ${pillText(c, d, b, page)}`} onClick={(e) => onTap(d, e)}>
      {cover ? <img src={cover} alt="" loading="lazy" decoding="async" draggable={false} /> : <span className="rg-nocover"><Icon name="reels" size={22} /></span>}
      <span className="rg-pill" data-b={b}>{pillText(c, d, b, page)}</span>
      {selecting && <span className="rg-check" data-on={selected || undefined}>{selected && <Check size={15} />}</span>}
      {!selecting && <Badges c={c} d={d} />}
      <span className="rg-foot">
        <span className="rg-title">{d.title}</span>
        {d.slides[0]?.duration ? <span className="rg-dur">{dur(d.slides[0].duration)}</span> : null}
      </span>
    </button>
  );
}

// ---------- The full-screen viewer ----------

function Viewer({ ids, id, byId, c, act, onMove, onClose, onSchedule, onForget, onTrash }: {
  ids: string[]; id: string; byId: Map<string, NewsDraft>; c: Ctx; act: ActFn; onMove: (id: string) => void; onClose: () => void;
  onSchedule: (d: NewsDraft, page?: string) => void; onForget: (d: NewsDraft) => void; onTrash: (d: NewsDraft) => void;
}) {
  const toast = useToast();
  const dl = useDownload();
  const copy = useCopy();
  const live = ids.filter((x) => byId.has(x));
  const i = Math.max(0, live.indexOf(id));
  const d = byId.get(id) ?? byId.get(live[i]) ?? null;
  const vref = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const [capOpen, setCapOpen] = useState(false);
  const mutedRef = useRef(false);

  const go = (step: number) => {
    const j = i + step;
    if (j >= 0 && j < live.length) onMove(live[j]);
  };

  // Play with sound; if the browser refuses (no tap yet), play muted and show the sound button.
  useEffect(() => {
    const v = vref.current;
    if (!v) return;
    setProgress(0); setNoteOpen(false); setCapOpen(false);
    v.muted = mutedRef.current;
    v.play().then(() => setPaused(false)).catch(() => {
      v.muted = true; mutedRef.current = true; setMuted(true);
      v.play().then(() => setPaused(false)).catch(() => setPaused(true));
    });
  }, [d?.id]);

  // No page scrolling behind the viewer.
  useEffect(() => {
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = prev; };
  }, []);

  const togglePlay = () => { const v = vref.current; if (!v) return; if (v.paused) { void v.play(); setPaused(false); } else { v.pause(); setPaused(true); } };
  const toggleMute = () => { const v = vref.current; if (!v) return; v.muted = !v.muted; mutedRef.current = v.muted; setMuted(v.muted); if (v.paused) { void v.play(); setPaused(false); } };

  const b = d ? bucketOf(d, c.now, undefined, c.ids) : "review";
  const run = async (key: string, fn: () => Promise<unknown>) => { setBusy(key); try { await fn(); } finally { setBusy(null); } };
  /** After a review decision, go on to the next reel in the list (the daily check in one pass). */
  const decide = (key: string, action: string, msg: string) => run(key, async () => {
    if (!d) return;
    if (await act(d, action)) { toast(msg, { ms: 1600 }); if (i < live.length - 1) go(1); }
  });

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); go(1); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); go(-1); }
      else if (e.key === "Escape") onClose();
      else if (e.key === " ") { e.preventDefault(); togglePlay(); }
      else if (e.key === "m") toggleMute();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  // Swipe: left/up = next, right/down = previous.
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => { const p = e.touches[0]; touch.current = { x: p.clientX, y: p.clientY, t: Date.now() }; };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current; touch.current = null;
    if (!s) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - s.x, dy = p.clientY - s.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 45 || Date.now() - s.t > 800) return;
    if (Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1); else go(dy < 0 ? 1 : -1);
  };

  if (!d) return null;
  const credit = creditOf(d.caption);
  const nextD = live[i + 1] ? byId.get(live[i + 1]) : null;

  type A = { key: string; label: string; icon: IconName | "check"; onClick: () => void; tone?: "good" | "danger" };
  const A = {
    keep: { key: "keep", label: "Keep", icon: "check", tone: "good", onClick: () => decide("keep", "keep", "Kept.") } as A,
    reject: { key: "reject", label: "Reject", icon: "x", tone: "danger", onClick: () => decide("reject", "reject", "Rejected.") } as A,
    schedule: { key: "schedule", label: "Schedule", icon: "planner", onClick: () => onSchedule(d) } as A,
    download: { key: "download", label: dl.busy ? "Preparing…" : "Download", icon: "download", onClick: () => dl.run([d]) } as A,
    copy: { key: "copy", label: "Copy caption", icon: "copy", onClick: () => copy([d]) } as A,
    trash: { key: "trash", label: "Trash", icon: "trash", tone: "danger", onClick: () => { onTrash(d); if (i < live.length - 1) go(1); } } as A,
    restore: { key: "restore", label: "Restore", icon: "undo", onClick: () => run("restore", async () => { if (await act(d, "restore")) toast("Restored.", { ms: 1600 }); }) } as A,
    unkeep: { key: "unkeep", label: "Back to review", icon: "undo", onClick: () => run("unkeep", async () => { if (await act(d, "unkeep")) toast("Back in To review.", { ms: 1600 }); }) } as A,
    changes: { key: "changes", label: "Ask changes", icon: "edit", onClick: () => { setNote(d.status === "changes" ? d.changeNote : ""); setNoteOpen(true); } } as A,
    forget: { key: "forget", label: "Delete forever", icon: "trash", tone: "danger", onClick: () => onForget(d) } as A,
  };
  const [primary, rest]: [A[], A[]] =
    b === "review" ? [[A.keep, A.reject], [A.schedule, A.download, A.copy, A.changes, A.trash]]
    : b === "kept" ? [[A.schedule], [A.download, A.copy, A.unkeep, A.reject, A.trash]]
    : b === "scheduled" || b === "posted" ? [[A.schedule], [A.download, A.copy, A.trash]]
    : b === "rejected" ? [[A.restore], [A.keep, A.download, A.copy, A.trash]]
    : [[A.restore], [A.download, A.copy, A.forget]];
  const showPages = b === "kept" || b === "scheduled" || b === "posted" || b === "review";

  return (
    <div className="rv" role="dialog" aria-modal="true" aria-label={d.title}>
      <div className="rv-stage" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <video key={d.id} ref={vref} className="rv-video" src={videoOf(d) ?? undefined} poster={coverOf(d) ?? undefined}
          playsInline loop preload="auto" onClick={togglePlay}
          onTimeUpdate={(e) => { const v = e.currentTarget; setProgress(v.duration ? v.currentTime / v.duration : 0); }} />
        {nextD && videoOf(nextD) && <link rel="preload" as="image" href={coverOf(nextD) ?? undefined} />}
        <div className="rv-top">
          <button className="rv-round" onClick={onClose} aria-label="Close"><Icon name="x" size={20} /></button>
          <span className="rv-count">{i + 1} / {live.length}</span>
          <span className="rg-pill static" data-b={b}>{pillText(c, d, b, null)}</span>
        </div>
        {paused && <button className="rv-play" onClick={togglePlay} aria-label="Play">▶</button>}
        <button className="rv-round rv-sound" onClick={toggleMute} aria-label={muted ? "Sound on" : "Sound off"}>{muted ? "🔇" : "🔊"}</button>
        {muted && <button className="rv-soundhint" onClick={toggleMute}>Tap for sound</button>}
        {i > 0 && <button className="rv-nav l" onClick={() => go(-1)} aria-label="Previous reel"><Icon name="left" size={22} /></button>}
        {i < live.length - 1 && <button className="rv-nav r" onClick={() => go(1)} aria-label="Next reel"><Icon name="right" size={22} /></button>}
        <div className="rv-progress" onClick={(e) => {
          const v = vref.current; if (!v?.duration) return;
          const r = e.currentTarget.getBoundingClientRect(); v.currentTime = ((e.clientX - r.left) / r.width) * v.duration;
        }}><i style={{ width: `${progress * 100}%` }} /></div>
      </div>

      <aside className="rv-panel">
        <div className="rv-title">{d.title}</div>
        <div className="rv-line">{statusLine(c, d, b)}</div>
        {primary.length > 0 && (
          <div className="rv-primary">
            {primary.map((a) => (
              <button key={a.key} className="rv-big" data-tone={a.tone} disabled={busy === a.key} onClick={a.onClick}>
                {busy === a.key ? <Spinner /> : a.icon === "check" ? <Check /> : <Icon name={a.icon} size={18} />}{a.label}
              </button>
            ))}
          </div>
        )}

        {showPages && b !== "review" && (
          <PagesPanel c={c} d={d} act={act} busy={busy} run={run} onSchedule={onSchedule} dl={dl} copy={copy} />
        )}

        <div className="rv-acts">
          {rest.map((a) => (
            <button key={a.key} className="rv-act" data-tone={a.tone} disabled={busy === a.key} onClick={a.onClick}>
              {busy === a.key ? <Spinner /> : a.icon === "check" ? <Check /> : <Icon name={a.icon} size={19} />}<span>{a.label}</span>
            </button>
          ))}
        </div>

        {noteOpen && (
          <div className="rv-note">
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What should change?" autoFocus />
            <div className="flex gap-2 justify-end">
              <button className="btn sm ghost" onClick={() => setNoteOpen(false)}>Cancel</button>
              <button className="btn sm primary" disabled={!note.trim() || busy === "note"} onClick={() => run("note", async () => {
                if (await act(d, "changes", { note })) { setNoteOpen(false); toast("Saved. Saretta sees it on the reel.", { ms: 2200 }); }
              })}>Save</button>
            </div>
          </div>
        )}

        <div className="rv-sec">
          <div className="rv-sechead"><span>Caption</span><button className="rg-link" onClick={() => copy([d])}>Copy</button></div>
          <p className={`rv-caption${capOpen ? "" : " clamped"}`} onClick={() => setCapOpen(true)}>{d.caption}</p>
        </div>
        <div className="rv-facts">
          {credit && <div><span>Credit</span>{credit.replace(/^🎥\s*/, "")}</div>}
          <div><span>Length</span>{dur(d.slides[0]?.duration) || "–"}</div>
          {d.look && <div><span>Look</span>{d.look}</div>}
          <div><span>Made</span>{dayLabel(romeDay(d.createdAt))}{d.version > 1 ? ` · version ${d.version}` : ""}</div>
          {coverOf(d) && <div className="rv-cover"><span>Cover</span><a href={coverOf(d)!} target="_blank" rel="noreferrer"><img src={coverOf(d)!} alt="Cover" /></a></div>}
        </div>
        {d.history.length > 0 && (
          <details className="rv-hist">
            <summary>History · {d.history.length}</summary>
            <ul>{[...d.history].reverse().slice(0, 12).map((h, k) => <li key={k}><span>{dayLabel(romeDay(h.at))}</span> {h.what}</li>)}</ul>
          </details>
        )}
        <p className="rv-keys">← → next / previous · space play · M sound · Esc close</p>
      </aside>
    </div>
  );
}

/** Where this reel is on every page, with that page's own buttons: Schedule / Change time / Unschedule / I posted it. */
function PagesPanel({ c, d, act, busy, run, onSchedule, dl, copy }: {
  c: Ctx; d: NewsDraft; act: ActFn; busy: string | null; run: (k: string, f: () => Promise<unknown>) => Promise<void>;
  onSchedule: (d: NewsDraft, page?: string) => void; dl: { run: (l: NewsDraft[]) => Promise<void>; busy: boolean }; copy: (l: NewsDraft[]) => Promise<void>;
}) {
  const toast = useToast();
  return (
    <div className="rv-sec pg-panel">
      <div className="rv-sechead"><span>Pages</span></div>
      {c.pages.map((p) => {
        const st = placeState(d, p.id, c.now);
        const pl = placementOn(d, p.id);
        const hand = byHand(pl, p);
        const onIg = handedOver(pl) && st === "scheduled";
        const key = (a: string) => `${a}:${p.id}`;
        const at = liveAtOn(d, p.id);
        return (
          <div key={p.id} className="pg-row" style={{ "--pc": p.color } as React.CSSProperties}>
            <div className="pg-row-h">
              <i className="pg-dot" /><b>{p.name}</b>
              <span className="pg-row-s" data-st={st}>{st === "scheduled" ? (hand ? "Post by hand" : onIg ? "With Instagram" : "Scheduled") : st === "posted" ? "Posted" : st === "failed" ? "Failed" : "Not scheduled"}{at && st === "scheduled" ? ` · ${SHORT.format(at)}` : ""}</span>
            </div>
            <div className="pg-row-l">{placeLine(c, d, p)}</div>
            <div className="pg-row-a">
              {(st === "none" || st === "failed") && <button className="btn sm" onClick={() => onSchedule(d, p.id)}>Schedule here</button>}
              {st === "scheduled" && !onIg && (
                <>
                  <button className="btn sm" onClick={() => onSchedule(d, p.id)}>Change time</button>
                  <button className="btn sm" disabled={busy === key("un")} onClick={() => run(key("un"), async () => { if (await act(d, "unschedule", { page: p.id })) toast(`Off ${p.name}'s schedule.`, { ms: 2000 }); })}>Unschedule</button>
                </>
              )}
              {hand && (
                <>
                  <button className="btn sm" onClick={() => dl.run([d])}>{dl.busy ? "…" : "Download"}</button>
                  <button className="btn sm" onClick={() => copy([d])}>Copy caption</button>
                </>
              )}
              {st !== "posted" && !onIg && <button className="btn sm" disabled={busy === key("posted")} onClick={() => run(key("posted"), async () => { if (await act(d, "markPosted", { page: p.id })) toast(`Marked posted on ${p.name}.`, { ms: 1800 }); })}>I posted it</button>}
              {st === "posted" && !(pl.post?.igScheduledAt) && <button className="btn sm ghost" disabled={busy === key("unposted")} onClick={() => run(key("unposted"), async () => { if (await act(d, "unmarkPosted", { page: p.id })) toast("Posted mark removed.", { ms: 1800 }); })}>Not posted after all</button>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------- Scheduling: pages, a day and a time (Rome) ----------

const DAYS_AHEAD = 28;
type When = { day: string; time: string };

export function ScheduleSheet({ items, reels, c, act, onClose, initPage, at }: {
  items: NewsDraft[]; reels: NewsDraft[]; c: Ctx; act: ActFn; onClose: (ok: boolean) => void; initPage?: string; at?: When;
}) {
  const toast = useToast();
  const { now } = c;
  const many = items.length > 1;
  const one = items[0];
  // #432 (Mohamed, 5 Dec 2026): the daily plan's slots per page and type; a black carousel always asks which pages
  // (tradr__app, range.fx or both = one shared post). tradr markets' news posts keep their own page.
  const kind = items.every(isReel) ? "reels" as const : "posts" as const;
  const pick = kind === "posts" && !many && initPage !== "tradr_social";
  const shown = pick ? c.pages.filter((p) => CAROUSEL_PAGES.includes(p.id)) : c.pages;
  /** Where this carousel already is (shared = both), so "Change the time" starts from it. */
  const current = pick ? (one.collab?.shared && placeState(one, LEGACY_PAGE, now) === "scheduled" ? [...CAROUSEL_PAGES]
    : CAROUSEL_PAGES.filter((id) => placeState(one, id, now) === "scheduled")) : [];
  const except = useMemo(() => new Set(items.map((d) => d.id)), [items]);
  const takenBy = useMemo(() => Object.fromEntries(c.ids.map((id) => [id, takenTimes(reels, now, id, except)])), [c.ids, reels, now, except]);
  const timesOf = (id: string): string[] => { const t = dailySlots(id, kind); return t.length ? t : pageTimes(c.desk, pageOf(c, id)!); };
  const today = romeDay(now);
  // Starts on the page asked for, else the first page this reel isn't on yet. A black carousel starts with NO page:
  // he picks every time (unless it is already scheduled: then where it is).
  const [sel, setSel] = useState<string[]>(() => pick ? current : [initPage && c.ids.includes(initPage) ? initPage
    : c.ids.find((id) => ["none", "failed"].includes(placeState(items[0], id, c.now))) ?? c.ids[0]]);
  const both = pick && CAROUSEL_PAGES.every((id) => sel.includes(id));
  const [active, setActive] = useState(sel[0] ?? LEGACY_PAGE);
  const [picked, setPicked] = useState<Record<string, When>>(at && initPage ? { [initPage]: at } : {});
  const [from, setFrom] = useState(today);
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState(false);
  const days = Array.from({ length: DAYS_AHEAD }, (_, k) => plusDays(today, k));

  /** The day + time for a page (single reel): what was chosen, else where the reel already is there, else the first free default time. */
  /** Times taken on a page; a shared post needs both pages free. */
  const takenOn = (id: string) => (both && CAROUSEL_PAGES.includes(id) ? new Map([...takenBy[SHARED_PAGE], ...takenBy[LEGACY_PAGE]]) : takenBy[id]);
  const keyOf = (id: string) => (both && CAROUSEL_PAGES.includes(id) ? LEGACY_PAGE : id);
  const whenFor = (id0: string): When => {
    const id = keyOf(id0);
    if (picked[id]) return picked[id];
    const pl = !many ? placementOn(one, effPage(one, id)) : null;
    if (pl?.plan && placeState(one, effPage(one, id), now) === "scheduled") return { day: pl.plan.day, time: pl.plan.time ?? romeTimeOf(pl.plan.at) };
    const first = nextFreeSlots(1, { now, slots: timesOf(id), taken: takenOn(id) })[0];
    return first ? { day: first.day, time: first.time } : { day: today, time: timesOf(id)[0] };
  };
  const toggle = (id: string) => {
    setSel((s) => {
      // A black carousel may have no page ticked (he must choose); elsewhere one page always stays.
      if (s.includes(id)) { const n = s.filter((x) => x !== id); if (!n.length && !pick) return s; if (n.length) setActive(n[0]); return n; }
      setActive(id); setOther(false);
      return [...s, id];
    });
  };
  const actId = sel.includes(active) ? active : sel[0] ?? LEGACY_PAGE;
  const actCfg = pageOf(c, actId)!;
  const w = whenFor(actId);
  const perDay = (() => {
    const m = new Map<string, number>();
    for (const t of takenOn(actId).keys()) { const k = romeDay(t); m.set(k, (m.get(k) ?? 0) + 1); }
    return m;
  })();

  // Problems per selected page (single reel).
  const problem = (id: string): string | null => {
    const x = whenFor(id); const ms = romeAt(x.day, x.time);
    const eff = effPage(one, id);
    const pl = placementOn(one, eff);
    if (placeState(one, eff, now) === "posted") return "Already posted here.";
    if (pl.post && pl.post.state !== "failed" && placeState(one, eff, now) === "scheduled") return "Already with Instagram here.";
    if (ms - now < PLAN_MIN_LEAD_MS) return "Too soon (Instagram needs about 35 minutes).";
    const t = takenOn(id).get(ms);
    if (t) return `“${t.title}” already goes live then.`;
    return null;
  };
  // "Also on…": where the reel already is on pages that aren't being changed here.
  const also = c.pages.filter((p) => !sel.includes(p.id) && !many && !(pick && CAROUSEL_PAGES.includes(p.id))).map((p) => ({ p, st: placeState(one, p.id, now), at: liveAtOn(one, p.id) })).filter((x) => x.st === "scheduled" || x.st === "posted");

  // Several reels: each page takes the next free default times, in order.
  const plans = useMemo(() => (many ? Object.fromEntries(sel.map((id) => [id, nextFreeSlots(items.length, { now, slots: timesOf(id), taken: takenBy[id], fromDay: from })])) : {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [many, sel, items.length, now, takenBy, from]);

  const bad = !sel.length || (many ? sel.some((id) => (plans[id]?.length ?? 0) < items.length) : sel.some((id) => problem(id)));
  // #432: tradr__app and range.fx each get a DIFFERENT reel. A warning, never a block.
  const sameReel = kind === "reels" && !many && (() => {
    const on = CAROUSEL_PAGES.filter((id) => sel.includes(id) || ["scheduled", "posted"].includes(placeState(one, id, now)));
    return on.length > 1 ? "Same reel on tradr__app and range.fx: each page should get a different reel." : null;
  })();

  const go = async () => {
    setBusy(true);
    try {
      let n = 0;
      if (pick) {
        // Pages he un-ticked: off the schedule there first (a shared post off tradr__app before it goes on range.fx alone).
        // Both ticked: the server turns it into the shared post (and clears a separate range.fx placement).
        let d = one;
        const off = both ? [] : one.collab?.shared ? (sel[0] === SHARED_PAGE ? [LEGACY_PAGE] : [])
          : CAROUSEL_PAGES.filter((id) => !sel.includes(id));
        for (const id of off) {
          if (placeState(d, id, now) !== "scheduled" || handedOver(placementOn(d, id))) continue;
          const next = await act(d, "unschedule", { page: id }); if (!next) return; d = next;
        }
        const x = whenFor(sel[0]);
        if (both) { if (await act(d, "plan", { day: x.day, time: x.time, page: LEGACY_PAGE, shared: true })) n++; }
        else if (await act(d, "plan", { day: x.day, time: x.time, page: sel[0] })) n++;
        if (n) toast(both ? `Scheduled ${when(romeAt(x.day, x.time))}: one shared post on tradr__app and range.fx.` : `Scheduled ${when(romeAt(x.day, x.time))} on ${pageOf(c, sel[0])!.name}.`, { ms: 2800 });
      } else if (!many) {
        for (const id of sel) { const x = whenFor(id); if (await act(one, "plan", { day: x.day, time: x.time, page: id })) n++; }
        if (n) toast(sel.length === 1 ? `Scheduled ${when(romeAt(w.day, w.time))}.` : `Scheduled on ${n} page${n === 1 ? "" : "s"}.`, { ms: 2400 });
      } else {
        for (const id of sel) for (let k = 0; k < items.length; k++) { const pl = plans[id][k]; if (pl && await act(items[k], "plan", { day: pl.day, time: pl.time, page: id })) n++; }
        toast(`${n} placement${n === 1 ? "" : "s"} scheduled.`, { ms: 2400 });
      }
      if (n) onClose(true);
    } finally { setBusy(false); }
  };

  const label = (id: string) => { const x = whenFor(id); return `${pageOf(c, id)!.name} ${relDay(x.day, now)}, ${x.time}`; };

  return (
    <SheetBox title={many ? `Schedule ${items.length} reels` : initPage && placeState(one, initPage, now) === "scheduled" ? "Change the time" : "Schedule"} onClose={() => onClose(false)}>
      {!many && <MiniReel d={one} />}
      {also.length > 0 && (
        <p className="pg-also">Also on {also.map((x) => `${x.p.name}, ${x.st === "posted" ? "posted" : x.at ? SHORT.format(x.at) : "scheduled"}`).join(" · ")}</p>
      )}
      <div className="sc-label">{pick ? "Which pages? Pick one or both" : "Pages"}</div>
      <div className="pg-pick">
        {shown.map((p) => (
          <button key={p.id} className="pg-chip" aria-pressed={sel.includes(p.id)} onClick={() => toggle(p.id)} style={{ "--pc": p.color } as React.CSSProperties}>
            <i className="pg-dot" />{p.name}
          </button>
        ))}
      </div>

      {!many ? (
        <>
          {pick && !sel.length && <p className="sc-warn">Pick tradr__app, range.fx or both.</p>}
          {both && <p className="pg-shared">Both = one shared post: it goes out on tradr__app with range.fx as collaborator, so it shows on both pages at the same time.</p>}
          {sel.length > 1 && !both && (
            <ul className="pg-sum">
              {sel.map((id) => (
                <li key={id} style={{ "--pc": pageOf(c, id)!.color } as React.CSSProperties} data-on={active === id || undefined}>
                  <button onClick={() => { setActive(id); setOther(false); }}><i className="pg-dot" />{label(id)}{problem(id) ? " ⚠" : ""}</button>
                </li>
              ))}
            </ul>
          )}
          <div className="sc-label">Day{sel.length > 1 && !both ? ` · ${actCfg.name}` : ""}</div>
          <div className="sc-days">
            {days.map((x) => (
              <button key={x} className="sc-day" aria-pressed={w.day === x} onClick={() => setPicked((m) => ({ ...m, [keyOf(actId)]: { day: x, time: whenFor(actId).time } }))}>
                <b>{x === today ? "Today" : x === plusDays(today, 1) ? "Tmrw" : DAY_FMT.format(new Date(`${x}T12:00:00Z`)).split(" ")[0]}</b>
                <span>{DAY_FMT.format(new Date(`${x}T12:00:00Z`)).split(" ").slice(1).join(" ")}</span>
                <i>{"•".repeat(Math.min(3, perDay.get(x) ?? 0))}</i>
              </button>
            ))}
          </div>
          <div className="sc-label">Time <span className="faint">(Rome)</span></div>
          <div className="sc-times">
            {timesOf(actId).map((t) => {
              const ms = romeAt(w.day, t);
              const by = takenOn(actId).get(ms);
              const off = ms - now < PLAN_MIN_LEAD_MS;
              return (
                <button key={t} className="sc-time" aria-pressed={!other && w.time === t} disabled={off || !!by} onClick={() => { setOther(false); setPicked((m) => ({ ...m, [keyOf(actId)]: { day: w.day, time: t } })); }}>
                  <b>{t}</b><span>{off ? "Passed" : by ? `Taken: ${by.title}` : `Free · ${kind === "reels" ? "reel" : "post"}`}</span>
                </button>
              );
            })}
            <label className="sc-time sc-other" aria-pressed={other}>
              <b>Other</b>
              <input type="time" value={other ? w.time : ""} step={300} onFocus={() => setOther(true)} onChange={(e) => { setOther(true); if (e.target.value) setPicked((m) => ({ ...m, [keyOf(actId)]: { day: w.day, time: e.target.value } })); }} aria-label="Other time" />
            </label>
          </div>
          {sel.map((id) => { const pr = problem(id); return pr ? <p key={id} className="sc-warn">{pageOf(c, id)!.name}: {pr}</p> : null; })}
          {sameReel && <p className="sc-warn">{sameReel}</p>}
          {sel.some((id) => { const pg = pageOf(c, id)!; return !pageReady(pg) && !(both && id === SHARED_PAGE); }) && (
            <p className="pg-hand">{sel.filter((id) => !pageReady(pageOf(c, id)!)).map((id) => pageOf(c, id)!.name).join(", ")}: the poster isn&apos;t set up for {sel.filter((id) => !pageReady(pageOf(c, id)!)).length > 1 ? "these pages" : "this page"} yet, so you post by hand (Tradr Media reminds you at the time).</p>
          )}
          <button className="btn primary sc-go" disabled={busy || bad} onClick={go}>
            {busy ? <Spinner /> : !sel.length ? "Pick the pages first" : both ? `Schedule · both pages ${relDay(w.day, now)}, ${w.time}` : sel.length === 1 ? `Schedule · ${label(sel[0])}` : `Schedule on ${sel.length} pages`}
          </button>
        </>
      ) : (
        <>
          <div className="sc-label">Starting from</div>
          <div className="sc-days">
            {days.map((x) => (
              <button key={x} className="sc-day" aria-pressed={from === x} onClick={() => setFrom(x)}>
                <b>{x === today ? "Today" : x === plusDays(today, 1) ? "Tmrw" : DAY_FMT.format(new Date(`${x}T12:00:00Z`)).split(" ")[0]}</b>
                <span>{DAY_FMT.format(new Date(`${x}T12:00:00Z`)).split(" ").slice(1).join(" ")}</span>
              </button>
            ))}
          </div>
          <div className="sc-label">Each page takes its own next free times, in this order:</div>
          <ol className="sc-plan">
            {items.map((d, k) => (
              <li key={d.id}><MiniReel d={d} small />
                <span className="sc-plan-at">{sel.map((id) => <span key={id} className="pg-at" style={{ "--pc": pageOf(c, id)!.color } as React.CSSProperties}><i className="pg-dot" />{plans[id]?.[k] ? `${relDay(plans[id][k].day, now)}, ${plans[id][k].time}` : "No free time"}</span>)}</span>
              </li>
            ))}
          </ol>
          <button className="btn primary sc-go" disabled={busy || bad} onClick={go}>{busy ? <Spinner /> : `Schedule ${items.length} reels${sel.length > 1 ? ` on ${sel.length} pages` : ""}`}</button>
        </>
      )}
      <p className="sc-foot">For @tradr__app the Mac hands each post or reel to Instagram&apos;s scheduler 2 hours before it goes live; other pages work the same once they&apos;re connected (Settings → Pages). Until then you can change or unschedule it here.</p>
    </SheetBox>
  );
}

/** "HH:MM" Rome of a moment. */
const romeTimeOf = (ms: number) => TIME.format(ms);

function MiniReel({ d, small = false }: { d: NewsDraft; small?: boolean }) {
  return (
    <div className={`sc-mini${small ? " small" : ""}`}>
      {coverOf(d) ? <img src={coverOf(d)!} alt="" /> : <span />}
      <div className="min-w-0"><div className="sc-mini-t">{d.title}</div>{!small && <div className="text-[12px] muted">{dur(d.slides[0]?.duration)}</div>}</div>
    </div>
  );
}

export function SheetBox({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);
  return (
    <div className="sc-back" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sc-sheet">
        <div className="sc-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

export function Confirm({ title, body, action, onYes, onNo }: { title: string; body: string; action: string; onYes: () => void; onNo: () => void }) {
  return (
    <SheetBox title={title} onClose={onNo}>
      <p className="text-[14px] muted mb-4">{body}</p>
      <div className="flex gap-2 justify-end">
        <button className="btn" onClick={onNo}>Cancel</button>
        <button className="btn solid-danger" onClick={onYes}>{action}</button>
      </div>
    </SheetBox>
  );
}

// ---------- The Schedule screen: day by day, per page or all pages ----------

export function ReelSchedule() {
  return <Suspense><ScheduleView /></Suspense>;
}

type Row = { time: string; at: number; d: NewsDraft | null; p: ReelPage };

function ScheduleView() {
  const { data, error, reels, now, c, act, forget, setTimes } = useReelsData();
  const toast = useToast();
  const [page, setPage] = usePage(c, !!data);
  const pageCfg = page ? pageOf(c, page) ?? null : null;
  const [weeks, setWeeks] = useState(2);
  const [pick, setPick] = useState<{ day: string; time: string; page: string } | null>(null);
  const [scheduling, setScheduling] = useState<{ d: NewsDraft; page?: string } | null>(null);
  const [viewer, setViewer] = useState<{ ids: string[]; id: string } | null>(null);
  const [confirm, setConfirm] = useState<NewsDraft | null>(null);
  const [edit, setEdit] = useState(false);
  const [t0, setT0] = useState("15:00"); const [t1, setT1] = useState("21:00");
  const byId = useMemo(() => new Map(reels.map((d) => [d.id, d])), [reels]);
  const today = romeDay(now);
  const shown = useMemo(() => (pageCfg ? [pageCfg] : c.pages), [pageCfg, c.pages]);

  // Every scheduled placement on the pages shown, soonest first.
  const placements = useMemo(() => {
    const out: { d: NewsDraft; p: ReelPage; at: number }[] = [];
    for (const d of reels) {
      if (d.trashedAt) continue;
      for (const p of shown) if (placeState(d, p.id, now) === "scheduled") { const at = liveAtOn(d, p.id); if (at) out.push({ d, p, at }); }
    }
    return out.sort((a, b) => a.at - b.at);
  }, [reels, shown, now]);
  const pool = useMemo(() => (page ? reels.filter((d) => { const b = bucketOf(d, now, page, c.ids); return b === "kept" || b === "review"; }) : []), [reels, page, now, c.ids]);
  const kept = sortFor(c, "kept", pool.filter((d) => bucketOf(d, now, page ?? undefined, c.ids) === "kept"), page);
  const review = sortFor(c, "review", pool.filter((d) => bucketOf(d, now, page ?? undefined, c.ids) === "review"), page);
  const days = Array.from({ length: weeks * 7 }, (_, k) => plusDays(today, k));
  const later = placements.filter((x) => romeDay(x.at) > days[days.length - 1]);
  const ids = [...new Set(placements.map((x) => x.d.id))];
  const times = pageCfg ? pageTimes(c.desk, pageCfg) : null;

  const rows = (day: string): Row[] => {
    const mine = placements.filter((x) => romeDay(x.at) === day);
    const out: Row[] = mine.map((x) => ({ time: TIME.format(x.at), at: x.at, d: x.d, p: x.p }));
    if (pageCfg && times) for (const t of times) { const at = romeAt(day, t); if (!mine.some((x) => x.at === at)) out.push({ time: t, at, d: null, p: pageCfg }); }
    return out.sort((a, b) => a.at - b.at);
  };

  return (
    <div className="rs mx-auto w-full max-w-[1400px] px-3 md:px-8 pt-4 md:pt-8 pb-28">
      <header className="rg-head">
        <div className="flex-1 min-w-0">
          <h1 className="serif text-[30px] md:text-[34px] leading-none">Schedule</h1>
          <p className="text-[12.5px] muted mt-1">{pageCfg ? `${pageCfg.name} · ` : ""}{placements.length} scheduled{pageCfg ? ` · ${kept.length} kept, not on ${pageCfg.name}` : ""} · Rome time</p>
        </div>
      </header>
      <div className="rg-sticky"><PageBar c={c} page={page} onPage={setPage} /></div>
      {pageCfg && times ? (
        <div className="rs-defaults">
          {edit ? (
            <>
              <span>Default times</span>
              <input type="time" value={t0} onChange={(e) => setT0(e.target.value)} aria-label="First time" />
              <input type="time" value={t1} onChange={(e) => setT1(e.target.value)} aria-label="Second time" />
              <button className="btn sm primary" onClick={() => { void setTimes(pageCfg, [t0, t1]); setEdit(false); }}>Save</button>
              <button className="btn sm ghost" onClick={() => setEdit(false)}>Cancel</button>
            </>
          ) : (
            <button className="rg-link" onClick={() => { setT0(times[0]); setT1(times[1]); setEdit(true); }}>{pageCfg.name} default times every day: <b>{times[0]}</b> and <b>{times[1]}</b> · change</button>
          )}
        </div>
      ) : (
        <div className="rs-defaults"><span>All pages: each reel is marked with its page&apos;s colour. Pick a page to see its free times and add reels.</span></div>
      )}

      {error && <p className="text-[13px] text-[var(--danger)] py-6">{error.message}</p>}
      {!data && !error && <div className="py-24 flex justify-center muted"><Spinner size={20} /></div>}
      {data && <HandDue c={c} reels={reels} act={act} onOpen={(d) => setViewer({ ids: [d.id], id: d.id })} />}

      {data && (
        <div className="rs-days">
          {days.map((day) => {
            const rs = rows(day);
            return (
              <section key={day} className="rs-day" data-today={day === today || undefined}>
                <h2>{day === today ? "Today" : day === plusDays(today, 1) ? "Tomorrow" : DAY_LONG.format(new Date(`${day}T12:00:00Z`)).split(" ")[0]}<span>{DAY_FMT.format(new Date(`${day}T12:00:00Z`)).split(" ").slice(1).join(" ")}</span></h2>
                {rs.length === 0 && <div className="rs-row empty passed"><span className="rs-t">Nothing scheduled</span></div>}
                {rs.map((r) => r.d ? (
                  <button key={`${r.d.id}@${r.p.id}`} className="rs-row" style={{ "--pc": r.p.color } as React.CSSProperties} onClick={() => setViewer({ ids, id: r.d!.id })}>
                    <span className="rs-time">{r.time}</span>
                    {coverOf(r.d) ? <img src={coverOf(r.d)!} alt="" loading="lazy" /> : <span className="rs-noimg" />}
                    <span className="rs-t"><span className="rs-tt">{r.d.title}</span><small><i className="pg-dot" />{pageCfg ? "" : `${r.p.name} · `}{byHand(placementOn(r.d, r.p.id), r.p) ? "Post by hand" : placementOn(r.d, r.p.id).post ? "With Instagram" : "Scheduled"}</small></span>
                  </button>
                ) : r.at - now < PLAN_MIN_LEAD_MS ? (
                  <div key={r.time} className="rs-row empty passed"><span className="rs-time">{r.time}</span><span className="rs-t">Passed</span></div>
                ) : (
                  <button key={r.time} className="rs-row empty" onClick={() => setPick({ day, time: r.time, page: r.p.id })}>
                    <span className="rs-time">{r.time}</span><span className="rs-add">+</span><span className="rs-t">Free · add a reel</span>
                  </button>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {data && (
        <div className="flex flex-col items-center gap-2 mt-5">
          {later.length > 0 && <p className="text-[13px] muted">{later.length} more scheduled after {dayLabel(days[days.length - 1])}.</p>}
          {weeks < 4 && <button className="btn" onClick={() => setWeeks((w) => Math.min(4, w + 2))}>Show 2 more weeks</button>}
        </div>
      )}

      {pick && (
        <SheetBox title={`${pageOf(c, pick.page)?.name} · ${relDay(pick.day, now)}, ${pick.time}`} onClose={() => setPick(null)}>
          <p className="text-[13px] muted mb-3">Tap the reel that goes live then.</p>
          {kept.length + review.length === 0 && <div className="media-empty">No reels waiting for this page.</div>}
          {kept.length > 0 && <div className="sc-label">Kept</div>}
          <div className="rs-pickgrid">{kept.map((d) => <PickTile key={d.id} d={d} onPick={async () => { const p = pick; setPick(null); if (await act(d, "plan", { day: p.day, time: p.time, page: p.page })) toast(`Scheduled ${when(romeAt(p.day, p.time))}.`, { ms: 2400 }); }} />)}</div>
          {review.length > 0 && <div className="sc-label mt-3">Still to review</div>}
          <div className="rs-pickgrid">{review.map((d) => <PickTile key={d.id} d={d} onPick={async () => { const p = pick; setPick(null); if (await act(d, "plan", { day: p.day, time: p.time, page: p.page })) toast(`Scheduled ${when(romeAt(p.day, p.time))}.`, { ms: 2400 }); }} />)}</div>
        </SheetBox>
      )}

      {viewer && (
        <Viewer ids={viewer.ids} id={viewer.id} byId={byId} c={c} act={act}
          onMove={(id) => setViewer((v) => v && { ...v, id })} onClose={() => setViewer(null)}
          onSchedule={(d, p) => setScheduling({ d, page: p })} onForget={(d) => setConfirm(d)}
          onTrash={async (d) => { if (await act(d, "trash")) toast("Moved to Trash.", { ms: 6000, action: { label: "Undo", fn: () => { void act(d, "restore"); } } }); }} />
      )}
      {scheduling && <ScheduleSheet items={[scheduling.d]} initPage={scheduling.page ?? page ?? undefined} reels={reels} c={c} act={act} onClose={() => setScheduling(null)} />}
      {confirm && (
        <Confirm title="Delete this reel forever?" body="It leaves Tradr Media for good. This can't be undone." action="Delete forever"
          onNo={() => setConfirm(null)} onYes={async () => { const d = confirm; setConfirm(null); if (await forget(d)) { setViewer(null); toast("Deleted forever.", { ms: 2000 }); } }} />
      )}
    </div>
  );
}

function PickTile({ d, onPick }: { d: NewsDraft; onPick: () => void }) {
  return (
    <button className="rg-tile" onClick={onPick} aria-label={d.title}>
      {coverOf(d) ? <img src={coverOf(d)!} alt="" loading="lazy" /> : <span className="rg-nocover"><Icon name="reels" size={22} /></span>}
      <span className="rg-foot"><span className="rg-title">{d.title}</span>{d.slides[0]?.duration ? <span className="rg-dur">{dur(d.slides[0].duration)}</span> : null}</span>
    </button>
  );
}
