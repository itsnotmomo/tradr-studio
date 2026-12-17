import Link from "next/link";
import { book } from "@/lib/book";
import { Icon } from "@/components/icons";
import { ContinueReading } from "@/components/book/reader";

export const metadata = { title: "The Range Method · Tradr Media" };

// #556: the chapter list. Private like every Tradr Media page (proxy.ts).
export default function BookPage() {
  return (
    <div className="bk">
      <header className="bk-cover">
        <div className="bk-kicker">The book</div>
        <h1 className="bk-title">{book.title}</h1>
        <p className="bk-sub">{book.subtitle}</p>
      </header>
      <ContinueReading titles={Object.fromEntries(book.chapters.map((c) => [c.id, c.label || c.title.replace(/<[^>]+>/g, "")]))} />
      <ol className="bk-toc">
        {book.chapters.map((c) => (
          <li key={c.id}>
            <Link href={`/book/${c.id}`}>
              <span className="bk-toc-l">{c.label || " "}</span>
              <span className="bk-toc-t" dangerouslySetInnerHTML={{ __html: c.title }} />
            </Link>
          </li>
        ))}
      </ol>
      <a className="btn bk-pdf" href="/api/book/pdf" download><Icon name="download" size={16} /> Download PDF</a>
    </div>
  );
}
