/**
 * A scanned chapter's shared-prefix map built from usable OCR text.
 *
 *   node test/ocr-prefix.test.mjs
 *
 * Plain Node: a temp library, real OCR sidecars, a fake agent service and a
 * stubbed extractor. Covers the Host gate (usable OCR → one tool-free text
 * prompt; absent / below the gate / stale / over-limit OCR → the existing
 * page-image prompt), the persisted `scan` + `scanText` map, and the client's
 * OCR-before-prefix ordering (source assertions; the live modal needs the UI).
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/ocr-prefix
 */
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { baseScanOcrPrompt, ensureBaseSession, SCAN_OCR_TEXT_LIMIT } from '../src/host/base-session.js'
import { CHAPTER_SESSIONS_FORMAT, readChapterSessions, writeChapterSessions } from '../src/host/chapter-sessions.js'
import { formatOcrMarkdown, ocrPaths, OCR_ENGINE, writeOcr, writeOcrAllow } from '../src/host/ocr.js'
import { createChapterRoutes } from '../src/host/routes/chapter.js'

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

/* ---------------------------------------------------------- prompt unit -- */

const OCR_TEXT = '## 第 1 页\n\nOCR-KNOWN-TEXT 18.1 测度与可测函数，定理 18.1（单调收敛）。'
const ocrPrompt = baseScanOcrPrompt({ ocrText: OCR_TEXT, bookTitle: '实分析', chapterTitle: '第十八章' })
ok('the OCR prompt embeds the OCR markdown verbatim', ocrPrompt.includes(OCR_TEXT))
ok('the OCR prompt names the chapter', ocrPrompt.includes('实分析') && ocrPrompt.includes('第十八章'))
ok('the OCR prompt keeps the scan map contract (≤800 字 / one line per section / 未核实)',
  ocrPrompt.includes('≤800 字') && ocrPrompt.includes('每节一行') && ocrPrompt.includes('页码范围')
  && ocrPrompt.includes('未核实') && ocrPrompt.includes('只输出章节地图'),
  ocrPrompt.slice(0, 260))
ok('the OCR prompt never asks for page images or text tools',
  !ocrPrompt.includes('pdf_page') && !ocrPrompt.includes('pdf_text'), ocrPrompt.slice(0, 260))
ok('an over-limit OCR text is not truncated into the prompt builder',
  SCAN_OCR_TEXT_LIMIT === 120000)

/* --------------------------------------------------- ensureBaseSession -- */

// The defensive limit inside ensureBaseSession: even if a caller passes an
// over-limit ocrText directly, the page-image prompt is used, not a truncated
// OCR one. The read-image validation (a tool/result exists) still applies.
{
  const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-ocr-prefix-limit-'))
  try {
    let prompt = ''
    const agents = {
      create: async () => ({
        agent: {
          session: { id: 'session-limit' },
          followup: message => { prompt = message.content[0].text },
          whenIdle: async () => undefined,
        },
        dispose: async () => undefined,
      }),
      turnBoundaryOf: () => ({ openTurnStartSeq: null, lastStepStartSeq: 3, lastStepBoundary: { kind: 'end', seq: 3 }, lastTurn: 1 }),
    }
    const result = await ensureBaseSession({
      agents,
      sessionQuery: {
        readSession: async () => ({
          events: [
            { type: 'turn/end', seq: 3, data: { reason: { kind: 'completed' } } },
            { type: 'assistant/message', seq: 2, data: { message: { content: [{ type: 'text', text: '## 章节地图\n18.1 p1-8' }] } } },
            { type: 'tool/result', seq: 1, data: {} },
          ],
        }),
      },
      libraryDir: dir,
      book: 'book',
      code: 'c01',
      cwd: dir,
      pdf: { size: 1, mtimeMs: 1 },
      scan: true,
      ocrText: '字'.repeat(SCAN_OCR_TEXT_LIMIT + 1),
      agentOptions: { provider: 'provider', model: 'model' },
      createMessage: text => ({ role: 'user', content: [{ type: 'text', text }] }),
      newId: () => 'session-limit',
      atSeqOf: () => 3,
    })
    ok('ensureBaseSession itself falls back to the page-image prompt over the OCR limit',
      prompt.includes('pdf_page') && prompt.length < 4000, prompt.length)
    ok('the over-limit fallback still records scan + scanText',
      result.manifest.scan === true && result.manifest.scanText === '## 章节地图\n18.1 p1-8', result.manifest)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/* ----------------------------------------------------------- route H2H -- */

/** One inbound request stream like the Host's `readJson` consumes. */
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

const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-ocr-prefix-'))
const fragmentDir = join(libraryDir, '分片')
const bookDir = join(fragmentDir, 'book1')
const dataDir = join(libraryDir, 'data')
await mkdir(bookDir, { recursive: true })
await mkdir(dataDir, { recursive: true })

const BOOK = 'book1'
const CODES = ['c01', 'c02', 'c03', 'c04', 'c05', 'c06', 'c07', 'c08', 'c09']
const MAP = '## 18.1 测度 → p1-8 · 定理 18.1'
const MAP_OLD = '## 旧地图（读图所得）→ p1-8'

/** The PDF identity fixture: one small PDF per chapter. */
const identities = {}
for (const code of CODES) {
  const file = join(bookDir, `${BOOK}_${code}_p1-1.pdf`)
  await writeFile(file, Buffer.from(`%PDF-1.4 ocr-prefix ${code}`, 'utf8'))
  const info = await stat(file)
  identities[code] = { size: info.size, mtimeMs: Math.round(info.mtimeMs) }
}

const catalog = {
  books: [{
    id: BOOK,
    dir: BOOK,
    title: '一本书',
    chapters: CODES.map((code, index) => ({ code, title: `第${index + 1}章`, file: `${BOOK}_${code}_p1-1`, from: 1, to: 1 })),
  }],
}
const library = { id: 'lib', libraryDir, fragmentDir }

/** Mutable recorder/harness state reset before every route call. */
const state = {
  prompts: [],
  pendingCalls: [],
  archived: [],
  restrictions: [],
  createdIds: [],
  events: [],
  disposed: 0,
  lifecycle: [],
  refreshCalls: [],
  forgotCalls: [],
}

/** A fresh run state for one route call. */
function reset(events) {
  state.prompts.length = 0
  state.pendingCalls.length = 0
  state.archived.length = 0
  state.restrictions.length = 0
  state.createdIds.length = 0
  state.events = events
  state.disposed = 0
  state.lifecycle.length = 0
  state.refreshCalls.length = 0
  state.forgotCalls.length = 0
}

/** An OCR answer with only the required fields `loadOcr` reads, plus the gate's quality block. */
function sidecarFor(identity, options = {}) {
  const quality = { text: 'ocr', coverage: 0.95, needsReview: [], ...(options.quality ?? {}) }
  const pageText = options.pageText ?? 'OCR-KNOWN-TEXT 18.1 测度'
  return {
    version: 1,
    engine: { id: OCR_ENGINE, mode: 'text_recognition', api: 'v1/tools/ocr' },
    pdf: options.pdf ?? { size: identity.size, mtimeMs: identity.mtimeMs },
    quality,
    pages: [{
      n: 1,
      text: pageText,
      blocks: [],
      finish: Array.isArray(quality.needsReview) && quality.needsReview.includes(1) ? 'length' : 'stop',
      chars: pageText.length,
    }],
  }
}

/** The assistant map + a completed turn, with usage; optionally the read-image tool result. */
function turnEvents(mapText, withTool = false) {
  return [
    ...(withTool ? [{ type: 'tool/result', seq: 5, data: {} }] : []),
    {
      type: 'assistant/message',
      seq: 6,
      data: {
        message: { content: [{ type: 'text', text: mapText }] },
        usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120, cacheReadTokens: 0 },
      },
    },
    { type: 'turn/end', seq: 7, data: { reason: { kind: 'completed' } } },
  ]
}

const services = {
  agents: {
    create: async options => {
      state.createdIds.push(options.sessionId)
      if (typeof options.setup === 'function') {
        await options.setup({
          get: name => name === 'tools'
            ? { restrict: filter => { state.restrictions.push(filter) } }
            : undefined,
        })
      }
      return {
        agent: {
          session: { id: options.sessionId },
          followup: message => { state.prompts.push(message); state.lifecycle.push('followup') },
          whenIdle: async () => undefined,
        },
        dispose: async () => { state.disposed += 1 },
      }
    },
    turnBoundaryOf: () => ({ openTurnStartSeq: null, lastStepStartSeq: 6, lastStepBoundary: { kind: 'end', seq: 7 }, lastTurn: 1 }),
  },
  query: { readSession: async () => ({ events: state.events }) },
  presets: {
    resolve: async id => ({ id: id === undefined ? 'standard' : id }),
    mount: async () => undefined,
  },
  workspace: { archiveSession: async id => { state.archived.push(id) } },
  agentOptions: () => ({ provider: 'test-provider', model: 'test-model' }),
  forgetChapter: id => { state.forgotCalls.push(id); state.lifecycle.push('forget') },
  toolVisibilityChanged: async id => { state.refreshCalls.push(id); state.lifecycle.push('refresh') },
}

const routes = createChapterRoutes({
  config: { toolsDir: join(libraryDir, 'tools'), dataDir },
  options: { sessionServices: () => services, ocr: null },
  catalog: async () => catalog,
  activeLibrary: async () => library,
  chapterPdf: async (lib, book, code) => (book === BOOK && CODES.includes(code)
    ? join(bookDir, `${BOOK}_${code}_p1-1.pdf`)
    : null),
  // The text layer is empty for every fixture chapter → every one is a scan.
  toolOutput: async () => JSON.stringify({ pages: [{ page: 1, text: '' }], chars: 0 }),
  pending: {
    put: async (id, entry) => { state.pendingCalls.push(['put', id, entry]); state.lifecycle.push('put') },
    remove: async id => { state.pendingCalls.push(['remove', id]); state.lifecycle.push('remove') },
  },
})
const baseRoute = routes.find(item => item.path === '/pdfdesk/base-session')

/** POST one base-session build for a fixture chapter. */
async function callBaseSession(code) {
  const response = fakeResponse()
  await baseRoute.handler(fakeRequest(JSON.stringify({ book: BOOK, code, mode: '', choice: { mode: 'follow' } })), response)
  return response
}

/** The text of the single user message the base session received, or ''. */
function promptText() {
  return state.prompts.length === 0 ? '' : String(state.prompts[0]?.content?.[0]?.text ?? '')
}

let routeError = null
try {
  /* ------------------------------------------- 1. usable OCR → text path -- */
  await writeOcr(ocrPaths(libraryDir, BOOK, 'c01'), sidecarFor(identities.c01), formatOcrMarkdown(sidecarFor(identities.c01)))
  reset(turnEvents(MAP))
  const good = await callBaseSession('c01')
  const goodPrompt = promptText()
  ok('usable OCR: the base session is built from text, with no tool result needed',
    good.statusCode === 200 && good.json?.ok === true && good.json.base.created === true,
    { status: good.statusCode, json: good.json })
  ok('usable OCR: the single user prompt carries the OCR markdown',
    goodPrompt.includes('OCR-KNOWN-TEXT 18.1') && goodPrompt.includes('≤800 字') && goodPrompt.includes('未核实'),
    goodPrompt.slice(0, 200))
  ok('usable OCR: the prompt never mentions pdf_page / pdf_text',
    !goodPrompt.includes('pdf_page') && !goodPrompt.includes('pdf_text'), goodPrompt.slice(0, 200))
  ok('usable OCR: the tool catalog is restricted to no tools',
    JSON.stringify(state.restrictions) === JSON.stringify([{ allow: [] }]), state.restrictions)
  ok('usable OCR: no temporary pending binding is written', state.pendingCalls.length === 0, state.pendingCalls)
  const goodManifest = await readChapterSessions(libraryDir, BOOK, 'c01')
  ok('usable OCR: sessions.json still stores scan:true + scanText',
    goodManifest !== null && goodManifest.scan === true && goodManifest.scanText === MAP
    && typeof goodManifest.base?.id === 'string' && state.createdIds[0] === goodManifest.base.id,
    goodManifest)
  ok('usable OCR: usage is returned and the base is archived + disposed',
    good.json?.base?.usage?.total === 120 && good.json.base.usage.input === 100 && good.json.base.usage.output === 20
    && state.archived.includes(goodManifest?.base?.id) && state.disposed === 1,
    { usage: good.json?.base?.usage, archived: state.archived, disposed: state.disposed })

  /* ------------------------- 2. needsReview without allow → image path -- */
  const sidecar2 = sidecarFor(identities.c02, { quality: { needsReview: [2] } })
  await writeOcr(ocrPaths(libraryDir, BOOK, 'c02'), sidecar2, formatOcrMarkdown(sidecar2))
  reset(turnEvents(MAP, true))
  const review = await callBaseSession('c02')
  const reviewPrompt = promptText()
  ok('needsReview without an allowance: still the page-image prompt',
    review.statusCode === 200 && reviewPrompt.includes('pdf_page') && reviewPrompt.includes('每批最多 8 页'),
    reviewPrompt.slice(0, 200))
  ok('needsReview without an allowance: the OCR text is not embedded',
    !reviewPrompt.includes('OCR-KNOWN-TEXT'), reviewPrompt.slice(0, 200))
  ok('needsReview without an allowance: the tool catalog keeps pdf_page',
    JSON.stringify(state.restrictions) === JSON.stringify([{ allow: ['pdf_page'] }]), state.restrictions)
  ok('needsReview without an allowance: the chapter is bound for the read turn',
    state.pendingCalls.some(call => call[0] === 'put') && state.pendingCalls.some(call => call[0] === 'remove'),
    state.pendingCalls)
  ok('needsReview fallback refreshes the chapter tool grant after binding and before the model turn',
    state.lifecycle.indexOf('put') >= 0
    && state.lifecycle.indexOf('put') < state.lifecycle.indexOf('forget')
    && state.lifecycle.indexOf('forget') < state.lifecycle.indexOf('refresh')
    && state.lifecycle.indexOf('refresh') < state.lifecycle.indexOf('followup')
    && state.forgotCalls.length === 1 && state.refreshCalls.length === 1
    && state.forgotCalls[0] === state.createdIds[0] && state.refreshCalls[0] === state.createdIds[0],
    { lifecycle: state.lifecycle, forgotCalls: state.forgotCalls, refreshCalls: state.refreshCalls, createdIds: state.createdIds })
  const reviewManifest = await readChapterSessions(libraryDir, BOOK, 'c02')
  ok('needsReview without an allowance: fallback still stores scan + scanText',
    reviewManifest !== null && reviewManifest.scan === true && reviewManifest.scanText === MAP, reviewManifest)

  /* ------------------------- 3. allowed OCR-allow.json → text path -- */
  const sidecar3 = sidecarFor(identities.c03, { quality: { needsReview: [2] } })
  await writeOcr(ocrPaths(libraryDir, BOOK, 'c03'), sidecar3, formatOcrMarkdown(sidecar3))
  await writeOcrAllow(libraryDir, BOOK, 'c03', sidecar3)
  reset(turnEvents(MAP))
  const allowed = await callBaseSession('c03')
  const allowedPrompt = promptText()
  ok('an explicit ocr-allow.json opens the OCR text path',
    allowed.statusCode === 200 && allowedPrompt.includes('OCR-KNOWN-TEXT') && !allowedPrompt.includes('pdf_page'),
    allowedPrompt.slice(0, 200))
  ok('an allowance still embeds in one prompt with no tools',
    JSON.stringify(state.restrictions) === JSON.stringify([{ allow: [] }]) && state.pendingCalls.length === 0,
    { restrictions: state.restrictions, pending: state.pendingCalls })

  /* ------------------------------------ 4. over-limit OCR → image path -- */
  const sidecar4 = sidecarFor(identities.c04)
  const bigMarkdown = `## 第 1 页\n\n${'字'.repeat(SCAN_OCR_TEXT_LIMIT + 5)}`
  await writeOcr(ocrPaths(libraryDir, BOOK, 'c04'), sidecar4, bigMarkdown)
  reset(turnEvents(MAP, true))
  const tooLong = await callBaseSession('c04')
  const tooLongPrompt = promptText()
  ok('OCR over the character limit: falls back to the page-image prompt',
    tooLong.statusCode === 200 && tooLongPrompt.includes('pdf_page') && tooLongPrompt.length < 4000,
    { status: tooLong.statusCode, promptLength: tooLongPrompt.length })
  ok('OCR over the character limit: no truncated OCR text reaches the model',
    !tooLongPrompt.includes('字字字字'), tooLongPrompt.slice(0, 120))

  /* ---------------------------- 5. stale sidecar (PDF mismatch) → image -- */
  const sidecar5 = sidecarFor(identities.c05, { pdf: { size: identities.c05.size + 1, mtimeMs: identities.c05.mtimeMs } })
  await writeOcr(ocrPaths(libraryDir, BOOK, 'c05'), sidecar5, formatOcrMarkdown(sidecar5))
  reset(turnEvents(MAP, true))
  const stale = await callBaseSession('c05')
  ok('a stale sidecar (different PDF identity) falls back to the page-image prompt',
    stale.statusCode === 200 && promptText().includes('pdf_page') && !promptText().includes('OCR-KNOWN-TEXT'),
    promptText().slice(0, 160))

  /* ---------------------------------------- 6. READY-only map → failure -- */
  const sidecar6 = sidecarFor(identities.c06)
  await writeOcr(ocrPaths(libraryDir, BOOK, 'c06'), sidecar6, formatOcrMarkdown(sidecar6))
  reset(turnEvents('READY'))
  const noMap = await callBaseSession('c06')
  ok('the OCR path still rejects a READY-only answer as base-failed',
    noMap.statusCode === 502 && noMap.json?.error?.code === 'base-failed', noMap.json)
  ok('a failed OCR-prefix turn records no manifest and cleans up the base',
    (await readChapterSessions(libraryDir, BOOK, 'c06')) === null
    && state.archived.length === 1 && state.disposed === 1,
    { archived: state.archived, disposed: state.disposed })

  /* --------------------------------- 7. coverage below 0.8 → image path -- */
  const sidecar7 = sidecarFor(identities.c07, { quality: { coverage: 0.79, needsReview: [] } })
  await writeOcr(ocrPaths(libraryDir, BOOK, 'c07'), sidecar7, formatOcrMarkdown(sidecar7))
  reset(turnEvents(MAP, true))
  const lowCoverage = await callBaseSession('c07')
  ok('coverage below 0.8 without an allowance falls back to the page-image prompt',
    lowCoverage.statusCode === 200 && promptText().includes('pdf_page'), promptText().slice(0, 160))

  /* ----------------------------- 8. coverage exactly 0.8 → text path -- */
  const sidecar8 = sidecarFor(identities.c08, { quality: { coverage: 0.8, needsReview: [] } })
  await writeOcr(ocrPaths(libraryDir, BOOK, 'c08'), sidecar8, formatOcrMarkdown(sidecar8))
  reset(turnEvents(MAP))
  const boundary = await callBaseSession('c08')
  ok('coverage exactly 0.8 passes the gate and uses the OCR text prompt',
    boundary.statusCode === 200 && promptText().includes('OCR-KNOWN-TEXT') && !promptText().includes('pdf_page'),
    promptText().slice(0, 160))

  /* ------------------------ 9. old read-image scanText is still reused -- */
  await writeChapterSessions(libraryDir, BOOK, 'c09', {
    format: CHAPTER_SESSIONS_FORMAT,
    base: { id: 'session-old-scan', atSeq: 12 },
    pdf: identities.c09,
    branches: {},
    scan: true,
    scanText: MAP_OLD,
  })
  await writeOcr(ocrPaths(libraryDir, BOOK, 'c09'), sidecarFor(identities.c09), formatOcrMarkdown(sidecarFor(identities.c09)))
  reset(turnEvents('new map'))
  const oldMap = await callBaseSession('c09')
  ok('an existing scanText map is reused even when OCR is now usable',
    oldMap.statusCode === 200 && oldMap.json?.base?.created === false && oldMap.json.base.id === 'session-old-scan'
    && oldMap.json.base.usage === null && state.prompts.length === 0 && state.createdIds.length === 0,
    { json: oldMap.json, prompts: state.prompts.length, created: state.createdIds.length })
} catch (error) {
  routeError = error
} finally {
  await rm(libraryDir, { recursive: true, force: true })
}
ok('the OCR prefix route scenario runs without a thrown error', routeError === null,
  routeError === null ? null : String(routeError && routeError.stack ? routeError.stack : routeError))

/* ------------------------------------------------------- client ordering -- */

const createSource = readFileSync(new URL('../src/client/features/sessions/create.js', import.meta.url), 'utf8')
const waitBlockAt = createSource.indexOf('const waitForOcr = async')
const waitBlockEnd = createSource.indexOf('// P3-2f', waitBlockAt)
const waitBlock = waitBlockAt >= 0 && waitBlockEnd > waitBlockAt ? createSource.slice(waitBlockAt, waitBlockEnd) : ''
ok('the client defines a waitForOcr helper that calls waitOcrSettled',
  waitBlock.includes('await waitOcrSettled(ocrTarget)') && waitBlock.includes('if (ocrTarget === null) return null'), waitBlock)
ok('the OCR wait never throws on OCR failure or timeout (it resolves and continues)',
  waitBlock !== '' && !/\bthrow\b/u.test(waitBlock), waitBlock)
ok('a failed or timed-out OCR still returns so the prefix is built (Host falls back)',
  waitBlock.includes('ocrResult = settled') && !/if \(settled\.state === .(error|cancelled|timeout).*return/u.test(waitBlock), waitBlock)

const prefixOnlyAt = createSource.indexOf('if (prefixOnly) {')
const prefixWaitAt = createSource.indexOf('await waitForOcr()', prefixOnlyAt)
const prefixBuildAt = createSource.indexOf('await ensureSharedPrefix(book.id, chapter.code)', prefixOnlyAt)
ok('prefixOnly (新建前缀与 OCR) awaits OCR settlement before ensureSharedPrefix',
  prefixOnlyAt >= 0 && prefixWaitAt > prefixOnlyAt && prefixBuildAt > prefixWaitAt,
  { prefixOnlyAt, prefixWaitAt, prefixBuildAt })

const branchWaitAt = createSource.indexOf('await waitForOcr()', prefixBuildAt)
const branchBuildAt = createSource.indexOf('branchInfo = await ensureSharedBranch', prefixBuildAt)
ok('the branch path awaits OCR settlement before ensureSharedBranch',
  branchWaitAt > prefixBuildAt && branchBuildAt > branchWaitAt, { branchWaitAt, branchBuildAt })
ok('the wait modal is scheduled before the OCR wait so both progress lines show',
  createSource.indexOf('let waitTimer = null') < branchWaitAt,
  { timer: createSource.indexOf('let waitTimer = null'), prefixBuildAt, branchWaitAt })
ok('the done dialog no longer waits a second time for an already settled OCR',
  createSource.includes('awaitingOcr: gateOnOcr && ocrResult === null')
  && createSource.includes('if (gateOnOcr && ocrTarget !== null && ocrResult === null)'),
  createSource.slice(createSource.indexOf('awaitingOcr: gateOnOcr'), createSource.indexOf('awaitingOcr: gateOnOcr') + 80))

const sessionsSource = readFileSync(new URL('../src/client/features/sessions/index.js', import.meta.url), 'utf8')
ok('ensureSharedBranch / ensureSharedPrefix still both POST base-session',
  (sessionsSource.match(/request\('POST', 'base-session'/gu) ?? []).length === 2,
  (sessionsSource.match(/request\('POST', 'base-session'/gu) ?? []).length)

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
