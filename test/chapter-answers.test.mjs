/**
 * 片 G1: the canonical answer write + old exercise products folded out of
 * 过往产物 (2026-12-19).
 *
 *   node test/chapter-answers.test.mjs
 *
 * A real temporary library + A's synthetic chapter text, through the real
 * `createNoteRoutes` handlers (real `mutationBody`, real quiz service, real
 * chapter-exercise renderer). The assertions pin:
 *   - POST /pdfdesk/chapter-exercises/answers writes the model's fence answers
 *     into A's `index.json` as `origin: 'canonical'`, rebuilds the light
 *     `chapter.html` + `bank.meta.json`, and only accepts addresses of the
 *     addressed group that are current questions of the index;
 *   - a canonical answer beats the legacy `.md` / `.solutions.json` answer both
 *     now and on a later `quizService.ensure`; the legacy product, the source
 *     and the notebook keep their exact bytes;
 *   - catalog metadata merges into `index.meta` in A's five-field shape, keeps
 *     fields a later item does not give, and drops unknown addresses;
 *   - 422 no-solutions / 400 bad text, bad type, bad catalog, bad JSON / 404
 *     unknown chapter or exercise / 405 GET; a failed HTML rebuild still answers
 *     200 with `rendered: false` and a safe `renderError` (no local path);
 *   - repeating the same answer is content-idempotent (one canonical entry,
 *     valid hash); meta survives re-ensure; a later GET rebuilds the page;
 *   - the chat pane posts to BOTH routes with the same payload, settles each
 *     leg independently, keeps the old warning text, and still refreshes when
 *     only the canonical leg landed (extracted real callback + source seam);
 *   - `ChapterEntries` with the math-figure add-on hides old exercise products
 *     from 过往产物 while keeping other files and 白纸; off keeps every file.
 *
 * Plain Node, no network, no real library, no model call.
 *
 * @module dsh-pdf-workbench/test/chapter-answers
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { resolveChapter } from '../src/host/artifacts.js'
import { buildSourceRecord } from '../src/host/chapter-source.js'
import { chapterTextPath } from '../src/host/chapter-text.js'
import { createChapterExerciseService, CHAPTER_BANK_META_NAME, parseChapterBankMeta } from '../src/host/chapter-exercise-service.js'
import { createExerciseQuizService } from '../src/host/exercise-quiz-service.js'
import { chapterQuizHash, chapterQuizPath, readChapterQuiz } from '../src/host/exercise-quiz.js'
import { serializeSolutionsSidecar } from '../src/host/exercise-page.js'
import { mutationBody as realMutationBody } from '../src/host/routes/context.js'
import { createNoteRoutes } from '../src/host/routes/notes.js'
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

/** A request stream, enough for the real `mutationBody` / `readJson` (and for GET). */
function fakeRequest(method, bodyText) {
  const stream = Readable.from(bodyText === undefined ? [] : [Buffer.from(bodyText, 'utf8')])
  stream.method = method
  stream.headers = { host: '127.0.0.1:53276' }
  stream.socket = { remoteAddress: '127.0.0.1' }
  return stream
}

/** Write a text file, creating its folder. */
async function put(path, text) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text, 'utf8')
}

/** `sha256` of a UTF-8 string as lowercase hex. */
function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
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
const LEGACY_MD_BODY = '旧稿合成解答：由定义展开即可。'
const LEGACY_SOLUTIONS_BODY = '旧解答文件合成答案：代入公式即得。'
const CANONICAL_BODY_1 = '规范答案一：由定义的直接展开即可。'
const CANONICAL_BODY_2 = '规范答案二：取商域后验证两条性质。'
const OTHER_GROUP_BODY = '另一组答案：不应写进这一组的解答。'
const UNKNOWN_ADDRESS_BODY = '未知地址答案：不应写进本章索引。'
const CANONICAL_BODY_3 = '规范答案三：第二组第一题。'
const CANONICAL_BODY_4 = '规范答案四：第二组第二题。'

/** One model answer carrying `pdfdesk-solutions` fence entries. */
function fenceOf(entries) {
  return [
    '已解完。',
    '```pdfdesk-solutions',
    ...entries.flatMap(([address, body]) => [`<!-- 地址：${address} -->`, body]),
    '```',
  ].join('\n')
}

/** The question article region of the chapter HTML. */
function articleOf(html, address) {
  const at = html.indexOf(`data-textbook-question="${address}"`)
  if (at < 0) return ''
  const start = html.lastIndexOf('<article', at)
  const end = html.indexOf('</article>', at)
  return start < 0 || end < 0 ? '' : html.slice(start, end + '</article>'.length)
}

/* ============================================================ host route == */
const work = await mkdtemp(join(tmpdir(), 'pdfdesk-chapter-answers-'))
let quizService = null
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

  // A chapter text + a stored source, read exactly like note-html reads them.
  const textPath = chapterTextPath(libraryDir, BOOK, CODE)
  await put(textPath, CHAPTER_TEXT)
  const built = buildSourceRecord({ book: BOOK, code: CODE, text: CHAPTER_TEXT, provider: 'text', quality: 'ok', pdf: null })
  built.updatedAt = Date.now() + 5000
  await writeSource(library, BOOK, CODE, built)
  await writeNotebook(library, BOOK, CODE, {
    format: 1, version: 1, book: BOOK, code: CODE, updatedAt: 1, cards: [], prune: [],
  })

  // One legacy product: the md's `::: prf` answers thm-exr-1 (anchored by
  // `.addresses.json`), the sidecar answers thm-exr-2. Both origins must lose to
  // a canonical answer for the same address.
  const legacyDir = join(artifactDir, BOOK, CODE)
  const legacyMdPath = join(legacyDir, `${LEGACY_STEM}.md`)
  const legacyMarkdown = ['## 第 1 题', '', '::: stmt', '合成题干。', ':::', '', '::: prf', LEGACY_MD_BODY, ':::', ''].join('\n')
  await put(legacyMdPath, legacyMarkdown)
  const legacyInfo = await stat(legacyMdPath)
  const addressesPath = join(legacyDir, `${LEGACY_STEM}.addresses.json`)
  const solutionsPath = join(legacyDir, `${LEGACY_STEM}.solutions.json`)
  await put(addressesPath, JSON.stringify({
    format: 1, book: BOOK, code: CODE,
    source: { size: legacyInfo.size, mtimeMs: Math.round(legacyInfo.mtimeMs) },
    items: [{ headingIndex: 0, address: 'thm-exr-1' }],
  }, null, 2))
  await put(solutionsPath, serializeSolutionsSidecar({
    book: BOOK, code: CODE, stem: LEGACY_STEM,
    items: [{ address: 'thm-exr-2', body: LEGACY_SOLUTIONS_BODY, updatedAt: '2026-12-19T00:00:00.000Z' }],
  }))

  const notebookPath = notebookFile(library, BOOK, CODE)
  const sourcePath = sourceFile(library, BOOK, CODE)
  const notebookBefore = await readFile(notebookPath, 'utf8')
  const sourceBefore = await readFile(sourcePath, 'utf8')
  const legacyFilesBefore = (await readdir(legacyDir)).sort()
  const legacyMdBefore = await readFile(legacyMdPath, 'utf8')
  const legacyAddressesBefore = await readFile(addressesPath, 'utf8')
  const legacySolutionsBefore = await readFile(solutionsPath, 'utf8')

  const exercisesDir = join(libraryDir, '.pdfdesk', 'exercises', BOOK, CODE)
  const htmlPath = join(exercisesDir, 'chapter.html')
  const metaPath = join(exercisesDir, CHAPTER_BANK_META_NAME)

  quizService = createExerciseQuizService()
  /** Build one note-route harness (real mutationBody, shared quiz service, counting-free chapter service). */
  function makeHarness(options = {}) {
    const chapterExerciseService = options.chapterExerciseService ?? createChapterExerciseService()
    const context = {
      config: { dataDir, toolsDir: join(dataDir, 'tools') },
      options: { ...options, exerciseQuiz: quizService, chapterExerciseService },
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
      answers: route('/pdfdesk/chapter-exercises/answers'),
    }
  }

  /** One route call with a fake request/response. */
  async function call(route, { method = 'GET', query = '', body, raw } = {}) {
    const response = fakeResponse()
    const url = new URL(`http://127.0.0.1${route.path}${query}`)
    const request = fakeRequest(method, raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body))
    await route.handler(request, response, url)
    return response
  }
  const getHtml = (harness, query = `?book=${BOOK}&code=${CODE}`) => call(harness.html, { query })
  const sectionQuery = sectionId => `?book=${BOOK}&code=${CODE}&section=${encodeURIComponent(sectionId)}`
  const bankDataOf = html => {
    const match = /<script type="application\/json" id="bank-data">([\s\S]*?)<\/script>/u.exec(html)
    return match === null ? null : JSON.parse(match[1])
  }
  const postAnswers = (harness, body) => call(harness.answers, { method: 'POST', body })
  const postRaw = (harness, raw) => call(harness.answers, { method: 'POST', raw })

  /* ------------------------------------------------- initial page + index -- */
  const harness = makeHarness()
  ok('the answers route is registered on the note route table, next to the chapter index read',
    harness.answers !== undefined && harness.index !== undefined
    && harness.routes.indexOf(harness.answers) === harness.routes.indexOf(harness.index) + 1,
    harness.routes.map(item => item.path).slice(-4))

  const first = await getHtml(harness)
  const initialStored = await readChapterQuiz({ library, book: BOOK, code: CODE })
  const initialBankMeta = parseChapterBankMeta(await readFile(metaPath, 'utf8'))
  const initialHtml = await readFile(htmlPath, 'utf8')
  const initialMetaText = await readFile(metaPath, 'utf8')
  const firstSectionId = initialStored.groups.find(group => group.addresses.includes('thm-exr-1')).sectionId
  const initialSection = await getHtml(harness, sectionQuery(firstSectionId))
  ok('before the write the chapter page is only the galaxy overview; its old-bank section is built from the legacy answers (md + solutions)',
    first.statusCode === 200 && !first.text.includes(LEGACY_MD_BODY) && !first.text.includes('class="tb-question"')
    && initialSection.statusCode === 200 && initialSection.text.includes('data-bank-root')
    && initialSection.text.includes(LEGACY_MD_BODY) && initialSection.text.includes(LEGACY_SOLUTIONS_BODY)
    && initialStored !== null && initialStored.answers['thm-exr-1']?.origin === 'md'
    && initialStored.answers['thm-exr-2']?.origin === 'solutions'
    && initialBankMeta !== null,
    { status: first.statusCode, origins: initialStored === null ? null : Object.values(initialStored.answers).map(item => item.origin) })
  const initialHash = initialStored.hash
  const initialMetaJson = JSON.stringify(initialStored.meta)
  const initialAnswersJson = JSON.stringify(initialStored.answers)

  /* --------------------------------------------------------- refusals -- */
  const badJson = await postRaw(harness, '{not json')
  ok('bad JSON is refused with 400 invalid-body (a 4xx, not a 500)',
    badJson.statusCode === 400 && JSON.parse(badJson.text).error.code === 'invalid-body',
    { status: badJson.statusCode, text: badJson.text.slice(0, 120) })
  const missingText = await postAnswers(harness, { book: BOOK, code: CODE, address: 'thm-exr-1' })
  ok('a missing text is 400 bad-text and writes nothing',
    missingText.statusCode === 400 && JSON.parse(missingText.text).error.code === 'bad-text',
    { status: missingText.statusCode, text: missingText.text.slice(0, 120) })
  const wrongText = await postAnswers(harness, { book: BOOK, code: CODE, address: 'thm-exr-1', text: 42 })
  ok('a non-string text is 400 bad-text', wrongText.statusCode === 400 && JSON.parse(wrongText.text).error.code === 'bad-text')
  const missingAddress = await postAnswers(harness, { book: BOOK, code: CODE, text: fenceOf([['thm-exr-1', CANONICAL_BODY_1]]) })
  ok('a missing address is 400 bad-request and writes nothing',
    missingAddress.statusCode === 400 && JSON.parse(missingAddress.text).error.code === 'bad-request',
    { status: missingAddress.statusCode, text: missingAddress.text.slice(0, 120) })
  const wrongCatalog = await postAnswers(harness, {
    book: BOOK, code: CODE, address: 'thm-exr-1',
    text: fenceOf([['thm-exr-1', CANONICAL_BODY_1]]), catalog: 'nope',
  })
  ok('a non-array catalog is 400 bad-catalog',
    wrongCatalog.statusCode === 400 && JSON.parse(wrongCatalog.text).error.code === 'bad-catalog',
    { status: wrongCatalog.statusCode, text: wrongCatalog.text.slice(0, 120) })
  const getAnswers = await call(harness.answers, { method: 'GET' })
  ok('GET on the answers route is 405 (POST only)', getAnswers.statusCode === 405, { status: getAnswers.statusCode })

  const unknownChapter = await postAnswers(harness, {
    book: 'nope', code: 'c99', address: 'thm-exr-1', text: fenceOf([['thm-exr-1', CANONICAL_BODY_1]]),
  })
  ok('an unknown chapter is 404 unknown-chapter',
    unknownChapter.statusCode === 404 && JSON.parse(unknownChapter.text).error.code === 'unknown-chapter',
    { status: unknownChapter.statusCode, text: unknownChapter.text.slice(0, 120) })
  const unknownExercise = await postAnswers(harness, {
    book: BOOK, code: CODE, address: 'thm-exr-99', text: fenceOf([['thm-exr-99', UNKNOWN_ADDRESS_BODY]]),
  })
  ok('an address in no exercise group is 404 unknown-exercise',
    unknownExercise.statusCode === 404 && JSON.parse(unknownExercise.text).error.code === 'unknown-exercise',
    { status: unknownExercise.statusCode, text: unknownExercise.text.slice(0, 120) })

  const otherGroupOnly = await postAnswers(harness, {
    book: BOOK, code: CODE, address: 'thm-exr-1',
    text: fenceOf([['thm-exr-1-s2.2', OTHER_GROUP_BODY]]),
  })
  ok('a fence naming only another group is 422 no-solutions',
    otherGroupOnly.statusCode === 422 && JSON.parse(otherGroupOnly.text).error.code === 'no-solutions',
    { status: otherGroupOnly.statusCode, text: otherGroupOnly.text.slice(0, 120) })
  const noFence = await postAnswers(harness, {
    book: BOOK, code: CODE, address: 'thm-exr-1', text: '没有围栏的自由文本。',
  })
  ok('text without a pdfdesk-solutions fence is 422 no-solutions',
    noFence.statusCode === 422 && JSON.parse(noFence.text).error.code === 'no-solutions',
    { status: noFence.statusCode })

  const storedAfterRefusals = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('every refusal leaves index.json, chapter.html and bank.meta.json byte-identical (no partial write)',
    storedAfterRefusals.hash === initialHash
    && JSON.stringify(storedAfterRefusals.answers) === initialAnswersJson
    && JSON.stringify(storedAfterRefusals.meta) === initialMetaJson
    && await readFile(metaPath, 'utf8') === initialMetaText
    && await readFile(htmlPath, 'utf8') === initialHtml,
    { before: initialHash, after: storedAfterRefusals.hash })

  /* -------------------------------------------- first canonical write -- */
  const fullCatalog = [
    {
      address: 'thm-exr-1', shortTitle: '第一题规范短标题', stars: 4,
      tags: ['证明题', '基础'], summary: '第一题规范摘要', summaryTemplate: 5,
    },
    { address: 'thm-exr-3', shortTitle: '第三题规范短标题', stars: 5, tags: ['证明题'] },
    { address: 'thm-exr-99', shortTitle: '不存在的题', stars: 1, tags: ['未知'] },
  ]
  const firstWrite = await postAnswers(harness, {
    action: 'solutions', book: BOOK, code: CODE, address: 'thm-exr-1',
    text: fenceOf([
      ['thm-exr-1', CANONICAL_BODY_1],
      ['thm-exr-2', CANONICAL_BODY_2],
      ['thm-exr-1-s2.2', OTHER_GROUP_BODY],
      ['thm-exr-9', UNKNOWN_ADDRESS_BODY],
    ]),
    catalog: fullCatalog,
  })
  const firstBody = JSON.parse(firstWrite.text)
  ok('POST answers answers 200 {ok, written, addresses, hash, rendered} with no-store JSON',
    firstWrite.statusCode === 200 && firstWrite.headers['content-type'] === 'application/json; charset=utf-8'
    && firstWrite.headers['cache-control'] === 'no-store'
    && firstBody.ok === true && firstBody.written === 2
    && JSON.stringify(firstBody.addresses) === '["thm-exr-1","thm-exr-2"]'
    && /^[0-9a-f]{64}$/u.test(firstBody.hash) && firstBody.rendered === true
    && !('renderError' in firstBody),
    firstWrite.text.slice(0, 400))

  const stored1 = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('answers[thm-exr-1] is canonical with the model body (the legacy md answer is overridden)',
    stored1 !== null && stored1.answers['thm-exr-1']?.origin === 'canonical'
    && stored1.answers['thm-exr-1']?.body === CANONICAL_BODY_1
    && stored1.answers['thm-exr-1']?.body !== LEGACY_MD_BODY
    && stored1.answers['thm-exr-1']?.updatedAt === stored1.generatedAt
    && /^\d{4}-\d{2}-\d{2}T/u.test(stored1.answers['thm-exr-1']?.updatedAt ?? ''),
    stored1 === null ? null : { answer: stored1.answers['thm-exr-1'], generatedAt: stored1.generatedAt })
  ok('answers[thm-exr-2] is canonical too (the legacy solutions answer is overridden)',
    stored1.answers['thm-exr-2']?.origin === 'canonical' && stored1.answers['thm-exr-2']?.body === CANONICAL_BODY_2
    && stored1.answers['thm-exr-2']?.body !== LEGACY_SOLUTIONS_BODY,
    stored1.answers['thm-exr-2'])
  ok('another group\'s address and an unknown address are dropped from answers and orphanAnswers',
    !('thm-exr-1-s2.2' in stored1.answers) && !('thm-exr-1-s2.2' in stored1.orphanAnswers)
    && !('thm-exr-9' in stored1.answers) && !('thm-exr-9' in stored1.orphanAnswers)
    && !JSON.stringify(stored1).includes(OTHER_GROUP_BODY) && !JSON.stringify(stored1).includes(UNKNOWN_ADDRESS_BODY))
  ok('the stored index hash equals the response hash and chapterQuizHash(stored)',
    stored1.hash === firstBody.hash && stored1.hash === chapterQuizHash(stored1))

  const meta1 = stored1.meta['thm-exr-1']
  ok('a full catalog item lands in index.meta as the five bank fields only (no address)',
    meta1 !== undefined
    && JSON.stringify(Object.keys(meta1).sort()) === '["shortTitle","stars","summary","summaryTemplate","tags"]'
    && meta1.shortTitle === '第一题规范短标题' && meta1.stars === 4
    && JSON.stringify(meta1.tags) === '["证明题","基础"]'
    && meta1.summary === '第一题规范摘要' && meta1.summaryTemplate === 5,
    meta1)
  const meta3 = stored1.meta['thm-exr-3']
  ok('a tags-only item gets the script-built mystery summary and its template',
    meta3 !== undefined && meta3.shortTitle === '第三题规范短标题' && meta3.stars === 5
    && JSON.stringify(meta3.tags) === '["证明题"]' && typeof meta3.summary === 'string' && meta3.summary !== ''
    && Number.isInteger(meta3.summaryTemplate) && meta3.summaryTemplate >= 1 && meta3.summaryTemplate <= 20,
    meta3)
  ok('a catalog item whose address is not a current question is dropped', !('thm-exr-99' in stored1.meta))

  const html1 = await readFile(htmlPath, 'utf8')
  const section1 = await getHtml(harness, sectionQuery(firstSectionId))
  const bank1 = bankDataOf(section1.text)
  const bankMeta1 = parseChapterBankMeta(await readFile(metaPath, 'utf8'))
  ok('chapter.html + bank.meta.json + its generated old-bank section pages were rebuilt from the canonical index (new indexHash, light)',
    bankMeta1 !== null && bankMeta1.indexHash === stored1.hash && bankMeta1.indexHash !== initialBankMeta.indexHash
    && bankMeta1.theme === 'light' && bankMeta1.htmlHash === sha256(html1)
    && section1.statusCode === 200 && bank1 !== null && bank1.canonicalSolve === true,
    { bank: bankMeta1, stored: stored1.hash })
  ok('the rebuilt old-bank section carries the canonical answers and no legacy answer for the rewritten questions',
    section1.text.includes(CANONICAL_BODY_1) && !section1.text.includes(LEGACY_MD_BODY)
    && section1.text.includes(CANONICAL_BODY_2) && !section1.text.includes(LEGACY_SOLUTIONS_BODY)
    && !html1.includes(CANONICAL_BODY_1) && bank1 !== null,
    { bank: bank1 === null ? null : bank1.questions.slice(0, 2).map(item => ({ title: item.title, solved: item.solved })) })
  ok('the rebuilt old-bank question carries its short title, summary and tags from the merged meta',
    bank1 !== null && bank1.questions[0].title === '第一题规范短标题'
    && bank1.questions[0].summary === '第一题规范摘要' && bank1.questions[0].tags.includes('#证明题'))

  /* -------------------------------------- a later ensure keeps canonical -- */
  const reEnsured = await quizService.ensure({ library, book: BOOK, code: CODE })
  const stored2 = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('a later quizService.ensure keeps the canonical answers over the legacy sidecars',
    reEnsured.ok === true && stored2 !== null
    && stored2.answers['thm-exr-1']?.origin === 'canonical' && stored2.answers['thm-exr-1']?.body === CANONICAL_BODY_1
    && stored2.answers['thm-exr-2']?.origin === 'canonical' && stored2.answers['thm-exr-2']?.body === CANONICAL_BODY_2
    && !JSON.stringify(stored2.answers).includes(LEGACY_MD_BODY) && !JSON.stringify(stored2.answers).includes(LEGACY_SOLUTIONS_BODY)
    && Object.keys(stored2.orphanAnswers).length === 0,
    { answers: stored2 === null ? null : stored2.answers, orphans: stored2 === null ? null : Object.keys(stored2.orphanAnswers) })
  ok('the merged meta survives that ensure (no legacy catalog shadows it)',
    stored2.meta['thm-exr-1']?.shortTitle === '第一题规范短标题' && stored2.meta['thm-exr-1']?.stars === 4
    && stored2.meta['thm-exr-3']?.shortTitle === '第三题规范短标题')

  /* ------------------------------------ repeated write + partial catalog -- */
  const secondWrite = await postAnswers(harness, {
    book: BOOK, code: CODE, address: 'thm-exr-1',
    text: fenceOf([['thm-exr-1', CANONICAL_BODY_1]]),
    catalog: [{ address: 'thm-exr-1', shortTitle: '改后的短标题' }],
  })
  const secondBody = JSON.parse(secondWrite.text)
  const stored3 = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('writing the same answer again keeps one canonical entry and a valid hash (content-idempotent)',
    secondWrite.statusCode === 200 && secondBody.ok === true && secondBody.written === 1
    && JSON.stringify(secondBody.addresses) === '["thm-exr-1"]' && secondBody.rendered === true
    && stored3.answers['thm-exr-1']?.origin === 'canonical' && stored3.answers['thm-exr-1']?.body === CANONICAL_BODY_1
    && Object.keys(stored3.answers).length === 2
    && stored3.hash === chapterQuizHash(stored3) && secondBody.hash === stored3.hash,
    { body: secondBody, answers: Object.keys(stored3.answers) })
  const metaAfterPartial = stored3.meta['thm-exr-1']
  ok('a partial catalog item updates only the field it gave (stars/tags/summary/template kept)',
    metaAfterPartial !== undefined && metaAfterPartial.shortTitle === '改后的短标题'
    && metaAfterPartial.stars === 4 && JSON.stringify(metaAfterPartial.tags) === '["证明题","基础"]'
    && metaAfterPartial.summary === '第一题规范摘要' && metaAfterPartial.summaryTemplate === 5
    && stored3.meta['thm-exr-3']?.shortTitle === '第三题规范短标题',
    metaAfterPartial)
  const html2 = await readFile(htmlPath, 'utf8')
  const section2 = await getHtml(harness, sectionQuery(firstSectionId))
  const bank2 = bankDataOf(section2.text)
  const bankMeta2 = parseChapterBankMeta(await readFile(metaPath, 'utf8'))
  ok('the repeated write rebuilds the light overview and old-bank section with the updated short title',
    bankMeta2 !== null && bankMeta2.indexHash === stored3.hash && bankMeta2.theme === 'light'
    && bankMeta2.htmlHash === sha256(html2) && bank2 !== null
    && bank2.questions[0].title === '改后的短标题' && bank2.questions[0].title !== '第一题规范短标题'
    && section2.text.includes(CANONICAL_BODY_1) && !html2.includes(CANONICAL_BODY_1))

  /* ----------------------------- a failed HTML rebuild still answers 200 -- */
  const brokenHarness = makeHarness({
    chapterExerciseService: {
      ensure: async () => ({ ok: false, book: BOOK, code: CODE, error: `boom ${work}\\secret\\chapter.html` }),
    },
  })
  const brokenWrite = await postAnswers(brokenHarness, {
    book: BOOK, code: CODE, address: 'thm-exr-1-s2.2',
    text: fenceOf([['thm-exr-1-s2.2', CANONICAL_BODY_3]]),
  })
  const brokenBody = JSON.parse(brokenWrite.text)
  ok('a failed HTML rebuild still answers 200 with rendered:false and a safe renderError (no local path)',
    brokenWrite.statusCode === 200 && brokenBody.ok === true && brokenBody.written === 1 && brokenBody.rendered === false
    && typeof brokenBody.renderError === 'string' && brokenBody.renderError !== ''
    && !brokenWrite.text.includes('secret') && !brokenWrite.text.includes('boom') && !brokenWrite.text.includes(work),
    { status: brokenWrite.statusCode, text: brokenWrite.text.slice(0, 400) })
  const stored4 = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('the answer landed in the canonical index even when the HTML rebuild failed',
    stored4.answers['thm-exr-1-s2.2']?.origin === 'canonical' && stored4.answers['thm-exr-1-s2.2']?.body === CANONICAL_BODY_3
    && stored4.hash === brokenBody.hash && !JSON.stringify(stored4).includes(work))

  const throwingHarness = makeHarness({
    chapterExerciseService: { ensure: async () => { throw new Error(`boom ${work}\\secret\\chapter.html`) } },
  })
  const throwingWrite = await postAnswers(throwingHarness, {
    book: BOOK, code: CODE, address: 'thm-exr-2-s2.2',
    text: fenceOf([['thm-exr-2-s2.2', CANONICAL_BODY_4]]),
  })
  const throwingBody = JSON.parse(throwingWrite.text)
  ok('a throwing HTML rebuild is caught too: 200, rendered:false, no secret/work path leaked',
    throwingWrite.statusCode === 200 && throwingBody.ok === true && throwingBody.rendered === false
    && typeof throwingBody.renderError === 'string' && throwingBody.renderError !== ''
    && !throwingWrite.text.includes('secret') && !throwingWrite.text.includes('boom') && !throwingWrite.text.includes(work),
    { status: throwingWrite.statusCode, text: throwingWrite.text.slice(0, 400) })

  const afterFailure = await getHtml(harness)
  const secondSectionId = initialStored.groups.find(group => group.addresses.includes('thm-exr-1-s2.2')).sectionId
  const afterFailureSection = await getHtml(harness, sectionQuery(secondSectionId))
  ok('the next GET rebuilds the overview and old-bank section from the stored canonical index and shows the new answers',
    afterFailure.statusCode === 200 && afterFailureSection.statusCode === 200
    && !afterFailure.text.includes(CANONICAL_BODY_3)
    && afterFailureSection.text.includes(CANONICAL_BODY_3)
    && afterFailureSection.text.includes(CANONICAL_BODY_4)
    && afterFailureSection.text.includes('data-bank-root'),
    { status: afterFailure.statusCode })

  const debugIndex = await call(harness.index, { query: `?book=${BOOK}&code=${CODE}` })
  const debugBody = JSON.parse(debugIndex.text)
  ok('GET chapter-exercises/index reflects the canonical answers and the merged meta',
    debugIndex.statusCode === 200 && debugBody.ok === true
    && debugBody.index.answers['thm-exr-1']?.origin === 'canonical'
    && debugBody.index.answers['thm-exr-1-s2.2']?.body === CANONICAL_BODY_3
    && debugBody.index.meta['thm-exr-1']?.shortTitle === '改后的短标题')

  /* ------------------------------------------------------ final invariants -- */
  const legacyFilesAfter = (await readdir(legacyDir)).sort()
  ok('the canonical route touched no source, notebook or 产物/ file (bytes unchanged)',
    await readFile(notebookPath, 'utf8') === notebookBefore
    && await readFile(sourcePath, 'utf8') === sourceBefore
    && JSON.stringify(legacyFilesAfter) === JSON.stringify(legacyFilesBefore)
    && await readFile(legacyMdPath, 'utf8') === legacyMdBefore
    && await readFile(addressesPath, 'utf8') === legacyAddressesBefore
    && await readFile(solutionsPath, 'utf8') === legacySolutionsBefore,
    { legacy: legacyFilesAfter })
  ok('only the canonical index/cache and generated sections live under .pdfdesk/exercises/<book>/<code> (no temp files)',
    JSON.stringify((await readdir(exercisesDir)).sort()) === '["bank.meta.json","chapter.html","index.json","sections"]'
    && (await readdir(join(exercisesDir, 'sections'))).every(name => /^section-\d{2}\.html$/u.test(name))
    && await exists(chapterQuizPath(library, BOOK, CODE)),
    await readdir(exercisesDir))
  const finalIndex = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('the final stored index is hash-consistent and every written answer is canonical; the legacy test answers never leak back',
    finalIndex !== null && finalIndex.hash === chapterQuizHash(finalIndex)
    && Object.keys(finalIndex.answers).sort().join(',') === 'thm-exr-1,thm-exr-1-s2.2,thm-exr-2,thm-exr-2-s2.2'
    && Object.values(finalIndex.answers).every(item => item.origin === 'canonical')
    && !JSON.stringify(finalIndex.answers).includes(LEGACY_MD_BODY)
    && !JSON.stringify(finalIndex.answers).includes(LEGACY_SOLUTIONS_BODY),
    finalIndex === null ? null : { keys: Object.keys(finalIndex.answers), origins: Object.values(finalIndex.answers).map(item => item.origin) })
} finally {
  if (quizService !== null) await quizService.idle().catch(() => {})
  await rm(work, { recursive: true, force: true })
}

/* ============================================== chat pane write-solutions == */
const panePath = new URL('../src/client/features/chat/pane.js', import.meta.url)
const paneText = readFileSync(panePath, 'utf8')
ok('postExerciseSolutions still posts the old exercise-page request with its exact payload/timeout literal',
  /const legacyWrite = request\('POST', 'exercise-page', payload, 60000\)\.then\(/u.test(paneText)
  && /const payload = \{[\s\S]{0,160}action: 'solutions',[\s\S]{0,240}address: target\.address,[\s\S]{0,160}text: body,/u.test(paneText)
  && /if \(Array\.isArray\(catalog\) && catalog\.length > 0\) payload\.catalog = catalog/u.test(paneText))
ok('postExerciseSolutions posts the same payload to the canonical chapter-exercises/answers route',
  /const canonicalWrite = request\('POST', 'chapter-exercises\/answers', payload, 60000\)\.then\(/u.test(paneText))
ok('the two legs settle independently and the success/refresh block runs when either landed',
  /return Promise\.all\(\[legacyWrite, canonicalWrite\]\)\.then\(\(\[legacyOk, canonicalOk\]\) => \{/u.test(paneText)
  && /if \(!legacyOk && !canonicalOk\) return false/u.test(paneText)
  && /markNoteWritten\(target\.bookId, target\.code\)[\s\S]{0,320}props\.onArtifactWritten\(\)[\s\S]{0,240}props\.loadArtifacts\(target\.bookId, target\.code, true\)/u.test(paneText)
  && /new CustomEvent\(CHAPTER_EXERCISES_CHANGED_EVENT, \{/u.test(paneText))
ok('each leg keeps its own warning prefix; the old warning text is unchanged',
  /\[pdfdesk:exercise-solve\] the solutions write failed: \$\{errorTextOf\(reason\)\}/u.test(paneText)
  && /\[pdfdesk:chapter-answers\] the canonical solutions write failed: \$\{errorTextOf\(reason\)\}/u.test(paneText))

/**
 * Inner text of the first `{...}` block at or after `from`, skipping string
 * literals and comments so a brace in text cannot close it early.
 * @param {string} text - source text.
 * @param {number} from - search start.
 * @returns {{ body: string, end: number } | null} inner text and end offset.
 */
function balancedBlock(text, from) {
  const open = text.indexOf('{', from)
  if (open < 0) return null
  let depth = 0
  let index = open
  while (index < text.length) {
    const char = text[index]
    const next = text[index + 1]
    if (char === '/' && next === '/') {
      index = text.indexOf('\n', index + 2)
      if (index < 0) return null
      continue
    }
    if (char === '/' && next === '*') {
      index = text.indexOf('*/', index + 2)
      if (index < 0) return null
      index += 2
      continue
    }
    if (char === '\'' || char === '"' || char === '`') {
      const quote = char
      index += 1
      while (index < text.length) {
        if (text[index] === '\\') index += 2
        else if (text[index] === quote) {
          index += 1
          break
        } else index += 1
      }
      continue
    }
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return { body: text.slice(open + 1, index), end: index + 1 }
    }
    index += 1
  }
  return null
}

/* Extract the real postExerciseSolutions helper and writeSolutions callback
   and run them against a fake request: a behavioural seam for the two-leg
   settlement (not only string matching). */
const postStart = paneText.indexOf('function postExerciseSolutions(')
const postBlock = postStart < 0 ? null : balancedBlock(paneText, postStart)
const fnStart = paneText.indexOf('const writeSolutions = useCallback(')
const fnArrow = fnStart < 0 ? -1 : paneText.indexOf('=>', fnStart)
const fnBlock = fnArrow < 0 ? null : balancedBlock(paneText, fnArrow)
ok('the real postExerciseSolutions helper and writeSolutions callback can be extracted from the pane source for the behaviour check',
  postStart >= 0 && postBlock !== null && fnStart >= 0 && fnBlock !== null)
if (postStart >= 0 && postBlock !== null && fnStart >= 0 && fnBlock !== null) {
  const makePostExerciseSolutions = new Function(
    'request', 'errorTextOf', 'CHAPTER_EXERCISES_CHANGED_EVENT', 'window', 'CustomEvent', 'console',
    `return (${paneText.slice(postStart, postBlock.end)})`,
  )
  const makeWriteSolutions = new Function(
    'postExerciseSolutions', 'mounted', 'props', 'setSolutionsMiss', 'markNoteWritten',
    `return (target, body, catalog) => {${fnBlock.body}\n}`,
  )
  const unhandled = []
  const onUnhandled = reason => { unhandled.push(reason) }
  process.on('unhandledRejection', onUnhandled)
  const flush = async () => {
    await new Promise(resolve => setImmediate(resolve))
    await new Promise(resolve => setImmediate(resolve))
  }
  const TARGET = { bookId: BOOK, code: CODE, address: 'thm-exr-1' }
  const FENCE = fenceOf([['thm-exr-1', CANONICAL_BODY_1]])
  /** Run the extracted callback once with the two legs' outcomes and collect what it did. */
  function runWrite({ legacy = 'ok', canonical = 'ok', catalog, mounted = true } = {}) {
    const calls = []
    const events = []
    const warns = []
    const notes = []
    const artifacts = []
    const loads = []
    let miss = new Map([
      ['hit|thm-exr-1', { address: 'thm-exr-1' }],
      ['other|thm-exr-2', { address: 'thm-exr-2' }],
    ])
    const request = (method, path, payload, timeout) => {
      calls.push({ method, path, payload, timeout })
      const outcome = path === 'chapter-exercises/answers' ? canonical : legacy
      return outcome === 'fail'
        ? Promise.reject(new Error(`boom ${path}`))
        : Promise.resolve({ ok: true })
    }
    const props = {
      bookId: BOOK,
      code: CODE,
      onArtifactWritten: () => { artifacts.push(true) },
      loadArtifacts: (...args) => { loads.push(args) },
    }
    const postExerciseSolutions = makePostExerciseSolutions(
      request,
      reason => String(reason !== null && reason !== undefined && reason.message !== undefined ? reason.message : reason),
      'pdfdesk:chapter-exercises-changed',
      { dispatchEvent: event => { events.push(event); return true } },
      class CustomEventStub { constructor(type, init) { this.type = type; this.detail = init === undefined ? undefined : init.detail } },
      { warn: message => { warns.push(String(message)) } },
    )
    const write = makeWriteSolutions(
      postExerciseSolutions,
      { current: mounted },
      props,
      updater => { miss = updater(miss) },
      (...args) => { notes.push(args) },
    )
    write(TARGET, FENCE, catalog)
    return { calls, events, warns, notes, artifacts, loads, miss: () => miss }
  }

  const both = runWrite()
  await flush()
  const paths = both.calls.map(item => item.path).join(',')
  ok('both legs are requested in parallel with the same payload and the 60000 ms timeout',
    both.calls.length === 2 && paths === 'exercise-page,chapter-exercises/answers'
    && both.calls.every(item => item.method === 'POST' && item.timeout === 60000)
    && both.calls[0].payload === both.calls[1].payload
    && both.calls[0].payload.action === 'solutions' && both.calls[0].payload.book === BOOK
    && both.calls[0].payload.code === CODE && both.calls[0].payload.address === 'thm-exr-1'
    && both.calls[0].payload.text === FENCE && !('catalog' in both.calls[0].payload),
    both.calls.map(item => ({ method: item.method, path: item.path, timeout: item.timeout })))
  ok('both succeeding dispatches the changed event once and refreshes note, artifacts, products and the miss row',
    both.events.length === 1 && both.events[0].type === 'pdfdesk:chapter-exercises-changed'
    && JSON.stringify(both.events[0].detail) === JSON.stringify({ bookId: BOOK, code: CODE })
    && both.warns.length === 0
    && JSON.stringify(both.notes) === JSON.stringify([[BOOK, CODE]])
    && both.artifacts.length === 1
    && JSON.stringify(both.loads) === JSON.stringify([[BOOK, CODE, true]])
    && both.miss().size === 1 && both.miss().has('other|thm-exr-2'),
    { events: both.events.length, warns: both.warns, loads: both.loads, miss: [...both.miss().keys()] })

  const withCatalog = runWrite({ catalog: [{ address: 'thm-exr-1', shortTitle: 'x' }] })
  await flush()
  ok('a catalog array rides in the same payload on both legs',
    withCatalog.calls.length === 2
    && withCatalog.calls.every(item => Array.isArray(item.payload.catalog) && item.payload.catalog[0].shortTitle === 'x'))

  const canonicalOnly = runWrite({ legacy: 'fail', canonical: 'ok' })
  await flush()
  ok('old leg failing, canonical leg landing: old warn text stays, the event and refresh still happen',
    canonicalOnly.warns.length === 1
    && canonicalOnly.warns[0] === '[pdfdesk:exercise-solve] the solutions write failed: boom exercise-page'
    && canonicalOnly.events.length === 1 && canonicalOnly.notes.length === 1
    && canonicalOnly.artifacts.length === 1 && canonicalOnly.loads.length === 1
    && canonicalOnly.miss().size === 1,
    { warns: canonicalOnly.warns, events: canonicalOnly.events.length, loads: canonicalOnly.loads.length })

  const legacyOnly = runWrite({ legacy: 'ok', canonical: 'fail' })
  await flush()
  ok('canonical leg failing, old leg landing: only the canonical warning is added, the old refresh still happens',
    legacyOnly.warns.length === 1
    && legacyOnly.warns[0] === '[pdfdesk:chapter-answers] the canonical solutions write failed: boom chapter-exercises/answers'
    && legacyOnly.events.length === 1 && legacyOnly.notes.length === 1
    && legacyOnly.artifacts.length === 1 && legacyOnly.loads.length === 1
    && legacyOnly.miss().size === 1,
    { warns: legacyOnly.warns, events: legacyOnly.events.length, loads: legacyOnly.loads.length })

  const bothFail = runWrite({ legacy: 'fail', canonical: 'fail' })
  await flush()
  ok('both legs failing: two warnings, no event, no refresh, the 收入习题页 row is kept (old failure semantics)',
    bothFail.warns.length === 2
    && bothFail.warns.some(message => message.startsWith('[pdfdesk:exercise-solve] the solutions write failed:'))
    && bothFail.warns.some(message => message.startsWith('[pdfdesk:chapter-answers]'))
    && bothFail.events.length === 0 && bothFail.notes.length === 0
    && bothFail.artifacts.length === 0 && bothFail.loads.length === 0
    && bothFail.miss().size === 2,
    { warns: bothFail.warns, events: bothFail.events.length })

  const unmounted = runWrite({ mounted: false })
  await flush()
  ok('an unmounted pane still writes and broadcasts the change, but skips its own refresh',
    unmounted.calls.length === 2
    && unmounted.events.length === 1
    && unmounted.events[0].type === 'pdfdesk:chapter-exercises-changed'
    && JSON.stringify(unmounted.events[0].detail) === JSON.stringify({ bookId: BOOK, code: CODE })
    && unmounted.notes.length === 0 && unmounted.artifacts.length === 0
    && unmounted.loads.length === 0 && unmounted.miss().size === 2,
    { calls: unmounted.calls.length, events: unmounted.events.length, notes: unmounted.notes.length, loads: unmounted.loads.length })

  ok('no leg left an unhandled rejection in any of the five outcomes', unhandled.length === 0,
    unhandled.map(reason => String(reason)))
  process.off('unhandledRejection', onUnhandled)
}

/* ===================================== ChapterEntries: 过往产物 filtering == */
const store = new Map()
globalThis.window = {
  localStorage: {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  },
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() { return true },
  setTimeout: () => 0,
  clearTimeout() {},
  setInterval: () => 0,
  clearInterval() {},
}
globalThis.Event = class Event {
  constructor(type) { this.type = type }
}
const { bindLocale, en, zh } = await import('../src/client/shared/locale.js')
bindLocale({ bind: () => key => zh[key] ?? en[key] ?? key }, 'pdfdesk')
const { ChapterEntries, legacyExerciseArtifactOf, withoutLegacyExerciseArtifacts } = await import('../src/client/features/artifacts/artifacts.js')
const artifactsText = readFileSync(new URL('../src/client/features/artifacts/artifacts.js', import.meta.url), 'utf8')

ok('the old-exercise file-name rule matches 习题 and English exercise(s), case-insensitively, on name or stem',
  legacyExerciseArtifactOf({ name: '一本书 第二章 习题一 解答.html' }) === true
  && legacyExerciseArtifactOf({ name: '一本书 第二章 习题一 解答.pdf' }) === true
  && legacyExerciseArtifactOf({ name: 'book1 c01 Exercises 2.pdf' }) === true
  && legacyExerciseArtifactOf({ name: 'book1 c01 exercise-3.md' }) === true
  && legacyExerciseArtifactOf({ stem: '习题二 解答' }) === true
  && legacyExerciseArtifactOf({ name: '一本书 第二章 笔记.md' }) === false
  && legacyExerciseArtifactOf({ name: '一本书 第二章 导读.pdf' }) === false
  && legacyExerciseArtifactOf(null) === false)

const mixedItems = [
  { name: '一本书 第二章 习题一 解答.html', kind: 'html', size: 10, mtime: 1000 },
  { name: '一本书 第二章 习题一 解答.md', kind: 'text', size: 10, mtime: 1000 },
  { name: '一本书 第二章 习题一 解答.pdf', kind: 'pdf', size: 10, mtime: 1000 },
  { name: 'book1 c02 Exercises 2 解答.pdf', kind: 'pdf', size: 10, mtime: 1000 },
  { name: 'book1 c02 exercise 3.html', kind: 'html', size: 10, mtime: 1000 },
  { name: '一本书 第二章 笔记.md', kind: 'text', size: 10, mtime: 1000 },
  { name: '一本书 第二章 笔记.pdf', kind: 'pdf', size: 10, mtime: 1000 },
  { name: '一本书 第二章 导读.pdf', kind: 'pdf', size: 10, mtime: 1000 },
  { name: '一本书 第二章 杂记.html', kind: 'html', size: 10, mtime: 1000 },
]
const listingState = {
  phase: 'ready', items: mixedItems, products: { '一本书 第二章 笔记': { sessionId: 's1' } },
  dir: '/x', missing: false, truncated: false,
}
const stripped = withoutLegacyExerciseArtifacts(listingState)
ok('the filter returns a copy without the old exercise rows and leaves the original state untouched',
  stripped !== listingState && listingState.items.length === 9 && stripped.items.length === 4
  && stripped.items.every(item => /笔记|导读|杂记/u.test(item.name))
  && stripped.phase === 'ready' && stripped.dir === '/x' && stripped.truncated === false
  && stripped.products === listingState.products,
  { original: listingState.items.length, kept: stripped.items.length })
const cleanState = { phase: 'ready', items: [{ name: '一本书 第二章 笔记.md', kind: 'text' }] }
ok('a state with no old exercise rows is passed through as the same object (on), and undefined stays undefined',
  withoutLegacyExerciseArtifacts(cleanState) === cleanState && withoutLegacyExerciseArtifacts(undefined) === undefined)

const noop = () => {}
const chapter = { code: 'c01', title: '第二章', file: 'book1_c01_p1-3', pages: '1-3' }
// `expanded: true` is the one optional first-render prop ChapterFiles grew for
// this SSR check: the real page still starts with 过往产物 folded, so the test
// asks for the rows to be rendered to read them. The collapsed default is
// pinned by the existing chapter-exercise-gating render (which passes no prop).
const entriesBase = {
  bookId: BOOK, bookTitle: '一本书', chapter, code: CODE,
  state: listingState, expanded: true,
  sessionIndex: { loaded: true, knownIds: new Set(), byChapter: new Map() },
  onOpen: noop, onNewSession: noop, onOpenNotebook: noop, onRetry: noop, onReload: noop,
  onRender: noop, onPrint: noop, onTrashArtifact: noop, onReveal: noop, onCopyPath: noop,
  registerRef: noop, registerFileRef: noop, onTraceProducts: noop,
}
const entriesOn = renderToStaticMarkup(createElement(ChapterEntries, { ...entriesBase, figureAddon: true }))
const entriesOff = renderToStaticMarkup(createElement(ChapterEntries, entriesBase))
const entriesDefault = renderToStaticMarkup(createElement(ChapterEntries, { ...entriesBase, figureAddon: true, expanded: undefined }))
ok('addon on: 过往产物 keeps every old exercise product (html, md, pdf) for user-added/copied/screenshot problems',
  entriesOn.includes('一本书 第二章 习题一 解答.html') && entriesOn.includes('一本书 第二章 习题一 解答.md')
  && entriesOn.includes('习题一 解答.pdf') && entriesOn.includes('Exercises 2') && entriesOn.includes('exercise 3'),
  entriesOn.slice(entriesOn.indexOf('md-artifacts'), entriesOn.indexOf('md-artifacts') + 700))
ok('addon on: the other products stay too; 章节习题 / 笔记 / 白纸 are present and the old per-section quick rows are replaced',
  entriesOn.includes('一本书 第二章 笔记') && entriesOn.includes('一本书 第二章 导读') && entriesOn.includes('一本书 第二章 杂记')
  && entriesOn.includes('md-chapter-exercise-textbook') && entriesOn.includes('>章节习题</button>')
  && entriesOn.includes('data-chapter-entry="notes"') && entriesOn.includes('md-chapter-blanks')
  && !entriesOn.includes('md-chapter-exercise-open') && !entriesOn.includes('md-chapter-exercise-start')
  && entriesOn.includes('6 个产物 · 9 个文件'),
  { notes: entriesOn.includes('一本书 第二章 笔记'), guide: entriesOn.includes('一本书 第二章 导读'), blanks: entriesOn.includes('md-chapter-blanks') })
ok('with the add-on off the unified 章节习题 entry and retained 产物 are identical; old quick-open rows are not restored',
  entriesOff.includes('一本书 第二章 习题一 解答') && entriesOff.includes('Exercises 2') && entriesOff.includes('exercise 3')
  && entriesOff.includes('一本书 第二章 笔记') && entriesOff.includes('一本书 第二章 导读') && entriesOff.includes('一本书 第二章 杂记')
  && entriesOff.includes('md-chapter-exercise-textbook') && entriesOff.includes('>章节习题</button>')
  && !entriesOff.includes('md-chapter-exercise-open') && !entriesOff.includes('md-chapter-exercise-start')
  && entriesOff.includes('6 个产物 · 9 个文件'),
  entriesOff.slice(entriesOff.indexOf('md-artifacts'), entriesOff.indexOf('md-artifacts') + 500))
ok('without the expanded prop the complete unfiltered 产物 list starts folded: 6 products / 9 files header, no file rows, 展开 offered',
  !entriesDefault.includes('一本书 第二章 笔记') && !entriesDefault.includes('一本书 第二章 导读')
  && !entriesDefault.includes('习题一 解答') && !entriesDefault.includes('Exercises 2')
  && entriesDefault.includes('过往产物') && entriesDefault.includes('md-chapter-blanks')
  && entriesDefault.includes('6 个产物 · 9 个文件') && entriesDefault.includes('>展开</button>'),
  { notes: entriesDefault.includes('一本书 第二章 笔记'), ex: entriesDefault.includes('习题一 解答'), past: entriesDefault.includes('过往产物'), blanks: entriesDefault.includes('md-chapter-blanks') })
ok('ChapterEntries passes the unfiltered state to 过往产物 and never folds or deletes exercise products',
  /h\(ChapterFiles, \{ \.\.\.props, state, title: format\('pastArtifacts'\) \}\)/u.test(artifactsText)
  && !/pastState\s*=\s*figureAddon\s*\?\s*withoutLegacyExerciseArtifacts/u.test(artifactsText)
  && !/removeItem|unlink|trashArtifact\(/u.test(artifactsText.slice(artifactsText.indexOf('function ChapterEntries'), artifactsText.indexOf('function PreviewPane'))))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAPTER ANSWERS FAILED (${failures})`)
  process.exit(1)
}
console.log('chapter answers ok')
