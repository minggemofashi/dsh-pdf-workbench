/**
 * C3 Host numbers: the context route's additive status fields.
 *
 *   node test/session-usage.test.mjs
 *
 * Two layers:
 *   1. `sessionUsageOf` over hand-built event logs — usage sum, last-turn steps,
 *      token rate with both clock fallbacks, and the no-division guards.
 *   2. `GET /pdfdesk/context` itself — the old `context` shape is untouched,
 *      the new fields are appended, and a broken session log cannot take the
 *      context read down with it.
 */
import { readFileSync } from 'node:fs'

import { createSessionRoutes } from '../src/host/routes/sessions.js'
import { sessionUsageFromProjections, sessionUsageOf } from '../src/host/session-usage.js'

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

const assistant = (seq, time, usage) => ({
  type: 'assistant/message',
  seq,
  time,
  data: usage === undefined ? {} : { usage },
})
const turn = (seq, time) => ({ type: 'turn/start', seq, time, data: { turn: 1 } })

/* ------------------------------------------------------------ pure numbers -- */

// No turn marker: every assistant step counts, and the rate falls back to the
// gap between the last two answers.
const plain = sessionUsageOf([
  assistant(1, 1000, { inputTokens: 100, outputTokens: 10, totalTokens: 110 }),
  { type: 'tool/result', seq: 2, time: 2000, data: { ok: true } },
  assistant(3, 3000, { inputTokens: 200, outputTokens: 20, totalTokens: 330, cacheReadTokens: 110 }),
  assistant(4, 5000, { inputTokens: 300, outputTokens: 30, totalTokens: 440, cacheReadTokens: 110 }),
])
ok('usage sums every assistant step', plain.usage?.total === 880, plain.usage)
ok('usage keeps input/output/cacheRead separately',
  plain.usage?.input === 600 && plain.usage?.output === 60 && plain.usage?.cacheRead === 220, plain.usage)
ok('without a turn marker steps counts every assistant message', plain.steps === 3, plain.steps)
ok('tokPerSec falls back to the previous assistant message time', plain.tokPerSec === 15, plain.tokPerSec)

// Last turn only: the two earlier answers are still part of the token sum.
const turns = sessionUsageOf([
  turn(1, 1000),
  assistant(2, 2000, { outputTokens: 100, totalTokens: 100 }),
  turn(3, 3000),
  assistant(4, 4000, { outputTokens: 100, totalTokens: 200 }),
  assistant(5, 6000, { outputTokens: 200, totalTokens: 300 }),
])
ok('steps counts only the last turn', turns.steps === 2, turns.steps)
ok('usage still sums the whole conversation', turns.usage?.total === 600, turns.usage)
ok('tokPerSec prefers the turn/start of the last answer', turns.tokPerSec === 66.7, turns.tokPerSec)

// A trailing live/partial row has no usage: the last message's output is the
// one the contract names, so the rate is unknown rather than an older answer.
const partial = sessionUsageOf([
  assistant(1, 1000, { outputTokens: 10, totalTokens: 10 }),
  assistant(2, 3000, { outputTokens: 100, totalTokens: 100 }),
  assistant(3, 4000),
])
ok('a trailing message without usage makes the rate unknown', partial.tokPerSec === null, partial.tokPerSec)

// Degradation cases.
const noUsage = sessionUsageOf([
  turn(1, 1000),
  assistant(2, 2000),
])
ok('no usage anywhere reports null usage', noUsage.usage === null, noUsage.usage)
ok('steps still counts the last turn without usage', noUsage.steps === 1, noUsage.steps)
ok('no output tokens reports null rate', noUsage.tokPerSec === null, noUsage.tokPerSec)

ok('a log without time reports null rate',
  sessionUsageOf([assistant(1, undefined, { outputTokens: 10, totalTokens: 10 })]).tokPerSec === null)
ok('a zero-length turn reports null rate',
  sessionUsageOf([turn(1, 5000), assistant(2, 5000, { outputTokens: 10, totalTokens: 10 })]).tokPerSec === null)
ok('a zero-output answer reports null rate',
  sessionUsageOf([assistant(1, 1000, { outputTokens: 0, totalTokens: 10 })]).tokPerSec === null)
ok('a turn start with no time falls back to the previous assistant time',
  sessionUsageOf([
    assistant(1, 1000, { outputTokens: 10, totalTokens: 10 }),
    turn(2, 0),
    assistant(3, 3000, { outputTokens: 100, totalTokens: 100 }),
  ]).tokPerSec === 50)
ok('a usage object on a non-assistant event is ignored',
  sessionUsageOf([{ type: 'tool/result', seq: 1, time: 1000, data: { usage: { totalTokens: 99 } } }]).usage === null)

/* ----------------------------------------------- native projections -- */

// Figures replayed from session-6d553673's real log through the installed
// sessionStats/tokenUsage definitions: while turn 2 streams, only turn 1 is closed.
const turn1Stats = { turns: 1, steps: 1, llmMs: 16129, toolMs: 0, ttftMs: 3059, ttftSteps: 1, decodeMs: 13070, decodeTokens: 1227 }
const turn1Usage = { uncachedInputTokens: 8171, outputTokens: 1227, cacheReadTokens: 0, cacheWriteTokens: 0 }
const inFlight = sessionUsageFromProjections(turn1Stats, turn1Usage)
ok('projection steps are whole-session closed steps while the next answer streams',
  inFlight.turns === 1 && inFlight.steps === 1, inFlight)
ok('projection rate is decode throughput over the closed steps', inFlight.tokPerSec === 93.9, inFlight.tokPerSec)
ok('projection usage total is the three prompt buckets plus output',
  inFlight.usage?.total === 9398 && inFlight.usage?.input === 8171 && inFlight.usage?.cacheRead === 0
  && inFlight.usage?.cacheWrite === 0 && inFlight.usage?.output === 1227, inFlight.usage)

const turn2Stats = { turns: 2, steps: 2, llmMs: 248630, toolMs: 0, ttftMs: 5801, ttftSteps: 2, decodeMs: 242829, decodeTokens: 15252 }
const turn2Usage = { uncachedInputTokens: 10096, outputTokens: 15252, cacheReadTokens: 8064, cacheWriteTokens: 0 }
const settled = sessionUsageFromProjections(turn2Stats, turn2Usage)
ok('finished session counts turns and steps across the whole log', settled.turns === 2 && settled.steps === 2, settled)
ok('finished session rate is the whole-session decode mean', settled.tokPerSec === 62.8, settled.tokPerSec)
ok('finished session total includes cache reads', settled.usage?.total === 33412 && settled.usage?.cacheRead === 8064
  && settled.usage?.input === 10096, settled.usage)

// Same settled answer before step/end: usage/decode advanced, the step count has not.
const awaitingStepEnd = sessionUsageFromProjections({ ...turn1Stats, decodeMs: 242829, decodeTokens: 15252 }, turn2Usage)
ok('the step count waits for step/end while usage already reflects the assembled answer',
  awaitingStepEnd.turns === 1 && awaitingStepEnd.steps === 1 && awaitingStepEnd.usage?.total === 33412
  && awaitingStepEnd.tokPerSec === 62.8, awaitingStepEnd)

const cacheWrite = sessionUsageFromProjections(
  { turns: 1, steps: 1, decodeMs: 1000, decodeTokens: 20 },
  { uncachedInputTokens: 100, outputTokens: 10, cacheReadTokens: 50, cacheWriteTokens: 40 })
ok('cache write stays a separate bucket and enters total',
  cacheWrite.usage?.cacheWrite === 40 && cacheWrite.usage?.total === 200, cacheWrite.usage)
ok('zero decode time reports no rate',
  sessionUsageFromProjections({ turns: 1, steps: 1, decodeMs: 0, decodeTokens: 5 }, turn1Usage).tokPerSec === null)
const absent = sessionUsageFromProjections(null, undefined)
ok('absent projections degrade to zeroes and null usage',
  absent.turns === 0 && absent.steps === 0 && absent.tokPerSec === null && absent.usage === null, absent)

const indexSource = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
ok('the Host prefers native projections via observeSession',
  indexSource.includes("query.observeSession(sessionId, { projectionMode: 'all' })")
  && indexSource.includes('sessionUsageFromProjections(stats, usage)'))
ok('the observation lease is disposed in finally',
  indexSource.includes('observation?.[Symbol.dispose]?.()') && indexSource.includes('return sessionUsageOf(events)'))

/* -------------------------------------------------------------- the route -- */

/** Build the context route with just the two host capabilities it uses. */
function contextRoute(options) {
  const sent = []
  const routes = createSessionRoutes({
    options,
    fail: (response, status, code, message) => { sent.push({ status, code, message }) },
    sendJson: (response, status, payload) => { sent.push({ status, payload }) },
  })
  const route = routes.find(item => item.path === '/pdfdesk/context')
  return { route, sent }
}

/** Call the route as a loopback GET would. */
async function readContext(options, sessionId = 's-1') {
  const { route, sent } = contextRoute(options)
  await route.handler({ method: 'GET' }, {}, new URL(`http://localhost/pdfdesk/context?session=${sessionId}`))
  return sent[0]
}

const reading = { tokens: 35000, window: 100000, ratio: 0.35, source: 'live' }
let askedSession = ''
const full = await readContext({
  contextPressure: async id => {
    askedSession = id
    return reading
  },
  sessionUsage: async () => ({
    usage: { input: 1000, output: 100, total: 10000, cacheRead: 850, cacheWrite: 250 },
    turns: 2,
    steps: 4,
    tokPerSec: 12.3,
  }),
})
ok('the route still answers the context block exactly as before',
  JSON.stringify(full?.payload?.context) === JSON.stringify(reading), full?.payload?.context)
ok('the route appends the usage summary',
  partialDeepEqual(full?.payload?.usage, { input: 1000, output: 100, total: 10000, cacheRead: 850, cacheWrite: 250 }), full?.payload?.usage)
ok('the route appends turns, steps and tokPerSec',
  full?.payload?.turns === 2 && full?.payload?.steps === 4 && full?.payload?.tokPerSec === 12.3, full?.payload)
ok('the route asks for the requested session id', askedSession === 's-1', askedSession)

const legacy = await readContext({ contextPressure: async () => reading })
ok('a Host without sessionUsage keeps the old response plus empty fields',
  legacy?.payload?.context?.tokens === 35000 && legacy?.payload?.usage === null
  && legacy?.payload?.turns === 0 && legacy?.payload?.steps === 0 && legacy?.payload?.tokPerSec === null, legacy?.payload)

const broken = await readContext({
  contextPressure: async () => reading,
  sessionUsage: async () => { throw new Error('log unreadable') },
})
ok('a failed session-log read cannot break context pressure',
  broken?.status === 200 && broken?.payload?.context?.tokens === 35000, broken)
ok('a failed session-log read degrades the additive fields',
  broken?.payload?.usage === null && broken?.payload?.turns === 0 && broken?.payload?.steps === 0
  && broken?.payload?.tokPerSec === null, broken?.payload)

const empty = await readContext({})
ok('no pressure and no log answers null/0/0',
  empty?.status === 200 && empty?.payload?.context === null
  && empty?.payload?.usage === null && empty?.payload?.turns === 0 && empty?.payload?.steps === 0
  && empty?.payload?.tokPerSec === null, empty?.payload)

/** Compare the numeric usage fields without depending on object identity. */
function partialDeepEqual(value, expected) {
  if (value === null || typeof value !== 'object') return false
  return JSON.stringify(value) === JSON.stringify(expected)
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SESSION USAGE FAILED (${failures})`)
  process.exit(1)
}
console.log('session usage ok')
