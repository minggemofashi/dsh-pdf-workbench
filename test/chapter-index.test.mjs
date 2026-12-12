/**
 * `chapter_index` 与 `pdf_text` 的骨架模式。
 *
 *   node test/chapter-index.test.mjs
 *
 * 2026-12-09 真机复盘：作者为「这章有几节、每节起于第几页、本章做过导读没有」
 * 花了 5 次往返；`pdf_text` 又整页返回导致 token 大头。这里钉住两件事：索引从
 * 已缓存的 OCR 文本里数出来（不取页、不猜路径），骨架只留页首行与编号条目。
 * 2026-12-12 另加一条书架回归：`整本\甲.pdf` 与 `分片\甲\c01*.pdf` 共存时，
 * `loadCatalog` 不崩、两本书各有唯一 id，整本行仍可见、可打开。
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { loadCatalog } from '../src/host/index-source.js'
import { chapterPdfPath } from '../src/host/pdf-source.js'
import { shelfView } from '../src/client/features/shelf/view.js'
import { createTextTools, INDEX_TOOL_NAME, skeletonOf } from '../src/host/text-tool.js'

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

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-index-'))
const libraryDir = root
const artifactDir = join(root, '产物')
const cacheDir = join(libraryDir, '.pdfdesk', 'cache', 'book', 'c18')
const productDir = join(artifactDir, 'book', 'c18')
await mkdir(cacheDir, { recursive: true })

const pages = [
  '111 代数学基础（下册）\n§4.1 单扩张\n定理 4.1.1 素域的存在\n证明：这里是一大段推导，索引不该带上它。',
  '112 代数学基础（下册）\n定义 4.1.2 扩张\n例 1 两个例子',
  '113 代数学基础（下册）\n§4.2 有限扩张\n定理 4.2.1 塔律',
]
await writeFile(join(cacheDir, 'ocr.json'), JSON.stringify({
  version: 1,
  engine: { id: 'deepseek-ocr' },
  pages: pages.map((_text, index) => ({ page: index + 1 })),
}), 'utf8')
await writeFile(join(cacheDir, 'ocr.md'), pages.map((text, index) => `## 第 ${index + 1} 页\n${text}`).join('\n\n'), 'utf8')

const chapters = {
  chapterCached: async () => ({ book: 'book', code: 'c18' }),
  chapterFile: async () => ({
    ok: true,
    path: join(root, 'missing.pdf'),
    book: { id: 'book' },
    chapter: { code: 'c18' },
    library: { libraryDir, artifactDir },
  }),
}
const tools = createTextTools({ config: { toolsDir: root }, run: async () => '', chapters })

ok('the index tool is registered under its own name', tools.index.name === INDEX_TOOL_NAME, tools.index.name)

const index = await tools.index.execute({}, { agent: { id: 'session-test' } })
ok('the index lists the sections in book order',
  index.sections.length === 2
  && index.sections[0].code === '4.1' && index.sections[0].title === '单扩张'
  && index.sections[1].code === '4.2', index.sections)
ok('a section carries its PDF page and the printed book page',
  index.sections[0].page === 1 && index.sections[0].bookPage === 111, index.sections[0])
ok('a section lists the numbered items it contains',
  index.sections[0].items.includes('定理 4.1.1') && index.sections[0].items.includes('定义 4.1.2'),
  index.sections[0].items)
ok('the index says the chapter has no products yet',
  index.products.length === 0 && index.hasGuide === false, index.products)

await mkdir(productDir, { recursive: true })
await writeFile(join(productDir, '代数学基础 第四章 导读.pdf'), 'x', 'utf8')
await writeFile(join(productDir, '代数学基础 第四章 4.1 笔记.md'), 'x', 'utf8')
const withProducts = await tools.index.execute({}, { agent: { id: 'session-test' } })
ok('the index lists the product folder', withProducts.products.length === 2, withProducts.products)
ok('the index says whether the chapter has a guide already',
  withProducts.hasGuide === true
  && withProducts.products.some(item => item.name.includes('导读')), withProducts.products)

// 骨架模式：页首行 + 编号条目，推导整段不进。
const skeleton = skeletonOf(pages[0])
ok('the skeleton keeps the page header and the numbered items',
  skeleton.includes('§4.1') && skeleton.includes('定理 4.1.1'), skeleton)
ok('the skeleton drops the prose', !skeleton.includes('一大段推导'), skeleton)
const skeletonText = await tools.text.execute({ pages: '1', mode: 'skeleton' }, { agent: { id: 'session-test' } })
ok('pdf_text skeleton mode reports itself and stays short',
  skeletonText.skeleton === true && skeletonText.chars < pages[0].length
  && !skeletonText.text.includes('一大段推导'), skeletonText)

// 书架目录回归（e2e 2026-12-12）：整本 PDF 和同名分片书同时存在时，整本行
// 没有 `dir`，重复 id 让 `shortHash(undefined)` 抛 TypeError，重启后书架空。
// 这里只用 os.tmpdir()，不碰真书库。
const shelfRoot = await mkdtemp(join(tmpdir(), 'pdfdesk-shelf-'))
const shelfLibrary = join(shelfRoot, '库')
const shelfFragments = join(shelfLibrary, '分片')
await mkdir(join(shelfFragments, '甲'), { recursive: true })
await mkdir(join(shelfLibrary, '整本'), { recursive: true })
await writeFile(join(shelfFragments, '甲', 'c01_基础_p001-010.pdf'), 'x', 'utf8')
await writeFile(join(shelfLibrary, '整本', '甲.pdf'), 'x', 'utf8')

let shelfCatalog = null
let shelfError = null
try {
  shelfCatalog = await loadCatalog({
    libraryDir: shelfLibrary,
    fragmentDir: shelfFragments,
    indexPath: join(shelfLibrary, '索引.json'),
  })
} catch (error) {
  shelfError = error
}
ok('a whole PDF next to a same-stem split book does not break the catalog',
  shelfError === null, shelfError === null ? undefined : String(shelfError && shelfError.stack))

const shelfBooks = shelfCatalog === null ? [] : shelfCatalog.books
const splitBook = shelfBooks.find(book => book.whole !== true && book.title === '甲')
const wholeBook = shelfBooks.find(book => book.whole === true)
ok('the split book and the whole book are both catalogued',
  shelfBooks.length === 2 && splitBook !== undefined && wholeBook !== undefined,
  shelfBooks.map(book => book.id))
ok('each book has a unique id',
  new Set(shelfBooks.map(book => book.id)).size === shelfBooks.length,
  shelfBooks.map(book => book.id))
ok('the split book keeps its plain id when the whole PDF appears',
  splitBook !== undefined && splitBook.id === '甲', splitBook && splitBook.id)
ok('the whole book gets a stable suffix instead of colliding',
  wholeBook !== undefined && /^甲@[a-z0-9]{1,8}$/.test(wholeBook.id), wholeBook && wholeBook.id)

const wholeChapter = wholeBook === undefined ? null : wholeBook.chapters[0]
const wholePath = wholeChapter === null
  ? { ok: false, reason: 'no-chapter' }
  : chapterPdfPath({ libraryDir: shelfLibrary, fragmentDir: shelfFragments }, wholeBook, wholeChapter)
ok('the whole row opens the PDF under 整本\\',
  wholePath.ok === true && wholePath.path === join(shelfLibrary, '整本', '甲.pdf'), wholePath)

const shelfWithWhole = shelfView({
  books: shelfBooks,
  groups: { hidden: [], shelves: [], main: [] },
  group: null,
  showWhole: true,
  showLoose: false,
  wholeAlways: [],
  hiddenLabel: '隐藏',
})
ok('the whole card is visible once the 整本 switch is on',
  wholeBook !== undefined && shelfWithWhole.visibleBooks.some(book => book.id === wholeBook.id),
  shelfWithWhole.visibleBooks.map(book => book.id))
const shelfWithoutWhole = shelfView({
  books: shelfBooks,
  groups: { hidden: [], shelves: [], main: [] },
  group: null,
  showWhole: false,
  showLoose: false,
  wholeAlways: [],
  hiddenLabel: '隐藏',
})
ok('the whole switch still hides the whole card and keeps the split book',
  wholeBook !== undefined && splitBook !== undefined
  && !shelfWithoutWhole.visibleBooks.some(book => book.id === wholeBook.id)
  && shelfWithoutWhole.visibleBooks.some(book => book.id === splitBook.id),
  shelfWithoutWhole.visibleBooks.map(book => book.id))

await rm(shelfRoot, { recursive: true, force: true })

await rm(root, { recursive: true, force: true })

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAPTER INDEX FAILED (${failures})`)
  process.exit(1)
}
console.log('chapter index ok')
