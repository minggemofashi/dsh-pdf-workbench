/**
 * N3: the answer card fence, the income button's pure state machine and the
 * notebook/absorb transport shapes.
 *
 *   node test/chat-card.test.mjs
 *
 * Plain Node + one SSR render. Groups:
 *   1. `extractCard` / `stripCardFence`: a legal fence, no fence, broken JSON,
 *      several fences, a streaming half-written fence;
 *   2. `qaCardOf`, the token estimate and `cardHasAddress`;
 *   3. `incomeState` / `incomePhaseAfter` / `incomeLabelKey`: the button is
 *      hidden without notes or without a card, and the click asks a paid-turn
 *      question only when the notebook has no card at the address;
 *   4. the request bodies, and the four transport calls against a stubbed
 *      `fetch` (URL, method, body, failure envelope);
 *   5. absorb polling stops on done/failed;
 *   6. locale pairs and the `qaContract` fence instruction;
 *   7. the pane wiring (fence stripped, row mounted, no storage);
 *   8. SSR: the fence never reaches the bubble and the row's visibility rules.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-card
 */
import { readFileSync } from 'node:fs'

import {
  absorbBody,
  absorbErrorText,
  absorbTaskState,
  addBlockBody,
  addNotebookBlock,
  cardHasAddress,
  cardTokenEstimate,
  extractCard,
  fetchNotebook,
  incomeLabelKey,
  incomePhaseAfter,
  incomeState,
  nextAbsorbDelay,
  notebookQuery,
  qaCardOf,
  readAbsorbTask,
  startAbsorbTask,
  stripCardFence,
} from '../src/client/features/chat/card.js'
import { ChatBubble, ChatIncome } from '../src/client/features/chat/pane.js'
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

/* ----------------------------------------------------------- fixtures -- */
const CARD = {
  address: 's-1.1',
  blocks: [{ type: 'qa', fields: { position: 'p.1', stuck: '为什么', answer: '因为定义', check: '边界' } }],
}
const FENCE = [
  '答案的第一段。',
  '',
  '```pdfdesk-card',
  JSON.stringify(CARD),
  '```',
].join('\n')
const NOTEBOOK = {
  format: 1,
  version: 1,
  book: 'book-1',
  code: 'c01',
  updatedAt: 1,
  cards: [{ id: 'card-s-1.1', address: 's-1.1', kind: 'guide', blocks: [] }],
  prune: [],
}

/* -------------------------------------------------------------- fences -- */
const legal = extractCard(FENCE)
ok('a legal fence yields the card', legal !== null && legal.card !== null
  && legal.card.address === 's-1.1' && legal.card.blocks.length === 1, legal)
ok('the card keeps its qa block', legal.card.blocks[0].type === 'qa'
  && legal.card.blocks[0].fields.answer === '因为定义', legal.card)
ok('the fence is removed from the visible text', legal.textWithoutFence === '答案的第一段。', legal.textWithoutFence)

const noFence = extractCard('只是答案，没有卡片。')
ok('a message without a fence has no card', noFence !== null && noFence.card === null, noFence)
ok('a message without a fence is rendered unchanged', noFence.textWithoutFence === '只是答案，没有卡片。', noFence)

const broken = extractCard('答案\n\n```pdfdesk-card\n{这不是 JSON}\n```\n')
ok('broken JSON hides the card', broken !== null && broken.card === null, broken)
ok('broken JSON is still stripped from the text', broken.textWithoutFence === '答案', broken)

const arrayJson = extractCard('答案\n```pdfdesk-card\n[1,2]\n```')
ok('a non-object envelope is not a card', arrayJson.card === null, arrayJson)

const noBlocks = extractCard('答案\n```pdfdesk-card\n{"address":"s-1.1","blocks":[]}\n```')
ok('a card with no blocks is not usable', noBlocks.card === null, noBlocks)

const multiple = extractCard([
  '答案',
  '```pdfdesk-card',
  JSON.stringify({ address: 's-1.1', blocks: [{ type: 'qa', fields: { answer: '第一张' } }] }),
  '```',
  '尾注',
  '```pdfdesk-card',
  JSON.stringify({ address: 's-2.2', blocks: [{ type: 'qa', fields: { answer: '第二张' } }] }),
  '```',
].join('\n'))
ok('with several fences the first card wins', multiple.card !== null && multiple.card.address === 's-1.1', multiple.card)
ok('every card fence is removed from the text', multiple.textWithoutFence === '答案\n\n尾注', multiple.textWithoutFence)

const half = extractCard('答案\n\n```pdfdesk-card\n{"address":"s-1.1","blocks":[{"type":"qa"')
ok('a streaming half-written fence yields no card', half.card === null, half)
ok('a streaming half-written fence shows no JSON', half.textWithoutFence === '答案', half.textWithoutFence)
ok('an unclosed fence cuts everything after its opener', !half.textWithoutFence.includes('address'), half.textWithoutFence)

const onlyFence = extractCard('```pdfdesk-card\n' + JSON.stringify(CARD) + '\n```')
ok('a message that is only a fence has an empty visible text', onlyFence.card !== null && onlyFence.textWithoutFence === '', onlyFence)

const crlf = extractCard('答案\r\n\r\n```pdfdesk-card\r\n' + JSON.stringify(CARD) + '\r\n```\r\n')
ok('CRLF input is accepted', crlf.card !== null && crlf.card.address === 's-1.1' && crlf.textWithoutFence === '答案', crlf)

const tilde = extractCard('答案\n~~~pdfdesk-card\n' + JSON.stringify(CARD) + '\n~~~')
ok('a tilde fence is accepted too', tilde.card !== null && tilde.card.address === 's-1.1', tilde)

ok('a non-string message has no card', extractCard(null) === null && extractCard(42) === null)
ok('stripCardFence works without parsing', stripCardFence('答案\n```pdfdesk-card\n{bad}\n```') === '答案')
ok('stripCardFence keeps a fence-free message intact', stripCardFence('原文') === '原文')
ok('stripCardFence cuts a live half fence', stripCardFence('答案\n```pdfdesk-card\n{"a":') === '答案')
ok('stripCardFence of garbage is empty', stripCardFence(null) === '')

/* ------------------------------------------------------------- qa card -- */
const qa = qaCardOf(CARD)
ok('qaCardOf finds the qa block and its address', qa !== null && qa.address === 's-1.1' && qa.block.type === 'qa', qa)
ok('qaCardOf exposes the fields', qa.fields.answer === '因为定义' && qa.fields.check === '边界', qa.fields)
ok('qaCardOf of a card without a qa block is null',
  qaCardOf({ address: 's-1.1', blocks: [{ type: 'guide-card', fields: {} }] }) === null)
ok('qaCardOf of a bad card is null',
  qaCardOf(null) === null && qaCardOf({ address: '', blocks: [] }) === null && qaCardOf('x') === null)
ok('qaCardOf of a card without fields still works',
  qaCardOf({ address: 's-1.1', blocks: [{ type: 'qa' }] })?.fields !== undefined)

/* -------------------------------------------------------------- tokens -- */
ok('the token estimate never goes below 10', cardTokenEstimate(null, null) === 10)
const small = cardTokenEstimate(CARD, NOTEBOOK)
ok('the token estimate is a positive multiple of 10', small >= 10 && small % 10 === 0, small)
const bigCard = { address: 's-1.1', blocks: [{ type: 'qa', fields: { answer: 'x'.repeat(4000) } }] }
const bigNotebook = { cards: Array.from({ length: 60 }, (_, index) => ({ address: `s-${index}`, blocks: [] })) }
ok('a bigger card and notebook estimate more', cardTokenEstimate(bigCard, bigNotebook) > small)
const circular = {}
circular.self = circular
ok('a circular value keeps the estimate finite', Number.isFinite(cardTokenEstimate(circular, null)))

/* ------------------------------------------------------------ addresses -- */
ok('cardHasAddress finds a stored address', cardHasAddress(NOTEBOOK, 's-1.1') === true)
ok('cardHasAddress rejects a missing address', cardHasAddress(NOTEBOOK, 's-9.9') === false)
ok('cardHasAddress accepts a bare cards array', cardHasAddress(NOTEBOOK.cards, 's-1.1') === true)
ok('cardHasAddress of garbage or a blank address is false',
  cardHasAddress(null, 's-1.1') === false && cardHasAddress(NOTEBOOK, '') === false)
ok('cardHasAddress of an empty notebook is false', cardHasAddress({ cards: [] }, 's-1.1') === false)

/* --------------------------------------------------------------- state -- */
ok('no notes hides the button', incomeState({ notebook: { cards: [] }, hasCard: true }) === 'hidden')
ok('notes plus a card shows the idle button',
  incomeState({ notebook: NOTEBOOK, hasCard: true }) === 'idle')
ok('an old answer without a card keeps the button hidden',
  incomeState({ notebook: NOTEBOOK, hasCard: false }) === 'hidden')
ok('an asking phase survives', incomeState({ notebook: NOTEBOOK, hasCard: true, phase: 'asking' }) === 'asking')
ok('a working phase survives', incomeState({ notebook: NOTEBOOK, hasCard: true, phase: 'working' }) === 'working')
ok('a done phase survives', incomeState({ notebook: NOTEBOOK, hasCard: true, phase: 'done' }) === 'done')
ok('an error phase survives', incomeState({ notebook: NOTEBOOK, hasCard: true, phase: 'error' }) === 'error')
ok('an unknown phase reads as idle', incomeState({ notebook: NOTEBOOK, hasCard: true, phase: 'mystery' }) === 'idle')
ok('a bare cards array is enough', incomeState({ cards: NOTEBOOK.cards, hasCard: true }) === 'idle')

ok('clicking with an existing card goes straight to working', incomePhaseAfter('idle', 'click', true) === 'working')
ok('clicking without a card asks first', incomePhaseAfter('idle', 'click', false) === 'asking')
ok('yes starts the paid turn', incomePhaseAfter('asking', 'yes', false) === 'working')
ok('no returns to idle', incomePhaseAfter('asking', 'no', false) === 'idle')
ok('success ends in done', incomePhaseAfter('working', 'ok', true) === 'done')
ok('failure ends in error', incomePhaseAfter('working', 'fail', false) === 'error')
ok('retry returns to idle', incomePhaseAfter('error', 'retry', false) === 'idle')
ok('an unknown event keeps the phase', incomePhaseAfter('asking', 'mystery', false) === 'asking')
ok('a working row cannot re-click into asking', incomePhaseAfter('working', 'click', false) === 'working')
ok('the idle and error labels are the button verb', incomeLabelKey('idle') === 'chatIncomeNote'
  && incomeLabelKey('error') === 'chatIncomeNote')
ok('the working and done labels have their own keys', incomeLabelKey('working') === 'chatIncomeWorking'
  && incomeLabelKey('done') === 'chatIncomeDone')

/* -------------------------------------------------------------- bodies -- */
ok('the notebook query encodes book and code',
  notebookQuery('a b', 'c01') === 'book=a%20b&code=c01', notebookQuery('a b', 'c01'))
const insertBody = addBlockBody({ book: 'book-1', code: 'c01', address: 's-1.1', block: CARD.blocks[0] })
ok('the direct insert body is an add-block action',
  insertBody.action === 'add-block' && insertBody.book === 'book-1'
  && insertBody.code === 'c01' && insertBody.address === 's-1.1', insertBody)
ok('the direct insert body carries the qa block', insertBody.block.type === 'qa', insertBody.block)
ok('a garbage insert still has the agreed shape',
  addBlockBody(null).action === 'add-block' && addBlockBody(null).address === '', addBlockBody(null))
const absorbStart = absorbBody({ book: 'book-1', code: 'c01', card: CARD })
ok('the absorb body is kind absorb with the card',
  absorbStart.kind === 'absorb' && absorbStart.book === 'book-1' && absorbStart.card.address === 's-1.1', absorbStart)
ok('a garbage absorb body keeps an empty card shape',
  absorbBody(null).kind === 'absorb' && absorbBody(null).card.address === '', absorbBody(null))

/* ----------------------------------------------------------- transport -- */
const calls = []
const originalFetch = globalThis.fetch
/** One stubbed response. */
function reply(payload, options = {}) {
  return {
    ok: options.ok !== false,
    status: options.status ?? 200,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  }
}
globalThis.fetch = async (url, init) => {
  calls.push({ url, method: init.method, body: init.body === undefined ? null : JSON.parse(init.body) })
  if (url === 'pdfdesk/notebook' ) return reply({ ok: true, notebook: NOTEBOOK })
  if (String(url).startsWith('pdfdesk/notebook?')) return reply({ ok: true, notebook: NOTEBOOK })
  if (url === 'pdfdesk/note-task') return reply({ ok: true, taskId: 'note-abc' }, { status: 202 })
  if (String(url).startsWith('pdfdesk/note-task?')) return reply({ ok: true, task: { state: 'running', id: 'note-abc' } })
  return reply({ ok: false, error: { code: 'not-found', message: '没有这个接口' } }, { ok: false, status: 404 })
}
try {
  const notebook = await fetchNotebook('book 1', 'c01')
  ok('fetchNotebook GETs the notebook with its query',
    calls[0]?.method === 'GET' && calls[0]?.url === 'pdfdesk/notebook?book=book%201&code=c01', calls[0])
  ok('fetchNotebook returns the Host notebook', notebook.cards.length === 1 && notebook.book === 'book-1', notebook)

  const stored = await addNotebookBlock('book-1', 'c01', 's-1.1', CARD.blocks[0])
  const insertCall = calls[calls.length - 1]
  ok('addNotebookBlock POSTs the notebook route',
    insertCall.method === 'POST' && insertCall.url === 'pdfdesk/notebook', insertCall)
  ok('the direct insert request body is an add-block',
    insertCall.body.action === 'add-block' && insertCall.body.address === 's-1.1'
    && insertCall.body.block.type === 'qa', insertCall.body)
  ok('addNotebookBlock returns the stored notebook', stored.cards.length === 1, stored)

  const started = await startAbsorbTask('book-1', 'c01', CARD)
  const absorbCall = calls[calls.length - 1]
  ok('startAbsorbTask POSTs note-task', absorbCall.method === 'POST' && absorbCall.url === 'pdfdesk/note-task', absorbCall)
  ok('the absorb start request carries kind absorb and the card',
    absorbCall.body.kind === 'absorb' && absorbCall.body.card.address === 's-1.1', absorbCall.body)
  ok('startAbsorbTask returns the task id', started.taskId === 'note-abc', started)

  const task = await readAbsorbTask('note abc')
  const readCall = calls[calls.length - 1]
  ok('readAbsorbTask GETs the encoded task id',
    readCall.method === 'GET' && readCall.url === 'pdfdesk/note-task?task=note%20abc', readCall)
  ok('readAbsorbTask returns the task record', task.state === 'running', task)

  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body === undefined ? null : JSON.parse(init.body) })
    if (String(url).startsWith('pdfdesk/notebook?')) return reply({ ok: true, notebook: { format: 1, cards: [] } })
    return reply({ ok: false, error: { code: 'busy', message: '这一章正在生成或收入笔记' } }, { ok: false, status: 409 })
  }
  const empty = await fetchNotebook('book-1', 'c01')
  ok('a notebook without cards reads as an empty one', Array.isArray(empty.cards) && empty.cards.length === 0, empty)
  let busyFailure = null
  try {
    await startAbsorbTask('book-1', 'c01', CARD)
  } catch (reason) {
    busyFailure = reason
  }
  ok('a 409 absorb start throws the Host code', busyFailure !== null && busyFailure.code === 'busy', busyFailure)
  ok('a 409 absorb start keeps the Host message', busyFailure !== null && busyFailure.message.includes('正在'), busyFailure)
} finally {
  globalThis.fetch = originalFetch
}

/* -------------------------------------------------------------- polling -- */
ok('a running absorb task polls every second', nextAbsorbDelay({ state: 'running' }) === 1000)
ok('a waiting absorb task polls every second', nextAbsorbDelay({ state: 'waiting' }) === 1000)
ok('a done absorb task stops the poll', nextAbsorbDelay({ state: 'done' }) === 0)
ok('a failed absorb task stops the poll', nextAbsorbDelay({ state: 'failed' }) === 0)
ok('an unknown task state keeps polling', nextAbsorbDelay({ state: 'mystery' }) === 1000)
ok('a missing task reads as waiting', absorbTaskState(null) === 'waiting' && nextAbsorbDelay(null) === 1000)
ok('the task error message is surfaced', absorbErrorText({ error: { message: '模型调用失败' } }) === '模型调用失败')
ok('a task without an error has no message', absorbErrorText({ state: 'failed' }) === '')

/* --------------------------------------------------------------- locale -- */
const INCOME_KEYS = {
  chatIncomeNote: ['收入笔记', 'Add to notes'],
  chatIncomeAsk: ['收入笔记（会调用一次笔记会话，约 {tokens} tokens）', 'Add to notes (one note session call, about {tokens} tokens)'],
  chatIncomeYes: ['收入', 'Add'],
  chatIncomeNo: ['暂不', 'Not now'],
  chatIncomeWorking: ['收入中…', 'Adding to notes…'],
  chatIncomeDone: ['已收入笔记', 'Added to notes'],
  chatIncomeFailed: ['收入失败：{message}', 'Could not add to notes: {message}'],
}
for (const [key, [zhText, enText]] of Object.entries(INCOME_KEYS)) {
  ok(`zh has the visible ${key}`, zh[key] === zhText, zh[key])
  ok(`en has the visible ${key}`, en[key] === enText, en[key])
}
ok('the ask carries the token placeholder in both languages',
  zh.chatIncomeAsk.includes('{tokens}') && en.chatIncomeAsk.includes('{tokens}'))
ok('the failure carries the message placeholder in both languages',
  zh.chatIncomeFailed.includes('{message}') && en.chatIncomeFailed.includes('{message}'))
ok('the qa contract asks for the pdfdesk-card fence in both languages',
  zh.qaContract.includes('pdfdesk-card') && en.qaContract.includes('pdfdesk-card'))
ok('the qa contract names the address/blocks/qa shape in both languages',
  ['"address"', '"blocks"', '"qa"', 'position', 'stuck', 'answer', 'check']
    .every(token => zh.qaContract.includes(token) && en.qaContract.includes(token)))
ok('the qa contract fence is the same tag the parser reads', zh.qaContract.includes('```pdfdesk-card')
  && en.qaContract.includes('```pdfdesk-card'))

/* ---------------------------------------------------------- pane wiring -- */
const paneText = readFileSync(new URL('../src/client/features/chat/pane.js', import.meta.url), 'utf8')
ok('the pane imports the card module', /from '\.\/card\.js'/u.test(paneText))
ok('the bubble renders the fence-stripped text',
  /const visible = useMemo\(\(\) => stripCardFence\(text\), \[text\]\)/u.test(paneText))
ok('the rich renderer receives the stripped text',
  /chatMessageNodes\(visible,/u.test(paneText) && !/chatMessageNodes\(text,/u.test(paneText))
ok('the streaming renderer shows the stripped text', /return h\('div', \{ style: \{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' \} \}, visible\)/u.test(paneText))
ok('the KaTeX probe ignores the card fence', /stripCardFence\(message\.text\)\.includes\('\$'\)/u.test(paneText))
ok('the answer list parses every settled answer card once',
  /const answerCards = useMemo\(\(\) => \{[\s\S]{0,700}extractCard\(message\.text\)/u.test(paneText))
ok('the income row is mounted under the assistant bubble',
  /h\(ChatBubble,[\s\S]{0,400}card === null \|\| notebook === null[\s\S]{0,120}h\(ChatIncome,/u.test(paneText))
ok('the row receives the chapter, the card and the notebook',
  /h\(ChatIncome, \{[\s\S]{0,200}bookId: chatChapter\.bookId,[\s\S]{0,60}code: chatChapter\.code,[\s\S]{0,60}card,[\s\S]{0,60}notebook,/u.test(paneText))
ok('the notebook is probed on chapter change and refresh',
  /fetchNotebook\(chatChapter\.bookId, chatChapter\.code\)/u.test(paneText)
  && /\[chatKey, notebookRevision, chatChapter\.bookId, chatChapter\.code\]/u.test(paneText))
ok('the click re-reads the notebook before choosing insert or ask',
  /current = await fetchNotebook\(bookId, code\)/u.test(paneText)
  && /if \(cardHasAddress\(current, qa\.address\)\)/u.test(paneText))
ok('an existing card is a direct add-block insert',
  /await addNotebookBlock\(bookId, code, qa\.address, qa\.block\)/u.test(paneText))
ok('the ask uses the token estimate', /cardTokenEstimate\(card, current\)/u.test(paneText)
  && paneText.includes("format('chatIncomeAsk', { tokens })"))
ok('yes starts the absorb task', /await startAbsorbTask\(bookId, code, card\)/u.test(paneText))
ok('no writes nothing and returns to idle',
  /const confirmNo = \(\) => \{[\s\S]{0,120}incomePhaseAfter\(phase, 'no', false\)/u.test(paneText))
ok('the poll stops when the Host says done/failed',
  /const delay = nextAbsorbDelay\(task\)[\s\S]{0,200}if \(delay === 0\)/u.test(paneText))
ok('the poll timer is cleared on unmount', /clearTimeout\(timer\)/u.test(paneText))
ok('a done row is disabled and an error row offers retry',
  /const disabled = state === 'working' \|\| state === 'done'/u.test(paneText))
ok('the pane writes no storage key', !/localStorage\s*\./u.test(paneText))
ok('the pane does not open or create a native session',
  !/openHostSession\s*\(/u.test(paneText) && !/createSessionId|ensureSharedBranch|writeSessionRecord/u.test(paneText))

/* ------------------------------------------------------------------ SSR -- */
let renderToStaticMarkup = null
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the SSR checks are skipped')
}
if (renderToStaticMarkup !== null) {
  const { createElement } = await import('react')
  const settled = renderToStaticMarkup(createElement(ChatBubble, {
    role: 'assistant',
    mode: 'qa',
    text: FENCE,
    streaming: false,
  }))
  ok('the settled bubble renders the answer', settled.includes('答案的第一段。'), settled)
  ok('the settled bubble renders no fence', !settled.includes('pdfdesk-card'), settled)
  ok('the settled bubble renders no card JSON', !settled.includes('"address"') && !settled.includes('因为定义'), settled)
  const streaming = renderToStaticMarkup(createElement(ChatBubble, {
    role: 'assistant',
    mode: 'qa',
    text: '答案\n\n```pdfdesk-card\n{"address":"s-1.1","blocks":',
    streaming: true,
  }))
  ok('a streaming bubble renders the half answer', streaming.includes('答案'), streaming)
  ok('a streaming bubble renders no half JSON', !streaming.includes('pdfdesk-card')
    && !streaming.includes('address'), streaming)

  const withNotes = renderToStaticMarkup(createElement(ChatIncome, {
    bookId: 'book-1',
    code: 'c01',
    card: CARD,
    notebook: NOTEBOOK,
  }))
  ok('with notes the income button is rendered', withNotes.includes('data-income="idle"')
    && withNotes.includes('chatIncomeNote'), withNotes)
  ok('the idle button is not disabled', /<button[^>]*chatIncomeNote/u.test(withNotes)
    && !/<button[^>]*disabled=""[^>]*chatIncomeNote/u.test(withNotes), withNotes)
  const withoutNotes = renderToStaticMarkup(createElement(ChatIncome, {
    bookId: 'book-1',
    code: 'c01',
    card: CARD,
    notebook: { cards: [] },
  }))
  ok('without notes the row renders nothing', withoutNotes === '', withoutNotes)
  const oldAnswer = renderToStaticMarkup(createElement(ChatIncome, {
    bookId: 'book-1',
    code: 'c01',
    card: null,
    notebook: NOTEBOOK,
  }))
  ok('an old answer without a card renders no button', oldAnswer === '', oldAnswer)
  const pendingProbe = renderToStaticMarkup(createElement(ChatIncome, {
    bookId: 'book-1',
    code: 'c01',
    card: CARD,
    notebook: null,
  }))
  ok('while the notebook probe is pending the row stays hidden', pendingProbe === '', pendingProbe)
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT CARD FAILED (${failures})`)
  process.exit(1)
}
console.log('chat card ok')
