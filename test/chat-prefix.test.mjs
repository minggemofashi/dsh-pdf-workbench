/**
 * P3-2c: the chat prefix placeholder state machine and its read/build hook.
 * P3-2f: 新建前缀与 OCR builds the chapter's shared base alone
 * (`ensureSharedPrefix`), and the hook's `prefix` kind never reports the hidden
 * base as a slot conversation.
 *
 *   node test/chat-prefix.test.mjs
 *
 * Plain Node. The pure helpers are called directly; the hook is only checked
 * for its exported surface and for the contract that it adds no storage or
 * event keys (it is exercised through the pane's render/static checks and the
 * real UI, where React runs). `readChapterPrefix` itself is covered by
 * `test/chapter-prefix.test.mjs`; `ensureSharedPrefix` is exercised here with a
 * stubbed `fetch`, so no network leaves this process.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-prefix
 */
import { readFileSync } from 'node:fs'

import {
  chapterPrefixQuery,
  chatPrefixAction,
  chatPrefixLocked,
  chatPrefixPhase,
  readChapterPrefix,
  useChatPrefix,
} from '../src/client/features/chat/prefix.js'
import { ensureSharedPrefix } from '../src/client/features/sessions/index.js'
import { en, zh } from '../src/client/shared/locale.js'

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

/* ---------------------------------------------------------------- phase -- */
// Before the GET answers the pane knows nothing: it must not offer 新建 yet.
ok('no status yet is the loading phase', chatPrefixPhase(null) === 'loading', chatPrefixPhase(null))
ok('an absent status is the loading phase', chatPrefixPhase(undefined) === 'loading')
ok('garbage is the loading phase', chatPrefixPhase('ready') === 'loading', chatPrefixPhase('ready'))
ok('a ready manifest is the ready phase', chatPrefixPhase({ prefix: 'ready' }) === 'ready')
ok('a missing manifest needs the prefix button', chatPrefixPhase({ prefix: 'missing' }) === 'prefix')
ok('a stale manifest needs the prefix button', chatPrefixPhase({ prefix: 'stale' }) === 'prefix')
ok('an unrecognised verdict needs the prefix button', chatPrefixPhase({ prefix: 'other' }) === 'prefix')

/* --------------------------------------------------------------- action -- */
ok('loading keeps the composer locked with a builder',
  chatPrefixAction({ phase: 'loading', building: false, failure: null, hasSession: false }) === 'loading')
ok('a missing prefix offers 新建前缀与 OCR',
  chatPrefixAction({ phase: 'prefix', building: false, failure: null, hasSession: false }) === 'prefix')
ok('a stale prefix also offers 新建前缀与 OCR',
  chatPrefixAction({ phase: 'prefix', building: false, failure: null, hasSession: true }) === 'prefix')
ok('a ready chapter without a session offers 新建<模式>会话',
  chatPrefixAction({ phase: 'ready', building: false, failure: null, hasSession: false }) === 'session')
ok('a ready chapter with a session unlocks sending',
  chatPrefixAction({ phase: 'ready', building: false, failure: null, hasSession: true }) === 'none')
ok('an in-flight build outranks the phase and a failure',
  chatPrefixAction({ phase: 'ready', building: true, failure: { kind: 'prefix', message: 'x' }, hasSession: true }) === 'building')
ok('a recorded failure outranks the phase and shows 重试',
  chatPrefixAction({ phase: 'ready', building: false, failure: { kind: 'session', message: 'x' }, hasSession: false }) === 'retry')
ok('a failure never silently falls back to sending',
  chatPrefixAction({ phase: 'ready', building: false, failure: { kind: 'prefix', message: 'x' }, hasSession: true }) === 'retry')
ok('an unknown phase is inert rather than sendable',
  chatPrefixAction({ phase: 'mystery', building: false, failure: null, hasSession: true }) === 'none')
ok('garbage input is inert', chatPrefixAction(null) === 'none')

/* --------------------------------------------------------------- locked -- */
ok('none is the only unlocked action', chatPrefixLocked('none') === false)
for (const action of ['loading', 'prefix', 'building', 'retry', 'session', 'mystery']) {
  ok(`${action} keeps sending locked`, chatPrefixLocked(action) === true)
}

/* --------------------------------------------------------------- surface -- */
const source = readFileSync(new URL('../src/client/features/chat/prefix.js', import.meta.url), 'utf8')
ok('the module still exports the read helper', typeof readChapterPrefix === 'function'
  && typeof chapterPrefixQuery === 'function')
ok('the pane hook is exported as a function', typeof useChatPrefix === 'function')
ok('the query still encodes and lowercases',
  chapterPrefixQuery('数学 书', 'C01') === 'chapter-prefix?book=%E6%95%B0%E5%AD%A6%20%E4%B9%A6&code=c01')
ok('the query still answers for empty values', chapterPrefixQuery('', '') === 'chapter-prefix?book=&code=')
// The slice forbids new client storage and new cross-package events.
ok('the prefix module adds no localStorage key', !/localStorage\s*\./u.test(source))
ok('the prefix module adds no browser event', !/addEventListener\s*\(/u.test(source))
ok('the prefix module never writes a conversation', !/prompt\s*\(|\.cancel\s*\(/u.test(source))

/* ---------------------------------------------- prefix-only create (2f) -- */
// P3-2f: 新建前缀与 OCR must build the chapter's shared base without forking
// any slot branch. The Host takes `mode: ''` and answers `{ base, branch:null }`;
// the base is hidden and archived, so it must not be marked as a slot branch.
const sessionsSource = readFileSync(new URL('../src/client/features/sessions/index.js', import.meta.url), 'utf8')
const sharedPrefixBlock = sessionsSource.slice(
  sessionsSource.indexOf('async function ensureSharedPrefix'),
  sessionsSource.indexOf('function markSharedBranch'),
)
ok('ensureSharedPrefix is exported', typeof ensureSharedPrefix === 'function')
ok('ensureSharedPrefix asks the Host for the base alone with an empty mode and the chat model choice',
  sharedPrefixBlock.includes("request('POST', 'base-session',")
  && sharedPrefixBlock.includes("{ book: bookId, code, mode: '', choice: readAiChoice('session') }, 300000)"))
ok('ensureSharedPrefix never marks the hidden base as a slot branch',
  sharedPrefixBlock !== '' && !sharedPrefixBlock.includes('markSharedBranch'))
const realFetch = globalThis.fetch
let prefixUrl = ''
let prefixInit = null
globalThis.fetch = async (input, init) => {
  prefixUrl = typeof input === 'string' ? input : String(input)
  prefixInit = init
  return {
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      base: { id: 'session-base', created: true, usage: { input: 10, output: 20, total: 30, cacheRead: 5 } },
      branch: null,
    }),
  }
}
try {
  const shared = await ensureSharedPrefix('book-1', 'c01')
  const body = JSON.parse(prefixInit.body)
  ok('ensureSharedPrefix POSTs base-session with the chapter, mode "", and the follow choice',
    prefixUrl === 'pdfdesk/base-session' && prefixInit.method === 'POST'
    && body.book === 'book-1' && body.code === 'c01' && body.mode === ''
    && body.choice !== null && typeof body.choice === 'object' && body.choice.mode === 'follow'
    && Object.keys(body.choice).length === 1, { prefixUrl, body })
  ok('ensureSharedPrefix returns the base id and its created flag',
    shared.id === 'session-base' && shared.created === true, shared)
  ok('ensureSharedPrefix normalises the base usage like a branch does',
    shared.usage !== null && shared.usage.input === 10 && shared.usage.output === 20
    && shared.usage.total === 30 && shared.usage.cacheRead === 5, shared.usage)
} finally {
  globalThis.fetch = realFetch
}
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, base: null, branch: null }) })
try {
  let message = ''
  try {
    await ensureSharedPrefix('book-1', 'c01')
  } catch (reason) {
    message = String(reason !== null && reason !== undefined && reason.message !== undefined ? reason.message : reason)
  }
  ok('ensureSharedPrefix refuses an answer without a base id', message === 'no base session', message)
} finally {
  globalThis.fetch = realFetch
}

// The hook routes each kind to its own verb, and a prefix build must not be
// selected as the slot's conversation: only `session` reports through onCreated.
const createBlock = source.slice(source.indexOf('const create = useCallback'), source.indexOf('return { status'))
ok('the build path chooses the callback by kind',
  /const handler = kind === 'session' \? onCreate : onCreatePrefix/u.test(createBlock))
// C2b: 另起 passes `{ fresh: true }` through the hook to the page's slot verb;
// the prefix kind takes the same argument but its callback ignores it.
ok('the build path forwards its create options to the slot verb',
  /const create = useCallback\(async \(kind, mode, options\)/u.test(source)
  && /const sessionId = await handler\(bookId, code, mode, options\)/u.test(createBlock))
ok('a prefix build needs its own verb, so a missing one never fails later',
  /const handler = kind === 'session' \? onCreate : onCreatePrefix[\s\S]{0,160}typeof handler !== 'function'/u.test(createBlock))
ok('only a slot branch is reported through onCreated',
  /if \(kind === 'session' && typeof onCreated === 'function'\) onCreated\(sessionId, mode\)/u.test(createBlock)
  && (createBlock.match(/onCreated\(/gu) ?? []).length === 1)
ok('a prefix build reloads and returns the base id without touching the slot pick',
  /if \(kind === 'session' && typeof onCreated === 'function'\) onCreated\(sessionId, mode\)[\s\S]{0,120}await reload\(\)[\s\S]{0,80}return sessionId/u.test(createBlock))

// The read and the build fail for different reasons and must retry different
// things: a failed status read must never spend tokens on a prefix.
const reloadBlock = source.slice(source.indexOf('const reload = useCallback'), source.indexOf('const create = useCallback'))
ok('a failed status read records the status kind', reloadBlock.includes("kind: 'status'"), reloadBlock)
ok('a failed status read is not recorded as a build failure',
  !reloadBlock.includes("kind: 'prefix'") && !reloadBlock.includes("kind: 'session'"))
ok('a successful status read clears an earlier read failure', reloadBlock.includes('setFailure(null)'))
ok('the build path keeps the prefix/session kinds',
  source.slice(source.indexOf('const create = useCallback')).includes("kind === 'session' ? 'session' : 'prefix'"))
ok('the build-failure copy exists in both locale tables',
  typeof zh.chatPrefixFailed === 'string' && zh.chatPrefixFailed !== ''
  && typeof en.chatPrefixFailed === 'string' && en.chatPrefixFailed !== '')
ok('the build-failure copy keeps the {message} placeholder',
  zh.chatPrefixFailed.includes('{message}') && en.chatPrefixFailed.includes('{message}'),
  [zh.chatPrefixFailed, en.chatPrefixFailed])

// P3-2e: a build keeps running in the Host while the pane is unmounted, so a
// remount must merge the Host's additive flag and poll the status read-only
// until it flips. The local flag still covers the pane that started it.
ok('the hook keeps a local build flag and merges the Host-reported one',
  /\[localBuilding, setLocalBuilding\] = useState\(false\)/u.test(source)
  && /const remoteBuilding = status !== null && typeof status === 'object' && status\.building === true/u.test(source)
  && /const building = localBuilding \|\| remoteBuilding/u.test(source))
ok('a quiet reload skips the loading flag (the poll must not flash the button)',
  /if \(quiet !== true\) \{[\s\S]{0,900}setLoading\(true\)[\s\S]{0,40}\}/u.test(source)
  && !/if \(quiet !== true\) setLoading\(true\)/u.test(source))
// P3 W3: the read is replayed when the chat switches chapter. In the same
// render the switcher already shows the new chapter, so the old chapter's
// status/failure must be dropped before the new read resolves; a quiet poll
// keeps what it has (the build belongs to this chapter).
const quietBranchAt = source.indexOf('if (quiet !== true) {')
const quietBranchEnd = source.indexOf('return readChapterPrefix', quietBranchAt)
const quietBranch = quietBranchAt >= 0 && quietBranchEnd > quietBranchAt
  ? source.slice(quietBranchAt, quietBranchEnd)
  : ''
ok('a non-quiet reload drops the previous chapter\'s status and failure before reading',
  quietBranch !== ''
  && quietBranch.indexOf('setStatus(null)') >= 0
  && quietBranch.indexOf('setFailure(null)') >= 0
  && quietBranch.indexOf('setStatus(null)') < quietBranch.indexOf('setFailure(null)')
  && quietBranch.indexOf('setFailure(null)') < quietBranch.indexOf('setLoading(true)'), quietBranch)
ok('a chapter the Host reports as building is polled every 1.5s',
  /window\.setInterval\(\(\) => \{\s*void reload\(true\)\s*\}, 1500\)/u.test(source))
ok('the poll only runs while the Host is building and stops when it flips',
  /if \(remoteBuilding !== true\) return undefined/u.test(source)
  && /useEffect\(\(\) => \{[\s\S]{0,900}\}, \[remoteBuilding, reload\]\)/u.test(source))
ok('the poll clears its timer and is skipped without a browser window',
  /window\.clearInterval\(timer\)/u.test(source)
  && /typeof window === 'undefined'/u.test(source))
ok('the initial mount still reads non-quiet', /alive\.current = true\s*reload\(\)/u.test(source))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT PREFIX FAILED (${failures})`)
  process.exit(1)
}
console.log('chat prefix ok')
