/**
 * Renaming a book (U4): the title and the id, plus everything stored under the
 * id, planned first and applied with a backup.
 *
 *   node test/book-rename.test.mjs
 *
 * Runs on a throwaway library whose PDFs are placeholders — the catalog reads
 * names, not page content — so the whole file-and-store move is exercised.
 */
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { loadCatalog } from '../src/host/index-source.js'
import { planBookRename, renameBook } from '../src/host/book-rename.js'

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

/** Whether a path exists. */
async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/** Rejection with a code. */
async function rejected(promise, code) {
  try {
    await promise
    return false
  } catch (error) {
    return error.code === code
  }
}

/** Write a text file, creating its folder. */
async function put(path, text = 'x') {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, text, 'utf8')
}

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-rename-'))
try {
  const libraryDir = join(work, '库')
  const fragmentDir = join(libraryDir, '分片')
  const artifactDir = join(libraryDir, '产物')
  const coverDir = join(libraryDir, '封面')
  const dataDir = join(work, 'data')
  const bookDir = join(fragmentDir, '中国剩余定理')
  await put(join(bookDir, '中国剩余定理_c00_前置_封面目录.pdf'))
  await put(join(bookDir, '中国剩余定理_c01_第1章_古题.pdf'))
  await put(join(bookDir, '中国剩余定理_c00_前置_封面目录_translated.pdf'))
  await put(join(bookDir, '中国剩余定理_c01_第1章_古题_overlay.pdf'))
  await put(join(libraryDir, '.pdfdesk', 'annotations', '中国剩余定理', 'c01.json'), '{"pages":{}}')
  await put(join(libraryDir, '.pdfdesk', 'blanks', '中国剩余定理', 'c01.json'), '{"blanks":[]}')
  await put(join(libraryDir, '.pdfdesk', 'concepts', '中国剩余定理.json'), '{"concepts":[]}')
  await put(join(libraryDir, '.pdfdesk', 'translation', '中国剩余定理', 'c01', 'page-001.md'), '译文')
  await put(join(artifactDir, '中国剩余定理', 'c01', '提纲.md'), '提纲')
  await put(join(coverDir, '中国剩余定理.png'), 'png')
  await put(join(coverDir, '生成', '中国剩余定理.jpg'), 'jpg')
  await put(join(dataDir, 'shelves.json'), JSON.stringify({
    version: 1,
    libraries: { lib: { hidden: [], main: ['中国剩余定理'], shelves: [{ id: 'g-a', name: '甲', books: ['中国剩余定理'] }] } },
  }))
  await put(join(dataDir, 'state.json'), JSON.stringify({
    version: 4, view: 'book', bookId: '中国剩余定理', expandedByBook: { 中国剩余定理: ['c00'] }, reader: { bookId: '中国剩余定理', code: 'c00' },
  }))
  await put(join(dataDir, 'links.json'), JSON.stringify({ version: 1, links: { s1: [{ bookId: '中国剩余定理', code: 'c01', mode: 'qa', createdAt: 1 }] } }))
  await put(join(dataDir, 'pending.json'), JSON.stringify({ version: 1, entries: { s2: { title: '[中国剩余定理 c01] 答疑', bookId: '中国剩余定理', code: 'c01', mode: 'qa', createdAt: 1 } } }))

  const paths = { libraryDir, fragmentDir, artifactDir, coverDir, indexPath: join(libraryDir, '索引.json') }
  const catalog = await loadCatalog({ ...paths, name: '库' })
  const book = catalog.books.find(item => item.id === '中国剩余定理')
  ok('the fixture catalog derives the id from the chapter prefix', book !== undefined && book.dir === '中国剩余定理', catalog.books.map(item => item.id))
  ok('the catalog counts both chapters', book.chapters.length === 2, book.chapters.length)

  const dry = await renameBook({ paths, dataDir, catalog, bookId: '中国剩余定理', title: '剩余定理精讲', dryRun: true })
  ok('a dry run reports the planned files', dry.dryRun === true && dry.plan.counts.files === 5, dry.plan.counts)
  ok('a dry run changes nothing', await exists(bookDir) && !(await exists(join(fragmentDir, '剩余定理精讲'))))
  ok('the plan includes the per-book data', dry.plan.counts.moves === 7, dry.plan.counts)

  const applied = await renameBook({ paths, dataDir, catalog, bookId: '中国剩余定理', title: '剩余定理精讲' })
  ok('the apply reports a backup', applied.dryRun === false && await exists(applied.backup), applied.backup)
  ok('the old directory is gone', !(await exists(bookDir)))
  const nextDir = join(fragmentDir, '剩余定理精讲')
  const files = await readdir(nextDir)
  ok('the folder is renamed to the new title', await exists(nextDir), files)
  ok('chapter files follow the new id', files.includes('剩余定理精讲_c00_前置_封面目录.pdf') && files.includes('剩余定理精讲_c01_第1章_古题.pdf'), files)
  ok('translated and overlay outputs follow too', files.includes('剩余定理精讲_c00_前置_封面目录_translated.pdf') && files.includes('剩余定理精讲_c01_第1章_古题_overlay.pdf'), files)
  ok('annotations move with the id', await exists(join(libraryDir, '.pdfdesk', 'annotations', '剩余定理精讲', 'c01.json')))
  ok('the concept ledger file moves with the id', await exists(join(libraryDir, '.pdfdesk', 'concepts', '剩余定理精讲.json')))
  ok('the translation cache moves with the id', await exists(join(libraryDir, '.pdfdesk', 'translation', '剩余定理精讲', 'c01', 'page-001.md')))
  ok('artifacts move with the id', await exists(join(artifactDir, '剩余定理精讲', 'c01', '提纲.md')))
  ok('covers move with the id', await exists(join(coverDir, '剩余定理精讲.png')) && await exists(join(coverDir, '生成', '剩余定理精讲.jpg')))

  const shelves = JSON.parse(await readFile(join(dataDir, 'shelves.json'), 'utf8'))
  ok('the shelf lists use the new id', shelves.libraries.lib.main.includes('剩余定理精讲') && shelves.libraries.lib.shelves[0].books.includes('剩余定理精讲'), shelves)
  const state = JSON.parse(await readFile(join(dataDir, 'state.json'), 'utf8'))
  ok('the workbench position uses the new id', state.bookId === '剩余定理精讲' && state.expandedByBook['剩余定理精讲'] !== undefined && state.reader.bookId === '剩余定理精讲', state)
  const links = JSON.parse(await readFile(join(dataDir, 'links.json'), 'utf8'))
  ok('session links use the new id', links.links.s1[0].bookId === '剩余定理精讲', links)
  const pending = JSON.parse(await readFile(join(dataDir, 'pending.json'), 'utf8'))
  ok('pending records use the new id', pending.entries.s2.bookId === '剩余定理精讲', pending)
  ok('a rename ledger is written for external matching', (await readdir(join(libraryDir, '缓存', '重命名记录'))).length === 1)

  const reloaded = await loadCatalog({ ...paths, name: '库' })
  const renamed = reloaded.books.find(item => item.id === '剩余定理精讲')
  ok('the catalog reads the new id and title', renamed !== undefined && renamed.title === '剩余定理精讲', reloaded.books.map(item => item.id))

  ok('an invalid title is refused', await rejected(planBookRename({ paths, dataDir, catalog: reloaded, bookId: '剩余定理精讲', title: 'a/b' }), 'invalid-title'))
  ok('a chapter-like title is refused', await rejected(planBookRename({ paths, dataDir, catalog: reloaded, bookId: '剩余定理精讲', title: '书_c01_第1章' }), 'invalid-title'))
  ok('the same name is refused', await rejected(planBookRename({ paths, dataDir, catalog: reloaded, bookId: '剩余定理精讲', title: '剩余定理精讲' }), 'same-name'))
  ok('an unknown book is refused', await rejected(planBookRename({ paths, dataDir, catalog: reloaded, bookId: '没有这本', title: '新名' }), 'unknown-book'))
  await mkdir(join(fragmentDir, '占用的名字'), { recursive: true })
  ok('an occupied folder is a conflict', await rejected(planBookRename({ paths, dataDir, catalog: reloaded, bookId: '剩余定理精讲', title: '占用的名字' }), 'conflict'))

  // Whole-book path: one PDF, its translation output and its own id.
  await put(join(libraryDir, '整本', '线性代数.pdf'))
  await put(join(libraryDir, '整本', '线性代数_translated.pdf'))
  const wholeCatalog = await loadCatalog({ ...paths, name: '库' })
  const whole = wholeCatalog.books.find(item => item.id === '线性代数')
  ok('a whole PDF is a book without a directory', whole !== undefined && (whole.dir === undefined || whole.dir === '') && whole.chapters.length === 1, whole)
  await renameBook({ paths, dataDir, catalog: wholeCatalog, bookId: '线性代数', title: '高等代数' })
  ok('a whole PDF is renamed with its translation output', await exists(join(libraryDir, '整本', '高等代数.pdf')) && await exists(join(libraryDir, '整本', '高等代数_translated.pdf')) && !(await exists(join(libraryDir, '整本', '线性代数.pdf'))))

  // The same-prefix trap (N-7): renaming 拓扑学 must not touch 拓扑学白皮书 —
  // neither its chapter files, its `_产出` outputs, its sidecar data nor its
  // whole-book-named products. The old bare startsWith(stem) did.
  const whiteDir = join(fragmentDir, '拓扑学白皮书')
  const topoDir = join(fragmentDir, '拓扑学')
  await put(join(topoDir, '拓扑学_c01_第一章_p001-010.pdf'))
  await put(join(topoDir, '_产出', '拓扑学_c01_第一章_p001-010_translated.pdf'))
  await put(join(whiteDir, '拓扑学白皮书_c01_第一章_p001-010.pdf'))
  await put(join(whiteDir, '_产出', '拓扑学白皮书_c01_第一章_p001-010_translated.pdf'))
  await put(join(libraryDir, '.pdfdesk', 'annotations', '拓扑学白皮书', 'c01.json'), '{}')
  await put(join(libraryDir, '整本', '代数.pdf'))
  await put(join(libraryDir, '整本', '_产出', '代数笔记_translated.pdf'))
  const prefixCatalog = await loadCatalog({ ...paths, name: '库' })
  await renameBook({ paths, dataDir, catalog: prefixCatalog, bookId: '拓扑学', title: '一般拓扑学' })
  ok('the renamed book keeps its own chapter and output files',
    await exists(join(fragmentDir, '一般拓扑学', '一般拓扑学_c01_第一章_p001-010.pdf'))
    && await exists(join(fragmentDir, '一般拓扑学', '_产出', '一般拓扑学_c01_第一章_p001-010_translated.pdf')))
  ok('a book whose id extends the old one is untouched', await exists(join(whiteDir, '拓扑学白皮书_c01_第一章_p001-010.pdf')))
  ok('the longer book keeps its `_产出` outputs', await exists(join(whiteDir, '_产出', '拓扑学白皮书_c01_第一章_p001-010_translated.pdf')))
  ok('the longer book keeps its sidecar data', await exists(join(libraryDir, '.pdfdesk', 'annotations', '拓扑学白皮书', 'c01.json')))
  await renameBook({ paths, dataDir, catalog: await loadCatalog({ ...paths, name: '库' }), bookId: '代数', title: '近世代数' })
  ok('a whole book does not take a same-prefix product with it',
    await exists(join(libraryDir, '整本', '近世代数.pdf')) && await exists(join(libraryDir, '整本', '_产出', '代数笔记_translated.pdf')))
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BOOK RENAME FAILED (${failures})`)
  process.exit(1)
}
console.log('book rename ok')
