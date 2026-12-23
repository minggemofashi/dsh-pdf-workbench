/**
 * N6b-3 follow-up: the chat side of the page act (client half).
 *
 *   node test/chat-action.test.mjs
 *
 * Plain Node + static seams. The page broadcasts one `pdfdesk:html-action`
 * event; the chat pane turns it into a 习题-slot request, hides that turn's own
 * user message, and writes the answer's card into the notebook. This file pins
 * the parts that can be decided without a browser:
 *
 *   1. the exact injected request text and its P4 address gate (the three 拆解
 *      modes and the legacy values a cached page still sends — since
 *      2026-12-14 片 B the note page's 按例子的证明 / 检验理解 buttons are pane
 *      actions and never reach this path);
 *   2. the chapter gate (an act from another chapter is ignored with a warn);
 *   3. the hidden-message reducer: exact text, one message, and never twice —
 *      a later real message with the same text keeps its own key and stays;
 *   4. the notebook write signature that de-duplicates one card, and the slot
 *      each act answers in (every act that is still a chat turn lands in 习题);
 *   5. the pane's wiring: the event listener, the queue, the failure clears and
 *      the automatic `addNotebookBlock` call.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-action
 */
import { readFileSync } from 'node:fs'

import {
  cardWriteSignature,
  hideInjectedUserMessage,
  htmlActRequest,
  htmlActKindOf,
  htmlActSlotOf,
  htmlActionInChapter,
  injectedRequestLabel,
  scaffoldTurnOf,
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
const problem = { action: 'scaffold-auto', address: 'thm-exr-2', text: '设 f 在 [a,b] 上连续，证明 f 有界。' }
// 2026-12-14 (片 B): a `check` / `walk` action is a pane act now. The 检验
// request below is only reachable through the legacy `simple-exercise` value a
// cached page still sends on a theorem/definition address.
const detail = { action: 'simple-exercise', address: 'thm-thm-1.2', text: '设 f 在 [a,b] 上连续，则 f 有界。' }
const modeName = { same: '同逻辑', steps: '按逻辑', auto: '自动' }
const modeAsk = {
  same: '本次用「同逻辑」拆法：先证更简单或更弱的命题，让原题成为它的推论、随之成立。',
  steps: '本次用「按逻辑」拆法：把解答拆成前后依赖的子目标，一个一个推过去。',
  auto: '本次用「自动」拆法：你在「同逻辑」和「按逻辑」里挑一种最适合这道题的。',
}
const modeDeclare = {
  same: '可见回复只写两行：第一行原样写「拆法：同逻辑」，第二行原样写「已收到你的指令，我来把这道题拆成几步更简单的小题」。不要写子题、题干或证明。',
  steps: '可见回复只写两行：第一行原样写「拆法：按逻辑」，第二行原样写「已收到你的指令，我来把这道题拆成几步更简单的小题」。不要写子题、题干或证明。',
  auto: '可见回复只写两行：第一行写明你挑的拆法：「拆法：自动（本次用同逻辑）」或「拆法：自动（本次用按逻辑）」，第二行原样写「已收到你的指令，我来把这道题拆成几步更简单的小题」。不要写子题、题干或证明。',
}
const ladder = '沿原题自己的同一解题逻辑把它拆成 2–4 个更简单的命题，每个命题给出简短证明或答案；'
  + '顺序由易到难或环环相扣（做完前一个自然能做下一个），最后一步回到原题。'
  + '子题标题只写原题编号与这道小题目名：页面会把标题和题干原样显示，所以不要写「对应原题第几步」这类步骤标注。'
  + '不要在聊天里写子题、题干或证明；完整内容只写进末尾 pdfdesk-card 围栏的 scaffold 字段（围栏内只有一行 JSON）。'
  + 'scaffold.mode 必须照本次实际用的拆法写：同逻辑写 "same"，按逻辑写 "steps"；'
  + '若本次是「自动」，先选定一种再写实际选中的 "same" 或 "steps"，永远不要写 "auto"。'
  + '围栏里的 scaffold 字段必须是 Markdown：'
  + 'scaffold.steps 的 title / statement / proof 里，公式只能用 $…$（行内）或独占一行的 $$…$$，'
  + '不要用 ∑、∫、≤、≃、ₙ、ⁿ 这类 Unicode 裸数学或上下标，也不要写没包在 $…$ 里的 LaTeX 命令；'
  + 'JSON 字符串里的 LaTeX 反斜杠要双写，例如 "$\\\\sum_{n=0}^{\\\\infty}a_nw^n$"。'
const cardShape = address => `请在回复末尾只放一个 pdfdesk-card 围栏；围栏里是一个 JSON 对象，且 address 字段必须原样写 "${address}"，形状：`
  + `{"address":"${address}","scaffold":{"mode":"same","steps":[{"title":"…","statement":"…","proof":"…"}]}}`
  + '（mode 按实际拆法写 same 或 steps，自动模式也一样）。不要调用任何工具，不需要查 schema，直接按这个形状作答。'
const modeRequest = mode => `【来自笔记 · 拆解】\n地址：thm-exr-2\n拆法：${modeName[mode]}\n`
  + `原题：设 f 在 [a,b] 上连续，证明 f 有界。\n需求：${modeAsk[mode]}${ladder}${modeDeclare[mode]}\n${cardShape('thm-exr-2')}`
const scaffoldExpected = modeRequest('auto')
const checkExpected = `【来自笔记 · 检验】\n地址：thm-thm-1.2\n定理/定义：设 f 在 [a,b] 上连续，则 f 有界。\n需求：请出 1–2 道判断或选择题检验对这个定理/定义的理解，给出答案与一句理由。`
ok('the auto 拆解 request is the frozen template behind the marker',
  htmlActRequest(problem) === `\u2063${scaffoldExpected}`
  && htmlActRequest(problem).startsWith('\u2063'), htmlActRequest(problem))
ok('the 拆解 request makes the scaffold fields Markdown+LaTeX, not Unicode maths',
  htmlActRequest(problem).includes('scaffold.steps 的 title / statement / proof 里，公式只能用 $…$')
  && htmlActRequest(problem).includes('不要用 ∑、∫、≤、≃、ₙ、ⁿ 这类 Unicode 裸数学')
  && htmlActRequest(problem).includes('JSON 字符串里的 LaTeX 反斜杠要双写'),
  htmlActRequest(problem).slice(-520))
ok('the 拆解 request asks for two visible declaration lines only, never the steps in chat',
  htmlActRequest(problem).includes('不要在聊天里写子题、题干或证明；完整内容只写进末尾 pdfdesk-card 围栏的 scaffold 字段')
  && htmlActRequest(problem).includes('可见回复只写两行')
  && htmlActRequest(problem).includes('已收到你的指令，我来把这道题拆成几步更简单的小题')
  && !htmlActRequest(problem).includes('然后才是拆解内容'),
  htmlActRequest(problem).slice(-420))
ok('each 拆解 mode is the same template with its own sentence and declaration line',
  ['same', 'steps', 'auto'].every(mode => htmlActRequest({ ...problem, action: `scaffold-${mode}` })
    === `\u2063${modeRequest(mode)}`),
  ['same', 'steps', 'auto'].map(mode => htmlActRequest({ ...problem, action: `scaffold-${mode}` })))
ok('the legacy card value still builds the four-line 检验 request behind the marker',
  htmlActRequest(detail) === `\u2063${checkExpected}`, htmlActRequest(detail))
ok('the three modes and the two families never share one request',
  htmlActRequest(problem) !== htmlActRequest(detail)
  && htmlActRequest({ ...problem, action: 'scaffold-same' })
    !== htmlActRequest({ ...problem, action: 'scaffold-steps' })
  && !htmlActRequest(problem).includes('判断或选择题')
  && !htmlActRequest(problem).includes('具体例子')
  && !htmlActRequest(detail).includes('同一解题逻辑')
  && !htmlActRequest(detail).includes('具体例子'))
ok('the three modes and both legacy values are on the whitelist, the answer buttons are not',
  ['scaffold-same', 'scaffold-steps', 'scaffold-auto', 'scaffold', 'simple-exercise']
    .every(action => BRIDGE_ACT_ACTIONS.includes(action))
  && ['check', 'walk', 'answer-again'].every(action => !BRIDGE_ACT_ACTIONS.includes(action)),
  BRIDGE_ACT_ACTIONS)
ok('the address is normalised through the reader parser',
  htmlActRequest({ ...detail, address: '#addr-thm-thm-1.2' }).includes('\n地址：thm-thm-1.2\n'))
ok('both legacy values fall back to the auto mode, or read their kind off the address',
  htmlActRequest({ ...problem, action: 'scaffold' }) === htmlActRequest(problem)
  && htmlActRequest({ ...problem, action: 'simple-exercise' }) === htmlActRequest(problem)
  && htmlActRequest({ action: 'simple-exercise', address: 'thm-thm-1.2', text: detail.text })
    === htmlActRequest(detail))
ok('the two answer buttons build no chat request at all',
  htmlActRequest({ ...detail, action: 'check' }) === ''
  && htmlActRequest({ ...detail, action: 'walk' }) === ''
  && htmlActRequest({ ...detail, action: 'answer-again' }) === '')
ok('another action, a bad address or no text yields nothing',
  htmlActRequest({ ...detail, action: 'other' }) === ''
  && htmlActRequest({ ...detail, address: 'bad address' }) === ''
  && htmlActRequest({ ...detail, text: '  ' }) === ''
  && htmlActRequest(null) === '')
ok('an over-long stem is cut to the bridge ceiling',
  (() => {
    const text = htmlActRequest({ ...problem, text: 'x'.repeat(5000) })
    return text.includes('原题：' + 'x'.repeat(BRIDGE_ACT_TEXT_MAX) + '\n需求：')
  })())

/* --------------------------------------------------------------- slot -- */
ok('every act that is still a chat turn lands in 习题 (no act asks in 答疑 any more)',
  htmlActSlotOf('scaffold-auto', 'thm-exr-2') === 'exercise'
  && htmlActSlotOf('scaffold', 'thm-exr-2') === 'exercise'
  && htmlActSlotOf('simple-exercise', 'thm-exr-2') === 'exercise'
  && htmlActSlotOf('simple-exercise', 'thm-thm-1.2') === 'exercise'
  && htmlActSlotOf('exercise-ask', 'thm-exr-1.1') === 'exercise'
  && htmlActSlotOf('check', 'thm-thm-1.2') === 'exercise'
  && htmlActSlotOf('walk', 'thm-thm-1.2') === 'exercise'
  && htmlActSlotOf('other', 'thm-thm-1.2') === 'exercise')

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
const INJECTED = '【来自笔记 · 检验】\n地址：thm-1.2\n定理/定义：…\n需求：…'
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
// 2026-12-14 (T-110): a 习题 request is the one injected turn the reader wants to
// see, as one short line, so two rounds on different sections are distinguishable.
ok('a 习题 request is painted as one short 解答习题一 line',
  (() => {
    const request = '\u2063【来自笔记 · 习题】\n地址：thm-exr-8\n'
      + '范围：只做「习题一」这一组习题，共 7 题，地址按书上顺序如下：\nthm-exr-1\n'
      + '需求：只做上面这些地址的题…'
    const painted = hideInjectedUserMessage(viewOf([
      user('msg:10', request),
      assistant('msg:11', '已生成'),
    ]), null)
    return painted.messages.length === 2 && painted.messages[0].role === 'user'
      && painted.messages[0].text === '解答习题一'
      && painted.messages[1].key === 'msg:11'
  })())
ok('a chapter-wide 习题 request reads 解答本章习题',
  (() => {
    const request = '\u2063【来自笔记 · 习题】\n地址：thm-exr-8\n需求：请按习题写法把本章习题做成 HTML 产物…'
    const painted = hideInjectedUserMessage(viewOf([user('msg:12', request)]), null)
    return painted.messages.length === 1 && painted.messages[0].text === '解答本章习题'
  })())
// 2026-12-14 (T-110): the exercise product is written by `article_pdf`, not a
// `pdfdesk-card` fence, so the turn must refresh the note page and the chapter's
// products itself or the 习题 card stays 待写 until a manual reload.
ok('an exercise page turn re-reads the note page and the chapter products',
  /if \(target\.kind === 'exercise-product'\) \{[\s\S]{0,600}markNoteWritten\(target\.bookId, target\.code\)[\s\S]{0,300}props\.loadArtifacts\(target\.bookId, target\.code, true\)/u.test(paneText))

/* ---------------------- 2026-12-14 T-111: the 习题 solving request ------- */
// The exercise circle now opens the plugin-side picker, and its submit parks one
// `exercise-solve` act naming the picked problems. That act builds its own
// family: a real first line the reader sees, then the address list and the
// requirement (one `##` per problem, `::: prf` solutions, one trailing
// `pdfdesk-solutions` fence split by address comments).
const solveStem = '卓里奇数分二 第十九章 渐近展开式 习题一 解答'
const solveAct = {
  action: 'exercise-solve', address: 'thm-exr-1', text: '习题一', exercises: 'thm-exr-1,thm-exr-3',
  link: solveStem,
}
const solveText = htmlActRequest(solveAct)
ok('exercise-solve is its own kind, never the 习题产出 family',
  JSON.stringify(htmlActKindOf('exercise-solve', 'thm-exr-1')) === '{"kind":"exercise-solution","mode":""}'
  && JSON.stringify(htmlActKindOf('exercise-ask', 'thm-exr-1')) === '{"kind":"exercise-product","mode":""}',
  htmlActKindOf('exercise-solve', 'thm-exr-1'))
ok('the solving request opens with the sentence the reader reads',
  solveText.startsWith('\u2063帮我解答一下习题一的第 1、3 题\n'), JSON.stringify(solveText.slice(0, 40)))
ok('the solving request quotes the addresses and the short-answer requirement',
  solveText.includes('\n地址：thm-exr-1, thm-exr-3\n要求：只解上面这些题，其它题不要动。对话里只写短答：')
  && solveText.includes('第一行先写「习题一的第 1、3 题已做完：」')
  && solveText.includes('下面每题单独一段、只写一句话，只概括这一题在问什么（不写结论，不写答案要点）')
  && solveText.includes('每题前只写 <!-- 地址：<地址> --> 一行。'),
  JSON.stringify(solveText.slice(-260)))
ok('the fence carries the whole solution and never the frame the Host adds',
  solveText.includes('围栏里每题只放该题解答的 Markdown 本体')
  && solveText.includes('不要 ## 标题、不要 ::: prf、不要题面')
  && solveText.includes('完整解答只放在最后一段 ```pdfdesk-solutions 围栏里'),
  solveText.slice(solveText.indexOf('完整解答只放在最后一段')))
ok('the old full-answer-in-the-bubble requirement is gone',
  !solveText.includes('每题一个 ## 第 N 题，题面不要重写；解答放 ::: prf；')
  && !solveText.includes('最后附一段 ```pdfdesk-solutions 围栏'),
  solveText)
ok('the solving request gives the model the ensured product line as its last line',
  solveText.endsWith(`最后一行（围栏之后）原样写：文件：[${solveStem}.html](<${solveStem}.html>)`)
  && solveText.includes(`文件：[${solveStem}.html](<${solveStem}.html>)`),
  JSON.stringify(solveText.slice(-160)))
ok('a cached solving act without a stem stays without an invented product line',
  !htmlActRequest({ ...solveAct, link: '' }).includes('最后一行（围栏之后）原样写：')
  && !htmlActRequest({ ...solveAct, link: '' }).includes('文件：['),
  htmlActRequest({ ...solveAct, link: '' }).slice(-160))
ok('the solving request never asks for a product or a 拆解',
  !solveText.includes('article_pdf') && !solveText.includes('format:"html"')
  && !solveText.includes('拆法：') && !solveText.includes('五格难度星标'))
ok('the numbers come from the addresses, in the act\'s own order',
  htmlActRequest({ ...solveAct, exercises: 'thm-exr-7,thm-exr-2' })
    .startsWith('\u2063帮我解答一下习题一的第 7、2 题\n')
  && htmlActRequest({ ...solveAct, address: 'ex-a', exercises: 'ex-a,ex-b' })
    .startsWith('\u2063帮我解答一下习题一的第 1、2 题\n'))
ok('a request with no picked list stays one sentence, with no dangling 的 题',
  htmlActRequest({ action: 'exercise-solve', address: 'thm-exr-1', text: '习题一' }).split('\n')[0]
    === '\u2063帮我解答一下习题一'
  && htmlActRequest({ action: 'exercise-solve', address: 'thm-exr-1' }).split('\n')[0]
    === '\u2063帮我解答一下本章习题')
ok('the visible label of a solving request is exactly its first line',
  injectedRequestLabel(solveText) === '帮我解答一下习题一的第 1、3 题'
  && injectedRequestLabel(htmlActRequest({ action: 'exercise-solve', address: 'thm-exr-1' }))
    === '帮我解答一下本章习题')
ok('an old 习题 request keeps its short 解答 label, a 拆解 request stays hidden',
  injectedRequestLabel('\u2063【来自笔记 · 习题】\n地址：thm-exr-8\n需求：请按习题写法…') === '解答本章习题'
  && injectedRequestLabel(`\u2063【来自笔记 · 习题】\n地址：thm-exr-8\n范围：只做「习题一」这一组习题，共 7 题…`) === '解答习题一'
  && injectedRequestLabel('\u2063【来自笔记 · 拆解】\n地址：thm-exr-3\n拆法：自动\n原题：…') === ''
  && injectedRequestLabel('普通消息') === '')
ok('a single selected question says 第 5 题, never 5 题 that could mean five problems',
  (() => {
    const one = htmlActRequest({ action: 'exercise-solve', address: 'thm-exr-5', text: '章首练习', exercises: 'thm-exr-5', group: 'thm-exr-1,thm-exr-2,thm-exr-3,thm-exr-4,thm-exr-5,thm-exr-6' })
    return one.startsWith('\u2063帮我解答一下章首练习的第 5 题\n地址：thm-exr-5\n')
      && one.includes('第一行先写「章首练习的第 5 题已做完：」')
      && !one.includes('章首练习的 5 题')
      && one.includes('这些地址只用于星图元数据，不是本次解题范围；只解「地址」行列出的题。')
      && one.includes('这次元数据要覆盖整组的全部地址：thm-exr-1、thm-exr-2、thm-exr-3、thm-exr-4、thm-exr-5、thm-exr-6。')
  })(),
  htmlActRequest({ action: 'exercise-solve', address: 'thm-exr-5', text: '章首练习', exercises: 'thm-exr-5', group: 'thm-exr-1,thm-exr-2,thm-exr-3,thm-exr-4,thm-exr-5,thm-exr-6' }).slice(0, 500))

/* ------------------------------------------------------- write signature -- */
const block = { type: 'qa', fields: { position: 'p1', stuck: 's', answer: 'a', check: 'c' } }
ok('the same chapter, address and block share one signature',
  cardWriteSignature('book', 'c04', 'thm-1.2', block) === cardWriteSignature('book', 'c04', 'thm-1.2', { ...block }))
ok('a changed block, address or chapter is a new signature',
  cardWriteSignature('book', 'c04', 'thm-1.2', block) !== cardWriteSignature('book', 'c04', 'thm-1.2', { ...block, id: 'b2' })
  && cardWriteSignature('book', 'c04', 'thm-1.2', block) !== cardWriteSignature('book', 'c04', 'thm-1.3', block)
  && cardWriteSignature('book', 'c04', 'thm-1.2', block) !== cardWriteSignature('book', 'c05', 'thm-1.2', block))
const derivation = { type: 'guide-derivation', text: '取 A={1} 把关键步骤走一遍。' }
ok('a guide-derivation block is signed the same chapter|address|JSON way',
  cardWriteSignature('book', 'c04', 'thm-1.2', derivation)
    === cardWriteSignature('book', 'c04', 'thm-1.2', { ...derivation })
  && cardWriteSignature('book', 'c04', 'thm-1.2', derivation)
    !== cardWriteSignature('book', 'c04', 'thm-1.2', block))

/* ------------------------------------------------- 拆解 write body (S4) -- */
const scaffoldCard = {
  address: 'thm-exr-2',
  scaffold: {
    mode: 'same',
    steps: [
      { title: '3.1.1', statement: '先证一个更弱的命题。', proof: '取 M=1。' },
      { title: '3.1.2', statement: '原题是它的推论。', proof: '由 3.1.1 立得。' },
    ],
  },
  blocks: [{ type: 'qa', fields: { position: 'p1', stuck: 's', answer: 'a', check: 'c' } }],
}
const turnTarget = {
  address: 'thm-exr-2', kind: 'scaffold', link: '习题3.1 解答',
  slot: 'exercise', bookId: 'book', code: 'c04',
}
const scaffoldBody = scaffoldTurnOf(turnTarget, scaffoldCard)
ok('a 拆解 turn posts the chapter, the product name and the act address',
  scaffoldBody !== null && scaffoldBody.book === 'book' && scaffoldBody.code === 'c04'
  && scaffoldBody.address === 'thm-exr-2' && scaffoldBody.name === '习题3.1 解答.md', scaffoldBody)
ok('the POST body is exactly the six keys the Host accepts',
  scaffoldBody !== null
  && JSON.stringify(Object.keys(scaffoldBody).sort())
    === JSON.stringify(['address', 'book', 'code', 'mode', 'name', 'steps']), scaffoldBody && Object.keys(scaffoldBody))
ok('mode and steps travel as the fence wrote them',
  scaffoldBody !== null && scaffoldBody.mode === 'same' && scaffoldBody.steps.length === 2
  && scaffoldBody.steps[0].statement === '先证一个更弱的命题。', scaffoldBody && scaffoldBody.steps)
ok('an auto 拆解 never posts "auto": it maps to the chosen real mode or posts nothing',
  (() => {
    const autoCard = { ...scaffoldCard, scaffold: { ...scaffoldCard.scaffold, mode: 'auto' } }
    const auto = scaffoldTurnOf(turnTarget, autoCard, '拆法：自动（本次用按逻辑）\n已收到你的指令。')
    const same = scaffoldTurnOf(turnTarget, autoCard, '拆法：自动（本次用同逻辑）\n已收到你的指令。')
    return auto !== null && auto.mode === 'steps' && auto.name === '习题3.1 解答.md'
      && same !== null && same.mode === 'same'
      && scaffoldTurnOf(turnTarget, autoCard) === null
  })())
ok('the product stem with its own extension is never doubled',
  scaffoldTurnOf({ ...turnTarget, link: 'x.md' }, scaffoldCard)?.name === 'x.md'
  && scaffoldTurnOf({ ...turnTarget, link: 'x.html' }, scaffoldCard)?.name === 'x.md')
ok('a 检验, 按例子证明 or plain turn posts nothing',
  scaffoldTurnOf({ ...turnTarget, kind: 'check' }, scaffoldCard) === null
  && scaffoldTurnOf({ ...turnTarget, kind: 'walk' }, scaffoldCard) === null
  && scaffoldTurnOf({ ...turnTarget, kind: '' }, scaffoldCard) === null
  && scaffoldTurnOf(null, scaffoldCard) === null)
ok('a 拆解 turn whose answer has no scaffold key posts nothing',
  scaffoldTurnOf(turnTarget, { address: 'thm-exr-2', blocks: [{ type: 'qa' }] }) === null
  && scaffoldTurnOf(turnTarget, null) === null)
ok('a malformed scaffold posts nothing',
  scaffoldTurnOf(turnTarget, { ...scaffoldCard, scaffold: { mode: 'mystery', steps: scaffoldCard.scaffold.steps } }) === null
  && scaffoldTurnOf(turnTarget, { ...scaffoldCard, scaffold: { mode: 'same', steps: [] } }) === null
  && scaffoldTurnOf(turnTarget, { ...scaffoldCard, scaffold: { mode: 'same', steps: [{ proof: 'x' }] } }) === null)
ok('a turn without the page or the address posts nothing',
  scaffoldTurnOf({ ...turnTarget, link: '' }, scaffoldCard) === null
  && scaffoldTurnOf({ ...turnTarget, address: '' }, scaffoldCard) === null)

/* -------------------------------------------------------------- wiring -- */
ok('the pane listens for the page event the page layer dispatches',
  /import \{[^}]*\bHTML_ACTION_EVENT\b[^}]*\} from '\.\.\/\.\.\/shared\/events\.js'/u.test(paneText)
  && /window\.addEventListener\(HTML_ACTION_EVENT, onHtmlAction\)/u.test(paneText)
  && /window\.removeEventListener\(HTML_ACTION_EVENT, onHtmlAction\)/u.test(paneText)
  && HTML_ACTION_EVENT === 'pdfdesk:html-action')
ok('bare Unicode maths stops the scaffold write before the POST and leaves a readable notice',
  paneText.indexOf('const mathIssue = scaffoldMathIssue(scaffoldBody.steps)') > 0
  && paneText.indexOf('const mathIssue = scaffoldMathIssue(scaffoldBody.steps)')
    < paneText.indexOf('void postArtifactScaffold(scaffoldBody)')
  && paneText.includes('这张卡没有写入')
  && paneText.includes("'data-scaffold-notice': 'true'"))
ok('the cross-chapter act is warned about and not handled',
  /console\.warn\(`\[pdfdesk:html-action\] ignored act from/u.test(paneText)
  && paneText.indexOf('htmlActionInChapter(detail, chatChapter)') < paneText.indexOf('beginExerciseTurn(text'))
ok('the click queues the act\'s own slot through the shared act entry',
  /pendingExerciseRequest\.current = \{/u.test(paneText)
  && /const beginExerciseTurn = \(text, options\) => \{/u.test(paneText)
  && /const actSlot = opts\.guard === true/u.test(paneText)
  && /slot: actSlot,/u.test(paneText)
  && /setSlot\(actSlot\)/u.test(paneText))
ok('the act slot is decided by the act kind at the one queue entry, not by the guard hand-off',
  /beginExerciseTurn\(text, \{ address, act: armedAct\.current, slot, kind, link \}\)/u.test(paneText)
  && /const slot = htmlActSlotOf\(act\.action, address\)/u.test(paneText)
  && (() => {
    const queueBlock = paneText.slice(
      paneText.indexOf('const act = peekChatAct(chatChapter.bookId, chatChapter.code)'),
      paneText.indexOf('const spendAct = act =>'),
    )
    return queueBlock.indexOf('htmlActSlotOf(') > 0 && queueBlock.indexOf('moveGuardToExercise') < 0
  })())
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
  /const writeBlock = cardWriteBlockOf\(parsed === null \? null : parsed\.card\)/u.test(paneText)
  && /if \(writtenCards\.current\.has\(signature\)\) return/u.test(paneText)
  && /addNotebookBlock\(target\.bookId, target\.code, address, writeBlock\.block\)/u.test(paneText)
  && /writtenCards\.current\.delete\(signature\)/u.test(paneText))
ok('both writable block types reach the notebook (the card insert and the settled turn share the reader)',
  /const writeBlock = cardWriteBlockOf\(cardForWrite\)/u.test(paneText)
  && /const writeBlock = cardWriteBlockOf\(parsed === null \? null : parsed\.card\)/u.test(paneText))
ok('the automatic write only takes the act address and only a settled turn',
  /address !== target\.address/u.test(paneText)
  && /if \(running === true \|\| sending === true \|\| view\.streaming === true\) return/u.test(paneText)
  && /lastAnswerKey === target\.baselineKey/u.test(paneText))
ok('the page a turn came from is carried with the address, not guessed later',
  /const link = typeof act\.link === 'string' \? act\.link : ''/u.test(paneText)
  && /beginExerciseTurn\(text, \{ address, act: armedAct\.current, slot, kind, link \}\)/u.test(paneText)
  && /link: pending\.link,/u.test(paneText)
  && /link: typeof opts\.link === 'string' \? opts\.link : '',/u.test(paneText))
ok('the act family rides the turn instead of being re-derived from the answer',
  /const kind = htmlActKindOf\(act\.action, address\)\.kind/u.test(paneText)
  && /beginExerciseTurn\(text, \{ address, act: armedAct\.current, slot, kind, link \}\)/u.test(paneText)
  && /kind: typeof opts\.kind === 'string' \? opts\.kind : '',/u.test(paneText)
  && /kind: pending\.kind,/u.test(paneText))
ok('a guard hand-off names no page act, so it can never post a scaffold',
  /pendingSendRef\.current = \{ key: chatKey, slot: exerciseSlot, text \}/u.test(paneText))
ok('the settled turn posts the scaffold beside the notebook write',
  /const scaffoldBody = scaffoldTurnOf\(target, parsed === null \? null : parsed\.card, parsed === null \? '' : parsed\.textWithoutFence\)/u.test(paneText)
  && /void postArtifactScaffold\(scaffoldBody\)/u.test(paneText)
  && paneText.indexOf('void postArtifactScaffold(scaffoldBody)')
    < paneText.indexOf('const writeBlock = cardWriteBlockOf(parsed === null ? null : parsed.card)'))
ok('one turn posts at most once (the recorded act is consumed first)',
  paneText.indexOf('setAutoCard(null)')
  < paneText.indexOf('const scaffoldBody = scaffoldTurnOf('))
ok('an answer-write target survives a ChatPane unmount and is adopted by the same session on remount',
  /const pendingAnswerWrites = new Map\(\)/u.test(paneText)
  && /const setAutoCard = next => \{/u.test(paneText)
  && /session: effectiveId,/u.test(paneText)
  && /const savedWrite = pendingAnswerWrites\.get\(effectiveId\)/u.test(paneText)
  && /autoCard\.current = savedWrite === undefined \? null : savedWrite/u.test(paneText), true)
ok('a failed scaffold write is logged and never shown in the chat',
  /warn\(`the scaffold write failed: \$\{errorTextOf\(reason\)\}`\)/u.test(paneText)
  && !/the scaffold write failed[\s\S]{0,200}setSendError/u.test(paneText))
ok('a written scaffold only asks the reader to re-read the produced page',
  /if \(typeof props\.onArtifactWritten === 'function'\) props\.onArtifactWritten\(\)/u.test(paneText)
  && !/onArtifactWritten[\s\S]{0,120}(openTab|dispatchWorkspace)/u.test(paneText))
ok('only a write to the chapter these panes show asks for a re-read',
  /if \(scaffoldBody\.book !== props\.bookId \|\| scaffoldBody\.code !== props\.code\) return/u.test(paneText))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT ACTION FAILED (${failures})`)
  process.exit(1)
}
console.log('chat action ok')
