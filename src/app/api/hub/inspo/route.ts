import { route } from "@/lib/server/api";
import { listInspo } from "@/lib/server/store";
import { DARK_POST_REFS, INSPO_ACCOUNT_PAGE, INSPO_FORMAT_TYPE, INSPO_ACCOUNT_ORDER, isHubPageId, isTypeId } from "@/lib/hub";

// Inspiration for one page and one content type (#432): the Inspo archive sorted by account (→ page) and format
// (→ type). Read only. #432.8 (the old Studio's Inspiration back): pick an account, its posts or reels come most liked
// first. tradr__app Posts and Reels see every account (TradeSpad first, then TradeZella, zcfxtrading, the rest).
export const GET = route(async (req) => {
  const u = new URL(req.url);
  const page = u.searchParams.get("page"), type = u.searchParams.get("type"), want = u.searchParams.get("account");
  if (!isHubPageId(page) || !isTypeId(type)) return { items: [], accounts: [], account: null };
  const all = await listInspo();
  const everyAccount = page === "tradr_app" && (type === "posts" || type === "reels");
  const fits = all
    .filter((i) => i.status !== "skip" && i.images?.length && i.username)
    .filter((i) => INSPO_FORMAT_TYPE[i.format ?? ""] === type
      && (everyAccount || (INSPO_ACCOUNT_PAGE[i.username ?? ""] ?? "tradr_app") === page || (page === "tradr_app" && type === "posts" && DARK_POST_REFS.includes(i.username ?? ""))));
  const count = new Map<string, number>();
  for (const i of fits) count.set(i.username!, (count.get(i.username!) ?? 0) + 1);
  const rank = (a: string) => { const k = INSPO_ACCOUNT_ORDER.indexOf(a); return k < 0 ? 99 : k; };
  const accounts = [...count.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([username, n]) => ({ username, count: n }));
  const account = want && count.has(want) ? want : accounts[0]?.username ?? null;
  const items = fits
    .filter((i) => i.username === account)
    .sort((a, b) => (b.likes ?? -1) - (a.likes ?? -1))
    .map((i) => ({ id: i.id, url: i.url, username: i.username, description: i.description, format: i.format, likes: i.likes, comments: i.comments, postedAt: i.postedAt ?? null, images: i.images.slice(0, 10) }));
  return { items, accounts, account };
});
