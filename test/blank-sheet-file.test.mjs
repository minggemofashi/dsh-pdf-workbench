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
import { readFileSync } from 'node:fs'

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

/* ------------------------------------------------------------- the toolbar -- */
// One export button with the original download icon opens both formats; the
// separate sheet-file button was a second "导出白纸" on the rail (boss 22:5x).
const blankText = readFileSync(new URL('../src/client/features/blanks/blanks.js', import.meta.url), 'utf8')
const themeText = readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')
ok('one export button drives both formats',
  (blankText.match(/M12 3v12M7 10l5 5 5-5M4 19h16/gu) ?? []).length === 1
  && /md-blank-export-menu/u.test(blankText)
  && /exportSheetJson\(blank, elementsRef\.current\)/u.test(blankText)
  && /exportBlankPng\(/u.test(blankText), true)
ok('the export menu offers the PNG and the sheet file',
  /role: 'menu'[\s\S]{0,400}format\('blankExport'\)/u.test(blankText)
  && /format\('blankExportFile'\)/u.test(blankText), true)
ok('the second rail export button is gone',
  !/aria-label': format\('blankExportFile'\)/u.test(blankText), true)
ok('the export menu closes on an outside press',
  /closest\('\.md-blank-export-wrap'\)/u.test(blankText), true)
ok('the export menu is styled with the shared tokens',
  /\.md-blank-export-wrap \{ position: relative; display: inline-flex; \}/u.test(themeText)
  && /\.md-blank-export-menu \{ position: absolute;/u.test(themeText), true)
// The drawing rail folds away like the PDF pane's toolbar (boss 23:0x).
ok('the sheet rail has a fold and a restore button',
  /const \[railHidden, setRailHidden\] = useState\(false\)/u.test(blankText)
  && /className: 'md-btn md-btn-small md-blank-rail-handle'/u.test(blankText)
  && /setExportOpen\(false\)\s*\n\s*setRailHidden\(true\)/u.test(blankText)
  && /onClick: \(\) => setRailHidden\(false\)/u.test(blankText), true)
ok('the folded sheet rail leaves a floating handle on the canvas',
  /\.md-blank-body \{ position: relative;/u.test(themeText)
  && /\.md-blank-rail-handle \{ position: absolute; top: 4px; right: 4px; z-index: 8;/u.test(themeText), true)

/* ------------------------------------------------------- the Word toolbar -- */
// Boss 2026-12-10 21:5x: the blank sheet's rail used one framed button per
// control; it now follows the reader's Word-style groups (43c13c4 / T-30).
const groupRule = themeText.match(/\.md-blank-rail \.md-blank-group \{([^}]*)\}/u)
ok('the blank rail renders six base groups plus the text-only size group',
  (blankText.match(/className: \u0027md-blank-group/gu) ?? []).length === 7
  && /tool === \u0027text\u0027\s*\n\s*\? h\(\u0027div\u0027, \{ className: \u0027md-blank-group\u0027, \u0027data-label\u0027: format\(\u0027annotFontSize\u0027\) \}/u.test(blankText),
  (blankText.match(/className: \u0027md-blank-group/gu) ?? []).length)
const groupLabels = [...blankText.matchAll(/\u0027data-label\u0027: format\(\u0027([^\u0027]+)\u0027\)/gu)].map(match => match[1])
ok('the groups reuse the existing caption keys, with the size group last',
  groupLabels.length === 4 && groupLabels.join(',') === 'annotTools,annotColorHint,annotWidthHint,annotFontSize', groupLabels)
ok('the groups are 40px soft blocks',
  groupRule !== null && /min-height:\s*40px/u.test(groupRule[1])
  && /padding:\s*4px/u.test(groupRule[1]) && /border-radius:\s*8px/u.test(groupRule[1])
  && /background: color-mix\(in srgb, var\(--pdf-text, var\(--dsw-alias-label-primary\)\) 3%, transparent\)/u.test(groupRule[1]), groupRule?.[1])
const railBtnRule = themeText.match(/\.md-blank-rail \.md-rail-btn \{([^}]*)\}/u)
ok('the rail controls share one 32px frameless size',
  railBtnRule !== null && /width:\s*32px/u.test(railBtnRule[1]) && /height:\s*32px/u.test(railBtnRule[1])
  && /border:\s*1px solid transparent/u.test(railBtnRule[1]) && /background:\s*transparent/u.test(railBtnRule[1])
  && /border-radius:\s*6px/u.test(railBtnRule[1]), railBtnRule?.[1])
ok('the right column dissolves the groups and drops their captions',
  /\.md-blank-side \.md-blank-rail \.md-blank-group \{ display: contents; \}/u.test(themeText)
  && /\.md-blank-side \.md-blank-rail \.md-blank-group\[data-label\]::before \{ display: none; \}/u.test(themeText), true)
ok('the rail ends in one tail row',
  blankText.includes("className: 'md-blank-tail'")
  && /\.md-blank-rail \.md-blank-tail \{[^}]*margin-left: auto;/u.test(themeText), true)
ok('the three old separators stay in the DOM but paint nothing',
  (blankText.match(/md-rail-sep/gu) ?? []).length === 3
  && /\.md-blank-rail > \.md-rail-sep \{ display: none; \}/u.test(themeText), true)
const railHandlers = [
  "title: format('readerZoomOut')",
  'onClick: fitTo',
  'onClick: undo',
  'onClick: redo',
  'onClick: clearAll',
  'onClick: () => setExportOpen(open => !open)',
  'if (fileInputRef.current !== null) fileInputRef.current.click()',
  'setRailHidden(true)',
  'onClick: () => props.onClose()',
  "className: 'md-rail-btn md-blank-zoom'",
  "className: 'md-rail-btn md-blank-close'",
]
ok('every handler and control class of the rail is unchanged',
  railHandlers.every(text => blankText.includes(text)),
  railHandlers.filter(text => !blankText.includes(text)))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BLANK SHEET FILE FAILED (${failures})`)
  process.exit(1)
}
console.log('blank sheet file ok')
