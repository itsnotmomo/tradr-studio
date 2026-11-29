#!/usr/bin/env python3
"""Make the Monday brief a DRAFT broadcast in Resend. It never sends or schedules.

  resend-draft.py create <brief_dir> "<name>"   create the draft, print its id
  resend-draft.py preview <brief_dir> "<name>"  print what it would create, touch nothing
  resend-draft.py get <id>                      show a broadcast's name, status, segment
  resend-draft.py delete-test <id>              delete a draft whose name starts "TEST "

The key is RESEND_FULL_ACCESS_KEY from ~/Desktop/Tradr/tradr/supabase/.env.staging
(the sending-only key in ~/.config/tradr/resend.env can't make broadcasts).
The API can't target "All contacts", so the draft is parked on the segment
"Staging test: newsletter": Mohamed sets All contacts and sends it himself.
"""
import json, os, sys, urllib.request, urllib.error

ENV = os.path.expanduser('~/Desktop/Tradr/tradr/supabase/.env.staging')
SEGMENT_NAME = 'Staging test: newsletter'
FROM = 'Tradr Team <hello@tradr.me>'
REPLY_TO = 'hello@tradr.me'
SUBJECT = 'Your Monday Brief is here.'
UA = 'tradr-monday-brief/1.0'

def key():
    for line in open(ENV):
        if line.startswith('RESEND_FULL_ACCESS_KEY='):
            return line.split('=', 1)[1].strip().strip('"').strip("'")
    sys.exit('RESEND_FULL_ACCESS_KEY not found in ' + ENV)

def api(method, path, body=None):
    req = urllib.request.Request('https://api.resend.com' + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Authorization': 'Bearer ' + key(), 'Content-Type': 'application/json', 'User-Agent': UA})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        sys.exit('Resend %s %s failed: %s %s' % (method, path, e.code, e.read().decode()[:400]))

def segment_id():
    segs = api('GET', '/segments').get('data', [])
    for s in segs:
        if s.get('name') == SEGMENT_NAME:
            return s['id']
    sys.exit('segment "%s" not found' % SEGMENT_NAME)

def payload(d, name, seg):
    html = open(os.path.join(d, 'weekly-brief.html')).read()
    text = open(os.path.join(d, 'weekly-brief.txt')).read()
    # nothing in here may ask Resend to send or schedule: no "send", no "scheduled_at"
    return {'name': name, 'segment_id': seg, 'from': FROM, 'reply_to': REPLY_TO,
            'subject': SUBJECT, 'html': html, 'text': text}

def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    cmd = sys.argv[1]
    if cmd in ('create', 'preview'):
        d, name = sys.argv[2], sys.argv[3]
        if cmd == 'preview':
            p = payload(d, name, '<segment id of "%s">' % SEGMENT_NAME)
            print(json.dumps({k: (v if k not in ('html', 'text') else '%d chars' % len(v)) for k, v in p.items()}, indent=1))
            print('PREVIEW: nothing was created in Resend.')
            return
        p = payload(d, name, segment_id())
        assert 'send' not in p and 'scheduled_at' not in p
        r = api('POST', '/broadcasts', p)
        bid = r.get('id')
        if not bid:
            sys.exit('no id in Resend answer: %s' % r)
        b = api('GET', '/broadcasts/' + bid)
        if b.get('status') != 'draft':
            sys.exit('created %s but its status is %s, not draft' % (bid, b.get('status')))
        print(json.dumps({'id': bid, 'name': b.get('name'), 'status': b.get('status'), 'subject': b.get('subject'),
                          'link': 'https://resend.com/broadcasts/' + bid}))
    elif cmd == 'get':
        b = api('GET', '/broadcasts/' + sys.argv[2])
        print(json.dumps({k: b.get(k) for k in ('id', 'name', 'status', 'subject', 'from', 'reply_to', 'segment_id', 'scheduled_at', 'sent_at')}))
    elif cmd == 'delete-test':
        bid = sys.argv[2]
        b = api('GET', '/broadcasts/' + bid)
        if b.get('status') != 'draft' or not (b.get('name') or '').startswith('TEST '):
            sys.exit('refused: only a draft named "TEST ..." can be deleted here (%s, %s)' % (b.get('name'), b.get('status')))
        api('DELETE', '/broadcasts/' + bid)
        print('deleted test draft', bid)
    else:
        sys.exit(__doc__)

if __name__ == '__main__':
    main()
