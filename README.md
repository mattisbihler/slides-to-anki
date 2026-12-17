# Slides → Anki Picker

Static site (HTML, CSS, ES modules), no build step.

## Files
- `index.html` — page structure and CDN libraries (`pdf.js`, `pdf-lib`, `JSZip`, `sql.js`)
- `styles.css` — styling (light and dark mode)
- `js/` — modular ES scripts (`main.js` entry point, `prompt.js`, `state.js`, `cards.js`, `storage.js`, `export.js`, `ankiconnect.js`, `ui.js`)
- `AGENTS.md` — architecture map and invariants for coding agents

## Deploy on GitHub Pages
1. Create a repo, add all files and the `js/` folder to the root of `main`.
2. Settings → Pages → Source: "Deploy from a branch" → `main` / `(root)` → Save.
3. Open `https://<user>.github.io/<repo>/`.

For local testing, serve over HTTP (e.g. `python3 -m http.server 8000`) because ES modules do not load over `file://`.

## Use
1. Click **+ Subject** to create a tab and choose its target Anki deck (`Uni::Math` makes a subdeck). You can create multiple tabs targeting the same Anki deck (or click **+ New day**) to make cards on different days without double-importing.
2. Add a PDF (or several) per tab. Set slides per batch (20–30 works well).
3. Per batch click **Prompt + PDF**: the prompt is copied and the PDF part downloads. In your chatbot paste the prompt and attach the PDF.
4. Paste the answer into the batch's box. Cards appear next to their slides.
5. Tick the cards you want, then click **Download .apkg**, **Download .txt**, or **Send to Anki** (when AnkiConnect is enabled).

## Optional: AnkiConnect
1. Install AnkiConnect (add-on code `2055492159`) in Anki and keep Anki running.
2. Click **AnkiConnect** in the top bar, check **Enable AnkiConnect**, and add your site origin (shown in the panel) to `webCorsOriginList` in *Tools → Add-ons → AnkiConnect → Config*.
3. When connected, you can pick existing decks when creating a tab, see which cards are already in the selected deck (`✓ In Anki`, `≈ In Anki (front)`, or `New`), use **Select new**, and export directly with **Send to Anki** (skipping duplicates and uploading screenshots automatically).

Everything stays in your browser (localStorage + IndexedDB).