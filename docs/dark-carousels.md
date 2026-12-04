# tradr__app dark carousels: style doc (#432.5, 4 Dec 2026; rule and captions #432.7, 4 Dec)

## THE RULE (Mohamed, 4 Dec 2026): exact remakes of proven posts ONLY
- Every tradr__app carousel is an **exact remake** of a saved post that already proved itself: the most liked first,
  TradeSpad first, then TradeZella, zcfxtrading, then the rest.
- **Word for word, slide for slide, same font, same size, same layout and positions on black.** Then our usual ending
  slide ("Join the first social media platform for traders", QR, phone), added by `desk.ts carousel` itself.
- **Never "inspired by", never a new concept, never our own wording on their slides.** The code refuses it.
- Skipped: posts already posted or drafted on tradr__app, posts he marked "No", carousels where we don't have every
  slide (listed in the run summary as "needs full slides"), posts whose facts or numbers are no longer true, posts that
  can't be copied 1:1 (a photo of a person, their own app or brand on the slide). `desk.ts darkskip` keeps the list.
- Each draft keeps the original (handle, link, likes, every slide, exact) and the viewer shows it next to ours.
- 2 per news run (08:00, 17:00). Caption in HIS style (see "Captions" below). Nothing is scheduled or posted.
- X: tradr__app posts no longer send a copy to X (Mohamed, 4 Dec 2026). Instagram only.
- TradeSpad's black squares: Fira Mono (scripts/news/fonts, `FiraMono` in base.css), white on #000, ~43.9 px,
  line-height ~63 px, left edge x≈94, slashed zero (`font-feature-settings: "zero" 1`), a dimmed word #555.
  Measured against the original to within ~4 px before it's saved.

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
- 1080×1350 (4:5). Near-black background `#0b0b0b` (never grey, never a gradient wash).
- Type: Inter for statements, a monospace (SF Mono / Menlo) for lists, tables and "terminal" posts. Small and calm
  (26–44 px for lists, 40–64 px for statements); one big element at most. White `#f2f2f2`, dim `#8a8a8a`.
- Colour only as meaning: green `#2BB592` = win/profit/yes, red `#E5484D` = loss/no. Nothing else coloured.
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
1. `desk.ts darkrefs 2` → open "Make this exact" requests first, then the next posts in his order (the code leaves out
   used, No, done and skip-listed ones and lists carousels that need full slides).
2. Rebuild each original slide 1:1 in `slide-1.html …` (body fragment; base.css is injected), `npx tsx
   scripts/news/dark.ts <folder>`, compare with the original at full size and by measurement.
3. `desk.ts carousel <carousel.json>` with `"home": "tradr_app"`, `"ref": {handle, url, image, how: "exact", inspoId,
   likes, images, requestId?}`. It adds our ending slide and refuses anything that isn't an exact remake.
