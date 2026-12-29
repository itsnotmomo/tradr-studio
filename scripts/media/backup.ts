// A full copy of Tradr Media's content on the Mac, every day (#631, 29 Dec 2026): so nothing ever hangs on one provider again.
//   npx tsx --env-file=.env.local --conditions=react-server scripts/media/backup.ts             write today's copy
//   ... backup.ts restore <file>   puts back what is missing; never overwrites or removes anything
// launchd (me.tradr.media-backup, scripts/media/backup.plist) runs it at 07:30 from ~/TradrLive/media.
// Copies: ~/Library/Application Support/TradrMediaBackups/<day>.json.gz (about 0.4 MB, readable only by this user, none is
// ever deleted). Pictures and videos are in Vercel Blob; the copy holds their links. A failed run leaves Sara a note in HQ.
import { gunzipSync, gzipSync } from "node:zlib";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { noteSara } from "../news/office-note";

const DIR = process.env.MEDIA_BACKUP_DIR || path.join(os.homedir(), "Library/Application Support/TradrMediaBackups");
const TABLES = { docs: "coll, id, rev, body", marks: "list, member, score", vals: "k, v, exp", fields: "name, field, v" } as const;
type Copy = { at: string } & Record<keyof typeof TABLES, Record<string, unknown>[]>;
const url = process.env.MEDIA_DATABASE_URL ?? "";
const sql = postgres(url, { prepare: false, max: 1, connect_timeout: 15, ssl: /@(localhost|127\.0\.0\.1)[:/]/.test(url) ? false : "require", onnotice: () => {} });
const count = (c: Copy) => (Object.keys(TABLES) as (keyof typeof TABLES)[]).map((t) => `${t} ${c[t].length}`).join(", ");
const open = (file: string): Copy => JSON.parse(gunzipSync(readFileSync(file)).toString());

async function backup() {
  // One read-only transaction = one moment in time.
  const c = await sql.begin("isolation level repeatable read read only", async (tx) => {
    const out = { at: new Date().toISOString() } as Copy;
    for (const t of Object.keys(TABLES) as (keyof typeof TABLES)[]) out[t] = [...await tx.unsafe(`select ${TABLES[t]} from ${t}`)];
    return out;
  });
  if (!c.docs.length) throw new Error("the database has no documents: no copy written");
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const file = path.join(DIR, `${new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date())}.json.gz`);
  writeFileSync(`${file}.new`, gzipSync(JSON.stringify(c)), { mode: 0o600 });
  if (count(open(`${file}.new`)) !== count(c)) throw new Error("the copy doesn't read back");
  renameSync(`${file}.new`, file);
  console.log(new Date().toLocaleString("sv-SE"), "saved", count(c), file);
}

async function restore(file: string) {
  const c = open(file);
  for (const t of Object.keys(TABLES) as (keyof typeof TABLES)[]) {
    let put = 0;
    for (let i = 0; i < c[t].length; i += 60) {
      const part = JSON.stringify(c[t].slice(i, i + 60));
      put += (await sql.unsafe(`insert into ${t} (${TABLES[t]}) select ${TABLES[t]} from jsonb_populate_recordset(null::${t}, $1::text::jsonb) on conflict do nothing`, [part])).count;
    }
    console.log(`${t}: ${put} put back of ${c[t].length} in the copy`);
  }
}

(async () => {
  if (!url) throw new Error("MEDIA_DATABASE_URL is not set");
  if (process.argv[2] === "restore") await restore(process.argv[3]);
  else await backup();
})().catch(async (e) => {
  console.error(new Date().toLocaleString("sv-SE"), "failed:", (e as Error).message);
  process.exitCode = 1;
  if (process.argv[2] !== "restore") await noteSara("Tradr Media backup failed", `Today's copy of Tradr Media wasn't saved on the Mac: ${(e as Error).message}. Log: ~/Library/Logs/tradr-media-backup.log`);
}).finally(() => sql.end({ timeout: 5 }));
