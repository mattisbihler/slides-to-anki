# AGENTS.md

Static ES-module web app (no build step, no package manager). Must run on GitHub Pages with relative paths.

## Local testing
ES modules require HTTP(S) (opening `index.html` via `file://` will block module imports):
`python3 -m http.server 8000`

## File map
- `index.html` — static DOM shell, CDN globals (`pdfjsLib`, `PDFLib`, `JSZip`, `initSqlJs`), loads `js/main.js`.
- `styles.css` — all styles (light/dark CSS variables via `prefers-color-scheme`).
- `js/main.js` — entry point; registers listeners, calls `render()`, auto-connects AnkiConnect if enabled.
- `js/prompt.js` — `PROMPT` string (`String.raw`); isolated so edits elsewhere do not load prompt prose.
- `js/state.js` — `$`, `uid`, `h`, `todayStr`, `save2`, `S`, `save`, `sub`, `currentDeck`, `P`, `activeCard` accessors, `toast`.
- `js/cards.js` — `sanitizeHtml`, `cardPages`, `formatSlideRange`, `batches`, `cnt`, `parseSlideList`, `parse`, `htmlForAnki`, `stripHtml`.
- `js/storage.js` — IndexedDB (`ankipick` / store `f`), PDF.js worker/rendering/observers, image blob URLs/helpers, `pdfPart`.
- `js/export.js` — `buildCardSides`, `selectedCards`, `arrayBufferToBase64`, `.apkg` (`#dlapkg`) and `.txt`/`.zip` (`#dltxt`) exports.
- `js/ankiconnect.js` — optional AnkiConnect runtime (`AC`), RPC (`acCall`), deck sync/cache, card badges, panel UI, direct send (`#sendanki`).
- `js/ui.js` — tabs, modals, setup panel, card editor, drag-cropper, review loop, `upd`, DOM event wiring.

## Dependency rule (no cycles)
`prompt.js` → `state.js` → `cards.js` / `storage.js` → `export.js` → `ankiconnect.js` → `ui.js` → `main.js`.
Lower modules (`ankiconnect.js`, `export.js`) trigger counter refreshes via the `onUpdate` callback passed from `main.js`.

## Invariants
- Persistence keys: `localStorage.ankipick`, IndexedDB DB `ankipick` (v1, object store `f`, image keys prefixed with `img_`).
- Relative asset URLs only (no leading `/`).
- AnkiConnect is strictly optional; `.apkg` and `.txt`/`.zip` exports must work with AnkiConnect disabled or unreachable.
- Do not change CDN versions or `PROMPT` escaping (`\\(`, `\\[`, `\"`, `\\`) unless explicitly requested.