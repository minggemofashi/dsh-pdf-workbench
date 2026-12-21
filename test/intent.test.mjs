/**
 * INTENT: `classifyIntent` and `parseIntentReply` — the very short judgement
 * behind `/pdfdesk/intent`.
 *
 *   node test/intent.test.mjs
 *
 * Plain Node: fake session services, no model, no network, no temporary
 * library. The route itself is covered by `test/routes-notes.test.mjs`; this
 * file pins the two pure decisions and the error normalisation:
 *
 *   - a fenced / chatty / broken / third-kind reply never throws and never
 *     invents `exercise`;
 *   - a call that fails, times out or returns nothing is a 502, not `other`;
 *   - no services / no model selection is a 503 no-service;
 *   - empty and over-4KB input are the 400 / 413 of the contract;
 *   - one short session is created preset-free and is archived/disposed.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/intent
 */
import { INTENT_TEXT_MAX_BYTES, classifyIntent, intentPrompt, parseIntentReply } from '../src/host/intent.js'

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

/* ------------------------------------------------------------- fixtures -- */

/** The session log of one settled classification turn. */
function eventsFor(output) {
  return [
    { type: 'user/message', seq: 1, time: 1, data: { message: { content: [{ type: 'text', text: '判断这句话' }] } } },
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
 * Fake session services, shaped like the ones the Host injects.
 * @param {{ reply?: string, idle?: () => Promise<void>, agentOptions?: unknown, createThrows?: boolean, readThrows?: boolean, noAgent?: boolean, noAgentsCreate?: boolean, noQuery?: boolean }} [options] - switches.
 * @returns {{ state: object, services: object }} the harness.
 */
function makeServices(options = {}) {
  const state = {
    created: [],
    archived: [],
    disposed: [],
    followups: [],
    cancels: 0,
    reply: options.reply ?? '{"kind":"exercise"}',
  }
  const agent = {
    followup(message) {
      state.followups.push(message)
    },
    whenIdle() {
      return options.idle === undefined ? Promise.resolve() : options.idle()
    },
    cancel() {
      state.cancels += 1
    },
  }
  const services = {
    agents: {
      async create(createOptions) {
        state.created.push(createOptions)
        if (options.createThrows === true) throw new Error('agent registry unavailable')
        return {
          agent: options.noAgent === true ? {} : agent,
          async dispose() {
            state.disposed.push(createOptions.sessionId)
          },
        }
      },
    },
    query: {
      async readSession(sessionId) {
        if (options.readThrows === true) throw new Error('session log unavailable')
        return { sessionId, events: eventsFor(state.reply) }
      },
    },
    workspace: {
      async archiveSession(sessionId, archiveOptions) {
        state.archived.push({ sessionId, archiveOptions })
      },
    },
    agentOptions: options.agentOptions === undefined
      ? () => ({ provider: 'fake', model: 'fake-model' })
      : options.agentOptions,
  }
  if (options.noAgentsCreate === true) services.agents = { get: () => null }
  if (options.noQuery === true) services.query = {}
  return { state, services }
}

/* --------------------------------------------------------------- prompt -- */

{
  const prompt = intentPrompt('1.1 节第 3 题怎么证明？')
  ok('the prompt is one string and carries the sentence',
    typeof prompt === 'string' && prompt.includes('句子：1.1 节第 3 题怎么证明？'), prompt)
  ok('the prompt names all four answers and forbids extra text',
    prompt.includes('{"kind":"exercise"}') && prompt.includes('{"kind":"longform"}')
    && prompt.includes('{"kind":"other"}') && prompt.includes('{"kind":"overview"}')
    && prompt.includes('不要解释') && prompt.includes('不要代码块'), prompt)
  ok('the prompt is a short template, not a contract dump',
    Buffer.byteLength(intentPrompt('a'.repeat(INTENT_TEXT_MAX_BYTES)), 'utf8') <= INTENT_TEXT_MAX_BYTES + 800,
    Buffer.byteLength(intentPrompt('a'.repeat(INTENT_TEXT_MAX_BYTES)), 'utf8'))
  ok('the prompt separates an exam-review long form from a single-point question',
    prompt.includes('备考') && prompt.includes('整章') && prompt.includes('只问一个点'), prompt)
  ok('the prompt separates a chapter problem overview from an exam-review long form',
    prompt.includes('主要问题是什么') && prompt.includes('为什么值得研究') && prompt.includes('{"kind":"overview"}'), prompt)
  ok('a non-string prompt sentence is treated as empty',
    intentPrompt(undefined).includes('句子：'), intentPrompt(undefined))
}

/* ---------------------------------------------------------------- parse -- */

{
  ok('plain JSON exercise parses', parseIntentReply('{"kind":"exercise"}') === 'exercise')
  ok('plain JSON other parses', parseIntentReply('{"kind":"other"}') === 'other')
  ok('plain JSON longform parses', parseIntentReply('{"kind":"longform"}') === 'longform')
  ok('plain JSON overview parses', parseIntentReply('{"kind":"overview"}') === 'overview')
  ok('a fenced longform parses',
    parseIntentReply('```json\n{"kind":"longform"}\n```') === 'longform')
  ok('a case variant of longform falls back to other', parseIntentReply('{"kind":"LongForm"}') === 'other')
  ok('a ```json fence is stripped',
    parseIntentReply('```json\n{"kind":"exercise"}\n```') === 'exercise')
  ok('a bare ``` fence is stripped',
    parseIntentReply('```\n{"kind":"other"}\n```') === 'other')
  ok('prose before and after the object is ignored',
    parseIntentReply('好的，判断如下：{"kind":"exercise"} 以上。') === 'exercise')
  ok('a brace inside the JSON string does not end the object',
    parseIntentReply('{"kind":"exercise","note":"}"}') === 'exercise')
  ok('an `other` object wins over later prose',
    parseIntentReply('{"kind":"other"} 原因：这是概念题') === 'other')
  ok('a longform object wins over later prose', parseIntentReply('{"kind":"longform"} 原因：备考') === 'longform')
  ok('the first object wins, not the last',
    parseIntentReply('{"kind":"other"} {"kind":"exercise"}') === 'other')
  ok('broken JSON falls back to other', parseIntentReply('{kind:exercise}') === 'other')
  ok('a third kind falls back to other', parseIntentReply('{"kind":"theorem"}') === 'other')
  ok('a case variant falls back to other', parseIntentReply('{"kind":"EXERCISE"}') === 'other')
  ok('an empty object falls back to other', parseIntentReply('{}') === 'other')
  ok('no object at all falls back to other', parseIntentReply('exercise') === 'other')
  ok('an empty reply falls back to other', parseIntentReply('') === 'other')
  ok('a null reply falls back to other', parseIntentReply(null) === 'other')
  ok('a non-string reply falls back to other', parseIntentReply(42) === 'other')
  ok('an unterminated object falls back to other', parseIntentReply('{"kind":"exercise"') === 'other')
}

/* ------------------------------------------------------------- success -- */

{
  const { state, services } = makeServices()
  const result = await classifyIntent('1.1 节第 3 题怎么证明？', { services, cwd: '/tmp/pdfdesk' })
  ok('one settled turn answers { ok, kind: exercise }',
    result.ok === true && result.kind === 'exercise', result)
  ok('exactly one short session was created', state.created.length === 1, state.created)
  const create = state.created[0] ?? {}
  ok('the session is preset-free and history-free',
    create.meta?.isSeeded === false && create.meta?.agentPreset === undefined
    && create.setup === undefined && create.seed === undefined, create)
  ok('the session runs in the requested cwd', create.meta?.cwd === '/tmp/pdfdesk', create.meta)
  ok('only provider/model travel as creation options',
    create.agentOptions !== undefined
    && Object.keys(create.agentOptions).sort().join(',') === 'model,provider'
    && create.agentOptions.provider === 'fake' && create.agentOptions.model === 'fake-model',
    create.agentOptions)
  ok('one followup carries the prompt and the sentence',
    state.followups.length === 1 && state.followups[0].includes('1.1 节第 3 题怎么证明？')
    && state.followups[0].includes('{"kind":"other"}'), state.followups)
  ok('the short session is archived out of the chat list',
    state.archived.length === 1 && state.archived[0].sessionId === create.sessionId
    && state.archived[0].archiveOptions.stopActivity === true, state.archived)
  ok('the agent handle is disposed',
    state.disposed.length === 1 && state.disposed[0] === create.sessionId, state.disposed)

  const other = makeServices({ reply: '{"kind":"other"}' })
  const otherResult = await classifyIntent('什么是子集？', { services: other.services })
  ok('an other reply answers { ok, kind: other }',
    otherResult.ok === true && otherResult.kind === 'other', otherResult)

  const longform = makeServices({ reply: '{"kind":"longform"}' })
  const longformResult = await classifyIntent('我准备考试，帮我把这章复习一下', { services: longform.services })
  ok('a longform reply answers { ok, kind: longform }',
    longformResult.ok === true && longformResult.kind === 'longform', longformResult)
  ok('the longform reply is archived and disposed like any other short turn',
    longform.state.archived.length === 1 && longform.state.disposed.length === 1)

  const overview = makeServices({ reply: '{"kind":"overview"}' })
  const overviewResult = await classifyIntent('这一章大概是讲什么的？', { services: overview.services })
  ok('an overview reply answers { ok, kind: overview }',
    overviewResult.ok === true && overviewResult.kind === 'overview', overviewResult)

  const fenced = makeServices({ reply: '```json\n{"kind":"exercise"}\n```' })
  const fencedResult = await classifyIntent('求 2.3 题', { services: fenced.services })
  ok('a fenced model reply still classifies',
    fencedResult.ok === true && fencedResult.kind === 'exercise', fencedResult)

  const garbage = makeServices({ reply: '抱歉，我不确定。' })
  const garbageResult = await classifyIntent('这题呢', { services: garbage.services })
  ok('an unparseable but non-empty reply is 200 other (fail-open, never a guess)',
    garbageResult.ok === true && garbageResult.kind === 'other', garbageResult)
}

/* ------------------------------------------------------------ bad text -- */

{
  const { state, services } = makeServices()
  const empty = await classifyIntent('', { services })
  ok('an empty sentence is a 400 bad-request',
    empty.ok === false && empty.status === 400 && empty.code === 'bad-request', empty)
  const blank = await classifyIntent('   \n\t ', { services })
  ok('a whitespace-only sentence is a 400 bad-request',
    blank.ok === false && blank.status === 400 && blank.code === 'bad-request', blank)
  const missing = await classifyIntent(undefined, { services })
  ok('a missing sentence is a 400 bad-request',
    missing.ok === false && missing.status === 400 && missing.code === 'bad-request', missing)

  const longest = 'a'.repeat(INTENT_TEXT_MAX_BYTES)
  const accepted = await classifyIntent(longest, { services })
  ok('exactly 4096 bytes is still accepted', accepted.ok === true, accepted)
  const over = await classifyIntent('a'.repeat(INTENT_TEXT_MAX_BYTES + 1), { services })
  ok('4097 bytes is a 413 too-long',
    over.ok === false && over.status === 413 && over.code === 'too-long', over)
  const wide = await classifyIntent('甲'.repeat(1366), { services })
  ok('the limit counts UTF-8 bytes, not code points (4098 bytes → 413)',
    wide.ok === false && wide.status === 413 && wide.code === 'too-long', wide)
  ok('the 400/413 refusals created no session', state.created.length === 1, state.created.length)
}

/* ------------------------------------------------------------ no model -- */

{
  const noServices = await classifyIntent('这题怎么做', {})
  ok('no session services is a 503 no-service',
    noServices.ok === false && noServices.status === 503 && noServices.code === 'no-service', noServices)

  const noModel = makeServices({ agentOptions: null })
  const noModelResult = await classifyIntent('这题怎么做', { services: noModel.services })
  ok('no model selection is a 503 no-service',
    noModelResult.ok === false && noModelResult.status === 503 && noModelResult.code === 'no-service',
    noModelResult)
  ok('the no-model refusal created no session', noModel.state.created.length === 0)

  const noCreate = makeServices({ noAgentsCreate: true })
  const noCreateResult = await classifyIntent('这题怎么做', { services: noCreate.services })
  ok('an agent registry without create is a 503 no-service',
    noCreateResult.ok === false && noCreateResult.status === 503 && noCreateResult.code === 'no-service',
    noCreateResult)

  const noQuery = makeServices({ noQuery: true })
  const noQueryResult = await classifyIntent('这题怎么做', { services: noQuery.services })
  ok('a missing session reader is a 503 no-service',
    noQueryResult.ok === false && noQueryResult.status === 503 && noQueryResult.code === 'no-service',
    noQueryResult)
}

/* ---------------------------------------------------------- model fails -- */

{
  const createThrows = makeServices({ createThrows: true })
  const createResult = await classifyIntent('这题怎么做', { services: createThrows.services })
  ok('a throwing agent registry is a 502 intent-model-failed',
    createResult.ok === false && createResult.status === 502 && createResult.code === 'intent-model-failed',
    createResult)

  const noAgent = makeServices({ noAgent: true })
  const noAgentResult = await classifyIntent('这题怎么做', { services: noAgent.services })
  ok('an agent without followup/whenIdle is a 502 intent-model-failed',
    noAgentResult.ok === false && noAgentResult.status === 502
    && noAgentResult.code === 'intent-model-failed', noAgentResult)
  ok('the broken agent session is still archived and disposed',
    noAgent.state.archived.length === 1 && noAgent.state.disposed.length === 1,
    { archived: noAgent.state.archived, disposed: noAgent.state.disposed })

  const rejects = makeServices({ idle: () => Promise.reject(new Error('stream error')) })
  const rejected = await classifyIntent('这题怎么做', { services: rejects.services })
  ok('a rejected turn is a 502 intent-model-failed',
    rejected.ok === false && rejected.status === 502 && rejected.code === 'intent-model-failed', rejected)
  ok('a rejected turn is still archived and disposed',
    rejects.state.archived.length === 1 && rejects.state.disposed.length === 1)

  const silent = makeServices({ reply: '' })
  const silentResult = await classifyIntent('这题怎么做', { services: silent.services })
  ok('a turn with no text at all is a 502, never other',
    silentResult.ok === false && silentResult.status === 502
    && silentResult.code === 'intent-model-failed', silentResult)

  const readThrows = makeServices({ readThrows: true })
  const readResult = await classifyIntent('这题怎么做', { services: readThrows.services })
  ok('an unreadable session log is a 502 intent-model-failed',
    readResult.ok === false && readResult.status === 502
    && readResult.code === 'intent-model-failed', readResult)

  const slow = makeServices({ idle: () => new Promise(() => {}) })
  const timedOut = await classifyIntent('这题怎么做', { services: slow.services, timeoutMs: 25 })
  ok('a turn past the deadline is a 502 intent-model-failed',
    timedOut.ok === false && timedOut.status === 502 && timedOut.code === 'intent-model-failed', timedOut)
  ok('a timed-out turn cancels the agent', slow.state.cancels === 1, slow.state.cancels)
  ok('a timed-out turn is still archived and disposed',
    slow.state.archived.length === 1 && slow.state.disposed.length === 1,
    { archived: slow.state.archived, disposed: slow.state.disposed })
}

/* ------------------------------------------------------------------ end -- */

console.log('')
console.log(`${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exitCode = 1
