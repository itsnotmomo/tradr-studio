# Tradr Media (Tradr Studio)

## Tradr Media v3 (#432, 4 Dec 2026): a showroom plus scheduling

All creation and changes happen in Tradr HQ, where Mohamed talks with Sara. Tradr Media shows everything clearly,
schedules posts and reels, and keeps track of what went out. Nothing is edited here.

- **Pages → channels → a gallery per content type** (`src/lib/hub.ts` is the one place that lists them):
  `tradr__app` (Instagram: Stories · Posts · Reels · Highlights), `range.fx` (Instagram, plus Telegram: Group posts ·
  Bot · DMs), `tradr markets` (Instagram), `newsletter` (Monday Brief · Thursday email). URLs: `/tradr-app/reels`,
  `/range-fx/group`, `/tradr-markets/posts`, `/newsletter/monday`. Tradr Markets' handle is one line in `hub.ts`.
- **Three states only:** Draft · Scheduled · Posted. Posted = Mohamed marked it, or the poster posted it. Tradr Media never
  reads Instagram, Telegram or Resend to check.
- **Where things live:** reels and carousels are the news drafts (`news` hash) as before, so the poster
  (`me.tradr.media-poster`) and every scheduled reel are untouched. A draft's gallery is its `home` page, else: a reel →
  tradr__app; a carousel → tradr__app if it was posted or scheduled there, otherwise tradr markets (the old news drafts).
  Stories, highlights, Telegram posts and emails are **items** (`items` hash, `src/lib/items.ts`), scheduled and marked by
  hand (`/api/items/<id>`). Posts are scheduled with the same sheet and `plan` as reels (the poster hands them to
  Instagram's scheduler 2 h before; pages not set up show "post it by hand").
- **Inspiration:** the Inspo archive, sorted into pages by account (`INSPO_ACCOUNT_PAGE` in `hub.ts`) and into types by
  format. The three buttons save a **request** (`requests` hash).
- **Taste:** Mohamed's rules per content type, read only, in `src/lib/taste.ts`.
- Old URLs (`/reels`, `/schedule`, `/instagram`, `/news`, `/x`, `/style`, `/more`) redirect to their gallery; `?id=` opens the item.

### Reading requests (Sara)

```sh
npx tsx --env-file=.env.local --conditions=react-server scripts/media/requests.ts          # open requests
npx tsx --env-file=.env.local --conditions=react-server scripts/media/requests.ts json     # the same, as JSON
npx tsx --env-file=.env.local --conditions=react-server scripts/media/requests.ts done <id>  # mark one done
```

Each request has: `mode` (exact / changes / own), `note`, `page`, `type`, `status`, and `ref` (the inspiration item:
Instagram link, account, description, image). Signed in, the same list is `GET /api/requests?status=open`.

### Adding content (Sara, from HQ)

New items: `createItem` in `src/lib/server/store.ts` (see `scripts/media/import-432.ts` for the shape: page, type, title,
text, media on Vercel Blob, state). New reels and carousels: as before (`scripts/news/desk.ts`), with `home` set to the page id.

Private Instagram content platform for Tradr's English Instagram account, @tradr__app.
One user, one email. Every post is a carousel, ending with the Tradr slide.
Live at https://tradr-studio.vercel.app (the old tradr-tape.vercel.app redirects there).

## Slots

Each day has a Morning and an Afternoon slot; a post sits in one. It publishes at the account's local time
(default 12:00/18:00 Asia/Makassar, editable in Settings). A post stores only its day + slot; the UTC publish time is
resolved with the account's zone when it's scheduled and again when the scheduler claims it (`src/lib/slots.ts`), so DST
shifts are always applied. One post per slot per day.

## Inspo

Added by hand only (screenshots, optional link/@account/notes/tags). Nothing is fetched from Meta. The Plan tab holds
planned ideas with slide text per language and their reference posts; the Notes tab keeps the archive write-ups.

## Stack

- **Next.js 16** (App Router) on **Vercel** (Hobby). `src/proxy.ts` blocks everything without a valid session.
- **Supabase Postgres** for all data (since 29 Dec 2026, #631; before that Upstash Redis): the Tradr project's own schema
  `tradr_media`, reached only with its own login `media_app`, which can read nothing of the app's. Tables and functions:
  `db/schema.sql`. Documents are JSON, one row each; every write is a compare-and-set (`src/lib/server/store.ts`), and two
  small lists (`due`, `inflight`) drive the scheduler. A full read asks only for what changed since the last one.
  Tests: `src/lib/server/db.test.ts`, against a throwaway local Postgres.
- **Daily copy on the Mac**: `scripts/media/backup.ts` (launchd, 07:30), with `restore <file>`; it never overwrites.
- **Vercel Blob** (public store) for images. Meta must be able to fetch slide URLs at publish time.
- **Scheduler**: `GET /api/cron/tick` with `Authorization: Bearer $CRON_SECRET`, called every minute by cron-job.org and
  daily by Vercel Cron (`vercel.json`) as a backstop. It publishes due posts, recovers interrupted attempts, refreshes numbers,
  snapshots followers and writes a nightly JSON backup to Blob.
- **Meta**: Instagram API with Facebook Login, Graph API v26.0 (`src/lib/server/meta/`), for publishing and insights only.
  Page tokens don't expire.

## Environment

| Variable | What |
|---|---|
| `MEDIA_DATABASE_URL` | Tradr Media's own login to Supabase (transaction pooler, port 6543) |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob (set by the store) |
| `STUDIO_SECRET` | Signs sessions and encrypts Meta tokens. Changing it signs everyone out and requires reconnecting Meta. |
| `ALLOWED_EMAIL` | The only email that can sign in |
| `CRON_SECRET` | Bearer secret for `/api/cron/tick` |
| `META_APP_ID`, `META_APP_SECRET` | Meta app (Settings → Basic) |
| `META_LOGIN_CONFIG_ID` | Optional. Facebook Login for Business configuration id; otherwise scopes are requested directly |
| `APP_URL` | Optional. Public origin for OAuth redirects if it differs from the request origin |

Local: `vercel env pull .env.local && npm run dev`. Note that development uses the same database as production.

## Scripts

```sh
npx tsx --env-file=.env.local --conditions=react-server scripts/set-password.ts '<new password>'
npx tsx --env-file=.env.local --conditions=react-server scripts/import-posts.ts "<folder>"
npx tsx --env-file=.env.local --conditions=react-server scripts/import-inspo.ts inspo-seed.md
npx tsx --env-file=.env.local --conditions=react-server scripts/migrate-slots.ts
```
