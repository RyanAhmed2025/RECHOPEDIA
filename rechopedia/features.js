/* Rechopedia features v2: annotations (highlight + comments), comments panel, Unibar search panel, spring "next file",
   read mode, home, export, quick look, copy status, margins. Plugs into app.js through window.RCH. */
(() => {
'use strict';
const C = window.RCH; if (!C) return;
const { S, R, $, esc, I, J, toast, debounce, base, dir, stem, COLORS } = C;
const A = { items: [], rel: '', active: '', pending: null };          // annotations of the open document
const CP = { open: false, lock: 0, wasOpen: false, all: [], pendingJump: '' };
let activeOcr = null;

const SHORTCUT_BLOCKED = new Set(['Ctrl+F','Ctrl+Shift+F','Ctrl+K','Ctrl+Shift+K','Ctrl+E','Ctrl+Shift+E','Ctrl+S','Ctrl+Shift+S','Ctrl+O','Ctrl+Shift+O','Ctrl+N','Ctrl+Shift+N','Ctrl+J','Ctrl+Shift+J','Ctrl+,','Ctrl+=','Ctrl++','Ctrl+-','Ctrl+0','Ctrl+Shift+H','Ctrl+Shift+M','F3','Shift+F3','F11','Alt+ArrowLeft','Alt+ArrowRight','Alt+ArrowUp','Alt+ArrowDown','Alt+F4','Alt+Tab','Alt+Space','Ctrl+Alt+Delete','Ctrl+Shift+Escape']);
function shortcutFromEvent(e) {
  const k = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (/^(Control|Alt|Shift|Meta|OS|Unidentified)$/.test(k) || /^Arrow/.test(k) || /^F\d+$/.test(k)) return '';
  const a=[]; if(e.ctrlKey||e.metaKey)a.push('Ctrl'); if(e.altKey)a.push('Alt'); if(e.shiftKey)a.push('Shift');
  if(!a.length || e.metaKey && !e.ctrlKey || e.getModifierState?.('AltGraph')) return '';
  return a.join('+')+'+'+k;
}
window.rchMatchesUnibarShortcut = e => {
  const spec=window.rchUnibarShortcut||'Alt+S', got=shortcutFromEvent(e);
  return !!got && got.toLowerCase()===spec.toLowerCase();
};
window.rchThemeChanged = theme => { const t=theme==='light'?'light':'dark', f=$('#rch-app-icon'); if(f) f.href='/rch/logo.svg?theme='+t+'&v=2'; const v=$('#rch-doc iframe'); try{v?.contentWindow?.postMessage({type:'rechopedia-theme',theme:t},location.origin);}catch{} };
document.addEventListener('keydown', e => {
  if(!window.rchShortcutCapture) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if(e.key==='Escape') { window.rchShortcutCapture=false; const b=$('#rch-shortcut'); if(b)b.textContent=window.rchUnibarShortcut||'Alt+S'; return; }
  const combo=shortcutFromEvent(e); if(!combo) return;
  const b=$('#rch-shortcut'), current=window.rchUnibarShortcut||'Alt+S';
  if(SHORTCUT_BLOCKED.has(combo) || (SHORTCUT_BLOCKED.has(combo.replace(/\+([A-Z])$/, (_,k)=>'+'+k.toLowerCase())))) { if(b)b.textContent='Unavailable'; setTimeout(()=>{if(b)b.textContent='Press shortcut…';},900); return; }
  window.rchShortcutCapture=false; window.rchUnibarShortcut=combo; C.pref('unibarShortcut',combo); if(b)b.textContent=combo; R.status('Unibar shortcut set to '+combo);
}, true);

const ic = d => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const IC = { hl: ic('<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>'),
  cm: ic('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'), cp: ic('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
  look: ic('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'), del: ic('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'),
  more: ic('<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>'), up: ic('<path d="m6 15 6-6 6 6"/>'), dn: ic('<path d="m6 9 6 6 6-6"/>'),
  jump: ic('<circle cx="12" cy="12" r="9"/><path d="M12 16V8m-4 4 4-4 4 4"/>') };
const uid = () => Math.random().toString(36).slice(2, 10);
const flash = (() => { let t; return m => { R.status(m); clearTimeout(t); t = setTimeout(() => R.status(`${S.files.size} documents`), 2400); }; })();
const strip = ({ _s, _e, ...a }) => a;
const main = () => $('.rch-main');
const winApi = () => R.api();

/* ================= annotations: anchoring (W3C text-quote style: exact + prefix + suffix + offset hint) ================= */
function locate(text, a) {
  let best = -1, bs = -1, i = text.indexOf(a.q);
  while (i >= 0) {
    let sc = 0;
    for (let k = 1; k <= a.p.length && text[i - k] === a.p[a.p.length - k]; k++) sc++;
    for (let k = 0; k < a.x.length && text[i + a.q.length + k] === a.x[k]; k++) sc++;
    sc -= Math.abs(i - a.s) / 1e7;
    if (sc > bs) { bs = sc; best = i; }
    i = text.indexOf(a.q, i + 1);
  }
  return best;
}
function rangeAt(root, s, e) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let pos = 0, started = false, n; const r = document.createRange();
  while ((n = w.nextNode())) {
    const len = n.nodeValue.length;
    if (!started && s < pos + len) { r.setStart(n, s - pos); started = true; }
    if (started && e <= pos + len) { r.setEnd(n, e - pos); return r; }
    pos += len;
  }
  return null;
}
function paint(root, s, e, cls, id) {
  const r = rangeAt(root, s, e); if (!r) return;
  const sc = r.startContainer, so = r.startOffset, ec = r.endContainer, eo = r.endOffset;
  const anc = r.commonAncestorContainer, w = document.createTreeWalker(anc.nodeType === 3 ? anc.parentNode : anc, NodeFilter.SHOW_TEXT);
  const parts = []; let on = false, n;
  while ((n = w.nextNode())) {
    if (n === sc) on = true;
    if (on) parts.push([n, n === sc ? so : 0, n === ec ? eo : n.nodeValue.length]);
    if (n === ec) break;
  }
  for (const [t, a, b] of parts) {
    if (a >= b) continue;
    const mid = a > 0 ? t.splitText(a) : t;
    if (b - a < mid.nodeValue.length) mid.splitText(b - a);
    const m = document.createElement('mark'); m.className = cls; m.dataset.id = id;
    mid.parentNode.replaceChild(m, mid); m.appendChild(mid);
  }
}
function paintAll(el) {
  const text = el.textContent, show = S.set.hlOn !== false;
  for (const a of A.items) { const i = locate(text, a); a._s = i; a._e = i + a.q.length; }
  for (const a of A.items) {
    if (a._s < 0 || !(a.k === 'hl' ? show : show || CP.open)) continue;
    paint(el, a._s, a._e, a.k === 'hl' ? `rch-hl c-${a.c || 'y'}` : 'rch-cm' + (A.active === a.id ? ' active' : ''), a.id);
  }
}
const repaint = () => { S.noJump = true; try { C.applyHL('keep'); } finally { S.noJump = false; } };
function flush() { if (A.pending) { const p = A.pending; A.pending = null; J('/rch/annot', p); } }
let st; function save() { A.pending = { rel: A.rel, items: A.items.map(strip) }; clearTimeout(st); st = setTimeout(flush, 450); }
C.hooks.beforeRender = async rel => {
  if (A.rel === rel) return;
  flush(); const d = await J('/rch/annot?rel=' + encodeURIComponent(rel));
  A.items = d.ok ? d.items : []; A.rel = rel; A.active = '';
};
C.hooks.afterRender = el => { if (S.cur && A.rel === S.cur.rel) paintAll(el); };
C.hooks.docOpened = async () => { hideBar(); const rel=S.cur?.rel; if(rel&&/\.pdf$/i.test(rel)){const status=await J('/rch/pdf-ocr-status?rel='+encodeURIComponent(rel));if(S.cur?.rel===rel&&status.ok){S.pdfOcr=!!status.has_ocr;C.setMode();const b=$('#rch-pdf-ocr');if(!status.has_ocr&&status.progress?.completed)b.textContent=`Resume OCR (${status.progress.completed}/${status.progress.total})`;}} if (CP.open) { const d=await J('/rch/annot/all'); CP.all=d.ok?d.items:[]; cpRender(); if(CP.pendingJump){const id=CP.pendingJump;CP.pendingJump='';let tries=0;const jump=()=>{const mark=[...document.querySelectorAll('#rch-doc mark.rch-cm')].find(m=>m.dataset.id===id);if(mark){activate(id,'card');return;}if(++tries<30)requestAnimationFrame(jump);};requestAnimationFrame(jump);} } };

/* ================= selection -> annotation ================= */
function selInfo() {
  const sel = getSelection(); if (!sel.rangeCount || sel.isCollapsed) return null;
  const r = sel.getRangeAt(0), art = $('#rch-doc'); if (!art || !art.contains(r.commonAncestorContainer)) return null;
  const pre = document.createRange(); pre.selectNodeContents(art); pre.setEnd(r.startContainer, r.startOffset);
  let s = pre.toString().length, q = r.toString();
  const lead = q.length - q.trimStart().length; q = q.trim(); s += lead; if (!q) return null;
  const text = art.textContent;
  return { q, s, p: text.slice(Math.max(0, s - 32), s), x: text.slice(s + q.length, s + q.length + 32), rect: r.getBoundingClientRect() };
}
function addAnn(kind, color) {
  const i = selInfo(); if (!i || !S.cur) return null;
  const a = { id: uid(), k: kind, c: color || S.set.hlColor || 'y', q: i.q, p: i.p, x: i.x, s: i.s, note: '', t: Date.now() };
  A.items.push(a); save(); getSelection().removeAllRanges(); hideBar();
  if (kind === 'hl') { C.pref('hlColor', a.c); if (S.set.hlOn === false) toggleHl(true); }
  repaint(); return a;
}
const find = id => A.items.find(a => a.id === id);
function recolor(id, c) { const a = find(id); if (a) { a.c = c; C.pref('hlColor', c); save(); repaint(); } }
function removeAnn(id) { A.items = A.items.filter(a => a.id !== id); save(); repaint(); if (CP.open) cpRender(); }
async function copyText(t) { try { await navigator.clipboard.writeText(t); flash(`Copied ${Array.from(t).length} characters`); } catch (e) { toast('Copy failed'); } }
const lookup = async t => { const d = await J('/rch/shell', { act: 'search', text: t }); if (!d.ok) { S.ql = false; toast('Quick Look is unavailable here'); } };
async function comment() {
  let a = null; const i = selInfo();
  if (i) a = addAnn('cm'); else if (A.focusId) a = find(A.focusId);
  if (a) { if (a.k === 'hl') { a.k = 'cm'; save(); } openPanel(a.id); }
}

/* floating selection bar */
function barHtml(withDel) {
  return `<div class="dots">${COLORS.map(c => `<span class="dot c-${c[0]}" data-c="${c[0]}" title="${c[1]}"></span>`).join('')}</div><i></i>
    <button class="ib" data-a="cm" title="Comment">${IC.cm}</button><button class="ib" data-a="cp" title="Copy (Ctrl+C)">${IC.cp}</button>
    <button class="ib${S.ql ? '' : ' off'}" data-a="look" title="Quick Look (Google)">${IC.look}</button>${withDel ? `<button class="ib" data-a="del" title="Remove highlight">${IC.del}</button>` : ''}`;
}
function showBar(rect, id) {
  let bar = $('#rch-sel');
  if (!bar) { bar = document.createElement('div'); bar.id = 'rch-sel'; bar.className = 'rch rch-selbar'; main().appendChild(bar); bar.addEventListener('mousedown', e => e.preventDefault()); }
  bar.innerHTML = barHtml(!!id); bar.dataset.id = id || ''; bar.hidden = false;
  const host = main().getBoundingClientRect(), w = bar.offsetWidth, h = bar.offsetHeight;
  let x = rect.left + rect.width / 2 - w / 2, y = rect.top - h - 10;
  if (y < host.top + 54) y = rect.bottom + 10;
  x = Math.max(host.left + 8, Math.min(x, host.right - w - 8)); y = Math.min(y, host.bottom - h - 8);
  bar.style.left = x - host.left + 'px'; bar.style.top = y - host.top + 'px';
}
const hideBar = () => { const b = $('#rch-sel'); if (b) b.hidden = true; };
function barClick(e) {
  const bar = $('#rch-sel'), id = bar.dataset.id, dot = e.target.closest('.dot'), b = e.target.closest('button'); if (!dot && !b) return;
  const t = id && find(id) ? find(id).q : (selInfo() || {}).q || '';
  if (dot) { id ? recolor(id, dot.dataset.c) : addAnn('hl', dot.dataset.c); hideBar(); return; }
  const a = b.dataset.a;
  if (a === 'cm') { A.focusId = id; comment(); } else if (a === 'cp') copyText(t); else if (a === 'del') removeAnn(id);
  else if (a === 'look' && S.ql && t) lookup(t);
  hideBar();
}

/* ================= right-click menu ================= */
function docMenu(e) {
  e.preventDefault(); const i = selInfo(), m = e.target.closest('mark.rch-hl, mark.rch-cm'), id = m && m.dataset.id;
  if (i) {
    const t = i.q, short = t.length > 22 ? t.slice(0, 22) + '…' : t;
    C.menu(e.clientX, e.clientY, [['Copy', () => copyText(t), 'Ctrl+C'], ['Comment…', () => comment()], ['Highlight', () => addAnn('hl')], { colors: true, pick: c => addAnn('hl', c) }, '-',
      [`Quick Look “${short}”`, () => lookup(t), 'Google', S.ql && t.length <= 200], ['Search in Library', () => { const q = $('#rch-q'); q.value = t.slice(0, 80); q.dispatchEvent(new Event('input')); }]]);
  } else if (id && find(id)) {
    const a = find(id);
    C.menu(e.clientX, e.clientY, [a.k === 'hl' ? { colors: true, pick: c => recolor(id, c) } : ['Edit comment', () => openPanel(id)], ['Add comment', () => { A.focusId = id; comment(); }], ['Copy text', () => copyText(a.q)], '-', ['Remove', () => removeAnn(id)]]);
  } else {
    C.menu(e.clientX, e.clientY, [['Edit', () => C.startEdit(), 'Ctrl+E'], ['Read mode', () => readMode(), '//read'], [S.set.hlOn === false ? 'Show highlights' : 'Hide highlights', () => toggleHl(), 'Ctrl+⇧+H'], [CP.open ? 'Close comments' : 'Comments panel', () => (CP.open ? closePanel() : openPanel()), 'Ctrl+⇧+M']]);
  }
}

/* ================= highlights on/off ================= */
function toggleHl(force) {
  const on = force === undefined ? S.set.hlOn === false : !!force;
  C.pref('hlOn', on); const b = $('#rch-hlt'); if (b) b.classList.toggle('on', on);
  repaint(); flash(on ? 'Highlights on' : 'Highlights off');
}

/* ================= comments panel (Rython's right sidebar) ================= */
const cmList = () => {
  const here=A.items.filter(a=>a.k==='cm').map(a=>({...a,rel:A.rel}));
  const other=CP.all.filter(a=>a.rel!==A.rel);
  return [...here,...other].sort((x,y)=>((y.rel===S.cur?.rel)-(x.rel===S.cur?.rel))||((y.t||0)-(x.t||0)));
};
const fit = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
function cpRender() {
  const host = R.right(); if (!host) return;
  const list = cmList();
  host.innerHTML = `<div class="rch rch-cmp"><div class="cm-h"><b>Comments</b><span>${list.length}</span><button class="ib" id="cm-x" title="Close">${I.x}</button></div>
    <div class="cm-list" id="cm-list">${list.length ? list.map(a => {const local=a.rel===S.cur?.rel;return `<div class="cm-card${local&&a._s < 0 ? ' lost' : ''}${local&&A.active === a.id ? ' on' : ''}" data-id="${a.id}" data-rel="${esc(a.rel)}"><div class="cm-qrow"><blockquote>${esc(a.q)}</blockquote><button class="ib" data-jump title="Jump to highlighted text" aria-label="Jump to highlighted text" ${local&&a._s < 0 ? 'disabled' : ''}>${IC.jump}</button></div>
      <textarea rows="1" placeholder="Add a comment…" spellcheck="false" ${local?'':'readonly'}>${esc(a.note || '')}</textarea>
      <div class="cm-f"><span>${local&&a._s < 0 ? 'Original text not found' : (local?'This document · ':'')+new Date(a.t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span><button class="ib" data-del title="Delete" ${local?'':'disabled'}>${IC.del}</button></div></div>`}).join('')
      : '<div class="rch-note">Select text, right-click, then choose <b>Comment</b>.</div>'}</div></div>`;
  const L = $('#cm-list', host);
  L.querySelectorAll('textarea').forEach(t => { fit(t); t.addEventListener('input', () => { const a = find(t.closest('.cm-card').dataset.id); a.note = t.value; fit(t); save(); }); });
  host.onclick = e => {
    if (e.target.closest('#cm-x')) return closePanel();
    const card = e.target.closest('.cm-card'); if (!card) return;
    if (e.target.closest('[data-del]')) { if(card.dataset.rel!==A.rel)return toast('Open that document to remove its comment'); return removeAnn(card.dataset.id); }
    if(card.dataset.rel!==S.cur?.rel){CP.pendingJump=card.dataset.id; C.openDoc(card.dataset.rel,{drill:false}); return;}
    if (e.target.closest('[data-jump]')) { e.preventDefault(); return activate(card.dataset.id, 'card'); }
    activate(card.dataset.id, 'card');
  };
  L.addEventListener('scroll', debounce(() => {                           // scrolling the panel walks the document, one quote at a time
    if (!CP.open || Date.now() < CP.lock) return;
    const top = L.getBoundingClientRect().top + 40, c = [...L.querySelectorAll('.cm-card')].find(x => x.getBoundingClientRect().bottom > top);
    if (c && c.dataset.id !== A.active) activate(c.dataset.id, 'scroll');
  }, 70), { passive: true });
}
function activate(id, from) {
  A.active = id;
  document.querySelectorAll('.cm-card').forEach(c => c.classList.toggle('on', c.dataset.id === id));
  document.querySelectorAll('#rch-doc mark.rch-cm').forEach(m => m.classList.toggle('active', m.dataset.id === id));
  if (from !== 'doc') { const m = document.querySelector(`#rch-doc mark.rch-cm[data-id="${id}"]`); if (m) m.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  if (from !== 'scroll') { const c = document.querySelector(`.cm-card[data-id="${id}"]`); if (c) { CP.lock = Date.now() + 700; c.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); if (from === 'new') c.querySelector('textarea').focus(); } }
}
function openPanel(focusId) {
  if (!R.right()) return toast('Comments panel is not wired yet (adapter.right)');
  CP.open = true; R.openRight(); main().classList.add('rch-cm-open'); J('/rch/annot/all').then(d=>{CP.all=d.ok?d.items:[];if(CP.open)cpRender();}); cpRender(); repaint();
  const first = focusId || A.active || (cmList()[0] || {}).id; if (first) setTimeout(() => activate(first, focusId ? 'new' : 'card'), 60);
  $('#rch-cmt') && $('#rch-cmt').classList.add('on');
}
function closePanel(silent) {
  if (!CP.open) return; CP.open = false; main().classList.remove('rch-cm-open'); if (!silent) R.closeRight();
  $('#rch-cmt') && $('#rch-cmt').classList.remove('on'); repaint();
}

/* Keep the reading controls available on demand and out of the way during downward reading. */
function initReaderToolbar() {
  const host = main(), sc = $('#rch-scroll'), bar = host.querySelector('.rch-top');
  let last = sc.scrollTop, direction = 0, hideTimer = 0, pointerHot = false, overBar = false;
  const show = () => { clearTimeout(hideTimer); host.classList.remove('rch-bar-hidden'); };
  const trackScroll = y => {
    const d = y - last; last = y;
    if (y <= 2 || d < -2) { direction = -1; show(); }
    else if (d > 2) { direction = 1; scheduleHide(); }
  };
  const scheduleHide = () => {
    clearTimeout(hideTimer); hideTimer = setTimeout(() => {
      if (direction > 0 && !pointerHot && !overBar && last > 4) host.classList.add('rch-bar-hidden');
    }, 950);
  };
  sc.addEventListener('scroll', () => trackScroll(sc.scrollTop), { passive: true });
  // PDF.js scrolls inside a same-origin iframe, so the outer reader never sees
  // its movement. Track its own page scroller and feed it through the same
  // delayed hide/show behavior used by Markdown reading.
  let pdfFrame = null, pdfScroller = null;
  const bindPdfScroller = () => {
    const frame = $('#rch-doc iframe');
    if (!frame || frame === pdfFrame) return;
    pdfFrame = frame; pdfScroller = null;
    const connect = () => {
      try {
        const inner = frame.contentDocument?.querySelector('#viewerContainer');
        if (!inner || inner === pdfScroller) return;
        pdfScroller = inner; last = inner.scrollTop; direction = 0; show();
        inner.addEventListener('scroll', () => trackScroll(inner.scrollTop), { passive: true });
      } catch { /* the PDF frame may not have finished loading yet */ }
    };
    frame.addEventListener('load', connect);
    connect();
  };
  new MutationObserver(bindPdfScroller).observe($('#rch-doc'), { childList: true, subtree: true });
  host.addEventListener('pointermove', e => {
    const hot = e.clientY <= host.getBoundingClientRect().top + 34;
    if (hot) show();
    else if (pointerHot && direction > 0) scheduleHide();
    pointerHot = hot;
  }, { passive: true });
  bar.addEventListener('pointerenter', () => { overBar = true; show(); });
  bar.addEventListener('pointerleave', () => { overBar = false; if (direction > 0) scheduleHide(); });
}

/* ================= spring "open next file" ================= */
function initSpring() {
  const sc = $('#rch-scroll'), art = $('#rch-doc'), host = main(), TH = 110;
  host.insertAdjacentHTML('beforeend', '<div class="rch-spring" id="rch-spring" hidden><div class="ring"></div><span></span></div><div class="rch-nextbar" id="rch-nextbar" hidden></div>');
  const pill = $('#rch-spring'); let pull = 0, d = 1, timer = 0, keyHeld = false, keyFrame = 0;
  const sibling = () => { if (!S.cur) return null; const f = C.folderFiles(S.cur.rel); return f[f.indexOf(S.cur.rel) + 1] || null; };
  const apply = () => {
    art.style.transition = 'none'; art.style.transform = `translateY(${-d * pull * 0.6}px)`;
    const p = Math.min(1, pull / TH), nx = sibling();
    pill.hidden = false; pill.style.setProperty('--p', p); pill.dataset.d = d; pill.classList.toggle('ready', p >= 1 && !!nx);
    pill.querySelector('span').textContent = !nx ? 'Last document in this folder' : p >= 1 ? `Release to open “${stem(base(nx))}”` : `Keep pulling for “${stem(base(nx))}”`;
  };
  const release = () => {
    const hit = pull >= TH; pull = 0; d = 1; pill.hidden = true;
    art.style.transition = 'transform .55s cubic-bezier(.34,1.56,.64,1)'; art.style.transform = '';       // the spring
    if (hit) ask();
  };
  sc.addEventListener('wheel', e => {
    if (S.editing || !S.cur) return;
    const atB = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2, dy = e.deltaY;
    if (dy < 0) { if(pull){pull=Math.max(0,pull-Math.abs(dy)*.6);apply();clearTimeout(timer);timer=setTimeout(release,140);e.preventDefault();} return; }
    if (!pull && !atB) return;
    pull = Math.min(230, pull + Math.abs(dy) * .55 / (1 + pull / 140));
    e.preventDefault(); apply(); clearTimeout(timer); timer = setTimeout(release, 140);
  }, { passive: false });
  function ask() {
    const nx = sibling(); if (!nx) return;
    if(S.set.askBeforeNext===false){C.openDoc(nx,{drill:!S.q.trim()});return;}
    const bar = $('#rch-nextbar'); bar.innerHTML = `<span>Next document: <b>${esc(stem(base(nx)))}</b></span><button class="pri" data-o>Open ↵</button><button class="sec" data-s>Stay</button>`;
    bar.hidden = false;
    const done = go => { bar.hidden = true; document.removeEventListener('keydown', kd, true); clearTimeout(tm); if (go) C.openDoc(nx, { drill: !S.q.trim() }); };
    const kd = e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); } else if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    bar.onclick = e => { if (e.target.closest('[data-o]')) done(true); else if (e.target.closest('[data-s]')) done(false); };
    document.addEventListener('keydown', kd, true); const tm = setTimeout(() => done(false), 9000);
  }
  document.addEventListener('keydown',e=>{
    if(e.key!=='ArrowDown'||e.repeat||S.editing||!S.cur||R.unibarInput()?.matches(':focus'))return;
    const t=e.target,tag=t?.tagName||'';if(/INPUT|TEXTAREA|SELECT|BUTTON/.test(tag)||t?.isContentEditable)return;
    if(sc.scrollTop+sc.clientHeight<sc.scrollHeight-2)return;
    e.preventDefault();e.stopImmediatePropagation();keyHeld=true;pull=0;d=1;
    const pump=()=>{if(!keyHeld)return;pull=Math.min(230,pull+8);apply();keyFrame=requestAnimationFrame(pump);};pump();
  },true);
  document.addEventListener('keyup',e=>{if(e.key==='ArrowDown'&&keyHeld){e.preventDefault();e.stopImmediatePropagation();keyHeld=false;cancelAnimationFrame(keyFrame);release();}},true);
  window.addEventListener('blur',()=>{if(keyHeld){keyHeld=false;cancelAnimationFrame(keyFrame);pull=0;release();}});
}

/* ================= read mode, home ================= */
async function readMode(on) {
  on = on === undefined ? !S.read : on; if (on === !!S.read) return;
  if (on && !S.cur) return toast('Open a document first');
  if (on && S.editing) { await C.closeEdit(); if (S.editing) return; }
  S.read = on; document.body.classList.toggle('rch-read', on);
  if (on) { CP.wasOpen = CP.open; closePanel(true); hideBar(); }
  R.focusMode(on);
  if (!on && CP.wasOpen) { CP.wasOpen = false; openPanel(); }
  if (on) flash('Read mode — Esc to exit'); $('#rch-scroll').focus();
}
async function home() {
  if (S.editing) { if (S.dirty && !(await C.askConfirm('Discard your unsaved changes and return home?', 'Discard'))) return; S.editing = false; S.dirty = false; C.setMode(); }
  if (S.read) { S.read = false; document.body.classList.remove('rch-read'); R.focusMode(false); }
  closePanel(); hideBar(); C.closeMenu(); C.hidePops(); C.banner();
  const o = $('#rch-settings'); if (o) o.remove(); uClose(); R.unibarClose();
  const nb = $('#rch-nextbar'); if (nb) nb.hidden = true;
  S.dv = null; S.scope = ''; S.mode = 'library'; S.exp = new Set(); S.fi = -1;
  C.pref('scope', ''); C.pref('mode', 'library'); C.pref('expanded', []);
  C.clearSearch(); C.rebuild(); $('#rch-list').scrollTop = 0; C.renderList(); flash('Home');
}

/* ================= Unibar search panel (global, hierarchy filter) ================= */
const U = { q: '', levels: null, rows: [], i: -1, terms: [], counts: null, seq: 0, open: false, opened: false, error: '' };
let uWatchTimer=null;
const CHIPS = [['all', 'All'], [1, 'H1'], [2, 'H2'], [3, 'H3'], [4, 'H4'], [5, 'H5'], [6, 'H6'], [0, 'Body']];
function uPlace() {
  const p = $('#rch-up'), h = R.unibarHost(), r = h ? h.getBoundingClientRect() : { left: 80, bottom: 56, width: 520 };
  const w = Math.min(Math.max(r.width, 540), innerWidth - 24);
  p.style.width = w + 'px'; p.style.left = Math.max(12, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 12)) + 'px';
  p.style.top = r.bottom + 10 + 'px'; p.style.maxHeight = Math.max(240, innerHeight - r.bottom - 40) + 'px';
}
function uRender() {
  let p = $('#rch-up');
  if (!p) {
    p = document.createElement('div'); p.id = 'rch-up'; p.className = 'rch rch-up'; document.body.appendChild(p);
    p.addEventListener('mousedown', e => e.preventDefault());          // keep focus in the Unibar
    p.addEventListener('click', e => {
      const ch = e.target.closest('.chip'), cd = e.target.closest('.up-card');
      if (ch && !ch.classList.contains('off')) { U.levels = ch.dataset.l === 'all' ? null : [+ch.dataset.l]; uQuery(U.q, true); }
      else if (cd) { U.opened=false; uSelect(+cd.dataset.i, false); }
      else if (e.target.closest('#up-prev')) { U.opened=false; uSelect(U.i - 1, false); } else if (e.target.closest('#up-next')) { U.opened=false; uSelect(U.i + 1, false); }
    });
  }
  const total = U.counts ? Object.values(U.counts).reduce((a, b) => a + b, 0) : null, cur = U.levels ? U.levels[0] : 'all';
  const chips = CHIPS.map(([k, l]) => { const n = k === 'all' ? total : U.counts ? (U.counts[k] || 0) : null;
    return `<button class="chip${cur === k ? ' on' : ''}${n === 0 ? ' off' : ''}" data-l="${k}">${l}${n != null ? `<i>${n}</i>` : ''}</button>`; }).join('');
  const rx = U.terms.length ? C.unionRx(U.terms) : null;
  const cards = U.rows.map((r, i) => `<div class="up-card${i === U.i ? ' on' : ''}" data-i="${i}"><div class="up-h"><span class="up-p">${esc([stem(base(r.rel)), ...r.path].join(' › '))}</span><span class="up-b l${r.level}">${/\.pdf$/i.test(r.rel) ? (r.page ? 'PDF · p. ' + r.page : 'PDF') : r.level ? 'H' + r.level : 'Body'}</span></div><q>${C.markHtml(r.snippet, rx)}</q></div>`).join('');
  p.innerHTML = `<div class="up-chips">${chips}</div><div class="up-list">${cards || `<div class="rch-note">${U.error ? esc(U.error) : U.loading ? 'Searching…' : `No matches in ${cur === 'all' ? 'any text class' : cur === 0 ? 'body text' : 'H' + cur}`}</div>`}</div>
    <div class="up-foot"><button class="ib" id="up-prev" title="Previous match (↑)">${IC.up}</button><button class="ib" id="up-next" title="Next match (↓)">${IC.dn}</button><b>${U.rows.length ? `${U.i + 1} / ${U.rows.length}` : '0'}</b><span>↑ ↓ jump · Enter open · Esc close</span></div>`;
  uPlace(); U.open = true; const toggle=$('#unibarResultsToggle'); if(toggle)toggle.setAttribute('aria-expanded','true');
}
async function uQuery(v, keepSel) {
  v = v.trim(); U.q = v; U.opened=false; U.error=''; const n = ++U.seq;
  const input=R.unibarInput();
  const host=R.unibarHost();
  // Rython toggles this overlay inline. Check the computed state as well so a
  // stylesheet/host change cannot silently suppress every live query.
  if(!input||input.value.trim()!==v)return;
  if (!v || v.startsWith('//')) {
    uCollapse(); U.rows=[]; U.i=-1; U.terms=[]; U.q=''; U.opened=false; U.loading=false; U.error=''; U.seq++;
    S.terms=[]; S.rx=null; S.noJump=false;
    if(S.cur&&!S.editing)C.applyHL('keep');
    return;
  }
  if(!S.root){U.rows=[];U.loading=false;U.error='Choose a library folder to search';uRender();return;}
  if(!S.ready){U.loading=true;U.rows=[];uRender();return;}
  U.loading = true; U.rows=[]; U.i=-1; uRender();
  const lv = U.levels ? '&levels=' + U.levels.join(',') : '';
  // Let PDF.js handle its own embedded-text Find, but never make Markdown
  // result rendering wait on the PDF iframe's initialization or search cycle.
  if (/\.pdf$/i.test(S.cur?.rel||'')) findForegroundPdf(v);
  let d, all;
  try {
    [d, all] = await Promise.all([J('/rch/usearch?q=' + encodeURIComponent(v) + lv), U.levels ? J('/rch/usearch?q=' + encodeURIComponent(v)) : null]);
  } catch (error) {
    if (n !== U.seq) return;
    U.loading=false; U.rows=[]; U.error=String(error?.message||error||'Search failed'); uRender(); return;
  }
  if (n !== U.seq) return;
  if(!d.ok){U.loading=false;U.rows=[];U.error=d.error||'Search failed';uRender();return;}
  U.loading = false; U.rows = d.results; U.terms = d.terms; U.counts = (all || d).counts; U.i = U.rows.length ? 0 : -1;
  uRender(); if (U.i >= 0) uSelect(0, false, true);
}
async function findForegroundPdf(query) {
  const frame=$('#rch-doc iframe'); if(!frame)return;
  try {
    const app=frame.contentWindow?.PDFViewerApplication; if(!app)return;
    await app.initializedPromise;
    app.eventBus.dispatch('find',{source:app,type:'',query,caseSensitive:false,entireWord:false,highlightAll:true,findPrevious:false,matchDiacritics:false,phraseSearch:true});
  } catch(e) { console.warn('PDF Find failed',e); }
}
function cycleForegroundPdf(back=false) {
  const frame=$('#rch-doc iframe');
  try {
    const app=frame?.contentWindow?.PDFViewerApplication, fc=app?.findController;
    if(!app||!fc?.state?.query)return false;
    app.eventBus.dispatch('find',{source:app,type:'again',query:fc.state.query,caseSensitive:!!fc.state.caseSensitive,entireWord:!!fc.state.entireWord,highlightAll:true,findPrevious:back,matchDiacritics:!!fc.state.matchDiacritics,phraseSearch:true});
    return true;
  } catch { return false; }
}
function uSelect(i, open, quiet) {
  if (!U.rows.length) return; U.i = Math.max(0, Math.min(U.rows.length - 1, i));
  document.querySelectorAll('.up-card').forEach(c => c.classList.toggle('on', +c.dataset.i === U.i));
  const c = document.querySelector('.up-card.on'); if (c) c.scrollIntoView({ block: 'nearest' });
  const b = $('#rch-up .up-foot b'); if (b) b.textContent = `${U.i + 1} / ${U.rows.length}`;
  if (open) uOpenSoon(U.rows[U.i]);
}
const uOpenSoon = debounce(r => uOpen(r), 80);
async function uOpen(r) {
  U.opened = true;
  uCollapse();
  S.terms = U.terms; S.rx = C.unionRx(U.terms); S.noJump = true;
  const art=$('#rch-doc'); art?.classList.add('rch-u-switch');
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  try { await C.openDoc(r.rel, { drill: false }); } finally { S.noJump = false; requestAnimationFrame(()=>art?.classList.remove('rch-u-switch')); }
  if (/\.pdf$/i.test(r.rel)) { await jumpPdfResult(r); return; }
  const marks = S.marks, h = r.hn >= 0 ? C.findHeading({ hn: r.hn, level: r.hl, text: r.ht }) : null;
  let t = null;
  if (h) { const after = marks.filter(m => h.contains(m) || (h.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING)); t = after[Math.min(r.occ, after.length - 1)]; }
  t = t || marks[0];
  if (t) C.gotoMark(marks.indexOf(t), 'smooth'); else if (h) C.goHeading({ hn: r.hn, level: r.hl, text: r.ht });
  uCollapse();
}
async function jumpPdfResult(r) {
  const frame = $('#rch-doc iframe');
  if (!frame) return;
  let app = null;
  for (let n = 0; n < 80 && !app; n++) {
    try { app = frame.contentWindow?.PDFViewerApplication || null; } catch {}
    if (!app) await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!app) { uCollapse(); return; }
  try {
    await app.initializedPromise;
    const fc=app.pdfViewer?.findController, bus=app.eventBus, query=r.match_term||U.terms[0];
    if(!fc||!bus||!query)throw new Error('PDF text search is unavailable');
    if(r.page)app.pdfLinkService.goToPage(r.page);
    const find=(type)=>bus.dispatch('find',{source:app,type,query,caseSensitive:false,entireWord:false,highlightAll:true,findPrevious:false,matchDiacritics:false,phraseSearch:true});
    find('');
    const targetPage=r.page? r.page-1 : null, targetMatch=Math.max(0,r.page_match||0);
    let prior=`${fc.selected.pageIdx}:${fc.selected.matchIdx}`, firstKey=null;
    for(let n=0;n<500;n++){
      const until=Date.now()+ (n===0?5000:900);
      while(Date.now()<until){
        if(S.cur?.rel!==r.rel)return;
        const selected=fc.selected, key=`${selected.pageIdx}:${selected.matchIdx}`;
        if(selected.pageIdx>=0&&key!==prior){
          if(targetPage==null||selected.pageIdx===targetPage&&selected.matchIdx===targetMatch){n=500;break;}
          if(firstKey===null)firstKey=key;else if(key===firstKey){n=500;break;}
          prior=key;break;
        }
        await new Promise(resolve=>setTimeout(resolve,16));
      }
      if(n>=499)break;
      if(Date.now()>=until&&fc.selected.pageIdx<0)break;
      if(n===0&&fc.selected.pageIdx<0)break;
      find('again');
    }
  } catch (error) { console.warn('PDF search navigation failed', error); }
  uCollapse();
}
function uCollapse() { const p = $('#rch-up'); if (p) p.remove(); U.open = false; const toggle=$('#unibarResultsToggle'); if(toggle)toggle.setAttribute('aria-expanded','false'); }
function uClose() {
  uCollapse(); U.rows = []; U.i = -1; U.terms = []; U.q = ''; U.opened = false; U.seq++;
  uScheduledValue=null;
  const input=R.unibarInput(); if(input)input.value='';
  S.terms = []; S.rx = null; S.noJump = false;
  if (S.cur && !S.editing) C.applyHL('keep');
}
window.rchUnibarClosed = uClose;
window.rchUnibarQueryChanged = () => { const input=R.unibarInput(); if(input) scheduleUnibarSearch(input); };
window.rchUnibarOpened = () => {
  if(uWatchTimer)clearInterval(uWatchTimer);
  const input=R.unibarInput(); if(!input)return;
  uScheduledValue=input.value.trim();
  uWatchTimer=setInterval(()=>{
    const host=R.unibarHost();
    if(!host||getComputedStyle(host).display==='none') { clearInterval(uWatchTimer); uWatchTimer=null; uScheduledValue=null; return; }
    // Poll only as a fallback for WebViews that miss input notifications.
    // Rescheduling the 140 ms debounce on every 80 ms tick made the search
    // permanently inert because its timer could never expire.
    if(input.value!==uScheduledValue) scheduleUnibarSearch(input);
  },80);
  if(input.value.trim())scheduleUnibarSearch(input);
};
C.hooks.indexReady = () => { if(U.q&&!U.q.startsWith('//'))uQuery(U.q,true); };
C.hooks.libraryChanged = () => { if(U.q&&!U.q.startsWith('//'))uQuery(U.q,true); };

/* ================= export ================= */
async function exportDoc(fmt) {
  if (!S.cur) return toast('Open a document first');
  const api = winApi(); if (!api || !api.save_as) return toast('Save dialog is not wired (WindowApi.save_as)');
  const ext = fmt === 'html' ? 'html' : fmt === 'txt' ? 'txt' : 'md', nm = stem(base(S.cur.rel)) + (fmt === 'notes' ? ' - notes' : '');
  const p = await api.save_as(nm + '.' + ext, [ext.toUpperCase() + ' (*.' + ext + ')']); if (!p) return;
  const d = await J('/rch/export', { rel: S.cur.rel, fmt, path: p });
  if (d.ok) { toast('Exported'); J('/rch/shell', { act: 'reveal_abs', path: p }); } else R.alert(d.error);
}
async function printDoc() {
  if (!S.cur || S.editing) return toast('Save or close the editor before printing');
  if (/\.pdf$/i.test(S.cur.rel) && !S.pdfText) {
    const app=$('#rch-doc iframe')?.contentWindow?.PDFViewerApplication;
    if (app) return app.triggerPrinting();
  }
  const name = stem(base(S.cur.rel)), body = document.body;
  $('#rch-print-snapshot')?.remove();
  const sheet=document.createElement('section'); sheet.id='rch-print-snapshot'; sheet.className='rch-print-snapshot';
  const title=document.createElement('header'); title.id='rch-print-title'; title.textContent=name;
  const article=$('#rch-doc').cloneNode(true); article.removeAttribute('id');
  article.querySelectorAll('.rch-img-adjust,[data-print-hide]').forEach(el=>el.remove());
  sheet.append(title,article); body.appendChild(sheet); body.classList.add('rch-printing');
  let closed=false; const cleanup=()=>{if(closed)return;closed=true;body.classList.remove('rch-printing');sheet.remove();};
  window.addEventListener('afterprint',cleanup,{once:true});
  try {
    await document.fonts?.ready;
    await Promise.all([...article.querySelectorAll('img')].map(img => img.decode?.().catch(() => {}) || Promise.resolve()));
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    window.print();
  } catch (error) { cleanup(); R.alert('Could not prepare the rendered document for PDF or printing: '+error.message); }
  setTimeout(cleanup,120000);
}

/* PDF originals stay in Mozilla's viewer. OCR is an explicit, page-by-page action;
   its Markdown projection is cached outside the library and indexed against the PDF. */
let tesseractLoad;
async function ensureTesseract() {
  if (window.Tesseract) return window.Tesseract;
  if (!tesseractLoad) tesseractLoad = new Promise((resolve, reject) => {
    const s=document.createElement('script'); s.src='/rch/ocr/tesseract.min.js';
    s.onload=()=>resolve(window.Tesseract); s.onerror=()=>{tesseractLoad=null;reject(new Error('OCR engine could not be loaded'));};
    document.head.appendChild(s);
  });
  return tesseractLoad;
}
const mdLine = s => s.replace(/([\\`*_{}\[\]<>])/g,'\\$1').replace(/^([#>+\-])/,'\\$1');
async function runPdfOcr() {
  const rel=S.cur?.rel;
  if(!rel || !/\.pdf$/i.test(rel) || S.editing || activeOcr) return;
  const button=$('#rch-pdf-ocr'), label=button.textContent;
  const cancel=$('#rch-pdf-ocr-cancel'), session=activeOcr={rel,cancelled:false};
  button.disabled=true; button.textContent='Preparing OCR…';
  cancel.hidden=false;
  let worker=null, pdf=null, currentPage=0, saved=false;
  try {
    const [pdfjs,Tesseract]=await Promise.all([import('/rch/pdfjs/build/pdf.mjs'),ensureTesseract()]);
    pdfjs.GlobalWorkerOptions.workerSrc='/rch/pdfjs/build/pdf.worker.mjs';
    const file='/rch/pdf-original?rel='+encodeURIComponent(rel);
    pdf=await pdfjs.getDocument({url:file,cMapUrl:'/rch/pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'/rch/pdfjs/standard_fonts/',wasmUrl:'/rch/pdfjs/wasm/'}).promise;
    const stored=await J('/rch/pdf-ocr-progress?rel='+encodeURIComponent(rel)), pageText=new Map(Object.entries(stored.ok?stored.pages||{}:{}).map(([n,t])=>[+n,t]));
    saved=pageText.size>0;
    const pending=[]; let pendingCount=0;
    const checkpoint=async()=>{if(!pending.length)return;const d=await J('/rch/pdf-ocr-progress',{rel,total:pdf.numPages,pages:pending.splice(0)});if(!d.ok)throw new Error(d.error||'Could not save resumable OCR progress');pendingCount=0;saved=true;};
    worker=await Tesseract.createWorker('eng+ben',1,{workerPath:'/rch/ocr/worker.min.js',corePath:'/rch/ocr/tesseract-core.wasm.js',langPath:'/rch/ocr/lang',logger:m=>{if(m.status==='recognizing text')button.textContent=`OCR ${currentPage}/${pdf.numPages} · ${Math.round((m.progress||0)*100)}%`;}});
    for(let n=1;n<=pdf.numPages;n++) {
      if(pageText.has(n))continue;
      if(session.cancelled)break;
      currentPage=n;
      button.textContent=`OCR ${n}/${pdf.numPages}`;
      let page=null,canvas=null;
      try {
        page=await pdf.getPage(n); const base=page.getViewport({scale:1}), scale=Math.min(2.2,1800/Math.max(base.width,base.height)), view=page.getViewport({scale});
        canvas=document.createElement('canvas'); const ctx=canvas.getContext('2d',{willReadFrequently:true});
        canvas.width=Math.ceil(view.width); canvas.height=Math.ceil(view.height);
        await page.render({canvasContext:ctx,viewport:view}).promise;
        const {data}=await worker.recognize(canvas,{}, {blocks:true}),
          lines=(data.lines||data.blocks?.flatMap(b=>(b.paragraphs||[]).flatMap(p=>p.lines||[]))||[]).filter(x=>x.text?.trim());
        if(!lines.length&&data.text?.trim()) lines.push(...data.text.split(/\r?\n/).filter(x=>x.trim()).map((text,i)=>({text,bbox:{x0:0,y0:i*18,y1:(i+1)*18,x1:0}})));
        lines.sort((a,b)=>(a.bbox?.y0||0)-(b.bbox?.y0||0)||(a.bbox?.x0||0)-(b.bbox?.x0||0));
        const heights=lines.map(x=>Math.max(1,(x.bbox?.y1||0)-(x.bbox?.y0||0))).sort((a,b)=>a-b), median=heights[Math.floor(heights.length/2)]||1;
        const out=lines.map(x=>{
          const text=x.text.trim(), h=Math.max(1,(x.bbox?.y1||0)-(x.bbox?.y0||0)), letters=[...text].filter(c=>/\p{L}/u.test(c));
          const upper=letters.length>3&&letters.filter(c=>c===c.toUpperCase()).length/letters.length>.9;
          const escText=mdLine(text);
          if(h>median*2.45&&text.length<100)return '### '+escText;
          if(h>median*1.65&&text.length<110)return '#### '+escText;
          if(h>median*1.28&&text.length<120)return '##### '+escText;
          return upper&&text.length<90?'**'+escText+'**':escText;
        });
        pageText.set(n,`## Page ${n}\n\n${out.join('  \n')||'*No text recognized on this page.*'}`);
        pending.push({page:n,text:pageText.get(n)}); pendingCount++;
      } catch(error) {
        console.warn(`OCR could not read PDF page ${n}; it will remain resumable`,error);
      } finally {
        if(canvas){canvas.width=canvas.height=1;}
        try{page?.cleanup();}catch{}
      }
      if(pendingCount>=5||session.cancelled)await checkpoint();
      if(session.cancelled)break;
    }
    await checkpoint();
    const pages=Array.from({length:pdf.numPages},(_,i)=>pageText.get(i+1)||`## Page ${i+1}\n\n*OCR could not read this page in this pass. Run OCR again to retry it.*`);
    const recognizedContent=pages.join('\n').replace(/^## Page \d+\s*$/gm,'').replace(/^\*No text recognized on this page\.\*$/gm,'').replace(/^\*OCR could not read this page.*\*$/gm,'');
    const recognizedChars=(recognizedContent.match(/[\p{L}\p{N}]/gu)||[]).length;
    const markdown=`# ${mdLine(stem(base(rel)))}\n\n> OCR text is a best-effort reading of the original pages. Check uncertain words against the PDF.\n\n${pages.join('\n\n')}\n`;
    button.textContent='Saving OCR…';
    const result=await J('/rch/pdf-ocr',{rel,markdown});
    if(!result.ok) throw new Error(result.error||'OCR text could not be saved');
    if(S.cur?.rel!==rel)return;
    S.html=result.html; S.pdfText=true; S.pdfOcr=true; C.setMode(); C.applyHL('top');
    if(session.cancelled)toast(`OCR paused · ${pageText.size}/${pdf.numPages} pages saved; partial text is ready`);
    else if(pageText.size<pdf.numPages)toast(`Partial OCR ready · ${pageText.size}/${pdf.numPages} pages; run OCR again to retry missed pages`);
    else if(!recognizedChars)toast('OCR finished · no readable text found; the page notes remain available to edit');
    else toast(`OCR ready · ${pdf.numPages} pages indexed`);
  } catch(error) { R.alert('Could not OCR this PDF: '+error.message); }
  finally { try{await worker?.terminate();}catch{} try{await pdf?.destroy();}catch{} if(activeOcr===session)activeOcr=null;cancel.hidden=true;cancel.disabled=false;button.disabled=false;if(S.cur?.rel===rel)button.textContent=S.pdfOcr?'OCR ready':saved?'Resume OCR':'Run OCR'; }
}
async function togglePdfText() {
  const rel=S.cur?.rel;
  if(!rel || !/\.pdf$/i.test(rel)) return;
  if(S.pdfText) { S.pdfText=false; S.html=S.pdfOriginalHtml; C.setMode(); C.applyHL('top'); return; }
  const d=await J('/rch/doc?rel='+encodeURIComponent(rel)+'&view=text');
  if(!d.ok) return R.alert(d.error||'Could not extract PDF text');
  S.html=d.html; S.pdfText=true; C.setMode(); C.applyHL('top');
}
async function editOcrAsMarkdown() {
  const source=S.cur?.rel; if(!source||!S.pdfOcr)return;
  const d=await J('/rch/pdf-ocr-markdown',{rel:source}); if(!d.ok)return R.alert(d.error||'Could not create an editable Markdown copy');
  await C.refreshTree(); await C.openDoc(d.rel,{drill:false}); await C.startEdit();
  toast('Editing a separate OCR Markdown copy');
}
async function deletePdfRecord() {
  const rel=S.cur?.rel; if(!rel||!/\.pdf$/i.test(rel))return;
  const nm=C.stem(C.base(rel));
  if(!(await C.askConfirm(`Move “${nm}” and its private OCR cache to the Recycle Bin?\n\nAny separate OCR Markdown files are kept in the library.`, 'Move to Recycle Bin')))return;
  const d=await J('/rch/op',{op:'delete',rel}); if(!d.ok)return R.alert(d.error||'Could not remove the PDF');
  S.pdfOcr=false; C.clearDoc(); await C.refreshTree(); toast('PDF + OCR record moved to Recycle Bin');
}
const moreMenu = e => { const r = e.currentTarget.getBoundingClientRect(); C.menu(r.left - 140, r.bottom + 6, [
  ['Save as PDF / Print…', printDoc], ['Export as HTML…', () => exportDoc('html')], ['Export as Plain Text…', () => exportDoc('txt')], ['Export Markdown + Notes…', () => exportDoc('md')], ['Export Notes Only…', () => exportDoc('notes')],
  ...(/\.pdf$/i.test(S.cur?.rel||'') ? [['Move PDF + OCR record to Recycle Bin…', deletePdfRecord]] : []), '-',
  ['Read mode', () => readMode(), '//read'], [S.set.hlOn === false ? 'Show highlights' : 'Hide highlights', () => toggleHl(), 'Ctrl+⇧+H'], ['Comments panel', () => (CP.open ? closePanel() : openPanel()), 'Ctrl+⇧+M'], '-', ['Open in Default App', () => C.shell('open', S.cur.rel)]]); };

/* ================= wiring ================= */
C.onMount(() => {
  $('#rch-pdf-text').onclick=togglePdfText; $('#rch-pdf-ocr').onclick=runPdfOcr; $('#rch-pdf-edit').onclick=editOcrAsMarkdown;
  $('#rch-pdf-ocr-cancel').onclick=()=>{if(!activeOcr)return;activeOcr.cancelled=true;$('#rch-pdf-ocr-cancel').disabled=true;$('#rch-pdf-ocr-cancel').title='Stopping after the current page';};
  const ol = $('#rch-ol');
  ol.insertAdjacentHTML('beforebegin', `<button class="ib${S.set.hlOn === false ? '' : ' on'}" id="rch-hlt" title="Highlights on / off (Ctrl+Shift+H)">${IC.hl}</button><button class="ib" id="rch-cmt" title="Comments panel (Ctrl+Shift+M)">${IC.cm}</button>`);
  $('#rch-aa').insertAdjacentHTML('afterend', `<button class="ib" id="rch-more" title="Export, read mode…">${IC.more}</button>`);
  $('#aa-more').insertAdjacentHTML('beforebegin', `<label>Side margin<input id="aa-pad" type="range" min="12" max="120" step="4"></label><label>Full-width text<input id="aa-full" type="checkbox"></label>`);
  $('#aa-w').max = 1600;
  $('#rch-aa').addEventListener('click', () => { $('#aa-pad').value = S.set.pagePad; $('#aa-full').checked = !!S.set.fullWidth; });
  $('#aa-pad').oninput = e => { C.pref('pagePad', +e.target.value); C.applyPrefs(); };
  $('#aa-full').onchange = e => { C.pref('fullWidth', e.target.checked); C.applyPrefs(); };
  $('#rch-hlt').onclick = () => toggleHl(); $('#rch-cmt').onclick = () => (CP.open ? closePanel() : openPanel()); $('#rch-more').onclick = moreMenu;
  const art = $('#rch-doc'), sc = $('#rch-scroll');
  art.addEventListener('contextmenu', docMenu);
  sc.addEventListener('mouseup', e => { setTimeout(() => {
    if (e.target.closest('#rch-sel')) return;
    const i = selInfo(); if (i) return showBar(i.rect);
    const m = e.target.closest('mark.rch-hl, mark.rch-cm');
    if (m && find(m.dataset.id)) { A.focusId = m.dataset.id; if (CP.open && m.classList.contains('rch-cm')) activate(m.dataset.id, 'doc'); else showBar(m.getBoundingClientRect(), m.dataset.id); } else hideBar();
  }, 10); });
  sc.addEventListener('scroll', hideBar, { passive: true });
  document.addEventListener('mousedown', e => { if (!e.target.closest('#rch-sel,#rch-doc')) hideBar(); });
  main().addEventListener('click', e => { if (e.target.closest('#rch-sel')) barClick(e); });
  document.addEventListener('copy', () => {                              // Ctrl+C / Cmd+C in read-only mode -> status line
    const el = document.activeElement, t = el && el.tagName === 'TEXTAREA' ? el.value.slice(el.selectionStart, el.selectionEnd) : String(getSelection());
    if (t) flash(`Copied ${Array.from(t).length} characters`);
  });
  initSpring();
  initReaderToolbar();
  if (window.ResizeObserver && R.right()) new ResizeObserver(() => { if (CP.open && !R.isRightOpen()) closePanel(true); }).observe(R.right());
  /* Unibar commands */
  R.command('edit', () => (S.cur ? C.startEdit() : toast('Open a document first')));
  R.command('highlight', a => toggleHl(/^on$/i.test(a || '') ? true : /^off$/i.test(a || '') ? false : undefined));
  R.command('read', () => readMode()); R.command('home', home); R.command('comments', () => (CP.open ? closePanel() : openPanel()));
  R.command('export', a => exportDoc(['html', 'txt', 'md', 'notes'].includes((a || '').trim()) ? a.trim() : 'html'));
  R.command('margin', a => { const v = parseInt(a, 10); if (v >= 12 && v <= 120) { C.pref('pagePad', v); C.applyPrefs(); } else toast('Usage: //margin 12-120'); });
});
C.hooks.mode = () => { const e = S.editing; ['#rch-hlt', '#rch-cmt', '#rch-ol', '#rch-more'].forEach(s => { const b = $(s); if (b) b.hidden = e; }); };
/* Unibar typing (delegated: works even if Rython creates the input lazily) */
const uDebounced = debounce(v => uQuery(v), 140);
let uScheduledValue = null;
function scheduleUnibarSearch(input) {
  if (!input || input !== R.unibarInput()) return;
  if(input.value===uScheduledValue)return;
  uScheduledValue=input.value; uDebounced(input.value);
}
// Keep both paths: the delegated `input` event is the normal path; keyup is a
// compatibility fallback for embedded WebView runtimes that update the field
// but fail to forward input events consistently.
document.addEventListener('input', e => { if (e.target === R.unibarInput()) scheduleUnibarSearch(e.target); }, true);
document.addEventListener('keyup', e => { if (e.target === R.unibarInput()) scheduleUnibarSearch(e.target); }, true);
document.addEventListener('keydown', e => {
  if (document.querySelector('.rch-dlg')) return;
  const i = R.unibarInput(), inU = i && e.target === i;
  // Some embedded Windows WebView versions occasionally miss the delegated
  // input/keyup notification. Schedule after the key's default edit so search
  // remains live for typing, Backspace, and Delete in the Unibar.
  if (inU && !e.ctrlKey && !e.metaKey && !e.altKey &&
      (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete')) {
    requestAnimationFrame(() => { if (i === R.unibarInput()) scheduleUnibarSearch(i); });
  }
  // The overview button's keyboard-generated click toggles the panel. Arrow
  // keys only move the result selection; treating every key as a toggle made
  // ArrowUp/ArrowDown instantly dismiss the overview when the button had focus.
  if (e.target.closest?.('#unibarResultsToggle') && U.rows.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault(); e.stopPropagation(); uSelect(U.i + (e.key === 'ArrowDown' ? 1 : -1), false); return;
  }
  if (inU && U.open) {
    if (/\.pdf$/i.test(S.cur?.rel||'') && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && cycleForegroundPdf(e.key==='ArrowUp')) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); U.opened=false; uSelect(U.i + (e.key === 'ArrowDown' ? 1 : -1), false); return; }
    if (e.key === 'Enter' && U.rows.length) { e.preventDefault(); e.stopPropagation(); uOpen(U.rows[U.i]); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); uClose(); R.unibarClose(); return; }
  }
  if (inU && !U.open && U.rows.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); e.stopPropagation(); uSelect(U.i + (e.key === 'ArrowDown' ? 1 : -1), false); return; }
  if (inU && !U.open && U.rows.length && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); uOpen(U.rows[U.i]); return; }
  const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (S.read && !/INPUT|TEXTAREA/.test((e.target.tagName || ''))) {                     // read mode: smooth keyboard scrolling
    const sc = $('#rch-scroll'), by = y => { e.preventDefault(); sc.scrollBy({ top: y, behavior: 'smooth' }); };
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return readMode(false); }
    if (e.key === ' ' || e.key === 'PageDown') return by(sc.clientHeight * (e.shiftKey ? -.9 : .9));
    if (e.key === 'PageUp') return by(-sc.clientHeight * .9);
    if (e.key === 'ArrowDown') return by(90); if (e.key === 'ArrowUp') return by(-90);
    if (e.key === 'Home') { e.preventDefault(); return sc.scrollTo({ top: 0, behavior: 'smooth' }); }
    if (e.key === 'End') { e.preventDefault(); return sc.scrollTo({ top: sc.scrollHeight, behavior: 'smooth' }); }
  }
  if (c && e.shiftKey && k === 'h') { e.preventDefault(); toggleHl(); }
  else if (c && e.shiftKey && k === 'm') { e.preventDefault(); CP.open ? closePanel() : openPanel(); }
  else if (c && !e.shiftKey && k === 'p') { e.preventDefault(); printDoc(); }
  else if (e.key === 'F11') { e.preventDefault(); const a = winApi(); if (a && a.toggle_maximize) a.toggle_maximize(); }
  else if (e.key === 'Escape') hideBar();
}, true);
document.addEventListener('click', e => {
  if (!e.target.closest?.('#unibarResultsToggle')) return;
  e.preventDefault(); e.stopPropagation();
  if (!U.rows.length) return;
  if (U.open) uCollapse(); else uRender();
}, true);
document.addEventListener('mousedown', e => {
  if (U.open && !e.target.closest('#rch-up') && !(R.unibarHost() && R.unibarHost().contains(e.target))) {
    uClose(); R.unibarClose();
  }
});
addEventListener('resize', () => { if (U.open) uPlace(); });

/* ================= tutorial entries (Settings ▸ Guide) ================= */
C.GUIDE.splice(1, 0,
  ['Hierarchy tiles', [
    ['Open a document', 'Click it in the library: the list switches to its headings as tiles (H1 → H6, body is the lowest level). Names come straight from your text.'],
    ['Drill in and out', 'Click a tile to jump there in the reader; tiles with sub-sections open their children. The ‹ button (or Backspace / ←) goes back one level, and back from the top returns to the library.'],
    ['Follow along', 'The tile of the section you are reading is highlighted as you scroll. Documents without headings are shown as they are.']]],
  ['Unibar search (Alt+S)', [
    ['Type to search', 'Anything not starting with // searches the whole library. Results appear in a panel under the Unibar.'],
    ['Filter by text class', 'Chips: All · H1 … H6 · Body. Counts show where your words live; a chip searches only that class.'],
    ['Jump through matches', '↑ / ↓ (or the arrow buttons) step through every match in the library, headings first (H1 → H6, then body); the document opens at that spot. Enter reopens, Esc closes.']]],
  ['Highlights & comments', [
    ['Highlight', 'Select text → pick a colour in the little bar (or right-click ▸ colour row). The 🖍 button or Ctrl+Shift+H hides every highlight for clean reading and brings them back.'],
    ['Comment', 'Select text → right-click ▸ Comment. The right panel opens with the quote and a box to write in. Scroll the panel to glide through the commented passages (shown inverted).'],
    ['Where they live', 'Highlights and comments are stored beside the app data, not inside your .md files, and follow files when you rename or move them.'],
    ['Copy & Quick Look', 'Ctrl+C works in read-only mode and shows “Copied n characters” in the status line. Right-click ▸ Quick Look searches the selection on Google.']]],
  ['Reading comfort', [
    ['Spring to next file', 'At the end of a document, keep scrolling or hold ↓ to stretch the page like a spring; release to move to the next document in this folder. Turn off confirmation in Settings → General for immediate opening.'],
    ['Margins & width', 'Aa ▸ Side margin and Width (or Full-width text) fit more words per line. Text can never slide under a panel: panels resize the reader.'],
    ['Read mode', '//read hides every panel for a distraction-free viewer with smooth keyboard scrolling (Space, PageUp/Down, arrows, Home/End). Esc exits.'],
    ['Home', '//home safely discards unsaved edits (it asks first), closes panels and menus, leaves read mode and returns the library to its top level.']]],
  ['Import & export', [
    ['Import', 'PDFs already inside the library folder are discovered automatically and sorted after other documents; Ctrl+O or drag & drop copies new files into the library. PDF.js opens PDF originals in the reader. Use Text view for a readable embedded text layer, or Run OCR for scanned pages and broken font maps. OCR uses bundled English and Bengali models, leaves the PDF untouched, and saves its searchable Markdown projection in Rechopedia’s private app cache rather than as another library file.'],
    ['Export', '⋯ menu: Save as PDF / Print opens the system print dialog on the rendered reading view (choose Save to PDF); HTML, plain text, Markdown + notes, and notes only are also available.']]],
  ['Images in the editor', [
    ['Insert and place', 'While editing (Ctrl+E), press Image to choose, crop and size a picture. In the reader, drag a placed image onto a paragraph to set its left or right wrap and position it before that paragraph. Hover the image and choose Adjust to change its crop, size, alignment or caption later.']]]);
C.KEYS.push(['Ctrl+Shift+H', 'Highlights on / off'], ['Ctrl+Shift+M', 'Comments panel'], ['Backspace / ← (tiles)', 'Back one level'], ['F11', 'Maximise / restore (no frame flash)'], ['Win+↑', 'Maximise (handled safely)'],
  ['//edit //read //home //highlight //export //margin //comments', 'Unibar quick actions']);
})();
