/**
 * Background illustration jobs: the HTTP/service side of the workbench UX.
 *
 *   node test/math-figure-workbench-jobs.test.mjs
 *
 * Uses a temp library and a controllable fake model stream; no network, real
 * user library, DSH host or browser is touched. Pins:
 *   - POST /generate returns 202 + jobId/placeholder immediately (model pending);
 *   - one in-flight job per context (dedupe), a cap on parallel jobs, body and
 *     instruction limits, trusted identity/scope, one validation retry;
 *   - generating placeholders are durable/visible, failures are durable and
 *     retryable in place, a DSH restart turns orphaned generating rows into
 *     visible interrupted failures, old records stay readable;
 *   - the legacy synchronous contract (mode:'sync' / ?mode=sync / Prefer: wait
 *     and service.generateFigure) still returns the old 200 {figure}.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  ILLUSTRATION_MAX_JOBS,
  createIllustrationService,
} from '../packages/math-figure/src/illustration-service.js'
import { ILLUSTRATION_SCHEMA_VERSION } from '../packages/math-figure/src/illustration/index.js'
import {
  ILLUSTRATION_STATUSES,
  figurePaths,
  illustrationDir,
  readFigure as readStoredFigure,
  setFigureJob,
  writeFigurePlaceholder,
} from '../packages/math-figure/src/illustration-store.js'

let passed = 0
function ok(name, condition, detail) {
  if (condition) {
    passed += 1
    console.log(`PASS  ${name}`)
    return
  }
  console.error(`FAIL  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`)
  process.exitCode = 1
  throw new Error(`check failed: ${name}`)
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitFor(fn, label) {
  for (let index = 0; index < 800; index += 1) {
    const value = await fn()
    if (value) return value
    await wait(5)
  }
  throw new Error(`timeout waiting for ${label}`)
}

function argumentDoc(overrides = {}) {
  return {
    schema: ILLUSTRATION_SCHEMA_VERSION,
    kind: 'argument',
    id: 'arg-test',
    title: '已知推出结论',
    scope: { level: 'card', book: 'book-a', chapter: 'c01', address: 'thm-1.1' },
    target: 'goal',
    statements: [
      { id: 'given', kind: 'given', label: '已知条件 A' },
      { id: 'goal', kind: 'goal', label: '目标结论 B' },
    ],
    steps: [{ id: 'step-1', kind: 'infer', premises: ['given'], conclusion: 'goal', rule: '由已知直接推出' }],
    layout: { rankdir: 'TB' },
    ...overrides,
  }
}

function mindmapDoc(overrides = {}) {
  return {
    schema: ILLUSTRATION_SCHEMA_VERSION,
    kind: 'mindmap',
    id: 'map-test',
    title: '本章思维导图',
    scope: { level: 'chapter', book: 'book-a', chapter: 'c01' },
    root: 'root',
    nodes: [
      { id: 'root', parent: null, kind: 'chapter', label: '第一章' },
      { id: 'sec-1', parent: 'root', kind: 'section', label: '第一节' },
      { id: 'thm-1', parent: 'sec-1', kind: 'theorem', label: '直接推出' },
    ],
    ...overrides,
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

/**
 * A fake `llm.stream`: queued replies win; otherwise each call waits for the
 * test to call respond()/fail(). This lets a test return from POST before the
 * model has produced anything (the whole point of the 202 job contract).
 */
function createManualLlm() {
  const calls = []
  const replies = []
  const pending = []
  const llm = {
    calls,
    pending,
    replies,
    async resolveModelInfo() {
      return { inputModalities: ['text'], reasoning: { efforts: [{ id: 'low' }, { id: 'high' }, { id: 'max' }] } }
    },
    async *stream(options) {
      calls.push(options)
      let reply
      if (replies.length > 0) reply = replies.shift()
      else reply = await new Promise((resolve, reject) => pending.push({ resolve, reject }))
      if (reply instanceof Error) throw reply
      const text = typeof reply === 'function' ? reply(options) : reply
      const middle = Math.floor(text.length / 2)
      if (middle > 0) yield { type: 'text-delta', text: text.slice(0, middle) }
      if (middle < text.length) yield { type: 'text-delta', text: text.slice(middle) }
      yield { type: 'finish', reason: { kind: 'completed' } }
    },
    respond(text) {
      const next = pending.shift()
      if (next === undefined) throw new Error('no model call waiting for a reply')
      next.resolve(text)
    },
    fail(error) {
      const next = pending.shift()
      if (next === undefined) throw new Error('no model call waiting for an error')
      next.reject(error)
    },
    queue(...items) {
      replies.push(...items)
    },
  }
  return llm
}

function makeResponse() {
  return {
    statusCode: 0,
    headers: {},
    raw: Buffer.from(''),
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers = {}) {
      this.statusCode = status
      Object.assign(this.headers, headers)
    },
    end(chunk) {
      this.raw = chunk === undefined ? Buffer.from('') : Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
      this.writableEnded = true
    },
  }
}

async function call(service, request) {
  const method = request.method ?? 'GET'
  const query = request.query === undefined ? '' : `?${new URLSearchParams(request.query).toString()}`
  const bodyText = request.body === undefined
    ? ''
    : typeof request.body === 'string' ? request.body : JSON.stringify(request.body)
  const headers = { host: '127.0.0.1:59721', ...(request.headers ?? {}) }
  const fakeRequest = {
    method,
    url: `http://127.0.0.1:59721${request.path}${query}`,
    headers,
    socket: { remoteAddress: request.remoteAddress ?? '127.0.0.1' },
  }
  if (method === 'POST') {
    fakeRequest[Symbol.asyncIterator] = async function* chunks() {
      if (bodyText !== '') yield Buffer.from(bodyText)
    }
  }
  const response = makeResponse()
  await service.handle(fakeRequest, response)
  const text = response.raw.toString('utf8')
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    // HTML / plain-text responses are expected for the UI fallback paths.
  }
  return { status: response.statusCode, headers: response.headers, text, json }
}

function makeContexts(library) {
  const cards = [
    {
      id: 'card-thm-1.1',
      address: 'thm-1.1',
      kind: 'theorem',
      title: '定理 1.1',
      page: 2,
      blocks: [
        {
          id: 'blk-1',
          type: 'guide-card',
          title: '直接推出',
          text: '目标卡片独有文本_ZETA：已知 A，推出 B。',
          fields: { name: '直接推出', condition: 'A', conclusion: 'B' },
        },
        { id: 'blk-2', type: 'figure', title: '旧图', text: '![旧图](old.svg)' },
      ],
    },
    {
      id: 'card-def-1.2',
      address: 'def-1.2',
      kind: 'definition',
      title: '定义 1.2',
      blocks: [{ id: 'blk-3', type: 'guide-gap', text: '另一张卡片独有文本_OMEGA。' }],
    },
  ]
  return {
    book: { id: 'book-a', title: '线性代数' },
    chapters: {
      c01: { ok: true, book: { id: 'book-a', title: '线性代数' }, chapter: { code: 'c01', title: '第一章' }, notebook: { format: 1, cards }, source: { format: 1, sections: [], theorems: [], proofs: [], figures: [], tables: [] } },
      c02: { ok: true, book: { id: 'book-a', title: '线性代数' }, chapter: { code: 'c02', title: '第二章' }, notebook: { format: 1, cards }, source: { format: 1, sections: [], theorems: [], proofs: [], figures: [], tables: [] } },
    },
  }
}

async function createEnv() {
  const work = await mkdtemp(join(tmpdir(), 'math-figure-jobs-'))
  const libraryDir = join(work, 'library')
  const packagesDir = join(work, 'packages')
  await mkdir(libraryDir, { recursive: true })
  await mkdir(packagesDir, { recursive: true })
  const library = { id: 'lib-jobs', name: '测试书库', libraryDir }
  const base = makeContexts(library)
  const longCards = Array.from({ length: 70 }, (_, index) => ({
    id: `card-${index}`,
    address: `s-${index + 1}`,
    kind: 'theorem',
    title: `卡片 ${index + 1}`,
    blocks: [{
      id: `blk-${index}`,
      type: 'guide-card',
      text: `${index === 69 ? 'TAIL_MARKER_999 ' : ''}内容${index + 1} ` + '很长'.repeat(200),
    }],
  }))
  const contexts = {
    'book-a|c01': { ok: true, library, ...base.chapters.c01 },
    'book-a|c02': { ok: true, library, ...base.chapters.c02 },
    'book-long|c01': {
      ok: true,
      library,
      book: { id: 'book-long', title: '长章' },
      chapter: { code: 'c01', title: '长章' },
      notebook: { format: 1, cards: longCards },
      source: { format: 1 },
    },
  }
  const desk = {
    async chapterContext(book, code) {
      const wanted = `${book}|${code}`
      return contexts[wanted] ?? { ok: false, code: 'unknown-chapter', message: `书库里没有 ${book} ${code}` }
    },
  }
  const llm = createManualLlm()
  let selection = { provider: 'fake', model: 'fake-model' }
  const ctx = {
    get(name) {
      if (name === 'pdfdesk') return desk
      if (name === 'llm') return llm
      if (name === 'agentDefaultModel') return { currentSelection: () => selection }
      return undefined
    },
  }
  const service = createIllustrationService(ctx, { packagesDir })
  const list = async (book = 'book-a', code = 'c01', target = service) => {
    const response = await call(target, { path: '/math-figure/figures', query: { book, code } })
    return response
  }
  const getFigure = async (id, book = 'book-a', code = 'c01', target = service) => call(target, {
    path: '/math-figure/figure', query: { book, code, id },
  })
  const getJob = async (id, book = 'book-a', code = 'c01', target = service) => call(target, {
    path: '/math-figure/job', query: { book, code, id },
  })
  const waitJob = async (id, states = ['done', 'failed'], book = 'book-a', code = 'c01', target = service) => {
    for (let index = 0; index < 1000; index += 1) {
      const response = await getJob(id, book, code, target)
      if (response.json && response.json.ok === true && states.includes(response.json.job.state)) return response
      await wait(5)
    }
    throw new Error(`timeout waiting for job ${id} in ${states.join('/')}`)
  }
  const start = (body, target = service) => call(target, { method: 'POST', path: '/math-figure/generate', body })
  return {
    work, libraryDir, library, contexts, desk, llm, ctx, packagesDir, service,
    list, getFigure, getJob, waitJob, start,
    newService() { return createIllustrationService(ctx, { packagesDir }) },
    async cleanup() {
      await rm(work, { recursive: true, force: true })
    },
  }
}

/* ====================================================================== */
/* A. default async contract, placeholder, single-flight, long task, gallery */
/* ====================================================================== */
{
  const env = await createEnv()
  try {
    ok('the service publishes the parallel job cap and the four persisted statuses',
      ILLUSTRATION_MAX_JOBS === 3
      && ['draft', 'confirmed', 'generating', 'failed'].every(status => ILLUSTRATION_STATUSES.includes(status))
      && typeof env.service.getJob === 'function' && typeof env.service.startGenerateJob === 'function',
      { max: ILLUSTRATION_MAX_JOBS, statuses: ILLUSTRATION_STATUSES })

    const started = await env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1' })
    const jobId = started.json?.jobId
    ok('POST /generate returns 202 immediately with a jobId and a generating placeholder',
      started.status === 202 && started.json?.ok === true
      && /^fig-[0-9a-f]{16}$/u.test(jobId)
      && started.json.jobId === started.json.job.id
      && started.json.job.state === 'generating' && started.json.job.mode === 'new'
      && started.json.job.kind === 'argument' && started.json.job.address === 'thm-1.1'
      && started.json.figure.id === jobId && started.json.figure.status === 'generating'
      && started.json.figure.width === 0 && started.json.figure.height === 0,
      started.json)

    // The HTTP response resolved before the model stream was answered.
    await waitFor(() => env.llm.calls.length === 1, 'first model call')
    const call1 = env.llm.calls[0]
    const prompt1 = call1?.messages?.[0]?.content?.[0]?.text ?? ''
    ok('the background model call keeps selection, temperature, capped effort and routing id',
      call1.provider === 'fake' && call1.model === 'fake-model'
      && call1.temperature === 0.2 && call1.reasoningEffort === 'high'
      && typeof call1.sessionId === 'string' && call1.sessionId.startsWith('session-math-figure-'),
      { provider: call1?.provider, effort: call1?.reasoningEffort })
    ok('the job prompt keeps the target-card fence, guide, trusted address and fixed id',
      prompt1.includes('目标卡片独有文本_ZETA') && prompt1.includes('直接推出')
      && !prompt1.includes('另一张卡片独有文本_OMEGA')
      && prompt1.includes('statements') && prompt1.includes('dsh.illustration/1')
      && prompt1.includes('"address":"thm-1.1"') && prompt1.includes(JSON.stringify(jobId)),
      prompt1.slice(0, 300))

    const duringList = await env.list()
    ok('while the model is pending the gallery lists the durable generating placeholder',
      duringList.status === 200 && duringList.json.items.length === 1
      && duringList.json.items[0].id === jobId
      && duringList.json.items[0].status === 'generating'
      && duringList.json.items[0].doc === undefined && duringList.json.items[0].svg === undefined
      && duringList.json.items[0].error === undefined,
      duringList.json)
    const duringFigure = await env.getFigure(jobId)
    ok('GET /figure returns a generating placeholder without pretending to be a document',
      duringFigure.status === 200 && duringFigure.json.figure.status === 'generating'
      && duringFigure.json.figure.id === jobId
      && duringFigure.json.figure.doc === undefined && duringFigure.json.figure.svg === '',
      duringFigure.json)
    const duringJob = await env.getJob(jobId)
    ok('GET /job reports the in-flight job as generating',
      duringJob.status === 200 && duringJob.json.job.state === 'generating'
      && duringJob.json.job.id === jobId && duringJob.json.job.mode === 'new'
      && duringJob.json.figure.status === 'generating')
    const saveDuring = await call(env.service, {
      method: 'POST',
      path: '/math-figure/save',
      body: { book: 'book-a', code: 'c01', doc: argumentDoc({ id: jobId }) },
    })
    ok('saving over a job-owned figure is refused with 409 instead of racing the worker',
      saveDuring.status === 409 && saveDuring.json?.error?.code === 'job-in-progress')
    ok('the refusal left the placeholder untouched',
      (await env.getJob(jobId)).json.job.state === 'generating')

    const duplicate = await env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1' })
    ok('a duplicate generate for the same context returns the running job and never calls the model again',
      duplicate.status === 200 && duplicate.json?.deduplicated === true
      && duplicate.json.jobId === jobId && duplicate.json.job.state === 'generating'
      && env.llm.calls.length === 1
      && (await env.list()).json.items.length === 1,
      { status: duplicate.status, calls: env.llm.calls.length })

    env.llm.respond(JSON.stringify(argumentDoc({
      id: 'model-must-not-keep-this',
      title: '后台生成的图',
      scope: { level: 'card', book: 'evil-book', chapter: 'c99', address: 'evil-address' },
    })))
    const done = await env.waitJob(jobId)
    ok('when the background model finishes the job becomes done with a draft summary',
      done.json.job.state === 'done' && done.json.job.mode === 'new'
      && done.json.figure.status === 'draft' && done.json.figure.title === '后台生成的图'
      && done.json.figure.id === jobId,
      done.json)
    const full = await env.getFigure(jobId)
    ok('the finished figure has trusted id/kind/scope and a rendered SVG',
      full.status === 200 && full.json.figure.id === jobId
      && full.json.figure.status === 'draft' && full.json.figure.title === '后台生成的图'
      && full.json.figure.doc.id === jobId && full.json.figure.doc.kind === 'argument'
      && JSON.stringify(full.json.figure.doc.scope) === JSON.stringify({
        level: 'card', book: 'book-a', chapter: 'c01', address: 'thm-1.1',
      })
      && full.json.figure.svg.trimStart().startsWith('<svg')
      && full.json.figure.width > 0 && full.json.figure.height > 0
      && full.json.figure.job === undefined && full.json.figure.error === undefined,
      { id: full.json?.figure?.id, scope: full.json?.figure?.doc?.scope })
    ok('the completed figure keeps the job start as createdAt and is listed as a draft',
      full.json.figure.createdAt === started.json.job.startedAt,
      { createdAt: full.json.figure.createdAt, startedAt: started.json.job.startedAt })
    const after = await env.list()
    ok('the gallery after completion shows exactly one draft row with no doc/svg payload',
      after.json.items.length === 1 && after.json.items[0].id === jobId
      && after.json.items[0].status === 'draft' && after.json.items[0].title === '后台生成的图'
      && after.json.items[0].doc === undefined && after.json.items[0].svg === undefined)
    const doneJob = await env.getJob(jobId)
    ok('GET /job for a completed figure reports done plus its draft metadata',
      doneJob.json.job.state === 'done' && doneJob.json.figure.status === 'draft')
    ok('exactly one model call was made across the whole duplicate/reopen-free run',
      env.llm.calls.length === 1)

    // A fresh generation after completion is allowed and gets a new row.
    const second = await env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1' })
    ok('after completion the same context can start a new job with a fresh id',
      second.status === 202 && second.json.jobId !== jobId && second.json.job.state === 'generating')
    await waitFor(() => env.llm.calls.length === 2, 'second model call')
    env.llm.respond(JSON.stringify(argumentDoc({ title: '第二张图' })))
    await env.waitJob(second.json.jobId)
    ok('the second completed job adds a second gallery row',
      (await env.list()).json.items.length === 2)
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* B. one validation retry and trusted override inside a background job    */
/* ====================================================================== */
{
  const env = await createEnv()
  try {
    const started = await env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1' })
    const jobId = started.json.jobId
    await waitFor(() => env.llm.calls.length === 1, 'first attempt')
    env.llm.respond('{"schema":"bad"}')
    await waitFor(() => env.llm.calls.length === 2, 'retry attempt')
    const prompt2 = env.llm.calls[1]?.messages?.[0]?.content?.[0]?.text ?? ''
    ok('a background job retries exactly once with the validation problem in the prompt',
      prompt2.includes('上一次输出未通过校验') && prompt2.includes('statements'),
      prompt2.slice(-400))
    env.llm.respond(JSON.stringify(argumentDoc({
      id: 'model-tried-to-change-id',
      title: '重试后的图',
      scope: { level: 'chapter', book: 'wrong', chapter: 'wrong', address: 'wrong' },
    })))
    const done = await env.waitJob(jobId)
    const doneFull = await env.getFigure(jobId)
    ok('the retried job finishes with the trusted identity and scope, despite the model echoing others',
      done.json.job.state === 'done' && env.llm.calls.length === 2
      && done.json.figure.id === jobId && doneFull.json.figure.doc.id === jobId
      && JSON.stringify(doneFull.json.figure.doc.scope) === JSON.stringify({
        level: 'card', book: 'book-a', chapter: 'c01', address: 'thm-1.1',
      })
      && done.json.figure.title === '重试后的图',
      doneFull.json.figure)
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* C. failure placeholder, restart durability, retry in place              */
/* ====================================================================== */
{
  const env = await createEnv()
  try {
    const started = await env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1' })
    const jobId = started.json.jobId
    await waitFor(() => env.llm.calls.length === 1, 'failure attempt 1')
    env.llm.respond('{"schema":"bad"}')
    await waitFor(() => env.llm.calls.length === 2, 'failure attempt 2')
    env.llm.respond('not json at all')
    const failed = await env.waitJob(jobId)
    ok('two bad model replies fail the job after exactly two calls with a durable error',
      failed.json.job.state === 'failed' && failed.json.job.error.code === 'invalid-document'
      && failed.json.job.error.message.includes('模型两次生成的图文档都未通过校验')
      && env.llm.calls.length === 2,
      failed.json)
    const failedList = await env.list()
    ok('the failed placeholder stays in the gallery as a failed row carrying the error',
      failedList.json.items.length === 1
      && failedList.json.items[0].id === jobId && failedList.json.items[0].status === 'failed'
      && failedList.json.items[0].error.code === 'invalid-document'
      && failedList.json.items[0].error.message.includes('未通过校验')
      && failedList.json.items[0].width === 0 && failedList.json.items[0].doc === undefined,
      failedList.json)
    const failedFigure = await env.getFigure(jobId)
    ok('GET /figure exposes the failed placeholder with its error and no SVG/document',
      failedFigure.status === 200 && failedFigure.json.figure.status === 'failed'
      && failedFigure.json.figure.error.code === 'invalid-document'
      && failedFigure.json.figure.svg === '' && failedFigure.json.figure.doc === undefined)

    // Simulate a DSH restart: a brand-new service instance over the same library.
    const restarted = env.newService()
    const restartedList = await env.list('book-a', 'c01', restarted)
    ok('a terminal failure survives a service restart (still failed, same error, not lost/empty)',
      restartedList.json.items.length === 1
      && restartedList.json.items[0].id === jobId
      && restartedList.json.items[0].status === 'failed'
      && restartedList.json.items[0].error.code === 'invalid-document',
      restartedList.json)
    const restartedJob = await env.getJob(jobId, 'book-a', 'c01', restarted)
    ok('GET /job after restart still reports the persisted failure',
      restartedJob.json.job.state === 'failed'
      && restartedJob.json.job.error.code === 'invalid-document')

    // Retry by explicitly reusing the failed placeholder id.
    const retry = await env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', retryOf: jobId }, restarted)
    ok('retrying a failed context reuses its placeholder id (one row, no duplicate failure entry)',
      retry.status === 202 && retry.json.jobId === jobId
      && retry.json.job.state === 'generating'
      && (await env.list('book-a', 'c01', restarted)).json.items.length === 1
      && (await env.list('book-a', 'c01', restarted)).json.items[0].status === 'generating',
      retry.json)
    await waitFor(() => env.llm.calls.length === 3, 'retry model call')
    env.llm.respond(JSON.stringify(argumentDoc({ title: '重试成功的图' })))
    const retried = await env.waitJob(jobId, ['done', 'failed'], 'book-a', 'c01', restarted)
    ok('the retried job finishes as a draft under the same id and clears the error',
      retried.json.job.state === 'done' && retried.json.figure.title === '重试成功的图'
      && retried.json.figure.status === 'draft' && retried.json.figure.error === undefined,
      retried.json)
    const retriedList = await env.list('book-a', 'c01', restarted)
    ok('after the retry the gallery has one draft row and no failed residue',
      retriedList.json.items.length === 1
      && retriedList.json.items[0].id === jobId && retriedList.json.items[0].status === 'draft'
      && retriedList.json.items[0].error === undefined)

    // Model failure is sanitized and also becomes a visible failed placeholder.
    const modelFail = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', instruction: '重画一张',
    }, restarted)
    await waitFor(() => env.llm.calls.length === 4, 'model failure call')
    env.llm.fail(new Error('upstream exploded api_key=sk-secret-123456789'))
    const modelFailed = await env.waitJob(modelFail.json.jobId, ['failed'], 'book-a', 'c01', restarted)
    ok('a thrown model error fails the job cleanly with a redacted user-facing message',
      modelFailed.json.job.state === 'failed'
      && modelFailed.json.job.error.code === 'model-failed'
      && modelFailed.json.job.error.message.includes('模型调用失败')
      && !modelFailed.json.job.error.message.includes('sk-secret-123456789')
      && (await env.list('book-a', 'c01', restarted)).json.items.length === 2,
      modelFailed.json)
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* D. orphaned generating placeholders after a crash/restart              */
/* ====================================================================== */
{
  const env = await createEnv()
  try {
    const saved = await call(env.service, {
      method: 'POST',
      path: '/math-figure/save',
      body: { book: 'book-a', code: 'c01', doc: argumentDoc({ id: 'fig-1111111111111111', title: '旧图' }) },
    })
    ok('seed save works before simulating a crash', saved.status === 200 && saved.json.figure.id === 'fig-1111111111111111')
    const oldId = 'fig-1111111111111111'
    const orphanId = 'fig-2222222222222222'
    await writeFigurePlaceholder(env.library, 'book-a', 'c01', {
      id: orphanId, kind: 'argument', address: 'thm-1.1', status: 'generating',
      createdAt: Date.now() - 5000, updatedAt: Date.now() - 5000,
    })
    await setFigureJob(env.library, 'book-a', 'c01', oldId, {
      mode: 'revise', state: 'generating', startedAt: Date.now() - 4000, instruction: '改一下标题',
    })
    ok('the crash fixtures exist on disk as generating rows',
      (await readStoredFigure(env.library, 'book-a', 'c01', orphanId)).status === 'generating'
      && (await readStoredFigure(env.library, 'book-a', 'c01', oldId)).job.state === 'generating')

    const restarted = env.newService()
    const recovered = await env.list('book-a', 'c01', restarted)
    const orphanRow = recovered.json.items.find(row => row.id === orphanId)
    const oldRow = recovered.json.items.find(row => row.id === oldId)
    ok('after a restart an orphaned generating placeholder becomes a visible failed (interrupted) row',
      orphanRow !== undefined && orphanRow.status === 'failed'
      && orphanRow.error.code === 'interrupted'
      && orphanRow.error.message.includes('中断') && orphanRow.error.message.includes('重试'),
      orphanRow)
    ok('after a restart an orphaned revision job becomes failed metadata while the old figure stays draft',
      oldRow !== undefined && oldRow.status === 'draft' && oldRow.title === '旧图'
      && oldRow.job?.state === 'failed' && oldRow.job?.error?.code === 'interrupted'
      && oldRow.job?.instruction === '改一下标题',
      oldRow)
    const orphanFigure = await env.getFigure(orphanId, 'book-a', 'c01', restarted)
    ok('GET /figure for the orphaned placeholder reports failed with no doc/svg',
      orphanFigure.status === 200 && orphanFigure.json.figure.status === 'failed'
      && orphanFigure.json.figure.error.code === 'interrupted'
      && orphanFigure.json.figure.doc === undefined && orphanFigure.json.figure.svg === '')
    const oldFigure = await env.getFigure(oldId, 'book-a', 'c01', restarted)
    ok('GET /figure for the orphaned revision keeps the original document and SVG intact',
      oldFigure.status === 200 && oldFigure.json.figure.status === 'draft'
      && oldFigure.json.figure.title === '旧图' && oldFigure.json.figure.doc.title === '旧图'
      && oldFigure.json.figure.svg.includes('<svg')
      && oldFigure.json.figure.job.state === 'failed')
    const orphanJob = await env.getJob(orphanId, 'book-a', 'c01', restarted)
    const oldJob = await env.getJob(oldId, 'book-a', 'c01', restarted)
    ok('GET /job exposes both interrupted failures with their mode and retry instruction',
      orphanJob.json.job.state === 'failed' && orphanJob.json.job.mode === 'new'
      && orphanJob.json.job.error.code === 'interrupted'
      && oldJob.json.job.state === 'failed' && oldJob.json.job.mode === 'revise'
      && oldJob.json.job.error.code === 'interrupted'
      && oldJob.json.job.instruction === '改一下标题')
    ok('reconciliation is persisted (a third service instance reads the same failures without rewriting them)',
      (await env.list('book-a', 'c01', env.newService())).json.items.find(row => row.id === orphanId).error.code === 'interrupted'
      && (await env.list('book-a', 'c01', env.newService())).json.items.find(row => row.id === oldId).job.error.code === 'interrupted')

    const retryOrphan = await env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', retryOf: orphanId }, restarted)
    ok('the interrupted new-generation row is retryable in place with retryOf',
      retryOrphan.status === 202 && retryOrphan.json.jobId === orphanId
      && retryOrphan.json.job.state === 'generating')
    await waitFor(() => env.llm.calls.length === 1, 'orphan retry call')
    env.llm.respond(JSON.stringify(argumentDoc({ title: '中断后重试成功' })))
    await env.waitJob(orphanId, ['done', 'failed'], 'book-a', 'c01', restarted)

    const retryOld = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1',
      current: oldId, instruction: '改一下标题',
    }, restarted)
    ok('the interrupted revision is retryable via current+instruction and keeps the same figure id',
      retryOld.status === 202 && retryOld.json.jobId === oldId
      && retryOld.json.job.mode === 'revise' && retryOld.json.job.state === 'generating')
    await waitFor(() => env.llm.calls.length === 2, 'orphan revision retry call')
    env.llm.respond(JSON.stringify(argumentDoc({ title: '改好了的旧图', scope: { level: 'card', book: 'book-a', chapter: 'c01', address: 'thm-1.1' } })))
    const revised = await env.waitJob(oldId, ['done', 'failed'], 'book-a', 'c01', restarted)
    ok('the retried revision completes and clears the failed job metadata',
      revised.json.job.state === 'done' && revised.json.figure.title === '改好了的旧图'
      && revised.json.figure.job === undefined && revised.json.figure.status === 'draft',
      revised.json.figure)
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* E. background revision preserves the old figure; old records readable   */
/* ====================================================================== */
{
  const env = await createEnv()
  try {
    const figureId = 'fig-3333333333333333'
    const saved = await call(env.service, {
      method: 'POST',
      path: '/math-figure/save',
      body: { book: 'book-a', code: 'c01', doc: argumentDoc({ id: figureId, title: '旧标题' }) },
    })
    ok('a normal draft can be saved via the old /save route', saved.status === 200 && saved.json.figure.id === figureId)

    const reviseStart = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1',
      current: figureId, instruction: '把标题改清楚',
    })
    ok('POST /generate with current starts a background revision under the same figure id',
      reviseStart.status === 202 && reviseStart.json.jobId === figureId
      && reviseStart.json.job.mode === 'revise' && reviseStart.json.job.state === 'generating'
      && reviseStart.json.figure.id === figureId && reviseStart.json.figure.job?.state === 'generating',
      reviseStart.json)
    await waitFor(() => env.llm.calls.length === 1, 'revision model call')
    const revisionPrompt = env.llm.calls[0]?.messages?.[0]?.content?.[0]?.text ?? ''
    ok('the revision prompt includes the current document and the instruction',
      revisionPrompt.includes('这是修改任务') && revisionPrompt.includes('旧标题')
      && revisionPrompt.includes('把标题改清楚'))

    const duringFull = await env.getFigure(figureId)
    ok('while a revision runs the old figure stays fully readable, with job metadata beside it',
      duringFull.status === 200 && duringFull.json.figure.title === '旧标题'
      && duringFull.json.figure.doc.title === '旧标题'
      && duringFull.json.figure.svg.includes('<svg')
      && duringFull.json.figure.status === 'draft'
      && duringFull.json.figure.job.state === 'generating'
      && duringFull.json.figure.job.instruction === '把标题改清楚',
      { title: duringFull.json.figure.title, job: duringFull.json.figure.job })
    const duringList = await env.list()
    ok('the gallery shows the revising figure as draft with a generating job (not a placeholder replacing it)',
      duringList.json.items.length === 1 && duringList.json.items[0].id === figureId
      && duringList.json.items[0].status === 'draft'
      && duringList.json.items[0].job.state === 'generating')
    const saveDuring = await call(env.service, {
      method: 'POST',
      path: '/math-figure/save',
      body: { book: 'book-a', code: 'c01', doc: saved.json.figure.doc },
    })
    ok('a save during a revision is refused (409) and cannot race the worker',
      saveDuring.status === 409 && saveDuring.json?.error?.code === 'job-in-progress')
    const dupRevise = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1',
      current: figureId, instruction: '把标题改清楚',
    })
    ok('a duplicate revision request for the same context attaches to the same job',
      dupRevise.status === 200 && dupRevise.json.deduplicated === true
      && dupRevise.json.jobId === figureId && env.llm.calls.length === 1)

    env.llm.respond(JSON.stringify(argumentDoc({ id: figureId, title: '新标题' })))
    const revised = await env.waitJob(figureId)
    ok('a successful revision replaces the document and clears the job metadata',
      revised.json.job.state === 'done' && revised.json.figure.title === '新标题'
      && revised.json.figure.job === undefined && revised.json.figure.status === 'draft'
      && (await env.list()).json.items.length === 1,
      revised.json.figure)

    // Failure of a revision: old figure preserved, failure visible and retryable.
    const failRevise = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1',
      current: figureId, instruction: '坏修改',
    })
    ok('a second revision starts again', failRevise.status === 202 && failRevise.json.jobId === figureId)
    await waitFor(() => env.llm.calls.length === 2, 'revision failure attempt 1')
    env.llm.respond('{}')
    await waitFor(() => env.llm.calls.length === 3, 'revision failure attempt 2')
    env.llm.respond('{}')
    const failedRevise = await env.waitJob(figureId)
    const failedReviseFull = await env.getFigure(figureId)
    ok('a failed revision keeps the last good document and reports failed job metadata',
      failedRevise.json.job.state === 'failed' && failedRevise.json.job.mode === 'revise'
      && failedRevise.json.job.error.code === 'invalid-document'
      && failedRevise.json.figure.title === '新标题'
      && failedReviseFull.json.figure.doc.title === '新标题'
      && failedRevise.json.figure.status === 'draft'
      && failedRevise.json.figure.job.state === 'failed'
      && failedRevise.json.figure.job.instruction === '坏修改'
      && failedReviseFull.json.figure.svg.includes('<svg'),
      failedRevise.json.figure)
    const failedFull = await env.getFigure(figureId)
    ok('after a failed revision GET /figure still returns the intact previous SVG and doc',
      failedFull.json.figure.doc.title === '新标题' && failedFull.json.figure.svg.includes('<svg')
      && failedFull.json.figure.job.state === 'failed' && failedFull.json.figure.job.error.code === 'invalid-document')
    // Re-submitting the same instruction retries the failed revision on the same id.
    const retryRevise = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1',
      current: figureId, instruction: '坏修改',
    })
    ok('re-submitting a failed revision starts a new generating job on the same figure',
      retryRevise.status === 202 && retryRevise.json.jobId === figureId
      && retryRevise.json.job.state === 'generating'
      && (await env.getFigure(figureId)).json.figure.job.state === 'generating')
    await waitFor(() => env.llm.calls.length === 4, 'revision retry call')
    env.llm.respond(JSON.stringify(argumentDoc({ id: figureId, title: '修好了' })))
    const retryDone = await env.waitJob(figureId)
    ok('the retried revision succeeds and clears the failed metadata',
      retryDone.json.job.state === 'done' && retryDone.json.figure.title === '修好了'
      && retryDone.json.figure.job === undefined)

    // Old-format record (pre-jobs schema, no job/error fields) stays readable.
    const legacyId = 'fig-4444444444444444'
    const legacyPaths = figurePaths(env.library, 'book-a', 'c01', legacyId)
    const legacyDoc = argumentDoc({ id: legacyId, title: '旧版存档' })
    const now = Date.parse('2026-12-15T10:00:00Z')
    await mkdir(illustrationDir(env.library, 'book-a', 'c01'), { recursive: true })
    await writeFile(legacyPaths.json, `${JSON.stringify({
      format: 1, id: legacyId, kind: 'argument', title: '旧版存档', status: 'confirmed',
      address: 'thm-1.1', book: 'book-a', code: 'c01', doc: legacyDoc,
      width: 120, height: 80, createdAt: now - 5000, updatedAt: now,
    }, null, 2)}\n`, 'utf8')
    await writeFile(legacyPaths.svg, '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"></svg>', 'utf8')
    const legacyList = await env.list()
    const legacyRow = legacyList.json.items.find(row => row.id === legacyId)
    ok('a pre-jobs draft/confirmed record (no job/error fields) is still listed normally',
      legacyRow !== undefined && legacyRow.status === 'confirmed'
      && legacyRow.title === '旧版存档' && legacyRow.job === undefined && legacyRow.error === undefined,
      legacyRow)
    const legacyFull = await env.getFigure(legacyId)
    ok('the old-format record still reads back with its document and SVG and /job reports done',
      legacyFull.status === 200 && legacyFull.json.figure.status === 'confirmed'
      && legacyFull.json.figure.doc.title === '旧版存档' && legacyFull.json.figure.svg.includes('<svg')
      && (await env.getJob(legacyId)).json.job.state === 'done')
    const stored = await readStoredFigure(env.library, 'book-a', 'c01', legacyId)
    ok('the store still reads the old record after reconciliation passes over it',
      stored !== null && stored.status === 'confirmed' && stored.doc.id === legacyId)
    ok('the old record survives a restart listing unchanged',
      (await env.list('book-a', 'c01', env.newService())).json.items.find(row => row.id === legacyId).status === 'confirmed')
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* F. concurrency: same-context race, parallel cap, slot release           */
/* ====================================================================== */
{
  // Concurrent duplicates for the same context: exactly one model call, one row.
  const raceEnv = await createEnv()
  try {
    const [first, second] = await Promise.all([
      raceEnv.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1' }),
      raceEnv.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1' }),
    ])
    const statuses = [first.status, second.status].sort()
    ok('two concurrent POSTs for one context produce one 202 job and one 200 dedupe with the same id',
      statuses[0] === 200 && statuses[1] === 202
      && first.json.jobId === second.json.jobId
      && [first.json, second.json].some(json => json.deduplicated === true)
      && [first.json, second.json].some(json => json.deduplicated !== true),
      { statuses, first: first.json, second: second.json })
    await waitFor(() => raceEnv.llm.calls.length === 1, 'race model call')
    await wait(30)
    ok('the concurrent race made exactly one model call and one placeholder row',
      raceEnv.llm.calls.length === 1 && (await raceEnv.list()).json.items.length === 1)
    raceEnv.llm.respond(JSON.stringify(argumentDoc({ title: '并发单飞' })))
    await raceEnv.waitJob(first.json.jobId)
    ok('the winning job completes normally', (await raceEnv.list()).json.items[0].status === 'draft')
  } finally {
    await raceEnv.cleanup()
  }

  const env = await createEnv()
  try {
    const bodies = [
      { book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1' },
      { book: 'book-a', code: 'c01', kind: 'argument', address: 'def-1.2' },
      { book: 'book-a', code: 'c02', kind: 'argument', address: 'thm-1.1' },
    ]
    const started = await Promise.all(bodies.map(body => env.start(body)))
    const ids = started.map(response => response.json?.jobId)
    ok('three distinct contexts can start three parallel jobs',
      started.every(response => response.status === 202)
      && ids.every(id => typeof id === 'string')
      && new Set(ids).size === 3,
      { statuses: started.map(response => response.status), ids })
    await waitFor(() => env.llm.calls.length === 3, 'three model calls')
    const fourth = await env.start({ book: 'book-a', code: 'c02', kind: 'argument', address: 'def-1.2' })
    ok('a fourth distinct job is refused with 429 too-many-jobs and never calls the model',
      fourth.status === 429 && fourth.json?.error?.code === 'too-many-jobs'
      && env.llm.calls.length === 3,
      fourth.json)
    ok('the refused job leaves no placeholder behind',
      (await env.list('book-a', 'c02')).json.items.length === 1)
    const dedupeAtCap = await env.start(bodies[0])
    ok('a duplicate of a running context is still deduped (not rejected) while the cap is full',
      dedupeAtCap.status === 200 && dedupeAtCap.json.deduplicated === true
      && dedupeAtCap.json.jobId === ids[0] && env.llm.calls.length === 3)

    // Finish the three accepted jobs (their calls may settle in any order), which
    // must release all concurrency slots.
    await waitFor(() => env.llm.pending.length === 3, 'three pending replies')
    env.llm.respond(JSON.stringify(argumentDoc({ title: '并行完成 1' })))
    env.llm.respond(JSON.stringify(argumentDoc({ title: '并行完成 2' })))
    env.llm.respond(JSON.stringify(argumentDoc({ title: '并行完成 3' })))
    await env.waitJob(ids[0])
    await env.waitJob(ids[1])
    await env.waitJob(ids[2], ['done', 'failed'], 'book-a', 'c02')
    ok('completing the parallel jobs releases their concurrency slots and contexts',
      (await env.getJob(ids[0])).json.job.state === 'done'
      && (await env.getJob(ids[1])).json.job.state === 'done'
      && (await env.getJob(ids[2], 'book-a', 'c02')).json.job.state === 'done')
    const fourthRetry = await env.start({ book: 'book-a', code: 'c02', kind: 'argument', address: 'def-1.2' })
    ok('after a slot is freed the previously refused context can start',
      fourthRetry.status === 202 && typeof fourthRetry.json.jobId === 'string',
      fourthRetry.json)
    await waitFor(() => env.llm.pending.length === 1, 'pending model reply for the fourth job')
    ok('the freed slot was filled by exactly one new model call', env.llm.calls.length === 4)
    env.llm.respond(JSON.stringify(argumentDoc({ title: 'D 完成' })))
    await env.waitJob(fourthRetry.json.jobId, ['done', 'failed'], 'book-a', 'c02')
    ok('all four completed jobs are listed as drafts after releasing the queue',
      (await env.list('book-a', 'c01')).json.items.length === 2
      && (await env.list('book-a', 'c02')).json.items.length === 2
      && [...(await env.list('book-a', 'c01')).json.items, ...(await env.list('book-a', 'c02')).json.items]
        .every(row => row.status === 'draft'),
      { c01: (await env.list('book-a', 'c01')).json.items.map(row => row.status), c02: (await env.list('book-a', 'c02')).json.items.map(row => row.status) })
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* G. body/instruction/prompt limits and route guards for the job API      */
/* ====================================================================== */
{
  const env = await createEnv()
  try {
    const tooBig = await call(env.service, {
      method: 'POST', path: '/math-figure/generate', body: `{"pad":"${'x'.repeat(600 * 1024)}"}`,
    })
    ok('the 512KB body limit still applies to the async generate route (413 too-large)',
      tooBig.status === 413 && tooBig.json?.error?.code === 'too-large' && env.llm.calls.length === 0)
    const longInstruction = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', instruction: '长'.repeat(2001),
    })
    ok('the 2000-character instruction cap still applies before any job/placeholder is created',
      longInstruction.status === 413 && longInstruction.json?.error?.code === 'too-large'
      && env.llm.calls.length === 0 && (await env.list()).json.items.length === 0)
    const badKind = await env.start({ book: 'book-a', code: 'c01', kind: 'venn', address: 'thm-1.1' })
    ok('an invalid kind is a 400 without a placeholder or model call',
      badKind.status === 400 && badKind.json?.error?.code === 'invalid-kind'
      && env.llm.calls.length === 0 && (await env.list()).json.items.length === 0)
    const noAddress = await env.start({ book: 'book-a', code: 'c01', kind: 'argument' })
    ok('a card-scoped job without an address is refused cleanly',
      noAddress.status === 400 && noAddress.json?.error?.code === 'invalid-address'
      && env.llm.calls.length === 0)
    const noInput = await env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'unknown-addr' })
    ok('an empty card with no instruction is refused as no-input without a placeholder or model call',
      noInput.status === 400 && noInput.json?.error?.code === 'no-input'
      && env.llm.calls.length === 0 && (await env.list()).json.items.length === 0)
    const badRetry = await env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', retryOf: '../evil' })
    ok('an invalid retryOf is refused without creating a job',
      badRetry.status === 400 && badRetry.json?.error?.code === 'invalid-retry' && env.llm.calls.length === 0)
    const missingRetry = await env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', retryOf: 'fig-0000000000000000' })
    ok('a retryOf that does not exist is a clean 404',
      missingRetry.status === 404 && missingRetry.json?.error?.code === 'figure-not-found' && env.llm.calls.length === 0)
    const badJobId = await env.getJob('../bad')
    const missingJob = await env.getJob('fig-0000000000000000')
    ok('GET /job validates ids and 404s missing figures',
      badJobId.status === 400 && badJobId.json.error.code === 'invalid-id'
      && missingJob.status === 404 && missingJob.json.error.code === 'figure-not-found')
    const wrongJobMethod = await call(env.service, { method: 'POST', path: '/math-figure/job', body: {} })
    ok('POST /job is a JSON 405', wrongJobMethod.status === 405 && wrongJobMethod.json?.error?.code === 'method-not-allowed')
    const crossOrigin = await env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1' })
    const crossOrig = await call(env.service, {
      method: 'POST', path: '/math-figure/generate',
      headers: { origin: 'https://evil.example' },
      body: { book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1' },
    })
    ok('cross-origin async POST /generate is refused before any job starts',
      crossOrigin.status === 202 && crossOrig.status === 403 && crossOrig.json?.error?.code === 'cross-origin'
      && env.llm.calls.length === 1)
    await waitFor(() => env.llm.pending.length === 1, 'cross-origin test cleanup call')
    env.llm.respond(JSON.stringify(argumentDoc({ title: '清理用图' })))
    await env.waitJob(crossOrigin.json.jobId)
    const nonLocal = await call(env.service, {
      path: '/math-figure/job', query: { book: 'book-a', code: 'c01', id: crossOrigin.json.jobId }, remoteAddress: '192.168.1.8',
    })
    ok('non-loopback job polling is forbidden', nonLocal.status === 403 && nonLocal.json?.error?.code === 'forbidden')

    // Prompt bound: a huge chapter is truncated the same way as the sync path used to bound it.
    const longStart = await env.start({
      book: 'book-long', code: 'c01', kind: 'mindmap', address: '',
    })
    ok('a chapter mindmap job starts against the long chapter', longStart.status === 202)
    await waitFor(() => env.llm.calls.length === 2, 'long chapter prompt call')
    const longPrompt = env.llm.calls[1]?.messages?.[0]?.content?.[0]?.text ?? ''
    ok('the job prompt stays bounded and says how many cards were omitted instead of growing without limit',
      longPrompt.length < 30_000
      && longPrompt.includes('因长度上限未列出')
      && !longPrompt.includes('TAIL_MARKER_999')
      && longPrompt.includes('【笔记材料（本章笔记卡片）】'),
      { length: longPrompt.length, omitted: longPrompt.includes('未列出'), tail: longPrompt.includes('TAIL_MARKER_999') })
    env.llm.respond(JSON.stringify(mindmapDoc({
      id: 'model-map', title: '长章导图',
      scope: { level: 'chapter', book: 'book-long', chapter: 'c01' },
    })))
    const longDone = await env.waitJob(longStart.json.jobId, ['done', 'failed'], 'book-long', 'c01')
    const longFull = await env.getFigure(longStart.json.jobId, 'book-long', 'c01')
    ok('the long-chapter mindmap job completes with trusted book/code scope and kind',
      longDone.json.job.state === 'done' && longDone.json.figure.kind === 'mindmap'
      && longDone.json.figure.address === ''
      && JSON.stringify(longFull.json.figure.doc.scope) === JSON.stringify({ level: 'chapter', book: 'book-long', chapter: 'c01' })
      && longFull.json.figure.doc.id === longStart.json.jobId,
      longFull.json.figure)
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* H. legacy synchronous path stays available                              */
/* ====================================================================== */
{
  const env = await createEnv()
  try {
    const syncCall = env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', mode: 'sync' })
    await waitFor(() => env.llm.calls.length === 1, 'sync model call')
    ok('mode:sync waits for the model (legacy synchronous response shape)',
      env.llm.pending.length === 1 && env.llm.calls.length === 1)
    env.llm.respond(JSON.stringify(argumentDoc({ title: '同步生成' })))
    const syncResult = await syncCall
    ok('mode:sync returns the old HTTP 200 {ok:true, figure} shape with a full draft',
      syncResult.status === 200 && syncResult.json?.ok === true
      && syncResult.json.figure.title === '同步生成' && syncResult.json.figure.status === 'draft'
      && syncResult.json.figure.svg.includes('<svg')
      && syncResult.json.job === undefined && syncResult.json.jobId === undefined,
      syncResult.json)
    ok('the synchronous result is in the gallery and /job reports it done',
      (await env.list()).json.items.length === 1
      && (await env.getJob(syncResult.json.figure.id)).json.job.state === 'done')

    // Use the query form instead of body mode for this call.
    const querySync = call(env.service, {
      method: 'POST', path: '/math-figure/generate', query: { mode: 'sync' },
      body: { book: 'book-a', code: 'c01', kind: 'argument', address: 'def-1.2' },
    })
    await waitFor(() => env.llm.calls.length === 2, 'query sync model call')
    env.llm.respond(JSON.stringify(argumentDoc({
      id: 'whatever', title: '查询参数同步', scope: { level: 'card', book: 'book-a', chapter: 'c01', address: 'def-1.2' },
    })))
    const queryResult = await querySync
    ok('?mode=sync selects the legacy synchronous route as well',
      queryResult.status === 200 && queryResult.json.figure.title === '查询参数同步'
      && queryResult.json.job === undefined)

    const preferSync = call(env.service, {
      method: 'POST', path: '/math-figure/generate',
      headers: { prefer: 'wait=10' },
      body: { book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', instruction: '头字段同步' },
    })
    await waitFor(() => env.llm.calls.length === 3, 'prefer sync model call')
    env.llm.respond(JSON.stringify(argumentDoc({ title: 'Prefer 同步' })))
    const preferResult = await preferSync
    ok('Prefer: wait keeps old clients on the synchronous 200 path',
      preferResult.status === 200 && preferResult.json.figure.title === 'Prefer 同步')

    const directPromise = env.service.generateFigure({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', instruction: '直接方法',
    })
    await waitFor(() => env.llm.calls.length === 4, 'direct service model call')
    env.llm.respond(JSON.stringify(argumentDoc({ title: '直接方法生成' })))
    const direct = await directPromise
    ok('service.generateFigure(...) still works synchronously for programmatic callers',
      direct.title === '直接方法生成' && direct.status === 'draft' && direct.svg.includes('<svg'))
    ok('no job rows were left behind by the synchronous calls (only complete drafts)',
      (await env.list()).json.items.every(row => row.status === 'draft' || row.status === 'confirmed'))
  } finally {
    await env.cleanup()
  }
}

console.log(`\n${passed} checks`)
console.log('math-figure workbench jobs ok')
