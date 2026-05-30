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
const DEFAULT_WIDGETS = [
  { id: 'clock', opts: { showSeconds: true } },
  { id: 'greeting', opts: { name: '' } },
];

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
      locked: false, themeMode: 'dark', style: 'soft', defaultIconFit: 'logo', showTagsOnCards: false, showSmartGroups: true,
      theme: Object.assign({}, DEFAULT_THEME),
      layout: Object.assign({}, DEFAULT_LAYOUT),
      background: Object.assign({}, DEFAULT_BG),
      widgets: DEFAULT_WIDGETS.map(w => ({ id: w.id, opts: Object.assign({}, w.opts) })),
    },
  };
}

async function loadState() {
  const saved = await idbGet(STORE_KV, 'state');
  if (saved && saved.groups && saved.groups.length) {
    state = saved;
    // sanity defaults
    state.settings = Object.assign({ openInNewTab: true, tileSize: 'medium', tileSizeCustom: 136, uiHidden: false, locked: false, themeMode: 'dark', style: 'soft', defaultIconFit: 'logo', showTagsOnCards: false, showSmartGroups: true, background: { type: 'default', url: '', blobId: null } }, state.settings || {});
    state.settings.theme = Object.assign({}, DEFAULT_THEME, state.settings.theme);
    state.settings.layout = Object.assign({}, DEFAULT_LAYOUT, state.settings.layout);
    state.settings.background = Object.assign({}, DEFAULT_BG, state.settings.background);
    state.settings.widgets = normalizeWidgets(state.settings.widgets);
    const isValidSmart = state.settings.showSmartGroups && (state.activeGroupId === '__frequent__' || state.activeGroupId === '__today__');
    if (!state.activeGroupId || (!state.groups.some(g => g.id === state.activeGroupId) && !isValidSmart)) {
      state.activeGroupId = state.groups[0].id;
    }
  } else {
    state = defaultState();
    await saveState();
  }
}

async function saveState() {
  try {
    // If any group is currently unlocked, write a sanitized copy where its bookmarks
    // are re-encrypted into group.encrypted (so plaintext never lands in IDB).
    if (_unlockedGroups && _unlockedGroups.size) {
      const snap = JSON.parse(JSON.stringify(state));
      for (const [gid, pass] of _unlockedGroups) {
        const items = snap.bookmarks.filter(b => b.groupId === gid);
        const g = snap.groups.find(x => x.id === gid);
        if (!g) continue;
        g.encrypted = await encryptBookmarksList(items, pass);
        snap.bookmarks = snap.bookmarks.filter(b => b.groupId !== gid);
      }
      await idbPut(STORE_KV, 'state', snap);
      return;
    }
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
// Normalize a URL for duplicate detection: lowercase scheme/host, strip leading
// "www.", strip trailing "/" (except root), drop #fragment, keep ?query verbatim.
// On parse failure (legacy/broken data) falls back to a trimmed lowercase string
// so the search never crashes.
function normalizeUrl(u) {
  if (typeof u !== 'string') return '';
  try {
    const x = new URL(u);
    const proto = x.protocol.toLowerCase();
    const host = x.hostname.toLowerCase().replace(/^www\./, '');
    let path = x.pathname;
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
    return `${proto}//${host}${path}${x.search}`;
  } catch {
    return u.trim().toLowerCase();
  }
}
// Bookmarks (in any group) whose URL normalizes to the same string as `urlStr`,
// excluding the one with `excludeId` (used when editing — don't match itself).
function findDuplicates(urlStr, excludeId) {
  const target = normalizeUrl(urlStr);
  if (!target) return [];
  return state.bookmarks.filter(b => b.id !== excludeId && normalizeUrl(b.url) === target);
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

// Inline tag chips shown under the card title when settings.showTagsOnCards is on.
// Up to 3 chips + a "+N" overflow marker. Returns an empty string when disabled or tagless.
function cardTagsMarkup(bm) {
  if (!state.settings.showTagsOnCards) return '';
  const tags = (bm.tags || []).filter(Boolean);
  if (!tags.length) return '';
  const visible = tags.slice(0, 3).map(t => `<span class="card-tag">${escapeHtml(t)}</span>`).join('');
  const rest = tags.length > 3 ? `<span class="card-tag more">+${tags.length - 3}</span>` : '';
  return `<div class="card-tags">${visible}${rest}</div>`;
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
// Build one group tab button. Extracted so renderGroups can place tabs in either a
// flat row or the bottom row of a folders layout.
function buildGroupTab(g, allowDrag) {
  const locked = isGroupLocked(g);
  const count = locked ? '🔒' : state.bookmarks.filter(b => b.groupId === g.id).length;
  const btn = document.createElement('button');
  btn.className = 'group-tab' + (g.id === state.activeGroupId ? ' active' : '') + (locked ? ' is-locked' : '');
  btn.dataset.gid = g.id;
  const lead = g.icon ? `<span class="g-icon">${escapeHtml(g.icon)}</span>`
    : (validHex(g.color) ? `<span class="g-dot" style="background:${g.color}"></span>` : '');
  btn.innerHTML = `${lead}<span class="g-name">${escapeHtml(g.name)}</span><span class="count">${locked ? count : escapeHtml(String(count))}</span><span class="g-edit" aria-hidden="true" title="Edit group">${ICON_SVG.edit}</span>`;
  btn.querySelector('.g-edit').addEventListener('click', (e) => { e.stopPropagation(); openGroupPopover(g, btn); });
  btn.addEventListener('click', async () => {
    if (isGroupLocked(g)) {
      state.activeGroupId = g.id; activeTagFilters.clear(); renderGroups(); renderGrid();
      await unlockGroup(g);
      return;
    }
    state.activeGroupId = g.id; activeTagFilters.clear(); saveState(); renderGroups(); renderGrid();
  });
  btn.addEventListener('dblclick', (e) => { e.stopPropagation(); enterGroupRename(g, btn); });

  if (allowDrag) {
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
    if (!bm || bm.groupId === g.id) return;
    bm.groupId = g.id;
    bm.order = state.bookmarks.filter(b => b.groupId === g.id && b.id !== bm.id).length;
    movedAcrossGroup = true;
    await saveState();
    renderGroups(); renderGrid();
  });
  return btn;
}

function buildAddGroupBtn() {
  const add = document.createElement('button');
  add.className = 'group-tab add-group tip';
  add.setAttribute('data-tip', 'New group');
  add.setAttribute('aria-label', 'New group');
  add.textContent = '+';
  add.addEventListener('click', openNewGroupModal);
  return add;
}

// Smart (virtual) groups: Frequent + Today. Cross-cut all real groups, sorted by stats.
function buildSmartTabs() {
  const out = [];
  if (!state.settings.showSmartGroups) return out;
  const freqCount = state.bookmarks.filter(b => (b.openCount || 0) > 0).length;
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const todayCount = state.bookmarks.filter(b => (b.lastOpenedAt || 0) >= cutoff).length;
  const make = (id, icon, label, count) => {
    const b = document.createElement('button');
    b.className = 'group-tab smart-tab' + (state.activeGroupId === id ? ' active' : '');
    b.dataset.gid = id;
    b.innerHTML = `<span class="g-icon">${icon}</span><span class="g-name">${escapeHtml(label)}</span><span class="count">${count}</span>`;
    b.addEventListener('click', () => { state.activeGroupId = id; activeTagFilters.clear(); saveState(); renderGroups(); renderGrid(); });
    return b;
  };
  if (freqCount) out.push(make('__frequent__', '★', 'Frequent', Math.min(30, freqCount)));
  if (todayCount) out.push(make('__today__', '◷', 'Today', todayCount));
  return out;
}

function renderGroups() {
  groupsEl.innerHTML = '';
  // Distinct, sorted non-empty folder names. Empty/missing => "general" pseudo-folder.
  const folders = [...new Set(state.groups.map(g => (g.folder || '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  const hasGeneral = state.groups.some(g => !g.folder || !g.folder.trim());
  const hasFolders = folders.length > 0;
  groupsEl.classList.toggle('has-folders', hasFolders);

  if (!hasFolders) {
    // Single flat row (original behaviour).
    const allowDrag = !state.settings.locked;
    for (const g of state.groups) groupsEl.appendChild(buildGroupTab(g, allowDrag));
    for (const t of buildSmartTabs()) groupsEl.appendChild(t);
    groupsEl.appendChild(buildAddGroupBtn());
    return;
  }

  // Folders are in use → two rows.
  const activeG = state.groups.find(g => g.id === state.activeGroupId);
  const activeFolder = (activeG && activeG.folder && activeG.folder.trim()) ? activeG.folder.trim() : '';

  const folderBar = document.createElement('div'); folderBar.className = 'folder-bar';
  const fList = hasGeneral ? ['', ...folders] : folders;
  for (const f of fList) {
    const fcount = state.groups.filter(g => ((g.folder || '').trim()) === f).length;
    const fbtn = document.createElement('button');
    fbtn.className = 'folder-tab' + (f === activeFolder ? ' active' : '');
    fbtn.innerHTML = `<span class="f-name">${escapeHtml(f || 'General')}</span><span class="count">${fcount}</span>`;
    fbtn.addEventListener('click', () => {
      const firstInF = state.groups.find(g => ((g.folder || '').trim()) === f);
      if (firstInF) {
        state.activeGroupId = firstInF.id;
        activeTagFilters.clear();
        saveState(); renderGroups(); renderGrid();
      }
    });
    folderBar.appendChild(fbtn);
  }
  groupsEl.appendChild(folderBar);

  const groupRow = document.createElement('div'); groupRow.className = 'group-row';
  // Drag-reorder of group tabs is disabled with folders on (would otherwise jumble cross-folder order).
  for (const g of state.groups.filter(g => ((g.folder || '').trim()) === activeFolder)) {
    groupRow.appendChild(buildGroupTab(g, false));
  }
  for (const t of buildSmartTabs()) groupRow.appendChild(t);
  groupRow.appendChild(buildAddGroupBtn());
  groupsEl.appendChild(groupRow);
}

function activeBookmarks() {
  const ag = state.activeGroupId;
  if (ag === '__frequent__') {
    return state.bookmarks
      .filter(b => (b.openCount || 0) > 0)
      .sort((a, b) => (b.openCount || 0) - (a.openCount || 0))
      .slice(0, 30);
  }
  if (ag === '__today__') {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    return state.bookmarks
      .filter(b => (b.lastOpenedAt || 0) >= cutoff)
      .sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0));
  }
  return state.bookmarks
    .filter(b => b.groupId === ag)
    // Pinned bookmarks float to the top, otherwise preserve user-defined order.
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || a.order - b.order);
}
function isSmartGroup(id) { return id === '__frequent__' || id === '__today__'; }

function renderGrid() {
  const ag = state.groups.find(g => g.id === state.activeGroupId);
  // Locked group → render an Unlock prompt instead of cards.
  if (ag && isGroupLocked(ag)) {
    gridEl.className = 'grid';
    gridEl.innerHTML = `
      <div class="locked-group">
        <div class="lg-icon">🔒</div>
        <div class="lg-msg">This group is protected.</div>
        <button class="btn btn-primary" id="lg-unlock">Unlock</button>
      </div>`;
    emptyEl.hidden = true;
    renderTagFilter();
    const u = $('#lg-unlock');
    if (u) u.addEventListener('click', () => unlockGroup(ag));
    return;
  }
  const view = (ag && ['grid', 'list', 'posters'].includes(ag.view)) ? ag.view : 'grid';
  gridEl.className = 'grid size-' + state.settings.tileSize + ' view-' + view;
  if (state.settings.tileSize === 'custom') gridEl.style.setProperty('--tile', (state.settings.tileSizeCustom || 136) + 'px');
  else gridEl.style.removeProperty('--tile');
  let list = searchTerm ? matchedBookmarks() : activeBookmarks();
  if (activeTagFilters.size) {
    list = list.filter(b => (b.tags || []).some(t => activeTagFilters.has(t)));
  }
  renderTagFilter();
  gridEl.innerHTML = '';
  if (!list.length) {
    emptyEl.hidden = false;
    emptySub.textContent = (searchTerm || activeTagFilters.size) ? 'No bookmarks match your filter' : 'Drop a tab here or press + to add';
  } else {
    emptyEl.hidden = true;
  }
  for (const bm of list) gridEl.appendChild(cardEl(bm));
  bindImageFallbacks(gridEl);
}

// Tag filter state (transient, per-session) + chip bar rendering.
const activeTagFilters = new Set();
function renderTagFilter() {
  const bar = $('#tag-filter');
  if (!bar) return;
  const tags = new Set();
  for (const b of activeBookmarks()) for (const t of (b.tags || [])) if (t) tags.add(t);
  // Drop any active filters whose tag no longer exists in this group.
  for (const t of [...activeTagFilters]) if (!tags.has(t)) activeTagFilters.delete(t);
  if (!tags.size) { bar.hidden = true; bar.innerHTML = ''; return; }
  bar.hidden = false;
  const sorted = [...tags].sort((a, b) => a.localeCompare(b));
  const clearBtn = activeTagFilters.size ? `<button class="tf-clear" type="button">Clear</button>` : '';
  bar.innerHTML = sorted.map(t =>
    `<button type="button" class="tf-chip${activeTagFilters.has(t) ? ' active' : ''}" data-tag="${escapeHtml(t)}">${escapeHtml(t)}</button>`
  ).join('') + clearBtn;
}
function setupTagFilter() {
  const bar = $('#tag-filter');
  if (!bar) return;
  bar.addEventListener('click', (e) => {
    const chip = e.target.closest('.tf-chip');
    if (chip) {
      const t = chip.dataset.tag;
      if (activeTagFilters.has(t)) activeTagFilters.delete(t); else activeTagFilters.add(t);
      renderGrid();
      return;
    }
    if (e.target.closest('.tf-clear')) {
      activeTagFilters.clear(); renderGrid();
    }
  });
}

function cardEl(bm) {
  const card = document.createElement('div');
  card.className = 'card';
  card.draggable = !state.settings.locked && !isSmartGroup(state.activeGroupId);
  card.dataset.id = bm.id;
  card.tabIndex = 0;
  card.setAttribute('role', 'link');
  card.setAttribute('aria-label', bm.title || hostOf(bm.url) || bm.url);
  // Native title is replaced by the themed tooltip — see setupCardTooltip().
  card.addEventListener('keydown', (e) => {
    if (e.target.closest('.card-tools')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey || selectedIds.size > 0) { toggleSelected(bm.id); return; }
      openBookmark(bm);
    }
  });
  if (selectedIds.has(bm.id)) card.classList.add('selected');
  if (bm.pinned) card.classList.add('pinned');
  const _fit = effectiveIconFit(bm);
  const _thumbStyle = _fit === 'custom' ? ` style="--icon-scale:${Math.max(10, Math.min(100, bm.iconScale || 70))}%"` : '';
  card.innerHTML = `
    <div class="card-thumb fit-${_fit}"${_thumbStyle}>${iconMarkup(bm)}</div>
    <div class="card-title">${escapeHtml(bm.title || hostOf(bm.url))}</div>
    ${cardTagsMarkup(bm)}
    <div class="card-tools">
      <button class="card-chip edit" title="Edit" aria-label="Edit bookmark">${ICON_SVG.edit}</button>
      <button class="card-chip del" title="Delete" aria-label="Delete bookmark">${ICON_SVG.trash}</button>
    </div>`;
  card.addEventListener('click', (e) => {
    if (e.target.closest('.card-tools')) return;
    // Ctrl/Cmd-click always toggles selection; plain click toggles too once a
    // selection exists ("selection mode"). Otherwise open the bookmark.
    if (e.ctrlKey || e.metaKey || selectedIds.size > 0) { toggleSelected(bm.id); return; }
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
      { label: bm.pinned ? 'Unpin from top' : 'Pin to top', onClick: async () => { bm.pinned = !bm.pinned; await saveState(); renderGrid(); } },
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

/* ---------------- Bulk selection ---------------- */
// Multi-select state. Ctrl/Cmd-click toggles; once non-empty, plain click also
// toggles (selection mode). Esc clears.
const selectedIds = new Set();
function toggleSelected(id) {
  if (selectedIds.has(id)) selectedIds.delete(id); else selectedIds.add(id);
  updateSelectionUi();
}
function clearSelection() {
  if (!selectedIds.size) return;
  selectedIds.clear();
  updateSelectionUi();
}
function updateSelectionUi() {
  gridEl.querySelectorAll('.card').forEach(c => c.classList.toggle('selected', selectedIds.has(c.dataset.id)));
  renderBulkBar();
}
function renderBulkBar() {
  const bar = $('#bulk-bar');
  if (!bar) return;
  const n = selectedIds.size;
  if (!n) { bar.hidden = true; bar.innerHTML = ''; return; }
  bar.hidden = false;
  bar.innerHTML = `
    <span class="bulk-count">${n} selected</span>
    <button class="bulk-btn" data-act="move">Move to…</button>
    <button class="bulk-btn" data-act="tag">Add tags…</button>
    <button class="bulk-btn danger" data-act="del">Delete</button>
    <button class="bulk-btn" data-act="clear">Clear</button>
  `;
}

async function bulkDelete() {
  const ids = [...selectedIds];
  if (!ids.length) return;
  const ok = await confirmModal('Delete bookmarks', `Remove ${ids.length} selected bookmark(s)?`, 'Delete');
  if (!ok) return;
  for (const id of ids) {
    const bm = state.bookmarks.find(b => b.id === id);
    if (!bm) continue;
    if (bm.iconBlobId) await removeBlob(bm.iconBlobId);
  }
  state.bookmarks = state.bookmarks.filter(b => !selectedIds.has(b.id));
  selectedIds.clear();
  await saveState();
  renderGroups(); renderGrid(); renderBulkBar();
  toast(`Deleted ${ids.length} bookmark(s)`);
}

function bulkMoveTo(triggerBtn) {
  const ids = [...selectedIds];
  if (!ids.length) return;
  const items = state.groups.map(g => ({
    label: 'Move to ' + g.name,
    onClick: async () => {
      let order = state.bookmarks.filter(b => b.groupId === g.id && !selectedIds.has(b.id)).length;
      for (const id of ids) {
        const bm = state.bookmarks.find(b => b.id === id);
        if (!bm) continue;
        bm.groupId = g.id; bm.order = order++;
      }
      selectedIds.clear();
      await saveState();
      renderGroups(); renderGrid(); renderBulkBar();
      toast(`Moved ${ids.length} bookmark(s) to “${g.name}”`);
    },
  }));
  const r = triggerBtn.getBoundingClientRect();
  openContextMenu(r.left, r.top, items);
}

function bulkAddTags() {
  const ids = [...selectedIds];
  if (!ids.length) return;
  openModal((modal, close) => {
    const h = document.createElement('h2'); h.textContent = 'Add tags'; modal.appendChild(h);
    const p = document.createElement('p'); p.className = 'hint'; p.style.fontSize = '14px';
    p.textContent = `Tags (comma-separated) to add to ${ids.length} selected bookmark(s). Existing tags are preserved.`;
    modal.appendChild(p);
    const f = makeField('Tags', '', 'text', 'e.g. work, reading');
    modal.appendChild(f.wrap);
    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Cancel', 'btn', close));
    actions.appendChild(btn('Add', 'btn btn-primary', async () => {
      const incoming = f.input.value.split(',').map(s => s.trim()).filter(Boolean);
      if (!incoming.length) { close(); return; }
      for (const id of ids) {
        const bm = state.bookmarks.find(b => b.id === id);
        if (!bm) continue;
        const set = new Set([...(bm.tags || []), ...incoming]);
        bm.tags = [...set];
      }
      await saveState();
      close(); renderGrid();
      toast(`Tagged ${ids.length} bookmark(s)`);
    }));
    modal.appendChild(actions);
  });
}

// Dragging a tab from the browser onto our page → open the Add Bookmark modal
// pre-filled with the dropped URL. Ignores internal drags (card/group reorder).
function setupExternalDrop() {
  const isInternal = () => !!(draggingId || draggingGroupId);
  const hasUri = (e) => {
    const t = e.dataTransfer ? e.dataTransfer.types : null;
    if (!t) return false;
    return Array.from(t).some(x => x === 'text/uri-list' || x === 'text/plain');
  };
  window.addEventListener('dragover', (e) => {
    if (isInternal() || !hasUri(e)) return;
    e.preventDefault(); // required to allow drop
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    document.body.classList.add('drop-active');
  });
  window.addEventListener('dragleave', (e) => {
    // dragleave fires for every child boundary — only clear when leaving the window.
    if (!e.relatedTarget && !e.toElement) document.body.classList.remove('drop-active');
  });
  window.addEventListener('drop', (e) => {
    document.body.classList.remove('drop-active');
    if (isInternal() || !hasUri(e)) return;
    e.preventDefault();
    const raw = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '';
    const line = raw.split(/\r?\n/).find(s => s && !s.startsWith('#'));
    if (!line) return;
    let url = line.trim();
    if (!/^[a-z]+:\/\//i.test(url)) {
      if (/^[^\s]+\.[^\s]+/.test(url)) url = 'https://' + url;
      else return; // not a URL — bail
    }
    openBookmarkModal(null, { url });
  });
}

function setupBulkBar() {
  const bar = $('#bulk-bar');
  if (!bar) return;
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('.bulk-btn');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'clear') clearSelection();
    else if (act === 'del') bulkDelete();
    else if (act === 'move') bulkMoveTo(b);
    else if (act === 'tag') bulkAddTags();
  });
}

// After the next render, pulse-outline the card matching `id` and scroll it into
// view. Used by the "Show existing" action on duplicate detection.
function queueHighlight(id) {
  requestAnimationFrame(() => {
    const card = gridEl.querySelector(`.card[data-id="${id}"]`);
    if (!card) return;
    card.classList.add('highlight');
    card.addEventListener('animationend', () => card.classList.remove('highlight'), { once: true });
    card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

function openBookmark(bm) {
  bm.openCount = (bm.openCount || 0) + 1;
  bm.lastOpenedAt = Date.now();
  saveState(); // fire-and-forget; navigation can race but usually persists
  const mode = (bm.openIn && bm.openIn !== 'default')
    ? bm.openIn
    : (state.settings.openInNewTab ? 'new-tab' : 'current');
  navigateTo(bm.url, mode);
}
function navigateTo(url, mode) {
  if (!mode) mode = state.settings.openInNewTab ? 'new-tab' : 'current';
  switch (mode) {
    case 'current': window.location.href = url; return;
    case 'new-window': window.open(url, '_blank', 'noopener,noreferrer,popup'); return;
    case 'incognito':
      if (typeof chrome !== 'undefined' && chrome.windows && chrome.windows.create) {
        chrome.windows.create({ url, incognito: true });
      } else {
        window.open(url, '_blank');
        toast('Incognito isn’t available — opened in a new tab.', true);
      }
      return;
    case 'new-tab':
    default: window.open(url, '_blank');
  }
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

// Compact group editor anchored to a tab — name + emoji + color in one place.
// Avoids opening the full Group settings modal for quick tweaks.
let _groupPopover = null;
function closeGroupPopover() {
  if (!_groupPopover) return;
  _groupPopover.el.remove();
  document.removeEventListener('mousedown', _groupPopover.onDown, true);
  document.removeEventListener('keydown', _groupPopover.onKey, true);
  window.removeEventListener('scroll', closeGroupPopover, true);
  window.removeEventListener('resize', closeGroupPopover);
  _groupPopover = null;
}
function openGroupPopover(g, anchor) {
  closeGroupPopover();
  const el = document.createElement('div');
  el.className = 'group-popover';
  let pickedColor = validHex(g.color) ? g.color : '';
  el.innerHTML = `
    <label class="gp-row">
      <span>Name</span>
      <input type="text" class="gp-name" value="${escapeHtml(g.name)}" autocomplete="off" />
    </label>
    <label class="gp-row">
      <span>Icon</span>
      <input type="text" class="gp-icon" value="${escapeHtml(g.icon || '')}" placeholder="🎬" maxlength="4" autocomplete="off" />
    </label>
    <label class="gp-row">
      <span>Color</span>
      <span class="gp-color-wrap">
        <input type="color" class="gp-color" value="${pickedColor || '#5eead4'}" />
        <button type="button" class="gp-clear">Clear</button>
      </span>
    </label>
    <div class="gp-actions">
      <button type="button" class="btn gp-cancel">Cancel</button>
      <button type="button" class="btn btn-primary gp-save">Save</button>
    </div>`;
  document.body.appendChild(el);

  const nameInp = el.querySelector('.gp-name');
  const iconInp = el.querySelector('.gp-icon');
  const colorInp = el.querySelector('.gp-color');
  el.querySelector('.gp-clear').addEventListener('click', () => { pickedColor = ''; colorInp.value = '#5eead4'; });
  colorInp.addEventListener('input', () => { pickedColor = colorInp.value; });

  const save = async () => {
    const name = nameInp.value.trim();
    if (!name) { toast('Name is required', true); return; }
    g.name = name;
    g.icon = iconInp.value.trim();
    g.color = validHex(pickedColor) ? pickedColor : '';
    await saveState(); renderGroups();
    closeGroupPopover();
  };
  el.querySelector('.gp-save').addEventListener('click', save);
  el.querySelector('.gp-cancel').addEventListener('click', closeGroupPopover);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'color') { e.preventDefault(); save(); }
  });

  // Position below anchor (or above if no room).
  const r = anchor.getBoundingClientRect();
  const ph = el.offsetHeight, pw = el.offsetWidth;
  let top = r.bottom + 6;
  if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - 6 - ph);
  let left = r.left;
  left = Math.max(8, Math.min(window.innerWidth - pw - 8, left));
  el.style.left = left + 'px';
  el.style.top = top + 'px';

  const onDown = (e) => { if (!el.contains(e.target)) closeGroupPopover(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeGroupPopover(); } };
  _groupPopover = { el, onDown, onKey };
  setTimeout(() => {
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', closeGroupPopover, true);
    window.addEventListener('resize', closeGroupPopover);
    nameInp.focus(); nameInp.select();
  }, 0);
}

// Inline rename a group tab: swap the tab's content for an input. Enter / blur
// commits, Esc cancels; either way we re-render groups to restore the tab markup.
function enterGroupRename(g, btn) {
  btn.draggable = false;
  btn.innerHTML = '';
  const input = document.createElement('input');
  input.type = 'text'; input.value = g.name;
  input.className = 'group-rename-input';
  input.setAttribute('aria-label', 'Rename group');
  input.autocomplete = 'off'; input.spellcheck = false;
  btn.appendChild(input);
  input.focus(); input.select();
  let done = false;
  const finish = async (commit) => {
    if (done) return; done = true;
    if (commit) {
      const name = input.value.trim();
      if (name && name !== g.name) { g.name = name; await saveState(); }
    }
    renderGroups();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    e.stopPropagation(); // don't bubble to Esc-clears-selection etc.
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('dblclick', (e) => e.stopPropagation());
}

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

/* ---------------- Passphrase-lock for groups (Web Crypto) ---------------- */
// `group.encrypted = { v, salt, iv, iter, cipher }` when the group is locked at rest.
// `_unlockedGroups` maps gid → passphrase for groups unlocked this session. saveState()
// re-encrypts unlocked groups into a persisted copy so plaintext bookmarks never hit IDB.
const _unlockedGroups = new Map();

function _b64(bytes) { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); }
function _ub64(s) { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
async function _deriveKey(pass, saltBytes, iter) {
  const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations: iter, hash: 'SHA-256' },
    km, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}
async function encryptBookmarksList(items, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const iter = 120000;
  const key = await _deriveKey(pass, salt, iter);
  const buf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(items)));
  return { v: 1, salt: _b64(salt), iv: _b64(iv), iter, cipher: _b64(new Uint8Array(buf)) };
}
async function decryptBookmarksList(enc, pass) {
  const salt = _ub64(enc.salt), iv = _ub64(enc.iv), cipher = _ub64(enc.cipher);
  const key = await _deriveKey(pass, salt, enc.iter || 120000);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
  return JSON.parse(new TextDecoder().decode(plain));
}
function isGroupLocked(g) { return !!(g && g.encrypted && !_unlockedGroups.has(g.id)); }
function isGroupUnlockedInMemory(g) { return !!(g && _unlockedGroups.has(g.id)); }

// Small modal prompting for a passphrase. confirm=true requires a matching repeat input.
function promptPassphrase({ title, message, confirm = false, submitLabel }) {
  return new Promise(resolve => {
    openModal((modal, close) => {
      const h = document.createElement('h2'); h.textContent = title; modal.appendChild(h);
      if (message) { const p = document.createElement('p'); p.className = 'hint'; p.style.fontSize = '14px'; p.textContent = message; modal.appendChild(p); }
      const f1 = makeField('Passphrase', '', 'password', ''); f1.input.type = 'password'; modal.appendChild(f1.wrap);
      let f2 = null;
      if (confirm) { f2 = makeField('Repeat passphrase', '', 'password', ''); f2.input.type = 'password'; modal.appendChild(f2.wrap); }
      const errEl = document.createElement('div'); errEl.className = 'hint'; errEl.style.color = 'var(--danger)'; errEl.style.fontSize = '12px'; errEl.style.minHeight = '14px';
      modal.appendChild(errEl);
      const submit = () => {
        const v = f1.input.value;
        if (!v) { errEl.textContent = 'Passphrase is required'; return; }
        if (confirm && v !== f2.input.value) { errEl.textContent = 'Passphrases do not match'; return; }
        close(); resolve(v);
      };
      const actions = document.createElement('div'); actions.className = 'modal-actions';
      actions.appendChild(btn('Cancel', 'btn', () => { close(); resolve(null); }));
      actions.appendChild(btn(submitLabel || (confirm ? 'Set' : 'Unlock'), 'btn btn-primary', submit));
      modal.appendChild(actions);
      const onKey = (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } };
      f1.input.addEventListener('keydown', onKey);
      if (f2) f2.input.addEventListener('keydown', onKey);
    });
  });
}

async function protectGroup(g) {
  if (g.encrypted) { toast('Group is already protected', true); return; }
  const pass = await promptPassphrase({
    title: 'Protect this group',
    message: 'Enter a passphrase. The group will be encrypted and require this passphrase to view. If you forget it, the data cannot be recovered.',
    confirm: true, submitLabel: 'Protect',
  });
  if (!pass) return;
  const items = state.bookmarks.filter(b => b.groupId === g.id);
  try {
    g.encrypted = await encryptBookmarksList(items, pass);
    state.bookmarks = state.bookmarks.filter(b => b.groupId !== g.id);
    await saveState(); renderGroups(); renderGrid();
    toast(`Group "${g.name}" is now locked`);
  } catch (e) { toast('Encryption failed', true); }
}

async function unlockGroup(g) {
  if (!g.encrypted) return true;
  if (_unlockedGroups.has(g.id)) return true;
  const pass = await promptPassphrase({ title: 'Unlock group', message: `Enter the passphrase for "${g.name}".` });
  if (!pass) return false;
  let items;
  try { items = await decryptBookmarksList(g.encrypted, pass); }
  catch (e) { toast('Wrong passphrase', true); return false; }
  // Push plaintext bookmarks back into memory. They stay out of persisted IDB because
  // saveState() re-encrypts unlocked groups before writing.
  state.bookmarks.push(...items);
  _unlockedGroups.set(g.id, pass);
  renderGroups(); renderGrid();
  toast(`Unlocked "${g.name}"`);
  return true;
}

// Re-encrypt an unlocked group back to ciphertext (in memory) and drop plaintext bookmarks.
async function lockGroupNow(g) {
  if (!_unlockedGroups.has(g.id)) return;
  const pass = _unlockedGroups.get(g.id);
  const items = state.bookmarks.filter(b => b.groupId === g.id);
  g.encrypted = await encryptBookmarksList(items, pass);
  state.bookmarks = state.bookmarks.filter(b => b.groupId !== g.id);
  _unlockedGroups.delete(g.id);
  await saveState(); renderGroups(); renderGrid();
}

async function removeGroupProtection(g) {
  if (!g.encrypted) return;
  const ok = await unlockGroup(g);
  if (!ok) return;
  // After unlockGroup, bookmarks are in state.bookmarks plaintext, _unlockedGroups has the pass.
  g.encrypted = null;
  _unlockedGroups.delete(g.id);
  await saveState(); renderGroups(); renderGrid();
  toast(`Protection removed from "${g.name}"`);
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

/* ---------------- Widgets (pluggable) ---------------- */
// Registry: each widget knows how to render itself + what settings it accepts.
// To add a new widget, register it here and it shows up in the "Add widget" picker.
const WIDGET_REGISTRY = {
  clock: {
    label: 'Clock & date',
    defaultOpts: { showSeconds: true },
    settings: [{ key: 'showSeconds', label: 'Show seconds', type: 'bool' }],
    refresh: 1000,
    render(el, opts) {
      const now = new Date();
      const timeFmt = { hour: '2-digit', minute: '2-digit' };
      if (opts.showSeconds) timeFmt.second = '2-digit';
      const time = new Intl.DateTimeFormat(undefined, timeFmt).format(now);
      const date = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' }).format(now);
      el.innerHTML = `<div class="w-clock">${escapeHtml(time)}</div><div class="w-date">${escapeHtml(date)}</div>`;
    },
  },
  greeting: {
    label: 'Greeting',
    defaultOpts: { name: '' },
    settings: [{ key: 'name', label: 'Your name', type: 'text', placeholder: 'optional' }],
    refresh: 60000,
    render(el, opts) {
      const hr = new Date().getHours();
      const part = hr < 5 ? 'Good night' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
      const name = (opts.name || '').trim();
      el.innerHTML = `<div class="w-greeting">${escapeHtml(part)}${name ? ', ' + escapeHtml(name) : ''}</div>`;
    },
  },
  weather: {
    label: 'Weather',
    defaultOpts: { city: '', useFahrenheit: false },
    settings: [
      { key: 'city', label: 'City (empty = auto by location)', type: 'text', placeholder: 'Berlin' },
      { key: 'useFahrenheit', label: 'Use °F instead of °C', type: 'bool' },
    ],
    refresh: 600000, // 10 min
    render(el, opts) { renderWeather(el, opts); },
  },
};

const _weatherCache = new Map(); // key=(city||'__auto') → { ts, data }
function weatherCodeLabel(code) {
  // Simplified WMO weather codes.
  if (code === 0) return '☀ Clear';
  if (code <= 3) return '⛅ Partly cloudy';
  if (code <= 48) return '☁ Cloudy';
  if (code <= 57) return '🌫 Foggy';
  if (code <= 67) return '🌧 Rain';
  if (code <= 77) return '🌨 Snow';
  if (code <= 82) return '🌦 Showers';
  if (code <= 86) return '🌨 Snow showers';
  return '⛈ Thunderstorm';
}
async function fetchWeather(opts) {
  const key = (opts.city || '').trim() || '__auto';
  const now = Date.now();
  const cached = _weatherCache.get(key);
  if (cached && now - cached.ts < 600000) return cached.data;

  let lat, lon, locName;
  if (key === '__auto') {
    const pos = await new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(new Error('No geolocation'));
      navigator.geolocation.getCurrentPosition(res, rej, { timeout: 8000, maximumAge: 600000 });
    });
    lat = pos.coords.latitude; lon = pos.coords.longitude; locName = 'Your location';
  } else {
    const geo = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(key)}&count=1`).then(r => r.json());
    if (!geo.results || !geo.results[0]) throw new Error('Unknown city');
    const g = geo.results[0];
    lat = g.latitude; lon = g.longitude;
    locName = g.name + (g.country_code ? ', ' + g.country_code : '');
  }
  const unit = opts.useFahrenheit ? 'fahrenheit' : 'celsius';
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&temperature_unit=${unit}`).then(r => r.json());
  if (!r.current) throw new Error('No data');
  const data = {
    temp: r.current.temperature_2m,
    condition: weatherCodeLabel(r.current.weather_code),
    location: locName,
    unit: opts.useFahrenheit ? '°F' : '°C',
  };
  _weatherCache.set(key, { ts: now, data });
  return data;
}
async function renderWeather(el, opts) {
  // Avoid an empty flash if we already rendered before.
  if (!el.querySelector('.w-weather')) el.innerHTML = '<div class="w-weather loading">…</div>';
  try {
    const d = await fetchWeather(opts);
    el.innerHTML = `
      <div class="w-weather">
        <span class="ww-temp">${Math.round(d.temp)}${d.unit}</span>
        <span class="ww-cond">${escapeHtml(d.condition)}</span>
        <span class="ww-loc">${escapeHtml(d.location)}</span>
      </div>`;
  } catch (e) {
    const hint = (opts.city || '').trim() ? 'Couldn’t reach the weather service.' : 'Set a city in widget settings, or allow location access.';
    el.innerHTML = `<div class="w-weather error">Weather unavailable. <span class="ww-hint">${escapeHtml(hint)}</span></div>`;
  }
}

let _widgetTimers = [];
function renderWidgets() {
  const el = $('#widgets');
  if (!el) return;
  for (const t of _widgetTimers) clearInterval(t);
  _widgetTimers = [];
  const installed = Array.isArray(state.settings.widgets) ? state.settings.widgets : [];
  if (!installed.length) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  el.innerHTML = '';
  for (const w of installed) {
    const spec = WIDGET_REGISTRY[w.id];
    if (!spec) continue;
    const slot = document.createElement('div');
    slot.className = 'w-slot w-' + w.id;
    el.appendChild(slot);
    const opts = Object.assign({}, spec.defaultOpts, w.opts || {});
    const doRender = () => spec.render(slot, opts);
    doRender();
    if (spec.refresh) _widgetTimers.push(setInterval(doRender, spec.refresh));
  }
}

// Migrate the old `{ clock, greeting, name }` object form to the new array form.
function normalizeWidgets(w) {
  if (Array.isArray(w)) return w;
  if (w && typeof w === 'object') {
    const arr = [];
    if (w.clock) arr.push({ id: 'clock', opts: { showSeconds: true } });
    if (w.greeting) arr.push({ id: 'greeting', opts: { name: w.name || '' } });
    return arr;
  }
  return [{ id: 'clock', opts: { showSeconds: true } }, { id: 'greeting', opts: { name: '' } }];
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
// Style preset (Soft/Sharp/Glass) — overrides radius/blur/shadow tokens via class.
function applyStyle() {
  const s = state.settings.style || 'soft';
  const root = document.documentElement.classList;
  root.toggle('style-sharp', s === 'sharp');
  root.toggle('style-glass', s === 'glass');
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

// Build the searchable item list for the command palette.
function buildPaletteItems() {
  const items = [];
  // Actions
  const acts = [
    ['Add bookmark', '＋', () => openBookmarkModal(null)],
    ['Bulk add bookmarks…', '∷', openBulkAddModal],
    ['Import browser bookmarks…', '⇪', openChromeBookmarksImport],
    ['New group', '⊞', openNewGroupModal],
    ['Group settings', '✎', openGroupSettingsModal],
    ['App settings', '⚙', openSettingsModal],
    ['Export…', '↓', openExportModal],
    ['Import…', '↑', openImportModal],
    [state.settings.locked ? 'Unlock layout' : 'Lock layout', '🔒', toggleLocked],
    [state.settings.uiHidden ? 'Show UI' : 'Hide UI', '◐', toggleUiHidden],
    ['Show shortcuts', '?', openShortcutsModal],
  ];
  for (const [label, icon, action] of acts) items.push({ kind: 'action', label, hint: '', icon, action });
  // Bookmarks
  for (const b of state.bookmarks) {
    const g = state.groups.find(x => x.id === b.groupId);
    items.push({
      kind: 'bookmark',
      label: b.title || hostOf(b.url) || b.url,
      hint: (g ? g.name + ' · ' : '') + (b.url || ''),
      icon: '★',
      bm: b,
      action: () => openBookmark(b),
    });
  }
  return items;
}
function scorePaletteItem(it, q) {
  if (!q) return it.kind === 'action' ? 5 : 1;
  const lq = q.toLowerCase();
  const label = it.label.toLowerCase();
  const hint = (it.hint || '').toLowerCase();
  const tags = it.bm ? (it.bm.tags || []).join(' ').toLowerCase() : '';
  if (label.startsWith(lq)) return 1000;
  if (label.includes(lq)) return 100;
  if (hint.includes(lq)) return 50;
  if (tags.includes(lq)) return 30;
  return 0;
}
function openCommandPalette() {
  openModal((modal, close) => {
    modal.classList.add('cmd-modal');
    const inp = document.createElement('input');
    inp.type = 'text'; inp.placeholder = 'Type to search bookmarks or run a command…';
    inp.className = 'cmd-input'; inp.autocomplete = 'off'; inp.spellcheck = false;
    modal.appendChild(inp);
    const listEl = document.createElement('div'); listEl.className = 'cmd-list';
    modal.appendChild(listEl);

    const all = buildPaletteItems();
    let filtered = [];
    let idx = 0;

    const renderList = () => {
      const q = inp.value.trim();
      filtered = all
        .map(it => ({ it, s: scorePaletteItem(it, q) }))
        .filter(x => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, 30)
        .map(x => x.it);
      idx = 0;
      if (!filtered.length) { listEl.innerHTML = '<div class="cmd-empty">No matches</div>'; return; }
      listEl.innerHTML = filtered.map((it, i) => `
        <div class="cmd-item${i === 0 ? ' active' : ''}" data-i="${i}">
          <span class="cmd-kind">${escapeHtml(it.icon || '·')}</span>
          <div class="cmd-text">
            <div class="cmd-label">${escapeHtml(it.label)}</div>
            ${it.hint ? `<div class="cmd-hint">${escapeHtml(it.hint)}</div>` : ''}
          </div>
        </div>`).join('');
    };

    const setIdx = (next) => {
      if (!filtered.length) return;
      idx = (next + filtered.length) % filtered.length;
      listEl.querySelectorAll('.cmd-item').forEach((el, i) => el.classList.toggle('active', i === idx));
      const cur = listEl.querySelector('.cmd-item.active');
      if (cur) cur.scrollIntoView({ block: 'nearest' });
    };
    const fire = () => {
      const it = filtered[idx];
      if (!it) return;
      close();
      setTimeout(() => it.action(), 0); // let the close finish before opening another modal
    };

    inp.addEventListener('input', renderList);
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setIdx(idx + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx(idx - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); fire(); }
    });
    listEl.addEventListener('click', (e) => {
      const row = e.target.closest('.cmd-item');
      if (!row) return;
      idx = +row.dataset.i; fire();
    });
    listEl.addEventListener('mousemove', (e) => {
      const row = e.target.closest('.cmd-item');
      if (row && +row.dataset.i !== idx) setIdx(+row.dataset.i);
    });

    renderList();
  });
}

// Import from the browser's bookmarks tree (chrome.bookmarks). One-shot wizard:
// browse the folder tree, optionally include subfolders, creates a new Nova Dial group.
async function openChromeBookmarksImport() {
  if (typeof chrome === 'undefined' || !chrome.bookmarks || !chrome.bookmarks.getTree) {
    toast('Browser bookmarks API not available', true); return;
  }
  let tree;
  try { tree = await new Promise((res, rej) => chrome.bookmarks.getTree(t => chrome.runtime.lastError ? rej(chrome.runtime.lastError) : res(t))); }
  catch (e) { toast('Failed to read bookmarks: ' + (e.message || e), true); return; }

  openModal((modal, close) => {
    modal.classList.add('bm-import-modal');
    const h = document.createElement('h2'); h.textContent = 'Import from browser bookmarks'; modal.appendChild(h);
    const hint = document.createElement('p'); hint.className = 'hint'; hint.style.fontSize = '14px';
    hint.textContent = 'Pick a folder to turn into a Nova Dial group. Bookmarks inside it are imported as is.';
    modal.appendChild(hint);

    const treeEl = document.createElement('div'); treeEl.className = 'bm-tree';
    modal.appendChild(treeEl);

    let selectedNode = null;
    const renderNode = (node, depth) => {
      if (node.url) return; // skip URL leaves in folder picker
      if (depth >= 0) { // skip the synthetic root
        const row = document.createElement('div'); row.className = 'bm-folder';
        row.style.paddingLeft = (depth * 14 + 10) + 'px';
        const direct = (node.children || []).filter(c => c.url).length;
        row.innerHTML = `<span class="bmf-name">${escapeHtml(node.title || '(root)')}</span><span class="bmf-count">${direct}</span>`;
        row.addEventListener('click', () => {
          selectedNode = node;
          treeEl.querySelectorAll('.bm-folder.selected').forEach(e => e.classList.remove('selected'));
          row.classList.add('selected');
        });
        treeEl.appendChild(row);
      }
      for (const c of (node.children || [])) renderNode(c, depth + 1);
    };
    // tree[0] is a synthetic root whose children are named root folders ("Bookmarks bar" etc.)
    renderNode(tree[0], -1);

    const subRow = document.createElement('div'); subRow.className = 'toggle-row';
    subRow.append(Object.assign(document.createElement('div'), { innerHTML: '<div class="t-label">Include subfolders</div><div class="t-sub">Also import bookmarks from nested folders</div>' }));
    const subSw = document.createElement('label'); subSw.className = 'switch';
    const subCb = document.createElement('input'); subCb.type = 'checkbox';
    subSw.append(subCb, Object.assign(document.createElement('span'), { className: 'slider' }));
    subRow.append(subSw); modal.appendChild(subRow);

    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Cancel', 'btn', close));
    actions.appendChild(btn('Import', 'btn btn-primary', async () => {
      if (!selectedNode) { toast('Pick a folder first', true); return; }
      const urls = [];
      const collect = (node) => {
        for (const c of (node.children || [])) {
          if (c.url) urls.push({ url: c.url, title: c.title || hostOf(c.url) || c.url });
          else if (subCb.checked) collect(c);
        }
      };
      collect(selectedNode);
      if (!urls.length) { toast('No bookmarks in that folder', true); return; }
      const newG = { id: genId(), name: selectedNode.title || 'Imported' };
      state.groups.push(newG);
      let order = 0;
      for (const u of urls) {
        state.bookmarks.push({
          id: genId(), groupId: newG.id,
          title: u.title, url: u.url,
          iconType: 'auto', iconUrl: '', iconBlobId: null,
          iconFit: 'default', iconScale: 70,
          tags: [], notes: '', openIn: 'default',
          openCount: 0, lastOpenedAt: 0,
          order: order++,
        });
      }
      state.activeGroupId = newG.id;
      await saveState();
      close(); renderGroups(); renderGrid();
      toast(`Imported ${urls.length} bookmark(s) into "${newG.name}"`);
    }));
    modal.appendChild(actions);
  });
}

// Bulk add: paste a list of URLs, preview, optionally skip duplicates, create in batch.
function openBulkAddModal() {
  openModal((modal, close) => {
    modal.classList.add('bulk-add-modal');
    const h = document.createElement('h2'); h.textContent = 'Bulk add'; modal.appendChild(h);
    const hint = document.createElement('p'); hint.className = 'hint'; hint.style.fontSize = '14px';
    hint.textContent = 'Paste one URL per line. Preview shows what will be added.';
    modal.appendChild(hint);

    const ta = document.createElement('textarea');
    ta.className = 'textarea-input'; ta.rows = 6; ta.placeholder = 'https://example.com\nhttps://another.com';
    ta.spellcheck = false;
    modal.appendChild(ta);

    const previewWrap = document.createElement('div'); previewWrap.className = 'bulk-preview'; previewWrap.hidden = true;
    modal.appendChild(previewWrap);

    // Group select
    const groupOpts = state.groups.map(g => [g.id, g.name]);
    const groupSel = makeSelect(state.activeGroupId, groupOpts, () => {});
    const groupWrap = document.createElement('div'); groupWrap.className = 'field'; groupWrap.style.marginTop = '10px';
    const groupLbl = document.createElement('label'); groupLbl.textContent = 'Add to group'; groupWrap.appendChild(groupLbl);
    groupWrap.appendChild(groupSel.wrap);
    modal.appendChild(groupWrap);

    // Skip duplicates toggle
    const dupRow = document.createElement('div'); dupRow.className = 'toggle-row';
    dupRow.append(Object.assign(document.createElement('div'), { innerHTML: '<div class="t-label">Skip duplicates</div><div class="t-sub">Don\'t add URLs that already exist</div>' }));
    const dupSw = document.createElement('label'); dupSw.className = 'switch';
    const dupCb = document.createElement('input'); dupCb.type = 'checkbox'; dupCb.checked = true;
    dupSw.append(dupCb, Object.assign(document.createElement('span'), { className: 'slider' }));
    dupRow.append(dupSw); modal.appendChild(dupRow);

    let parsed = []; // [{ url, isDup, checked }]
    const reparse = () => {
      const lines = ta.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      parsed = lines.map(line => {
        let u = line;
        if (!/^[a-z]+:\/\//i.test(u)) u = 'https://' + u;
        const dup = findDuplicates(u, null).length > 0;
        return { url: u, isDup: dup, checked: !dup || !dupCb.checked };
      });
      renderPreview();
    };
    const renderPreview = () => {
      if (!parsed.length) { previewWrap.hidden = true; previewWrap.innerHTML = ''; return; }
      previewWrap.hidden = false;
      previewWrap.innerHTML = parsed.map((p, i) => {
        const host = hostOf(p.url) || p.url;
        const fav = host ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32` : '';
        return `
          <label class="bulk-row${p.isDup && dupCb.checked ? ' dup' : ''}">
            <input type="checkbox" data-i="${i}" ${p.checked ? 'checked' : ''} ${p.isDup && dupCb.checked ? 'disabled' : ''}/>
            ${fav ? `<img src="${escapeHtml(fav)}" alt="" />` : '<span class="no-fav"></span>'}
            <span class="bulk-url">${escapeHtml(p.url)}</span>
            ${p.isDup ? '<span class="bulk-dup-flag">duplicate</span>' : ''}
          </label>`;
      }).join('');
    };
    previewWrap.addEventListener('change', (e) => {
      const cb = e.target.closest('input[type="checkbox"]');
      if (!cb) return;
      const i = +cb.dataset.i;
      if (!isNaN(i) && parsed[i]) parsed[i].checked = cb.checked;
    });
    ta.addEventListener('input', reparse);
    dupCb.addEventListener('change', reparse);

    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Cancel', 'btn', close));
    actions.appendChild(btn('Add', 'btn btn-primary', async () => {
      const targetGid = groupSel.value;
      const toAdd = parsed.filter(p => p.checked && !(p.isDup && dupCb.checked));
      if (!toAdd.length) { toast('Nothing to add', true); return; }
      let order = state.bookmarks.filter(b => b.groupId === targetGid).length;
      for (const p of toAdd) {
        state.bookmarks.push({
          id: genId(), groupId: targetGid,
          title: hostOf(p.url) || p.url, url: p.url,
          iconType: 'auto', iconUrl: '', iconBlobId: null,
          iconFit: 'default', iconScale: 70,
          tags: [], notes: '', openIn: 'default',
          openCount: 0, lastOpenedAt: 0,
          order: order++,
        });
      }
      await saveState();
      close(); renderGroups(); renderGrid();
      toast(`Added ${toAdd.length} bookmark(s)`);
    }));
    modal.appendChild(actions);

    setTimeout(() => ta.focus(), 30);
  });
}

// Keyboard shortcuts cheatsheet (opened by pressing `?`).
function openShortcutsModal() {
  openModal((modal, close) => {
    const h = document.createElement('h2'); h.textContent = 'Keyboard shortcuts'; modal.appendChild(h);
    const rows = [
      ['k', 'Command palette'],
      ['/', 'Focus search'],
      ['Enter (in search)', 'Open first match · URL · Google'],
      ['1 – 9', 'Switch to group N'],
      ['n', 'Add bookmark'],
      ['g', 'Group settings'],
      ['?', 'Show this list'],
      ['Esc', 'Clear selection · close popup'],
      ['Ctrl / Cmd + click card', 'Toggle selection'],
      ['Double-click empty space', 'Toggle zen (UI hidden)'],
      ['Right-click empty space', 'Quick actions menu'],
      ['Double-click group tab', 'Rename inline'],
      ['Drop a browser tab', 'Add as bookmark'],
    ];
    const ul = document.createElement('ul');
    ul.className = 'shortcuts-list';
    for (const [k, d] of rows) {
      const li = document.createElement('li');
      li.innerHTML = `<kbd>${escapeHtml(k)}</kbd><span>${escapeHtml(d)}</span>`;
      ul.appendChild(li);
    }
    modal.appendChild(ul);
    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Close', 'btn btn-primary', close));
    modal.appendChild(actions);
  });
}

// "URL already exists" dialog. `matches` is the non-empty array returned by
// findDuplicates(). Resolves to 'save', 'show', or 'cancel'.
function openDuplicateDialog(matches) {
  return new Promise(resolve => {
    openModal((modal, close) => {
      const h = document.createElement('h2'); h.textContent = 'Duplicate URL'; modal.appendChild(h);

      // Build the explanatory line: name up to 2 distinct groups, "and N more" for the rest.
      const groupNames = [];
      const seen = new Set();
      for (const m of matches) {
        const g = state.groups.find(x => x.id === m.groupId);
        const name = g ? g.name : '(unknown group)';
        if (!seen.has(name)) { seen.add(name); groupNames.push(name); }
      }
      const shown = groupNames.slice(0, 2).map(n => `“${escapeHtml(n)}”`).join(' and ');
      const extra = groupNames.length > 2 ? ` and ${groupNames.length - 2} more` : '';
      const p = document.createElement('p'); p.className = 'hint'; p.style.fontSize = '14px';
      p.innerHTML = `This URL is already in ${shown}${extra}.`;
      modal.appendChild(p);

      let settled = false;
      const finish = (v) => { if (settled) return; settled = true; close(); resolve(v); };

      const actions = document.createElement('div'); actions.className = 'modal-actions';
      actions.appendChild(btn('Cancel', 'btn', () => finish('cancel')));
      actions.appendChild(btn('Show existing', 'btn', () => finish('show')));
      actions.appendChild(btn('Save anyway', 'btn btn-primary', () => finish('save')));
      modal.appendChild(actions);

      // If the user dismisses the modal (Esc / backdrop click) treat it as Cancel.
      const root = $('#modal-root');
      const obs = new MutationObserver(() => {
        if (!modal.isConnected) { obs.disconnect(); finish('cancel'); }
      });
      obs.observe(root, { childList: true, subtree: true });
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
function openBookmarkModal(existing, prefill) {
  openModal((modal, close) => {
    const editing = !!existing;
    const pre = (!editing && prefill) ? prefill : null;
    const draft = {
      title: existing ? existing.title : (pre && pre.title) || '',
      url: existing ? existing.url : (pre && pre.url) || '',
      iconType: existing ? existing.iconType : 'auto',
      iconUrl: existing ? existing.iconUrl : '',
      iconBlobId: existing ? existing.iconBlobId : null,
      iconFit: existing ? (existing.iconFit || 'default') : 'default',
      iconScale: existing ? (existing.iconScale || 70) : 70,
      tags: existing && Array.isArray(existing.tags) ? existing.tags.join(', ') : '',
      notes: existing ? (existing.notes || '') : '',
      openIn: existing ? (existing.openIn || 'default') : 'default',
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

    // Per-bookmark "Open in" override.
    const openWrap = document.createElement('div'); openWrap.className = 'field';
    const openLbl = document.createElement('label'); openLbl.textContent = 'Open in'; openWrap.appendChild(openLbl);
    const openSel = makeSelect(draft.openIn, [
      ['default', 'Default (use app setting)'],
      ['new-tab', 'New tab'],
      ['current', 'Current tab'],
      ['new-window', 'New window'],
      ['incognito', 'Incognito window'],
    ], (v) => { draft.openIn = v; });
    openWrap.appendChild(openSel.wrap);
    modal.appendChild(openWrap);

    // actions
    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Cancel', 'btn', () => { if (draft.pendingUrl) URL.revokeObjectURL(draft.pendingUrl); close(); }));
    const save = btn(editing ? 'Save' : 'Add', 'btn btn-primary', async () => {
      const title = titleF.input.value.trim();
      let url = urlF.input.value.trim();
      if (!url) { toast('URL is required', true); return; }
      if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
      if (draft.iconType === 'url' && isExternalBlob(draft.iconUrl)) { toast('Icon link is a temporary blob: URL from another site and won’t load — use Upload instead', true); return; }

      // Duplicate check (cross-group, ignores the bookmark being edited).
      const dups = findDuplicates(url, existing ? existing.id : null);
      if (dups.length) {
        const choice = await openDuplicateDialog(dups);
        if (choice === 'cancel') return;
        if (choice === 'show') {
          if (draft.pendingUrl) URL.revokeObjectURL(draft.pendingUrl);
          close();
          const target = dups[0];
          state.activeGroupId = target.groupId;
          await saveState();
          renderGroups(); renderGrid();
          queueHighlight(target.id);
          return;
        }
        // 'save' falls through to the existing save flow below.
      }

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
        existing.openIn = draft.openIn;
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
          openIn: draft.openIn,
          openCount: 0, lastOpenedAt: 0,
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

    // View mode (how cards inside this group are laid out)
    const viewWrap = document.createElement('div'); viewWrap.className = 'field';
    const viewLbl = document.createElement('label'); viewLbl.textContent = 'View mode'; viewWrap.appendChild(viewLbl);
    const viewSel = makeSelect(g.view || 'grid', [
      ['grid', 'Grid — default tiles'],
      ['list', 'List — horizontal rows'],
      ['posters', 'Posters — image-only, cover fit'],
    ], (v) => { g.view = v; });
    viewWrap.appendChild(viewSel.wrap);
    modal.appendChild(viewWrap);

    // Folder (optional grouping above tabs — empty = top level)
    const folderF = makeField('Folder (optional)', g.folder || '', 'text', 'e.g. Work');
    modal.appendChild(folderF.wrap);

    // Protection (passphrase-lock)
    const protLabel = document.createElement('div'); protLabel.className = 'section-label'; protLabel.textContent = 'Protection';
    modal.appendChild(protLabel);
    const protRow = document.createElement('div'); protRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center';
    if (!g.encrypted && !isGroupUnlockedInMemory(g)) {
      const sub = document.createElement('div'); sub.className = 'hint'; sub.style.flex = '1';
      sub.textContent = 'Encrypt this group with a passphrase. Forgetting the passphrase means losing the data.';
      protRow.append(sub, btn('Protect…', 'btn', async () => { close(); await protectGroup(g); }));
    } else if (isGroupUnlockedInMemory(g)) {
      const sub = document.createElement('div'); sub.className = 'hint'; sub.style.flex = '1';
      sub.textContent = 'Group is unlocked this session. It re-locks automatically when the tab is hidden.';
      protRow.append(sub,
        btn('Lock now', 'btn', async () => { close(); await lockGroupNow(g); }),
        btn('Remove protection', 'btn btn-danger', async () => { close(); await removeGroupProtection(g); })
      );
    } else { // locked
      const sub = document.createElement('div'); sub.className = 'hint'; sub.style.flex = '1';
      sub.textContent = 'Group is locked. Unlock to view its bookmarks.';
      protRow.append(sub, btn('Unlock', 'btn btn-primary', async () => { close(); await unlockGroup(g); }));
    }
    modal.appendChild(protRow);

    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Close', 'btn', close));
    actions.appendChild(btn('Save', 'btn btn-primary', async () => {
      const name = f.input.value.trim();
      if (!name) { toast('Name is required', true); return; }
      g.name = name;
      g.icon = emojiF.input.value.trim();
      g.color = validHex(pickedColor) ? pickedColor : '';
      g.view = viewSel.value;
      g.folder = folderF.input.value.trim();
      await saveState(); renderGroups(); renderGrid();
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

    // Style preset (changes radii, blur, and shadow language across the whole UI).
    const styleWrap = document.createElement('div'); styleWrap.className = 'field';
    const styleLbl = document.createElement('label'); styleLbl.textContent = 'Style'; styleWrap.appendChild(styleLbl);
    const styleSel = makeSelect(state.settings.style || 'soft', [['soft', 'Soft — rounded glass'], ['sharp', 'Sharp — minimal radii'], ['glass', 'Glass — heavier blur & curves']], async (v) => {
      state.settings.style = v; applyStyle(); await saveState();
    });
    styleWrap.appendChild(styleSel.wrap);
    modal.appendChild(styleWrap);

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

    // Show tag chips under card titles.
    const tagRow = document.createElement('div'); tagRow.className = 'toggle-row'; tagRow.style.marginTop = '6px';
    tagRow.append(Object.assign(document.createElement('div'), { innerHTML: '<div class="t-label">Show tags on cards</div><div class="t-sub">Small accent chips under the title</div>' }));
    const tagSw = document.createElement('label'); tagSw.className = 'switch';
    const tagCb = document.createElement('input'); tagCb.type = 'checkbox'; tagCb.checked = !!state.settings.showTagsOnCards;
    tagSw.append(tagCb, Object.assign(document.createElement('span'), { className: 'slider' }));
    tagCb.addEventListener('change', async () => { state.settings.showTagsOnCards = tagCb.checked; await saveState(); renderGrid(); });
    tagRow.append(tagSw); modal.appendChild(tagRow);

    // Smart-groups toggle (virtual Frequent / Today tabs derived from open stats).
    const smartRow = document.createElement('div'); smartRow.className = 'toggle-row';
    smartRow.append(Object.assign(document.createElement('div'), { innerHTML: '<div class="t-label">Show smart groups</div><div class="t-sub">Adds Frequent and Today tabs from open stats</div>' }));
    const smartSw = document.createElement('label'); smartSw.className = 'switch';
    const smartCb = document.createElement('input'); smartCb.type = 'checkbox'; smartCb.checked = !!state.settings.showSmartGroups;
    smartSw.append(smartCb, Object.assign(document.createElement('span'), { className: 'slider' }));
    smartCb.addEventListener('change', async () => { state.settings.showSmartGroups = smartCb.checked; await saveState(); renderGroups(); renderGrid(); });
    smartRow.append(smartSw); modal.appendChild(smartRow);

    // ---- Widgets (pluggable list) ----
    modal.appendChild(Object.assign(document.createElement('div'), { className: 'divider' }));
    modal.appendChild(Object.assign(document.createElement('div'), { className: 'section-label', textContent: 'Widgets' }));
    const widgetsContainer = document.createElement('div'); widgetsContainer.className = 'widgets-config';
    modal.appendChild(widgetsContainer);
    const rebuildWidgetsUi = () => {
      widgetsContainer.innerHTML = '';
      const installed = state.settings.widgets;
      installed.forEach((w, i) => {
        const spec = WIDGET_REGISTRY[w.id];
        if (!spec) return;
        const row = document.createElement('div'); row.className = 'widget-row';
        const head = document.createElement('div'); head.className = 'wr-head';
        head.innerHTML = `<span class="wr-label">${escapeHtml(spec.label)}</span>`;
        const actions = document.createElement('div'); actions.className = 'wr-actions';
        const mkBtn = (txt, disabled, onClick, cls) => {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'wr-btn' + (cls ? ' ' + cls : '');
          b.textContent = txt; b.disabled = disabled;
          b.addEventListener('click', onClick);
          return b;
        };
        actions.appendChild(mkBtn('↑', i === 0, async () => { [installed[i - 1], installed[i]] = [installed[i], installed[i - 1]]; await saveState(); renderWidgets(); rebuildWidgetsUi(); }));
        actions.appendChild(mkBtn('↓', i === installed.length - 1, async () => { [installed[i + 1], installed[i]] = [installed[i], installed[i + 1]]; await saveState(); renderWidgets(); rebuildWidgetsUi(); }));
        actions.appendChild(mkBtn('✕', false, async () => { installed.splice(i, 1); await saveState(); renderWidgets(); rebuildWidgetsUi(); }, 'danger'));
        head.appendChild(actions);
        row.appendChild(head);
        // Inline settings inputs
        for (const s of (spec.settings || [])) {
          w.opts = w.opts || {};
          const cur = (s.key in w.opts) ? w.opts[s.key] : (spec.defaultOpts || {})[s.key];
          if (s.type === 'bool') {
            const tr = document.createElement('div'); tr.className = 'toggle-row';
            tr.append(Object.assign(document.createElement('div'), { innerHTML: `<div class="t-label">${escapeHtml(s.label)}</div>` }));
            const sw = document.createElement('label'); sw.className = 'switch';
            const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!cur;
            sw.append(cb, Object.assign(document.createElement('span'), { className: 'slider' }));
            cb.addEventListener('change', async () => { w.opts[s.key] = cb.checked; await saveState(); renderWidgets(); });
            tr.append(sw); row.appendChild(tr);
          } else {
            const f = makeField(s.label, cur || '', 'text', s.placeholder || '');
            f.input.addEventListener('input', () => { w.opts[s.key] = f.input.value; renderWidgets(); });
            f.input.addEventListener('change', () => saveState());
            row.appendChild(f.wrap);
          }
        }
        widgetsContainer.appendChild(row);
      });
      // Add-widget button
      const installedIds = new Set(installed.map(w => w.id));
      const available = Object.entries(WIDGET_REGISTRY).filter(([id]) => !installedIds.has(id));
      if (available.length) {
        const addBtn = document.createElement('button'); addBtn.type = 'button'; addBtn.className = 'btn btn-block wr-add';
        addBtn.textContent = '+ Add widget';
        addBtn.addEventListener('click', () => {
          const items = available.map(([id, spec]) => ({
            label: spec.label,
            onClick: async () => {
              installed.push({ id, opts: Object.assign({}, spec.defaultOpts || {}) });
              await saveState(); renderWidgets(); rebuildWidgetsUi();
            },
          }));
          const r = addBtn.getBoundingClientRect();
          openContextMenu(r.left, r.bottom + 4, items);
        });
        widgetsContainer.appendChild(addBtn);
      }
    };
    rebuildWidgetsUi();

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
// Encode a Blob to a data:URL via FileReader.
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error || new Error('FileReader failed'));
    fr.readAsDataURL(blob);
  });
}
// Decode a data:URL into a Blob.
async function dataUrlToBlob(url) {
  const r = await fetch(url);
  return await r.blob();
}
// Remove every uploaded blob (used before importing a backup that ships blobs).
async function clearAllBlobs() {
  const entries = await idbGetAllEntries(STORE_BLOBS);
  for (const [id] of entries) {
    const u = blobUrls.get(id);
    if (u) URL.revokeObjectURL(u);
    blobUrls.delete(id);
    try { await idbDelete(STORE_BLOBS, id); } catch { /* ignore */ }
  }
}

// Estimate the file size we'd produce. Used to warn the user before exporting big blobs.
async function estimateBlobBytes() {
  const entries = await idbGetAllEntries(STORE_BLOBS);
  let total = 0;
  for (const [, b] of entries) if (b instanceof Blob) total += b.size;
  // base64 is ~4/3 of the raw blob, plus JSON overhead. Round generously.
  return Math.ceil(total * 1.4);
}
function humanBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}

async function downloadBackup(includeBlobs) {
  // Re-encrypt unlocked groups before exporting so plaintext doesn't leave the device.
  let groups = state.groups, bookmarks = state.bookmarks;
  if (_unlockedGroups && _unlockedGroups.size) {
    groups = JSON.parse(JSON.stringify(state.groups));
    bookmarks = state.bookmarks.slice();
    for (const [gid, pass] of _unlockedGroups) {
      const items = bookmarks.filter(b => b.groupId === gid);
      const g = groups.find(x => x.id === gid);
      if (g) g.encrypted = await encryptBookmarksList(items, pass);
      bookmarks = bookmarks.filter(b => b.groupId !== gid);
    }
  }
  const payload = {
    app: 'nova-dial', version: 1, exportedAt: new Date().toISOString(),
    groups, activeGroupId: state.activeGroupId,
    bookmarks,
    settings: state.settings,
  };
  if (includeBlobs) {
    const entries = await idbGetAllEntries(STORE_BLOBS);
    const map = {};
    for (const [id, b] of entries) if (b instanceof Blob) map[id] = await blobToDataUrl(b);
    payload.blobs = map;
  } else if (state.settings.background.type === 'upload' || state.bookmarks.some(b => b.iconType === 'upload' && b.iconBlobId)) {
    payload.note = 'Locally uploaded images are NOT included in this export.';
  }
  const json = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(json);
  a.download = `nova-dial-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(includeBlobs ? 'Exported with images' : 'Exported backup');
}

function openExportModal() {
  openModal(async (modal, close) => {
    const h = document.createElement('h2'); h.textContent = 'Export data'; modal.appendChild(h);
    const p = document.createElement('p'); p.className = 'hint';
    p.textContent = 'Saves a JSON backup with your groups, bookmarks and settings.';
    modal.appendChild(p);

    // "Include images" toggle row.
    const row = document.createElement('div'); row.className = 'toggle-row';
    const left = document.createElement('div');
    left.innerHTML = `<div class="t-label">Include uploaded images</div><div class="t-sub" id="exp-size-hint">Embeds local images as base64 (file gets bigger).</div>`;
    const sw = document.createElement('label'); sw.className = 'switch';
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = false;
    sw.append(cb, Object.assign(document.createElement('span'), { className: 'slider' }));
    row.append(left, sw);
    modal.appendChild(row);

    // Size hint
    try {
      const est = await estimateBlobBytes();
      const sub = modal.querySelector('#exp-size-hint');
      if (sub) sub.textContent = `Embeds local images as base64. Estimated extra size: ~${humanBytes(est)}.`;
    } catch { /* ignore */ }

    const actions = document.createElement('div'); actions.className = 'modal-actions';
    actions.appendChild(btn('Cancel', 'btn', close));
    actions.appendChild(btn('Download', 'btn btn-primary', async () => { close(); await downloadBackup(cb.checked); }));
    modal.appendChild(actions);
  });
}

function openImportModal() {
  openModal((modal, close) => {
    const h = document.createElement('h2'); h.textContent = 'Import data'; modal.appendChild(h);
    const p = document.createElement('p'); p.className = 'hint';
    p.textContent = 'Choose a Nova Dial backup (.json). This replaces your current groups, bookmarks and settings. If the backup contains embedded images, they replace your local ones; otherwise existing local images stay as-is.';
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
        state.bookmarks = data.bookmarks.map((b, i) => Object.assign({ order: i, iconType: 'auto', iconUrl: '', iconBlobId: null, iconFit: 'default', iconScale: 70, tags: [], notes: '', pinned: false, openIn: 'default', openCount: 0, lastOpenedAt: 0 }, b));
        state.settings = Object.assign({ openInNewTab: true, tileSize: 'medium', tileSizeCustom: 136, uiHidden: false, locked: false, themeMode: 'dark', style: 'soft', defaultIconFit: 'logo', showTagsOnCards: false, showSmartGroups: true, background: { type: 'default', url: '', blobId: null } }, data.settings || {});
        state.settings.theme = Object.assign({}, DEFAULT_THEME, state.settings.theme);
        state.settings.layout = Object.assign({}, DEFAULT_LAYOUT, state.settings.layout);
        state.settings.background = Object.assign({}, DEFAULT_BG, state.settings.background);
        state.settings.widgets = normalizeWidgets(state.settings.widgets);
        state.activeGroupId = (data.activeGroupId && state.groups.some(g => g.id === data.activeGroupId)) ? data.activeGroupId : state.groups[0].id;

        // Restore embedded blobs (replaces local blob store entirely so the ids match the imported state).
        if (data.blobs && typeof data.blobs === 'object') {
          await clearAllBlobs();
          for (const [id, dataUrl] of Object.entries(data.blobs)) {
            if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) continue;
            try {
              const blob = await dataUrlToBlob(dataUrl);
              await idbPut(STORE_BLOBS, id, blob);
              blobUrls.set(id, URL.createObjectURL(blob));
            } catch { /* skip bad entries */ }
          }
        }

        await saveState();
        close(); applyTheme(); applyStyle(); applyLayout(); renderWidgets(); renderGroups(); renderGrid(); applyBackground();
        toast(data.blobs ? 'Import complete (with images)' : 'Import complete');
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

/* ---------------- Card tooltip ---------------- */
// Themed hover/focus tooltip with title, URL, notes, tag chips. Replaces the native
// `title` attribute so the content can be styled, multiline, and richer.
function setupCardTooltip() {
  const tt = $('#card-tooltip');
  if (!tt) return;
  let showTimer = null, currentCard = null;

  const hide = () => {
    if (showTimer) { clearTimeout(showTimer); showTimer = null; }
    tt.removeAttribute('data-show');
    tt.hidden = true;
    currentCard = null;
  };

  const render = (bm) => {
    const tags = (bm.tags || []).filter(Boolean);
    const notes = (bm.notes || '').trim();
    const parts = [
      `<div class="tt-title">${escapeHtml(bm.title || hostOf(bm.url) || bm.url)}</div>`,
      `<div class="tt-url">${escapeHtml(bm.url)}</div>`,
    ];
    if (notes) parts.push(`<div class="tt-notes">${escapeHtml(notes)}</div>`);
    if (tags.length) {
      parts.push(`<div class="tt-tags">${tags.map(t => `<span class="tt-tag">${escapeHtml(t)}</span>`).join('')}</div>`);
    }
    tt.innerHTML = parts.join('');
  };

  const position = (card) => {
    // Position above the card; flip below if not enough room.
    tt.hidden = false;          // measure
    tt.style.left = '0px'; tt.style.top = '0px';
    const cr = card.getBoundingClientRect();
    const tr = tt.getBoundingClientRect();
    const gap = 8;
    let top = cr.top - tr.height - gap;
    if (top < 8) top = cr.bottom + gap;
    let left = cr.left + (cr.width - tr.width) / 2;
    left = Math.max(8, Math.min(window.innerWidth - tr.width - 8, left));
    tt.style.left = left + 'px';
    tt.style.top = top + 'px';
    tt.setAttribute('data-show', 'true');
  };

  const showFor = (card) => {
    const bm = state.bookmarks.find(b => b.id === card.dataset.id);
    if (!bm) return;
    currentCard = card;
    render(bm);
    position(card);
  };

  // Delegate hover/focus on the grid.
  gridEl.addEventListener('mouseover', (e) => {
    const card = e.target.closest && e.target.closest('.card');
    if (!card || card === currentCard) return;
    if (card.classList.contains('dragging')) return;
    if (showTimer) clearTimeout(showTimer);
    showTimer = setTimeout(() => showFor(card), 450);
  });
  gridEl.addEventListener('mouseout', (e) => {
    const card = e.target.closest && e.target.closest('.card');
    if (!card) return;
    // mouseout fires when moving to a child — only hide if leaving the card entirely.
    const to = e.relatedTarget;
    if (to && card.contains(to)) return;
    hide();
  });
  gridEl.addEventListener('focusin', (e) => {
    const card = e.target.closest && e.target.closest('.card');
    if (card) showFor(card);
  });
  gridEl.addEventListener('focusout', (e) => {
    const card = e.target.closest && e.target.closest('.card');
    if (card) hide();
  });

  // Always hide on these.
  document.addEventListener('mousedown', hide, true);
  document.addEventListener('dragstart', hide, true);
  window.addEventListener('scroll', hide, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
}

/* ---------------- Wire up ---------------- */
function wire() {
  $('#btn-add').addEventListener('click', () => openBookmarkModal(null));
  $('#btn-group').addEventListener('click', openGroupSettingsModal);
  $('#btn-settings').addEventListener('click', openSettingsModal);
  $('#btn-export').addEventListener('click', openExportModal);
  $('#btn-import').addEventListener('click', openImportModal);
  $('#btn-lock').addEventListener('click', toggleLocked);
  searchEl.addEventListener('input', () => { searchTerm = searchEl.value.trim(); renderGrid(); });
  searchEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runOmnibox(); } });
  setupSizeDropdown();
  setupCardTooltip();
  setupBulkBar();
  setupExternalDrop();
  setupTagFilter();

  // Auto-lock any unlocked protected groups when the tab goes background.
  document.addEventListener('visibilitychange', async () => {
    if (!document.hidden || !_unlockedGroups.size) return;
    for (const gid of [..._unlockedGroups.keys()]) {
      const g = state.groups.find(x => x.id === gid);
      if (g) await lockGroupNow(g);
    }
  });

  // Esc clears bulk selection when not inside an input/textarea/contenteditable.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (e.target.closest && e.target.closest('input, textarea, [contenteditable]')) return;
    if (selectedIds.size) { e.preventDefault(); clearSelection(); }
  });

  // Global hotkeys: / focus search, n add, g group settings, k command palette,
  // 1–9 switch group, ? cheatsheet. (Ctrl+K is reserved by Chrome's omnibox.)
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest && e.target.closest('input, textarea, [contenteditable]')) return;
    if (document.querySelector('#modal-root .modal-backdrop')) return; // don't fire while a modal is open
    const k = e.key;
    if (k === '/') { e.preventDefault(); searchEl.focus(); searchEl.select(); }
    else if (k === 'n' || k === 'N') { e.preventDefault(); openBookmarkModal(null); }
    else if (k === 'g' || k === 'G') { e.preventDefault(); openGroupSettingsModal(); }
    else if (k === 'k' || k === 'K') { e.preventDefault(); openCommandPalette(); }
    else if (k === '?') { e.preventDefault(); openShortcutsModal(); }
    else if (/^[1-9]$/.test(k)) {
      const idx = +k - 1;
      const g = state.groups[idx];
      if (g) { e.preventDefault(); state.activeGroupId = g.id; saveState(); renderGroups(); renderGrid(); }
    }
  });

  // Right-click on the empty page → quick-actions menu.
  document.addEventListener('contextmenu', (e) => {
    if (!e.target.closest) return;
    if (e.target.closest('.card, .topbar, .modal-backdrop, .ctx-menu, .cselect-menu, .card-tooltip, .bulk-bar, input, textarea, [contenteditable]')) return;
    e.preventDefault();
    openContextMenu(e.clientX, e.clientY, [
      { label: 'Add bookmark', onClick: () => openBookmarkModal(null) },
      { label: 'New group', onClick: openNewGroupModal },
      { separator: true },
      { label: state.settings.locked ? 'Unlock layout' : 'Lock layout', onClick: toggleLocked },
      { label: state.settings.uiHidden ? 'Show UI' : 'Hide UI', onClick: toggleUiHidden },
    ]);
  });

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
  applyStyle();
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
