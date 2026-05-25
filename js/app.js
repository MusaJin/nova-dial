/* Nova Dial — speed dial new tab page.
   State + uploaded images live in IndexedDB (see db.js) for robust persistence. */

'use strict';

const genId = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2));

const ICON_SVG = {
  edit: '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>',
  close: '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  lock: '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  unlock: '<svg viewBox="0 0 24 24" class="ic" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 7-1.2"/></svg>',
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
const DEFAULT_BG = { type: 'default', url: '', blobId: null, fit: 'cover', parallax: 30, slides: [], slideshow: false, slideInterval: 15, slideRandom: false };
const DEFAULT_WIDGETS = { clock: true, greeting: true, name: '' };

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
      openInNewTab: true, tileSize: 'medium', tileSizeCustom: 136, uiHidden: false,
      locked: false, themeMode: 'dark', defaultIconFit: 'logo',
      theme: Object.assign({}, DEFAULT_THEME),
      layout: Object.assign({}, DEFAULT_LAYOUT),
      background: Object.assign({}, DEFAULT_BG),
      widgets: Object.assign({}, DEFAULT_WIDGETS),
    },
  };
}

async function loadState() {
  const saved = await idbGet(STORE_KV, 'state');
  if (saved && saved.groups && saved.groups.length) {
    state = saved;
    // sanity defaults
    state.settings = Object.assign({ openInNewTab: true, tileSize: 'medium', tileSizeCustom: 136, uiHidden: false, locked: false, themeMode: 'dark', defaultIconFit: 'logo', background: { type: 'default', url: '', blobId: null } }, state.settings || {});
    state.settings.theme = Object.assign({}, DEFAULT_THEME, state.settings.theme);
    state.settings.layout = Object.assign({}, DEFAULT_LAYOUT, state.settings.layout);
    state.settings.background = Object.assign({}, DEFAULT_BG, state.settings.background);
    state.settings.widgets = Object.assign({}, DEFAULT_WIDGETS, state.settings.widgets);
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
// Ordered favicon sources to try before falling back to initials.
function faviconCandidates(url) {
  const h = hostOf(url);
  if (!h) return [];
  return [
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(h)}&sz=128`,
    `https://icons.duckduckgo.com/ip3/${encodeURIComponent(h)}.ico`,
  ];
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
function validHex(s) { return typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s); }
// blob: URLs are origin-scoped & ephemeral. The only valid ones here are the object
// URLs WE created for uploads (tracked in blobUrls). Any other blob: (e.g. copied off
// YouTube) can't load and triggers "Not allowed to load local resource" — skip those.
function isExternalBlob(url) {
  if (typeof url !== 'string' || !url.startsWith('blob:')) return false;
  for (const u of blobUrls.values()) if (u === url) return false; // one of ours
  return true;
}

// Resolve how a bookmark's image sits in its tile: 'logo' (small centered),
// 'fit' (whole image, no crop), 'cover' (fills tile, crops). 'default' inherits the app setting.
function effectiveIconFit(bm) {
  const f = (bm.iconFit && bm.iconFit !== 'default') ? bm.iconFit : (state.settings.defaultIconFit || 'logo');
  return ['logo', 'fit', 'cover', 'custom'].includes(f) ? f : 'logo';
}

/* Returns an HTML string for a bookmark/icon image with built-in initials fallback. */
function iconMarkup(bm) {
  let srcs = [];
  if (bm.iconType === 'auto') srcs = faviconCandidates(bm.url);
  else if (bm.iconType === 'url') srcs = [bm.iconUrl];
  else if (bm.iconType === 'upload') srcs = [blobUrl(bm.iconBlobId) || ''];
  srcs = srcs.filter(s => s && !isExternalBlob(s));
  if (!srcs.length) return initialsHtml(bm.title, bm.url);
  // Candidate list tried in order by bindImageFallbacks; last resort is initials.
  return `<img data-srcs="${escapeHtml(srcs.join('\n'))}" data-fallback-html='${escapeHtml(initialsHtml(bm.title, bm.url))}' alt="" />`;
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
    btn.dataset.gid = g.id;
    const lead = g.icon ? `<span class="g-icon">${escapeHtml(g.icon)}</span>`
      : (validHex(g.color) ? `<span class="g-dot" style="background:${g.color}"></span>` : '');
    btn.innerHTML = `${lead}<span class="g-name">${escapeHtml(g.name)}</span><span class="count">${count}</span>`;
    btn.addEventListener('click', () => { state.activeGroupId = g.id; saveState(); renderGroups(); renderGrid(); });

    // Reorder group tabs by dragging them (disabled in locked mode).
    if (!state.settings.locked) {
      btn.draggable = true;
      btn.addEventListener('dragstart', (e) => {
        draggingGroupId = g.id; btn.classList.add('dragging-group');
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });
      btn.addEventListener('dragend', async () => {
        btn.classList.remove('dragging-group');
        if (draggingGroupId) { persistGroupOrderFromDom(); await saveState(); renderGroups(); }
        draggingGroupId = null;
      });
    }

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
  if (state.settings.tileSize === 'custom') gridEl.style.setProperty('--tile', (state.settings.tileSizeCustom || 136) + 'px');
  else gridEl.style.removeProperty('--tile');
  const list = searchTerm ? matchedBookmarks() : activeBookmarks();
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
  card.draggable = !state.settings.locked;
  card.dataset.id = bm.id;
  card.tabIndex = 0;
  card.setAttribute('role', 'link');
  card.setAttribute('aria-label', bm.title || hostOf(bm.url) || bm.url);
  if (bm.notes) card.title = bm.notes;
  card.addEventListener('keydown', (e) => {
    if (e.target.closest('.card-tools')) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openBookmark(bm); }
  });
  const _fit = effectiveIconFit(bm);
  const _thumbStyle = _fit === 'custom' ? ` style="--icon-scale:${Math.max(10, Math.min(100, bm.iconScale || 70))}%"` : '';
  card.innerHTML = `
    <div class="card-thumb fit-${_fit}"${_thumbStyle}>${iconMarkup(bm)}</div>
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
  card.querySelector('.del').addEventListener('click', (e) => { e.stopPropagation(); deleteBookmarkWithUndo(bm); });
  card.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const others = state.groups.filter(g => g.id !== bm.groupId);
    const items = [
      { label: 'Open', onClick: () => openBookmark(bm) },
      { label: 'Open in new tab', onClick: () => window.open(bm.url, '_blank') },
      { label: 'Edit…', onClick: () => openBookmarkModal(bm) },
    ];
    if (others.length) {
      items.push({ separator: true });
      others.forEach(g => items.push({
        label: 'Move to ' + g.name,
        onClick: async () => {
          bm.groupId = g.id;
          bm.order = state.bookmarks.filter(b => b.groupId === g.id && b.id !== bm.id).length;
          await saveState(); renderGroups(); renderGrid();
        },
      }));
    }
    items.push({ separator: true });
    items.push({ label: 'Delete', danger: true, onClick: () => deleteBookmarkWithUndo(bm) });
    openContextMenu(e.clientX, e.clientY, items);
  });
  attachDrag(card);
  return card;
}

function bindImageFallbacks(scope) {
  scope.querySelectorAll('img[data-srcs]').forEach(img => {
    const srcs = (img.getAttribute('data-srcs') || '').split('\n').filter(Boolean);
    const fbHtml = img.getAttribute('data-fallback-html');
    let i = 0;
    const tryNext = () => {
      if (i >= srcs.length) { // exhausted → initials
        const wrap = document.createElement('span');
        wrap.innerHTML = fbHtml;
        img.replaceWith(wrap.firstElementChild);
        return;
      }
      img.src = srcs[i++];
    };
    img.addEventListener('error', tryNext);
    tryNext();
  });
}

function openBookmark(bm) {
  navigateTo(bm.url);
}
function navigateTo(url) {
  if (state.settings.openInNewTab) window.open(url, '_blank');
  else window.location.href = url;
}
// Bookmarks currently matching the search box (active group), in display order.
function matchedBookmarks() {
  const q = searchTerm.toLowerCase();
  return activeBookmarks().filter(b =>
    (b.title || '').toLowerCase().includes(q) ||
    (b.url || '').toLowerCase().includes(q) ||
    (b.tags || []).some(t => t.toLowerCase().includes(q)));
}
// Enter in the search box: open the first matching bookmark; if none, treat the
// query as a URL (has a dot, no spaces) or a Google search.
function runOmnibox() {
  const q = searchTerm.trim();
  if (!q) return;
  const first = matchedBookmarks()[0];
  if (first) { openBookmark(first); return; }
  const isUrl = /^[a-z]+:\/\//i.test(q) || (/^[^\s]+\.[^\s]{2,}/.test(q) && !q.includes(' '));
  if (isUrl) navigateTo(/^[a-z]+:\/\//i.test(q) ? q : 'https://' + q);
  else navigateTo('https://www.google.com/search?q=' + encodeURIComponent(q));
}

/* ---------------- Drag & drop reorder ---------------- */
let draggingId = null;        // id of the bookmark currently being dragged
let movedAcrossGroup = false; // set when a drop onto a group tab moved it elsewhere
let draggingGroupId = null;   // id of the group tab currently being reordered

function persistGroupOrderFromDom() {
  const ids = [...groupsEl.querySelectorAll('.group-tab[data-gid]')].map(b => b.dataset.gid);
  state.groups.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}
function groupAfter(x) {
  const tabs = [...groupsEl.querySelectorAll('.group-tab[data-gid]:not(.dragging-group)')];
  for (const t of tabs) {
    const r = t.getBoundingClientRect();
    if (x < r.left + r.width / 2) return t;
  }
  return null;
}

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
let _slideTimer = null;
let _slideIndex = 0;

function clearSlideTimer() { if (_slideTimer) { clearInterval(_slideTimer); _slideTimer = null; } }

function currentSlideSrc() {
  const slides = state.settings.background.slides || [];
  if (!slides.length) return '';
  if (_slideIndex >= slides.length) _slideIndex = 0;
  return blobUrl(slides[_slideIndex]) || '';
}

// Paint one image onto the bg layer (with fit/parallax) or reset to the CSS gradient.
function setLayerImage(layer, img) {
  detachParallax(layer);
  layer.style.transform = '';
  if (isExternalBlob(img)) img = '';
  if (img) {
    const bg = state.settings.background;
    const test = new Image();
    test.onload = () => {
      layer.style.backgroundImage = `linear-gradient(rgba(7,11,18,0.30),rgba(7,11,18,0.45)), url("${img}")`;
      applyBgFit(layer, bg.fit || 'cover', bg.parallax);
    };
    test.onerror = () => { layer.style.backgroundImage = ''; };
    test.src = img;
  } else {
    layer.style.backgroundImage = '';
    layer.style.backgroundSize = '';
    layer.style.backgroundRepeat = '';
    layer.style.backgroundPosition = '';
  }
}

function applyBackground() {
  const bg = state.settings.background;
  const layer = $('#bg-layer');
  clearSlideTimer();

  const slides = bg.slides || [];
  if (bg.slideshow && slides.length) {
    if (_slideIndex >= slides.length) _slideIndex = 0;
    setLayerImage(layer, currentSlideSrc());
    if (slides.length > 1) {
      _slideTimer = setInterval(() => {
        if (bg.slideRandom && slides.length > 1) {
          let n; do { n = Math.floor(Math.random() * slides.length); } while (n === _slideIndex);
          _slideIndex = n;
        } else { _slideIndex = (_slideIndex + 1) % slides.length; }
        setLayerImage(layer, currentSlideSrc());
      }, Math.max(3, bg.slideInterval || 15) * 1000);
    }
    return;
  }

  let img = '';
  if (bg.type === 'url' && bg.url) img = bg.url;
  else if (bg.type === 'upload' && blobUrl(bg.blobId)) img = blobUrl(bg.blobId);
  setLayerImage(layer, img);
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

/* ---------------- Widgets (clock / date / greeting) ---------------- */
let _clockTimer = null;
function renderWidgets() {
  const w = state.settings.widgets || {};
  const el = $('#widgets');
  if (!el) return;
  if (_clockTimer) { clearInterval(_clockTimer); _clockTimer = null; }
  const show = !!(w.clock || w.greeting);
  el.hidden = !show;
  if (!show) { el.innerHTML = ''; return; }
  const tick = () => {
    const now = new Date();
    let html = '';
    if (w.clock) {
      const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now);
      const date = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' }).format(now);
      html += `<div class="w-clock">${escapeHtml(time)}</div><div class="w-date">${escapeHtml(date)}</div>`;
    }
    if (w.greeting) {
      const hr = now.getHours();
      const part = hr < 5 ? 'Good night' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
      const name = (w.name || '').trim();
      html += `<div class="w-greeting">${escapeHtml(part)}${name ? ', ' + escapeHtml(name) : ''}</div>`;
    }
    el.innerHTML = html;
  };
  tick();
  if (w.clock) _clockTimer = setInterval(tick, 1000);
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
// Neutral bg/text defaults per color mode (the rest of the palette comes from CSS class)
const MODE_NEUTRALS = {
  dark:  { bg: '#0b1018', text: '#e8eef5' },
  light: { bg: '#eef2f7', text: '#16202e' },
};
function resolveMode() {
  const m = state.settings.themeMode || 'dark';
  if (m === 'system') return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  return m === 'light' ? 'light' : 'dark';
}
function applyTheme() {
  const t = state.settings.theme, s = document.documentElement.style;
  const mode = resolveMode();
  document.documentElement.classList.toggle('mode-light', mode === 'light');
  s.setProperty('--accent', t.accent);
  s.setProperty('--accent-2', t.accent2 || t.accent);
  s.setProperty('--bg-0', t.bg);
  s.setProperty('--text', t.text);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = t.bg;
}
function applyLayout() {
  const l = state.settings.layout, s = document.documentElement.style;
  document.documentElement.style.zoom = (l.scale || 100) / 100;
  s.setProperty('--layout-width', (l.width || 100) + '%');
  s.setProperty('--gutter', (l.gutter ?? 22) + 'px');
}

/* ---------------- Lock (edit) mode ---------------- */
// Locked = no dragging, no hover edit/delete chips; clicking a card only opens it.
function applyLocked() {
  const locked = !!state.settings.locked;
  document.body.classList.toggle('locked', locked);
  const b = $('#btn-lock');
  if (b) {
    b.innerHTML = locked ? ICON_SVG.lock : ICON_SVG.unlock;
    b.classList.toggle('active', locked);
    const label = locked ? 'Unlock layout' : 'Lock layout';
    b.setAttribute('aria-label', label); b.setAttribute('data-tip', label);
  }
}
async function toggleLocked() {
  state.settings.locked = !state.settings.locked;
  applyLocked();
  await saveState();
  renderGroups(); renderGrid();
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

// Custom styled dropdown (replaces native <select> so it matches the app theme).
// options: [[value, label], …]. onChange(value). Returns { wrap, value getter/setter }.
function makeSelect(value, options, onChange) {
  const wrap = document.createElement('div'); wrap.className = 'cselect';
  const trigger = document.createElement('button');
  trigger.type = 'button'; trigger.className = 'cselect-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  const labelSpan = document.createElement('span'); labelSpan.className = 'cselect-label';
  const caret = document.createElement('span'); caret.className = 'cselect-caret'; caret.setAttribute('aria-hidden', 'true'); caret.textContent = '▾';
  trigger.append(labelSpan, caret);
  wrap.appendChild(trigger);

  let current = value;
  const labelFor = v => (options.find(o => o[0] === v) || [v, v])[1];
  labelSpan.textContent = labelFor(current);

  let menu = null;
  function close() {
    if (!menu) return;
    menu.remove(); menu = null;
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', onDocDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', close, true);
    window.removeEventListener('resize', close);
  }
  function onDocDown(e) { if (menu && !menu.contains(e.target) && !trigger.contains(e.target)) close(); }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
  function open() {
    if (menu) { close(); return; }
    menu = document.createElement('div'); menu.className = 'cselect-menu'; menu.setAttribute('role', 'listbox');
    options.forEach(([v, label]) => {
      const item = document.createElement('button');
      item.type = 'button'; item.className = 'cselect-item' + (v === current ? ' active' : '');
      item.setAttribute('role', 'option'); item.setAttribute('aria-selected', v === current ? 'true' : 'false');
      item.textContent = label;
      item.addEventListener('click', () => { current = v; labelSpan.textContent = labelFor(v); close(); onChange(v); });
      menu.appendChild(item);
    });
    document.body.appendChild(menu);
    const r = trigger.getBoundingClientRect();
    menu.style.minWidth = r.width + 'px';
    menu.style.left = r.left + 'px';
    const mh = menu.offsetHeight;
    const below = r.bottom + 6;
    menu.style.top = (below + mh > window.innerHeight - 8 ? Math.max(8, r.top - 6 - mh) : below) + 'px';
    trigger.setAttribute('aria-expanded', 'true');
    document.addEventListener('mousedown', onDocDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
  }
  trigger.addEventListener('click', (e) => { e.stopPropagation(); open(); });

  return {
    wrap,
    get value() { return current; },
    set value(v) { current = v; labelSpan.textContent = labelFor(v); },
  };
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
      iconFit: existing ? (existing.iconFit || 'default') : 'default',
      iconScale: existing ? (existing.iconScale || 70) : 70,
      tags: existing && Array.isArray(existing.tags) ? existing.tags.join(', ') : '',
      notes: existing ? (existing.notes || '') : '',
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

    // Icon size / fit (per-bookmark; 'default' inherits the app setting)
    const fitWrap = document.createElement('div'); fitWrap.className = 'field';
    const fitLbl = document.createElement('label'); fitLbl.textContent = 'Icon size'; fitWrap.appendChild(fitLbl);
    const fitSel = makeSelect(draft.iconFit, [['default', 'Default'], ['logo', 'Logo — small, centered'], ['fit', 'Fit — whole image'], ['cover', 'Cover — fill tile'], ['custom', 'Custom — set %']], (v) => { draft.iconFit = v; syncIconFitUi(); updatePreview(); });
    fitWrap.appendChild(fitSel.wrap);
    modal.appendChild(fitWrap);

    // Custom icon size (%) — only shown when fit = Custom
    const scaleWrap = document.createElement('div'); scaleWrap.className = 'field';
    const scaleLbl = document.createElement('label'); scaleLbl.textContent = 'Icon size (%)'; scaleWrap.appendChild(scaleLbl);
    const scaleInp = document.createElement('input');
    scaleInp.type = 'number'; scaleInp.min = 10; scaleInp.max = 100; scaleInp.step = 5;
    scaleInp.inputMode = 'numeric'; scaleInp.value = draft.iconScale; scaleInp.autocomplete = 'off';
    scaleInp.addEventListener('input', () => {
      const v = Math.max(10, Math.min(100, Math.round(+scaleInp.value || 0) || draft.iconScale));
      draft.iconScale = v; updatePreview();
    });
    scaleWrap.appendChild(scaleInp);
    modal.appendChild(scaleWrap);
    function syncIconFitUi() { scaleWrap.style.display = (draft.iconType !== 'none' && draft.iconFit === 'custom') ? '' : 'none'; }

    function previewSrc() {
      if (draft.iconType === 'auto') return faviconUrl(urlF.input.value.trim());
      if (draft.iconType === 'url') return draft.iconUrl;
      if (draft.iconType === 'upload') return draft.pendingUrl || blobUrl(draft.iconBlobId);
      return '';
    }
    function updatePreview() {
      const src = previewSrc();
      if (draft.iconType === 'none' || !src || isExternalBlob(src)) {
        prev.innerHTML = initialsHtml(titleF.input.value || urlF.input.value, urlF.input.value);
      } else {
        const img = document.createElement('img');
        const fit = effectiveIconFit(draft);
        if (fit === 'cover') { img.style.cssText = 'width:100%;height:100%;object-fit:cover'; }
        else if (fit === 'fit') { img.style.cssText = 'width:100%;height:100%;object-fit:contain'; }
        else if (fit === 'custom') { const s = Math.max(10, Math.min(100, draft.iconScale || 70)); img.style.cssText = `width:${s}%;height:${s}%;object-fit:contain`; }
        else { img.style.cssText = 'width:60%;height:60%;object-fit:contain'; }
        img.addEventListener('error', () => { prev.innerHTML = initialsHtml(titleF.input.value || urlF.input.value, urlF.input.value); }, { once: true });
        img.src = src;
        prev.innerHTML = ''; prev.appendChild(img);
      }
    }
    function refreshIcon() {
      for (const t in segBtns) segBtns[t].classList.toggle('active', t === draft.iconType);
      urlIconF.wrap.style.display = draft.iconType === 'url' ? '' : 'none';
      uploadWrap.style.display = draft.iconType === 'upload' ? '' : 'none';
      fitWrap.style.display = draft.iconType === 'none' ? 'none' : '';
      syncIconFitUi();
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

    // Details: tags + notes
    modal.appendChild(Object.assign(document.createElement('div'), { className: 'section-label', textContent: 'Details' }));
    const tagsF = makeField('Tags (comma-separated)', draft.tags, 'text', 'e.g. work, docs');
    modal.appendChild(tagsF.wrap);
    const notesWrap = document.createElement('div'); notesWrap.className = 'field';
    const notesLbl = document.createElement('label'); notesLbl.textContent = 'Notes'; notesWrap.appendChild(notesLbl);
    const notesInp = document.createElement('textarea'); notesInp.className = 'textarea-input'; notesInp.rows = 2; notesInp.value = draft.notes; notesInp.placeholder = 'Optional note…';
    notesWrap.appendChild(notesInp);
    modal.appendChild(notesWrap);

    // actions
    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Cancel', 'btn', () => { if (draft.pendingUrl) URL.revokeObjectURL(draft.pendingUrl); close(); }));
    const save = btn(editing ? 'Save' : 'Add', 'btn btn-primary', async () => {
      const title = titleF.input.value.trim();
      let url = urlF.input.value.trim();
      if (!url) { toast('URL is required', true); return; }
      if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
      if (draft.iconType === 'url' && isExternalBlob(draft.iconUrl)) { toast('Icon link is a temporary blob: URL from another site and won’t load — use Upload instead', true); return; }
      const tags = tagsF.input.value.split(',').map(s => s.trim()).filter(Boolean);
      const notes = notesInp.value.trim();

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
        existing.iconFit = draft.iconFit;
        existing.iconScale = draft.iconScale;
        existing.tags = tags;
        existing.notes = notes;
      } else {
        const order = activeBookmarks().length;
        state.bookmarks.push({
          id: genId(), groupId: state.activeGroupId, title, url,
          iconType: draft.iconType,
          iconUrl: draft.iconType === 'url' ? draft.iconUrl : '',
          iconBlobId: draft.iconType === 'upload' ? iconBlobId : null,
          iconFit: draft.iconFit,
          iconScale: draft.iconScale,
          tags, notes,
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

    const emojiF = makeField('Icon (emoji, optional)', g.icon || '', 'text', 'e.g. 🎬');
    emojiF.input.maxLength = 4;
    modal.appendChild(emojiF.wrap);

    let pickedColor = validHex(g.color) ? g.color : '';
    const colorRow = document.createElement('div'); colorRow.className = 'field color-field';
    const clbl = document.createElement('label'); clbl.textContent = 'Color dot (optional)';
    const cright = document.createElement('div'); cright.style.cssText = 'display:flex;align-items:center;gap:8px';
    const cInput = document.createElement('input'); cInput.type = 'color'; cInput.className = 'color-input'; cInput.value = pickedColor || '#5eead4';
    cInput.addEventListener('input', () => { pickedColor = cInput.value; });
    const clrBtn = btn('Clear', 'btn', () => { pickedColor = ''; });
    clrBtn.style.padding = '6px 12px';
    cright.append(cInput, clrBtn);
    colorRow.append(clbl, cright);
    modal.appendChild(colorRow);

    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Close', 'btn', close));
    actions.appendChild(btn('Save', 'btn btn-primary', async () => {
      const name = f.input.value.trim();
      if (!name) { toast('Name is required', true); return; }
      g.name = name;
      g.icon = emojiF.input.value.trim();
      g.color = validHex(pickedColor) ? pickedColor : '';
      await saveState(); renderGroups();
      cur.innerHTML = `Active group: <strong style="color:var(--text)">${escapeHtml(g.name)}</strong>`;
      toast('Group updated');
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
      if (!src || isExternalBlob(src)) { prev.style.background = 'linear-gradient(135deg,#0e1726,#0a0f17)'; prev.innerHTML = ''; return; }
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
      if (isExternalBlob(u)) { toast('That is a temporary blob: link from another site and won’t load here — use “Upload from device” instead', true); return; }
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
    const fitSel = makeSelect(bg.fit || 'cover', [['cover', 'Fill'], ['contain', 'Fit'], ['stretch', 'Stretch'], ['tile', 'Tile'], ['center', 'Center'], ['parallax', 'Parallax']], async (v) => {
      bg.fit = v; syncFitUi(); applyBackground(); updateBgPreview(); await saveState();
    });
    fitWrap.appendChild(fitSel.wrap);
    modal.appendChild(fitWrap);

    const parallaxWrap = makeSlider('Parallax amount', bg.parallax ?? 30, 0, 100, 5, '%', DEFAULT_BG.parallax, async (v, committed) => {
      bg.parallax = v; applyBackground(); if (committed) await saveState();
    });
    modal.appendChild(parallaxWrap);

    const syncFitUi = () => { parallaxWrap.style.display = bg.fit === 'parallax' ? '' : 'none'; };
    syncFitUi();

    // ---- Slideshow ----
    modal.appendChild(Object.assign(document.createElement('div'), { className: 'divider' }));
    modal.appendChild(Object.assign(document.createElement('div'), { className: 'section-label', textContent: 'Slideshow' }));
    const ssInfo = document.createElement('p'); ssInfo.className = 'hint';
    const ssCount = () => { ssInfo.textContent = `${(bg.slides || []).length} image(s) in rotation. Cycles through them while enabled.`; };
    ssCount(); modal.appendChild(ssInfo);

    const ssBtns = document.createElement('div'); ssBtns.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px';
    ssBtns.appendChild(btn('Add image', 'btn', () => pickImage(async blob => {
      try {
        const id = await storeBlob(blob);
        if (!Array.isArray(bg.slides)) bg.slides = [];
        bg.slides.push(id); ssCount(); await saveState();
        if (bg.slideshow) applyBackground();
        toast('Added to slideshow');
      } catch (e) { toast('Could not save image', true); }
    })));
    ssBtns.appendChild(btn('Clear all', 'btn', async () => {
      for (const id of (bg.slides || [])) await removeBlob(id);
      bg.slides = []; ssCount(); await saveState(); applyBackground(); toast('Slideshow cleared');
    }));
    modal.appendChild(ssBtns);

    const ssRow = document.createElement('div'); ssRow.className = 'toggle-row';
    const ssLeft = document.createElement('div');
    ssLeft.innerHTML = `<div class="t-label">Enable slideshow</div><div class="t-sub">Rotate through the images above as the background</div>`;
    const ssSw = document.createElement('label'); ssSw.className = 'switch';
    const ssCb = document.createElement('input'); ssCb.type = 'checkbox'; ssCb.checked = !!bg.slideshow;
    ssSw.append(ssCb, Object.assign(document.createElement('span'), { className: 'slider' }));
    ssCb.addEventListener('change', async () => { bg.slideshow = ssCb.checked; await saveState(); applyBackground(); syncSsUi(); });
    ssRow.append(ssLeft, ssSw); modal.appendChild(ssRow);

    const intervalWrap = makeSlider('Interval', bg.slideInterval || 15, 3, 120, 1, 's', DEFAULT_BG.slideInterval, async (v, committed) => {
      bg.slideInterval = v; if (committed) { await saveState(); applyBackground(); }
    });
    modal.appendChild(intervalWrap);

    const ssRandRow = document.createElement('div'); ssRandRow.className = 'toggle-row';
    ssRandRow.append(Object.assign(document.createElement('div'), { innerHTML: '<div class="t-label">Random order</div>' }));
    const ssRandSw = document.createElement('label'); ssRandSw.className = 'switch';
    const ssRandCb = document.createElement('input'); ssRandCb.type = 'checkbox'; ssRandCb.checked = !!bg.slideRandom;
    ssRandSw.append(ssRandCb, Object.assign(document.createElement('span'), { className: 'slider' }));
    ssRandCb.addEventListener('change', async () => { bg.slideRandom = ssRandCb.checked; await saveState(); applyBackground(); });
    ssRandRow.append(ssRandSw); modal.appendChild(ssRandRow);

    const syncSsUi = () => { const on = !!bg.slideshow; intervalWrap.style.display = on ? '' : 'none'; ssRandRow.style.display = on ? '' : 'none'; };
    syncSsUi();

    modal.appendChild(Object.assign(document.createElement('div'), { className: 'divider' }));

    // ---- Theme ----
    const thLabel = document.createElement('div'); thLabel.className = 'section-label'; thLabel.textContent = 'Theme'; modal.appendChild(thLabel);
    const theme = state.settings.theme;
    let accentInput, bgInput, textInput;

    // Color mode (dark / light / follow system). Switching sets bg+text to that
    // mode's neutral defaults (still tweakable via the pickers below).
    const modeWrap = document.createElement('div'); modeWrap.className = 'field';
    const modeLbl = document.createElement('label'); modeLbl.textContent = 'Color mode'; modeWrap.appendChild(modeLbl);
    const modeSel = makeSelect(state.settings.themeMode || 'dark', [['dark', 'Dark'], ['light', 'Light'], ['system', 'System']], async (v) => {
      state.settings.themeMode = v;
      const N = MODE_NEUTRALS[resolveMode()];
      theme.bg = N.bg; theme.text = N.text;
      if (bgInput) bgInput.value = theme.bg;
      if (textInput) textInput.value = theme.text;
      applyTheme(); markActivePreset(); await saveState();
    });
    modeWrap.appendChild(modeSel.wrap);
    modal.appendChild(modeWrap);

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

    // Default icon size (per-bookmark override lives in the bookmark editor)
    const difWrap = document.createElement('div'); difWrap.className = 'field'; difWrap.style.marginTop = '14px';
    const difLbl = document.createElement('label'); difLbl.textContent = 'Default icon size'; difWrap.appendChild(difLbl);
    const difSel = makeSelect(state.settings.defaultIconFit || 'logo', [['logo', 'Logo — small, centered'], ['fit', 'Fit — whole image'], ['cover', 'Cover — fill tile']], async (v) => { state.settings.defaultIconFit = v; await saveState(); renderGrid(); });
    difWrap.appendChild(difSel.wrap);
    modal.appendChild(difWrap);

    // ---- Widgets ----
    modal.appendChild(Object.assign(document.createElement('div'), { className: 'divider' }));
    modal.appendChild(Object.assign(document.createElement('div'), { className: 'section-label', textContent: 'Widgets' }));
    const wg = state.settings.widgets;
    const widgetToggle = (labelHtml, key) => {
      const r = document.createElement('div'); r.className = 'toggle-row';
      r.append(Object.assign(document.createElement('div'), { innerHTML: labelHtml }));
      const s = document.createElement('label'); s.className = 'switch';
      const c = document.createElement('input'); c.type = 'checkbox'; c.checked = !!wg[key];
      s.append(c, Object.assign(document.createElement('span'), { className: 'slider' }));
      c.addEventListener('change', async () => { wg[key] = c.checked; await saveState(); renderWidgets(); });
      r.append(s); modal.appendChild(r);
    };
    widgetToggle('<div class="t-label">Clock & date</div>', 'clock');
    widgetToggle('<div class="t-label">Greeting</div><div class="t-sub">“Good morning, …” by time of day</div>', 'greeting');
    const nameF = makeField('Your name (for greeting)', wg.name || '', 'text', 'optional');
    nameF.input.addEventListener('input', async () => { wg.name = nameF.input.value; renderWidgets(); });
    nameF.input.addEventListener('change', () => saveState());
    nameF.wrap.style.marginTop = '12px';
    modal.appendChild(nameF.wrap);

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
        state.bookmarks = data.bookmarks.map((b, i) => Object.assign({ order: i, iconType: 'auto', iconUrl: '', iconBlobId: null, iconFit: 'default', iconScale: 70, tags: [], notes: '' }, b));
        state.settings = Object.assign({ openInNewTab: true, tileSize: 'medium', tileSizeCustom: 136, uiHidden: false, locked: false, themeMode: 'dark', defaultIconFit: 'logo', background: { type: 'default', url: '', blobId: null } }, data.settings || {});
        state.settings.theme = Object.assign({}, DEFAULT_THEME, state.settings.theme);
        state.settings.layout = Object.assign({}, DEFAULT_LAYOUT, state.settings.layout);
        state.settings.background = Object.assign({}, DEFAULT_BG, state.settings.background);
        state.settings.widgets = Object.assign({}, DEFAULT_WIDGETS, state.settings.widgets);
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

// Toast with an action button (e.g. Undo). onAction runs if clicked; onExpire runs
// if the window passes without action. Returns nothing; self-dismisses after `ms`.
function toastAction(msg, actionLabel, onAction, onExpire, ms = 6000) {
  const t = document.createElement('div');
  t.className = 'toast toast-action';
  const span = document.createElement('span'); span.textContent = msg;
  const b = document.createElement('button'); b.className = 'toast-btn'; b.textContent = actionLabel;
  t.append(span, b);
  toastRoot.appendChild(t);
  let done = false;
  const dismiss = () => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 320); };
  const timer = setTimeout(() => { if (done) return; done = true; dismiss(); if (onExpire) onExpire(); }, ms);
  b.addEventListener('click', () => { if (done) return; done = true; clearTimeout(timer); dismiss(); if (onAction) onAction(); });
}

/* ---------------- Context menu ---------------- */
// items: [{ label, danger?, onClick }] or { separator: true }. Renders a themed
// menu at viewport coords, closing on outside click / Esc / scroll / resize.
function openContextMenu(x, y, items) {
  closeContextMenu();
  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  menu.setAttribute('role', 'menu');
  items.forEach(it => {
    if (it.separator) { menu.appendChild(Object.assign(document.createElement('div'), { className: 'ctx-sep' })); return; }
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'ctx-item' + (it.danger ? ' danger' : '');
    b.setAttribute('role', 'menuitem');
    b.textContent = it.label;
    b.addEventListener('click', () => { closeContextMenu(); it.onClick(); });
    menu.appendChild(b);
  });
  document.body.appendChild(menu);
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.min(x, window.innerWidth - mw - 8) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - mh - 8) + 'px';
  _ctxMenu = menu;
  setTimeout(() => {
    document.addEventListener('mousedown', _ctxDocDown, true);
    document.addEventListener('keydown', _ctxKey, true);
    window.addEventListener('scroll', closeContextMenu, true);
    window.addEventListener('resize', closeContextMenu);
  }, 0);
}
let _ctxMenu = null;
function _ctxDocDown(e) { if (_ctxMenu && !_ctxMenu.contains(e.target)) closeContextMenu(); }
function _ctxKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeContextMenu(); } }
function closeContextMenu() {
  if (!_ctxMenu) return;
  _ctxMenu.remove(); _ctxMenu = null;
  document.removeEventListener('mousedown', _ctxDocDown, true);
  document.removeEventListener('keydown', _ctxKey, true);
  window.removeEventListener('scroll', closeContextMenu, true);
  window.removeEventListener('resize', closeContextMenu);
}

// Delete a bookmark with a 6s Undo window. The linked blob is only freed if the
// undo window expires (so Undo can fully restore it).
async function deleteBookmarkWithUndo(bm) {
  const idx = state.bookmarks.findIndex(b => b.id === bm.id);
  if (idx === -1) return;
  const snapshot = state.bookmarks[idx];
  state.bookmarks.splice(idx, 1);
  await saveState();
  renderGroups(); renderGrid();
  toastAction(`Deleted “${bm.title || hostOf(bm.url)}”`, 'Undo',
    async () => {
      const at = Math.min(idx, state.bookmarks.length);
      state.bookmarks.splice(at, 0, snapshot);
      await saveState();
      renderGroups(); renderGrid();
    },
    async () => { if (snapshot.iconBlobId) await removeBlob(snapshot.iconBlobId); }
  );
}

/* ---------------- Tile size dropdown ---------------- */
function setupSizeDropdown() {
  const dd = $('#size-dd');
  const trigger = $('#size-trigger');
  const menu = $('#size-menu');
  const customRow = $('#size-menu .dd-custom');
  const customInput = $('#size-custom');
  function mark() {
    menu.querySelectorAll('.dd-item').forEach(i => i.classList.toggle('active', i.dataset.size === state.settings.tileSize));
    if (customRow) customRow.classList.toggle('active', state.settings.tileSize === 'custom');
    if (customInput) customInput.value = state.settings.tileSizeCustom || 136;
  }
  trigger.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; mark(); });
  menu.querySelectorAll('.dd-item').forEach(item => {
    item.addEventListener('click', async () => {
      state.settings.tileSize = item.dataset.size;
      await saveState(); renderGrid(); mark(); menu.hidden = true;
    });
  });
  if (customInput) {
    const applyCustom = async () => {
      const min = +customInput.min || 64, max = +customInput.max || 360;
      let v = Math.round(+customInput.value || 0);
      if (!v) return;
      v = Math.max(min, Math.min(max, v));
      state.settings.tileSize = 'custom';
      state.settings.tileSizeCustom = v;
      await saveState(); renderGrid(); mark();
    };
    customInput.addEventListener('input', applyCustom);
    customInput.addEventListener('click', (e) => e.stopPropagation()); // don't close menu
  }
  document.addEventListener('click', (e) => { if (!dd.contains(e.target)) menu.hidden = true; });
}

/* ---------------- Wire up ---------------- */
function wire() {
  $('#btn-add').addEventListener('click', () => openBookmarkModal(null));
  $('#btn-group').addEventListener('click', openGroupSettingsModal);
  $('#btn-settings').addEventListener('click', openSettingsModal);
  $('#btn-export').addEventListener('click', exportData);
  $('#btn-import').addEventListener('click', openImportModal);
  $('#btn-lock').addEventListener('click', toggleLocked);
  searchEl.addEventListener('input', () => { searchTerm = searchEl.value.trim(); renderGrid(); });
  searchEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runOmnibox(); } });
  setupSizeDropdown();

  // Live reorder of group tabs while dragging one (monotonic insertion, see grid).
  groupsEl.addEventListener('dragover', (e) => {
    if (!draggingGroupId) return;
    e.preventDefault();
    const dragging = groupsEl.querySelector('.group-tab.dragging-group');
    if (!dragging) return;
    const addBtn = groupsEl.querySelector('.add-group');
    const after = groupAfter(e.clientX);
    if (after == null) { if (addBtn && addBtn.previousElementSibling !== dragging) groupsEl.insertBefore(dragging, addBtn); }
    else if (after !== dragging && after.previousElementSibling !== dragging) groupsEl.insertBefore(dragging, after);
  });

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
  applyLocked();
  renderWidgets();
  renderGroups();
  renderGrid();

  // Re-apply theme when the OS scheme changes, but only in "system" mode.
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', async () => {
      if (state.settings.themeMode !== 'system') return;
      const N = MODE_NEUTRALS[resolveMode()];
      state.settings.theme.bg = N.bg; state.settings.theme.text = N.text;
      applyTheme(); await saveState();
    });
  }
}

init();
