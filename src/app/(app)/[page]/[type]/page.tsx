import { notFound } from "next/navigation";
import { pageBySlug, typesOf, type TypeId } from "@/lib/hub";
import { HubView } from "@/components/hub/hub";

// Tradr Media v3 (#432): one page, one content type: e.g. /tradr-app/reels, /range-fx/group, /newsletter/monday.
export default async function TypePage({ params }: { params: Promise<{ page: string; type: string }> }) {
  const { page, type } = await params;
  const p = pageBySlug(page);
  if (!p || !typesOf(p).includes(type as TypeId)) notFound();
  return <HubView pageId={p.id} type={type as TypeId} />;
}
