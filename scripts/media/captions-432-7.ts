// #432.7 (Mohamed, 4 Dec 2026): the 7 tradr__app exact-remake drafts get captions in his own style (src/lib/caption.ts
// tradrAppCaption: his line + the Tradr line with "Link in bio." + the 5 hashtags; no "Idea: @handle"). Drafts only.
// Dry run by default; `apply` writes. Not recorded in `edits` (those are HIS hand edits, read as taste).
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/captions-432-7.ts [apply]
import { getNews, mutateNews } from "../../src/lib/server/store";
import { tradrAppCaption, tradrAppCaptionProblems } from "../../src/lib/caption";

const LINES: Record<string, string> = {
  "02981817-e08c-4abd-b9cf-d3a3ea154343": "Every loss is a lesson. Learn from it.", // Enjoy losing
  "aeb33201-3897-440e-a101-d650108a191a": "One day this will be you. Keep going ❤️‍🩹", // Look mom
  "ad90d952-a87e-4c7b-b4fd-d858aaf9fdae": "Tag someone who needs to see this 👇", // Best people to marry
  "0cac1bf4-cd22-40c9-b653-ff29a430598e": "You earned it. Keep showing up.", // Don't be surprised
  "a72aa5be-c2f5-40fe-b8f0-bdfa1b7e453d": "Quitting was never an option.", // Never know
  "5409e98a-4719-4612-a512-c4cf721de66a": "Most won't. That's the point.", // Top 0.1%
  "282f25a8-e642-43e8-b052-0b759cdd6122": "Someone out there wants it more. Lock in.", // Outperform
};

async function main() {
  const apply = process.argv[2] === "apply";
  for (const [id, line] of Object.entries(LINES)) {
    const d = await getNews(id);
    if (!d || d.home !== "tradr_app") throw new Error(`${id}: not a tradr__app draft`);
    if (d.status !== "draft" || d.plan || d.post) throw new Error(`${id}: not a plain draft (${d.status}); left alone`);
    const caption = tradrAppCaption(line);
    const bad = tradrAppCaptionProblems(caption);
    if (bad.length) throw new Error(`${id}: ${bad.join("; ")}`);
    console.log(`${apply ? "set" : "would set"} ${id.slice(0, 8)} ${d.title}\n  ${caption.replace(/\n/g, "\n  ")}`);
    if (apply) await mutateNews(id, (x) => {
      x.caption = caption;
      const spec = (x as unknown as { spec?: Record<string, unknown> }).spec;
      if (spec) spec.caption = caption;
      x.history.push({ at: Date.now(), what: "Caption rewritten in Mohamed's tradr__app style (#432.7)" });
    });
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
