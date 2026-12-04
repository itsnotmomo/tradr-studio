import { body, route } from "@/lib/server/api";
import { mutateRequest, UserError } from "@/lib/server/store";

type Ctx = { params: Promise<{ id: string }> };

// Sara marks a request done once the piece is made in HQ (or reopens it).
export const POST = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const b = await body<{ status: "open" | "done" }>(req);
  if (b.status !== "open" && b.status !== "done") throw new UserError("Unknown status.");
  return mutateRequest(id, (r) => { r.status = b.status; });
});
