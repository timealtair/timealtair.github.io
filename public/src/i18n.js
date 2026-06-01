// Localized UI strings, kept out of markup and code so every other file
// stays ASCII (the lint rule: no non-ASCII codepoints in code, moved to
// i18n). This is the single file allowed to hold non-ASCII text. The
// document language is Russian (see index.html: <html lang="ru">).

/** @type {Record<string, string>} */
export const strings = {
  docTitle: 'Cloth Simulation — WebGPU XPBD',
  gravityLabel: 'Включить гравитацию',
};

// Fill each [data-i18n="key"] element's text (and the document title) from
// `strings`, via textContent (never innerHTML) so a value cannot inject
// markup.
export function applyI18n(root = document) {
  const nodes = root.querySelectorAll('[data-i18n]');
  for (const el of nodes) {
    const key = el.getAttribute('data-i18n');
    if (key && Object.prototype.hasOwnProperty.call(strings, key)) {
      el.textContent = strings[key];
    }
  }
  if (strings.docTitle) document.title = strings.docTitle;
}
