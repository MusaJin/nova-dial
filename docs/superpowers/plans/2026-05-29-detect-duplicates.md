# Detect Duplicates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When saving a new or edited bookmark, detect that its URL (under normalization) already exists in any group and let the user pick: keep the duplicate, jump to the existing card with a brief highlight, or cancel.

**Architecture:** Three small top-level helpers in `js/app.js` (`normalizeUrl`, `findDuplicates`, `queueHighlight`), one modal builder (`openDuplicateDialog`), and a 10-line insert into the save handler inside `openBookmarkModal`. One CSS keyframe + rule in `css/style.css`.

**Tech Stack:** Plain vanilla JS, no modules, no tests. Sanity-check JS after edits with `node --check js/app.js`.

**Notes about this codebase:**
- All globals live in `js/app.js`. No imports. Helpers are referenced before declaration via function declarations (hoisted) — keep new ones as `function` declarations, not `const`.
- The project has no test runner. Verification is manual via the steps at the end. After each code change run `node --check js/app.js && echo OK` from the project root to catch syntax errors fast.
- `escapeHtml(s)` must be used for any user-supplied string going into `innerHTML`.
- `openModal(buildFn)` is the standard modal mechanism. The `buildFn` receives `(modal, close)` and populates `modal` directly. Escape and backdrop-click close are handled for you.
- Reference the spec for full design rationale: `docs/superpowers/specs/2026-05-29-detect-duplicates-design.md`.

**Commits:** This codebase's owner prefers to make commits themselves. The plan includes commit steps for completeness; if you are executing on behalf of the owner, **stage but do not commit** unless they tell you otherwise. Run `git status` at the end of each task so they can review.

---

## Task 1: URL normalization + duplicate finder

**Files:**
- Modify: `js/app.js` — insert two top-level helpers near the other URL utilities (`hostOf`, `faviconUrl`).

These two pure functions have no dependencies on DOM or state mutation; getting them right first means the rest of the plan can rely on them.

- [ ] **Step 1: Locate insertion point**

Open `js/app.js` and find this block (in the "Utility" section):

```js
function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}
function faviconUrl(url) {
  const h = hostOf(url);
  return h ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(h)}&sz=128` : '';
}
```

You will insert the new helpers **immediately after** `faviconCandidates(url)` (the function that returns the favicon fallback chain — it should already be a few lines below `faviconUrl`).

- [ ] **Step 2: Add `normalizeUrl` and `findDuplicates`**

Insert this block right after `faviconCandidates`:

```js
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
```

- [ ] **Step 3: Sanity-check syntax**

Run from the project root:

```
node --check js/app.js && echo OK
```

Expected: `OK`. If you see a `SyntaxError`, re-read the file around line 1 of the error and fix.

- [ ] **Step 4: Quick smoke test of the normalizer**

This codebase has no test runner, so verify the function in a throwaway node REPL session. From the project root:

```
node -e "
function normalizeUrl(u){if(typeof u!=='string')return '';try{const x=new URL(u);const proto=x.protocol.toLowerCase();const host=x.hostname.toLowerCase().replace(/^www\\./,'');let path=x.pathname;if(path.length>1&&path.endsWith('/'))path=path.slice(0,-1);return proto+'//'+host+path+x.search;}catch{return u.trim().toLowerCase();}}
const cases=[
  ['https://example.com','https://www.example.com/'],
  ['https://Example.com/foo','https://example.com/foo/'],
  ['https://example.com/foo#bar','https://example.com/foo'],
  ['https://x.com/a?b=1','https://x.com/a?b=2'],
];
for(const [a,b] of cases) console.log(a,'==',b,'?',normalizeUrl(a)===normalizeUrl(b));
"
```

Expected output:

```
https://example.com == https://www.example.com/ ? true
https://Example.com/foo == https://example.com/foo/ ? true
https://example.com/foo#bar == https://example.com/foo ? true
https://x.com/a?b=1 == https://x.com/a?b=2 ? false
```

If any case is wrong, fix `normalizeUrl` before continuing.

- [ ] **Step 5: Stage and report**

```
git add js/app.js
git status
```

Tell the owner: "Task 1 staged: normalizeUrl + findDuplicates added." Do not run `git commit` unless instructed.

---

## Task 2: Highlight CSS + `queueHighlight` helper

**Files:**
- Modify: `css/style.css` — append the highlight keyframe and rule.
- Modify: `js/app.js` — add `queueHighlight(id)` near the other DOM-render helpers.

The highlight must animate on `.card-thumb` (not `.card`) because the codebase has a documented issue where a `transform` on a `.card` ancestor breaks `backdrop-filter` on the thumb. Applying the animation to the thumb itself sidesteps that.

- [ ] **Step 1: Add the keyframe and rule to `css/style.css`**

Open `css/style.css` and find this block:

```css
.card.dragging { opacity: 0.45; }
```

**Immediately after** it, insert:

```css
/* Brief pulse outline used by "Show existing" when jumping to a duplicate. */
@keyframes cardHighlight {
  0%   { box-shadow: 0 0 0 0 var(--ring); }
  60%  { box-shadow: 0 0 0 6px transparent; }
  100% { box-shadow: 0 0 0 0 transparent; }
}
.card.highlight .card-thumb { animation: cardHighlight 1.2s ease both; }
```

- [ ] **Step 2: Add `queueHighlight` to `js/app.js`**

Find the function `bindImageFallbacks(scope)` in `js/app.js`. **Immediately after** its closing `}` (and the blank line that follows), insert:

```js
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
```

- [ ] **Step 3: Sanity-check syntax**

```
node --check js/app.js && echo OK
```

Expected: `OK`.

- [ ] **Step 4: Stage and report**

```
git add js/app.js css/style.css
git status
```

Tell the owner: "Task 2 staged: highlight CSS + queueHighlight added."

---

## Task 3: The "duplicate found" dialog

**Files:**
- Modify: `js/app.js` — add `openDuplicateDialog(matches)` near the other modal builders (after `confirmModal`).

Returns a Promise that resolves to `'save'`, `'show'`, or `'cancel'`. Built with `openModal(buildFn)` (not `confirmModal`, because we need three actions plus an explanatory line that names the matching groups).

- [ ] **Step 1: Locate insertion point**

Find this block in `js/app.js`:

```js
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
```

You will insert `openDuplicateDialog` **immediately after** this `confirmModal` definition.

- [ ] **Step 2: Add `openDuplicateDialog`**

Insert:

```js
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
```

- [ ] **Step 3: Sanity-check syntax**

```
node --check js/app.js && echo OK
```

Expected: `OK`.

- [ ] **Step 4: Stage and report**

```
git add js/app.js
git status
```

Tell the owner: "Task 3 staged: openDuplicateDialog added."

---

## Task 4: Wire the check into the save handler

**Files:**
- Modify: `js/app.js` — insert ~12 lines inside the `Save` button click handler in `openBookmarkModal`.

This is the only behavioral change. The rest of the save flow is untouched.

- [ ] **Step 1: Locate the save handler**

In `js/app.js`, find this block (inside `openBookmarkModal`, in the `save = btn(editing ? 'Save' : 'Add', ...)` callback):

```js
      if (!url) { toast('URL is required', true); return; }
      if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
      if (draft.iconType === 'url' && isExternalBlob(draft.iconUrl)) { toast('Icon link is a temporary blob: URL from another site and won’t load — use Upload instead', true); return; }
      const tags = tagsF.input.value.split(',').map(s => s.trim()).filter(Boolean);
      const notes = notesInp.value.trim();
```

You will insert the duplicate check **between** the `isExternalBlob` line and the `const tags = …` line.

- [ ] **Step 2: Insert the duplicate check**

Change the block to:

```js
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
```

- [ ] **Step 3: Sanity-check syntax**

```
node --check js/app.js && echo OK
```

Expected: `OK`.

- [ ] **Step 4: Stage and report**

```
git add js/app.js
git status
```

Tell the owner: "Task 4 staged: save handler wired up. Ready for manual verification."

---

## Task 5: Manual verification

**Files:**
- No edits. This is a behavioral check.

The project has no test runner, so the verification matrix from the spec is checked manually in Chrome.

- [ ] **Step 1: Reload the extension**

1. Open `chrome://extensions`.
2. Find Nova Dial, click the reload icon on its card.
3. Open a fresh new tab.

- [ ] **Step 2: Seed a known bookmark**

In any group, add a bookmark with title `Example` and URL `https://example.com`. Save.

Expected: card appears, no dialog.

- [ ] **Step 3: Trigger the duplicate dialog (normalization works)**

Add another bookmark with URL `https://www.example.com/` (note the `www.` and trailing slash). Hit Save.

Expected: A "Duplicate URL" modal appears saying *"This URL is already in “<group name>”."* Three buttons: Cancel / Show existing / Save anyway.

- [ ] **Step 4: "Cancel"**

Click **Cancel**. Expected: dialog closes, you remain in the bookmark editor with the URL field still filled in.

- [ ] **Step 5: "Save anyway"**

Click Save again to re-trigger the dialog, then click **Save anyway**. Expected: editor closes, the duplicate card is added.

- [ ] **Step 6: "Show existing"**

Edit one of the duplicates and try to set its URL to match another existing bookmark, e.g. change it to a URL of a bookmark in a different group. Hit Save → dialog appears.

Click **Show existing**. Expected: editor closes, active group switches to the group containing the first match, and that card briefly pulses with an accent-colored outline (~1.2s).

- [ ] **Step 7: Editing the same bookmark — no false positive**

Open one bookmark for edit, do not change its URL, hit Save. Expected: no dialog. (This proves `excludeId` works.)

- [ ] **Step 8: Query strings stay distinct**

Add `https://www.youtube.com/watch?v=AAA`. Add another with `?v=BBB`. Expected: no dialog (different queries → different normalized URLs).

- [ ] **Step 9: Tell the owner**

Report which of the 8 checks passed. If any failed, note exactly what you saw versus what was expected, and stop — don't attempt a fix without confirmation.

---

## Self-Review

Run this checklist mentally before handing the plan to the owner:

- **Spec coverage:** Each section in the spec maps to a task above —
  - Behavior + dialog → Task 3 + Task 4
  - URL normalization → Task 1
  - Duplicate search → Task 1
  - Show-existing flow → Task 2 (queueHighlight) + Task 4 (jump)
  - Save-handler integration → Task 4
  - Edge cases (multiple matches, self-exclusion, query distinction) → covered by Task 3 logic and Task 5 verification.
- **Placeholders:** None.
- **Type consistency:** Function names are stable across tasks (`normalizeUrl`, `findDuplicates`, `openDuplicateDialog`, `queueHighlight`). The dialog resolves to the literal strings `'save'` / `'show'` / `'cancel'`, and Task 4 compares against exactly those.
- **Scope:** Five small tasks, each touches one or two files, no cross-system implications. Fits in one execution session.
