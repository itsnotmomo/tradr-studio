// #432 (Mohamed, 5 Dec 2026): tradr__app never gets TECHNICAL CHART posts. He binned every one the runs made
// (footprint / order flow, volume profile, indicators, chart patterns and setups explained on charts, platform
// settings…). Runs skip them in `desk.ts darkrefs` (the fallback pool) and `latest.ts` (their fresh posts of the last
// 24 h), reading the post's caption AND the words on its slides (OCR, cached). The run's own look at the slides still
// decides the ones words can't catch (a chart setup with no text): skip those with `desk.ts darkskip`.

/** Each entry: a plain name shown in the skip reason + the words that give it away. Words, not loose fragments:
 *  "setup" alone or "chart" alone are not enough (mindset posts use them); they must come with chart terms. */
const TERMS: [string, RegExp][] = [
  ["footprint / order flow", /\bfoot\s?prints?\b|\border\s?flow\b|\bdelta (?:divergence|imbalance)|\bcumulative delta\b|\b(?:bid|ask)[\s/-]+(?:ask|bid) imbalance|\bimbalances?\b.{0,80}\b(?:bid|ask)\b|\babsorption\b|\bdom\b|\bdepth of market\b|\btape reading\b|\bheat\s?map\b/i],
  ["volume profile", /\bvolume profile\b|\bvwap\b|\bpoint of control\b|\bvalue area\b|\b(?:poc|vah|hvn|lvn)\b|\bmarket profile\b|\btpo\b/i],
  ["indicators", /\b(?:best|top \d+|my|free) indicators?\b|\bindicators? (?:for|that|you|to use)\b|\brsi\b|\bmacd\b|\bstochastic\b|\bbollinger\b|\bichimoku\b|\bfibonacci\b|\bfib (?:retracement|levels?|extension)\b|\bmoving averages?\b|\b(?:\d+\s?)?[es]ma\b|\batr\b|\bpivot points?\b|\bsupertrend\b|\bparabolic sar\b|\badx\b|\bobv\b/i],
  ["chart patterns", /\bchart patterns?\b|\bcandlestick patterns?\b|\bhead (?:and|&) shoulders\b|\bdouble (?:top|bottom)s?\b|\btriple (?:top|bottom)s?\b|\bcup (?:and|&) handle\b|\b(?:bull|bear)(?:ish)? (?:flag|pennant|engulfing|harami)\b|\b(?:rising|falling) wedge\b|\b(?:ascending|descending|symmetrical) triangle\b|\bengulfing\b|\bdoji\b|\bhammer candle|\bshooting star\b|\bpin\s?bar\b|\bmorning star\b|\bevening star\b|\bthree (?:white soldiers|black crows)\b|\binside bar\b|\bmarubozu\b/i],
  ["setups on charts", /\border blocks?\b|\bfair value gaps?\b|\bfvg\b|\bbreak of structure\b|\bbos\b|\bchoch\b|\bchange of character\b|\bliquidity (?:sweep|grab)s?\b|\bsupply (?:and|&) demand zones?\b|\bsupport (?:and|&) resistance\b|\btrend\s?lines?\b|\bmarket structure\b|\bsmart money concepts?\b|\bsmc\b|\bict\b|\bkill\s?zones?\b|\bbreaker blocks?\b|\bmitigation block\b|\bentry model\b|\bsniper entr|\bwyckoff\b|\b(?:accumulation|distribution) schematics?\b|\b(?:impulsive|corrective) (?:moves?|waves?|legs?)\b|\bpois?\b|\bpoints? of interest\b|\bmitigat(?:e|es|ed|ion|ing)\b|\b(?:supply|demand) zones?\b|\bs\s?&\s?d\b|\binducement\b|\b[hl]tf\b|\bfractal\b|\bstructure is king\b|\bliquidity pools?\b|\bsee the liquidity\b|\b(?:\d{1,2}m|[mh]\d{1,2}|4h|1h) (?:entry|structure|trap|setup|direction)\b|\bentry timeframes?\b|\btrade recap\b|\belliott waves?\b|\bharmonic patterns?\b|\bentry setups?\b|\b(?:bullish and bearish|bearish and bullish)\b|\b(?:stair-step|textbook|real|price|bullish|bearish) structure\b/i],
  ["chart types", /\b(?:renko|heikin[\s-]?ashi|range bars?|tick charts?|line chart vs|candlestick vs|vs (?:a )?(?:footprint|candlestick|renko))\b/i],
  ["platform settings", /\b(?:tradingview|mt4|mt5|metatrader|ninjatrader|ninja trader|sierra chart|thinkorswim|ctrader|atas|bookmap|quantower)\b.{0,80}\b(?:settings?|set ?up|layout|template|colou?rs?|hotkeys?|shortcuts?|tools?|features?)\b|\bchart (?:settings|colou?rs|layout|template)\b|\bbest settings\b/i],
];

/** The kind of technical chart post this is (plain words), or null. */
export function technicalKind(...texts: (string | null | undefined)[]): string | null {
  const t = texts.filter(Boolean).join("\n").replace(/\s+/g, " ");
  for (const [name, re] of TERMS) { const m = t.match(re); if (m) return `${name} ("${m[0].trim().slice(0, 40)}")`; }
  return null;
}

export const TECHNICAL_RULE = "never technical chart posts for tradr__app (Mohamed, 5 Dec): footprint / order flow, volume profile, indicators, chart patterns and setups explained on charts, platform settings";

/** #432 (Mohamed 5 Dec: "for the ones I put in Trash, look at how they're made and stop making them"). Read from the 21
 *  tradr__app drafts he trashed with a tap (4-5 Dec) next to the 32 he kept or posted. Every run reads this before it
 *  picks a remake or builds the Original; the same lines are in docs/dark-carousels.md and the Taste box. */
export const DONT_MAKE: string[] = [
  "Trading-method lessons: chart tools, setups, indicators, order flow, contract specs, platform colours, risk:reward or win-rate tables, broker/market comparisons (Futures vs CFDs). He binned every one.",
  "Long text explainers: 5-12 slides of small paragraphs or numbered rules (12 boring rules, 5 stages, the strategy loop, 7 differences). A post you have to read is out.",
  "Number-heavy history and stat carousels: timelines, dates, record falls, dollar losses, recovery tables, reading lists (all 5 of our Originals so far: worst days, 400 years, 5 books, 5 losses, after the crash).",
  "Anything that is his own grid's idea again (prop firm trader vs owner, career journeys, chart colours part 2), even from another account.",
  "Our own 'inspired' carousels in a grey look with a small footer and no ending slide (4 Dec).",
];
/** What he keeps (same evidence): one strong picture or simple diagram about trader mindset or trader life, read in
 *  two seconds (dopamine chart, expectation vs reality, in/out of my control, market psychology cycle, market tier list,
 *  trading vs social life), short punchy one-liners, and few-slide lists where each slide is one big idea. */
export const KEEP_MAKING = "one strong picture or simple diagram about trader mindset or trader life, read in two seconds; punchy one-liners; few-slide lists with one big idea per slide";
