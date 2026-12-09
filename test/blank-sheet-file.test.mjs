/**
 * Blank-sheet files (P1.5c): the JSON one sheet is saved as, the marks an
 * imported file contributes, and where a pasted image lands.
 *
 *   node test/blank-sheet-file.test.mjs
 *
 * EPHEMERAL: a saved sheet file must round-trip, a chapter file from
 * `.pdfdesk/blanks/` must still import its marks, and anything malformed must be
 * dropped before it can be rendered — an imported file is untrusted input.
 */
import {
  MAX_IMAGE_CHARS,
  imageBox,
  sanitizeImported,
  sheetElementsOf,
  sheetFileText,
} from '../src/client/features/blanks/sheet-file.js'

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

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const stroke = { kind: 'stroke', points: [[0.1, 0.1], [0.2, 0.2]], color: '#111111', width: 2 }
const text = { kind: 'text', x: 0.2, y: 0.3, w: 0.3, h: 0.1, text: '定义 1', fontSize: 14 }
const shape = { kind: 'shape', shape: 'rect', x: 0.4, y: 0.4, w: 0.2, h: 0.1, color: '#111111' }
const image = { kind: 'image', x: 0.1, y: 0.1, w: 0.4, h: 0.3, src: PNG }

/* ------------------------------------------------------------- the file -- */
const fileText = sheetFileText({ title: '推导', size: { width: 794, height: 1123 } }, [stroke, image])
const parsedFile = JSON.parse(fileText)
ok('a sheet file names its kind', parsedFile.kind === 'pdfdesk-blank' && parsedFile.version === 1, parsedFile)
ok('a sheet file carries the title and the A4 size', parsedFile.title === '推导' && parsedFile.size.width === 794, parsedFile)
ok('a sheet file carries every mark', parsedFile.elements.length === 2, parsedFile.elements)
ok('a saved file reads back its marks', sheetElementsOf(parsedFile).length === 2, sheetElementsOf(parsedFile))
ok('the file ends with a newline', fileText.endsWith('\n'), fileText.slice(-4))

const chapterFile = { format: 1, book: '代数学', code: 'c04', blanks: [
  { id: 'b-empty', elements: [] },
  { id: 'b-live', elements: [stroke] },
] }
ok('a chapter file imports the first sheet with marks', sheetElementsOf(chapterFile).length === 1, sheetElementsOf(chapterFile))
ok('a bare element array is accepted', sheetElementsOf([stroke]).length === 1, sheetElementsOf([stroke]))
ok('junk reads as nothing', sheetElementsOf(null).length === 0 && sheetElementsOf(7).length === 0, sheetElementsOf(null))

/* ---------------------------------------------------------- the import -- */
const kept = sanitizeImported([
  stroke,
  text,
  shape,
  image,
  null,
  1,
  {},
  { kind: 'nope' },
  { kind: 'text', x: 0.1, y: 0.1 },
  { kind: 'stroke', points: [[0.1, 0.1]] },
  { kind: 'shape', shape: 'zigzag', x: 0.1, y: 0.1, w: 0.1, h: 0.1 },
  { kind: 'image', x: 0.1, y: 0.1, w: 0.4, h: 0.3, src: 'https://example.com/a.png' },
  { kind: 'image', x: 0.1, y: 0.1, w: 0.4, h: 0.3, src: 'data:text/html;base64,AAAA' },
  { kind: 'image', x: 0.1, y: 0.1, w: 0, h: 0.3, src: PNG },
])
ok('valid marks survive the import', kept.length === 4, kept.map(entry => entry.kind))
ok('a malformed stroke is dropped', kept.filter(entry => entry.kind === 'stroke').length === 1, kept)
ok('an unknown shape is dropped', kept.every(entry => entry.shape !== 'zigzag'), kept)
ok('an external image URL is dropped', kept.filter(entry => entry.kind === 'image').length === 1, kept)
ok('the kept image keeps its data URL', kept.find(entry => entry.kind === 'image').src === PNG, kept)

const clamped = sanitizeImported([{ kind: 'text', x: 5000, y: -5000, text: 'a', fontSize: 14 }])
ok('imported coordinates are clamped to the canvas', clamped[0].x === 1000 && clamped[0].y === -1000, clamped)
const many = sanitizeImported(Array.from({ length: 4200 }, () => ({ kind: 'text', x: 0.1, y: 0.1, text: 'a' })))
ok('one import cannot exceed the sheet cap', many.length === 4000, many.length)
ok('the image cap matches the Host', MAX_IMAGE_CHARS === 4_000_000, MAX_IMAGE_CHARS)

/* -------------------------------------------------------- image placement -- */
const square = imageBox(1000, 1000, 0.5, 0.5)
ok('a square image is 0.6 sheets wide', Math.abs(square.w - 0.6) < 1e-9, square)
ok('a square image keeps its A4-scaled aspect', Math.abs(square.h - 0.6 * 794 / 1123) < 1e-9, square)
ok('an image is centred on the view', Math.abs(square.x + square.w / 2 - 0.5) < 1e-9 && Math.abs(square.y + square.h / 2 - 0.5) < 1e-9, square)
const wide = imageBox(2000, 1000, 1, 2)
ok('a wide image stays inside 0.6 sheets on both axes', wide.w <= 0.6 && wide.h <= 0.6
  && Math.abs(wide.h - (0.6 * 794 * 1000) / (1123 * 2000)) < 1e-9, wide)
const tall = imageBox(1000, 2000, 0, 0)
ok('a tall image is limited by height', Math.abs(tall.h - 0.6) < 1e-9 && tall.w < 0.6, tall)
ok('an unreadable image has no box', imageBox(0, 100, 0.5, 0.5) === null && imageBox(NaN, 100, 0.5, 0.5) === null, true)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BLANK SHEET FILE FAILED (${failures})`)
  process.exit(1)
}
console.log('blank sheet file ok')
