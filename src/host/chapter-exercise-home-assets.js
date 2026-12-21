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
.cx-page { pointer-events: none; }
.cx-page .cx-galaxy { pointer-events: auto; }
.cx-empty-state .cx-empty-flow { margin: 12px 0 4px; color: var(--tb-ink-2); font-weight: 600; }
.cx-empty-actions { display: flex; justify-content: center; margin-top: 16px; }
.cx-empty-state .cx-open-note-prep { appearance: none; padding: 8px 20px; border: 1px solid var(--tb-accent); border-radius: 999px; background: transparent; color: var(--tb-accent); font: inherit; font-size: 13px; font-weight: 600; line-height: 1.5; cursor: pointer; }
.cx-empty-state .cx-open-note-prep:hover { background: var(--tb-soft); }
.cx-empty-state .cx-open-note-prep:focus-visible { outline: 2px solid var(--tb-accent); outline-offset: 3px; }
.cx-empty-state .cx-open-note-prep:disabled { opacity: .55; cursor: default; }
/* The large title's line box rises into the shortcuts' visual row. Keep the
   real hit targets above it in this stacking context, not just painted there. */
.cx-shortcuts { position: relative; z-index: 4; }
.cx-shortcut { position: relative; z-index: 5; }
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
  /* Below 860px the hero is in flow and can be shorter than the floating
     top:57% slot; keep the empty-state card in flow after the stats so it
     never sits on the intro or the footer. */
  .pdfdesk-textbook .cx-empty-state { position: relative; left: auto; top: auto; transform: none; margin: 8px auto 0; }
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
  '  var page = 0;',
  "  var parentWin = window.parent !== window ? window.parent : null;",
  '  var resetAtlas = false;',
  "  try { resetAtlas = new URLSearchParams(window.location.search).get('reset') === '1'; } catch (error) { resetAtlas = false; }",
  '  function pad2(n) { return (n < 10 ? "0" : "") + n; }',
  '  function reportAtlas() {',
  "    if (parentWin !== null) parentWin.postMessage({ type: 'pdfdesk:bank-view', view: { view: 'home', galaxy: page } }, '*');",
  '  }',
  '  function linkOf(sectionId) {',
  '    var links = root.querySelectorAll(\'.cx-galaxy[data-textbook-section]\');',
  '    for (var i = 0; i < links.length; i += 1) {',
  "      if (links[i].getAttribute('data-textbook-section') === sectionId) return links[i];",
  '    }',
  '    return null;',
  '  }',
  '  function paint(report) {',
  '    if (total === 0) return;',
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
  '    if (report === true) reportAtlas();',
  '  }',
  "  root.addEventListener('click', function (event) {",
  '    var target = event.target;',
  "    if (target === null || typeof target.closest !== 'function') return;",
  "    if (target.closest('[data-cx-page-prev]') !== null) { page -= 1; paint(true); return; }",
  "    if (target.closest('[data-cx-page-next]') !== null) { page += 1; paint(true); return; }",
  "    var reocr = target.closest('[data-cx-reocr]');",
  "    if (reocr !== null && !reocr.disabled && parentWin !== null) {",
  "      reocr.disabled = true; reocr.setAttribute('aria-busy', 'true');",
  "      parentWin.postMessage({ type: 'pdfdesk:act', action: 're-ocr', address: '', text: reocr.textContent || '', pages: reocr.getAttribute('data-pages') || '' }, '*');",
  '      return;',
  '    }',
  "    var prepare = target.closest('[data-cx-open-note-prep]');",
  "    if (prepare !== null && parentWin !== null) { prepare.disabled = true; parentWin.postMessage({ type: 'pdfdesk:act', action: 'open-note-prep', address: '', text: '' }, '*'); return; }",
  "    var link = target.closest('.cx-galaxy[data-textbook-section], .cx-shortcut[data-cx-shortcut]');",
  '    if (link !== null && parentWin !== null) {',
  "      var sid = link.getAttribute('data-textbook-section') || link.getAttribute('data-cx-shortcut') || '';",
  "      if (sid !== '') parentWin.postMessage({ type: 'pdfdesk:bank-view', view: { view: 'section', sectionId: sid } }, '*');",
  '    }',
  '  });',
  "  window.addEventListener('message', function (event) {",
  '    if (parentWin === null || event.source !== parentWin) return;',
  '    var data = event.data;',
  "    if (data === null || typeof data !== 'object') return;",
  "    if (data.type === 'pdfdesk:refresh-bank') { window.location.reload(); return; }",
  "    if (data.type !== 'pdfdesk:restore-bank-view') return;",
  '    if (resetAtlas) return;',
  '    var view = data.view;',
  "    if (view === null || typeof view !== 'object') return;",
  "    if ((view.view === 'section' || view.view === 'question') && typeof view.sectionId === 'string') {",
  '      var link = linkOf(view.sectionId);',
  "      if (link !== null) window.location.replace(link.getAttribute('href'));",
  '      return;',
  '    }',
  "    if (view.view === 'home') {",
  '      var galaxy = Number(view.galaxy);',
  '      if (Number.isInteger(galaxy) && galaxy >= 0 && galaxy < total) { page = galaxy; paint(false); }',
  '    }',
  '  });',
  '  if (total > 0) paint(false);',
  '  if (resetAtlas && total > 0 && parentWin !== null) { page = 0; reportAtlas(); }',
  '})();',
].join('\n')
