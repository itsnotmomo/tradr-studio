import type { Variant } from "./types";

type CaptionParts = Pick<Variant, "comment" | "tradr" | "hashtags">;

/** The three caption parts, joined the way they're posted. */
export const buildCaption = (v: CaptionParts) =>
  [v.comment, v.tradr, v.hashtags].map((s) => (s || "").trim()).filter(Boolean).join("\n\n");

export const hashtagCount = (t: string) => (t.match(/#[\p{L}\p{N}_]+/gu) || []).length;

/** Instagram counts characters, not bytes; emoji count as one. */
export const charCount = (t: string) => [...t].length;

/** #432.7 (Mohamed, 4 Dec 2026): tradr__app captions in his own style, the way all 46 of his Oct–Nov posts were
 *  written: his short line first, then this exact Tradr paragraph (the link-in-bio line), then these 5 hashtags,
 *  separated by blank lines. No source credit: his captions never had one. */
export const TRADR_APP_CAPTION_TRADR =
  "Tradr is the first Social Trading Platform on the internet. Track your trades, connect with traders and monetize your skill. Link in bio.";
export const TRADR_APP_HASHTAGS = "#mindset #trading #trader #tradr #motivation";
export const tradrAppCaption = (line: string) =>
  buildCaption({ comment: line, tradr: TRADR_APP_CAPTION_TRADR, hashtags: TRADR_APP_HASHTAGS });
/** What's wrong with a tradr__app caption (empty = it follows his pattern). */
export function tradrAppCaptionProblems(caption: string): string[] {
  const parts = caption.trim().split(/\n\s*\n/);
  const errs: string[] = [];
  if (parts.length < 3) errs.push("caption = his line, blank line, the Tradr line, blank line, the 5 hashtags");
  else {
    if (parts[parts.length - 1].trim() !== TRADR_APP_HASHTAGS) errs.push(`caption must end with exactly "${TRADR_APP_HASHTAGS}"`);
    if (parts[parts.length - 2].trim() !== TRADR_APP_CAPTION_TRADR) errs.push(`second to last paragraph must be exactly "${TRADR_APP_CAPTION_TRADR}"`);
    if (!parts.slice(0, -2).join("").trim()) errs.push("his short line comes first");
  }
  if (/\bIdea:\s*@/i.test(caption)) errs.push('no "Idea: @handle" (his captions never credited sources)');
  if (/\bsignal/i.test(caption)) errs.push('never the word "signal"');
  if (charCount(caption) > 2200) errs.push("over 2,200 characters");
  return errs;
}
