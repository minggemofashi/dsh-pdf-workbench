/**
 * Per-book last-read chapter: state durability/backward compatibility, book-id
 * repair, BookSheet locator button markup at no-record/valid/stale states, and
 * the reader-only recording / navigation wiring.
 *
 *   node test/book-last-read.test.mjs
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { defaultState, readState, sanitizeState, writeState } from '../src/host/stores/state.js'
import { idsInStore, rewriteStore } from '../src/host/book-ids.js'
import { BookSheet } from '../src/client/features/env/diagnostics.js'
import { CSS } from '../src/client/app/theme.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) console.log(`PASS  ${name}`)
  else {
    failures += 1
    console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
  }
}
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

// Host state: additive optional map, version stays 4, malformed entries drop.
{
  const root = await mkdtemp(join(tmpdir(), 'pdfdesk-book-last-read-'))
  try {
    ok('default state has empty per-book reading memory at version 4',
      defaultState().version === 4 && JSON.stringify(defaultState().lastReadByBook) === '{}', defaultState())
    const legacy = sanitizeState({ version: 4, view: 'book', bookId: 'book1', activeChapter: 'c02', expandedByBook: { book1: ['c02'] } })
    ok('an old state without lastReadByBook still loads with its existing fields',
      legacy.view === 'book' && legacy.bookId === 'book1' && legacy.activeChapter === 'c02'
      && legacy.expandedByBook.book1[0] === 'c02' && JSON.stringify(legacy.lastReadByBook) === '{}', legacy)
    const path = join(root, 'state.json')
    const written = await writeState(path, {
      view: 'shelf', bookId: 'book1', activeChapter: null, expandedByBook: {},
      lastReadByBook: {
        book1: 'c07', 'book-2': 'c01', staleType: 7, staleCode: 'bad code', '': 'c01',
      },
      reader: null,
    })
    ok('state write sanitizes and keeps valid book → chapter codes',
      written.version === 4 && JSON.stringify(written.lastReadByBook) === JSON.stringify({ book1: 'c07', 'book-2': 'c01' }),
      written.lastReadByBook)
    const disk = JSON.parse(await readFile(path, 'utf8'))
    ok('the new optional map is on disk without bumping the schema version',
      disk.version === 4 && disk.lastReadByBook.book1 === 'c07' && disk.lastReadByBook.staleType === undefined, disk)
    ok('reading state back preserves the per-book record', (await readState(path)).lastReadByBook.book1 === 'c07')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

// Book-id repair must not orphan the new per-book key when a book is renamed.
{
  const store = {
    version: 4, view: 'book', bookId: '旧书', activeChapter: null,
    expandedByBook: { 旧书: ['c01'] },
    lastReadByBook: { 旧书: 'c03', 别书: 'c02' },
    reader: { bookId: '旧书', code: 'c03', name: '', page: 2, mode: 'single', scale: null },
  }
  const ids = idsInStore('state.json', store)
  ok('book-id discovery includes keys referenced only by last-read memory',
    ids.includes('旧书') && ids.includes('别书'), ids)
  const { changed, value } = rewriteStore('state.json', store, new Map([['旧书', '新书']]))
  ok('renaming a book rewrites its last-read key and leaves other books untouched',
    changed > 0 && value.lastReadByBook.新书 === 'c03' && value.lastReadByBook.别书 === 'c02'
    && value.lastReadByBook.旧书 === undefined && value.expandedByBook.新书[0] === 'c01', { changed, value })
}

// Real server render: icon button stays in the title row, disabled without a
// record, enabled for a valid chapter (even beyond the first 40-row window).
const chapters = Array.from({ length: 48 }, (_, index) => ({
  code: `c${String(index + 1).padStart(2, '0')}`,
  title: `第 ${index + 1} 章`,
  file: `book_c${String(index + 1).padStart(2, '0')}`,
  pages: '',
  kind: 'chapter',
}))
const book = { id: 'book1', title: '概率论习题集', author: '', chapters }
const base = {
  book, expanded: [], sessionIndex: { loaded: true, knownIds: new Set(), records: [], byChapter: new Map() },
  sessionAvailable: true, artifacts: {}, counts: {}, creatingKey: '', creatingMode: '', createError: null,
  onEnvRequired() {}, onSplit() {}, onOpenQuestion() {}, onClickRow() {}, onOpenPdf() {}, onNewSession() {},
  onOpenSession() {}, onOpenNotebook() {}, onRetryRename() {}, onOpenArtifact() {}, onRetryArtifacts() {},
  onReloadArtifacts() {}, onCopyPath() {}, registerChapterRef() {}, registerFileRef() {},
  onArchiveSession() {}, onDigest() {}, onTraceProducts() {}, onRenderArtifact() {}, onTrashArtifact() {},
  onRevealArtifact() {}, onPrint() {}, onOpenQuestion() {}, onStartRename() {}, onRenameInput() {},
  onCommitRename() {}, onCancelRename() {}, onImport() {}, onUnlink() {},
}
const renderSheet = extra => renderToStaticMarkup(createElement(BookSheet, { ...base, ...extra }))
let emptyHtml = ''
let validHtml = ''
let staleHtml = ''
try {
  emptyHtml = renderSheet({})
  validHtml = renderSheet({ lastReadChapter: 'c45' })
  staleHtml = renderSheet({ lastReadChapter: 'c99' })
  ok('BookSheet renders the new locator control without breaking existing rows', emptyHtml.includes('md-book-heading'), emptyHtml.slice(0, 500))
} catch (error) { ok('BookSheet renders on the server', false, String(error?.stack ?? error)) }
ok('the title row has one inline-SVG pin button with the agreed title and aria-label',
  (emptyHtml.match(/class="md-book-locate"/gu) ?? []).length === 1
  && /<div class="md-book-heading"><h2 class="md-book-title"[^>]*>概率论习题集<\/h2><button[^>]*class="md-book-locate"[^>]*>/.test(emptyHtml)
  && emptyHtml.includes('<svg class="md-icon"') && emptyHtml.includes('viewBox="0 0 24 24"')
  && emptyHtml.includes('stroke="currentColor"'), emptyHtml.slice(0, 900))
ok('no record renders the button disabled with the honest empty-history tooltip',
  // Server render has no locale provider; the locale file test below pins the
  // real Chinese/English copy while these assertions check the selected key.
  /<button[^>]*title="bookLocateEmpty"[^>]*aria-label="bookLocateEmpty"[^>]*disabled=""/.test(emptyHtml), emptyHtml.match(/<button[^>]*md-book-locate[^>]*>/)?.[0])
ok('a recorded chapter enables the button with the last-read locator label key',
  /<button[^>]*title="bookLocateLastRead"[^>]*aria-label="bookLocateLastRead"[^>]*>/.test(validHtml)
  && !/<button[^>]*md-book-locate[^>]*disabled/u.test(validHtml), validHtml.match(/<button[^>]*md-book-locate[^>]*>/)?.[0])
ok('a recorded chapter beyond the initial 40-row window is rendered on entry',
  validHtml.includes('第 45 章') && !emptyHtml.includes('第 45 章'), { valid: validHtml.includes('第 45 章'), empty: emptyHtml.includes('第 45 章') })
ok('a stale recorded code remains disabled with a distinct chapter-missing tooltip instead of faking a target',
  /<button[^>]*title="bookLocateStale"[^>]*aria-label="bookLocateStale"[^>]*disabled=""/.test(staleHtml), staleHtml.match(/<button[^>]*md-book-locate[^>]*>/)?.[0])
ok('the button uses the book page existing semantic tokens, a 32px hairline square, and no new hard-coded colour',
  CSS.includes('.md-book-locate {') && /\.md-book-locate \{[^}]*width: 32px; height: 32px;[^}]*color: var\(--dsw-alias-label-secondary\)[^}]*background: var\(--dsw-alias-bg-layer-2\)[^}]*border: 1px solid var\(--pdf-hairline/u.test(CSS)
  && /\.md-book-locate:hover:not\(:disabled\) \{[^}]*background: var\(--dsw-alias-interactive-bg-hover\)/u.test(CSS)
  && /\.md-chapter\[data-located="true"\] > \.md-row \{[^}]*var\(--dsw-alias-brand-primary\)/u.test(CSS))
ok('the header CSS rules stay scoped to the book heading/locator and highlight, not global buttons',
  CSS.includes('.md-book-heading { display: flex; align-items: center; justify-content: space-between;') && CSS.includes('.md-book-locate:disabled { opacity: .55;'))
ok('both locales provide the locator title, empty and stale texts',
  /bookLocateLastRead: '定位到上次阅读章节'/u.test(await read('src/client/shared/locale.js'))
  && /bookLocateLastRead: 'Locate the last-read chapter'/u.test(await read('src/client/shared/locale.js'))
  && /bookLocateEmpty: '还没有阅读记录'/u.test(await read('src/client/shared/locale.js'))
  && /bookLocateStale: '上次阅读的章节已不在本书中'/u.test(await read('src/client/shared/locale.js')))

// Wiring: only an actual original-chapter reader open records; navigation
// partial commits preserve the map, and all three persistence paths send it.
const workbench = await read('src/client/app/use-workbench.js')
const diagnostics = await read('src/client/features/env/diagnostics.js')
const panel = await read('src/client/features/artifacts/panel.js')
ok('the reader effect records only original chapter documents by book and chapter',
  /reader\.name !== ''\) return/u.test(workbench) && /const previous = current\.lastReadByBook/u.test(workbench)
  && /lastReadByBook: \{ \.\.\.previous, \[bookId\]: code \}/u.test(workbench) && /\[reader, commit\]/u.test(workbench))
ok('debounced persist, keepalive pagehide flush and state hydration all carry lastReadByBook',
  (workbench.match(/lastReadByBook:/gu) ?? []).length >= 4
  && /lastReadByBook: current\.lastReadByBook/u.test(workbench)
  && /lastReadByBook: next\.lastReadByBook/u.test(workbench)
  && /lastReadByBook = \{\}/u.test(panel) && /expandedByBook,\s*lastReadByBook,/u.test(panel))
ok('partial navigation commits preserve the book reading memory',
  /next\.lastReadByBook === undefined[\s\S]{0,300}?\{ \.\.\.next, lastReadByBook: current\.lastReadByBook \}/u.test(workbench))
ok('BookSheet receives the book last-read code and older activeChapter fallback does not fight it',
  /lastReadChapter: work !== null && work\.lastReadByBook[\s\S]{0,240}?work\.lastReadByBook\[book\.id\]/u.test(workbench)
  && /const hasLastRead = work !== null && work\.bookId !== null[\s\S]{0,520}?work\.view === 'book' && !hasLastRead && typeof work\.activeChapter === 'string'/u.test(workbench))
ok('locating scrolls/focuses/highlights the real chapter row without expanding or opening it',
  /node\.scrollIntoView\(\{ block: 'center', inline: 'nearest' \}\)/u.test(diagnostics)
  && /node\.focus\(\{ preventScroll: true \}\)/u.test(diagnostics)
  && /setLocated\(code\)/u.test(diagnostics) && /1200/u.test(diagnostics)
  && /located: located === chapter\.code/u.test(diagnostics) && /'data-located': props\.located === true/u.test(diagnostics)
  && !/onClick:\s*requestLocate[\s\S]{0,120}?onOpenPdf/u.test(diagnostics))
ok('entering the book auto-requests the recorded chapter and the button re-requests it later',
  /pendingLocate\.current = lastReadIndex >= 0 \? lastReadCode : ''/u.test(diagnostics)
  && /const requestLocate = \(\) => \{[\s\S]{0,260}?pendingLocate\.current = lastReadCode/u.test(diagnostics)
  && /onClick: requestLocate/u.test(diagnostics))
ok('the client bundle was rebuilt; source wiring is not a hand-edited client.js change',
  (await read('client.js')).includes('md-book-locate') && (await read('client.js')).includes('bookLocateLastRead'))

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
console.log('book last-read locator ok')
