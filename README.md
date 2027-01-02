![Atlas — a local-first visual workspace](docs/atlas.svg)

<p align="center">
  <strong>Windows 11</strong> &nbsp;·&nbsp; Rust + Tauri 2 &nbsp;·&nbsp; English / Russian &nbsp;·&nbsp; MIT
</p>

<p align="center">
  <a href="#install-on-windows">Install</a> &nbsp; / &nbsp;
  <a href="CHANGELOG.md">Changelog</a> &nbsp; / &nbsp;
  <a href="#a-first-board">First board</a> &nbsp; / &nbsp;
  <a href="#canvas-controls">Controls</a> &nbsp; / &nbsp;
  <a href="#build-on-windows">Build</a> &nbsp; / &nbsp;
  <a href="#your-files">Your files</a> &nbsp; / &nbsp;
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

Atlas is a desktop workspace for designers, illustrators and art directors. Keep finished work and visual references in one local library, then bring them into a project brief or arrange them on an infinite canvas. Once installed, Atlas works offline without an account.

## Install on Windows

Atlas targets Windows 11 x64. Download the [Atlas 0.1.0-alpha.4 installer and checksum](https://github.com/elevenvessels/Atlas/releases/tag/v0.1.0-alpha.4). Back up your work before updating.

1. Close Atlas. Run the x64 MSI from your chosen release. The installer requires the Microsoft Edge WebView2 Runtime. This build is unsigned. Verify the source and checksum before installing.
2. Choose a writable installation folder (default `%LOCALAPPDATA%\Atlas`). Optionally enable the desktop shortcut. The wizard is in Russian and installs for the current Windows user.
3. Open **Atlas** from the Start menu.
4. In **Settings → About Atlas**, check the version, see the size of the library originals or open the active data folder.

To uninstall, close Atlas and use **Settings → Apps → Installed apps** in Windows. The installer manages the application files and both shortcuts. Workspaces and backups live separately. See [Your files](#your-files) before moving or cleaning up data.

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

Right-click a space on the map to rename it. On a board, right-click an item, a group name or the background to see available actions. Duplicating an image creates another placement of the same library asset. Copies share a name, tags and description. Each placement has its own size, position and lock.

### Search Atlas

Press **Ctrl + K** or click the magnifying glass in the header to search space names, briefs, board notes and library tags. Use the arrow keys and Enter to open a match. Atlas selects matching brief text, centers notes on the board and opens tagged assets in the library editor.

### Share a space offline

From the brief or moodboard, choose **Export → HTML**. Send the single file to a client. They can open it in a modern browser with JavaScript enabled, switch between the brief and moodboard, drag to pan, scroll to zoom, and click an image to enlarge it. Press **Esc** to close the image or **0** to fit the board. No Atlas account, installation or internet connection is required.

Choose the sections to include and preview the presentation before saving. Private notes are excluded by default. Review the visible text, links and artwork before sending. Recipients can extract the embedded images even though the viewer is read-only. Atlas exports still images up to 4,096 pixels per side. If the file exceeds 64 MiB or an image cannot be read, export stops.

### Export a board

In a moodboard, choose **Export** in the header or right-click the background and select **Export board**. Choose **PNG** for a lossless image or **PDF** for a single page with a high-quality JPEG. Export the whole board or only selected cards and groups. Choose a scale and, for PNG, an optional transparent background. The export omits the grid, selection and controls.

Atlas renders at up to 2× board size and scales the whole layout to fit 8,192 pixels per side and 16,777,216 pixels total. PDF text is rasterized. Choose a destination outside Atlas’s data folder.

### Transfer editable spaces and organize projects

Export a Space as an `.atlas` package (up to 1 GiB, including original images); import it into another Atlas profile as a separate editable space. Packages include the current brief, notes and asset metadata. Use the HTML export with section selection for client-facing presentations. Right-click a space to duplicate, favorite or archive it; switch to the list view for filtered navigation. Use brief templates and local revision history to start projects and recover prior text.

### Updates and feedback

**Settings → Check for updates** reads the latest 100 public GitHub release entries only when clicked. Alpha builds include newer prereleases. Atlas sends no workspace content or account credentials. Open **Releases** to download an update manually.

**Report a bug** and **Suggest a feature** open GitHub templates in your browser. Review your report before posting. Keep private artwork, paths, backups and client names out of public issues.

## Canvas controls

| Action | Mouse or keyboard |
| --- | --- |
| Pan anywhere, including over artwork | Hold **Space** and drag, or toggle the hand tool with **H** |
| Zoom around the pointer | Scroll |
| Fit the board or map | **Ctrl + 0** |
| Zoom to selection | **F** |
| Duplicate the selection | **Ctrl + D** |
| Lock or unlock | Right-click the selection or group name |
| Show keyboard shortcuts | **?** or the help button in the header |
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

This is a **0.1.0-alpha.4 build** targeting Windows 11 x64. The frontend is plain HTML, CSS and JavaScript embedded in the executable.

Install the Visual Studio Build Tools with **Desktop development with C++** and a Windows SDK, a stable Rust MSVC toolchain, and the Microsoft Edge WebView2 Runtime.

~~~powershell
git clone https://github.com/elevenvessels/Atlas.git
cd Atlas
rustup target add x86_64-pc-windows-msvc
cargo build --locked --release --target x86_64-pc-windows-msvc
.\target\x86_64-pc-windows-msvc\release\atlas-local.exe
~~~

The first build downloads Rust dependencies. The last command starts the desktop app. The repository currently requires GitHub access. See [Contributing](CONTRIBUTING.md) for checks that run without opening Atlas.

### Build the installer

From the repository root, after building the release executable, run this command in PowerShell 7 on Windows.

~~~powershell
./installer/build.ps1
~~~

The script downloads a pinned WiX package into `target/packaging`, checks its SHA-256 digest and writes the MSI to `output`. It does not install or launch Atlas. Windows Installer must be available for package validation. MSI uses a numeric upgrade sequence. The first two alphas use 0.1.11 and 0.1.21 internally.

## Your files

Atlas copies imported files into its own workspace. Identical bytes reuse the same library item, even under a different file name. Dropping the same image again creates an independent placement. Existing duplicates stay untouched. The first import after an upgrade may take longer while Atlas indexes older files.

The size shown in Settings counts available library originals only. Backups, generated previews and the database use additional space. On Windows the default location is:

~~~text
%LOCALAPPDATA%\local.afterlife.atlas.stage05\workspace\
├── atlas.sqlite3     Spaces, asset metadata, board layouts and notes
└── assets\           Imported originals
~~~

### Automatic backups

Under **Settings → Automatic backups**, choose **Hourly** or **Daily** for the current workspace. The default is **Off**. While Atlas is open, it checks for a due snapshot after startup and on a timer. It saves committed work, including library originals, and skips unchanged data after checking the previous copy. It keeps three automatic snapshots per workspace under `%LOCALAPPDATA%\local.afterlife.atlas.stage05\automatic\<workspace>\`. Restored workspaces have separate schedules and histories. Turning backups off keeps existing copies.

Automatic copies share the drive with the originals. Keep a manual copy on another drive and allow room for an additional full snapshot while a backup is in progress. Automatic rotation leaves manual backups alone.

### Back up and recover a workspace

1. Save your brief and finish any open editors. Choose **Back up** in the header. Wait for the saved path in the status bar.
2. Keep the entire `backup-<number>` folder together. It contains the database, imported originals and a checksum manifest. Atlas stores backups beside `workspace`. Copy a completed backup to another drive for protection against disk failure.
3. Choose **Restore to a new folder** and select a manual or automatic backup by date. On a new PC, first copy the complete backup folder into `%LOCALAPPDATA%\local.afterlife.atlas.stage05\` beside `workspace`. Keep its original folder name.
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
