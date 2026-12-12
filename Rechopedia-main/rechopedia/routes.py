"""Flask blueprint: every Rechopedia endpoint lives under /rch/*"""
import os, subprocess, webbrowser, base64, posixpath
from urllib.parse import quote_plus
from functools import wraps
from pathlib import Path
from flask import Blueprint, request, jsonify, send_file, Response
from . import core

bp = Blueprint('rch', __name__, url_prefix='/rch')
HERE = Path(__file__).parent


def api(fn):
    @wraps(fn)
    def w(*a, **k):
        try:
            return fn(*a, **k)
        except FileExistsError:
            return jsonify(ok=False, error='An item with that name already exists.')
        except FileNotFoundError:
            return jsonify(ok=False, error='That file could not be found.')
        except PermissionError:
            return jsonify(ok=False, error='Windows denied access (is the file open in another program?).')
        except Exception as e:
            return jsonify(ok=False, error=str(e))
    return w


def body():
    return request.get_json(silent=True) or {}


def _bundle(names, mime):
    txt = '\n'.join((HERE / n).read_text('utf-8') for n in names if (HERE / n).exists())
    return Response(txt, mimetype=mime, headers={'Cache-Control': 'no-cache'})


@bp.get('/app.js')                               # order matters: adapter -> app -> features -> studio
def _js():
    return _bundle(['adapter.js', 'app.js', 'features.js', 'studio.js'], 'text/javascript')


@bp.get('/app.css')
def _css():
    return _bundle(['app.css', 'features.css'], 'text/css')


@bp.get('/logo.svg')
def _logo():
    light = request.args.get('theme') == 'light'
    color = '#008b8b' if light else '#00f2ff'
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="{color}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10 19h4v-6c8 0 14 2.3 18 6.5 4-4.2 10-6.5 18-6.5v6h4a5 5 0 0 1 5 5v25a5 5 0 0 1-5 5H36c-2.5 3-5.5 3-8 0H10a5 5 0 0 1-5-5V24a5 5 0 0 1 5-5Z"/><path d="M14 18v30h14m4-28v31m0-31c-4-4-10-6-18-6m18 37c4-4 10-6 18-6V18m-32 0v30m24-24c5-2 11 0 12 5 1 5-3 8-9 11-5 3-8 6-8 10h15"/><path d="M19 14v12l4-3 4 3V15"/></svg>'''
    return Response(svg, mimetype='image/svg+xml', headers={'Cache-Control': 'no-cache'})


@bp.get('/fonts.css')
def _fonts_css():
    return Response(core.fonts_css(), mimetype='text/css', headers={'Cache-Control': 'no-cache'})


@bp.get('/fontfile/<path:name>')
def _fontfile(name):
    return send_file(core.FONTS / os.path.basename(name))


@bp.get('/raw')
@api
def _raw():
    return send_file(core.safe(request.args['p']), max_age=0)


@bp.get('/state')
@api
def _state():
    from . import convert
    try:
        webbrowser.get(); ql = True
    except Exception:
        ql = False
    return jsonify(ok=True, settings=core.settings(), root=str(core.ROOT or ''), ready=core._ready,
                   count=len(core.FILES), fonts=core.fonts(), quicklook=ql, import_exts=list(core.MD_EXT + convert.EXTS))


@bp.post('/settings')
@api
def _settings():
    d = body(); d.pop('root', None)
    core.save_settings(d)
    return jsonify(ok=True)


@bp.post('/open_library')
@api
def _open():
    core.open_library(body()['root'])
    return jsonify(ok=True)


@bp.get('/tree')
@api
def _tree():
    return jsonify(ok=True, **core.tree(fresh=bool(request.args.get('fresh'))))


@bp.get('/doc')
@api
def _doc():
    rel = request.args['rel']
    st = core.safe(rel).stat()
    return jsonify(ok=True, html=core.render(rel), mtime=core.us(st.st_mtime_ns), size=st.st_size)


@bp.get('/source')
@api
def _source():
    p = core.safe(request.args['rel'])
    return jsonify(ok=True, text=core.read_text(p), mtime=core.us(p.stat().st_mtime_ns))


@bp.post('/save')
@api
def _save():
    d = body()
    r = core.save(d['rel'], d['text'], d.get('mtime'), d.get('force', False))
    return jsonify(ok=not r.get('conflict'), **r)


@bp.get('/search')
@api
def _search():
    return jsonify(ok=True, **core.search(request.args.get('q', '')))


@bp.get('/suggest')
@api
def _suggest():
    return jsonify(ok=True, items=core.suggest(request.args.get('p', '')))


@bp.post('/op')
@api
def _op():
    d = body()
    return jsonify(ok=True, rel=core.op(d['op'], d.get('rel', ''), d.get('to', '')))


@bp.post('/import')
@api
def _import():
    d = body()
    if not core.ROOT:
        raise ValueError('Choose a library folder before importing files.')
    rels, errs = core.import_paths(d['paths'], d.get('folder', ''))
    return jsonify(ok=True, rels=rels, errors=errs)


@bp.post('/import_text')
@api
def _import_text():
    d = body()
    return jsonify(ok=True, rel=core.import_text(d['name'], d['text'], d.get('folder', '')))


@bp.post('/import_blob')
@api
def _import_blob():
    d = body()
    return jsonify(ok=True, rel=core.import_b64(d['name'], d['b64'], d.get('folder', '')))


@bp.get('/outline')
@api
def _outline():
    return jsonify(ok=True, **core.outline(request.args['rel']))


@bp.get('/usearch')
@api
def _usearch():
    lv = request.args.get('levels', '')
    return jsonify(ok=True, **core.usearch(request.args.get('q', ''), [int(x) for x in lv.split(',') if x.strip().isdigit()] or None))


@bp.get('/annot')
@api
def _annot_get():
    return jsonify(ok=True, items=core.annot_load(request.args['rel']))


@bp.get('/annot/all')
@api
def _annot_all():
    return jsonify(ok=True, items=core.annot_all())


@bp.post('/annot')
@api
def _annot_set():
    d = body(); core.annot_save(d['rel'], d.get('items', []))
    return jsonify(ok=True)


@bp.post('/asset')
@api
def _asset():
    d = body()
    blob = base64.b64decode(d['b64'], validate=True)
    if not blob or len(blob) > 32 * 1024 * 1024:
        raise ValueError('The processed image must be between 1 byte and 32 MB.')
    rel = core.save_asset(d['rel'], d['name'], blob, d.get('overwrite', False))
    if not core.safe(posixpath.join(posixpath.dirname(d['rel']), rel)).is_file():
        raise OSError('The image could not be confirmed on disk.')
    return jsonify(ok=True, path=rel, bytes=len(blob))


@bp.post('/export')
@api
def _export():
    d = body()
    return jsonify(ok=True, path=core.export_doc(d['rel'], d['fmt'], d['path']))


@bp.post('/reindex')
@api
def _reindex():
    core.reindex_all()
    return jsonify(ok=True)


@bp.post('/font')
@api
def _font():
    return jsonify(ok=True, added=core.add_fonts(body()['paths']), fonts=core.fonts())


@bp.post('/shell')
@api
def _shell():
    d = body(); a = d['act']
    if a == 'reveal':
        subprocess.Popen(['explorer', '/select,' + str(core.safe(d['rel']))])
    elif a == 'open':
        os.startfile(str(core.safe(d['rel'])))
    elif a == 'root':
        os.startfile(str(core.ROOT))
    elif a == 'fonts':
        os.startfile(str(core.FONTS))
    elif a == 'url' and d['url'].startswith(('http://', 'https://', 'mailto:')):
        webbrowser.open(d['url'])
    elif a == 'search':                          # Quick Look: Google results for the selected words
        if not webbrowser.open('https://www.google.com/search?q=' + quote_plus(d['text'][:300])):
            return jsonify(ok=False, error='No default browser available')
    elif a == 'reveal_abs':
        subprocess.Popen(['explorer', '/select,' + d['path']])
    return jsonify(ok=True)
