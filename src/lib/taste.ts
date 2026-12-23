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
    intro: "Exact content, OUR look (your rule, 5 Dec): 2 per news run, the most liked post of the last 24 hours (else the most liked unused saved one), simple diagrams and mindset first, never technical chart posts or what you trashed, copied exactly (same information, order, slides and diagrams) but always redone in our theme to match the @tradr__app grid, then our ending slide. Never \"inspired by\". Full doc: docs/dark-carousels.md.",
    rules: [
      "Content exact: same words, same information, same order, same number of slides, same charts and diagrams.",
      "Look always ours, like your grid: black background, white text, Tradr green (and red for loss) as accents, Inter and our mono font. A light, coloured or other-brand original is redone in our theme; charts and diagrams redrawn cleanly in our colours.",
      "No other brand's logo, watermark or app screenshot.",
      "Explanatory first (how-tos, concepts, diagrams, step by step); few plain-text quote posts. Every fact and number checked.",
      "Never technical chart posts (your call, 5 Dec): no footprint or order flow, volume profile, indicators, chart patterns or setups explained on charts, platform settings.",
      "Don't make (read from what you put in Trash, 5 Dec): trading-method lessons (chart tools, setups, contract specs, chart colours, risk:reward tables, Futures vs CFDs); long text explainers (5-12 slides of small paragraphs or numbered rules); number-heavy history and stat carousels (timelines, record falls, dollar losses, reading lists: all 5 Originals so far); your own grid's idea again; grey 'inspired' versions.",
      "Make more of what you keep: one strong picture or simple diagram about trader mindset or trader life that reads in two seconds, punchy one-liners, few-slide lists with one big idea per slide.",
      "Nothing fresh passes in 24 hours: the run remakes the most liked unused saved post instead (never technical, never a repeat), so every run gives you 2 drafts (your call, 5 Dec).",
      "Then our usual ending slide: \"Join the first social media platform for traders\", QR, phone.",
      "Never \"inspired by\" or a new concept: the run refuses it.",
      "Skipped: already posted or drafted, marked No, facts or numbers no longer true, carousels without every slide saved (listed as \"needs full slides\").",
      "The original (handle, link, likes) is saved with every draft and shown next to ours in the viewer.",
      "Caption in your style (all 46 of your Oct–Nov posts): your short line, then \"Tradr is the first Social Trading Platform on the internet. Track your trades, connect with traders and monetize your skill. Link in bio.\", then #mindset #trading #trader #tradr #motivation. No \"Idea: @handle\".",
      "Instagram only: no copy goes to X (your call, 4 Dec). Nothing is scheduled or posted by the run.",
      "Pinned posts: 1080x1440, keep the top-right corner clear (Instagram's pin icon).",
    ],
  },
  "tradr_app:tweets": {
    intro: "Tradr on X (#610, 23 Dec): heavily trading, personal, real. English only.",
    rules: [
      "Within 280 characters. About half are words only; the rest carry a picture, a real app screen or a video.",
      "Every date and feature is checked first. A look-back is clearly written as looking back.",
      "No user numbers, no profit promises, no invented figures, testimonials or founder stories, never \"signal\".",
      "Nothing about anything that isn't out yet.",
      "Nothing is posted or scheduled on X without your OK for that exact tweet.",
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
    intro: "News, in quantity: about 3 carousels per news run (08:00 and 17:00 Rome) in the old news look, plus Pitches. Sources are shown with each post.",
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
    intro: "News clip reels: 1 per news run (08:00 and 17:00 Rome).",
    rules: [
      "A real clip of something that happened (Congress hearings, Trump, Jensen Huang, Elon; finance, economy, tech), not edited.",
      "Only a short title and one caption line over the first seconds, in the Tradr news look (League Gothic, white, red accent).",
      "Official or public sources first: C-SPAN, government, company channels, press conferences. Never read from Instagram.",
      "The source's name, handle and link are saved with the draft and shown in the viewer.",
      "9:16, filling the frame (no bars, no blurred fill), centred on the person; original sound always kept.",
      "Never a headline about a real person's death; every number checked against the source.",
    ],
  },
  "range_fx:posts": { intro: "Nothing set for range.fx yet. The rules for every Instagram post apply.", rules: EVERY_POST },
  reels: { rules: REELS },
  "newsletter:monday": {
    intro: "The weekly recap of the markets, Monday to Sunday.",
    rules: [
      "Drafted by itself on Sunday 21:00 Rome; Mohamed's Approve here sends it Monday 10:00 Rome to all contacts. No Approve, nothing sent.",
      "The layout stays the same every week, and the name keeps \"Monday Brief\" (it fills tradr.me/monday-recap).",
      "Plain, direct, honest; real numbers only.",
    ],
  },
  "newsletter:thursday": {
    intro: "One thing, every Thursday: something new in the app, how the app helps you, or an announcement.",
    rules: [
      "Drafted by itself on Wednesday 21:00 Rome, in the Monday Brief's layout; Mohamed's Approve here sends it Thursday 10:00 Rome to all contacts. No Approve, nothing sent.",
      "Only what is really live or really true (the app's changes, the What's New stories, his requests). Never the Cup.",
      "Plain, direct, honest; no profit promises, never \"signal\", real numbers only.",
    ],
  },
};

export function tasteFor(page: HubPageId, type: TypeId): Taste | null {
  return TASTE[`${page}:${type}`] ?? TASTE[type] ?? null;
}
