/**
 * `chapter_index` 与 `pdf_text` 的骨架模式。
 *
 *   node test/chapter-index.test.mjs
 *
 * 2026-12-09 真机复盘：作者为「这章有几节、每节起于第几页、本章做过导读没有」
 * 花了 5 次往返；`pdf_text` 又整页返回导致 token 大头。这里钉住两件事：索引从
 * 已缓存的 OCR 文本里数出来（不取页、不猜路径），骨架只留页首行与编号条目。
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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

await rm(root, { recursive: true, force: true })

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAPTER INDEX FAILED (${failures})`)
  process.exit(1)
}
console.log('chapter index ok')
