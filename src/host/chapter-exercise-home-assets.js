/**
 * Assets of the chapter overview only. It reuses the approved palette and
 * star-map rules already present in CHAPTER_BANK_CSS, adds the final desktop
 * viewport lock (no wheel chaining / rubber-band bounce), and keeps the home
 * script tiny: galaxies are ordinary links, only paging is interactive.
 */
import { CHAPTER_BANK_CSS as BASE_CSS } from './chapter-exercise-assets.js'

const OVERRIDES = String.raw`
html { overscroll-behavior-y: none; }
.pdfdesk-textbook a.cx-galaxy,
.pdfdesk-textbook a.cx-shortcut { color: inherit; text-decoration: none; }
.pdfdesk-textbook a.cx-galaxy:focus-visible,
.pdfdesk-textbook a.cx-shortcut:focus-visible { outline: 2px solid var(--tb-accent); outline-offset: 4px; }
.cx-cap-sub .katex { color: inherit; font-size: 1.08em; }
.cx-kicker .katex { color: inherit; font-size: 1em; }
@media (min-width: 861px) and (min-height: 720px) {
  html, body.pdfdesk-textbook-body { height: 100%; min-height: 0; overflow: hidden; overscroll-behavior-y: none; }
  .pdfdesk-doc.pdfdesk-textbook { height: 100%; min-height: 0; overflow: hidden; }
  .pdfdesk-textbook .cx-home { height: 100%; min-height: 0; overflow: hidden; }
}
@media (max-width: 860px) {
  html { overscroll-behavior-y: none; }
  body.pdfdesk-textbook-body { overflow-y: auto; overscroll-behavior-y: none; }
}
`

export const CHAPTER_HOME_CSS = BASE_CSS + OVERRIDES

export const CHAPTER_HOME_SCRIPT = [
  '(function () {',
  "  var root = document.querySelector('[data-textbook-root]');",
  '  if (root === null) return;',
  "  var pages = Array.prototype.slice.call(root.querySelectorAll('[data-cx-page]'));",
  "  var shortcuts = Array.prototype.slice.call(root.querySelectorAll('[data-cx-shortcuts-page]'));",
  '  var total = pages.length;',
  '  if (total === 0) return;',
  '  var page = 0;',
  '  function pad2(n) { return (n < 10 ? "0" : "") + n; }',
  '  function paint() {',
  '    if (page < 0) page = 0;',
  '    if (page >= total) page = total - 1;',
  '    for (var i = 0; i < total; i += 1) {',
  '      pages[i].hidden = i !== page;',
  '      if (shortcuts[i] !== undefined) shortcuts[i].hidden = i !== page;',
  '    }',
  '    var active = pages[page];',
  "    var count = active.querySelectorAll('.cx-galaxy').length;",
  "    var counter = root.querySelector('[data-cx-page-count]');",
  '    if (counter !== null) counter.textContent = pad2(count);',
  "    var edition = root.querySelector('[data-cx-edition-page]');",
  '    if (edition !== null) edition.textContent = pad2(page + 1);',
  "    var position = root.querySelector('[data-cx-page-position]');",
  '    if (position !== null) position.textContent = pad2(page + 1) + " / " + pad2(total);',
  "    var field = root.querySelector('[data-cx-field-label]');",
  '    if (field !== null) field.textContent = "ORBITAL FIELD / " + pad2(page + 1);',
  "    var fieldCount = root.querySelector('[data-cx-field-count]');",
  '    if (fieldCount !== null) fieldCount.textContent = pad2(count) + " GALAXIES · ONE SYSTEM EACH";',
  "    var prev = root.querySelector('[data-cx-page-prev]');",
  '    if (prev !== null) prev.disabled = page === 0;',
  "    var next = root.querySelector('[data-cx-page-next]');",
  '    if (next !== null) next.disabled = page === total - 1;',
  "    root.setAttribute('data-cx-current-page', String(page));",
  '  }',
  "  root.addEventListener('click', function (event) {",
  '    var target = event.target;',
  "    if (target === null || typeof target.closest !== 'function') return;",
  "    if (target.closest('[data-cx-page-prev]') !== null) { page -= 1; paint(); return; }",
  "    if (target.closest('[data-cx-page-next]') !== null) { page += 1; paint(); return; }",
  '  });',
  '  paint();',
  '})();',
].join('\n')
