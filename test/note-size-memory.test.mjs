/**
 * Note-text size is remembered, like the note font.
 *
 *   node test/note-size-memory.test.mjs
 *
 * A plain Node test with a Map-backed localStorage: the reader and the
 * whiteboard both start new notes from `defaultNoteStyle()`, so the stored
 * size must round-trip there; a bad or out-of-range body falls back/clamps.
 * The wiring is checked in source because the sliders themselves are React.
 */
import { readFileSync } from 'node:fs'

import { NOTE_SIZE_MAX, NOTE_SIZE_MIN, NOTE_SIZES } from '../src/client/features/ink/controls.js'
import {
  clampNoteSize,
  defaultNoteStyle,
  readNoteSize,
  writeNoteSize,
} from '../src/client/features/blanks/blanks.js'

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

const KEY = 'pdfdesk:note-size'
function createStorage() {
  const data = new Map()
  return {
    data,
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)) },
  }
}

const originalWindow = globalThis.window
const page = createStorage()
globalThis.window = { localStorage: page }

ok('the size slider and its clamp share a 12–48 range with a 14px default',
  NOTE_SIZE_MIN === 12 && NOTE_SIZE_MAX === 48 && NOTE_SIZES[0] === 14,
  { NOTE_SIZE_MIN, NOTE_SIZE_MAX, first: NOTE_SIZES[0] })

ok('nothing stored reads the 14px default', readNoteSize() === 14, readNoteSize())
ok('a stored size is read back',
  (writeNoteSize(22), page.data.get(KEY) === '22' && readNoteSize() === 22),
  [...page.data.entries()])
ok('a new note takes its size from the remembered value',
  defaultNoteStyle().fontSize === 22, defaultNoteStyle())
ok('a stored size outside the slider range is clamped',
  (page.data.set(KEY, '99'), readNoteSize() === 48)
  && (page.data.set(KEY, '2'), readNoteSize() === 12),
  readNoteSize())
ok('a stored size is rounded to whole pixels',
  clampNoteSize(17.6) === 18 && clampNoteSize('21') === 21, [clampNoteSize(17.6), clampNoteSize('21')])
ok('an unreadable stored size falls back to 14px',
  ['', 'x', 'NaN'].every(body => (page.data.set(KEY, body), readNoteSize() === 14)),
  [...page.data.values()])
for (const bad of ['x', '', null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
  writeNoteSize(bad)
  if (!(readNoteSize() === 14)) {
    failures += 1
    console.log(`FAIL  writeNoteSize(${String(bad)}) left the default intact`)
  } else checks += 1
}

const savedWindow = globalThis.window
globalThis.window = { get localStorage() { throw new Error('denied') } }
ok('blocked storage still reads the default and does not throw',
  readNoteSize() === 14 && defaultNoteStyle().fontSize === 14
  && (writeNoteSize(20), true))
globalThis.window = savedWindow
globalThis.window = originalWindow

const source = file => readFileSync(new URL(`../src/client/${file}`, import.meta.url), 'utf8')
const blankText = source('features/blanks/blanks.js')
const readerText = source('features/reader/reader.js')
const sideText = source('features/reader/side.js')
const storageText = source('shared/storage-keys.js')

ok('the key exists once in the storage-key module and is exported',
  (storageText.match(/const NOTE_SIZE_KEY = \u0027pdfdesk:note-size\u0027/gu) ?? []).length === 1
  && /^\s+NOTE_SIZE_KEY,$/mu.test(storageText), storageText.includes(KEY))
ok('both note surfaces write the size they changed',
  (readerText.match(/writeNoteSize\(patch\.fontSize\)/gu) ?? []).length === 1
  && (sideText.match(/writeNoteSize\(patch\.fontSize\)/gu) ?? []).length === 1)
ok('defaultNoteStyle reads the remembered font size',
  /fontSize: readNoteSize\(\),/u.test(blankText), 'fontSize: readNoteSize()')
ok('the whiteboard shows a size slider only while the text tool is selected',
  /tool === \u0027text\u0027\s*\n\s*\? h\(\u0027div\u0027, \{ className: \u0027md-blank-group\u0027, \u0027data-label\u0027: format\(\u0027annotFontSize\u0027\) \}/u.test(blankText)
  && /value: noteStyle\.fontSize/u.test(blankText)
  && /onChange: event => changeNoteSize\(event\.target\.value\)/u.test(blankText)
  && /const \[noteStyle, setNoteStyle\] = useState\(\(\) => defaultNoteStyle\(\)\)/u.test(blankText))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`NOTE SIZE MEMORY FAILED (${failures})`)
  process.exit(1)
}
console.log('note size memory ok')
