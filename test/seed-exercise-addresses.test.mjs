/**
 * The exercise address index appended to an exercise branch's hidden section
 * (N6b-2).
 *
 *   node test/seed-exercise-addresses.test.mjs
 *
 * The model can only fill `article_pdf({ addresses })` when it has seen the
 * chapter's `exr` addresses. The index lists only `kind: 'exr'` rows the source
 * resolves, in source order, in the compact `- number · address · pN · title`
 * form; it is capped so a chapter with hundreds of exercises cannot push the
 * real chapter text out of the section. `chapter.js` appends it to the section
 * text / scan map, and the exercise contract points at the header's name, so
 * this test also pins the two compositions that carry it.
 */
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CHAPTER_SESSIONS_FORMAT, writeChapterSessions } from '../src/host/chapter-sessions.js'
import { chapterSectionText, exerciseAddressIndex, scanSectionText } from '../src/host/base-session.js'
import { PARSER_VERSION } from '../src/host/chapter-source.js'
import { createChapterRoutes } from '../src/host/routes/chapter.js'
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

/** An `exr` theorem row. */
function exercise(number, id, page = 1, title = '', statement = '') {
  return { id, kind: 'exr', number, title, page, pageEnd: page, statement, proofId: '' }
}

/** A chapter source record with the given rows. */
function source(theorems) {
  return {
    format: 1,
    book: 'book',
    code: 'c18',
    provider: 'text',
    sections: [{ id: 's-18.1', number: '18.1', title: '第一节', page: 1, order: 0 }],
    theorems,
    proofs: [],
    figures: [],
    tables: [],
  }
}

ok('no record yields no index', exerciseAddressIndex(null) === '')
ok('an empty record yields no index', exerciseAddressIndex({}) === '')
ok('a chapter without exr rows yields no index',
  exerciseAddressIndex(source([{ id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '定理', page: 3 }])) === '')

const index = exerciseAddressIndex(source([
  { id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '定理', page: 3 },
  exercise('1', 'thm-exr-1', 9, '最小二乘'),
  { id: '', kind: 'exr', number: '', title: '不是真地址', page: 4 },
  exercise('2', 'thm-exr-2', 10, '', '用正规方程求极小值'),
  exercise('3', 'thm-exr-3', 0, '投影'),
]))
ok('the index names itself so the contract can point at it', index.includes('习题地址索引'), index)
ok('the index points both canonical solves and explicit HTML products at its addresses',
  index.includes('pdfdesk-solutions') && index.includes('article_pdf'), index.slice(0, 180))
ok('the index tells the model to copy verbatim and to use an empty string otherwise',
  index.includes('逐字复制') && index.includes('空字符串'), index)
ok('the index says addresses only affect HTML anchors',
  index.includes('HTML 锚点') && !index.includes('PDF'), index)
ok('the index names the owning exercise group before its number rows',
  index.includes('【题组】习题一 · 18.1 第一节'), index.split('\n').slice(0, 4))
const lines = index.split('\n').filter(line => line.startsWith('- '))
ok('only exr rows are listed, in source order',
  lines.length === 3
  && lines[0] === '- 1 · thm-exr-1 · p9 · 最小二乘'
  && lines[1].startsWith('- 2 · thm-exr-2 · p10 · ')
  && lines[2] === '- 3 · thm-exr-3 · p? · 投影', lines)
ok('a row without a title falls back to its statement',
  lines[1].includes('用正规方程求极小值'), lines[1])
ok('an unresolvable id (empty) is not listed and does not count', !index.includes('不是真地址'))

const many = Array.from({ length: 205 }, (_, i) => exercise(String(i + 1), `thm-exr-${i + 1}`, i + 1, `题 ${i + 1}`))
const capped = exerciseAddressIndex(source(many))
const cappedDetails = capped.split('\n').filter(line => /^- \d+ · /u.test(line))
ok('a long exercise list caps only the detail rows, not the addresses',
  cappedDetails.length < 205 && capped.includes('【仅地址补全】') && capped.includes('全部 205 个地址都已给出'),
  capped.slice(-260))
ok('the truncated index count counts detail rows rather than group headings',
  capped.includes(`上面题面明细 ${cappedDetails.length} 题`), capped.slice(-260))
ok('the cap no longer claims the omitted exercises have no addresses',
  !capped.includes('其余题没有地址'), capped.slice(-260))
ok('a capped index tells the model the completion is still in the book',
  capped.includes('不得说它们“未见于习题地址索引”'), capped.slice(-400))
const addressTokens = new Set(capped.split(/[\s·；：=（）]+/u).filter(token => token.startsWith('thm-exr-')))
ok('every omitted exercise still has its exact address in the compact completion',
  many.every(row => addressTokens.has(row.id)),
  many.filter(row => !addressTokens.has(row.id)).slice(0, 3))
ok('the compact completion keeps the owning group label',
  capped.includes('- 习题一 · 18.1 第一节：'), capped.split('\n').slice(-3))
ok('the detailed rows stay within the compactness budget',
  cappedDetails.join('\n').length <= 4000, cappedDetails.join('\n').length)

// `chapter.js` appends the index after the chapter text / scan map; both
// compositions must keep it at the tail (below the 120k chapter-text clip the
// index would be the first thing lost, so typical chapters are what this pins).
ok('appending the index to the chapter section keeps it at the tail',
  chapterSectionText('章节规则', `章节正文\n\n${index}`).endsWith(index))
ok('appending the index to a scan section keeps it at the tail',
  scanSectionText('章节规则', `章节地图\n\n${index}`).endsWith(index))

/* ------------------------------------------------ route glue (exercise) -- */
// The formatter is only half the promise: `routes/chapter.js` has to append it
// to the exercise branch's hidden section (and only to the exercise one). This
// drives the real handler with a fake agent service and captures the section.

/** The POST body as the inbound request stream `readJson` consumes. */
function fakeRequest(body) {
  const listeners = {}
  const request = {
    method: 'POST',
    url: '/pdfdesk/base-session',
    headers: { host: '127.0.0.1:53276', origin: 'http://127.0.0.1:53276', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
    on(event, listener) {
      (listeners[event] ??= []).push(listener)
    },
    destroy() {},
  }
  setTimeout(() => {
    for (const listener of listeners.data ?? []) listener(Buffer.from(body, 'utf8'))
    for (const listener of listeners.end ?? []) listener()
  }, 0)
  return request
}

/** A response `sendJson`/`fail` can write to. */
function fakeResponse() {
  return {
    statusCode: 0,
    headers: {},
    json: undefined,
    writableEnded: false,
    destroyed: false,
    writeHead(statusCode, headers) {
      this.statusCode = statusCode
      this.headers = headers
    },
    end(chunk) {
      this.json = chunk === undefined ? undefined : JSON.parse(chunk)
      this.writableEnded = true
    },
  }
}

/** Run `/pdfdesk/base-session` against a text chapter and a scan chapter. */
async function exerciseBranchSection() {
  const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-seed-index-route-'))
  try {
    const fragmentDir = join(libraryDir, '分片')
    const bookDir = join(fragmentDir, 'book1')
    await mkdir(bookDir, { recursive: true })
    await mkdir(join(libraryDir, 'data'), { recursive: true })
    const pdfFile = join(bookDir, 'book1_c01_p1-1.pdf')
    await writeFile(pdfFile, '%PDF-1.4 seed-index route', 'utf8')
    const scanPdf = join(bookDir, 'book1_c02_p3-4.pdf')
    await writeFile(scanPdf, '%PDF-1.4 seed-index scan route', 'utf8')
    const unsourcedPdf = join(bookDir, 'book1_c03_p5-5.pdf')
    await writeFile(unsourcedPdf, '%PDF-1.4 seed-index unsourced route', 'utf8')
    const info = await stat(pdfFile)
    const scanInfo = await stat(scanPdf)
    const unsourcedInfo = await stat(unsourcedPdf)
    const chapterBody = '第一章正文。这里放足够长的中文，让文字层质量检查判定为可用文字层。\n\n练习题\n\n1. 最小二乘。'
    await writeChapterSessions(libraryDir, 'book1', 'c01', {
      format: CHAPTER_SESSIONS_FORMAT,
      base: { id: 'session-base', atSeq: 3 },
      pdf: { size: info.size, mtimeMs: Math.round(info.mtimeMs) },
      branches: {},
    })
    await writeChapterSessions(libraryDir, 'book1', 'c02', {
      format: CHAPTER_SESSIONS_FORMAT,
      base: { id: 'session-scan-base', atSeq: 2 },
      pdf: { size: scanInfo.size, mtimeMs: Math.round(scanInfo.mtimeMs) },
      branches: {},
      scan: true,
      scanText: '## 8.1 p3-4\n关键定理 24',
    })
    await writeChapterSessions(libraryDir, 'book1', 'c03', {
      format: CHAPTER_SESSIONS_FORMAT,
      base: { id: 'session-unsourced-base', atSeq: 2 },
      pdf: { size: unsourcedInfo.size, mtimeMs: Math.round(unsourcedInfo.mtimeMs) },
      branches: {},
    })
    await writeSource({ libraryDir }, 'book1', 'c01', {
      format: 1,
      book: 'book1',
      code: 'c01',
      parserVersion: PARSER_VERSION,
      provider: 'text',
      theorems: [exercise('1', 'thm-exr-1', 9, '最小二乘')],
    })
    await writeSource({ libraryDir }, 'book1', 'c02', {
      format: 1,
      book: 'book1',
      code: 'c02',
      parserVersion: PARSER_VERSION,
      provider: 'ocr',
      theorems: [exercise('9', 'thm-exr-9', 30, '扫描题')],
    })
    let section = null
    const services = {
      agents: {
        async create(options) {
          await options.setup({
            get: name => (name === 'systemPrompt'
              ? { section: config => { section = config } }
              : undefined),
          })
          return { agent: {} }
        },
        get: () => undefined,
      },
      query: { readSession: async () => ({ events: [] }) },
      presets: {},
      workspace: { archiveSession: async () => {} },
      agentOptions: () => ({ provider: 'provider', model: 'model' }),
    }
    const route = createChapterRoutes({
      config: { toolsDir: join(libraryDir, 'tools'), dataDir: join(libraryDir, 'data') },
      options: { sessionServices: () => services },
      pending: { put: async () => {}, remove: async () => {} },
      catalog: async () => ({
        books: [{
          id: 'book1',
          dir: 'book1',
          title: '一本书',
          chapters: [
            { code: 'c01', title: '1', file: 'book1_c01_p1-1', from: 1, to: 1 },
            { code: 'c02', title: '2', file: 'book1_c02_p3-4', from: 3, to: 4 },
            { code: 'c03', title: '3', file: 'book1_c03_p5-5', from: 5, to: 5 },
          ],
        }],
      }),
      activeLibrary: async () => ({ id: 'lib', libraryDir, fragmentDir }),
      chapterPdf: async (library, book, code) => {
        if (book !== 'book1') return null
        if (code === 'c01') return pdfFile
        if (code === 'c02') return scanPdf
        if (code === 'c03') return unsourcedPdf
        return null
      },
      toolOutput: async (script, args) => {
        const source = typeof args?.[0] === 'string' ? args[0] : ''
        if (source.endsWith('book1_c02_p3-4.pdf')) {
          return JSON.stringify({ pages: [{ page: 3, text: '' }, { page: 4, text: '' }], chars: 0 })
        }
        return JSON.stringify({ pages: [{ page: 1, text: chapterBody }], chars: chapterBody.length })
      },
    }).find(item => item.path === '/pdfdesk/base-session')
    const call = async (mode, code = 'c01') => {
      section = null
      const response = fakeResponse()
      await route.handler(fakeRequest(JSON.stringify({
        book: 'book1', code, mode, section: true, brief: '本章规则',
      })), response)
      return { response, text: section === null ? '' : section.text() }
    }
    const exerciseRoute = await call('exercise')
    const guideRoute = await call('guide')
    const scanRoute = await call('exercise', 'c02')
    const unsourcedRoute = await call('exercise', 'c03')
    return { exerciseRoute, guideRoute, scanRoute, unsourcedRoute, chapterBody }
  } finally {
    await rm(libraryDir, { recursive: true, force: true })
  }
}

const routeState = await exerciseBranchSection()
try {
  ok('the exercise base-session route creates its branch',
    routeState.exerciseRoute.response.statusCode === 200
    && routeState.exerciseRoute.response.json.branch.created === true,
    routeState.exerciseRoute.response.json)
  ok('the exercise section carries the chapter text and then the index',
    routeState.exerciseRoute.text.includes(routeState.chapterBody)
    && routeState.exerciseRoute.text.indexOf(routeState.chapterBody) < routeState.exerciseRoute.text.indexOf('习题地址索引')
    && routeState.exerciseRoute.text.endsWith('最小二乘'), routeState.exerciseRoute.text.slice(-260))
  ok('the route index copies the source address verbatim',
    routeState.exerciseRoute.text.includes('thm-exr-1') && routeState.exerciseRoute.text.includes('p9'),
    routeState.exerciseRoute.text.slice(-260))
  ok('other modes never get the exercise address index',
    routeState.guideRoute.response.statusCode === 200
    && !routeState.guideRoute.text.includes('习题地址索引'), routeState.guideRoute.text.slice(-160))
  ok('a scan exercise branch carries the scan map and then the index',
    routeState.scanRoute.response.statusCode === 200
    && routeState.scanRoute.response.json.branch.created === true
    && routeState.scanRoute.text.includes('关键定理 24')
    && routeState.scanRoute.text.indexOf('关键定理 24') < routeState.scanRoute.text.indexOf('习题地址索引')
    && routeState.scanRoute.text.endsWith('扫描题'), routeState.scanRoute.text.slice(-260))
  ok('the scan route index copies the source address verbatim',
    routeState.scanRoute.text.includes('thm-exr-9') && routeState.scanRoute.text.includes('p30'),
    routeState.scanRoute.text.slice(-260))
  ok('an exercise branch without a stored source builds it from the prepared text first',
    routeState.unsourcedRoute.response.statusCode === 200
    && routeState.unsourcedRoute.text.includes('习题地址索引')
    && routeState.unsourcedRoute.text.includes('thm-exr-1')
    && routeState.unsourcedRoute.text.includes('【题组】章首练习'),
    routeState.unsourcedRoute.text.slice(-400))
} catch (error) {
  ok('the exercise route glue runs', false, String(error && error.message !== undefined ? error.message : error))
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SEED EXERCISE ADDRESSES FAILED (${failures})`)
  process.exit(1)
}
console.log('seed exercise addresses ok')
