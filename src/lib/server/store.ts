import "server-only";
import { casDoc, marksIn, readDoc, readDocs, removeDoc, syncMark, versionOf, type Doc, type Mark } from "./db";
import { LK } from "../langs";
import { slotFromTime } from "../slots";
import type { Inspo, Lang, PlanItem, Post, Settings, Variant } from "../types";
import { pageIndex } from "../pages";
import { NEWS_DESK_DEFAULTS, type NewsDesk, type NewsDraft, type NewsSuggestion } from "../news";
import type { MediaItem, MediaRequest } from "../items";

// ---------------------------------------------------------------------------
// Documents live as JSON, one row each, with a revision number (db.ts, db/schema.sql). Every write is a
// compare-and-set in the database, so the scheduler and the editor can never overwrite each other's changes.
// The same write keeps the small lists right that the scheduler and the Mac's poster read instead of every document:
//   due              "postId:lang" → when to publish (ms)
//   inflight         "postId:lang" → when the current publish attempt started (ms)
//   news:queued      drafts whose post is waiting for the Mac's poster (25 Nov 2026)
//   reels:plan       planned reels not yet released to the poster → slot time (29 Nov 2026)
//   reels:plan:pages, news:pagequeued   the same per page placement, member "id@page" (#380)
// ---------------------------------------------------------------------------

export type Coll = "posts" | "inspo" | "plans" | "kv" | "news" | "newsq" | "items" | "requests";
const K = { due: "due", inflight: "inflight", newsQueued: "news:queued", reelsPlan: "reels:plan", pagePlan: "reels:plan:pages", pageQueued: "news:pagequeued" };

export class ConflictError extends Error {}
export class NotFoundError extends Error {}
/** Thrown by mutators to reject a change with a message meant for the user. */
export class UserError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const parse = <T>(d: Doc): T => ({ ...JSON.parse(d.body), rev: d.rev });

async function readAll<T>(coll: Coll): Promise<T[]> {
  return (await readDocs(coll)).map((d) => parse<T>(d));
}

async function readOne<T>(coll: Coll, id: string): Promise<T | null> {
  const d = await readDoc(coll, id);
  return d && parse<T>(d);
}

/** One number that changes whenever anything in these collections does. */
export async function changeMark(colls: Coll[]) {
  return (await Promise.all(colls.map((c) => versionOf(c)))).join(".");
}

function postMarks(p: Post): Mark[] {
  return LK.flatMap((k) => {
    const v = p.variants[k], member = `${p.id}:${k}`;
    return [
      { list: K.due, member, score: v.state === "scheduled" ? v.nextAttemptAt ?? v.scheduledAt ?? null : null },
      { list: K.inflight, member, score: v.state === "publishing" ? v.attemptStartedAt ?? Date.now() : null },
    ];
  });
}

function newsMarks(id: string, d: Partial<NewsDraft>): Mark[] {
  return [
    { list: K.newsQueued, member: id, score: d.post?.state === "queued" ? 0 : null },
    { list: K.reelsPlan, member: id, score: d.plan && !d.post && d.status !== "rejected" ? d.plan.at : null },
    ...pageIndex(id, d).flatMap((x) => [
      { list: K.pagePlan, member: x.member, score: x.at === "" ? null : Number(x.at) },
      { list: K.pageQueued, member: x.member, score: x.queued ? 0 : null },
    ]),
  ];
}

/** Where a document stands on the small lists (also used to rebuild them when documents are loaded from a copy). */
export function marksOf(coll: Coll, id: string, doc: unknown): Mark[] {
  if (coll === "news") return newsMarks(id, doc as Partial<NewsDraft>);
  if (coll === "posts") return postMarks(doc as Post);
  return [];
}

async function cas(coll: Coll, id: string, expectedRev: number, doc: { rev?: number }) {
  const { rev: _rev, ...body } = doc;
  void _rev;
  const r = await casDoc(coll, id, expectedRev, JSON.stringify(body), marksOf(coll, id, body));
  if (r === -1) throw new ConflictError(`${coll}/${id} changed`);
  return r;
}

async function mutate<T extends { rev: number }>(
  coll: Coll, id: string, fn: (doc: T) => T | void | Promise<T | void>, fallback?: () => T,
): Promise<T> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const cur = (await readOne<T>(coll, id)) ?? (fallback ? { ...fallback(), rev: 0 } : null);
    if (!cur) throw new NotFoundError(`${coll}/${id} not found`);
    const draft: T = structuredClone(cur);
    const next = ((await fn(draft)) ?? draft) as T;
    try {
      const rev = await cas(coll, id, cur.rev, next);
      return { ...next, rev };
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      await new Promise((r) => setTimeout(r, 30 + Math.random() * 120));
    }
  }
  throw new ConflictError(`Couldn't save ${coll}/${id}: too many simultaneous changes`);
}

// ---------- Posts ----------

export const uid = () => crypto.randomUUID();

export function blankVariant(s: Settings, k: Lang): Variant {
  return {
    comment: "", tradr: s.langs[k].tradr, hashtags: s.langs[k].hashtags, slides: [], ready: false, status: "draft",
    state: "idle", scheduledAt: null, nextAttemptAt: null, attempts: 0, attemptStartedAt: null, stage: null,
    error: null, log: [], igMediaId: null, permalink: null, publishedAt: null, metrics: null, metricsError: null,
  };
}

/** Posts saved before slots had an HH:MM time instead. */
function normalizePost(p: Post & { time?: string }): Post {
  if (!p.slot) p.slot = slotFromTime(p.time);
  delete p.time;
  if (!p.kind) p.kind = p.slot === "reel" ? "reel" : "post";
  for (const k of LK) {
    const v = p.variants[k];
    if (!v.status) v.status = v.state === "posted" ? "posted" : v.ready ? "ready" : "draft";
  }
  return p;
}

export const listPosts = async () => (await readAll<Post>("posts")).map(normalizePost);
export const getPost = async (id: string) => {
  const p = await readOne<Post>("posts", id);
  return p && normalizePost(p);
};

export async function createPost(init: Partial<Post>, s: Settings): Promise<Post> {
  const now = Date.now();
  const variants = {} as Record<Lang, Variant>;
  for (const k of LK) variants[k] = { ...blankVariant(s, k), ...(init.variants?.[k] || {}) };
  const p: Post = {
    id: uid(), title: "", notes: "", date: null, slot: "morning", kind: "post", inspoId: null, createdAt: now, updatedAt: now,
    ...init, variants, rev: 0,
  };
  p.rev = await cas("posts", p.id, 0, p);
  return p;
}

export function mutatePost(id: string, fn: (p: Post) => Post | void | Promise<Post | void>) {
  return mutate<Post>("posts", id, async (p) => {
    normalizePost(p);
    const out = (await fn(p)) ?? p;
    out.updatedAt = Date.now();
    return out;
  });
}

export async function deletePost(id: string) {
  await removeDoc("posts", id, LK.flatMap((k) => [K.due, K.inflight].map((list) => ({ list, member: `${id}:${k}`, score: null }))));
}

/** Variants whose publish time has come. Returns [postId, lang] pairs. */
export async function dueVariants(now: number, limit = 10): Promise<[string, Lang][]> {
  return (await marksIn(K.due, 0, now, limit)).map((m) => m.member.split(":") as [string, Lang]);
}
export async function stuckVariants(olderThan: number): Promise<[string, Lang][]> {
  return (await marksIn(K.inflight, 0, olderThan)).map((m) => m.member.split(":") as [string, Lang]);
}
export async function nextDueAt(): Promise<number | null> {
  return (await marksIn(K.due, 0, undefined, 1))[0]?.score ?? null;
}

// ---------- Inspo ----------

export const listInspo = () => readAll<Inspo>("inspo");
export const getInspo = (id: string) => readOne<Inspo>("inspo", id);
export async function createInspo(init: Partial<Inspo>): Promise<Inspo> {
  const now = Date.now();
  const doc: Inspo = {
    id: uid(), url: null, shortcode: null, username: null, description: "", format: null, likes: null, comments: null,
    images: [], status: "todo", tags: [], notes: "", postId: null, createdAt: now, updatedAt: now, ...init, rev: 0,
  };
  doc.rev = await cas("inspo", doc.id, 0, doc);
  return doc;
}
export const mutateInspo = (id: string, fn: (d: Inspo) => Inspo | void | Promise<Inspo | void>) =>
  mutate<Inspo>("inspo", id, async (d) => {
    const out = (await fn(d)) ?? d;
    out.updatedAt = Date.now();
    return out;
  });
export async function deleteInspo(id: string) {
  await removeDoc("inspo", id, []);
}

// ---------- Content plan ----------

export const listPlans = () => readAll<PlanItem>("plans");
export async function createPlan(init: Omit<PlanItem, "id" | "rev" | "createdAt" | "updatedAt">): Promise<PlanItem> {
  const now = Date.now();
  const doc: PlanItem = { id: uid(), ...init, createdAt: now, updatedAt: now, rev: 0 };
  doc.rev = await cas("plans", doc.id, 0, doc);
  return doc;
}
export const mutatePlan = (id: string, fn: (d: PlanItem) => PlanItem | void) =>
  mutate<PlanItem>("plans", id, (d) => {
    const out = fn(d) ?? d;
    out.updatedAt = Date.now();
    return out;
  });

// ---------- Key-value documents (settings, accounts) ----------

export async function getKv<T>(id: string, fallback: () => T): Promise<T & { rev: number }> {
  return (await readOne<T & { rev: number }>("kv", id)) ?? { ...fallback(), rev: 0 };
}
export const mutateKv = <T>(id: string, fallback: () => T, fn: (d: T & { rev: number }) => (T & { rev: number }) | void) =>
  mutate<T & { rev: number }>("kv", id, fn, () => ({ ...fallback(), rev: 0 }));

// ---------- News desk ----------

export const listNews = () => readAll<NewsDraft>("news");
export const getNews = (id: string) => readOne<NewsDraft>("news", id);
export async function createNews(init: Omit<NewsDraft, "id" | "rev" | "createdAt" | "updatedAt">): Promise<NewsDraft> {
  const now = Date.now();
  const doc: NewsDraft = { id: uid(), ...init, createdAt: now, updatedAt: now, rev: 0 };
  doc.rev = await cas("news", doc.id, 0, doc);
  return doc;
}
export const mutateNews = (id: string, fn: (d: NewsDraft) => NewsDraft | void) =>
  mutate<NewsDraft>("news", id, (d) => {
    const out = fn(d) ?? d;
    out.updatedAt = Date.now();
    return out;
  });
export async function deleteNews(id: string) {
  const cur = await getNews(id);
  await removeDoc("news", id, newsMarks(id, cur ?? {}).map((m) => ({ ...m, score: null })));
}

// Three pages (#380): a reel planned on a page other than @tradr__app sits in its own small sorted set, member "id@page",
// so the legacy set and everything reading it stay exactly as they were.
/** Page placements whose slot is between `from` and `until` (ms): a few bytes. */
export const plannedPageMembers = async (until: number, from = 0) =>
  (await marksIn(K.pagePlan, from, until)).map((m) => m.member);
/** Every planned page placement (read only when a page's default times change). */
export const allPlannedPageMembers = async () => (await marksIn(K.pagePlan)).map((m) => m.member);
/** Page placements waiting for the poster. */
export const queuedPageMembers = async () => (await marksIn(K.pageQueued)).map((m) => m.member);

/** Planned reels whose slot is before `until` (ms): a few bytes, read by the poster every 30 s. */
export const plannedReelIds = async (until: number) => (await marksIn(K.reelsPlan, 0, until)).map((m) => m.member);
/** Every planned (not yet released) reel id: read only when the slot times change. */
export const allPlannedReelIds = async () => (await marksIn(K.reelsPlan)).map((m) => m.member);

/** The ids of drafts waiting for the poster: a few bytes, instead of every draft. */
export const queuedNewsIds = async () => (await marksIn(K.newsQueued)).map((m) => m.member);

/** After a full read: brings the marker in line with what was read (a draft queued by older code, a marker left by a
 *  deleted draft). Drafts changed since the read are left alone; their own write already set the marker. */
export async function syncQueuedNews(drafts: NewsDraft[]) {
  const marked = new Set(await queuedNewsIds());
  const want = new Map(drafts.map((d) => [d.id, d] as const));
  const fix: [string, number, boolean][] = [];
  for (const d of drafts) {
    const q = d.post?.state === "queued";
    if (q !== marked.has(d.id)) fix.push([d.id, d.rev, q]);
  }
  for (const id of marked) if (!want.has(id)) fix.push([id, 0, false]);
  for (const [id, rev, q] of fix) await syncMark("news", id, rev, K.newsQueued, q);
  return fix.length;
}

export const listSuggestions = () => readAll<NewsSuggestion>("newsq");
export async function createSuggestion(text: string, url: string | null, status: "queued" | "pitch" = "queued", note = ""): Promise<NewsSuggestion> {
  const now = Date.now();
  const doc: NewsSuggestion = { id: uid(), text, url, status, note, draftId: null, createdAt: now, updatedAt: now, rev: 0 };
  doc.rev = await cas("newsq", doc.id, 0, doc);
  return doc;
}
export const mutateSuggestion = (id: string, fn: (d: NewsSuggestion) => NewsSuggestion | void) =>
  mutate<NewsSuggestion>("newsq", id, (d) => {
    const out = fn(d) ?? d;
    out.updatedAt = Date.now();
    return out;
  });
export async function deleteSuggestion(id: string) {
  await removeDoc("newsq", id, []);
}

export const getNewsDesk = () => getKv<NewsDesk>("news-desk", () => structuredClone(NEWS_DESK_DEFAULTS));
export const mutateNewsDesk = (fn: (d: NewsDesk & { rev: number }) => (NewsDesk & { rev: number }) | void) =>
  mutateKv<NewsDesk>("news-desk", () => structuredClone(NEWS_DESK_DEFAULTS), fn);

// ---------- Tradr Media v3 (#432): items (stories, highlights, Telegram, emails) and inspiration requests ----------

export const listItems = () => readAll<MediaItem>("items");
export const getItem = (id: string) => readOne<MediaItem>("items", id);
export async function createItem(init: Omit<MediaItem, "id" | "rev" | "createdAt" | "updatedAt"> & { id?: string }): Promise<MediaItem> {
  const now = Date.now();
  const doc = { ...init, id: init.id ?? uid(), createdAt: now, updatedAt: now } as MediaItem;
  const rev = await cas("items", doc.id, 0, doc);
  return { ...doc, rev };
}
export const mutateItem = (id: string, fn: (d: MediaItem) => MediaItem | void) =>
  mutate<MediaItem>("items", id, (d) => { const r = fn(d) ?? d; r.updatedAt = Date.now(); return r; });

export const listRequests = () => readAll<MediaRequest>("requests");
export async function createRequest(init: Omit<MediaRequest, "id" | "rev" | "createdAt" | "updatedAt">): Promise<MediaRequest> {
  const now = Date.now();
  const doc = { ...init, id: uid(), createdAt: now, updatedAt: now } as MediaRequest;
  const rev = await cas("requests", doc.id, 0, doc);
  return { ...doc, rev };
}
export const mutateRequest = (id: string, fn: (d: MediaRequest) => MediaRequest | void) =>
  mutate<MediaRequest>("requests", id, (d) => { const r = fn(d) ?? d; r.updatedAt = Date.now(); return r; });
