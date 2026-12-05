// The News desk CLI used by the "make news posts" run (see docs/NEWS.md).
// npx tsx --env-file=.env.local --conditions=react-server scripts/news/desk.ts <command>
//
//   inbox                          what to do: queued suggestions, change requests, style guide, recent stories
//   publish <spec.json>            render + upload + create the draft (or redo it when spec.draftId is set)
//   reel <reel.json>               a Reel draft: one finished 9:16 1080x1920 mp4 with sound, no end slide (see reel())
//   xoff <draftId>                 Instagram only: turn the draft's X part off (it never goes to X)
//   skip <suggestionId> <reason>   close a suggestion that can't become a post, with the reason shown in Studio
//   refs <dir>                     download the style references to <dir> (to read them when updating the guide)
//   guide <guide.md>               save the style guide (marks every current reference as covered)
//   ends <ends.json>               render + upload the last-slide wording options [{line, sub}]
//   summary "<text>"               store the run summary shown at the top of News
//   known [days]                   every story drafted, pitched or suggested in the last <days> (default 30), to skip repeats
//   pitches <pitches.json>         add one-line pitches [{text, url?, why?}] to the Pitches list ("Make this one")
//   feedback                       review events (approve / reject / notes / posts / pitches made) since the taste file was last updated
//   taste <taste.md>               save the taste file copy to Tradr Media and mark the feedback as learned
//   notify "<title>" "<msg>" [path] push through ntfy (tap opens Tradr Media at <path>, default /news)
//   weekly "<text>"                send the weekly "what I learned" push and stamp it (weekly-due tells if it's due)
//   carousel <carousel.json>       #432.5: a carousel from finished slides (tradr__app dark carousels): no render, no news end slide;
//                                  "original": true (#432, 5 Dec) = one of our own for tradr__app: no ref, sources required;
//                                  tradr__app: exact remakes only, our ending slide added by itself (#432.7, Mohamed 4 Dec)
//   darkrefs [n]                   #432.7: posts to remake exactly for tradr__app (his account order, most liked first),
//                                  the skipped ones and why, carousels that need full slides
//   darkskip <shortcode> "<why>"   #432.7: never remake this post (he made it himself / facts no longer true); kept in .news/dark-skip.json
//   repeatcheck <inspoId|shortcode|link|slide files…>  #432 (5 Dec): is this post already on tradr__app (Posted, Drafts or Trash)?
//                                  compares the words and pictures of every slide; lists every posted post's idea to judge by eye
//   reqdone <requestId> <draftId>  #432.5: an Inspiration request was made into that draft
// Specs may carry (#432.5) "home": page id (tradr_social = tradr markets, tradr_app), "source": {name, handle?, url}
// (clip reels), "ref": {handle, url, image?, how: "exact", inspoId?, requestId?, likes, images[], ownEnd?} (remakes; "inspired"
// is refused; ownEnd = their last slide is their own ad, replaced by our ending slide).
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { put } from "@vercel/blob";
import {
  createNews, createSuggestion, deleteNews, getNews, getNewsDesk, listNews, listSuggestions, mutateNews, mutateNewsDesk, mutateSuggestion, uid,
} from "@/lib/server/store";
import { sendPush } from "./push";
import type { EndOption, NewsDraft, NewsSlide } from "@/lib/news";
import { listInspo, listPosts, listRequests, mutateRequest } from "@/lib/server/store";
import { INSPO_ACCOUNT_ORDER, isHubPageId } from "@/lib/hub";
import { tradrAppCaptionProblems } from "@/lib/caption";
import { renderEnds, renderSpec, type Spec } from "./render";
import { inspoImages, ocr, repeatCheck } from "./repeat";
import { DONT_MAKE, TECHNICAL_RULE, technicalKind } from "./technical";
import { dailySlots, nextFree, slotWord } from "@/lib/daily";
import { effPage, liveAtOn, placeState } from "@/lib/pages";

/** #432 (Mohamed, 5 Dec 2026): a run's "best time" is the next free slot of the daily plan for that page and type
 *  (tradr markets: posts 14:00 / 22:00, clip reel 17:00; tradr__app and range.fx: carousel 14:00, reel 19:00). Free =
 *  nothing scheduled there and no other fresh draft (last 24 h) already suggested for it, so one run's drafts spread
 *  over the next slots. Pages outside the plan keep the run's own suggestion. Nothing is ever scheduled by this. */
async function planBest(home: string | null | undefined, reel: boolean, selfId: string | null) {
  const page = home || (reel ? "tradr_app" : "tradr_social");
  const kind = reel ? "reels" as const : "posts" as const;
  if (!dailySlots(page, kind).length) return null;
  const now = Date.now();
  const taken = new Set<number>();
  for (const d of await listNews()) {
    if (d.id === selfId || d.trashedAt || d.status === "rejected" || (d.kind === "reel") !== reel) continue;
    const eff = effPage(d, page);
    if (placeState(d, eff, now) === "scheduled") { const at = liveAtOn(d, eff); if (at) taken.add(at); continue; }
    const dHome = d.home || (d.kind === "reel" ? "tradr_app" : "tradr_social");
    if (dHome === page && d.status === "draft" && d.bestTime && now - d.createdAt < 864e5) taken.add(d.bestTime.at);
  }
  const slot = nextFree(page, kind, now, taken)[0];
  return slot ? { at: slot.at, why: `Next free ${slot.time} ${slotWord(page, kind)} slot (daily plan)` } : null;
}

const [cmd, ...args] = process.argv.slice(2);

async function upload(file: string, key: string, type: string) {
  const r = await put(key, await readFile(file), { access: "public", contentType: type, addRandomSuffix: true });
  return r.url;
}

type Extras = { home?: string; source?: NewsDraft["source"]; ref?: NewsDraft["ref"]; noEnd?: boolean; original?: boolean };
/** #432.5: the page, clip source and reference a draft carries (checked, so a typo never files it on the wrong page). */
function extras(raw: Extras) {
  const out: Extras = {};
  if (raw.home != null) { if (!isHubPageId(raw.home)) throw new Error(`home "${raw.home}" isn't a page id`); out.home = raw.home; }
  if (raw.source) {
    if (!raw.source.url || !raw.source.name) throw new Error("source needs name and url");
    if (/instagram\.com/i.test(raw.source.url)) throw new Error("source must not be Instagram (#382)");
    out.source = { name: String(raw.source.name).slice(0, 120), handle: raw.source.handle ? String(raw.source.handle).slice(0, 60) : undefined, url: raw.source.url };
  }
  if (raw.ref) {
    if (!raw.ref.handle) throw new Error("ref needs a handle");
    if (raw.ref.how !== "exact") throw new Error('ref.how must be "exact": only exact remakes are made (Mohamed, 4 Dec), never "inspired"');
    out.ref = { handle: String(raw.ref.handle).replace(/^@/, ""), url: raw.ref.url ?? null, image: raw.ref.image ?? null, how: "exact", inspoId: raw.ref.inspoId ?? null, requestId: raw.ref.requestId ?? null,
      likes: typeof raw.ref.likes === "number" ? raw.ref.likes : null,
      images: Array.isArray(raw.ref.images) ? raw.ref.images.filter((u) => typeof u === "string" && /^https:\/\//.test(u)).slice(0, 20) : null,
      ...(raw.ref.ownEnd ? { ownEnd: true } : {}), ...(raw.ref.ideaCheck ? { ideaCheck: String(raw.ref.ideaCheck).slice(0, 400) } : {}) };
  }
  if (raw.noEnd) out.noEnd = true;
  if (raw.original) { if (raw.ref) throw new Error("an original has no ref (it isn't a remake)"); out.original = true; }
  return out;
}

function check(spec: Spec) {
  const errs: string[] = [];
  if (!spec.slides?.length || spec.slides.length < 2 || spec.slides.length > 9) errs.push("2–9 story slides (the Tradr slide is added after)");
  if (spec.slides?.[0]?.type !== "hook") errs.push("slide 1 must be the hook");
  if (!spec.caption?.trim()) errs.push("caption");
  if (!spec.x?.trim()) errs.push("X text");
  if (spec.x && spec.x.length > 280) errs.push(`X text is ${spec.x.length} characters (max 280)`);
  if (/https?:\/\//.test(spec.x || "")) errs.push("X text must have no links");
  if (!spec.sources?.length) errs.push("at least one source link");
  if (!spec.photos?.length) errs.push("photo sources");
  if (errs.length) throw new Error("Spec incomplete: " + errs.join("; "));
}

async function publish(specPath: string) {
  const raw = JSON.parse(await readFile(specPath, "utf8")) as Spec;
  check(raw);
  const { spec, slides } = await renderSpec(specPath);
  const existing = spec.draftId ? await getNews(spec.draftId) : null;
  const id = existing?.id ?? uid();
  const version = (existing?.version ?? 0) + 1;
  const out: NewsSlide[] = [];
  for (const [i, s] of slides.entries()) {
    const key = `news/${id}/v${version}-${i + 1}`;
    if (s.kind === "video") {
      out.push({
        kind: "video", w: 1080, h: 1350, duration: s.duration ?? null,
        url: await upload(s.file, key + ".mp4", "video/mp4"),
        poster: s.poster ? await upload(s.poster, key + ".poster.jpg", "image/jpeg") : null,
      });
    } else out.push({ kind: "image", w: 1080, h: 1350, url: await upload(s.file, key + ".jpg", "image/jpeg") });
  }
  // Optional extras (news-scout, 20 Nov 2026): bestTime {at: ISO or ms, why} = the suggested Instagram slot; scout = made by the scheduled run.
  const extra = raw as Spec & { bestTime?: { at: string | number; why?: string }; scout?: boolean };
  const bestAt = extra.bestTime ? new Date(extra.bestTime.at).getTime() : NaN;
  if (extra.bestTime && !Number.isFinite(bestAt)) throw new Error("bestTime.at isn't a date");
  const fields = {
    title: spec.title, tag: spec.tag, slides: out, caption: spec.caption.trim(), x: spec.x.trim(),
    sources: spec.sources, photos: spec.photos, confirmed: spec.confirmed || [], reported: spec.reported || [],
    bestTime: extra.bestTime ? { at: bestAt, why: String(extra.bestTime.why || "").slice(0, 200) } : null,
    ...(extra.scout ? { scout: true } : {}),
    ...extras(raw as Extras),
  };
  fields.bestTime = (await planBest(fields.home, false, existing?.id ?? null)) ?? fields.bestTime;
  let draftId: string;
  if (existing) {
    const d = await mutateNews(existing.id, (d) => {
      Object.assign(d, fields);
      d.status = "draft";
      d.history.push({ at: Date.now(), what: `Redone (v${version})${d.changeNote ? ` for: ${d.changeNote}` : ""}` });
      d.changeNote = "";
      d.version = version;
      (d as unknown as { spec: Spec }).spec = { ...spec, draftId: d.id };
    });
    draftId = d.id;
  } else {
    const d = await createNews({
      ...fields, status: "draft", changeNote: "", history: [{ at: Date.now(), what: "Drafted" }], version,
      suggestionId: spec.suggestionId ?? null, approvedAt: null, postedAt: null,
    });
    await mutateNews(d.id, (x) => void ((x as unknown as { spec: Spec }).spec = { ...spec, draftId: d.id }));
    draftId = d.id;
  }
  if (spec.suggestionId) {
    await mutateSuggestion(spec.suggestionId, (s) => {
      s.status = "done"; s.draftId = draftId; s.note = "";
    }).catch(() => console.warn("suggestion not found:", spec.suggestionId));
  }
  // Remember the id next to the spec so a later redo updates the same draft.
  await writeFile(specPath, JSON.stringify({ ...raw, draftId }, null, 2));
  console.log(JSON.stringify({ draftId, version, slides: out.length }));
}

/** A Reel draft (24 Nov 2026) from a finished video, uploaded as it is (no render, no end slide).
 *  reel.json: {title, video, poster, caption, x, sources, photos, confirmed?, reported?, bestTime?, draftId?}; video and
 *  poster are paths next to the json. With draftId set, the same draft is redone. */
async function reel(jsonPath: string) {
  const dir = path.dirname(path.resolve(jsonPath));
  const raw = JSON.parse(await readFile(jsonPath, "utf8")) as Spec & { video: string; poster: string; draftId?: string; bestTime?: { at: string | number; why?: string } };
  const errs: string[] = [];
  if (!raw.title?.trim()) errs.push("title");
  if (!raw.video) errs.push("video");
  if (!raw.poster) errs.push("poster");
  if (!raw.caption?.trim()) errs.push("caption");
  if (!raw.x?.trim()) errs.push("X text");
  if (raw.x && raw.x.length > 280) errs.push(`X text is ${raw.x.length} characters (max 280)`);
  if (/https?:\/\//.test(raw.x || "")) errs.push("X text must have no links");
  if (!raw.sources?.length) errs.push("at least one source link");
  if (!raw.photos?.length) errs.push("photo/video sources");
  if (errs.length) throw new Error("Reel spec incomplete: " + errs.join("; "));
  const video = path.resolve(dir, raw.video), poster = path.resolve(dir, raw.poster);
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", video], { encoding: "utf8" }));
  const v = probe.streams.find((x: { codec_type: string }) => x.codec_type === "video");
  if (!v || v.width !== 1080 || v.height !== 1920) throw new Error(`The Reel must be 1080x1920 (it is ${v?.width}x${v?.height}).`);
  if (!probe.streams.some((x: { codec_type: string }) => x.codec_type === "audio")) throw new Error("The Reel has no sound track.");
  const duration = Math.round(Number(probe.format.duration) * 100) / 100;
  const bestAt = raw.bestTime ? new Date(raw.bestTime.at).getTime() : NaN;
  if (raw.bestTime && !Number.isFinite(bestAt)) throw new Error("bestTime.at isn't a date");
  const existing = raw.draftId ? await getNews(raw.draftId) : null;
  const id = existing?.id ?? uid();
  const version = (existing?.version ?? 0) + 1;
  const key = `news/${id}/v${version}-1`;
  const slides: NewsSlide[] = [{
    kind: "video", w: 1080, h: 1920, duration,
    url: await upload(video, key + ".mp4", "video/mp4"), poster: await upload(poster, key + ".poster.jpg", "image/jpeg"),
  }];
  const fields = {
    kind: "reel" as const, title: raw.title.trim(), tag: raw.tag || "", slides, caption: raw.caption.trim(), x: raw.x.trim(),
    sources: raw.sources, photos: raw.photos, confirmed: raw.confirmed || [], reported: raw.reported || [],
    bestTime: raw.bestTime ? { at: bestAt, why: String(raw.bestTime.why || "").slice(0, 200) } : null,
    ...((raw as { scout?: boolean }).scout ? { scout: true } : {}),
    ...extras(raw as Extras),
  };
  fields.bestTime = (await planBest(fields.home, true, existing?.id ?? null)) ?? fields.bestTime;
  let draftId: string;
  if (existing) {
    const d = await mutateNews(existing.id, (d) => {
      Object.assign(d, fields);
      d.status = "draft"; d.changeNote = ""; d.version = version;
      d.history.push({ at: Date.now(), what: `Redone (v${version}, Reel)` });
    });
    draftId = d.id;
  } else {
    const d = await createNews({
      ...fields, status: "draft", changeNote: "", history: [{ at: Date.now(), what: "Drafted (Reel)" }], version,
      suggestionId: null, approvedAt: null, postedAt: null,
    });
    draftId = d.id;
  }
  await writeFile(jsonPath, JSON.stringify({ ...raw, draftId }, null, 2));
  console.log(JSON.stringify({ draftId, version, kind: "reel", duration }));
}

/** #432.5: a carousel from finished slides (no render, no news end slide), e.g. a tradr__app dark carousel.
 *  carousel.json: {title, slides: ["slide-1.jpg", …] (1080x1350, next to the json), caption, x, home, ref?, sources?,
 *  bestTime?, scout?, draftId?}. With ref.requestId, that Inspiration request is marked done with this draft. */
/** #432.7: posts never to remake (shortcode → why), on this Mac only (.news is not in git). */
const SKIP_FILE = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "..", ".news", "dark-skip.json");
async function readSkip(): Promise<Record<string, string>> {
  try { return JSON.parse(await readFile(SKIP_FILE, "utf8")); } catch { return {}; }
}
const shortcodeOf = (url?: string | null) => url?.match(/instagram\.com\/(?:p|reel)\/([^/?#]+)/)?.[1] ?? null;

/** #432.7 (Mohamed, 4 Dec): a tradr__app carousel is an exact remake of a proven post, never "inspired": the original's
 *  link, likes and every slide must be on the ref, one slide of ours per slide of theirs, the caption follows his pattern, and our
 *  usual ending slide (the chosen news end slide) is added after. */
async function exactCheck(raw: { slides: string[]; caption: string; ref?: NewsDraft["ref"] }, dir: string) {
  const r = raw.ref;
  const errs: string[] = [];
  if (!r) throw new Error("tradr__app carousels are exact remakes only: ref {handle, url, likes, images, how: \"exact\", inspoId} is required");
  if (r.how !== "exact") errs.push('ref.how must be "exact" ("inspired" and new concepts are never made for tradr__app)');
  if (!r.url || !shortcodeOf(r.url)) errs.push("ref.url (the original post's link)");
  if (typeof r.likes !== "number") errs.push("ref.likes");
  if (!r.inspoId) errs.push("ref.inspoId");
  if (!Array.isArray(r.images) || !r.images.length) errs.push("ref.images (every slide of the original)");
  else {
    // #432.7: when their last slide is their own app ad (ref.ownEnd), our ending slide takes its place.
    const want = r.images.length - (r.ownEnd ? 1 : 0);
    if (raw.slides.length !== want) errs.push(`${raw.slides.length} slides for ${want} original slides${r.ownEnd ? " (their last one, their ad, is replaced by our ending slide)" : ""}: one for one (our ending slide is added by itself)`);
  }
  // #432.7: his caption pattern (his line + the Tradr line with "Link in bio." + 5 hashtags), no "Idea: @handle".
  errs.push(...tradrAppCaptionProblems(raw.caption));
  if (r.inspoId) {
    const i = (await listInspo()).find((x) => x.id === r.inspoId);
    if (!i) errs.push("ref.inspoId not found in Inspiration");
    else {
      if (i.status === "skip") errs.push("he marked this post No");
      if (i.format === "Carousel" && i.images.length < 2) errs.push("needs full slides: only the first slide of this carousel is saved");
      const skip = (await readSkip())[i.shortcode ?? ""];
      if (skip) errs.push(`on the skip list: ${skip}`);
    }
    // A draft in the Trash or rejected doesn't count (#432.7: the old "inspired" Futures vs CFDs was trashed).
    const others = (await listNews()).filter((d) => !d.trashedAt && d.status !== "rejected" && d.ref && (d.ref.inspoId === r.inspoId || shortcodeOf(d.ref.url) === shortcodeOf(r.url)) && d.id !== (raw as { draftId?: string }).draftId);
    if (others.length) errs.push(`already drafted on tradr__app (${others.map((d) => d.id.slice(0, 8)).join(", ")})`);
  }
  // #432 (Mohamed, 5 Dec): never a post he already made, in any form. The words and pictures of every slide of the original
  // AND of ours are compared with every slide on tradr__app (Posted, Drafts, Trash); the idea is judged by eye (ref.ideaCheck).
  if (!r.ideaCheck || String(r.ideaCheck).trim().length < 20) errs.push("ref.ideaCheck: run `desk.ts repeatcheck`, then write the closest posted idea and why this post is different");
  const own = (raw as { draftId?: string }).draftId;
  for (const [what, srcs] of [["the original", r.images ?? []], ["our slides", raw.slides.map((f) => path.resolve(dir, f))]] as const) {
    if (!srcs.length) continue;
    const rc = await repeatCheck([...srcs], { skipId: own });
    if (rc.verdict === "repeat") errs.push(`repeat: ${what} matches ${rc.hits.filter((h) => h.score >= 0.5 || ((h.imageDist ?? 99) <= 2 && h.score >= 0.2)).map((h) => `${h.kind} "${h.title.slice(0, 50)}" ${h.link ?? h.id} (${Math.round(h.score * 100)}%${h.imageDist != null ? `, picture ${h.imageDist}` : ""})`).join("; ")}`);
  }
  if (errs.length) throw new Error("Not an exact remake: " + errs.join("; "));
  return endSlide(dir);
}

/** #432 (Mohamed, 5 Dec 2026): a tradr__app carousel of our own (not a remake). Every fact on it is listed in sources
 *  (checkable links), his caption pattern, never "signal"; our usual ending slide is added after. */
async function originalCheck(raw: { caption: string; slides: string[]; ref?: unknown; sources?: NewsDraft["sources"]; ideaCheck?: string; draftId?: string }, dir: string) {
  const errs: string[] = [];
  if (raw.ref) errs.push("an original has no ref");
  if (!raw.sources?.length || raw.sources.some((s) => !s?.url || !/^https:\/\//.test(s.url))) errs.push("sources: a checkable https link for every fact, quote and number");
  errs.push(...tradrAppCaptionProblems(raw.caption));
  // #432 (Mohamed, 5 Dec, content runs): originals pass the same repeat check as remakes (words + pictures of our slides vs
  // his grid, Drafts, Trash) and carry an ideaCheck; never the word "signal" on a slide either.
  if (!raw.ideaCheck || String(raw.ideaCheck).trim().length < 20) errs.push("ideaCheck: run `desk.ts repeatcheck <our slide files>`, then write the closest posted idea and why this post is different");
  const ours = raw.slides.map((f) => path.resolve(dir, f));
  const rc = await repeatCheck(ours, { skipId: raw.draftId });
  if (rc.verdict === "repeat") errs.push(`repeat: our slides match ${rc.hits.filter((h) => h.score >= 0.5 || ((h.imageDist ?? 99) <= 2 && h.score >= 0.2)).map((h) => `${h.kind} "${h.title.slice(0, 50)}" ${h.link ?? h.id} (${Math.round(h.score * 100)}%)`).join("; ")}`);
  const said = (await ocr(ours)).join(" ");
  if (/\bsignals?\b/i.test(said)) errs.push('a slide says "signal": never that word');
  if (errs.length) throw new Error("Original not ready: " + errs.join("; "));
  return endSlide(dir);
}

/** Our usual tradr__app ending slide (the chosen news end slide), downloaded next to the slides. */
async function endSlide(dir: string) {
  const desk = await getNewsDesk();
  const end = desk.endOptions.find((o) => o.id === desk.endChoice) ?? desk.endOptions[0];
  if (!end?.url) throw new Error("no news end slide chosen in Tradr Media (our ending slide)");
  const file = path.join(dir, "end.jpg");
  const res = await fetch(end.url);
  if (!res.ok) throw new Error(`ending slide download failed (${res.status})`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
  return "end.jpg";
}

async function carousel(jsonPath: string) {
  const dir = path.dirname(path.resolve(jsonPath));
  const raw = JSON.parse(await readFile(jsonPath, "utf8")) as Extras & { title: string; slides: string[]; caption: string; x?: string; tag?: string; sources?: NewsDraft["sources"]; bestTime?: { at: string | number; why?: string }; scout?: boolean; draftId?: string };
  const errs: string[] = [];
  if (!raw.title?.trim()) errs.push("title");
  if (!Array.isArray(raw.slides) || raw.slides.length < 1 || raw.slides.length > 20) errs.push("1-20 slides");
  if (!raw.caption?.trim()) errs.push("caption");
  if (!raw.home) errs.push("home");
  if (raw.x && raw.x.length > 280) errs.push(`X text is ${raw.x.length} characters (max 280)`);
  if (/\bsignals?\b/i.test(raw.caption + " " + (raw.x || ""))) errs.push('never the word "signal"');
  if (errs.length) throw new Error("Carousel spec incomplete: " + errs.join("; "));
  const files = [...raw.slides];
  if (raw.home === "tradr_app") files.push(await (raw.original ? originalCheck(raw, dir) : exactCheck(raw, dir)));
  const ex = extras({ ...raw, noEnd: true });
  const existing = raw.draftId ? await getNews(raw.draftId) : null;
  const id = existing?.id ?? uid();
  const version = (existing?.version ?? 0) + 1;
  const slides: NewsSlide[] = [];
  for (const [i, f] of files.entries()) {
    const file = path.resolve(dir, f);
    const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "json", file], { encoding: "utf8" }));
    const { width: w, height: h } = probe.streams[0];
    if (w !== 1080 || (h !== 1350 && h !== 1080 && h !== 1440)) throw new Error(`${f} is ${w}x${h}: slides are 1080 wide, 1350 (or 1080/1440) high`);
    const png = /\.png$/i.test(f);
    slides.push({ kind: "image", w, h, url: await upload(file, `news/${id}/v${version}-${i + 1}.${png ? "png" : "jpg"}`, png ? "image/png" : "image/jpeg") });
  }
  const bestAt = raw.bestTime ? new Date(raw.bestTime.at).getTime() : NaN;
  const fields = {
    title: raw.title.trim(), tag: raw.tag || "", slides, caption: raw.caption.trim(), x: (raw.x || "").trim(), xOff: !raw.x?.trim() || raw.home === "tradr_app" || undefined,
    sources: raw.sources || [], photos: [], confirmed: [], reported: [],
    bestTime: Number.isFinite(bestAt) ? { at: bestAt, why: String(raw.bestTime?.why || "").slice(0, 200) } : null,
    ...(raw.scout ? { scout: true } : {}), ...ex,
  };
  fields.bestTime = (await planBest(ex.home, false, existing?.id ?? null)) ?? fields.bestTime;
  let draftId: string;
  if (existing) {
    draftId = (await mutateNews(existing.id, (d) => {
      Object.assign(d, fields); d.status = "draft"; d.changeNote = ""; d.version = version;
      d.history.push({ at: Date.now(), what: `Redone (v${version}, carousel)` });
    })).id;
  } else {
    draftId = (await createNews({
      ...fields, status: "draft", changeNote: "", history: [{ at: Date.now(), what: raw.original ? `Drafted (original). Idea check: ${String((raw as { ideaCheck?: string }).ideaCheck ?? "").slice(0, 400)}` : "Drafted (carousel)" }], version,
      suggestionId: null, approvedAt: null, postedAt: null,
    } as Parameters<typeof createNews>[0])).id;
  }
  if (ex.ref?.requestId) await reqDone(ex.ref.requestId, draftId);
  await writeFile(jsonPath, JSON.stringify({ ...raw, draftId }, null, 2));
  console.log(JSON.stringify({ draftId, version, kind: "carousel", slides: slides.length, home: ex.home }));
}

async function reqDone(requestId: string, draftId: string) {
  const r = (await listRequests()).find((x) => x.id === requestId || x.id.startsWith(requestId));
  if (!r) { console.warn("request not found:", requestId); return; }
  await mutateRequest(r.id, (x) => { x.status = "done"; x.draftId = draftId; });
}

/** #432.7 (Mohamed, 4 Dec): what the tradr__app carousels are made from: ONLY exact remakes of proven posts. Open "Make this
 *  exact" requests for tradr__app Posts first, then saved posts in his account order (TradeSpad, TradeZella, zcfxtrading,
 *  then the rest by size), most liked first. Skipped: posted or drafted already (Trash too), marked No or done in
 *  Inspiration, on the skip list (.news/dark-skip.json: made by him under another title, facts no longer true), and
 *  carousels whose slides aren't all saved (listed as needsFullSlides), and technical chart posts (5 Dec, technical.ts). Read only. */
async function darkRefs(n: number) {
  const [inspo, posts, drafts, reqs, skip] = await Promise.all([listInspo(), listPosts(), listNews(), listRequests(), readSkip()]);
  const used = new Set<string>([
    ...posts.map((p) => (p as { inspoId?: string | null }).inspoId).filter(Boolean) as string[],
    ...drafts.map((d) => d.ref?.inspoId).filter(Boolean) as string[],
  ]);
  const usedCodes = new Set(drafts.map((d) => shortcodeOf(d.ref?.url)).filter(Boolean) as string[]);
  const byId = new Map(inspo.map((i) => [i.id, i]));
  const isPost = (i: (typeof inspo)[number]) => i.format === "Carousel" || i.format === "Image";
  const full = (i: (typeof inspo)[number]) => i.format !== "Carousel" || (i.images?.length ?? 0) >= 2;
  const why = (i: (typeof inspo)[number]) =>
    i.status === "skip" ? "marked No" : i.status === "done" || i.postId ? "done / posted already"
    : used.has(i.id) || usedCodes.has(i.shortcode ?? "") ? "drafted or posted already" : skip[i.shortcode ?? ""] ? `skip list: ${skip[i.shortcode ?? ""]}` : null;
  const app = reqs.filter((r) => r.status === "open" && r.page === "tradr_app" && r.type === "posts").sort((a, b) => a.createdAt - b.createdAt);
  const openRequests = app.filter((r) => r.mode === "exact").map((r) => {
    const i = byId.get(r.ref.id);
    return { requestId: r.id, inspoId: r.ref.id, handle: r.ref.username, url: r.ref.url, likes: i?.likes ?? null, format: i?.format ?? null,
      text: r.ref.description.slice(0, 400), images: (i?.images ?? []).map((m) => m.url), fullSlides: i ? full(i) : false, skipped: i ? why(i) : "not in Inspiration", technical: technicalKind(r.ref.description, i?.description) };
  });
  const notExact = app.filter((r) => r.mode !== "exact").map((r) => ({ requestId: r.id, mode: r.mode, handle: r.ref.username, url: r.ref.url }));
  const counts = new Map<string, number>();
  for (const i of inspo) if (i.username && isPost(i)) counts.set(i.username, (counts.get(i.username) ?? 0) + 1);
  const rank = (u: string) => { const k = INSPO_ACCOUNT_ORDER.indexOf(u); return k < 0 ? 99 : k; };
  const ordered = inspo.filter((i) => i.username && isPost(i) && i.images?.length)
    .sort((a, b) => rank(a.username!) - rank(b.username!) || (counts.get(b.username!)! - counts.get(a.username!)!)
      || a.username!.localeCompare(b.username!) || (b.likes ?? 0) - (a.likes ?? 0));
  const item = (i: (typeof inspo)[number]) => ({ inspoId: i.id, shortcode: i.shortcode, handle: i.username, url: i.url, likes: i.likes, format: i.format,
    text: (i.description || "").slice(0, 300), images: i.images.map((m) => m.url) });
  const pool: ReturnType<typeof item>[] = [];
  const needsFullSlides: { handle: string | null; url: string | null; likes: number | null }[] = [];
  const skipped: { handle: string | null; url: string | null; likes: number | null; why: string }[] = [];
  const technical: { handle: string | null; url: string | null; likes: number | null; why: string }[] = [];
  for (const i of ordered) {
    const w = why(i);
    // Mohamed 5 Dec: never technical chart posts for tradr__app (caption + words on the slides, OCR cached).
    if (!w && pool.length < n) { const k = technicalKind(i.description, ...(await ocr(i.images.map((m) => m.url)))); if (k) { technical.push({ handle: i.username, url: i.url, likes: i.likes, why: k }); continue; } }
    if (w) { if (pool.length < n && skipped.length < 30) skipped.push({ handle: i.username, url: i.url, likes: i.likes, why: w }); continue; }
    if (!full(i)) { if (needsFullSlides.length < 10) needsFullSlides.push({ handle: i.username, url: i.url, likes: i.likes }); continue; }
    if (pool.length < n) pool.push(item(i));
  }
  const ours = posts.map((p) => ({ title: p.title, inspoId: (p as { inspoId?: string | null }).inspoId ?? null, image: JSON.stringify(p.variants).match(/https:[^"]+\.(?:png|jpg)/)?.[0] ?? null })).filter((p) => p.image);
  console.log(JSON.stringify({ rule: "exact content, our look (Mohamed, 4-5 Dec): same words, order, slide count and diagrams as the original, always redone in our theme (black, white, Tradr green/red, Inter + mono, like the @tradr__app grid); explanatory posts first; our ending slide is added by `carousel`; " + TECHNICAL_RULE + " (left out: technical)",
    dontMake: DONT_MAKE, openRequests, notExact, pool, needsFullSlides, skipped, technical: technical.slice(0, 100), oursPosted: ours }, null, 1));
}

async function darkSkip(code: string, reason: string) {
  const c = shortcodeOf(code) ?? code;
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(c) || !reason?.trim()) throw new Error('darkskip <shortcode|link> "<why>"');
  const all = await readSkip();
  all[c] = reason.trim().slice(0, 200);
  await mkdir(path.dirname(SKIP_FILE), { recursive: true });
  await writeFile(SKIP_FILE, JSON.stringify(all, null, 1));
  console.log(JSON.stringify({ skipped: c, why: all[c], total: Object.keys(all).length }));
}

async function main() {
  switch (cmd) {
    case "inbox": {
      const [sugs, drafts, desk] = await Promise.all([listSuggestions(), listNews(), getNewsDesk()]);
      const changes = drafts.filter((d) => d.status === "changes");
      const unseenRefs = desk.refs.filter((r) => !desk.guideRefIds.includes(r.id));
      console.log(JSON.stringify({
        suggestions: sugs.filter((s) => s.status === "queued").sort((a, b) => a.createdAt - b.createdAt).map(({ id, text, url }) => ({ id, text, url })),
        changeRequests: changes.map((d) => ({ draftId: d.id, title: d.title, note: d.changeNote, spec: (d as unknown as { spec?: Spec }).spec ?? null })),
        styleRefsNotInGuide: unseenRefs.map((r) => ({ id: r.id, url: r.url, note: r.note })),
        guide: desk.guide,
        endSlide: desk.endOptions.find((o) => o.id === desk.endChoice) ?? desk.endOptions[0] ?? null,
        endChosen: !!desk.endChoice,
        recentStories: drafts.filter((d) => Date.now() - d.createdAt < 4 * 864e5).map((d) => ({ title: d.title, status: d.status, at: new Date(d.createdAt).toISOString() })),
      }, null, 2));
      break;
    }
    case "publish":
      await publish(args[0]);
      break;
    case "reel":
      await reel(args[0]);
      break;
    case "carousel":
      await carousel(args[0]);
      break;
    case "darkrefs":
      await darkRefs(Number(args[0] || 12));
      break;
    case "darkskip":
      await darkSkip(args[0], args.slice(1).join(" "));
      break;
    case "repeatcheck": {
      if (!args.length) throw new Error("repeatcheck <inspoId|shortcode|link|slide files…>");
      const files = args.every((a) => /\.(jpe?g|png)$/i.test(a));
      const src = files ? { item: null, images: args.map((a) => path.resolve(a)) } : await inspoImages(args[0]);
      const rc = await repeatCheck(src.images);
      console.log(JSON.stringify({ post: src.item ? { handle: src.item.username, url: src.item.url, likes: src.item.likes } : null, ...rc }, null, 1));
      break;
    }
    case "reqdone":
      if (!args[0] || !args[1]) throw new Error("reqdone <requestId> <draftId>");
      await reqDone(args[0], args[1]);
      console.log("ok");
      break;
    case "xoff": {
      // Instagram only: the X part is off (the poster never tweets it, the X board doesn't list it). Nothing else changes.
      const d = await mutateNews(args[0], (x) => {
        if (x.xOff) return;
        x.xOff = true; x.history.push({ at: Date.now(), what: "X turned off (Instagram only)" });
      });
      console.log(`xoff: ${d.id} (${d.title})`);
      break;
    }
    case "collab": {
      // collab <draftId> [YYYY-MM-DD] [handle]: the day's one collab post; any other draft marked for that day is cleared.
      const [id, dayArg, handle = "range.fx"] = args;
      const day = dayArg || new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
      for (const d of await listNews()) {
        if (d.id !== id && d.collab?.day === day) await mutateNews(d.id, (x) => { x.collab = null; });
      }
      await mutateNews(id, (x) => { x.collab = { handle, day }; x.history.push({ at: Date.now(), what: `Marked as the ${day} collab with @${handle}` }); });
      console.log(`collab: ${id} on ${day} with @${handle}`);
      break;
    }
    case "skip":
      await mutateSuggestion(args[0], (s) => {
        s.status = "skipped"; s.note = args.slice(1).join(" ").slice(0, 500);
      });
      console.log("skipped");
      break;
    case "refs": {
      const dir = args[0];
      await mkdir(dir, { recursive: true });
      const desk = await getNewsDesk();
      for (const r of desk.refs) {
        const res = await fetch(r.url);
        await writeFile(path.join(dir, `${r.id}.jpg`), Buffer.from(await res.arrayBuffer()));
      }
      console.log(JSON.stringify(desk.refs.map((r) => ({ id: r.id, file: path.join(dir, `${r.id}.jpg`), note: r.note })), null, 2));
      break;
    }
    case "guide": {
      const md = await readFile(args[0], "utf8");
      await mutateNewsDesk((d) => {
        d.guide = md; d.guideUpdatedAt = Date.now(); d.guideRefIds = d.refs.map((r) => r.id);
      });
      console.log("guide saved");
      break;
    }
    case "ends": {
      const ends = JSON.parse(await readFile(args[0], "utf8")) as { line: string; sub: string }[];
      const dir = path.join(path.dirname(path.resolve(args[0])), "ends");
      const files = await renderEnds(ends.map((e) => ({ type: "end" as const, ...e })), dir);
      const options: EndOption[] = [];
      for (const [i, f] of files.entries()) {
        options.push({ id: `end-${i + 1}-${Date.now()}`, ...ends[i], url: await upload(f, `news/end/end-${i + 1}.jpg`, "image/jpeg") });
      }
      await mutateNewsDesk((d) => {
        d.endOptions = options; d.endChoice = options.length === 1 ? options[0].id : null;
      });
      console.log(JSON.stringify(options, null, 2));
      break;
    }
    case "delete": {
      // Deletes a draft for good (only when Mohamed asks; the app's own delete needs the draft rejected first).
      const d = await getNews(args[0]);
      if (!d) throw new Error(`No draft ${args[0]}`);
      await deleteNews(d.id);
      console.log(`deleted ${d.id} (${d.title})`);
      break;
    }
    case "known": {
      const days = Number(args[0] || 30);
      const since = Date.now() - days * 864e5;
      const [drafts, sugs] = await Promise.all([listNews(), listSuggestions()]);
      const hook = (d: NewsDraft) => {
        const sl = (d as unknown as { spec?: { slides?: { headline?: string }[] } }).spec?.slides?.[0];
        return sl?.headline ?? null;
      };
      console.log(JSON.stringify({
        drafts: drafts.filter((d) => d.createdAt >= since).sort((a, b) => b.createdAt - a.createdAt)
          .map((d) => ({ title: d.title, kind: d.kind ?? "carousel", home: d.home ?? null, ref: d.ref ? `@${d.ref.handle} ${d.ref.url ?? ""}` : null, hook: hook(d), status: d.status, at: new Date(d.createdAt).toISOString(), sources: d.sources.map((x) => x.url) })),
        suggestionsAndPitches: sugs.filter((x) => x.createdAt >= since).map((x) => ({ text: x.text, url: x.url, status: x.status, at: new Date(x.createdAt).toISOString() })),
      }, null, 2));
      break;
    }
    case "pitches": {
      const list = JSON.parse(await readFile(args[0], "utf8")) as { text: string; url?: string; why?: string }[];
      for (const p of list) {
        if (!p.text?.trim()) continue;
        await createSuggestion(p.text.trim().slice(0, 300), p.url || null, "pitch", String(p.why || "").slice(0, 300));
      }
      console.log(`${list.length} pitches added`);
      break;
    }
    case "feedback": {
      // Everything Mohamed did on the desk since the taste file was last updated: the run learns from it.
      const desk = await getNewsDesk();
      const since = desk.tasteSeenAt ?? Date.now() - 14 * 864e5;
      const [drafts, sugs] = await Promise.all([listNews(), listSuggestions()]);
      const spec = (d: NewsDraft) => (d as unknown as { spec?: { slides?: Record<string, unknown>[] } }).spec;
      const reviewed = drafts
        .map((d) => ({ d, events: d.history.filter((h) => h.at > since && !/^Drafted|^Redone|^Marked as the/.test(h.what)) }))
        .filter((x) => x.events.length)
        .map(({ d, events }) => ({
          draftId: d.id, title: d.title, tag: d.tag, status: d.status, version: d.version, scout: !!d.scout,
          hook: spec(d)?.slides?.[0] ?? null,
          slides: (spec(d)?.slides ?? []).slice(1).map((s) => { const st = s.story as { title?: string; body?: string } | undefined; return st ? `${st.title ?? ""} — ${st.body ?? ""}` : (s.text as string) || (s.type as string); }),
          caption: d.caption.slice(0, 400),
          events: events.map((h) => ({ at: new Date(h.at).toISOString(), what: h.what })),
          // His own hand edits in Tradr Media: before/after (a slide swap gives both image URLs; download and look at them).
          handEdits: (d.edits ?? []).filter((e) => e.at > since).map((e) => ({ at: new Date(e.at).toISOString(), field: e.field, slide: e.slide ?? null, before: e.before, after: e.after })),
          suggestedTime: d.bestTime ? new Date(d.bestTime.at).toISOString() : null,
          pickedInstagramTime: d.post ? new Date(d.post.igAt).toISOString() : null,
        }));
      // Drafts nobody touched for 2+ days are a signal too (not interesting enough to review).
      const ignored = drafts.filter((d) => d.status === "draft" && d.history.length === 1 && Date.now() - d.createdAt > 2 * 864e5 && d.createdAt > since - 7 * 864e5)
        .map((d) => ({ title: d.title, at: new Date(d.createdAt).toISOString() }));
      const recent = sugs.filter((x) => x.updatedAt > since);
      console.log(JSON.stringify({
        since: new Date(since).toISOString(), reviewed, ignored,
        pitchesChosen: recent.filter((x) => x.pitch === "chosen").map((x) => x.text),
        pitchesDismissed: recent.filter((x) => x.pitch === "dismissed").map((x) => x.text),
        storiesHeSuggested: recent.filter((x) => !x.pitch && x.status !== "pitch").map((x) => x.text),
        currentTaste: desk.taste ?? "",
      }, null, 2));
      break;
    }
    case "taste": {
      const md = await readFile(args[0], "utf8");
      const at = Date.now();
      await mutateNewsDesk((d) => { d.taste = md; d.tasteUpdatedAt = at; d.tasteSeenAt = at; });
      console.log("taste saved");
      break;
    }
    case "notify": {
      const [title, msg, p = "/instagram"] = args;
      if (!title || !msg) throw new Error('notify "<title>" "<message>" [path]');
      // #432.5: through Tradr Media on Vercel first (the Mac's ntfy allowance can run out), then from the Mac.
      console.log(await sendPush(title, msg, p));
      break;
    }
    case "weekly-due": {
      const desk = await getNewsDesk();
      console.log(!desk.weeklyAt || Date.now() - desk.weeklyAt > 6.5 * 864e5 ? "due" : `not due (last ${new Date(desk.weeklyAt).toISOString()})`);
      break;
    }
    case "weekly": {
      const text = args.join(" ").trim();
      if (!text) throw new Error('weekly "<five lines>"');
      await sendPush("Tradr News: what I learned this week", text.slice(0, 3500), "/tradr-markets/review");
      await mutateNewsDesk((d) => { d.weeklyAt = Date.now(); });
      console.log("weekly sent");
      break;
    }
    case "last-run": {
      const desk = await getNewsDesk();
      console.log(String(desk.lastRunAt ?? 0));
      break;
    }
    case "summary":
      await mutateNewsDesk((d) => {
        d.lastRunAt = Date.now(); d.lastRunSummary = args.join(" ").slice(0, 2000);
      });
      console.log("ok");
      break;
    default:
      console.log("commands: known [days] | pitches <json> | feedback | taste <md> | notify <title> <msg> [path] | weekly-due | weekly <text> | inbox | publish <spec> | collab <draftId> [day] [handle] | skip <id> <reason> | refs <dir> | guide <md> | ends <json> | delete <draftId> | summary <text>");
  }
}

main().then(() => process.exit(0), (e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
