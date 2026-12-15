/**
 * 答疑备考长文: prompts, the one-shot follow-up state machine, hidden prompt
 * stripping, card suppression for the detail message, and page links.
 *
 *   node test/chat-longform.test.mjs
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  LONGFORM_DETAIL_MARK,
  LONGFORM_OUTLINE_END,
  LONGFORM_OUTLINE_START,
  isLongformDetailRequest,
  longformConfirmSend,
  longformDetailPrompt,
  longformFollowupDecision,
  longformOutlinePrompt,
  longformOutlineSettled,
  stripLongformOutline,
} from '../src/client/features/chat/longform.js'
import {
  chatAnswerCards,
  chatMessages,
  promptWithFenceReminder,
  stripFenceReminder,
} from '../src/client/features/chat/pane.js'
import {
  chatInlineNodes,
  chatInlineParts,
  chatMessageNodes,
  chatPageLinkPage,
} from '../src/client/features/chat/message.js'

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

const userEntry = (seq, text) => ({
  type: 'event',
  event: {
    type: 'user/message',
    seq,
    time: seq,
    data: { content: [{ type: 'text', text }], source: { kind: 'user' } },
  },
})
const assistantEntry = (seq, text) => ({
  type: 'event',
  event: {
    type: 'assistant/message',
    seq,
    time: seq,
    data: { turn: 1, step: 1, message: { content: [{ type: 'text', text }] } },
  },
})
const windowOf = entries => ({ entries, hasMore: false, revision: 1, change: { kind: 'replace', entries: [] } })
const CARD_FENCE = '\n```pdfdesk-card\n{"address":"s-1.1","blocks":[{"type":"qa","fields":{"position":"p.1","stuck":"为什么","answer":"因为定义","check":"边界"}}]}\n```\n'

/* ----------------------------------------------------------- prompts -- */
{
  const base = promptWithFenceReminder('帮我准备考试，复习整章', 'qa')
  const outline = longformOutlinePrompt(base)
  ok('the outline hint wraps the turn prompt and keeps the reader words last',
    outline.startsWith(LONGFORM_OUTLINE_START) && outline.endsWith('帮我准备考试，复习整章')
    && outline.includes(base) && outline.includes(LONGFORM_OUTLINE_END))
  ok('the outline hint relaxes the qa length and asks for 脉络 only',
    outline.includes('400–800') && outline.includes('脉络') && outline.includes('不展开定义'))
  ok('the outline hint keeps the qa voice and the qa card fence',
    outline.includes('用「我们」') && outline.includes('不列表') && outline.includes('pdfdesk-card') && outline.includes('qa 块'))
  ok('the outline hint does not ask for the 2000-character detail answer', !outline.includes('2000 字'))
  ok('stripLongformOutline leaves only the reader words', stripFenceReminder(stripLongformOutline(outline)) === '帮我准备考试，复习整章',
    stripFenceReminder(stripLongformOutline(outline)))
  ok('a truncated outline block is cut at its opener',
    stripLongformOutline(`${LONGFORM_OUTLINE_START}\n半截提示`) === '')
  ok('an ordinary reminder is not touched by the outline stripper',
    stripLongformOutline('什么是子集？') === '什么是子集？')

  const detail = longformDetailPrompt()
  ok('the detail prompt starts with the invisible marker',
    detail.startsWith(LONGFORM_DETAIL_MARK) && LONGFORM_DETAIL_MARK.startsWith('\u2063')
    && isLongformDetailRequest(detail) === true && isLongformDetailRequest('为什么？') === false)
  ok('the detail prompt fixes the cap, structure and exam focus',
    detail.includes('2000 字') && detail.includes('按不同的节') && detail.includes('小标题')
    && detail.includes('易错') && detail.includes('备考'))
  ok('the detail prompt names formulas, theorem quotes and page links',
    detail.includes('$$…$$') && detail.includes('定理原文') && detail.includes('pdfdesk-page:')
    && detail.includes('去锻炼能力'))
  ok('the detail prompt forbids cards, article_pdf and files',
    detail.includes('不要输出任何 pdfdesk-card') && detail.includes('不要调用 article_pdf') && detail.includes('不要写文件'))
  ok('the detail prompt does not itself carry the qa fence reminder',
    !detail.includes('〔回答格式〕') && !detail.includes('〔/回答格式〕'))
  ok('stripFenceReminder leaves the marked detail prompt alone', stripFenceReminder(detail) === detail)
}

/* ---------------------------------------------------------- confirm -- */
{
  const yes = longformConfirmSend('yes', '复习整章')
  ok('是 sends the same words with the outline hint', yes.bypass === true && yes.text === '复习整章' && yes.longform === 'outline')
  const no = longformConfirmSend('no', '复习整章')
  ok('否 sends the same words as an ordinary qa answer', no.bypass === true && no.text === '复习整章' && no.longform === undefined)
  ok('only the exact yes is long form', longformConfirmSend(true, 'x').longform === undefined
    && longformConfirmSend('YES', 'x').longform === undefined)
}

/* ------------------------------------------------------- state machine -- */
{
  const baseline = { count: 2, key: 'b' }
  const view = messages => ({ messages, streaming: false })
  const settledView = view([
    { key: 'a', role: 'assistant' }, { key: 'b', role: 'assistant' }, { key: 'c', role: 'assistant' },
  ])
  ok('nothing settled while the turn is running', longformOutlineSettled(settledView, baseline, { running: true }) === false)
  ok('nothing settled while a stream row exists', longformOutlineSettled({ ...settledView, streaming: true }, baseline, {}) === false)
  ok('nothing settled before a new assistant row lands',
    longformOutlineSettled(view([{ key: 'a', role: 'assistant' }, { key: 'b', role: 'assistant' }]), baseline, {}) === false)
  ok('a settled new assistant row is the outline answer', longformOutlineSettled(settledView, baseline, { running: false, sending: false }) === true)
  ok('a failed turn never settles', longformOutlineSettled(settledView, baseline, { failed: true }) === false)
  ok('a same-key last row with no new count is not a new answer',
    longformOutlineSettled(view([{ key: 'a', role: 'assistant' }, { key: 'b', role: 'assistant' }]), { count: 2, key: 'b' }, {}) === false)
  ok('a changed key alone still settles', longformOutlineSettled(view([{ key: 'z', role: 'assistant' }]), { count: 1, key: 'b' }, {}) === true)
  ok('malformed snapshots never settle', longformOutlineSettled(null, baseline) === false
    && longformOutlineSettled(settledView, null) === false)

  const armed = { chatKey: 'book|ch1', slot: 'qa', session: 's1', baselineCount: 2, baselineKey: 'b', phase: 'outline', accepted: false }
  ok('an unaccepted flow never fires',
    longformFollowupDecision(armed, { matches: true, view: settledView, running: false }).send === false)
  ok('a flow for another conversation is cleared',
    longformFollowupDecision({ ...armed, accepted: true }, { matches: false, view: settledView }).flow === null)

  const snap = { matches: true, busy: false, running: false, sending: false, prefixLocked: false, failed: false, view: settledView }
  const first = longformFollowupDecision({ ...armed, accepted: true }, snap)
  ok('a settled accepted outline flow fires exactly once', first.send === true && first.flow.phase === 'sending')
  const second = longformFollowupDecision(first.flow, snap)
  ok('the sending flow cannot fire again', second.send === false && second.flow.phase === 'sending')
  const done = longformFollowupDecision({ ...first.flow, phase: 'done' }, snap)
  ok('a done flow never fires again', done.send === false)
  ok('busy/running/sending hold the flow without consuming it',
    longformFollowupDecision({ ...armed, accepted: true }, { ...snap, busy: true }).send === false
    && longformFollowupDecision({ ...armed, accepted: true }, { ...snap, running: true }).send === false
    && longformFollowupDecision({ ...armed, accepted: true }, { ...snap, sending: true }).send === false
    && longformFollowupDecision({ ...armed, accepted: true }, { ...snap, running: true }).flow.phase === 'outline')
  ok('a failed turn clears the flow, no retry', longformFollowupDecision({ ...armed, accepted: true }, { ...snap, failed: true }).flow === null)
}

/* ---------------------------------- the real-session turn/end settle -- */
{
  // 2026-12-15 真机：c17 的脉絡答案以 turn/end completed 收尾（seq 22），但
  // 组件里的 running 标记只停到 turn/end 之后才翻回 false —— 只等 running 的
  // 判断把第二条「细节」永远留在了 outline。完成的 turn/end 才是硬证据。
  const baseline = { count: 2, key: 'b', turnEndSeq: 10 }
  const view = (seq, kind) => ({
    messages: [{ key: 'a', role: 'assistant' }, { key: 'b', role: 'assistant' }, { key: 'c', role: 'assistant' }],
    streaming: false,
    lastTurnEndSeq: seq,
    lastTurnEndKind: kind,
  })
  ok('a completed turn/end after the baseline settles even while running still says true',
    longformOutlineSettled(view(12, 'completed'), baseline, { running: true }) === true)
  ok('a turn/end at or before the baseline does not count as this answer\'s end (still running)',
    longformOutlineSettled(view(10, 'completed'), baseline, { running: true }) === false
    && longformOutlineSettled(view(4, 'completed'), baseline, { running: true }) === false)
  ok('a failed/aborted turn end does not settle',
    longformOutlineSettled(view(12, 'error'), baseline, { running: false }) === false
    && longformOutlineSettled(view(12, 'aborted'), baseline, { running: true }) === false)
  ok('a turn end without a new assistant row does not settle',
    longformOutlineSettled({
      ...view(12, 'completed'),
      messages: [{ key: 'a', role: 'assistant' }, { key: 'b', role: 'assistant' }],
    }, baseline, {}) === false)
  const doneFlow = {
    chatKey: 'k', slot: 'qa', session: 's', baselineCount: 2, baselineKey: 'b',
    baselineTurnEnd: 10, phase: 'outline', accepted: true,
  }
  const snap = { matches: true, busy: false, running: true, sending: false, prefixLocked: false, failed: false, view: view(12, 'completed') }
  const d = longformFollowupDecision(doneFlow, snap)
  ok('the follow-up decision fires on a completed turn/end despite a lagging running flag',
    d.send === true && d.flow.phase === 'sending')
  ok('a turn end that is not completed still does not send',
    longformFollowupDecision(doneFlow, { ...snap, view: view(12, 'error') }).send === false)
  const v = chatMessages(windowOf([
    assistantEntry(1, '答案'), assistantEntry(2, '结尾'),
    { type: 'event', event: { type: 'turn/end', seq: 3, time: 3, data: { reason: { kind: 'completed' } } } },
  ]))
  ok('chatMessages exposes the last turn/end sequence and kind',
    v.lastTurnEndSeq === 3 && v.lastTurnEndKind === 'completed', v)
  ok('empty views expose a zero turn-end baseline',
    chatMessages(undefined).lastTurnEndSeq === 0 && chatMessages(undefined).lastTurnEndKind === '')
}

/* ------------------------------------------- hidden rows + card gate -- */
{
  const visibleAsk = '帮我准备考试，复习整章'
  const outlinePrompt = promptWithFenceReminder(longformOutlinePrompt(visibleAsk), 'qa')
  const detailPrompt = longformDetailPrompt()
  const detailAnswer = '## 1. 第一节\n' + CARD_FENCE
  const laterAnswer = '这是一个普通答疑回答。' + CARD_FENCE
  const view = chatMessages(windowOf([
    userEntry(1, outlinePrompt),
    assistantEntry(2, '这一章的脉络是……' + CARD_FENCE),
    userEntry(3, detailPrompt),
    assistantEntry(4, detailAnswer),
    userEntry(5, '为什么？'),
    assistantEntry(6, laterAnswer),
  ]))
  const users = view.messages.filter(message => message.role === 'user')
  const assistants = view.messages.filter(message => message.role === 'assistant')
  ok('the outline user row shows only the reader words (both hidden blocks stripped)',
    users.length === 2 && users[0].text === visibleAsk && users[1].text === '为什么？', users.map(item => item.text))
  ok('the hidden detail prompt never becomes a user row', !view.messages.some(message => message.text.includes(LONGFORM_DETAIL_MARK)))
  ok('the outline answer is an ordinary card source', assistants.length === 3
    && assistants[0].longformDetail !== true
    && chatAnswerCards(view.messages).has(String(assistants[0].key)))
  ok('the detail answer is tagged longformDetail', assistants[1].longformDetail === true, assistants[1])
  ok('a fence in the detail answer produces no card and no 收入笔记 row',
    chatAnswerCards(view.messages).has(String(assistants[1].key)) === false
    && chatAnswerCards(view.messages).size === 2)
  ok('the next ordinary follow-up answer is not tagged and keeps its card',
    assistants[2].longformDetail !== true && chatAnswerCards(view.messages).has(String(assistants[2].key)))
  const cards = chatAnswerCards(view.messages)
  ok('chatAnswerCards skips streaming rows and tolerates garbage',
    chatAnswerCards([{ key: 'x', role: 'assistant', streaming: true, text: laterAnswer }]).size === 0
    && chatAnswerCards(null).size === 0)
  ok('a detail-tagged row is not a card even when it carries a fence',
    chatAnswerCards([{ key: 'd', role: 'assistant', text: laterAnswer, longformDetail: true }]).size === 0
    && cards.size === 2)
}

/* ------------------------------------------------------- page links -- */
{
  ok('a pdfdesk-page link parses to its page', chatPageLinkPage('pdfdesk-page:37') === 37
    && chatPageLinkPage(' pdfdesk-page:1 ') === 1)
  for (const bad of ['pdfdesk-page:0', 'pdfdesk-page:', 'pdfdesk-page:-1', 'pdfdesk-page:3/../4', 'pdfdesk-page:3?x=1',
    'pdfdesk-page://37', 'PDFDESK-PAGE:37', 'https://example.com/37', 'javascript:alert(1)', '', undefined]) {
    ok(`not a page link: ${String(bad)}`, chatPageLinkPage(bad) === 0, bad)
  }
  const parts = chatInlineParts('可以看到 PDF 里的 [例 2.3（p.37）](pdfdesk-page:37) 去锻炼能力')
  const pagePart = parts.find(item => item.type === 'page-link')
  ok('the example label becomes one page-link part with its page',
    pagePart !== undefined && pagePart.page === 37 && pagePart.label === '例 2.3（p.37）', parts)
  const http = chatInlineParts('[文档](https://example.com/a)')
  ok('an ordinary http link is unchanged', http.length === 1 && http[0].type === 'link' && http[0].href === 'https://example.com/a')
  ok('a disallowed scheme is still only its label',
    chatInlineParts('[点我](javascript:alert(1))').every(item => item.type === 'text'))
  ok('a link with an out-of-range page stays text', chatInlineParts('[例](pdfdesk-page:0)').every(item => item.type === 'text'))

  const html = renderToStaticMarkup(createElement('div', null,
    ...chatMessageNodes('可以看到 PDF 里的 [例 2.3（p.37）](pdfdesk-page:37) 去锻炼能力', {})))
  ok('the page link renders as a button, never an href',
    html.includes('<button') && html.includes('data-chat-page="37"') && html.includes('md-chat-page-link')
    && !html.includes('href="pdfdesk-page'))
  const calls = []
  const nodes = chatInlineNodes('[例 2.3（p.37）](pdfdesk-page:37)', { onOpenPage: page => calls.push(page) }, 'k')
  const button = nodes.find(node => node !== null && typeof node === 'object' && node.props !== undefined
    && node.props['data-chat-page'] === '37')
  ok('the page link is a clickable element wired to onOpenPage', button !== undefined && typeof button.props.onClick === 'function')
  if (button !== undefined) button.props.onClick()
  ok('clicking the page link calls onOpenPage with the page number', calls.length === 1 && calls[0] === 37, calls)
  const linkHtml = renderToStaticMarkup(createElement('div', null,
    ...chatMessageNodes('[文档](https://example.com/a)', {})))
  ok('an http link still renders as an anchor', linkHtml.includes('<a href="https://example.com/a"'))
}

console.log(failures === 0 ? `\n${checks} checks\nchat longform ok` : `\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
