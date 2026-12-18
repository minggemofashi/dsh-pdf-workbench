/**
 * B2 (2026-12-11): 「生成本章笔记」draws its generation in the notebook tab.
 *
 *   node test/note-live-tab.test.mjs
 *
 * Boss's pick: one press on the reader/side entry lights the 笔记 tab and
 * starts the chapter task there, the same tab renders the accumulating cards
 * as the throttled `note-preview` page, and when the task ends it becomes the
 * official 全部 / 节选 page. Plain Node only:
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
 *      shared sandboxed frame, the always-present footer, and the running
 *      progress zone (elapsed · chars / lines) shown before the first card;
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
  NoteStageProgress,
  NoteStageWarnings,
  NoteViewFrame,
  NoteViewStage,
  notePreviewPauseText,
  noteProgressOf,
  noteProgressText,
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
  && JSON.stringify(startTransport.calls[0].body) === JSON.stringify({ kind: 'generate', book: 'book 1', code: 'c/01', replace: true, choice: { mode: 'follow' } }),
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

// Same chapter while the job is still live: the adapter reads it once and
// joins it, so no second POST (2026-12-13: the read is what distinguishes a
// live job from a finished one — a finished one is replaced, which is the
// 「点生成笔记没反应」 fix).
const liveTransport = recorder((index, method) => (method === 'GET'
  ? response(200, { ok: true, task: { id: 'task-live', state: 'running' } })
  : response(202, { ok: true, taskId: 'task-live' })))
await startNoteTaskFor('book 1b', 'c/01', { request: liveTransport.request })
const liveCalls = liveTransport.calls.length
await startNoteTaskFor('book 1b', 'c/01', { request: liveTransport.request })
ok('starting the same chapter again joins the live task',
  liveTransport.calls.length === liveCalls + 1
  && liveTransport.calls[liveCalls].method === 'GET'
  && liveTransport.calls.filter(call => call.method === 'POST').length === 1
  && getNoteTask('book 1b', 'c/01').taskId === 'task-live',
  liveTransport.calls)

// 2026-12-13: the record carries the scope the start asked for, so the stage's
// 重试 re-issues the same request (this section, not the whole chapter) instead
// of re-deciding whether to generate at all.
const sectionStore = recorder(() => response(202, { ok: true, taskId: 'task-sec' }))
await startNoteTaskFor('book 5', 'c05', { request: sectionStore.request, section: ' s-2.1 ' })
ok('the record keeps the section scope for a retry',
  getNoteTask('book 5', 'c05').section === 's-2.1'
  && sectionStore.calls[0].body.section === 's-2.1', getNoteTask('book 5', 'c05'))
const sectionFails = recorder(() => response(409, { ok: false, code: 'no-ocr', message: '扫描件' }))
await startNoteTaskFor('book 6', 'c06', { request: sectionFails.request, section: 's-3.1' }).catch(() => {})
ok('a failed section start keeps its scope and its error',
  getNoteTask('book 6', 'c06').section === 's-3.1'
  && getNoteTask('book 6', 'c06').taskId === ''
  && getNoteTask('book 6', 'c06').error !== null, getNoteTask('book 6', 'c06'))
const wholeStore = recorder(() => response(202, { ok: true, taskId: 'task-whole2' }))
await startNoteTaskFor('book 7', 'c07', { request: wholeStore.request })
ok('a whole-chapter record has no section scope', getNoteTask('book 7', 'c07').section === '')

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
// 2026-12-13: the footer's three notebook actions are circles now, so their name
// lives in `aria-label`; the disable rule is still read off the button's tag.
const rebuildTag = html => [...html.matchAll(/<button[^>]*>/gu)]
  .map(match => match[0])
  .find(tag => tag.includes(`aria-label="${zh.noteRebuild}"`)) ?? ''
ok('with no task the stage shows the saved page', savedHtml.includes('正在读取笔记…'), savedHtml.slice(0, 400))
ok('the saved stage has no live status line', !savedHtml.includes('data-note-task'), savedHtml.slice(0, 300))
ok('the saved stage keeps both views',
  savedHtml.includes('>全部</button>') && savedHtml.includes('>节选</button>'), savedHtml.slice(0, 500))
ok('the stage footer is always on screen and holds the three notebook actions',
  savedHtml.includes('md-note-stage-footer') && savedHtml.includes(zh.noteOrganize)
  && savedHtml.includes(zh.noteRebuild) && savedHtml.includes(zh.insightsDelete), savedHtml.slice(-500))
ok('the old log toggle and generate button left the footer',
  !savedHtml.includes('查看日志') && !savedHtml.includes('生成本章笔记'), savedHtml.slice(-500))
ok('the saved page can start a fresh generation through 重建',
  rebuildTag(savedHtml) !== '' && !rebuildTag(savedHtml).includes('disabled'), savedHtml.slice(-500))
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
ok('the pending stage shows the progress zone instead of a blank middle',
  pendingHtml.includes('md-note-stage-progress') && pendingHtml.includes('data-note-progress="waiting"')
  && pendingHtml.includes('<progress'), pendingHtml.slice(0, 1000))
ok('the progress zone states the phase in one big line',
  pendingHtml.includes('font-size:20px') && pendingHtml.includes(zh.noteStarting), pendingHtml.slice(0, 1000))
ok('the pending stage footer is still fixed',
  pendingHtml.includes('md-note-stage-footer') && pendingHtml.includes(zh.noteOrganize))
ok('重建 waits for the current job to settle',
  rebuildTag(pendingHtml) !== '' && rebuildTag(pendingHtml).includes('disabled'), pendingHtml.slice(-500))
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
  !/<button[^>]*disabled=""[^>]*>重建<\/button>/u.test(failedHtml), failedHtml.slice(-500))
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
// 2026-12-11: the live preview is the same Host page, so it follows the shell
// palette exactly like the official one; the stage passes one `dark` to both.
const themedLive = renderToStaticMarkup(createElement(NoteViewFrame, {
  html: '<!doctype html>\n<html lang="zh"><body>live</body></html>',
  title: zh.notePreviewTitle, fill: true, dark: true,
}))
ok('a dark shell stamps the live preview page',
  /data-theme=&quot;dark&quot;/u.test(themedLive), themedLive.slice(0, 400))
const lightLive = renderToStaticMarkup(createElement(NoteViewFrame, {
  html: '<!doctype html>\n<html lang="zh"><body>live</body></html>',
  title: zh.notePreviewTitle, fill: true,
}))
ok('the live preview stays light when told nothing',
  /data-theme=&quot;light&quot;/u.test(lightLive), lightLive.slice(0, 400))
ok('the preview pause copy covers every reason',
  notePreviewPauseText('too-large') === zh.notePreviewPausedSize
  && notePreviewPauseText('time-limit') === zh.notePreviewPausedTime
  && notePreviewPauseText('preview-failed') === zh.notePreviewPausedFailed
  && notePreviewPauseText('task-failed') === zh.notePreviewPausedTask, true)

/* ------------------------------------- 4b. live progress (B2-fix) -- */

const liveProgress = noteProgressOf({ progress: { chars: 18_400, lines: 320, cards: 2, updatedAt: 5 } })
ok('a polled task maps its progress to chars/lines',
  liveProgress !== null && liveProgress.chars === 18_400 && liveProgress.lines === 320, liveProgress)
ok('a task without progress maps to null',
  noteProgressOf({}) === null && noteProgressOf({ progress: null }) === null
  && noteProgressOf({ progress: { chars: 'x' } }) === null && noteProgressOf(null) === null)
ok('progress rounds a fractional Host value instead of rendering NaN',
  noteProgressOf({ progress: { chars: 10.6, lines: 2.2 } }).chars === 11
  && noteProgressOf({ progress: { chars: 10.6, lines: 2.2 } }).lines === 2)
ok('a running generation shows elapsed seconds and the received text',
  noteProgressText({ chars: 18_400, lines: 320 }, 120) === '已用时 120 秒 · 已接收 18400 字 / 320 行',
  noteProgressText({ chars: 18_400, lines: 320 }, 120))
ok('before the model speaks the line still shows the elapsed time',
  noteProgressText(null, 120) === '已用时 120 秒', noteProgressText(null, 120))
ok('a fresh task with nothing to report renders no empty line',
  noteProgressText(null, 0) === '', noteProgressText(null, 0))
ok('a new poll changes the line the tab renders',
  noteProgressText({ chars: 10, lines: 1 }, 2) !== noteProgressText({ chars: 20, lines: 2 }, 3))
ok('the two new copy keys are paired in both languages',
  typeof zh.noteProgressChars === 'string' && typeof en.noteProgressChars === 'string'
  && typeof zh.noteProgressLines === 'string' && typeof en.noteProgressLines === 'string', {
    zhChars: zh.noteProgressChars,
    enChars: en.noteProgressChars,
    zhLines: zh.noteProgressLines,
    enLines: en.noteProgressLines,
  })

const runningZone = renderToStaticMarkup(createElement(NoteStageProgress, {
  title: zh.noteRunning,
  line: noteProgressText({ chars: 18_400, lines: 320 }, 120),
  live: true,
}))
ok('a running zone renders the elapsed time and the received text',
  runningZone.includes('已用时 120 秒 · 已接收 18400 字 / 320 行')
  && runningZone.includes(zh.noteRunning), runningZone)
ok('the running zone is a live region with an indeterminate bar',
  runningZone.includes('aria-live="polite"') && runningZone.includes('data-note-progress="live"')
  && runningZone.includes('<progress'), runningZone)
const waitingZone = renderToStaticMarkup(createElement(NoteStageProgress, {
  title: zh.noteWaiting,
  line: '',
  live: false,
}))
ok('a waiting zone with no progress still shows the state and the bar',
  waitingZone.includes(zh.noteWaiting) && waitingZone.includes('data-note-progress="waiting"')
  && waitingZone.includes('<progress') && !waitingZone.includes('data-note-progress-meta'), waitingZone)

// A finished generation may skip a handful of cards whose address was not in
// the chapter source (N2 tolerance): the tab says how many and names the first
// three; the full list stays in the task log.
const skippedMarkup = renderToStaticMarkup(createElement(NoteStageWarnings, {
  warnings: [
    { line: 51, address: 'proof-thm-2.3.2', code: 'unknown-address' },
    { line: 52, address: 'proof-lem-2.3.4', code: 'unknown-address' },
    { line: 53, address: 'proof-lem-2.4.3', code: 'unknown-address' },
    { line: 54, address: 'proof-thm-4.1.1', code: 'unknown-address' },
  ],
}))
ok('a finished task names how many cards it skipped',
  skippedMarkup.includes(zh.noteSkippedCards.replace('{n}', '4'))
  && skippedMarkup.includes('data-note-warnings="4"'), skippedMarkup)
ok('the skipped-card line lists at most three addresses',
  skippedMarkup.includes('proof-thm-2.3.2') && skippedMarkup.includes('proof-lem-2.3.4')
  && skippedMarkup.includes('proof-lem-2.4.3') && !skippedMarkup.includes('proof-thm-4.1.1'),
  skippedMarkup)
ok('nothing skipped renders no warning line',
  renderToStaticMarkup(createElement(NoteStageWarnings, { warnings: [] })) === ''
  && renderToStaticMarkup(createElement(NoteStageWarnings, { warnings: [null, { address: '' }] })) === '')
ok('the skipped-card copy key is paired in both languages',
  typeof zh.noteSkippedCards === 'string' && typeof en.noteSkippedCards === 'string'
  && zh.noteSkippedCards.includes('{n}') && en.noteSkippedCards.includes('{n}'),
  { zh: zh.noteSkippedCards, en: en.noteSkippedCards })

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
ok('the stage hands the shell palette to both note frames',
  stageText.includes('const dark = useThemeDark()')
  && (stageText.match(/fill: fill \|\| fullColumn \|\| integrated,\s*\n\s*dark,/gu) ?? []).length === 2, stageText.slice(0, 500))
ok('a ready reader-shell page is integrated in both layouts: full bleed, no old bar/footer, its own page carries the controls',
  stageText.includes('const fullColumn = props.fullColumn === true')
  && stageText.includes("const readerShell = page.state === 'ready' && typeof page.html === 'string'")
  && stageText.includes("&& page.html.includes('data-pdfdesk-reader')")
  && stageText.includes("const integrated = (readerShell || (hadShell && page.state === 'loading'))")
  && stageText.includes("&& (mode === 'saved' || mode === 'task')")
  && /style: integrated\s*\n\s*\? \{ \.\.\.STAGE_FILL_STYLE, gap: '0px', padding: '0px' \}/u.test(stageText)
  && stageText.includes("integrated ? null : h('div', { className: 'md-note-stage-bar'")
  && stageText.includes("integrated ? null : h('div', { className: 'md-settings-actions md-note-stage-footer'")
  && stageText.includes("'data-integrated': integrated ? 'true' : undefined")
  && !stageText.includes('const immersive = fullColumn'))
ok('the stage syncs host controls + manage state into the page and accepts its view/gallery/process/manage intents',
  stageText.includes("type: 'pdfdesk:note-host'") && stageText.includes('full: integrated === true,')
  && stageText.includes('layout: fullColumn ? \'column\' : \'pane\'')
  && stageText.includes('manage: typeof hostManage') && stageText.includes('const hostManage = {')
  && stageText.includes("message.type === 'pdfdesk:note-view'")
  && stageText.includes("data.type === 'pdfdesk:note-host-action'")
  && ['organize', 'delete', 'fill-empty', 'fill-coverage', 'rebuild', 'summary-retry'].every(action => stageText.includes(`action === '${action}'`))
  && stageText.includes('runNotebookAction(') && stageText.includes('fillEmpty()') && stageText.includes('fillCoverage()')
  && stageText.includes('setView(message.view)') && stageText.includes('setProcessOpen(true)'))
ok('a running task keeps the note HTML mounted and sends phase/target/progress into the page instead of replacing it',
  stageText.includes("(mode === 'task' && page.state === 'ready')")
  && stageText.includes("type: 'pdfdesk:note-task'")
  && stageText.includes('scope:') && stageText.includes('sectionTitle:')
  && stageText.includes("data.type !== 'pdfdesk:note-task-action'")
  && stageText.includes('resumeDraft(task)'))
ok('the immersive stage itself cannot scroll around the first-screen iframe',
  stageText.includes("style: integrated ? { ...STAGE_BODY_STYLE, overflowY: 'hidden' } : STAGE_BODY_STYLE"))
ok('only the single-column call site marks fullColumn; the split stage is integrated by its reader-shell page, not by fullColumn',
  (viewText.match(/fullColumn: true/gu) ?? []).length === 0
  && readFileSync(new URL('../src/client/app/panes/reader.js', import.meta.url), 'utf8').includes('fullColumn: true')
  && readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8').includes('props.immersiveNote === true')
  && !readFileSync(new URL('../src/client/features/workspace/split.js', import.meta.url), 'utf8').includes('fullColumn'))
ok('the stage renders every Host status',
  ['noteStarting', 'noteWaiting', 'noteRunning', 'noteDone', 'noteFailed']
    .every(key => stageText.includes(`format('${key}')`)), true)
ok('the stage shows elapsed time and the card count',
  stageText.includes("format('noteElapsed', { s: seconds })")
  && stageText.includes("format('noteCards', { n: cardCount })"), true)
ok('the stage shows the no-card progress zone for starting/waiting/running',
  stageText.includes('const showProgress') && stageText.includes('cards.length === 0')
  && ["'starting'", "'waiting'", "'running'"].every(state => stageText.includes(`status === ${state}`)),
  stageText.slice(stageText.indexOf('const showProgress'), stageText.indexOf('const progressLine')))
ok('the progress line is rebuilt from every one-second poll',
  stageText.includes('noteProgressOf(task)') && stageText.includes('noteProgressText(progress, seconds)')
  && stageText.includes('setTask(next)'), true)
const progressZoneText = viewText.slice(viewText.indexOf('function NoteStageProgress'), viewText.indexOf('function NoteViewStage'))
ok('the progress zone announces its state and is inline-styled only',
  progressZoneText.includes("'aria-live': 'polite'") && progressZoneText.includes("h('progress'")
  && progressZoneText.includes("'data-note-progress'") && progressZoneText.includes('style: STAGE_PROGRESS_STYLE'),
  progressZoneText.slice(0, 300))
ok('the stage renders the progress zone component instead of a blank middle',
  stageText.includes('h(NoteStageProgress, {') && stageText.includes('line: progressLine')
  && stageText.includes('live: progress !== null'), true)
ok('the big progress line replaces the small status row instead of repeating it',
  stageText.includes("mode === 'task' && !showProgress"), true)
ok('the done stage renders the skipped-card line outside the progress zone',
  stageText.includes('noteSkippedOf(task)') && stageText.includes('h(NoteStageWarnings')
  && stageText.includes('skipped.length > 0')
  && stageText.indexOf('h(NoteStageWarnings') > stageText.indexOf("mode === 'task' && !showProgress"),
  stageText.slice(stageText.indexOf('const done'), stageText.indexOf('const retry')))
ok('the done task reads the official page and not the preview',
  /if \(!active \|\| !done\) return undefined/u.test(stageText)
  && /if \(!active \|\| mode !== 'saved'\) return undefined/u.test(stageText)
  && stageText.includes('fetchNoteHtml(bookId, code, view)'), true)
ok('the done task drops the page cached before the task',
  stageText.includes('forgetNoteHtml(bookId, code)'), true)
ok('the stage footer is the fixed band over a scrolling body',
  stageText.includes('md-note-stage-body') && stageText.includes('md-note-stage-footer')
  && viewText.includes("flex: '0 0 auto'") && viewText.includes("overflowY: 'auto'"), true)
ok('the summary reads through listNoteTask log=1 and the shared usage reader',
  stageText.includes('listNoteTask(taskId, { log: true })') && stageText.includes('noteUsageOf(log)'), true)
ok('the stage renders the one shared usage fold with its own retry',
  stageText.includes('h(NoteUsageSummary, {')
  && /state: summary\.state,[\s\S]{0,120}text: summary\.text,[\s\S]{0,80}code: summary\.code,[\s\S]{0,80}onRetry: retry,/u.test(stageText),
  stageText.slice(stageText.indexOf('h(NoteUsageSummary'), stageText.indexOf('h(NoteUsageSummary') + 300))
ok('retry forgets both the stored and adapter task before starting again',
  (() => {
    const cleared = stageText.indexOf('clearNoteTask(bookId, code)')
    const forgotten = stageText.indexOf('forgetNoteTask(bookId, code)', cleared)
    const restarted = stageText.indexOf('startNoteTaskFor(bookId, code', forgotten)
    return cleared >= 0 && forgotten > cleared && restarted > forgotten
  })(), stageText.indexOf('startNoteTaskFor(bookId, code'))
// 2026-12-13: a failed start is retried as the request it was — the section it
// named, not whatever the notebook says now (that made the retry a silent no-op
// on an unwritten chapter).
ok('retry re-issues the failed start and keeps its section scope',
  stageText.includes('const failedStart = ')
  && stageText.includes('if (failedStart || mode !== \'saved\')')
  && stageText.includes('startedSection === \'\' ? undefined : { section: startedSection }'), true)
ok('the rebuild action is offered by the footer too',
  stageText.includes('h(NoteNotebookActions,') && stageText.includes('onRebuild: retry'), true)
ok('the saved stage has no stop button', !savedHtml.includes('md-note-task-stop'), savedHtml.slice(-500))
ok('the stage offers the shared stop button only while the job is live',
  stageText.includes('const canStop = mode === \'task\'') && stageText.includes('h(NoteTaskStopButton,')
  && stageText.includes('onStop: stop') && stageText.includes('onError: stopFailed'), true)
ok('a poll that reports cancelled returns the tab to idle and forgets the dead job',
  stageText.includes("noteTaskStatus(next) === 'cancelled'")
  && stageText.includes('forgetNoteTask(bookId, code)')
  && stageText.includes('clearNoteTask(bookId, code)'), true)
ok('an unknown task keeps the record and shows the saved page under the interruption line', (() => {
  const start = stageText.indexOf('} catch (reason) {')
  const failed = stageText.indexOf('setPollFailure(noteTaskError(reason))', start)
  if (start < 0 || failed < 0) return false
  const block = stageText.slice(start, failed)
  const code = block.indexOf("reason.code === 'unknown-task'")
  const interrupted = block.indexOf('setInterrupted(noteTaskError(reason))')
  const forget = block.indexOf('forgetNoteTask(bookId, code)')
  const reset = block.indexOf('setTask(null)')
  return code >= 0 && interrupted > code && forget > interrupted && reset > forget
    && !block.includes('clearNoteTask(bookId, code)')
})(), stageText.slice(stageText.indexOf('} catch (reason) {'), stageText.indexOf('setPollFailure(noteTaskError(reason))')))
ok('a 404 switches the surface to the saved page without dropping the record or the result',
  stageText.includes("const mode = interrupted === null ? noteStageMode(record) : 'saved'")
  && stageText.includes('const [interrupted, setInterrupted] = useState(null)')
  && stageText.includes('setInterrupted(null)'), true)
ok('the interruption is rendered by the saved page\'s failure line',
  (() => {
    const start = stageText.indexOf('const failure =')
    const end = stageText.indexOf('const showMeta', start)
    return start >= 0 && end > start && stageText.slice(start, end).includes('interrupted')
  })(), stageText.slice(stageText.indexOf('const failure ='), stageText.indexOf('const showMeta')))
ok('a restored task shows its logged card count when it carries no preview cards',
  stageText.includes('const cardCount = cards.length > 0 ? cards.length : summary.cards')
  && stageText.includes('log.cards') && stageText.includes('stats.accepted'), true)
ok('a not-running stop is treated as already over, not as a failure', (() => {
  const start = stageText.indexOf('const stopFailed')
  if (start < 0) return false
  const block = stageText.slice(start, stageText.indexOf('let statusText', start))
  const handled = block.indexOf("reason.code === 'not-running'")
  const failed = block.indexOf('setPollFailure(noteTaskError(reason))')
  return handled >= 0 && failed > handled
})(), stageText.slice(stageText.indexOf('const stopFailed'), stageText.indexOf('const stopFailed') + 500))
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
// 2026-12-13: the entry's whole-chapter start is gated on the notebook already
// having a card (the store owns both the read and the start).
ok('the entry starts through the tab store once the chapter is written',
  buttonText.includes('startNoteTaskIfWritten(props.bookId, props.code)'), true)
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
// 2026-12-14: the entry moved out of the top bar into the tool row's 笔记 block,
// which sits *inside* the subbar block — the bar itself no longer mounts it.
const readerButtonStart = readerBarText.indexOf('h(NoteTaskButton, {')
const readerButtonText = readerButtonStart < 0 ? '' : readerBarText.slice(readerButtonStart, readerButtonStart + 500)
ok('the top bar no longer mounts the entry', readerButtonText === '')
ok('the tool row only keeps the open-notes entry and hands it the notebook tab opener',
  !readerText.includes('h(NoteTaskButton,')
  && /h\(NoteViewButton, \{[\s\S]{0,300}?onOpen: props\.onOpenNotebook,/u.test(readerText),
  readerText.slice(readerText.indexOf("'data-label': format('noteGroup')"), readerText.indexOf("'data-label': format('noteGroup')") + 400))
ok('the 100% bar still only shows the entry on a chapter PDF',
  readerText.includes('chapterDocument && props.wholeBook !== true'), true)

const notesRowStart = sideText.indexOf('const notesRow = chapterDocument')
const notesRowText = notesRowStart < 0 ? '' : sideText.slice(notesRowStart, sideText.indexOf('const groupContent = {', notesRowStart))
ok('the side notes row only keeps the open entry and hands it the pane opener',
  !notesRowText.includes('h(NoteTaskButton,')
  && notesRowText.includes('h(NoteViewButton,')
  && notesRowText.includes('onOpen: openNotebook,')
  && sideText.includes("const openNotebook = typeof props.onOpenNotebook === 'function' ? props.onOpenNotebook : null"),
  notesRowText.slice(0, 500))
ok('the side row keeps the right column on the notes panel',
  notesRowText.includes("open: activeNotesPanel === 'view'")
  && notesRowText.includes("onToggle: () => toggleNotesPanel('view')"), notesRowText.slice(0, 600))
// Boss 2026-12-11 20:3x: the 100% reader bar and a split pane's notes row open
// the notebook beside the document in the *other* half, while the pane's `＋`
// menu keeps it in its own strip (the lead asked for only these two patterns
// to follow the other-half semantics).
ok('the tab strip keeps the beside-document opener while the reader bar enters the whole-column notes page',
  (paneText.match(/onOpenNotebook: \(\) => openNotebook\(chapter\.focus === 1 \? 0 : 1\)/gu) ?? []).length >= 1
  && paneText.includes('onOpenNotebook: () => openNotebookFull()')
  && paneText.includes('const openNotebookFull = () =>'))
ok('the split pane threads its opener through the side viewer',
  splitText.includes('onOpenNotebook: () => props.onOpenNotebook(props.index === 0 ? 1 : 0)'), true)
ok('both notebook stages read the store instead of taking task props',
  !/NoteViewStage, \{[^}]*taskId/u.test(splitText)
  && !/NoteViewStage, \{[^}]*taskId/u.test(paneText), true)

/* ------------------------------------------------------- 8. summary -- */
// 2026-12-14 (片 E): the Host writes a computed summary on every finished
// generation, so a failed model paragraph must not hide it — the sentence is
// shown and only the code rides along for the log.
ok('a computed summary outranks the failed-paragraph state',
  /state: usage\.text !== '' \? 'ready' : \(usage\.error !== null \? 'error' : 'empty'\)/u.test(stageText))
ok('the failed-paragraph copy is no longer what the note page shows first',
  !/state: usage\.error !== null \? 'error'/u.test(stageText))

console.log(`\n${checks} checks`)
if (checks < 60) {
  console.log('FAIL  fewer than 60 checks')
  process.exitCode = 1
}
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exitCode = 1
}
