/**
 * F1 read-only mindmap Q&A: `POST /math-figure/map-ask`.
 *
 *   node test/mindmap-ask.test.mjs
 *
 * Plain Node only: a temp library with a handcrafted chapter bundle, a fake
 * `desk.chapterContext` (no real book/library), a controllable fake
 * `llm.stream` (no network, no real model call) and direct `service.handle`
 * calls with Node-like request/response shims.
 *
 * Pinned: one low-temperature llm call with the guide context as `user` and a
 * read-only `system`; the visible context is bounded and contains only the
 * current map + selected node + direct neighbours; the bundle file is
 * byte-identical before/after success and every failure; meta carries
 * mapId/map.rev/nodeLabel/title/generator/truncated/adjacentCount; all request
 * / validation / model error mappings (400/403/404/405/409/413/415/500/502/503)
 * without leaking provider text, paths or tokens; no bundle is created.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import * as S from '../packages/math-figure/src/mindmap/schema.js'
import * as P from '../packages/math-figure/src/mindmap/project.js'
import * as ST from '../packages/math-figure/src/mindmap/store.js'
import {
  MINDMAP_BODY_LIMIT,
  createMindmapService,
} from '../packages/math-figure/src/mindmap/service.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return true
  }
  failures += 1
  console.error(`FAIL  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 700)}`}`)
  return false
}
function section(title) {
  console.log(`\n== ${title} ==`)
}

/* ------------------------------------------------------------ fixtures -- */

const EMPTY_SOURCE = Object.freeze({ format: 1, sections: [], theorems: [], proofs: [] })
const HASH = P.sourceHashOf(EMPTY_SOURCE)
const CHAIN_KEY = 'chain-one'
const INNER_KEY = 'inner-one'
const CHAIN_ID = S.mintMapId(CHAIN_KEY)
const INNER_ID = S.mintMapId(INNER_KEY)

/** Atlas: n1 (asked), n2 (entry → chain, adjacent to n1), n3 (not adjacent). */
const ATLAS_DOC = Object.freeze({
  zones: [
    { id: 'z1', title: '核心问题', order: 0 },
    { id: 'z2', title: '主要结论', order: 1 },
  ],
  nodes: [
    { id: 'n1', label: '整环为何能嵌入域？', summary: '核心问题：商域存在且最小', zone: 'z1', role: 'core' },
    { id: 'n2', label: '商域的存在与最小性', summary: '构造分式域并证明最小', zone: 'z2', role: 'key', entry: true, mapKey: CHAIN_KEY },
    { id: 'n3', label: '唯一分解与理想', summary: '另一条独立逻辑链', zone: 'z2', role: 'key' },
  ],
  edges: [
    { id: 'e1', from: 'n1', to: 'n2', label: '核心问题化归为构造商域', kind: 'reduces' },
    { id: 'e2', from: 'n2', to: 'n3', label: '比较两种整环性质', kind: 'compare' },
  ],
})

/** Chain map: c1/c2 are NOT adjacent to atlas n1; c3 opens an ungenerated inner stub. */
const CHAIN_DOC = Object.freeze({
  nodes: [
    { id: 'c1', label: '为什么商域最小？', summary: '链上的独立问题', role: 'question' },
    { id: 'c2', label: '任意域都含 D 生成的子域', summary: '最小性来自子域交', role: 'key' },
    { id: 'c3', label: '构造的良定义细节', summary: '留给内图的细节', role: 'key', entry: true, mapKey: INNER_KEY },
  ],
  edges: [
    { id: 'ce1', from: 'c1', to: 'c2', label: '考察任意包含 D 的域', kind: 'reduces' },
    { id: 'ce2', from: 'c2', to: 'c3', label: '最小性落到构造', kind: 'implies' },
  ],
})

const UNRELATED_SNIPPETS = ['唯一分解与理想', '另一条独立逻辑链', '为什么商域最小', '链上的独立问题', '任意域都含 D 生成的子域', '构造的良定义细节']

/** Atlas + chain + an ungenerated inner stub, all in one valid bundle. */
function buildBundle() {
  let bundle = S.createEmptyBundle('book-a', 'c01', HASH, { now: 0 })
  bundle = S.applyGeneratedDoc(bundle, ATLAS_DOC, {
    mapId: 'm-atlas', now: 10, sourceHash: HASH, title: '商域与整环', summary: '本章主线：从整环到商域',
  })
  bundle = S.applyGeneratedDoc(bundle, CHAIN_DOC, { mapId: CHAIN_ID, now: 20, sourceHash: HASH })
  return bundle
}

/**
 * A fake `llm.stream` with a queue of scripted replies. Records every call's
 * options (provider/model/temperature/system/messages/signal/sessionId/effort).
 *  - string          → streamed as two text-delta chunks + finish(completed)
 *  - { text }        → same
 *  - { finishError } → finish(reason.kind='error', failure.message=…)
 *  - { hang: true }  → never resolves and ignores the abort signal (timeout test)
 *  - Error           → throws from the generator (provider failure)
 */
function createFakeLlm() {
  const calls = []
  const queue = []
  return {
    calls,
    queue(...items) { queue.push(...items) },
    async resolveModelInfo() {
      return { inputModalities: ['text'], reasoning: { efforts: [{ id: 'low' }, { id: 'high' }, { id: 'max' }] } }
    },
    async *stream(options) {
      calls.push(options)
      const item = queue.length > 0 ? queue.shift() : { text: '默认回答：图里没有更多信息。' }
      if (item instanceof Error) throw item
      if (item !== null && typeof item === 'object' && item.hang === true) {
        await new Promise(() => {})
        return
      }
      if (item !== null && typeof item === 'object' && item.finishError !== undefined) {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: String(item.finishError) } } }
        return
      }
      const text = typeof item === 'string' ? item : (item && typeof item.text === 'string' ? item.text : '')
      const middle = Math.floor(text.length / 2)
      if (middle > 0) yield { type: 'text-delta', text: text.slice(0, middle) }
      if (middle < text.length) yield { type: 'text-delta', text: text.slice(middle) }
      yield { type: 'finish', reason: { kind: 'completed' } }
    },
  }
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

/** Direct `service.handle` invocation with a Node-like request/response shim. */
async function call(service, request) {
  const method = request.method ?? 'GET'
  const query = request.query === undefined ? '' : `?${new URLSearchParams(request.query).toString()}`
  let bodyText = ''
  if (request.body !== undefined) bodyText = typeof request.body === 'string' ? request.body : JSON.stringify(request.body)
  const headers = {
    host: '127.0.0.1:59721',
    ...(method === 'POST' && request.body !== undefined ? { 'content-type': 'application/json' } : {}),
    ...(request.headers ?? {}),
  }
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
    // Only JSON is expected on map-ask; a non-JSON body fails the callers' checks.
  }
  return { status: response.statusCode, headers: response.headers, text, json }
}

/**
 * Create an isolated temp library + fake desk + fake llm + service.
 * Options: withBundle, bundleMutator, llm (may be null), desk (may be null),
 * defaultModel (may be null), serviceOptions (e.g. askTimeoutMs).
 */
async function createEnv(options = {}) {
  const { withBundle = true, bundleMutator = null } = options
  const work = await mkdtemp(join(tmpdir(), 'mindmap-ask-'))
  const libraryDir = join(work, 'library')
  await mkdir(libraryDir, { recursive: true })
  const bundlePath = ST.mindmapBundlePath(libraryDir, 'book-a', 'c01')
  const llm = options.llm === undefined ? createFakeLlm() : options.llm
  const defaultModel = options.defaultModel === undefined
    ? { currentSelection: () => ({ provider: 'fake', model: 'fake-model' }) }
    : options.defaultModel

  async function chapterContext(book, code) {
    const wanted = String(code ?? '').toLowerCase()
    if (book === 'no-lib') return { ok: false, code: 'no-library', message: '还没有书库，请先添加一个' }
    if (book !== 'book-a' || (wanted !== 'c01' && wanted !== 'c02')) {
      return { ok: false, code: 'unknown-chapter', message: `书库里没有 ${book} ${code}` }
    }
    return {
      ok: true,
      library: { id: 'lib-ask', name: '测试书库', libraryDir },
      book: { id: 'book-a', title: '测试书' },
      chapter: { code: wanted, title: wanted === 'c02' ? '第二章 唯一分解' : '第一章 商域' },
      // The ask route must never need chapter source/notes; chapterOf only hashes it.
      source: null,
      notebook: { format: 1, cards: [{ id: 'card-secret', address: 'thm-1', text: 'NOTE_ONLY_MARKER_不能进提问上下文' }] },
    }
  }

  let bundle = null
  if (withBundle) {
    bundle = buildBundle()
    if (typeof bundleMutator === 'function') {
      const next = bundleMutator(bundle)
      if (next !== undefined) bundle = next
    }
    await ST.writeBundle(libraryDir, 'book-a', 'c01', bundle)
  }

  const env = {
    work,
    libraryDir,
    bundlePath,
    llm,
    defaultModel,
    chapterContext,
    service: null,
    async bytes() {
      try {
        return await readFile(bundlePath)
      } catch (error) {
        if (error && error.code === 'ENOENT') return null
        throw error
      }
    },
    async read() {
      return await ST.readBundle(libraryDir, 'book-a', 'c01')
    },
    ask(body, extra = {}) {
      return call(env.service, {
        method: 'POST',
        path: '/math-figure/map-ask',
        body: { book: 'book-a', code: 'c01', ...body },
        ...extra,
      })
    },
    async cleanup() {
      try { env.service?.dispose?.() } catch {}
      await rm(work, { recursive: true, force: true })
    },
  }

  env.service = createMindmapService({
    desk: options.desk === undefined ? { chapterContext } : options.desk,
    llm: env.llm,
    defaultModel: env.defaultModel,
    clock: () => 1700000000000,
    ...(options.serviceOptions ?? {}),
  })
  return env
}

const ATLAS_REV = 1 // applyGeneratedDoc bumps map.rev from 0 → 1; bundle.rev is 2.
const BUNDLE_REV = 2

/* ====================================================================== */
section('A. successful node-scoped ask: one model call, exact answer + metadata')
{
  const env = await createEnv()
  try {
    const before = await env.bytes()
    const ANSWER = '依据当前图：n1 与 n2 由「核心问题化归为构造商域」相连，所以先构造商域再证最小性。'
    env.llm.queue(ANSWER)
    const res = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: ' 为什么需要整环条件？ ' })
    ok('200 ok with the full streamed answer (edges trimmed)',
      res.status === 200 && res.json?.ok === true && res.json.answer === ANSWER,
      { status: res.status, json: res.json })
    ok('response is no-store JSON', res.headers['cache-control'] === 'no-store'
      && String(res.headers['content-type']).startsWith('application/json'))
    ok('exactly one llm.stream call (no job, no retry, no second call)', env.llm.calls.length === 1, env.llm.calls.length)

    const call1 = env.llm.calls[0] ?? {}
    ok('llm call uses the deployment default provider/model, low temperature, routing id, capped effort and an AbortSignal',
      call1.provider === 'fake' && call1.model === 'fake-model' && call1.temperature === 0.1
      && typeof call1.sessionId === 'string' && call1.sessionId.startsWith('session-math-figure-mmask-')
      && call1.reasoningEffort === 'high' && call1.signal instanceof AbortSignal,
      { provider: call1.provider, model: call1.model, temperature: call1.temperature, sessionId: call1.sessionId, effort: call1.reasoningEffort })
    ok('the call passes the system prompt as the top-level `system` field (llm.stream shape), not as a message',
      typeof call1.system === 'string' && call1.system.length > 0 && Array.isArray(call1.messages) && call1.messages.length === 1
      && call1.messages[0].role === 'user')

    const system = String(call1.system ?? '')
    const user = String(call1.messages?.[0]?.content?.[0]?.text ?? '')
    ok('system states the read-only boundary explicitly: read-only, may not edit/generate/add, say when information is missing',
      system.includes('只读：只依据所给当前图与选中节点/邻接边回答')
      && system.includes('不得修改图') && system.includes('不得生成或新增节点') && system.includes('信息不足时直接说明缺什么')
      && system.includes('不得输出新的 doc'),
      { system: system.slice(0, 400) })
    ok('system also keeps the guide ask prompt (no whole-chapter/other-map visibility)',
      system.includes('不要假装看到整章教材、笔记、PDF 或其它图') && system.includes('只读答疑'))
    ok('user context is the guide ask context: current map header + selected node + direct neighbour edge',
      user.includes('以下是你可见的全部图上下文') && user.includes('标题：商域与整环')
      && user.includes('本章主线：从整环到商域') && user.includes('[选中节点]')
      && user.includes('整环为何能嵌入域？') && user.includes('核心问题化归为构造商域')
      && user.includes('商域的存在与最小性') && user.includes('为什么需要整环条件？'))
    ok('user context excludes non-adjacent nodes, other maps, notes and the raw chapter source',
      UNRELATED_SNIPPETS.every(snippet => !user.includes(snippet))
      && !user.includes('NOTE_ONLY_MARKER') && !user.includes(CHAIN_ID)
      && !system.includes('唯一分解与理想') && !system.includes('为什么商域最小')
      && !JSON.stringify(call1.messages).includes('NOTE_ONLY_MARKER'),
      { userLength: user.length })
    ok('user context is bounded by maxChars 4000', user.length <= 4000, { length: user.length })

    const meta = res.json?.meta ?? {}
    ok('meta carries mapId + map.rev (not bundle.rev) + node id/label + title + generator + adjacent counters',
      meta.mapId === 'm-atlas' && meta.rev === ATLAS_REV && meta.rev !== BUNDLE_REV
      && meta.nodeId === 'n1' && meta.nodeLabel === '整环为何能嵌入域？'
      && meta.title === '商域与整环' && meta.kind === 'atlas'
      && meta.generator?.name === 'dsh-math-figure/mindmap' && meta.generator?.promptVersion === S.MINDMAP_GENERATOR.promptVersion
      && meta.truncated === false && meta.adjacentCount === 1 && meta.includedAdjacent === 1
      && meta.maxChars === 4000 && meta.usedChars === user.length
      && typeof meta.promptVersion === 'string' && meta.promptVersion.length > 0,
      meta)

    const after = await env.bytes()
    ok('READ-ONLY: bundle.json bytes are byte-identical before/after a successful ask',
      before !== null && after !== null && before.equals(after), { before: before?.length, after: after?.length })
    ok('READ-ONLY: no bundle repair/write happened (bundle rev and file content unchanged)',
      (await env.read()).bundle?.rev === BUNDLE_REV && (await env.read()).bundle?.maps?.['m-atlas']?.rev === ATLAS_REV)
    ok('ask creates no job in the service', env.service.activeJobCount() === 0)

    // Canonical chapter identity is resolved through the host (request C01 → c01) without any write.
    env.llm.queue('规范身份回答。')
    const canonical = await env.ask({ code: 'C01', mapId: 'm-atlas', nodeId: 'n1', question: '再问一次？' })
    ok('non-canonical code is resolved through desk.chapterContext and still answers (no write)',
      canonical.status === 200 && canonical.json?.ok === true && canonical.json.answer === '规范身份回答。'
      && env.llm.calls.length === 2 && (await env.bytes()).equals(before))

    // Explicit same-origin header is accepted.
    env.llm.queue('同源回答。')
    const sameOrigin = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '同源？' }, { headers: { origin: 'http://127.0.0.1:59721' } })
    ok('same-origin Origin (Origin == Host) is accepted', sameOrigin.status === 200 && sameOrigin.json?.answer === '同源回答。')
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
section('B. whole-map questions (nodeId omitted / empty / null)')
{
  const env = await createEnv()
  try {
    const before = await env.bytes()
    env.llm.queue('整图回答。')
    const omitted = await env.ask({ mapId: 'm-atlas', question: '这张图的主线是什么？' })
    ok('omitted nodeId asks about the whole map: 200, nodeId/nodeLabel empty, adjacentCount 0',
      omitted.status === 200 && omitted.json?.ok === true && omitted.json.answer === '整图回答。'
      && omitted.json.meta?.mapId === 'm-atlas' && omitted.json.meta?.rev === ATLAS_REV
      && omitted.json.meta?.nodeId === '' && omitted.json.meta?.nodeLabel === ''
      && omitted.json.meta?.adjacentCount === 0 && omitted.json.meta?.truncated === false,
      omitted.json?.meta)
    const wholeUser = String(env.llm.calls[0]?.messages?.[0]?.content?.[0]?.text ?? '')
    ok('whole-map context has the current map header but no [选中节点] and no node labels from the map',
      wholeUser.includes('[当前图]') && wholeUser.includes('标题：商域与整环') && wholeUser.includes('本章主线：从整环到商域')
      && !wholeUser.includes('[选中节点]') && !wholeUser.includes('整环为何能嵌入域') && !wholeUser.includes('唯一分解与理想')
      && wholeUser.length <= 4000, { wholeUser: wholeUser.slice(0, 200) })
    env.llm.queue('空节点回答。')
    const empty = await env.ask({ mapId: 'm-atlas', nodeId: '', question: '整图提问（空串）？' })
    env.llm.queue('null 节点回答。')
    const nul = await env.ask({ mapId: 'm-atlas', nodeId: null, question: '整图提问（null）？' })
    ok('nodeId "" and null are both treated as whole-map questions',
      empty.status === 200 && empty.json?.meta?.nodeId === '' && nul.status === 200 && nul.json?.meta?.nodeId === '',
      { empty: empty.status, nul: nul.status })
    ok('whole-map asks are read-only too', (await env.bytes()).equals(before))
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
section('C. bounded / truncated context for a long (but accepted) question')
{
  const env = await createEnv()
  try {
    const before = await env.bytes()
    env.llm.queue('长问题的回答。')
    const longQuestion = '为'.repeat(1900)
    const res = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: longQuestion })
    const user = String(env.llm.calls[0]?.messages?.[0]?.content?.[0]?.text ?? '')
    ok('a 1900-char question (≤ 2000) is accepted and answered', res.status === 200 && res.json?.ok === true)
    ok('the model-visible user text stays ≤ 4000 chars and meta marks it truncated',
      user.length <= 4000 && res.json?.meta?.maxChars === 4000 && res.json?.meta?.usedChars === user.length
      && res.json?.meta?.truncated === true,
      { userLength: user.length, meta: res.json?.meta })
    ok('truncation keeps the header and read-only footer while clipping the question',
      user.includes('[当前图]') && user.includes('整环为何能嵌入域？') && user.includes('只读：不要修改图')
      && !user.includes(longQuestion) && user.length < longQuestion.length + 400,
      { userLength: user.length })
    ok('a long question still does not widen visibility (n3/chain labels absent)',
      UNRELATED_SNIPPETS.every(snippet => !user.includes(snippet)))
    ok('truncated ask is read-only', (await env.bytes()).equals(before))
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
section('D. optional pinned `choice` selects the model for this call only')
{
  const env = await createEnv()
  try {
    env.llm.queue('固定模型回答。')
    const res = await env.ask({
      mapId: 'm-atlas', nodeId: 'n1', question: '换模型？',
      choice: { mode: 'pinned', provider: 'other-provider', model: 'other-model' },
    })
    ok('pinned choice overrides provider/model for this ask', res.status === 200
      && env.llm.calls[0]?.provider === 'other-provider' && env.llm.calls[0]?.model === 'other-model')
    env.llm.queue('默认模型回答。')
    await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '不固定？' })
    ok('the next ask without choice falls back to the deployment default',
      env.llm.calls[1]?.provider === 'fake' && env.llm.calls[1]?.model === 'fake-model')
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
section('E. request validation: question, mapId, node, body, method, origin, loopback')
{
  const env = await createEnv()
  try {
    const before = await env.bytes()

    const empty = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '   ' })
    ok('blank question → 400 empty-question (no model call)',
      empty.status === 400 && empty.json?.ok === false && empty.json.code === 'empty-question'
      && empty.json.errors?.[0]?.path === 'question' && env.llm.calls.length === 0, empty.json)
    const missingQuestion = await env.ask({ mapId: 'm-atlas', nodeId: 'n1' })
    ok('missing question → 400 empty-question', missingQuestion.status === 400 && missingQuestion.json?.code === 'empty-question')
    const numericQuestion = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: 42 })
    ok('non-string question → 400 empty-question', numericQuestion.status === 400 && numericQuestion.json?.code === 'empty-question')

    const tooLong = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '问'.repeat(2001) })
    ok('question longer than 2000 chars → 400 question-too-long (no model call)',
      tooLong.status === 400 && tooLong.json?.code === 'question-too-long' && env.llm.calls.length === 0, tooLong.json)

    const missingMap = await env.ask({ nodeId: 'n1', question: '哪张图？' })
    ok('missing mapId → 400 invalid-map-id', missingMap.status === 400 && missingMap.json?.code === 'invalid-map-id')
    const badMap = await env.ask({ mapId: 'atlas', nodeId: 'n1', question: '坏 id？' })
    ok('malformed mapId → 400 invalid-map-id', badMap.status === 400 && badMap.json?.code === 'invalid-map-id')

    const unknownMap = await env.ask({ mapId: 'm-0123456789', nodeId: 'n1', question: '没有这张图？' })
    ok('well-formed but unknown mapId → 404 unknown-map (no model call)',
      unknownMap.status === 404 && unknownMap.json?.ok === false && unknownMap.json.code === 'unknown-map'
      && env.llm.calls.length === 0, unknownMap.json)

    // The chain stub exists (created from the atlas entry) but has no doc.
    const noDoc = await env.ask({ mapId: INNER_ID, question: '还没生成的图能问吗？' })
    ok('map exists but has no doc → 409 no-doc (with mapId), no model call',
      noDoc.status === 409 && noDoc.json?.ok === false && noDoc.json.code === 'no-doc'
      && noDoc.json.mapId === INNER_ID && env.llm.calls.length === 0, noDoc.json)

    const badNode = await env.ask({ mapId: 'm-atlas', nodeId: 'n404', question: '这个节点在吗？' })
    ok('nodeId not in the current map → 400 invalid-node (no model call)',
      badNode.status === 400 && badNode.json?.code === 'invalid-node'
      && badNode.json.errors?.[0]?.path === 'nodeId' && env.llm.calls.length === 0, badNode.json)
    const otherMapNode = await env.ask({ mapId: 'm-atlas', nodeId: 'c1', question: '别的图的节点？' })
    ok('a node id from another map is rejected as 400 invalid-node (no cross-map leak)',
      otherMapNode.status === 400 && otherMapNode.json?.code === 'invalid-node' && env.llm.calls.length === 0)
    const nonStringNode = await env.ask({ mapId: 'm-atlas', nodeId: 123, question: '坏 nodeId？' })
    ok('non-string nodeId → 400 invalid-node', nonStringNode.status === 400 && nonStringNode.json?.code === 'invalid-node')

    const cross = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '跨站？' }, { headers: { origin: 'http://evil.example' } })
    ok('cross-origin POST → 403 cross-origin (no model call)', cross.status === 403 && cross.json?.code === 'cross-origin'
      && env.llm.calls.length === 0, cross.json)
    const nullOrigin = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: 'null origin？' }, { headers: { origin: 'null' } })
    ok('Origin: null → 403 cross-origin', nullOrigin.status === 403 && nullOrigin.json?.code === 'cross-origin')

    const getRes = await call(env.service, { path: '/math-figure/map-ask', query: { book: 'book-a', code: 'c01' } })
    ok('GET /map-ask → 405 method-not-allowed (only POST)', getRes.status === 405 && getRes.json?.code === 'method-not-allowed')
    const putRes = await call(env.service, { method: 'PUT', path: '/math-figure/map-ask' })
    ok('PUT /map-ask → 405 method-not-allowed', putRes.status === 405 && putRes.json?.code === 'method-not-allowed')

    const textPlain = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '文本体？' }, { headers: { 'content-type': 'text/plain' } })
    ok('non-JSON content type → 415 unsupported-media-type', textPlain.status === 415 && textPlain.json?.code === 'unsupported-media-type')
    const badJson = await call(env.service, { method: 'POST', path: '/math-figure/map-ask', body: '{"book":' })
    ok('malformed JSON body → 400 invalid-body', badJson.status === 400 && badJson.json?.code === 'invalid-body')
    const arrayBody = await call(env.service, { method: 'POST', path: '/math-figure/map-ask', body: '[]' })
    ok('JSON array body → 400 invalid-body', arrayBody.status === 400 && arrayBody.json?.code === 'invalid-body')

    const huge = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: 'x'.repeat(MINDMAP_BODY_LIMIT + 1000) })
    ok('oversized body → 413 too-large (before question validation, no model call)',
      huge.status === 413 && huge.json?.code === 'too-large' && env.llm.calls.length === 0)

    const unknownField = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '多余字段？', instruction: '改图' })
    ok('unknown body field → 400 invalid-body with errors (strict whitelist)', unknownField.status === 400
      && unknownField.json?.code === 'invalid-body'
      && unknownField.json.errors?.some(item => item.path === 'instruction' && item.code === 'unknown-field'))

    const missingBook = await call(env.service, { method: 'POST', path: '/math-figure/map-ask', body: { code: 'c01', mapId: 'm-atlas', question: '书呢？' } })
    ok('missing book → 400 invalid-body (required field missing)', missingBook.status === 400
      && missingBook.json?.code === 'invalid-body' && missingBook.json.errors?.[0]?.path === 'book', missingBook.json)
    const missingCode = await env.ask({ book: 'book-a', code: '', mapId: 'm-atlas', question: '章呢？' })
    ok('empty code → 400 invalid-body (required field missing)', missingCode.status === 400
      && missingCode.json?.code === 'invalid-body' && missingCode.json.errors?.[0]?.path === 'code', missingCode.json)

    const remote = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '远程？' }, { remoteAddress: '10.0.0.5' })
    ok('non-loopback request → 403 forbidden', remote.status === 403 && remote.json?.code === 'forbidden')

    const unknownChapter = await env.ask({ code: 'c99', mapId: 'm-atlas', question: '没有这章？' })
    ok('unknown chapter → 404 unknown-chapter (from chapterOf)', unknownChapter.status === 404 && unknownChapter.json?.code === 'unknown-chapter')

    ok('every rejected request above made zero model calls and left bundle bytes identical',
      env.llm.calls.length === 0 && before !== null && (await env.bytes()).equals(before),
      { calls: env.llm.calls.length })
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
section('F. missing bundle / empty bundle / invalid bundle / missing desk')
{
  const noBundle = await createEnv({ withBundle: false })
  try {
    const res = await noBundle.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '没有包？' })
    ok('no bundle file → 404 unknown-map (not no-doc), no model call, no bundle created',
      res.status === 404 && res.json?.code === 'unknown-map' && noBundle.llm.calls.length === 0
      && (await noBundle.bytes()) === null && (await noBundle.read()).status === 'missing', res.json)
    ok('GET map-ask on a missing bundle is still 405 before any store access',
      (await call(noBundle.service, { path: '/math-figure/map-ask', query: { book: 'book-a', code: 'c01' } })).status === 405)
  } finally {
    await noBundle.cleanup()
  }

  const empty = await createEnv({ withBundle: false })
  try {
    await ST.writeBundle(empty.libraryDir, 'book-a', 'c01', S.createEmptyBundle('book-a', 'c01', HASH, { now: 0 }))
    const before = await empty.bytes()
    const res = await empty.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '空包能问吗？' })
    ok('existing bundle whose atlas has no doc → 409 no-doc (not 404), no model call, bytes unchanged',
      res.status === 409 && res.json?.code === 'no-doc' && empty.llm.calls.length === 0
      && before !== null && (await empty.bytes()).equals(before), res.json)
  } finally {
    await empty.cleanup()
  }

  const invalid = await createEnv()
  try {
    await writeFile(invalid.bundlePath, '{ "format": 1, not valid json', 'utf8')
    const broken = await invalid.bytes()
    const res = await invalid.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '坏包？' })
    ok('corrupt bundle.json → 500 bundle-invalid with a generic message (no path leak), no model call, file untouched',
      res.status === 500 && res.json?.code === 'bundle-invalid' && invalid.llm.calls.length === 0
      && !res.text.includes(invalid.libraryDir) && !res.text.includes('bundle.json')
      && (await invalid.bytes()).equals(broken), res.json)
  } finally {
    await invalid.cleanup()
  }

  const noDesk = await createEnv({ desk: null })
  try {
    const res = await noDesk.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '没有 desk？' })
    ok('missing desk service → 503 unavailable, no model call', res.status === 503 && res.json?.code === 'unavailable'
      && noDesk.llm.calls.length === 0, res.json)
  } finally {
    await noDesk.cleanup()
  }
}

/* ====================================================================== */
section('G. model channel: no model / model failures / timeout; never leaks provider text; never writes')
{
  const noLlm = await createEnv({ llm: null })
  try {
    const before = await noLlm.bytes()
    const res = await noLlm.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '没有模型？' })
    ok('no llm service → 503 no-model, bundle unchanged', res.status === 503 && res.json?.code === 'no-model'
      && before !== null && (await noLlm.bytes()).equals(before), res.json)
  } finally {
    await noLlm.cleanup()
  }

  const noDefault = await createEnv({ defaultModel: null })
  try {
    const res = await noDefault.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '没有默认模型？' })
    ok('llm present but no default model selection → 503 no-model, no llm call',
      res.status === 503 && res.json?.code === 'no-model' && noDefault.llm.calls.length === 0, res.json)
  } finally {
    await noDefault.cleanup()
  }

  const noStream = await createEnv({ llm: { resolveModelInfo: async () => null } })
  try {
    const res = await noStream.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '模型没有 stream？' })
    ok('llm without stream() → 503 no-model', res.status === 503 && res.json?.code === 'no-model', res.json)
  } finally {
    await noStream.cleanup()
  }

  const env = await createEnv()
  try {
    const before = await env.bytes()
    const leak = 'provider exploded at C:\\Users\\secret\\key.txt with token=abc123 and prompt text RAW_PROVIDER_TEXT'
    env.llm.queue(new Error(leak))
    const threw = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '模型抛错？' })
    ok('llm.stream throwing → 502 ask-failed, one call, generic message',
      threw.status === 502 && threw.json?.ok === false && threw.json.code === 'ask-failed'
      && env.llm.calls.length === 1, threw.json)
    ok('thrown provider text/path/token are NOT echoed anywhere in the error response',
      ['secret', 'key.txt', 'token', 'abc123', 'RAW_PROVIDER_TEXT', 'provider exploded', 'C:\\', 'C:/'].every(snippet => !threw.text.includes(snippet)),
      { text: threw.text })
    ok('a model failure writes nothing: bundle bytes identical',
      before !== null && (await env.bytes()).equals(before) && (await env.read()).bundle?.rev === BUNDLE_REV)

    env.llm.queue({ finishError: 'quota exceeded for sk-abcdefghijklmnop at /Users/teacher/private/model.log' })
    const finish = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: 'finish 错误？' })
    ok('finish(reason.kind=error) → 502 ask-failed and no provider text/file path leaks',
      finish.status === 502 && finish.json?.code === 'ask-failed' && env.llm.calls.length === 2
      && ['quota', 'sk-abcdefghijklmnop', '/Users', 'model.log'].every(snippet => !finish.text.includes(snippet)), finish.json)

    env.llm.queue('')
    const empty = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '空回答？' })
    ok('a completed stream with empty text → 502 ask-failed (no empty 200 answer)',
      empty.status === 502 && empty.json?.code === 'ask-failed' && env.llm.calls.length === 3, empty.json)

    ok('all model failures combined left bundle bytes identical', before !== null && (await env.bytes()).equals(before))
  } finally {
    await env.cleanup()
  }

  const slow = await createEnv({ serviceOptions: { askTimeoutMs: 40 } })
  try {
    const before = await slow.bytes()
    slow.llm.queue({ hang: true })
    const started = Date.now()
    const res = await slow.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '会超时吗？' })
    const elapsed = Date.now() - started
    ok('a hanging provider is cut off by the ask timeout → 502 ask-failed with a timeout message',
      res.status === 502 && res.json?.code === 'ask-failed' && String(res.json?.message).includes('超时')
      && elapsed < 2000, { status: res.status, message: res.json?.message, elapsed })
    ok('the timeout aborts the AbortSignal handed to llm.stream and makes exactly one call',
      slow.llm.calls.length === 1 && slow.llm.calls[0]?.signal?.aborted === true)
    ok('a timed-out ask writes nothing', before !== null && (await slow.bytes()).equals(before))
  } finally {
    await slow.cleanup()
  }
}

/* ====================================================================== */
section('H. read-only with a residual `generating` marker: ask must NOT repair/write the bundle')
{
  const env = await createEnv({
    bundleMutator(bundle) {
      // Simulate a process restart: atlas carries an old doc but status is
      // `generating` with no live job. readDisplay() would persist a repair;
      // map-ask must read it as-is and leave every byte alone.
      return {
        ...bundle,
        maps: {
          ...bundle.maps,
          'm-atlas': { ...bundle.maps['m-atlas'], status: 'generating' },
        },
      }
    },
  })
  try {
    const before = await env.bytes()
    env.llm.queue('生成中的图也能只读提问。')
    const res = await env.ask({ mapId: 'm-atlas', nodeId: 'n1', question: '生成中能问吗？' })
    const user = String(env.llm.calls[0]?.messages?.[0]?.content?.[0]?.text ?? '')
    ok('ask still answers on a map marked generating (old doc present)', res.status === 200
      && res.json?.ok === true && res.json.answer === '生成中的图也能只读提问。'
      && res.json.meta?.rev === ATLAS_REV && user.includes('状态：generating'), { status: res.status, json: res.json })
    ok('READ-ONLY: the residual generating marker is NOT normalized/repaired and bundle bytes are identical',
      before !== null && (await env.bytes()).equals(before) && (await env.read()).bundle?.maps?.['m-atlas']?.status === 'generating')
    ok('no job was created for the ask', env.service.activeJobCount() === 0)
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
section('I. route wiring: unknown fields, no-store errors, no creation on a missing bundle')
{
  const env = await createEnv({ withBundle: false })
  try {
    const err = await env.ask({ mapId: 'm-atlas', question: '没有包时？' })
    ok('error responses are no-store JSON with the flat {ok:false, code, message} shape',
      err.status === 404 && err.headers['cache-control'] === 'no-store'
      && String(err.headers['content-type']).startsWith('application/json')
      && err.json?.ok === false && typeof err.json.code === 'string' && typeof err.json.message === 'string')
    ok('an unknown map id never creates the bundle file', (await env.bytes()) === null)
  } finally {
    await env.cleanup()
  }
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`MINDMAP ASK FAILED (${failures})`)
  process.exitCode = 1
} else {
  console.log('mindmap ask ok')
}
