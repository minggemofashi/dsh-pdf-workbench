/**
 * Exercise conversations deliver HTML by default (Markdown only, rendered by the
 * reader), in the 04 handout layout.
 *
 *   node test/article-exercise-default.test.mjs
 *
 * The model should not have to remember `layout: "handout"`: the session title
 * already says `习题`. `title` is also the handout's large header; `heading` is
 * only the small line above it, so it can never hide the product title.
 */
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createArticleTool } from '../src/host/article-tool.js'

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

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-exercise-'))
const artifactDir = join(root, '产物')
const libraryDir = root
const chapterRow = { code: 'c18', title: '傅里叶级数' }
const bookRow = { id: 'book' }
const target = {
  ok: true,
  book: bookRow,
  chapter: chapterRow,
  library: { artifactDir, libraryDir },
}
let title = '[book c18] 习题'
let seenEnv = null
let renderCalls = 0
let failRender = false
let failNoLog = false
let failNoLocation = false
const chapters = {
  chapterCached: async () => ({ book: 'book', code: 'c18' }),
  chapterFile: async () => target,
}
const renderMarkdown = async (script, mdPath, outPath, env) => {
  renderCalls += 1
  seenEnv = { ...env }
  if (failRender) {
    if (failNoLog) {
      // Typst 没有 doc.log：转换器只能把原话写进 `<pdf>.err`；能定位时再补一行
      // `定位：…`（没定位行是旧转换器或前言错误，必须走回退文案）。
      const location = failNoLocation
        ? ''
        : '定位：doc.typ 第12行；第2块「例子：第二个（p.2）」；md 第6行\n'
      await writeFile(`${outPath}.err`, `error: unknown variable: x\n  ┌─ doc.typ:12:3\n${location}`, 'utf8')
      throw new Error('typst failed')
    }
    const work = `${outPath}.work`
    await mkdir(work, { recursive: true })
    // The real log puts the message, a `<to be read again>` line, and only
    // then `l.N`; the old 3-line slice never reached the line number.
    await writeFile(join(work, 'doc.tex'), [
      '\\sectstar{7.4}',
      '\\pdfbookmark[1]{\\texorpdfstring{定义：第一个（p.1）}{定义：第一个（p.1）}}{bkmk1}',
      '\\par 正文',
      '\\pdfbookmark[1]{\\texorpdfstring{例子：第二个（p.2）}{例子：第二个（p.2）}}{bkmk2}',
      '\\par {\\heiti\\color{tiC} 例子：第二个（p.2）}',
    ].join('\n'), 'utf8')
    await writeFile(join(work, 'doc.log'),
      '! Missing { inserted.\n<to be read again> \n                   \\ \n'
      + 'l.5 ...i\\color{tiC} 例子：第二个（p.2）}\n'
      + '                                                  \\par...\n', 'utf8')
    throw new Error('xelatex failed')
  }
  await writeFile(outPath, '%PDF-1.4\n', 'binary')
  // xelatex reports the page count in its log; the tool passes it back so the
  // model can check the length without rendering the PDF (2026-12-09 真机).
  const workDir = `${outPath}.work`
  await mkdir(workDir, { recursive: true })
  await writeFile(join(workDir, 'doc.log'), 'Output written on doc.pdf (6 pages, 2048 bytes).\n', 'utf8')
  return outPath
}
const tool = createArticleTool({
  config: { dataDir: root, toolsDir: root },
  chapters,
  renderMarkdown,
  titleOf: async () => title,
  typeset: { engine: 'latex', readingScript: 'md2tex.py', available: true, env: {} },
  // 分页明细来自 `tools/pdf_toc.py` 的 stdout（这里直接给 JSON）。
  run: async () => JSON.stringify({
    pages: 6,
    blocks: [
      { level: 1, title: '章首：结构', page: 1 },
      { level: 1, title: '定义：x（p.111）', page: 2 },
    ],
  }),
})

const body = '# 测试\n\n## 0. 约定\n\n正文。\n'
const badBody = '# 测试\n\n> [!定义] 第一个（p.1）\n> 正文\n\n> [!例子] 第二个（p.2）\n> 正文\n'
const exercise = await tool.execute({ markdown: body, title: 'Homework 11 解答' }, { agent: { id: 'session-test' } })
ok('an exercise session defaults to handout', seenEnv?.MATH_DESK_LAYOUT === 'handout', seenEnv)
ok('the product title is the large handout title', seenEnv?.MATH_DESK_HANDOUT_TITLE === 'Homework 11 解答', seenEnv)
ok('the small line falls back to book · chapter', seenEnv?.MATH_DESK_HANDOUT_HEADLINE === 'book · 傅里叶级数', seenEnv)
ok('the Markdown and PDF land in the chapter product folder',
  exercise?.path === join(artifactDir, 'book', 'c18', 'Homework 11 解答.pdf')
  && (await readFile(join(artifactDir, 'book', 'c18', 'Homework 11 解答.md'), 'utf8')).includes('## 0. 约定'))
ok('the tool reports the page count from the TeX log', exercise?.pages === 6, exercise?.pages)
const rendered = tool.output.render({}, exercise)
const renderedText = Array.isArray(rendered) ? rendered.map(part => part.text ?? '').join('\n') : ''
ok('the result carries a paste-ready file line (forward slashes, angle brackets)',
  renderedText.includes('文件：[Homework 11 解答.pdf](<') && renderedText.includes('/book/c18/Homework 11 解答.pdf>)')
  && !renderedText.includes('\\'),
  renderedText)
ok('the result reports where each block landed', exercise?.blocks?.length === 2
  && renderedText.includes('分页：p1=1 / p2=1'), renderedText)
// 2026-12-09 真机回归：`pdf_toc.py` 的书签带 `level`，schema 未声明时整次调用报
// `value.blocks[0].level is not a declared property`——文件已写盘，返回值却没了。
ok('the block list carries the bookmark level without failing the call',
  exercise?.blocks?.[0]?.level === 1, exercise?.blocks)
const blockSchema = tool.output.schema.properties.blocks.items
ok('the output schema declares `level` and keeps block objects open',
  blockSchema.additionalProperties === true && blockSchema.properties.level?.type === 'integer',
  blockSchema)

// A7：按标题拼接已发布的 md（章笔记 = 章首 + 各节），不再重打全文。
await writeFile(join(artifactDir, 'book', 'c18', '第一节 笔记.md'), '# 第一节\n\n第一段。\n', 'utf8')
await writeFile(join(artifactDir, 'book', 'c18', '第二节 笔记.md'), '# 第二节\n\n第二段。\n', 'utf8')
const stitched = await tool.execute({ include: ['第一节 笔记', '第二节 笔记'], title: '拼接测试' }, { agent: { id: 'session-test' } })
ok('include stitches the published markdown files',
  stitched?.included?.length === 2
  && (await readFile(join(artifactDir, 'book', 'c18', '拼接测试.md'), 'utf8')).includes('第一段。')
  && (await readFile(join(artifactDir, 'book', 'c18', '拼接测试.md'), 'utf8')).includes('第二段。'),
  stitched?.included)

// 分节笔记要接上章节页码：第二节从 24 起，拼接出来的章笔记留 1。
await tool.execute({ markdown: body, title: '分节页码', page_start: 24 }, { agent: { id: 'session-test' } })
ok('page_start reaches the typesetter', seenEnv?.MATH_DESK_PAGE_START === '24', seenEnv?.MATH_DESK_PAGE_START)
await tool.execute({ markdown: body, title: '不分节页码' }, { agent: { id: 'session-test' } })
ok('without page_start the footer numbering is untouched',
  seenEnv?.MATH_DESK_PAGE_START === undefined, seenEnv?.MATH_DESK_PAGE_START)

// 机械硬约束必须在工具侧报出来（2026-12-09：靠模型自查，漏一次就多一轮编译）。
const linted = await tool.execute({
  markdown: '**粗体** 与 ① 都在正文\n\n'
    + '> [!定理] T（p.1）\n> 正文\n>\n> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n\n'
    + '> [!定义] D1（p.1）\n> x\n\n> [!定义] D2（p.1）\n> y\n\n> [!定义] D3（p.1）\n> z\n',
  title: 'lint 测试',
  dry_run: true,
}, { agent: { id: 'session-test' } })
ok('lint flags `**` and ①②③', linted.warnings.some(line => line.includes('`**`')), linted.warnings)
ok('lint flags a table inside a callout', linted.warnings.some(line => line.includes('callout 里有表格')), linted.warnings)
ok('lint flags three boxed blocks in a row', linted.warnings.some(line => line.includes('连续 3 个')), linted.warnings)

await tool.execute({ markdown: body, title: 'Homework 11 解答', heading: '第十八章 习题 解答' }, { agent: { id: 'session-test' } })
ok('heading only changes the small line', seenEnv?.MATH_DESK_HANDOUT_TITLE === 'Homework 11 解答', seenEnv)
ok('heading is kept as the small line', seenEnv?.MATH_DESK_HANDOUT_HEADLINE === '第十八章 习题 解答', seenEnv)

await tool.execute({ markdown: body, title: '读版测试', layout: 'article' }, { agent: { id: 'session-test' } })
ok('an explicit article layout still wins', seenEnv?.MATH_DESK_LAYOUT === undefined, seenEnv)

title = '[book c18] 导读'
await tool.execute({ markdown: body, title: '书 第十八章 导读' }, { agent: { id: 'session-test' } })
ok('guide sessions still default to handout', seenEnv?.MATH_DESK_LAYOUT === 'handout', seenEnv)
await tool.execute({ markdown: body, title: '书 第十八章 导读', heading: '第十八章 导读' }, { agent: { id: 'session-test' } })
ok('guide keeps heading as its large title',
  seenEnv?.MATH_DESK_HANDOUT_TITLE === '第十八章 导读'
  && seenEnv?.MATH_DESK_HANDOUT_HEADLINE === 'book · 傅里叶级数', seenEnv)

// A failed compile must not publish a product, and its staged Markdown is the
// input for the next attempt (no resending the whole article).
failRender = true
let failure = ''
try {
  await tool.execute({ markdown: badBody, title: '失败测试' }, { agent: { id: 'session-test' } })
} catch (error) {
  failure = String(error?.message ?? error)
}
ok('a failed compile tells the model to reuse the staged source', failure.includes('reuse_last: true'), failure)
ok('a failed compile points at the first TeX error',
  failure.includes('首个错误') && failure.includes('Missing { inserted'), failure)
// 2026-12-09 真机：`! Missing { inserted. <to be read again> \` 只回两行，作者
// 切了七次稿才定位到出错块。报错必须带 doc.tex 行号、第几块和 md 行号。
ok('a failed compile names the block and the Markdown line to edit',
  failure.includes('doc.tex 第 5 行') && failure.includes('第 2 块')
  && failure.includes('md 第 6 行'), failure)
ok('a failed compile shows the offending TeX line',
  failure.includes('出错行：') && failure.includes('color{tiC}'), failure)
ok('a failed compile leaves no product',
  !existsSync(join(artifactDir, 'book', 'c18', '失败测试.md'))
  && !existsSync(join(artifactDir, 'book', 'c18', '失败测试.pdf')))
ok('a failed compile keeps the staged Markdown',
  existsSync(join(root, '.pdfdesk', 'article-stage', 'session-test', '失败测试.md')))

failRender = false
const reused = await tool.execute({ title: '失败测试', reuse_last: true }, { agent: { id: 'session-test' } })
ok('reuse_last publishes without a new markdown argument',
  reused?.dryRun === false && existsSync(join(artifactDir, 'book', 'c18', '失败测试.pdf')))

// The model forgets `title` on the retry (2026-12-09 真机): `reuse_last` alone
// must reuse what this session staged last, not a derived `<book> <code> 长文`.
const reusedUntitled = await tool.execute({ reuse_last: true }, { agent: { id: 'session-test' } })
ok('reuse_last without a title reuses the title this session staged last',
  reusedUntitled?.title === '失败测试' && existsSync(join(artifactDir, 'book', 'c18', '失败测试.pdf')),
  reusedUntitled?.title)

// Typst 编译失败没有 doc.log：转换器把原话写进 `<pdf>.err`，article_pdf 必须回报。
failRender = true
failNoLog = true
let sidecarFailure = ''
try {
  await tool.execute({ markdown: badBody, title: 'Typst 失败' }, { agent: { id: 'session-test' } })
} catch (error) {
  sidecarFailure = String(error?.message ?? error)
}
failNoLog = false
failRender = false
ok('a Typst-style failure reports the .err sidecar',
  sidecarFailure.includes('转换器报错') && sidecarFailure.includes('unknown variable'),
  sidecarFailure)
// Typst 原话只有 `doc.typ:12:3`；转换器补的定位行要像 LaTeX 分支一样落到块和
// Markdown 行，而且不能在正文里重复一遍。
ok('a Typst failure names the doc.typ line, the block and the Markdown line',
  sidecarFailure.includes('doc.typ 第 12 行') && sidecarFailure.includes('第 2 块')
  && sidecarFailure.includes('例子：第二个（p.2）') && sidecarFailure.includes('md 第 6 行'),
  sidecarFailure)
ok('a Typst failure points at the Markdown line in the reuse_last advice',
  !sidecarFailure.includes('定位：') && sidecarFailure.includes('改 md 第 6 行')
  && sidecarFailure.includes('reuse_last: true'),
  sidecarFailure)

// 反证：没有定位行（旧转换器，或前言/模板错误写不出块号）仍走「转换器报错」旧文案。
failRender = true
failNoLog = true
failNoLocation = true
let unlocatedFailure = ''
try {
  await tool.execute({ markdown: badBody, title: 'Typst 无定位' }, { agent: { id: 'session-test' } })
} catch (error) {
  unlocatedFailure = String(error?.message ?? error)
}
failNoLocation = false
failNoLog = false
failRender = false
ok('a Typst failure without a location line keeps the old wording',
  unlocatedFailure.includes('转换器报错') && unlocatedFailure.includes('unknown variable')
  && !unlocatedFailure.includes('md 第') && !unlocatedFailure.includes('第 2 块'),
  unlocatedFailure)

// 2026-12-09 真机：先发布过导读，又用同一标题 dry_run 试排了一段章首；试排稿
// 覆盖暂存槽，随后 reuse_last 把片段当整篇发布。试排稿必须走独立槽。
const stageFile = join(root, '.pdfdesk', 'article-stage', 'session-test', '试排保护.md')
failRender = true
try {
  await tool.execute({ markdown: '# 真实稿\n\n这一版会被发布。\n', title: '试排保护' }, { agent: { id: 'session-test' } })
} catch {
  // 暂存成功、编译失败，正是 dry_run 想误用的现场。
}
failRender = false
const stagedBefore = await readFile(stageFile, 'utf8')
const dry = await tool.execute({
  markdown: '# 试排片段\n\n这一版只该用来试排。\n',
  title: '试排保护',
  dry_run: true,
}, { agent: { id: 'session-test' } })
ok('dry_run reports itself', dry?.dryRun === true)
ok('dry_run publishes nothing',
  !existsSync(join(artifactDir, 'book', 'c18', '试排保护.md'))
  && !existsSync(join(artifactDir, 'book', 'c18', '试排保护.pdf')))
ok('dry_run leaves the reusable staged body untouched',
  (await readFile(stageFile, 'utf8')) === stagedBefore)
ok('dry_run leaves no trial file behind',
  !existsSync(join(root, '.pdfdesk', 'article-stage', 'session-test', '试排保护.trial.md')))
const reuseAfterDry = await tool.execute({ title: '试排保护', reuse_last: true }, { agent: { id: 'session-test' } })
ok('reuse_last publishes the real draft, not the dry run',
  (await readFile(join(artifactDir, 'book', 'c18', '试排保护.md'), 'utf8')).includes('真实稿')
  && !(await readFile(join(artifactDir, 'book', 'c18', '试排保护.md'), 'utf8')).includes('试排片段'),
  reuseAfterDry?.title)

// 2026-12-12 backlog：正文已经写成文件时只给路径（`markdown_path`），不再重发
// 全文。路径是唯一能指向机器上任意文件的参数，所以栅栏是书库：本章产物区、本
// 会话暂存区、书库根可以读，`.pdfdesk/` 里只有本会话暂存稿可以读。
const chapterDir = join(artifactDir, 'book', 'c18')
const pathBody = '# 路径正文\n\n从文件里读出来的正文。'
const pathDraft = join(chapterDir, '路径正文.md')
await writeFile(pathDraft, `${pathBody}\n`, 'utf8')
const byPath = await tool.execute({ markdown_path: pathDraft }, { agent: { id: 'session-test' } })
ok('markdown_path typesets a .md in the chapter folder and titles it by file name',
  byPath?.title === '路径正文' && byPath?.chars === pathBody.length
  && byPath?.path === join(chapterDir, '路径正文.pdf') && existsSync(byPath.path),
  byPath)

const outsideRoot = await mkdtemp(join(tmpdir(), 'pdfdesk-outside-'))
const outsideDraft = join(outsideRoot, '越界.md')
await writeFile(outsideDraft, '# 越界\n\n不该读到。\n', 'utf8')
let outsideError = ''
try {
  await tool.execute({ markdown_path: outsideDraft }, { agent: { id: 'session-test' } })
} catch (error) {
  outsideError = String(error?.message ?? error)
}
await rm(outsideRoot, { recursive: true, force: true })
ok('markdown_path refuses a .md outside the library', outsideError.includes('只能指向'), outsideError)

const pdfdeskDraft = join(root, '.pdfdesk', '别人的暂存.md')
await writeFile(pdfdeskDraft, '# 别人的\n\n不该读到。\n', 'utf8')
let pdfdeskError = ''
try {
  await tool.execute({ markdown_path: pdfdeskDraft }, { agent: { id: 'session-test' } })
} catch (error) {
  pdfdeskError = String(error?.message ?? error)
}
ok('markdown_path refuses files inside .pdfdesk', pdfdeskError.includes('.pdfdesk'), pdfdeskError)

// 优先级：markdown > markdown_path。路径这里故意给一个会被拒的文件：markdown 在
// 手时它是死参数，连读都不会读。
const bothSources = await tool.execute({
  markdown: '# 内联\n\n内联正文。\n',
  markdown_path: pdfdeskDraft,
  title: '优先级测试',
}, { agent: { id: 'session-test' } })
ok('an inline markdown body wins over markdown_path',
  bothSources?.title === '优先级测试'
  && existsSync(join(chapterDir, '优先级测试.pdf'))
  && (await readFile(join(chapterDir, '优先级测试.md'), 'utf8')).includes('内联正文。'),
  bothSources?.title)

// 2026-12-12：`article_pdf` 可以只交付 Markdown（`format: "html"`），HTML 由阅读器
// 打开产物时按 .md 渲染。它不能跑任何排版引擎，也不能写/删同名 PDF。
const htmlTitle = 'HTML 习题 解答'
const htmlPdf = join(chapterDir, `${htmlTitle}.pdf`)
const legacyPdf = '%PDF-1.4 上一版遗留\n'
await writeFile(htmlPdf, legacyPdf, 'utf8')
const callsBeforeHtml = renderCalls
const htmlPublished = await tool.execute({
  markdown: body,
  title: htmlTitle,
  format: 'html',
}, { agent: { id: 'session-test' } })
ok('format html publishes the Markdown product',
  htmlPublished?.path === join(chapterDir, `${htmlTitle}.md`)
  && existsSync(htmlPublished.path)
  && (await readFile(htmlPublished.path, 'utf8')).includes('## 0. 约定'), htmlPublished)
ok('format html names the format instead of a PDF engine',
  htmlPublished?.engine === 'html' && htmlPublished?.name === `${htmlTitle}.md`, htmlPublished)
ok('format html never calls the typesetter', renderCalls === callsBeforeHtml,
  { renderCalls, callsBeforeHtml })
ok('format html has no page count', !('pages' in htmlPublished) && htmlPublished?.dryRun === false,
  Object.keys(htmlPublished ?? {}))
ok('format html keeps a same-stem historical PDF untouched',
  (await readFile(htmlPdf, 'utf8')) === legacyPdf)
const htmlFresh = await tool.execute({
  markdown: body,
  title: 'HTML 无旧 PDF',
  format: 'html',
}, { agent: { id: 'session-test' } })
ok('format html writes no PDF when none existed',
  htmlFresh?.engine === 'html' && !existsSync(join(chapterDir, 'HTML 无旧 PDF.pdf')))
const htmlText = tool.output.render({}, htmlPublished).map(part => part.text ?? '').join('\n')
ok('the html result explains the reader renders the Markdown',
  htmlText.includes('HTML 在阅读器打开产物时由 .md 渲染')
  && !htmlText.includes('，6 页') && !htmlText.includes('分页：'), htmlText)
const productsFile = join(root, '.pdfdesk', 'products', 'book', 'c18.json')
const productRows = JSON.parse(await readFile(productsFile, 'utf8'))
ok('format html records the product provenance',
  productRows.products[htmlTitle] !== undefined, Object.keys(productRows.products))

let htmlFormatFailure = ''
try {
  await tool.execute({ markdown: body, title: '非法格式', format: 'docx' }, { agent: { id: 'session-test' } })
} catch (error) {
  htmlFormatFailure = String(error?.message ?? error)
}
ok('an unknown format is a tool error instead of a silent PDF',
  htmlFormatFailure.includes('format') && htmlFormatFailure.includes('docx')
  && !existsSync(join(chapterDir, '非法格式.pdf')) && !existsSync(join(chapterDir, '非法格式.md')),
  htmlFormatFailure)

const htmlDry = await tool.execute({
  markdown: body,
  title: 'HTML 试排',
  format: 'html',
  dry_run: true,
}, { agent: { id: 'session-test' } })
const htmlDryText = tool.output.render({}, htmlDry).map(part => part.text ?? '').join('\n')
ok('format html + dry_run says there is nothing to trial-typeset',
  htmlDry?.dryRun === true && htmlDry?.engine === 'html' && htmlDry?.path === ''
  && htmlDryText.includes('不需要试排') && renderCalls === callsBeforeHtml
  && !existsSync(join(chapterDir, 'HTML 试排.md')), htmlDryText)

const htmlStageDir = join(root, '.pdfdesk', 'article-stage', 'session-test')
await mkdir(htmlStageDir, { recursive: true })
await writeFile(join(htmlStageDir, 'HTML 复用.md'), '# 暂存 HTML\n\n复用这段正文。\n', 'utf8')
const htmlReused = await tool.execute({
  title: 'HTML 复用',
  reuse_last: true,
  format: 'html',
}, { agent: { id: 'session-test' } })
ok('format html + reuse_last publishes the staged Markdown without compiling',
  htmlReused?.path === join(chapterDir, 'HTML 复用.md')
  && existsSync(htmlReused.path) && !existsSync(join(chapterDir, 'HTML 复用.pdf'))
  && renderCalls === callsBeforeHtml
  && (await readFile(htmlReused.path, 'utf8')).includes('复用这段正文。'), htmlReused)

const callsBeforeDefault = renderCalls
const defaultFormat = await tool.execute({ markdown: body, title: '默认格式' }, { agent: { id: 'session-test' } })
ok('omitting format still typesets a PDF exactly as before',
  defaultFormat?.engine === 'latex' && defaultFormat?.path === join(chapterDir, '默认格式.pdf')
  && defaultFormat?.pages === 6 && defaultFormat?.name === '默认格式.pdf'
  && renderCalls === callsBeforeDefault + 1 && existsSync(join(chapterDir, '默认格式.pdf')),
  defaultFormat)

const formatParameter = tool.parameters.properties.format
ok('the tool declares an optional pdf/html format',
  formatParameter?.type === 'string' && formatParameter?.enum?.join(',') === 'pdf,html'
  && !(Array.isArray(tool.parameters.required) && tool.parameters.required.includes('format')),
  formatParameter)

// html 的价值之一：这台机器没有 TeX/Typst 也能交付。pdf 仍按原样报错。
const noEngineTool = createArticleTool({
  config: { dataDir: root, toolsDir: root },
  chapters,
  renderMarkdown,
  titleOf: async () => title,
  typeset: { engine: 'latex', readingScript: 'md2tex.py', available: false, reason: 'latex-missing', env: {} },
})
let noEngineError = ''
try {
  await noEngineTool.execute({ markdown: body, title: '无引擎 PDF' }, { agent: { id: 'session-test' } })
} catch (error) {
  noEngineError = String(error?.message ?? error)
}
const noEngineHtml = await noEngineTool.execute({
  markdown: body,
  title: '无引擎 HTML',
  format: 'html',
}, { agent: { id: 'session-test' } })
ok('format html publishes without an installed typesetting engine',
  noEngineError.includes('排版引擎不可用')
  && noEngineHtml?.engine === 'html' && existsSync(join(chapterDir, '无引擎 HTML.md'))
  && !existsSync(join(chapterDir, '无引擎 HTML.pdf')), { noEngineError, noEngineHtml })

const inject = await readFile(new URL('../src/client/features/questions/inject.js', import.meta.url), 'utf8')
const locale = await readFile(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')
ok('exercise sessions inject their own contract', inject.includes("mode === 'exercise'") && inject.includes("format('exerciseContract')"))
ok('the contract tells the model to call article_pdf with format html and handout',
  locale.includes('exerciseContract') && locale.includes('format:"html"，layout:"handout"'))

await rm(root, { recursive: true, force: true })

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ARTICLE EXERCISE DEFAULT FAILED (${failures})`)
  process.exit(1)
}
console.log('article exercise default ok')
