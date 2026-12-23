/**
 * P3: the chat tab v1 (two chat slots, target PDF, send / stop / stream).
 *
 *   node test/chat-pane.test.mjs
 *
 * Six groups, all plain Node:
 *   1. the window→messages reducer (`replace` / `append` / `prepend` /
 *      `settle-assistant`, live chunks, empty and malformed windows);
 *   2. the chapter session list and its per-slot mode filter;
 *   3. the target product list (chapter / translation / produced PDFs and HTML,
 *      deduped);
 *   4. locale pairs for the existing and the new chat keys;
 *   5. the pane's static contract: target chip, the two chat slots
 *      (答疑 / 习题 — N7b merged 会话 into 答疑; old extract/guide records fold
 *      into the default slot), prompt/cancel, Enter/Shift+Enter, and no
 *      native-session open / session creation;
 *   6. a server render proving the tab renders with no flag set.
 *
 * T-20261211-14 adds the per-mode assistant faces: `chatAvatarSrc` maps the
 * slot being shown to its vendored picture (答疑 shares the old 会话 picture,
 * 习题 keeps its own, with the old assistant picture as the guide/extract
 * fallback and 答疑 as the default), and the message list plus the prefix
 * placeholder hand the active slot down.
 *
 * T-20261213-avatar turns that default into a neutral 39px tile with the
 * slot's initial, and gives the user marker the signed-in account's picture
 * (`GET /pdfdesk/avatar`) with a 39px 「我」 tile as the fallback. The vendored
 * faces remain an opt-in skin table and are never rendered by default.
 *
 * T-20261211-15 (boss 2026-12-11 11:5x) moves 另起 back onto the composer's
 * tool row after the chips, and adds the temporary "generating, N seconds"
 * assistant row: its pure baseline/replace/seconds helpers, the send wiring
 * that records and clears it, and the locale pair.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-pane
 */
import { readFileSync } from 'node:fs'

import {
  ARTIFACT_MENU_LIMIT,
  CHAT_AVATAR_INITIALS,
  CHAT_AVATAR_SOURCES,
  CHAT_BOTTOM_GAP,
  CHAT_DEFAULT_SLOT,
  CHAT_SLOTS,
  ChatAvatar,
  ChatBubble,
  ChatPane,
  ChatPendingBubble,
  artifactProductOf,
  chapterSessionOptions,
  chatAvatarSrc,
  chatAvatarInitial,
  chatAtBottom,
  chatArtifactRows,
  composerContextMenu,
  chatMessages,
  chatPendingBaseline,
  chatPendingReplaced,
  chatHasLiveAssistant,
  chatTurnRowPlan,
  chatPendingSeconds,
  chatPromptText,
  FENCE_REMINDER,
  FENCE_REMINDER_END,
  FENCE_REMINDER_START,
  FENCE_REMINDER_TEXT,
  CHAPTER_OVERVIEW_HINT,
  QA_STYLE_HINT_PREFIX,
  QA_STYLE_HINTS,
  openAttachmentPage,
  promptWithFenceReminder,
  qaStyleHint,
  stripFenceReminder,
  chatTargetKey,
  chatTargetLabel,
  chatTargetsOf,
  emptyChatView,
  sessionsForSlot,
} from '../src/client/features/chat/pane.js'
import { promptWithAttachments } from '../src/client/features/chat/attachment-model.js'
import { LONGFORM_DETAIL_HINT, LONGFORM_OUTLINE_HINT } from '../src/client/features/chat/longform.js'
import { chatSlotOf } from '../src/client/shared/session-modes.js'
import { bindLocale, en, format, zh } from '../src/client/shared/locale.js'
import { readView } from '../src/client/shared/viewer-bus.js'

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
const empty = emptyChatView()
ok('the empty view has no messages', Array.isArray(empty.messages) && empty.messages.length === 0, empty)
ok('the empty view reports no stream', empty.streaming === false, empty)

const initial = chatMessages(windowOf([
  userEvent(1, '第一问'),
  assistantEvent(2, '第一答'),
]))
ok('a replace window renders user then assistant', initial.messages.length === 2, initial.messages)
ok('the user role and text survive', initial.messages[0].role === 'user' && initial.messages[0].text === '第一问', initial.messages[0])
ok('the assistant role and text survive', initial.messages[1].role === 'assistant' && initial.messages[1].text === '第一答', initial.messages[1])
ok('a settled window is not streaming', initial.streaming === false, initial)
ok('the view carries the three message keys plus the last turn/end marker',
  JSON.stringify(Object.keys(initial).sort()) === '["hasMore","lastTurnEndKind","lastTurnEndSeq","messages","streaming"]', Object.keys(initial))

const appended = chatMessages(windowOf([
  userEvent(1, '第一问'),
  assistantEvent(2, '第一答'),
  assistantEvent(3, '第二答', 2, 1),
], { kind: 'append', entries: [assistantEvent(3, '第二答', 2, 1)] }, true), true)
ok('append keeps the whole window in order', appended.messages.map(item => item.text).join('|') === '第一问|第一答|第二答', appended.messages)
ok('append reports the window has more', appended.hasMore === true, appended.hasMore)

const prepended = chatMessages(windowOf([
  userEvent(0, '更早的提问'),
  userEvent(1, '第一问'),
], { kind: 'prepend', entries: [userEvent(0, '更早的提问')] }))
ok('prepend renders the prepended entry first', prepended.messages[0].text === '更早的提问', prepended.messages)

const streaming = chatMessages(windowOf([
  userEvent(1, '第一问'),
  liveEvent('你'),
  liveEvent('好'),
], { kind: 'append', entries: [liveEvent('好')] }))
ok('live text-deltas accumulate into one row', streaming.messages.length === 2, streaming.messages)
ok('the live row is an assistant row', streaming.messages[1].role === 'assistant', streaming.messages[1])
ok('the live row carries the accumulated text', streaming.messages[1].text === '你好', streaming.messages[1])
ok('the live row says it is still streaming', streaming.messages[1].streaming === true && streaming.streaming === true, streaming)

const settledLive = chatMessages(windowOf([
  userEvent(1, '第一问'),
  liveEvent('你好'),
  assistantEvent(2, '你好', 1, 1),
], { kind: 'settle-assistant', attemptId: 'attempt-1', entry: { type: 'event', event: assistantEvent(2, '你好', 1, 1).event } }))
ok('a final message replaces its live row', settledLive.messages.length === 2, settledLive.messages)
ok('the final message is not duplicated by the live row', settledLive.messages[1].text === '你好' && settledLive.messages[1].streaming === false, settledLive.messages[1])
ok('the settled view is not streaming', settledLive.streaming === false, settledLive)

const settlementEntry = assistantEvent(9, '窗口里还没有的最终消息', 4, 1)
const settledNotYetListed = chatMessages(windowOf([userEvent(1, '第一问')], {
  kind: 'settle-assistant',
  attemptId: 'attempt-9',
  entry: { type: 'event', event: settlementEntry.event },
}))
ok('settle-assistant adds the durable entry it carries', settledNotYetListed.messages.length === 2, settledNotYetListed.messages)
ok('the added durable entry is the final message', settledNotYetListed.messages[1].text === '窗口里还没有的最终消息', settledNotYetListed.messages[1])

const abandoned = chatMessages(windowOf([
  userEvent(1, '第一问'),
  assistantEvent(2, '第一答', 1, 1),
  liveEvent('第二答写了一半', 2, 1, 'attempt-2'),
], { kind: 'settle-assistant', attemptId: 'attempt-2' }))
ok('an abandoned settlement drops its live row', abandoned.messages.length === 2, abandoned.messages)
ok('an abandoned settlement keeps the durable messages', abandoned.messages[1].text === '第一答', abandoned.messages)
ok('an abandoned settlement stops the stream', abandoned.streaming === false, abandoned)

const toolOnly = chatMessages(windowOf([
  userEvent(1, '第一问'),
  liveEvent('生成中的工具回合', 2, 1, 'attempt-tool'),
  assistantEvent(2, '', 2, 1),
]))
ok('a tool-only assistant message still settles its live row', toolOnly.messages.length === 1 && toolOnly.streaming === false, toolOnly.messages)

const attemptSettlement = chatMessages(windowOf([
  userEvent(1, '第一问'),
  liveEvent('工具回合', 2, 1, 'attempt-tool'),
], {
  kind: 'settle-assistant',
  attemptId: 'attempt-tool',
  entry: { type: 'event', event: { type: 'assistant/attempt', seq: 3, time: 3, data: { turn: 2, step: 1, stream: [] } } },
}))
ok('an assistant/attempt settlement drops the live row', attemptSettlement.messages.length === 1 && attemptSettlement.streaming === false, attemptSettlement.messages)

const unknownChunk = chatMessages(windowOf([
  userEvent(1, '第一问'),
  assistantEvent(2, '第一答', 1, 1),
  liveEvent('', 2, 1, 'attempt-2', { type: 'tool-call-delta', index: 0, id: 'c1', argumentsDelta: '{}' }),
], { kind: 'mystery', entries: [] }))
ok('an unknown change kind still keeps the final message', unknownChunk.messages.some(item => item.text === '第一答' && item.streaming === false), unknownChunk.messages)
ok('an unrecognised chunk still keeps a live row', unknownChunk.messages.some(item => item.text === '' && item.streaming === true), unknownChunk.messages)

const blockEnd = chatMessages(windowOf([
  liveEvent('', 1, 1, 'attempt-1', { type: 'block-end', index: 0, block: { type: 'text', text: '完整文本' } }),
]))
ok('a replayed block-end text is not lost', blockEnd.messages[0].text === '完整文本', blockEnd.messages)

const specShape = chatMessages(windowOf([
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
  const view = chatMessages(value)
  ok(`a bad window (${name}) does not throw`, view.messages.length === 0 && view.streaming === false, view)
}

/* --------------------------------------------------------- session list -- */
// P3-2b: the list is the page's `sessionIndex.records` (one Record per
// session/chapter/artifact). Each row already carries the book id the model
// resolved from the title (old book-title sessions included) and the chapter.
const chapterRecord = (sessionId, code, mode, updatedAt, extra = {}) => ({
  sessionId,
  bookId: 'book-1',
  code,
  artifact: '',
  mode,
  listed: true,
  displayTitle: '',
  title: `[book-1 ${code}] ${mode}`,
  running: false,
  updatedAt,
  ...extra,
})
const records = [
  chapterRecord('s-qa', 'c01', 'qa', 20, { title: '[book-1 c01] 答疑·精读' }),
  chapterRecord('s-guide', 'c01', 'guide', 30, { title: '[book-1 c01] 导读', running: true }),
  chapterRecord('s-other', 'c02', 'qa', 40, { title: '[book-1 c02] 答疑' }),
  chapterRecord('s-artifact', 'c01', 'qa', 50, { artifact: '笔记', title: '[book-1 c01] 笔记 · 答疑' }),
  chapterRecord('s-old-title', 'c01', 'extract', 10, { title: '[代数学基础 c01] 提取' }),
  chapterRecord('s-exercise', 'c01', 'exercise', 60, { title: '[book-1 c01] 习题' }),
  chapterRecord('s-extract', 'c01', 'extract', 5, { title: '[book-1 c01] 提取' }),
]
const rows = chapterSessionOptions(records, 'book-1', 'c01')
ok('only the current chapter is listed', rows.length === 5, rows)
ok('the newest session comes first', rows[0].id === 's-exercise', rows.map(row => row.id))
ok('another chapter is not listed', !rows.some(row => row.id === 's-other'), rows.map(row => row.id))
ok('an artifact session stays out of the chapter list', !rows.some(row => row.id === 's-artifact'), rows.map(row => row.id))
ok('a record whose title carries the old book title is still found', rows.some(row => row.id === 's-old-title'), rows.map(row => row.id))
ok('the running flag reaches the row', rows.find(row => row.id === 's-guide')?.running === true, rows)
ok('the mode word reaches the row', rows.find(row => row.id === 's-qa')?.modeText === '答疑', rows)
ok('a missing record list is an empty chapter', chapterSessionOptions(null, 'book-1', 'c01').length === 0)
ok('a missing chapter is an empty list', chapterSessionOptions(records, 'book-1', '').length === 0)

// A pending intent is a real row: it is the session the chat just asked for,
// and it must be visible while the prefix/OCR is still being built.
const pendingRow = chapterRecord('s-pending', 'c01', 'qa', 70, { pending: true, title: '[book-1 c01] 答疑' })
const withPending = chapterSessionOptions([...records, pendingRow], 'book-1', 'c01')
ok('a pending record appears in the chapter list',
  withPending[0]?.id === 's-pending' && withPending.filter(row => row.id === 's-pending').length === 1,
  withPending.map(row => row.id))

// A listed Record that belongs to a product of this chapter (artifact !== '')
// stays out even when it is the newest one.
const productRow = chapterRecord('s-product', 'c01', 'qa', 90, { artifact: '讲义' })
const withProduct = chapterSessionOptions([...records, productRow], 'book-1', 'c01')
ok('an artifact record is excluded',
  !withProduct.some(row => row.id === 's-product') && withProduct.length === 5, withProduct.map(row => row.id))

// The same session can be recorded twice (a title claim plus a link, a stale
// duplicate after a rename); it is still one row.
const duplicated = chapterSessionOptions([...records, chapterRecord('s-qa', 'c01', 'qa', 25)], 'book-1', 'c01')
ok('a duplicated session id is one row',
  duplicated.length === 5 && duplicated.filter(row => row.id === 's-qa').length === 1, duplicated.map(row => row.id))

// The model keeps the old order: one pass per mode in ALL_MODES (visible on a
// tie) and newest first overall; product sessions stay out of the chapter list.
const tieRecords = [
  chapterRecord('s-tie-qa', 'c01', 'qa', 100),
  chapterRecord('s-tie-guide', 'c01', 'guide', 100),
  chapterRecord('s-tie-extract', 'c01', 'extract', 200),
  chapterRecord('s-tie-artifact', 'c01', 'qa', 300, { artifact: '笔记' }),
]
const tieRows = chapterSessionOptions(tieRecords, 'book-1', 'c01')
ok('the chapter list keeps the mode order on a tie, newest first, and drops product sessions',
  tieRows.map(row => row.id).join('|') === 's-tie-extract|s-tie-qa|s-tie-guide'
  && !tieRows.some(row => row.id === 's-tie-artifact'), tieRows)

/* ------------------------------------------------------------ per slot -- */
// N7b: `sessionsForSlot` filters through `chatSlotOf`, so 答疑 owns the slot
// default: the old general row, its own qa row and the legacy extract/guide
// rows all land there; 习题 stays its own.
const qaRows = sessionsForSlot(rows, 'qa')
ok('the qa slot collects the default-slot rows (qa plus the folded legacy modes)',
  qaRows.length === 4 && qaRows.some(row => row.mode === 'qa')
  && !qaRows.some(row => row.mode === 'exercise'), qaRows)
ok('the dropped guide/extract slots list nothing (their rows fold into qa)',
  sessionsForSlot(rows, 'guide').length === 0 && sessionsForSlot(rows, 'extract').length === 0)
const exerciseRows = sessionsForSlot(rows, 'exercise')
ok('the exercise slot lists only exercise sessions',
  exerciseRows.length === 1 && exerciseRows[0].id === 's-exercise', exerciseRows)
const generalRow = chapterRecord('s-general', 'c01', 'general', 80, { title: '[book-1 c01] 会话' })
const generalRows = chapterSessionOptions([generalRow], 'book-1', 'c01')
ok('the old general row keeps its 会话 title word but reads as the qa slot',
  generalRows.length === 1 && generalRows[0].mode === 'general' && generalRows[0].modeText === '会话'
  && sessionsForSlot(generalRows, 'qa').length === 1, generalRows)
ok('a general session no longer has a slot of its own',
  ['general', 'extract', 'guide'].every(mode => sessionsForSlot(generalRows, mode).length === 0), generalRows)
ok('every slot keeps only the rows chatSlotOf maps to it',
  CHAT_SLOTS.every(slot => sessionsForSlot(rows, slot.mode).every(row => chatSlotOf(row.mode) === slot.mode)), CHAT_SLOTS)
ok('a missing list or a missing mode is empty',
  sessionsForSlot(null, 'qa').length === 0 && sessionsForSlot(rows, '').length === 0)

/* --------------------------------------------------------------- targets -- */
const chapter = {
  panes: [
    { tabs: [{ kind: 'reader' }, { kind: 'translated' }, { kind: 'note', name: 'b.pdf' }, { kind: 'chat', name: 'chat' }] },
    { tabs: [{ kind: 'reader' }, { kind: 'note', name: 'b.pdf' }, { kind: 'note', name: 'a.pdf' }, { kind: 'blank' }] },
  ],
}
const targets = chatTargetsOf(chapter, [], 'book-1', 'c01')
ok('the chapter PDF is the default target', chatTargetKey(targets[0]) === 'book-1|c01|reader|', targets)
ok('the translation is listed once', targets.filter(item => item.kind === 'translated').length === 1, targets)
ok('produced PDFs are listed once each across both panes',
  targets.filter(item => item.kind === 'note').map(item => item.name).join('|') === 'b.pdf|a.pdf', targets)
ok('blank and chat tabs are not targets',
  !targets.some(item => item.kind === 'blank' || item.kind === 'chat'), targets)
ok('an empty chapter still offers the chapter PDF',
  chatTargetsOf({}).length === 1 && chatTargetKey(chatTargetsOf({})[0]) === '||reader|')
for (const [name, value] of [
  ['null', null],
  ['undefined', undefined],
  ['a string panes field', { panes: 'nope' }],
  ['null panes and tabs', { panes: [null, { tabs: 'x' }, { tabs: [null, {}, { kind: 'note' }] }] }],
]) {
  const found = chatTargetsOf(value)
  ok(`a bad chapter (${name}) keeps only the chapter PDF`,
    found.length === 1 && chatTargetKey(found[0]) === '||reader|', found)
}
// P3-1b: a target names the chapter it belongs to (spec §4.1), so a later
// chapter switch only swaps the target; the default key stays derivable.
const ownedTargets = chatTargetsOf(chapter, [], 'book-1', 'c01')
ok('every target names its chapter and the default target key is stable',
  ownedTargets.every(item => item.bookId === 'book-1' && item.code === 'c01')
  && chatTargetKey(ownedTargets[0]) === 'book-1|c01|reader|'
  && chatTargetKey({ bookId: 'book-1', code: 'c01', kind: 'reader', name: '' }) === 'book-1|c01|reader|'
  && chatTargetKey(chatTargetsOf({}, [], 'book-1', 'c01')[0]) === 'book-1|c01|reader|', ownedTargets)

/* ---------------------------------------------------- artifact targets -- */
const producedOnly = chatTargetsOf({ panes: [] }, [{ name: 'c.pdf' }], 'book-1', 'c01')
ok('a produced PDF is a target without being opened as a tab',
  producedOnly.length === 2 && chatTargetKey(producedOnly[0]) === 'book-1|c01|reader|'
  && chatTargetKey(producedOnly[1]) === 'book-1|c01|note|c.pdf', producedOnly)
const withProducts = chatTargetsOf(chapter, [{ name: 'a.pdf' }, { name: 'b.pdf' }], 'book-1', 'c01')
ok('an open produced PDF is not listed twice',
  withProducts.filter(item => item.kind === 'note').length === 2, withProducts)
ok('duplicate product rows collapse',
  chatTargetsOf({ panes: [] }, [{ name: 'c.pdf' }, { name: 'c.pdf' }]).length === 2)
const badProducts = chatTargetsOf({ panes: [] }, [null, 1, {}, { name: '' }, { name: 'd.pdf' }, 'x'], 'book-1', 'c01')
ok('bad product rows are ignored',
  badProducts.length === 2 && chatTargetKey(badProducts[1]) === 'book-1|c01|note|d.pdf', badProducts)
ok('the products argument is optional',
  chatTargetsOf(chapter).length === 4 && chatTargetsOf(chapter, null).length === 4)

/* ----------------------------------------------------- html targets (S4) -- */
// S4: a produced HTML is the screen product, so it is a target with the layout's
// `html` kind; HTML and PDF of one stem are one product, and tabs come first.
const htmlChapter = {
  panes: [
    { tabs: [{ kind: 'html', name: 'd.html' }, { kind: 'note', name: 'd.pdf' }] },
    { tabs: [{ kind: 'note', name: 'e.pdf' }, { kind: 'html', name: 'e.html' }] },
  ],
}
const htmlTabTargets = chatTargetsOf(htmlChapter, [], 'book-1', 'c01')
ok('an HTML tab is a chat target',
  htmlTabTargets.some(item => chatTargetKey(item) === 'book-1|c01|html|d.html'), htmlTabTargets)
ok('HTML and PDF of one stem produce one target, the first tab',
  htmlTabTargets.filter(item => item.kind === 'note' || item.kind === 'html').length === 2
  && htmlTabTargets.some(item => item.kind === 'note' && item.name === 'e.pdf'), htmlTabTargets)
ok('blank and chat tabs stay non-targets next to HTML',
  !htmlTabTargets.some(item => item.kind === 'blank' || item.kind === 'chat'), htmlTabTargets)
const htmlProductTargets = chatTargetsOf({ panes: [] }, [{ name: 'f.html', kind: 'html' }], 'book-1', 'c01')
ok('an HTML product is a target with the html kind',
  htmlProductTargets.length === 2
  && chatTargetKey(htmlProductTargets[1]) === 'book-1|c01|html|f.html', htmlProductTargets)
const legacyProductTargets = chatTargetsOf({ panes: [] }, [{ name: 'g.pdf' }], 'book-1', 'c01')
ok('a legacy product row without kind is still a note',
  chatTargetKey(legacyProductTargets[1]) === 'book-1|c01|note|g.pdf', legacyProductTargets)
ok('two HTML targets keep distinct keys',
  chatTargetKey({ bookId: 'b', code: 'c', kind: 'html', name: 'a.html' }) === 'b|c|html|a.html'
  && chatTargetKey({ bookId: 'b', code: 'c', kind: 'html', name: 'a.html' })
    !== chatTargetKey({ bookId: 'b', code: 'c', kind: 'html', name: 'b.html' }))
ok('the html label drops .html and the note label still drops .pdf',
  chatTargetLabel({ kind: 'html', name: 'a.html' }) === 'a'
  && chatTargetLabel({ kind: 'note', name: 'a.pdf' }) === 'a'
  && chatTargetLabel({ kind: 'reader', name: '' }) === 'chatTargetChapter'
  && chatTargetLabel({ kind: 'translated', name: '' }) === 'translatedLabel')

/* -------------------------------------------------- artifact bubble -- */
// boss 2026-12-13: the composer's right-click menu adds a produced file to the
// draft as an address. The rows are the chapter's products: one per stem, the
// HTML screen page before its PDF, sorted by file name, at most 20 — so a
// chapter with a long folder still opens a menu, and one product is one row.
const menuProducts = [
  { name: 'b.pdf' }, { name: 'a.html' }, { name: 'a.md' }, null, 1,
  { name: '' }, { name: '.md' }, { name: 'c' },
]
const menuRows = chatArtifactRows(menuProducts)
ok('the menu lists one row per product stem, sorted by file name',
  JSON.stringify(menuRows) === JSON.stringify([
    { stem: 'a', name: 'a.html' },
    { stem: 'b', name: 'b.pdf' },
    { stem: 'c', name: 'c' },
  ]), menuRows)
ok('the HTML screen page represents a product that also has a PDF',
  menuRows.some(row => row.stem === 'a' && row.name === 'a.html'), menuRows)
ok('a missing, empty or malformed product list is an empty menu',
  chatArtifactRows(null).length === 0 && chatArtifactRows([]).length === 0
  && chatArtifactRows([null, 1, {}, { name: '' }, 'x']).length === 0)
const manyProducts = Array.from({ length: 25 }, (unused, index) => ({ name: `p${String(index).padStart(2, '0')}.pdf` }))
const cappedRows = chatArtifactRows(manyProducts)
ok('the menu stops at its 20-row cap and keeps the first names',
  ARTIFACT_MENU_LIMIT === 20 && cappedRows.length === 20
  && cappedRows[0].stem === 'p00' && cappedRows[19].stem === 'p19', cappedRows.map(row => row.stem))
ok('a product stem resolves to its HTML screen page first, then its PDF',
  JSON.stringify(artifactProductOf([{ name: 'a.pdf' }, { name: 'a.html' }], 'a')) === JSON.stringify({ name: 'a.html', kind: 'html' })
  && JSON.stringify(artifactProductOf([{ name: 'a.pdf' }], 'a')) === JSON.stringify({ name: 'a.pdf', kind: 'note' })
  && artifactProductOf([{ name: 'a.md', kind: 'html' }], 'a')?.kind === 'html',
  [artifactProductOf([{ name: 'a.pdf' }, { name: 'a.html' }], 'a'), artifactProductOf([{ name: 'a.pdf' }], 'a')])
ok('a Markdown product names the screen page, outranking its PDF like the target chip',
  JSON.stringify(artifactProductOf([{ name: 'a.md' }, { name: 'a.pdf' }], 'a')) === JSON.stringify({ name: 'a.html', kind: 'html' })
  && JSON.stringify(artifactProductOf([{ name: 'a.md' }], 'a')) === JSON.stringify({ name: 'a.html', kind: 'html' })
  && JSON.stringify(artifactProductOf([{ name: 'a.pdf' }, { name: 'a.md' }], 'a')) === JSON.stringify({ name: 'a.html', kind: 'html' }),
  [artifactProductOf([{ name: 'a.md' }, { name: 'a.pdf' }], 'a'), artifactProductOf([{ name: 'a.md' }], 'a')])
ok('a product the chapter no longer has resolves to nothing (a no-op, not a guess)',
  artifactProductOf([{ name: 'a.pdf' }], 'b') === null
  && artifactProductOf([{ name: 'a.pdf' }], '') === null
  && artifactProductOf([{ name: 'a.pdf' }], null) === null
  && artifactProductOf(null, 'a') === null
  && artifactProductOf([{ name: 'a.pdf' }], '  a  ').name === 'a.pdf')

// The host's own text menu is the only way to copy and paste in the box, so the
// composer menu only claims a click an empty, unselected box has nothing to
// offer for. A selection, a box that already holds text, and Shift + right-click
// all reach the host; a fake DOM event pins that with `defaultPrevented`.
const menuEvent = (extra = {}) => ({
  defaultPrevented: false,
  propagationStopped: false,
  clientX: 10,
  clientY: 20,
  preventDefault() { this.defaultPrevented = true },
  stopPropagation() { this.propagationStopped = true },
  ...extra,
})
const selectedEvent = menuEvent()
let selectedOpen = null
ok('a selection keeps the host menu and is never prevented',
  composerContextMenu(selectedEvent, { draft: '选中的文字', selectionStart: 0, selectionEnd: 3 }, at => { selectedOpen = at }) === false
  && selectedEvent.defaultPrevented === false
  && selectedEvent.propagationStopped === false
  && selectedOpen === null, selectedEvent)
const textEvent = menuEvent()
ok('a box with text and no selection keeps the host menu (paste / select all)',
  composerContextMenu(textEvent, { draft: '还要粘贴', selectionStart: 4, selectionEnd: 4 }, () => {}) === false
  && textEvent.defaultPrevented === false, textEvent)
const emptyEvent = menuEvent()
let emptyAt = null
ok('only an empty, unselected composer opens the product menu',
  composerContextMenu(emptyEvent, { draft: '', selectionStart: 0, selectionEnd: 0 }, at => { emptyAt = at }) === true
  && emptyEvent.defaultPrevented === true
  && emptyEvent.propagationStopped === true
  && emptyAt !== null && emptyAt.x === 10 && emptyAt.y === 20, emptyEvent)
const shiftEvent = menuEvent({ shiftKey: true })
ok('Shift + right-click always keeps the host menu',
  composerContextMenu(shiftEvent, { draft: '', selectionStart: 0, selectionEnd: 0 }, () => {}) === false
  && shiftEvent.defaultPrevented === false, shiftEvent)
ok('a right click outside the box (no selection numbers) still opens the menu',
  composerContextMenu(menuEvent(), { draft: '' }, () => {}) === true)
ok('a malformed event never claims the click',
  composerContextMenu(null, null, null) === false && composerContextMenu(undefined) === false)

/* ------------------------------------------------------- prompt text -- */
const readerTarget = { kind: 'reader', name: '' }
const noteTarget = { kind: 'note', name: 'a.pdf' }
const translatedTarget = { kind: 'translated', name: '' }
const htmlTarget = { kind: 'html', name: 'a.html' }
ok('the chapter PDF sends the text unchanged', chatPromptText('问题', readerTarget) === '问题')
const notePrompt = chatPromptText('问题', noteTarget)
ok('a produced PDF adds the focus line',
  notePrompt.startsWith('chatTargetPrompt\n\n') && notePrompt.endsWith('问题'), notePrompt)
const translatedPrompt = chatPromptText('问题', translatedTarget)
ok('the translation adds the focus line',
  translatedPrompt.startsWith('chatTargetPrompt\n\n') && translatedPrompt.endsWith('问题'), translatedPrompt)
const htmlPrompt = chatPromptText('问题', htmlTarget)
ok('an HTML target adds the focus line',
  htmlPrompt.startsWith('chatTargetPrompt\n\n') && htmlPrompt.endsWith('问题'), htmlPrompt)
ok('the focus line and the question are separated by a blank line',
  notePrompt.includes('\n\n问题'), notePrompt)
ok('an unknown target kind sends the text unchanged',
  chatPromptText('问题', { kind: 'exercise' }) === '问题')
ok('a missing target sends the text unchanged', chatPromptText('问题', null) === '问题')
ok('empty or blank text is never sent',
  chatPromptText('', noteTarget) === '' && chatPromptText('   ', noteTarget) === '')

/* ------------------------------------- answer-format reminder (fence) -- */
// 2026-12-13: a conversation's system prompt is frozen the moment it is
// created (`create.js` builds the seed, `questions/inject.js` pushes
// `qaContract` in once). The card-fence paragraph joined `qaContract` later,
// so an older 答疑 conversation never learns it: the model writes no
// `pdfdesk-card` fence, `extractCard` finds no card, and the 收入笔记 row stays
// hidden for good. The send path re-states the requirement in the prompt.
const questionAttachment = {
  kind: 'question',
  id: 'q1',
  label: '疑问 1',
  payload: { page: 12, address: 's-1.1' },
}
const remindedPrompt = promptWithFenceReminder('问题', 'qa', { rng: () => 0 })
ok('the reminder is on and names the fence the notes pipeline reads',
  FENCE_REMINDER === true
  && FENCE_REMINDER_TEXT.includes('pdfdesk-card')
  && FENCE_REMINDER_TEXT.includes('三行')
  && FENCE_REMINDER_TEXT.includes('单行 JSON'), FENCE_REMINDER_TEXT)
// 2026-12-13 late: the 「教科书式」 contract — one chain, every sentence
// self-contained, no lists/dashes, no self-test — must reach old sessions too.
ok('the reminder re-states the new voice and bans the old habits',
  FENCE_REMINDER_TEXT.includes('像给这本书的笔记续写一段')
  && FENCE_REMINDER_TEXT.includes('用「我们」')
  && FENCE_REMINDER_TEXT.includes('第一段必须只写一句「你问的是……」')
  && FENCE_REMINDER_TEXT.includes('段后必须真正空一行')
  && FENCE_REMINDER_TEXT.includes('只写一条链')
  && FENCE_REMINDER_TEXT.includes('每句话自足')
  && FENCE_REMINDER_TEXT.includes('只答被问的点')
  && FENCE_REMINDER_TEXT.includes('不预告下一步')
  && FENCE_REMINDER_TEXT.includes('不要列表')
  && FENCE_REMINDER_TEXT.includes('不要破折号')
  && FENCE_REMINDER_TEXT.includes('最多加粗一个术语')
  && FENCE_REMINDER_TEXT.includes('不留口子、不要自测')
  && FENCE_REMINDER_TEXT.includes('「你卡的是 / 念头只有一个」')
  && FENCE_REMINDER_TEXT.includes('「三段 / 500 字」作废'), FENCE_REMINDER_TEXT)
// 2026-12-16: an old conversation's frozen seed cannot learn the new
// variation/confirmation rules from `qaContract`, so the per-turn reminder
// carries the same two rules in the same voice.
ok('the reminder re-states the variation rule and the option-confirmation rule',
  FENCE_REMINDER_TEXT.includes('写法不设模板')
  && FENCE_REMINDER_TEXT.includes('开头固定只写「你问的是……」')
  && FENCE_REMINDER_TEXT.includes('正文从第二段起再换起句、衔接、句长、公式排布和可选加粗')
  && FENCE_REMINDER_TEXT.includes('开头固定句、答案、公式、结论、结构、字数上限和围栏都不变')
  && FENCE_REMINDER_TEXT.includes('不确定时先自己查书')
  && FENCE_REMINDER_TEXT.includes('2–4 个具体编号选项')
  && FENCE_REMINDER_TEXT.includes('确认轮是唯一允许编号列表的地方')
  && FENCE_REMINDER_TEXT.includes('不回答任何一项、不输出 pdfdesk-card 围栏、不调用 concept_mark')
  && !FENCE_REMINDER_TEXT.includes('信息不足只反问一句'),
  FENCE_REMINDER_TEXT)
ok('chapter-wide answers are asked for semantic paragraphs, single-point answers stay one paragraph',
  FENCE_REMINDER_TEXT.includes('按语义分成 2–4 段')
  && FENCE_REMINDER_TEXT.includes('只问一个点的仍只写一段')
  && zh.qaContract.includes('按语义分成 2–4 段')
  && en.qaContract.includes('2–4 semantic paragraphs')
  && en.qaContract.includes('a question about one point stays one paragraph'),
  { reminder: FENCE_REMINDER_TEXT.slice(0, 260), zh: zh.qaContract.slice(300, 700) })
ok('a qa turn carries the hidden reminder block',
  remindedPrompt.startsWith(`${FENCE_REMINDER_START}\n`)
  && remindedPrompt.includes(`${FENCE_REMINDER_TEXT}\n${QA_STYLE_HINT_PREFIX}${QA_STYLE_HINTS[0]}\n${FENCE_REMINDER_END}`), remindedPrompt)
ok('the reminder sits ahead of the reader text, which stays last',
  remindedPrompt.endsWith('\n\n问题')
  && remindedPrompt.indexOf(FENCE_REMINDER_END) < remindedPrompt.lastIndexOf('问题'),
  remindedPrompt)
ok('the reminder is added exactly once per turn',
  remindedPrompt.split(FENCE_REMINDER_START).length - 1 === 1, remindedPrompt)
ok('a body that already carries the block is not doubled',
  promptWithFenceReminder(remindedPrompt, 'qa') === remindedPrompt)
// A new session's seed already holds the fence paragraph in `qaContract`; the
// extra block is redundant there, and that redundancy is still just one block.
ok('a session whose seed already has the contract still gets one reminder',
  promptWithFenceReminder(`${zh.qaContract}\n\n问题`, 'qa', { rng: () => 0.5 }).split(FENCE_REMINDER_START).length - 1 === 1)
ok('the qa contract opens as a continuation of the book notes',
  zh.qaContract.startsWith('答疑写法：像给这本书的笔记续写一段。用「我们」')
  && en.qaContract.startsWith("Answer style: write as if continuing this book's notes. Use 「we」"),
  zh.qaContract.slice(0, 60))
ok('the qa contracts require one fixed standalone lead paragraph before the answer',
  zh.qaContract.includes('第一段必须只写一句「你问的是……」')
  && zh.qaContract.includes('这一句单独成段，段后必须真正空一行')
  && en.qaContract.includes('The first paragraph must be exactly one sentence beginning 「你问的是……」')
  && en.qaContract.includes('followed by a real blank line')
  && !zh.qaContract.includes('第一句先写清「我们在问什么」')
  && !en.qaContract.includes('Open by saying what we are asking'))
ok('the qa contracts keep the lead sentence fixed while varying only the body wording',
  zh.qaContract.includes('开头固定只写「你问的是……」')
  && zh.qaContract.includes('开头固定句同样不能换')
  && zh.qaContract.includes('你问的是：$E$ 里哪些元素是必然存在的？\n\n任何子域')
  && en.qaContract.includes('The opening sentence is fixed: always 「你问的是……」')
  && en.qaContract.includes('the fixed opening sentence never changes either')
  && en.qaContract.includes('你问的是：which elements of E necessarily exist?\n\nEvery subfield'),
  zh.qaContract.slice(0, 420))
ok('every qa prompt channel (reminder, style hint, tier seeds, longform) carries the fixed lead',
  FENCE_REMINDER_TEXT.includes('第一段必须只写一句「你问的是……」')
  && QA_STYLE_HINTS[0].includes('开头固定只写「你问的是……」')
  && ['tierSeed.quick', 'tierSeed.close', 'tierSeed.long'].every(key => zh[key].includes('「你问的是……」') && en[key].includes('「你问的是……」'))
  && LONGFORM_OUTLINE_HINT.includes('开头固定只写一句「你问的是……」')
  && LONGFORM_DETAIL_HINT.includes('开头仍固定只写一句「你问的是……」'),
  { reminder: FENCE_REMINDER_TEXT.slice(0, 120), outline: LONGFORM_OUTLINE_HINT })
ok('the qa contract sets a per-type budget instead of one global length',
  ['A ≤120 字', 'B ≤150 字', 'C ≤200 字', 'D ≤150 字', 'E 文字 ≤100 字', 'F ≤100 字', 'G 文字 ≤120 字', 'H ≤220 字']
    .every(token => zh.qaContract.includes(token))
  && ['A ≤120 characters', 'B ≤150;', 'C ≤200;', 'D ≤150;', 'E ≤100 of text', 'F ≤100;', 'G ≤120 of text', 'H ≤220.']
    .every(token => en.qaContract.includes(token)),
  zh.qaContract.slice(200, 520))
// 2026-12-13 late: the user's own note is prose — no lists, no dashes, no
// whole-sentence bold, and the C type's cap moved from 150 to 200.
ok('the qa contract writes prose with at most one bold term',
  zh.qaContract.includes('不列表、不用破折号')
  && zh.qaContract.includes('最多把一个术语加粗')
  && en.qaContract.includes('do not use lists or dashes')
  && en.qaContract.includes('bold at most one term')
  && !zh.qaContract.includes('（i）（ii）（iii）')
  && !en.qaContract.includes('(i)(ii)(iii)'),
  zh.qaContract.slice(0, 300))
ok('the qa contract answers only the point asked and leaves no black box',
  zh.qaContract.includes('只答被问的那点，讲到问题为止')
  && zh.qaContract.includes('不预告下一步')
  && zh.qaContract.includes('不留黑箱')
  && en.qaContract.includes('Answer only what was asked and stop at the question')
  && en.qaContract.includes('no preview of the next step')
  && en.qaContract.includes('leave no black box'),
  zh.qaContract.slice(300, 700))
ok('the qa contract keeps one chain, self-contained sentences and no meta-narration',
  zh.qaContract.includes('理由只写一条链')
  && zh.qaContract.includes('每句话要自足')
  && zh.qaContract.includes('不写「这一步」「这样一来」「白给的」「本质上」「说白了」')
  && en.qaContract.includes('Give one chain of reasons')
  && en.qaContract.includes('Every sentence must stand on its own')
  && en.qaContract.includes('Never write 「this step」, 「in this way」, 「given for free」, 「essentially」 or 「put plainly」'),
  zh.qaContract.slice(100, 500))
// 2026-12-13 late: the voice sample uses the reader's final verbs; the words the
// user rejected (躲不掉的 / 收起来 / 定死) must not come back through it.
ok('the qa contract voice sample uses the final verbs and drops the rejected ones',
  zh.qaContract.includes('必然存在') && zh.qaContract.includes('收集起来') && zh.qaContract.includes('唯一确定')
  && zh.qaContract.includes('包含 $S$ 的最小子域')
  && en.qaContract.includes('necessarily exist') && en.qaContract.includes('collecting')
  && en.qaContract.includes('uniquely determined by the image of 1')
  && en.qaContract.includes('the smallest subfield containing $S$')
  && !zh.qaContract.includes('躲不掉的') && !zh.qaContract.includes('收起来') && !zh.qaContract.includes('定死')
  && !en.qaContract.includes('nothing can avoid') && !en.qaContract.includes('pinned down'),
  zh.qaContract.slice(-700))
ok('the qa contract no longer promises the 500 字 / 3 段 budget',
  !zh.qaContract.includes('硬上限 500 字、3 段') && !zh.qaContract.includes('按题自适应')
  && !en.qaContract.includes('hard cap is 500 characters and 3 paragraphs'))
ok('a non-qa slot carries no reminder',
  promptWithFenceReminder('问题', 'exercise') === '问题'
  && promptWithFenceReminder('问题', 'guide') === '问题'
  && promptWithFenceReminder('问题', null) === '问题'
  && promptWithFenceReminder('问题', undefined) === '问题')
ok('an empty body never becomes a reminder-only prompt',
  promptWithFenceReminder('', 'qa') === ''
  && promptWithFenceReminder('   ', 'qa') === '   '
  && promptWithFenceReminder(undefined, 'qa') === '')
ok('the reminder strips back to the reader text alone',
  stripFenceReminder(remindedPrompt) === '问题'
  && stripFenceReminder(`${FENCE_REMINDER_START}\n半截`) === ''
  && stripFenceReminder('问题') === '问题'
  && stripFenceReminder(null) === '')
// The qa prompt is the attachment block plus the reminder; stripping must
// return the typed words and leave the parsed attachment list intact.
const remindedWithAttachment = promptWithFenceReminder(
  promptWithAttachments('问题', [questionAttachment]),
  'qa',
  { rng: () => 0.25 },
)
const remindedView = chatMessages(windowOf([userEvent(1, remindedWithAttachment)]))
ok('the reminder never reaches the rendered user row',
  remindedView.messages.length === 1
  && remindedView.messages[0].text === '问题'
  && !remindedView.messages[0].text.includes(FENCE_REMINDER_START), remindedView.messages)
ok('the reminder beside an attachment keeps the quote row',
  Array.isArray(remindedView.messages[0].attachments)
  && remindedView.messages[0].attachments.length === 1
  && remindedView.messages[0].attachments[0].id === 'q1', remindedView.messages[0].attachments)

/* ----------------------- per-turn surface-only style hint (12-16) -- */
// The ordinary qa turn draws one whitelisted surface hint into the SAME
// hidden reminder block: wording only — answer, formulas, structure, length
// and fence are unchanged. `rng` is injected so no test depends on chance.
ok('the style-hint whitelist holds 3–4 distinct non-empty hints',
  Array.isArray(QA_STYLE_HINTS)
  && QA_STYLE_HINTS.length >= 3 && QA_STYLE_HINTS.length <= 4
  && new Set(QA_STYLE_HINTS).size === QA_STYLE_HINTS.length
  && QA_STYLE_HINTS.every(hint => typeof hint === 'string' && hint.includes('本轮') && hint.trim() === hint),
  QA_STYLE_HINTS)
ok('every style hint is guarded as wording-only, with the same fixed tail',
  QA_STYLE_HINT_PREFIX.includes('答案、公式、结论、结构、字数上限与围栏都不变')
  && QA_STYLE_HINTS.every(hint => !/[≤≥]|\d{2,}/u.test(hint)),
  QA_STYLE_HINT_PREFIX)
ok('qaStyleHint draws from the whitelist, including invalid rng values',
  qaStyleHint(() => 0) === QA_STYLE_HINTS[0]
  && qaStyleHint(() => 0.2499) === QA_STYLE_HINTS[0]
  && qaStyleHint(() => 0.25) === QA_STYLE_HINTS[1]
  && qaStyleHint(() => 0.9999) === QA_STYLE_HINTS[QA_STYLE_HINTS.length - 1]
  && [Number.NaN, -1, 1, 2, 9e99, undefined, null, 'x'].every(draw => QA_STYLE_HINTS.includes(qaStyleHint(() => draw))),
  QA_STYLE_HINTS.map((_, index) => qaStyleHint(() => (index + 0.5) / QA_STYLE_HINTS.length)))
ok('the random pick can reach every whitelisted hint',
  new Set(Array.from({ length: 40 }, (_, index) => qaStyleHint(() => (index + 0.5) / 40))).size === QA_STYLE_HINTS.length)
const deterministicDraws = Array.from({ length: QA_STYLE_HINTS.length }, (_, index) => (index + 0.5) / QA_STYLE_HINTS.length)
const saltedPrompts = deterministicDraws.map(draw => promptWithFenceReminder('问题', 'qa', { rng: () => draw }))
ok('a qa turn carries exactly one hidden block with exactly one whitelisted hint',
  saltedPrompts.every(text => text.split(FENCE_REMINDER_START).length - 1 === 1
    && text.split(FENCE_REMINDER_END).length - 1 === 1
    && text.includes(FENCE_REMINDER_TEXT)
    && QA_STYLE_HINTS.some(hint => text.includes(`${QA_STYLE_HINT_PREFIX}${hint}\n${FENCE_REMINDER_END}`))
    && stripFenceReminder(text) === '问题'),
  saltedPrompts.map(text => text.slice(-360)))
ok('different rng draws select different whitelisted hints inside the block',
  new Set(saltedPrompts.map(text => text.slice(text.indexOf(QA_STYLE_HINT_PREFIX), text.indexOf(FENCE_REMINDER_END)))).size === QA_STYLE_HINTS.length)
{
  const earlyPaneText = readFileSync(new URL('../src/client/features/chat/pane.js', import.meta.url), 'utf8')
  const noSalt = promptWithFenceReminder('问题', 'qa', { vary: false, rng: () => 0 })
  ok('the fixed-structure longform outline turn carries no random style hint',
    noSalt.includes(`${FENCE_REMINDER_TEXT}\n${FENCE_REMINDER_END}`)
    && !noSalt.includes(QA_STYLE_HINT_PREFIX)
    && noSalt.split(FENCE_REMINDER_START).length - 1 === 1
    && stripFenceReminder(noSalt) === '问题',
    noSalt.slice(-320))
  ok('the send path suppresses the random hint for longform outline and overview turns',
    /promptWithFenceReminder\(\s*promptWithAttachments\(chatPromptText\(text, target\), attached\),\s*activeSlot,\s*\{\s*vary: opts\.longform !== 'outline' && !overviewTurn,\s*overview: overviewTurn\s*\},?\s*\)/u.test(earlyPaneText)
    && /const promptText = internal\s*\?\s*text\s*:\s*\(opts\.longform === 'outline' \? longformOutlinePrompt\(ordinaryPrompt\) : ordinaryPrompt\)/u.test(earlyPaneText)
    && /overviewTurn = kind === OVERVIEW_INTENT/u.test(earlyPaneText),
    earlyPaneText.slice(earlyPaneText.indexOf('const ordinaryPrompt = promptWithFenceReminder'), earlyPaneText.indexOf('const ordinaryPrompt = promptWithFenceReminder') + 460))
}

/* -------------------------- chapter-problem overview (12-21) -- */
// The reader asks “这一章大概是讲什么” — not a point question and not a review
// long form. The overview contract is a one-turn replacement: it lifts the
// single-chain/length limits, restores the real question to 「你问的是」 and
// keeps the lead, plain voice and final card fence.
{
  const overviewPrompt = promptWithFenceReminder('这一章大概是讲什么的？', 'qa', { overview: true, rng: () => 0 })
  ok('an overview qa turn carries the chapter-overview contract alone',
    overviewPrompt.split(FENCE_REMINDER_START).length - 1 === 1
    && overviewPrompt.includes(`${FENCE_REMINDER_START}\n${CHAPTER_OVERVIEW_HINT}\n${FENCE_REMINDER_END}`)
    && !overviewPrompt.includes(QA_STYLE_HINT_PREFIX)
    && !overviewPrompt.includes('只写一条链')
    && stripFenceReminder(overviewPrompt) === '这一章大概是讲什么的？', overviewPrompt.slice(0, 500))
  ok('the overview contract asks for the real reader question and a separate main-problem paragraph',
    CHAPTER_OVERVIEW_HINT.includes('复述读者实际问的这句话')
    && CHAPTER_OVERVIEW_HINT.includes('不要把本章的技术问题改写成「你问的是」')
    && CHAPTER_OVERVIEW_HINT.includes('第二段另起')
    && CHAPTER_OVERVIEW_HINT.includes('这一章的主要问题是'), CHAPTER_OVERVIEW_HINT.slice(0, 400))
  ok('the overview contract compares prior knowledge with this chapter instead of history',
    CHAPTER_OVERVIEW_HINT.includes('前置知识已经能走到哪一步')
    && CHAPTER_OVERVIEW_HINT.includes('不是历史上谁先做过')
    && CHAPTER_OVERVIEW_HINT.includes('不要解释积分、导数这类已经学过的常识')
    && CHAPTER_OVERVIEW_HINT.includes('不要用未解释的本章术语')
    && CHAPTER_OVERVIEW_HINT.includes('本章习题')
    && CHAPTER_OVERVIEW_HINT.includes('pdfdesk-card'), CHAPTER_OVERVIEW_HINT.slice(400, 1000))
  ok('a non-qa slot ignores even the overview flag',
    promptWithFenceReminder('问题', 'exercise', { overview: true }) === '问题')
}

/* ----------------------------------------------------------- locale -- */
// The keys must be paired, and the values are the product copy, not
// formatting placeholders: one visible string in zh and in en.
const CHAT_KEYS = {
  chatTabLabel: ['聊天', 'Chat'],
  chatChooseMode: ['选择模式', 'Choose mode'],
  chatModel: ['模型', 'Model'],
  chatChooseWorkspace: ['选择工作区', 'Choose workspace'],
  chatNewSession: ['另起', 'Start new'],
  chatStart: ['开始聊天', 'Start chat'],
  chatLoadOlder: ['更早的消息在原生会话页查看', 'Older messages are in the native conversation page'],
  chatOpenFailed: ['打开会话失败：{message}', 'Could not open the conversation: {message}'],
  chatTarget: ['参照产物', 'Reference'],
  chatTargetChapter: ['本章 PDF', 'Chapter PDF'],
  chatTargetPrompt: ['本次对话请专注于：{target}', 'For this conversation, focus on: {target}'],
  chatNoSessions: ['本章还没有{mode}会话', 'No {mode} conversation in this chapter yet'],
  chatSend: ['发送', 'Send'],
  chatStop: ['停止', 'Stop'],
  chatSending: ['发送中…', 'Sending…'],
  chatGeneratingElapsed: ['正在奋笔疾书，耗时 {seconds} 秒', 'Writing hard… {seconds}s'],
  chatSendFailed: ['发送失败：{message}', 'Send failed: {message}'],
  chatInputHint: ['输入问题；Enter 发送，Shift+Enter 换行', 'Ask a question; Enter sends, Shift+Enter adds a line'],
  chatRoleUser: ['我', 'You'],
  chatRoleAssistant: ['AI', 'AI'],
  chatPrefixMissing: ['本章还没有共享前缀与 OCR。建立一次后，答疑 / 习题共用。',
    'This chapter has no shared prefix or OCR yet. Build it once; Q&A and exercise both reuse it.'],
  chatPrefixReadyNoSession: ['本章前缀已建立，这个模式还没有会话。',
    'The chapter prefix is ready; this mode has no conversation yet.'],
  chatPrefixCreate: ['新建前缀与 OCR', 'New prefix and OCR'],
  chatPrefixBuilding: ['正在建立前缀…', 'Building the prefix…'],
  chatPrefixRetry: ['重试', 'Retry'],
  chatPrefixFailed: ['建立前缀失败：{message}', 'Could not build the prefix: {message}'],
  chatPrefixSession: ['新建{mode}会话', 'New {mode} session'],
}
for (const [key, [zhText, enText]] of Object.entries(CHAT_KEYS)) {
  ok(`zh has the visible ${key}`, zh[key] === zhText, zh[key])
  ok(`en has the visible ${key}`, en[key] === enText, en[key])
}
for (const key of ['chatOpenFailed', 'chatSendFailed', 'chatPrefixFailed']) {
  ok(`${key} carries the same {message} placeholder in both languages`,
    zh[key].includes('{message}') && en[key].includes('{message}'))
}
ok('chatNoSessions carries the mode placeholder in both languages',
  zh.chatNoSessions.includes('{mode}') && en.chatNoSessions.includes('{mode}'))
ok('chatTargetPrompt carries the target placeholder in both languages',
  zh.chatTargetPrompt.includes('{target}') && en.chatTargetPrompt.includes('{target}'))
ok('chatPrefixSession carries the mode placeholder in both languages',
  zh.chatPrefixSession.includes('{mode}') && en.chatPrefixSession.includes('{mode}'))
ok('chatGeneratingElapsed carries the seconds placeholder in both languages',
  zh.chatGeneratingElapsed.includes('{seconds}') && en.chatGeneratingElapsed.includes('{seconds}'))
ok('the prefix gate keys are short single-line actions',
  ['chatPrefixCreate', 'chatPrefixBuilding', 'chatPrefixRetry']
    .every(key => typeof zh[key] === 'string' && zh[key] !== '' && !zh[key].includes('\n')
      && typeof en[key] === 'string' && en[key] !== '' && !en[key].includes('\n')))
ok('the ready-no-session copy names the per-mode state in both languages',
  zh.chatPrefixReadyNoSession.includes('前缀') && zh.chatPrefixReadyNoSession.includes('会话')
  && en.chatPrefixReadyNoSession.includes('prefix') && en.chatPrefixReadyNoSession.includes('conversation'))
ok('the empty state reuses sideSessionsEmpty',
  typeof zh.sideSessionsEmpty === 'string' && typeof en.sideSessionsEmpty === 'string')

/* ---------------------------- pending generating row (boss 11:5x) -- */
// boss 2026-12-11 11:5x: after a send the list ends with a temporary
// assistant row counting the elapsed seconds. Only a new assistant row or the
// first live stream of this send replaces it (the streaming row carries the
// same seconds copy); the user's own message never does.
const pendingUserOnly = {
  messages: [{ key: 'msg:1', role: 'user', text: '问', streaming: false }],
  streaming: false,
  hasMore: false,
}
const pendingAssistant = {
  messages: [
    ...pendingUserOnly.messages,
    { key: 'msg:2', role: 'assistant', text: '答', streaming: false },
  ],
  streaming: false,
  hasMore: false,
}
const pendingLive = {
  messages: [
    ...pendingUserOnly.messages,
    { key: 'live:1', role: 'assistant', text: '', streaming: true },
  ],
  streaming: true,
  hasMore: false,
}
const pendingBaseNone = chatPendingBaseline(pendingUserOnly)
ok('the pending baseline counts assistant rows only',
  pendingBaseNone.count === 0 && pendingBaseNone.key === '' && pendingBaseNone.streaming === false,
  pendingBaseNone)
const pendingBaseOne = chatPendingBaseline(pendingAssistant)
ok('the pending baseline remembers the last assistant key and streaming flag',
  pendingBaseOne.count === 1 && pendingBaseOne.key === 'msg:2' && pendingBaseOne.streaming === false,
  pendingBaseOne)
const pendingBaseStreaming = chatPendingBaseline(pendingLive)
ok('the pending baseline keeps an already-live row from standing in for a new send',
  pendingBaseStreaming.count === 1 && pendingBaseStreaming.key === 'live:1'
  && pendingBaseStreaming.streaming === true, pendingBaseStreaming)
ok('the user message itself does not replace the pending row',
  chatPendingReplaced(pendingUserOnly, pendingBaseNone) === false)
ok('the first assistant message replaces the pending row',
  chatPendingReplaced(pendingAssistant, pendingBaseNone) === true)
ok('a live stream chunk replaces the pending row before its text lands',
  chatPendingReplaced(pendingLive, pendingBaseNone) === true)
ok('an older answer already in the window does not replace the next send',
  chatPendingReplaced(pendingAssistant, pendingBaseOne) === false)
ok('a later assistant row replaces the next send even when one is already shown',
  chatPendingReplaced({
    messages: [
      ...pendingAssistant.messages,
      { key: 'msg:3', role: 'assistant', text: '答2', streaming: false },
    ],
    streaming: false,
    hasMore: false,
  }, pendingBaseOne) === true)
ok('an already-live row does not replace a send that started while it was streaming',
  chatPendingReplaced(pendingLive, pendingBaseStreaming) === false)
ok('a live assistant row hides the temporary pending row even mid-stream',
  chatHasLiveAssistant(pendingLive) === true
  && chatHasLiveAssistant(pendingAssistant) === false
  && chatHasLiveAssistant(pendingUserOnly) === false
  && chatHasLiveAssistant(null) === false, [chatHasLiveAssistant(pendingLive), chatHasLiveAssistant(pendingAssistant)])
ok('the elapsed seconds floor to whole seconds and never go negative',
  chatPendingSeconds(1000, 1000) === 0
  && chatPendingSeconds(1000, 5250) === 4
  && chatPendingSeconds(5000, 1000) === 0
  && chatPendingSeconds(Number.NaN, 1000) === 0
  && chatPendingSeconds(1000, Number.NaN) === 0,
  [chatPendingSeconds(1000, 5250), chatPendingSeconds(5000, 1000)])
ok('the pending row is an assistant li marked data-pending',
  (() => {
    const row = ChatPendingBubble({ seconds: 7, mode: 'qa' })
    return row.type === 'li' && row.props['data-pending'] === 'true'
      && row.props['data-role'] === 'assistant'
      && row.props.children.props.role === 'assistant'
      && row.props.children.props.mode === 'qa'
  })(), ChatPendingBubble({ seconds: 7, mode: 'qa' }))
ok('the pending row feeds seconds to the new locale key as plain children',
  (() => {
    const row = ChatPendingBubble({ seconds: 7, mode: 'qa' })
    const body = row.props.children.props.children
    const parts = Array.isArray(body.props.children) ? body.props.children : []
    const label = parts[3]
    return body.type === 'span' && body.props.className === 'md-flux-typing'
      && parts.length === 4
      && label !== null && label !== undefined && label.props.className === 'md-flux-typing-label'
      && label.props.children === format('chatGeneratingElapsed', { seconds: 7 })
      && row.props.children.props.text === undefined
  })(), ChatPendingBubble({ seconds: 7, mode: 'qa' }).props.children.props.children)

/* --------------------- T-20261218-33: one stable turn row -- */
const turnPlanEmpty = chatTurnRowPlan(pendingUserOnly, pendingBaseNone)
ok('before any live answer the turn plan leaves the one pending placeholder',
  turnPlanEmpty.primaryKey === '' && turnPlanEmpty.finalReady === false
  && turnPlanEmpty.hiddenKeys.size === 0 && turnPlanEmpty.pendingIndex === 1, turnPlanEmpty)
const turnPlanEmptyLive = chatTurnRowPlan(pendingLive, pendingBaseNone)
ok('an empty live attempt is folded under the pending row instead of becoming a second row',
  turnPlanEmptyLive.primaryKey === '' && turnPlanEmptyLive.finalReady === false
  && turnPlanEmptyLive.hiddenKeys.has('live:1') && turnPlanEmptyLive.pendingIndex === 1,
  turnPlanEmptyLive)
const turnPlanLiveText = chatTurnRowPlan({
  messages: [
    ...pendingUserOnly.messages,
    { key: 'live:1', role: 'assistant', text: '部分正文', streaming: true },
  ],
  streaming: true,
}, pendingBaseNone)
ok('a live attempt with text becomes the primary row while keeping the pending row key',
  turnPlanLiveText.primaryKey === 'live:1' && turnPlanLiveText.finalReady === false
  && turnPlanLiveText.hiddenKeys.size === 0, turnPlanLiveText)
const turnPlanTools = chatTurnRowPlan({
  messages: [
    ...pendingUserOnly.messages,
    { key: 'live:attempt-a', role: 'assistant', text: '先写一段', streaming: true },
    { key: 'live:attempt-b', role: 'assistant', text: '', streaming: true },
  ],
  streaming: true,
}, pendingBaseNone)
ok('several tool/attempt live rows collapse into one primary row, not one new bubble each',
  turnPlanTools.primaryKey === 'live:attempt-a' && turnPlanTools.finalReady === false
  && turnPlanTools.hiddenKeys.has('live:attempt-b') && !turnPlanTools.hiddenKeys.has('live:attempt-a'),
  turnPlanTools)
ok('an empty-only tool step falls back to the stable pending placeholder',
  (() => {
    const plan = chatTurnRowPlan({
      messages: [
        ...pendingUserOnly.messages,
        { key: 'live:tool', role: 'assistant', text: '', streaming: true },
      ],
      streaming: true,
    }, pendingBaseNone)
    return plan.primaryKey === '' && plan.hiddenKeys.has('live:tool')
  })())
const turnPlanFinal = chatTurnRowPlan(pendingAssistant, pendingBaseNone)
ok('the durable final message is the primary and completes the same turn row',
  turnPlanFinal.primaryKey === 'msg:2' && turnPlanFinal.finalReady === true
  && turnPlanFinal.hiddenKeys.size === 0, turnPlanFinal)
const turnPlanOld = chatTurnRowPlan(pendingAssistant, pendingBaseOne)
ok('older assistant rows are never folded into the next send',
  turnPlanOld.primaryKey === '' && turnPlanOld.hiddenKeys.size === 0, turnPlanOld)
ok('a pending row can carry the same assistant rail/code as live and final rows',
  (() => {
    const row = ChatPendingBubble({ seconds: 7, mode: 'qa', code: 'F / 02', rowKey: 'turn:book|c01|qa|s1|1000' })
    const bubble = row.props.children
    const rendered = ChatBubble(bubble.props)
    return row.key === 'turn:book|c01|qa|s1|1000'
      && bubble.props.code === 'F / 02'
      && rendered.props.className === 'md-flux-msg is-assistant is-entering'
      && rendered.props.children[0] !== null && rendered.props.children[0].props.className === 'md-flux-rail'
  })())
ok('a pending row without code keeps the old cue layout used by non-message prompts',
  ChatBubble({ role: 'assistant', mode: 'qa' }).props.className.includes('is-cue'))

/* --------------------------------------------------------------- static -- */
const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const splitText = source('features/workspace/split.js')
const tabsText = source('features/workspace/tabs.js')
const paneText = source('features/chat/pane.js')
const chatStatusText = source('features/chat/status-bar.js')
const chatContextText = source('features/chat/context.js')
const chatPanelText = source('features/chat/session-panel.js')

ok('the split imports the chat pane', /import \{ ChatPane \} from '\.\.\/chat\/pane\.js'/u.test(splitText))
ok('the add menu offers the chat row unless the pane already shows the chat',
  /props\.chatActive === true[\s\S]{0,260}format\('chatStart'\)/u.test(splitText)
  && /onClick: \(\) => props\.onStartChat\(\)[\s\S]{0,80}format\('chatStart'\)/u.test(splitText), splitText.slice(0, 300))
ok('the chat row is not gated by a switch',
  !/chatPocEnabled|CHAT_POC_FLAG|sessionStorage/u.test(splitText) && !/chatPocEnabled|CHAT_POC_FLAG|sessionStorage/u.test(paneText))
ok('a chat tab renders ChatPane', /tab\.kind === 'chat'[\s\S]{0,220}h\(ChatPane/u.test(splitText), splitText.slice(0, 300))
ok('the chat tab carries the session name',
  /placeTabActions\(chapter, key, \{ kind: 'chat', name: 'chat' \}, index\)/u.test(splitText))
ok('the tab label uses the localized key',
  /tab\.kind === 'chat'\) return format\('chatTabLabel'\)/u.test(tabsText))
ok('the pane reads the chapter layout for the chapter the conversation is on',
  /import \{ useChapterLayout \} from '\.\.\/workspace\/tabs\.js'/u.test(paneText)
  && /useChapterLayout\(chatChapter\.bookId, chatChapter\.code\)/u.test(paneText))
ok('the pane offers the two chat slots with their existing locale keys',
  CHAT_SLOTS.map(item => item.mode).join('|') === 'qa|exercise'
  && CHAT_SLOTS.length === 2
  && CHAT_SLOTS.every(item => item.labelKey === `mode.${item.mode}`), CHAT_SLOTS)
ok('the pane defaults to the qa slot', CHAT_DEFAULT_SLOT === 'qa'
  && /useState\(CHAT_DEFAULT_SLOT\)/u.test(paneText), CHAT_DEFAULT_SLOT)
ok('the pane initialises picks and drafts per chapter and each of the two slots',
  /const EMPTY_SLOT_VALUES = emptySlotValues\(\)/u.test(paneText)
  && /const \[picked, setPicked\] = useState\(\(\) => \(\{\}\)\)/u.test(paneText)
  && /const \[drafts, setDrafts\] = useState\(\(\) => \(\{\}\)\)/u.test(paneText)
  && /Object\.fromEntries\(CHAT_SLOTS\.map\(item => \[item\.mode, ''\]\)\)/u.test(paneText))
ok('the pane keeps one slot view per chat slot',
  /Object\.fromEntries\(CHAT_SLOTS\.map\(item => \[item\.mode, sessionsForSlot\(sessions, item\.mode\)\]\)\)/u.test(paneText))
ok('the target chip uses the target keys',
  paneText.includes("format('chatTarget')") && paneText.includes("format('chatTargetChapter')"))
ok('the mode picker is one KitSelect in the composer above the textarea, not a button row',
  /import \{[^}]*KitSelect[^}]*\} from '\.\.\/\.\.\/shared\/kit\.js'/u.test(paneText)
  && /h\(KitSelect, \{[\s\S]{0,220}value: activeSlot,/u.test(paneText)
  && /onChange: value => setSlot\(chatSlotOf\(value\)\)/u.test(paneText)
  // FLUX: the composer root is class-based; the order (tools, optional voice
  // capture row, attachments, box, real telemetry) still holds.
  && /const composer = h\('div', \{\s*className: 'md-flux-composer',/u.test(paneText)
  && /const composer = h\('div', \{[\s\S]{0,1600}slotSwitch,\s*dictation\.row,\s*attachmentRow,\s*h\('div', \{ className: 'md-flux-box' \},\s*h\('textarea'/u.test(paneText)
  && !/'aria-pressed': item\.mode === activeSlot/u.test(paneText), paneText.slice(0, 200))
ok('the picker offers only the two chat slots through CHAT_SLOTS and the choose-mode key',
  /options: CHAT_SLOTS\.map\(item => \(\{ value: item\.mode, label: format\(item\.labelKey\) \}\)\)/u.test(paneText)
  && paneText.includes("format('chatChooseMode')"))
ok('the message row is a 39px role avatar plus a bubble',
  /function ChatAvatar\(props\)/u.test(paneText)
  && /function ChatBubble\(props\)/u.test(paneText)
  && /const title = user \? format\('chatRoleUser'\) : format\('chatRoleAssistant'\)/u.test(paneText)
  && /'aria-hidden': 'true',\s*title,/u.test(paneText)
  && /borderRadius: '8px'/u.test(paneText))
ok('the user row is mirrored and both bubbles cap at 78%',
  /MESSAGE_ROW_USER_STYLE = \{ \.\.\.MESSAGE_ROW_STYLE, flexDirection: 'row-reverse' \}/u.test(paneText)
  && /maxWidth: '78%'/u.test(paneText))
ok('the message list keeps one data-role li, its quote address and a ChatBubble inside',
  /h\('li', \{\s*key: renderKey,\s*className: 'md-flux-entry',\s*'data-role': message\.role,\s*'data-address': messageAddress,\s*style: rowStyle,\s*\},[\s\S]{0,180}h\(ChatBubble,/u.test(paneText))
// T-20261211-14: this old assertion was tightened, not relaxed: the fixed
// placeholder must now also hand the slot it is shown in to the bubble, so its
// marker is the current mode's face (the previous form pinned `{ role:
// 'assistant' }` alone, which a future drop of `mode` would have kept green).
ok('the fixed prefix placeholder uses the assistant bubble and keeps its attributes',
  /h\('li', \{ 'data-prefix': prefixAction, 'data-role': 'assistant' \},[\s\S]{0,120}h\(ChatBubble, \{ role: 'assistant', mode: activeSlot \}/u.test(paneText))
ok('the message list hands the active slot to every bubble',
  /const bubbleProps = \{\s*role: message\.role,\s*mode: activeSlot,/u.test(paneText)
  && paneText.includes('h(ChatBubble, { ...bubbleProps, text: qaPieces[0], answer })'))
ok('the FLUX bubble renders its numbered rail itself and never renders an avatar',
  /const rail = code === ''/u.test(paneText)
  && /h\('span', \{ className: 'md-flux-code' \}, code\)/u.test(paneText)
  && !/h\(ChatAvatar, \{[\s\S]{0,160}props\.userAvatarUrl/u.test(paneText))
ok('T-33: pending/live/final source keys alias to one turn key and the final keeps that alias',
  paneText.includes('pendingRowKeyRef.current = `turn:${writeKey}|${writeSlot}|${effectiveId}|${writingStarted}`')
  && paneText.includes('pendingRowKeyRef.current = `turn:${scrollKey}|${started}`')
  && paneText.includes('turnAliases.set(turnPlan.primaryKey, pendingTurnKey)')
  && paneText.includes('const renderKey = turnAliases.get(sourceKey) ?? message.key')
  && paneText.includes('if (hiddenTurnKeys !== null && hiddenTurnKeys.has(sourceKey)) return null')
  && paneText.includes('clearPending(true)')
  && paneText.includes('turnAwaitingFinalRef.current === true'))
ok('T-34: only settled QA answers split; the two bubbles get derived keys and extras only ride the body',
  paneText.includes("const qaPieces = message.role === 'assistant' && message.streaming !== true && activeSlot === QA_SLOT")
  && paneText.includes('? splitQaLead(message.text)')
  && paneText.includes('key: `${renderKey}:lead`')
  && paneText.includes('key: `${renderKey}:body`')
  && paneText.includes("'data-qa-segment': 'lead'")
  && paneText.includes("'data-qa-segment': 'body'")
  && paneText.includes('h(ChatBubble, { ...bubbleProps, text: qaPieces[1], answer }), extras)')
  && paneText.includes('h(ChatBubble, { ...bubbleProps, text: qaPieces[0], streaming: false, answer: false })'))
ok('the marker no longer renders a vendored picture by default',
  !/src: chatAvatarSrc\(props\.mode\)/u.test(paneText)
  && !/h\('img', \{[\s\S]{0,200}vendor\/chat/u.test(paneText))
const NEW_CHAT_KEYS = ['chatTarget', 'chatTargetChapter', 'chatTargetPrompt', 'chatNoSessions',
  'chatSend', 'chatStop', 'chatSending', 'chatSendFailed', 'chatInputHint', 'chatRoleUser', 'chatRoleAssistant',
  'chatChooseMode', 'chatModel', 'chatChooseWorkspace', 'chatNewSession', 'chatGeneratingElapsed']
ok('the pane renders every new locale key',
  NEW_CHAT_KEYS.every(key => paneText.includes(`format('${key}'`)),
  NEW_CHAT_KEYS.filter(key => !paneText.includes(`format('${key}'`)))
ok('the split hands the HTML-first products to the chat pane',
  /h\(ChatPane,[\s\S]{0,420}products: props\.chatProducts/u.test(splitText), splitText.slice(0, 400))
ok('the pane menu keeps its PDF-only products',
  /h\(PaneAddMenu,[\s\S]{0,260}products: props\.products/u.test(splitText), splitText.slice(0, 400))
ok('a matched HTML file card opens the html tab',
  paneText.includes("product.kind === 'html' || /\\.html$/iu.test(product.name)")
  && paneText.includes('const tab = { kind, name: product.name }'), paneText.slice(0, 400))
ok('the target list merges the chapter products',
  /chatTargetsOf\(chapter, products, chatChapter\.bookId, chatChapter\.code\)/u.test(paneText))
ok('the pane sends the target-aware prompt text',
  /chatPromptText\(text, target\)/u.test(paneText) && /text: promptText/u.test(paneText))
ok('a qa send appends the fence reminder to the prompt it actually sends',
  /promptWithFenceReminder\(\s*promptWithAttachments\(chatPromptText\(text, target\), attached\),\s*activeSlot,\s*\{\s*vary: opts\.longform !== 'outline' && !overviewTurn,\s*overview: overviewTurn\s*\},?\s*\)/u.test(paneText)
  && /FENCE_REMINDER !== true \|\| slot !== QA_SLOT/u.test(paneText))
ok('the sent prompt is stripped of the reminder before it becomes a bubble',
  /stripFenceReminder\(stripAttachmentContext\(raw\)\)/u.test(paneText))
ok('the pane sends through the session face in queue mode',
  /prompt\(\[\{ type: 'text'/u.test(paneText) && /'queue'\)/u.test(paneText))
ok('the pane can stop the running turn', /\.cancel\(\)/u.test(paneText))
ok('Enter sends and Shift+Enter does not',
  /event\.key !== 'Enter'/u.test(paneText) && /event\.shiftKey === true/u.test(paneText))
// B8 (2026-12-13): the「懂了吗」row passes `sessionId` as a prop, so that one
// spelling is the component's, not a diagnostic dump; every other leftover of
// the POC's dev panel stays banned.
ok('the pane keeps no dev diagnostics',
  !/retainCount|changeKind|lastType|DIAG_STYLE/u.test(paneText)
  && (paneText.match(/sessionId:/gu) ?? []).length === 1
  && /h\(ConceptAction, \{[\s\S]{0,160}sessionId: effectiveId/u.test(paneText))
ok('the pane never opens the native session', !/openHostSession\s*\(/u.test(paneText))
ok('the pane never creates or rewrites a session', !/createSessionId|ensureSharedBranch|writeSessionRecord/u.test(paneText))
ok('the pane writes no storage key', !/localStorage\s*\./u.test(paneText))
ok('the pane still exports the reducer and its pure helpers',
  /\bchatMessages,\n/u.test(paneText) && /\bchatTargetsOf,\n/u.test(paneText)
  && /\bchatPromptText,\n/u.test(paneText) && /\bsessionsForSlot,\n/u.test(paneText))
ok('the pane exports the two presentational row helpers',
  /\bChatAvatar,\n/u.test(paneText) && /\bChatBubble,\n/u.test(paneText))

/* ------------------------------------------------ create wiring (P3-2b) -- */
const pageText = source('app/use-workbench.js')
const createText = source('features/sessions/create.js')
const readerText = source('app/panes/reader.js')
// The chat list is the page's one Record model; the pane no longer synthesises
// a one-chapter index from `useSessionList` (the title→book resolution already
// happened upstream, so no bookTitle is needed here either).
ok('the pane list reads the page records instead of a synthetic index',
  /Array\.isArray\(props\.sessionRecords\)/u.test(paneText)
  && /chapterSessionOptions\(records, chatChapter\.bookId, chatChapter\.code\)/u.test(paneText)
  && !/useSessionList/u.test(paneText) && !/sessionRecords\(/u.test(paneText)
  && /const knownBookTitle = chatKey === `\$\{props\.bookId\}\|\$\{props\.code\}`/u.test(paneText),
  paneText.slice(0, 300))
// The chat create verb is the page's (no native open, no jump) and it asks
// createSession for all four switches this slice adds.
ok('the page exposes a chat create verb with inline prefix, OCR and no fallback',
  /const createChatSession = useCallback\(async \(bookId, code, mode, options\)[\s\S]{0,1400}createSession\(chapter, mode, \{[\s\S]{0,160}jump: false,[\s\S]{0,80}inline: true,[\s\S]{0,80}ensureOcr: true,[\s\S]{0,80}requirePrefix: true/u.test(pageText),
  pageText.slice(0, 400))
ok('paneProps carries the chat create verb', /^        createChatSession,$/mu.test(pageText))
ok('paneProps carries the prefix-only create verb', /^        createChatPrefix,$/mu.test(pageText))
ok('the chat create verb never opens or jumps to the session',
  /const createChatSession = useCallback\([\s\S]{0,1800}\n      \}, \[book, catalog, createSession, ensureWorkspaceTarget, nextContinuation\]\)/u.test(pageText)
  && !/const createChatSession = useCallback\([\s\S]{0,1800}openHostSession/u.test(pageText))
ok('the prefix-only verb asks createSession for the base alone and never opens or jumps',
  /const createChatPrefix = useCallback\(async \(bookId, code, mode\)[\s\S]{0,1400}prefixOnly: true/u.test(pageText)
  && /const createChatPrefix = useCallback\([\s\S]{0,1600}\n      \}, \[book, catalog, createSession, ensureWorkspaceTarget\]\)/u.test(pageText)
  && !/const createChatPrefix = useCallback\([\s\S]{0,1600}openHostSession/u.test(pageText))
ok('the reader hands the records and the create verb to the split workspace',
  /const sessionRecords = paneProps\.sessionIndex !== null && paneProps\.sessionIndex !== undefined[\s\S]{0,120}Array\.isArray\(paneProps\.sessionIndex\.records\)/u.test(readerText)
  && /\bsessionRecords,\n\s*onCreateChatSession: paneProps\.createChatSession/u.test(readerText),
  readerText.slice(0, 300))
ok('the reader hands the prefix-only verb to the split workspace',
  /onCreateChatPrefix: paneProps\.createChatPrefix,/u.test(readerText))
ok('the split hands both props down to the chat pane',
  /h\(ChatPane,[\s\S]{0,700}\bsessionRecords,\n[\s\S]{0,120}onCreateChatSession,/u.test(splitText))
ok('the split forwards the prefix-only verb to the chat pane',
  /h\(ChatPane,[\s\S]{0,800}onCreateChatSession,[\s\S]{0,120}onCreateChatPrefix,/u.test(splitText))
// create.js: all four switches default off (old callers keep the old path) and
// each one really changes its step.
ok('createSession reads the four switches as opt-in',
  /const inline = options !== undefined && options\.inline === true/u.test(createText)
  && /const ensureOcr = options !== undefined && options\.ensureOcr === true/u.test(createText)
  && /const requirePrefix = options !== undefined && options\.requirePrefix === true/u.test(createText)
  && /const prefixOnly = options !== undefined && options\.prefixOnly === true/u.test(createText))
const prefixOnlyAt = createText.indexOf('if (prefixOnly) {')
const prefixOnlyEnd = createText.indexOf('// Both modes keep the whole-chapter prefix')
const prefixOnlyBlock = prefixOnlyAt >= 0 && prefixOnlyEnd > prefixOnlyAt
  ? createText.slice(prefixOnlyAt, prefixOnlyEnd)
  : ''
ok('a prefix-only create builds the shared base before the branch and returns it',
  prefixOnlyBlock !== ''
  && /const shared = await ensureSharedPrefix\(book\.id, chapter\.code\)/u.test(prefixOnlyBlock)
  && /return shared\.id/u.test(prefixOnlyBlock)
  && prefixOnlyAt < createText.indexOf('branchInfo = await ensureSharedBranch'),
  prefixOnlyBlock)
ok('a prefix-only create skips the title, links, pending, prefill, modal, notice and jump',
  prefixOnlyBlock !== ''
  && !/renameSession|request\('POST', 'links'|registerPending|beginPrefill|openHostSession|showNotice|setPrefixWait|ensureSharedBranch/u.test(prefixOnlyBlock),
  prefixOnlyBlock)
ok('an inline create registers no prefix wait timer and shows no created notice',
  /let waitTimer = null[\s\S]{0,40}if \(!inline\) \{/u.test(createText)
  && /if \(!inline\) showNotice\(format\('sessionCreated'/u.test(createText)
  && /const showEntryDialog = !inline && options !== undefined/u.test(createText))
ok('ensureOcr probes without a jump and requirePrefix throws instead of falling back',
  /options !== undefined && \(options\.jump === true \|\| ensureOcr\)/u.test(createText)
  && /if \(requirePrefix === true\) \{[\s\S]{0,320}throw error/u.test(createText))

/* ------------------------------------------------- C2b: model / workspace -- */
// The model chip writes `pdfdesk:ai:session` through prefs (the page, not the
// pane); the session model and its pinned flag come from the same inventory
// and choice the settings page uses.
ok('the page writes the chat model choice through prefs',
  /import \{[^}]*\breadAiChoice\b[^}]*\bwriteAiChoice\b[^}]*\} from '\.\.\/features\/settings\/prefs\.js'/u.test(pageText)
  && /const onChooseSessionModel = useCallback\(choice => \{[\s\S]{0,200}writeAiChoice\('session', choice\)[\s\S]{0,120}setAiModelRevision\(value => value \+ 1\)/u.test(pageText))
ok('the page resolves the chat model and its pinned flag from the inventory',
  /resolvedAiModel\(aiCatalog, 'session'\)/u.test(pageText)
  && /readAiChoice\('session'\)\.mode === 'pinned'/u.test(pageText))
ok('paneProps carries the model chip surfaces',
  /^        aiCatalog,$/mu.test(pageText)
  && /^        onChooseSessionModel,$/mu.test(pageText)
  && /^        sessionModel,$/mu.test(pageText)
  && /^        sessionModelPinned,$/mu.test(pageText))
// Workspace: the chip shows while none is chosen; the first create of either
// verb asks for one and refuses until it is picked.
ok('paneProps carries the workspace chip surfaces',
  /^        workspaceLabel,$/mu.test(pageText)
  && /^        onChooseWorkspace: chooseWorkspace,$/mu.test(pageText)
  && /^        workspaceTarget: catalog === null \|\| catalog\.target === null \|\| catalog\.target === undefined \? null : catalog\.target,$/mu.test(pageText))
const chatCreateBlock = pageText.slice(
  pageText.indexOf('const createChatSession = useCallback'),
  pageText.indexOf('\n      /**\n       * Build the chapter'),
)
ok('a chat slot create asks for a workspace and refuses without one',
  chatCreateBlock.includes('const target = await ensureWorkspaceTarget()')
  && chatCreateBlock.includes("if (target === null) throw new Error(format('workspaceRequired'))")
  && chatCreateBlock.indexOf('await ensureWorkspaceTarget()') < chatCreateBlock.indexOf('await createSession(')
  && /continuation,\n\s+target,\n\s+\}\)/u.test(chatCreateBlock), chatCreateBlock.slice(0, 600))
const prefixCreateBlock = pageText.slice(
  pageText.indexOf('const createChatPrefix = useCallback'),
  pageText.indexOf('\n      /**\n       * Summarize one chapter'),
)
ok('a prefix create asks for a workspace before building the base',
  prefixCreateBlock.includes('const target = await ensureWorkspaceTarget()')
  && prefixCreateBlock.includes("if (target === null) throw new Error(format('workspaceRequired'))")
  && prefixCreateBlock.indexOf('await ensureWorkspaceTarget()') < prefixCreateBlock.indexOf('await createSession(')
  && /\n\s+target,\n\s+\}\)/u.test(prefixCreateBlock), prefixCreateBlock.slice(0, 600))
// 另起 numbers the new session after the chain; without `fresh` the create
// keeps the old unnumbered path.
ok('另起 numbers a new continuation through nextContinuation',
  /const fresh = options !== undefined && options\.fresh === true/u.test(chatCreateBlock)
  && /const continuation = fresh \? Math\.max\(2, nextContinuation\(book\.id, chapter\.code, mode, ''\)\) : 0/u.test(chatCreateBlock)
  && /continuation,\n\s+target,/u.test(chatCreateBlock))
// Chain: page → reader → split → ChatPane, new props after the existing ones.
ok('the reader hands the model and workspace surfaces to the split workspace',
  /aiCatalog: paneProps\.aiCatalog,[\s\S]{0,140}sessionModel: paneProps\.sessionModel,[\s\S]{0,140}sessionModelPinned: paneProps\.sessionModelPinned,[\s\S]{0,140}onChooseSessionModel: paneProps\.onChooseSessionModel,[\s\S]{0,140}workspaceTarget: paneProps\.workspaceTarget,[\s\S]{0,140}workspaceLabel: paneProps\.workspaceLabel,[\s\S]{0,140}onChooseWorkspace: paneProps\.onChooseWorkspace,/u.test(readerText), readerText.slice(0, 300))
ok('the split hands them to the chat pane after the create verbs',
  /h\(ChatPane,[\s\S]{0,1600}onCreateChatPrefix,[\s\S]{0,1200}aiCatalog,[\s\S]{0,80}sessionModel,[\s\S]{0,80}sessionModelPinned,[\s\S]{0,80}onChooseSessionModel,[\s\S]{0,80}workspaceTarget,[\s\S]{0,80}workspaceLabel,[\s\S]{0,80}onChooseWorkspace,/u.test(splitText), splitText.slice(0, 400))
// The model chip's options are the catalogue; it writes only through the page.
ok('the model chip offers follow plus the catalogue models',
  /function chatModelOptions\(catalog\)/u.test(paneText)
  && /value: 'follow', label: format\('settingsAiFollow'\)/u.test(paneText)
  && /options\.push\(\{ value: `\$\{providerId\}\|\$\{modelId\}`, label: `\$\{providerName\} \/ \$\{modelName\}` \}\)/u.test(paneText), paneText.slice(0, 300))
ok('the model chip value is the pin or follow and stays disabled without models',
  /const modelValue = pinnedModel === null \? 'follow' : `\$\{pinnedModel\.provider\}\|\$\{pinnedModel\.model\}`/u.test(paneText)
  && /disabled: !modelReady/u.test(paneText)
  && paneText.includes("`${format('chatModel')}…`"))
ok('the model chip writes only through the page callback',
  /props\.onChooseSessionModel\(\{ mode: 'follow' \}\)/u.test(paneText)
  && /props\.onChooseSessionModel\(\{ mode: 'pinned', provider: parts\[0\], model: parts\[1\] \}\)/u.test(paneText)
  && !/writeAiChoice|readAiChoice/u.test(paneText))
// boss 2026-12-11 09:2x: the chat only lives in the split pane, which has no
// .md-reader ancestor, so the old reader portal never mounted. The menu hangs
// on <body> and is positioned against the viewport instead.
ok('the model menu portals to <body>, never to a reader, and is fixed',
  /createPortal\(h\('div', \{[\s\S]{0,400}md-chat-model-menu[\s\S]{0,1800}, document\.body\)/u.test(paneText)
  && !/closest\('\.md-reader'\)/u.test(paneText)
  && /position: 'fixed'/u.test(paneText))
ok('the workspace chip shows only until a workspace is chosen and opens the picker',
  /const workspaceChip = workspaceTarget === undefined \|\| workspaceChosen/u.test(paneText)
  && paneText.includes("format('chatChooseWorkspace')")
  && /props\.onChooseWorkspace\(\)/u.test(paneText))
ok('另起 is offered only once the slot has a conversation and creates fresh',
  /const newSessionButton = prefixAction === 'none'/u.test(paneText)
  && /prefix\.create\('session', activeSlot, \{ fresh: true \}\)/u.test(paneText)
  && /disabled: prefix\.building === true \|\| sending === true \|\| running \|\| newSessionReady !== true/u.test(paneText))
// boss 2026-12-11 11:5x: 另起 is back on the composer's tool row (08:2x had it
// on the bottom line). boss 2026-12-13: it now sits beside the mode picker,
// before the model/workspace chips. The bottom line carries only the status
// bar and the send/stop action.
ok('the composer tool row carries the mode picker, 另起 and both chips',
  /const slotSwitch = h\('div', \{ className: 'md-flux-tools' \},[\s\S]{0,1000}newSessionButton,\s*modelChip,\s*workspaceChip\)/u.test(paneText))
ok('the composer keeps send/stop inside the FLUX box and real telemetry below it, without 另起',
  /const composer = h\('div', \{[\s\S]{0,230}className: 'md-flux-composer'[\s\S]{0,1100}h\('div', \{ className: 'md-flux-box' \},[\s\S]{0,1800}sendAction\),\s*status\)/u.test(paneText)
  && !/md-flux-box[\s\S]{0,2000}newSessionButton/u.test(paneText))

/* ------------------------------- pending row wiring (boss 11:5x) -- */
const sendBlock = paneText.slice(
  paneText.indexOf('const sendDraft'),
  paneText.indexOf('/** Stop the retained session'),
)
const stopBlock = paneText.slice(
  paneText.indexOf('/** Stop the retained session'),
  paneText.indexOf('// C3: the status line'),
)
ok('a send records its baseline, conversation key and stopwatch before prompting',
  sendBlock.indexOf('pendingBaseRef.current = chatPendingBaseline(view)') >= 0
  && sendBlock.includes('pendingKeyRef.current = `${writeKey}|${writeSlot}|${effectiveId}`')
  && /const writingStarted = Date\.now\(\)/u.test(sendBlock)
  && sendBlock.indexOf('setPendingSince(writingStarted)') > sendBlock.indexOf('pendingBaseRef.current')
  && sendBlock.indexOf('setPendingSince(writingStarted)') < sendBlock.indexOf('await session.prompt')
  && sendBlock.indexOf('writingStartedRef.current = writingStarted') < sendBlock.indexOf('await session.prompt'))
ok('a failed or thrown prompt clears the pending row',
  /if \(result === null[\s\S]{0,260}clearPending\(\)/u.test(sendBlock)
  && /catch \(reason\) \{\s*clearPending\(\)/u.test(sendBlock))
ok('stopping a run clears the pending row before it cancels',
  /setSendError\(''\)[\s\S]{0,80}clearPending\(\)[\s\S]{0,120}await session\.cancel\(\)/u.test(stopBlock))
// 2026-12-13: a switch now drops the local row with `hidePending`, which keeps
// the module-level turn start for the adopt when the reader switches back.
ok('a slot, chapter or session switch hides the pending row and keeps its start',
  /useEffect\(\(\) => \{\s*turnAliasesRef\.current = \{ key: '', byMessage: new Map\(\) \}\s*hidePending\(\)\s*\}, \[chatKey, activeSlot, effectiveId\]\)/u.test(paneText)
  && /const hidePending = \(\) => \{/u.test(paneText)
  && /const hidePending = \(\) => \{[\s\S]{0,400}?pendingKeyRef\.current = ''/u.test(paneText)
  && !/const hidePending = \(\) => \{[\s\S]{0,400}?chatTurnStarts\.delete/u.test(paneText),
  paneText.slice(paneText.indexOf('const hidePending'), paneText.indexOf('const clearPending')))
ok('one interval repaints both stopwatches and stops with the turn',
  /const tick = \(\) => \{/u.test(paneText)
  && /setPendingElapsed\(chatPendingSeconds\(pendingSince, now\)\)/u.test(paneText)
  && /setWritingSeconds\(chatPendingSeconds\(writingStartedRef\.current, now\)\)/u.test(paneText)
  && /const timer = setInterval\(tick, 1000\)/u.test(paneText)
  && /return \(\) => clearInterval\(timer\)/u.test(paneText)
  && /\}, \[pendingSince, running\]\)/u.test(paneText))
ok('the first stream/message no longer clears the stopwatch; the turn end does',
  !/if \(chatPendingReplaced\(view, pendingBaseRef\.current\)\) clearPending\(\)/u.test(paneText)
  && /if \(running\) \{\s*writingSeenRunningRef\.current = true\s*return\s*\}/u.test(paneText)
  && /const settled = view\.streaming !== true && chatPendingReplaced\(view, pendingBaseRef\.current\)/u.test(paneText)
  && /if \(settled\) \{\s*clearPending\(true\)\s*return\s*\}/u.test(paneText)
  && /if \(writingSeenRunningRef\.current && view\.streaming !== true\) clearPending\(false\)/u.test(paneText))
ok('the streaming bubble gets the turn stopwatch and the locale copy',
  /streaming: message\.streaming,\s*seconds: writingSeconds,/u.test(paneText)
  && /format\('chatGeneratingElapsed', \{ seconds \}\)/u.test(paneText)
  && !paneText.includes('STREAMING_TEXT'))
ok('a pending turn only shows in the conversation it was started in, and lasts through its final message',
  paneText.includes("const pendingTurnActive = pendingTurnKey !== ''")
  && paneText.includes('&& pendingKeyRef.current === pendingConversation')
  && paneText.includes('&& (pendingSince !== null || turnAwaitingFinalRef.current === true)')
  && /const turnPlan = pendingTurnActive \? chatTurnRowPlan\(view, pendingBaseRef\.current\) : null/u.test(paneText)
  && /pendingMessage = ChatPendingBubble\(\{\s*seconds: pendingElapsed,\s*mode: activeSlot,\s*code:/u.test(paneText))
const pendingListBlock = paneText.slice(
  paneText.indexOf('const pendingConversation'),
  paneText.indexOf('// N3: the parsed card'),
)
ok('the pending host li and the mapped real messages live in one keyed array',
  paneText.includes('const renderedMessages = view.messages.map((message, messageIndex) => {')
  && paneText.includes("const messageRows = []")
  && paneText.indexOf('for (const row of renderedMessages) if (row !== null) messageRows.push(row)')
    < paneText.indexOf('if (pendingMessage !== null) messageRows.push(pendingMessage)')
  && paneText.includes('}, prefixMessage, prefixCta, messageRows, guardMessage, exercisePreset)'))
ok('the pending row is plain text: a bubble child, not a Markdown text prop',
  /h\('span', \{ className: 'md-flux-typing-label' \}, format\('chatGeneratingElapsed', \{ seconds \}\)\)/u.test(paneText))
ok('an empty live row uses the pending row\'s bubble type instead of the muted inline note',
  /const emptyStreaming = streaming && \(typeof props\.text !== 'string' \|\| props\.text\.trim\(\) === ''\)/u.test(paneText)
  && /style: emptyStreaming \? undefined : MUTED_STYLE/u.test(paneText))
ok('an open chat follows the focused page chapter when the focus tab changes',
  /const focus = props\.focusChapter !== null && props\.focusChapter !== undefined/u.test(paneText)
  && /const focusNonce = focus !== null && typeof focus\.focusNonce === 'number'/u.test(paneText)
  && /const focusNonceRef = useRef\(focusNonce\)/u.test(paneText)
  && /if \(focusNonce === previous \|\| focusKey === ''\) return/u.test(paneText)
  && /setChatChapter\(next\)/u.test(paneText)
  && /setTargetKey\(chatTargetKey\(chapterTarget\(next\.bookId, next\.code\)\)\)/u.test(paneText), true)

/* ---------------------------------- scroll & turn memory across tabs -- */
// boss 2026-12-13: switching tab unmounts the pane, so the reading position and
// the running turn's start cannot live in a per-mount ref. Both are module Maps
// keyed by the same `scrollKey` the message list uses.
ok('the message list keeps its position in a module Map keyed by scrollKey',
  /const chatScrolls = new Map\(\)/u.test(paneText)
  && /const scrollKey = `\$\{chatKey\}\|\$\{activeSlot\}\|\$\{effectiveId\}`/u.test(paneText)
  && /const remembered = chatScrolls\.get\(scrollKey\)/u.test(paneText)
  && /chatScrolls\.set\(scrollKey, \{/u.test(paneText)
  && !/const scrolls = useRef\(/u.test(paneText)
  && !/scrolls\.current/u.test(paneText), paneText.slice(0, 300))
ok('48px from the end still counts as the bottom',
  CHAT_BOTTOM_GAP === 48
  && chatAtBottom(1000, 520, 433) === true
  && chatAtBottom(1000, 519, 433) === false
  && chatAtBottom(1000, 500, 500) === true
  && chatAtBottom(Number.NaN, 0, 0) === false
  && chatAtBottom(undefined, 0, 0) === false,
  [CHAT_BOTTOM_GAP, chatAtBottom(1000, 520, 433), chatAtBottom(1000, 519, 433)])
ok('a fresh list opens at the newest line, a remembered one at its own offset',
  /node\.scrollTop = node\.scrollHeight/u.test(paneText)
  && /node\.scrollTop = remembered\.top/u.test(paneText)
  && /const remembered = chatScrolls\.get\(scrollKey\)/u.test(paneText))
ok('new text follows only while the reader was at the bottom',
  /if \(remembered === undefined \|\| remembered\.atBottom === true\)/u.test(paneText)
  && /node\.scrollTop = node\.scrollHeight\s+chatScrolls\.set\(scrollKey, \{ top: node\.scrollTop, atBottom: true \}\)/u.test(paneText)
  && /atBottom: chatAtBottom\(node\.scrollHeight, node\.scrollTop, node\.clientHeight\)/u.test(paneText)
  && /\[scrollKey, view\.messages, view\.streaming, pendingSince\]/u.test(paneText))
ok('the turn start is a module Map keyed like the scroll position',
  /const chatTurnStarts = new Map\(\)/u.test(paneText)
  && /chatTurnStarts\.set\(pendingKeyRef\.current, writingStarted\)/u.test(paneText)
  && /const started = chatTurnStarts\.get\(scrollKey\)/u.test(paneText)
  && /if \(pendingKeyRef\.current !== ''\) chatTurnStarts\.delete\(pendingKeyRef\.current\)/u.test(paneText)
  && /pendingKeyRef\.current = `\$\{writeKey\}\|\$\{writeSlot\}\|\$\{effectiveId\}`/u.test(paneText))
ok('a remount adopts a still-running turn instead of restarting the clock',
  /if \(running === true\) \{\s*if \(pendingSince !== null\) return/u.test(paneText)
  && /setPendingSince\(started\)/u.test(paneText)
  && /if \(pendingSince === null\) chatTurnStarts\.delete\(scrollKey\)/u.test(paneText))
ok('an unknown stopwatch is null, not 0',
  /const \[writingSeconds, setWritingSeconds\] = useState\(null\)/u.test(paneText)
  && /setWritingSeconds\(null\)/u.test(paneText))
ok('a streaming row with no known start paints no false 0 秒',
  (() => {
    const row = ChatBubble({ role: 'assistant', text: '答案', streaming: true })
    const parts = row.props.children[1].props.children.props.children
    return Array.isArray(parts) && parts[2] === null
  })(), ChatBubble({ role: 'assistant', text: '答案', streaming: true }).props.children[1].props.children.props.children)
ok('a known start still paints the streaming stopwatch',
  (() => {
    const row = ChatBubble({ role: 'assistant', text: '答案', streaming: true, seconds: 3 })
    const parts = row.props.children[1].props.children.props.children
    return Array.isArray(parts) && parts[2] !== null
      && parts[2].props.children === ` ${format('chatGeneratingElapsed', { seconds: 3 })}`
  })(), ChatBubble({ role: 'assistant', text: '答案', streaming: true, seconds: 3 }).props.children[1].props.children.props.children)

/* --------------------------------------- artifact bubble wiring (12-13) -- */
// The trigger is the composer's right click (not an artifact row): the menu is
// the shared fallback primitive in a body portal, so the pane's clipping and
// the split's stacking cannot eat it; Escape and an outside click both close
// it, because those are the primitive's own two exits.
const addArtifactBlock = paneText.slice(
  paneText.indexOf('const addArtifact = row => {'),
  paneText.indexOf('const artifactRows = chatArtifactRows(products)'),
)
ok('the menu opens from the composer right-click and closes itself',
  // The handler only forwards: the policy (selection / text / Shift) lives in
  // `composerContextMenu`, so the native copy menu is not lost with the box.
  /onContextMenu: event => \{[\s\S]{0,140}const input = inputRef\.current[\s\S]{0,240}input\.selectionStart,[\s\S]{0,200}input\.selectionEnd,[\s\S]{0,120}setComposerMenu\(at\)/u.test(paneText)
  && /function composerContextMenu\(event, composer, open\)/u.test(paneText)
  && /if \(event\.shiftKey === true \|\| text !== '' \|\| selected\) return false/u.test(paneText)
  && /const \[composerMenu, setComposerMenu\] = useState\(null\)/u.test(paneText)
  && /const inputRef = useRef\(null\)/u.test(paneText)
  && /ref: inputRef,/u.test(paneText)
  && /onClose: \(\) => setComposerMenu\(null\)/u.test(paneText), paneText.slice(0, 200))
ok('the menu is the shared floating primitive in a body portal',
  /import \{ FallbackMenu \} from '\.\.\/reader\/chrome\.js'/u.test(paneText)
  && /createPortal\(h\(FallbackMenu, \{[\s\S]{0,180}rows: composerMenuRows,[\s\S]{0,120}\}\), document\.body\)/u.test(paneText))
ok('the menu offers the chapter products under the existing add-to-chat copy',
  addArtifactBlock !== ''
  && /id: 'artifact',/u.test(paneText)
  && paneText.includes("format('questionAddToChat')")
  && /children: artifactRows\.map\(row => \(\{[\s\S]{0,160}label: row\.stem,[\s\S]{0,80}run: \(\) => addArtifact\(row\)/u.test(paneText),
  paneText.slice(paneText.indexOf("format('questionAddToChat')") - 80, paneText.indexOf("format('questionAddToChat')") + 320))
ok('a chapter with no product disables the row and says why',
  /disabled: true \},\s*\{ id: 'artifact-empty', label: format\('artifactsEmpty'\), disabled: true \}/u.test(paneText)
  && paneText.includes("format('artifactsEmpty')"))
ok('an artifact chip is an address: one stem, no body, no preview',
  addArtifactBlock.includes("addAttachment(attachments, { kind: 'artifact', id: `artifact:${stem}`, label: stem, payload: { stem } })")
  && !addArtifactBlock.includes('preview')
  && !addArtifactBlock.includes('text'), addArtifactBlock)
ok('adding a bubble writes only the attachment slot, never the drafted text',
  addArtifactBlock.includes('writeDraft(attachmentSlotKey, next)')
  && !addArtifactBlock.includes('writeDraft(activeSlot'),
  addArtifactBlock)
ok('the same stem never adds a second bubble',
  addArtifactBlock.includes('if (next.length === attachments.length) return')
  && addArtifactBlock.indexOf('addAttachment(') < addArtifactBlock.indexOf('writeDraft(attachmentSlotKey, next)'),
  addArtifactBlock)
ok('the sent quote row opens the artifact through the same open branch',
  /onOpenAttachment: openAttachment,/u.test(paneText)
  && /if \(attachment\.kind === 'artifact'\) \{[\s\S]{0,200}const product = artifactProductOf\(products, payload\.stem\)[\s\S]{0,120}openChatProduct\(product\)/u.test(paneText),
  paneText.slice(paneText.indexOf('const openAttachment'), paneText.indexOf('const openAttachment') + 800))
ok('the artifact branch opens the same tab the artifacts panel draws',
  paneText.includes('const openChatProduct = useCallback(product => {')
  && /const kind = \(product\.kind === 'html' \|\| \/\\.html\$\/iu\.test\(product\.name\)\) \? 'html' : 'note'/u.test(paneText))
ok('the artifact menu reuses existing copy instead of a new locale key',
  typeof zh.questionAddToChat === 'string' && zh.questionAddToChat !== ''
  && typeof zh.artifactsEmpty === 'string' && zh.artifactsEmpty !== ''
  && typeof en.questionAddToChat === 'string' && typeof en.artifactsEmpty === 'string',
  [zh.questionAddToChat, zh.artifactsEmpty])

/* --------------------------------------------- C3/C4: status / panel -- */
// C3: the status line is the module's bar, fed by the context hook. C4: the
// native one-chapter select became a button opening the whole-book panel.
ok('the pane imports the C3 status bar and its data hook',
  /import \{ ChatStatusBar, chatStatusData \} from \u0027\.\/status-bar\.js\u0027/u.test(paneText)
  && /import \{ chatContextQuery, useChatContext \} from \u0027\.\/context\.js\u0027/u.test(paneText))
ok('the pane imports the C4 session tree and panel',
  /import \{ bookSessionGroups \} from \u0027\.\/session-groups\.js\u0027/u.test(paneText)
  && /import \{ ChatSessionPanel \} from \u0027\.\/session-panel\.js\u0027/u.test(paneText))
ok('the status hook runs unconditionally after the running flag is derived',
  (paneText.match(/const running = face !== null/gu) ?? []).length === 1
  && paneText.indexOf('const running = face') < paneText.indexOf('const chatStatus = useChatContext(effectiveId, running,'))
// 2026-12-13: the status line's step count stayed one behind because the hook
// only re-read when the session or `running` changed. The last row's key is the
// third trigger: it moves once when the turn's settled events land.
ok('the status hook reads again when the conversation\'s last row changes',
  paneText.includes('const lastMessageKey = view.messages.length === 0')
  && paneText.includes("String(view.messages[view.messages.length - 1].key ?? '')")
  && /const chatStatus = useChatContext\(effectiveId, running, lastMessageKey\)/u.test(paneText)
  && /export function useChatContext\(sessionId, running, messageKey\)/u.test(chatContextText)
  && /const tail = typeof messageKey === 'string' \? messageKey : ''/u.test(chatContextText)
  && /\}, \[id, poll, tail\]\)/u.test(chatContextText))
ok('the status bar replaces the old title/running row',
  /h\(ChatStatusBar, \{\s*data: chatStatus,\s*running,\s*labels: \{/u.test(paneText)
  && !/statusRunning/u.test(paneText) && !/statusTitle/u.test(paneText))
ok('the status bar gets the five localised labels',
  [['steps', 'chatStatusSteps'], ['counts', 'chatStatusCounts'], ['tokens', 'chatStatusTokens'], ['cache', 'chatStatusCache'], ['context', 'chatStatusContext']]
    .every(([slot, key]) => paneText.includes(`${slot}: format(\u0027${key}\u0027)`)))
ok('the pane owns the panel open/query state and groups the whole book',
  /const \[sessionPanelOpen, setSessionPanelOpen\] = useState\(false\)/u.test(paneText)
  && /const \[sessionPanelQuery, setSessionPanelQuery\] = useState\(\u0027\u0027\)/u.test(paneText)
  && /bookSessionGroups\(props\.sessionRecords, props\.bookChapters, sessionPanelQuery, props\.bookId, CHAT_SLOT_MODES\)/u.test(paneText))
ok('the session panel is the last child and the pane is its positioning context',
  /position: \u0027relative\u0027/u.test(paneText)
  // The quote float is a portal (it paints on <body>): it sits beside the
  // composer, and the panel is still the last real child of the pane.
  && /composer,\s*quotePickView,\s*sessionPanel\)/u.test(paneText))
ok('the panel is wired with open/current/labels and the three verbs',
  /h\(ChatSessionPanel, \{[\s\S]{0,1000}open: sessionPanelOpen,[\s\S]{0,160}groups: sessionGroups,[\s\S]{0,160}query: sessionPanelQuery,[\s\S]{0,160}current: effectiveId,/u.test(paneText)
  && /onQuery: value => setSessionPanelQuery\(value\)/u.test(paneText)
  && /onPick: pickSessionFromPanel/u.test(paneText)
  && /onClose: \(\) => setSessionPanelOpen\(false\)/u.test(paneText))
const pickBlock = paneText.slice(
  paneText.indexOf('const pickSessionFromPanel'),
  paneText.indexOf('useEffect(', paneText.indexOf('const pickSessionFromPanel')),
)
ok('a cross-chapter pick writes the row under its chapter key first',
  pickBlock.includes('const nextKey = `${props.bookId}|${code}`')
  && /setPicked\(previous => \(\{[\s\S]{0,260}\[nextKey\]: \{[\s\S]{0,120}\[row\.mode\]: row\.sessionId/u.test(pickBlock))
ok('a cross-chapter pick switches chapter, target and slot, then closes the panel',
  pickBlock.indexOf('setChatChapter({ bookId, code, title })') >= 0
  && pickBlock.indexOf('setChatChapter({ bookId, code, title })') < pickBlock.indexOf('setTargetKey(')
  && pickBlock.indexOf('setTargetKey(') < pickBlock.indexOf('setSlot(row.mode)')
  && pickBlock.indexOf('setSlot(row.mode)') < pickBlock.indexOf('setSessionPanelOpen(false)'))
ok('a chapter that is not open asks the split to open it',
  /if \(alreadyOpen !== true && typeof props\.onOpenChatChapter === \u0027function\u0027\)/u.test(pickBlock)
  && /props\.onOpenChatChapter\(\{ bookId, code, title \}\)/u.test(pickBlock))
ok('exactly one picked chapter is let through the follow effect',
  /pickedChapterRef\.current === `\$\{chatChapter\.bookId\}\|\$\{chatChapter\.code\}`/u.test(paneText)
  && /pickedChapterRef\.current = null/u.test(paneText))
ok('the panel context lookup is one-shot, capped and cached',
  /const SESSION_CONTEXT_LIMIT = 20/u.test(paneText)
  && /const SESSION_CONTEXT_CONCURRENCY = 3/u.test(paneText)
  && /if \(sessionPanelOpen !== true\) return undefined/u.test(paneText)
  && /request\(\u0027GET\u0027, chatContextQuery\(id\)\)/u.test(paneText)
  && /contextCache\.current\.set\(id, \{ percent: Math\.round\(view\.ratio \* 100\), text: \u0027\u0027 \}\)/u.test(paneText)
  && /Math\.min\(SESSION_CONTEXT_CONCURRENCY, queue\.length\)/u.test(paneText)
  && !/contextOf[\s\S]{0,200}request\(/u.test(paneText))
ok('the status, context and panel modules write no storage key',
  [chatStatusText, chatContextText, chatPanelText].every(text => !/localStorage\s*\./u.test(text)))
ok('the reader hands the whole book\u0027s chapters (current included) to the split',
  /bookChapters: book !== null && book !== undefined && Array\.isArray\(book\.chapters\) \? book\.chapters : \[\]/u.test(readerText))
ok('the three split surfaces forward the whole-book chapter list',
  (splitText.match(/bookChapters: props\.bookChapters,/gu) ?? []).length === 3)
ok('a cross-chapter chat pick opens that chapter in the pane the chat is not in',
  /h\(ChatPane,[\s\S]{0,2000}bookChapters: props\.bookChapters,[\s\S]{0,200}onOpenChatChapter: item => props\.onOpenChapter\(props\.index === 0 \? 1 : 0, item\)/u.test(splitText))

/* ------------------------------------------------ prefix UI (P3-2c) -- */
const prefixText = source('features/chat/prefix.js')
ok('the pane imports the prefix state machine and its hook',
  /import \{ chatPrefixAction, chatPrefixLocked, chatPrefixPhase, useChatPrefix \} from '\.\/prefix\.js'/u.test(paneText))
ok('the pane imports the OCR progress line',
  /import \{ OcrProgressLine \} from '\.\.\/ocr\/progress\.js'/u.test(paneText))
ok('the pane reads the chapter prefix through the hook and both create verbs',
  /useChatPrefix\(\{[\s\S]{0,420}bookId: chatChapter\.bookId,[\s\S]{0,120}code: chatChapter\.code,/u.test(paneText)
  && /onCreate: typeof props\.onCreateChatSession === \u0027function\u0027[\s\S]{0,180}props\.onCreateChatSession\(bookId, code, mode, options\)/u.test(paneText)
  && /onCreatePrefix: props\.onCreateChatPrefix,/u.test(paneText))
ok('a created session is picked for the chapter that started the create',
  /const key = createKeyRef\.current/u.test(paneText)
  && /setPicked\(previous => \(\{ \.\.\.previous, \[key\]: \{ \.\.\.\(previous\[key\] \?\? EMPTY_SLOT_VALUES\), \[mode\]: id \} \}\)\)/u.test(paneText))
ok('the placeholder action is derived from phase, building, failure and the slot rows',
  /prefixAction = typeof chatChapter\.bookId === 'string' && chatChapter\.bookId !== \u0027\u0027[\s\S]{0,160}chatPrefixAction\(\{[\s\S]{0,220}failure: prefix\.failure,[\s\S]{0,100}hasSession: rows\.length > 0/u.test(paneText))
ok('the composer is locked through the same action',
  /const prefixLocked = chatPrefixLocked\(prefixAction\)/u.test(paneText))
ok('sendDraft refuses to send while the prefix gate is on',
  /const sendDraft = async options => \{[\s\S]{0,180}if \(prefixLocked\) return/u.test(paneText))
ok('the fixed placeholder keeps the assistant role and never looks like a user message',
  /'data-prefix': prefixAction, 'data-role': 'assistant'/u.test(paneText)
  && /format\('chatRoleAssistant'\)/u.test(paneText))
ok('the placeholder is rendered only while the gate is on',
  /prefixAction === 'none' \|\| placeholderText === \u0027\u0027/u.test(paneText))
ok('a missing/stale prefix shows the one-time cost hint',
  paneText.includes("format('chatPrefixMissing')") && /format\('prefixWaitHint'\)/u.test(paneText))
ok('a ready chapter without a session shows the mode hint',
  paneText.includes("format('chatPrefixReadyNoSession')"))
ok('a prefix failure uses the build-failed wording and offers 重试',
  /prefixAction === 'retry'[\s\S]{0,200}format\('chatPrefixFailed'/u.test(paneText)
  && !/prefixAction === 'retry'[\s\S]{0,200}format\('chatOpenFailed'/u.test(paneText)
  && paneText.includes("format('chatPrefixRetry')"))
ok('the OCR line appears only while building a scan',
  /prefixAction === 'building' && prefix\.status[\s\S]{0,180}scan === true[\s\S]{0,140}h\(OcrProgressLine/u.test(paneText))
ok('the build button label follows the action and the active slot',
  paneText.includes("format('chatPrefixCreate')") && paneText.includes("format('chatPrefixBuilding')")
  && /format\('chatPrefixSession', \{ mode: format\(slotSpec\.labelKey\) \}\)/u.test(paneText))
ok('the build button picks the callback this click will use',
  /const prefixKind = prefixAction === 'retry'/u.test(paneText)
  && /: \(prefixAction === 'session' \? 'session' : 'prefix'\)/u.test(paneText)
  && /const prefixCreate = prefixKind === 'session' \? props\.onCreateChatSession : props\.onCreateChatPrefix/u.test(paneText)
  && /const prefixCallbackReady = prefixKind === 'status' \|\| typeof prefixCreate === 'function'/u.test(paneText))
ok('the build button stays disabled while building or without that callback',
  /disabled: prefix\.building === true \|\| !prefixCallbackReady/u.test(paneText)
  && !/disabled: prefix\.building === true \|\| typeof props\.onCreateChatSession !== 'function'/u.test(paneText))
ok('a retry repeats the recorded failure kind and the active slot',
  /prefixAction === 'retry'[\s\S]{0,80}\? \(retryKind === '' \? 'prefix' : retryKind\)/u.test(paneText)
  && /void prefix\.create\(prefixKind, activeSlot\)/u.test(paneText))
ok('a failed status read retries the read and never the paid build',
  /if \(prefixKind === 'status'\) \{[\s\S]{0,120}prefix\.reload\(\)[\s\S]{0,200}void prefix\.create\(prefixKind, activeSlot\)/u.test(paneText))
ok('the loading phase keeps the normal send button instead of a prefix action',
  /prefixLocked && prefixAction !== 'loading'[\s\S]{0,100}\? prefixButton/u.test(paneText))
ok('the unlocked composer keeps the sending/running/send branches',
  /prefixLocked[\s\S]{0,100}\? prefixButton[\s\S]{0,400}chatSending[\s\S]{0,400}chatStop[\s\S]{0,400}chatSend/u.test(paneText))
ok('the prefix module adds no storage, history write or model turn',
  !/localStorage\s*\./u.test(prefixText) && !/prompt\s*\(/u.test(prefixText) && !/addEventListener\s*\(/u.test(prefixText))

/* ------------------------------------------ avatars: neutral + account -- */
// T-20261213-avatar: the default assistant marker is a neutral 39px tile with
// the read slot's initial (答 / 习 / 问), not the vendored anime picture. The
// boss 2026-12-13: the assistant marker renders the per-mode picture again
// (答疑 asks, 习题 writes); the neutral initial stays as the fallback.
const AVATAR_PATHS = {
  general: '/pdfdesk/vendor/chat/general.png',
  qa: '/pdfdesk/vendor/chat/qa.png',
  exercise: '/pdfdesk/vendor/chat/exercise.png',
}
const LEGACY_AVATAR_SRC = '/pdfdesk/vendor/chat/assistant.png'
ok('the picture table keeps general/qa/exercise and their vendor paths',
  JSON.stringify(Object.keys(CHAT_AVATAR_SOURCES).sort()) === '["exercise","general","qa"]'
  && Object.entries(CHAT_AVATAR_SOURCES).every(([mode, src]) => AVATAR_PATHS[mode] === src), CHAT_AVATAR_SOURCES)
ok('the qa slot has its own face (答疑 asks)',
  CHAT_AVATAR_SOURCES.qa === '/pdfdesk/vendor/chat/qa.png', CHAT_AVATAR_SOURCES)
ok('every skin picture is a chat PNG under the vendor route',
  Object.values(CHAT_AVATAR_SOURCES).every(src => /^\/pdfdesk\/vendor\/chat\/[a-z]+\.png$/u.test(src)), CHAT_AVATAR_SOURCES)
ok('the skin lookup still answers every mapped slot and falls back to the legacy picture',
  Object.entries(AVATAR_PATHS).every(([mode, src]) => chatAvatarSrc(mode) === src)
  && chatAvatarSrc() === AVATAR_PATHS.qa && chatAvatarSrc('guide') === LEGACY_AVATAR_SRC,
  [chatAvatarSrc('qa'), chatAvatarSrc(), chatAvatarSrc('guide')])
ok('the neutral tile is 答 / 习 / 问 by slot',
  Object.keys(CHAT_AVATAR_INITIALS).sort().join(',') === 'exercise,general,qa'
  && CHAT_AVATAR_INITIALS.general === '问' && CHAT_AVATAR_INITIALS.qa === '答'
  && CHAT_AVATAR_INITIALS.exercise === '习'
  && chatAvatarInitial('qa') === '答' && chatAvatarInitial('exercise') === '习'
  && chatAvatarInitial('general') === '问', CHAT_AVATAR_INITIALS)
ok('a missing or blank mode reads as the default 答疑 tile',
  CHAT_DEFAULT_SLOT === 'qa' && chatAvatarInitial() === '答' && chatAvatarInitial('') === '答'
  && chatAvatarInitial(null) === '答' && chatAvatarInitial(42) === '答',
  [chatAvatarInitial(), chatAvatarInitial(''), chatAvatarInitial(null), chatAvatarInitial(42)])
ok('the legacy guide/extract slots and an unknown mode get the neutral 问 tile',
  chatAvatarInitial('guide') === '问' && chatAvatarInitial('extract') === '问'
  && chatAvatarInitial('mystery') === '问'
  && chatAvatarInitial('constructor') === '问' && chatAvatarInitial('__proto__') === '问',
  [chatAvatarInitial('guide'), chatAvatarInitial('extract'), chatAvatarInitial('mystery')])
ok('the pane reads the account picture once per mount and never stores it',
  paneText.includes("request('GET', 'avatar')")
  && /const \[avatarUrl, setAvatarUrl\] = useState\(''\)/u.test(paneText)
  && !/localStorage\s*\./u.test(paneText))
ok('the FLUX message rows no longer forward the optional account picture',
  !/h\(ChatBubble,[\s\S]{0,700}userAvatarUrl/u.test(paneText)
  && !/h\(ChatBubble,[\s\S]{0,700}onUserAvatarError/u.test(paneText))

/* --------------------------------------------------------------- render -- */
// The whole point of this slice: no switch, no console step. A server render
// with a bare `window` (no `sessionStorage`/`localStorage`) must already show
// the chat pane, its target chip, both slots and the composer.
let renderToStaticMarkup = null
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the chat render check is skipped')
}
if (renderToStaticMarkup !== null) {
  const { createElement } = await import('react')
  const originalWindow = globalThis.window
  globalThis.window = {}
  try {
    const html = renderToStaticMarkup(createElement(ChatPane, {
      bookId: 'book-1',
      code: 'c01',
      title: '第一章',
      bookTitle: '代数学基础',
      products: [{ name: 'c.pdf' }],
    }))
    ok('the chat tab renders with no storage flag',
      html.includes('class="md-chat-pane md-flux"') && !html.includes('data-readonly'), html.slice(0, 240))
    ok('the FLUX rail shows the real chapter number, title and target control',
      html.includes('md-flux-index') && html.includes('<strong>01</strong>')
      && html.includes('代数学基础') && html.includes('第一章')
      && html.includes('chatTarget') && html.includes('chatTargetChapter')
      && !html.includes('习题二') && !html.includes('第 1 题'), html.slice(0, 900))
    ok('the target chip lists a produced PDF that is not open',
      html.includes('value="book-1|c01|note|c.pdf"') && html.includes('>c</option>'), html.slice(0, 500))
    // S4: an HTML product is a target too; the chip drops the extension and the
    // key names the html kind, so two HTML targets never collapse.
    const htmlChip = renderToStaticMarkup(createElement(ChatPane, {
      bookId: 'book-1',
      code: 'c01',
      title: '第一章',
      bookTitle: '代数学基础',
      products: [{ name: 'd.html', kind: 'html' }],
    }))
    ok('the target chip lists an HTML product without its extension',
      htmlChip.includes('value="book-1|c01|html|d.html"') && htmlChip.includes('>d</option>'), htmlChip.slice(0, 600))
    ok('the chat tab shows the two-slot picker on the qa default',
      html.includes('aria-label="chatChooseMode"') && html.includes('md-kit-select')
      && html.includes('mode.qa') && !html.includes('mode.general')
      && !html.includes('mode.extract') && !html.includes('mode.guide')
      && html.includes('data-slot="qa"'), html.slice(0, 400))
    ok('the mode picker sits above the textarea, below the messages',
      html.indexOf('sideSessionsEmpty') < html.indexOf('aria-label="chatChooseMode"')
      && html.indexOf('aria-label="chatChooseMode"') < html.indexOf('<textarea'), html.slice(0, 600))
    ok('an empty slot says there is no conversation yet',
      html.includes('chatNoSessions'), html.slice(0, 400))
    // P3-2c: the first paint has no status yet (the effect cannot run in a
    // server render). Nothing is being built, so the composer shows the normal
    // (disabled) send button, not a prefix action.
    ok('the composer shows the hint and the disabled send button before the status resolves',
      html.includes('chatInputHint') && /disabled=""[^>]*>chatSend/u.test(html)
      && !html.includes('chatPrefixBuilding') && !html.includes('chatPrefixCreate'), html.slice(0, 600))
    ok('the gated draft textarea stays editable',
      /<textarea[^>]*md-settings-input/u.test(html) && !/<textarea[^>]*disabled/u.test(html), html.slice(0, 400))
    ok('no long placeholder copy is shown while the status is still loading',
      !html.includes('chatPrefixMissing') && !html.includes('chatPrefixReadyNoSession'), html.slice(0, 400))
    ok('the visible pane shows none of the old diagnostics',
      !html.includes('retain:') && !html.includes('change:') && !html.includes('最近事件'), html.slice(0, 400))
    // C3: the status line renders before any read lands (zeroes and dashes).
    ok('the status bar renders on the first paint',
      html.includes('md-chat-status') && html.includes('data-block="steps"')
      && html.includes('chatStatusCounts') && html.includes('chatStatusTokens')
      && html.includes('chatStatusCache') && html.includes('chatStatusContext'), html.slice(0, 900))
    // C4: the entry row is a button; the overlay itself stays closed.
    ok('the session entry row shows the choose-session button closed',
      html.includes('chatSelectSession') && /aria-expanded="false"/u.test(html), html.slice(0, 900))
    ok('the session panel itself renders nothing while closed',
      !html.includes('md-chat-session-panel') && !html.includes('chatSessionSearch'), html.slice(0, 900))

    // C2b: the model/workspace chips and 另起 must degrade, not throw, when the
    // page passes nothing at all (an older caller or a bare render).
    // boss 2026-12-11 08:1x: the model chip is a button opening a self-drawn
    // menu; a native <select> would paint its OS popup white in dark mode.
    ok('with no model inventory the model chip is a disabled button, not a native select',
      /<div class="md-chat-model-wrap"><button[^>]*aria-label="chatModel"[^>]*disabled=""/u.test(html)
      && !/<select[^>]*aria-label="chatModel"/u.test(html)
      && html.includes('md-chat-chip-value') && html.includes('chatModel…'), html.slice(0, 1400))
    ok('with no workspace prop the workspace chip stays hidden',
      !html.includes('chatChooseWorkspace'), html.slice(0, 600))
    ok('另起 is not offered before a session exists',
      !html.includes('chatNewSession'), html.slice(0, 600))

    const chipHtml = renderToStaticMarkup(createElement(ChatPane, {
      bookId: 'book-1',
      code: 'c01',
      title: '第一章',
      bookTitle: '代数学基础',
      products: [],
      sessionRecords: [],
      aiCatalog: {
        providers: [{ id: 'p1', name: 'Provider One', models: [{ id: 'm1', name: 'Model One' }] }],
        default: { provider: 'p1', model: 'm1' },
      },
      sessionModel: { provider: 'p1', model: 'm1', images: false },
      sessionModelPinned: true,
    }))
    // boss 2026-12-11 08:1x: the options live in the self-drawn menu, which is
    // closed on the first paint; the chip itself names the pinned model.
    ok('the model chip shows the pinned model name (its menu stays closed on first paint)',
      /<button[^>]*aria-label="chatModel"[^>]*aria-expanded="false"/u.test(chipHtml)
      && !/<button[^>]*aria-label="chatModel"[^>]*disabled=""/u.test(chipHtml)
      && chipHtml.includes('Provider One / Model One')
      && !chipHtml.includes('settingsAiFollow'), chipHtml.slice(0, 1200))
    const workspaceNull = renderToStaticMarkup(createElement(ChatPane, {
      bookId: 'book-1',
      code: 'c01',
      title: '第一章',
      bookTitle: '代数学基础',
      products: [],
      sessionRecords: [],
      workspaceTarget: null,
    }))
    ok('an unchosen workspace shows the chip', workspaceNull.includes('chatChooseWorkspace'), workspaceNull.slice(0, 800))
    const workspaceChosen = renderToStaticMarkup(createElement(ChatPane, {
      bookId: 'book-1',
      code: 'c01',
      title: '第一章',
      bookTitle: '代数学基础',
      products: [],
      sessionRecords: [],
      workspaceTarget: { workspaceId: 'w1', cwd: 'C:/x' },
    }))
    ok('a chosen workspace hides the chip', !workspaceChosen.includes('chatChooseWorkspace'), workspaceChosen.slice(0, 800))

    // The marker text is localized, so bind the zh table for this block and
    // unbind it afterwards (the pane's own render assertions stay key-based).
    bindLocale({ bind: () => key => zh[key] ?? key }, 'chat-pane-avatar')
    try {
      const avatar = renderToStaticMarkup(createElement(ChatAvatar, { role: 'assistant' }))
      const qaAvatar = renderToStaticMarkup(createElement(ChatAvatar, { role: 'assistant', mode: 'qa' }))
      const generalAvatar = renderToStaticMarkup(createElement(ChatAvatar, { role: 'assistant', mode: 'general' }))
      const exerciseAvatar = renderToStaticMarkup(createElement(ChatAvatar, { role: 'assistant', mode: 'exercise' }))
      const legacyAvatar = renderToStaticMarkup(createElement(ChatAvatar, { role: 'assistant', mode: 'guide' }))
      const userWithMode = renderToStaticMarkup(createElement(ChatAvatar, { role: 'user', mode: 'general' }))
      const userRow = renderToStaticMarkup(createElement(ChatBubble, { role: 'user', text: '你好', streaming: false }))
      const assistantRow = renderToStaticMarkup(createElement(ChatBubble, { role: 'assistant', text: '答案', streaming: true, seconds: 0 }))
      const unknownClockRow = renderToStaticMarkup(createElement(ChatBubble, { role: 'assistant', text: '答案', streaming: true }))
      // boss 2026-12-13: both roles are 39px/8px. The assistant is a neutral
      // tile with the slot initial; the user is 「我」 unless the account
      // picture arrives, in which case the marker is that <img>.
      ok('the assistant avatar is the qa face at 39px/8px',
        avatar.startsWith('<img') && avatar.includes('src="/pdfdesk/vendor/chat/qa.png"')
        && avatar.includes('aria-hidden="true"') && avatar.includes('title="AI"')
        && avatar.includes('width:39px') && avatar.includes('height:39px')
        && avatar.includes('border-radius:8px') && avatar.includes('object-fit:cover')
        // A picture that fails to load still gets a visible edge on the tile.
        && avatar.includes('border:1px solid color-mix(in srgb, var(--pdf-text-sub'), avatar)
      ok('each slot shows its own face',
        qaAvatar.includes('/pdfdesk/vendor/chat/qa.png')
        && exerciseAvatar.includes('/pdfdesk/vendor/chat/exercise.png')
        && generalAvatar.includes('/pdfdesk/vendor/chat/general.png'),
        [qaAvatar, generalAvatar, exerciseAvatar])
      ok('the legacy guide slot keeps the old assistant picture',
        legacyAvatar.includes('/pdfdesk/vendor/chat/assistant.png'), legacyAvatar)
      const userPictureElement = renderToStaticMarkup(createElement(ChatAvatar, {
        role: 'user',
        avatarUrl: 'https://example.com/me.png',
        onAvatarError: () => {},
      }))
      ok('an account picture is a 39px/8px no-referrer image',
        userPictureElement.startsWith('<img')
        && userPictureElement.includes('src="https://example.com/me.png"')
        && /referrerpolicy="no-referrer"/iu.test(userPictureElement)
        && userPictureElement.includes('width:39px')
        && userPictureElement.includes('border-radius:8px'),
        userPictureElement)
      ok('a broken account picture reports its URL so the pane drops it',
        paneText.includes('props.onAvatarError(picture)'), '')
      ok('without an account picture the user marker is the 39px 「我」 tile',
        userWithMode.startsWith('<span') && !userWithMode.includes('<img')
        && userWithMode.includes('width:39px') && userWithMode.includes('height:39px')
        && userWithMode.includes('border-radius:8px')
        && userWithMode.includes('background:var(--pdf-text-sub, var(--dsw-alias-label-secondary))')
        && userWithMode.includes('title="我"') && userWithMode.includes('>我</span>'), userWithMode)
      // FLUX rows carry no avatar; the slot is named by the pane's real mode
      // tag, not painted into every historical message.
      const bubbleQa = renderToStaticMarkup(createElement(ChatBubble, {
        role: 'assistant', mode: 'qa', text: '同一段答案', streaming: false,
      }))
      const bubbleGeneral = renderToStaticMarkup(createElement(ChatBubble, {
        role: 'assistant', mode: 'general', text: '同一段答案', streaming: false,
      }))
      ok('FLUX assistant rows are avatar-free and keep the same real text in both slots',
        bubbleQa.includes('md-flux-msg is-assistant') && bubbleGeneral.includes('md-flux-msg is-assistant')
        && !bubbleQa.includes('<img') && !bubbleGeneral.includes('<img')
        && bubbleQa.includes('同一段答案') && bubbleGeneral.includes('同一段答案'),
        [bubbleQa.slice(0, 400), bubbleGeneral.slice(0, 400)])
      ok('the FLUX user row is a filled cut-corner block with no tile',
        userRow.includes('md-flux-msg is-user') && userRow.includes('md-flux-bubble')
        && userRow.includes('md-flux-copy') && userRow.includes('你好')
        && !userRow.includes('<img') && !userRow.includes('title="我"'), userRow)
      ok('the FLUX assistant bubble has no surface shell and keeps the streaming stopwatch',
        assistantRow.includes('md-flux-msg is-assistant') && assistantRow.includes('md-flux-bubble')
        && !assistantRow.includes('background:var(--pdf-surface)')
        && !assistantRow.includes('border:1px solid var(--pdf-border)')
        && assistantRow.includes('答案') && assistantRow.includes(format('chatGeneratingElapsed', { seconds: 0 })), assistantRow)
      const numberedUser = renderToStaticMarkup(createElement(ChatBubble, {
        role: 'user', code: 'YOU / 02', delay: '210ms', text: '问',
      }))
      const answerRow = renderToStaticMarkup(createElement(ChatBubble, {
        role: 'assistant', code: 'F / 03', answer: true, delay: '0ms', text: '答',
      }))
      ok('a real history row gets its order-based rail code and the FLUX delay',
        numberedUser.includes('YOU / 02') && numberedUser.includes('--flux-delay:210ms')
        && !numberedUser.includes('is-answer'), numberedUser)
      ok('a settled row backed by a real product/card gets the check and answer modifier',
        answerRow.includes('F / 03') && answerRow.includes('is-answer')
        && answerRow.includes('md-flux-done') && /●?✓|>✓</u.test(answerRow), answerRow)
      // A remount that cannot adopt a running turn has no start to show; a
      // false 「0 秒」 would read as if the answer had just begun.
      ok('a streaming bubble without a known start renders no stopwatch',
        unknownClockRow.includes('答案')
        && !unknownClockRow.includes(format('chatGeneratingElapsed', { seconds: 0 })), unknownClockRow)
    } finally {
      bindLocale(null, 'chat-pane-avatar')
    }
  } finally {
    globalThis.window = originalWindow
  }
}

/* ------------------------------------------ quote chip in the chat (12-13) -- */
// A text selection inside one message offers one「引用」float, and the chip is
// written only when that float is pressed. The passage travels as its address:
// the message row carries `data-address` (the answered turn's, or the answer's
// own card fence) so a quote from an answer still points at the item it
// discusses; a row without one quotes with `address: ''`.
const quotePickAt = paneText.indexOf('const pickQuoteFromMessage = event => {')
const quotePickEnd = quotePickAt < 0 ? -1 : paneText.indexOf('const addQuoteFromPick = () => {', quotePickAt)
const quotePickBlock = quotePickAt < 0 || quotePickEnd < quotePickAt ? '' : paneText.slice(quotePickAt, quotePickEnd)
const addQuoteAt = paneText.indexOf('const addQuoteFromPick = () => {')
const addQuoteEnd = addQuoteAt < 0 ? -1 : paneText.indexOf('const fluxBootRef = useRef(', addQuoteAt)
const addQuoteBlock = addQuoteAt < 0 || addQuoteEnd < addQuoteAt ? '' : paneText.slice(addQuoteAt, addQuoteEnd)
ok('a selection offers the quote float and writes nothing by itself',
  quotePickBlock.includes('window.getSelection()')
  && quotePickBlock.includes("closest('li[data-role]')")
  && quotePickBlock.includes('setQuotePick({')
  && !quotePickBlock.includes('writeDraft(')
  && !quotePickBlock.includes('addAttachment(')
  && !quotePickBlock.includes('addQuoteFromPick'), quotePickBlock.slice(0, 400))
ok('only a selection inside the current message list counts',
  /list\.contains\(item\)/u.test(quotePickBlock)
  && /if \(text === ''\) \{\s*setQuotePick\(null\)/u.test(quotePickBlock), quotePickBlock.slice(0, 400))
ok('the message row carries the address a selection quotes',
  /'data-address': messageAddress/u.test(paneText)
  && /const messageAddress = turnAddress !== ''/u.test(paneText)
  && /typeof card\.address === 'string' \? card\.address\.trim\(\) : ''/u.test(paneText))
ok('the float writes the quote into the slot being read, never the typed text',
  addQuoteBlock.includes('quoteAttachmentOf({ text: pick.text, address: pick.address })')
  && addQuoteBlock.includes('addAttachment(attachments, attachment)')
  && addQuoteBlock.includes('writeDraft(attachmentSlotKey, next)')
  && !addQuoteBlock.includes('writeDraft(activeSlot')
  && !addQuoteBlock.includes('sendDraft'), addQuoteBlock.slice(0, 400))
ok('the same passage twice is one chip',
  addQuoteBlock.includes('if (next.length !== attachments.length)'), addQuoteBlock.slice(0, 400))
ok('the float is the shared quote button in a body portal',
  /createPortal\(h\(QuotePickButton, \{/u.test(paneText)
  && /onPick: addQuoteFromPick,/u.test(paneText)
  && /position: 'fixed'/u.test(paneText))
ok('a sent quote row goes back to its address through the workspace jump',
  /if \(attachment\.kind === 'quote'\) \{/u.test(paneText)
  && /props\.onOpenAddress\(props\.paneIndex, address, 'note', chatChapter\.bookId, chatChapter\.code\)/u.test(paneText)
  && /if \(Number\.isFinite\(page\) && page > 0\) \{\s*openAttachmentPage\(page, pageTarget\)/u.test(paneText),
  paneText.slice(paneText.indexOf('const openAttachment'), paneText.indexOf('const openAttachment') + 1200))
/* --------------------- page-bearing attachment jump (2026-12-16) -- */
// A page-bearing question/quote chip used to call only setChapterPage, which
// does not wake the visible split pane or remember its per-tab page. With the
// workspace's onOpenPage it now travels openChatPage → jumpPane; without that
// prop the old setChapterPage fallback is kept.
{
  const jumpBook = 'book-attachment-jump'
  const jumpCode = 'c-attach-jump'
  const jumped = []
  const viaWorkspace = openAttachmentPage(12.4, {
    onOpenPage: (...args) => { jumped.push(args) },
    bookId: jumpBook,
    code: jumpCode,
    title: '测试章',
  })
  ok('a page attachment uses props.onOpenPage with the conversation chapter when present',
    viaWorkspace === 'workspace' && jumped.length === 1
    && JSON.stringify(jumped[0]) === JSON.stringify([12, jumpBook, jumpCode, '测试章'])
    && readView(jumpBook, jumpCode).page === undefined, jumped)
  const viaState = openAttachmentPage(7, { bookId: jumpBook, code: jumpCode, title: '测试章' })
  ok('without onOpenPage the page attachment keeps the setChapterPage fallback',
    viaState === 'state'
    && readView(jumpBook, jumpCode).page === 7
    && readView(jumpBook, jumpCode).cause === 'navigate'
    && readView(jumpBook, jumpCode).origin === 'reader',
    readView(jumpBook, jumpCode))
  ok('an invalid attachment page takes neither route',
    openAttachmentPage(0, { onOpenPage: () => { jumped.push('bad') }, bookId: jumpBook, code: jumpCode }) === ''
    && openAttachmentPage(Number.NaN, { bookId: jumpBook, code: jumpCode }) === ''
    && jumped.length === 1,
    jumped)
  ok('openAttachment routes both page-bearing kinds through the shared helper',
    /if \(attachment\.kind === 'question' && Number\.isFinite\(page\) && page > 0\) \{\s*openAttachmentPage\(page, pageTarget\)/u.test(paneText)
    && /if \(attachment\.kind === 'quote'\) \{\s*if \(Number\.isFinite\(page\) && page > 0\) \{\s*openAttachmentPage\(page, pageTarget\)/u.test(paneText)
    && /const pageTarget = \{\s*onOpenPage: props\.onOpenPage,\s*bookId: chatChapter\.bookId,\s*code: chatChapter\.code,\s*title: chatChapter\.title,\s*\}/u.test(paneText)
    && !/if \(Number\.isFinite\(page\) && page > 0\) \{\s*setChapterPage/u.test(paneText),
    paneText.slice(paneText.indexOf('const openAttachment'), paneText.indexOf('const openAttachment') + 1200))
}
ok('a quote never adds a bubble or opens a session by itself',
  !/addQuoteToChat|QUESTION_INJECT_EVENT/u.test(quotePickBlock)
  && !/sendDraft|setSlot\(|createChatSession/u.test(quotePickBlock + addQuoteBlock))

/* ------------------------------ answer-card manual target picker (2026-12-16) -- */
// A `no-address` failure opens a target select fed by the chapter's existing
// notebook cards plus its source skeleton entries. The reader chooses one; the
// script posts add-block for an existing card or upsert to create a skeleton
// card first. There is no free-text input and no second model locate turn.
const locateAt = paneText.indexOf('function ChatAnswerCard(props) {')
const locateEnd = locateAt < 0 ? -1 : paneText.indexOf('function ChatModelChip(props) {', locateAt)
const locateBlock = locateAt < 0 || locateEnd < locateAt ? '' : paneText.slice(locateAt, locateEnd)
ok('a no-address failure opens the manual picker state instead of a locate job',
  locateBlock.includes("if (failure === 'no-address')")
  && /if \(failure === 'no-address'\) \{[\s\S]{0,500}setPicking\(true\)/u.test(locateBlock)
  && !locateBlock.includes('startLocateTask'), locateBlock.slice(0, 400))
ok('the picker merges existing cards with source skeleton entries fetched for it',
  locateBlock.includes('const targets = answerCardTargets(notebookReady ? props.notebook : null, skeletonTargets)')
  && locateBlock.includes('const extra = await fetchNotebookTargets(bookId, code)')
  && locateBlock.includes('if (extra.length > 0) setSkeletonTargets(extra)')
  && locateBlock.includes("targets.map(target => h('option', { key: target.address, value: target.address }, target.label))")
  && locateBlock.includes("className: 'md-chat-answer-card-target'")
  && locateBlock.includes("'aria-label': '目标条目'")
  && locateBlock.includes("h('select'")
  && !locateBlock.includes("h('input'")
  && !/KitModal|createPortal/u.test(locateBlock), locateBlock.slice(0, 500))
ok('unselected and empty-notebook states keep 放到这里 disabled',
  locateBlock.includes('disabled: placing || chosenTarget === null')
  && locateBlock.includes('disabled: placing || !notebookReady || targets.length === 0')
  && locateBlock.includes('本章笔记与骨架都没有可插入的条目')
  && locateBlock.includes("placing ? '放到中…' : '放到这里'"), locateBlock.slice(0, 400))
ok('放到这里 creates a missing card with upsert and keeps add-block for an existing card',
  /const place = async \(\) => \{[\s\S]{0,360}const block = answerCardBlockOf\(cardForPlace\)[\s\S]{0,420}insertNotebookBlock\(bookId, code, chosenTarget\.address, block/u.test(locateBlock)
  && locateBlock.includes('cardExists: cardHasAddress(props.notebook, chosenTarget.address)')
  && locateBlock.includes('onClick: () => { void place() }')
  && !/startLocateTask|locateTaskBody|nextLocateDelay|listNoteTask|noteTaskStatus|fetchAnswerCard\(bookId, code, address, text, hint\)/u.test(locateBlock),
  locateBlock.slice(locateBlock.indexOf('const place'), locateBlock.indexOf('const place') + 700))
ok('a successful pick refreshes the chat probe and the open note page',
  /let stored = await insertNotebookBlock\(bookId, code, chosenTarget\.address, block[\s\S]{0,700}refresh\(stored\)[\s\S]{0,180}props\.onNoteWritten\(bookId, code\)/u.test(locateBlock),
  locateBlock.slice(locateBlock.indexOf('const place'), locateBlock.indexOf('const place') + 900))
ok('a failed write keeps the picker open with the selection for retry',
  (() => {
    const at = locateBlock.indexOf('const place = async () => {')
    const finish = locateBlock.indexOf('const jumpToCard', at)
    const body = at < 0 || finish < at ? '' : locateBlock.slice(at, finish)
    return /catch \(reason\) \{\s*if \(!alive\.current\) return\s*setError\(errorTextOf\(reason\)\)\s*\} finally \{[\s\S]{0,120}setPlacing\(false\)/u.test(body)
  })(), locateBlock.slice(locateBlock.indexOf('const place'), locateBlock.indexOf('const place') + 1000))
ok('the picker never opens a session or appends to the chat',
  !/sendDraft|createChatSession|openHostSession|QUESTION_INJECT_EVENT|setSlot\(/u.test(locateBlock),
  locateBlock.slice(0, 400))
ok('a stored answer card block links the row without a remembered address',
  locateBlock.includes('linkedAnswerCardBlock(props.notebook, sourceCard)'), locateBlock.slice(0, 500))
ok('a known address absent from the notebook offers create-insert and upserts through the same load path',
  locateBlock.includes('answerCardRetryAction({ card, address, notebookHasAddress })')
  && locateBlock.includes("button.state === 'load' || button.state === 'create'")
  && locateBlock.includes('insertNotebookBlock(bookId, code, address, writeBlock.block, { cardExists: notebookHasAddress })')
  && locateBlock.includes('将新建这个条目的卡片，并把这张卡放进去。'), locateBlock.slice(0, 800))

/* -------------------- the note page after a notebook write (2026-12-14) -- */
// T-104: a row could say 已加载 while the note tab still showed the page it had
// rendered before the write — the chat refreshed only its own notebook probe, and
// nothing bumped the page's note-page revision. Every chat-side notebook write
// now also reports the chapter it wrote, and only that chapter's page re-reads.
const loadAt = paneText.indexOf('const load = async () => {')
const loadEnd = loadAt < 0 ? -1 : paneText.indexOf('const generate = async () => {', loadAt)
const loadBlock = loadAt < 0 || loadEnd < loadAt ? '' : paneText.slice(loadAt, loadEnd)
const incomeAt = paneText.indexOf('function ChatIncome(props) {')
const incomeEnd = incomeAt < 0 ? -1 : paneText.indexOf('function ChatAnswerCard(props) {', incomeAt)
const incomeBlock = incomeAt < 0 || incomeEnd < incomeAt ? '' : paneText.slice(incomeAt, incomeEnd)
ok('加载卡片 reports its write to the chapter\'s open note page',
  /let stored = await insertNotebookBlock\(bookId, code, address, writeBlock\.block[\s\S]{0,700}refresh\(stored\)[\s\S]{0,500}props\.onNoteWritten\(bookId, code\)/u.test(loadBlock),
  loadBlock.slice(0, 700))
ok('both income writes (direct insert and finished absorb) report to the note page',
  /refresh\(stored\)\s*if \(typeof props\.onNoteWritten === 'function'\) props\.onNoteWritten\(bookId, code\)/u.test(incomeBlock)
  && /setPhase\(incomePhaseAfter\('working', 'ok', true\)\)\s*refresh\(\)\s*if \(typeof props\.onNoteWritten === 'function'\) props\.onNoteWritten\(bookId, code\)/u.test(incomeBlock),
  incomeBlock.slice(0, 900))
ok('a manual pick reports to the note page with its chapter',
  /let stored = await insertNotebookBlock\(bookId, code, chosenTarget\.address, block[\s\S]{0,700}refresh\(stored\)[\s\S]{0,180}if \(typeof props\.onNoteWritten === 'function'\) props\.onNoteWritten\(bookId, code\)/u.test(locateBlock),
  locateBlock.slice(0, 500))
ok('a write to another chapter never remounts this pane\'s note page',
  /String\(writtenBook \?\? ''\) !== String\(props\.bookId \?\? ''\)/u.test(paneText)
  && /String\(writtenCode \?\? ''\) !== String\(props\.code \?\? ''\)/u.test(paneText),
  paneText.slice(paneText.indexOf('const markNoteWritten'), paneText.indexOf('const markNoteWritten') + 600))
ok('the answer and income rows both receive the note-page report',
  (paneText.match(/onNoteWritten: markNoteWritten,/gu) ?? []).length === 2)

/* -------------- linked answer: jump to card, reinsert, precise chat focus (2026-12-15) -- */
const linkedRowAt = paneText.indexOf('if (linked !== null) {')
const linkedRowEnd = linkedRowAt < 0 ? -1 : paneText.indexOf('if (placed !== null) {', linkedRowAt)
const linkedRowBlock = linkedRowAt < 0 || linkedRowEnd < linkedRowAt ? '' : paneText.slice(linkedRowAt, linkedRowEnd)
ok('a stored qa match replaces 识别条目并生成 with enabled 跳转到该卡片 and 重新插入',
  linkedRowBlock.includes("'data-card': 'linked'")
  && linkedRowBlock.includes('跳转到该卡片') && linkedRowBlock.includes('重新插入')
  && linkedRowBlock.includes('onClick: jumpToCard')
  && !linkedRowBlock.includes('识别条目并生成'), linkedRowBlock.slice(0, 600))
ok('重新插入 physically deletes the exact matched qa block, clears the settled row state and re-runs identify',
  /const reinsert = async \(\) => \{[\s\S]{0,2400}deleteNotebookBlock\(bookId, code, target\.address, target\.blockId\)[\s\S]{0,500}forgetAnswerCard\(memoryKey\)[\s\S]{0,900}setResolvedAddress\(''\)[\s\S]{0,500}setCard\(null\)[\s\S]{0,500}setLoaded\(false\)[\s\S]{0,500}setPlaced\(null\)[\s\S]{0,500}setPicking\(false\)[\s\S]{0,500}setTargetAddress\(''\)[\s\S]{0,800}refresh\(stored\)[\s\S]{0,300}props\.onNoteWritten\(bookId, code\)[\s\S]{0,700}generateAddress\.current = ''[\s\S]{0,200}await generate\(\)/u.test(paneText),
  paneText.slice(paneText.indexOf('const reinsert = async () => {'), paneText.indexOf('const reinsert = async () => {') + 2400))
ok('a failed delete keeps the row and shows the existing error style, never a fake removal',
  /const reinsert = async[\s\S]{0,2800}catch \(reason\) \{[\s\S]{0,300}setError\(errorTextOf\(reason\)\)[\s\S]{0,200}setPhase\(answerCardPhaseAfter\('loading', 'fail'\)\)/u.test(paneText))
const openCardAt = paneText.indexOf('const openAnswerCard = useCallback(address => {')
const openCardEnd = openCardAt < 0 ? -1 : paneText.indexOf('const sessions = useMemo(', openCardAt)
const openCardBlock = openCardAt < 0 || openCardEnd < openCardAt ? '' : paneText.slice(openCardAt, openCardEnd)
ok('跳转到该卡片 opens/focuses the chapter note tab and asks its frame for the existing addr anchor',
  /notebookOpenActions\(chapter, key, pane\)\) dispatchWorkspace\(step\)[\s\S]{0,160}requestFrameFocus\('note', chatChapter\.bookId, chatChapter\.code, target\)/u.test(openCardBlock)
  && openCardBlock.includes('tab.kind === \'notebook\'') && !openCardBlock.includes('onOpenAddress'), openCardBlock.slice(0, 900))
ok('the chat row hands the note-card jump to ChatAnswerCard and derives data-address from the exact match',
  /onNoteWritten: markNoteWritten,\s*onOpenCard: openAnswerCard,/u.test(paneText)
  && /const linkedAnswer = linkedAnswerBlock\(notebook, message\.text\)/u.test(paneText)
  && /return cardAddress !== '' \? cardAddress : \(linkedAnswer === null \? '' : linkedAnswer\.address\)/u.test(paneText))
const focusAtNow = paneText.indexOf('const address = peekChatFocus(')
const focusEndNow = focusAtNow < 0 ? -1 : paneText.indexOf('// B: only a settled message with a formula needs KaTeX', focusAtNow)
const focusBlockNow = focusAtNow < 0 || focusEndNow < focusAtNow ? '' : paneText.slice(focusAtNow, focusEndNow)
ok('a focus miss stays parked for the notebook probe and never falls back to the last assistant row',
  focusBlockNow.includes('if (target === null) return')
  && focusBlockNow.indexOf('if (target === null) return') < focusBlockNow.indexOf('takeChatFocus(')
  && !focusBlockNow.includes('li[data-role="assistant"]')
  && !paneText.includes('li[data-role="assistant"]')
  && focusBlockNow.includes('scrollIntoView'), focusBlockNow.slice(-700))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT PANE FAILED (${failures})`)
  process.exit(1)
}
console.log('chat pane ok')
