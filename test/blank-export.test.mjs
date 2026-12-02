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

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BLANK EXPORT FAILED (${failures})`)
  process.exit(1)
}
console.log('blank export ok')
