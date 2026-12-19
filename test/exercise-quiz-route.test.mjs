/**
 * 片 A: the `note-html` → background exercise-index trigger and its add-on gate.
 *
 *   node test/exercise-quiz-route.test.mjs
 *
 * Plain Node, a throwaway library and synthetic source/sidecars. The checks:
 *
 *   - with no `math-figure` extension (no registry, another extension, or a
 *     registry without `has`) the page is unchanged and nothing is scheduled,
 *     no `.pdfdesk/exercises` folder is created;
 *   - with `math-figure` registered the handler answers 200 immediately without
 *     awaiting the refresh (a never-settling schedule still returns), the
 *     response HTML is the same as before, and after `idle()` the canonical
 *     index exists with the synthetic questions and the legacy md answer;
 *   - the pre-existing notebook, source record and `产物/` listing are unchanged
 *     by the GET (the index lives under `.pdfdesk/exercises`, not `产物/`);
 *   - a scheduled refresh that rejects or throws, and a registry whose `has`
 *     throws, only warn and never change the response.
 *
 * The real c02/c18 numbers are checked out-of-tree against a read-only library;
 * this file contains no real book path or personal data.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/exercise-quiz-route
 */
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { resolveChapter } from '../src/host/artifacts.js'
import { buildSourceRecord } from '../src/host/chapter-source.js'
import { chapterTextPath } from '../src/host/chapter-text.js'
import { createExtensionRegistry } from '../src/host/extensions.js'
import { createExerciseQuizService } from '../src/host/exercise-quiz-service.js'
import { chapterQuizHash, chapterQuizPath, readChapterQuiz } from '../src/host/exercise-quiz.js'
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

/** A response object `sendNoteHtml`/`fail` can write to. */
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

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-exercise-quiz-route-'))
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

  // A usable chapter text + a fresh stored source: `readNotePreviewSource` chooses
  // the text layer and reuses the stored record, exactly like the real page.
  await put(chapterTextPath(libraryDir, BOOK, CODE), CHAPTER_TEXT)
  const built = buildSourceRecord({ book: BOOK, code: CODE, text: CHAPTER_TEXT, provider: 'text', quality: 'ok', pdf: null })
  built.updatedAt = Date.now() + 5000
  await writeSource(library, BOOK, CODE, built)
  await writeNotebook(library, BOOK, CODE, {
    format: 1,
    version: 1,
    book: BOOK,
    code: CODE,
    updatedAt: 1,
    cards: [],
    prune: [],
  })

  // One legacy md product: a valid `.addresses.json` anchors one `::: prf` to
  // the first current exercise address, so the background index has an answer
  // to merge and `exerciseProductsOf` discovers it the usual way.
  const legacyDir = join(artifactDir, BOOK, CODE)
  const legacyMdPath = join(legacyDir, `${LEGACY_STEM}.md`)
  const legacyMarkdown = ['## 第 1 题', '', '::: stmt', '合成题干。', ':::', '', '::: prf', LEGACY_BODY, ':::', ''].join('\n')
  await put(legacyMdPath, legacyMarkdown)
  const legacyInfo = await stat(legacyMdPath)
  await put(join(legacyDir, `${LEGACY_STEM}.addresses.json`), JSON.stringify({
    format: 1,
    book: BOOK,
    code: CODE,
    source: { size: legacyInfo.size, mtimeMs: Math.round(legacyInfo.mtimeMs) },
    items: [{ headingIndex: 0, address: 'thm-exr-1' }],
  }, null, 2))

  const notebookPath = notebookFile(library, BOOK, CODE)
  const sourcePath = sourceFile(library, BOOK, CODE)
  const notebookBefore = await readFile(notebookPath, 'utf8')
  const sourceBefore = await readFile(sourcePath, 'utf8')
  const artifactsBefore = (await readdir(legacyDir)).sort()
  const exercisesRoot = join(libraryDir, '.pdfdesk', 'exercises')
  const indexPath = chapterQuizPath(library, BOOK, CODE)

  /** Build the note-html route harness. */
  function makeHarness(options = {}) {
    const context = {
      config: { dataDir, toolsDir: join(dataDir, 'tools') },
      options,
      catalog: async () => catalog,
      activeLibrary: async () => library,
      chapterFromQuery: async url => {
        const match = resolveChapter(catalog, url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
        if (match.ok) return match
        return { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
      },
    }
    const routes = createNoteRoutes(context)
    return { context, routes, route: routes.find(item => item.path === '/pdfdesk/note-html') }
  }

  /** One GET /pdfdesk/note-html. */
  async function getNoteHtml(harness, query = `?book=${BOOK}&code=${CODE}`) {
    const response = fakeResponse()
    await harness.route.handler(
      { method: 'GET', headers: {}, socket: { remoteAddress: '127.0.0.1' } },
      response,
      new URL(`http://127.0.0.1/pdfdesk/note-html${query}`),
    )
    return response
  }

  /* ------------------------------------------------- gate off (default) -- */

  {
    const harness = makeHarness()
    const response = await getNoteHtml(harness)
    ok('note-html still answers 200 with no extension registry', response.statusCode === 200 && response.text.startsWith('<!doctype html'), { status: response.statusCode })
    ok('with the gate off no .pdfdesk/exercises folder or index is created',
      !(await exists(exercisesRoot)) && !(await exists(indexPath)), { exercisesRoot, indexPath })
  }

  let baselineText = ''
  {
    // No registry at all, with a spy service: the response is the baseline and
    // schedule is never called.
    const calls = []
    const spy = {
      schedule(input) { calls.push(input); return Promise.resolve({ ok: true }) },
      ensure(input) { calls.push(input); return Promise.resolve({ ok: true }) },
      idle() { return Promise.resolve() },
    }
    const harness = makeHarness({ exerciseQuiz: spy })
    const response = await getNoteHtml(harness)
    baselineText = response.text
    ok('no registry: schedule is not called and no folder appears',
      response.statusCode === 200 && calls.length === 0 && !(await exists(exercisesRoot)),
      { status: response.statusCode, calls: calls.length, exists: await exists(exercisesRoot) })
  }

  // 2026-12-19 (片 B): with math-figure registered the note page no longer
  // offers the old 习题 rows / 生成解答 circle — the chapter page's 课本习题
  // entry is the exercise entrance from then on. The gate-off baseline above
  // stays byte-identical; the gate-on page is compared against its own
  // baseline below. Capture it once before the schedule-failure cases, which
  // all serve the same (empty) notebook.
  let onGateText = ''
  {
    const registry = createExtensionRegistry()
    registry.register({ id: 'math-figure', noteActions: [], pageActions: [] })
    const spy = {
      schedule() { return Promise.resolve({ ok: true }) },
      idle() { return Promise.resolve() },
    }
    const response = await getNoteHtml(makeHarness({ extensions: registry, exerciseQuiz: spy }))
    onGateText = response.text
    const buttonPattern = /<button[^>]*data-pdfdesk-action="exercise-solve"/gu
    const offButtons = (baselineText.match(buttonPattern) ?? []).length
    const onButtons = (onGateText.match(buttonPattern) ?? []).length
    ok('gate on: the old 习题 rows and their 生成解答 circle disappear from the note page',
      response.statusCode === 200
      && offButtons > 0 && onButtons === 0
      && baselineText.includes('data-pdfdesk-exercises=')
      && !onGateText.includes('data-pdfdesk-exercises='),
      { status: response.statusCode, offButtons, onButtons, offHasExercises: baselineText.includes('data-pdfdesk-exercises='), onHasExercises: onGateText.includes('data-pdfdesk-exercises=') })
    ok('gate on: the note page still carries the rest of the chapter (other skeleton rows stay)',
      onGateText.includes('pdfdesk-co--skeleton') && onGateText.includes('定义 1.1'))
  }

  {
    // A registry that holds another extension is still the gate off for math-figure.
    const calls = []
    const spy = {
      schedule(input) { calls.push(input); return Promise.resolve({ ok: true }) },
      idle() { return Promise.resolve() },
    }
    const registry = createExtensionRegistry()
    registry.register({ id: 'other-addon', noteActions: [], pageActions: [] })
    const harness = makeHarness({ extensions: registry, exerciseQuiz: spy })
    const response = await getNoteHtml(harness)
    ok('another add-on registered is not the math-figure gate: no schedule, no folder',
      response.statusCode === 200 && calls.length === 0 && !(await exists(exercisesRoot)),
      { status: response.statusCode, calls: calls.length })
  }

  {
    // A registry without has() (an old/hand-made one) is off, never a crash.
    const calls = []
    const spy = {
      schedule(input) { calls.push(input); return Promise.resolve({ ok: true }) },
      idle() { return Promise.resolve() },
    }
    const harness = makeHarness({ extensions: { noteActions: () => [], pageActions: () => [] }, exerciseQuiz: spy })
    const response = await getNoteHtml(harness)
    ok('a registry without has() reads as gate off and never throws',
      response.statusCode === 200 && calls.length === 0, { status: response.statusCode, calls: calls.length })
  }

  {
    // has() throwing must not break the page either.
    const calls = []
    const spy = {
      schedule(input) { calls.push(input); return Promise.resolve({ ok: true }) },
      idle() { return Promise.resolve() },
    }
    const harness = makeHarness({ extensions: { has() { throw new Error('bad registry') }, noteActions: () => [], pageActions: () => [] }, exerciseQuiz: spy })
    const response = await getNoteHtml(harness)
    ok('a throwing extensions.has() is treated as gate off (200, no schedule)',
      response.statusCode === 200 && calls.length === 0, { status: response.statusCode, calls: calls.length })
  }

  /* ------------------------------------------- gate on: never awaited -- */

  {
    const calls = []
    const inputs = []
    const spy = {
      schedule(input) { calls.push(input); inputs.push(input); return new Promise(() => {}) },
      idle() { return Promise.resolve() },
    }
    const registry = createExtensionRegistry()
    registry.register({ id: 'math-figure', noteActions: [], pageActions: [] })
    const harness = makeHarness({ extensions: registry, exerciseQuiz: spy })
    const response = await Promise.race([
      getNoteHtml(harness),
      new Promise(resolve => setTimeout(() => resolve(null), 500)),
    ])
    ok('with math-figure registered the handler answers without awaiting the scheduled refresh',
      response !== null && response.statusCode === 200, response === null ? 'handler did not return within 500ms' : response.statusCode)
    ok('the scheduled refresh is called once with the chapter, source, chosen text and discovered products',
      calls.length === 1
      && inputs[0].book === BOOK && inputs[0].code === CODE
      && inputs[0].library === library
      && inputs[0].source?.theorems?.some(theorem => theorem.kind === 'exr')
      && typeof inputs[0].chosen?.text === 'string' && inputs[0].chosen.text === CHAPTER_TEXT
      && Array.isArray(inputs[0].products) && inputs[0].products.length === 1
      && inputs[0].products[0].stem === LEGACY_STEM
      && JSON.stringify(inputs[0].products[0].addresses) === '["thm-exr-1"]',
      calls.length === 1 ? { book: inputs[0].book, code: inputs[0].code, chosen: typeof inputs[0].chosen?.text, products: inputs[0].products?.map(product => product.stem) } : { calls: calls.length })
    ok('a pending schedule leaves the gate-on response bytes identical to its baseline and creates nothing by itself',
      response !== null && response.text === onGateText && !(await exists(exercisesRoot)),
      { same: response !== null && response.text === onGateText, exists: await exists(exercisesRoot) })
  }

  /* --------------------------------------------- gate on: failure only warns -- */

  {
    const captured = []
    const originalWarn = console.warn
    console.warn = (...args) => { captured.push(args.map(String).join(' ')) }
    try {
      const registry = createExtensionRegistry()
      registry.register({ id: 'math-figure', noteActions: [], pageActions: [] })
      const rejecting = { schedule() { return Promise.reject(new Error('background boom')) }, idle() { return Promise.resolve() } }
      const response = await getNoteHtml(makeHarness({ extensions: registry, exerciseQuiz: rejecting }))
      await new Promise(resolve => setTimeout(resolve, 30))
      ok('a rejected background schedule only warns; the page is still 200 and unchanged',
        response.statusCode === 200 && response.text === onGateText
        && captured.some(line => line.includes('background boom'))
        && captured.some(line => line.startsWith('[pdfdesk:exercise-quiz] background refresh failed')),
        { status: response.statusCode, captured })

      captured.length = 0
      const throwing = { schedule() { throw new Error('sync boom') }, idle() { return Promise.resolve() } }
      const responseSync = await getNoteHtml(makeHarness({ extensions: registry, exerciseQuiz: throwing }))
      ok('a synchronously throwing schedule also only warns; the page is still 200 and unchanged',
        responseSync.statusCode === 200 && responseSync.text === onGateText
        && captured.some(line => line.includes('sync boom')),
        { status: responseSync.statusCode, captured })
    } finally {
      console.warn = originalWarn
    }
    ok('failed schedules leave no .pdfdesk/exercises folder or index behind',
      !(await exists(exercisesRoot)) && !(await exists(indexPath)),
      { exercisesRoot, indexPath })
  }

  /* -------------------------------------- gate on: real service writes index -- */

  {
    const warnings = []
    const service = createExerciseQuizService({ warn: message => warnings.push(message) })
    const registry = createExtensionRegistry()
    registry.register({ id: 'math-figure', noteActions: [], pageActions: [] })
    const response = await getNoteHtml(makeHarness({ extensions: registry, exerciseQuiz: service }))
    ok('with math-figure registered the real schedule answers 200 with the gate-on note page',
      response.statusCode === 200 && response.text === onGateText,
      { status: response.statusCode, same: response.text === onGateText, warnings })
    ok('the index folder does not exist before the background job runs', !(await exists(indexPath)))

    await service.idle()
    const index = await readChapterQuiz({ library, book: BOOK, code: CODE })
    ok('after idle() the canonical index is on disk under .pdfdesk/exercises',
      await exists(indexPath) && index !== null,
      { indexPath, index: index === null ? null : index.hash })
    ok('the index holds every current exr of the synthetic source (3 groups, 6 questions)',
      index !== null && index.groups.length === 3 && index.questions.length === 6
      && JSON.stringify(index.groups.map(group => group.label)) === '["习题一","习题二","习题三"]'
      && index.questions.every(question => question.statement !== '合成题干。'),
      index === null ? null : { groups: index.groups.map(group => group.label), questions: index.questions.length })
    ok('the legacy md product answer is merged by its address into the index',
      index !== null && Object.keys(index.answers).length === 1
      && index.answers['thm-exr-1']?.body === LEGACY_BODY
      && index.answers['thm-exr-1']?.origin === 'md',
      index === null ? null : index.answers)
    ok('the stored hash is the content hash of the stored index',
      index !== null && index.hash === chapterQuizHash(index)
      && index.source.parserVersion === built.parserVersion
      && index.source.sha256.length === 64,
      index === null ? null : { hash: index.hash, source: index.source })
    ok('the index is not in 产物/ and does not add an artifact row',
      JSON.stringify((await readdir(legacyDir)).sort()) === JSON.stringify(artifactsBefore),
      { before: artifactsBefore, after: await readdir(legacyDir) })
    ok('the background refresh wrote exactly index.json under its chapter folder',
      JSON.stringify(await readdir(join(exercisesRoot, BOOK, CODE))) === '["index.json"]',
      await readdir(join(exercisesRoot, BOOK, CODE)))
    ok('GET note-html left the notebook and the source record byte-for-byte unchanged',
      await readFile(notebookPath, 'utf8') === notebookBefore
      && await readFile(sourcePath, 'utf8') === sourceBefore,
      { notebookSame: await readFile(notebookPath, 'utf8') === notebookBefore, sourceSame: await readFile(sourcePath, 'utf8') === sourceBefore })
    ok('the real background refresh produced no warning', warnings.length === 0, warnings)

    // A second note-html open refreshes the same index: hash-unchanged, no rewrite.
    const beforeIndex = await readFile(indexPath, 'utf8')
    const again = await getNoteHtml(makeHarness({ extensions: registry, exerciseQuiz: service }))
    await service.idle()
    ok('a second note-html open rebuilds to the same hash and writes nothing',
      again.statusCode === 200
      && await readFile(indexPath, 'utf8') === beforeIndex
      && warnings.length === 0,
      { status: again.statusCode, warnings })
  }

  ok('at the very end the notebook and the source are still byte-for-byte unchanged',
    await readFile(notebookPath, 'utf8') === notebookBefore
    && await readFile(sourcePath, 'utf8') === sourceBefore)
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`EXERCISE QUIZ ROUTE FAILED (${failures})`)
  process.exit(1)
}
console.log('exercise quiz route ok')
