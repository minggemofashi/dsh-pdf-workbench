/**
 * S1: the two kinds of page action, decided by the address, and the requests
 * they inject (boss 2026-12-13).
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
 * Pinned here, without a browser:
 *
 *   1. the Host markup: `thm-exr-…` → `scaffold`, every other addressed card →
 *      `check`, a proof renders no button, a page without the bridge and the
 *      print page render neither;
 *   2. the client whitelist: both kinds accepted, the legacy `simple-exercise`
 *      still accepted so a cached page keeps working;
 *   3. `htmlActRequest`: two different texts, each carrying its own
 *      requirements, and the legacy value reading its kind off the address.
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
  readActMessage,
  registerAddressFrame,
  resetAddressFrames,
} from '../src/client/features/workspace/address-bridge.js'
import { htmlActRequest } from '../src/client/features/chat/pane.js'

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
const exerciseButtons = exerciseBody.match(/class="pdfdesk-act"/gu) ?? []
ok('an exercise page renders exactly one action button (the addressed stmt box)',
  exerciseButtons.length === 1, exerciseButtons.length)
const exerciseButton = /<button type="button" class="pdfdesk-act"[^>]*>/u.exec(exerciseBody)
ok('the exercise button is a 拆解 act on its own section address',
  exerciseButton !== null
  && exerciseButton[0].includes('data-pdfdesk-action="scaffold"')
  && exerciseButton[0].includes('data-pdfdesk-address="thm-exr-3"')
  && exerciseButton[0].includes('title="拆解这道题"')
  && exerciseButton[0].includes('aria-label="拆解这道题"'),
  exerciseButton === null ? 'no button' : exerciseButton[0])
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
const noteButtons = [...noteBody.matchAll(/<button type="button" class="pdfdesk-act"([^>]*)>/gu)]
  .map(match => match[1])
ok('every addressed theorem-family card gets one 检验 button',
  noteButtons.length === 3
  && noteButtons.every(attrs => attrs.includes('data-pdfdesk-action="check"')
    && attrs.includes('title="检验理解"')
    && attrs.includes('aria-label="检验理解"')),
  noteButtons)
ok('a definition card is a check exactly like a theorem card (no per-kind split)',
  noteButtons.some(attrs => attrs.includes('data-pdfdesk-address="thm-def-1.2"'))
  && noteButtons.some(attrs => attrs.includes('data-pdfdesk-address="thm-thm-1.1"')))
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

/* --------------------------- the client: both kinds, legacy compatible -- */
const frame = { postMessage() {} }
const off = registerAddressFrame(frame, { kind: 'html', bookId: 'book', code: 'c06' })
const actEvent = (action, address) => ({
  source: frame,
  data: { type: BRIDGE_ACT_TYPE, action, address, text: '题干' },
})
ok('the whitelist carries both kinds and keeps the legacy value',
  JSON.stringify(BRIDGE_ACT_ACTIONS) === JSON.stringify(['scaffold', 'check', 'simple-exercise'])
  && Object.isFrozen(BRIDGE_ACT_ACTIONS),
  BRIDGE_ACT_ACTIONS)
ok('a scaffold act is accepted',
  readActMessage(actEvent('scaffold', 'thm-exr-3'), frame)?.action === 'scaffold')
ok('a check act is accepted',
  readActMessage(actEvent('check', 'thm-def-1.2'), frame)?.action === 'check')
ok('a cached page\'s legacy act is still accepted',
  readActMessage(actEvent('simple-exercise', 'thm-exr-3'), frame)?.action === 'simple-exercise')
ok('an action outside the three is still refused',
  readActMessage(actEvent('make-harder', 'thm-exr-3'), frame) === null)
off()
resetAddressFrames()

/* ----------------------------- the requests: one per kind --------------- */
const stem = '设 f 在 [a,b] 上连续。证明 f 有界。'
const scaffold = htmlActRequest({ action: 'scaffold', address: 'thm-exr-3', text: stem })
const check = htmlActRequest({ action: 'check', address: 'thm-def-1.2', text: '若 f 在 [a,b] 上连续，则 f 有界。' })
ok('the two kinds inject two different requests', scaffold !== check && scaffold !== '' && check !== '')
ok('the scaffold request asks for the same-solution-logic ladder',
  scaffold.startsWith('\u2063【来自笔记 · 拆解】\n地址：thm-exr-3\n原题：')
  && scaffold.includes('同一解题逻辑')
  && scaffold.includes('2–4 个更简单的命题')
  && scaffold.includes('每个命题给出简短证明或答案')
  && scaffold.includes('由易到难或环环相扣')
  && scaffold.includes('最后一步回到原题')
  && scaffold.includes('对应原题的哪一步'),
  scaffold)
ok('the check request asks for a true-false or choice understanding check',
  check.startsWith('\u2063【来自笔记 · 检验】\n地址：thm-def-1.2\n定理/定义：')
  && check.includes('判断或选择题')
  && check.includes('给出答案与一句理由'),
  check)
ok('neither request borrows the other kind\'s instruction',
  !scaffold.includes('判断或选择题') && !check.includes('同一解题逻辑'))
ok('the legacy value names a 拆解 act on an exercise-section address',
  htmlActRequest({ action: 'simple-exercise', address: 'thm-exr-3', text: stem }) === scaffold)
ok('the legacy value names a 检验 act on a theorem/definition address',
  htmlActRequest({
    action: 'simple-exercise',
    address: 'thm-def-1.2',
    text: '若 f 在 [a,b] 上连续，则 f 有界。',
  }) === check)
ok('an unknown action or an unusable act still yields nothing',
  htmlActRequest({ action: 'make-harder', address: 'thm-exr-3', text: stem }) === ''
  && htmlActRequest({ action: 'scaffold', address: 'bad address', text: stem }) === ''
  && htmlActRequest({ action: 'scaffold', address: 'thm-exr-3', text: '   ' }) === ''
  && htmlActRequest(null) === '')

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`HTML ACT KINDS FAILED (${failures})`)
  process.exit(1)
}
console.log('html act kinds ok')
