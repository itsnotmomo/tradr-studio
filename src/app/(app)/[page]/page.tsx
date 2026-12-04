import { notFound, redirect } from "next/navigation";
import { hrefOf, pageBySlug, typesOf } from "@/lib/hub";

// A page on its own (e.g. /range-fx) opens on its first content type.
export default async function PageRoot({ params }: { params: Promise<{ page: string }> }) {
  const p = pageBySlug((await params).page);
  if (!p) notFound();
  redirect(hrefOf(p, typesOf(p)[0]));
}
