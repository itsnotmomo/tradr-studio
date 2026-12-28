// Last slides library (#626, Mohamed 29 Dec 2026): "a smart way of organising these last slides so I can choose which
// ones to pair with which". One small document (kv "last-slides") next to the drafts: every last slide made for the
// tradr__app picture posts, what he said about it, and the pictures of the old ending he rejected.
// A last slide belongs to the library, not to a post: a post in the Trash never takes its last slide with it.
// Everything here is pure (no reads or writes), shared by the screens and the server, tested in lastslides.test.ts.
import { isReel, type NewsDraft, type NewsSlide } from "./news";

export type SlideGroup = "liked" | "judge" | "out";
export type LastSlide = {
  id: string;
  name: string;
  url: string;
  w: number;
  h: number;
  /** liked = offered on posts · judge = new, waiting for him · out = he said no, never offered. */
  group: SlideGroup;
  /** "any" fits every post (the mix uses only these); "one" was made for one post's idea. */
  fit: "any" | "one";
  /** The idea it was made for, in words ("0% of 2027"). */
  madeFor?: string | null;
  /** What he wrote when he judged it. */
  note?: string;
  judgedAt?: number | null;
  /** Other copies of the same picture: posts made before the library each had their own upload. */
  aliases: string[];
  addedAt: number;
};
export type LastSlides = { slides: LastSlide[]; /** Uploads of the old ending he rejected (28 Dec 2026). */ old: string[] };

export const LAST_SLIDES_KV = "last-slides";
export const LAST_SLIDES_HREF = "/tradr-app/last-slides";
export const LAST_SLIDES_PAGE = "tradr_app";
export const emptyLastSlides = (): LastSlides => ({ slides: [], old: [] });

/** A last slide a post had before, kept on the post so it can be put back. `to` is what replaced it; `mix` names the
 *  "Mix the rest for me" run that did it. */
export type SlideBefore = { slide: NewsSlide; to: string; at: number; mix?: string };
const KEEP_BEFORE = 20;

const lastOf = (d: Pick<NewsDraft, "slides">) => d.slides[d.slides.length - 1];
export const slideByUrl = (lib: LastSlides, url: string | undefined) => (url ? lib.slides.find((s) => s.url === url || s.aliases.includes(url)) ?? null : null);
/** The library slide a post ends on (null: the old ending, or the post's own content). */
export const endingOf = (d: NewsDraft, lib: LastSlides) => slideByUrl(lib, lastOf(d)?.url);
/** Still ends on the old ending he rejected. */
export const hasOldEnding = (d: NewsDraft, lib: LastSlides) => !!lastOf(d) && lib.old.includes(lastOf(d).url);

export const likedSlides = (lib: LastSlides, fit?: LastSlide["fit"]) => lib.slides.filter((s) => s.group === "liked" && (!fit || s.fit === fit));

/** An unscheduled picture post in tradr__app's drafts (whatever it ends on). */
export function isPictureDraft(d: NewsDraft) {
  if (d.home !== LAST_SLIDES_PAGE || isReel(d) || !d.noEnd) return false;
  if (d.slides.length < 2 || d.slides.some((s) => s.kind !== "image")) return false;
  if (d.trashedAt || d.status === "rejected" || d.status === "posted" || d.postedAt) return false;
  if (d.plan || d.post) return false;
  return !Object.values(d.pages ?? {}).some((p) => p.plan || p.post || p.postedAt);
}

/** Why a post's last slide can't be changed (in words for him), or null when it can. */
export function whyNot(d: NewsDraft, lib: LastSlides): string | null {
  if (d.trashedAt || d.status === "rejected") return "This post is in the Trash. Restore it first.";
  if (d.home !== LAST_SLIDES_PAGE) return "Only tradr__app posts use these last slides.";
  if (isReel(d) || d.slides.some((s) => s.kind !== "image")) return "Videos don't have a last slide to change.";
  if (d.status === "posted" || d.postedAt || Object.values(d.pages ?? {}).some((p) => p.postedAt)) return "This post is already posted.";
  if (!isPictureDraft(d)) return d.slides.length < 2 || !d.noEnd ? "This post has no last slide of ours." : "This post is scheduled. Unschedule it first.";
  // Never drop a slide that is the post's own content.
  if (!endingOf(d, lib) && !hasOldEnding(d, lib)) return "This post ends on its own slide, not on one of ours.";
  return null;
}
export const canChange = (d: NewsDraft, lib: LastSlides) => whyNot(d, lib) === null;

/** Puts a library slide at the end of a post, keeping the one it had. Only the last slide changes. */
export function putLast(d: NewsDraft, s: LastSlide, now: number, mix?: string) {
  const cur = lastOf(d);
  (d.lastBefore ??= []).push({ slide: cur, to: s.url, at: now, ...(mix ? { mix } : {}) });
  if (d.lastBefore.length > KEEP_BEFORE) d.lastBefore = d.lastBefore.slice(-KEEP_BEFORE);
  d.slides = [...d.slides.slice(0, -1), { url: s.url, kind: "image", w: s.w, h: s.h }];
  d.history.push({ at: now, what: `Last slide: ${s.name}${mix ? " (mixed)" : ""}` });
}

/** What "Put back the one before" would bring back. Null when the last slide was changed some other way since. */
export function beforeOf(d: NewsDraft): SlideBefore | null {
  const b = d.lastBefore?.at(-1);
  return b && lastOf(d)?.url === b.to ? b : null;
}
export function putBack(d: NewsDraft, now: number) {
  const b = beforeOf(d);
  if (!b) return false;
  d.slides = [...d.slides.slice(0, -1), b.slide];
  d.lastBefore = d.lastBefore!.slice(0, -1);
  d.history.push({ at: now, what: "Last slide put back" });
  return true;
}

const newest = (a: NewsDraft, b: NewsDraft) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1);

/** Pair with posts: the drafts he can change, the ones with the old ending first. */
export function pairQueue(drafts: NewsDraft[], lib: LastSlides) {
  const list = drafts.filter((d) => canChange(d, lib)).sort(newest);
  return [...list.filter((d) => hasOldEnding(d, lib)), ...list.filter((d) => !hasOldEnding(d, lib))];
}

/** The posts using a library slide (not the ones in the Trash). */
export const usedBy = (s: LastSlide, drafts: NewsDraft[]) =>
  drafts.filter((d) => d.home === LAST_SLIDES_PAGE && !d.trashedAt && d.status !== "rejected" && !isReel(d) && (lastOf(d)?.url === s.url || s.aliases.includes(lastOf(d)?.url))).sort(newest);

/** Mix the rest for me: which liked "Fits any post" slide goes on each draft that still has the old ending. Drafts are
 *  walked in gallery order; each takes the least used slide that neither neighbour has. `left` = no slide fits without
 *  a repeat (only possible with one or two slides). */
export function mixPlan(drafts: NewsDraft[], lib: LastSlides): { picks: { id: string; slide: LastSlide }[]; left: number } {
  const slides = likedSlides(lib, "any");
  const row = drafts.filter(isPictureDraft).sort(newest);
  const has = row.map((d) => endingOf(d, lib)?.id ?? null);
  const used = new Map(slides.map((s) => [s.id, has.filter((x) => x === s.id).length]));
  const picks: { id: string; slide: LastSlide }[] = [];
  let left = 0;
  row.forEach((d, i) => {
    if (!hasOldEnding(d, lib) || !canChange(d, lib)) return;
    const pick = slides.filter((s) => s.id !== has[i - 1] && s.id !== has[i + 1]).sort((a, b) => used.get(a.id)! - used.get(b.id)!)[0];
    if (!pick) { left++; return; }
    has[i] = pick.id;
    used.set(pick.id, used.get(pick.id)! + 1);
    picks.push({ id: d.id, slide: pick });
  });
  return { picks, left };
}

/** The newest mix that can still be undone, and the posts that still end on what it gave them. */
export function latestMix(drafts: NewsDraft[]): { mix: string; ids: string[] } | null {
  const tops = drafts.filter(isPictureDraft).flatMap((d) => { const b = beforeOf(d); return b?.mix ? [{ id: d.id, mix: b.mix, at: b.at }] : []; });
  if (!tops.length) return null;
  const mix = tops.reduce((a, b) => (b.at > a.at ? b : a)).mix;
  return { mix, ids: tops.filter((t) => t.mix === mix).map((t) => t.id) };
}
