# Contributing to Atlas

Start with the [Windows build instructions](README.md#build-on-windows). Keep changes focused on one workflow and include a reproduction or a test for behavior changes.

## Source map

| Path | Responsibility |
| --- | --- |
| [frontend/board.js](frontend/board.js) | Canvas gestures, groups, notes, snapping and undo |
| [frontend/export.js](frontend/export.js) and [src/export.rs](src/export.rs) | Board rendering, PNG and PDF output |
| [frontend/presentation.js](frontend/presentation.js) | Standalone HTML export and read-only viewer |
| [frontend/services.js](frontend/services.js) | Update checks and automatic backup scheduling |
| [frontend/atlas.js](frontend/atlas.js) | Library, asset editor and color tools |
| [frontend/map.js](frontend/map.js) | Space navigation |
| [frontend/settings.js](frontend/settings.js) | Language and theme preferences |
| [src/main.rs](src/main.rs) | Tauri commands, storage and board transactions |
| [src/archive.rs](src/archive.rs) | Schema upgrades, backup and restore |
| [src/thumbnail.rs](src/thumbnail.rs) | Image decoding and thumbnail generation |

## Checks without a desktop window

Run from the repository root with a recent Node.js release and Rust installed.

~~~powershell
node checks/static.mjs
node checks/export.mjs
node checks/services.mjs
node checks/find.mjs
node checks/presentation.mjs
node checks/board-drafts.mjs
node checks/board-grid.mjs
node checks/create-space.mjs
node checks/escape-drag.mjs
node checks/library-search.mjs
node checks/recovery.mjs
cargo test --locked --release --target x86_64-pc-windows-msvc
~~~

The JavaScript checks exercise geometry, input handling and markup. Rust tests use synthetic data for storage, migrations and recovery. These checks do not verify visual appearance.

## Desktop checks

The optional Windows harness in [checks/check.py](checks/check.py) launches the release executable and interacts with windows. It needs Python 3 and Node.js 22 or newer. Run it only in an isolated test session after building the release target. Use synthetic artwork and keep personal libraries, backups, logs and screenshots out of commits.

## Pull requests

- Explain the user-visible change and how you checked it.
- Keep English and Russian UI strings in sync. Write repository documentation and examples in English.
- For storage changes, test an existing workspace and a backup round trip.
- For canvas changes, check more than one zoom level and confirm that undo restores the original layout.

## Windows alpha smoke test

Use a disposable Windows 11 account with WebView2 installed. Record the Windows build, display scale and Atlas version.

1. Verify the MSI digest, test both the default and a custom folder as a standard user, verify the desktop shortcut appears only when selected and launch from Start with the network disconnected.
2. Switch between English and Russian. Try both light and dark themes at 100% and 150% scaling.
3. Create two spaces. Import a test image, then import identical bytes with another name. Expect one library item. Drop it twice on a board and move the two placements independently.
4. Save a brief, a note and a palette. Make a backup, close Atlas, reopen and restore to a separate window. Compare the originals byte for byte.
5. On a board with 200 varied test images, record startup time and memory before opening, while zooming and after leaving. Try a corrupt file separately.
6. Export PNG and PDF while zoomed into one corner. Verify that both include offscreen images, notes, groups and palettes. Cancel a second export and check that the board is still editable.
7. Enable hourly backups. Restore the first automatic snapshot into a separate workspace. Turn automatic backups off and check that manual backups remain available.
8. Check for updates offline and online. Open each feedback template without submitting it.
9. Close Atlas, uninstall it from Windows Settings and confirm the workspace and backup folders remain. Reinstall and check that the board reopens. Test upgrading when a later MSI is available.

Report failures through the bug report template. Never upload private project files.
