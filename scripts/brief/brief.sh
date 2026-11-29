#!/bin/zsh
# The Monday brief, automatic (29 Nov 2026). Every Sunday at 21:00 Rome, launchd (me.tradr.monday-brief) runs the
# monday-brief playbook in headless Claude Code: it researches the week (Mon–Sun), writes newsletters/<Monday>-weekly-brief/
# (content.json, sources.md) and builds the email with scripts/brief/build.py from last week's brief, so the layout stays
# identical. Then THIS script (not Claude) makes it a DRAFT broadcast in Resend, named "Monday Brief · <date> · send 10:00",
# parked on "Staging test: newsletter". Nothing is ever sent or scheduled: Mohamed sets All contacts and sends it himself.
# Win or lose, it leaves Sara a note in Tradr HQ (scripts/news/office-note.ts), and she tells Mohamed.
#
#   brief.sh run       what launchd calls: Sunday 21:00, at login/boot and every 15 min. Runs the latest Sunday-21:00 slot
#                      if it is before Monday 08:00 Rome, no draft was made for it yet and it was tried < 2 times
#                      (so: catch-up once the Mac wakes, and one retry after a failure). Otherwise exits quietly.
#   brief.sh now [--test]   run right away for the latest slot (--test: folder newsletters/test-<date>-weekly-brief and a
#                      draft named "TEST Monday Brief …", which `resend-draft.py delete-test <id>` can remove)
#   brief.sh preview   print what a run would do now (slot, folders, the prompt, the Resend draft). Touches nothing.
#   brief.sh pause | resume | status
set -u
REPO=/Users/mohamedharchi/Desktop/tradrig
STATE=$REPO/.news/brief
LOGDIR=$HOME/Library/Logs/tradr-monday-brief
PAUSE=$STATE/paused
LOCK=$STATE/lock
PLAYBOOK="/Users/mohamedharchi/Desktop/Tradr HQ/office/skills/media/skills/monday-brief/SKILL.md"
VOICE=/Users/mohamedharchi/Desktop/Tradr/tradr/docs/claude/07-voice-and-copy.md
MAX_SECONDS=$((60 * 60))
export PATH="$HOME/.local/bin:$HOME/.nvm/versions/node/v20.19.5/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
mkdir -p "$STATE" "$LOGDIR"
# The same long-lived sign-in as the news scout (`claude setup-token`), kept outside the repo.
[[ -f $HOME/.config/tradr/claude-token ]] && export CLAUDE_CODE_OAUTH_TOKEN="$(<$HOME/.config/tradr/claude-token)"
cd "$REPO" || exit 1

say() { print -r -- "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOGDIR/brief.log"; }

# note_sara <title> <summary> [where]: through scripts/news/office-note.ts. NOTE_DRY=1 prints it instead.
note_sara() {
  local f=$(mktemp -t brief-note) rc
  NOTE_TITLE="$1" NOTE_SUMMARY="$2" NOTE_WHERE="${3:-}" npx tsx -e '
    import { noteSara } from "./scripts/news/office-note.ts";
    noteSara(process.env.NOTE_TITLE!, process.env.NOTE_SUMMARY!, process.env.NOTE_WHERE || undefined)
      .then((r) => { console.log(r.out); process.exit(r.ok ? 0 : 1); });' >"$f" 2>&1
  rc=$?
  if [[ -n ${NOTE_DRY:-} ]]; then cat "$f"; elif (( rc == 0 )); then say "note to Sara: left ($1)"; else say "note to Sara failed (exit $rc): ${$(tr '\n' ' ' <"$f")[1,300]}"; fi
  rm -f "$f"; return 0
}

# The slot: the latest Sunday 21:00 Rome at or before now, valid until Monday 08:00 Rome.
# Sets SLOT_S, DEADLINE_S, MONDAY (YYYY-MM-DD), MON_LABEL ("7 Dec 2026"), WEEK_FROM / WEEK_TO (Mon / Sun dates).
find_slot() {
  local now_s=$(date +%s) dow=$(TZ=Europe/Rome date +%u) d
  if (( dow == 7 )); then d=$(TZ=Europe/Rome date +%Y-%m-%d); else d=$(TZ=Europe/Rome date -v-${dow}d +%Y-%m-%d); fi
  SLOT_S=$(TZ=Europe/Rome date -j -f '%Y-%m-%d %H:%M:%S' "$d 21:00:00" +%s)
  (( SLOT_S > now_s )) && { d=$(TZ=Europe/Rome date -j -v-7d -f '%Y-%m-%d' "$d" +%Y-%m-%d); SLOT_S=$(TZ=Europe/Rome date -j -f '%Y-%m-%d %H:%M:%S' "$d 21:00:00" +%s); }
  MONDAY=$(TZ=Europe/Rome date -j -v+1d -f '%Y-%m-%d' "$d" +%Y-%m-%d)
  DEADLINE_S=$(TZ=Europe/Rome date -j -f '%Y-%m-%d %H:%M:%S' "$MONDAY 08:00:00" +%s)
  MON_LABEL=$(TZ=Europe/Rome date -j -f '%Y-%m-%d' "$MONDAY" '+%-d %b %Y')
  WEEK_FROM=$(TZ=Europe/Rome date -j -v-6d -f '%Y-%m-%d' "$d" '+%a %-d %b %Y'); WEEK_TO=$(TZ=Europe/Rome date -j -f '%Y-%m-%d' "$d" '+%a %-d %b %Y')
}
# Last week's brief: the newest newsletters/<date>-weekly-brief (not test-) before MONDAY with content.json + weekly-brief.html.
find_prev() {
  PREV=""
  local p n
  for p in $(ls -d newsletters/20??-??-??-weekly-brief 2>/dev/null | sort -r); do
    n=${${p:t}[1,10]}; [[ $n < $MONDAY && -f $p/content.json && -f $p/weekly-brief.html ]] && { PREV=$p; return 0; }
  done
  return 1
}
next_run() { # the next Sunday 21:00 Rome after now
  local dow=$(TZ=Europe/Rome date +%u) d s
  d=$(TZ=Europe/Rome date -v+$(( (7 - dow) % 7 ))d +%Y-%m-%d); s=$(TZ=Europe/Rome date -j -f '%Y-%m-%d %H:%M:%S' "$d 21:00:00" +%s)
  (( s <= $(date +%s) )) && s=$(( s + 7 * 86400 ))
  TZ=Europe/Rome date -r $s '+%a %-d %b %Y %H:%M Rome'
}
prompt() { cat <<EOF
Read the playbook $PLAYBOOK first and follow it. This is a scheduled run (Sunday 21:00 Rome): nobody is watching, never ask questions, never send, schedule, post or commit anything.

Your job: write this week's Monday brief for Monday $MON_LABEL, covering the past week on the markets, $WEEK_FROM to $WEEK_TO.
- Work only in $REPO/$DIR (create it). Last week's brief is $REPO/$PREV: read its content.json (the exact format and length to follow), weekly-brief.txt and sources.md first.
- Same format as last week: date_line "The Tradr Brief · $(TZ=Europe/Rome date -j -f '%Y-%m-%d' "$MONDAY" '+%-d %B %Y')", a title, a preheader, a 3-line hero, an intro, 5 numbered sections (kicker, headline, 2-4 short paragraphs, a "Why it matters" or "The takeaway" line), exactly $(python3 -c "import json;print(len(json.load(open('$PREV/content.json'))['calendar']))") calendar items for this coming week (day = MON..FRI), an "Also watching" line, and the Tradr takeaway (head + body).
- Every figure must be checked against a primary source: Binance klines (api.binance.com/api/v3/klines), the Nasdaq API (api.nasdaq.com/api/quote/<SYM>/historical?assetclass=stocks|index, browser User-Agent), the Yahoo chart API (query1.finance.yahoo.com/v8/finance/chart/<SYM>, browser User-Agent; it often answers 429 to curl, then rely on Nasdaq), and official pages (BEA, BLS, the Fed, company releases). Mind the year in timestamps. News facts from at least one solid outlet, named in sources.md. Anything you cannot verify stays out.
- Voice: $VOICE. Plain and honest, no hype, no promise of profit, never the word "signal", no advice. Not financial advice.
- Never mention the Tradr Cup, in any form (Maya, 29 Nov 2026: its dates moved and its marketing is not approved). The build refuses a brief that names it.
- Write $DIR/content.json (UTF-8, same keys as last week), $DIR/sources.md (every figure with its source and the arithmetic), then build it: python3 scripts/brief/build.py $PREV $DIR. Read $DIR/weekly-brief.txt back and fix anything wrong.
- Do not touch Resend (this script makes the draft after you), do not run git, do not edit anything outside $DIR.
- If you cannot make an honest brief, write the reason to $DIR/FAILED.txt and stop.
End with one line: BRIEF READY, or BRIEF FAILED: <reason>.
EOF
}

cmd=${1:-run}; TEST=""; [[ ${2:-} == --test ]] && TEST=1
case $cmd in
  pause) touch "$PAUSE"; say "paused by hand"; print "Monday brief paused. Resume: $0 resume"; exit 0 ;;
  resume) rm -f "$PAUSE"; say "resumed by hand"; print "Monday brief resumed. Next run: $(next_run)."; exit 0 ;;
  status)
    [[ -f $PAUSE ]] && print "PAUSED since $(stat -f '%Sm' "$PAUSE") (runs exit at once)" || print "Active: every Sunday 21:00 Rome (catch-up until Monday 08:00)"
    launchctl print "gui/$(id -u)/me.tradr.monday-brief" >/dev/null 2>&1 && print "launchd agent: loaded" || print "launchd agent: NOT loaded"
    print "Next run: $(next_run)"
    [[ -d $LOCK ]] && print "Running now (pid $(cat "$LOCK/pid" 2>/dev/null))"
    for f in $(ls -t "$STATE"/done-* 2>/dev/null | head -n 3); do print "Draft for ${f:t:s/done-//}: $(<$f)"; done
    print "Recent:"; tail -n 8 "$LOGDIR/brief.log" 2>/dev/null
    exit 0 ;;
  preview|run|now) ;;
  *) print "usage: $0 run|now [--test]|preview|pause|resume|status"; exit 2 ;;
esac

find_slot
DIR=newsletters/${TEST:+test-}$MONDAY-weekly-brief
NAME="${TEST:+TEST }Monday Brief · $MON_LABEL · send 10:00"
KEY=${TEST:+test-}$MONDAY
now_s=$(date +%s)

if [[ $cmd == preview ]]; then
  print "PREVIEW (nothing is run, nothing is created in Resend)"
  print "Now: $(TZ=Europe/Rome date '+%a %-d %b %Y %H:%M Rome')   paused: $([[ -f $PAUSE ]] && print yes || print no)"
  print "Slot: $(TZ=Europe/Rome date -r $SLOT_S '+%a %-d %b %H:%M') Rome, valid until $(TZ=Europe/Rome date -r $DEADLINE_S '+%a %-d %b %H:%M') Rome: $( (( now_s < DEADLINE_S )) && print 'OPEN' || print 'closed')"
  print "Draft already made for $KEY: $([[ -f $STATE/done-$KEY ]] && cat "$STATE/done-$KEY" || print no)   tries: $(cat "$STATE/tries-$KEY" 2>/dev/null || print 0)/2"
  if [[ $cmd == preview && -f $STATE/done-$KEY ]]; then print "→ a 'run' now would do nothing (already drafted)."; elif (( now_s >= DEADLINE_S )); then print "→ a 'run' now would do nothing (outside the window). Next run: $(next_run)."; else print "→ a 'run' now would draft it."; fi
  find_prev || { print "No previous brief found: a run would fail."; exit 0; }
  print "Week: $WEEK_FROM – $WEEK_TO   folder: $DIR   model: $PREV"
  print "Broadcast name: $NAME"
  print; print -r -- "--- prompt for Claude ---"; prompt; print -r -- "--- end prompt ---"; print
  print "Resend draft it would create (shown with last week's built brief):"
  python3 scripts/brief/resend-draft.py preview "$PREV" "$NAME"
  print "\nNote to Sara on success would read:"
  NOTE_DRY=1 note_sara "Monday brief ready: $NAME" "Draft \"$NAME\", id <id>, is in Resend (status draft, parked on \"Staging test: newsletter\"). Covers $WEEK_FROM – $WEEK_TO. Mohamed checks it, sets All contacts and sends or schedules it for Monday 10:00. Link: https://resend.com/broadcasts/<id>" "Resend → Broadcasts"
  exit 0
fi

if [[ -f $PAUSE ]]; then [[ $cmd == now ]] && print "Paused: run '$0 resume' first."; say "skipped: paused"; exit 0; fi

# One run at a time. A lock whose process is gone is stale.
if ! mkdir "$LOCK" 2>/dev/null; then
  if kill -0 "$(cat "$LOCK/pid" 2>/dev/null)" 2>/dev/null; then [[ $cmd == now ]] && print "A run is already going."; exit 0; fi
  rm -rf "$LOCK"; mkdir "$LOCK" || exit 1
fi
print $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT

if [[ $cmd == run ]]; then
  (( now_s >= DEADLINE_S )) && exit 0                       # quiet: launchd calls this every 15 min all week
  [[ -f $STATE/done-$KEY ]] && exit 0
  tries=$(cat "$STATE/tries-$KEY" 2>/dev/null || print 0)
  (( tries >= 2 )) && exit 0
  # Lid closed on battery: macOS sleeps again within seconds and the run would die half-way. Wait for the next check.
  if ioreg -r -k AppleClamshellState 2>/dev/null | grep -q '"AppleClamshellState" = Yes' && ! pmset -g ps | grep -q "AC Power"; then exit 0; fi
  print $(( tries + 1 )) > "$STATE/tries-$KEY"
  (( tries > 0 )) && say "retry (try $(( tries + 1 )) of 2)"
  (( now_s - SLOT_S > 20 * 60 )) && say "catch-up: Sunday 21:00 was missed ($(( (now_s - SLOT_S) / 60 )) min ago), running now"
fi

fail() { # fail <reason> <run log>
  say "FAILED: $1"
  local tries=$(cat "$STATE/tries-$KEY" 2>/dev/null || print 0) more=""
  [[ $cmd == run ]] && (( tries < 2 && $(date +%s) + 900 < DEADLINE_S )) && more=" It will try once more in about 15 minutes."
  note_sara "Monday brief failed: ${MON_LABEL}" "The automatic Monday brief for $MON_LABEL did not make a draft in Resend: $1.$more
Log: $2" "~/Library/Logs/tradr-monday-brief/"
  exit 0
}

find_prev || fail "no previous brief (newsletters/<date>-weekly-brief with content.json) to copy the layout from" "$LOGDIR/brief.log"

# Just woke up: give the network a few minutes.
for i in {1..30}; do curl -fsS -o /dev/null -m 5 https://api.resend.com 2>/dev/null && break
  curl -sS -o /dev/null -m 5 https://www.google.com 2>/dev/null && break; sleep 10; done

start_s=$(date +%s)
runlog="$LOGDIR/run-${KEY}-$(TZ=Europe/Rome date '+%Y%m%d-%H%M').log"
say "start ($cmd${TEST:+ --test}, for $MON_LABEL, model $PREV) → $runlog"
mkdir -p "$DIR"; rm -f "$DIR/FAILED.txt"

caffeinate -i -s -w $$ &
claude -p "$(prompt)" --dangerously-skip-permissions --output-format text > "$runlog" 2>&1 &
cpid=$!
( sleep $MAX_SECONDS; pkill -TERM -P $cpid; kill -TERM $cpid ) >/dev/null 2>&1 &
wpid=$!
wait $cpid; code=$?
kill $wpid 2>/dev/null
mins=$(( ($(date +%s) - start_s) / 60 ))

(( code == 0 )) || fail "Claude stopped with exit $code after $mins min$( (( mins >= 60 )) && print ' (the 60-minute limit)')" "$runlog"
[[ -f $DIR/FAILED.txt ]] && fail "the run gave up: $(head -c 400 "$DIR/FAILED.txt" | tr '\n' ' ')" "$runlog"
[[ -f $DIR/weekly-brief.html && $(stat -f %m "$DIR/weekly-brief.html") -ge $start_s && -f $DIR/weekly-brief.txt && -f $DIR/content.json ]] \
  || fail "no freshly built brief in $DIR (last line: $(grep -v '^[[:space:]]*$' "$runlog" | tail -n 1 | head -c 300))" "$runlog"
grep -q "The Tradr Brief · " "$DIR/weekly-brief.html" || fail "the built HTML does not look like the brief" "$runlog"

out=$(python3 scripts/brief/resend-draft.py create "$DIR" "$NAME" 2>&1) || fail "Resend refused the draft: ${out[1,300]}" "$runlog"
id=$(print -r -- "$out" | python3 -c 'import json,sys;print(json.load(sys.stdin)["id"])' 2>/dev/null)
[[ -n $id ]] || fail "Resend gave no draft id: ${out[1,300]}" "$runlog"
print -r -- "$id  $NAME" > "$STATE/done-$KEY"
say "done in $mins min: draft $id ($NAME)"
title=$(python3 -c "import json;print(json.load(open('$DIR/content.json'))['title'])" 2>/dev/null)
note_sara "Monday brief ready: $NAME" "Draft \"$NAME\", id $id, is in Resend (status draft, parked on \"Staging test: newsletter\"; nothing sent or scheduled). Covers $WEEK_FROM – $WEEK_TO. Headline: ${title[1,300]}
Mohamed checks it, sets All contacts and sends or schedules it for Monday 10:00.
Link: https://resend.com/broadcasts/$id
Sources: $REPO/$DIR/sources.md" "Resend → Broadcasts"

find "$LOGDIR" -name 'run-*.log' -mtime +60 -delete 2>/dev/null
find "$STATE" -name 'tries-*' -mtime +14 -delete 2>/dev/null
exit 0
