![Atlas — a local-first visual workspace](docs/atlas.svg)

<p align="center">
  <strong>Windows 11</strong> &nbsp;·&nbsp; Rust + Tauri 2 &nbsp;·&nbsp; English / Russian &nbsp;·&nbsp; MIT
</p>

<p align="center">
  <a href="#a-first-board">First board</a> &nbsp; / &nbsp;
  <a href="#canvas-controls">Controls</a> &nbsp; / &nbsp;
  <a href="#build-on-windows">Build</a> &nbsp; / &nbsp;
  <a href="#your-files">Your files</a> &nbsp; / &nbsp;
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

Atlas is a desktop workspace for designers, illustrators and art directors. Keep finished work and visual references in one local library, then bring them into a project brief or arrange them on an infinite canvas. Once installed, Atlas works offline without an account.

## A first board

Imagine you are designing an album cover called **Golden Hour**. You have a folder of landscape photos, a few architectural studies and a rough idea for the lighting.

1. **Create a space** on the map. Give it a name and, optionally, an emoji.
2. **Set the direction.** Drop a hero image onto the brief and write a short description of the light, mood and composition.
3. **Collect references.** Open the moodboard and drop PNG, JPEG or WebP files from Explorer, or paste an image from the clipboard. Atlas adds them to the shared library.
4. **Try a layout.** Draw two group frames, *Light* and *Shapes*. Drag references into each one. Double-click empty space to add a note.
5. **Sample a color.** Double-click an image, choose the eyedropper and click a pixel to copy its HEX value.

You can reuse the same library item in another space. Its name, tags and description are shared. Its position and size belong to each board.

## Canvas controls

| Action | Mouse or keyboard |
| --- | --- |
| Pan anywhere, including over artwork | Hold **Space** and drag, or toggle the hand tool with **H** |
| Zoom around the pointer | Scroll |
| Select several items | **Shift** + drag the background, or **Shift** + click |
| Move without snapping | Hold **Alt** while dragging |
| Group or ungroup | **Ctrl + G** / **Ctrl + Shift + G** |
| Move a whole group | Drag its name |
| Rename a group, change its color or adjust corner radius | Double-click its name |
| Resize a frame independently of its contents | Drag an edge or corner |
| Create or edit a note | Double-click the background or an existing note |
| Undo or redo a board change | **Ctrl + Z** / **Ctrl + Shift + Z** |
| Browse images in the viewer | **←** and **→** |
| Leave the viewer or clear a selection | **Esc** |

Guides show matching edges, centers and gaps as you drag. Drop an image back onto the library to remove it from this board while keeping the library copy.

## Build on Windows

This is a **0.1.0 development build** targeting Windows 11 x64. The frontend is plain HTML, CSS and JavaScript embedded in the executable.

Install the Visual Studio Build Tools with **Desktop development with C++** and a Windows SDK, a stable Rust MSVC toolchain, and the Microsoft Edge WebView2 Runtime.

~~~powershell
git clone https://github.com/elevenvessels/Atlas.git
cd Atlas
rustup target add x86_64-pc-windows-msvc
cargo build --locked --release --target x86_64-pc-windows-msvc
.\target\x86_64-pc-windows-msvc\release\atlas-local.exe
~~~

The first build downloads Rust dependencies. The last command starts the desktop app. The repository currently requires GitHub access. See [Contributing](CONTRIBUTING.md) for checks that run without opening Atlas.

## Your files

Atlas copies imported files into its own workspace. On Windows the default location is:

~~~text
%LOCALAPPDATA%\local.afterlife.atlas.stage05\workspace\
├── atlas.sqlite3     Spaces, asset metadata, board layouts and notes
└── assets\           Imported originals
~~~

- **Backups** include the database and originals. Restore creates a separate folder so you can inspect the recovered workspace.
- **Undo** keeps up to 100 board operations per space during the current session. Make a backup before trying a new build.
- **Imports** accept PNG, JPEG and WebP files up to 20 MiB each. Large decoded images are also subject to a memory limit.

## Credits and license

Atlas by Afterlife is licensed under the [MIT License](LICENSE). The interface includes [Phosphor Icons](frontend/phosphor/LICENSE.txt), distributed under their own MIT license.
