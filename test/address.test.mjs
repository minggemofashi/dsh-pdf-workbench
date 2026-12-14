/**
 * P4c: the reader's address chip and its source menu.
 *
 *   node test/address.test.mjs
 *
 * Plain Node: a fake `request` is injected, so no route and no network is
 * touched. The pure row/address/label functions are tested against a small
 * source record, and the two mounts, the page writer and the "no new storage"
 * promises are checked at the source seam.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/address
 */
import { readFileSync } from 'node:fs'

import {
  AddressChip,
  addressAtPage,
  addressLabel,
  bookPageOf,
  clearChapterSourceCache,
  readChapterSource,
  sourceMenuRows,
} from '../src/client/features/reader/address.js'
import { bindLocale, en, zh } from '../src/client/shared/locale.js'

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

/** Bind a dictionary so `format()` resolves the labels under test. */
function useDictionary(table) {
  bindLocale({ bind: () => key => (typeof table[key] === 'string' ? table[key] : key) }, 'test')
}

/* ----------------------------------------------------------- fixtures -- */

const SOURCE = {
  book: 'book 1&x',
  code: 'c/01',
  provider: 'text',
  sections: [
    { id: 's-1.1', number: '1.1', title: '集合', page: 1, order: 0 },
    { id: 's-1.3', number: '1.3', title: '映射', page: 6, order: 1 },
  ],
  theorems: [
    { id: 'thm-thm-1.2', kind: 'thm', number: '1.2', title: '并集', page: 3, pageEnd: 3, statement: '并集的定义', proofId: 'proof-thm' },
    { id: 'thm-def-1.4', kind: 'def', number: '1.4', title: '映射的定义', page: 6, pageEnd: 8, statement: '映射是……', proofId: '' },
    { id: 'thm-exr-1', kind: 'exr', number: '', title: '第一组', page: 9, pageEnd: 9, statement: '习题内容', proofId: '' },
  ],
  proofs: [
    { id: 'proof-thm', theoremId: 'thm-thm-1.2', steps: [{ n: 1, text: '由定义直接得到。' }] },
  ],
}

/** Two statements overlap; the later start must win. */
const OVERLAP = {
  sections: [{ id: 's-1', number: '1', title: '起点', page: 1, order: 0 }],
  theorems: [
    { id: 'thm-a', kind: 'thm', number: '1', title: 'A', page: 2, pageEnd: 6 },
    { id: 'thm-b', kind: 'lem', number: '2', title: 'B', page: 4, pageEnd: 4 },
  ],
}

/** An English chapter: the labels must read Theorem / Definition, not 定理. */
const EN_SOURCE = {
  book: 'book-en',
  code: 'c09',
  provider: 'text',
  sections: [
    { id: 's-9.1', number: '9.1', title: 'Groups and homomorphisms', page: 1, order: 0 },
    { id: 's-9.2', number: '9.2', title: 'Normal subgroups', page: 4, order: 1 },
  ],
  theorems: [
    { id: 'thm-thm-9.2', kind: 'thm', number: '9.2', title: 'First isomorphism theorem', page: 6, pageEnd: 7, statement: 'Let f be a homomorphism; then G/ker f is isomorphic to im f.' },
    { id: 'thm-def-9.1', kind: 'def', number: '9.1', title: 'Group', page: 1, pageEnd: 1, statement: 'A group is a set with an associative operation, an identity and inverses.' },
  ],
}

/** A request function that records what it was asked for. */
function fakeRequest(handler) {
  const calls = []
  const request = async (method, path) => {
    calls.push({ method, path })
    return handler(calls.length, method, path)
  }
  return { request, calls }
}

/* ------------------------------------------------ 1. reading a source -- */

clearChapterSourceCache()
const okRequest = fakeRequest(() => ({ ok: true, source: SOURCE }))
const first = await readChapterSource('book 1&x', 'c/01', { request: okRequest.request })
ok('a valid source comes back as the record', first === SOURCE)
ok('the read asks GET chapter-source', okRequest.calls.length === 1
  && okRequest.calls[0].method === 'GET', okRequest.calls)
ok('both query fields are URL-encoded',
  okRequest.calls[0].path === 'chapter-source?book=book%201%26x&code=c%2F01', okRequest.calls[0].path)

const second = await readChapterSource('book 1&x', 'c/01', { request: okRequest.request })
ok('a successful read is cached in memory', second === SOURCE && okRequest.calls.length === 1)

const noText = fakeRequest(() => {
  const error = new Error('这一章还没有文本')
  error.code = 'no-chapter-text'
  throw error
})
const missing = await readChapterSource('book-2', 'c02', { request: noText.request })
ok('404 no-chapter-text is a quiet null', missing === null)
const retry = fakeRequest(() => ({ source: SOURCE }))
const afterMissing = await readChapterSource('book-2', 'c02', { request: retry.request })
ok('a failed read is not cached', afterMissing === SOURCE && retry.calls.length === 1)

const broken = fakeRequest(() => {
  throw new Error('HTTP 500')
})
ok('any other failure is a quiet null', (await readChapterSource('book-3', 'c03', { request: broken.request })) === null)
ok('a request that throws synchronously is still a quiet null',
  (await readChapterSource('book-3b', 'c03', { request: () => { throw new Error('no fetch') } })) === null)
const noSource = fakeRequest(() => ({ ok: true }))
ok('an answer without a source record is null',
  (await readChapterSource('book-4', 'c04', { request: noSource.request })) === null)

const untouched = fakeRequest(() => ({ source: SOURCE }))
ok('empty ids never reach the route',
  (await readChapterSource('', 'c01', { request: untouched.request })) === null
  && (await readChapterSource('book-1', '', { request: untouched.request })) === null
  && untouched.calls.length === 0)

clearChapterSourceCache()
const many = fakeRequest((_call, _method, path) => {
  const code = path.split('code=')[1] ?? ''
  return { source: { code } }
})
for (let index = 0; index < 33; index += 1) {
  await readChapterSource('book-lru', `c${index}`, { request: many.request })
}
const beforeEvict = many.calls.length
await readChapterSource('book-lru', 'c0', { request: many.request })
ok('the cache keeps the newest reads only', many.calls.length === beforeEvict + 1,
  { before: beforeEvict, after: many.calls.length })
await readChapterSource('book-lru', 'c32', { request: many.request })
ok('a recent chapter is still cached', many.calls.length === beforeEvict + 1)

/* ------------------------------------------------ 2. addressing a page -- */

ok('the section that opens the chapter is the page-1 address',
  addressAtPage(SOURCE, 1)?.id === 's-1.1', addressAtPage(SOURCE, 1))
ok('a page after the section but before the theorem keeps the section',
  addressAtPage(SOURCE, 2)?.id === 's-1.1', addressAtPage(SOURCE, 2))
ok('a theorem on its own page is the address',
  addressAtPage(SOURCE, 3)?.id === 'thm-thm-1.2', addressAtPage(SOURCE, 3))
ok('a page inside a cross-page theorem is that theorem',
  addressAtPage(SOURCE, 7)?.id === 'thm-def-1.4', addressAtPage(SOURCE, 7))
ok('an unnumbered exercise row is still an address',
  addressAtPage(SOURCE, 9)?.id === 'thm-exr-1', addressAtPage(SOURCE, 9))
ok('a page past the last address keeps the nearest one',
  addressAtPage(SOURCE, 100)?.id === 'thm-exr-1', addressAtPage(SOURCE, 100))
ok('an invalid page has no address', addressAtPage(SOURCE, 0) === null)
ok('a source with no rows has no address', addressAtPage({ sections: [], theorems: [] }, 3) === null)
ok('the later start wins when two statements overlap',
  addressAtPage(OVERLAP, 4)?.id === 'thm-b', addressAtPage(OVERLAP, 4))
ok('a page before the first address gets the first one',
  addressAtPage({ sections: [{ id: 's-9', number: '9', title: '后文', page: 9 }], theorems: [] }, 1)?.id === 's-9')

/* ------------------------------------------------------ 3. the label -- */

useDictionary(zh)

ok('a numbered section reads §number title',
  addressLabel(SOURCE, { type: 'section', number: '1.1', title: '集合' }) === '§1.1 集合',
  addressLabel(SOURCE, { type: 'section', number: '1.1', title: '集合' }))
ok('a numbered theorem carries its Chinese kind word',
  addressLabel(SOURCE, { type: 'theorem', kind: 'thm', number: '1.2', title: '并集' }) === '定理 1.2 并集',
  addressLabel(SOURCE, { type: 'theorem', kind: 'thm', number: '1.2', title: '并集' }))
ok('an unnumbered section shows its title without a prefix',
  addressLabel(SOURCE, { type: 'section', number: '', title: '前言' }) === '前言')
ok('an unnumbered section with no title still has a word',
  addressLabel(SOURCE, { type: 'section', number: '', title: '' }) === '节')
ok('an unnumbered theorem with no title is just its kind',
  addressLabel(SOURCE, { type: 'theorem', kind: 'def', number: '', title: '' }) === '定义')
ok('an exercise row reuses the session mode word',
  addressLabel(SOURCE, { type: 'theorem', kind: 'exr', number: '', title: '第一组' }) === '习题 第一组',
  addressLabel(SOURCE, { type: 'theorem', kind: 'exr', number: '', title: '第一组' }))
ok('a missing address has no label', addressLabel(SOURCE, null) === '')

// The label follows the book, not the UI: each block below binds one
// dictionary and proves the other language still wins where the text says so.
useDictionary(zh)
ok('an English chapter says Theorem under a Chinese UI',
  addressLabel(EN_SOURCE, { type: 'theorem', kind: 'thm', number: '9', title: 'Simple groups' }) === 'Theorem 9 Simple groups',
  addressLabel(EN_SOURCE, { type: 'theorem', kind: 'thm', number: '9', title: 'Simple groups' }))
ok('an English chapter says Definition without a title',
  addressLabel(EN_SOURCE, { type: 'theorem', kind: 'def', number: '2', title: '' }) === 'Definition 2',
  addressLabel(EN_SOURCE, { type: 'theorem', kind: 'def', number: '2', title: '' }))

useDictionary(en)
ok('a Chinese chapter keeps its Chinese labels under an English UI',
  addressLabel(SOURCE, { type: 'theorem', kind: 'thm', number: '1.2', title: '并集' }) === '定理 1.2 并集',
  addressLabel(SOURCE, { type: 'theorem', kind: 'thm', number: '1.2', title: '并集' }))
ok('an English chapter keeps §number title',
  addressLabel(EN_SOURCE, { type: 'section', number: '9.1', title: 'Groups' }) === '§9.1 Groups',
  addressLabel(EN_SOURCE, { type: 'section', number: '9.1', title: 'Groups' }))
ok('an English chapter’s unnumbered section still has a word',
  addressLabel(EN_SOURCE, { type: 'section', number: '', title: '' }) === 'Section',
  addressLabel(EN_SOURCE, { type: 'section', number: '', title: '' }))
ok('a chapter with no text falls back to the UI language',
  addressLabel({}, { type: 'theorem', kind: 'lem', number: '', title: '' }) === 'Lemma',
  addressLabel({}, { type: 'theorem', kind: 'lem', number: '', title: '' }))

/* ------------------------------------------------------ 4. menu rows -- */

const rows = sourceMenuRows(SOURCE)
ok('the menu lists both sections and all statements', rows.length === 5, rows.length)
ok('the rows are sorted by page', rows.map(row => row.page).join(',') === '1,3,6,6,9', rows.map(row => row.page))
ok('a section opens the page it shares with a statement',
  rows.findIndex(row => row.id === 's-1.3') < rows.findIndex(row => row.id === 'thm-def-1.4'),
  rows.map(row => row.id))
ok('no proof or proof-step row is listed',
  rows.every(row => (row.type === 'section' || row.type === 'theorem')
    && !row.id.startsWith('step-') && !row.id.startsWith('proof-')), rows)
ok('a cross-page theorem keeps its end page',
  rows.find(row => row.id === 'thm-def-1.4')?.pageEnd === 8)

const duplicate = sourceMenuRows({
  sections: [
    { id: 's-1', number: '1', title: '重复', page: 1 },
    { id: 's-1', number: '1', title: '重复', page: 1 },
  ],
  theorems: [
    { id: 'thm-x', kind: 'thm', number: '1', title: 'X', page: 2 },
    { id: 'thm-x', kind: 'thm', number: '1', title: 'X', page: 2 },
  ],
})
ok('a repeated id is listed once', duplicate.length === 2, duplicate.map(row => row.id))

const invalid = sourceMenuRows({
  sections: [
    { id: '', number: '1', title: '无 id', page: 1 },
    { id: 's-ok', number: '2', title: '有效', page: 2 },
  ],
  theorems: [
    { id: 'thm-bad', kind: 'thm', number: '3', title: '无页', page: 0 },
  ],
})
ok('rows without an id or a page are dropped',
  invalid.length === 1 && invalid[0].id === 's-ok', invalid)
ok('a null source has no rows', sourceMenuRows(null).length === 0)

/* ------------------------------------------------ 4b. the book page -- */

ok('the range start plus the chapter page is the book page',
  bookPageOf('11-17', 3) === 13, bookPageOf('11-17', 3))
ok('every range dash the catalog uses reads the same start',
  ['11-17', '11–17', '11—17', '11~17'].every(range => bookPageOf(range, 1) === 11))
ok('the first chapter page is the range start',
  bookPageOf('p056-104', 1) === 56, bookPageOf('p056-104', 1))
ok('a chapter page must be a positive page',
  bookPageOf('11-17', 0) === 0 && bookPageOf('11-17', '') === 0)
ok('a missing or malformed range has no book page',
  bookPageOf('', 3) === 0 && bookPageOf(null, 3) === 0 && bookPageOf('第x页', 3) === 0)
ok('a zero start is not a page', bookPageOf('0-9', 1) === 0)

/* ------------------------------------------------ 5. the source seam -- */

const reader = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
const side = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
const address = readFileSync(new URL('../src/client/features/reader/address.js', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')

ok('the 100% reader mounts one address chip', reader.includes('h(AddressChip, {'))
ok('the reader chip jumps with the reader origin', reader.includes("origin: 'reader'"))
ok('the reader chip waits for the PDF page count',
  reader.includes("enabled: reader.name === '' && reader.phase === 'ready'"))
ok('the reader chip uses the page box writer',
  reader.includes('onJump: row => {')
  && reader.includes('props.onAddress(row)')
  && reader.includes('props.onPage(row.page)'))
ok('the right column / split pane mounts one address chip', side.includes('h(AddressChip, {'))
ok('the side chip jumps with the side origin', side.includes("origin: 'side'"))
ok('the right column writes the chapter page through setChapterPage',
  side.includes("setChapterPage(bookId, code, 'side', row.page)"))
ok('a pane uses its existing local page writer', side.includes('goPage(row.page)'))
ok('the chip fallback writes through setChapterPage',
  address.includes('setChapterPage(bookId, code, origin, row.page)'))
ok('the chip is hidden without a source or an address',
  address.includes('source === null || current === null || rows.length === 0'))
ok('the menu closes on an outside pointerdown',
  address.includes("document.addEventListener('pointerdown', onPointerDown, true)"))
ok('the menu closes on Escape', address.includes("event.key !== 'Escape'"))
ok('the menu portals to the body so its coordinates stay viewport-based',
  address.includes('})), document.body)'))
ok('the portalled menu reuses the existing token-bearing menu class',
  address.includes('md-pane-menu md-chat-model-menu md-address-menu'))
ok('the address module writes no localStorage', !address.includes('localStorage'))
ok('the address module adds no storage key', !address.includes('pdfdesk:'))
// 2026-12-14: the chip's box model moved out of an inline style and into the
// theme, so the reader bar can give it a floor — an inline `min-width: 0` beat
// every stylesheet rule and let a crowded bar squeeze it to a caret-only blob.
ok('the chip keeps its box model in the theme, not inline',
  address.includes("className: 'md-address-wrap'")
  && !address.includes('minWidth: 0, flex')
  && theme.includes('.md-address-wrap { display: inline-flex; align-items: center; min-width: 0; flex: 0 1 auto; }')
  && theme.includes('.md-reader .md-reader-bar .md-address-wrap { min-width: 132px; }'))
ok('the chip is exported for both mounts', typeof AddressChip === 'function')
ok('the reader hands the chapter range to the chip',
  reader.includes('pages: props.chapterPages'))
ok('the right column / split pane hands the chapter range to the chip',
  side.includes('pages: chapterPages'))
ok('the menu page label pairs the chapter page with the book page',
  address.includes("format('bookmarkPage', { page: row.page })")
  && address.includes('` · p${bookPage}`'), address.slice(address.indexOf('const pageLabel')))
ok('the menu row title carries the same two page numbers',
  address.includes('title: `${rowLabel} · ${pageLabel}`'))
ok('the chip reads the document language once and hands it to every label',
  address.includes('const lang = useMemo(() => documentLang(source), [source])')
  && address.includes('addressLabel(source, row, lang)')
  && address.includes('addressLabel(source, current, lang)'))
ok('no book page is guessed without a range', bookPageOf(undefined, 3) === 0)

/* -------------------------------------------------------- 6. locale -- */

const ADDRESS_KEYS = [
  'addressChip', 'addressMenu', 'addressSection',
  'addressThm', 'addressDef', 'addressLem', 'addressCor', 'addressProp', 'addressEx', 'addressAx',
]
const missingZh = ADDRESS_KEYS.filter(key => typeof zh[key] !== 'string' || zh[key] === '')
const missingEn = ADDRESS_KEYS.filter(key => typeof en[key] !== 'string' || en[key] === '')
ok('every address key exists in the Chinese dictionary', missingZh.length === 0, missingZh)
ok('every address key exists in the English dictionary', missingEn.length === 0, missingEn)
ok('the chip and menu copy differs between the dictionaries',
  zh.addressChip !== en.addressChip && zh.addressMenu !== en.addressMenu)
ok('the theorem kind is translated', zh.addressThm === '定理' && en.addressThm === 'Theorem')
ok('exercises reuse the existing mode.exercise key',
  zh['mode.exercise'] === '习题' && en['mode.exercise'] === 'Exercises')

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
