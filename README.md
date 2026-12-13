<p align="center">
  <img src="Assets/Rechopedia.png" alt="Rechopedia logo" width="150">
</p>
<h1 align="center">Rechopedia</h1>
<p align="center"><strong>Your Markdown library, made for reading.</strong><br>
Find a note, settle into it, and keep your reading flow on your own PC.</p>

<p align="center">
  <a href="release/Rechopedia-x86-v1.0.0">Download for Windows</a> ·
  <a href="LICENSE.md">License</a>
</p>

---

Rechopedia opens a folder of Markdown files as a focused reading library. Documents stay in that folder. Search indexes, reading notes, and preferences stay on your PC; inserted images are saved beside their document.

## What it does

- Search across document titles, headings, and text, with keyboard navigation and match highlighting.
- Read in a clean view, then add highlights, comments, and bookmarks without changing the source text.
- Insert, crop, resize, wrap, and reposition images in the document.
- Keep favorites, browse visual previews, and return to your last reading position.
- Switch between dark and light themes.

## Start reading

1. Download [Rechopedia for Windows](release/Rechopedia-x86-v1.0.0) and run it.
2. Choose the folder that contains your `.md` files. Rechopedia indexes the folder in place.
3. Search or browse your library and open a document.

The executable includes its Python runtime. Windows 11 with the Microsoft Edge WebView2 Runtime is required to display the app window; most current Windows 11 installations already have it.

## Build from source

Use Windows with Python and install the project and packaging dependencies:

```powershell
python -m pip install -r requirements-build.txt
python -m PyInstaller --noconfirm --clean Rechopedia.spec
```

PyInstaller writes `dist/Rechopedia.exe`. The spec packages the app icon and browser-facing assets into a single executable.

To run the app from source instead:

```powershell
python -m pip install -r requirements.txt
python rython.py
```

## Project files

- `rython.py` — Windows window shell and local Flask server
- `rechopedia/` — library, search, rendering, and reader UI
- `docs/` — search architecture and interface map
- `release/Rechopedia.exe` — portable Windows build

Rechopedia uses the Rython desktop shell and is distributed under the terms in [LICENSE.md](LICENSE.md).
