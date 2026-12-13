<div align="center">
  <img src="rechopedia/logo.svg" alt="Rechopedia" width="76" height="76">
  <h1>Rechopedia</h1>
  <p><strong>Your documents, in one calm and capable reading space.</strong></p>
  <p>Local-first reading · Ranked search · PDF and OCR · Clean export</p>
  <p><strong>Version 1.1.1 · Windows 11</strong></p>
</div>

---

Rechopedia brings a searchable personal library, a focused document reader, annotations, and PDF tools together in a desktop app built on the Rython container. Your library stays in ordinary files on your device.

## A look inside

These are screenshot slots for the release page. Replace each placeholder with a real capture, keeping the image paths or updating them to match your files.

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/library-placeholder.svg" alt="Library screenshot placeholder" width="100%"><br><sub>Library and favorites</sub></td>
    <td align="center"><img src="docs/screenshots/reader-placeholder.svg" alt="Reader screenshot placeholder" width="100%"><br><sub>Markdown reading and editing</sub></td>
  </tr>
  <tr>
    <td align="center" colspan="2"><img src="docs/screenshots/pdf-placeholder.svg" alt="PDF screenshot placeholder" width="66%"><br><sub>Original PDF view, search, OCR, and export</sub></td>
  </tr>
</table>

## Made for real document work

- **One library, many formats.** Browse Markdown, text, office documents, and PDFs from a chosen local folder.
- **Search that follows your work.** Find content across readable files, with Markdown ranked first. When a PDF is open, its own search can jump through matches in the document.
- **Read PDFs in their original layout.** OCR is optional; when needed, it can produce editable Markdown alongside the untouched original.
- **Keep useful context.** Add highlights, notes, and favorites while reading.
- **Export what you see.** Create a rendered PDF or print the reader view without Markdown syntax.
- **Stay in control of your files.** Imported originals and editable documents remain local and accessible outside the app.

## Windows 11 release

The 64-bit release is a single executable. It includes the Python application runtime and Rechopedia assets; it uses the shared Microsoft Edge WebView2 Evergreen Runtime available on Windows 11 rather than bundling a second browser runtime. If WebView2 has been removed from a PC, install or repair the Evergreen Runtime before opening Rechopedia.

The release executable is attached separately to the GitHub Release. Source archives intentionally omit generated build folders and release binaries.

## Running on a legacy Windows PC

The Windows 11 executable may also run on an updated 64-bit Windows 10 PC. For the best chance of success, use Windows 10 version 22H2 with current updates, install the Microsoft Edge WebView2 Evergreen Runtime if it is missing, then open the Windows 11 executable. Windows 11 includes this shared runtime by default; some Windows 10 systems do not. Microsoft's [WebView2 download page](https://developer.microsoft.com/microsoft-edge/webview2/) provides both an online bootstrapper and an offline installer.

For a fresh Windows 10 PC or a 4 GB RAM system, use **`Rechopedia-Legacy-Win10-v1.0.1.exe`**. It is a single executable containing the app, Python runtime, assets, and Microsoft's signed offline WebView2 installer. It installs the shared runtime only if it is missing, so it works without a network connection and avoids requiring a separate setup file. Its About panel identifies it as **1.0.1**. The first launch may take a few minutes and needs about 1 GB of free disk space while the app and runtime are prepared. OCR runs one page at a time; on a 4 GB PC, close other heavy applications before processing long PDFs.

## Build from source

Build on 64-bit Windows with Python 3.11 or newer:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-build.txt
pyinstaller --clean --noconfirm Rechopedia.spec
```

The executable is written to `dist\Rechopedia-1.1.1-Windows-11.exe`. The spec embeds the app UI, PDF.js, OCR engine, and OCR language data. The corresponding third-party notices and component licenses are included in the source tree.

Build the Windows 10 legacy executable with `build-windows10-lowram.ps1`. It downloads and verifies Microsoft's signed offline WebView2 installer, then embeds it into the one-file executable. The output is `release-legacy-win10\Rechopedia-Legacy-Win10-v1.0.1.exe`.

## Project map

| Path | Contents |
| --- | --- |
| `rython.py` | Rython desktop container and app startup |
| `rechopedia/` | Rechopedia interface, reader features, and local web assets |
| `rechopedia/vendor/` | Bundled PDF and OCR components with their licenses |
| `docs/` | Search and design notes, platform research, and third-party notices |
| `Rechopedia.spec` | Windows executable packaging recipe |

## License

Rechopedia's original source code and assets are **All Rights Reserved** under the proprietary terms in [LICENSE](LICENSE). No permission to copy, modify, redistribute, or create derivative works is granted by publication of this repository.

The included Rython container is governed separately by its original [Rython license](LICENSE.md). Portions of this software are based on [Rython](https://github.com/RyanAhmed2025/RYTHON), Copyright © 2025 Ryan Ahmed. The complete license and attribution terms remain in the repository. Other bundled components retain their own licenses; see [Third-party notices](docs/THIRD_PARTY_NOTICES.md) and the license files alongside them.

© 2026 Rechopedia contributors. All rights reserved.

