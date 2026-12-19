/**
 * D2 mindmap service: routes, background jobs, cache, revision safety and the
 * two-column state/polling seam.
 *
 *   node test/mindmap-service.test.mjs
 *
 * Uses a temp library, a fake `desk.chapterContext` (inline chapter source; no
 * real book/library is touched), a controllable fake `llm.stream` (no network,
 * no real model call) and a fake D-page renderer (no HTML module needed). All
 * routes are exercised through `service.handle` with Node-like request/response
 * shims; the `/math-figure/map*` interception is also checked through the real
 * package entry `apply(ctx)` with a captured `webServer.register` handler.
 *
 * Pinned: 202/去重/并发上限; cancel/delete never writes back (even when the
 * provider ignores `signal`); restart `generating` → retryable failed; failure
 * keeps old doc/prev and bumps rev; revise touches only the current map and
 * keeps `prev`; save/title/illegal JSON/ugly fields/409 conflict; undo/redo;
 * cache reuse by sourceHash/generator and `force`/`rebuild`; layer generation
 * (auto after atlas, failure not blocking the map, retry, atlas change reset);
 * export projection and renderer mode; map-state shape; same-origin/loopback/
 * body limit/JSON-only/path safety/no local-path leak.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as S from '../packages/math-figure/src/mindmap/schema.js'
import * as P from '../packages/math-figure/src/mindmap/project.js'
import * as ST from '../packages/math-figure/src/mindmap/store.js'
import {
  MINDMAP_BODY_LIMIT,
  MINDMAP_MAX_JOBS,
  createMindmapService,
  isMindmapPath,
} from '../packages/math-figure/src/mindmap/service.js'
import { apply as applyMathFigure } from '../packages/math-figure/index.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return true
  }
  failures += 1
  console.error(`FAIL  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`)
  return false
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitFor(fn, label, attempts = 1200) {
  for (let index = 0; index < attempts; index += 1) {
    const value = await fn()
    if (value) return value
    await wait(5)
  }
  throw new Error(`timeout waiting for ${label}`)
}

/* ------------------------------------------------------------ fixtures -- */

/** A small self-contained chapter source (same shape as mindmap-core.test.mjs). */
function inlineSource() {
  return {
    format: 1,
    version: 1,
    parserVersion: 9,
    book: '测试书',
    code: 'c01',
    updatedAt: 1700000000000,
    figures: [{ id: 'fig-1', page: 1 }],
    sections: [
      { id: 's-1', number: '', title: '第一章 测试', page: 1, order: 0 },
      { id: 's-1.1', number: '1.1', title: '商域的构造', page: 1, order: 1 },
      { id: 's-1.2', number: '1.2', title: '唯一分解', page: 3, order: 2 },
    ],
    theorems: [
      { id: 'def-1.1.1', kind: 'def', number: '1.1.1', title: '整环', page: 1, pageEnd: 1, statement: '整环是有单位元、无零因子的交换环。它没有零因子。', proofId: '' },
      { id: 'thm-thm-1.1.1', kind: 'thm', number: '1.1.1', title: '商域的存在', page: 1, pageEnd: 2, statement: '设 R 是整环，则 R 的商域存在。构造分式 a/b 并验证消去律。商域是包含 R 的最小域。', proofId: 'proof-thm-1.1.1' },
      { id: 'lem-1.1.2', kind: 'lem', number: '1.1.2', title: '消去律', page: 2, pageEnd: 2, statement: '整环中非零元的消去律成立，因此分式相等的关系是等价关系。', proofId: '' },
      { id: 'ex-1.1.1', kind: 'ex', number: '1', title: '', page: 2, pageEnd: 2, statement: '整数环 Z 的商域是有理数域 Q。这个例子说明商域构造给出了 Q。', proofId: '' },
      { id: 'thm-exr-1', kind: 'exr', number: '1', title: '', page: 2, pageEnd: 2, statement: '证明整数环 Z 的商域与有理数域 Q 同构。请写出同构映射并验证。', proofId: '' },
      { id: 'thm-thm-1.2.1', kind: 'thm', number: '1.2.1', title: '唯一分解', page: 3, pageEnd: 3, statement: '主理想整环是唯一分解环；欧氏环是主理想整环。', proofId: 'proof-thm-1.2.1' },
      { id: 'thm-exr-1-s1.2', kind: 'exr', number: '2', title: '', page: 4, pageEnd: 4, statement: '证明主理想整环的每个非零非单位元可以分解为不可约元的乘积。', proofId: '' },
      { id: 'ex-1.2.1', kind: 'ex', number: '2', title: '', page: 4, pageEnd: 4, statement: '高斯整数环是欧氏环，因此是唯一分解环。', proofId: '' },
    ],
    proofs: [
      {
        id: 'proof-thm-1.1.1',
        theoremId: 'thm-thm-1.1.1',
        steps: [
          { n: 1, page: 1, text: '第一步：在 R×R\\{0} 上定义分式，这个开头很短。' },
          { n: 2, page: 2, text: '第二步：用消去律证明等价关系，并逐项验证加法、乘法、单位元、逆元与分配律全部域公理，这部分非常长，不应整段进入材料。' },
          { n: 3, page: 2, text: '第三步：验证最小性。' },
        ],
      },
      { id: 'proof-thm-1.2.1', theoremId: 'thm-thm-1.2.1', steps: [] },
    ],
  }
}

const KEYS = Object.freeze({
  chain1: 'chain-one',
  chain2: 'chain-two',
  chain3: 'chain-three',
  chain4: 'chain-four',
  inner: 'inner-one',
})
const IDS = Object.freeze(Object.fromEntries(Object.entries(KEYS).map(([name, key]) => [name, S.mintMapId(key)])))

/** AI output for the atlas: four entry nodes (four chain stubs to generate on demand). */
const ATLAS_GEN = {
  zones: [
    { id: 'z1', title: '核心问题', order: 0 },
    { id: 'z2', title: '主要结论', order: 1 },
  ],
  nodes: [
    { id: 'n1', label: '整环为何能嵌入域？', summary: '核心问题：商域存在且最小', zone: 'z1', role: 'core' },
    { id: 'n2', label: '商域的存在与最小性', summary: '构造分式域并证明最小', zone: 'z2', role: 'key', entry: true, mapKey: KEYS.chain1 },
    { id: 'n3', label: '唯一分解与理想', summary: '另一条独立逻辑链', zone: 'z2', role: 'key', entry: true, mapKey: KEYS.chain2 },
    { id: 'n4', label: '欧氏环与主理想整环', summary: '第三条逻辑链', zone: 'z2', role: 'key', entry: true, mapKey: KEYS.chain3 },
    { id: 'n5', label: '高斯整数环', summary: '第四条逻辑链', zone: 'z2', role: 'normal', entry: true, mapKey: KEYS.chain4 },
  ],
  edges: [
    { id: 'e1', from: 'n1', to: 'n2', label: '核心问题化归为构造商域', kind: 'reduces' },
    { id: 'e2', from: 'n2', to: 'n3', label: '比较两种整环性质', kind: 'compare' },
    { id: 'e3', from: 'n3', to: 'n4', label: '比较两类环', kind: 'compare' },
    { id: 'e4', from: 'n4', to: 'n5', label: '举例说明', kind: 'apply' },
  ],
}

/** Atlas revise: same node ids, changed labels/summary (layers' nodeIds stay valid). */
function atlasRevised() {
  return {
    ...ATLAS_GEN,
    nodes: ATLAS_GEN.nodes.map(node => (node.id === 'n3'
      ? { ...node, label: '唯一分解与理想（修订）', summary: '修订后的独立逻辑链' }
      : node)),
    edges: ATLAS_GEN.edges.map(edge => (edge.id === 'e2'
      ? { ...edge, label: '修订：比较两种整环性质' }
      : edge)),
  }
}

const CHAIN1_GEN = {
  nodes: [
    { id: 'c1', label: '为什么商域最小？', role: 'question' },
    { id: 'c2', label: '任意域都含 D 生成的子域', summary: '最小性来自子域交', role: 'key' },
    { id: 'c3', label: '构造的良定义细节', summary: '等价类与运算', role: 'key', entry: true, mapKey: KEYS.inner },
  ],
  edges: [
    { id: 'e1', from: 'c1', to: 'c2', label: '考察任意包含 D 的域', kind: 'reduces' },
    { id: 'e2', from: 'c2', to: 'c3', label: '最小性落到构造', kind: 'implies' },
  ],
}

function chain1Revised() {
  return {
    nodes: CHAIN1_GEN.nodes.map(node => (node.id === 'c1'
      ? { ...node, label: '为什么商域最小？（修订）', summary: '按修改要求改写' }
      : node)),
    edges: CHAIN1_GEN.edges,
  }
}

const CHAIN_PLAIN = Object.freeze({
  chain2: {
    nodes: [
      { id: 't1', label: '唯一分解为何成立', role: 'question' },
      { id: 't2', label: '主理想整环是唯一分解环', role: 'key' },
    ],
    edges: [{ id: 'e1', from: 't1', to: 't2', label: '欧氏环到主理想整环', kind: 'implies' }],
  },
  chain3: {
    nodes: [
      { id: 'u1', label: '欧氏环比主理想整环强在哪', role: 'question' },
      { id: 'u2', label: '欧氏除法给出理想生成元', role: 'key' },
    ],
    edges: [{ id: 'e1', from: 'u1', to: 'u2', label: '带余除法', kind: 'reduces' }],
  },
  chain4: {
    nodes: [
      { id: 'v1', label: '高斯整数环为何是欧氏环', role: 'question' },
      { id: 'v2', label: '复数的范数做欧氏函数', role: 'key' },
    ],
    edges: [{ id: 'e1', from: 'v1', to: 'v2', label: '范数取整', kind: 'implies' }],
  },
})

const INNER_GEN = {
  nodes: [
    { id: 'i1', label: '分式相等为何是等价关系', role: 'question' },
    { id: 'i2', label: '消去律保证传递性', role: 'key' },
  ],
  edges: [{ id: 'e1', from: 'i1', to: 'i2', label: '用消去律验证', kind: 'implies' }],
}

/**
 * A manual `llm.stream`: queued replies win, otherwise each call waits for the
 * test to call respond()/fail(). It records the options (including `signal`)
 * and, unless `ignoreAbort` is set, rejects its pending call when `signal`
 * aborts — `ignoreAbort` simulates a provider that never honours abort.
 */
function createManualLlm(options = {}) {
  const { ignoreAbort = false } = options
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
    async *stream(streamOptions) {
      calls.push(streamOptions)
      let reply
      if (replies.length > 0) {
        reply = replies.shift()
      } else {
        reply = await new Promise((resolveReply, rejectReply) => {
          const entry = { resolve: resolveReply, reject: rejectReply, options: streamOptions }
          pending.push(entry)
          if (!ignoreAbort && streamOptions.signal !== undefined) {
            const onAbort = () => {
              const index = pending.indexOf(entry)
              if (index < 0) return
              pending.splice(index, 1)
              rejectReply(Object.assign(new Error('aborted by signal'), { name: 'AbortError' }))
            }
            if (streamOptions.signal.aborted) onAbort()
            else streamOptions.signal.addEventListener('abort', onAbort, { once: true })
          }
        })
      }
      if (reply instanceof Error) throw reply
      const text = typeof reply === 'function' ? reply(streamOptions) : String(reply)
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

/** Valid layer reply covering every ex/exr of the inline source. */
function layerRawFor(source = inlineSource()) {
  const items = source.theorems
    .filter(theorem => theorem.kind === 'ex' || theorem.kind === 'exr')
    .map(theorem => ({
      address: theorem.id,
      summary: `一句话概括 ${theorem.id}`,
      nodeIds: theorem.kind === 'ex' ? ['n1'] : ['n2'],
    }))
  return { items }
}

function layerRawMissing(source = inlineSource()) {
  const raw = layerRawFor(source)
  return { items: raw.items.slice(0, Math.max(0, raw.items.length - 1)) }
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
  let bodyText = ''
  if (request.body !== undefined) bodyText = typeof request.body === 'string' ? request.body : JSON.stringify(request.body)
  const headers = { host: '127.0.0.1:59721', ...(method === 'POST' ? { 'content-type': 'application/json' } : {}), ...(request.headers ?? {}) }
  const fakeRequest = {
    method,
    url: `http://127.0.0.1:59721${request.path}${query}`,
    headers,
    socket: { remoteAddress: request.remoteAddress ?? '127.0.0.1' },
  }
  fakeRequest[Symbol.asyncIterator] = async function* chunks() {
    if (bodyText !== '') yield Buffer.from(bodyText)
  }
  const response = makeResponse()
  await service.handle(fakeRequest, response)
  const text = response.raw.toString('utf8')
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    // HTML responses are expected for the page/export routes.
  }
  return { status: response.statusCode, headers: response.headers, text, json }
}

/** Deterministic fake D-page renderer: encodes view facts into the HTML. */
function makeFakeRender(log) {
  return {
    renderMindmapPage(view, opts) {
      log.page.push({ view, opts })
      const mapBits = Object.entries(view.maps)
        .map(([id, map]) => `${id}:${map.status}:${map.doc ? 'doc' : 'nodoc'}:${map.prev ? 'prev' : 'noprev'}`)
        .join(',')
      const layerBits = ['examples', 'exercises']
        .map(key => `${key}:${view.layers[key]?.status}:${view.layers[key]?.items?.length ?? 0}`)
        .join(',')
      return `<!doctype html><html data-mode="${view.mode}" data-theme="${view.theme}"><body data-map="${view.initialMapId}">`
        + `${view.book}|${view.code}|${view.bookTitle}|${view.chapterTitle}|maps=${mapBits}|layers=${layerBits}|mode=${view.mode}|rev=${view.rev}</body></html>`
    },
    renderMindmapFragment(view, mapId) {
      log.fragment.push({ view, mapId })
      const map = view.maps[mapId]
      return `<div data-mm-canvas-root="${mapId}" data-status="${map?.status ?? 'missing'}" data-rev="${map?.rev ?? -1}">frag-${mapId}</div>`
    },
  }
}

async function createEnv(options = {}) {
  const work = await mkdtemp(join(tmpdir(), 'mindmap-service-'))
  const libraryDir = join(work, 'library')
  await mkdir(libraryDir, { recursive: true })
  const library = { id: 'lib-mm', name: '测试书库', libraryDir }
  const source = inlineSource()
  const renderLog = { page: [], fragment: [] }
  const llm = options.llm ?? createManualLlm()
  const now = { value: 1700000000000 }
  const render = options.render ?? makeFakeRender(renderLog)
  const env = {
    work,
    libraryDir,
    library,
    source,
    llm,
    render,
    renderLog,
    now,
    service: null,
    ctx: null,
    async chapterContext(book, code) {
      const wanted = String(code ?? '').toLowerCase()
      if (book === 'no-lib') return { ok: false, code: 'no-library', message: '还没有书库，请先添加一个' }
      if (book !== 'book-a' || (wanted !== 'c01' && wanted !== 'c02')) {
        return { ok: false, code: 'unknown-chapter', message: `书库里没有 ${book} ${code}` }
      }
      return {
        ok: true,
        library,
        book: { id: 'book-a', title: '测试书' },
        chapter: wanted === 'c02'
          ? { code: 'c02', title: '第二章 唯一分解' }
          : { code: 'c01', title: '第一章 商域' },
        // Notebook text is deliberately NOT chapter source: generation material
        // must come from `source`, never from note cards.
        notebook: {
          format: 1,
          cards: [{ id: 'card-x', address: 'thm-1.1.1', blocks: [{ id: 'b1', type: 'guide-card', text: 'NOTE_ONLY_MARKER_不能进图材料' }] }],
        },
        source: env.source,
      }
    },
    ctx: null,
    call(request, service) {
      return call(service ?? env.service, request)
    },
    state(extra = {}, service) {
      return call(service ?? env.service, { path: '/math-figure/map-state', query: { book: 'book-a', code: 'c01', ...extra } })
    },
    view(query = {}, service) {
      return call(service ?? env.service, { path: '/math-figure/map-view', query: { book: 'book-a', code: 'c01', ...query } })
    },
    async read() {
      const result = await ST.readBundle(env.libraryDir, 'book-a', 'c01')
      return result
    },
    async waitState(predicate, label, service) {
      return waitFor(async () => {
        const response = await env.state({}, service)
        return response.json !== null && response.json.ok === true && predicate(response.json) ? response.json : null
      }, label)
    },
    async waitPending(count, label) {
      return waitFor(() => (env.llm.pending.length === count ? true : false), label ?? `${count} pending model call(s)`)
    },
    newService(overrides = {}) {
      return createMindmapService(env.ctx, { render, clock: () => env.now.value, ...overrides })
    },
    async cleanup() {
      try { env.service?.dispose?.() } catch {}
      await rm(work, { recursive: true, force: true })
    },
  }
  env.ctx = {
    get(name) {
      if (name === 'pdfdesk') return env.desk
      if (name === 'llm') return env.llm
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'fake', model: 'fake-model' }) }
      return undefined
    },
  }
  env.desk = { chapterContext: env.chapterContext }
  env.service = createMindmapService(env.ctx, { render, clock: () => env.now.value })
  // helper: standard POST bodies all carry the canonical chapter id.
  env.post = (path, body, extra = {}) => env.call({ method: 'POST', path, body: { book: 'book-a', code: 'c01', ...body }, ...extra })
  return env
}

/** Queue the atlas reply, start generation, wait until done and the auto layer job is offered. */
async function generateAtlas(env, atlasRaw = ATLAS_GEN) {
  env.llm.queue(JSON.stringify(atlasRaw))
  const started = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new' })
  const state = await env.waitState(s => s.maps['m-atlas']?.status === 'done', 'atlas done')
  return { started, state }
}

/** Wait for the auto layer model call, answer it, wait until both layers are done. */
async function answerAutoLayer(env, raw = layerRawFor()) {
  await env.waitPending(1, 'auto layer model call')
  env.llm.respond(JSON.stringify(raw))
  return env.waitState(s => s.layers.examples.status === 'done' && s.layers.exercises.status === 'done', 'layers done')
}

/* ====================================================================== */
/* A. page / view / state before a bundle exists                          */
/* ====================================================================== */
{
  const env = await createEnv()
  try {
    const state0 = await env.state()
    ok('map-state before any bundle: 200 ok, exists false, rev 0, sourceHash empty, currentSourceHash = source hash',
      state0.status === 200 && state0.json?.ok === true && state0.json.exists === false
      && state0.json.rev === 0 && state0.json.atlas === 'm-atlas'
      && state0.json.sourceHash === P.sourceHashOf(env.source) && state0.json.currentSourceHash === P.sourceHashOf(env.source)
      && state0.json.maps['m-atlas'] !== undefined && Object.keys(state0.json.maps).length === 1,
      { status: state0.status, json: state0.json })
    const atlas0 = state0.json?.maps?.['m-atlas'] ?? {}
    ok('map-state atlas stub has the full contract shape',
      atlas0.id === 'm-atlas' && atlas0.kind === 'atlas' && atlas0.title === '本章思维导图'
      && atlas0.summary === '' && atlas0.status === 'none' && atlas0.error === ''
      && atlas0.rev === 0 && atlas0.stale === false && atlas0.orphan === false
      && atlas0.hasDoc === false && atlas0.hasPrev === false && atlas0.updatedAt === 0,
      atlas0)
    ok('map-state layers start as none with no items/error',
      state0.json?.layers?.examples?.status === 'none' && state0.json?.layers?.examples?.error === ''
      && state0.json?.layers?.examples?.itemCount === 0 && state0.json?.layers?.examples?.hasItems === false
      && state0.json?.layers?.exercises?.status === 'none',
      state0.json?.layers)
    ok('map-state lists running jobs as an empty array when idle', Array.isArray(state0.json?.jobs) && state0.json.jobs.length === 0)
    ok('map-state is read-only: no bundle file is created by GET', (await env.read()).status === 'missing')
    ok('map-state caches as no-store JSON', state0.headers['cache-control'] === 'no-store'
      && String(state0.headers['content-type']).startsWith('application/json'))

    // Canonicalization: uppercase request code resolves to the host's lowercase canonical code.
    const canonical = await env.state({ code: 'C01' })
    ok('chapter identity is canonicalized before use (request C01 → host c01)',
      canonical.status === 200 && canonical.json?.maps?.['m-atlas'] !== undefined)

    // Missing bundle renders an empty atlas page in app mode; resolved initialMapId falls back to atlas.
    const page0 = await env.call({ path: '/math-figure/map', query: { book: 'book-a', code: 'c01', mapId: 'm-deadbeef00', theme: 'dark' } })
    ok('GET /map before any bundle: 200 HTML, app mode, atlas fallback, dark theme passed to renderer',
      page0.status === 200 && page0.headers['cache-control'] === 'no-store'
      && String(page0.headers['content-type']).startsWith('text/html')
      && page0.text.includes('<html data-mode="app" data-theme="dark">')
      && page0.text.includes('data-map="m-atlas"')
      && env.renderLog.page.length === 1
      && env.renderLog.page[0].opts === undefined,
      { status: page0.status, page: page0.text.slice(0, 160) })
    const view0 = env.renderLog.page[0]?.view ?? {}
    ok('the view handed to the renderer follows the frozen contract §2',
      view0.kind === 'mindmap-view' && view0.schema === 'dsh.mindmap/1'
      && view0.book === 'book-a' && view0.code === 'c01'
      && view0.bookTitle === '测试书' && view0.chapterTitle === '第一章 商域'
      && view0.theme === 'dark' && view0.mode === 'app' && view0.rev === 0
      && view0.initialMapId === 'm-atlas' && view0.atlas === 'm-atlas'
      && view0.maps['m-atlas']?.status === 'none'
      && view0.layers.examples.status === 'none' && view0.layers.exercises.status === 'none'
      && Array.isArray(view0.searchIndex) && view0.searchIndex.length === 1
      && view0.generator.name === 'dsh-math-figure/mindmap' && typeof view0.sourceHash === 'string'
      && view0.exerciseUrlBase === '/pdfdesk/chapter-exercises',
      view0)

    // map-view before any bundle: fragments for every map + light state + meta.
    const viewRes = await env.view({ theme: 'dark' })
    const vj = viewRes.json ?? {}
    ok('map-view before any bundle: 200 JSON with contract top-level fields',
      viewRes.status === 200 && vj.ok === true && vj.rev === 0 && vj.atlas === 'm-atlas'
      && vj.book === 'book-a' && vj.code === 'c01' && vj.bookTitle === '测试书' && vj.chapterTitle === '第一章 商域'
      && vj.theme === 'dark' && vj.mode === 'app' && vj.initialMapId === 'm-atlas'
      && vj.maps['m-atlas']?.status === 'none' && vj.layers.examples.status === 'none'
      && Array.isArray(vj.searchIndex) && vj.generator?.name === 'dsh-math-figure/mindmap'
      && vj.sourceHash === P.sourceHashOf(env.source) && vj.meta?.sourceHash === P.sourceHashOf(env.source)
      && vj.meta?.generator?.name === 'dsh-math-figure/mindmap'
      && vj.exists === false,
      { status: viewRes.status, keys: Object.keys(vj) })
    ok('map-view fragments cover every map id and state carries status/rev/stale/orphan/hasPrev/error',
      typeof vj.fragments?.['m-atlas'] === 'string' && vj.fragments['m-atlas'].includes('data-mm-canvas-root="m-atlas"')
      && vj.state?.['m-atlas']?.status === 'none' && vj.state['m-atlas'].rev === 0
      && vj.state['m-atlas'].stale === false && vj.state['m-atlas'].orphan === false
      && vj.state['m-atlas'].hasPrev === false && vj.state['m-atlas'].error === ''
      && vj.state['m-atlas'].hasDoc === false,
      { fragments: Object.keys(vj.fragments ?? {}), state: vj.state })
    ok('map-view falls back to atlas for an unknown requested mapId and passes the requested mapId when known',
      vj.initialMapId === 'm-atlas')

    // No bundle has been written by any of the read routes.
    ok('read routes (map/map-view/map-state) never create a bundle file', (await env.read()).status === 'missing')
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* B. atlas generation: 202, prompt/material seam, layers auto, view data */
/* ====================================================================== */
{
  const env = await createEnv()
  try {
    // Request with non-canonical code spelling; the service must store under c01.
    const started = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new', code: 'C01' })
    ok('POST map-generate returns 202 accepted immediately with mapId/status/rev',
      started.status === 202 && started.json?.ok === true && started.json.accepted === true
      && started.json.mapId === 'm-atlas' && started.json.status === 'generating'
      && Number.isInteger(started.json.rev) && started.json.rev === 1
      && typeof started.json.jobId === 'string' && started.json.jobId.startsWith('mmjob-'),
      { status: started.status, json: started.json })
    await env.waitPending(1, 'atlas model call')
    const call1 = env.llm.calls[0]
    const prompt1 = call1?.messages?.[0]?.content?.[0]?.text ?? ''
    ok('background model call keeps provider/model/temperature/routing id and passes an AbortSignal',
      call1?.provider === 'fake' && call1?.model === 'fake-model' && call1?.temperature === 0.2
      && typeof call1?.sessionId === 'string' && call1.sessionId.startsWith('session-math-figure-mm-')
      && call1?.signal instanceof AbortSignal && call1.signal.aborted === false
      && call1?.reasoningEffort === 'high',
      { keys: Object.keys(call1 ?? {}), reasoningEffort: call1?.reasoningEffort })
    ok('atlas prompt is built from project.js chapter material (source), not notebook cards',
      prompt1.includes('整环为何能嵌入域') === false // the atlas prompt asks the model to write labels; source statement must be present
      && prompt1.includes('商域的存在') && prompt1.includes('## s-1.1 | 1.1 | 商域的构造')
      && prompt1.includes('商域是包含 R 的最小域')
      && !prompt1.includes('NOTE_ONLY_MARKER_不能进图材料')
      && prompt1.includes('CHAPTER_ATLAS') === false,
      { head: prompt1.slice(0, 200), hasNote: prompt1.includes('NOTE_ONLY_MARKER') })

    // Durable placeholder:
    const during = await env.read()
    ok('placeholder: bundle file exists with generating status, old rev untouched, bundle.rev bumped, sourceHash = current',
      during.status === 'ok' && during.bundle.maps['m-atlas'].status === 'generating'
      && during.bundle.maps['m-atlas'].rev === 0 && during.bundle.maps['m-atlas'].doc === undefined
      && during.bundle.rev === 1 && during.bundle.sourceHash === P.sourceHashOf(env.source)
      && during.bundle.book === 'book-a' && during.bundle.code === 'c01'
      && during.bundle.maps['m-atlas'].error === undefined,
      { status: during.status, bundle: during.bundle })
    ok('bundle is stored under the canonical lowercase chapter path',
      existsSync(join(env.libraryDir, '.pdfdesk', 'mindmaps', 'book-a', 'c01', 'bundle.json')))
    const stateDuring = await env.state()
    ok('map-state during generation: generating, error empty, hasDoc false, jobs lists m-atlas running',
      stateDuring.json?.maps?.['m-atlas']?.status === 'generating'
      && stateDuring.json.maps['m-atlas'].error === ''
      && stateDuring.json.maps['m-atlas'].hasDoc === false
      && stateDuring.json.rev === 1
      && stateDuring.json.jobs.some(job => job.mapId === 'm-atlas' && job.phase === 'running'),
      { maps: stateDuring.json?.maps, jobs: stateDuring.json?.jobs })
    const viewDuring = await env.view({ mapId: 'm-atlas' })
    ok('map-view during generation reflects generating state and has a fragment for the atlas',
      viewDuring.json?.rev === 1 && viewDuring.json.state['m-atlas'].status === 'generating'
      && viewDuring.json.fragments['m-atlas'].includes('data-status="generating"')
      && viewDuring.json.fragments['m-atlas'].includes('data-rev="0"'),
      viewDuring.json?.state)

    // A duplicate request while the first is pending dedupes onto the same job.
    const dup = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new' })
    ok('duplicate generate for the same map dedupes (200, dedup:true, same jobId, no second model call)',
      dup.status === 200 && dup.json?.ok === true && dup.json.dedup === true && dup.json.deduplicated === true
      && dup.json.jobId === started.json.jobId && dup.json.status === 'generating'
      && env.llm.calls.length === 1,
      { status: dup.status, json: dup.json, calls: env.llm.calls.length })

    env.llm.respond(JSON.stringify(ATLAS_GEN))
    const doneState = await env.waitState(s => s.maps['m-atlas']?.status === 'done', 'atlas done')
    const afterAtlas = await env.read()
    const b = afterAtlas.bundle
    ok('atlas success: done + doc, map.rev 1, bundle.sourceHash = current hash, generator updated, no prev yet',
      afterAtlas.status === 'ok' && b.maps['m-atlas'].status === 'done'
      && b.maps['m-atlas'].rev === 1 && b.maps['m-atlas'].error === undefined
      && b.maps['m-atlas'].sourceHash === P.sourceHashOf(env.source) && b.sourceHash === P.sourceHashOf(env.source)
      && b.maps['m-atlas'].prev === undefined
      && b.generator.name === 'dsh-math-figure/mindmap' && b.generator.promptVersion === S.MINDMAP_GENERATOR.promptVersion
      && Array.isArray(b.maps['m-atlas'].doc.nodes) && b.maps['m-atlas'].doc.nodes.length === 5,
      { b: b.maps['m-atlas'], rev: b.rev })
    ok('atlas decode mints stable map ids from mapKey and creates chain stubs for all four entries',
      b.maps[IDS.chain1]?.kind === 'chain' && b.maps[IDS.chain1]?.status === 'none'
      && b.maps[IDS.chain2]?.status === 'none' && b.maps[IDS.chain3]?.status === 'none' && b.maps[IDS.chain4]?.status === 'none'
      && b.maps['m-atlas'].doc.nodes[1].entry === true && b.maps['m-atlas'].doc.nodes[1].mapRef === IDS.chain1
      && b.maps['m-atlas'].doc.nodes[1].mapKey === undefined
      && b.maps[IDS.chain1].title === '商域的存在与最小性'
      && b.maps[IDS.chain1].summary === '构造分式域并证明最小',
      { maps: Object.keys(b.maps), nodes: b.maps['m-atlas'].doc.nodes })
    ok('atlas success bumps bundle.rev at least twice so far (placeholder + done); auto layer may already have added its placeholder',
      b.rev === 2 || b.rev === 3, b.rev)

    // The auto layer job starts after the atlas worker leaves the active table.
    await env.waitPending(1, 'auto layer model call')
    const layerCall = env.llm.calls[1]
    const layerPrompt = layerCall?.messages?.[0]?.content?.[0]?.text ?? ''
    const layerDuring = await env.read()
    ok('auto layer job starts once after atlas success: both layers generating, old items kept empty, atlas untouched',
      layerDuring.status === 'ok'
      && layerDuring.bundle.layers.examples.status === 'generating'
      && layerDuring.bundle.layers.exercises.status === 'generating'
      && layerDuring.bundle.layers.examples.items.length === 0
      && layerDuring.bundle.maps['m-atlas'].status === 'done'
      && layerDuring.bundle.maps['m-atlas'].rev === 1,
      { layers: layerDuring.bundle?.layers, rev: layerDuring.bundle?.rev })
    ok('auto layer prompt uses buildLayerMaterial: every ex/exr address + knowledge nodes, no notebook marker',
      typeof layerPrompt === 'string' && layerPrompt.includes('例题/习题层材料')
      && layerPrompt.includes('address=ex-1.1.1') && layerPrompt.includes('address=thm-exr-1')
      && layerPrompt.includes('address=ex-1.2.1') && layerPrompt.includes('address=thm-exr-1-s1.2')
      && layerPrompt.includes('- n2 | key | 商域的存在与最小性')
      && !layerPrompt.includes('NOTE_ONLY_MARKER_不能进图材料'),
      { head: layerPrompt.slice(0, 200) })
    ok('layer model call also carries an AbortSignal and a distinct routing id',
      layerCall?.signal instanceof AbortSignal && layerCall?.sessionId !== call1.sessionId
      && layerCall.sessionId.startsWith('session-math-figure-mmlayer-'))

    // A second layer request while the auto job runs dedupes.
    const layerDup = await env.post('/math-figure/map-layer', { layer: 'exercises', action: 'generate' })
    ok('map-layer while the auto job runs dedupes (200, dedup:true, same job, no new call)',
      layerDup.status === 200 && layerDup.json?.ok === true && layerDup.json.dedup === true
      && layerDup.json.status === 'generating' && layerDup.json.layer === 'exercises'
      && env.llm.calls.length === 2,
      { status: layerDup.status, json: layerDup.json, calls: env.llm.calls.length })

    env.llm.respond(JSON.stringify(layerRawFor()))
    const layersDone = await env.waitState(s => s.layers.examples.status === 'done' && s.layers.exercises.status === 'done', 'layers done')
    const doneBundle = (await env.read()).bundle
    ok('layer success writes both layers: done, items split ex/exr, sourceHash = current, updatedAt set, atlas untouched',
      doneBundle.layers.examples.status === 'done' && doneBundle.layers.exercises.status === 'done'
      && doneBundle.layers.examples.items.length === 2 && doneBundle.layers.exercises.items.length === 2
      && doneBundle.layers.examples.items.every(item => item.kind === 'ex')
      && doneBundle.layers.exercises.items.every(item => item.kind === 'exr')
      && doneBundle.layers.examples.items[0].address === 'ex-1.1.1'
      && doneBundle.layers.exercises.items[0].address === 'thm-exr-1'
      && doneBundle.layers.examples.items[0].summary === '一句话概括 ex-1.1.1'
      && JSON.stringify(doneBundle.layers.examples.items[0].nodeIds) === JSON.stringify(['n1'])
      && doneBundle.layers.examples.sourceHash === P.sourceHashOf(env.source)
      && typeof doneBundle.layers.examples.updatedAt === 'number'
      && doneBundle.maps['m-atlas'].rev === 1 && doneBundle.maps['m-atlas'].status === 'done'
      && doneBundle.layers.examples.updatedAt === doneBundle.updatedAt
      && doneBundle.rev === 4,
      { layers: doneBundle.layers, rev: doneBundle.rev })
    ok('layer done bumps bundle.rev (placeholder + done: at least 2 more than atlas done)',
      doneBundle.rev === 4, { rev: doneBundle.rev })
    ok('map-state after layers done: layers status done, itemCount/hasItems, error empty',
      layersDone.layers.examples.status === 'done' && layersDone.layers.examples.itemCount === 2
      && layersDone.layers.examples.hasItems === true && layersDone.layers.examples.error === ''
      && layersDone.layers.exercises.itemCount === 2 && layersDone.layers.exercises.error === '')
    ok('map-state after atlas done: hasDoc true, hasPrev false, stale false, sourceHash = currentSourceHash',
      layersDone.maps['m-atlas'].hasDoc === true && layersDone.maps['m-atlas'].hasPrev === false
      && layersDone.maps['m-atlas'].stale === false && layersDone.maps['m-atlas'].orphan === false
      && layersDone.sourceHash === layersDone.currentSourceHash
      && layersDone.maps[IDS.chain1].status === 'none' && layersDone.maps[IDS.chain1].hasDoc === false,
      layersDone.maps)

    // map-view after atlas + layers: fragments for all 5 maps, search index covers doc + layers.
    const viewDone = await env.view({ mapId: IDS.chain1 })
    const vd = viewDone.json
    ok('map-view covers every map with a fragment and selects the requested existing map',
      viewDone.status === 200 && vd.initialMapId === IDS.chain1
      && Object.keys(vd.fragments).length === 5 && Object.keys(vd.maps).length === 5
      && Object.keys(vd.state).length === 5
      && vd.fragments[IDS.chain1].includes('data-status="none"')
      && vd.fragments['m-atlas'].includes('data-status="done"')
      && vd.state['m-atlas'].status === 'done' && vd.state['m-atlas'].hasPrev === false
      && vd.state[IDS.chain1].status === 'none' && vd.state[IDS.chain1].hasDoc === false,
      { initialMapId: vd.initialMapId, frag: Object.keys(vd.fragments), state: vd.state })
    ok('map-view searchIndex indexes atlas doc nodes/edges and done layer items',
      vd.searchIndex.some(e => e.mapId === 'm-atlas' && e.kind === 'node' && e.targetId === 'n1')
      && vd.searchIndex.some(e => e.mapId === 'm-atlas' && e.kind === 'edge' && e.targetId === 'e1')
      && vd.searchIndex.some(e => e.mapId === 'm-atlas' && e.kind === 'layer' && e.targetId === 'ex-1.1.1')
      && vd.searchIndex.some(e => e.mapId === 'm-atlas' && e.kind === 'layer' && e.targetId === 'thm-exr-1')
      && vd.searchIndex.filter(e => e.kind === 'layer').length === 4
      && !vd.searchIndex.some(e => e.mapId === IDS.chain1 && e.kind === 'node'),
      vd.searchIndex.map(e => `${e.mapId}:${e.kind}:${e.targetId}`))
    ok('map-view does not expose the notebook marker or any local absolute path',
      !viewDone.text.includes('NOTE_ONLY_MARKER') && !viewDone.text.includes(env.libraryDir)
      && !viewDone.text.includes(env.work))

    // Two tabs share one bundle revision: two independent map-state reads agree.
    const tabA = await env.state()
    const tabB = await env.state()
    ok('two tabs polling map-state share the same bundle rev/state',
      tabA.json.rev === tabB.json.rev && tabA.json.rev === doneBundle.rev
      && JSON.stringify(tabA.json.maps) === JSON.stringify(tabB.json.maps)
      && tabA.json.layers.examples.status === 'done' && tabB.json.layers.examples.status === 'done')

    // A second map can be opened while the first page view still renders.
    const page = await env.call({ path: '/math-figure/map', query: { book: 'book-a', code: 'c01', mapId: IDS.chain1 } })
    ok('GET /map renders the requested map as initialMapId', page.status === 200
      && page.text.includes(`data-map="${IDS.chain1}"`),
      page.text.slice(0, 160))
  } finally {
    await env.cleanup()
  }
}

/** Queue one reply, start a map generation and wait until it is done. */
async function generateMap(env, mapId, raw, extra = {}) {
  env.llm.queue(JSON.stringify(raw))
  const started = await env.post('/math-figure/map-generate', { mapId, mode: 'new', ...extra })
  if (started.status !== 202) return { started, state: null }
  const state = await env.waitState(s => s.maps[mapId]?.status === 'done', `${mapId} done`)
  return { started, state }
}

/** Atlas + auto layers, fully done. */
async function setupReadyEnv(options = {}) {
  const env = await createEnv(options)
  await generateAtlas(env)
  await answerAutoLayer(env)
  return env
}

const clone = value => JSON.parse(JSON.stringify(value))

/* ====================================================================== */
/* C. cache reuse by sourceHash/generator, force/rebuild, stale source    */
/* ====================================================================== */
{
  const env = await setupReadyEnv()
  try {
    const ready = (await env.read()).bundle
    ok('ready baseline: atlas + layers done, rev 4, generator/sourceHash current',
      ready.rev === 4 && ready.maps['m-atlas'].status === 'done'
      && ready.layers.examples.status === 'done' && ready.layers.exercises.status === 'done'
      && env.llm.calls.length === 2)
    const bundlePath = join(env.libraryDir, '.pdfdesk', 'mindmaps', 'book-a', 'c01', 'bundle.json')
    const bytesBefore = await readFile(bundlePath)

    const cached = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new' })
    ok('done + same sourceHash/generator: new is a 200 cached hit with no model call and no write',
      cached.status === 200 && cached.json?.ok === true && cached.json.cached === true
      && cached.json.mapId === 'm-atlas' && cached.json.status === 'done' && cached.json.rev === 4
      && env.llm.calls.length === 2 && Buffer.compare(bytesBefore, await readFile(bundlePath)) === 0,
      { status: cached.status, json: cached.json, calls: env.llm.calls.length })
    const cachedRetry = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'retry' })
    ok('retry on a done+fresh map also reuses the cache (no force → no model call)',
      cachedRetry.status === 200 && cachedRetry.json?.cached === true && env.llm.calls.length === 2)

    // force: placeholder keeps old doc/prev; success updates rev and prev.
    const forced = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new', force: true })
    ok('force:true bypasses the cache and returns 202', forced.status === 202 && forced.json?.accepted === true
      && forced.json.rev === 5 && env.llm.calls.length === 3)
    await env.waitPending(1, 'forced atlas call')
    const forcedDuring = (await env.read()).bundle
    ok('force placeholder keeps the old doc and old prev (none) while generating',
      forcedDuring.maps['m-atlas'].status === 'generating'
      && forcedDuring.maps['m-atlas'].doc !== undefined && forcedDuring.maps['m-atlas'].doc.nodes.length === 5
      && forcedDuring.maps['m-atlas'].prev === undefined && forcedDuring.layers.examples.status === 'done')
    env.llm.respond(JSON.stringify(ATLAS_GEN))
    await env.waitState(s => s.maps['m-atlas']?.status === 'done', 'forced atlas done')
    const afterForce = (await env.read()).bundle
    ok('force success: map.rev +1, prev = the old doc/rev, bundle.rev +2 (placeholder+done)',
      afterForce.maps['m-atlas'].rev === 2 && afterForce.maps['m-atlas'].status === 'done'
      && afterForce.maps['m-atlas'].prev?.rev === 1 && afterForce.maps['m-atlas'].prev?.doc.nodes.length === 5
      && afterForce.maps['m-atlas'].prev?.title === '本章思维导图' && afterForce.rev === 6,
      { map: afterForce.maps['m-atlas'], rev: afterForce.rev })
    ok('force regeneration with an unchanged atlas doc does NOT reset layers and does not enqueue a layer job',
      afterForce.layers.examples.status === 'done' && afterForce.layers.exercises.status === 'done'
      && afterForce.layers.examples.items.length === 2 && env.llm.calls.length === 3 && env.llm.pending.length === 0,
      { layers: afterForce.layers, calls: env.llm.calls.length, pending: env.llm.pending.length })

    // rebuild implies force.
    const rebuilt = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'rebuild' })
    ok('mode:rebuild implies force (202, not cached)', rebuilt.status === 202 && rebuilt.json?.accepted === true
      && env.llm.calls.length === 4)
    await env.waitPending(1, 'rebuild atlas call')
    env.llm.respond(JSON.stringify(ATLAS_GEN))
    await env.waitState(s => s.maps['m-atlas']?.status === 'done', 'rebuild atlas done')
    const afterRebuild = (await env.read()).bundle
    ok('rebuild success: map.rev 3, prev holds rev 2, layers stay done (same doc), bundle.rev 8',
      afterRebuild.maps['m-atlas'].rev === 3 && afterRebuild.maps['m-atlas'].prev?.rev === 2
      && afterRebuild.layers.examples.status === 'done' && afterRebuild.rev === 8
      && env.llm.pending.length === 0,
      { rev: afterRebuild.rev, map: afterRebuild.maps['m-atlas'] })

    // Change the chapter source: stale flags flip on, cache misses, layers regenerate via auto trigger.
    const oldHash = P.sourceHashOf(env.source)
    env.source.updatedAt += 1
    const newHash = P.sourceHashOf(env.source)
    ok('source change produces a new hash', oldHash !== newHash)
    const staleState = await env.state()
    ok('map-state flags done maps stale and exposes sourceHash vs currentSourceHash',
      staleState.json?.maps?.['m-atlas']?.stale === true
      && staleState.json.maps[IDS.chain1].stale === false
      && staleState.json.sourceHash === oldHash && staleState.json.currentSourceHash === newHash
      && staleState.json.layers.examples.status === 'done',
      { state: staleState.json })
    const staleView = await env.view()
    ok('map-view state marks the stale atlas; search still works', staleView.json?.state?.['m-atlas']?.stale === true)

    const regen = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new' })
    ok('stale sourceHash bypasses the cache: new returns 202 and calls the model',
      regen.status === 202 && regen.json?.accepted === true && env.llm.calls.length === 5)
    await env.waitPending(1, 'stale atlas call')
    env.llm.respond(JSON.stringify(ATLAS_GEN))
    await env.waitState(s => s.maps['m-atlas']?.status === 'done' && s.maps['m-atlas'].stale === false, 'stale atlas regenerated')
    // Layer data was built from the old source hash, so the auto layer job starts once.
    await env.waitPending(1, 'auto layer call after source change')
    const regenDuring = (await env.read()).bundle
    ok('after source change the auto layer job runs because the old layers are not fresh',
      regenDuring.layers.examples.status === 'generating' && regenDuring.layers.exercises.status === 'generating'
      && regenDuring.maps['m-atlas'].sourceHash === newHash && regenDuring.sourceHash === newHash)
    env.llm.respond(JSON.stringify(layerRawFor()))
    await env.waitState(s => s.layers.examples.status === 'done' && s.layers.exercises.status === 'done', 'layers after source change')
    const afterSource = (await env.read()).bundle
    ok('layers after source change carry the new sourceHash; atlas is fresh again',
      afterSource.layers.examples.sourceHash === newHash && afterSource.layers.exercises.sourceHash === newHash
      && afterSource.sourceHash === newHash && afterSource.maps['m-atlas'].sourceHash === newHash
      && afterSource.maps['m-atlas'].stale !== true && afterSource.rev === 12,
      { rev: afterSource.rev, layers: afterSource.layers.examples })
    ok('no pending model call is left after the auto layer job answers', env.llm.pending.length === 0 && env.llm.calls.length === 6)

    // Generator mismatch: old bundle.generator makes doc maps stale and cache misses.
    await ST.updateBundle(env.libraryDir, 'book-a', 'c01', (current) => ({
      ...current,
      generator: { name: 'dsh-math-figure/mindmap', version: '0', promptVersion: 'old-p', layoutVersion: 'old-l' },
    }))
    const genState = await env.state()
    ok('old generator flags doc maps stale', genState.json?.maps?.['m-atlas']?.stale === true
      && genState.json.maps[IDS.chain1].stale === false)
    const genRegen = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new' })
    ok('generator mismatch bypasses the cache (202, model called)', genRegen.status === 202 && env.llm.calls.length === 7)
    await env.waitPending(1, 'generator-mismatch atlas call')
    env.llm.respond(JSON.stringify(ATLAS_GEN))
    await env.waitState(s => s.maps['m-atlas']?.status === 'done' && s.maps['m-atlas'].stale === false, 'generator atlas regenerated')
    await wait(30)
    const afterGen = (await env.read()).bundle
    ok('successful generation writes the current generator back and layers stay fresh (same sourceHash)',
      afterGen.generator.version === '1' && afterGen.generator.promptVersion === S.MINDMAP_GENERATOR.promptVersion
      && afterGen.layers.examples.status === 'done' && afterGen.layers.examples.sourceHash === newHash
      && env.llm.calls.length === 7 && env.llm.pending.length === 0,
      { generator: afterGen.generator, calls: env.llm.calls.length, pending: env.llm.pending.length })
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* D. revise: only the current map, prev, failure keeps old doc, conflicts */
/* ====================================================================== */
{
  const env = await setupReadyEnv()
  try {
    const base = (await env.read()).bundle
    const callsBefore = env.llm.calls.length

    const noDoc = await env.post('/math-figure/map-generate', { mapId: IDS.chain1, mode: 'revise', instruction: '改短', baseRev: 0 })
    ok('revise on a map without a doc is rejected synchronously (400 no-doc), no model call, no write',
      noDoc.status === 400 && noDoc.json?.ok === false && noDoc.json.code === 'no-doc'
      && env.llm.calls.length === callsBefore
      && (await env.read()).bundle.rev === base.rev)
    const emptyInstruction = await env.post('/math-figure/map-generate', { mapId: IDS.chain1, mode: 'revise' })
    ok('revise without an instruction is 400 empty-instruction and writes nothing',
      emptyInstruction.status === 400 && emptyInstruction.json?.code === 'empty-instruction'
      && (await env.read()).bundle.rev === base.rev)

    // First generate the chain (creates the inner stub via its entry mapKey).
    const { started: chainStarted } = await generateMap(env, IDS.chain1, CHAIN1_GEN)
    ok('chain generation accepted with 202 and done after the reply', chainStarted.status === 202)
    const afterChain = (await env.read()).bundle
    const chain = afterChain.maps[IDS.chain1]
    ok('chain success: done rev 1, no prev, entries decoded to mapRef (inner stub minted as kind inner)',
      chain.status === 'done' && chain.rev === 1 && chain.prev === undefined
      && chain.doc.nodes[2].entry === true && chain.doc.nodes[2].mapRef === IDS.inner
      && chain.doc.nodes[2].mapKey === undefined
      && afterChain.maps[IDS.inner]?.kind === 'inner' && afterChain.maps[IDS.inner]?.status === 'none'
      && afterChain.maps[IDS.inner]?.title === '构造的良定义细节',
      { chain, inner: afterChain.maps[IDS.inner] })
    ok('chain generation only touched chain-one (atlas doc/rev, other stubs and layers unchanged)',
      JSON.stringify(afterChain.maps['m-atlas']) === JSON.stringify(base.maps['m-atlas'])
      && JSON.stringify(afterChain.maps[IDS.chain2]) === JSON.stringify(base.maps[IDS.chain2])
      && JSON.stringify(afterChain.maps[IDS.chain3]) === JSON.stringify(base.maps[IDS.chain3])
      && JSON.stringify(afterChain.maps[IDS.chain4]) === JSON.stringify(base.maps[IDS.chain4])
      && JSON.stringify(afterChain.layers) === JSON.stringify(base.layers)
      && afterChain.rev === base.rev + 2,
      { rev: afterChain.rev })
    const chainCached = await env.post('/math-figure/map-generate', { mapId: IDS.chain1, mode: 'new' })
    ok('new on a freshly generated chain is a cached hit (200 cached, no model call)',
      chainCached.status === 200 && chainCached.json?.cached === true && env.llm.calls.length === callsBefore + 1)

    // Revise: stale baseRev is a synchronous 409.
    const stale = await env.post('/math-figure/map-generate', { mapId: IDS.chain1, mode: 'revise', instruction: '改短', baseRev: 0 })
    ok('revise with a stale baseRev is 409 stale-revision {currentRev}, no model call, no write',
      stale.status === 409 && stale.json?.ok === false && stale.json.code === 'stale-revision'
      && stale.json.currentRev === 1 && env.llm.calls.length === callsBefore + 1
      && (await env.read()).bundle.rev === afterChain.rev,
      { status: stale.status, json: stale.json })

    // Revise in background with instruction + baseRev; only the current map changes.
    const beforeRevise = (await env.read()).bundle
    const reviseStarted = await env.post('/math-figure/map-generate', {
      mapId: IDS.chain1, mode: 'revise', instruction: '把结论改短', baseRev: 1,
    })
    ok('revise accepted (202), placeholder keeps old doc and prev, map.rev unchanged, bundle.rev+1',
      reviseStarted.status === 202 && reviseStarted.json?.accepted === true
      && reviseStarted.json.rev === beforeRevise.rev + 1)
    await env.waitPending(1, 'revise model call')
    const reviseCall = env.llm.calls[env.llm.calls.length - 1]
    const revisePrompt = reviseCall?.messages?.[0]?.content?.[0]?.text ?? ''
    ok('revise prompt contains the current doc, the user instruction and chapter material; signal is passed',
      revisePrompt.includes('[修改要求（用户原话）]') && revisePrompt.includes('把结论改短')
      && revisePrompt.includes('为什么商域最小？') && revisePrompt.includes('当前 doc')
      && revisePrompt.includes('商域的存在') && reviseCall?.signal instanceof AbortSignal
      && !revisePrompt.includes('NOTE_ONLY_MARKER_不能进图材料'),
      { head: revisePrompt.slice(0, 200) })
    const during = (await env.state()).json
    ok('during revise: status generating, hasDoc true (old doc kept), hasPrev false, rev 1, job running',
      during.maps[IDS.chain1].status === 'generating' && during.maps[IDS.chain1].hasDoc === true
      && during.maps[IDS.chain1].hasPrev === false && during.maps[IDS.chain1].rev === 1
      && during.jobs.some(job => job.mapId === IDS.chain1)
      && during.maps['m-atlas'].status === 'done' && during.layers.examples.status === 'done')

    env.llm.respond(JSON.stringify(chain1Revised()))
    await env.waitState(s => s.maps[IDS.chain1]?.status === 'done' && s.maps[IDS.chain1]?.rev === 2, 'revise done')
    const afterRevise = (await env.read()).bundle
    const revised = afterRevise.maps[IDS.chain1]
    ok('revise success: doc updated, map.rev 2, prev = old doc/rev 1/title, error cleared',
      revised.status === 'done' && revised.rev === 2
      && revised.doc.nodes[0].label === '为什么商域最小？（修订）'
      && revised.prev?.rev === 1 && revised.prev?.title === '商域的存在与最小性'
      && revised.prev?.doc.nodes[0].label === '为什么商域最小？'
      && revised.error === undefined && revised.stale === undefined
      && afterRevise.rev === beforeRevise.rev + 2,
      { map: revised, rev: afterRevise.rev })
    ok('revise only changed chain-one: atlas, other maps, inner stub and layers keep their exact bytes',
      JSON.stringify(afterRevise.maps['m-atlas']) === JSON.stringify(beforeRevise.maps['m-atlas'])
      && JSON.stringify(afterRevise.maps[IDS.chain2]) === JSON.stringify(beforeRevise.maps[IDS.chain2])
      && JSON.stringify(afterRevise.maps[IDS.chain3]) === JSON.stringify(beforeRevise.maps[IDS.chain3])
      && JSON.stringify(afterRevise.maps[IDS.chain4]) === JSON.stringify(beforeRevise.maps[IDS.chain4])
      && JSON.stringify(afterRevise.maps[IDS.inner]) === JSON.stringify(beforeRevise.maps[IDS.inner])
      && JSON.stringify(afterRevise.layers) === JSON.stringify(beforeRevise.layers))

    // Model failure during revise: old doc + old prev survive, error is durable and bounded.
    const beforeFail = afterRevise
    const failStarted = await env.post('/math-figure/map-generate', { mapId: IDS.chain1, mode: 'revise', instruction: '换个说法', baseRev: 2 })
    ok('second revise accepted with baseRev 2', failStarted.status === 202 && failStarted.json.rev === beforeFail.rev + 1)
    await env.waitPending(1, 'failing revise call')
    env.llm.fail(new Error('boom-模型挂了'))
    const failedState = await env.waitState(s => s.maps[IDS.chain1]?.status === 'failed', 'revise failed')
    const afterFail = (await env.read()).bundle
    ok('revise failure: status failed, error bounded with the failure text, old doc/prev preserved, map.rev unchanged, bundle.rev+1',
      failedState.maps[IDS.chain1].status === 'failed' && failedState.maps[IDS.chain1].error.includes('boom-模型挂了')
      && failedState.maps[IDS.chain1].error.length <= 800
      && afterFail.maps[IDS.chain1].doc.nodes[0].label === '为什么商域最小？（修订）'
      && afterFail.maps[IDS.chain1].prev?.rev === 1
      && afterFail.maps[IDS.chain1].rev === 2
      && afterFail.rev === beforeFail.rev + 2
      && JSON.stringify(afterFail.maps['m-atlas']) === JSON.stringify(beforeFail.maps['m-atlas'])
      && afterFail.layers.examples.status === 'done',
      { state: failedState.maps[IDS.chain1], rev: afterFail.rev })
    ok('after a failed revise the job table is empty and the model call count matches',
      failedState.jobs.length === 0 && env.llm.pending.length === 0)

    // Retry the failed map: old doc kept while generating, success pushes it into prev.
    const retryStarted = await env.post('/math-figure/map-generate', { mapId: IDS.chain1, mode: 'retry' })
    ok('retry on a failed map is accepted (202, not cached)', retryStarted.status === 202 && retryStarted.json?.accepted === true)
    await env.waitPending(1, 'retry call')
    const retryDuring = (await env.read()).bundle
    ok('retry placeholder keeps the old doc and clears the error', retryDuring.maps[IDS.chain1].status === 'generating'
      && retryDuring.maps[IDS.chain1].error === undefined
      && retryDuring.maps[IDS.chain1].doc.nodes[0].label === '为什么商域最小？（修订）'
      && retryDuring.maps[IDS.chain1].rev === 2)
    env.llm.respond(JSON.stringify(chain1Revised()))
    await env.waitState(s => s.maps[IDS.chain1]?.status === 'done' && s.maps[IDS.chain1]?.rev === 3, 'retry done')
    const afterRetry = (await env.read()).bundle
    ok('retry success: map.rev 3, prev is the failed job\'s old doc (rev 2), error cleared',
      afterRetry.maps[IDS.chain1].rev === 3 && afterRetry.maps[IDS.chain1].status === 'done'
      && afterRetry.maps[IDS.chain1].error === undefined
      && afterRetry.maps[IDS.chain1].prev?.rev === 2
      && afterRetry.maps[IDS.chain1].prev?.doc.nodes[0].label === '为什么商域最小？（修订）')

    // A revise whose baseRev goes stale mid-flight: save wins, the job fails and keeps the saved doc.
    const beforeRace = afterRetry
    const raceStarted = await env.post('/math-figure/map-generate', { mapId: IDS.chain1, mode: 'revise', instruction: '再改一次', baseRev: 3 })
    ok('revise with baseRev 3 accepted', raceStarted.status === 202)
    await env.waitPending(1, 'racing revise call')
    const savedMid = await env.post('/math-figure/map-save', { mapId: IDS.chain1, baseRev: 3, title: '手工标题' })
    ok('map-save during generation succeeds with baseRev 3 (map.rev 4, title updated)', savedMid.status === 200
      && savedMid.json?.mapRev === 4 && savedMid.json.rev === beforeRace.rev + 2)
    env.llm.respond(JSON.stringify({ nodes: [{ id: 'z1', label: '不该写入', role: 'normal' }], edges: [] }))
    const raceState = await env.waitState(s => s.maps[IDS.chain1]?.status === 'failed', 'race revise failed')
    const afterRace = (await env.read()).bundle
    const raced = afterRace.maps[IDS.chain1]
    ok('mid-flight baseRev conflict fails the job: error explains it, saved doc/title/prev survive, nothing from the model is written',
      raced.status === 'failed' && raced.error.includes('已被修改') && raced.title === '手工标题'
      && raced.rev === 4 && raced.prev?.rev === 3
      && raced.doc.nodes[0].label === '为什么商域最小？（修订）'
      && !JSON.stringify(raced.doc).includes('不该写入')
      && raceState.jobs.length === 0,
      { map: raced })
    // Recover for good measure: retry with the current rev writes the new doc.
    env.llm.queue(JSON.stringify(chain1Revised()))
    const recover = await env.post('/math-figure/map-generate', { mapId: IDS.chain1, mode: 'retry', baseRev: 4 })
    ok('failed conflict map can be retried with the current baseRev', recover.status === 202)
    await env.waitState(s => s.maps[IDS.chain1]?.status === 'done' && s.maps[IDS.chain1]?.rev === 5, 'recover done')
    const recovered = (await env.read()).bundle
    ok('recovered map keeps the saved title and puts the saved doc into prev',
      recovered.maps[IDS.chain1].rev === 5 && recovered.maps[IDS.chain1].title === '手工标题'
      && recovered.maps[IDS.chain1].prev?.rev === 4 && recovered.maps[IDS.chain1].prev?.title === '手工标题')
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* E. map-save (title/doc/invalid input/409), undo/redo, atlas save resets */
/* ====================================================================== */
{
  const env = await setupReadyEnv()
  try {
    await generateMap(env, IDS.chain1, CHAIN1_GEN)
    const start = (await env.read()).bundle
    ok('save baseline: chain-one done rev 1, bundle rev 6', start.rev === 6 && start.maps[IDS.chain1].rev === 1
      && start.maps[IDS.chain1].status === 'done')
    const chainPath = join(env.libraryDir, '.pdfdesk', 'mindmaps', 'book-a', 'c01', 'bundle.json')
    const chainDocAt1 = clone(start.maps[IDS.chain1].doc)

    // Title-only save: doc is pushed into prev, map.rev/bundle.rev bump.
    const titleSave = await env.post('/math-figure/map-save', { mapId: IDS.chain1, baseRev: 1, title: '我的商域逻辑链' })
    ok('title-only save: 200 {rev, mapRev}, map.rev+1, bundle.rev+1, title updated',
      titleSave.status === 200 && titleSave.json?.ok === true && titleSave.json.rev === 7 && titleSave.json.mapRev === 2,
      { status: titleSave.status, json: titleSave.json })
    const afterTitle = (await env.read()).bundle
    const tmap = afterTitle.maps[IDS.chain1]
    ok('title save keeps the doc, puts the old doc into prev, and bumps revs',
      tmap.title === '我的商域逻辑链' && JSON.stringify(tmap.doc) === JSON.stringify(chainDocAt1)
      && tmap.prev?.rev === 1 && tmap.prev?.title === '商域的存在与最小性'
      && JSON.stringify(tmap.prev?.doc) === JSON.stringify(chainDocAt1)
      && tmap.rev === 2 && afterTitle.rev === 7,
      { map: tmap })
    ok('title save leaves the atlas, other maps and layers untouched',
      JSON.stringify(afterTitle.maps['m-atlas']) === JSON.stringify(start.maps['m-atlas'])
      && JSON.stringify(afterTitle.layers) === JSON.stringify(start.layers)
      && JSON.stringify(afterTitle.maps[IDS.inner]) === JSON.stringify(start.maps[IDS.inner]))

    // Advanced JSON: stored-stage doc edit.
    const editedDoc = clone(chainDocAt1)
    editedDoc.nodes[0].label = '手工修订：为什么商域最小？'
    editedDoc.nodes[0].summary = '手工写入的概括'
    const docSave = await env.post('/math-figure/map-save', { mapId: IDS.chain1, baseRev: 2, doc: editedDoc })
    ok('doc save: 200, map.rev 3, doc replaced via applyDocRev, prev = title-save doc/rev 2',
      docSave.status === 200 && docSave.json?.mapRev === 3 && docSave.json.rev === 8)
    const afterDoc = (await env.read()).bundle
    const dmap = afterDoc.maps[IDS.chain1]
    ok('doc save persists the stored-stage doc and keeps the previous version in prev',
      dmap.doc.nodes[0].label === '手工修订：为什么商域最小？' && dmap.doc.nodes[0].summary === '手工写入的概括'
      && dmap.title === '我的商域逻辑链'
      && dmap.prev?.rev === 2 && dmap.prev?.title === '我的商域逻辑链'
      && dmap.prev?.doc.nodes[0].label === '为什么商域最小？'
      && dmap.rev === 3 && afterDoc.rev === 8)

    // Illegal input must never touch the bundle bytes.
    const bytesAt3 = await readFile(chainPath)
    const badDocs = [
      ['empty nodes', { nodes: [], edges: [] }],
      ['unknown top-level field', { ...clone(editedDoc), extra: 1 }],
      ['empty label', { nodes: [{ id: 'q1', label: '   ', role: 'normal' }], edges: [] }],
      ['dangling mapRef', { nodes: [{ id: 'q1', label: '合法标签', role: 'normal', entry: true, mapRef: 'm-deadbeef00' }], edges: [] }],
    ]
    for (const [name, badDoc] of badDocs) {
      const res = await env.post('/math-figure/map-save', { mapId: IDS.chain1, baseRev: 3, doc: badDoc })
      ok(`illegal doc (${name}) → 400 with errors; bundle bytes unchanged`,
        res.status === 400 && res.json?.ok === false && Array.isArray(res.json.errors) && res.json.errors.length > 0
        && Buffer.compare(bytesAt3, await readFile(chainPath)) === 0,
        { status: res.status, json: res.json })
    }
    const badJson = await env.call({ method: 'POST', path: '/math-figure/map-save', body: '{bad json' })
    ok('illegal JSON body → 400 invalid-body; old bundle unchanged', badJson.status === 400
      && badJson.json?.ok === false && badJson.json.code === 'invalid-body'
      && Buffer.compare(bytesAt3, await readFile(chainPath)) === 0)
    const unknownField = await env.post('/math-figure/map-save', { mapId: IDS.chain1, baseRev: 3, title: 'x', bogus: 1 })
    ok('unknown body field → 400 invalid-body with errors[{path:bogus}]; bundle unchanged',
      unknownField.status === 400 && unknownField.json?.ok === false
      && unknownField.json.errors?.some(item => item.path === 'bogus' && item.code === 'unknown-field')
      && Buffer.compare(bytesAt3, await readFile(chainPath)) === 0,
      unknownField.json)
    const staleSave = await env.post('/math-figure/map-save', { mapId: IDS.chain1, baseRev: 2, title: '晚了' })
    ok('stale baseRev on save → 409 stale-revision {currentRev:3}; bundle unchanged',
      staleSave.status === 409 && staleSave.json?.ok === false && staleSave.json.code === 'stale-revision'
      && staleSave.json.currentRev === 3
      && Buffer.compare(bytesAt3, await readFile(chainPath)) === 0,
      staleSave.json)
    const missingBase = await env.post('/math-figure/map-save', { mapId: IDS.chain1, title: '没有 baseRev' })
    ok('save without baseRev is 400 invalid-base-rev', missingBase.status === 400
      && missingBase.json?.code === 'invalid-base-rev' && Buffer.compare(bytesAt3, await readFile(chainPath)) === 0)
    const unknownMapSave = await env.post('/math-figure/map-save', { mapId: 'm-deadbeef00', baseRev: 0, title: 'x' })
    ok('save on an unknown map → 404 unknown-map', unknownMapSave.status === 404 && unknownMapSave.json?.code === 'unknown-map')
    const emptyUpdate = await env.post('/math-figure/map-save', { mapId: IDS.chain1, baseRev: 3 })
    ok('save with no title/summary/doc → 400 empty-update', emptyUpdate.status === 400
      && emptyUpdate.json?.code === 'empty-update' && Buffer.compare(bytesAt3, await readFile(chainPath)) === 0)
    const stubTitle = await env.post('/math-figure/map-save', { mapId: IDS.chain2, baseRev: 0, title: '给未生成图起名' })
    ok('title save on an ungenerated map is 409 no-doc (nothing written)', stubTitle.status === 409
      && stubTitle.json?.code === 'no-doc' && Buffer.compare(bytesAt3, await readFile(chainPath)) === 0)

    // Undo / redo.
    const undo1 = await env.post('/math-figure/map-undo', { mapId: IDS.chain1, baseRev: 3 })
    ok('undo #1: 200, map.rev 4, doc/title revert to prev, prev becomes the newer doc',
      undo1.status === 200 && undo1.json?.mapRev === 4 && undo1.json.rev === 9)
    const afterUndo1 = (await env.read()).bundle
    const u1 = afterUndo1.maps[IDS.chain1]
    ok('undo #1 restores the rev-2 doc and title, and keeps the replaced rev-3 doc in prev',
      u1.title === '我的商域逻辑链' && u1.doc.nodes[0].label === '为什么商域最小？'
      && u1.prev?.rev === 3 && u1.prev?.title === '我的商域逻辑链'
      && u1.prev?.doc.nodes[0].label === '手工修订：为什么商域最小？'
      && u1.rev === 4 && u1.status === 'done')
    const undo2 = await env.post('/math-figure/map-undo', { mapId: IDS.chain1, baseRev: 4 })
    ok('undo #2 is a redo: 200, map.rev 5, the saved doc is current again',
      undo2.status === 200 && undo2.json?.mapRev === 5 && undo2.json.rev === 10)
    const afterUndo2 = (await env.read()).bundle
    ok('undo #2 returns to the saved doc/title and puts the older doc back into prev',
      afterUndo2.maps[IDS.chain1].doc.nodes[0].label === '手工修订：为什么商域最小？'
      && afterUndo2.maps[IDS.chain1].prev?.rev === 4
      && afterUndo2.maps[IDS.chain1].prev?.doc.nodes[0].label === '为什么商域最小？')
    const undoStale = await env.post('/math-figure/map-undo', { mapId: IDS.chain1, baseRev: 4 })
    ok('undo with a stale baseRev → 409 stale-revision currentRev 5',
      undoStale.status === 409 && undoStale.json?.code === 'stale-revision' && undoStale.json.currentRev === 5)
    const undoNothing = await env.post('/math-figure/map-undo', { mapId: IDS.chain2, baseRev: 0 })
    ok('undo with no prev → 409 nothing-to-undo; bundle unchanged',
      undoNothing.status === 409 && undoNothing.json?.ok === false && undoNothing.json.code === 'nothing-to-undo'
      && (await env.read()).bundle.rev === 10 && (await env.read()).bundle.maps[IDS.chain2].status === 'none',
      undoNothing.json)
    const undoUnknown = await env.post('/math-figure/map-undo', { mapId: 'm-deadbeef00', baseRev: 0 })
    ok('undo on an unknown map → 404 unknown-map', undoUnknown.status === 404 && undoUnknown.json?.code === 'unknown-map')
    const undoNoBase = await env.post('/math-figure/map-undo', { mapId: IDS.chain1 })
    ok('undo without baseRev → 400 invalid-base-rev', undoNoBase.status === 400 && undoNoBase.json?.code === 'invalid-base-rev')

    // Atlas title-only save must NOT reset layers; an atlas doc change must.
    const beforeAtlasTitle = (await env.read()).bundle
    const atlasRev0 = beforeAtlasTitle.maps['m-atlas'].rev
    const atlasTitleSave = await env.post('/math-figure/map-save', { mapId: 'm-atlas', baseRev: atlasRev0, title: '本章总览' })
    ok('atlas title-only save: 200 and layers stay done (no reset, no layer job)',
      atlasTitleSave.status === 200 && atlasTitleSave.json?.mapRev === atlasRev0 + 1
      && env.llm.pending.length === 0)
    const afterAtlasTitle = (await env.read()).bundle
    ok('atlas title-only save keeps layers done and does not reset items',
      afterAtlasTitle.maps['m-atlas'].title === '本章总览'
      && afterAtlasTitle.layers.examples.status === 'done' && afterAtlasTitle.layers.examples.items.length === 2
      && afterAtlasTitle.layers.exercises.status === 'done')
    const atlasUndo = await env.post('/math-figure/map-undo', { mapId: 'm-atlas', baseRev: atlasRev0 + 1 })
    ok('undo of the atlas title edit restores the old title and still keeps layers',
      atlasUndo.status === 200 && (await env.read()).bundle.maps['m-atlas'].title === '本章思维导图'
      && (await env.read()).bundle.layers.examples.status === 'done')
    const atlasRevBeforeDoc = (await env.read()).bundle.maps['m-atlas'].rev
    const atlasDocEdited = clone((await env.read()).bundle.maps['m-atlas'].doc)
    atlasDocEdited.nodes[0].label = '整环为何能嵌入域？（手工改）'
    const atlasDocSave = await env.post('/math-figure/map-save', { mapId: 'm-atlas', baseRev: atlasRevBeforeDoc, doc: atlasDocEdited })
    ok('atlas doc change via save: 200, layers reset to none/[] and no auto layer job is started',
      atlasDocSave.status === 200 && atlasDocSave.json?.mapRev === atlasRevBeforeDoc + 1
      && (await env.read()).bundle.layers.examples.status === 'none'
      && (await env.read()).bundle.layers.exercises.status === 'none'
      && (await env.read()).bundle.layers.examples.items.length === 0
      && (await env.read()).bundle.maps['m-atlas'].doc.nodes[0].label === '整环为何能嵌入域？（手工改）'
      && env.llm.pending.length === 0 && env.llm.calls.length === 3,
      { layers: (await env.read()).bundle.layers, calls: env.llm.calls.length, pending: env.llm.pending.length })
    const layerStart = await env.post('/math-figure/map-layer', { layer: 'examples', action: 'generate' })
    ok('after the atlas save reset, map-layer generate is accepted (202)', layerStart.status === 202
      && layerStart.json?.accepted === true && layerStart.json.layer === 'examples')
    await env.waitPending(1, 'manual layer call')
    env.llm.respond(JSON.stringify(layerRawFor()))
    await env.waitState(s => s.layers.examples.status === 'done' && s.layers.exercises.status === 'done', 'manual layers done')
    const afterManualLayer = (await env.read()).bundle
    ok('manual map-layer success fills both layers with fresh sourceHash and 4 items',
      afterManualLayer.layers.examples.status === 'done' && afterManualLayer.layers.examples.items.length === 2
      && afterManualLayer.layers.exercises.items.length === 2
      && afterManualLayer.layers.examples.sourceHash === P.sourceHashOf(env.source))
    const layerCached = await env.post('/math-figure/map-layer', { layer: 'exercises', action: 'generate' })
    ok('map-layer generate when layers are done+fresh → 200 cached, no model call',
      layerCached.status === 200 && layerCached.json?.cached === true && layerCached.json.status === 'done'
      && env.llm.calls.length === 4 && env.llm.pending.length === 0)
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* F. map-delete: one map (orphan children, detached entry) or bundle      */
/* ====================================================================== */
{
  const env = await setupReadyEnv()
  try {
    await generateMap(env, IDS.chain1, CHAIN1_GEN)
    await generateMap(env, IDS.chain2, CHAIN_PLAIN.chain2)
    const before = (await env.read()).bundle
    ok('delete baseline: chain-one + chain-two done, inner stub minted', before.rev === 8
      && before.maps[IDS.inner]?.status === 'none' && before.maps[IDS.chain2].status === 'done')

    const atlasDel = await env.post('/math-figure/map-delete', { mapId: 'm-atlas' })
    ok('deleting the atlas alone is refused (400 cannot-remove-atlas) and writes nothing',
      atlasDel.status === 400 && atlasDel.json?.ok === false && atlasDel.json.code === 'cannot-remove-atlas'
      && (await env.read()).bundle.rev === before.rev)
    const unknownDel = await env.post('/math-figure/map-delete', { mapId: 'm-deadbeef00' })
    ok('deleting an unknown map → 404 unknown-map', unknownDel.status === 404 && unknownDel.json?.code === 'unknown-map')
    const badBundleFlag = await env.post('/math-figure/map-delete', { bundle: 'yes' })
    ok('bundle flag must be boolean (400 invalid-body)', badBundleFlag.status === 400 && badBundleFlag.json?.code === 'invalid-body')

    const delChain1 = await env.post('/math-figure/map-delete', { mapId: IDS.chain1 })
    ok('delete chain-one: 200 {ok, rev}, bundle.rev+1', delChain1.status === 200 && delChain1.json?.ok === true
      && delChain1.json.rev === before.rev + 1)
    const afterDel = (await env.read()).bundle
    ok('delete removes only the target map; the entry node in the atlas is detached (no entry/mapRef/mapKey)',
      afterDel.maps[IDS.chain1] === undefined && afterDel.maps[IDS.chain2] !== undefined
      && afterDel.maps[IDS.inner] !== undefined
      && afterDel.maps['m-atlas'].doc.nodes[1].entry === undefined
      && afterDel.maps['m-atlas'].doc.nodes[1].mapRef === undefined
      && afterDel.maps['m-atlas'].doc.nodes[1].mapKey === undefined
      && afterDel.maps['m-atlas'].doc.nodes[1].id === 'n2'
      && afterDel.maps['m-atlas'].doc.nodes.length === 5,
      { atlasNodes: afterDel.maps['m-atlas'].doc.nodes })
    ok('the orphaned child map is kept (orphan:true), atlas rev bumped by removeMap, layers untouched',
      afterDel.maps[IDS.inner].orphan === true
      && afterDel.maps['m-atlas'].rev === before.maps['m-atlas'].rev + 1
      && JSON.stringify(afterDel.layers) === JSON.stringify(before.layers)
      && JSON.stringify(afterDel.maps[IDS.chain2]) === JSON.stringify(before.maps[IDS.chain2])
      && JSON.stringify(delChain1.json.orphaned) === JSON.stringify([IDS.inner]),
      { inner: afterDel.maps[IDS.inner], orphaned: delChain1.json.orphaned })

    const stateAfterDel = (await env.state()).json
    ok('map-state after delete: target gone, orphan flag visible, rev consistent',
      stateAfterDel.maps[IDS.chain1] === undefined && stateAfterDel.maps[IDS.inner].orphan === true
      && stateAfterDel.rev === afterDel.rev && stateAfterDel.jobs.length === 0)
    const viewAfterDel = await env.view({ mapId: IDS.chain1 })
    ok('map-view after delete: fallback to atlas, no fragment for the removed map, orphan in state/search title',
      viewAfterDel.json?.initialMapId === 'm-atlas'
      && viewAfterDel.json.fragments[IDS.chain1] === undefined
      && viewAfterDel.json.fragments[IDS.inner] !== undefined
      && viewAfterDel.json.state[IDS.inner].orphan === true
      && viewAfterDel.json.searchIndex.some(e => e.mapId === IDS.inner && e.kind === 'title')
      && viewAfterDel.json.searchIndex.some(e => e.mapId === IDS.inner && e.kind === 'node') === false,
      { state: viewAfterDel.json?.state, initial: viewAfterDel.json?.initialMapId })

    const delBundle = await env.post('/math-figure/map-delete', { bundle: true })
    ok('delete bundle:true → 200 {ok, rev:0}, file removed', delBundle.status === 200 && delBundle.json?.ok === true
      && delBundle.json.rev === 0 && delBundle.json.deleted === true && (await env.read()).status === 'missing')
    const stateGone = (await env.state()).json
    ok('map-state after bundle delete: exists false, only the empty atlas stub, layers none, no jobs',
      stateGone.exists === false && Object.keys(stateGone.maps).length === 1
      && stateGone.maps['m-atlas'].status === 'none' && stateGone.maps['m-atlas'].rev === 0
      && stateGone.layers.examples.status === 'none' && stateGone.jobs.length === 0)
    const delAgain = await env.post('/math-figure/map-delete', { bundle: true })
    ok('delete bundle is idempotent (200, deleted:false)', delAgain.status === 200 && delAgain.json?.ok === true
      && delAgain.json.deleted === false)
    const delMissing = await env.post('/math-figure/map-delete', { mapId: IDS.chain2 })
    ok('delete single map when no bundle exists → 404 unknown-map', delMissing.status === 404
      && delMissing.json?.code === 'unknown-map')
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* G1. cancellation: delete aborts and the late completion never writes back */
/* ====================================================================== */
{
  const env = await setupReadyEnv()
  try {
    const start1 = await env.post('/math-figure/map-generate', { mapId: IDS.chain1, mode: 'new' })
    ok('delete-cancel baseline: chain-one job pending (202)', start1.status === 202)
    await env.waitPending(1, 'chain-one job pending')
    const pendingEntry = env.llm.pending[0]
    const del = await env.post('/math-figure/map-delete', { mapId: IDS.chain1 })
    ok('deleting the map while its job is pending: 200 and the signal aborts the pending model call',
      del.status === 200 && del.json?.ok === true)
    await waitFor(() => env.llm.pending.length === 0, 'aborted model call removed')
    ok('the job signal is aborted on delete', pendingEntry.options.signal.aborted === true)
    await wait(40)
    const after = (await env.read()).bundle
    ok('late completion after delete does NOT resurrect the map or write any doc (rev stays at the delete rev)',
      after.maps[IDS.chain1] === undefined && after.rev === del.json.rev
      && after.maps['m-atlas'].doc.nodes[1].entry === undefined
      && !JSON.stringify(after).includes('为什么商域最小'),
      { rev: after.rev, deleteRev: del.json.rev })
    const st = (await env.state()).json
    ok('after delete-cancel: no running job, no generating placeholder left', st.jobs.length === 0
      && Object.values(st.maps).every(map => map.status !== 'generating'))

    // Whole-bundle delete cancels the running atlas job too.
    const start2 = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new', force: true })
    ok('atlas regeneration pending before bundle delete', start2.status === 202)
    await env.waitPending(1, 'atlas job pending')
    const delBundle = await env.post('/math-figure/map-delete', { bundle: true })
    ok('bundle delete returns 200 and aborts the atlas call', delBundle.status === 200 && delBundle.json?.deleted === true)
    await waitFor(() => env.llm.pending.length === 0, 'aborted atlas call removed')
    await wait(40)
    ok('bundle delete wins: no bundle file was recreated by the aborted job', (await env.read()).status === 'missing')
    const stGone = (await env.state()).json
    ok('state after bundle delete-cancel: exists false, atlas stub none, no jobs',
      stGone.exists === false && stGone.maps['m-atlas'].status === 'none' && stGone.jobs.length === 0)

    // A fresh start after deletion works and has no stale chain from the old job.
    env.llm.queue(JSON.stringify(ATLAS_GEN))
    const fresh = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new' })
    ok('a new atlas job can start after the bundle was deleted', fresh.status === 202)
    await env.waitState(s => s.maps['m-atlas']?.status === 'done', 'fresh atlas done')
    await env.waitPending(1, 'fresh auto layer call')
    env.llm.respond(JSON.stringify(layerRawFor()))
    await env.waitState(s => s.layers.examples.status === 'done', 'fresh layers done')
    const freshBundle = (await env.read()).bundle
    ok('fresh bundle after delete has only the new atlas + minted stubs (deleted chain doc not resurrected)',
      freshBundle.maps['m-atlas'].doc.nodes[0].label === '整环为何能嵌入域？'
      && freshBundle.maps[IDS.chain1].status === 'none' && freshBundle.maps[IDS.chain1].doc === undefined
      && Object.keys(freshBundle.maps).length === 5)
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* G2. provider ignores signal: identity/tombstone checks still prevent writes */
/* ====================================================================== */
{
  const env = await setupReadyEnv({ llm: createManualLlm({ ignoreAbort: true }) })
  try {
    // Delete one map while its (non-abortable) job is pending.
    const start1 = await env.post('/math-figure/map-generate', { mapId: IDS.chain1, mode: 'new' })
    ok('ignore-abort baseline: chain-one job pending', start1.status === 202)
    await env.waitPending(1, 'chain-one pending (ignore abort)')
    const del1 = await env.post('/math-figure/map-delete', { mapId: IDS.chain1 })
    ok('delete while the provider ignores signal still removes the map', del1.status === 200)
    ok('pending model call is still pending (no abort support in this fake)', env.llm.pending.length === 1)
    env.llm.respond(JSON.stringify(CHAIN1_GEN))
    await wait(60)
    ok('late non-abortable completion writes nothing: map absent, bundle rev unchanged, no pending call left',
      env.llm.pending.length === 0
      && (await env.read()).bundle.maps[IDS.chain1] === undefined
      && (await env.read()).bundle.rev === del1.json.rev)

    // Delete the whole bundle, start a new atlas job, then let the old job finish first.
    const start2 = await env.post('/math-figure/map-generate', { mapId: IDS.chain2, mode: 'new' })
    await env.waitPending(1, 'chain-two pending (ignore abort)')
    const delBundle = await env.post('/math-figure/map-delete', { bundle: true })
    ok('bundle delete with a non-abortable pending job: 200, pending call still held', delBundle.status === 200
      && env.llm.pending.length === 1)
    const startAtlas = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new' })
    ok('a new atlas job starts while the old deleted job is still pending', startAtlas.status === 202
      && env.llm.pending.length === 2)
    // Old job completes first: its identity check (activeJobs.get(key) === job) fails.
    env.llm.respond(JSON.stringify(CHAIN_PLAIN.chain2))
    await wait(60)
    const mid = await env.read()
    ok('old deleted job cannot write into the new bundle: atlas still generating, chain-two absent, no chain doc',
      mid.status === 'ok' && mid.bundle.maps['m-atlas'].status === 'generating'
      && mid.bundle.maps[IDS.chain2] === undefined && !JSON.stringify(mid.bundle).includes('唯一分解为何成立')
      && env.llm.pending.length === 1,
      { status: mid.status, maps: mid.status === 'ok' ? Object.keys(mid.bundle.maps) : null })
    // New job completes.
    env.llm.respond(JSON.stringify(ATLAS_GEN))
    await env.waitState(s => s.maps['m-atlas']?.status === 'done', 'new atlas done (ignore abort)')
    await env.waitPending(1, 'auto layer call after ignore-abort recovery')
    env.llm.respond(JSON.stringify(layerRawFor()))
    await env.waitState(s => s.layers.examples.status === 'done', 'layers done after ignore-abort recovery')
    const finalBundle = (await env.read()).bundle
    ok('new atlas job completed normally; chain-two is a fresh none stub, not the old job\'s doc',
      finalBundle.maps['m-atlas'].status === 'done' && finalBundle.maps[IDS.chain2].status === 'none'
      && finalBundle.maps[IDS.chain2].doc === undefined
      && finalBundle.layers.examples.status === 'done' && env.llm.pending.length === 0)
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* G3. same-map dedupe, parallel maps, global job cap (layers count too)   */
/* ====================================================================== */
{
  const env = await setupReadyEnv()
  try {
    ok('cap constant is 3', MINDMAP_MAX_JOBS === 3)
    const callsAtStart = env.llm.calls.length
    const c1 = await env.post('/math-figure/map-generate', { mapId: IDS.chain1, mode: 'new' })
    const c2 = await env.post('/math-figure/map-generate', { mapId: IDS.chain2, mode: 'new' })
    const c3 = await env.post('/math-figure/map-generate', { mapId: IDS.chain3, mode: 'new' })
    ok('three different maps can run in parallel (three 202s, three pending calls)',
      c1.status === 202 && c2.status === 202 && c3.status === 202
      && env.llm.calls.length === callsAtStart + 3 && env.llm.pending.length === 3)
    const c4 = await env.post('/math-figure/map-generate', { mapId: IDS.chain4, mode: 'new' })
    ok('the fourth concurrent map is rejected with 429 too-many-jobs and gets no placeholder',
      c4.status === 429 && c4.json?.ok === false && c4.json.code === 'too-many-jobs'
      && env.llm.calls.length === callsAtStart + 3
      && (await env.state()).json.maps[IDS.chain4].status === 'none'
      && env.service.activeJobCount() === 3,
      { status: c4.status, json: c4.json })
    const dedupe1 = await env.post('/math-figure/map-generate', { mapId: IDS.chain1, mode: 'new' })
    const dedupe2 = await env.post('/math-figure/map-generate', { mapId: IDS.chain2, mode: 'revise', instruction: '并行里重复点修订' })
    ok('duplicate requests for a running map dedupe onto the same job (new and revise share the lock)',
      dedupe1.status === 200 && dedupe1.json?.dedup === true && dedupe1.json.jobId === c1.json.jobId
      && dedupe2.status === 200 && dedupe2.json?.dedup === true && dedupe2.json.jobId === c2.json.jobId
      && dedupe2.json.status === 'generating'
      && env.llm.calls.length === callsAtStart + 3 && env.llm.pending.length === 3,
      { d1: dedupe1.json, d2: dedupe2.json })
    const layerBlocked = await env.post('/math-figure/map-layer', { layer: 'examples', action: 'retry' })
    ok('a layer job also counts toward the global cap (429 while three map jobs run)',
      layerBlocked.status === 429 && layerBlocked.json?.code === 'too-many-jobs')
    const stDuring = (await env.state()).json
    ok('map-state jobs lists all three running maps (sorted)',
      JSON.stringify(stDuring.jobs) === JSON.stringify([
        { mapId: IDS.chain1, phase: 'running' }, { mapId: IDS.chain2, phase: 'running' }, { mapId: IDS.chain3, phase: 'running' },
      ]),
      stDuring.jobs)

    // Finish chain-one first → the cap frees one slot for chain-four.
    env.llm.respond(JSON.stringify(CHAIN1_GEN))
    await env.waitState(s => s.maps[IDS.chain1]?.status === 'done', 'chain-one done')
    await waitFor(() => env.service.activeJobCount() === 2, 'active count back to 2')
    const c4retry = await env.post('/math-figure/map-generate', { mapId: IDS.chain4, mode: 'new' })
    ok('once one job finishes, chain-four is accepted (202)', c4retry.status === 202 && env.llm.pending.length === 3)
    const layerBlocked2 = await env.post('/math-figure/map-layer', { layer: 'exercises', action: 'retry' })
    ok('cap still blocks a forced layer retry while chain-two/three/four run', layerBlocked2.status === 429
      && layerBlocked2.json?.code === 'too-many-jobs' && env.llm.pending.length === 3)
    // Pending FIFO = chain2, chain3, chain4.
    env.llm.respond(JSON.stringify(CHAIN_PLAIN.chain2))
    env.llm.respond(JSON.stringify(CHAIN_PLAIN.chain3))
    env.llm.respond(JSON.stringify(CHAIN_PLAIN.chain4))
    await env.waitState(s => [IDS.chain2, IDS.chain3, IDS.chain4].every(id => s.maps[id]?.status === 'done'), 'all chains done')
    const allDone = (await env.read()).bundle
    ok('each parallel job wrote its own map doc and left the atlas/layers untouched',
      allDone.maps[IDS.chain1].doc.nodes[0].label === '为什么商域最小？'
      && allDone.maps[IDS.chain2].doc.nodes[0].label === '唯一分解为何成立'
      && allDone.maps[IDS.chain3].doc.nodes[0].label === '欧氏环比主理想整环强在哪'
      && allDone.maps[IDS.chain4].doc.nodes[0].label === '高斯整数环为何是欧氏环'
      && allDone.maps['m-atlas'].doc.nodes[0].label === '整环为何能嵌入域？'
      && allDone.layers.examples.status === 'done'
      && allDone.maps[IDS.chain1].doc.nodes[2].mapRef === IDS.inner,
      { labels: [IDS.chain1, IDS.chain2, IDS.chain3, IDS.chain4].map(id => allDone.maps[id]?.doc?.nodes?.[0]?.label) })
    const stEnd = (await env.state()).json
    ok('at the end: no running jobs, only chain-one has a child stub (inner) and no map is stuck generating',
      stEnd.jobs.length === 0 && env.service.activeJobCount() === 0
      && Object.values(stEnd.maps).every(map => map.status !== 'generating')
      && stEnd.maps[IDS.inner] !== undefined && stEnd.maps[IDS.inner].status === 'none')
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* G4. restart: persisted generating → interrupted failed, retryable, no auto generation */
/* ====================================================================== */
{
  // (a) Fresh bundle left with a generating atlas and no live job.
  const env = await createEnv()
  try {
    const seed = S.createEmptyBundle('book-a', 'c01', P.sourceHashOf(env.source), { now: 1000 })
    const placeholder = {
      ...seed,
      rev: 1,
      updatedAt: 1001,
      maps: { 'm-atlas': { ...seed.maps['m-atlas'], status: 'generating', updatedAt: 1001 } },
    }
    await ST.writeBundle(env.libraryDir, 'book-a', 'c01', placeholder)
    const svc2 = env.newService()
    const st = await env.state({}, svc2)
    ok('restart with a persisted generating atlas: map-state reports failed/interrupted (not generating), hasDoc false',
      st.status === 200 && st.json?.exists === true && st.json.rev === 2
      && st.json.maps['m-atlas'].status === 'failed' && st.json.maps['m-atlas'].hasDoc === false
      && st.json.maps['m-atlas'].error.includes('中断') && st.json.maps['m-atlas'].error.includes('重试')
      && st.json.jobs.length === 0,
      { status: st.status, json: st.json })
    ok('restart normalization is durable on disk (status failed, rev bumped) and does not auto-generate',
      (await env.read()).bundle.maps['m-atlas'].status === 'failed'
      && (await env.read()).bundle.rev === 2 && env.llm.calls.length === 0)
    env.llm.queue(JSON.stringify(ATLAS_GEN))
    const retry = await call(svc2, { method: 'POST', path: '/math-figure/map-generate', body: { book: 'book-a', code: 'c01', mapId: 'm-atlas', mode: 'retry' } })
    ok('interrupted failed atlas can be retried after restart (202)', retry.status === 202 && retry.json?.accepted === true)
    await env.waitState(s => s.maps['m-atlas']?.status === 'done', 'retried atlas done', svc2)
    await waitFor(() => env.llm.pending.length === 1, 'auto layer after retry')
    env.llm.respond(JSON.stringify(layerRawFor()))
    await env.waitState(s => s.layers.examples.status === 'done', 'retried layers done', svc2)
    ok('retry after restart completes the atlas and the auto layer job', (await env.read()).bundle.layers.examples.status === 'done'
      && (await env.read()).bundle.maps['m-atlas'].status === 'done')
  } finally {
    await env.cleanup()
  }
}
{
  // (b) A ready bundle left with generating atlas (with doc) + generating layers.
  const env = await setupReadyEnv()
  try {
    const ready = (await env.read()).bundle
    await ST.updateBundle(env.libraryDir, 'book-a', 'c01', (current) => ({
      ...current,
      rev: current.rev + 1,
      updatedAt: current.updatedAt + 1,
      maps: { ...current.maps, 'm-atlas': { ...current.maps['m-atlas'], status: 'generating', updatedAt: current.updatedAt + 1 } },
      layers: {
        examples: { ...current.layers.examples, status: 'generating', updatedAt: current.updatedAt + 1 },
        exercises: { ...current.layers.exercises, status: 'generating', updatedAt: current.updatedAt + 1 },
      },
    }))
    const callsBefore = env.llm.calls.length
    const svc2 = env.newService()
    const st = await env.state({}, svc2)
    const atlas = st.json?.maps?.['m-atlas'] ?? {}
    ok('restart with generating atlas+layers that have old content: both become failed/interrupted, old doc/items kept',
      st.status === 200 && atlas.status === 'failed' && atlas.hasDoc === true && atlas.hasPrev === false
      && atlas.error.includes('中断')
      && st.json.layers.examples.status === 'failed' && st.json.layers.examples.error.includes('中断')
      && st.json.layers.examples.itemCount === 2 && st.json.layers.exercises.status === 'failed'
      && st.json.jobs.length === 0,
      { atlas, layers: st.json?.layers })
    ok('restart normalization does not call the model and is persisted (rev bumped by the repair)',
      env.llm.calls.length === callsBefore && (await env.read()).bundle.rev === ready.rev + 2
      && (await env.read()).bundle.maps['m-atlas'].status === 'failed')
    env.llm.queue(JSON.stringify(ATLAS_GEN))
    const retry = await call(svc2, { method: 'POST', path: '/math-figure/map-generate', body: { book: 'book-a', code: 'c01', mapId: 'm-atlas', mode: 'retry' } })
    ok('interrupted atlas (with old doc) accepts retry after restart (202)', retry.status === 202)
    await env.waitState(s => s.maps['m-atlas']?.status === 'done', 'atlas retry done', svc2)
    await waitFor(() => env.llm.pending.length === 1, 'auto layer call after retry')
    const duringLayer = (await env.read()).bundle
    ok('after the retried atlas succeeds the failed layers are automatically regenerated once (generating, old items kept)',
      duringLayer.layers.examples.status === 'generating' && duringLayer.layers.exercises.status === 'generating'
      && duringLayer.maps['m-atlas'].status === 'done' && duringLayer.maps['m-atlas'].prev?.rev === 1)
    env.llm.respond(JSON.stringify(layerRawFor()))
    await env.waitState(s => s.layers.examples.status === 'done', 'layer retry done', svc2)
    const finalState = (await env.state({}, svc2)).json
    ok('after restart+retry everything is done: layers done, atlas done with prev, no jobs',
      finalState.maps['m-atlas'].status === 'done' && finalState.maps['m-atlas'].hasPrev === true
      && finalState.layers.examples.status === 'done' && finalState.layers.exercises.status === 'done'
      && finalState.jobs.length === 0
      && finalState.rev === (await env.read()).bundle.rev)
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* H. layers: failure doesn't block the map; retry; atlas changes cancel/reset */
/* ====================================================================== */
{
  const env = await createEnv()
  try {
    env.llm.queue(JSON.stringify(ATLAS_GEN))
    const started = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new' })
    ok('layer-failure baseline: atlas generation accepted', started.status === 202)
    await env.waitState(s => s.maps['m-atlas']?.status === 'done', 'atlas done')
    await env.waitPending(1, 'auto layer call')
    env.llm.respond(JSON.stringify(layerRawMissing()))
    const failed = await env.waitState(s => s.layers.examples.status === 'failed', 'layers failed')
    const afterFail = (await env.read()).bundle
    ok('invalid layer output fails both layers with a bounded validation error, keeps the atlas, leaves no items',
      failed.layers.examples.status === 'failed' && failed.layers.exercises.status === 'failed'
      && failed.layers.examples.error.length > 0 && failed.layers.examples.error.length <= 800
      && failed.layers.exercises.error.length > 0
      && /未通过校验|覆盖|缺少|遗漏|address/u.test(failed.layers.examples.error)
      && afterFail.layers.examples.items.length === 0 && afterFail.layers.exercises.items.length === 0
      && afterFail.maps['m-atlas'].status === 'done' && afterFail.maps['m-atlas'].doc.nodes.length === 5
      && afterFail.rev === 4 && failed.jobs.length === 0,
      { layers: failed.layers, rev: afterFail.rev, error: failed.layers.examples.error })

    const retry = await env.post('/math-figure/map-layer', { layer: 'examples', action: 'retry' })
    ok('map-layer retry after failure is accepted (202) and clears the error when generating',
      retry.status === 202 && retry.json?.accepted === true && retry.json.layer === 'examples'
      && retry.json.status === 'generating')
    await env.waitPending(1, 'layer retry call')
    const duringRetry = (await env.read()).bundle
    ok('layer retry placeholder: both layers generating, error cleared, old (empty) items kept, atlas untouched',
      duringRetry.layers.examples.status === 'generating' && duringRetry.layers.exercises.status === 'generating'
      && duringRetry.layers.examples.error === undefined && duringRetry.layers.exercises.error === undefined
      && duringRetry.maps['m-atlas'].status === 'done' && duringRetry.rev === 5)
    env.llm.respond(JSON.stringify(layerRawFor()))
    await env.waitState(s => s.layers.examples.status === 'done' && s.layers.exercises.status === 'done', 'layer retry done')
    const afterRetry = (await env.read()).bundle
    ok('layer retry success: both layers done with 2+2 items and current sourceHash; atlas still rev 1',
      afterRetry.layers.examples.items.length === 2 && afterRetry.layers.exercises.items.length === 2
      && afterRetry.layers.examples.sourceHash === P.sourceHashOf(env.source)
      && afterRetry.maps['m-atlas'].rev === 1 && afterRetry.rev === 6
      && env.llm.pending.length === 0)

    // A model failure during a forced layer retry: error is redacted/bounded, old items survive, map stays done.
    const callsBeforeFail = env.llm.calls.length
    const forceRetry = await env.post('/math-figure/map-layer', { layer: 'exercises', action: 'retry' })
    ok('forced layer retry while done is accepted (202, not cached)', forceRetry.status === 202
      && forceRetry.json?.accepted === true && env.llm.calls.length === callsBeforeFail + 1)
    await env.waitPending(1, 'failing layer call')
    env.llm.fail(new Error('beam C:\\Users\\secret\\mindmap\\bundle.json sk-abcdefgh12345678'))
    const failed2 = await env.waitState(s => s.layers.examples.status === 'failed', 'layer model failure')
    const afterFail2 = (await env.read()).bundle
    const errText = failed2.layers.examples.error
    ok('layer model failure: both layers failed, error redacted (no path/token) and ≤800 chars, old items kept, atlas untouched',
      failed2.layers.exercises.status === 'failed' && errText.includes('模型调用失败')
      && !errText.includes('C:\\Users') && !errText.includes('secret') && !errText.includes('sk-abcdefgh')
      && errText.length <= 800
      && afterFail2.layers.examples.items.length === 2 && afterFail2.layers.exercises.items.length === 2
      && afterFail2.maps['m-atlas'].status === 'done' && afterFail2.maps['m-atlas'].rev === 1
      && failed2.jobs.length === 0 && afterFail2.rev === 8,
      { error: errText, rev: afterFail2.rev })
    const retry2 = await env.post('/math-figure/map-layer', { layer: 'examples', action: 'retry' })
    ok('layer can be retried again after a model failure', retry2.status === 202)
    await env.waitPending(1, 'second layer retry call')
    env.llm.respond(JSON.stringify(layerRawFor()))
    await env.waitState(s => s.layers.examples.status === 'done' && s.layers.exercises.status === 'done', 'second layer retry done')
    ok('second layer retry succeeds and restores done with 4 items', (await env.read()).bundle.layers.examples.items.length === 2
      && (await env.read()).bundle.layers.exercises.items.length === 2)
  } finally {
    await env.cleanup()
  }
}
{
  // Layer job in flight + atlas doc changed by a manual save: cancel, reset, manual retry.
  const env = await setupReadyEnv()
  try {
    const ready = (await env.read()).bundle
    const retry = await env.post('/math-figure/map-layer', { layer: 'exercises', action: 'retry' })
    ok('in-flight layer retry accepted before the atlas save', retry.status === 202)
    await env.waitPending(1, 'layer retry call')
    const pendingEntry = env.llm.pending[0]
    const editedAtlas = clone(ready.maps['m-atlas'].doc)
    editedAtlas.nodes[0].label = '整环为何能嵌入域？（手工改）'
    const save = await env.post('/math-figure/map-save', { mapId: 'm-atlas', baseRev: 1, doc: editedAtlas })
    ok('atlas doc save during a layer job: 200, map.rev 2, layer job aborted, layers reset to none/[]',
      save.status === 200 && save.json?.mapRev === 2 && pendingEntry.options.signal.aborted === true)
    await waitFor(() => env.llm.pending.length === 0, 'cancelled layer call removed')
    await wait(40)
    const afterSave = (await env.read()).bundle
    ok('the cancelled layer job never writes back; atlas save wins with layers none and no auto layer call',
      afterSave.layers.examples.status === 'none' && afterSave.layers.exercises.status === 'none'
      && afterSave.layers.examples.items.length === 0 && afterSave.layers.exercises.items.length === 0
      && afterSave.maps['m-atlas'].doc.nodes[0].label === '整环为何能嵌入域？（手工改）'
      && afterSave.maps['m-atlas'].rev === 2 && afterSave.rev === 6
      && env.llm.calls.length === 3 && env.llm.pending.length === 0,
      { layers: afterSave.layers, rev: afterSave.rev, calls: env.llm.calls.length })
    const manual = await env.post('/math-figure/map-layer', { layer: 'examples', action: 'generate' })
    ok('after the atlas save reset, a manual layer generate is accepted (202)', manual.status === 202)
    await env.waitPending(1, 'manual layer call')
    env.llm.respond(JSON.stringify(layerRawFor()))
    await env.waitState(s => s.layers.examples.status === 'done' && s.layers.exercises.status === 'done', 'manual layer done')

    // Atlas revise: layers are reset and an auto layer job is enqueued once.
    const beforeRevise = (await env.read()).bundle
    const atlasRev = beforeRevise.maps['m-atlas'].rev
    const revise = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'revise', instruction: '润色节点表述', baseRev: atlasRev })
    ok('atlas revise accepted (202)', revise.status === 202 && revise.json?.accepted === true)
    await env.waitPending(1, 'atlas revise call')
    env.llm.respond(JSON.stringify(atlasRevised()))
    await env.waitState(s => s.maps['m-atlas']?.status === 'done' && s.maps['m-atlas']?.rev === atlasRev + 1, 'atlas revise done')
    await env.waitPending(1, 'auto layer call after atlas revise')
    const afterRevise = (await env.read()).bundle
    ok('atlas revise success resets layers, then auto-enqueues exactly one layer job (generating, old items dropped)',
      afterRevise.maps['m-atlas'].doc.nodes[2].label === '唯一分解与理想（修订）'
      && afterRevise.maps['m-atlas'].prev?.rev === atlasRev
      && afterRevise.maps['m-atlas'].prev?.doc.nodes[2].label === '唯一分解与理想'
      && afterRevise.layers.examples.status === 'generating' && afterRevise.layers.exercises.status === 'generating'
      && afterRevise.layers.examples.items.length === 0
      && env.llm.pending.length === 1,
      { map: afterRevise.maps['m-atlas'], layers: afterRevise.layers })
    env.llm.respond(JSON.stringify(layerRawFor()))
    await env.waitState(s => s.layers.examples.status === 'done' && s.layers.exercises.status === 'done', 'auto layers after revise done')
    const afterReviseLayers = (await env.read()).bundle
    ok('auto layer after atlas revise completes with 2+2 items and fresh sourceHash',
      afterReviseLayers.layers.examples.items.length === 2 && afterReviseLayers.layers.exercises.items.length === 2
      && afterReviseLayers.layers.examples.sourceHash === P.sourceHashOf(env.source)
      && afterReviseLayers.maps['m-atlas'].status === 'done' && env.llm.pending.length === 0)

    // Undo of the atlas revise: doc goes back, layers reset, no auto job.
    const callsBeforeUndo = env.llm.calls.length
    const atlasRevNow = afterReviseLayers.maps['m-atlas'].rev
    const undo = await env.post('/math-figure/map-undo', { mapId: 'm-atlas', baseRev: atlasRevNow })
    ok('undo of the atlas revise restores the saved doc and resets layers without auto regeneration',
      undo.status === 200 && undo.json?.mapRev === atlasRevNow + 1 && env.llm.calls.length === callsBeforeUndo
      && env.llm.pending.length === 0)
    const afterUndo = (await env.read()).bundle
    ok('after atlas undo: previous doc current, layers none/[], atlas prev holds the revised doc',
      afterUndo.maps['m-atlas'].doc.nodes[0].label === '整环为何能嵌入域？（手工改）'
      && afterUndo.maps['m-atlas'].doc.nodes[2].label === '唯一分解与理想'
      && afterUndo.maps['m-atlas'].prev?.doc.nodes[2].label === '唯一分解与理想（修订）'
      && afterUndo.layers.examples.status === 'none' && afterUndo.layers.exercises.status === 'none'
      && afterUndo.layers.examples.items.length === 0)
    const layerAfterUndo = await env.post('/math-figure/map-layer', { layer: 'examples', action: 'generate' })
    ok('layers can be generated manually after atlas undo', layerAfterUndo.status === 202)
    await env.waitPending(1, 'layer call after undo')
    env.llm.respond(JSON.stringify(layerRawFor()))
    await env.waitState(s => s.layers.examples.status === 'done' && s.layers.exercises.status === 'done', 'layers after undo done')
    ok('manual layer after undo is done', (await env.read()).bundle.layers.examples.status === 'done')
  } finally {
    await env.cleanup()
  }
}
{
  // map-layer before the atlas exists + invalid body fields.
  const env = await createEnv()
  try {
    const early = await env.post('/math-figure/map-layer', { layer: 'examples', action: 'generate' })
    ok('map-layer before the atlas exists → 409 atlas-not-ready, no write, no model call',
      early.status === 409 && early.json?.ok === false && early.json.code === 'atlas-not-ready'
      && (await env.read()).status === 'missing' && env.llm.calls.length === 0)
    const badLayer = await env.post('/math-figure/map-layer', { layer: 'answers', action: 'generate' })
    ok('map-layer invalid layer → 400 invalid-layer; invalid action → 400 invalid-action',
      badLayer.status === 400 && badLayer.json?.code === 'invalid-layer'
      && (await env.post('/math-figure/map-layer', { layer: 'examples', action: 'delete' })).json?.code === 'invalid-action')
    ok('map-state does not flag layers as stale (layers table is presence-only)',
      (await env.state()).json.layers.examples.status === 'none')
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* I. map-export: export projection, attachment name, renderer mode         */
/* ====================================================================== */
{
  const env = await setupReadyEnv()
  try {
    await generateMap(env, IDS.chain1, CHAIN1_GEN)
    await generateMap(env, IDS.chain2, CHAIN_PLAIN.chain2)
    // Leave chain-two failed with an old doc: export must project it as an entry card only.
    const revise = await env.post('/math-figure/map-generate', { mapId: IDS.chain2, mode: 'revise', instruction: '改一下', baseRev: 1 })
    ok('export baseline: chain-two revise accepted', revise.status === 202)
    await env.waitPending(1, 'chain-two revise call')
    env.llm.fail(new Error('export-baseline failure'))
    await env.waitState(s => s.maps[IDS.chain2]?.status === 'failed', 'chain-two failed with old doc')
    const before = (await env.read()).bundle
    ok('export baseline: chain-two is failed but still carries its old doc; chain-one is done',
      before.maps[IDS.chain2].status === 'failed' && before.maps[IDS.chain2].doc !== undefined
      && before.maps[IDS.chain2].doc.nodes[0].label === '唯一分解为何成立'
      && before.maps[IDS.chain1].status === 'done' && before.maps['m-atlas'].status === 'done'
      && before.layers.examples.status === 'done')
    const callsBefore = env.llm.calls.length
    const bundlePath = join(env.libraryDir, '.pdfdesk', 'mindmaps', 'book-a', 'c01', 'bundle.json')
    const bytesBefore = await readFile(bundlePath)
    const pagesBefore = env.renderLog.page.length

    const exp = await env.call({ path: '/math-figure/map-export', query: { book: 'book-a', code: 'c01' } })
    ok('GET map-export: 200 HTML attachment with no-store',
      exp.status === 200 && String(exp.headers['content-type']).startsWith('text/html')
      && exp.headers['cache-control'] === 'no-store')
    const cd = String(exp.headers['content-disposition'] ?? '')
    const match = /filename\*=UTF-8''([^;]+)/u.exec(cd)
    const decodedName = match === null ? '' : decodeURIComponent(match[1])
    ok('Content-Disposition is an attachment with UTF-8 filename* = book title + chapter title + 思维导图.html',
      cd.startsWith('attachment;') && cd.includes('filename="mindmap.html"')
      && decodedName === '测试书 第一章 商域 思维导图.html'
      && !/[\r\n]/u.test(cd),
      { cd, decodedName })
    ok('export page is rendered with mode=export (both view.mode and the renderer override), app renderer not involved',
      exp.text.includes('<html data-mode="export" data-theme="light">')
      && exp.text.includes('mode=export') && env.renderLog.page.length === pagesBefore + 1)
    const expCall = env.renderLog.page[env.renderLog.page.length - 1]
    const ev = expCall.view
    ok('export view: mode export, atlas initial, light theme, rev/sourceHash = bundle, layers kept',
      ev.mode === 'export' && ev.initialMapId === 'm-atlas' && ev.theme === 'light'
      && ev.rev === before.rev && ev.sourceHash === before.sourceHash
      && expCall.opts?.mode === 'export'
      && ev.layers.examples.status === 'done' && ev.layers.examples.items.length === 2
      && ev.maps['m-atlas'].status === 'done' && ev.maps[IDS.chain1].status === 'done')
    const eChain2 = ev.maps[IDS.chain2] ?? {}
    ok('export projection: a failed map with an old doc becomes a plain none entry card (no doc/prev/error)',
      eChain2.status === 'none' && eChain2.doc === undefined && eChain2.prev === undefined
      && eChain2.error === undefined && eChain2.title === '唯一分解与理想' && eChain2.kind === 'chain'
      && eChain2.rev === 0,
      { chain2: eChain2 })
    ok('export projection drops prev from every map (read-only snapshot, no edit history leaked)',
      Object.values(ev.maps).every(map => map.prev === undefined)
      && ev.maps['m-atlas'].doc.nodes.length === 5
      && ev.maps['m-atlas'].error === undefined)
    ok('export search index: done maps + layer items + entry-card titles only; failed doc content excluded',
      ev.searchIndex.some(e => e.mapId === 'm-atlas' && e.kind === 'node' && e.targetId === 'n1')
      && ev.searchIndex.some(e => e.mapId === IDS.chain1 && e.kind === 'node' && e.targetId === 'c1')
      && ev.searchIndex.some(e => e.mapId === IDS.chain2 && e.kind === 'title')
      && !ev.searchIndex.some(e => e.mapId === IDS.chain2 && e.kind === 'node')
      && !ev.searchIndex.some(e => e.text.includes('唯一分解为何成立'))
      && ev.searchIndex.filter(e => e.kind === 'layer').length === 4
      && ev.searchIndex.some(e => e.mapId === IDS.inner && e.kind === 'title'),
      ev.searchIndex.map(e => `${e.mapId}:${e.kind}:${e.targetId}`).slice(0, 40))
    ok('export does not call the model, does not write, and the bundle bytes stay identical',
      env.llm.calls.length === callsBefore && env.llm.pending.length === 0
      && Buffer.compare(bytesBefore, await readFile(bundlePath)) === 0
      && (await env.read()).bundle.rev === before.rev)
    const postExport = await env.post('/math-figure/map-export', {})
    ok('map-export only accepts GET (POST → 405)', postExport.status === 405 && postExport.json?.code === 'method-not-allowed')

    // Export with no bundle: empty atlas page, still an attachment, nothing written.
    const envEmpty = await createEnv()
    try {
      const empty = await envEmpty.call({ path: '/math-figure/map-export', query: { book: 'book-a', code: 'c01' } })
      const m = /filename\*=UTF-8''([^;]+)/u.exec(String(empty.headers['content-disposition'] ?? ''))
      ok('map-export with no bundle: 200 export page with atlas stub, same file name, no bundle written',
        empty.status === 200 && empty.text.includes('data-mode="export"')
        && m !== null && decodeURIComponent(m[1]) === '测试书 第一章 商域 思维导图.html'
        && (await envEmpty.read()).status === 'missing' && envEmpty.llm.calls.length === 0)
    } finally {
      await envEmpty.cleanup()
    }

    // Unsafe characters in the titles are sanitized in the download name.
    const envUnsafe = await createEnv()
    try {
      const original = envUnsafe.chapterContext.bind(envUnsafe)
      envUnsafe.desk.chapterContext = async (book, code) => {
        const result = await original(book, code)
        return {
          ...result,
          book: { ...result.book, title: '书/名:含"非法"字符?' },
          chapter: { ...result.chapter, title: '第一章\t*测试*|<>' },
        }
      }
      const unsafe = await envUnsafe.call({ path: '/math-figure/map-export', query: { book: 'book-a', code: 'c01' } })
      const rawCd = String(unsafe.headers['content-disposition'] ?? '')
      const rawName = /filename\*=UTF-8''([^;]+)/u.exec(rawCd)
      const unsafeName = rawName === null ? '' : decodeURIComponent(rawName[1])
      ok('export filename is sanitized (no path separators, quotes, control chars or glob chars) and ends with 思维导图.html',
        unsafe.status === 200 && unsafeName.endsWith('思维导图.html')
        && !/[\\/:*?"<>|\u0000-\u001F]/u.test(unsafeName)
        && unsafeName.includes('第一章') && unsafeName.includes('书 名'),
        { rawCd, unsafeName })
    } finally {
      await envUnsafe.cleanup()
    }
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* J. request safety, validation, error hygiene, invalid bundles           */
/* ====================================================================== */
{
  const env = await createEnv()
  try {
    // Same-origin + loopback.
    const cross = await env.post('/math-figure/map-delete', { bundle: true }, { headers: { origin: 'http://evil.example' } })
    ok('cross-origin POST is rejected with 403 cross-origin and writes nothing',
      cross.status === 403 && cross.json?.ok === false && cross.json.code === 'cross-origin'
      && (await env.read()).status === 'missing' && env.llm.calls.length === 0)
    const sameOrigin = await env.post('/math-figure/map-delete', { bundle: true }, { headers: { origin: 'http://127.0.0.1:59721' } })
    ok('same-origin POST (Origin == Host) is accepted (bundle delete is idempotent, deleted:false)',
      sameOrigin.status === 200 && sameOrigin.json?.ok === true && sameOrigin.json.deleted === false)
    const nullOrigin = await env.post('/math-figure/map-delete', { bundle: true }, { headers: { origin: 'null' } })
    ok('Origin: null is not same-origin → 403', nullOrigin.status === 403 && nullOrigin.json?.code === 'cross-origin')
    const remote = await env.call({ path: '/math-figure/map-state', query: { book: 'book-a', code: 'c01' }, remoteAddress: '10.0.0.5' })
    ok('non-loopback request is rejected with 403 forbidden', remote.status === 403
      && remote.json?.ok === false && remote.json.code === 'forbidden')
    const local6 = await env.call({ path: '/math-figure/map-state', query: { book: 'book-a', code: 'c01' }, remoteAddress: '::1' })
    ok('IPv6 loopback is accepted', local6.status === 200 && local6.json?.ok === true)

    // JSON-only + body limit.
    const textPlain = await env.call({
      method: 'POST', path: '/math-figure/map-delete', body: { book: 'book-a', code: 'c01', bundle: true },
      headers: { 'content-type': 'text/plain' },
    })
    ok('POST with a non-JSON content type → 415 unsupported-media-type', textPlain.status === 415
      && textPlain.json?.ok === false && textPlain.json.code === 'unsupported-media-type')
    const badJson = await env.call({ method: 'POST', path: '/math-figure/map-delete', body: '{"book":' })
    ok('malformed JSON body → 400 invalid-body', badJson.status === 400 && badJson.json?.code === 'invalid-body')
    const arrayBody = await env.call({ method: 'POST', path: '/math-figure/map-delete', body: '[]' })
    ok('JSON array body → 400 invalid-body (only objects are accepted)', arrayBody.status === 400 && arrayBody.json?.code === 'invalid-body')
    const huge = await env.call({
      method: 'POST', path: '/math-figure/map-save',
      body: { book: 'book-a', code: 'c01', mapId: 'm-atlas', baseRev: 0, title: 'x'.repeat(MINDMAP_BODY_LIMIT + 1000) },
    })
    ok('oversized body → 413 too-large and no write', huge.status === 413 && huge.json?.code === 'too-large'
      && (await env.read()).status === 'missing')

    // Routing/method errors.
    const unknownRoute = await env.call({ path: '/math-figure/map-nope', query: { book: 'book-a', code: 'c01' } })
    ok('unknown /math-figure/map-* route → flat 404 {ok:false, code:not-found}',
      unknownRoute.status === 404 && unknownRoute.json?.ok === false && unknownRoute.json.code === 'not-found')
    const getGenerate = await env.call({ path: '/math-figure/map-generate', query: { book: 'book-a', code: 'c01' } })
    ok('GET on map-generate → 405 method-not-allowed', getGenerate.status === 405
      && getGenerate.json?.code === 'method-not-allowed')
    const postState = await env.post('/math-figure/map-state', {})
    ok('POST on map-state → 405 method-not-allowed', postState.status === 405
      && postState.json?.code === 'method-not-allowed')
    const ask = await env.post('/math-figure/map-ask', { mapId: 'm-atlas', nodeId: 'n1', question: '为什么？' })
    ok('map-ask is owned by F1: with no bundle it is 404 unknown-map, no model call, no bundle written',
      ask.status === 404 && ask.json?.ok === false && ask.json.code === 'unknown-map'
      && env.llm.calls.length === 0 && (await env.read()).status === 'missing')
    const askGet = await env.call({ path: '/math-figure/map-ask', query: { book: 'book-a', code: 'c01' } })
    ok('map-ask only accepts POST: GET → 405 method-not-allowed', askGet.status === 405 && askGet.json?.code === 'method-not-allowed')

    // Chapter identity errors.
    const unknownChapter = await env.state({ code: 'c99' })
    ok('unknown chapter → 404 unknown-chapter', unknownChapter.status === 404 && unknownChapter.json?.code === 'unknown-chapter'
      && unknownChapter.json?.ok === false)
    const noLibrary = await env.state({ book: 'no-lib' })
    ok('no active library → 409 no-library', noLibrary.status === 409 && noLibrary.json?.code === 'no-library')
    const missingBook = await env.call({ path: '/math-figure/map-state', query: { code: 'c01' } })
    ok('missing book/code → 400 invalid-request', missingBook.status === 400 && missingBook.json?.code === 'invalid-request')

    // Generate request validation (all before any write/model call).
    const unknownField = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', foo: 1 })
    ok('generate unknown body field → 400 invalid-body with errors; no model call, no file',
      unknownField.status === 400 && unknownField.json?.code === 'invalid-body'
      && unknownField.json.errors?.some(item => item.path === 'foo' && item.code === 'unknown-field')
      && env.llm.calls.length === 0 && (await env.read()).status === 'missing')
    const badMode = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'delete' })
    ok('generate invalid mode → 400 invalid-mode', badMode.status === 400 && badMode.json?.code === 'invalid-mode')
    const badMapId = await env.post('/math-figure/map-generate', { mapId: 'atlas' })
    ok('generate invalid mapId → 400 invalid-map-id', badMapId.status === 400 && badMapId.json?.code === 'invalid-map-id')
    const missingMapId = await env.post('/math-figure/map-generate', { mode: 'new' })
    ok('generate without mapId → 400 invalid-map-id', missingMapId.status === 400 && missingMapId.json?.code === 'invalid-map-id')
    const unknownMapId = await env.post('/math-figure/map-generate', { mapId: 'm-deadbeef00', mode: 'new' })
    ok('generate for an unknown (but well-formed) mapId → 404 unknown-map', unknownMapId.status === 404
      && unknownMapId.json?.code === 'unknown-map')
    const longInstruction = await env.post('/math-figure/map-generate', {
      mapId: 'm-atlas', mode: 'revise', instruction: '很'.repeat(2001),
    })
    ok('revise instruction longer than 2000 chars → 400 instruction-too-long', longInstruction.status === 400
      && longInstruction.json?.code === 'instruction-too-long')
    const badBaseRev = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new', baseRev: 'zero' })
    ok('generate with non-integer baseRev → 400 invalid-base-rev', badBaseRev.status === 400
      && badBaseRev.json?.code === 'invalid-base-rev')
    const staleNew = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new', baseRev: 5 })
    ok('generate with a mismatched baseRev on a fresh atlas → 409 stale-revision currentRev 0',
      staleNew.status === 409 && staleNew.json?.code === 'stale-revision' && staleNew.json.currentRev === 0)
    const badTheme = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new', theme: 'blue' })
    ok('generate with an invalid theme → 400 invalid-body (errors[{path:theme}])', badTheme.status === 400
      && badTheme.json?.errors?.some(item => item.path === 'theme'))
    ok('all rejected generate requests leave the library untouched (no bundle, no model call)',
      (await env.read()).status === 'missing' && env.llm.calls.length === 0)

    // No model configured → 503; no placeholder written.
    env.llm = null
    const noModel = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new' })
    ok('generate without an available model → 503 no-model, no placeholder written',
      noModel.status === 503 && noModel.json?.code === 'no-model' && (await env.read()).status === 'missing')
    env.llm = createManualLlm()

    // No source → 409; state still works with the empty-source hash.
    env.source = null
    const noSource = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new' })
    ok('generate when the chapter has no source → 409 no-source, nothing written',
      noSource.status === 409 && noSource.json?.code === 'no-source' && (await env.read()).status === 'missing')
    const noSourceState = await env.state()
    ok('map-state still answers without a source using the empty-source hash',
      noSourceState.status === 200 && noSourceState.json.currentSourceHash === P.sourceHashOf({ sections: [], theorems: [], proofs: [] })
      && noSourceState.json.exists === false)
    env.source = inlineSource()

    // Path safety: a hostile canonical reply must never reach the store path.
    const savedDesk = env.desk.chapterContext
    env.desk.chapterContext = async () => ({
      ok: true, library: env.library, book: { id: 'book-a', title: 'x' }, chapter: { code: '../evil', title: 'x' },
      notebook: { cards: [] }, source: env.source,
    })
    const evil = await env.state()
    ok('canonical identity with path traversal → 400 invalid-chapter; no directory escapes the library store',
      evil.status === 400 && evil.json?.code === 'invalid-chapter'
      && !existsSync(join(env.libraryDir, '.pdfdesk', 'mindmaps')))
    env.desk.chapterContext = async () => ({
      ok: true, library: env.library, book: { id: 'book/../../escape', title: 'x' }, chapter: { code: 'c01', title: 'x' },
      notebook: { cards: [] }, source: env.source,
    })
    const evilBook = await env.state()
    ok('canonical book id with path separators → 400 invalid-chapter', evilBook.status === 400
      && evilBook.json?.code === 'invalid-chapter'
      && !existsSync(join(env.libraryDir, '.pdfdesk', 'mindmaps')))
    env.desk.chapterContext = savedDesk
  } finally {
    await env.cleanup()
  }
}
{
  // Renderer errors never leak local absolute paths (generic render-failed 500).
  const leaky = {
    renderMindmapPage() { throw new Error('boom at C:\\Users\\someone\\secret\\bundle.json') },
    renderMindmapFragment() { throw new Error('frag at C:\\Users\\someone\\secret\\bundle.json') },
  }
  const env = await createEnv({ render: leaky })
  try {
    const page = await env.call({ path: '/math-figure/map', query: { book: 'book-a', code: 'c01' } })
    ok('renderer exception on /map → 500 flat error without the thrown message or local path',
      page.status === 500 && page.json?.ok === false && page.json.code === 'render-failed'
      && !page.text.includes('C:\\Users') && !page.text.includes('secret') && !page.text.includes('bundle.json'),
      page.text.slice(0, 300))
    const view = await env.view()
    ok('renderer exception on map-view fragments → 500 flat error without local path',
      view.status === 500 && view.json?.code === 'render-failed' && !view.text.includes('C:\\Users')
      && !view.text.includes('secret'))
    const state = await env.state()
    ok('map-state/mutations do not need the renderer at all (state still 200)', state.status === 200 && state.json?.ok === true)
  } finally {
    await env.cleanup()
  }
}
{
  // Corrupt bundle file: reads fail loudly, delete-bundle recovers.
  const env = await createEnv()
  try {
    const dir = join(env.libraryDir, '.pdfdesk', 'mindmaps', 'book-a', 'c01')
    await mkdir(dir, { recursive: true })
    const bundleFile = join(dir, 'bundle.json')
    await writeFile(bundleFile, '{ not json', 'utf8')
    const st = await env.state()
    ok('corrupt bundle: map-state → 500 bundle-invalid with no local path in the body',
      st.status === 500 && st.json?.ok === false && st.json.code === 'bundle-invalid'
      && !st.text.includes(env.libraryDir) && !st.text.includes('.pdfdesk'))
    const page = await env.call({ path: '/math-figure/map', query: { book: 'book-a', code: 'c01' } })
    ok('corrupt bundle: /map → 500 bundle-invalid (renderer not called)', page.status === 500
      && page.json?.code === 'bundle-invalid' && env.renderLog.page.length === 0)
    const gen = await env.post('/math-figure/map-generate', { mapId: 'm-atlas', mode: 'new' })
    ok('corrupt bundle: generate refuses to overwrite it (500 bundle-invalid, no model call)',
      gen.status === 500 && gen.json?.code === 'bundle-invalid' && env.llm.calls.length === 0
      && (await readFile(bundleFile, 'utf8')) === '{ not json')
    const save = await env.post('/math-figure/map-save', { mapId: 'm-atlas', baseRev: 0, title: 'x' })
    ok('corrupt bundle: save → 500 bundle-invalid', save.status === 500 && save.json?.code === 'bundle-invalid')
    const del = await env.post('/math-figure/map-delete', { bundle: true })
    ok('corrupt bundle: bundle delete succeeds and removes the bad file', del.status === 200 && del.json?.deleted === true
      && !existsSync(bundleFile))
    const after = await env.state()
    ok('after deleting the corrupt bundle, map-state is back to a clean none bundle', after.status === 200
      && after.json.exists === false && after.json.maps['m-atlas'].status === 'none')
  } finally {
    await env.cleanup()
  }
}
{
  // Package entry: /math-figure/map* is intercepted, old illustration routes still reach the old handler.
  const env = await createEnv()
  try {
    ok('isMindmapPath matches exactly /math-figure/map and /math-figure/map-*',
      isMindmapPath('/math-figure/map') && isMindmapPath('/math-figure/map?book=x')
      && isMindmapPath('/math-figure/map-state?book=book-a&code=c01')
      && isMindmapPath('/math-figure/map-view/?x=1') && isMindmapPath('http://127.0.0.1:59721/math-figure/map-delete')
      && isMindmapPath('/math-figure/map-ask')
      && !isMindmapPath('/math-figure/health') && !isMindmapPath('/math-figure/ui')
      && !isMindmapPath('/math-figure/figures') && !isMindmapPath('/math-figure/trash')
      && !isMindmapPath('/math-figure/restore') && !isMindmapPath('/math-figure/figure')
      && !isMindmapPath('/math-figure/job') && !isMindmapPath('/math-figure/generate')
      && !isMindmapPath('/math-figure/save') && !isMindmapPath('/math-figure/delete')
      && !isMindmapPath('/math-figure/mapfoo') && !isMindmapPath('/math-figure/mapx-state')
      && !isMindmapPath('/pdfdesk/map-state') && !isMindmapPath('') && !isMindmapPath(null))
    const registered = { route: null, extension: null, disposers: [] }
    const fakeCtx = {
      get(name) {
        if (name === 'pdfdesk') {
          return {
            chapterContext: env.desk.chapterContext,
            registerNoteExtension(extension) { registered.extension = extension; return () => {} },
          }
        }
        if (name === 'webServer') {
          return { register(route) { registered.route = route; return () => {} } }
        }
        if (name === 'llm') return env.llm
        if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'fake', model: 'fake-model' }) }
        return undefined
      },
      effect(effect) {
        const dispose = effect()
        if (typeof dispose === 'function') registered.disposers.push(dispose)
      },
    }
    await applyMathFigure(fakeCtx)
  ok('package entry still registers exactly one prefix route + the note extension (three disposers incl. job cleanup)',
      registered.route?.kind === 'prefix' && registered.route?.path === '/math-figure'
      && typeof registered.route.handler === 'function'
      && registered.extension?.id === 'math-figure' && registered.extension.noteActions.length === 1
  && registered.disposers.length === 3,
      { route: registered.route?.path, extension: registered.extension?.id, disposers: registered.disposers.length })
    const handler = { handle: registered.route.handler }
    const wiredState = await call(handler, { path: '/math-figure/map-state', query: { book: 'book-a', code: 'c01' } })
    ok('wired handler routes /math-figure/map-state to the mindmap service (flat ok JSON)',
      wiredState.status === 200 && wiredState.json?.ok === true && wiredState.json.maps['m-atlas']?.status === 'none')
    const wiredUnknown = await call(handler, { path: '/math-figure/map-nope', query: { book: 'book-a', code: 'c01' } })
    ok('wired handler routes /math-figure/map-* to the mindmap 404 shape',
      wiredUnknown.status === 404 && wiredUnknown.json?.ok === false && wiredUnknown.json.code === 'not-found'
      && wiredUnknown.json.error === undefined)
    const wiredHealth = await call(handler, { path: '/math-figure/health' })
    ok('old /math-figure/health still reaches the illustration handler unchanged',
      wiredHealth.status === 200 && wiredHealth.json?.ok === true && typeof wiredHealth.json.version === 'string'
      && wiredHealth.json.code === undefined)
    const wiredFigures = await call(handler, { path: '/math-figure/figures', query: { book: 'book-a', code: 'c01' } })
    ok('old /math-figure/figures still reaches the illustration handler (gallery shape)',
      wiredFigures.status === 200 && wiredFigures.json?.ok === true && Array.isArray(wiredFigures.json.items)
      && Array.isArray(wiredFigures.json.targets) && typeof wiredFigures.json.trashCount === 'number',
      { status: wiredFigures.status, json: wiredFigures.json })
    const wiredOld404 = await call(handler, { path: '/math-figure/no-such-old-route' })
    ok('unknown non-map path still gets the old nested error shape from the illustration handler',
      wiredOld404.status === 404 && wiredOld404.json?.ok === false
      && wiredOld404.json.error?.code === 'not-found' && wiredOld404.json.code === undefined,
      wiredOld404.json)
    const wiredCatalog = await call(handler, { path: '/math-figure/map-state', query: { book: 'book-a', code: 'c01' } })
    ok('wired mindmap reads are read-only (no bundle created by the wiring smoke)',
      wiredCatalog.status === 200 && (await env.read()).status === 'missing')
  } finally {
    await env.cleanup()
  }
}

/* === more sections appended below === */

/* === section-scoped mindmaps: one current note section, not the whole chapter === */
{
  const env = await createEnv()
  try {
    const scoped = await env.state({ section: 's-1.1' })
    ok('a section map starts as its own empty atlas titled for this section',
      scoped.status === 200 && scoped.json?.scope === 'section'
      && scoped.json?.sectionId === 's-1.1' && scoped.json?.sectionNumber === '1.1'
      && scoped.json?.sectionTitle === '商域的构造'
      && scoped.json?.maps?.['m-atlas']?.title === '本节思维导图'
      && scoped.json?.exists === false,
      scoped.json)
    ok('unknown section ids are refused rather than guessed',
      (await env.state({ section: 's-nope' })).status === 404
      && (await env.state({ section: '../bad' })).status === 400)
    env.llm.queue(JSON.stringify(ATLAS_GEN))
    const started = await env.post('/math-figure/map-generate', { section: 's-1.1', mapId: 'm-atlas', mode: 'new' })
    ok('generation accepts the section field and schedules a real section job', started.status === 202, started.json)
    const done = await waitFor(async () => {
      const res = await env.state({ section: 's-1.1' })
      return res.json?.maps?.['m-atlas']?.status === 'done' ? res : null
    }, 'section atlas done')
    const prompt = env.llm.calls[0]?.messages?.[0]?.content?.[0]?.text ?? ''
    ok('the prompt contains only this section material and uses section-scoped wording',
      prompt.includes('## s-1.1 | 1.1 | 商域的构造') && !prompt.includes('## s-1.2')
      && prompt.includes('本节') && !prompt.includes('整章总览'), prompt.slice(0, 260))
    ok('the section atlas is stored under its section key while the chapter bundle stays absent',
      done !== null && done.json.scope === 'section'
      && (await ST.readBundle(env.libraryDir, 'book-a', 'c01--s-1.1')).status === 'ok'
      && (await env.read()).status === 'missing')
    const cached = await env.post('/math-figure/map-generate', { section: 's-1.1', mapId: 'm-atlas', mode: 'new' })
    ok('a second open in the same section reuses the cached section atlas without another model call',
      cached.status === 200 && cached.json?.cached === true)
  } finally {
    await env.cleanup()
  }
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failed`)
  process.exit(1)
}
console.log('mindmap service ok')
