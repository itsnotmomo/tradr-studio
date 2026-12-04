// Tradr Media v3 (#432): content that isn't a reel or a carousel the poster can schedule (stories, highlights,
// Telegram posts, emails). Stored in its own Redis hash "items"; only three states, set by hand in Tradr Media
// (Posted = he marked it posted). Nothing here ever reads Instagram, Telegram or Resend.
import type { HubPageId, ItemState, RequestMode, TypeId } from "./hub";

export type ItemMedia = { url: string; kind: "image" | "video"; w: number; h: number; poster?: string | null };

export type MediaItem = {
  id: string;
  rev: number;
  page: HubPageId;
  type: TypeId;
  title: string;
  /** The caption, the Telegram text, or the email's subject line. */
  text: string;
  /** Email only: the preview line under the subject. */
  preview?: string;
  media: ItemMedia[];
  /** Highlights: the round cover. */
  cover?: ItemMedia | null;
  /** Email: the HTML, served by /api/hub/email/<id> (Blob serves .html as a download). */
  htmlUrl?: string | null;
  state: ItemState;
  /** When it is scheduled (state "scheduled"). */
  scheduledAt: number | null;
  /** When it went out (state "posted"); null = posted, date not known. */
  postedAt: number | null;
  /** Where it came from, in words (e.g. "#409 What's Tradr stories, posted by Mohamed"). */
  source: string;
  trashedAt?: number | null;
  history: { at: number; what: string }[];
  createdAt: number;
  updatedAt: number;
};

/** A press on "Make this exact" / "Make it with changes" / "Make our own" on an inspiration item: read by Sara in HQ. */
export type MediaRequest = {
  id: string;
  rev: number;
  mode: RequestMode;
  note: string;
  page: HubPageId;
  type: TypeId;
  /** The inspiration item, copied in so the request reads on its own. */
  ref: { source: "inspo"; id: string; url: string | null; username: string | null; description: string; image: string | null; format: string | null };
  status: "open" | "done";
  /** #432.5: the draft the run made from it. */
  draftId?: string | null;
  createdAt: number;
  updatedAt: number;
};
