import { route } from "@/lib/server/api";
import { getNewsDesk, listItems, listNews, listRequests } from "@/lib/server/store";
import type { NewsDraft } from "@/lib/news";

// Tradr Media v3 (#432): everything the galleries show, in one read. Drafts are slimmed (no history, edits, sources),
// so the phone gets a small answer.
export const GET = route(async () => {
  const [drafts, items, requests, desk] = await Promise.all([listNews(), listItems(), listRequests(), getNewsDesk()]);
  const slim = drafts.map((d) => {
    const { history: _h, edits: _e, sources: _s, photos: _p, confirmed: _c, reported: _r, ...rest } = d as NewsDraft & { spec?: unknown };
    void _h; void _e; void _s; void _p; void _c; void _r;
    delete (rest as { spec?: unknown }).spec;
    return { ...rest, history: [], sources: [], photos: [], confirmed: [], reported: [] } as NewsDraft;
  });
  return { drafts: slim, items, requests, desk, now: Date.now() };
});
