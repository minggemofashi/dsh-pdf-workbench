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
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { BOOKMARKS_FORMAT, bookmarksFile, readBookmarks, writeBookmarks } from '../src/host/stores/bookmarks.js'
import { BLANKS_FORMAT, blanksFile, createBlank, readBlanks } from '../src/host/stores/blanks.js'
import { CONCEPTS_FORMAT, conceptsFile, markConcepts, readConcepts } from '../src/host/stores/concepts.js'
import { journalDir, journalFile, listJournalDays, readJournal, writeJournal } from '../src/host/stores/journal.js'
import { LinksStore } from '../src/host/stores/links.js'
import { PendingStore } from '../src/host/stores/pending.js'
import { ShelfGroups } from '../src/host/stores/shelves.js'
import { defaultState, readState, sanitizeState, writeState } from '../src/host/stores/state.js'
import { QUESTIONS_FORMAT, questionsFile, readQuestions, writeQuestions } from '../src/host/stores/questions.js'
import { ANNOTATION_FORMAT, readAnnotations, writeAnnotations } from '../src/host/stores/annotations.js'
import { STORES, STORE_IDS } from '../src/host/stores/registry.js'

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
