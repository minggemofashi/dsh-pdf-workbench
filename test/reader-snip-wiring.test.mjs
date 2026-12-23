/**
 * Reader region-copy wiring (task-6): tool entry points, one-selection crop,
 * clipboard write, feedback and the page/document/drag race guards.
 *
 *   node test/reader-snip-wiring.test.mjs
 *
 * Real pointer capture, pdf.js rendering and the clipboard paste are hand-test
 * items; these checks pin the source seams and the cancellation order that a
 * fake browser cannot prove.
 */
import { readFileSync } from 'node:fs'

const reader = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
const side = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
const icons = readFileSync(new URL('../src/client/features/reader/icons.js', import.meta.url), 'utf8')
const chrome = readFileSync(new URL('../src/client/features/reader/chrome.js', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')
const locale = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')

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

/* ------------------------------------------------------- shared tool shape -- */

ok('the crop icon is shared by the main reader and the split preview',
  icons.includes("const SNIP_ICON = 'M6 2v16a2 2 0 0 0 2 2h14M2 6h16a2 2 0 0 1 2 2v14'")
  && reader.includes("import { ERASER_ICON, SNIP_ICON, annotIcon } from './icons.js'")
  && side.includes("import { ERASER_ICON, SNIP_ICON, annotIcon } from './icons.js'"))

ok('the hover panels label the snip tool with the lead-added key',
  chrome.includes("snip: 'annotSnip'")
  && reader.includes("panelTool === 'snip'")
  && side.includes("sidePanelTool === 'snip'")
  && reader.includes("format('annotSnipHint')")
  && side.includes("format('annotSnipHint')"))

ok('both panes use the shared crop helper and the blank clipboard module',
  reader.includes("import { cropPdfSnip, snipRectOf } from './snip.js'")
  && reader.includes("import { setSnipClip } from '../blanks/snip-clipboard.js'")
  && side.includes("import { cropPdfSnip, snipRectOf } from './snip.js'")
  && side.includes("import { setSnipClip } from '../blanks/snip-clipboard.js'"))

ok('region copy reuses the existing annotTool/tool state, not a second tool store',
  reader.includes("const [annotTool, setAnnotTool] = useState('')")
  && !/snipTool|setSnipTool/u.test(reader)
  && side.includes("const [tool, setTool] = useState('')")
  && !/snipTool|setSnipTool/u.test(side))

/* --------------------------------------------------------- main reader UI -- */

const drawHelper = reader.slice(reader.indexOf('const readerDrawTool ='), reader.indexOf('const strokeDraft ='))
ok('the subbar tool uses its label for aria-label and its hint for title',
  drawHelper.includes("title: typeof hint === 'string' && hint !== '' ? hint : format(labelKey)")
  && drawHelper.includes("'aria-label': format(labelKey)"))

const sideRailHelper = side.slice(side.indexOf('const sideRailTool ='), side.indexOf('const noteSeq ='))
ok('the split rail tool has a hint title and its label as aria-label',
  sideRailHelper.includes("title: typeof hint === 'string' && hint !== '' ? hint : format(labelKey)")
  && sideRailHelper.includes("'aria-label': format(labelKey)"))

ok('the main reader puts 框选复制 in both the top subbar and the rail',
  /readerDrawTool\('snip', 'annotSnip', SNIP_ICON, !snipReady, format\('annotSnipHint'\)\)/u.test(reader)
  && /railTool\('snip', 'annotSnip', SNIP_ICON, !snipReady, undefined, format\('annotSnipHint'\)\)/u.test(reader))

ok('region copy is disabled until the stage PDF is ready',
  /const snipReady = stageDoc !== null && stageDoc !== undefined && reader\.phase === 'ready'/u.test(reader)
  && /readerDrawTool\('snip'[^\n]*!snipReady/u.test(reader)
  && /railTool\('snip'[^\n]*!snipReady/u.test(reader)
  && /sideRailTool\('snip', 'annotSnip', SNIP_ICON, phase !== 'ready'/u.test(side)
  && /disabled: state\.phase !== 'ready', run: \(\) => toggleTool\('snip'\)/u.test(side))

ok('the split preview exposes region copy in its rail, tools menu and hover panel',
  /sideRailTool\('snip', 'annotSnip', SNIP_ICON, phase !== 'ready', format\('annotSnipHint'\)\)/u.test(side)
  && side.includes("id: 'snip', label: `${check(state.tool === 'snip')}${format('annotSnip')}`")
  && side.includes("sidePanelTool === 'snip'"))

/* --------------------------------------------------- reader pointer/draft -- */

ok('continuous drags pick the page under the pointer; single mode uses the stage page',
  reader.includes('const pageNo = !extended ? plane.pageAtPointer(event, pageNodes.current) : stagePage')
  && reader.includes('const pageNode = pageNodes.current.get(pageNo)')
  && /page: pageNo,\s*\n\s*doc: stageDoc,/u.test(reader)
  && /readerPage: reader\.page,/u.test(reader)
  && reader.includes('captureNode.getBoundingClientRect()'))

ok('the reader draws a clamped .md-snip-selection inside the stage capture layer',
  /const snipSelection = snipDraft === null \|\| annotTool !== 'snip'/u.test(reader)
  && reader.includes("className: 'md-snip-selection'")
  && reader.includes("annotTool === 'snip' ? 'md-canvas-capture md-snip-capture' : 'md-canvas-capture'")
  && reader.includes('}, snipSelection)'))

ok('pointer moves update the draft and the release hands it to one crop',
  /if \(snipDraftRef\.current !== null\) \{[\s\S]{0,900}setSnipDraft\(next\)/u.test(reader)
  && /\|\| snipDraftRef\.current !== null/u.test(reader)
  && /if \(snipDraftRef\.current !== null\) \{[\s\S]{0,350}void finishSnip\(draft\)/u.test(reader)
  && reader.includes('annotUpRef.current(event)'))

ok('a cancelled pointer clears the draft without cropping',
  /if \(event !== null && event !== undefined && event\.type === 'pointercancel'\) return/u.test(reader))

const finishAt = reader.indexOf('const finishSnip = async draft => {')
const finishEnd = reader.indexOf('const annotUp = event =>', finishAt)
const finish = finishAt < 0 || finishEnd < 0 ? '' : reader.slice(finishAt, finishEnd)
ok('a finished drag clamps its rect and crops exactly once',
  finish.includes('const rect = snipRectOf(draft.x0, draft.y0, draft.x1, draft.y1)')
  && finish.includes('if (rect === null) return')
  && (finish.match(/cropPdfSnip\(/gu) ?? []).length === 1
  && finish.includes('await cropPdfSnip(draft.doc, draft.page, rect)')
  && (reader.match(/void finishSnip\(/gu) ?? []).length === 1,
  finish.slice(0, 300))

ok('the reader writes {src,width,height,page,book,code} to the shared clipboard and reports success',
  finish.includes('setSnipClip({ ...snip, page: draft.page, book: draft.bookId, code: draft.code })')
  && finish.includes("notifyBlank(format('snipCopied'))")
  && finish.includes("setAnnotTool(current => (current === 'snip' ? 'hand' : current))"))

ok('the reader maps crop failures to snipCopyFailed with a reason',
  finish.includes("notifyBlank(format('snipCopyFailed', { reason }))")
  && finish.includes("typeof error.message === 'string'")
  && finish.includes("typeof error.code === 'string'"))

ok('a finished crop is discarded when the token, document or reader page moved',
  (finish.match(/token !== snipTokenRef\.current/gu) ?? []).length === 2
  && (finish.match(/draft\.doc !== stageDocRef\.current \|\| draft\.readerPage !== readerPageRef\.current/gu) ?? []).length === 2)

const invalidateAt = reader.indexOf('// A region drag and its async crop belong')
const invalidateEnd = reader.indexOf('// "Fit the width"', invalidateAt)
const invalidate = invalidateAt < 0 || invalidateEnd < 0 ? '' : reader.slice(invalidateAt, invalidateEnd)
ok('page/document/tool changes clear the draft and invalidate the crop token',
  invalidate.includes('snipTokenRef.current += 1')
  && invalidate.includes('snipDraftRef.current = null')
  && invalidate.includes('setSnipDraft(null)')
  && invalidate.includes('reader.page, reader.bookId, reader.code, reader.name, reader.variant, reader.mode, stageDoc, stagePage, annotTool, docRev')
  && invalidate.includes('return () => { snipTokenRef.current += 1 }'),
  invalidate.slice(0, 300))

ok('a second drag invalidates a crop still running for the first region',
  /snipTokenRef\.current \+= 1[\s\S]{0,1200}snipDraftRef\.current = draft/u.test(reader))

ok('picking region copy drops an old selection so its handles cannot block the capture layer',
  /if \(annotTool === 'snip'\) setSelection\(null\)/u.test(reader))

ok('Escape cancels an in-flight region drag silently in both panes',
  /if \(event\.key !== 'Escape'\) return[\s\S]{0,260}snipDraftRef\.current = null[\s\S]{0,200}snipTokenRef\.current \+= 1/u.test(reader)
  && /if \(event\.key !== 'Escape'\) return[\s\S]{0,260}snipDraftRef\.current = null[\s\S]{0,200}snipTokenRef\.current \+= 1/u.test(side))

/* ------------------------------------------------------ split preview rail -- */

ok('the preview starts a draft on the current visible page and keeps its document',
  /if \(tool === 'snip'\) \{[\s\S]{0,650}page: displayPageRef\.current,\s*\n\s*doc,/u.test(side)
  && /snipTokenRef\.current \+= 1/u.test(side)
  && /const next = \{ \.\.\.snipDraftRef\.current, x1: point\[0\], y1: point\[1\] \}/u.test(side))

const sideFinishAt = side.indexOf('const finishSideSnip = async draft => {')
const sideFinishEnd = side.indexOf('const editUp = event =>', sideFinishAt)
const sideFinish = sideFinishAt < 0 || sideFinishEnd < 0 ? '' : side.slice(sideFinishAt, sideFinishEnd)
ok('the preview crops once, writes the clipboard and notices both outcomes',
  sideFinish.includes('const rect = snipRectOf(draft.x0, draft.y0, draft.x1, draft.y1)')
  && sideFinish.includes('if (rect === null) return')
  && (sideFinish.match(/cropPdfSnip\(/gu) ?? []).length === 1
  && sideFinish.includes('setSnipClip({ ...snip, page: draft.page, book: draft.bookId, code: draft.code })')
  && sideFinish.includes("notifySnip(format('snipCopied'))")
  && sideFinish.includes("notifySnip(format('snipCopyFailed', { reason }))")
  && sideFinish.includes("setTool(current => (current === 'snip' ? 'hand' : current))"),
  sideFinish.slice(0, 300))

ok('the preview drops a stale crop when the token, document or visible page moved',
  (sideFinish.match(/token !== snipTokenRef\.current/gu) ?? []).length === 2
  && (sideFinish.match(/draft\.doc !== docRef\.current \|\| draft\.page !== displayPageRef\.current/gu) ?? []).length === 2)

const sideGuardAt = side.indexOf('// Region copy: a page/document/tool change')
const sideGuardEnd = side.indexOf('// Point in page coordinates', sideGuardAt)
const sideGuard = sideGuardAt < 0 || sideGuardEnd < 0 ? '' : side.slice(sideGuardAt, sideGuardEnd)
ok('a preview page/document/tool change clears the draft and bumps the token',
  sideGuard.includes('snipTokenRef.current += 1')
  && sideGuard.includes('snipDraftRef.current = null')
  && sideGuard.includes('setSnipDraft(null)')
  && sideGuard.includes('[page, displayPage, shownVariant, doc, docRev, tool]')
  && sideGuard.includes('return () => { snipTokenRef.current += 1 }'),
  sideGuard.slice(0, 300))

ok('the preview takes pointer capture on its active layer at drag start',
  /const layerNode = event\.currentTarget\s*\n\s*snipLayerRef\.current = layerNode\s*\n\s*if \(layerNode !== null && layerNode !== undefined && typeof layerNode\.setPointerCapture === 'function'\) \{[\s\S]{0,120}layerNode\.setPointerCapture\(event\.pointerId\)/u.test(side)
  && side.includes('pointerId: event.pointerId'))

ok('the preview keeps its draft when the pointer leaves, and cancels only on pointercancel',
  /const endSideSnip = event => \{[\s\S]{0,1000}if \(type === 'pointerleave'\) return true[\s\S]{0,400}snipDraftRef\.current = null[\s\S]{0,300}if \(type === 'pointercancel'\) return true[\s\S]{0,200}void finishSideSnip\(draft\)/u.test(side)
  && /if \(snipDraftRef\.current !== null && event !== null && event !== undefined && event\.type === 'pointerleave'\) return/u.test(side))

ok('the preview has a window pointermove/up/cancel fallback for a lost capture',
  /const onMove = event => \{[\s\S]{0,1000}const layer = snipLayerRef\.current[\s\S]{0,500}measure\(event\)/u.test(side)
  && side.includes("window.addEventListener('pointermove', onMove)")
  && side.includes("window.addEventListener('pointerup', onEnd)")
  && side.includes("window.addEventListener('pointercancel', onEnd)")
  && side.includes('endSideSnip(event)'))

ok('the reader has a window pointermove fallback that skips moves already handled by its layer',
  /const onSnipMove = event => \{[\s\S]{0,500}const layer = snipLayerRef\.current[\s\S]{0,220}annotMoveNow\(event\)/u.test(reader)
  && reader.includes("window.addEventListener('pointermove', onSnipMove)")
  && reader.includes('snipLayerRef.current = layerNode')
  && reader.includes('snipLayerRef.current = null'))

ok('the preview shows its selection in the page edit layer and a local notice',
  side.includes("const sideSnipSelection = snipDraft === null || tool !== 'snip'")
  && side.includes("className: 'md-snip-selection'")
  && side.includes('sideSnipSelection,')
  && side.includes("tool === 'snip' ? 'md-canvas-capture md-snip-capture' : 'md-canvas-capture'")
  && side.includes("className: 'md-snip-notice'"))

/* ------------------------------------------------------------- css/locale -- */

ok('theme adds the .md-snip-* styles without reviving H13',
  theme.includes('.md-snip-capture { cursor: crosshair; }')
  && /\.md-snip-selection \{[^}]*pointer-events: none;[^}]*\}/u.test(theme)
  && /\.md-snip-notice \{[^}]*pointer-events: none;[^}]*\}/u.test(theme)
  && !theme.includes('MINDMAP_HOST_CSS'))

ok('all four lead-added locale keys exist in both languages',
  ['annotSnip', 'annotSnipHint', 'snipCopied', 'snipCopyFailed']
    .every(key => (locale.match(new RegExp(`^\\s{6}${key}:`, 'gmu')) ?? []).length === 2))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`READER SNIP WIRING FAILED (${failures})`)
  process.exit(1)
}
console.log('reader snip wiring ok')
