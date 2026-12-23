/**
 * Blank-sheet export (U6): the SVG/PNG frame follows the ink, not the A4 page.
 *
 *   node test/blank-export.test.mjs
 *
 * The canvas lets marks live outside the old A4 paper shadow (coordinates are
 * still A4 fractions, so `x` may be > 1). A content crop must include those
 * marks, and an empty sheet must fall back to the whole A4 — otherwise the
 * exported PNG silently loses what the user drew past the paper edge.
 */
import { blankExportBox, blankSvg, blankThumb } from '../src/client/features/blanks/export.js'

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

const blank = { size: { width: 794, height: 1123 } }
const inside = [{ kind: 'stroke', points: [[0.1, 0.1], [0.2, 0.2]], color: '#111111', width: 2 }]
const outside = [
  ...inside,
  { kind: 'stroke', points: [[1.2, 1.1], [1.3, 1.25]], color: '#111111', width: 2 },
]

const emptyBox = blankExportBox(blank, [])
ok('an empty sheet exports the whole A4', emptyBox.x === 0 && emptyBox.y === 0 && emptyBox.w === 794 && emptyBox.h === 1123, emptyBox)

const insideBox = blankExportBox(blank, inside)
ok('inside ink crops around the marks with padding', insideBox.w < 794 && insideBox.h < 1123, insideBox)
ok('the crop starts before the first point', insideBox.x <= 0.1 * 794 && insideBox.y <= 0.1 * 1123, insideBox)

const outsideBox = blankExportBox(blank, outside)
ok('ink past the paper edge widens the crop', outsideBox.w > 794 && outsideBox.x + outsideBox.w >= 1.3 * 794, outsideBox)
ok('ink below the paper edge heightens the crop', outsideBox.y + outsideBox.h >= 1.25 * 1123, outsideBox)

const svg = blankSvg(blank, outside)
ok('the SVG viewBox is the content frame', svg.includes(`viewBox="${outsideBox.x} ${outsideBox.y} ${outsideBox.w} ${outsideBox.h}"`), svg.slice(0, 160))
ok('the SVG draws the mark past the page edge', svg.includes('1032.2'), svg.slice(-300))
ok('the SVG has a white background for the crop', svg.includes('<rect x="') && svg.includes('fill="#ffffff"'))

const thumb = blankThumb(outside)
ok('the card thumbnail is a data URI', thumb.startsWith('data:image/svg+xml;charset=utf-8,'), thumb.slice(0, 40))
ok('an empty sheet has no thumbnail', blankThumb([]) === '')

/* ------------------------------------------------------------ pasted images -- */
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const image = { kind: 'image', x: 2, y: 2, w: 0.3, h: 0.2, src: PNG }
const imageBox = blankExportBox(blank, [image])
ok('an image past the paper edge widens the crop', imageBox.x + imageBox.w >= 2.3 * 794, imageBox)
ok('an image below the paper edge heightens the crop', imageBox.y + imageBox.h >= 2.2 * 1123, imageBox)

const imageSvg = blankSvg(blank, [{ ...inside[0] }, image])
ok('the SVG embeds the pasted image', imageSvg.includes('<image x="') && imageSvg.includes(`href="${PNG}"`), imageSvg.slice(-300))
ok('the image is drawn under the ink', imageSvg.indexOf('<image') < imageSvg.indexOf('<polyline'), imageSvg.slice(-300))
ok('the image keeps its box', imageSvg.includes(`width="${Math.round(0.3 * 794 * 100) / 100}"`), imageSvg.slice(-300))
ok('a thumb with an image is still a data URI', blankThumb([image]).startsWith('data:image/svg+xml;charset=utf-8,'), blankThumb([image]).slice(0, 40))

// The export is white paper even when the editor is in inverted mode. A mono
// ink stored as white (picked on the inverted sheet) must come out dark here,
// matching what the sheet shows on white paper; a colour stays itself.
const whiteMarks = [
  { kind: 'stroke', points: [[0.1, 0.1], [0.2, 0.2]], color: '#ffffff', width: 2 },
  { kind: 'shape', shape: 'rect', x: 0.2, y: 0.2, w: 0.2, h: 0.1, color: '#ffffff', width: 2 },
  { kind: 'text', x: 0.1, y: 0.5, w: 0.3, h: 0.1, text: 'x', color: '#ffffff', fontSize: 14 },
]
const whiteSvg = blankSvg(blank, whiteMarks)
ok('white mono ink exports dark on the white sheet',
  whiteSvg.includes('stroke="#1f1f1f"') && whiteSvg.includes('fill="#1f1f1f"'), whiteSvg.slice(-400))
ok('coloured ink keeps its own colour in the export',
  blankSvg(blank, [{ ...inside[0], color: '#2f6df6' }]).includes('stroke="#2f6df6"'))
ok('the exported sheet still has its white paper background',
  whiteSvg.includes('fill="#ffffff"'), whiteSvg.slice(0, 220))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BLANK EXPORT FAILED (${failures})`)
  process.exit(1)
}
console.log('blank export ok')
