/**
 * Reader polish (2026-12-13): the translation-mode memory, the box-view gate on
 * the rail's mask tool, and the pinned reader note row.
 *
 *   node test/reader-polish.test.mjs
 *
 * Three independent failures this pins:
 *
 *   1. the translation view (box / cover / bilingual) was component state, so
 *      the reader and the right column each started from "off" and the user
 *      reopened the view by hand on every visit;
 *   2. the rail's 框选翻译 tool was greyed on "no translation" but, when live,
 *      switched the box view on itself — a button that opened its own gate;
 *   3. the reader's note line lived in a zero-height hover reveal, so the
 *      pointer left the bar on its way to the × and the line faded before the
 *      button could be pressed.
 *
 * Static where the wiring is what could regress, runtime for the one pure pair
 * of storage helpers.
 */
import { readFileSync } from 'node:fs'

import {
  TRANSLATE_MODE,
  TRANSLATE_MODES,
  readTranslateMode,
  writeTranslateMode,
} from '../src/client/shared/storage-keys.js'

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

const read = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const reader = read('features/reader/reader.js')
const side = read('features/reader/side.js')
const theme = read('app/theme.js')
const keys = read('shared/storage-keys.js')

/* ---------------------------------------------- 1. the mode memory key -- */

ok('the key is the one the entries share', TRANSLATE_MODE === 'pdfdesk:translate-mode', TRANSLATE_MODE)
ok('the whitelist is crop / overlay / dual',
  JSON.stringify(TRANSLATE_MODES) === JSON.stringify(['crop', 'overlay', 'dual']), TRANSLATE_MODES)
ok('the internal view names are not accepted as stored values',
  !TRANSLATE_MODES.includes('box') && !TRANSLATE_MODES.includes('cover'), TRANSLATE_MODES)
ok('the key and its whitelist live in the storage table',
  keys.includes("const TRANSLATE_MODE = 'pdfdesk:translate-mode'")
  && keys.includes("const TRANSLATE_MODES = ['crop', 'overlay', 'dual']"))
ok('one read and one write helper are exported',
  keys.includes('function readTranslateMode()') && keys.includes('function writeTranslateMode(mode)')
  && /export \{[^}]*\n\s+readTranslateMode,/u.test(keys)
  && /export \{[^}]*\n\s+writeTranslateMode,/u.test(keys))

const store = new Map()
const fakeStorage = {
  getItem: key => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: key => store.delete(key),
}
globalThis.window = { localStorage: fakeStorage }
try {
  ok('nothing stored reads as no memory', readTranslateMode() === '', readTranslateMode())
  store.set(TRANSLATE_MODE, 'crop')
  ok('a stored crop is read back', readTranslateMode() === 'crop')
  store.set(TRANSLATE_MODE, 'overlay')
  ok('a stored overlay is read back', readTranslateMode() === 'overlay')
  store.set(TRANSLATE_MODE, 'dual')
  ok('a stored dual is read back', readTranslateMode() === 'dual')
  store.set(TRANSLATE_MODE, 'box')
  ok('the reader\'s internal "box" is not a remembered mode', readTranslateMode() === '')
  store.set(TRANSLATE_MODE, ' cover')
  ok('a value off the whitelist is not trimmed into one', readTranslateMode() === '')
  store.clear()
  writeTranslateMode('crop')
  ok('picking crop writes it', store.get(TRANSLATE_MODE) === 'crop')
  writeTranslateMode('off')
  ok('closing the view writes nothing', store.get(TRANSLATE_MODE) === 'crop')
  writeTranslateMode('')
  ok('an empty pick writes nothing', store.get(TRANSLATE_MODE) === 'crop')
  writeTranslateMode('dual')
  ok('picking dual writes it', store.get(TRANSLATE_MODE) === 'dual')
} finally {
  globalThis.window = {
    localStorage: {
      getItem() { throw new Error('storage unavailable') },
      setItem() { throw new Error('storage unavailable') },
    },
  }
  let threw = false
  try {
    readTranslateMode()
    writeTranslateMode('crop')
  } catch {
    threw = true
  }
  ok('an unavailable storage reads as no memory and never throws', threw === false)
  delete globalThis.window
}

/* ------------------------------------------- 2. both entries read/write -- */

ok('the reader imports the shared pair',
  /import \{ NOTE_CLOSED_PREFIX, TRANSLATE_AUTO_OVERLAY, TRANSLATE_SKIP_ASK, readTranslateMode, writeTranslateMode \} from '\.\.\/\.\.\/shared\/storage-keys\.js'/u.test(reader))
ok('the preview imports the shared pair',
  /import \{ ROUGHNESS_KEY, SIDE_TOOLBAR_KEY, readTranslateMode, writeTranslateMode \} from '\.\.\/\.\.\/shared\/storage-keys\.js'/u.test(side))

const setModeAt = reader.indexOf('const setTranslationMode = mode => {')
const setMode = setModeAt < 0 ? '' : reader.slice(setModeAt, setModeAt + 2500)
ok('the reader\'s one view writer exists', setModeAt > 0)
ok('the reader remembers the box view as crop', setMode.includes("writeTranslateMode('crop')"))
ok('the reader remembers the cover as overlay', setMode.includes("writeTranslateMode('overlay')"))
ok('the reader remembers bilingual as dual', setMode.includes("writeTranslateMode('dual')"))
ok('closing the box view also drops the mask tool',
  setMode.includes("if (mode !== 'box') setAnnotTool(value => (value === 'mask' ? '' : value))"))

const sideSelectAt = side.indexOf("className: 'md-side-translate'")
const sideSelect = sideSelectAt < 0 ? '' : side.slice(sideSelectAt, sideSelectAt + 2500)
ok('the preview\'s translation menu exists', sideSelectAt > 0)
ok('the preview remembers the box view as crop',
  sideSelect.includes("writeTranslateMode('crop')"))
ok('the preview remembers the cover as overlay',
  sideSelect.includes("writeTranslateMode('overlay')"))
ok('the preview remembers bilingual as dual',
  sideSelect.includes("writeTranslateMode('dual')"))
ok('the preview only writes when the pick turns a view on',
  sideSelect.includes("if (tool !== 'mask') writeTranslateMode('crop')")
  && sideSelect.includes("if (cover !== true) writeTranslateMode('overlay')"))

ok('the reader restores the remembered view once it knows the facts',
  /const stored = readTranslateMode\(\)/u.test(reader)
  && /if \(stored === 'crop'\) setOverlay\(true\)/u.test(reader)
  && /else if \(stored === 'overlay'\) setCover\(true\)/u.test(reader))
ok('the preview restores the same two views',
  /const stored = readTranslateMode\(\)/u.test(side)
  && /if \(stored === 'crop'\) setTool\('mask'\)/u.test(side)
  && /else if \(stored === 'overlay'\) setCover\(true\)/u.test(side))
ok('a produced pane never restores the box view',
  /if \(paneReadOnly \|\| translation\.exists !== true\) return/u.test(side))
ok('the restore waits for the chapter\'s translation facts',
  /if \(translation\.known !== true\) return/u.test(reader) && /if \(translation\.known !== true\) return/u.test(side))

const allFiles = [reader, side, keys]
ok('there is exactly one definition of each helper',
  allFiles.join('\n').match(/function readTranslateMode\(/gu)?.length === 1
  && allFiles.join('\n').match(/function writeTranslateMode\(/gu)?.length === 1)

/* ---------------------------------------- 3. the box-view gate on the rail -- */

const maskAt = reader.indexOf("railTool('mask'")
const maskCall = maskAt < 0 ? '' : reader.slice(maskAt, maskAt + 400)
ok('the rail\'s mask tool is one explicit call', maskAt > 0)
ok('it stays live only while the box view is on',
  maskCall.includes('overlay !== true'), maskCall.slice(0, 200))
ok('it no longer opens the box view by itself',
  !maskCall.includes('toggleOverlay') && !maskCall.includes('setTranslationMode')
  && !reader.includes('toggleOverlay'))
ok('the disabled tooltip names the switch instead of a new locale key',
  /overlay \? undefined : `\$\{format\('translateMenu'\)\} → \$\{format\('translateBox'\)\}`/u.test(maskCall),
  maskCall.slice(0, 400))
ok('the button still toggles its own tool',
  /railTool\('mask', 'translateBox', 'M4 4h16v16H4zM8 4v16M16 4v16', overlay !== true, undefined,/u.test(reader))

ok('a chapter or file change puts both translation views away',
  /setOverlay\(false\)\s*\n\s*setCover\(false\)\s*\n\s*setAnnotTool\(value => \(value === 'mask' \? '' : value\)\)/u.test(reader)
  && /\[reader\.bookId, reader\.code, reader\.name, reader\.variant\]/u.test(reader))
ok('the reset skips the visit\'s first document, so the memory survives it',
  /const first = view\.shown === ''/u.test(reader) && /if \(first\) return/u.test(reader))
ok('the mask tool no longer rides on "has a translation"',
  !reader.includes('const overlayUnavailable = !hasTranslation || translating'))

/* --------------------------------------------- 4. the pinned note row -- */

ok('the reader marks the actionable note line as pinned',
  /'data-pinned': 'true'/u.test(reader))
ok('the pinned line takes a row of its own',
  /\.md-reader-note-reveal\[data-pinned="true"\] \{ height: auto; \}/u.test(theme))
ok('the pinned line is visible and hit-testable without hover',
  /\.md-reader-note-reveal\[data-pinned="true"\] > \.md-reader-note \{[^}]*position: static;[^}]*opacity: 1;[^}]*transform: none;[^}]*pointer-events: auto;[^}]*\}/u.test(theme))
ok('the floating form survives for a note with no control',
  /\.md-reader-bar:hover ~ \.md-reader-note-reveal > \.md-reader-note,/u.test(theme)
  && /\.md-reader-note-reveal:hover > \.md-reader-note \{/u.test(theme))
ok('the close button is unchanged (the dismissal stays one handler)',
  reader.includes('onClick: dismissNote'))

/* ------------------------------------ 5. the top-bar 160ms fold (2026-12-17) -- */
// The main PDF toolbar used to disappear by toggling display:none, so the tab
// strip and the whole document jumped with it. It now folds like the pane
// toolbar: a short transform-only FLIP, same endpoint-committed layout, and the
// toggle (which lives in the tab strip, outside the bar) stays usable.

const barMotionAt = reader.indexOf('// 2026-12-17: the top-bar fold')
const barMotionEnd = barMotionAt < 0 ? -1 : reader.indexOf('// The tool panel is a popover now', barMotionAt)
const barMotion = barMotionAt < 0 || barMotionEnd < 0 ? '' : reader.slice(barMotionAt, barMotionEnd)
const barToggleAt = reader.indexOf('const toggleBar = () => {')
const barToggleEnd = barToggleAt < 0 ? -1 : reader.indexOf('// 2026-12-14: the review panel', barToggleAt)
const barToggle = barToggleAt < 0 || barToggleEnd < 0 ? '' : reader.slice(barToggleAt, barToggleEnd)
const barSyncAt = reader.indexOf('useLayoutEffect(() => {\n        setBarMotion(null)')
const barSyncEnd = barSyncAt < 0 ? -1 : reader.indexOf('const toggleBar = () => {', barSyncAt)
const barSync = barSyncAt < 0 || barSyncEnd < 0 ? '' : reader.slice(barSyncAt, barSyncEnd)
const barOpenAt = reader.indexOf("className: 'md-reader-bar'")
const barOpenEnd = barOpenAt < 0 ? -1 : reader.indexOf('h(KitButton, {', barOpenAt)
const barOpenBlock = barOpenAt < 0 || barOpenEnd < 0 ? '' : reader.slice(barOpenAt, barOpenEnd)
const barMotionCssAt = theme.indexOf('/* 2026-12-17: the main reader\'s top-bar fold')
const barMotionCssEnd = barMotionCssAt < 0 ? -1 : theme.indexOf('/* Workspace tabs (1.2)', barMotionCssAt)
const barMotionCss = barMotionCssAt < 0 || barMotionCssEnd < 0
  ? ''
  : theme.slice(barMotionCssAt, barMotionCssEnd).replace(/\/\*[\s\S]*?\*\//gu, '')

ok('the main PDF toolbar folds with a 160ms transform-only FLIP', (() => {
  const duration = /const READER_BAR_MOTION_MS = (\d+)/u.exec(reader)
  return /const READER_BAR_MOTION_MS = 160\b/u.test(reader)
    && /const READER_BAR_EASING = 'cubic-bezier\(\.22, \.61, \.36, 1\)'/u.test(reader)
    && duration !== null && Number(duration[1]) > 0 && Number(duration[1]) <= 200
    && barMotion.includes('bar.animate([')
    && (barMotion.match(/translate3d\(0, \$\{fromBar\}px, 0\)/gu) ?? []).length === 1
    && (barMotion.match(/translate3d\(0, \$\{toBar\}px, 0\)/gu) ?? []).length === 1
    && (barMotion.match(/translate3d\(0, \$\{fromContent\}px, 0\)/gu) ?? []).length === 1
    && (barMotion.match(/translate3d\(0, \$\{toContent\}px, 0\)/gu) ?? []).length === 1
    && barMotion.includes('nodes.map(node => node.animate([')
    && /const options = \{ duration: READER_BAR_MOTION_MS, easing: READER_BAR_EASING, fill: 'both' \}/u.test(barMotion)
    && /motion\.timer = window\.setTimeout\(settle, READER_BAR_MOTION_MS \+ 80\)/u.test(barMotion)
    && /Promise\.all\(motion\.animations\.map\(animation => animation\.finished\)\)\.then\(settle, \(\) => \{\}\)/u.test(barMotion)
    && !/grid-template-rows|requestAnimationFrame|setInterval/u.test(barMotion)
})(), true)
ok('only the bar and normal-flow rows move; overlays stay anchored', (() => {
  return barMotion.includes('for (let sibling = bar.nextElementSibling; sibling !== null; sibling = sibling.nextElementSibling) {')
    && barMotion.includes("try { position = window.getComputedStyle(sibling).position } catch { position = '' }")
    && /if \(position !== 'absolute' && position !== 'fixed'\) nodes\.push\(sibling\)/u.test(barMotion)
    && barMotion.includes('const nodes = []')
})(), true)
ok('the folding bar is an inert overlay and the tab toggle stays usable', (() => {
  // The bar is still rendered unconditionally in its old DOM spot; it is only
  // lifted to an overlay while moving, and hides with display:none at rest.
  return barOpenBlock !== ''
    && /inert: barOpen && barMotion === null \? undefined : ''/u.test(barOpenBlock)
    && /style: barMotion === null\s*\n\s*\? \(barOpen \? undefined : \{ display: 'none' \}\)\s*\n\s*: \{ position: 'absolute', top: 0, left: 0, right: 0 \}/u.test(barOpenBlock)
    && /'data-bar-motion': barMotion === null \? undefined : barMotion/u.test(reader)
    && /\.md-reader\[data-bar-motion\] \{ overflow: hidden; \}/u.test(barMotionCss)
    && /\.md-reader\[data-bar-motion\] > \.md-reader-bar \{ pointer-events: none; will-change: transform; \}/u.test(barMotionCss)
    && !/transition|animation|height|grid-template-rows/u.test(barMotionCss)
    // The toggle is inside .md-workspace-tabrow (after the bar, before the tool
    // row) and the motion CSS never disables the tab strip's pointer events.
    && (() => {
      const toggleAt = reader.indexOf("className: 'md-btn md-btn-small md-btn-ghost md-reader-bar-toggle'")
      const tabrowAt = reader.indexOf("className: 'md-workspace-tabrow'")
      const subbarAt = reader.indexOf("className: 'md-reader-subbar'")
      return toggleAt > tabrowAt && toggleAt > barOpenAt && toggleAt < subbarAt
        && !/md-workspace-tabrow|md-reader-bar-toggle/u.test(barMotionCss)
    })()
})(), true)
ok('reduced motion commits the toolbar without starting the FLIP', (() => {
  return /function prefersReducedMotion\(\)[\s\S]{0,400}window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)/u.test(reader)
    && /if \(prefersReducedMotion\(\)\) \{\s*\n\s*setBarMotion\(null\)\s*\n\s*return\s*\n\s*\}/u.test(barToggle)
    && barToggle.indexOf('setBarOpen(next)') > 0
    && barToggle.indexOf('prefersReducedMotion()') < barToggle.indexOf("setBarMotion(next ? 'opening' : 'closing')")
    && !/setTimeout|\.animate\(/u.test(barToggle)
})(), true)
ok('tab switches sync the bar immediately and cancel any fold in flight', (() => {
  return barSync !== ''
    && /useLayoutEffect\(\(\) => \{\s*\n\s*setBarMotion\(null\)\s*\n\s*setBarOpen\(!hideTopBar\)\s*\n\s*if \(hideTopBar\) setToolsOpen\(false\)\s*\n\s*\}, \[hideTopBar\]\)/u.test(reader)
    && !/opening|closing|animate|setTimeout/u.test(barSync)
    && /if \(barMotion === null\) \{\s*\n\s*cancelMotion\(\)\s*\n\s*return undefined\s*\n\s*\}/u.test(barMotion)
    && /if \(bar === null \|\| root === null\) \{[\s\S]{0,260}setBarMotion\(null\)/u.test(barMotion)
    && /\}, \[barMotion, barOpen\]\)/u.test(barMotion)
})(), true)
ok('the fold cancels its timer and animations, and reverses from the current frame', (() => {
  const cleanupAt = barMotion.lastIndexOf('return () => {')
  const cleanup = cleanupAt < 0 ? '' : barMotion.slice(cleanupAt)
  return /const cancelMotion = \(\) => \{[\s\S]{0,400}window\.clearTimeout\(motion\.timer\)[\s\S]{0,300}animation\.cancel\(\)/u.test(barMotion)
    && /let disposed = false[\s\S]{0,300}if \(disposed\) return/u.test(barMotion)
    && cleanup.includes('disposed = true')
    && /motion\.resume = \{\s*\n\s*bar: bar\.getBoundingClientRect\(\)\.top - rootTop,\s*\n\s*content: nodes\[0\]\.getBoundingClientRect\(\)\.top - rootTop,/u.test(cleanup)
    && cleanup.includes('cancelMotion()')
    && /const resume = motion\.resume\s*\n\s*motion\.resume = null/u.test(barMotion)
    && /const fromBar = resume !== null \? resume\.bar : \(opening \? -barHeight : 0\)/u.test(barMotion)
    && /const fromContent = resume !== null \? resume\.content : \(opening \? 0 : barHeight\)/u.test(barMotion)
    && (barMotion.match(/setTimeout/gu) ?? []).length === 1
})(), true)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`READER POLISH FAILED (${failures})`)
  process.exit(1)
}
console.log('reader polish ok')
