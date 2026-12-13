# Rechopedia platform port research

**Research snapshot: 13 December 2026**

## Recommendation

Keep the existing Python services and HTML/CSS/JavaScript application as the shared product layer. Port the native host separately for each platform; do not start by rewriting Rechopedia in Swift and Kotlin.

- **macOS:** use pywebview's Cocoa host and WKWebView, with a normal native window. Remove Rython's Windows traffic-light buttons and frameless-window behavior on macOS. Reuse the current reader and feature UI, then add macOS menus, keyboard conventions, file dialogs, and window behaviors through a platform adapter.
- **Android:** first make the shared reader genuinely responsive and touch-friendly, then package the Python/webview application with pywebview's Android path. Replace Windows file paths and dialogs with Android's Storage Access Framework (SAF) through a small native bridge. This is the shortest reuse path, but SAF and lifecycle integration are the main engineering risk.
- **Avoid a full native rewrite for the first releases.** SwiftUI/AppKit and Kotlin/Compose would give the best native interaction, but duplicate the current interface and require reimplementing or bridging the Python library, annotation store, importer, and search behavior. Revisit a native shell only if the webview route fails device testing or native platform distribution becomes a product requirement.

This is a feasibility recommendation, not a claim that Android or macOS builds already exist. The current release is Windows-specific and needs platform-specific source work and native-device validation.

## Android: touch first, then adapt to window size

Android layouts should respond to the **current app window**, rather than assuming a particular phone or tablet. Window size classes change with rotation, split screen, fold/unfold, and desktop windowing. Android recommends adaptive layouts and canonical list-detail patterns for this reason ([adaptive app guidance](https://developer.android.com/develop/adaptive-apps), [window size classes](https://developer.android.com/develop/adaptive-apps/guides/use-window-size-classes), [adaptive do's and don'ts](https://developer.android.com/develop/adaptive-apps/guides/adaptive-dos-and-donts)).

### Phone layout

- Use a single-pane flow: library/search → document → back to the same library state. The document should not be squeezed beside a narrow library rail.
- Put primary actions in a bottom navigation/action area or a compact top bar. Keep the reading surface dominant and the controls reachable one-handed.
- Make controls at least 48 dp in their interactive bounds; add spacing between adjacent destructive or high-frequency actions. Do not rely on hover, right-click, or drag-only workflows.
- Replace hover hints with persistent labels or accessible tooltips. Keep font scaling, screen-reader names, focus order, keyboard navigation, selection handles, and system back behavior.
- Use a touch-sized search field, explicit clear/close affordances, and a full-width result sheet. Retain the existing result ordering and highlight behavior.

### Tablet, foldable, and desktop-window layout

- Use a list-detail layout when the available width supports it: library and document side by side, with a draggable or preset divider. Collapse to one pane at narrow widths.
- Keep comments and outline as a supporting pane or bottom sheet; do not let them permanently steal reading width on a portrait tablet.
- Recompute the layout as the app window resizes. Test fold hinges and posture changes so text or primary controls do not land under a hinge.
- Keep the current keyboard shortcuts and add Android keyboard/accessibility equivalents; mouse and trackpad support should remain usable in desktop windowing.

### Packaging and storage

pywebview documents Android support using its Android WebView backend and Buildozer packaging, but explicitly notes that Android has no window manipulation, multi-window, or file-dialog support ([pywebview Android support](https://pywebview.idepy.com/en/blog/pywebview5), [installation options](https://pywebview.idepy.com/en/guide/installation)). Rython currently depends on Windows APIs, native file dialogs, `os.startfile`, Explorer, and filesystem paths, so this port needs a real platform boundary rather than a build-flag-only change.

Use SAF's `ACTION_OPEN_DOCUMENT` / `ACTION_CREATE_DOCUMENT` for individual documents and `ACTION_OPEN_DOCUMENT_TREE` only when users intentionally select a library directory. SAF lets users grant access through the system picker without broad storage permissions; persist URI grants only for libraries that should remain linked ([Android document and file access](https://developer.android.com/training/data-storage/shared/documents-files), [document provider guidance](https://developer.android.com/guide/topics/providers/document-provider)). Decide explicitly between:

1. **Imported library copy (recommended default):** copy chosen content into app-managed library storage, then offer export/share. This is predictable offline and avoids revoked external URI access.
2. **Linked SAF library (advanced):** retain the user's chosen tree URI and persist permission. Handle providers that are cloud-backed, slow, read-only, or unavailable offline.

The current Python packages also need a platform audit: `watchdog` observers and `send2trash` are desktop-oriented, and Windows shell calls have no Android equivalent. Use SAF-aware operations and lifecycle-safe background work; don't block the WebView/UI thread while importing hundreds of files. Validate the Android build on physical ARM64 devices, a small phone, a large phone/foldable, and a tablet in portrait, landscape, split screen, and desktop windowing.

### Android trade-offs

| Route | Strengths | Costs and risks | Judgment |
|---|---|---|---|
| pywebview + shared web UI + SAF bridge | Reuses the reader, search, CSS, and Python conversion logic; shortest route to a testable APK | Android packaging toolchain, lifecycle, file URI bridge, dependency compatibility; no native window/file dialogs | Best first prototype if the current visual language is to be preserved |
| Kotlin/Compose shell + WebView + Python service | First-class Compose navigation, accessibility, SAF and lifecycle; shared web reader can remain | More bridge code and Android-specific plumbing; Python packaging still needs a deliberate solution | Best fallback if pywebview Android integration proves brittle |
| Full Kotlin/Compose rewrite | Most native touch, adaptive navigation, and platform integration | Reimplements a large product surface and splits future feature work | Not efficient for the first Android port |

## macOS: retain the Python/web product, restore native window conventions

pywebview supports macOS through Cocoa and `WKWebView`, and exposes the native `NSWindow` and web view for platform integration ([pywebview platform overview](https://pywebview.idepy.com/en/guide/), [native window API](https://pywebview.idepy.com/en/guide/api)). The current HTML title bar owns custom minimize/close buttons and Rython's Windows frameless/maximize logic. On macOS, the app should use a normal titled window so macOS owns the red/yellow/green controls and standard window menu behavior.

### Recommended macOS host

- Keep Python/Flask and the shared frontend for the first port. Add a Darwin host module for startup, menu commands, open/save panels, external file opening, and native-window settings.
- Remove the custom traffic lights and Windows title-bar drag/resize code on macOS. Do not simulate the traffic lights in HTML. Place Rechopedia actions in a native toolbar or content toolbar while leaving the titlebar region native.
- Use Cocoa `NSWindow` only where pywebview settings are insufficient; keep AppKit customizations narrow and isolated. SwiftUI's toolbar/titlebar placement APIs are an option if a native wrapper becomes necessary ([SwiftUI window toolbar placement](https://developer.apple.com/documentation/swiftui/toolbarplacement/windowtoolbar), [AppKit integration](https://developer.apple.com/documentation/appkit)).
- Map `Command` shortcuts and menu items to the existing app commands. Use the macOS Open/Save panels and Finder reveal/open APIs instead of Windows Explorer calls.
- Build on macOS. Ship separate Apple Silicon and Intel builds, or a universal binary only after checking every bundled Python/native dependency for both architectures.

### Swift versus Python judgment

| Host approach | Good | Bad | Recommendation |
|---|---|---|---|
| pywebview/Cocoa + current Python backend | Highest reuse; native WebKit, file panels, NSWindow access; minimal feature divergence | Python runtime and native dependencies must be packaged for macOS; platform code still required | Start here |
| SwiftUI/AppKit host + shared web frontend | Native menus/titlebar/window lifecycle; clear macOS fit; can wrap the web reader | Adds a second host/bridge and Swift maintenance; does not remove Python backend packaging needs | Consider only if deep macOS integration is worth the extra host |
| Rewrite in Swift | Strongest native feel and platform APIs | Reimplements document engine, index/search, annotations, import/export, and settings | Not justified for the first port |

Direct distribution requires a Developer ID signature and Apple notarization for smooth Gatekeeper installs; App Store distribution uses Apple's separate submission path ([distribution overview](https://developer.apple.com/documentation/technologyoverviews/distribution), [notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution), [signed distribution](https://developer.apple.com/documentation/xcode/creating-distribution-signed-code-for-the-mac/)). Plan a macOS CI runner with signing credentials held as secrets, hardened runtime, notarization, stapling, and a clean-machine install check.

## Shared architecture changes before either port

1. Move native functions behind an explicit adapter interface: `open_files`, `choose_library`, `open_external`, `reveal_file`, `print`, `save_pdf`, `window_state`, and `platform_shortcut`. Keep the web app unaware of Win32/AppKit/Android details.
2. Store a library through a storage-provider interface rather than assuming every library is a normal local path. Windows/macOS use filesystem paths; Android may use app-private storage or SAF URIs.
3. Split app state and search/index operations from the Rython HTML shell. Keep current Rechopedia layout responsive, with phone/tablet breakpoints and touch targets, while retaining desktop behavior.
4. Define migration/import behavior: imported originals, in-memory or app-cache text projections, images, annotations, and settings must stay associated after moving a library.
5. Keep platform-specific build and smoke-test pipelines separate. Windows `.exe`, macOS `.app`/`.dmg`, and Android `.apk`/`.aab` are distinct release artifacts; a Windows build cannot produce the final notarized Mac app or Android package.

## File import, PDF reading, and PDF output

The converter handles TXT, ODT/FODT/OTT/ODF text, DOCX, HTML, Org, reStructuredText, AsciiDoc, and TeX. PDF files already under the chosen library are discovered automatically and sorted after other files. Rechopedia now embeds Mozilla PDF.js to show the original PDF inside the reader, with the native viewer's page, zoom, find, and print controls. PDF originals remain unchanged; text projections are generated in memory, and optional OCR projections live in the app cache rather than creating extra Markdown files in the library.

Readable PDF text layers can be shown separately. For scans or broken font maps, the user can run bundled Tesseract.js OCR (English and Bengali), watch page progress, and edit a separate Markdown copy. The OCR view stays focused on text; reopen the PDF from the library to return to the original pages. OCR creates page headings and uses text-size and uppercase heuristics to approximate heading levels and emphasis; its result is searchable but should be checked against the page image. The export/print action still uses the rendered reader DOM and print media CSS, so Markdown syntax is not printed; users choose **Save to PDF** in the OS print dialog or select a physical printer.

The Windows one-file executable includes the Python runtime, PDF.js/Tesseract assets, and Microsoft's signed Evergreen WebView2 offline installer. It checks both per-user and per-machine runtime registration, installing WebView2 per-user only if absent; the shared Evergreen runtime then receives Microsoft's updates. This covers Windows 10/11 x64 machines without Python or a preinstalled WebView2 runtime. The fixed-runtime alternative would add over 250 MB and would require Rechopedia to ship updates for browser security fixes, so the self-updating Evergreen installer is used. PDF.js/Tesseract licenses and Microsoft runtime attribution are recorded in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). WebView2's print APIs are Windows-specific ([WebView2 print APIs](https://learn.microsoft.com/en-us/microsoft-edge/webview2/how-to/print)).

## Suggested delivery sequence

1. **Cross-platform seam:** define host/storage adapters and move Windows-only calls out of shared logic.
2. **PDF import/print on Windows:** verify imported source copies, page headings, selection/search jumps, system PDF open, print preview, and Save to PDF on a clean Windows 11 machine.
3. **macOS host proof:** run from source on Apple Silicon, restore native traffic lights/menu/shortcuts, verify open/save dialogs and external PDF, then package/sign/notarize.
4. **Android responsive proof:** first run the web UI at phone/tablet ratios in browser emulation, then package an APK and implement SAF import/copy/export; validate lifecycle, orientation, screen reader, keyboards, and large libraries on real hardware.
5. **Release gates:** no platform is “ported” until its builds install and launch without developer tools, paths remain confined to the chosen library, and import/search/annotation/export survive app restarts.
