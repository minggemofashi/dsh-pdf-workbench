/**
 * S1 / S1b: the two kinds of page action, decided by the address, and the
 * requests they inject (boss 2026-12-13).
 *
 *   node test/html-act-kinds.test.mjs
 *
 * The first button shipped one `simple-exercise` action with one injected
 * "set me 1–2 simple questions" request. That is wrong for an exercise section:
 * there the reader wants the original problem broken into easier steps along
 * the same solution logic, and on a theorem/definition card the useful check is
 * a true-false or choice question. The renderer now writes the kind into the
 * action itself, from the address alone (no card kind, no document type), and
 * the chat turns each kind into its own request.
 *
 * S1b splits the 拆解 button into the three modes the user cannot be asked to
 * choose between beforehand — same solution logic / step by step / auto — and
 * makes every answer declare the mode it used on its first line.
 *
 * N1b added a third note act, `walk` (按例子的证明). 2026-12-14 (片 B) moves
 * both note-page answer buttons — `walk` and `check` — out of the chat: the
 * bridge still accepts them, but they are pane actions now and build no
 * request. Only 拆解 (and the legacy `simple-exercise` value a cached page
 * sends) still becomes a chat turn.
 *
 * Pinned here, without a browser:
 *
 *   1. the Host markup: `thm-exr-…` → the three 拆解 buttons (action, long
 *      title, short visible name), a note 条目's skeleton row → the pair
 *      `walk` + `check` (按例子的证明 / 生成习题, full label as both the text
 *      and the title), a stmt box of an unaddressed section and a proof render
 *      no button, a page without the bridge and the print page render neither;
 *   2. the client whitelist: the three modes, both older values (`scaffold` from
 *      the previous single button, `simple-exercise` from the first one of all),
 *      and the two answer buttons (`check` / `walk`) as pane acts — accepted,
 *      never a chat turn;
 *   3. `htmlActRequest`: three different 拆解 requests, each naming its mode and
 *      asking for the declaration first line, all keeping the shared ladder
 *      rules; the legacy values fall back to `auto`, or to the 检验 family when
 *      their address is a theorem/definition card; `check` and `walk` build
 *      nothing.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/html-act-kinds
 */
import { readFileSync } from 'node:fs'

import { printPageHtml } from '../src/host/print.js'
import { renderMarkdownHtml } from '../src/host/html-render.js'
import {
  BRIDGE_ACT_ACTIONS,
  BRIDGE_ACT_TYPE,
  isBridgePaneAct,
  readActMessage,
  registerAddressFrame,
  resetAddressFrames,
} from '../src/client/features/workspace/address-bridge.js'
import { htmlActKindOf, htmlActRequest } from '../src/client/features/chat/pane.js'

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

/** Body between `<article>` and `</article>`. */
function article(html) {
  const start = html.indexOf('<article class="pdfdesk-doc">')
  const end = html.indexOf('</article>')
  if (start < 0 || end < 0) return ''
  return html.slice(start + '<article class="pdfdesk-doc">'.length, end)
}

/* ------------------------------- the Host markup: address decides ------ */
// The exercise page: one addressed section (sidecar address `thm-exr-3`), the
// problem box under it, its proof, and a later section the sidecar did not name.
const exerciseSource = [
  '# 习题',
  '',
  '## 3. 中值定理',
  '',
  '::: stmt',
  '设 $f$ 在 $[a,b]$ 上连续。证明 $f$ 有界。',
  ':::',
  '',
  '::: prf',
  '取 $M=\\max f$，则 $|f|\\le M$。',
  ':::',
  '',
  '## 4. 无地址的题',
  '',
  '::: stmt',
  '求 $y$。',
  ':::',
].join('\n')
const exerciseHtml = await renderMarkdownHtml(exerciseSource, {
  title: '题节',
  headingAnchors: [{ headingIndex: 0, address: 'thm-exr-3' }],
  bridge: true,
})
const exerciseBody = article(exerciseHtml)
const exerciseGroup = /<span class="pdfdesk-act-group">([\s\S]*?)<\/span>/u.exec(exerciseBody)
const exerciseButtons = [...(exerciseGroup === null ? '' : exerciseGroup[1])
  .matchAll(/<button type="button" class="pdfdesk-act"([^>]*)>([^<]*)<\/button>/gu)]
  .map(match => ({ attrs: match[1], text: match[2] }))
ok('an exercise page renders the three 拆解 buttons in one group (the addressed stmt box)',
  exerciseButtons.length === 4 && (exerciseBody.match(/class="pdfdesk-act"/gu) ?? []).length === 4,
  exerciseButtons)
const exerciseModes = [
  ['scaffold-same', '同逻辑', '拆解（同逻辑）：先证更简单的命题'],
  ['scaffold-steps', '按逻辑', '拆解（按逻辑）：分步拆成子目标'],
  ['scaffold-auto', '自动', '拆解（自动）：让我挑一种'],
]
ok('the three buttons carry the three 拆解 actions, a short visible name and the long title',
  exerciseModes.every(([action, label, title], index) => {
    const button = exerciseButtons[index]
    return button !== undefined
      && button.attrs.includes(`data-pdfdesk-action="${action}"`)
      && button.attrs.includes('data-pdfdesk-address="thm-exr-3"')
      && button.attrs.includes(`title="${title}"`)
      && button.attrs.includes(`aria-label="${title}"`)
      && button.text === label
  }),
  exerciseButtons)
ok('the three buttons are text controls, not the note card icon',
  exerciseGroup !== null && !exerciseGroup[1].includes('<svg')
  && exerciseButtons.every(button => button.text !== ''))
// N3: the same row ends with the way into this address's notes.
ok('the row ends with 在笔记中查看 for the section address',
  exerciseButtons[3] !== undefined
  && exerciseButtons[3].attrs.includes('data-pdfdesk-action="open-note"')
  && exerciseButtons[3].attrs.includes('data-pdfdesk-address="thm-exr-3"')
  && exerciseButtons[3].attrs.includes('title="在笔记中查看"')
  && exerciseButtons[3].text === '看笔记',
  exerciseButtons[3])
const secondSection = exerciseBody.slice(exerciseBody.indexOf('<h2 id="4-无地址的题"'))
ok('a stmt box whose section the sidecar did not address gets no button',
  secondSection.includes('pdfdesk-box-stmt') && !secondSection.includes('pdfdesk-act'), secondSection)
const proofAt = exerciseBody.indexOf('pdfdesk-box-proof')
const proofSegment = proofAt < 0 ? '' : exerciseBody.slice(proofAt, exerciseBody.indexOf('<h2', proofAt))
ok('a proof block keeps the plain box and gets no button',
  proofAt >= 0 && proofSegment.includes('pdfdesk-box-proof') && !proofSegment.includes('pdfdesk-act'),
  proofSegment)

// The note page: an addressed theorem, an addressed definition, an addressed
// proof (which must stay plain) and a folded addressed example.
const noteSource = [
  '# 笔记',
  '',
  '> [!定理] 定理 1.1',
  '> 定理内容。',
  '',
  '> [!定义] 定义 1.2',
  '> 定义内容。',
  '',
  '> [!证明] 定理 1.1',
  '> 证明内容。',
  '',
  '> [!例子]- 例 1.3',
  '> 例子内容。',
].join('\n')
const noteCallouts = [
  { address: 'thm-thm-1.1', anchorId: true },
  { address: 'thm-def-1.2', anchorId: true },
  { address: 'thm-thm-1.1', anchorId: false },
  { address: 'thm-eg-1.3', anchorId: true },
]
const noteHtml = await renderMarkdownHtml(noteSource, { title: '笔记', callouts: noteCallouts, bridge: true })
const noteBody = article(noteHtml)
const noteButtons = [...noteBody.matchAll(/<button type="button" class="pdfdesk-act"([^>]*)>([\s\S]*?)<\/button>/gu)]
  .map(match => ({ attrs: match[1], html: match[2] }))
// Theorem and example entries offer both actions; a definition has no proof to
// walk by example, so it keeps only 生成习题. The proof card between them
// carries its address but no row.
const noteEntries = [
  { address: 'thm-thm-1.1', actions: ['walk', 'check'] },
  { address: 'thm-def-1.2', actions: ['check'] },
  { address: 'thm-eg-1.3', actions: ['walk', 'check'] },
]
const expectedNoteButtons = noteEntries.flatMap(entry => entry.actions.map(action => ({ address: entry.address, action })))
// 2026-12-13: the pair is drawn as 15px circle icons; `title`/`aria-label` keep
// the whole action, so the act never depends on a picture being understood.
ok('addressed theorem/example rows carry both actions and a definition only 生成习题, all as 15px circles',
  noteButtons.length === expectedNoteButtons.length
  && noteButtons.every((button, index) => {
    const { action, address } = expectedNoteButtons[index]
    const label = action === 'walk' ? '按例子的证明' : '生成习题'
    return button.attrs.includes(`data-pdfdesk-action="${action}"`)
      && button.attrs.includes(`data-pdfdesk-address="${address}"`)
      && button.attrs.includes(`title="${label}"`)
      && button.attrs.includes(`aria-label="${label}"`)
      && button.html.startsWith('<svg width="15" height="15"')
      && button.html.includes('stroke="currentColor"')
      && !button.html.includes('<img')
  }),
  noteButtons)
const noteGroups = [...noteBody.matchAll(/<span class="pdfdesk-act-group">([\s\S]*?)<\/span>/gu)]
  .map(match => match[1])
ok('each entry row groups exactly its own circles, and a definition has no 按例子的证明, never a 拆解 action',
  noteGroups.length === noteEntries.length
  && noteGroups.every((group, index) => {
    const wanted = noteEntries[index].actions
    return (group.match(/class="pdfdesk-act"/gu) ?? []).length === wanted.length
      && wanted.every(action => group.includes(`data-pdfdesk-action="${action}"`))
      && (wanted.includes('walk') === group.includes('data-pdfdesk-action="walk"'))
      && !group.includes('scaffold')
      && (group.match(/<svg width="15" height="15"/gu) ?? []).length === wanted.length
      && !group.includes('<img')
  }),
  noteGroups)
ok('a definition card has no 按例子的证明 button while a theorem card keeps it',
  !noteButtons.some(button => button.attrs.includes('data-pdfdesk-address="thm-def-1.2"')
    && button.attrs.includes('data-pdfdesk-action="walk"'))
  && noteButtons.some(button => button.attrs.includes('data-pdfdesk-address="thm-def-1.2"')
    && button.attrs.includes('data-pdfdesk-action="check"'))
  && noteButtons.some(button => button.attrs.includes('data-pdfdesk-address="thm-thm-1.1"')
    && button.attrs.includes('data-pdfdesk-action="walk"')))
const noteProofAt = noteBody.indexOf('pdfdesk-co--proof')
const noteExampleAt = noteBody.indexOf('pdfdesk-co--example')
const noteProofCard = noteProofAt < 0 || noteExampleAt <= noteProofAt
  ? ''
  : noteBody.slice(noteProofAt, noteExampleAt)
ok('a proof card keeps its address but gets no button',
  noteProofCard.includes('data-pdfdesk-address="thm-thm-1.1"')
  && !noteProofCard.includes('pdfdesk-act'),
  noteProofCard)

const printHtml = await printPageHtml('打印', exerciseSource, {})
ok('the print page renders no action button and no act protocol',
  !article(printHtml).includes('pdfdesk-act') && !printHtml.includes('pdfdesk:act'))
const noBridgeHtml = await renderMarkdownHtml(exerciseSource, {
  title: '无桥',
  headingAnchors: [{ headingIndex: 0, address: 'thm-exr-3' }],
})
ok('a page that ships no bridge renders no button either',
  !article(noBridgeHtml).includes('pdfdesk-act') && !noBridgeHtml.includes('pdfdesk:act'))
ok('the bridge itself is unchanged: one act message type, no new page contract',
  exerciseHtml.includes(`'${BRIDGE_ACT_TYPE}'`) && noteHtml.includes(`'${BRIDGE_ACT_TYPE}'`))

const rendererText = readFileSync(new URL('../src/host/html-render.js', import.meta.url), 'utf8')
ok('the renderer writes no legacy action value any more',
  !rendererText.includes('simple-exercise'), rendererText.includes('simple-exercise'))

/* --------------------------- the client: every kind, legacy compatible -- */
const frame = { postMessage() {} }
const off = registerAddressFrame(frame, { kind: 'html', bookId: 'book', code: 'c06' })
const actEvent = (action, address) => ({
  source: frame,
  data: { type: BRIDGE_ACT_TYPE, action, address, text: '题干' },
})
ok('the chat whitelist carries the three modes, both legacy values and the 习题产物 button, no answer button',
  JSON.stringify(BRIDGE_ACT_ACTIONS) === JSON.stringify([
    'scaffold-same', 'scaffold-steps', 'scaffold-auto', 'scaffold', 'simple-exercise', 'exercise-ask',
  ])
  && Object.isFrozen(BRIDGE_ACT_ACTIONS),
  BRIDGE_ACT_ACTIONS)
ok('each of the three 拆解 acts is accepted as it was sent',
  exerciseModes.every(([action]) => readActMessage(actEvent(action, 'thm-exr-3'), frame)?.action === action))
ok('the previous single 拆解 value is still accepted',
  readActMessage(actEvent('scaffold', 'thm-exr-3'), frame)?.action === 'scaffold')
ok('a check act is accepted as a pane act, never a chat turn',
  readActMessage(actEvent('check', 'thm-def-1.2'), frame)?.action === 'check'
  && isBridgePaneAct('check') === true && BRIDGE_ACT_ACTIONS.includes('check') === false)
ok('a walk act is accepted as a pane act, never a chat turn',
  readActMessage(actEvent('walk', 'thm-thm-1.1'), frame)?.action === 'walk'
  && isBridgePaneAct('walk') === true && BRIDGE_ACT_ACTIONS.includes('walk') === false)
ok('a cached page\'s legacy act is still accepted',
  readActMessage(actEvent('simple-exercise', 'thm-exr-3'), frame)?.action === 'simple-exercise')
ok('an action outside the whitelist is still refused',
  readActMessage(actEvent('make-harder', 'thm-exr-3'), frame) === null)
off()
resetAddressFrames()

/* ----------------------------- the requests: one per kind and mode ------- */
const stem = '设 f 在 [a,b] 上连续。证明 f 有界。'
const same = htmlActRequest({ action: 'scaffold-same', address: 'thm-exr-3', text: stem })
const steps = htmlActRequest({ action: 'scaffold-steps', address: 'thm-exr-3', text: stem })
const auto = htmlActRequest({ action: 'scaffold-auto', address: 'thm-exr-3', text: stem })
// 2026-12-14 (片 B): the 检验 family is only reachable through the legacy
// `simple-exercise` value a cached page still sends on a card address. The
// `check` / `walk` actions themselves are pane acts and build no request.
const checkStem = '若 f 在 [a,b] 上连续，则 f 有界。'
const check = htmlActRequest({ action: 'simple-exercise', address: 'thm-def-1.2', text: checkStem })
const scaffolds = { 'scaffold-same': same, 'scaffold-steps': steps, 'scaffold-auto': auto }
ok('the three 拆解 modes inject three different requests, none empty',
  new Set([same, steps, auto]).size === 3 && [same, steps, auto].every(text => text !== ''),
  Object.fromEntries(Object.entries(scaffolds).map(([action, text]) => [action, text.length])))
ok('each request names its own mode on the 拆法 line after the address',
  same.startsWith('\u2063【来自笔记 · 拆解】\n地址：thm-exr-3\n拆法：同逻辑\n原题：')
  && steps.startsWith('\u2063【来自笔记 · 拆解】\n地址：thm-exr-3\n拆法：按逻辑\n原题：')
  && auto.startsWith('\u2063【来自笔记 · 拆解】\n地址：thm-exr-3\n拆法：自动\n原题：'),
  [same.slice(0, 46), steps.slice(0, 46), auto.slice(0, 46)])
ok('each request asks for the mode declaration as the answer\'s first line',
  same.includes('第一行原样写「拆法：同逻辑」')
  && steps.includes('第一行原样写「拆法：按逻辑」')
  && auto.includes('「拆法：自动（本次用同逻辑）」')
  && auto.includes('「拆法：自动（本次用按逻辑）」'),
  [same.slice(-80), steps.slice(-80), auto.slice(-80)])
ok('each mode says how it takes the problem apart, and only one way each',
  same.includes('先证更简单或更弱的命题') && !same.includes('前后依赖的子目标')
  && steps.includes('前后依赖的子目标') && !steps.includes('先证更简单或更弱的命题')
  && auto.includes('挑一种最适合这道题的'),
  { same: same.includes('先证更简单或更弱的命题'), steps: steps.includes('前后依赖的子目标') })
ok('all three keep the shared ladder rules',
  [same, steps, auto].every(text => text.includes('同一解题逻辑')
    && text.includes('2–4 个更简单的命题')
    && text.includes('每个命题给出简短证明或答案')
    && text.includes('由易到难或环环相扣')
    && text.includes('最后一步回到原题')
    && text.includes('不要写「对应原题第几步」')
    && text.includes('pdfdesk-card 围栏')))
ok('the check request asks for a true-false or choice understanding check',
  check.startsWith('\u2063【来自笔记 · 检验】\n地址：thm-def-1.2\n定理/定义：')
  && check.includes('判断或选择题')
  && check.includes('给出答案与一句理由'),
  check)
ok('neither family borrows another\'s instruction',
  !same.includes('判断或选择题') && !steps.includes('判断或选择题') && !auto.includes('判断或选择题')
  && !check.includes('同一解题逻辑') && !check.includes('拆法：')
  && !check.includes('具体例子') && !same.includes('具体例子') && !steps.includes('具体例子')
  && !auto.includes('具体例子'))
ok('the previous single 拆解 value falls back to the auto mode',
  htmlActRequest({ action: 'scaffold', address: 'thm-exr-3', text: stem }) === auto)
ok('the legacy value names an auto 拆解 act on an exercise-section address',
  htmlActRequest({ action: 'simple-exercise', address: 'thm-exr-3', text: stem }) === auto)
ok('an unknown action or an unusable act still yields nothing',
  htmlActRequest({ action: 'make-harder', address: 'thm-exr-3', text: stem }) === ''
  && htmlActRequest({ action: 'check', address: 'thm-def-1.2', text: checkStem }) === ''
  && htmlActRequest({ action: 'walk', address: 'thm-thm-1.1', text: checkStem }) === ''
  && htmlActRequest({ action: 'scaffold-same', address: 'bad address', text: stem }) === ''
  && htmlActRequest({ action: 'scaffold-same', address: 'thm-exr-3', text: '   ' }) === ''
  && htmlActRequest(null) === '')

/* ------------------------- 2026-12-14 片 D: the 习题产物 request ---------- */
// The note page's exercise card carries one more button, `exercise-ask`
// (「去习题会话生成」). It is a chat turn, and it asks for the chapter's whole
// exercise page as an `article_pdf` handout product rather than for a 拆解 or
// a 检验 answer at one address.
const askRequest = htmlActRequest({ action: 'exercise-ask', address: 'thm-exr-1.1', text: '习题一' })
ok('exercise-ask is its own kind and names no mode',
  JSON.stringify(htmlActKindOf('exercise-ask', 'thm-exr-1.1')) === JSON.stringify({ kind: 'exercise-product', mode: '' }),
  htmlActKindOf('exercise-ask', 'thm-exr-1.1'))
ok('the 习题产物 request asks for one handout HTML product, not a 拆解 or a 检验',
  askRequest.startsWith('\u2063【来自笔记 · 习题】\n地址：thm-exr-1.1\n需求：')
  && askRequest.includes('article_pdf')
  && askRequest.includes('format:"html"')
  && askRequest.includes('layout:"handout"')
  && askRequest.includes('五格难度星标')
  && askRequest.includes('习题地址索引')
  && !askRequest.includes('判断或选择题')
  && !askRequest.includes('拆法'),
  askRequest)
ok('the 习题产物 request needs no 题干: an empty text builds the same request',
  htmlActRequest({ action: 'exercise-ask', address: 'thm-exr-1.1', text: '' }) === askRequest
  && htmlActRequest({ action: 'exercise-ask', address: 'thm-exr-1.1' }) === askRequest,
  htmlActRequest({ action: 'exercise-ask', address: 'thm-exr-1.1', text: '' }))
ok('the 习题产物 request still names the pressed address, and a bad one yields nothing',
  askRequest.includes('\n地址：thm-exr-1.1\n')
  && htmlActRequest({ action: 'exercise-ask', address: 'thm-exr-1.2', text: '习题一' })
    !== askRequest
  && htmlActRequest({ action: 'exercise-ask', address: 'bad address', text: '习题一' }) === ''
  && htmlActKindOf('make-harder', 'thm-exr-1.1').kind === '')

/* ------- 2026-12-14: the circle's run, not 「本章习题」 (scope fix) -------- */
// A 习题 card's circle used to ask for the whole chapter; clicking 「习题五」 then
// wrote all 38 problems under one number. The act now carries the row's run (the
// section's exercise addresses, or the problems a linked product covers), and
// the request quotes exactly that list.
const run = ['thm-exr-1-s5.5', 'thm-exr-2-s5.5', 'thm-exr-3-s5.5', 'thm-exr-4-s5.5'].join(',')
const scopedAsk = htmlActRequest({
  action: 'exercise-ask', address: 'thm-exr-1-s5.5', text: '习题五', exercises: run,
})
ok('a scoped 习题 request lists the run and forbids the rest of the chapter',
  scopedAsk.includes('\n范围：只做「习题五」这一组习题，共 4 题')
  && scopedAsk.includes('\nthm-exr-1-s5.5\nthm-exr-2-s5.5\nthm-exr-3-s5.5\nthm-exr-4-s5.5\n')
  && scopedAsk.includes('本章其它节一题都不要做')
  && scopedAsk.includes('addresses 就按上面这个顺序逐条传')
  && scopedAsk.includes('习题号用「习题五」')
  && scopedAsk.includes('format:"html"')
  && scopedAsk.includes('layout:"handout"')
  && !scopedAsk.includes('请按习题写法把本章习题做成'),
  scopedAsk)
ok('a scoped 习题 request is not the chapter-wide one', scopedAsk !== askRequest
  && askRequest.includes('请按习题写法把本章习题做成'), askRequest.slice(0, 200))
ok('an empty, bad or over-long run falls back to the chapter-wide request',
  htmlActRequest({ action: 'exercise-ask', address: 'thm-exr-1.1', text: '习题一', exercises: '' }) === askRequest
  && htmlActRequest({ action: 'exercise-ask', address: 'thm-exr-1.1', text: '习题一', exercises: 'bad address' }) === askRequest
  && htmlActRequest({
    action: 'exercise-ask',
    address: 'thm-exr-1.1',
    text: '习题一',
    exercises: Array.from({ length: 61 }, (_, index) => `thm-exr-${index}`).join(','),
  }).includes('只做「习题一」这一组'))
ok('the run is de-duplicated and a bad entry never reaches the request',
  (() => {
    const text = htmlActRequest({
      action: 'exercise-ask', address: 'thm-exr-1.1', text: '习题一',
      exercises: 'thm-exr-1.1,thm-exr-1.1,bad address,thm-exr-1.2',
    })
    return text.includes('共 2 题') && text.includes('\nthm-exr-1.1\nthm-exr-1.2\n')
  })())

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`HTML ACT KINDS FAILED (${failures})`)
  process.exit(1)
}
console.log('html act kinds ok')
