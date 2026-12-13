/**
 * N5: the pruning review panel (client half).
 *
 *   node test/notes-review.test.mjs
 *
 * Plain Node. The pure read model and the HTTP adapter run directly through an
 * injected transport; the card, the queue states and the entry are rendered
 * with `react-dom/server`; the wiring that needs a browser (only one floating
 * layer, no localStorage, the `--pdf-*` tokens, the `due=1` read) is read at
 * the source seam. The central promises are pinned twice: a due card shows its
 * address and page but never its content until 「查看答案」, and the 30-day
 * completion is a panel state, not a deletion.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/notes-review
 */
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  REVIEW_TIMEOUT_MS,
  NotesReviewButton,
  NotesReviewPanel,
  ReviewCard,
  ReviewQueue,
  blockText,
  dueCards,
  duePath,
  fetchDue,
  hideNotebookCard,
  notebookAction,
  postNotebook,
  restoreNotebookCard,
  reviewNotebookCard,
  reviewStepText,
} from '../src/client/features/notes/review.js'
import { bindLocale, en, zh } from '../src/client/shared/locale.js'
import { stripCommentsAndStrings } from '../scripts/check-client-modules.mjs'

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

/** Two JSON values are equal. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/** Bind one dictionary so `format()` resolves the labels under test. */
function useDictionary(table) {
  bindLocale({ bind: () => key => (typeof table[key] === 'string' ? table[key] : key) }, 'test')
}

/** A transport that records each call and delegates the answer. */
function recorder(handler) {
  const calls = []
  const transport = async (method, path, body, timeoutMs) => {
    calls.push({ method, path, body, timeoutMs })
    return handler(calls.length, method, path)
  }
  return { transport, calls }
}

const DAY = 24 * 60 * 60 * 1000
const NOW = 1_768_000_000_000
const SECRET = '这是不该在回想前出现的正文'

useDictionary(zh)

/* ---------------------------------------------------------- 1. read model -- */
const visible = { id: 'card-a', address: 'thm-a-1', hidden: false, deletedAt: null, review: { dueAt: NOW - DAY, lastAt: null, intervalDays: 1, streak: 0 } }
const hidden = { id: 'card-b', address: 'thm-b-1', hidden: true, deletedAt: null, page: 7, blocks: [{ id: 'blk-1', type: 'guide-card', text: SECRET }], review: { dueAt: NOW - DAY, lastAt: null, intervalDays: 1, streak: 0 } }
const hiddenFuture = { id: 'card-c', address: 'thm-c-1', hidden: true, deletedAt: null, review: { dueAt: NOW + DAY, lastAt: null, intervalDays: 1, streak: 0 } }
const hiddenDeleted = { id: 'card-d', address: 'thm-d-1', hidden: true, deletedAt: NOW - DAY, review: { dueAt: NOW - DAY, lastAt: null, intervalDays: 1, streak: 0 } }
const hiddenUnscheduled = { id: 'card-e', address: 'thm-e-1', hidden: true, deletedAt: null, review: { dueAt: null, lastAt: null, intervalDays: 0, streak: 0 } }
const notebook = { format: 1, cards: [visible, hiddenFuture, hiddenDeleted, hiddenUnscheduled, hidden] }
const snapshot = JSON.stringify(notebook)
same('the pruning queue only contains due hidden cards',
  dueCards(notebook, NOW).map(card => card.address), ['thm-b-1'])
ok('a future, tombstoned, unscheduled or visible card stays out',
  dueCards(notebook, NOW).every(card => card.address === 'thm-b-1'))
same('a due card keeps its page and blocks for the answer step',
  [dueCards(notebook, NOW)[0].page, dueCards(notebook, NOW)[0].blocks.length], [7, 1])
same('a due queue is ordered by due date', dueCards({
  cards: [
    { ...hidden, id: 'card-z', address: 'thm-z-1', review: { dueAt: NOW - 1, intervalDays: 1, streak: 0 } },
    { ...hidden, id: 'card-y', address: 'thm-y-1', review: { dueAt: NOW - 5, intervalDays: 1, streak: 0 } },
  ],
}, NOW).map(card => card.address), ['thm-y-1', 'thm-z-1'])
same('the due read model is pure', JSON.stringify(notebook), snapshot)
same('an empty/missing notebook has no due card', [dueCards({}, NOW), dueCards(null, NOW)], [[], []])

/* ----------------------------------------------------------- 2. ladder -- */
same('the ladder text names step and days', [
  reviewStepText({ intervalDays: 1 }), reviewStepText({ intervalDays: 3 }),
  reviewStepText({ intervalDays: 7 }), reviewStepText({ intervalDays: 30 }),
], ['第 1 档 · 1 天', '第 2 档 · 3 天', '第 3 档 · 7 天', '第 4 档 · 30 天'])
same('an unscheduled card says so', reviewStepText({ intervalDays: 0 }), '未排期')
same('an unusable review says so', [reviewStepText(null), reviewStepText({ intervalDays: 'x' })], ['未排期', '未排期'])
useDictionary(en)
same('the ladder text is localized', reviewStepText({ intervalDays: 3 }), 'Stage 2 · 3 days')
useDictionary(zh)

/* ------------------------------------------------------- 3. request shape -- */
same('the due read asks for the queue',
  duePath('书 1', 'c/01'), 'notebook?book=%E4%B9%A6%201&code=c%2F01&due=1')
same('the due read fills empty ids', duePath(undefined, null), 'notebook?book=&code=&due=1')
same('the review body names the verb, chapter, address and result',
  notebookAction('review', 'b', 'c01', 'thm-1', 'fail'),
  { action: 'review', book: 'b', code: 'c01', address: 'thm-1', result: 'fail' })
same('a pass body carries pass', notebookAction('review', 'b', 'c01', 'thm-1', 'pass').result, 'pass')
same('hide/restore bodies carry no result',
  [notebookAction('hide', 'b', 'c01', 'thm-1').result, notebookAction('restore', 'b', 'c01', 'thm-1').result],
  [undefined, undefined])

const dueAnswer = { ok: true, notebook, due: dueCards(notebook, NOW) }
const dueCall = recorder(() => dueAnswer)
const first = await fetchDue('b', 'c01', { transport: dueCall.transport })
same('fetchDue returns the Host notebook and queue',
  [first.notebook === notebook, first.due.length, first.due[0].address], [true, 1, 'thm-b-1'])
same('fetchDue makes one GET to notebook?due=1',
  [dueCall.calls.length, dueCall.calls[0].method, dueCall.calls[0].path, dueCall.calls[0].body],
  [1, 'GET', 'notebook?book=b&code=c01&due=1', undefined])
same('fetchDue carries the review budget', dueCall.calls[0].timeoutMs, REVIEW_TIMEOUT_MS)

const computed = recorder(() => ({ ok: true, notebook }))
same('a payload without due is filtered locally',
  (await fetchDue('b', 'c01', { transport: computed.transport, now: NOW })).due.map(card => card.address), ['thm-b-1'])
let missingError = null
const missingCall = recorder(() => dueAnswer)
try {
  await fetchDue('', 'c01', { transport: missingCall.transport })
} catch (reason) {
  missingError = reason
}
ok('fetchDue refuses a missing chapter locally',
  missingError !== null && missingError.code === 'missing-chapter' && missingCall.calls.length === 0)
let badError = null
try {
  await fetchDue('b', 'c01', { transport: recorder(() => ({ ok: true })).transport })
} catch (reason) {
  badError = reason
}
ok('fetchDue rejects a bad payload', badError !== null && badError.code === 'bad-payload')
let timeoutError = null
try {
  await fetchDue('b', 'c01', {
    transport: async () => {
      const error = new Error('timeout')
      error.code = 'timeout'
      throw error
    },
  })
} catch (reason) {
  timeoutError = reason
}
ok('a transport timeout reaches the panel', timeoutError !== null && timeoutError.code === 'timeout')

const storedNotebook = { format: 1, cards: [] }
const passCall = recorder(() => ({ ok: true, notebook: storedNotebook }))
same('a review pass returns the stored notebook',
  await reviewNotebookCard('b', 'c01', 'thm-1', 'pass', { transport: passCall.transport }), storedNotebook)
same('a review is one POST to notebook with the pass body',
  [passCall.calls[0].method, passCall.calls[0].path, passCall.calls[0].body, passCall.calls[0].timeoutMs],
  ['POST', 'notebook', { action: 'review', book: 'b', code: 'c01', address: 'thm-1', result: 'pass' }, REVIEW_TIMEOUT_MS])
const failCall = recorder(() => ({ ok: true, notebook: storedNotebook }))
await reviewNotebookCard('b', 'c01', 'thm-1', 'fail', { transport: failCall.transport })
same('a fail sends the fail result', failCall.calls[0].body.result, 'fail')
const restoreCall = recorder(() => ({ ok: true, notebook: storedNotebook }))
await restoreNotebookCard('b', 'c01', 'thm-1', { transport: restoreCall.transport })
same('restore is a POST with the restore body',
  restoreCall.calls[0].body, { action: 'restore', book: 'b', code: 'c01', address: 'thm-1' })
const hideCall = recorder(() => ({ ok: true, notebook: storedNotebook }))
await hideNotebookCard('b', 'c01', 'thm-1', { transport: hideCall.transport })
same('hide is a POST with the hide body',
  hideCall.calls[0].body, { action: 'hide', book: 'b', code: 'c01', address: 'thm-1' })
let postBad = null
try {
  await postNotebook({ action: 'hide' }, { transport: recorder(() => ({ ok: true })).transport })
} catch (reason) {
  postBad = reason
}
ok('a bad POST payload is refused', postBad !== null && postBad.code === 'bad-payload')

/* ------------------------------------------------------- 4. block text -- */
same('block text joins title, text and named fields',
  blockText({ type: 'guide-card', title: '一句话', text: '正文', fields: { condition: '条件', conclusion: '结论', empty: ' ' } }),
  '一句话 · 正文 · 条件 · 结论')
same('a block with nothing readable is empty', [blockText({ type: 'qa' }), blockText(null)], ['', ''])

/* ---------------------------------------------------- 5. rendered card -- */
const card = { id: 'card-b', address: 'thm-b-1', kind: 'theorem', title: '定理标题', page: 7, blocks: [{ id: 'blk-1', type: 'guide-card', title: '一句话', text: SECRET }], hidden: true, deletedAt: null, review: { dueAt: NOW, lastAt: null, intervalDays: 3, streak: 1 } }
const hiddenMarkup = renderToStaticMarkup(createElement(ReviewCard, { card }))
ok('a card shows its address', hiddenMarkup.includes('thm-b-1'), hiddenMarkup)
ok('a card shows its page', hiddenMarkup.includes('第 7 页'), hiddenMarkup)
ok('a card shows the ladder step', hiddenMarkup.includes('第 2 档 · 3 天'), hiddenMarkup)
ok('a card hides its block text before the reveal', !hiddenMarkup.includes(SECRET) && !hiddenMarkup.includes('定理标题'), hiddenMarkup)
ok('the answer region is absent before the reveal', !hiddenMarkup.includes('data-note-review-answer'))
ok('the answer button is collapsed',
  hiddenMarkup.includes('查看答案') && hiddenMarkup.includes('aria-expanded="false"'), hiddenMarkup)
// 2026-12-13: the four actions are one row of 30px circles, 2px apart. The icon
// is the action; `title`/`aria-label` carry its name (the user picked this from
// the sample: circles, no border, a 6% text wash, a 15px stroke icon).
const reviewButtonTags = [...hiddenMarkup.matchAll(/<button[^>]*>/gu)].map(match => match[0])
ok('all four actions are offered as labelled 30px circles',
  ['记得', '不记得', '查看答案', '恢复']
    .every(label => hiddenMarkup.includes(`title="${label}"`) && hiddenMarkup.includes(`aria-label="${label}"`))
  && reviewButtonTags.length === 4
  && reviewButtonTags.every(tag => tag.includes('class="md-icon-btn ')
    && tag.includes('width:30px')
    && tag.includes('height:30px')
    && tag.includes('border:0')
    && tag.includes('border-radius:50%')
    && tag.includes('color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 6%, transparent)')),
  hiddenMarkup)
ok('the four icons are inline SVG strokes reading currentColor, not images',
  (hiddenMarkup.match(/<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"/gu) ?? []).length === 4
  && !hiddenMarkup.includes('<img')
  && hiddenMarkup.includes('style="display:flex;align-items:center;gap:2px;flex-wrap:wrap"'),
  hiddenMarkup)
ok('the card offers no delete/purge verb', !hiddenMarkup.includes('删除') && !hiddenMarkup.includes('purge'))

const revealedMarkup = renderToStaticMarkup(createElement(ReviewCard, { card, revealed: true }))
ok('the revealed answer contains the block text', revealedMarkup.includes(SECRET), revealedMarkup)
ok('the revealed answer can be collapsed',
  revealedMarkup.includes('收起答案') && revealedMarkup.includes('aria-expanded="true"'), revealedMarkup)
ok('a revealed card with no blocks says so',
  renderToStaticMarkup(createElement(ReviewCard, { card: { ...card, blocks: [] }, revealed: true })).includes('这张卡没有可显示的答案'))

/* --------------------------------------------------- 6. rendered queue -- */
const queueHtml = renderToStaticMarkup(createElement(ReviewQueue, { state: 'ready', due: [card], total: 1, revealed: false }))
ok('the queue shows progress and the current card',
  queueHtml.includes('第 0 / 1 张') && queueHtml.includes('thm-b-1'), queueHtml)
const doneHtml = renderToStaticMarkup(createElement(ReviewQueue, { state: 'ready', due: [], total: 3, revealed: false }))
ok('a finished queue says 复习完成 and the final progress',
  doneHtml.includes('复习完成') && doneHtml.includes('第 3 / 3 张'), doneHtml)
const emptyHtml = renderToStaticMarkup(createElement(ReviewQueue, { state: 'ready', due: [], total: 0, revealed: false }))
ok('an empty queue says nothing is due', emptyHtml.includes('今天没有要复习的卡片') && !emptyHtml.includes('复习完成'), emptyHtml)
ok('a finished queue never offers a card action', !doneHtml.includes('记得') && !doneHtml.includes('查看答案'))
const failedHtml = renderToStaticMarkup(createElement(ReviewQueue, { state: 'failed', error: '没有这章', due: [] }))
ok('a failed read shows the Host sentence', failedHtml.includes('读不到复习卡片：没有这章'), failedHtml)
const actionFailedHtml = renderToStaticMarkup(createElement(ReviewQueue, {
  state: 'ready', due: [card], total: 1, actionError: '写不进去',
}))
ok('a failed action shows its own sentence', actionFailedHtml.includes('写不进去'), actionFailedHtml)

/* --------------------------------------------------- 7. rendered panel -- */
const panelHtml = renderToStaticMarkup(createElement(NotesReviewPanel, { bookId: 'b', code: 'c01', onClose: () => {} }))
ok('the panel is an absolute reader-pane dialog',
  panelHtml.includes('role="dialog"') && panelHtml.includes('position:absolute') && panelHtml.includes('md-note-review-panel'),
  panelHtml.slice(0, 400))
ok('the default panel keeps the 100% reader bar geometry',
  panelHtml.includes('top:56px') && panelHtml.includes('right:12px')
  && panelHtml.includes('width:min(560px, calc(100% - 24px))')
  && panelHtml.includes('max-height:calc(100% - 72px)'), panelHtml.slice(0, 400))
const zonePanelHtml = renderToStaticMarkup(createElement(NotesReviewPanel, {
  bookId: 'b', code: 'c01', zone: true, onClose: () => {},
}))
ok('the zone panel spans the notes row and the list scrolls on its own',
  zonePanelHtml.includes('width:min(640px, calc(100% - 24px))')
  && zonePanelHtml.includes('max-height:min(72vh, calc(100vh - 240px))')
  && zonePanelHtml.includes('top:calc(100% + 4px)') && zonePanelHtml.includes('left:8px')
  && zonePanelHtml.includes('md-note-review-list')
  && zonePanelHtml.includes('max-height:min(60vh, 520px)'), zonePanelHtml.slice(0, 500))
ok('the panel opens on the loading state', zonePanelHtml.includes('正在读取复习卡片…'), zonePanelHtml)
ok('the panel is titled 复习 and can be closed', zonePanelHtml.includes('>复习<') && zonePanelHtml.includes('>关闭<'), zonePanelHtml)

const entryHtml = renderToStaticMarkup(createElement(NotesReviewButton, { bookId: 'b', code: 'c01' }))
ok('the reader entry is the 复习 button', entryHtml.includes('>复习<'), entryHtml)
ok('the entry is a collapsed dialog trigger',
  entryHtml.includes('aria-haspopup="dialog"') && entryHtml.includes('aria-expanded="false"'), entryHtml)
ok('the closed entry renders no panel', !entryHtml.includes('md-note-review-panel'))

/* ------------------------------------------------------ 8. source seams -- */
const reviewText = readFileSync(new URL('../src/client/features/notes/review.js', import.meta.url), 'utf8')
const reviewCode = stripCommentsAndStrings(reviewText)
const viewText = readFileSync(new URL('../src/client/features/notes/view.js', import.meta.url), 'utf8')
ok('the adapter reads notebook?due=1', reviewText.includes('notebook?book=') && reviewText.includes('due=1'))
ok('the adapter posts the notebook actions', reviewText.includes("request('POST'") || reviewText.includes("postNotebook"))
ok('the review feature writes no localStorage', !reviewCode.includes('localStorage'))
ok('the review feature adds no stylesheet or theme change',
  !reviewText.includes('app/theme') && !reviewText.includes('theme.js') && !reviewText.includes("document.createElement('style')"))
ok('the panel styles with --pdf-* tokens',
  reviewText.includes('var(--pdf-border') && reviewText.includes('var(--pdf-surface'))
ok('the panel adds no hardcoded colour', !/#[0-9a-f]{3,8}\b/iu.test(reviewText))
// 2026-12-13: the four circles keep the old verbs, in the old order: 记得 →
// pass, 不记得 → fail, 查看答案 → reveal, 恢复 → restore. Only the drawing
// changed, so the order of icon and handler in the source is the contract.
ok('the four circles are wired to the same four verbs, in the same order',
  (() => {
    const order = ["icon: 'remember'", 'props.onPass()', "icon: 'forget'", 'props.onFail()',
      "icon: 'answer'", 'props.onReveal()', "icon: 'restore'", 'props.onRestore()']
    let at = -1
    return order.every(token => {
      const next = reviewText.indexOf(token, at + 1)
      at = next
      return next > -1
    })
  })(), reviewText.slice(reviewText.indexOf("icon: 'remember'"), reviewText.indexOf("icon: 'remember'") + 900))
ok('the panel is absolute, not a new modal',
  reviewText.includes("position: 'absolute'") && reviewText.includes("role: 'dialog'"))
ok('the entry does not reveal content before the answer is asked',
  !reviewText.includes('card.title') && reviewText.indexOf('revealed') < reviewText.indexOf('blockText(block)'))
ok('the entry reads the due queue without a second store',
  !reviewCode.includes('localStorage') && !reviewCode.includes('sessionStorage'))
ok('view.js imports the review entry and panel',
  viewText.includes("from './review.js'") && viewText.includes('NotesReviewButton') && viewText.includes('NotesReviewPanel'))
ok('view.js keeps one floating layer open at a time',
  viewText.includes('setSelfReviewOpen(false)') && viewText.includes('setSelfOpen(false)'))
// Boss 2026-12-11 15:5x: the review entry moved out of the view entry in the
// side toolbar and onto the notes row; the row owns the panel and its open
// state, so only one notes panel can be up there.
const sideText = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
const notesRowStart = sideText.indexOf('const notesRow = chapterDocument')
const notesRowText = notesRowStart < 0 ? '' : sideText.slice(notesRowStart, sideText.indexOf('const groupContent = {', notesRowStart))
ok('the side notes row owns the review entry and its panel',
  notesRowText.includes('h(NotesReviewButton,')
  && notesRowText.includes("open: activeNotesPanel === 'review'")
  && notesRowText.includes('onToggle: () => toggleNotesPanel(\'review\')')
  && notesRowText.includes('h(NotesReviewPanel,')
  && notesRowText.includes('zone: true')
  && notesRowText.includes('onClose: closeNotesPanel'), notesRowText.slice(0, 400))
const entryOpenHtml = renderToStaticMarkup(createElement(NotesReviewButton, {
  bookId: 'b', code: 'c01', open: true, onToggle: () => {},
}))
ok('a controlled review entry says it is expanded and renders no panel itself',
  entryOpenHtml.includes('aria-expanded="true"') && !entryOpenHtml.includes('md-note-review-panel'), entryOpenHtml)
ok('view.js adds no hardcoded colour for the review entry', !/#[0-9a-f]{3,8}\b/iu.test(viewText))

/* -------------------------------------------------------- 9. locale keys -- */
const REVIEW_KEYS = [
  'noteReview', 'noteReviewHint', 'noteReviewLoading', 'noteReviewFailed',
  'noteReviewEmpty', 'noteReviewDone', 'noteReviewProgress',
  'noteReviewRemember', 'noteReviewForget', 'noteReviewAnswer',
  'noteReviewHideAnswer', 'noteReviewEmptyAnswer', 'noteReviewRestore',
  'noteReviewStep', 'noteReviewUnscheduled', 'noteReviewDue',
]
ok('every review key exists in zh', REVIEW_KEYS.every(key => typeof zh[key] === 'string' && zh[key] !== ''))
ok('every review key exists in en', REVIEW_KEYS.every(key => typeof en[key] === 'string' && en[key] !== ''))
same('the review copy is the agreed zh wording',
  [zh.noteReviewRemember, zh.noteReviewForget, zh.noteReviewAnswer, zh.noteReviewRestore,
    zh.noteReviewEmpty, zh.noteReviewDone, zh.noteReviewProgress],
  ['记得', '不记得', '查看答案', '恢复', '今天没有要复习的卡片', '复习完成', '第 {done} / {total} 张'])
ok('the empty answer copy is a real zh sentence', zh.noteReviewEmptyAnswer !== '' && zh.noteReviewEmptyAnswer !== 'noteReviewEmptyAnswer')

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
