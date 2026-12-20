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
import { createArtifactRoutes, renderArtifactHtml } from '../src/host/routes/artifacts.js'
import { createChapterRoutes } from '../src/host/routes/chapter.js'
import { writeChapterQuiz } from '../src/host/exercise-quiz.js'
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

  /** The body the next mutated request carries; the artifact routes read no mutating body of their own. */
  let postBody = {}
  const pdfCalls = []
  const routeOptions = {
    htmlToPdf: async html => {
      pdfCalls.push(html)
      return Buffer.from('%PDF-1.4 fixture')
    },
  }
  const routes = createArtifactRoutes({
    config: library,
    options: routeOptions,
    catalog: async () => catalog,
    chapterFromQuery: async url => {
      const match = resolveChapter(catalog, url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
      if (match.ok) return match
      return { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
    },
    activeLibrary: async () => library,
    mutationBody: async () => postBody,
  })
  const htmlRoute = routes.find(route => route.path === '/pdfdesk/artifact-html')
  const scaffoldRoute = routes.find(route => route.path === '/pdfdesk/artifact-scaffold')
  const pdfRoute = routes.find(route => route.path === '/pdfdesk/artifact-pdf')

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

  /** Drive the break-down write route with one body. */
  async function requestScaffold(body, request = { method: 'POST', headers: {} }) {
    postBody = body
    const response = responseStub()
    await scaffoldRoute.handler(request, response, new URL('http://127.0.0.1/pdfdesk/artifact-scaffold'))
    return response
  }

  /** Drive the exercise PDF export route; its body and method are all it reads before rendering. */
  async function requestPdf(fields, method = 'POST') {
    postBody = { book: '书', code: 'c01', ...fields }
    const response = responseStub()
    await pdfRoute.handler({ method, headers: {} }, response, new URL('http://127.0.0.1/pdfdesk/artifact-pdf'))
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
    (first.body.toString('utf8').match(/<script>/gu) ?? []).length === 3
    && first.body.toString('utf8').includes("'pdfdesk:open-address'")
    && first.body.toString('utf8').includes("'pdfdesk:focus-address'")
    && first.body.toString('utf8').includes("'pdfdesk-inner-scroll'"))

  const metaPath = join(chapterDir, '笔记.html.meta.json')
  const firstMeta = JSON.parse(await readFile(metaPath, 'utf8'))
  const noteInfo = await stat(join(chapterDir, '笔记.md'))
  ok('the sidecar records the format, renderer version and render time',
  firstMeta.format === 1 && firstMeta.renderer === 35 && typeof firstMeta.generatedAt === 'number')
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
  // served as-is (the Markdown did not move at all here). Version 22 is the
  // renderer before the 2026-12-17 legacy-exercise split, so this also pins
  // the deliberate bump that re-renders every old exercise document on open;
  // the same branch covers any earlier renderer (e.g. 4).
  const legacyMd = join(chapterDir, '旧版.md')
  await writeFile(legacyMd, '# 旧版\n\n新版渲染器生成的内容。\n', 'utf8')
  const legacyInfo = await stat(legacyMd)
  await writeFile(join(chapterDir, '旧版.html'), '<!doctype html><title>旧版页面</title><p>旧版渲染器留下的页面</p>', 'utf8')
  await writeFile(join(chapterDir, '旧版.html.meta.json'), `${JSON.stringify({
    format: 1,
    source: { size: legacyInfo.size, mtimeMs: Math.round(legacyInfo.mtimeMs) },
    renderer: 22,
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
  upgradedMeta.renderer === 35 && upgradedMeta.generatedAt > 1,
    { meta: upgradedMeta })
  ok('the re-rendered document ships the current scripts',
    (upgraded.body.toString('utf8').match(/<script>/gu) ?? []).length === 3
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
  ok('a ## exercise section becomes a bank question with its legacy address anchor',
    anchoredExercise.status === 200
    && /<article class="bank-question" id="addr-thm-exr-1" data-pdfdesk-address="thm-exr-1"/u.test(anchoredExerciseText)
    && /<article class="bank-question" id="addr-thm-exr-2" data-pdfdesk-address="thm-exr-2"/u.test(anchoredExerciseText),
    { status: anchoredExercise.status })
  ok('the old #addr fragment is routed to the bank question instead of a hidden anchor',
    anchoredExerciseText.includes("location.hash.indexOf('#addr-') === 0")
    && anchoredExerciseText.includes("window.location.hash.slice(6)")
    && anchoredExerciseText.includes('function focusAddress(address)'))
  // Exercise products now use the bank's question index; ordinary long-form
  // artifacts keep the old streaming heading TOC (covered by the note tests).
  ok('an exercise artifact uses the bank shell: star-map home plus a persistent question index',
    anchoredExerciseText.includes('data-bank-root')
    && anchoredExerciseText.includes('data-view="home"')
    && anchoredExerciseText.includes('class="bank-toc"')
    && anchoredExerciseText.includes('class="bank-toc-list"')
    && anchoredExerciseText.includes('data-bank-jump="0"')
    && anchoredExerciseText.includes('data-bank-jump="1"'),
    anchoredExerciseText.slice(0, 600))
  const anchoredExerciseMeta = JSON.parse(await readFile(join(chapterDir, '习题.html.meta.json'), 'utf8'))
  ok('the anchored document is recorded as the current renderer',
  anchoredExerciseMeta.renderer === 35 && anchoredExerciseMeta.catalog !== null)
  const exportedExercise = await renderArtifactHtml(library, book, chapter, ['习题.md'], { print: 'all' })
  ok('the Host export renderer builds the static, script-free print page for an exercise bank',
    exportedExercise.ok === true && exportedExercise.kind === 'bank'
    && exportedExercise.html.includes('data-print="all"') && exportedExercise.html.includes('data-bank-question="1"')
    && !exportedExercise.html.includes('function printAll()'), exportedExercise)
  let pdfResult = await requestPdf({ name: '习题.md' }, 'GET')
  ok('the artifact PDF export route is POST only', pdfResult.status === 405, pdfResult.json)
  pdfResult = await requestPdf({ name: '坏名字.txt' })
  ok('the artifact PDF export route refuses a name that is not an artifact source',
    pdfResult.status === 400 && JSON.parse(pdfResult.body).error.code === 'bad-name', pdfResult.body)
  pdfResult = await requestPdf({ name: '笔记.md' })
  ok('the artifact PDF export route refuses an ordinary Markdown product before launching a browser',
    pdfResult.status === 422 && JSON.parse(pdfResult.body).error.code === 'not-exercises', pdfResult.body)
  pdfResult = await requestPdf({ book: 'missing', name: '习题.md' })
  ok('the artifact PDF export route reports an unknown chapter before rendering',
    pdfResult.status === 404 && JSON.parse(pdfResult.body).error.code === 'unknown-chapter', pdfResult.body)

  // 2026-12-20 H24: canonical 章级「章节习题」按节页没有 产物/*.md 文件名，导出
  // 请求携带该页的 canonical 节 id；Host 读同一份 index.json 现场生成静态打印页。
  await writeChapterQuiz({
    library, book: '书', code: 'c01',
    index: {
      format: 1, version: 1, kind: 'chapter-exercise-index', book: '书', code: 'c01',
      source: { sha256: 'fixture' },
      groups: [{ sectionId: 's-1.1', label: '习题一', order: 0, number: '1.1', title: '测试节', addresses: ['thm-exr-1'] }],
      questions: [{ address: 'thm-exr-1', sectionId: 's-1.1', position: 0, number: '1', page: 1, statement: '证明 $1+1=2$。' }],
      answers: { 'thm-exr-1': { body: '由皮亚诺公理直接得到。', updatedAt: '2026-12-20T00:00:00.000Z', origin: 'canonical' } },
      orphanAnswers: {}, meta: {}, scaffolds: {},
      legacy: { products: [], unmapped: [], warnings: [] },
      generatedAt: '2026-12-20T00:00:00.000Z',
    },
  })
  pdfCalls.length = 0
  const canonicalPdf = await requestPdf({ name: '__textbook-exercises__', section: 's-1.1' })
  const canonicalHtml = pdfCalls[0] ?? ''
  ok('the artifact PDF export route accepts the canonical chapter-exercise section id and returns a PDF',
    canonicalPdf.status === 200 && pdfCalls.length === 1
    && canonicalPdf.headers['content-type'] === 'application/pdf'
    && Buffer.isBuffer(canonicalPdf.body) && canonicalPdf.body.toString('latin1').startsWith('%PDF-'), canonicalPdf.body)
  ok('the canonical section export renders that section as a static all-question print page',
    canonicalHtml.includes('data-print="all"') && canonicalHtml.includes('data-print-tab="all"')
    && canonicalHtml.includes('证明') && canonicalHtml.includes('由皮亚诺公理直接得到。')
    && !canonicalHtml.includes('function printAll()') && !canonicalHtml.includes('data-bank-export-pdf-result')
    && !canonicalHtml.includes('class="bank-atlas-back"'))
  ok('the canonical section download is named after the book, chapter and exercise group',
    decodeURIComponent(String(canonicalPdf.headers['content-disposition']).split("filename*=UTF-8''")[1]) === '书 第一章 习题一.pdf',
    canonicalPdf.headers['content-disposition'])
  pdfResult = await requestPdf({ name: '__textbook-exercises__' })
  ok('a canonical export without a section id is refused before a browser starts',
    pdfResult.status === 400 && JSON.parse(pdfResult.body).error.code === 'bad-section' && pdfCalls.length === 1, pdfResult.body)
  pdfResult = await requestPdf({ name: '__textbook-exercises__', section: 'missing' })
  ok('a canonical export names only a section of this chapter',
    pdfResult.status === 404 && JSON.parse(pdfResult.body).error.code === 'unknown-exercise-section' && pdfCalls.length === 1, pdfResult.body)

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
  ok('the bank page embeds its product stem for every act it posts',
    boxDocument.status === 200
    && boxDocumentText.includes('"pageStem":"题节"')
    && boxDocumentText.includes("link: String(data.pageStem || '')")
    && /<article class="bank-question" id="addr-thm-exr-1" data-pdfdesk-address="thm-exr-1"/u.test(boxDocumentText),
    { status: boxDocument.status })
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
    && partialText.includes('id="addr-thm-exr-1" data-pdfdesk-address="thm-exr-1"')
    && partialText.includes('id="addr-thm-exr-2" data-pdfdesk-address="thm-exr-2"')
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

  /* ------------------- address fallback without a sidecar (片 F) ----- */
  // 2026-12-14: a product published before `<stem>.addresses.json` existed has
  // no address map, so its `::: stmt` boxes get no address and the page draws
  // none of the three 拆分题目 buttons. When the page's `##` sections and the
  // chapter source's `exr` records line up one-to-one, the renderer pairs them
  // by position. A count mismatch pairs nothing — a wrong address is worse than
  // no button — and a sidecar always wins over the fallback.
  const sourceRoot = join(work, '库', '.pdfdesk', 'source', '书')

  /** Write one chapter source record carrying `count` exercise rows. */
  async function writeChapterSource(code, count) {
    await mkdir(sourceRoot, { recursive: true })
    await writeFile(join(sourceRoot, `${code}.json`), `${JSON.stringify({
      format: 1,
      version: 1,
      parserVersion: 5,
      book: '书',
      code,
      provider: 'text',
      pdf: null,
      quality: { chars: 2000, pageCount: 2, provider: 'text', labelLoss: false, warnings: [] },
      sections: [],
      theorems: Array.from({ length: count }, (unused, index) => ({
        id: `thm-exr-${index + 1}`,
        kind: 'exr',
        number: String(index + 1),
        title: '',
        page: index + 1,
        statement: `第 ${index + 1} 题`,
      })),
      proofs: [],
      figures: [],
      tables: [],
      updatedAt: Date.now(),
    }, null, 2)}\n`, 'utf8')
  }

  /** Write one product of `headings` exercise sections, each holding a `stmt` box. */
  async function writeExerciseProduct(dir, name, headings) {
    const lines = [`# ${name.replace(/\.md$/u, '')}`, '']
    for (let index = 0; index < headings; index += 1) {
      lines.push(`## ${index + 1}. 第 ${index + 1} 节`, '', '::: stmt', `求第 ${index + 1} 题。`, ':::', '')
    }
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, name), lines.join('\n'), 'utf8')
  }

  /** The addresses the bank put on its question articles, in document order. */
  function headingAddresses(text) {
    return [...text.matchAll(/<article class="bank-question" id="addr-[^"]+" data-pdfdesk-address="([^"]+)"/gu)].map(match => match[1])
  }
  /** The embedded bank payload (questions + galaxy pages). */
  function bankDataOf(text) {
    const match = /<script type="application\/json" id="bank-data">([\s\S]*?)<\/script>/u.exec(text)
    return match === null ? null : JSON.parse(match[1])
  }

  await writeChapterSource('c01', 3)
  await writeExerciseProduct(chapterDir, '无侧车.md', 3)
  const fallbackDocument = await requestHtml({ name: '无侧车.md' })
  const fallbackText = fallbackDocument.body.toString('utf8')
  ok('a product with no address sidecar is paired with the chapter exr records by position',
    fallbackDocument.status === 200
    && headingAddresses(fallbackText).join(',') === 'thm-exr-1,thm-exr-2,thm-exr-3',
    { status: fallbackDocument.status, addresses: headingAddresses(fallbackText) })
  ok('the fallback gives every addressed question its 解答 / 同逻辑 / 按逻辑 / 自动 tabs',
    fallbackDocument.status === 200
    && (fallbackText.match(/data-bank-tab="same"/gu) ?? []).length === 3
    && (fallbackText.match(/data-bank-tab="steps"/gu) ?? []).length === 3
    && (fallbackText.match(/data-bank-tab="auto"/gu) ?? []).length === 3
    && fallbackText.includes('"pageStem":"无侧车"')
    && bankDataOf(fallbackText)?.questions.map(question => question.title).join(',')
      === '1. 第 1 节,2. 第 2 节,3. 第 3 节',
    { status: fallbackDocument.status })

  // A count mismatch is not a pairing: the page groups its sections differently
  // from the chapter's exercise list (or an OCR parse repeats an exercise), so
  // position means nothing and the page stays as it was published.
  const c02Dir = join(artifactDir, '书', 'c02')
  await writeChapterSource('c02', 2)
  await writeExerciseProduct(c02Dir, '三节两题.md', 3)
  const mismatchedDocument = await requestHtml({ book: '书', code: 'c02', name: '三节两题.md' })
  const mismatchedText = mismatchedDocument.body.toString('utf8')
  ok('three ## sections against two exr records pair nothing at all',
    mismatchedDocument.status === 200 && mismatchedText.includes('第 1 节')
    && headingAddresses(mismatchedText).length === 0
    && !mismatchedText.includes('data-pdfdesk-address=')
    && !mismatchedText.includes('scaffold-same'),
    { status: mismatchedDocument.status, addresses: headingAddresses(mismatchedText) })
  await writeExerciseProduct(c02Dir, '两节两题.md', 2)
  const matchedDocument = await requestHtml({ book: '书', code: 'c02', name: '两节两题.md' })
  ok('the same chapter pairs a product whose section count does match',
    matchedDocument.status === 200
    && headingAddresses(matchedDocument.body.toString('utf8')).join(',') === 'thm-exr-1,thm-exr-2',
    { status: matchedDocument.status })

  // A sidecar that names this exact Markdown is the page's own map: it wins over
  // the positional fallback, and a fresh render of the same input is byte for
  // byte what it was before the fallback existed.
  await writeExerciseProduct(chapterDir, '有侧车.md', 3)
  const anchoredPath = join(chapterDir, '有侧车.md')
  const anchoredInfo = await stat(anchoredPath)
  await writeFile(join(chapterDir, '有侧车.addresses.json'), `${JSON.stringify({
    format: 1,
    book: '书',
    code: 'c01',
    source: { size: anchoredInfo.size, mtimeMs: Math.round(anchoredInfo.mtimeMs) },
    items: [
      { headingIndex: 0, address: 'thm-exr-3' },
      { headingIndex: 1, address: 'thm-exr-2' },
      { headingIndex: 2, address: 'thm-exr-1' },
    ],
  }, null, 2)}\n`, 'utf8')
  const reRender = async () => {
    await rm(join(chapterDir, '有侧车.html'), { force: true })
    await rm(join(chapterDir, '有侧车.html.meta.json'), { force: true })
    return requestHtml({ name: '有侧车.md' })
  }
  const sidecarFirst = await reRender()
  const sidecarText = sidecarFirst.body.toString('utf8')
  ok('a matching sidecar still decides every heading address',
    sidecarFirst.status === 200
    && headingAddresses(sidecarText).join(',') === 'thm-exr-3,thm-exr-2,thm-exr-1',
    { status: sidecarFirst.status, addresses: headingAddresses(sidecarText) })
  ok('the fallback never runs while a sidecar names this Markdown',
    sidecarText.includes('data-bank-root')
    && headingAddresses(sidecarText).join(',') === 'thm-exr-3,thm-exr-2,thm-exr-1'
    && sidecarText.indexOf('id="addr-thm-exr-3"') < sidecarText.indexOf('id="addr-thm-exr-2"'))
  const sidecarSecond = await reRender()
  ok('a sidecar product renders the same bytes twice, exactly as before 片 F',
    sidecarSecond.status === 200 && sidecarSecond.body.equals(sidecarFirst.body))

  /* --------- label → group fallback without a sidecar (2026-12-14, T-132) -- */
  // A model told `解答习题一` writes the product directly with `article_pdf`
  // and may omit `addresses`, so the page has no `.addresses.json`. The stem's
  // 习题 label picks the source group; the `##` count must equal that group's
  // problem count. The same group boundary that puts three problems on §2's
  // first page must keep them in 习题一 (c17: 1–4 on p6, 5–7 on p7).
  await writeFile(join(sourceRoot, 'c02.json'), `${JSON.stringify({
    format: 1,
    version: 1,
    parserVersion: 5,
    book: '书',
    code: 'c02',
    provider: 'text',
    pdf: null,
    quality: { chars: 2000, pageCount: 30, provider: 'text', labelLoss: false, warnings: [] },
    sections: [
      { id: 's-1', number: '1', title: '甲', page: 1, order: 0 },
      { id: 's-2', number: '2', title: '乙', page: 8, order: 1 },
    ],
    theorems: [
      ...[1, 2, 3, 4, 5].map(n => ({
        id: `thm-exr-${n}`,
        kind: 'exr',
        number: String(n),
        title: '',
        page: n <= 3 ? 6 : 8,
        statement: `第 ${n} 题`,
      })),
      { id: 'thm-exr-1-s2', kind: 'exr', number: '1', title: '', page: 20, statement: '第二节第 1 题' },
    ],
    proofs: [],
    figures: [],
    tables: [],
    updatedAt: Date.now(),
  }, null, 2)}\n`, 'utf8')
  await writeExerciseProduct(c02Dir, '习题一 解答.md', 5)
  const labelledDocument = await requestHtml({ book: '书', code: 'c02', name: '习题一 解答.md' })
  const labelledText = labelledDocument.body.toString('utf8')
  ok('a sidecar-less product named 习题一 pairs with that group by its stem label',
    labelledDocument.status === 200
    && headingAddresses(labelledText).join(',') === 'thm-exr-1,thm-exr-2,thm-exr-3,thm-exr-4,thm-exr-5',
    { status: labelledDocument.status, addresses: headingAddresses(labelledText) })
  ok('that page draws the three 拆解 mode tabs on every stated problem',
    (labelledText.match(/data-bank-tab="same"/gu) ?? []).length === 5
    && (labelledText.match(/data-bank-tab="steps"/gu) ?? []).length === 5
    && (labelledText.match(/data-bank-tab="auto"/gu) ?? []).length === 5
    && labelledText.includes('"pageStem":"习题一 解答"'),
    headingAddresses(labelledText))
  await writeExerciseProduct(c02Dir, '习题二 解答.md', 1)
  const secondGroupDocument = await requestHtml({ book: '书', code: 'c02', name: '习题二 解答.md' })
  ok('a different 习题 label picks that label\'s group, not the first one',
    secondGroupDocument.status === 200
    && headingAddresses(secondGroupDocument.body.toString('utf8')).join(',') === 'thm-exr-1-s2',
    headingAddresses(secondGroupDocument.body.toString('utf8')))
  await writeExerciseProduct(c02Dir, '习题一 对不上.md', 3)
  const wrongCountDocument = await requestHtml({ book: '书', code: 'c02', name: '习题一 对不上.md' })
  ok('a stem that names 习题一 with a different heading count pairs nothing',
    wrongCountDocument.status === 200
    && headingAddresses(wrongCountDocument.body.toString('utf8')).length === 0
    && !wrongCountDocument.body.toString('utf8').includes('scaffold-same'),
    headingAddresses(wrongCountDocument.body.toString('utf8')))
  // A homework answer written from an attachment has no chapter addresses.
  // With complete stmt/prf boxes it gets the new exercise-bank skin and, since
  // H52, a statement-derived local `hw-…` address: the three 拆解 tabs and
  // 「问 AI 这道题」 work on that local target, while 生成解答 / 在笔记中查看 stay
  // hidden because neither has a real chapter target here.
  const homeworkName = '作业13 习题十三 解答.md'
  const homeworkMarkdown = [
    '# 作业十三 解答',
    '',
    '## 1. 不完全 Gamma 函数',
    '',
    '::: stmt',
    '★★★★★ 求渐近展开式。',
    ':::',
    '',
    '::: prf',
    '利用分部积分。',
    ':::',
    '',
    '## 2. 积分正弦',
    '',
    '::: stmt',
    '★★★★☆ 求渐近展开式。',
    ':::',
    '',
    '::: prf',
    '化为指数积分。',
    ':::',
    '',
  ].join('\n')
  await writeFile(join(c02Dir, homeworkName), homeworkMarkdown, 'utf8')
  const homeworkDocument = await requestHtml({ book: '书', code: 'c02', name: homeworkName })
  const homeworkText = homeworkDocument.body.toString('utf8')
  const homeworkMarkup = homeworkText.slice(0, homeworkText.indexOf('<script type="application/json" id="bank-data">'))
  const homeworkAddresses = headingAddresses(homeworkText)
  const homeworkData = bankDataOf(homeworkText)
  const homeworkTabs = ['same', 'steps', 'auto'].map(tab => (homeworkMarkup.match(new RegExp(`data-bank-tab="${tab}"`, 'gu')) ?? []).length)
  ok('an address-less homework answer gets stable hw-… addresses, the three 拆解 tabs and 问 AI, not solve/open-note',
    homeworkDocument.status === 200
    && homeworkMarkup.includes('data-bank-root')
    && (homeworkMarkup.match(/data-bank-planet=/gu) ?? []).length === 2
    && (homeworkMarkup.match(/class="bank-question"/gu) ?? []).length === 2
    && homeworkAddresses.length === 2
    && homeworkAddresses.every(address => /^hw-[0-9a-f]{16}$/u.test(address))
    && new Set(homeworkAddresses).size === 2
    && homeworkTabs.join(',') === '2,2,2'
    && (homeworkMarkup.match(/data-bank-ask-ai/gu) ?? []).length === 2
    && (homeworkMarkup.match(/data-bank-request-scaffold=/gu) ?? []).length === 6
    && !homeworkMarkup.includes('data-bank-generate-answer')
    && !homeworkMarkup.includes('data-bank-open-note')
    && homeworkMarkup.includes('data-bank-export-pdf')
    && homeworkData?.homework === true
    && homeworkData.questions.every(question => /^hw-[0-9a-f]{16}$/u.test(question.address)),
    { status: homeworkDocument.status, addresses: homeworkAddresses, tabs: homeworkTabs })
  await writeFile(join(c02Dir, '作业13 习题十三 解答.homework.json'), `${JSON.stringify({
    format: 1,
    book: '书',
    code: 'c02',
    items: [{
      address: homeworkAddresses[0],
      mode: 'same',
      steps: [{ title: '同逻辑第一步', statement: 'HOMEWORK_SAME_STATEMENT', proof: 'HOMEWORK_SAME_PROOF' }],
      updatedAt: '2026-12-21T00:00:00.000Z',
    }],
  }, null, 2)}\n`, 'utf8')
  const withHomeworkScaffold = await requestHtml({ book: '书', code: 'c02', name: homeworkName })
  const withHomeworkText = withHomeworkScaffold.body.toString('utf8')
  ok('the homework sidecar invalidates the HTML cache and renders its break-down under the hw-… address',
    withHomeworkScaffold.status === 200 && withHomeworkText !== homeworkText
    && withHomeworkText.includes('HOMEWORK_SAME_STATEMENT')
    && withHomeworkText.includes('HOMEWORK_SAME_PROOF')
    && withHomeworkText.includes('data-bank-regenerate-scaffold="same"')
    && bankDataOf(withHomeworkText)?.questions[0]?.same === true
    && bankDataOf(withHomeworkText)?.questions[1]?.same === false,
    { status: withHomeworkScaffold.status })
  const labelledScaffold = await requestScaffold({
    book: '书', code: 'c02', name: '习题一 解答.md', address: 'thm-exr-5', mode: 'steps',
    steps: [{ title: '5.1 先算辅助题', statement: '先证辅助命题。', proof: '辅助证明。' }],
  })
  ok('a 拆解 write stores against the inferred anchor of a sidecar-less page',
    labelledScaffold.status === 200
    && JSON.parse(labelledScaffold.body).headingIndex === 4
    && JSON.parse(labelledScaffold.body).address === 'thm-exr-5', labelledScaffold.body)
  const withScaffold = await requestHtml({ book: '书', code: 'c02', name: '习题一 解答.md' })
  ok('the stored break-down renders on the sidecar-less page',
    withScaffold.status === 200
    && withScaffold.body.toString('utf8').includes('data-bank-panel="steps"')
    && withScaffold.body.toString('utf8').includes('data-bank-existing="true"')
    && withScaffold.body.toString('utf8').includes('5.1 先算辅助题'))

  /* -------------------------------------------- 拆解 sub-problems (S4) ----- */
  // `POST /pdfdesk/artifact-scaffold` stores one 拆解 answer for one `##`
  // exercise section beside that product's Markdown. The page reads it only
  // while rendering, and its identity rides in the document sidecar, so a
  // rewritten break-down re-renders the cached document on the next request.
  const mountName = '挂载.md'
  const mountPath = join(chapterDir, mountName)
  const mountMd = [
    '# 挂载',
    '',
    '## 3.1 最小二乘',
    '',
    '::: stmt',
    '求 $x$ 使 $\\|Ax-b\\|$ 最小。',
    ':::',
    '',
    '::: prf',
    '由正规方程得。',
    ':::',
    '',
    '## 3.2 投影',
    '',
    '::: stmt',
    '求投影矩阵。',
    ':::',
    '',
  ].join('\n')
  await writeFile(mountPath, mountMd, 'utf8')
  const mountInfo = await stat(mountPath)
  await writeFile(join(chapterDir, '挂载.addresses.json'), `${JSON.stringify({
    format: 1,
    book: '书',
    code: 'c01',
    source: { size: mountInfo.size, mtimeMs: Math.round(mountInfo.mtimeMs) },
    items: [
      { headingIndex: 0, address: 'thm-exr-3.1' },
      { headingIndex: 1, address: 'thm-exr-3.2' },
    ],
  }, null, 2)}\n`, 'utf8')
  const scaffoldPath = join(chapterDir, '挂载.scaffold.json')
  const twoSteps = [
    { title: '3.1.1 先证更弱的命题', statement: '弱命题的题干。', proof: '弱命题的证明。' },
    { title: '3.1.2 回到原题', statement: '原题随之成立。', proof: '' },
  ]

  const firstScaffold = await requestScaffold({
    book: '书', code: 'c01', name: mountName, address: 'thm-exr-3.1', mode: 'same', steps: twoSteps,
  })
  const firstScaffoldBody = JSON.parse(firstScaffold.body)
  const storedScaffold = JSON.parse(await readFile(scaffoldPath, 'utf8'))
  ok('the break-down write answers the mapped heading and the address it was given',
    firstScaffold.status === 200 && firstScaffoldBody.ok === true
    && firstScaffoldBody.headingIndex === 0 && firstScaffoldBody.address === 'thm-exr-3.1'
    && firstScaffoldBody.mode === 'same', firstScaffold.body)
  ok('the sidecar names the product, the current Markdown version and one entry',
    storedScaffold.format === 1 && storedScaffold.book === '书' && storedScaffold.code === 'c01'
    && storedScaffold.source.size === mountInfo.size
    && storedScaffold.source.mtimeMs === Math.round(mountInfo.mtimeMs)
    && storedScaffold.items.length === 1 && storedScaffold.items[0].headingIndex === 0
    && storedScaffold.items[0].mode === 'same' && storedScaffold.items[0].steps.length === 2,
    storedScaffold)

  const mounted = await requestHtml({ name: mountName })
  const mountedText = mounted.body.toString('utf8')
  const mountMeta = JSON.parse(await readFile(join(chapterDir, '挂载.html.meta.json'), 'utf8'))
  ok('the document renders the stored break-down in its own 同逻辑 panel',
    mounted.status === 200 && mountedText.includes('data-bank-panel="same"')
    && mountedText.includes('data-bank-existing="true"')
    && mountedText.includes('3.1.1 先证更弱的命题')
    && mountedText.includes('弱命题的证明。'), { status: mounted.status })
  ok('the break-down panel sits after the question answer and before the next question',
    mountedText.indexOf('由正规方程得。') < mountedText.indexOf('3.1.1 先证更弱的命题')
    && mountedText.indexOf('3.1.1 先证更弱的命题') < mountedText.indexOf('id="addr-thm-exr-3.2"'))
  ok('stored break-down marks its 同逻辑 tab present and keeps the product stem in the bank payload',
    mountedText.includes('data-bank-tab="same" data-bank-present="true"')
    && mountedText.includes('"pageStem":"挂载"')
    && mountedText.includes("postAct('scaffold-' + tab, question, question.actText || question.title || '')"))
  ok('a break-down request carries the section statement as its act text',
    bankDataOf(mountedText)?.questions.find(question => question.address === 'thm-exr-3.1')?.actText
      === '求 $x$ 使 $\\|Ax-b\\|$ 最小。')
  ok('the document sidecar records the break-down identity',
    mountMeta.scaffold !== null
    && mountMeta.scaffold.size === (await stat(scaffoldPath)).size
    && mountMeta.scaffold.mtimeMs === Math.round((await stat(scaffoldPath)).mtimeMs),
    mountMeta.scaffold)

  // T-123: writing another mode adds a second card for the same section; the
  // cached document must be rendered again even though the Markdown did not move.
  await delay(15)
  const rewritten = await requestScaffold({
    book: '书', code: 'c01', name: mountName, address: 'thm-exr-3.1', mode: 'steps',
    steps: [{ title: '3.1.1 换按逻辑拆', statement: '按逻辑的第一步。', proof: '' }],
  })
  const rewrittenSidecar = JSON.parse(await readFile(scaffoldPath, 'utf8'))
  ok('another mode on the same exercise is appended instead of overwriting the first',
    rewritten.status === 200 && rewrittenSidecar.items.length === 2
    && rewrittenSidecar.items.map(entry => entry.mode).join(',') === 'same,steps'
    && rewrittenSidecar.items[0].steps.length === 2
    && rewrittenSidecar.items[1].steps.length === 1,
    rewrittenSidecar.items)
  const remounted = await requestHtml({ name: mountName })
  const remountedText = remounted.body.toString('utf8')
  ok('only the break-down changing is enough to re-render the cached document',
    remounted.status === 200 && remountedText.includes('先证更弱的命题')
    && remountedText.includes('3.1.1 换按逻辑拆')
    && (remountedText.match(/data-bank-panel="(?:same|steps|auto)"[^>]*data-bank-existing="true"/gu) ?? []).length === 2
    && (remountedText.match(/data-bank-sig="[0-9a-f]{8}"/gu) ?? []).length === 2,
    { status: remounted.status })
  ok('both break-down pages of one section sit together before the next question',
    remountedText.indexOf('3.1.1 先证更弱的命题')
      < remountedText.indexOf('3.1.1 换按逻辑拆')
    && remountedText.indexOf('3.1.1 换按逻辑拆') < remountedText.indexOf('id="addr-thm-exr-3.2"'))

  // Re-拆解 the same mode: only that mode's card is replaced; 同逻辑 keeps its words.
  await delay(15)
  const rewrittenAgain = await requestScaffold({
    book: '书', code: 'c01', name: mountName, address: 'thm-exr-3.1', mode: 'steps',
    steps: [{ title: '3.1.1 按逻辑第二版', statement: '按逻辑重写。', proof: '' }],
  })
  const rewrittenAgainSidecar = JSON.parse(await readFile(scaffoldPath, 'utf8'))
  ok('re-拆解 the same mode replaces only that mode\'s card',
    rewrittenAgain.status === 200 && rewrittenAgainSidecar.items.length === 2
    && rewrittenAgainSidecar.items.map(entry => entry.mode).join(',') === 'same,steps'
    && rewrittenAgainSidecar.items[0].steps.length === 2
    && rewrittenAgainSidecar.items[1].steps.length === 1
    && rewrittenAgainSidecar.items[1].steps[0].title === '3.1.1 按逻辑第二版'
    && rewrittenAgainSidecar.items[0].steps[0].title === '3.1.1 先证更弱的命题',
    rewrittenAgainSidecar.items)
  const afterModeRewrite = await requestHtml({ name: mountName })
  const afterModeRewriteText = afterModeRewrite.body.toString('utf8')
  ok('the rewritten mode changes while the other mode stays on the page',
    afterModeRewrite.status === 200 && afterModeRewriteText.includes('3.1.1 按逻辑第二版')
    && afterModeRewriteText.includes('3.1.1 先证更弱的命题')
    && !afterModeRewriteText.includes('3.1.1 换按逻辑拆'),
    { status: afterModeRewrite.status })

  const secondScaffold = await requestScaffold({
    book: '书', code: 'c01', name: mountName, address: 'thm-exr-3.2', mode: 'auto',
    steps: [{ title: '3.2.1 投影到列空间', statement: '先算 $A^\\top A$。', proof: '' }],
  })
  const mergedSidecar = JSON.parse(await readFile(scaffoldPath, 'utf8'))
  ok('a second section is appended and the first section\'s two entries are kept',
    secondScaffold.status === 200
    && mergedSidecar.items.map(entry => entry.headingIndex).join(',') === '0,0,1'
    && mergedSidecar.items.map(entry => entry.mode).join(',') === 'same,steps,auto',
    mergedSidecar.items)
  await delay(15)
  const doubled = await requestHtml({ name: mountName })
  const doubledText = doubled.body.toString('utf8')
  ok('each section renders its own break-down, with both modes of the first section',
    (doubledText.match(/data-bank-panel="(?:same|steps|auto)"[^>]*data-bank-existing="true"/gu) ?? []).length === 3
    && doubledText.includes('3.1.1 先证更弱的命题') && doubledText.includes('3.1.1 按逻辑第二版')
    && doubledText.includes('3.2.1 投影到列空间')
    && doubledText.includes('data-bank-tab="auto" data-bank-present="true"')
    && doubledText.indexOf('3.1.1 按逻辑第二版') < doubledText.indexOf('id="addr-thm-exr-3.2"')
    && doubledText.indexOf('id="addr-thm-exr-3.2"') < doubledText.indexOf('3.2.1 投影到列空间'),
    { status: doubled.status })

  await rm(scaffoldPath, { force: true })
  await delay(15)
  const cleared = await requestHtml({ name: mountName })
  const clearedMeta = JSON.parse(await readFile(join(chapterDir, '挂载.html.meta.json'), 'utf8'))
  ok('deleting the sidecar drops the region on the next request',
    cleared.status === 200 && !/data-bank-sig="[0-9a-f]{8}"/u.test(cleared.body.toString('utf8')))
  ok('a missing sidecar is recorded as null', clearedMeta.scaffold === null, clearedMeta.scaffold)

  const badName = await requestScaffold({
    book: '书', code: 'c01', name: '挂载.txt', address: 'thm-exr-3.1', mode: 'same', steps: twoSteps,
  })
  ok('a non-Markdown name answers 400 bad-name',
    badName.status === 400 && JSON.parse(badName.body).error.code === 'bad-name', badName.body)
  const unknownChapterName = await requestScaffold({
    book: '书', code: 'c99', name: mountName, address: 'thm-exr-3.1', mode: 'same', steps: twoSteps,
  })
  ok('an unknown chapter answers 404 unknown-chapter',
    unknownChapterName.status === 404 && JSON.parse(unknownChapterName.body).error.code === 'unknown-chapter')
  const unknownAddress = await requestScaffold({
    book: '书', code: 'c01', name: mountName, address: 'thm-exr-9', mode: 'same', steps: twoSteps,
  })
  ok('an address the sidecar does not name answers 400 unknown-address',
    unknownAddress.status === 400 && JSON.parse(unknownAddress.body).error.code === 'unknown-address',
    unknownAddress.body)
  const invalidBodies = [
    ['an unknown mode', { mode: 'mixed', steps: twoSteps }],
    ['an empty step list', { mode: 'same', steps: [] }],
    ['more than six steps', { mode: 'same', steps: Array.from({ length: 7 }, () => ({ title: '', statement: '题干。', proof: '' })) }],
    ['a step without a statement', { mode: 'same', steps: [{ title: '3.1.1', statement: '   ', proof: '' }] }],
    ['a title over 200 characters', { mode: 'same', steps: [{ title: '长'.repeat(201), statement: '题干。', proof: '' }] }],
    ['a statement over 4000 characters', { mode: 'same', steps: [{ title: '', statement: '长'.repeat(4001), proof: '' }] }],
  ]
  for (const [label, fields] of invalidBodies) {
    const response = await requestScaffold({ book: '书', code: 'c01', name: mountName, address: 'thm-exr-3.1', ...fields })
    ok(`${label} answers 400 invalid-steps`,
      response.status === 400 && JSON.parse(response.body).error.code === 'invalid-steps',
      { status: response.status, body: response.body })
  }
  ok('a refused write leaves the sidecar absent', !existsSync(scaffoldPath))

  const crossOrigin = await requestScaffold(
    { book: '书', code: 'c01', name: mountName, address: 'thm-exr-3.1', mode: 'same', steps: twoSteps },
    { method: 'POST', headers: { origin: 'http://evil.example', host: '127.0.0.1:1234' } },
  )
  ok('a cross-origin write answers 403 cross-origin',
    crossOrigin.status === 403 && JSON.parse(crossOrigin.body).error.code === 'cross-origin')
  const wrongMethod = await requestScaffold(
    { book: '书', code: 'c01', name: mountName, address: 'thm-exr-3.1', mode: 'same', steps: twoSteps },
    { method: 'GET' },
  )
  ok('only POST is accepted', wrongMethod.status === 405)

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
  await writeFile(join(backupChapterDir, '文档.addresses.json'), '{"format":1}\n')
  await writeFile(join(backupChapterDir, '文档.scaffold.json'), '{"format":1}\n')
  await writeFile(join(backupChapterDir, '文档.catalog.json'), '{"format":1}\n')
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
  ok('backup carries the exercise address, break-down and bank-catalog sidecars',
    existsSync(join(staging, 'libraries', 'lib-html', '产物', '书', 'c01', '文档.addresses.json'))
    && existsSync(join(staging, 'libraries', 'lib-html', '产物', '书', 'c01', '文档.scaffold.json'))
    && existsSync(join(staging, 'libraries', 'lib-html', '产物', '书', 'c01', '文档.catalog.json')))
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
