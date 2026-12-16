import { notFound } from "next/navigation";
import { book, chapterIndex, plain } from "@/lib/book";
import { Reader } from "@/components/book/reader";

export function generateStaticParams() {
  return book.chapters.map((c) => ({ chapter: c.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ chapter: string }> }) {
  const c = book.chapters[chapterIndex((await params).chapter)];
  return { title: c ? `${plain(c.title)} · The Range Method` : "The Range Method" };
}

// #556: one chapter per screen. Swipe or the buttons go to the next / previous chapter.
export default async function ChapterPage({ params }: { params: Promise<{ chapter: string }> }) {
  const i = chapterIndex((await params).chapter);
  if (i < 0) notFound();
  const c = book.chapters[i];
  const link = (j: number) => (book.chapters[j] ? { id: book.chapters[j].id, label: book.chapters[j].label || plain(book.chapters[j].title) } : null);
  return <Reader chapter={c} prev={link(i - 1)} next={link(i + 1)} n={i + 1} total={book.chapters.length} />;
}
