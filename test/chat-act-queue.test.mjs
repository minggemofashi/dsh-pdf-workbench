/**
 * B7: the 给简单题 act queue, and the wiring that makes the click land.
 *
 *   node test/chat-act-queue.test.mjs
 *
 * The bug this file guards (boss 2026-12-13): the exercise page's 给简单题
 * button rendered, was clickable, and did nothing. The chain was fine up to the
 * page layer (`pdfdesk:act` → iframe → `dispatchHtmlAction` → window event);
 * the chat pane's listener only exists while its own tab is the lit tab of its
 * half, so a chapter with no chat opened — or with the chat open but another
 * tab lit — had no receiver at all, and the click vanished without a word.
 *
 * The fix has three parts, pinned here without a browser:
 *
 *   1. the queue: park the act per chapter before announcing it, so it survives
 *      until a pane can send it; the same click never becomes two turns;
 *   2. the page layer: every act is parked first, then this chapter's chat is
 *      opened or lit (the split is the only layout that draws it);
 *   3. the chat pane: the announcement only wakes the queue effect, the act is
 *      armed into the one 习题 entry as soon as the pane exists, waits there
 *      through the prefix gate / session create, and is spent when that one
 *      controlled send settles — no timers, no dropping an early click.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-act-queue
 */
import { readFileSync } from 'node:fs'

import {
  chatActKey,
  chatActSignature,
  clearChatActs,
  clearChatFoci,
  dropChatAct,
  peekChatAct,
  peekChatFocus,
  queueChatAct,
  requestChatFocus,
  takeChatAct,
  takeChatFocus,
} from '../src/client/features/chat/act-queue.js'
import { htmlActRequest } from '../src/client/features/chat/pane.js'
import { stripCardFence } from '../src/client/features/chat/card.js'
import { canonicalSolutionTargets, extractSolutionsFence, solutionsAddressesOf } from '../src/client/features/chat/solutions.js'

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
const readerText = readFileSync(new URL('../src/client/app/panes/reader.js', import.meta.url), 'utf8')
const queueText = readFileSync(new URL('../src/client/features/chat/act-queue.js', import.meta.url), 'utf8')
const localeText = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')

/** One act as the page layer hands it up. */
function act(patch) {
  return {
    action: 'simple-exercise',
    address: 'thm-1.2',
    text: '设 f 在 [a,b] 上连续，证明 f 有界。',
    bookId: 'book',
    code: 'c04',
    ...patch,
  }
}

/* -------------------------------------------------------------- the key -- */
clearChatActs()
ok('the chapter key folds both halves (the catalog writes codes both ways)',
  chatActKey('book', 'C04') === chatActKey('BOOK', 'c04') && chatActKey('book', 'c04') === 'book|c04',
  chatActKey('BOOK', 'c04'))
ok('a key needs both halves', chatActKey('', 'c04') === '' && chatActKey('book', '') === ''
  && chatActKey(null, undefined) === '' && chatActKey(7, 'c04') === '')

/* --------------------------------------------------------------- queue -- */
clearChatActs()
const first = queueChatAct(act())
ok('one act is parked with an id and its chapter',
  first !== null && first.id === 1 && first.action === 'simple-exercise'
  && first.address === 'thm-1.2' && first.bookId === 'book' && first.code === 'c04',
  first)
ok('a parked act is readable without being spent',
  peekChatAct('book', 'c04') === first && peekChatAct('BOOK', 'C04') === first)
ok('a chapter with no act reads null', peekChatAct('book', 'c05') === null && peekChatAct('', '') === null)
ok('an act without a chapter or an action is refused, not parked',
  queueChatAct({ action: 'simple-exercise', text: 'x' }) === null
  && queueChatAct({ text: 'x', bookId: 'book', code: 'c04' }) === null
  && queueChatAct(null) === null
  && peekChatAct('book', 'c04') === first)

const sameClick = queueChatAct(act())
ok('the same click again keeps the waiting act (one click is one turn)',
  sameClick === first && peekChatAct('book', 'c04').id === 1, sameClick)
const otherAddress = queueChatAct(act({ address: 'thm-1.3' }))
ok('another address is a new act that replaces the waiting one',
  otherAddress.id === 2 && peekChatAct('book', 'c04') === otherAddress, otherAddress)
ok('a signature is the action, the address and the text',
  chatActSignature(act()) === chatActSignature(act({ bookId: 'another', code: 'c09' }))
  && chatActSignature(act()) !== chatActSignature(act({ text: '别的题干' })))

const second = queueChatAct(act({ bookId: 'book', code: 'c05' }))
ok('chapters never share an act',
  second !== null && peekChatAct('book', 'c05') === second && peekChatAct('book', 'c04').id === 2)

/* ------------------------------------------------- the parked act is usable -- */
clearChatActs()
const parkedAct = queueChatAct(act())
// The queue keeps the legacy action value a cached page sends; the request is
// the one its address names (a `thm-…` card is a check, a `thm-exr-…` section a
// scaffold), so this also pins the compatibility path.
const expected = '\u2063【来自笔记 · 检验】\n地址：thm-1.2\n定理/定义：设 f 在 [a,b] 上连续，证明 f 有界。\n需求：请出 1–2 道判断或选择题检验对这个定理/定义的理解，给出答案与一句理由。'
ok('the parked act is exactly what the chat turns into its request',
  htmlActRequest(parkedAct) === expected, htmlActRequest(parkedAct))
ok('the act survives the take unchanged (no field is renamed on the way)',
  htmlActRequest(takeChatAct('book', 'c04')) === expected
  && peekChatAct('book', 'c04') === null)

/* ------------------------------- 2026-12-14 T-111: the picker's act ---- */
// The exercise circle opens the plugin-side picker; its submit parks one
// `exercise-solve` act carrying the picked problems. The queue is the only place
// that list waits before a pane can send it, so it must survive the park, and a
// different selection of the same group must be a different act.
clearChatActs()
const pickedStem = '卓里奇数分二 第十九章 渐近展开式 习题一 解答'
const pickedAct = queueChatAct({
  action: 'exercise-solve',
  address: 'thm-exr-1',
  text: '习题一',
  exercises: 'thm-exr-1,thm-exr-3',
  link: pickedStem,
  bookId: 'book',
  code: 'c04',
})
ok('the picker\'s act keeps the problems it picked and the product stem',
  pickedAct !== null && pickedAct.action === 'exercise-solve'
  && pickedAct.exercises === 'thm-exr-1,thm-exr-3'
  && pickedAct.address === 'thm-exr-1' && pickedAct.text === '习题一'
  && pickedAct.link === pickedStem,
  pickedAct)
const otherPick = queueChatAct({
  action: 'exercise-solve', address: 'thm-exr-1', text: '习题一',
  exercises: 'thm-exr-2', bookId: 'book', code: 'c04',
})
ok('another selection of the same group is a new act',
  otherPick !== null && otherPick.id === pickedAct.id + 1
  && peekChatAct('book', 'c04') === otherPick, otherPick)
ok('an act that names no scope keeps the field empty, never undefined',
  queueChatAct({ action: 'scaffold-auto', address: 'thm-exr-2', text: 'x', bookId: 'book', code: 'c05' })?.exercises === '')
ok('the same selection again keeps the waiting act',
  queueChatAct({
    action: 'exercise-solve', address: 'thm-exr-1', text: '习题一',
    exercises: 'thm-exr-2', bookId: 'book', code: 'c04',
  }) === otherPick)
const solveRequest = htmlActRequest(pickedAct)
ok('a 习题 solving request opens with the sentence the reader reads, then the addresses',
  solveRequest.startsWith('\u2063帮我解答一下习题一的第 1、3 题\n地址：thm-exr-1, thm-exr-3\n要求：')
  && solveRequest.includes('第一行先写「习题一的第 1、3 题已做完：」')
  && solveRequest.includes('只概括这一题在问什么（不写结论，不写答案要点）')
  && solveRequest.includes('pdfdesk-solutions 围栏')
  && solveRequest.includes('<!-- 地址：<地址> -->')
  // 2026-12-14 (T-111 follow-up): the fence is the solution body only. The Host
  // adds the `##` heading and the `::: prf` box itself, so a model that repeats
  // them would get a second heading and a nested box on the page.
  && solveRequest.includes('围栏里每题只放该题解答的 Markdown 本体')
  && solveRequest.includes('不要 ## 标题、不要 ::: prf、不要题面')
  && solveRequest.endsWith(`最后一行（围栏之后）原样写：文件：[${pickedStem}.html](<${pickedStem}.html>)`),
  solveRequest)
ok('a 习题 solving request never asks for the page or a 拆解',
  !solveRequest.includes('article_pdf') && !solveRequest.includes('拆法：')
  && !solveRequest.includes('五格难度星标'), solveRequest)
ok('the scope list is quoted in the order the act named it',
  htmlActRequest({
    action: 'exercise-solve', address: 'thm-exr-1', text: '习题一',
    exercises: 'thm-exr-3,thm-exr-1',
  }).startsWith('\u2063帮我解答一下习题一的第 3、1 题\n地址：thm-exr-3, thm-exr-1\n'))
ok('a request whose act named no problems still reads as one sentence',
  htmlActRequest({ action: 'exercise-solve', address: 'thm-exr-1', text: '习题一' })
    .startsWith('\u2063帮我解答一下习题一\n地址：thm-exr-1\n要求：'))

/* ------------------------------------------------- peek / take / drop -- */
clearChatActs()
const parked = queueChatAct(act())
ok('take spends the act and hands it back',
  takeChatAct('book', 'c04') === parked && peekChatAct('book', 'c04') === null)
ok('taking an empty chapter is null', takeChatAct('book', 'c04') === null)
const next = queueChatAct(act())
ok('a spent act leaves the next one its own id', next.id === parked.id + 1, next)
ok('drop only spends the act it names',
  dropChatAct('book', 'c04', parked.id) === false && peekChatAct('book', 'c04') === next
  && dropChatAct('book', 'c04', next.id) === true && peekChatAct('book', 'c04') === null)
ok('dropping a chapter that holds nothing is false',
  dropChatAct('book', 'c04', 1) === false && dropChatAct('', '', 1) === false)

clearChatActs()
const beforeClear = [queueChatAct(act({ code: 'c04' })), queueChatAct(act({ code: 'c05' }))]
clearChatActs()
const afterClear = queueChatAct(act({ code: 'c04' }))
ok('clearing forgets every act and restarts the ids',
  beforeClear[0].id === 1 && beforeClear[1].id === 2
  && peekChatAct('book', 'c05') === null && afterClear.id === 1,
  { before: beforeClear.map(item => item.id), after: afterClear.id })
clearChatActs()
ok('the queue is React-free and never touches the window',
  queueText.indexOf('shared/react.js') < 0 && !/\bwindow\./u.test(queueText) && !/\bdocument\./u.test(queueText))

/* ------------------------------------------------- chat focus (T-105) ----- */
// 2026-12-14 (T-105): a Q&A card's 「在答疑里看」 is not a turn. The page layer
// parks the card's address for the chapter's chat; the chat spends it once the
// answer row is on screen. The store is pure, so the timing rules are pinned
// here instead of in the pane.
clearChatFoci()
ok('a focus names one chapter and its card address',
  requestChatFocus('book', 'C04', 'thm-ex-1', 1000) === true
  && peekChatFocus('book', 'c04', 2000) === 'thm-ex-1'
  && peekChatFocus('book', 'c05', 2000) === '')
ok('a focus with no chapter or no address is refused',
  requestChatFocus('book', 'c04', '', 1000) === false
  && requestChatFocus('', '', 'thm-ex-1', 1000) === false)
ok('only the address the chat actually scrolled to spends the focus',
  takeChatFocus('book', 'c04', 'thm-ex-2') === false && peekChatFocus('book', 'c04', 2000) === 'thm-ex-1'
  && takeChatFocus('book', 'c04', 'thm-ex-1') === true && peekChatFocus('book', 'c04', 2000) === '')
ok('a focus expires instead of stealing a scroll later',
  requestChatFocus('book', 'c04', 'thm-ex-1', 1000) === true
  && peekChatFocus('book', 'c04', 1000 + 15001) === '')
ok('a newer link replaces the waiting one',
  requestChatFocus('book', 'c04', 'thm-ex-1', 1000) === true
  && requestChatFocus('book', 'c04', 'thm-ex-2', 1001) === true
  && peekChatFocus('book', 'c04', 2000) === 'thm-ex-2')
clearChatFoci()

/* ------------------------------------------------------- page layer (B7) -- */
const dispatchBlock = readerText.slice(
  readerText.indexOf('const dispatchHtmlAction = useCallback'),
  readerText.indexOf('// The single column has no SplitPane'),
)
ok('the page layer parks the act before it announces it',
  /queueChatAct\(payload\)/u.test(dispatchBlock)
  && dispatchBlock.indexOf('queueChatAct(payload)') < dispatchBlock.indexOf('window.dispatchEvent')
  && /import \{ queueChatAct, requestChatFocus \} from '\.\.\/\.\.\/features\/chat\/act-queue\.js'/u.test(readerText),
  dispatchBlock.slice(0, 200))
ok('the page layer opens or lights this chapter\'s chat for the act',
  dispatchBlock.indexOf('revealChatNow.current()') > 0
  && dispatchBlock.indexOf('revealChatNow.current()') < dispatchBlock.indexOf('window.dispatchEvent'))
const revealBlock = readerText.slice(
  readerText.indexOf('const revealChat = () => {'),
  readerText.indexOf('revealChatNow.current = revealChat'),
)
ok('a chapter that already holds a chat tab lights that tab in its pane without forcing a split',
  /dispatchWorkspace\(\{ type: 'activateTab', chapter: key, pane, index: found \}\)/u.test(revealBlock)
  && !/type: 'setLayout'/u.test(revealBlock))
ok('a chapter with no chat tab opens it through the one 开始聊天 entry',
  /openChat\(\)/u.test(revealBlock)
  && revealBlock.indexOf('openChat()') > revealBlock.indexOf('found < 0'))
ok('the page layer adds no third action vocabulary',
  !/type: '(?!activateTab|setLayout)[a-zA-Z]+'/u.test(revealBlock), revealBlock)
const openChatBranch = readerText.slice(
  readerText.indexOf("if (action === 'open-chat')"),
  readerText.indexOf("if (action === 'hide-block' || action === 'restore-block')"),
)
ok('a 在答疑里看 link parks a focus and reveals the chapter\'s chat',
  /requestChatFocus\(bookId, code, address\)/u.test(openChatBranch)
  && /revealChatNow\.current\(\)/u.test(openChatBranch)
  && openChatBranch.indexOf('requestChatFocus') < openChatBranch.indexOf('revealChatNow.current()'))

/* -------------------------------------------------------- chat pane (B7) -- */
const listenerBlock = paneText.slice(
  paneText.indexOf('const onHtmlAction = event =>'),
  paneText.indexOf('window.addEventListener(HTML_ACTION_EVENT, onHtmlAction)'),
)
ok('the announcement only wakes the queue; it does not send by itself',
  /peekChatAct\(chatChapter\.bookId, chatChapter\.code\) === null/u.test(listenerBlock)
  && /setHtmlActionRevision\(value => value \+ 1\)/u.test(listenerBlock)
  && listenerBlock.indexOf('beginExerciseTurn') < 0
  && listenerBlock.indexOf('sendDraft') < 0,
  listenerBlock.slice(0, 240))
ok('an act from another chapter is still warned about and not handled',
  /console\.warn\(`\[pdfdesk:html-action\] ignored act from/u.test(listenerBlock)
  && listenerBlock.indexOf('htmlActionInChapter(detail, chatChapter)') < listenerBlock.indexOf('peekChatAct('))
const focusBlock = paneText.slice(
  paneText.indexOf('const address = peekChatFocus('),
  paneText.indexOf('// B: only a settled message with a formula needs KaTeX'),
)
ok('the chat switches to 答疑, scrolls to the answer row and spends the focus',
  focusBlock.includes("setSlot(chatSlotOf('qa'))")
  && focusBlock.includes('li[data-address]')
  && focusBlock.includes('takeChatFocus(')
  && focusBlock.includes('scrollIntoView'),
  focusBlock.slice(0, 400))
ok('an already-lit chat is nudged to run the focus again',
  /detail\.action === 'open-chat'[\s\S]{0,160}setFocusRevision\(value => value \+ 1\)/u.test(paneText)
  && /focusRevision, notebook, listRef\]\)/u.test(paneText),
  paneText.slice(paneText.indexOf("detail.action === 'open-chat'"), paneText.indexOf("detail.action === 'open-chat'") + 200))

const queueEffect = paneText.slice(
  paneText.indexOf('const act = peekChatAct(chatChapter.bookId, chatChapter.code)'),
  paneText.indexOf('const spendAct = act => {'),
)
ok('the pane reads the queue itself, so a pane opened after the click still sends',
  queueEffect.indexOf('beginExerciseTurn(text, {') > 0
  && /beginExerciseTurn\(text, \{ address, act: armedAct\.current, slot, kind, link \}\)/u.test(queueEffect)
  && /const slot = htmlActSlotOf\(act\.action, address\)/u.test(queueEffect)
  && queueEffect.indexOf('peekChatAct(') < queueEffect.indexOf('beginExerciseTurn('))
ok('去习题会话生成 creates a fresh 习题 conversation before queueing the request',
  // 2026-12-14 (T-111): the 习题 picker's submit (`exercise-solution`) takes the
  // same door. H58: every solve submit gets its own fresh conversation even
  // while a previous one is running or the auto-created blank is not listed
  // yet; `wait` serializes that explicit create behind the auto-create.
  /const needsFreshSession = exerciseActNeedsFreshSession\(\{[\s\S]{0,520}?pendingTurn:[\s\S]{0,300}?if \(needsFreshSession && typeof prefix\.create === 'function'\)/u.test(queueEffect)
  && /prefix\.create\('session', exerciseSlot, \{ fresh: true, wait: true \}\)\.then\(id => \{[\s\S]{0,500}beginExerciseTurn\(text, \{[\s\S]{0,200}session: id/u.test(queueEffect)
  && /if \(id === ''\) \{[\s\S]{0,200}armedAct\.current = null/u.test(queueEffect)
  && queueEffect.indexOf("prefix.create('session', exerciseSlot, { fresh: true, wait: true })") < queueEffect.indexOf('startTurn()'))
ok('a 拆解 click also takes the fresh-session door (T-121)',
  /kind !== 'exercise-product' && kind !== 'exercise-solution' && kind !== 'scaffold'/u.test(paneText))
ok('the request waits for the session it created, never the slot\'s previous one',
  /session: typeof opts\.session === 'string' \? opts\.session : ''/u.test(paneText)
  && /pending\.session !== '' && effectiveId !== pending\.session/u.test(paneText))
ok('an act that arrives while the pane waits is armed once, not every render',
  /if \(armedAct\.current !== null && armedAct\.current\.id === act\.id\) return/u.test(queueEffect)
  && /armedAct\.current = \{ id: act\.id, bookId: act\.bookId, code: act\.code \}/u.test(queueEffect))
ok('waiting is driven by the pane\'s own states, never by a timer',
  !/setTimeout|setInterval/u.test(queueEffect))
ok('the queue effect re-runs on the states that unblock it',
  /\[chatChapter\.bookId, chatChapter\.code, htmlActionRevision, workspaceReady, prefixAction\]/u.test(queueEffect))
ok('an unusable act is spent instead of parked forever',
  /takeChatAct\(act\.bookId, act\.code\)/u.test(queueEffect))
ok('the prefix gate is never reported as a failure: only an unchosen workspace is',
  /const needsWorkspace = workspaceReady !== true && prefixAction === 'session'/u.test(queueEffect)
  && /setActNotice\(needsWorkspace \? format\('workspaceRequired'\) : ''\)/u.test(queueEffect)
  && queueEffect.indexOf('chatPrefixMissing') < 0
  && queueEffect.indexOf('chatPrefixFailed') < 0)
ok('the one visible reason reuses the page\'s existing sentence (no new locale key)',
  (localeText.match(/workspaceRequired:/gu) ?? []).length === 2
  && /data-act-notice/u.test(paneText))
ok('the act is spent when the one controlled send settles, whatever way it settled',
  /void sendDraft\(\{ bypass: true, text: pending\.text \}\)\.then\(ok => \{\n\s*\/\/ B7[^\n]*\n\s*spendAct\(pending\.act\)/u.test(paneText),
  paneText.indexOf('spendAct(pending.act)'))
ok('spending names the act the send came from, so a newer click survives',
  /const spendAct = act => \{[\s\S]{0,320}dropChatAct\(act\.bookId, act\.code, act\.id\)/u.test(paneText)
  && /act: opts\.act !== null && typeof opts\.act === 'object' \? opts\.act : null,/u.test(paneText))
ok('leaving the 习题 slot spends the waiting click with the old pending request',
  /pendingExerciseRequest\.current = null\n[\s\S]{0,420}dropChatAct\(waiting\.bookId, waiting\.code, waiting\.id\)/u.test(paneText))

/* ------------------------- 2026-12-14 T-111: settlement and the fallback ---- */
// A 习题 solving turn owes a `pdfdesk-solutions` fence. When the answer has one,
// it is posted to the exercise page and the note page + product list are
// re-read; when it has none, the answer offers 「收入习题页」 and one follow-up
// sentence buys a second chance. The fence itself is a protocol block, so the
// bubble never paints it.
ok('a 习题 solving answer posts its solutions fence to the exercise page',
  /if \(target\.kind === 'exercise-solution'\) \{[\s\S]{0,240}const body = extractSolutionsFence\(message\.text\)[\s\S]{0,160}writeSolutions\(target, body, extractExerciseMetaFence\(message\.text\)\)/u.test(paneText)
  && /const payload = \{[\s\S]{0,160}action: 'solutions',[\s\S]{0,240}address: target\.address,[\s\S]{0,160}text: body,/u.test(paneText)
  && /if \(Array\.isArray\(catalog\) && catalog\.length > 0\) payload\.catalog = catalog/u.test(paneText)
  && /request\('POST', 'exercise-page', payload, 60000\)/u.test(paneText))
ok('a written solutions fence re-reads the note page and the chapter products',
  /markNoteWritten\(target\.bookId, target\.code\)[\s\S]{0,320}props\.onArtifactWritten\(\)[\s\S]{0,240}props\.loadArtifacts\(target\.bookId, target\.code, true\)/u.test(paneText))
ok('an answer without the fence offers 收入习题页 and owes one follow-up',
  /SOLUTIONS_RETRY_LABEL = '收入习题页'/u.test(paneText)
  && /const solutionsRow = solutionsEntry === null/u.test(paneText)
  && /pendingSolutions\.current = \{[\s\S]{0,200}baselineKey: lastAnswerKey,/u.test(paneText)
  && /void sendDraft\(\{ bypass: true, text: SOLUTIONS_RETRY_TEXT \}\)/u.test(paneText))
ok('the follow-up\'s next settled answer is read for the fence exactly once',
  /const retry = pendingSolutions\.current[\s\S]{0,800}extractSolutionsFence\(message\.text\)[\s\S]{0,200}writeSolutions\(retry, body, extractExerciseMetaFence\(message\.text\)\)/u.test(paneText)
  && /pendingSolutions\.current = null/u.test(paneText)
  && /session: effectiveId,/u.test(paneText)
  && /if \(retry\.session !== '' && effectiveId !== retry\.session\) return/u.test(paneText)
  && /if \(activeSlot !== chatSlotOf\('exercise'\)\) return/u.test(paneText), true)
ok('a failed solutions write is one log, never a chat error line',
  /\[pdfdesk:exercise-solve\] the solutions write failed/u.test(paneText)
  && !/solutions write failed[\s\S]{0,240}setSendError/u.test(paneText))
ok('the solutions fence never reaches the bubble',
  stripCardFence('已解完。\n```pdfdesk-solutions\n<!-- 地址：thm-exr-1 -->\n## 第 1 题\n证明。\n```')
    === '已解完。'
  && stripCardFence('```pdfdesk-solutions\n<!-- 地址：thm-exr-1 -->') === '')
ok('the posted text is the fence itself, which is what the Host parses',
  extractSolutionsFence('已解完。\n```pdfdesk-solutions\n<!-- 地址：thm-exr-1 -->\n## 第 1 题\n证明。\n```\n')
    === '```pdfdesk-solutions\n<!-- 地址：thm-exr-1 -->\n## 第 1 题\n证明。\n```',
  extractSolutionsFence('```pdfdesk-solutions\n<!-- 地址：thm-exr-1 -->\n```'))
ok('an answer with no fence, an empty one or an unclosed one posts nothing',
  extractSolutionsFence('已解完。') === null
  && extractSolutionsFence('```pdfdesk-solutions\n\n```') === null
  && extractSolutionsFence('```pdfdesk-solutions\n<!-- 地址：thm-exr-1 -->') === null
  && extractSolutionsFence(null) === null)
ok('solution markers yield the addresses a manual answer means to write',
  JSON.stringify(solutionsAddressesOf([
    '已解完。',
    '```pdfdesk-solutions',
    '<!-- 地址：thm-exr-1 -->',
    '第一条。',
    '<!-- thm-exr-3 -->',
    '第三条。',
    '<!-- 地址：thm-exr-1 -->',
    '```',
  ].join('\n'))) === JSON.stringify(['thm-exr-1', 'thm-exr-3'])
  && solutionsAddressesOf('已解完。').length === 0)
ok('a manual answer maps across canonical groups, one target address per group',
  JSON.stringify(canonicalSolutionTargets({
    groups: [
      { sectionId: 's-5.1', addresses: ['thm-exr-1', 'thm-exr-2'] },
      { sectionId: 's-5.3', addresses: ['thm-exr-2-s5.3', 'thm-exr-3-s5.3'] },
      { sectionId: 's-5.5', addresses: ['thm-exr-1-s5.5'] },
    ],
  }, ['thm-exr-2', 'thm-exr-2-s5.3', 'thm-exr-3-s5.3', 'thm-exr-unknown'])) === JSON.stringify([
    { sectionId: 's-5.1', targetAddress: 'thm-exr-2' },
    { sectionId: 's-5.3', targetAddress: 'thm-exr-2-s5.3' },
  ]))
ok('a plain exercise answer writes its fence to the owning canonical groups without a picker target',
  /async function postCanonicalSolutionsForAnswer\(bookId, code, body, catalog\)/.test(paneText)
  && paneText.includes('chapter-exercises/index?book=')
  && paneText.includes("await request('POST', 'chapter-exercises/answers', payload, 60000)")
  && /postCanonicalSolutionsForAnswer\(bookId, code, body, extractExerciseMetaFence\(message\.text\)\)/.test(paneText)
  && /A plain exercise-chat answer has no picker target/.test(paneText))

clearChatActs()
console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT ACT QUEUE FAILED (${failures})`)
  process.exit(1)
}
console.log('chat act queue ok')
