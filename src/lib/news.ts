import type { ReelLook, ReelPlan } from "./reels";
import type { SlideBefore } from "./lastslides";

// News desk: drafts made locally by the "make news posts" run, reviewed and posted by hand from Tradr Media.

export type NewsStatus = "draft" | "changes" | "approved" | "rejected" | "posted";

export type NewsSlide = { url: string; kind: "image" | "video"; w: number; h: number; poster?: string | null; duration?: number | null };

export type NewsSource = { label: string; url: string };
export type NewsPhoto = { what: string; url: string; page?: string; credit: string; license?: string };

/** #432 (Mohamed, 6 Dec 2026): a clip reel's cover, like a music news page's reels tab: one big, sharp photo of the
 *  person the story is about (a company: its head), 1080x1920, the face inside the 3:4 centre Instagram's grid shows,
 *  no headline. The run saves 2-3 photo options; `chosen` is the one in use (he can switch in Tradr Media). */
export type CoverOption = { id: string; url: string; w: number; h: number; photo: NewsPhoto };
export type ReelCover = { url: string; w: number; h: number; chosen: string; person: string; options: CoverOption[]; madeAt: number };

export type NewsDraft = {
  id: string;
  rev: number;
  status: NewsStatus;
  /** Internal name, e.g. "Huang resigns" */
  title: string;
  tag: string;
  /** Slides without the fixed end slide (that one comes from settings, so a new choice applies everywhere). */
  slides: NewsSlide[];
  caption: string;
  x: string;
  sources: NewsSource[];
  photos: NewsPhoto[];
  confirmed: string[];
  reported: string[];
  /** The owner's latest change request; cleared when the draft is redone. */
  changeNote: string;
  /** Every note and redo, oldest first. */
  history: { at: number; what: string }[];
  /** How many times it has been redone. */
  version: number;
  suggestionId: string | null;
  /** The day's collab post (one per day): tag this account as collaborator when posting. */
  collab?: { handle: string; day: string;
    /** #432 (5 Dec 2026): a carousel scheduled on BOTH tradr__app and range.fx = one shared post (scheduled on
     *  tradr__app with range.fx as collaborator, so it shows on both pages at the same time). */
    shared?: boolean } | null;
  createdAt: number;
  updatedAt: number;
  approvedAt: number | null;
  postedAt: number | null;
  /** One-button posting (16 Nov 2026): set by the Post button, worked by the poster on the Mac (scripts/news/poster.ts). */
  post?: NewsPost | null;
  /** The run's suggested Instagram go-live time (ms) and why; the Post picker offers it first. */
  bestTime?: { at: number; why: string } | null;
  /** Made by the scheduled news-scout run (20 Nov 2026), not by hand. */
  scout?: boolean;
  /** Hand edits in Tradr Media (caption, X text, a swapped slide): before/after, read by the scout as taste feedback. */
  edits?: NewsEdit[];
  /** "reel" (24 Nov 2026): one 9:16 1080x1920 video with its own sound, posted as an Instagram Reel (no end slide);
   *  its tweet carries the same video. Unset = a carousel. */
  kind?: "reel";
  /** Instagram only (24 Nov 2026): the X part is off, so this draft never goes to X and isn't on the X board. */
  xOff?: boolean;
  /** Reels (29 Nov 2026): which look made it (the Reels screen groups drafts by it). */
  look?: ReelLook;
  /** Reels planner (29 Nov 2026): the slot it's planned into; the poster releases it to Instagram's scheduler 2 h before. */
  plan?: ReelPlan | null;
  /** Reels planner: put in a slot by a tap but NOT scheduled (not approved, not in reels:plan, the poster never sees it). */
  placed?: { day: string; slot: 0 | 1 } | null;
  /** Tradr Media v2 (1 Dec 2026, #377): Mohamed kept this reel ("Keep"); status is left as it was. */
  keptAt?: number | null;
  /** Tradr Media v2: in the Trash (hidden everywhere else, Restore brings it back; only "Delete forever" removes it). */
  trashedAt?: number | null;
  /** Three pages (1 Dec 2026, #380): where this reel is scheduled or posted on the pages OTHER than @tradr__app. The
   *  top-level `plan` / `post` / `status` stay @tradr__app's own, so nothing that existed had to move. Keyed by page id.
   *  A key is never deleted (a placement that is off the schedule just has no plan), so the store can always find it. */
  pages?: Record<string, PagePlacement>;
  /** Tradr Media v3 (#432): the page whose gallery holds it (a page id). Unset: a reel → tradr__app; a carousel →
   *  tradr__app when it was posted or scheduled there, otherwise tradr markets (the old news drafts). */
  home?: string | null;
  /** #432.5: a clip reel's source (the real video it is cut from, never Instagram): who published it and the link. */
  source?: { name: string; handle?: string; url: string } | null;
  /** #432.5: the post a tradr__app carousel was remade from or inspired by (handle + link), shown in the viewer. */
  ref?: { handle: string; url: string | null; image?: string | null; how: "exact" | "inspired"; inspoId?: string | null; requestId?: string | null;
    /** #432.8: the original's likes and every slide of it, so the viewer shows it next to ours, slide for slide. */
    likes?: number | null; images?: string[] | null;
    /** #432.7: the original's LAST slide is its own app ad / promo; ours puts our ending slide in its place. */
    ownEnd?: boolean;
    /** #432 (5 Dec): the closest post he already made and why this one is different (written after `desk.ts repeatcheck`). */
    ideaCheck?: string } | null;
  /** #432 (6 Dec 2026): a clip reel's cover photo and its options (scripts/news/cover.ts). The poster sets it as the
   *  reel's cover on Instagram. */
  cover?: ReelCover | null;
  /** #432.5: no fixed news end slide (tradr__app carousels carry their own last slide). */
  noEnd?: boolean;
  /** #432 (Mohamed, 5 Dec 2026): a tradr__app carousel of our own, not a remake ("take the leap… create some of your
   *  own"). Shown as "Original" in Tradr Media; it has no ref, its facts are in `sources`. */
  original?: boolean;
  /** #626 (Last slides): the last slides this post had before, newest last, for "Put back the one before". */
  lastBefore?: SlideBefore[];
};

/** One reel on one page other than @tradr__app. `post` is the same hand-over record the poster keeps for @tradr__app
 *  (Instagram only: no tweet). `postedAt` = marked posted by hand. */
export type PagePlacement = { plan?: ReelPlan | null; post?: NewsPost | null; postedAt?: number | null };

/** An Instagram page Tradr Media posts to (Settings → Pages). `id` never changes; the rest can be renamed. */
export type ReelPage = {
  id: string;
  name: string;
  /** Instagram handle without "@". Empty until filled in. */
  handle: string;
  color: string;
  /** The page's two default times (Rome). @tradr__app's are `desk.reelSlots`. */
  times: [string, string];
  /** Set by the poster when this page's own Chrome profile is signed in as `handle` (`poster.ts check <id>`). */
  ready?: { at: number; handle: string } | null;
};

export const isReel = (d: Pick<NewsDraft, "kind">) => d.kind === "reel";
/** Whether a draft belongs on a platform's board (an X-off draft is Instagram only). */
export const onPlatform = (d: Pick<NewsDraft, "xOff">, p: Platform) => !(p === "x" && d.xOff);
/** X copy of tradr__app posts: OFF (Mohamed, 4 Dec 2026, #432.7). The poster schedules Instagram only and never
 *  tweets. The X code is kept: set this to true to turn the copy back on (each draft's own xOff still applies). */
export const X_COPY_ON = false;
/** Whether the poster sends this draft's tweet. */
export const xCopyOn = (d: Pick<NewsDraft, "xOff">) => X_COPY_ON && !d.xOff;

export type NewsEdit = { at: number; field: "caption" | "x" | "slide"; slide?: number; before: string; after: string };

// ---------- Per platform (20 Nov 2026): every draft goes to both, each platform has its own state ----------

export type Platform = "ig" | "x";
export type PlatformState = "review" | "changes" | "ready" | "failed" | "posting" | "scheduled" | "posted" | "rejected";
export type BoardTab = "review" | "scheduled" | "posted" | "pitches";

/** Marked posted by hand after its automatic post failed before reaching Instagram (#628). */
export const markedAfterFailure = (d: Pick<NewsDraft, "status" | "post">) =>
  d.status === "posted" && d.post?.state === "failed" && !d.post.igScheduledAt;

/** Where a draft stands on one platform. Instagram is scheduled at a time (Instagram's own scheduler); the tweet goes out at once. */
export function platformState(d: NewsDraft, p: Platform, now: number): PlatformState {
  if (d.status === "rejected") return "rejected";
  const post = d.post;
  // #628: he posted it himself after the automatic post failed: his mark wins. Not when Instagram already had it (then
  // only the X half failed, and that warning stays).
  if (markedAfterFailure(d)) return "posted";
  if (p === "ig") {
    if (post?.igScheduledAt) return post.igAt > now ? "scheduled" : "posted";
    if (post && (post.state === "queued" || post.state === "running")) return "posting";
    if (post?.state === "failed") return "failed";
  } else {
    if (post?.tweetUrl) return "posted";
    if (post && (post.state === "queued" || post.state === "running")) return "posting";
    if (post?.state === "failed") return "failed";
  }
  if (d.status === "posted") return "posted"; // marked posted by hand (before the Post button)
  if (d.status === "changes") return "changes";
  if (d.status === "approved") return "ready";
  return "review";
}

export const tabOf = (s: PlatformState): Exclude<BoardTab, "pitches"> =>
  s === "scheduled" || s === "posting" ? "scheduled" : s === "posted" ? "posted" : "review";

export const PLATFORM_STATE_LABEL: Record<PlatformState, string> = {
  review: "To review", changes: "Changes asked", ready: "Approved · ready to post", failed: "Posting failed",
  posting: "Posting…", scheduled: "Scheduled", posted: "Posted", rejected: "Rejected",
};

/** The X half failed after the Instagram half went through (24 Nov 2026): the post is on Instagram only, NOT on
 *  purpose. Never true for an Instagram-only (xOff) draft. */
export const xFailed = (d: NewsDraft, now: number) =>
  onPlatform(d, "x") && !!d.post?.igScheduledAt && platformState(d, "x", now) === "failed";

/** A platform's state in words, knowing Instagram-only drafts ("Off (Instagram only)") and X failures ("X failed"). */
export function stateLabel(d: NewsDraft, p: Platform, now: number) {
  if (!onPlatform(d, p)) return "Off (Instagram only)";
  const s = platformState(d, p, now);
  if (p === "x" && s === "failed") return "X failed";
  return PLATFORM_STATE_LABEL[s];
}

/** Instagram's web scheduler takes posts from 20 minutes ahead up to 29 days ahead (its calendar greys out day 30;
 *  tested 17 Nov 2026, though Meta's help says 75 days). The picker's earliest choice is 30 minutes
 *  (the poster needs a minute or two to pick it up and fill the form); the server refuses anything under 25. */
export const IG_MIN_LEAD_MS = 25 * 60e3;
export const IG_MAX_LEAD_MS = 29 * 24 * 3600e3;

/** queued → running → done | failed. Instagram is scheduled at the time picked on Post (default 24 h) in Instagram's own scheduler (so music can be
 *  added from the phone); the tweet goes out at once. Each half is recorded as it finishes, so a retry skips it. */
export type NewsPost = {
  state: "queued" | "running" | "done" | "failed";
  requestedAt: number;
  /** When the Instagram post goes live (ms). */
  igAt: number;
  igScheduledAt: number | null;
  tweetUrl: string | null;
  error: string | null;
  updatedAt: number;
};

export type NewsSuggestion = {
  id: string;
  rev: number;
  text: string;
  url: string | null;
  /** pitch = a one-line idea from the news-scout run, waiting for "Make this one" (→ queued). */
  status: "queued" | "done" | "skipped" | "pitch";
  /** Started as a pitch: "chosen" (Make this one) or "dismissed" (×). The run learns from both. */
  pitch?: "chosen" | "dismissed";
  /** Why it was skipped, or the draft it became. */
  note: string;
  draftId: string | null;
  createdAt: number;
  updatedAt: number;
};

export type StyleRef = { id: string; url: string; w: number; h: number; note: string; addedAt: number };

export type EndOption = { id: string; line: string; sub: string; url: string };

export type NewsDesk = {
  /** Style references the owner dropped in. */
  refs: StyleRef[];
  /** The written style guide every draft follows (markdown). */
  guide: string;
  guideUpdatedAt: number | null;
  /** Ref ids the current guide already accounts for. */
  guideRefIds: string[];
  /** The last-slide wording options, and the one chosen (null = not chosen yet, the first is used). */
  endOptions: EndOption[];
  endChoice: string | null;
  lastRunAt: number | null;
  lastRunSummary: string;
  /** The taste file (what Mohamed approves, rejects and changes), kept by the news-scout run; a copy of .news/taste.md. */
  taste?: string;
  tasteUpdatedAt?: number | null;
  /** Review events up to this time are already learned into the taste file. */
  tasteSeenAt?: number | null;
  /** The last weekly "what I learned" push. */
  weeklyAt?: number | null;
  /** Reels planner: the two daily slot times (Rome, "HH:MM"). Unset = 15:00 and 21:00. */
  reelSlots?: string[];
  /** Three pages (1 Dec 2026, #380). Unset = the three defaults (src/lib/pages.ts). */
  pages?: ReelPage[];
};

export const NEWS_DESK_DEFAULTS: NewsDesk = {
  refs: [], guide: "", guideUpdatedAt: null, guideRefIds: [], endOptions: [], endChoice: null, lastRunAt: null, lastRunSummary: "",
};

export const endSlideOf = (d: NewsDesk) => d.endOptions.find((o) => o.id === d.endChoice) ?? d.endOptions[0] ?? null;

export const NEWS_STATUS_LABEL: Record<NewsStatus, string> = {
  draft: "Draft", changes: "Changes asked", approved: "Approved", rejected: "Rejected", posted: "Posted",
};
