import { body, route } from "@/lib/server/api";
import { UserError } from "@/lib/server/store";
import { approve, itemByBroadcast, pickedSendAt, unschedule } from "@/lib/server/newsletter";

type Ctx = { params: Promise<{ id: string }> };

export const maxDuration = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The newsletter buttons (#432.3/.4): Approve (his OK to send that exact email at its send time) and Unschedule.
// #571: also pressed for him from the newsletter's chat in Tradr HQ (signed with HQ's key), where `id` may be the
// Resend broadcast id, and Approve may carry the new send time he picked (sendAt, ms), late sends included.
export const POST = route<Ctx>(async (req, { params }) => {
  const { id: raw } = await params;
  const b = await body<{ action: "approve" | "unschedule"; sendAt?: unknown }>(req);
  const byBroadcast = UUID.test(raw) ? await itemByBroadcast(raw) : null;
  const id = byBroadcast?.id ?? raw;
  if (b.action === "approve") return approve(id, Date.now(), pickedSendAt(b.sendAt));
  if (b.action === "unschedule") return unschedule(id);
  throw new UserError("Unknown action");
}, { hq: true });
