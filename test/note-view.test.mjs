/**
 * N4: the saved chapter-notes view (全部 / 节选 + print), client half.
 *
 *   node test/note-view.test.mjs
 *
 * Plain Node. The URL/cache/HTTP adapter is called directly through an injected
 * transport (no route, no network); the frame, the entry and the panel are
 * rendered with `react-dom/server`; the wiring that cannot run without a
 * browser (the reader-bar entry, the sandbox flags, the print path and the
 * no-localStorage promise) is read at the source seam.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/note-view
 */
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  NOTE_VIEW_TIMEOUT_MS,
  NOTE_VIEWS,
  NoteViewButton,
  NoteViewFrame,
  NoteViewPanel,
  NoteViewStage,
  clearNoteHtmlCache,
  fetchNoteHtml,
  forgetNoteHtml,
  noteHtmlKey,
  noteHtmlPath,
  noteStageMode,
  noteStageStatus,
} from '../src/client/features/notes/view.js'
import { NoteTaskButton } from '../src/client/features/notes/panel.js'
import { clearNoteTaskFlights, noteNotebookHasCards } from '../src/client/features/notes/task.js'
import { clearNoteTasks, getNoteTask, startNoteTaskIfWritten } from '../src/client/features/notes/task-store.js'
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

/** A response like `requestRaw` resolves. */
function response(status, text) {
  return { status, ok: status >= 200 && status < 300, text }
}

/** A transport that records each call and delegates the answer. */
function recorder(handler) {
  const calls = []
  const request = async (method, path, body, timeoutMs) => {
    calls.push({ method, path, body, timeoutMs })
    return handler(calls.length, method, path)
  }
  return { request, calls }
}

useDictionary(zh)

/* ---------------------------------------------------------- 1. views -- */

ok('the view list is full then polished', JSON.stringify(NOTE_VIEWS) === JSON.stringify(['full', 'polished']))
ok('the view list is frozen', Object.isFrozen(NOTE_VIEWS))
ok('the page budget is wide enough for a whole chapter', NOTE_VIEW_TIMEOUT_MS >= 20000, NOTE_VIEW_TIMEOUT_MS)

/* ------------------------------------------------------ 2. URL encoding -- */

ok('both ids and the view are in the query',
  noteHtmlPath('book 1', 'c/01', 'polished') === 'note-html?book=book%201&code=c%2F01&view=polished',
  noteHtmlPath('book 1', 'c/01', 'polished'))
ok('a Chinese book id is percent-encoded',
  noteHtmlPath('数学分析', 'c01', 'full') === `note-html?book=${encodeURIComponent('数学分析')}&code=c01&view=full`)
ok('a missing view means full', noteHtmlPath('b', 'c01', '') === 'note-html?book=b&code=c01&view=full')
ok('an unknown view means full', noteHtmlPath('b', 'c01', 'all') === 'note-html?book=b&code=c01&view=full')
ok('missing ids become empty values', noteHtmlPath(undefined, null, 'polished') === 'note-html?book=&code=&view=polished')
ok('the cache key names the same three facts', noteHtmlKey('b', 'c01', 'polished') === 'b|c01|polished')

/* -------------------------------------------------------- 3. fetch/cache -- */

clearNoteHtmlCache()
const shared = recorder(() => response(200, '<!doctype html><p>full</p>'))
const first = await fetchNoteHtml('b', 'c01', 'full', { request: shared.request })
ok('a successful fetch returns the Host HTML', first === '<!doctype html><p>full</p>')
ok('the fetch is a GET to note-html', shared.calls.length === 1 && shared.calls[0].method === 'GET'
  && shared.calls[0].path === 'note-html?book=b&code=c01&view=full', shared.calls)
ok('the fetch carries the wide budget', shared.calls[0].timeoutMs === NOTE_VIEW_TIMEOUT_MS)
ok('a repeated view reuses the memory copy without a request',
  await fetchNoteHtml('b', 'c01', 'full', { request: shared.request }) === first && shared.calls.length === 1)

const polished = recorder(() => response(200, '<!doctype html><p>polished</p>'))
ok('switching the view asks for the other projection',
  await fetchNoteHtml('b', 'c01', 'polished', { request: polished.request }) === '<!doctype html><p>polished</p>'
  && polished.calls.length === 1)

forgetNoteHtml('b', 'c01')
const afterForget = recorder(() => response(200, '<!doctype html><p>fresh</p>'))
ok('forgetNoteHtml drops both projections of the chapter',
  await fetchNoteHtml('b', 'c01', 'full', { request: afterForget.request }) === '<!doctype html><p>fresh</p>'
  && afterForget.calls.length === 1)

clearNoteHtmlCache()
const afterClear = recorder(() => response(200, '<!doctype html><p>fresh2</p>'))
ok('clearNoteHtmlCache drops everything',
  await fetchNoteHtml('b', 'c01', 'full', { request: afterClear.request }) === '<!doctype html><p>fresh2</p>')

const failing = recorder(() => response(404, JSON.stringify({ ok: false, error: { code: 'unknown-chapter', message: '没有这章' } })))
let failure = null
try {
  await fetchNoteHtml('b-missing', 'c99', 'full', { request: failing.request })
} catch (reason) {
  failure = reason
}
ok('a failed page keeps its Host code', failure !== null && failure.code === 'unknown-chapter', failure)
ok('a failed page keeps the Host sentence', failure !== null && failure.message === '没有这章')
ok('a failed page is not cached',
  await fetchNoteHtml('b-missing', 'c99', 'full', { request: recorder(() => response(200, '<p>ok</p>')).request }) === '<p>ok</p>')

const empty = recorder(() => response(200, '   '))
let emptyError = null
try {
  await fetchNoteHtml('b2', 'c01', 'full', { request: empty.request })
} catch (reason) {
  emptyError = reason
}
ok('an empty page is a failure', emptyError !== null && emptyError.code === 'empty-note')
ok('an empty page is not cached',
  await fetchNoteHtml('b2', 'c01', 'full', { request: recorder(() => response(200, '<p>later</p>')).request }) === '<p>later</p>')

let missingError = null
try {
  await fetchNoteHtml('', 'c01', 'full', { request: recorder(() => response(200, '<p>x</p>')).request })
} catch (reason) {
  missingError = reason
}
ok('fetching without a chapter is refused locally', missingError !== null && missingError.code === 'missing-chapter')

let timeoutError = null
const timeoutRequest = async () => {
  const error = new Error('timeout')
  error.code = 'timeout'
  throw error
}
try {
  await fetchNoteHtml('b3', 'c01', 'full', { request: timeoutRequest })
} catch (reason) {
  timeoutError = reason
}
ok('a transport timeout reaches the panel', timeoutError !== null && timeoutError.code === 'timeout')
ok('a timeout is not cached',
  await fetchNoteHtml('b3', 'c01', 'full', { request: recorder(() => response(200, '<p>retry</p>')).request }) === '<p>retry</p>')

/* ---------------------------------------------------- 4. rendered frame -- */

const frameHtml = renderToStaticMarkup(createElement(NoteViewFrame, { html: '<p>x</p>', title: 't' }))
ok('the frame is the print frame', frameHtml.includes('class="md-print-frame md-note-view-frame"'), frameHtml)
ok('the frame is script-only sandboxed', frameHtml.includes('sandbox="allow-scripts allow-modals"'), frameHtml)
ok('the frame never gets same-origin', !frameHtml.includes('allow-same-origin'))
ok('the frame carries the page in srcDoc', /srcDoc="&lt;p&gt;x&lt;\/p&gt;"/u.test(frameHtml), frameHtml)
ok('the frame has a title', frameHtml.includes('title="t"'))
// 2026-12-11: the Host page is a complete document and cannot see the shell,
// so the frame stamps the shell palette on its `<html>` before `srcDoc`.
const darkFrameHtml = renderToStaticMarkup(createElement(NoteViewFrame, {
  html: '<!doctype html>\n<html lang="zh"><body>x</body></html>', title: 't', dark: true,
}))
ok('a dark shell stamps data-theme="dark" on the Host html tag',
  /data-theme=&quot;dark&quot;/u.test(darkFrameHtml), darkFrameHtml.slice(0, 400))
const lightFrameHtml = renderToStaticMarkup(createElement(NoteViewFrame, {
  html: '<!doctype html>\n<html lang="zh"><body>x</body></html>', title: 't',
}))
ok('a frame told nothing stays light', /data-theme=&quot;light&quot;/u.test(lightFrameHtml), lightFrameHtml.slice(0, 400))
ok('stamping keeps the Host lang attribute', /lang=&quot;zh&quot;/u.test(darkFrameHtml), darkFrameHtml.slice(0, 400))

/* ----------------------------------------------------- 5. rendered entry -- */

const buttonHtml = renderToStaticMarkup(createElement(NoteViewButton, { bookId: 'b', code: 'c' }))
ok('the reader entry is the saved-notes copy', buttonHtml.includes('查看笔记'), buttonHtml)
ok('the entry is a collapsed dialog trigger',
  buttonHtml.includes('aria-haspopup="dialog"') && buttonHtml.includes('aria-expanded="false"'), buttonHtml)
ok('the closed entry renders no panel', !buttonHtml.includes('md-note-view-panel'))

const panelHtml = renderToStaticMarkup(createElement(NoteViewPanel, { bookId: 'b', code: 'c', onClose: () => {} }))
ok('the panel is a dialog layer', panelHtml.includes('role="dialog"') && panelHtml.includes('data-note-view="full"'), panelHtml.slice(0, 300))
ok('the panel is absolute, not a modal', panelHtml.includes('position:absolute'), panelHtml.slice(0, 400))
ok('the default panel keeps the 100% reader bar geometry',
  panelHtml.includes('top:56px') && panelHtml.includes('right:12px')
  && panelHtml.includes('width:min(720px, calc(100% - 24px))')
  && panelHtml.includes('max-height:calc(100% - 72px)'), panelHtml.slice(0, 400))
const zonePanelHtml = renderToStaticMarkup(createElement(NoteViewPanel, { bookId: 'b', code: 'c', zone: true, onClose: () => {} }))
ok('the zone panel spans the notes row, not a narrow box',
  zonePanelHtml.includes('width:min(760px, calc(100% - 24px))')
  && zonePanelHtml.includes('max-height:min(72vh, calc(100vh - 240px))')
  && zonePanelHtml.includes('top:calc(100% + 4px)')
  && zonePanelHtml.includes('left:8px')
  && !zonePanelHtml.includes('top:56px'), zonePanelHtml.slice(0, 500))
ok('both views are offered with a pressed state',
  zonePanelHtml.includes('>全部</button>') && zonePanelHtml.includes('>节选</button>')
  && zonePanelHtml.includes('aria-pressed="true"') && zonePanelHtml.includes('aria-pressed="false"'), zonePanelHtml.slice(0, 700))
ok('the panel reads the Host page', zonePanelHtml.includes('正在读取笔记…'))
ok('print starts disabled while the page loads', /<button[^>]*disabled=""[^>]*>打印<\/button>/u.test(zonePanelHtml), zonePanelHtml.slice(-500))
ok('the panel closes with the shared copy', zonePanelHtml.includes('>关闭</button>'))

// Boss 2026-12-11 15:5x: the saved-notes page was too small. The preview frame
// is now taller, and the side notes row opens the panel from the full-width zone.
const viewFrameHtml = renderToStaticMarkup(createElement(NoteViewFrame, { html: '<p>x</p>' }))
ok('the saved-notes page is taller', viewFrameHtml.includes('height:min(60vh, 560px)'), viewFrameHtml.slice(0, 300))

const sideRowView = (() => {
  const sideText = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
  const start = sideText.indexOf('const notesRow = chapterDocument')
  return start < 0 ? '' : sideText.slice(start, sideText.indexOf('const groupContent = {', start))
})()
ok('the side notes row controls the view panel it owns',
  sideRowView.includes('h(NoteViewButton,')
  && sideRowView.includes('zone: true')
  && sideRowView.includes("open: activeNotesPanel === 'view'")
  && sideRowView.includes('onToggle: () => toggleNotesPanel(\'view\')')
  && sideRowView.includes('review: false')
  && sideRowView.includes('h(NotesReviewButton,'), sideRowView.slice(0, 300))
// B1 (2026-12-11): a split pane hands the row an `onOpen`, so the entry lights
// the notebook tab there instead of opening the panel; the right column keeps
// the panel because it has no tab strip to open.
ok('the side notes row hands a split pane the tab opener',
  sideRowView.includes('onOpen: openNotebook,')
  && readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
    .includes("const openNotebook = typeof props.onOpenNotebook === 'function' ? props.onOpenNotebook : null"),
  sideRowView.slice(0, 400))

// Controlled use: the side row owns `open`, while the default (the 100% reader
// bar) keeps the component's own state and its nested 复习 entry.
const controlledOpen = renderToStaticMarkup(createElement(NoteViewButton, {
  bookId: 'b', code: 'c', open: true, onToggle: () => {}, review: false,
}))
ok('a controlled view entry renders its panel while open',
  controlledOpen.includes('md-note-view-panel') && controlledOpen.includes('aria-expanded="true"'), controlledOpen.slice(0, 300))
ok('a controlled view entry can drop the nested review entry',
  !controlledOpen.includes('md-note-review-open') && !controlledOpen.includes('>复习<'), controlledOpen.slice(0, 500))
const controlledClosed = renderToStaticMarkup(createElement(NoteViewButton, {
  bookId: 'b', code: 'c', open: false, onToggle: () => {},
}))
ok('a controlled view entry stays closed when told so',
  !controlledClosed.includes('md-note-view-panel') && controlledClosed.includes('md-note-review-open'), controlledClosed.slice(0, 300))

// B1 (2026-12-11): the notebook is a tab in the 100% column and in a split
// pane. With an `onOpen` the entry lights that tab and renders no panel; the
// right column (no tab strip) keeps the panel above.
const tabEntryHtml = renderToStaticMarkup(createElement(NoteViewButton, {
  bookId: 'b', code: 'c', onOpen: () => {}, review: false,
}))
ok('a tab entry opens a tab and renders no panel',
  !tabEntryHtml.includes('md-note-view-panel') && tabEntryHtml.includes('aria-pressed="false"')
  && !tabEntryHtml.includes('aria-haspopup'), tabEntryHtml.slice(0, 300))
ok('a lit tab entry reads as pressed',
  renderToStaticMarkup(createElement(NoteViewButton, {
    bookId: 'b', code: 'c', onOpen: () => {}, review: false, active: true,
  })).includes('aria-pressed="true"'), true)
ok('the notebook stage is exported for the two surfaces', typeof NoteViewStage === 'function')
const stageHtml = renderToStaticMarkup(createElement(NoteViewStage, { bookId: 'b', code: 'c', fill: false, active: true }))
ok('the tab stage carries its own view switch and print',
  stageHtml.includes('md-note-stage') && stageHtml.includes('>全部</button>')
  && stageHtml.includes('>节选</button>') && stageHtml.includes('>打印</button>'), stageHtml.slice(0, 600))
ok('the tab stage has no close button of its own', !stageHtml.includes('md-note-view-panel'))
// B2 (2026-12-11): the stage is also the generation surface; with no task it
// keeps B1's saved page and always ends on the fixed action footer.
ok('with no task the stage is the saved page',
  noteStageMode(null) === 'saved' && noteStageStatus(null, null) === 'idle')
ok('a stored task switches the stage to the live generation',
  noteStageMode({ taskId: 't1' }) === 'task' && noteStageStatus({ taskId: '' }, null) === 'starting')
ok('a failed start falls back to the saved page',
  noteStageMode({ taskId: '', error: { key: 'noteErrorNoOcr' } }) === 'saved')
// 2026-12-13: the notebook actions are 30px circles; 2026-12-16 adds the
// additive 「填入全文的空卡片」 circle between 整理 and 重建. Its enablement is
// proved asynchronously from source+notebook, so an SSR first paint stays
// disabled until a client effect has proved there is a gap.
const stageButtons = [...stageHtml.matchAll(/<button[^>]*>/gu)].map(match => match[0])
const notebookButtons = stageButtons.filter(tag => tag.includes('md-note-organize')
  || tag.includes('md-note-fill-empty') || tag.includes('md-note-rebuild') || tag.includes('md-note-delete'))
const rebuildButton = notebookButtons.find(tag => tag.includes(`aria-label="${zh.noteRebuild}"`)) ?? ''
const fillEmptyButton = notebookButtons.find(tag => tag.includes('md-note-fill-empty')) ?? ''
ok('the stage footer offers the four notebook actions as circles',
  stageHtml.includes('md-note-stage-footer')
  && notebookButtons.length === 4
  && notebookButtons.every(tag => tag.includes('class="md-icon-btn ')
    && tag.includes('width:30px')
    && tag.includes('height:30px')
    && tag.includes('border-radius:50%')
    && tag.includes('color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 6%, transparent)'))
  && notebookButtons.some(tag => tag.includes(`aria-label="${zh.noteOrganize}"`))
  && notebookButtons.some(tag => tag.includes(`aria-label="${zh.noteFillEmpty}"`))
  && notebookButtons.some(tag => tag.includes(zh.insightsDelete)),
  stageHtml.slice(-500))
ok('the four icons are inline SVG strokes reading currentColor, not images',
  (stageHtml.match(/<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"/gu) ?? []).length === 4
  && !stageHtml.includes('<img'), stageHtml.slice(-500))
ok('the SSR fill-empty button waits disabled until gaps are proved', fillEmptyButton.includes('disabled=""'), fillEmptyButton)
ok('the old log toggle and generate button left the stage footer',
  !stageHtml.includes('查看日志') && !stageHtml.includes('生成本章笔记'), stageHtml.slice(-500))
ok('the stage footer sits outside the scrolling body',
  stageHtml.includes('md-note-stage-body')
  && stageHtml.indexOf('md-note-stage-body') < stageHtml.indexOf('md-note-stage-footer')
  && !stageHtml.slice(stageHtml.indexOf('md-note-stage-body'), stageHtml.indexOf('md-note-stage-footer'))
    .includes('查看日志'), stageHtml.slice(-700))
ok('the saved stage offers 重建, the same generation path',
  rebuildButton !== '' && !rebuildButton.includes('disabled'), stageHtml.slice(-500))
const fillFrameHtml = renderToStaticMarkup(createElement(NoteViewFrame, { html: '<p>x</p>', fill: true }))
ok('a filling frame takes the height its stage leaves',
  fillFrameHtml.includes('height:auto') && fillFrameHtml.includes('flex:1 1 auto')
  && fillFrameHtml.includes('sandbox="allow-scripts allow-modals"'), fillFrameHtml.slice(0, 300))

/* ------------------------- 5b. the entry starts only once written (2026-12-13) -- */

// The boss's real log: a press on 「生成本章笔记」 in a chapter with no card yet
// started a whole-chapter model run (22 pages of pdf_text, 203 s, 0 cards). The
// first generation of an unwritten chapter is its Host skeleton instead, so the
// entry may only open the notes page; a written chapter keeps the old
// whole-chapter regeneration.
clearNoteTaskFlights()
clearNoteTasks()
const unwrittenBook = 'note-entry-unwritten'
const unwrittenTransport = recorder((index, method) => (method === 'GET'
  ? response(200, JSON.stringify({ ok: true, notebook: { format: 1, cards: [] } }))
  : response(202, JSON.stringify({ ok: true, taskId: 'task-unwritten' }))))
const unwrittenStart = await startNoteTaskIfWritten(unwrittenBook, 'c01', { request: unwrittenTransport.request })
ok('an entry press on an unwritten chapter starts no task', unwrittenStart === '')
ok('it only reads the notebook: zero POSTs',
  unwrittenTransport.calls.length === 1 && unwrittenTransport.calls[0].method === 'GET',
  unwrittenTransport.calls)
ok('the read is the existing GET notebook',
  unwrittenTransport.calls[0].path === `notebook?book=${unwrittenBook}&code=c01`, unwrittenTransport.calls[0].path)
ok('an unwritten chapter leaves no task record for the tab to follow', getNoteTask(unwrittenBook, 'c01') === null)

const writtenBook = 'note-entry-written'
const writtenTransport = recorder((index, method) => (method === 'GET'
  ? response(200, JSON.stringify({ ok: true, notebook: { format: 1, cards: [{ address: 'thm-thm-1.1' }] } }))
  : response(202, JSON.stringify({ ok: true, taskId: 'task-written' }))))
const writtenStart = await startNoteTaskIfWritten(writtenBook, 'c01', { request: writtenTransport.request })
ok('a written chapter keeps the old whole-chapter start',
  writtenStart === 'task-written' && writtenTransport.calls.map(call => call.method).join(',') === 'GET,POST',
  writtenTransport.calls)
ok('the start is the same note-task body',
  writtenTransport.calls[1].path === 'note-task'
  && writtenTransport.calls[1].body.kind === 'generate'
  && writtenTransport.calls[1].body.replace === true, writtenTransport.calls[1])
ok('the written start is the tab\'s task', getNoteTask(writtenBook, 'c01')?.taskId === 'task-written')

// A read that cannot answer posts nothing: a broken read must never turn into a
// 200-second run, and the entry shows the existing failure line instead.
const brokenRead = recorder(() => response(500, JSON.stringify({
  ok: false, error: { code: 'notebook-failed', message: '读不了' },
})))
let readFailure = null
try {
  await startNoteTaskIfWritten('note-entry-broken', 'c01', { request: brokenRead.request })
} catch (reason) {
  readFailure = reason
}
ok('a failed notebook read posts nothing',
  readFailure !== null && !brokenRead.calls.some(call => call.method === 'POST'), brokenRead.calls)
ok('the failed read keeps its Host code', readFailure !== null && readFailure.code === 'notebook-failed')

ok('a notebook with no addressed card is unwritten',
  !noteNotebookHasCards(null) && !noteNotebookHasCards({}) && !noteNotebookHasCards({ cards: [] })
  && !noteNotebookHasCards({ cards: [{ id: 'card-x' }, null] }))
ok('any addressed card makes the chapter written',
  noteNotebookHasCards({ cards: [{ address: 'thm-thm-1.1' }] }))
const entryPanelText = readFileSync(new URL('../src/client/features/notes/panel.js', import.meta.url), 'utf8')
ok('the 生成本章笔记 entry starts through the gated store call',
  entryPanelText.includes('startNoteTaskIfWritten(props.bookId, props.code)')
  && !entryPanelText.includes('startNoteTaskFor(props.bookId, props.code)'))
// The tab entry still renders the same copy, so the first press reads as the
// notes page's own entry rather than a silent no-op.
ok('the tab entry keeps the 生成本章笔记 copy',
  renderToStaticMarkup(createElement(NoteTaskButton, { bookId: 'b', code: 'c', onOpen: () => {} }))
    .includes(zh.noteGenerate))

/* ------------------------------------------------------ 6. source seams -- */

const viewText = readFileSync(new URL('../src/client/features/notes/view.js', import.meta.url), 'utf8')
const viewCode = stripCommentsAndStrings(viewText)
const readerText = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
const barStart = readerText.indexOf("className: 'md-reader-bar'")
const subbarStart = readerText.indexOf("className: 'md-reader-subbar'")
const barBlock = barStart < 0 || subbarStart < 0 ? '' : readerText.slice(barStart, subbarStart)
const subbarBlock = subbarStart < 0 ? '' : readerText.slice(subbarStart)

ok('the adapter uses the raw request helper', viewText.includes('requestRaw'))
ok('the adapter knows the note-html route', viewText.includes('note-html?'))
ok('the stage renders the live generation from the task store',
  viewText.includes('getNoteTask(bookId, code)') && viewText.includes('listNoteTask(taskId)')
  && viewText.includes('postNotePreview(bookId, code, cards)'))
ok('the stage reads the official page once the saved mode or the task is done',
  /if \(!active \|\| mode !== 'saved'\)/u.test(viewText) && /if \(!active \|\| !done\)/u.test(viewText))
ok('the view feature writes no localStorage', !viewCode.includes('localStorage'))
ok('the view feature adds no stylesheet of its own',
  !viewText.includes('app/theme') && !viewText.includes('document.createElement(\'style\')'))
ok('the saved page follows the shell palette through the shared helper',
  viewText.includes("from '../../shared/theme.js'")
  && viewText.includes('withDocumentTheme(html, props.dark === true)')
  && viewText.includes('useThemeDark()'), true)
ok('the view page is fed from srcDoc', viewText.includes('srcDoc:'))
ok('the page is sandboxed with scripts and modals', viewText.includes("sandbox: 'allow-scripts allow-modals'"))
ok('the page never gets same-origin', !viewCode.includes('allow-same-origin'))
ok('print follows the existing iframe path',
  viewText.includes('contentWindow') && viewText.includes('win.focus()') && viewText.includes('win.print()'))
ok('a refused print dialog is said out loud', viewText.includes("format('printBlocked')"))
ok('the panel styles with --pdf-* tokens',
  viewText.includes('var(--pdf-border') && viewText.includes('var(--pdf-surface'))
ok('the panel adds no hardcoded colour', !/#[0-9a-f]{3,8}\b/iu.test(viewText))
// 2026-12-13: the footer's circles are a shared primitive in `panel.js` — one
// class, 30px, a 6% wash that doubles to 12% on hover (the one state a
// stylesheet would hold, done with the button's own inline style), and the
// three notebook verbs untouched.
const panelText = readFileSync(new URL('../src/client/features/notes/panel.js', import.meta.url), 'utf8')
ok('the notebook circles are .md-icon-btn with a 6% wash and a 12% hover',
  panelText.includes("className: `md-icon-btn${extra}`")
  && panelText.includes('6%, transparent')
  && panelText.includes('12%, transparent')
  && /width: '30px'/u.test(panelText) && /height: '30px'/u.test(panelText)
  && /borderRadius: '50%'/u.test(panelText))
ok('the three circles keep their actions: organize / rebuild / reset-guide',
  panelText.includes("onClick: () => run('organize')")
  && panelText.includes('onClick: rebuild')
  && panelText.includes("onClick: () => run('reset-guide')")
  && panelText.includes("label: format('noteOrganize')")
  && panelText.includes("label: format('noteRebuild')"), panelText.slice(panelText.indexOf('function NoteNotebookActions')))
ok('the panel is a reader-pane absolute layer, not a new modal',
  viewText.includes("position: 'absolute'") && viewText.includes("role: 'dialog'"))

ok('the reader imports the saved-notes entry', readerText.includes("from '../notes/view.js'"))
// 2026-12-14: the entries left the top bar for the tool row's 笔记 block, right
// after 聊天 — that row wraps to two lines anyway, and the top bar (which never
// wraps) had been paying for them with the 定理/定义 chip.
const notesBlockAt = subbarBlock.indexOf("'data-label': format('noteGroup')")
const notesBlock = notesBlockAt < 0 ? '' : subbarBlock.slice(notesBlockAt, notesBlockAt + 1200)
ok('the entries live in the tool row, not the top bar',
  !barBlock.includes('h(NoteViewButton') && !barBlock.includes('h(NoteTaskButton'))
ok('the entries are one 笔记 block beside the 聊天 block',
  notesBlock.includes('h(NoteTaskButton, {')
  && notesBlock.indexOf('h(NoteTaskButton, {') < notesBlock.indexOf('h(NoteViewButton, {')
  && notesBlock.indexOf('h(NoteViewButton, {') < notesBlock.indexOf('h(NotesReviewButton, {'), notesBlock.slice(0, 240))
ok('the 笔记 block follows the 聊天 block in that row',
  subbarBlock.indexOf("'data-label': format('chatTabLabel')") >= 0
  && subbarBlock.indexOf("'data-label': format('chatTabLabel')") < subbarBlock.indexOf("'data-label': format('noteGroup')"))
ok('the entries only exist on a chapter document',
  (readerText.match(/chapterDocument && props\.wholeBook !== true/gu) ?? []).length >= 1)

/* ------------------------------- 6b. N6b-3: the note-page bridge (12-11) -- */

// The Host page reports a clicked card to its parent; the stage is that parent
// in both surfaces. The pure protocol/registry is `test/address-bridge.test.mjs`;
// these pins are the wiring a DOM would otherwise be needed to observe.
const noteStageAt = viewText.indexOf('function NoteViewStage(')
const noteStageText = noteStageAt < 0
  ? ''
  : viewText.slice(noteStageAt, viewText.indexOf('function NoteViewButton(', noteStageAt))
const paneReaderText = readFileSync(new URL('../src/client/app/panes/reader.js', import.meta.url), 'utf8')
ok('the stage imports the one address bridge',
  /from '\.\.\/workspace\/address-bridge\.js'/u.test(viewText)
  && noteStageText.includes('registerAddressFrame') && noteStageText.includes('readOpenAddress'), true)
ok('the note frame registers on load and unregisters on unmount',
  (noteStageText.match(/frameRef: attachFrame,/gu) ?? []).length === 2
  && (noteStageText.match(/onLoad: bindFrame,/gu) ?? []).length === 2
  && /registerAddressFrame\(win, \{ kind: 'note', bookId, code \}\)/u.test(noteStageText)
  && /frameOff\.current\(\)/u.test(noteStageText), noteStageText.slice(0, 400))
ok('the live preview page is the same kind of bridge frame',
  /html: preview\.html,[\s\S]{0,220}frameRef: attachFrame,[\s\S]{0,80}onLoad: bindFrame,/u.test(noteStageText), true)
ok('the frame ref is a stable callback so the once-a-second repaint keeps it',
  /const attachFrame = useCallback\(node => \{/u.test(noteStageText), noteStageText.slice(0, 500))
ok('the stage hears only its own frame and only a P4 open message',
  /const address = readOpenAddress\(event, win\)/u.test(noteStageText)
  && /if \(address === ''\) return/u.test(noteStageText), true)
ok('a clicked card is handed up as (address, note, chapter)',
  /props\.onOpenAddress\(address, 'note', bookId, code\)/u.test(noteStageText), true)
ok('the note frame accepts the load hook',
  /onLoad: typeof props\.onLoad === 'function' \? props\.onLoad : undefined/u.test(viewText), true)
ok('the 100% reader passes the stage the PDF-page resolver',
  paneReaderText.includes('onOpenAddress: openNoteAddress')
  && paneReaderText.includes('const openNoteAddress = useCallback((address, kind, bookId, code) =>'), true)

/* -------------------------------------------------------- 7. locale keys -- */

const NOTE_VIEW_KEYS = [
  'noteView', 'noteViewHint', 'noteViewTitle', 'noteViewFull', 'noteViewPolished',
  'noteViewLoading', 'noteViewFailed',
]
ok('every view key exists in zh', NOTE_VIEW_KEYS.every(key => typeof zh[key] === 'string' && zh[key] !== ''))
ok('every view key exists in en', NOTE_VIEW_KEYS.every(key => typeof en[key] === 'string' && en[key] !== ''))
ok('the view names are the agreed copy',
  zh.noteViewFull === '全部' && zh.noteViewPolished === '节选'
  && zh.noteViewHint.includes('全部 / 节选')
  && en.noteViewFull === 'All' && en.noteViewPolished === 'Excerpts'
  && en.noteViewHint.includes('all / excerpts')
  && zh.noteView === '查看笔记' && zh.noteViewFailed.includes('{message}'))
ok('the gallery entry stays out of the saved-notes switch while the add-on is unknown',
  !stageHtml.includes('本章图库') && !zonePanelHtml.includes('本章图库'),
  { stage: stageHtml.slice(0, 500), panel: zonePanelHtml.slice(0, 700) })

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
