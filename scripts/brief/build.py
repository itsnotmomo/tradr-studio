#!/usr/bin/env python3
"""Build the Monday brief from last week's brief, keeping the layout identical.

  python3 scripts/brief/build.py <prev_dir> <new_dir>

<prev_dir> holds the brief that went out last week: weekly-brief.html (the HTML as
sent) and content.json (the words in it). <new_dir> holds this week's content.json.
Every old piece of text is swapped for the new one in place (each swap must match
exactly), so only the words change. Writes <new_dir>/weekly-brief.html and .txt.

content.json: date_line, title, preheader, hero[3], intro,
sections[{kicker, headline, paras[], why_label, why}] (paras may use @@B..@@E
for bold), calendar[{day, title, body}] (same count as last week), also,
takeaway_head, takeaway_body.
"""
import json, os, sys

def esc(s):
    return s.replace('&', '&amp;').replace("'", '&#x27;').replace('<', '&lt;').replace('>', '&gt;')

K = '<p style="margin:0 0 6px;padding:0;font-size:12px;line-height:16px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#00a85c">%s</p>'
H = '<h2 class="h2" style="margin:0 0 12px;padding:0;font-family:Arial,&#x27;Helvetica Neue&#x27;,Helvetica,sans-serif;font-size:26px;line-height:1.2;font-weight:700;color:rgb(20,23,48)">%s</h2>'
CAL = '<strong>%s </strong></span><strong>%s</strong></p><p style="margin:0;padding:0;color:#71717a">%s</p>'

def P(t):
    return '<p style="margin:0 0 12px;padding:0">' + esc(t).replace('@@B', '<strong>').replace('@@E', '</strong>') + '</p>'

def W(label, t, mb):
    return '<p style="margin:0 0 %dpx;padding:0"><strong>%s</strong>: %s</p>' % (mb, esc(label), esc(t))

def plain(t):
    return t.replace('@@B', '').replace('@@E', '')

def check(c):
    for k in ('date_line', 'title', 'preheader', 'hero', 'intro', 'sections', 'calendar', 'also', 'takeaway_head', 'takeaway_body'):
        assert c.get(k), 'content.json is missing ' + k
    assert len(c['hero']) == 3, 'hero needs 3 lines'
    assert 3 <= len(c['sections']) <= 6, 'between 3 and 6 sections'
    banned = ('signal', 'tradr cup', 'guaranteed', 'guarantee', 'can\'t lose', 'risk-free', 'to the moon')
    blob = json.dumps(c).lower()
    for b in banned:
        assert b not in blob, 'banned word in the brief: ' + b

def main(prev_dir, new_dir):
    old = json.load(open(os.path.join(prev_dir, 'content.json')))
    new = json.load(open(os.path.join(new_dir, 'content.json')))
    check(new)
    assert len(new['calendar']) == len(old['calendar']), 'calendar must keep %d items' % len(old['calendar'])
    src = open(os.path.join(prev_dir, 'weekly-brief.html')).read()
    R = []
    def r(o, n, count=1):
        R.append((o, n, count))
    r(esc(old['title']), esc(new['title']), 2)          # <title> + hidden preview
    r(esc(old['preheader']), esc(new['preheader']))
    r(esc(old['date_line']), esc(new['date_line']))
    r('<br/>'.join(esc(x) for x in old['hero']), '<br/>'.join(esc(x) for x in new['hero']))
    r(esc(old['intro']), esc(new['intro']))
    for o, n in zip(old['calendar'], new['calendar']):
        r(CAL % (esc(o['day']), esc(o['title']), esc(o['body'])), CAL % (esc(n['day']), esc(n['title']), esc(n['body'])))
    r(esc(old['also']), esc(new['also']))
    r(esc(old['takeaway_head']), esc(new['takeaway_head']))
    r(esc(old['takeaway_body']), esc(new['takeaway_body']))
    # the news block: from the first kicker to the end of the last "why it matters"
    s0 = old['sections'][0]
    start = src.index(K % esc(s0['kicker']))
    last = old['sections'][-1]
    endmark = esc(last['why']) + '</p>'
    end = src.index(endmark) + len(endmark)
    blk = ''
    ns = new['sections']
    for i, s in enumerate(ns):
        blk += K % esc(s['kicker']) + H % esc(s['headline']) + ''.join(P(p) for p in s['paras']) + W(s['why_label'], s['why'], 40 if i == len(ns) - 1 else 36)
    src = src[:start] + blk + src[end:]
    for o, n, c in R:
        assert src.count(o) == c, ('old text not found as expected', o[:70], src.count(o), c)
        src = src.replace(o, n)
    open(os.path.join(new_dir, 'weekly-brief.html'), 'w').write(src)

    T = [new['preheader'] + '\n\nhttps://tradr.me\n\n' + new['date_line'] + '\n\n']
    T.append('\n'.join(new['hero']) + '\n\n')
    T.append(new['intro'] + '\n\n')
    for s in ns:
        T.append(s['kicker'] + '\n\n\n' + s['headline'] + '\n\n' + '\n\n'.join(plain(p) for p in s['paras']) + '\n\n' + s['why_label'] + ': ' + s['why'] + '\n\n')
    T.append('\n\n\nOn the calendar this week\n\n')
    T.append('\n\n\n\n----------------------------------------\n\n'.join(c['day'] + ' ' + c['title'] + '\n\n' + c['body'] for c in new['calendar']))
    T.append('\n\n' + new['also'] + '\n\n')
    T.append('The Tradr takeaway\n\n' + new['takeaway_head'] + '\n\n' + new['takeaway_body'] + '\n\n')
    T.append("You can't control what happens in the market. But you can control your decisions, your risk and how you learn from every trade.\n\nTradr automatically journals your trades, tracks your performance and builds a verified trading history. Every win and every loss stays on your record. No screenshots. No cherry-picking. Just proof.\n\nStart your track record https://tradr.me\n\nOn your phone? Get the iOS app https://apps.apple.com/us/app/tradr-social-trading-journal/id6805319080\n\nThat's it for this week. See you next Monday.\n- The Tradr Team\n\n\n\nThis newsletter is for information only and is not financial advice.\n\nTrading involves risk of loss.\n\nYou are receiving this email because you opted in via our site.\n\nWant to change how you receive these emails?\n\nYou can unsubscribe from this list {{{RESEND_UNSUBSCRIBE_URL}}}.\n\n© 2026 Tradr Ltd")
    open(os.path.join(new_dir, 'weekly-brief.txt'), 'w').write(''.join(T))
    print('built', os.path.join(new_dir, 'weekly-brief.html'), len(src))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
