# Slides → Anki Picker

Turn lecture slides into reviewable Anki flashcards.

Slides → Anki Picker is a small web app for working through lecture PDFs in batches. It gives you a tailored prompt and a PDF slice to use with the AI assistant of your choice, turns the response into editable cards linked to their source slides, and exports the cards for Anki.

**No account or backend required.** Your PDFs, cards, and settings stay in your browser.

Use a modern browser with an internet connection to load the app's CDN-hosted libraries. An AI assistant is used separately; the app does not require a particular provider.

## How it works

1. **Organize your material.** Create a subject, choose an Anki deck name, and add one or more PDFs. Split a subject into sessions for separate lectures or study days.
2. **Prepare a batch.** The app divides the slides into manageable batches, with a little overlap for context. Adjust batch size and chapter borders as needed.
3. **Generate cards with your AI tool.** Copy the batch prompt and download its PDF slice. Give both to an LLM, then paste its JSON response into the app. The app does not call an AI service itself.
4. **Review and edit.** Check the cards against their slides, edit their text, choose which cards to keep, and add screenshots when useful. Prompt settings let you tune card style, length, focus, and types.
5. **Export to Anki.** Download an `.apkg` deck, download a text file or ZIP, or optionally send cards directly to Anki with AnkiConnect.

## Try it

[Open Slides → Anki Picker](https://mattisbihler.github.io/slides-to-anki/)

## Export options

| Option | What you get |
| --- | --- |
| **Download .apkg** | A ready-to-import Anki deck, including card formatting and attached screenshots. |
| **Download .txt** | An Anki-importable text file. If cards include screenshots, the app creates a ZIP with the media files. |
| **Send to Anki** | Direct card transfer through AnkiConnect, with deck matching and duplicate checks. This option is available when AnkiConnect is enabled and connected. |

AnkiConnect is optional. `.apkg` and `.txt`/`.zip` exports do not depend on Anki being installed or running.

## Optional: connect Anki

To choose existing decks, check card duplicates, or send cards straight to Anki:

1. Install the [AnkiConnect add-on](https://ankiweb.net/shared/info/2055492159) in Anki and keep Anki running.
2. In the app, open **AnkiConnect** and enable it. Connect to `http://127.0.0.1:8765` (the default AnkiConnect address).
3. In Anki, open **Tools → Add-ons → AnkiConnect → Config**. Add the app's displayed origin to `webCorsOriginList`, save, and restart Anki.

The app can then load your deck list, show whether cards already exist, and skip duplicates when sending.

## Your data

The app stores settings and card text in browser `localStorage` and PDF/image data in IndexedDB. Data is kept in the current browser profile; it is not synced to a server. Clearing browser site data or switching browsers/profiles can remove or hide that data, so export cards you want to keep.

PDF files are processed in the browser. When you choose to use an external LLM, you provide that service with the prompt and PDF yourself.

## Project structure

- `index.html` — app shell and browser libraries
- `styles.css` — layout, colors, and light/dark themes
- `js/` — app modules for state, PDF handling, prompts, cards, exports, AnkiConnect, and UI

The project is plain HTML, CSS, and JavaScript ES modules. There is no build step.

## License

This project is released under the [MIT License](LICENSE) © 2026 Mattis Bihler.
