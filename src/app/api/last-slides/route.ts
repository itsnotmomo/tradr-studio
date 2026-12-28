import { body, route } from "@/lib/server/api";
import { getKv, listNews, mutateKv, mutateNews, uid, UserError } from "@/lib/server/store";
import {
  LAST_SLIDES_KV, beforeOf, emptyLastSlides, hasOldEnding, latestMix, mixPlan, putBack, putLast, whyNot,
  type LastSlides, type SlideGroup,
} from "@/lib/lastslides";
import type { NewsDraft } from "@/lib/news";

// Last slides (#626): what he taps in tradr__app → Last slides and on a draft. Only the last slide of an unscheduled
// draft can change here; nothing is posted or scheduled.
type Body = { action: "judge" | "use" | "back" | "mix" | "mixUndo"; slide?: string; to?: SlideGroup; note?: string; draft?: string; mix?: string };

const lib = () => getKv<LastSlides>(LAST_SLIDES_KV, emptyLastSlides);
const slim = (d: NewsDraft) => ({ id: d.id, slides: d.slides, lastBefore: d.lastBefore ?? [], rev: d.rev, updatedAt: d.updatedAt });

/** Changes several posts; one that was scheduled or changed in the meantime is left as it is and counted. */
async function each(ids: string[], fn: (d: NewsDraft, i: number) => void) {
  const out = await Promise.allSettled(ids.map((id, i) => mutateNews(id, (d) => fn(d, i))));
  const bad = out.flatMap((r) => (r.status === "rejected" ? [r.reason as Error] : []));
  for (const e of bad) if (!(e instanceof UserError)) console.error("last-slides", e);
  return { changed: out.length - bad.length, left: bad.length };
}

export const POST = route(async (req) => {
  const b = await body<Body>(req);
  const now = Date.now();
  switch (b.action) {
    case "judge": {
      const { to } = b;
      if (to !== "liked" && to !== "out" && to !== "judge") throw new UserError("Unknown choice.");
      const doc = await mutateKv<LastSlides>(LAST_SLIDES_KV, emptyLastSlides, (l) => {
        const s = l.slides.find((x) => x.id === b.slide);
        if (!s) throw new UserError("That last slide isn't in the library.");
        s.group = to;
        s.judgedAt = to === "judge" ? null : now;
        if (b.note !== undefined) s.note = String(b.note).trim().slice(0, 2000);
      });
      return { slides: doc.slides, old: doc.old };
    }
    case "use": {
      const l = await lib();
      const s = l.slides.find((x) => x.id === b.slide);
      if (!s || s.group !== "liked") throw new UserError("Only last slides you liked can go on a post.");
      return slim(await mutateNews(String(b.draft), (d) => {
        const no = whyNot(d, l);
        if (no) throw new UserError(no);
        if (d.slides.at(-1)!.url !== s.url) putLast(d, s, now);
      }));
    }
    case "back": {
      const l = await lib();
      return slim(await mutateNews(String(b.draft), (d) => {
        const no = whyNot(d, l);
        if (no) throw new UserError(no);
        if (!putBack(d, now)) throw new UserError("There is no earlier last slide to put back.");
      }));
    }
    case "mix": {
      const [l, drafts] = await Promise.all([lib(), listNews()]);
      const { picks, left } = mixPlan(drafts, l);
      if (!picks.length) throw new UserError("No post still has the old ending.");
      const mix = uid();
      const r = await each(picks.map((p) => p.id), (d, i) => {
        if (whyNot(d, l) || !hasOldEnding(d, l)) throw new UserError("Changed since.");
        putLast(d, picks[i].slide, now, mix);
      });
      return { mix, changed: r.changed, left: r.left + left };
    }
    case "mixUndo": {
      const [l, drafts] = await Promise.all([lib(), listNews()]);
      const last = latestMix(drafts);
      if (!last || last.mix !== b.mix) throw new UserError("That mix can't be undone any more.");
      return each(last.ids, (d) => {
        if (whyNot(d, l) || beforeOf(d)?.mix !== b.mix) throw new UserError("Changed since.");
        putBack(d, now);
      });
    }
    default:
      throw new UserError("Unknown action");
  }
});
