/**
 * P3 PoC-0: read-only chat tab (dev-only).
 *
 *   node test/chat-poc.test.mjs
 *
 * Three groups, all plain Node:
 *   1. the window→messages reducer (`replace` / `append` / `prepend` /
 *      `settle-assistant`, live chunks, empty and malformed windows);
 *   2. the sessionStorage switch and the chapter session list;
 *   3. static proof that the split gates the row on the flag, renders the chat
 *      component for a chat tab, and that the PoC module has no send verbs.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-poc
 */
import { readFileSync } from 'node:fs'

import {
  CHAT_POC_FLAG,
  chapterSessionOptions,
  chatPocEnabled,
  chatPocMessages,
  emptyChatPocView,
} from '../src/client/features/chat/poc.js'
import { layoutTabTarget } from '../src/client/features/workspace/layout.js'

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

/* ----------------------------------------------------------- fixtures -- */
const userEvent = (seq, text) => ({
  type: 'event',
  event: {
    type: 'user/message',
    seq,
    time: seq,
    data: { id: `u${seq}`, content: [{ type: 'text', text }], source: { kind: 'user' } },
  },
})

const assistantEvent = (seq, text, turn = 1, step = 1) => ({
  type: 'event',
  event: {
    type: 'assistant/message',
    seq,
    time: seq,
    data: {
      turn,
      step,
      message: {
        id: `a${seq}`,
        role: 'assistant',
        content: [{ type: 'text', text }],
        source: { provider: 'p', model: 'm', kind: 'model' },
      },
      stream: [],
    },
  },
})

const liveEvent = (text, turn = 1, step = 1, attemptId = 'attempt-1', chunk) => ({
  type: 'transient',
  event: {
    type: 'assistant/live-chunk',
    seq: 0.5,
    time: 3,
    data: {
      attemptId,
      turn,
      step,
      chunk: chunk === undefined ? { type: 'text-delta', index: 0, text } : chunk,
    },
  },
})

const windowOf = (entries, change = { kind: 'replace', entries: [] }, hasMore = false) => ({
  entries,
  hasMore,
  revision: 1,
  change,
})

/* --------------------------------------------------------------- reducer -- */
const empty = emptyChatPocView()
ok('the empty view has no messages', Array.isArray(empty.messages) && empty.messages.length === 0, empty)
ok('the empty view reports no stream', empty.streaming === false, empty)

const initial = chatPocMessages(windowOf([
  userEvent(1, '第一问'),
  assistantEvent(2, '第一答'),
]))
ok('a replace window renders user then assistant', initial.messages.length === 2, initial.messages)
ok('the user role and text survive', initial.messages[0].role === 'user' && initial.messages[0].text === '第一问', initial.messages[0])
ok('the assistant role and text survive', initial.messages[1].role === 'assistant' && initial.messages[1].text === '第一答', initial.messages[1])
ok('a settled window is not streaming', initial.streaming === false, initial)
ok('the change kind is reported', initial.changeKind === 'replace', initial.changeKind)
ok('the last event type is reported', initial.lastType === 'assistant/message', initial.lastType)

const appended = chatPocMessages(windowOf([
  userEvent(1, '第一问'),
  assistantEvent(2, '第一答'),
  assistantEvent(3, '第二答', 2, 1),
], { kind: 'append', entries: [assistantEvent(3, '第二答', 2, 1)] }, true), true)
ok('append keeps the whole window in order', appended.messages.map(item => item.text).join('|') === '第一问|第一答|第二答', appended.messages)
ok('append reports the window has more', appended.hasMore === true, appended.hasMore)

const prepended = chatPocMessages(windowOf([
  userEvent(0, '更早的提问'),
  userEvent(1, '第一问'),
], { kind: 'prepend', entries: [userEvent(0, '更早的提问')] }))
ok('prepend renders the prepended entry first', prepended.messages[0].text === '更早的提问', prepended.messages)

const streaming = chatPocMessages(windowOf([
  userEvent(1, '第一问'),
  liveEvent('你'),
  liveEvent('好'),
], { kind: 'append', entries: [liveEvent('好')] }))
ok('live text-deltas accumulate into one row', streaming.messages.length === 2, streaming.messages)
ok('the live row is an assistant row', streaming.messages[1].role === 'assistant', streaming.messages[1])
ok('the live row carries the accumulated text', streaming.messages[1].text === '你好', streaming.messages[1])
ok('the live row says it is still streaming', streaming.messages[1].streaming === true && streaming.streaming === true, streaming)

const settledLive = chatPocMessages(windowOf([
  userEvent(1, '第一问'),
  liveEvent('你好'),
  assistantEvent(2, '你好', 1, 1),
], { kind: 'settle-assistant', attemptId: 'attempt-1', entry: { type: 'event', event: assistantEvent(2, '你好', 1, 1).event } }))
ok('a final message replaces its live row', settledLive.messages.length === 2, settledLive.messages)
ok('the final message is not duplicated by the live row', settledLive.messages[1].text === '你好' && settledLive.messages[1].streaming === false, settledLive.messages[1])
ok('the settled view is not streaming', settledLive.streaming === false, settledLive)

const settlementEntry = assistantEvent(9, '窗口里还没有的最终消息', 4, 1)
const settledNotYetListed = chatPocMessages(windowOf([userEvent(1, '第一问')], {
  kind: 'settle-assistant',
  attemptId: 'attempt-9',
  entry: { type: 'event', event: settlementEntry.event },
}))
ok('settle-assistant adds the durable entry it carries', settledNotYetListed.messages.length === 2, settledNotYetListed.messages)
ok('the added durable entry is the final message', settledNotYetListed.messages[1].text === '窗口里还没有的最终消息', settledNotYetListed.messages[1])

const abandoned = chatPocMessages(windowOf([
  userEvent(1, '第一问'),
  assistantEvent(2, '第一答', 1, 1),
  liveEvent('第二答写了一半', 2, 1, 'attempt-2'),
], { kind: 'settle-assistant', attemptId: 'attempt-2' }))
ok('an abandoned settlement drops its live row', abandoned.messages.length === 2, abandoned.messages)
ok('an abandoned settlement keeps the durable messages', abandoned.messages[1].text === '第一答', abandoned.messages)
ok('an abandoned settlement stops the stream', abandoned.streaming === false, abandoned)

const toolOnly = chatPocMessages(windowOf([
  userEvent(1, '第一问'),
  liveEvent('生成中的工具回合', 2, 1, 'attempt-tool'),
  assistantEvent(2, '', 2, 1),
]))
ok('a tool-only assistant message still settles its live row', toolOnly.messages.length === 1 && toolOnly.streaming === false, toolOnly.messages)

const attemptSettlement = chatPocMessages(windowOf([
  userEvent(1, '第一问'),
  liveEvent('工具回合', 2, 1, 'attempt-tool'),
], {
  kind: 'settle-assistant',
  attemptId: 'attempt-tool',
  entry: { type: 'event', event: { type: 'assistant/attempt', seq: 3, time: 3, data: { turn: 2, step: 1, stream: [] } } },
}))
ok('an assistant/attempt settlement drops the live row', attemptSettlement.messages.length === 1 && attemptSettlement.streaming === false, attemptSettlement.messages)

const unknownChunk = chatPocMessages(windowOf([
  userEvent(1, '第一问'),
  assistantEvent(2, '第一答', 1, 1),
  liveEvent('', 2, 1, 'attempt-2', { type: 'tool-call-delta', index: 0, id: 'c1', argumentsDelta: '{}' }),
], { kind: 'mystery', entries: [] }))
ok('an unknown change kind still keeps the final message', unknownChunk.messages.some(item => item.text === '第一答' && item.streaming === false), unknownChunk.messages)
ok('an unrecognised chunk falls back to 生成中…', unknownChunk.messages.some(item => item.text === '生成中…' && item.streaming === true), unknownChunk.messages)

const blockEnd = chatPocMessages(windowOf([
  liveEvent('', 1, 1, 'attempt-1', { type: 'block-end', index: 0, block: { type: 'text', text: '完整文本' } }),
]))
ok('a replayed block-end text is not lost', blockEnd.messages[0].text === '完整文本', blockEnd.messages)

const specShape = chatPocMessages(windowOf([
  { type: 'event', event: { type: 'user/message', seq: 1, time: 1, data: { content: '扁平文本' } } },
  { type: 'event', event: { type: 'assistant/message', seq: 2, time: 2, data: { turn: 1, step: 1, message: { content: [{ type: 'text', text: '兜底文本' }] } } } },
]))
ok('a flat user content string is accepted', specShape.messages[0].text === '扁平文本', specShape.messages)
ok('event.message.content is an accepted fallback', specShape.messages[1].text === '兜底文本', specShape.messages)

for (const [name, value] of [
  ['null', null],
  ['undefined', undefined],
  ['an empty object', {}],
  ['a string entries field', { entries: 'nope' }],
  ['null entries', { entries: [null, 1, {}, { type: 'event' }, { type: 'transient', event: {} }] }],
]) {
  const view = chatPocMessages(value)
  ok(`a bad window (${name}) does not throw`, view.messages.length === 0 && view.streaming === false, view)
}

/* ---------------------------------------------------------------- switch -- */
const originalWindow = globalThis.window
try {
  globalThis.window = {}
  ok('the switch is off without sessionStorage', chatPocEnabled() === false, chatPocEnabled())
  globalThis.window = { sessionStorage: { getItem: () => '0' } }
  ok('the switch is off for a non-1 value', chatPocEnabled() === false)
  globalThis.window = { sessionStorage: { getItem: key => (key === CHAT_POC_FLAG ? '1' : null) } }
  ok('the switch is on for exactly 1', chatPocEnabled() === true)
  globalThis.window = { sessionStorage: { getItem: () => { throw new Error('denied') } } }
  ok('a throwing sessionStorage keeps the switch off', chatPocEnabled() === false)
} finally {
  globalThis.window = originalWindow
}

/* --------------------------------------------------------- session list -- */
const list = {
  phase: 'ready',
  ids: ['s-qa', 's-guide', 's-other', 's-artifact', 's-old-title'],
  byId: {
    's-qa': { title: '[book-1 c01] 答疑·精读', displayTitle: '', updatedAt: 20, running: false },
    's-guide': { title: '[book-1 c01] 导读', displayTitle: '', updatedAt: 30, running: true },
    's-other': { title: '[book-1 c02] 答疑', displayTitle: '', updatedAt: 40, running: false },
    's-artifact': { title: '[book-1 c01] 笔记 · 答疑', displayTitle: '', updatedAt: 50, running: false },
    's-old-title': { title: '[代数学基础 c01] 提取', displayTitle: '', updatedAt: 10, running: false },
  },
}
const rows = chapterSessionOptions(list, 'book-1', '代数学基础', 'c01')
ok('only the current chapter is listed', rows.length === 3, rows)
ok('the newest session comes first', rows[0].id === 's-guide', rows.map(row => row.id))
ok('another chapter is not listed', !rows.some(row => row.id === 's-other'), rows.map(row => row.id))
ok('an artifact session stays out of the chapter list', !rows.some(row => row.id === 's-artifact'), rows.map(row => row.id))
ok('an old title-based session is still found', rows.some(row => row.id === 's-old-title'), rows.map(row => row.id))
ok('the running flag reaches the row', rows.find(row => row.id === 's-guide')?.running === true, rows)
ok('the mode word reaches the row', rows.find(row => row.id === 's-qa')?.modeText === '答疑', rows)
ok('a missing list is an empty chapter', chapterSessionOptions(null, 'book-1', '代数学基础', 'c01').length === 0)
ok('a missing chapter is an empty list', chapterSessionOptions(list, 'book-1', '代数学基础', '').length === 0)

/* --------------------------------------------------------------- static -- */
const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const splitText = source('features/workspace/split.js')
const pocText = source('features/chat/poc.js')

ok('the split imports the PoC module', /import \{ ChatPocPane, chatPocEnabled \} from '\.\.\/chat\/poc\.js'/u.test(splitText))
ok('the add row is gated on the switch',
  /chatPocEnabled\(\)\s*\n\s*\? h\('button', \{[\s\S]{0,260}聊天（PoC）/u.test(splitText), splitText.slice(0, 300))
ok('a chat tab renders ChatPocPane', /tab\.kind === 'chat'[\s\S]{0,220}ChatPocPane/u.test(splitText), splitText.slice(0, 300))
ok('the chat tab carries the session name', /openInPane\(index, \{ kind: 'chat', name: 'chat' \}\)/u.test(splitText))
ok('layoutTabTarget still refuses a chat tab', layoutTabTarget({ kind: 'chat', name: 'chat' }, {}) === null, layoutTabTarget({ kind: 'chat', name: 'chat' }, {}))
ok('the PoC has no prompt call', !/\bprompt\s*\(/u.test(pocText))
ok('the PoC has no cancel call', !/\bcancel\s*\(/u.test(pocText))
ok('the PoC never opens the native session', !/openHostSession\s*\(/u.test(pocText))
ok('the PoC writes no localStorage key', !/localStorage\s*\./u.test(pocText))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT POC FAILED (${failures})`)
  process.exit(1)
}
console.log('chat poc ok')
