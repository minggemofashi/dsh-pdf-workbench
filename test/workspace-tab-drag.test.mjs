/**
 * Tab drag-to-reorder (T-20261211-01):
 *
 *   node test/workspace-tab-drag.test.mjs
 *
 * Two halves, both plain Node:
 *   1. the pure mapping behind a drop — which insertion slot the pointer is
 *      over, and which `moveTab` storage indices that slot means (the 100%
 *      strip hides `blank`/`chat` tabs, so the end slot must come from the
 *      last *shown* tab, never from `tabs.length`);
 *   2. the seams — both strips use the one shared hook, a drag writes once on
 *      release, and the stylesheet paints the dragged tab and the drop line.
 *      These are static on purpose: no browser is available here.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/workspace-tab-drag
 */
import { readFileSync } from 'node:fs'

import { dropSlotAt, tabMoveTarget } from '../src/client/features/workspace/tab-drag.js'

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

/* ------------------------------------------------------- insertion slot -- */
const rects = [
  { index: 0, left: 100, width: 60 },
  { index: 1, left: 164, width: 60 },
  { index: 2, left: 228, width: 60 },
]
ok('a pointer left of the first midpoint is slot 0', dropSlotAt(rects, 100) === 0, dropSlotAt(rects, 100))
ok('a pointer inside a tab before its midpoint stays before it', dropSlotAt(rects, 120) === 0, dropSlotAt(rects, 120))
ok('a pointer at a midpoint goes after that tab', dropSlotAt(rects, 130) === 1, dropSlotAt(rects, 130))
ok('a pointer past the last midpoint is the end slot', dropSlotAt(rects, 999) === 3, dropSlotAt(rects, 999))
ok('a strip with no tabs has only the end slot', dropSlotAt([], 50) === 0, dropSlotAt([], 50))
ok('a missing rect list reads as the end slot', dropSlotAt(undefined, 50) === 0, dropSlotAt(undefined, 50))

/* ------------------------------------------------------ storage mapping -- */
const shownAll = [{ index: 0 }, { index: 1 }, { index: 2 }]
ok('moving the first tab to the end targets the last index',
  JSON.stringify(tabMoveTarget(shownAll, 3, 0)) === JSON.stringify({ from: 0, to: 2 }), tabMoveTarget(shownAll, 3, 0))
ok('moving the last tab to the front targets index 0',
  JSON.stringify(tabMoveTarget(shownAll, 0, 2)) === JSON.stringify({ from: 2, to: 0 }), tabMoveTarget(shownAll, 0, 2))
ok('the slot just before the dragged tab is a no-op', tabMoveTarget(shownAll, 1, 1) === null, tabMoveTarget(shownAll, 1, 1))
ok('the slot just after the dragged tab is a no-op', tabMoveTarget(shownAll, 2, 1) === null, tabMoveTarget(shownAll, 2, 1))
ok('a tab that is not shown cannot be dragged', tabMoveTarget(shownAll, 1, 9) === null, tabMoveTarget(shownAll, 1, 9))
ok('a non-integer slot is no drop', tabMoveTarget(shownAll, 1.5, 0) === null, tabMoveTarget(shownAll, 1.5, 0))
ok('a slot past the end clamps to the end',
  JSON.stringify(tabMoveTarget(shownAll, 99, 0)) === JSON.stringify({ from: 0, to: 2 }), tabMoveTarget(shownAll, 99, 0))

// The single layout hides a `blank` tab: the storage list is [A, hidden, B, C]
// but only A, B and C are shown, with their storage indices 0, 2 and 3.
const shownHiddenMiddle = [{ index: 0 }, { index: 2 }, { index: 3 }]
const toEnd = tabMoveTarget(shownHiddenMiddle, 3, 0)
ok('a hidden tab does not become the last drop target',
  JSON.stringify(toEnd) === JSON.stringify({ from: 0, to: 3 }), toEnd)
const firstToMiddle = tabMoveTarget(shownHiddenMiddle, 2, 0)
ok('a drop between two shown tabs maps to the neighbour storage index',
  JSON.stringify(firstToMiddle) === JSON.stringify({ from: 0, to: 2 }), firstToMiddle)
ok('dragging the last tab before the first maps to index 0',
  JSON.stringify(tabMoveTarget(shownHiddenMiddle, 1, 3)) === JSON.stringify({ from: 3, to: 2 }),
  tabMoveTarget(shownHiddenMiddle, 1, 3))
ok('the end slot of a shown list with the hidden tab last stays inside the list',
  JSON.stringify(tabMoveTarget([{ index: 0 }, { index: 1 }], 2, 0)) === JSON.stringify({ from: 0, to: 1 }),
  tabMoveTarget([{ index: 0 }, { index: 1 }], 2, 0))

/* --------------------------------------------------------------- seams -- */
const workspace = new URL('../src/client/features/workspace/', import.meta.url)
const dragText = readFileSync(new URL('tab-drag.js', workspace), 'utf8')
const tabsText = readFileSync(new URL('tabs.js', workspace), 'utf8')
const splitText = readFileSync(new URL('split.js', workspace), 'utf8')
const layoutText = readFileSync(new URL('layout.js', workspace), 'utf8')
const themeText = readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')

ok('the shared module declares the drag hook and the tab block',
  /function useTabDrag\(/u.test(dragText) && /function TabItem\(/u.test(dragText), true)
ok('the shared module does not import either strip',
  !/from '\.\/tabs\.js'/u.test(dragText) && !/from '\.\/split\.js'/u.test(dragText), true)
ok('the shared module touches no DOM at module scope',
  !/^ {4}(?:document|window)\./mu.test(dragText), dragText.split('\n').filter(line => /^ {4}(?:document|window)\./u.test(line)))
ok('a press becomes a drag after four pixels', /DRAG_THRESHOLD = 4/u.test(dragText), true)
ok('the drop is measured from the shown tabs only', /querySelectorAll\('\[data-tab-index\]'\)/u.test(dragText), true)
ok('the drag releases the pointer listeners on cancel and unmount',
  /removeEventListener\('pointercancel'/u.test(dragText) && /cleanupRef\.current\(\)/u.test(dragText), true)
ok('the drag captures the pointer so a release outside still ends it',
  /setPointerCapture/u.test(dragText) && /releasePointerCapture/u.test(dragText), true)
ok('the move is written once, on release', (() => {
  const start = dragText.indexOf('const onPointerMove = move =>')
  const end = dragText.indexOf('const onPointerUp = up =>')
  const moveHandler = start < 0 || end < 0 ? '' : dragText.slice(start, end)
  return moveHandler !== '' && !/onMoveRef/u.test(moveHandler)
    && /onPointerUp = up[\s\S]{0,900}onMoveRef\.current\(result\.from, result\.to\)/u.test(dragText)
})(), true)
ok('a click left behind by the drag is swallowed for one tick',
  /suppressClickRef\.current = true/u.test(dragText) && /suppressClickRef\.current = false \}, 0\)/u.test(dragText), true)
ok('both strips import the one shared module',
  (tabsText.match(/import \{ TabItem, useTabDrag \} from '\.\/tab-drag\.js'/gu) ?? []).length === 1
  && (splitText.match(/import \{ TabItem, useTabDrag \} from '\.\/tab-drag\.js'/gu) ?? []).length === 1, true)
ok('both strips drag through the shared hook',
  /const drag = useTabDrag\(\{/u.test(tabsText) && /const drag = useTabDrag\(\{/u.test(splitText), true)
ok('both strips render the shared tab block', /h\(TabItem, \{/u.test(tabsText) && /h\(TabItem, \{/u.test(splitText), true)
ok('a tab carries its storage index for the measurement',
  /'data-tab-index': String\(props\.index\)/u.test(dragText), true)
ok('the tab block carries the dragging and drop markers',
  /'data-dragging': props\.dragging === true/u.test(dragText) && /'data-drop': drop/u.test(dragText), true)
ok('a one-tab strip never starts a drag',
  /enabled: shown\.length > 1/u.test(tabsText) && /enabled: move !== null && items\.length > 1/u.test(splitText), true)
ok('the 100% strip turns a drop into one moveTab',
  (tabsText.match(/type: 'moveTab'/gu) ?? []).length === 1
  && /type: 'moveTab', chapter: key, pane: paneIndex, from, to/u.test(tabsText), true)
ok('the split strip turns a drop into one moveTab',
  (splitText.match(/type: 'moveTab'/gu) ?? []).length === 1
  && /type: 'moveTab', chapter: key, pane: index, from, to/u.test(splitText), true)
// A drop is one `moveTab` and nothing else, so the strip's only `activateTab`
// dispatches come from a label click. B1 (2026-12-11) added the notebook tab's
// branch: lighting it also asks the page to open the notes, and that branch is
// pinned separately below so the extra dispatch is not a second light of the
// same document.
const activateBlock = (() => {
  const start = tabsText.indexOf('const activate = useCallback(')
  const end = tabsText.indexOf('}, [identity, key, paneIndex, documentId, pane, props.page])', start)
  return start < 0 || end < start ? '' : tabsText.slice(start, end)
})()
const branchOf = kind => {
  const start = activateBlock.indexOf(`if (tab.kind === '${kind}') {`)
  if (start < 0) return ''
  const ends = [
    activateBlock.indexOf("if (tab.kind === 'html') {", start),
    activateBlock.indexOf("if (tab.kind === 'notebook') {", start),
    activateBlock.indexOf("if (tab.kind === 'addon') {", start),
    activateBlock.indexOf('const target = layoutTabTarget(tab, base)', start),
  ].filter(end => end > start)
  return ends.length === 0 ? '' : activateBlock.slice(start, Math.min(...ends))
}
const notebookBranch = branchOf('notebook')
const htmlBranchTab = branchOf('html')
const addonBranchTab = branchOf('addon')
const documentBranch = activateBlock.replace(notebookBranch, '').replace(htmlBranchTab, '').replace(addonBranchTab, '')
// 2026-12-16: an html tab joins the notebook as a tab the 100% column draws;
// its activation branch and the neighbour fallback after closing add the two
// new lights. None of them is part of the drag path.
// 2026-12-19 (D3): the add-on stage joins them as another tab the 100% column
// draws; its own light is pinned separately below, so the drag path stays free
// of activateTab.
ok('the drag does not re-add activateTab',
  (tabsText.match(/dispatchWorkspace\(\{ type: 'activateTab'/gu) ?? []).length === 6
  && (splitText.match(/dispatchWorkspace\(\{ type: 'activateTab'/gu) ?? []).length === 1, true)
ok('the notebook branch is the one extra activateTab and it opens the tab',
  notebookBranch !== ''
  && (notebookBranch.match(/dispatchWorkspace\(\{ type: 'activateTab'/gu) ?? []).length === 1
  && /props\.onOpenNotebook\(\)/u.test(notebookBranch)
  && !/props\.onOpen\(/u.test(notebookBranch)
  && (notebookBranch.match(/type: 'moveTab'/gu) ?? []).length === 0,
  [activateBlock.length, notebookBranch.length])
ok('the html branch lights the page without opening a document or dragging it',
  htmlBranchTab !== ''
  && (htmlBranchTab.match(/dispatchWorkspace\(\{ type: 'activateTab'/gu) ?? []).length === 1
  && !/props\.onOpen\(/u.test(htmlBranchTab)
  && (htmlBranchTab.match(/type: 'moveTab'/gu) ?? []).length === 0,
  htmlBranchTab)
ok('the add-on branch lights its page without opening a document or dragging it',
  addonBranchTab !== ''
  && (addonBranchTab.match(/dispatchWorkspace\(\{ type: 'activateTab'/gu) ?? []).length === 1
  && !/props\.onOpen\(/u.test(addonBranchTab)
  && (addonBranchTab.match(/type: 'moveTab'/gu) ?? []).length === 0,
  addonBranchTab)
ok('the document branch keeps exactly one activateTab and no notebook call',
  documentBranch !== ''
  && (documentBranch.match(/dispatchWorkspace\(\{ type: 'activateTab'/gu) ?? []).length === 1
  && !/props\.onOpenNotebook/u.test(documentBranch)
  && (documentBranch.match(/type: 'moveTab'/gu) ?? []).length === 0, documentBranch.slice(0, 300))
ok('the label click consumes a drag tail before it activates',
  /if \(drag\.consumeClick\(\)\) return\s*\n\s*activate\(index\)/u.test(tabsText)
  && /if \(drag\.consumeClick\(\)\) return\s*\n\s*props\.onActivate\(index\)/u.test(splitText), true)
ok('the split hands the move to both panes',
  (splitText.match(/onMove: move,/gu) ?? []).length === 2
  && /onMove: props\.onMove,/u.test(splitText), true)
ok('the reducer owns the moveTab action', /action\.type === 'moveTab'/u.test(layoutText), true)
ok('the stylesheet paints the dragged tab and the drop line',
  /\.md-workspace-tab\[data-dragging='true'\]/u.test(themeText)
  && /\.md-workspace-tab\[data-drop='before'\]::after/u.test(themeText)
  && /\.md-workspace-tab\[data-drop='after'\]::after/u.test(themeText), true)
ok('the drop line paints with the accent token and never takes the pointer',
  /data-drop='before'\]::after,[\s\S]{0,300}background: var\(--pdf-accent, var\(--dsw-static-blue-600\)\)/u.test(themeText)
  && /data-drop='after'\]::after \{ right: -3px; \}/u.test(themeText)
  && !/data-drop[\s\S]{0,200}pointer-events: auto/u.test(themeText), true)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`WORKSPACE TAB DRAG FAILED (${failures})`)
  process.exit(1)
}
console.log('workspace tab drag ok')
