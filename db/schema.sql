-- Tradr Media's storage (#631, 29 Dec 2026): moved from Upstash Redis to the Supabase project we already pay for,
-- in a schema of its own (tradr_media) owned by a login of its own (media_app). Nothing here touches the app's tables.
-- Safe to run again. Run as media_app (search_path = tradr_media).

-- One row per document. `ver` is the collection's version at this document's last change, so a reader that already
-- holds version N asks only for what changed after N.
create table if not exists docs (
  coll text not null, id text not null, rev integer not null, ver bigint not null default 0, body text not null,
  updated_at timestamptz not null default now(),
  primary key (coll, id)
);
create index if not exists docs_ver on docs (coll, ver);

-- v: goes up on every change. gone: the version of the last deletion (a reader older than that reads everything again).
create table if not exists colls (coll text primary key, v bigint not null, gone bigint not null default 0);

-- Small lists the Mac's poster and the scheduler read: planned times (score = ms) and queued markers (score 0).
create table if not exists marks (list text not null, member text not null, score bigint not null default 0, primary key (list, member));
create index if not exists marks_score on marks (list, score);

-- Single values (password hash, counters, once-only keys), some with an end time.
create table if not exists vals (k text primary key, v text not null, exp timestamptz);

-- Followers per day: name = language, field = date.
create table if not exists fields (name text not null, field text not null, v text not null, primary key (name, field));

-- The row lock on colls makes versions commit in order: whoever sees version N sees every change up to N.
create or replace function bump(p_coll text, p_gone boolean) returns bigint language sql as $$
  insert into colls as c (coll, v, gone) values (p_coll, 1, case when p_gone then 1 else 0 end)
  on conflict (coll) do update set v = c.v + 1, gone = case when p_gone then c.v + 1 else c.gone end
  returning v
$$;
create or replace function docs_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then perform bump(old.coll, true); return old; end if;
  new.ver := bump(new.coll, false); new.updated_at := now();
  return new;
end $$;
drop trigger if exists docs_touch on docs;
create trigger docs_touch before insert or update or delete on docs for each row execute function docs_touch();

-- Compare-and-set: writes only when the stored revision is the one the writer read (0 = not there yet), and moves the
-- small lists in the same transaction. p_marks: [{list, member, score|null}], null = take it off the list.
-- Returns the new revision, or -1 when someone else changed the document first.
create or replace function cas(p_coll text, p_id text, p_rev integer, p_body text, p_marks jsonb) returns integer language plpgsql as $$
declare r integer;
begin
  if p_rev = 0 then
    insert into docs as d (coll, id, rev, body) values (p_coll, p_id, 1, p_body)
    on conflict (coll, id) do update set body = excluded.body, rev = 1 where d.rev = 0
    returning rev into r;
  else
    update docs set body = p_body, rev = rev + 1 where coll = p_coll and id = p_id and rev = p_rev returning rev into r;
  end if;
  if r is null then return -1; end if;
  perform set_marks(p_marks);
  return r;
end $$;

create or replace function set_marks(p_marks jsonb) returns void language sql as $$
  delete from marks m using jsonb_to_recordset(p_marks) as x(list text, member text, score bigint)
    where m.list = x.list and m.member = x.member and x.score is null;
  insert into marks (list, member, score)
    select x.list, x.member, x.score from jsonb_to_recordset(p_marks) as x(list text, member text, score bigint) where x.score is not null
    on conflict (list, member) do update set score = excluded.score;
$$;

create or replace function remove_doc(p_coll text, p_id text, p_marks jsonb) returns void language sql as $$
  delete from docs where coll = p_coll and id = p_id;
  select set_marks(p_marks);
$$;

-- Sets one draft's queued marker to what a full read saw, only if the draft hasn't changed since. p_rev 0 = it is gone.
create or replace function sync_mark(p_coll text, p_id text, p_rev integer, p_list text, p_on boolean) returns boolean language plpgsql as $$
begin
  perform 1 from docs where coll = p_coll and id = p_id and rev = p_rev for update;
  if not found and not (p_rev = 0 and not exists (select 1 from docs where coll = p_coll and id = p_id)) then return false; end if;
  perform set_marks(jsonb_build_array(jsonb_build_object('list', p_list, 'member', p_id, 'score', case when p_on then 0 end)));
  return true;
end $$;

-- Adds one to a counter; a new or ended counter starts at 1. p_ex null = no end time.
create or replace function add_one(p_k text, p_ex integer) returns bigint language sql as $$
  insert into vals as t (k, v, exp) values (p_k, '1', now() + make_interval(secs => p_ex))
  on conflict (k) do update set
    v = case when t.exp <= now() then '1' else (t.v::bigint + 1)::text end,
    exp = now() + make_interval(secs => p_ex)
  returning v::bigint
$$;

-- p_nx: only when it isn't there (or has ended). Returns whether it was written.
create or replace function set_val(p_k text, p_v text, p_nx boolean, p_ex integer) returns boolean language sql as $$
  with w as (
    insert into vals as t (k, v, exp) values (p_k, p_v, now() + make_interval(secs => p_ex))
    on conflict (k) do update set v = excluded.v, exp = excluded.exp where not p_nx or t.exp <= now()
    returning 1)
  select exists (select 1 from w)
$$;
