/**
 * Split-pane page/scroll shortcuts.
 *
 *   node test/split-shortcuts.test.mjs
 *
 * The workbench shortcuts belong to the visible PDF surface. In split the
 * single ReaderView is not mounted, so the focused SidePdfView must act on its
 * own page/stage while the workbench listener yields these four action ids.
 * Pure checks cover the pane-local move; static seams pin the ownership handoff
 * that plain Node cannot exercise without a DOM.
 */
import { readFileSync } from 'node:fs'

import {
  SPLIT_PANE_SHORTCUT_ACTIONS,
  splitPaneOwnsShortcut,
} from '../src/client/features/reader/panel.js'
import { paneShortcutIntent } from '../src/client/features/reader/side.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected)
const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const panel = source('features/reader/panel.js')
const side = source('features/reader/side.js')
const readerPane = source('app/panes/reader.js')

/* ---------------------------------------------------- pane-local move rule -- */

ok('single mode turns to the previous page',
  same(paneShortcutIntent('prevPage', 'ArrowLeft', 'single', 2, 5), { kind: 'page', page: 1 }),
  paneShortcutIntent('prevPage', 'ArrowLeft', 'single', 2, 5))
ok('single mode turns to the next page',
  same(paneShortcutIntent('nextPage', 'ArrowRight', 'single', 2, 5), { kind: 'page', page: 3 }),
  paneShortcutIntent('nextPage', 'ArrowRight', 'single', 2, 5))
ok('single mode routes by action id, not a hard-coded arrow key',
  same(paneShortcutIntent('nextPage', 'k', 'single', 2, 5), { kind: 'page', page: 3 }),
  paneShortcutIntent('nextPage', 'k', 'single', 2, 5))
ok('single mode stops at the first page',
  paneShortcutIntent('prevPage', 'ArrowLeft', 'single', 1, 5) === null)
ok('single mode stops at the last page',
  paneShortcutIntent('nextPage', 'ArrowRight', 'single', 5, 5) === null)
ok('single mode waits for the page count',
  paneShortcutIntent('nextPage', 'ArrowRight', 'single', 2, 0) === null)
ok('continuous left scrolls the pane sideways',
  same(paneShortcutIntent('prevPage', 'ArrowLeft', 'continuous', 2, 5), { kind: 'scroll', options: { left: -96, behavior: 'auto' } }),
  paneShortcutIntent('prevPage', 'ArrowLeft', 'continuous', 2, 5))
ok('continuous right scrolls the pane sideways',
  same(paneShortcutIntent('nextPage', 'ArrowRight', 'continuous', 2, 5), { kind: 'scroll', options: { left: 96, behavior: 'auto' } }),
  paneShortcutIntent('nextPage', 'ArrowRight', 'continuous', 2, 5))
ok('continuous keeps non-arrow page keys inert, like the single reader',
  paneShortcutIntent('nextPage', 'PageDown', 'continuous', 2, 5) === null
  && paneShortcutIntent('nextPage', 'PageDown', 'single', 2, 5)?.page === 3)
ok('scroll up moves the local stage up smoothly',
  same(paneShortcutIntent('scrollUp', 'ArrowUp', 'single', 2, 5), { kind: 'scroll', options: { top: -96, behavior: 'smooth' } }),
  paneShortcutIntent('scrollUp', 'ArrowUp', 'single', 2, 5))
ok('scroll down moves the local stage down smoothly',
  same(paneShortcutIntent('scrollDown', 'ArrowDown', 'continuous', 2, 5), { kind: 'scroll', options: { top: 96, behavior: 'smooth' } }),
  paneShortcutIntent('scrollDown', 'ArrowDown', 'continuous', 2, 5))
ok('other shortcut actions are not pane-local moves',
  paneShortcutIntent('zoomIn', '=', 'single', 2, 5) === null
  && paneShortcutIntent('', 'ArrowRight', 'single', 2, 5) === null)

/* ------------------------------------------------------ ownership handoff -- */

ok('exactly the four page/scroll actions are handed to a split pane',
  [...SPLIT_PANE_SHORTCUT_ACTIONS].join(',') === 'prevPage,nextPage,scrollUp,scrollDown')
ok('the handoff is active only while split is visible',
  splitPaneOwnsShortcut('prevPage', true)
  && splitPaneOwnsShortcut('scrollDown', true)
  && !splitPaneOwnsShortcut('prevPage', false))
ok('unrelated workbench actions are never yielded to the split pane',
  !splitPaneOwnsShortcut('closeReader', true)
  && !splitPaneOwnsShortcut('zoomIn', true)
  && !splitPaneOwnsShortcut('jumpPage', true))

const handlerStart = panel.indexOf('const onKeyDown = event => {', panel.indexOf('// Reader keyboard:'))
const handlerEnd = panel.indexOf("window.addEventListener('keydown', onKeyDown, true)", handlerStart)
const handler = handlerStart < 0 || handlerEnd < 0 ? '' : panel.slice(handlerStart, handlerEnd)
const yieldAt = handler.indexOf('if (splitPaneOwnsShortcut(action, splitPaneShortcutOwners.count > 0)) return')
const preventAt = handler.indexOf('event.preventDefault()')
ok('the workbench yields the split actions before preventDefault',
  yieldAt >= 0 && preventAt > yieldAt, { yieldAt, preventAt })
ok('the single-reader path stays for single and narrow fallback',
  handler.includes("else if (action === 'prevPage' || action === 'nextPage')")
  && handler.includes('readerPrev()') && handler.includes('readerNext()'))
ok('the visible split state is claimed explicitly, not inferred from focus or DOM',
  /import \{ useSplitPaneShortcutScope \} from '\.\.\/\.\.\/features\/reader\/panel\.js'/u.test(readerPane)
  && /const showSplit = chapter\.layout === LAYOUT_SPLIT && !tooNarrow\s*\n\s*useSplitPaneShortcutScope\(showSplit\)/u.test(readerPane)
  && (readerPane.match(/useSplitPaneShortcutScope\(/gu) ?? []).length === 1)

const paneStart = side.indexOf('// A focused split pane owns the workbench')
const paneEnd = side.indexOf('// An address jump from the workspace', paneStart)
const paneKeys = paneStart < 0 || paneEnd < 0 ? '' : side.slice(paneStart, paneEnd)
ok('only pane mode on the focused pane listens',
  paneKeys.includes('if (!paneMode || !paneFocused) return undefined'))
ok('text fields and the inline note editor retain their own keys',
  paneKeys.includes("target.closest('.md-note-editor') !== null")
  && paneKeys.includes("target.tagName === 'INPUT'")
  && paneKeys.includes("target.tagName === 'TEXTAREA'")
  && paneKeys.includes('target.isContentEditable === true'))
ok('the pane resolves the same action ids as the workbench',
  side.includes("import { shortcutActionOf } from '../settings/shortcuts.js'")
  && side.includes("import { SPLIT_PANE_SHORTCUT_ACTIONS } from './panel.js'")
  && paneKeys.includes('const action = shortcutActionOf(event)')
  && paneKeys.includes('if (!SPLIT_PANE_SHORTCUT_ACTIONS.has(action)) return'))
ok('the pane acts on its own page and stage, never the hidden single reader',
  paneKeys.includes('paneShortcutIntent(action, event.key, mode, pageRef.current, countRef.current)')
  && paneKeys.includes('goPage(intent.page)')
  && paneKeys.includes('node.scrollBy(intent.options)')
  && !/\b(readerPrev|readerNext|readerStage)\b/u.test(paneKeys))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SPLIT SHORTCUTS FAILED (${failures})`)
  process.exit(1)
}
console.log('split shortcuts ok')
