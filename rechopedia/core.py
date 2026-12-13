"""Rechopedia core: settings, persistent index, Bengali-aware search, rendering, watcher, file ops."""
import os, re, json, shutil, sqlite3, threading, unicodedata, bisect, heapq, posixpath, zlib
from collections import Counter, OrderedDict
from pathlib import Path
from urllib.parse import quote, unquote
import html as _html, hashlib, base64, mimetypes, time
from markdown_it import MarkdownIt
from markdown_it.token import Token
from watchdog.observers import Observer
from watchdog.events import FileSystemEventHandler

APP = Path(os.environ.get('APPDATA') or Path.home() / '.config') / 'Rechopedia'
FONTS = APP / 'fonts'
FONTS.mkdir(parents=True, exist_ok=True)
SETTINGS_F, INDEX_F = APP / 'settings.json', APP / 'index.db'
FORMAT = 4                                   # native PDF view and optional OCR projections
MD_EXT = ('.md', '.markdown')
DOC_EXT = MD_EXT + ('.txt', '.text', '.odt', '.fodt', '.ott', '.odf', '.docx', '.html', '.htm', '.org', '.rst', '.adoc', '.asciidoc', '.tex', '.pdf')
FONT_EXT = ('.ttf', '.otf', '.woff', '.woff2')
DEFAULTS = dict(root='', unibarShortcut='Alt+S', leftW=300, sort='name', mode='library', scope='', readFont='', uiFont='',
                fontSize=18, lineWidth=720, pagePad=40, fullWidth=False, hlOn=True, hlColor='y',
                showFavCount=True, askBeforeNext=True, lastDoc='', recent=[], favorites=[], readerState={}, opened={}, expanded=[])

LOCK = threading.RLock()
ROOT = None
FILES, DIRS, DOCS = {}, set(), {}            # FILES: rel -> (mtime_ns, size) | DIRS: rel set | DOCS: rel -> index entry
_wc, _sorted = Counter(), []                 # global word counts + sorted word list (suggestions)
_dirty = _counting = _ready = False
_gen = 0                                     # bumps when the library changes, aborts stale background work
_bootstrap_lock = threading.Lock()           # serialize index bootstraps when the library changes
_db = _obs = None
_set = {}
_push = lambda kind, data: None              # set by rython.py -> evaluate_js


def set_push(fn):
    global _push
    _push = fn


def us(ns):                                  # JS-safe timestamp (microseconds)
    return ns // 1000


# ---------------------------------------------------------------- settings
def settings():
    return _set


def load_settings():
    global _set
    try:
        _set = {**DEFAULTS, **json.loads(SETTINGS_F.read_text('utf-8'))}
    except Exception:
        _set = dict(DEFAULTS)


def save_settings(patch=None):
    if patch:
        _set.update({k: v for k, v in patch.items() if k in DEFAULTS})
    tmp = SETTINGS_F.with_suffix('.tmp')
    tmp.write_text(json.dumps(_set, ensure_ascii=False), 'utf-8')
    os.replace(tmp, SETTINGS_F)
    return _set


# ---------------------------------------------------------------- text helpers (Bengali-safe)
_ZW = {0x200C: None, 0x200D: None}           # ZWNJ / ZWJ ignored for matching only


def clean(s):                                # canonical form used for index + query
    return unicodedata.normalize('NFC', s).translate(_ZW)


def lower(s):                                # length-preserving lowercase so match offsets stay valid
    l = s.lower()
    return l if len(l) == len(s) else ''.join(c.lower() if len(c.lower()) == 1 else c for c in s)


def read_text(p):
    b = Path(p).read_bytes()
    if b[:2] in (b'\xff\xfe', b'\xfe\xff'):
        return b.decode('utf-16')
    return b.decode('utf-8-sig', errors='replace')


_converted = OrderedDict()
_converted_size = 0
_converted_lock = threading.RLock()
_converted_limit = 8 * 1024 * 1024
_digest_cache = {}


def document_text(rel):
    """Return Markdown source or an in-memory Markdown projection of a native document."""
    p = safe(rel)
    if p.suffix.lower() in MD_EXT:
        return read_text(p)
    st = p.stat(); path_key = str(p.resolve()); key = (path_key, st.st_mtime_ns, st.st_size)
    with _converted_lock:
        value = _converted.get(key)
        if value is not None:
            _converted.move_to_end(key)
            return value
    if p.suffix.lower() == '.pdf':
        cached = _pdf_ocr_cache_path(rel, st)
        try:
            md = cached.read_text('utf-8')
            return _remember_projection(rel, p, md, {}, st)
        except FileNotFoundError:
            pass
    from . import convert
    md, assets = convert.to_markdown(p.name, p.read_bytes())
    return _remember_projection(rel, p, md, assets, st)


def _remember_projection(rel, p, md, assets, st=None):
    global _converted_size
    st = st or p.stat()
    stem = p.stem
    for asset, blob in assets.items():
        rel_asset = asset.replace('@@STEM@@', stem)
        mime = mimetypes.guess_type(rel_asset)[0] or 'application/octet-stream'
        uri = 'data:%s;base64,%s' % (mime, base64.b64encode(blob).decode('ascii'))
        md = md.replace(quote(rel_asset), uri).replace(rel_asset, uri)
    source = '> Imported from [Open original file](%s)\n\n' % quote(p.name, safe='')
    value = source + md
    size = len(value.encode('utf-8'))
    path_key = str(p.resolve()); key = (path_key, st.st_mtime_ns, st.st_size)
    with _converted_lock:
        for old_key in [k for k in _converted if k[0] == path_key and k != key]:
            old = _converted.pop(old_key)
            _converted_size -= len(old.encode('utf-8'))
        if size <= _converted_limit:
            old = _converted.pop(key, None)
            if old is not None: _converted_size -= len(old.encode('utf-8'))
            _converted[key] = value; _converted.move_to_end(key)
            _converted_size += size
        while _converted and (_converted_size > _converted_limit or len(_converted) > 32):
            _, old = _converted.popitem(last=False)
            _converted_size -= len(old.encode('utf-8'))
    return value


def _pdf_ocr_cache_path(rel, st=None):
    p = safe(rel)
    st = st or p.stat()
    key = hashlib.sha256(('%s\0%d\0%d' % (rel, st.st_mtime_ns, st.st_size)).encode('utf-8')).hexdigest()
    return APP / 'pdf-ocr' / (key + '.md')


def _pdf_ocr_progress_path(rel, st=None):
    p = safe(rel); st = st or p.stat()
    key = hashlib.sha256(('%s\0%d\0%d' % (rel, st.st_mtime_ns, st.st_size)).encode('utf-8')).hexdigest()
    return APP / 'pdf-ocr-progress' / (key + '.json')


def pdf_ocr_progress(rel):
    p = safe(rel)
    if p.suffix.lower() != '.pdf': raise ValueError('OCR is available for PDF documents only.')
    path = _pdf_ocr_progress_path(rel, p.stat())
    try:
        state = json.loads(path.read_text('utf-8'))
        pages = state.get('pages', {}) if isinstance(state, dict) else {}
        return dict(total=max(0, int(state.get('total', 0))), completed=len(pages), pages=pages)
    except (OSError, ValueError, TypeError):
        return dict(total=0, completed=0, pages={})


def save_pdf_ocr_progress(rel, pages, total):
    p = safe(rel)
    if p.suffix.lower() != '.pdf': raise ValueError('OCR is available for PDF documents only.')
    total = max(1, min(100000, int(total)))
    merged = pdf_ocr_progress(rel)['pages']
    for item in pages:
        n, text = int(item['page']), item['text']
        if 1 <= n <= total and isinstance(text, str): merged[str(n)] = text
    if sum(len(x.encode('utf-8')) for x in merged.values()) > 8 * 1024 * 1024:
        raise ValueError('The partial OCR text exceeds the 8 MB cache limit.')
    path = _pdf_ocr_progress_path(rel, p.stat()); path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(dict(total=total, pages=merged), ensure_ascii=False), 'utf-8')
    os.replace(tmp, path)
    return dict(total=total, completed=len(merged))


def clear_pdf_ocr_progress(rel):
    p = safe(rel)
    if p.suffix.lower() == '.pdf': _pdf_ocr_progress_path(rel, p.stat()).unlink(missing_ok=True)


def save_pdf_ocr(rel, markdown):
    """Keep user-requested OCR outside the library and index it like the source PDF."""
    p = safe(rel)
    if p.suffix.lower() != '.pdf':
        raise ValueError('OCR is available for PDF documents only.')
    if not isinstance(markdown, str) or not markdown.strip():
        raise ValueError('OCR did not return any readable text.')
    if len(markdown.encode('utf-8')) > 8 * 1024 * 1024:
        raise ValueError('This OCR result is too large to cache (maximum 8 MB).')
    st = p.stat(); cache = _pdf_ocr_cache_path(rel, st)
    cache.parent.mkdir(parents=True, exist_ok=True)
    tmp = cache.with_suffix('.tmp')
    # Keep a canonical LF cache. Path.write_text() translates line endings on
    # Windows, so round-tripping cached OCR through UTF-8 bytes must normalize.
    tmp.write_bytes(markdown.replace('\r\n', '\n').replace('\r', '\n').encode('utf-8'))
    os.replace(tmp, cache)
    with _converted_lock:
        path_key = str(p.resolve())
        for key in [k for k in _converted if k[0] == path_key]:
            old = _converted.pop(key)
            global _converted_size
            _converted_size -= len(old.encode('utf-8'))
    _remember_projection(rel, p, markdown, {}, st)
    clear_pdf_ocr_progress(rel)
    upsert(rel)
    with LOCK:
        if _db:
            _db.commit()
    return render(rel)


def pdf_ocr_status(rel):
    p = safe(rel)
    if p.suffix.lower() != '.pdf':
        return False
    return _pdf_ocr_cache_path(rel, p.stat()).is_file()


def create_pdf_ocr_markdown(rel):
    """Create a standalone, indexed Markdown copy of a PDF's OCR projection."""
    p = safe(rel)
    if p.suffix.lower() != '.pdf':
        raise ValueError('OCR editing is available for PDF documents only.')
    cache = _pdf_ocr_cache_path(rel, p.stat())
    if not cache.is_file():
        raise FileNotFoundError('Run OCR on this PDF before creating an editable Markdown copy.')
    text = read_text(cache).replace('\r\n', '\n').replace('\r', '\n')
    dest = unique(p.parent, p.stem + ' - OCR.md')
    dest.write_bytes(text.encode('utf-8'))
    result = rel_of(dest)
    upsert(result)
    with LOCK:
        if _db:
            _db.commit()
    kick()
    return result


def _legacy_projection(p):
    """Hide sidecars produced by older versions when their unchanged original is present."""
    if p.suffix.lower() not in MD_EXT:
        return False
    try:
        with p.open('r', encoding='utf-8-sig', errors='replace') as f:
            head = f.read(400)
        m = re.match(r'> Imported from \[Open original file\]\(([^)]+)\)', head)
        if not m:
            return False
        target = (p.parent / unquote(m.group(1))).resolve()
        return target.is_file() and target.suffix.lower() in DOC_EXT
    except OSError:
        return False


WORD = re.compile(r'[\w\u0980-\u09FF]+')     # explicit Bengali block: \w alone splits words at vowel signs
_INL = [(re.compile(r'!?\[([^\]]*)\]\([^)]*\)'), r'\1'), (re.compile(r'<[^>\n]+>'), ' '), (re.compile(r'[*_`~|]+'), ' ')]
_LEAD = re.compile(r'^[ \t]*(?:>+|[-*+]|\d+[.)])[ \t]+')
_ATX = re.compile(r'^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$')
_FENCE = re.compile(r'^ {0,3}(```+|~~~+)')
_UNDER = re.compile(r'^ {0,3}(=+|-+)[ \t]*$')
_JUNK = re.compile(r'^[\s|:\-*_=]*$')


def _inline(s, body):
    if body:
        s = _LEAD.sub('', s)
    for rx, rep in _INL:
        s = rx.sub(rep, s)
    return ' '.join(s.split())


def analyze(raw):
    """-> (segs, body). body = searchable plain text, one source line per line.
    segs = [[level, start, end], ...] character ranges of heading lines (level 1-6); everything else is body (level 0)."""
    lines, parts, segs, pos, fence, i = raw.splitlines(), [], [], 0, None, 0
    # YAML frontmatter values remain searchable; delimiter-only lines are discarded.
    if lines and lines[0].strip() == '---':
        end = next((j for j in range(1, min(len(lines), 500)) if lines[j].strip() in ('---', '...')), None)
        if end is not None:
            lines = lines[1:end] + [''] + lines[end + 1:]
    n = len(lines)
    while i < n:
        ln, level = lines[i], 0
        fm = _FENCE.match(ln)
        if fm:                                   # fence markers are dropped, code lines stay searchable
            c = fm.group(1)[0]
            fence = c if fence is None else (None if fence == c else fence)
            i += 1
            continue
        if fence is not None:
            txt = ' '.join(ln.split())
        else:
            m = _ATX.match(ln)
            if m:
                level, txt = len(m.group(1)), _inline(m.group(2), False)
            elif (ln.strip() and i + 1 < n and _UNDER.match(lines[i + 1]) and (i == 0 or not lines[i - 1].strip())
                  and not ln.lstrip().startswith(('-', '*', '+', '>', '|', '#'))):
                level, txt = (1 if lines[i + 1].lstrip()[0] == '=' else 2), _inline(ln, False)
                i += 1                           # consume the underline
            elif _JUNK.match(ln):
                txt = ''
            else:
                txt = _inline(ln, True)
        txt = clean(txt)
        i += 1
        if level and not txt:
            continue
        if level:
            segs.append([level, pos, pos + len(txt)])
        parts.append(txt)
        pos += len(txt) + 1
    return segs, '\n'.join(parts)


# ---------------------------------------------------------------- index
def _open_db():
    global _db
    for _ in (0, 1):
        try:
            if _db:
                _db.close()
            _db = sqlite3.connect(INDEX_F, check_same_thread=False)
            _db.execute('PRAGMA cache_size=-1024')
            _db.execute('PRAGMA temp_store=FILE')
            _db.execute('PRAGMA mmap_size=0')
            _db.execute('CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT)')
            m = dict(_db.execute('SELECT k, v FROM meta'))
            if m.get('format') != str(FORMAT) or m.get('root') != str(ROOT):
                _db.execute('DROP TABLE IF EXISTS docs')
                _db.executemany('REPLACE INTO meta VALUES(?,?)', [('format', str(FORMAT)), ('root', str(ROOT))])
            _db.execute('CREATE TABLE IF NOT EXISTS docs(rel TEXT PRIMARY KEY, mtime INTEGER, size INTEGER, segs TEXT, body TEXT)')
            _db.commit()
            return
        except sqlite3.DatabaseError:        # corrupt cache: it is disposable
            if _db:
                _db.close()
            _db = None
            INDEX_F.unlink(missing_ok=True)


def _install(rel, mtime, size, segs, body, count):
    global _dirty
    low = lower(body)
    heads = [[l, body[s:e]] for l, s, e in segs]
    body_bytes = body.encode('utf-8')
    body_fields = {'body_z': zlib.compress(body_bytes, 1)} if len(body_bytes) >= 2048 else {'body': body}
    d = dict(mtime=mtime, size=size, segs=segs, starts=[x[1] for x in segs], heads=heads, **body_fields, low=low,
             hl=[lower(h) for _, h in heads], nm=lower(clean(rel)))
    with LOCK:
        old = DOCS.get(rel)
        if count and old:
            _wc.subtract(WORD.findall(old['low']))
        DOCS[rel] = d
        if count:
            _wc.update(WORD.findall(low))
            _dirty = True


def _body(d):
    """Materialize original-case text only while creating a search result."""
    return d.get('body') if 'body' in d else zlib.decompress(d['body_z']).decode('utf-8')


def upsert(rel, generation=None):
    st = (ROOT / rel).stat()
    source = document_text(rel)
    if (ROOT / rel).suffix.lower() not in MD_EXT:
        source = source.split('\n\n', 1)[1] if source.startswith('> Imported from [Open original file]') and '\n\n' in source else source
    segs, body = analyze(source)
    with LOCK:
        if generation is not None and generation != _gen:
            return
        _install(rel, st.st_mtime_ns, st.st_size, segs, body, _counting)
        if _db:
            _db.execute('REPLACE INTO docs VALUES(?,?,?,?,?)', (rel, st.st_mtime_ns, st.st_size, json.dumps(segs), body))


def drop(rel):
    global _dirty
    with LOCK:
        d = DOCS.pop(rel, None)
        if d and _counting:
            _wc.subtract(WORD.findall(d['low']))
            _dirty = True
        if _db:
            _db.execute('DELETE FROM docs WHERE rel=?', (rel,))


def walk(root):
    files, dirs = {}, set()

    def rec(dp, prefix):
        try:
            it = list(os.scandir(dp))
        except OSError:
            return
        for e in it:
            if e.name.startswith('.'):
                continue
            rel = prefix + e.name
            try:
                if e.is_dir(follow_symlinks=False):
                    dirs.add(rel)
                    rec(e.path, rel + '/')
                elif e.name.lower().endswith(DOC_EXT) and not _legacy_projection(Path(e.path)):
                    st = e.stat()
                    files[rel] = (st.st_mtime_ns, st.st_size)
            except OSError:
                pass
    rec(str(root), '')
    return files, dirs


def reconcile():
    """Stat-walk the library and re-parse ONLY new/changed files; drop vanished ones."""
    g = _gen
    files, dirs = walk(ROOT)
    with LOCK:
        if g != _gen:
            return [], []
        FILES.clear(); FILES.update(files); DIRS.clear(); DIRS.update(dirs)
        stale = [r for r in DOCS if r not in files]
        todo = [r for r, (m, s) in files.items() if r not in DOCS or DOCS[r]['mtime'] != m or DOCS[r]['size'] != s]
    for r in stale:
        with LOCK:
            if g != _gen: return [], []
            drop(r)
    for i, r in enumerate(todo):
        if g != _gen:
            return [], []
        try:
            upsert(r, generation=g)
        except Exception:
            pass
        if i % 20 == 0:
            _push('progress', dict(done=i, total=len(todo)))
        if i % 200 == 199:
            with LOCK:
                _db.commit()
    with LOCK:
        if _db:
            _db.commit()
    return todo, stale


def _build_words(generation=None):
    global _counting, _dirty
    c = Counter()
    for d in DOCS.values():
        c.update(WORD.findall(d['low']))
    with LOCK:
        if generation is not None and generation != _gen:
            return False
        _wc.clear(); _wc.update(c); _counting = True; _dirty = True
        return True


def _bootstrap(load, g):
    global _ready
    with _bootstrap_lock:
        try:
            if g != _gen: return
            if load:
                with LOCK:
                    if g != _gen: return
                    _open_db()
                with LOCK:
                    if g != _gen: return
                    _start_watch()
                for rel, m, s, h, b in _db.execute('SELECT rel, mtime, size, segs, body FROM docs'):
                    with LOCK:
                        if g != _gen: return
                        _install(rel, m, s, json.loads(h), b, False)
            if g != _gen: return
            reconcile()
            if g != _gen: return
            if not _build_words(generation=g): return
            with LOCK:
                if g != _gen: return
                _ready = True
            _push('ready', dict(count=len(FILES)))
        except Exception as e:
            if g == _gen: _push('error', 'Index error: %s' % e)


def open_library(root):
    global ROOT, _ready, _counting, _gen
    root = Path(root)
    if not root.is_dir():
        raise ValueError('That folder does not exist.')
    _stop_watch()
    with LOCK:
        _gen += 1
        ROOT, _ready, _counting = root, False, False
        DOCS.clear(); _wc.clear()
        f, d = walk(root)
        FILES.clear(); FILES.update(f); DIRS.clear(); DIRS.update(d)
    save_settings(dict(root=str(root)))
    threading.Thread(target=_bootstrap, args=(True, _gen), daemon=True).start()


def reindex_all():
    global _ready, _counting, _gen
    with LOCK:
        _gen += 1
        _ready = _counting = False
        DOCS.clear(); _wc.clear()
        _db.execute('DELETE FROM docs'); _db.commit()
    threading.Thread(target=_bootstrap, args=(False, _gen), daemon=True).start()


def boot():
    load_settings()
    r = _set.get('root')
    if r and os.path.isdir(r):
        open_library(r)


def tree(fresh=False):
    if fresh and ROOT:
        f, d = walk(ROOT)
        with LOCK:
            FILES.clear(); FILES.update(f); DIRS.clear(); DIRS.update(d)
    with LOCK:
        return dict(files=[[r, us(m), s] for r, (m, s) in FILES.items()], dirs=sorted(DIRS))


# ---------------------------------------------------------------- watcher (debounced, delta-based)
_pending, _tries, _pl, _timer = set(), Counter(), threading.Lock(), None


class _H(FileSystemEventHandler):
    def on_any_event(self, e):
        if e.event_type in ('created', 'deleted', 'modified', 'moved'):
            for p in (e.src_path, getattr(e, 'dest_path', '')):
                if p:
                    _sched(p)


def _sched(path=''):
    global _timer
    with _pl:
        _pending.add(path)
        if _timer:
            _timer.cancel()
        _timer = threading.Timer(0.4, _flush)
        _timer.daemon = True
        _timer.start()


def kick():                                  # ask for a full reconcile (after our own file operations)
    _sched('')


def _start_watch():
    global _obs
    _stop_watch()
    _obs = Observer()
    _obs.daemon = True
    _obs.schedule(_H(), str(ROOT), recursive=True)
    _obs.start()


def _stop_watch():
    global _obs
    if _obs:
        try:
            _obs.stop()
        except Exception:
            pass
        _obs = None


def _flush():
    with _pl:
        ps = list(_pending); _pending.clear()
    if ROOT is None:
        return
    upd, dele, full = [], [], False
    for p in ps:
        if not p:
            full = True; continue
        b = os.path.basename(p)
        if b.startswith(('.', '~')) or b.lower().endswith(('.tmp', '.crdownload', '.part')):
            continue
        if not p.lower().endswith(MD_EXT):   # a folder (or anything else) changed -> reconcile
            full = True; continue
        rel = os.path.relpath(p, ROOT).replace('\\', '/')
        if rel.startswith('..') or any(x.startswith('.') for x in rel.split('/')):
            continue
        try:
            st = os.stat(p)
        except OSError:                      # deleted / renamed away
            with LOCK:
                gone = FILES.pop(rel, None) is not None
            if rel in DOCS:
                drop(rel); gone = True
            if gone:
                dele.append(rel)
            continue
        with LOCK:
            FILES[rel] = (st.st_mtime_ns, st.st_size)
        d = DOCS.get(rel)
        if d and d['mtime'] == st.st_mtime_ns and d['size'] == st.st_size:
            continue                         # our own save, or a no-op touch
        try:
            upsert(rel)
        except Exception:                    # half-written file: retry shortly
            if _tries[rel] < 3:
                _tries[rel] += 1; _sched(p)
            continue
        _tries.pop(rel, None)
        upd.append([rel, us(st.st_mtime_ns), st.st_size])
    if full:
        reconcile()
        _push('tree', tree())
    elif upd or dele:
        with LOCK:
            if _db:
                _db.commit()
        _push('change', dict(upd=upd, dele=dele, dirs=sorted(DIRS)))


# ---------------------------------------------------------------- search
def _mark(ch):
    return unicodedata.category(ch)[0] == 'M'


def snippet(body, pos, qlen, w=70):
    s, e = max(0, pos - w), min(len(body), pos + qlen + w)
    while s > 0 and (_mark(body[s]) or body[s - 1] == '\u09cd'):   # never cut inside a grapheme / conjunct
        s -= 1
    while e < len(body) and (_mark(body[e]) or body[e - 1] == '\u09cd'):
        e += 1
    return ('…' if s else '') + ' '.join(body[s:e].split()) + ('…' if e < len(body) else '')


def search(q, limit=150):
    terms = list(dict.fromkeys(lower(clean(q)).split()))
    if not terms:
        return dict(results=[], total=0, terms=[])
    out = []
    with LOCK:
        for rel, d in DOCS.items():
            sc = cnt = 0; hit = ''; pos = -1; plen = 0
            bn = d['nm'].rsplit('/', 1)[-1]
            for t in terms:
                c = d['low'].count(t)
                h = next((i for i, x in enumerate(d['hl']) if t in x), -1)
                inb, inp = t in bn, t in d['nm']
                if not (c or inp or h >= 0):
                    break
                sc += (100 if inb else 40 if inp else 0) + (30 if h >= 0 else 0) + min(c, 50)
                cnt += c
                if h >= 0 and not hit:
                    hit = d['heads'][h][1]
                if c and pos < 0:
                    pos, plen = d['low'].find(t), len(t)
            else:
                out.append(dict(rel=rel, score=sc, count=cnt, heading=hit,
                                snippet=snippet(_body(d), pos, plen) if pos >= 0 else ''))
    out.sort(key=lambda r: (-r['score'], r['rel'].lower()))
    return dict(results=out[:limit], total=len(out), terms=terms)


def suggest(prefix, n=6):
    """Whole-word completions learned from the user's own library (always valid graphemes)."""
    global _sorted, _dirty
    p = lower(clean(prefix))
    if not p or not _counting:
        return []
    with LOCK:
        if _dirty:
            _sorted = sorted(w for w, c in _wc.items() if c > 0 and len(w) > 1)
            _dirty = False
        i, cand = bisect.bisect_left(_sorted, p), []
        while i < len(_sorted) and _sorted[i].startswith(p) and len(cand) < 3000:
            if _sorted[i] != p:
                cand.append((_wc[_sorted[i]], _sorted[i]))
            i += 1
    return [w for _, w in heapq.nlargest(n, cand)]


# ---------------------------------------------------------------- render
_md = MarkdownIt('commonmark', {'html': False}).enable(['table', 'strikethrough'])
_ABS = re.compile(r'^(?:[a-z][a-z0-9+.-]*:|//|#)', re.I)


def safe(rel):
    root = ROOT.resolve()
    p = (root / rel).resolve()
    if p != root and root not in p.parents:
        raise ValueError('Path is outside the library')
    return p


def rel_of(p):
    return Path(p).resolve().relative_to(ROOT.resolve()).as_posix()


def _hints(frag):
    return dict(kv.split('=', 1) for kv in frag.split('&') if '=' in kv)


def render(rel):
    raw, base, n, env = document_text(rel), posixpath.dirname(rel), 0, {}
    toks = _md.parse(raw, env)
    for t in toks:
        if t.type == 'heading_open':
            t.attrSet('id', 'h%d' % n); n += 1
        elif t.type == 'paragraph_open' and t.map:
            # Keep a stable bridge from the rendered paragraph to its Markdown
            # source line so images can be dragged into the paragraph they wrap.
            t.attrSet('data-md-line', str(t.map[0]))
        elif t.type == 'inline' and t.children:
            for c in t.children:
                if c.type == 'image':
                    path, _, frag = (c.attrGet('src') or '').partition('#')
                    c.meta = dict(hints=_hints(frag))
                    if not _ABS.match(path):
                        path = '/rch/raw?p=' + quote(posixpath.normpath(posixpath.join(base, unquote(path))))
                    c.attrSet('src', path)
                    hints = c.meta['hints']
                    align = {'l': 'left', 'r': 'right'}.get(hints.get('a', 'r'))
                    width = min(100, max(10, int(hints.get('w', 50)))) if str(hints.get('w', '50')).isdigit() else 50
                    if align:
                        gap = 'margin-right:1em' if align == 'left' else 'margin-left:1em'
                        c.attrSet('data-rch-align', align[0])
                        c.attrSet('style', f'float:{align};width:{width}%;{gap};margin-bottom:.5em')
                elif c.type == 'link_open':
                    h = c.attrGet('href') or ''
                    if not _ABS.match(h) and unquote(h.split('#')[0]).lower().endswith(MD_EXT):
                        c.attrSet('data-md', posixpath.normpath(posixpath.join(base, unquote(h.split('#')[0]))))
                    elif not _ABS.match(h) and posixpath.splitext(unquote(h.split('#')[0]).lower())[1] in ('.pdf', '.txt', '.text', '.odt', '.fodt', '.ott', '.odf', '.docx', '.html', '.htm', '.org', '.rst', '.adoc', '.asciidoc', '.tex'):
                        c.attrSet('data-file', posixpath.normpath(posixpath.join(base, unquote(h.split('#')[0]))))
    out, i = [], 0
    while i < len(toks):                         # a paragraph that is only an image (+hints/caption) becomes a <figure>
        t = toks[i]
        if (t.type == 'paragraph_open' and i + 2 < len(toks) and toks[i + 1].type == 'inline' and toks[i + 2].type == 'paragraph_close'
                and len(toks[i + 1].children or []) == 1 and toks[i + 1].children[0].type == 'image'):
            c = toks[i + 1].children[0]; h = (c.meta or {}).get('hints', {}); cap = c.attrGet('title') or ''
            if h or cap:
                w = min(100, max(10, int(h.get('w', 100) or 100))) if str(h.get('w', '100')).isdigit() else 100
                a = {'l': 'l', 'r': 'r', 'c': 'c', 'f': 'f'}.get(h.get('a', 'f'), 'f')
                line = t.map[0] if t.map else 0
                html = ('<figure class="rch-fig a-%s" data-md-line="%d" style="--w:%d%%"><img src="%s" alt="%s" loading="lazy">%s<button class="rch-img-adjust" type="button" aria-label="Adjust image">Adjust</button></figure>\n'
                        % (a, line, w, _html.escape(c.attrGet('src')), _html.escape(c.content or cap), ('<figcaption>%s</figcaption>' % _html.escape(cap)) if cap else ''))
                tk = Token('html_block', '', 0); tk.content = html
                out.append(tk); i += 3
                continue
        out.append(t); i += 1
    return _md.renderer.render(out, _md.options, env)


# ---------------------------------------------------------------- save + file operations
def save(rel, text, base_mtime, force=False):
    if Path(rel).suffix.lower() not in MD_EXT:
        raise ValueError('Original imported files are read-only. Save the converted view as a new Markdown file to edit it.')
    p = safe(rel)
    old = p.read_bytes() if p.exists() else b''
    if not force and p.exists() and us(p.stat().st_mtime_ns) != base_mtime:
        return dict(conflict=True)
    if b'\r\n' in old:
        text = text.replace('\r\n', '\n').replace('\n', '\r\n')   # keep the file's own line endings
    tmp = p.with_name('.~' + p.name)
    tmp.write_bytes(text.encode('utf-8'))
    os.replace(tmp, p)
    upsert(rel)
    with LOCK:
        _db.commit()
        st = p.stat()
        FILES[rel] = (st.st_mtime_ns, st.st_size)
    return dict(mtime=us(st.st_mtime_ns))


def unique(dirp, name):
    p, (stem, ext), i = Path(dirp) / name, os.path.splitext(name), 2
    while p.exists():
        p = Path(dirp) / ('%s (%d)%s' % (stem, i, ext)); i += 1
    return p


def op(kind, rel='', to=''):
    if kind == 'newfile':
        q = unique(safe(rel) if rel else ROOT, 'Untitled.md')
        q.write_text('# Untitled\n\n', 'utf-8')
    elif kind == 'mkdir':
        q = unique(safe(rel) if rel else ROOT, to or 'New Folder')
        q.mkdir()
    else:
        p = safe(rel)
        if kind == 'rename':
            if any(c in to for c in '\\/:*?"<>|') or not to.strip():
                raise ValueError('That name is not allowed.')
            if p.is_file() and not to.lower().endswith(MD_EXT):
                to += p.suffix or '.md'
            q = p.with_name(to)
            if q.exists():
                raise FileExistsError
            p.rename(q)
        elif kind == 'move':
            dest = safe(to) if to else ROOT.resolve()
            dest.mkdir(parents=True, exist_ok=True)
            q = unique(dest, p.name)
            shutil.move(str(p), str(q))
        elif kind == 'delete':
            from send2trash import send2trash
            ocr_cache = _pdf_ocr_cache_path(rel, p.stat()) if p.suffix.lower() == '.pdf' else None
            ocr_progress = _pdf_ocr_progress_path(rel, p.stat()) if p.suffix.lower() == '.pdf' else None
            send2trash(str(p)); q = None      # Recycle Bin, never permanent
            if ocr_cache:
                try: ocr_cache.unlink()
                except FileNotFoundError: pass
                try: ocr_progress.unlink(missing_ok=True)
                except OSError: pass
        else:
            raise ValueError('Unknown operation')
    if kind in ('rename', 'move') and q:
        annot_rehome(rel, rel_of(q))
    kick()
    return rel_of(q) if q else ''


def _digest(data):
    return hashlib.sha256(data).hexdigest()


def _disk_digest(path, st):
    key = (str(path.resolve()), st.st_mtime_ns, st.st_size)
    value = _digest_cache.get(key)
    if value:
        return value
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b''):
            h.update(chunk)
    value = h.hexdigest(); _digest_cache[key] = value
    if len(_digest_cache) > 4096:
        _digest_cache.clear(); _digest_cache[key] = value
    return value


def _find_duplicate(data, seen=None, candidates=None):
    digest = _digest(data)
    if seen and digest in seen:
        return seen[digest], digest
    files = candidates if candidates is not None else walk(ROOT)[0]
    if candidates is not None:
        files = {rel: (0, len(data)) for rel in candidates.get(len(data), [])}
    for rel, (_, size) in files.items():
        if size != len(data):
            continue
        p = ROOT / rel
        try:
            if _disk_digest(p, p.stat()) == digest:
                return rel, digest
        except OSError:
            continue
    return '', digest


def import_blob(name, data, folder='', seen=None):
    """Keep the original once; searchable/rendered conversions live in memory and the index."""
    from . import convert
    if not ROOT:
        raise ValueError('Choose a library folder before importing files.')
    name = os.path.basename(str(name).replace('\\', '/'))
    ext = os.path.splitext(name)[1].lower()
    if ext not in DOC_EXT:
        raise ValueError('Unsupported document format: ' + (ext or '(no extension)'))
    candidates = seen.get('__files_by_size__') if seen is not None else None
    duplicate, digest = _find_duplicate(data, seen, candidates)
    if duplicate:
        if seen is not None:
            seen[digest] = duplicate
        return duplicate, True
    # Parse before copying so broken or unsupported documents never leave a half-import.
    converted = convert.to_markdown(name, data) if ext not in MD_EXT else None
    dest = safe(folder) if folder else ROOT.resolve()
    if not dest.is_dir():
        raise ValueError('The selected library folder no longer exists.')
    original = unique(dest, name)
    original.write_bytes(data)
    rel = rel_of(original)
    st = original.stat(); _digest_cache[(str(original.resolve()), st.st_mtime_ns, st.st_size)] = digest
    with _converted_lock:
        path_key = str(original.resolve())
        for key in [k for k in _converted if k[0] == path_key]:
            old = _converted.pop(key)
            global _converted_size
            _converted_size -= len(old.encode('utf-8'))
    if seen is not None:
        seen[digest] = rel
        seen.setdefault('__files_by_size__', {}).setdefault(len(data), []).append(rel)
    if converted is not None:
        _remember_projection(rel, original, *converted, st)
    return rel, False


def import_paths(paths, folder=''):
    out, errs, duplicates, seen = [], [], 0, {}
    seen['__files_by_size__'] = {}
    for rel, (_, size) in walk(ROOT)[0].items():
        seen['__files_by_size__'].setdefault(size, []).append(rel)
    for s in paths:
        try:
            rel, duplicate = import_blob(os.path.basename(s), Path(s).read_bytes(), folder, seen)
            out.append(rel); duplicates += int(duplicate)
        except Exception as e:
            errs.append([os.path.basename(s), str(e)])
    reconcile()
    return out, errs, duplicates


def import_text(name, text, folder=''):
    rel, duplicate = import_blob(name, text.encode('utf-8'), folder)
    reconcile()
    return rel, duplicate


def import_b64(name, b64, folder=''):
    rel, duplicate = import_blob(name, base64.b64decode(b64), folder)
    reconcile()
    return rel, duplicate


# ---------------------------------------------------------------- fonts
def fonts():
    return [dict(family=p.stem, file=p.name) for p in sorted(FONTS.iterdir()) if p.suffix.lower() in FONT_EXT]


def add_fonts(paths):
    n = 0
    for s in paths:
        s = Path(s)
        if s.suffix.lower() in FONT_EXT and s.is_file():
            shutil.copy2(s, FONTS / s.name); n += 1
    return n


def fonts_css():
    fm = {'.ttf': 'truetype', '.otf': 'opentype', '.woff': 'woff', '.woff2': 'woff2'}
    return '\n'.join('@font-face{font-family:"%s";src:url("/rch/fontfile/%s") format("%s");font-display:swap}'
                     % (f['family'], quote(f['file']), fm[Path(f['file']).suffix.lower()]) for f in fonts())


# ---------------------------------------------------------------- hierarchy: outline + level-aware global search
def outline(rel):
    """Heading tree of one document (levels H1-H6; body is the implicit lowest level)."""
    segs, body = analyze(document_text(rel))
    root, stack = [], []
    for k, (lv, s, e) in enumerate(segs):
        nxt = segs[k + 1][1] if k + 1 < len(segs) else len(body)
        pv = next((x for x in body[e + 1:nxt].split('\n') if x.strip()), '')
        node = dict(hn=k, level=lv, text=body[s:e], preview=pv[:140], children=[])
        while stack and stack[-1]['level'] >= lv:
            stack.pop()
        (stack[-1]['children'] if stack else root).append(node)
        stack.append(node)
    intro = next((x for x in body[:segs[0][1]].split('\n') if x.strip()), '') if segs else ''
    return dict(tree=root, intro=intro[:140], count=len(segs))


def _positions(d, t, allowed, cap=40):
    low, segs, starts, out = d['low'], d['segs'], d['starts'], []
    if len(allowed) >= 7:
        p, g = low.find(t), 0
        while p >= 0 and len(out) < cap:
            out.append(p); p = low.find(t, p + len(t))
        return out
    for lv, s, e in segs:
        if lv in allowed:
            p = low.find(t, s, e)
            while p >= 0 and len(out) < cap:
                out.append(p); p = low.find(t, p + len(t), e)
    if 0 in allowed:
        p, guard = low.find(t), 0
        while p >= 0 and len(out) < cap and guard < 3000:
            i = bisect.bisect_right(starts, p) - 1
            if i < 0 or p >= segs[i][2]:
                out.append(p)
            p, guard = low.find(t, p + len(t)), guard + 1
    return sorted(out)


_STOP = set('a an the and or but if then else of to in on at by for from with about as into over after before between is are was were be been being do does did have has had it its this that these those i me my we our you your he she they them their what which who whom where when why how can could would should will may might not no yes'.split()) | {'এবং','কিন্তু','যে','যা','এর','একটি','একটা','এই','সেই','হয়','হয়','ছিল','করতে','করে'}

def _query_words(q):
    return list(dict.fromkeys(WORD.findall(lower(clean(q).replace('–', ' ').replace('—', ' ')))))

def _phrase_present(text, words):
    if not words:
        return False
    toks = [lower(x) for x in WORD.findall(clean(text))]
    n = len(words)
    return any(toks[i:i+n] == words for i in range(max(0, len(toks)-n+1)))

def usearch(q, levels=None, limit=300, per_doc=5, current_pdf=''):
    """Rank all indexed, readable non-PDF files in the selected library. Markdown results lead,
    then other readable text/document formats follow. Exact ordered phrases rank first, complete keyword sets second,
    and natural-language queries may fall back to >=60% keyword coverage (minimum two terms).
    Headings/body are searched in their indexed ranges; filename and YAML frontmatter remain searchable.
    PDF files are excluded because the foreground PDF.js viewer owns PDF text Find and navigation.
    """
    q = clean(q).strip()
    query = _query_words(q)
    if not query:
        return dict(results=[], total=0, terms=[], counts={})
    allowed = set(range(7)) if levels is None else {int(x) for x in levels}
    if not allowed:
        allowed = set()
    sentence = len(query) >= 4 or len(q) >= 36
    keywords = [t for t in query if t not in _STOP] or query
    required = keywords if sentence else query
    threshold = max(2, (len(required) * 3 + 4) // 5) if sentence and len(required) > 2 else len(required)
    docs, counts = [], Counter()
    with LOCK:
        for rel, d in DOCS.items():
            ext = Path(rel).suffix.lower()
            if ext == '.pdf' or ext not in DOC_EXT:
                continue
            term_positions = [_positions(d, t, allowed) for t in required]
            present = [bool(ps) for ps in term_positions]
            coverage = sum(present)
            fn = d['nm']
            filename_hit = any(t in fn for t in required)
            if filename_hit and required:
                # A name match is a valid result; it does not authorize unrelated body-only results.
                present[required.index(next(t for t in required if t in fn))] = True
                coverage = sum(present)
            if coverage < threshold:
                continue
            all_terms = coverage == len(required)
            ordered = bool(term_positions[0]) if len(query) == 1 else False
            body = _body(d)
            if len(query) > 1:
                ordered = _phrase_present(body, query)
            tier = 2 if all_terms else 3
            if ordered:
                tier = 1
            # proximity: smaller span between first hits means the keywords are discussed together.
            firsts = [ps[0] for ps in term_positions if ps]
            span = max(firsts) - min(firsts) if len(firsts) > 1 else 0
            score = (100000 if tier == 1 else 50000 if tier == 2 else 20000) + coverage * 100 - min(span, 10000) / 100
            if all(t in fn for t in required): score += 80
            elif filename_hit: score += 25
            rows, seen, pdf_page_hits = [], Counter(), Counter()
            primary = next((i for i, ps in enumerate(term_positions) if ps), -1)
            positions = term_positions[primary] if primary >= 0 else []
            if not positions and filename_hit: positions = [-1]
            for p0 in positions:
                if len(rows) >= per_doc: break
                if p0 < 0:
                    rows.append(dict(rel=rel, level=0, hn=-1, ht='', hl=0, occ=0, path=[], snippet=rel,
                                     tier=tier, coverage=coverage, total_terms=len(required), filename=True))
                    continue
                i = bisect.bisect_right(d['starts'], p0) - 1
                segs = d['segs']
                page = None
                # PDF documents are intentionally not ranked here. Their native
                # embedded text is searched with PDF.js Find in the foreground viewer.
                page_match = pdf_page_hits[page] if page is not None else None
                if page is not None: pdf_page_hits[page] += 1
                lv = segs[i][0] if i >= 0 and p0 < segs[i][2] else 0
                counts[lv] += 1
                chain, cur, k = [], 7, i
                while k >= 0 and cur > 1:
                    if segs[k][0] < cur:
                        chain.append(k); cur = segs[k][0]
                    k -= 1
                rows.append(dict(rel=rel, level=lv, hn=i, ht=body[segs[i][1]:segs[i][2]] if i >= 0 else '',
                                 hl=segs[i][0] if i >= 0 else 0, occ=seen[i],
                                 path=[body[segs[x][1]:segs[x][2]] for x in reversed(chain)],
                                 snippet=snippet(body, p0, len(required[primary]) if primary >= 0 else 1),
                                 tier=tier, coverage=coverage, total_terms=len(required), page=page,
                                 page_match=page_match, match_term=required[primary] if primary >= 0 else ''))
                if i >= 0: seen[i] += 1
            rows.sort(key=lambda r: (r['level'] or 99, r.get('hn', -1), r.get('occ', 0)))
            # Keep Markdown as the primary corpus while still making imported/plain
            # text formats discoverable through the same ranked search.
            docs.append((0 if ext in MD_EXT else 1, -score, rel.lower(), rows))
    docs.sort(key=lambda x: (x[0], x[1], x[2]))
    flat = [r for _, _, _, rows in docs for r in rows]
    return dict(results=flat[:limit], total=len(flat), terms=query, counts=dict(counts))


# ---------------------------------------------------------------- annotations (highlights + comments), stored beside the app data, never in the .md
ANN = APP / 'annotations'
ANN.mkdir(exist_ok=True)


def _ann_path(rel):
    return ANN / (hashlib.sha1(rel.encode('utf-8')).hexdigest() + '.json')


def annot_load(rel):
    try:
        return json.loads(_ann_path(rel).read_text('utf-8')).get('items', [])
    except Exception:
        return []


def annot_all():
    """Return comments from every indexed Markdown file for the global comments pane."""
    out = []
    for p in ANN.glob('*.json'):
        try:
            data = json.loads(p.read_text('utf-8'))
            rel = data.get('rel', '')
            if rel not in FILES:
                continue
            out.extend(dict(a, rel=rel) for a in data.get('items', []) if a.get('k') == 'cm')
        except Exception:
            continue
    return out


def annot_save(rel, items):
    p = _ann_path(rel)
    if not items:
        p.unlink(missing_ok=True)
        return
    tmp = p.with_suffix('.tmp')
    tmp.write_text(json.dumps(dict(rel=rel, items=items), ensure_ascii=False), 'utf-8')
    os.replace(tmp, p)


def annot_rehome(old, new):
    """A file or folder was renamed/moved: keep its annotations attached."""
    for p in list(ANN.glob('*.json')):
        try:
            data = json.loads(p.read_text('utf-8'))
        except Exception:
            continue
        r = data.get('rel', '')
        if r == old or r.startswith(old + '/'):
            annot_save(new + r[len(old):], data.get('items', []))
            p.unlink(missing_ok=True)


# ---------------------------------------------------------------- assets (images inserted from the editor)
def save_asset(rel, name, data, overwrite=False):
    """Stores an image next to the document in assets/. Returns the path relative to the document."""
    folder = safe(posixpath.dirname(rel)) if posixpath.dirname(rel) else ROOT.resolve()
    ad = folder / 'assets'
    ad.mkdir(exist_ok=True)
    name = re.sub(r'[^\w.\-]+', '_', os.path.basename(name)) or 'image'
    p = ad / name if overwrite else unique(ad, name)
    p.write_bytes(data)
    return 'assets/' + p.name


# ---------------------------------------------------------------- export
_EXPORT_CSS = ('body{font:17px/1.8 Georgia,"Nirmala UI","Shonar Bangla",serif;max-width:760px;margin:40px auto;padding:0 24px;color:#1d1d1f}'
               'h1,h2,h3,h4,h5,h6{font-family:"Segoe UI","Nirmala UI",sans-serif;line-height:1.35;margin:1.8em 0 .5em}'
               'pre,code{background:#f4f4f6;border-radius:6px}pre{padding:12px;overflow:auto}code{padding:.1em .35em}'
               'blockquote{border-left:3px solid #ddd;margin:1em 0;padding:.1em 1em;color:#666}table{border-collapse:collapse}'
               'td,th{border-bottom:1px solid #ddd;padding:6px 12px;text-align:left}img{max-width:100%;border-radius:8px}'
               '.rch-fig{border:1px solid #ddd;border-radius:12px;padding:6px;margin:1em 0;width:var(--w)}.rch-fig img{width:100%;display:block}'
               '.rch-fig.a-l{float:left;margin-right:1.2em}.rch-fig.a-r{float:right;margin-left:1.2em}.rch-fig.a-c,.rch-fig.a-f{margin-left:auto;margin-right:auto}'
               'figcaption{font:13px sans-serif;color:#666;padding:6px 4px 2px;text-align:center}h1,h2,h3{clear:both}'
               '.notes{border-top:1px solid #ddd;margin-top:3em;font-size:15px}.notes q{display:block;border-left:3px solid #f5c400;padding-left:10px;margin:.8em 0 .2em}'
               '.notes p{margin:0 0 0 13px;color:#444}')


def _notes(rel):
    return [a for a in annot_load(rel) if a.get('k') in ('hl', 'cm')]


def export_doc(rel, fmt, dest):
    src = document_text(rel)
    notes = _notes(rel)
    title = posixpath.splitext(posixpath.basename(rel))[0]
    if fmt == 'md':
        out = src.rstrip() + '\n'
        if notes:
            out += '\n\n---\n\n## Highlights & comments\n\n' + '\n'.join(
                '> %s\n%s\n' % (a['q'].replace('\n', ' '), ('\n%s\n' % a['note']) if a.get('note') else '') for a in notes)
    elif fmt == 'notes':
        out = '# Notes — %s\n\n' % title + '\n'.join(
            '> %s\n%s\n' % (a['q'].replace('\n', ' '), ('\n%s\n' % a['note']) if a.get('note') else '') for a in notes) if notes else '# Notes — %s\n\n(no highlights or comments)\n' % title
    elif fmt == 'txt':
        out = analyze(src)[1] + '\n'
    elif fmt == 'html':
        body = render(rel)
        def inline(m):
            try:
                p = safe(unquote(m.group(1)))
                return 'src="data:%s;base64,%s"' % (mimetypes.guess_type(str(p))[0] or 'image/png', base64.b64encode(p.read_bytes()).decode())
            except Exception:
                return m.group(0)
        body = re.sub(r'src="/rch/raw\?p=([^"]+)"', inline, body)
        extra = ''
        if notes:
            extra = '<section class="notes"><h2>Highlights &amp; comments</h2>' + ''.join(
                '<q>%s</q>%s' % (_html.escape(a['q']), ('<p>%s</p>' % _html.escape(a['note'])) if a.get('note') else '') for a in notes) + '</section>'
        out = '<!doctype html><meta charset="utf-8"><title>%s</title><style>%s</style>%s%s' % (_html.escape(title), _EXPORT_CSS, body, extra)
    else:
        raise ValueError('Unknown export format')
    Path(dest).write_bytes(out.encode('utf-8'))
    return str(dest)

