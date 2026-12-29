import "server-only";
import postgres from "postgres";

// Tradr Media's storage (#631, 29 Dec 2026). It was Upstash Redis; since then it is the schema "tradr_media" in the
// Supabase project we already pay for, reached with its own login (MEDIA_DATABASE_URL). The tables and the functions
// that keep writes safe are in db/schema.sql.

type Pg = ReturnType<typeof postgres>;
let pg: Pg | null = null;

/** Nothing may wait on the database for minutes (it happened to HQ on 15 Dec 2026): a query with no answer in this time
 *  fails, this process's connections are dropped, and the next ask starts on fresh ones. */
const QUERY_MS = 20_000;

function connect(): Pg {
  if (pg) return pg;
  const url = process.env.MEDIA_DATABASE_URL;
  if (!url) throw new Error("MEDIA_DATABASE_URL is not set");
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  pg = postgres(url, {
    prepare: false, // the pooler hands each transaction to any connection
    max: 3,
    idle_timeout: 20,
    connect_timeout: 10,
    ssl: local ? false : "require",
    types: { int8: { to: 20, from: [20], parse: Number, serialize: String } },
    onnotice: () => {},
  });
  return pg;
}

async function query<T>(run: (sql: Pg) => PromiseLike<T>): Promise<T> {
  const pool = connect();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(pool),
      new Promise<never>((_, no) => {
        timer = setTimeout(() => {
          if (pg === pool) pg = null;
          void pool.end({ timeout: 0 }).catch(() => {});
          no(new Error(`The database didn't answer in ${QUERY_MS / 1000} s`));
        }, QUERY_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Scripts that only look set MEDIA_READ_ONLY=1: then nothing in this process can write. */
function write<T>(run: (sql: Pg) => PromiseLike<T>): Promise<T> {
  if (process.env.MEDIA_READ_ONLY === "1") return Promise.reject(new Error("This script may only read Tradr Media"));
  return query(run);
}

/** Ends the connections, so a script can finish. */
export async function closeDb() {
  const pool = pg;
  pg = null;
  await pool?.end({ timeout: 5 });
}

// ---------- Documents ----------

export type Doc = { id: string; rev: number; body: string };
/** A change to one of the small lists: score = a time in ms, 0 = just a marker, null = off the list. */
export type Mark = { list: string; member: string; score: number | null };

// What this process already holds of each collection, so a full read asks only for what changed since.
const held = new Map<string, { v: number; docs: Map<string, Doc> }>();

export async function readDocs(coll: string): Promise<Doc[]> {
  const mine = held.get(coll);
  const known = mine?.v ?? 0;
  // One statement = one moment in time: the version and the documents always belong together.
  const rows = await query((sql) => sql<{ v: number; gone: number; id: string | null; rev: number; body: string }[]>`
    select c.v, c.gone, d.id, d.rev, d.body from colls c
    left join docs d on d.coll = c.coll and (d.ver > ${known} or c.gone > ${known} or c.v < ${known})
    where c.coll = ${coll}`);
  if (!rows.length) { held.delete(coll); return []; }
  const { v, gone } = rows[0];
  const changed = rows.filter((r) => r.id !== null).map((r) => ({ id: r.id!, rev: r.rev, body: r.body }));
  // Everything came back (first read, or something was deleted since): start again. Otherwise add what changed to a copy.
  const docs = !mine || gone > known || v < known ? new Map<string, Doc>() : new Map(mine.docs);
  for (const d of changed) docs.set(d.id, d);
  // Two reads at once: keep the newer.
  if (!((held.get(coll)?.v ?? 0) > v) || v < known) held.set(coll, { v, docs });
  return [...docs.values()];
}

export async function readDoc(coll: string, id: string): Promise<Doc | null> {
  const [d] = await query((sql) => sql<Doc[]>`select id, rev, body from docs where coll = ${coll} and id = ${id}`);
  return d ?? null;
}

/** The collection's version: goes up on every change. */
export async function versionOf(coll: string): Promise<number> {
  const [r] = await query((sql) => sql<{ v: number }[]>`select v from colls where coll = ${coll}`);
  return r?.v ?? 0;
}

/** Returns the new revision, or -1 when the stored revision isn't `rev` any more. */
export async function casDoc(coll: string, id: string, rev: number, body: string, marks: Mark[]): Promise<number> {
  const [r] = await write((sql) => sql<{ r: number }[]>`select cas(${coll}, ${id}, ${rev}, ${body}, ${JSON.stringify(marks)}::text::jsonb) as r`);
  return r.r;
}
export async function removeDoc(coll: string, id: string, marks: Mark[]) {
  await write((sql) => sql`select remove_doc(${coll}, ${id}, ${JSON.stringify(marks)}::text::jsonb)`);
}

// ---------- The small lists ----------

/** Members in order of score. Without a range: all of them. */
export async function marksIn(list: string, from = 0, until = Number.MAX_SAFE_INTEGER, limit = 100_000): Promise<{ member: string; score: number }[]> {
  return [...await query((sql) => sql<{ member: string; score: number }[]>`
    select member, score from marks where list = ${list} and score between ${Math.trunc(from)} and ${Math.trunc(until)} order by score, member limit ${limit}`)];
}
export async function syncMark(coll: string, id: string, rev: number, list: string, on: boolean) {
  await write((sql) => sql`select sync_mark(${coll}, ${id}, ${rev}, ${list}, ${on})`);
}

// ---------- Single values ----------

export const vals = {
  async get(k: string): Promise<string | null> {
    const [r] = await query((sql) => sql<{ v: string }[]>`select v from vals where k = ${k} and (exp is null or exp > now())`);
    return r?.v ?? null;
  },
  /** nx: only when it isn't there; ex: seconds it lasts. Returns whether it was written. */
  async set(k: string, v: string, o: { nx?: boolean; ex?: number } = {}): Promise<boolean> {
    const [r] = await write((sql) => sql<{ ok: boolean }[]>`select set_val(${k}, ${v}, ${o.nx ?? false}, ${o.ex ?? null}::integer) as ok`);
    return r.ok;
  },
  async del(k: string) {
    await write((sql) => sql`delete from vals where k = ${k}`);
  },
  /** Reads and removes in one go: only one caller gets it. */
  async take(k: string): Promise<string | null> {
    const [r] = await write((sql) => sql<{ v: string; live: boolean }[]>`delete from vals where k = ${k} returning v, (exp is null or exp > now()) as live`);
    return r?.live ? r.v : null;
  },
  /** Adds one and (with ex) starts its time again. */
  async add(k: string, ex?: number): Promise<number> {
    const [r] = await write((sql) => sql<{ n: number }[]>`select add_one(${k}, ${ex ?? null}::integer) as n`);
    return r.n;
  },
  /** Clears out values whose time has ended. */
  async sweep() {
    await write((sql) => sql`delete from vals where exp < now() - interval '1 day'`);
  },
};

// ---------- Followers per day ----------

export async function fieldsOf(name: string): Promise<Record<string, string>> {
  const rows = await query((sql) => sql<{ field: string; v: string }[]>`select field, v from fields where name = ${name} order by field`);
  return Object.fromEntries(rows.map((r) => [r.field, r.v]));
}
export async function setField(name: string, field: string, v: string) {
  await write((sql) => sql`insert into fields (name, field, v) values (${name}, ${field}, ${v}) on conflict (name, field) do update set v = excluded.v`);
}
