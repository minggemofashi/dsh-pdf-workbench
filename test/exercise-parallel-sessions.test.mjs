/**
 * One exercise submit = one fresh exercise conversation. A second submit while
 * the first is still running must not queue behind it in the same DSH session,
 * and the detached first turn must still write its fence when it settles.
 *
 *   node test/exercise-parallel-sessions.test.mjs
 */
import { readFile } from 'node:fs/promises'

import {
  createAwaySolutionWriteController,
  exerciseActNeedsFreshSession,
  forgetReusableBlankSession,
  isReusableBlankSession,
  markReusableBlankSession,
} from '../src/client/features/chat/pane.js'
import { createCreateQueue } from '../src/client/features/chat/prefix.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) console.log(`PASS  ${name}`)
  else {
    failures += 1
    console.log(`FAIL  ${name}  ${JSON.stringify(detail)}`)
  }
}
const paneUrl = new URL('../src/client/features/chat/pane.js', import.meta.url)
const prefixUrl = new URL('../src/client/features/chat/prefix.js', import.meta.url)
const workbenchUrl = new URL('../src/client/app/use-workbench.js', import.meta.url)
const [paneSource, prefixSource, workbenchSource] = await Promise.all([paneUrl, prefixUrl, workbenchUrl].map(url => readFile(url, 'utf8')))

const base = { kind: 'exercise-solution', effectiveId: 's-auto', hasRows: true, messageCount: 0, knownBlank: true }
ok('the first solve may use the blank conversation the 习题 tab just auto-created',
  exerciseActNeedsFreshSession(base) === false, exerciseActNeedsFreshSession(base))
ok('a second solve with a pending request/turn, sending state or running turn always gets a fresh conversation',
  ['pendingRequest', 'pendingTurn', 'sending', 'running'].every(key => exerciseActNeedsFreshSession({ ...base, [key]: true }) === true))
ok('a conversation with any message, or a stale list with no selected blank, also gets a fresh conversation',
  exerciseActNeedsFreshSession({ ...base, messageCount: 1 }) === true
  && exerciseActNeedsFreshSession({ ...base, effectiveId: '' }) === true
  && exerciseActNeedsFreshSession({ ...base, effectiveId: '', hasRows: false }) === false)
ok('exercise-product and scaffold acts share the fresh rule; other acts never do',
  ['exercise-product', 'scaffold'].every(kind => exerciseActNeedsFreshSession({ ...base, kind, messageCount: 2 }) === true)
  && exerciseActNeedsFreshSession({ ...base, kind: 'ask-ai', messageCount: 2 }) === false)
ok('an old or unknown conversation is not reusable just because its current view window is empty',
  exerciseActNeedsFreshSession({ ...base, effectiveId: 's-old', knownBlank: false }) === true
  && exerciseActNeedsFreshSession({ ...base, effectiveId: 's-old', knownBlank: undefined }) === true
  && exerciseActNeedsFreshSession({ kind: 'exercise-solution', effectiveId: 's-old', hasRows: true, messageCount: 0 }) === true)
ok('only a recorded blank with exactly zero visible messages may take the first solve',
  exerciseActNeedsFreshSession({ ...base, effectiveId: 's-blank', knownBlank: true, messageCount: 0 }) === false
  && exerciseActNeedsFreshSession({ ...base, effectiveId: 's-blank', knownBlank: true, messageCount: undefined }) === true
  && exerciseActNeedsFreshSession({ ...base, effectiveId: 's-blank', knownBlank: true, messageCount: 1 }) === true)
{
  const id = 's-page-blank'
  markReusableBlankSession(id)
  ok('a blank session created by this page is recorded and can take its first solve',
    isReusableBlankSession(id) === true
    && exerciseActNeedsFreshSession({
      ...base, effectiveId: id, knownBlank: isReusableBlankSession(id), messageCount: 0,
    }) === false, id)
  forgetReusableBlankSession(id)
  ok('an accepted prompt removes the record, so the used session is never reused by a later solve',
    isReusableBlankSession(id) === false
    && exerciseActNeedsFreshSession({
      ...base, effectiveId: id, knownBlank: isReusableBlankSession(id), messageCount: 0,
    }) === true, id)
  markReusableBlankSession('')
  forgetReusableBlankSession('')
  ok('empty ids are never recorded as blank', isReusableBlankSession('') === false)
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))
function controllerScenario(id, target, initial) {
  const targets = new Map([[id, target]])
  const active = new Set()
  const calls = { retain: 0, release: 0, cleanup: 0, post: 0, take: 0, posted: null }
  let resolveReady = null
  let check = null
  const reference = {
    ready: new Promise(resolve => { resolveReady = resolve }),
    release() { calls.release += 1 },
  }
  const state = {
    running: false, streaming: false,
    messages: [{ role: 'assistant', key: 'a0', text: '旧回答', streaming: false }],
    ...initial,
  }
  const controller = createAwaySolutionWriteController({
    readTarget: key => targets.get(key) ?? null,
    isActive: key => active.has(key),
    retain: () => { calls.retain += 1; return reference },
    observe: (_binding, callback) => { check = callback; return () => { calls.cleanup += 1 } },
    snapshot: () => ({ running: state.running, streaming: state.streaming, messages: state.messages }),
    extract: text => text.includes('FENCE') ? { body: '完整解答', catalog: [{ address: target.address }] } : null,
    take: (key, value) => {
      calls.take += 1
      if (targets.get(key) === value) targets.delete(key)
    },
    post: async (value, solution) => {
      calls.post += 1
      calls.posted = { target: value, solution }
      return true
    },
  })
  return {
    targets, active, calls, state, controller,
    ready: async binding => { resolveReady(binding ?? { session: {}, eventSource: {} }); await flush(); await flush() },
    check: () => check?.(),
  }
}

// A running answer was moved to the background by a second solve.
{
  const target = { kind: 'exercise-solution', baselineKey: 'a0', session: 's-old', bookId: 'b', code: 'c07', address: 'a' }
  const s = controllerScenario('s-old', target, { running: true })
  ok('a detached running solve is retained once and observed', s.controller.watch('s-old') === true
    && s.calls.retain === 1 && s.controller.watch('s-old') === false && s.calls.retain === 1, s.calls)
  await s.ready()
  s.check()
  ok('a running turn writes nothing yet', s.calls.post === 0 && s.targets.has('s-old'), s.calls)
  s.state.running = false
  s.state.messages = [...s.state.messages, { role: 'assistant', key: 'a1', text: '短答\n```pdfdesk-solutions\nFENCE\n```', streaming: false }]
  s.check()
  s.check()
  await flush()
  ok('its settled fence is taken once, posted once with metadata, and the watcher unsubscribes/releases',
    s.calls.take === 1 && s.calls.post === 1 && s.calls.posted?.solution?.body === '完整解答'
    && Array.isArray(s.calls.posted?.solution?.catalog) && !s.targets.has('s-old')
    && s.calls.cleanup === 1 && s.calls.release === 1, s.calls)
}
// Missing fence stays recoverable instead of being marked written.
{
  const target = { kind: 'exercise-solution', baselineKey: 'a0' }
  const s = controllerScenario('s-miss', target)
  s.controller.watch('s-miss')
  await s.ready()
  s.state.messages = [...s.state.messages, { role: 'assistant', key: 'a1', text: '只有普通回答', streaming: false }]
  s.check()
  await flush()
  ok('an answer without the fence is not posted/taken; the target remains for the returned pane retry row',
    s.calls.post === 0 && s.calls.take === 0 && s.targets.has('s-miss') && s.calls.cleanup === 1 && s.calls.release === 1, s.calls)
}
// Returning to the conversation before it settles hands it back to the pane.
{
  const target = { kind: 'exercise-solution', baselineKey: 'a0' }
  const s = controllerScenario('s-back', target, { running: true })
  s.controller.watch('s-back')
  await s.ready()
  s.active.add('s-back')
  s.check()
  s.state.running = false
  s.state.messages = [...s.state.messages, { role: 'assistant', key: 'a1', text: 'FENCE', streaming: false }]
  s.check()
  ok('a visible pane stops/owns the write again, with no duplicate background post',
    s.calls.post === 0 && s.calls.take === 0 && s.targets.has('s-back') && s.calls.cleanup === 1 && s.calls.release === 1, s.calls)
}
// Another consumer/turn already cleared the target.
{
  const target = { kind: 'exercise-solution', baselineKey: 'a0' }
  const s = controllerScenario('s-gone', target, { running: true })
  s.controller.watch('s-gone')
  await s.ready()
  s.targets.delete('s-gone')
  s.check()
  ok('a target consumed elsewhere releases the watcher without writing', s.calls.post === 0 && s.calls.take === 0
    && s.calls.cleanup === 1 && s.calls.release === 1, s.calls)
}

ok('the authoritative solve act takes the fresh session door, queued behind an auto-create, rather than falling through to the running one',
  /const needsFreshSession = exerciseActNeedsFreshSession\(\{[\s\S]{0,520}?pendingTurn:[\s\S]{0,300}?if \(needsFreshSession && typeof prefix\.create === 'function'\)[\s\S]{0,500}?prefix\.create\('session', exerciseSlot, \{ fresh: true, wait: true \}\)/u.test(paneSource))
ok('the act passes the page-owned blank record as knownBlank for the effective session',
  /const needsFreshSession = exerciseActNeedsFreshSession\(\{[\s\S]{0,600}?knownBlank: reusableBlankSessions\.has\(effectiveId\)/u.test(paneSource))
ok('the automatic create, the prefix CTA session create and 另起 record their new blank session',
  /void prefix\.create\('session', activeSlot\)\.then\(id => \{\n\s*if \(id === ''\) autoSessionTried\.current\.delete\(key\)\n\s*else markReusableBlankSession\(id\)/u.test(paneSource)
  && /void prefix\.create\(prefixKind, activeSlot\)\.then\(id => \{\n\s*if \(prefixKind === 'session'\) markReusableBlankSession\(id\)/u.test(paneSource)
  && /void prefix\.create\('session', activeSlot, \{ fresh: true \}\)\.then\(id => \{\n\s*markReusableBlankSession\(id\)/u.test(paneSource))
{
  const freshSolvePath = paneSource.match(/prefix\.create\('session', exerciseSlot, \{ fresh: true, wait: true \}\)\.then\(id => \{[\s\S]*?beginExerciseTurn\(/u)
  ok('the H58 solve-created branch is not recorded as a reusable blank',
    freshSolvePath !== null && !freshSolvePath[0].includes('markReusableBlankSession'))
}
ok('a prompt accepted into the session clears its blank record before the unmounted early return',
  /const writeSessionId = effectiveId/u.test(paneSource)
  && /if \(result === null \|\| result === undefined \|\| result\.ok !== true\) \{[\s\S]{0,700}?return false\n\s*\}\n\s*\/\/ The prompt was accepted[\s\S]{0,260}?forgetReusableBlankSession\(writeSessionId\)\n\s*\/\/[\s\S]{0,320}?if \(!mounted\.current\) return true/u.test(paneSource))
ok('prefix creation serializes wait callers while ordinary duplicate clicks still drop',
  paneSource.includes("void prefix.create('session', exerciseSlot, { fresh: true, wait: true })")
  && /const wait = options !== null[\s\S]{0,180}?options\.wait === true/u.test(prefixSource)
  && /return queue\.current\.enqueue\(wait,/u.test(prefixSource))
{
  const queue = createCreateQueue()
  const started = []
  let releaseFirst = null
  const first = queue.enqueue(false, () => {
    started.push('first')
    return new Promise(resolve => { releaseFirst = resolve })
  })
  let duplicateRan = false
  const duplicate = queue.enqueue(false, async () => { duplicateRan = true; return 'dup' })
  const fresh = queue.enqueue(true, async () => { started.push('fresh'); return 'second-session' })
  const third = queue.enqueue(true, async () => { started.push('third'); return 'third-session' })
  await flush()
  ok('while the automatic create is busy, an ordinary duplicate is dropped and explicit fresh calls wait without starting',
    started.join(',') === 'first' && duplicateRan === false && await duplicate === ''
    && started.length === 1, started)
  releaseFirst('first-session')
  const results = await Promise.all([first, fresh, third])
  ok('waiting fresh creates run in order after their predecessor, never reusing its session id',
    results.join(',') === 'first-session,second-session,third-session' && started.join(',') === 'first,fresh,third', { results, started })
}
ok('an explicit fresh branch is numbered/wired as fresh even when its predecessor is still untitled',
  /const continuation = fresh \? Math\.max\(2, nextContinuation\(book\.id, chapter\.code, mode, ''\)\) : 0/u.test(workbenchSource))
ok('the pane counts visible ownership and hands a detached solution turn to the background watcher',
  /activeChatSessionCounts\.set\(id, \(activeChatSessionCounts\.get\(id\) \?\? 0\) \+ 1\)/u.test(paneSource)
  && /activeChatSessionCounts\.delete\(id\)\n\s*awaySolutionWrites\.watch\(id\)/u.test(paneSource)
  && paneSource.includes('awaySolutionWrites.stop(id)'))
ok('spending one queued act advances the revision so the next already-clicked solve is processed',
  /dropChatAct\(act\.bookId, act\.code, act\.id\)\n\s*\/\/[\s\S]{0,250}?setHtmlActionRevision\(value => value \+ 1\)/u.test(paneSource))
ok('an accepted prompt reports success even if the pane unmounted while awaiting it, so the detached target is not erased',
  /const result = await session\.prompt\([\s\S]{0,700}?return false[\s\S]{0,600}?if \(!mounted\.current\) return true/u.test(paneSource))

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
console.log('exercise parallel sessions ok')
