/**
 * The AI exercise-batch bridge `pdfdesk_exercise_batch`.
 *
 *   node test/exercise-batch.test.mjs
 *
 * Plain Node, temporary libraries, fake agents/session logs. No model, OCR or
 * real library is touched. The checks pin:
 *   - the request text is the browser's exercise-solve request (minus the
 *     optional legacy-product line) and the prompt contract matches the client
 *     locale;
 *   - chapter/section/printed-number resolution never guesses an address and
 *     reports unprepared chapters as preparable;
 *   - plan/check are read-only and call no model; plan does not create prefix,
 *     OCR, canonical index or page;
 *   - prepare (after explicit user confirmation) OCRs only missing pages,
 *     reuses existing OCR/prefix, builds canonical index/page, is idempotent,
 *     and stops on OCR/quality/credential/prefix failure without retries;
 *   - run uses fresh per-group sessions, sends only that group's addresses,
 *     writes the canonical index through the shared merge, re-reads it, and
 *     never overwrites existing answers or metadata;
 *   - failure modes (no fence, wrong address, missing metadata, failed turn,
 *     timeout, concurrent answer conflict) do not report success;
 *   - the tool's own sessions are excluded from the tool (grant and deny) and
 *     general chats keep the read-only path.
 *
 * @module dsh-pdf-workbench/test/exercise-batch
 */
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { htmlActRequest } from '../src/client/features/chat/pane.js'
import {
  extractExerciseMetaFence as clientExtractExerciseMetaFence,
  extractSolutionsFence as clientExtractSolutionsFence,
} from '../src/client/features/chat/solutions.js'
import { BRANCH_TOOL_ALLOW } from '../src/host/base-session.js'
import {
  buildChapterBrief,
  buildExerciseSolvePrompt,
  createExerciseBatchTool,
  EXERCISE_BATCH_TOOL_NAME,
  EXERCISE_SOLVE_CONTRACT,
  exerciseSolveRequirement,
  extractExerciseMetaFence,
  extractSolutionsFence,
  normalizeQuestionList,
  resolveBookInCatalog,
  resolveChapterInBook,
  resolveSectionGroup,
} from '../src/host/exercise-batch-tool.js'
import { createChapterExerciseService, chapterExercisePaths } from '../src/host/chapter-exercise-service.js'
import { createExerciseQuizService } from '../src/host/exercise-quiz-service.js'
import { chapterQuizHash, readChapterQuiz, writeChapterQuiz } from '../src/host/exercise-quiz.js'
import { formatOcrMarkdown, missingOcrPages, OCR_CNY_PER_PAGE, OCR_ENGINE, ocrPaths, writeOcr } from '../src/host/ocr.js'
import { TOOL_NAMES } from '../src/host/tools.js'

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
  console.log(`FAIL  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`)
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

/** Write a UTF-8 text file, creating its directory. */
async function put(path, text) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text, 'utf8')
}

/** A short abort-aware wait used by the fake sessions. */
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/* ----------------------------------------------------------- pure checks -- */

// The client locale is a client module; its import is safe in Node but pull the
// dictionary after the pieces that need a window-like shell.
globalThis.window = {
  localStorage: { getItem: () => null, setItem: () => {} },
  addEventListener() {},
  removeEventListener() {},
}
const { zh } = await import('../src/client/shared/locale.js')
ok('the Host solve contract is exactly the client zh solve-routing paragraph',
  EXERCISE_SOLVE_CONTRACT === zh.exerciseContract.split('\n\n')[0],
  { host: EXERCISE_SOLVE_CONTRACT.slice(0, 40), client: zh.exerciseContract.slice(0, 40) })

const sampleGroup = ['thm-exr-1', 'thm-exr-2', 'thm-exr-3', 'thm-exr-4', 'thm-exr-5', 'thm-exr-6']
const sampleScope = ['thm-exr-5']
const clientSolve = htmlActRequest({
  action: 'exercise-solve',
  address: sampleScope[0],
  text: '章首练习',
  exercises: sampleScope.join(','),
  group: sampleGroup.join(','),
})
const hostSolve = buildExerciseSolvePrompt({
  label: '章首练习',
  scope: sampleScope,
  groupAddresses: sampleGroup,
})
ok('the Host request matches the browser request byte-for-byte (without the optional legacy product line)',
  hostSolve === clientSolve, { host: hostSolve, client: clientSolve })
ok('the Host request keeps the whole-group metadata scope and the solve-only scope',
  hostSolve.startsWith('\u2063帮我解答一下章首练习的第 5 题\n地址：thm-exr-5\n')
  && hostSolve.includes('这次元数据要覆盖整组的全部地址：thm-exr-1、thm-exr-2、thm-exr-3、thm-exr-4、thm-exr-5、thm-exr-6。')
  && hostSolve.includes('这些地址只用于星图元数据，不是本次解题范围；只解「地址」行列出的题。'),
  hostSolve.slice(0, 260))
ok('the Host request never asks for a product or a scaffold',
  !hostSolve.includes('article_pdf') && !hostSolve.includes('format:"html"') && !hostSolve.includes('拆法：'),
  hostSolve)
ok('a chapter brief carries the solve contract and a batch-specific recursion guard',
  buildChapterBrief({ bookTitle: '一本书', chapter: { code: 'c03', title: '第三章', file: 'book_c03_p1-2' } })
    .includes(EXERCISE_SOLVE_CONTRACT)
  && buildChapterBrief({ bookTitle: '一本书', chapter: { code: 'c03', title: '第三章', file: '' } })
    .includes('不要启动新的批量解答任务'))

const fenceText = [
  '已解完。',
  '```pdfdesk-solutions',
  '<!-- 地址：thm-exr-1 -->',
  '证明一。',
  '<!-- 地址：thm-exr-2 -->',
  '证明二。',
  '```',
  '```pdfdesk-exercise-meta',
  '[{"address":"thm-exr-1","shortTitle":"题一","stars":3,"tags":["证明"]},',
  ' {"address":"thm-exr-2","shortTitle":"题二","stars":4,"tags":["计算"]}]',
  '```',
].join('\n')
ok('the Host solutions fence reader matches the client reader on a normal answer',
  extractSolutionsFence(fenceText) === clientExtractSolutionsFence(fenceText)
  && extractSolutionsFence(fenceText) !== null)
ok('the Host metadata fence reader matches the client reader on a normal answer',
  JSON.stringify(extractExerciseMetaFence(fenceText)) === JSON.stringify(clientExtractExerciseMetaFence(fenceText)))
const unclosed = '```pdfdesk-solutions\n<!-- 地址：thm-exr-1 -->\n证明。'
const emptyFence = '```pdfdesk-solutions\n\n```'
const tilde = '~~~pdfdesk-exercise-meta\n{"items":[{"address":"thm-exr-1"}]}\n~~~'
const badMeta = '```pdfdesk-exercise-meta\n[bad\n```'
ok('unclosed/empty solutions fences and malformed metadata read like the client',
  extractSolutionsFence(unclosed) === null && clientExtractSolutionsFence(unclosed) === null
  && extractSolutionsFence(emptyFence) === null && clientExtractSolutionsFence(emptyFence) === null
  && extractExerciseMetaFence(badMeta) === null && clientExtractExerciseMetaFence(badMeta) === null
  && JSON.stringify(extractExerciseMetaFence(tilde)) === JSON.stringify(clientExtractExerciseMetaFence(tilde)))
ok('a second fence does not replace the first closed one',
  extractSolutionsFence(`\`\`\`pdfdesk-solutions\n<!-- 地址：thm-exr-1 -->\n一。\n\`\`\`\n\`\`\`pdfdesk-solutions\n<!-- 地址：thm-exr-2 -->\n二。\n\`\`\``)
    === clientExtractSolutionsFence(`\`\`\`pdfdesk-solutions\n<!-- 地址：thm-exr-1 -->\n一。\n\`\`\`\n\`\`\`pdfdesk-solutions\n<!-- 地址：thm-exr-2 -->\n二。\n\`\`\``))

ok('questions accept strings, numbers and comma-separated text; leading zeros normalize',
  JSON.stringify(normalizeQuestionList(['2', 5, '06']).list) === JSON.stringify(['2', '5', '6'])
  && JSON.stringify(normalizeQuestionList('2, 5，6').list) === JSON.stringify(['2', '5', '6'])
  && normalizeQuestionList({ nope: true }).ok === false)

const sampleCatalog = {
  books: [
    { id: '概率论习题集', title: '概率论习题集', chapters: [
      { code: 'c01', title: '第一章 概率空间和随机事件' },
      { code: 'c03', title: '第三章 随机向量和独立性' },
    ] },
    { id: '另一本', title: '另一本', chapters: [{ code: 'c03', title: '第三章 别的书' }] },
  ],
}
ok('a book resolves by id or exact title and refuses an ambiguous title',
  resolveBookInCatalog(sampleCatalog, '概率论习题集').ok === true
  && resolveBookInCatalog(sampleCatalog, '概率论习题集').book.id === '概率论习题集'
  && resolveBookInCatalog(sampleCatalog, '不存在').ok === false)
ok('a chapter resolves by code, ordinal and title',
  resolveChapterInBook(sampleCatalog.books[0], 'c03').chapter.code === 'c03'
  && resolveChapterInBook(sampleCatalog.books[0], '3').chapter.code === 'c03'
  && resolveChapterInBook(sampleCatalog.books[0], '第三章').chapter.code === 'c03'
  && resolveChapterInBook(sampleCatalog.books[0], '随机向量和独立性').chapter.code === 'c03'
  && resolveChapterInBook(sampleCatalog.books[0], '随机').ok === false)
const sampleGroups = [
  { label: '习题一', sectionId: 's-3.1', number: '3.1', title: '随机向量' },
  { label: '习题四', sectionId: 's-3.4', number: '3.4', title: '独立性' },
  { label: '章首练习', sectionId: 's-opening-exercises', number: '', title: '练习题' },
]
ok('a section resolves by sectionId, number, label and title without guessing',
  resolveSectionGroup(sampleGroups, 's-3.1').group.label === '习题一'
  && resolveSectionGroup(sampleGroups, '3.4').group.label === '习题四'
  && resolveSectionGroup(sampleGroups, '章首练习').group.label === '章首练习'
  && resolveSectionGroup(sampleGroups, '独立性').group.label === '习题四'
  && resolveSectionGroup(sampleGroups, '不存在').ok === false
  && resolveSectionGroup(sampleGroups, '习').ok === false)

ok('the registry lists the new tool at the end', TOOL_NAMES.includes(EXERCISE_BATCH_TOOL_NAME) && TOOL_NAMES[TOOL_NAMES.length - 1] === EXERCISE_BATCH_TOOL_NAME)
ok('chapter conversations allow the batch tool in their inherited allow-list',
  BRANCH_TOOL_ALLOW.includes(EXERCISE_BATCH_TOOL_NAME))
const cordisPatch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
ok('the general chat preset stays read-only: its allow-list does not contain the batch tool',
  /allow: \[web_search, web_fetch, general_library_read, general_attachment_read\]/u.test(cordisPatch)
  && !cordisPatch.includes(EXERCISE_BATCH_TOOL_NAME))
const indexSource = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
ok('index.js creates and registers the batch tool through the registry map',
  indexSource.includes('createExerciseBatchTool')
  && indexSource.includes('[exerciseBatchTool.name, exerciseBatchTool]')
  && indexSource.includes("isGeneralSession:"))

/* ----------------------------------------------------------- fixture ---- */

function sectionText(page) {
  return [
    `## 第 ${page} 页`,
    '',
    `## 3.${page} 第 ${page} 节`,
    '',
    `定义 3.${page} 这是用于测试的章节正文，包含足够长的描述性文字以便通过解析器。`,
    '',
    '习题',
    '',
    `1. 第 3.${page} 节第一题，证明某个命题，题目文本足够长。`,
    `2. 第 3.${page} 节第二题，计算某个结果，题目文本足够长。`,
    '',
  ].join('\n')
}

const CHAPTER_TEXT = Array.from({ length: 8 }, (_, index) => sectionText(index + 1)).join('\n')
const CHAPTER_PAGES = Array.from({ length: 8 }, (_, index) => ({
  n: index + 1,
  text: `第 ${index + 1} 页正文，包含足够长的描述性文字。`,
}))
const BOOK = '测试书'
const BOOK_FILES = {
  c01: '测试书_c01_第一章_p1-6.pdf',
  c02: '测试书_c02_第二章_p7-14.pdf',
  c03: '测试书_c03_第三章 随机向量_p15-22.pdf',
}

async function makeLibrary() {
  const root = await mkdtemp(join(tmpdir(), 'pdfdesk-exercise-batch-'))
  const libraryDir = join(root, 'lib')
  const fragmentDir = join(libraryDir, '分片')
  const artifactDir = join(libraryDir, '产物')
  const bookDir = join(fragmentDir, BOOK)
  for (const file of Object.values(BOOK_FILES)) {
    await put(join(bookDir, file), '%PDF-1.4 synthetic\n')
  }
  const cacheDir = join(libraryDir, '.pdfdesk', 'cache', BOOK, 'c03')
  const pdf = await stat(join(bookDir, BOOK_FILES.c03))
  await put(join(cacheDir, 'ocr.md'), CHAPTER_TEXT)
  await put(join(cacheDir, 'ocr.json'), JSON.stringify({
    version: 1,
    quality: { text: 'ocr', coverage: 1, needsReview: [] },
    pages: CHAPTER_PAGES,
  }))
  await put(join(cacheDir, 'sessions.json'), JSON.stringify({
    format: 3,
    base: { id: 'session-base-c03', atSeq: 9 },
    pdf: { size: pdf.size, mtimeMs: Math.round(pdf.mtimeMs) },
    branches: {},
    sections: {},
    scan: true,
    scanText: '章节地图：3.1 到 3.7 各节，习题在每节末尾。',
  }))
  const library = {
    id: 'lib-test',
    name: '测试库',
    libraryDir,
    fragmentDir,
    artifactDir,
    coverDir: join(libraryDir, '封面'),
    indexPath: join(libraryDir, '索引.json'),
  }
  return { root, library, bookDir, cacheDir, artifactDir }
}

/* --------------------------------------------------------- fake sessions -- */

function buildAnswer(prompt, options = {}) {
  const addressLine = /^地址：(.+)$/mu.exec(prompt)
  const addresses = addressLine === null ? [] : addressLine[1].split(',').map(item => item.trim()).filter(Boolean)
  const groupLine = /这次元数据要覆盖整组的全部地址：(.+?)。/u.exec(prompt)
  const parsedGroup = groupLine === null ? [] : groupLine[1].split('、').map(item => item.trim()).filter(Boolean)
  const group = Array.isArray(options.groupMeta) ? options.groupMeta : parsedGroup
  const solveAddresses = Array.isArray(options.solveAddresses) ? options.solveAddresses : addresses
  const items = solveAddresses.map(address => `<!-- 地址：${address} -->\n解答 ${address}。`).join('\n')
  const meta = group.map((address, index) => ({
    address,
    shortTitle: typeof options.shortTitle === 'function' ? options.shortTitle(address, index) : `题目${index + 1}`,
    stars: 3,
    tags: ['证明', '基础'],
  }))
  const parts = [
    '习题已做完：',
    '```pdfdesk-solutions',
    items,
    '```',
  ]
  if (options.omitMetaFence !== true) {
    parts.push('```pdfdesk-exercise-meta', JSON.stringify(meta), '```')
  }
  return parts.join('\n')
}

function defaultAnswer(prompt) {
  return buildAnswer(prompt)
}

function createFakeHarness({ behavior = ({ prompt }) => defaultAnswer(prompt), createDelayMs = 0 } = {}) {
  const live = new Map()
  const sessions = new Map()
  const createCalls = []
  const followups = []
  const restrictions = []
  const sections = []
  const attached = []
  const cancelled = []
  const pendingEntries = new Map()
  const mounts = []
  let activeCreates = 0
  let maxActiveCreates = 0
  let activeTurns = 0
  let maxActiveTurns = 0
  let nextSeq = 1

  const agents = {
    async create(options) {
      activeCreates += 1
      maxActiveCreates = Math.max(maxActiveCreates, activeCreates)
      createCalls.push({
        sessionId: options.sessionId,
        meta: options.meta,
        agentOptions: options.agentOptions,
        hasSetup: typeof options.setup === 'function',
      })
      try {
        if (createDelayMs > 0) await delay(createDelayMs)
        const session = { id: options.sessionId, header: { id: options.sessionId }, events: [] }
        sessions.set(options.sessionId, session)
        let activeTurn = null
        const records = { restrictions: [], sections: [] }
        const agentCtx = {
          get(name) {
            if (name === 'tools') {
              return {
                restrict(filter) {
                  records.restrictions.push(filter)
                  restrictions.push({ sessionId: options.sessionId, filter })
                  return () => {}
                },
              }
            }
            if (name === 'systemPrompt') {
              return {
                section(section) {
                  records.sections.push(section)
                  sections.push({ sessionId: options.sessionId, section })
                  return () => {}
                },
              }
            }
            return undefined
          },
        }
        const append = (type, data) => {
          session.events.push({ seq: nextSeq, type, data })
          nextSeq += 1
        }
        const agent = {
          id: options.sessionId,
          ctx: agentCtx,
          session,
          followup(message) {
            const prompt = Array.isArray(message?.content)
              ? message.content.filter(block => block?.type === 'text').map(block => block.text).join('')
              : ''
            followups.push({ sessionId: options.sessionId, prompt })
            activeTurns += 1
            maxActiveTurns = Math.max(maxActiveTurns, activeTurns)
            append('turn/start', { turn: 1 })
            if (!prompt.startsWith('\u2063')) {
              append('tool/result', { turn: 1, step: 1, data: { tool: 'read', result: {} } })
            }
            const run = async () => {
              try {
                const result = await behavior({ prompt, sessionId: options.sessionId, message })
                if (result === undefined || result === null || result?.hang === true) return
                if (result?.fail !== undefined) {
                  append('turn/end', { turn: 1, reason: { kind: 'error', error: { message: String(result.fail) } } })
                  activeTurns -= 1
                  return
                }
                if (typeof result?.beforeFinal === 'function') await result.beforeFinal()
                const text = typeof result === 'string' ? result : String(result?.finalText ?? '')
                append('assistant/message', {
                  turn: 1,
                  step: 1,
                  message: { role: 'assistant', content: [{ type: 'text', text }] },
                })
                append('turn/end', { turn: 1, reason: { kind: 'completed' } })
                activeTurns -= 1
              } catch (error) {
                append('turn/end', {
                  turn: 1,
                  reason: { kind: 'error', error: { message: String(error?.message ?? error) } },
                })
                activeTurns -= 1
              }
            }
            activeTurn = run()
          },
          whenIdle: async () => {
            if (activeTurn !== null) await activeTurn
          },
          cancel() { cancelled.push(options.sessionId) },
        }
        live.set(options.sessionId, agent)
        if (typeof options.setup === 'function') await options.setup(agentCtx, agent)
        return { agent, dispose: async () => { live.delete(options.sessionId) } }
      } finally {
        activeCreates -= 1
      }
    },
    get: id => live.get(id),
    list: () => [...live.values()],
    turnBoundaryOf(value) {
      const session = value?.session ?? value
      const events = Array.isArray(session?.events) ? session.events : []
      const lastEnd = [...events].reverse().find(event => event.type === 'turn/end')
      return {
        openTurnStartSeq: null,
        lastStepBoundary: lastEnd === undefined ? null : { kind: 'end', seq: lastEnd.seq },
      }
    },
  }

  const query = {
    async readSession(id) {
      const session = sessions.get(id)
      if (session === undefined) throw new Error('missing session')
      return { session: session.header, inheritedEventCount: 0, events: session.events.map(event => ({ ...event })) }
    },
  }
  const presets = {
    async resolve(id) {
      if (id === undefined) return { id: 'pdf-reader' }
      return { id }
    },
    async mount(_ctx, id) {
      mounts.push(id)
    },
  }
  const workspace = {
    async resolveByPath() {
      return { async attachSession(id) { attached.push(id) } }
    },
    async archiveSession() {},
    archivedSessionIds: [],
  }
  const pending = {
    async put(id, entry) { pendingEntries.set(id, entry) },
    async remove(id) { pendingEntries.delete(id) },
  }
  return {
    agents,
    query,
    presets,
    workspace,
    pending,
    createCalls,
    followups,
    restrictions,
    sections,
    attached,
    cancelled,
    pendingEntries,
    mounts,
    sessions,
    maxActiveCreates: () => maxActiveCreates,
    maxActiveTurns: () => maxActiveTurns,
  }
}

function makeBatchTool(library, harness, options = {}) {
  const exerciseQuiz = createExerciseQuizService()
  const chapterExerciseService = createChapterExerciseService()
  const generalIds = options.generalIds ?? new Set()
  const config = options.config ?? {
    toolsDir: join(library.libraryDir, '.tools'),
    dataDir: join(library.libraryDir, '.data'),
  }
  const toolOutput = options.toolOutput ?? (async () => '{"pages":[],"chars":0}')
  const ocr = options.ocr ?? {
    start: async () => ({ state: 'running', done: 0, total: 0, elapsedMs: 0, cny: 0, error: '', embedError: '', linkedError: '' }),
    status: () => ({ state: 'idle', done: 0, total: 0, elapsedMs: 0, cny: 0, error: '', embedError: '', linkedError: '' }),
    cancel: () => ({ state: 'idle', done: 0, total: 0, elapsedMs: 0, cny: 0, error: '', embedError: '', linkedError: '' }),
  }
  const ocrConfigured = options.ocrConfigured ?? (async () => 'configured')
  const tool = createExerciseBatchTool({
    libraries: { async active() { return library } },
    sessionServices: () => ({
      agents: harness.agents,
      query: harness.query,
      presets: harness.presets,
      workspace: harness.workspace,
      agentOptions: () => (options.noModel === true ? null : { provider: 'fake', model: 'fake' }),
      forgetChapter: () => {},
      toolVisibilityChanged: async () => {},
    }),
    exerciseQuiz,
    chapterExerciseService,
    isGeneralSession: async id => generalIds.has(id),
    pending: harness.pending,
    ocrVault: null,
    config,
    toolOutput,
    ocr,
    ocrConfigured,
    targetTimeoutMs: options.targetTimeoutMs ?? 2000,
    pollMs: options.pollMs ?? 5,
  })
  return { tool, exerciseQuiz, chapterExerciseService, generalIds, config, toolOutput, ocr, ocrConfigured }
}

/** One OCR page of a synthetic chapter with a section and two exercises. */
function preparePageText(code, page) {
  const chapter = code === 'c01' ? 1 : code === 'c02' ? 2 : 3
  return [
    `## ${chapter}.${page} 第 ${page} 节`,
    '',
    `定义 ${chapter}.${page} 这是用于测试的章节正文，包含足够长的描述性文字以便通过解析器。`,
    '',
    '习题',
    '',
    `1. 第 ${chapter}.${page} 节第一题，证明某个命题，题目文本足够长。`,
    `2. 第 ${chapter}.${page} 节第二题，计算某个结果，题目文本足够长。`,
  ].join('\n')
}

/** The PDF identity of one fixture chapter, with the catalog page count. */
async function fixturePdf(fixture, code) {
  const path = join(fixture.bookDir, BOOK_FILES[code])
  const info = await stat(path)
  const match = /_p(\d+)-(\d+)\.pdf$/u.exec(BOOK_FILES[code])
  const pages = match === null ? 0 : Number(match[2]) - Number(match[1]) + 1
  return { size: info.size, mtimeMs: Math.round(info.mtimeMs), pages }
}

/** Seed a cached OCR sidecar for a fixture chapter. */
async function seedOcr(fixture, code, pageNumbers, quality, totalPages) {
  const pdf = await fixturePdf(fixture, code)
  const pages = pageNumbers.map(page => ({ n: page, text: preparePageText(code, page) }))
  const sidecar = {
    version: 1,
    engine: { id: OCR_ENGINE },
    pdf: { ...pdf, pages: totalPages ?? pdf.pages },
    quality,
    pages,
    cost: { pages: pages.length, cny: Number((pages.length * OCR_CNY_PER_PAGE).toFixed(6)) },
  }
  const paths = ocrPaths(fixture.library.libraryDir, BOOK, code)
  await writeOcr(paths, sidecar, formatOcrMarkdown(sidecar))
}

/** Seed a usable native text layer (so prepare must skip OCR). */
async function seedNativeText(fixture, code, totalPages) {
  const pdf = await fixturePdf(fixture, code)
  const text = Array.from({ length: totalPages }, (_, index) =>
    `## 第 ${index + 1} 页\n\n${preparePageText(code, index + 1)}`).join('\n\n')
  const path = join(fixture.library.libraryDir, '.pdfdesk', 'cache', BOOK, code, 'text.md')
  await put(path, `${text}\n`)
  await put(`${path}.meta.json`, `${JSON.stringify({
    size: pdf.size,
    mtimeMs: pdf.mtimeMs,
    chars: text.length,
    pageCount: totalPages,
    quality: 'ok',
  }, null, 2)}\n`)
}

/**
 * A fake OCR service: it reads what is already on disk, recognises only the
 * missing pages, writes the same sidecar shape as the real service and reports
 * the pages/cost of that run. No network or credential is involved.
 */
function createFakeOcr({ delayMs = 5, failFor = null } = {}) {
  const startCalls = []
  const jobs = new Map()
  const keyOf = (book, code) => `${book}\u0000${code}`
  const idle = () => ({
    state: 'idle', done: 0, total: 0, elapsedMs: 0, cny: 0, error: '', embedError: '', linkedError: '',
  })
  const snapshot = job => {
    if (job === undefined) return idle()
    return {
      state: job.state,
      done: job.done,
      total: job.total,
      elapsedMs: job.elapsedMs,
      cny: job.cny,
      error: job.error,
      embedError: job.embedError,
      linkedError: job.linkedError,
    }
  }
  const service = {
    async start(input) {
      startCalls.push({ ...input })
      const key = keyOf(input.book, input.code)
      const running = jobs.get(key)
      if (running !== undefined && running.state === 'running') return snapshot(running)
      const paths = ocrPaths(input.libraryDir, input.book, input.code)
      let existing = null
      try {
        const parsed = JSON.parse(await readFile(paths.json, 'utf8'))
        if (Array.isArray(parsed?.pages) && parsed.pages.length > 0) existing = parsed
      } catch {
        existing = null
      }
      const missing = existing === null
        ? Array.from({ length: input.pages }, (_, index) => index + 1)
        : missingOcrPages(existing, input.pages)
      const job = {
        state: 'running', done: 0, total: missing.length, elapsedMs: 0, cny: 0,
        error: '', embedError: '', linkedError: '', cancelled: false,
      }
      jobs.set(key, job)
      setTimeout(() => {
        void (async () => {
          try {
            if (job.state !== 'running') return
            const failure = typeof failFor === 'function' ? failFor(input) : null
            if (failure) {
              job.state = 'error'
              job.error = failure === true ? 'fake OCR failure' : String(failure)
              return
            }
            const byNumber = new Map((existing?.pages ?? []).map(page => [Number(page.n), page]))
            for (let page = 1; page <= input.pages; page += 1) {
              if (!byNumber.has(page)) byNumber.set(page, { n: page, text: preparePageText(input.code, page) })
            }
            const pages = [...byNumber.keys()].sort((left, right) => left - right).map(page => byNumber.get(page))
            const cny = Number((missing.length * OCR_CNY_PER_PAGE).toFixed(6))
            const sidecar = {
              version: 1,
              engine: { id: OCR_ENGINE },
              pdf: { size: input.pdf.size, mtimeMs: input.pdf.mtimeMs, pages: input.pages },
              quality: { text: 'ocr', coverage: 1, needsReview: [] },
              pages,
              cost: { pages: missing.length, cny },
              job: { elapsedMs: delayMs, pagesPerRequest: input.pages, expectedPages: input.pages },
            }
            await writeOcr(paths, sidecar, formatOcrMarkdown(sidecar))
            job.state = 'done'
            job.done = missing.length
            job.total = missing.length
            job.elapsedMs = delayMs
            job.cny = cny
          } catch (error) {
            job.state = 'error'
            job.error = String(error?.message ?? error)
          }
        })()
      }, delayMs)
      return snapshot(job)
    },
    status(book, code) {
      return snapshot(jobs.get(keyOf(book, code)))
    },
    cancel(book, code) {
      const job = jobs.get(keyOf(book, code))
      if (job !== undefined && job.state === 'running') {
        job.state = 'cancelled'
        job.error = '已取消'
      }
      return snapshot(job)
    },
  }
  return { service, startCalls, jobs }
}

/** The fake `pdf_text.py`: a scan with no native text. */
async function fakeTextOutput(_script, args) {
  const source = Array.isArray(args) ? args[0] : ''
  const match = /_p(\d+)-(\d+)\.pdf$/u.exec(source)
  const pages = match === null ? 0 : Number(match[2]) - Number(match[1]) + 1
  return JSON.stringify({
    pages: Array.from({ length: pages }, (_, index) => ({ page: index + 1, text: '' })),
    chars: 0,
  })
}

/** A base-session answer plus the normal exercise-solve answer. */
function baseOrExerciseAnswer({ prompt }) {
  if (prompt.startsWith('\u2063')) return defaultAnswer(prompt)
  return '章节地图：测试章节，习题在各节末尾。'
}

async function execute(tool, args, exec = { agent: { id: 'standard-session' } }) {
  return await tool.execute(args, exec)
}

let fixture = null
let prepFixture = null
const extraFixtures = []
try {
  fixture = await makeLibrary()

  /* --------------------------------------------------------------- plan -- */
  {
    const harness = createFakeHarness()
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const plan = await execute(tool, {
      action: 'plan',
      book: BOOK,
      targets: [
        { chapter: 'c03', section: '3.1', questions: [1, 2] },
        { chapter: 'c01', section: '1.1', questions: [1] },
      ],
    })
    const runnable = plan.targets?.[0]
    const unprepared = plan.targets?.[1]
    ok('plan resolves a prepared scan chapter to runnable addresses',
      plan.ok === true && runnable?.state === 'runnable'
      && runnable.group?.label === '习题一'
      && JSON.stringify(runnable.toSolve) === JSON.stringify(['thm-exr-1', 'thm-exr-2']),
      { plan: plan.summary, target: runnable })
    ok('plan marks an unprepared chapter as preparable, with missing prefix/source and OCR estimate',
      unprepared?.state === 'preparable'
      && unprepared.blockers.some(item => item.code === 'missing-prefix')
      && unprepared.blockers.some(item => item.code === 'missing-source')
      && unprepared.prepare?.state === 'available'
      && unprepared.prepare?.ocrNeeded === true,
      unprepared)
    const chapter = plan.chapters.find(item => item.chapter.code === 'c03')
    ok('plan reports the canonical index/page as missing but buildable from prepared data',
      chapter?.prepared === true && chapter.materials.canonicalIndex === 'missing'
      && chapter.materials.canonicalPage === 'missing' && chapter.materials.willBuild === true
      && chapter.groups.length === 8,
      { chapter: chapter?.materials, groups: chapter?.groups })
    ok('plan makes zero model calls and no session turn',
      harness.createCalls.length === 0 && harness.followups.length === 0)
    ok('plan is read-only: it creates no canonical index/page for the prepared chapter',
      !(await exists(join(fixture.library.libraryDir, '.pdfdesk', 'exercises', BOOK, 'c03', 'index.json')))
      && !(await exists(join(fixture.library.libraryDir, '.pdfdesk', 'exercises', BOOK, 'c03', 'chapter.html'))))
    ok('plan creates no prefix or OCR for an unprepared chapter',
      !(await exists(join(fixture.library.libraryDir, '.pdfdesk', 'cache', BOOK, 'c01'))))
    const check = await execute(tool, {
      action: 'check',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.1', questions: [1, 2] }],
    })
    ok('check before run is read-only and reports missing canonical answers/metadata',
      check.ok === false && check.targets?.[0]?.state === 'missing'
      && check.targets[0].checks.every(item => item.answer === false && item.metadata === false)
      && check.targets[0].canonicalIndex === 'missing'
      && harness.createCalls.length === 0,
      check.targets?.[0])
    const checkUnprepared = await execute(tool, {
      action: 'check',
      book: BOOK,
      targets: [{ chapter: 'c01', section: '1.1', questions: [1] }],
    })
    ok('check on an unprepared chapter is blocked and still calls no model',
      checkUnprepared.ok === false && checkUnprepared.targets?.[0]?.state === 'blocked'
      && harness.createCalls.length === 0)
    ok('check is read-only: it creates no canonical index/page either',
      !(await exists(join(fixture.library.libraryDir, '.pdfdesk', 'exercises', BOOK, 'c03', 'index.json')))
      && !(await exists(join(fixture.library.libraryDir, '.pdfdesk', 'exercises', BOOK, 'c03', 'chapter.html'))))
  }

  /* ---------------------------------------------------------------- run -- */
  {
    const harness = createFakeHarness()
    const generalIds = new Set(['general-session'])
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root, generalIds })
    ok('ordinary and chapter conversations may see the batch tool; general chats may not',
      (await tool.applies('standard-session')) === true
      && (await tool.applies('chapter-session')) === true
      && (await tool.applies('general-session')) === false)
    const denied = await execute(tool, {
      action: 'check',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.1', questions: [1] }],
    }, { agent: { id: 'general-session' } })
    ok('a general chat is refused at the tool boundary even if a stale grant existed',
      denied.ok === false && denied.code === 'tool-not-allowed' && harness.createCalls.length === 0,
      denied)
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      concurrency: 2,
      targets: [
        { chapter: 'c03', section: '3.1', questions: [1, 2] },
        { chapter: 'c03', section: '3.2', questions: [1] },
      ],
    })
    const first = run.targets?.[0]
    const second = run.targets?.[1]
    ok('run completes both groups with distinct fresh sessions',
      run.ok === true && first?.state === 'done' && second?.state === 'done'
      && typeof first.sessionId === 'string' && typeof second.sessionId === 'string'
      && first.sessionId !== second.sessionId
      && harness.createCalls.length === 2 && harness.followups.length === 2,
      { first: first?.sessionId, second: second?.sessionId, creates: harness.createCalls.length })
    ok('each group request carries only its own selected addresses',
      harness.followups.some(item => item.prompt.includes('地址：thm-exr-1, thm-exr-2\n'))
      && harness.followups.some(item => item.prompt.includes('地址：thm-exr-1-s3.2\n') || item.prompt.includes('地址：thm-exr-1-s3.2'))
      && harness.followups.every(item => !item.prompt.includes('thm-exr-1-s3.2, thm-exr-1')),
      harness.followups.map(item => item.prompt.slice(0, 90)))
    const prompts = harness.followups.map(item => item.prompt)
    const expectedPrompt = htmlActRequest({
      action: 'exercise-solve',
      address: 'thm-exr-1',
      text: '习题一',
      exercises: 'thm-exr-1,thm-exr-2',
      group: 'thm-exr-1,thm-exr-2',
    })
    ok('the sent request is the browser exercise-solve request for the group',
      prompts.includes(expectedPrompt), { expected: expectedPrompt.slice(0, 120) })
    ok('same-chapter session creation is serialized so sessions.json updates cannot interleave',
      harness.maxActiveCreates() <= 1, harness.maxActiveCreates())
    const createdIds = [first.sessionId, second.sessionId]
    ok('the batch-created sessions are hidden from the batch tool itself',
      createdIds.every(id => harness.restrictions.some(item => item.sessionId === id
        && Array.isArray(item.filter?.deny) && item.filter.deny.includes(EXERCISE_BATCH_TOOL_NAME)))
      && (await tool.applies(createdIds[0])) === false
      && (await tool.applies('standard-session')) === true,
      { ids: createdIds, restrictions: harness.restrictions.map(item => item.filter) })
    const branchMap = JSON.parse(await readFile(join(fixture.library.libraryDir, '.pdfdesk', 'cache', BOOK, 'c03', 'sessions.json'), 'utf8'))
    ok('the chapter session map remembers one of the fresh branches',
      createdIds.includes(branchMap.branches?.exercise), branchMap.branches)
    const stored = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    const addresses = ['thm-exr-1', 'thm-exr-2', 'thm-exr-1-s3.2']
    ok('canonical answers for every selected address landed',
      stored !== null && addresses.every(address => stored.answers?.[address]?.origin === 'canonical'
        && typeof stored.answers[address]?.body === 'string' && stored.answers[address].body.trim() !== ''),
      stored === null ? null : stored.answers)
    ok('canonical metadata covers the solved addresses and the whole selected groups',
      stored !== null && addresses.every(address => stored.meta?.[address] !== undefined)
      && stored.meta?.['thm-exr-2-s3.2'] !== undefined,
      stored === null ? null : Object.keys(stored.meta ?? {}))
    ok('the stored index is hash-consistent after the verified write',
      stored !== null && stored.hash === chapterQuizHash(stored))
    const paths = chapterExercisePaths(fixture.library, BOOK, 'c03')
    ok('the canonical chapter page was built from the prepared data',
      paths !== null && await exists(paths.html) && await exists(paths.meta),
      paths)
    ok('run does not touch legacy products or the artifact directory',
      !(await exists(fixture.artifactDir)) || (await readdir(fixture.artifactDir)).length === 0)
    ok('run verifies answers and metadata before reporting success',
      first?.verification?.answers === true && first?.verification?.metadata === true
      && first?.verification?.hash === true && second?.verification?.answers === true,
      { first: first?.verification, second: second?.verification })
    const check = await execute(tool, {
      action: 'check',
      book: BOOK,
      targets: [
        { chapter: 'c03', section: '3.1', questions: [1, 2] },
        { chapter: 'c03', section: '3.2', questions: [1] },
      ],
    })
    ok('check after run confirms every target address now has an answer and metadata',
      check.ok === true && check.targets.every(item => item.state === 'ok'
        && item.checks.every(entry => entry.answer === true && entry.metadata === true)),
      check.targets)
    const before = await readFile(join(fixture.library.libraryDir, '.pdfdesk', 'exercises', BOOK, 'c03', 'index.json'), 'utf8')
    const again = await execute(tool, {
      action: 'run',
      book: BOOK,
      targets: [
        { chapter: 'c03', section: '3.1', questions: [1, 2] },
        { chapter: 'c03', section: '3.2', questions: [1] },
      ],
    })
    const after = await readFile(join(fixture.library.libraryDir, '.pdfdesk', 'exercises', BOOK, 'c03', 'index.json'), 'utf8')
    ok('a second run skips every already-answered target without a new model session or index rewrite',
      again.ok === true && again.targets.every(item => item.state === 'skip')
      && harness.createCalls.length === 2 && harness.followups.length === 2 && before === after,
      { run: again.targets?.map(item => item.state), creates: harness.createCalls.length })
  }

  /* ------------------------------------------ existing metadata is kept -- */
  {
    const harness = createFakeHarness({
      behavior: ({ prompt }) => buildAnswer(prompt, { shortTitle: () => '覆盖尝试' }),
    })
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const manifestPath = join(fixture.library.libraryDir, '.pdfdesk', 'cache', BOOK, 'c03', 'sessions.json')
    const previousExerciseBranch = JSON.parse(await readFile(manifestPath, 'utf8')).branches?.exercise
    const before = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    const beforeMeta = JSON.stringify(before.meta['thm-exr-2-s3.2'])
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.2', questions: [2] }],
    })
    const after = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    ok('solving a meta-only question opens a fresh session, adds its answer and never overwrites existing metadata',
      run.ok === true && run.targets[0]?.state === 'done'
      && typeof previousExerciseBranch === 'string' && run.targets[0].sessionId !== previousExerciseBranch
      && harness.createCalls.length === 1
      && after.answers['thm-exr-2-s3.2'] !== undefined
      && JSON.stringify(after.meta['thm-exr-2-s3.2']) === beforeMeta
      && run.targets[0].metaSkippedExisting.includes('thm-exr-2-s3.2'),
      { run: run.targets[0], meta: after.meta['thm-exr-2-s3.2'] })
  }

  /* ----------------------------------------------- failure is not success -- */
  {
    const harness = createFakeHarness({ behavior: () => '只有文字，没有解答围栏。' })
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const before = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.3', questions: [1] }],
    })
    const after = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    ok('a final answer without a solutions fence fails, writes nothing and is not retried',
      run.ok === false && run.targets[0]?.state === 'failed'
      && run.targets[0].error?.code === 'no-solutions-fence'
      && after.answers['thm-exr-1-s3.3'] === undefined
      && JSON.stringify(after.meta) === JSON.stringify(before.meta)
      && harness.createCalls.length === 1 && harness.followups.length === 1,
      { run: run.targets[0], answers: Object.keys(after.answers) })
  }
  {
    const harness = createFakeHarness({
      behavior: ({ prompt }) => buildAnswer(prompt, { solveAddresses: ['thm-exr-999'] }),
    })
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.3', questions: [2] }],
    })
    const after = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    ok('a solutions fence whose addresses do not match the target fails and writes nothing',
      run.ok === false && run.targets[0]?.state === 'failed'
      && run.targets[0].error?.code === 'address-mismatch'
      && after.answers['thm-exr-2-s3.3'] === undefined
      && after.answers['thm-exr-999'] === undefined,
      run.targets[0])
  }
  {
    const harness = createFakeHarness({
      behavior: ({ prompt }) => buildAnswer(prompt, { omitMetaFence: true }),
    })
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.4', questions: [1] }],
    })
    const after = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    ok('a final answer without the metadata fence fails and writes no answer',
      run.ok === false && run.targets[0]?.state === 'failed'
      && run.targets[0].error?.code === 'no-meta-fence'
      && after.answers['thm-exr-1-s3.4'] === undefined,
      run.targets[0])
  }
  {
    const harness = createFakeHarness({
      behavior: ({ prompt }) => {
        const groupLine = /这次元数据要覆盖整组的全部地址：(.+?)。/u.exec(prompt)
        const group = groupLine === null ? [] : groupLine[1].split('、').map(item => item.trim()).filter(Boolean)
        return buildAnswer(prompt, { groupMeta: group.filter(address => address !== 'thm-exr-2-s3.4') })
      },
    })
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.4', questions: [2] }],
    })
    const after = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    ok('metadata missing one solved address fails without a partial canonical write',
      run.ok === false && run.targets[0]?.state === 'failed'
      && run.targets[0].error?.code === 'meta-address-missing'
      && after.answers['thm-exr-2-s3.4'] === undefined
      && after.meta['thm-exr-1-s3.4'] === undefined,
      run.targets[0])
  }
  {
    const harness = createFakeHarness({ behavior: () => ({ fail: '测试会话失败' }) })
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.5', questions: [1] }],
    })
    const after = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    ok('a failed solver turn is reported as a failure and leaves canonical untouched',
      run.ok === false && run.targets[0]?.state === 'failed'
      && run.targets[0].error?.code === 'session-turn-failed'
      && after.answers['thm-exr-1-s3.5'] === undefined,
      run.targets[0])
  }
  {
    const harness = createFakeHarness({ behavior: () => ({ hang: true }) })
    const { tool } = makeBatchTool(fixture.library, harness, {
      root: fixture.root,
      targetTimeoutMs: 80,
      pollMs: 5,
    })
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.5', questions: [2] }],
    })
    const after = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    ok('a solver that never finishes times out, cancels the session and writes nothing',
      run.ok === false && run.targets[0]?.state === 'failed'
      && run.targets[0].error?.code === 'timeout'
      && harness.cancelled.length === 1 && harness.cancelled[0] === run.targets[0].sessionId
      && after.answers['thm-exr-2-s3.5'] === undefined,
      { run: run.targets[0], cancelled: harness.cancelled })
  }
  {
    const address = 'thm-exr-1-s3.6'
    const harness = createFakeHarness({
      behavior: async ({ prompt }) => {
        const index = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
        const nextIndex = {
          ...index,
          answers: {
            ...index.answers,
            [address]: { body: '并发写入的答案', updatedAt: new Date().toISOString(), origin: 'canonical' },
          },
          generatedAt: new Date().toISOString(),
        }
        await writeChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03', index: nextIndex })
        return buildAnswer(prompt)
      },
    })
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.6', questions: [1] }],
    })
    const after = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    ok('an answer appearing while the session runs is never overwritten and is reported as a conflict',
      run.ok === false && run.targets[0]?.state === 'failed'
      && run.targets[0].error?.code === 'answer-conflict'
      && after.answers[address]?.body === '并发写入的答案'
      && after.meta[address] === undefined,
      { run: run.targets[0], answer: after.answers[address] })
  }
  {
    const harness = createFakeHarness({
      behavior: async ({ prompt }) => {
        await delay(200)
        return defaultAnswer(prompt)
      },
    })
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      concurrency: 2,
      targets: [
        { chapter: 'c03', section: '3.3', questions: [1] },
        { chapter: 'c03', section: '3.4', questions: [1] },
        { chapter: 'c03', section: '3.5', questions: [1] },
      ],
    })
    ok('run processes groups in parallel but honors the concurrency cap',
      run.ok === true && run.targets.length === 3
      && run.targets.every(item => item.state === 'done')
      && harness.maxActiveTurns() === 2 && harness.maxActiveCreates() <= 1,
      { maxActiveTurns: harness.maxActiveTurns(), maxActiveCreates: harness.maxActiveCreates() })
  }
  {
    const harness = createFakeHarness()
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      targets: [{ chapter: 'c01', section: '1.1', questions: [1] }],
    })
    ok('run on an unprepared chapter reports blocked targets and starts no session',
      run.ok === false && run.targets[0]?.state === 'blocked'
      && run.targets[0].blockers.some(item => item.code === 'missing-prefix')
      && run.targets[0].blockers.some(item => item.code === 'missing-source')
      && harness.createCalls.length === 0 && harness.followups.length === 0
      && !(await exists(join(fixture.library.libraryDir, '.pdfdesk', 'cache', BOOK, 'c01'))),
      run.targets[0])
  }

  /* ------------------------------------------------- duplicate groups --- */
  {
    const harness = createFakeHarness()
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      targets: [
        { chapter: 'c03', section: '3.6', questions: [2] },
        { chapter: 'c03', section: '3.6', questions: [2] },
      ],
    })
    const after = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    ok('two targets naming the same group are merged into one fresh session',
      run.ok === true && run.targets.every(item => item.state === 'done')
      && run.targets[0].sessionId === run.targets[1].sessionId
      && harness.createCalls.length === 1 && harness.followups.length === 1
      && after.answers['thm-exr-2-s3.6'] !== undefined
      && harness.followups[0].prompt.includes('地址：thm-exr-2-s3.6\n'),
      { targets: run.targets.map(item => item.state), creates: harness.createCalls.length })
  }

  /* ------------------------------ canonical index vs uncounted legacy --- */
  {
    const stem = '测试书 第三章 习题八 解答'
    const legacyDir = join(fixture.library.artifactDir, BOOK, 'c03')
    await put(join(legacyDir, `${stem}.md`), '## 第 1 题\n\n旧 legacy 题目。\n')
    await put(join(legacyDir, `${stem}.solutions.json`), `${JSON.stringify({
      format: 1,
      book: BOOK,
      code: 'c03',
      stem,
      items: [{ address: 'thm-exr-2-s3.8', body: '旧 legacy 答案', updatedAt: '2026-12-01T00:00:00.000Z' }],
    }, null, 2)}\n`)
    const before = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    await writeChapterQuiz({
      library: fixture.library,
      book: BOOK,
      code: 'c03',
      index: {
        ...before,
        answers: {
          ...before.answers,
          'thm-exr-1-s3.8': { body: '旧 canonical 索引答案', updatedAt: '2026-12-01T00:00:00.000Z', origin: 'md' },
        },
        generatedAt: new Date().toISOString(),
      },
    })
    const harness = createFakeHarness()
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const plan = await execute(tool, {
      action: 'plan',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.8', questions: [1, 2] }],
    })
    const planTarget = plan.targets[0]
    ok('plan counts only answers already in the canonical index, not uncounted legacy products',
      plan.ok === true && planTarget?.state === 'runnable'
      && JSON.stringify(planTarget.alreadyAnswered) === JSON.stringify(['thm-exr-1-s3.8'])
      && JSON.stringify(planTarget.toSolve) === JSON.stringify(['thm-exr-2-s3.8']),
      planTarget)
    const run = await execute(tool, {
      action: 'run',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.8', questions: [1, 2] }],
    })
    const after = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    const legacyText = await readFile(join(legacyDir, `${stem}.solutions.json`), 'utf8')
    const addressLine = /^地址：(.+)$/mu.exec(harness.followups[0]?.prompt ?? '')?.[1] ?? ''
    ok('run keeps the canonical-index md answer, ignores the legacy-only answer and writes the missing one',
      run.ok === true && run.targets[0]?.state === 'done'
      && after.answers['thm-exr-1-s3.8']?.body === '旧 canonical 索引答案'
      && after.answers['thm-exr-1-s3.8']?.origin === 'md'
      && after.answers['thm-exr-2-s3.8']?.origin === 'canonical'
      && after.answers['thm-exr-2-s3.8']?.body !== '旧 legacy 答案'
      && legacyText.includes('旧 legacy 答案')
      && harness.createCalls.length === 1 && harness.followups.length === 1
      && addressLine === 'thm-exr-2-s3.8',
      { run: run.targets[0], answers: after.answers })
  }

  /* ------------------------------------------ cross-call group guard ---- */
  {
    let release = () => {}
    const gate = new Promise(resolve => { release = resolve })
    const harness = createFakeHarness({
      behavior: async ({ prompt }) => {
        await gate
        return defaultAnswer(prompt)
      },
    })
    const { tool } = makeBatchTool(fixture.library, harness, { root: fixture.root })
    const args = {
      action: 'run',
      book: BOOK,
      targets: [{ chapter: 'c03', section: '3.7', questions: [1] }],
    }
    const firstPromise = execute(tool, args)
    for (let attempt = 0; attempt < 200 && harness.createCalls.length === 0; attempt += 1) {
      await delay(5)
    }
    const second = await execute(tool, args)
    release()
    const first = await firstPromise
    const after = await readChapterQuiz({ library: fixture.library, book: BOOK, code: 'c03' })
    ok('a second batch call for the same group is refused while the first is still running',
      first.ok === true && first.targets[0]?.state === 'done'
      && second.ok === false && second.targets[0]?.state === 'blocked'
      && second.targets[0].blockers.some(item => item.code === 'duplicate-in-flight')
      && harness.createCalls.length === 1 && harness.followups.length === 1
      && after.answers['thm-exr-1-s3.7'] !== undefined,
      { first: first.targets[0]?.state, second: second.targets[0]?.state, creates: harness.createCalls.length })
  }

  /* ------------------------- prepare (H83, fake OCR/model) --------------- */
  {
    prepFixture = await makeLibrary()
    const ocr = createFakeOcr()
    const harness = createFakeHarness({ behavior: baseOrExerciseAnswer })
    const { tool } = makeBatchTool(prepFixture.library, harness, {
      root: prepFixture.root,
      ocr: ocr.service,
      ocrConfigured: async () => 'configured',
      toolOutput: fakeTextOutput,
      config: {
        toolsDir: join(prepFixture.root, 'tools'),
        dataDir: join(prepFixture.root, 'data'),
      },
    })
    const targets = [
      { chapter: 'c01', section: '1.1', questions: [1] },
      { chapter: 'c02', section: '2.1', questions: [1] },
    ]
    ok('the tool schema exposes prepare/confirm and keeps the general-chat read-only boundary',
      JSON.stringify(tool.parameters.properties.action.enum) === JSON.stringify(['plan', 'prepare', 'run', 'check'])
      && tool.parameters.properties.confirm?.type === 'boolean'
      && tool.description.includes('用户明确确认整份计划')
      && tool.description.includes('基础通用会话保持只读'),
      { enum: tool.parameters.properties.action.enum })

    const plan = await execute(tool, { action: 'plan', book: BOOK, targets })
    const c1 = plan.chapters.find(item => item.chapter.code === 'c01')
    const c2 = plan.chapters.find(item => item.chapter.code === 'c02')
    ok('plan marks c01/c02 preparable with 6+8 OCR pages, CNY 0.021 and two base prefixes, without starting OCR/model',
      plan.ok === true
      && plan.targets.every(item => item.state === 'preparable')
      && c1?.prepare?.state === 'available' && c2?.prepare?.state === 'available'
      && c1.prepare.ocr.missingPages.length === 6 && c2.prepare.ocr.missingPages.length === 8
      && c1.prepare.ocr.estimatedPages === 6 && c2.prepare.ocr.estimatedPages === 8
      && c1.prepare.ocr.estimatedCny === 0.009 && c2.prepare.ocr.estimatedCny === 0.012
      && plan.summary.prepare.ocrPages === 14 && plan.summary.prepare.estimatedCny === 0.021
      && plan.summary.prepare.baseSessions === 2
      && ocr.startCalls.length === 0 && harness.createCalls.length === 0
      && !(await exists(join(prepFixture.library.libraryDir, '.pdfdesk', 'cache', BOOK, 'c01')))
      && !(await exists(join(prepFixture.library.libraryDir, '.pdfdesk', 'cache', BOOK, 'c02'))),
      { summary: plan.summary.prepare, c1: c1?.prepare, c2: c2?.prepare })

    const denied = await execute(tool, { action: 'prepare', book: BOOK, targets })
    ok('prepare without explicit user confirmation is refused before any OCR/model call',
      denied.ok === false && denied.code === 'confirmation-required'
      && ocr.startCalls.length === 0 && harness.createCalls.length === 0)

    const prep1 = await execute(tool, { action: 'prepare', confirm: true, book: BOOK, targets: [targets[0]] })
    const c1prep = prep1.prepare?.[0]
    const index1 = await readChapterQuiz({ library: prepFixture.library, book: BOOK, code: 'c01' })
    ok('prepare creates the c01 prefix/canonical page, OCRs 6 pages for CNY 0.009 and writes no answers',
      prep1.ok === true && c1prep?.ok === true && c1prep.ocr.performed === true
      && c1prep.ocr.recognizedPages === 6 && c1prep.ocr.actualCny === 0.009
      && c1prep.prefix.created === true && typeof c1prep.prefix.sessionId === 'string'
      && c1prep.canonical.index === 'present' && c1prep.canonical.page === 'present'
      && prep1.targets?.[0]?.state === 'runnable'
      && ocr.startCalls.length === 1 && harness.createCalls.length === 1
      && harness.followups.length === 1
      && harness.followups.every(item => !item.prompt.startsWith('\u2063'))
      && index1 !== null && Object.keys(index1.answers).length === 0
      && Object.keys(index1.meta ?? {}).length === 0,
      { prep: c1prep, starts: ocr.startCalls.length, creates: harness.createCalls.length })

    await seedOcr(prepFixture, 'c02', [1, 2, 3, 4], { text: 'ocr', coverage: 0.5, needsReview: [] })
    const partialPlan = await execute(tool, { action: 'plan', book: BOOK, targets: [targets[1]] })
    const c2partial = partialPlan.chapters.find(item => item.chapter.code === 'c02')
    ok('plan lists only c02 missing OCR pages 5-8 and CNY 0.006',
      partialPlan.targets?.[0]?.state === 'preparable'
      && JSON.stringify(c2partial?.prepare?.ocr?.missingPages) === JSON.stringify([5, 6, 7, 8])
      && c2partial.prepare.ocr.estimatedPages === 4
      && c2partial.prepare.ocr.estimatedCny === 0.006
      && ocr.startCalls.length === 1 && harness.createCalls.length === 1,
      { prepare: c2partial?.prepare })

    const prep2 = await execute(tool, { action: 'prepare', confirm: true, book: BOOK, targets: [targets[1]] })
    const c2prep = prep2.prepare?.[0]
    ok('prepare recognises only c02 missing pages 5-8 for CNY 0.006 and reuses the existing OCR',
      prep2.ok === true && c2prep?.ok === true && c2prep.ocr.performed === true
      && c2prep.ocr.recognizedPages === 4 && c2prep.ocr.actualCny === 0.006
      && c2prep.prefix.created === true && prep2.targets?.[0]?.state === 'runnable'
      && ocr.startCalls.length === 2 && harness.createCalls.length === 2,
      { prep: c2prep, starts: ocr.startCalls.length, creates: harness.createCalls.length })

    const prepAgain = await execute(tool, { action: 'prepare', confirm: true, book: BOOK, targets })
    ok('a second prepare is an idempotent no-op: no OCR/base session, canonical stays present',
      prepAgain.ok === true
      && prepAgain.prepare.every(item => item.ok === true && item.ocr.performed === false)
      && prepAgain.summary.prepare.ocr.pages === 0 && prepAgain.summary.prepare.ocr.actualCny === 0
      && prepAgain.summary.prepare.baseSessions.created === 0
      && prepAgain.prepare.every(item => item.prefix.reused === true)
      && ocr.startCalls.length === 2 && harness.createCalls.length === 2
      && prepAgain.targets.every(item => item.state === 'runnable'),
      { prepare: prepAgain.prepare, starts: ocr.startCalls.length, creates: harness.createCalls.length })

    const run = await execute(tool, { action: 'run', book: BOOK, targets })
    const c1AfterRun = await readChapterQuiz({ library: prepFixture.library, book: BOOK, code: 'c01' })
    const c2AfterRun = await readChapterQuiz({ library: prepFixture.library, book: BOOK, code: 'c02' })
    ok('run after prepare completes c01/c02 and writes canonical answers/meta',
      run.ok === true && run.targets.length === 2
      && run.targets.every(item => item.state === 'done' && typeof item.sessionId === 'string')
      && harness.createCalls.length === 4
      && harness.followups.filter(item => item.prompt.startsWith('\u2063')).length === 2
      && c1AfterRun !== null && Object.keys(c1AfterRun.answers).length > 0
      && c2AfterRun !== null && Object.keys(c2AfterRun.answers).length > 0,
      { run: run.targets.map(item => item.state), creates: harness.createCalls.length })

    const check = await execute(tool, { action: 'check', book: BOOK, targets })
    ok('check after prepare+run reports all target answers and metadata present',
      check.ok === true && check.targets.every(item => item.state === 'ok'),
      check.targets.map(item => ({ state: item.state, missing: item.missingAnswers, missingMeta: item.missingMetadata })))

    const beforeAnswers = JSON.stringify(
      Object.keys(c1AfterRun.answers).sort().map(key => [key, c1AfterRun.answers[key].body, c1AfterRun.answers[key].origin]))
    const pagePath = chapterExercisePaths(prepFixture.library, BOOK, 'c01').html
    await rm(pagePath)
    const pagePrep = await execute(tool, { action: 'prepare', confirm: true, book: BOOK, targets: [targets[0]] })
    const c1AfterPage = await readChapterQuiz({ library: prepFixture.library, book: BOOK, code: 'c01' })
    const afterAnswers = JSON.stringify(
      Object.keys(c1AfterPage.answers).sort().map(key => [key, c1AfterPage.answers[key].body, c1AfterPage.answers[key].origin]))
    ok('prepare rebuilds a missing canonical page without overwriting existing answers or rerunning OCR',
      pagePrep.ok === true && pagePrep.prepare?.[0]?.ok === true
      && pagePrep.prepare[0].ocr.performed === false
      && pagePrep.prepare[0].canonical.page === 'present'
      && afterAnswers === beforeAnswers
      && ocr.startCalls.length === 2 && harness.createCalls.length === 4
      && await exists(pagePath),
      { prep: pagePrep.prepare?.[0], starts: ocr.startCalls.length, creates: harness.createCalls.length })
  }

  /* ------------------------- prepare failures and skips ----------------- */
  {
    const bothFixture = await makeLibrary()
    extraFixtures.push(bothFixture)
    const ocr = createFakeOcr()
    const harness = createFakeHarness({ behavior: baseOrExerciseAnswer })
    const { tool } = makeBatchTool(bothFixture.library, harness, {
      root: bothFixture.root,
      ocr: ocr.service,
      toolOutput: fakeTextOutput,
      config: { toolsDir: join(bothFixture.root, 'tools'), dataDir: join(bothFixture.root, 'data') },
    })
    const targets = [
      { chapter: 'c01', section: '1.1', questions: [1] },
      { chapter: 'c02', section: '2.1', questions: [1] },
    ]
    const prep = await execute(tool, { action: 'prepare', confirm: true, book: BOOK, targets })
    ok('prepare handles both c01/c02 in one call: OCR 14 pages for CNY 0.021 and two created prefixes',
      prep.ok === true && prep.prepare?.length === 2
      && prep.prepare.every(item => item.ok === true)
      && prep.prepare.reduce((sum, item) => sum + item.ocr.recognizedPages, 0) === 14
      && prep.summary.prepare.ocr.actualCny === 0.021
      && prep.summary.prepare.baseSessions.created === 2
      && ocr.startCalls.length === 2 && harness.createCalls.length === 2
      && prep.targets.every(item => item.state === 'runnable'),
      { prepare: prep.prepare, starts: ocr.startCalls.length, creates: harness.createCalls.length })
  }
  {
    const runningFixture = await makeLibrary()
    extraFixtures.push(runningFixture)
    const ocr = createFakeOcr({ delayMs: 400 })
    const pdf = await fixturePdf(runningFixture, 'c01')
    const source = join(runningFixture.bookDir, BOOK_FILES.c01)
    const started = await ocr.service.start({
      libraryDir: runningFixture.library.libraryDir,
      book: BOOK,
      code: 'c01',
      source,
      pdf,
      pages: pdf.pages,
      whole: false,
      force: false,
    })
    const harness = createFakeHarness({ behavior: baseOrExerciseAnswer })
    const { tool } = makeBatchTool(runningFixture.library, harness, {
      root: runningFixture.root,
      ocr: ocr.service,
      toolOutput: fakeTextOutput,
      config: { toolsDir: join(runningFixture.root, 'tools'), dataDir: join(runningFixture.root, 'data') },
    })
    const prep = await execute(tool, {
      action: 'prepare',
      confirm: true,
      book: BOOK,
      targets: [{ chapter: 'c01', section: '1.1', questions: [1] }],
    })
    ok('prepare waits for an already-running OCR job instead of starting a second one',
      started.state === 'running'
      && prep.ok === true && prep.prepare?.[0]?.ok === true
      && prep.prepare[0].ocr.performed === false
      && ocr.startCalls.length === 1 && harness.createCalls.length === 1
      && prep.targets?.[0]?.state === 'runnable',
      { prep: prep.prepare?.[0], starts: ocr.startCalls.length, creates: harness.createCalls.length })
  }
  {
    const failureFixture = await makeLibrary()
    extraFixtures.push(failureFixture)
    const ocr = createFakeOcr({ failFor: input => (input.code === 'c01' ? 'fake OCR failure' : null) })
    const harness = createFakeHarness({ behavior: baseOrExerciseAnswer })
    const { tool } = makeBatchTool(failureFixture.library, harness, {
      root: failureFixture.root,
      ocr: ocr.service,
      toolOutput: fakeTextOutput,
      config: { toolsDir: join(failureFixture.root, 'tools'), dataDir: join(failureFixture.root, 'data') },
    })
    const prep = await execute(tool, {
      action: 'prepare',
      confirm: true,
      book: BOOK,
      targets: [
        { chapter: 'c01', section: '1.1', questions: [1] },
        { chapter: 'c02', section: '2.1', questions: [1] },
      ],
    })
    ok('an OCR job failure stops prepare (and later chapters) without a base session, canonical write or automatic retry',
      prep.ok === false && prep.prepare?.[0]?.ok === false
      && prep.prepare[0].blockers.some(item => item.code === 'ocr-failed')
      && prep.prepare[0].ocr?.error?.code === 'ocr-failed'
      && prep.prepare.length === 1 && prep.summary.prepare.notAttempted === 1
      && ocr.startCalls.length === 1 && harness.createCalls.length === 0
      && !(await exists(join(failureFixture.library.libraryDir, '.pdfdesk', 'exercises', BOOK, 'c01', 'index.json')))
      && !(await exists(join(failureFixture.library.libraryDir, '.pdfdesk', 'cache', BOOK, 'c02'))),
      { prep: prep.prepare?.[0], starts: ocr.startCalls.length })
  }
  {
    const qualityFixture = await makeLibrary()
    extraFixtures.push(qualityFixture)
    await seedOcr(qualityFixture, 'c01', [1, 2, 3, 4, 5, 6], { text: 'ocr', coverage: 0.5, needsReview: [1] })
    const ocr = createFakeOcr()
    const harness = createFakeHarness({ behavior: baseOrExerciseAnswer })
    const { tool } = makeBatchTool(qualityFixture.library, harness, {
      root: qualityFixture.root,
      ocr: ocr.service,
      toolOutput: fakeTextOutput,
      config: { toolsDir: join(qualityFixture.root, 'tools'), dataDir: join(qualityFixture.root, 'data') },
    })
    const target = { chapter: 'c01', section: '1.1', questions: [1] }
    const plan = await execute(tool, { action: 'plan', book: BOOK, targets: [target] })
    const prep = await execute(tool, { action: 'prepare', confirm: true, book: BOOK, targets: [target] })
    ok('an OCR sidecar failing the quality gate is not auto-retried or billed',
      plan.targets?.[0]?.state === 'blocked'
      && plan.chapters[0]?.prepare?.state === 'blocked'
      && plan.chapters[0].prepare.blockers.some(item => item.code === 'ocr-quality-failed')
      && ocr.startCalls.length === 0
      && prep.ok === false && prep.prepare?.[0]?.ok === false
      && prep.prepare[0].blockers.some(item => item.code === 'ocr-quality-failed')
      && harness.createCalls.length === 0,
      { plan: plan.chapters[0]?.prepare, prep: prep.prepare?.[0] })
  }
  {
    const credentialFixture = await makeLibrary()
    extraFixtures.push(credentialFixture)
    const ocr = createFakeOcr()
    const harness = createFakeHarness({ behavior: baseOrExerciseAnswer })
    const { tool } = makeBatchTool(credentialFixture.library, harness, {
      root: credentialFixture.root,
      ocr: ocr.service,
      ocrConfigured: async () => null,
      toolOutput: fakeTextOutput,
      config: { toolsDir: join(credentialFixture.root, 'tools'), dataDir: join(credentialFixture.root, 'data') },
    })
    const target = { chapter: 'c01', section: '1.1', questions: [1] }
    const plan = await execute(tool, { action: 'plan', book: BOOK, targets: [target] })
    const prep = await execute(tool, { action: 'prepare', confirm: true, book: BOOK, targets: [target] })
    ok('missing OCR credentials block prepare before OCR or a base model is started',
      plan.targets?.[0]?.state === 'blocked'
      && plan.chapters[0]?.prepare?.blockers.some(item => item.code === 'ocr-credential-missing')
      && ocr.startCalls.length === 0
      && prep.ok === false && prep.prepare?.[0]?.blockers.some(item => item.code === 'ocr-credential-missing')
      && harness.createCalls.length === 0,
      { plan: plan.chapters[0]?.prepare, prep: prep.prepare?.[0] })
  }
  {
    const baseFixture = await makeLibrary()
    extraFixtures.push(baseFixture)
    await seedOcr(baseFixture, 'c01', [1, 2, 3, 4, 5, 6], { text: 'ocr', coverage: 1, needsReview: [] })
    const ocr = createFakeOcr()
    const harness = createFakeHarness({
      behavior: ({ prompt }) => (prompt.startsWith('\u2063') ? defaultAnswer(prompt) : { fail: 'fake base failure' }),
    })
    const { tool } = makeBatchTool(baseFixture.library, harness, {
      root: baseFixture.root,
      ocr: ocr.service,
      toolOutput: fakeTextOutput,
      config: { toolsDir: join(baseFixture.root, 'tools'), dataDir: join(baseFixture.root, 'data') },
    })
    const prep = await execute(tool, {
      action: 'prepare',
      confirm: true,
      book: BOOK,
      targets: [{ chapter: 'c01', section: '1.1', questions: [1] }],
    })
    ok('a base-prefix failure stops prepare after reusing OCR, without canonical writes or automatic retry',
      prep.ok === false && prep.prepare?.[0]?.ok === false
      && prep.prepare[0].prefix.created === false
      && prep.prepare[0].blockers.some(item => item.code === 'base-failed')
      && prep.prepare[0].ocr.recognizedPages === 0 && prep.prepare[0].ocr.actualCny === 0
      && ocr.startCalls.length === 0 && harness.createCalls.length === 1
      && !(await exists(join(baseFixture.library.libraryDir, '.pdfdesk', 'exercises', BOOK, 'c01', 'index.json'))),
      { prep: prep.prepare?.[0], starts: ocr.startCalls.length, creates: harness.createCalls.length })
  }
  {
    const readyOcrFixture = await makeLibrary()
    extraFixtures.push(readyOcrFixture)
    await seedOcr(readyOcrFixture, 'c01', [1, 2, 3, 4, 5, 6], { text: 'ocr', coverage: 1, needsReview: [] })
    const ocr = createFakeOcr()
    const harness = createFakeHarness({ behavior: baseOrExerciseAnswer })
    const { tool } = makeBatchTool(readyOcrFixture.library, harness, {
      root: readyOcrFixture.root,
      ocr: ocr.service,
      toolOutput: fakeTextOutput,
      config: { toolsDir: join(readyOcrFixture.root, 'tools'), dataDir: join(readyOcrFixture.root, 'data') },
    })
    const prep = await execute(tool, {
      action: 'prepare',
      confirm: true,
      book: BOOK,
      targets: [{ chapter: 'c01', section: '1.1', questions: [1] }],
    })
    ok('complete OCR with no prefix skips recognition and builds only the prefix/canonical page',
      prep.ok === true && prep.prepare?.[0]?.ok === true
      && prep.prepare[0].ocr.needed === false && prep.prepare[0].ocr.performed === false
      && prep.prepare[0].prefix.created === true
      && prep.prepare[0].canonical.page === 'present'
      && prep.targets?.[0]?.state === 'runnable'
      && ocr.startCalls.length === 0 && harness.createCalls.length === 1,
      { prep: prep.prepare?.[0], starts: ocr.startCalls.length, creates: harness.createCalls.length })
  }
  {
    const nativeFixture = await makeLibrary()
    extraFixtures.push(nativeFixture)
    await seedNativeText(nativeFixture, 'c01', 6)
    const ocr = createFakeOcr()
    const harness = createFakeHarness({ behavior: baseOrExerciseAnswer })
    const { tool } = makeBatchTool(nativeFixture.library, harness, {
      root: nativeFixture.root,
      ocr: ocr.service,
      toolOutput: fakeTextOutput,
      config: { toolsDir: join(nativeFixture.root, 'tools'), dataDir: join(nativeFixture.root, 'data') },
    })
    const prep = await execute(tool, {
      action: 'prepare',
      confirm: true,
      book: BOOK,
      targets: [{ chapter: 'c01', section: '1.1', questions: [1] }],
    })
    ok('a usable native text layer skips OCR and builds only the text prefix/canonical page',
      prep.ok === true && prep.prepare?.[0]?.ok === true
      && prep.prepare[0].ocr.needed === false && prep.prepare[0].ocr.performed === false
      && prep.prepare[0].prefix.mode === 'text'
      && prep.prepare[0].canonical.page === 'present'
      && prep.targets?.[0]?.state === 'runnable'
      && ocr.startCalls.length === 0 && harness.createCalls.length === 1,
      { prep: prep.prepare?.[0], starts: ocr.startCalls.length, creates: harness.createCalls.length })
  }
} finally {
  if (fixture !== null) await rm(fixture.root, { recursive: true, force: true })
  if (prepFixture !== null) await rm(prepFixture.root, { recursive: true, force: true })
  for (const extra of extraFixtures) await rm(extra.root, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`EXERCISE BATCH FAILED (${failures})`)
  process.exit(1)
}
console.log('exercise batch ok')
