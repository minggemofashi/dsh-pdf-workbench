/**
 * N7a: `/pdfdesk/answer-card`, the on-demand answer card.
 *
 *   node test/answer-card.test.mjs
 *
 * Plain Node: a temp library with one chapter text, a fake agent registry and a
 * fake session reader. Nothing calls a model, OCR or PyMuPDF. The route is
 * exercised through `createNoteRoutes` exactly like the notes tests do:
 *
 *   - a fence already in the answer → 200 `source: 'fence'`, zero agent calls;
 *   - a broken fence / wrong address → 422, and no model is asked;
 *   - no fence → one short fake turn → 200 `source: 'model'`, with the session
 *     archived and the handle disposed;
 *   - a timeout / bad model JSON → 502 / 422, still archived/disposed.
 *
 * Every case also proves the route writes nothing: no notebook, no chapter
 * `sessions.json`, no derived source record.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/answer-card
 */
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ANSWER_PROMPT_TEXT_BYTES, answerCardPrompt, resolveNoteAddress } from '../src/host/answer-card.js'
import { chapterSessionsPath } from '../src/host/chapter-sessions.js'
import { chapterTextPath } from '../src/host/chapter-text.js'
import { createNoteRoutes } from '../src/host/routes/notes.js'
import { notebookFile, readNotebook } from '../src/host/stores/notebook.js'
import { readSource } from '../src/host/stores/source.js'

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
      response.raw = body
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

/** One route call against the notes domain. */
async function call(harness, method, path) {
  const response = fakeResponse()
  const url = new URL(`http://127.0.0.1${path}`)
  await harness.route.handler({ method, headers: {}, socket: { remoteAddress: '127.0.0.1' } }, response, url)
  return response
}

/** POST one answer-card body. */
async function post(harness, body) {
  harness.state.body = body
  return call(harness, 'POST', '/pdfdesk/answer-card')
}

/* ----------------------------------------------------------- fixtures -- */
const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-answer-card-'))
const dataDir = join(libraryDir, 'plugin-data')
const bookDir = join(libraryDir, '分片', 'book1')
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

await mkdir(join(libraryDir, '.pdfdesk', 'cache', 'book1', 'c01'), { recursive: true })
await writeFile(chapterTextPath(libraryDir, 'book1', 'c01'), `${GOOD_TEXT}\n`, 'utf8')

const catalog = {
  books: [{
    id: 'book1',
    dir: 'book1',
    title: '一本书',
    chapters: [
      { code: 'c01', title: '第 1 章', file: 'book1_c01_p1-2', from: 1, to: 2 },
      // c02 has no text.md: the route must refuse the source, not invent one.
      { code: 'c02', title: '第 2 章', file: 'book1_c02_p3-4', from: 3, to: 4 },
    ],
  }],
}
const library = { id: 'lib', name: '测试库', libraryDir, fragmentDir: join(libraryDir, '分片') }

/** The address the fixture text can explain, and its notebook kind. */
const ADDRESS = 's-1.1'
const OTHER_ADDRESS = 'thm-thm-1.1'

/** The four qa fields the short turn is asked for. */
const QA_FIELDS = JSON.stringify({
  position: '定理 1.1',
  stuck: '为什么 A 包含于自身',
  answer: '按定义，任意 x∈A 都推出 x∈A，所以 A⊆A。',
  check: '空集与全集是两个边界。',
})

/** One `pdfdesk-card` fence around a card envelope. */
function fence(body) {
  return ['```pdfdesk-card', body, '```'].join('\n')
}

/** One valid card envelope at `address`. */
function cardBody(address) {
  return JSON.stringify({ address, blocks: [{ type: 'qa', fields: JSON.parse(QA_FIELDS) }] })
}

/** The answer text a 答疑 response would carry. */
const ANSWER = [
  '这道题问的是集合的自反包含。',
  '',
  '要点：按子集定义，∀x(x∈A ⇒ x∈A) 恒真，所以 A⊆A。',
  '',
  '边界：空集同样成立，不需要额外假设。',
].join('\n')

/**
 * A chapter source with the printed items the address resolver must map.
 *
 * `习题 1` appears twice on purpose: a real book restarts exercise numbering
 * per section, and that is the case the resolver must refuse instead of guess.
 */
const RESOLVE_SOURCE = {
  sections: [{ id: 's-4.1', number: '4.1', title: '预备', page: 1 }],
  theorems: [
    { id: 'thm-thm-4.1.1', kind: 'thm', number: '4.1.1', title: '主定理', page: 1 },
    { id: 'thm-lem-4.1.2', kind: 'lem', number: '4.1.2', title: '小引理', page: 1 },
    { id: 'thm-def-4.3.1', kind: 'def', number: '4.3.1', title: '某定义', page: 2 },
    { id: 'thm-exr-1-s2.1', kind: 'exr', number: '1', title: '第一题', page: 3 },
    { id: 'thm-exr-1-s2.3', kind: 'exr', number: '1', title: '第二题', page: 4 },
    // 章首的一串连续例子: one run, numbered 1 to 5, adjacent in chapter order.
    { id: 'thm-ex-1', kind: 'ex', number: '1', title: '第一个例子', page: 1 },
    { id: 'thm-ex-2', kind: 'ex', number: '2', title: '第二个例子', page: 1 },
    { id: 'thm-ex-3', kind: 'ex', number: '3', title: '第三个例子', page: 1 },
    { id: 'thm-ex-4', kind: 'ex', number: '4', title: '第四个例子', page: 2 },
    { id: 'thm-ex-5', kind: 'ex', number: '5', title: '第五个例子', page: 2 },
  ],
  proofs: [],
  figures: [],
  tables: [],
}

/** A chapter that numbers its examples per section: 例 5.1, 例 5.2, 例 5.3. */
const DOTTED_EXAMPLE_SOURCE = {
  theorems: [
    { id: 'thm-ex-5.1', kind: 'ex', number: '5.1', title: '初值问题', page: 5 },
    { id: 'thm-ex-5.2', kind: 'ex', number: '5.2', title: '迭代不收敛', page: 5 },
    { id: 'thm-ex-5.3', kind: 'ex', number: '5.3', title: '解的存在性', page: 6 },
  ],
  proofs: [],
  figures: [],
  tables: [],
}

/** 例 8 and 例 9 are consecutive numbers printed out of chapter order. */
const OUT_OF_ORDER_SOURCE = {
  theorems: [
    { id: 'thm-ex-8', kind: 'ex', number: '8', title: '甲', page: 1 },
    { id: 'thm-ex-10', kind: 'ex', number: '10', title: '乙', page: 2 },
    { id: 'thm-ex-9', kind: 'ex', number: '9', title: '丙', page: 3 },
  ],
  proofs: [],
  figures: [],
  tables: [],
}

/**
 * A book that prints 例 1–3 twice (once per section) and 定理 2.1.1 twice —
 * 卓里奇数分二 c19's shape, where only 例 may be narrowed by an opening phrase.
 */
const REPEATED_SOURCE = {
  theorems: [
    { id: 'thm-ex-1', kind: 'ex', number: '1', title: '第一个例子', page: 1 },
    { id: 'thm-ex-2', kind: 'ex', number: '2', title: '第二个例子', page: 2 },
    { id: 'thm-ex-3', kind: 'ex', number: '3', title: '第三个例子', page: 7 },
    { id: 'thm-thm-2.1.1', kind: 'thm', number: '2.1.1', title: '重复的定理', page: 1 },
    { id: 'thm-ex-1-s2', kind: 'ex', number: '1', title: '第二节又出现的例一', page: 16 },
    { id: 'thm-ex-2-s2', kind: 'ex', number: '2', title: '第二节又出现的例二', page: 17 },
    { id: 'thm-ex-3-s2', kind: 'ex', number: '3', title: '同页又出现的例三', page: 7 },
    { id: 'thm-thm-2.1.1-s2', kind: 'thm', number: '2.1.1', title: '后一处重复的定理', page: 5 },
  ],
  proofs: [],
  figures: [],
  tables: [],
}

/** One reference resolved from the position field only. */
function resolvePosition(position) {
  return resolveNoteAddress({ position, text: '', source: RESOLVE_SOURCE })
}

/* ------------------------------------------------------ address resolver -- */
{
  ok('a 定理 reference resolves to its printed address',
    resolvePosition('定理 4.1.1').address === 'thm-thm-4.1.1', resolvePosition('定理 4.1.1'))
  ok('a 引理 reference keeps its kind',
    resolvePosition('引理 4.1.2').address === 'thm-lem-4.1.2', resolvePosition('引理 4.1.2'))
  ok('a 定义 reference resolves to the definition address',
    resolvePosition('定义 4.3.1').address === 'thm-def-4.3.1', resolvePosition('定义 4.3.1'))
  ok('the label names the printed entry',
    resolvePosition('定理 4.1.1').label.includes('定理 4.1.1'), resolvePosition('定理 4.1.1'))
  ok('a printed number the chapter repeats is refused, not guessed',
    resolvePosition('习题 1').address === '', resolvePosition('习题 1'))
  ok('a field with no numbered reference resolves to nothing',
    resolvePosition('这一步为什么成立？').address === '', resolvePosition('这一步为什么成立？'))
  ok('the position wins over the answer prose',
    resolveNoteAddress({
      position: '定理 4.1.1',
      text: '由引理 4.1.2 可得。',
      source: RESOLVE_SOURCE,
    }).address === 'thm-thm-4.1.1')
  ok('the prose resolves when the position names no numbered item',
    resolveNoteAddress({
      position: '这道题',
      text: '由引理 4.1.2 可得。',
      source: RESOLVE_SOURCE,
    }).address === 'thm-lem-4.1.2')
  ok('two different entries in one field are ambiguous, not guessed',
    resolveNoteAddress({
      text: '定理 4.1.1 与 引理 4.1.2 都用到了。',
      source: RESOLVE_SOURCE,
    }).address === '')
  ok('a run of consecutive examples resolves to its first example',
    resolveNoteAddress({
      text: '章首的 例 1、例 2、例 3、例 4、例 5 都在说明同一件事。',
      source: RESOLVE_SOURCE,
    }).address === 'thm-ex-1')
  ok('... and the label is the first example printed label',
    resolveNoteAddress({
      text: '例 1 与 例 2 各在哪个参数趋零时把式子换成主项。',
      source: RESOLVE_SOURCE,
    }).label.includes('例 1'))
  ok('a single example reference keeps its own address, not the run start',
    resolvePosition('例 2').address === 'thm-ex-2')
  ok('a skipped example number inside one run is still ambiguous',
    resolveNoteAddress({
      text: '例 1 与 例 3 是两回事。',
      source: RESOLVE_SOURCE,
    }).address === '')
  ok('a run that mixes kinds is still ambiguous',
    resolveNoteAddress({
      text: '定理 4.1.1 与 例 2 都要用。',
      source: RESOLVE_SOURCE,
    }).address === '')
  ok('a run of section-numbered examples resolves to its first example',
    resolveNoteAddress({
      text: '例 5.1 与 例 5.2 都在讲初值问题。',
      source: DOTTED_EXAMPLE_SOURCE,
    }).address === 'thm-ex-5.1')
  ok('consecutive numbers printed out of chapter order stay ambiguous',
    resolveNoteAddress({
      text: '例 8 与 例 9 都用到了。',
      source: OUT_OF_ORDER_SOURCE,
    }).address === '')
  ok('a repeated example number under 章首 resolves to the earlier printing',
    resolveNoteAddress({
      text: '章首例 1–5 都在说明同一件事。',
      source: REPEATED_SOURCE,
    }).address === 'thm-ex-1')
  ok('... the same text without the opening phrase stays ambiguous',
    resolveNoteAddress({
      text: '例 1–5 都在说明同一件事。',
      source: REPEATED_SOURCE,
    }).address === '')
  ok('... and repeated examples under 章首 still join their run',
    resolveNoteAddress({
      text: '章首的例 1、例 2、例 3 都在说明同一件事。',
      source: REPEATED_SOURCE,
    }).address === 'thm-ex-1')
  ok('... the tie on one page keeps the earlier index entry',
    resolveNoteAddress({
      text: '章首例 3 也在用。',
      source: REPEATED_SOURCE,
    }).address === 'thm-ex-3')
  ok('a repeated theorem number stays ambiguous even under 章首',
    resolveNoteAddress({
      text: '章首的定理 2.1.1 用到了。',
      source: REPEATED_SOURCE,
    }).address === '')
  ok('the fence position is read when no explicit position is given',
    resolveNoteAddress({
      text: fence(JSON.stringify({
        address: '',
        blocks: [{ type: 'qa', fields: { position: '定义 4.3.1', answer: '按定义。' } }],
      })),
      source: RESOLVE_SOURCE,
    }).address === 'thm-def-4.3.1')
  ok('a source with no entries resolves nothing',
    resolveNoteAddress({ text: '定理 4.1.1', source: null }).address === '')
}

/* ----------------------------------------------------------- fake host -- */
/**
 * The session log of one settled short turn.
 * @param {string} output - the model's answer.
 * @returns {object[]} the events.
 */
function eventsFor(output) {
  return [
    { type: 'user/message', seq: 1, time: 1, data: { message: { content: [{ type: 'text', text: '生成卡片' }] } } },
    {
      type: 'assistant/message',
      seq: 2,
      time: 2,
      data: { turn: 1, step: 1, message: { content: [{ type: 'text', text: output }] } },
    },
    { type: 'turn/end', seq: 3, time: 3, data: { reason: { kind: 'completed' } } },
  ]
}

/**
 * One route context with fake session services.
 * @param {{ output?: string, idle?: () => Promise<void>, agentOptions?: Function, noServices?: boolean, timeoutMs?: number }} [options] - harness switches.
 * @returns {object} the harness.
 */
function makeHarness(options = {}) {
  const state = {
    body: null,
    bodyLimit: 0,
    created: [],
    archived: [],
    disposed: [],
    followups: [],
    cancels: 0,
    output: options.output ?? '',
    sessionId: '',
    idle: options.idle ?? (() => Promise.resolve()),
    agentOptions: options.agentOptions ?? (() => ({ provider: 'fake', model: 'fake-model' })),
  }
  const agent = {
    followup(message) {
      state.followups.push(message)
    },
    whenIdle() {
      return state.idle()
    },
    cancel() {
      state.cancels += 1
    },
  }
  const agents = {
    async create(createOptions) {
      state.created.push(createOptions)
      state.sessionId = createOptions.sessionId
      return {
        agent,
        async dispose() {
          state.disposed.push(createOptions.sessionId)
        },
      }
    },
    get(sessionId) {
      return sessionId === state.sessionId ? agent : null
    },
  }
  const query = {
    async readSession(sessionId) {
      return { sessionId, events: state.output === '' ? eventsFor('') : eventsFor(state.output) }
    },
  }
  const workspace = {
    async archiveSession(sessionId, archiveOptions) {
      state.archived.push({ sessionId, archiveOptions })
    },
  }
  const services = { agents, query, workspace, agentOptions: state.agentOptions }
  const context = {
    config: { dataDir, toolsDir: join(dataDir, 'tools') },
    options: options.noServices === true
      ? {}
      : {
        sessionServices: () => services,
        ...(options.timeoutMs === undefined ? {} : { answerCardTimeoutMs: options.timeoutMs }),
      },
    catalog: async () => catalog,
    activeLibrary: async () => library,
    chapterPdf: async () => null,
    mutationBody: async (request, response, limit) => {
      state.bodyLimit = limit
      return state.body
    },
  }
  const routes = createNoteRoutes(context)
  const route = routes.find(item => item.path === '/pdfdesk/answer-card')
  return { state, routes, route }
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

/** Prove one route call wrote neither a notebook, a sessions.json nor a source record. */
async function writesNothing(label) {
  const notebookOnDisk = await exists(notebookFile(library, 'book1', 'c01'))
  const sessionsOnDisk = await exists(chapterSessionsPath(libraryDir, 'book1', 'c01'))
  const storedSource = await readSource(library, 'book1', 'c01')
  const notebook = await readNotebook(library, 'book1', 'c01')
  ok(`${label}: no notebook file, still an empty notebook`,
    notebookOnDisk === false && Array.isArray(notebook.cards) && notebook.cards.length === 0)
  ok(`${label}: no chapter sessions.json`, sessionsOnDisk === false)
  ok(`${label}: no derived source record`, storedSource === null)
}

/* ------------------------------------------------------- route surface -- */
{
  const harness = makeHarness()
  ok('the notes domain gains the answer-card route',
    harness.route !== undefined && harness.routes.some(item => item.path === '/pdfdesk/answer-card'),
    harness.routes.map(item => item.path))
  const get = await call(harness, 'GET', '/pdfdesk/answer-card')
  ok('answer-card refuses a GET with 405 method-not-allowed',
    get.statusCode === 405 && get.json.ok === false && get.json.error.code === 'method-not-allowed', get.json)
  const missing = await post(harness, { book: 'book1', code: 'c01', text: ANSWER })
  ok('an answer with no address and no numbered reference is a 400 no-address',
    missing.statusCode === 400 && missing.json.error.code === 'no-address', missing.json)
  const badAddress = await post(harness, { book: 'book1', code: 'c01', address: '../escape', text: ANSWER })
  ok('an address with path characters is a 400 bad-address',
    badAddress.statusCode === 400 && badAddress.json.error.code === 'bad-address', badAddress.json)
  const resolved = await post(harness, {
    book: 'book1',
    code: 'c01',
    text: `${ANSWER}\n\n定理 1.1 就是自反包含。\n\n${fence(cardBody(''))}`,
  })
  ok('an empty address is resolved from the answer and the response carries it',
    resolved.statusCode === 200 && resolved.json.ok === true
    && resolved.json.address === 'thm-thm-1.1'
    && resolved.json.card.address === 'thm-thm-1.1', resolved.json)
  ok('the resolved fence path asks no model',
    harness.state.created.length === 0, harness.state.created)
  const noText = await post(harness, { book: 'book1', code: 'c01', address: ADDRESS })
  ok('a missing answer is a 400 bad-text',
    noText.statusCode === 400 && noText.json.error.code === 'bad-text', noText.json)
  const tooLarge = await post(harness, { book: 'book1', code: 'c01', address: ADDRESS, text: 'a'.repeat(21 * 1024) })
  ok('an answer over 20KB is a 413 too-large',
    tooLarge.statusCode === 413 && tooLarge.json.error.code === 'too-large', tooLarge.json)
  const unknownChapter = await post(harness, { book: 'book1', code: 'c99', address: ADDRESS, text: ANSWER })
  ok('an unknown chapter is a 404 unknown-chapter',
    unknownChapter.statusCode === 404 && unknownChapter.json.error.code === 'unknown-chapter', unknownChapter.json)
  const noSource = await post(harness, { book: 'book1', code: 'c02', address: ADDRESS, text: ANSWER })
  ok('a chapter without text is refused as a 409 no-source',
    noSource.statusCode === 409 && noSource.json.error.code === 'no-source', noSource.json)
  ok('the body ceiling is 64KB', harness.state.bodyLimit === 64 * 1024, harness.state.bodyLimit)
  ok('no failure created a session', harness.state.created.length === 0, harness.state.created)
}

/* ------------------------------------------------------- fence: success -- */
{
  const harness = makeHarness()
  const answer = await post(harness, {
    book: 'book1',
    code: 'c01',
    address: ADDRESS,
    text: `${ANSWER}\n\n${fence(cardBody(ADDRESS))}`,
  })
  ok('a valid fence answers 200 { ok, card, source: fence }',
    answer.statusCode === 200 && answer.json.ok === true && answer.json.source === 'fence', answer.json)
  const card = answer.json.card ?? {}
  ok('the card carries the Host-owned id/address/kind',
    card.id === 'card-s-1.1' && card.address === 's-1.1' && card.kind === 'guide', card)
  ok('the card carries the source title and page',
    card.title === '§1.1 集合' && card.page === 1, card)
  ok('the qa block survives validation with its four fields',
    Array.isArray(card.blocks) && card.blocks.length === 1
    && card.blocks[0].type === 'qa'
    && Object.keys(card.blocks[0].fields).sort().join(',') === 'answer,check,position,stuck', card.blocks)
  ok('the fence path never asks a model',
    harness.state.created.length === 0 && harness.state.followups.length === 0, harness.state.created)
  ok('the fence path archives and disposes nothing',
    harness.state.archived.length === 0 && harness.state.disposed.length === 0)
  await writesNothing('fence path')
}

/* --------------------------------------------------- fence: no services -- */
{
  const harness = makeHarness({ noServices: true })
  const answer = await post(harness, {
    book: 'book1',
    code: 'c01',
    address: ADDRESS,
    text: `${ANSWER}\n\n${fence(cardBody(ADDRESS))}`,
  })
  ok('a fence answers even when no session services exist (zero-token path)',
    answer.statusCode === 200 && answer.json.source === 'fence', answer.json)
  ok('... and still created no session', harness.state.created.length === 0)
}

/* --------------------------------------------------------- fence: errors -- */
{
  const cases = [
    {
      name: 'an unclosed fence is a 422 bad-card',
      text: `${ANSWER}\n${['```pdfdesk-card', cardBody(ADDRESS)].join('\n')}`,
      status: 422,
      code: 'bad-card',
    },
    {
      name: 'a fence with broken JSON is a 422 bad-card',
      text: `${ANSWER}\n${fence('{not json')}`,
      status: 422,
      code: 'bad-card',
    },
    {
      name: 'a fence whose block type is unknown is a 422 bad-card',
      text: `${ANSWER}\n${fence(JSON.stringify({ address: ADDRESS, blocks: [{ type: 'nope' }] }))}`,
      status: 422,
      code: 'bad-card',
    },
    {
      name: 'a fence with no blocks is a 422 bad-card',
      text: `${ANSWER}\n${fence(JSON.stringify({ address: ADDRESS, blocks: [] }))}`,
      status: 422,
      code: 'bad-card',
    },
    {
      name: 'an address the chapter does not have is a 422 bad-card',
      text: `${ANSWER}\n${fence(cardBody('s-9.9'))}`,
      status: 422,
      code: 'bad-card',
      address: 's-9.9',
    },
    {
      name: 'a fence written for another address is a 422 address-mismatch',
      text: `${ANSWER}\n${fence(cardBody(OTHER_ADDRESS))}`,
      status: 422,
      code: 'address-mismatch',
    },
  ]
  for (const item of cases) {
    const harness = makeHarness()
    const answer = await post(harness, {
      book: 'book1',
      code: 'c01',
      address: item.address ?? ADDRESS,
      text: item.text,
    })
    ok(item.name,
      answer.statusCode === item.status && answer.json.ok === false && answer.json.error.code === item.code,
      answer.json)
    ok(`${item.name}: no model was called`,
      harness.state.created.length === 0 && harness.state.followups.length === 0, harness.state.created)
  }
  await writesNothing('fence errors')
}

/* --------------------------------------------------------- model: success -- */
{
  const harness = makeHarness({ output: fence(cardBody(ADDRESS)) })
  const answer = await post(harness, { book: 'book1', code: 'c01', address: ADDRESS, text: ANSWER })
  ok('a fence-less answer asks for the card and answers 200 source=model',
    answer.statusCode === 200 && answer.json.ok === true && answer.json.source === 'model', answer.json)
  const card = answer.json.card ?? {}
  ok('the model path returns the same notebook-shaped card',
    card.id === 'card-s-1.1' && card.address === 's-1.1' && card.kind === 'guide'
    && Array.isArray(card.blocks) && card.blocks.length === 1 && card.blocks[0].type === 'qa', card)
  ok('exactly one short session was created', harness.state.created.length === 1, harness.state.created)
  const create = harness.state.created[0] ?? {}
  ok('the short session is preset-free and history-free',
    create.meta !== undefined && create.meta.isSeeded === false
    && create.meta.agentPreset === undefined && create.setup === undefined
    && create.seed === undefined, create)
  ok('the short session runs in the plugin data dir', create.meta.cwd === dataDir, create.meta)
  ok('only provider/model travel as creation options',
    create.agentOptions !== undefined
    && Object.keys(create.agentOptions).sort().join(',') === 'model,provider'
    && create.agentOptions.provider === 'fake' && create.agentOptions.model === 'fake-model',
    create.agentOptions)
  const prompt = harness.state.followups[0] ?? ''
  ok('one followup carries the address and the answer text',
    harness.state.followups.length === 1 && prompt.includes(`地址：${ADDRESS}`) && prompt.includes('自反包含'), prompt.slice(0, 400))
  ok('the prompt asks for the pdfdesk-card fence, the three short qa fields and ≤130 字',
    prompt.includes('pdfdesk-card') && prompt.includes('question / stuck / answer')
    && prompt.includes('不要 position / check') && prompt.includes('130 字')
    && prompt.includes('以「？」结尾') && !prompt.includes('200 字'), prompt.slice(0, 900))
  ok('the prompt stays short (answer clipped to 2KB)',
    Buffer.byteLength(prompt, 'utf8') <= ANSWER_PROMPT_TEXT_BYTES + 1200, Buffer.byteLength(prompt, 'utf8'))
  ok('the short session is archived out of the chat list',
    harness.state.archived.length === 1
    && harness.state.archived[0].sessionId === create.sessionId
    && harness.state.archived[0].archiveOptions.stopActivity === true, harness.state.archived)
  ok('the agent handle is disposed',
    harness.state.disposed.length === 1 && harness.state.disposed[0] === create.sessionId, harness.state.disposed)
  await writesNothing('model path')
}

/* -------------------------------------- model: empty address resolved -- */
{
  const harness = makeHarness({ output: fence(cardBody('thm-cor-1.2')) })
  const answer = await post(harness, {
    book: 'book1',
    code: 'c01',
    text: `${ANSWER}\n\n推论 1.2 说明空集唯一。`,
  })
  ok('a fence-less answer with an empty address resolves it before the short turn',
    answer.statusCode === 200 && answer.json.address === 'thm-cor-1.2'
    && answer.json.card.address === 'thm-cor-1.2', answer.json)
  ok('the short turn is asked for the resolved address',
    (harness.state.followups[0] ?? '').includes('地址：thm-cor-1.2'), harness.state.followups[0])
}

/* ---------------------------------------------------- prompt truncation -- */
{
  const long = { address: ADDRESS, text: '甲'.repeat(4000) }
  const clipped = answerCardPrompt(long)
  ok('a long answer is clipped instead of sent whole', clipped.truncated === true)
  ok('the clipped prompt fits the 2KB budget plus the template',
    Buffer.byteLength(clipped.prompt, 'utf8') <= ANSWER_PROMPT_TEXT_BYTES + 1200,
    Buffer.byteLength(clipped.prompt, 'utf8'))
  const short = answerCardPrompt({ address: ADDRESS, text: ANSWER })
  ok('a short answer is not marked truncated', short.truncated === false)
}

/* --------------------------------------------------------- model: errors -- */
{
  const timeout = makeHarness({ idle: () => new Promise(() => {}), timeoutMs: 30 })
  const timedOut = await post(timeout, { book: 'book1', code: 'c01', address: ADDRESS, text: ANSWER })
  ok('a model turn past the deadline is a 502 card-model-failed',
    timedOut.statusCode === 502 && timedOut.json.error.code === 'card-model-failed', timedOut.json)
  ok('a timed-out turn cancels the agent',
    timeout.state.cancels === 1, timeout.state.cancels)
  ok('a timed-out turn is still archived and disposed',
    timeout.state.archived.length === 1 && timeout.state.disposed.length === 1,
    { archived: timeout.state.archived, disposed: timeout.state.disposed })
  await writesNothing('model timeout')

  const badJson = makeHarness({ output: fence('{oops') })
  const badJsonAnswer = await post(badJson, { book: 'book1', code: 'c01', address: ADDRESS, text: ANSWER })
  ok('broken JSON from the model is a 422 bad-card',
    badJsonAnswer.statusCode === 422 && badJsonAnswer.json.error.code === 'bad-card', badJsonAnswer.json)
  ok('a bad model answer still archives and disposes',
    badJson.state.archived.length === 1 && badJson.state.disposed.length === 1)

  const noFence = makeHarness({ output: '抱歉，我只能用文字回答。' })
  const noFenceAnswer = await post(noFence, { book: 'book1', code: 'c01', address: ADDRESS, text: ANSWER })
  ok('a model answer without the fence is a 422 bad-card',
    noFenceAnswer.statusCode === 422 && noFenceAnswer.json.error.code === 'bad-card', noFenceAnswer.json)

  const wrongAddress = makeHarness({ output: fence(cardBody(OTHER_ADDRESS)) })
  const wrongAnswer = await post(wrongAddress, { book: 'book1', code: 'c01', address: ADDRESS, text: ANSWER })
  ok('a model card at another address is a 422 address-mismatch',
    wrongAnswer.statusCode === 422 && wrongAnswer.json.error.code === 'address-mismatch', wrongAnswer.json)

  const empty = makeHarness({ output: '' })
  const emptyAnswer = await post(empty, { book: 'book1', code: 'c01', address: ADDRESS, text: ANSWER })
  ok('an empty model answer is a 502 card-model-failed',
    emptyAnswer.statusCode === 502 && emptyAnswer.json.error.code === 'card-model-failed', emptyAnswer.json)

  const noModel = makeHarness({ agentOptions: () => null })
  const noModelAnswer = await post(noModel, { book: 'book1', code: 'c01', address: ADDRESS, text: ANSWER })
  ok('a host without a model selection is a 503 no-model',
    noModelAnswer.statusCode === 503 && noModelAnswer.json.error.code === 'no-model', noModelAnswer.json)
  ok('the no-model refusal created no session', noModel.state.created.length === 0)

  const noServices = makeHarness({ noServices: true })
  const noServicesAnswer = await post(noServices, { book: 'book1', code: 'c01', address: ADDRESS, text: ANSWER })
  ok('a host without session services is a 503 session-unavailable',
    noServicesAnswer.statusCode === 503 && noServicesAnswer.json.error.code === 'session-unavailable', noServicesAnswer.json)

  await writesNothing('model errors')
}

/* ------------------------------------------------------------------ end -- */
await rm(libraryDir, { recursive: true, force: true })

console.log('')
console.log(`${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exitCode = 1
