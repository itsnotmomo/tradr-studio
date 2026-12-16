"use client";

import { useMemo, useState, type MouseEvent } from "react";

// What a <video> on screen plays: on a phone the small copy when there is one, otherwise the original.
// ONLY for a <video src>. Downloads, sharing and posting use the slide's own url (full quality): never use this there.
let small: Record<string, string> = {};
export function setPreviews(map: Record<string, string> | undefined) { if (map) small = map; }

const onPhone = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

/** Props for a <video>. Falls back to the original if the small copy fails; the browser's own "save" is off on a small copy. */
export function usePlayback(url: string | null | undefined) {
  const [failed, setFailed] = useState<string | null>(null);
  // Picked once per video: a data refresh never restarts what is playing.
  const pick = useMemo(() => (url && onPhone() ? small[url] ?? url : url), [url]);
  const src = failed && failed === url ? url : pick;
  const isSmall = !!url && src !== url;
  return {
    src: src ?? undefined,
    onError: isSmall ? () => setFailed(url) : undefined,
    controlsList: isSmall ? "nodownload" : undefined,
    onContextMenu: isSmall ? (e: MouseEvent) => e.preventDefault() : undefined,
  };
}
