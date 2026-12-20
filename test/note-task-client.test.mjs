/**
 * N2c: the chapter-notes task adapter, the reader-bar panel and its seams.
 *
 *   node test/note-task-client.test.mjs
 *
 * Plain Node. The pure policy functions (status, error mapping, preview
 * throttle, log cut, elapsed) are called directly; the HTTP adapter is driven
 * through an injected transport (no route, no network); the panel's iframe and
 * button are rendered with `react-dom/server`; and the wiring that cannot run
 * without a browser (the reader bar, the sandbox flags, the no-localStorage and
 * no-notebook-write promises) is read at the source seam.
 *
 * The Host half has its own `test/note-task.test.mjs`; this file is the client
 * half and keeps a distinct name so the two can run side by side.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/note-task-client
 */
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  NoteCoverageLine,
  NoteNotebookActions,
  NotePreviewFrame,
  NoteTaskButton,
  NoteTaskPanel,
  NoteTaskStopButton,
  NoteUsageSummary,
  noteCoverageFill,
  noteCoverageOf,
  noteTaskSection,
  noteTaskFailureText,
  noteUsageErrorText,
  noteUsageOf,
} from '../src/client/features/notes/panel.js'
import {
  cancelNoteTask,
  clearNoteTaskFlights,
  forgetNoteTask,
  listNoteTask,
  noteCardHasGuide,
  noteCardPruned,
  noteFillEmptyReady,
  noteFillableAddresses,
  noteLogText,
  notePreviewBytes,
  notePreviewDecision,
  notePreviewKey,
  noteSourceGate,
  noteSourceGateDelay,
  noteSourceGateKey,
  noteSourceGateOpen,
  noteTaskElapsed,
  noteTaskError,
  noteTaskNextDelay,
  noteTaskStatus,
  postNotePreview,
  startNoteTask,
  NOTE_LOG_MAX_CHARS,
  NOTE_POLL_MS,
  NOTE_PREVIEW_MAX_BYTES,
  NOTE_PREVIEW_MAX_MS,
  NOTE_PREVIEW_MIN_MS,
  NOTE_SOURCE_BUSY_MS,
  NOTE_SOURCE_POLL_MS,
} from '../src/client/features/notes/task.js'
import { NoteProcessDialog, NoteProcessPanel, phaseLabel, stageSeconds } from '../src/client/features/notes/process.js'
import { getNoteTask, startNoteTaskFor, startNoteTaskIfWritten } from '../src/client/features/notes/task-store.js'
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

useDictionary(zh)

/* ------------------------------------------------------------ 1. status -- */

ok('no task is idle', noteTaskStatus(null) === 'idle')
ok('waiting is waiting', noteTaskStatus({ state: 'waiting' }) === 'waiting')
ok('running is running', noteTaskStatus({ state: 'running' }) === 'running')
ok('done is done', noteTaskStatus({ state: 'done' }) === 'done')
ok('failed is failed', noteTaskStatus({ state: 'failed' }) === 'failed')
ok('cancelled is its own terminal state', noteTaskStatus({ state: 'cancelled' }) === 'cancelled')
ok('an unknown Host state keeps polling as running',
  noteTaskStatus({ state: 'queued' }) === 'running')
ok('a task with no state is waiting', noteTaskStatus({}) === 'waiting')
ok('poll delay is one second while waiting', noteTaskNextDelay({ state: 'waiting' }) === NOTE_POLL_MS)
ok('poll delay is one second while running', noteTaskNextDelay({ state: 'running' }) === NOTE_POLL_MS)
ok('done stops the poll', noteTaskNextDelay({ state: 'done' }) === 0)
ok('failed stops the poll', noteTaskNextDelay({ state: 'failed' }) === 0)
ok('cancelled stops the poll', noteTaskNextDelay({ state: 'cancelled' }) === 0)
ok('no task yet still polls', noteTaskNextDelay(null) === NOTE_POLL_MS)

/* --------------------------------------------------------- 2. error copy -- */

ok('need-prefix maps to its own copy', noteTaskError({ code: 'need-prefix' }).key === 'noteErrorNeedPrefix')
ok('no-source maps to its own copy', noteTaskError({ code: 'no-source' }).key === 'noteErrorNoSource')
ok('no-ocr maps to its own copy', noteTaskError({ code: 'no-ocr' }).key === 'noteErrorNoOcr')
ok('no-text maps to its own copy', noteTaskError({ code: 'no-text' }).key === 'noteErrorNoText')
ok('missing-chapter maps to its own copy', noteTaskError({ code: 'missing-chapter' }).key === 'noteErrorMissing')
ok('timeout maps to its own copy', noteTaskError({ code: 'timeout' }).key === 'noteErrorTimeout')
// A task the Host no longer holds is "interrupted", not "failed": the notes are
// on disk and the reader must not be pushed into re-running it.
ok('unknown-task says the run was interrupted', noteTaskError({ code: 'unknown-task' }).key === 'noteErrorInterrupted')
ok('an unknown code keeps the Host message', (() => {
  const mapped = noteTaskError({ code: 'boom', message: 'kaput' })
  return mapped.key === 'noteErrorGeneric' && mapped.detail === 'kaput'
})())
ok('a bare timeout string is a timeout', noteTaskError('timeout').code === 'timeout')
ok('anything else is generic', noteTaskError(null).key === 'noteErrorGeneric')

/* ------------------------------------------------------- 3. preview key -- */

ok('no cards has no preview key', notePreviewKey([]) === '')
ok('one card has a key', notePreviewKey([{ id: 'n1' }]) === '1:n1')
ok('appending a card changes the key', notePreviewKey([{ id: 'n1' }, { id: 'n2' }]) === '2:n2')
ok('the same cards keep the same key',
  notePreviewKey([{ id: 'n1' }, { id: 'n2' }]) === notePreviewKey([{ id: 'n1' }, { id: 'n2' }]))
ok('a rewritten last card changes the key', (() => {
  const first = notePreviewKey([{ id: 'n1' }])
  const second = notePreviewKey([{ id: 'n2' }])
  return first !== second
})())
ok('a card without an id falls back to its shape', notePreviewKey([{ title: 'T' }]) === '1:T')
ok('same-length cards with different content still differ',
  notePreviewKey([{ address: { a: 'x' } }]) !== notePreviewKey([{ address: { a: 'y' } }]))

/* ------------------------------------------------------- 4. preview size -- */

ok('zero cards weigh nothing', notePreviewBytes([]) === 0)
ok('cards carry a positive byte weight', notePreviewBytes([{ id: 'n1', body: 'x' }]) > 0)
ok('the 200 KB constant is 204800', NOTE_PREVIEW_MAX_BYTES === 200 * 1024)
ok('the 8 s constant is 8000', NOTE_PREVIEW_MAX_MS === 8000)
ok('the throttle constant is 1000', NOTE_PREVIEW_MIN_MS === 1000)

/* -------------------------------------------------- 5. preview decision -- */

const CARDS = [{ id: 'n1' }]
const BASE = { cards: CARDS, key: '1:n1', lastKey: '', lastAt: 0, startedAt: 0, bytes: 10, now: 10000 }

ok('no cards waits', notePreviewDecision({ cards: [], now: 10000 }).reason === 'no-cards')
ok('new cards request a preview', notePreviewDecision(BASE).action === 'request')
ok('the same cards do not request again',
  notePreviewDecision({ ...BASE, lastKey: '1:n1' }).reason === 'no-new')
ok('the preview is throttled under one second',
  notePreviewDecision({ ...BASE, lastAt: 9500, now: 10000 }).reason === 'throttled')
ok('exactly one second is allowed',
  notePreviewDecision({ ...BASE, lastAt: 9000, now: 10000 }).action === 'request')
ok('a paused preview stays stopped',
  notePreviewDecision({ ...BASE, paused: true }).action === 'stop')
ok('a failed task stops the preview',
  notePreviewDecision({ ...BASE, failed: true }).reason === 'task-failed')
ok('204800 bytes is still allowed',
  notePreviewDecision({ ...BASE, bytes: NOTE_PREVIEW_MAX_BYTES }).action === 'request')
ok('204801 bytes stops the preview',
  notePreviewDecision({ ...BASE, bytes: NOTE_PREVIEW_MAX_BYTES + 1 }).reason === 'too-large')
ok('7999 ms is still allowed',
  notePreviewDecision({ ...BASE, startedAt: 1000, now: 8999 }).action === 'request')
ok('8000 ms stops the preview',
  notePreviewDecision({ ...BASE, startedAt: 1000, now: 9000 }).reason === 'time-limit')
ok('a finished task still gets one final preview after 8 s',
  notePreviewDecision({ ...BASE, startedAt: 1000, now: 9000, finished: true }).action === 'request')
ok('a finished task with no new cards quietly waits',
  notePreviewDecision({ ...BASE, lastKey: '1:n1', startedAt: 1000, now: 9000, finished: true }).reason === 'no-new')
ok('a missing key is derived from the cards',
  notePreviewDecision({ cards: CARDS, now: 10000 }).action === 'request')

/* ------------------------------------------------------------- 6. log cut -- */

ok('a short log is unchanged',
  noteLogText('a\nb').text === 'a\nb' && noteLogText('a\nb').truncated === false)
ok('an array log is joined', noteLogText(['a', 'b']).text === 'a\nb')
ok('a null log is empty', noteLogText(null).text === '' && noteLogText(null).total === 0)
ok('the default cap is 12000', NOTE_LOG_MAX_CHARS === 12000)
const longLog = 'x'.repeat(13000)
ok('a long log is cut to the default cap',
  noteLogText(longLog).text.length === NOTE_LOG_MAX_CHARS && noteLogText(longLog).truncated === true)
ok('the cut reports the original length', noteLogText(longLog).total === 13000)
ok('an explicit cap wins',
  noteLogText('abcdef', 3).text === 'abc' && noteLogText('abcdef', 3).truncated === true)
const objectLog = noteLogText({ format: 1, prompt: 'P', output: 'O', error: null })
ok('a support-log object is pretty-printed, not [object Object]',
  objectLog.text.includes('"prompt": "P"') && !objectLog.text.includes('[object Object]'), objectLog.text)
ok('a support-log object is still cut',
  noteLogText({ prompt: 'x'.repeat(13000) }).truncated === true)

/* --------------------------------------------------------- 7. elapsed -- */

ok('a task without a start time has no elapsed time', noteTaskElapsed(null) === 0)
ok('elapsed counts whole seconds',
  noteTaskElapsed({ startedAt: 1000, state: 'running' }, 6000) === 5)
ok('a finished task uses endedAt',
  noteTaskElapsed({ startedAt: 1000, endedAt: 9000, state: 'done' }, 20000) === 8)
ok('an ISO start time is accepted',
  noteTaskElapsed({ startedAt: '2026-12-11T05:00:00.000Z', endedAt: '2026-12-11T05:00:03.000Z' }) === 3)
ok('an invalid clock falls back to now without going negative',
  noteTaskElapsed({ startedAt: 1000 }, 0) >= 0)

/* ------------------------------------------------- 8. HTTP adapter: start -- */

clearNoteTaskFlights()
const startOk = recorder(() => response(202, { ok: true, taskId: 'task-1' }))
const startedId = await startNoteTask('book 1', 'c/01', { request: startOk.request })
ok('a successful start returns the Host task id', startedId === 'task-1')
ok('the start is a POST to note-task',
  startOk.calls.length === 1 && startOk.calls[0].method === 'POST' && startOk.calls[0].path === 'note-task',
  startOk.calls)
ok('the start body carries the chapter and kind', JSON.stringify(startOk.calls[0].body) === JSON.stringify({
  kind: 'generate',
  book: 'book 1',
  code: 'c/01',
  replace: true,
  choice: { mode: 'follow' },
}))
ok('every start asks the Host to replace the old guide blocks', startOk.calls[0].body.replace === true)

// N7e: the note page's 「生成本节」 starts the same job scoped to one section.
// `scope: 'section'` is the Host's switch for that window (and for limiting
// where the run may write); a body carrying only `section` was run as the whole
// chapter, which is the bug this pins (2026-12-14). Only a section adds either
// key, so the whole-chapter body stays byte-for-byte what it was.
const sectionOk = recorder(() => response(202, { ok: true, taskId: 'task-sec' }))
const sectionId = await startNoteTask('book-s1', 'c-s1', { request: sectionOk.request, section: ' s-4.1 ' })
ok('a section start returns the Host task id', sectionId === 'task-sec')
ok('a section start carries scope:section and the trimmed section',
  JSON.stringify(sectionOk.calls[0].body) === JSON.stringify({
    kind: 'generate',
    book: 'book-s1',
    code: 'c-s1',
    replace: true,
    choice: { mode: 'follow' },
    scope: 'section',
    section: 's-4.1',
  }), sectionOk.calls[0].body)
const blankSection = recorder(() => response(202, { ok: true, taskId: 'task-blank' }))
await startNoteTask('book-s2', 'c-s2', { request: blankSection.request, section: '   ' })
ok('a blank section posts no scope and no section, exactly the whole-chapter body',
  JSON.stringify(blankSection.calls[0].body) === JSON.stringify({
    kind: 'generate',
    book: 'book-s2',
    code: 'c-s2',
    replace: true,
    choice: { mode: 'follow' },
  })
  && blankSection.calls[0].body.scope === undefined
  && blankSection.calls[0].body.section === undefined, blankSection.calls[0].body)
const missingSection = recorder(() => response(202, { ok: true, taskId: 'task-nosec' }))
await startNoteTask('book-s3', 'c-s3', { request: missingSection.request })
ok('no section option posts neither scope nor section',
  missingSection.calls[0].body.scope === undefined
  && missingSection.calls[0].body.section === undefined, missingSection.calls[0].body)
// The whole-chapter path is stated byte-for-byte: an options object with no
// section must not grow a `scope` key either.
const wholeBody = recorder(() => response(202, { ok: true, taskId: 'task-whole-body' }))
await startNoteTask('book-s5', 'c-s5', { request: wholeBody.request })
const wholeOnly = recorder(() => response(202, { ok: true, taskId: 'task-whole-only' }))
await startNoteTask('book-s7', 'c-s7', { request: wholeOnly.request, section: '' })
ok('a whole-chapter body is exactly kind/book/code/replace, byte for byte',
  JSON.stringify(wholeBody.calls[0].body) === JSON.stringify({
    kind: 'generate',
    book: 'book-s5',
    code: 'c-s5',
    replace: true,
    choice: { mode: 'follow' },
  })
  && JSON.stringify(wholeOnly.calls[0].body) === JSON.stringify({
    kind: 'generate',
    book: 'book-s7',
    code: 'c-s7',
    replace: true,
    choice: { mode: 'follow' },
  }), [wholeBody.calls[0].body, wholeOnly.calls[0].body])
// 片 G: 「补齐缺的」 posts the same generate body plus the addresses it may
// write. The list is trimmed and de-duplicated; an absent, empty or non-array
// `only` adds no key at all, so every older body stays byte-for-byte the same.
const onlyBody = recorder(() => response(202, { ok: true, taskId: 'task-only' }))
await startNoteTask('book-o1', 'c-o1', { request: onlyBody.request, only: ['a', 'b', 'a', '  '] })
ok('only is trimmed and de-duplicated onto the generate body',
  JSON.stringify(onlyBody.calls[0].body) === JSON.stringify({
    kind: 'generate',
    book: 'book-o1',
    code: 'c-o1',
    replace: true,
    choice: { mode: 'follow' },
    only: ['a', 'b'],
  }), onlyBody.calls[0].body)
const emptyOnlyBody = recorder(() => response(202, { ok: true, taskId: 'task-empty-only' }))
await startNoteTask('book-o2', 'c-o2', { request: emptyOnlyBody.request, only: [] })
ok('an empty only adds no key, exactly the old whole-chapter body',
  JSON.stringify(emptyOnlyBody.calls[0].body) === JSON.stringify({
    kind: 'generate',
    book: 'book-o2',
    code: 'c-o2',
    replace: true,
    choice: { mode: 'follow' },
  }), emptyOnlyBody.calls[0].body)
const nonListOnly = recorder(() => response(202, { ok: true, taskId: 'task-non-list' }))
await startNoteTask('book-o3', 'c-o3', { request: nonListOnly.request, only: 'a' })
ok('a non-array only adds no key either',
  JSON.stringify(nonListOnly.calls[0].body) === JSON.stringify({
    kind: 'generate',
    book: 'book-o3',
    code: 'c-o3',
    replace: true,
    choice: { mode: 'follow' },
  }), nonListOnly.calls[0].body)
const onlySectionBody = recorder(() => response(202, { ok: true, taskId: 'task-only-section' }))
await startNoteTask('book-o4', 'c-o4', { request: onlySectionBody.request, section: ' s-2.1 ', only: ['a'] })
ok('a section fill keeps both the section scope and the address list',
  onlySectionBody.calls[0].body.scope === 'section'
  && onlySectionBody.calls[0].body.section === 's-2.1'
  && JSON.stringify(onlySectionBody.calls[0].body.only) === '["a"]', onlySectionBody.calls[0].body)
// A resumed failed/cancelled run carries its prior task id on the same body;
// blank ids leave every older request shape untouched.
const resumeBody = recorder(() => response(202, { ok: true, taskId: 'task-resume' }))
await startNoteTask('book-resume-a', 'c-resume-a', {
  request: resumeBody.request, resumeFrom: ' note-prior ', section: ' s-2.1 ', only: ['a'],
})
ok('resumeFrom is trimmed and travels with the same section/only body',
  resumeBody.calls[0].body.resumeFrom === 'note-prior'
  && resumeBody.calls[0].body.section === 's-2.1'
  && JSON.stringify(resumeBody.calls[0].body.only) === '["a"]', resumeBody.calls[0].body)
const blankResume = recorder(() => response(202, { ok: true, taskId: 'task-resume-blank' }))
await startNoteTask('book-resume-b', 'c-resume-b', { request: blankResume.request, resumeFrom: '   ' })
ok('a blank resumeFrom adds no key to the ordinary start body',
  !Object.prototype.hasOwnProperty.call(blankResume.calls[0].body, 'resumeFrom'), blankResume.calls[0].body)
// 「填入全文的空卡片」 is additive: it explicitly disables replacement and asks
// the Host for the whole-chapter fill mode. No section, no only list.
const fillEmptyBody = recorder(() => response(202, { ok: true, taskId: 'task-fill-empty' }))
await startNoteTask('book-fill-1', 'c-fill-1', { request: fillEmptyBody.request, fillEmpty: true })
ok('fillEmpty posts replace:false and fillEmpty:true for the whole chapter',
  JSON.stringify(fillEmptyBody.calls[0].body) === JSON.stringify({
    kind: 'generate',
    book: 'book-fill-1',
    code: 'c-fill-1',
    replace: false,
    choice: { mode: 'follow' },
    fillEmpty: true,
  }), fillEmptyBody.calls[0].body)
const ordinaryAfterFill = recorder(() => response(202, { ok: true, taskId: 'task-still-rebuild' }))
await startNoteTask('book-fill-2', 'c-fill-2', { request: ordinaryAfterFill.request })
ok('an ordinary start still rebuilds with replace:true and no fillEmpty',
  ordinaryAfterFill.calls[0].body.replace === true
  && ordinaryAfterFill.calls[0].body.fillEmpty === undefined, ordinaryAfterFill.calls[0].body)

// 「填入全文的空卡片」 enablement is proved from the chapter source and notebook,
// never guessed from the mere presence of a notebook. The eligible set mirrors
// the Host (theorem-like rows except exercises, proofs and their steps; never
// sections/figures/tables).
const fillSource = {
  theorems: [
    { id: 'thm-def-1', kind: 'def', title: '定义一' },
    { id: 'thm-ex-1', kind: 'ex', title: '例一' },
    { id: 'thm-exr-1', kind: 'exr', title: '习题一' },
    { id: 'def-prose-1', kind: 'def', title: '段落定义' },
  ],
  proofs: [{ id: 'proof-p-1', theoremId: 'thm-def-1', steps: [{ n: 1 }, { n: 2 }] }],
}
ok('the fillable address set excludes exercises and includes prose definitions, proofs and steps',
  JSON.stringify(noteFillableAddresses(fillSource)) === JSON.stringify([
    'thm-def-1', 'thm-ex-1', 'def-prose-1', 'proof-p-1', 'step-thm-def-1-1', 'step-thm-def-1-2',
  ]), noteFillableAddresses(fillSource))
const guideCard = (address, name, text, extra = {}) => ({
  address,
  blocks: [{ type: 'guide-card', fields: { name, ...(extra.fields ?? {}) }, ...(text === undefined ? {} : { text }) }],
  ...extra.card,
})
const fillNotebook = cards => ({ cards })
ok('an empty notebook has nothing to fill',
  noteFillEmptyReady(fillSource, fillNotebook([])) === false)
ok('a chapter with one guide-card and other missing eligible addresses is fillable',
  noteFillEmptyReady(fillSource, fillNotebook([
    guideCard('thm-def-1', '定义一', '原文正文'),
    { address: 'thm-ex-1', blocks: [{ type: 'guide-gap', text: '待写' }] },
  ])) === true)
const completeCards = [
  guideCard('thm-def-1', '定义一', '原文正文'),
  guideCard('thm-ex-1', '例一', undefined, { fields: { example: '一句话例子' } }),
  guideCard('def-prose-1', '段落定义', '正文'),
  guideCard('proof-p-1', '证明', '证明正文'),
  guideCard('step-thm-def-1-1', '步骤一', '步骤正文'),
  guideCard('step-thm-def-1-2', '步骤二', '步骤正文'),
  // An extra exercise card or prose row is not part of the expected set.
  guideCard('thm-exr-1', '习题', '不应成为依赖'),
]
ok('a fully covered chapter has no empty card to fill',
  noteFillEmptyReady(fillSource, fillNotebook(completeCards)) === false)
ok('a guide-card without any content beyond its name does not count as covered',
  noteCardHasGuide(guideCard('thm-def-1', '', undefined)) === false
  && noteCardHasGuide(guideCard('thm-def-1', '定义一', '   ')) === false
  && noteCardHasGuide({ address: 'thm-def-1', blocks: [{ type: 'guide-gap', text: '待写' }] }) === false
  && noteCardHasGuide(guideCard('thm-def-1', '定义一', '正文')) === true
  && noteCardHasGuide({ address: 'thm-def-1', blocks: [{ type: 'guide-card', fields: { condition: '旧条件', conclusion: '旧结论' } }] }) === true
  && noteCardHasGuide(guideCard('thm-ex-1', '例一', undefined, { fields: { example: '一句话例子' } })) === true)
ok('a live guide-card with deletedAt:null counts, while a tombstoned or hidden card is pruned for fill-empty',
  noteCardHasGuide({ ...guideCard('thm-def-1', '定义一', '正文'), deletedAt: null }) === true
  && noteCardHasGuide({ ...guideCard('thm-def-1', '定义一', '正文'), deletedAt: 123 }) === false
  && noteCardHasGuide({ ...guideCard('thm-def-1', '定义一', '正文'), hidden: true }) === true
  && noteCardPruned({ hidden: true }) === true && noteCardPruned({ deletedAt: 123 }) === true
  && noteCardPruned({ hidden: false, deletedAt: null }) === false)
ok('a deleted or hidden card is skipped as processed, not resurrected as an empty target',
  noteFillEmptyReady(fillSource, fillNotebook([
    { ...guideCard('thm-def-1', '定义一', '正文'), deletedAt: 123 },
    ...completeCards.slice(1),
  ])) === false
  && noteFillEmptyReady(fillSource, fillNotebook([
    { address: 'thm-def-1', hidden: true, blocks: [{ type: 'guide-gap', text: '被隐藏的待写' }] },
    ...completeCards.slice(1),
  ])) === false)
ok('a live name-only guide-card still leaves that row as work to fill',
  noteFillEmptyReady(fillSource, fillNotebook([
    guideCard('thm-def-1', '只有名字', '   '),
    ...completeCards.slice(1),
  ])) === true)
// Process window: compact phase/thinking/tools/progress, reasoning as escaped
// plain text, and an explicit resume control for a failed Host draft.
useDictionary(zh)
const procTask = {
  id: 'task-process', kind: 'generate', state: 'running',
  process: {
    phase: 'generate',
    stages: {
      discover: { startedAt: 1000, endedAt: 4000, status: 'done', detail: '新增 1 条' },
      generate: { startedAt: 4000, status: 'running' },
    },
    thinking: { discover: '先读段落', generate: '<script>alert(1)</script> 再整理卡片' },
    tools: [{ name: 'note_cards_put', args: '{"cards":[]}', at: 5000 }],
    draftCount: 2, total: 5,
    notes: [{ at: 5000, text: '收下 2 张草稿' }],
  },
  draft: { count: 2, total: 5, resumable: false },
}
const procBodyHtml = renderToStaticMarkup(createElement(NoteProcessPanel, { task: procTask, now: 11000 }))
const procHtml = renderToStaticMarkup(createElement(NoteProcessDialog, {
  task: procTask, onClose: () => {}, onResume: () => {}, now: 11000,
}))
ok('the process dialog opens while running and names every visible section',
  procHtml.includes('role="dialog"') && procHtml.includes('aria-modal="true"')
  && procHtml.includes('生成过程') && procHtml.includes('模型思考') && procHtml.includes('工具调用')
  && procHtml.includes('收下 2 张草稿') && procHtml.includes('note_cards_put')
  && procHtml.includes('草稿 2/5') && procHtml.includes('生成卡片')
  && procHtml.includes('md-note-process-dialog-body') && procHtml.includes('md-note-process-foot'), procHtml.slice(0, 450))
ok('the dialog title, summary and close button are its header, while the body is only the scrollable content',
  procHtml.includes('md-note-process-dialog-head') && procHtml.includes('md-note-process-close')
  && procBodyHtml.includes('md-note-process-content') && !procBodyHtml.includes('md-note-process-dialog')
  && !procBodyHtml.includes('生成过程') && !procBodyHtml.includes('md-note-process-foot'), procBodyHtml.slice(0, 300))
ok('a running task keeps the fixed footer with the review hint and no ask form yet',
  procHtml.indexOf('md-note-process-dialog-body') < procHtml.indexOf('md-note-process-foot')
  && procHtml.includes(zh.noteProcessReviewRunning) && !procHtml.includes('md-note-process-ask'), procHtml.slice(-500))
ok('phase timing and labels are readable', phaseLabel('discover') === '定义发现'
  && stageSeconds({ startedAt: 1000, endedAt: 4000 }, 11000) === 3
  && stageSeconds({ startedAt: 1000 }, 4000) === 3)
ok('streamed reasoning is plain escaped text, never injected HTML',
  procBodyHtml.includes('先读段落') && procBodyHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;')
  && !procBodyHtml.includes('<script>alert(1)</script>'))
const failedTask = {
  ...procTask, id: 'task-process-failed', state: 'failed',
  error: { code: 'timeout', message: '笔记生成超时（15 分钟）：本次已收下 2/5 张草稿' },
  draft: { count: 2, total: 5, resumable: true },
}
const failedHtml = renderToStaticMarkup(createElement(NoteProcessDialog, {
  task: failedTask, onResume: () => {}, onClose: () => {}, now: 11000,
}))
ok('a failed task with a draft keeps a footer with continue and an ask form',
  failedHtml.includes('继续已有草稿（2 张）') && failedHtml.includes('问这次的模型')
  && failedHtml.includes('你这次的生成为什么这么慢？') && failedHtml.includes('生成卡片')
  && failedHtml.includes('md-btn-primary md-note-process-ask'), failedHtml.slice(-900))
ok('the continue button and the primary ask button are inside the fixed footer after the scroll body',
  failedHtml.indexOf('md-note-process-dialog-body') < failedHtml.indexOf('md-note-process-foot')
  && failedHtml.indexOf('md-note-process-foot') < failedHtml.indexOf('md-note-process-resume')
  && failedHtml.indexOf('md-note-process-foot') < failedHtml.indexOf('md-note-process-ask'), failedHtml.slice(-900))
ok('the real timeout sentence is shown instead of a generic retry hint',
  noteTaskFailureText(noteTaskError(failedTask.error)).includes('2/5 张草稿'))
ok('the process window labels have English counterparts too',
  typeof en.noteProcessTitle === 'string' && typeof en.noteProcessThinking === 'string'
  && typeof en.noteProcessResume === 'string' && typeof zh.noteProcessPhaseDone === 'string')
ok('the old task shape without process renders nothing extra',
  renderToStaticMarkup(createElement(NoteProcessPanel, { task: { id: 'old', state: 'done' } })) === ''
  && renderToStaticMarkup(createElement(NoteProcessDialog, {
    task: { id: 'old', state: 'done' }, onClose: () => {},
  })) === '')
// The dialog cannot own an uncontrolled open flag any more: view/panel own it
// and pass a handler. Escape is bound once per open using a ref, and backdrop
// clicks only close when they target the backdrop itself.
const processText = readFileSync(new URL('../src/client/features/notes/process.js', import.meta.url), 'utf8')
ok('the dialog binds its Escape listener once per open via a stable close ref',
  processText.includes('const closeRef = useRef(close)') && processText.includes('closeRef.current = close')
  && processText.includes('document.addEventListener(\'keydown\', handleNoteProcessKey, true)')
  && processText.includes('removeEventListener(\'keydown\', handleNoteProcessKey, true)')
  && processText.includes('}, [opened])') && !processText.includes('}, [process, close])'), true)
ok('a backdrop press closes only when its target is the backdrop; the header close button calls close',
  processText.includes('if (event.target === event.currentTarget) close()')
  && /className: 'md-btn md-btn-small md-btn-ghost md-note-process-close'[\s\S]{0,160}onClick: close/u.test(processText), true)
// The store keeps the section for 重试这一节 (it re-issues the same request), and
// the POST it drives now also says scope:section — the record and the wire agree.
const storeSection = recorder(() => response(202, { ok: true, taskId: 'task-store-sec' }))
await startNoteTaskFor('book-s8', 'c-s8', { request: storeSection.request, section: ' s-6.2 ' })
const storeRecord = getNoteTask('book-s8', 'c-s8')
ok('the store record and the POST both keep the section scope',
  storeRecord !== null && storeRecord.section === 's-6.2'
  && storeRecord.taskId === 'task-store-sec'
  && storeSection.calls[0].body.scope === 'section'
  && storeSection.calls[0].body.section === 's-6.2', [storeRecord, storeSection.calls[0].body])
const sharedKey = recorder(() => response(202, { ok: true, taskId: 'task-shared-2' }))
const sharedFirst = startNoteTask('book-s4', 'c-s4', { request: sharedKey.request })
const sharedSecond = startNoteTask('book-s4', 'c-s4', { request: sharedKey.request, section: 's-2.1' })
ok('a section click while the chapter\'s start is in flight joins it',
  (await sharedFirst) === 'task-shared-2' && (await sharedSecond) === 'task-shared-2'
  && sharedKey.calls.length === 1, sharedKey.calls)

// A settled entry is not proof the Host's job ended — the start POST answers as
// soon as the job is accepted — so 「生成本节」 reads the remembered job first:
// a waiting/running one is joined, a finished/unknown one is replaced by a new
// POST (body.section is the section just clicked). A start still in flight
// keeps sharing its one POST.
const liveJob = recorder((index, method) => (method === 'GET'
  ? response(200, { ok: true, task: { id: 'task-live', state: 'running' } })
  : response(202, { ok: true, taskId: 'task-live' })))
const liveA = await startNoteTask('book-p1', 'c-p1', { request: liveJob.request, section: 's-4.1' })
const liveB = await startNoteTask('book-p1', 'c-p1', { request: liveJob.request, section: 's-4.2' })
ok('a live section job is read and joined instead of posting again',
  liveA === 'task-live' && liveB === 'task-live'
  && liveJob.calls.filter(call => call.method === 'POST').length === 1
  && liveJob.calls.some(call => call.method === 'GET'), liveJob.calls)
const finishedJob = recorder((index, method) => (method === 'GET'
  ? response(200, { ok: true, task: { id: 'task-old', state: 'done' } })
  : response(202, { ok: true, taskId: 'task-new' })))
await startNoteTask('book-p2', 'c-p2', { request: finishedJob.request, section: 's-4.1' })
const finishedB = await startNoteTask('book-p2', 'c-p2', { request: finishedJob.request, section: 's-4.2' })
const finishedPosts = finishedJob.calls.filter(call => call.method === 'POST')
ok('a finished section job is replaced by the next section POST',
  finishedB === 'task-new' && finishedPosts.length === 2
  && finishedPosts[1].body.section === 's-4.2', finishedJob.calls)
const vanished = recorder((index, method) => {
  if (method === 'GET') {
    const failure = new Error('gone')
    failure.code = 'unknown-task'
    failure.status = 404
    throw failure
  }
  return response(202, { ok: true, taskId: 'task-v' })
})
await startNoteTask('book-p3', 'c-p3', { request: vanished.request, section: 's-4.1' })
const vanishedB = await startNoteTask('book-p3', 'c-p3', { request: vanished.request, section: 's-4.2' })
const vanishedPosts = vanished.calls.filter(call => call.method === 'POST')
ok('a job the Host no longer knows is replaced instead of joined',
  vanishedB === 'task-v' && vanishedPosts.length === 2
  && vanishedPosts[1].body.section === 's-4.2', vanished.calls)
const wholeThenSection = recorder((index, method) => (method === 'GET'
  ? response(200, { ok: true, task: { id: 'task-whole', state: 'done' } })
  : response(202, { ok: true, taskId: 'task-whole-next' })))
await startNoteTask('book-p4', 'c-p4', { request: wholeThenSection.request })
const afterWhole = await startNoteTask('book-p4', 'c-p4', { request: wholeThenSection.request, section: 's-1.1' })
const wholePosts = wholeThenSection.calls.filter(call => call.method === 'POST')
ok('a section click after a finished whole-chapter run posts its own section',
  afterWhole === 'task-whole-next' && wholePosts.length === 2
  && wholePosts[1].body.section === 's-1.1', wholeThenSection.calls)

// 2026-12-13 (the reported 「点生成笔记没反应」): the whole-chapter press used to
// hand back the remembered task id without asking the Host, so pressing
// 「生成本章笔记」 again after a run finished started nothing while the page went
// on showing 生成完成. It now makes the same one-shot read the section press
// does: a finished job is replaced by a new POST, a live one is joined.
const wholeAgain = recorder((index, method) => (method === 'GET'
  ? response(200, { ok: true, task: { id: 'task-w1', state: 'done' } })
  : response(202, { ok: true, taskId: `task-w${index}` })))
const wholeFirst = await startNoteTask('book-w1', 'c-w1', { request: wholeAgain.request })
const wholeSecond = await startNoteTask('book-w1', 'c-w1', { request: wholeAgain.request })
const wholeAgainPosts = wholeAgain.calls.filter(call => call.method === 'POST')
ok('a whole-chapter press after a finished run posts again instead of echoing the old id',
  wholeFirst === 'task-w1' && wholeSecond === 'task-w3'
  && wholeAgainPosts.length === 2
  && wholeAgainPosts[1].body.section === undefined, wholeAgain.calls)
const wholeLive = recorder((index, method) => (method === 'GET'
  ? response(200, { ok: true, task: { id: 'task-wl', state: 'running' } })
  : response(202, { ok: true, taskId: 'task-wl-new' })))
const wholeLiveA = await startNoteTask('book-w2', 'c-w2', { request: wholeLive.request })
const wholeLiveB = await startNoteTask('book-w2', 'c-w2', { request: wholeLive.request })
ok('a whole-chapter press while the job runs joins it instead of posting twice',
  wholeLiveA === 'task-wl-new' && wholeLiveB === 'task-wl-new'
  && wholeLive.calls.filter(call => call.method === 'POST').length === 1
  && wholeLive.calls.some(call => call.method === 'GET'), wholeLive.calls)
let sectionGateOpen = null
const sectionGate = new Promise(resolve => { sectionGateOpen = resolve })
let sectionGateCalls = 0
const sectionGated = async () => {
  sectionGateCalls += 1
  await sectionGate
  return response(202, { ok: true, taskId: 'task-sec-live' })
}
const liveFirst = startNoteTask('book-s6', 'c-s6', { request: sectionGated, section: 's-4.1' })
const liveSecond = startNoteTask('book-s6', 'c-s6', { request: sectionGated, section: 's-4.2' })
sectionGateOpen()
ok('a section click while the first start is still in flight joins it',
  (await liveFirst) === 'task-sec-live' && (await liveSecond) === 'task-sec-live'
  && sectionGateCalls === 1, sectionGateCalls)

const conflict = recorder(() => response(409, { code: 'need-prefix', message: '先做前缀' }))
let conflictError = null
try {
  await startNoteTask('book-2', 'c02', { request: conflict.request })
} catch (reason) {
  conflictError = reason
}
ok('a 409 keeps its code', conflictError !== null && conflictError.code === 'need-prefix')
ok('a 409 keeps its Host message', conflictError !== null && conflictError.message === '先做前缀')
ok('a 409 maps to readable copy', noteTaskError(conflictError).key === 'noteErrorNeedPrefix')
ok('a failed start is not remembered', await startNoteTask('book-2', 'c02', {
  request: recorder(() => response(200, { ok: true, taskId: 'task-2' })).request,
}) === 'task-2')

clearNoteTaskFlights()
const nestedConflict = recorder(() => response(404, { ok: false, error: { code: 'no-source', message: 'gone' } }))
let nestedError = null
try {
  await startNoteTask('book-2b', 'c02b', { request: nestedConflict.request })
} catch (reason) {
  nestedError = reason
}
ok('a nested envelope error still maps', nestedError !== null && nestedError.code === 'no-source')
ok('a generic HTTP failure is legible', (() => {
  const mapped = noteTaskError({ code: 'http-500', message: 'HTTP 500' })
  return mapped.key === 'noteErrorGeneric' && mapped.detail === 'HTTP 500'
})())
ok('starting without a chapter is refused', await startNoteTask('', 'c03', {
  request: recorder(() => response(200, { ok: true, taskId: 'never' })).request,
}).then(() => false, reason => reason.code === 'missing-chapter'))
ok('a start answer without a task id is a failure', await startNoteTask('book-3', 'c03', {
  request: recorder(() => response(200, { ok: true })).request,
}).then(() => false, reason => reason.code === 'missing-task-id'))

/* ---------------------------------------------- 9. HTTP adapter: one task -- */

clearNoteTaskFlights()
const oneTask = recorder(() => response(200, { ok: true, task: { id: 'task 9', state: 'running', cards: CARDS } }))
const readTask = await listNoteTask('task 9', { request: oneTask.request })
ok('a task read returns the record', readTask.id === 'task 9' && readTask.state === 'running')
ok('the task query URL-encodes its id', oneTask.calls[0].path === 'note-task?task=task%209', oneTask.calls[0].path)
ok('the default read does not ask for the log', !oneTask.calls[0].path.includes('log=1'))

const logTask = recorder(() => response(200, { ok: true, task: { id: 't1', state: 'done' }, log: 'line one' }))
const logged = await listNoteTask('t1', { request: logTask.request, log: true })
ok('a log read asks for the log', logTask.calls[0].path === 'note-task?task=t1&log=1', logTask.calls[0].path)
ok('a top-level log lands on the task', logged.log === 'line one')
ok('a failed task read maps its code', await listNoteTask('t2', {
  request: recorder(() => response(409, { code: 'no-source', message: 'none' })).request,
}).then(() => false, reason => reason.code === 'no-source'))
ok('a 404 unknown-task reaches the stage as that code', await listNoteTask('gone', {
  request: recorder(() => response(404, {
    ok: false, error: { code: 'unknown-task', message: '这个任务不存在或已过期' },
  })).request,
}).then(() => false, reason => reason.code === 'unknown-task' && reason.status === 404))
ok('a missing task record is a failure', await listNoteTask('t3', {
  request: recorder(() => response(200, { ok: true })).request,
}).then(() => false, reason => reason.code === 'missing-task'))

/* -------------------------------------------- 9b. HTTP adapter: cancel -- */

const cancelOk = recorder(() => response(200, { ok: true, task: { id: 'task 9', state: 'running' } }))
const stoppingTask = await cancelNoteTask('task 9', { request: cancelOk.request })
ok('a cancel returns the Host task record', stoppingTask.id === 'task 9' && stoppingTask.state === 'running')
ok('a cancel is a POST to note-task with the verb and the id',
  cancelOk.calls.length === 1 && cancelOk.calls[0].method === 'POST'
  && cancelOk.calls[0].path === 'note-task'
  && JSON.stringify(cancelOk.calls[0].body) === JSON.stringify({ action: 'cancel', taskId: 'task 9' }),
  cancelOk.calls)
ok('a cancel without a task id is refused',
  await cancelNoteTask('', { request: cancelOk.request }).then(() => false, reason => reason.code === 'missing-task-id'))
let cancelFailure = null
try {
  await cancelNoteTask('gone', {
    request: recorder(() => response(409, { code: 'not-running', message: '已结束' })).request,
  })
} catch (reason) {
  cancelFailure = reason
}
ok('a not-running cancel keeps its code and message',
  cancelFailure !== null && cancelFailure.code === 'not-running' && cancelFailure.message === '已结束', cancelFailure)
ok('a cancel answer without a task record is a failure',
  await cancelNoteTask('t4', {
    request: recorder(() => response(200, { ok: true })).request,
  }).then(() => false, reason => reason.code === 'missing-task'))

/* ------------------------------------------------- 10. HTTP adapter: preview -- */

const previewOk = recorder(() => response(200, null, '<!doctype html><p>x</p>'))
const html = await postNotePreview('b', 'c04', CARDS, { request: previewOk.request })
ok('the preview returns the Host HTML', html === '<!doctype html><p>x</p>')
ok('the preview is a POST to note-preview',
  previewOk.calls[0].method === 'POST' && previewOk.calls[0].path === 'note-preview', previewOk.calls)
ok('the preview body carries the cumulative cards',
  JSON.stringify(previewOk.calls[0].body) === JSON.stringify({ book: 'b', code: 'c04', cards: CARDS }))
ok('an empty preview is a failure', await postNotePreview('b', 'c04', CARDS, {
  request: recorder(() => response(200, null, '')).request,
}).then(() => false, reason => reason.code === 'empty-preview'))
ok('a preview 409 maps to copy', await postNotePreview('b', 'c04', CARDS, {
  request: recorder(() => response(409, { code: 'no-ocr', message: 'no ocr' })).request,
}).then(() => false, reason => noteTaskError(reason).key === 'noteErrorNoOcr'))

/* ------------------------------------------------------- 11. single flight -- */

clearNoteTaskFlights()
let gateOpen = null
const gate = new Promise(resolve => { gateOpen = resolve })
let gateCalls = 0
const gatedRequest = async () => {
  gateCalls += 1
  await gate
  return response(200, { ok: true, taskId: 'task-shared' })
}
const first = startNoteTask('book-s', 'c05', { request: gatedRequest })
const second = startNoteTask('book-s', 'c05', { request: gatedRequest })
gateOpen()
const [left, right] = await Promise.all([first, second])
ok('two clicks on one chapter share one POST', gateCalls === 1, gateCalls)
ok('both callers get the same task id', left === 'task-shared' && right === 'task-shared')
// 2026-12-13: a settled entry is joined only while the Host still describes it
// as waiting/running. This handler answers a task read with no `task` field at
// all — a dead read — so the press posts again instead of echoing the finished
// id (that echo was the 「点生成笔记没反应」 bug).
ok('a settled task the Host cannot describe is replaced by a fresh POST',
  await startNoteTask('book-s', 'c05', { request: gatedRequest }) === 'task-shared'
  && gateCalls === 3, gateCalls)

clearNoteTaskFlights()
let attempts = 0
const flaky = async () => {
  attempts += 1
  if (attempts === 1) {
    const failure = new Error('transient')
    failure.code = 'transient'
    throw failure
  }
  return response(200, { ok: true, taskId: 'task-retried' })
}
let flakyError = null
try {
  await startNoteTask('book-r', 'c06', { request: flaky })
} catch (reason) {
  flakyError = reason
}
ok('a thrown start error reaches the caller', flakyError !== null && flakyError.code === 'transient')
ok('a failed start can be retried', await startNoteTask('book-r', 'c06', { request: flaky }) === 'task-retried' && attempts === 2)

clearNoteTaskFlights()
const forgetful = recorder(() => response(200, { ok: true, taskId: 'task-f' }))
await startNoteTask('book-f', 'c07', { request: forgetful.request })
forgetNoteTask('book-f', 'c07')
await startNoteTask('book-f', 'c07', { request: forgetful.request })
ok('forgetNoteTask allows a fresh start', forgetful.calls.length === 2, forgetful.calls.length)

/* ------------------------------------------------- 12. panel / reader seams -- */

const readerText = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
const panelText = readFileSync(new URL('../src/client/features/notes/panel.js', import.meta.url), 'utf8')
const taskText = readFileSync(new URL('../src/client/features/notes/task.js', import.meta.url), 'utf8')
const viewText = readFileSync(new URL('../src/client/features/notes/view.js', import.meta.url), 'utf8')

const barStart = readerText.indexOf("className: 'md-reader-bar'")
const subbarStart = readerText.indexOf("className: 'md-reader-subbar'")
const barBlock = barStart < 0 || subbarStart < 0 ? '' : readerText.slice(barStart, subbarStart)
const subbarBlock = subbarStart < 0 ? '' : readerText.slice(subbarStart)
ok('the reader no longer imports the whole-chapter note generator', !readerText.includes("from '../notes/panel.js'"))
ok('the tool row now only keeps the open-notes button',
  !barBlock.includes('h(NoteTaskButton')
  && !subbarBlock.includes('h(NoteTaskButton')
  && /'data-label': format\('noteGroup'\)[\s\S]{0,400}h\(NoteViewButton,/u.test(subbarBlock))
ok('only a chapter document gets the notes entry', readerText.includes('chapterDocument && props.wholeBook !== true'))
ok('the chapter key remounts the open-notes button on chapter change',
  subbarBlock.includes('note-view|${chapterKey(reader.bookId, reader.code)}'))

ok('the task adapter knows the task route', taskText.includes("'note-task'"))
ok('the task adapter knows the preview route', taskText.includes("'note-preview'"))
ok('the task adapter uses the raw request helper', taskText.includes('requestRaw'))
const taskCode = stripCommentsAndStrings(taskText)
const panelCode = stripCommentsAndStrings(panelText)
ok('the notes feature writes no localStorage',
  !taskCode.includes('localStorage') && !panelCode.includes('localStorage'))
// 2026-12-13: the entry reads the notebook (GET notebook) to tell an unwritten
// chapter from a written one, but the feature still never writes it — the
// notebook's own route handles every mutation, and none is named here.
ok('the notes feature reads the notebook but never writes it',
  taskText.includes("transport('GET', noteNotebookPath(")
  && !/['"]POST['"],\s*['"]notebook['"]/u.test(taskText)
  && !panelCode.includes('notebook') && !panelCode.includes('note-cards'), taskText.slice(0, 400))
ok('the fill-empty availability hook re-reads both source and notebook and clears the reader source cache first',
  taskText.includes('function useNoteFillEmptyReady(bookId, code, revision, enabled)')
  && taskText.includes('forgetChapterSource(book, chapter)')
  && taskText.includes('Promise.all([readNoteNotebook(book, chapter), readChapterSource(book, chapter)])')
  && taskText.includes('setReady(noteFillEmptyReady(source, notebook))')
  && taskText.includes('if (!cancelled) setReady(false)'), true)
ok('the notebook tab opens the process dialog from its top bar, next to 本章图库',
  (() => {
    const start = viewText.indexOf("className: 'md-note-stage-bar'")
    const end = start < 0 ? -1 : viewText.indexOf("className: 'md-note-stage-body'", start)
    const bar = start < 0 || end < 0 ? '' : viewText.slice(start, end)
    return bar.includes('h(FigureGalleryButton') && bar.includes("className: 'md-btn md-btn-small md-note-process-open'")
      && bar.indexOf('h(FigureGalleryButton') < bar.indexOf("className: 'md-btn md-btn-small md-note-process-open'")
      && bar.includes("'aria-haspopup': 'dialog'") && bar.includes('onClick: () => setProcessOpen(true)')
  })(), viewText.slice(viewText.indexOf("className: 'md-note-stage-bar'"), viewText.indexOf("className: 'md-note-stage-body'") + 80))
ok('the process viewer is no longer inline note content in NoteViewStage',
  !viewText.includes('h(NoteProcessPanel') && viewText.includes('h(NoteProcessDialog,')
  && viewText.includes('processOpen && task !== null'), true)
ok('fillEmpty is gated by proved gaps and opens the process dialog when started',
  viewText.includes('useNoteFillEmptyReady(bookId, code, notebookRevision, fillSettled)')
  && /const fillEmpty = \(\) => \{[\s\S]{0,240}if \(!fillEmptyReady\) return Promise\.resolve\(\)[\s\S]{0,160}setProcessOpen\(true\)[\s\S]{0,180}startAnother\(\{ fillEmpty: true \}\)/u.test(viewText)
  && viewText.includes('fillEmptyReady,')
  && viewText.includes('onFillEmpty: fillEmpty'), true)
ok('the floating panel gates the same fill action and opens the same dialog',
  panelText.includes('const canFillEmpty = props.fillEmptyReady === true')
  && panelText.includes("disabled: busy !== '' || live || !canFillEmpty")
  && /const fillEmpty = \(\) => \{[\s\S]{0,120}if \(!fillEmptyReady\) return[\s\S]{0,140}setProcessOpen\(true\)[\s\S]{0,150}resumeOptions\.current = \{ fillEmpty: true \}/u.test(panelText)
  && panelText.includes('const fillEmptyReady = useNoteFillEmptyReady(')
  && panelText.includes('onChanged: () => setFillRevision(value => value + 1)'), true)
ok('the panel also offers a dialog trigger beside its title instead of an inline process window',
  panelText.includes("className: 'md-btn md-btn-small md-btn-ghost md-note-process-open'")
  && panelText.includes('onClick: () => setProcessOpen(true)')
  && !panelText.includes('h(NoteProcessPanel'), true)
ok('the panel is a reader-pane absolute layer, not a new modal',
  panelText.includes("position: 'absolute'") && panelText.includes("role: 'dialog'"))
ok('the panel styles with --pdf-* tokens',
  panelText.includes('var(--pdf-border') && panelText.includes('var(--pdf-surface'))
ok('the panel adds no hardcoded colour', !/#[0-9a-f]{3,8}\b/iu.test(panelText))
// Boss 2026-12-11 15:5x: the task panel was too small. It keeps the 100% bar
// geometry and gains a full-zone variant for the side toolbar's notes row; its
// live preview is much taller.
ok('the task panel keeps the reader-bar geometry and adds a zone anchor',
  panelText.includes("top: '56px'") && panelText.includes("right: '12px'")
  && panelText.includes("width: 'min(560px, calc(100% - 24px))'")
  && panelText.includes("width: 'min(760px, calc(100% - 24px))'")
  && panelText.includes("maxHeight: 'min(72vh, calc(100vh - 240px))'")
  && panelText.includes("top: 'calc(100% + 4px)'") && panelText.includes("left: '8px'"), true)
ok('the live preview keeps a tall frame', panelText.includes("height: 'min(52vh, 520px)'"), true)
// The panel is a fixed head / scrolling middle / fixed footer; the three
// notebook actions sit in that footer, and 「使用总结」 sits above it.
ok('the task panel fixes its head and footer around a scrolling body',
  panelText.includes("className: 'md-note-task-body'")
  && panelText.includes("overflow: 'hidden'")
  && panelText.includes("flex: '1 1 auto'")
  && panelText.includes('md-note-task-footer')
  && panelText.includes("flex: '0 0 auto'")
  && panelText.includes("borderTop: '1px solid var(--pdf-hairline"), true)
ok('the footer holds only the remaining fill-empty and delete actions', (() => {
  const footer = panelText.indexOf('md-note-task-footer')
  const actions = panelText.indexOf('h(NoteNotebookActions,')
  return footer >= 0 && actions > footer
    && panelText.includes("format('noteFillEmpty')")
    && panelText.includes("format('insightsDelete')")
    && !panelText.includes("format('noteOrganize')")
    && !panelText.includes("format('noteRebuild')")
})(), true)
ok('the log toggle and its capped window are gone', (() => {
  const footer = panelText.indexOf('md-note-task-footer')
  return !panelText.includes('setLogOpen')
    && !panelText.includes("'data-note-log'")
    && !panelText.includes('noteLogText')
    && panelText.indexOf("'data-note-summary'") < footer
})(), true)

const sideText = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
const notesRowStart = sideText.indexOf('const notesRow = chapterDocument')
const notesRowText = notesRowStart < 0 ? '' : sideText.slice(notesRowStart, sideText.indexOf('const groupContent = {', notesRowStart))
const annotRowStart = sideText.indexOf("className: 'md-side-row md-side-row-annot'")
const annotRowText = annotRowStart < 0 ? '' : sideText.slice(annotRowStart, sideText.indexOf('// The pointer layer lives beside the scroller', annotRowStart))
// Boss 2026-12-11 16:1x: the three notes entries left their own row and close
// the marking row; the row is the full-width relative zone their panels use.
ok('the side notes entries close the marking row with the 笔记 label',
  notesRowText.includes("className: 'md-side-section md-side-notes'")
  && notesRowText.includes("'data-label': format('noteGroup')")
  && annotRowText.includes('notesRow,')
  && annotRowText.includes("style: { position: 'relative' }")
  && annotRowText.indexOf('notesRow,') > annotRowText.indexOf("format('readerSectionAnnot')"), notesRowText.slice(0, 300))
ok('the notes group now only controls the open-notes panel it owns',
  !notesRowText.includes('h(NoteTaskButton,')
  && !notesRowText.includes('h(NotesReviewButton,')
  && notesRowText.includes('zone: true')
  && notesRowText.includes("open: activeNotesPanel === 'view'")
  && notesRowText.includes("onToggle: () => toggleNotesPanel('view')")
  && notesRowText.includes('h(NoteViewButton,'), notesRowText.slice(0, 400))
ok('the notes group only shows on a chapter PDF',
  /const chapterDocument = paneName === '' && bookId !== '' && code !== ''/u.test(sideText)
  && /const notesRow = chapterDocument\s*\n\s*\? h\('div', \{/u.test(sideText), true)
ok('only one notes panel can be open at a time',
  /const toggleNotesPanel = name => \{\s*\n\s*setOpenGroup\(null\)\s*\n\s*setNotesPanel\(current => \(\{/u.test(sideText)
  && /current\.owner === notesOwner \? current\.name : null/u.test(sideText)
  && /const activeNotesPanel = notesPanel\.owner === notesOwner \? notesPanel\.name : null/u.test(sideText), true)
ok('the panel reuses the pure preview decision', panelText.includes('notePreviewDecision') && panelText.includes('notePreviewKey'))
ok('the panel measures the cards for the cap', panelText.includes('notePreviewBytes'))
ok('the panel reads the additive usage summary through the shared reader',
  panelText.includes('noteUsageOf(log)') && panelText.includes("format('noteUsageEmpty')"))
ok('the panel and the tab share one summary fold',
  panelText.includes('function NoteUsageSummary')
  && panelText.includes("state === 'failed' || state === 'error'")
  && panelText.includes("format('noteLogFailed')")
  && panelText.includes("format('noteUsageEmpty')")
  && panelText.includes("format('noteRetry')"), true)

/* ---------------------------------------- usage summary state -- */

// The Host writes `summary` or `summaryError`; the reader must not collapse
// "the model failed / the turn never ran" into 「本次没有总结」. A failed summary
// also never failed the generation (the cards are written, the task is done),
// so the line has its own copy — `noteSummaryFailed` / 「使用总结失败」 — plus
// the Host code, instead of the generation-level 「生成失败」.
const usageReady = noteUsageOf({ summary: '  本次用了题框和公式。 ', summaryError: null })
ok('a successful summary is the model paragraph, trimmed',
  usageReady.text === '本次用了题框和公式。' && usageReady.error === null, usageReady)
const usageError = noteUsageOf({
  summaryError: { code: 'summary-timeout', message: '使用总结超时（20 秒）' },
})
ok('a summaryError is a failure, not an empty summary',
  usageError.text === '' && usageError.error !== null
  && usageError.error.code === 'summary-timeout'
  && usageError.error.message === '使用总结超时（20 秒）', usageError)
const usageOld = noteUsageOf({})
ok('an older log with neither field stays empty (no false failure)',
  usageOld.text === '' && usageOld.error === null, usageOld)
ok('a missing log or a stray summaryError value reads as empty',
  noteUsageOf(null).error === null && noteUsageOf({ summaryError: 'boom' }).error === null)
ok('the failed-summary copy names the failure and the Host code',
  noteUsageErrorText('summary-timeout') === `${zh.noteSummaryFailed}（summary-timeout）`
  && noteUsageErrorText('') === zh.noteSummaryFailed, noteUsageErrorText('summary-timeout'))
ok('a failed summary renders 「使用总结失败（code）」, never 「生成失败」',
  noteUsageErrorText('summary-failed') === '使用总结失败（summary-failed）'
  && !noteUsageErrorText('summary-failed').includes(zh.noteFailed)
  && noteUsageErrorText('summary-failed') !== `${zh.noteFailed}（summary-failed）`,
  noteUsageErrorText('summary-failed'))
ok('the panel stops polling on the shared delay rule', panelText.includes('noteTaskNextDelay'))
ok('the panel sandboxes the preview with scripts and modals', panelText.includes("sandbox: 'allow-scripts allow-modals'"))
ok('the preview frame never gets same-origin', !panelText.includes('allow-same-origin'))
ok('the preview frame is fed from srcDoc', panelText.includes('srcDoc:'))
ok('the preview frame follows the shell palette',
  panelText.includes('withDocumentTheme(') && panelText.includes('useThemeDark()'))
ok('the panel hands its preview frame the shell palette',
  /h\(NotePreviewFrame, \{ html: preview\.html, title: format\('notePreviewTitle'\), dark \}\)/u.test(panelText), true)

/* ------------------------------------------------------ 13. rendered bits -- */

useDictionary(zh)
const buttonHtml = renderToStaticMarkup(createElement(NoteTaskButton, { bookId: 'b', code: 'c' }))
ok('the entry is the exact chapter-notes copy', buttonHtml.includes('生成本章笔记'))
ok('the entry is a dialog trigger', buttonHtml.includes('aria-haspopup="dialog"') && buttonHtml.includes('aria-expanded="false"'))
ok('the entry is not disabled before a source check', !buttonHtml.includes('disabled'))

const controlledOpenHtml = renderToStaticMarkup(createElement(NoteTaskButton, {
  bookId: 'b', code: 'c', open: true, onToggle: () => {},
}))
ok('a controlled task entry renders its panel while open',
  controlledOpenHtml.includes('md-note-task-panel') && controlledOpenHtml.includes('aria-expanded="true"'),
  controlledOpenHtml.slice(0, 300))
const controlledClosedHtml = renderToStaticMarkup(createElement(NoteTaskButton, {
  bookId: 'b', code: 'c', open: false, onToggle: () => {},
}))
ok('a controlled task entry stays closed when told so',
  !controlledClosedHtml.includes('md-note-task-panel') && controlledClosedHtml.includes('aria-expanded="false"'),
  controlledClosedHtml.slice(0, 300))

// B2 (2026-12-11): with a notebook-tab opener the entry opens/starts the tab
// instead of mounting the panel — even when an old controlled `open` is passed.
const tabEntryHtml = renderToStaticMarkup(createElement(NoteTaskButton, {
  bookId: 'b', code: 'c', onOpen: () => {},
}))
ok('an opener turns the task entry into a tab action',
  tabEntryHtml.includes('data-note-task-tab="true"') && !tabEntryHtml.includes('md-note-task-panel'),
  tabEntryHtml.slice(0, 300))
ok('the tab entry is not a dialog trigger',
  !tabEntryHtml.includes('aria-haspopup') && !tabEntryHtml.includes('aria-expanded'), tabEntryHtml.slice(0, 300))
ok('the tab entry keeps the generate copy', tabEntryHtml.includes('生成本章笔记'))
const controlledTabHtml = renderToStaticMarkup(createElement(NoteTaskButton, {
  bookId: 'b', code: 'c', open: true, onToggle: () => {}, onOpen: () => {},
}))
ok('an open controlled entry with an opener still mounts no panel',
  !controlledTabHtml.includes('md-note-task-panel'), controlledTabHtml.slice(0, 300))
const taskButtonStart = panelText.indexOf('function NoteTaskButton')
const taskButtonText = taskButtonStart < 0 ? '' : panelText.slice(taskButtonStart)
// 2026-12-13: the tab entry's start is gated on the notebook already having a
// card; the task store owns both the read and the start.
ok('the tab entry starts the chapter job through the task store once written',
  taskButtonText.includes('startNoteTaskIfWritten(props.bookId, props.code)'), true)
ok('the tab entry opens the notebook tab before it starts',
  taskButtonText.indexOf('openTab()') >= 0
  && taskButtonText.indexOf('startForTab()') > taskButtonText.indexOf('openTab()'), true)
ok('the tab entry maps a failed start beside the button',
  taskButtonText.includes('noteTaskError(reason)') && taskButtonText.includes('noteTaskFailureText(startError)'), true)

const frameHtml = renderToStaticMarkup(createElement(NotePreviewFrame, { html: '<p>x</p>', title: 't' }))
ok('the rendered frame is script-only sandboxed', frameHtml.includes('sandbox="allow-scripts allow-modals"'))
ok('the rendered frame carries the HTML in srcDoc', /srcDoc="&lt;p&gt;x&lt;\/p&gt;"/u.test(frameHtml), frameHtml)
ok('the rendered frame has no same-origin', !frameHtml.includes('allow-same-origin'))
const themedFrameHtml = renderToStaticMarkup(createElement(NotePreviewFrame, {
  html: '<!doctype html>\n<html lang="zh"><body>x</body></html>', title: 't', dark: true,
}))
ok('a dark shell stamps the preview page',
  /data-theme=&quot;dark&quot;/u.test(themedFrameHtml), themedFrameHtml.slice(0, 400))

// The footer is a rendering fact, not only a source shape: the remaining notebook
// actions are outside the scrolling body and after it.
const panelHtml = renderToStaticMarkup(createElement(NoteTaskPanel, {
  bookId: 'b', code: 'c', zone: true, onClose: () => {},
}))
ok('an open task panel renders its actions outside the scrolling body',
  panelHtml.includes('md-note-task-footer')
  && panelHtml.includes('md-note-task-body')
  && panelHtml.includes(zh.noteFillEmpty)
  && panelHtml.includes(zh.insightsDelete)
  && !panelHtml.includes(zh.noteOrganize)
  && !panelHtml.includes(zh.noteRebuild)
  && !panelHtml.includes('查看日志')
  && panelHtml.indexOf('md-note-task-body') < panelHtml.indexOf('md-note-task-footer')
  && !panelHtml.slice(panelHtml.indexOf('md-note-task-body'), panelHtml.indexOf('md-note-task-footer')).includes(zh.noteFillEmpty),
  panelHtml.slice(-600))

// 2026-12-20: the owner removed organize/rebuild from the notebook footer —
// they were opaque and duplicate of section generation. Both cases now render
// the same two remaining actions.
{
  const unwritten = renderToStaticMarkup(createElement(NoteNotebookActions, {
    bookId: 'b', code: 'c', canRebuild: true, hasCards: false, onRebuild: () => {},
  }))
  ok('an unwritten chapter no longer offers organize or rebuild circles',
    !unwritten.includes('md-note-rebuild') && !unwritten.includes('md-note-organize')
    && unwritten.includes('md-note-delete'), unwritten)
  const written = renderToStaticMarkup(createElement(NoteNotebookActions, {
    bookId: 'b', code: 'c', canRebuild: true, onRebuild: () => {},
  }))
  ok('a written chapter no longer offers organize or rebuild circles',
    !written.includes('md-note-rebuild') && !written.includes('md-note-organize'), written)
  const unreadable = renderToStaticMarkup(createElement(NoteNotebookActions, {
    bookId: 'b', code: 'c', canRebuild: true, hasCards: true, onRebuild: () => {},
  }))
  ok('a known-written chapter keeps the same simplified footer',
    !unreadable.includes('md-note-rebuild') && !unreadable.includes('md-note-organize'), unreadable)
}
{
  const readyFill = renderToStaticMarkup(createElement(NoteNotebookActions, {
    bookId: 'b', code: 'c', canRebuild: true, hasCards: true, fillEmptyReady: true,
    onFillEmpty: () => {}, onRebuild: () => {},
  }))
  const fillButton = (readyFill.match(/<button[^>]*md-note-fill-empty[^>]*>/u) ?? [''])[0]
  ok('the notebook footer has one SVG fill-empty icon without the retired neighbors',
    readyFill.includes('md-note-fill-empty') && readyFill.includes(`title="${zh.noteFillEmpty}"`)
    && readyFill.includes(`aria-label="${zh.noteFillEmpty}"`) && readyFill.includes('<svg')
    && !readyFill.includes('md-note-organize') && !readyFill.includes('md-note-rebuild'),
    readyFill)
  ok('a fill-ready chapter leaves the fill-empty button pressable', fillButton !== '' && !fillButton.includes('disabled'), fillButton)
  const blockedFill = renderToStaticMarkup(createElement(NoteNotebookActions, {
    bookId: 'b', code: 'c', canRebuild: true, hasCards: true, fillEmptyReady: false,
    onFillEmpty: () => {}, onRebuild: () => {},
  }))
  const blockedButton = (blockedFill.match(/<button[^>]*md-note-fill-empty[^>]*>/u) ?? [''])[0]
  ok('the fill-empty button stays visible but disabled when no empty cards remain',
    blockedButton.includes('disabled=""') && blockedButton.includes(`aria-label="${zh.noteFillEmpty}"`), blockedButton)
  const noCallback = renderToStaticMarkup(createElement(NoteNotebookActions, {
    bookId: 'b', code: 'c', canRebuild: true, hasCards: true, fillEmptyReady: true, onRebuild: () => {},
  }))
  ok('callers that do not offer the fill callback keep the old footer',
    !noCallback.includes('md-note-fill-empty'), noCallback)
  const liveFill = renderToStaticMarkup(createElement(NoteNotebookActions, {
    bookId: 'b', code: 'c', canRebuild: true, hasCards: true, fillEmptyReady: true, live: true,
    onFillEmpty: () => {}, onRebuild: () => {},
  }))
  const liveButton = (liveFill.match(/<button[^>]*md-note-fill-empty[^>]*>/u) ?? [''])[0]
  ok('a live generation disables the fill-empty button', liveButton.includes('disabled=""'), liveButton)
}

/* ----------------------------------------- 13a. the usage summary fold -- */

// T-64: 「使用总结」 is one collapsed section, and the three non-ready states
// are a single secondary line — never the old bordered card that competed with
// the status line. The panel and the notebook tab render this one component.
const usageReadyHtml = renderToStaticMarkup(createElement(NoteUsageSummary, {
  state: 'ready', text: '本次用了题框和公式。', onRetry: () => {},
}))
ok('a ready summary is the existing details fold under the shared title',
  usageReadyHtml.startsWith('<details')
  && usageReadyHtml.includes('md-details md-note-task-summary')
  && usageReadyHtml.includes('<summary class="md-details-summary">使用总结</summary>')
  && usageReadyHtml.includes('本次用了题框和公式。'), usageReadyHtml)
ok('the summary fold is closed by default',
  !/<details[^>]*\bopen\b/u.test(usageReadyHtml), usageReadyHtml.slice(0, 240))
const usageLoadingHtml = renderToStaticMarkup(createElement(NoteUsageSummary, { state: 'loading', onRetry: () => {} }))
ok('a reading summary is one secondary line, not a fold',
  usageLoadingHtml.includes('data-note-summary="loading"')
  && usageLoadingHtml.includes(zh.noteLogLoading)
  && usageLoadingHtml.includes('var(--pdf-text-sub')
  && !usageLoadingHtml.includes('<details')
  && !usageLoadingHtml.includes('md-note-summary-retry'), usageLoadingHtml)
const usageEmptyHtml = renderToStaticMarkup(createElement(NoteUsageSummary, { state: 'empty', onRetry: () => {} }))
ok('an empty summary is the same one line, with no retry',
  usageEmptyHtml.includes('data-note-summary="empty"')
  && usageEmptyHtml.includes(zh.noteUsageEmpty)
  && usageEmptyHtml.includes('var(--pdf-text-sub')
  && !usageEmptyHtml.includes('<details')
  && !usageEmptyHtml.includes('md-note-summary-retry'), usageEmptyHtml)
const usageErrorHtml = renderToStaticMarkup(createElement(NoteUsageSummary, {
  state: 'error', code: 'summary-timeout', onRetry: () => {},
}))
ok('a failed summary keeps one danger line and one retry',
  usageErrorHtml.includes('data-note-summary="error"')
  && usageErrorHtml.includes(`>${zh.noteSummaryFailed}（summary-timeout）</p>`)
  && !usageErrorHtml.includes(zh.noteFailed)
  && usageErrorHtml.includes('role="alert"')
  && usageErrorHtml.includes('var(--pdf-danger')
  && usageErrorHtml.includes('md-note-summary-retry')
  && usageErrorHtml.includes(zh.noteRetry)
  && !usageErrorHtml.includes('<details'), usageErrorHtml)
const usageReadFailedHtml = renderToStaticMarkup(createElement(NoteUsageSummary, { state: 'failed', onRetry: () => {} }))
ok('a log read failure is the same one line plus the retry',
  usageReadFailedHtml.includes('data-note-summary="failed"')
  && usageReadFailedHtml.includes(zh.noteLogFailed)
  && usageReadFailedHtml.includes('md-note-summary-retry'), usageReadFailedHtml)
ok('an idle summary renders nothing at all',
  renderToStaticMarkup(createElement(NoteUsageSummary, { state: 'idle' })) === '')

/* -------------------------------------------------- 13b. the stop button -- */

// 「停止生成笔记」 (2026-12-12): one shared secondary button for the panel and
// the notebook tab. It owns 「正在停止…」 and the disable rule; the container
// owns the request and what success/failure mean.
const stopHtml = renderToStaticMarkup(createElement(NoteTaskStopButton, { onStop: () => {} }))
ok('the stop button is a secondary small button with the stop copy',
  stopHtml.includes('md-btn md-btn-small') && stopHtml.includes(zh.notesTaskStop)
  && !stopHtml.includes('disabled'), stopHtml)
const stopButtonStart = panelText.indexOf('function NoteTaskStopButton')
const stopButtonText = stopButtonStart < 0
  ? ''
  : panelText.slice(stopButtonStart, panelText.indexOf('function NoteTaskPanel', stopButtonStart))
ok('the stop button enters its own 正在停止… disabled state while the request runs',
  stopButtonText.includes("format('notesTaskStopping')")
  && stopButtonText.includes('disabled: stopping')
  && stopButtonText.includes('props.onStop()')
  && stopButtonText.includes('props.onError(reason)'), stopButtonText.slice(0, 900))
ok('the task panel offers the stop button only while a job is live',
  panelText.includes('const canStop = !starting')
  && panelText.includes('h(NoteTaskStopButton, { onStop: stop, onError: stopFailed })')
  && panelText.indexOf('h(NoteTaskStopButton') > panelText.indexOf('md-note-task-footer'), 'no stop in footer')
ok('the panel closes and forgets the adapter job once the Host reports cancelled',
  panelText.includes("noteTaskStatus(next) === 'cancelled'")
  && panelText.includes('forgetNoteTask(bookId, code)')
  && panelText.includes('close()'), true)

/* ------------------------------------------ 13b-2. the coverage line -- */

// 片 G: a finished run that left addresses unwritten says so in one secondary
// line and offers one press that re-runs the same section for exactly those
// addresses. A complete run adds no row at all.
useDictionary(zh)
const gapTask = {
  id: 'task-gap',
  state: 'done',
  section: { id: 's-4.1', number: '4.1', title: '映射', page: 12, pageEnd: 14 },
  coverage: { expected: 5, written: 2, missing: ['thm-cor-1', 'thm-cor-2', 'def-x', 'lem-y'] },
}
const coverageHtml = renderToStaticMarkup(createElement(NoteCoverageLine, { task: gapTask, onFill: () => {} }))
ok('a run with a gap renders the coverage sentence and 补齐缺的',
  coverageHtml.includes('本次应写 5 个地址，写了 2 个，缺 4 个：')
  && coverageHtml.includes('thm-cor-1，thm-cor-2，def-x（还有 1 个）')
  && coverageHtml.includes('data-note-coverage="4"')
  && coverageHtml.includes('补齐缺的')
  && coverageHtml.includes('type="button"')
  && coverageHtml.includes('md-btn md-btn-small md-note-coverage-fill'), coverageHtml)
ok('a complete run and a task with no coverage render nothing',
  renderToStaticMarkup(createElement(NoteCoverageLine, {
    task: { state: 'done', coverage: { expected: 2, written: 2, missing: [] } }, onFill: () => {},
  })) === ''
  && renderToStaticMarkup(createElement(NoteCoverageLine, {
    task: { state: 'done' }, onFill: () => {},
  })) === '')
ok('the coverage reader drops blanks and duplicates, and the section is read from the task',
  JSON.stringify(noteCoverageOf({ coverage: { expected: 2, written: 1, missing: [' a ', 'a', '', 3] } }))
  === JSON.stringify({ expected: 2, written: 1, missing: ['a'] })
  && noteTaskSection(gapTask) === 's-4.1'
  && noteTaskSection({ section: ' s-9.9 ' }) === 's-9.9'
  && noteTaskSection(null) === '',
  [noteCoverageOf({ coverage: { expected: 2, written: 1, missing: [' a ', 'a', '', 3] } }),
    noteTaskSection(gapTask), noteTaskSection({ section: ' s-9.9 ' })])

// The press itself: the same section, only the missing addresses, through the
// task store's start (so a notebook tab follows the new job).
clearNoteTaskFlights()
const fillTransport = recorder(() => response(202, { ok: true, taskId: 'task-fill' }))
const fillId = await noteCoverageFill('book-cov', 'c-cov', gapTask, { request: fillTransport.request })
ok('补齐缺的 re-runs the same section with exactly the missing addresses',
  fillId === 'task-fill'
  && fillTransport.calls.length === 1
  && JSON.stringify(fillTransport.calls[0].body) === JSON.stringify({
    kind: 'generate',
    book: 'book-cov',
    code: 'c-cov',
    replace: true,
    choice: { mode: 'follow' },
    scope: 'section',
    section: 's-4.1',
    only: ['thm-cor-1', 'thm-cor-2', 'def-x', 'lem-y'],
  })
  && getNoteTask('book-cov', 'c-cov')?.section === 's-4.1', fillTransport.calls)
const wholeGapTransport = recorder(() => response(202, { ok: true, taskId: 'task-fill-whole' }))
const wholeGapId = await noteCoverageFill('book-cov2', 'c-cov2', {
  state: 'done', coverage: { expected: 3, written: 2, missing: ['a'] },
}, { request: wholeGapTransport.request })
ok('a task with no section fills with only, keeping the whole-chapter body',
  wholeGapId === 'task-fill-whole'
  && JSON.stringify(wholeGapTransport.calls[0].body.only) === '["a"]'
  && wholeGapTransport.calls[0].body.section === undefined
  && wholeGapTransport.calls[0].body.scope === undefined, wholeGapTransport.calls)
const noFillTransport = recorder(() => response(202, { ok: true, taskId: 'task-never' }))
const noFillId = await noteCoverageFill('book-cov3', 'c-cov3', {
  state: 'done', coverage: { expected: 1, written: 1, missing: [] },
}, { request: noFillTransport.request })
ok('a complete run sends no fill request', noFillId === '' && noFillTransport.calls.length === 0,
  noFillTransport.calls)
clearNoteTaskFlights()
ok('the panel renders the line only on done and fills through the store',
  panelText.includes("state === 'done' ? h(NoteCoverageLine, { task, onFill: fill, filling })")
  && panelText.includes('noteCoverageFill(bookId, code, task)')
  && panelText.includes("from './task-store.js'"), true)

/* --------------------------------------------- 13c. the prefix/OCR gate -- */

// 「生成本章笔记」 may not start before the Host would accept it: the entry is
// disabled while the chapter has no shared prefix (missing or stale) and, on a
// scan, no finished OCR sidecar. The gate mirrors the Host's 409s from the chat
// pane's existing read-only `GET chapter-prefix`, reuses those sentences as the
// button's title, and adds no locale key. A read that fails fails open.
useDictionary(zh)
const gateFor = status => noteSourceGate({ status })

ok('no status read yet is loading',
  noteSourceGate() === 'loading' && noteSourceGate({ status: null }) === 'loading')
ok('a failed read fails open to pressable',
  noteSourceGate({ failed: true }) === 'ready' && noteSourceGateOpen('ready') === true)
ok('a missing prefix is no-prefix', gateFor({ prefix: 'missing' }) === 'no-prefix')
ok('a stale prefix is no-prefix too', gateFor({ prefix: 'stale' }) === 'no-prefix')
ok('a ready prefix over a text layer is ready', gateFor({ prefix: 'ready', scan: false }) === 'ready')
ok('a scan with finished OCR is ready',
  gateFor({ prefix: 'ready', scan: true, ocr: { state: 'done' } }) === 'ready')
ok('a scan without OCR is no-ocr',
  gateFor({ prefix: 'ready', scan: true, ocr: { state: 'missing' } }) === 'no-ocr')
ok('a scan while OCR runs is still no-ocr',
  gateFor({ prefix: 'ready', scan: true, ocr: { state: 'running' } }) === 'no-ocr')
ok('a scan with no OCR field is no-ocr', gateFor({ prefix: 'ready', scan: true }) === 'no-ocr')
ok('only a known missing prerequisite closes the entry',
  noteSourceGateOpen('no-prefix') === false && noteSourceGateOpen('no-ocr') === false
  && noteSourceGateOpen('loading') === true)
ok('the gate reuses the 409 copy instead of new wording',
  noteSourceGateKey('no-prefix') === 'noteErrorNeedPrefix'
  && noteSourceGateKey('no-ocr') === 'noteErrorNoOcr'
  && noteSourceGateKey('ready') === '' && noteSourceGateKey('loading') === '')
ok('an open gate stops re-reading', noteSourceGateDelay('ready', { prefix: 'missing' }) === 0)
ok('a blocked gate re-reads slowly',
  noteSourceGateDelay('no-prefix', { prefix: 'missing' }) === NOTE_SOURCE_POLL_MS)
ok('a prefix being built re-reads fast',
  noteSourceGateDelay('no-prefix', { prefix: 'missing', building: true }) === NOTE_SOURCE_BUSY_MS)
ok('a running OCR re-reads fast',
  noteSourceGateDelay('no-ocr', { prefix: 'ready', scan: true, ocr: { state: 'running' } })
  === NOTE_SOURCE_BUSY_MS)

const entryButton = html => (html.match(/<button[^>]*md-note-task-open[^>]*>/u) ?? [''])[0]
const loadingEntry = renderToStaticMarkup(createElement(NoteTaskButton, { bookId: 'b', code: 'c', onOpen: () => {} }))
ok('the entry stays pressable while the status is still loading',
  loadingEntry.includes('data-note-source="loading"') && loadingEntry.includes('aria-busy="true"')
  && !entryButton(loadingEntry).includes('disabled'), entryButton(loadingEntry))
const noPrefixEntry = renderToStaticMarkup(createElement(NoteTaskButton, {
  bookId: 'b', code: 'c', onOpen: () => {}, sourceGate: 'no-prefix',
}))
ok('a chapter without a prefix disables the entry',
  entryButton(noPrefixEntry).includes('disabled=""'), entryButton(noPrefixEntry))
ok('the disabled entry explains itself with the existing need-prefix copy',
  noPrefixEntry.includes(zh.noteErrorNeedPrefix) && !noPrefixEntry.includes(zh.noteGenerateHint),
  noPrefixEntry.slice(0, 400))
ok('the disabled entry keeps its button text',
  noPrefixEntry.includes(`>${zh.noteGenerate}</button>`), noPrefixEntry.slice(0, 300))
const noOcrEntry = renderToStaticMarkup(createElement(NoteTaskButton, {
  bookId: 'b', code: 'c', onOpen: () => {}, sourceGate: 'no-ocr',
}))
ok('a scanned chapter without OCR disables the entry with the no-ocr copy',
  entryButton(noOcrEntry).includes('disabled=""') && noOcrEntry.includes(zh.noteErrorNoOcr),
  noOcrEntry.slice(0, 400))
const readyEntry = renderToStaticMarkup(createElement(NoteTaskButton, {
  bookId: 'b', code: 'c', onOpen: () => {}, sourceGate: 'ready',
}))
ok('a ready chapter keeps the entry pressable with the old hint',
  !entryButton(readyEntry).includes('disabled') && readyEntry.includes(zh.noteGenerateHint)
  && !readyEntry.includes('aria-busy'), entryButton(readyEntry))
// The right column's entry is also its panel's on/off switch: a blocked chapter
// must not trap an already-open panel with no way back out.
const openBlocked = renderToStaticMarkup(createElement(NoteTaskButton, {
  bookId: 'b', code: 'c', open: true, onToggle: () => {}, sourceGate: 'no-prefix',
}))
ok('an already-open panel keeps its toggle pressable',
  !entryButton(openBlocked).includes('disabled') && openBlocked.includes('aria-expanded="true"'),
  entryButton(openBlocked))

/* -------------------------------------------------------- 14. locale keys -- */

const NOTE_KEYS = [
  'noteGenerate', 'noteGenerateHint', 'notePanelTitle', 'noteStarting', 'noteWaiting', 'noteRunning',
  'noteDone', 'noteDoneHint', 'noteFailed', 'noteSummaryFailed', 'noteRetry', 'noteElapsed', 'noteCards',
  'notePreviewTitle', 'notePreviewLoading', 'notePreviewPaused', 'notePreviewPausedSize',
  'notePreviewPausedTime', 'notePreviewPausedFailed', 'notePreviewPausedTask',
  'noteLog', 'noteLogHide', 'noteLogEmpty', 'noteLogLoading', 'noteLogFailed', 'noteLogTruncated',
  'noteUsageSummary', 'noteUsageEmpty', 'noteOrganize', 'noteFillEmpty', 'noteRebuild',
  'notesTaskStop', 'notesTaskStopping',
  'noteErrorNeedPrefix', 'noteErrorNoSource', 'noteErrorNoOcr', 'noteErrorNoText', 'noteErrorTimeout',
  'noteErrorMissing', 'noteErrorGeneric', 'noteErrorUnknown',
]
ok('every new key exists in zh', NOTE_KEYS.every(key => typeof zh[key] === 'string' && zh[key] !== ''))
ok('every new key exists in en', NOTE_KEYS.every(key => typeof en[key] === 'string' && en[key] !== ''))
ok('the error copy covers the Host 409 codes',
  typeof zh.noteErrorNeedPrefix === 'string' && typeof zh.noteErrorNoSource === 'string'
  && typeof zh.noteErrorNoOcr === 'string' && typeof zh.noteErrorNoText === 'string')

/* ------------------------------------------------ rebuild keeps its scope -- */
// 2026-12-14: 「重建」 used to start a whole-chapter run and quietly write the
// sections nobody chose. It now names the addresses that already carry a card,
// so the run rewrites exactly what is there.
const rebuildRecorder = recorder((count, method) => (method === 'GET'
  ? response(200, {
    ok: true,
    notebook: { cards: [{ address: 'thm-cor-1' }, { address: 'thm-def-2' }, { address: 'thm-cor-1' }] },
  })
  : response(202, { ok: true, taskId: 'task-rebuild' })))
const rebuildId = await startNoteTaskIfWritten('book-rb', 'c-rb', { request: rebuildRecorder.request })
ok('a rebuild returns the task id of the run it started', rebuildId === 'task-rebuild', rebuildId)
ok('a rebuild names exactly the written addresses, deduplicated',
  rebuildRecorder.calls.length === 2
  && JSON.stringify(rebuildRecorder.calls[1].body.only) === JSON.stringify(['thm-cor-1', 'thm-def-2']),
  rebuildRecorder.calls.map(call => call.body))
ok('a rebuild asks for no section and no whole-chapter widening',
  rebuildRecorder.calls[1].body.section === undefined
  && rebuildRecorder.calls[1].body.scope === undefined, rebuildRecorder.calls[1].body)
const emptyRebuild = recorder(() => response(200, { ok: true, notebook: { cards: [] } }))
ok('an unwritten chapter starts nothing on 重建',
  (await startNoteTaskIfWritten('book-rb2', 'c-rb2', { request: emptyRebuild.request })) === ''
  && emptyRebuild.calls.length === 1, emptyRebuild.calls)

console.log(`\n${checks} checks`)
if (checks < 30) {
  console.log('FAIL  fewer than 30 checks')
  process.exitCode = 1
}
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exitCode = 1
}
