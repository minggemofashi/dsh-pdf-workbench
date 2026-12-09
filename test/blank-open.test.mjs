/**
 * New blank from the reader toolbar: the sheet opens in the split's right pane
 * (P1.5b), creating the chapter's first sheet only when it has none.
 *
 *   node test/blank-open.test.mjs
 *
 * `newBlankHere` used a bare `page` identifier that was never declared (it
 * survived since v1.7.0 inside the try/catch): the Host created the blank, then
 * `requestDeskOpen` threw `ReferenceError: page is not defined`, so the toolbar
 * said "新建白纸失败" and never opened the sheet. The call must pass the
 * reader's current page and depend on it.
 */
import { readFileSync } from 'node:fs'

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

const reader = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
const start = reader.indexOf('const newBlankHere = useCallback')
const end = reader.indexOf('const planeBoundsLayer', start)
const body = start < 0 || end < 0 ? '' : reader.slice(start, end)

ok('the reader toolbar opens the fresh sheet',
  body.includes("request('POST', 'blanks'") && body.includes('requestDeskOpen(bookId, code, reader.page, id)'))
ok('the old undeclared page identifier is gone',
  !body.includes('requestDeskOpen(bookId, code, page, id)'))
ok('the callback re-creates when the reader page changes',
  body.includes('[reader.bookId, reader.code, reader.page, notifyBlank]'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BLANK OPEN FAILED (${failures})`)
  process.exit(1)
}
console.log('blank open ok')
