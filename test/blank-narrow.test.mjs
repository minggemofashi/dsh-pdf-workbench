/**
 * Narrow-window blank layout (U3).
 *
 *   node test/blank-narrow.test.mjs
 *
 * Under 760px the PDF column and a blank sheet cannot share the reader: the
 * sheet takes the reader's place and a back row returns to the PDF. The page
 * root is already a `pdfdesk` container, so the rule must live in that
 * container query (not the reader's own).
 */
import { readFileSync } from 'node:fs'

const theme = readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')
const reader = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
const locale = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')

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

const queryStart = theme.lastIndexOf('@container pdfdesk (max-width: 760px)')
const queryEnd = theme.indexOf('@container pdfdesk (max-width: 620px)', queryStart)
const narrow = queryStart < 0 ? '' : theme.slice(queryStart, queryEnd)

ok('the narrow rule is a pdfdesk container query', queryStart >= 0 && queryEnd > queryStart)
ok('the narrow rule hides the PDF reader', narrow.includes('.md-reader-shell[data-blank="open"] .md-reader { display: none; }'))
ok('the sheet fills the reader width', narrow.includes('.md-reader-shell[data-blank="open"] .md-blank-pane { left: 0; width: 100%; border-left: 0; }'))
ok('the grip is hidden when the sheet takes over', narrow.includes('.md-reader-shell[data-blank="open"] .md-blank-grip { display: none; }'))
ok('the back row appears only in the narrow rule', narrow.includes('.md-blank-back-row { display: flex; }')
  && /\.md-blank-back-row \{ display: none;/.test(theme))
ok('the reader renders the back row', reader.includes('md-blank-back-row') && reader.includes("format('blankBackToPdf')"))
ok('both languages have the back label', locale.includes("blankBackToPdf: '返回 PDF'") && locale.includes("blankBackToPdf: 'Back to PDF'"))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BLANK NARROW FAILED (${failures})`)
  process.exit(1)
}
console.log('blank narrow ok')
