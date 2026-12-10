/**
 * C1: the chat's stored model choice really selects the model.
 *
 *   node test/model-choice.test.mjs
 *
 * Two halves:
 *
 *   1. the browser sends the `pdfdesk:ai:session` choice as an additive
 *      `choice` field on both shared-prefix creates, verbatim in both shapes
 *      (`follow` / `pinned`), so an older Host can ignore it;
 *   2. the Host reads that field only as an optional object, hands it to
 *      `sessionServices().agentOptions`, and the composition resolves it with
 *      `resolveChoice`. The real base-session handler is exercised with fake
 *      session services and a matching manifest (the base is reused, so no
 *      agent is needed); the `index.js` composition stays pinned on source.
 *
 * Plain Node: `fetch` and one fake `window.localStorage` are the only client
 * stubs; the Host half uses a temp library, a stubbed extractor and no network.
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/model-choice
 */
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { CHAPTER_SESSIONS_FORMAT, writeChapterSessions } from '../src/host/chapter-sessions.js'
import { createChapterRoutes } from '../src/host/routes/chapter.js'
import { ensureSharedBranch, ensureSharedPrefix } from '../src/client/features/sessions/index.js'
import { readAiChoice } from '../src/client/features/settings/prefs.js'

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

/* ---------------------------------------------------------- fake surface -- */

const SESSION_KEY = 'pdfdesk:ai:session'
const stored = new Map()
const realFetch = globalThis.fetch
const realWindow = globalThis.window

/** Install a `window.localStorage` the client half can read. */
function installStorage() {
  globalThis.window = {
    localStorage: {
      getItem: key => (stored.has(key) ? stored.get(key) : null),
      setItem: (key, value) => {
        stored.set(String(key), String(value))
      },
      removeItem: key => {
        stored.delete(key)
      },
    },
  }
}

let seenUrl = ''
let seenInit = null

/** Answer the next create with one payload and record the request. */
function stubFetch(payload) {
  seenUrl = ''
  seenInit = null
  globalThis.fetch = async (input, init) => {
    seenUrl = typeof input === 'string' ? input : String(input)
    seenInit = init
    return { ok: true, status: 200, json: async () => payload }
  }
}

const basePayload = {
  ok: true,
  base: { id: 'session-base', created: true, usage: { input: 1, output: 2, total: 3, cacheRead: 0 } },
  branch: null,
}
const branchPayload = {
  ok: true,
  base: { id: 'session-base', created: true, usage: null },
  branch: { id: 'session-branch', created: true, briefApplied: true },
}

/** The parsed body of the recorded POST. */
function postedBody() {
  return seenInit === null || typeof seenInit.body !== 'string' ? null : JSON.parse(seenInit.body)
}

installStorage()

/* ---------------------------------------------------------- pinned choice -- */

stored.set(SESSION_KEY, JSON.stringify({ mode: 'pinned', provider: 'deepseek', model: 'deepseek-chat' }))
const pinned = readAiChoice('session')
ok('a pinned stored choice reads back as provider/model',
  isDeepStrictEqual(pinned, { mode: 'pinned', provider: 'deepseek', model: 'deepseek-chat' }), pinned)

stubFetch(basePayload)
const shared = await ensureSharedPrefix('book-1', 'c01')
ok('ensureSharedPrefix POSTs base-session with the chapter, mode "", and the pinned choice',
  seenUrl === 'pdfdesk/base-session' && seenInit !== null && seenInit.method === 'POST'
  && isDeepStrictEqual(postedBody(), {
    book: 'book-1', code: 'c01', mode: '', choice: { mode: 'pinned', provider: 'deepseek', model: 'deepseek-chat' },
  }), { seenUrl, body: postedBody() })
ok('the pinned prefix still returns the base session',
  shared.id === 'session-base' && shared.created === true && shared.usage !== null, shared)

stubFetch(branchPayload)
const branch = await ensureSharedBranch('book-1', 'c01', 'general', '本章按步骤讲解')
ok('ensureSharedBranch POSTs base-session with its own fields and the pinned choice',
  seenUrl === 'pdfdesk/base-session' && seenInit !== null && seenInit.method === 'POST'
  && isDeepStrictEqual(postedBody(), {
    book: 'book-1',
    code: 'c01',
    mode: 'general',
    section: true,
    choice: { mode: 'pinned', provider: 'deepseek', model: 'deepseek-chat' },
    brief: '本章按步骤讲解',
  }), { seenUrl, body: postedBody() })
ok('the pinned branch still returns the branch session',
  branch.id === 'session-branch' && branch.created === true && branch.briefApplied === true, branch)

/* ---------------------------------------------------------- follow choice -- */

stored.delete(SESSION_KEY)
const follow = readAiChoice('session')
ok('no stored choice reads as follow', isDeepStrictEqual(follow, { mode: 'follow' }), follow)

stubFetch(basePayload)
await ensureSharedPrefix('book-1', 'c01')
ok('ensureSharedPrefix sends the follow shape when nothing is pinned',
  isDeepStrictEqual(postedBody(), { book: 'book-1', code: 'c01', mode: '', choice: { mode: 'follow' } }),
  postedBody())

stubFetch(branchPayload)
await ensureSharedBranch('book-1', 'c01', 'qa')
ok('ensureSharedBranch sends the follow shape when nothing is pinned',
  isDeepStrictEqual(postedBody(), {
    book: 'book-1', code: 'c01', mode: 'qa', section: true, choice: { mode: 'follow' },
  }), postedBody())

stored.set(SESSION_KEY, JSON.stringify({ mode: 'pinned', provider: 'deepseek', model: '' }))
stubFetch(basePayload)
await ensureSharedPrefix('book-1', 'c01')
const halfPinned = postedBody()
ok('a half-pinned choice with no model falls back to follow',
  halfPinned !== null && isDeepStrictEqual(halfPinned.choice, { mode: 'follow' }), halfPinned)

globalThis.fetch = realFetch
if (realWindow === undefined) delete globalThis.window
else globalThis.window = realWindow

/* ------------------------------------------- Host route (real handler) -- */

/** One POST body as the inbound request stream `readJson` consumes. */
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

// A manifest that matches the PDF makes `ensureBaseSession` reuse the base and
// never touch an agent, so this exercises exactly the route's choice plumbing:
// the optional object must reach `sessionServices().agentOptions`, and the old
// client shapes (missing / non-object) must reach it as null.
const receivedChoices = []
const services = {
  agents: {
    async create() {
      throw new Error('the reuse path must not create a session')
    },
  },
  query: {
    async readSession() {
      throw new Error('the reuse path must not read a session')
    },
  },
  presets: {},
  workspace: { async archiveSession() {} },
  agentOptions(choice) {
    receivedChoices.push(choice)
    return { provider: 'test-provider', model: 'test-model' }
  },
}

const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-model-choice-'))
let routeError = null
try {
  const fragmentDir = join(libraryDir, '分片')
  const bookDir = join(fragmentDir, 'book1')
  await mkdir(bookDir, { recursive: true })
  const pdfFile = join(bookDir, 'book1_c01_p1-1.pdf')
  await writeFile(pdfFile, Buffer.from('%PDF-1.4 model-choice', 'utf8'))
  const info = await stat(pdfFile)
  const identity = { size: info.size, mtimeMs: Math.round(info.mtimeMs) }
  // Enough text to pass `textQualityOf` (>= 10 characters per page), so the
  // route takes the text path instead of asking for a scan prefix.
  const CHAPTER_TEXT = '第一章正文。这里放足够长的中文，让文字层质量检查判定为可用文字层，而不是扫描页。'
  await writeChapterSessions(libraryDir, 'book1', 'c01', {
    format: CHAPTER_SESSIONS_FORMAT,
    base: { id: 'session-base', atSeq: 3 },
    pdf: identity,
    branches: {},
  })
  const routeCatalog = {
    books: [{
      id: 'book1',
      dir: 'book1',
      title: '一本书',
      chapters: [{ code: 'c01', title: '1', file: 'book1_c01_p1-1', from: 1, to: 1 }],
    }],
  }
  const routes = createChapterRoutes({
    config: { toolsDir: join(libraryDir, 'tools'), dataDir: join(libraryDir, 'data') },
    options: { sessionServices: () => services },
    catalog: async () => routeCatalog,
    activeLibrary: async () => ({ id: 'lib', libraryDir, fragmentDir }),
    chapterPdf: async (library, book, code) => (book === 'book1' && code === 'c01' ? pdfFile : null),
    toolOutput: async () => JSON.stringify({ pages: [{ page: 1, text: CHAPTER_TEXT }], chars: CHAPTER_TEXT.length }),
  })
  const baseRoute = routes.find(item => item.path === '/pdfdesk/base-session')
  ok('the base-session route is registered', baseRoute !== undefined)
  const callBaseSession = async body => {
    const response = fakeResponse()
    await baseRoute.handler(fakeRequest(JSON.stringify(body)), response)
    return response
  }

  const pinnedChoice = { mode: 'pinned', provider: 'deepseek', model: 'deepseek-chat' }
  const pinnedCall = await callBaseSession({ book: 'book1', code: 'c01', mode: '', choice: pinnedChoice })
  ok('the route answers a reused prefix unchanged',
    pinnedCall.statusCode === 200 && pinnedCall.json.ok === true
    && pinnedCall.json.base.id === 'session-base' && pinnedCall.json.base.created === false
    && pinnedCall.json.branch === null, pinnedCall.json)
  ok('the pinned choice reaches the Host model resolver',
    isDeepStrictEqual(receivedChoices[0], pinnedChoice), receivedChoices)
  ok('the response shape stays ok/base/branch',
    JSON.stringify(Object.keys(pinnedCall.json).sort()) === JSON.stringify(['base', 'branch', 'ok']), Object.keys(pinnedCall.json))

  const oldClientCall = await callBaseSession({ book: 'book1', code: 'c01', mode: '' })
  ok('a client without choice still succeeds and passes null',
    oldClientCall.statusCode === 200 && receivedChoices[1] === null, receivedChoices)

  const stringChoiceCall = await callBaseSession({ book: 'book1', code: 'c01', mode: '', choice: 'pinned' })
  ok('a non-object choice is ignored rather than rejected',
    stringChoiceCall.statusCode === 200 && receivedChoices[2] === null, receivedChoices)

  const followCall = await callBaseSession({ book: 'book1', code: 'c01', mode: '', choice: { mode: 'follow' } })
  ok('the follow shape is passed through as stored',
    followCall.statusCode === 200 && isDeepStrictEqual(receivedChoices[3], { mode: 'follow' }), receivedChoices)
} catch (error) {
  routeError = error
} finally {
  await rm(libraryDir, { recursive: true, force: true })
}
ok('the base-session route runs with a stubbed model service', routeError === null,
  routeError === null ? null : String(routeError && routeError.message !== undefined ? routeError.message : routeError))

/* -------------------------------------------------------------- Host source -- */

// The route handler above proves the value travels; the composition in
// `index.js` is not injectable into the route, so the last link is pinned on
// source (the resolver itself is unchanged).
const routeSource = readFileSync(new URL('../src/host/routes/chapter.js', import.meta.url), 'utf8')
const hostSource = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
const routeStart = routeSource.indexOf('path: `${PREFIX}/base-session`')
const routeEnd = routeSource.indexOf('path: `${PREFIX}/chapter-prefix`')
const routeBlock = routeStart >= 0 && routeEnd > routeStart ? routeSource.slice(routeStart, routeEnd) : ''

ok('the base-session route reads choice only when it is an object',
  routeBlock.includes('const choice = body.choice !== null && typeof body.choice === \'object\' ? body.choice : null'))
ok('the response shape stays base/branch only',
  routeBlock.includes('base: { id: base.sessionId, created: base.created, usage: base.usage ?? null },')
  && routeBlock.includes('branch: branch === null ? null : { id: branch.sessionId, created: branch.created, briefApplied: branch.briefApplied === true },'))
ok('the route hands the parsed choice to the Host model resolver',
  routeBlock.includes('services.agentOptions(choice)'))
ok('the route no longer resolves the model without the request choice',
  !routeBlock.includes('services.agentOptions()'))
ok('a Host without the service still passes null',
  routeBlock.includes("typeof services.agentOptions === 'function' ? services.agentOptions(choice) : null"))
ok('the base create receives the resolved agentOptions',
  /ensureBaseSession\(\{[\s\S]*?\n\s+agentOptions,/u.test(routeBlock))
ok('the branch create receives the same agentOptions',
  /ensureBranchSession\(\{[\s\S]*?\n\s+agentOptions,/u.test(routeBlock))

ok('the session services resolve a create-time choice',
  hostSource.includes('agentOptions: choice => resolveChoice(choice)'))
ok('the old no-argument resolver is gone',
  !hostSource.includes('agentOptions: () => resolveChoice(null)'))
ok('resolveChoice still pins provider/model and otherwise reads the deployment default',
  hostSource.includes("if (choice !== null && choice !== undefined && choice.mode === 'pinned')")
  && hostSource.includes("return provider === '' || model === '' ? null : { provider, model }")
  && hostSource.includes("const defaultModel = ctx.get('agentDefaultModel')"))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`MODEL CHOICE FAILED (${failures})`)
  process.exit(1)
}
console.log('model choice ok')
