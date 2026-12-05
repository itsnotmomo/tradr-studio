# tradr__app dark carousels: style doc (#432.5, 4 Dec 2026; rule and captions #432.7, 4 Dec; our theme always, 5 Dec)

## THE RULE (Mohamed, 4 Dec 2026; sharpened 5 Dec, #432.7 step 7b): exact CONTENT, OUR look
- Every tradr__app carousel copies a saved post that already proved itself, **exactly in content**: same words, same
  information, same order, same number of slides, same charts and diagrams. The most liked first.
- **Explanatory first** (his words, 5 Dec: "we don't want them all text… I want more explanatory stuff"): how-tos,
  concepts, diagrams, tables, cheat sheets, step by step (trading life, risk, habits, psychology). Few plain-text quote posts.
- **NEVER technical chart posts (Mohamed, 5 Dec 2026: he binned them all):** footprint / order flow, volume profile,
  indicators, chart patterns and setups explained on charts (S&D zones, order blocks, FVG, BOS/CHoCH, market structure,
  Wyckoff, liquidity diagrams, timeframe entries), chart types, platform settings and the like. Not as remakes, not as
  Originals. `scripts/news/technical.ts` leaves out the ones their words give away (caption + words on the slides) in
  `latest.ts` and `desk.ts darkrefs`; the run looks at the slides for the rest (`darkskip`). Check:
  `npx tsx scripts/news/technical-check.ts`.
- **Always OUR theme, matching his @tradr__app grid**, whatever the original looks like (light, coloured, another
  brand's style): black background, white text, Tradr green accents, our fonts and spacing (see "The look" below).
  Charts and diagrams are redrawn cleanly in our colours. **No other brand's logos, watermarks, handles or app UI**
  (a platform screenshot in a diagram is redrawn as a clean generic chart).
- **Never "inspired by", never a new concept, never our own wording on their slides.** The code refuses it.
- Then our usual ending slide ("Join the first social media platform for traders", QR, phone), added by
  `desk.ts carousel` itself.
- Skipped: posts already posted or drafted on tradr__app, posts he marked "No", carousels where we don't have every
  slide ("needs full slides"), posts whose facts are no longer true, posts that can't be redrawn in our theme (a photo
  of a person, a meme picture). `desk.ts darkskip` keeps the list. A plain arithmetic slip may be corrected to the true
  number, and said in the summary (5 Dec: MAN.FX's 1:6 break-even win rate 16.67% → 14.29%).
- Each draft keeps the original (handle, link, likes, every slide) and the viewer shows it next to ours.
- How we check a remake: the CONTENT against the original (every word and number, order, slide count, every chart
  element), the LOOK against his grid. Colours and fonts are never compared to the original (5 Dec: the old "measure
  against the original pixel by pixel" check was dropped; it only applied to same-look copies).
- **Per news run (08:00, 17:00; Mohamed, 5 Dec 2026): 2 drafts to choose from.** 1 EXACT remake of a post TradeSpad,
  TradeZella or zcfxtrading published in the last 24 h (their most liked so far; read by `scripts/news/latest.ts read`:
  only those 3 accounts, a handful of pages, 1-2 min apart, separate signed-out profile, never @tradr__app's, stops at
  any warning, max 40 pages a day, everything saved so nothing is read twice; technical chart posts never; nothing fresh and
  non-technical → no remake, the Original only, and the push says so) + 1 ORIGINAL in this dark style (`"original": true`, badge "Original"), built like the 3 he liked (worst days,
  5 books, 400 years): viral pattern, unique angle, best graphic, every fact in `sources`. Both pass the repeat check
  (words + pictures vs his 51 posts, Drafts, Trash) and carry an idea check; never "signal" (slides are read too).
- Caption in HIS style (see "Captions" below). Nothing is scheduled or posted.
- X: tradr__app posts no longer send a copy to X (Mohamed, 4 Dec 2026). Instagram only.
- Examples, 5 Dec: Order flow tools, Trendline break strategy, What most traders do vs what you should do (TradeZella),
  "SMC" trap (zcfxtrading), Risk:reward vs win rate (manfxtrade); restyled: How to Read Volume Profile (was TradeZella
  purple), One Bad Day (their blue line → green). Generators: ~/Documents/Tradr/Marketing work/tradr-432-7-step7b/src/.

## Captions: his style (#432.7, read from all 46 of his Oct–Nov tradr__app posts)
Every one of his captions is three parts, separated by a blank line (src/lib/caption.ts `tradrAppCaption`; `desk.ts
carousel` refuses any other shape):
1. **His line**: 1–2 short lines (sometimes 3–4 short paragraphs on a list or roadmap post) that react to the post or
   add the punchline, in the reader's voice. Plain, warm, a bit cheeky; often a short sentence like "I promise.",
   "Trust the process.", "Less is more, especially in trading.", "Where are you at?" (a question to comment on),
   "Read that again.". An emoji at most, sometimes ❤️‍🩹. Never repeats the slide word for word; never about the app.
2. **The Tradr line, word for word, every time** (this is how Tradr is mentioned, and the call to action):
   "Tradr is the first Social Trading Platform on the internet. Track your trades, connect with traders and monetize
   your skill. Link in bio."
3. **The same 5 hashtags, every time**: `#mindset #trading #trader #tradr #motivation`.
- No source credit ("Idea: @handle"): his captions never had one, even on the 3 posts made from a reference.
- Length: about 150–250 characters in all for most posts; the longer ones only on list/roadmap posts.
- Example (his "trading will work out", 27 Oct):
  > I promise.
  >
  > Tradr is the first Social Trading Platform on the internet. Track your trades, connect with traders and monetize your skill. Link in bio.
  >
  > #mindset #trading #trader #tradr #motivation

The rest of this page is the older background (what his own posts looked like); where it differs, THE RULE wins.

Written from what Mohamed posted on @tradr__app (the old Studio's Posts, Oct–Nov 2026: 46 posts) and the references
he chose (zcfxtrading, tradezella, tradespad; they allowed remakes). Shown in Tradr Media → tradr__app → Posts → Taste
(src/lib/taste.ts keeps the same rules in short). Made by the news run, 2 a day, as Drafts. Nothing is posted by itself.

## What these posts are
- Trader life and trading truths, told in one look: a table, a list, a grid, a flow chart, a calendar, a quote card,
  a line that hits. Relatable first ("Challenge failed ×12 → Payout received", "Plan A–Q: trading", "Month 1–6 grids").
- **For the audience, never about Tradr.** No feature pitch, no "download". The bio and the link carry the app.
- Each one is an **exact remake** of a reference post (THE RULE above). The reference is saved with the draft and shown
  next to ours in the viewer.

## The look (scripts/news/dark/base.css)
- 1080×1350 (4:5). Black background `#000` like his grid (never grey, never a gradient wash, no glow).
- Type: Inter for titles and statements, Fira Mono (`FiraMono`) for lists, labels, tables and "terminal" posts. Small and calm
  (26–44 px for lists, 40–64 px for statements); one big element at most. White `#f2f2f2`, dim `#8a8a8a`.
- Colour only as meaning: green `#2BB592` = accent, win/profit/yes, "what to do"; red `#E5484D` = loss/no/risk. Greys for
  neutral chart parts (bars, zones, grid lines `#2A2A2A`). Nothing else coloured: no purple, blue, cyan, yellow, orange.
- Layout centred, generous margins (≥ 96 px sides). The content block sits in the optical middle.
- Whitespace is part of this look (the minimal black post), but **no dead band**: the block is sized so the slide
  doesn't read empty on a phone. Test: on a 1/3-width tile (what the grid shows) the idea still reads.
- Tweet-card posts: "Tradr @tradr__app" with the real app icon, our own words only. **No made-up like/view counts.**
- Pictures: only real, licensed or public-domain art/film stills like the references (Wolf of Wall Street-style stills
  are the references' choice; use them only when the reference did). Never a fake screenshot of a real person's post.

## Rules
- As many slides as the original, one for one, plus our ending slide.
- Real numbers only when presented as fact; illustrative numbers (Trader A +$300 / −$100) only where the reference did
  the same and it's obviously an example. No profit promises, never the word "signal", no guru talk.
- No faded/half-visible text as the main content; a fade is allowed only as a deliberate echo (the "Trading will work
  out" repeated list).
- Caption: his style (see "Captions" above): his line + the Tradr line + the 5 hashtags. No "Idea: @handle".
- Don't remake a reference already remade (the old Studio's Posts and earlier drafts are tracked: `desk.ts darkrefs`).
- Readable on a phone: open every slide at full size, then at 360 px wide; nothing under ~22 px at 1080.

## How the run makes one
1. `desk.ts darkrefs 40` → open "Make this exact" requests first, then the next posts in his order (the code leaves out
   used, No, done and skip-listed ones and lists carousels that need full slides).
2. Rebuild each original slide in our theme in `slide-1.html …` (body fragment; base.css is injected), `npx tsx
   scripts/news/dark.ts <folder>`, compare the CONTENT with the original at full size, the look with his grid.
2b. **Repeat check (Mohamed, 5 Dec: "some of them we had already posted")**: `desk.ts repeatcheck <inspoId|shortcode>`
   compares the words (OCR) and pictures of every slide of the original with every slide on tradr__app: his posted grid
   (`.news/research/tradr__app-grid/content.json`, 51 posts, 163 slides, each with its idea), Drafts and the Trash. It
   prints the closest matches and every posted post's idea. Same idea in other words, restyled, from another account, or
   as one slide of a bigger carousel = a repeat: skip it (`darkskip` with his post's link). Write `ref.ideaCheck`: the
   closest posted idea and why this one is different. `carousel` refuses without it and refuses any word/picture repeat
   (original AND our slides). OCR tool: `swiftc -O scripts/news/ocr.swift -o .news/bin/ocr` (Mac only).
3. `desk.ts carousel <carousel.json>` with `"home": "tradr_app"`, `"ref": {handle, url, image, how: "exact", inspoId,
   likes, images, requestId?}`. It adds our ending slide and refuses anything that isn't an exact remake.
