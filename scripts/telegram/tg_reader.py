#!/usr/bin/env python3
"""
Tradr #499 Telegram reader: READ-ONLY.

It can read a public channel's posts, its subscriber count, our own channel's
broadcast stats, and search public channels by keyword. It cannot send, edit,
delete, forward, react, vote or change anything: every request to Telegram goes
through an allow-list (ALLOWED below) and anything else is refused before it
leaves the Mac. Joining a public channel is the only non-read call, and only
with --allow-join.

Credentials: ~/.config/tradr/telegram-499.env (TG_API_ID, TG_API_HASH, TG_PHONE,
TG_CHANNEL, optional TG_2FA). Session file next to it. Nothing secret is ever
printed or written anywhere else.

Usage (from this folder):
  .venv/bin/python tg_reader.py login-start
  .venv/bin/python tg_reader.py login-finish <code>
  .venv/bin/python tg_reader.py whoami
  .venv/bin/python tg_reader.py info <channel>
  .venv/bin/python tg_reader.py history <channel> [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--out FILE]
  .venv/bin/python tg_reader.py stats [<channel>] [--out FILE]     (default: TG_CHANNEL)
  .venv/bin/python tg_reader.py search <keyword> [--limit N] [--out FILE]
  .venv/bin/python tg_reader.py join <channel> --allow-join
  .venv/bin/python tg_reader.py selftest                         (offline: proves the guard)
"""
import argparse
import asyncio
import json
import os
import random
import stat
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

from telethon import TelegramClient, errors, functions, types
from telethon.tl.tlobject import TLRequest

CONF_DIR = Path.home() / ".config" / "tradr"
ENV_FILE = CONF_DIR / "telegram-499.env"
SESSION = CONF_DIR / "telegram-499"          # Telethon adds ".session"
LOGIN_STATE = CONF_DIR / "telegram-499.login.json"

# Every request this tool may send. Anything else raises before it is sent.
ALLOWED = {
    # login
    "SendCodeRequest", "SignInRequest", "GetPasswordRequest", "CheckPasswordRequest",
    # connection housekeeping Telethon does by itself
    "GetConfigRequest", "GetNearestDcRequest", "GetStateRequest",
    "ExportAuthorizationRequest", "ImportAuthorizationRequest",
    # reading
    "GetUsersRequest", "ResolveUsernameRequest", "GetChannelsRequest",
    "GetFullChannelRequest", "GetHistoryRequest", "GetMessagesRequest",
    "SearchRequest",                    # contacts.Search: public channels by keyword
    "GetBroadcastStatsRequest", "LoadAsyncGraphRequest",
}
JOIN = "JoinChannelRequest"             # only with --allow-join

# Gentle reading
PAGE = 100                 # posts per history request
PAGE_PAUSE = (1.5, 3.0)    # seconds between history requests
FLOOD_AUTO_SLEEP = 600     # Telethon sleeps by itself on flood waits up to this


class GuardedClient(TelegramClient):
    allow_join = False

    async def _call(self, sender, request, ordered=False, flood_sleep_threshold=None):
        reqs = request if isinstance(request, (list, tuple)) else [request]
        for r in reqs:
            name = type(r).__name__
            if name == JOIN and self.allow_join:
                continue
            if name not in ALLOWED:
                raise PermissionError(f"read-only guard: refused {name}")
        return await super()._call(sender, request, ordered=ordered,
                                   flood_sleep_threshold=flood_sleep_threshold)


def load_env():
    if not ENV_FILE.exists():
        sys.exit(f"Missing {ENV_FILE}")
    env = {}
    for line in ENV_FILE.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
    for k in ("TG_API_ID", "TG_API_HASH", "TG_PHONE"):
        if not env.get(k):
            sys.exit(f"{k} missing in {ENV_FILE}")
    return env


def private(path: Path):
    if path.exists():
        os.chmod(path, stat.S_IRUSR | stat.S_IWUSR)


def make_client(env, allow_join=False):
    CONF_DIR.mkdir(parents=True, exist_ok=True)
    c = GuardedClient(str(SESSION), int(env["TG_API_ID"]), env["TG_API_HASH"],
                      receive_updates=False, flood_sleep_threshold=FLOOD_AUTO_SLEEP,
                      device_model="Tradr reader", app_version="499")
    c.allow_join = allow_join
    return c


async def call_gently(fn, *a, **kw):
    """Run a request; on a long flood wait, sleep it out once and retry. Never work around it."""
    for attempt in range(3):
        try:
            return await fn(*a, **kw)
        except errors.FloodWaitError as e:
            wait = e.seconds + 5
            print(f"Flood wait {e.seconds}s from Telegram: sleeping {wait}s", file=sys.stderr)
            await asyncio.sleep(wait)
    raise RuntimeError("Telegram kept asking us to wait: stopped.")


def iso(d):
    return d.astimezone(timezone.utc).isoformat() if d else None


def write_out(data, out):
    text = json.dumps(data, ensure_ascii=False, indent=1, default=str)
    if out:
        p = Path(out).expanduser()
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
        print(f"Saved {p}")
    else:
        print(text)


def media_type(m):
    if m.media is None:
        return None
    if m.poll:
        return "poll"
    if m.photo:
        return "photo"
    if m.video_note:
        return "video_note"
    if m.voice:
        return "voice"
    if m.gif:
        return "gif"
    if m.video:
        return "video"
    if m.audio:
        return "audio"
    if m.sticker:
        return "sticker"
    if m.document:
        return "document"
    if isinstance(m.media, types.MessageMediaWebPage):
        return "link_preview"
    return type(m.media).__name__


def reactions(m):
    # Channel-level counts only. recent_reactions (who reacted) is deliberately ignored.
    out, total = [], 0
    if m.reactions and m.reactions.results:
        for rc in m.reactions.results:
            r = rc.reaction
            key = getattr(r, "emoticon", None) or (
                f"custom:{r.document_id}" if hasattr(r, "document_id") else ("paid" if isinstance(r, types.ReactionPaid) else type(r).__name__))
            out.append({"r": key, "n": rc.count})
            total += rc.count
    return out, total


def post_row(m):
    rx, rx_total = reactions(m)
    text = m.message or ""
    row = {
        "id": m.id,
        "date": iso(m.date),
        "edited": iso(m.edit_date),
        "text": text,
        "length": len(text),
        "views": m.views,
        "forwards": m.forwards,
        "replies": m.replies.replies if m.replies else None,
        "reactions": rx,
        "reactions_total": rx_total,
        "media": media_type(m),
        "album": m.grouped_id,
        "pinned": bool(m.pinned),
        "forwarded_from_channel": bool(m.fwd_from),
        "has_link": bool(m.entities and any(isinstance(e, (types.MessageEntityUrl, types.MessageEntityTextUrl)) for e in m.entities)),
        "buttons": bool(m.reply_markup),
    }
    if m.poll:
        p = m.poll.poll
        row["poll"] = {
            "question": getattr(p.question, "text", p.question),
            "options": [getattr(a.text, "text", a.text) for a in p.answers],
            "voters": m.poll.results.total_voters if m.poll.results else None,
        }
    return row


async def channel_info(client, ch):
    ent = await call_gently(client.get_entity, ch)
    full = await call_gently(client, functions.channels.GetFullChannelRequest(ent))
    fc = full.full_chat
    return ent, {
        "id": ent.id,
        "username": getattr(ent, "username", None),
        "title": getattr(ent, "title", None),
        "broadcast": bool(getattr(ent, "broadcast", False)),
        "megagroup": bool(getattr(ent, "megagroup", False)),
        "subscribers": fc.participants_count,
        "about": fc.about,
        "created": iso(getattr(ent, "date", None)),
        "can_view_stats": bool(getattr(fc, "can_view_stats", False)),
        "stats_dc": getattr(fc, "stats_dc", None),
        "read_at": iso(datetime.now(timezone.utc)),
    }


def need_login(client):
    async def check():
        if not await client.is_user_authorized():
            sys.exit("Not logged in: run login-start, then login-finish <code>.")
    return check()


async def cmd_login_start(env, args):
    client = make_client(env)
    await client.connect()
    try:
        if await client.is_user_authorized():
            print("Already logged in.")
            return
        sent = await call_gently(client.send_code_request, env["TG_PHONE"])
        LOGIN_STATE.write_text(json.dumps({"hash": sent.phone_code_hash, "at": iso(datetime.now(timezone.utc))}))
        private(LOGIN_STATE)
        print(f"Code requested (sent via {type(sent.type).__name__}). Next: login-finish <code>")
    finally:
        await client.disconnect()
        private(Path(str(SESSION) + ".session"))


async def cmd_login_finish(env, args):
    if not LOGIN_STATE.exists():
        sys.exit("No pending login: run login-start first.")
    h = json.loads(LOGIN_STATE.read_text())["hash"]
    client = make_client(env)
    await client.connect()
    try:
        try:
            await client.sign_in(phone=env["TG_PHONE"], code=args.code.strip(), phone_code_hash=h)
        except errors.SessionPasswordNeededError:
            if not env.get("TG_2FA"):
                sys.exit("This account has a 2FA password: add TG_2FA to the env file, then run login-finish again with the same code.")
            await client.sign_in(password=env["TG_2FA"])
        me = await client.get_me()
        LOGIN_STATE.unlink(missing_ok=True)
        print(f"Logged in as user id {me.id}.")
    finally:
        await client.disconnect()
        private(Path(str(SESSION) + ".session"))


async def with_client(env, fn, allow_join=False):
    client = make_client(env, allow_join)
    await client.connect()
    try:
        await need_login(client)
        return await fn(client)
    finally:
        await client.disconnect()


def day(s, end=False):
    d = datetime.strptime(s, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    return d + timedelta(days=1) if end else d


async def cmd_whoami(env, args):
    async def go(c):
        me = await c.get_me()
        print(f"Logged in: user id {me.id}" + (f", @{me.username}" if me.username else ""))
    await with_client(env, go)


async def cmd_info(env, args):
    async def go(c):
        _, info = await channel_info(c, args.channel)
        write_out(info, args.out)
    await with_client(env, go)


async def cmd_history(env, args):
    since = day(args.since) if args.since else None
    until = day(args.until, end=True) if args.until else None

    async def go(c):
        ent, info = await channel_info(c, args.channel)
        posts, offset_id = [], 0
        while True:
            batch = await call_gently(c.get_messages, ent, limit=PAGE, offset_id=offset_id,
                                      offset_date=until if not offset_id else None)
            if not batch:
                break
            stop = False
            for m in batch:
                if since and m.date < since:
                    stop = True
                    break
                if isinstance(m, types.MessageService):
                    continue
                posts.append(post_row(m))
            offset_id = batch[-1].id
            print(f"  {info.get('username') or info['id']}: {len(posts)} posts (back to {batch[-1].date:%Y-%m-%d})", file=sys.stderr)
            if stop or len(batch) < PAGE:
                break
            await asyncio.sleep(random.uniform(*PAGE_PAUSE))
        write_out({"channel": info, "since": args.since, "until": args.until,
                   "count": len(posts), "posts": posts}, args.out)
    await with_client(env, go)


def graph(g):
    if isinstance(g, types.StatsGraph):
        try:
            return json.loads(g.json.data)
        except Exception:
            return g.json.data
    if isinstance(g, types.StatsGraphError):
        return {"error": g.error}
    return None


async def cmd_stats(env, args):
    ch = args.channel or env.get("TG_CHANNEL")
    if not ch:
        sys.exit("No channel given and TG_CHANNEL is empty.")

    async def go(c):
        ent, info = await channel_info(c, ch)
        if not info["can_view_stats"]:
            write_out({"channel": info, "stats": None,
                       "note": "This account cannot see the channel's stats (needs admin rights, and Telegram only offers stats to bigger channels)."}, args.out)
            return
        s = await call_gently(c.get_stats, ent)
        out = {"channel": info, "period": [iso(s.period.min_date), iso(s.period.max_date)]}
        for k in ("followers", "views_per_post", "shares_per_post", "reactions_per_post",
                  "views_per_story", "shares_per_story", "reactions_per_story", "enabled_notifications"):
            v = getattr(s, k, None)
            if v is None:
                continue
            out[k] = v.to_dict() if hasattr(v, "to_dict") else v
        for k in ("growth_graph", "followers_graph", "mute_graph", "top_hours_graph",
                  "interactions_graph", "iv_interactions_graph", "views_by_source_graph",
                  "new_followers_by_source_graph", "languages_graph", "reactions_by_emotion_graph",
                  "story_interactions_graph", "story_reactions_by_emotion_graph"):
            g = getattr(s, k, None)
            if g is None:
                continue
            if isinstance(g, types.StatsGraphAsync):
                await asyncio.sleep(random.uniform(*PAGE_PAUSE))
                g = await call_gently(c, functions.stats.LoadAsyncGraphRequest(token=g.token))
            out[k] = graph(g)
        out["recent_posts_interactions"] = [
            {"msg_id": getattr(r, "msg_id", None), "views": getattr(r, "views", None),
             "forwards": getattr(r, "forwards", None), "reactions": getattr(r, "reactions", None)}
            for r in (getattr(s, "recent_posts_interactions", None) or [])]
        write_out(out, args.out)
    await with_client(env, go)


async def cmd_search(env, args):
    async def go(c):
        res = await call_gently(c, functions.contacts.SearchRequest(q=args.keyword, limit=args.limit))
        rows = []
        for ch in res.chats:
            if not isinstance(ch, types.Channel):
                continue
            rows.append({"id": ch.id, "username": ch.username, "title": ch.title,
                         "broadcast": bool(ch.broadcast), "megagroup": bool(ch.megagroup),
                         "subscribers": ch.participants_count, "verified": bool(ch.verified),
                         "scam": bool(ch.scam), "fake": bool(ch.fake)})
        write_out({"keyword": args.keyword, "count": len(rows), "channels": rows}, args.out)
    await with_client(env, go)


async def cmd_join(env, args):
    if not args.allow_join:
        sys.exit("Joining needs --allow-join (public channels only, and only if it can't be read otherwise).")

    async def go(c):
        ent = await call_gently(c.get_entity, args.channel)
        if not getattr(ent, "username", None):
            sys.exit("Refused: not a public channel.")
        await call_gently(c, functions.channels.JoinChannelRequest(ent))
        print(f"Joined public channel @{ent.username}")
    await with_client(env, go, allow_join=True)


async def cmd_selftest(env, args):
    """Offline: proves the guard refuses writes. Nothing is sent: the guard raises first."""
    from telethon.sessions import StringSession
    c = GuardedClient(StringSession(), 1, "0" * 32, receive_updates=False)
    banned = [
        functions.messages.SendMessageRequest(peer=types.InputPeerSelf(), message="x"),
        functions.messages.EditMessageRequest(peer=types.InputPeerSelf(), id=1),
        functions.messages.DeleteMessagesRequest(id=[1]),
        functions.channels.DeleteMessagesRequest(channel=types.InputChannelEmpty(), id=[1]),
        functions.messages.ForwardMessagesRequest(from_peer=types.InputPeerSelf(), id=[1], to_peer=types.InputPeerSelf()),
        functions.messages.SendReactionRequest(peer=types.InputPeerSelf(), msg_id=1),
        functions.messages.SendVoteRequest(peer=types.InputPeerSelf(), msg_id=1, options=[b"0"]),
        functions.channels.EditAdminRequest(channel=types.InputChannelEmpty(), user_id=types.InputUserSelf(),
                                            admin_rights=types.ChatAdminRights(), rank=""),
        functions.channels.EditTitleRequest(channel=types.InputChannelEmpty(), title="x"),
        functions.channels.JoinChannelRequest(channel=types.InputChannelEmpty()),
        functions.channels.LeaveChannelRequest(channel=types.InputChannelEmpty()),
        functions.messages.SendMediaRequest(peer=types.InputPeerSelf(), media=types.InputMediaEmpty(), message="x"),
    ]
    ok = True
    for r in banned:
        try:
            await c._call(None, r)
            print(f"FAIL: {type(r).__name__} was not refused"); ok = False
        except PermissionError:
            print(f"refused: {type(r).__name__}")
    print("SELFTEST", "PASS" if ok else "FAIL")
    sys.exit(0 if ok else 1)


def main():
    ap = argparse.ArgumentParser(description="Tradr #499 read-only Telegram reader")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("login-start")
    p = sub.add_parser("login-finish"); p.add_argument("code")
    sub.add_parser("whoami")
    sub.add_parser("selftest")
    p = sub.add_parser("info"); p.add_argument("channel"); p.add_argument("--out")
    p = sub.add_parser("history"); p.add_argument("channel"); p.add_argument("--since"); p.add_argument("--until"); p.add_argument("--out")
    p = sub.add_parser("stats"); p.add_argument("channel", nargs="?"); p.add_argument("--out")
    p = sub.add_parser("search"); p.add_argument("keyword"); p.add_argument("--limit", type=int, default=50); p.add_argument("--out")
    p = sub.add_parser("join"); p.add_argument("channel"); p.add_argument("--allow-join", action="store_true")
    args = ap.parse_args()

    env = load_env() if args.cmd != "selftest" else {}
    fn = {"login-start": cmd_login_start, "login-finish": cmd_login_finish, "whoami": cmd_whoami,
          "info": cmd_info, "history": cmd_history, "stats": cmd_stats, "search": cmd_search,
          "join": cmd_join, "selftest": cmd_selftest}[args.cmd]
    asyncio.run(fn(env, args))


if __name__ == "__main__":
    main()
