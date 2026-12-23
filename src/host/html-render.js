/**
 * Self-contained HTML for produced Markdown artifacts.
 *
 * The Markdown file stays the source; this module turns it into one HTML file
 * that opens without a network: CSS, KaTeX styles and the fonts a page really
 * uses are inlined, local images become `data:` URLs, and no CDN is referenced.
 * It is the Host half of the HTML product (S1: renderer + the existing print /
 * HTML preview path); it does not write `.html` files yet.
 *
 * Scope of the output:
 *
 *   - Markdown: vendored markdown-it 14.3.3 (raw HTML disabled, so a note
 *     cannot inject a `<script>`); headings, paragraphs, lists, quotes, fences,
 *     tables, inline code / strong / em / del, plus `==highlight==`.
 *   - Math: vendored KaTeX 0.19.1, rendered in the Host to static HTML. The
 *     KaTeX script is never shipped, only the CSS and the woff2 files used.
 *     `\(…\)` / `\[…\]` are normalised to `$…$` / `$$…$$` before parsing.
 *     `$$…$$` in the middle of a sentence is display math: it renders as a
 *     block span inside the paragraph instead of leaving literal dollars.
 *   - Notes callouts: `> [!类型] 标题`, the types in `tools/规范/04_习题PDF格式.md`
 *     §10; `> [!答案]-` / `> [!提示]-` become `<details>` (collapsed with `-`),
 *     and the handout aliases `stmt/prf/note/aside` reuse the same cards.
 *   - Exercise boxes: the handout's `::: stmt` / `::: prf` / `::: note` /
 *     `::: aside` fences (`04` §4, §8) become `.pdfdesk-box` cards with the
 *     same type labels. The closing `:::` may sit alone or at the end of the
 *     last body line, an unclosed box runs to the end of the document, and a
 *     `:::` inside a code block, a code span or a table row stays literal.
 *   - Exercise lead words: real handouts lead a paragraph with `**题.**` /
 *     `**解.**` instead of a callout. A `题/题目/题位` paragraph keeps its text
 *     in a card; a `解/答/答案/分析/证明/提示/讨论` paragraph becomes a
 *     collapsed `<details>` with the same fold styles as an answer callout.
 *     A bare `**证明**` paragraph folds the blocks after it until a heading, a
 *     horizontal rule, the next lead paragraph or the end of its container.
 *     The heading numbers above them are kept as written.
 *   - TOC: a `<details>` list built from h1–h4, with stable slugs (a repeated
 *     title gets `-2`, `-3`, …) and heading anchors. It starts collapsed
 *     everywhere, the note page's projected two-level main line included (it is
 *     one 「目录」 line until the reader opens it); a caller that really wants
 *     the list shown asks for it with `tocOpen: true`. `[文字](#id)` jumps
 *     inside the note; a missing id degrades to plain text.
 *
 * Everything that leaves this module is escaped or generated here. A complete
 * document carries at most two fixed scripts: the print helper below, and — only
 * when the caller asks with `bridge: true` (the note and artifact pages, never
 * the print page) — the iframe bridge that reports an `#addr-…` click or a box
 * action to the parent pane, scrolls to an address on request, and carries the
 * reader's scroll position across a rebuilt frame. The fragment renderer ships
 * no script at all, and the box action buttons only in a document that ships the
 * bridge.
 *
 * @module dsh-pdf-workbench/html-render
 */
import { readFile, stat } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { extname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import { isNoteAddress } from './note-cards.js'
import { normalizeMathDelimiters } from './domain/math-delimiters.js'
import { decorateNoteReader } from './note-reader.js'

export { normalizeMathDelimiters }

/** Repository root, so the vendored files are found from any working directory. */
const ROOT = fileURLToPath(new URL('../../', import.meta.url))
/** The vendored Markdown parser (MIT, 14.3.3). */
const MARKDOWN_IT_FILE = join(ROOT, 'vendor', 'markdown-it', 'markdown-it.min.js')
/** The vendored KaTeX build and its stylesheet (MIT, 0.19.1). */
const KATEX_FILE = join(ROOT, 'vendor', 'katex', 'katex.min.js')
const KATEX_CSS_FILE = join(ROOT, 'vendor', 'katex', 'katex.min.css')
const KATEX_FONT_DIR = join(ROOT, 'vendor', 'katex', 'fonts')

/** One inlined image may not exceed this; bigger files degrade to a note. */
const MAX_IMAGE_BYTES = 2 * 1024 * 1024

/** Total inlined image budget for one page (spec §1.6: keep the document small). */
const MAX_TOTAL_IMAGE_BYTES = 16 * 1024 * 1024

/** Image extensions that become a `data:` URL, with their MIME type. */
const IMAGE_TYPES = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
  ['bmp', 'image/bmp'],
 ['avif', 'image/avif'],
 ['svg', 'image/svg+xml'],
])

/** The print helper; fixed content, no network, no state that outlives a print. */
const PRINT_SCRIPT = `(function () {
  var restored = [];
  function openAll() {
    restored = [];
    var list = document.querySelectorAll('details');
    for (var index = 0; index < list.length; index += 1) {
      if (!list[index].open) {
        restored.push(list[index]);
        list[index].open = true;
      }
    }
  }
  function closeRestored() {
    for (var index = 0; index < restored.length; index += 1) restored[index].open = false;
    restored = [];
  }
  window.addEventListener('beforeprint', openAll);
  window.addEventListener('afterprint', closeRestored);
})();
`

/* ------------------------------------------------------------------------- *
 * iframe bridge (N6b-3)
 * ------------------------------------------------------------------------- */

/**
 * The bridge message a page sends when a card/section is clicked; the parent
 * pane decides which document (if any) to bring forward for that address.
 */
const BRIDGE_TYPE_OPEN = 'pdfdesk:open-address'

/** The bridge message the parent sends back to scroll one card/section into view. */
const BRIDGE_TYPE_FOCUS = 'pdfdesk:focus-address'

/** The bridge message one box action button sends to the parent pane. */
const BRIDGE_TYPE_ACT = 'pdfdesk:act'

/**
 * The bridge message a page sends when the reader scrolled it: the parent pane
 * remembers the position, because the position lives only in this sandboxed
 * document and a rebuilt frame starts at its top otherwise.
 */
const BRIDGE_TYPE_SCROLL = 'pdfdesk:scroll'

/**
 * The bridge message the parent sends back to put the reader where it left the
 * page: a frame rebuilt by a tab switch, a revision or a hide/restore hands the
 * remembered top back, and the page clamps it to its own height.
 */
const BRIDGE_TYPE_RESTORE = 'pdfdesk:restore-scroll'

/**
 * The bridge message a page sends when a text selection ends: the selected
 * text and the nearest `data-pdfdesk-address` ancestor's address (or '').
 * The parent never adds a chip from it; the reader presses one「引用」button.
 */
const BRIDGE_TYPE_SELECTION = 'pdfdesk:selection'

/**
 * How many milliseconds apart two selection reports must be. A mouseup ends a
 * selection, and dragging over a paragraph fires no other report; the gap only
 * keeps a quick second drag from flooding the parent (the parent keeps the
 * newest report anyway).
 */
const BRIDGE_SELECTION_GAP = 200

/**
 * The three page actions an addressed `::: stmt` box of an exercise section
 * offers: same-solution-logic (prove a simpler or weaker statement first, the
 * problem then follows), step-by-step (split the solution into subgoals that
 * depend on each other) and auto (let the model pick the one that fits).
 *
 * All three are drawn at once: the reader is never asked to know in advance
 * which break-down suits the problem, so the box offers the choice instead of
 * making the reader guess.
 */
const BRIDGE_ACTION_SCAFFOLD_SAME = 'scaffold-same'
const BRIDGE_ACTION_SCAFFOLD_STEPS = 'scaffold-steps'
const BRIDGE_ACTION_SCAFFOLD_AUTO = 'scaffold-auto'

/** The page action an addressed theorem-family note card offers: a true/false or choice check. */
const BRIDGE_ACTION_CHECK = 'check'

/** The page action a note 条目 offers: work the proof out the way the example did. */
const BRIDGE_ACTION_WALK = 'walk'

/**
 * The page actions one note block offers (N2b): hide it from the 精品 view, or
 * bring it back. The block's id rides along in the message, because the action
 * is about one block of a card, never the card itself.
 */
const BRIDGE_ACTION_HIDE_BLOCK = 'hide-block'
const BRIDGE_ACTION_RESTORE_BLOCK = 'restore-block'

/**
 * The page actions one example run's title line offers (2026-12-14, 片 I):
 * prune every 条目 of the run at once, or bring them all back. The list of block
 * ids rides along in `data-pdfdesk-blocks`, because one press covers a group
 * that spans more than one card and the notebook is written once.
 */
const BRIDGE_ACTION_HIDE_EXAMPLE_GROUP = 'hide-example-group'
const BRIDGE_ACTION_RESTORE_EXAMPLE_GROUP = 'restore-example-group'

/**
 * The one page action that never leaves the page (2026-12-14, 片 II): the head
 * row of an example run folds the run's cards open or closed. It is a fold, not
 * a notebook edit — nothing is written — so the bridge answers it itself and
 * posts nothing, unlike every other `[data-pdfdesk-action]` button.
 */
const BRIDGE_ACTION_TOGGLE_EXAMPLE_GROUP = 'toggle-example-group'

/** The page action a linked exercise card offers: open that exercise product. */
const BRIDGE_ACTION_OPEN_EXERCISE = 'open-exercise'

/**
 * The page action the one circle of an exercise group row offers (2026-12-14):
 * have the chat write the answers of that very group. The card opens the
 * product the notebook already has; the circle is the other way out.
 *
 * 2026-12-14: the action was `exercise-ask` while the round wrote the whole
 * page. The Host now builds the page and the model only fills answers in, so the
 * press is 「生成解答」 and names the new verb; a page still carrying the old
 * action is answered by the client's compatibility path, never by this renderer.
 */
const BRIDGE_ACTION_SOLVE_EXERCISE = 'exercise-solve'

/** The page action an addressed exercise section offers: read this address in the notes. */
const BRIDGE_ACTION_OPEN_NOTE = 'open-note'

/**
 * The page action a companion illustration's figure callout offers (2026-12-15):
 * open the optional illustration workbench at this figure. The action sits on
 * the whole card and on the open button in its title row; the `ext-` prefix
 * routes the press to the bundle, which owns the panel. The figure id travels
 * beside it in `data-pdfdesk-figure` and, after validation, in `message.figure`.
 */
const BRIDGE_ACTION_OPEN_FIGURE = 'ext-math-figure-open'

/**
 * The address prefix of an exercise section: `thm-exr-3`, `thm-exr-1.1`. It is
 * the only address family that means "this is a problem to solve", so the
 * button's action is read off it rather than off the card kind or the document.
 */
const BRIDGE_EXERCISE_ADDRESS_PREFIX = 'thm-exr'

/** Longest box text one action message may carry, in characters. */
const BRIDGE_ACT_TEXT_LIMIT = 4000

/** The only addresses the bridge may carry; the P4 rule `isNoteAddress` also uses. */
const BRIDGE_ADDRESS_PATTERN = '^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$'

/**
 * The only block ids a page may carry, as a pattern string: the same `blk-…`
 * shape the notebook route accepts. Written as text because the bridge script
 * embeds it as its own literal and this module validates with the same source.
 */
const BRIDGE_BLOCK_PATTERN = '^blk-[A-Za-z0-9-]{1,40}$'

/**
 * The block list one group action may carry (2026-12-14, 片 I): comma-separated
 * `blk-…` ids, at most fifty. It is an example run's title line that carries the
 * list, and the notebook route's `hide-blocks` / `restore-blocks` verbs refuse a
 * longer one, so the page repeats the rule instead of posting a list the Host
 * would reject.
 */
const BRIDGE_BLOCKS_PATTERN = '^blk-[A-Za-z0-9-]{1,40}(,blk-[A-Za-z0-9-]{1,40}){0,49}$'

/**
 * The only illustration ids a page may carry (2026-12-15): the same short id
 * shape the math-figure schema and store accept — one letter, then up to 31
 * letters, digits, `_` or `-` (the `fig-…` convention is the usual value).
 * A figure callout whose id fails this shape draws no open control and the
 * bridge sends no `figure` field, so the value can never smuggle path
 * punctuation or markup into a message.
 */
const BRIDGE_FIGURE_PATTERN = '^[A-Za-z][A-Za-z0-9_-]{0,31}$'

/**
 * The only product stems a page may carry: one bare file name, no path
 * punctuation, at most 160 characters. The doubled backslash keeps a literal
 * backslash inside the emitted character class.
 */
const BRIDGE_LINK_PATTERN = '^[^\\\\/:*?"<>|]{1,160}$'

/**
 * The only page lists a page action may carry: comma-separated 1-based page
 * numbers, at most twenty of them (`39` or `39,40,41`). A page action that names
 * pages is about re-recognising exactly those pages (2026-12-13).
 */
const BRIDGE_PAGES_PATTERN = '^[0-9]{1,4}(,[0-9]{1,4}){0,19}$'

/**
 * The exercise addresses one 习题 circle may carry (2026-12-14): comma-separated
 * P4 addresses — the same shape {@link BRIDGE_ADDRESS_PATTERN} accepts — at most
 * {@link ANCHOR_EXERCISES_MAX} of them, in book order. The page posts the list as
 * the scope of the chat round it starts, so a section's circle can no longer ask
 * for 「本章习题」.
 */
const BRIDGE_EXERCISES_PATTERN = '^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}(,[A-Za-z0-9][A-Za-z0-9._:-]{0,199}){0,59}$'

/**
 * The only run keys a page may carry (2026-12-14, 片 II): the projection names
 * an example run by its first block id or its first address, so a key is one
 * value of either shape. The page quotes it into an attribute selector, which is
 * why the accepted alphabet is this narrow.
 */
const BRIDGE_RUN_PATTERN = '^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$'

/** The compiled rules the renderer itself validates a descriptor's `block`/`link` with. */
const BLOCK_ID = new RegExp(BRIDGE_BLOCK_PATTERN, 'u')
const FIGURE_ID = new RegExp(BRIDGE_FIGURE_PATTERN, 'u')
const LINK_STEM = new RegExp(BRIDGE_LINK_PATTERN, 'u')
const PAGE_LIST = new RegExp(BRIDGE_PAGES_PATTERN, 'u')
const EXERCISE_LIST = new RegExp(BRIDGE_EXERCISES_PATTERN, 'u')
const RUN_KEY = new RegExp(BRIDGE_RUN_PATTERN, 'u')

/** The most blocks one example run's group action may carry (2026-12-14, 片 I). */
const GROUP_BLOCKS_MAX = 50

/** The longest head label one example run may carry (「例 1–3 · 第 1–2 页」 is 15). */
const GROUP_LABEL_MAX = 80

/** The positions one note example card may have inside its run (2026-12-14, 片 I). */
const EXAMPLE_GROUP_POSITIONS = new Set(['first', 'mid', 'last', 'only'])

/**
 * The fixed iframe bridge, shipped only in the note/artifact documents.
 *
 * It is the page half of the N6b link contract; nothing here is derived from
 * the Markdown, so the same text is sent in every document that asks for it:
 *
 *   - Outside an iframe (`window.parent === window`) it does nothing, so a
 *     document opened directly in a browser tab behaves exactly as before.
 *   - A click on a section heading, a card title (plain or `<summary>`), or an
 *     `#addr-…` link reports `{ type: 'pdfdesk:open-address', address }` to the
 *     parent. An in-page `#addr-…` link keeps its default jump: the bridge does
 *     not call `preventDefault` for it.
 *   - A click on a `[data-pdfdesk-action]` button — the two actions a note 条目
 *     carries (按例子的证明 / 生成习题), three break-down modes on an exercise
 *     box, a block's 隐藏/恢复 control, an exercise section's 在笔记中查看 and a
 *     linked exercise card's own body — reports
 *     `{ type: 'pdfdesk:act', action, address, text }`, where `text` is the
 *     nearest `.pdfdesk-box`/`.pdfdesk-co`'s text without the action buttons'
 *     own labels, whitespace-collapsed and cut at 4000 characters. A button
 *     that carries `data-pdfdesk-text` names its text itself and needs no box:
 *     it is the 拆解 row's copy of the problem it belongs to, not a card's.
 *     Two optional fields ride along when the element that was clicked carries them:
 *     `block` (`data-pdfdesk-block`, the block a hide/restore is about) and
 *     `link` (`data-pdfdesk-link`, the exercise product a card opens). A third,
 *     `blocks` (`data-pdfdesk-blocks`, the comma-separated list an example run's
 *     全部隐藏 / 全部恢复 acts on), is forwarded as one field, so the pane can prune
 *     the whole run in one notebook request. An optional `figure`
 *     (`data-pdfdesk-figure`, the illustration a figure card opens) is read from
 *     the clicked control or its nearest `[data-pdfdesk-figure]` ancestor and
 *     forwarded only on a companion (`ext-`) action and when it passes the
 *     illustration id shape, so a figure card's 隐藏/恢复 press keeps exactly the
 *     message it had. A pressed
 *     button's default action and further bubbling are cancelled here, so a
 *     button that sits in a clickable card never reaches the `#addr-…` jump.
 *   - A companion illustration's figure card (2026-12-15) is a whole-card action:
 *     the callout itself carries `data-pdfdesk-action="ext-math-figure-open"` and
 *     `data-pdfdesk-figure="<id>"`, and the open button in its title row repeats
 *     both. A click anywhere on the card — its title and its image included — or
 *     on that button reports `{ type: 'pdfdesk:act', action: 'ext-math-figure-open',
 *     address, text, figure }`, never also `pdfdesk:open-address`. The card's own
 *     隐藏/恢复 button is the nearest `[data-pdfdesk-action]` element, so it still
 *     reports `hide-block` / `restore-block` with its `block` instead. The
 *     `ext-` action is accepted without an address, like every companion action.
 *   - A `reload-card` press (2026-12-15) additionally carries `katex`: the
 *     clicked card's own `.katex-error` titles and sources, up to eight of
 *     them, whitespace-collapsed and cut to 2000 characters, present only when
 *     the page rendered an error. The pressed 重载 button is then disabled and
 *     marked busy (its title/aria-label read 「重载中…」); its ring icon stays in
 *     place and turns while the press is in flight — only that one card
 *     changes; the pane re-reads the whole page when the reload settles (or
 *     fails).
 *   - The one exception (2026-12-14, 片 II): a `toggle-example-group` press is
 *     answered **in the page**. It finds every `details[data-pdfdesk-run="…"]` of
 *     the run, closes them all when they are all open and opens them all
 *     otherwise, renames itself 全部展开 / 全部收起 and sends nothing — the run's
 *     head row is a fold, not a notebook edit.
 *   - A click that lands inside ANY `[data-pdfdesk-action]` element is left to
 *     the action listener alone: a linked exercise card carries the action
 *     itself, so its title is part of the link and must not also report an
 *     address.
 *   - `{ type: 'pdfdesk:focus-address', address }` from the parent scrolls to
 *     `id="addr-<address>"` when that anchor is on this page, and is ignored
 *     otherwise.
 *   - A scroll of the viewport reports `{ type: 'pdfdesk:scroll', top }` to the
 *     parent: at most one report per animation frame, and a position that
 *     already went out is not sent twice. This is the page half of "come back
 *     where the reader was"; the parent stores the number and, when it builds
 *     the page again, sends `{ type: 'pdfdesk:restore-scroll', top }` back. The
 *     page clamps that top to its own `scrollHeight - clientHeight` and sets it,
 *     so a page that is shorter after a re-render lands at its end instead of
 *     out of range. A negative or non-finite `top` means the top of the page.
 *   - A finished text selection reports `{ type: 'pdfdesk:selection', text,
 *     address }` (2026-12-13, additive): `text` is the selection with its
 *     whitespace collapsed and cut to 4000 characters, and `address` is the
 *     nearest `[data-pdfdesk-address]` ancestor's address, or '' when the
 *     passage has none. Reports are at least 200 ms apart, and an empty
 *     selection is never reported — a plain click inside the page sends
 *     nothing. The parent decides what to do with it: selecting alone adds no
 *     chip, and the parent only quotes when the reader presses「引用」.
 *
 * The address is always re-validated before it is sent or used. The script has
 * no network request, no `eval`, no `innerHTML` and no storage access, and it
 * never sends a "ready" message: the parent pings on load.
 */
const BRIDGE_SCRIPT = `(function () {
  if (window.parent === window) return;
  var ADDRESS = /${BRIDGE_ADDRESS_PATTERN}/;
  var OPEN_TYPE = '${BRIDGE_TYPE_OPEN}';
  var FOCUS_TYPE = '${BRIDGE_TYPE_FOCUS}';
  var ACT_TYPE = '${BRIDGE_TYPE_ACT}';
  var SCROLL_TYPE = '${BRIDGE_TYPE_SCROLL}';
  var RESTORE_TYPE = '${BRIDGE_TYPE_RESTORE}';
  var SELECT_TYPE = '${BRIDGE_TYPE_SELECTION}';
  var SELECT_GAP = ${BRIDGE_SELECTION_GAP};
  var ACTION = /^[a-z][a-z0-9-]{0,63}$/;
  var BLOCK = /${BRIDGE_BLOCK_PATTERN}/;
  var BLOCKS = /${BRIDGE_BLOCKS_PATTERN}/;
  var LINK = /${BRIDGE_LINK_PATTERN}/;
  var PAGES = /${BRIDGE_PAGES_PATTERN}/;
  var EXERCISES = /${BRIDGE_EXERCISES_PATTERN}/;
  var RUN = /${BRIDGE_RUN_PATTERN}/;
  var FIGURE = /${BRIDGE_FIGURE_PATTERN}/;
  var TOGGLE_GROUP = '${BRIDGE_ACTION_TOGGLE_EXAMPLE_GROUP}';
  var ALLOW_OCR = 'allow-ocr';
  var RELOAD = 'reload-card';
  var KATEX_ERRORS_MAX = 8;
  var KATEX_TEXT_LIMIT = 2000;
  var CLICKABLE = 'h2[data-pdfdesk-address], summary.pdfdesk-co-title, .pdfdesk-co-title, a[href^="#addr-"]';
  var ACT_CLICKABLE = '[data-pdfdesk-action]';
  var BOX = '.pdfdesk-box, .pdfdesk-co';
  var TEXT_LIMIT = ${BRIDGE_ACT_TEXT_LIMIT};
  function isAddress(value) {
    return typeof value === 'string' && value !== '' && ADDRESS.test(value);
  }
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || typeof target.closest !== 'function') return;
    if (target.closest(ACT_CLICKABLE) !== null) return;
    if (target.closest(CLICKABLE) === null) return;
    var link = target.closest('a[href^="#addr-"]');
    var card = target.closest('[data-pdfdesk-address]');
    var address = link === null ? '' : String(link.getAttribute('href') || '').slice(6);
    if (address === '' && card !== null) address = String(card.getAttribute('data-pdfdesk-address') || '');
    if (!isAddress(address)) return;
    window.parent.postMessage({ type: OPEN_TYPE, address: address }, '*');
  });
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || typeof target.closest !== 'function') return;
    var button = target.closest(ACT_CLICKABLE);
    if (button === null) return;
    // A control that already reported its press must not report it again: the
    // page action greys itself out below, and a browser would not fire this
    // handler for a disabled button anyway.
    if (button.disabled === true || button.getAttribute('data-pdfdesk-busy') === 'true') return;
    var action = String(button.getAttribute('data-pdfdesk-action') || '');
    // 2026-12-14 (片 II): an example run's 全部收起 / 全部展开 only folds or unfolds
    // the run's own cards. It is answered by the listener below, so nothing is
    // written and no message leaves the page.
    if (action === TOGGLE_GROUP) return;
    var box = button.closest(BOX);
    var own = String(button.getAttribute('data-pdfdesk-text') || '');
    if (own === '' && box === null) return;
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    if (!ACTION.test(action)) return;
    var address = String(button.getAttribute('data-pdfdesk-address') || '');
    var pages = String(button.getAttribute('data-pdfdesk-pages') || '');
    if (!PAGES.test(pages)) pages = '';
    // A page action names pages, not an address: it sits on the page that
    // explains why this chapter has no address space yet (2026-12-13).
    // A companion bundle's page action (2026-12-15) names neither: its ext-
    // action id is the whole contract, and the parent routes it to the bundle.
    var extensionAction = /^ext-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(action);
    if (!isAddress(address) && pages === '' && action !== ALLOW_OCR && !extensionAction) return;
    var text = own;
    if (text === '') {
      text = typeof box.innerText === 'string' ? box.innerText : '';
      var labels = typeof box.querySelectorAll === 'function' ? box.querySelectorAll(ACT_CLICKABLE) : [];
      for (var index = 0; index < labels.length; index += 1) {
        var label = typeof labels[index].innerText === 'string' ? labels[index].innerText : '';
        if (label !== '') text = text.split(label).join(' ');
      }
    }
    text = text.replace(/\\s+/g, ' ').trim();
    text = Array.from(text).slice(0, TEXT_LIMIT).join('');
    var message = { type: ACT_TYPE, action: action, address: address, text: text };
    // 2026-12-15: a figure card's whole surface (and its title-row 打开 button)
    // names the illustration it opens. Read the id from the clicked control, or
    // from the nearest [data-pdfdesk-figure] ancestor — which is the card itself
    // when the click lands on the card. Only an ext- action carries the field,
    // so the card's 隐藏/恢复 press keeps the message shape it always had; only
    // the illustration id shape travels, so an invalid value is dropped and the
    // act is still sent.
    var figure = String(button.getAttribute('data-pdfdesk-figure') || '');
    if (!FIGURE.test(figure)) {
      var figureOwner = button.closest('[data-pdfdesk-figure]');
      figure = figureOwner === null ? '' : String(figureOwner.getAttribute('data-pdfdesk-figure') || '');
    }
    if (extensionAction && FIGURE.test(figure)) message.figure = figure;
    var block = String(button.getAttribute('data-pdfdesk-block') || '');
    if (BLOCK.test(block)) message.block = block;
    // 2026-12-14 (片 I): an example run's group action names every block it acts
    // on, so the pane prunes the whole run in one write instead of one per block.
    var blocks = String(button.getAttribute('data-pdfdesk-blocks') || '');
    if (BLOCKS.test(blocks)) message.blocks = blocks;
    // 2026-12-14: the answer block's 重新生成 repeats one of the two generating
    // actions, so the press names which answer it is asking for. Only those two
    // values are a state the page can be in.
    var answer = String(button.getAttribute('data-pdfdesk-answer') || '');
    if (answer === 'walk' || answer === 'check') message.answer = answer;
    var link = String(button.getAttribute('data-pdfdesk-link') || '');
    if (LINK.test(link)) message.link = link;
    // 2026-12-14: the 习题 circle names the problems it is about, so the round it
    // starts writes that section's run instead of the whole chapter's.
    var exercises = String(button.getAttribute('data-pdfdesk-exercises') || '');
    if (EXERCISES.test(exercises)) message.exercises = exercises;
    if (pages !== '') message.pages = pages;
    // 2026-12-15: a 重载 press carries the clicked card's own rendered KaTeX
    // errors (if any) as one bounded report, so the Host can put the exact
    // failing formula in the small prompt. Only this card's .katex-error
    // nodes are read; no other card, no text outside the box.
    if (action === RELOAD && box !== null && typeof box.querySelectorAll === 'function') {
      var katex = '';
      var broken = box.querySelectorAll('.katex-error');
      for (var kIndex = 0; kIndex < broken.length && kIndex < KATEX_ERRORS_MAX; kIndex += 1) {
        var item = broken[kIndex];
        var katexTitle = typeof item.getAttribute === 'function' ? String(item.getAttribute('title') || '') : '';
        var katexSource = typeof item.textContent === 'string' ? item.textContent : '';
        if (katexSource === '' && typeof item.innerText === 'string') katexSource = item.innerText;
        var katexLine = katexTitle + (katexSource === '' ? '' : (katexTitle === '' ? '' : ' ｜ ') + katexSource);
        katexLine = katexLine.replace(/\\s+/g, ' ').trim();
        if (katexLine === '') continue;
        katex += (katex === '' ? '' : ' ; ') + katexLine;
      }
      katex = Array.from(katex).slice(0, KATEX_TEXT_LIMIT).join('');
      if (katex !== '') message.katex = katex;
    }
    window.parent.postMessage(message, '*');
    // A page action spends money (one OCR request per click), so the press
    // greys it out at once: a second click while the pane is working must not
    // buy the same pages twice. It is the pane that re-reads the page when the
    // job settles — the Host renders the button disabled while the job runs,
    // so a rebuilt page stays unclickable and no timer may re-enable it early.
    if (button.disabled !== true && (pages !== '' || action === ALLOW_OCR || action === RELOAD)) {
      button.disabled = true;
      button.setAttribute('data-pdfdesk-busy', 'true');
      button.setAttribute('aria-busy', 'true');
    }
    // 重载 keeps its ring icon while the press is in flight (2026-12-15): the
    // pressed card — and only that card — marks the button busy and spells out
    // 「重载中…」 through title/aria-label. The CSS turns the icon until the pane
    // re-reads the page (the whole page is rebuilt from the Host then).
    if (action === RELOAD) {
      button.setAttribute('title', '重载中…');
      button.setAttribute('aria-label', '重载中…');
    }
  });
  // 2026-12-14 (片 II): the head row of an example run folds the run. One press
  // closes every card of the run when all of them are open and opens every one
  // of them otherwise, so a partly opened run always ends up fully open. The
  // press is answered here and nowhere else: it writes no notebook block and
  // sends no message, and the button then names the state it left the run in.
  function toggleExampleRun(button) {
    var run = String(button.getAttribute('data-pdfdesk-run') || '');
    if (!RUN.test(run)) return;
    var folds = document.querySelectorAll('details[data-pdfdesk-run="' + run + '"]');
    if (folds.length === 0) return;
    var open = true;
    var index = 0;
    for (index = 0; index < folds.length; index += 1) {
      if (folds[index].open !== true) { open = false; break; }
    }
    for (index = 0; index < folds.length; index += 1) folds[index].open = !open;
    var label = open ? '全部展开' : '全部收起';
    button.textContent = label;
    button.setAttribute('title', label);
    button.setAttribute('aria-label', label);
  }
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || typeof target.closest !== 'function') return;
    var button = target.closest('[data-pdfdesk-action]');
    if (button === null) return;
    if (String(button.getAttribute('data-pdfdesk-action') || '') !== TOGGLE_GROUP) return;
    if (button.disabled === true) return;
    // The row may sit inside a card's own summary; the press is about the run,
    // not about the card it happens to start in.
    if (typeof event.preventDefault === 'function') event.preventDefault();
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
    toggleExampleRun(button);
  });
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (data === null || typeof data !== 'object') return;
    if (data.type !== FOCUS_TYPE) return;
    var address = data.address;
    if (!isAddress(address)) return;
    var node = document.getElementById('addr-' + address);
    if (node === null || typeof node.scrollIntoView !== 'function') return;
    restoreGeneration += 1;
    node.scrollIntoView({ block: 'start' });
  });
  // The reader's place in this page. The document is sandboxed without
  // same-origin, so the parent can neither read nor write this scroll offset:
  // the page reports it and takes it back, and nothing is stored here.
  function scrollRoot() {
    var element = document.scrollingElement;
    if (element !== null && element !== undefined) return element;
    element = document.documentElement;
    if (element !== null && element !== undefined) return element;
    return document.body === undefined || document.body === null ? null : document.body;
  }
  // A whole number of pixels, and never negative: Math.round keeps a
  // fractional zoomed scrollTop from flickering between reports.
  function scrollNumber(value) {
    var number = Number(value);
    return isFinite(number) && number > 0 ? Math.round(number) : 0;
  }
  function scrollTopNow() {
    var root = scrollRoot();
    return root === null ? 0 : scrollNumber(root.scrollTop);
  }
  var sentScrollTop = -1;
  var scrollQueued = false;
  var restoreGeneration = 0;
  function sendScroll() {
    scrollQueued = false;
    var top = scrollTopNow();
    if (top === sentScrollTop) return;
    sentScrollTop = top;
    window.parent.postMessage({ type: SCROLL_TYPE, top: top }, '*');
  }
  function reportScroll() {
    if (scrollQueued) return;
    scrollQueued = true;
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(sendScroll);
    else sendScroll();
  }
  function restoreScroll(top) {
    var requested = scrollNumber(top);
    restoreGeneration += 1;
    var mine = restoreGeneration;
    function apply() {
      if (mine !== restoreGeneration) return;
      var root = scrollRoot();
      if (root === null) return;
      var value = requested;
      var limit = scrollNumber(root.scrollHeight) - scrollNumber(root.clientHeight);
      if (limit < 0) limit = 0;
      if (value > limit) value = limit;
      root.scrollTop = value;
      // A restore is not a reader scroll: the next real scroll still reports, so
      // a page that clamped the number does not remember the clamped one only.
      sentScrollTop = -1;
    }
    apply();
    // KaTeX, fonts and the restored question can grow the document after the
    // first read. Retrying the same target keeps a long exercise at the saved
    // place instead of leaving it prematurely clamped near the old height.
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(apply);
    if (typeof window.setTimeout === 'function') {
      window.setTimeout(apply, 80);
      window.setTimeout(apply, 240);
    }
  }
  function cancelRestore() { restoreGeneration += 1; }
  window.addEventListener('wheel', cancelRestore, { passive: true });
  window.addEventListener('touchstart', cancelRestore, { passive: true });
  window.addEventListener('pointerdown', cancelRestore, { passive: true });
  window.addEventListener('keydown', cancelRestore);
  window.addEventListener('scroll', reportScroll);
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (data === null || typeof data !== 'object') return;
    if (data.type !== RESTORE_TYPE) return;
    if (typeof data.top !== 'number') return;
    restoreScroll(data.top);
  });
  // A finished text selection, for the parent's one「引用」action. The sandbox
  // hides this document from the parent, so the only way a passage can become a
  // quote chip is this report: the reader selects, this page says what and
  // where, and the parent waits for a real click before writing anything.
  // Exercise-bank pages are the exception: they already carry the in-page
  // 「问 AI 这道题」 entry for the whole question, so the generic selected-text
  // quote is not reported there. Other notes/artifacts keep it unchanged.
  var selectionSentAt = 0;
  function selectionText(selection) {
    var text = typeof selection.toString === 'function' ? selection.toString() : '';
    return text.replace(/\\s+/g, ' ').trim();
  }
  function selectionAddress(selection) {
    // The range's start, not the anchor: a backwards drag anchors where the
    // pointer went down (the end of the passage), and the address that matters
    // is the one the selected text starts in.
    var range = typeof selection.getRangeAt === 'function' ? selection.getRangeAt(0) : null;
    var node = range === null || range === undefined ? selection.anchorNode : range.startContainer;
    if (node === null || node === undefined) return '';
    var element = node.nodeType === 1 ? node : node.parentElement;
    if (element === null || element === undefined || typeof element.closest !== 'function') return '';
    var owner = element.closest('[data-pdfdesk-address]');
    if (owner === null) return '';
    var address = String(owner.getAttribute('data-pdfdesk-address') || '');
    return isAddress(address) ? address : '';
  }
  document.addEventListener('mouseup', function () {
    if (typeof document.querySelector === 'function'
      && document.querySelector('[data-bank-root]') !== null) return;
    if (typeof window.getSelection !== 'function') return;
    var selection = window.getSelection();
    if (selection === null || selection === undefined) return;
    if (selection.rangeCount === 0) return;
    var text = selectionText(selection);
    if (text === '') return;
    text = Array.from(text).slice(0, TEXT_LIMIT).join('');
    var now = Date.now();
    if (now - selectionSentAt < SELECT_GAP) return;
    selectionSentAt = now;
    window.parent.postMessage({ type: SELECT_TYPE, text: text, address: selectionAddress(selection) }, '*');
  });
})();
`

/**
 * Geometry-only inner-scroll reporter for the auto-hiding workbench chrome.
 *
 * Shipped only beside the fixed bridge of a note / produced page. The frame is
 * sandboxed without same-origin, so the parent cannot listen to its scroll
 * events directly. This script reports only `{ source, top, atTop, delta }` —
 * no selected text, addresses, titles or document contents — to its parent.
 * `delta: 0` marks a baseline/restored position (and the short startup quiet
 * window), so restoring a saved reading place never counts as a downward
 * gesture; the next real scroll carries the actual delta.
 */
const INNER_SCROLL_SCRIPT = `(function () {
  var parentWindow = window.parent;
  if (parentWindow === null || parentWindow === undefined || parentWindow === window
    || typeof parentWindow.postMessage !== 'function') return;
  var SOURCE = 'pdfdesk-inner-scroll';
  var DISTANCE = 4;
  function clock() {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now() : Date.now();
  }
  function scrollRoot() {
    var element = document.scrollingElement;
    if (element !== null && element !== undefined) return element;
    element = document.documentElement;
    if (element !== null && element !== undefined) return element;
    return document.body === undefined ? null : document.body;
  }
  function topNow() {
    var root = scrollRoot();
    var top = root === null || root === undefined ? 0 : Number(root.scrollTop);
    return isFinite(top) && top > 0 ? Math.round(top * 100) / 100 : 0;
  }
  function report(top, delta, wheel) {
    try {
      parentWindow.postMessage({
        source: SOURCE,
        top: top,
        atTop: top <= DISTANCE,
        delta: delta,
        wheel: wheel === true
      }, '*');
    } catch (error) {}
  }
  var lastTop = topNow();
  var queued = false;
  var lastWheelAt = -1e9;
  window.addEventListener('wheel', function () { lastWheelAt = clock(); }, { passive: true, capture: true });
  window.addEventListener('touchmove', function () { lastWheelAt = clock(); }, { passive: true, capture: true });
  // Already at the top, a wheel-up makes no scroll event. Report the recall
  // intent explicitly so split chrome can expand once the pane has reached top.
  window.addEventListener('wheel', function (event) {
    if (event && event.deltaY < 0 && topNow() <= DISTANCE) report(0, -1, true);
  }, { passive: true, capture: true });
  // Initial placement and the parent's saved-place restore are not reading
  // gestures. The baseline still lets the parent ignore an inactive top frame.
  var quietUntil = clock() + 420;
  report(lastTop, 0, false);
  function send() {
    queued = false;
    var top = topNow();
    var raw = Math.round((top - lastTop) * 100) / 100;
    if (raw === 0) return;
    lastTop = top;
    report(top, clock() < quietUntil ? 0 : raw, clock() - lastWheelAt <= 300);
  }
  function schedule() {
    if (queued) return;
    queued = true;
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(function () { send(); });
    } else {
      window.setTimeout(send, 0);
    }
  }
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (data === null || typeof data !== 'object') return;
    if (data.type === 'pdfdesk:inner-scroll-by' && typeof data.delta === 'number' && isFinite(data.delta)) {
      var root = scrollRoot();
      if (root !== null && root !== undefined) {
        quietUntil = Math.max(quietUntil, clock() + 300);
        root.scrollTop = Math.max(0, topNow() + data.delta);
      }
      return;
    }
    if (data.type !== 'pdfdesk:restore-scroll' && data.type !== 'pdfdesk:note-place-restore') return;
    quietUntil = Math.max(quietUntil, clock() + 300);
  });
})();
`

/* ------------------------------------------------------------------------- *
 * Interactive check (quiz)
 * ------------------------------------------------------------------------- */

/**
 * The page script of one 检验理解 quiz (2026-12-14, slice E).
 *
 * A `check` block's text is one ```` ```pdfdesk-quiz ```` fence, and the note
 * page renders it as a quiz (see `renderQuizFence`). This script is the whole
 * interactive half, shipped only into a page that draws one:
 *
 * - every `.pdfdesk-quiz` is wired on its own. Its nearest
 *   `[data-pdfdesk-quiz-block]` ancestor is the `check` callout, which is what
 *   names the block; a quiz outside such a card is still interactive and simply
 *   reports nothing (a quiz that names no block cannot be saved).
 * - A card that already carries `data-pdfdesk-quiz-submitted="1"` shows the
 *   reader's own previous answers: the radios named by
 *   `data-pdfdesk-quiz-answers` are checked, the key is open, the chosen options
 *   are marked right/wrong and the button reads 已提交 and is disabled.
 * - Otherwise the button stays disabled until every question has an answer. A
 *   press settles the quiz locally (key open, marks, 已提交) and then reports
 *   `{ type: 'pdfdesk:quiz', address, block, answers }` to the parent. `address`
 *   is the nearest `[data-pdfdesk-address]` ancestor's address — the note card
 *   that owns the block — and `answers` are the 0-based option values, so the
 *   parent can store the reader's submission with the block it belongs to.
 * - Printing always shows the answers: `beforeprint` opens every key and
 *   disables every button, `afterprint` puts an unsubmitted quiz back the way
 *   the reader left it.
 *
 * The script has no network request, no `eval`, no `innerHTML` and no storage
 * access: the document is sandboxed without same-origin, and localStorage would
 * not survive it. Nothing is reported twice, and the message is sent only from
 * the submit press — never from a restored submission.
 */
const QUIZ_SCRIPT = `(function () {
  var QUIZ = '.pdfdesk-quiz';
  var QUESTION = '.pdfdesk-quiz-q';
  var OPTION = 'input[type="radio"]';
  var OPT = '.pdfdesk-quiz-opt';
  var SUBMIT = '.pdfdesk-quiz-submit';
  var KEY = '.pdfdesk-quiz-key';
  var BLOCK_ATTR = 'data-pdfdesk-quiz-block';
  var ANSWERS_ATTR = 'data-pdfdesk-quiz-answers';
  var SUBMITTED_ATTR = 'data-pdfdesk-quiz-submitted';
  var ADDRESS_ATTR = 'data-pdfdesk-address';
  var TYPE = 'pdfdesk:quiz';
  var ASK_TEXT = '提交答案';
  var DONE_TEXT = '已提交';
  var MAX_ANSWERS = 20;

  function attrOf(node, name) {
    if (node === null || node === undefined || typeof node.getAttribute !== 'function') return '';
    var value = node.getAttribute(name);
    return typeof value === 'string' ? value : '';
  }
  function listOf(node, selector) {
    var found = node !== null && node !== undefined && typeof node.querySelectorAll === 'function'
      ? node.querySelectorAll(selector)
      : [];
    var list = [];
    for (var index = 0; index < found.length; index += 1) list.push(found[index]);
    return list;
  }
  function firstOf(node, selector) {
    var found = listOf(node, selector);
    return found.length === 0 ? null : found[0];
  }
  function trimOf(value) {
    var text = String(value);
    var start = 0;
    var end = text.length;
    while (start < end && text.charAt(start) === ' ') start += 1;
    while (end > start && text.charAt(end - 1) === ' ') end -= 1;
    return text.slice(start, end);
  }
  function numberAt(value) {
    var text = trimOf(value);
    if (text === '') return -1;
    var number = Number(text);
    if (!isFinite(number) || Math.floor(number) !== number) return -1;
    if (number < 0 || number > 99) return -1;
    return number;
  }
  function answersOf(value) {
    var parts = String(value).split(',');
    var list = [];
    for (var index = 0; index < parts.length && index < MAX_ANSWERS; index += 1) {
      list.push(numberAt(parts[index]));
    }
    return list;
  }
  function optionsOf(question) {
    return listOf(question, OPTION);
  }
  function chosenOf(question) {
    var inputs = optionsOf(question);
    for (var index = 0; index < inputs.length; index += 1) {
      if (inputs[index].checked === true) return numberAt(attrOf(inputs[index], 'value'));
    }
    return -1;
  }
  function chosenAll(questions) {
    var list = [];
    for (var index = 0; index < questions.length; index += 1) list.push(chosenOf(questions[index]));
    return list;
  }
  function completeOf(questions) {
    if (questions.length === 0) return false;
    var chosen = chosenAll(questions);
    for (var index = 0; index < chosen.length; index += 1) {
      if (chosen[index] < 0) return false;
    }
    return true;
  }
  function labelOf(input) {
    if (input === null || input === undefined) return null;
    if (typeof input.closest !== 'function') return null;
    return input.closest(OPT);
  }
  function clearMarks(quiz) {
    var labels = listOf(quiz, OPT);
    for (var index = 0; index < labels.length; index += 1) {
      labels[index].removeAttribute('data-correct');
      labels[index].removeAttribute('data-wrong');
    }
  }
  function markAll(quiz, questions, chosen) {
    clearMarks(quiz);
    for (var index = 0; index < questions.length; index += 1) {
      var value = chosen[index];
      if (typeof value !== 'number' || value < 0) continue;
      var expected = numberAt(attrOf(questions[index], 'data-answer'));
      var inputs = optionsOf(questions[index]);
      for (var cursor = 0; cursor < inputs.length; cursor += 1) {
        if (numberAt(attrOf(inputs[cursor], 'value')) !== value) continue;
        var label = labelOf(inputs[cursor]);
        if (label === null) break;
        label.setAttribute(value === expected ? 'data-correct' : 'data-wrong', '1');
        break;
      }
    }
  }
  function selectAll(questions, answers) {
    for (var index = 0; index < questions.length && index < answers.length; index += 1) {
      if (answers[index] < 0) continue;
      var inputs = optionsOf(questions[index]);
      for (var cursor = 0; cursor < inputs.length; cursor += 1) {
        if (numberAt(attrOf(inputs[cursor], 'value')) !== answers[index]) continue;
        inputs[cursor].checked = true;
        break;
      }
    }
  }
  function showKey(quiz, shown) {
    var key = firstOf(quiz, KEY);
    if (key === null) return;
    if (shown) key.removeAttribute('hidden');
    else key.setAttribute('hidden', '');
  }
  function setButton(quiz, text, disabled) {
    var button = firstOf(quiz, SUBMIT);
    if (button === null) return;
    if (typeof text === 'string' && text !== '') button.textContent = text;
    button.disabled = disabled === true;
  }
  function wire(quiz) {
    var questions = listOf(quiz, QUESTION);
    if (questions.length === 0) return null;
    var closable = typeof quiz.closest === 'function';
    var blockNode = closable ? quiz.closest('[' + BLOCK_ATTR + ']') : null;
    var addressNode = closable ? quiz.closest('[' + ADDRESS_ATTR + ']') : null;
    var block = attrOf(blockNode, BLOCK_ATTR);
    var address = attrOf(addressNode, ADDRESS_ATTR);
    var submitted = false;
    function settle(chosen) {
      submitted = true;
      markAll(quiz, questions, chosen);
      showKey(quiz, true);
      setButton(quiz, DONE_TEXT, true);
    }
    function refresh() {
      if (submitted) return;
      setButton(quiz, ASK_TEXT, !completeOf(questions));
    }
    if (attrOf(blockNode, SUBMITTED_ATTR) === '1') {
      selectAll(questions, answersOf(attrOf(blockNode, ANSWERS_ATTR)));
      settle(chosenAll(questions));
    } else {
      refresh();
    }
    quiz.addEventListener('change', refresh);
    var button = firstOf(quiz, SUBMIT);
    if (button !== null) {
      button.addEventListener('click', function () {
        if (submitted) return;
        var chosen = chosenAll(questions);
        settle(chosen);
        if (block === '' || window.parent === window) return;
        window.parent.postMessage({ type: TYPE, address: address, block: block, answers: chosen }, '*');
      });
    }
    return {
      expand: function () {
        showKey(quiz, true);
        setButton(quiz, '', true);
      },
      restore: function () {
        showKey(quiz, submitted);
        setButton(quiz, submitted ? DONE_TEXT : ASK_TEXT, submitted ? true : !completeOf(questions));
      },
    };
  }
  var wired = [];
  var quizzes = listOf(document, QUIZ);
  for (var index = 0; index < quizzes.length; index += 1) {
    var state = wire(quizzes[index]);
    if (state !== null) wired.push(state);
  }
  if (wired.length === 0) return;
  window.addEventListener('beforeprint', function () {
    for (var index = 0; index < wired.length; index += 1) wired[index].expand();
  });
  window.addEventListener('afterprint', function () {
    for (var index = 0; index < wired.length; index += 1) wired[index].restore();
  });
})();
`

/* ------------------------------------------------------------------------- *
 * Escaping and small helpers
 * ------------------------------------------------------------------------- */

/**
 * Escape text for HTML body content.
 * @param {string} text - raw text.
 * @returns {string} escaped text.
 */
function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

/**
 * Escape one attribute value.
 * @param {string} text - raw value.
 * @returns {string} escaped value.
 */
function escapeAttr(text) {
  return escapeHtml(text).replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

/**
 * Percent-decode a link without ever throwing.
 * @param {string} value - encoded value.
 * @returns {string} decoded value, or the input when it is not valid UTF-8.
 */
function decodeSafe(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Plain text of one inline token list, for heading slugs.
 * @param {object[]} children - inline children.
 * @returns {string} the text.
 */
function inlineText(children) {
  const parts = []
  for (const child of children ?? []) {
    if (child.type === 'text' || child.type === 'code_inline' || child.type === 'math_inline') {
      parts.push(child.content ?? '')
      continue
    }
    if (child.type === 'image') {
      parts.push(child.content ?? '')
      continue
    }
    if (Array.isArray(child.children)) parts.push(inlineText(child.children))
    else if (typeof child.content === 'string') parts.push(child.content)
  }
  return parts.join(' ')
}

/**
 * A heading slug that survives Chinese, spaces and punctuation.
 * @param {string} text - heading text.
 * @returns {string} the base slug.
 */
function slugify(text) {
  const base = String(text)
    .toLowerCase()
    .replace(/[`*_~\\$^{}[\]()]/gu, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
  return base === '' ? 'section' : base
}

/**
 * A heading id that no earlier heading has taken: the base slug, then `-2`,
 * `-3`, … until free. A generated suffix is never reused, so `X`, `X`, `X 2`
 * become `x`, `x-2`, `x-2-2` — every heading keeps its own anchor and a self
 * link always lands on exactly one heading.
 * @param {string} base - slug from `slugify`.
 * @param {Set<string>} usedSlugs - ids already handed out in this document.
 * @returns {string} the free slug, recorded in `usedSlugs`.
 */
function uniqueSlug(base, usedSlugs) {
  let slug = base
  let suffix = 2
  while (usedSlugs.has(slug)) {
    slug = `${base}-${suffix}`
    suffix += 1
  }
  usedSlugs.add(slug)
  return slug
}

/* ------------------------------------------------------------------------- *
 * Vendored libraries, loaded once
 * ------------------------------------------------------------------------- */

/**
 * Evaluate one vendored UMD file in an isolated context and return its global.
 * A plain `require` is not an option: these builds test for `exports` and then
 * attach to `self`, which a `type: module` package does not provide.
 * @param {string} file - absolute path of the vendored file.
 * @param {string} globalName - the global the build exports.
 * @returns {any} the exported value.
 */
function loadVendored(file, globalName) {
  const source = readFileSync(file, 'utf8')
  const sandbox = {}
  sandbox.self = sandbox
  sandbox.window = sandbox
  vm.runInContext(source, vm.createContext(sandbox), { filename: file })
  const value = sandbox[globalName]
  if (value === undefined || value === null) throw new Error(`${file} did not expose ${globalName}`)
  return value
}

/** @type {object | null} */
let markdown = null
/** @type {object | null} */
let katex = null

/**
 * The shared markdown-it instance, with this module's rules installed.
 * @returns {object} configured markdown-it.
 */
function getMarkdown() {
  if (markdown !== null) return markdown
  const factory = loadVendored(MARKDOWN_IT_FILE, 'markdownit')
  const instance = factory({ html: false, linkify: false, typographer: false })
  installRules(instance)
  markdown = instance
  return markdown
}

/**
 * The shared KaTeX instance.
 * @returns {object} KaTeX.
 */
function getKatex() {
  if (katex !== null) return katex
  katex = loadVendored(KATEX_FILE, 'katex')
  return katex
}

/* ------------------------------------------------------------------------- *
 * markdown-it rules
 * ------------------------------------------------------------------------- */

/**
 * Register math, highlight, callout and heading rules on one instance.
 * @param {object} md - markdown-it instance.
 * @returns {void}
 */
function installRules(md) {
  installMath(md)
  installHighlight(md)
  installBoxes(md)
  installQuiz(md)
  installWalk(md)
  md.core.ruler.push('pdfdesk_callouts', calloutCoreRule)
  md.core.ruler.push('pdfdesk_exercise', exerciseCoreRule)
  // After the callout/exercise passes: they may rewrite a paragraph's children,
  // and the rating has to be read from the run the paragraph really renders.
  md.core.ruler.push('pdfdesk_box_stars', boxStarsCoreRule)
  // Last: the enumerated-line run is read from the children that will actually
  // render, after callouts/exercises may have rewritten a paragraph.
  md.core.ruler.push('pdfdesk_enum_breaks', enumBreaksCoreRule)
  md.renderer.rules.blockquote_open = renderBlockquoteOpen
  md.renderer.rules.blockquote_close = renderBlockquoteClose
  md.renderer.rules.heading_open = renderHeadingOpen
  md.renderer.rules.image = renderImage
  md.renderer.rules.paragraph_open = renderExerciseOpen
  md.renderer.rules.paragraph_close = renderExerciseClose
  md.renderer.rules.pdfdesk_ex_details_open = renderExerciseBlockOpen
  md.renderer.rules.pdfdesk_ex_details_close = renderExerciseBlockClose
}

/**
 * Render one TeX snippet, falling back to the escaped source.
 * @param {string} source - TeX without delimiters.
 * @param {boolean} displayMode - whether this is display math.
 * @param {boolean} [texSource] - carry the TeX source on the inner `.katex-html`
 *   as `data-pdfdesk-tex`, so the saved note page's own search can match the
 *   source. Only the note-reader page asks for it; every other page keeps the
 *   exact bytes it had before.
 * @returns {string} KaTeX HTML, or escaped source when KaTeX rejects it.
 */
function renderMath(source, displayMode, texSource) {
  try {
    const rendered = getKatex().renderToString(source, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      output: 'html',
      trust: false,
    })
    if (texSource === true) {
      // Attach to the inner span, never the outer `.katex`: the reading shell
      // and its tests pin `<span class="katex">`, and the source attribute rides
      // with the visual markup that the search indexes as one atom.
      return rendered.replace('<span class="katex-html"', `<span class="katex-html" data-pdfdesk-tex="${escapeAttr(source)}"`)
    }
    return rendered
  } catch {
    const delimiters = displayMode ? ['$$', '$$'] : ['$', '$']
    return `<code class="pdfdesk-math-source">${escapeHtml(delimiters[0] + source + delimiters[1])}</code>`
  }
}

/**
 * Inline `$…$` math, and the `$$…$$` pair when it is not a line of its own.
 *
 * A line that starts with `$$` is consumed by {@link mathBlockRule} before
 * inline parsing, so `mathInlineDisplayRule` only sees a display pair written
 * in the middle of a sentence (`…于是 $$x^2$$ 成立`), which models do write
 * and which the notes' `\[…\]` normalisation can produce too. A `$` inside
 * code spans is never seen here because markdown-it tokenises code first.
 * @param {object} state - markdown-it inline state.
 * @param {boolean} silent - parse-only mode.
 * @returns {boolean} whether the rule consumed input.
 */
function mathInlineRule(state, silent) {
  if (state.src.charCodeAt(state.pos) !== 0x24) return false
  if (state.src.charCodeAt(state.pos + 1) === 0x24) return mathInlineDisplayRule(state, silent)
  const start = state.pos + 1
  let cursor = start
  while (cursor < state.posMax) {
    const code = state.src.charCodeAt(cursor)
    if (code === 0x5c) {
      cursor += 2
      continue
    }
    if (code === 0x24) {
      const content = state.src.slice(start, cursor)
      if (content === '' || /^\s/u.test(content) || /\s$/u.test(content)) return false
      if (!silent) {
        const token = state.push('math_inline', 'math', 0)
        token.markup = '$'
        token.content = content
      }
      state.pos = cursor + 1
      return true
    }
    if (code === 0x0a) return false
    cursor += 1
  }
  return false
}

/**
 * In-sentence `$$…$$` display math, possibly spanning lines.
 *
 * The first unescaped closing `$$` ends the pair; the content is trimmed and
 * an empty pair is not math (it stays literal, as does an unclosed one, so
 * malformed input never throws). The token renders as display-mode KaTeX in a
 * block `<span>`: it is legal inside the paragraph and inside `<strong>`, and
 * unlike the fallback path it never leaves the opener/closer dollars visible
 * or feeds a `\tag` to KaTeX in inline mode (where it errors).
 * @param {object} state - markdown-it inline state.
 * @param {boolean} silent - parse-only mode.
 * @returns {boolean} whether the rule consumed input.
 */
function mathInlineDisplayRule(state, silent) {
  if (state.src.charCodeAt(state.pos) !== 0x24 || state.src.charCodeAt(state.pos + 1) !== 0x24) return false
  const start = state.pos + 2
  let cursor = start
  let close = -1
  while (cursor < state.posMax) {
    const code = state.src.charCodeAt(cursor)
    if (code === 0x5c) {
      cursor += 2
      continue
    }
    if (code === 0x24 && state.src.charCodeAt(cursor + 1) === 0x24) {
      close = cursor
      break
    }
    cursor += 1
  }
  if (close === -1) return false
  const content = state.src.slice(start, close).trim()
  if (content === '') return false
  if (!silent) {
    const token = state.push('math_inline_display', 'math', 0)
    token.markup = '$$'
    token.content = content
  }
  state.pos = close + 2
  return true
}

/**
 * Block `$$…$$` math, single line or spanning lines.
 * @param {object} state - markdown-it block state.
 * @param {number} startLine - first line.
 * @param {number} endLine - line limit.
 * @param {boolean} silent - parse-only mode.
 * @returns {boolean} whether the rule consumed input.
 */
function mathBlockRule(state, startLine, endLine, silent) {
  const lineStart = state.bMarks[startLine] + state.tShift[startLine]
  const lineEnd = state.eMarks[startLine]
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  if (state.src.slice(lineStart, lineStart + 2) !== '$$') return false
  if (silent) return true

  const firstText = state.src.slice(lineStart + 2, lineEnd)
  let first = firstText
  let last = ''
  let closeLine = startLine
  let found = false
  if (firstText.trimEnd().endsWith('$$')) {
    first = firstText.trimEnd().slice(0, -2)
    found = true
  } else {
    for (let line = startLine + 1; line < endLine; line += 1) {
      const begin = state.bMarks[line] + state.tShift[line]
      const end = state.eMarks[line]
      if (begin < end && state.tShift[line] < state.blkIndent) break
      const text = state.src.slice(begin, end)
      if (!text.trimEnd().endsWith('$$')) continue
      last = text.trimEnd().slice(0, -2)
      closeLine = line
      found = true
      break
    }
  }
  if (!found) return false

  const middle = closeLine > startLine
    ? state.getLines(startLine + 1, closeLine, state.tShift[startLine], true)
    : ''
  const content = `${first === '' ? '' : `${first}\n`}${middle}${last === '' ? '' : `${last}\n`}`.trim()
  if (content === '') return false

  const token = state.push('math_block', 'math', 0)
  token.block = true
  token.content = content
  token.map = [startLine, closeLine + 1]
  token.markup = '$$'
  state.line = closeLine + 1
  return true
}

/**
 * Register the math rules and renderers.
 * @param {object} md - markdown-it instance.
 * @returns {void}
 */
function installMath(md) {
  md.inline.ruler.after('escape', 'math_inline', mathInlineRule)
  md.block.ruler.before('fence', 'math_block', mathBlockRule, {
    alt: ['paragraph', 'reference', 'blockquote', 'list'],
  })
  md.renderer.rules.math_inline = (tokens, index, options, env) =>
    renderMath(tokens[index].content, false, env?.pdfdesk?.texSource === true)
  md.renderer.rules.math_inline_display = (tokens, index, options, env) =>
    `<span class="pdfdesk-math-inline-display">${renderMath(tokens[index].content, true, env?.pdfdesk?.texSource === true)}</span>`
  md.renderer.rules.math_block = (tokens, index, options, env) =>
    `<div class="pdfdesk-math-block">${renderMath(tokens[index].content, true, env?.pdfdesk?.texSource === true)}</div>\n`
}

/* ------------------------------------------------------------------------- *
 * Enumerated lines inside one paragraph
 * ------------------------------------------------------------------------- */

/** Circled digits ①–⑳, the optional enumeration family. */
const CIRCLED_DIGIT = /^[\u2460-\u2473]/u

/**
 * Decimal value of a canonical Roman numeral (1–399), or 0 when it is not one.
 * `iiii`, `vv`, `ic` and ordinary words are rejected by the round trip.
 * @param {string} word - candidate numeral, any case.
 * @returns {number} value, or 0.
 */
function romanNumeralValue(word) {
  const upper = word.toUpperCase()
  if (!/^[IVXLCDM]{1,8}$/u.test(upper)) return 0
  const digits = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }
  let total = 0
  for (let index = 0; index < upper.length; index += 1) {
    const value = digits[upper[index]]
    const next = index + 1 < upper.length ? digits[upper[index + 1]] : 0
    total += value < next ? -value : value
  }
  if (total <= 0 || total >= 400) return 0
  const table = [[100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
  let rest = total
  let canonical = ''
  for (const [amount, symbol] of table) {
    while (rest >= amount) {
      canonical += symbol
      rest -= amount
    }
  }
  return canonical === upper ? total : 0
}

/**
 * Candidate families of one marker token (`a`, `A`, `ii`, `IV`, `7`, …) in one
 * bracket style. A single `i` / `v` / `x` is both a letter and a numeral, so
 * it names both families: `i) j)` is then one alpha list and `i) ii)` one
 * roman list, and a run settles on the family every member shares. A single
 * other letter (`c)`, `d)`, `l)`) is only a letter — lists normally pass
 * through those letters, so they must never be read as Roman numerals.
 * @param {string} token - the marker text between the brackets.
 * @param {string} style - bracket style, part of the family key.
 * @returns {string[] | null} candidate family keys, or null when not a marker.
 */
function enumFamiliesOfToken(token, style) {
  if (/^\d{1,3}$/u.test(token)) return [`digit-${style}`]
  if (!/^[A-Za-z]{1,8}$/u.test(token)) return null
  const lower = token === token.toLowerCase()
  const side = lower ? 'lower' : 'upper'
  const alpha = `alpha-${side}-${style}`
  if (token.length === 1) {
    return /^[ivx]$/iu.test(token) ? [alpha, `roman-${side}-${style}`] : [alpha]
  }
  return romanNumeralValue(token) > 0 ? [`roman-${side}-${style}`] : null
}

/**
 * Enumeration families a logical line opens with, read from its first text.
 *
 * Only the start of the line counts, so an inline mention such as
 * `条件 a) 成立` is never matched. The styles (ASCII or fullwidth brackets,
 * `a)` / `(a)` / `a）` / `（a）`) are distinct families: a run has to look the
 * same on every line. A `.` after the number is deliberately not a marker —
 * that syntax belongs to Markdown's ordered lists. (`1)` at the start of a
 * list context is an ordered list too, at block level, before this rule ever
 * sees a paragraph; the `2)` / `（1）` / `(1)` forms that stay paragraph text
 * are matched here.)
 * @param {string} content - text of the line's first inline text token.
 * @returns {string[] | null} candidate families, or null.
 */
function enumFamiliesOf(content) {
  const line = content.replace(/^[ \t\u3000]+/u, '')
  if (line === '') return null
  if (CIRCLED_DIGIT.test(line)) return ['circled']
  let match = /^\(([A-Za-z]{1,8}|\d{1,3})\)/u.exec(line)
  if (match !== null) return enumFamiliesOfToken(match[1], 'round-ascii')
  match = /^（([A-Za-z]{1,8}|\d{1,3})）/u.exec(line)
  if (match !== null) return enumFamiliesOfToken(match[1], 'round-full')
  match = /^([A-Za-z]{1,8}|\d{1,3})([)）])/u.exec(line)
  if (match !== null) return enumFamiliesOfToken(match[1], match[2] === ')' ? 'right-ascii' : 'right-full')
  return null
}

/**
 * Split one paragraph's inline children into logical lines.
 *
 * A line ends at a `softbreak` / `hardbreak` child only. A token that itself
 * spans lines — inline `$$…$$` display math, a code span — has no break child
 * inside it, so its interior newlines stay inside one line and are never read
 * as the start of an enumerated line.
 * @param {object[]} children - inline children.
 * @returns {Array<{ start: number, end: number, breakIndex: number }>} lines;
 *   `end` is exclusive and `breakIndex` is the break child ending the line, or
 *   -1 for the last line.
 */
function logicalLinesOf(children) {
  const lines = []
  let start = 0
  for (let index = 0; index < children.length; index += 1) {
    const type = children[index].type
    if (type !== 'softbreak' && type !== 'hardbreak') continue
    lines.push({ start, end: index, breakIndex: index })
    start = index + 1
  }
  lines.push({ start, end: children.length, breakIndex: -1 })
  return lines
}

/**
 * Enumeration families a logical line starts with, or null.
 * @param {object[]} children - inline children of the paragraph.
 * @param {{ start: number, end: number }} line - logical line.
 * @returns {string[] | null} candidate families.
 */
function enumFamiliesAtLineStart(children, line) {
  for (let index = line.start; index < line.end; index += 1) {
    const token = children[index]
    if (token.type !== 'text' && token.type !== 'text_special') return null
    if (token.content === '') continue
    return enumFamiliesOf(token.content)
  }
  return null
}

/**
 * Turn the soft breaks around a run of enumerated lines into hard breaks.
 *
 * Notes write parallel items as consecutive lines of one paragraph
 * (`a) …\nb) …`, `(i) …\n(ii) …`, `（1）…\n（2）…`), optionally followed by a
 * concluding `**则** …` line. Markdown collapses those soft breaks to spaces,
 * so the items run together. A line starting `1)` is already a CommonMark
 * ordered list at block level and never reaches this rule; the `2)` / `（1）` /
 * `(1)` forms that stay paragraph text are handled here. This rule leaves the
 * paragraph, its children and the source storage alone and only retypes break
 * tokens: when at least two consecutive logical lines open with the same
 * family of marker, every break inside the run and the breaks immediately
 * before and after it become `hardbreak` (`<br>`). A lone marker line, an
 * inline `a)` mention, a heading, a table cell, display math and code blocks
 * never match; a break that is already a hard break is left as it is.
 * @param {object} state - markdown-it core state.
 * @returns {void}
 */
function enumBreaksCoreRule(state) {
  const tokens = state.tokens
  for (let index = 1; index + 1 < tokens.length; index += 1) {
    const inline = tokens[index]
    if (inline.type !== 'inline') continue
    if (tokens[index - 1].type !== 'paragraph_open' || tokens[index + 1].type !== 'paragraph_close') continue
    const children = inline.children
    if (!Array.isArray(children)) continue
    const lines = logicalLinesOf(children)
    if (lines.length < 2) continue
    const families = lines.map(line => enumFamiliesAtLineStart(children, line))
    let cursor = 0
    while (cursor < lines.length) {
      const opening = families[cursor]
      if (opening === null) {
        cursor += 1
        continue
      }
      // Extend while every member still shares at least one family reading
      // (an ambiguous `i)` narrows to the family its neighbours agree on).
      let shared = new Set(opening)
      let end = cursor
      while (end + 1 < lines.length) {
        const next = families[end + 1]
        if (next === null) break
        const common = next.filter(family => shared.has(family))
        if (common.length === 0) break
        shared = new Set(common)
        end += 1
      }
      if (end === cursor) {
        cursor += 1
        continue
      }
      const breaks = new Set()
      if (cursor > 0) breaks.add(lines[cursor - 1].breakIndex)
      for (let line = cursor; line < end; line += 1) breaks.add(lines[line].breakIndex)
      if (end + 1 < lines.length) breaks.add(lines[end].breakIndex)
      for (const breakIndex of breaks) {
        const token = children[breakIndex]
        if (token !== undefined && token.type === 'softbreak') token.type = 'hardbreak'
      }
      cursor = end + 1
    }
  }
}

/**
 * Inline `==highlight==`, the notes' highlight syntax (`04` §10.4).
 * @param {object} state - markdown-it inline state.
 * @param {boolean} silent - parse-only mode.
 * @returns {boolean} whether the rule consumed input.
 */
function highlightRule(state, silent) {
  if (state.src.charCodeAt(state.pos) !== 0x3d) return false
  if (state.src.charCodeAt(state.pos + 1) !== 0x3d) return false
  const start = state.pos + 2
  let cursor = start
  while (cursor < state.posMax) {
    if (state.src.charCodeAt(cursor) === 0x0a) return false
    if (state.src.charCodeAt(cursor) === 0x3d && state.src.charCodeAt(cursor + 1) === 0x3d) {
      const content = state.src.slice(start, cursor)
      if (content.trim() === '') return false
      if (!silent) {
        const token = state.push('pdfdesk_highlight', 'mark', 0)
        token.markup = '=='
        token.content = content
        const children = []
        state.md.inline.parse(content, state.md, state.env, children)
        token.children = children
      }
      state.pos = cursor + 2
      return true
    }
    cursor += 1
  }
  return false
}

/**
 * Register the highlight rule and renderer.
 * @param {object} md - markdown-it instance.
 * @returns {void}
 */
function installHighlight(md) {
  md.inline.ruler.after('emphasis', 'pdfdesk_highlight', highlightRule)
  md.renderer.rules.pdfdesk_highlight = (tokens, index, options, env, renderer) =>
    `<mark class="pdfdesk-mark">${renderer.renderInline(tokens[index].children, options, env)}</mark>`
}

/* ------------------------------------------------------------------------- *
 * The quiz fence (2026-12-14, slice E)
 * ------------------------------------------------------------------------- */

/** The one info string the quiz fence is written with. */
const QUIZ_FENCE_INFO = 'pdfdesk-quiz'

/** Most questions one fence may ask; a longer block is a broken one, not a quiz. */
const QUIZ_MAX_QUESTIONS = 20

/** Most answers one submission may carry (the descriptor and the store agree). */
const QUIZ_MAX_ANSWERS = 20

/** The widest option index one answer can name: 0–9, so one digit. */
const QUIZ_MAX_OPTION = 9

/**
 * Trimmed text of one quiz field.
 * @param {unknown} value - a JSON value.
 * @returns {string} the text, or '' for anything that is not a string.
 */
function quizTrim(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * One validated question of a quiz fence.
 *
 * A `judge` question's answer is 0 (对) or 1 (错) and its two options are the
 * fixed words; a `choice` question carries 2–4 options and an answer that is a
 * 0-based index into them. `why` is one sentence and may be missing (an older
 * writer), but a non-string `why` is not a question this page can show. Every
 * rejected shape returns null, which makes the whole fence fall back to its
 * escaped source — the page never renders half a quiz.
 * @param {unknown} entry - one element of `questions`.
 * @returns {{ type: 'judge' | 'choice', stem: string, why: string, answer: number, options: string[] } | null} the question, or null.
 */
function quizQuestion(entry) {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return null
  const record = /** @type {Record<string, unknown>} */ (entry)
  const stem = quizTrim(record.stem)
  if (stem === '') return null
  if (record.why !== undefined && typeof record.why !== 'string') return null
  const why = quizTrim(record.why)
  if (record.type === 'judge') {
    const answer = typeof record.answer === 'number' ? record.answer : Number.NaN
    if (!Number.isInteger(answer) || answer < 0 || answer > 1) return null
    return { type: 'judge', stem, why, answer, options: ['对', '错'] }
  }
  if (record.type === 'choice') {
    if (!Array.isArray(record.options)) return null
    if (record.options.length < 2 || record.options.length > 4) return null
    const options = record.options.map(quizTrim)
    for (const option of options) if (option === '') return null
    const answer = typeof record.answer === 'number' ? record.answer : Number.NaN
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return null
    return { type: 'choice', stem, why, answer, options }
  }
  return null
}

/**
 * Parse one quiz fence body, or null when it is not a complete quiz.
 *
 * The fence is the only machine-readable part of the product, so its shape is
 * checked whole: bad JSON, a missing/oversized `questions`, or one bad question
 * all mean the fence is not a quiz. The caller then renders the raw text, which
 * keeps what the model wrote visible instead of throwing the block away.
 * @param {string} content - the fence body.
 * @returns {Array<{ type: 'judge' | 'choice', stem: string, why: string, answer: number, options: string[] }> | null} the questions, or null.
 */
function parseQuizQuestions(content) {
  let spec = null
  try {
    spec = JSON.parse(String(content))
  } catch {
    return null
  }
  if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) return null
  if (!Array.isArray(spec.questions)) return null
  if (spec.questions.length === 0 || spec.questions.length > QUIZ_MAX_QUESTIONS) return null
  const questions = []
  for (const entry of spec.questions) {
    const question = quizQuestion(entry)
    if (question === null) return null
    questions.push(question)
  }
  return questions
}

/**
 * The reader's answers one check block's descriptor carries, or null.
 *
 * The note projection forwards what the notebook store already validated; this
 * page still re-checks it, because a saved page may only carry the values the
 * route itself would accept. `answers` is a short list of 0–9 integers and
 * `submitted` says whether those answers are the reader's finished submission
 * (a half-filled quiz is never stored as submitted). Anything else is null, and
 * a callout with no quiz keeps its exact old markup.
 * @param {unknown} value - the descriptor's `quiz` field.
 * @returns {{ answers: number[], submitted: boolean } | null} the quiz, or null.
 */
function quizAnswersOf(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const record = /** @type {Record<string, unknown>} */ (value)
  if (!Array.isArray(record.answers)) return null
  if (record.answers.length > QUIZ_MAX_ANSWERS) return null
  const answers = []
  for (const answer of record.answers) {
    if (!Number.isInteger(answer) || answer < 0 || answer > QUIZ_MAX_OPTION) return null
    answers.push(answer)
  }
  return { answers, submitted: record.submitted === true }
}

/**
 * The per-document number of the next quiz, so two quizzes on one page never
 * share a radio group. Two radios with one `name` are one group even when they
 * sit in different cards, which would let the reader answer only one question
 * across the whole page. The counter lives in the render environment, so the
 * same document always renders the same names.
 * @param {object} env - render environment.
 * @returns {number} 1 for the first quiz of this document.
 */
function nextQuizNumber(env) {
  const state = env !== null && typeof env === 'object' ? env.pdfdesk : undefined
  if (state === null || typeof state !== 'object') return 1
  const current = Number.isInteger(state.quizSeq) ? state.quizSeq : 0
  state.quizSeq = current + 1
  return state.quizSeq
}

/**
 * Render one quiz text field as inline Markdown.
 *
 * The text is parsed as written, like a walk body: the page's parser has
 * `html: false`, so `<script>` in a stem is still text and can never become a
 * tag. Pre-escaping would reach the math rule first and feed `&lt;` / `&amp;`
 * to KaTeX for `$0<x<1$` or an aligned `&`, so it is left to the parser, which
 * escapes raw HTML itself. `$…$` goes through the same inline math rule every
 * other paragraph uses (the KaTeX style sheet is already shipped with the page
 * whenever the body draws a formula).
 * @param {object} md - markdown-it instance.
 * @param {string} text - the raw field text.
 * @param {object} env - render environment.
 * @returns {string} inline HTML.
 */
function quizInline(md, text, env) {
  return md.renderInline(text, env)
}

/**
 * The answer line of one question: 对/错 for a judgment, the letter plus the
 * option for a choice.
 *
 * The letter is dropped when the option already starts with it, because the
 * models write `A 的说法` as the option itself; `答案：B. 错在…` is what stays for
 * an option that carries no letter of its own.
 * @param {{ type: 'judge' | 'choice', answer: number, options: string[] }} question - the question.
 * @returns {string} the answer text.
 */
function quizKeyBody(question) {
  const option = question.options[question.answer]
  if (question.type === 'judge') return option
  const letter = String.fromCharCode(65 + question.answer)
  return new RegExp(`^${letter}(?![A-Za-z])`, 'iu').test(option) ? option : `${letter}. ${option}`
}

/**
 * Render one ```pdfdesk-quiz fence as the interactive block.
 *
 * A valid fence is a bordered panel of numbered questions (radios, one group per
 * question), one 提交答案 button that starts disabled, and a hidden answer key.
 * The key prints every answer with its one-sentence reason; `QUIZ_SCRIPT` opens
 * it on submit and for the print pass. The question number, the key line and the
 * radio names are generated here, so a page's markup is exactly what the script
 * expects.
 *
 * A fence that is not a complete quiz renders as `<pre class="pdfdesk-quiz-bad">`
 * with its escaped source: the page keeps showing what was written instead of
 * dropping the block or failing the whole render.
 * @param {object} token - the fence token.
 * @param {object} md - markdown-it instance.
 * @param {object} env - render environment.
 * @returns {string} HTML.
 */
function renderQuizFence(token, md, env) {
  const questions = parseQuizQuestions(token.content)
  if (questions === null) {
    return `<pre class="pdfdesk-quiz-bad"><code>${escapeHtml(String(token.content).trimEnd())}</code></pre>\n`
  }
  const number = nextQuizNumber(env)
  const parts = ['<div class="pdfdesk-quiz" data-quiz>\n']
  questions.forEach((question, index) => {
    const name = `pdfdesk-quiz-${number}-q${index}`
    parts.push(`<div class="pdfdesk-quiz-q" data-answer="${question.answer}">\n`)
    parts.push(`<p class="pdfdesk-quiz-stem"><span class="pdfdesk-quiz-no">${index + 1}.</span>${quizInline(md, question.stem, env)}</p>\n`)
    question.options.forEach((option, value) => {
      parts.push(`<label class="pdfdesk-quiz-opt"><input type="radio" name="${name}" value="${value}"> ${quizInline(md, option, env)}</label>\n`)
    })
    parts.push('</div>\n')
  })
  parts.push('<button type="button" class="pdfdesk-quiz-submit" disabled>提交答案</button>\n')
  parts.push('<div class="pdfdesk-quiz-key" hidden>\n')
  questions.forEach((question, index) => {
    const why = question.why === '' ? '' : quizInline(md, `（${question.why}）`, env)
    parts.push(`<p class="pdfdesk-quiz-ans"><span class="pdfdesk-quiz-no">${index + 1}.</span>答案：${quizInline(md, quizKeyBody(question), env)}${why}</p>\n`)
  })
  parts.push('</div>\n</div>\n')
  return parts.join('')
}

/**
 * Register the quiz fence renderer.
 *
 * Only the one info string is claimed: every other fence (and a fence with no
 * info string) goes to markdown-it's own rule, saved here first, so a page
 * without the quiz syntax keeps byte-for-byte the code blocks it always had.
 * @param {object} md - markdown-it instance.
 * @returns {void}
 */
function installQuiz(md) {
  const fallback = md.renderer.rules.fence
  md.renderer.rules.fence = (tokens, index, options, env, renderer) => {
    if (String(tokens[index].info ?? '').trim() !== QUIZ_FENCE_INFO) {
      return fallback(tokens, index, options, env, renderer)
    }
    return renderQuizFence(tokens[index], md, env)
  }
}

/* ------------------------------------------------------------------------- *
 * The walk fence (2026-12-14, slice H)
 * ------------------------------------------------------------------------- */

/** The one info string the walk fence is written with. */
const WALK_FENCE_INFO = 'pdfdesk-walk'

/** Most steps a walk may draw; the prompt asks for 3–5. */
const WALK_MAX_STEPS = 8

/** Longest step title kept, in characters; the prompt asks for 12. */
const WALK_TITLE_LIMIT = 24

/**
 * Longest step body kept, in characters. The prompt caps the Chinese
 * characters at 200 with formulas excluded, so a compliant body can be longer
 * than that once its `$…$` markup is counted; leave room for it.
 */
const WALK_BODY_LIMIT = 600

/**
 * One trimmed walk text field, cut to `limit` characters.
 *
 * The prompt asks for a 12-character title and 1–3 sentences per body, but a model
 * that overshoots still wrote a step, not a broken fence: the text is cut instead
 * of the block being dropped. The cut counts code points so a surrogate pair is
 * never split, and it ends with an ellipsis.
 * @param {unknown} value - the field from the JSON.
 * @param {number} limit - most code points to keep.
 * @returns {string} the text, or '' for anything that is not a non-empty string.
 */
function walkText(value, limit) {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  if (text === '') return ''
  const chars = Array.from(text)
  return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : text
}

/**
 * One walk body, cut to `limit` characters without cutting a formula in half.
 *
 * A body is inline Markdown: when it is too long, the cut must not land inside
 * `$…$` or `$$…$$`. Leaving an opening `$` behind turns every following
 * formula into plain text (and a `$` the reader never wrote into the printed
 * proof). So the cut stops at the last complete formula that fits, or takes
 * the next complete formula when the cut lands inside one; only an unclosed
 * formula is dropped. The helper counts code points and ends with an ellipsis
 * exactly like {@link walkText}.
 * @param {unknown} value - the body from the JSON.
 * @param {number} limit - most code points to keep, before any complete formula may extend the cut.
 * @returns {string} the text, or '' for anything that is not a non-empty string.
 */
function walkBodyText(value, limit) {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  if (text === '') return ''
  const chars = Array.from(text)
  if (chars.length <= limit) return text
  const atLimit = cut => {
    let safe = cut
    // Do not leave half of a backslash escape at the end.
    let slashes = 0
    for (let index = safe - 1; index >= 0 && chars[index] === '\\'; index -= 1) slashes += 1
    if (slashes % 2 === 1) safe -= 1
    while (safe > 0 && /\s/u.test(chars[safe - 1])) safe -= 1
    return safe > 0 ? `${chars.slice(0, safe).join('')}…` : `${chars.slice(0, limit).join('')}…`
  }
  // Which math delimiter is open where the limit lands, and where it opened?
  let open = -1
  let delimiter = 1
  let at = 0
  while (at < limit) {
    const char = chars[at]
    if (char === '\\') {
      at += 2
      continue
    }
    if (char === '$') {
      const width = chars[at + 1] === '$' ? 2 : 1
      if (open < 0) {
        open = at
        delimiter = width
      } else if (width === delimiter) {
        open = -1
      }
      at += width
      continue
    }
    at += 1
  }
  // Close the formula the limit fell into when its closing delimiter is there;
  // an unclosed formula is dropped rather than printed as raw `$…$` source.
  let cut = limit
  if (open >= 0) {
    let close = -1
    let cursor = limit
    while (cursor < chars.length) {
      const char = chars[cursor]
      if (char === '\\') {
        cursor += 2
        continue
      }
      if (char === '$') {
        const width = chars[cursor + 1] === '$' ? 2 : 1
        if (delimiter === 2 && width === 2) {
          close = cursor + 2
          break
        }
        if (delimiter === 1 && width === 1) {
          close = cursor + 1
          break
        }
      }
      cursor += 1
    }
    cut = close >= 0 ? close : open
  }
  return atLimit(cut)
}

/**
 * Parse one walk fence body, or null when it is not a walk.
 *
 * The fence is `{"steps":[{"title":"…","body":"…"}]}`: at least one step, each with
 * a non-empty title and body. More steps than {@link WALK_MAX_STEPS} keeps the
 * first ones — the block is written, not broken — while a missing title or body
 * (or a body that is not the object above) is a shape error: the caller then
 * prints the fence's own text instead of half a walk.
 * @param {string} content - the fence body.
 * @returns {Array<{ title: string, body: string }> | null} the steps, or null.
 */
function parseWalkSteps(content) {
  let spec = null
  try {
    spec = JSON.parse(String(content))
  } catch {
    return null
  }
  if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) return null
  if (!Array.isArray(spec.steps) || spec.steps.length === 0) return null
  const steps = []
  for (const entry of spec.steps.slice(0, WALK_MAX_STEPS)) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return null
    const record = /** @type {Record<string, unknown>} */ (entry)
    const title = walkText(record.title, WALK_TITLE_LIMIT)
    const body = walkBodyText(record.body, WALK_BODY_LIMIT)
    if (title === '' || body === '') return null
    steps.push({ title, body })
  }
  return steps
}

/**
 * Render one ```pdfdesk-walk fence as the folded step list.
 *
 * A valid fence is `<div class="pdfdesk-walk">` holding one `<details>` per step:
 * the first step open, the rest folded, so the block reads as a short proof at a
 * glance and still fits a note card. The body is inline Markdown, so `$…$` goes
 * through the same math rule every other paragraph uses; the title is plain text
 * (the prompt asks for a phrase) and is only escaped.
 *
 * The body is parsed **without** the pre-escape the quiz applies. The parser this
 * page uses has `html: false`, so a `<script>` in a body is text either way; the
 * pre-escape would only reach the math rule first, and `$0<x<1$` or an aligned
 * `&` would then arrive at KaTeX as `&lt;`/`&amp;` and print as a red parse error
 * — the one thing a proof full of inequalities cannot afford. So the body is
 * parsed as written, and the escaping stays where the parser does it; the
 * bad-fence fallback still escapes the whole fence source.
 *
 * A fence that is not a walk renders as `<pre class="pdfdesk-walk-bad">` with its
 * escaped source, the same fallback the quiz fence uses: the page keeps showing
 * what was written instead of dropping the block or failing the whole render.
 *
 * No script is shipped with it: every step is a plain `<details>`, and the fixed
 * print helper (always in the document) opens every `details` for the print pass.
 * @param {object} token - the fence token.
 * @param {object} md - markdown-it instance.
 * @param {object} env - render environment.
 * @returns {string} HTML.
 */
function renderWalkFence(token, md, env) {
  // T-20261218-35: the new answer is one continuous proof. Older generated
  // answers keep the legacy steps JSON and its step foldout untouched.
  try {
    const spec = JSON.parse(String(token.content))
    if (spec !== null && typeof spec === 'object' && typeof spec.proof === 'string' && spec.proof.trim() !== '') {
      const proof = spec.proof.trim()
      if (proof.length <= WALK_BODY_LIMIT * 4) {
        return `<div class="pdfdesk-co pdfdesk-co--proof"><div class="pdfdesk-walk pdfdesk-walk-prose">${md.render(proof, env)}</div></div>\n`
      }
    }
  } catch {
    // Fall through to the legacy parser and its bad-fence fallback.
  }
  const steps = parseWalkSteps(token.content)
  if (steps === null) {
    return `<pre class="pdfdesk-walk-bad"><code>${escapeHtml(String(token.content).trimEnd())}</code></pre>\n`
  }
  const parts = ['<div class="pdfdesk-walk">\n']
  steps.forEach((step, index) => {
    parts.push(index === 0 ? '<details class="pdfdesk-walk-step" open>\n' : '<details class="pdfdesk-walk-step">\n')
    parts.push(`<summary class="pdfdesk-walk-title">${index + 1}. ${escapeHtml(step.title)}</summary>\n`)
    parts.push(`<div class="pdfdesk-walk-body">${md.renderInline(step.body, env)}</div>\n`)
    parts.push('</details>\n')
  })
  parts.push('</div>\n')
  return parts.join('')
}

/**
 * Register the walk fence renderer.
 *
 * Only the one info string is claimed: every other fence goes to the rule saved
 * here first (the quiz's, which itself saved the parser's), so a page without the
 * walk syntax keeps byte-for-byte the code blocks it always had.
 * @param {object} md - markdown-it instance.
 * @returns {void}
 */
function installWalk(md) {
  const fallback = md.renderer.rules.fence
  md.renderer.rules.fence = (tokens, index, options, env, renderer) => {
    if (String(tokens[index].info ?? '').trim() !== WALK_FENCE_INFO) {
      return fallback(tokens, index, options, env, renderer)
    }
    return renderWalkFence(tokens[index], md, env)
  }
}

/* ------------------------------------------------------------------------- *
 * Callouts
 * ------------------------------------------------------------------------- */

/**
 * One callout tag line: `> [!类型] 标题`, with `-` meaning "start collapsed".
 * The value is matched against the inline content (the blockquote marker is
 * already stripped by markdown-it).
 */
const CALLOUT_TAG = /^\[!([^\]\n]+)\]([+-]?)[ \t]*([\s\S]*)$/u

/** Prefix of one note-card anchor id: `addr-<address>`. */
const ADDRESS_ANCHOR_PREFIX = 'addr-'

/** Most entries one explicit TOC may list; `note-projection.js` caps at the same number. */
const TOC_LIMIT = 200

/** Type aliases: English names the models also write, and the handout names. */
const KIND_ALIASES = new Map([
  ['定义', '定义'], ['definition', '定义'], ['def', '定义'],
  ['定理', '定理'], ['theorem', '定理'], ['thm', '定理'],
  ['引理', '引理'], ['lemma', '引理'], ['lem', '引理'],
  ['推论', '推论'], ['corollary', '推论'], ['cor', '推论'],
  ['命题', '命题'], ['proposition', '命题'], ['prop', '命题'],
  ['公理', '公理'], ['axiom', '公理'], ['ax', '公理'],
  ['习题', '习题'], ['exercise', '习题'], ['exr', '习题'],
  ['公式', '公式'], ['formula', '公式'],
  ['例子', '例子'], ['例', '例子'], ['example', '例子'], ['eg', '例子'], ['例题', '例子'],
  ['情景', '情景'], ['scene', '情景'],
  ['证明', '证明'], ['proof', '证明'], ['prf', '证明'], ['证', '证明'],
  ['推导', '推导'], ['derivation', '推导'],
  ['注意', '注意'], ['注', '注意'], ['caution', '注意'], ['warning', '注意'], ['警示', '注意'],
  ['问题', '问题'], ['question', '问题'], ['gap', '问题'],
  ['答案', '答案'], ['answer', '答案'], ['sol', '答案'], ['solution', '答案'],
  ['提示', '提示'], ['hint', '提示'], ['tip', '提示'],
  ['重要', '重要'], ['important', '重要'],
  ['说明', '说明'], ['remark', '说明'], ['explain', '说明'], ['note', '说明'],
  ['补注', '补注'], ['aside', '补注'], ['extra', '补注'],
  ['章首', '章首'], ['chapter', '章首'],
  ['stmt', '题干'], ['题干', '题干'],
])

/**
 * How each type is shown: CSS slug, label, title prefix and title mode.
 *
 * A typed style (定理/定义/引理/推论/命题/公理/例子/习题) keeps `prefix: ''`
 * because a projected headline already contains the printed type (`定理 18`,
 * `引理 2`); adding `定理：` would duplicate it. The label is still the fallback
 * when the title is empty. `prefix` types always print `类型：标题` (and just the
 * type when the title is empty); `title` types print the title as written (the
 * converters do the same for 引理/推论); `fixed` types print `证明`/`推导` plus
 * an optional title. `details` types are foldable even without `-`; a trailing
 * `-` folds any type.
 */
const CALLOUT_STYLES = new Map([
  ['章首', { slug: 'chapter', label: '章首', prefix: '', mode: 'title' }],
  ['定义', { slug: 'definition', label: '定义', prefix: '', mode: 'prefix' }],
  ['定理', { slug: 'theorem', label: '定理', prefix: '', mode: 'title' }],
  ['引理', { slug: 'lemma', label: '引理', prefix: '', mode: 'title' }],
  ['推论', { slug: 'corollary', label: '推论', prefix: '', mode: 'title' }],
  ['命题', { slug: 'proposition', label: '命题', prefix: '', mode: 'title' }],
  ['公理', { slug: 'axiom', label: '公理', prefix: '', mode: 'title' }],
  ['公式', { slug: 'formula', label: '公式', prefix: '公式：', mode: 'prefix' }],
  ['例子', { slug: 'example', label: '例子', prefix: '', mode: 'prefix' }],
  ['习题', { slug: 'exercise', label: '习题', prefix: '', mode: 'title' }],
  ['情景', { slug: 'scene', label: '情景', prefix: '情景：', mode: 'prefix' }],
  ['证明', { slug: 'proof', label: '证明', prefix: '', mode: 'fixed', qed: true }],
  ['推导', { slug: 'proof', label: '推导', prefix: '', mode: 'fixed', qed: true }],
  // 2026-12-14 slice B: the two answer blocks a note page's buttons produce reuse
  // the existing proof and answer slugs, so they need no colours of their own.
  ['按例子的证明', { slug: 'proof', label: '按例子的证明', prefix: '', mode: 'title' }],
  ['注意', { slug: 'note', label: '注意', prefix: '注意：', mode: 'prefix' }],
  // 2026-12-14 (T-105): a Q&A card taken from one answer is its own kind, so
  // the page can give it the one button back to that answer. It keeps the 说明
  // colour (same `remark` slug); only the type name differs.
  ['答疑', { slug: 'remark', label: '答疑', prefix: '', mode: 'title' }],
  ['问题', { slug: 'question', label: '问题', prefix: '问题：', mode: 'prefix' }],
  ['答案', { slug: 'answer', label: '答案', prefix: '答案：', mode: 'prefix', details: true }],
  ['检验', { slug: 'answer', label: '检验', prefix: '', mode: 'title' }],
  ['提示', { slug: 'hint', label: '提示', prefix: '提示：', mode: 'prefix', details: true }],
  ['重要', { slug: 'important', label: '重要', prefix: '重要：', mode: 'prefix' }],
  ['说明', { slug: 'remark', label: '说明', prefix: '', mode: 'title' }],
  ['补注', { slug: 'aside', label: '补注', prefix: '', mode: 'title' }],
  ['题干', { slug: 'stmt', label: '题干', prefix: '', mode: 'title' }],
  ['缺口', { slug: 'gap', label: '缺口', prefix: '', mode: 'title' }],
  ['出处', { slug: 'source', label: '出处', prefix: '', mode: 'title' }],
  // A companion illustration inserted below a note card: the caption is the
  // block's own title and the body is its Markdown image.
  ['图', { slug: 'figure', label: '', prefix: '', mode: 'title' }],
  // Not a printed card: `note-projection.js` writes `> [!锚]` for a source
  // address that has no note content, and the CSS below makes it invisible but
  // still a real element at its place in the document, so a deep link to it
  // still scrolls there.
  ['锚', { slug: 'anchor', label: '锚', prefix: '', mode: 'title' }],
  ['解', { slug: 'solution', label: '解', prefix: '', mode: 'fixed' }],
  // T-20261218-37: user-written reflections (notebook.reflections[], never a
  // model card). The projection fixes the headline to 我的感悟; the slug only
  // gives them a quiet colour of their own.
  ['感悟', { slug: 'reflection', label: '我的感悟', prefix: '', mode: 'title' }],
])

/**
 * Normalise one callout type.
 * @param {string} raw - the text between `[!` and `]`.
 * @returns {string} a canonical kind, or the trimmed raw text when unknown.
 */
function canonicalKind(raw) {
  const trimmed = String(raw).trim()
  return KIND_ALIASES.get(trimmed.toLowerCase()) ?? KIND_ALIASES.get(trimmed) ?? trimmed
}

/**
 * Style row for one canonical kind; unknown types get a neutral card.
 * @param {string} kind - canonical kind.
 * @returns {{ slug: string, label: string, prefix: string, mode: string, details?: boolean, qed?: boolean }} style.
 */
function styleOf(kind) {
  return CALLOUT_STYLES.get(kind) ?? { slug: 'unknown', label: kind, prefix: '', mode: 'title' }
}

/**
 * Remove the leading `[!类型]-` marker from an already-tokenised inline run.
 * The marker is always inside the first text child; `[!` is not markup.
 * @param {object} inline - the inline token.
 * @param {number} length - characters to drop.
 * @returns {void}
 */
function stripInlinePrefix(inline, length) {
  const children = inline.children ?? []
  const first = children[0]
  if (first !== undefined && first.type === 'text' && first.content.length >= length) {
    first.content = first.content.slice(length)
    if (first.content === '') children.shift()
  }
  inline.content = String(inline.content).slice(length)
}

/**
 * Annotate callout blockquotes and split them from their neighbours.
 *
 * The Markdown parser merges `> a` lines into one blockquote, while the notes
 * spec starts a new callout at every `[!类型]` line even without a blank line.
 * `prepareCalloutSource` inserts that blank line outside fenced code, so each
 * callout arrives here as one blockquote.
 * @param {object} state - markdown-it core state.
 * @returns {void}
 */
function calloutCoreRule(state) {
  const tokens = state.tokens
  const drops = new Set()
  for (let index = 0; index < tokens.length; index += 1) {
    const open = tokens[index]
    if (open.type !== 'blockquote_open') continue

    // Find the matching close token, so both ends carry the same callout meta.
    let depth = 0
    let closeIndex = -1
    for (let cursor = index; cursor < tokens.length; cursor += 1) {
      if (tokens[cursor].type === 'blockquote_open') depth += 1
      else if (tokens[cursor].type === 'blockquote_close') {
        depth -= 1
        if (depth === 0) {
          closeIndex = cursor
          break
        }
      }
    }
    if (closeIndex === -1) continue

    // The first inline run that is not inside a nested blockquote is the tag line.
    let inlineIndex = -1
    let nested = 0
    for (let cursor = index + 1; cursor < closeIndex; cursor += 1) {
      const token = tokens[cursor]
      if (token.type === 'blockquote_open') {
        nested += 1
        continue
      }
      if (token.type === 'blockquote_close') {
        nested -= 1
        continue
      }
      if (nested === 0 && token.type === 'inline') {
        inlineIndex = cursor
        break
      }
    }
    if (inlineIndex === -1) continue

    const inline = tokens[inlineIndex]
    const match = CALLOUT_TAG.exec(inline.content)
    if (match === null) continue

    // Models sometimes write `> [!命题 18] 张量积刻画`; keep the number visible
    // by reading the tag as 命题 + number and putting it before the title.
    const rawKind = match[1].trim()
    let kind = canonicalKind(rawKind)
    let kindPrefix = ''
    if (kind === rawKind) {
      const numbered = /^([^\d\s]+)\s+(\d[\d.]*)$/u.exec(rawKind)
      const mapped = numbered === null ? undefined : KIND_ALIASES.get(numbered[1])
      if (mapped !== undefined) {
        kind = mapped
        kindPrefix = rawKind
      }
    }
    const style = styleOf(kind)
    const markerLength = match[0].length - match[3].length
    stripInlinePrefix(inline, markerLength)

    // The tag line and the body's first line share one paragraph in Markdown;
    // the first soft break is the line between them (see 04 §10.1).
    const children = inline.children ?? []
    let breakIndex = children.findIndex(child => child.type === 'softbreak' || child.type === 'hardbreak')
    if (breakIndex === -1) breakIndex = children.length
    const titleChildren = children.slice(0, breakIndex)
    inline.children = children.slice(breakIndex + 1)
    const lineBreak = inline.content.indexOf('\n')
    inline.content = lineBreak === -1 ? '' : inline.content.slice(lineBreak + 1)
    const bodyEmpty = inline.children.length === 0

    const callout = {
      kind,
      kindPrefix,
      style,
      collapse: match[2] === '-',
      details: style.details === true || match[2] === '-',
      qed: style.qed === true,
      titleChildren,
    }
    open.meta = { ...(open.meta ?? {}), callout }
    tokens[closeIndex].meta = { ...(tokens[closeIndex].meta ?? {}), callout }

    // A callout whose only paragraph was the tag line leaves an empty one; drop it.
    if (bodyEmpty) {
      const paragraphOpen = inlineIndex - 1
      const paragraphClose = inlineIndex + 1
      if (tokens[paragraphOpen]?.type === 'paragraph_open' && tokens[paragraphClose]?.type === 'paragraph_close') {
        drops.add(paragraphOpen)
        drops.add(inlineIndex)
        drops.add(paragraphClose)
      }
    }
  }
  if (drops.size > 0) state.tokens = tokens.filter((token, index) => !drops.has(index))
}

/**
 * Build the callout header HTML.
 * @param {{ style: object, kindPrefix?: string, titleChildren: object[] }} callout - callout meta.
 * @param {object} options - markdown-it options.
 * @param {object} env - render environment.
 * @param {object} renderer - markdown-it renderer.
 * @returns {string} header HTML.
 */
function calloutHeader(callout, options, env, renderer) {
  const { style } = callout
  const title = callout.titleChildren.length > 0
    ? renderer.renderInline(callout.titleChildren, options, env)
    : ''
  const hasTitle = title.trim() !== ''
  const extra = typeof callout.kindPrefix === 'string' && callout.kindPrefix !== ''
    ? escapeHtml(callout.kindPrefix)
    : ''
  if (style.mode === 'prefix') {
    if (!hasTitle) return extra === '' ? escapeHtml(style.label) : `${escapeHtml(style.prefix)}${extra}`
    return `${escapeHtml(style.prefix)}${extra === '' ? '' : `${extra} `}${title}`
  }
  if (style.mode === 'fixed') {
    const head = extra === '' ? escapeHtml(style.label) : `${escapeHtml(style.label)}：${extra}`
    return hasTitle ? `${head}：${title}` : head
  }
  if (extra !== '') return hasTitle ? `${extra} ${title}` : extra
  return hasTitle ? title : escapeHtml(style.label)
}

/**
 * Count the top-level callouts a parsed token list will render.
 *
 * A note projection's descriptor list is indexed by top-level callout order.
 * Counting the parse first lets the renderer refuse a list that does not
 * describe it exactly (a body line that starts another callout, a caller
 * passing the wrong array) instead of putting an address on the wrong card.
 * @param {object[]} tokens - parsed token list.
 * @returns {number} the number of top-level callout opens.
 */
function countTopLevelCallouts(tokens) {
  let count = 0
  for (const token of tokens) {
    if (token.type === 'blockquote_open' && token.level === 0 && token.meta?.callout !== undefined) count += 1
  }
  return count
}

/**
 * The head label of one example run (2026-12-14, 片 II), or ''.
 *
 * The projection owns the words — 「例 1–3 · 第 1–2 页」 for a run, 「例 5 · 第 2 页」
 * for a single example — because only it knows the numbers and the pages the
 * cards were read from. The page only carries the string through as the head's
 * text, so it first squashes every run of whitespace (and any line break in it)
 * into one space, and a label that is empty or past {@link GROUP_LABEL_MAX} is
 * no head at all instead of a row that could not fit the card.
 * @param {unknown} value - the descriptor's `exampleGroup.label`.
 * @returns {string} the label, or ''.
 */
function groupLabelOf(value) {
  if (typeof value !== 'string') return ''
  const label = value.replace(/\s+/gu, ' ').trim()
  if (label === '' || label.length > GROUP_LABEL_MAX) return ''
  return label
}

/**
 * The identity of one example run (2026-12-14, 片 II), or ''.
 *
 * Every card of the run names the same key, and the head's fold control carries
 * it too: the bridge finds the run's folds by that one value, and it is quoted
 * into an attribute selector, so only {@link BRIDGE_RUN_PATTERN} is accepted.
 * Anything else means the run cannot be folded as one, and the cards keep the
 * markup they had.
 * @param {unknown} value - the descriptor's `exampleGroup.key`.
 * @returns {string} the key, or ''.
 */
function groupKeyOf(value) {
  return typeof value === 'string' && RUN_KEY.test(value) ? value : ''
}

/**
 * The example run one note card belongs to, as the page validates it
 * (2026-12-14, 片 I).
 *
 * The projection's `exampleGroup` is trusted only as far as the notebook route
 * would trust it: every id must be a `blk-…` the hide/restore buttons already
 * accept, the list is de-duplicated, and the group action's one-request ceiling
 * is {@link GROUP_BLOCKS_MAX}. Anything else — no list, no valid id, a list past
 * the ceiling — is no group at all, so the card keeps its exact old markup and
 * draws no control that could not work.
 *
 * `label` and `key` (2026-12-14, 片 II) are the run's own head line and the id
 * the page hands its fold control: the projection prints 「例 1–3 · 第 1–2 页」 and
 * names the run by its first block (or address). Each is validated on its own and
 * dropped on its own — a card with a key but no label still joins the run and
 * keeps the old control, it just draws no head.
 * @param {unknown} value - the descriptor's `exampleGroup`.
 * @returns {{ blocks: string[], hidden: boolean, label: string, key: string } | null} the validated group.
 */
function exampleGroupOf(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const record = /** @type {{ blocks?: unknown, hidden?: unknown, label?: unknown, key?: unknown }} */ (value)
  if (!Array.isArray(record.blocks)) return null
  /** @type {string[]} */
  const blocks = []
  const seen = new Set()
  for (const item of record.blocks) {
    if (typeof item !== 'string' || !BLOCK_ID.test(item) || seen.has(item)) continue
    seen.add(item)
    blocks.push(item)
    if (blocks.length > GROUP_BLOCKS_MAX) return null
  }
  if (blocks.length === 0) return null
  return { blocks, hidden: record.hidden === true, label: groupLabelOf(record.label), key: groupKeyOf(record.key) }
}

/**
 * Where one example card sits in its run (2026-12-14, 片 I).
 *
 * An unknown value is left out rather than guessed: the card still joins the
 * visual run (a group exists), but no position class can be wrong and only the
 * `first` position draws the group control.
 * @param {unknown} value - the descriptor's `exampleGroupPos`.
 * @returns {'first' | 'mid' | 'last' | 'only' | ''} the position.
 */
function exampleGroupPosOf(value) {
  return typeof value === 'string' && EXAMPLE_GROUP_POSITIONS.has(value)
    ? /** @type {'first' | 'mid' | 'last' | 'only'} */ (value)
    : ''
}

/** The most exercise addresses one 习题 group row may name (a chapter's whole run). */
const ANCHOR_EXERCISES_MAX = 60

/** The longest row label a 习题 circle may name (「习题一」 is four characters). */
const ANCHOR_LABEL_MAX = 40

/**
 * The exercise addresses one 习题 group row asks its chat round for
 * (2026-12-14).
 *
 * The projection lists the addresses of the section's run (or of the product a
 * linked row opens); the page turns them into the request's scope, so the round
 * writes that section's problems instead of 「本章习题」. Each value is
 * re-validated here — a page may carry only P4 addresses — de-duplicated in
 * book order and capped at {@link ANCHOR_EXERCISES_MAX}; anything unusable is
 * dropped one entry at a time, and an empty result means no scope attribute at
 * all (the button then falls back to the old chapter-wide request).
 * @param {unknown} value - the descriptor's `exercises`.
 * @returns {string} the comma-separated addresses, or ''.
 */
function exercisesAttributeOf(value) {
  if (!Array.isArray(value)) return ''
  const seen = new Set()
  for (const item of value) {
    if (typeof item !== 'string' || !isNoteAddress(item) || seen.has(item)) continue
    seen.add(item)
    if (seen.size > ANCHOR_EXERCISES_MAX) return ''
  }
  return [...seen].join(',')
}

/**
 * The short row label a 习题 circle names (「习题一」 …), or ''.
 *
 * The projection owns the label (it prints the same string as the row's title);
 * the page only carries it through as the button's text, so a click can name the
 * group without re-reading the rendered heading. Anything with a line break, a
 * control character or more than {@link ANCHOR_LABEL_MAX} characters is dropped
 * rather than put into a button label and a chat request.
 * @param {unknown} value - the descriptor's `label`.
 * @returns {string} the label, or ''.
 */
function anchorLabelOf(value) {
  if (typeof value !== 'string') return ''
  const label = value.replace(/\s+/gu, ' ').trim()
  if (label === '' || label.length > ANCHOR_LABEL_MAX) return ''
  return label
}

/**
 * The note-card deep-link attributes one callout may carry.
 *
 * `callouts` is a per-render list from `note-projection.js`, in callout order:
 * `{ address, anchorId, block, hidden, link }`. Only a **top-level** callout
 * consumes one. A plain quote has no callout meta and never reaches here; a
 * quote nested inside a callout body is not a card either, and consuming at a
 * nested level would put every later address on the wrong block. A non-object
 * entry and an address that fails the P4 rule render no attributes, so a caller
 * that does not pass `callouts` gets exactly the old HTML. The fragment renderer
 * drops the whole list when its length does not match the parsed top-level
 * callout count, so a mismatch never shifts an address onto another card.
 *
 * The address is also returned on its own: the card's action buttons need it and
 * must not repeat the attribute-only work. So are `block` (one block id, or ''),
 * `hidden` (that block's state), `link` (the product an exercise card opens) and
 * `answer` (whether this callout renders one of the two generated answers, 2026-12-14):
 * each is re-validated here, because a page may carry only the ids and stems the
 * notebook route itself would accept.
 *
 * `quiz` (2026-12-14, slice E) is the reader's saved answers on a `check` card,
 * re-validated the same way: the card then carries the block id and the answers
 * as attributes, which is what lets the page show the quiz already answered.
 * Every other callout gets null, and therefore no quiz markup at all.
 *
 * `figure` (2026-12-15) is the companion illustration a `figure` callout opens:
 * the projection reads it from the block's `![…](<id>.svg)` image, and this
 * function re-validates it with the illustration id shape. Every other callout
 * gets `''`, so a descriptor without the field produces exactly the old markup.
 * @param {object} token - the blockquote open token.
 * @param {object} env - render environment.
 * @returns {{ attributes: string, address: string, anchorId: boolean, block: string, hidden: boolean, link: string, answer: '' | 'walk' | 'check', quiz: { answers: number[], submitted: boolean } | null, skeleton: boolean, exampleGroup: { blocks: string[], hidden: boolean, label: string, key: string } | null, exampleGroupPos: 'first' | 'mid' | 'last' | 'only' | '', exercises: string, label: string, figure: string }} ` id="addr-…" data-pdfdesk-address="…"`, ` data-…`, or '' with the validated address, whether this element owns the `addr-…` id, its block and that block's state, the stem of a linked exercise card, the answer kind, the reader's saved quiz answers, whether it is a 待写 skeleton row and which example run it sits in (2026-12-14, 片 I), the 习题 circle's scope and its row label (2026-12-14), and the illustration id a figure callout opens (2026-12-15).
 */
/**
 * The validated reflection descriptor a callout may carry (T-20261218-37), or
 * null. A reflection is not a card address: it has its own id, anchor card and
 * before/after position. Only the shapes the notebook store accepts pass, so a
 * malformed value drops every reflection attribute instead of reaching markup.
 * @param {unknown} value - the descriptor's `reflection` field.
 * @returns {{ id: string, anchor: string, position: 'before' | 'after', deleted: boolean, markdown: string } | null} the reflection, or null.
 */
function reflectionOf(value) {
  if (value === null || typeof value !== 'object') return null
  const record = /** @type {Record<string, unknown>} */ (value)
  const id = typeof record.id === 'string' ? record.id : ''
  if (!/^ref-[A-Za-z0-9_-]{1,64}$/u.test(id)) return null
  const anchor = typeof record.anchor === 'string' ? record.anchor : ''
  // Same bounds as the notebook store: an anchor names a card address but the
  // page must not drop a stored reflection's controls because its anchor did
  // not match the narrower P4 shape (it degrades to the section end instead).
  if (anchor === '' || anchor.length > 200) return null
  const position = record.position === 'before' ? 'before' : record.position === 'after' ? 'after' : ''
  if (position === '') return null
  const markdown = typeof record.markdown === 'string' ? record.markdown : ''
  return { id, anchor, position, deleted: record.deleted === true, markdown }
}

function calloutAnchorAttributes(token, env) {
  const state = env.pdfdesk
  const list = state.calloutAnchors
  /** @type {{ attributes: string, address: string, anchorId: boolean, block: string, hidden: boolean, link: string, answer: '' | 'walk' | 'check', quiz: { answers: number[], submitted: boolean } | null, skeleton: boolean, exampleGroup: { blocks: string[], hidden: boolean, label: string, key: string } | null, exampleGroupPos: 'first' | 'mid' | 'last' | 'only' | '', exercises: string, label: string, figure: string, reflection: { id: string, anchor: string, position: 'before' | 'after', deleted: boolean, markdown: string } | null }} */
  const none = {
    attributes: '',
    address: '',
    anchorId: false,
    block: '',
    hidden: false,
    link: '',
    answer: '',
    quiz: null,
    skeleton: false,
    exampleGroup: null,
    exampleGroupPos: '',
    exercises: '',
    label: '',
    figure: '',
    reflection: null,
  }
  // A callout spliced in from an exercise break-down is not part of the
  // projection's list: it must not consume the address of a later card.
  if (!Array.isArray(list) || token.level !== 0 || token.meta?.scaffold === true || state.calloutCursor >= list.length) {
    return none
  }
  state.calloutCursor += 1
  const entry = list[state.calloutCursor - 1]
  if (entry === null || typeof entry !== 'object') return none
  // T-20261218-37: a user-written reflection is its own callout kind. It owns
  // no card address and never gets `id="addr-…"`; only its own attributes do.
  const reflection = reflectionOf(entry.reflection)
  if (reflection !== null) {
    const data = ` data-pdfdesk-reflection="${escapeAttr(reflection.id)}"`
      + ` data-pdfdesk-reflection-anchor="${escapeAttr(reflection.anchor)}"`
      + ` data-pdfdesk-reflection-position="${escapeAttr(reflection.position)}"`
      + (reflection.deleted ? ' data-pdfdesk-reflection-deleted="1"' : '')
    return {
      attributes: data,
      address: '',
      anchorId: false,
      block: '',
      hidden: false,
      link: '',
      answer: '',
      quiz: null,
      skeleton: false,
      exampleGroup: null,
      exampleGroupPos: '',
      exercises: '',
      label: '',
      figure: '',
      reflection,
    }
  }
  const address = typeof entry.address === 'string' ? entry.address : ''
  if (!isNoteAddress(address)) return none
  const block = typeof entry.block === 'string' && BLOCK_ID.test(entry.block) ? entry.block : ''
  const hidden = entry.hidden === true && block !== ''
  const link = typeof entry.link === 'string' && LINK_STEM.test(entry.link) ? entry.link : ''
  // Only the two answer blocks may carry it; any other value is not a state the
  // page can be in, so it is ignored instead of reaching the markup.
  /** @type {'' | 'walk' | 'check'} */
  const answer = entry.answer === 'walk' ? 'walk' : entry.answer === 'check' ? 'check' : ''
  const quiz = quizAnswersOf(entry.quiz)
  const skeleton = entry.skeleton === true
  // 2026-12-14 (片 I): the example run a card belongs to. The group is what the
  // page draws one frame for; the position only adds its class and decides which
  // card carries the run's one control.
  const exampleGroup = exampleGroupOf(entry.exampleGroup)
  const exampleGroupPos = exampleGroup === null ? '' : exampleGroupPosOf(entry.exampleGroupPos)
  const exercises = exercisesAttributeOf(entry.exercises)
  const label = anchorLabelOf(entry.label)
  // Only the illustration id shape the math-figure schema accepts may reach the
  // markup; a bad value is dropped here rather than escaped through.
  const figure = typeof entry.figure === 'string' && FIGURE_ID.test(entry.figure) ? entry.figure : ''
  const data = ` data-pdfdesk-address="${escapeAttr(address)}"`
  if (entry.anchorId !== true) {
    return { attributes: data, address, anchorId: false, block, hidden, link, answer, quiz, skeleton, exampleGroup, exampleGroupPos, exercises, label, figure, reflection: null }
  }
  const anchor = `${ADDRESS_ANCHOR_PREFIX}${address}`
  state.addressAnchors.add(anchor)
  return {
    attributes: ` id="${escapeAttr(anchor)}"${data}`,
    address,
    anchorId: true,
    block,
    hidden,
    link,
    answer,
    quiz,
    skeleton,
    exampleGroup,
    exampleGroupPos,
    exercises,
    label,
    figure,
    reflection: null,
  }
}

/**
 * One reflection seam: the quiet line between cards that opens the editor for a
 * new 我的感悟 anchored to the card below/beside it (T-20261218-37). It ships
 * only when the page carries the bridge (`actions`); the page stylesheet keeps
 * it out of print and reveals it on hover/focus.
 * @param {string} address - the anchor card address.
 * @param {'before' | 'after'} position - which side of that card.
 * @returns {string} the seam HTML.
 */
function reflectionSeamHtml(address, position) {
  const tip = position === 'after' ? '在这张卡片下方写一条我的感悟' : '在这张卡片上方写一条我的感悟'
  return `<div class="pdfdesk-reflection-seam pdfdesk-reflection-seam--${position}" data-pdfdesk-reflection-seam="${position}">`
    + `<button type="button" class="pdfdesk-reflection-add" data-pdfdesk-reflection-add="${position}"`
    + ` data-pdfdesk-reflection-anchor="${escapeAttr(address)}" data-tip="${tip}" aria-label="${tip}">`
    + '<span class="pdfdesk-reflection-plus" aria-hidden="true">+</span></button></div>'
}

/**
 * The edit / delete / restore controls of one reflection callout. These are
 * page-local buttons the reading script wires to a `pdfdesk:reflection` message;
 * they never carry `data-pdfdesk-action`, so the card-action bridge leaves them
 * alone. A tombstone only offers 恢复.
 * @param {{ id: string, deleted: boolean }} reflection - the validated reflection.
 * @returns {string} the action row HTML.
 */
function reflectionActionHtml(reflection) {
  const id = escapeAttr(reflection.id)
  if (reflection.deleted) {
    return '<div class="pdfdesk-reflection-actions">'
      + `<button type="button" class="pdfdesk-ref-act" data-pdfdesk-reflection-op="restore"`
      + ` data-pdfdesk-reflection-id="${id}" data-tip="恢复显示这条我的感悟">恢复</button></div>`
  }
  return '<div class="pdfdesk-reflection-actions">'
    + `<button type="button" class="pdfdesk-ref-act" data-pdfdesk-reflection-op="edit"`
    + ` data-pdfdesk-reflection-id="${id}" data-tip="编辑这条我的感悟">编辑</button>`
    + `<button type="button" class="pdfdesk-ref-act pdfdesk-ref-act--danger" data-pdfdesk-reflection-op="delete"`
    + ` data-pdfdesk-reflection-id="${id}" data-tip="删除这条我的感悟（可在“全部”视图恢复）">删除</button></div>`
}

/**
 * Open a callout: a card, or a `<details>` when the type/`-` asks for folding.
 * A plain quote block falls through to markdown-it's own renderer.
 *
 * A note page's 条目 — the skeleton row of a 定理/定义/例子/习题 and the like —
 * carries its two actions (按例子的证明 / 生成习题) right after the title line
 * (after `<summary>` for a folded card, so the buttons never become the summary
 * itself). Only the callout that owns the `addr-…` id is a skeleton row, so a
 * proof, a note card or an unserialised card keeps the old markup: an address
 * alone does not make a card an entry.
 *
 * Two N2b additions ride on the same element, both only when the page ships the
 * bridge (`actions` on, so the print page has neither): a block's 隐藏/恢复
 * control next to the title, and — for an exercise card the notebook linked —
 * the whole card as the control that opens that product. A third one
 * (2026-12-14) is the one 生成解答 circle after the title of every 习题 group
 * row — the linked card, a 待写 group row and an ordinary 习题 card alike — which
 * starts the round that writes that group's answers (the button sits before any
 * other control; `link` only decides the whole-card press above).
 *
 * A generated answer (2026-12-14) is folded by default, so its two controls — the
 * new 重新生成 and that 隐藏/恢复 — are drawn **inside** its `<summary>`, after the
 * title: a control outside the summary is not visible until the reader opens the
 * answer. The bridge's click handler already answers the press without toggling
 * the fold. Every other callout keeps the old markup exactly.
 *
 * An example card that belongs to a run of consecutive examples (2026-12-14, 片 I)
 * additionally carries the run's class — `pdfdesk-example-group` plus the
 * position. A run whose cards do **not** fold gets the one 全部隐藏 / 全部恢复
 * circle on its first card, right after the title row, before the entry's own
 * controls.
 *
 * A run whose cards do fold (2026-12-14, 片 II — `[!例子]-`, the projection's
 * current shape) is one bigger card instead: every card of the run names the run
 * in `data-pdfdesk-run`, and the first (or only) card carries two run marks.
 * The first card's caption — `<div class="pdfdesk-co-grouphead">`, the
 * projection's 「例 1–3 · 第 1–2 页」 — is a quiet line under the title (2026-12-14,
 * T-103: Chromium always lays a `<details>`'s summary first, so a sibling row
 * meant to sit above it actually rendered under it). The one 全部收起 / 全部展开
 * pill sits **inside** the title row, at its right end, so the way back into a
 * shut run is always on screen. Every card outside a run, and every run the
 * projection named no head for, keeps the exact markup it had.
 * @param {object[]} tokens - token list.
 * @param {number} index - open token index.
 * @param {object} options - markdown-it options.
 * @param {object} env - render environment.
 * @param {object} renderer - markdown-it renderer.
 * @returns {string} HTML.
 */
function renderBlockquoteOpen(tokens, index, options, env, renderer) {
  const callout = tokens[index].meta?.callout
  if (callout === undefined) return renderer.renderToken(tokens, index, options)
  const anchor = calloutAnchorAttributes(tokens[index], env)
  const reflection = anchor.reflection
  // T-20261218-37: the reflection headline is fixed copy, never model output.
  const header = reflection === null
    ? calloutHeader(callout, options, env, renderer)
    : `我的感悟${reflection.deleted ? ' · 已剪枝' : ''}`
  const groupClass = anchor.exampleGroup === null
    ? ''
    : ` pdfdesk-example-group${anchor.exampleGroupPos === '' ? '' : ` pdfdesk-example-group--${anchor.exampleGroupPos}`}`
  const classes = `pdfdesk-co pdfdesk-co--${callout.style.slug}${callout.details ? ' pdfdesk-co--details' : ''}`
    + `${anchor.hidden ? ' pdfdesk-hidden' : ''}${anchor.skeleton ? ' pdfdesk-co--skeleton' : ''}`
    + `${reflection === null ? '' : ` pdfdesk-reflection${reflection.deleted ? ' pdfdesk-reflection--deleted' : ''}`}`
    + groupClass
  const actions = env.pdfdesk.actions === true
  env.pdfdesk.reflectionStack.push(reflection)
  const seamBefore = actions && reflection === null && anchor.anchorId && anchor.address !== ''
    && callout.style.slug !== 'anchor'
    ? reflectionSeamHtml(anchor.address, 'before')
    : ''
  const button = actions ? noteActionButton(callout, anchor, env) : ''
  const figureButton = actions ? figureOpenButton(callout, anchor) : ''
  const blockControl = actions ? noteBlockButton(anchor) : ''
  // 2026-12-15: a companion illustration's figure card puts its 打开 control and
  // its block's 隐藏/恢复 eye in ONE `.pdfdesk-act-group` — open first, eye last,
  // so the eye keeps the right-most seat it has on every other card. The existing
  // group rules (22px circles, 4px gap, the 60px title reserve for the pair) then
  // size the row with no new CSS, and the `.pdfdesk-act-block`-as-sibling rules
  // (86px reserve, group shifted 30px left) do not match this card. A figure
  // card without a block id still draws the same group with its one button; every
  // other card keeps the separate `.pdfdesk-act-block` it has always had.
  const blockButton = figureButton === '' ? blockControl : ''
  const figureGroup = figureButton === '' ? '' : `<span class="pdfdesk-act-group">${figureButton}${blockControl}</span>`
  const againButton = actions ? answerAgainButton(anchor) : ''
  const solveButton = actions ? exerciseSolveButton(callout, anchor) : ''
  const solveGroup = solveButton === '' ? '' : `<span class="pdfdesk-act-group">${solveButton}</span>`
  // 2026-12-14 (片 II): a folded run draws one caption and one pill instead of
  // the old whole-run eye, so the two never stand side by side on the same card.
  // The eye still serves a run whose cards do not fold (no `<details>` to
  // toggle) and a page rendered from a projection that names no caption.
  // 2026-12-14 (T-103): Chromium lays a `<details>`'s own `<summary>` first and
  // renders its non-summary siblings after it, so the old head row (a sibling
  // before the summary) actually landed *under* the title and its pill over the
  // card's circles. The caption stays that sibling row; the one control moved
  // **inside** the title row, so it is on screen while the run is a shut fold.
  const runToggle = actions && callout.details ? exampleGroupToggle(anchor, callout.collapse === true) : ''
  const runCaption = actions && callout.details ? exampleGroupLabel(anchor) : ''
  const groupButton = actions && runToggle === '' ? exampleGroupButton(anchor) : ''
  const groupAct = groupButton === '' ? '' : `<span class="pdfdesk-act-group pdfdesk-example-group-act">${groupButton}</span>`
  const runAttribute = actions && callout.details && anchor.exampleGroup !== null && anchor.exampleGroup.key !== ''
    ? ` data-pdfdesk-run="${escapeAttr(anchor.exampleGroup.key)}"`
    : ''
  // 2026-12-14 (T-105): a Q&A card's one button back to the chat sits at the
  // card's bottom-right, drawn by the close hook. The address travels on the
  // render env for exactly this open/close pair (callouts do not nest a 答疑).
  if (callout.kind === '答疑') env.pdfdesk.chatStack.push(anchor.address)
  const attributes = `${anchor.attributes}${runAttribute}${actions ? linkCardAttributes(anchor) : ''}${actions ? figureCardAttributes(callout, anchor) : ''}${quizBlockAttributes(anchor)}`
  if (callout.details) {
    const headLine = runCaption === '' ? '' : `${runCaption}\n`
    const title = runToggle === '' ? header : `<span class="pdfdesk-co-title-text">${header}</span>${runToggle}`
    if (againButton !== '') {
      return `${seamBefore}<details class="${classes}"${attributes}${callout.collapse ? '' : ' open'}>\n<summary class="pdfdesk-co-title">${header}`
        + `<span class="pdfdesk-act-group pdfdesk-act-group-inline">${againButton}${blockButton}</span></summary>\n${solveGroup}${button}${figureGroup}`
    }
    return `${seamBefore}<details class="${classes}"${attributes}${callout.collapse ? '' : ' open'}>\n${headLine}<summary class="pdfdesk-co-title">${title}</summary>\n${solveGroup}${button}${figureGroup}${blockButton}`
  }
  return `${seamBefore}<div class="${classes}"${attributes}>\n<p class="pdfdesk-co-title">${header}</p>\n${groupAct}${solveGroup}${button}${figureGroup}${blockButton}`
}

/**
 * Close a callout, adding the proof end mark when the type is a proof.
 * @param {object[]} tokens - token list.
 * @param {number} index - close token index.
 * @param {object} options - markdown-it options.
 * @param {object} env - render environment.
 * @param {object} renderer - markdown-it renderer.
 * @returns {string} HTML.
 */
function renderBlockquoteClose(tokens, index, options, env, renderer) {
  const callout = tokens[index].meta?.callout
  if (callout === undefined) return renderer.renderToken(tokens, index, options)
  const reflection = env.pdfdesk.reflectionStack.pop() ?? null
  // 2026-12-14 (T-105): the Q&A card's 「跳到这条回答」 button. The address was
  // stashed by the open hook; it is emitted here so the button is the card's
  // last line, at its bottom-right. A print page has no bridge and no chat, so
  // the button is not drawn there (the stylesheet also drops its row).
  const chatAddress = callout.kind === '答疑' ? env.pdfdesk.chatStack.pop() ?? '' : ''
  if (callout.details) return '</details>\n'
  const reflectionActions = env.pdfdesk.actions === true && reflection !== null ? reflectionActionHtml(reflection) : ''
  const reflectionSource = env.pdfdesk.actions === true && reflection !== null
    ? `<textarea class="pdfdesk-reflection-source" hidden aria-hidden="true" tabindex="-1">${escapeHtml(reflection.markdown)}</textarea>`
    : ''
  const chatRow = env.pdfdesk.actions === true && isNoteAddress(chatAddress)
    ? '<div class="pdfdesk-co-chat-row">'
      + `<button type="button" class="pdfdesk-chat-jump" data-pdfdesk-action="open-chat"`
      + ` data-pdfdesk-address="${escapeAttr(chatAddress)}" title="跳到这条回答" aria-label="跳到这条回答">`
      + '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
      + ' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>'
      + '<span>跳到这条回答</span></button></div>'
    : ''
  return `${reflectionActions}${reflectionSource}${callout.qed ? '<p class="pdfdesk-co-qed">□</p>' : ''}${chatRow}</div>\n`
}

/**
 * Split adjacent callouts before parsing, outside fenced code, so each one is
 * its own blockquote (the notes spec allows no blank line between them).
 * @param {string} source - Markdown text.
 * @returns {string} Markdown with the needed blank lines.
 */
function prepareCalloutSource(source) {
  const lines = String(source).split('\n')
  const out = []
  let fenced = false
  for (const line of lines) {
    if (/^\s*(```|~~~)/u.test(line)) {
      fenced = !fenced
      out.push(line)
      continue
    }
    const isTag = !fenced && /^\s*>\s*\[![^\]]+\]/u.test(line)
    const previous = out.length > 0 ? out[out.length - 1] : ''
    if (isTag && previous !== '' && /^\s*>/u.test(previous)) out.push('')
    out.push(line)
  }
  return out.join('\n')
}

/**
 * A GFM table row, as the notes actually write them (`| a | b |`).
 * @param {string} line - one source line.
 * @returns {boolean} whether the line is a table row with outer pipes.
 */
function isTableRow(line) {
  const trimmed = line.replace(/^\s*(?:>\s*)+/u, '').trim()
  return trimmed.length > 2 && trimmed.startsWith('|') && trimmed.endsWith('|')
}

/**
 * Protect `|` inside inline math on table rows.
 *
 * The table rule splits a row on every `|`, but a cell like `$|G|$` is one
 * cell; KaTeX renders `\vert`, so the inner pipe becomes `\vert ` and the row
 * keeps its real column count. Pipes outside math, and `\|`, are untouched.
 * @param {string} line - one table row.
 * @returns {string} the row with math pipes protected.
 */
function protectTableMathPipes(line) {
  return line.replace(/(?<!\$)\$(?!\$)([^$\n]+)\$(?!\$)/gu, (match, body) =>
    `$${body.replace(/(^|[^\\])\|/gu, '$1\\vert{}')}$`)
}

/**
 * Rewrite table rows so a math `|` cannot be mistaken for a column separator.
 * @param {string} source - Markdown text.
 * @returns {string} Markdown with protected table rows.
 */
function prepareTableMath(source) {
  return String(source)
    .split('\n')
    .map(line => (isTableRow(line) ? protectTableMathPipes(line) : line))
    .join('\n')
}

/* ------------------------------------------------------------------------- *
 * `::: ` statement / proof boxes
 * ------------------------------------------------------------------------- */

/**
 * Opening fence: up to three spaces, `:::`, one type word, then only space.
 *
 * The exercise products open a box this way (`::: stmt`) and the closing `:::`
 * is frequently glued to the end of the last body line. markdown-it only sees a
 * fence that starts a line, so `prepareBoxSource` normalises the glued closers
 * before parsing and the block rule below only has to know the two clean forms.
 */
const BOX_FENCE_OPEN = /^ {0,3}:::[ \t]*([A-Za-z][\w-]*)[ \t]*$/u

/** Closing fence: a `:::` line of its own. */
const BOX_FENCE_CLOSE = /^ {0,3}:::[ \t]*$/u

/** A closing marker glued to the end of a body line (`……:::`). */
const BOX_FENCE_TAIL = /:::[ \t]*$/u

/** A ``` / ~~~ fence line: a `:::` inside one is code, never a box. */
const BOX_CODE_FENCE = /^ {0,3}(`{3,}|~{3,})/u

/**
 * The difficulty stars a `::: stmt` body may open with: five slots, one per
 * level (`★☆☆☆☆` … `★★★★★`). The shorter runs the first products wrote
 * (`★`, `★★`, `★☆☆`, `★★☆`, `★★★`, and an unfilled `☆` tail) are still read;
 * {@link boxStarsFive} converts them by the level their filled stars meant
 * before rendering.
 *
 * The run is a rating, not body text, but only when a space or the line end
 * follows it: a `★` inside a sentence (`若 ★ 表示…`) is content and stays. The
 * ideographic space counts as a space, because the products are Chinese.
 */
const BOX_STARS = /^([★☆]{1,5})(?=[ \t\n\u3000]|$)/u

/** A well-formed run fills from the left: one to five `★`, then only `☆`. */
const BOX_STARS_SHAPE = /^★{1,5}☆{0,4}$/u

/** The number of slots a rating fills. */
const BOX_STAR_SLOTS = 5

/**
 * A run shorter than five slots → the five-slot level its filled stars mean.
 * The older products wrote three slots at most (`★★☆`), and a run without its
 * `☆` tail (`★`, `★★`) is the same level as the padded one.
 */
const BOX_STAR_SHORT_LEVELS = Object.freeze({ 1: 1, 2: 3, 3: 5 })

/**
 * The word one level stands for, by its number of filled stars (1–5). The reader
 * asked (2026-12-13) for 题干 + 难度星标 only: no 考点, no 预计时长; the five
 * levels were asked for on 2026-12-14.
 */
const BOX_STAR_TITLES = Object.freeze(['', '易', '较易', '中', '较难', '难'])

/**
 * Resolve one fence type to the card style the handout aliases already use.
 *
 * `stmt` / `prf` / `note` / `aside` are the PDF's own box names (`04` §4, §8):
 * 题干, 证明, 说明, 补注. The same table serves `> [!stmt]` callouts, so both
 * spellings of the handout boxes get one label. An unknown word keeps itself as
 * the label and becomes its own slug instead of the shared neutral one.
 * @param {string} type - the word after `:::`.
 * @returns {{ slug: string, label: string }} CSS slug and visible label.
 */
function boxStyle(type) {
  const style = styleOf(canonicalKind(type))
  if (style.slug !== 'unknown') return { slug: style.slug, label: style.label }
  const slug = String(type).toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '')
  return { slug: slug === '' ? 'unknown' : slug, label: style.label }
}

/**
 * Cut a closing fence that is glued to the end of its body line.
 *
 * The line keeps its text; the marker is re-emitted on a line of its own. A
 * code span (`…… `:::``), a table row, an escaped `\:::` and a longer colon run
 * (`::::`) are left exactly as written.
 * @param {string} line - one source line.
 * @returns {string | null} the body line, or null when this is not a glued closer.
 */
function gluedCloseBody(line) {
  const trail = BOX_FENCE_TAIL.exec(line)
  if (trail === null) return null
  const body = line.slice(0, line.length - trail[0].length).trimEnd()
  if (body === '' || body.endsWith(':') || body.endsWith('\\')) return null
  if (/^\s*\|/u.test(body)) return null
  if ((body.match(/`/gu) ?? []).length % 2 === 1) return null
  return body
}

/**
 * Emit one fence line with a blank line in front of it.
 *
 * A fence immediately under a list item or a table row would otherwise be read
 * as a lazy paragraph continuation (a `:::` line becomes list item text) before
 * the block rule ever sees it. The blank line ends that block, which is what a
 * closing fence means anyway.
 * @param {string[]} out - lines emitted so far.
 * @param {string} line - the fence line.
 * @returns {void}
 */
function pushFenceLine(out, line) {
  const previous = out[out.length - 1]
  if (previous !== undefined && previous.trim() !== '') out.push('')
  out.push(line)
}

/**
 * Normalise `::: ` fences before parsing: split a glued closing fence onto its
 * own line. Fenced code is skipped, so a `:::` inside a code block is never
 * touched. An unclosed box needs no rewrite here — the block rule leaves it
 * open and `boxCoreRule` closes it at the end of the document.
 * @param {string} source - Markdown text.
 * @returns {string} Markdown whose closing fences each start their own line.
 */
function prepareBoxSource(source) {
  const lines = String(source).split('\n')
  const out = []
  let fence = ''
  let depth = 0
  for (const line of lines) {
    const marker = BOX_CODE_FENCE.exec(line)
    if (marker !== null) {
      if (fence === '') fence = marker[1][0]
      else if (marker[1][0] === fence) fence = ''
      out.push(line)
      continue
    }
    if (fence !== '') {
      out.push(line)
      continue
    }
    if (BOX_FENCE_OPEN.test(line)) {
      depth += 1
      pushFenceLine(out, line)
      continue
    }
    if (BOX_FENCE_CLOSE.test(line)) {
      if (depth > 0) depth -= 1
      pushFenceLine(out, line)
      continue
    }
    const body = depth > 0 ? gluedCloseBody(line) : null
    if (body === null) {
      out.push(line)
      continue
    }
    depth -= 1
    out.push(body)
    pushFenceLine(out, ':::')
  }
  return out.join('\n')
}

/**
 * The stack of open boxes for one parse.
 *
 * Its length is the number of containers this rule added, which is exactly the
 * block level a fence must sit at: a fence inside a quote or a list item is at a
 * deeper level and stays literal text, so a `:::` in one container can never
 * close a box opened in another.
 * @param {object} state - markdown-it block state.
 * @returns {number[]} one recorded container level per open box.
 */
function boxStack(state) {
  if (!Array.isArray(state.pdfdeskBoxes)) state.pdfdeskBoxes = []
  return state.pdfdeskBoxes
}

/**
 * Block rule for the `::: ` fences: open a box, or close the innermost one.
 * The content between the fences is ordinary Markdown and is parsed by the
 * normal block rules.
 * @param {object} state - markdown-it block state.
 * @param {number} startLine - first line.
 * @param {number} endLine - line limit.
 * @param {boolean} silent - parse-only mode.
 * @returns {boolean} whether the rule consumed the line.
 */
function boxRule(state, startLine, endLine, silent) {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  const lineStart = state.bMarks[startLine] + state.tShift[startLine]
  const line = state.src.slice(lineStart, state.eMarks[startLine])
  const stack = boxStack(state)
  // The table rule asks its terminators while its own `table_open` tokens are
  // already pushed, so the level test cannot hold there; a fence still ends the
  // table, and the main pass then sees it at the real level.
  const tableTerminator = silent && state.parentType === 'table'
  const open = BOX_FENCE_OPEN.exec(line)
  if (open !== null) {
    if (!tableTerminator && state.level !== stack.length) return false
    if (silent) return true
    const type = open[1]
    const token = state.push('pdfdesk_box_open', 'div', 1)
    token.block = true
    token.map = [startLine, startLine + 1]
    token.markup = ':::'
    token.info = type
    token.meta = { box: boxStyle(type) }
    stack.push(token.level)
    state.line = startLine + 1
    return true
  }
  if (!BOX_FENCE_CLOSE.test(line)) return false
  const top = stack[stack.length - 1]
  if (top === undefined) return false
  if (!tableTerminator && state.level !== top + 1) return false
  if (silent) return true
  stack.pop()
  const token = state.push('pdfdesk_box_close', 'div', -1)
  token.block = true
  token.map = [startLine, startLine + 1]
  token.markup = ':::'
  state.line = startLine + 1
  return true
}

/**
 * A synthetic close token for a box that ran to the end of the document.
 * Its caller pairs it with the opener (`meta.boxOpen`), exactly like the
 * closer the block rule emits.
 * @returns {object} a markdown-it token-shaped object.
 */
function boxCloseToken() {
  return {
    type: 'pdfdesk_box_close',
    tag: 'div',
    nesting: -1,
    level: 0,
    attrs: null,
    map: null,
    children: null,
    content: '',
    markup: ':::',
    info: '',
    block: true,
    hidden: false,
    meta: {},
  }
}

/**
 * Keep the box tokens balanced: an unclosed box ends at the end of the
 * document, and a close token without an opener renders nothing. Each closer
 * also records its opener (`meta.boxOpen`): a closer token carries no box of
 * its own, and the fold decision belongs to the opener.
 *
 * The block rule already refuses both cases; this is the structural guarantee
 * for the HTML (a stray `</div>` would move every later block out of the page
 * column). It runs before the callout/exercise rules so they see a balanced list.
 * @param {object} state - markdown-it core state.
 * @returns {void}
 */
function boxCoreRule(state) {
  const tokens = state.tokens
  const stack = []
  const drops = new Set()
  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index].type === 'pdfdesk_box_open') stack.push(index)
    else if (tokens[index].type === 'pdfdesk_box_close') {
      if (stack.length === 0) drops.add(index)
      else {
        // The closer names no box of its own; pair it with its opener so the
        // renderer can decide the fold from the opener's box, which is only
        // known at render time (`actions`, and a step proof already folded).
        const openIndex = stack.pop()
        if (openIndex === undefined) drops.add(index)
        else tokens[index].meta = { ...(tokens[index].meta ?? {}), boxOpen: tokens[openIndex] }
      }
    }
  }
  if (drops.size === 0 && stack.length === 0) return
  const kept = drops.size === 0 ? tokens : tokens.filter((token, index) => !drops.has(index))
  for (const openIndex of stack) {
    const close = boxCloseToken()
    close.meta = { boxOpen: tokens[openIndex] }
    kept.push(close)
  }
  state.tokens = kept
}

/**
 * The difficulty rating one `::: stmt` body opens with, or null.
 *
 * Only the box's own **first** block counts, and only when that block is a
 * paragraph: a body that opens with a heading, a list, a table, a display
 * formula or a nested box keeps whatever it says. The run must also be followed
 * by a space or the end of the line, so `若 ★ 表示…` is never a rating.
 * @param {string} text - the first text token's own content.
 * @returns {{ stars: string, rest: string } | null} the rating and what is left of that text.
 */
function boxStarsOf(text) {
  const lead = BOX_STARS.exec(text)
  if (lead === null || !boxStarsIsRating(lead[1])) return null
  const rest = text.slice(lead[1].length).replace(/^[ \t\u3000]+/u, '')
  return { stars: lead[1], rest }
}

/**
 * Whether a `★`/`☆` run is one rating.
 *
 * The current shape is five slots. The older products did not always pad with
 * `☆`, so a shorter run of one, two or three slots is a rating too (`★★` is the
 * same level as `★★☆`). Four slots were never written and stay body text; six
 * stars never even reach this test — the leading run is capped at five, and the
 * following `★` fails the space/end lookahead.
 * @param {string} run - the `★`/`☆` run.
 * @returns {boolean} true when the run has 1, 2, 3 or 5 slots and fills from the left.
 */
function boxStarsIsRating(run) {
  const slots = run.length
  const slotsOk = slots === 1 || slots === 2 || slots === 3 || slots === BOX_STAR_SLOTS
  return slotsOk && BOX_STARS_SHAPE.test(run)
}

/**
 * Move every box's difficulty stars out of its body and onto its label row.
 *
 * The rating is content, not an address: it rides on the box's own open token
 * (`meta.stars`) and never takes part in `assignBoxAddresses`, the action
 * buttons or the TOC. Only a paragraph that opens the box body is inspected, so
 * a star run deeper in the box — or in any `prf` / `note` / `aside` body — stays
 * exactly as written. When the rating was the whole paragraph, that paragraph is
 * dropped with it: the label row already shows the badge, and an empty `<p>`
 * would only push the body down.
 * @param {object} state - markdown-it core state.
 * @returns {void}
 */
function boxStarsCoreRule(state) {
  const tokens = state.tokens
  const drops = new Set()
  for (let index = 0; index + 3 < tokens.length; index += 1) {
    const open = tokens[index]
    if (open.type !== 'pdfdesk_box_open' || open.meta?.box?.slug !== 'stmt') continue
    if (tokens[index + 1].type !== 'paragraph_open' || tokens[index + 2].type !== 'inline') continue
    if (tokens[index + 3].type !== 'paragraph_close') continue
    const inline = tokens[index + 2]
    const children = Array.isArray(inline.children) ? inline.children : []
    const first = children[0]
    if (first === undefined || first.type !== 'text') continue
    const rating = boxStarsOf(String(first.content ?? ''))
    if (rating === null) continue
    open.meta = { ...(open.meta ?? {}), stars: rating.stars }
    first.content = rating.rest
    if (rating.rest !== '') continue
    children.shift()
    if (children.length > 0) continue
    drops.add(index + 1)
    drops.add(index + 2)
    drops.add(index + 3)
  }
  if (drops.size === 0) return
  state.tokens = tokens.filter((token, index) => !drops.has(index))
}

/**
 * One rating as five slots: a five-slot run is kept, a shorter old run is
 * converted by the level its filled stars meant (1→1, 2→3, 3→5), then `☆` fills
 * the rest of the row.
 * @param {string} stars - a 1–3- or 5-slot run (`★★☆`, `★★`).
 * @returns {string} the five-slot run (`★★★☆☆`).
 */
function boxStarsFive(stars) {
  const filled = (stars.match(/★/gu) ?? []).length
  const level = stars.length < BOX_STAR_SLOTS ? (BOX_STAR_SHORT_LEVELS[filled] ?? filled) : filled
  return '★'.repeat(level) + '☆'.repeat(BOX_STAR_SLOTS - level)
}

/**
 * The badge one rating renders as: the five-slot run and the word its filled
 * stars stand for in the tooltip. An old three-slot run renders as the level it
 * meant (`★★☆` → `★★★☆☆`, 中), so a page written before the five slots keeps
 * showing the difficulty it was written with.
 * @param {string} stars - the rating (`★★☆`).
 * @returns {string} the badge HTML.
 */
function boxStarsBadge(stars) {
  const five = boxStarsFive(stars)
  const filled = (five.match(/★/gu) ?? []).length
  return `<span class="pdfdesk-stars" title="难度：${BOX_STAR_TITLES[filled] ?? ''}">${escapeHtml(five)}</span>`
}

/**
 * The 15px stroke icons of the in-page action buttons: inline SVG, so the
 * document stays self-contained, and `stroke="currentColor"` keeps both themes
 * working without a second rule. One path set per action, so the same action
 * reads the same everywhere it is offered.
 *
 * A word-only button carries `icon: ''` and a label instead: the three 拆解
 * modes are parallel choices that no single picture can tell apart.
 */
const ACT_ICON_PATHS = Object.freeze({
  // 按例子的证明: the worked derivation, not a probe.
  walk: '<path d="M4 6h10M4 12h7M4 18h10"/><path d="M17 4v7l3-2-3 5"/>',
  // 生成习题: a sheet of exercises.
  check: '<path d="M5 4h9l5 5v11H5z"/><path d="M14 4v5h5"/><path d="M9 14h6M9 17h4"/>',
  // 隐藏 / 显示: one eye, struck through while the block is folded away.
  hide: '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/>'
    + '<circle cx="12" cy="12" r="2.6"/><path d="M4 20 20 4"/>',
  show: '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/>'
    + '<circle cx="12" cy="12" r="2.6"/>',
  // 检验理解: the understanding check an addressed theorem-family box asks for.
  understanding: '<path d="M12 3.6l1.7 4.7 4.7 1.7-4.7 1.7-1.7 4.7-1.7-4.7L5.6 10l4.7-1.7z"/>'
    + '<path d="M18.6 15.9l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z"/>',
  // 生成本节: a wand with a spark, the one action a section heading offers.
  spark: '<path d="M4 20l9-9"/><path d="M15 4l.9 2.1L18 7l-2.1.9L15 10l-.9-2.1L12 7l2.1-.9z"/>'
    + '<path d="M19 12l.6 1.4L21 14l-1.4.6L19 16l-.6-1.4L17 14l1.4-.6z"/>',
  // 重新生成 / 重载: a ring arrow, the way back through the same action.
  again: '<path d="M20 12a8 8 0 1 1-3.4-6.6"/><path d="M20 4v5h-5"/>',
  // 在插图面板中打开 (2026-12-15): a framed picture, the way into the optional
  // illustration workbench at the figure this card shows.
  figure: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/>'
    + '<path d="M21 15l-5-5L5 21"/>',
  // 逻辑图: two premises feeding one conclusion.
  logic: '<rect x="3.2" y="4" width="5.2" height="3.4" rx="1"/><rect x="15.6" y="16.6" width="5.2" height="3.4" rx="1"/>'
    + '<rect x="3.2" y="16.6" width="5.2" height="3.4" rx="1"/><path d="M8.4 5.7h2.1c2.5 0 4.6 1 4.6 4.2v6.7"/>'
    + '<path d="M8.4 18.3h2.1c2.5 0 4.6-1 4.6-4.2v-1.3"/>',
  // 聊天: a chat bubble with the round's arrow — the shape the 习题 circle wore
  // while that round wrote the whole page. The circle itself is 生成解答 now and
  // wears the spark above; the bubble stays part of the icon vocabulary.
  chat: '<path d="M4 5h13a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-4 3.5V15H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/>'
    + '<path d="M8 10h6M12.5 7.5 15 10l-2.5 2.5"/>',
})

/**
 * The icon of one action button.
 * @param {string} name - the action's icon name (`walk`, `check`, `hide`, `show`, `understanding`, `spark`, `again`, `chat`).
 * @returns {string} the SVG markup, or '' for an unknown name.
 */
function actIconHtml(name) {
  const paths = ACT_ICON_PATHS[name]
  if (paths === undefined) return ''
  return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
    + ' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
    + paths
    + '</svg>'
}

/**
 * The three break-down buttons one addressed exercise box offers, in the order
 * they are drawn. The visible name is three characters or fewer (the row sits
 * on the label line); `title` carries the long explanation for the tooltip and
 * the screen reader.
 * @type {ReadonlyArray<{ action: string, label: string, title: string, icon: string }>}
 */
const SCAFFOLD_BUTTONS = Object.freeze([
  { action: BRIDGE_ACTION_SCAFFOLD_SAME, label: '同逻辑', title: '拆解（同逻辑）：先证更简单的命题', icon: '' },
  { action: BRIDGE_ACTION_SCAFFOLD_STEPS, label: '按逻辑', title: '拆解（按逻辑）：分步拆成子目标', icon: '' },
  { action: BRIDGE_ACTION_SCAFFOLD_AUTO, label: '自动', title: '拆解（自动）：让我挑一种', icon: '' },
])

/** The action a card's 重新生成 button repeats: the mode that made this card. */
const SCAFFOLD_ACTION_BY_MODE = Object.freeze({
  same: BRIDGE_ACTION_SCAFFOLD_SAME,
  steps: BRIDGE_ACTION_SCAFFOLD_STEPS,
  auto: BRIDGE_ACTION_SCAFFOLD_AUTO,
})

/** The one action button an addressed theorem-family note card offers. */
const CHECK_BUTTON = Object.freeze([
  { action: BRIDGE_ACTION_CHECK, label: '检验理解', title: '检验理解', icon: 'understanding' },
])

/**
 * The button every addressed exercise section offers next to its 拆解 row
 * (N3): read this address in the chapter's notes. It is drawn in both families
 * — a 拆解 row of three and a 检验 row of one — because the destination does not
 * depend on what kind of address it is.
 */
const NOTE_BUTTON = Object.freeze({ action: BRIDGE_ACTION_OPEN_NOTE, label: '看笔记', title: '在笔记中查看', icon: '' })

/**
 * The action buttons one addressed container offers, decided by its address alone.
 *
 * An exercise section's address (`thm-exr-…`) is a problem to break down, and it
 * offers all three 拆解 modes at once because the reader cannot know beforehand
 * which one suits the problem; every other address a button rides on belongs to
 * a theorem/definition card, where the useful check is a true/false or choice
 * question. The address family is never rewritten and both call sites already
 * carry it, so no card kind and no document type takes part in the decision.
 * @param {string} address - the container's P4 address (already validated).
 * @returns {ReadonlyArray<{ action: string, label: string, title: string, icon: string }>} the buttons.
 */
function boxActOf(address) {
  return String(address).startsWith(BRIDGE_EXERCISE_ADDRESS_PREFIX) ? SCAFFOLD_BUTTONS : CHECK_BUTTON
}

/**
 * The markup of one in-page action button.
 *
 * The markup is the frozen page contract of the buttons: the fixed bridge script
 * finds one by `data-pdfdesk-action`, reads the address from it, and takes the
 * text of the nearest `.pdfdesk-box`/`.pdfdesk-co` without the buttons' own
 * labels — or, when the button carries `data-pdfdesk-text`, that text instead
 * (the 拆解 row sits outside every box and names its problem itself).
 *
 * Every button also carries the page's own product stem when the caller knows
 * it (`pageStem`): the act a reader sends from an exercise page starts a round
 * about that product, and the answer's 加载习题 row can only name it because the
 * act carried it. A note page has no product of its own and passes none.
 * @param {{ action: string, label: string, title: string, icon: string }} act - the button's action, labels and icon name.
 * @param {string} address - the container's P4 address (already validated).
 * @param {string} link - the product stem attribute, or '' when the page has none.
 * @param {string} [text] - the text the button names itself, or '' to read it from the nearest box.
 * @param {string} [extraClass] - one extra class appended to `pdfdesk-act` (the icon-only 重新生成 control uses it).
 * @returns {string} the button HTML.
 */
function actButtonHtml(act, address, link, text = '', extraClass = '') {
  return `<button type="button" class="pdfdesk-act${extraClass === '' ? '' : ` ${extraClass}`}"`
    + ` data-pdfdesk-action="${act.action}" data-pdfdesk-address="${escapeAttr(address)}"`
    + link
    + (text === '' ? '' : ` data-pdfdesk-text="${escapeAttr(text)}"`)
    + ` title="${act.title}" aria-label="${act.title}">${act.icon === '' ? escapeHtml(act.label) : actIconHtml(act.icon)}</button>`
}

/**
 * The in-page action buttons an addressed container carries.
 *
 * A note card's check button is icon-only (`title`/`aria-label` carry the name)
 * so it adds no text to the card; an exercise box's three 拆解 buttons are a
 * short-name row, wrapped in one group span and anchored like the single one.
 * The 在笔记中查看 button joins that row in both families, so the group always
 * carries at least two buttons and one right edge keeps them all together.
 * @param {string} address - the container's P4 address (already validated).
 * @param {string} stem - the page's product stem, or '' when it has none.
 * @returns {string} the button HTML.
 */
function boxActionButton(address, stem) {
  const link = stem === '' ? '' : ` data-pdfdesk-link="${escapeAttr(stem)}"`
  const buttons = [...boxActOf(address), NOTE_BUTTON].map(act => actButtonHtml(act, address, link))
  return `<span class="pdfdesk-act-group">${buttons.join('')}</span>`
}

/**
 * The three 拆解 buttons one exercise section's break-down row offers (S4).
 *
 * Same markup as the exercise box's row, without 在笔记中查看: this row is about
 * rebuilding the break-down, not about opening the notes. It repeats the
 * section's own statement as `data-pdfdesk-text`, because the row sits outside
 * every `.pdfdesk-box` and the bridge would otherwise have no text to send.
 *
 * 2026-12-14 (T-122): a fourth, icon-only `重新生成` button repeats the mode this
 * card was made with (the same `scaffold-same` / `-steps` / `-auto` action), so
 * a press regenerates the whole card through the one existing bridge path.
 * @param {string} address - the section's P4 address (already validated).
 * @param {string} stem - the page's product stem, or '' when it has none.
 * @param {string} statement - the section's statement, as the act's text.
 * @param {string} [mode] - the card's mode (`same` / `steps` / `auto`); unknown falls back to `auto`.
 * @returns {string} the button row HTML.
 */
function scaffoldActionButtons(address, stem, statement, mode = 'auto') {
  const link = stem === '' ? '' : ` data-pdfdesk-link="${escapeAttr(stem)}"`
  const buttons = SCAFFOLD_BUTTONS.map(act => actButtonHtml(act, address, link, statement))
  const again = {
    action: SCAFFOLD_ACTION_BY_MODE[mode] ?? BRIDGE_ACTION_SCAFFOLD_AUTO,
    label: '重新生成',
    title: '重新生成',
    icon: 'again',
  }
  buttons.push(actButtonHtml(again, address, link, statement, 'pdfdesk-act-again'))
  return `<span class="pdfdesk-act-group">${buttons.join('')}</span>`
}

/**
 * The callout styles that offer an 条目's two actions: the statement-like family
 * plus 习题.
 *
 * `theorem`/`definition`/`lemma`/`corollary`/`proposition`/`axiom`/`example` are
 * what `KIND_ALIASES` resolves 定理/定义/引理/推论/命题/公理/例子 (and `thm`/`def`/
 * `lem`/`cor`/`prop`/`ax`/`eg`) to, and `exercise` is 习题: every 条目 of the note
 * page renders as one of these, and each one is a place to ask for the proof
 * worked out by example or for exercises on it. A proof (`prf`/证明), a 说明/补注
 * and an 答案或提示 are callouts *inside* an entry, not entries, so they stay out.
 */
const ACT_CALLOUT_SLUGS = new Set([
  'theorem', 'definition', 'lemma', 'corollary', 'proposition', 'axiom', 'example', 'exercise',
])

/**
 * The two actions one 条目 offers, in the order they are drawn. The card's top
 * right corner has room for two circles only, so each button is its icon and
 * `title`/`aria-label` carry the whole action for the tooltip and the screen
 * reader.
 * @type {ReadonlyArray<{ action: string, label: string, title: string, icon: string }>}
 */
const ENTRY_ACTIONS = Object.freeze([
  { action: BRIDGE_ACTION_WALK, label: '按例子的证明', title: '按例子的证明', icon: 'walk' },
  { action: BRIDGE_ACTION_CHECK, label: '生成习题', title: '生成习题', icon: 'check' },
])

/**
 * The 重载 control of one note card (2026-12-15).
 *
 * It is the same 22px icon circle as the other card actions: the ring arrow
 * (`again`) says "do this card again", and `title`/`aria-label` carry the whole
 * sentence, so the row keeps one visual rhythm. Only the row that renders
 * exactly one `guide-card` block gets it (`anchor.block !== ''`): a card with
 * only 答疑/习题/插图 content has no guide block for the Host to replace, and a
 * row that merges several guide cards has no single block to name. The bridge
 * marks the pressed button busy, keeps its icon, and changes its
 * title/aria-label to 「重载中…」 until the pane re-reads the page; the CSS turns
 * the icon while busy (stopped under prefers-reduced-motion). The button
 * carries the card address, never a block id.
 * @param {{ address: string }} anchor - the callout's validated facts.
 * @returns {string} the button HTML.
 */
function reloadCardButton(anchor) {
  const title = '重载这张卡（只重生成这一卡的导读内容，不重跑整节）'
  return `<button type="button" class="pdfdesk-act pdfdesk-act-reload"`
    + ` data-pdfdesk-action="reload-card" data-pdfdesk-address="${escapeAttr(anchor.address)}"`
    + ` title="${escapeAttr(title)}" aria-label="${escapeAttr(title)}">`
    + `${actIconHtml('again')}</button>`
}

/**
 * The two action buttons one 条目 (its skeleton row) carries.
 *
 * Only the element that owns the `addr-…` id gets them: that element is the
 * skeleton row of the entry, and repeating the pair on a second callout of the
 * same entry would draw two identical rows. Both buttons repeat the address by
 * design — the fixed bridge reads it from the button, not from the card.
 * @param {{ style: { slug: string } }} callout - the callout meta.
 * @param {{ address: string, anchorId: boolean, skeleton?: boolean }} anchor - the card's anchor attributes.
 * @returns {string} the button row HTML, or '' when the entry gets none.
 */
function noteActionButton(callout, anchor, env) {
  // A linked exercise card is a jump card for the product (or its own problem).
  // It keeps only the explicit 跳转原文 footer action; no entry pair/reload.
  if (callout.style.slug === 'exercise' && anchor.link !== '') return ''
  // A 待写 skeleton row is not an entry yet: the two actions would start a round
  // about text nobody has written, so they stay off until the section is written.
  if (anchor.anchorId !== true || anchor.skeleton === true || !ACT_CALLOUT_SLUGS.has(callout.style.slug)) return ''
  const extra = env !== null && env !== undefined && env.pdfdesk !== null && env.pdfdesk !== undefined
    && Array.isArray(env.pdfdesk.entryActions)
    ? env.pdfdesk.entryActions
    : []
  // A definition has no proof to walk through by example. It still keeps
  // 检验理解; only the 按例子的证明 button is absent.
  const entryActions = callout.style.slug === 'definition'
    ? ENTRY_ACTIONS.filter(act => act.action !== BRIDGE_ACTION_WALK)
    : ENTRY_ACTIONS
  const buttons = [...entryActions, ...extra].map(act => actButtonHtml(act, anchor.address, ''))
  // Only a row built from exactly one guide card can be reloaded in place: its
  // block id is the one the Host keeps while swapping the content, and a row
  // without one (only 答疑/习题/插图, or several guide cards merged) has no
  // guide content the reload could target.
  if (anchor.block !== '') buttons.push(reloadCardButton(anchor))
  return `<span class="pdfdesk-act-group">${buttons.join('')}</span>`
}

/**
 * The 隐藏/恢复 control of one note block (N2b).
 *
 * It sits at the same top-right corner as an entry's actions and is the same
 * circle as the 拆解 row, because it acts on the block whose title it shares
 * that corner with. Its icon is the closed or the open eye; `title` and
 * `aria-label` carry the sentence. The block id is repeated on the button —
 * that is where the bridge reads it — so the message names exactly one block,
 * and a hidden block's control restores it instead of hiding it again.
 * @param {{ block: string, hidden: boolean, address: string, skeleton?: boolean }} anchor - the callout's validated facts.
 * @returns {string} the button HTML, or '' for a callout that renders no block.
 */
function noteBlockButton(anchor) {
  if (anchor.skeleton === true || anchor.block === '') return ''
  const restore = anchor.hidden === true
  const action = restore ? BRIDGE_ACTION_RESTORE_BLOCK : BRIDGE_ACTION_HIDE_BLOCK
  const title = restore ? '恢复这一块' : '隐藏这一块'
  return `<button type="button" class="pdfdesk-act pdfdesk-act-block"`
    + ` data-pdfdesk-action="${action}" data-pdfdesk-address="${escapeAttr(anchor.address)}"`
    + ` data-pdfdesk-block="${escapeAttr(anchor.block)}"`
    + ` title="${escapeAttr(title)}" aria-label="${escapeAttr(title)}">`
    + `${actIconHtml(restore ? 'show' : 'hide')}</button>`
}

/**
 * The 在插图面板中打开 control of one figure callout (2026-12-15).
 *
 * A companion illustration's figure card is one whole-card control: the callout
 * itself carries the action and the illustration id (see
 * {@link figureCardAttributes}), and this button repeats both in the title row so
 * the card can also be opened from the keyboard — it is a native `<button>`, so
 * Tab reaches it and Enter/Space activates it. It is the same 22px circle as
 * every other card action and wears the picture icon, with the whole sentence in
 * title/aria-label. Its block's 隐藏/恢复 control shares the one action group
 * (see {@link renderBlockquoteOpen}), so the existing
 * `:has(> .pdfdesk-act-group)` title reserve (60px for two circles) applies.
 *
 * Only a callout of the `figure` style with a validated id gets the button: a
 * `figure` field on any other callout is ignored, and a page without the bridge
 * draws none.
 * @param {{ style: { slug: string } }} callout - the callout meta.
 * @param {{ address: string, figure: string }} anchor - the callout's validated facts.
 * @returns {string} the button HTML, or '' for every other card.
 */
function figureOpenButton(callout, anchor) {
  if (callout.style.slug !== 'figure' || anchor.figure === '') return ''
  const title = '在插图面板中打开'
  return `<button type="button" class="pdfdesk-act pdfdesk-act-figure"`
    + ` data-pdfdesk-action="${BRIDGE_ACTION_OPEN_FIGURE}" data-pdfdesk-address="${escapeAttr(anchor.address)}"`
    + ` data-pdfdesk-figure="${escapeAttr(anchor.figure)}"`
    + ` title="${title}" aria-label="${title}">${actIconHtml('figure')}</button>`
}

/**
 * The whole-run 隐藏/恢复 control of one example group's first card (2026-12-14, 片 I).
 *
 * Consecutive examples are drawn as one card, so the run has one control that
 * prunes every 条目 it holds in a single notebook write instead of one press per
 * block. It sits in the first card's title row, names that card's address (the
 * page's anchor stays the first example's) and carries the whole list in
 * `data-pdfdesk-blocks`; the fixed bridge forwards the list as one message field.
 * It is drawn only on the run's first card, only on a page that ships the bridge,
 * and only when the run names at least one block — a group with nothing to prune
 * would be a dead control.
 *
 * 2026-12-14 (片 II) moved this control off a folded run: the title row's own
 * 全部收起 / 全部展开 pill took its seat, because pruning a run the reader had just
 * folded away hid the very rows the fold was about. The eye still serves the
 * runs this page cannot fold — see {@link exampleGroupToggle}.
 * @param {{ address: string, exampleGroup: { blocks: string[], hidden: boolean, label: string, key: string } | null, exampleGroupPos: string }} anchor - the callout's validated facts.
 * @returns {string} the button HTML, or '' for every other card.
 */
function exampleGroupButton(anchor) {
  if (anchor.exampleGroup === null || anchor.exampleGroupPos !== 'first') return ''
  const group = anchor.exampleGroup
  if (group.blocks.length === 0) return ''
  const restore = group.hidden === true
  const action = restore ? BRIDGE_ACTION_RESTORE_EXAMPLE_GROUP : BRIDGE_ACTION_HIDE_EXAMPLE_GROUP
  const title = restore ? '全部恢复' : '全部隐藏'
  return `<button type="button" class="pdfdesk-act"`
    + ` data-pdfdesk-action="${action}" data-pdfdesk-address="${escapeAttr(anchor.address)}"`
    + ` data-pdfdesk-blocks="${escapeAttr(group.blocks.join(','))}"`
    + ` title="${escapeAttr(title)}" aria-label="${escapeAttr(title)}">`
    + `${actIconHtml(restore ? 'show' : 'hide')}</button>`
}

/**
 * The caption of one example run (2026-12-14, 片 II; moved under the title by
 * T-103).
 *
 * Consecutive examples are one bigger card, and the caption says which examples
 * it holds and how much paper they came from — 「例 1–3 · 第 1–2 页」 is the
 * projection's label. It is printed on the run's **first** card only: a run of
 * one would repeat the title's own number, so it draws no caption at all.
 *
 * The caption is a sibling before the card's `<summary>`, which is exactly why
 * Chromium shows it under the title (a `<details>` renders its summary first);
 * T-103 keeps it there on purpose — it is a quiet line under the title row, not
 * a second header. It is therefore part of the fold's body and is hidden while
 * the run is shut; the 全部展开 pill is what stays on screen.
 * @param {{ exampleGroup: { blocks: string[], hidden: boolean, label: string, key: string } | null, exampleGroupPos: string }} anchor - the callout's validated facts.
 * @returns {string} the caption HTML, or '' for every other card.
 */
function exampleGroupLabel(anchor) {
  const group = anchor.exampleGroup
  if (group === null || group.key === '' || group.label === '') return ''
  if (anchor.exampleGroupPos !== 'first') return ''
  return '<div class="pdfdesk-co-grouphead">'
    + `<span class="pdfdesk-co-grouphead-label">${escapeHtml(group.label)}</span></div>`
}

/**
 * The one 全部收起 / 全部展开 control of an example run (2026-12-14, 片 II;
 * moved into the title row by T-103).
 *
 * Consecutive examples are one bigger card, and its first (or only) card's title
 * row carries this pill: pressing it opens or closes every card of the run in
 * place, so a folded card still shows its title and the run still shows its
 * way back. That is the difference from the run's old eye, which removed the
 * cards from the page.
 *
 * The pill is drawn only on a page that ships the bridge (it is a page action),
 * and only when the projection named both a label and the run's key: without
 * them the run keeps the old markup exactly. Its sentence is the state it will
 * leave the run in on the next press — 全部展开 while the cards render folded,
 * 全部收起 while they render open. It lives inside `<summary>`, so the bridge's
 * click handler must (and does) stop the press from toggling the card's fold.
 * @param {{ exampleGroup: { blocks: string[], hidden: boolean, label: string, key: string } | null, exampleGroupPos: string }} anchor - the callout's validated facts.
 * @param {boolean} folded - whether this card renders collapsed (the run does).
 * @returns {string} the pill HTML, or '' for every other card.
 */
function exampleGroupToggle(anchor, folded) {
  const group = anchor.exampleGroup
  if (group === null || group.key === '' || group.label === '') return ''
  if (anchor.exampleGroupPos !== 'first' && anchor.exampleGroupPos !== 'only') return ''
  const text = folded ? '全部展开' : '全部收起'
  return `<button type="button" class="pdfdesk-act pdfdesk-example-group-toggle"`
    + ` data-pdfdesk-action="${BRIDGE_ACTION_TOGGLE_EXAMPLE_GROUP}"`
    + ` data-pdfdesk-run="${escapeAttr(group.key)}"`
    + ` title="${escapeAttr(text)}" aria-label="${escapeAttr(text)}">${escapeHtml(text)}</button>`
}

/**
 * The 重新生成 control of one generated answer block (2026-12-14).
 *
 * A 按例子的证明 or a 检验理解 is produced by the same two page actions that fill
 * it, so asking again is one more round on the very same block: the button
 * repeats the action as `answer-again`, plus the block id the bridge sends back,
 * so the regenerated body replaces this block instead of appending a second
 * one. It is the same circle every other card action is; only its icon (a ring
 * arrow) and its sentence are its own.
 * @param {{ address: string, block: string, answer: '' | 'walk' | 'check' }} anchor - the callout's validated facts.
 * @returns {string} the button HTML, or '' for a callout that is not an answer block.
 */
function answerAgainButton(anchor) {
  if (anchor.answer === '' || anchor.block === '') return ''
  return `<button type="button" class="pdfdesk-act"`
    + ` data-pdfdesk-action="answer-again" data-pdfdesk-address="${escapeAttr(anchor.address)}"`
    + ` data-pdfdesk-answer="${anchor.answer}" data-pdfdesk-block="${escapeAttr(anchor.block)}"`
    + ` title="重新生成" aria-label="重新生成">${actIconHtml('again')}</button>`
}

/**
 * The link attributes of one exercise card the notebook linked (N2b): the whole
 * card becomes the control that opens that product.
 *
 * The action lives on the card element, not on a button, so the reader can click
 * the card anywhere; the card is its own `.pdfdesk-co`, which is the container
 * the bridge reads the text from. `data-pdfdesk-link` is the artifact stem and
 * the bridge validates it again before sending it.
 * @param {{ link: string, skeleton?: boolean }} anchor - the callout's validated facts.
 * @returns {string} the attribute HTML, or '' for a card without a link.
 */
function linkCardAttributes(anchor) {
  if (anchor.skeleton === true || anchor.link === '') return ''
  return ` data-pdfdesk-action="${BRIDGE_ACTION_OPEN_EXERCISE}" data-pdfdesk-link="${escapeAttr(anchor.link)}"`
}

/**
 * The whole-card open attributes of one figure callout (2026-12-15).
 *
 * A companion illustration's figure card is clickable anywhere: the callout
 * element itself carries the extension action and the illustration id, which is
 * the same contract the title-row open button repeats. The bridge reads the
 * id from the clicked control or this ancestor, validates it again and posts
 * `{ type: 'pdfdesk:act', action: 'ext-math-figure-open', address, text,
 * figure }`. A non-figure callout — or a figure callout whose id the projection
 * did not name — gets no attribute, so its markup stays exactly as it was.
 * @param {{ style: { slug: string } }} callout - the callout meta.
 * @param {{ figure: string }} anchor - the callout's validated facts.
 * @returns {string} the attribute HTML, or '' for every other card.
 */
function figureCardAttributes(callout, anchor) {
  if (callout.style.slug !== 'figure' || anchor.figure === '') return ''
  return ` data-pdfdesk-action="${BRIDGE_ACTION_OPEN_FIGURE}" data-pdfdesk-figure="${escapeAttr(anchor.figure)}"`
}

/**
 * The quiz attributes of one 检验理解 card (2026-12-14, slice E).
 *
 * The card is the container `QUIZ_SCRIPT` looks up: the block id names the block
 * a submission belongs to, and — once the reader has submitted — the answers
 * themselves plus the submitted flag are what the page uses to put the quiz back
 * the way it was left. A card with no block, or with no saved quiz, gets no
 * attribute at all, so every other callout keeps its exact old markup.
 * @param {{ block: string, quiz: { answers: number[], submitted: boolean } | null }} anchor - the callout's validated facts.
 * @returns {string} the attribute HTML, or '' for a card that renders no saved quiz.
 */
function quizBlockAttributes(anchor) {
  if (anchor.quiz === null || anchor.block === '') return ''
  const head = ` data-pdfdesk-quiz-block="${escapeAttr(anchor.block)}"`
  if (anchor.quiz.submitted !== true) return head
  const answers = anchor.quiz.answers.join(',')
  return `${head} data-pdfdesk-quiz-answers="${escapeAttr(answers)}" data-pdfdesk-quiz-submitted="1"`
}

/** The card's own label, the text the exercise circle names when its descriptor carries no title. */
const EXERCISE_SOLVE_TEXT = '习题'

/**
 * The 生成解答 circle of one exercise group row (2026-12-14).
 *
 * A 习题 callout is a group row whether the notebook linked it, whether it is
 * still 待写, or whether it has no product at all: the circle is the way into a
 * chat round that writes that group's answers, and it has to be there before the
 * page exists — the Host builds the page's skeleton on that press (`ensure`).
 * Once an exercise HTML exists the card already carries `link` and opens the
 * product (or its own problem), so the 生成解答 circle is dropped: 2026-12-17
 * confirmed only that button is removed from exercise cards; every other entry
 * action is unchanged. A 待写 row of another type (定理/定义) still gets no
 * circle.
 *
 * The press names the card by its address (the card's own action is
 * `open-exercise`, but the bridge reads the nearest action element, and the
 * circle is that element) and carries the row's own label — 「习题一」 … — as its
 * text. 2026-12-14: it also carries the run's exercise addresses, so the chat
 * round asks for that section's problems only; before this the request said
 * 「本章习题」 and the model wrote the whole chapter under one 习题 number.
 *
 * 2026-12-14: the same button, re-aimed. Its action is `exercise-solve` (the
 * client sends the group, gets the Host's page and posts the model's answers
 * back) and it wears the spark a 生成本节 heading does, because both presses ask
 * the model to write; the old `exercise-ask` is no longer output here.
 * @param {{ style: { slug: string } }} callout - the callout meta.
 * @param {{ address: string, exercises?: string, label?: string }} anchor - the callout's validated facts.
 * @returns {string} the button HTML, or '' for a callout that is not an exercise group row.
 */
function exerciseSolveButton(callout, anchor) {
  if (callout.style.slug !== 'exercise' || anchor.address === '' || anchor.link !== '') return ''
  const text = typeof anchor.label === 'string' && anchor.label !== '' ? anchor.label : EXERCISE_SOLVE_TEXT
  const exercises = typeof anchor.exercises === 'string' ? anchor.exercises : ''
  const scope = exercises === '' || !EXERCISE_LIST.test(exercises)
    ? ''
    : ` data-pdfdesk-exercises="${escapeAttr(exercises)}"`
  return `<button type="button" class="pdfdesk-act"`
    + ` data-pdfdesk-action="${BRIDGE_ACTION_SOLVE_EXERCISE}" data-pdfdesk-address="${escapeAttr(anchor.address)}"`
    + ` data-pdfdesk-text="${escapeAttr(text)}"`
    + scope
    + ` title="生成解答" aria-label="生成解答">${actIconHtml('spark')}</button>`
}

/**
 * The one 生成本节 button a section heading carries (2026-12-13).
 *
 * The button is the note page's per-section entry into the generation task: the
 * fixed bridge answers its `generate-section` action, and the address names the
 * source section (`s-4.1`) the task should write. `data-pdfdesk-text` repeats
 * the section label because the click sits on the heading, outside any
 * `.pdfdesk-co` whose text the bridge would otherwise send.
 * @param {{ address: string, label: string }} section - a validated section entry.
 * @returns {string} the button HTML.
 */
function sectionActionButton(section) {
  return `<button type="button" class="pdfdesk-sec-act"`
    + ` data-pdfdesk-action="generate-section" data-pdfdesk-address="${escapeAttr(section.address)}"`
    + ` data-pdfdesk-text="${escapeAttr(section.label)}"`
    + ` title="发现并填充本节卡片" aria-label="发现并填充本节卡片">${actIconHtml('spark')}</button>`
}

/**
 * Put each section's 生成本节 button at the right end of its heading line.
 *
 * Only the complete document gets these buttons: a fragment is injected into a
 * pane that may have no bridge, so it must stay exactly the body it renders.
 * The heading is matched by its final id — the same slug the projection handed
 * the caller — and an anchor the page did not render, a non-P4 address or an
 * empty label is skipped one at a time, never an error: a stale projection can
 * only leave a section without its button.
 * @param {string} body - the rendered body (TOC and content).
 * @param {unknown} actions - the caller's `sectionActions` list.
 * @returns {string} the body with the buttons inserted.
 */
function injectSectionActions(body, actions) {
  if (!Array.isArray(actions) || actions.length === 0) return body
  let html = body
  const seen = new Set()
  for (const item of actions) {
    if (item === null || typeof item !== 'object') continue
    const anchor = typeof item.anchor === 'string' ? item.anchor : ''
    const address = typeof item.address === 'string' ? item.address : ''
    const label = typeof item.label === 'string' ? item.label.replace(/\s*\r?\n\s*/gu, ' ') : ''
    if (anchor === '' || label === '' || !isNoteAddress(address)) continue
    if (seen.has(anchor)) continue
    const open = `<h2 id="${escapeAttr(anchor)}">`
    const start = html.indexOf(open)
    if (start < 0) continue
    const close = html.indexOf('</h2>', start)
    if (close < 0) continue
    seen.add(anchor)
    html = `${html.slice(0, close)}${sectionActionButton({ address, label })}${html.slice(close)}`
  }
  return html
}

/**
 * The one page-level action a page with no address space can offer.
 *
 * 2026-12-13: a note page for a chapter whose OCR is not usable has no headings,
 * no cards and therefore no 「生成本节」 button — yet re-recognising the pages
 * the earlier run truncated is exactly the way out. The button names the action
 * (`re-ocr`), the pages it is about and the label the reader sees; the fixed
 * bridge carries the page list in the message, so the pane can spend money on
 * precisely those pages. Nothing is guessed: a malformed action name, an empty
 * label or a page list outside `1,2,3` style is dropped, and a page without the
 * bridge never gets a button (a dead control is worse than none). `busy: true`
 * renders the press already spent (disabled + the bridge's own busy attributes):
 * the Host sets it while this chapter's OCR job runs, so a page rebuilt after a
 * tab switch does not offer a press that would only join the job in flight.
 *
 * 2026-12-15: the descriptor can also be an array. A blocked note page then
 * shows both ways out on one row: re-recognise the flagged pages, or let the
 * reader explicitly allow the current OCR (「仍然用当前 OCR 生成笔记」). Each
 * entry is validated exactly like a single one; an array with no valid entry
 * renders nothing.
 * @param {{ action?: string, label?: string, pages?: number[], busy?: boolean } | Array<{ action?: string, label?: string, pages?: number[], busy?: boolean }> | null | undefined} action - the caller's descriptor or descriptors.
 * @returns {string} the button block, or ''.
 */
function pageActionHtml(action) {
  const entries = Array.isArray(action) ? action : [action]
  const buttons = []
  for (const entry of entries) {
    if (entry === null || entry === undefined || typeof entry !== 'object') continue
    const name = typeof entry.action === 'string' ? entry.action.trim() : ''
    const label = typeof entry.label === 'string' ? entry.label.replace(/\s*\r?\n\s*/gu, ' ').trim() : ''
    const pages = Array.isArray(entry.pages) ? entry.pages : []
    const busy = entry.busy === true
    const list = [...new Set(pages
      .map(page => Number(page))
      .filter(page => Number.isInteger(page) && page > 0))].sort((left, right) => left - right).join(',')
    // `allow-ocr` is about the whole chapter, not a page list: it is the one
    // page action that carries neither an address nor pages (the bridge and
    // the pane's act gate know the same exemption).
    const pageFree = name === 'allow-ocr'
    if (!/^[a-z][a-z0-9-]{0,63}$/u.test(name) || label === '' || (!pageFree && !PAGE_LIST.test(list))) continue
    buttons.push(`<button type="button" class="pdfdesk-page-act-btn" data-pdfdesk-action="${escapeAttr(name)}"`
      + ` data-pdfdesk-pages="${escapeAttr(list)}" data-pdfdesk-text="${escapeAttr(label)}"`
      + (busy ? ' disabled data-pdfdesk-busy="true" aria-busy="true"' : '') + '>'
      + `${escapeHtml(label)}</button>`)
  }
  if (buttons.length === 0) return ''
  return `<div class="pdfdesk-page-act">${buttons.join('')}</div>`
}

/**
 * Render chapter/page-level actions registered by an optional companion bundle.
 *
 * The buttons use the same `data-pdfdesk-action` bridge contract as the note's
 * own actions; the companion owns what each `ext-` id means. Only the bridge's
 * complete document may show them, never a print page or a bare fragment.
 * @param {unknown} actions - registered `{ action, label, title? }` descriptors.
 * @returns {string} the button bar, or '' when no complete descriptor exists.
 */
function extensionPageActionsHtml(actions) {
  const buttons = []
  for (const entry of Array.isArray(actions) ? actions : []) {
    if (entry === null || typeof entry !== 'object') continue
    const action = typeof entry.action === 'string' ? entry.action.trim() : ''
    const label = typeof entry.label === 'string' ? entry.label.replace(/\s+/gu, ' ').trim().slice(0, 80) : ''
    if (!/^ext-[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(action) || label === '') continue
    const title = typeof entry.title === 'string' && entry.title.trim() !== '' ? entry.title.trim().slice(0, 80) : label
    buttons.push(`<button type="button" class="pdfdesk-ext-btn" data-pdfdesk-action="${escapeAttr(action)}"`
      + ` data-pdfdesk-text="${escapeAttr(label)}" title="${escapeAttr(title)}">${escapeHtml(label)}</button>`)
  }
  return buttons.length === 0 ? '' : `<div class="pdfdesk-ext-bar">${buttons.join('')}</div>`
}

/**
 * Whether one box renders as a fold on this page.
 *
 * Only the HTML product page folds: it is the one page that ships `actions`,
 * while the print page has no script, no button and must keep the plain `<div>`
 * bytes it had. Only the 题干 (`stmt`) and the 证明 (`proof`, from `::: prf`)
 * fold; a step proof already sits inside the break-down's own 证明 fold (whose
 * summary hides the box label), so folding it again would hide the proof.
 * @param {object} token - the box open token.
 * @param {object} env - render environment.
 * @returns {boolean} true when this box renders as a `<details>` fold.
 */
function boxFolds(token, env) {
  if (env?.pdfdesk?.actions !== true) return false
  if (token?.meta?.scaffoldProof === true) return false
  const slug = token?.meta?.box?.slug
  return slug === 'stmt' || slug === 'proof'
}

/**
 * Open one `::: ` box.
 *
 * A top-level `stmt` box that {@link assignBoxAddresses} gave the address of
 * its exercise section renders the action button right after the label; every
 * other box, and every box on a page without addresses (the print page), stays
 * exactly as it was. A `stmt` box whose body opened with a rating also carries
 * the difficulty badge as the label row's last item — the stars are content and
 * render even where no button does.
 *
 * On the HTML product page the 题干 and the 证明 are `<details>` folds: the label
 * row is the `<summary>`, the 题干 starts open and the 证明 folded. The action
 * buttons stay outside the `<summary>` (a press must not toggle the fold) and
 * the body keeps its `.pdfdesk-box-body` wrapper.
 * @param {object[]} tokens - token list.
 * @param {number} index - open token index.
 * @param {object} options - markdown-it options.
 * @param {object} env - render environment.
 * @returns {string} HTML.
 */
function renderBoxOpen(tokens, index, options, env) {
  const token = tokens[index]
  const box = token.meta?.box
  if (box === undefined) return ''
  const address = typeof token.meta?.address === 'string' ? token.meta.address : ''
  const stars = typeof token.meta?.stars === 'string' ? token.meta.stars : ''
  const stem = typeof env?.pdfdesk?.pageStem === 'string' ? env.pdfdesk.pageStem : ''
  const button = box.slug === 'stmt' && address !== '' ? boxActionButton(address, stem) : ''
  const label = `${escapeHtml(box.label)}${stars === '' ? '' : boxStarsBadge(stars)}`
  if (boxFolds(token, env)) {
    return `<details class="pdfdesk-box pdfdesk-box-${escapeAttr(box.slug)} pdfdesk-box-fold"${box.slug === 'stmt' ? ' open' : ''}>`
      + `<summary class="pdfdesk-box-label">${label}</summary>`
      + button
      + '<div class="pdfdesk-box-body">\n'
  }
  return `<div class="pdfdesk-box pdfdesk-box-${escapeAttr(box.slug)}">`
    + `<span class="pdfdesk-box-label">${label}</span>`
    + button
    + '<div class="pdfdesk-box-body">\n'
}

/**
 * Give each top-level `stmt` box the address of the exercise section it sits in.
 *
 * An exercise product opens one `## <number> <title>` section per exercise and
 * the sidecar address (`headingAnchors`) belongs to that heading, so a
 * `::: stmt` under it is that exercise's question. The address is copied onto
 * the box for the renderer — a box has no address of its own. Only a top-level
 * box qualifies: a nested box would otherwise repeat the same button with a
 * shorter text. A section the sidecar did not name (missing or stale sidecar, a
 * later unaddressed `##`) leaves its boxes plain, and the caller that does not
 * ask for actions (the print page) assigns nothing at all.
 * @param {object[]} tokens - parsed token list.
 * @param {Map<object, string>} headingAnchors - heading open token → address.
 * @param {boolean} actions - whether this page ships the bridge and its buttons.
 * @returns {void}
 */
function assignBoxAddresses(tokens, headingAnchors, actions) {
  if (actions !== true) return
  if (!(headingAnchors instanceof Map) || headingAnchors.size === 0) return
  let section = ''
  for (const token of tokens) {
    if (token.type === 'heading_open') {
      const level = Number.parseInt(String(token.tag).slice(1), 10) || 1
      // A `##` (or `#`) starts the next section; a `###` inside an addressed
      // exercise is still the same exercise, so it keeps the inherited address.
      if (level <= 2) section = headingAnchors.get(token) ?? ''
      continue
    }
    if (token.type !== 'pdfdesk_box_open' || token.level !== 0) continue
    if (section === '' || token.meta?.box?.slug !== 'stmt') continue
    token.meta = { ...token.meta, address: section }
  }
}

/**
 * Close one `::: ` box, matching what `renderBoxOpen` opened: a fold closes with
 * `</details>` instead of the inner `</div>`.
 * @param {object[]} tokens - token list.
 * @param {number} index - close token index.
 * @param {object} options - markdown-it options.
 * @param {object} env - render environment.
 * @returns {string} HTML.
 */
function renderBoxClose(tokens, index, options, env) {
  if (boxFolds(tokens[index]?.meta?.boxOpen, env)) return '</div>\n</details>\n'
  return '</div>\n</div>\n'
}

/**
 * Register the `::: ` fence rule and its renderers.
 * @param {object} md - markdown-it instance.
 * @returns {void}
 */
function installBoxes(md) {
  md.block.ruler.before('fence', 'pdfdesk_box', boxRule, {
    alt: ['paragraph', 'reference', 'blockquote', 'list'],
  })
  md.core.ruler.push('pdfdesk_boxes', boxCoreRule)
  md.renderer.rules.pdfdesk_box_open = renderBoxOpen
  md.renderer.rules.pdfdesk_box_close = renderBoxClose
}

/* ------------------------------------------------------------------------- *
 * Exercise lead words
 * ------------------------------------------------------------------------- */

/**
 * The bold lead words real exercise handouts start a paragraph with, mapped to
 * the shape they open. A trailing `.`/`．`/`:`/`：` is punctuation, not part of
 * the word. The notes' callouts (`> [!…]`) are a different contract and stay
 * in the callout rules above.
 */
const EXERCISE_LEADS = new Map([
  ['题', 'stem'], ['题目', 'stem'], ['题位', 'stem'],
  ['解', 'sol'], ['答', 'sol'], ['答案', 'sol'], ['分析', 'sol'],
  ['证明', 'sol'], ['提示', 'sol'], ['讨论', 'sol'],
])

/**
 * Normalise a bold lead word: drop trailing punctuation and surrounding space.
 * @param {string} text - text of the strong run.
 * @returns {string} the bare lead word.
 */
function exerciseLead(text) {
  return String(text).replace(/[.．:：]+$/u, '').trim()
}

/**
 * Find a paragraph that opens with a bold run and split it into title + body.
 * markdown-it keeps inline children flat (`strong_open` … `strong_close`), so
 * the run is the first non-empty child followed by its closing token.
 * @param {object[]} children - inline children.
 * @returns {{ titleChildren: object[], bodyChildren: object[] } | null} the split, or null when the paragraph does not start with a bold run.
 */
function splitLeadingStrong(children) {
  let start = 0
  while (start < children.length && children[start].type === 'text' && String(children[start].content ?? '').trim() === '') start += 1
  if (children[start]?.type !== 'strong_open') return null
  let close = start + 1
  while (close < children.length && children[close].type !== 'strong_close') close += 1
  if (close >= children.length) return null
  return { titleChildren: children.slice(start + 1, close), bodyChildren: children.slice(close + 1) }
}

/**
 * Drop the whitespace-only edges the inline parser leaves around a split run.
 * @param {object[]} children - inline children after the lead word.
 * @returns {object[]} the same array with clean edges.
 */
function trimBodyEdges(children) {
  const blank = token => token !== undefined && token.type === 'text' && String(token.content ?? '').trim() === ''
  while (blank(children[0])) children.shift()
  while (blank(children[children.length - 1])) children.pop()
  if (children[0]?.type === 'text') children[0].content = String(children[0].content ?? '').replace(/^\s+/u, '')
  const last = children[children.length - 1]
  if (last?.type === 'text') last.content = String(last.content ?? '').replace(/\s+$/u, '')
  return children
}

/**
 * Mark paragraphs that start with a bold exercise lead word.
 *
 * Real handouts do not use `> [!…]` callouts (those are the notes' cards): the
 * problem and its solution are ordinary paragraphs that begin with `**题.**` /
 * `**解.**` / `**证明**`. A stem keeps its whole paragraph, bold word included,
 * so the problem reads exactly as written. A solution whose paragraph carries
 * no text after the lead word (`**证明**` alone) folds the blocks that follow
 * it until the next section boundary — a heading, another lead paragraph, a
 * horizontal rule or the end of the containing block is never swallowed. A
 * solution with text in the same paragraph keeps its single-paragraph fold.
 * Headings (and the numbers they already carry) are never touched or
 * renumbered.
 * @param {object} state - markdown-it core state.
 * @returns {void}
 */
function exerciseCoreRule(state) {
  // A legacy exercise page that split its answer into the 解答 panel already
  // owns the frame: its own `**分析**` / `**解**` / `**答**` sub-labels must stay
  // ordinary bold paragraphs there, not become nested folds.
  if (state.env?.pdfdesk?.exerciseLeads === false) return
  const tokens = state.tokens
  /** @type {Map<number, object>} bare solution paragraphs that may fold blocks. */
  const blockLeads = new Map()
  for (let index = 0; index + 2 < tokens.length; index += 1) {
    if (tokens[index].type !== 'paragraph_open') continue
    const inline = tokens[index + 1]
    if (inline.type !== 'inline' || tokens[index + 2].type !== 'paragraph_close') continue
    const split = splitLeadingStrong(inline.children ?? [])
    if (split === null) continue
    const role = EXERCISE_LEADS.get(exerciseLead(inlineText(split.titleChildren)))
    if (role === undefined) continue
    const exercise = { role, titleChildren: split.titleChildren }
    if (role === 'stem') {
      tokens[index].meta = { ...(tokens[index].meta ?? {}), exercise }
      tokens[index + 2].meta = { ...(tokens[index + 2].meta ?? {}), exercise }
      continue
    }
    const body = trimBodyEdges(split.bodyChildren)
    if (body.length > 0) {
      inline.children = body
      tokens[index].meta = { ...(tokens[index].meta ?? {}), exercise }
      tokens[index + 2].meta = { ...(tokens[index + 2].meta ?? {}), exercise }
      continue
    }
    // A bare lead word: the paragraph itself has nothing to fold, so the
    // solution continues in the blocks after it.
    blockLeads.set(index, exercise)
  }
  if (blockLeads.size === 0) return

  const out = []
  let index = 0
  while (index < tokens.length) {
    const exercise = blockLeads.get(index)
    if (exercise === undefined) {
      out.push(tokens[index])
      index += 1
      continue
    }
    const end = findExerciseBlockEnd(tokens, index + 3)
    if (end <= index + 3) {
      // No body before the next boundary: keep the plain bold line instead of
      // an empty toggle that opens to nothing.
      out.push(tokens[index], tokens[index + 1], tokens[index + 2])
      index += 3
      continue
    }
    out.push(exerciseBlockToken('pdfdesk_ex_details_open', exercise))
    index += 3
    while (index < end) {
      out.push(tokens[index])
      index += 1
    }
    out.push(exerciseBlockToken('pdfdesk_ex_details_close'))
  }
  state.tokens = out
}

/**
 * Whether one token is a section boundary for a bare solution fold.
 * @param {object[]} tokens - token list.
 * @param {number} index - candidate token.
 * @returns {boolean} whether the fold must stop before it.
 */
function isExerciseBoundary(tokens, index) {
  const token = tokens[index]
  if (token.type === 'hr') return true
  if (token.type === 'heading_open' && /^h[1-4]$/u.test(token.tag)) return true
  if (token.type !== 'paragraph_open') return false
  const inline = tokens[index + 1]
  if (inline?.type !== 'inline' || tokens[index + 2]?.type !== 'paragraph_close') return false
  const split = splitLeadingStrong(inline.children ?? [])
  if (split === null) return false
  return EXERCISE_LEADS.has(exerciseLead(inlineText(split.titleChildren)))
}

/**
 * Index where a bare solution fold ends (exclusive): the next boundary, or the
 * close of the block that contains the lead paragraph.
 *
 * `depth` counts the still-open blocks in the fold; a closing token at depth 0
 * is the ancestor container closing (a list item, a blockquote), and the fold
 * must close before it so the HTML stays properly nested.
 * @param {object[]} tokens - token list.
 * @param {number} start - first token after the lead paragraph.
 * @returns {number} exclusive end index.
 */
function findExerciseBlockEnd(tokens, start) {
  let depth = 0
  for (let index = start; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.nesting === -1) {
      if (depth === 0) return index
      depth -= 1
      continue
    }
    if (depth === 0 && isExerciseBoundary(tokens, index)) return index
    if (token.nesting === 1) depth += 1
  }
  return tokens.length
}

/**
 * A synthetic token that renders the open/close of one block-level fold.
 * @param {string} type - `pdfdesk_ex_details_open` or `pdfdesk_ex_details_close`.
 * @param {object} [exercise] - exercise meta for the opener.
 * @returns {object} a markdown-it token-shaped object.
 */
function exerciseBlockToken(type, exercise) {
  const opening = type === 'pdfdesk_ex_details_open'
  return {
    type,
    tag: '',
    nesting: opening ? 1 : -1,
    level: 0,
    attrs: null,
    map: null,
    children: null,
    content: '',
    markup: '',
    info: '',
    block: true,
    hidden: false,
    meta: opening ? { exercise } : {},
  }
}


/**
 * Open an exercise paragraph: a problem card, or a `<details>` for a solution.
 * A paragraph without a lead word keeps markdown-it's own renderer.
 * @param {object[]} tokens - token list.
 * @param {number} index - open token index.
 * @param {object} options - markdown-it options.
 * @param {object} env - render environment.
 * @param {object} renderer - markdown-it renderer.
 * @returns {string} HTML.
 */
function renderExerciseOpen(tokens, index, options, env, renderer) {
  const exercise = tokens[index].meta?.exercise
  if (exercise === undefined) return renderer.renderToken(tokens, index, options)
  if (exercise.role === 'stem') return '<div class="pdfdesk-ex pdfdesk-ex--stem">\n<p>'
  const title = renderer.renderInline(exercise.titleChildren, options, env)
  return `<details class="pdfdesk-ex pdfdesk-ex--sol pdfdesk-co--details">\n`
    + `<summary class="pdfdesk-co-title pdfdesk-ex-title">${title}</summary>\n`
    + '<p class="pdfdesk-ex-body">'
}

/**
 * Close an exercise paragraph, matching what `renderExerciseOpen` opened.
 * @param {object[]} tokens - token list.
 * @param {number} index - close token index.
 * @param {object} options - markdown-it options.
 * @param {object} env - render environment.
 * @param {object} renderer - markdown-it renderer.
 * @returns {string} HTML.
 */
function renderExerciseClose(tokens, index, options, env, renderer) {
  const exercise = tokens[index].meta?.exercise
  if (exercise === undefined) return renderer.renderToken(tokens, index, options)
  if (exercise.role === 'stem') return '</p>\n</div>\n'
  return '</p>\n</details>\n'
}

/**
 * Open one block-level solution fold (a bare `**证明**` / `**解.**` paragraph).
 * @param {object[]} tokens - token list.
 * @param {number} index - open token index.
 * @param {object} options - markdown-it options.
 * @param {object} env - render environment.
 * @param {object} renderer - markdown-it renderer.
 * @returns {string} HTML.
 */
function renderExerciseBlockOpen(tokens, index, options, env, renderer) {
  const exercise = tokens[index].meta?.exercise
  if (exercise === undefined) return ''
  const title = renderer.renderInline(exercise.titleChildren, options, env)
  return `<details class="pdfdesk-ex pdfdesk-ex--sol pdfdesk-co--details">\n`
    + `<summary class="pdfdesk-co-title pdfdesk-ex-title">${title}</summary>\n`
}

/**
 * Close one block-level solution fold.
 * @returns {string} HTML.
 */
function renderExerciseBlockClose() {
  return '</details>\n'
}

/* ------------------------------------------------------------------------- *
 * Headings, TOC and self links
 * ------------------------------------------------------------------------- */

/**
 * The `##` heading lines of one source, in document order.
 *
 * This mirrors the writer's `headingIndex` rule (`article-tool.js`
 * `headingCountOf`): a line counts only when it starts with `##` plus
 * whitespace at column 0, outside a ``` / ~~~ fence. `###` therefore never
 * counts, and an indented or quoted heading is outside the sidecar's numbering.
 * The renderer must not invent a different rule, or an address would land on
 * the wrong section. Callout/table preparation may insert blank lines but
 * never adds or removes one of these lines.
 * @param {string} source - the Markdown that is parsed.
 * @returns {number[]} 0-based line indexes.
 */
function h2HeadingLines(source) {
  const lines = String(source).split('\n')
  const found = []
  let fence = ''
  for (let index = 0; index < lines.length; index += 1) {
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(lines[index])
    if (marker !== null) {
      if (fence === '') fence = marker[1][0]
      else if (marker[1][0] === fence) fence = ''
      continue
    }
    if (fence === '' && /^##\s/u.test(lines[index])) found.push(index)
  }
  return found
}

/**
 * Map an exercise sidecar's heading indexes onto the parsed `##` tokens.
 *
 * Only an entry whose `headingIndex` names a counted `##` line that the parser
 * really turned into an `<h2>` is kept; an out-of-range index, a duplicate
 * address, a bad address or a line the parser did not make a heading drops that
 * one entry. There is deliberately no whole-page guard (unlike note callouts):
 * one unknown exercise must not cost every other anchor on the page.
 * @param {string} source - the source handed to the parser.
 * @param {object[]} tokens - its token list.
 * @param {unknown} anchors - the `headingAnchors` option.
 * @returns {Map<object, string>} heading-open token → P4 address.
 */
function headingAnchorTargets(source, tokens, anchors) {
  const targets = new Map()
  if (!Array.isArray(anchors) || anchors.length === 0) return targets
  const lines = h2HeadingLines(source)
  if (lines.length === 0) return targets
  const headingAt = new Map()
  for (const token of tokens) {
    if (token.type !== 'heading_open' || token.tag !== 'h2') continue
    const line = Array.isArray(token.map) ? token.map[0] : undefined
    if (Number.isInteger(line)) headingAt.set(line, token)
  }
  const used = new Set()
  for (const entry of anchors) {
    if (entry === null || typeof entry !== 'object') continue
    const index = entry.headingIndex
    if (!Number.isInteger(index) || index < 0 || index >= lines.length) continue
    const token = headingAt.get(lines[index])
    if (token === undefined) continue
    const address = typeof entry.address === 'string' ? entry.address : ''
    if (!isNoteAddress(address) || used.has(address)) continue
    used.add(address)
    targets.set(token, address)
  }
  return targets
}

/* ------------------------------------------------------------------------- *
 * Exercise break-downs (S4)
 * ------------------------------------------------------------------------- */

/** Most steps one break-down region renders; matches the sidecar's own cap. */
const SCAFFOLD_STEPS_MAX = 6

/** Longest statement a 拆解 row's buttons copy for their act, in characters. */
const SCAFFOLD_ACT_TEXT_LIMIT = 4000

/**
 * The visible name of one 拆解 mode.
 * @param {string} mode - `same`, `steps` or `auto`.
 * @returns {string} 同逻辑 / 按逻辑 / 自动, or '' for an unknown mode.
 */
function scaffoldModeLabel(mode) {
  if (mode === 'same') return '同逻辑'
  if (mode === 'steps') return '按逻辑'
  if (mode === 'auto') return '自动'
  return ''
}

/**
 * The steps one `scaffolds` entry may render: 1–6 well-formed steps.
 *
 * The sidecar parser already normalises these; this is the renderer's own
 * guard, so a caller passing a hand-written list cannot make the page render a
 * step without a statement. A step past the sixth is dropped.
 * @param {unknown} steps - one entry's `steps`.
 * @returns {Array<{ title: string, statement: string, proof: string }>} the usable steps.
 */
function scaffoldStepsOf(steps) {
  if (!Array.isArray(steps)) return []
  const kept = []
  for (const entry of steps) {
    if (kept.length >= SCAFFOLD_STEPS_MAX) break
    if (entry === null || typeof entry !== 'object') continue
    const step = /** @type {{ title?: unknown, statement?: unknown, proof?: unknown }} */ (entry)
    const statement = typeof step.statement === 'string' ? step.statement.trim() : ''
    if (statement === '') continue
    kept.push({
      title: typeof step.title === 'string' ? step.title.trim() : '',
      statement,
      proof: typeof step.proof === 'string' ? step.proof.trim() : '',
    })
  }
  return kept
}

/**
 * Cut the statement one 拆解 row copies, by characters rather than UTF-16 units.
 * @param {string} text - the section's text.
 * @returns {string} the text, at most {@link SCAFFOLD_ACT_TEXT_LIMIT} characters.
 */
function scaffoldActText(text) {
  const trimmed = String(text).trim()
  if (trimmed === '') return ''
  const chars = Array.from(trimmed)
  return chars.length > SCAFFOLD_ACT_TEXT_LIMIT ? chars.slice(0, SCAFFOLD_ACT_TEXT_LIMIT).join('') : trimmed
}

/**
 * The text one `##` section's 拆解 row sends as its act.
 *
 * The row sits outside the statement box, so the bridge cannot read the text
 * from a container: the section's own `::: stmt` body is copied here exactly as
 * the author wrote it (math stays `$…$`, which is what the model reads best).
 * A section without that box falls back to its first paragraph; a section with
 * neither gets no row of buttons.
 * @param {string[]} lines - the prepared source lines.
 * @param {number} startLine - the heading's own line.
 * @param {number} endLine - the line the next `#`/`##` starts on, or the line count.
 * @returns {string} the statement, at most {@link SCAFFOLD_ACT_TEXT_LIMIT} characters.
 */
function sectionStatementOf(lines, startLine, endLine) {
  const from = startLine + 1
  if (from >= endLine) return ''
  for (let index = from; index < endLine; index += 1) {
    if (!/^ {0,3}:::[ \t]*stmt[ \t]*$/u.test(lines[index])) continue
    const body = []
    for (let cursor = index + 1; cursor < endLine; cursor += 1) {
      if (/^ {0,3}:::[ \t]*$/u.test(lines[cursor])) return scaffoldActText(body.join('\n'))
      body.push(lines[cursor])
    }
    return scaffoldActText(body.join('\n'))
  }
  const body = []
  for (let index = from; index < endLine; index += 1) {
    if (lines[index].trim().startsWith(':::')) break
    if (lines[index].trim() === '') {
      if (body.length > 0) break
      continue
    }
    body.push(lines[index])
  }
  return scaffoldActText(body.join('\n'))
}

/**
 * The line the next section starts on.
 * @param {string[]} lines - the prepared source lines.
 * @param {number} from - first candidate line.
 * @returns {number} the next `#`/`##` line, or the line count.
 */
function nextSectionLine(lines, from) {
  for (let index = from; index < lines.length; index += 1) {
    if (/^#{1,2}\s/u.test(lines[index])) return index
  }
  return lines.length
}

/**
 * One synthetic raw-HTML block token.
 *
 * The break-down's frames (the fold, the step wrappers, the folded proof) are
 * generated here and emitted verbatim, while the bodies between them are real
 * parsed tokens; a raw block token is how one token list can carry both.
 * @param {string} content - the HTML to emit.
 * @returns {object} a markdown-it token-shaped object.
 */
function htmlBlockToken(content) {
  return {
    type: 'html_block',
    tag: '',
    nesting: 0,
    level: 0,
    attrs: null,
    map: null,
    children: null,
    content,
    markup: '',
    info: '',
    block: true,
    hidden: false,
    meta: {},
  }
}

/**
 * Parse one break-down fragment and append its tokens.
 *
 * `state.pdfdesk` carries no address here: the fragment's `::: stmt` boxes are
 * sub-problems, not the section's own statement, so they must not carry the
 * section's action buttons. A callout inside a step is tagged so it can never
 * consume a projected note card's address either.
 * @param {object[]} tokens - destination list.
 * @param {string} markdown - the fragment source.
 * @param {object} md - markdown-it instance.
 * @param {object} env - render environment.
 * @param {boolean} [scaffoldProof] - true for the `::: prf` this region already
 *   wraps in its own `pdfdesk-scaffold-proof` fold.
 * @returns {void}
 */
function pushScaffoldFragment(tokens, markdown, md, env, scaffoldProof = false) {
  for (const token of md.parse(prepareDocumentSource(markdown), env)) {
    if (token.type === 'blockquote_open' && token.meta?.callout !== undefined) {
      token.meta = { ...token.meta, scaffold: true }
    }
    // The step proof is already inside the break-down's 证明 fold and its box
    // label is hidden there: a second fold whose summary is invisible would
    // hide the proof instead of opening it, so this one box stays a plain div.
    if (scaffoldProof && token.type === 'pdfdesk_box_open') {
      token.meta = { ...token.meta, scaffoldProof: true }
    }
    tokens.push(token)
  }
}

/**
 * The tokens one 拆解 region is spliced as.
 *
 * The frames are raw HTML (the one-line fold, the step and proof wrappers); the
 * step title and both bodies go through this same markdown-it instance, so
 * `$…$`, `**…**` and the `::: ` boxes are the one pipeline the document itself
 * uses. Nothing here is a heading, so the TOC and the section anchors are
 * untouched. The three buttons stay outside the `<summary>`: a button inside it
 * would toggle the fold as it was pressed.
 * @param {{ mode: string, steps: Array<{ title: string, statement: string, proof: string }> }} scaffold - the section's break-down.
 * @param {string} address - the section's P4 address, or '' when it has none.
 * @param {string} statement - the section's own text, for the buttons' act.
 * @param {object} md - markdown-it instance.
 * @param {object} env - render environment.
 * @returns {object[]} the tokens, in document order.
 */
function scaffoldRegionTokens(scaffold, address, statement, md, env) {
  const tokens = []
  const push = content => tokens.push(htmlBlockToken(content))
  const label = scaffoldModeLabel(scaffold.mode)
  push('<div class="pdfdesk-scaffold">\n<div class="pdfdesk-scaffold-head">\n'
    + `<details class="pdfdesk-scaffold-fold"><summary>拆法：${escapeHtml(label)} · ${scaffold.steps.length} 步</summary>\n`)
  for (const step of scaffold.steps) {
    push('<div class="pdfdesk-scaffold-step">\n')
    if (step.title !== '') {
      push(`<p class="pdfdesk-scaffold-title">${md.renderInline(normalizeMathDelimiters(step.title), env)}</p>\n`)
    }
    pushScaffoldFragment(tokens, `::: stmt\n${step.statement}\n:::\n`, md, env)
    if (step.proof !== '') {
      push('<details class="pdfdesk-scaffold-proof"><summary>证明</summary>\n')
      pushScaffoldFragment(tokens, `::: prf\n${step.proof}\n:::\n`, md, env, true)
      push('</details>\n')
    }
    push('</div>\n')
  }
  push('</details>\n')
  if (env.pdfdesk.actions === true && isNoteAddress(address)) {
    push(`${scaffoldActionButtons(address, env.pdfdesk.pageStem, statement, scaffold.mode)}\n`)
  }
  push('</div>\n</div>\n')
  return tokens
}

/**
 * Map the break-down sidecar's heading indexes onto the parsed `##` tokens.
 *
 * The same per-entry rules as {@link headingAnchorTargets}: an out-of-range
 * index, an unknown mode, an empty step list or a line the parser did not make
 * a top-level `<h2>` drops that one entry, never the whole page. The section's
 * address rides along from the heading-anchor map, so the buttons and the act
 * always name the section they sit under.
 * @param {string} source - the source handed to the parser.
 * @param {object[]} tokens - its token list.
 * @param {unknown} scaffolds - the `scaffolds` option.
 * @param {Map<object, string>} anchors - heading open token → P4 address.
 * Several entries may name the same heading when their modes differ (2026-12-14,
 * T-123): one section carries one break-down per mode, in the order the
 * sidecar lists them. A repeated mode for one heading is ignored here.
 * @returns {Map<object, Array<{ mode: string, steps: object[], address: string }>>} heading-open token → break-downs.
 */
function scaffoldTargets(source, tokens, scaffolds, anchors) {
  const targets = new Map()
  if (!Array.isArray(scaffolds) || scaffolds.length === 0) return targets
  const lines = h2HeadingLines(source)
  if (lines.length === 0) return targets
  const headingAt = new Map()
  for (const token of tokens) {
    if (token.type !== 'heading_open' || token.tag !== 'h2' || token.level !== 0) continue
    const line = Array.isArray(token.map) ? token.map[0] : undefined
    if (Number.isInteger(line)) headingAt.set(line, token)
  }
  for (const entry of scaffolds) {
    if (entry === null || typeof entry !== 'object') continue
    const record = /** @type {{ headingIndex?: unknown, mode?: unknown, steps?: unknown }} */ (entry)
    const index = record.headingIndex
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= lines.length) continue
    const token = headingAt.get(lines[index])
    if (token === undefined) continue
    const mode = typeof record.mode === 'string' ? record.mode : ''
    if (scaffoldModeLabel(mode) === '') continue
    const steps = scaffoldStepsOf(record.steps)
    if (steps.length === 0) continue
    const list = targets.get(token)
    if (list !== undefined && list.some(item => item.mode === mode)) continue
    const address = anchors instanceof Map ? anchors.get(token) : undefined
    const scaffold = { mode, steps, address: typeof address === 'string' ? address : '' }
    if (list === undefined) targets.set(token, [scaffold])
    else list.push(scaffold)
  }
  return targets
}

/**
 * Splice each break-down region into the token stream at the end of its section.
 *
 * The section ends where the next top-level `#`/`##` heading token starts, or
 * at the end of the document — after the section's own proof box, before the
 * next problem. The list is rebuilt in place, so the caller keeps rendering the
 * same array, and a document without a region is left byte for byte as it was.
 * @param {object[]} tokens - the document's token list.
 * @param {Map<object, Array<{ mode: string, steps: object[], address: string }>>} regions - heading token → break-downs.
 * @param {string} source - the prepared source the tokens came from.
 * @param {object} md - markdown-it instance.
 * @param {object} env - render environment.
 * @returns {number} how many regions (cards) were injected.
 */
function injectScaffolds(tokens, regions, source, md, env) {
  if (regions.size === 0) return 0
  const lines = source.split('\n')
  const tokenAt = new Map()
  const sectionStarts = []
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.type !== 'heading_open' || token.level !== 0) continue
    if (token.tag !== 'h1' && token.tag !== 'h2') continue
    tokenAt.set(token, index)
    sectionStarts.push(index)
  }
  const inserts = new Map()
  let injected = 0
  for (const [heading, scaffoldList] of regions) {
    const start = tokenAt.get(heading)
    if (start === undefined) continue
    let at = tokens.length
    for (const index of sectionStarts) {
      if (index <= start) continue
      at = index
      break
    }
    const startLine = Array.isArray(heading.map) ? heading.map[0] : -1
    const endLine = startLine < 0 ? lines.length : nextSectionLine(lines, startLine + 1)
    const statement = startLine < 0 ? '' : sectionStatementOf(lines, startLine, endLine)
    for (const scaffold of scaffoldList) {
      const regionTokens = scaffoldRegionTokens(scaffold, scaffold.address, statement, md, env)
      const atRegion = inserts.get(at)
      if (atRegion === undefined) inserts.set(at, [regionTokens])
      else atRegion.push(regionTokens)
      injected += 1
    }
  }
  if (injected === 0) return 0
  const rebuilt = []
  for (let index = 0; index <= tokens.length; index += 1) {
    const here = inserts.get(index)
    if (here !== undefined) {
      for (const region of here) rebuilt.push(...region)
    }
    if (index < tokens.length) rebuilt.push(tokens[index])
  }
  tokens.length = 0
  for (const token of rebuilt) tokens.push(token)
  return injected
}

/**
 * Assign a unique id to one heading and remember it for the TOC.
 *
 * An exercise `##` heading may also carry the P4 address its sidecar maps to
 * it: an empty `<a id="addr-…">` is put in front (so `#addr-…` lands on the
 * section), and the heading gets `data-pdfdesk-address`. The heading's own
 * slug id stays, so the TOC and `#slug` links are unchanged.
 * @param {object[]} tokens - token list.
 * @param {number} index - heading open index.
 * @param {object} options - markdown-it options.
 * @param {object} env - render environment.
 * @param {object} renderer - markdown-it renderer.
 * @returns {string} the opening tag.
 */
function renderHeadingOpen(tokens, index, options, env, renderer) {
  const token = tokens[index]
  const inline = tokens[index + 1]
  if (inline !== undefined && inline.type === 'inline') {
    const level = Number.parseInt(String(token.tag).slice(1), 10) || 1
    const slug = uniqueSlug(slugify(inlineText(inline.children)), env.pdfdesk.slugs)
    token.attrSet('id', slug)
    env.pdfdesk.headings.push({ level, slug, titleChildren: inline.children })
  }
  const targets = env.pdfdesk.headingAnchors
  const address = targets instanceof Map ? targets.get(token) : undefined
  if (address === undefined) return renderer.renderToken(tokens, index, options)
  const anchor = `${ADDRESS_ANCHOR_PREFIX}${address}`
  token.attrSet('data-pdfdesk-address', address)
  env.pdfdesk.addressAnchors.add(anchor)
  return `<a id="${escapeAttr(anchor)}"></a>\n${renderer.renderToken(tokens, index, options)}`
}

/**
 * Nest TOC entries by level: each entry is a child of the closest earlier
 * entry with a smaller level. Levels are relative, not h1–h4: an explicit
 * entry list may start at 0 (`# 笔记`) or 1 (the first section).
 * @param {Array<{ level: number }>} items - entries in document order.
 * @returns {Array<{ item: object, children: object[] }>} the tree roots.
 */
function tocTree(items) {
  const root = []
  const stack = [{ level: 0, children: root }]
  for (const item of items) {
    while (stack.length > 1 && stack[stack.length - 1].level >= item.level) stack.pop()
    const node = { item, children: [] }
    stack[stack.length - 1].children.push(node)
    stack.push({ level: item.level, children: node.children })
  }
  return root
}

/**
 * Render one TOC tree as the fixed `<details>` block.
 *
 * One row may name a produced exercise page instead of an in-page heading or
 * card anchor (2026-12-13): `{ level, label, link, address }`. That row is a
 * bridge control rather than a jump, so it renders with the action attributes
 * `buildTocFromEntries` validated. It carries its own label as
 * `data-pdfdesk-text` because the Host bridge only dispatches an act from
 * inside a `.pdfdesk-co`/`.pdfdesk-box` or from an element that names its text
 * itself; a TOC row is neither. `href="#"` keeps it a link — the bridge cancels
 * the default — and a page opened outside an iframe simply stays where it is.
 * @param {Array<{ level: number, anchor?: string, label?: string, link?: string,
 *   address?: string }>} items - entries to nest.
 * @param {(item: object) => string} titleOf - the entry's already-safe label HTML.
 * @param {{ open?: boolean }} [options] - `open: true` renders the list shown.
 * @returns {string} TOC HTML, or '' when there is nothing to list.
 */
function tocHtml(items, titleOf, options = {}) {
  if (items.length === 0) return ''
  const root = tocTree(items)
  const anchorOf = item => {
    const label = titleOf(item)
    if (typeof item.link !== 'string' || item.link === '') {
      return `<a href="#${escapeAttr(item.anchor ?? '')}">${label}</a>`
    }
    return `<a href="#" data-pdfdesk-action="${BRIDGE_ACTION_OPEN_EXERCISE}"`
      + ` data-pdfdesk-address="${escapeAttr(item.address ?? '')}"`
      + ` data-pdfdesk-link="${escapeAttr(item.link)}"`
      + ` data-pdfdesk-text="${escapeAttr(item.label ?? '')}">${label}</a>`
  }
  const listOf = nodes => `<ol class="pdfdesk-toc-list">${nodes
    .map(node => `<li>${anchorOf(node.item)}${node.children.length > 0 ? listOf(node.children) : ''}</li>`)
    .join('')}</ol>`
  const open = options.open === true ? ' open' : ''
  return `<details class="pdfdesk-toc"${open}>\n<summary class="pdfdesk-toc-title">目录</summary>\n${listOf(root)}\n</details>`
}

/**
 * Build the collapsed-by-default table of contents from h1–h4.
 * @param {Array<{ level: number, slug: string, titleChildren: object[] }>} headings - collected headings.
 * @param {object} md - markdown-it instance.
 * @param {object} env - render environment.
 * @returns {string} TOC HTML, or '' when there is nothing to list.
 */
function buildToc(headings, md, env) {
  const items = headings
    .filter(heading => heading.level >= 1 && heading.level <= 4)
    .map(heading => ({ level: heading.level, anchor: heading.slug, heading }))
  if (items.length < 2) return ''
  const titleOf = item => {
    // A TOC entry is itself a link, so a link written in the heading title is
    // flattened to its text here: `<a>` inside `<a>` is invalid HTML.
    const children = item.heading.titleChildren.filter(child => child.type !== 'link_open' && child.type !== 'link_close')
    const html = md.renderer.renderInline(children, md.options, env).trim()
    return html === '' ? escapeHtml(item.heading.slug) : html
  }
  return tocHtml(items, titleOf)
}

/**
 * Render one explicit TOC label as safe text with math.
 *
 * Explicit labels come from the note projection as plain text, not Markdown:
 * no HTML, link, image or emphasis syntax is honoured. Only math is rendered,
 * with the same rules as a body paragraph: `\(…\)` / `\[…\]` are normalised
 * first, then `$…$` (one line, no edge whitespace) and `$$…$$` (may span lines,
 * trimmed; rendered as display math) become KaTeX. Every other character is
 * HTML-escaped, so `<img src=x onerror=…>` stays visible text, a bare `$` that
 * does not open a valid pair stays literal, and no link/image can be injected.
 * @param {string} label - the explicit TOC label, plain text.
 * @returns {string} safe label HTML.
 */
function renderTocLabel(label) {
  const text = normalizeMathDelimiters(String(label ?? ''))
  let html = ''
  let plain = ''
  const flushPlain = () => {
    if (plain === '') return
    html += escapeHtml(plain)
    plain = ''
  }
  let index = 0
  while (index < text.length) {
    const character = text[index]
    if (character === '\\' && index + 1 < text.length) {
      // Only `\\` and `\$` are escape pairs; any other backslash stays as
      // written (this label is plain text, no other Markdown escape applies).
      const next = text[index + 1]
      plain += next === '\\' || next === '$' ? next : text.slice(index, index + 2)
      index += 2
      continue
    }
    if (character !== '$') {
      plain += character
      index += 1
      continue
    }
    if (text[index + 1] === '$') {
      let cursor = index + 2
      let close = -1
      while (cursor < text.length) {
        if (text[cursor] === '\\') {
          cursor += 2
          continue
        }
        if (text[cursor] === '$' && text[cursor + 1] === '$') {
          close = cursor
          break
        }
        cursor += 1
      }
      const content = close === -1 ? '' : text.slice(index + 2, close).trim()
      if (content !== '') {
        flushPlain()
        html += `<span class="pdfdesk-math-inline-display">${renderMath(content, true)}</span>`
        index = close + 2
        continue
      }
      // Unclosed or empty: the first dollar stays literal; the next iteration
      // reads the second one (mirroring the body's `$$` fallback).
      plain += '$'
      index += 1
      continue
    }
    let cursor = index + 1
    let close = -1
    while (cursor < text.length) {
      const code = text[cursor]
      if (code === '\\') {
        cursor += 2
        continue
      }
      if (code === '\n') break
      if (code === '$') {
        close = cursor
        break
      }
      cursor += 1
    }
    const content = close === -1 ? '' : text.slice(index + 1, close)
    if (content !== '' && !/^\s/u.test(content) && !/\s$/u.test(content)) {
      flushPlain()
      html += renderMath(content, false)
      index = close + 1
      continue
    }
    plain += '$'
    index += 1
  }
  flushPlain()
  return html
}

/**
 * Build the TOC from a caller's explicit entries instead of the headings.
 *
 * `note-projection.js` owns what a note's TOC should list (sections and
 * entries); this function only turns that list into the same `<details>`
 * markup `buildToc` produces. It is collapsed by default — the same one-line
 * 「目录」 shell every other document gets — and only `open: true` shows the
 * list, which is what the caller asks for when the list is the page's main
 * line. An anchored entry is kept only when its anchor was actually rendered —
 * a heading slug or an `addr-…` id the note callouts emitted — so a TOC never
 * contains a link `finalizeLinks` would have to degrade to text. A row whose
 * entry names a produced exercise page (`link` + `address`, 2026-12-13) keeps
 * the other branch: it is a bridge control rather than a jump, and a bad stem
 * or address drops it instead of rendering a dead control. Labels are plain
 * text: their math is rendered by {@link renderTocLabel} and every other
 * character is escaped, never rendered as Markdown/HTML. The list is capped at
 * {@link TOC_LIMIT}; an empty result renders no TOC.
 * @param {unknown} entries - the caller's `{ level, label, anchor }` list, or
 *   `{ level, label, link, address }` for one produced exercise page.
 * @param {Array<{ slug: string }>} headings - headings the render actually produced.
 * @param {Set<string>} addressAnchors - note-card ids the render actually produced.
 * @param {{ open?: boolean }} [options] - `open: true` renders the list shown.
 * @returns {string} TOC HTML, or '' when no entry survives.
 */
function buildTocFromEntries(entries, headings, addressAnchors, options = {}) {
  if (!Array.isArray(entries)) return ''
  const anchors = new Set(headings.map(heading => heading.slug))
  if (addressAnchors instanceof Set) {
    for (const anchor of addressAnchors) anchors.add(anchor)
  }
  const items = []
  for (const entry of entries) {
    if (items.length >= TOC_LIMIT) break
    if (entry === null || typeof entry !== 'object') continue
    const level = entry.level
    if (!Number.isInteger(level) || level < 0 || level > 4) continue
    const anchor = typeof entry.anchor === 'string' ? entry.anchor : ''
    const label = typeof entry.label === 'string' ? entry.label : ''
    if (label.trim() === '') continue
    const link = typeof entry.link === 'string' ? entry.link : ''
    if (link !== '') {
      // A produced exercise page row (2026-12-13): it has no in-page anchor, so
      // both halves of the bridge control are re-validated here. A stem with
      // path punctuation or an address the bridge would refuse drops the row
      // instead of rendering a dead control.
      const address = typeof entry.address === 'string' ? entry.address : ''
      if (!LINK_STEM.test(link) || !isNoteAddress(address)) continue
      items.push({ level, label, link, address })
      continue
    }
    if (anchor === '' || !anchors.has(anchor)) continue
    items.push({ level, anchor, label })
  }
  return tocHtml(items, item => renderTocLabel(item.label), { open: options.open === true })
}

/**
 * Keep only in-note self links.
 *
 * Link contract v1: the page is shown in the split pane's sandboxed iframe, so
 * an `href` that is not `#<heading id>` would navigate the pane itself — a
 * relative path breaks the page, `http(s)`/`mailto:` leaves the product, and a
 * `javascript:` URL is an injection route. Every such link degrades to its
 * text, exactly like a `#id` with no heading behind it. Images are rendered by
 * their own rule and are never touched here.
 * @param {string} body - rendered body HTML.
 * @param {Array<{ slug: string }>} headings - headings with anchors.
 * @param {Set<string>} [extraAnchors] - other ids this render generated, e.g. note-card anchors.
 * @returns {string} body with only self links left.
 */
function finalizeLinks(body, headings, extraAnchors) {
  const anchors = new Set(headings.map(heading => heading.slug))
  if (extraAnchors instanceof Set) {
    for (const anchor of extraAnchors) anchors.add(anchor)
  }
  return body.replace(/<a href="([^"]*)"(?:[^>"]|"[^"]*")*>([\s\S]*?)<\/a>/gu, (match, rawHref, inner) => {
    // The note TOC's exercise row is a bridge control, not a jump: it is emitted
    // by this renderer from validated `{ link, address }` entries and has no
    // `#id` of its own, so this pass would strip the very link the page needs
    // (2026-12-13). Only the fixed action shape is exempted — a Markdown link
    // cannot acquire a `data-pdfdesk-*` attribute, because the parser runs with
    // `html: false`.
    if (/^<a [^>]*data-pdfdesk-action="/u.test(match)) return match
    if (!rawHref.startsWith('#')) return inner
    return anchors.has(decodeSafe(rawHref.slice(1))) ? match : inner
  })
}

/* ------------------------------------------------------------------------- *
 * Images
 * ------------------------------------------------------------------------- */

/**
 * Resolve one image reference and read it as a data URL.
 * Only local raster files are accepted: an `http(s)`/`data:` reference is
 * refused instead of leaked into the page, and anything above the byte cap or
 * unreadable degrades to a note.
 * @param {string} reference - `src` as written in the Markdown.
 * @param {string} assetDir - directory relative paths resolve against.
 * @returns {Promise<{ ok: true, dataUrl: string, bytes: number } | { ok: false, reason: string }>} result.
 */
async function loadImage(reference, assetDir) {
  const raw = String(reference ?? '').trim()
  if (raw === '') return { ok: false, reason: '图片地址为空' }
  if (/^(?:https?|ftp|data|blob|file):/iu.test(raw) || raw.startsWith('//')) {
    return { ok: false, reason: '只内联本地图片，不引用网络或 data 地址' }
  }
  let target = raw
  if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1)
  target = decodeSafe(target)
  const extension = extname(target).replace(/^\./u, '').toLowerCase()
  const mime = IMAGE_TYPES.get(extension)
  if (mime === undefined) {
    return { ok: false, reason: '不支持的图片格式' }
  }
  const path = isAbsolute(target) ? target : resolve(assetDir === '' ? process.cwd() : assetDir, target)
  try {
    const info = await stat(path)
    if (!info.isFile()) return { ok: false, reason: '读不到图片文件' }
    if (info.size > MAX_IMAGE_BYTES) return { ok: false, reason: '图片超过 2MB，未内联' }
    const bytes = await readFile(path)
    return { ok: true, dataUrl: `data:${mime};base64,${bytes.toString('base64')}`, bytes: bytes.length }
  } catch {
    return { ok: false, reason: '读不到图片文件' }
  }
}

/**
 * Walk every token, including inline children.
 * @param {object[]} tokens - token list.
 * @param {(token: object) => void} visit - callback.
 * @returns {void}
 */
function walkTokens(tokens, visit) {
  for (const token of tokens) {
    visit(token)
    if (Array.isArray(token.children)) walkTokens(token.children, visit)
  }
}

/**
 * Read all referenced local images before rendering (the renderer is sync).
 * @param {object[]} tokens - parsed token list.
 * @param {object} env - render environment with `images` map and `assetDir`.
 * @returns {Promise<void>} resolves when every image is loaded or degraded.
 */
async function preloadImages(tokens, env) {
  const references = []
  walkTokens(tokens, token => {
    if (token.type !== 'image') return
    const source = token.attrGet('src')
    if (typeof source === 'string' && source !== '') references.push(source)
  })
  const unique = [...new Set(references)]
  const loaded = await Promise.all(unique.map(source => loadImage(source, env.assetDir)))
  let total = 0
  for (let index = 0; index < unique.length; index += 1) {
    const result = loaded[index]
    if (result.ok === true) {
      total += result.bytes
      if (total > MAX_TOTAL_IMAGE_BYTES) {
        env.images.set(unique[index], { ok: false, reason: '整份图片总大小超过 16MB，后续图片未内联' })
        continue
      }
    }
    env.images.set(unique[index], result)
  }
}

/**
 * Draw one image from the preloaded map; degrade instead of pointing outward.
 * @param {object[]} tokens - token list.
 * @param {number} index - image token index.
 * @param {object} options - markdown-it options.
 * @param {object} env - render environment.
 * @returns {string} HTML.
 */
function renderImage(tokens, index, options, env) {
  const token = tokens[index]
  const source = token.attrGet('src') ?? ''
  const alt = token.content ?? ''
  const loaded = env.pdfdesk.images.get(source)
  if (loaded !== undefined && loaded.ok === true) {
    const title = token.attrGet('title')
    const titleAttr = typeof title === 'string' && title !== '' ? ` title="${escapeAttr(title)}"` : ''
    return `<img class="pdfdesk-image" src="${loaded.dataUrl}" alt="${escapeAttr(alt)}"${titleAttr}>`
  }
  const reason = loaded !== undefined && loaded.ok === false ? loaded.reason : '未找到本地文件'
  return `<span class="pdfdesk-image-missing">[图片：${escapeHtml(alt === '' ? '无图注' : alt)}]</span>`
    + `<span class="pdfdesk-image-note">（未能内联：${escapeHtml(reason)}）</span>`
}

/* ------------------------------------------------------------------------- *
 * KaTeX stylesheet
 * ------------------------------------------------------------------------- */

/** One `@font-face { … }` block. The vendored CSS has no nested braces there. */
const FONT_FACE = /@font-face\{([^}]*)\}/gu

/**
 * Read one woff2 file as a data URL, cached for the process lifetime.
 * @type {Map<string, Promise<string>>}
 */
const fontDataUrls = new Map()

/**
 * @param {string} file - file name inside `vendor/katex/fonts`.
 * @returns {Promise<string>} a `data:font/woff2` URL.
 */
function fontDataUrl(file) {
  let pending = fontDataUrls.get(file)
  if (pending === undefined) {
    pending = readFile(join(KATEX_FONT_DIR, file)).then(bytes => `data:font/woff2;base64,${bytes.toString('base64')}`)
    fontDataUrls.set(file, pending)
  }
  return pending
}

/**
 * Which vendored font families the page actually used.
 *
 * KaTeX puts a class on the span that selects each family (`mathbb`,
 * `mathcal`, …), so the rendered HTML tells us exactly which extra files are
 * worth inlining; bold/italic text-mode faces are only kept when a `\textbf` /
 * `\textit` / `\mathbf` span asked for them.
 * @param {string} body - rendered body HTML.
 * @returns {{ families: Set<string>, boldMath: boolean, mainBold: boolean, mainItalic: boolean }} the selection.
 */
function fontUsage(body) {
  const classes = new Set()
  for (const match of body.matchAll(/class="([^"]*)"/gu)) {
    for (const name of match[1].split(/\s+/u)) classes.add(name)
  }
  const families = new Set(['KaTeX_Main', 'KaTeX_Math', 'KaTeX_Size1', 'KaTeX_Size2', 'KaTeX_Size3', 'KaTeX_Size4'])
  if (classes.has('mathbb')) families.add('KaTeX_AMS')
  if (classes.has('mathcal')) families.add('KaTeX_Caligraphic')
  if (classes.has('mathscr')) families.add('KaTeX_Script')
  if (classes.has('mathfrak')) families.add('KaTeX_Fraktur')
  if (classes.has('mathsf')) families.add('KaTeX_SansSerif')
  if (classes.has('mathtt')) families.add('KaTeX_Typewriter')
  return {
    families,
    boldMath: classes.has('boldsymbol'),
    mainBold: classes.has('mathbf') || classes.has('textbf'),
    mainItalic: classes.has('mathit') || classes.has('textit'),
  }
}

/**
 * Keep a `@font-face` only when the page used it: the regular body faces and
 * delimiter sizes always, bold/italic and the fancy math alphabets on demand.
 * @param {{ family: string, style: string, weight: string }} face - parsed face.
 * @param {ReturnType<typeof fontUsage>} usage - detected usage.
 * @returns {boolean} whether to inline it.
 */
function includeFace(face, usage) {
  if (face.family === 'KaTeX_Main') {
    if (face.weight === '700' && face.style === 'italic') return usage.mainBold && usage.mainItalic
    if (face.weight === '700') return usage.mainBold
    if (face.style === 'italic') return usage.mainItalic
    return true
  }
  if (face.family === 'KaTeX_Math') return face.weight !== '700' || usage.boldMath
  return usage.families.has(face.family)
}

/**
 * Prefix every selector in a stylesheet with one scope.
 * `@font-face` must be removed first; `@media` is handled recursively.
 * @param {string} css - stylesheet text.
 * @param {string} scope - e.g. `.pdfdesk-doc`.
 * @returns {string} scoped CSS.
 */
function scopeCss(css, scope) {
  const out = []
  let cursor = 0
  while (cursor < css.length) {
    const open = css.indexOf('{', cursor)
    if (open === -1) break
    const selector = css.slice(cursor, open).trim()
    const close = closingBrace(css, open)
    const body = css.slice(open + 1, close)
    if (selector.startsWith('@media')) {
      out.push(`${selector}{${scopeCss(body, scope)}}`)
    } else if (selector.startsWith('@')) {
      out.push(`${selector}{${body}}`)
    } else {
      out.push(`${scopedSelectors(selector, scope)}{${body}}`)
    }
    cursor = close + 1
  }
  return out.join('\n')
}

/**
 * Index of the `}` matching the `{` at `open`.
 * @param {string} css - stylesheet text.
 * @param {number} open - index of `{`.
 * @returns {number} index of the matching `}`, or the end of the string.
 */
function closingBrace(css, open) {
  let depth = 0
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1
    else if (css[index] === '}') {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return css.length - 1
}

/**
 * Scope one comma-separated selector list.
 * @param {string} selector - raw selector list.
 * @param {string} scope - scope selector.
 * @returns {string} scoped selector list.
 */
function scopedSelectors(selector, scope) {
  return selector.split(',').map(part => {
    const single = part.trim()
    if (single === '') return scope
    if (single === 'body' || single === 'html' || single === ':root') return scope
    if (single.startsWith(scope)) return single
    return `${scope} ${single}`
  }).join(',')
}

/**
 * Parse one `@font-face` body.
 * @param {string} body - declarations.
 * @returns {{ family: string, style: string, weight: string, file: string } | null} face, or null when it has no woff2.
 */
function parseFontFace(body) {
  const family = /font-family:("?)([^;"]+)\1/u.exec(body)?.[2]?.trim() ?? ''
  const style = /font-style:([a-z]+)/u.exec(body)?.[1] ?? 'normal'
  const weight = /font-weight:(\d+)/u.exec(body)?.[1] ?? '400'
  const file = /url\(fonts\/([^)]+\.woff2)\)/u.exec(body)?.[1] ?? ''
  if (family === '' || !/^[A-Za-z0-9_.-]+\.woff2$/u.test(file)) return null
  return { family, style, weight, file }
}

/**
 * The document's own KaTeX overrides, emitted at the *end* of the scoped KaTeX
 * stylesheet on purpose.
 *
 * The vendor sheet is inlined after `DOCUMENT_CSS`, and its scoped `.katex`
 * rule has the same specificity as one written up there — so a `font-size` in
 * `DOCUMENT_CSS` loses to KaTeX's own `font` shorthand (1.21em) and the formulas
 * stay a step larger than the text. These rules follow the vendor sheet, so
 * they win by order. Letter-spacing and text-shadow are reset too: title
 * containers legitimately set tracking/shadows for their prose, but those
 * inherited values must not deform KaTeX's own glyph spacing.
 *
 * Inline math is body-sized (1em) with KaTeX's own 1.2 line-height, so a plain
 * symbol never changes the line box around it. Display math carries no margin of
 * its own: `.pdfdesk-math-block` already owns the paragraph rhythm, so a `$$…$$`
 * block no longer adds a second em above and below.
 */
const KATEX_OVERRIDE_CSS = `.pdfdesk-doc .katex { font-size: 1em; line-height: 1.2; letter-spacing: normal; text-shadow: none; }
.pdfdesk-doc .katex-display { margin: 0; }
.pdfdesk-ww .katex { letter-spacing: normal; text-shadow: none; }`

/**
 * Build the scoped KaTeX stylesheet with the used fonts inlined.
 * @param {string} body - rendered body HTML, used to detect the font families.
 * @param {boolean} inlineFonts - when false, ship the rules without `@font-face`.
 * @param {string[]} [extraScopes] - additional ancestor scopes for the same
 *   KaTeX rules (the saved note page's cover renders math outside `.pdfdesk-doc`).
 * @returns {Promise<string>} CSS safe to embed in `<style>`.
 */
async function katexStylesheet(body, inlineFonts, extraScopes = []) {
  const css = await readFile(KATEX_CSS_FILE, 'utf8')
  const faces = []
  for (const match of css.matchAll(FONT_FACE)) {
    const face = parseFontFace(match[1])
    if (face !== null) faces.push(face)
  }
  const plainCss = css.replace(FONT_FACE, '')
  const scopes = ['.pdfdesk-doc', ...(Array.isArray(extraScopes) ? extraScopes : [])]
    .filter((scope, index, list) => typeof scope === 'string' && scope.startsWith('.') && list.indexOf(scope) === index)
  const scoped = scopes.map(scope => scopeCss(plainCss, scope)).join('\n')
  if (!inlineFonts) return `${scoped}\n${KATEX_OVERRIDE_CSS}`
  const selection = fontUsage(body)
  const rules = []
  for (const face of faces) {
    if (!includeFace(face, selection)) continue
    const url = await fontDataUrl(face.file)
    rules.push(`@font-face{font-family:"${face.family}";font-style:${face.style};font-weight:${face.weight};font-display:block;src:url(${url}) format("woff2")}`)
  }
  return `${rules.join('\n')}\n${scoped}\n${KATEX_OVERRIDE_CSS}`
}

/* ------------------------------------------------------------------------- *
 * Stylesheet and document
 * ------------------------------------------------------------------------- */

/** Screen + print styles. Scoped to `.pdfdesk-doc`; `@page` stays top level. */
const DOCUMENT_CSS = `:root {
  --note-bg: #fff;
  --note-text: #1f2328;
  --note-text-sub: #57606a;
  --note-heading: #151a21;
  --note-border: #e5e7eb;
  --note-border-strong: #d1d5db;
  --note-link: #1c5fd6;
  --note-accent-ink: #1c345e;
  --note-quote-text: #4b5563;
  --note-code-bg: #f1f3f5;
  --note-pre-bg: #f7f8fa;
  --note-table-head-bg: #f6f7f9;
  --note-zebra-bg: #fbfbfc;
  --note-toc-bg: #fafbfc;
  --note-highlight: #fff1ad;
  --note-formula-source-bg: #fff7e6;
  --note-formula-source-text: #8a4b00;
  --note-missing-bg: #f6f7f9;
  --note-missing-text: #57606a;
  --note-caption: #8a6d3b;
  --note-co-bg: #f6f7f9;
  --note-co-edge: #d1d5db;
  --note-co-title: #283040;
  --note-co-example-ink: #1d4d2b;
  /* 2026-12-14: the 习题 family's own ink — 赭红, so an exercise card's title and
     its left bar read apart from the 证明 card's grey-blue accent. */
  --note-co-exercise-ink: #8b4a3b;
  --note-quiz-right: var(--note-co-example-ink);
  --note-quiz-wrong: #b42318;
}
@page { size: A4; margin: 18mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: var(--note-bg); }
body { color: var(--note-text);
  font: 15px/1.75 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif; }
/* Fluid reading column: fill the pane up to 720px, never wrap the text in
   desktop-sized padding. At 720px the 32px sides leave a ~656px text column
   (roughly 60–75 characters); narrow panes give the text back its gutters. */
.pdfdesk-doc { width: 100%; max-width: 720px; margin: 0 auto; padding: 40px 32px 80px;
  color: var(--note-text); font: inherit; }
@media (max-width: 720px) {
  .pdfdesk-doc { padding: 24px 20px 56px; }
}
@media (max-width: 420px) {
  .pdfdesk-doc { padding: 20px 16px 48px; }
}
.pdfdesk-doc h1, .pdfdesk-doc h2, .pdfdesk-doc h3, .pdfdesk-doc h4, .pdfdesk-doc h5, .pdfdesk-doc h6 {
  line-height: 1.3; margin: 28px 0 10px; color: var(--note-heading); break-after: avoid; page-break-after: avoid; }
/* Heading ladder: one clear step per level, and the space above a heading is
   always the larger one, so a section opens visibly instead of floating in the
   prose. Size carries the level (1.7 / 1.5 / 1.2 / 1.05em); weight only
   reinforces it (700 / 650 / 600 / 600). */
.pdfdesk-doc h1 { font-size: 1.7em; font-weight: 700; letter-spacing: -.01em; }
.pdfdesk-doc h2 { font-size: 1.5em; font-weight: 650; margin: 32px 0 10px; padding-bottom: .18em;
  border-bottom: 1px solid color-mix(in srgb, var(--note-border) 70%, transparent); }
.pdfdesk-doc h3 { font-size: 1.2em; font-weight: 600; margin: 20px 0 6px; }
.pdfdesk-doc h4 { font-size: 1.05em; font-weight: 600; margin: 16px 0 4px; }
.pdfdesk-doc h5, .pdfdesk-doc h6 { font-size: 1em; font-weight: 600; margin: 16px 0 4px; color: var(--note-text-sub); }
.pdfdesk-doc > :first-child, .pdfdesk-doc > .pdfdesk-toc + * { margin-top: 0; }
.pdfdesk-doc p { margin: 0 0 .9em; }
.pdfdesk-doc a { color: var(--note-link); text-decoration: underline; text-underline-offset: 2px; }
/* 2026-12-14 (T-105): the one button a Q&A card carries — 「跳到这条回答」, at the
   card's bottom-right, back to the chat answer the card was taken from. It is a
   quiet bordered word button, not a second card; paper has no chat, so print
   drops its row (see the print block below). */
.pdfdesk-doc .pdfdesk-co-chat-row { display: flex; justify-content: flex-end;
  margin: 12px 0 0; }
.pdfdesk-doc .pdfdesk-chat-jump { display: inline-flex; align-items: center; gap: 4px;
  padding: 3px 10px 3px 8px; border: 1px solid color-mix(in srgb, var(--note-text) 14%, transparent);
  border-radius: 6px; background: transparent; color: var(--note-link);
  font: inherit; font-size: 12px; line-height: 1.6; cursor: pointer; }
.pdfdesk-doc .pdfdesk-chat-jump:hover { background: color-mix(in srgb, var(--note-text) 6%, transparent); }
.pdfdesk-doc .pdfdesk-chat-jump:focus-visible { outline: 2px solid var(--note-link); outline-offset: 1px; }
.pdfdesk-doc .pdfdesk-chat-jump > svg { display: block; width: 14px; height: 14px; }
.pdfdesk-doc strong { font-weight: 650; }
.pdfdesk-doc hr { border: none; border-top: 1px solid var(--note-border); margin: 2em 0; }
.pdfdesk-doc ul, .pdfdesk-doc ol { margin: .9em 0; padding-left: 1.6em; }
.pdfdesk-doc li { margin: 4px 0; }
.pdfdesk-doc li > p { margin: 4px 0; }
.pdfdesk-doc code { padding: 1px 5px; border-radius: 4px; background: var(--note-code-bg); font-size: .875em;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Cascadia Code", monospace; }
.pdfdesk-doc pre { margin: 1em 0; padding: 12px 16px; overflow-x: auto; background: var(--note-pre-bg);
  border: 1px solid var(--note-border); border-radius: 8px; font-size: 13px; line-height: 1.6;
  break-inside: avoid; page-break-inside: avoid; }
.pdfdesk-doc pre code { padding: 0; background: none; font-size: 1em; white-space: pre; }
.pdfdesk-doc blockquote { margin: 1em 0; padding: .1em 0 .1em 16px; border-left: 3px solid var(--note-border-strong); color: var(--note-quote-text); }
.pdfdesk-doc blockquote > :first-child { margin-top: 0; }
.pdfdesk-doc blockquote > :last-child { margin-bottom: 0; }
.pdfdesk-doc table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: .875em;
  break-inside: avoid; page-break-inside: avoid; }
.pdfdesk-doc th, .pdfdesk-doc td { border: 1px solid var(--note-border); padding: 6px 9px; text-align: left; vertical-align: top; }
.pdfdesk-doc thead th { background: var(--note-table-head-bg); font-weight: 600; }
.pdfdesk-doc tbody tr:nth-child(even) { background: var(--note-zebra-bg); }
.pdfdesk-doc .pdfdesk-image { display: block; max-width: 100%; height: auto; margin: .8em auto; }
.pdfdesk-doc .pdfdesk-image-missing { color: var(--note-missing-text); background: var(--note-missing-bg); border: 1px dashed var(--note-border-strong);
  border-radius: 6px; padding: 2px 8px; }
.pdfdesk-doc .pdfdesk-image-note { color: var(--note-caption); font-size: .9em; }
.pdfdesk-doc .pdfdesk-mark { background: var(--note-highlight); color: inherit; padding: 0 .1em; border-radius: 2px; }
.pdfdesk-doc .pdfdesk-math-block { margin: .9em 0; text-align: center; overflow-x: auto; overflow-y: hidden; }
.pdfdesk-doc .pdfdesk-math-inline-display { display: block; margin: .75em 0; text-align: center;
  overflow-x: auto; overflow-y: hidden; }
.pdfdesk-doc .pdfdesk-math-source { color: var(--note-formula-source-text); background: var(--note-formula-source-bg); }
/* Formula size is not set here on purpose: the KaTeX stylesheet is appended
   after this block and its scoped .katex selector has the same specificity, so
   a rule written here loses to the vendored font shorthand (1.21em). The
   override lives at the end of the KaTeX sheet — see KATEX_OVERRIDE_CSS. */

/* TOC: collapsed everywhere — one compact 「目录」 line, the note page's
   main-line index included — and the print helper opens it for paper, so a
   printed page still carries every anchor. */
.pdfdesk-doc .pdfdesk-toc { margin: 0 0 28px; padding: 8px 12px; background: var(--note-toc-bg);
  border: 1px solid var(--note-border); border-radius: 8px; font-size: 14px; line-height: 1.65; }
.pdfdesk-doc .pdfdesk-toc[open] { padding-bottom: 12px; }
.pdfdesk-doc .pdfdesk-toc > .pdfdesk-toc-title { cursor: pointer; font-weight: 650; color: var(--note-accent-ink);
  list-style: none; margin: 0; font-size: 14px; line-height: 1.5; }
.pdfdesk-doc .pdfdesk-toc > .pdfdesk-toc-title::-webkit-details-marker { display: none; }
.pdfdesk-doc .pdfdesk-toc > .pdfdesk-toc-title::before { content: "▸"; display: inline-block;
  margin-right: .4em; transition: transform .15s ease; }
.pdfdesk-doc .pdfdesk-toc[open] > .pdfdesk-toc-title::before { transform: rotate(90deg); }
.pdfdesk-doc .pdfdesk-toc-list { margin: 8px 0 0; padding-left: 1.5em; }
.pdfdesk-doc .pdfdesk-toc-list .pdfdesk-toc-list { margin: .15em 0; }
.pdfdesk-doc .pdfdesk-toc-list li { margin: 2px 0; }
.pdfdesk-doc .pdfdesk-toc-list a { color: inherit; text-decoration: none; }
.pdfdesk-doc .pdfdesk-toc-list a:hover { color: var(--note-link); text-decoration: underline; }

/* Callouts: no frame at all. The type lives on the title row — a 3px colour bar
   and one faint wash of it — and the card body paints nothing. Cards are
   separated by space (28px between groups, 14px inside one), never by an edge;
   the 8px inset is what keeps the bar and the body off the section text.
   The two custom properties restate that padding for the action buttons of the
   title row: every rule below that changes a card's padding sets them too, so a
   button can be pinned inside the row without repeating a position per kind. */
.pdfdesk-doc .pdfdesk-co { margin: 28px 0; padding: 12px 8px; border: 0; border-radius: 0;
  background: transparent; break-inside: avoid; position: relative;
  --co-pad-y: 12px; --co-pad-x: 8px; }
/* One card directly after another belongs to the same group, so the gap drops
   to 14px — expressed as a margin, never with an empty paragraph. Two entries
   of a note are the document's own groups and keep the full 28px. */
.pdfdesk-doc .pdfdesk-co + .pdfdesk-co,
.pdfdesk-doc .pdfdesk-co + .pdfdesk-box,
.pdfdesk-doc .pdfdesk-co + .pdfdesk-ex,
.pdfdesk-doc .pdfdesk-box + .pdfdesk-co,
.pdfdesk-doc .pdfdesk-box + .pdfdesk-box,
.pdfdesk-doc .pdfdesk-box + .pdfdesk-ex,
.pdfdesk-doc .pdfdesk-ex + .pdfdesk-co,
.pdfdesk-doc .pdfdesk-ex + .pdfdesk-box,
.pdfdesk-doc .pdfdesk-ex + .pdfdesk-ex { margin-top: 14px; }
.pdfdesk-doc > .pdfdesk-co + .pdfdesk-co { margin-top: 28px; }
/* A card directly inside another one is a sub-card, not a group of its own. */
.pdfdesk-doc .pdfdesk-co > .pdfdesk-co,
.pdfdesk-doc .pdfdesk-box-body > .pdfdesk-co { margin: 14px 0; }
/* The title row carries the type: an 8% wash of its own ink and a 3px bar that
   reads currentColor, so one color declaration paints both. */
.pdfdesk-doc .pdfdesk-co-title { margin: 0 0 8px; padding: 1px 8px; border-radius: 3px;
  border-left: 3px solid var(--note-co-edge);
  background: color-mix(in srgb, currentColor 8%, var(--note-co-bg));
  font-weight: 650; font-size: .9375em; line-height: 1.5; color: var(--note-co-title); }
/* A title row that hosts a card's action buttons leaves them its right end: the
   reserve and its arithmetic live with the buttons, further down. */
.pdfdesk-doc .pdfdesk-co-title:last-child { margin-bottom: 0; }
.pdfdesk-doc .pdfdesk-co > :last-child { margin-bottom: 0; }
.pdfdesk-doc .pdfdesk-co > p { margin: 8px 0; }
/* 2026-12-14 (T-108): the title row is a p element on every card that is not a
   details element (a 定义/定理/答疑/习题 card). The body-paragraph rule above also
   matched it and added an 8px top margin, so the title row sat 8px below the
   card's padding while the circle buttons stayed at the padding's own line:
   the buttons looked "slightly upward" on those cards and sat correctly on an
   example (whose title is a summary). The title is the card's first line,
   not a body paragraph — it keeps no top margin. */
.pdfdesk-doc .pdfdesk-co > .pdfdesk-co-title { margin-top: 0; }
.pdfdesk-doc .pdfdesk-co-qed { margin: .25em 0 0; text-align: right; color: var(--note-co-title); }
/* Level 2: a proof or derivation written in the example's own prose style
   (「按例子的证明」). It already sits inside a card, so it draws no frame of its
   own — only a 2px bar and a 600 title. */
.pdfdesk-doc .pdfdesk-co--example, .pdfdesk-doc .pdfdesk-co--proof,
.pdfdesk-doc .pdfdesk-co--stmt, .pdfdesk-doc .pdfdesk-co--solution {
  padding: 0; border: 0; border-radius: 0; background: none;
  --co-pad-y: 0px; --co-pad-x: 0px; }
.pdfdesk-doc .pdfdesk-co--example > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--proof > .pdfdesk-co-title { font-weight: 600; border-left-width: 2px; }
/* Level 3: a Q&A or exercise card. It is a place to find, so it keeps the
   card's inset and title wash; the title is the lightest of the three and its
   bar is a thin dashed line. */
.pdfdesk-doc .pdfdesk-co--question > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--answer > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--hint > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--solution > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--exercise > .pdfdesk-co-title {
  font-weight: 550; border-left-width: 1px; border-left-style: dashed; }
/* Type colour: a 55% mix of the type's own colour into the text colour. The
   mix lands in the --co-ink custom property, so the title text and its bar share
   one value while a quieter row (a 待写 skeleton) can still keep the type-coloured
   bar without shouting the type on the text (2026-12-14). */
.pdfdesk-doc .pdfdesk-co--chapter { border-radius: 4px; padding: .7em 1em;
  --co-pad-y: .7em; --co-pad-x: 1em; }
.pdfdesk-doc .pdfdesk-co--chapter > .pdfdesk-co-title { font-size: 1.02em; }
.pdfdesk-doc .pdfdesk-co--chapter > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--theorem > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--lemma > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--corollary > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--proposition > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--axiom > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--formula > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--proof > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--stmt > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--solution > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--exercise > .pdfdesk-co-title {
  --co-ink: color-mix(in srgb, var(--note-accent-ink) 55%, var(--note-text));
  color: var(--co-ink); border-left-color: var(--co-ink); }
.pdfdesk-doc .pdfdesk-co--definition > .pdfdesk-co-title {
  --co-ink: color-mix(in srgb, #828791 55%, var(--note-text));
  color: var(--co-ink); border-left-color: var(--co-ink); }
.pdfdesk-doc .pdfdesk-co--example > .pdfdesk-co-title {
  --co-ink: color-mix(in srgb, #34583a 55%, var(--note-text));
  color: var(--co-ink); border-left-color: var(--co-ink); }
.pdfdesk-doc .pdfdesk-co--scene > .pdfdesk-co-title {
  --co-ink: color-mix(in srgb, #aa6e5a 55%, var(--note-text));
  color: var(--co-ink); border-left-color: var(--co-ink); }
.pdfdesk-doc .pdfdesk-co--note > .pdfdesk-co-title {
  --co-ink: color-mix(in srgb, #a8843a 55%, var(--note-text));
  color: var(--co-ink); border-left-color: var(--co-ink); }
.pdfdesk-doc .pdfdesk-co--hint > .pdfdesk-co-title {
  --co-ink: color-mix(in srgb, #b58b2a 55%, var(--note-text));
  color: var(--co-ink); border-left-color: var(--co-ink); }
.pdfdesk-doc .pdfdesk-co--question > .pdfdesk-co-title {
  --co-ink: color-mix(in srgb, #76608c 55%, var(--note-text));
  color: var(--co-ink); border-left-color: var(--co-ink); }
.pdfdesk-doc .pdfdesk-co--answer > .pdfdesk-co-title {
  --co-ink: color-mix(in srgb, #3f7a4f 55%, var(--note-text));
  color: var(--co-ink); border-left-color: var(--co-ink); }
.pdfdesk-doc .pdfdesk-co--important > .pdfdesk-co-title {
  --co-ink: color-mix(in srgb, #a24545 55%, var(--note-text));
  color: var(--co-ink); border-left-color: var(--co-ink); }
.pdfdesk-doc .pdfdesk-co--gap > .pdfdesk-co-title {
  --co-ink: color-mix(in srgb, #b08a4a 55%, var(--note-text));
  color: var(--co-ink); border-left-color: var(--co-ink); }
/* 说明 (the generic "this entry has something to say" callout, and a Q&A card)
   is amber: it read as another definition while it shared the grey. */
.pdfdesk-doc .pdfdesk-co--remark > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--aside > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--source > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co--unknown > .pdfdesk-co-title {
  --co-ink: color-mix(in srgb, #a8843a 55%, var(--note-text));
  color: var(--co-ink); border-left-color: var(--co-ink); }
/* An address with no note content yet: the projection's invisible anchor. It
   keeps a zero-height box where the entry would sit, so a deep link still
   scrolls there, and it paints nothing at all. */
.pdfdesk-doc .pdfdesk-co--anchor { margin: 0; padding: 0; border: 0; border-radius: 0;
  background: none; height: 0; overflow: hidden; }
.pdfdesk-doc .pdfdesk-co--anchor > * { display: none; }
/* T-20261218-37: 我的感悟 — user-written reflections, never a model card. They
   keep the note's card frame and take the accent colour so they read as the
   reader's own words. The edit/delete row and the hover seam are screen-only. */
.pdfdesk-doc .pdfdesk-co--reflection > .pdfdesk-co-title {
  --co-ink: color-mix(in srgb, var(--note-accent-ink) 55%, var(--note-text));
  color: var(--co-ink); border-left-color: var(--co-ink); }
.pdfdesk-doc .pdfdesk-co--reflection.pdfdesk-reflection--deleted { opacity: .62; }
.pdfdesk-doc .pdfdesk-reflection-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 2px; margin: 4px 0 0; }
.pdfdesk-doc .pdfdesk-reflection-actions .pdfdesk-ref-act {
  appearance: none; display: inline-flex; align-items: center; height: 28px; margin: 0;
  padding: 0 8px; border: 0; border-radius: 7px; background: transparent; color: var(--note-text-sub);
  font: inherit; font-size: 12px; font-weight: 550; line-height: 1; white-space: nowrap; cursor: pointer; opacity: .9; }
.pdfdesk-doc .pdfdesk-reflection-actions .pdfdesk-ref-act:hover {
  background: color-mix(in srgb, var(--note-text) 7%, transparent); color: var(--note-text); opacity: 1; }
.pdfdesk-doc .pdfdesk-reflection-actions .pdfdesk-ref-act:focus-visible { outline: 2px solid var(--note-link); outline-offset: 1px; }
.pdfdesk-doc .pdfdesk-reflection-actions .pdfdesk-ref-act--danger { color: color-mix(in srgb, #a24545 70%, var(--note-text)); }
.pdfdesk-doc .pdfdesk-reflection-source { display: none !important; }
.pdfdesk-doc .pdfdesk-reflection-seam { margin: 4px 0; }
.pdfdesk-doc .pdfdesk-reflection-add {
  position: relative; appearance: none; display: flex; align-items: center; justify-content: center;
  width: 100%; height: 24px; margin: 0; padding: 0; border: 0; border-radius: 0;
  background: transparent; color: var(--note-text-sub); font: inherit; cursor: pointer;
  opacity: .55; transition: opacity .15s ease, color .15s ease; }
.pdfdesk-doc .pdfdesk-reflection-add::before {
  content: ""; position: absolute; left: 0; right: 0; top: 50%;
  border-top: 1px dashed color-mix(in srgb, currentColor 45%, transparent); }
.pdfdesk-doc .pdfdesk-reflection-plus {
  position: relative; z-index: 1; display: inline-flex; align-items: center; justify-content: center;
  width: 20px; height: 20px; border-radius: 50%; background: var(--note-bg);
  color: inherit; font-size: 16px; font-weight: 400; line-height: 1; }
.pdfdesk-doc .pdfdesk-reflection-add:hover, .pdfdesk-doc .pdfdesk-reflection-add:focus-visible {
  opacity: 1; color: var(--note-link); }
.pdfdesk-doc .pdfdesk-reflection-add:focus-visible { outline: 2px solid var(--note-link); outline-offset: 2px; }
@media (hover: none) {
  .pdfdesk-doc .pdfdesk-reflection-add { opacity: .75; }
}
/* The note page draws every 条目 as one visible card (2026-12-13): a light
   wash, a 1px edge and an 8px corner, with the type on the title row inside it.
   Only .pdfdesk-note gets this frame; the artifact pages keep the frameless
   callout above. The inset is restated on the button geometry properties, so a
   title-row control follows the padding without a second position per kind. */
.pdfdesk-note .pdfdesk-co:not(.pdfdesk-co--anchor):not(.pdfdesk-co--example):not(.pdfdesk-co--proof):not(.pdfdesk-co--stmt):not(.pdfdesk-co--solution):not(.pdfdesk-co--skeleton) {
  padding: 12px; border: 1px solid color-mix(in srgb, var(--note-text) 12%, transparent);
  border-radius: 8px; background: var(--note-co-bg); --co-pad-y: 12px; --co-pad-x: 12px; }
/* A level-2 card (a proof written inside a 条目) stays frameless inside the
   card that owns it; the invisible anchor keeps painting nothing. */
.pdfdesk-note .pdfdesk-co--example, .pdfdesk-note .pdfdesk-co--proof,
.pdfdesk-note .pdfdesk-co--stmt, .pdfdesk-note .pdfdesk-co--solution {
  padding: 0; border: 0; border-radius: 0; background: none;
  --co-pad-y: 0px; --co-pad-x: 0px; }
/* The example's row is the only thing a folded 例子 card shows on the note page,
   so it carries the family colour at full strength instead of the 55% mix the
   artifact pages keep (2026-12-14). */
.pdfdesk-note .pdfdesk-co--example:not(.pdfdesk-co--skeleton) > .pdfdesk-co-title {
  --co-ink: var(--note-co-example-ink);
  border-left-width: 3px;
  background: color-mix(in srgb, var(--note-co-example-ink) 8%, transparent);
}
/* 2026-12-14: 例子 is the one level-2 card of a note that draws a frame of its own
   — the reader could not tell a folded example from the prose around it, so the
   whole card takes one light wash of its family colour behind a 4px left bar,
   while its title row keeps the deeper green above. Scoped to .pdfdesk-note, so
   the print page and the artifact pages keep the frameless card the rules above
   give them; this rule only has to state what the note page overrides. */
.pdfdesk-note .pdfdesk-co--example {
  padding: 10px 12px; border: 0; border-left: 4px solid var(--note-co-example-ink);
  border-radius: 8px;
  background: color-mix(in srgb, var(--note-co-example-ink) 8%, transparent);
  --co-pad-y: 10px; --co-pad-x: 12px;
}
/* 2026-12-14 (片 I): the consecutive examples of one section are one card. The
   run shares one wash and one frame — no gap between the cards, no rounding of
   their own, the first holding the top edge and its two corners, the last the
   bottom edge and its two corners — while the 4px family bar runs the whole
   length. The class only ever comes from the projection's exampleGroup, so a
   card outside a run keeps the single card above; a run of one is --only,
   which no rule here matches, and therefore keeps that card too. */
.pdfdesk-note .pdfdesk-co.pdfdesk-example-group--mid,
.pdfdesk-note .pdfdesk-co.pdfdesk-example-group--last {
  margin-top: 0; }
.pdfdesk-note .pdfdesk-co.pdfdesk-example-group--first,
.pdfdesk-note .pdfdesk-co.pdfdesk-example-group--mid,
.pdfdesk-note .pdfdesk-co.pdfdesk-example-group--last {
  border-style: solid; border-width: 0 1px 0 4px;
  border-color: color-mix(in srgb, var(--note-co-example-ink) 28%, transparent);
  border-left: 4px solid var(--note-co-example-ink);
  border-radius: 0;
  background: color-mix(in srgb, var(--note-co-example-ink) 8%, transparent); }
.pdfdesk-note .pdfdesk-co.pdfdesk-example-group--first {
  border-top-width: 1px;
  border-top-left-radius: 8px; border-top-right-radius: 8px; }
.pdfdesk-note .pdfdesk-co.pdfdesk-example-group--last {
  border-bottom-width: 1px;
  border-bottom-left-radius: 8px; border-bottom-right-radius: 8px; }
/* 2026-12-14 (T-103): a generated 按例子的证明 is an answer card at the top level
   of the page, not a proof written inside a 条目, so it keeps the same frame as
   检验理解 and every other note card instead of a bare title row. Only a card
   that carries the walk steps (the pdfdesk-walk box the answer writes) matches;
   a 证明 written inside an example stays frameless. The steps below it keep
   their own dashed boxes untouched. */
.pdfdesk-note .pdfdesk-co--proof:has(> .pdfdesk-walk) {
  padding: 12px; border: 1px solid color-mix(in srgb, var(--note-text) 12%, transparent);
  border-radius: 8px; background: var(--note-co-bg);
  --co-pad-y: 12px; --co-pad-x: 12px; }
.pdfdesk-note .pdfdesk-co--proof:has(> .pdfdesk-walk) > .pdfdesk-co-title {
  font-weight: 550; border-left-width: 1px; border-left-style: dashed; }
/* 2026-12-14 (片 II / T-103): a folded run's first card carries two run marks.
   The caption 「例 1–3 · 第 1–2 页」 is a quiet line under the title — it is a
   sibling before the card's summary, and Chromium lays the summary first, so it
   reads as a caption rather than a header. The one 全部收起 / 全部展开 pill lives
   inside the title row itself, so the way back into a shut run is always on
   screen; its own sentence comes from exampleGroupToggle. */
.pdfdesk-note .pdfdesk-co-grouphead { margin: 0 0 8px; color: var(--note-text-sub);
  font-size: 12px; line-height: 1.6; font-weight: 550; letter-spacing: .02em; }
.pdfdesk-note .pdfdesk-co-grouphead-label { display: block; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* The pill is a word, not a circle: it says what the press does, and both words
   have to fit inside it on one line. It rides the title row's right end in real
   flow, just before the room the card's own circles reserve (86px). */
.pdfdesk-note .pdfdesk-co-title > .pdfdesk-example-group-toggle { position: static;
  flex: none; width: auto; height: 22px; margin: 0 0 0 8px; padding: 0 8px;
  border-radius: 6px; font-size: 12px; font-weight: 550; line-height: 22px;
  white-space: nowrap; }
/* A title row that carries the pill becomes one flex line: the title keeps its
   own wrap, the pill never breaks. Only a run's first (or only) card matches, so
   every other title row keeps the plain block layout. */
.pdfdesk-note .pdfdesk-co--details > .pdfdesk-co-title:has(> .pdfdesk-example-group-toggle) {
  display: flex; align-items: center; }
.pdfdesk-note .pdfdesk-co-title > .pdfdesk-co-title-text { flex: 1 1 auto; min-width: 0; }
.pdfdesk-note .pdfdesk-co--anchor { padding: 0; border: 0; border-radius: 0;
  background: none; height: 0; overflow: hidden; --co-pad-y: 0px; --co-pad-x: 0px; }
/* A 待写 row is a placeholder, not a written card: dashed edge, no wash, and a
   quieter title and body, so it reads as "not written yet" at a glance. Its bar
   keeps a muted shave of the entry's own type colour, so a page of 待写 rows still
   tells 定理 from 定义 from 例 at a glance (2026-12-14). */
.pdfdesk-note .pdfdesk-co--skeleton { padding: 8px 12px;
  border: 1px dashed color-mix(in srgb, var(--note-text) 22%, transparent);
  background: transparent; --co-pad-y: 8px; --co-pad-x: 12px; }
.pdfdesk-note .pdfdesk-co--skeleton > .pdfdesk-co-title { background: transparent;
  border-left-color: color-mix(in srgb, var(--co-ink, var(--note-border-strong)) 70%, var(--note-border-strong));
  color: var(--note-text-sub); font-weight: 550; }
.pdfdesk-note .pdfdesk-co--skeleton > p { color: var(--note-text-sub); }

/* Boxes: the handout's stmt/prf/note/aside fences (04 §4, §8).
   The same frame-less card as a callout — one label line above the body, the
   type on the label row alone — with the same rhythm; colours come from the
   palette above, so the dark theme below only swaps which variable. */
.pdfdesk-doc .pdfdesk-box { margin: 28px 0; padding: 12px 8px 16px; border: 0; border-radius: 0;
  background: transparent; break-inside: avoid; page-break-inside: avoid; position: relative; }
.pdfdesk-doc .pdfdesk-box-label { display: block; margin: 0 0 8px; padding: 1px 8px;
  border-radius: 3px; border-left: 3px solid var(--note-co-edge);
  background: color-mix(in srgb, currentColor 8%, var(--note-co-bg));
  font-weight: 650; font-size: 12px; line-height: 1.5; letter-spacing: .04em;
  color: var(--note-co-title); }
/* The label row keeps its right end free for the action button below. */
.pdfdesk-doc .pdfdesk-box > .pdfdesk-box-label { padding-right: 32px; }
/* An exercise box carries the three 拆解 buttons and 在笔记中查看, so its label
   needs the whole row. The group is anchored 12px from the box's right edge and
   is 4 x 44px + 3 x 4px = 188px wide, so the label has to clear 200px — plus an
   8px gap before the first button. 2026-12-14: the reserve used to be a flat
   184px, 16px short of the group (4 x 44 + 3 x 4 = 188, plus the 12px inset =
   200), and the difficulty stars — parked at the row's right end by the stars
   rule below — slid underneath 同逻辑: the fifth star was covered. 208 is that
   sum plus an 8px breath; a fifth button would make it 256. */
.pdfdesk-doc .pdfdesk-box:has(> .pdfdesk-act-group) > .pdfdesk-box-label { padding-right: 208px; }
/* A 题干 or 证明 box on an HTML product page folds from its label row: the label
   is the summary and the body the fold. The 题干 starts open, the 证明 folded;
   the print page and every other box keep the plain div, so these rules never
   match there. The action group stays outside the summary, so a button press
   never toggles the fold. */
.pdfdesk-doc details.pdfdesk-box-fold > .pdfdesk-box-label { cursor: pointer; list-style: none; }
.pdfdesk-doc details.pdfdesk-box-fold > .pdfdesk-box-label::-webkit-details-marker { display: none; }
.pdfdesk-doc details.pdfdesk-box-fold > .pdfdesk-box-label::before { content: "▸"; display: inline-block; margin-right: .4em; transition: transform .15s ease; }
.pdfdesk-doc details.pdfdesk-box-fold[open] > .pdfdesk-box-label::before { transform: rotate(90deg); }
/* The in-page action of an addressed box or card: a 15px stroke icon in a 30px
   circle. The circle is a 6% wash of the text colour and no border — the cards
   are frameless, so a button that drew a frame would read as a second card;
   hovering doubles the wash and the keyboard ring is the link colour. Every
   colour is a palette variable or a color-mix of one, so the dark theme below
   retints it without its own rule. */
.pdfdesk-doc .pdfdesk-act { position: absolute; top: 9px; right: 12px; display: inline-flex; align-items: center;
  justify-content: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 50%;
  background: color-mix(in srgb, var(--note-text) 6%, transparent); color: var(--note-co-title);
  font: inherit; line-height: 1; cursor: pointer; }
.pdfdesk-doc .pdfdesk-act:hover { background: color-mix(in srgb, var(--note-text) 12%, transparent); }
.pdfdesk-doc .pdfdesk-act:focus-visible { outline: 2px solid var(--note-link); outline-offset: 1px; }
.pdfdesk-doc .pdfdesk-act > svg { display: block; width: 15px; height: 15px; }
/* The three 拆解 buttons of an exercise box: one equal-width, equally spaced row
   of words, anchored where the single circle sits. They are three parallel modes
   — no picture tells them apart — so they keep a word's 22px box and 6px radius
   on the circles' own wash, and the row centers them on that line. */
.pdfdesk-doc .pdfdesk-act-group { position: absolute; top: 9px; right: 12px; display: inline-flex;
  align-items: center; gap: 4px; }
.pdfdesk-doc .pdfdesk-act-group > .pdfdesk-act { position: static; width: 44px; height: 22px; padding: 0 4px;
  border-radius: 6px; font-size: 12px; white-space: nowrap; }
/* 生成本节: one 22px circle at the right end of a section heading's own line.
   It is inline in the heading, never absolute, so it cannot cover the title. */
.pdfdesk-doc .pdfdesk-sec-act { display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; margin-left: 8px; padding: 0; border: 0; border-radius: 50%;
  background: color-mix(in srgb, var(--note-text) 6%, transparent); color: var(--note-text-sub);
  font: inherit; line-height: 1; vertical-align: middle; cursor: pointer; opacity: .72; }
.pdfdesk-doc .pdfdesk-sec-act:hover { opacity: 1;
  background: color-mix(in srgb, var(--note-text) 12%, transparent); color: var(--note-co-title); }
.pdfdesk-doc .pdfdesk-sec-act:focus-visible { outline: 2px solid var(--note-link); outline-offset: 1px; }
.pdfdesk-doc .pdfdesk-sec-act > svg { display: block; width: 15px; height: 15px; }
/* A note 条目 carries two circles (按例子的证明 / 生成习题) inside the title row
   itself: a 22px circle in a row that is 24px tall, so the pair rides the row
   instead of hanging over its edge. The row is the card's first line, so the
   pair is pinned to the card's own padding — 1px below the row's top edge and
   4px in from its right end — and no card kind has to restate the position. */
.pdfdesk-doc .pdfdesk-co > .pdfdesk-act-group,
.pdfdesk-doc .pdfdesk-co > .pdfdesk-act-block {
  top: calc(var(--co-pad-y) + 1px); right: calc(var(--co-pad-x) + 4px); }
.pdfdesk-doc .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act { width: 22px; height: 22px; padding: 0;
  border-radius: 50%; }
/* The title row that hosts a circle grows to 24px: its own line box is 23.1px,
   and 1px of air above and below the 22px circle needs 24px. */
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-group) > .pdfdesk-co-title,
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act) > .pdfdesk-co-title { min-height: 24px; }
/* The title's right end is what the buttons take: a 4px gap at the row's end,
   the buttons, and an 8px gap before the text — 34px for the hide control, 60px
   for the pair (2 x 22px plus their 4px gap), 86px for both. */
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act) > .pdfdesk-co-title { padding-right: 34px; }
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-group) > .pdfdesk-co-title { padding-right: 60px; }
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group) > .pdfdesk-co-title {
  padding-right: 86px; }
/* The 隐藏/恢复 control of one note block is the same 22px circle at the same
   row end. A skeleton row carries both, so there the pair moves left by that
   control and its 4px gap: 4 + 22 + 4 = 30px. */
.pdfdesk-doc .pdfdesk-co > .pdfdesk-act-block { width: 22px; height: 22px; padding: 0; }
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-block) > .pdfdesk-act-group {
  right: calc(var(--co-pad-x) + 30px); }
/* 2026-12-14 (片 I): an example run's own circle sits just left of the entry's
   controls, so those keep the exact seat they have on every other card: the pair
   is 4px in from the row's right end, the block eye keeps the last seat, and the
   run's circle follows them — at 56px past the pair, at 82px past the pair and
   that eye. The first card's title reserves the whole row; paper drops every
   button and the print reset below wins those reserves back. */
.pdfdesk-note .pdfdesk-co > .pdfdesk-act-group.pdfdesk-example-group-act {
  right: calc(var(--co-pad-x) + 4px); }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act)) > .pdfdesk-act-group.pdfdesk-example-group-act {
  right: calc(var(--co-pad-x) + 56px); }
/* The 82px seat is the one a card with BOTH the pair and the eye needs, and its
   0,6,0 sibling above (the pair alone) used to win the cascade: the run's
   circle then landed at 56px — inside the pair's own 30..78px span — and the
   first card lost its eye to the overlap. Naming the pair in this selector as
   well lifts it to 0,7,0, so the card that carries both keeps the far seat. */
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act)) > .pdfdesk-act-group.pdfdesk-example-group-act {
  right: calc(var(--co-pad-x) + 82px); }
/* The seat follows the entry group's own width: each extra 22px circle and its
   4px gap moves the run control 26px further left, so it never lands on the
   reload circle or a companion's (56 -> 82 -> 108 -> 134 -> 160 without the
   eye, 82 -> 108 -> 134 -> 160 -> 186 with it). */
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(3)) > .pdfdesk-act-group.pdfdesk-example-group-act {
  right: calc(var(--co-pad-x) + 82px); }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(3)) > .pdfdesk-act-group.pdfdesk-example-group-act {
  right: calc(var(--co-pad-x) + 108px); }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(4)) > .pdfdesk-act-group.pdfdesk-example-group-act {
  right: calc(var(--co-pad-x) + 108px); }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(4)) > .pdfdesk-act-group.pdfdesk-example-group-act {
  right: calc(var(--co-pad-x) + 134px); }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(5)) > .pdfdesk-act-group.pdfdesk-example-group-act {
  right: calc(var(--co-pad-x) + 134px); }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(5)) > .pdfdesk-act-group.pdfdesk-example-group-act {
  right: calc(var(--co-pad-x) + 160px); }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(6)) > .pdfdesk-act-group.pdfdesk-example-group-act {
  right: calc(var(--co-pad-x) + 160px); }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(6)) > .pdfdesk-act-group.pdfdesk-example-group-act {
  right: calc(var(--co-pad-x) + 186px); }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act) > .pdfdesk-co-title {
  padding-right: 86px; }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act):has(> .pdfdesk-act-block) > .pdfdesk-co-title {
  padding-right: 112px; }
/* A companion may add a third (or fourth, fifth) entry action, and the reload
   circle is the entry group's last seat. Each extra 22px circle and its 4px gap
   needs 26px more reserve on the title row: 3 circles take 86px, 4 take 112px,
   5 take 138px and 6 take 164px (8 + 26 x N read from the row's right end).
   The original two-button rules above stay untouched for every page without an
   extra circle. */
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-group > .pdfdesk-act:nth-child(3)) > .pdfdesk-co-title {
  padding-right: 86px; }
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group > .pdfdesk-act:nth-child(3)) > .pdfdesk-co-title {
  padding-right: 112px; }
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-group > .pdfdesk-act:nth-child(4)) > .pdfdesk-co-title {
  padding-right: 112px; }
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group > .pdfdesk-act:nth-child(4)) > .pdfdesk-co-title {
  padding-right: 138px; }
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-group > .pdfdesk-act:nth-child(5)) > .pdfdesk-co-title {
  padding-right: 138px; }
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group > .pdfdesk-act:nth-child(5)) > .pdfdesk-co-title {
  padding-right: 164px; }
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-group > .pdfdesk-act:nth-child(6)) > .pdfdesk-co-title {
  padding-right: 164px; }
.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group > .pdfdesk-act:nth-child(6)) > .pdfdesk-co-title {
  padding-right: 190px; }
/* An unfolded example run draws its whole-run eye just left of the entry
   circles, so the first card's title reserves the same one extra circle: the
   run eye plus 3 / 4 / 5 / 6 entry circles takes 112 / 138 / 164 / 190px
   (138 / 164 / 190 / 216px with the block eye too). */
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(3)) > .pdfdesk-co-title {
  padding-right: 112px; }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act):has(> .pdfdesk-act-block):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(3)) > .pdfdesk-co-title {
  padding-right: 138px; }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(4)) > .pdfdesk-co-title {
  padding-right: 138px; }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act):has(> .pdfdesk-act-block):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(4)) > .pdfdesk-co-title {
  padding-right: 164px; }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(5)) > .pdfdesk-co-title {
  padding-right: 164px; }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act):has(> .pdfdesk-act-block):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(5)) > .pdfdesk-co-title {
  padding-right: 190px; }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(6)) > .pdfdesk-co-title {
  padding-right: 190px; }
.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act):has(> .pdfdesk-act-block):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(6)) > .pdfdesk-co-title {
  padding-right: 216px; }
/* 重载 (2026-12-15) is the same 22px circle as the other card actions — the
   ring arrow says "once more" — and the whole sentence lives in title/aria-label.
   A busy press keeps the icon in place, takes the disabled wash and turns it
   until the pane re-reads the page; reduced motion stops the turn. */
.pdfdesk-doc .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act.pdfdesk-act-reload:disabled {
  opacity: .62; cursor: default; }
.pdfdesk-doc .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act.pdfdesk-act-reload:disabled:hover {
  background: color-mix(in srgb, var(--note-text) 6%, transparent); }
.pdfdesk-doc .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act.pdfdesk-act-reload[data-pdfdesk-busy="true"] > svg {
  animation: pdfdesk-reload-turn .9s linear infinite; transform-origin: center; }
@keyframes pdfdesk-reload-turn { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .pdfdesk-doc .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act.pdfdesk-act-reload[data-pdfdesk-busy="true"] > svg {
    animation: none; }
}
/* The reading shell moves the entry actions into .pdfdesk-card-actions; keep
   the busy ring visible for that footer too (2026-12-17). */
.pdfdesk-doc .pdfdesk-co > .pdfdesk-card-actions .pdfdesk-act.pdfdesk-act-reload:disabled {
  opacity: .62; cursor: default; }
.pdfdesk-doc .pdfdesk-co > .pdfdesk-card-actions .pdfdesk-act.pdfdesk-act-reload[data-pdfdesk-busy="true"] > svg {
  animation: pdfdesk-reload-turn .9s linear infinite; transform-origin: center; }
@media (prefers-reduced-motion: reduce) {
  .pdfdesk-doc .pdfdesk-co > .pdfdesk-card-actions .pdfdesk-act.pdfdesk-act-reload[data-pdfdesk-busy="true"] > svg {
    animation: none; }
}
/* Companion-owned page actions are ordinary text buttons at the top of a note
   page; they use the same bridge contract as every other in-page action. */
.pdfdesk-doc .pdfdesk-ext-bar { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin: 0 0 12px; }
.pdfdesk-doc .pdfdesk-ext-btn { display: inline-flex; align-items: center; min-height: 28px; padding: 4px 12px;
  border: 1px solid var(--note-border, currentColor); border-radius: 7px; background: transparent;
  color: var(--note-text); font: inherit; font-size: 13px; line-height: 1.4; cursor: pointer; }
.pdfdesk-doc .pdfdesk-ext-btn:hover { background: color-mix(in srgb, var(--note-text) 7%, transparent); }
.pdfdesk-doc .pdfdesk-ext-btn:focus-visible { outline: 2px solid var(--note-link); outline-offset: 1px; }
.pdfdesk-doc .pdfdesk-co--figure > .pdfdesk-image { display: block; max-width: 100%; height: auto; margin: 4px auto 8px; }
/* A hidden block stays in the full view — the reader hid it, not deleted it —
   so it keeps its content and only its type and body go quiet. The card has no
   frame to dim, so the title row's bar turns dashed; its control is left at
   full strength: that is the way back. */
.pdfdesk-doc .pdfdesk-co.pdfdesk-hidden > .pdfdesk-co-title { border-left-style: dashed; }
.pdfdesk-doc .pdfdesk-co.pdfdesk-hidden > :not(.pdfdesk-act):not(.pdfdesk-act-group) { opacity: .55; }
/* A linked exercise card is one click through to that product. */
.pdfdesk-doc .pdfdesk-co[data-pdfdesk-link] { cursor: pointer; }
/* 2026-12-15: a companion illustration's figure card opens the illustration
   workbench at its figure wherever the card is clicked (its image and title
   included); the title-row open button is the keyboard way in. */
.pdfdesk-doc .pdfdesk-co[data-pdfdesk-figure] { cursor: pointer; }
/* 重新识别: the one page action of a page with no address space at all (the note
   page that explains why nothing can be generated yet). One text button on its
   own line, quiet until hovered; hidden when printing, like the section one. */
.pdfdesk-doc .pdfdesk-page-act { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0 4px; }
.pdfdesk-doc .pdfdesk-page-act-btn { display: inline-flex; align-items: center; gap: 6px;
  padding: 6px 14px; border: 1px solid var(--note-border, color-mix(in srgb, var(--note-text) 16%, transparent));
  border-radius: 8px; background: color-mix(in srgb, var(--note-text) 4%, transparent);
  color: var(--note-text); font: inherit; font-size: 13px; line-height: 1.4; cursor: pointer; }
.pdfdesk-doc .pdfdesk-page-act-btn:hover { background: color-mix(in srgb, var(--note-text) 10%, transparent); }
.pdfdesk-doc .pdfdesk-page-act-btn:focus-visible { outline: 2px solid var(--note-link); outline-offset: 2px; }
/* One press, one OCR bill: the button greys out until the page is re-read. */
.pdfdesk-doc .pdfdesk-page-act-btn[disabled],
.pdfdesk-doc .pdfdesk-page-act-btn[data-pdfdesk-busy="true"] { opacity: .5; cursor: default; }
.pdfdesk-doc .pdfdesk-page-act-btn[disabled]:hover { background: color-mix(in srgb, var(--note-text) 4%, transparent); }
/* 检验理解 (2026-12-14, slice E): the quiz panel inside a note card. The panel is
   the same 1px edge and 8px corner as every other framed block; the questions are
   plain radio rows, and the answer key is a quiet 8px inset that the page script
   opens on submit (and for the print pass, so paper always carries the answers). */
.pdfdesk-doc .pdfdesk-quiz { margin: 12px 0; padding: 12px; border: 1px solid var(--note-border);
  border-radius: 8px; }
.pdfdesk-doc .pdfdesk-quiz-q { margin: 0 0 10px; }
.pdfdesk-doc .pdfdesk-quiz-q:last-of-type { margin-bottom: 0; }
.pdfdesk-doc .pdfdesk-quiz-stem { margin: 0 0 6px; font-weight: 550; }
.pdfdesk-doc .pdfdesk-quiz-no { margin-right: .35em; font-weight: 650; color: var(--note-text-sub); }
.pdfdesk-doc .pdfdesk-quiz-opt { display: block; position: relative; padding: 2px 0 2px 24px;
  cursor: pointer; }
.pdfdesk-doc .pdfdesk-quiz-opt > input { position: absolute; left: 0; top: 5px; margin: 0; }
.pdfdesk-doc .pdfdesk-quiz-opt[data-correct="1"] { color: var(--note-quiz-right); font-weight: 550; }
.pdfdesk-doc .pdfdesk-quiz-opt[data-wrong="1"] { color: var(--note-quiz-wrong); font-weight: 550; }
.pdfdesk-doc .pdfdesk-quiz-submit { margin-top: 12px; padding: 6px 14px; border: 1px solid var(--note-border);
  border-radius: 8px; background: color-mix(in srgb, var(--note-text) 4%, transparent);
  color: var(--note-text); font: inherit; font-size: 13px; line-height: 1.4; cursor: pointer; }
.pdfdesk-doc .pdfdesk-quiz-submit:hover { background: color-mix(in srgb, var(--note-text) 10%, transparent); }
.pdfdesk-doc .pdfdesk-quiz-submit:focus-visible { outline: 2px solid var(--note-link); outline-offset: 2px; }
/* One answer is one press: until every question is answered the button is off. */
.pdfdesk-doc .pdfdesk-quiz-submit[disabled] { opacity: .5; cursor: default; }
.pdfdesk-doc .pdfdesk-quiz-submit[disabled]:hover { background: color-mix(in srgb, var(--note-text) 4%, transparent); }
.pdfdesk-doc .pdfdesk-quiz-key { margin-top: 8px; padding: 8px 10px; border-radius: 6px;
  background: var(--note-pre-bg); font-size: 13px; line-height: 1.6; }
.pdfdesk-doc .pdfdesk-quiz-key > p { margin: 0 0 4px; }
.pdfdesk-doc .pdfdesk-quiz-key > p:last-child { margin-bottom: 0; }
/* 按例子的证明 (2026-12-14, slice H): a walk block's numbered steps. Each step is one
   dashed fold with the shared ▸ marker; the first is open, so the block reads as
   a short proof at a glance, and the rest stay one click away. Every step is a
   plain details, so the fixed print helper opens them all for the print pass and
   no walk-only script has to ship. */
.pdfdesk-doc .pdfdesk-walk { margin: 12px 0; }
.pdfdesk-doc .pdfdesk-walk-step { margin: 6px 0; padding: 8px 12px;
  border: 1px dashed var(--note-border-strong); border-radius: 6px;
  break-inside: avoid; page-break-inside: avoid; }
.pdfdesk-doc .pdfdesk-walk-title { font-weight: 600; cursor: pointer; list-style: none;
  color: var(--note-co-title); }
.pdfdesk-doc .pdfdesk-walk-title::-webkit-details-marker { display: none; }
.pdfdesk-doc .pdfdesk-walk-title::before { content: "▸"; display: inline-block;
  margin-right: .4em; transition: transform .15s ease; }
.pdfdesk-doc .pdfdesk-walk-step[open] > .pdfdesk-walk-title::before { transform: rotate(90deg); }
.pdfdesk-doc .pdfdesk-walk-body { margin-top: 8px; }
.pdfdesk-doc .pdfdesk-box-body > :first-child { margin-top: 0; }
.pdfdesk-doc .pdfdesk-box-body > :last-child { margin-bottom: 0; }
.pdfdesk-doc .pdfdesk-box-body > p { margin: 8px 0; }
.pdfdesk-doc .pdfdesk-box-stmt > .pdfdesk-box-label,
.pdfdesk-doc .pdfdesk-box-proof > .pdfdesk-box-label {
  /* 2026-12-14 (T-119): the exercise page's 题干 / 证明 title strips wear the
     exercise family ink (ochre), like the note page's exercise card. Only the
     strip is coloured: the statement and the proof stay outside any frame. */
  color: var(--note-co-exercise-ink);
  border-left-color: currentColor; }
/* Level 2: the 证明 fence is a derivation, not a statement. */
.pdfdesk-doc .pdfdesk-box-proof > .pdfdesk-box-label { font-weight: 600; border-left-width: 2px; }

/* Folded answers/hints */
.pdfdesk-doc .pdfdesk-co--details { padding-top: .5em; --co-pad-y: .5em; }
.pdfdesk-doc .pdfdesk-co--details > .pdfdesk-co-title { position: relative; cursor: pointer; list-style: none; }
.pdfdesk-doc .pdfdesk-co--details > .pdfdesk-co-title::-webkit-details-marker { display: none; }
.pdfdesk-doc .pdfdesk-co--details > .pdfdesk-co-title::before { content: "▸"; display: inline-block;
  margin-right: .4em; transition: transform .15s ease; }
.pdfdesk-doc .pdfdesk-co--details[open] > .pdfdesk-co-title::before { transform: rotate(90deg); }
/* 2026-12-14: a generated answer is folded, so its 重新生成 and 隐藏/恢复 circles
   live inside the summary's title row and must stay visible while it is closed.
   They ride the line (float to its right end) instead of the card's corner. */
.pdfdesk-doc .pdfdesk-co-title > .pdfdesk-act-group-inline {
  position: static; float: right; margin-left: 8px; }
.pdfdesk-doc .pdfdesk-co--details > .pdfdesk-co-title > .pdfdesk-act-group-inline > .pdfdesk-act {
  width: 22px; height: 22px; padding: 0; }

/* Exercise cards: real handouts lead with a bold 题./解./证明, not a callout. */
.pdfdesk-doc .pdfdesk-ex { margin: 28px 0; padding: 12px 8px; border: 0; border-radius: 0;
  background: transparent; }
/* A stem has no title row of its own (its bold 题. lead is the paragraph), so
   the card's own left bar is what still says "this is one problem". The bar
   eats 3px of the inset, so the padding gives 5px back: the stem text keeps the
   same 8px left edge as every other card's body. */
.pdfdesk-doc .pdfdesk-ex--stem { border-left: 3px solid var(--note-co-edge); padding-left: 5px; }
.pdfdesk-doc .pdfdesk-ex--stem > p { margin: 8px 0; }
.pdfdesk-doc .pdfdesk-ex--sol { padding-top: 12px; }
/* Level 3: the 解 fold is a Q&A card — a 550 title and a thin dashed bar. */
.pdfdesk-doc .pdfdesk-ex--sol > .pdfdesk-ex-title { font-weight: 550; border-left-width: 1px;
  border-left-style: dashed; color: color-mix(in srgb, var(--note-accent-ink) 55%, var(--note-text));
  border-left-color: currentColor; }
.pdfdesk-doc .pdfdesk-ex-body { margin: 8px 0; }
.pdfdesk-doc .pdfdesk-ex-body:last-child { margin-bottom: 0; }

@media print {
  html, body { background: #fff; }
  body { font-size: 11.5pt; line-height: 1.5; }
  .pdfdesk-doc { width: auto; max-width: none; padding: 0; }
  .pdfdesk-doc h1 { font-size: 1.55em; }
  .pdfdesk-doc h2 { font-size: 1.25em; }
  .pdfdesk-doc h3 { font-size: 1.1em; }
  .pdfdesk-doc h4, .pdfdesk-doc h5, .pdfdesk-doc h6 { font-size: 1em; }
  .pdfdesk-doc p { margin: 0 0 .8em; }
  .pdfdesk-doc h1, .pdfdesk-doc h2, .pdfdesk-doc h3, .pdfdesk-doc h4 { break-after: avoid; page-break-after: avoid; }
  .pdfdesk-doc .pdfdesk-toc { break-inside: avoid; page-break-inside: avoid; border: 0; border-bottom: 1px solid var(--note-border-strong);
    border-radius: 0; padding: 0 0 8pt; background: #fff; font-size: 10pt; }
  .pdfdesk-doc .pdfdesk-toc > .pdfdesk-toc-title { font-size: 10pt; }
  .pdfdesk-doc .pdfdesk-toc > .pdfdesk-toc-title::before { content: none; }
  .pdfdesk-doc .pdfdesk-co--details > .pdfdesk-co-title::before { content: none; }
  .pdfdesk-doc details.pdfdesk-box-fold > summary::before { content: none; }
  /* Paper needs an edge again: the screen cards are frameless, so a printed
     page gets the 1px line back (solid — a dashed edge prints as a broken
     hairline; the faint mix is the same one the screen frame used). A card that
     drew no frame of its own on screen — the level-2 proof inside a card — keeps
     drawing none, so paper does not nest a second rectangle. */
  .pdfdesk-doc .pdfdesk-co { break-inside: avoid; page-break-inside: avoid;
    border: 1px solid color-mix(in srgb, var(--note-text) 13%, transparent); }
  .pdfdesk-doc .pdfdesk-box { break-inside: avoid; page-break-inside: avoid;
    border: 1px solid color-mix(in srgb, var(--note-text) 13%, transparent); }
  .pdfdesk-doc .pdfdesk-ex { border: 1px solid color-mix(in srgb, var(--note-text) 13%, transparent); }
  .pdfdesk-doc .pdfdesk-co--example, .pdfdesk-doc .pdfdesk-co--proof,
  .pdfdesk-doc .pdfdesk-co--stmt, .pdfdesk-doc .pdfdesk-co--solution { border: 0; }
  /* The stem's own left bar is replaced by the frame above, so its 5px
     compensation goes back to the plain 8px inset every card has on paper. */
  .pdfdesk-doc .pdfdesk-ex--stem { padding-left: 8px; }
  .pdfdesk-doc .pdfdesk-co > .pdfdesk-co-title,
  .pdfdesk-doc .pdfdesk-box > .pdfdesk-box-label { border-left-style: solid; }
  .pdfdesk-doc .pdfdesk-act { display: none; }
  .pdfdesk-doc .pdfdesk-act-group { display: none; }
  .pdfdesk-doc .pdfdesk-sec-act { display: none; }
  .pdfdesk-doc .pdfdesk-page-act { display: none; }
  .pdfdesk-doc .pdfdesk-ext-bar { display: none; }
  /* A card's 「跳到这条回答」 is a screen affordance: paper drops its row. */
  .pdfdesk-doc .pdfdesk-co-chat-row { display: none; }
  /* T-20261218-37: paper keeps the reflections themselves and drops every seam,
     edit/delete control and editor overlay. */
  .pdfdesk-doc .pdfdesk-reflection-seam { display: none !important; }
  .pdfdesk-doc .pdfdesk-reflection-actions { display: none !important; }
  .pdfdesk-reflection-editor { display: none !important; }
  /* The note page's cards keep their edge on paper but lose the screen wash;
     a 待写 row prints as a solid hairline, because a dashed edge breaks up. */
  .pdfdesk-note .pdfdesk-co:not(.pdfdesk-co--anchor):not(.pdfdesk-co--example):not(.pdfdesk-co--proof):not(.pdfdesk-co--stmt):not(.pdfdesk-co--solution) {
    background: transparent; }
  .pdfdesk-note .pdfdesk-co--skeleton { border-style: solid; }
  /* A dashed hairline breaks up on paper: a walk step prints as a solid edge. */
  .pdfdesk-doc .pdfdesk-walk-step { border-style: solid; }
  .pdfdesk-doc .pdfdesk-walk-title::before { content: none; }
  /* Paper carries no buttons, so the title row takes its right end back: the
     34/60/86 reserves of the screen rules collapse to the row's own 8px inset.
     A media query adds no specificity, so the reset repeats the reserve
     selectors instead of naming the title alone — otherwise they would win. */
  .pdfdesk-doc .pdfdesk-co > .pdfdesk-co-title,
  .pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act) > .pdfdesk-co-title,
  .pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-group) > .pdfdesk-co-title,
  .pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group) > .pdfdesk-co-title {
    padding-right: 8px; }
  /* The reload reserve, and every extra circle a companion or an example run
     adds, lifts those selectors above the reset above. Paper still takes the
     row's whole right end back here — whatever the number of circles. */
  .pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-group > .pdfdesk-act-reload) > .pdfdesk-co-title,
  .pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group > .pdfdesk-act-reload) > .pdfdesk-co-title {
    padding-right: 8px !important; }
  .pdfdesk-doc .pdfdesk-co > .pdfdesk-co-title { padding-right: 8px !important; }
  .pdfdesk-doc .pdfdesk-ex--stem { break-inside: avoid; page-break-inside: avoid; }
  .pdfdesk-doc .pdfdesk-ex--sol { break-inside: auto; page-break-inside: auto; }
  .pdfdesk-doc pre { font-size: 9.5pt; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; overflow: visible; }
  .pdfdesk-doc table { font-size: 9.5pt; }
  .pdfdesk-doc a, .pdfdesk-doc .pdfdesk-toc-list a { color: inherit; text-decoration: none; }
  .pdfdesk-doc a[href]::after, .pdfdesk-doc .pdfdesk-toc-list a[href]::after { content: ""; }
  .pdfdesk-doc .pdfdesk-toc > .pdfdesk-toc-title { cursor: default; }
}

/* Dark palette: the client stamps data-theme on a note document before it
   becomes an iframe's srcDoc. Every dark declaration stays under @media
   screen; a printed note keeps the light :root palette on white paper. */
@media screen {
  html[data-theme="dark"] {
    color-scheme: dark;
    --note-bg: #151517;
    --note-text: #f9fafb;
    --note-text-sub: #cfd3d6;
    --note-heading: #fff;
    --note-border: rgba(255, 255, 255, .12);
    --note-border-strong: rgba(255, 255, 255, .16);
    --note-link: #60a5fa;
    --note-accent-ink: #93c5fd;
    --note-quote-text: #adb2b8;
    --note-code-bg: #2c2c2e;
    --note-pre-bg: #1e1f21;
    --note-table-head-bg: #232324;
    --note-zebra-bg: #1a1b1d;
    --note-toc-bg: #1b1c1f;
    --note-highlight: #5a4a12;
    --note-formula-source-bg: #2a2214;
    --note-formula-source-text: #f0b35a;
    --note-missing-bg: #232324;
    --note-missing-text: #adb2b8;
    --note-caption: #d9b06a;
    --note-co-bg: #232324;
    --note-co-edge: rgba(255, 255, 255, .16);
    --note-co-title: #e5e7eb;
    --note-co-blue: #60a5fa;
    --note-co-blue-ink: #93c5fd;
    --note-co-green: #4ade80;
    --note-co-green-ink: #86efac;
    --note-co-example-ink: #86efac;
    --note-co-exercise-ink: #e0a08c;
    --note-co-orange: #fb923c;
    --note-co-orange-ink: #fdba74;
    --note-co-amber: #fbbf24;
    --note-co-amber-ink: #fcd34d;
    --note-co-purple: #a78bfa;
    --note-co-purple-ink: #c4b5fd;
    --note-co-red: #f87171;
    --note-co-red-ink: #fca5a5;
    --note-co-gray: #9ca3af;
    --note-co-gray-ink: #d1d5db;
    --note-quiz-wrong: var(--note-co-red-ink);
  }
  /* Type in the dark palette: the title row keeps the family's ink and a 10%
     wash of it; every card body stays transparent, as on screen. */
  html[data-theme="dark"] .pdfdesk-co--theorem > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--lemma > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--corollary > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--proposition > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--axiom > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--exercise > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--formula > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--chapter > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--proof > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--stmt > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--solution > .pdfdesk-co-title {
    --co-ink: var(--note-co-blue-ink);
    color: var(--co-ink);
    background: color-mix(in srgb, var(--note-co-blue) 10%, var(--note-co-bg));
  }
  /* 2026-12-14: on the note page a 习题 row wears the 赭红 ink of its own family
     instead of the blue one the artifact pages keep (the group above). The rule
     repeats the palette's wash because that group sets it explicitly. */
  html[data-theme="dark"] .pdfdesk-note .pdfdesk-co--exercise > .pdfdesk-co-title {
    --co-ink: var(--note-co-exercise-ink);
    color: var(--co-ink);
    background: color-mix(in srgb, var(--note-co-exercise-ink) 10%, var(--note-co-bg));
  }
  html[data-theme="dark"] .pdfdesk-co--answer > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--example > .pdfdesk-co-title {
    --co-ink: var(--note-co-green-ink);
    color: var(--co-ink);
    background: color-mix(in srgb, var(--note-co-green) 10%, var(--note-co-bg));
  }
  html[data-theme="dark"] .pdfdesk-co--scene > .pdfdesk-co-title {
    --co-ink: var(--note-co-orange-ink);
    color: var(--co-ink);
    background: color-mix(in srgb, var(--note-co-orange) 10%, var(--note-co-bg));
  }
  html[data-theme="dark"] .pdfdesk-co--note > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--hint > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--gap > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--remark > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--aside > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--source > .pdfdesk-co-title,
  html[data-theme="dark"] .pdfdesk-co--unknown > .pdfdesk-co-title {
    --co-ink: var(--note-co-amber-ink);
    color: var(--co-ink);
    background: color-mix(in srgb, var(--note-co-amber) 10%, var(--note-co-bg));
  }
  html[data-theme="dark"] .pdfdesk-co--question > .pdfdesk-co-title {
    --co-ink: var(--note-co-purple-ink);
    color: var(--co-ink);
    background: color-mix(in srgb, var(--note-co-purple) 10%, var(--note-co-bg));
  }
  html[data-theme="dark"] .pdfdesk-co--important > .pdfdesk-co-title {
    --co-ink: var(--note-co-red-ink);
    color: var(--co-ink);
    background: color-mix(in srgb, var(--note-co-red) 10%, var(--note-co-bg));
  }
  html[data-theme="dark"] .pdfdesk-co--definition > .pdfdesk-co-title {
    --co-ink: var(--note-co-gray-ink);
    color: var(--co-ink);
    background: color-mix(in srgb, var(--note-co-gray) 10%, var(--note-co-bg));
  }
  html[data-theme="dark"] .pdfdesk-ex--sol > .pdfdesk-ex-title {
    color: var(--note-co-blue-ink);
    background: color-mix(in srgb, var(--note-co-blue) 10%, var(--note-co-bg));
  }
  html[data-theme="dark"] .pdfdesk-box > .pdfdesk-box-label {
    color: var(--note-co-blue-ink);
    background: color-mix(in srgb, var(--note-co-blue) 10%, var(--note-co-bg));
  }
  /* 2026-12-14 (T-119): the two exercise title strips keep the ochre family ink
     in dark mode too (after the blue box rule so they win). */
  html[data-theme="dark"] .pdfdesk-box-stmt > .pdfdesk-box-label,
  html[data-theme="dark"] .pdfdesk-box-proof > .pdfdesk-box-label {
    color: var(--note-co-exercise-ink);
    background: color-mix(in srgb, var(--note-co-exercise-ink) 10%, var(--note-co-bg));
  }
}

/* 2026-12-14: a 习题 group row is the exercise slot's own family, so it takes the
   same quiet frame as a generated 按例子的证明 — a 12px inset, a 1px edge and an
   8px corner — with the family ink on its title and on a 4px left bar, so the row
   reads as 习题 and not as another 证明. Screen only (the block sits after the
   dark palette's, so the dark title rule above still wins on that theme): paper
   keeps the plain note frame every card prints with, and an artifact page never
   matches this selector at all. */
@media screen {
  .pdfdesk-note .pdfdesk-co--exercise {
    padding: 12px; border: 1px solid color-mix(in srgb, var(--note-text) 12%, transparent);
    border-left: 4px solid var(--note-co-exercise-ink);
    border-radius: 8px; background: var(--note-co-bg);
    --co-pad-y: 12px; --co-pad-x: 12px; }
  .pdfdesk-note .pdfdesk-co--exercise > .pdfdesk-co-title {
    font-weight: 550; border-left-width: 1px; border-left-style: dashed;
    --co-ink: var(--note-co-exercise-ink);
    color: var(--co-ink); border-left-color: var(--co-ink); }
}

/* Print, last so it wins over the screen rules above: paper carries no buttons,
   and it does carry the answers. The key prints even when the page script never
   ran, because a print pass may skip beforeprint altogether. */
@media print {
  .pdfdesk-doc .pdfdesk-quiz-submit { display: none; }
  .pdfdesk-doc .pdfdesk-quiz-key[hidden] { display: block; }
}`

/**
 * The break-down region's own rules (S4).
 *
 * Shipped only into a document that actually renders one (the same way the
 * KaTeX stylesheet is), so a page without a break-down keeps exactly the
 * stylesheet it had before. The fold reuses the callout's ▸ marker; the three
 * buttons reuse the box row and are anchored to the fold's own line, because
 * the row sits outside every card.
 */
const SCAFFOLD_CSS = `/* Exercise 拆解 (S4): one collapsed row under the problem it breaks down. */
.pdfdesk-doc .pdfdesk-scaffold { margin: 1em 0; padding: 10px 14px; border: 1px solid var(--note-border);
  border-radius: 6px; }
.pdfdesk-doc .pdfdesk-scaffold-head { position: relative; display: flex; align-items: flex-start; }
.pdfdesk-doc .pdfdesk-scaffold-fold { flex: 1 1 auto; min-width: 0; }
.pdfdesk-doc .pdfdesk-scaffold-fold > summary { cursor: pointer; list-style: none; font-weight: 650;
  font-size: 14px; line-height: 1.5; color: var(--note-accent-ink); padding-right: 182px; }
.pdfdesk-doc .pdfdesk-scaffold-fold > summary::-webkit-details-marker { display: none; }
.pdfdesk-doc .pdfdesk-scaffold-fold > summary::before { content: "▸"; display: inline-block;
  margin-right: .4em; transition: transform .15s ease; }
.pdfdesk-doc .pdfdesk-scaffold-fold[open] > summary::before { transform: rotate(90deg); }
/* The row of buttons stays on the summary's line and outside the fold, so
   pressing one never toggles the details. 2026-12-14 (T-122): the row also
   carries a 22px 重新生成 circle (the same ↻ as the note page's answer card);
   the summary's 182px reserve is the 156px for the three words + 22 + 4 gap. */
.pdfdesk-doc .pdfdesk-scaffold-head > .pdfdesk-act-group { top: 0; right: 0; }
.pdfdesk-doc .pdfdesk-scaffold-head > .pdfdesk-act-group > .pdfdesk-act-again {
  width: 22px; height: 22px; padding: 0; border-radius: 50%; }
.pdfdesk-doc .pdfdesk-scaffold-step { margin: 10px 0 0; }
.pdfdesk-doc .pdfdesk-scaffold-title { margin: 0 0 6px; font-weight: 650; font-size: .9375em;
  color: var(--note-co-title); }
.pdfdesk-doc .pdfdesk-scaffold-step > .pdfdesk-box { margin: .6em 0; }
.pdfdesk-doc .pdfdesk-scaffold-proof { margin: 6px 0 0; }
.pdfdesk-doc .pdfdesk-scaffold-proof > summary { cursor: pointer; list-style: none; font-size: 12px;
  color: var(--note-text-sub); }
.pdfdesk-doc .pdfdesk-scaffold-proof > summary::-webkit-details-marker { display: none; }
.pdfdesk-doc .pdfdesk-scaffold-proof > summary::before { content: "▸"; display: inline-block;
  margin-right: .4em; transition: transform .15s ease; }
.pdfdesk-doc .pdfdesk-scaffold-proof[open] > summary::before { transform: rotate(90deg); }
/* The fold's summary already says 证明, so the box inside it keeps its frame
   but not a second label. */
.pdfdesk-doc .pdfdesk-scaffold-proof .pdfdesk-box > .pdfdesk-box-label { display: none; }

/* Print: the fixed helper opens every details for the print pass, so the
   break-down prints open; the markers and the button row are screen furniture. */
@media print {
  .pdfdesk-doc .pdfdesk-scaffold { break-inside: avoid; page-break-inside: avoid; }
  .pdfdesk-doc .pdfdesk-scaffold-fold > summary { padding-right: 0; }
  .pdfdesk-doc .pdfdesk-scaffold-fold > summary::before,
  .pdfdesk-doc .pdfdesk-scaffold-proof > summary::before { content: none; }
}`

/**
 * The difficulty badge's own rules.
 *
 * Shipped only into a document that actually draws one (the same way the KaTeX
 * and break-down stylesheets are), so a page whose boxes carry no rating keeps
 * exactly the stylesheet — and therefore the bytes — it had before. The badge is
 * the label row's last item: the label becomes a flex line only when it holds a
 * badge, and `margin-left: auto` parks the stars at that row's right end, just
 * before the room the action buttons reserve. Colour and size are the label's
 * own token and its 12px, so each box type keeps its tint and the dark palette
 * below retints the badge without a second rule.
 */
const STARS_CSS = `/* Difficulty stars: the ★/☆ run that opens a ::: stmt body. */
.pdfdesk-doc .pdfdesk-box > .pdfdesk-box-label:has(> .pdfdesk-stars) { display: flex; align-items: baseline; }
.pdfdesk-doc .pdfdesk-stars { margin-left: auto; padding-left: 8px; font-weight: 400;
  color: var(--note-caption); }

/* Print: the action buttons are gone, so the badge keeps the plain right edge
   of a printed label instead of the room the buttons reserved on screen. */
@media print {
  .pdfdesk-doc .pdfdesk-box > .pdfdesk-box-label:has(> .pdfdesk-stars) { padding-right: 32px; }
}`

/**
 * Wrap the rendered body in a complete, self-contained document.
 * @param {string} title - document title.
 * @param {string} body - rendered body HTML (TOC included).
 * @param {string} mathCss - scoped KaTeX CSS, or '' when the page has no math.
 * @param {{ bridge?: boolean, scaffolds?: boolean, stars?: boolean, note?: boolean, beforeArticle?: string, extraCss?: string, extraScript?: string, articleClass?: string, articleAttributes?: string, bodyClass?: string }} [options] - `bridge: true` appends the fixed iframe bridge after the print helper; `scaffolds: true` adds the break-down stylesheet; `stars: true` adds the difficulty-badge stylesheet; `note: true` marks the article as a note page, which is what the framed-card rules of `DOCUMENT_CSS` are scoped to; `beforeArticle` inserts the saved note page's chapter cover between `<body>` and the article (nothing else uses it); `extraCss`/`extraScript`/`articleClass`/`articleAttributes`/`bodyClass` let the exercise-bank document add its own fixed assets without changing any other page; every other caller (notably the print page) keeps the single print script and the old stylesheet.
 * @returns {string} a complete HTML document.
 */
function documentHtml(title, body, mathCss, options = {}) {
  const safeTitle = escapeHtml(title)
  // The quiz script ships only into a page that draws one, the same rule the math
  // and break-down stylesheets follow: a page without a quiz keeps the exact
  // script list — and therefore the bytes — it had.
  const quizScript = body.includes('class="pdfdesk-quiz"') ? `<script>\n${QUIZ_SCRIPT}</script>\n` : ''
  const extraScript = typeof options.extraScript === 'string' && options.extraScript !== ''
    ? `<script>\n${options.extraScript}\n</script>\n`
    : ''
  const scripts = `<script>\n${PRINT_SCRIPT}</script>\n${quizScript}`
    + (options.bridge === true
      ? `<script>\n${BRIDGE_SCRIPT}</script>\n<script>\n${INNER_SCROLL_SCRIPT}</script>\n`
      : '')
    + extraScript
  // The extras join into one line so a page without any keeps the exact bytes
  // it had: `DOCUMENT_CSS` + one newline + `''` + one newline.
  const extraCss = [
    options.scaffolds === true ? SCAFFOLD_CSS : '',
    options.stars === true ? STARS_CSS : '',
    mathCss,
    typeof options.extraCss === 'string' ? options.extraCss : '',
  ].filter(part => part !== '').join('\n')
  const articleClass = `pdfdesk-doc${options.note === true ? ' pdfdesk-note' : ''}`
    + (typeof options.articleClass === 'string' && options.articleClass !== '' ? ` ${options.articleClass}` : '')
  const bodyTag = typeof options.bodyClass === 'string' && options.bodyClass !== ''
    ? `<body class="${escapeAttr(options.bodyClass)}">`
    : '<body>'
  const articleAttributes = typeof options.articleAttributes === 'string' && options.articleAttributes !== ''
    ? ` ${options.articleAttributes}`
    : ''
  const beforeArticle = typeof options.beforeArticle === 'string' && options.beforeArticle !== ''
    ? `${options.beforeArticle}\n`
    : ''
  return `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="dsh-pdf-workbench">
<title>${safeTitle}</title>
<style>
${DOCUMENT_CSS}
${extraCss}
</style>
</head>
${bodyTag}
${beforeArticle}<article class="${articleClass}"${articleAttributes}>
${body}
</article>
${scripts}</body>
</html>
`
}

/* ------------------------------------------------------------------------- *
 * Public API
 * ------------------------------------------------------------------------- */

/**
 * Wrap a standalone line of machine-written TeX that lost its math delimiters.
 *
 * Some copied/materialised exercise statements carry whole display equations
 * as bare `\frac…` lines (no `$` delimiters). The Markdown math rules cannot see
 * those lines, so they would reach the reader as raw TeX. Only obvious
 * whole-line formulas are repaired: no dollars or code ticks, no CJK/fullwidth
 * prose, at least one TeX command and one math operator, and no plain word of
 * three letters outside a command. Fenced code and existing display math are
 * copied through unchanged; `$`-delimited math is never touched.
 * @param {unknown} source - Markdown after normalizeMathDelimiters.
 * @returns {string} the source with obvious bare display lines wrapped.
 */
function wrapBareMathLines(source) {
  const text = String(source ?? '').replace(/\r\n?/gu, '\n')
  const lines = text.split('\n')
  const out = []
  let fence = null
  let displayQuote = null
  const quoteAndBody = line => {
    const match = /^((?: {0,3}>[ \t]?)+)/u.exec(line)
    if (match === null) return { quote: '', body: line }
    return { quote: match[1], body: line.slice(match[1].length) }
  }
  const hasProseOrDelimiter = value => value.includes('$') || value.includes('`')
    || /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/u.test(value)
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const { quote, body } = quoteAndBody(line)
    const bodyTrimmed = body.trim()
    if (fence !== null) {
      out.push(line)
      if (quote === fence.quote) {
        const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u.exec(body)
        if (close !== null && close[1][0] === fence.char && close[1].length >= fence.length) fence = null
      }
      continue
    }
    if (displayQuote !== null) {
      out.push(line)
      if (bodyTrimmed.endsWith('$$')) displayQuote = null
      continue
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(body)
    if (open !== null) {
      out.push(line)
      fence = { char: open[1][0], length: open[1].length, quote }
      continue
    }
    if (bodyTrimmed.startsWith('$$')) {
      out.push(line)
      if (!(bodyTrimmed.length >= 4 && bodyTrimmed.endsWith('$$'))) displayQuote = quote
      continue
    }
    const indent = body.length - body.trimStart().length
    // A multi-line bare LaTeX environment (`\begin{cases} … \end{cases}`)
    // can lose its delimiters in OCR/Markdown copies. Wrapping the whole
    // block gives KaTeX one formula instead of a raw red text block. Only
    // unindented, delimiter-free formula blocks are repaired; ordinary prose,
    // code fences, existing math and CJK-containing text are left untouched.
    // Note cards carry every body line inside a `>` callout, so inspect the
    // blockquote-stripped body and keep the same `> ` prefix on the added
    // delimiters. Otherwise each line is mistaken for a standalone formula
    // and the environment split into several invalid KaTeX blocks.
    const environment = /^\\begin\{([A-Za-z*]+)\}/u.exec(bodyTrimmed)
    if (environment !== null && indent <= 3 && !hasProseOrDelimiter(bodyTrimmed)) {
      const endToken = `\\end{${environment[1]}}`
      let end = -1
      let valid = !bodyTrimmed.includes(endToken)
      if (valid) {
        for (let next = index + 1; next < lines.length; next += 1) {
          const nextLine = quoteAndBody(lines[next])
          if (nextLine.quote !== quote) { valid = false; break }
          const candidate = nextLine.body.trim()
          if (/^ {0,3}(`{3,}|~{3,})/u.test(nextLine.body) || hasProseOrDelimiter(candidate)) { valid = false; break }
          if (candidate.endsWith(endToken)) { end = next; break }
        }
      }
      if (valid && end > index) {
        const pad = quote + body.slice(0, indent)
        out.push(pad + '$$')
        for (let blockLine = index; blockLine <= end; blockLine += 1) out.push(lines[blockLine])
        out.push(pad + '$$')
        index = end
        continue
      }
    }
    if (indent > 3 || bodyTrimmed === '' || hasProseOrDelimiter(bodyTrimmed)
      || !/\\[A-Za-z]+/u.test(bodyTrimmed)
      || !/[=<>^_]/u.test(bodyTrimmed)
      || /[A-Za-z]{3,}/u.test(bodyTrimmed.replace(/\\[A-Za-z]+/gu, ' '))) {
      out.push(line)
      continue
    }
    out.push(quote + body.slice(0, indent) + '$$' + bodyTrimmed + '$$')
  }
  return out.join('\n')
}

/**
 * Normalise one document (or one fragment of it) for the parser.
 *
 * The same chain the whole document goes through: line endings and a BOM first,
 * then the four source passes (`$` delimiters, `::: ` fences, callout splits and
 * table pipes), so a break-down step written in any of the syntaxes the
 * products use parses exactly like the document that carries it.
 * @param {unknown} markdown - the Markdown text.
 * @returns {string} the prepared source.
 */
function prepareDocumentSource(markdown) {
  const source = String(markdown ?? '').replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')
  return prepareTableMath(prepareCalloutSource(prepareBoxSource(wrapBareMathLines(normalizeMathDelimiters(source)))))
}

/**
 * Render Markdown to the body fragment (no `<html>`/`<body>`), for reuse by a
 * pane that injects the HTML instead of opening a document.
 *
 * `callouts` is the note projection's per-render list (`note-projection.js`):
 * when passed, each top-level callout consumes one entry and gets
 * `id="addr-<address>"` (first block of a card) and/or
 * `data-pdfdesk-address="<address>"`, and a `[文字](#addr-…)` link to a rendered
 * card survives the self-link pass. An entry that also names a `block` gives the
 * card its 隐藏/恢复 control (and `pdfdesk-hidden` when that block is hidden), and
 * one that names a `link` turns the whole card into the control that opens that
 * exercise product. Without the option the body is unchanged.
 *
 * `headingAnchors` is the exercise sidecar's `[{ headingIndex, address }]`
 * list: `headingIndex` counts the document's `^##\s` lines (fenced code
 * skipped), and the matching `<h2>` gets an empty `<a id="addr-<address>">`
 * before it plus `data-pdfdesk-address`. Missing, out-of-range and invalid
 * entries are dropped one at a time; without the option the body is unchanged.
 *
 * `tocEntries` replaces the heading-built TOC with a caller's explicit list
 * (`{ level, label, anchor }`, from `note-projection.js`). The same
 * `<details class="pdfdesk-toc">` structure is kept, nesting by `level`, and it
 * is collapsed unless `tocOpen` says otherwise: a whole main line of links is a
 * lot of page, so it starts as the same one-line 「目录」 shell every other
 * document gets. Only entries whose anchor the render actually produced are
 * listed (a heading slug or a rendered `addr-…` card id), and labels are plain
 * text whose math is rendered (the rest escaped). Without the option the TOC
 * is built from the headings,
 * collapsed, exactly as before.
 *
 * `tocOpen` shows that explicit list instead of collapsing it. It only reaches
 * `tocEntries`; the heading-built TOC of a plain artifact is unaffected, and a
 * page that passes neither keeps today's behavior.
 *
 * `actions` is the in-page action half: a top-level `::: stmt` box that sits in
 * an addressed exercise section gets the three 拆解 buttons plus 在笔记中查看, a
 * note 条目's skeleton row gets 按例子的证明 and 生成习题, a note block gets its
 * 隐藏/恢复 control, and the fixed bridge of the complete document is what
 * answers a click. It is off by default — a fragment has no script, and the
 * print page asks for no bridge, so neither ships a button that could not work.
 *
 * `pageStem` is the product this page is (an exercise artifact's own file name
 * without its extension). Every in-page action button repeats it so the act
 * message can name the product the round is about; a note page, which is no
 * artifact, passes none and its buttons carry none.
 *
 * `scaffolds` is the 拆解 sidecar's per-section list (S4):
 * `[{ headingIndex, mode, steps }]`. Each entry whose `headingIndex` names an
 * addressed `##` section renders one collapsed region at the end of that
 * section — the steps as sub-problems with folded proofs, and the three
 * break-down buttons. Several entries may name one heading with different
 * modes (T-123), giving that section one card per mode; a repeated mode for
 * the same heading is ignored. Missing, out-of-range and invalid entries are
 * dropped one at a time; without the option the body is unchanged.
 *
 * The fragment never carries a script: the fixed print helper and the optional
 * iframe bridge belong to the complete document (`renderMarkdownHtml`).
 * @param {string} markdown - the artifact's text.
 * @param {{ assetDir?: string, callouts?: Array<{ address: string, anchorId: boolean, block?: string, hidden?: boolean, link?: string }>,
 *   headingAnchors?: Array<{ headingIndex: number, address: string }>,
 *   scaffolds?: Array<{ headingIndex: number, mode: string, steps: Array<{ title: string, statement: string, proof: string }> }>,
 *   tocEntries?: Array<{ level: number, label: string, anchor?: string, link?: string, address?: string }>, tocOpen?: boolean,
 *   actions?: boolean, pageStem?: string, exerciseLeads?: boolean }} [options] - image base directory, note-card anchors, exercise heading anchors, an explicit TOC, whether that TOC starts shown, whether to render the box action buttons, the product stem this page is, and whether bold 题/解 lead words become exercise cards/folds (default true; a legacy answer already placed in its own panel passes false).
 * @returns {Promise<{ body: string, headings: Array<{ level: number, slug: string }>, scaffolded: number }>} rendered fragment, its anchors, and how many break-down regions it carries.
 */
export async function renderMarkdownFragment(markdown, options = {}) {
  const md = getMarkdown()
  /** @type {{ pdfdesk: { images: Map<any, any>, headings: Array<{ level: number, slug: string, titleChildren: object[] }>, slugs: Set<any>, assetDir: string, calloutAnchors: Array<{ address: string, anchorId: boolean, block?: string, hidden?: boolean, link?: string }>, calloutCursor: number, addressAnchors: Set<any>, headingAnchors: Map<any, any>, actions: boolean, pageStem: string, exerciseLeads: boolean, chatStack: string[], reflectionStack: Array<any> } }} */
  const env = {
    pdfdesk: {
      images: new Map(),
      headings: [],
      slugs: new Set(),
      assetDir: typeof options.assetDir === 'string' ? options.assetDir : '',
      calloutAnchors: [],
      calloutCursor: 0,
      addressAnchors: new Set(),
      headingAnchors: new Map(),
      actions: options.actions === true,
      pageStem: typeof options.pageStem === 'string' && LINK_STEM.test(options.pageStem) ? options.pageStem : '',
      exerciseLeads: options.exerciseLeads !== false,
      // Only the saved note page's reading shell searches its own formulas;
      // keeping the TeX source on the math atom is an opt-in for that page.
      texSource: options.texSource === true,
      chatStack: [],
    reflectionStack: [],
      entryActions: Array.isArray(options.entryActions) ? options.entryActions : [],
    },
  }
  const prepared = prepareDocumentSource(markdown)
  const tokens = md.parse(prepared, env)
  // A heading index is a position among the `##` lines the writer counted; map
  // it onto the parsed headings before rendering, so a token without a sidecar
  // entry renders exactly as before.
  env.pdfdesk.headingAnchors = headingAnchorTargets(prepared, tokens, options.headingAnchors)
  // The button of a `stmt` box needs the section address above it; the print
  // page and every other caller without actions keeps the plain box.
  assignBoxAddresses(tokens, env.pdfdesk.headingAnchors, options.actions === true)
  // The descriptors are only meaningful when they describe exactly this parse.
  // A card body line that itself starts a callout (or a caller passing the wrong
  // array) would shift every later address; render that page without anchors
  // rather than attach the wrong address. Normal projections match exactly.
  const projected = Array.isArray(options.callouts) ? options.callouts : []
  env.pdfdesk.calloutAnchors = countTopLevelCallouts(tokens) === projected.length ? projected : []
  // S4: the break-down regions go in last, after every pass above. Their own
  // `::: stmt` boxes are sub-problems, so `assignBoxAddresses` must not give
  // them the section's buttons, and a callout inside a step must not consume a
  // projected card's address.
  const scaffolded = injectScaffolds(tokens, scaffoldTargets(prepared, tokens, options.scaffolds, env.pdfdesk.headingAnchors), prepared, md, env)
  await preloadImages(tokens, env.pdfdesk)
  const rendered = md.renderer.render(tokens, md.options, env)
  // An explicit list is the note projection's answer; a plain page (every
  // artifact) still lists its own headings. Either way the TOC is built after
  // rendering, so the anchors it may point at already exist.
  const toc = Array.isArray(options.tocEntries)
    ? buildTocFromEntries(options.tocEntries, env.pdfdesk.headings, env.pdfdesk.addressAnchors, { open: options.tocOpen === true })
    : buildToc(env.pdfdesk.headings, md, env)
  // Self links are judged against the final heading list, and the TOC goes in
  // front before that pass: the TOC's own anchors point at those very ids, and
  // a link inside a heading title cannot slip through the TOC re-render either.
  // Note-card anchors rendered above are the only other ids a link may target.
  const body = finalizeLinks(toc === '' ? rendered : `${toc}\n${rendered}`, env.pdfdesk.headings, env.pdfdesk.addressAnchors)
  return {
    body,
    headings: env.pdfdesk.headings.map(heading => ({ level: heading.level, slug: heading.slug })),
    scaffolded,
  }
}

/**
 * Render one Markdown artifact to a self-contained HTML document.
 *
 * No network is used or referenced: the parser and KaTeX come from `vendor/`,
 * images must be local (and are inlined), and the scripts are the fixed print
 * helper plus — only when `bridge` is set — the fixed iframe bridge. The print
 * page never sets `bridge`, so its document keeps the single print script and
 * renders no action button (a button without the bridge would be dead). A
 * missing/oversized/unreadable image degrades to its alt text plus one line of
 * explanation instead of a broken `<img>`.
 *
 * `sectionActions` puts one 生成本节 button at the right end of each section
 * heading the note projection names (2026-12-13). It reaches only this complete
 * document: `renderMarkdownFragment` never injects it, because a fragment may
 * be shown in a pane with no bridge. `note: true` adds the `pdfdesk-note` class
 * (and with it the framed-card rules) to the article; no other page asks for it.
 *
 * @param {string} markdown - the artifact's Markdown text.
 * @param {{ title?: string, assetDir?: string, inlineFonts?: boolean,
 *   callouts?: Array<{ address: string, anchorId: boolean, block?: string, hidden?: boolean, link?: string }>,
 *   headingAnchors?: Array<{ headingIndex: number, address: string }>,
 *   scaffolds?: Array<{ headingIndex: number, mode: string, steps: Array<{ title: string, statement: string, proof: string }> }>,
 *   tocEntries?: Array<{ level: number, label: string, anchor?: string, link?: string, address?: string }>, tocOpen?: boolean,
 *   sectionActions?: Array<{ anchor: string, address: string, label: string }>,
 *   pageAction?: { action: string, label: string, pages?: number[], busy?: boolean }
 *     | Array<{ action: string, label: string, pages?: number[], busy?: boolean }>,
 *   bridge?: boolean, note?: boolean, pageStem?: string,
 *   coverHtml?: string, coverCss?: string,
 *   noteReader?: { cover?: object, toc?: unknown[], sections?: unknown[] } }} [options] - document title, image base directory, whether to inline woff2 fonts, note-card anchors, exercise heading anchors, break-down regions, an explicit TOC, whether that TOC starts shown, the per-section 生成本节 buttons, whether to ship the fixed iframe bridge, whether the article is a note page, the product stem this page is, the saved note page's chapter cover markup plus its scoped stylesheet, and the saved page's section-paged reading model (wraps sections, adds the directory/按节/连读 shell, and appends its scoped CSS and fixed script). The cover is prepended before the article; without it every byte of the old output is unchanged.
 * @returns {Promise<string>} a complete HTML document.
 */
export async function renderMarkdownHtml(markdown, options = {}) {
  const title = typeof options.title === 'string' ? options.title : ''
  const noteReaderOn = options.noteReader !== undefined && options.noteReader !== null && typeof options.noteReader === 'object'
  const fragment = await renderMarkdownFragment(markdown, {
    assetDir: typeof options.assetDir === 'string' ? options.assetDir : '',
    callouts: options.callouts,
    headingAnchors: options.headingAnchors,
    scaffolds: options.scaffolds,
    tocEntries: options.tocEntries,
    tocOpen: options.tocOpen,
    actions: options.bridge === true,
    pageStem: options.pageStem,
    entryActions: options.entryActions,
    texSource: noteReaderOn,
  })
  const pageActions = options.bridge === true ? pageActionHtml(options.pageAction) : ''
  // The note reader splits the body by h2. A page action appended after the
  // last section therefore lands at the foot of the final section (for c02,
  // §2.8), invisible from the top of the chapter. Put it in the preamble
  // instead when the reader shell is on; blocked pages without a reader keep
  // the existing order, so their explanation and buttons are unchanged.
  let body = (options.bridge === true ? extensionPageActionsHtml(options.extensionPageActions) : '')
    + (noteReaderOn ? pageActions : '')
    + injectSectionActions(fragment.body, options.sectionActions)
    + (noteReaderOn ? '' : pageActions)
  const coverHtml = typeof options.coverHtml === 'string' ? options.coverHtml : ''
  const coverCss = typeof options.coverCss === 'string' ? options.coverCss : ''
  const reader = noteReaderOn
    ? decorateNoteReader(body, { ...options.noteReader, bridge: options.bridge === true }, renderTocLabel)
    : null
  if (reader !== null) body = reader.body
  // A caller that asked for a reading shell but got no shell (no section to
  // page) must not keep the source attributes: they belong to note-reader
  // pages only, so that non-reader output stays byte-identical.
  if (noteReaderOn && reader === null) body = body.replace(/ data-pdfdesk-tex="[^"]*"/gu, '')
  const hasMath = `${coverHtml}\n${body}`.includes('class="katex')
  const mathCss = hasMath
    ? await katexStylesheet(`${coverHtml}\n${body}`, options.inlineFonts !== false, coverHtml.includes('class="katex') ? ['.pdfdesk-ww'] : [])
    : ''
  return documentHtml(title, body, mathCss, {
    bridge: options.bridge === true,
    scaffolds: fragment.scaffolded > 0,
    note: options.note === true,
    // Same rule as the math stylesheet: the badge's rules ship only into a page
    // that draws one, so a rating-free product keeps its old bytes.
    stars: body.includes('class="pdfdesk-stars"'),
    beforeArticle: coverHtml,
    extraCss: [coverCss, reader === null ? '' : reader.css].filter(part => part !== '').join('\n'),
    extraScript: reader === null ? '' : reader.script,
    articleClass: reader === null ? '' : 'pdfdesk-has-reader',
  })
}

// Fixed helpers reused by the exercise-bank document (exercise-bank.js). They
// are internal to the Host renderer; exporting them here does not change any
// document output or route.
export {
  BRIDGE_SCRIPT,
  documentHtml,
  escapeAttr,
  escapeHtml,
  katexStylesheet,
  renderTocLabel,
}
