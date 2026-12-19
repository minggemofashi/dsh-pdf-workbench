/**
 * Unified chapter exercise collection — eager files and linked note rows.
 *
 *   node test/exercise-quiz-route.test.mjs
 *
 * `GET note-html` now prepares the canonical exercise index before projecting
 * the note, independently of the optional illustration add-on, and warms the
 * deterministic chapter HTML. Every source exercise group therefore has a
 * link into 章节习题 even when no old product exists. Source, notebook and
 * `产物/` stay untouched. Plain Node, a throwaway library, no real model.
 */
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { resolveChapter } from '../src/host/artifacts.js'
import { buildSourceRecord } from '../src/host/chapter-source.js'
import { chapterTextPath } from '../src/host/chapter-text.js'
import { createExtensionRegistry } from '../src/host/extensions.js'
import { chapterQuizHash, readChapterQuiz } from '../src/host/exercise-quiz.js'
import { createNoteRoutes } from '../src/host/routes/notes.js'
import { notebookFile, writeNotebook } from '../src/host/stores/notebook.js'
import { sourceFile, writeSource } from '../src/host/stores/source.js'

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
async function exists(path) {
  try { await stat(path); return true } catch { return false }
}
function fakeResponse() {
  const response = {
    statusCode: 0, headers: {}, writableEnded: false, destroyed: false,
    writeHead(status, headers) { response.statusCode = status; response.headers = headers },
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
async function put(path, text) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text, 'utf8')
}
async function waitFor(check, ms = 5000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return true
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  return false
}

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
  const catalog = { books: [{ id: BOOK, dir: BOOK, title: '一本书', chapters: [{ code: CODE, title: '第二章', file: `${BOOK}_${CODE}_p1-3`, from: 1, to: 3 }] }] }
  const library = { id: 'lib', name: '测试库', libraryDir, fragmentDir, artifactDir }
  await put(chapterTextPath(libraryDir, BOOK, CODE), CHAPTER_TEXT)
  const built = buildSourceRecord({ book: BOOK, code: CODE, text: CHAPTER_TEXT, provider: 'text', quality: 'ok', pdf: null })
  built.updatedAt = Date.now() + 5000
  await writeSource(library, BOOK, CODE, built)
  await writeNotebook(library, BOOK, CODE, { format: 1, version: 1, book: BOOK, code: CODE, updatedAt: 1, cards: [], prune: [] })
  const legacyDir = join(artifactDir, BOOK, CODE)
  const legacyMdPath = join(legacyDir, `${LEGACY_STEM}.md`)
  const legacyMarkdown = ['## 第 1 题', '', '::: stmt', '合成题干。', ':::', '', '::: prf', LEGACY_BODY, ':::', ''].join('\n')
  await put(legacyMdPath, legacyMarkdown)
  const legacyInfo = await stat(legacyMdPath)
  await put(join(legacyDir, `${LEGACY_STEM}.addresses.json`), JSON.stringify({
    format: 1, book: BOOK, code: CODE, source: { size: legacyInfo.size, mtimeMs: Math.round(legacyInfo.mtimeMs) },
    items: [{ headingIndex: 0, address: 'thm-exr-1' }],
  }, null, 2))
  const notebookPath = notebookFile(library, BOOK, CODE)
  const sourcePath = sourceFile(library, BOOK, CODE)
  const notebookBefore = await readFile(notebookPath, 'utf8')
  const sourceBefore = await readFile(sourcePath, 'utf8')
  const artifactsBefore = (await readdir(legacyDir)).sort()
  const exercisesRoot = join(libraryDir, '.pdfdesk', 'exercises')
  const chapterDir = join(exercisesRoot, BOOK, CODE)

  function makeHarness(options = {}) {
    const context = {
      config: { dataDir, toolsDir: join(dataDir, 'tools') }, options,
      catalog: async () => catalog, activeLibrary: async () => library,
      chapterFromQuery: async url => {
        const match = resolveChapter(catalog, url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
        return match.ok ? match : { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
      },
    }
    const routes = createNoteRoutes(context)
    return { routes, route: routes.find(item => item.path === '/pdfdesk/note-html') }
  }
  async function getNoteHtml(harness) {
    const response = fakeResponse()
    await harness.route.handler(
      { method: 'GET', headers: {}, socket: { remoteAddress: '127.0.0.1' } }, response,
      new URL(`http://127.0.0.1/pdfdesk/note-html?book=${BOOK}&code=${CODE}`),
    )
    return response
  }
  const rowsIn = text => (text.match(/data-pdfdesk-action="open-exercise" data-pdfdesk-link="__textbook-exercises__~/gu) ?? []).length
  const rowSnippet = text => (text.match(/.{0,60}__textbook-exercises__~.{0,180}/gu) ?? []).slice(0, 4)

  ok('the exercise integration is core UI and no longer checks the illustration add-on', !(await exists(exercisesRoot)))
  const response = await getNoteHtml(makeHarness())
  ok('note-html answers 200 with no add-on registry at all', response.statusCode === 200 && response.text.startsWith('<!doctype html'), response.statusCode)
  const index = await readChapterQuiz({ library, book: BOOK, code: CODE })
  ok('the canonical chapter exercise index is already on disk when the note page returns',
    index !== null && Array.isArray(index.groups) && index.groups.length >= 2 && index.questions.length >= 4
    && index.hash === chapterQuizHash(index), index === null ? null : { groups: index.groups.length, questions: index.questions.length })
  const htmlReady = await waitFor(() => exists(join(chapterDir, 'chapter.html')))
  const pageText = htmlReady ? await readFile(join(chapterDir, 'chapter.html'), 'utf8') : ''
  ok('the deterministic chapter overview HTML is also pre-warmed in the background, not delayed until a click',
    htmlReady && pageText.includes('data-textbook-view="home"') && pageText.includes('class="cx-galaxy"')
    && pageText.includes('章节习题'))
  ok('the note page renders one jump row per collected source group, linked to the one 章节习题 tab',
    rowsIn(response.text) > 0 && rowsIn(response.text) === index.groups.length
    && response.text.includes('章节习题')
    && response.text.includes('data-pdfdesk-action="open-exercise"'), { rows: rowsIn(response.text), groups: index.groups.length, snippets: rowSnippet(response.text), hasText: response.text.includes('章节习题') })
  ok('the row link is synthetic and safe, not an old artifact filename; the legacy product is still listed untouched in 产物',
    response.text.includes('__textbook-exercises__~') && !response.text.includes('md-chapter-exercise-open')
    && JSON.stringify((await readdir(legacyDir)).sort()) === JSON.stringify(artifactsBefore))
  ok('warming exercises never edits the chapter source or notebook',
    await readFile(notebookPath, 'utf8') === notebookBefore && await readFile(sourcePath, 'utf8') === sourceBefore)

  // The optional add-on neither removes these rows nor changes the links.
  const registry = createExtensionRegistry()
  registry.register({ id: 'math-figure', noteActions: [], pageActions: [] })
  const withAddon = await getNoteHtml(makeHarness({ extensions: registry }))
  ok('with math-figure registered the same canonical rows remain (no hiding old-style note rows)',
    withAddon.statusCode === 200 && rowsIn(withAddon.text) === index.groups.length
    && withAddon.text.includes('章节习题'), { rows: rowsIn(withAddon.text), status: withAddon.statusCode, snippets: rowSnippet(withAddon.text) })

  const htmlFiles = (await readdir(chapterDir)).sort()
  ok('the chapter exercise folder contains the canonical index, warm overview and all generated old-bank section pages, not files in 产物',
    JSON.stringify(htmlFiles) === JSON.stringify(['bank.meta.json', 'chapter.html', 'index.json', 'sections'])
    && JSON.stringify((await readdir(join(chapterDir, 'sections'))).sort()) === JSON.stringify(['section-01.html', 'section-02.html', 'section-03.html'])
    && (await readFile(join(chapterDir, 'sections', 'section-01.html'), 'utf8')).includes('data-bank-root'), htmlFiles)
  const routeSource = await readFile(new URL('../src/host/routes/notes.js', import.meta.url), 'utf8')
  const taskSource = await readFile(new URL('../src/host/note-task.js', import.meta.url), 'utf8')
  ok('successful note generation eagerly invokes the same exercise warmer through afterNoteReady',
    /afterNoteReady: \(\) => warmChapterExercises\(match\)/u.test(routeSource)
    && /task\.state === 'done' && typeof task\.afterNoteReady === 'function'/u.test(taskSource)
    && /await task\.afterNoteReady\(\{ book, code, taskId: task\.id \}\)/u.test(taskSource))
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`EXERCISE QUIZ ROUTE FAILED (${failures})`)
  process.exit(1)
}
console.log('exercise quiz route ok')
