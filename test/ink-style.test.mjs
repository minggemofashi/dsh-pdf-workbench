/**
 * All annotation style preferences are remembered in one live record.
 *
 *   node test/ink-style.test.mjs
 *
 * The record under `pdfdesk:ink-style` now covers pen ink/width, highlighter
 * form/ink/width, eraser pad and the complete next-note style. Both PDF panes
 * and blank sheets read and write this same record, so a change made once (for
 * example a font size) updates every mounted surface and survives remounts;
 * changing one field must never reset the others. Old single-purpose keys are
 * read as migration fallbacks only.
 *
 * Plain Node with a Map-backed fake localStorage; the React hook delegates to
 * the read/write/subscribe functions tested here.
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
  clampNoteSize,
  clampPenWidth,
  defaultInkStyle,
  readInkStyle,
  subscribeInkStyle,
  writeInkStyle,
} from '../src/client/features/settings/ink-style.js'

let checks = 0
let failures = 0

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
const HIGHLIGHT_KEY = 'pdfdesk:highlight-width'
const FONT_KEY = 'pdfdesk:note-font'
const SIZE_KEY = 'pdfdesk:note-size'
const modulePath = new URL('../src/client/features/settings/ink-style.js', import.meta.url)

function createStorage() {
  const data = new Map()
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)) },
    removeItem: key => { data.delete(key) },
  }
}

const originalWindow = globalThis.window
const page = createStorage()
globalThis.window = { localStorage: page }

/* ------------------------------------------------------------- defaults -- */

ok('the sliders and their defaults are unchanged',
  PEN_WIDTH === 2 && PEN_WIDTH_MIN === 1 && PEN_WIDTH_MAX === 10
  && ERASE_SIZE === 14 && ERASE_SIZE_MIN === 8 && ERASE_SIZE_MAX === 40,
  { PEN_WIDTH, PEN_WIDTH_MIN, PEN_WIDTH_MAX, ERASE_SIZE, ERASE_SIZE_MIN, ERASE_SIZE_MAX })

const fresh = readInkStyle()
ok('nothing stored reads the complete defaults as a fresh copy',
  fresh !== readInkStyle() && fresh.noteStyle !== readInkStyle().noteStyle
  && fresh.penWidth === 2 && fresh.eraseSize === 14
  && fresh.penColor === '#1f1f1f' && fresh.highlight === false
  && fresh.highlightColor === '#f2c94c' && fresh.highlightWidth === 22
  && fresh.noteStyle.fontSize === 14 && fresh.noteStyle.fontFamily === 'normal'
  && fresh.noteStyle.color === '#1f1f1f' && fresh.noteStyle.textAlign === 'left'
  && fresh.noteStyle.fontWeight === 'normal' && fresh.noteStyle.fontStyle === 'normal',
  fresh)

/* ------------------------------------------------------- write and read -- */

const roundTrip = writeInkStyle({ penWidth: 6 })
ok('one field writes and reads back without resetting any other field',
  roundTrip.penWidth === 6 && roundTrip.eraseSize === 14 && roundTrip.penColor === '#1f1f1f'
  && roundTrip.noteStyle.fontSize === 14 && roundTrip.noteStyle.fontFamily === 'normal'
  && readInkStyle().penWidth === 6 && readInkStyle().noteStyle.fontSize === 14,
  { roundTrip, stored: page.data.get(KEY) })
ok('the whole record is one JSON body under the one key',
  page.data.size === 1 && JSON.stringify(JSON.parse(page.data.get(KEY))) === JSON.stringify(roundTrip),
  [...page.data.entries()])

const merged = writeInkStyle({ eraseSize: 26 })
ok('the second field merges instead of overwriting the first',
  merged.penWidth === 6 && merged.eraseSize === 26 && readInkStyle().penWidth === 6,
  { merged, stored: page.data.get(KEY) })
ok('the write returns exactly what a remount would read',
  JSON.stringify(writeInkStyle({ penWidth: 3 })) === JSON.stringify(readInkStyle()), readInkStyle())

/* ------------------------------------------------ pen ink and highlight -- */

const inked = writeInkStyle({ penColor: '#2F6DF6' })
ok('pen colour is normalized and stored globally',
  inked.penColor === '#2f6df6' && readInkStyle().penColor === '#2f6df6', inked.penColor)
ok('an unreadable pen colour keeps the last valid colour',
  writeInkStyle({ penColor: 'not-a-colour' }).penColor === '#2f6df6', readInkStyle().penColor)

const marked = writeInkStyle({ highlight: true, highlightColor: '#79B8F3', highlightWidth: 30 })
ok('the highlighter form, ink and width persist together with the pen',
  marked.highlight === true && marked.highlightColor === '#79b8f3' && marked.highlightWidth === 30
  && marked.penColor === '#2f6df6' && marked.penWidth === 3,
  marked)
const plain = writeInkStyle({ highlight: false, highlightWidth: 99 })
ok('turning the highlighter off keeps its remembered ink/width; widths clamp to 12–40',
  plain.highlight === false && plain.highlightColor === '#79b8f3' && plain.highlightWidth === 40,
  plain)
ok('a non-boolean highlight flag falls back to false',
  writeInkStyle({ highlight: 'yes' }).highlight === false, readInkStyle().highlight)
writeInkStyle({ highlight: true })

/* ------------------------------------------------------------- note style -- */

const notes = writeInkStyle({
  noteStyle: {
    fontSize: 30, fontFamily: 'song', color: '#C0392B',
    textAlign: 'center', fontWeight: 'bold', fontStyle: 'italic',
  },
})
ok('the complete text style is remembered in the same record',
  notes.noteStyle.fontSize === 30 && notes.noteStyle.fontFamily === 'song'
  && notes.noteStyle.color === '#c0392b' && notes.noteStyle.textAlign === 'center'
  && notes.noteStyle.fontWeight === 'bold' && notes.noteStyle.fontStyle === 'italic'
  && notes.penColor === '#2f6df6' && notes.penWidth === 3,
  notes.noteStyle)
const resized = writeInkStyle({ noteStyle: { fontSize: 35 } })
ok('changing only the font size leaves family/colour/emphasis/alignment intact',
  resized.noteStyle.fontSize === 35 && resized.noteStyle.fontFamily === 'song'
  && resized.noteStyle.color === '#c0392b' && resized.noteStyle.textAlign === 'center'
  && resized.noteStyle.fontWeight === 'bold' && resized.noteStyle.fontStyle === 'italic',
  resized.noteStyle)
const badNotes = writeInkStyle({
  noteStyle: { fontSize: 'x', fontFamily: 'missing', color: 'oops', textAlign: 'justify', fontWeight: '900', fontStyle: 'oblique' },
})
ok('unreadable note-style fields keep the last valid values',
  badNotes.noteStyle.fontSize === 35 && badNotes.noteStyle.fontFamily === 'song'
  && badNotes.noteStyle.color === '#c0392b' && badNotes.noteStyle.textAlign === 'center'
  && badNotes.noteStyle.fontWeight === 'bold' && badNotes.noteStyle.fontStyle === 'italic',
  badNotes.noteStyle)
writeInkStyle({ noteStyle: { fontSize: 0 } })
ok('a present numeric size outside 12–48 clamps, while unreadable text falls back',
  readInkStyle().noteStyle.fontSize === 12 && clampNoteSize(99) === 48
  && clampNoteSize(17.6) === 18 && clampNoteSize('21') === 21,
  { size: readInkStyle().noteStyle.fontSize, clamp: clampNoteSize(99) })
writeInkStyle({ noteStyle: { fontSize: 28 } })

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
  && JSON.parse(page.data.get(KEY)).penWidth === 10 && JSON.parse(page.data.get(KEY)).eraseSize === 40,
  { clampedWrite, stored: page.data.get(KEY) })

/* ------------------------------------------------------ bad stored body -- */

for (const body of ['{oops', '', '[]', 'null', '"8"', '42', 'true']) {
  page.data.set(KEY, body)
  const read = readInkStyle()
  ok(`a stored body ${JSON.stringify(body)} reads as the defaults`,
    read.penWidth === 2 && read.eraseSize === 14 && read.penColor === '#1f1f1f'
    && read.noteStyle.fontSize === 14 && read.noteStyle.fontFamily === 'normal', { body, read })
}

page.data.set(KEY, '{"penWidth":99,"eraseSize":2,"highlightWidth":1,"penColor":"#ABC","highlight":true,"noteStyle":{"fontSize":99,"fontFamily":"mono"}}')
const sanitized = readInkStyle()
ok('a hand-edited body is clamped and normalized on read',
  sanitized.penWidth === 10 && sanitized.eraseSize === 8
  && sanitized.highlightWidth === 12 && sanitized.penColor === '#aabbcc'
  && sanitized.highlight === true && sanitized.noteStyle.fontSize === 48
  && sanitized.noteStyle.fontFamily === 'mono' && sanitized.noteStyle.color === '#1f1f1f',
  sanitized)

page.data.set(KEY, '{"penWidth":5}')
const partial = readInkStyle()
ok('a body with only old fields keeps the defaults/migrated values for every other field',
  partial.penWidth === 5 && partial.eraseSize === 14 && partial.penColor === '#1f1f1f'
  && partial.highlight === false && partial.highlightWidth === 22
  && partial.noteStyle.fontSize === 14 && partial.noteStyle.fontFamily === 'normal', partial)

/* ---------------------------------------------------------- two panes -- */

page.data.clear()
page.data.set(KEY, JSON.stringify(writeInkStyle({ penWidth: 4, eraseSize: 18 })))
const readerPane = []
const sidePane = []
const stopSide = subscribeInkStyle(style => sidePane.push(style))
const stopReader = subscribeInkStyle(style => readerPane.push(style))
const shared = writeInkStyle({ penWidth: 9, noteStyle: { fontSize: 31 } })
ok('one write reaches every surface, including nested note style changes',
  readerPane.length === 1 && sidePane.length === 1
  && readerPane[0].penWidth === 9 && sidePane[0].penWidth === 9
  && readerPane[0].noteStyle.fontSize === 31 && sidePane[0].noteStyle.fontSize === 31
  && readerPane[0].eraseSize === 18 && sidePane[0].eraseSize === 18,
  { readerPane, sidePane, shared })
writeInkStyle({ penWidth: 9 })
ok('a repeated value still notifies, so no surface is stranded',
  readerPane.length === 2 && sidePane.length === 2,
  { reader: readerPane.length, side: sidePane.length })

stopSide()
writeInkStyle({ noteStyle: { fontFamily: 'hei' } })
ok('an unmounted pane stops following while the other keeps up with a nested edit',
  readerPane.length === 3 && sidePane.length === 2
  && readerPane[2].noteStyle.fontFamily === 'hei' && readerPane[2].noteStyle.fontSize === 31
  && readerPane[2].penWidth === 9,
  { reader: readerPane.length, side: sidePane.length, last: readerPane[2] })
stopReader()
writeInkStyle({ penWidth: 5, highlight: true, highlightColor: '#7ed492' })
ok('with both unmounted a write only touches storage',
  readerPane.length === 3 && sidePane.length === 2
  && JSON.parse(page.data.get(KEY)).penWidth === 5
  && JSON.parse(page.data.get(KEY)).highlight === true
  && JSON.parse(page.data.get(KEY)).noteStyle.fontFamily === 'hei',
  page.data.get(KEY))

/* ------------------------------------------- remount and refused store -- */

page.data.set(KEY, JSON.stringify(writeInkStyle({ penWidth: 7, eraseSize: 30, noteStyle: { fontSize: 42 } })))
const remounted = (await import(`${modulePath.href}?remount=1`)).readInkStyle()
ok('a remount (new module instance, same storage) starts from the full stored record',
  remounted.penWidth === 7 && remounted.eraseSize === 30 && remounted.noteStyle.fontSize === 42,
  remounted)
page.data.clear()
const restarted = (await import(`${modulePath.href}?restart=1`)).readInkStyle()
ok('with the record gone a restart reads the defaults again',
  restarted.penWidth === 2 && restarted.eraseSize === 14
  && restarted.noteStyle.fontSize === 14 && page.data.size === 0, { restarted, size: page.data.size })

/* ----------------------------------------------------- legacy migration -- */

page.data.clear()
page.data.set(FONT_KEY, 'song')
page.data.set(SIZE_KEY, '27')
page.data.set(HIGHLIGHT_KEY, '33')
const migrated = (await import(`${modulePath.href}?legacy=1`)).readInkStyle()
ok('old font/size/highlighter-width keys seed a profile with no style record',
  migrated.noteStyle.fontFamily === 'song' && migrated.noteStyle.fontSize === 27
  && migrated.highlightWidth === 33 && migrated.penWidth === 2 && migrated.eraseSize === 14,
  migrated)
const migratedWriter = await import(`${modulePath.href}?legacy=2`)
const afterMigrationWrite = migratedWriter.writeInkStyle({ penWidth: 6 })
ok('the first new write stores one full record and keeps the migrated values',
  afterMigrationWrite.penWidth === 6 && afterMigrationWrite.noteStyle.fontFamily === 'song'
  && afterMigrationWrite.noteStyle.fontSize === 27 && afterMigrationWrite.highlightWidth === 33
  && JSON.parse(page.data.get(KEY)).noteStyle.fontSize === 27,
  { afterMigrationWrite, stored: page.data.get(KEY) })

page.data.clear()
page.data.set(KEY, '{"penWidth":4,"eraseSize":18}')
page.data.set(SIZE_KEY, '28')
const partlyOld = (await import(`${modulePath.href}?legacy=3`)).readInkStyle()
ok('a record from the pen-width-only build fills its missing note style from the old note key',
  partlyOld.penWidth === 4 && partlyOld.eraseSize === 18 && partlyOld.noteStyle.fontSize === 28,
  partlyOld)

globalThis.window = {
  localStorage: {
    getItem: () => null,
    setItem: () => { throw new Error('quota') },
  },
}
const blockedModule = await import(`${modulePath.href}?blocked=1`)
let refused = null
let threw = false
try {
  blockedModule.writeInkStyle({ penWidth: 4 })
  refused = blockedModule.writeInkStyle({ eraseSize: 22, noteStyle: { fontSize: 33 } })
} catch {
  threw = true
}
ok('a storage that refuses writes keeps every field for this visit',
  threw === false && refused.penWidth === 4 && refused.eraseSize === 22
  && refused.noteStyle.fontSize === 33
  && blockedModule.readInkStyle().penWidth === 4 && blockedModule.readInkStyle().noteStyle.fontSize === 33,
  { threw, refused })
globalThis.window = { localStorage: page }

/* --------------------------------------------------- source wiring -- */

const readerText = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
const sideText = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
const blankText = readFileSync(new URL('../src/client/features/blanks/blanks.js', import.meta.url), 'utf8')
const keysText = readFileSync(new URL('../src/client/shared/storage-keys.js', import.meta.url), 'utf8')
const hookText = readFileSync(modulePath, 'utf8')

ok('the reader derives ink, width, highlight and eraser from the one hook',
  readerText.includes("import { useInkStyle } from '../settings/ink-style.js'")
  && /const \[inkStyle, setInkStyle\] = useInkStyle\(\)/u.test(readerText)
  && /const annotColor = inkStyle\.penColor/u.test(readerText)
  && /const annotWidth = inkStyle\.penWidth/u.test(readerText)
  && /const annotEraseSize = inkStyle\.eraseSize/u.test(readerText)
  && /const annotHighlight = inkStyle\.highlight/u.test(readerText)
  && /const annotHighlightColor = inkStyle\.highlightColor/u.test(readerText)
  && /const annotHighlightWidth = inkStyle\.highlightWidth/u.test(readerText),
  readerText.match(/useInkStyle[^\n]*/u))
ok('the reader writes every control through the hook instead of local state/defaults',
  /const setAnnotColor = value => setInkStyle\(\{ penColor: value \}\)/u.test(readerText)
  && /const setAnnotWidth = value => setInkStyle\(\{ penWidth: value \}\)/u.test(readerText)
  && /const setAnnotEraseSize = value => setInkStyle\(\{ eraseSize: value \}\)/u.test(readerText)
  && /const setAnnotHighlight = value => setInkStyle\(\{ highlight: value === true \}\)/u.test(readerText)
  && /const setAnnotHighlightColor = value => setInkStyle\(\{ highlightColor: value \}\)/u.test(readerText)
  && /const setAnnotHighlightWidth = value => setInkStyle\(\{ highlightWidth: value \}\)/u.test(readerText)
  && !readerText.includes("useState('#1f1f1f')") && !readerText.includes('useHighlightWidth')
  && !readerText.includes('useState(2)') && !readerText.includes('useState(14)'),
  readerText.match(/setAnnot(?:Color|Width|EraseSize|Highlight|HighlightColor|HighlightWidth)[^\n]*/gu))
ok('the preview derives the same full style from the same hook',
  sideText.includes("import { useInkStyle } from '../settings/ink-style.js'")
  && /const \[sideInkStyle, setSideInkStyle\] = useInkStyle\(\)/u.test(sideText)
  && /const sideColor = sideInkStyle\.penColor/u.test(sideText)
  && /const sideWidth = sideInkStyle\.penWidth/u.test(sideText)
  && /const sideEraseSize = sideInkStyle\.eraseSize/u.test(sideText)
  && /const sideHighlight = sideInkStyle\.highlight/u.test(sideText)
  && /const sideHighlightColor = sideInkStyle\.highlightColor/u.test(sideText)
  && /const sideHighlightWidth = sideInkStyle\.highlightWidth/u.test(sideText)
  && !sideText.includes("useState('#1f1f1f')") && !sideText.includes('useHighlightWidth')
  && !sideText.includes('useState(2)') && !sideText.includes('useState(14)'),
  sideText.match(/sideInkStyle[^\n]*/u))
ok('blank sheets use the same record for ink, width and the next note style',
  blankText.includes("import { clampNoteSize, readInkStyle, useInkStyle, writeInkStyle } from '../settings/ink-style.js'")
  && /const \[inkStyle, setInkStyle\] = useInkStyle\(\)/u.test(blankText)
  && /const color = inkStyle\.penColor/u.test(blankText)
  && /const width = inkStyle\.penWidth/u.test(blankText)
  && /const noteStyle = inkStyle\.noteStyle/u.test(blankText)
  && /setInkStyle\(\{ noteStyle: \{ fontSize: next \} \}\)/u.test(blankText)
  && !blankText.includes("useState('#1f1f1f')") && !blankText.includes('useState(2)')
  && !blankText.includes('useState(() => defaultNoteStyle())'),
  blankText.match(/inkStyle\.(?:penColor|penWidth|noteStyle)/gu))
ok('note text editing in both PDF panes writes through the shared note style',
  (readerText.match(/setNoteStyle\(patch\)/gu) ?? []).length >= 1
  && (sideText.match(/setNoteStyle\(patch\)/gu) ?? []).length >= 1
  && !readerText.includes('writeNoteFont(') && !readerText.includes('writeNoteSize(')
  && !sideText.includes('writeNoteFont(') && !sideText.includes('writeNoteSize('),
  { reader: (readerText.match(/setNoteStyle\(patch\)/gu) ?? []).length, side: (sideText.match(/setNoteStyle\(patch\)/gu) ?? []).length })
ok('editing an existing note also updates the remembered style (font size stays last-changed)',
  readerText.includes('const notePatch = {}')
  && readerText.includes("for (const key of ['fontSize', 'fontFamily', 'color', 'textAlign', 'fontWeight', 'fontStyle'])")
  && readerText.includes('if (Object.keys(notePatch).length > 0) setNoteStyle(notePatch)'),
  readerText.slice(readerText.indexOf('const patchSelection ='), readerText.indexOf('const patchSelection =') + 900))
ok('the ink-state hook derives noteStyle from the global hook and writes it back',
  readFileSync(new URL('../src/client/features/ink/state.js', import.meta.url), 'utf8').includes('const noteStyle = inkStyle.noteStyle')
  && readFileSync(new URL('../src/client/features/ink/state.js', import.meta.url), 'utf8').includes('setInkStyle({ noteStyle: patch })'))
ok('the pen slider still offers 1–10 in both panes',
  (readerText.match(/min: 1, max: 10, step: 1/gu) ?? []).length >= 1
  && (sideText.match(/min: 1, max: 10, step: 1/gu) ?? []).length >= 1,
  { reader: (readerText.match(/min: 1, max: 10, step: 1/gu) ?? []).length, side: (sideText.match(/min: 1, max: 10, step: 1/gu) ?? []).length })
ok('the eraser slider still offers 8–40',
  readerText.includes('min: 8, max: 40, step: 2'),
  readerText.match(/min: 8, max: 40[^\n]*/u))
ok('the preview eraser slider offers the same 8–40 pad in steps of 2',
  /type: 'range', min: 8, max: 40, step: 2,/u.test(sideText)
  && /value: sideEraseSize,/u.test(sideText),
  sideText.match(/min: 8, max: 40[^\n]*/u))
ok('the preview erases to that pad, not to each stroke width',
  /const eraseReach = \(\) => inkEraseReach\(sideEraseSize, boxSize\.current\.width\)/u.test(sideText)
  && /const eraseHit = \(entry, point\) => inkHit\(entry, point, eraseReach\)/u.test(sideText)
  && !sideText.includes('eraseToleranceFor'),
  sideText.match(/eraseReach[^\n]*/u))
ok('all three keys are registered once in the key table',
  keysText.includes("const INK_STYLE_KEY = 'pdfdesk:ink-style'")
  && keysText.includes("const HIGHLIGHT_WIDTH_KEY = 'pdfdesk:highlight-width'")
  && keysText.includes("const NOTE_FONT_KEY = 'pdfdesk:note-font'")
  && keysText.includes("const NOTE_SIZE_KEY = 'pdfdesk:note-size'")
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
ok('only the key table spells the key', spellings.length === 1 && spellings[0].endsWith('storage-keys.js'), spellings)
const readers = clientFiles().filter(path => readFileSync(path, 'utf8').includes('INK_STYLE_KEY'))
ok('only the key table and the hook name the constant',
  readers.length === 2
  && readers.some(path => path.endsWith('storage-keys.js'))
  && readers.some(path => path.endsWith('ink-style.js')),
  readers)
ok('old width-only/note-only hooks delegate to the one record instead of writing their old keys',
  hookText.includes('legacyInkStyle()')
  && (() => {
    const legacyHighlight = readFileSync(new URL('../src/client/features/settings/highlight.js', import.meta.url), 'utf8')
    return legacyHighlight.includes("import { readInkStyle, useInkStyle, writeInkStyle } from './ink-style.js'")
      && legacyHighlight.includes("import { HIGHLIGHT_WIDTH_EVENT } from '../../shared/events.js'")
      && legacyHighlight.includes('window.dispatchEvent(new CustomEvent(HIGHLIGHT_WIDTH_EVENT')
      && legacyHighlight.includes('const written = writeHighlightWidth(next)')
  })())

globalThis.window = originalWindow

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`INK STYLE FAILED (${failures})`)
  process.exit(1)
}
console.log('ink style ok')
