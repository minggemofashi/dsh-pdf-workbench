/**
 * Product provenance and the artifact fence.
 *
 *   node test/products.test.mjs
 *
 * Two promises are checked here:
 *   1. the provenance store survives a damaged file, keeps the creator when a
 *      product is rewritten, and only lists rows whose files still exist;
 *   2. `article_pdf` refuses a *new* product from a conversation that is scoped
 *      to one product (and records who published the ones it does write).
 */
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PRODUCTS_FORMAT, adaptDirectoryFiles, forgetProduct, productFileKind, productsFile, readProducts, recordProduct } from '../src/host/stores/products.js'
import { productsInListing } from '../src/host/artifacts.js'
import { LinksStore } from '../src/host/stores/links.js'
import { createArticleTool, modeOfTitle, productOwnerOf } from '../src/host/article-tool.js'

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

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-products-'))
const libraryDir = join(root, '库')
const artifactDir = join(libraryDir, '产物')

try {
  /* ---------------------------------------------------------------- store -- */
  const empty = await readProducts(libraryDir, '书', 'c01')
  ok('an absent store reads as empty', empty.format === PRODUCTS_FORMAT && Object.keys(empty.products).length === 0)

  const first = await recordProduct(libraryDir, '书', 'c01', {
    stem: '产物甲', sessionId: 'sess-owner', title: '[书 c01] 产物甲 · 提取', mode: 'extract',
  })
  ok('a product records its creating session', first !== null && first.sessionId === 'sess-owner' && first.mode === 'extract', first)
  const stored = await readProducts(libraryDir, '书', 'c01')
  ok('the record is readable by stem', stored.products['产物甲'] !== undefined)
  const file = JSON.parse(await readFile(productsFile(libraryDir, '书', 'c01'), 'utf8'))
  ok('the file is the documented shape', file.format === 2 && file.products['产物甲'].id === '书|c01|产物甲', file)
  ok('the record carries its source', file.products['产物甲'].source.sessionId === 'sess-owner', file.products['产物甲'])

  const created = stored.products['产物甲'].createdAt
  const rewritten = await recordProduct(libraryDir, '书', 'c01', {
    stem: '产物甲', sessionId: 'sess-other', title: '[书 c01] 产物甲 · 答疑', mode: 'qa',
  })
  ok('a rewrite keeps the creator', rewritten.sessionId === 'sess-owner', rewritten)
  ok('a rewrite keeps createdAt and moves updatedAt', rewritten.createdAt === created && rewritten.updatedAt >= created)
  ok('one stem is one record, not two', Object.keys((await readProducts(libraryDir, '书', 'c01')).products).length === 1)

  ok('a record without a session id is refused', (await recordProduct(libraryDir, '书', 'c01', { stem: '无主', sessionId: '' })) === null)
  ok('a record with a path-ish stem is refused', (await recordProduct(libraryDir, '书', 'c01', { stem: '../坏', sessionId: 'sess-1' })) === null)

  const leftovers = (await readdir(join(libraryDir, '.pdfdesk', 'products', '书'))).filter(name => name.includes('.tmp'))
  ok('no temp file survives a write', leftovers.length === 0, leftovers)

  await writeFile(productsFile(libraryDir, '书', 'c02'), '{"format":1,"products":', 'utf8')
  ok('a damaged store reads as empty', Object.keys((await readProducts(libraryDir, '书', 'c02')).products).length === 0)

  /* --------------------------------------------------------------- merge -- */
  const listed = productsInListing(
    { 产物甲: { sessionId: 's' }, 已删: { sessionId: 's' } },
    [{ name: '产物甲.pdf' }, { name: '产物甲.md' }, { name: '别的.md' }],
  )
  ok('rows without files are dropped', Object.keys(listed).length === 1 && listed['产物甲'] !== undefined, listed)
  const withHtml = productsInListing({ 产物甲: { sessionId: 's' } }, [{ name: '产物甲.html' }])
  ok('an html-only product keeps its provenance row', withHtml['产物甲'] !== undefined, withHtml)

  /* -------------------------------------------------------- html vocabulary -- */
  ok('a generated document is its own product format', productFileKind('笔记.html') === 'html')
  const scannedHtml = adaptDirectoryFiles('书', 'c07', [
    { name: '笔记.md', mtime: 1000 },
    { name: '笔记.html', mtime: 2000 },
    { name: '笔记.html.meta.json' },
  ])
  ok('a document folds into its Markdown product',
    scannedHtml['笔记'] !== undefined
    && scannedHtml['笔记'].files.map(file => file.kind).join(',') === 'md,html',
    scannedHtml['笔记']?.files)
  ok('the generated document sidecar is not a product file',
    Object.keys(scannedHtml).length === 1 && scannedHtml['笔记.html.meta.json'] === undefined)

  /* --------------------------------------------------------- title shape -- */
  ok('a product title names its product', productOwnerOf('[书 c18] 产物甲 · 提取') === '产物甲')
  ok('a tiered Q&A title still names its product', productOwnerOf('[书 c18] 产物甲 · 答疑·精读（续 2）') === '产物甲',
    productOwnerOf('[书 c18] 产物甲 · 答疑·精读（续 2）'))
  ok('the mode of a tiered title is the mode, not the tier', modeOfTitle('[书 c18] 产物甲 · 答疑·精读（续 2）') === 'qa',
    modeOfTitle('[书 c18] 产物甲 · 答疑·精读（续 2）'))
  ok('a chapter title owns no product', productOwnerOf('[书 c18] 提取') === '')
  ok('an unrelated title owns no product', productOwnerOf('随便聊聊') === '')

  /* ---------------------------------------------------------------- tool -- */
  const book = { id: '卓里奇', title: '卓里奇' }
  const chapter = { code: 'c18', title: '第十八章', file: 'c18' }
  const target = { ok: true, library: { libraryDir, artifactDir }, book, chapter, path: join(root, 'c18.pdf') }
  const titles = {
    'sess-owner': '[卓里奇 c18] 产物甲 · 提取',
    'sess-other': '[卓里奇 c18] 产物甲 · 答疑',
    'sess-chapter': '[卓里奇 c18] 提取',
  }
  const tool = createArticleTool({
    config: { dataDir: join(root, 'data'), toolsDir: '' },
    libraries: { active: async () => ({ libraryDir, artifactDir }) },
    pending: { get: async () => null },
    titleOf: async id => titles[id] ?? '',
    renderMarkdown: async (script, mdPath, pdfPath) => { await writeFile(pdfPath, 'pdf', 'utf8') },
    typeset: { engine: 'typst', available: true, readingScript: 'r', env: {}, typstVersion: '' },
    chapters: {
      chapterCached: async () => ({ book: book.id, code: chapter.code }),
      chapterFile: async () => target,
    },
  })

  const owned = await tool.execute({ markdown: '# 正文', title: '产物甲' }, { agent: { id: 'sess-owner' } })
  ok('the owning session can rewrite its product', owned.title === '产物甲', owned)
  const ownerRow = (await readProducts(libraryDir, book.id, chapter.code)).products['产物甲']
  ok('publishing records the provenance', ownerRow !== undefined && ownerRow.sessionId === 'sess-owner', ownerRow)

  let refused = null
  try {
    await tool.execute({ markdown: '# 另一个', title: '别的产物' }, { agent: { id: 'sess-other' } })
  } catch (error) {
    refused = error
  }
  ok('the owning session cannot publish a new product', refused !== null && /新产物不会存进/.test(String(refused.message)), refused === null ? null : refused.message)
  const ghost = await readFile(join(artifactDir, book.id, chapter.code, '别的产物.md'), 'utf8').then(() => true, () => false)
  ok('the refused call wrote nothing', ghost === false)

  const chapterRun = await tool.execute({ markdown: '# 新文', title: '章节新产物' }, { agent: { id: 'sess-chapter' } })
  ok('a chapter session may still publish a new product', chapterRun.title === '章节新产物')

  await forgetProduct(libraryDir, book.id, chapter.code, '产物甲')
  ok('forgetting a product drops its row', (await readProducts(libraryDir, book.id, chapter.code)).products['产物甲'] === undefined)
} finally {
  await rm(root, { recursive: true, force: true })
}

/* ------------------------------------------------------------- placement -- */
const linkRoot = await mkdtemp(join(tmpdir(), 'pdfdesk-links-'))
try {
  const file = join(linkRoot, 'links.json')
  const links = new LinksStore(file)
  await links.add('sess-chapter', { bookId: '书', code: 'c18', mode: 'qa' })
  await links.add('sess-product', { bookId: '书', code: 'c18', mode: 'qa', artifact: '产物甲' })
  const stored = JSON.parse(await readFile(file, 'utf8'))
  ok('a chapter link keeps its old shape', stored.links['sess-chapter'][0].artifact === undefined, stored.links['sess-chapter'][0])
  ok('an artifact link stores the product', stored.links['sess-product'][0].artifact === '产物甲', stored.links['sess-product'][0])
  const listed = await links.list()
  ok('the product comes back on read', listed['sess-product'][0].artifact === '产物甲')
} finally {
  await rm(linkRoot, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exit(1)
}
