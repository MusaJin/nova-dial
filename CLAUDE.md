# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Nova Dial is a Chrome Manifest V3 extension that overrides the new-tab page (`chrome_url_overrides.newtab`) with a glassmorphism speed-dial: visual bookmarks organized into groups, with custom icons, themes, widgets, slideshow backgrounds, and a parallax effect.

There is **no build step, no package manager, no tests, and no dependencies**. Plain HTML/CSS/vanilla JS loaded directly by the browser.

## Running / developing

Load it as an unpacked extension:
1. Open `chrome://extensions`, enable Developer mode.
2. "Load unpacked" → select the repo root (the dir with `manifest.json`).
3. Open a new tab to see it. After editing, click the reload icon on the extension card, then open a fresh new tab.

Inspect via DevTools (F12) on the new tab. All logic runs in the page context — there is no background/service worker.

Sanity check JS after edits: `node --check js/app.js` (no other tooling).

## Architecture

Two global scripts, loaded in order by `newtab.html` (no modules — everything is on the global scope):

- **`js/db.js`** — IndexedDB wrapper (`nova-dial` DB, v1). Two stores: `kv` (single `state` object under key `'state'`) and `blobs` (uploaded image `Blob`s keyed by generated id). Promise-returning globals: `openDB`, `idbGet/idbPut/idbDelete/idbGetAllEntries`.
- **`js/app.js`** — everything else: state, rendering, modals, drag-and-drop, theming, background pipeline, widgets, import/export.

### State model

Single `state` object is the source of truth, persisted whole via `saveState()` → `idbPut(STORE_KV, 'state', state)`:

```
{
  groups: [{ id, name, color?, icon? }],          // color = #rrggbb, icon = emoji string
  activeGroupId,
  bookmarks: [{
    id, groupId, title, url, order,
    iconType,   // 'auto' | 'url' | 'upload' | 'none'
    iconUrl, iconBlobId,
    iconFit,    // 'default' | 'logo' | 'fit' | 'cover' | 'custom'
    iconScale,  // 10..100, used when iconFit === 'custom'
    tags: [], notes,
  }],
  settings: {
    openInNewTab, tileSize, tileSizeCustom, uiHidden, locked,
    themeMode,          // 'dark' | 'light' | 'system'
    defaultIconFit,     // app-wide fallback for bookmark.iconFit === 'default'
    theme:    { accent, accent2, bg, text },                 // see DEFAULT_THEME / THEME_PRESETS
    layout:   { scale, width, gutter },                       // DEFAULT_LAYOUT
    background: { type, url, blobId, fit, parallax,
                  slides: [blobId], slideshow, slideInterval, slideRandom },  // DEFAULT_BG
    widgets:  { clock, greeting, name },                      // DEFAULT_WIDGETS
  }
}
```

Defaults for nested settings (`theme`, `layout`, `background`, `widgets`) live in `DEFAULT_*` constants near the top of `app.js`. **Always normalize after load**: `loadState()` and the import path do `state.settings.theme = Object.assign({}, DEFAULT_THEME, state.settings.theme)` (and same for the others) so older saves don't crash when new fields are added. When you add a new nested field, extend the `DEFAULT_*` and the normalize block in both `loadState` and `openImportModal`.

Rendering is **full re-render, not diffing**: mutate `state`, `await saveState()`, then call `renderGroups()` / `renderGrid()`. Follow this order — persist before re-render.

### Uploaded images (important constraint)

Uploaded icons/backgrounds/slides are `Blob`s in the `blobs` store referenced by `blobId`. On startup `loadAllBlobUrls()` builds a `blobId → objectURL` map (`blobUrls`); `blobUrl(id)` reads it. When a bookmark/group/background/slide that owns a blob is deleted or replaced, you **must** call `removeBlob(id)` to avoid orphans and leaked object URLs. The undo-delete path (`deleteBookmarkWithUndo`) defers `removeBlob` until the undo window expires.

Blobs are intentionally **not** included in JSON export and do not transfer between machines.

### Blob URL guard

`isExternalBlob(url)` returns true for any `blob:` URL that is **not** one of ours (i.e., not a value in `blobUrls`). User-typed icon/background URLs that happen to be `blob:https://…` (e.g., "copy image address" on YouTube) are origin-scoped and would log *"Not allowed to load local resource"*. `iconMarkup`, `applyBackground`, and both preview functions filter such URLs to fall back gracefully.

### Entry point & shared helpers

`init()` (bottom of `app.js`): `openDB()` → `loadState()` → `loadAllBlobUrls()` → `wire()` → `applyTheme()` → `applyLayout()` → `applyBackground()` → `applyUiHidden()` → `applyLocked()` → `renderWidgets()` → `renderGroups()` → `renderGrid()`. If storage init throws, falls back to an in-memory `defaultState()` so the page still renders. Also registers a `matchMedia('(prefers-color-scheme: light)')` listener that re-applies theme when `themeMode === 'system'`.

Shared helpers:
- One hidden `<input type="file" id="file-input">` reused for all image uploads via `pickImage(cb)` — don't add per-modal file inputs.
- `toast(msg, isError)` and `toastAction(msg, label, onAction, onExpire)` are the only feedback channels (no `alert`; confirmations use `confirmModal()`).
- Tile size: `gridEl.className = 'grid size-' + tileSize`; for `'custom'`, also sets `--tile` inline from `settings.tileSizeCustom`.
- `validHex(s)` and `shadeHex(hex, amt)` for color handling (theme + group color dot).

### Theming & tokens (CSS variables)

`:root` defines the design tokens; `html.mode-light` overrides the neutral palette for light mode. Pattern:

- **Theme** (user-customizable, set inline on `<html>` by `applyTheme()`): `--accent`, `--accent-2`, `--bg-0`, `--text`.
- **Neutral chrome** (per-mode, from CSS class on `<html>`): `--text-dim`, `--glass`, `--glass-strong`, `--border`, `--border-strong`, `--shadow`, `--surface`, `--surface-2`, `--field-bg`, `--field-bg-strong`, `--track`.
- **Accent-derived** (auto-follow accent via `color-mix`): `--ring`, `--glow`, `--accent-soft`.

When adding a UI surface, use existing tokens — never hardcode `rgba(255,255,255,*)` or `rgba(14,20,30,*)` for backgrounds. That's how light mode breaks. Modals use `var(--surface)`; menus/toasts use `var(--surface-2)`; inputs use `var(--field-bg)`/`--field-bg-strong`; switches use `var(--track)`.

Mode switch (`applyTheme`) also overwrites `state.settings.theme.bg` and `theme.text` to the resolved mode's `MODE_NEUTRALS` defaults so the inline values stay coherent with the chrome.

### Background pipeline

`applyBackground()` decides what to paint and delegates:

1. **Slideshow mode** (`bg.slideshow && bg.slides.length`): starts `_slideTimer`, calls `setLayerImage` with the current slide; timer advances (random or sequential) and re-calls `setLayerImage`.
2. **Single mode**: resolves an `img` URL from `bg.type` (`url` / `upload`) and calls `setLayerImage` once.

`setLayerImage(layer, img)`:
- Always calls `detachParallax(layer)` and clears `transform` first (slideshow re-uses this between slides).
- Test-loads via `new Image()`; on `onload`, paints `#bg-layer` with two layers: a fixed dark overlay gradient (always cover/no-repeat/center) **and** the image. On `onerror`, clears to fall back to the CSS default gradient.
- Calls `applyBgFit(layer, bg.fit, bg.parallax)` which sets `background-size/repeat/position` **per layer** (string `'cover, <imgSize>'` etc.) so the overlay never breaks regardless of fit mode.
- For `fit === 'parallax'`, `attachParallax(layer, pct)` adds a `mousemove` listener (rAF-throttled) and applies `scale(1.12) + translate3d(...)` to give overscan room.

### Drag-and-drop

Two independent reorder systems share `gridEl` / `groupsEl`:

- **Bookmark drag**: `draggingId` is set in `cardEl`'s `dragstart`. `gridEl`'s `dragover` reorders via `dragAfter()` (monotonic forward-scan — see comment in code; this is the fix for the prior shake/jitter). `dragend` persists order via `persistOrderFromDom()`. Dropping a card onto a group tab moves it cross-group; `movedAcrossGroup` flag short-circuits the in-grid reorder path on `dragend`.
- **Group tab drag**: `draggingGroupId` is set in `renderGroups` when `!state.settings.locked`. `groupsEl`'s `dragover` (added once in `wire()`) reorders via `groupAfter()`; `dragend` calls `persistGroupOrderFromDom()` which `state.groups.sort(...)` by DOM order.

Both reorder paths skip redundant DOM moves (`after === dragging` / `after.previousElementSibling === dragging`) to prevent flicker.

### Lock & zen modes

- **Locked** (`settings.locked`, toggled by `#btn-lock`): adds `body.locked`, hides `.card-tools`, sets `card.draggable = false`, disables group tab dragging. Click still opens the bookmark; right-click context menu still works (intentional escape hatch).
- **Zen / UI-hidden** (`settings.uiHidden`, toggled by double-click on empty space): adds `body.ui-hidden`, fades `.topbar` and `.stage` (opacity + pointer-events). A `mousedown` listener with `e.detail > 1` calls `preventDefault()` to suppress the native text selection on the second click of the double-click.

### Search & omnibox

Search filters via `matchedBookmarks()` (matches title, url, **and tags**). Enter in the search box calls `runOmnibox()`: opens the first match if any; otherwise treats input as a URL (has a dot, no spaces, or explicit scheme) or sends it to Google. Both paths respect `settings.openInNewTab` via `navigateTo(url)`.

### Widgets

`#widgets` lives inside `<main class="stage">` before `#grid`. `renderWidgets()` builds the HTML from `state.settings.widgets`, formats via `Intl.DateTimeFormat`, and starts `_clockTimer` (1 s tick) when the clock is enabled. Tearing down old timers before rebuilding is mandatory — `renderWidgets` is the only place that should manage `_clockTimer`.

### Modals & reusable UI primitives

All modals go through `openModal(buildFn)`: backdrop, Esc/backdrop-click close, focus first input. `buildFn(modal, close)` populates the body. Reuse these builders rather than creating raw HTML:

- `makeField(label, value, type, placeholder)` → `{ wrap, input }` (text/url/number/textarea via container).
- `makeColorField(label, value, onChange)` → `{ wrap, input }`.
- `makeSlider(label, value, min, max, step, suffix, def, onChange(v, committed))` → wrap. `committed` is `true` on `change` (release) — save only then to avoid spamming IndexedDB.
- `makeSelect(value, options, onChange)` → `{ wrap, value }`. **Always prefer this over `<select>`**; the menu is portaled into `<body>` with `position: fixed` so it's not clipped by `.modal { overflow-y: auto }`. Opens upward when there's no room below.
- `openContextMenu(x, y, items)` — themed right-click menu, portaled to body; items support `{ label, danger?, onClick }` or `{ separator: true }`. Closes on outside click / Esc / scroll / resize.
- `confirmModal(title, msg, label)` for blocking confirmations; `deleteBookmarkWithUndo(bm)` for the undo-toast pattern.
- `btn(label, cls, onClick)` for buttons.

The add/edit-bookmark modal stages uploads in a `draft` object (`pendingBlob`/`pendingUrl`) and only commits to IndexedDB on save.

### CSP / no inline handlers

Manifest V3 forbids inline event handlers and `onerror=`. Image fallback (favicon chain → initials) is wired via `bindImageFallbacks()`, which reads `data-srcs` (newline-separated candidate URLs) + `data-fallback-html` and tries each candidate on `error` before replacing with the initials span. `iconMarkup(bm)` emits the candidate list — for `iconType === 'auto'` it's `faviconCandidates(url)` (Google → DuckDuckGo); for `url`/`upload` it's a single src. Never write `<img onerror=...>`.

### Layout & scrolling

Only `<html>` is the scroll container: `html { overflow-x: hidden }` (computes overflow-y to `auto`), `body { overflow: visible }`. Setting `overflow-x` on both makes both scroll → double scrollbar. Don't put `overflow` rules on `body` or descendants of `.stage` without a reason.

`html` also carries the document `zoom` (set by `applyLayout()` for global size). `zoom` interacts badly with `backdrop-filter` on dynamically-inserted elements (e.g. `.card-thumb` on group switch can render transparent until a repaint) — avoid adding `transform`/animations on `.card` ancestors of backdrop-filtered children.

### Import / export

`exportData()` writes a JSON backup of groups/bookmarks/settings (no blobs). `openImportModal()` validates shape (`groups[]` + `bookmarks[]` arrays), confirms, then **replaces** all state. Import normalizes every bookmark and every nested settings object via `Object.assign` with the `DEFAULT_*` constants — keep these in sync when adding fields.

## Conventions

- IDs come from `genId()` (crypto.randomUUID with fallback). Keep a bookmark's `id` stable when moving it between groups so its linked blob stays valid.
- Always `escapeHtml()` user-supplied strings (title/url/group name/tag/emoji/notes) before putting them in `innerHTML`.
- Permissions in `manifest.json` are deliberately minimal (`unlimitedStorage` only). Don't add permissions unless a feature truly requires it.
- Reuse existing tokens and primitives. New surfaces → use `--surface`/`--field-bg` etc. New popups → use `openContextMenu`/`makeSelect`. New popovers in modals → portal to `body` so they aren't clipped.

## Экономия токенов

- Не объясняй что делаешь — просто делай
- Без лишних комментариев и резюме после выполнения
- Если задача понятна — не переспрашивай
- Думай на английском, отвечай на русском
