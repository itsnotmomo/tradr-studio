"use client";

// Tradr Media v3 (#432): one read of everything (/api/hub), turned into gallery items with only three states.
// Reels and carousels are news drafts (the poster schedules them, unchanged); stories, highlights, Telegram and emails
// are items. Nothing here writes anything: it only reads the stored fields.
import { useCallback, useEffect, useState } from "react";
import useSWR from "swr";
import { fetcher, api } from "@/lib/client/api";
import { setPreviews } from "@/lib/client/playback";
import { useToast } from "@/components/toast";
import { endSlideOf, isReel, markedAfterFailure, type NewsDesk, type NewsDraft } from "@/lib/news";
import { LEGACY_PAGE, byHand, effPage, handedOver, liveAtOn, pagesOf, placementOn, placeState } from "@/lib/pages";
import { CAROUSEL_PAGES } from "@/lib/daily";
import { pageById, HUB_PAGES, REVIEW_PAGE, type HubPage, type HubPageId, type ItemState, type TypeId } from "@/lib/hub";
import type { ItemMedia, MediaItem, MediaRequest } from "@/lib/items";
import { isNewsletter } from "@/lib/newsletter";
import type { Ctx } from "@/components/media/reels";
import type { LastSlides } from "@/lib/lastslides";

export type Pitch = { id: string; text: string; url: string | null; status: "pitch" | "queued"; why: string; createdAt: number; chosen: boolean };
export type HubData = { drafts: NewsDraft[]; items: MediaItem[]; requests: MediaRequest[]; desk: NewsDesk & { rev: number }; pitches?: Pitch[]; previews?: Record<string, string>; lastSlides?: LastSlides; now: number };

export function useHub() {
  return useSWR<HubData>("/api/hub", async (path: string) => { const d = await fetcher<HubData>(path); setPreviews(d.previews); return d; }, {
    // As before (Upstash bandwidth): every 2 minutes while open, every 5 s while the Mac's poster is working on something.
    refreshInterval: (d?: HubData) => (d?.drafts.some((x) => x.post && (x.post.state === "queued" || x.post.state === "running")) ? 5_000 : 120_000),
    refreshWhenHidden: false,
    revalidateOnFocus: true,
  });
}

export type G = {
  key: string;
  kind: "news" | "item";
  id: string;
  page: HubPageId;
  type: TypeId;
  title: string;
  text: string;
  preview?: string;
  media: ItemMedia[];
  cover: string | null;
  state: ItemState;
  /** Scheduled: when it goes out. Posted: when it went out (null = date not known). */
  at: number | null;
  /** A line that matters (post by hand, hand-over failed, with Instagram already). */
  note: string | null;
  /** Already with Instagram's scheduler: can't be changed here. */
  handed: boolean;
  /** Posted by his own mark (so "Not posted" can undo it). */
  markedByHand: boolean;
  createdAt: number;
  draft?: NewsDraft;
  item?: MediaItem;
};

/** Which page's gallery holds a reel or carousel. */
export function homeOf(d: NewsDraft, now: number): HubPageId {
  if (d.home && pageById(d.home)) return d.home as HubPageId;
  if (isReel(d)) return "tradr_app";
  return placeState(d, LEGACY_PAGE, now) !== "none" || d.status === "posted" ? "tradr_app" : "tradr_social";
}

const visible = (d: NewsDraft) => !d.trashedAt && d.status !== "rejected";

function fromNews(d: NewsDraft, page: HubPage, type: TypeId, desk: NewsDesk, now: number): G {
  // A shared carousel (#432): its range.fx side is tradr__app's placement (one post, both pages).
  const ig = effPage(d, page.igPage!);
  const st = placeState(d, ig, now);
  const pl = placementOn(d, ig);
  const state: ItemState = st === "scheduled" ? "scheduled" : st === "posted" ? "posted" : "draft";
  const at = state === "scheduled" ? liveAtOn(d, ig) : state === "posted" ? (pl.post?.igScheduledAt ? pl.post.igAt : pl.postedAt ?? d.postedAt ?? null) : null;
  const pageCfg = pagesOf(desk).find((p) => p.id === ig);
  let note: string | null = null;
  if (st === "failed") note = `Instagram hand-over failed: ${pl.post?.error ?? "unknown error"}. Schedule it again, or post it by hand.`;
  else if (state === "scheduled" && pageCfg && byHand(pl, pageCfg)) note = "Post it by hand at that time: the Mac's poster isn't set up for this page yet.";
  else if (state === "scheduled" && handedOver(pl)) note = pl.post?.state === "queued" || pl.post?.state === "running" ? "Being handed to Instagram now." : "On Instagram's schedule. Already on Instagram: change it in the Instagram app.";
  // #432 (5 Dec 2026): tradr__app and range.fx each get a different reel.
  if (isReel(d) && state === "scheduled" && CAROUSEL_PAGES.includes(page.igPage!)) {
    const other = CAROUSEL_PAGES.find((x) => x !== page.igPage)!;
    if (placeState(d, other, now) === "scheduled") note = `${note ? `${note} ` : ""}Same reel is also scheduled on ${other === LEGACY_PAGE ? "tradr__app" : "range.fx"}: each page should get a different reel.`;
  }
  if (d.collab?.shared && !isReel(d)) note = `${note ? `${note} ` : ""}Shared post: goes out on tradr__app and range.fx together (range.fx as collaborator).`;
  const media: ItemMedia[] = d.slides.map((s) => ({ url: s.url, kind: s.kind, w: s.w, h: s.h, poster: s.poster ?? null }));
  const end = !isReel(d) && !d.noEnd ? endSlideOf(desk as NewsDesk) : null;
  if (end && type === "posts") media.push({ url: end.url, kind: "image", w: 1080, h: 1350 });
  const s0 = d.slides[0];
  const markedByHand = ig === LEGACY_PAGE ? d.status === "posted" && (!d.post || markedAfterFailure(d)) : !!pl.postedAt;
  return {
    key: `n:${d.id}`, kind: "news", id: d.id, page: page.id, type, title: d.title, text: d.caption, media,
    // #432 (6 Dec 2026): a clip reel's own cover (the person's photo) when it has one, else the video's frame.
    cover: d.cover?.url ?? s0?.poster ?? (s0?.kind === "image" ? s0.url : null), state, at, note,
    handed: state === "scheduled" && handedOver(pl), markedByHand, createdAt: d.createdAt, draft: d,
  };
}

const ROME_DT = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The line under a routine's newsletter (#432.3/.4): what Approve does, what's scheduled, or that nothing was sent. */
function emailNote(it: MediaItem): string | null {
  if (!isNewsletter(it.type) || !it.broadcastId || !it.sendAt) return null;
  const when = `${ROME_DT.format(it.sendAt)} Rome`;
  if (it.state === "scheduled") return `Approved. Resend sends it ${when} to ${it.audience ?? "All contacts"}. Unschedule before then to stop it.`;
  if (it.state === "draft" && it.missedAt) return `Not approved by ${when}: nothing was sent. Too late for this week: it stays a draft.`;
  if (it.state === "draft") return `Waiting for your Approve. Approve = send this exact email ${when}${it.test ? " (test audience only)" : " to All contacts"}. Without it, nothing is sent.`;
  return null;
}

function fromItem(it: MediaItem): G {
  const m0 = it.cover ?? it.media[0];
  return {
    key: `i:${it.id}`, kind: "item", id: it.id, page: it.page, type: it.type, title: it.title, text: it.text, preview: it.preview,
    media: it.media, cover: m0 ? (m0.kind === "image" ? m0.url : m0.poster ?? null) : null, state: it.state,
    at: it.state === "scheduled" ? it.scheduledAt : it.state === "posted" ? it.postedAt : null, note: emailNote(it),
    handed: false, markedByHand: it.state === "posted", createdAt: it.createdAt, item: it,
  };
}

/** Every gallery item of one page and type. */
export function galleryOf(data: HubData, page: HubPage, type: TypeId, now: number): G[] {
  if ((type === "posts" || type === "reels") && page.igPage) {
    const ig = page.igPage;
    return data.drafts
      .filter((d) => visible(d) && (type === "reels" ? isReel(d) : !isReel(d)))
      .filter((d) => homeOf(d, now) === page.id || placeState(d, effPage(d, ig), now) !== "none")
      .map((d) => fromNews(d, page, type, data.desk, now));
  }
  return data.items.filter((it) => !it.trashedAt && it.page === page.id && it.type === type).map(fromItem);
}

/** Where a deep link (?id=…) lives: the page and type whose gallery shows it. */
export function locate(data: HubData, id: string, now: number): { page: HubPage; type: TypeId } | null {
  const d = data.drafts.find((x) => x.id === id);
  if (d) return { page: pageById(homeOf(d, now))!, type: isReel(d) ? "reels" : "posts" };
  const it = data.items.find((x) => x.id === id);
  if (it) return { page: pageById(it.page)!, type: it.type };
  return null;
}

/** Scheduled soonest first, then drafts newest first, then posted newest first. */
export function sortG(list: G[]) {
  const rank = { scheduled: 0, draft: 1, posted: 2 } as const;
  return [...list].sort((a, b) => rank[a.state] - rank[b.state]
    || (a.state === "scheduled" ? (a.at ?? 0) - (b.at ?? 0) : a.state === "posted" ? (b.at ?? b.createdAt) - (a.at ?? a.createdAt) : b.createdAt - a.createdAt));
}

/** The reel scheduling sheet's context, with the pages' v3 names and colours. */
export function ctxOf(data: HubData | undefined, now: number): Ctx {
  const pages = pagesOf(data?.desk).map((p) => {
    const h = HUB_PAGES.find((x) => x.igPage === p.id);
    return h ? { ...p, name: h.name, color: h.color } : p;
  });
  return { pages, ids: pages.map((p) => p.id), desk: (data?.desk ?? {}) as NewsDesk, now };
}

/** A clock that moves every minute, never behind the server's. */
export function useNow(server?: number) {
  const [clock, setClock] = useState(0);
  useEffect(() => { const t = setInterval(() => setClock(Date.now()), 60e3); return () => clearInterval(t); }, []);
  return Math.max(server ?? 0, clock);
}

/** Actions on a news draft (reel or carousel) and on an item, keeping the cached data current. */
export function useActs() {
  const { mutate } = useHub();
  const toast = useToast();
  const actNews = useCallback(async (d: NewsDraft, action: string, extra?: Record<string, unknown>, quiet?: boolean) => {
    try {
      const next = await api<NewsDraft>(`/api/news/${d.id}`, { method: "POST", body: { action, ...extra } });
      await mutate((x) => x && { ...x, drafts: x.drafts.map((y) => (y.id === d.id ? { ...next, history: [] } : y)) }, { revalidate: false });
      return next;
    } catch (e) {
      if (!quiet) toast(`${d.title}: ${(e as Error).message}`, { tone: "error" });
      await mutate();
      return null;
    }
  }, [mutate, toast]);
  const actItem = useCallback(async (it: MediaItem, action: string, extra?: Record<string, unknown>) => {
    try {
      const next = await api<MediaItem>(`/api/items/${it.id}`, { method: "POST", body: { action, ...extra } });
      await mutate((x) => x && { ...x, items: x.items.map((y) => (y.id === it.id ? next : y)) }, { revalidate: false });
      return next;
    } catch (e) {
      toast(`${it.title}: ${(e as Error).message}`, { tone: "error" });
      await mutate();
      return null;
    }
  }, [mutate, toast]);
  const actEmail = useCallback(async (it: MediaItem, action: "approve" | "unschedule") => {
    try {
      const next = await api<MediaItem>(`/api/newsletter/${it.id}`, { method: "POST", body: { action } });
      await mutate((x) => x && { ...x, items: x.items.map((y) => (y.id === it.id ? next : y)) }, { revalidate: false });
      return next;
    } catch (e) {
      toast((e as Error).message, { tone: "error", ms: 6000 });
      await mutate();
      return null;
    }
  }, [mutate, toast]);
  const request = useCallback(async (body: { mode: string; note?: string; page: string; type: string; inspoId: string }) => {
    try {
      const r = await api<MediaRequest>("/api/requests", { method: "POST", body });
      await mutate((x) => x && { ...x, requests: [r, ...x.requests] }, { revalidate: false });
      return r;
    } catch (e) { toast((e as Error).message, { tone: "error" }); return null; }
  }, [mutate, toast]);
  return { actNews, actItem, actEmail, request };
}

// ---------- tradr markets → To review (#432, 5 Dec 2026): the news run's drafts, the way the old Studio showed them ----------

/** tradr markets' carousels and reels still waiting for him (Draft, incl. "changes asked"): newest first, the ones
 *  with a change note after the fresh ones. */
export function reviewList(data: HubData, now: number): G[] {
  const page = pageById(REVIEW_PAGE)!;
  const list = [...galleryOf(data, page, "posts", now), ...galleryOf(data, page, "reels", now)].filter((g) => g.state === "draft");
  const asked = (g: G) => (g.draft?.status === "changes" ? 1 : 0);
  return list.sort((a, b) => asked(a) - asked(b) || b.createdAt - a.createdAt);
}

export { REVIEW_HREF, REVIEW_PAGE } from "@/lib/hub";
