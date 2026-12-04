import { body, route } from "@/lib/server/api";
import { UserError } from "@/lib/server/store";
import { approve, unschedule } from "@/lib/server/newsletter";

type Ctx = { params: Promise<{ id: string }> };

export const maxDuration = 120;

// The newsletter buttons (#432.3/.4): Approve (his OK to send that exact email at its send time) and Unschedule.
export const POST = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const b = await body<{ action: "approve" | "unschedule" }>(req);
  if (b.action === "approve") return approve(id);
  if (b.action === "unschedule") return unschedule(id);
  throw new UserError("Unknown action");
});
