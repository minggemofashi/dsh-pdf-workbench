/**
 * H22: 章节习题 must be a real row in both `＋` menus:
 *   - 100% main-column TabAddMenu opens the reserved textbook-exercise HTML tab
 *     in the single column, like chat / blank;
 *   - each split pane's PaneAddMenu opens it in that pane and keeps the split.
 *
 * Pure reducer + static seam checks; the pane menu block renders with
 * react-dom/server when installed (same convention as workspace-pane-chapters).
 *
 *   node test/chapter-exercise-plus.test.mjs
 */
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PaneAddMenu } from '../src/client/features/workspace/split.js'
import { TabAddMenu } from '../src/client/features/workspace/tabs.js'
import {
  LAYOUT_SINGLE, LAYOUT_SPLIT, chapterLayout, chapterOpenActions, emptyLayout, reduceWorkspace,
} from '../src/client/features/workspace/layout.js'
import { TEXTBOOK_EXERCISES_LABEL, TEXTBOOK_EXERCISES_TAB } from '../src/client/shared/textbook.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail).slice(0, 900)}`)
}
const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')
const appReader = read('src/client/app/panes/reader.js')
const readerView = read('src/client/features/reader/reader.js')
const tabs = read('src/client/features/workspace/tabs.js')
const split = read('src/client/features/workspace/split.js')
const noop = () => {}
const KEY = 'book|c01'
const EXERCISE = { kind: 'html', name: TEXTBOOK_EXERCISES_TAB }

/* Main column: the plus action is the existing reserved-tab contract, in single mode. */
let ws = emptyLayout()
ws = reduceWorkspace(ws, { type: 'openTab', chapter: KEY, pane: 0, tab: { kind: 'reader' } })
const singleBefore = chapterLayout(ws, KEY)
const singleActions = chapterOpenActions(singleBefore, KEY, EXERCISE)
for (const action of singleActions) ws = reduceWorkspace(ws, action)
const singleAfter = chapterLayout(ws, KEY)
const singleTabs = singleAfter.panes[0].tabs
ok('main plus 章节习题 opens the reserved HTML tab in single column', singleAfter.layout === LAYOUT_SINGLE
  && singleTabs.some(t => t.kind === 'html' && t.name === TEXTBOOK_EXERCISES_TAB)
  && singleTabs[singleAfter.panes[0].active]?.name === TEXTBOOK_EXERCISES_TAB, { actions: singleActions, after: singleAfter })
ok('opening the reserved tab via chapterOpenActions does not duplicate existing tabs', singleTabs.filter(t => t.kind === 'html').length === 1 && singleTabs.filter(t => t.kind === 'reader').length === 1, singleTabs)
let wsAgain = ws
for (const action of chapterOpenActions(chapterLayout(ws, KEY), KEY, EXERCISE)) wsAgain = reduceWorkspace(wsAgain, action)
ok('a second pick only re-lights the same reserved tab (one-copy rule)', wsAgain.chapters[KEY].panes[0].tabs.filter(t => t.name === TEXTBOOK_EXERCISES_TAB).length === 1)

/* Split: the same reserved tab opens in the pane whose menu was used; layout stays split. */
let splitWs = emptyLayout()
splitWs = reduceWorkspace(splitWs, { type: 'openTab', chapter: KEY, pane: 0, tab: { kind: 'reader' } })
splitWs = reduceWorkspace(splitWs, { type: 'openTab', chapter: KEY, pane: 1, tab: { kind: 'chat', name: 'chat' } })
splitWs = reduceWorkspace(splitWs, { type: 'setLayout', chapter: KEY, layout: LAYOUT_SPLIT })
splitWs = reduceWorkspace(splitWs, { type: 'focusPane', chapter: KEY, pane: 0 })
const splitActions = [{ type: 'openTab', chapter: KEY, pane: 1, tab: EXERCISE }]
for (const action of splitActions) splitWs = reduceWorkspace(splitWs, action)
const splitAfter = chapterLayout(splitWs, KEY)
ok('split plus 章节习题 opens in the clicked pane and keeps the split', splitAfter.layout === LAYOUT_SPLIT
  && splitAfter.panes[1].tabs[splitAfter.panes[1].active]?.name === TEXTBOOK_EXERCISES_TAB
  && splitAfter.panes[0].tabs.some(t => t.kind === 'reader')
  && splitAfter.panes[1].tabs.some(t => t.kind === 'chat'), { pane1: splitAfter.panes[1], layout: splitAfter.layout })

/* 100% reader wiring. */
ok('the 100% reader + menu passes onOpenTextbook into ReaderView', /onOpenTextbook: openTextbookFromPlus/u.test(appReader))
ok('openTextbookFromPlus uses the shared reserved tab + chapterOpenActions (single layout), not a new page', (() => {
  const start = appReader.indexOf('const openTextbookFromPlus =')
  const end = appReader.indexOf('const revealChat =', start)
  const own = start < 0 || end < 0 ? '' : appReader.slice(start, end)
  return own.includes('chapterOpenActions(live, key, { kind: \'html\', name: TEXTBOOK_EXERCISES_TAB })')
    && own.includes('dispatchWorkspace(action)') && !own.includes('placeTabActions')
})())
ok('ReaderView passes onOpenTextbook to TabAddMenu', /h\(TabAddMenu, \{[\s\S]{0,420}?onOpenTextbook: typeof props\.onOpenTextbook === 'function'/u.test(readerView))
const tabMenu = tabs.slice(tabs.indexOf('function TabAddMenu('), tabs.indexOf('function ViewMenu('))
ok('TabAddMenu renders a human-readable 章节习题 row with a menuitem click', tabMenu.includes('props.onOpenTextbook')
  && tabMenu.includes('TEXTBOOK_EXERCISES_LABEL') && /role: 'menuitem'[\s\S]{0,160}TEXTBOOK_EXERCISES_LABEL/u.test(tabMenu))
ok('TabAddMenu still renders when only onOpenTextbook exists; empty props still hide it', renderToStaticMarkup(createElement(TabAddMenu, { onOpenTextbook: noop })).includes('md-workspace-add-wrap')
  && renderToStaticMarkup(createElement(TabAddMenu, {})).trim() === '')

/* Split pane menu rows (rendered). */
const menuBase = {
  products: [], chapters: [], translation: { exists: false, translating: false },
  chatActive: false, notebookActive: false, exerciseActive: false,
  onReader: noop, onBlank: noop, onNotebook: noop, onProduct: noop, onTranslated: noop,
  onChapter: noop, onStartChat: noop, onTextbook: noop,
}
const withExercise = renderToStaticMarkup(createElement(PaneAddMenu, menuBase))
const exerciseOnly = { ...menuBase }
delete exerciseOnly.onTextbook
const withoutCallback = renderToStaticMarkup(createElement(PaneAddMenu, exerciseOnly))
const exerciseLit = renderToStaticMarkup(createElement(PaneAddMenu, { ...menuBase, exerciseActive: true }))
const chatRow = withExercise.indexOf('>chatStart<')
const exerciseRow = withExercise.indexOf(`>${TEXTBOOK_EXERCISES_LABEL}<`)
ok('split PaneAddMenu renders 章节习题 among the chapter tabs (after chat, before folded groups)', withExercise.includes(`>${TEXTBOOK_EXERCISES_LABEL}<`)
  && chatRow >= 0 && exerciseRow > chatRow
  && !withoutCallback.includes(`>${TEXTBOOK_EXERCISES_LABEL}<`) && !exerciseLit.includes(`>${TEXTBOOK_EXERCISES_LABEL}<`), withExercise.indexOf(`>${TEXTBOOK_EXERCISES_LABEL}<`))
ok('split wiring computes exerciseActive from the reserved HTML tab, passes onTextbook only from its own pane, and uses openInPane in that pane', split.includes("const exerciseActive = tab !== undefined && tab.kind === 'html' && tab.name === TEXTBOOK_EXERCISES_TAB")
  && split.includes("const openTextbook = useCallback(index => openInPane(index, { kind: 'html', name: TEXTBOOK_EXERCISES_TAB }), [openInPane])")
  && (split.match(/onOpenTextbook: openTextbook,/gu) ?? []).length === 2
  && split.includes("() => props.onOpenTextbook(props.index)"))
ok('split plus action hides the row only when that pane already shows 章节习题', split.includes('props.exerciseActive !== true') && split.includes('onClick: () => props.onTextbook()'))

console.log(`\n${checks} checks`)
if (failures > 0) { console.log(`CHAPTER EXERCISE PLUS FAILED (${failures})`); process.exit(1) }
console.log('chapter exercise plus ok')
