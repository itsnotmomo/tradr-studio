import { route } from "@/lib/server/api";
import { PREVIEWS_KV, type Previews } from "@/lib/previews";
import { getKv, getNewsDesk, listItems, listNews, listRequests, listSuggestions } from "@/lib/server/store";
import type { NewsDraft } from "@/lib/news";
import { LAST_SLIDES_KV, emptyLastSlides, type LastSlides } from "@/lib/lastslides";

// Tradr Media v3 (#432): everything the galleries show, in one read. Drafts are slimmed (no history, edits, sources),
// so the phone gets a small answer.
export const GET = route(async () => {
  const [drafts, items, requests, desk, sugs, small, lastSlides] = await Promise.all([listNews(), listItems(), listRequests(), getNewsDesk(), listSuggestions(), getKv<Previews>(PREVIEWS_KV, () => ({ map: {} })), getKv<LastSlides>(LAST_SLIDES_KV, emptyLastSlides)]);
  const slim = drafts.map((d) => {
    const { history: _h, edits: _e, photos: _p, confirmed: _c, reported: _r, ...rest } = d as NewsDraft & { spec?: unknown };
    void _h; void _e; void _p; void _c; void _r;
    delete (rest as { spec?: unknown }).spec;
    // Sources stay (#432.5): the viewer shows where a news post or clip comes from.
    return { ...rest, history: [], sources: (d.sources ?? []).slice(0, 8), photos: [], confirmed: [], reported: [] } as NewsDraft;
  });
  // #432.5: the news run's Pitches ("Make this real") and the stories queued for the next run, last 10 days.
  const since = Date.now() - 10 * 864e5;
  const pitches = sugs.filter((s) => (s.status === "pitch" || s.status === "queued") && s.createdAt > since)
    .sort((a, b) => b.createdAt - a.createdAt).slice(0, 40)
    .map(({ id, text, url, status, note, createdAt, pitch }) => ({ id, text, url, status, why: note, createdAt, chosen: pitch === "chosen" }));
  return { drafts: slim, items, requests, desk, pitches, previews: small.map, lastSlides, now: Date.now() };
});
