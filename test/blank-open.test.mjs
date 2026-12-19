/**
 * New blank from the reader toolbar: the sheet opens in the single main column
 * (2026-12-17, replacing the old split-right-pane placement), creating the
 * chapter's first sheet only when it has none. The same inline BlankPane fills
 * the main-column stage and hides the hidden PDF's own top bar.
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
const pane = readFileSync(new URL('../src/client/app/panes/reader.js', import.meta.url), 'utf8')
const start = reader.indexOf('const newBlankHere = useCallback')
const end = reader.indexOf('const planeBoundsLayer', start)
const body = start < 0 || end < 0 ? '' : reader.slice(start, end)

ok('the reader toolbar opens the fresh sheet',
  body.includes("request('POST', 'blanks'") && body.includes('requestDeskOpen(bookId, code, reader.page, id)'))
ok('the old undeclared page identifier is gone',
  !body.includes('requestDeskOpen(bookId, code, page, id)'))
ok('the callback re-creates when the reader page changes',
  body.includes('[reader.bookId, reader.code, reader.page, notifyBlank]'))
ok('the reader pane mounts the real inline BlankPane when the lit tab is blank',
  pane.includes("import { BlankPane } from '../../features/blanks/blanks.js'")
  && /const blankActive = litTab !== undefined && litTab !== null && litTab\.kind === 'blank'/u.test(pane)
  && /const blankChapter = blankActive \? chapterOwnerOf\(litTab\) : null/u.test(pane)
  && /const blankStage = blankActive\s*\n\s*\? h\(BlankPane, \{/u.test(pane)
  && /bookId: blankChapter === null \? bookId : blankChapter\.bookId/u.test(pane)
  && /code: blankChapter === null \? code : blankChapter\.code/u.test(pane)
  && /\n\s*blankStage,/u.test(pane))
ok('ReaderView accepts blankStage as a main-column stage and hides the PDF top bar for it',
  /blankStage\?: import\('react'\)\.ReactNode/u.test(reader)
  && reader.includes('const hasBlankStage = props.blankStage !== null && props.blankStage !== undefined')
  && reader.includes('const hideTopBar = hasHtmlStage || hasBlankStage || props.immersiveNote === true')
  && reader.includes('const blankStage = props.blankStage === null || props.blankStage === undefined ? null : props.blankStage')
  && reader.includes("'data-blank-stage': blankStage === null ? undefined : 'true'"))
ok('the blank stage replaces the PDF stage and stays in the main render priority',
  // D3 added the add-on stage as one more main-column stage in the same
  // chain; the blank stage keeps its slot and still comes before the PDF.
  reader.includes('noteStage === null && htmlStage === null && chatStage === null && blankStage === null && addonStage === null')
  && reader.includes(': noteStage ?? htmlStage ?? chatStage ?? blankStage ?? addonStage,'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BLANK OPEN FAILED (${failures})`)
  process.exit(1)
}
console.log('blank open ok')
