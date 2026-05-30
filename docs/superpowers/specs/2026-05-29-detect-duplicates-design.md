# Detect duplicates — design

Date: 2026-05-29
Status: approved

## Goal

When the user adds or edits a bookmark, warn them if a bookmark with the same URL already exists in any group, and give them a clear path to either keep the duplicate, jump to the existing one, or cancel.

## Behavior

Trigger: pressing **Save** in `openBookmarkModal` (both Add and Edit paths) after URL validation and the `https://` prefix step.

If `findDuplicates(url, existing?.id)` returns at least one match, the regular save is paused and a modal dialog opens.

The dialog shows a single line of explanation naming up to two matching groups (e.g. *"This URL is already in «Foo» and «Bar»"*; with three or more matches, suffix *"and N more"*). Three buttons:

- **Save anyway** — proceed with the original save flow as if no duplicate was found.
- **Show existing** — abort the save, close the editor modal, switch the active group to the first match's group, re-render, and briefly pulse-highlight the matching card.
- **Cancel** — abort the save, return focus to the editor (URL field) so the user can change it.

The dialog uses the existing `openModal(buildFn)` helper (`confirmModal` only handles two buttons, so we build a small custom dialog).

## URL normalization

`normalizeUrl(u)`:

1. Parse via `new URL(u)`. If parsing throws, return the trimmed lowercase string as a best-effort fallback so corrupted entries from old data don't break the search.
2. Lowercase `protocol` and `hostname`.
3. Strip leading `www.` from the hostname.
4. Strip a single trailing `/` from `pathname` if its length is greater than 1.
5. Drop `hash` (`#fragment`).
6. **Keep** `search` (query string) verbatim — `youtube.com/watch?v=A` and `?v=B` must stay distinct.
7. Recompose as `${protocol}//${hostname}${pathname}${search}`.

Examples that match (return equal normalized strings):
- `https://example.com` and `https://www.example.com/`
- `https://example.com/foo/` and `HTTPS://Example.com/foo`
- `https://example.com/foo#bar` and `https://example.com/foo`

Examples that don't match:
- `https://example.com/foo?a=1` vs `https://example.com/foo?a=2`
- `https://example.com/foo` vs `https://example.com/bar`

## Duplicate search

`findDuplicates(urlStr, excludeId)`:

```
const target = normalizeUrl(urlStr);
return state.bookmarks.filter(b => b.id !== excludeId && normalizeUrl(b.url) === target);
```

`excludeId` is the id of the currently-edited bookmark (`existing?.id`), so editing a bookmark without changing its URL does not match itself.

The search is across **all** groups intentionally — the dialog tells the user where the match lives, so they can make an informed choice (legitimate cross-group duplicates like GitHub in Work and Personal are preserved via "Save anyway").

## Show-existing flow

When the user picks "Show existing":

1. Resolve the dialog with `'show'`.
2. In the save handler, on `'show'`:
   - Close the editor modal.
   - Set `state.activeGroupId = match.groupId` (the first item from `findDuplicates`).
   - `await saveState(); renderGroups(); renderGrid();`
   - `queueHighlight(match.id)` — schedules the pulse after the next render.

`queueHighlight(id)`:

```
requestAnimationFrame(() => {
  const card = gridEl.querySelector(`.card[data-id="${id}"]`);
  if (!card) return;
  card.classList.add('highlight');
  card.addEventListener('animationend', () => card.classList.remove('highlight'), { once: true });
  card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});
```

The highlight animation must use `opacity`/`box-shadow` only — **no `transform` on `.card`** — because a transformed ancestor breaks `backdrop-filter` on `.card-thumb` (already a known issue documented in CLAUDE.md).

CSS:

```
@keyframes cardHighlight {
  0%   { box-shadow: 0 0 0 0 var(--ring); }
  60%  { box-shadow: 0 0 0 6px transparent; }
  100% { box-shadow: 0 0 0 0 transparent; }
}
.card.highlight .card-thumb { animation: cardHighlight 1.2s ease both; }
```

(Apply the animation to `.card-thumb`, not `.card`, since `.card` already has its own transitions and we want the visible outline on the rounded thumb area.)

## Save-handler integration

The save button handler inside `openBookmarkModal` currently runs:

```
if (!url) { toast(...); return; }
if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
if (draft.iconType === 'url' && isExternalBlob(draft.iconUrl)) { toast(...); return; }
// … resolve icon blob …
// … apply to existing or push new …
```

After the icon-URL blob check and **before** "resolve icon blob", insert:

```
const dups = findDuplicates(url, existing?.id);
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
  // 'save' falls through to the existing save flow
}
```

Note: nothing else in the save flow changes.

## Edge cases

- **Multiple matches across groups.** The dialog text names up to two distinct group names, with "and N more" suffix when more exist. `dups[0].groupId` is what "Show existing" jumps to.
- **Editing the bookmark without changing the URL.** Excluded by `excludeId === existing.id`.
- **Bookmark's URL changes to match another existing one during edit.** Treated as a normal duplicate — dialog appears, user decides.
- **Match in the currently-active group.** Same dialog. "Show existing" just re-renders the same group and highlights the card.
- **Unparseable URLs in storage** (legacy/broken). `normalizeUrl` falls back to lowercase string compare; won't crash.
- **`scrollIntoView` on a tile that's already in view** — no-op visually, but the highlight pulse still runs.

## Out of scope (YAGNI)

- Live inline duplicate indicator while typing the URL.
- A setting to switch between cross-group and same-group search.
- Title-based duplicate detection.
- Query-parameter order normalization (`?a=1&b=2` vs `?b=2&a=1` stay distinct).
- Telemetry / counters.

## Files touched

- `js/app.js`:
  - Add top-level helpers `normalizeUrl`, `findDuplicates`, `openDuplicateDialog`, `queueHighlight`.
  - Insert the duplicate check in the save handler inside `openBookmarkModal`.
- `css/style.css`:
  - Add `@keyframes cardHighlight` and `.card.highlight .card-thumb` rule.
- No HTML, manifest, or DB schema changes.

## Verification

The project has no automated tests. Verify manually:

1. Add a bookmark with URL `https://example.com`. Save.
2. Try to add another with `https://www.example.com/` (trailing slash + www). Save → dialog appears naming the first group.
3. Click "Show existing" → modal closes, group switches if needed, the card briefly pulses.
4. Repeat with `https://example.com?a=1` — should be considered different (query differs).
5. Edit the original bookmark without changing its URL → no dialog (excluded by id).
6. Edit it and change URL to match a third existing bookmark → dialog appears.
7. With "Save anyway" — duplicate is persisted, both cards live in their groups.
