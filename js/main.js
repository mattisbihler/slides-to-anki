import { S } from './state.js';
import { initAnkiListeners, connectAnki } from './ankiconnect.js';
import { initExportListeners } from './export.js';
import { initUIListeners, render, upd } from './ui.js';

initAnkiListeners({ onUpdate: upd });
initExportListeners({ onUpdate: upd });
initUIListeners();
render();
if (S.anki.enabled) connectAnki({ silent: true });