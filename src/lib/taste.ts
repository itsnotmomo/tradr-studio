// Taste per content type (#432, 4 Dec 2026): Mohamed's own style rules, shown read-only in each gallery.
// Taken from the office memory (media/STATE.md "His rules for visuals", company/TASTE.md, media/DEPARTMENT.md
// "Mohamed's post rules") and docs/news-style-guide.md. Sara keeps this file current when he sets a new rule.
// A type with no rules yet is simply missing here: the gallery says "Not defined yet".
import type { HubPageId, TypeId } from "./hub";

export type Taste = { intro?: string; rules: string[] };

/** Rules for every Instagram post, slide and reel, on every page. */
const EVERY_POST: string[] = [
  "No big empty spaces, black or any colour. A tweet or screenshot sits in its own card, properly placed.",
  "Text adds to the story, never repeats what the picture shows. Give context: who, what set it off, why it matters.",
  "Big hook text in the poly look: League Gothic, white, balanced lines.",
  "The person's whole face is visible on slide 1, never cut by the headline.",
  "One idea per slide, fewest slides that hit. No filler slides, no boring stories, no names nobody knows.",
  "No promise of profit, never the word \"signal\", no gurus. Confident claims are fine, fake numbers never.",
];

const REELS: string[] = [
  "A reel fills the whole 9:16 frame: no black bars, no blurred or mirrored fill. A wide clip is cropped to fill, centred on the person.",
  "Original sound always kept.",
  "The content is for the audience, never about Tradr: the bio and the link carry the app.",
  "Informative, not too long: 30-60 seconds.",
  "Every idea is justified by a proven reel and its numbers.",
];

const TASTE: Partial<Record<`${HubPageId}:${TypeId}` | TypeId, Taste>> = {
  "tradr_app:stories": {
    rules: [
      "No logo. Title and caption top-left, stacked; title from about y 180.",
      "A big real iPhone bottom-right, whole. The phone dominates; no dead bands.",
      "Closing slides leave the link-sticker spot empty, with an arrow to it.",
      "The bar for app visuals is the App Store slides. Coded phone mockups and grey backgrounds are ugly.",
      "Posters read in one second: recognisable things (real logos) over descriptions, bold visible lines.",
    ],
  },
  "tradr_app:posts": {
    rules: [
      "Pinned posts: 1080x1440, keep the top-right corner clear (Instagram's pin icon).",
      "After the pins, posts are dark and green carousels.",
      ...EVERY_POST,
    ],
  },
  "tradr_app:highlights": {
    rules: [
      "Covers: Tradr green radial gradient with a white liquid-glass line icon and a soft green shadow, 1080x1920.",
      "Few words, the Tradr logo not on every frame, nothing that looks AI-made.",
      "The test: a stranger who has never heard of Tradr gives it 5 seconds.",
    ],
  },
  "tradr_social:posts": {
    intro: "News, in quantity.",
    rules: [
      "News says when it happened and shows the proof (the dated report, the post, the filing) up front.",
      "Pick the sharp angle. Every claim sourced; accusations attributed.",
      "When he names a story, build that story. When he insists on exact wording, use it as written.",
      "Viral stories: mirror what Polymarket and Kalshi posted, with our own first slide. Clips keep their sound.",
      "A quote slide: the quote big on top, in quote marks, exact words; who said it small underneath, no colon.",
      "Real numbers and real people; recheck moving prices just before posting. Never a headline about a real person's death.",
      ...EVERY_POST,
    ],
  },
  "tradr_social:reels": {
    rules: [
      "A viral clip goes out as a real 9:16 reel: the full native video, original sound, small bottom headline.",
      ...REELS,
    ],
  },
  "range_fx:posts": { intro: "Nothing set for range.fx yet. The rules for every Instagram post apply.", rules: EVERY_POST },
  reels: { rules: REELS },
  "newsletter:monday": {
    intro: "The weekly recap of the markets, Monday to Sunday.",
    rules: [
      "Drafted in Resend on Sunday night; Mohamed sends it himself, Monday 10:00 Rome, to all contacts.",
      "The layout stays the same every week, and the name keeps \"Monday Brief\" (it fills tradr.me/monday-recap).",
      "Plain, direct, honest; real numbers only.",
    ],
  },
};

export function tasteFor(page: HubPageId, type: TypeId): Taste | null {
  return TASTE[`${page}:${type}`] ?? TASTE[type] ?? null;
}
