# Slides → Anki Picker

Single-file site (`index.html`), no build step.

## Deploy on GitHub Pages
1. Create a repo, add `index.html` (and this README) to the root of `main`.
2. Settings → Pages → Source: "Deploy from a branch" → `main` / `(root)` → Save.
3. Open `https://<user>.github.io/<repo>/`.

## Use
1. Add a PDF (or several) per subject tab. Set slides per batch (20–30 works well).
2. Per batch click **Prompt + PDF**: the prompt is copied and the PDF part downloads. In your chatbot paste the prompt and attach the PDF.
3. Paste the answer into the batch's box. Cards appear next to their slides.
4. Tick the cards you want, then **Download .txt** and import it in Anki. Tab name = deck name (`Uni::Math` makes a subdeck).

Everything stays in your browser (localStorage + IndexedDB).
