"use client";

// #556: the Range book reader. One chapter per screen; swipe left/right (or the buttons, or the arrow keys) for the
// next / previous chapter. Charts tap to open full screen; homework answers sit behind "Show answers". Where you
// stopped is kept on this device only (localStorage).
import "./book.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import type { Block, Chapter } from "@/lib/book";

const KEY = "tradr-book-pos";
type Pos = { id: string; y: number; at: number };
type Nav = { id: string; label: string } | null;

const readPos = (): Pos | null => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; }
};

export function Reader({ chapter, prev, next, n, total }: { chapter: Chapter; prev: Nav; next: Nav; n: number; total: number }) {
  const router = useRouter();
  const [zoom, setZoom] = useState<string | null>(null);
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);

  // Back to where you stopped in this chapter, then keep it up to date.
  useEffect(() => {
    const p = readPos();
    const doc = document.documentElement;
    // After the fonts are in, so the page has its final height.
    if (p?.id === chapter.id && p.y > 0) document.fonts.ready.then(() => requestAnimationFrame(() => window.scrollTo(0, p.y * (doc.scrollHeight - innerHeight))));
    else window.scrollTo(0, 0);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      const max = doc.scrollHeight - innerHeight;
      localStorage.setItem(KEY, JSON.stringify({ id: chapter.id, y: max > 0 ? Math.min(1, scrollY / max) : 0, at: Date.now() } satisfies Pos));
    };
    const onScroll = () => { clearTimeout(timer); timer = setTimeout(save, 250); };
    // A new chapter starts at its top; a chapter you come back to keeps its place until you scroll.
    if (p?.id !== chapter.id) save();
    addEventListener("scroll", onScroll, { passive: true });
    return () => { clearTimeout(timer); removeEventListener("scroll", onScroll); };
  }, [chapter.id]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (zoom) { if (e.key === "Escape") setZoom(null); return; }
      if ((e.target as HTMLElement)?.closest?.("input, textarea")) return;
      if (e.key === "ArrowRight" && next) router.push(`/book/${next.id}`);
      if (e.key === "ArrowLeft" && prev) router.push(`/book/${prev.id}`);
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [zoom, next, prev, router]);

  const onStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) { touch.current = null; return; }
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  };
  const onEnd = (e: React.TouchEvent) => {
    const s = touch.current;
    touch.current = null;
    if (!s || zoom) return;
    const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
    // A clear sideways swipe only: long enough, mostly horizontal, quick.
    if (Math.abs(dx) < 90 || Math.abs(dy) > Math.abs(dx) * 0.5 || Date.now() - s.t > 800) return;
    if (dx < 0 && next) router.push(`/book/${next.id}`);
    if (dx > 0 && prev) router.push(`/book/${prev.id}`);
  };

  return (
    <div className="bk bk-read" onTouchStart={onStart} onTouchEnd={onEnd}>
      <div className="bk-bar">
        <Link href="/book" className="bk-back"><Icon name="left" size={18} />Contents</Link>
        <span className="bk-count">{n} of {total}</span>
      </div>
      <header className="bk-chead">
        {chapter.label && <div className="bk-kicker">{chapter.label}</div>}
        <h1 className="bk-ctitle" dangerouslySetInnerHTML={{ __html: chapter.title }} />
      </header>
      {chapter.pages.map((pg, i) => {
        const showHead = pg.homework && pg.head !== chapter.pages[i - 1]?.head;
        return (
          <section key={i} className={pg.homework ? "bk-page bk-hw" : "bk-page"}>
            {showHead && <div className="bk-hwhead">Homework</div>}
            <Blocks blocks={pg.blocks} onZoom={setZoom} />
          </section>
        );
      })}
      <nav className="bk-nav" aria-label="Chapters">
        {prev ? <Link href={`/book/${prev.id}`} className="bk-navb"><span className="bk-navk"><Icon name="left" size={15} />Previous</span><span className="bk-navl">{prev.label}</span></Link> : <span />}
        {next ? <Link href={`/book/${next.id}`} className="bk-navb bk-navn"><span className="bk-navk">Next<Icon name="right" size={15} /></span><span className="bk-navl">{next.label}</span></Link>
          : <Link href="/book" className="bk-navb bk-navn"><span className="bk-navk">The end</span><span className="bk-navl">Back to contents</span></Link>}
      </nav>
      {zoom && (
        <div className="bk-zoom" role="dialog" aria-label="Chart" onClick={() => setZoom(null)}>
          <button className="bk-zoom-x" aria-label="Close"><Icon name="x" size={20} /></button>
          <div className="bk-zoom-in" onClick={(e) => e.stopPropagation()} dangerouslySetInnerHTML={{ __html: zoom }} />
          <div className="bk-zoom-hint">Slide sideways to see all of it, or turn the phone. Tap outside to close.</div>
        </div>
      )}
    </div>
  );
}

function Blocks({ blocks, onZoom }: { blocks: Block[]; onZoom: (svg: string) => void }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.t) {
          case "h1": return <h2 key={i} className="bk-h" dangerouslySetInnerHTML={{ __html: b.html }} />;
          case "p": return <p key={i} className="bk-p" dangerouslySetInnerHTML={{ __html: b.html }} />;
          case "q": return <p key={i} className="bk-q" dangerouslySetInnerHTML={{ __html: b.html }} />;
          case "src": return <p key={i} className="bk-src" dangerouslySetInnerHTML={{ __html: b.html }} />;
          case "ul": return <ul key={i} className="bk-ul">{b.items.map((it, j) => <li key={j} dangerouslySetInnerHTML={{ __html: it }} />)}</ul>;
          case "fig": return (
            <button key={i} type="button" className="bk-fig" aria-label="Open the chart full screen" onClick={() => onZoom(b.svg)}
              dangerouslySetInnerHTML={{ __html: b.svg }} />
          );
          case "link": return <p key={i} className="bk-p"><a className="bk-link" href={b.href} target="_blank" rel="noreferrer" dangerouslySetInnerHTML={{ __html: b.html }} /></p>;
          case "answers": return (
            <details key={i} className="bk-ans">
              <summary><span className="bk-ans-show">Show answers</span><span className="bk-ans-hide">Hide answers</span>{b.label && <span className="bk-ans-l"> · {b.label}</span>}</summary>
              <div className="bk-ans-body"><Blocks blocks={b.blocks} onZoom={onZoom} /></div>
            </details>
          );
        }
      })}
    </>
  );
}

export function ContinueReading({ titles }: { titles: Record<string, string> }) {
  const [p, setP] = useState<Pos | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => { const v = readPos(); if (v && titles[v.id]) setP(v); }, [titles]);
  if (!p) return null;
  return (
    <Link href={`/book/${p.id}`} className="bk-cont">
      <span className="bk-kicker">Continue reading</span>
      <span className="bk-cont-t">{titles[p.id]}{p.y > 0.02 ? ` · ${Math.round(p.y * 100)}% in` : ""}</span>
      <Icon name="right" size={18} />
    </Link>
  );
}
