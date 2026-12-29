// The storage (db.ts + db/schema.sql) against a real, throwaway Postgres. Never runs against anything but localhost.
//   MEDIA_TEST_URL=postgres://media_app@127.0.0.1:55631/postgres npx tsx --conditions=react-server --test src/lib/server/db.test.ts
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.MEDIA_TEST_URL ?? "";
if (!/@127\.0\.0\.1[:/]/.test(url)) throw new Error("MEDIA_TEST_URL must point at a local test database");
process.env.MEDIA_DATABASE_URL = url;

const raw = postgres(url, { onnotice: () => {} });
let db: typeof import("./db"), store: typeof import("./store");
before(async () => {
  db = await import("./db");
  store = await import("./store");
  await raw`truncate docs, colls, marks, vals, fields`;
});
after(async () => { await db.closeDb(); await raw.end(); });

const draft = (over: object = {}) => ({ title: "t", status: "draft", slides: [], history: [], sources: [], ...over }) as never;

test("many writes at once: none is lost", async () => {
  const d = await store.createNews(draft({ n: 0 }));
  await Promise.all(Array.from({ length: 6 }, () => store.mutateNews(d.id, (x) => { (x as unknown as { n: number }).n++; })));
  const got = await store.getNews(d.id);
  assert.equal((got as unknown as { n: number }).n, 6);
  assert.equal(got!.rev, 7);
});

test("an old revision can't overwrite, and leaves the lists alone", async () => {
  const d = await store.createNews(draft());
  assert.equal(await db.casDoc("news", d.id, 1, "{}", []), 2);
  assert.equal(await db.casDoc("news", d.id, 1, '{"old":1}', [{ list: "news:queued", member: d.id, score: 0 }]), -1);
  assert.equal(await db.casDoc("news", d.id, 0, '{"old":1}', []), -1);
  assert.equal(await db.casDoc("news", "nobody", 3, "{}", []), -1);
  assert.ok(!(await store.queuedNewsIds()).includes(d.id));
});

test("a full read always equals the database: new, changed, deleted, made again, changed elsewhere", async () => {
  const same = async () => {
    const got = (await db.readDocs("news")).map((d) => `${d.id} ${d.rev} ${d.body}`).sort();
    const want = (await raw`select id, rev, body from docs where coll = 'news'`).map((d) => `${d.id} ${d.rev} ${d.body}`).sort();
    assert.deepEqual(got, want);
  };
  await same();
  const a = await store.createNews(draft({ title: "a" })), b = await store.createNews(draft({ title: "b" }));
  await same();
  await store.mutateNews(a.id, (d) => { d.title = "a2"; });
  await same();
  await store.deleteNews(b.id);
  await same();
  await raw`insert into docs (coll, id, rev, body) values ('news', ${b.id}, 4, '{"title":"again"}')`;
  await raw`update docs set body = '{"title":"elsewhere"}' where coll = 'news' and id = ${a.id}`;
  await same();
  await Promise.all([store.createNews(draft()), store.deleteNews(b.id), same0(), store.createNews(draft())]);
  await same();
  async function same0() { await db.readDocs("news"); }
});

test("an unchanged collection isn't sent again", async () => {
  await db.readDocs("news");
  const [{ v }] = await raw`select v from colls where coll = 'news'`;
  const rows = await raw`select d.id from colls c left join docs d on d.coll = c.coll and (d.ver > ${v} or c.gone > ${v}) where c.coll = 'news'`;
  assert.deepEqual(rows.map((r) => r.id), [null]);
});

test("changing what was read doesn't change what the next read gives", async () => {
  const [first] = await store.listNews();
  first.title = "scribble";
  assert.notEqual((await store.listNews()).find((d) => d.id === first.id)!.title, "scribble");
});

test("planned and queued lists follow the draft", async () => {
  const at = Date.now() + 1000;
  const d = await store.createNews(draft({ plan: { at, day: "2026-12-30", slot: 0 }, pages: { range_fx: { plan: { at: at + 5, day: "2026-12-30", time: "10:00" } } } }));
  assert.deepEqual(await store.plannedReelIds(at), [d.id]);
  assert.deepEqual(await store.plannedReelIds(at - 1), []);
  assert.equal((await store.allPlannedPageMembers()).length, 1);
  await store.mutateNews(d.id, (x) => { x.post = { state: "queued" } as never; });
  assert.deepEqual(await store.allPlannedReelIds(), []);
  assert.deepEqual(await store.queuedNewsIds(), [d.id]);
  await store.deleteNews(d.id);
  assert.deepEqual(await store.queuedNewsIds(), []);
  assert.deepEqual(await store.allPlannedPageMembers(), []);
});

test("the queued marker is repaired after a full read, never for a draft that changed since", async () => {
  const d = await store.createNews(draft({ post: { state: "queued" } }));
  await raw`delete from marks where member = ${d.id}`;
  await raw`insert into marks (list, member) values ('news:queued', 'ghost')`;
  const all = await store.listNews();
  assert.equal(await store.syncQueuedNews(all), 2);
  assert.deepEqual(await store.queuedNewsIds(), [d.id]);
  await store.mutateNews(d.id, (x) => { x.post!.state = "done" as never; });
  await raw`insert into marks (list, member) values ('news:queued', ${d.id})`;
  await db.syncMark("news", d.id, d.rev, "news:queued", false);
  assert.deepEqual(await store.queuedNewsIds(), [d.id]);
});

test("once-only keys, end times and counters", async () => {
  const wins = await Promise.all(Array.from({ length: 5 }, () => db.vals.set("once", "1", { nx: true, ex: 60 })));
  assert.equal(wins.filter(Boolean).length, 1);
  await raw`update vals set exp = now() - interval '1 second' where k = 'once'`;
  assert.equal(await db.vals.get("once"), null);
  assert.equal(await db.vals.set("once", "2", { nx: true }), true);
  assert.equal(await db.vals.take("once"), "2");
  assert.equal(await db.vals.take("once"), null);
  await Promise.all(Array.from({ length: 5 }, () => db.vals.add("n", 60)));
  assert.equal(await db.vals.get("n"), "5");
  await raw`update vals set exp = now() - interval '1 second' where k = 'n'`;
  assert.equal(await db.vals.add("n", 60), 1);
  assert.equal(await db.vals.add("ver"), 1);
  assert.equal(await db.vals.add("ver"), 2);
});

test("text comes back exactly as it went in", async () => {
  const title = "Città 🚀 \"q\" \\ \u0000 \n %s $1 '";
  const d = await store.createNews(draft({ title }));
  assert.equal((await store.getNews(d.id))!.title, title);
});

test("a read-only script can't write", async () => {
  process.env.MEDIA_READ_ONLY = "1";
  await assert.rejects(store.createNews(draft()), /only read/);
  await assert.rejects(db.vals.set("x", "1"), /only read/);
  assert.ok(await store.listNews());
  delete process.env.MEDIA_READ_ONLY;
});
