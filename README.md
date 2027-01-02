# Nothing Explorer 1.0

A minimal, Nothing OS-style file manager for Windows 11 — glass, dot-matrix, one red accent.
Built with Tauri 2 (Rust backend, plain HTML/CSS/JS frontend).

![Light](docs/01-light.webp)

## Download

- **Nothing-Explorer-1.0.zip** (2.3 MB): Unzip it and run `Nothing Explorer.exe`. Keep the files in it together.

Get it from [Releases](https://github.com/Mon4rch-os/Nothing-Explorer/releases/latest). It isn't code-signed, so Windows may warn the first time.

## New in 1.0

Version numbers start again at 1.0, together with Wothing OS. This is newer than 1.4.1.

- **Every Wothing OS theme**, in light and dark, with the corners and lettering that belong to each.
- **43PR's colours**, all 27: Nord, Gruvbox, Catppuccin, Tokyo Night, Rosé Pine, Kanagawa, Matrix and the rest.
- **Matches Wothing OS 1.0 properly.** Theme, corners, lettering and 43PR's transparency change along while it runs, and Settings
  says which theme it is. Your own corners and fonts come back when Wothing closes.
- **As default file manager, a new version takes over by itself** the first time you start it.

## Run it
Open **App**, keep `Nothing Explorer.exe` and `WebView2Loader.dll` together, run the exe.
If it ever fails to start while it's your default file manager, double-click
`Restore Windows Explorer.reg` (or run `"Nothing Explorer.exe" --restore-explorer`).

## Everything it does
**Browsing** · tabs (reopen closed, duplicate, close others) · new windows (Ctrl+N) · back/forward/up,
mouse back buttons · breadcrumb path you can type into (also `This PC`, `Recycle Bin`) · This PC with
drive capacity · Recycle Bin (restore, delete forever, empty) · pinned folders · live updates when other
apps change a folder.

**Icons** · Legacy (the original rings and squares, with plain sidebar dots), Squares, Dot matrix, or Tags — Settings › Item icons

**Views** · details, list, and icons in 4 sizes with picture thumbnails (Ctrl+wheel, Ctrl+Shift+1–6) ·
sort by any column (right-click headers to choose columns) · group by type, date or size · item checkboxes ·
preview pane for pictures, video, audio, PDFs and text, with details (Alt+P).

**Files** · open, open with…, run as administrator, print · new folder / text / markdown / empty file ·
rename (inline; F2 on several renames them all) · cut/copy/paste that works with Windows Explorer both ways ·
drag and drop between tabs, folders, the sidebar and breadcrumbs · drop files in from Explorer or the
desktop · move/copy with progress, speed, time left and cancel · ask/replace/skip/keep both on name clashes
(replaced items go to the Recycle Bin) · undo/redo for rename, move, copy, new, delete, restore ·
delete to Recycle Bin or forever (Shift+Del) · compress to ZIP · extract ZIP/7z/TAR · create shortcut ·
set as wallpaper · copy as path · open in Terminal · show in Windows Explorer · properties (size counting,
dates, read-only/hidden) and Windows' own Properties dialog · search the folder as you type, or press
Enter to search all subfolders (wildcards like `*.png` work) · box selection, select all/none/invert ·
default file manager option (folders, drives, Win+E).

**Themes** · every Wothing OS theme in light and dark · 43PR's 27 colour presets · Match Wothing OS live · all 25 DotBar themes (Nothing, Nothing dark, Sakura, Sakura glass, Sakura night, Midnight,
Forest, Ocean, Sunset, Lavender, Mono, Mono dark, Gold, Mint, Cherry, Misty forest, Graphite, Paper,
Nord, Dracula, Solarized, Matcha, Coral, Neon, Rose gold) · From my wallpaper · Follow DotBar (mirrors
DotBar's current theme live, read from %APPDATA%\DotBar\settings.json) · Schedule mode (light/dark
by time of day, like DotBar) · themes crossfade instead of snapping · Theme menu under •••.

**Look and motion** · Windows 11 Mica / Mica Alt / Acrylic glass · light, dark, system · 7 accents ·
pages slide and blur, a highlight pill springs under the pointer, the active-tab pill glides, titles
flicker on in dot matrix, rows cascade, deletes fold away, new items pop in, menus and sheets spring open,
dot-matrix loaders and capacity bars · ~70 settings, all live and searchable (Ctrl+,).

## Shortcuts
Settings → System → Keyboard shortcuts lists them all.

## Build from source
`build.bat` (needs Rust and Node). The included workflow also builds it on GitHub.

## Not included
Windows' full shell right-click menu (use *More options → Show in Windows Explorer*), dragging files
*out* to other apps, OneDrive status icons, network browsing, Libraries, RAR files.

## Pictures

![Lagoon theme from wothing os](docs/02-lagoon-theme-from-wothing-os.webp)

![Matching wothing os in 43pr nord](docs/03-matching-wothing-os-in-43pr-nord.webp)

![Theme gallery](docs/04-theme-gallery.webp)

## Licence

MIT, see `LICENSE`. Doto and Space Mono are under the SIL Open Font License, see `src/fonts`.

## The family

[Wothing OS](https://github.com/Mon4rch-os/Wothing-OS) · [Nothing Browser](https://github.com/Mon4rch-os/Nothing-Browser) · [Something Browser](https://github.com/Mon4rch-os/Something-Browser) · [Hearth](https://github.com/Mon4rch-os/Hearth) · [Nothing Terminal](https://github.com/Mon4rch-os/Nothing-Terminal) · [Nothing Text](https://github.com/Mon4rch-os/Nothing-Text) · [DotBar](https://github.com/Mon4rch-os/Dot-Bar)

Website: https://mon4rch-os.github.io/

This is an independent fan project. It is not affiliated with Nothing Technology or Microsoft.
