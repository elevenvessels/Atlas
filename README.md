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

![Atlas map with six spaces linked by shared images](docs/atlas-spaces.png)

The dotted lines connect spaces that share a library image. Here, **Golden Hour** shares a cover with **Record Sleeves** and a landscape with **Field Notes**.

### Start with a brief

Create a space on the map, give it a name and choose an optional emoji. Drop a reference onto the brief and write down what matters. For **Golden Hour**, the goal is a record sleeve that still reads at thumbnail size.

![Golden Hour brief with a coastal sunset illustration and art direction for an EP cover](docs/atlas-brief.png)

### Build the moodboard

Drop PNG, JPEG or WebP files from Explorer, paste an image or drag one from the library. Group related references in frames and double-click empty space to add a note. Double-click an image to inspect it or sample a color with the eyedropper.

![Golden Hour moodboard with a cover concept, color swatches, landscape studies and typography notes](docs/atlas-board.png)

Choose **Palette** and click an image to extract up to six colors. The strip follows the image when you move or resize it. Click a swatch to copy its HEX value. Double-click the strip to set the color count (1–12), height and corner radius. Drag swatches to reorder them or use Shift + Left/Right. Select a swatch, choose the eyedropper and click the linked image to replace the color. Save to apply the changes.

Reuse an image across spaces. Its name, tags and description are shared. Its position and size belong to each board.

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

### Back up and recover a workspace

1. Save your brief and finish any open editors. Choose **Back up** in the header. Wait for the saved path in the status bar.
2. Keep the entire `backup-<number>` folder together. It contains the database, imported originals and a checksum manifest. Atlas stores backups beside `workspace`. Copy a completed backup to another drive for protection against disk failure.
3. Choose **Restore to a new folder** and select a backup by date. On a new PC, first copy the complete backup folder into `%LOCALAPPDATA%\local.afterlife.atlas.stage05\` beside `workspace`. Keep its original folder name.
4. Choose **Restore**, then **Open**. Atlas checks the files and opens the recovered copy in a separate window. Check the title bar for `restored-<number>` before editing. If verification fails, keep the damaged copy and select an earlier backup.
5. The usual shortcut still opens your original workspace. To reopen the same recovered copy later, run `.\Atlas.exe --open=restored-123` from the executable directory in PowerShell, replacing `restored-123` with the exact folder name shown after recovery.

New backups include saved briefs, references, notes, group frames, emoji and map positions. Older backups may lack map details. Theme, language, local drafts and undo history stay outside the backup. A backup contains private images and text in readable form.

### Alpha limits

- Only one Atlas window can write to a given workspace. Close it before reopening that workspace. Avoid running older builds against the same folder.
- Brief edits are saved after a short pause. An interrupted draft can reappear when you reopen the space on the same profile. A blank title needs a name before the brief can be saved.
- Undo covers up to 100 board operations per space during the current session. Space deletion requires recovery from a previous backup.
- Imports accept PNG, JPEG and WebP files up to 20 MiB each. Decoded image size is also limited. Board previews adapt to zoom. For pixel inspection, open the viewer. Atlas keeps the imported original intact.
- Allow free space for a full copy of the database and originals for each backup or restore. Large-board performance, display scaling and first launch on a clean Windows installation still need desktop testing.

## Credits and license

Atlas by Afterlife is licensed under the [MIT License](LICENSE). The interface includes [Phosphor Icons](frontend/phosphor/LICENSE.txt), distributed under their own MIT license.
