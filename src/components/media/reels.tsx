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
import { isReel, type NewsDraft } from "@/lib/news";
import {
  BUCKETS, BUCKET_LABEL, PLAN_MIN_LEAD_MS, RELEASE_LEAD_MS, bucketOf, creditOf, goesLiveAt, nextFreeSlots, romeAt, romeDay,
  slotTimes, takenTimes, type Bucket,
} from "@/lib/reels";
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
const coverOf = (d: NewsDraft) => d.slides[0]?.poster ?? null;
const isTouch = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

/** Sort inside a filter: Scheduled = soonest first; everything else = newest first. */
function sortFor(b: Bucket | "all", list: NewsDraft[]) {
  if (b === "scheduled") return [...list].sort((x, y) => (goesLiveAt(x) ?? 0) - (goesLiveAt(y) ?? 0));
  if (b === "trash") return [...list].sort((x, y) => (y.trashedAt ?? 0) - (x.trashedAt ?? 0));
  return [...list].sort((x, y) => y.createdAt - x.createdAt);
}

/** The words on a reel's status pill. */
function pillText(d: NewsDraft, b: Bucket) {
  if (b === "scheduled") { const at = goesLiveAt(d); return at ? SHORT.format(at) : "Scheduled"; }
  if (b === "review" && d.status === "changes") return "Changes asked";
  if (b === "kept" && d.post?.state === "failed") return "Post failed";
  return BUCKET_LABEL[b];
}

/** One line on where a reel stands, in words. */
function statusLine(d: NewsDraft, b: Bucket, now: number) {
  const p = d.post;
  switch (b) {
    case "review": return d.status === "changes" ? `Changes asked: “${d.changeNote}”` : "Waiting for your review.";
    case "kept":
      if (p?.state === "failed") return `Posting failed: ${p.error ?? "unknown error"}. Schedule it again.`;
      if (d.placed) return `Placed on ${dayLabel(d.placed.day)} (old planner), not scheduled.`;
      return "Kept. Not scheduled yet.";
    case "scheduled":
      if (p && (p.state === "queued" || p.state === "running")) return `Being handed to Instagram now · goes live ${when(p.igAt)}.`;
      if (p) return `On Instagram's schedule · goes live ${when(p.igAt)}. To change it, use Instagram (Scheduled content).`;
      if (d.plan) {
        const handoff = d.plan.at - RELEASE_LEAD_MS;
        return `Goes live ${when(d.plan.at)}. Handed to Instagram ${handoff > now ? `at ${TIME.format(handoff)}` : "within a minute"}; until then you can change it.`;
      }
      return "Scheduled.";
    case "posted": return p?.igScheduledAt ? `Went live ${when(p.igAt)}.` : `Marked posted${d.postedAt ? ` ${dayLabel(romeDay(d.postedAt))}` : ""}.`;
    case "rejected": return "Rejected. Restore puts it back in To review.";
    case "trash": return `In the Trash since ${dayLabel(romeDay(d.trashedAt ?? now))}. Restore brings it back.`;
  }
}

// ---------- Data and actions ----------

type ActFn = (d: NewsDraft, action: string, extra?: Record<string, unknown>, quiet?: boolean) => Promise<NewsDraft | null>;

function useReelsData() {
  const { data, error, mutate } = useNews();
  const toast = useToast();
  const [clock, setClock] = useState(0);
  useEffect(() => { const t = setInterval(() => setClock(Date.now()), 60e3); return () => clearInterval(t); }, []);
  const now = Math.max(data?.now ?? 0, clock);
  const reels = useMemo(() => (data?.drafts ?? []).filter(isReel), [data]);
  const slots = slotTimes(data?.desk.reelSlots);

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

  const setSlots = useCallback(async (times: string[]) => {
    try {
      const desk = await api<Data["desk"]>("/api/news/desk", { method: "POST", body: { action: "reelSlots", times } });
      await mutate((x) => x && { ...x, desk }, { revalidate: true });
      toast(`Default times: ${times.join(" and ")} Rome.`, { ms: 2200 });
    } catch (e) { toast((e as Error).message, { tone: "error" }); }
  }, [mutate, toast]);

  return { data, error, reels, now, slots, act, forget, setSlots };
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

// ---------- The gallery ----------

export function Reels() {
  return <Suspense><Gallery /></Suspense>;
}

type Filter = Bucket | "all";
const FILTER_KEY = "media:reels-filter";
function savedFilter(): Filter | null {
  try {
    const x = localStorage.getItem(FILTER_KEY);
    return x && (x === "all" || BUCKETS.some((b) => b.key === x)) ? (x as Filter) : null;
  } catch { return null; }
}

function Gallery() {
  const { data, error, reels, now, slots, act, forget } = useReelsData();
  const toast = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const [filter, setFilterState] = useState<Filter | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [viewer, setViewer] = useState<{ ids: string[]; id: string } | null>(null);
  const [scheduling, setScheduling] = useState<NewsDraft[] | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState<NewsDraft[] | null>(null);
  const dl = useDownload();
  const copy = useCopy();

  const buckets = useMemo(() => {
    const m = new Map<string, Bucket>();
    for (const d of reels) m.set(d.id, bucketOf(d, now));
    return m;
  }, [reels, now]);
  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, review: 0, kept: 0, scheduled: 0, posted: 0, rejected: 0, trash: 0 };
    for (const b of buckets.values()) { c[b]++; if (b !== "trash") c.all++; }
    return c;
  }, [buckets]);

  // First visit: To review when something waits, else All. After that, the last filter used on this device.
  // (Read only once data is there, which is only ever in the browser.)
  const f: Filter = filter ?? (data ? savedFilter() : null) ?? (counts.review > 0 ? "review" : "all");
  const setFilter = (x: Filter) => {
    setFilterState(x); setSel([]);
    try { localStorage.setItem(FILTER_KEY, x); } catch { /* fine */ }
  };

  const list = useMemo(() => sortFor(f, reels.filter((d) => (f === "all" ? buckets.get(d.id) !== "trash" : buckets.get(d.id) === f))), [reels, buckets, f]);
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

  const nextUp = useMemo(() => reels.filter((d) => buckets.get(d.id) === "scheduled").map((d) => ({ d, at: goesLiveAt(d) ?? 0 })).filter((x) => x.at > now).sort((a, b) => a.at - b.at)[0], [reels, buckets, now]);

  return (
    <div className="rg mx-auto w-full max-w-[1680px] px-3 md:px-8 pt-4 md:pt-8 pb-28">
      <header className="rg-head">
        <div className="flex-1 min-w-0">
          <h1 className="serif text-[30px] md:text-[34px] leading-none">Reels</h1>
          <p className="text-[12.5px] muted mt-1 truncate">
            @tradr__app{counts.review ? ` · ${counts.review} to review` : ""}{nextUp ? ` · next live ${when(nextUp.at)}` : ""}
          </p>
        </div>
        {data && (selecting
          ? <button className="btn" onClick={stopSelect}>Done</button>
          : <button className="btn" onClick={() => setSelecting(true)} disabled={!list.length}>Select</button>)}
      </header>

      <div className="rg-filters" role="tablist" aria-label="Show">
        {([...BUCKETS.slice(0, 5), { key: "all" as const, label: "All" }, BUCKETS[5]]).map((b) => (
          <button key={b.key} role="tab" aria-selected={f === b.key} className="rg-chip" data-b={b.key} onClick={() => setFilter(b.key)}>
            {b.key === "trash" && <Icon name="trash" size={13} />}{b.label}<span>{counts[b.key]}</span>
          </button>
        ))}
      </div>

      {error && <p className="text-[13px] text-[var(--danger)] py-6">{error.message}</p>}
      {!data && !error && <div className="py-24 flex justify-center muted"><Spinner size={20} /></div>}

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
        ? <div className="media-empty mt-4">{EMPTY[f]}</div>
        : (
          <div className="rg-grid">
            {list.map((d) => (
              <Tile key={d.id} d={d} b={buckets.get(d.id)!} selecting={selecting} selected={sel.includes(d.id)} onTap={open} />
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
                const ok = selected.filter((d) => ["review", "kept", "scheduled"].includes(buckets.get(d.id)!) && !d.post);
                if (!ok.length) toast("None of these can be scheduled here.", { ms: 2500 });
                else setScheduling(ok);
              }} />
              <BarBtn icon="download" label={dl.busy ? "Preparing…" : "Download"} onClick={() => dl.run(selected)} />
              <BarBtn icon="copy" label="Captions" onClick={() => copy(selected)} />
              <BarBtn icon="trash" label="Trash" tone="danger" onClick={() => trash(selected)} />
            </>
          )}
        </div>
      )}

      {view && (
        <Viewer ids={view.ids} id={view.id} byId={byId} now={now} act={act}
          onMove={(id) => setViewer({ ids: view.ids, id })} onClose={closeViewer}
          onSchedule={(d) => setScheduling([d])} onForget={(d) => setConfirmEmpty([d])} onTrash={(d) => trash([d])} />
      )}

      {scheduling && <ScheduleSheet items={scheduling} reels={reels} now={now} slots={slots} act={act} onClose={(ok) => { setScheduling(null); if (ok) stopSelect(); }} />}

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

function Tile({ d, b, selecting, selected, onTap }: { d: NewsDraft; b: Bucket; selecting: boolean; selected: boolean; onTap: (d: NewsDraft, e: React.MouseEvent) => void }) {
  const cover = coverOf(d);
  return (
    <button type="button" className="rg-tile" data-sel={selected || undefined} aria-pressed={selecting ? selected : undefined} aria-label={`${d.title}, ${pillText(d, b)}`} onClick={(e) => onTap(d, e)}>
      {cover ? <img src={cover} alt="" loading="lazy" decoding="async" draggable={false} /> : <span className="rg-nocover"><Icon name="reels" size={22} /></span>}
      <span className="rg-pill" data-b={b}>{pillText(d, b)}</span>
      {selecting && <span className="rg-check" data-on={selected || undefined}>{selected && <Check size={15} />}</span>}
      <span className="rg-foot">
        <span className="rg-title">{d.title}</span>
        {d.slides[0]?.duration ? <span className="rg-dur">{dur(d.slides[0].duration)}</span> : null}
      </span>
    </button>
  );
}

// ---------- The full-screen viewer ----------

function Viewer({ ids, id, byId, now, act, onMove, onClose, onSchedule, onForget, onTrash }: {
  ids: string[]; id: string; byId: Map<string, NewsDraft>; now: number; act: ActFn; onMove: (id: string) => void; onClose: () => void;
  onSchedule: (d: NewsDraft) => void; onForget: (d: NewsDraft) => void; onTrash: (d: NewsDraft) => void;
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

  const b = d ? bucketOf(d, now) : "review";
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
  const locked = !!d.post && d.post.state !== "failed" && b === "scheduled";

  type A = { key: string; label: string; icon: IconName | "check"; onClick: () => void; tone?: "good" | "danger" };
  const A = {
    keep: { key: "keep", label: "Keep", icon: "check", tone: "good", onClick: () => decide("keep", "keep", "Kept.") } as A,
    reject: { key: "reject", label: "Reject", icon: "x", tone: "danger", onClick: () => decide("reject", "reject", "Rejected.") } as A,
    schedule: { key: "schedule", label: b === "scheduled" ? "Change time" : "Schedule", icon: "planner", onClick: () => onSchedule(d) } as A,
    unschedule: { key: "unschedule", label: "Unschedule", icon: "undo", onClick: () => run("unschedule", async () => { if (await act(d, "unschedule")) toast("Unscheduled. It's in Kept.", { ms: 2000 }); }) } as A,
    download: { key: "download", label: dl.busy ? "Preparing…" : "Download", icon: "download", onClick: () => dl.run([d]) } as A,
    copy: { key: "copy", label: "Copy caption", icon: "copy", onClick: () => copy([d]) } as A,
    trash: { key: "trash", label: "Trash", icon: "trash", tone: "danger", onClick: () => { onTrash(d); if (i < live.length - 1) go(1); } } as A,
    restore: { key: "restore", label: "Restore", icon: "undo", onClick: () => run("restore", async () => { if (await act(d, "restore")) toast("Restored.", { ms: 1600 }); }) } as A,
    unkeep: { key: "unkeep", label: "Back to review", icon: "undo", onClick: () => run("unkeep", async () => { if (await act(d, "unkeep")) toast("Back in To review.", { ms: 1600 }); }) } as A,
    changes: { key: "changes", label: "Ask changes", icon: "edit", onClick: () => { setNote(d.status === "changes" ? d.changeNote : ""); setNoteOpen(true); } } as A,
    posted: { key: "posted", label: "I posted it", icon: "instagram", onClick: () => run("posted", async () => { if (await act(d, "markPosted")) toast("Marked as posted.", { ms: 1600 }); }) } as A,
    forget: { key: "forget", label: "Delete forever", icon: "trash", tone: "danger", onClick: () => onForget(d) } as A,
  };
  const [primary, rest]: [A[], A[]] =
    b === "review" ? [[A.keep, A.reject], [A.schedule, A.download, A.copy, A.changes, A.posted, A.trash]]
    : b === "kept" ? [[A.schedule], [A.download, A.copy, A.unkeep, A.posted, A.reject, A.trash]]
    : b === "scheduled" ? (locked ? [[], [A.download, A.copy]] : [[A.schedule, A.unschedule], [A.download, A.copy, A.trash]])
    : b === "posted" ? [[], [A.download, A.copy, A.trash]]
    : b === "rejected" ? [[A.restore], [A.keep, A.download, A.copy, A.trash]]
    : [[A.restore], [A.download, A.copy, A.forget]];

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
          <span className="rg-pill static" data-b={b}>{pillText(d, b)}</span>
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
        <div className="rv-line">{statusLine(d, b, now)}</div>
        {primary.length > 0 && (
          <div className="rv-primary">
            {primary.map((a) => (
              <button key={a.key} className="rv-big" data-tone={a.tone} disabled={busy === a.key} onClick={a.onClick}>
                {busy === a.key ? <Spinner /> : a.icon === "check" ? <Check /> : <Icon name={a.icon} size={18} />}{a.label}
              </button>
            ))}
          </div>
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

// ---------- Scheduling: a day and a time (Rome) ----------

const DAYS_AHEAD = 28;

function ScheduleSheet({ items, reels, now, slots, act, onClose, at }: {
  items: NewsDraft[]; reels: NewsDraft[]; now: number; slots: [string, string]; act: ActFn; onClose: (ok: boolean) => void; at?: { day: string; time: string };
}) {
  const toast = useToast();
  const many = items.length > 1;
  const except = useMemo(() => new Set(items.map((d) => d.id)), [items]);
  const taken = useMemo(() => takenTimes(reels, now, except), [reels, now, except]);
  const first = useMemo(() => nextFreeSlots(1, { now, slots, taken })[0], [now, slots, taken]);
  const today = romeDay(now);
  const [day, setDay] = useState(at?.day ?? first?.day ?? today);
  const [time, setTime] = useState(at?.time ?? first?.time ?? slots[0]);
  const [other, setOther] = useState(false);
  const [busy, setBusy] = useState(false);
  const days = Array.from({ length: DAYS_AHEAD }, (_, k) => plusDays(today, k));
  const perDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of taken.keys()) { const k = romeDay(t); m.set(k, (m.get(k) ?? 0) + 1); }
    return m;
  }, [taken]);

  const atMs = romeAt(day, time);
  const tooSoon = atMs - now < PLAN_MIN_LEAD_MS;
  const clash = taken.get(atMs);
  const plan = useMemo(() => (many ? nextFreeSlots(items.length, { now, slots, taken, fromDay: day }) : []), [many, items.length, now, slots, taken, day]);

  const go = async () => {
    setBusy(true);
    try {
      if (!many) {
        if (await act(items[0], "plan", { day, time })) { toast(`Scheduled ${when(atMs)}.`, { ms: 2400 }); onClose(true); }
        return;
      }
      let n = 0;
      for (let k = 0; k < items.length && k < plan.length; k++) if (await act(items[k], "plan", { day: plan[k].day, time: plan[k].time })) n++;
      toast(`${n} reel${n === 1 ? "" : "s"} scheduled.`, { ms: 2400 });
      onClose(true);
    } finally { setBusy(false); }
  };

  return (
    <SheetBox title={many ? `Schedule ${items.length} reels` : items[0].plan ? "Change the time" : "Schedule"} onClose={() => onClose(false)}>
      {!many && <MiniReel d={items[0]} />}
      <div className="sc-label">{many ? "Starting from" : "Day"}</div>
      <div className="sc-days">
        {days.map((x) => (
          <button key={x} className="sc-day" aria-pressed={day === x} onClick={() => setDay(x)}>
            <b>{x === today ? "Today" : x === plusDays(today, 1) ? "Tmrw" : DAY_FMT.format(new Date(`${x}T12:00:00Z`)).split(" ")[0]}</b>
            <span>{DAY_FMT.format(new Date(`${x}T12:00:00Z`)).split(" ").slice(1).join(" ")}</span>
            <i>{"•".repeat(Math.min(3, perDay.get(x) ?? 0))}</i>
          </button>
        ))}
      </div>

      {!many ? (
        <>
          <div className="sc-label">Time <span className="faint">(Rome)</span></div>
          <div className="sc-times">
            {slots.map((t) => {
              const ms = romeAt(day, t);
              const by = taken.get(ms);
              const off = ms - now < PLAN_MIN_LEAD_MS;
              return (
                <button key={t} className="sc-time" aria-pressed={!other && time === t} disabled={off || !!by} onClick={() => { setOther(false); setTime(t); }}>
                  <b>{t}</b><span>{off ? "Passed" : by ? `Taken: ${by.title}` : "Free"}</span>
                </button>
              );
            })}
            <label className="sc-time sc-other" aria-pressed={other}>
              <b>Other</b>
              <input type="time" value={other ? time : ""} step={300} onFocus={() => setOther(true)} onChange={(e) => { setOther(true); if (e.target.value) setTime(e.target.value); }} aria-label="Other time" />
            </label>
          </div>
          {tooSoon && <p className="sc-warn">That&apos;s too soon: Instagram needs about 35 minutes. Pick a later time.</p>}
          {!tooSoon && clash && <p className="sc-warn">“{clash.title}” already goes live then.</p>}
          <button className="btn primary sc-go" disabled={busy || tooSoon || !!clash} onClick={go}>
            {busy ? <Spinner /> : `Schedule · ${relDay(day, now)}, ${time}`}
          </button>
        </>
      ) : (
        <>
          <div className="sc-label">They take the next free times ({slots.join(" and ")} Rome), in this order:</div>
          <ol className="sc-plan">
            {items.map((d, k) => (
              <li key={d.id}><MiniReel d={d} small /><span className="sc-plan-at">{plan[k] ? `${relDay(plan[k].day, now)}, ${plan[k].time}` : "No free time"}</span></li>
            ))}
          </ol>
          <button className="btn primary sc-go" disabled={busy || plan.length < items.length} onClick={go}>{busy ? <Spinner /> : `Schedule ${items.length} reels`}</button>
        </>
      )}
      <p className="sc-foot">The Mac hands each reel to Instagram&apos;s scheduler 2 hours before it goes live. Until then you can change or unschedule it here.</p>
    </SheetBox>
  );
}

function MiniReel({ d, small = false }: { d: NewsDraft; small?: boolean }) {
  return (
    <div className={`sc-mini${small ? " small" : ""}`}>
      {coverOf(d) ? <img src={coverOf(d)!} alt="" /> : <span />}
      <div className="min-w-0"><div className="sc-mini-t">{d.title}</div>{!small && <div className="text-[12px] muted">{dur(d.slides[0]?.duration)}</div>}</div>
    </div>
  );
}

function SheetBox({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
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

function Confirm({ title, body, action, onYes, onNo }: { title: string; body: string; action: string; onYes: () => void; onNo: () => void }) {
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

// ---------- The Schedule screen: day by day ----------

export function ReelSchedule() {
  return <Suspense><ScheduleView /></Suspense>;
}

function ScheduleView() {
  const { data, error, reels, now, slots, act, forget, setSlots } = useReelsData();
  const toast = useToast();
  const [weeks, setWeeks] = useState(2);
  const [pick, setPick] = useState<{ day: string; time: string } | null>(null);
  const [scheduling, setScheduling] = useState<NewsDraft | null>(null);
  const [viewer, setViewer] = useState<{ ids: string[]; id: string } | null>(null);
  const [confirm, setConfirm] = useState<NewsDraft | null>(null);
  const [edit, setEdit] = useState(false);
  const [t0, setT0] = useState(slots[0]); const [t1, setT1] = useState(slots[1]);
  const byId = useMemo(() => new Map(reels.map((d) => [d.id, d])), [reels]);
  const today = romeDay(now);

  const scheduled = useMemo(() => reels.filter((d) => bucketOf(d, now) === "scheduled").map((d) => ({ d, at: goesLiveAt(d) ?? 0 })).sort((a, b) => a.at - b.at), [reels, now]);
  const kept = useMemo(() => sortFor("kept", reels.filter((d) => bucketOf(d, now) === "kept" && !d.post)), [reels, now]);
  const review = useMemo(() => sortFor("review", reels.filter((d) => bucketOf(d, now) === "review")), [reels, now]);
  const days = Array.from({ length: weeks * 7 }, (_, k) => plusDays(today, k));
  const later = scheduled.filter((x) => romeDay(x.at) > days[days.length - 1]);
  const ids = scheduled.map((x) => x.d.id);

  const rows = (day: string) => {
    const mine = scheduled.filter((x) => romeDay(x.at) === day);
    const out: { time: string; at: number; d: NewsDraft | null }[] = mine.map((x) => ({ time: TIME.format(x.at), at: x.at, d: x.d }));
    for (const t of slots) { const at = romeAt(day, t); if (!mine.some((x) => x.at === at)) out.push({ time: t, at, d: null }); }
    return out.sort((a, b) => a.at - b.at);
  };

  return (
    <div className="rs mx-auto w-full max-w-[1400px] px-3 md:px-8 pt-4 md:pt-8 pb-28">
      <header className="rg-head">
        <div className="flex-1 min-w-0">
          <h1 className="serif text-[30px] md:text-[34px] leading-none">Schedule</h1>
          <p className="text-[12.5px] muted mt-1">{scheduled.length} scheduled · {kept.length} kept, not scheduled · Rome time</p>
        </div>
      </header>
      <div className="rs-defaults">
        {edit ? (
          <>
            <span>Default times</span>
            <input type="time" value={t0} onChange={(e) => setT0(e.target.value)} aria-label="First time" />
            <input type="time" value={t1} onChange={(e) => setT1(e.target.value)} aria-label="Second time" />
            <button className="btn sm primary" onClick={() => { void setSlots([t0, t1]); setEdit(false); }}>Save</button>
            <button className="btn sm ghost" onClick={() => setEdit(false)}>Cancel</button>
          </>
        ) : (
          <button className="rg-link" onClick={() => { setT0(slots[0]); setT1(slots[1]); setEdit(true); }}>Default times every day: <b>{slots[0]}</b> and <b>{slots[1]}</b> · change</button>
        )}
      </div>

      {error && <p className="text-[13px] text-[var(--danger)] py-6">{error.message}</p>}
      {!data && !error && <div className="py-24 flex justify-center muted"><Spinner size={20} /></div>}

      {data && (
        <div className="rs-days">
          {days.map((day) => (
            <section key={day} className="rs-day" data-today={day === today || undefined}>
              <h2>{day === today ? "Today" : day === plusDays(today, 1) ? "Tomorrow" : DAY_LONG.format(new Date(`${day}T12:00:00Z`)).split(" ")[0]}<span>{DAY_FMT.format(new Date(`${day}T12:00:00Z`)).split(" ").slice(1).join(" ")}</span></h2>
              {rows(day).map((r) => r.d ? (
                <button key={r.d.id} className="rs-row" onClick={() => setViewer({ ids, id: r.d!.id })}>
                  <span className="rs-time">{r.time}</span>
                  {coverOf(r.d) ? <img src={coverOf(r.d)!} alt="" loading="lazy" /> : <span className="rs-noimg" />}
                  <span className="rs-t">{r.d.title}<small>{r.d.post ? "With Instagram" : "Scheduled"}</small></span>
                </button>
              ) : r.at - now < PLAN_MIN_LEAD_MS ? (
                <div key={r.time} className="rs-row empty passed"><span className="rs-time">{r.time}</span><span className="rs-t">Passed</span></div>
              ) : (
                <button key={r.time} className="rs-row empty" onClick={() => setPick({ day, time: r.time })}>
                  <span className="rs-time">{r.time}</span><span className="rs-add">+</span><span className="rs-t">Free · add a reel</span>
                </button>
              ))}
            </section>
          ))}
        </div>
      )}
      {data && (
        <div className="flex flex-col items-center gap-2 mt-5">
          {later.length > 0 && <p className="text-[13px] muted">{later.length} more scheduled after {dayLabel(days[days.length - 1])}.</p>}
          {weeks < 4 && <button className="btn" onClick={() => setWeeks((w) => Math.min(4, w + 2))}>Show 2 more weeks</button>}
        </div>
      )}

      {pick && (
        <SheetBox title={`${relDay(pick.day, now)}, ${pick.time}`} onClose={() => setPick(null)}>
          <p className="text-[13px] muted mb-3">Tap the reel that goes live then.</p>
          {kept.length + review.length === 0 && <div className="media-empty">No kept reels waiting.</div>}
          {kept.length > 0 && <div className="sc-label">Kept</div>}
          <div className="rs-pickgrid">{kept.map((d) => <PickTile key={d.id} d={d} onPick={async () => { const p = pick; setPick(null); if (await act(d, "plan", { day: p.day, time: p.time })) toast(`Scheduled ${when(romeAt(p.day, p.time))}.`, { ms: 2400 }); }} />)}</div>
          {review.length > 0 && <div className="sc-label mt-3">Still to review</div>}
          <div className="rs-pickgrid">{review.map((d) => <PickTile key={d.id} d={d} onPick={async () => { const p = pick; setPick(null); if (await act(d, "plan", { day: p.day, time: p.time })) toast(`Scheduled ${when(romeAt(p.day, p.time))}.`, { ms: 2400 }); }} />)}</div>
        </SheetBox>
      )}

      {viewer && (
        <Viewer ids={viewer.ids} id={viewer.id} byId={byId} now={now} act={act}
          onMove={(id) => setViewer((v) => v && { ...v, id })} onClose={() => setViewer(null)}
          onSchedule={(d) => setScheduling(d)} onForget={(d) => setConfirm(d)}
          onTrash={async (d) => { if (await act(d, "trash")) toast("Moved to Trash.", { ms: 6000, action: { label: "Undo", fn: () => { void act(d, "restore"); } } }); }} />
      )}
      {scheduling && <ScheduleSheet items={[scheduling]} reels={reels} now={now} slots={slots} act={act} onClose={() => setScheduling(null)} />}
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
