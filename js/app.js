/* Nova Dial — speed dial new tab page.
   State + uploaded images live in IndexedDB (see db.js) for robust persistence. */

'use strict';

const genId = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2));

const ICON_SVG = {
  edit: '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>',
  close: '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

/* Theme presets: [accent, accent2, bg(canvas), text]. First is the original look. */
const THEME_PRESETS = {
  Aurora:  { accent: '#5eead4', accent2: '#38bdf8', bg: '#0b1018', text: '#e8eef5' },
  Sunset:  { accent: '#fb7185', accent2: '#f59e0b', bg: '#190f12', text: '#f6e9ea' },
  Violet:  { accent: '#a78bfa', accent2: '#6366f1', bg: '#100c1a', text: '#ece8f7' },
  Emerald: { accent: '#34d399', accent2: '#10b981', bg: '#08120e', text: '#e7f5ee' },
  Mono:    { accent: '#cbd5e1', accent2: '#94a3b8', bg: '#0c0f14', text: '#e8eef5' },
};
const DEFAULT_THEME = Object.assign({}, THEME_PRESETS.Aurora);
const DEFAULT_LAYOUT = { scale: 100, width: 100, gutter: 22 };
// fit: cover|contain|stretch|tile|center|parallax. parallax: 0..100 (intensity, used only when fit=parallax)
const DEFAULT_BG = { type: 'default', url: '', blobId: null, fit: 'cover', parallax: 30 };

/* ---------------- State ---------------- */
let state = null;
const blobUrls = new Map(); // blobId -> objectURL

function defaultState() {
  const gSocial = genId(), gJob = genId(), gProg = genId(), gEtc = genId();
  const social = [
    ['X', 'https://x.com/'],
    ['Telegram', 'https://web.telegram.org/'],
    ['HornyBox', 'https://hornybox.ru/'],
    ['Pinterest', 'https://www.pinterest.com/'],
    ['GogoAnime', 'https://gogoanime3.co/'],
    ['RanobeHub', 'https://ranobehub.org/'],
    ['YouTube', 'https://www.youtube.com/'],
    ['Ameriya', 'https://ameriya.carrd.co/#comm'],
    ['Discord', 'https://discord.com/channels/@me'],
    ['WhatsApp', 'https://web.whatsapp.com/'],
    ['Shikimori', 'https://shikimori.one/'],
    ['Steam', 'https://store.steampowered.com/'],
    ['Instagram', 'https://www.instagram.com/'],
    ['VK', 'https://vk.com/'],
    ['Flibusta', 'https://flibusta.is/'],
    ['TikTok', 'https://www.tiktok.com/'],
    ['Mangalib', 'https://mangalib.me/'],
    ['Akasha', 'https://akasha.cv/'],
    ['Gosuslugi', 'https://www.gosuslugi.ru/'],
  ];
  const bookmarks = social.map(([title, url], i) => ({
    id: genId(), groupId: gSocial, title, url,
    iconType: 'auto', iconUrl: '', iconBlobId: null, order: i,
  }));
  return {
    groups: [
      { id: gSocial, name: 'Social' },
      { id: gJob, name: 'Job' },
      { id: gProg, name: 'Prog' },
      { id: gEtc, name: 'Etc' },
    ],
    activeGroupId: gSocial,
    bookmarks,
    settings: {
      openInNewTab: true, tileSize: 'medium', uiHidden: false,
      theme: Object.assign({}, DEFAULT_THEME),
      layout: Object.assign({}, DEFAULT_LAYOUT),
      background: Object.assign({}, DEFAULT_BG),
    },
  };
}

async function loadState() {
  const saved = await idbGet(STORE_KV, 'state');
  if (saved && saved.groups && saved.groups.length) {
    state = saved;
    // sanity defaults
    state.settings = Object.assign({ openInNewTab: true, tileSize: 'medium', uiHidden: false, background: { type: 'default', url: '', blobId: null } }, state.settings || {});
    state.settings.theme = Object.assign({}, DEFAULT_THEME, state.settings.theme);
    state.settings.layout = Object.assign({}, DEFAULT_LAYOUT, state.settings.layout);
    state.settings.background = Object.assign({}, DEFAULT_BG, state.settings.background);
    if (!state.activeGroupId || !state.groups.some(g => g.id === state.activeGroupId)) {
      state.activeGroupId = state.groups[0].id;
    }
  } else {
    state = defaultState();
    await saveState();
  }
}

async function saveState() {
  try {
    await idbPut(STORE_KV, 'state', state);
  } catch (e) {
    console.error('Save failed', e);
    toast('Could not save your changes — storage error. ' + (e && e.message ? e.message : ''), true);
    throw e;
  }
}

/* ---------------- Blob helpers ---------------- */
async function loadAllBlobUrls() {
  const entries = await idbGetAllEntries(STORE_BLOBS);
  for (const [key, blob] of entries) {
    if (blob instanceof Blob) blobUrls.set(key, URL.createObjectURL(blob));
  }
}
async function storeBlob(blob) {
  const id = genId();
  await idbPut(STORE_BLOBS, id, blob);
  blobUrls.set(id, URL.createObjectURL(blob));
  return id;
}
async function removeBlob(id) {
  if (!id) return;
  try { await idbDelete(STORE_BLOBS, id); } catch (e) { /* ignore */ }
  const u = blobUrls.get(id);
  if (u) { URL.revokeObjectURL(u); blobUrls.delete(id); }
}
function blobUrl(id) { return id ? blobUrls.get(id) || null : null; }

/* ---------------- Utility ---------------- */
function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}
function faviconUrl(url) {
  const h = hostOf(url);
  return h ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(h)}&sz=128` : '';
}
function initialsOf(title, url) {
  const t = (title || hostOf(url) || '?').trim();
  const parts = t.split(/[\s._-]+/).filter(Boolean);
  let ini = parts.length >= 2 ? parts[0][0] + parts[1][0] : t.slice(0, 2);
  return ini.toUpperCase();
}
function hashHue(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
  return h;
}
function initialsHtml(title, url) {
  const hue = hashHue((title || url || '?'));
  const bg = `linear-gradient(135deg, hsl(${hue} 62% 42%), hsl(${(hue + 40) % 360} 58% 30%))`;
  return `<div class="card-initials" style="background:${bg}">${escapeHtml(initialsOf(title, url))}</div>`;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* Returns an HTML string for a bookmark/icon image with built-in initials fallback. */
function iconMarkup(bm) {
  let src = '';
  if (bm.iconType === 'auto') src = faviconUrl(bm.url);
  else if (bm.iconType === 'url') src = bm.iconUrl;
  else if (bm.iconType === 'upload') src = blobUrl(bm.iconBlobId) || '';
  if (!src) return initialsHtml(bm.title, bm.url);
  // image with error swap handled in bindImageFallbacks (no inline handlers per CSP)
  return `<img data-src="${escapeHtml(src)}" data-fallback-html='${escapeHtml(initialsHtml(bm.title, bm.url))}' alt="" />`;
}

/* ---------------- DOM refs ---------------- */
const $ = sel => document.querySelector(sel);
const groupsEl = $('#groups');
const gridEl = $('#grid');
const emptyEl = $('#empty');
const emptySub = $('#empty-sub');
const searchEl = $('#search');
const modalRoot = $('#modal-root');
const toastRoot = $('#toast-root');
const fileInput = $('#file-input');

let searchTerm = '';

/* ---------------- Rendering ---------------- */
function renderGroups() {
  groupsEl.innerHTML = '';
  for (const g of state.groups) {
    const count = state.bookmarks.filter(b => b.groupId === g.id).length;
    const btn = document.createElement('button');
    btn.className = 'group-tab' + (g.id === state.activeGroupId ? ' active' : '');
    btn.innerHTML = `${escapeHtml(g.name)}<span class="count">${count}</span>`;
    btn.addEventListener('click', () => { state.activeGroupId = g.id; saveState(); renderGroups(); renderGrid(); });

    // Drop a dragged bookmark onto this tab to move it into the group.
    btn.addEventListener('dragover', (e) => {
      if (!draggingId) return;
      e.preventDefault();
      btn.classList.add('drop-target');
    });
    btn.addEventListener('dragleave', () => btn.classList.remove('drop-target'));
    btn.addEventListener('drop', async (e) => {
      e.preventDefault();
      btn.classList.remove('drop-target');
      if (!draggingId) return;
      const bm = state.bookmarks.find(b => b.id === draggingId);
      if (!bm || bm.groupId === g.id) return; // same group → in-grid sorting handles it
      bm.groupId = g.id; // id unchanged → linked uploaded icon Blob stays valid
      bm.order = state.bookmarks.filter(b => b.groupId === g.id && b.id !== bm.id).length;
      movedAcrossGroup = true;
      await saveState();
      renderGroups();
      renderGrid();
    });

    groupsEl.appendChild(btn);
  }
  const add = document.createElement('button');
  add.className = 'group-tab add-group tip';
  add.setAttribute('data-tip', 'New group');
  add.setAttribute('aria-label', 'New group');
  add.textContent = '+';
  add.addEventListener('click', openNewGroupModal);
  groupsEl.appendChild(add);
}

function activeBookmarks() {
  return state.bookmarks
    .filter(b => b.groupId === state.activeGroupId)
    .sort((a, b) => a.order - b.order);
}

function renderGrid() {
  gridEl.className = 'grid size-' + state.settings.tileSize;
  let list = activeBookmarks();
  if (searchTerm) {
    const q = searchTerm.toLowerCase();
    list = list.filter(b => (b.title || '').toLowerCase().includes(q) || (b.url || '').toLowerCase().includes(q));
  }
  gridEl.innerHTML = '';
  if (!list.length) {
    emptyEl.hidden = false;
    emptySub.textContent = searchTerm ? 'No bookmarks match your search' : 'Add a bookmark to get started';
  } else {
    emptyEl.hidden = true;
  }
  for (const bm of list) gridEl.appendChild(cardEl(bm));
  bindImageFallbacks(gridEl);
}

function cardEl(bm) {
  const card = document.createElement('div');
  card.className = 'card';
  card.draggable = true;
  card.dataset.id = bm.id;
  card.tabIndex = 0;
  card.setAttribute('role', 'link');
  card.setAttribute('aria-label', bm.title || hostOf(bm.url) || bm.url);
  card.addEventListener('keydown', (e) => {
    if (e.target.closest('.card-tools')) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openBookmark(bm); }
  });
  card.innerHTML = `
    <div class="card-thumb">${iconMarkup(bm)}</div>
    <div class="card-title">${escapeHtml(bm.title || hostOf(bm.url))}</div>
    <div class="card-tools">
      <button class="card-chip edit" title="Edit" aria-label="Edit bookmark">${ICON_SVG.edit}</button>
      <button class="card-chip del" title="Delete" aria-label="Delete bookmark">${ICON_SVG.trash}</button>
    </div>`;
  card.addEventListener('click', (e) => {
    if (e.target.closest('.card-tools')) return;
    openBookmark(bm);
  });
  card.querySelector('.edit').addEventListener('click', (e) => { e.stopPropagation(); openBookmarkModal(bm); });
  card.querySelector('.del').addEventListener('click', async (e) => {
    e.stopPropagation();
    const ok = await confirmModal('Delete bookmark', `Remove “${bm.title || hostOf(bm.url)}”?`, 'Delete');
    if (!ok) return;
    if (bm.iconBlobId) await removeBlob(bm.iconBlobId);
    state.bookmarks = state.bookmarks.filter(b => b.id !== bm.id);
    await saveState();
    renderGroups(); renderGrid();
  });
  attachDrag(card);
  return card;
}

function bindImageFallbacks(scope) {
  scope.querySelectorAll('img[data-src]').forEach(img => {
    const src = img.getAttribute('data-src');
    const fbHtml = img.getAttribute('data-fallback-html');
    img.addEventListener('error', () => {
      const wrap = document.createElement('span');
      wrap.innerHTML = fbHtml;
      img.replaceWith(wrap.firstElementChild);
    }, { once: true });
    img.src = src;
  });
}

function openBookmark(bm) {
  if (state.settings.openInNewTab) window.open(bm.url, '_blank');
  else window.location.href = bm.url;
}

/* ---------------- Drag & drop reorder ---------------- */
let draggingId = null;        // id of the bookmark currently being dragged
let movedAcrossGroup = false; // set when a drop onto a group tab moved it elsewhere

function attachDrag(card) {
  card.addEventListener('dragstart', () => {
    draggingId = card.dataset.id;
    movedAcrossGroup = false;
    card.classList.add('dragging');
  });
  card.addEventListener('dragend', async () => {
    card.classList.remove('dragging');
    if (movedAcrossGroup) { draggingId = null; movedAcrossGroup = false; return; }
    persistOrderFromDom();
    await saveState();
    draggingId = null;
  });
}
gridEl.addEventListener('dragover', (e) => {
  e.preventDefault();
  const dragging = gridEl.querySelector('.card.dragging');
  if (!dragging) return;
  const after = dragAfter(e.clientX, e.clientY);
  // Skip redundant DOM moves — re-inserting the card into the slot it already
  // occupies is what makes it flicker/shake on every dragover event.
  if (after === dragging) return;
  if (after == null) {
    if (gridEl.lastElementChild !== dragging) gridEl.appendChild(dragging);
  } else if (after.previousElementSibling !== dragging) {
    gridEl.insertBefore(dragging, after);
  }
});
// First card (reading order) whose slot comes after the pointer; null → append last.
// Forward scan is monotonic, so the insertion point can't oscillate between events.
function dragAfter(x, y) {
  const cards = [...gridEl.querySelectorAll('.card:not(.dragging)')];
  for (const c of cards) {
    const r = c.getBoundingClientRect();
    if (y < r.top) return c;                                      // pointer above this row
    if (y <= r.bottom && x < r.left + r.width / 2) return c;      // same row, left of center
  }
  return null;
}
function persistOrderFromDom() {
  const ids = [...gridEl.querySelectorAll('.card')].map(c => c.dataset.id);
  ids.forEach((id, idx) => {
    const bm = state.bookmarks.find(b => b.id === id);
    if (bm) bm.order = idx;
  });
}

/* ---------------- Background ---------------- */
let _parallaxHandler = null;

function applyBackground() {
  const bg = state.settings.background;
  const layer = $('#bg-layer');
  let img = '';
  if (bg.type === 'url' && bg.url) img = bg.url;
  else if (bg.type === 'upload' && blobUrl(bg.blobId)) img = blobUrl(bg.blobId);

  detachParallax(layer);
  layer.style.transform = '';

  if (img) {
    // test-load; on failure keep gradient fallback
    const test = new Image();
    test.onload = () => {
      layer.style.backgroundImage = `linear-gradient(rgba(7,11,18,0.30),rgba(7,11,18,0.45)), url("${img}")`;
      applyBgFit(layer, bg.fit || 'cover', bg.parallax);
    };
    test.onerror = () => { layer.style.backgroundImage = ''; };
    test.src = img;
  } else {
    // reset inline fit overrides so the CSS default gradient shows through
    layer.style.backgroundImage = '';
    layer.style.backgroundSize = '';
    layer.style.backgroundRepeat = '';
    layer.style.backgroundPosition = '';
  }
}

// Set background sizing for the image layer (2nd layer; the dark gradient overlay
// is the 1st layer and always stays cover/no-repeat/center).
function applyBgFit(layer, fit, parallaxPct) {
  let size = 'cover', repeat = 'no-repeat', pos = 'center';
  switch (fit) {
    case 'contain': size = 'contain'; break;
    case 'stretch': size = '100% 100%'; break;
    case 'tile':    size = 'auto'; repeat = 'repeat'; break;
    case 'center':  size = 'auto'; break;
    case 'parallax':
    case 'cover':
    default:        size = 'cover';
  }
  layer.style.backgroundSize = 'cover, ' + size;
  layer.style.backgroundRepeat = 'no-repeat, ' + repeat;
  layer.style.backgroundPosition = 'center, ' + pos;
  if (fit === 'parallax') attachParallax(layer, parallaxPct);
}

function detachParallax(layer) {
  if (_parallaxHandler) { window.removeEventListener('mousemove', _parallaxHandler); _parallaxHandler = null; }
  if (layer) { layer.style.transform = ''; layer.style.height = ''; }
}
// Mouse-driven parallax (FVD-style): the background shifts opposite to the cursor.
// A small scale gives overscan room so the image edges never peek in while it moves.
function attachParallax(layer, pct) {
  const intensity = Math.max(0, Math.min(100, pct ?? 30)) / 100;
  const maxShift = 40 * intensity;            // px at the edges
  const scale = 1.12;
  let tx = 0, ty = 0, ticking = false;
  const render = () => { layer.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`; ticking = false; };
  render();                                    // apply the steady zoom immediately
  _parallaxHandler = (e) => {
    tx = -((e.clientX / window.innerWidth) - 0.5) * maxShift * 2;
    ty = -((e.clientY / window.innerHeight) - 0.5) * maxShift * 2;
    if (!ticking) { ticking = true; requestAnimationFrame(render); }
  };
  window.addEventListener('mousemove', _parallaxHandler, { passive: true });
}

/* ---------------- Theme & layout ---------------- */
// Lighten/darken a #rrggbb hex by amt (-1..1). Used to derive the accent gradient end.
function shadeHex(hex, amt) {
  const n = parseInt(hex.replace('#', ''), 16);
  if (isNaN(n)) return hex;
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const f = c => amt >= 0 ? c + (255 - c) * amt : c * (1 + amt);
  return '#' + [f(r), f(g), f(b)].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}
function applyTheme() {
  const t = state.settings.theme, s = document.documentElement.style;
  s.setProperty('--accent', t.accent);
  s.setProperty('--accent-2', t.accent2 || t.accent);
  s.setProperty('--bg-0', t.bg);
  s.setProperty('--text', t.text);
}
function applyLayout() {
  const l = state.settings.layout, s = document.documentElement.style;
  document.documentElement.style.zoom = (l.scale || 100) / 100;
  s.setProperty('--layout-width', (l.width || 100) + '%');
  s.setProperty('--gutter', (l.gutter ?? 22) + 'px');
}

/* ---------------- UI hidden (zen) mode ---------------- */
function applyUiHidden() {
  document.body.classList.toggle('ui-hidden', !!state.settings.uiHidden);
}
async function toggleUiHidden() {
  state.settings.uiHidden = !state.settings.uiHidden;
  applyUiHidden();
  await saveState();
}

/* ---------------- Modals (generic) ---------------- */
function openModal(buildFn) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const modal = document.createElement('div');
  modal.className = 'modal';
  backdrop.appendChild(modal);

  const close = () => {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });

  const closeBtn = document.createElement('button');
  closeBtn.className = 'modal-close';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.innerHTML = ICON_SVG.close;
  closeBtn.addEventListener('click', close);
  modal.appendChild(closeBtn);

  buildFn(modal, close);
  modalRoot.appendChild(backdrop);
  const firstInput = modal.querySelector('input, button.btn-primary');
  if (firstInput) setTimeout(() => firstInput.focus(), 30);
}

function confirmModal(title, message, confirmLabel = 'Confirm') {
  return new Promise(resolve => {
    openModal((modal, close) => {
      const h = document.createElement('h2'); h.textContent = title; modal.appendChild(h);
      const p = document.createElement('p'); p.className = 'hint'; p.style.fontSize = '14px'; p.textContent = message; modal.appendChild(p);
      const actions = document.createElement('div'); actions.className = 'modal-actions';
      const cancel = btn('Cancel', 'btn', () => { close(); resolve(false); });
      const ok = btn(confirmLabel, 'btn btn-danger', () => { close(); resolve(true); });
      actions.append(cancel, ok); modal.appendChild(actions);
    });
  });
}

function btn(label, cls, onClick) {
  const b = document.createElement('button');
  b.className = cls;
  b.textContent = label;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}
function makeField(labelText, value = '', type = 'text', placeholder = '') {
  const wrap = document.createElement('div'); wrap.className = 'field';
  const lbl = document.createElement('label'); lbl.textContent = labelText; wrap.appendChild(lbl);
  const inp = document.createElement('input'); inp.type = type; inp.value = value; inp.placeholder = placeholder;
  inp.autocomplete = 'off';
  wrap.appendChild(inp);
  return { wrap, input: inp };
}

// Range slider with live value readout + reset-to-default button (nightTab style).
// onChange(value, committed): committed=false on drag, true on release — save only when committed.
function makeSlider(labelText, value, min, max, step, suffix, def, onChange) {
  const wrap = document.createElement('div'); wrap.className = 'field';
  const lbl = document.createElement('label'); lbl.textContent = labelText; wrap.appendChild(lbl);
  const row = document.createElement('div'); row.className = 'slider-row';
  const range = document.createElement('input');
  range.type = 'range'; range.min = min; range.max = max; range.step = step; range.value = value;
  const valBox = document.createElement('span'); valBox.className = 'slider-val'; valBox.textContent = value + (suffix || '');
  const reset = document.createElement('button'); reset.className = 'slider-reset'; reset.title = 'Reset'; reset.innerHTML = '&#8635;';
  const sync = (committed) => { valBox.textContent = range.value + (suffix || ''); onChange(+range.value, committed); };
  range.addEventListener('input', () => sync(false));
  range.addEventListener('change', () => sync(true));
  reset.addEventListener('click', () => { range.value = def; sync(true); });
  row.append(range, valBox, reset);
  wrap.appendChild(row);
  return wrap;
}

// Color picker row. onChange(hex, committed).
function makeColorField(labelText, value, onChange) {
  const wrap = document.createElement('div'); wrap.className = 'field color-field';
  const lbl = document.createElement('label'); lbl.textContent = labelText; wrap.appendChild(lbl);
  const inp = document.createElement('input'); inp.type = 'color'; inp.value = value; inp.className = 'color-input';
  inp.addEventListener('input', () => onChange(inp.value, false));
  inp.addEventListener('change', () => onChange(inp.value, true));
  wrap.appendChild(inp);
  return { wrap, input: inp };
}

/* ---------------- Bookmark Add/Edit modal ---------------- */
function openBookmarkModal(existing) {
  openModal((modal, close) => {
    const editing = !!existing;
    const draft = {
      title: existing ? existing.title : '',
      url: existing ? existing.url : '',
      iconType: existing ? existing.iconType : 'auto',
      iconUrl: existing ? existing.iconUrl : '',
      iconBlobId: existing ? existing.iconBlobId : null,
      pendingBlob: null, // Blob staged from upload, not yet saved
      pendingUrl: null,  // objectURL for preview of pendingBlob
    };

    const h = document.createElement('h2'); h.textContent = editing ? 'Edit bookmark' : 'Add bookmark'; modal.appendChild(h);

    const titleF = makeField('Title', draft.title, 'text', 'e.g. YouTube');
    const urlF = makeField('URL', draft.url, 'url', 'https://example.com');
    modal.append(titleF.wrap, urlF.wrap);

    const secLabel = document.createElement('div'); secLabel.className = 'section-label'; secLabel.textContent = 'Icon'; modal.appendChild(secLabel);

    // preview row
    const prevRow = document.createElement('div'); prevRow.className = 'icon-preview-row';
    const prev = document.createElement('div'); prev.className = 'icon-preview';
    prevRow.appendChild(prev);
    const prevHint = document.createElement('div'); prevHint.className = 'hint'; prevHint.style.flex = '1';
    prevRow.appendChild(prevHint);
    modal.appendChild(prevRow);

    // segmented
    const seg = document.createElement('div'); seg.className = 'segmented';
    const segBtns = {};
    ['auto', 'url', 'upload', 'none'].forEach(t => {
      const b = document.createElement('button');
      b.textContent = { auto: 'Auto', url: 'URL', upload: 'Upload', none: 'None' }[t];
      b.addEventListener('click', () => { draft.iconType = t; refreshIcon(); });
      seg.appendChild(b); segBtns[t] = b;
    });
    modal.appendChild(seg);

    // conditional: url field
    const urlIconF = makeField('Image URL', draft.iconUrl, 'url', 'https://…/icon.png');
    urlIconF.input.addEventListener('input', () => { draft.iconUrl = urlIconF.input.value.trim(); updatePreview(); });
    modal.appendChild(urlIconF.wrap);

    // conditional: upload controls
    const uploadWrap = document.createElement('div'); uploadWrap.className = 'field';
    const chooseBtn = btn('Choose image…', 'btn btn-block', () => pickImage(blob => {
      if (draft.pendingUrl) URL.revokeObjectURL(draft.pendingUrl);
      draft.pendingBlob = blob;
      draft.pendingUrl = URL.createObjectURL(blob);
      updatePreview();
    }));
    uploadWrap.appendChild(chooseBtn);
    const removeBtn = btn('Remove custom icon', 'btn btn-block', () => {
      if (draft.pendingUrl) { URL.revokeObjectURL(draft.pendingUrl); draft.pendingUrl = null; }
      draft.pendingBlob = null;
      draft.iconBlobId = null;
      updatePreview();
    });
    removeBtn.style.marginTop = '8px';
    uploadWrap.appendChild(removeBtn);
    modal.appendChild(uploadWrap);

    function previewSrc() {
      if (draft.iconType === 'auto') return faviconUrl(urlF.input.value.trim());
      if (draft.iconType === 'url') return draft.iconUrl;
      if (draft.iconType === 'upload') return draft.pendingUrl || blobUrl(draft.iconBlobId);
      return '';
    }
    function updatePreview() {
      const src = previewSrc();
      if (draft.iconType === 'none' || !src) {
        prev.innerHTML = initialsHtml(titleF.input.value || urlF.input.value, urlF.input.value);
      } else {
        const img = document.createElement('img');
        img.addEventListener('error', () => { prev.innerHTML = initialsHtml(titleF.input.value || urlF.input.value, urlF.input.value); }, { once: true });
        img.src = src;
        prev.innerHTML = ''; prev.appendChild(img);
      }
    }
    function refreshIcon() {
      for (const t in segBtns) segBtns[t].classList.toggle('active', t === draft.iconType);
      urlIconF.wrap.style.display = draft.iconType === 'url' ? '' : 'none';
      uploadWrap.style.display = draft.iconType === 'upload' ? '' : 'none';
      const hasCustomUpload = draft.iconType === 'upload' && (draft.pendingBlob || draft.iconBlobId);
      removeBtn.style.display = hasCustomUpload ? '' : 'none';
      prevHint.textContent = {
        auto: 'Detects the site favicon automatically.',
        url: 'Loads an image from a link.',
        upload: 'Stored in this browser; included in preview instantly.',
        none: 'Shows styled initials.',
      }[draft.iconType];
      updatePreview();
    }
    titleF.input.addEventListener('input', updatePreview);
    urlF.input.addEventListener('input', updatePreview);
    refreshIcon();

    // actions
    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Cancel', 'btn', () => { if (draft.pendingUrl) URL.revokeObjectURL(draft.pendingUrl); close(); }));
    const save = btn(editing ? 'Save' : 'Add', 'btn btn-primary', async () => {
      const title = titleF.input.value.trim();
      let url = urlF.input.value.trim();
      if (!url) { toast('URL is required', true); return; }
      if (!/^https?:\/\//i.test(url)) url = 'https://' + url;

      // resolve icon blob
      let iconBlobId = draft.iconBlobId;
      if (draft.iconType === 'upload' && draft.pendingBlob) {
        try { iconBlobId = await storeBlob(draft.pendingBlob); }
        catch (e) { toast('Could not save image', true); return; }
      }
      if (draft.iconType !== 'upload' && iconBlobId && (!existing || existing.iconBlobId !== iconBlobId)) {
        // switched away from a freshly-staged upload — nothing to clean for existing
      }

      if (editing) {
        // free old blob if replaced/removed
        if (existing.iconBlobId && existing.iconBlobId !== iconBlobId) await removeBlob(existing.iconBlobId);
        existing.title = title; existing.url = url;
        existing.iconType = draft.iconType;
        existing.iconUrl = draft.iconType === 'url' ? draft.iconUrl : '';
        existing.iconBlobId = draft.iconType === 'upload' ? iconBlobId : null;
      } else {
        const order = activeBookmarks().length;
        state.bookmarks.push({
          id: genId(), groupId: state.activeGroupId, title, url,
          iconType: draft.iconType,
          iconUrl: draft.iconType === 'url' ? draft.iconUrl : '',
          iconBlobId: draft.iconType === 'upload' ? iconBlobId : null,
          order,
        });
      }
      try { await saveState(); } catch { return; }
      if (draft.pendingUrl) URL.revokeObjectURL(draft.pendingUrl);
      close(); renderGroups(); renderGrid();
    });
    actions.appendChild(save);
    modal.appendChild(actions);
  });
}

/* ---------------- Group modals ---------------- */
function openNewGroupModal() {
  openModal((modal, close) => {
    const h = document.createElement('h2'); h.textContent = 'New group'; modal.appendChild(h);
    const f = makeField('Group name', '', 'text', 'e.g. Reading');
    modal.appendChild(f.wrap);
    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Cancel', 'btn', close));
    actions.appendChild(btn('Create', 'btn btn-primary', async () => {
      const name = f.input.value.trim();
      if (!name) { toast('Name is required', true); return; }
      const g = { id: genId(), name };
      state.groups.push(g);
      state.activeGroupId = g.id;
      await saveState();
      close(); renderGroups(); renderGrid();
    }));
    modal.appendChild(actions);
    f.input.addEventListener('keydown', e => { if (e.key === 'Enter') modal.querySelector('.btn-primary').click(); });
  });
}

function openGroupSettingsModal() {
  openModal((modal, close) => {
    const g = state.groups.find(x => x.id === state.activeGroupId);
    const h = document.createElement('h2'); h.textContent = 'Group settings'; modal.appendChild(h);

    const cur = document.createElement('p'); cur.className = 'hint';
    cur.innerHTML = `Active group: <strong style="color:var(--text)">${escapeHtml(g.name)}</strong>`;
    modal.appendChild(cur);

    const f = makeField('Rename group', g.name, 'text');
    modal.appendChild(f.wrap);

    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Close', 'btn', close));
    actions.appendChild(btn('Save name', 'btn btn-primary', async () => {
      const name = f.input.value.trim();
      if (!name) { toast('Name is required', true); return; }
      g.name = name; await saveState(); renderGroups();
      cur.innerHTML = `Active group: <strong style="color:var(--text)">${escapeHtml(g.name)}</strong>`;
      toast('Group renamed');
    }));
    modal.appendChild(actions);

    modal.appendChild(Object.assign(document.createElement('div'), { className: 'divider' }));

    // Danger zone
    const dz = document.createElement('div'); dz.className = 'danger-zone';
    const dzt = document.createElement('div'); dzt.className = 'dz-title'; dzt.textContent = 'Delete group'; dz.appendChild(dzt);
    const dzh = document.createElement('div'); dzh.className = 'hint';
    dzh.textContent = 'Deletes this group and all of its bookmarks. This cannot be undone.';
    dz.appendChild(dzh);
    const delBtn = btn('Delete this group', 'btn btn-danger btn-block', async () => {
      if (state.groups.length <= 1) { toast('You must keep at least one group', true); return; }
      const ok = await confirmModal('Delete group', `Delete “${g.name}” and its bookmarks?`, 'Delete group');
      if (!ok) return;
      const toFree = state.bookmarks.filter(b => b.groupId === g.id && b.iconBlobId);
      for (const b of toFree) await removeBlob(b.iconBlobId);
      state.bookmarks = state.bookmarks.filter(b => b.groupId !== g.id);
      state.groups = state.groups.filter(x => x.id !== g.id);
      state.activeGroupId = state.groups[0].id;
      await saveState();
      close(); renderGroups(); renderGrid();
      toast('Group deleted');
    });
    dz.appendChild(delBtn);
    modal.appendChild(dz);

    if (state.groups.length <= 1) { delBtn.disabled = true; delBtn.style.opacity = '0.5'; delBtn.style.cursor = 'not-allowed'; }
  });
}

/* ---------------- App settings modal ---------------- */
function openSettingsModal() {
  openModal((modal, close) => {
    const h = document.createElement('h2'); h.textContent = 'App settings'; modal.appendChild(h);

    // ---- Background ----
    const bgLabel = document.createElement('div'); bgLabel.className = 'section-label'; bgLabel.textContent = 'Background'; modal.appendChild(bgLabel);

    const prevRow = document.createElement('div'); prevRow.className = 'icon-preview-row';
    const prev = document.createElement('div'); prev.className = 'icon-preview'; prev.style.width = '96px'; prev.style.height = '60px';
    prevRow.appendChild(prev);
    const prevHint = document.createElement('div'); prevHint.className = 'hint'; prevHint.style.flex = '1';
    prevHint.textContent = 'Applied instantly and saved in this browser.';
    prevRow.appendChild(prevHint);
    modal.appendChild(prevRow);

    const bg = state.settings.background;

    function bgPreviewSrc() {
      if (bg.type === 'url') return urlF.input.value.trim();
      if (bg.type === 'upload') return blobUrl(bg.blobId);
      return '';
    }
    function updateBgPreview() {
      const src = bgPreviewSrc();
      if (!src) { prev.style.background = 'linear-gradient(135deg,#0e1726,#0a0f17)'; prev.innerHTML = ''; return; }
      prev.style.background = '';
      const ofit = bg.fit === 'contain' ? 'contain' : bg.fit === 'stretch' ? 'fill' : 'cover';
      const img = document.createElement('img'); img.style.width = '100%'; img.style.height = '100%'; img.style.objectFit = ofit;
      img.addEventListener('error', () => { prev.style.background = 'linear-gradient(135deg,#0e1726,#0a0f17)'; prev.innerHTML = ''; }, { once: true });
      img.src = src; prev.innerHTML = ''; prev.appendChild(img);
    }

    const urlF = makeField('Background image URL', bg.type === 'url' ? bg.url : '', 'url', 'https://…/photo.jpg');
    urlF.input.addEventListener('input', updateBgPreview);
    modal.appendChild(urlF.wrap);

    const bgBtns = document.createElement('div'); bgBtns.style.display = 'flex'; bgBtns.style.gap = '8px'; bgBtns.style.flexWrap = 'wrap';
    bgBtns.appendChild(btn('Use URL', 'btn', async () => {
      const u = urlF.input.value.trim();
      if (!u) { toast('Enter an image URL first', true); return; }
      if (bg.type === 'upload' && bg.blobId) await removeBlob(bg.blobId);
      bg.type = 'url'; bg.url = u; bg.blobId = null;
      await saveState(); applyBackground(); toast('Background updated');
    }));
    bgBtns.appendChild(btn('Upload from device', 'btn', () => pickImage(async blob => {
      try {
        const id = await storeBlob(blob);
        if (bg.type === 'upload' && bg.blobId) await removeBlob(bg.blobId);
        bg.type = 'upload'; bg.url = ''; bg.blobId = id;
        await saveState(); applyBackground(); updateBgPreview(); toast('Background updated');
      } catch (e) { toast('Could not save image', true); }
    })));
    bgBtns.appendChild(btn('Reset to default', 'btn', async () => {
      if (bg.type === 'upload' && bg.blobId) await removeBlob(bg.blobId);
      bg.type = 'default'; bg.url = ''; bg.blobId = null;
      urlF.input.value = '';
      await saveState(); applyBackground(); updateBgPreview(); toast('Background reset');
    }));
    modal.appendChild(bgBtns);
    updateBgPreview();

    // Image fit / positioning
    const fitWrap = document.createElement('div'); fitWrap.className = 'field'; fitWrap.style.marginTop = '14px';
    const fitLbl = document.createElement('label'); fitLbl.textContent = 'Image fit'; fitWrap.appendChild(fitLbl);
    const fitSel = document.createElement('select'); fitSel.className = 'select-input';
    [['cover', 'Fill'], ['contain', 'Fit'], ['stretch', 'Stretch'], ['tile', 'Tile'], ['center', 'Center'], ['parallax', 'Parallax']]
      .forEach(([v, label]) => { const o = document.createElement('option'); o.value = v; o.textContent = label; fitSel.appendChild(o); });
    fitSel.value = bg.fit || 'cover';
    fitWrap.appendChild(fitSel);
    modal.appendChild(fitWrap);

    const parallaxWrap = makeSlider('Parallax amount', bg.parallax ?? 30, 0, 100, 5, '%', DEFAULT_BG.parallax, async (v, committed) => {
      bg.parallax = v; applyBackground(); if (committed) await saveState();
    });
    modal.appendChild(parallaxWrap);

    const syncFitUi = () => { parallaxWrap.style.display = fitSel.value === 'parallax' ? '' : 'none'; };
    fitSel.addEventListener('change', async () => { bg.fit = fitSel.value; syncFitUi(); applyBackground(); updateBgPreview(); await saveState(); });
    syncFitUi();

    modal.appendChild(Object.assign(document.createElement('div'), { className: 'divider' }));

    // ---- Theme ----
    const thLabel = document.createElement('div'); thLabel.className = 'section-label'; thLabel.textContent = 'Theme'; modal.appendChild(thLabel);
    const theme = state.settings.theme;
    let accentInput, bgInput, textInput;

    const presetRow = document.createElement('div'); presetRow.className = 'preset-row';
    function markActivePreset() {
      presetRow.querySelectorAll('.preset-chip').forEach(c => {
        const p = THEME_PRESETS[c.dataset.name];
        c.classList.toggle('active', p && p.accent === theme.accent && p.bg === theme.bg && p.text === theme.text);
      });
    }
    Object.keys(THEME_PRESETS).forEach(name => {
      const p = THEME_PRESETS[name];
      const chip = document.createElement('button');
      chip.className = 'preset-chip'; chip.dataset.name = name; chip.title = name;
      chip.style.background = `linear-gradient(135deg, ${p.accent}, ${p.accent2})`;
      chip.addEventListener('click', async () => {
        Object.assign(theme, p);
        accentInput.value = theme.accent; bgInput.value = theme.bg; textInput.value = theme.text;
        applyTheme(); markActivePreset(); await saveState();
      });
      presetRow.appendChild(chip);
    });
    modal.appendChild(presetRow);

    const onColor = (key, deriveAccent2) => async (hex, committed) => {
      theme[key] = hex;
      if (deriveAccent2) theme.accent2 = shadeHex(hex, 0.18);
      applyTheme(); markActivePreset();
      if (committed) await saveState();
    };
    const accentF = makeColorField('Accent', theme.accent, onColor('accent', true));
    const bgColorF = makeColorField('Background color', theme.bg, onColor('bg', false));
    const textF = makeColorField('Text color', theme.text, onColor('text', false));
    accentInput = accentF.input; bgInput = bgColorF.input; textInput = textF.input;
    modal.append(accentF.wrap, bgColorF.wrap, textF.wrap);
    markActivePreset();

    modal.appendChild(Object.assign(document.createElement('div'), { className: 'divider' }));

    // ---- Scaling ----
    const scLabel = document.createElement('div'); scLabel.className = 'section-label'; scLabel.textContent = 'Scaling'; modal.appendChild(scLabel);
    const layout = state.settings.layout;
    const saveLayout = async (committed) => { applyLayout(); if (committed) await saveState(); };
    modal.appendChild(makeSlider('Global size', layout.scale, 50, 150, 5, '%', DEFAULT_LAYOUT.scale, (v, c) => { layout.scale = v; saveLayout(c); }));
    modal.appendChild(makeSlider('Layout width', layout.width, 40, 100, 5, '%', DEFAULT_LAYOUT.width, (v, c) => { layout.width = v; saveLayout(c); }));
    modal.appendChild(makeSlider('Tile gap', layout.gutter, 6, 48, 2, 'px', DEFAULT_LAYOUT.gutter, (v, c) => { layout.gutter = v; saveLayout(c); }));

    modal.appendChild(Object.assign(document.createElement('div'), { className: 'divider' }));

    // ---- Bookmarks behavior ----
    const bLabel = document.createElement('div'); bLabel.className = 'section-label'; bLabel.textContent = 'Bookmarks'; modal.appendChild(bLabel);
    const row = document.createElement('div'); row.className = 'toggle-row';
    const left = document.createElement('div');
    left.innerHTML = `<div class="t-label">Open bookmarks in new tab</div><div class="t-sub">Off opens them in the current tab</div>`;
    const sw = document.createElement('label'); sw.className = 'switch';
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!state.settings.openInNewTab;
    const sl = document.createElement('span'); sl.className = 'slider';
    sw.append(cb, sl);
    cb.addEventListener('change', async () => { state.settings.openInNewTab = cb.checked; await saveState(); });
    row.append(left, sw);
    modal.appendChild(row);

    modal.appendChild(Object.assign(document.createElement('div'), { className: 'divider' }));
    const note = document.createElement('p'); note.className = 'hint';
    note.textContent = 'Note: images you upload from your device are stored locally in this browser. They stay after reload, but are not included in JSON exports and won’t transfer to another machine.';
    modal.appendChild(note);

    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Done', 'btn btn-primary', close));
    modal.appendChild(actions);
  });
}

/* ---------------- Import / Export ---------------- */
function exportData() {
  const usesLocalImages =
    (state.settings.background.type === 'upload') ||
    state.bookmarks.some(b => b.iconType === 'upload' && b.iconBlobId);

  const payload = {
    app: 'nova-dial', version: 1, exportedAt: new Date().toISOString(),
    groups: state.groups,
    activeGroupId: state.activeGroupId,
    bookmarks: state.bookmarks,
    settings: state.settings,
    note: usesLocalImages ? 'Locally uploaded images are NOT included in this export.' : '',
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `nova-dial-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(usesLocalImages ? 'Exported. Note: uploaded device images are not in the file.' : 'Exported backup');
}

function openImportModal() {
  openModal((modal, close) => {
    const h = document.createElement('h2'); h.textContent = 'Import data'; modal.appendChild(h);
    const p = document.createElement('p'); p.className = 'hint';
    p.textContent = 'Choose a Nova Dial backup (.json). This replaces your current groups, bookmarks and settings. Locally uploaded images already in this browser are kept.';
    modal.appendChild(p);

    const f = document.createElement('input'); f.type = 'file'; f.accept = 'application/json,.json'; f.style.marginTop = '14px';
    f.style.color = 'var(--text-dim)';
    modal.appendChild(f);

    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Cancel', 'btn', close));
    const doImport = btn('Import & replace', 'btn btn-primary', async () => {
      const file = f.files && f.files[0];
      if (!file) { toast('Choose a file first', true); return; }
      let data;
      try { data = JSON.parse(await file.text()); }
      catch { toast('That file is not valid JSON', true); return; }
      if (!data || !Array.isArray(data.groups) || !Array.isArray(data.bookmarks)) {
        toast('This does not look like a Nova Dial backup', true); return;
      }
      const ok = await confirmModal('Replace data', 'Importing will replace your current groups, bookmarks and settings. Continue?', 'Replace');
      if (!ok) return;
      try {
        state.groups = data.groups;
        state.bookmarks = data.bookmarks.map((b, i) => Object.assign({ order: i, iconType: 'auto', iconUrl: '', iconBlobId: null }, b));
        state.settings = Object.assign({ openInNewTab: true, tileSize: 'medium', uiHidden: false, background: { type: 'default', url: '', blobId: null } }, data.settings || {});
        state.settings.theme = Object.assign({}, DEFAULT_THEME, state.settings.theme);
        state.settings.layout = Object.assign({}, DEFAULT_LAYOUT, state.settings.layout);
        state.settings.background = Object.assign({}, DEFAULT_BG, state.settings.background);
        state.activeGroupId = (data.activeGroupId && state.groups.some(g => g.id === data.activeGroupId)) ? data.activeGroupId : state.groups[0].id;
        await saveState();
        close(); renderGroups(); renderGrid(); applyBackground();
        toast('Import complete');
      } catch (e) {
        toast('Import failed: ' + (e.message || 'unknown error'), true);
      }
    });
    actions.appendChild(doImport);
    modal.appendChild(actions);
  });
}

/* ---------------- File picker helper ---------------- */
let _pickCb = null;
fileInput.addEventListener('change', () => {
  const file = fileInput.files && fileInput.files[0];
  if (file && _pickCb) _pickCb(file);
  fileInput.value = '';
  _pickCb = null;
});
function pickImage(cb) { _pickCb = cb; fileInput.click(); }

/* ---------------- Toast ---------------- */
function toast(msg, isError = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (isError ? ' error' : '');
  t.textContent = msg;
  toastRoot.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 320); }, isError ? 5000 : 2600);
}

/* ---------------- Tile size dropdown ---------------- */
function setupSizeDropdown() {
  const dd = $('#size-dd');
  const trigger = $('#size-trigger');
  const menu = $('#size-menu');
  function mark() { menu.querySelectorAll('.dd-item').forEach(i => i.classList.toggle('active', i.dataset.size === state.settings.tileSize)); }
  trigger.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; mark(); });
  menu.querySelectorAll('.dd-item').forEach(item => {
    item.addEventListener('click', async () => {
      state.settings.tileSize = item.dataset.size;
      await saveState(); renderGrid(); menu.hidden = true;
    });
  });
  document.addEventListener('click', (e) => { if (!dd.contains(e.target)) menu.hidden = true; });
}

/* ---------------- Wire up ---------------- */
function wire() {
  $('#btn-add').addEventListener('click', () => openBookmarkModal(null));
  $('#btn-group').addEventListener('click', openGroupSettingsModal);
  $('#btn-settings').addEventListener('click', openSettingsModal);
  $('#btn-export').addEventListener('click', exportData);
  $('#btn-import').addEventListener('click', openImportModal);
  searchEl.addEventListener('input', () => { searchTerm = searchEl.value.trim(); renderGrid(); });
  setupSizeDropdown();

  // Suppress the browser's native text selection on the 2nd click of a double-click
  // (the blue highlight), except inside real text fields.
  document.addEventListener('mousedown', (e) => {
    if (e.detail > 1 && !e.target.closest('input, textarea, [contenteditable]')) e.preventDefault();
  });
  // Double-click empty space toggles a clean wallpaper-only view (groups + grid hidden).
  document.addEventListener('dblclick', (e) => {
    if (e.target.closest('.card, .topbar, .modal-backdrop, button, a, input')) return;
    const sel = window.getSelection && window.getSelection();
    if (sel) sel.removeAllRanges();
    toggleUiHidden();
  });
}

/* ---------------- Init ---------------- */
async function init() {
  try {
    await openDB();
    await loadState();
    await loadAllBlobUrls();
  } catch (e) {
    console.error(e);
    toast('Failed to load storage: ' + (e.message || e), true);
    state = state || defaultState();
  }
  wire();
  applyTheme();
  applyLayout();
  applyBackground();
  applyUiHidden();
  renderGroups();
  renderGrid();
}

init();
