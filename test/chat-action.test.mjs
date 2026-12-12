/**
 * N6b-3 follow-up: the chat side of the 给简单题 act (client half).
 *
 *   node test/chat-action.test.mjs
 *
 * Plain Node + static seams. The page broadcasts one `pdfdesk:html-action`
 * event; the chat pane turns it into a 习题-slot request, hides that turn's own
 * user message, and writes the answer's card into the notebook. This file pins
 * the parts that can be decided without a browser:
 *
 *   1. the exact injected request text and its P4 address gate;
 *   2. the chapter gate (an act from another chapter is ignored with a warn);
 *   3. the hidden-message reducer: exact text, one message, and never twice —
 *      a later real message with the same text keeps its own key and stays;
 *   4. the notebook write signature that de-duplicates one card;
 *   5. the pane's wiring: the event listener, the queue, the failure clears and
 *      the automatic `addNotebookBlock` call.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-action
 */
import { readFileSync } from 'node:fs'

import {
  SIMPLE_EXERCISE_ACTION,
  cardWriteSignature,
  hideInjectedUserMessage,
  htmlActionInChapter,
  simpleExerciseRequest,
} from '../src/client/features/chat/pane.js'
import { BRIDGE_ACT_ACTIONS, BRIDGE_ACT_TEXT_MAX } from '../src/client/features/workspace/address-bridge.js'
import { HTML_ACTION_EVENT } from '../src/client/shared/events.js'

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

const paneText = readFileSync(new URL('../src/client/features/chat/pane.js', import.meta.url), 'utf8')

/* ------------------------------------------------------- injected text -- */
const detail = { action: 'simple-exercise', address: 'thm-1.2', text: '设 f 在 [a,b] 上连续，证明 f 有界。' }
const expected = `【来自笔记 · 给简单题】\n地址：thm-1.2\n定理/题干：设 f 在 [a,b] 上连续，证明 f 有界。\n需求：请出 1–2 道辅助理解这个定理的简单题。`
ok('the request is the frozen four-line template',
  simpleExerciseRequest(detail) === `\u2063${expected}`
  && simpleExerciseRequest(detail).startsWith('\u2063'), simpleExerciseRequest(detail))
ok('the action is the bridge whitelist action',
  SIMPLE_EXERCISE_ACTION === 'simple-exercise' && BRIDGE_ACT_ACTIONS.includes(SIMPLE_EXERCISE_ACTION))
ok('the address is normalised through the reader parser',
  simpleExerciseRequest({ ...detail, address: '#addr-thm-1.2' }).includes('\n地址：thm-1.2\n'))
ok('another action, a bad address or no text yields nothing',
  simpleExerciseRequest({ ...detail, action: 'other' }) === ''
  && simpleExerciseRequest({ ...detail, address: 'bad address' }) === ''
  && simpleExerciseRequest({ ...detail, text: '  ' }) === ''
  && simpleExerciseRequest(null) === '')
ok('an over-long stem is cut to the bridge ceiling',
  (() => {
    const text = simpleExerciseRequest({ ...detail, text: 'x'.repeat(5000) })
    return text.includes('定理/题干：' + 'x'.repeat(BRIDGE_ACT_TEXT_MAX) + '\n需求：')
  })())

/* ---------------------------------------------------------- chapter gate -- */
const chapter = { bookId: 'book', code: 'c04' }
ok('the same chapter is handled',
  htmlActionInChapter({ ...detail, bookId: 'book', code: 'c04' }, chapter) === true)
ok('another chapter or book is ignored',
  htmlActionInChapter({ ...detail, bookId: 'book', code: 'c05' }, chapter) === false
  && htmlActionInChapter({ ...detail, bookId: 'other', code: 'c04' }, chapter) === false)
ok('an act without a chapter or with another action is ignored',
  htmlActionInChapter({ ...detail }, chapter) === false
  && htmlActionInChapter({ ...detail, bookId: 'book', code: 'c04', action: 'other' }, chapter) === false
  && htmlActionInChapter(null, chapter) === false)

/* ------------------------------------------------------- hidden request -- */
const INJECTED = '【来自笔记 · 给简单题】\n地址：thm-1.2\n定理/题干：…\n需求：…'
const viewOf = messages => ({ messages, streaming: false, hasMore: false })
const user = (key, text) => ({ key, role: 'user', text, streaming: false })
const assistant = (key, text) => ({ key, role: 'assistant', text, streaming: false })

const hidden = { text: INJECTED, droppedKey: '', dropped: false }
const windowed = viewOf([
  user('msg:1', '先前的提问'),
  user('msg:2', INJECTED),
  assistant('msg:3', '已收到你的指令…'),
])
const once = hideInjectedUserMessage(windowed, hidden)
ok('the injected user message is dropped from the painted view',
  once.messages.length === 2 && once.messages[0].key === 'msg:1' && once.messages[1].key === 'msg:3',
  once.messages.map(message => message.key))
ok('the drop is remembered by the message key, not by a one-shot flag',
  hidden.droppedKey === 'msg:2', hidden)
ok('a repaint of the same window still hides that row',
  hideInjectedUserMessage(windowed, hidden).messages.every(message => message.key !== 'msg:2'))
ok('a later real message with the same text keeps its own key',
  (() => {
    const later = viewOf([user('msg:1', '先前的提问'), user('msg:4', INJECTED)])
    const painted = hideInjectedUserMessage(later, hidden)
    return painted.messages.some(message => message.key === 'msg:4') && painted.messages.length === 2
  })())
ok('an unrelated text leaves the view untouched',
  (() => {
    const untouched = viewOf([user('msg:9', '随便')])
    return hideInjectedUserMessage(untouched, hidden) === untouched
  })())
ok('a null hidden request is a no-op',
  (() => {
    const untouched = viewOf([user('msg:2', INJECTED)])
    return hideInjectedUserMessage(untouched, null) === untouched
  })())
ok('an assistant row with the same text is never dropped',
  (() => {
    const onlyAssistant = viewOf([assistant('msg:5', INJECTED)])
    return hideInjectedUserMessage(onlyAssistant, { text: INJECTED }).messages.length === 1
  })())
ok('a streaming row is never taken for the injected one',
  (() => {
    const streaming = viewOf([{ key: 'msg:6', role: 'user', text: INJECTED, streaming: true }])
    return hideInjectedUserMessage(streaming, { text: INJECTED }).messages.length === 1
  })())
ok('a marked request stays hidden on a fresh mount',
  (() => {
    const marked = viewOf([user('msg:7', `\u2063${INJECTED}`), assistant('msg:8', '已收到')])
    const painted = hideInjectedUserMessage(marked, null)
    return painted.messages.length === 1 && painted.messages[0].key === 'msg:8'
  })())

/* ------------------------------------------------------- write signature -- */
const block = { type: 'qa', fields: { position: 'p1', stuck: 's', answer: 'a', check: 'c' } }
ok('the same chapter, address and block share one signature',
  cardWriteSignature('book', 'c04', 'thm-1.2', block) === cardWriteSignature('book', 'c04', 'thm-1.2', { ...block }))
ok('a changed block, address or chapter is a new signature',
  cardWriteSignature('book', 'c04', 'thm-1.2', block) !== cardWriteSignature('book', 'c04', 'thm-1.2', { ...block, id: 'b2' })
  && cardWriteSignature('book', 'c04', 'thm-1.2', block) !== cardWriteSignature('book', 'c04', 'thm-1.3', block)
  && cardWriteSignature('book', 'c04', 'thm-1.2', block) !== cardWriteSignature('book', 'c05', 'thm-1.2', block))

/* -------------------------------------------------------------- wiring -- */
ok('the pane listens for the page event the page layer dispatches',
  /import \{[^}]*\bHTML_ACTION_EVENT\b[^}]*\} from '\.\.\/\.\.\/shared\/events\.js'/u.test(paneText)
  && /window\.addEventListener\(HTML_ACTION_EVENT, onHtmlAction\)/u.test(paneText)
  && /window\.removeEventListener\(HTML_ACTION_EVENT, onHtmlAction\)/u.test(paneText)
  && HTML_ACTION_EVENT === 'pdfdesk:html-action')
ok('the cross-chapter act is warned about and not handled',
  /console\.warn\(`\[pdfdesk:html-action\] ignored act from/u.test(paneText)
  && paneText.indexOf('htmlActionInChapter(detail, chatChapter)') < paneText.indexOf('beginExerciseTurn(text'))
ok('the click queues the 习题 slot through the shared slot entry',
  /pendingExerciseRequest\.current = \{/u.test(paneText)
  && /const beginExerciseTurn = \(text, options\) => \{/u.test(paneText)
  && /setSlot\(exerciseSlot\)/u.test(paneText))
ok('the queued request sends through the one controlled entry and records the exact prompt',
  /const hiddenText = chatPromptText\(pending\.text, target\)/u.test(paneText)
  && /hiddenRequest\.current = hidden/u.test(paneText)
  && /void sendDraft\(\{ bypass: true, text: pending\.text \}\)\.then\(ok => \{/u.test(paneText)
  && /if \(hiddenRequest\.current === hidden\) hiddenRequest\.current = null/u.test(paneText))
ok('the reducer paints through the hidden-message helper',
  /setView\(hideInjectedUserMessage\(chatMessages\(binding\.eventSource\.getSnapshot\(\)\), hiddenRequest\.current\)\)/u.test(paneText))
ok('sendDraft reports one success signal for the controlled entry',
  /return true\s*\n\s*\} catch \(reason\) \{/u.test(paneText))
ok('the settled turn writes the card through the existing add-block path, deduped',
  /const qa = qaCardOf\(parsed === null \? null : parsed\.card\)/u.test(paneText)
  && /if \(writtenCards\.current\.has\(signature\)\) return/u.test(paneText)
  && /addNotebookBlock\(target\.bookId, target\.code, address, qa\.block\)/u.test(paneText)
  && /writtenCards\.current\.delete\(signature\)/u.test(paneText))
ok('the automatic write only takes the act address and only a settled turn',
  /address !== target\.address/u.test(paneText)
  && /if \(running === true \|\| sending === true \|\| view\.streaming === true\) return/u.test(paneText)
  && /lastAnswerKey === target\.baselineKey/u.test(paneText))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT ACTION FAILED (${failures})`)
  process.exit(1)
}
console.log('chat action ok')
