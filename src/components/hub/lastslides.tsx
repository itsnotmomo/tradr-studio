"use client";

// tradr__app → Last slides (#626, Mohamed 29 Dec 2026): "a smart way of organising these last slides so I can choose
// which ones to pair with which". The library (Liked · To judge · Out), Pair with posts, and Mix the rest for me.
// A last slide belongs to the library: a post in the Trash never takes it along. Only the last slide of an unscheduled
// draft can change here (the server checks it again), and nothing is posted or scheduled.

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Spinner } from "@/components/ui";
import { Icon } from "@/components/icons";
import { useToast } from "@/components/toast";
import { SheetBox } from "@/components/media/reels";
import { api } from "@/lib/client/api";
import { hrefOf, pageById } from "@/lib/hub";
import type { NewsDraft } from "@/lib/news";
import {
  LAST_SLIDES_HREF, LAST_SLIDES_PAGE, endingOf, latestMix, likedSlides, mixPlan, pairQueue, usedBy, whyNot,
  type LastSlide, type LastSlides, type SlideGroup,
} from "@/lib/lastslides";
import { useHub, type HubData } from "./data";
import { PageHead, TypeTabs } from "./hub";

const posts = (n: number) => `${n} post${n === 1 ? "" : "s"}`;
type Slim = Pick<NewsDraft, "id" | "slides" | "lastBefore" | "rev" | "updatedAt">;
type Res<T> = { ok: T; error?: undefined } | { ok?: undefined; error: string };

/** What he can do with last slides, keeping the cached data current. Every call says in words why it didn't work. */
export function useLastSlideActs() {
  const { mutate } = useHub();
  const call = useCallback(async <T,>(body: Record<string, unknown>, merge?: (x: HubData, r: T) => HubData): Promise<Res<T>> => {
    try {
      const r = await api<T>("/api/last-slides", { body });
      if (merge) await mutate((x) => x && merge(x, r), { revalidate: false });
      else await mutate();
      return { ok: r };
    } catch (e) {
      await mutate().catch(() => undefined);
      return { error: (e as Error).message };
    }
  }, [mutate]);
  return useMemo(() => {
    const one = (x: HubData, r: Slim) => ({ ...x, drafts: x.drafts.map((d) => (d.id === r.id ? { ...d, ...r } : d)) });
    return {
      judge: (slide: string, to: SlideGroup, note?: string) => call<LastSlides>({ action: "judge", slide, to, note }, (x, lastSlides) => ({ ...x, lastSlides })),
      put: (draft: string, slide: string) => call<Slim>({ action: "use", draft, slide }, one),
      back: (draft: string) => call<Slim>({ action: "back", draft }, one),
      mix: () => call<{ changed: number; left: number }>({ action: "mix" }),
      mixUndo: (mix: string) => call<{ changed: number; left: number }>({ action: "mixUndo", mix }),
    };
  }, [call]);
}

export function LastSlidesView() {
  return <Suspense><Library /></Suspense>;
}

// ---------- The library ----------

function Library() {
  const page = pageById(LAST_SLIDES_PAGE)!;
  const { data, error } = useHub();
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const { judge, mixUndo } = useLastSlideActs();
  const view = params.get("view");
  const out = view === "out";
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Said in the page, not in a toast: a toast would cover "Pair with posts" and the buttons of the next screen.
  const [did, setDid] = useState<Did | null>(null);
  const lib = data?.lastSlides;
  const drafts = useMemo(() => data?.drafts ?? [], [data]);
  const of = (g: SlideGroup) => (lib?.slides ?? []).filter((s) => s.group === g);
  const judging = of("judge").length;
  const mixed = useMemo(() => latestMix(drafts), [drafts]);
  const canPair = useMemo(() => (lib ? pairQueue(drafts, lib).length : 0), [drafts, lib]);
  const show = (v: string | null) => { setDid(null); router.replace(v ? `${LAST_SLIDES_HREF}?view=${v}` : LAST_SLIDES_HREF, { scroll: false }); };
  const push = (v: string) => { setDid(null); router.push(`${LAST_SLIDES_HREF}?view=${v}`, { scroll: false }); };
  const close = useCallback(() => router.replace(LAST_SLIDES_HREF, { scroll: false }), [router]);
  const opened = open ? lib?.slides.find((s) => s.id === open) ?? null : null;

  return (
    <div className="hb ls">
      <PageHead page={page} />
      <div className="hb-chan" role="tablist" aria-label="Channel">
        {page.channels.map((c) => (
          <Link key={c.id} href={hrefOf(page, c.types[0])} role="tab" aria-selected={c.id === "instagram"} className="hb-chan-b">
            <Icon name={c.id === "x" ? "xlogo" : "instagram"} size={17} />{c.label}
          </Link>
        ))}
      </div>
      <TypeTabs page={page} types={page.channels[0].types} active="last-slides" />

      {error && !data && <div className="hb-empty mt-4">Couldn&apos;t load. Check the connection and pull to refresh.</div>}
      {!data && !error && <div className="hb-loading"><Spinner size={20} /></div>}

      {lib && (
        <>
          <div className="hb-view ls-seg" role="tablist" aria-label="Last slides">
            <button role="tab" aria-selected={!out} onClick={() => show(null)}>Liked {of("liked").length}</button>
            <button role="tab" aria-selected={false} onClick={() => push("judge")}>To judge {judging}</button>
            <button role="tab" aria-selected={out} onClick={() => show("out")}>Out {of("out").length}</button>
          </div>

          {did && (
            <p className="ls-line" role="status">
              <span>{did.text}</span>
              {did.undo && <button disabled={busy} onClick={did.undo}>Undo</button>}
            </p>
          )}
          {mixed && !out && (
            <p className="ls-line" role="status">
              <span>Mixed {posts(mixed.ids.length)}.</span>
              <button disabled={busy} onClick={async () => {
                setBusy(true);
                const r = await mixUndo(mixed.mix);
                setBusy(false);
                if (r.error !== undefined) toast(r.error, { tone: "error" });
                else setDid({ text: `${posts(r.ok.changed)} put back as ${r.ok.changed === 1 ? "it was" : "they were"}.${r.ok.left ? ` ${posts(r.ok.left)} changed since, left alone.` : ""}` });
              }}>{busy ? <Spinner /> : "Undo"}</button>
            </p>
          )}

          {out ? (
            <>
              <p className="hb-sub mt-2">You said no to these. They are never offered on a post.</p>
              <Slides list={of("out")} drafts={drafts} onOpen={setOpen} empty="Nothing here." quiet />
            </>
          ) : (
            <>
              <h2 className="ls-h">Fits any post</h2>
              <Slides list={likedSlides(lib, "any")} drafts={drafts} onOpen={setOpen} empty="None yet." />
              <h2 className="ls-h">Made for one post</h2>
              <Slides list={likedSlides(lib, "one")} drafts={drafts} onOpen={setOpen} empty="None yet." />
              <div className="ls-stick">
                <button className="btn primary ls-big" disabled={!canPair} onClick={() => push("pair")}>{canPair ? "Pair with posts" : "No drafts to pair"}</button>
              </div>
            </>
          )}

          {opened && (
            <SlideSheet s={opened} drafts={drafts} onClose={() => setOpen(null)} onBack={async () => {
              const r = await judge(opened.id, "liked");
              setOpen(null);
              if (r.error !== undefined) toast(r.error, { tone: "error" });
              else {
                setDid({ text: `${opened.name} is in Liked again.`, undo: async () => {
                  setBusy(true);
                  const u = await judge(opened.id, "out");
                  setBusy(false);
                  setDid(u.error !== undefined ? { text: u.error, bad: true } : null);
                } });
                window.scrollTo(0, 0);
              }
            }} />
          )}
          {view === "pair" && <Pair data={data!} lib={lib} onClose={close} />}
          {view === "judge" && <Judge lib={lib} onClose={close} />}
        </>
      )}
    </div>
  );
}

function Slides({ list, drafts, onOpen, empty, quiet }: { list: LastSlide[]; drafts: NewsDraft[]; onOpen: (id: string) => void; empty: string; quiet?: boolean }) {
  if (!list.length) return <p className="hb-sub">{empty}</p>;
  return (
    <div className="ls-grid">
      {list.map((s) => {
        const used = usedBy(s, drafts);
        return (
          <button key={s.id} className="ls-tile" onClick={() => onOpen(s.id)}>
            <img src={s.url} alt="" loading="lazy" />
            <b>{s.name}</b>
            <span>{used.length === 1 ? used[0].title : used.length ? `on ${posts(used.length)}` : quiet ? s.madeFor ?? "" : "not used yet"}</span>
          </button>
        );
      })}
    </div>
  );
}

/** One last slide, big, with the posts that use it. */
function SlideSheet({ s, drafts, onClose, onBack }: { s: LastSlide; drafts: NewsDraft[]; onClose: () => void; onBack: () => Promise<void> }) {
  const used = usedBy(s, drafts);
  const page = pageById(LAST_SLIDES_PAGE)!;
  const [busy, setBusy] = useState(false);
  return (
    <SheetBox title={s.name} onClose={onClose}>
      <img className="ls-full" src={s.url} alt={s.name} />
      {s.madeFor && <p className="ls-made">Made for: {s.madeFor}</p>}
      {s.note && <p className="ls-made">Your note: “{s.note}”</p>}
      {s.group === "liked" && <p className="ls-uh">{used.length ? `On ${posts(used.length)}` : "Not used yet"}</p>}
      {used.map((d) => (
        <Link key={d.id} className="ls-use" href={`${hrefOf(page, "posts")}?id=${d.id}`}>
          <img src={d.slides[0].url} alt="" loading="lazy" /><span>{d.title}</span><Icon name="right" size={16} />
        </Link>
      ))}
      {s.group === "out" && (
        <button className="btn primary ls-big mt-3" disabled={busy} onClick={async () => { setBusy(true); await onBack(); }}>{busy ? <Spinner /> : "Bring back to Liked"}</button>
      )}
    </SheetBox>
  );
}

// ---------- Full-screen steps ----------

function Screen({ title, sub, count, onClose, children, foot }: { title: string; sub?: string; count?: string; onClose: () => void; children: ReactNode; foot: ReactNode }) {
  useEffect(() => {
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => { document.documentElement.style.overflow = prev; window.removeEventListener("keydown", k); };
  }, [onClose]);
  return (
    <div className="ls-screen" role="dialog" aria-modal="true" aria-label={title}>
      <header className="ls-top">
        <div className="min-w-0"><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
        {count && <span>{count}</span>}
        <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" size={20} /></button>
      </header>
      <div className="ls-body">{children}</div>
      <footer className="ls-foot">{foot}</footer>
    </div>
  );
}

/** What just happened, with its Undo, inside the screen (a toast would cover the buttons on a phone). */
type Did = { text: string; undo?: () => Promise<void>; bad?: boolean };
function DidLine({ did, busy }: { did: Did | null; busy: boolean }) {
  return (
    <p className="ls-line slim" role={did?.bad ? "alert" : "status"} data-bad={did?.bad || undefined}>
      {did && <span>{did.text}</span>}
      {did?.undo && <button disabled={busy} onClick={did.undo}>Undo</button>}
    </p>
  );
}

/** First and last slide side by side, and the liked last slides to try. */
function TryRow({ draft, lib, sel, onPick }: { draft: NewsDraft; lib: LastSlides; sel: string | null; onPick: (id: string) => void }) {
  // Ready for any post first, then the ones made for one post.
  const liked = [...likedSlides(lib, "any"), ...likedSlides(lib, "one")];
  const now = endingOf(draft, lib);
  const chosen = liked.find((s) => s.id === sel);
  const last = chosen?.url ?? draft.slides.at(-1)!.url;
  return (
    <>
      <div className="ls-pair">
        <figure><img src={draft.slides[0].url} alt="First slide" /><figcaption>First slide</figcaption></figure>
        <figure data-on={!!chosen || undefined}><img src={last} alt="Last slide" /><figcaption>Last slide: {chosen?.name ?? now?.name ?? "the old one"}</figcaption></figure>
      </div>
      <div className="ls-uh">Tap one to try it</div>
      <div className="ls-row">
        {liked.map((s) => (
          <button key={s.id} aria-pressed={s.id === sel} onClick={() => onPick(s.id)} aria-label={s.name}><img src={s.url} alt="" /></button>
        ))}
      </div>
      {liked.length > 3 && <p className="ls-made">Swipe for more</p>}
    </>
  );
}
const likedEnding = (d: NewsDraft, lib: LastSlides) => { const s = endingOf(d, lib); return s?.group === "liked" ? s.id : null; };

// ---------- Pair with posts ----------

function Pair({ data, lib, onClose }: { data: HubData; lib: LastSlides; onClose: () => void }) {
  const { put, back } = useLastSlideActs();
  // The list is fixed when he starts, so a save never reshuffles the posts under his thumb.
  const [ids] = useState(() => pairQueue(data.drafts, lib).map((d) => d.id));
  const [i, setI] = useState(0);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [did, setDid] = useState<Did | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { top.current?.scrollIntoView({ block: "end" }); }, [i]);
  const d = data.drafts.find((x) => x.id === ids[i]);
  const no = d ? whyNot(d, lib) : i < ids.length ? "This post isn't there any more." : null;
  const cur = d ? likedEnding(d, lib) : null;
  const sel = d ? picks[d.id] ?? cur : null;
  const toMix = mixPlan(data.drafts, lib).picks.length;
  const next = () => setI((n) => n + 1);

  const save = async () => {
    if (!d || !sel || busy) return;
    if (sel === cur) { setDid(null); next(); return; }
    setBusy(true);
    const r = await put(d.id, sel);
    setBusy(false);
    if (r.error !== undefined) { setDid({ text: r.error, bad: true }); return; }
    const at = i;
    setDid({ text: `Saved: ${d.title}`, undo: async () => {
      setBusy(true);
      const u = await back(d.id);
      setBusy(false);
      if (u.error !== undefined) { setDid({ text: u.error, bad: true }); return; }
      setPicks((p) => { const q = { ...p }; delete q[d.id]; return q; });
      setI(at);
      setDid({ text: "Put back as it was." });
    } });
    next();
  };

  const mixBtn = <button className="btn ls-big" disabled={busy || !toMix} onClick={() => setAsking(true)}>Mix the rest for me</button>;
  const done = i >= ids.length;
  return (
    <>
      <Screen title="Pair" sub={done ? undefined : d?.title} count={done ? undefined : `Post ${i + 1} of ${ids.length}`} onClose={onClose} foot={
        <>
          <DidLine did={did} busy={busy} />
          {done ? (
            <>
              <button className="btn primary ls-big" onClick={onClose}>Done</button>
              {toMix > 0 && mixBtn}
            </>
          ) : (
            <>
              <button className="btn primary ls-big" disabled={busy || !sel || !!no} onClick={save}>{busy ? <Spinner /> : sel ? "Use this, next post" : "Tap a last slide first"}</button>
              <div className="ls-two">
                <button className="btn ls-big" disabled={busy} onClick={() => { setDid(null); next(); }}>Skip</button>
                {mixBtn}
              </div>
            </>
          )}
        </>
      }>
        <div ref={top} />
        {done ? (
          <div className="ls-end"><b>That was the last post.</b><span>{toMix ? `${posts(toMix)} still ${toMix === 1 ? "has" : "have"} the old ending.` : "No post has the old ending any more."}</span></div>
        ) : no || !d ? (
          <div className="ls-end"><b>{no}</b><span>Skip to the next post.</span></div>
        ) : (
          <TryRow key={d.id} draft={d} lib={lib} sel={sel} onPick={(s) => setPicks((p) => ({ ...p, [d.id]: s }))} />
        )}
      </Screen>
      {asking && <MixSheet drafts={data.drafts} lib={lib} onClose={() => setAsking(false)} onDone={onClose} />}
    </>
  );
}

function MixSheet({ drafts, lib, onClose, onDone }: { drafts: NewsDraft[]; lib: LastSlides; onClose: () => void; onDone: () => void }) {
  const { mix } = useLastSlideActs();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { picks, left } = mixPlan(drafts, lib);
  const n = picks.length;
  return (
    <SheetBox title={`Mix ${posts(n)}?`} onClose={onClose}>
      <p className="text-[14.5px] muted mb-2">{n === 1 ? "The post that still has the old ending gets" : `The ${n} posts that still have the old ending get`} a last slide you like from “Fits any post”, never the same one twice in a row.</p>
      <p className="text-[14.5px] muted mb-4">Posts you already paired stay as they are. One Undo puts all of them back.{left ? ` ${posts(left)} would repeat the one next to ${left === 1 ? "it" : "them"}, so ${left === 1 ? "it stays" : "they stay"} as is.` : ""}</p>
      <div className="ls-two">
        <button className="btn ls-big" onClick={onClose}>Cancel</button>
        <button className="btn primary ls-big" disabled={busy || !n} onClick={async () => {
          setBusy(true);
          const r = await mix();
          if (r.error !== undefined) { toast(r.error, { tone: "error" }); onClose(); return; }
          if (r.ok.left) toast(`${posts(r.ok.left)} left as ${r.ok.left === 1 ? "it is" : "they are"}.`);
          onDone();
          window.scrollTo(0, 0); // the "Mixed … Undo" line is at the top
        }}>{busy ? <Spinner /> : `Mix ${posts(n)}`}</button>
      </div>
    </SheetBox>
  );
}

// ---------- To judge ----------

function Judge({ lib, onClose }: { lib: LastSlides; onClose: () => void }) {
  const { judge } = useLastSlideActs();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [did, setDid] = useState<Did | null>(null);
  const [busy, setBusy] = useState(false);
  const list = lib.slides.filter((s) => s.group === "judge");
  const s = list[0];
  const say = async (to: "liked" | "out") => {
    if (!s || busy) return;
    setBusy(true);
    const r = await judge(s.id, to, notes[s.id] ?? s.note ?? "");
    setBusy(false);
    if (r.error !== undefined) { setDid({ text: r.error, bad: true }); return; }
    setDid({ text: `${s.name}: ${to === "liked" ? "in Liked" : "out"}`, undo: async () => {
      setBusy(true);
      const u = await judge(s.id, "judge");
      setBusy(false);
      setDid(u.error !== undefined ? { text: u.error, bad: true } : null);
    } });
  };
  return (
    <Screen title="To judge" sub={s ? "New last slides from Sara, one by one" : undefined} count={s ? `${list.length} left` : undefined} onClose={onClose} foot={
      <>
        <DidLine did={did} busy={busy} />
        {s ? (
          <div className="ls-two">
            <button className="btn ls-big" disabled={busy} onClick={() => say("out")}>Not this</button>
            <button className="btn primary ls-big" disabled={busy} onClick={() => say("liked")}>Keep it</button>
          </div>
        ) : <button className="btn primary ls-big" onClick={onClose}>Done</button>}
      </>
    }>
      {s ? (
        <div key={s.id} className="ls-judge">
          <img className="ls-full" src={s.url} alt={s.name} />
          <div>
            <b className="ls-jn">{s.name}</b>
            <p className="ls-made">{s.madeFor ? `Made for: ${s.madeFor}` : "Fits any post"}</p>
            <input className="ls-note" type="text" placeholder="Say what to change (optional)" aria-label="Say what to change (optional)" maxLength={2000}
              value={notes[s.id] ?? s.note ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [s.id]: e.target.value }))} />
          </div>
        </div>
      ) : <div className="ls-end"><b>Nothing to judge.</b><span>New last slides from Sara show up here.</span></div>}
    </Screen>
  );
}

// ---------- On one post: Change last slide ----------

export function ChangeLast({ draft, lib, onClose }: { draft: NewsDraft; lib: LastSlides; onClose: () => void }) {
  const { put } = useLastSlideActs();
  const toast = useToast();
  const cur = likedEnding(draft, lib);
  const [sel, setSel] = useState<string | null>(cur);
  const [busy, setBusy] = useState(false);
  return (
    <SheetBox title="Change last slide" onClose={onClose}>
      <TryRow draft={draft} lib={lib} sel={sel} onPick={setSel} />
      <button className="btn primary ls-big mt-3" disabled={busy || !sel || sel === cur} onClick={async () => {
        setBusy(true);
        const r = await put(draft.id, sel!);
        setBusy(false);
        if (r.error !== undefined) { toast(r.error, { tone: "error" }); return; }
        toast("Last slide changed.", { ms: 1800 });
        onClose();
      }}>{busy ? <Spinner /> : !sel || sel === cur ? "Tap another last slide" : "Use this"}</button>
    </SheetBox>
  );
}
