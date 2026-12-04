# tradr__app dark carousels: style doc (#432.5, 4 Dec 2026)

Written from what Mohamed posted on @tradr__app (the old Studio's Posts, Oct–Nov 2026: 46 posts) and the references
he chose (zcfxtrading, tradezella, tradespad; they allowed remakes). Shown in Tradr Media → tradr__app → Posts → Taste
(src/lib/taste.ts keeps the same rules in short). Made by the news run, 2 a day, as Drafts. Nothing is posted by itself.

## What these posts are
- Trader life and trading truths, told in one look: a table, a list, a grid, a flow chart, a calendar, a quote card,
  a line that hits. Relatable first ("Challenge failed ×12 → Payout received", "Plan A–Q: trading", "Month 1–6 grids").
- **For the audience, never about Tradr.** No feature pitch, no "download". The bio and the link carry the app.
- Each one is either an **exact remake** of a reference post (same idea, same layout, our look and words) or a **new one
  inspired by** it. The reference (handle + link) is saved with the draft and shown in the viewer.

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
- One idea per carousel; 1–4 slides. A single strong slide is fine (most of his were single).
- Real numbers only when presented as fact; illustrative numbers (Trader A +$300 / −$100) only where the reference did
  the same and it's obviously an example. No profit promises, never the word "signal", no guru talk.
- No faded/half-visible text as the main content; a fade is allowed only as a deliberate echo (the "Trading will work
  out" repeated list).
- Caption: one or two plain lines + 3–6 hashtags. Credit the reference in the caption when it's an exact remake:
  "Idea: @handle".
- Don't remake a reference already remade (the old Studio's Posts and earlier drafts are tracked: `desk.ts darkrefs`).
- Readable on a phone: open every slide at full size, then at 360 px wide; nothing under ~22 px at 1080.

## How the run makes one
1. `desk.ts darkrefs` → open Inspiration requests first (made in this run), then the unused references.
2. Write `slide-1.html …` (body fragment; base.css is injected), `npx tsx scripts/news/dark.ts <folder>`, look at
   `sheet.jpg` and every slide.
3. `desk.ts carousel <carousel.json>` with `"home": "tradr_app"`, `"ref": {handle, url, image, how, inspoId,
   requestId?}`. A request is marked done with the draft.
