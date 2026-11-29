"use client";

// Reels (29 Nov 2026, Mohamed): reels apart from News. Three columns: Drafts (grouped by look) / Scheduled (a week
// planner, 2 slots a day) / Posted, plus a folded Rejected list. Taps only (drag and drop didn't work on his iPhone):
// tap a reel to pick it, tap an empty slot to PLACE it there (saved, not scheduled, the poster never sees it), tap a
// placed reel for Schedule / Move / Back to drafts / Download. A scheduled reel is handed to the poster (Instagram's own
// scheduler) 2 hours before its slot; from then on it's locked in place.
// Reads like the board: on opening, on coming back to the tab, every 2 minutes while open (useNews).

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Spinner } from "@/components/ui";
import { Icon } from "@/components/icons";
import { useToast } from "@/components/toast";
import { api } from "@/lib/client/api";
import { isReel, platformState, type NewsDraft } from "@/lib/news";
import { LOOKS, LOOK_LABEL, PLAN_MIN_LEAD_MS, slotAt, slotTimes, weekDays, weekOf, type ReelLook } from "@/lib/reels";
import { PostCard, useNews, type Act, type Data } from "./board";

const KEY = "/api/news";
const DAY_FMT = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const WHEN = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const dayLabel = (day: string) => DAY_FMT.format(new Date(`${day}T12:00:00Z`));

type Col = "drafts" | "placed" | "scheduled" | "posted" | "rejected";
/** Which column a reel sits in. Planned or on its way to Instagram = Scheduled. */
function colOf(d: NewsDraft, now: number): Col {
  if (d.status === "rejected") return "rejected";
  const s = platformState(d, "ig", now);
  if (s === "posted") return "posted";
  if (d.plan || s === "scheduled" || s === "posting") return "scheduled";
  if (d.placed) return "placed";
  return "drafts";
}
/** Locked = already handed to the poster or Instagram: it can't be dragged any more. */
const locked = (d: NewsDraft) => !!d.post;
const thumb = (d: NewsDraft) => d.slides[0]?.poster || null;

export function Reels() {
  return <Suspense><ReelsView /></Suspense>;
}

function ReelsView() {
  const { data, error, mutate } = useNews();
  const toast = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const open = params.get("id");
  const [week, setWeek] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [showRejected, setShowRejected] = useState(false);
  const now = data?.now ?? 0;
  const [clock, setClock] = useState(0);
  useEffect(() => { const t = setInterval(() => setClock(Date.now()), 60e3); return () => clearInterval(t); }, []);
  const tnow = Math.max(now, clock);

  const reels = useMemo(() => (data?.drafts ?? []).filter(isReel), [data]);
  const slots = slotTimes(data?.desk.reelSlots);
  const cols = useMemo(() => {
    const out: Record<Col, NewsDraft[]> = { drafts: [], placed: [], scheduled: [], posted: [], rejected: [] };
    for (const d of reels) out[colOf(d, tnow)].push(d);
    out.drafts.sort((a, b) => b.createdAt - a.createdAt);
    out.scheduled.sort((a, b) => (a.plan?.at ?? a.post?.igAt ?? 0) - (b.plan?.at ?? b.post?.igAt ?? 0));
    out.posted.sort((a, b) => (b.post?.igAt ?? b.postedAt ?? 0) - (a.post?.igAt ?? a.postedAt ?? 0));
    out.rejected.sort((a, b) => b.updatedAt - a.updatedAt);
    return out;
  }, [reels, tnow]);

  const act: Act = async (d, action, note, extra) => {
    try {
      const next = await api<NewsDraft>(`${KEY}/${d.id}`, { method: "POST", body: { action, note, ...extra } });
      await mutate((x) => x && { ...x, drafts: x.drafts.map((y) => (y.id === d.id ? next : y)) }, { revalidate: false });
      return true;
    } catch (e) {
      toast((e as Error).message, { tone: "error" });
      await mutate();
      return false;
    }
  };
  const remove = async (d: NewsDraft) => {
    try {
      await api(`${KEY}/${d.id}`, { method: "DELETE" });
      await mutate((x) => x && { ...x, drafts: x.drafts.filter((y) => y.id !== d.id) }, { revalidate: false });
    } catch (e) { toast((e as Error).message, { tone: "error" }); }
  };

  /** What sits in a slot: a scheduled reel first, else a placed one. */
  const occupant = (day: string, slot: 0 | 1) =>
    reels.find((d) => d.status !== "rejected" && d.plan?.day === day && d.plan.slot === slot)
    ?? reels.find((d) => d.status !== "rejected" && !d.plan && d.placed?.day === day && d.placed.slot === slot) ?? null;

  const pickedD = picked ? reels.find((x) => x.id === picked) ?? null : null;
  const menuD = menu ? reels.find((x) => x.id === menu) ?? null : null;

  /** Tap on an empty slot with a reel picked: place it (or, for a scheduled reel being moved, schedule it there). */
  const putIn = async (day: string, slot: 0 | 1) => {
    const d = pickedD;
    if (!d) { toast("Tap a reel in Drafts first, then tap a slot.", { ms: 2200 }); return; }
    setPicked(null);
    if (d.plan) {
      if (await act(d, "plan", undefined, { day, slot })) toast(`Scheduled ${WHEN.format(slotAt(day, slot, slots))} Rome.`, { ms: 2200 });
    } else if (await act(d, "place", undefined, { day, slot })) toast("Placed. Not scheduled yet: tap it to schedule.", { ms: 2400 });
  };
  const schedule = async (d: NewsDraft) => {
    if (!d.placed) return;
    const at = slotAt(d.placed.day, d.placed.slot, slots);
    if (await act(d, "plan", undefined, { day: d.placed.day, slot: d.placed.slot })) toast(`Scheduled ${WHEN.format(at)} Rome.`, { ms: 2200 });
  };

  const openD = open ? reels.find((x) => x.id === open) ?? null : null;
  const openReel = (d: NewsDraft) => router.replace(`/reels?id=${d.id}`, { scroll: false });
  const closeReel = () => router.replace("/reels", { scroll: false });

  return (
    <div className="media news reels mx-auto w-full max-w-[1280px] px-3 md:px-8 pt-5 md:pt-9 pb-24">
      <header className="flex items-center gap-3">
        <span className="media-pf"><Icon name="reels" size={20} /></span>
        <div className="flex-1 min-w-0">
          <h1 className="serif text-[30px] md:text-[34px] leading-none">Reels</h1>
          <p className="text-[13px] muted mt-1 truncate">@tradr__app · tap a reel, then tap a slot</p>
        </div>
      </header>

      {error && <p className="text-[13px] text-[var(--danger)] py-6">{error.message}</p>}
      {!data && !error && <div className="py-20 flex justify-center muted"><Spinner size={20} /></div>}

      {pickedD && (
        <div className="reels-picked" role="status">
          <div className="min-w-0 flex-1"><div className="text-[12px] muted">Tap an empty slot for</div><div className="reel-title">{pickedD.title}</div></div>
          <button className="btn sm ghost" onClick={() => setPicked(null)}>Cancel</button>
        </div>
      )}

      {data && (
        <div className="reels-cols">
          <DraftsColumn drafts={cols.drafts} rejected={cols.rejected} showRejected={showRejected} setShowRejected={setShowRejected}
            onOpen={openReel} act={act} now={tnow} picked={picked} onPick={(d) => setPicked((x) => (x === d.id ? null : d.id))} />
          <section className="reels-col">
            <ColHead title="Scheduled" count={cols.scheduled.length} />
            <Planner week={week} setWeek={setWeek} now={tnow} slots={slots} reels={reels} occupant={occupant} onOpen={openReel}
              picked={pickedD} onSlot={putIn} onReel={(d) => (locked(d) ? openReel(d) : setMenu(d.id))}
              onSlots={async (times) => {
                try {
                  const desk = await api<Data["desk"]>("/api/news/desk", { method: "POST", body: { action: "reelSlots", times } });
                  await mutate((x) => x && { ...x, desk }, { revalidate: true });
                  toast(`Slots: ${times.join(" and ")} Rome.`, { ms: 2000 });
                } catch (e) { toast((e as Error).message, { tone: "error" }); }
              }} />
          </section>
          <section className="reels-col">
            <ColHead title="Posted" count={cols.posted.length} />
            {cols.posted.length === 0 ? <div className="media-empty">Nothing posted yet.</div>
              : <div className="reels-list">{cols.posted.map((d) => <ReelCard key={d.id} d={d} now={tnow} onOpen={openReel} />)}</div>}
          </section>
        </div>
      )}

      {menuD && (
        <div className="reels-menu" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setMenu(null); }}>
          <div className="reels-menu-in">
            <ReelCard d={menuD} now={tnow} compact />
            <div className="reels-menu-acts">
              {menuD.plan ? (
                <button className="btn" onClick={async () => { setMenu(null); if (await act(menuD, "unplan", undefined, { keep: true })) toast("Unscheduled. Still placed in its slot.", { ms: 2200 }); }}>Unschedule</button>
              ) : (
                <button className="btn primary" onClick={() => { setMenu(null); void schedule(menuD); }}>Schedule</button>
              )}
              <button className="btn" onClick={() => { setMenu(null); setPicked(menuD.id); }}>Move</button>
              {!menuD.plan && <button className="btn" onClick={async () => { setMenu(null); if (await act(menuD, "unplace")) toast("Back in Drafts.", { ms: 2000 }); }}>Back to drafts</button>}
              <a className="btn" href={menuD.slides[0]?.url ? `${menuD.slides[0].url}?download=1` : undefined}>Download</a>
              <button className="btn ghost" onClick={() => { setMenu(null); openReel(menuD); }}>Open</button>
              <button className="btn ghost" onClick={() => setMenu(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {openD && (
        <div className="reels-sheet" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) closeReel(); }}>
          <div className="reels-sheet-in">
            <div className="flex items-center gap-2 pb-3">
              <button className="btn sm" onClick={closeReel}>← Back</button>
              <span className="flex-1" />
              <LookPicker d={openD} act={act} />
              {openD.plan && !locked(openD) && <button className="btn sm ghost" onClick={() => act(openD, "unplan", undefined, { keep: true })}>Unschedule</button>}
            </div>
            <PostCard d={openD} s={platformState(openD, "ig", tnow)} platform="ig" reels end={null} now={tnow} act={act} remove={async (d) => { await remove(d); closeReel(); }} />
          </div>
        </div>
      )}
    </div>
  );
}

function ColHead({ title, count }: { title: string; count: number }) {
  return <h2 className="reels-colhead">{title}{count > 0 && <span>{count}</span>}</h2>;
}

// ---------- Drafts: grouped by look ----------

function DraftsColumn({ drafts, rejected, showRejected, setShowRejected, onOpen, act, now, picked, onPick }: {
  drafts: NewsDraft[]; rejected: NewsDraft[]; showRejected: boolean; setShowRejected: (f: (x: boolean) => boolean) => void;
  onOpen: (d: NewsDraft) => void; act: Act; now: number; picked: string | null; onPick: (d: NewsDraft) => void;
}) {
  const groups: { key: ReelLook | "other"; label: string; items: NewsDraft[] }[] = [
    ...LOOKS.map((l) => ({ key: l.key, label: l.label, items: drafts.filter((d) => d.look === l.key) })),
    { key: "other" as const, label: "Other", items: drafts.filter((d) => !d.look) },
  ].filter((g) => g.items.length > 0);
  return (
    <section className="reels-col reels-drafts">
      <ColHead title="Drafts" count={drafts.length} />
      {groups.length === 0 && <div className="media-empty">No drafts waiting.</div>}
      {groups.map((g) => (
        <div key={g.key} className="reels-group">
          <h3>{g.label} <span>{g.items.length}</span></h3>
          <div className="reels-strip">{g.items.map((d) => <ReelCard key={d.id} d={d} now={now} onTap={onPick} onOpen={onOpen} picked={picked === d.id} />)}</div>
        </div>
      ))}
      {rejected.length > 0 && (
        <div className="reels-group">
          <button className="media-more" onClick={() => setShowRejected((x) => !x)}>Rejected · {rejected.length} {showRejected ? "▴" : "▾"}</button>
          {showRejected && (
            <div className="reels-list">
              {rejected.map((d) => (
                <div key={d.id} className="reels-rejected">
                  <ReelCard d={d} now={now} onOpen={onOpen} />
                  <button className="btn sm" onClick={() => act(d, "reopen")}>Restore</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** One reel: its cover, title, look and state, and the Download button. */
function ReelCard({ d, now, onOpen, onTap, picked = false, compact = false }: {
  d: NewsDraft; now: number; onOpen?: (d: NewsDraft) => void; onTap?: (d: NewsDraft) => void; picked?: boolean; compact?: boolean;
}) {
  const t = thumb(d);
  const s = platformState(d, "ig", now);
  const line = d.plan && !d.post ? `Scheduled ${WHEN.format(d.plan.at)}`
    : d.placed ? "Placed · not scheduled"
    : s === "posting" ? "Handing to Instagram…"
    : s === "scheduled" && d.post ? `On Instagram's schedule · ${WHEN.format(d.post.igAt)}`
    : s === "posted" && d.post?.igAt ? `Went live ${WHEN.format(d.post.igAt)}`
    : s === "failed" ? "Posting failed: open it"
    : s === "rejected" ? "Rejected" : d.look ? LOOK_LABEL[d.look] : "Reel";
  return (
    <div className={`reel-card${compact ? " compact" : ""}`} data-picked={picked ? "" : undefined}>
      {/* The whole card is one big tap target (a real button: iOS Safari doesn't send taps to plain boxes). */}
      {(onTap || onOpen) && <button type="button" className="reel-hit" aria-label={d.title} aria-pressed={onTap ? picked : undefined}
        onClick={() => (onTap ? onTap(d) : onOpen?.(d))} />}
      <div className="reel-thumb">{t ? <img src={t} alt="" draggable={false} /> : <Icon name="reels" size={18} />}</div>
      <div className="reel-meta">
        <div className="reel-title">{d.title}</div>
        <div className="reel-line">{line}{d.post?.state === "failed" ? " ⚠" : ""}</div>
        {picked && <div className="reel-line reel-pickedline">Picked · now tap an empty slot</div>}
        {!compact && (
          <span className="reel-acts" onClick={(e) => e.stopPropagation()}>
            {onTap && onOpen && <button type="button" className="reel-dl" onClick={() => onOpen(d)}>Open</button>}
            <a className="reel-dl" href={d.slides[0]?.url ? `${d.slides[0].url}?download=1` : undefined}>Download video</a>
          </span>
        )}
      </div>
    </div>
  );
}

function LookPicker({ d, act }: { d: NewsDraft; act: Act }) {
  return (
    <select className="reels-look" value={d.look ?? ""} onChange={(e) => e.target.value && act(d, "look", undefined, { look: e.target.value })} aria-label="Look">
      {!d.look && <option value="">Look…</option>}
      {LOOKS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
    </select>
  );
}

// ---------- The week planner: Monday to Sunday, 2 slots a day ----------

function Planner({ week, setWeek, now, slots, reels, occupant, onOpen, onSlots, picked, onSlot, onReel }: {
  week: number; setWeek: (f: (w: number) => number) => void; now: number; slots: [string, string]; reels: NewsDraft[];
  occupant: (day: string, slot: 0 | 1) => NewsDraft | null; onOpen: (d: NewsDraft) => void; onSlots: (t: string[]) => void;
  picked: NewsDraft | null; onSlot: (day: string, slot: 0 | 1) => void; onReel: (d: NewsDraft) => void;
}) {
  const monday = weekOf(now, week);
  const days = weekDays(monday);
  const [edit, setEdit] = useState(false);
  const [t0, setT0] = useState(slots[0]); const [t1, setT1] = useState(slots[1]);
  // Reels on Instagram's schedule that weren't planned here (posted the old way): shown on their day, not in a slot.
  const extra = (day: string) => reels.filter((d) => !d.plan && d.post && d.status !== "rejected" && d.post.igAt > now && romeDayOf(d.post.igAt) === day);
  return (
    <div className="reels-planner">
      <div className="reels-weeknav">
        <button className="btn sm" onClick={() => setWeek((w) => w - 1)} aria-label="Previous week">‹</button>
        <div className="flex-1 text-center text-[13.5px] font-semibold">
          {week === 0 ? "This week" : week === 1 ? "Next week" : week === -1 ? "Last week" : `Week of ${dayLabel(monday)}`}
          <div className="text-[11.5px] faint font-normal">{dayLabel(days[0])} – {dayLabel(days[6])}</div>
        </div>
        <button className="btn sm" onClick={() => setWeek((w) => w + 1)} aria-label="Next week">›</button>
      </div>
      <div className="reels-slotset">
        {edit ? (
          <>
            <input type="time" value={t0} onChange={(e) => setT0(e.target.value)} aria-label="First slot" />
            <input type="time" value={t1} onChange={(e) => setT1(e.target.value)} aria-label="Second slot" />
            <button className="btn sm" onClick={() => { onSlots([t0, t1]); setEdit(false); }}>Save</button>
            <button className="btn sm ghost" onClick={() => setEdit(false)}>Cancel</button>
          </>
        ) : (
          <button className="reels-slotbtn" onClick={() => { setT0(slots[0]); setT1(slots[1]); setEdit(true); }}>Slots every day: <b>{slots[0]}</b> and <b>{slots[1]}</b> Rome · change</button>
        )}
      </div>
      {days.map((day) => (
        <div key={day} className="reels-day" data-today={romeDayOf(now) === day ? "" : undefined}>
          <div className="reels-dayname">{dayLabel(day)}</div>
          <div className="reels-slots">
            {([0, 1] as const).map((slot) => (
              <Slot key={slot} time={slots[slot]} past={slotAt(day, slot, slots) - now < PLAN_MIN_LEAD_MS} d={occupant(day, slot)} now={now}
                picked={picked} onEmpty={() => onSlot(day, slot)} onReel={onReel} />
            ))}
          </div>
          {extra(day).map((d) => <div key={d.id} className="reels-extra"><ReelCard d={d} now={now} onOpen={onOpen} compact /></div>)}
        </div>
      ))}
    </div>
  );
}

function Slot({ time, past, d, now, picked, onEmpty, onReel }: {
  time: string; past: boolean; d: NewsDraft | null; now: number; picked: NewsDraft | null; onEmpty: () => void; onReel: (d: NewsDraft) => void;
}) {
  const state = !d ? "empty" : d.plan || d.post ? "scheduled" : "placed";
  return (
    <div className="reels-slot" data-state={state} data-past={past ? "" : undefined} data-ready={!d && !past && picked ? "" : undefined}>
      <span className="reels-slottime">{time}</span>
      {d ? (
        <>
          <span className="reels-slotbadge">{state === "scheduled" ? "Scheduled" : "Placed"}</span>
          <ReelCard d={d} now={now} compact onOpen={onReel} />
        </>
      ) : past ? <span className="reels-slotempty">—</span>
        : <button type="button" className="reels-slotbtn-empty" onClick={onEmpty}>{picked ? "Put it here" : "Empty"}</button>}
    </div>
  );
}

const ROME_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" });
const romeDayOf = (ms: number) => (ms ? ROME_DAY.format(ms) : "");
