"""Importers -> Markdown (pure stdlib). to_markdown(name, bytes) -> (markdown, {asset_path: bytes}).
Asset paths / links use the placeholder @@STEM@@ which core.import_blob replaces with the final file stem."""
import io, re, zipfile, posixpath, unicodedata, xml.etree.ElementTree as ET
from html.parser import HTMLParser
from urllib.parse import quote

EXTS = ('.txt', '.text', '.odt', '.fodt', '.ott', '.odf', '.docx', '.html', '.htm', '.org', '.rst', '.adoc', '.asciidoc', '.tex', '.pdf')


def _dec(b):
    if b[:2] in (b'\xff\xfe', b'\xfe\xff'):
        return b.decode('utf-16')
    return b.decode('utf-8-sig', errors='replace')


def to_markdown(name, data):
    ext = posixpath.splitext(name.lower())[1]
    if ext == '.pdf':
        return pdf2md(data), {}
    if ext in ('.odt', '.fodt', '.ott', '.odf'):
        return odf(data)
    if ext == '.docx':
        return docx(data)
    t = _dec(data)
    f = {'.html': html2md, '.htm': html2md, '.org': org2md, '.rst': rst2md, '.adoc': adoc2md, '.asciidoc': adoc2md, '.tex': tex2md}.get(ext, txt2md)
    return f(t), {}


def pdf2md(data):
    """Extract page-anchored text when the PDF font map is readable; never expose binary-like glyph runs."""
    from pypdf import PdfReader
    reader = PdfReader(io.BytesIO(data), strict=False)
    if reader.is_encrypted:
        try:
            unlocked = reader.decrypt('')
        except Exception:
            unlocked = 0
        if not unlocked:
            return '# PDF text preview unavailable\n\nThis PDF is password-protected. Open the original PDF file linked below.\n'
    pages = []
    for i, page in enumerate(reader.pages, 1):
        text = (page.extract_text() or '').replace('\x00', '').strip()
        visible = [c for c in text if not c.isspace()]
        if visible:
            bad = sum(c in '\ufffd\u25a1\u25a0\u25af\u25a2' or unicodedata.category(c) == 'Co' for c in visible)
            words = sum(c.isalpha() or c.isdigit() for c in visible)
            # Some PDFs have no ToUnicode map. Their visual page is fine while extracted
            # strings are private-use glyphs, replacement boxes, or mostly symbol noise.
            if bad / len(visible) > .015 or (len(visible) > 40 and words / len(visible) < .48):
                text = ''
        # Treat extracted PDF text as text, not accidental Markdown syntax.
        lines = []
        for line in text.splitlines():
            line = re.sub(r'([\\`*_{}\[\]#+.!|>~-])', r'\\\1', line.strip())
            if line:
                lines.append(line)
        pages.append('## Page %d\n\n%s' % (i, '\n\n'.join(lines) if lines else '*No reliable text layer on this page.*'))
    if not pages:
        return '# PDF text preview unavailable\n\nThis file contains no readable pages. Open the original PDF file linked below.\n'
    if not any('No reliable text layer' not in p for p in pages):
        return '# Text extraction unavailable\n\nThis PDF has no reliably mapped text layer. Use the OCR action to recognize the visible page content.\n'
    return '# PDF text view\n\nExtracted text is grouped by original page. Choose OCR when the source has scanned pages or unreadable font mappings.\n\n' + '\n\n'.join(pages) + '\n'


def _esc(t):
    return re.sub(r'([\\`*_\[\]<>])', r'\\\1', t)


def _wrap(s, b, i):
    if not s.strip() or not (b or i):
        return s
    lead, core, trail = re.match(r'(\s*)(.*?)(\s*)$', s, re.S).groups()
    m = '***' if b and i else '**' if b else '*'
    return lead + m + core + m + trail


def _table(rows):
    rows = [r for r in rows if any(c.strip() for c in r)] or rows
    if not rows:
        return ''
    w = max(len(r) for r in rows)
    rows = [r + [''] * (w - len(r)) for r in rows]
    line = lambda r: '| ' + ' | '.join(c.replace('\n', ' ') for c in r) + ' |'
    return '\n'.join([line(rows[0]), '|' + ' --- |' * w] + [line(r) for r in rows[1:]])


def _para(s):                                    # keep a paragraph from turning into a heading/list/quote by accident
    s = re.sub(r'^([#>+\-])', r'\\\1', s)
    return re.sub(r'^(\d+)([.)])', r'\1\\\2', s)


# ----------------------------------------------------------------------------- OpenDocument (.odt / .fodt / .ott / .odf)
_NS = {'office': 'urn:oasis:names:tc:opendocument:xmlns:office:1.0', 'text': 'urn:oasis:names:tc:opendocument:xmlns:text:1.0',
       'table': 'urn:oasis:names:tc:opendocument:xmlns:table:1.0', 'draw': 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0',
       'style': 'urn:oasis:names:tc:opendocument:xmlns:style:1.0', 'fo': 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0',
       'xlink': 'http://www.w3.org/1999/xlink'}


def _q(p):
    a, b = p.split(':')
    return '{%s}%s' % (_NS[a], b)


def odf(data):
    if data[:2] == b'PK':
        z = zipfile.ZipFile(io.BytesIO(data))
        names = z.namelist()
        mt = z.read('mimetype').decode('ascii', 'ignore') if 'mimetype' in names else ''
        if mt and 'opendocument.text' not in mt:
            raise ValueError('This OpenDocument file is not a text document (%s). Save it as .odt in LibreOffice and import that.' % mt.rsplit('.', 1)[-1])
        roots = [ET.fromstring(z.read(n)) for n in ('styles.xml', 'content.xml') if n in names]
        pic = lambda h: z.read(h) if h in names else None
    else:
        roots, pic = [ET.fromstring(data)], (lambda h: None)
    sty, ordered = {}, {}
    for r in roots:
        for s in r.iter(_q('style:style')):
            tp = s.find(_q('style:text-properties'))
            sty[s.get(_q('style:name'))] = dict(parent=s.get(_q('style:parent-style-name')),
                                                 b=tp is not None and tp.get(_q('fo:font-weight')) in ('bold', '700', '800', '900'),
                                                 i=tp is not None and tp.get(_q('fo:font-style')) in ('italic', 'oblique'))
        for ls in r.iter(_q('text:list-style')):
            first = next(iter(ls), None)
            ordered[ls.get(_q('style:name'))] = first is not None and first.tag.endswith('number')

    def flag(n, k, d=0):
        s = sty.get(n)
        return bool(s) and bool(s[k] or (d < 5 and flag(s['parent'], k, d + 1)))

    def chain(n):
        out = set()
        while n and n not in out and n in sty:
            out.add(n); n = sty[n]['parent']
        return out | ({n} if n else set())

    body = next((e for r in roots for e in r.iter(_q('office:text'))), None)
    if body is None:
        raise ValueError('No text content found in this document.')
    assets, notes = {}, []

    def inl(el):
        out = [_esc(el.text or '')]
        for c in el:
            t = c.tag
            if t == _q('text:span'):
                n = c.get(_q('text:style-name')); out.append(_wrap(inl(c), flag(n, 'b'), flag(n, 'i')))
            elif t == _q('text:a'):
                out.append('[%s](%s)' % (inl(c), c.get(_q('xlink:href'), '')))
            elif t == _q('text:s'):
                out.append(' ' * int(c.get(_q('text:c'), 1)))
            elif t == _q('text:tab'):
                out.append('    ')
            elif t == _q('text:line-break'):
                out.append('  \n')
            elif t == _q('draw:frame'):
                im = c.find(_q('draw:image')); h = im.get(_q('xlink:href')) if im is not None else None
                blob = pic(h) if h else None
                if blob:
                    nm = '@@STEM@@_files/' + posixpath.basename(h); assets[nm] = blob
                    out.append('![](%s)' % nm.replace(' ', '%20'))
            elif t == _q('text:note'):
                b = c.find(_q('text:note-body'))
                notes.append(' '.join(inl(p).strip() for p in b.iter(_q('text:p'))) if b is not None else '')
                out.append('[%d]' % len(notes))
            elif t in (_q('text:note-body'),):
                pass
            else:
                out.append(inl(c))
            out.append(_esc(c.tail or ''))
        return ''.join(out)

    blocks = []

    def items(lst, depth, ordr):
        lines, n = [], 0
        for li in lst.findall(_q('text:list-item')):
            n, first = n + 1, True
            for ch in li:
                if ch.tag in (_q('text:p'), _q('text:h')):
                    s = inl(ch).strip()
                    lines.append('  ' * depth + (('%d. ' % n if ordr else '- ') if first else '  ') + s); first = False
                elif ch.tag == _q('text:list'):
                    lines += items(ch, depth + 1, ordered.get(ch.get(_q('text:style-name')), ordr))
        return lines

    def walk(parent):
        for el in parent:
            t = el.tag
            if t == _q('text:h'):
                s = inl(el).strip()
                if s:
                    blocks.append('#' * min(6, int(el.get(_q('text:outline-level'), 1))) + ' ' + s)
            elif t == _q('text:p'):
                s = inl(el).strip()
                if s:
                    ch = chain(el.get(_q('text:style-name')))
                    blocks.append(('# ' + s) if 'Title' in ch else ('## ' + s) if 'Subtitle' in ch else _para(s))
            elif t == _q('text:list'):
                blocks.append('\n'.join(items(el, 0, ordered.get(el.get(_q('text:style-name')), False))))
            elif t == _q('table:table'):
                rows = []
                for r in el.iter(_q('table:table-row')):
                    cells = []
                    for c in r.findall(_q('table:table-cell')):
                        txt = ' '.join(inl(p).strip() for p in c.iter() if p.tag in (_q('text:p'), _q('text:h'))).replace('|', '\\|')
                        cells += [txt] * min(int(c.get(_q('table:number-columns-repeated'), 1)), 30 if txt else 1)
                    rows.append(cells)
                blocks.append(_table(rows))
            elif t == _q('text:section'):
                walk(el)
    walk(body)
    if notes:
        blocks.append('## Notes\n\n' + '\n'.join('%d. %s' % (i + 1, n) for i, n in enumerate(notes)))
    return '\n\n'.join(b for b in blocks if b.strip()) + '\n', assets


# ----------------------------------------------------------------------------- Word (.docx)
_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
_RN = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
_A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
_w = lambda n: '{%s}%s' % (_W, n)


def docx(data):
    z = zipfile.ZipFile(io.BytesIO(data))
    names = z.namelist()
    if 'word/document.xml' not in names:
        raise ValueError('Not a valid .docx file.')
    doc = ET.fromstring(z.read('word/document.xml'))
    rels = {r.get('Id'): r.get('Target') for r in ET.fromstring(z.read('word/_rels/document.xml.rels'))} if 'word/_rels/document.xml.rels' in names else {}
    styles = {}
    if 'word/styles.xml' in names:
        for s in ET.fromstring(z.read('word/styles.xml')).iter(_w('style')):
            nm = s.find(_w('name')); ol = s.find('.//' + _w('outlineLvl'))
            styles[s.get(_w('styleId'))] = ((nm.get(_w('val')) if nm is not None else '').lower(), int(ol.get(_w('val'))) + 1 if ol is not None else None)
    absn, nums = {}, {}
    if 'word/numbering.xml' in names:
        nr = ET.fromstring(z.read('word/numbering.xml'))
        for a in nr.iter(_w('abstractNum')):
            absn[a.get(_w('abstractNumId'))] = {l.get(_w('ilvl')): (l.find(_w('numFmt')).get(_w('val')) if l.find(_w('numFmt')) is not None else '') for l in a.iter(_w('lvl'))}
        for n in nr.iter(_w('num')):
            ai = n.find(_w('abstractNumId')); nums[n.get(_w('numId'))] = ai.get(_w('val')) if ai is not None else None
    assets = {}

    def on(rp, tag):
        e = rp.find(_w(tag)) if rp is not None else None
        return e is not None and e.get(_w('val')) not in ('0', 'false', 'none')

    def run(r):
        rp, s = r.find(_w('rPr')), ''
        for c in r:
            if c.tag == _w('t'):
                s += _esc(c.text or '')
            elif c.tag == _w('tab'):
                s += '    '
            elif c.tag == _w('br'):
                s += '  \n'
            elif c.tag == _w('drawing'):
                bl = c.find('.//{%s}blip' % _A)
                tgt = rels.get(bl.get('{%s}embed' % _RN)) if bl is not None else None
                if tgt:
                    path = posixpath.normpath(posixpath.join('word', tgt))
                    if path in names:
                        nm = '@@STEM@@_files/' + posixpath.basename(path); assets[nm] = z.read(path)
                        s += '![](%s)' % nm.replace(' ', '%20')
        return _wrap(s, on(rp, 'b'), on(rp, 'i'))

    def runs(p):
        out = []
        for c in p:
            if c.tag == _w('r'):
                out.append(run(c))
            elif c.tag == _w('hyperlink'):
                txt = ''.join(run(r) for r in c.iter(_w('r'))); tgt = rels.get(c.get('{%s}id' % _RN))
                out.append('[%s](%s)' % (txt, tgt) if tgt and txt.strip() else txt)
            elif c.tag in (_w('ins'), _w('smartTag')):
                out.append(runs(c))
        return ''.join(out)

    blocks, cur = [], []

    def flush():
        nonlocal cur
        if cur:
            blocks.append('\n'.join(cur)); cur = []

    for el in doc.find(_w('body')):
        if el.tag == _w('p'):
            ppr = el.find(_w('pPr')); sid = ppr.find(_w('pStyle')).get(_w('val')) if ppr is not None and ppr.find(_w('pStyle')) is not None else ''
            sname, sol = styles.get(sid, (sid.lower(), None))
            s = runs(el).strip()
            if not s:
                continue
            lvl = None
            m = re.match(r'heading\s*(\d)', sname) or re.match(r'heading(\d)', sid.lower())
            if m:
                lvl = int(m.group(1))
            elif sname == 'title':
                lvl = 1
            elif sname == 'subtitle':
                lvl = 2
            elif ppr is not None and ppr.find(_w('outlineLvl')) is not None:
                lvl = int(ppr.find(_w('outlineLvl')).get(_w('val'))) + 1
            elif sol and sol < 7:
                lvl = sol
            np_ = ppr.find(_w('numPr')) if ppr is not None else None
            if lvl:
                flush(); blocks.append('#' * min(lvl, 6) + ' ' + s)
            elif np_ is not None and np_.find(_w('numId')) is not None and np_.find(_w('numId')).get(_w('val')) != '0':
                il = np_.find(_w('ilvl')); il = il.get(_w('val')) if il is not None else '0'
                fmt = absn.get(nums.get(np_.find(_w('numId')).get(_w('val'))), {}).get(il, 'bullet')
                cur.append('  ' * int(il) + ('1. ' if fmt not in ('bullet', 'none', '') else '- ') + s)
            else:
                flush(); blocks.append(_para(s))
        elif el.tag == _w('tbl'):
            flush(); rows = []
            for tr in el.iter(_w('tr')):
                rows.append([' '.join(runs(p).strip() for p in tc.iter(_w('p'))).replace('|', '\\|') for tc in tr.findall(_w('tc'))])
            blocks.append(_table(rows))
    flush()
    return '\n\n'.join(b for b in blocks if b.strip()) + '\n', assets


# ----------------------------------------------------------------------------- HTML
class _H(HTMLParser):
    def __init__(s):
        super().__init__(convert_charrefs=True)
        s.o, s.href, s.lst, s.pre, s.skip, s.row, s.first = [], [], [], 0, 0, None, True

    def handle_starttag(s, t, a):
        a = dict(a)
        if t in ('script', 'style', 'head', 'svg', 'nav'):
            s.skip += 1
        elif s.skip:
            return
        elif re.fullmatch(r'h[1-6]', t):
            s.o.append('\n\n' + '#' * int(t[1]) + ' ')
        elif t in ('p', 'div', 'section', 'article', 'header', 'footer'):
            s.o.append('\n\n')
        elif t == 'br':
            s.o.append('  \n')
        elif t in ('strong', 'b'):
            s.o.append('**')
        elif t in ('em', 'i'):
            s.o.append('*')
        elif t == 'code' and not s.pre:
            s.o.append('`')
        elif t == 'pre':
            s.pre += 1; s.o.append('\n\n```\n')
        elif t == 'a':
            s.href.append(a.get('href', '')); s.o.append('[')
        elif t in ('ul', 'ol'):
            s.lst.append(t); s.o.append('\n')
        elif t == 'li':
            s.o.append('\n' + '  ' * max(0, len(s.lst) - 1) + ('1. ' if s.lst and s.lst[-1] == 'ol' else '- '))
        elif t == 'blockquote':
            s.o.append('\n\n> ')
        elif t == 'img' and a.get('src') and not a['src'].startswith('data:'):
            s.o.append('![%s](%s)' % (a.get('alt', ''), a['src']))
        elif t == 'tr':
            s.row = []
        elif t in ('td', 'th'):
            s.o.append('')

    def handle_endtag(s, t):
        if t in ('script', 'style', 'head', 'svg', 'nav'):
            s.skip = max(0, s.skip - 1)
        elif s.skip:
            return
        elif re.fullmatch(r'h[1-6]', t) or t in ('p', 'div', 'section', 'article', 'blockquote'):
            s.o.append('\n\n')
        elif t in ('strong', 'b'):
            s.o.append('**')
        elif t in ('em', 'i'):
            s.o.append('*')
        elif t == 'code' and not s.pre:
            s.o.append('`')
        elif t == 'pre':
            s.pre = max(0, s.pre - 1); s.o.append('\n```\n\n')
        elif t == 'a' and s.href:
            s.o.append('](%s)' % s.href.pop())
        elif t in ('ul', 'ol') and s.lst:
            s.lst.pop(); s.o.append('\n')
        elif t == 'tr' and s.row is not None:
            r, s.row = s.row, None
            s.o.append('\n| ' + ' | '.join(r) + ' |' + (('\n|' + ' --- |' * len(r)) if s.first else '')); s.first = False
        elif t == 'table':
            s.first = True; s.o.append('\n\n')

    def handle_data(s, d):
        if s.skip:
            return
        d = d if s.pre else re.sub(r'\s+', ' ', d)
        if s.row is not None:
            s.row.append(d.strip().replace('|', '\\|'))
        else:
            s.o.append(d)


def html2md(t):
    p = _H(); p.feed(t)
    return re.sub(r'\n{3,}', '\n\n', ''.join(p.o)).strip() + '\n'


# ----------------------------------------------------------------------------- Org / reStructuredText / AsciiDoc / LaTeX (headings + the basics)
def org2md(t):
    out = []
    for l in t.splitlines():
        m = re.match(r'^(\*+)\s+(?:(?:TODO|DONE)\s+)?(.*)$', l)
        if m:
            out.append('#' * min(6, len(m.group(1))) + ' ' + re.sub(r'\s+:[\w:@]+:$', '', m.group(2)))
        elif re.match(r'^#\+(TITLE):', l, re.I):
            out.append('# ' + l.split(':', 1)[1].strip())
        elif l.startswith('#+'):
            continue
        else:
            out.append(re.sub(r'\[\[([^\]]+)\]\[([^\]]+)\]\]', r'[\2](\1)', l))
    return '\n'.join(out).strip() + '\n'


def rst2md(t):
    lines, out, order, i = t.splitlines(), [], [], 0
    while i < len(lines):
        l = lines[i]
        nxt = lines[i + 1] if i + 1 < len(lines) else ''
        if l.strip() and re.fullmatch(r'([=\-~^"#*+`:.\'_])\1{2,}', nxt.strip() or ' ') and len(nxt.strip()) >= len(l.strip()) - 1 and not re.fullmatch(r'([=\-~^"#*+`:.\'_])\1{2,}', l.strip()):
            ch = nxt.strip()[0]
            if ch not in order:
                order.append(ch)
            out.append('#' * min(6, order.index(ch) + 1) + ' ' + l.strip()); i += 2; continue
        out.append(re.sub(r'`([^`<]+)\s*<([^>]+)>`_', r'[\1](\2)', l)); i += 1
    return '\n'.join(out).strip() + '\n'


def adoc2md(t):
    out = []
    for l in t.splitlines():
        m = re.match(r'^(=+)\s+(.*)$', l)
        out.append('#' * min(6, len(m.group(1))) + ' ' + m.group(2) if m else re.sub(r'^\*\s', '- ', l))
    return '\n'.join(out).strip() + '\n'


def tex2md(t):
    t = re.sub(r'(?m)(?<!\\)%.*$', '', t)
    t = re.sub(r'\\(part|chapter)\*?\{([^}]*)\}', r'\n\n# \2\n\n', t)
    for i, c in enumerate(('section', 'subsection', 'subsubsection', 'paragraph')):
        t = re.sub(r'\\%s\*?\{([^}]*)\}' % c, '\n\n' + '#' * (i + 2) + r' \1' + '\n\n', t)
    t = re.sub(r'\\(?:textbf|textit|emph)\{([^}]*)\}', lambda m: '**%s**' % m.group(1) if 'textbf' in m.group(0) else '*%s*' % m.group(1), t)
    t = re.sub(r'\\item\s*', '\n- ', t)
    t = re.sub(r'\\(?:begin|end)\{[^}]*\}|\\(?:documentclass|usepackage)(?:\[[^\]]*\])?\{[^}]*\}|\\maketitle|\\tableofcontents', '', t)
    return re.sub(r'\n{3,}', '\n\n', t).strip() + '\n'


# ----------------------------------------------------------------------------- plain text with structure detection
_NUM = re.compile(r'^([\d\u09E6-\u09EF]+(?:\.[\d\u09E6-\u09EF]+){0,4})[.)]?\s+\S')
_CH2 = re.compile(r'^(chapter|part|volume|appendix|অধ্যায়|পর্ব|খণ্ড|পরিচ্ছেদ)(?=\s|$|[:.\-–—])', re.I)
_CH3 = re.compile(r'^(section|article|অনুচ্ছেদ|ধারা)(?=\s|$|[:.\-–—])', re.I)


def txt2md(t):
    lines = t.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    if sum(1 for l in lines if re.match(r'^#{1,6}\s', l)) >= 2:
        return t                                  # already Markdown-like
    ne = [l for l in lines if l.strip()]
    hard = bool(ne) and sum(len(l) <= 60 for l in ne) / len(ne) > .6 and sum(1 for l in lines if not l.strip()) < len(ne) * .5
    out, first = [], True
    for i, l in enumerate(lines):
        s = l.strip()
        pb = i == 0 or not lines[i - 1].strip(); nb = i + 1 >= len(lines) or not lines[i + 1].strip()
        if s and pb and nb and len(s) <= 100 and not s.endswith(('.', '।', ',', ';')):
            m = _NUM.match(s); lv = 0
            if m:
                lv = min(6, m.group(1).count('.') + 2)
            elif _CH2.match(s):
                lv = 2
            elif _CH3.match(s):
                lv = 3
            elif s.upper() == s and s.lower() != s and sum(c.isalpha() for c in s) >= 3:
                lv = 2
            elif first and len(s) <= 80:
                lv = 1
            if lv:
                out.append('#' * lv + ' ' + s); first = False; continue
        if s:
            first = False
        s2 = re.sub(r'^\s*[•‣▪●○◦–—]\s+', '- ', l.rstrip())
        out.append(s2 + ('  ' if hard and s2.strip() and not s2.startswith('- ') else ''))
    return '\n'.join(out).strip() + '\n'
