/**
 * Exercise conversations publish PDFs by default, in the 04 handout layout.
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
let failRender = false
const chapters = {
  chapterCached: async () => ({ book: 'book', code: 'c18' }),
  chapterFile: async () => target,
}
const renderMarkdown = async (script, mdPath, outPath, env) => {
  seenEnv = { ...env }
  if (failRender) {
    const work = `${outPath}.work`
    await mkdir(work, { recursive: true })
    await writeFile(join(work, 'doc.log'), '! Undefined control sequence.\nl.12 \\\\foo\n', 'utf8')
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
})

const body = '# 测试\n\n## 0. 约定\n\n正文。\n'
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
  await tool.execute({ markdown: body, title: '失败测试' }, { agent: { id: 'session-test' } })
} catch (error) {
  failure = String(error?.message ?? error)
}
ok('a failed compile tells the model to reuse the staged source', failure.includes('reuse_last: true'), failure)
ok('a failed compile points at the first TeX error',
  failure.includes('首个错误') && failure.includes('Undefined control sequence.'), failure)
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

const dry = await tool.execute({ markdown: body, title: '试排测试', dry_run: true }, { agent: { id: 'session-test' } })
ok('dry_run reports itself', dry?.dryRun === true)
ok('dry_run publishes nothing',
  !existsSync(join(artifactDir, 'book', 'c18', '试排测试.md'))
  && !existsSync(join(artifactDir, 'book', 'c18', '试排测试.pdf')))
ok('dry_run keeps the staged source for the real run',
  existsSync(join(root, '.pdfdesk', 'article-stage', 'session-test', '试排测试.md')))

const inject = await readFile(new URL('../src/client/features/questions/inject.js', import.meta.url), 'utf8')
const locale = await readFile(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')
ok('exercise sessions inject their own contract', inject.includes("mode === 'exercise'") && inject.includes("format('exerciseContract')"))
ok('the contract tells the model to call article_pdf with handout',
  locale.includes('exerciseContract') && locale.includes('layout:"handout"'))

await rm(root, { recursive: true, force: true })

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ARTICLE EXERCISE DEFAULT FAILED (${failures})`)
  process.exit(1)
}
console.log('article exercise default ok')
