// Tauri's own switch for this freezes the prototype in every web view, Google's pages included,
// so the app freezes it for its own page only. Imported before anything else.
Object.freeze(Object.prototype);
