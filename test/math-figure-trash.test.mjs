/**
 * Recycle bin, notebook targets/usedIn and per-request AI model choice for the
 * companion illustration workbench.
 *
 *   node test/math-figure-trash.test.mjs
 *
 * Uses a temp library, a fake workbench context and a controllable clock; no
 * network, real user library, DSH host or browser is touched. Pins:
 *   - GET /figures → {items(+live usedIn), targets(from notebook.cards), trashCount};
 *   - POST /trash is a soft delete (keeps JSON/SVG/status), refuses referenced
 *     figures with 409 used-in-note and busy/generating ones with 409 job-in-progress;
 *   - GET /trash → {items(+deletedAt,expiresAt,remainingMs), ttlMs}, purges expired rows;
 *   - POST /restore keeps the same id/status/files, refuses expiry with 410
 *     trash-expired (and purges), and never writes the notebook;
 *   - GET /figure and GET /job answer 404 for recycled rows, POST /save 409;
 *   - the TTL survives refreshes/restarts; a legacy record without deletedAt works;
 *   - `/generate` `choice` pinned/follow/invalid-fallback works for sync,
 *     background, revise and retry without touching the global default;
 *   - the generation prompt encourages KaTeX and no longer forbids LaTeX/KaTeX.
 */
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  ILLUSTRATION_TRASH_TTL_MS,
  createIllustrationService,
} from '../packages/math-figure/src/illustration-service.js'
import { ILLUSTRATION_SCHEMA_VERSION } from '../packages/math-figure/src/illustration/index.js'
import {
  figurePaths,
  setFigureJob,
  trashFigure as trashStoredFigure,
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
  for (let index = 0; index < 1000; index += 1) {
    const value = await fn()
    if (value) return value
    await wait(5)
  }
  throw new Error(`timeout waiting for ${label}`)
}

async function exists(path) {
  return stat(path).then(() => true, () => false)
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

/**
 * A fake `llm.stream`: queued replies win; otherwise each call waits for the
 * test to call respond()/fail(). `calls` keeps the exact provider/model/options
 * the service sent.
 */
function createManualLlm() {
  const calls = []
  const infoCalls = []
  const replies = []
  const pending = []
  const llm = {
    calls,
    infoCalls,
    pending,
    replies,
    async resolveModelInfo(provider, model) {
      infoCalls.push({ provider, model })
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
      if (next === undefined) throw new Error('no model call waiting for a reply')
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
    // HTML / plain-text responses are expected on the UI fallback paths.
  }
  return { status: response.statusCode, headers: response.headers, text, json }
}

function initialCards() {
  return [
    {
      id: 'card-thm-1.1',
      address: 'thm-1.1',
      kind: 'theorem',
      title: '定理 1.1',
      page: 2,
      blocks: [
        { id: 'blk-1', type: 'guide-card', title: '直接推出', text: '目标卡片独有文本_ZETA：已知 A，推出 B。' },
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
    {
      id: 'card-ex-1.3',
      address: 'ex-1.3',
      kind: 'example',
      title: '例题 1.3',
      page: 5,
      blocks: [],
    },
    {
      id: 'card-rm-1.4',
      address: 'rm-1.4',
      kind: 'theorem',
      blocks: [{ id: 'blk-4', type: 'guide-gap', text: '没有标题的卡片。' }],
    },
  ]
}

async function createEnv(options = {}) {
  const work = await mkdtemp(join(tmpdir(), 'math-figure-trash-'))
  const libraryDir = join(work, 'library')
  const packagesDir = join(work, 'packages')
  await mkdir(libraryDir, { recursive: true })
  await mkdir(packagesDir, { recursive: true })
  const library = { id: 'lib-trash', name: '测试书库', libraryDir }
  const notebook = { format: 1, cards: initialCards() }
  const source = { format: 1, book: 'book-a', code: 'c01', sections: [], theorems: [], proofs: [], figures: [], tables: [] }
  let now = options.startAt ?? 1_700_000_000_000
  const clock = () => now
  let selection = { provider: 'default-provider', model: 'default-model' }
  let selectionReads = 0
  const llm = createManualLlm()
  const desk = {
    async chapterContext(book, code) {
      if (book === 'book-a' && code === 'c01') {
        return {
          ok: true,
          library,
          book: { id: 'book-a', title: '线性代数' },
          chapter: { code: 'c01', title: '第一章' },
          notebook,
          source,
        }
      }
      return { ok: false, code: 'unknown-chapter', message: `书库里没有 ${book} ${code}` }
    },
  }
  const ctx = {
    get(name) {
      if (name === 'pdfdesk') return desk
      if (name === 'llm') return llm
      if (name === 'agentDefaultModel') {
        return {
          currentSelection: () => {
            selectionReads += 1
            return selection
          },
        }
      }
      return undefined
    },
  }
  const serviceOptions = {
    packagesDir,
    clock,
    ...(options.ttlMs === undefined ? {} : { ttlMs: options.ttlMs }),
  }
  const service = createIllustrationService(ctx, serviceOptions)

  const list = (book = 'book-a', code = 'c01', target = service) => call(target, {
    path: '/math-figure/figures', query: { book, code },
  })
  const getFigure = (id, target = service) => call(target, {
    path: '/math-figure/figure', query: { book: 'book-a', code: 'c01', id },
  })
  const getJob = (id, target = service) => call(target, {
    path: '/math-figure/job', query: { book: 'book-a', code: 'c01', id },
  })
  const save = (doc, target = service, extra = {}) => call(target, {
    method: 'POST', path: '/math-figure/save', body: { book: 'book-a', code: 'c01', doc, ...extra },
  })
  const trash = (id, target = service) => call(target, {
    method: 'POST', path: '/math-figure/trash', body: { book: 'book-a', code: 'c01', id },
  })
  const restore = (id, target = service) => call(target, {
    method: 'POST', path: '/math-figure/restore', body: { book: 'book-a', code: 'c01', id },
  })
  const trashList = (target = service) => call(target, {
    path: '/math-figure/trash', query: { book: 'book-a', code: 'c01' },
  })
  const start = (body, target = service) => call(target, {
    method: 'POST', path: '/math-figure/generate', body,
  })
  const waitJob = async (id, target = service, states = ['done', 'failed']) => {
    for (let index = 0; index < 1000; index += 1) {
      const response = await getJob(id, target)
      if (response.json && response.json.ok === true && states.includes(response.json.job.state)) return response
      await wait(5)
    }
    throw new Error(`timeout waiting for job ${id} in ${states.join('/')}`)
  }
  return {
    work,
    libraryDir,
    library,
    packagesDir,
    notebook,
    llm,
    service,
    ctx,
    list,
    getFigure,
    getJob,
    save,
    trash,
    restore,
    trashList,
    start,
    waitJob,
    now: () => now,
    advance(ms) { now += ms },
    currentSelection: () => selection,
    setDefaultSelection(next) { selection = next },
    selectionReads: () => selectionReads,
    newService() { return createIllustrationService(ctx, serviceOptions) },
    async cleanup() {
      await rm(work, { recursive: true, force: true })
    },
  }
}

/* ====================================================================== */
/* A. /figures targets and usedIn truth from the notebook                  */
/* ====================================================================== */
{
  const env = await createEnv({ ttlMs: 60000 })
  try {
    ok('the exported recycle TTL is five minutes', ILLUSTRATION_TRASH_TTL_MS === 300000)
    const A = 'fig-aaaaaaaaaaaaaaaa'
    const B = 'fig-bbbbbbbbbbbbbbbb'
    const savedA = await env.save(argumentDoc({ id: A, title: '被引用的图' }))
    const savedB = await env.save(argumentDoc({ id: B, title: '没被引用的图' }))
    ok('the usedIn fixture figures save as normal drafts',
      savedA.status === 200 && savedB.status === 200 && savedA.json.figure.status === 'draft')
    const rawA = JSON.parse(await readFile(figurePaths(env.library, 'book-a', 'c01', A).json, 'utf8'))
    ok('a freshly saved draft has no deletedAt key (the field stays optional)',
      rawA.deletedAt === undefined && rawA.status === 'draft')

    const thm = env.notebook.cards[0]
    const def = env.notebook.cards[1]
    thm.blocks.push(
      { id: 'blk-fig-1', type: 'figure', title: '图一', text: `![图](${A}.svg)` },
      { id: 'blk-fig-2', type: 'figure', title: '图二', text: `![图二](../${A}.svg "标题")` },
      { id: 'blk-note', type: 'guide-card', text: `这里提到 ${A}.svg 但不是 figure 块` },
    )
    // A hidden card and a block prune tombstone both keep the block in `cards`:
    // it still counts as a real insertion.
    def.hidden = true
    def.blocks.push({ id: 'blk-fig-3', type: 'figure', title: '隐藏卡里的图', text: `![图](${A}.svg)` })
    env.notebook.prune = [{ cardId: 'card-def-1.2', blockId: 'blk-fig-3', at: 1, action: 'hide' }]

    const gallery = await env.list()
    const itemA = gallery.json.items.find(item => item.id === A)
    const itemB = gallery.json.items.find(item => item.id === B)
    ok('every /figures item carries live usedIn from the figure blocks that reference <id>.svg',
      gallery.status === 200 && gallery.json.ok === true
      && Array.isArray(itemA.usedIn) && itemA.usedIn.length === 3
      && itemA.usedIn[0].address === 'thm-1.1' && itemA.usedIn[0].blockId === 'blk-fig-1'
      && itemA.usedIn[0].title === '图一' && itemA.usedIn[0].cardTitle === '定理 1.1'
      && itemA.usedIn[1].address === 'thm-1.1' && itemA.usedIn[1].blockId === 'blk-fig-2'
      && itemA.usedIn[1].title === '图二' && itemA.usedIn[1].cardTitle === '定理 1.1'
      && itemA.usedIn[2].address === 'def-1.2' && itemA.usedIn[2].blockId === 'blk-fig-3'
      && itemA.usedIn[2].cardTitle === '定义 1.2', itemA)
    ok('a non-figure block mentioning the filename and an unreferenced figure are not usedIn',
      itemA.usedIn.every(entry => entry.blockId !== 'blk-note')
      && Array.isArray(itemB.usedIn) && itemB.usedIn.length === 0, itemB)
    ok('/figures targets come from notebook.cards in order with {address,title,page,kind}; hidden cards stay; no source-only entries',
      JSON.stringify(gallery.json.targets) === JSON.stringify([
        { address: 'thm-1.1', title: '定理 1.1', page: 2, kind: 'theorem' },
        { address: 'def-1.2', title: '定义 1.2', page: 0, kind: 'definition' },
        { address: 'ex-1.3', title: '例题 1.3', page: 5, kind: 'example' },
        { address: 'rm-1.4', title: '', page: 0, kind: 'theorem' },
      ]), gallery.json.targets)
    ok('/figures reports trashCount 0 and never leaks doc/svg on items',
      gallery.json.trashCount === 0
      && itemA.doc === undefined && itemA.svg === undefined
      && itemB.doc === undefined && itemB.svg === undefined)

    const fullA = await env.getFigure(A)
    ok('GET /figure also returns live usedIn (including hidden-block references)',
      fullA.status === 200 && Array.isArray(fullA.json.figure.usedIn) && fullA.json.figure.usedIn.length === 3)
    const fullB = await env.getFigure(B)
    ok('GET /figure for an unreferenced figure returns an explicit usedIn: []',
      fullB.status === 200 && Array.isArray(fullB.json.figure.usedIn) && fullB.json.figure.usedIn.length === 0)
    const savedC = await env.save(argumentDoc({ id: 'fig-cccccccccccccccc', title: '保存响应' }))
    ok('POST /save returns the figure with a live usedIn array',
      savedC.status === 200 && Array.isArray(savedC.json.figure.usedIn)
      && savedC.json.figure.usedIn.length === 0)

    // usedIn is the actual notebook truth, recomputed on each request.
    thm.blocks = thm.blocks.filter(block => block.id !== 'blk-fig-2')
    const afterRemove = await env.list()
    const afterRemoveA = afterRemove.json.items.find(item => item.id === A)
    ok('usedIn is recomputed from the notebook on every request (removing one block drops one usage)',
      afterRemoveA.usedIn.length === 2
      && afterRemoveA.usedIn.map(entry => entry.blockId).join(',') === 'blk-fig-1,blk-fig-3',
      afterRemoveA.usedIn)
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* B. soft delete, restore, refusal codes and legacy delete                */
/* ====================================================================== */
{
  const env = await createEnv()
  try {
    const A = 'fig-aaaaaaaaaaaaaaaa'
    const seeded = await env.save(argumentDoc({ id: A, title: '已确认图' }), env.service, { status: 'confirmed' })
    ok('the confirmed seed saves as before', seeded.status === 200 && seeded.json.figure.status === 'confirmed')
    const pathsA = figurePaths(env.library, 'book-a', 'c01', A)
    const jsonBefore = await readFile(pathsA.json, 'utf8')
    const svgBefore = await readFile(pathsA.svg, 'utf8')
    ok('the seeded record is a draft/confirmed record without a deletedAt field',
      JSON.parse(jsonBefore).deletedAt === undefined && JSON.parse(jsonBefore).status === 'confirmed')

    // Insert a real figure block pointing at A.
    env.notebook.cards[0].blocks.push({
      id: 'blk-fig-1', type: 'figure', title: '已确认图', text: `![图](${A}.svg)`,
    })
    const refused = await env.trash(A)
    ok('POST /trash refuses a figure still referenced by a notebook figure block with 409 used-in-note',
      refused.status === 409 && refused.json?.ok === false && refused.json.error.code === 'used-in-note'
      && refused.json.error.message.includes('笔记'), refused.json)
    ok('the used-in-note refusal changes nothing (still listed, no deletedAt, files intact)',
      JSON.parse(await readFile(pathsA.json, 'utf8')).deletedAt === undefined
      && (await env.list()).json.items.some(item => item.id === A)
      && (await env.getFigure(A)).status === 200)

    env.notebook.prune = [{ cardId: 'card-thm-1.1', blockId: 'blk-fig-1', at: 1, action: 'hide' }]
    const hiddenRefused = await env.trash(A)
    ok('a hidden (pruned) figure block still counts as usedIn and still blocks trash',
      hiddenRefused.status === 409 && hiddenRefused.json.error.code === 'used-in-note'
      && (await env.list()).json.items.find(item => item.id === A).usedIn.length === 1)

    env.notebook.cards[0].blocks = env.notebook.cards[0].blocks.filter(block => block.id !== 'blk-fig-1')
    env.notebook.prune = []
    const trashed = await env.trash(A)
    ok('POST /trash soft-deletes: 200 {ok, figure, expiresAt} keeps the same id/status and stamps deletedAt',
      trashed.status === 200 && trashed.json.ok === true
      && trashed.json.figure.id === A && trashed.json.figure.status === 'confirmed'
      && trashed.json.figure.deletedAt === env.now()
      && trashed.json.expiresAt === env.now() + ILLUSTRATION_TRASH_TTL_MS
      && trashed.json.figure.doc === undefined && trashed.json.figure.svg === undefined, trashed.json)
    const jsonTrashed = JSON.parse(await readFile(pathsA.json, 'utf8'))
    const svgAfter = await readFile(pathsA.svg, 'utf8')
    ok('soft delete keeps JSON, document, SVG and status on disk',
      jsonTrashed.deletedAt === env.now() && jsonTrashed.status === 'confirmed'
      && jsonTrashed.doc.title === '已确认图' && svgAfter === svgBefore
      && await exists(pathsA.json) && await exists(pathsA.svg))

    const gallery = await env.list()
    ok('/figures hides recycled rows, reports trashCount and still lists targets',
      gallery.json.items.length === 0 && gallery.json.trashCount === 1
      && gallery.json.targets.length === 4, gallery.json)
    const trashList = await env.trashList()
    const row = trashList.json.items[0]
    ok('GET /trash lists {id,kind,title,status,deletedAt,expiresAt,remainingMs} and ttlMs',
      trashList.status === 200 && trashList.json.ok === true
      && trashList.json.ttlMs === ILLUSTRATION_TRASH_TTL_MS
      && trashList.json.items.length === 1 && row.id === A && row.kind === 'argument'
      && row.title === '已确认图' && row.status === 'confirmed'
      && row.deletedAt === env.now() && row.expiresAt === env.now() + ILLUSTRATION_TRASH_TTL_MS
      && row.remainingMs === ILLUSTRATION_TRASH_TTL_MS, trashList.json)
    const figAfterTrash = await env.getFigure(A)
    const jobAfterTrash = await env.getJob(A)
    ok('GET /figure and GET /job treat a recycled figure as missing (404 figure-not-found)',
      figAfterTrash.status === 404 && figAfterTrash.json.error.code === 'figure-not-found'
      && jobAfterTrash.status === 404 && jobAfterTrash.json.error.code === 'figure-not-found')
    const saveTrashed = await env.save(argumentDoc({ id: A, title: '试图覆盖回收站' }))
    ok('POST /save refuses a recycled figure with 409 figure-trashed and leaves the record untouched',
      saveTrashed.status === 409 && saveTrashed.json.error.code === 'figure-trashed'
      && JSON.parse(await readFile(pathsA.json, 'utf8')).deletedAt === env.now(), saveTrashed.json)
    const trashAgain = await env.trash(A)
    ok('POST /trash on an already recycled figure is 404 already-trashed',
      trashAgain.status === 404 && trashAgain.json.error.code === 'already-trashed')

    const restored = await env.restore(A)
    ok('POST /restore within TTL clears deletedAt and keeps the same id/status (metadata response)',
      restored.status === 200 && restored.json.ok === true && restored.json.figure.id === A
      && restored.json.figure.status === 'confirmed' && restored.json.figure.deletedAt === undefined
      && restored.json.figure.doc === undefined, restored.json)
    const jsonRestored = JSON.parse(await readFile(pathsA.json, 'utf8'))
    const fullRestored = await env.getFigure(A)
    ok('the restored figure is listed/readable again with its original status, document and SVG',
      jsonRestored.deletedAt === undefined && fullRestored.status === 200
      && fullRestored.json.figure.status === 'confirmed'
      && fullRestored.json.figure.doc.title === '已确认图'
      && fullRestored.json.figure.svg === svgBefore
      && (await env.list()).json.items.length === 1 && (await env.list()).json.trashCount === 0)
    ok('restore does not write blocks: usedIn stays [] so a restored confirmed figure can be inserted again',
      fullRestored.json.figure.usedIn.length === 0
      && (await env.list()).json.items[0].usedIn.length === 0
      && (await env.list()).json.items[0].status === 'confirmed'
      && env.notebook.cards.every(card => card.blocks.every(block => block.type !== 'figure' || !String(block.text).includes(`${A}.svg`))))
    const restoreActive = await env.restore(A)
    ok('POST /restore on a figure not in the trash is 404 not-in-trash',
      restoreActive.status === 404 && restoreActive.json.error.code === 'not-in-trash')

    // Trash permits re-insertion after the block is removed, then the figure
    // can be recycled again (the status flip is not what blocks it).
    env.notebook.cards[0].blocks.push({ id: 'blk-fig-2', type: 'figure', title: '再插一次', text: `![图](${A}.svg)` })
    const againListed = await env.list()
    ok('a restored confirmed figure becomes usedIn again only when a new figure block references it',
      againListed.json.items[0].usedIn.length === 1 && againListed.json.items[0].usedIn[0].blockId === 'blk-fig-2')
    env.notebook.cards[0].blocks = env.notebook.cards[0].blocks.filter(block => block.id !== 'blk-fig-2')
    const secondTrash = await env.trash(A)
    ok('after the block is removed again the same figure can be recycled again', secondTrash.status === 200)

    const hard = await call(env.service, {
      method: 'POST', path: '/math-figure/delete', body: { book: 'book-a', code: 'c01', id: A },
    })
    ok('legacy POST /delete still hard-deletes JSON and SVG (even while recycled)',
      hard.status === 200 && hard.json.ok === true
      && !(await exists(pathsA.json)) && !(await exists(pathsA.svg)))
    const restoreGone = await env.restore(A)
    const trashGone = await env.trash(A)
    ok('after a hard delete, restore and trash both answer 404 figure-not-found',
      restoreGone.status === 404 && restoreGone.json.error.code === 'figure-not-found'
      && trashGone.status === 404 && trashGone.json.error.code === 'figure-not-found')

    // An old confirmed record written before `deletedAt` existed: no schema bump.
    const legacyId = 'fig-9999999999999999'
    const legacyDoc = argumentDoc({ id: legacyId, title: '旧版存档' })
    const legacyPaths = figurePaths(env.library, 'book-a', 'c01', legacyId)
    await writeFile(legacyPaths.json, `${JSON.stringify({
      format: 1, id: legacyId, kind: 'argument', title: '旧版存档', status: 'confirmed',
      address: 'thm-1.1', book: 'book-a', code: 'c01', doc: legacyDoc,
      width: 120, height: 80, createdAt: 1700000000000, updatedAt: 1700000000001,
    }, null, 2)}\n`, 'utf8')
    await writeFile(legacyPaths.svg, '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"></svg>', 'utf8')
    const legacyList = await env.list()
    ok('a legacy confirmed record with no deletedAt key is still listed/readable with usedIn []',
      legacyList.json.items.length === 1 && legacyList.json.items[0].id === legacyId
      && legacyList.json.items[0].usedIn.length === 0
      && (await env.getFigure(legacyId)).status === 200)
    const legacyTrash = await env.trash(legacyId)
    const legacyRestore = await env.restore(legacyId)
    ok('a legacy record can be soft-deleted and restored without losing status/document/SVG',
      legacyTrash.status === 200 && legacyTrash.json.figure.status === 'confirmed'
      && legacyRestore.status === 200 && legacyRestore.json.figure.status === 'confirmed'
      && (await env.getFigure(legacyId)).json.figure.doc.title === '旧版存档'
      && (await env.getFigure(legacyId)).json.figure.svg.includes('<svg'))

    // Route guards for the two new POST endpoints.
    const crossTrash = await call(env.service, {
      method: 'POST', path: '/math-figure/trash',
      headers: { origin: 'https://evil.example' },
      body: { book: 'book-a', code: 'c01', id: legacyId },
    })
    const crossRestore = await call(env.service, {
      method: 'POST', path: '/math-figure/restore',
      headers: { origin: 'https://evil.example' },
      body: { book: 'book-a', code: 'c01', id: legacyId },
    })
    ok('POST /trash and POST /restore are same-origin fenced', crossTrash.status === 403
      && crossTrash.json.error.code === 'cross-origin' && crossRestore.status === 403
      && crossRestore.json.error.code === 'cross-origin')
    const badIdTrash = await call(env.service, {
      method: 'POST', path: '/math-figure/trash', body: { book: 'book-a', code: 'c01', id: '../evil' },
    })
    ok('POST /trash validates the id (400 invalid-id) before touching any path',
      badIdTrash.status === 400 && badIdTrash.json.error.code === 'invalid-id')
    const victim = join(env.work, 'victim.json')
    await writeFile(victim, '{"keep":true}', 'utf8')
    const directTraversal = await trashStoredFigure(env.libraryDir, 'book-a', 'c01', '../victim')
    ok('store-level trash refuses traversal ids and leaves outside files untouched',
      directTraversal === null && await exists(victim))
    const wrongMethodTrash = await call(env.service, { method: 'PUT', path: '/math-figure/trash', body: {} })
    const wrongMethodRestore = await call(env.service, {
      method: 'GET', path: '/math-figure/restore', query: { book: 'book-a', code: 'c01', id: legacyId },
    })
    ok('PUT /trash and GET /restore answer a JSON 405 method-not-allowed',
      wrongMethodTrash.status === 405 && wrongMethodTrash.json.error.code === 'method-not-allowed'
      && wrongMethodRestore.status === 405 && wrongMethodRestore.json.error.code === 'method-not-allowed')
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* C. TTL: countdown, purge on list, expired restore, boundary             */
/* ====================================================================== */
{
  const env = await createEnv({ ttlMs: 5000 })
  try {
    const A = 'fig-1111111111111111'
    const B = 'fig-2222222222222222'
    await env.save(argumentDoc({ id: A, title: '先删的图' }))
    await env.save(argumentDoc({ id: B, title: '后删的图' }))
    const t0 = env.now()
    const trashedA = await env.trash(A)
    env.advance(1000)
    const trashedB = await env.trash(B)
    const t1 = env.now()
    ok('the injected TTL is honoured: expiresAt = deletedAt + ttlMs',
      trashedA.json.expiresAt === t0 + 5000 && trashedB.json.expiresAt === t1 + 5000)

    const listed = await env.trashList()
    ok('GET /trash reports the injected ttlMs and server-side remainingMs per item',
      listed.json.ttlMs === 5000 && listed.json.items.length === 2
      && listed.json.items[0].id === B && listed.json.items[0].remainingMs === 5000
      && listed.json.items[1].id === A && listed.json.items[1].remainingMs === 4000, listed.json)

    env.advance(3999) // now t0+4999
    const near = await env.trashList()
    ok('remainingMs counts down from the server clock (1ms left for the older item)',
      near.json.items.find(item => item.id === A).remainingMs === 1
      && near.json.items.find(item => item.id === B).remainingMs === 1001, near.json)

    env.advance(1) // now t0+5000: A expires exactly; B still has 1000ms
    const pathsA = figurePaths(env.library, 'book-a', 'c01', A)
    const pathsB = figurePaths(env.library, 'book-a', 'c01', B)
    // Restore is the first call after expiry (no prior GET /trash purge): the
    // 410 must purge the files itself.
    const restoreExpired = await env.restore(A)
    ok('POST /restore after expiry is 410 trash-expired and the files stay purged',
      restoreExpired.status === 410 && restoreExpired.json.error.code === 'trash-expired'
      && !(await exists(pathsA.json)) && !(await exists(pathsA.svg)), restoreExpired.json)
    const restoreAfterPurge = await env.restore(A)
    ok('a purged figure can no longer be restored (404 figure-not-found)',
      restoreAfterPurge.status === 404 && restoreAfterPurge.json.error.code === 'figure-not-found')
    const afterExpiry = await env.trashList()
    ok('GET /trash after the expired restore lists only the live item with its remainingMs',
      afterExpiry.json.items.length === 1 && afterExpiry.json.items[0].id === B
      && afterExpiry.json.items[0].remainingMs === 1000
      && await exists(pathsB.json) && await exists(pathsB.svg), afterExpiry.json)

    env.advance(999) // B has 1ms left
    const lastChance = await env.trashList()
    ok('one millisecond before expiry the remaining row is still listed with remainingMs 1',
      lastChance.json.items.length === 1 && lastChance.json.items[0].id === B
      && lastChance.json.items[0].remainingMs === 1, lastChance.json)
    const restoreLive = await env.restore(B)
    ok('POST /restore one millisecond before expiry succeeds and keeps the original status',
      restoreLive.status === 200 && restoreLive.json.figure.id === B
      && restoreLive.json.figure.status === 'draft' && restoreLive.json.figure.deletedAt === undefined)

    // GET /trash itself purges an expired row before listing.
    const C = 'fig-3333333333333333'
    await env.save(argumentDoc({ id: C, title: '列表时过期' }))
    await env.trash(C)
    env.advance(5000)
    const purgedByList = await env.trashList()
    ok('GET /trash purges expired rows before listing (files gone, no stale item)',
      purgedByList.json.items.length === 0
      && !(await exists(figurePaths(env.library, 'book-a', 'c01', C).json))
      && !(await exists(figurePaths(env.library, 'book-a', 'c01', C).svg)), purgedByList.json)

    // /figures also purges expired rows and never counts them in trashCount.
    const D = 'fig-4444444444444444'
    await env.save(argumentDoc({ id: D, title: '过期的图库计数' }))
    await env.trash(D)
    env.advance(5000) // now D is exactly expired
    const gallery = await env.list()
    ok('/figures purges expired trash too: trashCount excludes it and its files are gone',
      gallery.json.trashCount === 0 && gallery.json.items.length === 1 && gallery.json.items[0].id === B
      && !(await exists(figurePaths(env.library, 'book-a', 'c01', D).json))
      && !(await exists(figurePaths(env.library, 'book-a', 'c01', D).svg)), gallery.json)

    // Expiry boundary for restore directly, without a prior list.
    const E = 'fig-5555555555555555'
    await env.save(argumentDoc({ id: E, title: '边界图' }))
    await env.trash(E)
    env.advance(5000)
    const restoreBoundary = await env.restore(E)
    ok('restore at exactly deletedAt+ttl is refused with 410 and purges the files',
      restoreBoundary.status === 410 && restoreBoundary.json.error.code === 'trash-expired'
      && !(await exists(figurePaths(env.library, 'book-a', 'c01', E).json))
      && !(await exists(figurePaths(env.library, 'book-a', 'c01', E).svg)))

    // Re-posting trash on a stale recycle-bin row also purges it instead of
    // leaving an expired record alive.
    const F = 'fig-6666666666666666'
    await env.save(argumentDoc({ id: F, title: '过期后再删' }))
    await env.trash(F)
    env.advance(5000)
    const trashExpiredAgain = await env.trash(F)
    ok('POST /trash on an expired recycle-bin row purges it and answers 404 figure-not-found',
      trashExpiredAgain.status === 404 && trashExpiredAgain.json.error.code === 'figure-not-found'
      && !(await exists(figurePaths(env.library, 'book-a', 'c01', F).json))
      && !(await exists(figurePaths(env.library, 'book-a', 'c01', F).svg)))
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* D. recycle bin survives a service restart until the TTL expires         */
/* ====================================================================== */
{
  const env = await createEnv({ ttlMs: 5000 })
  try {
    const A = 'fig-5555555555555555'
    await env.save(argumentDoc({ id: A, title: '重启后恢复' }))
    await env.trash(A)
    const restarted = env.newService()
    const listAfterRestart = await env.trashList(restarted)
    ok('a recycled figure survives a service restart and is listed in the trash',
      listAfterRestart.status === 200 && listAfterRestart.json.items.length === 1
      && listAfterRestart.json.items[0].id === A && listAfterRestart.json.items[0].remainingMs === 5000)
    ok('after a restart the recycled figure is still hidden from /figures, /figure and /job',
      (await env.list('book-a', 'c01', restarted)).json.items.length === 0
      && (await env.getFigure(A, restarted)).status === 404
      && (await env.getJob(A, restarted)).status === 404)
    env.advance(4000)
    const restored = await env.restore(A, restarted)
    const full = await env.getFigure(A, restarted)
    ok('a fresh service instance can restore a figure within TTL with the same id and files',
      restored.status === 200 && restored.json.figure.id === A
      && full.status === 200 && full.json.figure.title === '重启后恢复'
      && full.json.figure.svg.includes('<svg') && full.json.figure.deletedAt === undefined)

    await env.trash(A, restarted)
    env.advance(5000)
    const afterExpiryRestart = env.newService()
    const expiredList = await env.trashList(afterExpiryRestart)
    const paths = figurePaths(env.library, 'book-a', 'c01', A)
    ok('expiry is enforced after a restart: GET /trash purges the row and its files',
      expiredList.status === 200 && expiredList.json.items.length === 0
      && !(await exists(paths.json)) && !(await exists(paths.svg)))
    const goneRestore = await env.restore(A, afterExpiryRestart)
    ok('after restart + expiry, restore is 404 figure-not-found (already purged)',
      goneRestore.status === 404 && goneRestore.json.error.code === 'figure-not-found')
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* E. generating / active jobs cannot be trashed                           */
/* ====================================================================== */
{
  const env = await createEnv({ ttlMs: 60000 })
  try {
    const started = await env.start({ book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1' })
    const jobId = started.json.jobId
    await waitFor(() => env.llm.calls.length === 1, 'first job model call')
    const busyTrash = await env.trash(jobId)
    ok('POST /trash for a figure with a live background job is 409 job-in-progress',
      started.status === 202 && busyTrash.status === 409
      && busyTrash.json.error.code === 'job-in-progress', busyTrash.json)
    const stillGenerating = await env.getJob(jobId)
    ok('the refused trash leaves the active job and placeholder untouched',
      stillGenerating.status === 200 && stillGenerating.json.job.state === 'generating'
      && (await env.list()).json.items.some(item => item.id === jobId && item.status === 'generating'))
    env.llm.respond(JSON.stringify(argumentDoc({ title: '后台生成完成' })))
    const done = await env.waitJob(jobId)
    ok('the job finishes normally after the refused trash', done.json.job.state === 'done')
    const trashDone = await env.trash(jobId)
    ok('a finished draft can be moved to the trash',
      trashDone.status === 200 && trashDone.json.figure.deletedAt === env.now())

    const figureId = 'fig-6666666666666666'
    await env.save(argumentDoc({ id: figureId, title: '旧标题' }))
    const revise = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1',
      current: figureId, instruction: '改标题', choice: { mode: 'follow' },
    })
    await waitFor(() => env.llm.calls.length === 2, 'revision model call')
    const busyReviseTrash = await env.trash(figureId)
    ok('POST /trash during an active revision is 409 job-in-progress and keeps the old draft',
      revise.status === 202 && busyReviseTrash.status === 409
      && busyReviseTrash.json.error.code === 'job-in-progress'
      && (await env.getFigure(figureId)).json.figure.status === 'draft')
    env.llm.respond(JSON.stringify(argumentDoc({ id: figureId, title: '新标题' })))
    await env.waitJob(figureId)
    const trashAfterRevise = await env.trash(figureId)
    ok('after the revision finishes the same figure can be trashed', trashAfterRevise.status === 200)

    // Orphaned generating markers after a restart: still refused until
    // /figures reconciles them into visible failures.
    const orphanNew = 'fig-7777777777777777'
    const orphanRevise = 'fig-8888888888888888'
    await writeFigurePlaceholder(env.library, 'book-a', 'c01', {
      id: orphanNew, kind: 'argument', address: 'thm-1.1', status: 'generating',
      createdAt: env.now(), updatedAt: env.now(),
    })
    await env.save(argumentDoc({ id: orphanRevise, title: '中断的修改' }))
    await setFigureJob(env.library, 'book-a', 'c01', orphanRevise, {
      mode: 'revise', state: 'generating', startedAt: env.now(), instruction: '改一下',
    })
    const restarted = env.newService()
    const orphanTrashNew = await env.trash(orphanNew, restarted)
    const orphanTrashRev = await env.trash(orphanRevise, restarted)
    ok('after a restart, orphaned generating placeholders (new or revise) are still 409 job-in-progress',
      orphanTrashNew.status === 409 && orphanTrashNew.json.error.code === 'job-in-progress'
      && orphanTrashRev.status === 409 && orphanTrashRev.json.error.code === 'job-in-progress',
      { new: orphanTrashNew.json, revise: orphanTrashRev.json })
    const reconciled = await env.list('book-a', 'c01', restarted)
    const newRow = reconciled.json.items.find(item => item.id === orphanNew)
    const revRow = reconciled.json.items.find(item => item.id === orphanRevise)
    ok('listing reconciles the orphaned rows to visible failures',
      newRow !== undefined && newRow.status === 'failed' && newRow.error.code === 'interrupted'
      && revRow !== undefined && revRow.status === 'draft'
      && revRow.job.state === 'failed' && revRow.job.error.code === 'interrupted')
    const failedTrash = await env.trash(orphanNew, restarted)
    ok('a failed placeholder can be moved to the trash and restored as failed',
      failedTrash.status === 200 && failedTrash.json.figure.status === 'failed'
      && (await env.restore(orphanNew, restarted)).json.figure.status === 'failed')
    const revisedTrash = await env.trash(orphanRevise, restarted)
    ok('the reconciled revision figure can then be trashed too', revisedTrash.status === 200)
  } finally {
    await env.cleanup()
  }
}

/* ====================================================================== */
/* F. per-request AI choice: pinned / follow / invalid fallback            */
/* ====================================================================== */
{
  const env = await createEnv({ ttlMs: 60000 })
  try {
    let callIndex = 0
    ok('the default model starts as the DSH default',
      env.currentSelection().provider === 'default-provider' && env.currentSelection().model === 'default-model')

    /* ---- sync + pinned + prompt ---- */
    const syncCall = env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', mode: 'sync',
      choice: { mode: 'pinned', provider: 'pin-a', model: 'pin-a-model' },
    })
    await waitFor(() => env.llm.calls.length === callIndex + 1, 'pinned sync call')
    env.llm.respond(JSON.stringify(argumentDoc({ title: '固定模型同步图' })))
    const syncResult = await syncCall
    const call0 = env.llm.calls[callIndex]
    callIndex += 1
    ok('a valid pinned choice routes the synchronous model call to that provider/model',
      syncResult.status === 200 && call0.provider === 'pin-a' && call0.model === 'pin-a-model'
      && env.llm.infoCalls[0]?.provider === 'pin-a' && env.llm.infoCalls[0]?.model === 'pin-a-model',
      { provider: call0.provider, model: call0.model })
    ok('the pinned call never mutates the DSH default selection',
      env.currentSelection().provider === 'default-provider' && env.currentSelection().model === 'default-model')

    const prompt = call0.messages[0].content[0].text
    ok('the generation prompt encourages KaTeX labels and no longer forbids LaTeX/KaTeX',
      prompt.includes('KaTeX') && prompt.includes('$…$') && prompt.includes('$$…$$')
      && prompt.includes('花括号') && prompt.includes('trust:false') && prompt.includes('\\href')
      && prompt.includes('title 用纯文本') && prompt.includes('每条标签最多 120 字')
      && !prompt.includes('不要写 LaTeX') && !prompt.includes('纯 Unicode 文字')
      && !prompt.includes('不使用 KaTeX'), prompt.slice(0, 240))

    /* ---- background follow ---- */
    const bgFollow = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', choice: { mode: 'follow' },
    })
    await waitFor(() => env.llm.calls.length === callIndex + 1, 'follow call')
    ok('choice follow uses the live DSH default and reports the resolved model on the job',
      env.llm.calls[callIndex].provider === 'default-provider'
      && env.llm.calls[callIndex].model === 'default-model'
      && bgFollow.status === 202
      && bgFollow.json.job.model?.provider === 'default-provider'
      && bgFollow.json.job.model?.model === 'default-model', bgFollow.json.job)
    callIndex += 1
    env.llm.respond(JSON.stringify(argumentDoc({ title: '跟随默认' })))
    await env.waitJob(bgFollow.json.jobId)

    /* ---- invalid / missing choices fall back safely to the default ---- */
    const invalidChoices = [
      undefined,
      { mode: 'pinned', provider: '', model: 'x-model' },
      { mode: 'pinned', provider: 'p-model', model: '   ' },
      { mode: 'pinned' },
      'pinned',
      { mode: 'pinned', provider: 42, model: { id: 'm' } },
    ]
    let fallbackOk = true
    const fallbackDetails = []
    for (const choice of invalidChoices) {
      const body = { book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1' }
      if (choice !== undefined) body.choice = choice
      const response = await env.start(body)
      await waitFor(() => env.llm.calls.length === callIndex + 1, `invalid-choice call ${callIndex}`)
      const call = env.llm.calls[callIndex]
      if (!(call.provider === 'default-provider' && call.model === 'default-model')) {
        fallbackOk = false
        fallbackDetails.push({ choice, provider: call.provider, model: call.model })
      }
      env.llm.respond(JSON.stringify(argumentDoc({ title: `无效 choice 回退 ${callIndex}` })))
      const finished = await env.waitJob(response.json.jobId)
      if (finished.json.job.state !== 'done') fallbackOk = false
      callIndex += 1
    }
    ok('missing / incomplete / malformed choices fall back safely to the DSH default and still complete',
      fallbackOk, fallbackDetails)

    /* ---- background pinned ---- */
    const bgPinned = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1',
      choice: { mode: 'pinned', provider: 'pin-b', model: 'pin-b-model' },
    })
    await waitFor(() => env.llm.calls.length === callIndex + 1, 'pinned background call')
    ok('a pinned choice routes a background job to that model and exposes the resolved model on the job',
      bgPinned.status === 202
      && env.llm.calls[callIndex].provider === 'pin-b'
      && env.llm.calls[callIndex].model === 'pin-b-model'
      && bgPinned.json.job.model?.provider === 'pin-b'
      && bgPinned.json.job.model?.model === 'pin-b-model', bgPinned.json.job)
    callIndex += 1
    env.llm.respond(JSON.stringify(argumentDoc({ title: '固定模型后台图' })))
    await env.waitJob(bgPinned.json.jobId)

    /* ---- revise with pinned ---- */
    const revId = 'fig-7777777777777771'
    await env.save(argumentDoc({ id: revId, title: '待修改' }))
    const revise = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1',
      current: revId, instruction: '修改', choice: { mode: 'pinned', provider: 'pin-c', model: 'pin-c-model' },
    })
    await waitFor(() => env.llm.calls.length === callIndex + 1, 'pinned revision call')
    ok('revise uses the request choice too',
      revise.status === 202 && env.llm.calls[callIndex].provider === 'pin-c'
      && env.llm.calls[callIndex].model === 'pin-c-model')
    callIndex += 1
    env.llm.respond(JSON.stringify(argumentDoc({ id: revId, title: '修改完成' })))
    await env.waitJob(revId)

    /* ---- failed job, then retry with a different pinned choice ---- */
    const failedJob = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', instruction: '会失败',
      choice: { mode: 'pinned', provider: 'pin-fail', model: 'pin-fail-model' },
    })
    await waitFor(() => env.llm.calls.length === callIndex + 1, 'failing pinned attempt 1')
    const failFirstProvider = env.llm.calls[callIndex].provider
    env.llm.respond('{}')
    await waitFor(() => env.llm.calls.length === callIndex + 2, 'failing pinned attempt 2')
    env.llm.respond('{}')
    callIndex += 2
    const failed = await env.waitJob(failedJob.json.jobId)
    ok('the pinned job fails as expected after its validation retry',
      failFirstProvider === 'pin-fail' && failed.json.job.state === 'failed')
    const retry = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', retryOf: failedJob.json.jobId,
      choice: { mode: 'pinned', provider: 'pin-retry', model: 'pin-retry-model' },
    })
    await waitFor(() => env.llm.calls.length === callIndex + 1, 'pinned retry call')
    ok('retrying a failed placeholder uses the retry request\'s own pinned choice',
      retry.status === 202 && retry.json.jobId === failedJob.json.jobId
      && env.llm.calls[callIndex].provider === 'pin-retry'
      && env.llm.calls[callIndex].model === 'pin-retry-model',
      { status: retry.status, call: env.llm.calls[callIndex]?.provider })
    callIndex += 1
    env.llm.respond(JSON.stringify(argumentDoc({ title: '重试固定模型' })))
    await env.waitJob(retry.json.jobId)

    /* ---- direct service method + no default model ---- */
    const directPromise = env.service.generateFigure({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', instruction: '直接方法固定模型',
      choice: { mode: 'pinned', provider: 'pin-direct', model: 'pin-direct-model' },
    })
    await waitFor(() => env.llm.calls.length === callIndex + 1, 'direct pinned call')
    ok('service.generateFigure honours a pinned choice too',
      env.llm.calls[callIndex].provider === 'pin-direct'
      && env.llm.calls[callIndex].model === 'pin-direct-model')
    callIndex += 1
    env.llm.respond(JSON.stringify(argumentDoc({ title: '直接固定模型' })))
    const directFigure = await directPromise
    ok('the direct pinned generation stores a draft with usedIn []',
      directFigure.status === 'draft' && Array.isArray(directFigure.usedIn) && directFigure.usedIn.length === 0)

    env.setDefaultSelection(null)
    const noDefaultPinned = env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'thm-1.1', instruction: '默认缺失时仍用固定模型',
      choice: { mode: 'pinned', provider: 'pin-no-default', model: 'pin-no-default-model' },
    })
    await waitFor(() => env.llm.calls.length === callIndex + 1, 'pinned without default call')
    ok('a valid pinned choice still works when no DSH default model is configured',
      env.llm.calls[callIndex].provider === 'pin-no-default')
    callIndex += 1
    env.llm.respond(JSON.stringify(argumentDoc({ title: '无默认也可固定' })))
    const noDefaultResult = await noDefaultPinned
    ok('the pinned generation succeeds without a default model', noDefaultResult.status === 202)
    await env.waitJob(noDefaultResult.json.jobId)
    const followNoDefault = await env.start({
      book: 'book-a', code: 'c01', kind: 'argument', address: 'def-1.2', choice: { mode: 'follow' },
    })
    ok('follow with no default model is the existing 503 no-model refusal',
      followNoDefault.status === 503 && followNoDefault.json.error.code === 'no-model'
      && env.llm.calls.length === callIndex, followNoDefault.json)
    env.setDefaultSelection({ provider: 'default-provider', model: 'default-model' })
  } finally {
    await env.cleanup()
  }
}

console.log(`\n${passed} checks`)
console.log('math-figure trash/targets/choice ok')
