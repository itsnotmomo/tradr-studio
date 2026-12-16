// Small copies of videos, for watching on the phone only (Mohamed, 16 Dec 2026: 25-53 MB reels dragged on 4 Mbps).
// Kept in their own list (kv "video-previews": original url -> small url), never inside a draft: posting, scheduling and
// downloading read the draft's own url, so they always use the full-quality original.
// Made on the Mac by scripts/news/previews.ts.
export type Previews = { map: Record<string, string> };
export const PREVIEWS_KV = "video-previews";
