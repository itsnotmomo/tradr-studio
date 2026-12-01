import { body, route } from "@/lib/server/api";
import { IG_MAX_LEAD_MS, IG_MIN_LEAD_MS } from "@/lib/news";
import { deleteNews, getNews, getNewsDesk, mutateNews, plannedReelIds, UserError } from "@/lib/server/store";
import { isLook, PLAN_MIN_LEAD_MS, romeAt, slotAt, slotTimes } from "@/lib/reels";
import { isValidHm, isValidYmd } from "@/lib/time";

type Ctx = { params: Promise<{ id: string }> };
type Action = "approve" | "reject" | "changes" | "posted" | "unpost" | "reopen" | "post" | "post-cancel" | "edit" | "swapSlide" | "plan" | "unplan" | "place" | "unplace" | "look"
  // Tradr Media v2 (1 Dec 2026, #377): the reels gallery.
  | "keep" | "unkeep" | "unschedule" | "trash" | "restore" | "markPosted";

// Review actions. Changes are made by the next "make news posts" run, which reads changeNote.
export const POST = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const b = await body<{ action: Action; note?: string; igAt?: number; field?: "caption" | "x"; value?: string; index?: number; url?: string; w?: number; h?: number; day?: string; slot?: number; time?: string; look?: string; keep?: boolean }>(req);
  const note = String(b.note || "").trim().slice(0, 2000);
  // Reels planner: where the slot is, and whether another planned reel already has it (read before the write).
  let planAt = 0;
  if (b.action === "place" && (!isValidYmd(b.day) || (b.slot !== 0 && b.slot !== 1))) throw new UserError("Unknown slot");
  let planSlot: 0 | 1 = 0;
  if (b.action === "plan") {
    const slots = slotTimes((await getNewsDesk()).reelSlots);
    if (b.time != null) {
      // v2: any day and time (Rome). Kept on the plan, so changing the default times never moves it.
      if (!isValidYmd(b.day) || !isValidHm(b.time)) throw new UserError("Pick a day and a time.");
      planAt = romeAt(b.day, b.time);
      planSlot = b.time === slots[0] ? 0 : b.time === slots[1] ? 1 : b.time < slots[1] ? 0 : 1;
    } else {
      if (!isValidYmd(b.day) || (b.slot !== 0 && b.slot !== 1)) throw new UserError("Unknown slot");
      planAt = slotAt(b.day, b.slot, slots);
      planSlot = b.slot;
    }
    if (planAt - Date.now() < PLAN_MIN_LEAD_MS) throw new UserError("That slot is too soon (Instagram needs about 35 minutes). Pick a later one.");
    const taken = (await plannedReelIds(planAt)).filter((x) => x !== id);
    for (const other of taken) {
      const o = await getNews(other);
      if (o?.plan && o.plan.at === planAt && !o.trashedAt) throw new UserError("That time already has a reel. Pick another time.");
    }
  }
  return mutateNews(id, (d) => {
    const now = Date.now();
    switch (b.action) {
      case "approve":
        d.status = "approved"; d.approvedAt = now; d.history.push({ at: now, what: "Approved" });
        break;
      case "reject":
        d.plan = null; d.placed = null;
        d.status = "rejected"; d.history.push({ at: now, what: note ? `Rejected: ${note}` : "Rejected" });
        break;
      case "changes":
        if (!note) throw new UserError("Write what to change.");
        d.status = "changes"; d.changeNote = note; d.history.push({ at: now, what: `Changes asked: ${note}` });
        break;
      case "posted":
        if (d.status !== "approved") throw new UserError("Approve it first.");
        d.status = "posted"; d.postedAt = now; d.history.push({ at: now, what: "Marked posted" });
        break;
      case "unpost":
        d.status = "approved"; d.postedAt = null; d.history.push({ at: now, what: "Posted mark removed" });
        break;
      case "reopen":
        d.status = "draft"; d.changeNote = ""; d.history.push({ at: now, what: "Back to draft" });
        break;
      case "post": {
        // One-button posting: the poster on the Mac picks this up (scripts/news/poster.ts).
        // Every draft keeps its Post button (Mohamed, 17 Nov 2026): posted ones can be posted or rescheduled again.
        // Only a post already on its way is refused.
        if (d.post && (d.post.state === "queued" || d.post.state === "running")) throw new UserError("Already on its way.");
        const keep = d.post?.state === "failed" ? d.post : null; // a retry keeps what already went out
        const again = d.post?.state === "done" ? d.post : null; // posting again: Instagram is scheduled anew
        // A tweet that went out is never sent twice; posting again only reschedules Instagram.
        const tweetUrl = keep?.tweetUrl ?? again?.tweetUrl ?? null;
        // When the Instagram post goes live: the time picked with the Post button (default 24 h). A retry after Instagram
        // was already scheduled keeps that time; only the tweet is left to do.
        let igAt: number;
        if (keep?.igScheduledAt) igAt = keep.igAt;
        else if (b.igAt != null) {
          igAt = Math.ceil(Number(b.igAt) / 60e3) * 60e3;
          if (!Number.isFinite(igAt)) throw new UserError("Pick a time for Instagram.");
          if (igAt - now < IG_MIN_LEAD_MS) throw new UserError(`Instagram needs at least ${IG_MIN_LEAD_MS / 60e3} minutes' notice. Pick a later time.`);
          if (igAt - now > IG_MAX_LEAD_MS) throw new UserError("Instagram schedules at most 29 days ahead. Pick an earlier time.");
        } else igAt = Math.ceil((now + 24 * 3600e3) / 300e3) * 300e3;
        d.post = { state: "queued", requestedAt: now, igAt, igScheduledAt: keep?.igScheduledAt ?? null, tweetUrl, error: null, updatedAt: now };
        if (d.plan && d.plan.at !== igAt) d.plan = null;
        if (d.status !== "approved") { d.status = "approved"; d.approvedAt = now; }
        d.history.push({ at: now, what: keep ? "Post retried" : again ? "Post pressed again (Instagram rescheduled)" : "Post pressed" });
        break;
      }
      case "edit": {
        // A hand edit of the caption or the X text. Kept as before/after so the scout learns from it (taste file).
        if (d.post && (d.post.state === "queued" || d.post.state === "running")) throw new UserError("It's being posted right now. Edit it after.");
        if (b.field !== "caption" && b.field !== "x") throw new UserError("Unknown field");
        const value = String(b.value ?? "").replace(/\r\n/g, "\n").trim();
        if (!value) throw new UserError(b.field === "x" ? "The X text can't be empty." : "The caption can't be empty.");
        if (b.field === "x" && value.length > 280) throw new UserError(`The X text is ${value.length} characters (max 280).`);
        if (b.field === "x" && /https?:\/\//.test(value)) throw new UserError("No links in the X text.");
        if (b.field === "caption" && value.length > 2200) throw new UserError("Instagram captions stop at 2,200 characters.");
        const before = d[b.field];
        if (before === value) break;
        d[b.field] = value;
        const spec = (d as unknown as { spec?: Record<string, unknown> }).spec;
        if (spec) spec[b.field] = value; // a redo starts from the edited text
        (d.edits ??= []).push({ at: now, field: b.field, before, after: value });
        d.history.push({ at: now, what: `Edited the ${b.field === "x" ? "X text" : "caption"} by hand` });
        break;
      }
      case "swapSlide": {
        // A slide replaced by hand with an uploaded image (Blob). The old one is kept in edits.
        if (d.post && (d.post.state === "queued" || d.post.state === "running")) throw new UserError("It's being posted right now. Edit it after.");
        const i = Number(b.index);
        if (!Number.isInteger(i) || i < 0 || i >= d.slides.length) throw new UserError("Unknown slide");
        if (!b.url || !/\.public\.blob\.vercel-storage\.com\//.test(b.url)) throw new UserError("Upload the image first.");
        const before = d.slides[i].url;
        d.slides[i] = { kind: "image", url: b.url, w: Number(b.w) || 1080, h: Number(b.h) || 1350 };
        (d.edits ??= []).push({ at: now, field: "slide", slide: i + 1, before, after: b.url });
        d.history.push({ at: now, what: `Swapped slide ${i + 1} by hand` });
        break;
      }
      case "plan": {
        // Dropped into a planner slot: approved, kept on the draft until the poster releases it 2 h before the slot.
        if (d.kind !== "reel") throw new UserError("Only reels go in the planner.");
        if (d.status === "rejected" || d.trashedAt) throw new UserError("Restore it first.");
        if (d.post) throw new UserError("It's already with Instagram. It can't be moved here.");
        const from = d.plan ? `${d.plan.day} ${d.plan.time ?? `slot ${d.plan.slot + 1}`}` : null;
        const to = b.time ? `${b.day} ${b.time} Rome` : `${b.day} slot ${planSlot + 1}`;
        d.plan = b.time ? { day: b.day!, slot: planSlot, at: planAt, time: b.time } : { day: b.day!, slot: planSlot, at: planAt };
        d.placed = null;
        if (d.status !== "approved") { d.status = "approved"; d.approvedAt = now; }
        d.history.push({ at: now, what: from ? `Moved in the planner (${from} → ${to})` : `Planned for ${to}` });
        break;
      }
      case "unplan":
        if (d.post) throw new UserError("It's already with Instagram. It can't be unscheduled here.");
        if (!d.plan) break;
        // keep: "Unschedule" leaves it placed in the same slot (not scheduled); otherwise back to Drafts.
        d.placed = b.keep ? { day: d.plan.day, slot: d.plan.slot } : null;
        d.plan = null;
        if (d.status === "approved") d.status = "draft";
        d.history.push({ at: now, what: b.keep ? "Unscheduled (still placed in its slot)" : "Back to drafts (unplanned)" });
        break;
      case "place":
        // Reels planner (29 Nov 2026, tap to place): put in a slot WITHOUT scheduling. Not approved, never seen by the poster.
        if (d.kind !== "reel") throw new UserError("Only reels go in the planner.");
        if (d.status === "rejected") throw new UserError("Restore it first.");
        if (d.post) throw new UserError("It's already with Instagram. It can't be moved here.");
        if (d.plan) throw new UserError("It's scheduled. Unschedule it first.");
        d.placed = { day: b.day!, slot: b.slot as 0 | 1 };
        d.history.push({ at: now, what: `Placed on ${b.day} slot ${(b.slot as number) + 1} (not scheduled)` });
        break;
      case "unplace":
        if (d.post) throw new UserError("It's already with Instagram.");
        if (!d.placed && !d.plan) break;
        d.placed = null; d.plan = null;
        if (d.status === "approved") d.status = "draft";
        d.history.push({ at: now, what: "Back to drafts" });
        break;
      case "look":
        if (!isLook(b.look)) throw new UserError("Unknown look");
        d.look = b.look;
        break;
      case "keep":
        if (d.trashedAt) throw new UserError("Restore it first.");
        if (d.status === "rejected") { d.status = "draft"; }
        d.keptAt = now; d.history.push({ at: now, what: "Kept" });
        break;
      case "unkeep":
        // Back to To review. Only for a reel that isn't scheduled or posted.
        if (d.plan || d.post || d.status === "posted") throw new UserError("Unschedule it first.");
        d.keptAt = null; d.placed = null;
        if (d.status === "approved") d.status = "draft";
        d.history.push({ at: now, what: "Back to review" });
        break;
      case "unschedule":
        // v2: off the schedule, stays Kept (approved). The poster only ever sees `plan`, which this clears.
        if (d.post) throw new UserError("It's already with Instagram. Remove it from Instagram's scheduled content instead.");
        if (!d.plan && !d.placed) break;
        d.history.push({ at: now, what: `Unscheduled (was ${d.plan ? `${d.plan.day} ${d.plan.time ?? `slot ${d.plan.slot + 1}`}` : "placed"}); kept` });
        d.plan = null; d.placed = null; d.keptAt ??= now;
        break;
      case "trash": {
        // v2: Delete = to the Trash, never gone. A reel on Instagram's schedule must be removed there first.
        if (d.post && (d.post.state === "queued" || d.post.state === "running")) throw new UserError("It's being handed to Instagram right now. Try again in a minute.");
        if (d.post?.igScheduledAt && d.post.igAt > now) throw new UserError("It's on Instagram's schedule. Delete it in Instagram (Scheduled content) first.");
        if (d.trashedAt) break;
        const was = d.plan ? ` (was scheduled ${d.plan.day} ${d.plan.time ?? `slot ${d.plan.slot + 1}`})` : "";
        d.plan = null; d.placed = null; d.trashedAt = now;
        d.history.push({ at: now, what: `Moved to Trash${was}` });
        break;
      }
      case "restore":
        if (d.trashedAt) { d.trashedAt = null; d.history.push({ at: now, what: "Restored from Trash" }); }
        else if (d.status === "rejected") { d.status = "draft"; d.keptAt = null; d.changeNote = ""; d.history.push({ at: now, what: "Restored (back to review)" }); }
        break;
      case "markPosted":
        // v2: he posted it himself on Instagram.
        if (d.post && d.post.state !== "failed" && d.post.state !== "done") throw new UserError("It's on its way to Instagram already.");
        if (d.trashedAt) throw new UserError("Restore it first.");
        d.plan = null; d.placed = null;
        d.status = "posted"; d.postedAt = now; d.history.push({ at: now, what: "Marked posted (posted by hand)" });
        break;
      case "post-cancel":
        if (d.post?.state !== "queued") throw new UserError("It's already being posted.");
        d.post = null; d.history.push({ at: now, what: "Post cancelled" });
        break;
      default:
        throw new UserError("Unknown action");
    }
  });
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const { id } = await params;
  const d = await getNews(id);
  if (d && d.status !== "rejected" && !d.trashedAt) throw new UserError("Only drafts in the Trash or rejected can be deleted.");
  await deleteNews(id);
  return { ok: true };
});
