import { notFound, redirect } from "next/navigation";
import { hrefOf, pageBySlug, typesOf, REVIEW_HREF, REVIEW_PAGE } from "@/lib/hub";

// A page on its own (e.g. /range-fx) opens on its first content type.
export default async function PageRoot({ params }: { params: Promise<{ page: string }> }) {
  const p = pageBySlug((await params).page);
  if (!p) notFound();
  // tradr markets opens on its drafts to review (#432, 5 Dec 2026).
  if (p.id === REVIEW_PAGE) redirect(REVIEW_HREF);
  redirect(hrefOf(p, typesOf(p)[0]));
}
