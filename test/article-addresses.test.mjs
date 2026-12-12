/**
 * Exercise address sidecars (N6b-2).
 *
 *   node test/article-addresses.test.mjs
 *
 * `article_pdf({ addresses })` publishes `<stem>.addresses.json` beside the
 * Markdown/PDF. The sidecar maps a 0-based `##` heading index to a P4 address
 * the chapter source resolves; it never changes the Markdown or the PDF. These
 * checks cover alignment, unknown/malformed/unlisted addresses, a chapter with
 * no source, dry_run, republish replacement and stale cleanup, and fenced code.
 *
 * Everything runs in a temp folder and talks to no real library.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { MAX_ARTICLE_ADDRESSES, createArticleTool } from '../src/host/article-tool.js'
import { writeSource } from '../src/host/stores/source.js'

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

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-addresses-'))
const artifactDir = join(root, '产物')
const target = {
  ok: true,
  book: { id: 'book' },
  chapter: { code: 'c18', title: '傅里叶变换' },
  library: { artifactDir, libraryDir: root },
}
const chapters = {
  chapterCached: async () => ({ book: 'book', code: 'c18' }),
  chapterFile: async () => target,
}
let renderCalls = 0
const renderMarkdown = async (script, mdPath, outPath) => {
  renderCalls += 1
  await mkdir(`${outPath}.work`, { recursive: true })
  await writeFile(outPath, '%PDF-1.4\n', 'binary')
  await writeFile(join(`${outPath}.work`, 'doc.log'), 'Output written on doc.pdf (3 pages, 1 bytes).\n', 'utf8')
  return outPath
}
const tool = createArticleTool({
  config: { dataDir: root, toolsDir: root },
  chapters,
  renderMarkdown,
  titleOf: async () => '[book c18] 习题',
  typeset: { engine: 'latex', readingScript: 'md2tex.py', available: true, env: {} },
  run: async () => JSON.stringify({ pages: 3, blocks: [] }),
})
const exec = { agent: { id: 'session-addresses' } }
const dir = join(artifactDir, 'book', 'c18')
const sidecarPath = title => join(dir, `${title}.addresses.json`)
const readSidecar = async title => JSON.parse(await readFile(sidecarPath(title), 'utf8'))
const body3 = [
  '# 习题',
  '',
  '## 1. 最小二乘',
  '',
  '题干。',
  '',
  '## 2. 正规方程',
  '',
  '题干。',
  '',
  '## 3. 投影',
  '',
  '题干。',
  '',
].join('\n')

try {
  /* -------------------------------------------------------------- no source -- */
  // A chapter whose source record is absent (or unreadable) must still publish;
  // it simply has no address to anchor to.
  const noSource = await tool.execute({
    markdown: '# 习题\n\n## 1. 一\n\n正文\n',
    title: '无 source',
    addresses: ['thm-exr-1'],
  }, exec)
  ok('a chapter without a source still publishes the PDF', existsSync(join(dir, '无 source.pdf')))
  ok('a chapter without a source writes no sidecar', !existsSync(sidecarPath('无 source')))
  ok('a chapter without a source warns once instead of failing',
    Array.isArray(noSource.warnings) && noSource.warnings.some(line => line.includes('source')), noSource.warnings)

  /* ------------------------------------------------------------- with source -- */
  await writeSource({ libraryDir: root }, 'book', 'c18', {
    format: 1,
    book: 'book',
    code: 'c18',
    provider: 'text',
    theorems: [
      { id: 'thm-exr-1', kind: 'exr', number: '1', title: '最小二乘', page: 9, pageEnd: 9, statement: '', proofId: '' },
      { id: 'thm-exr-2', kind: 'exr', number: '2', title: '正规方程', page: 10, pageEnd: 10, statement: '', proofId: '' },
      { id: 'thm-exr-3', kind: 'exr', number: '3', title: '投影', page: 11, pageEnd: 11, statement: '', proofId: '' },
      { id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '定理', page: 3, pageEnd: 3, statement: '', proofId: '' },
    ],
  })

  const aligned = await tool.execute({
    markdown: body3,
    title: '对齐',
    addresses: ['thm-exr-1', '', 'thm-exr-3'],
  }, exec)
  ok('the publish itself still returns the PDF result', aligned?.dryRun === false && existsSync(join(dir, '对齐.pdf')))
  ok('a valid address list writes the sidecar', existsSync(sidecarPath('对齐')))
  const alignedSidecar = await readSidecar('对齐')
  ok('the sidecar carries format/book/code', alignedSidecar.format === 1
    && alignedSidecar.book === 'book' && alignedSidecar.code === 'c18', alignedSidecar)
  ok('the sidecar maps headingIndex to the same array positions and skips empty entries',
    JSON.stringify(alignedSidecar.items) === JSON.stringify([
      { headingIndex: 0, address: 'thm-exr-1' },
      { headingIndex: 2, address: 'thm-exr-3' },
    ]), alignedSidecar.items)
  const mdInfo = await stat(join(dir, '对齐.md'))
  ok('the sidecar source names the published Markdown, not the PDF',
    alignedSidecar.source?.size === mdInfo.size
    && alignedSidecar.source?.mtimeMs === Math.round(mdInfo.mtimeMs), alignedSidecar.source)
  ok('the sidecar is pretty JSON with a trailing newline',
    (await readFile(sidecarPath('对齐'), 'utf8')).endsWith('\n'))
  const publishedMarkdown = await readFile(join(dir, '对齐.md'), 'utf8')
  ok('the sidecar never changes the Markdown source',
    publishedMarkdown === body3 && !publishedMarkdown.includes('thm-exr-'), publishedMarkdown)
  ok('the sidecar write leaves no temporary file behind',
    (await readdir(dir)).every(name => !name.includes('.tmp')))

  /* ------------------------------------------------------------- html mode -- */
  // `format: "html"` 只交付 Markdown（HTML 由阅读器按需渲染），但题节地址
  // sidecar 是给 HTML 锚点用的，必须照写；排版引擎一次都不能调。
  const callsBeforeHtml = renderCalls
  const htmlResult = await tool.execute({
    markdown: body3,
    title: 'html 地址',
    addresses: ['thm-exr-1', '', 'thm-exr-3'],
    format: 'html',
  }, exec)
  ok('format html publishes the Markdown', existsSync(join(dir, 'html 地址.md')))
  ok('format html writes no PDF', !existsSync(join(dir, 'html 地址.pdf')))
  ok('format html never runs the typesetter',
    renderCalls === callsBeforeHtml, { renderCalls, callsBeforeHtml })
  ok('format html still writes the address sidecar', existsSync(sidecarPath('html 地址')))
  const htmlSidecar = await readSidecar('html 地址')
  ok('the html sidecar maps the same heading indexes and addresses',
    JSON.stringify(htmlSidecar.items) === JSON.stringify([
      { headingIndex: 0, address: 'thm-exr-1' },
      { headingIndex: 2, address: 'thm-exr-3' },
    ]), htmlSidecar.items)
  const htmlMdInfo = await stat(join(dir, 'html 地址.md'))
  ok('the html sidecar names the published Markdown identity',
    htmlSidecar.source?.size === htmlMdInfo.size
    && htmlSidecar.source?.mtimeMs === Math.round(htmlMdInfo.mtimeMs), htmlSidecar.source)
  const htmlRendered = tool.output.render({}, htmlResult).map(part => part.text ?? '').join('\n')
  ok('the html result reports html and no page count',
    htmlResult?.engine === 'html' && !('pages' in htmlResult)
    && htmlResult?.path === join(dir, 'html 地址.md')
    && !htmlRendered.includes('3 页'), htmlResult)

  /* ---------------------------------------------------------- fenced headings -- */
  const fencedBody = [
    '# 习题',
    '',
    '```markdown',
    '## 这不是题节',
    '```',
    '',
    '### 三级标题不算题节',
    '',
    '## 1. 真题',
    '',
    '题干',
    '',
  ].join('\n')
  await tool.execute({ markdown: fencedBody, title: '围栏', addresses: ['thm-exr-2'] }, exec)
  const fencedSidecar = await readSidecar('围栏')
  ok('`##` inside a fenced code block does not take a heading index',
    fencedSidecar.items.length === 1 && fencedSidecar.items[0].headingIndex === 0
    && fencedSidecar.items[0].address === 'thm-exr-2', fencedSidecar.items)

  /* -------------------------------------------------- unknown / malformed ---- */
  await tool.execute({
    markdown: '# 习题\n\n## 1. 一\n\n正文\n\n## 2. 二\n\n正文\n',
    title: '坏地址',
    addresses: ['thm-exr-999', 'bad address!'],
  }, exec)
  ok('unknown and malformed addresses write no sidecar', !existsSync(sidecarPath('坏地址')))
  const badResult = await tool.execute({
    markdown: body3,
    title: '坏地址告警',
    addresses: ['thm-exr-999', 'bad address!', 'thm-exr-1'],
  }, exec)
  const badSidecar = await readSidecar('坏地址告警')
  ok('a valid address after bad ones still gets its own headingIndex',
    JSON.stringify(badSidecar.items) === JSON.stringify([{ headingIndex: 2, address: 'thm-exr-1' }]), badSidecar.items)
  ok('unknown and malformed addresses are reported as warnings',
    badResult.warnings.some(line => line.includes('thm-exr-999'))
    && badResult.warnings.some(line => line.includes('不是合法地址')), badResult.warnings)

  /* ------------------------------------------------------- more than headings -- */
  const extra = await tool.execute({
    markdown: '# 习题\n\n## 1. 一\n\n正文\n',
    title: '多出地址',
    addresses: ['thm-exr-1', 'thm-exr-2', 'thm-exr-3'],
  }, exec)
  const extraSidecar = await readSidecar('多出地址')
  ok('addresses beyond the last ## heading are ignored',
    JSON.stringify(extraSidecar.items) === JSON.stringify([{ headingIndex: 0, address: 'thm-exr-1' }]), extraSidecar.items)
  ok('extra addresses are reported as a warning', extra.warnings.some(line => line.includes('多 2 项')), extra.warnings)

  /* ------------------------------------------------------- empty-only list ---- */
  const emptyOnly = await tool.execute({
    markdown: body3,
    title: '全空地址',
    addresses: ['', '', ''],
  }, exec)
  ok('an all-empty address list writes no sidecar', !existsSync(sidecarPath('全空地址')))
  ok('an all-empty address list is not a warning-worthy mistake',
    !emptyOnly.warnings.some(line => line.includes('addresses')), emptyOnly.warnings)

  /* --------------------------------------------------------------- dry_run -- */
  const dry = await tool.execute({
    markdown: body3,
    title: '试排地址',
    addresses: ['thm-exr-1', 'thm-exr-2', 'thm-exr-3'],
    dry_run: true,
  }, exec)
  ok('dry_run reports itself and publishes nothing',
    dry?.dryRun === true && !existsSync(join(dir, '试排地址.pdf')) && !existsSync(sidecarPath('试排地址')))

  /* -------------------------------------------------- republish / stale map -- */
  await tool.execute({
    markdown: body3,
    title: '覆盖',
    addresses: ['thm-exr-1', 'thm-exr-2', 'thm-exr-3'],
  }, exec)
  const firstOverwrite = await readSidecar('覆盖')
  ok('the first publish writes three items', firstOverwrite.items.length === 3, firstOverwrite.items)
  await tool.execute({
    markdown: '# 习题\n\n## 1. 只剩一题\n\n正文\n',
    title: '覆盖',
    addresses: ['thm-exr-3'],
  }, exec)
  const secondOverwrite = await readSidecar('覆盖')
  ok('republishing the same stem replaces the sidecar',
    JSON.stringify(secondOverwrite.items) === JSON.stringify([{ headingIndex: 0, address: 'thm-exr-3' }]), secondOverwrite.items)
  ok('the replaced sidecar names the new Markdown',
    secondOverwrite.source.size === (await stat(join(dir, '覆盖.md'))).size, secondOverwrite.source)
  await tool.execute({ markdown: body3, title: '覆盖' }, exec)
  ok('republishing without addresses removes the stale sidecar', !existsSync(sidecarPath('覆盖')))

  /* ------------------------------------------------- sidecar write failure -- */
  // A sidecar target that cannot be replaced (here: a directory) must cost only
  // a warning: the Markdown and PDF are the product, the anchor map is not.
  await mkdir(sidecarPath('阻塞'), { recursive: true })
  const blocked = await tool.execute({
    markdown: body3,
    title: '阻塞',
    addresses: ['thm-exr-1', 'thm-exr-2', 'thm-exr-3'],
  }, exec)
  ok('a failed sidecar write still publishes the Markdown and PDF',
    existsSync(join(dir, '阻塞.md')) && existsSync(join(dir, '阻塞.pdf')))
  ok('a failed sidecar write is reported as a warning',
    blocked.warnings.some(line => line.includes('地址 sidecar 写入失败')), blocked.warnings)
  ok('a failed sidecar write leaves no temporary file behind',
    (await readdir(dir)).every(name => !name.includes('.tmp')))

  /* ------------------------------------------------------------ broken source -- */
  await writeFile(join(root, '.pdfdesk', 'source', 'book', 'c18.json'), '{ this is not json', 'utf8')
  const broken = await tool.execute({
    markdown: body3,
    title: '坏 source',
    addresses: ['thm-exr-1'],
  }, exec)
  ok('a damaged source record reads as no source and never breaks the publish',
    existsSync(join(dir, '坏 source.pdf')) && !existsSync(sidecarPath('坏 source')))
  ok('a damaged source record warns about the missing address index',
    broken.warnings.some(line => line.includes('source')), broken.warnings)

  /* --------------------------------------------------------------- schema ---- */
  const parameters = tool.parameters
  const addressesParameter = parameters.properties.addresses
  ok('the tool takes an optional addresses string array',
    addressesParameter?.type === 'array'
    && addressesParameter?.items?.type === 'string'
    && addressesParameter?.maxItems === MAX_ARTICLE_ADDRESSES
    && !(Array.isArray(parameters.required) && parameters.required.includes('addresses')),
    addressesParameter)
  ok('the parameter says addresses only affect HTML anchors',
    typeof addressesParameter?.description === 'string'
    && addressesParameter.description.includes('HTML')
    && addressesParameter.description.includes('不改变 PDF 排版'),
    addressesParameter?.description)
} finally {
  await rm(root, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ARTICLE ADDRESSES FAILED (${failures})`)
  process.exit(1)
}
console.log('article addresses ok')
