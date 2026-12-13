/**
 * The pen width and the eraser pad are remembered, together.
 *
 *   node test/ink-style.test.mjs
 *
 * Both panes read one JSON record, `pdfdesk:ink-style`. The defects this
 * guards: the widths resetting on every mount (the reader's eraser and pen were
 * `useState` defaults, so going to the shelf or switching panes brought 2px/14px
 * back), the two panes each keeping their own defaults, a stored value outside
 * the sliders' range, a body that does not parse, and the two fields
 * overwriting each other in one record.
 *
 * Plain Node, no browser: `window` is a fake with a Map-backed `localStorage`.
 * The hook itself is React state and is not rendered here — its behaviour comes
 * from `readInkStyle`/`writeInkStyle`/`subscribeInkStyle`, which are what the
 * hook calls and what the two panes share.
 */
import { readFileSync } from 'node:fs'

import { clientFiles } from '../scripts/client-source.mjs'
import {
  ERASE_SIZE,
  ERASE_SIZE_MAX,
  ERASE_SIZE_MIN,
  PEN_WIDTH,
  PEN_WIDTH_MAX,
  PEN_WIDTH_MIN,
  clampEraseSize,
  clampPenWidth,
  readInkStyle,
  subscribeInkStyle,
  writeInkStyle,
} from '../src/client/features/settings/ink-style.js'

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

const KEY = 'pdfdesk:ink-style'
const modulePath = new URL('../src/client/features/settings/ink-style.js', import.meta.url)

/** A `localStorage` that keeps its values, so a remount reads what a write left. */
function createStorage() {
  const data = new Map()
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => {
      data.set(key, String(value))
    },
    removeItem: key => {
      data.delete(key)
    },
  }
}

const originalWindow = globalThis.window
const page = createStorage()
globalThis.window = { localStorage: page }

/* ------------------------------------------------------------- defaults -- */

ok('the sliders and their defaults are the ones the panels show',
  PEN_WIDTH === 2 && PEN_WIDTH_MIN === 1 && PEN_WIDTH_MAX === 10
  && ERASE_SIZE === 14 && ERASE_SIZE_MIN === 8 && ERASE_SIZE_MAX === 40,
  { PEN_WIDTH, PEN_WIDTH_MIN, PEN_WIDTH_MAX, ERASE_SIZE, ERASE_SIZE_MIN, ERASE_SIZE_MAX })

const fresh = readInkStyle()
ok('nothing stored reads the defaults, as a fresh copy',
  fresh.penWidth === 2 && fresh.eraseSize === 14
  && readInkStyle() !== fresh && readInkStyle().penWidth === 2,
  fresh)

/* ------------------------------------------------------- write and read -- */

const roundTrip = writeInkStyle({ penWidth: 6 })
ok('one field writes and reads back',
  roundTrip.penWidth === 6 && roundTrip.eraseSize === 14
  && readInkStyle().penWidth === 6 && readInkStyle().eraseSize === 14,
  { roundTrip, stored: page.data.get(KEY) })
ok('the whole record is one JSON body under the one key',
  page.data.size === 1 && JSON.stringify(JSON.parse(page.data.get(KEY))) === JSON.stringify({ penWidth: 6, eraseSize: 14 }),
  [...page.data.entries()])

const merged = writeInkStyle({ eraseSize: 26 })
ok('the second field merges instead of overwriting the first',
  merged.penWidth === 6 && merged.eraseSize === 26
  && JSON.stringify(JSON.parse(page.data.get(KEY))) === JSON.stringify({ penWidth: 6, eraseSize: 26 }),
  { merged, stored: page.data.get(KEY) })
ok('the write returns exactly what a remount would read',
  JSON.stringify(writeInkStyle({ penWidth: 3 })) === JSON.stringify(readInkStyle()), readInkStyle())

/* --------------------------------------------------------------- clamp -- */

ok('a pen width outside 1–10 is clamped, not kept',
  clampPenWidth(0) === 1 && clampPenWidth(-3) === 1 && clampPenWidth(11) === 10 && clampPenWidth(99) === 10,
  [clampPenWidth(0), clampPenWidth(-3), clampPenWidth(11), clampPenWidth(99)])
ok('a pen width is stored whole and accepts a string',
  clampPenWidth(5.6) === 6 && clampPenWidth('7') === 7,
  [clampPenWidth(5.6), clampPenWidth('7')])
ok('a pen width that is not a number keeps the default',
  clampPenWidth('x') === 2 && clampPenWidth(undefined) === 2 && clampPenWidth(Number.NaN) === 2,
  [clampPenWidth('x'), clampPenWidth(undefined), clampPenWidth(Number.NaN)])
ok('an eraser pad outside 8–40 is clamped, not kept',
  clampEraseSize(2) === 8 && clampEraseSize(41) === 40 && clampEraseSize(100) === 40,
  [clampEraseSize(2), clampEraseSize(41), clampEraseSize(100)])
ok('an eraser pad is stored whole and falls back when unreadable',
  clampEraseSize(14.4) === 14 && clampEraseSize('x') === 14,
  [clampEraseSize(14.4), clampEraseSize('x')])
const clampedWrite = writeInkStyle({ penWidth: 99, eraseSize: 100 })
ok('a write clamps before storing',
  clampedWrite.penWidth === 10 && clampedWrite.eraseSize === 40
  && JSON.stringify(JSON.parse(page.data.get(KEY))) === JSON.stringify({ penWidth: 10, eraseSize: 40 }),
  { clampedWrite, stored: page.data.get(KEY) })

/* ------------------------------------------------------ bad stored body -- */

for (const body of ['{oops', '', '[]', 'null', '"8"', '42', 'true']) {
  page.data.set(KEY, body)
  const read = readInkStyle()
  ok(`a stored body ${JSON.stringify(body)} reads as the defaults`,
    read.penWidth === 2 && read.eraseSize === 14, { body, read })
}

page.data.set(KEY, '{"penWidth":99,"eraseSize":2}')
const outOfRange = readInkStyle()
ok('a hand-edited body is clamped on read, not trusted',
  outOfRange.penWidth === 10 && outOfRange.eraseSize === 8, outOfRange)

page.data.set(KEY, '{"penWidth":5}')
const partial = readInkStyle()
ok('a body with one field keeps the default for the other',
  partial.penWidth === 5 && partial.eraseSize === 14, partial)

page.data.set(KEY, '{"eraseSize":30}')
const partialTwo = readInkStyle()
ok('the other field alone is honoured too',
  partialTwo.penWidth === 2 && partialTwo.eraseSize === 30, partialTwo)

/* ---------------------------------------------------------- two panes -- */

page.data.clear()
page.data.set(KEY, JSON.stringify({ penWidth: 4, eraseSize: 18 }))
const readerPane = []
const sidePane = []
const stopSide = subscribeInkStyle(style => sidePane.push(style))
const stopReader = subscribeInkStyle(style => readerPane.push(style))
const shared = writeInkStyle({ penWidth: 9 })
ok('one write reaches both panes, with the same record',
  readerPane.length === 1 && sidePane.length === 1
  && readerPane[0].penWidth === 9 && sidePane[0].penWidth === 9
  && readerPane[0].eraseSize === 18 && sidePane[0].eraseSize === 18,
  { readerPane, sidePane, shared })
writeInkStyle({ penWidth: 9 })
ok('a repeated value still notifies, so neither pane is stranded',
  readerPane.length === 2 && sidePane.length === 2,
  { reader: readerPane.length, side: sidePane.length })

stopSide()
writeInkStyle({ eraseSize: 24 })
ok('an unmounted pane stops following while the other keeps up',
  readerPane.length === 3 && sidePane.length === 2
  && readerPane[2].penWidth === 9 && readerPane[2].eraseSize === 24,
  { reader: readerPane.length, side: sidePane.length })
stopReader()
writeInkStyle({ penWidth: 5 })
ok('with both unmounted a write only touches storage',
  readerPane.length === 3 && sidePane.length === 2 && JSON.parse(page.data.get(KEY)).penWidth === 5,
  { reader: readerPane.length, side: sidePane.length })

/* ------------------------------------------- remount and refused store -- */

page.data.set(KEY, JSON.stringify({ penWidth: 7, eraseSize: 30 }))
const remounted = (await import(`${modulePath.href}?remount=1`)).readInkStyle()
ok('a remount (new module instance, same storage) starts from the stored record',
  remounted.penWidth === 7 && remounted.eraseSize === 30, remounted)
page.data.clear()
const restarted = (await import(`${modulePath.href}?restart=1`)).readInkStyle()
ok('with the record gone a restart reads the defaults again',
  restarted.penWidth === 2 && restarted.eraseSize === 14 && page.data.size === 0, { restarted, size: page.data.size })

globalThis.window = {
  localStorage: {
    getItem: () => null,
    setItem: () => {
      throw new Error('quota')
    },
  },
}
let refused = null
let threw = false
try {
  writeInkStyle({ penWidth: 4 })
  refused = writeInkStyle({ eraseSize: 22 })
} catch {
  threw = true
}
ok('a storage that refuses writes keeps both fields for this visit',
  threw === false && refused.penWidth === 4 && refused.eraseSize === 22
  && readInkStyle().penWidth === 4 && readInkStyle().eraseSize === 22,
  { threw, refused })
globalThis.window = { localStorage: page }

/* ------------------------------------------------------ the two panes -- */

const readerText = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
const sideText = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
const keysText = readFileSync(new URL('../src/client/shared/storage-keys.js', import.meta.url), 'utf8')
const hookText = readFileSync(modulePath, 'utf8')

ok('the reader derives both widths from the hook',
  readerText.includes("import { useInkStyle } from '../settings/ink-style.js'")
  && /const \[inkStyle, setInkStyle\] = useInkStyle\(\)/u.test(readerText)
  && /const annotWidth = inkStyle\.penWidth/u.test(readerText)
  && /const annotEraseSize = inkStyle\.eraseSize/u.test(readerText),
  readerText.match(/useInkStyle[^\n]*/u))
ok('the reader writes each slider change through the hook',
  /const setAnnotWidth = value => setInkStyle\(\{ penWidth: value \}\)/u.test(readerText)
  && /const setAnnotEraseSize = value => setInkStyle\(\{ eraseSize: value \}\)/u.test(readerText),
  readerText.match(/setInkStyle\(\{[^}]*\}/gu))
ok('the reader no longer has per-mount width defaults',
  !readerText.includes('useState(2)') && !readerText.includes('useState(14)'),
  readerText.match(/useState\((?:2|14)\)/gu))
ok('the preview derives its pen width from the same hook',
  sideText.includes("import { useInkStyle } from '../settings/ink-style.js'")
  && /const \[sideInkStyle, setSideInkStyle\] = useInkStyle\(\)/u.test(sideText)
  && /const sideWidth = sideInkStyle\.penWidth/u.test(sideText)
  && /const setSideWidth = value => setSideInkStyle\(\{ penWidth: value \}\)/u.test(sideText)
  && !sideText.includes('useState(2)'),
  sideText.match(/sideInkStyle[^\n]*/u))
ok('the pen slider still offers 1–10 in both panes',
  (readerText.match(/min: 1, max: 10, step: 1/gu) ?? []).length >= 1
  && (sideText.match(/min: 1, max: 10, step: 1/gu) ?? []).length >= 1,
  { reader: (readerText.match(/min: 1, max: 10, step: 1/gu) ?? []).length, side: (sideText.match(/min: 1, max: 10, step: 1/gu) ?? []).length })
ok('the eraser slider still offers 8–40',
  readerText.includes('min: 8, max: 40, step: 2'),
  readerText.match(/min: 8, max: 40[^\n]*/u))
ok('the preview derives its eraser pad from the same hook',
  /const sideEraseSize = sideInkStyle\.eraseSize/u.test(sideText)
  && /const setSideEraseSize = value => setSideInkStyle\(\{ eraseSize: value \}\)/u.test(sideText)
  && sideText.includes("format('annotEraseSize')")
  && !sideText.includes('useState(14)'),
  sideText.match(/sideEraseSize[^\n]*/u))
ok('the preview eraser slider offers the same 8–40 pad in steps of 2',
  /type: 'range', min: 8, max: 40, step: 2,/u.test(sideText)
  && /value: sideEraseSize,/u.test(sideText),
  sideText.match(/min: 8, max: 40[^\n]*/u))
ok('the preview erases to that pad, not to each stroke width',
  /const eraseReach = \(\) => inkEraseReach\(sideEraseSize, boxSize\.current\.width\)/u.test(sideText)
  && /const eraseHit = \(entry, point\) => inkHit\(entry, point, eraseReach\)/u.test(sideText)
  && !sideText.includes('eraseToleranceFor'),
  sideText.match(/eraseReach[^\n]*/u))
ok('the key is registered once, with the pdfdesk prefix',
  keysText.includes("const INK_STYLE_KEY = 'pdfdesk:ink-style'")
  && /export \{[\s\S]*\n  INK_STYLE_KEY,[\s\S]*\}/u.test(keysText),
  KEY)
ok('the hook reads, writes and broadcasts through the shared functions',
  hookText.includes('useState(readInkStyle)') && hookText.includes('const written = writeInkStyle(patch)')
  && hookText.includes('const stop = subscribeInkStyle(follow)')
  && hookText.includes("window.addEventListener('storage', onStorage)")
  && hookText.includes('stop()'),
  hookText.match(/subscribeInkStyle\([^)]*\)/gu))

/* ---------------------------------------------- the key stays in one place -- */

const spellings = clientFiles().filter(path => readFileSync(path, 'utf8').includes(KEY))
ok('only the key table spells the key', spellings.length === 1 && spellings[0].endsWith(`storage-keys.js`), spellings)
const readers = clientFiles().filter(path => readFileSync(path, 'utf8').includes('INK_STYLE_KEY'))
ok('only the key table and the hook name the constant',
  readers.length === 2
  && readers.some(path => path.endsWith(`storage-keys.js`))
  && readers.some(path => path.endsWith(`ink-style.js`)),
  readers)

globalThis.window = originalWindow

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`INK STYLE FAILED (${failures})`)
  process.exit(1)
}
console.log('ink style ok')
