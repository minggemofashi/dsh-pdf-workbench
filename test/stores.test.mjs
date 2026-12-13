/**
 * Store schema and durability checks (Phase 1.3 of docs/REFACTOR-PLAN-2026-12.md).
 *
 *   node test/stores.test.mjs
 *
 * Every store under `src/host/stores/` must keep the four promises the plan
 * makes: a versioned document, sanitized input, an atomic write (no half file,
 * no leftover temp file), and a damaged file that reads as its safe default
 * instead of throwing.
 *
 * The fixtures are written by the stores themselves, so this test also freezes
 * the on-disk shape: a field rename or a version bump fails here first.
 */
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { BOOKMARKS_FORMAT, bookmarksFile, readBookmarks, writeBookmarks } from '../src/host/stores/bookmarks.js'
import { BLANKS_FORMAT, MAX_IMAGE_CHARS, blanksFile, createBlank, readBlanks } from '../src/host/stores/blanks.js'
import { CONCEPTS_FORMAT, conceptsFile, markConcepts, readConcepts } from '../src/host/stores/concepts.js'
import { journalDir, journalFile, listJournalDays, readJournal, writeJournal } from '../src/host/stores/journal.js'
import { LinksStore } from '../src/host/stores/links.js'
import { NOTEBOOK_FORMAT, emptyNotebook, notebookFile, readNotebook, stripRetiredBlocks, upsertCard, writeNotebook } from '../src/host/stores/notebook.js'
import { PendingStore } from '../src/host/stores/pending.js'
import { ShelfGroups } from '../src/host/stores/shelves.js'
import { defaultState, readState, sanitizeState, writeState } from '../src/host/stores/state.js'
import { QUESTIONS_FORMAT, questionsFile, readQuestions, writeQuestions } from '../src/host/stores/questions.js'
import { ANNOTATION_FORMAT, readAnnotations, writeAnnotations } from '../src/host/stores/annotations.js'
import {
  PRODUCTS_FORMAT,
  adaptDirectoryFiles,
  adaptLegacyProducts,
  adaptTracedProducts,
  legacyProductInkKeys,
  productInkKey,
  productsFile,
  readProductRecords,
  readProducts,
  removeProduct,
  upsertProduct,
} from '../src/host/stores/products.js'
import { STORES, STORE_IDS } from '../src/host/stores/registry.js'
import { readSource, sourceFile } from '../src/host/stores/source.js'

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

/** Two JSON values are equal. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/** No `*.tmp` file is left beside one store file. */
async function noTempFiles(dir, name) {
  const names = await readdir(dir)
  ok(`no temp file left for ${name}`, names.every(entry => !entry.endsWith('.tmp')), names)
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-stores-'))

/* -------------------------------------------------------------------- state -- */
const statePath = join(root, 'state.json')
same('state default has version 4', defaultState().version, 4)
const written = await writeState(statePath, {
  view: 'book',
  bookId: '概率论',
  activeChapter: 'c04',
  expandedByBook: { 概率论: ['c00', 'c04', 'bad code'] },
  reader: { bookId: '概率论', code: 'c04', name: '', page: 7, mode: 'continuous', scale: 1.25 },
})
same('state write returns the sanitized document', written.version, 4)
same('state keeps one valid chapter', written.expandedByBook['概率论'], ['c00', 'c04'])
const stored = JSON.parse(await readFile(statePath, 'utf8'))
same('state file starts with the version', stored.version, 4)
same('state file keeps the reader position', stored.reader.page, 7)
await noTempFiles(root, 'state.json')
same('state reads back what it wrote', (await readState(statePath)).reader.code, 'c04')
await writeFile(statePath, '{ this is not json', 'utf8')
same('damaged state reads as the default', await readState(statePath), defaultState())
same('sanitizeState forces the version', sanitizeState({ version: 99 }).version, 4)

/* ------------------------------------------------------------------ pending -- */
const pendingFile = join(root, 'pending.json')
const pending = new PendingStore(pendingFile)
await pending.put('session-1', { title: '[数学分析 c01] 答疑', bookId: '数学分析', code: 'c01', mode: 'qa' })
const pendingFileJson = JSON.parse(await readFile(pendingFile, 'utf8'))
same('pending file is version 1', pendingFileJson.version, 1)
ok('pending file holds the entry', typeof pendingFileJson.entries['session-1'] === 'object')
same('pending list returns the entry', (await pending.list())['session-1'].code, 'c01')
let refused = false
try {
  await pending.put('session-2', { title: '', bookId: '书', code: 'c01', mode: 'qa' })
} catch {
  refused = true
}
ok('pending refuses an incomplete entry', refused)
same('pending take removes the entry', (await pending.take('session-1')).mode, 'qa')
same('pending take is idempotent', await pending.take('session-1'), null)
await noTempFiles(root, 'pending.json')
await writeFile(pendingFile, 'not json', 'utf8')
const pendingAfterDamage = new PendingStore(pendingFile)
same('damaged pending reads as empty', await pendingAfterDamage.list(), {})

/* -------------------------------------------------------------------- links -- */
const linksFile = join(root, 'links.json')
const links = new LinksStore(linksFile)
await links.add('session-1', { bookId: '数学分析', code: 'c01', mode: 'qa' })
const linksJson = JSON.parse(await readFile(linksFile, 'utf8'))
same('links file is version 1', linksJson.version, 1)
same('links file is keyed by session', Object.keys(linksJson.links), ['session-1'])
const linkList = await links.list()
same('links list returns the placement', linkList['session-1'][0].code, 'c01')
const guideLink = await links.add('session-2', { bookId: '数学分析', code: 'c02', mode: 'guide' })
same('a guide session can be linked to its chapter', guideLink[0].mode, 'guide')
await links.remove('session-2', '数学分析', 'c02')
await links.remove('session-1', '数学分析', 'c01')
same('links remove empties the session', await links.list(), {})
await noTempFiles(root, 'links.json')
await writeFile(linksFile, '{"version":1,"links":{"bad id":[]}}', 'utf8')
const linksAfterDamage = new LinksStore(linksFile)
same('links drops an unsafe session key', await linksAfterDamage.list(), {})

/* ------------------------------------------------------------------ shelves -- */
const shelvesFile = join(root, 'shelves.json')
const shelves = new ShelfGroups(shelvesFile)
const saved = await shelves.put('lib-1', {
  hidden: ['隐藏书'],
  shelves: [
    { id: 'g-root', name: '根', books: ['书-根'] },
    { id: 'g-child', name: '子', books: ['书-子'], parent: 'g-root' },
    { id: 'g-cycle', name: '环', books: [], parent: 'g-root' },
  ],
  main: ['书-主'],
})
same('shelves store keeps the tree', saved.shelves.length, 3)
const shelvesJson = JSON.parse(await readFile(shelvesFile, 'utf8'))
same('shelves file is version 1', shelvesJson.version, 1)
same('shelves file is keyed by library', Object.keys(shelvesJson.libraries), ['lib-1'])
await noTempFiles(root, 'shelves.json')
const reloaded = new ShelfGroups(shelvesFile)
same('shelves reload the same library', (await reloaded.get('lib-1')).hidden, ['隐藏书'])
await writeFile(shelvesFile, 'garbage', 'utf8')
const shelvesAfterDamage = new ShelfGroups(shelvesFile)
same('damaged shelves read as empty groups', await shelvesAfterDamage.get('lib-1'), { hidden: [], shelves: [], main: [] })

/* ---------------------------------------------------------------- bookmarks -- */
const bookmarksPath = bookmarksFile(join(root, 'library'), '数学分析', 'c01')
await writeBookmarks(join(root, 'library'), '数学分析', 'c01', {
  bookmarks: [
    { id: 'b-1', title: '定理 2.1', page: 12 },
    { id: 'bad id', title: '坏', page: 3 },
  ],
})
const bookmarksJson = JSON.parse(await readFile(bookmarksPath, 'utf8'))
same('bookmarks file format is 1', bookmarksJson.format, BOOKMARKS_FORMAT)
same('bookmarks keep the valid mark', bookmarksJson.bookmarks.map(mark => mark.id), ['b-1'])
same('bookmarks read back', (await readBookmarks(join(root, 'library'), '数学分析', 'c01')).bookmarks.length, 1)
await writeFile(bookmarksPath, 'no json here', 'utf8')
same('damaged bookmarks read as empty', (await readBookmarks(join(root, 'library'), '数学分析', 'c01')).bookmarks, [])

/* ----------------------------------------------------------------- questions -- */
const questionsPath = questionsFile(join(root, 'library'), '数学分析', 'c01')
await writeQuestions(join(root, 'library'), '数学分析', 'c01', {
  questions: [
    { id: 'q-1', page: 12, rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, name: '这里为什么成立' },
    { id: 'bad id', page: 3, rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, name: '坏' },
  ],
})
const questionsJson = JSON.parse(await readFile(questionsPath, 'utf8'))
same('questions file format is 1', questionsJson.format, QUESTIONS_FORMAT)
same('questions keep the valid mark', questionsJson.questions.map(question => question.id), ['q-1'])
same('questions read back', (await readQuestions(join(root, 'library'), '数学分析', 'c01')).questions.length, 1)
await writeFile(questionsPath, 'garbage', 'utf8')
same('damaged questions read as empty', (await readQuestions(join(root, 'library'), '数学分析', 'c01')).questions, [])

/* -------------------------------------------------------------------- blanks -- */
const blanksPath = blanksFile(join(root, 'library'), '数学分析', 'c01')
const blank = await createBlank(join(root, 'library'), '数学分析', 'c01', { title: '推导' })
ok('blank create returns an id', typeof blank.id === 'string' && blank.id.startsWith('b-'), blank)
const blanksJson = JSON.parse(await readFile(blanksPath, 'utf8'))
same('blanks file format is 1', blanksJson.format, BLANKS_FORMAT)
same('blanks list holds the sheet', (await readBlanks(join(root, 'library'), '数学分析', 'c01')).blanks.length, 1)
// Old sheets predate the endless canvas: no `view`, coordinates already A4
// fractions. They must load exactly as drawn, with the default viewport, so the
// canvas needs no data migration.
await writeFile(blanksPath, JSON.stringify({
  format: 1,
  book: '数学分析',
  code: 'c01',
  blanks: [{
    id: 'b-legacy',
    title: '旧笔迹',
    createdAt: 1,
    updatedAt: 2,
    size: { width: 794, height: 1123 },
    elements: [{ kind: 'stroke', points: [[0.25, 0.5], [0.35, 0.6]], color: '#111111', width: 2 }],
    placement: { page: 1, x: 0.2, y: 0.2, w: 0.2, h: 0.2 },
  }],
}), 'utf8')
const legacyBlanks = await readBlanks(join(root, 'library'), '数学分析', 'c01')
same('a legacy blank keeps its marks', legacyBlanks.blanks[0].elements[0].points, [[0.25, 0.5], [0.35, 0.6]])
same('a legacy blank gets the default viewport', legacyBlanks.blanks[0].view, { x: 0, y: 0, zoom: 1 })
same('a legacy blank keeps its placement', legacyBlanks.blanks[0].placement.page, 1)
same('a legacy blank keeps the file format', legacyBlanks.format, BLANKS_FORMAT)

// A pasted image is an inline data URL: no file paths in a sheet, and an
// external URL (or a non-image data URL) must be dropped on the way in.
const pngData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
same('the image cap is 4 MB', MAX_IMAGE_CHARS, 4_000_000)
await writeFile(blanksPath, JSON.stringify({
  format: 1,
  book: '数学分析',
  code: 'c01',
  blanks: [{
    id: 'b-image',
    title: '贴图',
    createdAt: 1,
    updatedAt: 2,
    size: { width: 794, height: 1123 },
    elements: [
      { kind: 'image', x: 0.1, y: 0.2, w: 0.4, h: 0.3, src: pngData },
      { kind: 'image', x: 0.1, y: 0.2, w: 0.4, h: 0.3, src: 'https://example.com/a.png' },
      { kind: 'image', x: 0.1, y: 0.2, w: 0.4, h: 0.3, src: 'data:text/html;base64,AAAA' },
      { kind: 'image', x: 0.1, y: 0.2, w: 0, h: 0.3, src: pngData },
    ],
  }],
}), 'utf8')
const imageBlanks = await readBlanks(join(root, 'library'), '数学分析', 'c01')
same('a pasted image survives a read', imageBlanks.blanks[0].elements.length, 1)
same('the image keeps its data URL', imageBlanks.blanks[0].elements[0].src, pngData)
same('the image keeps its box', [imageBlanks.blanks[0].elements[0].x, imageBlanks.blanks[0].elements[0].w], [0.1, 0.4])
ok('a remote image URL is dropped', imageBlanks.blanks[0].elements.every(entry => entry.src === pngData))

/* ------------------------------------------------------------------ concepts -- */
const conceptsPath = conceptsFile(join(root, 'library'), '数学分析')
await markConcepts(join(root, 'library'), '数学分析', 'c01', [{ name: '一致连续', state: 'shaky' }], { sessionId: 'session-probe', kind: 'user' })
const conceptsJson = JSON.parse(await readFile(conceptsPath, 'utf8'))
same('concepts file format is 1', conceptsJson.format, CONCEPTS_FORMAT)
ok('concepts keep the marked name', conceptsJson.concepts.some(entry => entry.name === '一致连续'), conceptsJson.concepts)
same('concepts read back', (await readConcepts(join(root, 'library'), '数学分析')).book, '数学分析')

/* ------------------------------------------------------------------- journal -- */
const journalPath = journalFile(join(root, 'library'), '2026-12-01')
await writeJournal(join(root, 'library'), '2026-12-01', '# 今天\n\n读完第一节\n')
same('journal writes one day', (await readJournal(join(root, 'library'), '2026-12-01')).markdown.includes('读完第一节'), true)
ok('journal lists the day', (await listJournalDays(join(root, 'library'))).days.some(entry => entry.day === '2026-12-01'))
await writeFile(journalPath, '', 'utf8')
same('an empty journal day reads as empty text', (await readJournal(join(root, 'library'), '2026-12-01')).markdown, '')

/* --------------------------------------------------------------- annotations -- */
const annotationsPath = join(root, 'library', '.pdfdesk', 'annotations', '数学分析', 'c01.json')
const annotationsWritten = await writeAnnotations(join(root, 'library'), '数学分析', 'c01', 3, { marks: [{ id: 'a-1', kind: 'pen', points: [] }], masks: [] })
const annotationsJson = JSON.parse(await readFile(annotationsPath, 'utf8'))
same('annotations file format is 1', annotationsJson.format, ANNOTATION_FORMAT)
const annotationsBack = await readAnnotations(join(root, 'library'), '数学分析', 'c01')
ok('annotations read back the page', annotationsBack.pages['3'] !== undefined, Object.keys(annotationsBack.pages))
ok('annotations write returns an update time', typeof annotationsWritten.updatedAt === 'number', annotationsWritten)
await writeFile(annotationsPath, 'nope', 'utf8')
same('damaged annotations read as empty', (await readAnnotations(join(root, 'library'), '数学分析', 'c01')).pages, {})

/* ------------------------------------------------------------------ products -- */
// P2 2.1: one `ProductRecord` per product (`book|code|stem`), the three read-only
// adapters that fold the old sources into it, and the product ink key. The old
// format-1 file must stay untouched by a read.
const productsLibrary = join(root, 'products-library')
const productStem = '第一章 笔记'
const created = await upsertProduct(productsLibrary, '数学分析', 'c01', {
  stem: productStem,
  sessionId: 'sess-publish',
  title: '[数学分析 c01] 第一章 笔记 · 提取',
  mode: 'extract',
  files: [
    { name: '第一章 笔记.md', kind: 'md' },
    { name: '第一章 笔记.pdf', kind: 'pdf' },
  ],
})
ok('a product gets the contract id', created !== null && created.id === '数学分析|c01|第一章 笔记', created)
same('the record keeps its files', created.files.map(file => file.kind), ['md', 'pdf'])
same('the record nests its source', created.source, { sessionId: 'sess-publish', mode: 'extract' })
const productsJson = JSON.parse(await readFile(productsFile(productsLibrary, '数学分析', 'c01'), 'utf8'))
same('products file format is 2', productsJson.format, PRODUCTS_FORMAT)
same('the file holds the record by stem', productsJson.products[productStem].id, '数学分析|c01|第一章 笔记')
await noTempFiles(join(productsLibrary, '.pdfdesk', 'products', '数学分析'), 'products.json')

const rewritten = await upsertProduct(productsLibrary, '数学分析', 'c01', {
  stem: productStem,
  sessionId: 'sess-other',
  title: '[数学分析 c01] 第一章 笔记 · 答疑',
  mode: 'qa',
})
same('a repeat upsert keeps the creator', rewritten.source.sessionId, 'sess-publish')
same('a repeat upsert keeps createdAt and moves updatedAt', [rewritten.createdAt, rewritten.updatedAt >= created.updatedAt], [created.createdAt, true])
same('a repeat upsert keeps one record', Object.keys((await readProductRecords(productsLibrary, '数学分析', 'c01')).products), [productStem])
same('an upsert without files keeps the known files', rewritten.files.map(file => file.name), ['第一章 笔记.md', '第一章 笔记.pdf'])
same('the flat read projects the old row', (await readProducts(productsLibrary, '数学分析', 'c01')).products[productStem].sessionId, 'sess-publish')

same('an upsert without a session is refused', await upsertProduct(productsLibrary, '数学分析', 'c01', { stem: '无主' }), null)
same('an upsert with a path-ish stem is refused', await upsertProduct(productsLibrary, '数学分析', 'c01', { stem: '../坏', sessionId: 'sess-1' }), null)
same('an upsert into a non-chapter code is refused', await upsertProduct(productsLibrary, '数学分析', 'ch01', { stem: '甲', sessionId: 'sess-1' }), null)

/* ------------------------------------------------------------- adapters -- */
const scanned = adaptDirectoryFiles('数学分析', 'c01', [
  { name: '第一章 笔记.md', mtime: 1000 },
  { name: '第一章 笔记.pdf', mtime: 2000 },
  { name: 'c01_logic.png', mtime: 1500 },
  { name: '作业 10_解析版.docx', mtime: 3000 },
  { name: 'doc.tex' },
])
same('the scan folds md + pdf of one stem into one product', scanned['第一章 笔记'].files.map(file => file.kind), ['md', 'pdf'])
same('a picture is a product of its own', scanned.c01_logic.files, [{ name: 'c01_logic.png', kind: 'image' }])
same('an office document is a product of its own', scanned['作业 10_解析版'].files, [{ name: '作业 10_解析版.docx', kind: 'office' }])
ok('a build intermediate is not a product file', scanned.doc === undefined, Object.keys(scanned))
same('a scanned product has no source', scanned['第一章 笔记'].source, { sessionId: '', mode: '' })
same('a scanned product takes its file times', [scanned['第一章 笔记'].createdAt, scanned['第一章 笔记'].updatedAt], [1000, 2000])
same('a product with only one format lists only that file', adaptDirectoryFiles('数学分析', 'c01', ['缺 md 的产物.pdf'])['缺 md 的产物'].files.map(file => file.name), ['缺 md 的产物.pdf'])
const scannedDocument = adaptDirectoryFiles('数学分析', 'c06', [
  { name: '文档.md', mtime: 1000 },
  { name: '文档.html', mtime: 2000 },
  { name: '文档.html.meta.json' },
])
same('a generated document folds into its Markdown product', scannedDocument['文档'].files, [
  { name: '文档.md', kind: 'md' },
  { name: '文档.html', kind: 'html' },
])
same('the generated document sidecar is not a product file', Object.keys(scannedDocument), ['文档'])
const otherChapter = adaptDirectoryFiles('数学分析', 'c02', [{ name: '第一章 笔记.pdf' }])
ok('the same stem in another chapter is another product', otherChapter['第一章 笔记'].id === '数学分析|c02|第一章 笔记' && otherChapter['第一章 笔记'].id !== scanned['第一章 笔记'].id)

await writeFile(productsFile(productsLibrary, '数学分析', 'c02'), JSON.stringify({
  format: 1,
  book: '数学分析',
  code: 'c02',
  products: {
    '旧产物': { sessionId: 'sess-old', title: '[数学分析 c02] 旧产物 · 提取', mode: 'extract', createdAt: 111, updatedAt: 222 },
  },
}), 'utf8')
const legacy = (await readProductRecords(productsLibrary, '数学分析', 'c02')).products['旧产物']
same('a format-1 row becomes a ProductRecord', [legacy.id, legacy.source.sessionId, legacy.source.mode], ['数学分析|c02|旧产物', 'sess-old', 'extract'])
same('a format-1 record claims no files it cannot see', legacy.files, [])
same('a format-1 record keeps its times', [legacy.createdAt, legacy.updatedAt], [111, 222])
same('a read leaves the old file on format 1', JSON.parse(await readFile(productsFile(productsLibrary, '数学分析', 'c02'), 'utf8')).format, 1)
same('the legacy adapter maps a bare row', adaptLegacyProducts('数学分析', 'c02', { 旧产物: { sessionId: 'sess-old', mode: 'extract', at: 42 } })['旧产物'].createdAt, 42)
const traced = adaptTracedProducts('数学分析', 'c01', [
  { stem: '追溯产物', sessionId: 'sess-trace', title: '[数学分析 c01] 追溯产物 · 答疑', mode: 'qa', at: 5000 },
])
same('a traced row becomes a ProductRecord', [traced['追溯产物'].id, traced['追溯产物'].source.mode, traced['追溯产物'].createdAt], ['数学分析|c01|追溯产物', 'qa', 5000])
same('a traced row is not written by the adapter', (await readProductRecords(productsLibrary, '数学分析', 'c01')).products['追溯产物'], undefined)
ok('the adapters never create a store file', existsSync(productsFile(productsLibrary, '数学分析', 'c05')) === false)

await writeFile(productsFile(productsLibrary, '数学分析', 'c03'), '{"format":2,"products":', 'utf8')
same('damaged products read as empty', (await readProductRecords(productsLibrary, '数学分析', 'c03')).products, {})
same('the flat read of a damaged file is empty too', (await readProducts(productsLibrary, '数学分析', 'c03')).products, {})

/* -------------------------------------------------------------- ink keys -- */
same('the ink key is product:<id>:<page>', productInkKey(created, 7), 'product:数学分析|c01|第一章 笔记:7')
same('a format-1 record yields the same ink key', productInkKey(legacy, 3), 'product:数学分析|c02|旧产物:3')
ok('the same stem in two chapters gets two ink keys', productInkKey({ book: '数学分析', code: 'c01', stem: '同名' }, 1) !== productInkKey({ book: '数学分析', code: 'c02', stem: '同名' }, 1))
same('a page below 1 has no key', productInkKey(created, 0), '')
same('a record with no stem has no key', productInkKey({ book: '数学分析', code: 'c01' }, 1), '')
same('the old keys are the document-scoped ones', legacyProductInkKeys(created, 7), {
  annots: 'pdfdesk:annots:数学分析:c01:7:doc:第一章 笔记',
  masks: 'pdfdesk:masks:数学分析:c01:7:doc:第一章 笔记',
  history: 'pdfdesk:history:数学分析:c01:7:doc:第一章 笔记',
})
same('a record without a stem has no old keys', legacyProductInkKeys({ book: '数学分析', code: 'c01' }, 7), { annots: '', masks: '', history: '' })

/* ------------------------------------------------------------ stored ids -- */
// A record's id is derived, never trusted: a hand-edited file (or a copy from
// another chapter) cannot claim an ink key, and a file the product vocabulary
// cannot open never enters `files`.
await writeFile(productsFile(productsLibrary, '数学分析', 'c04'), JSON.stringify({
  format: 2,
  book: '数学分析',
  code: 'c04',
  products: {
    '越权': {
      id: '别的书|c99|越权',
      stem: '越权',
      book: '数学分析',
      code: 'c04',
      files: [{ name: '越权.pdf', kind: 'pdf' }, { name: 'doc.tex', kind: 'md' }],
      source: { sessionId: 'sess-2', mode: 'qa' },
      createdAt: 1,
      updatedAt: 2,
    },
  },
}), 'utf8')
const sealed = (await readProductRecords(productsLibrary, '数学分析', 'c04')).products['越权']
same('a stored id is recomputed, never trusted', sealed.id, '数学分析|c04|越权')
same('a file the product vocabulary cannot open is dropped', sealed.files, [{ name: '越权.pdf', kind: 'pdf' }])

/* ---------------------------------------------------------------- delete -- */
same('removing an unknown product is a no-op', await removeProduct(productsLibrary, '数学分析', 'c01', '没有这个'), false)
same('an id for another chapter removes nothing', await removeProduct(productsLibrary, '数学分析', 'c01', '数学分析|c02|第一章 笔记'), false)
ok('a product can be removed by id', await removeProduct(productsLibrary, '数学分析', 'c01', '数学分析|c01|第一章 笔记'))
same('the removed product is gone', (await readProductRecords(productsLibrary, '数学分析', 'c01')).products['第一章 笔记'], undefined)

/* ------------------------------------------------------------------- source -- */
// P4a: one chapter's parsed structure lives beside the library (never under
// `cache/`, which is wiped wholesale) and a damaged file reads as `null`.
const sourceLibrary = join(root, 'source-library')
same('the source file lives under .pdfdesk/source', sourceFile(sourceLibrary, '数学分析', 'c01'),
  join(sourceLibrary, '.pdfdesk', 'source', '数学分析', 'c01.json'))
same('a missing source record reads as null', await readSource(sourceLibrary, '数学分析', 'c01'), null)
await mkdir(join(sourceLibrary, '.pdfdesk', 'source', '数学分析'), { recursive: true })
await writeFile(join(sourceLibrary, '.pdfdesk', 'source', '数学分析', 'c01.json'), '{"format":1,"sections":', 'utf8')
same('a damaged source record reads as null', await readSource(sourceLibrary, '数学分析', 'c01'), null)

/* ----------------------------------------------------------------- notebook -- */
// P4b: address-aggregated cards live beside the source record. The same store
// promises apply: format 1, a derived card id, an atomic write, and a damaged or
// wrong-format file that reads as empty.
const notebookLibrary = join(root, 'notebook-library')
const notebookPath = notebookFile(notebookLibrary, '数学分析', 'c01')
same('the notebook file lives under .pdfdesk/notebook', notebookPath,
  join(notebookLibrary, '.pdfdesk', 'notebook', '数学分析', 'c01.json'))
same('a missing notebook reads as empty', await readNotebook(notebookLibrary, '数学分析', 'c01'),
  emptyNotebook('数学分析', 'c01'))
const notebookDoc = upsertCard(emptyNotebook('数学分析', 'c01'), {
  address: 'thm-thm-2.1',
  kind: 'theorem',
  page: 12,
  blocks: [{ type: 'guide-card', text: '这句话在讲什么' }],
}, 1_700_000_000_000)
const storedNotebook = await writeNotebook(notebookLibrary, '数学分析', 'c01', notebookDoc)
same('the notebook write returns the stored document', storedNotebook.cards.length, 1)
const notebookJson = JSON.parse(await readFile(notebookPath, 'utf8'))
same('the notebook file format is 1', notebookJson.format, NOTEBOOK_FORMAT)
same('the notebook keeps the derived card id', notebookJson.cards[0].id, 'card-thm-thm-2.1')
same('the notebook keeps the derived block id', notebookJson.cards[0].blocks[0].id, 'blk-1')
same('the notebook reads back its block',
  (await readNotebook(notebookLibrary, '数学分析', 'c01')).cards[0].blocks[0].text, '这句话在讲什么')
// 2026-12-13: the intent card is additive — a tag on the block plus 定性 / 具体疑问 /
// 为什么有疑问 — and a write must still land as `format: 1` with no migration.
await writeNotebook(notebookLibrary, '数学分析', 'c01', upsertCard(
  emptyNotebook('数学分析', 'c01'),
  {
    address: 'thm-def-2.2',
    kind: 'definition',
    blocks: [{
      type: 'qa',
      intent: 'why',
      fields: {
        lens: '前置知识欠缺',
        question: '为什么这一步成立',
        why: '把同态想成了群的',
        answer: '由定义',
        check: '拿 Z/2 试一遍',
      },
    }],
  },
  1_700_000_001_000,
))
const intentJson = JSON.parse(await readFile(notebookPath, 'utf8'))
same('an intent card keeps the notebook format 1', intentJson.format, NOTEBOOK_FORMAT)
same('the notebook stores the block intent tag', intentJson.cards[0].blocks[0].intent, 'why')
same('the notebook stores the intent-card fields, and writes no position',
  Object.keys(intentJson.cards[0].blocks[0].fields), ['lens', 'question', 'why', 'answer', 'check'])
same('the intent tag reads back untouched',
  (await readNotebook(notebookLibrary, '数学分析', 'c01')).cards[0].blocks[0].intent, 'why')
// 2026-12-13: a guide card may carry a short `name` beside its quoted text; it
// is an ordinary named field, stored first in the canonical order and read back.
await writeNotebook(notebookLibrary, '数学分析', 'c01', upsertCard(
  emptyNotebook('数学分析', 'c01'),
  {
    address: 'thm-thm-2.1',
    kind: 'theorem',
    blocks: [{
      type: 'guide-card',
      text: '设 $F$ 是一个域。',
      fields: { name: '素域', condition: '无真子域' },
    }],
  },
  1_700_000_002_000,
))
const namedJson = JSON.parse(await readFile(notebookPath, 'utf8'))
same('the notebook stores the card short name first among the fields',
  Object.keys(namedJson.cards[0].blocks[0].fields), ['name', 'condition'])
same('the card short name and quoted text read back',
  [(await readNotebook(notebookLibrary, '数学分析', 'c01')).cards[0].blocks[0].fields.name,
    (await readNotebook(notebookLibrary, '数学分析', 'c01')).cards[0].blocks[0].text],
  ['素域', '设 $F$ 是一个域。'])
await noTempFiles(join(notebookLibrary, '.pdfdesk', 'notebook', '数学分析'), 'notebook.json')

/* --------------------------- retiring 推导/习题 blocks (2026-12-14) -- */
{
  // The one-off cleanup: a stored derivation and a stored exercise card go, a
  // card left with nothing goes with them, the prune records that pointed at
  // either go too, and everything else stays byte-identical.
  const before = {
    format: 1,
    version: 1,
    book: '数学分析',
    code: 'c02',
    updatedAt: 1_700_000_003_000,
    cards: [
      {
        id: 'card-thm-thm-1.1',
        address: 'thm-thm-1.1',
        kind: 'theorem',
        blocks: [
          { id: 'blk-1', type: 'guide-card', fields: { condition: '条件' } },
          { id: 'blk-2', type: 'guide-derivation', text: '按例子的证明' },
        ],
        hidden: false,
        deletedAt: null,
      },
      {
        id: 'card-thm-exr-1.1',
        address: 'thm-exr-1.1',
        kind: 'exercise',
        blocks: [{ id: 'blk-3', type: 'guide-card', fields: { condition: '习题卡' } }],
        hidden: false,
        deletedAt: null,
      },
      {
        id: 'card-thm-thm-2.2',
        address: 'thm-thm-2.2',
        kind: 'theorem',
        blocks: [{ id: 'blk-4', type: 'guide-derivation', text: '只有推导' }],
        hidden: false,
        deletedAt: null,
      },
      {
        id: 'card-thm-def-3.3',
        address: 'thm-def-3.3',
        kind: 'definition',
        blocks: [{ id: 'blk-5', type: 'qa', fields: { answer: '读者的话' } }],
        hidden: false,
        deletedAt: null,
      },
    ],
    prune: [
      { cardId: 'card-thm-thm-1.1', blockId: 'blk-2', at: 1, action: 'hide' },
      { cardId: 'card-thm-def-3.3', blockId: 'blk-5', at: 2, action: 'hide' },
      { cardId: 'card-thm-thm-2.2', blockId: 'blk-4', at: 3, action: 'hide' },
    ],
  }
  const cleaned = stripRetiredBlocks(before, {
    dropAddress: card => String(card.address).startsWith('thm-exr-'),
  })
  same('the cleanup drops the retired blocks and the exercise card',
    [cleaned.blocks, cleaned.cards], [2, 2])
  same('the cleaned notebook keeps one card per surviving address',
    cleaned.notebook.cards.map(card => card.address), ['thm-thm-1.1', 'thm-def-3.3'])
  same('the surviving card keeps only its live block',
    cleaned.notebook.cards[0].blocks.map(block => block.type), ['guide-card'])
  same('a prune record for a removed block or card goes with it',
    cleaned.notebook.prune.map(record => record.cardId), ['card-thm-def-3.3'])
  same('the reader\'s own qa card is untouched',
    cleaned.notebook.cards[1].blocks[0].fields.answer, '读者的话')
  same('the cleanup is idempotent',
    stripRetiredBlocks(cleaned.notebook).blocks, 0)
}

await writeFile(notebookPath, '{"format":1,"cards":', 'utf8')
same('a damaged notebook reads as empty', (await readNotebook(notebookLibrary, '数学分析', 'c01')).cards, [])
await writeFile(notebookPath, JSON.stringify({ format: 2, cards: [{ address: 'thm-thm-1', kind: 'theorem' }] }), 'utf8')
same('a format-2 notebook reads as empty', (await readNotebook(notebookLibrary, '数学分析', 'c01')).cards, [])
const notebookEntry = STORES.find(store => store.id === 'notebook')
ok('the registry knows the notebook store', notebookEntry !== undefined)
same('the notebook store is library-scoped', notebookEntry?.scope, 'library')
same('the notebook entry states format 1', notebookEntry?.format.startsWith(`format ${NOTEBOOK_FORMAT}:`), true)

await rm(root, { recursive: true, force: true })

/* ---------------------------------------------------------------- registry -- */
// The registry is the Phase 4 registration: no store may exist without an entry,
// and no entry may point at a file that is gone.
const storesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'host', 'stores')
const storeFiles = (await readdir(storesDir)).filter(name => name.endsWith('.js') && name !== 'registry.js').sort()
same('the registry lists every store file', storeFiles, STORES.map(entry => entry.module.replace('./', '')).sort())
ok('each store file the registry names exists', STORES.every(entry => existsSync(join(storesDir, entry.module.replace('./', '')))))
same('store ids are unique', new Set(STORE_IDS).size, STORE_IDS.length)
ok('every store declares a scope and a format', STORES.every(entry => (entry.scope === 'plugin' || entry.scope === 'library') && typeof entry.format === 'string' && entry.format !== ''), STORES)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`STORES FAILED (${failures})`)
  process.exit(1)
}
console.log('stores ok')
