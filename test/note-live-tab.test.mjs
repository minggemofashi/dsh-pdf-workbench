/**
 * B2 (2026-12-11): 「生成本章笔记」draws its generation in the notebook tab.
 *
 *   node test/note-live-tab.test.mjs
 *
 * Boss's pick: one press on the reader/side entry lights the 笔记 tab and
 * starts the chapter task there, the same tab renders the accumulating cards
 * as the throttled `note-preview` page, and when the task ends it becomes the
 * official 全程 / 精品 page. Plain Node only:
 *
 *   1. `task-store.js` is the hand-over — one in-memory `book|code` map, a
 *      pending record before the POST, the mapped failure after a 409, a
 *      subscription and no storage;
 *   2. the stage's mode/status selectors: no record is B1's saved page, a
 *      pending record is the live stage, a failed start falls back to the
 *      saved page with the reason;
 *   3. the stage source: poll → preview throttle → official page, fixed footer,
 *      log through the N2c cut, retry that forgets the old job;
 *   4. rendered states: saved page, pending 提交中, failed start + retry, the
 *      shared sandboxed frame, and the always-present footer;
 *   5. the entry: with `onOpen` it opens the tab before starting and never
 *      mounts the old panel; without it the N2c panel is unchanged;
 *   6. the 100% reader bar, the split pane's notes row and the page thread the
 *      existing `onOpenNotebook` into that entry.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/note-live-tab
 */
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { NoteTaskButton, noteTaskFailureText } from '../src/client/features/notes/panel.js'
import {
  NOTE_PREVIEW_MAX_BYTES,
  NOTE_PREVIEW_MAX_MS,
  NOTE_PREVIEW_MIN_MS,
  clearNoteTaskFlights,
  notePreviewBytes,
  notePreviewDecision,
} from '../src/client/features/notes/task.js'
import {
  clearNoteTask,
  clearNoteTasks,
  getNoteTask,
  noteTaskKey,
  startNoteTaskFor,
  subscribeNoteTask,
} from '../src/client/features/notes/task-store.js'
import {
  NoteViewFrame,
  NoteViewStage,
  notePreviewPauseText,
  noteStageMode,
  noteStageStatus,
} from '../src/client/features/notes/view.js'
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

/** Bind a dictionary so `format()` resolves the labels under test. */
function useDictionary(table) {
  bindLocale({ bind: () => key => (typeof table[key] === 'string' ? table[key] : key) }, 'test')
}

/** A response object like `requestRaw` resolves. */
function response(status, payload, text) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: text !== undefined ? text : (payload === null || payload === undefined ? '' : JSON.stringify(payload)),
  }
}

/** A transport that records each call and delegates the answer. */
function recorder(handler) {
  const calls = []
  const request = async (method, path, body, timeoutMs) => {
    calls.push({ method, path, body, timeoutMs })
    return handler(calls.length, method, path, body)
  }
  return { request, calls }
}

/** One stage render for the current store state. */
function stageMarkup(bookId = 'book', code = 'c04') {
  return renderToStaticMarkup(createElement(NoteViewStage, { bookId, code, fill: false, active: true }))
}

useDictionary(zh)

const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const viewText = source('features/notes/view.js')
const viewCode = stripCommentsAndStrings(viewText)
const panelText = source('features/notes/panel.js')
const storeText = source('features/notes/task-store.js')
const storeCode = stripCommentsAndStrings(storeText)
const readerText = source('features/reader/reader.js')
const sideText = source('features/reader/side.js')
const paneText = source('app/panes/reader.js')
const splitText = source('features/workspace/split.js')

/* ------------------------------------------------------- 1. the store -- */

clearNoteTaskFlights()
clearNoteTasks()
ok('a chapter has no task before anything starts', getNoteTask('book-1', 'c01') === null)

const notifications = []
const unsubscribe = subscribeNoteTask((key, record) => notifications.push({ key, record }))
const startTransport = recorder(() => response(202, { ok: true, taskId: 'task-live' }))
const started = startNoteTaskFor('book 1', 'c/01', { request: startTransport.request })

const pending = getNoteTask('book 1', 'c/01')
ok('a start writes a pending record before the POST resolves',
  pending !== null && pending.taskId === '' && pending.error === null, pending)
ok('the pending record is notified at once',
  notifications.length === 1 && notifications[0].key === 'book 1|c/01'
  && notifications[0].record.taskId === '', notifications)
ok('the pending record is how the tab knows to start',
  noteStageMode(pending) === 'task' && noteStageStatus(pending, null) === 'starting')

const liveId = await started
const settled = getNoteTask('book 1', 'c/01')
ok('the resolved record carries the Host task id', liveId === 'task-live' && settled.taskId === 'task-live', settled)
ok('the store starts through the existing adapter',
  startTransport.calls.length === 1 && startTransport.calls[0].method === 'POST'
  && startTransport.calls[0].path === 'note-task'
  && JSON.stringify(startTransport.calls[0].body) === JSON.stringify({ kind: 'generate', book: 'book 1', code: 'c/01' }),
  startTransport.calls)
ok('the record keeps when the generation started', settled.startedAt > 0, settled.startedAt)
ok('listeners saw the settled id',
  notifications[notifications.length - 1].record.taskId === 'task-live', notifications)
ok('a caller cannot edit the stored record',
  (() => {
    const copy = getNoteTask('book 1', 'c/01')
    copy.taskId = 'tampered'
    return getNoteTask('book 1', 'c/01').taskId === 'task-live'
  })())

// Same chapter: the adapter joins the running/settled job, so no second POST.
const settledCalls = startTransport.calls.length
await startNoteTaskFor('book 1', 'c/01', { request: startTransport.request })
ok('starting the same chapter again joins the task',
  startTransport.calls.length === settledCalls && getNoteTask('book 1', 'c/01').taskId === 'task-live',
  startTransport.calls.length)

// The store keys by chapter, so another chapter is its own record.
const otherTransport = recorder(() => response(202, { ok: true, taskId: 'task-other' }))
await startNoteTaskFor('book 2', 'c02', { request: otherTransport.request })
ok('another chapter gets its own record', getNoteTask('book 2', 'c02').taskId === 'task-other')
ok('the map key is the adapter chapter identity',
  noteTaskKey('book 1', 'c/01') === 'book 1|c/01' && noteTaskKey('  book 1 ', ' c/01 ') === 'book 1|c/01',
  noteTaskKey('  book 1 ', ' c/01 '))

// A 409 is kept, not swallowed: that is what lets the tab show why.
clearNoteTaskFlights()
clearNoteTasks()
const conflictTransport = recorder(() => response(409, { code: 'need-prefix', message: '先做前缀' }))
let conflict = null
try {
  await startNoteTaskFor('book-3', 'c03', { request: conflictTransport.request })
} catch (reason) {
  conflict = reason
}
const failedRecord = getNoteTask('book-3', 'c03')
ok('a failed start keeps a record with the mapped error',
  failedRecord !== null && failedRecord.taskId === '' && failedRecord.error.key === 'noteErrorNeedPrefix',
  failedRecord)
ok('a failed start still rethrows to the entry', conflict !== null && conflict.code === 'need-prefix')
ok('a failed start falls back to the saved page',
  noteStageMode(failedRecord) === 'saved' && noteStageStatus(failedRecord, null) === 'idle')
ok('the failure copy is the N2c sentence',
  noteTaskFailureText(failedRecord.error) === zh.noteErrorNeedPrefix, noteTaskFailureText(failedRecord.error))

// Subscription and clearing.
const seen = []
const stop = subscribeNoteTask((key, record) => seen.push({ key, record }))
clearNoteTask('book-3', 'c03')
ok('clearNoteTask drops the chapter record', getNoteTask('book-3', 'c03') === null)
ok('clearNoteTask notifies with null', seen.length === 1 && seen[0].record === null, seen)
stop()
clearNoteTask('book-3', 'c03')
ok('an unsubscribed listener hears nothing', seen.length === 1, seen)
unsubscribe()
clearNoteTasks()
ok('clearNoteTasks empties the map',
  getNoteTask('book 1', 'c/01') === null && getNoteTask('book 2', 'c02') === null)
ok('the task store uses no localStorage and no sessionStorage',
  !/localStorage|sessionStorage/u.test(storeCode))
ok('the task store adds no route of its own',
  !/requestRaw|note-preview|note-html|note-task\?/u.test(storeCode), storeCode.slice(0, 200))

/* ------------------------------------------------- 2. mode / status -- */

ok('no record is the B1 saved page', noteStageMode(null) === 'saved' && noteStageMode(undefined) === 'saved')
ok('a pending record is the live stage', noteStageMode({ taskId: '', error: null }) === 'task')
ok('a task id is the live stage', noteStageMode({ taskId: 't1', error: null }) === 'task')
ok('a failed start is the saved page with a reason',
  noteStageMode({ taskId: '', error: { key: 'noteErrorNoOcr' } }) === 'saved')
ok('the live stage starts as 正在提交',
  noteStageStatus({ taskId: 't1' }, null) === 'starting'
  && noteStageStatus({ taskId: '', error: null }, null) === 'starting')
ok('the live stage follows the adapter states',
  noteStageStatus({ taskId: 't1' }, { state: 'waiting' }) === 'waiting'
  && noteStageStatus({ taskId: 't1' }, { state: 'running' }) === 'running'
  && noteStageStatus({ taskId: 't1' }, { state: 'done' }) === 'done'
  && noteStageStatus({ taskId: 't1' }, { state: 'failed' }) === 'failed', true)
ok('the saved page has no task status',
  noteStageStatus(null, null) === 'idle' && noteStageStatus({ error: { key: 'x' } }, null) === 'idle')

/* ------------------------------------------------ 3. preview throttle -- */

ok('the stage reuses the shared preview throttle',
  viewText.includes('notePreviewDecision(') && viewText.includes('notePreviewBytes(cards)')
  && viewText.includes('notePreviewKey(cards)'), true)
ok('the preview cap is still 200 KB', NOTE_PREVIEW_MAX_BYTES === 200 * 1024)
ok('the preview window is still 8 s', NOTE_PREVIEW_MAX_MS === 8000)
ok('the preview throttle is still 1 s', NOTE_PREVIEW_MIN_MS === 1000)
const stageCards = [{ id: 'n1' }]
ok('the stage would stop a 200 KB+ preview',
  notePreviewDecision({ cards: stageCards, bytes: NOTE_PREVIEW_MAX_BYTES + 1, now: 10000 }).reason === 'too-large')
ok('the stage would stop after 8 s',
  notePreviewDecision({ cards: stageCards, startedAt: 1000, now: 9000 }).reason === 'time-limit')
ok('the stage would throttle a second within one second',
  notePreviewDecision({ cards: stageCards, lastAt: 9500, now: 10000 }).reason === 'throttled')
ok('the cards travel as their JSON byte weight', notePreviewBytes(stageCards) > 0)

/* ------------------------------------------------ 4. rendered stage -- */

clearNoteTasks()
const savedHtml = stageMarkup()
ok('with no task the stage shows the saved page', savedHtml.includes('正在读取笔记…'), savedHtml.slice(0, 400))
ok('the saved stage has no live status line', !savedHtml.includes('data-note-task'), savedHtml.slice(0, 300))
ok('the saved stage keeps both views',
  savedHtml.includes('>全程</button>') && savedHtml.includes('>精品</button>'), savedHtml.slice(0, 500))
ok('the stage footer is always on screen',
  savedHtml.includes('md-note-stage-footer') && savedHtml.includes('查看日志')
  && savedHtml.includes('生成本章笔记'), savedHtml.slice(-500))
ok('the log button waits for a task id',
  /<button[^>]*disabled=""[^>]*>查看日志<\/button>/u.test(savedHtml), savedHtml.slice(-500))
ok('the saved page can start a fresh generation',
  !/<button[^>]*disabled=""[^>]*>生成本章笔记<\/button>/u.test(savedHtml), savedHtml.slice(-500))
ok('print waits for the official page',
  /<button[^>]*disabled=""[^>]*>打印<\/button>/u.test(savedHtml), savedHtml.slice(0, 900))
ok('the footer stays outside the scrolling body',
  savedHtml.includes('md-note-stage-body')
  && savedHtml.indexOf('md-note-stage-body') < savedHtml.indexOf('md-note-stage-footer')
  && !savedHtml.slice(savedHtml.indexOf('md-note-stage-body'), savedHtml.indexOf('md-note-stage-footer'))
    .includes('查看日志'), savedHtml.slice(-700))

// A start in flight: a gated POST keeps the pending record on screen.
clearNoteTaskFlights()
clearNoteTasks()
let releaseStart = null
const gate = new Promise(resolve => { releaseStart = resolve })
const gatedTransport = recorder(async () => {
  await gate
  return response(202, { ok: true, taskId: 'task-gated' })
})
const gated = startNoteTaskFor('book', 'c04', { request: gatedTransport.request })
await Promise.resolve()
await Promise.resolve()
const pendingHtml = stageMarkup()
ok('a pending task starts the live stage', pendingHtml.includes('data-note-task="starting"'), pendingHtml.slice(0, 400))
ok('the pending stage says 正在提交生成任务',
  pendingHtml.includes(zh.noteStarting), pendingHtml.slice(0, 700))
ok('the pending stage does not show the saved page', !pendingHtml.includes('正在读取笔记…'))
ok('the pending stage footer is still fixed',
  pendingHtml.includes('md-note-stage-footer') && pendingHtml.includes('查看日志'))
ok('regeneration waits for the current job to settle',
  /<button[^>]*disabled=""[^>]*>生成本章笔记<\/button>/u.test(pendingHtml), pendingHtml.slice(-500))
releaseStart()
await gated
clearNoteTaskFlights()
clearNoteTasks()

// A start that failed: the saved page plus the Host's reason and a retry.
const failingTransport = recorder(() => response(409, { code: 'need-prefix', message: '先做前缀' }))
await startNoteTaskFor('book', 'c04', { request: failingTransport.request }).catch(() => {})
const failedHtml = stageMarkup()
ok('a failed start keeps the saved page readable',
  failedHtml.includes('正在读取笔记…') && failedHtml.includes(zh.noteErrorNeedPrefix), failedHtml.slice(0, 800))
ok('a failed start offers a retry on the tab',
  failedHtml.includes('md-note-stage-retry') && failedHtml.includes('>重试</button>'), failedHtml.slice(0, 900))
ok('a failed start allows a fresh generation from the footer',
  !/<button[^>]*disabled=""[^>]*>生成本章笔记<\/button>/u.test(failedHtml), failedHtml.slice(-500))
ok('a failed start never renders the live status line',
  !failedHtml.includes('data-note-task="failed"') && !failedHtml.includes('data-note-task="starting"'),
  failedHtml.slice(0, 300))

// The live preview is the same self-contained, sandboxed frame as the page.
const liveFrame = renderToStaticMarkup(createElement(NoteViewFrame, {
  html: '<!doctype html><p>live</p>', title: zh.notePreviewTitle, fill: true,
}))
ok('the live preview is the existing sandboxed frame',
  liveFrame.includes('class="md-print-frame md-note-view-frame"')
  && liveFrame.includes('sandbox="allow-scripts allow-modals"')
  && !liveFrame.includes('allow-same-origin')
  && /srcDoc="&lt;!doctype html&gt;&lt;p&gt;live&lt;\/p&gt;"/u.test(liveFrame), liveFrame.slice(0, 300))
ok('the live preview takes the height its stage leaves',
  liveFrame.includes('height:auto') && liveFrame.includes('flex:1 1 auto'), liveFrame.slice(0, 300))
ok('the preview pause copy covers every reason',
  notePreviewPauseText('too-large') === zh.notePreviewPausedSize
  && notePreviewPauseText('time-limit') === zh.notePreviewPausedTime
  && notePreviewPauseText('preview-failed') === zh.notePreviewPausedFailed
  && notePreviewPauseText('task-failed') === zh.notePreviewPausedTask, true)

// A generic Host failure is still one readable sentence.
ok('a generic failure keeps the Host message',
  noteTaskFailureText({ key: 'noteErrorGeneric', detail: 'kaput' }).includes('kaput'))
ok('an empty generic failure is not blank',
  noteTaskFailureText({ key: 'noteErrorGeneric', detail: '' }).includes(zh.noteErrorUnknown))
ok('a missing failure maps to no copy', noteTaskFailureText(null) === '')

/* -------------------------------------------------- 5. the stage source -- */

const stageStart = viewText.indexOf('function NoteViewStage')
const stageText = stageStart < 0 ? '' : viewText.slice(stageStart)
ok('the stage reads the chapter task from the store',
  stageText.includes('getNoteTask(bookId, code)') && stageText.includes('subscribeNoteTask('), true)
ok('the stage polls the Host task',
  stageText.includes('listNoteTask(taskId)') && stageText.includes('noteTaskNextDelay(next)'), true)
ok('the stage renders accumulated cards through note-preview',
  stageText.includes('postNotePreview(bookId, code, cards)') && stageText.includes('h(NoteViewFrame'), true)
ok('the stage renders every Host status',
  ['noteStarting', 'noteWaiting', 'noteRunning', 'noteDone', 'noteFailed']
    .every(key => stageText.includes(`format('${key}')`)), true)
ok('the stage shows elapsed time and the card count',
  stageText.includes("format('noteElapsed', { s: seconds })")
  && stageText.includes("format('noteCards', { n: cards.length })"), true)
ok('the done task reads the official page and not the preview',
  /if \(!active \|\| !done\) return undefined/u.test(stageText)
  && /if \(!active \|\| mode !== 'saved'\) return undefined/u.test(stageText)
  && stageText.includes('fetchNoteHtml(bookId, code, view)'), true)
ok('the done task drops the page cached before the task',
  stageText.includes('forgetNoteHtml(bookId, code)'), true)
ok('the stage footer is the fixed band over a scrolling body',
  stageText.includes('md-note-stage-body') && stageText.includes('md-note-stage-footer')
  && viewText.includes("flex: '0 0 auto'") && viewText.includes("overflowY: 'auto'"), true)
ok('the log reads through listNoteTask log=1 and the 12k cut',
  stageText.includes('listNoteTask(taskId, { log: true })') && stageText.includes('noteLogText('), true)
ok('retry forgets both the stored and adapter task before starting again',
  (() => {
    const cleared = stageText.indexOf('clearNoteTask(bookId, code)')
    const forgotten = stageText.indexOf('forgetNoteTask(bookId, code)', cleared)
    const restarted = stageText.indexOf('startNoteTaskFor(bookId, code)', forgotten)
    return cleared >= 0 && forgotten > cleared && restarted > forgotten
  })(), stageText.indexOf('startNoteTaskFor(bookId, code)'))
ok('the retry action is offered by the footer too',
  stageText.includes('md-note-stage-generate') && stageText.includes("format('noteGenerate')"), true)
ok('the live stage writes no storage',
  !/localStorage|sessionStorage/u.test(viewCode), true)
const stageKeys = [...viewText.matchAll(/format\('([^']+)'/gu)].map(match => match[1])
ok('every copy key the stage uses already exists',
  stageKeys.every(key => typeof zh[key] === 'string' && typeof en[key] === 'string'),
  stageKeys.filter(key => typeof zh[key] !== 'string' || typeof en[key] !== 'string'))

/* --------------------------------------------------- 6. the entry -- */

const tabEntry = renderToStaticMarkup(createElement(NoteTaskButton, {
  bookId: 'book', code: 'c04', onOpen: () => {},
}))
ok('an opener turns the entry into a tab action',
  tabEntry.includes('data-note-task-tab="true"') && !tabEntry.includes('md-note-task-panel'), tabEntry.slice(0, 400))
ok('the tab entry is not a dialog trigger',
  !tabEntry.includes('aria-haspopup') && !tabEntry.includes('aria-expanded'), tabEntry.slice(0, 400))
ok('the tab entry keeps the exact chapter-notes copy',
  tabEntry.includes(zh.noteGenerate), tabEntry.slice(0, 400))
const controlledTabEntry = renderToStaticMarkup(createElement(NoteTaskButton, {
  bookId: 'book', code: 'c04', open: true, onToggle: () => {}, onOpen: () => {},
}))
ok('an open controlled entry with an opener mounts no panel',
  !controlledTabEntry.includes('md-note-task-panel'), controlledTabEntry.slice(0, 400))
ok('without an opener the N2c panel is unchanged',
  renderToStaticMarkup(createElement(NoteTaskButton, {
    bookId: 'book', code: 'c04', open: true, onToggle: () => {},
  })).includes('md-note-task-panel'))

const buttonStart = panelText.indexOf('function NoteTaskButton')
const buttonText = buttonStart < 0 ? '' : panelText.slice(buttonStart)
ok('the entry opens the tab before it starts the task',
  buttonText.indexOf('openTab()') >= 0
  && buttonText.indexOf('startForTab()') > buttonText.indexOf('openTab()'), buttonText.slice(0, 500))
ok('the entry starts through the tab store',
  buttonText.includes('startNoteTaskFor(props.bookId, props.code)'), true)
ok('the entry maps a failed start beside the button',
  buttonText.includes('noteTaskError(reason)') && buttonText.includes('noteTaskFailureText(startError)'), true)
ok('the entry only starts the task once open',
  /if \(openTab !== null\) \{[\s\S]{0,220}openTab\(\)[\s\S]{0,120}startForTab\(\)/u.test(buttonText), true)
ok('the entry keeps no second task panel for the tab branch',
  (() => {
    const tabBranch = buttonText.indexOf('if (openTab !== null) {')
    const tabReturn = buttonText.indexOf('md-note-task-entry md-note-task-entry-tab')
    const panelAt = buttonText.indexOf('h(NoteTaskPanel')
    return tabBranch >= 0 && tabReturn > tabBranch && panelAt > tabReturn
  })(), [buttonText.indexOf('if (openTab !== null) {'), buttonText.indexOf('h(NoteTaskPanel')])

/* ------------------------------------------------- 7. the wiring -- */

const readerBar = readerText.indexOf("className: 'md-reader-bar'")
const readerSubbar = readerText.indexOf("className: 'md-reader-subbar'")
const readerBarText = readerBar < 0 || readerSubbar < 0 ? readerText : readerText.slice(readerBar, readerSubbar)
const readerButtonStart = readerBarText.indexOf('h(NoteTaskButton, {')
const readerButtonText = readerButtonStart < 0 ? '' : readerBarText.slice(readerButtonStart, readerButtonStart + 500)
ok('the 100% bar hands the entry the notebook tab opener',
  readerButtonText.includes('onOpen: props.onOpenNotebook,'), readerButtonText.slice(0, 400))
ok('the 100% bar still only shows the entry on a chapter PDF',
  readerText.includes('chapterDocument && props.wholeBook !== true'), true)

const notesRowStart = sideText.indexOf('const notesRow = chapterDocument')
const notesRowText = notesRowStart < 0 ? '' : sideText.slice(notesRowStart, sideText.indexOf('const groupContent = {', notesRowStart))
ok('the side notes row hands the task entry the pane opener',
  notesRowText.includes('h(NoteTaskButton,')
  && notesRowText.includes('onOpen: openNotebook,')
  && sideText.includes("const openNotebook = typeof props.onOpenNotebook === 'function' ? props.onOpenNotebook : null"),
  notesRowText.slice(0, 500))
ok('the side row keeps the right column on the old panel',
  notesRowText.includes("open: activeNotesPanel === 'task'")
  && notesRowText.includes("onToggle: () => toggleNotesPanel('task')"), notesRowText.slice(0, 600))
ok('the page hands the reader bar the same notebook opener it gives the strip',
  (paneText.match(/onOpenNotebook: \(\) => openNotebook\(chapter\.focus === 1 \? 1 : 0\)/gu) ?? []).length >= 2,
  (paneText.match(/onOpenNotebook: \(\) => openNotebook\(chapter\.focus === 1 \? 1 : 0\)/gu) ?? []).length)
ok('the split pane threads its opener through the side viewer',
  splitText.includes('onOpenNotebook: () => props.onOpenNotebook(props.index)'), true)
ok('both notebook stages read the store instead of taking task props',
  !/NoteViewStage, \{[^}]*taskId/u.test(splitText)
  && !/NoteViewStage, \{[^}]*taskId/u.test(paneText), true)

/* ------------------------------------------------------- 8. summary -- */

console.log(`\n${checks} checks`)
if (checks < 60) {
  console.log('FAIL  fewer than 60 checks')
  process.exitCode = 1
}
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exitCode = 1
}
