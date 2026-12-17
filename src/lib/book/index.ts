// #556: the Range book, read on the phone in Tradr Media (/book). book.json is made by scripts/book/export_book.py
// from the same source as the PDF; pdf.json by scripts/book/upload-pdf.ts. Server-only: the pages pass one chapter on.
import data from "./book.json";

export type Block =
  | { t: "h1" | "p" | "q" | "src"; html: string }
  | { t: "ul"; items: string[] }
  | { t: "fig"; key: string; svg: string }
  | { t: "answers"; label: string; blocks: Block[] }
  | { t: "link"; href: string; html: string };
export type BookPage = { head: string; homework: boolean; blocks: Block[] };
export type Chapter = { id: string; label: string; title: string; pages: BookPage[] };
export type Book = { title: string; subtitle: string; chapters: Chapter[] };

export const book = data as Book;
export const chapterIndex = (id: string) => book.chapters.findIndex((c) => c.id === id);
export const plain = (html: string) => html.replace(/<[^>]+>/g, "");
