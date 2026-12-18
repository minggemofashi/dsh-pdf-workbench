/**
 * G4: read-only library tool available to general conversations.
 *
 *   node test/general-library-tool.test.mjs
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'

import { chapterArtifactDir } from '../src/host/artifacts.js'
import { chapterCacheDir, chapterTextPath } from '../src/host/chapter-text.js'
import { createGeneralLibraryTool, GENERAL_LIBRARY_TOOL_NAME } from '../src/host/general-library-tool.js'
import { readAnnotations, writeAnnotations } from '../src/host/stores/annotations.js'
import { readBookmarks, writeBookmarks } from '../src/host/stores/bookmarks.js'
import { listJournalDays, readJournal, writeJournal } from '../src/host/stores/journal.js'
import { emptyNotebook, notebookFile, upsertCard, writeNotebook } from '../src/host/stores/notebook.js'
import { readState, writeState } from '../src/host/stores/state.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/** Whether a value survives JSON without dropping keys (DSH's tool-output rule). */
function losslessJson(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0)
  if (Array.isArray(value)) return value.every(losslessJson)
  if (typeof value === 'object') return Object.getPrototypeOf(value) === Object.prototype && Object.values(value).every(losslessJson)
  return false
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-general-library-'))
const libraryDir = join(root, 'library')
const library = {
  id: 'lib-general-test', name: '通用只读书库', libraryDir,
  fragmentDir: join(libraryDir, '分片'), artifactDir: join(libraryDir, '产物'),
}
const catalog = {
  books: [{
    id: 'b1', title: '线性代数', author: '作者甲', dir: 'b1', whole: false, loose: false,
    chapters: [
      // Real file-name catalogs have no from/to (and `from` alone when split).
      { code: 'c01', title: '向量空间', kind: 'chapter', pages: '1-2' },
      { code: 'c02', title: '线性映射', kind: 'chapter', pages: '3-4', from: 3 },
    ],
  }],
}
const pageCalls = []
const tool = createGeneralLibraryTool({
  config: { toolsDir: join(root, 'tools'), statePath: join(root, 'state.json') },
  libraries: { active: async () => library },
  chapters: {
    catalogFor: async () => catalog,
    chapterFile: async ({ book, code }) => {
      const match = catalog.books.find(item => item.id === book)?.chapters.find(item => item.code === code)
      const owner = catalog.books.find(item => item.id === book)
      if (match === undefined || owner === undefined) return { ok: false, message: '章节不存在' }
      return { ok: true, library, book: owner, chapter: match, path: join(libraryDir, '分片', 'b1_c01.pdf') }
    },
  },
  pageTool: {
    execute: async (args, exec) => {
      pageCalls.push({ args, sessionId: exec?.agent?.id ?? '' })
      return {
        book: 'b1_c01', code: '', detail: args.detail ?? 'read', pages: [1], skipped: [],
        images: [{ attachmentId: 'att-1', mediaType: 'image/jpeg', bytes: 3, width: 1600, height: 2200 }],
      }
    },
  },
  runText: async () => { throw new Error('cached fixture text should not need extraction') },
  applies: async sessionId => sessionId === 's-general',
})
const exec = { agent: { id: 's-general' } }
const run = (args, caller = exec) => tool.execute(args, caller)

try {
  ok('the tool has the frozen model-facing name and a per-session applies predicate',
    tool.name === GENERAL_LIBRARY_TOOL_NAME && tool.name === 'general_library_read'
      && (await tool.applies('s-general')) === true && (await tool.applies('s-ordinary')) === false)

  const list = await run({ action: 'list' })
  ok('list returns the active library, book metadata and format without leaking absolute paths',
    list.ok === true && list.action === 'list' && list.library.name === '通用只读书库'
      && list.books.length === 1 && list.books[0].id === 'b1' && list.books[0].author === '作者甲'
      && list.books[0].format === 'split-pdf' && list.books[0].chapterCount === 2
      && !JSON.stringify(list).includes(libraryDir), list)
  const toc = await run({ action: 'toc', bookId: '线性代数' })
  ok('toc accepts the exact book title and lists chapter codes/titles for later reads',
    toc.ok === true && toc.book.id === 'b1' && toc.chapters.length === 2
      && toc.chapters[0].code === 'c01' && toc.chapters[0].title === '向量空间', toc)
  ok('tool output is lossless JSON: absent chapter bounds are omitted, present ones are kept',
    losslessJson(list) && losslessJson(toc)
      && !Object.hasOwn(toc.chapters[0], 'from') && !Object.hasOwn(toc.chapters[0], 'to')
      && toc.chapters[1].from === 3 && !Object.hasOwn(toc.chapters[1], 'to'), toc)
  ok('unknown action/book/code return a structured ok:false instead of touching unrelated data',
    (await run({ action: 'delete' })).ok === false
      && (await run({ action: 'toc', bookId: 'unknown' })).ok === false
      && (await run({ action: 'text', bookId: 'b1', code: '../../../etc' })).ok === false)

  const textFile = chapterTextPath(libraryDir, 'b1', 'c01')
  await mkdir(chapterCacheDir(libraryDir, 'b1', 'c01'), { recursive: true })
  await writeFile(textFile, '## 第 1 页\n\n向量空间对加法与数乘封闭。\n\n## 第 2 页\n\n子空间必须包含零向量。\n', 'utf8')
  const text = await run({ action: 'text', bookId: 'b1', code: 'c01', pages: '1' })
  ok('text reads an explicit chapter/page range from the cached text layer and reports its citation',
    text.ok === true && text.source === 'native' && text.pages.length === 1 && text.pages[0].page === 1
      && text.pages[0].text.includes('向量空间对加法与数乘封闭') && text.citation.includes('《线性代数》c01 第 1 页'), text)
  const allText = await run({ action: 'text', bookId: 'b1', code: 'c01' })
  ok('text without pages returns the bounded default page window and flags remaining pages',
    allText.ok === true && allText.pages.length === 2 && allText.omittedPages === 0 && allText.truncated === false, allText)

  const pages = await run({ action: 'pages', bookId: 'b1', code: 'c01', pages: [1], detail: 'read' })
  const pageBlocks = tool.output.render({ action: 'pages' }, pages)
  ok('pages asks the existing page renderer for the explicit chapter PDF and renders image blocks',
    pages.ok === true && pages.action === 'pages' && pages.images.length === 1
      && pages.citation.includes('第 1 页') && pageCalls[0].args.path.includes('b1_c01.pdf')
      && pageCalls[0].args.pages[0] === 1 && pageCalls[0].sessionId === 's-general'
      && pageBlocks[0].type === 'text' && pageBlocks[1].type === 'image', { pages, pageCalls })

  const notebook = upsertCard(emptyNotebook('b1', 'c01'), {
    address: 's-1.1', kind: 'qa', title: '向量空间的定义', page: 1,
    blocks: [{ type: 'qa', fields: { position: '定义 1.1', stuck: '加法封闭', answer: '对任意 x,y 属于 V，x+y 仍属于 V。', check: '零向量也在。' } }],
  }, Date.now())
  await writeNotebook(library, 'b1', 'c01', notebook)
  const notebookBefore = await readFile(notebookFile(library, 'b1', 'c01'), 'utf8').catch(() => '')
  const notes = await run({ action: 'notes', bookId: 'b1', code: 'c01' })
  ok('notes returns the chapter notebook cards with address/title/blocks, not other chapters',
    notes.ok === true && notes.totalCards === 1 && notes.cards[0].address === 's-1.1'
      && notes.cards[0].title === '向量空间的定义' && notes.cards[0].blocks.length === 1, notes)
  const notebookAfter = await readFile(notebookFile(library, 'b1', 'c01'), 'utf8').catch(() => '')
  ok('reading notes leaves the notebook file byte-for-byte unchanged', notebookAfter === notebookBefore && notebookAfter !== '')

  await writeAnnotations(libraryDir, 'b1', 'c01', 1, {
    masks: [{ x: 1, y: 2 }], annots: [{ type: 'ink', points: [[1, 2]] }], updatedAt: Date.now(),
  })
  const annotations = await run({ action: 'annotations', bookId: 'b1', code: 'c01' })
  const storedAnnotations = await readAnnotations(libraryDir, 'b1', 'c01')
  ok('annotations returns only pages that contain masks or annotations',
    annotations.ok === true && annotations.pages.length === 1 && annotations.pages[0].page === 1
      && annotations.pages[0].annots.length === 1 && storedAnnotations.pages['1'].annots[0].type === 'ink', annotations)

  await writeBookmarks(libraryDir, 'b1', 'c01', { bookmarks: [{ id: 'b-1', title: '向量空间定义', page: 1 }] })
  const bookmarks = await run({ action: 'bookmarks', bookId: 'b1', code: 'c01' })
  const storedBookmarks = await readBookmarks(libraryDir, 'b1', 'c01')
  ok('bookmarks returns the stored page bookmarks read-only',
    bookmarks.ok === true && bookmarks.total === 1 && bookmarks.bookmarks[0].title === '向量空间定义'
      && storedBookmarks.bookmarks.length === 1, bookmarks)

  const artifactDir = chapterArtifactDir({ artifactDir: library.artifactDir }, 'b1', 'c01')
  await mkdir(artifactDir, { recursive: true })
  await writeFile(join(artifactDir, 'summary.md'), '# 总结\n\n向量空间是线性代数的基本对象。\n', 'utf8')
  const artifacts = await run({ action: 'artifacts', bookId: 'b1', code: 'c01' })
  const artifact = await run({ action: 'artifact', bookId: 'b1', code: 'c01', name: 'summary.md' })
  const missingArtifact = await run({ action: 'artifact', bookId: 'b1', code: 'c01', name: 'missing.md' })
  ok('artifacts lists only the explicit chapter products and artifact reads text content bounded',
    artifacts.ok === true && artifacts.artifacts.some(item => item.name === 'summary.md' && item.kind === 'text')
      && artifact.ok === true && artifact.text.includes('基本对象') && artifact.truncated === false
      && missingArtifact.ok === false && missingArtifact.reason === 'not-found', { artifacts, artifact, missingArtifact })

  await writeState(join(root, 'state.json'), {
    version: 2, view: 'book', bookId: 'b1', activeChapter: 'c01', expandedByBook: {},
    reader: { bookId: 'b1', code: 'c01', name: '线性代数', page: 2, mode: 'single', scale: null }, updatedAt: 123,
  })
  const reading = await run({ action: 'reading' })
  const storedState = await readState(join(root, 'state.json'))
  ok('reading returns the persisted reading position and resolves the book title without writing state',
    reading.ok === true && reading.reader.page === 2 && reading.readerBookTitle === '线性代数'
      && storedState.reader.page === 2, reading)

  await writeJournal(libraryDir, '2026-12-17', '今天读了向量空间对加法与数乘封闭。')
  const journalList = await run({ action: 'journal', query: '向量空间' })
  const journalDay = await run({ action: 'journal', day: '2026-12-17' })
  const storedJournal = await listJournalDays(libraryDir)
  const storedDay = await readJournal(libraryDir, '2026-12-17')
  ok('journal lists matching reading-note days and returns a requested day read-only',
    journalList.ok === true && journalList.total === 1 && journalDay.ok === true
      && journalDay.markdown.includes('加法与数乘封闭') && storedJournal.days.length === 1
      && storedDay.markdown.includes('加法与数乘封闭'), { journalList, journalDay })

  const index = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  ok('index constructs the tool from Host services and gates visibility to non-trashed general sessions',
    index.includes('createGeneralLibraryTool({') && index.includes('[generalLibraryTool.name, generalLibraryTool]')
      && index.includes('const entry = await general.get(sessionId)')
      && index.includes('entry !== null && entry.trashedAt === null'), index.slice(0, 200))
} finally {
  await rm(root, { recursive: true, force: true })
}

if (failures > 0) { console.log(`GENERAL LIBRARY TOOL FAILED (${failures}/${checks})`); process.exit(1) }
console.log(`general library tool ok (${checks} checks)`)
