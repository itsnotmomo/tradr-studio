import { body, route } from "@/lib/server/api";
import { mutateItem, UserError } from "@/lib/server/store";

type Ctx = { params: Promise<{ id: string }> };
type B = { action: "schedule" | "unschedule" | "markPosted" | "unmarkPosted" | "trash" | "restore"; at?: number };

// Stories, highlights, Telegram posts and emails (#432): only three states, set by hand. "Scheduled" here is a time
// he plans to post it; nothing is sent from Tradr Media. Never reads Instagram, Telegram or Resend.
export const POST = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const b = await body<B>(req);
  return mutateItem(id, (d) => {
    const now = Date.now();
    const log = (what: string) => (d.history ??= []).push({ at: now, what });
    switch (b.action) {
      case "schedule": {
        const at = Math.round(Number(b.at) / 60e3) * 60e3;
        if (!Number.isFinite(at) || at < now - 60e3) throw new UserError("Pick a time that is still ahead.");
        if (d.trashedAt) throw new UserError("Restore it first.");
        d.state = "scheduled"; d.scheduledAt = at; d.postedAt = null;
        log(`Scheduled for ${new Date(at).toISOString()}`);
        break;
      }
      case "unschedule":
        if (d.state !== "scheduled") break;
        d.state = "draft"; d.scheduledAt = null; log("Unscheduled");
        break;
      case "markPosted":
        if (d.trashedAt) throw new UserError("Restore it first.");
        d.state = "posted"; d.postedAt = now; d.scheduledAt = null; log("Marked posted");
        break;
      case "unmarkPosted":
        if (d.state !== "posted") break;
        d.state = "draft"; d.postedAt = null; log("Posted mark removed");
        break;
      case "trash":
        if (!d.trashedAt) { d.trashedAt = now; log("Moved to Trash"); }
        break;
      case "restore":
        if (d.trashedAt) { d.trashedAt = null; log("Restored from Trash"); }
        break;
      default:
        throw new UserError("Unknown action");
    }
  });
});
