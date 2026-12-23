/**
 * N3: the `/pdfdesk/notebook` route and the `kind: 'absorb'` note task.
 *
 *   node test/note-absorb.test.mjs
 *
 * Plain Node: a temp library with a prefix map, chapter texts and notebooks, a
 * fake agent registry and a fake session reader. Nothing calls a model, OCR or
 * PyMuPDF; the fake agent's output is the session log the runner reads.
 *
 * Groups:
 *   1. the notebook route: GET (present/absent/bad chapter) and POST
 *      add-block/upsert, including the qa field whitelist and every refusal;
 *   2. absorb preconditions: no notebook, unknown address, bad card, no model;
 *   3. a successful absorb: one task, one card, one qa block, the log, the
 *      archived branch and the temporary pending intent;
 *   4. failure paths write nothing: bad output, a wrong address, a duplicate
 *      block;
 *   5. generate/absorb are serialized per chapter (409 busy) while
 *      generate/generate keeps N2's single-flight.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/note-absorb
 */
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CHAPTER_SESSIONS_FORMAT, writeChapterSessions } from '../src/host/chapter-sessions.js'
import { buildSourceRecord } from '../src/host/chapter-source.js'
import { chapterTextPath } from '../src/host/chapter-text.js'
import { resolveChapter } from '../src/host/artifacts.js'
import { createNoteRoutes } from '../src/host/routes/notes.js'
import { emptyNotebook, notebookFile, readNotebook, upsertCard, writeNotebook } from '../src/host/stores/notebook.js'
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

/** A response object `sendJson`/`fail` can write to. */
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
      response.writableEnded = true
      const text = Buffer.isBuffer(body) ? body.toString('utf8') : String(body ?? '')
      try {
        response.json = JSON.parse(text)
      } catch {
        response.text = text
      }
    },
  }
  return response
}

/* ----------------------------------------------------------- fixtures -- */
const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-note-absorb-'))
const dataDir = join(libraryDir, 'plugin-data')
const fragmentDir = join(libraryDir, '分片')
const bookDir = join(fragmentDir, 'book1')
await mkdir(bookDir, { recursive: true })

const GOOD_TEXT = [
  '## 第 1 页',
  '',
  '## 1.1 集合',
  '',
  '定理 1.1 对任意集合 A，都有 A 包含于 A 自身。',
  '',
  '证明 由定义直接得到。 □',
  '',
  '## 第 2 页',
  '',
  '推论 1.2 空集是唯一的。',
].join('\n')

const codes = ['c01', 'c02', 'c03', 'c04', 'c05', 'c06', 'c07']
const pdfPaths = {}
const chapters = []
for (let index = 0; index < codes.length; index += 1) {
  const code = codes[index]
  const from = index * 2 + 1
  const to = from + 1
  const file = `book1_${code}_p${from}-${to}`
  const path = join(bookDir, `${file}.pdf`)
  await writeFile(path, Buffer.from(`%PDF-1.4 note-absorb ${code}`, 'utf8'))
  pdfPaths[code] = path
  chapters.push({ code, title: String(index + 1), file, from, to })
}

const catalog = { books: [{ id: 'book1', dir: 'book1', title: '一本书', chapters }] }
const library = { id: 'lib', name: '测试库', libraryDir, fragmentDir }

for (const code of codes) {
  await mkdir(join(libraryDir, '.pdfdesk', 'cache', 'book1', code), { recursive: true })
  await writeFile(chapterTextPath(libraryDir, 'book1', code), `${GOOD_TEXT}\n`, 'utf8')
  const info = await stat(pdfPaths[code])
  await writeChapterSessions(libraryDir, 'book1', code, {
    format: CHAPTER_SESSIONS_FORMAT,
    base: { id: `base-${code}`, atSeq: 3 },
    pdf: { size: info.size, mtimeMs: Math.round(info.mtimeMs) },
    branches: {},
  })
}

/** Seed one chapter's notebook with one existing card. */
async function seedNotebook(code, blocks) {
  const base = emptyNotebook('book1', code)
  const card = upsertCard(base, {
    address: 's-1.1',
    kind: 'guide',
    title: '§1.1 集合',
    page: 1,
    blocks,
  }, 1000)
  await writeNotebook(library, 'book1', code, card)
}

const GUIDE_BLOCK = { type: 'guide-card', fields: { condition: 'A 是集合', conclusion: 'A 包含于自身' } }
const ANSWER_CARD = {
  address: 's-1.1',
  blocks: [{ type: 'qa', fields: { position: 'p.1', stuck: '为什么要证', answer: '由定义', check: '边界 A=∅' } }],
}
const ABSORB_OUTPUT = JSON.stringify({
  address: 's-1.1',
  blocks: [{ type: 'qa', fields: { position: 'p.1', stuck: '为什么要证', answer: '由定义直接得到', check: 'A=∅ 也成立' } }],
})

await seedNotebook('c01', [GUIDE_BLOCK])
await seedNotebook('c02', [GUIDE_BLOCK])
await seedNotebook('c04', [GUIDE_BLOCK])
await seedNotebook('c05', [GUIDE_BLOCK])
await seedNotebook('c06', [GUIDE_BLOCK])
await seedNotebook('c07', [{ type: 'qa', fields: { answer: '同一句' } }])
// c03 keeps no notebook: the absorb refusal and the empty GET use it.

/* -------------------------------------------------------- fake host -- */
/** One session log built from a model answer. */
function eventsFor(output) {
  return [
    { type: 'user/message', seq: 1, time: 1, data: { message: { content: [{ type: 'text', text: '收入笔记' }] } } },
    { type: 'assistant/chunk', seq: 2, time: 2, data: { turn: 1, step: 1, chunk: { type: 'text-delta', index: 0, text: output } } },
    {
      type: 'assistant/message',
      seq: 3,
      time: 3,
      data: {
        turn: 1,
        step: 1,
        message: { content: [{ type: 'text', text: output }] },
        usage: { inputTokens: 5, outputTokens: 7, totalTokens: 12 },
      },
    },
    { type: 'turn/end', seq: 4, time: 4, data: { reason: { kind: 'completed' } } },
  ]
}

/**
 * Build one route context with fake session services.
 * @param {{ output?: string, agentOptions?: Function, noServices?: boolean }} [options] - harness switches.
 * @returns {object} the harness.
 */
function makeHarness(options = {}) {
  const state = {
    body: null,
    output: options.output ?? '',
    archived: [],
    created: [],
    messages: [],
    pendingPuts: [],
    pendingRemoves: [],
    cancelled: false,
    whenIdle: () => Promise.resolve(),
    sessionId: '',
    events: () => eventsFor(state.output),
  }
  const promptService = { section: () => { state.sectionApplied = true } }
  const agent = {
    id: '',
    ctx: {
      get: name => (name === 'systemPrompt' ? promptService : undefined),
    },
    followup(message) {
      state.messages.push(message)
    },
    whenIdle() {
      return state.whenIdle()
    },
    cancel() {
      state.cancelled = true
    },
  }
  const agents = {
    async create(createOptions) {
      state.created.push(createOptions)
      state.sessionId = createOptions.sessionId
      agent.id = createOptions.sessionId
      if (typeof createOptions.setup === 'function') await createOptions.setup(agent.ctx)
      return { agent }
    },
    get(sessionId) {
      return sessionId === state.sessionId ? agent : null
    },
  }
  const query = {
    async readSession(sessionId) {
      return { sessionId, events: state.events() }
    },
  }
  const workspace = {
    async archiveSession(sessionId, archiveOptions) {
      state.archived.push({ sessionId, archiveOptions })
    },
  }
  const pendingStore = {
    entries: new Map(),
    async put(sessionId, value) {
      state.pendingPuts.push({ sessionId, value })
      pendingStore.entries.set(sessionId, value)
    },
    async get(sessionId) {
      return pendingStore.entries.get(sessionId) ?? null
    },
    async remove(sessionId) {
      state.pendingRemoves.push(sessionId)
      pendingStore.entries.delete(sessionId)
    },
  }
  const services = {
    agents,
    query,
    workspace,
    presets: undefined,
    agentOptions: options.agentOptions ?? (() => ({ provider: 'fake', model: 'fake-model' })),
  }
  const context = {
    config: { dataDir, toolsDir: join(dataDir, 'tools') },
    options: options.noServices === true ? {} : { sessionServices: () => services },
    catalog: async () => catalog,
    activeLibrary: async () => library,
    chapterPdf: async (activeLibrary, book, code) => pdfPaths[code] ?? null,
    pending: pendingStore,
    mutationBody: async (request, response) => state.body,
    chapterFromQuery: async url => {
      const match = resolveChapter(catalog, url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
      return match.ok === true ? match : { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
    },
  }
  const routes = createNoteRoutes(context)
  return {
    state,
    routes,
    services,
    noteRoute: routes.find(route => route.path === '/pdfdesk/note-task'),
    notebookRoute: routes.find(route => route.path === '/pdfdesk/notebook'),
  }
}

/** One route call. */
async function call(harness, route, method, path) {
  const response = fakeResponse()
  const url = new URL(`http://127.0.0.1${path}`)
  await route.handler({ method, headers: {}, socket: { remoteAddress: '127.0.0.1' } }, response, url)
  return response
}

/** POST /note-task for one chapter. */
async function startTask(harness, code, extra = {}) {
  harness.state.body = { book: 'book1', code, ...extra }
  return call(harness, harness.noteRoute, 'POST', '/pdfdesk/note-task')
}

/** Start one absorb for a chapter. */
async function startAbsorb(harness, code, card = ANSWER_CARD) {
  return startTask(harness, code, { kind: 'absorb', card })
}

/** GET one task's status. */
async function getTask(harness, taskId, withLog = false) {
  return call(harness, harness.noteRoute, 'GET', `/pdfdesk/note-task?task=${encodeURIComponent(taskId)}${withLog ? '&log=1' : ''}`)
}

/** Poll a task until it settles. */
async function waitTask(harness, taskId, wanted, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    last = (await getTask(harness, taskId)).json
    if (last !== undefined && last.task !== undefined && last.task.state === wanted) return last.task
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error(`task ${taskId} did not reach ${wanted}: ${JSON.stringify(last)}`)
}

/**
 * Poll a settled task's `log=1` payload until its log file is on disk.
 *
 * Same window as `note-task.test.mjs`: the runner sets the terminal `state`
 * before its `finally` writes the support log, so a GET right after `waitTask`
 * can still read `log: null`. Polling closes it; a timeout throws with the last
 * payload instead of letting a null log pass.
 */
async function waitTaskLog(harness, taskId, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    last = (await getTask(harness, taskId, true)).json
    if (last !== undefined && last !== null && last.log !== undefined && last.log !== null) return last.log
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error(`task ${taskId} had no log within ${timeoutMs}ms: ${JSON.stringify(last)}`)
}

/** The notebook as read from disk. */
async function readChapterNotebook(code) {
  return readNotebook(library, 'book1', code)
}

/** POST /notebook for one chapter. */
async function postNotebook(harness, body) {
  harness.state.body = body
  return call(harness, harness.notebookRoute, 'POST', '/pdfdesk/notebook')
}

/* ------------------------------------------------- notebook GET route -- */
{
  const harness = makeHarness()
  ok('the notes domain gains the notebook route',
    harness.notebookRoute !== undefined, harness.routes.map(route => route.path))

  const found = await call(harness, harness.notebookRoute, 'GET', '/pdfdesk/notebook?book=book1&code=c01')
  ok('GET notebook answers 200 with the notebook',
    found.statusCode === 200 && found.json.ok === true
    && found.json.notebook.book === 'book1' && found.json.notebook.code === 'c01'
    && found.json.notebook.cards.length === 1, found.json)
  ok('the notebook carries its stored card', found.json.notebook.cards[0].address === 's-1.1', found.json.notebook.cards)

  const empty = await call(harness, harness.notebookRoute, 'GET', '/pdfdesk/notebook?book=book1&code=c03')
  ok('a chapter without a notebook file answers an empty notebook, not 404',
    empty.statusCode === 200 && empty.json.ok === true && Array.isArray(empty.json.notebook.cards)
    && empty.json.notebook.cards.length === 0, empty.json)

  const badCode = await call(harness, harness.notebookRoute, 'GET', '/pdfdesk/notebook?book=book1&code=c99')
  ok('an unknown chapter is a 404', badCode.statusCode === 404 && badCode.json.error.code === 'unknown-chapter', badCode.json)
  const badBook = await call(harness, harness.notebookRoute, 'GET', '/pdfdesk/notebook?book=&code=c01')
  ok('an empty book is a 400', badBook.statusCode === 400 && badBook.json.ok === false, badBook.json)
  const put = await call(harness, harness.notebookRoute, 'PUT', '/pdfdesk/notebook')
  ok('the notebook route refuses a PUT with 405',
    put.statusCode === 405 && put.json.error.code === 'method-not-allowed', put.json)
}

/* ------------------------------------------------ notebook POST route -- */
{
  const harness = makeHarness()
  const insert = await postNotebook(harness, {
    action: 'add-block',
    book: 'book1',
    code: 'c01',
    address: 's-1.1',
    block: ANSWER_CARD.blocks[0],
  })
  ok('add-block answers 200 with the stored notebook',
    insert.statusCode === 200 && insert.json.ok === true && insert.json.notebook.cards.length === 1, insert.json)
  const card = insert.json.notebook.cards.find(item => item.address === 's-1.1')
  ok('the insert keeps the existing block', card.blocks.some(block => block.type === 'guide-card'), card.blocks)
  ok('the insert appends the qa block', card.blocks.some(block => block.type === 'qa'), card.blocks)
  ok('the stored qa block keeps its whitelisted fields',
    card.blocks.find(block => block.type === 'qa').fields.answer === '由定义', card.blocks)
  ok('the stored qa block has a Host block id', /^blk-\d+$/u.test(card.blocks.find(block => block.type === 'qa').id),
    card.blocks.find(block => block.type === 'qa'))

  const onDisk = await readChapterNotebook('c01')
  ok('the insert is written to disk', onDisk.cards[0].blocks.some(block => block.type === 'qa'), onDisk.cards[0].blocks)

  const whitelist = await postNotebook(harness, {
    action: 'add-block',
    book: 'book1',
    code: 'c01',
    address: 's-1.1',
    block: { type: 'qa', fields: { condition: '不该出现', answer: '留下' } },
  })
  const whitelisted = whitelist.json?.notebook?.cards?.find(item => item.address === 's-1.1')
  const lastQa = whitelisted === undefined ? null : whitelisted.blocks.filter(block => block.type === 'qa').at(-1)
  ok('a qa block drops the guide-only fields', lastQa !== null && lastQa.fields.condition === undefined
    && lastQa.fields.answer === '留下', lastQa)

  const noCard = await postNotebook(harness, {
    action: 'add-block',
    book: 'book1',
    code: 'c01',
    address: 'thm-thm-1.1',
    block: ANSWER_CARD.blocks[0],
  })
  ok('add-block for a source address with no card is a 400 no-card',
    noCard.statusCode === 400 && noCard.json.error.code === 'no-card', noCard.json)

  const unknown = await postNotebook(harness, {
    action: 'add-block',
    book: 'book1',
    code: 'c01',
    address: 's-9.9',
    block: ANSWER_CARD.blocks[0],
  })
  ok('an address outside the source and the notebook is a 400 bad-card',
    unknown.statusCode === 400 && unknown.json.error.code === 'bad-card', unknown.json)

  const emptyBlock = await postNotebook(harness, {
    action: 'add-block',
    book: 'book1',
    code: 'c01',
    address: 's-1.1',
    block: { type: 'qa', fields: { condition: '只有非白名单字段' } },
  })
  ok('a qa block with only dropped fields is a 400 bad-card',
    emptyBlock.statusCode === 400 && emptyBlock.json.error.code === 'bad-card', emptyBlock.json)

  // N3 pinned "only add-block/upsert"; N5 deliberately adds the three pruning
  // verbs (hide / restore / review) but still refuses purge/delete.
  const hide = await postNotebook(harness, { action: 'hide', book: 'book1', code: 'c01', address: 's-1.1' })
  const review = await postNotebook(harness, { action: 'review', book: 'book1', code: 'c01', address: 's-1.1', result: 'pass' })
  const restore = await postNotebook(harness, { action: 'restore', book: 'book1', code: 'c01', address: 's-1.1' })
  const purge = await postNotebook(harness, { action: 'purge', book: 'book1', code: 'c01', address: 's-1.1' })
  const remove = await postNotebook(harness, { action: 'delete', book: 'book1', code: 'c01', address: 's-1.1' })
  ok('notebook 只暴露 add-block/upsert/hide/restore/review（无 purge）',
    hide.statusCode === 200 && review.statusCode === 200 && restore.statusCode === 200
    && purge.statusCode === 400 && purge.json.error.code === 'invalid-action'
    && remove.statusCode === 400 && remove.json.error.code === 'invalid-action',
    { hide: hide.json, review: review.json, restore: restore.json, purge: purge.json, remove: remove.json })

  const upsert = await postNotebook(harness, { action: 'upsert', book: 'book1', code: 'c01', card: ANSWER_CARD })
  const created = upsert.json?.notebook?.cards?.find(item => item.address === 's-1.1')
  ok('upsert merges into the existing card', upsert.statusCode === 200
    && created.blocks.filter(block => block.type === 'qa').length >= 1, upsert.json)

  const newAddress = await postNotebook(harness, {
    action: 'upsert',
    book: 'book1',
    code: 'c01',
    address: 'thm-thm-1.1',
    blocks: [ANSWER_CARD.blocks[0]],
  })
  const theorem = newAddress.json?.notebook?.cards?.find(item => item.address === 'thm-thm-1.1')
  ok('upsert creates a card at a new source address',
    newAddress.statusCode === 200 && theorem !== undefined && theorem.kind === 'theorem', newAddress.json)

  const badChapter = await postNotebook(harness, { action: 'upsert', book: 'book1', code: 'c99', address: 's-1.1', block: ANSWER_CARD.blocks[0] })
  ok('a mutation for an unknown chapter is a 404',
    badChapter.statusCode === 404 && badChapter.json.error.code === 'unknown-chapter', badChapter.json)
  const badBook = await postNotebook(harness, { action: 'upsert', book: '', code: 'c01', address: 's-1.1', block: ANSWER_CARD.blocks[0] })
  ok('a mutation for an empty book is a 400', badBook.statusCode === 400, badBook.json)
}

/* ------------------------------------------------- absorb refusals -- */
{
  const harness = makeHarness({ output: ABSORB_OUTPUT })
  const noNotebook = await startAbsorb(harness, 'c03')
  ok('a chapter without a notebook is a 409 no-notebook',
    noNotebook.statusCode === 409 && noNotebook.json.error.code === 'no-notebook', noNotebook.json)
  ok('the no-notebook refusal creates no session', harness.state.created.length === 0)

  const badCard = await startAbsorb(harness, 'c02', { address: 's-9.9', blocks: ANSWER_CARD.blocks })
  ok('an unknown card address is a 400 bad-card',
    badCard.statusCode === 400 && badCard.json.error.code === 'bad-card', badCard.json)
  ok('the bad-card refusal creates no session', harness.state.created.length === 0)

  const missingCard = await startTask(harness, 'c02', { kind: 'absorb' })
  ok('an absorb without a card is a 400', missingCard.statusCode === 400, missingCard.json)

  const noModel = makeHarness({ output: ABSORB_OUTPUT, agentOptions: () => null })
  const refused = await startAbsorb(noModel, 'c02')
  ok('a chapter with no model is a 503 no-model',
    refused.statusCode === 503 && refused.json.error.code === 'no-model', refused.json)
  ok('the no-model refusal creates no session', noModel.state.created.length === 0)

  const noServices = makeHarness({ output: ABSORB_OUTPUT, noServices: true })
  const unavailable = await startAbsorb(noServices, 'c02')
  ok('a host without session services answers 503 session-unavailable',
    unavailable.statusCode === 503 && unavailable.json.error.code === 'session-unavailable', unavailable.json)
}

/* ------------------------------------------------- absorb success -- */
{
  const harness = makeHarness({ output: ABSORB_OUTPUT })
  const started = await startAbsorb(harness, 'c02')
  ok('an absorb starts with 202 { ok, taskId }',
    started.statusCode === 202 && started.json.ok === true && String(started.json.taskId).startsWith('note-'), started.json)
  const task = await waitTask(harness, started.json.taskId, 'done')
  ok('the task reports done with kind absorb',
    task.state === 'done' && task.kind === 'absorb' && task.book === 'book1' && task.code === 'c02', task)
  ok('the task exposes the addressed card',
    Array.isArray(task.cards) && task.cards.length === 1 && task.cards[0].address === 's-1.1', task.cards)
  ok('the task records the model token usage', task.usage !== null && task.usage.total === 12, task.usage)

  const notebook = await readChapterNotebook('c02')
  const card = notebook.cards.find(item => item.address === 's-1.1')
  ok('the absorb keeps the existing guide card', card.blocks.some(block => block.type === 'guide-card'), card.blocks)
  ok('the absorb appends exactly one qa block',
    card.blocks.filter(block => block.type === 'qa').length === 1, card.blocks)
  ok('the absorbed qa block carries the answer', card.blocks.find(block => block.type === 'qa').fields.answer === '由定义直接得到', card.blocks)
  ok('the absorbed card keeps the catalogue title and page', card.title === '§1.1 集合' && card.page === 1, card)

  ok('the absorb branch is archived', harness.state.archived.length === 1
    && harness.state.archived[0].archiveOptions.stopActivity === true, harness.state.archived)
  ok('the absorb binds and removes the temporary pending intent',
    harness.state.pendingPuts.length === 1 && harness.state.pendingPuts[0].value.mode === 'guide'
    && harness.state.pendingRemoves.length === 1, { puts: harness.state.pendingPuts, removes: harness.state.pendingRemoves })
  ok('the absorb created one fresh section branch with the guide mode',
    harness.state.created.length === 1 && harness.state.created[0].meta.isSeeded === false, harness.state.created[0])
  ok('the model is asked exactly once', harness.state.messages.length === 1, harness.state.messages.length)
  ok('the prompt carries the card and the notebook projection',
    harness.state.messages[0].content[0].text.includes('"position"')
    && harness.state.messages[0].content[0].text.includes('答疑卡'), harness.state.messages[0].content[0].text.slice(0, 200))

  const log = await waitTaskLog(harness, started.json.taskId)
  ok('the absorb log records kind and address', log.kind === 'absorb' && log.address === 's-1.1', log)
  ok('the absorb log records the written block count', log.cards.blocksWritten === 1
    && log.cards.accepted === 1 && log.archived === true, log.cards)
}

/* --------------------------------------------- absorb failure paths -- */
{
  const harness = makeHarness({ output: '这不是 JSONL' })
  const before = await readFile(notebookFile(library, 'book1', 'c04'), 'utf8')
  const started = await startAbsorb(harness, 'c04')
  const task = await waitTask(harness, started.json.taskId, 'failed')
  const after = await readFile(notebookFile(library, 'book1', 'c04'), 'utf8')
  ok('a non-JSONL absorb fails with bad-jsonl',
    task.state === 'failed' && task.error !== undefined && task.error.code === 'bad-jsonl', task.error)
  ok('a failed absorb writes nothing', before === after)
  ok('a failed absorb is still archived', harness.state.archived.length === 1, harness.state.archived)
}

{
  const wrong = JSON.stringify({ address: 's-9.9', blocks: ANSWER_CARD.blocks })
  const harness = makeHarness({ output: wrong })
  const before = await readFile(notebookFile(library, 'book1', 'c05'), 'utf8')
  const started = await startAbsorb(harness, 'c05')
  const task = await waitTask(harness, started.json.taskId, 'failed')
  const after = await readFile(notebookFile(library, 'book1', 'c05'), 'utf8')
  ok('an answer at another address fails with bad-cards',
    task.state === 'failed' && task.error !== undefined && task.error.code === 'bad-cards', task.error)
  ok('an answer at another address writes nothing', before === after)
}

{
  const duplicate = JSON.stringify({ address: 's-1.1', blocks: [{ type: 'qa', fields: { answer: '同一句' } }] })
  const harness = makeHarness({ output: duplicate })
  const before = await readFile(notebookFile(library, 'book1', 'c07'), 'utf8')
  const started = await startAbsorb(harness, 'c07')
  const task = await waitTask(harness, started.json.taskId, 'done')
  const after = await readFile(notebookFile(library, 'book1', 'c07'), 'utf8')
  ok('an absorb that only repeats the existing block still finishes done', task.state === 'done', task)
  ok('a duplicate qa block writes nothing', before === after)
}

/* -------------------------------------------------- single-flight -- */
{
  let release = null
  const gate = new Promise(resolve => { release = resolve })
  const harness = makeHarness({ output: ABSORB_OUTPUT })
  harness.state.whenIdle = () => gate
  const first = await startAbsorb(harness, 'c06')
  ok('the first absorb starts', first.statusCode === 202, first.json)
  const second = await startAbsorb(harness, 'c06')
  ok('a second absorb while one runs is a 409 busy',
    second.statusCode === 409 && second.json.error.code === 'busy', second.json)
  const generate = await startTask(harness, 'c06', { kind: 'generate' })
  ok('a generate while an absorb runs is a 409 busy',
    generate.statusCode === 409 && generate.json.error.code === 'busy', generate.json)
  release()
  const task = await waitTask(harness, first.json.taskId, 'done')
  ok('the shared absorb finishes once', task.state === 'done' && harness.state.created.length === 1,
    harness.state.created.length)
}

/* ------------------------------- skeleton targets and fresh source -- */
// 2026-12-23: a skeleton answer can pick a source-only address as its target.
// The notebook write must validate that address against the *current* preview
// source, not an older stored source that predates the address.
{
  const harness = makeHarness()
  const staleText = [
    '## 第 1 页',
    '',
    '## 1.1 集合',
    '',
    '定理 1.1 对任意集合 A，都有 A 包含于 A 自身。',
    '',
    '证明 由定义直接得到。 □',
  ].join('\n')
  const stale = buildSourceRecord({
    book: 'book1', code: 'c07', text: staleText, provider: 'text', quality: 'ok', pdf: null,
  })
  await writeSource(library, 'book1', 'c07', { ...stale, updatedAt: 1 })

  const targets = await call(harness, harness.notebookRoute, 'GET', '/pdfdesk/notebook?book=book1&code=c07&targets=1')
  ok('GET notebook?targets=1 returns the current source entries first (not stale stored source)',
    targets.statusCode === 200 && Array.isArray(targets.json?.targets)
    && targets.json.targets.some(item => item.address === 'thm-cor-1.2')
    && targets.json.targets.some(item => item.address === 'thm-thm-1.1')
    && !targets.json.targets.some(item => item.address === 's-1.1'), targets.json?.targets)
  ok('skeleton targets carry a readable label and page',
    targets.json.targets.some(item => item.address === 'thm-cor-1.2'
      && item.label.includes('推论 1.2') && item.page === 2), targets.json.targets)

  const created = await postNotebook(harness, {
    action: 'upsert',
    book: 'book1',
    code: 'c07',
    address: 'thm-cor-1.2',
    block: ANSWER_CARD.blocks[0],
  })
  const card = created.json?.notebook?.cards?.find(item => item.address === 'thm-cor-1.2')
  ok('POST upsert creates a card at a fresh source-only address',
    created.statusCode === 200 && created.json?.ok === true
    && card !== undefined && card.blocks.some(block => block.type === 'qa'), created.json)

  const again = await postNotebook(harness, {
    action: 'upsert',
    book: 'book1',
    code: 'c07',
    address: 'thm-cor-1.2',
    block: ANSWER_CARD.blocks[0],
  })
  const after = again.json?.notebook?.cards?.find(item => item.address === 'thm-cor-1.2')
  ok('a repeated same-address upsert is idempotent ({ duplicate: true }, one block)',
    again.statusCode === 200 && again.json?.duplicate === true
    && after !== undefined && after.blocks.filter(block => block.type === 'qa').length === 1,
    again.json)

  const localOnly = await postNotebook(harness, {
    action: 'upsert',
    book: 'book1',
    code: 'c07',
    address: 'hw-0123456789abcdef',
    block: ANSWER_CARD.blocks[0],
  })
  ok('a local hw-* address is not forced into the source notebook (400 bad-card)',
    localOnly.statusCode === 400 && localOnly.json?.error?.code === 'bad-card'
    && !(localOnly.json?.notebook?.cards ?? []).some(card => card.address === 'hw-0123456789abcdef'),
    localOnly.json)
}

/* ------------------------------------------------------------ teardown -- */
const { resetNoteTasks } = await import('../src/host/note-task.js')
resetNoteTasks()
await rm(libraryDir, { recursive: true, force: true })
console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
