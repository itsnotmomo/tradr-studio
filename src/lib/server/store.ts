import "server-only";
import { hashToObject, redis } from "./redis";
import { LK } from "../langs";
import { slotFromTime } from "../slots";
import type { Inspo, Lang, PlanItem, Post, Settings, Variant } from "../types";
import { pageIndex } from "../pages";
import { NEWS_DESK_DEFAULTS, type NewsDesk, type NewsDraft, type NewsSuggestion } from "../news";
import type { MediaItem, MediaRequest } from "../items";

// ---------------------------------------------------------------------------
// Documents live as JSON in Redis hashes (one hash per collection) with a
// sibling hash of revision numbers. Every write is a compare-and-set in Lua,
// so the scheduler and the editor can never overwrite each other's changes.
// Posts also maintain two sorted sets the scheduler reads:
//   due      "postId:lang" → when to publish (ms)
//   inflight "postId:lang" → when the current publish attempt started (ms)
// ---------------------------------------------------------------------------

const CAS = `
local cur = redis.call('HGET', KEYS[2], ARGV[1])
if (cur or '0') ~= ARGV[2] then return -1 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[3])
local nr = redis.call('HINCRBY', KEYS[2], ARGV[1], 1)
for i = 4, #ARGV, 3 do
  local m = ARGV[1] .. ':' .. ARGV[i]
  if ARGV[i + 1] == '' then redis.call('ZREM', KEYS[3], m) else redis.call('ZADD', KEYS[3], ARGV[i + 1], m) end
  if ARGV[i + 2] == '' then redis.call('ZREM', KEYS[4], m) else redis.call('ZADD', KEYS[4], ARGV[i + 2], m) end
end
return nr`;

const DEL = `
redis.call('HDEL', KEYS[1], ARGV[1])
redis.call('HDEL', KEYS[2], ARGV[1])
for i = 2, #ARGV do
  redis.call('ZREM', KEYS[3], ARGV[1] .. ':' .. ARGV[i])
  redis.call('ZREM', KEYS[4], ARGV[1] .. ':' .. ARGV[i])
end
return 1`;

// News drafts whose post is waiting for the Mac's poster (25 Nov 2026, Upstash bandwidth): a small set kept in the same
// Lua write as the draft itself, so it is always current. The poster checks it every 30 s instead of reading every draft.
// Reels planner (29 Nov 2026): planned reels not yet released to the poster sit in a small sorted set (id → slot time),
// written in the same Lua call, so the poster reads only the ones due soon instead of every draft.
const NEWS_CAS = `
local cur = redis.call('HGET', KEYS[2], ARGV[1])
if (cur or '0') ~= ARGV[2] then return -1 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[3])
local nr = redis.call('HINCRBY', KEYS[2], ARGV[1], 1)
if ARGV[4] == '1' then redis.call('SADD', KEYS[3], ARGV[1]) else redis.call('SREM', KEYS[3], ARGV[1]) end
if ARGV[5] ~= '' then redis.call('ZADD', KEYS[4], ARGV[5], ARGV[1]) else redis.call('ZREM', KEYS[4], ARGV[1]) end
-- Three pages (#380): the same for each page placement (member "id@page"): ARGV[6..] = member, slot time or '', queued 0/1.
for i = 6, #ARGV, 3 do
  if ARGV[i + 1] ~= '' then redis.call('ZADD', KEYS[5], ARGV[i + 1], ARGV[i]) else redis.call('ZREM', KEYS[5], ARGV[i]) end
  if ARGV[i + 2] == '1' then redis.call('SADD', KEYS[6], ARGV[i]) else redis.call('SREM', KEYS[6], ARGV[i]) end
end
return nr`;

/** Sets the marker for one draft to what a full read saw, only if the draft hasn't changed since (same rev). */
const SYNC_QUEUED = `
local cur = redis.call('HGET', KEYS[1], ARGV[1])
if (cur or '0') ~= ARGV[2] then return 0 end
if ARGV[3] == '1' then redis.call('SADD', KEYS[2], ARGV[1]) else redis.call('SREM', KEYS[2], ARGV[1]) end
return 1`;

type Coll = "posts" | "inspo" | "plans" | "kv" | "news" | "newsq" | "items" | "requests";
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

async function readAll<T>(coll: Coll): Promise<T[]> {
  const p = redis().pipeline();
  p.hgetall(coll);
  p.hgetall(coll + ":rev");
  const [rawDocs, rawRevs] = await p.exec();
  const docs = hashToObject(rawDocs), revs = hashToObject(rawRevs);
  return Object.entries(docs).map(([id, json]) => ({ ...JSON.parse(json), rev: Number(revs[id] || 0) }));
}

async function readOne<T>(coll: Coll, id: string): Promise<T | null> {
  const p = redis().pipeline();
  p.hget(coll, id);
  p.hget(coll + ":rev", id);
  const [json, rev] = (await p.exec()) as [string | null, string | number | null];
  if (!json) return null;
  return { ...JSON.parse(json), rev: Number(rev || 0) };
}

function postIndexArgs(p: Post) {
  const out: string[] = [];
  for (const k of LK) {
    const v = p.variants[k];
    const due = v.state === "scheduled" ? String(v.nextAttemptAt ?? v.scheduledAt ?? "") : "";
    const inflight = v.state === "publishing" ? String(v.attemptStartedAt ?? Date.now()) : "";
    out.push(k, due, inflight);
  }
  return out;
}

async function cas(coll: Coll, id: string, expectedRev: number, doc: { rev?: number }, extra: string[] = []) {
  const { rev: _rev, ...body } = doc;
  void _rev;
  if (coll === "news") {
    const nd = body as Partial<NewsDraft>;
    const queued = nd.post?.state === "queued" ? "1" : "0";
    const planned = nd.plan && !nd.post && nd.status !== "rejected" ? String(nd.plan.at) : "";
    const pages = pageIndex(id, nd).flatMap((x) => [x.member, x.at, x.queued ? "1" : "0"]);
    const r = await redis().eval(NEWS_CAS, [coll, coll + ":rev", K.newsQueued, K.reelsPlan, K.pagePlan, K.pageQueued], [id, String(expectedRev), JSON.stringify(body), queued, planned, ...pages]);
    if (Number(r) === -1) throw new ConflictError(`${coll}/${id} changed`);
    return Number(r);
  }
  const r = await redis().eval(CAS, [coll, coll + ":rev", K.due, K.inflight], [id, String(expectedRev), JSON.stringify(body), ...extra]);
  if (Number(r) === -1) throw new ConflictError(`${coll}/${id} changed`);
  return Number(r);
}

async function mutate<T extends { rev: number }>(
  coll: Coll, id: string, fn: (doc: T) => T | void | Promise<T | void>, index?: (doc: T) => string[], fallback?: () => T,
): Promise<T> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const cur = (await readOne<T>(coll, id)) ?? (fallback ? { ...fallback(), rev: 0 } : null);
    if (!cur) throw new NotFoundError(`${coll}/${id} not found`);
    const draft: T = structuredClone(cur);
    const next = ((await fn(draft)) ?? draft) as T;
    try {
      const rev = await cas(coll, id, cur.rev, next, index ? index(next) : []);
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
  p.rev = await cas("posts", p.id, 0, p, postIndexArgs(p));
  return p;
}

export function mutatePost(id: string, fn: (p: Post) => Post | void | Promise<Post | void>) {
  return mutate<Post>("posts", id, async (p) => {
    normalizePost(p);
    const out = (await fn(p)) ?? p;
    out.updatedAt = Date.now();
    return out;
  }, postIndexArgs);
}

export async function deletePost(id: string) {
  await redis().eval(DEL, ["posts", "posts:rev", K.due, K.inflight], [id, ...LK]);
}

/** Variants whose publish time has come. Returns [postId, lang] pairs. */
export async function dueVariants(now: number, limit = 10): Promise<[string, Lang][]> {
  const members = (await redis().zrange(K.due, 0, now, { byScore: true, offset: 0, count: limit })) as string[];
  return members.map((m) => m.split(":") as [string, Lang]);
}
export async function stuckVariants(olderThan: number): Promise<[string, Lang][]> {
  const members = (await redis().zrange(K.inflight, 0, olderThan, { byScore: true })) as string[];
  return members.map((m) => m.split(":") as [string, Lang]);
}
export async function nextDueAt(): Promise<number | null> {
  const r = (await redis().zrange(K.due, 0, 0, { withScores: true })) as (string | number)[];
  return r.length >= 2 ? Number(r[1]) : null;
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
  await redis().eval(DEL, ["inspo", "inspo:rev", K.due, K.inflight], [id]);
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
  mutate<T & { rev: number }>("kv", id, fn, undefined, () => ({ ...fallback(), rev: 0 }));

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
  await redis().eval(DEL, ["news", "news:rev", K.due, K.inflight], [id]);
  await redis().srem(K.newsQueued, id);
  await redis().zrem(K.reelsPlan, id);
  for (const x of pageIndex(id, cur ?? {})) { await redis().zrem(K.pagePlan, x.member); await redis().srem(K.pageQueued, x.member); }
}

// Three pages (#380): a reel planned on a page other than @tradr__app sits in its own small sorted set, member "id@page",
// so the legacy set and everything reading it stay exactly as they were.
/** Page placements whose slot is between `from` and `until` (ms): a few bytes. */
export const plannedPageMembers = async (until: number, from = 0) =>
  ((await redis().zrange(K.pagePlan, from, until, { byScore: true })) as string[]).map(String);
/** Every planned page placement (read only when a page's default times change). */
export const allPlannedPageMembers = async () => ((await redis().zrange(K.pagePlan, 0, -1)) as string[]).map(String);
/** Page placements waiting for the poster. */
export const queuedPageMembers = async () => ((await redis().smembers(K.pageQueued)) as string[]).map(String);

/** Planned reels whose slot is before `until` (ms): a few bytes, read by the poster every 30 s. */
export const plannedReelIds = async (until: number) => ((await redis().zrange(K.reelsPlan, 0, until, { byScore: true })) as string[]).map(String);
/** Every planned (not yet released) reel id: read only when the slot times change. */
export const allPlannedReelIds = async () => ((await redis().zrange(K.reelsPlan, 0, -1)) as string[]).map(String);

/** The ids of drafts waiting for the poster: a few bytes, instead of every draft. */
export const queuedNewsIds = async () => ((await redis().smembers(K.newsQueued)) as string[]).map(String);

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
  for (const [id, rev, q] of fix) await redis().eval(SYNC_QUEUED, ["news:rev", K.newsQueued], [id, String(rev), q ? "1" : "0"]);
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
  await redis().eval(DEL, ["newsq", "newsq:rev", K.due, K.inflight], [id]);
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
