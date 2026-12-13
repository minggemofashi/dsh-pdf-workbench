/**
 * The `.html` artifact (S2a, 2026-12-11): a first-class product next to its
 * Markdown source.
 *
 *   node test/artifact-html.test.mjs
 *
 * What is checked here: the listing shows a `.html` with its own kind; the
 * document route renders one lazily from the Markdown, records the source
 * identity in `<stem>.html.meta.json`, reuses it until the Markdown moves, and
 * never overwrites a hand-written `.html`; the 16 MiB ceiling answers 413; the
 * print page reads a note above 512 KiB whole; backup and the product/trace
 * vocabularies know the format. Everything runs in a temp folder and talks to
 * no real library.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  countArtifacts,
  kindOf,
  listArtifacts,
  MAX_ARTIFACT_BYTES,
  MAX_TEXT_BYTES,
  readArtifact,
  readArtifactText,
  resolveChapter,
} from '../src/host/artifacts.js'
import { collectBackup, destinationOf } from '../src/host/backup.js'
import { createArtifactRoutes } from '../src/host/routes/artifacts.js'
import { createChapterRoutes } from '../src/host/routes/chapter.js'
import { adaptDirectoryFiles, productFileKind, readProducts } from '../src/host/stores/products.js'
import { traceAndRecord } from '../src/host/trace-products.js'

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

/** Let wall-clock time advance so a second render gets a different stamp. */
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

/** A response object the route handlers can write into. */
function responseStub() {
  return {
    writableEnded: false,
    destroyed: false,
    status: 0,
    headers: {},
    body: null,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
    },
    end(body) {
      this.body = body === undefined ? '' : body
      this.writableEnded = true
    },
  }
}

const CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'"

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-artifact-html-'))
try {
  const artifactDir = join(work, '产物')
  const chapterDir = join(artifactDir, '书', 'c01')
  await mkdir(chapterDir, { recursive: true })
  const library = { libraryDir: join(work, '库'), artifactDir }
  const chapters = [{ code: 'c01', title: '第一章' }, { code: 'c02', title: '第二章' }]
  const book = { id: '书', title: '书', chapters }
  const catalog = { books: [book] }
  const chapter = chapters[0]

  const query = fields => new URLSearchParams(fields).toString()

  const routes = createArtifactRoutes({
    config: library,
    options: {},
    catalog: async () => catalog,
    chapterFromQuery: async url => {
      const match = resolveChapter(catalog, url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
      if (match.ok) return match
      return { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
    },
    activeLibrary: async () => library,
    mutationBody: async () => ({}),
  })
  const htmlRoute = routes.find(route => route.path === '/pdfdesk/artifact-html')

  /** Drive the document route; book/code default to the fixture chapter. */
  async function requestHtml(fields, method = 'GET') {
    const response = responseStub()
    await htmlRoute.handler(
      { method },
      response,
      new URL(`http://127.0.0.1/pdfdesk/artifact-html?${query({ book: '书', code: 'c01', ...fields })}`),
    )
    return response
  }

  /* ------------------------------------------------------------- vocabulary -- */
  ok('a .html file has its own kind, not the text kind',
    kindOf('笔记.html') === 'html' && kindOf('笔记.md') === 'text')
  ok('the product vocabulary knows .html and ignores its sidecar',
    productFileKind('笔记.html') === 'html' && productFileKind('笔记.html.meta.json') === 'other')

  /* ---------------------------------------------------------------- fixtures -- */
  await writeFile(join(chapterDir, '笔记.md'), '# 笔记\n\n第一段内容。\n', 'utf8')
  await writeFile(join(chapterDir, '手工.html'), '<!doctype html><title>手写文档</title><p>用户自己的页面</p>', 'utf8')
  await writeFile(join(chapterDir, '同名.md'), '# 同名\n\n这一份 Markdown 不应盖掉用户的页面。\n', 'utf8')
  await writeFile(join(chapterDir, '同名.html'), '<!doctype html><title>用户页面</title><p>用户内容不可覆盖</p>', 'utf8')

  /* --------------------------------------------------------- lazy generation -- */
  const first = await requestHtml({ name: '笔记.md' })
  ok('the document route answers 200 for a Markdown artifact',
    first.status === 200 && Buffer.isBuffer(first.body), { status: first.status, body: typeof first.body })
  ok('the response is a complete HTML document',
    first.body.toString('utf8').startsWith('<!doctype html>\n<html lang="zh">')
    && first.body.toString('utf8').includes('第一段内容'))
  ok('the content type is text/html with the UTF-8 charset',
    first.headers['content-type'] === 'text/html; charset=utf-8')
  ok('the response is never cached', first.headers['cache-control'] === 'no-store')
  ok('the document carries the self-contained CSP', first.headers['content-security-policy'] === CSP,
    first.headers['content-security-policy'])
  ok('the served document is the file on disk',
    existsSync(join(chapterDir, '笔记.html'))
    && first.body.equals(await readFile(join(chapterDir, '笔记.html'))))
  ok('the generated document references no network resource',
    !/(?:src|url\()https?:/u.test(first.body.toString('utf8')))
  ok('the generated document ships the fixed iframe bridge next to the print helper',
    (first.body.toString('utf8').match(/<script>/gu) ?? []).length === 2
    && first.body.toString('utf8').includes("'pdfdesk:open-address'")
    && first.body.toString('utf8').includes("'pdfdesk:focus-address'"))

  const metaPath = join(chapterDir, '笔记.html.meta.json')
  const firstMeta = JSON.parse(await readFile(metaPath, 'utf8'))
  const noteInfo = await stat(join(chapterDir, '笔记.md'))
  ok('the sidecar records the format, renderer version and render time',
    firstMeta.format === 1 && firstMeta.renderer === 9 && typeof firstMeta.generatedAt === 'number')
  ok('the sidecar records the Markdown identity it was rendered from',
    firstMeta.source.size === noteInfo.size && firstMeta.source.mtimeMs === Math.round(noteInfo.mtimeMs),
    { source: firstMeta.source, actual: { size: noteInfo.size, mtimeMs: Math.round(noteInfo.mtimeMs) } })

  /* -------------------------------------------------------- reading theme -- */
  // The theme is a response-only stamp: `笔记.html` is a shared cache that must
  // stay byte-identical on disk, so a dark or light read decorates the answer
  // and nothing else. Only the two Host-side literals are understood.
  const storedDocument = await readFile(join(chapterDir, '笔记.html'))
  const plainTheme = await requestHtml({ name: '笔记.html' })
  ok('a document request with no theme answers the stored bytes unchanged',
    plainTheme.status === 200 && plainTheme.body.equals(storedDocument))

  const darkTheme = await requestHtml({ name: '笔记.html', theme: 'dark' })
  const darkText = darkTheme.body.toString('utf8')
  ok('theme=dark stamps data-theme on the response and keeps the other attributes',
    darkTheme.status === 200
    && darkText.includes('<html lang="zh" data-theme="dark">')
    && darkText.replace(' data-theme="dark"', '') === storedDocument.toString('utf8')
    && darkTheme.headers['content-length'] === darkTheme.body.length
    && (await readFile(join(chapterDir, '笔记.html'))).equals(storedDocument))

  const lightTheme = await requestHtml({ name: '笔记.html', theme: 'light' })
  const lightText = lightTheme.body.toString('utf8')
  ok('theme=light stamps data-theme on the response only',
    lightTheme.status === 200
    && lightText.includes('<html lang="zh" data-theme="light">')
    && lightText.replace(' data-theme="light"', '') === storedDocument.toString('utf8')
    && (await readFile(join(chapterDir, '笔记.html'))).equals(storedDocument))

  const oddTheme = await requestHtml({ name: '笔记.html', theme: 'dark" onload="alert(1)' })
  ok('an unknown theme is ignored instead of being reflected into the page',
    oddTheme.status === 200 && oddTheme.body.equals(storedDocument)
    && !oddTheme.body.toString('utf8').includes('onload'))

  /* -------------------------------------------------------------- reuse -- */
  const metaBefore = await readFile(metaPath, 'utf8')
  await delay(15)
  const second = await requestHtml({ name: '笔记.md' })
  const metaAfter = await readFile(metaPath, 'utf8')
  ok('a second request reuses the document instead of re-rendering',
    second.status === 200 && second.body.equals(first.body) && metaAfter === metaBefore)
  const throughHtmlName = await requestHtml({ name: '笔记.html' })
  ok('the .html name resolves to the same document',
    throughHtmlName.status === 200 && throughHtmlName.body.equals(first.body))

  /* -------------------------------------------------------------- listing -- */
  const listing = await listArtifacts(library, book, chapter)
  const listed = new Map(listing.artifacts.map(row => [row.name, row.kind]))
  ok('the .html product is visible in the listing with kind html',
    listed.get('笔记.html') === 'html' && listed.get('笔记.md') === 'text')
  ok('the .html.meta.json sidecar is not a listing row', !listed.has('笔记.html.meta.json'))
  ok('the listing shows the hand-written document too', listed.get('手工.html') === 'html')
  const counts = await countArtifacts(library, book)
  ok('the chapter count includes the generated document',
    counts.c01 !== undefined && counts.c01.n === listing.artifacts.length && counts.c01.truncated === false,
    { counts: counts.c01, rows: listing.artifacts.length })

  /* -------------------------------------------------------------- staleness -- */
  await writeFile(join(chapterDir, '笔记.md'), '# 笔记\n\n第二版内容，明显更长一些。\n', 'utf8')
  await delay(15)
  const third = await requestHtml({ name: '笔记.md' })
  const thirdMeta = JSON.parse(await readFile(metaPath, 'utf8'))
  ok('a Markdown whose size changed is rendered again',
    third.status === 200 && third.body.toString('utf8').includes('第二版内容')
    && thirdMeta.source.size === (await stat(join(chapterDir, '笔记.md'))).size)
  ok('the re-render is a genuinely new document',
    thirdMeta.generatedAt > firstMeta.generatedAt, { before: firstMeta.generatedAt, after: thirdMeta.generatedAt })

  const mtimeBefore = thirdMeta.source.mtimeMs
  await utimes(join(chapterDir, '笔记.md'), new Date(), new Date(Date.now() + 5000))
  await delay(15)
  const fourth = await requestHtml({ name: '笔记.md' })
  const fourthMeta = JSON.parse(await readFile(metaPath, 'utf8'))
  ok('an mtime-only change is rendered again',
    fourthMeta.source.mtimeMs !== mtimeBefore
    && fourthMeta.source.mtimeMs === Math.round((await stat(join(chapterDir, '笔记.md'))).mtimeMs)
    && fourthMeta.generatedAt > thirdMeta.generatedAt)

  /* -------------------------------------------------- renderer version -- */
  // A sidecar from an older renderer still proves the page is ours, so the
  // document is rendered again with the current renderer instead of being
  // served as-is (the Markdown did not move at all here). Version 4 is the
  // renderer before the `\(…\)`/`\[…\]` normalization, so this also pins the
  // deliberate bump that re-renders every old document.
  const legacyMd = join(chapterDir, '旧版.md')
  await writeFile(legacyMd, '# 旧版\n\n新版渲染器生成的内容。\n', 'utf8')
  const legacyInfo = await stat(legacyMd)
  await writeFile(join(chapterDir, '旧版.html'), '<!doctype html><title>旧版页面</title><p>旧版渲染器留下的页面</p>', 'utf8')
  await writeFile(join(chapterDir, '旧版.html.meta.json'), `${JSON.stringify({
    format: 1,
    source: { size: legacyInfo.size, mtimeMs: Math.round(legacyInfo.mtimeMs) },
    renderer: 4,
    generatedAt: 1,
  }, null, 2)}\n`, 'utf8')
  const upgraded = await requestHtml({ name: '旧版.md' })
  const upgradedMeta = JSON.parse(await readFile(join(chapterDir, '旧版.html.meta.json'), 'utf8'))
  ok('a document from an older renderer is rendered again instead of served',
    upgraded.status === 200
    && upgraded.body.toString('utf8').includes('新版渲染器生成的内容')
    && !upgraded.body.toString('utf8').includes('旧版渲染器留下的页面'),
    { status: upgraded.status })
  ok('the re-render records the current renderer version',
    upgradedMeta.renderer === 9 && upgradedMeta.generatedAt > 1,
    { meta: upgradedMeta })
  ok('the re-rendered document ships the current scripts',
    (upgraded.body.toString('utf8').match(/<script>/gu) ?? []).length === 2
    && upgraded.body.toString('utf8').includes("'pdfdesk:open-address'"))

  /* ------------------------------------------------- .markdown fallback -- */
  // The product whitelist and print-page both know `.markdown`; the document
  // route must open it too, preferring `.md` when a product carries both.
  await writeFile(join(chapterDir, '长扩展名.markdown'), '# 长扩展名\n\n只有 .markdown 源的内容。\n', 'utf8')
  const markdownOnly = await requestHtml({ name: '长扩展名.markdown' })
  const markdownMetaPath = join(chapterDir, '长扩展名.html.meta.json')
  const markdownMeta = JSON.parse(await readFile(markdownMetaPath, 'utf8'))
  const markdownInfo = await stat(join(chapterDir, '长扩展名.markdown'))
  ok('a .markdown-only product renders on its first request',
    markdownOnly.status === 200
    && markdownOnly.body.toString('utf8').includes('只有 .markdown 源的内容')
    && markdownMeta.source.size === markdownInfo.size
    && markdownMeta.source.mtimeMs === Math.round(markdownInfo.mtimeMs),
    { status: markdownOnly.status, meta: markdownMeta.source })
  const markdownMetaBefore = await readFile(markdownMetaPath, 'utf8')
  await delay(15)
  const markdownAgain = await requestHtml({ name: '长扩展名.html' })
  const markdownMetaAfter = await readFile(markdownMetaPath, 'utf8')
  ok('the .markdown source is reused through the .html name',
    markdownAgain.status === 200 && markdownAgain.body.equals(markdownOnly.body)
    && markdownMetaAfter === markdownMetaBefore)

  await writeFile(join(chapterDir, '双源.markdown'), '# 双源\n\n这是 .markdown 的内容。\n', 'utf8')
  await writeFile(join(chapterDir, '双源.md'), '# 双源\n\n这是 .md 的内容，优先。\n', 'utf8')
  const bothSources = await requestHtml({ name: '双源.markdown' })
  const bothMeta = JSON.parse(await readFile(join(chapterDir, '双源.html.meta.json'), 'utf8'))
  ok('.md wins over .markdown when both exist',
    bothSources.status === 200
    && bothSources.body.toString('utf8').includes('这是 .md 的内容')
    && !bothSources.body.toString('utf8').includes('这是 .markdown 的内容')
    && bothMeta.source.size === (await stat(join(chapterDir, '双源.md'))).size,
    { status: bothSources.status, meta: bothMeta.source })

  /* ------------------------------------ exercise address anchors (N6b-2b) -- */
  // `article_pdf({ addresses })` writes `<stem>.addresses.json`; the document
  // route reads it only while rendering, and only while it still names this
  // exact Markdown. A stale, damaged or missing sidecar must not fail the page:
  // it renders without anchors, exactly like a product published before
  // addresses existed.
  const exercisePath = join(chapterDir, '习题.md')
  const exerciseSidecarPath = join(chapterDir, '习题.addresses.json')
  const exerciseMd = [
    '# 习题',
    '',
    '## 1. 第一题',
    '',
    '**题.** 求 $x$。',
    '',
    '## 2. 第二题',
    '',
    '**题.** 求 $y$。',
    '',
  ].join('\n')
  await writeFile(exercisePath, exerciseMd, 'utf8')

  /** Rewrite the sidecar against the current Markdown, optionally overriding fields. */
  async function writeExerciseSidecar(overrides = {}) {
    const info = await stat(exercisePath)
    const body = {
      format: 1,
      book: '书',
      code: 'c01',
      source: { size: info.size, mtimeMs: Math.round(info.mtimeMs) },
      items: [
        { headingIndex: 0, address: 'thm-exr-1' },
        { headingIndex: 1, address: 'thm-exr-2' },
      ],
      ...overrides,
    }
    await writeFile(exerciseSidecarPath, `${JSON.stringify(body, null, 2)}\n`, 'utf8')
  }

  /** Force a fresh render of 习题.md (the route otherwise serves its current .html). */
  async function renderExerciseDocument() {
    await rm(join(chapterDir, '习题.html'), { force: true })
    await rm(join(chapterDir, '习题.html.meta.json'), { force: true })
    return requestHtml({ name: '习题.md' })
  }

  await writeExerciseSidecar()
  const anchoredExercise = await renderExerciseDocument()
  const anchoredExerciseText = anchoredExercise.body.toString('utf8')
  ok('a ## exercise section gets an address anchor before its heading',
    anchoredExercise.status === 200
    && /<a id="addr-thm-exr-1"><\/a>\n<h2 id="1-第一题" data-pdfdesk-address="thm-exr-1">/u.test(anchoredExerciseText)
    && /<a id="addr-thm-exr-2"><\/a>\n<h2 id="2-第二题" data-pdfdesk-address="thm-exr-2">/u.test(anchoredExerciseText),
    { status: anchoredExercise.status })
  ok('the exercise heading keeps its original slug id next to the address',
    anchoredExerciseText.includes('<h2 id="1-第一题" data-pdfdesk-address="thm-exr-1">'))
  ok('an artifact page still builds its TOC from the headings',
    anchoredExerciseText.includes('<details class="pdfdesk-toc">')
    && anchoredExerciseText.includes('href="#1-第一题"')
    && anchoredExerciseText.includes('href="#2-第二题"')
    && !anchoredExerciseText.includes('href="#addr-thm-exr-1"'),
    anchoredExerciseText.slice(0, 600))
  const anchoredExerciseMeta = JSON.parse(await readFile(join(chapterDir, '习题.html.meta.json'), 'utf8'))
  ok('the anchored document is recorded as the current renderer',
    anchoredExerciseMeta.renderer === 9)

  await writeFile(exercisePath, `${exerciseMd}\n这一版没有对应地址。\n`, 'utf8')
  await delay(15)
  const staleExercise = await requestHtml({ name: '习题.md' })
  ok('editing the Markdown invalidates the sidecar and renders no anchors',
    staleExercise.status === 200
    && !staleExercise.body.toString('utf8').includes('addr-thm-exr-')
    && !staleExercise.body.toString('utf8').includes('data-pdfdesk-address='),
    { status: staleExercise.status })

  // N3: a product's own page names itself on every action button, so the act a
  // reader sends from it carries the stem the chat's 加载习题 row needs. The
  // stem is the Markdown file's own name without its extension.
  const boxExercisePath = join(chapterDir, '题节.md')
  const boxExerciseText = [
    '# 题节',
    '',
    '## 1. 第一题',
    '',
    '::: stmt',
    '求 $x$。',
    ':::',
    '',
  ].join('\n')
  await writeFile(boxExercisePath, boxExerciseText, 'utf8')
  const boxInfo = await stat(boxExercisePath)
  await writeFile(join(chapterDir, '题节.addresses.json'), `${JSON.stringify({
    format: 1,
    book: '书',
    code: 'c01',
    source: { size: boxInfo.size, mtimeMs: Math.round(boxInfo.mtimeMs) },
    items: [{ headingIndex: 0, address: 'thm-exr-1' }],
  }, null, 2)}\n`, 'utf8')
  const boxDocument = await requestHtml({ name: '题节.md' })
  const boxDocumentText = boxDocument.body.toString('utf8')
  const boxButtons = [...boxDocumentText.matchAll(/<button type="button" class="pdfdesk-act"([^>]*)>/gu)]
    .map(match => match[1])
  ok('every action button of an artifact page carries the product stem',
    boxDocument.status === 200 && boxButtons.length === 4
    && boxButtons.every(attrs => attrs.includes('data-pdfdesk-link="题节"'))
    && boxButtons.every(attrs => attrs.includes('data-pdfdesk-address="thm-exr-1"')),
    { status: boxDocument.status, buttons: boxButtons })
  ok('a product page with no addressed box draws no button, so no stem rides either',
    ![...first.body.toString('utf8').matchAll(/<button[^>]*data-pdfdesk-action/gu)].length)

  await writeExerciseSidecar()
  const restoredExercise = await renderExerciseDocument()
  ok('a matching sidecar brings the anchors back',
    restoredExercise.body.toString('utf8').includes('addr-thm-exr-1'))
  await utimes(exercisePath, new Date(), new Date(Date.now() + 5000))
  await delay(15)
  const movedExercise = await requestHtml({ name: '习题.md' })
  ok('an mtime-only change invalidates the sidecar too',
    movedExercise.status === 200
    && !movedExercise.body.toString('utf8').includes('addr-thm-exr-'),
    { status: movedExercise.status })

  const sidecarVariants = [
    ['a missing sidecar', async () => rm(exerciseSidecarPath, { force: true })],
    ['damaged JSON', async () => writeFile(exerciseSidecarPath, '{ this is not json', 'utf8')],
    ['an unknown format', async () => writeExerciseSidecar({ format: 2 })],
    ['another book', async () => writeExerciseSidecar({ book: '别的书' })],
    ['another chapter', async () => writeExerciseSidecar({ code: 'c02' })],
    ['a non-array items', async () => writeExerciseSidecar({ items: { 0: 'thm-exr-1' } })],
    ['no source identity', async () => writeExerciseSidecar({ source: undefined })],
    ['a source for another Markdown version', async () => writeExerciseSidecar({ source: { size: 1, mtimeMs: 1 } })],
  ]
  for (const [label, prepare] of sidecarVariants) {
    await prepare()
    const response = await renderExerciseDocument()
    const text = response.body.toString('utf8')
    ok(`${label} renders 200 without anchors`,
      response.status === 200 && text.includes('1. 第一题')
      && !text.includes('addr-thm-exr-') && !text.includes('data-pdfdesk-address='),
      { status: response.status })
  }

  await writeExerciseSidecar({
    items: [
      { headingIndex: -1, address: 'thm-exr-1' },
      { headingIndex: 0, address: 'bad address!' },
      { headingIndex: 0, address: 'thm-exr-1' },
      { headingIndex: 9, address: 'thm-exr-9' },
      { headingIndex: 1, address: 'thm-exr-2' },
      'not an object',
    ],
  })
  const partialExercise = await renderExerciseDocument()
  const partialText = partialExercise.body.toString('utf8')
  ok('bad sidecar entries are dropped one by one, not the whole map',
    partialExercise.status === 200
    && /<a id="addr-thm-exr-1"><\/a>\n<h2 id="1-第一题"/u.test(partialText)
    && /<a id="addr-thm-exr-2"><\/a>\n<h2 id="2-第二题"/u.test(partialText)
    && !partialText.includes('addr-thm-exr-9') && !partialText.includes('addr-bad'),
    { status: partialExercise.status })

  await writeExerciseSidecar()
  const exercisePrintRoute = createChapterRoutes({
    config: { artifactDir },
    options: {},
    catalog: async () => catalog,
    activeLibrary: async () => library,
    mutationBody: async () => ({ book: '书', code: 'c01', name: '习题.md' }),
  }).find(route => route.path === '/pdfdesk/print-page')
  const exercisePrintResponse = responseStub()
  await exercisePrintRoute.handler({ method: 'POST' }, exercisePrintResponse, new URL('http://127.0.0.1/pdfdesk/print-page'))
  const exercisePrinted = JSON.parse(exercisePrintResponse.body)
  ok('print-page never applies exercise address anchors',
    exercisePrintResponse.status === 200 && exercisePrinted.html.includes('1. 第一题')
    && !exercisePrinted.html.includes('addr-thm-exr-')
    && !exercisePrinted.html.includes('data-pdfdesk-address'),
    { status: exercisePrintResponse.status })
  ok('print-page never ships the bridge script',
    (exercisePrinted.html.match(/<script>/gu) ?? []).length === 1
    && !exercisePrinted.html.includes('pdfdesk:open-address'),
    { scripts: (exercisePrinted.html.match(/<script>/gu) ?? []).length })

  /* ------------------------------------------------------------- user files -- */
  const handmade = await requestHtml({ name: '手工.html' })
  ok('a .html without a sidecar is served untouched',
    handmade.status === 200 && handmade.body.toString('utf8').includes('用户自己的页面')
    && !handmade.body.toString('utf8').includes('pdfdesk:open-address'))
  ok('the route never writes a sidecar for a user file',
    !existsSync(join(chapterDir, '手工.html.meta.json')))

  const shadowed = await requestHtml({ name: '同名.md' })
  ok('a hand-written .html wins over its same-stem Markdown',
    shadowed.status === 200 && shadowed.body.toString('utf8').includes('用户内容不可覆盖')
    && !shadowed.body.toString('utf8').includes('不应盖掉'))
  ok('the shadowing user file gets no sidecar', !existsSync(join(chapterDir, '同名.html.meta.json')))

  /* ---------------------------------------------------------------- fences -- */
  const missing = await requestHtml({ name: '没有.md' })
  ok('a name with neither format answers 404', missing.status === 404
    && JSON.parse(missing.body).error.code === 'not-found', missing.body)
  const unknownChapter = await requestHtml({ book: '书', code: 'c99', name: '笔记.md' })
  ok('an unknown chapter answers 404', unknownChapter.status === 404
    && JSON.parse(unknownChapter.body).error.code === 'unknown-chapter')
  const unknownBook = await requestHtml({ book: '没这本书', code: 'c01', name: '笔记.md' })
  ok('an unknown book answers 404', unknownBook.status === 404
    && JSON.parse(unknownBook.body).error.code === 'unknown-chapter')
  const traversal = await requestHtml({ name: '../笔记.md' })
  ok('a path traversal in the name answers 400', traversal.status === 400
    && JSON.parse(traversal.body).error.code === 'bad-name')
  const otherExtension = await requestHtml({ name: '笔记.txt' })
  ok('a non-document extension answers 400', otherExtension.status === 400
    && JSON.parse(otherExtension.body).error.code === 'bad-name')
  const post = await requestHtml({ name: '笔记.md' }, 'POST')
  ok('only GET is accepted', post.status === 405)

  const preview = await readArtifact(library, book, chapter, '笔记.html')
  ok('the text preview still reads an .html with its own kind',
    preview.ok === true && preview.kind === 'html' && preview.text.includes('第二版内容'))

  /* ----------------------------------------------------- full read / print -- */
  const longLines = ['# 长笔记', '']
  while (Buffer.byteLength(longLines.join('\n'), 'utf8') < 620 * 1024) {
    longLines.push('这一段是长文内容，用来验证打印页不会在 512KB 处截断。'.repeat(3))
  }
  longLines.push('', '末尾标记-长文-OK', '')
  await writeFile(join(chapterDir, '长笔记.md'), longLines.join('\n'), 'utf8')

  const truncated = await readArtifact(library, book, chapter, '长笔记.md')
  ok('the preview still truncates a long note at 512 KiB',
    truncated.ok === true && truncated.truncated === true
    && Buffer.byteLength(truncated.text, 'utf8') <= MAX_TEXT_BYTES)

  const full = await readArtifactText(library, book, chapter, '长笔记.md')
  ok('readArtifactText reads a note above 512 KiB whole',
    full.ok === true && full.truncated === false && full.size > 512 * 1024
    && full.text.includes('末尾标记-长文-OK'))

  const printRoutes = createChapterRoutes({
    config: { artifactDir },
    options: {},
    catalog: async () => catalog,
    activeLibrary: async () => library,
    mutationBody: async () => ({ book: '书', code: 'c01', name: '长笔记.md' }),
  })
  const printRoute = printRoutes.find(route => route.path === '/pdfdesk/print-page')
  const printResponse = responseStub()
  await printRoute.handler({ method: 'POST' }, printResponse, new URL('http://127.0.0.1/pdfdesk/print-page'))
  const printed = JSON.parse(printResponse.body)
  ok('print-page renders a note above 512 KiB completely',
    printResponse.status === 200 && printed.html.includes('末尾标记-长文-OK'),
    { status: printResponse.status, bytes: typeof printResponse.body === 'string' ? printResponse.body.length : 0 })

  /* ---------------------------------------------------------------- limits -- */
  await writeFile(join(chapterDir, '超大.md'), Buffer.alloc(MAX_ARTIFACT_BYTES + 1, 97))
  const tooLargeMarkdown = await requestHtml({ name: '超大.md' })
  ok('a Markdown above 16 MiB answers 413 too-large',
    tooLargeMarkdown.status === 413
    && JSON.parse(tooLargeMarkdown.body).error.code === 'too-large', tooLargeMarkdown.body)
  ok('an oversized source writes no document', !existsSync(join(chapterDir, '超大.html')))

  await writeFile(join(chapterDir, '大页面.html'), Buffer.alloc(MAX_ARTIFACT_BYTES + 1, 65))
  const tooLargeDocument = await requestHtml({ name: '大页面.html' })
  ok('a .html above 16 MiB answers 413 too-large',
    tooLargeDocument.status === 413
    && JSON.parse(tooLargeDocument.body).error.code === 'too-large')
  ok('readArtifactText refuses an oversized file instead of buffering it',
    (await readArtifactText(library, book, chapter, '超大.md')).reason === 'too-large')

  /* --------------------------------------------------------------- orphan -- */
  await writeFile(join(chapterDir, '孤立.md'), '# 孤立\n\n孤立内容仍然可读\n', 'utf8')
  const orphanFirst = await requestHtml({ name: '孤立.md' })
  await rm(join(chapterDir, '孤立.md'))
  const orphanAgain = await requestHtml({ name: '孤立.html' })
  ok('a generated document survives the deletion of its Markdown',
    orphanFirst.status === 200 && orphanAgain.status === 200
    && orphanAgain.body.toString('utf8').includes('孤立内容仍然可读'))

  /* --------------------------------------------------------------- backup -- */
  const backupLibraryDir = join(work, '备份库')
  const backupArtifactDir = join(backupLibraryDir, '产物')
  const backupChapterDir = join(backupArtifactDir, '书', 'c01')
  await mkdir(backupChapterDir, { recursive: true })
  await writeFile(join(backupChapterDir, '文档.md'), '# 文档\n')
  await writeFile(join(backupChapterDir, '文档.html'), '<!doctype html><p>文档</p>')
  await writeFile(join(backupChapterDir, '文档.html.meta.json'), '{"format":1}\n')
  await writeFile(join(backupChapterDir, '图.png'), 'png')
  await writeFile(join(backupChapterDir, '源.tex'), 'tex')
  const staging = join(work, '备份')
  await collectBackup({
    dataDir: join(work, 'data'),
    dshHome: join(work, 'dsh'),
    libraries: [{ id: 'lib-html', name: 'HTML 库', libraryDir: backupLibraryDir, artifactDir: backupArtifactDir }],
    include: { sessions: false, workspace: false, pluginState: false, libraryData: true },
    root: staging,
  })
  ok('backup carries a top-level .html',
    existsSync(join(staging, 'libraries', 'lib-html', '产物', '书', 'c01', '文档.html')))
  ok('backup carries the .html.meta.json sidecar',
    existsSync(join(staging, 'libraries', 'lib-html', '产物', '书', 'c01', '文档.html.meta.json')))
  ok('backup still skips images and TeX',
    !existsSync(join(staging, 'libraries', 'lib-html', '产物', '书', 'c01', '图.png'))
    && !existsSync(join(staging, 'libraries', 'lib-html', '产物', '书', 'c01', '源.tex')))
  const restored = destinationOf('libraries/lib-html/产物/书/c01/文档.html', {
    dataDir: join(work, 'data'),
    dshHome: join(work, 'dsh'),
    libraryRoots: { 'lib-html': join(work, '新库') },
  })
  ok('a packaged .html maps back under the library root',
    restored === join(work, '新库', '产物', '书', 'c01', '文档.html'))

  /* ---------------------------------------------------------------- trace -- */
  const traceRoot = join(work, '追溯库')
  const traced = await traceAndRecord({
    libraryDir: traceRoot,
    book: '书',
    code: 'c03',
    sessionIds: ['s-html'],
    files: [{ name: '成果.html' }],
    records: {},
    readSession: async () => ({
      events: [{
        type: 'tool/call',
        seq: 1,
        time: 1000,
        data: { name: 'pwsh', arguments: JSON.stringify({ command: 'render 成果.html' }) },
      }],
    }),
    titleOf: async () => '[书 c03] 提取',
  })
  const tracedRows = await readProducts(traceRoot, '书', 'c03')
  ok('trace-products recognises a .html mention',
    traced.traced === 1 && tracedRows.products['成果']?.sessionId === 's-html', { traced, products: tracedRows.products })

  /* --------------------------------------------------------- product fusion -- */
  const folded = adaptDirectoryFiles('书', 'c06', [
    { name: '笔记.md', mtime: 1000 },
    { name: '笔记.html', mtime: 2000 },
    { name: '笔记.html.meta.json' },
  ])
  ok('a generated document folds into its Markdown product and the sidecar is ignored',
    folded['笔记'] !== undefined
    && folded['笔记'].files.map(file => file.kind).join(',') === 'md,html', folded['笔记']?.files)
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ARTIFACT HTML FAILED (${failures})`)
  process.exit(1)
}
console.log('artifact html ok')
