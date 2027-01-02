# Changelog

## 0.1.0-alpha.4

- Transfer editable spaces, including original references, with portable `.atlas` files up to 1 GiB. Import an independent copy, or duplicate a space locally.
- Favorites, recent spaces, a searchable list view, and reversible project archiving.
- Three brief templates (branding, poster/event, and website/UI), plus up to 20 local brief revisions with preview and restore.
- Align and distribute selected moodboard cards in rows, columns and grids; batch reference imports with progress, cancellation and error reporting.
- Reference details, bulk tagging, tag filters, and palette export in CSS or HEX.
- Select sections and preview offline HTML presentations; private notes are excluded by default. Export selected board content as PNG or PDF with scale controls and transparent PNG backgrounds.
- Improve large-board panning by avoiding repeated layout recalculation.

This is an unsigned alpha. Back up your work before updating. The Windows release build and MSI packaging are verified; a full native installation and end-to-end migration of real user data have not been tested.
## 0.1.0-alpha.3

- Search spaces, briefs, notes and library tags from anywhere with Ctrl + K. Jump to the matching text, board note or asset.
- Show the installed version when up to date and distinguish offline, timeout and unreadable release responses.

## 0.1.0-alpha.2

- Share a brief and moodboard as one interactive HTML file that opens offline in a browser.
- Confirm before discarding board edits. Cancel drags with Escape, keep library searches during imports and fade the grid when zoomed out.
- Open a new space directly after creation. Retry recovery with an earlier backup if a copy fails verification.

- Export the entire board to PNG or a single-page raster PDF, including frames, notes and palettes.
- Schedule hourly or daily local backups per workspace, keep three automatic versions and restore a chosen version into a separate folder.
- Check GitHub for updates on demand and open a bug report or feature request from Settings.
- Release board images on return to the map. Reuse measured proportions and skip offscreen style updates when panning.
- Verify prior snapshots before skipping unchanged data and prevent damaged indexed originals from replacing good automatic copies.

## 0.1.0-alpha.1

First Windows x64 alpha.

### Workspace and library

- Organize projects on a map, preview spaces on hover and follow links between shared images.
- Set a brief reference, recover interrupted drafts and rename spaces from the map.
- Import PNG, JPEG and WebP files from Explorer or the clipboard. Reuse identical originals across placements.
- Inspect library size and open the active workspace from Settings.

### Moodboards

- Arrange images, groups, notes and linked palettes with snapping, locking and undo.
- Duplicate placements without duplicating files. Use the hand tool or hold Space to pan.
- Sample original pixels, reorder swatches and adjust palette size, height and corner radius.
- Adjust grid visibility, find artwork from the library and open the shortcut guide with **?**.

### Reliability and packaging

- Reject conflicting workspace access and stale deletions. Restore a dated backup into a separate workspace.
- Load previews according to zoom and prioritize images near the viewport center.
- Add a per-user Windows installer with folder selection, an optional desktop shortcut, a Start menu shortcut and a WebView2 prerequisite check.

### Known limits

- The alpha is unsigned. Installation, upgrade, removal and offline launch still need verification on a clean Windows 11 machine.
- Undo is session-local. Store a complete backup on another drive before testing.
- Existing duplicate files are retained. The library size excludes caches and backups.
