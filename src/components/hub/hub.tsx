"use client";

// Tradr Media v3 (4 Dec 2026, #432): a showroom plus scheduling. One screen per page and content type:
//   page header (handle, bio, links) → channel → type tabs → the current slot → the gallery (Draft · Scheduled · Posted)
//   → Inspiration (other people's content, with "Make this exact" / "Make it with changes" / "Make our own") → Taste.
// No editing here: creation and changes happen in HQ with Sara. Phone and desktop are both first-class.

import Link from "next/link";
import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Spinner } from "@/components/ui";
import { Icon } from "@/components/icons";
import { romeDay } from "@/lib/reels";
import { HUB_PAGES, STATE_LABEL, TYPE_LABEL, TYPE_ONE, typeInText, channelOf, hrefOf, pageById, typesOf, type HubPage, type ItemState, type TypeId } from "@/lib/hub";
import { tasteFor } from "@/lib/taste";
import { nextFree, slotWord } from "@/lib/daily";
import { galleryOf, locate, reviewList, sortG, useHub, useNow, REVIEW_HREF, REVIEW_PAGE, type G, type Pitch } from "./data";
import { api } from "@/lib/client/api";
import { useToast } from "@/components/toast";
import { Viewer } from "./viewer";
import { Inspiration } from "./inspiration";
import { XPost, XProfile, xLook, type XLook } from "./xpost";
import { dayLabel, dayTime, relDay, timeOf } from "./fmt";
import { LAST_SLIDES_HREF, LAST_SLIDES_PAGE } from "@/lib/lastslides";
import { NEWSLETTER, draftAtFor, isNewsletter, nextSendAt, sendDay, type NewsletterType } from "@/lib/newsletter";

export function HubView({ pageId, type }: { pageId: string; type: TypeId }) {
  return <Suspense><Hub pageId={pageId} type={type} /></Suspense>;
}

type Filter = ItemState | "all";

function Hub({ pageId, type }: { pageId: string; type: TypeId }) {
  const page = pageById(pageId)!;
  const { data, error } = useHub();
  const now = useNow(data?.now);
  const router = useRouter();
  const params = useSearchParams();
  const openId = params.get("id");
  const [filter, setFilter] = useState<Filter>("all");

  const all = useMemo(() => (data ? sortG(galleryOf(data, page, type, now)) : []), [data, page, type, now]);
  const shown = filter === "all" ? all : all.filter((g) => g.state === filter);
  const counts = useMemo(() => ({ draft: all.filter((g) => g.state === "draft").length, scheduled: all.filter((g) => g.state === "scheduled").length, posted: all.filter((g) => g.state === "posted").length }), [all]);

  // A deep link (?id=…, e.g. from a phone notification) to something that lives in another gallery: go there.
  useEffect(() => {
    if (!data || !openId || all.some((g) => g.id === openId)) return;
    const at = locate(data, openId, now);
    if (at && (at.page.id !== page.id || at.type !== type)) router.replace(`${hrefOf(at.page, at.type)}?id=${openId}`);
  }, [data, openId, all, now, page.id, type, router]);

  const open = (id: string | null) => {
    const q = new URLSearchParams(params.toString());
    if (id) q.set("id", id); else q.delete("id");
    router.replace(`${hrefOf(page, type)}${q.toString() ? `?${q}` : ""}`, { scroll: false });
  };
  const viewing = openId && all.some((g) => g.id === openId) ? openId : null;
  // #432 (Mohamed, 6 Dec 2026): tradr markets → Reels has a Covers view, the reels as Instagram's reels tab shows them.
  const coversOk = page.id === "tradr_social" && type === "reels";
  const covers = coversOk && params.get("view") === "covers";
  const setView = (v: "list" | "covers") => {
    const q = new URLSearchParams(params.toString());
    if (v === "covers") q.set("view", "covers"); else q.delete("view");
    router.replace(`${hrefOf(page, type)}${q.toString() ? `?${q}` : ""}`, { scroll: false });
  };
  const channel = page.channels.find((c) => c.id === channelOf(type))!;

  return (
    <div className="hb">
      <PageHead page={page} />

      {page.channels.length > 1 && (
        <div className="hb-chan" role="tablist" aria-label="Channel">
          {page.channels.map((c) => (
            <Link key={c.id} href={hrefOf(page, c.types[0])} role="tab" aria-selected={c.id === channel.id} className="hb-chan-b">
              <Icon name={c.id === "telegram" ? "send" : c.id === "email" ? "mail" : c.id === "x" ? "xlogo" : "instagram"} size={17} />{c.label}
            </Link>
          ))}
        </div>
      )}
      <TypeTabs page={page} types={channel.types} active={type} />
      {channel.facts && <p className="hb-facts">{channel.facts.join(" · ")}</p>}

      {error && !data && <div className="hb-empty">Couldn&apos;t load. Check the connection and pull to refresh.</div>}
      {!data && !error && <div className="hb-loading"><Spinner size={20} /></div>}

      {data && (
        <>
          <Slot list={all} type={type} now={now} onOpen={open} igPage={page.igPage} />

          <div className="hb-filters" role="tablist" aria-label="Show">
            {(["all", "draft", "scheduled", "posted"] as Filter[]).map((f) => (
              <button key={f} role="tab" aria-selected={filter === f} className="rg-chip" onClick={() => setFilter(f)}>
                {f === "all" ? "All" : STATE_LABEL[f]} <span>{f === "all" ? all.length : counts[f]}</span>
              </button>
            ))}
          </div>

          {coversOk && (
            <div className="hb-view" role="tablist" aria-label="View">
              <button role="tab" aria-selected={!covers} onClick={() => setView("list")}><Icon name="image" size={15} />Gallery</button>
              <button role="tab" aria-selected={covers} onClick={() => setView("covers")}><Icon name="reels" size={15} />Covers</button>
            </div>
          )}
          {isNewsletter(type) && (filter === "all" || filter === "draft") && <Drafting type={type} list={all} now={now} />}
          {shown.length && covers ? (
            <Covers list={shown} now={now} onOpen={open} />
          ) : shown.length ? (
            <Grid list={shown} type={type} now={now} onOpen={open} look={xLook(data.items)} />
          ) : (
            <Empty page={page} type={type} filter={filter} />
          )}

          {page.id === "tradr_social" && type === "posts" && <Pitches list={data.pitches ?? []} />}
          {channel.id !== "x" && <Inspiration page={page} type={type} requests={data.requests} />}
          <TasteBox page={page} type={type} />
          <p className="hb-trash"><Link href="/trash" className="rg-link">Trash</Link></p>

          {viewing && <Viewer list={shown.some((g) => g.id === viewing) ? shown : all} id={viewing} page={page} now={now} drafts={data.drafts} data={data} onMove={open} onClose={() => open(null)} />}
        </>
      )}
    </div>
  );
}

// ---------- The content-type tabs. tradr markets starts with "To review" (#432, 5 Dec 2026): the news run's drafts ----------

export function TypeTabs({ page, types, active }: { page: HubPage; types: TypeId[]; active: TypeId | "review" | "last-slides" }) {
  const { data } = useHub();
  const now = useNow(data?.now);
  const n = useMemo(() => (data && page.id === REVIEW_PAGE ? reviewList(data, now).length : 0), [data, page.id, now]);
  return (
    <div className="hb-types" role="tablist" aria-label="Content type">
      {page.id === REVIEW_PAGE && (
        <Link href={REVIEW_HREF} role="tab" aria-selected={active === "review"} className="hb-type">To review{n > 0 && <span className="hb-type-n">{n}</span>}</Link>
      )}
      {types.map((t) => (
        <Fragment key={t}>
          <Link href={hrefOf(page, t)} role="tab" aria-selected={t === active} className="hb-type">{TYPE_LABEL[t]}</Link>
          {t === "posts" && page.id === LAST_SLIDES_PAGE && <Link href={LAST_SLIDES_HREF} role="tab" aria-selected={active === "last-slides"} className="hb-type">Last slides</Link>}
        </Fragment>
      ))}
    </div>
  );
}

// ---------- The page header: name, handle, bio, links ----------

export function PageHead({ page }: { page: HubPage }) {
  return (
    <header className="hb-head" style={{ "--pc": page.color } as React.CSSProperties}>
      <div className="hb-head-row">
        <span className="hb-av" aria-hidden>{page.id === "newsletter" ? <Icon name="mail" size={22} /> : page.name.replace(/[^a-z]/g, "")[0]}</span>
        <div className="min-w-0">
          <h1 className="hb-name">{page.name}</h1>
          <div className="hb-handle">{page.id === "newsletter" ? "Email" : page.handle ? `@${page.handle}` : "Instagram handle not known yet"}</div>
        </div>
      </div>
      <p className="hb-bio">{page.bio ?? <span className="faint">Bio not recorded yet.</span>}</p>
      {page.links.length > 0 && (
        <div className="hb-links">{page.links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer"><Icon name="link" size={14} />{l.label}</a>)}</div>
      )}
    </header>
  );
}

// ---------- The current slot ----------

function Slot({ list, type, now, onOpen, igPage }: { list: G[]; type: TypeId; now: number; onOpen: (id: string) => void; igPage: string | null }) {
  const today = romeDay(now);
  // #432 (5 Dec 2026): the next default slot of the daily plan with nothing in it ("19:00 reel: nothing scheduled").
  const kind = type === "posts" || type === "reels" ? type : null;
  const empty = kind && igPage ? nextFree(igPage, kind, now, new Set(list.filter((g) => g.state === "scheduled" && g.at != null).map((g) => g.at!)))[0] : null;
  const upcoming = list.filter((g) => g.state === "scheduled" && g.at != null).sort((a, b) => a.at! - b.at!);
  const todays = upcoming.filter((g) => romeDay(g.at!) === today);
  const next = upcoming.find((g) => romeDay(g.at!) !== today && g.at! > now);
  const late = upcoming.filter((g) => g.at! < now && romeDay(g.at!) !== today);
  return (
    <section className="hb-slot" aria-label="Current slot">
      <div className="hb-slot-h">Today</div>
      {todays.length ? (
        <div className="hb-slot-list">
          {todays.map((g) => (
            <button key={g.key} className="hb-slot-row" onClick={() => onOpen(g.id)}>
              <span className="hb-slot-t">{timeOf(g.at!)}</span>
              {g.cover ? <img src={g.cover} alt="" /> : <span className="hb-slot-ph" />}
              <span className="hb-slot-title">{g.title}</span>
              <Icon name="right" size={16} />
            </button>
          ))}
        </div>
      ) : (
        <div className="hb-slot-none">Nothing scheduled{list.length ? "" : ` · no ${TYPE_ONE[type]} yet`}</div>
      )}
      {empty && kind && igPage && (
        <div className="hb-slot-empty">{empty.day === today ? "" : `${relDay(empty.day, now)} `}{empty.time} {slotWord(igPage, kind)}: nothing scheduled</div>
      )}
      {late.length > 0 && (
        <button className="hb-slot-next" onClick={() => onOpen(late[0].id)}>{late.length === 1 ? "1 is" : `${late.length} are`} past their time: {late[0].title}. Mark it posted or unschedule it.</button>
      )}
      {next && (
        <button className="hb-slot-next" onClick={() => onOpen(next.id)}>Next: {relDay(romeDay(next.at!), now)}, {timeOf(next.at!)} · {next.title}</button>
      )}
    </section>
  );
}

// ---------- Newsletters (#432.3/.4): the next email, before its routine has drafted it ----------

function Drafting({ type, list, now }: { type: NewsletterType; list: G[]; now: number }) {
  const next = nextSendAt(type, now);
  if (list.some((g) => g.item?.sendAt === next && !g.item.test)) return null;
  const cfg = NEWSLETTER[type];
  const late = now >= draftAtFor(next) + 2 * 3600e3;
  return (
    <div className="hb-drafting" data-late={late || undefined}>
      <span className="hb-pill" data-s="draft">{late ? "Not here yet" : `Being drafted ${cfg.draftLabel}`}</span>
      <span className="hb-card-t">{cfg.name} · {dayLabel(sendDay(next))}</span>
      <span className="hb-card-p">{late ? `The ${cfg.draftLabel} run hasn't brought it in yet. Sara is told if it failed.` : `It shows up here as a Draft by itself. Approve it and it goes out ${cfg.sendLabel} Rome.`}</span>
    </div>
  );
}

// ---------- The gallery ----------

function Grid({ list, type, now, onOpen, look }: { list: G[]; type: TypeId; now: number; onOpen: (id: string) => void; look: XLook }) {
  const shape = type === "highlights" ? "round" : type === "posts" ? "post" : type === "stories" || type === "reels" ? "tall" : "card";
  return (
    <div className={`hb-grid ${shape}`}>
      {list.map((g) => <Tile key={g.key} g={g} shape={shape} now={now} onOpen={onOpen} look={look} />)}
    </div>
  );
}

// ---------- Covers (#432, Mohamed 6 Dec 2026): the reels as his Instagram reels tab shows them, 3 wide ----------
// What's coming first (drafts newest first, then scheduled, latest first: the order they'd land on top of the
// profile), then what's posted, newest first. Tap a cover to open the reel; its other cover photos are in there.

function Covers({ list, now, onOpen }: { list: G[]; now: number; onOpen: (id: string) => void }) {
  const rank = { draft: 0, scheduled: 1, posted: 2 } as const;
  const sorted = [...list].sort((a, b) => rank[a.state] - rank[b.state]
    || (a.state === "draft" ? b.createdAt - a.createdAt : (b.at ?? b.createdAt) - (a.at ?? a.createdAt)));
  return (
    <>
      <p className="hb-cov-sub">How the reels tab looks. Drafts and scheduled first, then posted. Tap a cover to open the reel.</p>
      <div className="hb-cov">
        {sorted.map((g) => (
          <button key={g.key} className="hb-cov-t" onClick={() => onOpen(g.id)} aria-label={g.title}>
            {g.cover ? <img src={g.cover} alt="" loading="lazy" /> : <span className="rg-nocover"><Icon name="image" size={22} /></span>}
            {g.state !== "posted" && <span className="hb-cov-s" data-s={g.state}>{g.state === "draft" ? "Draft" : `${relDay(romeDay(g.at ?? now), now)} ${g.at ? timeOf(g.at) : ""}`.trim()}</span>}
            {!g.draft?.cover && <span className="hb-cov-n">No cover yet</span>}
          </button>
        ))}
      </div>
    </>
  );
}

function StatePill({ g, now }: { g: G; now: number }) {
  const when = g.state === "scheduled" && g.at ? `${relDay(romeDay(g.at), now)} ${timeOf(g.at)}` : g.state === "posted" && g.at ? relDay(romeDay(g.at), now) : null;
  return <span className="hb-pill" data-s={g.state}>{STATE_LABEL[g.state]}{when ? ` · ${when}` : ""}</span>;
}

function Tile({ g, shape, now, onOpen, look }: { g: G; shape: string; now: number; onOpen: (id: string) => void; look: XLook }) {
  if (shape === "round") {
    return (
      <button className="hb-hl" onClick={() => onOpen(g.id)}>
        <span className="hb-hl-c">{g.cover ? <img src={g.cover} alt="" /> : null}</span>
        <span className="hb-hl-t">{g.title}</span>
        <StatePill g={g} now={now} />
      </button>
    );
  }
  if (channelOf(g.type) === "x") {
    return (
      <button className="hb-card xp-card" onClick={() => onOpen(g.id)} aria-label={g.title}>
        <span className="xp-top"><StatePill g={g} now={now} /><span className="hb-card-m">{g.type === "tweets" ? g.title : ""}</span></span>
        {g.type === "xprofile" ? <XProfile g={g} /> : <XPost g={g} look={look} />}
      </button>
    );
  }
  if (shape === "card") {
    const email = g.type === "monday" || g.type === "thursday";
    return (
      <button className="hb-card" onClick={() => onOpen(g.id)}>
        <StatePill g={g} now={now} />
        {email ? (
          <>
            <span className="hb-card-t">{g.text || g.title}</span>
            {g.preview && <span className="hb-card-p">{g.preview}</span>}
            <span className="hb-card-m">{g.title}</span>
          </>
        ) : (
          <span className="hb-tg">
            {g.cover && <img src={g.cover} alt="" />}
            <span className="hb-tg-text">{g.text}</span>
          </span>
        )}
      </button>
    );
  }
  const vid = g.media[0]?.kind === "video";
  return (
    <button className={`hb-tile ${shape}`} onClick={() => onOpen(g.id)} aria-label={g.title}>
      {g.cover ? <img src={g.cover} alt="" loading="lazy" /> : vid ? <video src={`${g.media[0].url}#t=0.1`} muted playsInline preload="metadata" /> : <span className="rg-nocover"><Icon name="image" size={26} /></span>}
      <StatePill g={g} now={now} />
      {g.draft?.original && <span className="hb-orig">Original</span>}
      {g.media.length > 1 && <span className="hb-count">{g.media.length}</span>}
      {vid && g.media.length === 1 && <span className="hb-count">▶</span>}
      <span className="rg-foot"><span className="rg-title">{g.title}</span></span>
    </button>
  );
}

function Empty({ page, type, filter }: { page: HubPage; type: TypeId; filter: Filter }) {
  if (filter !== "all") return <div className="hb-empty">Nothing {STATE_LABEL[filter].toLowerCase()} here.</div>;
  return (
    <div className="hb-empty">
      <b>No {typeInText(type)} yet on {page.name}.</b>
      <span>Sara adds them here once they&apos;re made in HQ{type === "posts" || type === "reels" || type === "stories" || type === "highlights" ? ", or from screenshots and files you send her" : ""}.</span>
    </div>
  );
}

// ---------- Pitches (#432.5): the news run's other stories, one line each. "Make this real" = made in the next run ----------

export function Pitches({ list }: { list: Pitch[] }) {
  const { mutate } = useHub();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (p: Pitch, make: boolean) => {
    setBusy(p.id);
    try {
      if (make) await api("/api/news/suggest", { method: "POST", body: { action: "make", id: p.id } });
      else await api(`/api/news/suggest?id=${encodeURIComponent(p.id)}`, { method: "DELETE" });
      toast(make ? "Queued: it's made in the next news run (08:00 or 17:00)." : "Dismissed.", { ms: 2200 });
      await mutate();
    } catch (e) { toast((e as Error).message, { tone: "error" }); } finally { setBusy(null); }
  };
  const pitches = list.filter((p) => p.status === "pitch"), queued = list.filter((p) => p.status === "queued");
  return (
    <section className="hb-pitches" aria-label="Pitches">
      <h2 className="hb-h2">Pitches</h2>
      <p className="hb-sub">Stories the news run found but didn&apos;t make. Tap Make this real and the next run (08:00 or 17:00) makes it.</p>
      {queued.map((p) => (
        <div key={p.id} className="hb-pitch queued">
          <div className="hb-pitch-t">{p.text}</div>
          <div className="hb-pitch-m">Queued for the next run{p.url ? <> · <a href={p.url} target="_blank" rel="noreferrer" className="rg-link">source</a></> : null}</div>
        </div>
      ))}
      {pitches.length ? pitches.map((p) => (
        <div key={p.id} className="hb-pitch">
          <div className="hb-pitch-t">{p.text}</div>
          {p.why && <div className="hb-pitch-m">{p.why}{p.url ? <> · <a href={p.url} target="_blank" rel="noreferrer" className="rg-link">source</a></> : null}</div>}
          <div className="hb-pitch-b">
            <button className="btn primary" disabled={busy === p.id} onClick={() => act(p, true)}>{busy === p.id ? <Spinner /> : "Make this real"}</button>
            <button className="btn" disabled={busy === p.id} onClick={() => act(p, false)} aria-label="Dismiss">Not this</button>
          </div>
        </div>
      )) : !queued.length && <div className="hb-empty small">No pitches right now. The next news run adds them.</div>}
    </section>
  );
}

// ---------- Taste ----------

function TasteBox({ page, type }: { page: HubPage; type: TypeId }) {
  const t = tasteFor(page.id, type);
  return (
    <section className="hb-taste" aria-label="Taste">
      <h2 className="hb-h2">Taste · {TYPE_LABEL[type]}</h2>
      {t ? (
        <>
          {t.intro && <p className="hb-taste-i">{t.intro}</p>}
          <ul>{t.rules.map((r) => <li key={r}>{r}</li>)}</ul>
        </>
      ) : <p className="hb-taste-i faint">Not defined yet.</p>}
    </section>
  );
}

/** The four pages, for the shell and the home redirect. */
export const PAGES_NAV = HUB_PAGES.map((p) => ({ id: p.id, href: `/${p.slug}`, name: p.name, color: p.color, first: typesOf(p)[0] }));
export { dayTime };
