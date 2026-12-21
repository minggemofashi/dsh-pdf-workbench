/**
 * The chat pane's 2026-12-12 guards (boss 22:1x), pinned without React.
 *
 *   node test/chat-guard.test.mjs
 *
 * Four decisions that must not be re-invented inside the component:
 *
 *   1. `classifyChatIntent` — the 答疑 exercise gate is fail-open: any failure,
 *      timeout or unexpected verdict is `other`, and only a real transport call
 *      with the 25 s budget is made for a non-empty sentence;
 *   2. `chatGuardNeeded` / `chatGuardVisible` — only 答疑, only a non-empty
 *      draft, and a confirmed continuation never asks twice;
 *   3. `exercisePresetVisible` / `exercisePresetKey` — the 习题 preset shows once
 *      per chapter and mount, and a refusal is remembered under `chatKey|exercise`;
 *   4. `chatPrefixCtaVisible` / `chatAutoSessionWanted` — the centered CTA owns
 *      only a missing/stale prefix, and the automatic session create runs once
 *      per `chatKey|slot` and is held back by a build, a run, a send, a failure
 *      already attempted or an explicitly unchosen workspace.
 *
 * @module dsh-pdf-workbench/test/chat-guard
 */
import {
  INTENT_TIMEOUT_MS,
  LONGFORM_INTENT,
  OVERVIEW_INTENT,
  chatLongformCue,
  chatOverviewCue,
  classifyChatIntent,
  intentBody,
  isExerciseIntent,
  isLongformIntent,
  isOverviewIntent,
} from '../src/client/features/chat/intent.js'
import {
  chatAutoSessionWanted,
  chatGuardNeeded,
  chatGuardVisible,
  chatPrefixCtaVisible,
  exercisePresetKey,
  exercisePresetVisible,
} from '../src/client/features/chat/guard.js'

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

/* ------------------------------------------------------------- verdict -- */

ok('only the exact exercise verdict is an exercise',
  isExerciseIntent('exercise') === true
  && isExerciseIntent('other') === false
  && isExerciseIntent('EXERCISE') === false && isExerciseIntent(undefined) === false)
ok('only the exact longform verdict is a long form',
  isLongformIntent('longform') === true && isLongformIntent(LONGFORM_INTENT) === true
  && isLongformIntent('exercise') === false && isLongformIntent('Longform') === false
  && isLongformIntent(undefined) === false)
ok('only the exact overview verdict is a chapter overview',
  isOverviewIntent('overview') === true && isOverviewIntent(OVERVIEW_INTENT) === true
  && isOverviewIntent('longform') === false && isOverviewIntent('Overview') === false
  && isOverviewIntent(undefined) === false)
ok('the body trims the sentence and reads a non-string as empty',
  intentBody('  1.1 节第 3 题  ').text === '1.1 节第 3 题'
  && intentBody(undefined).text === '' && intentBody(42).text === '')

/* ---------------------------------------------------------- classifier -- */

/**
 * A fake transport that records its arguments.
 * The production wrapper owns the route (`POST /pdfdesk/intent`, pinned by the
 * architecture snapshot), so the injected one only sees the body and budget.
 */
function transport(payload, options = {}) {
  const calls = []
  const send = async (body, timeoutMs) => {
    calls.push({ body, timeoutMs })
    if (options.throws === true) throw new Error(options.message ?? 'offline')
    return payload
  }
  return { calls, send }
}

{
  const fake = transport({ ok: true, kind: 'exercise' })
  const verdict = await classifyChatIntent('  求 1.1 节第 3 题  ', { request: fake.send })
  ok('an exercise reply is `exercise`', verdict === 'exercise', verdict)
  ok('the call carries the trimmed sentence and one budget',
    fake.calls.length === 1 && fake.calls[0].body.text === '求 1.1 节第 3 题', fake.calls)
  ok('the default budget is 25 s', fake.calls[0].timeoutMs === INTENT_TIMEOUT_MS && INTENT_TIMEOUT_MS === 25000,
    fake.calls[0].timeoutMs)
}
{
  const other = transport({ ok: true, kind: 'other' })
  ok('an other reply is `other`', await classifyChatIntent('什么是子集？', { request: other.send }) === 'other')
  const third = transport({ ok: true, kind: 'theorem' })
  ok('an unknown verdict is `other`', await classifyChatIntent('这题呢', { request: third.send }) === 'other')
  const nested = transport({ ok: true, kind: 'exercise', extra: { kind: 'other' } })
  ok('only the top-level kind counts', await classifyChatIntent('这题呢', { request: nested.send }) === 'exercise')

  const overview = transport({ ok: true, kind: 'overview' })
  ok('an overview reply is `overview`',
    await classifyChatIntent('这一章大概是讲什么的？', { request: overview.send }) === 'overview')
  ok('a Host overview verdict wins over the local 梳理 long-form cue',
    await classifyChatIntent('帮我梳理一下这一章', { request: overview.send }) === 'overview')
  for (const sentence of [
    '这一章大概是讲什么的？',
    '这一章主要问题是什么？',
    '本章为什么要研究这些？',
    '这一节大概在讲什么？',
  ]) {
    ok(`the overview cue is recognised: ${sentence}`, chatOverviewCue(sentence) === true, sentence)
  }
  for (const sentence of [
    '准备考试，帮我复习整章',
    '这个定理为什么成立？',
    '这一章的第 3 题怎么证？',
    '',
  ]) {
    ok(`a review request or single-point question is not an overview cue: ${sentence}`,
      chatOverviewCue(sentence) === false, sentence)
  }
}
{
  const offline = transport(null, { throws: true, message: 'offline' })
  ok('a transport failure is `other` (fail-open, the send goes on)',
    await classifyChatIntent('这题怎么做', { request: offline.send }) === 'other')
  const timedOut = transport(null, { throws: true, message: 'timeout' })
  ok('a timeout is `other`', await classifyChatIntent('这题怎么做', { request: timedOut.send }) === 'other')
  const refused = transport({ ok: false, error: { code: 'no-service', message: 'no model' } })
  ok('a refused envelope is `other`', await classifyChatIntent('这题怎么做', { request: refused.send }) === 'other')
  const garbage = transport('not-an-object')
  ok('a non-object payload is `other`', await classifyChatIntent('这题怎么做', { request: garbage.send }) === 'other')
}
{
  const verdicts = transport({ ok: true, kind: 'longform' })
  ok('a longform reply is `longform`',
    await classifyChatIntent('把这章系统讲一遍', { request: verdicts.send }) === 'longform')
  const precedence = transport({ ok: true, kind: 'exercise' })
  ok('an exercise verdict wins over a longform cue',
    await classifyChatIntent('准备考试，帮我做这一章的习题', { request: precedence.send }) === 'exercise')
  for (const sentence of [
    '我在准备考试，帮我复习一下',
    '备考用，把这章梳理一下',
    '帮我复习整章',
    '梳理一下整章',
    '把这一章系统讲一遍',
    '把这一节写成一篇复习长文',
    '讲详细点',
  ]) {
    ok(`the explicit cue is recognised: ${sentence}`, chatLongformCue(sentence) === true, sentence)
  }
  for (const sentence of [
    '复习一下这个定理',
    '这个定理为什么成立？',
    '什么是子集？',
    '这一节定义 3.1 的条件是什么',
    '',
  ]) {
    ok(`a single-point question is not a long-form cue: ${sentence}`, chatLongformCue(sentence) === false, sentence)
  }
  const other = transport({ ok: true, kind: 'other' })
  ok('the local cue still asks when the model says other',
    await classifyChatIntent('我在准备考试，帮我把这章复习一下', { request: other.send }) === 'longform')
  const offline = transport(null, { throws: true })
  ok('the local cue still asks when the classifier is offline',
    await classifyChatIntent('我要一篇整章复习长文', { request: offline.send }) === 'longform')
  ok('the local overview cue still classifies an overview when the classifier is offline',
    await classifyChatIntent('这一章大概是讲什么的？', { request: offline.send }) === 'overview')
  ok('an ordinary question stays other when the classifier is offline',
    await classifyChatIntent('什么是子集？', { request: offline.send }) === 'other')
  ok('an ordinary short follow-up after a long form stays other',
    await classifyChatIntent('为什么？', { request: other.send }) === 'other')
}
{
  const idle = transport({ ok: true, kind: 'exercise' })
  ok('an empty draft never asks', await classifyChatIntent('   ', { request: idle.send }) === 'other'
    && idle.calls.length === 0, idle.calls)
  const custom = transport({ ok: true, kind: 'other' })
  await classifyChatIntent('这题呢', { request: custom.send, timeoutMs: 1500 })
  ok('a caller budget is forwarded', custom.calls[0].timeoutMs === 1500, custom.calls)
}

/* ------------------------------------------------------------- the gate -- */

ok('a non-empty 答疑 draft is classified',
  chatGuardNeeded({ slot: 'qa', text: '第 3 题怎么证', bypass: false }) === true)
ok('the confirmed continuation is never classified twice',
  chatGuardNeeded({ slot: 'qa', text: '第 3 题怎么证', bypass: true }) === false)
ok('练习 and an empty draft are not gated',
  chatGuardNeeded({ slot: 'exercise', text: '第 3 题怎么证' }) === false
  && chatGuardNeeded({ slot: 'qa', text: '   ' }) === false)
ok('the guard bubble only exists for a stored 答疑 question',
  chatGuardVisible({ slot: 'qa', text: '第 3 题怎么证' }) === true
  && chatGuardVisible({ slot: 'qa', text: '' }) === false
  && chatGuardVisible({ slot: 'exercise', text: '第 3 题怎么证' }) === false)

/* ----------------------------------------------------------- the preset -- */

ok('the preset key names the chapter and the exercise slot',
  exercisePresetKey('book-1|c01') === 'book-1|c01|exercise' && exercisePresetKey('') === '')
{
  const empty = { slot: 'exercise', ready: true, running: false, busy: false, messageCount: 0, refused: false }
  ok('the preset shows in an empty, settled 习题 conversation', exercisePresetVisible(empty) === true)
  ok('a conversation with messages hides the preset',
    exercisePresetVisible({ ...empty, messageCount: 2 }) === false)
  ok('a running turn or a send in flight hides the preset',
    exercisePresetVisible({ ...empty, running: true }) === false
    && exercisePresetVisible({ ...empty, busy: true }) === false)
  ok('a mount that refused it hides the preset',
    exercisePresetVisible({ ...empty, refused: true }) === false)
  ok('another slot or a session that is not retained yet hides the preset',
    exercisePresetVisible({ ...empty, slot: 'qa' }) === false
    && exercisePresetVisible({ ...empty, ready: false }) === false)
}

/* -------------------------------------------------------------- the CTA -- */

ok('a missing/stale prefix is the centered CTA',
  chatPrefixCtaVisible('prefix', { ready: false, failureKind: '' }) === true)
ok('a prefix build is the CTA while the manifest is not ready',
  chatPrefixCtaVisible('building', { ready: false }) === true
  && chatPrefixCtaVisible('building', { ready: true }) === false)
ok('a prefix/status retry is the CTA, a session retry is not',
  chatPrefixCtaVisible('retry', { ready: false, failureKind: 'prefix' }) === true
  && chatPrefixCtaVisible('retry', { ready: true, failureKind: 'status' }) === true
  && chatPrefixCtaVisible('retry', { ready: true, failureKind: 'session' }) === false)
ok('a ready conversation or an unknown phase shows no CTA',
  chatPrefixCtaVisible('none', { ready: true }) === false
  && chatPrefixCtaVisible('session', { ready: true }) === false
  && chatPrefixCtaVisible('loading', { ready: false }) === false)

/* --------------------------------------------------- the auto session -- */

{
  const ready = { action: 'session', building: false, running: false, sending: false, attempted: false, hasWorkspace: true }
  ok('a ready prefix with no session is created automatically', chatAutoSessionWanted(ready) === true)
  const tried = new Set()
  const key = 'book-1|c01|qa'
  tried.add(key)
  ok('one attempt per chapter|slot and mount, not a loop',
    chatAutoSessionWanted({ ...ready, attempted: tried.has(key) }) === false
    && chatAutoSessionWanted({ ...ready, attempted: tried.has('book-1|c02|qa') }) === true)
  ok('an existing session, a build, a run or a send holds it back',
    chatAutoSessionWanted({ ...ready, action: 'none' }) === false
    && chatAutoSessionWanted({ ...ready, building: true }) === false
    && chatAutoSessionWanted({ ...ready, running: true }) === false
    && chatAutoSessionWanted({ ...ready, sending: true }) === false)
  ok('an unchosen workspace blocks it, an older caller that says nothing does not',
    chatAutoSessionWanted({ ...ready, hasWorkspace: false }) === false
    && chatAutoSessionWanted({ ...ready, hasWorkspace: undefined }) === true)
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT GUARD FAILED (${failures})`)
  process.exit(1)
}
console.log('chat guard ok')
