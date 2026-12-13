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

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`READER POLISH FAILED (${failures})`)
  process.exit(1)
}
console.log('reader polish ok')
