import { notFound } from "next/navigation";
import { pageBySlug, typesOf, REVIEW_PAGE, type TypeId } from "@/lib/hub";
import { HubView } from "@/components/hub/hub";
import { ReviewView } from "@/components/hub/review";
import { LastSlidesView } from "@/components/hub/lastslides";
import { LAST_SLIDES_PAGE } from "@/lib/lastslides";

// Tradr Media v3 (#432): one page, one content type: e.g. /tradr-app/reels, /range-fx/group, /newsletter/monday.
export default async function TypePage({ params }: { params: Promise<{ page: string; type: string }> }) {
  const { page, type } = await params;
  const p = pageBySlug(page);
  // tradr markets → To review (#432, 5 Dec 2026): the news run's drafts, the old Studio layout.
  if (p?.id === REVIEW_PAGE && type === "review") return <ReviewView />;
  // tradr__app → Last slides (#626): the library of last slides, and pairing them with posts.
  if (p?.id === LAST_SLIDES_PAGE && type === "last-slides") return <LastSlidesView />;
  if (!p || !typesOf(p).includes(type as TypeId)) notFound();
  return <HubView pageId={p.id} type={type as TypeId} />;
}
