/**
 * The paper-mode quick switch really cycles its three states.
 *
 *   node test/paper-mode.test.mjs
 *
 * The bug: both quick switches were two-state (`inverted ? 'off' : 'on'`), so
 * one click while the mode was `auto` in a dark shell wrote a fixed `off`/`on`
 * and `auto` was silently gone. The settings row kept all three, which is why
 * the preference looked "not remembered". This test pins the pure cycle, the
 * stored value's normalization and broadcast, and the fact that both switches
 * advance the stored mode instead of the resolved colour.
 *
 * Plain Node: one fake `window.localStorage` plus `dispatchEvent`; no DOM.
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/paper-mode
 */
import { readFileSync } from 'node:fs'

import { nextPaperMode, readPaperMode, writePaperMode } from '../src/client/features/settings/prefs.js'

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

/* ---------------------------------------------------------- fake surface -- */

const KEY = 'pdfdesk:paper-mode'
const stored = new Map()
const events = []
const realWindow = globalThis.window

/** Install a `window` the pref half can read and broadcast through. */
function installWindow() {
  globalThis.window = {
    localStorage: {
      getItem: key => (stored.has(key) ? stored.get(key) : null),
      setItem: (key, value) => {
        stored.set(String(key), String(value))
      },
      removeItem: key => {
        stored.delete(key)
      },
    },
    dispatchEvent: event => {
      events.push(event)
      return true
    },
  }
}

// Node 19+ already ships `CustomEvent`; the fallback keeps the test loadable
// on an older plain Node without a DOM.
if (typeof globalThis.CustomEvent !== 'function') {
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init) {
      this.type = type
      this.detail = init === undefined ? null : init.detail
    }
  }
}

installWindow()

/* ------------------------------------------------------------ read side -- */

ok('no stored value reads auto', readPaperMode() === 'auto')

stored.set(KEY, 'nonsense')
ok('a stored value outside the three modes reads auto', readPaperMode() === 'auto')

stored.set(KEY, 'on')
ok('a stored on reads on', readPaperMode() === 'on')

stored.set(KEY, 'off')
ok('a stored off reads off', readPaperMode() === 'off')

stored.delete(KEY)

/* ------------------------------------------------------- the three-state -- */

ok('auto advances to on', nextPaperMode('auto') === 'on')
ok('on advances to off', nextPaperMode('on') === 'off')
ok('off closes the cycle at auto', nextPaperMode('off') === 'auto')

const cycle = ['auto', nextPaperMode('auto'), nextPaperMode(nextPaperMode('auto'))]
ok('three advances from auto return to auto',
  nextPaperMode(cycle[2]) === 'auto' && new Set(cycle).size === 3, cycle)
ok('every successor is one of the three modes',
  cycle.every(mode => mode === 'auto' || mode === 'on' || mode === 'off'), cycle)

const unknown = ['', 'ON', 'true', null, undefined, 0, 1, {}, ['auto']]
ok('an unknown mode resets to auto instead of advancing',
  unknown.every(mode => nextPaperMode(mode) === 'auto'), unknown.map(mode => nextPaperMode(mode)))

/* ------------------------------------------------------------ write side -- */

events.length = 0
const normalized = writePaperMode('nope')
ok('writePaperMode normalizes an unknown value to auto',
  normalized === 'auto' && stored.get(KEY) === 'auto', { normalized, saved: stored.get(KEY) })
ok('writePaperMode broadcasts the normalized value on the existing event',
  events.length === 1 && events[0].type === 'pdfdesk:paper-mode' && events[0].detail === 'auto', events[0])

const pinned = writePaperMode('off')
ok('writePaperMode stores a known mode verbatim and broadcasts it',
  pinned === 'off' && stored.get(KEY) === 'off' && events.length === 2 && events[1].detail === 'off',
  { pinned, saved: stored.get(KEY), events: events.map(event => event.detail) })

/* --------------------------------------------- the quick-switch regression -- */

// In a dark shell `auto` resolves to inverted. The old switch read that resolved
// colour and wrote `off`, eating the remembered `auto`; the fix must advance the
// stored mode instead, so one click from auto lands on on (and auto comes back
// after off).
stored.delete(KEY)
const autoMode = readPaperMode()
ok('one click on auto in a dark shell is not off',
  autoMode === 'auto' && nextPaperMode(autoMode) !== 'off', { autoMode, next: nextPaperMode(autoMode) })
ok('the cycle returns to auto after on and off',
  nextPaperMode(nextPaperMode(nextPaperMode('auto'))) === 'auto' && nextPaperMode(nextPaperMode('auto')) === 'off')

const readerSource = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
const sideSource = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
const blankSource = readFileSync(new URL('../src/client/features/blanks/blanks.js', import.meta.url), 'utf8')
const blankExportSource = readFileSync(new URL('../src/client/features/blanks/export.js', import.meta.url), 'utf8')

ok('the reader button advances the stored mode',
  readerSource.includes('paper.setMode(nextPaperMode(paper.mode))'))
ok('the preview button advances the stored mode',
  sideSource.includes('paper.setMode(nextPaperMode(paper.mode))'))
ok('the preview menu advances the stored mode',
  sideSource.includes('paper.setMode(nextPaperMode(state.paperMode))'))
ok('neither quick switch pins off/on from the resolved colour',
  !readerSource.includes("paper.setMode(inverted ? 'off' : 'on')")
  && !sideSource.includes("paper.setMode(inverted ? 'off' : 'on')"))
ok('the switch names its state with the existing three locale values',
  ['paperInvertAuto', 'paperInvertOn', 'paperInvertOff']
    .every(key => readerSource.includes(`format('${key}')`) && sideSource.includes(`format('${key}')`)))

// The blank sheet is a third surface for the same three-state preference: it
// follows the resolved inversion on screen, from the reader's main stage or a
// split pane / chapter modal, while its PNG/JSON keep white paper.
ok('the blank sheet resolves the same three-state paper mode',
  blankSource.includes("import { usePaperMode } from '../settings/prefs.js'")
  && /const \{ inverted \} = usePaperMode\(\)/u.test(blankSource),
  blankSource.match(/usePaperMode[^\n]*/gu))
ok('its ink, palette and drafts use the resolved inversion instead of a fixed white paper',
  /paperInvert: inverted/u.test(blankSource)
  && !blankSource.includes('paperInvert: false')
  && /penPalette\(inverted\)/u.test(blankSource)
  && /paperInkColor\(draftStroke\.color \?\? color, inverted\)/u.test(blankSource),
  blankSource.match(/paperInvert[^\n]*/gu))
ok('the blank editor is under the matching inverted-paper provider and marks its paper',
  /PaperInvertProvider, \{ value: inverted \}/u.test(blankSource)
  && /'data-paper': inverted \? 'invert' : undefined/u.test(blankSource),
  blankSource.match(/data-paper[^\n]*/gu))
ok('the blank export keeps white paper in every theme, with white mono ink darkened for it',
  blankExportSource.includes('fill="#ffffff"')
  && blankExportSource.includes("context.fillStyle = '#ffffff'")
  && blankExportSource.includes("paperInkColor(entry.color ?? '#1f1f1f', false)"),
  blankExportSource.match(/fill="#ffffff"|fillStyle = '#ffffff'|paperInkColor[^\n]*/gu))

globalThis.window = realWindow

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`PAPER MODE FAILED (${failures})`)
  process.exit(1)
}
console.log('paper mode ok')
