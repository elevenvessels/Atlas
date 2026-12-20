# Contributing to Atlas

Start with the [Windows build instructions](README.md#build-on-windows). Keep changes focused on one workflow and include a reproduction or a test for behavior changes.

## Source map

| Path | Responsibility |
| --- | --- |
| [frontend/board.js](frontend/board.js) | Canvas gestures, groups, notes, snapping and undo |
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
