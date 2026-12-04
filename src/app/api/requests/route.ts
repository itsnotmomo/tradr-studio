import { body, route } from "@/lib/server/api";
import { createRequest, getInspo, listRequests, UserError } from "@/lib/server/store";
import { isHubPageId, isTypeId, type RequestMode } from "@/lib/hub";

// Inspiration requests (#432): "Make this exact" / "Make it with changes" / "Make our own". Saved for Sara, who reads
// them in HQ (scripts/media/requests.ts). Nothing is made in Tradr Media.
export const GET = route(async (req) => {
  const open = new URL(req.url).searchParams.get("status") === "open";
  const all = (await listRequests()).filter((r) => !open || r.status === "open").sort((a, b) => b.createdAt - a.createdAt);
  return { requests: all };
});

export const POST = route(async (req) => {
  const b = await body<{ mode: RequestMode; note?: string; page: string; type: string; inspoId: string }>(req);
  if (!["exact", "changes", "own"].includes(b.mode)) throw new UserError("Unknown request.");
  if (!isHubPageId(b.page) || !isTypeId(b.type)) throw new UserError("Unknown page or type.");
  const note = String(b.note ?? "").trim().slice(0, 1000);
  if (b.mode === "changes" && !note) throw new UserError("Write the changes in a few words.");
  const it = await getInspo(String(b.inspoId));
  if (!it) throw new UserError("That inspiration item is gone.");
  return createRequest({
    mode: b.mode, note, page: b.page, type: b.type, status: "open",
    ref: { source: "inspo", id: it.id, url: it.url, username: it.username, description: it.description, image: it.images?.[0]?.url ?? null, format: it.format },
  });
});
