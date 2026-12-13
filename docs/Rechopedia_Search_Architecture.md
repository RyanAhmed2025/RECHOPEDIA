# Rechopedia Unibar Search Architecture

## Indexing

Python owns a disposable SQLite index and the filesystem watcher. Each Markdown file is parsed once into plain searchable text plus heading ranges (H1–H6), while retaining filename/path and YAML frontmatter values. Markdown delimiters, emphasis markers, link destinations, list markers, and code fence markers are removed; code contents remain searchable. Bengali text is NFC normalized, ZWJ/ZWNJ are ignored for matching, and offsets remain compatible with grapheme-safe snippets. The WebView only asks Flask for results; search never scans all files from JavaScript.

## Query pipeline

1. The Unibar is a single-line text field. Input is debounced by 140 ms and requests carry a sequence number so stale responses cannot replace newer results.
2. Punctuation and hyphens split into tokens. Case is folded; Bengali normalization mirrors the index. Stop words are ignored for long natural-language queries (including common English articles and conjunctions, plus common Bengali fillers).
3. **One token:** a document is returned only when the token occurs in indexed content, frontmatter, or its filename. Every accepted result has a real location or is explicitly a filename match.
4. **Short multi-token query:** all tokens must occur. An exact ordered token phrase is Tier 1; an unordered complete set is Tier 2. No partial unrelated files are appended.
5. **Sentence query (4+ tokens or 36+ characters):** meaningful keywords are matched first. All keywords are preferred; when there are more than two, a document may enter the fallback only at 60% coverage (minimum two keywords). This supports omitted/mistyped articles while still filtering weak matches.
6. Within a tier, more keyword coverage, closer token positions, filename hits, and repeated occurrences increase rank. Ties are stable by relative path. Filters (All, H1–H6, Body) constrain the same indexed ranges and report live counts.

## Result navigation and highlighting

Each result card carries a relative file path, matched heading level, heading index, hierarchy path, snippet, query tier, and keyword coverage. Snippets are generated in Python around a genuine hit and expand to avoid cutting Bengali grapheme clusters. The UI highlights query terms with escaped regular expressions and Unicode-aware matching; selecting a card or pressing Up/Down opens the associated file and scrolls to that heading/occurrence. Enter opens the selected card; Escape closes the overlay. Arrow navigation is intercepted only while the Unibar is active, so normal library and editor arrow behavior remains intact.

## Edge cases

- Hyphens and punctuation act as token boundaries, so `long-term` can match the words in either spacing form.
- Markdown syntax is excluded from searchable text; inline code and fenced code contents are included as plain text.
- Headings and body are tracked as separate ranges for filter chips; frontmatter values are included in the body range, while filenames are searchable metadata.
- Empty queries close the panel. A one-key query is valid but may be broad; the index caps per-document occurrences and total visible results to keep the UI responsive.
- Index refreshes are delta-based after watcher events; changing one note does not force a full library parse.
