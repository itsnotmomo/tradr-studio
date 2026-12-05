// Three Instagram pages (1 Dec 2026, #380): @tradr__app, range.fx and Tradr Social share ONE library of reels; each reel
// can be scheduled on any of them, each page with its own times. @tradr__app's placement is the reel's own top-level
// `plan` / `post` / `status` (what existed before, so the poster for it is unchanged); every other page keeps its
// placement in `draft.pages[pageId]`.
import type { NewsDesk, NewsDraft, PagePlacement, ReelPage } from "./news";
import type { ReelPlan } from "./reels";
import { platformState } from "./news";
import type { NewsPost } from "./news";

export const LEGACY_PAGE = "tradr_app";
/** #432 (5 Dec 2026): a carousel picked for both tradr__app and range.fx is ONE shared post: it lives on @tradr__app's
 *  own placement with range.fx as collaborator. range.fx then shows @tradr__app's placement for it. */
export const SHARED_PAGE = "range_fx";
/** The page whose placement holds a draft on `page` (the shared post's range.fx side is @tradr__app's). */
export const effPage = (d: Pick<NewsDraft, "collab">, page: string) => (page === SHARED_PAGE && d.collab?.shared ? LEGACY_PAGE : page);
export const isShared = (d: Pick<NewsDraft, "collab">) => !!d.collab?.shared;
export const DEFAULT_TIMES: [string, string] = ["15:00", "21:00"];

/** Colours a page can take (dark enough for white text). */
export const PAGE_COLORS = ["#16a34a", "#ea7a0c", "#7c5cf0", "#e11d74", "#0891b2", "#ca8a04", "#2563eb", "#64748b"];

export const DEFAULT_PAGES: ReelPage[] = [
  { id: "tradr_app", name: "Tradr App", handle: "tradr__app", color: PAGE_COLORS[0], times: DEFAULT_TIMES },
  { id: "range_fx", name: "range.fx", handle: "range.fx", color: PAGE_COLORS[1], times: DEFAULT_TIMES },
  { id: "tradr_social", name: "tradr markets", handle: "tradrmarkets", color: PAGE_COLORS[2], times: DEFAULT_TIMES },
];

/** The pages in order; @tradr__app is always there. */
export function pagesOf(desk?: Pick<NewsDesk, "pages"> | null): ReelPage[] {
  const list = desk?.pages?.length ? desk.pages : DEFAULT_PAGES;
  return list.some((p) => p.id === LEGACY_PAGE) ? list : [DEFAULT_PAGES[0], ...list];
}
export const cleanHandle = (s: string) => String(s ?? "").trim().replace(/^@+/, "").replace(/\s+/g, "").slice(0, 30);
export const isPageId = (s: unknown): s is string => typeof s === "string" && /^[a-z0-9_]{1,24}$/.test(s);

/** Whether the poster hands this page's reels to Instagram: @tradr__app always (its own profile, as before); another page
 *  only once its profile was checked as signed in to the page's CURRENT handle. Otherwise: "Post by hand". */
export const pageReady = (p: ReelPage) => p.id === LEGACY_PAGE || (!!p.handle && !!p.ready && p.ready.handle === cleanHandle(p.handle));

/** The two default times of a page (@tradr__app's are the desk's reelSlots, as before). */
export function pageTimes(desk: Pick<NewsDesk, "pages" | "reelSlots">, page: ReelPage): [string, string] {
  const t = page.id === LEGACY_PAGE ? desk.reelSlots : page.times;
  return Array.isArray(t) && t.length === 2 && t.every((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x)) ? [t[0], t[1]] : DEFAULT_TIMES;
}

// ---------- A reel's placements ----------

export type Placement = { page: string; plan: ReelPlan | null; post: NewsPost | null; postedAt: number | null };
export type PlaceState = "scheduled" | "posted" | "failed" | "none";

/** The placement of a reel on a page (always returns one; empty = not on it). */
export function placementOn(d: NewsDraft, page: string): Placement {
  if (page === LEGACY_PAGE) return { page, plan: d.plan ?? null, post: d.post ?? null, postedAt: d.status === "posted" ? d.postedAt : null };
  const p: PagePlacement = d.pages?.[page] ?? {};
  return { page, plan: p.plan ?? null, post: p.post ?? null, postedAt: p.postedAt ?? null };
}

/** Where a reel stands on one page. @tradr__app: exactly the old rules. */
export function placeState(d: NewsDraft, page: string, now: number): PlaceState {
  if (d.trashedAt || d.status === "rejected") return "none";
  if (page === LEGACY_PAGE) {
    const s = platformState(d, "ig", now);
    if (s === "posted") return "posted";
    if (d.plan || s === "scheduled" || s === "posting") return "scheduled";
    return s === "failed" ? "failed" : "none";
  }
  const p = placementOn(d, page);
  if (p.postedAt) return "posted";
  if (p.post?.igScheduledAt) return p.post.igAt > now ? "scheduled" : "posted";
  if (p.post && (p.post.state === "queued" || p.post.state === "running")) return "scheduled";
  if (p.plan) return "scheduled";
  return p.post?.state === "failed" ? "failed" : "none";
}

/** The page ids a reel has any placement on (scheduled, posted or failed). */
export function pagesWith(d: NewsDraft, now: number, ids: string[]): { page: string; state: PlaceState }[] {
  const out: { page: string; state: PlaceState }[] = [];
  for (const id of ids) { const state = placeState(d, id, now); if (state !== "none") out.push({ page: id, state }); }
  return out;
}

/** When it goes live on a page: the planned slot, or the time already on Instagram's schedule. */
export function liveAtOn(d: NewsDraft, page: string): number | null {
  const p = placementOn(d, page);
  return p.plan?.at ?? p.post?.igAt ?? null;
}

/** Handed to Instagram's scheduler (or being handed), as opposed to only planned in Tradr Media. */
export const handedOver = (p: Placement) => !!p.post && p.post.state !== "failed";

/** Planned on a page that the poster doesn't hand over (not set up): the reel has to be posted by hand. */
export const byHand = (p: Placement, page: ReelPage) => !!p.plan && !p.post && !pageReady(page);

/** Member name of a page placement in the poster's sorted set ("reels:plan:pages"). */
export const planMember = (id: string, page: string) => `${id}@${page}`;
export const splitMember = (m: string): [string, string] => { const i = m.lastIndexOf("@"); return [m.slice(0, i), m.slice(i + 1)]; };

/** Every (page, post state) the store must index for a draft: used by the Lua write. */
export function pageIndex(id: string, d: Partial<NewsDraft>): { member: string; at: string; queued: boolean }[] {
  const out: { member: string; at: string; queued: boolean }[] = [];
  for (const [page, p] of Object.entries(d.pages ?? {})) {
    const planned = p.plan && !p.post && d.status !== "rejected" && !d.trashedAt && !p.postedAt;
    out.push({ member: planMember(id, page), at: planned ? String(p.plan!.at) : "", queued: p.post?.state === "queued" });
  }
  return out;
}
