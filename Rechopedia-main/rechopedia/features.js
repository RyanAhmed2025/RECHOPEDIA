/* Rechopedia features v2: annotations (highlight + comments), comments panel, Unibar search panel, spring "next file",
   read mode, home, export, quick look, copy status, margins. Plugs into app.js through window.RCH. */
(() => {
'use strict';
const C = window.RCH; if (!C) return;
const { S, R, $, esc, I, J, toast, debounce, base, dir, stem, COLORS } = C;
const A = { items: [], rel: '', active: '', pending: null };          // annotations of the open document
const CP = { open: false, lock: 0, wasOpen: false, all: [], pendingJump: '' };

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
window.rchThemeChanged = theme => { const f=$('#rch-app-icon'); if(f) f.href='/rch/logo.svg?theme='+(theme==='light'?'light':'dark')+'&v=2'; };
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
C.hooks.docOpened = async () => { hideBar(); if (CP.open) { const d=await J('/rch/annot/all'); CP.all=d.ok?d.items:[]; cpRender(); if(CP.pendingJump){const id=CP.pendingJump;CP.pendingJump='';let tries=0;const jump=()=>{const mark=[...document.querySelectorAll('#rch-doc mark.rch-cm')].find(m=>m.dataset.id===id);if(mark){activate(id,'card');return;}if(++tries<30)requestAnimationFrame(jump);};requestAnimationFrame(jump);} } };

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
  const scheduleHide = () => {
    clearTimeout(hideTimer); hideTimer = setTimeout(() => {
      if (direction > 0 && !pointerHot && !overBar && sc.scrollTop > 4) host.classList.add('rch-bar-hidden');
    }, 950);
  };
  sc.addEventListener('scroll', () => {
    const y = sc.scrollTop, d = y - last; last = y;
    if (y <= 2 || d < -2) { direction = -1; show(); }
    else if (d > 2) { direction = 1; scheduleHide(); }
  }, { passive: true });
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
  const pill = $('#rch-spring'); let pull = 0, d = 0, timer = 0;
  const sibling = dd => { if (!S.cur) return null; const f = C.folderFiles(S.cur.rel); return f[f.indexOf(S.cur.rel) + dd] || null; };
  const apply = () => {
    art.style.transition = 'none'; art.style.transform = `translateY(${-d * pull * 0.6}px)`;
    const p = Math.min(1, pull / TH), nx = sibling(d);
    pill.hidden = false; pill.style.setProperty('--p', p); pill.dataset.d = d; pill.classList.toggle('ready', p >= 1 && !!nx);
    pill.querySelector('span').textContent = !nx ? (d > 0 ? 'Last document in this folder' : 'First document in this folder') : p >= 1 ? `Release to open “${stem(base(nx))}”` : `Keep pulling for “${stem(base(nx))}”`;
  };
  const release = () => {
    const hit = pull >= TH, dd = d; pull = 0; d = 0; pill.hidden = true;
    art.style.transition = 'transform .55s cubic-bezier(.34,1.56,.64,1)'; art.style.transform = '';       // the spring
    if (hit) ask(dd);
  };
  sc.addEventListener('wheel', e => {
    if (S.editing || !S.cur) return;
    const atB = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2, atT = sc.scrollTop <= 0, dy = e.deltaY;
    if (!pull && !((dy > 0 && atB) || (dy < 0 && atT))) return;
    if (pull && Math.sign(dy) !== d) pull = Math.max(0, pull - Math.abs(dy) * .6);
    else { d = dy > 0 ? 1 : -1; pull = Math.min(230, pull + Math.abs(dy) * .55 / (1 + pull / 140)); }
    e.preventDefault(); apply(); clearTimeout(timer); timer = setTimeout(release, 140);
  }, { passive: false });
  function ask(dd) {
    const nx = sibling(dd); if (!nx) return;
    const bar = $('#rch-nextbar'); bar.innerHTML = `<span>${dd > 0 ? 'Next' : 'Previous'} document: <b>${esc(stem(base(nx)))}</b></span><button class="pri" data-o>Open ↵</button><button class="sec" data-s>Stay</button>`;
    bar.hidden = false;
    const done = go => { bar.hidden = true; document.removeEventListener('keydown', kd, true); clearTimeout(tm); if (go) C.openDoc(nx, { drill: !S.q.trim() }); };
    const kd = e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); } else if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    bar.onclick = e => { if (e.target.closest('[data-o]')) done(true); else if (e.target.closest('[data-s]')) done(false); };
    document.addEventListener('keydown', kd, true); const tm = setTimeout(() => done(false), 9000);
  }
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
const U = { q: '', levels: null, rows: [], i: -1, terms: [], counts: null, seq: 0, open: false, opened: false };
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
  const cards = U.rows.map((r, i) => `<div class="up-card${i === U.i ? ' on' : ''}" data-i="${i}"><div class="up-h"><span class="up-p">${esc([stem(base(r.rel)), ...r.path].join(' › '))}</span><span class="up-b l${r.level}">${r.level ? 'H' + r.level : 'Body'}</span></div><q>${C.markHtml(r.snippet, rx)}</q></div>`).join('');
  p.innerHTML = `<div class="up-chips">${chips}</div><div class="up-list">${cards || `<div class="rch-note">${U.loading ? 'Searching…' : `No matches in ${cur === 'all' ? 'any text class' : cur === 0 ? 'body text' : 'H' + cur}`}</div>`}</div>
    <div class="up-foot"><button class="ib" id="up-prev" title="Previous match (↑)">${IC.up}</button><button class="ib" id="up-next" title="Next match (↓)">${IC.dn}</button><b>${U.rows.length ? `${U.i + 1} / ${U.rows.length}` : '0'}</b><span>↑ ↓ jump · Enter open · Esc close</span></div>`;
  uPlace(); U.open = true; const toggle=$('#unibarResultsToggle'); if(toggle)toggle.setAttribute('aria-expanded','true');
}
async function uQuery(v, keepSel) {
  v = v.trim(); U.q = v; U.opened=false;
  if (!v || v.startsWith('//')) return uClose();
  const n = ++U.seq; U.loading = true; if (!U.open) uRender();
  const lv = U.levels ? '&levels=' + U.levels.join(',') : '';
  const [d, all] = await Promise.all([J('/rch/usearch?q=' + encodeURIComponent(v) + lv), U.levels ? J('/rch/usearch?q=' + encodeURIComponent(v)) : null]);
  if (n !== U.seq || !d.ok) return;
  U.loading = false; U.rows = d.results; U.terms = d.terms; U.counts = (all || d).counts; U.i = U.rows.length ? 0 : -1;
  uRender(); if (U.i >= 0) uSelect(0, false, true);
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
  const marks = S.marks, h = r.hn >= 0 ? C.findHeading({ hn: r.hn, level: r.hl, text: r.ht }) : null;
  let t = null;
  if (h) { const after = marks.filter(m => h.contains(m) || (h.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING)); t = after[Math.min(r.occ, after.length - 1)]; }
  t = t || marks[0];
  if (t) C.gotoMark(marks.indexOf(t), 'smooth'); else if (h) C.goHeading({ hn: r.hn, level: r.hl, text: r.ht });
  uCollapse();
}
function uCollapse() { const p = $('#rch-up'); if (p) p.remove(); U.open = false; const toggle=$('#unibarResultsToggle'); if(toggle)toggle.setAttribute('aria-expanded','false'); }
function uClose() {
  uCollapse(); U.rows = []; U.i = -1; U.terms = []; U.q = ''; U.opened = false; U.seq++;
  S.terms = []; S.rx = null; S.noJump = false;
  if (S.cur && !S.editing) C.applyHL('keep');
}
window.rchUnibarClosed = uClose;

/* ================= export ================= */
async function exportDoc(fmt) {
  if (!S.cur) return toast('Open a document first');
  const api = winApi(); if (!api || !api.save_as) return toast('Save dialog is not wired (WindowApi.save_as)');
  const ext = fmt === 'html' ? 'html' : fmt === 'txt' ? 'txt' : 'md', nm = stem(base(S.cur.rel)) + (fmt === 'notes' ? ' - notes' : '');
  const p = await api.save_as(nm + '.' + ext, [ext.toUpperCase() + ' (*.' + ext + ')']); if (!p) return;
  const d = await J('/rch/export', { rel: S.cur.rel, fmt, path: p });
  if (d.ok) { toast('Exported'); J('/rch/shell', { act: 'reveal_abs', path: p }); } else R.alert(d.error);
}
const moreMenu = e => { const r = e.currentTarget.getBoundingClientRect(); C.menu(r.left - 140, r.bottom + 6, [
  ['Export as HTML…', () => exportDoc('html')], ['Export as Plain Text…', () => exportDoc('txt')], ['Export Markdown + Notes…', () => exportDoc('md')], ['Export Notes Only…', () => exportDoc('notes')], '-',
  ['Read mode', () => readMode(), '//read'], [S.set.hlOn === false ? 'Show highlights' : 'Hide highlights', () => toggleHl(), 'Ctrl+⇧+H'], ['Comments panel', () => (CP.open ? closePanel() : openPanel()), 'Ctrl+⇧+M'], '-', ['Open in Default App', () => C.shell('open', S.cur.rel)]]); };

/* ================= wiring ================= */
C.onMount(() => {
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
document.addEventListener('input', e => { const i = R.unibarInput(); if (i && e.target === i) uDebounced(i.value); }, true);
document.addEventListener('keydown', e => {
  if (document.querySelector('.rch-dlg')) return;
  const i = R.unibarInput(), inU = i && e.target === i;
  if (e.target.closest?.('#unibarResultsToggle')) { e.preventDefault(); e.stopPropagation(); if (U.rows.length) { if (U.open) uCollapse(); else uRender(); } return; }
  if (inU && U.open) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); U.opened=false; uSelect(U.i + (e.key === 'ArrowDown' ? 1 : -1), false); return; }
    if (e.key === 'Enter' && U.rows.length) { e.preventDefault(); e.stopPropagation(); uOpen(U.rows[U.i]); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); uClose(); R.unibarClose(); return; }
  }
  if (inU && !U.open && U.rows.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); e.stopPropagation(); const next=U.i + (e.key === 'ArrowDown' ? 1 : -1); if(U.opened){uSelect(next,false);uOpenSoon(U.rows[U.i]);}else{uRender();uSelect(next,false);} return; }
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
    ['Spring to next file', 'At the end of a document keep scrolling: the page stretches like a spring; release past the mark and confirm to open the next document in the same folder (same at the top for the previous).'],
    ['Margins & width', 'Aa ▸ Side margin and Width (or Full-width text) fit more words per line. Text can never slide under a panel: panels resize the reader.'],
    ['Read mode', '//read hides every panel for a distraction-free viewer with smooth keyboard scrolling (Space, PageUp/Down, arrows, Home/End). Esc exits.'],
    ['Home', '//home safely discards unsaved edits (it asks first), closes panels and menus, leaves read mode and returns the library to its top level.']]],
  ['Import & export', [
    ['Import', 'Ctrl+O or drag & drop: .md .markdown .txt .odt .fodt .odf(text) .docx .html .org .rst .adoc .tex. Headings, lists, tables, bold/italic and links are converted to Markdown; originals are kept in .originals/.'],
    ['Export', '⋯ menu or //export: HTML (self-contained), plain text, Markdown + your notes, or notes only.']]],
  ['Images in the editor', [
    ['Insert and place', 'While editing (Ctrl+E), press Image to choose, crop and size a picture. In the reader, drag a placed image onto a paragraph to set its left or right wrap and position it before that paragraph. Hover the image and choose Adjust to change its crop, size, alignment or caption later.']]]);
C.KEYS.push(['Ctrl+Shift+H', 'Highlights on / off'], ['Ctrl+Shift+M', 'Comments panel'], ['Backspace / ← (tiles)', 'Back one level'], ['F11', 'Maximise / restore (no frame flash)'], ['Win+↑', 'Maximise (handled safely)'],
  ['//edit //read //home //highlight //export //margin //comments', 'Unibar quick actions']);
})();
