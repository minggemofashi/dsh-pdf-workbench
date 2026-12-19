/**
 * Note-text size is part of the one global annotation style record.
 *
 *   node test/note-size-memory.test.mjs
 *
 * Plain Node with a Map-backed localStorage: `defaultNoteStyle()` and the
 * legacy read/write wrappers now point at `pdfdesk:ink-style`, so the stored
 * size round-trips there and an old profile with `pdfdesk:note-size` still
 * migrates. Any surface changing the size writes through `useInkStyle` and
 * every mounted surface follows.
 */
import { readFileSync } from 'node:fs'

import { NOTE_SIZE_MAX, NOTE_SIZE_MIN, NOTE_SIZES } from '../src/client/features/ink/controls.js'
import {
  clampNoteSize,
  defaultNoteStyle,
  readNoteSize,
  writeNoteSize,
} from '../src/client/features/blanks/blanks.js'
import { readInkStyle, writeInkStyle } from '../src/client/features/settings/ink-style.js'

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
const LEGACY_SIZE_KEY = 'pdfdesk:note-size'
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
writeNoteSize(22)
ok('a stored size is read back from the one style record',
  readNoteSize() === 22 && JSON.parse(page.data.get(KEY)).noteStyle.fontSize === 22
  && page.data.size === 1,
  [...page.data.entries()])
ok('a new note takes its size from the remembered value',
  defaultNoteStyle().fontSize === 22 && defaultNoteStyle().fontFamily === 'normal', defaultNoteStyle())
ok('the size slider clamps to 12–48 through the shared write',
  (writeNoteSize(99), readNoteSize() === 48)
  && (writeNoteSize(2), readNoteSize() === 12),
  readNoteSize())
ok('a stored size is rounded to whole pixels',
  clampNoteSize(17.6) === 18 && clampNoteSize('21') === 21, [clampNoteSize(17.6), clampNoteSize('21')])

writeNoteSize(30)
for (const bad of ['x', '', null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
  writeNoteSize(bad)
  if (!(readNoteSize() === 30)) {
    failures += 1
    console.log(`FAIL  writeNoteSize(${String(bad)}) left the last valid size intact (${readNoteSize()})`)
  } else checks += 1
}
ok('changing only the size keeps the rest of the style record',
  readInkStyle().penWidth === 2 && readInkStyle().eraseSize === 14
  && readInkStyle().noteStyle.fontFamily === 'normal' && readInkStyle().noteStyle.textAlign === 'left')

// Legacy profile migration: old key only, fresh module instance.
const migrationPage = createStorage()
globalThis.window = { localStorage: migrationPage }
migrationPage.data.set(LEGACY_SIZE_KEY, '27')
const freshModule = await import(new URL('../src/client/features/settings/ink-style.js?legacy-note-size=1', import.meta.url).href)
ok('an old profile with only pdfdesk:note-size migrates its size',
  freshModule.readInkStyle().noteStyle.fontSize === 27
  && freshModule.readInkStyle().noteStyle.fontFamily === 'normal',
  freshModule.readInkStyle().noteStyle)
globalThis.window = { get localStorage() { throw new Error('denied') } }
const blockedModule = await import(new URL('../src/client/features/settings/ink-style.js?blocked-note-size=1', import.meta.url).href)
ok('blocked storage still returns a complete default and writes do not throw',
  blockedModule.readInkStyle().noteStyle.fontSize === 14
  && (blockedModule.writeInkStyle({ noteStyle: { fontSize: 20 } }), true)
  && blockedModule.readInkStyle().noteStyle.fontSize === 20)
globalThis.window = originalWindow

const source = file => readFileSync(new URL(`../src/client/${file}`, import.meta.url), 'utf8')
const blankText = source('features/blanks/blanks.js')
const readerText = source('features/reader/reader.js')
const sideText = source('features/reader/side.js')
const inkStateText = source('features/ink/state.js')
const inkStyleText = source('features/settings/ink-style.js')

ok('the legacy key still exists once in the storage-key module and is exported',
  (source('shared/storage-keys.js').match(/const NOTE_SIZE_KEY = 'pdfdesk:note-size'/gu) ?? []).length === 1
  && /^\s+NOTE_SIZE_KEY,$/mu.test(source('shared/storage-keys.js')), inkStyleText.includes('NOTE_SIZE_KEY'))
ok('the canonical record carries the complete note style',
  inkStyleText.includes('noteStyle: defaultNoteStyle()')
  && inkStyleText.includes('fontSize: NOTE_SIZES[0]')
  && inkStyleText.includes('fontFamily: \'normal\'')
  && inkStyleText.includes('textAlign: \'left\''))
ok('both PDF panes and the blank sheet derive noteStyle from the live hook',
  readerText.includes('noteStyle, setNoteStyle,')
  && readerText.includes('setNoteStyle(patch)')
  && sideText.includes('noteStyle, setNoteStyle,')
  && sideText.includes('setNoteStyle(patch)')
  && inkStateText.includes('const noteStyle = inkStyle.noteStyle')
  && inkStateText.includes('setInkStyle({ noteStyle: patch })')
  && blankText.includes('const noteStyle = inkStyle.noteStyle')
  && blankText.includes('setInkStyle({ noteStyle: { fontSize: next } })'))
ok('no pane writes a separate old size/font key directly anymore',
  !readerText.includes('writeNoteSize(') && !readerText.includes('writeNoteFont(')
  && !sideText.includes('writeNoteSize(') && !sideText.includes('writeNoteFont(')
  && !blankText.includes('NOTE_SIZE_KEY') && !blankText.includes('NOTE_FONT_KEY'))
ok('the whiteboard still shows a size slider only while the text tool is selected',
  /tool === 'text'\s*\n\s*\? h\('div', \{ className: 'md-blank-group', 'data-label': format\('annotFontSize'\) \}/u.test(blankText)
  && /value: noteStyle\.fontSize/u.test(blankText)
  && /onChange: event => changeNoteSize\(event\.target\.value\)/u.test(blankText)
  && blankText.includes('const [inkStyle, setInkStyle] = useInkStyle()'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`NOTE SIZE MEMORY FAILED (${failures})`)
  process.exit(1)
}
console.log('note size memory ok')
