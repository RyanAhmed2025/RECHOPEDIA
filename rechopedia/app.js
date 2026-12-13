/* Rechopedia UI. Talks to Flask (/rch/*) and to Rython's chrome ONLY through the adapter R below. */
(() => {
'use strict';

/* ======================= ADAPTER — the only Rython-specific part (fill in Step 0) ======================= */
const R = window.RADAPTER;                                       // filled in adapter.js (the only Rython-specific file)
R.confirm = (m, ok) => askConfirm(m, ok);                          // own OK/Cancel modal
const hooks = {}, mountCbs = [];                                    // features.js / studio.js plug in here
const H = (n, ...a) => (hooks[n] ? hooks[n](...a) : undefined);
const COLORS = [['y', 'Yellow'], ['g', 'Green'], ['b', 'Blue'], ['p', 'Pink'], ['o', 'Orange'], ['v', 'Purple']];

/* ======================= helpers ======================= */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ic = d => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = {
  search: ic('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  imp: ic('<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 20h14"/>'),
  note: ic('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  folder: ic('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  file: ic('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>'),
  pdf: ic('<path d="M6.5 2.5h7l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5.5 20V4A1.5 1.5 0 0 1 7 2.5z"/><path d="M13.5 2.8v4h3.8"/><path d="M7.5 17.5h9"/><text x="12" y="15.1" text-anchor="middle" fill="currentColor" stroke="none" font-family="Arial,sans-serif" font-size="6.2" font-weight="800">PDF</text>'),
  chev: ic('<path d="m9 6 6 6-6 6"/>'),
  up: ic('<path d="m6 15 6-6 6 6"/>'), down: ic('<path d="m6 9 6 6 6-6"/>'),
  x: ic('<path d="M6 6l12 12M18 6 6 18"/>'),
  star: ic('<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>'),
  grid: ic('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
  list: ic('<path d="M4 6h16M4 12h10M4 18h13"/>'),
  back: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg>',
};
const base = p => p.slice(p.lastIndexOf('/') + 1);
const dir = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const DOC_SUFFIX = /\.(md|markdown|txt|text|odt|fodt|ott|odf|docx|html|htm|org|rst|adoc|asciidoc|tex|pdf)$/i;
const stem = n => n.replace(DOC_SUFFIX, '');
const editableDoc = rel => /\.(md|markdown)$/i.test(rel || '');
const pdfDoc = rel => /\.pdf$/i.test(rel || '');
const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
const J = async (u, body) => {
  try {
    const r = await fetch(u, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await r.json();
  } catch (e) { return { ok: false, error: String(e) }; }
};
let tt;
const toast = m => {
  let t = $('#rch-toast');
  if (!t) { t = document.createElement('div'); t.id = 'rch-toast'; document.body.appendChild(t); }
  t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600);
};
function askConfirm(msg, ok = 'OK') {
  return new Promise(res => {
    const o = document.createElement('div'); o.className = 'rch rch-ov'; o.style.zIndex = 9500;
    o.innerHTML = `<div class="rch-dlg"><p>${esc(msg).replace(/\n/g, '<br>')}</p><div class="btns"><button class="sec" data-v="0">Cancel</button><button class="pri" data-v="1">${esc(ok)}</button></div></div>`;
    const done = v => { o.remove(); document.removeEventListener('keydown', kd, true); res(v); };
    const kd = e => { if (e.key === 'Escape') { e.preventDefault(); done(false); } else if (e.key === 'Enter') { e.preventDefault(); done(true); } };
    o.onclick = e => { const b = e.target.closest('button'); if (b) done(b.dataset.v === '1'); };
    document.addEventListener('keydown', kd, true); document.body.appendChild(o); o.querySelector('.pri').focus();
  });
}

/* ======================= Bengali-tolerant highlighting (mirrors core.py: NFC + ignore ZWJ/ZWNJ) ======================= */
const PAIRS = [['\u09A1\u09BC', '(?:\u09A1\u09BC|\u09DC)'], ['\u09A2\u09BC', '(?:\u09A2\u09BC|\u09DD)'], ['\u09AF\u09BC', '(?:\u09AF\u09BC|\u09DF)'],
  ['\u09CB', '(?:\u09CB|\u09C7\u09BE)'], ['\u09CC', '(?:\u09CC|\u09C7\u09D7)']];
function termSrc(t) {
  const cs = Array.from(t.normalize('NFC').replace(/[\u200c\u200d]/g, '')), out = [];
  for (let i = 0; i < cs.length; i++) {
    let hit = PAIRS.find(p => p[0] === cs[i] + (cs[i + 1] || ''));
    if (hit) { out.push(hit[1]); i++; continue; }
    hit = PAIRS.find(p => p[0] === cs[i]);
    out.push(hit ? hit[1] : cs[i].replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&'));
  }
  return out.join('[\\u200c\\u200d]*');
}
const unionRx = terms => new RegExp(terms.map(termSrc).join('|'), 'giu');
function markHtml(t, rx) {
  if (!rx) return esc(t);
  rx = new RegExp(rx.source, 'giu');
  let out = '', last = 0, m;
  while ((m = rx.exec(t))) {
    if (!m[0]) { rx.lastIndex++; continue; }
    out += esc(t.slice(last, m.index)) + '<mark>' + esc(m[0]) + '</mark>'; last = m.index + m[0].length;
  }
  return out + esc(t.slice(last));
}

/* ======================= state ======================= */
const S = { set: {}, root: '', fonts: [], files: new Map(), dirs: [], rows: [], exp: new Set(), scope: '', mode: 'library',
  q: '', terms: [], rx: null, results: [], cur: null, html: '', fi: -1, editing: false, dirty: false, srcMtime: 0,
  marks: [], mi: -1, ready: false, prog: null, sug: null, pdfText: false, pdfOcr: false, pdfOriginalHtml: '' };
const persist = debounce(() => J('/rch/settings', S.set), 400);
const pref = (k, v) => { S.set[k] = v; persist(); };
function recordReaderState() {
  if (!S.cur || S.editing) return;
  const states = S.set.readerState || (S.set.readerState = {});
  states[S.cur.rel] = { top: Math.max(0, $('#rch-scroll').scrollTop), at: Date.now() };
  S.set.lastDoc = S.cur.rel;
  const keys = Object.keys(states);
  if (keys.length > 120) keys.sort((a, b) => states[a].at - states[b].at).slice(0, keys.length - 120).forEach(k => delete states[k]);
  persist();
}
window.rchFlushReaderState = () => {
  recordReaderState();
  try { fetch('/rch/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(S.set), keepalive: true }); } catch (e) {}
};
window.addEventListener('pagehide', () => window.rchFlushReaderState?.());
const favorite = rel => (S.set.favorites || []).includes(rel);
const favoriteCount = () => (S.set.favorites || []).filter(x => S.files.has(x)).length;
function toggleFavorite(rel) {
  const a = S.set.favorites || (S.set.favorites = []), i = a.indexOf(rel);
  if (i >= 0) a.splice(i, 1); else a.unshift(rel);
  S.set.favorites = a; persist();
  if (S.mode === 'favorites' && !S.q.trim()) rebuild();
  renderFoot(); renderList();
  const b = $('#rch-fav'); if (b && S.cur?.rel === rel) { b.classList.toggle('on', favorite(rel)); b.title = favorite(rel) ? 'Remove from favorites' : 'Add to favorites'; b.setAttribute('aria-label', b.title); }
}
const libName = () => (S.root.split(/[\\/]/).filter(Boolean).pop() || 'Library');
const relOf = r => (r.t === 'res' ? r.r.rel : r.rel);
const WELCOME = '<div class="rch-empty"><h2>Rechopedia</h2><p>Select a document, or press <kbd>Ctrl</kbd> <kbd>F</kbd> to search.</p></div>';

/* ======================= mount ======================= */
function mount() {
  R.left().innerHTML = `<div class="rch rch-left">
    <div class="rch-lh"><button class="rch-lib" id="rch-libname" title="Library menu"></button>
      <button class="ib" id="rch-add" title="Import supported documents, including PDF (Ctrl+O)">${I.imp}</button><button class="ib" id="rch-new" title="New note (Ctrl+N)">${I.note}</button><button class="ib" id="rch-grid" title="Document overview">${I.grid}</button></div>
    <div class="rch-search">${I.search}<input id="rch-q" placeholder="Search library  (Ctrl+F)" spellcheck="false" autocomplete="off"><button class="x" id="rch-qx" hidden>${I.x}</button><div class="rch-sug" id="rch-sug" hidden></div></div>
    <div class="rch-bar"><div class="rch-seg"><button data-m="library">Library</button><button data-m="favorites">Favorites <span class="count" id="rch-fav-count">0</span></button></div>
      <select id="rch-sort" title="Sort"><option value="name">Name</option><option value="mtime">Modified</option><option value="opened">Opened</option></select></div>
    <div class="rch-dvh" id="rch-dvh" hidden></div>
    <div class="rch-crumbs" id="rch-crumbs" hidden></div>
    <div class="rch-list" id="rch-list" tabindex="0"><div id="rch-inner"><div id="rch-win"></div></div></div>
    <div class="rch-foot" id="rch-foot"></div><div class="rch-resize" id="rch-resize"></div></div>`;
  R.main().innerHTML = `<div class="rch rch-main">
    <div class="rch-top"><div class="rch-title"><b id="rch-dt"></b><span id="rch-dm"></span></div>
      <button class="sec rch-pdf-action" id="rch-pdf-text" title="Switch between the original PDF and extracted text" hidden>Text view</button><button class="sec rch-pdf-action" id="rch-pdf-ocr" title="Recognize scanned or incorrectly mapped PDF text" hidden>Run OCR</button><button class="ib rch-pdf-cancel" id="rch-pdf-ocr-cancel" title="Stop OCR; completed pages will be saved for resume" aria-label="Stop OCR" hidden>${I.x}</button><button class="sec rch-pdf-action" id="rch-pdf-edit" title="Create and edit a separate Markdown copy of the OCR text" hidden>Edit OCR Markdown</button>
      <div class="rch-find" id="rch-find" hidden><button class="ib" id="rch-fp" title="Previous (Shift+F3)">${I.up}</button><span id="rch-fc"></span><button class="ib" id="rch-fn" title="Next (F3)">${I.down}</button></div>
      <button class="ib" id="rch-fav" title="Add to favorites" aria-label="Add to favorites" hidden>${I.star}</button><button class="ib" id="rch-ol" title="Outline (Ctrl+J)">${I.list}</button><button class="ib" id="rch-aa" title="Reading preferences" style="font-weight:600">Aa</button>
      <button class="pri" id="rch-ed" title="Edit (Ctrl+E)" hidden>Edit</button><button class="sec" id="rch-cl" title="Close editor (Esc)" hidden>Close</button><button class="pri" id="rch-sv" title="Save (Ctrl+S)" hidden>Save</button></div>
    <div class="rch-scroll" id="rch-scroll"><article class="rch-md" id="rch-doc"></article></div>
    <div class="rch-edit-tools" id="rch-edit-tools" hidden aria-label="Markdown formatting tools">
      <label>Hierarchy <select id="rch-edit-level" title="Apply a Markdown text hierarchy to the selected lines">
        <option value="0">Paragraph</option><option value="1">Heading 1 · #</option><option value="2">Heading 2 · ##</option><option value="3">Heading 3 · ###</option><option value="4">Heading 4 · ####</option><option value="5">Heading 5 · #####</option><option value="6">Heading 6 · ######</option><option value="quote">Quote · &gt;</option><option value="bullet">Bullet list</option>
      </select></label><span class="rch-edit-format" id="rch-edit-format">Select text or a line to see its Markdown format</span>
      <button class="sec" id="rch-edit-bold" title="Toggle bold for selected text"><b>B</b></button><button class="sec" id="rch-edit-italic" title="Toggle italic for selected text"><i>I</i></button><button class="sec" id="rch-edit-code" title="Toggle inline code for selected text">&lt;/&gt;</button>
    </div><textarea id="rch-ta" hidden spellcheck="false" aria-label="Markdown source editor"></textarea>
    <div class="rch-banner" id="rch-banner" hidden></div>
    <div class="rch-pop" id="rch-pop-ol" hidden></div>
    <div class="rch-pop" id="rch-pop-aa" hidden>
      <label>Reading font<select id="aa-font"></select></label>
      <label>Size<input id="aa-size" type="range" min="14" max="28"></label>
      <label>Width<input id="aa-w" type="range" min="520" max="1000" step="20"></label>
      <button class="o" id="aa-more">More fonts &amp; settings…</button></div>
    <div class="rch-drop" id="rch-drop" hidden></div></div>`;
}

/* ======================= preferences ======================= */
function applyPrefs() {
  const s = S.set, r = document.documentElement.style, q = f => (f ? `"${f}",` : '');
  r.setProperty('--rch-fs', s.fontSize + 'px'); r.setProperty('--rch-w', s.fullWidth ? 'none' : s.lineWidth + 'px'); r.setProperty('--rch-pad', Math.max(12, s.pagePad) + 'px');
  r.setProperty('--rch-read', q(s.readFont) + 'var(--rch-read-default)');
  r.setProperty('--rch-ui', q(s.uiFont) + 'var(--rch-ui-default)');
  r.setProperty('--rch-mono', q(s.readFont) + 'var(--rch-mono-default)');
  if (s.readFont) r.setProperty('--rch-head', q(s.readFont) + 'var(--rch-ui-default)'); else r.removeProperty('--rch-head');   // custom font reaches every heading level too
}
const fontOptions = sel => ['<option value="">Default (system + Bengali fallback)</option>']
  .concat(S.fonts.map(f => `<option value="${esc(f.family)}"${f.family === sel ? ' selected' : ''}>${esc(f.family)}</option>`)).join('');
function size(d) { pref('fontSize', d ? Math.min(28, Math.max(14, S.set.fontSize + d)) : 18); applyPrefs(); }

/* ======================= library list (virtualised) ======================= */
let ROW = 30;
function fileCmp() {
  const so = S.set.sort, op = S.set.opened || {};
  return (a, b) => {
    const ap = /\.pdf$/i.test(a), bp = /\.pdf$/i.test(b);
    if (ap !== bp) return ap ? 1 : -1;
    return so === 'mtime' ? S.files.get(b)[0] - S.files.get(a)[0] : so === 'opened' ? (op[b] || 0) - (op[a] || 0) || coll.compare(base(a), base(b)) : coll.compare(base(a), base(b));
  };
}
const folderFiles = rel => [...S.files.keys()].filter(r => dir(r) === dir(rel)).sort(fileCmp());   // "same hierarchy" siblings, in the current sort order
function treeRows() {
  const sc = S.scope, pre = sc ? sc + '/' : '', kids = new Map();
  const ens = f => kids.get(f) || (kids.set(f, { dirs: new Set(), files: [] }), kids.get(f));
  ens(sc);
  for (const d of S.dirs) if (d.startsWith(pre)) { ens(dir(d)).dirs.add(d); ens(d); }
  for (const r of S.files.keys()) if (r.startsWith(pre)) ens(dir(r)).files.push(r);
  const fcmp = fileCmp();
  const out = [];
  const emit = (f, depth) => {
    const k = kids.get(f); if (!k) return;
    for (const d of [...k.dirs].sort((a, b) => coll.compare(base(a), base(b)))) { const open = S.exp.has(d); out.push({ t: 'dir', rel: d, depth, open }); if (open) emit(d, depth + 1); }
    for (const r of k.files.sort(fcmp)) out.push({ t: 'file', rel: r, depth });
  };
  emit(sc, 0);
  return out;
}
function rebuild() {
  const q = S.q.trim();
  if (q) S.rows = S.results.map(r => ({ t: 'res', r }));
  else if (S.dv) S.rows = dvRows();
  else if (S.mode === 'favorites') S.rows = (S.set.favorites || []).filter(x => S.files.has(x)).map(rel => ({ t: 'fav', rel }));
  else S.rows = treeRows();
  S.fi = -1; renderCrumbs(); renderList(); renderFoot();
}
function rowHtml(r, i) {
  const cur = S.cur && S.cur.rel;
  if (r.t === 'tile') { const n = r.n; return `<div class="rch-row tile l${n.level}${i === S.fi ? ' fo' : ''}${S.dv && n.hn === S.dv.cur ? ' sel' : ''}" data-i="${i}"><span class="lv">${n.level ? 'H' + n.level : '¶'}</span><div class="tx"><div class="nm">${esc(n.text)}</div>${n.preview ? `<div class="sub">${esc(n.preview)}</div>` : ''}</div>${n.children.length ? `<span class="cnt">${n.children.length}${I.chev}</span>` : ''}</div>`; }
  if (r.t === 'dir') return `<div class="rch-row dir${i === S.fi ? ' fo' : ''}" data-i="${i}" style="padding-left:${8 + r.depth * 14}px"><span class="chev${r.open ? ' o' : ''}">${I.chev}</span>${I.folder}<span class="nm">${esc(base(r.rel))}</span></div>`;
  if (r.t === 'file') return `<div class="rch-row file${r.rel === cur ? ' sel' : ''}" data-i="${i}" ${S.mode === 'favorites' ? 'draggable="true"' : ''} title="${esc(r.rel)}" style="padding-left:${24 + r.depth * 14}px"><span class="file-kind${pdfDoc(r.rel) ? ' pdf' : ''}" role="img" aria-label="${pdfDoc(r.rel) ? 'PDF document' : 'Document file'}" title="${pdfDoc(r.rel) ? 'PDF document' : 'Document file'}">${pdfDoc(r.rel) ? I.pdf : I.file}</span><span class="nm">${esc(stem(base(r.rel)))}${editableDoc(r.rel) ? '' : `<small class="format">${esc(base(r.rel).split('.').pop().toUpperCase())}</small>`}</span><button class="fav-toggle${favorite(r.rel) ? ' on' : ''}" data-fav="${esc(r.rel)}" title="${favorite(r.rel) ? 'Remove from favorites' : 'Add to favorites'}" aria-label="${favorite(r.rel) ? 'Remove from favorites' : 'Add to favorites'}">${I.star}</button></div>`;
  const rel = relOf(r), nm = stem(base(rel)), d = dir(rel);
  const sub = r.t === 'res' ? markHtml((r.r.heading ? r.r.heading + ' — ' : '') + r.r.snippet, S.rx) : esc(d || libName());
  return `<div class="rch-row two${rel === cur ? ' sel' : ''}" data-i="${i}" ${S.mode === 'favorites' && r.t === 'fav' ? 'draggable="true"' : ''} title="${esc(rel)}"><div class="nm"><span>${r.t === 'res' ? markHtml(nm, S.rx) : esc(nm)}${r.t === 'res' && d ? `<span class="fd">${esc(d)}</span>` : ''}</span><button class="fav-toggle${favorite(rel) ? ' on' : ''}" data-fav="${esc(rel)}" title="${favorite(rel) ? 'Remove from favorites' : 'Add to favorites'}" aria-label="${favorite(rel) ? 'Remove from favorites' : 'Add to favorites'}">${I.star}</button></div><div class="sub">${sub}</div></div>`;
}
function renderList() {
  const L = $('#rch-list'); if (!L) return;
  const q = S.q.trim();
  ROW = q ? 62 : S.dv ? 60 : S.mode === 'favorites' ? 48 : 30;
  L.style.setProperty('--row', ROW + 'px');
  $('#rch-inner').style.height = S.rows.length * ROW + 'px';
  const a = Math.max(0, Math.floor(L.scrollTop / ROW) - 8), b = Math.min(S.rows.length, Math.ceil((L.scrollTop + L.clientHeight) / ROW) + 8);
  $('#rch-win').style.transform = `translateY(${a * ROW}px)`;
  let h = S.rows.slice(a, b).map((r, k) => rowHtml(r, a + k)).join('');
  if (!S.rows.length) h = `<div class="rch-note">${!S.root ? '' : q ? (S.ready ? `No matches for “${esc(q)}”` : 'Indexing… results will appear shortly')
    : S.mode === 'favorites' ? 'No favorites yet. Use the star beside a file or in the reader toolbar.' : 'No documents yet.<br>Drop a supported file into this window,<br>or press <kbd>Ctrl</kbd> <kbd>O</kbd> to import.'}</div>`;
  $('#rch-win').innerHTML = h;
}
function renderCrumbs() {
  const c = $('#rch-crumbs'), parts = S.scope ? S.scope.split('/') : [];
  c.hidden = !parts.length || !!S.q.trim() || !!S.dv;
  const dvh = $('#rch-dvh'), showDv = !!S.dv && !S.q.trim(); dvh.hidden = !showDv;
  if (showDv) dvh.innerHTML = `<button class="ib" id="rch-back" title="Back (Backspace)">${I.back}</button><div class="t"><b>${esc(stem(base(S.dv.rel)))}</b><span>${esc(S.dv.stack.length ? S.dv.stack.map(n => n.text).join(' › ') : 'Sections')}</span></div>`;
  c.innerHTML = `<a data-s="">${esc(libName())}</a>` + parts.map((p, i) => ` › <a data-s="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</a>`).join('');
}
function renderFoot() {
  const n = S.files.size, q = S.q.trim();
  $('#rch-foot').textContent = q ? `${S.results.length} result${S.results.length === 1 ? '' : 's'}` + (S.ready ? '' : ' · indexing…')
    : `${n} document${n === 1 ? '' : 's'}` + (S.prog ? ` · indexing ${S.prog.done}/${S.prog.total}` : '');
  $('#rch-libname').textContent = libName() + ' ▾';
const favBadge = $('#rch-fav-count'); favBadge.textContent = favoriteCount(); favBadge.hidden = S.set.showFavCount === false;
  document.querySelectorAll('.rch-seg button').forEach(b => b.classList.toggle('on', b.dataset.m === S.mode));
  $('#rch-sort').value = S.set.sort;
}
const selIndex = () => S.rows.findIndex(r => r.t !== 'dir' && S.cur && relOf(r) === S.cur.rel);
function scrollToRow(i) { const L = $('#rch-list'), y = i * ROW; if (y < L.scrollTop) L.scrollTop = y; else if (y + ROW > L.scrollTop + L.clientHeight) L.scrollTop = y + ROW - L.clientHeight; }
function moveFocus(d) {
  const n = S.rows.length; if (!n) return;
  let i = S.fi >= 0 ? S.fi : selIndex();
  i = i < 0 ? 0 : Math.min(n - 1, Math.max(0, i + d));
  S.fi = i; scrollToRow(i);
  renderList();
}
function toggleDir(rel, open) {
  const o = open === undefined ? !S.exp.has(rel) : open;
  o ? S.exp.add(rel) : S.exp.delete(rel); pref('expanded', [...S.exp]); rebuild();
  S.fi = S.rows.findIndex(r => r.t === 'dir' && r.rel === rel); renderList();
}
function setScope(p) { S.scope = p; pref('scope', p); rebuild(); }
function expandTo(rel) { let d = dir(rel), ch = false; while (d) { if (!S.exp.has(d)) { S.exp.add(d); ch = true; } d = dir(d); } if (ch) pref('expanded', [...S.exp]); }
function activate(i) {
  const r = S.rows[i]; if (!r) return;
  if (r.t === 'dir') toggleDir(r.rel);
  else if (r.t === 'tile') tileGo(r.n);
  else openDoc(relOf(r), { drill: r.t !== 'res' });
}

/* ======================= document view: heading tiles (hierarchy drill-down) ======================= */
S.dv = null; S.importExts = ['.md', '.markdown']; S.ql = false;
const normH = s => s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
function findHeading(n) {                                              // n = {hn, level, text}
  const hs = [...$('#rch-doc').querySelectorAll('h1,h2,h3,h4,h5,h6')], el = hs[n.hn];
  if (el && normH(el.textContent) === normH(n.text)) return el;
  return hs.find(h => +h.tagName[1] === n.level && normH(h.textContent) === normH(n.text)) || hs.find(h => normH(h.textContent) === normH(n.text)) || el || null;
}
function goHeading(n) {
  if (n.hn < 0) { $('#rch-scroll').scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const el = findHeading(n); if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.classList.remove('rch-flash'); void el.offsetWidth; el.classList.add('rch-flash'); setTimeout(() => el.classList.remove('rch-flash'), 1600);
}
async function enterDV(rel) {
  const d = await J('/rch/outline?rel=' + encodeURIComponent(rel));
  if (!d.ok || !d.count) { S.dv = null; rebuild(); return; }           // no hierarchy: present as is
  const y = S.dv ? S.dv.listScroll : $('#rch-list').scrollTop;
  S.dv = { rel, tree: d.tree, intro: d.intro, stack: [], listScroll: y, cur: -2 };
  rebuild(); $('#rch-list').scrollTop = 0; renderList();
}
async function refreshDV(rel) {                                        // document changed: new tree, keep the drill path
  const d = await J('/rch/outline?rel=' + encodeURIComponent(rel)); if (!d.ok || !S.dv) return;
  let nodes = d.tree; const st = [];
  for (const old of S.dv.stack) { const n = nodes.find(x => x.text === old.text); if (!n) break; st.push(n); nodes = n.children; }
  Object.assign(S.dv, { tree: d.tree, intro: d.intro, stack: st }); if (!d.count) S.dv = null; rebuild();
}
function exitDV() { if (!S.dv) return; const y = S.dv.listScroll; S.dv = null; rebuild(); $('#rch-list').scrollTop = y; renderList(); }
function dvBack() { if (!S.dv) return false; if (S.dv.stack.length) { S.dv.stack.pop(); rebuild(); } else exitDV(); return true; }
function dvRows() {
  const st = S.dv.stack, nodes = st.length ? st[st.length - 1].children : S.dv.tree, rows = nodes.map(n => ({ t: 'tile', n }));
  if (!st.length && S.dv.intro) rows.unshift({ t: 'tile', n: { hn: -1, level: 0, text: 'Beginning', preview: S.dv.intro, children: [] } });
  return rows;
}
function tileGo(n) { goHeading(n); if (n.children.length) { S.dv.stack.push(n); rebuild(); } }
let spyRaf = 0;
function dvSpy() {                                                     // highlight the tile of the section being read
  if (!S.dv || S.q.trim() || spyRaf) return;
  spyRaf = requestAnimationFrame(() => {
    spyRaf = 0; if (!S.dv) return;
    const top = $('#rch-scroll').getBoundingClientRect().top + 70, hs = $('#rch-doc').querySelectorAll('h1,h2,h3,h4,h5,h6');
    let idx = -1; for (let k = 0; k < hs.length; k++) { if (hs[k].getBoundingClientRect().top <= top) idx = k; else break; }
    let cur = -2; for (const r of S.rows) if (r.t === 'tile' && r.n.hn <= idx) cur = r.n.hn;
    if (cur !== S.dv.cur) { S.dv.cur = cur; renderList(); }
  });
}

/* ======================= search ======================= */
let sq = 0;
const doSearch = debounce(async () => {
  const q = S.q.trim(), n = ++sq;
  if (!q) { S.results = []; S.terms = []; S.rx = null; rebuild(); applyHL(); return; }
  const d = await J('/rch/search?q=' + encodeURIComponent(q));
  if (n !== sq || !d.ok) return;
  S.results = d.results; S.terms = d.terms; S.rx = d.terms.length ? unionRx(d.terms) : null;
  rebuild(); applyHL();
}, 110);
const doSuggest = debounce(async () => {
  const box = $('#rch-sug'), m = S.q.match(/(\S+)$/);
  if (!m) { box.hidden = true; return; }
  const tok = m[1], d = await J('/rch/suggest?p=' + encodeURIComponent(tok));
  if (!d.ok || !d.items.length || S.q.split(/\s+/).pop() !== tok) { box.hidden = true; return; }
  S.sug = { tok, items: d.items };
  box.innerHTML = d.items.map(w => `<div class="s" data-w="${esc(w)}">${esc(w)}</div>`).join('') + '<div class="hint">Tab to accept · ignore to keep typing</div>';
  box.hidden = false;
}, 90);
function acceptSug(w) {
  const q = $('#rch-q'); q.value = q.value.slice(0, q.value.length - S.sug.tok.length) + w;
  $('#rch-sug').hidden = true; q.dispatchEvent(new Event('input')); q.focus();
}
function clearSearch() { const q = $('#rch-q'); q.value = ''; q.dispatchEvent(new Event('input')); }
function focusSearch() { R.showLeft(); const q = $('#rch-q'); q.focus(); q.select(); }

/* ======================= reader ======================= */
let openSeq = 0;
async function openDoc(rel, o = {}) {
  if (S.editing) {
    if (S.dirty && !(await R.confirm('You have unsaved changes. Discard them?', 'Discard'))) return;
    S.editing = false; S.dirty = false;
  }
  const n = ++openSeq, theme = document.body.dataset.theme === 'light' ? 'light' : 'dark', d = await J('/rch/doc?rel=' + encodeURIComponent(rel) + '&theme=' + theme);
  if (n !== openSeq) return;
  await H('beforeRender', rel);                                         // annotations are loaded before the first paint
  if (n !== openSeq) return;
  S.cur = { rel, mtime: d.ok ? d.mtime : 0 };
  S.pdfText = false; S.pdfOcr = false; S.pdfOriginalHtml = d.ok && d.pdf ? d.html : '';
  S.html = !d.ok ? `<div class="rch-empty"><h2>Can’t open this document</h2><p>${esc(d.error || 'Unknown error')}</p></div>`
    : d.html.trim() ? d.html : '<div class="rch-empty"><p>This document is empty.</p></div>';
  setMode(); applyHL(o.keepScroll ? 'keep' : 'top');
  const txt = $('#rch-doc').textContent, words = txt.trim() ? txt.trim().split(/\s+/).length : 0;
  $('#rch-dt').textContent = stem(base(rel));
  $('#rch-dm').textContent = [dir(rel) || libName(), d.ok ? new Date(d.mtime / 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '', d.pdf ? 'PDF · original pages' : d.ok ? `${words.toLocaleString()} words · ${Math.max(1, Math.round(words / 200))} min` : ''].filter(Boolean).join(' · ');
  const rc = [rel, ...(S.set.recent || []).filter(x => x !== rel)].slice(0, 15), op = S.set.opened || (S.set.opened = {});
  op[rel] = Date.now();
  const ks = Object.keys(op); if (ks.length > 500) ks.sort((a, b) => op[a] - op[b]).slice(0, ks.length - 500).forEach(k => delete op[k]);
  S.set.recent = rc; S.set.lastDoc = rel; persist(); expandTo(rel); H('docOpened', rel, d);
  if (o.drill && !S.q.trim() && !/\.pdf$/i.test(rel)) await enterDV(rel);
  else if (S.dv && S.dv.rel === rel) { if (o.keepScroll) await refreshDV(rel); else rebuild(); }
  else { S.dv = null; rebuild(); }
}
function clearDoc() { S.cur = null; S.html = WELCOME; $('#rch-dt').textContent = ''; $('#rch-dm').textContent = ''; setMode(); applyHL('top'); }
function applyHL(scroll) {
  const el = $('#rch-doc'), sc = $('#rch-scroll'); if (!el || S.editing) return;
  const y = sc.scrollTop;
  el.innerHTML = S.html; S.marks = []; S.mi = -1;
  H('afterRender', el);                                                 // highlights/comments are painted before search marks
  if (S.rx && S.cur) {
    const rx = new RegExp(S.rx.source, 'giu'), w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = [];
    while (w.nextNode()) nodes.push(w.currentNode);
    for (const n of nodes) {
      const t = n.nodeValue; rx.lastIndex = 0; let m, last = 0, frag = null;
      while ((m = rx.exec(t))) {
        if (!m[0]) { rx.lastIndex++; continue; }
        frag = frag || document.createDocumentFragment();
        frag.appendChild(document.createTextNode(t.slice(last, m.index)));
        const k = document.createElement('mark'); k.textContent = m[0]; frag.appendChild(k); S.marks.push(k); last = m.index + m[0].length;
      }
      if (frag) { frag.appendChild(document.createTextNode(t.slice(last))); n.parentNode.replaceChild(frag, n); }
    }
  }
  $('#rch-find').hidden = S.editing || !S.q.trim() || !S.cur;
  $('#rch-fc').textContent = S.marks.length ? `0 / ${S.marks.length}` : 'No matches';
  if (S.marks.length && !S.noJump) gotoMark(0);
  else sc.scrollTop = scroll === 'top' ? 0 : y;
  dvSpy();
}
function gotoMark(i, behavior) {
  if (S.marks[S.mi]) S.marks[S.mi].classList.remove('cur');
  S.mi = i; const m = S.marks[i]; if (!m) return;
  m.classList.add('cur'); m.scrollIntoView({ block: 'center', behavior: behavior || 'auto' }); $('#rch-fc').textContent = `${i + 1} / ${S.marks.length}`;
}
function step(d) { if (S.marks.length) gotoMark((S.mi + d + S.marks.length) % S.marks.length); }
function setMode() {
  const e = S.editing;
  $('#rch-scroll').hidden = e; $('#rch-ta').hidden = !e; $('#rch-edit-tools').hidden = !e;
  $('#rch-ed').hidden = e || !S.cur || !editableDoc(S.cur.rel); $('#rch-sv').hidden = !e; $('#rch-cl').hidden = !e;
  $('#rch-find').hidden = e || !S.q.trim() || !S.cur;
  const fb = $('#rch-fav'); fb.hidden = e || !S.cur; fb.classList.toggle('on', !!S.cur && favorite(S.cur.rel));
  fb.title = S.cur && favorite(S.cur.rel) ? 'Remove from favorites' : 'Add to favorites'; fb.setAttribute('aria-label', fb.title);
  if (!e) delete $('#rch-dt').dataset.d;
  const isPdf = !!S.cur && /\.pdf$/i.test(S.cur.rel);
  $('#rch-pdf-text').hidden = e || !isPdf || (S.pdfText && S.pdfOcr); $('#rch-pdf-ocr').hidden = e || !isPdf;
  $('#rch-pdf-edit').hidden = e || !isPdf || !S.pdfOcr;
  $('#rch-pdf-text').textContent = S.pdfText ? 'Original PDF' : 'Text view';
  banner(); H('mode');
}
function banner(html, actions = []) {
  const b = $('#rch-banner'); if (!html) { b.hidden = true; return; }
  b.innerHTML = `<span>${html}</span>` + actions.map((a, i) => `<button class="${i ? 'sec' : 'pri'}" data-i="${i}">${esc(a[0])}</button>`).join('');
  b.onclick = e => { const x = e.target.closest('button'); if (x) { banner(); actions[+x.dataset.i][1](); } };
  b.hidden = false;
}

/* ======================= editor ======================= */
const markDirty = () => { S.dirty = true; $('#rch-dt').dataset.d = 1; };
async function startEdit() {
  if (!S.cur || S.editing) return;
  if (!editableDoc(S.cur.rel)) return toast('Imported originals stay unchanged. Export the converted view as Markdown to edit it.');
  const d = await J('/rch/source?rel=' + encodeURIComponent(S.cur.rel)); if (!d.ok) return toast(d.error);
  S.editing = true; S.dirty = false; S.srcMtime = d.mtime;
  const ta = $('#rch-ta'); ta.value = d.text; setMode(); ta.focus(); ta.setSelectionRange(0, 0); H('editorOpened');
}
async function saveEdit(force = false) {
  const d = await J('/rch/save', { rel: S.cur.rel, text: $('#rch-ta').value, mtime: S.srcMtime, force });
  if (d.conflict) { if (await R.confirm('This file was changed outside Rechopedia after you started editing.\n\nOverwrite it with your version?', 'Overwrite')) return saveEdit(true); return; }
  if (!d.ok) return R.alert(d.error);
  S.dirty = false; S.editing = false; S.cur.mtime = d.mtime; setMode();
  H('editorClosed'); await openDoc(S.cur.rel, { keepScroll: true }); toast('Saved');
}
async function closeEdit() {
  if (!S.editing) return;
  if (S.dirty && !(await R.confirm('Close the editor and discard unsaved changes?', 'Discard'))) return;
  S.editing = false; S.dirty = false; setMode(); applyHL('keep'); H('editorClosed');
}
function indent(back) {
  const ta = $('#rch-ta'), v = ta.value, a = ta.selectionStart, b = ta.selectionEnd, ls = v.lastIndexOf('\n', a - 1) + 1;
  if (a === b && !back) ta.setRangeText('  ', a, b, 'end');
  else ta.setRangeText(v.slice(ls, b).split('\n').map(l => (back ? l.replace(/^ {1,2}/, '') : '  ' + l)).join('\n'), ls, b, 'select');
  markDirty();
}
function wireEditor() {
  const ta = $('#rch-ta');
  const level = $('#rch-edit-level'), fmt = $('#rch-edit-format');
  const selectedLines = () => { const v=ta.value, a=ta.selectionStart, b=ta.selectionEnd, start=v.lastIndexOf('\n',Math.max(0,a-1))+1, end=(b===a?v.indexOf('\n',a):v.indexOf('\n',b)); return [start,end<0?v.length:end]; };
  const currentLevel = () => { const [a,b]=selectedLines(), first=(ta.value.slice(a,b).split('\n').find(Boolean)||''); const h=first.match(/^\s{0,3}(#{1,6})\s+/); return h?h[1].length:/^\s*>/.test(first)?'quote':/^\s*(?:[-*+] |\d+\. )/.test(first)?'bullet':'0'; };
  const showFormat = () => { const v=currentLevel(); level.value=v; fmt.textContent=v==='0'?'Paragraph · no heading marker':v==='quote'?'Quote · >':v==='bullet'?'Bullet · -':`Heading ${v} · ${'#'.repeat(+v)}`; };
  const applyLevel = value => { const [a,b]=selectedLines(), prefix=value==='quote'?'> ':value==='bullet'?'- ':value==='0'?'':`${'#'.repeat(+value)} `; const replaced=ta.value.slice(a,b).split('\n').map(line=>{ const clean=line.replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+)/,''); return prefix+clean; }).join('\n'); ta.setRangeText(replaced,a,b,'select'); markDirty(); showFormat(); ta.focus(); };
  level.addEventListener('change',()=>applyLevel(level.value));
  const inline = marker => { const a=ta.selectionStart,b=ta.selectionEnd; if(a===b){fmt.textContent='Select text first to apply inline formatting';ta.focus();return;} const value=ta.value.slice(a,b), pair=marker, already=ta.value.slice(Math.max(0,a-pair.length),a)===pair&&ta.value.slice(b,b+pair.length)===pair; if(already){ta.setRangeText(value,a-pair.length,b+pair.length,'select');}else{ta.setRangeText(pair+value+pair,a,b,'select');}markDirty();showFormat();ta.focus(); };
  [['rch-edit-bold','**'],['rch-edit-italic','*'],['rch-edit-code','`']].forEach(([id,mark])=>{const button=$('#'+id);button.addEventListener('mousedown',e=>e.preventDefault());button.onclick=()=>inline(mark);});
  ta.addEventListener('keyup',showFormat); ta.addEventListener('click',showFormat); ta.addEventListener('select',showFormat);
  ta.addEventListener('input', markDirty);
  ta.addEventListener('keydown', e => {
    if (e.key === 'Tab') { e.preventDefault(); indent(e.shiftKey); }
    else if (e.key === 'Enter' && !e.ctrlKey && !e.shiftKey && ta.selectionStart === ta.selectionEnd) {
      const v = ta.value, s = ta.selectionStart, ls = v.lastIndexOf('\n', s - 1) + 1, m = v.slice(ls, s).match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
      if (!m) return;
      e.preventDefault();
      if (!m[3]) ta.setRangeText('', ls, s, 'end');                       // empty bullet ends the list
      else ta.setRangeText('\n' + m[1] + (/\d/.test(m[2]) ? parseInt(m[2]) + 1 + '.' : m[2]) + ' ', s, s, 'end');
      markDirty();
    }
  });
}

/* ======================= library actions ======================= */
async function refreshTree() {
  const d = await J('/rch/tree?fresh=1'); if (!d.ok) return;
  S.files = new Map(d.files.map(f => [f[0], [f[1], f[2]]])); S.dirs = d.dirs; rebuild();
}
async function loadAll() { await refreshTree(); renderFoot(); }
async function chooseLibrary() {
  const a = R.api(); if (!a) return toast('Folder picker is not ready yet');
  const p = await a.pick_folder(); if (!p) return;
  const d = await J('/rch/open_library', { root: p }); if (!d.ok) return R.alert(d.error);
  Object.assign(S, { root: p, scope: '', ready: false, prog: null }); S.exp = new Set(); S.set.lastDoc = ''; pref('scope', ''); pref('expanded', []);
  clearDoc(); await loadAll(); H('libraryChanged', p);
}
async function openGridView() {
  if (!S.root) return toast('Choose a library folder first');
  document.querySelector('#rch-grid-view')?.remove();
  const files = [...S.files.keys()].sort(fileCmp()), o = document.createElement('div');
  o.className = 'rch rch-grid-view'; o.id = 'rch-grid-view';
  o.innerHTML = `<header><b>${esc(libName())}</b><span>${files.length} documents</span><button class="ib" data-close aria-label="Close overview">${I.x}</button></header><div class="grid-scroller"><div class="grid-cards">${files.map((rel,i)=>`<button class="grid-card${i===0?' on':''}" data-i="${i}"><b>${esc(stem(base(rel)))}</b><small>${esc(dir(rel)||libName())}</small><span class="preview">Loading preview…</span></button>`).join('')}</div></div><footer>↑ ↓ ← → browse · Enter open · Esc close</footer>`;
  document.body.appendChild(o); let idx=0, closed=false;
  const cards=[...o.querySelectorAll('.grid-card')];
  const select=i=>{ if(!cards.length)return; idx=Math.max(0,Math.min(cards.length-1,i)); cards.forEach((c,n)=>c.classList.toggle('on',n===idx)); cards[idx].scrollIntoView({block:'nearest',inline:'nearest'}); };
  o.addEventListener('click',e=>{if(e.target.closest('[data-close]')){closed=true;o.remove();return}const c=e.target.closest('.grid-card');if(c){select(+c.dataset.i);closed=true;openDoc(files[idx]);o.remove();}});
  o.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();closed=true;o.remove()}else if(['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();e.stopPropagation();const cols=Math.max(1,Math.floor(o.querySelector('.grid-cards').clientWidth/230));const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:e.key==='ArrowDown'?cols:-cols;select(idx+d)}else if(e.key==='Enter'&&files[idx]){e.preventDefault();e.stopPropagation();openDoc(files[idx]);closed=true;o.remove()}} ,true);
  o.tabIndex=0; o.focus();
  // Load light text previews in small batches so opening the overview stays quick.
  for(let start=0;start<files.length&&!closed;start+=12){await Promise.all(files.slice(start,start+12).map(async(rel,j)=>{try{const r=await fetch('/rch/raw?p='+encodeURIComponent(rel));if(!r.ok)return;const raw=await r.text(), txt=raw.replace(/^---[\s\S]*?---\s*/,'').replace(/```[\s\S]*?```/g,' ').replace(/!\[[^\]]*\]\([^)]*\)/g,' ').replace(/[#>*_`~\[\]()]/g,' ').replace(/\s+/g,' ').trim();const p=cards[start+j]?.querySelector('.preview');if(p)p.textContent=txt.slice(0,230)||'No preview text';}catch(e){}}));}
}
window.rchChooseLibrary = chooseLibrary;
window.rchGridView = openGridView;
async function importFiles() {
  if (!S.root) {
    await chooseLibrary();
    if (!S.root) return;
  }
  const a = R.api(), ex = S.importExts.map(e => '*' + e).join(';');
  const ps = a && await a.pick_files(['Documents (' + ex + ')', 'All files (*.*)']); if (!ps || !ps.length) return;
  const d = await J('/rch/import', { paths: ps, folder: S.scope });
  if (!d.ok) return toast(d.error);
  await refreshTree();
  if (d.rels.length) await openDoc(d.rels[0], { drill: false });
  const added = d.rels.length - (d.duplicates || 0);
  toast(d.errors.length ? `Imported ${added}; skipped ${d.duplicates || 0} duplicate; ${d.errors.length} failed: ${d.errors[0][0]} — ${d.errors[0][1]}` : `Imported ${added}; skipped ${d.duplicates || 0} duplicate${d.duplicates === 1 ? '' : 's'}${d.rels.length ? ' · converted view opened' : ''}`);
}
async function newNote(folder = S.scope) {
  const d = await J('/rch/op', { op: 'newfile', rel: folder }); if (!d.ok) return R.alert(d.error);
  if (folder) S.exp.add(folder);
  await refreshTree(); await openDoc(d.rel); startEdit();
}
async function newFolder(parent = S.scope) {
  const n = ((await R.input('New folder name', 'New Folder')) || '').trim(); if (!n) return;
  const d = await J('/rch/op', { op: 'mkdir', rel: parent, to: n }); d.ok ? (parent && S.exp.add(parent), refreshTree()) : R.alert(d.error);
}
async function afterOp(oldRel, newRel) {
  await refreshTree();
  if (S.cur && S.cur.rel === oldRel) newRel ? openDoc(newRel) : clearDoc();
}
async function renameItem(rel, isDir) {
  const cur = isDir ? base(rel) : stem(base(rel)), n = ((await R.input('Rename', cur)) || '').trim(); if (!n || n === cur) return;
  const d = await J('/rch/op', { op: 'rename', rel, to: n }); d.ok ? afterOp(rel, isDir ? '' : d.rel) : R.alert(d.error);
}
async function moveItem(rel, isDir) {
  const t = await R.input('Move to folder (path inside the library; leave empty for the top level)', dir(rel)); if (t === null || t === undefined) return;
  const d = await J('/rch/op', { op: 'move', rel, to: t.trim().replace(/^[\\/]+|[\\/]+$/g, '') }); d.ok ? afterOp(rel, isDir ? '' : d.rel) : R.alert(d.error);
}
async function deleteItem(rel, isDir) {
  const nm = isDir ? base(rel) : stem(base(rel));
  if (!(await R.confirm(isDir ? `Move the folder “${nm}” and everything in it to the Recycle Bin?` : `Move “${nm}” to the Recycle Bin?\n\nThe file is removed from your library folder on disk (you can restore it from the Recycle Bin).`, 'Move to Recycle Bin'))) return;
  const d = await J('/rch/op', { op: 'delete', rel }); d.ok ? afterOp(rel, '') : R.alert(d.error);
}
const shell = (act, rel) => J('/rch/shell', { act, rel });
const reindex = async () => { if (await R.confirm('Rebuild the search index? Your Markdown files are not touched.', 'Rebuild')) { S.ready = false; await J('/rch/reindex', {}); toast('Rebuilding index…'); } };
function itemMenu(e, r) {
  const rel = relOf(r), isDir = r.t === 'dir';
  menu(e.clientX, e.clientY, isDir
    ? [['New Note Here', () => newNote(rel)], ['New Folder Inside…', () => newFolder(rel)], ['Focus This Folder', () => setScope(rel)], '-', ['Rename…', () => renameItem(rel, 1), 'F2'], ['Move…', () => moveItem(rel, 1)], ['Show in Explorer', () => shell('reveal', rel)], '-', ['Move to Recycle Bin…', () => deleteItem(rel, 1), 'Del']]
    : [['Open', () => openDoc(rel)], [favorite(rel) ? 'Remove from Favorites' : 'Add to Favorites', () => toggleFavorite(rel)], ['Rename…', () => renameItem(rel, 0), 'F2'], ['Move…', () => moveItem(rel, 0)], '-', ['Show in Explorer', () => shell('reveal', rel)], ['Open in Default App', () => shell('open', rel)], ['Copy Path', () => navigator.clipboard.writeText(rel)], '-', ['Move to Recycle Bin…', () => deleteItem(rel, 0), 'Del']]);
}
function menu(x, y, items) {
  closeMenu();
  const m = document.createElement('div'); m.className = 'rch-menu'; m.id = 'rch-menu';
  m.innerHTML = items.map((it, i) => (it === '-' ? '<hr>' : it.colors
    ? `<div class="mi colors" data-i="${i}">${COLORS.map(c => `<span class="dot c-${c[0]}" data-c="${c[0]}" title="${c[1]}"></span>`).join('')}</div>`
    : `<div class="mi${it[3] === false ? ' off' : ''}" data-i="${i}">${esc(it[0])}<span>${esc(it[2] || '')}</span></div>`)).join('');
  document.body.appendChild(m);
  m.style.left = Math.max(4, Math.min(x, innerWidth - m.offsetWidth - 8)) + 'px'; m.style.top = Math.max(4, Math.min(y, innerHeight - m.offsetHeight - 8)) + 'px';
  m.onclick = e => {
    const el = e.target.closest('.mi'); if (!el || el.classList.contains('off')) return;
    const it = items[+el.dataset.i];
    if (it.colors) { const dot = e.target.closest('.dot'); if (dot) { closeMenu(); it.pick(dot.dataset.c); } } else { closeMenu(); it[1](); }
  };
}
const closeMenu = () => { const m = $('#rch-menu'); if (m) m.remove(); };

/* ======================= popovers ======================= */
const hidePops = () => { $('#rch-pop-ol').hidden = true; $('#rch-pop-aa').hidden = true; };
function togglePop(k) {
  const p = $('#rch-pop-' + k), show = p.hidden; hidePops(); if (!show) return;
  if (k === 'ol') {
    const hs = [...$('#rch-doc').querySelectorAll('h1,h2,h3,h4')];
    p.innerHTML = hs.length ? hs.map((h, i) => `<button class="o" data-h="${i}" style="padding-left:${8 + (+h.tagName[1] - 1) * 12}px">${esc(h.textContent)}</button>`).join('') : '<div class="rch-note">No headings in this document.</div>';
    p.onclick = e => { const b = e.target.closest('[data-h]'); if (b) { hs[+b.dataset.h].scrollIntoView({ block: 'start' }); hidePops(); } };
  } else {
    $('#aa-font').innerHTML = fontOptions(S.set.readFont); $('#aa-size').value = S.set.fontSize; $('#aa-w').value = S.set.lineWidth;
  }
  p.hidden = false;
}

/* ======================= settings + guide (the in-app tutorial) ======================= */
const GUIDE = [
  ['Start here', [
    ['Choose your library once', 'Settings ▸ General, or Ctrl+Shift+O. Your .md files stay exactly where they are; Rechopedia only reads and writes them.'],
    ['Add documents', 'Copy .md files into the folder in Explorer, drag them onto this window, or press Ctrl+O. Name clashes become “name (2).md” — nothing is overwritten.'],
    ['Read, then edit', 'Click a document to read it. Ctrl+E shows the Markdown source; Ctrl+S saves and returns to the preview; Esc closes the editor.'],
    ['Everything is live', 'Files added, renamed, edited or deleted outside the app appear automatically; the search index updates only for what changed.']]],
  ['Search (English + Bengali)', [
    ['Focus search', 'Ctrl+F or Ctrl+K. Searches file names, folders, headings and full text; partial words work.'],
    ['Phrase and sentence queries', 'Exact ordered phrases rank first, all-keyword matches rank next, and longer sentences may return documents matching at least 60% of meaningful keywords. Short multiword searches require every term.'],
    ['Move through results', '↑ / ↓ browse results and open them. Enter / Shift+Enter (or F3 / Shift+F3) jump to the next / previous match inside the document.'],
    ['Bengali suggestions', 'While you type, words from your own library are suggested under the box. Tab accepts; nothing changes unless you accept.'],
    ['Clear', 'Esc inside the search box, or the × button. Your query stays active while you read.']]],
  ['Library', [
    ['Favorites', 'Click the star beside a document or use its context menu, then open it again from the Favorites tab.'],
    ['Folders', 'Click to expand / collapse (← → on the keyboard). Double-click a folder to focus it; use the breadcrumbs to go back up.'],
    ['Sort & Recent', 'Name · Modified · Opened (menu next to the tabs). The Recent tab lists the last documents you opened.'],
    ['Right-click for smart actions', 'Rename (F2), Move, Show in Explorer, Open in default app, Copy path, New note/folder, Move to Recycle Bin (Delete).'],
    ['New note', 'Ctrl+N creates “Untitled.md” in the focused folder and opens the editor.']]],
  ['Reading', [
    ['Aa menu', 'Reading font, size and line width. Ctrl+= / Ctrl+− / Ctrl+0 change the size.'],
    ['Outline', 'Ctrl+J lists the headings of the open document; click one to jump.'],
    ['Links', 'Links to other .md files open inside Rechopedia; web links open in your browser. Relative images work.'],
    ['Theme', 'Use the dark / light toggle in the title bar (Rython).']]],
  ['Fonts (Bengali)', [
    ['Add a font', 'Settings ▸ Appearance ▸ Add font files…  (.ttf .otf .woff .woff2). Or drop files into the fonts folder (button in the same tab) and reopen Settings.'],
    ['Fallback', 'Without a custom font, Nirmala UI / Shonar Bangla / Vrinda render Bengali correctly, including conjuncts and mixed Bengali–English text.']]],
  ['Rython window tips', [
    ['Unibar', 'Use the configurable shortcut in Settings ▸ General (default Alt+S), or double-click the centered Rechopedia title to open search; then type //settings, //guide, //library, //import, //new, //reindex, //favorites, //sort name|mtime|opened.'],
    ['Snap & size', 'Alt+← / → snap to halves, Alt+↓ centre, Alt+↑ maximise / restore. Double-click an empty part of the title bar to maximise or restore.'],
    ['Sidebars', '← / → collapse or expand the sidebars when focus is not in a text box or the library list. Drag the library edge to resize; the width is remembered.']]],
];
const KEYS = [['Ctrl+F / Ctrl+K', 'Search'], ['↑ ↓', 'Browse results / library'], ['Enter / Shift+Enter', 'Next / previous match'], ['F3 / Shift+F3', 'Next / previous match'], ['Esc', 'Clear search · close editor / panels'],
  ['Ctrl+E', 'Edit ⇄ preview'], ['Ctrl+S', 'Save'], ['Ctrl+O', 'Import Markdown'], ['Ctrl+N', 'New note'], ['Ctrl+Shift+O', 'Change library'], ['Ctrl+J', 'Outline'],
  ['Ctrl+, ', 'Settings'], ['Ctrl+= / − / 0', 'Text size'], ['F2 / Delete', 'Rename / delete (in library list)'], ['Tab / Shift+Tab', 'Indent / outdent (editor)'], ['Alt+S / custom setting', 'Open Unibar search'], ['Double-click title', 'Open Unibar search'], ['Double-click empty title bar', 'Maximize / restore']];
const TABS = {
  general: () => `<h3>General</h3>
    <div class="row"><div><b>Library folder</b><div class="mut">${esc(S.root || 'Not chosen yet')}</div></div><button class="sec" data-a="lib">Change…</button></div>
    <div class="row"><div><b>Open library in Explorer</b></div><button class="sec" data-a="exp">Open</button></div>
    <div class="row"><div><b>Unibar search shortcut</b><div class="mut">Choose a key combination that does not overlap another Rechopedia shortcut.</div></div><button class="sec" id="rch-shortcut" data-a="shortcut" aria-label="Change Unibar search shortcut">${esc(S.set.unibarShortcut || 'Alt+S')}</button></div>
    <div class="row"><div><b>Favorites count badge</b><div class="mut">Show the number of saved favorites on the Library bar.</div></div><input id="st-fav-count" type="checkbox" ${S.set.showFavCount === false ? '' : 'checked'}></div>
    <div class="row"><div><b>Confirm before springing to next document</b><div class="mut">Turn off to open the next document immediately when the spring gesture completes.</div></div><input id="st-ask-next" type="checkbox" ${S.set.askBeforeNext === false ? '' : 'checked'}></div>
    <div class="row"><div><b>Search index</b><div class="mut">${S.ready ? S.files.size + ' documents indexed' : 'Indexing…'} · stored in %APPDATA%\\Rechopedia (safe to delete)</div></div><button class="sec" data-a="reidx">Rebuild</button></div>`,
  appearance: () => `<h3>Appearance &amp; Fonts</h3>
    <div class="row"><b>Interface font</b><select id="st-ui">${fontOptions(S.set.uiFont)}</select></div>
    <div class="row"><b>Reading &amp; editor font</b><select id="st-read">${fontOptions(S.set.readFont)}</select></div>
    <div class="row"><div><b>Custom fonts</b><div class="mut">${S.fonts.length ? S.fonts.map(f => esc(f.family)).join(', ') : 'None added yet'}</div></div><span><button class="sec" data-a="font">Add font files…</button> <button class="sec" data-a="fdir">Open folder</button></span></div>
    <div class="row"><div><b>Theme</b><div class="mut">Use the dark / light toggle in the title bar.</div></div></div>`,
  guide: () => `<h3>Guide &amp; Shortcuts</h3>` + GUIDE.map(([h, items]) => `<h4>${h}</h4><ul>${items.map(([a, b]) => `<li><b>${a}.</b> ${esc(b)}</li>`).join('')}</ul>`).join('')
    + `<h4>Keyboard shortcuts</h4><table>${KEYS.map(([k, v]) => `<tr><td><kbd>${esc(k.trim())}</kbd></td><td>${esc(v)}</td></tr>`).join('')}</table>`,
  about: () => `<h3>Rechopedia 1.1.1</h3><p>A focused, local-first library for reading and working with Markdown, text, and office documents. Search stays on your device; PDFs open in their original view, with optional resumable OCR and editable Markdown. Export clean PDFs or print the rendered page.</p>
    <div class="row"><b>Release</b><span>1.1.1 · optimized for Windows 11</span></div><div class="row"><b>Developer</b><span>Ryan Ahmed</span></div><div class="row"><b>Built on</b><span>Rython (Flask · pywebview)</span></div><div class="row"><b>Your data</b><span>Plain files in your own folder · no cloud</span></div>`,
};
function openSettings(tab = 'general') {
  const old = $('#rch-settings'); if (old) old.remove();
  const o = document.createElement('div'); o.id = 'rch-settings'; o.className = 'rch rch-ov';
  o.innerHTML = `<div class="rch-sheet"><nav>${[['general', 'General'], ['appearance', 'Appearance & Fonts'], ['guide', 'Guide & Shortcuts'], ['about', 'About']].map(([k, l]) => `<button data-t="${k}">${l}</button>`).join('')}</nav><section id="rch-sc"></section><button class="ib close" data-x="1">${I.x}</button></div>`;
  document.body.appendChild(o);
  const show = t => { $('#rch-sc', o).innerHTML = TABS[t](); o.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); $('#rch-sc', o).scrollTop = 0; };
  o.onclick = async e => {
    if (e.target === o || e.target.closest('[data-x]')) return o.remove();
    const t = e.target.closest('[data-t]'); if (t) return show(t.dataset.t);
    const a = e.target.closest('[data-a]'); if (!a) return;
    if (a.dataset.a === 'shortcut') { window.rchShortcutCapture = true; a.textContent = 'Press shortcut…'; a.setAttribute('aria-label','Press a shortcut combination, Escape cancels'); return; }
    if (a.dataset.a === 'lib') { await chooseLibrary(); show('general'); }
    else if (a.dataset.a === 'exp') shell('root');
    else if (a.dataset.a === 'reidx') { await reindex(); show('general'); }
    else if (a.dataset.a === 'fdir') shell('fonts');
    else if (a.dataset.a === 'font') {
      const api = R.api(), ps = api && await api.pick_files(['Fonts (*.ttf;*.otf;*.woff;*.woff2)']); if (!ps || !ps.length) return;
      const d = await J('/rch/font', { paths: ps }); if (d.ok) { S.fonts = d.fonts; $('#rch-fonts').href = '/rch/fonts.css?v=' + Date.now(); show('appearance'); toast(`Added ${d.added} font${d.added === 1 ? '' : 's'}`); }
    }
  };
  o.onchange = e => {
    if (e.target.id === 'st-fav-count') { pref('showFavCount', e.target.checked); renderFoot(); return; }
    if (e.target.id === 'st-ask-next') { pref('askBeforeNext', e.target.checked); return; }
    if (e.target.id === 'st-ui') pref('uiFont', e.target.value); else if (e.target.id === 'st-read') pref('readFont', e.target.value); else return;
    applyPrefs();
  };
  show(tab);
}

/* ======================= wiring ======================= */
function wire() {
  const q = $('#rch-q'), L = $('#rch-list');
  q.addEventListener('input', () => {
    S.q = q.value; $('#rch-qx').hidden = !S.q; if (!S.q.trim()) $('#rch-sug').hidden = true;
    doSearch(); doSuggest();
  });
  q.addEventListener('blur', () => setTimeout(() => { $('#rch-sug').hidden = true; }, 150));
  q.addEventListener('keydown', e => {
    if (e.key === 'Tab' && !$('#rch-sug').hidden && S.sug) { e.preventDefault(); acceptSug(S.sug.items[0]); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveFocus(e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (S.marks.length) step(e.shiftKey ? -1 : 1); else moveFocus(0); }
    else if (e.key === 'Escape') { e.preventDefault(); if (S.q) clearSearch(); else q.blur(); }
  });
  $('#rch-sug').addEventListener('mousedown', e => { const s = e.target.closest('.s'); if (s) { e.preventDefault(); acceptSug(s.dataset.w); } });
  $('#rch-qx').onclick = () => { clearSearch(); q.focus(); };
  $('#rch-add').onclick = importFiles; $('#rch-new').onclick = () => newNote();
  $('#rch-grid').onclick = openGridView;
  $('#rch-fav').onclick = () => { if (S.cur) toggleFavorite(S.cur.rel); };
  $('#rch-libname').onclick = e => { const r = e.currentTarget.getBoundingClientRect(); menu(r.left, r.bottom + 4, [['Change Library…', chooseLibrary, 'Ctrl+⇧+O'], ['Show in Explorer', () => shell('root')], ['New Folder…', () => newFolder()], ['Rebuild Search Index', reindex], '-', ['Settings…', () => openSettings(), 'Ctrl+,']]); };
  document.querySelectorAll('.rch-seg button').forEach(b => b.onclick = () => { S.mode = b.dataset.m; pref('mode', S.mode); rebuild(); });
  L.addEventListener('dragstart',e=>{const r=e.target.closest('.rch-row[draggable="true"]');if(!r)return;r.classList.add('dragging');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',relOf(S.rows[+r.dataset.i]));});
  L.addEventListener('dragend',e=>e.target.closest('.rch-row')?.classList.remove('dragging'));
  L.addEventListener('dragover',e=>{const r=e.target.closest('.rch-row[draggable="true"]');if(!r)return;e.preventDefault();document.querySelectorAll('.drop-target').forEach(x=>x.classList.remove('drop-target'));r.classList.add('drop-target');});
  L.addEventListener('drop',e=>{const r=e.target.closest('.rch-row[draggable="true"]');if(!r)return;e.preventDefault();const from=e.dataTransfer.getData('text/plain'),to=relOf(S.rows[+r.dataset.i]),a=(S.set.favorites||[]).filter(x=>S.files.has(x)),fi=a.indexOf(from),ti=a.indexOf(to);if(fi<0||ti<0||fi===ti)return;const [v]=a.splice(fi,1);a.splice(ti,0,v);S.set.favorites=a;pref('favorites',a);rebuild();});
  $('#rch-sort').onchange = e => { pref('sort', e.target.value); rebuild(); };
  $('#rch-crumbs').onclick = e => { const a = e.target.closest('a'); if (a) setScope(a.dataset.s); };
  L.addEventListener('scroll', () => requestAnimationFrame(renderList));
  $('#rch-dvh').onclick = e => { if (e.target.closest('#rch-back')) dvBack(); };
  $('#rch-scroll').addEventListener('scroll', dvSpy, { passive: true });
  L.addEventListener('click', e => {
    const f = e.target.closest('[data-fav]');
    if (f) { e.preventDefault(); e.stopPropagation(); return toggleFavorite(f.dataset.fav); }
    const r = e.target.closest('.rch-row'); L.focus(); if (r) { S.fi = +r.dataset.i; activate(+r.dataset.i); }
  });
  L.addEventListener('dblclick', e => { const r = e.target.closest('.rch-row'), row = r && S.rows[+r.dataset.i]; if (row && row.t === 'dir') setScope(row.rel); });
  L.addEventListener('contextmenu', e => {
    e.preventDefault(); const r = e.target.closest('.rch-row'), row = r && S.rows[+r.dataset.i];
    if (row && row.t === 'tile') return;
    if (row && row.t !== 'res') itemMenu(e, row); else if (row) itemMenu(e, { t: 'file', rel: row.r.rel });
    else menu(e.clientX, e.clientY, [['New Note', () => newNote()], ['New Folder…', () => newFolder()], ['Import Markdown…', importFiles, 'Ctrl+O']]);
  });
  L.addEventListener('keydown', e => {
    const k = e.key, r = S.rows[S.fi >= 0 ? S.fi : selIndex()];
    if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); moveFocus(k === 'ArrowDown' ? 1 : -1); }
    else if (k === 'Backspace' && S.dv) { e.preventDefault(); dvBack(); }
    else if (k === 'ArrowRight' || k === 'ArrowLeft') {
      e.preventDefault(); e.stopPropagation();                      // keep Rython from collapsing the sidebar
      if (S.dv) { if (k === 'ArrowLeft') dvBack(); else if (r && r.t === 'tile') tileGo(r.n); return; }
      if (r && r.t === 'dir') toggleDir(r.rel, k === 'ArrowRight');
      else if (k === 'ArrowLeft' && r && r.t === 'file' && dir(r.rel) && S.mode === 'library') { const i = S.rows.findIndex(x => x.t === 'dir' && x.rel === dir(r.rel)); if (i >= 0) { S.fi = i; scrollToRow(i); renderList(); } }
    }
    else if (k === 'Enter' && r) { if (r.t === 'dir') toggleDir(r.rel); else if (r.t === 'tile') tileGo(r.n); else { openDoc(relOf(r), { drill: r.t !== 'res' }); $('#rch-scroll').focus(); } }
    else if (k === 'F2' && r && r.t !== 'tile') renameItem(relOf(r), r.t === 'dir');
    else if (k === 'Delete' && r && r.t !== 'tile') deleteItem(relOf(r), r.t === 'dir');
  });
  // resizable divider
  $('#rch-resize').addEventListener('mousedown', e => {
    e.preventDefault(); const x0 = e.clientX, w0 = $('.rch-left').offsetWidth;
    const mv = ev => { const w = Math.min(560, Math.max(220, w0 + ev.clientX - x0)); R.setLeftWidth(w); S.set.leftW = w; };
    const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); persist(); };
    addEventListener('mousemove', mv); addEventListener('mouseup', up);
  });
  // reader
  $('#rch-ed').onclick = startEdit; $('#rch-sv').onclick = () => saveEdit(); $('#rch-cl').onclick = closeEdit;
  $('#rch-fp').onclick = () => step(-1); $('#rch-fn').onclick = () => step(1);
  $('#rch-ol').onclick = () => togglePop('ol'); $('#rch-aa').onclick = () => togglePop('aa');
  $('#aa-font').onchange = e => { pref('readFont', e.target.value); applyPrefs(); };
  $('#aa-size').oninput = e => { pref('fontSize', +e.target.value); applyPrefs(); };
  $('#aa-w').oninput = e => { pref('lineWidth', +e.target.value); applyPrefs(); };
  $('#aa-more').onclick = () => { hidePops(); openSettings('appearance'); };
  wireEditor();
  document.addEventListener('click', e => {
    const a = e.target.closest('#rch-doc a'); if (!a) return; e.preventDefault();
    const href = a.getAttribute('href') || '';
    if (a.dataset.md) S.files.has(a.dataset.md) ? openDoc(a.dataset.md) : toast('Linked document not found');
    else if (a.dataset.file) J('/rch/shell', { act: 'open', rel: a.dataset.file }).then(d => { if (!d.ok) toast(d.error || 'Could not open the original file'); });
    else if (/^(https?:|mailto:)/i.test(href)) J('/rch/shell', { act: 'url', url: a.href });
  });
  document.addEventListener('mousedown', e => {
    if (!e.target.closest('#rch-menu')) closeMenu();
    if (!e.target.closest('.rch-pop,#rch-aa,#rch-ol')) hidePops();
  });
  // drag & drop (works everywhere in the window; files are read in JS, so no native path is needed)
  const drop = $('#rch-drop');
  const showDrop = on => { drop.hidden = !on; if (on) drop.textContent = `Drop supported documents, including PDFs, into “${S.scope || libName()}”`; };
  ['dragenter', 'dragover'].forEach(t => addEventListener(t, e => { e.preventDefault(); if ([...(e.dataTransfer && e.dataTransfer.types || [])].includes('Files')) showDrop(true); }));
  addEventListener('dragleave', e => { if (!e.relatedTarget) showDrop(false); });
  addEventListener('drop', async e => {
    e.preventDefault(); showDrop(false);
    if (!S.root) return;
    const ok = new RegExp('(' + S.importExts.map(x => x.replace('.', '\\.')).join('|') + ')$', 'i');
    const fs = [...e.dataTransfer.files].filter(f => ok.test(f.name));
    if (!fs.length) return toast('Supported: ' + S.importExts.join(' '));
    let n = 0, duplicates = 0, bad = '', first = '';
    for (const f of fs) {
      const b = new Uint8Array(await f.arrayBuffer()); let bin = ''; for (let k = 0; k < b.length; k += 32768) bin += String.fromCharCode.apply(null, b.subarray(k, k + 32768));
      const d = await J('/rch/import_blob', { name: f.name, b64: btoa(bin), folder: S.scope }); if (d.ok) { n++; duplicates += d.duplicate ? 1 : 0; first ||= d.rel; } else bad = d.error;
    }
    await refreshTree(); if (first) await openDoc(first, { drill: false });
    toast(bad ? `Imported ${n - duplicates}; skipped ${duplicates} duplicate; ${bad}` : `Imported ${n - duplicates}; skipped ${duplicates} duplicate${duplicates === 1 ? '' : 's'}${first ? ' · converted view opened' : ''}`);
  });
}
function onEsc() {
  if ($('#rch-menu')) return closeMenu();
  if ($('#rch-settings')) return $('#rch-settings').remove();
  if (!$('#rch-pop-ol').hidden || !$('#rch-pop-aa').hidden) return hidePops();
  if (document.activeElement === $('#rch-q')) return;
  if (S.editing) closeEdit();
}
document.addEventListener('keydown', e => {
  if (document.querySelector('.rch-dlg') || !$('#rch-q')) return;
  const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  const go = f => { e.preventDefault(); f(); };
  if (c && (k === 'f' || k === 'k')) go(focusSearch);
  else if (c && k === 'e') go(() => (S.editing ? closeEdit() : startEdit()));
  else if (c && k === 's') go(() => { if (S.editing) saveEdit(); });
  else if (c && e.shiftKey && k === 'o') go(chooseLibrary);
  else if (c && k === 'o') go(importFiles);
  else if (c && k === 'n') go(() => newNote());
  else if (c && k === 'j') go(() => togglePop('ol'));
  else if (c && k === ',') go(() => openSettings());
  else if (c && (k === '=' || k === '+')) go(() => size(1));
  else if (c && k === '-') go(() => size(-1));
  else if (c && k === '0') go(() => size(0));
  else if (e.key === 'F3') go(() => step(e.shiftKey ? -1 : 1));
  else if (e.key === 'Escape') onEsc();
}, true);

/* ======================= pushes from Python (watcher / indexer) ======================= */
window.rchPush = (kind, d) => {
  if (kind === 'progress') { S.prog = d; R.status(`Indexing ${d.done}/${d.total}`); renderFoot(); }
  else if (kind === 'ready') { S.ready = true; S.prog = null; R.status(`${d.count} documents`); renderFoot(); if (S.q.trim()) doSearch(); else renderList(); H('indexReady', d); }
  else if (kind === 'change') {
    for (const [r, m, s] of d.upd) S.files.set(r, [m, s]);
    for (const r of d.dele) S.files.delete(r);
    S.dirs = d.dirs; touched(d.upd.map(u => u[0]), d.dele);
  } else if (kind === 'tree') {
    const old = S.files; S.files = new Map(d.files.map(f => [f[0], [f[1], f[2]]])); S.dirs = d.dirs;
    touched([...S.files.keys()].filter(r => !old.has(r) || old.get(r)[0] !== S.files.get(r)[0]), [...old.keys()].filter(r => !S.files.has(r)));
  } else if (kind === 'error') toast(d);
};
function touched(upd, dele) {
  rebuild(); if (S.q.trim()) doSearch();
  const c = S.cur && S.cur.rel; if (!c) return;
  if (dele.includes(c)) banner('This file was moved, renamed or deleted outside Rechopedia.', [['OK', () => { if (!S.editing) clearDoc(); }]]);
  else if (upd.includes(c) && S.files.get(c)[0] !== S.cur.mtime) {
    if (!S.editing) openDoc(c, { keepScroll: true });
    else banner('This file changed on disk while you are editing.', [['Keep mine', () => {}], ['Reload from disk', () => { S.dirty = false; S.editing = false; openDoc(c); }]]);
  }
}

/* ======================= boot ======================= */
async function boot() {
  if (!R.left() || !R.main()) return console.error('Rechopedia: fill the adapter selectors (Step 0)');
  mount(); wire(); mountCbs.forEach(f => f());
  const st = await J('/rch/state'); if (!st.ok) return toast(st.error);
  Object.assign(S, { set: st.settings, root: st.root, fonts: st.fonts, ready: st.ready, mode: st.settings.mode === 'recent' ? 'library' : st.settings.mode, scope: st.settings.scope, ql: st.quicklook, importExts: st.import_exts });
  S.set.favorites ||= []; S.set.readerState ||= {};
  S.exp = new Set(S.set.expanded || []); applyPrefs(); R.setLeftWidth(S.set.leftW); R.showLeft();
  window.rchOpenSettings = openSettings; window.rchAskConfirm = askConfirm; window.rchUnibarShortcut = S.set.unibarShortcut || 'Alt+S';   // Host entry points
  R.command('settings', () => openSettings()); R.command('guide', () => openSettings('guide')); R.command('library', chooseLibrary);
  R.command('import', importFiles); R.command('new', () => newNote()); R.command('reindex', reindex); R.command('edit', startEdit);
  R.command('favorites', () => { S.mode = 'favorites'; pref('mode', 'favorites'); rebuild(); });
  R.command('recent', () => { S.mode = 'favorites'; pref('mode', 'favorites'); rebuild(); });
  R.command('sort', a => { if (['name', 'mtime', 'opened'].includes(a)) { pref('sort', a); rebuild(); } });
  if (!st.root) {
    $('#rch-doc').innerHTML = `<div class="rch-empty"><h2>Welcome to Rechopedia</h2><p>Choose the folder that holds your Markdown files.<br>They stay where they are — the folder is your library.</p><p><button class="pri" id="rch-first">Choose Library Folder…</button></p></div>`;
    $('#rch-first').onclick = chooseLibrary; renderFoot(); renderList(); return;
  }
  await loadAll(); S.html = WELCOME; $('#rch-doc').innerHTML = WELCOME;
  R.status(S.ready ? `${S.files.size} documents` : 'Indexing…');
  if (S.set.lastDoc && S.files.has(S.set.lastDoc)) {
    const rel = S.set.lastDoc;
    openDoc(rel, { drill: false }).then(() => {
      const state = S.set.readerState?.[rel];
      if (state && S.cur?.rel === rel) $('#rch-scroll').scrollTop = Math.max(0, +state.top || 0);
    });
  }
}
window.RCH = { S, R, $, esc, ic, I, J, toast, debounce, base, dir, stem, coll, COLORS, hooks, GUIDE, KEYS, onMount: f => mountCbs.push(f),
  openDoc, rebuild, renderList, applyHL, gotoMark, startEdit, closeEdit, saveEdit, setMode, size, pref, applyPrefs, openSettings, menu, closeMenu, askConfirm,
  refreshTree, libName, folderFiles, findHeading, goHeading, exitDV, clearSearch, clearDoc, doSearch, importFiles, hidePops, togglePop, markDirty, shell, banner, markHtml, unionRx, dvBack };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else Promise.resolve().then(boot);   // after features.js/studio.js registered
})();
