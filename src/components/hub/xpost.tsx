"use client";

// X (#610, 23 Dec 2026): a tweet and the profile, shown the way X shows them on a phone. Only a picture of it:
// nothing here talks to X. The name and picture come from the "Profile look" draft, so tweets show the new look.
import { useRef, useState } from "react";
import { usePlayback } from "@/lib/client/playback";
import { X_HANDLE } from "@/lib/hub";
import type { MediaItem, ItemMedia } from "@/lib/items";
import type { G } from "./data";

export type XLook = { name: string; avatar: string | null };
/** The look tweets are shown with: the newest profile draft that isn't in the Trash. */
export function xLook(items: MediaItem[]): XLook {
  const p = items.filter((i) => i.type === "xprofile" && !i.trashedAt).sort((a, b) => b.createdAt - a.createdAt)[0];
  return { name: p?.title || "Tradr", avatar: p?.cover?.url ?? null };
}

const Av = ({ look }: { look: XLook }) => (look.avatar ? <img className="xp-av" src={look.avatar} alt="" /> : <span className="xp-av" aria-hidden>T</span>);

/** Links, handles and tags in X's blue. */
function Text({ text }: { text: string }) {
  return <>{text.split(/((?:https?:\/\/)?(?:www\.)?tradr\.me[^\s]*|https?:\/\/\S+|(?<![\w@])[@#$][A-Za-z]\w*)/g).map((t, i) => (i % 2 ? <span key={i} className="xp-a">{t}</span> : t))}</>;
}

function Media({ media, live }: { media: ItemMedia[]; live: boolean }) {
  if (!media.length) return null;
  const one = media.length === 1;
  return (
    <span className="xp-media" data-n={Math.min(4, media.length)} style={one ? { maxWidth: `${Math.round((510 * media[0].w) / media[0].h)}px` } : undefined}>
      {media.slice(0, 4).map((m) => (m.kind === "video" && live
        ? <LiveVideo key={m.url} m={m} />
        : <span key={m.url} className="xp-m" style={one ? { aspectRatio: `${m.w} / ${m.h}` } : undefined}>
            <img src={m.kind === "video" ? m.poster ?? "" : m.url} alt="" loading="lazy" />
            {m.kind === "video" && <span className="xp-play" aria-label="Video">▶</span>}
          </span>))}
    </span>
  );
}

function LiveVideo({ m }: { m: ItemMedia }) {
  const play = usePlayback(m.url);
  return <video {...play} poster={m.poster ?? undefined} controls playsInline loop preload="metadata" style={{ aspectRatio: `${m.w} / ${m.h}` }} />;
}

/** One tweet. In the gallery it is a still; in the viewer (live) its video plays. */
export function XPost({ g, look, live = false }: { g: G; look: XLook; live?: boolean }) {
  return (
    <span className="xp">
      <Av look={look} />
      <span className="xp-b">
        <span className="xp-h"><b>{look.name}</b> <span>@{X_HANDLE}</span></span>
        {g.text && <span className="xp-t"><Text text={g.text} /></span>}
        <Media media={g.media} live={live} />
      </span>
    </span>
  );
}

/** The top of the profile: banner, round picture over it, name, handle, bio. First media = banner, cover = picture. */
export function XProfile({ g }: { g: G }) {
  const banner = g.media[0]?.url ?? null, av = g.item?.cover?.url ?? null;
  return (
    <span className="xpr">
      <span className="xpr-ban">{banner && <img src={banner} alt="Banner" />}</span>
      <span className="xpr-row">{av ? <img className="xpr-av" src={av} alt="Profile picture" /> : <span className="xpr-av" />}<span className="xpr-f">Follow</span></span>
      <span className="xpr-n">{g.title}</span>
      <span className="xpr-h">@{X_HANDLE}</span>
      <span className="xpr-bio"><Text text={g.text} /></span>
    </span>
  );
}

/** The viewer's stage. A tall tweet scrolls; at its top or bottom a swipe goes to the next one, as everywhere else. */
export function XStage({ g, look }: { g: G; look: XLook }) {
  const box = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState(0);
  return (
    <div className="xp-stage" ref={box}
      onTouchStart={() => setFrom(box.current?.scrollTop ?? 0)}
      onTouchEnd={(e) => { if (box.current && Math.abs(box.current.scrollTop - from) > 4) e.stopPropagation(); }}>
      <div className="xp-in">{g.type === "xprofile" ? <XProfile g={g} /> : <XPost g={g} look={look} live />}</div>
    </div>
  );
}
