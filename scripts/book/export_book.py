"""#556: export The Range Method (the PDF's own source) to page data for Tradr Media's /book.

The book is written in one place only: ~/Documents/Tradr/range-mastermind-556/book (text/*.md + tools/figs*.py).
This reads the same files the PDF build reads and writes src/lib/book/book.json.
Run with the book's own Python (it has the chart code's packages):

  ~/Documents/Tradr/range-mastermind-556/book/.venv/bin/python scripts/book/export_book.py [BOOK_DIR]

Shape: {title, subtitle, chapters: [{id, label, title, pages: [{head, homework, blocks}]}]}
Blocks: {t: "h1"|"p"|"q"|"src", html} | {t: "link", href, html} | {t: "ul", items: [html]} | {t: "fig", key, svg} | {t: "answers", label, blocks}
Inline HTML is made here from the book's own markup (bold, italic, quotes), escaped first.
"""
import html, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'src', 'lib', 'book', 'book.json')
BOOK = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~/Documents/Tradr/range-mastermind-556/book'))
sys.path.insert(0, os.path.join(BOOK, 'tools'))
os.chdir(os.path.join(BOOK, 'tools'))

from figs3 import FIGS as FIGS3  # noqa: E402
from figs4 import FIGS4  # noqa: E402
from figs5 import FIGS5  # noqa: E402
from figs6 import FIGS6  # noqa: E402
FIGS = {**FIGS3, **FIGS4, **FIGS5, **FIGS6}
CHAPTERS = ['opening.md', 'ch2.md', 'ch3.md', 'ch4.md', 'ch5.md', 'ch6.md', 'ch7.md', 'ch8.md', 'ch9.md', 'ch10.md',
            'ch11.md', 'ch12.md', 'start.md', 'answers.md']


def inline(t):
    t = html.escape(t, quote=False).replace("'", '’')
    t = re.sub(r'\{\{(.+?)\}\}', r'<mark>\1</mark>', t)
    t = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', t)
    t = re.sub(r'\*(.+?)\*', r'<i>\1</i>', t)
    t = re.sub(r'"(.+?)"', r'“\1”', t)
    return t


svgs = {}


def fig(k):
    if k not in svgs:
        s = FIGS[k]()
        s = re.sub(r'<\?xml[^>]*>', '', s).strip()
        svgs[k] = s
    return svgs[k]


def blocks(body):
    out, lst = [], []

    def flush():
        if lst:
            out.append({'t': 'ul', 'items': [inline(x) for x in lst]})
            lst.clear()
    for blk in [b.strip() for b in body.strip().split('\n\n') if b.strip()]:
        if blk.startswith('- '):
            lst.extend(ln[2:] for ln in blk.split('\n'))
            continue
        flush()
        if re.match(r'\d+\. ', blk):
            out.extend({'t': 'q', 'html': inline(ln)} for ln in blk.split('\n'))
        elif blk.startswith('# '):
            out.append({'t': 'h1', 'html': inline(blk[2:])})
        elif blk.startswith('[[fig:'):
            k = blk[6:-2]
            out.append({'t': 'fig', 'key': k, 'svg': fig(k)})
        elif blk.startswith('[[qr:'):
            if 'answer' in blk:
                out.append({'t': 'qr'})  # replaced by that page's answers below
            else:  # the Tradr QR (Chapter 12): a plain link on the web
                out.append({'t': 'link', 'href': 'https://tradr.me', 'html': 'Find Tradr at <b>tradr.me</b>'})
        elif blk.startswith('> '):
            out.append({'t': 'src', 'html': inline(blk[2:])})
        else:
            out.append({'t': 'p', 'html': inline(blk)})
    flush()
    return out


src = '\n'.join(open(os.path.join(BOOK, 'text', f)).read() for f in CHAPTERS)
parts = re.split(r'^=== (\d+|\+) \| (.+)$', src, flags=re.M)
chapters, answers = [], {}
for i in range(1, len(parts), 3):
    f = [x.strip() for x in parts[i + 1].split('|')]
    head, sub = f[0], (f[1] if len(f) > 1 else None)
    bl = blocks(parts[i + 2])
    if head == 'Answers':
        # "# Chapter 8: what would you do?" -> answers for the 8th chapter's homework pages, in order
        m = re.match(r'Chapter (\d+): (.+)', re.sub('<[^>]+>', '', bl[0]['html'])) if bl and bl[0]['t'] == 'h1' else None
        if m:
            answers.setdefault('Chapter ' + m.group(1), []).append({'label': m.group(2), 'blocks': bl[1:]})
        continue
    if not chapters or sub or (head == 'Chapter 1' and chapters[-1]['label'] != 'Chapter 1'):
        title = sub or ('What you’re actually trading' if head == 'Chapter 1' else head)
        label = head if head.startswith('Chapter') else ''
        cid = re.sub(r'[^a-z0-9]+', '-', (head if label else title).lower()).strip('-')
        chapters.append({'id': cid, 'label': label, 'title': inline(title), 'pages': []})
    chapters[-1]['pages'].append({'head': head, 'homework': 'Homework' in head, 'blocks': bl})

# Each homework page's QR becomes its own answers, behind "Show answers"
missing = []
for ch in chapters:
    left = list(answers.get(ch['label'], []))
    for p in ch['pages']:
        for k, b in enumerate(p['blocks']):
            if b['t'] == 'qr':
                if left:
                    a = left.pop(0)
                    p['blocks'][k] = {'t': 'answers', 'label': inline(a['label']), 'blocks': a['blocks']}
                else:
                    missing.append(ch['label'])
                    p['blocks'][k] = {'t': 'p', 'html': '<i>Answers are at the back of the book.</i>'}
    if left:
        missing.append(ch['label'] + ' (extra answers)')

book = {'title': 'The Range Method', 'subtitle': 'One strategy, from zero', 'chapters': chapters}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w') as fh:
    json.dump(book, fh, ensure_ascii=False, separators=(',', ':'))
print('ok', os.path.abspath(OUT), os.path.getsize(OUT), 'bytes,', len(chapters), 'chapters,',
      sum(len(c['pages']) for c in chapters), 'pages,', len(svgs), 'charts')
if missing:
    print('ANSWERS NOT MATCHED:', missing)
    sys.exit(1)
