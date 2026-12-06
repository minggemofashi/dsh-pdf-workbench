/**
 * `pdf_page` / `pdf_text` must read the page list the model actually wrote.
 *
 *   node test/page-spec.test.mjs
 *
 * A model often serializes the array it means: `{"pages": "[1, 2]"}`. `readPages`
 * used to split that string on separators only, so `"[1"` and `"2]"` both became
 * NaN and were dropped silently: the scan of c03 asked for pages 1-2, 2-9 and
 * 9/12/…/30 and got 1, 3-8 and 12/15/18/21/24/27 — pages 2, 9 and 30 were never
 * rendered, and the chapter map recorded them as "rendered without an image".
 */
import { readPages } from '../src/host/page-spec.js'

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

/** Compare a parse with the pages it should name. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

// The three calls the c03 scan really sent (from the base session log).
same('serialized pair keeps both pages', readPages('[1, 2]', 8), [1, 2])
same('serialized 2-9 keeps eight pages', readPages('[2, 3, 4, 5, 6, 7, 8, 9]', 8), [2, 3, 4, 5, 6, 7, 8, 9])
same(
  'serialized sample keeps first and last',
  readPages('[9, 12, 15, 18, 21, 24, 27, 30]', 8),
  [9, 12, 15, 18, 21, 24, 27, 30],
)

// The bracket is padding, not syntax: spaces and an open or half-closed bracket parse too.
same('padded brackets', readPages('[ 9 , 12 ]', 8), [9, 12])
same('missing closing bracket', readPages('[9, 12', 8), [9, 12])
same('range inside brackets', readPages('[1-3]', 8), [1, 2, 3])

// The shapes that already worked must not change.
same('array', readPages([12, 13], 8), [12, 13])
same('comma string', readPages('12,13', 8), [12, 13])
same('range string', readPages('12-14', 8), [12, 13, 14])
same('single number', readPages(12, 8), [12])
same('single number as string', readPages('12', 8), [12])
same('deduplicates and sorts', readPages([13, 12, 13], 8), [12, 13])
same('cap counts pages, not tokens', readPages('[1,2,3,4,5,6,7,8,9]', 8), [1, 2, 3, 4, 5, 6, 7, 8])
same('nothing to read stays empty', readPages('', 8), [])
same('unknown words stay empty', readPages('这一页', 8), [])

console.log(`\n${checks} checks, ${failures} failed`)
if (failures > 0) process.exitCode = 1
