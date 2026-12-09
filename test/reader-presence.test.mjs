/**
 * Reading presence in the right column.
 *
 *   node test/reader-presence.test.mjs
 *
 * The study clock counts "reading" while the Host holds a fresh reading report.
 * The preview reports its own page, but the column can also show the same PDF
 * through the host's file viewer; the watcher asks the column which tab is in
 * front, maps the address back to a chapter, and keeps the report fresh. A
 * collapsed column or another tab in front must not report.
 */
import { readFileSync } from 'node:fs'

import { chapterOf, fileRel, matchChapterPath, normalizePath, startReadingPresence } from '../src/client/features/reader/presence.js'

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

/* ----- address parsing ----- */

ok('an official file address yields the workspace-relative path',
  fileRel('dsh-resource://file/session/s1/分片/书/c01.pdf') === '分片/书/c01.pdf')
ok('percent-encoded segments are decoded',
  fileRel('dsh-resource://file/session/s1/%E5%88%86%E7%89%87/a%20b/c01.pdf') === '分片/a b/c01.pdf')
ok('an address outside the file viewer names no file',
  fileRel('dsh-resource://pdfdesk/chapter/b1/c01') === '' && fileRel('') === '')
ok('a session address without a file names no file',
  fileRel('dsh-resource://file/session/s1') === '')
ok('paths from the catalog and from the address compare alike',
  normalizePath('D:\\库\\分片\\书\\c01.pdf') === 'd:/库/分片/书/c01.pdf')

/* ----- chapter resolution ----- */

const own = await chapterOf('dsh-resource://pdfdesk/chapter/b1/c01')
ok('our own preview address resolves to its chapter', own !== null && own.bookId === 'b1' && own.code === 'c01')
const rows = [
  { bookId: 'b1', code: 'c01', path: normalizePath('D:\\库\\分片\\书\\c01.pdf') },
  { bookId: 'b2', code: 'c02', path: normalizePath('D:\\库\\分片\\另一本\\c02.pdf') },
]
const matched = matchChapterPath(rows, '分片/另一本/c02.pdf')
ok('an officially opened chapter file maps back to its chapter',
  matched !== null && matched.bookId === 'b2' && matched.code === 'c02')
ok('a file from outside the library is not counted',
  matchChapterPath(rows, 'elsewhere/notes.pdf') === null && matchChapterPath(rows, '') === null)
const foreign = await chapterOf('dsh-resource://file/session/s1/elsewhere/notes.pdf').catch(() => null)
ok('an unknown file address resolves to no chapter', foreign === null)
const text = await chapterOf('dsh-resource://file/session/s1/home/me/notes.md').catch(() => null)
ok('a non-PDF file in the column is not reading', text === null)

/* ----- the preview's own beat ----- */

const side = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
ok('the preview gates its beat on the tab contract',
  side.includes("const hostVisible = typeof info.tab.visible === 'boolean' ? info.tab.visible : null")
  && side.includes("phase !== 'ready' || hostVisible === false"))
ok('the beat follows the visibility flag',
  side.includes('}, [bookId, code, page, phase, hostVisible, paneMode])'))
ok('an older host without the flag falls back to the DOM measurement',
  side.includes('if (hostVisible !== null) return hostVisible')
  && side.includes('node.checkVisibility()'))

/* ----- the watcher ----- */

ok('the watcher asks the column and only reports while it is expanded',
  readFileSync(new URL('../src/client/features/reader/presence.js', import.meta.url), 'utf8')
    .includes('expanded = sidebar.isExpanded() === true')
  && readFileSync(new URL('../src/client/features/reader/presence.js', import.meta.url), 'utf8')
    .includes('tab = sidebar.active()'))
ok('the watcher starts from the plugin body',
  readFileSync(new URL('../src/client/app/plugin.js', import.meta.url), 'utf8')
    .includes("ctx.effect(() => startReadingPresence(), 'pdfdesk: reading presence')"))
ok('a late right-column service is waited for instead of skipped',
  readFileSync(new URL('../src/client/features/reader/presence.js', import.meta.url), 'utf8')
    .includes('ATTACH_RETRY_MS') && typeof startReadingPresence === 'function')
ok('no beat while the page is hidden',
  readFileSync(new URL('../src/client/features/reader/presence.js', import.meta.url), 'utf8')
    .includes("document.visibilityState === 'hidden'"))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`READER PRESENCE FAILED (${failures})`)
  process.exit(1)
}
console.log('reader presence ok')
