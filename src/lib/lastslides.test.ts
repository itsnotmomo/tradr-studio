// Last slides library (#626).  npx tsx --test src/lib/lastslides.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { NewsDraft } from "./news";
import { beforeOf, canChange, hasOldEnding, latestMix, mixPlan, pairQueue, putBack, putLast, slideByUrl, usedBy, whyNot, type LastSlide, type LastSlides } from "./lastslides";

const slide = (id: string, x: Partial<LastSlide> = {}): LastSlide => ({ id, name: id, url: `lib/${id}`, w: 1080, h: 1350, group: "liked", fit: "any", aliases: [], addedAt: 0, ...x });
const img = (url: string) => ({ url, kind: "image" as const, w: 1080, h: 1350 });
let t = 1000;
const draft = (id: string, last: string, x: Partial<NewsDraft> = {}): NewsDraft => ({
  id, rev: 1, status: "draft", title: id, tag: "", slides: [img(`${id}/1`), img(last)], caption: "c", x: "", sources: [], photos: [], confirmed: [],
  reported: [], changeNote: "", history: [], version: 1, suggestionId: null, createdAt: (t -= 1), updatedAt: 0, approvedAt: null, postedAt: null,
  home: "tradr_app", noEnd: true, ...x,
});
const lib = (n = 3): LastSlides => ({
  slides: [...["a", "b", "c", "d"].slice(0, n).map((x) => slide(x)), slide("one", { fit: "one" }), slide("no", { group: "out" }), slide("new", { group: "judge" })],
  old: ["old/1", "old/2"],
});

test("only the last slide changes, and putting back gives exactly what was there", () => {
  const l = lib(), d = draft("p", "old/1", { slides: [img("p/1"), img("p/2"), img("old/1")] });
  const was = structuredClone(d);
  putLast(d, l.slides[0], 5);
  assert.deepEqual(d.slides.slice(0, -1), was.slides.slice(0, -1));
  assert.equal(d.slides.at(-1)!.url, "lib/a");
  assert.equal(d.slides.length, 3);
  const { slides: _s, history: _h, lastBefore: _b, ...rest } = d, { slides: _s2, history: _h2, ...restWas } = was;
  void _s; void _h; void _b; void _s2; void _h2;
  assert.deepEqual(rest, restWas);
  putLast(d, l.slides[1], 6);
  assert.ok(putBack(d, 7));
  assert.equal(d.slides.at(-1)!.url, "lib/a");
  assert.ok(putBack(d, 8));
  assert.deepEqual(d.slides, was.slides);
  assert.equal(putBack(d, 9), false);
});

test("a last slide changed some other way since is never overwritten by put back", () => {
  const l = lib(), d = draft("p", "old/1");
  putLast(d, l.slides[0], 5);
  d.slides[1] = img("by/hand");
  assert.equal(beforeOf(d), null);
  assert.equal(putBack(d, 6), false);
  assert.equal(d.slides[1].url, "by/hand");
});

test("scheduled, posted, trashed, video, other-page and own-ending posts are refused", () => {
  const l = lib(), plan = { day: "2027-01-01", slot: 0 as const, at: 1 };
  const post = { state: "queued" as const, requestedAt: 0, igAt: 1, igScheduledAt: null, tweetUrl: null, error: null, updatedAt: 0 };
  const no: Record<string, Partial<NewsDraft>> = {
    plan: { plan }, post: { post }, failed: { post: { ...post, state: "failed" } }, posted: { status: "posted" }, trashed: { trashedAt: 1 }, rejected: { status: "rejected" },
    otherPlan: { pages: { range_fx: { plan } } }, otherPosted: { pages: { range_fx: { postedAt: 1 } } }, reel: { kind: "reel" }, markets: { home: "tradr_social" },
    video: { slides: [{ ...img("v"), kind: "video" }, img("old/1")] }, own: { slides: [img("x/1"), img("x/own")] }, single: { slides: [img("old/1")] }, fixedEnd: { noEnd: false },
  };
  for (const [k, x] of Object.entries(no)) assert.ok(whyNot(draft(k, "old/1", x), l), k);
  assert.equal(whyNot(draft("ok", "old/1"), l), null);
  assert.equal(whyNot(draft("ok2", "lib/a"), l), null);
  assert.equal(whyNot(draft("back", "old/1", { status: "approved", pages: { range_fx: { plan: null } } }), l), null, "unscheduled again");
});

test("the old ending comes first when pairing", () => {
  const l = lib(), a = draft("a1", "lib/a"), b = draft("b1", "old/1"), c = draft("c1", "own"), d = draft("d1", "old/2");
  assert.deepEqual(pairQueue([a, d, c, b], l).map((x) => x.id), ["b1", "d1", "a1"]);
});

test("aliases: a copy made before the library counts as the same slide", () => {
  const l = lib(); l.slides[0].aliases = ["copy/a"];
  assert.equal(slideByUrl(l, "copy/a")!.id, "a");
  const d = draft("p", "copy/a");
  assert.ok(canChange(d, l) && !hasOldEnding(d, l));
  assert.deepEqual(usedBy(l.slides[0], [d, draft("gone", "copy/a", { trashedAt: 1 })]).map((x) => x.id), ["p"]);
});

test("the mix: only old endings, only liked slides that fit any post, never two in a row, spread evenly", () => {
  for (const n of [3, 4]) for (let run = 0; run < 300; run++) {
    const l = lib(n);
    const ends = ["old/1", "old/1", "old/2", "lib/a", "lib/b", "lib/one", "own"];
    const ds = Array.from({ length: 25 }, (_, i) => draft(`r${run}-${i}`, ends[(run * 7 + i * i + ((run * i) % 5)) % ends.length]));
    const before = structuredClone(ds);
    const { picks, left } = mixPlan(ds, l);
    assert.deepEqual(ds, before, "planning changes nothing");
    assert.equal(left, 0);
    assert.deepEqual(new Set(picks.map((p) => p.id)), new Set(ds.filter((d) => hasOldEnding(d, l)).map((d) => d.id)));
    for (const p of picks) { assert.ok(p.slide.group === "liked" && p.slide.fit === "any"); putLast(ds.find((d) => d.id === p.id)!, p.slide, 5, "m"); }
    const row = ds.map((d) => slideByUrl(l, d.slides.at(-1)!.url)?.id ?? null), changed = new Set(picks.map((p) => p.id));
    row.forEach((x, i) => { if (i && x && (changed.has(ds[i].id) || changed.has(ds[i - 1].id))) assert.notEqual(x, row[i - 1]); });
  }
  const l = lib(3), ds = Array.from({ length: 33 }, (_, i) => draft(`e${i}`, "old/1"));
  const n = new Map<string, number>();
  for (const p of mixPlan(ds, l).picks) n.set(p.slide.id, (n.get(p.slide.id) ?? 0) + 1);
  assert.deepEqual([...n.values()], [11, 11, 11]);
});

test("with one slide, posts that would repeat are left alone and counted", () => {
  const { picks, left } = mixPlan([draft("a", "old/1"), draft("b", "old/1"), draft("c", "old/1")], lib(1));
  assert.deepEqual([picks.map((p) => p.id), left], [["a", "c"], 1]);
  assert.deepEqual(mixPlan([draft("z", "old/1")], { slides: [slide("no", { group: "out" }), slide("new", { group: "judge" })], old: ["old/1"] }), { picks: [], left: 1 });
});

test("undoing a mix leaves alone posts he changed or scheduled after it", () => {
  const l = lib(), ds = ["a", "b", "c", "d"].map((x) => draft(x, "old/1"));
  const was = structuredClone(ds);
  mixPlan(ds, l).picks.forEach((p) => putLast(ds.find((d) => d.id === p.id)!, p.slide, 5, "m1"));
  putLast(ds[1], l.slides.find((s) => s.id === "one")!, 6);
  ds[2].plan = { day: "2027-01-01", slot: 0, at: 1 };
  const m = latestMix(ds)!;
  assert.deepEqual(m, { mix: "m1", ids: ["a", "d"] });
  for (const id of m.ids) putBack(ds.find((d) => d.id === id)!, 7);
  assert.deepEqual([ds[0].slides, ds[3].slides], [was[0].slides, was[3].slides]);
  assert.equal(ds[1].slides.at(-1)!.url, "lib/one");
  assert.equal(latestMix(ds), null);
});
