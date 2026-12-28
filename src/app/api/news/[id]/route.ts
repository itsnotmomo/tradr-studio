import { body, route } from "@/lib/server/api";
import { IG_MAX_LEAD_MS, IG_MIN_LEAD_MS, X_COPY_ON, markedAfterFailure } from "@/lib/news";
import { deleteNews, getNews, getNewsDesk, mutateNews, plannedPageMembers, plannedReelIds, UserError } from "@/lib/server/store";
import { isLook, ON_INSTAGRAM_MSG, PLAN_MAX_LEAD_MS, PLAN_MIN_LEAD_MS, romeAt, slotAt, slotTimes } from "@/lib/reels";
import { LEGACY_PAGE, SHARED_PAGE, cleanHandle, pagesOf, pageTimes } from "@/lib/pages";
import { isValidHm, isValidYmd } from "@/lib/time";

type Ctx = { params: Promise<{ id: string }> };
type Action = "approve" | "reject" | "changes" | "posted" | "unpost" | "reopen" | "post" | "post-cancel" | "edit" | "swapSlide" | "plan" | "unplan" | "place" | "unplace" | "look"
  // Tradr Media v2 (1 Dec 2026, #377): the reels gallery.
  | "keep" | "unkeep" | "unschedule" | "trash" | "restore" | "markPosted"
  // Three pages (#380): `page` names the page for plan / unschedule / markPosted / unmarkPosted (none = @tradr__app, as before).
  | "unmarkPosted"
  // #432 (6 Dec 2026): pick another of a clip reel's cover options.
  | "cover";

// Review actions. Changes are made by the next "make news posts" run, which reads changeNote.
export const POST = route<Ctx>(async (req, { params }) => {
  const { id } = await params;
  const b = await body<{ action: Action; note?: string; igAt?: number; field?: "caption" | "x"; value?: string; index?: number; url?: string; w?: number; h?: number; day?: string; slot?: number; time?: string; look?: string; keep?: boolean; page?: string; shared?: boolean; option?: string }>(req);
  const note = String(b.note || "").trim().slice(0, 2000);
  // Reels planner: where the slot is, and whether another planned reel already has it (read before the write).
  let planAt = 0;
  if (b.action === "place" && (!isValidYmd(b.day) || (b.slot !== 0 && b.slot !== 1))) throw new UserError("Unknown slot");
  let planSlot: 0 | 1 = 0;
  // Three pages (#380): which page this is about. Unknown = refused; none = @tradr__app.
  const deskNow = await getNewsDesk();
  const pageId = b.page ?? LEGACY_PAGE;
  const pageCfg = pagesOf(deskNow).find((x) => x.id === pageId);
  if (!pageCfg) throw new UserError("Unknown page.");
  const onPage = pageId !== LEGACY_PAGE;
  if (b.action === "plan" && onPage) {
    if (!isValidYmd(b.day) || !isValidHm(b.time)) throw new UserError("Pick a day and a time.");
    const slots = pageTimes(deskNow, pageCfg);
    planAt = romeAt(b.day, b.time);
    planSlot = b.time === slots[0] ? 0 : b.time === slots[1] ? 1 : b.time < slots[1] ? 0 : 1;
    if (planAt - Date.now() < PLAN_MIN_LEAD_MS) throw new UserError("That slot is too soon (Instagram needs about 35 minutes). Pick a later one.");
    if (planAt - Date.now() > PLAN_MAX_LEAD_MS) throw new UserError("That is too far ahead: Instagram schedules at most 75 days ahead. Pick an earlier day.");
    const clash = (await plannedPageMembers(planAt, planAt)).find((m) => m.endsWith(`@${pageId}`) && !m.startsWith(`${id}@`));
    if (clash) throw new UserError(`That time already has a reel on ${pageCfg.name}. Pick another time.`);
  } else if (b.action === "plan") {
    const slots = slotTimes(deskNow.reelSlots);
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
    if (planAt - Date.now() > PLAN_MAX_LEAD_MS) throw new UserError("That is too far ahead: Instagram schedules at most 75 days ahead. Pick an earlier day.");
    // #432 (5 Dec 2026): both pages picked for a carousel = one shared post (tradr__app + range.fx as collaborator):
    // range.fx must be free at that time too.
    if (b.shared) {
      const clash = (await plannedPageMembers(planAt, planAt)).find((m) => m.endsWith(`@${SHARED_PAGE}`) && !m.startsWith(`${id}@`));
      if (clash) throw new UserError("That time already has a post on range.fx. Pick another time.");
    }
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
        for (const pl of Object.values(d.pages ?? {})) if (!pl.post || pl.post.state === "failed") pl.plan = null;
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
        // X copy is off (Mohamed, 4 Dec 2026): recorded on the draft too, so it reads "Instagram only".
        if (!X_COPY_ON && !d.xOff) d.xOff = true;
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
        if (onPage) {
          // Another page: its own placement. The same reel can be on several pages, each at its own time.
          if (d.status === "rejected" || d.trashedAt) throw new UserError("Restore it first.");
          if (pageId === SHARED_PAGE && d.collab?.shared) throw new UserError("It's already a shared post with tradr__app (it goes out on range.fx too). Change its time there.");
          const pl = ((d.pages ??= {})[pageId] ??= {});
          if (pl.post && pl.post.state !== "failed") throw new UserError(`${pageCfg.name}: ${ON_INSTAGRAM_MSG}`);
          if (pl.postedAt) throw new UserError(`It's already posted on ${pageCfg.name}.`);
          const from = pl.plan ? `${pl.plan.day} ${pl.plan.time}` : null;
          pl.plan = { day: b.day!, slot: planSlot, at: planAt, time: b.time };
          pl.post = null;
          if (d.status !== "approved" && d.status !== "posted") { d.status = "approved"; d.approvedAt = now; }
          d.keptAt ??= now;
          d.history.push({ at: now, what: from ? `${pageCfg.name}: moved (${from} → ${b.day} ${b.time} Rome)` : `${pageCfg.name}: scheduled for ${b.day} ${b.time} Rome` });
          break;
        }
        // Dropped into a planner slot: approved, kept on the draft until the poster releases it 2 h before the slot.
        // Tradr Media v3 (#432): carousels (posts) are scheduled the same way as reels.
        if (d.status === "rejected" || d.trashedAt) throw new UserError("Restore it first.");
        if (d.post) throw new UserError(ON_INSTAGRAM_MSG);
        if (b.shared) {
          // One shared post on tradr__app and range.fx (#432, 5 Dec 2026): scheduled once, on tradr__app, with range.fx
          // invited as collaborator. A separate range.fx placement of the same carousel would post it twice: cleared.
          if (d.kind === "reel") throw new UserError("Reels are never shared: each page gets its own reel.");
          const rf = pagesOf(deskNow).find((x) => x.id === SHARED_PAGE);
          if (!rf?.handle) throw new UserError("range.fx has no Instagram handle in Settings → Pages.");
          const own = d.pages?.[SHARED_PAGE];
          if (own?.postedAt) throw new UserError("It's already posted on range.fx.");
          if (own?.post && own.post.state !== "failed") throw new UserError("It's already with Instagram on range.fx. It can't be shared now.");
          if (own?.plan) { own.plan = null; own.post = null; }
          d.collab = { handle: cleanHandle(rf.handle), day: b.day!, shared: true };
        } else if (d.collab?.shared) d.collab = null;
        const from = d.plan ? `${d.plan.day} ${d.plan.time ?? `slot ${d.plan.slot + 1}`}` : null;
        const to = b.time ? `${b.day} ${b.time} Rome` : `${b.day} slot ${planSlot + 1}`;
        d.plan = b.time ? { day: b.day!, slot: planSlot, at: planAt, time: b.time } : { day: b.day!, slot: planSlot, at: planAt };
        d.placed = null;
        if (!X_COPY_ON && !d.xOff) d.xOff = true; // Instagram only (X copy off, 4 Dec 2026)
        if (d.status !== "approved") { d.status = "approved"; d.approvedAt = now; }
        d.history.push({ at: now, what: (from ? `Moved in the planner (${from} → ${to})` : `Planned for ${to}`) + (d.collab?.shared ? " · shared with range.fx" : "") });
        break;
      }
      case "unplan":
        if (d.post) throw new UserError(ON_INSTAGRAM_MSG);
        if (!d.plan) break;
        // keep: "Unschedule" leaves it placed in the same slot (not scheduled); otherwise back to Drafts.
        d.placed = b.keep ? { day: d.plan.day, slot: d.plan.slot } : null;
        d.plan = null;
        if (d.collab?.shared) d.collab = null;
        if (d.status === "approved") d.status = "draft";
        d.history.push({ at: now, what: b.keep ? "Unscheduled (still placed in its slot)" : "Back to drafts (unplanned)" });
        break;
      case "place":
        // Reels planner (29 Nov 2026, tap to place): put in a slot WITHOUT scheduling. Not approved, never seen by the poster.
        if (d.kind !== "reel") throw new UserError("Only reels go in the planner.");
        if (d.status === "rejected") throw new UserError("Restore it first.");
        if (d.post) throw new UserError(ON_INSTAGRAM_MSG);
        if (d.plan) throw new UserError("It's scheduled. Unschedule it first.");
        d.placed = { day: b.day!, slot: b.slot as 0 | 1 };
        d.history.push({ at: now, what: `Placed on ${b.day} slot ${(b.slot as number) + 1} (not scheduled)` });
        break;
      case "unplace":
        if (d.post) throw new UserError(ON_INSTAGRAM_MSG);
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
        if (d.plan || d.post || d.status === "posted" || Object.values(d.pages ?? {}).some((p) => p.plan || p.post || p.postedAt)) throw new UserError("Unschedule it first.");
        d.keptAt = null; d.placed = null;
        if (d.status === "approved") d.status = "draft";
        d.history.push({ at: now, what: "Back to review" });
        break;
      case "unschedule":
        if (onPage) {
          const pl = d.pages?.[pageId];
          if (pl?.post && pl.post.state !== "failed") throw new UserError(`${pageCfg.name}: ${ON_INSTAGRAM_MSG}`);
          if (!pl?.plan) break;
          d.history.push({ at: now, what: `${pageCfg.name}: unscheduled (was ${pl.plan.day} ${pl.plan.time})` });
          pl.plan = null; pl.post = null; d.keptAt ??= now;
          break;
        }
        // v2: off the schedule, stays Kept (approved). The poster only ever sees `plan`, which this clears.
        if (d.post) throw new UserError(ON_INSTAGRAM_MSG);
        if (!d.plan && !d.placed) break;
        d.history.push({ at: now, what: `Unscheduled (was ${d.plan ? `${d.plan.day} ${d.plan.time ?? `slot ${d.plan.slot + 1}`}` : "placed"}); kept` });
        d.plan = null; d.placed = null; d.keptAt ??= now;
        if (d.collab?.shared) d.collab = null;
        break;
      case "trash": {
        // v2: Delete = to the Trash, never gone. A reel on Instagram's schedule must be removed there first.
        if (d.post && (d.post.state === "queued" || d.post.state === "running")) throw new UserError("It's being handed to Instagram right now. Try again in a minute.");
        if (d.post?.igScheduledAt && d.post.igAt > now) throw new UserError("It's on Instagram's schedule. Delete it in Instagram (Scheduled content) first.");
        for (const [pid, pl] of Object.entries(d.pages ?? {})) {
          if (pl.post && (pl.post.state === "queued" || pl.post.state === "running")) throw new UserError(`It's being handed to Instagram on ${pagesOf(deskNow).find((x) => x.id === pid)?.name ?? pid} right now. Try again in a minute.`);
          if (pl.post?.igScheduledAt && pl.post.igAt > now) throw new UserError(`It's on Instagram's schedule on ${pagesOf(deskNow).find((x) => x.id === pid)?.name ?? pid}. Delete it in Instagram (Scheduled content) first.`);
        }
        if (d.trashedAt) break;
        const was = d.plan ? ` (was scheduled ${d.plan.day} ${d.plan.time ?? `slot ${d.plan.slot + 1}`})` : "";
        d.plan = null; d.placed = null; d.trashedAt = now;
        if (d.collab?.shared) d.collab = null;
        for (const pl of Object.values(d.pages ?? {})) pl.plan = null;
        d.history.push({ at: now, what: `Moved to Trash${was}` });
        break;
      }
      case "restore":
        if (d.trashedAt) { d.trashedAt = null; d.history.push({ at: now, what: "Restored from Trash" }); }
        else if (d.status === "rejected") { d.status = "draft"; d.keptAt = null; d.changeNote = ""; d.history.push({ at: now, what: "Restored (back to review)" }); }
        break;
      case "markPosted":
        if (onPage) {
          const pl = (d.pages ??= {})[pageId] ??= {};
          if (pl.post && pl.post.state !== "failed" && pl.post.state !== "done") throw new UserError("It's on its way to Instagram already.");
          if (d.trashedAt) throw new UserError("Restore it first.");
          pl.plan = null; pl.postedAt = now; d.keptAt ??= now;
          d.history.push({ at: now, what: `${pageCfg.name}: marked posted (posted by hand)` });
          break;
        }
        // v2: he posted it himself on Instagram.
        if (d.post && d.post.state !== "failed" && d.post.state !== "done") throw new UserError("It's on its way to Instagram already.");
        if (d.trashedAt) throw new UserError("Restore it first.");
        d.plan = null; d.placed = null;
        d.status = "posted"; d.postedAt = now; d.history.push({ at: now, what: "Marked posted (posted by hand)" });
        break;
      case "unmarkPosted": {
        const pl = d.pages?.[pageId];
        if (onPage && pl?.postedAt) { pl.postedAt = null; d.history.push({ at: now, what: `${pageCfg.name}: posted mark removed` }); }
        else if (!onPage && d.status === "posted" && (!d.post || markedAfterFailure(d))) { d.status = "approved"; d.postedAt = null; d.history.push({ at: now, what: "Posted mark removed" }); }
        break;
      }
      case "cover": {
        const opt = d.cover?.options.find((o) => o.id === b.option);
        if (!d.cover || !opt) throw new UserError("Unknown cover.");
        const handed = [d.post, ...Object.values(d.pages ?? {}).map((x) => x.post)].some((p) => p && (p.state === "queued" || p.state === "running" || p.igScheduledAt));
        if (handed) throw new UserError("It's already with Instagram: change the cover in Instagram.");
        if (d.cover.chosen === opt.id) break;
        d.cover = { ...d.cover, chosen: opt.id, url: opt.url, w: opt.w, h: opt.h };
        d.history.push({ at: now, what: `Cover changed by hand (${opt.photo.credit})` });
        break;
      }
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
