/* Image Studio: insert / crop / resize / align / caption images while editing a .md file.
   Markdown written:  ![alt](assets/name.webp#w=45&a=r "Caption")   (w = % of page width, a = l|r|c|f)  — plain, portable Markdown. */
(() => {
'use strict';
const C = window.RCH; if (!C) return;
const { S, R, $, esc, toast, J, dir } = C;
const MAXSRC = 2000, MAXOUT = 1600, MINW = 15;

/* ---------- pure helpers ---------- */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function fitRatio(W, H, r) { let w = W, h = w / r; if (h > H) { h = H; w = h * r; } return { x: (W - w) / 2, y: (H - h) / 2, w, h }; }
function moveCrop(c, dx, dy, W, H) { return { x: clamp(c.x + dx, 0, W - c.w), y: clamp(c.y + dy, 0, H - c.h), w: c.w, h: c.h }; }
function resizeCrop(c, hd, dx, dy, ratio, W, H) {
  const MIN = 24; let l = c.x, t = c.y, r = c.x + c.w, b = c.y + c.h;
  if (hd.includes('w')) l += dx; if (hd.includes('e')) r += dx; if (hd.includes('n')) t += dy; if (hd.includes('s')) b += dy;
  l = Math.max(0, Math.min(l, r - MIN)); r = Math.min(W, Math.max(r, l + MIN)); t = Math.max(0, Math.min(t, b - MIN)); b = Math.min(H, Math.max(b, t + MIN));
  if (!ratio) return { x: l, y: t, w: r - l, h: b - t };
  let w = r - l, h = b - t; const horiz = /[we]/.test(hd), vert = /[ns]/.test(hd);
  if (vert && !horiz) w = h * ratio; else h = w / ratio;
  if (w > W) { w = W; h = w / ratio; } if (h > H) { h = H; w = h * ratio; }
  const cx = (l + r) / 2, cy = (t + b) / 2;
  let nl = !horiz ? cx - w / 2 : hd.includes('w') ? r - w : l, nt = !vert ? cy - h / 2 : hd.includes('n') ? b - h : t;
  return { x: clamp(nl, 0, W - w), y: clamp(nt, 0, H - h), w, h };
}
function scaleDown(img, max) {
  const k = Math.min(1, max / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height)), cv = document.createElement('canvas');
  cv.width = Math.round((img.naturalWidth || img.width) * k); cv.height = Math.round((img.naturalHeight || img.height) * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); return cv;
}
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
const blobB64 = b => new Promise(res => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1]); f.readAsDataURL(b); });
async function encode(cv, png) {
  let b = await new Promise(r => cv.toBlob(r, png ? 'image/png' : 'image/webp', .9)), ext = png ? 'png' : 'webp';
  if (!png && (!b || b.type !== 'image/webp')) { b = await new Promise(r => cv.toBlob(r, 'image/jpeg', .9)); ext = 'jpg'; }
  if (!b) throw new Error('Windows could not prepare this image. Try another PNG, JPEG, or WebP file.');
  return { b64: await blobB64(b), ext };
}
async function pickFile() {
  // Use Chromium's native file input instead of sending the whole source image
  // through the pywebview JSON bridge (large bridge payloads can silently fail
  // on some fresh WebView2 installations).
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';
    input.hidden = true; document.body.appendChild(input);
    let settled = false;
    const done = file => { if (settled) return; settled = true; input.remove(); resolve(file || null); };
    input.addEventListener('change', () => done(input.files && input.files[0]), { once: true });
    input.addEventListener('cancel', () => done(null), { once: true });
    input.click();
  });
}
async function fromFile(f) {
  if (!f) throw new Error('No image was selected.');
  if (f.size > 50 * 1024 * 1024) throw new Error('Choose an image smaller than 50 MB.');
  if (!/\.(png|jpe?g|webp)$/i.test(f.name)) throw new Error('Choose a PNG, JPEG, or WebP image.');
  const u = URL.createObjectURL(f);
  try { const img = await loadImg(u); return { orig: scaleDown(img, MAXSRC), png: /\.png$/i.test(f.name) }; }
  catch (_) { throw new Error('Windows could not decode that image. Try a PNG, JPEG, or WebP file.'); }
  finally { URL.revokeObjectURL(u); }
}

/* ---------- rendered image placement ---------- */
function setImageControls(article) {
  article.querySelectorAll('.rch-fig[data-md-line]').forEach(fig => {
    fig.draggable = true;
    fig.title = 'Drag onto a paragraph to place and wrap text · Hover to adjust';
    if (fig.dataset.rchDragReady) return;
    fig.dataset.rchDragReady = '1';
    fig.addEventListener('dragstart', e => {
      if (S.editing) { e.preventDefault(); return; }
      e.dataTransfer.effectAllowed = 'move';
      const payload = JSON.stringify({ line: +fig.dataset.mdLine });
      e.dataTransfer.setData('application/x-rechopedia-image', payload);
      e.dataTransfer.setData('text/plain', payload);
      fig.classList.add('dragging');
    });
    fig.addEventListener('dragend', () => {
      fig.classList.remove('dragging'); article.querySelectorAll('.rch-drop-target').forEach(x => x.classList.remove('rch-drop-target'));
    });
  });
}
async function adjustImageAtLine(line) {
  if (!Number.isInteger(line) || line < 0) return;
  await C.startEdit();
  const ta = $('#rch-ta'); if (!ta || !S.editing) return;
  const lines = ta.value.split('\n'), start = lines.slice(0, line).reduce((n, s) => n + s.length + 1, 0);
  const m = IMG_RX.exec(lines[line] || ''); if (!m) return toast('Could not locate this image in the Markdown source');
  ta.focus(); ta.setSelectionRange(start + m.index, start + m.index + m[0].length);
  const button = $('#rch-img'); if (button) button.click();
}
async function moveImageToParagraph(fromLine, toLine, side) {
  if (!S.cur || S.editing || !Number.isInteger(fromLine) || !Number.isInteger(toLine) || fromLine === toLine) return;
  const rel = S.cur.rel, d = await J('/rch/source?rel=' + encodeURIComponent(rel));
  if (!d.ok) return R.alert(d.error);
  const lines = d.text.split('\n');
  if (fromLine < 0 || fromLine >= lines.length || toLine < 0 || toLine >= lines.length) return toast('This image position is out of date; reopen the document and try again');
  const m = IMG_RX.exec(lines[fromLine]); if (!m) return toast('Could not locate this image in the Markdown source');
  const hints = Object.fromEntries((m[3] || '').split('&').filter(Boolean).map(x => x.split('=')));
  const width = Math.max(10, Math.min(100, parseInt(hints.w || '50', 10) || 50));
  const caption = m[4] ? ` "${m[4]}"` : '';
  const imageLine = `![${m[1]}](${m[2]}#w=${width}&a=${side}${caption})`;
  lines.splice(fromLine, 1);
  if (toLine > fromLine) toLine--;
  // Keep the image as its own Markdown block; its float then wraps the chosen
  // paragraph below, while still letting the reader drag it again later.
  lines.splice(toLine, 0, imageLine, '');
  const saved = await J('/rch/save', { rel, text: lines.join('\n'), mtime: d.mtime });
  if (saved.conflict) return R.alert('This Markdown file changed while the image was being moved. Reopen it and drag the image again.');
  if (!saved.ok) return R.alert(saved.error || 'The image position could not be saved.');
  S.cur.mtime = saved.mtime;
  await C.openDoc(rel, { keepScroll: true });
  toast(`Image moved · text wraps on the ${side === 'l' ? 'left' : 'right'}`);
}

/* ---------- studio ---------- */
const IMG_RX = /!\[([^\]]*)\]\(([^)\s#]+)(?:#([^)\s"]*))?(?:\s+"([^"]*)")?\)/;
async function open() {
  const ta = $('#rch-ta'), v = ta.value, p = ta.selectionStart, ls = v.lastIndexOf('\n', p - 1) + 1, le = (v.indexOf('\n', p) + 1 || v.length + 1) - 1;
  const m = IMG_RX.exec(v.slice(ls, le)), st = { orig: null, png: false, crop: null, ratio: null, w: 50, a: 'r', cap: '', ex: null, replaced: false };
  if (m) {                                                         // edit the image on the cursor line
    const hints = Object.fromEntries((m[3] || '').split('&').filter(Boolean).map(x => x.split('=')));
    const folder = dir(S.cur.rel), rel = (folder ? folder + '/' : '') + decodeURIComponent(m[2]), srcRel = rel.replace(/(\.[a-z0-9]+)$/i, '.src$1');
    st.ex = { s: ls + m.index, e: ls + m.index + m[0].length, path: m[2], rel }; st.w = +hints.w || 50; st.a = hints.a || 'f'; st.cap = m[4] || '';
    try { st.orig = scaleDown(await loadImg('/rch/raw?p=' + encodeURIComponent(srcRel) + '&t=' + Date.now()), MAXSRC); st.hasSrc = true; }
    catch (e) { try { st.orig = scaleDown(await loadImg('/rch/raw?p=' + encodeURIComponent(rel) + '&t=' + Date.now()), MAXSRC); } catch (e2) { return toast('Could not load that image'); } }
    st.png = /\.png$/i.test(rel);
  } else {
    const f = await pickFile(); if (!f) return;
    try { Object.assign(st, await fromFile(f)); } catch (e) { return toast('That file is not a supported image'); }
  }
  st.crop = { x: 0, y: 0, w: st.orig.width, h: st.orig.height };
  studio(st, ta);
}
function studio(st, ta) {
  const o = document.createElement('div'); o.className = 'rch rch-ov'; o.style.zIndex = 9000;
  const init = JSON.stringify({ w: st.w, a: st.a, cap: st.cap });
  o.innerHTML = `<div class="rch-studio"><header><span>${st.ex ? 'Edit image' : 'Insert image'}</span><button class="sec" id="is-rep">Replace…</button><button class="sec" id="is-reset">Reset</button></header>
    <div class="body"><div class="col"><h5>Crop</h5><div class="cropwrap" id="is-cw"><canvas id="is-cv"></canvas><div class="cropbox" id="is-cb">${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(h => `<i class="hd ${h}" data-h="${h}"></i>`).join('')}</div></div>
      <div class="chips" id="is-ratio">${[['free', 'Free'], ['orig', 'Original'], [1, '1:1'], [4 / 3, '4:3'], [3 / 2, '3:2'], [16 / 9, '16:9'], [3 / 4, '3:4'], [2 / 3, '2:3']].map(([k, l]) => `<button data-r="${k}">${l}</button>`).join('')}</div></div>
    <div class="col"><h5>Page layout</h5><div class="pagemock" id="is-pm"></div>
      <div class="chips" id="is-al">${[['l', 'Left · text wraps'], ['r', 'Right · text wraps'], ['c', 'Centre'], ['f', 'Full width']].map(([k, l]) => `<button data-a="${k}">${l}</button>`).join('')}</div>
      <h5>Width on page</h5><input type="range" id="is-w" min="${MINW}" max="100"><div class="note" id="is-note"></div>
      <h5>Caption (optional)</h5><input type="text" id="is-cap" placeholder="What does this picture show?"></div></div>
    <footer><button class="sec" id="is-cancel">Cancel</button><button class="pri" id="is-ok">${st.ex ? 'Update image' : 'Insert image'}</button></footer></div>`;
  document.body.appendChild(o);
  const cv = $('#is-cv', o), cw = $('#is-cw', o), cb = $('#is-cb', o), pm = $('#is-pm', o);
  let k = 1;
  const layoutCanvas = () => { const W = st.orig.width, H = st.orig.height; k = Math.min(430 / W, 300 / H, 1); cv.width = Math.round(W * k); cv.height = Math.round(H * k); cv.getContext('2d').drawImage(st.orig, 0, 0, cv.width, cv.height); };
  const maxW = () => { const c = st.crop, pw = Math.max(200, pm.clientWidth - 32), asp = c.h / c.w; return Math.floor(clamp(((pm.clientHeight - 28) * 0.72 / asp) / pw * 100, MINW, 100)); };
  function drawPage() {
    const c = st.crop, mw = maxW(); st.w = clamp(st.w, MINW, mw); if (st.a === 'f') st.w = Math.min(100, mw);
    pm.innerHTML = `<figure class="fig a-${st.a}" style="width:${st.w}%;margin-top:0"><canvas></canvas>${st.a === 'l' || st.a === 'c' || st.a === 'f' ? '<i class="rz r"></i>' : ''}${st.a === 'r' || st.a === 'c' ? '<i class="rz l"></i>' : ''}</figure>`
      + [92, 100, 84, 96, 70, 100, 88, 95, 60, 100, 90, 78].map(w => `<div class="ln" style="width:${w}%"></div>`).join('') + '<span class="sz"></span>';
    const f = $('.fig', pm), cc = $('canvas', f); cc.width = 360; cc.height = Math.max(1, Math.round(360 * c.h / c.w)); cc.getContext('2d').drawImage(st.orig, c.x, c.y, c.w, c.h, 0, 0, cc.width, cc.height);
    $('#is-w', o).max = mw; $('#is-w', o).value = st.w; $('.sz', pm).textContent = `${st.w}% of page width`;
    $('#is-note', o).textContent = `≈ ${Math.round(720 * st.w / 100)} px on a 720 px page · saved at ${Math.round(Math.min(1, MAXOUT / Math.max(c.w, c.h)) * c.w)}×${Math.round(Math.min(1, MAXOUT / Math.max(c.w, c.h)) * c.h)} px`;
    o.querySelectorAll('#is-al button').forEach(b => b.classList.toggle('on', b.dataset.a === st.a));
    f.querySelectorAll('.rz').forEach(h => h.addEventListener('pointerdown', e => {                 // resize handle on the page mock
      e.preventDefault(); h.setPointerCapture(e.pointerId); const x0 = e.clientX, pw = pm.clientWidth - 32, w0 = f.offsetWidth, sgn = h.classList.contains('l') ? -1 : 1;
      const mv = ev => { st.w = Math.round(clamp((w0 + sgn * (ev.clientX - x0) * (st.a === 'c' ? 2 : 1)) / pw * 100, MINW, maxW())); drawPage(); };
      const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); };
      h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
    }));
  }
  function syncCrop() { const c = st.crop; Object.assign(cb.style, { left: c.x * k + 'px', top: c.y * k + 'px', width: c.w * k + 'px', height: c.h * k + 'px' }); drawPage(); }
  const setRatio = r => { st.ratio = r === 'free' ? null : r === 'orig' ? st.orig.width / st.orig.height : +r; o.querySelectorAll('#is-ratio button').forEach(b => b.classList.toggle('on', b.dataset.r === String(r))); if (st.ratio) st.crop = fitRatio(st.orig.width, st.orig.height, st.ratio); syncCrop(); };
  cb.addEventListener('pointerdown', e => {
    const hd = e.target.dataset.h || (e.target === cb ? 'move' : null); if (!hd) return;
    e.preventDefault(); cb.setPointerCapture(e.pointerId); const x0 = e.clientX, y0 = e.clientY, c0 = { ...st.crop }, W = st.orig.width, H = st.orig.height;
    const mv = ev => { const dx = (ev.clientX - x0) / k, dy = (ev.clientY - y0) / k; st.crop = hd === 'move' ? moveCrop(c0, dx, dy, W, H) : resizeCrop(c0, hd, dx, dy, st.ratio, W, H); syncCrop(); };
    const up = () => { cb.removeEventListener('pointermove', mv); cb.removeEventListener('pointerup', up); };
    cb.addEventListener('pointermove', mv); cb.addEventListener('pointerup', up);
  });
  $('#is-ratio', o).onclick = e => { const b = e.target.closest('button'); if (b) setRatio(b.dataset.r); };
  $('#is-al', o).onclick = e => { const b = e.target.closest('button'); if (b) { st.a = b.dataset.a; drawPage(); } };
  $('#is-w', o).oninput = e => { st.w = +e.target.value; if (st.a === 'f') st.a = 'c'; drawPage(); };
  $('#is-cap', o).value = st.cap; $('#is-cap', o).oninput = e => { st.cap = e.target.value; };
  $('#is-rep', o).onclick = async () => { const f = await pickFile(); if (!f) return; try { Object.assign(st, await fromFile(f)); st.replaced = true; st.crop = { x: 0, y: 0, w: st.orig.width, h: st.orig.height }; st.ratio = null; layoutCanvas(); setRatio('free'); } catch (e) { toast('Unsupported image'); } };
  $('#is-reset', o).onclick = () => { Object.assign(st, JSON.parse(init), { crop: { x: 0, y: 0, w: st.orig.width, h: st.orig.height }, ratio: null }); $('#is-cap', o).value = st.cap; layoutCanvas(); setRatio('free'); };
  const close = () => { o.remove(); document.removeEventListener('keydown', kd, true); ta.focus(); };
  const kd = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener('keydown', kd, true);
  $('#is-cancel', o).onclick = close;
  $('#is-ok', o).onclick = async () => {
    const btn = $('#is-ok', o); btn.disabled = true; btn.textContent = 'Saving…';
    try {
      const c = st.crop, kk = Math.min(1, MAXOUT / Math.max(c.w, c.h)), out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(c.w * kk)); out.height = Math.max(1, Math.round(c.h * kk));
      out.getContext('2d').drawImage(st.orig, c.x, c.y, c.w, c.h, 0, 0, out.width, out.height);
      const e1 = await encode(out, st.png), rel = S.cur.rel;
      let name = st.ex ? st.ex.path.split('/').pop().replace(/#.*$/, '') : `img-${Date.now().toString(36)}.${e1.ext}`;
      if (st.ex && !name.endsWith('.' + e1.ext)) name = name.replace(/\.[a-z0-9]+$/i, '') + '.' + e1.ext;
      const a1 = await J('/rch/asset', { rel, name, b64: e1.b64, overwrite: !!st.ex }); if (!a1.ok) throw new Error(a1.error);
      if (!st.ex || st.replaced || !st.hasSrc) { const e0 = await encode(st.orig, st.png), saved = await J('/rch/asset', { rel, name: a1.path.split('/').pop().replace(/(\.[a-z0-9]+)$/i, '.src$1'), b64: e0.b64, overwrite: true }); if (!saved.ok) throw new Error('The image was saved, but its editable source could not be stored: ' + saved.error); }
      const cap = st.cap.replace(/"/g, "'").trim(), md = `![${(cap || 'image').replace(/[\[\]]/g, '')}](${a1.path}#w=${st.w}&a=${st.a}${cap ? ` "${cap}"` : ''})`;
      if (st.ex) ta.setRangeText(md, st.ex.s, st.ex.e, 'end');
      else { const p = ta.selectionStart, v = ta.value, pre = p === 0 || /\n\n$/.test(v.slice(0, p)) ? '' : /\n$/.test(v.slice(0, p)) ? '\n' : '\n\n'; ta.setRangeText(pre + md + '\n\n', p, ta.selectionEnd, 'end'); }
      C.markDirty(); close(); toast((st.ex ? 'Image updated' : 'Image inserted') + ' · ' + a1.bytes.toLocaleString() + ' bytes saved');
    } catch (e) { btn.disabled = false; btn.textContent = 'Try again'; R.alert(String(e.message || e)); }
  };
  layoutCanvas(); setRatio('free'); requestAnimationFrame(syncCrop);
}

C.onMount(() => {
  $('#rch-sv').insertAdjacentHTML('beforebegin', '<button class="sec" id="rch-img" title="Insert or edit an image at the cursor" hidden>Image</button>');
  $('#rch-img').onclick = () => open().catch(e => { console.error('Image insert failed:', e); R.alert(String(e.message || e)); });
  const article = $('#rch-doc');
  article.addEventListener('click', e => {
    const button = e.target.closest('.rch-img-adjust'); if (!button) return;
    e.preventDefault(); e.stopPropagation();
    const fig = button.closest('.rch-fig'); adjustImageAtLine(+(fig?.dataset.mdLine)).catch(err => R.alert(String(err.message || err)));
  });
  article.addEventListener('dragover', e => {
    if (S.editing || !e.dataTransfer.types.includes('application/x-rechopedia-image')) return;
    const p = e.target.closest('p[data-md-line]'); if (!p) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    article.querySelectorAll('.rch-drop-target').forEach(x => x.classList.remove('rch-drop-target')); p.classList.add('rch-drop-target');
  });
  article.addEventListener('dragleave', e => { if (!article.contains(e.relatedTarget)) article.querySelectorAll('.rch-drop-target').forEach(x => x.classList.remove('rch-drop-target')); });
  article.addEventListener('drop', e => {
    const p = e.target.closest('p[data-md-line]'); if (!p || S.editing) return;
    let payload; try { payload = JSON.parse(e.dataTransfer.getData('application/x-rechopedia-image')); } catch (_) { return; }
    if (!Number.isInteger(payload.line)) return;
    e.preventDefault(); e.stopPropagation();
    const r = p.getBoundingClientRect(), side = e.clientX < r.left + r.width / 2 ? 'l' : 'r';
    article.querySelectorAll('.rch-drop-target').forEach(x => x.classList.remove('rch-drop-target'));
    moveImageToParagraph(payload.line, +p.dataset.mdLine, side).catch(err => R.alert(String(err.message || err)));
  });
});
const prevAfterRender = C.hooks.afterRender;
C.hooks.afterRender = (article, ...args) => { if (prevAfterRender) prevAfterRender(article, ...args); setImageControls(article); };
const prev = C.hooks.mode;
C.hooks.mode = () => { if (prev) prev(); const b = $('#rch-img'); if (b) b.hidden = !S.editing; };
})();
