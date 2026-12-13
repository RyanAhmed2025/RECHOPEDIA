# UniSearch flow and status

## Intended behavior

- `Alt+S` opens Rython's single-line Unibar. `input` events debounce for 140 ms, then call `uQuery` in `rechopedia/features.js`.
- `/rch/usearch` searches every indexed readable non-PDF file in the active library. It ranks Markdown first using ordered phrases, complete keyword sets, and sentence-style partial coverage; other readable formats follow in their own ranked group. Unmatched files are excluded.
- The result overview is rendered below the Unibar. Arrow keys move selection; Enter opens the selected result; the list button toggles the overview; Escape or the close button clears the query and highlights.
- PDFs are excluded from ranked results. With a PDF foreground, its embedded text uses PDF.js Find and highlighting independently, and Up/Down cycles its matches while the Unibar query remains active.

## Current implementation

- Ranked search is implemented in `core.usearch` (`rechopedia/core.py`) and exposed by `/rch/usearch` (`rechopedia/routes.py`). Markdown is prioritized; TXT and other indexed readable document formats are searched after Markdown. PDFs use native PDF.js Find only.
- UI dispatch, result rendering, keyboard navigation, document opening, and PDF.js jump helpers are in `rechopedia/features.js`.
- PDF.js text navigation and Find highlighting are separate from ranked results. The Unibar dispatches the foreground query without waiting for PDF.js initialization so a slow PDF cannot stall Markdown/text result display.
- The backup at `E:\CODEX-PROJECTS\Rechopedia-main\rechopedia` contains the older ranked search flow. It has the same general delegated input listener and result panel, but no foreground-PDF integration or later close guards.

## Investigation and verification

- The inert UI came from an exception during feature-bundle startup: the OCR cancel button handler was assigned before `app.js` mounted that button, halting the rest of the bundle before Unibar callbacks and listeners were installed. It now binds from `C.onMount`. The fallback poll also restarted a 140 ms debounce every 80 ms; it now schedules only when the value changes, with duplicate-value suppression.
- The packaged release was verified live: entering `Tiger` rendered ranked matches with highlighted terms; the first results were Markdown headings/body matches. Clicking the Unibar close control removed the search UI and result panel. Reopening the Unibar showed its empty placeholder, confirming the query does not persist after manual close.
- PDFs remain outside `/rch/usearch`. The foreground PDF query is sent to PDF.js Find separately, and PDF.js handles match highlighting/navigation while the ranked panel remains available for readable non-PDF files.
- Remaining verification: exercise a non-Markdown readable-file query, keyboard cycling/open, and library switching in a broader regression session. These are not known current blockers; this build's live check focused on the previously inert search and close/reset flow.

## Verification checklist

1. Open Unibar, type a query known to match multiple library Markdown files, and confirm only matching ranked results appear.
2. Arrow through results without opening; Enter opens the selected file; the query remains active until closed.
3. Close with X and Escape; verify the field, panel, and old highlights clear; reopen and search a different query.
4. With a Markdown file open, verify Markdown results lead and other readable formats follow.
5. With a PDF open, verify the same ranked text results remain available and PDF.js Find highlights/navigates the foreground PDF without adding it to ranked results.
6. Switch libraries during a pending query and verify no old-library result appears.
