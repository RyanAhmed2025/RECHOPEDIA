# Rechopedia — Screenshot & Accessibility Position Map

Captured from the rebuilt `dist/Rechopedia.exe` on Windows 11 at **1084 × 644 px**. This map records the visible launch state and the UI anchors used to adjust controls, panels, and overlays. Coordinates are approximate screen pixels from the captured window; selectors and accessible names are the stable references.

## Screen zones

| Region | Approximate bounds (x, y, w, h) | Host / UI anchor | Purpose |
|---|---:|---|---|
| Rython title bar | `0, 0, 1084, 56` | `#titleBar` | Drag area, app identity, host toolbar, theme, window controls |
| Left library panel | `0, 56, 300, 588` | `#sidebarLeft` → `#rch-left-host` → `.rch-left` | Library controls, search, navigation, virtual list and footer |
| Reader panel | `300, 56, 784, 588` | `#mainArea` → `#rch-main-host` → `.rch-main` | Reader/editor, title metadata, outline and reading preferences |
| Reader toolbar | `300, 56, 784, 48` | `#rch-main-host .rch-top` | Document title/date/words, match stepper, outline, `Aa`, edit/save |
| Reader content | `300, 104, 784, 540` | `#rch-scroll` → `#rch-doc` | Markdown rendering or editing surface |

## Control positions and accessible names

Coordinates are approximate centers, useful for visual orientation. Prefer the listed IDs/labels when automating or updating layout.

| Approx. center | Visible / accessible control | Anchor | Behavior |
|---:|---|---|---|
| `x≈39, y≈28` | Choose/change library (folder icon) | Rython title pill | Opens the native folder picker |
| `x≈79, y≈28` | Save (save icon) | Rython title pill | Host placeholder action |
| `x≈119, y≈28` | Toggle Left Sidebar | Rython title pill | Opens/closes library panel |
| `x≈159, y≈28` | Action D (plus) | Rython title pill | Host demo dialog |
| `x≈492, y≈27` | RECHOPEDIA title | `#centerPill .app-title` | Double-click opens Unibar |
| `x≈932, y≈28` | Right sidebar toggle | Rython title pill | Host right panel toggle |
| `x≈972, y≈28` | Settings | `window.rchOpenSettings()` | Opens Rechopedia settings; also `Ctrl+,` / `//settings` |
| `x≈1037, y≈28` | Theme toggle | `#btnTheme` | Switches Rython’s dark/light theme |
| `x≈150, y≈81` | Library menu | `#rch-libname` | Library folder, Explorer, new folder, reindex, settings |
| `x≈244, y≈83` | Import Markdown | `#rch-add` | Native file picker |
| `x≈273, y≈83` | New note | `#rch-new` | Creates note in current folder |
| `x≈149, y≈120` | Search library | `#rch-q` | Search input; `Ctrl+F` focuses it |
| `x≈99, y≈157` | Library / Favorites + count | `.rch-seg button` (`data-m`) | Favorites are reorderable by dragging |
| `x≈243, y≈157` | Sort | `#rch-sort` | Name, modified, opened |
| `x≈299, y≈350` | Resize divider | `#rch-resize` | Drag to change remembered left-pane width |
| `x≈1024, y≈80` | Outline | `#rch-ol` | Toggle document outline (`Ctrl+J`) |
| `x≈1057, y≈80` | Reading preferences | `#rch-aa` | Font, size, and line width controls |
| `x≈692, y≈355` | Choose Library Folder… | `#rch-first` | First-launch library picker |
| `x≈25, y≈627` | Document count / index status | `#rch-foot` | Footer status and indexing progress |

## Accessibility and responsive notes

- The library list is keyboard-focusable as `#rch-list`. Use Up/Down to move, Enter to open, Left/Right to collapse/expand folders, F2 to rename, and Delete to remove.
- `#rch-q` accepts search text; Arrow Up/Down moves suggestion/result focus, Tab accepts the first suggestion, Enter steps through matches, and Escape clears or closes.
- Reader controls are exposed as named buttons: Outline (`#rch-ol`), Reading preferences (`#rch-aa`), Edit (`#rch-ed`), Save (`#rch-sv`), and Close (`#rch-cl`).
- Rechopedia overlays use settings `z-index: 8000`, menu `9600`, confirmation `9500`, and toast `9700`. Rython’s native dialog remains in its own host layer.
- Width and exact coordinates vary with window size and display scaling. Keep IDs and accessible labels stable; use the zones above as a visual map rather than hard-coded automation coordinates.

## Screenshot observation

The captured launch screenshot shows the first-run welcome reader, expanded library pane at approximately 300 px, dark theme, top toolbar, and settings button in the fixed right pill. The library is empty until a folder is selected.


## v2 refinement updates

- Titlebar drag uses Rython's original `#titleDragZone` and `start_drag('move')` path. The default cursor stays normal; a held press shows the grabbing hand. Controls and the Unibar keep their original behavior.
- Double-click maximize/restore uses Rython's original `WindowApi.maximize_toggle()` implementation. The added window subclass has been removed. The app shell keeps an 8 px corner radius when maximized, and edge resize overlays are removed.
- The title uses an inline vector book mark whose stroke follows Rython's theme accent. The favicon is a transparent theme-colored vector mark, so no rounded-square image border or shadow is shown.
- Settings > General now contains **Unibar search shortcut**. Focus that button and press a modifier + key; Escape cancels. Known application and Windows shortcuts are rejected.
- Search hit ordering now groups headings H1–H6 before body matches within each document, while retaining the document's ranking tier. See Rechopedia_Search_Architecture.md for token, tier, and navigation details.
- The native app window and executable use a transparent, unboxed turquoise book-mark `.ico`; the in-app mark remains theme-adaptive vector artwork.
- The Rechopedia content tokens explicitly follow Rython's light and dark theme values. The centered title has its own double-click handler for Unibar; double-clicking empty titlebar space still toggles maximize/restore.
- Dark mode uses Rython cyan for selection, focus, bookmark, highlight-control, and Markdown file icons. Pressed and active controls use a filled cyan treatment.
- Unibar arrow keys move selection without opening a result. Enter opens the selected match; while the search stays open, arrows can select another result and Enter opens it again. A further Enter or the close button clears search marks.
- Favorites show a count and can be reordered by dragging. The document overview opens scrollable preview cards; arrow keys move through the grid, Enter opens a card, and Escape closes it.
- Comments from all indexed Markdown files are grouped with the current document's comments first. Clicking a quote from another document opens it and jumps to its anchored passage.
- Image insertion stores a rendered image and editable source beside the Markdown file; the API verifies both writes and reports size or storage errors.
- Placed images are draggable in the reader. Drop on a paragraph to move the Markdown image before it and set left/right text wrap; the hovered image's **Adjust** button reopens crop, size, layout, and caption controls.
- The Rython folder control opens the native library folder picker rather than a placeholder action.
- On first launch, Import asks for a library folder before showing the Markdown picker. Backend imports reject calls without a library using a clear error.
