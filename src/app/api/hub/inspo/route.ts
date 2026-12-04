import { route } from "@/lib/server/api";
import { listInspo } from "@/lib/server/store";
import { DARK_POST_REFS, INSPO_ACCOUNT_PAGE, INSPO_FORMAT_TYPE, isHubPageId, isTypeId } from "@/lib/hub";

// Inspiration for one page and one content type (#432): the Inspo archive sorted by account (→ page) and format
// (→ type). Read only. Newest on Instagram first, then most liked.
export const GET = route(async (req) => {
  const u = new URL(req.url);
  const page = u.searchParams.get("page"), type = u.searchParams.get("type");
  if (!isHubPageId(page) || !isTypeId(type)) return { items: [] };
  const all = await listInspo();
  const items = all
    .filter((i) => i.status !== "skip" && i.images?.length)
    .filter((i) => INSPO_FORMAT_TYPE[i.format ?? ""] === type
      && ((INSPO_ACCOUNT_PAGE[i.username ?? ""] ?? "tradr_app") === page || (page === "tradr_app" && type === "posts" && DARK_POST_REFS.includes(i.username ?? ""))))
    .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))
    .map((i) => ({ id: i.id, url: i.url, username: i.username, description: i.description, format: i.format, likes: i.likes, comments: i.comments, postedAt: i.postedAt ?? null, images: i.images.slice(0, 10) }));
  return { items };
});
