/**
 * 片 B: the chapter textbook-exercise route and its HTML cache (2026-12-19).
 *
 *   node test/chapter-exercise-route.test.mjs
 *
 * A real temporary library + A's synthetic chapter text, through the real
 * `createNoteRoutes` handler. The assertions pin:
 *   - GET /pdfdesk/chapter-exercises answers a self-contained HTML document
 *     with the note page's no-store / no-network headers (gate on and off; the
 *     page itself is always renderable, only the entry is gated on the client);
 *   - the first render lands `chapter.html` + `bank.meta.json` beside A's
 *     `index.json` and writes nothing else; a second read is a cache hit;
 *   - the cache invalidates on indexHash (a new answer / a changed source) and
 *     on the renderer version and theme; the old answer is preserved by address;
 *   - a tampered HTML file is never trusted; a failing render keeps the old pair;
 *   - concurrent reads of one chapter render once (the service's chapter lock);
 *   - the debug index route returns the canonical index; unknown/bad requests
 *     answer 404/400/405; the route never mutates the notebook, source or 产物/.
 *
 * @module dsh-pdf-workbench/test/chapter-exercise-route
 */
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'

import { resolveChapter } from '../src/host/artifacts.js'
import { buildSourceRecord } from '../src/host/chapter-source.js'
import { chapterTextPath } from '../src/host/chapter-text.js'
import { createExtensionRegistry } from '../src/host/extensions.js'
import { chapterQuizHash, chapterQuizPath, readChapterQuiz } from '../src/host/exercise-quiz.js'
import { serializeSolutionsSidecar } from '../src/host/exercise-page.js'
import {
  CHAPTER_BANK_META_NAME,
  createChapterExerciseService,
  parseChapterBankMeta,
} from '../src/host/chapter-exercise-service.js'
import { renderChapterExerciseHtml } from '../src/host/chapter-exercise-bank.js'
import { CHAPTER_BANK_RENDERER_VERSION } from '../src/host/chapter-exercise-bank.js'
import { mutationBody as realMutationBody } from '../src/host/routes/context.js'
import { createNoteRoutes } from '../src/host/routes/notes.js'
import { renderArtifactHtml } from '../src/host/routes/artifacts.js'
import { homeworkAnchorsOf } from '../src/host/homework-scaffold.js'
import { notebookFile, writeNotebook } from '../src/host/stores/notebook.js'
import { sourceFile, writeSource } from '../src/host/stores/source.js'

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

/** Whether a path exists. */
async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/** A response object the note route helpers can write to. */
function fakeResponse() {
  const response = {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers) {
      response.statusCode = status
      response.headers = headers
    },
    end(body) {
      response.raw = body
      response.writableEnded = true
      const text = Buffer.isBuffer(body) ? body.toString('utf8') : typeof body === 'string' ? body : ''
      response.bytes = Buffer.isBuffer(body) ? body : Buffer.from(text, 'utf8')
      response.text = text
    },
  }
  return response
}

/** Write a text file, creating its folder. */
async function put(path, text) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text, 'utf8')
}

/* ------------------------------------------------------------- fixture -- */
const CHAPTER_TEXT = [
  '## 第 1 页',
  '',
  '## 2.1 环与理想',
  '',
  '定义 1.1 设 $A$ 是一个环，这里写一些足够长的描述性文字用于通过文本质量阈值。',
  '',
  '习题',
  '',
  '1. 证明 $1+1=2$。这是第一题足够长的题干文字，用来满足质量阈值。',
  '2. 证明 $2+2=4$。',
  '3. 证明 $3+3=6$。',
  '',
  '## 第 2 页',
  '',
  '## 2.2 商域',
  '',
  '定义 2.1 设 $F$ 是一个域，这里再写一段足够长的说明文字来通过阈值检查。',
  '',
  '习题',
  '',
  '1. 证明一个域是它自身的商域，并补充一些文字。',
  '2. 证明 $\\mathbb{Q}$ 是素域。',
  '',
  '## 第 3 页',
  '',
  '## 2.3 多项式环',
  '',
  '定义 3.1 设 $R$ 是一个环，补充一些描述文字确保这一页的字数足够。',
  '',
  '习题',
  '',
  '1. 证明 $R[x]$ 是环。',
].join('\n')

const BOOK = 'book1'
const CODE = 'c01'
const LEGACY_STEM = '一本书 第二章 习题一 解答'
const LEGACY_BODY = '验证稿的合成解答：由定义展开即可。'
const SOLVED_BODY = '新写回的合成解答：由 $\\frac{a}{b}$ 与 $1+1=2$ 立得。'
const CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'"

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-chapter-exercise-route-'))
try {
  const libraryDir = join(work, 'lib')
  const dataDir = join(work, 'data')
  const fragmentDir = join(libraryDir, '分片')
  const artifactDir = join(libraryDir, '产物')
  const bookDir = join(fragmentDir, BOOK)
  await put(join(bookDir, `${BOOK}_${CODE}_p1-3.pdf`), '%PDF-1.4 synthetic')
  const catalog = {
    books: [{
      id: BOOK,
      dir: BOOK,
      title: '一本书',
      chapters: [{ code: CODE, title: '第二章', file: `${BOOK}_${CODE}_p1-3`, from: 1, to: 3 }],
    }],
  }
  const library = { id: 'lib', name: '测试库', libraryDir, fragmentDir, artifactDir }

  // A usable chapter text + a fresh stored source: readNotePreviewSource picks
  // the text layer and reuses the stored record, exactly like the note page.
  const textPath = chapterTextPath(libraryDir, BOOK, CODE)
  await put(textPath, CHAPTER_TEXT)
  const built = buildSourceRecord({ book: BOOK, code: CODE, text: CHAPTER_TEXT, provider: 'text', quality: 'ok', pdf: null })
  built.updatedAt = Date.now() + 5000
  await writeSource(library, BOOK, CODE, built)
  await writeNotebook(library, BOOK, CODE, {
    format: 1, version: 1, book: BOOK, code: CODE, updatedAt: 1, cards: [], prune: [],
  })

  // One legacy md product anchored by `.addresses.json`: the first question's
  // old answer is merged by address (A's path) and must survive every rebuild.
  const legacyDir = join(artifactDir, BOOK, CODE)
  const legacyMdPath = join(legacyDir, `${LEGACY_STEM}.md`)
  const legacyMarkdown = ['## 第 1 题', '', '::: stmt', '合成题干。', ':::', '', '::: prf', LEGACY_BODY, ':::', ''].join('\n')
  await put(legacyMdPath, legacyMarkdown)
  const legacyInfo = await stat(legacyMdPath)
  await put(join(legacyDir, `${LEGACY_STEM}.addresses.json`), JSON.stringify({
    format: 1, book: BOOK, code: CODE,
    source: { size: legacyInfo.size, mtimeMs: Math.round(legacyInfo.mtimeMs) },
    items: [{ headingIndex: 0, address: 'thm-exr-1' }],
  }, null, 2))

  const notebookPath = notebookFile(library, BOOK, CODE)
  const sourcePath = sourceFile(library, BOOK, CODE)
  const notebookBefore = await readFile(notebookPath, 'utf8')
  const sourceBefore = await readFile(sourcePath, 'utf8')
  const legacyBefore = await readdir(legacyDir)
  const exercisesDir = join(libraryDir, '.pdfdesk', 'exercises', BOOK, CODE)
  const htmlPath = join(exercisesDir, 'chapter.html')
  const metaPath = join(exercisesDir, CHAPTER_BANK_META_NAME)

  let renders = 0
  const countingRender = async (index, options) => {
    renders += 1
    return renderChapterExerciseHtml(index, options)
  }

  /** Build one note-route harness with the counting chapter service unless overridden. */
  function makeHarness(options = {}) {
    const chapterExerciseService = options.chapterExerciseService ?? createChapterExerciseService({ render: countingRender })
    const context = {
      config: { dataDir, toolsDir: join(dataDir, 'tools') },
      options: { ...options, chapterExerciseService },
      catalog: async () => catalog,
      activeLibrary: async () => library,
      mutationBody: realMutationBody,
      chapterFromQuery: async url => {
        const match = resolveChapter(catalog, url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
        if (match.ok) return match
        return { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
      },
    }
    const routes = createNoteRoutes(context)
    const route = path => routes.find(item => item.path === path)
    return {
      routes,
      html: route('/pdfdesk/chapter-exercises'),
      index: route('/pdfdesk/chapter-exercises/index'),
    }
  }

  /** One route call with a fake request/response. */
  async function call(route, query, method = 'GET') {
    const response = fakeResponse()
    const url = new URL(`http://127.0.0.1${route.path}${query}`)
    await route.handler({ method, headers: {}, socket: { remoteAddress: '127.0.0.1' } }, response, url)
    return response
  }
  const getHtml = (harness, query = `?book=${BOOK}&code=${CODE}`) => call(harness.html, query)
  const getIndex = (harness, query = `?book=${BOOK}&code=${CODE}`) => call(harness.index, query)
  /** The question article region of the HTML (`<article … data-textbook-question="addr" … </article>`). */
  function articleOf(html, address) {
    const at = html.indexOf(`data-textbook-question="${address}"`)
    if (at < 0) return ''
    const start = html.lastIndexOf('<article', at)
    const end = html.indexOf('</article>', at)
    return start < 0 || end < 0 ? '' : html.slice(start, end + '</article>'.length)
  }

  /* ---------------------------------------------------- first render -- */
  const harness = makeHarness()
  const first = await getHtml(harness)
  ok('GET chapter-exercises (gate off) answers 200 self-contained HTML',
    first.statusCode === 200 && first.text.startsWith('<!doctype html>')
    && first.text.includes('data-textbook-root') && first.text.includes('<html lang="zh" data-theme="light">'),
    { status: first.statusCode, start: first.text.slice(0, 80) })
  ok('the chapter HTML carries the note page\'s no-store / no-network headers',
    first.headers['content-type'] === 'text/html; charset=utf-8'
    && first.headers['cache-control'] === 'no-store'
    && first.headers['content-security-policy'] === CSP
    && first.headers['content-length'] === first.bytes.length,
    first.headers)
  ok('the chapter page is only the approved galaxy overview: 3 galaxy links, no retired section/question DOM or statements',
    (first.text.match(/class="cx-galaxy"/gu) ?? []).length === 3
    && (first.text.match(/class="cx-shortcut"/gu) ?? []).length === 3
    && !first.text.includes('class="tb-view') && !first.text.includes('class="tb-planet"')
    && !first.text.includes('data-textbook-question=') && !first.text.includes('证明 $1+1=2$'),
    { galaxies: (first.text.match(/class="cx-galaxy"/gu) ?? []).length })
  ok('the route wrote the canonical index, overview and one section-cache folder under .pdfdesk/exercises',
    JSON.stringify((await readdir(exercisesDir)).sort()) === '["bank.meta.json","chapter.html","index.json","sections"]'
    && JSON.stringify((await readdir(join(exercisesDir, 'sections'))).sort()) === '["section-01.html","section-02.html","section-03.html"]'
    && await exists(chapterQuizPath(library, BOOK, CODE)),
    await readdir(exercisesDir))
  const meta1 = parseChapterBankMeta(await readFile(metaPath, 'utf8'))
  const storedIndex1 = await readChapterQuiz({ library, book: BOOK, code: CODE })
  const html1 = await readFile(htmlPath, 'utf8')
  const firstGroup = storedIndex1.groups[0]
  const firstSection = await getHtml(harness, `?book=${BOOK}&code=${CODE}&section=${encodeURIComponent(firstGroup.sectionId)}`)
  const sectionText1 = firstSection.text
  const presentInSection = () => (sectionText1.match(/data-bank-planet="[^"]*" data-solved="true"/gu) ?? []).length
  const sectionQuery = `?book=${BOOK}&code=${CODE}&section=${encodeURIComponent(firstGroup.sectionId)}`
  const solvedPlanets = text => (text.match(/data-bank-planet="[^"]*" data-solved="true"/gu) ?? []).length
  ok('clicking the first galaxy link serves the mature old-bank homepage for that section, not a tb-section/tb-question page',
    firstSection.statusCode === 200 && sectionText1.includes('data-bank-root') && sectionText1.includes('class="bank-home"')
    && sectionText1.includes('class="bank-title"') && sectionText1.includes(firstGroup.label)
    && !sectionText1.includes('class="tb-section"') && !sectionText1.includes('class="tb-question"')
    && sectionText1.includes('href="?book=' + BOOK) && sectionText1.includes('class="bank-atlas-back"'),
    { status: firstSection.statusCode, group: firstGroup.label })
  ok('the generated old homepage carries the section source questions/legacy answer by canonical address',
    (sectionText1.match(/data-bank-planet="/gu) ?? []).length === firstGroup.addresses.length
    && sectionText1.includes(LEGACY_BODY) && presentInSection() === 1
    && sectionText1.includes('data-bank-ask-ai') && sectionText1.includes('data-bank-generate-answer'),
    { planets: (sectionText1.match(/data-bank-planet="/gu) ?? []).length, solved: presentInSection() })
  ok('bank.meta.json records format/renderer/indexHash/htmlHash/theme/renderKey/generatedAt',
    meta1 !== null && meta1.format === 1 && meta1.renderer === CHAPTER_BANK_RENDERER_VERSION && meta1.theme === 'light'
    && /^[0-9a-f]{64}$/u.test(meta1.indexHash) && /^[0-9a-f]{64}$/u.test(meta1.htmlHash)
    && /^[0-9a-f]{64}$/u.test(meta1.renderKey) && meta1.generatedAt !== '',
    meta1)
  ok('the index hash in the meta is A\'s content hash of the stored index',
    storedIndex1 !== null && meta1 !== null && meta1.indexHash === chapterQuizHash(storedIndex1)
    && meta1.htmlHash === (await import('node:crypto')).createHash('sha256').update(html1, 'utf8').digest('hex'),
    { meta: meta1?.indexHash, index: storedIndex1 === null ? null : chapterQuizHash(storedIndex1) })
  ok('the cached chapter.html is byte-identical to the response', html1 === first.text)

  /* ------------------------------------------------------- cache hit -- */
  const beforeRenderCount = renders
  const second = await getHtml(harness)
  ok('a second read with the same index/renderer/theme is a cache hit (no re-render, same bytes)',
    renders === beforeRenderCount && second.statusCode === 200 && second.text === first.text,
    { renders: renders - beforeRenderCount })
  ok('the cache hit re-validates the HTML hash and leaves the meta untouched',
    meta1 !== null && JSON.stringify(parseChapterBankMeta(await readFile(metaPath, 'utf8'))) === JSON.stringify(meta1))

  /* ----------------------------------------------------------- theme -- */
  const dark = await getHtml(harness, `?book=${BOOK}&code=${CODE}&theme=dark`)
  const metaDark = parseChapterBankMeta(await readFile(metaPath, 'utf8'))
  ok('?theme=dark renders the dark page and records the theme in the meta',
    dark.statusCode === 200 && dark.text.includes('<html lang="zh" data-theme="dark">')
    && metaDark !== null && metaDark.theme === 'dark' && renders === beforeRenderCount + 1,
    { theme: metaDark?.theme, renders: renders - beforeRenderCount })
  const darkAgain = await getHtml(harness, `?book=${BOOK}&code=${CODE}&theme=dark`)
  ok('the dark page is cached on its own theme key', darkAgain.text === dark.text && renders === beforeRenderCount + 1)
  const darkSection = await getHtml(harness, `${sectionQuery}&theme=dark`)
  ok('?theme=dark also stamps the cached section homepage, so clicking a galaxy stays dark',
    darkSection.statusCode === 200 && darkSection.text.includes('<html lang="zh" data-theme="dark">')
    && darkSection.text.includes('data-bank-root') && darkSection.text.includes('theme=dark&amp;reset=1')
    && renders === beforeRenderCount + 1,
    { status: darkSection.statusCode, start: darkSection.text.slice(0, 100), renders: renders - beforeRenderCount })
  const lightAgain = await getHtml(harness)
  ok('switching back to light rebuilds the light page and leaves it cached',
    lightAgain.text === first.text && renders === beforeRenderCount + 2
    && parseChapterBankMeta(await readFile(metaPath, 'utf8'))?.theme === 'light',
    { renders: renders - beforeRenderCount })

  /* ------------------------------------------- new answer → new hash -- */
  await put(join(legacyDir, `${LEGACY_STEM}.solutions.json`), serializeSolutionsSidecar({
    book: BOOK, code: CODE, stem: LEGACY_STEM,
    items: [{ address: 'thm-exr-2', body: SOLVED_BODY, updatedAt: '2026-12-19T00:00:00.000Z' }],
  }))
  const afterAnswer = await getHtml(harness)
  const afterAnswerSection = await getHtml(harness, sectionQuery)
  const meta2 = parseChapterBankMeta(await readFile(metaPath, 'utf8'))
  const storedIndex2 = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('a new .solutions.json answer changes the index hash and invalidates the cached HTML',
    afterAnswer.statusCode === 200 && meta2 !== null && meta1 !== null
    && meta2.indexHash !== meta1.indexHash && renders === beforeRenderCount + 3,
    { before: meta1?.indexHash, after: meta2?.indexHash, renders: renders - beforeRenderCount })
  ok('the new answer is rendered in the rebuilt old-bank section; the old md answer is preserved by address',
    afterAnswerSection.statusCode === 200 && afterAnswerSection.text.includes('新写回的合成解答')
    && afterAnswerSection.text.includes(LEGACY_BODY) && solvedPlanets(afterAnswerSection.text) === 2
    && !afterAnswer.text.includes('新写回的合成解答') && !afterAnswer.text.includes('暂无解答'),
    { status: afterAnswerSection.statusCode, solved: solvedPlanets(afterAnswerSection.text) })
  ok('the stored index now holds both answers and is hash-consistent',
    storedIndex2 !== null && Object.keys(storedIndex2.answers).length === 2
    && storedIndex2.hash === chapterQuizHash(storedIndex2) && storedIndex2.hash === meta2?.indexHash
    && storedIndex2.answers['thm-exr-1']?.origin === 'md'
    && storedIndex2.answers['thm-exr-2']?.origin === 'solutions',
    storedIndex2 === null ? null : { answers: Object.keys(storedIndex2.answers), origins: Object.values(storedIndex2.answers).map(item => item.origin) })
  ok('the new answer write did not touch the source, notebook or the legacy product bytes',
    await readFile(legacyMdPath, 'utf8') === legacyMarkdown
    && await readFile(notebookPath, 'utf8') === notebookBefore
    && JSON.stringify((await readdir(legacyDir)).sort()) === JSON.stringify([...legacyBefore, `${LEGACY_STEM}.solutions.json`].sort()),
    await readdir(legacyDir))

  /* ---------------------------------------- changed source → new hash -- */
  const revisedText = CHAPTER_TEXT.replace('证明 $1+1=2$。这是', '证明 $1+1=2$（修订）。这是')
  await put(textPath, revisedText)
  const built2 = buildSourceRecord({ book: BOOK, code: CODE, text: revisedText, provider: 'text', quality: 'ok', pdf: null })
  built2.updatedAt = Date.now() + 5000
  await writeSource(library, BOOK, CODE, built2)
  const afterSource = await getHtml(harness)
  const afterSourceSection = await getHtml(harness, sectionQuery)
  const meta3 = parseChapterBankMeta(await readFile(metaPath, 'utf8'))
  ok('a changed chapter source changes the index hash and the rendered old-bank statement',
    afterSource.statusCode === 200 && meta3 !== null && meta3.indexHash !== meta2?.indexHash
    && !afterSource.text.includes('修订') && afterSourceSection.statusCode === 200
    && afterSourceSection.text.includes('修订') && afterSourceSection.text.includes(LEGACY_BODY)
    && solvedPlanets(afterSourceSection.text) === 2
    && renders === beforeRenderCount + 4,
    { before: meta2?.indexHash, after: meta3?.indexHash, renders: renders - beforeRenderCount })

  /* ----------------------------------------- renderer version change -- */
  let upgradedRenders = 0
  const upgraded = createChapterExerciseService({
    rendererVersion: CHAPTER_BANK_RENDERER_VERSION + 1,
    render: async (index, options) => {
      upgradedRenders += 1
      return `${await renderChapterExerciseHtml(index, options)}<!-- renderer-next -->`
    },
  })
  const upgradedHarness = makeHarness({ chapterExerciseService: upgraded })
  const version2 = await getHtml(upgradedHarness)
  const meta4 = parseChapterBankMeta(await readFile(metaPath, 'utf8'))
  ok('a new renderer version invalidates the page even with the same index and theme',
    version2.statusCode === 200 && upgradedRenders === 1
    && version2.text.includes('<!-- renderer-next -->') && meta4 !== null && meta4.renderer === CHAPTER_BANK_RENDERER_VERSION + 1,
    { upgradedRenders, meta: meta4 })
  const version2Again = await getHtml(upgradedHarness)
  ok('the version-2 page is then cached', version2Again.text === version2.text && upgradedRenders === 1)
  const downgraded = makeHarness()
  const version1 = await getHtml(downgraded)
  const meta5 = parseChapterBankMeta(await readFile(metaPath, 'utf8'))
  ok('the default renderer rebuilds over a newer-renderer cache and drops the marker',
    version1.statusCode === 200 && !version1.text.includes('renderer-next')
    && meta5 !== null && meta5.renderer === CHAPTER_BANK_RENDERER_VERSION,
    { meta: meta5 })
  // Pin the stored hash of the rebuilt file separately.
  const html5 = await readFile(htmlPath, 'utf8')
  ok('the rebuilt default page is stored with its own hash',
    meta5 !== null && version1.text === html5
    && meta5.htmlHash === (await import('node:crypto')).createHash('sha256').update(html5, 'utf8').digest('hex'))
  // Put the light v1 page back as the shared starting point for later cases.
  const reset = await getHtml(harness)
  const meta6 = parseChapterBankMeta(await readFile(metaPath, 'utf8'))

  /* --------------------------------------------------- tampered HTML -- */
  await writeFile(htmlPath, 'TAMPERED-BY-HAND', 'utf8')
  const afterTamper = await getHtml(harness)
  const meta7 = parseChapterBankMeta(await readFile(metaPath, 'utf8'))
  ok('a chapter.html that does not match bank.meta.json is rebuilt, never served',
    afterTamper.statusCode === 200 && afterTamper.text === reset.text
    && meta7 !== null && meta7.htmlHash === meta6?.htmlHash
    && await readFile(htmlPath, 'utf8') === reset.text
    && renders === beforeRenderCount + 6,
    { renders: renders - beforeRenderCount })

  /* ------------------------------------- failing render keeps old pair -- */
  const previousHtml = await readFile(htmlPath, 'utf8')
  const previousMetaText = await readFile(metaPath, 'utf8')
  const broken = createChapterExerciseService({
    rendererVersion: CHAPTER_BANK_RENDERER_VERSION + 7,
    render: async () => { throw new Error('render boom') },
    warn: () => {},
  })
  const brokenResponse = await getHtml(makeHarness({ chapterExerciseService: broken }))
  ok('a failing render answers 500 and leaves the previous cached pair intact',
    brokenResponse.statusCode === 500 && brokenResponse.text.includes('render boom')
    && await readFile(htmlPath, 'utf8') === previousHtml
    && await readFile(metaPath, 'utf8') === previousMetaText,
    { status: brokenResponse.statusCode, text: brokenResponse.text.slice(0, 120) })
  const afterBroken = await getHtml(harness)
  ok('the untouched pair still serves a cache hit after the failed render',
    afterBroken.statusCode === 200 && afterBroken.text === previousHtml && renders === beforeRenderCount + 6,
    { renders: renders - beforeRenderCount })

  /* --------------------------------------- concurrent reads render once -- */
  const slowRenders = { count: 0 }
  const slow = createChapterExerciseService({
    // A version no cached file has, so the two concurrent reads really race
    // the render/lock path instead of both being ordinary cache hits.
    rendererVersion: CHAPTER_BANK_RENDERER_VERSION + 3,
    render: async (index, options) => {
      slowRenders.count += 1
      await new Promise(resolve => setTimeout(resolve, 40))
      return renderChapterExerciseHtml(index, options)
    },
  })
  const concurrentHarness = makeHarness({ chapterExerciseService: slow })
  const [left, right] = await Promise.all([getHtml(concurrentHarness), getHtml(concurrentHarness)])
  ok('two concurrent reads of one chapter still render once and return the same cached HTML',
    left.statusCode === 200 && right.statusCode === 200 && left.text === right.text
    && slowRenders.count === 1,
    { renders: slowRenders.count })
  // Put the shared default-renderer page back for the gate and index cases.
  const restoredAfterConcurrent = await getHtml(harness)

  /* ------------------------------------------------- gate on: same page -- */
  const registry = createExtensionRegistry()
  registry.register({ id: 'math-figure', noteActions: [], pageActions: [] })
  const gateOnHarness = makeHarness({ extensions: registry })
  const gateOn = await getHtml(gateOnHarness)
  ok('the chapter route is always renderable; with math-figure registered it serves the same cached page',
    gateOn.statusCode === 200 && gateOn.text === restoredAfterConcurrent.text,
    { status: gateOn.statusCode, same: gateOn.text === restoredAfterConcurrent.text })

  /* --------------------------------------------------- debug index JSON -- */
  const debug = await getIndex(harness)
  const debugBody = JSON.parse(debug.text)
  ok('GET chapter-exercises/index returns the canonical index as JSON with no-store',
    debug.statusCode === 200 && debug.headers['cache-control'] === 'no-store'
    && debugBody.ok === true && debugBody.book === BOOK && debugBody.code === CODE
    && debugBody.index.questions.length === 6 && debugBody.index.hash === chapterQuizHash(debugBody.index)
    && debugBody.index.answers['thm-exr-2']?.body === SOLVED_BODY,
    { status: debug.statusCode, questions: debugBody?.index?.questions?.length })

  /* ------------------------------------------------------ refusals -- */
  const unknown = await getHtml(harness, '?book=nope&code=c99')
  ok('an unknown chapter answers 404 with the shared error envelope',
    unknown.statusCode === 404 && JSON.parse(unknown.text).error.code === 'unknown-chapter',
    { status: unknown.statusCode, text: unknown.text.slice(0, 120) })
  const missing = await getHtml(harness, '?book=&code=')
  ok('missing book/code answers 400', missing.statusCode === 400, { status: missing.statusCode, text: missing.text.slice(0, 120) })
  const unknownSection = await getHtml(harness, `?book=${BOOK}&code=${CODE}&section=not-a-section`)
  ok('an unknown section id on the chapter route answers 404 and never renders an arbitrary page',
    unknownSection.statusCode === 404 && JSON.parse(unknownSection.text).error.code === 'unknown-exercise-section',
    { status: unknownSection.statusCode, text: unknownSection.text.slice(0, 120) })
  const wrongMethod = await call(harness.html, `?book=${BOOK}&code=${CODE}`, 'POST')
  const wrongIndexMethod = await call(harness.index, `?book=${BOOK}&code=${CODE}`, 'POST')
  ok('POST is refused with 405 on both routes; the debug route reflects the same 404',
    wrongMethod.statusCode === 405 && wrongIndexMethod.statusCode === 405
    && (await getIndex(harness, '?book=nope&code=c99')).statusCode === 404,
    { wrongMethod: wrongMethod.statusCode, wrongIndexMethod: wrongIndexMethod.statusCode })
  ok('the route writes no temporary files and never adds a 产物/ entry',
    JSON.stringify((await readdir(exercisesDir)).sort()) === '["bank.meta.json","chapter.html","index.json","sections"]'
    && JSON.stringify((await readdir(legacyDir)).sort()) === JSON.stringify([...legacyBefore, `${LEGACY_STEM}.solutions.json`].sort()),
    { exercises: await readdir(exercisesDir), legacy: await readdir(legacyDir) })

  /* --------------------------- canonical scaffold task + regenerate -- */
  let scaffoldReplyText = ''
  const scaffoldEvents = []
  let scaffoldSeq = 0
  const scaffoldAgent = {
    followup() {
      scaffoldEvents.push({ type: 'turn/start', seq: ++scaffoldSeq })
      const text = scaffoldReplyText
      setTimeout(() => {
        scaffoldEvents.push({ type: 'assistant/message', seq: ++scaffoldSeq, data: { message: { role: 'assistant', content: [{ type: 'text', text }] } } })
      }, 0)
    },
    whenIdle() { return new Promise(resolve => setTimeout(resolve, 15)) },
  }
  const scaffoldServices = {
    agents: { create: async () => ({ agent: scaffoldAgent, dispose() {} }) },
    query: { readSession: async () => ({ events: scaffoldEvents.map(event => ({ ...event })) }) },
    workspace: { archiveSession: async () => {} },
    agentOptions: () => ({}),
  }
  const scaffoldHarness = makeHarness({ sessionServices: () => scaffoldServices })
  const scaffoldRoute = scaffoldHarness.routes.find(route => route.path === '/pdfdesk/exercise-scaffold-task')
  const postScaffold = async body => {
    const response = fakeResponse()
    const request = Readable.from([Buffer.from(JSON.stringify(body), 'utf8')])
    request.method = 'POST'
    request.headers = { host: '127.0.0.1:53276' }
    request.socket = { remoteAddress: '127.0.0.1' }
    await scaffoldRoute.handler(request, response, new URL(`http://127.0.0.1${scaffoldRoute.path}`))
    return response
  }
  const waitScaffold = async taskId => {
    let state = null
    for (let i = 0; i < 120; i += 1) {
      const response = await call(scaffoldRoute, `?taskId=${encodeURIComponent(taskId)}`)
      state = JSON.parse(response.text)
      if (state.state === 'done' || state.state === 'failed') return state
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    return state
  }
  const scaffoldCard = (address, mode, steps) => ['```pdfdesk-card', JSON.stringify({ address, scaffold: { mode, steps } }), '```'].join('\n')
  const firstAddress = firstGroup.addresses[0]
  const scaffoldStart = {
    action: 'start', book: BOOK, code: CODE, name: '', address: firstAddress,
    mode: 'steps', prompt: '请按逻辑拆解这道题。', section: firstGroup.sectionId,
  }
  scaffoldReplyText = scaffoldCard(firstAddress, 'steps', [{ title: '第一步', statement: 'CANONICAL_BREAKDOWN_FIRST', proof: '由定义可得。' }])
  const startedFirst = await postScaffold(scaffoldStart)
  const startedFirstBody = JSON.parse(startedFirst.text)
  ok('a generated canonical chapter sheet can start a scaffold task without a legacy Markdown product',
    startedFirst.statusCode === 200 && startedFirstBody.ok === true && typeof startedFirstBody.taskId === 'string',
    { status: startedFirst.statusCode, body: startedFirstBody })
  const scaffoldFirst = await waitScaffold(startedFirstBody.taskId)
  const indexAfterScaffold = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('the background task writes its steps into the canonical index while preserving the section for reopen',
    scaffoldFirst.state === 'done' && scaffoldFirst.section === firstGroup.sectionId
    && indexAfterScaffold.scaffolds[firstAddress]?.steps?.origin === 'canonical'
    && indexAfterScaffold.scaffolds[firstAddress]?.steps?.steps?.[0]?.statement === 'CANONICAL_BREAKDOWN_FIRST'
    && typeof indexAfterScaffold.scaffolds[firstAddress]?.steps?.updatedAt === 'string',
    { task: scaffoldFirst, scaffold: indexAfterScaffold.scaffolds[firstAddress] })
  const afterScaffold = await getHtml(scaffoldHarness, `${sectionQuery}&theme=dark`)
  ok('the regenerated section renders the new steps plus a 重新生成 control and stays linked to its section',
    afterScaffold.statusCode === 200 && afterScaffold.text.includes('<html lang="zh" data-theme="dark">')
    && afterScaffold.text.includes('CANONICAL_BREAKDOWN_FIRST')
    && afterScaffold.text.includes('data-bank-regenerate-scaffold="steps"')
    && afterScaffold.text.includes('data-bank-idle-label="重新生成"')
    && JSON.parse(/<script type="application\/json" id="bank-data">([\s\S]*?)<\/script>/u.exec(afterScaffold.text)[1]).canonicalSectionId === firstGroup.sectionId,
    { status: afterScaffold.statusCode, hasSteps: afterScaffold.text.includes('CANONICAL_BREAKDOWN_FIRST') })

  // A tutorial sidecar can still be rewritten by other tools; a newer
  // canonical scaffold must win over that same mode instead of disappearing.
  await put(join(legacyDir, `${LEGACY_STEM}.scaffold.json`), JSON.stringify({
    format: 1, book: BOOK, code: CODE,
    source: { size: legacyInfo.size, mtimeMs: Math.round(legacyInfo.mtimeMs) },
    items: [{ headingIndex: 0, mode: 'steps', steps: [{ title: '旧稿步骤', statement: 'LEGACY_SCAFFOLD_SHOULD_NOT_WIN', proof: '旧稿。' }] }],
  }, null, 2))
  const afterLegacyScaffold = await getHtml(scaffoldHarness, `${sectionQuery}&theme=dark`)
  const indexAfterLegacy = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('a canonical scaffold overrides the legacy sidecar for its mode on the next index rebuild',
    afterLegacyScaffold.text.includes('CANONICAL_BREAKDOWN_FIRST')
    && !afterLegacyScaffold.text.includes('LEGACY_SCAFFOLD_SHOULD_NOT_WIN')
    && indexAfterLegacy.scaffolds[firstAddress]?.steps?.origin === 'canonical',
    { origin: indexAfterLegacy.scaffolds[firstAddress]?.steps?.origin })

  scaffoldReplyText = scaffoldCard(firstAddress, 'steps', [{ title: '新步骤', statement: 'CANONICAL_BREAKDOWN_REGENERATED', proof: '新的证明。' }])
  const regenerated = await postScaffold(scaffoldStart)
  const regeneratedBody = JSON.parse(regenerated.text)
  const scaffoldSecond = await waitScaffold(regeneratedBody.taskId)
  const afterRegenerate = await getHtml(scaffoldHarness, `${sectionQuery}&theme=dark`)
  const indexAfterRegenerate = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('a second scaffold request for the same mode replaces the old steps in place and renders them',
    regenerated.statusCode === 200 && regeneratedBody.taskId !== startedFirstBody.taskId
    && scaffoldSecond.state === 'done'
    && indexAfterRegenerate.scaffolds[firstAddress].steps.steps[0].statement === 'CANONICAL_BREAKDOWN_REGENERATED'
    && afterRegenerate.text.includes('CANONICAL_BREAKDOWN_REGENERATED')
    && !afterRegenerate.text.includes('CANONICAL_BREAKDOWN_FIRST'),
    { firstTask: startedFirstBody.taskId, secondTask: regeneratedBody.taskId, task: scaffoldSecond })
  ok('canonical scaffold writes leave the legacy product bytes untouched (no new 产物/ file was required)',
    await readFile(legacyMdPath, 'utf8') === legacyMarkdown
    && JSON.stringify((await readdir(legacyDir)).sort()) === JSON.stringify([...legacyBefore, `${LEGACY_STEM}.solutions.json`, `${LEGACY_STEM}.scaffold.json`].sort()),
    await readdir(legacyDir))
  scaffoldReplyText = scaffoldCard(firstAddress, 'same', [{ title: '同逻辑旧页步骤', statement: 'LEGACY_SAME_BREAKDOWN', proof: '同逻辑证明。' }])
  const legacyStarted = await postScaffold({
    action: 'start', book: BOOK, code: CODE, name: `${LEGACY_STEM}.md`, address: firstAddress,
    mode: 'same', prompt: '请按同逻辑拆解这道题。',
  })
  const legacyStartedBody = JSON.parse(legacyStarted.text)
  const legacyTask = await waitScaffold(legacyStartedBody.taskId)
  const legacySidecar = JSON.parse(await readFile(join(legacyDir, `${LEGACY_STEM}.scaffold.json`), 'utf8'))
  const indexAfterLegacyTask = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('a legacy artifact target still writes its .scaffold.json sidecar and syncs the canonical index',
    legacyStarted.statusCode === 200 && legacyTask.state === 'done' && legacyTask.section === ''
    && legacySidecar.items.some(item => item.mode === 'same' && item.steps[0].statement === 'LEGACY_SAME_BREAKDOWN')
    && indexAfterLegacyTask.scaffolds[firstAddress]?.same?.origin === 'canonical'
    && indexAfterLegacyTask.scaffolds[firstAddress]?.steps?.steps?.[0]?.statement === 'CANONICAL_BREAKDOWN_REGENERATED',
    { sidecar: legacySidecar.items?.map(item => item.mode), scaffold: indexAfterLegacyTask.scaffolds[firstAddress] })

  /* ------------------------- address-less homework scaffold (H52) ------- */
  const homeworkStem = '作业13 习题十三 解答'
  const homeworkMd = [
    '# 作业十三 解答',
    '',
    '## 1. 不完全 Gamma 函数',
    '',
    '::: stmt',
    'HOMEWORK_STATEMENT_ONE 求渐近展开式。',
    ':::',
    '',
    '::: prf',
    '利用分部积分。',
    ':::',
    '',
    '## 2. 积分正弦',
    '',
    '::: stmt',
    'HOMEWORK_STATEMENT_TWO 求 Fresnel 型积分。',
    ':::',
    '',
    '::: prf',
    '化为指数积分。',
    ':::',
    '',
  ].join('\n')
  const homeworkPath = join(legacyDir, `${homeworkStem}.md`)
  await put(homeworkPath, homeworkMd)
  const homeworkAnchors = homeworkAnchorsOf(homeworkMd)
  const homeworkAddress = homeworkAnchors[0].address
  const homeworkIndexBefore = await readChapterQuiz({ library, book: BOOK, code: CODE })
  const legacyScaffoldBefore = await readFile(join(legacyDir, `${LEGACY_STEM}.scaffold.json`), 'utf8')
  scaffoldReplyText = scaffoldCard(homeworkAddress, 'steps', [{
    title: '作业按逻辑第一步', statement: 'HOMEWORK_ROUTE_STEPS', proof: '由题干推出。',
  }])
  const homeworkStarted = await postScaffold({
    action: 'start', book: BOOK, code: CODE, name: `${homeworkStem}.md`, address: homeworkAddress,
    mode: 'steps', prompt: '请按逻辑拆解这道题。', homework: true,
  })
  const homeworkStartedBody = JSON.parse(homeworkStarted.text)
  ok('a scaffold start for an address-less homework question is accepted with homework:true',
    homeworkStarted.statusCode === 200 && homeworkStartedBody.ok === true
    && typeof homeworkStartedBody.taskId === 'string',
    { status: homeworkStarted.statusCode, body: homeworkStartedBody })
  const homeworkTask = await waitScaffold(homeworkStartedBody.taskId)
  const homeworkSidecarPath = join(legacyDir, `${homeworkStem}.homework.json`)
  const homeworkSidecar = JSON.parse(await readFile(homeworkSidecarPath, 'utf8'))
  ok('the done homework task writes its own <stem>.homework.json keyed by the hw-… address',
    homeworkTask.state === 'done' && homeworkTask.homework === true
    && homeworkTask.address === homeworkAddress && homeworkTask.section === ''
    && homeworkSidecar.format === 1 && homeworkSidecar.book === BOOK && homeworkSidecar.code === CODE
    && homeworkSidecar.items.length === 1 && homeworkSidecar.items[0].address === homeworkAddress
    && homeworkSidecar.items[0].mode === 'steps'
    && homeworkSidecar.items[0].steps[0].statement === 'HOMEWORK_ROUTE_STEPS'
    && typeof homeworkSidecar.items[0].updatedAt === 'string',
    { task: homeworkTask, sidecar: homeworkSidecar })
  const homeworkIndexAfter = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('a homework scaffold write leaves the canonical index, the legacy sidecar, addresses and Markdown untouched',
    JSON.stringify(homeworkIndexAfter) === JSON.stringify(homeworkIndexBefore)
    && await readFile(join(legacyDir, `${LEGACY_STEM}.scaffold.json`), 'utf8') === legacyScaffoldBefore
    && await readFile(homeworkPath, 'utf8') === homeworkMd
    && !await exists(join(legacyDir, `${homeworkStem}.addresses.json`))
    && !await exists(join(legacyDir, `${homeworkStem}.scaffold.json`)),
    { items: homeworkSidecar.items?.map(item => item.mode) })

  scaffoldReplyText = scaffoldCard(homeworkAddress, 'same', [{
    title: '作业同逻辑第一步', statement: 'HOMEWORK_ROUTE_SAME', proof: '同逻辑证明。',
  }])
  const homeworkSameStarted = await postScaffold({
    action: 'start', book: BOOK, code: CODE, name: `${homeworkStem}.md`, address: homeworkAddress,
    mode: 'same', prompt: '请按同逻辑拆解这道题。', homework: true,
  })
  await waitScaffold(JSON.parse(homeworkSameStarted.text).taskId)
  const homeworkSidecarTwo = JSON.parse(await readFile(homeworkSidecarPath, 'utf8'))
  scaffoldReplyText = scaffoldCard(homeworkAddress, 'steps', [{
    title: '作业按逻辑新步骤', statement: 'HOMEWORK_ROUTE_STEPS_V2', proof: '新的证明。',
  }])
  const homeworkRegenerated = await postScaffold({
    action: 'start', book: BOOK, code: CODE, name: `${homeworkStem}.md`, address: homeworkAddress,
    mode: 'steps', prompt: '请按逻辑重新拆解这道题。', homework: true, regenerate: true,
  })
  const homeworkRegeneratedTask = await waitScaffold(JSON.parse(homeworkRegenerated.text).taskId)
  const homeworkSidecarThree = JSON.parse(await readFile(homeworkSidecarPath, 'utf8'))
  ok('the homework sidecar keeps both modes and a regenerated mode replaces only itself',
    homeworkSidecarTwo.items.length === 2
    && homeworkSidecarTwo.items.some(item => item.mode === 'same' && item.steps[0].statement === 'HOMEWORK_ROUTE_SAME')
    && homeworkRegeneratedTask.state === 'done'
    && homeworkSidecarThree.items.length === 2
    && homeworkSidecarThree.items.find(item => item.mode === 'steps')?.steps[0].statement === 'HOMEWORK_ROUTE_STEPS_V2'
    && homeworkSidecarThree.items.find(item => item.mode === 'same')?.steps[0].statement === 'HOMEWORK_ROUTE_SAME'
    && !JSON.stringify(homeworkSidecarThree).includes('HOMEWORK_ROUTE_STEPS"'),
    { two: homeworkSidecarTwo.items?.map(item => [item.mode, item.steps[0].statement]), three: homeworkSidecarThree.items?.map(item => [item.mode, item.steps[0].statement]) })
  const latestHomeworkTask = JSON.parse((await call(scaffoldRoute, `?book=${BOOK}&code=${CODE}`)).text)
  ok('the newest task lookup restores the homework flag and its local address',
    latestHomeworkTask.task?.taskId === JSON.parse(homeworkRegenerated.text).taskId
    && latestHomeworkTask.task?.homework === true && latestHomeworkTask.task?.address === homeworkAddress,
    latestHomeworkTask.task)

  const wrongHomework = await postScaffold({
    action: 'start', book: BOOK, code: CODE, name: `${homeworkStem}.md`,
    address: 'hw-0000000000000000', mode: 'same', prompt: '请拆解。', homework: true,
  })
  const sectionedHomework = await postScaffold({
    action: 'start', book: BOOK, code: CODE, name: `${homeworkStem}.md`,
    address: homeworkAddress, mode: 'same', prompt: '请拆解。', homework: true, section: firstGroup.sectionId,
  })
  const unhomework = await postScaffold({
    action: 'start', book: BOOK, code: CODE, name: `${LEGACY_STEM}.md`,
    address: firstAddress, mode: 'same', prompt: '请拆解。', homework: true,
  })
  ok('a homework task refuses an unknown statement fingerprint, a chapter section, or a real thm-exr address',
    wrongHomework.statusCode === 404 && JSON.parse(wrongHomework.text).error?.code === 'unknown-exercise'
    && sectionedHomework.statusCode === 400 && JSON.parse(sectionedHomework.text).error?.code === 'bad-target'
    && unhomework.statusCode === 404 && JSON.parse(unhomework.text).error?.code === 'unknown-exercise',
    { wrongStatus: wrongHomework.statusCode, sectionedStatus: sectionedHomework.statusCode, unhomeworkStatus: unhomework.statusCode,
      wrong: wrongHomework.text, sectioned: sectionedHomework.text, unhomework: unhomework.text })

  // The page is rendered again after the answer file is reordered and its
  // proof is rewritten: the same statement address still finds its scaffolds.
  const homeworkParts = homeworkMd.split(/(?=^## )/mu)
  const homeworkReordered = [homeworkParts[0], homeworkParts[2], homeworkParts[1]].join('')
    .replace('化为指数积分。', '化为指数积分的新证明。')
  await put(homeworkPath, homeworkReordered)
  const homeworkMatch = resolveChapter(catalog, BOOK, CODE)
  const homeworkRendered = await renderArtifactHtml(library, homeworkMatch.book, homeworkMatch.chapter, [`${homeworkStem}.md`])
  ok('after reorder plus a proof-only rewrite, a fresh render still uses the same hw-… address and shows the sidecar break-down',
    homeworkRendered.ok === true && homeworkRendered.kind === 'bank'
    && homeworkRendered.html.includes(homeworkAddress)
    && homeworkRendered.html.includes('HOMEWORK_ROUTE_STEPS_V2')
    && homeworkRendered.html.includes('HOMEWORK_ROUTE_SAME')
    && homeworkRendered.html.includes('"homework":true')
    && homeworkRendered.homework !== null,
    { ok: homeworkRendered.ok, kind: homeworkRendered.kind, homework: homeworkRendered.homework })

  ok('the source record and notebook are still untouched by every GET (only the source-change test wrote them)',
    await readFile(notebookPath, 'utf8') === notebookBefore
    && typeof sourceBefore === 'string' && (await readFile(sourcePath, 'utf8')).includes('修订'),
    { notebookSame: await readFile(notebookPath, 'utf8') === notebookBefore })
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAPTER EXERCISE ROUTE FAILED (${failures})`)
  process.exit(1)
}
console.log('chapter exercise route ok')
