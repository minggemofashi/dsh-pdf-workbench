/**
 * Opening a chapter's PDF from the chapter page (2026-12-12):
 *
 *   node test/chapter-open.test.mjs
 *
 * The 100% column draws the tab its focused pane has lit, so the chapter page's
 * `打开 PDF` must light the reader (or translated) tab before the single layout
 * comes back. Without that, a record left on the notebook tab shows the notes
 * instead of the PDF the reader just loaded. This test pins
 * `chapterOpenActions`, plain Node only:
 *   1. the action list is `openTab` on the focused pane, then `setLayout single`;
 *   2. a split left on the notebook tab opens the document, not the notebook;
 *   3. the single column only re-lights the reader tab, layout untouched;
 *   4. the translated variant lights the translated tab;
 *   5. an empty or invalid record is a no-op that writes nothing.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chapter-open
 */
import { readFileSync } from 'node:fs'

import {
  WORKSPACE_VERSION,
  chapterOpenActions,
  emptyChapter,
  emptyLayout,
  layoutTabId,
  layoutTabOfDocument,
  reduceWorkspace,
} from '../src/client/features/workspace/layout.js'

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

/** A fake `window.localStorage` backed by a Map (the module reads it lazily). */
const store = new Map()
globalThis.window = {
  localStorage: {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  },
}

const KEY = 'book|c04'
const readerTab = { kind: 'reader' }
const translatedTab = { kind: 'translated' }
const notebookTab = { kind: 'notebook' }
const noteTab = { kind: 'note', name: 'a 笔记.pdf' }

const chapterOf = (layout, focus, left, right, leftActive = 0, rightActive = 0) => ({
  layout,
  ratio: 0.5,
  focus,
  panes: [{ tabs: left, active: leftActive }, { tabs: right, active: rightActive }],
})

/** Apply one action list to a chapter with the real reducer. */
function applyActions(chapter, actions) {
  let layout = { version: WORKSPACE_VERSION, defaultRatio: 0.5, chapters: { [KEY]: chapter } }
  for (const action of actions) layout = reduceWorkspace(layout, action)
  return layout.chapters[KEY]
}

/** The tab the 100% column would draw after an action list. */
const litOf = chapter => {
  const pane = chapter.panes[chapter.focus === 1 ? 1 : 0]
  return pane.tabs[pane.active]
}

const readerDoc = layoutTabOfDocument({ name: '', variant: '' })
const translatedDoc = layoutTabOfDocument({ name: '', variant: 'translated' })

/* ------------------------------------------------------- 1. the actions -- */

ok('the chapter PDF is the reader tab',
  readerDoc.kind === 'reader' && layoutTabId(readerDoc) === 'reader|',
  readerDoc)
ok('the translated PDF is the translated tab',
  translatedDoc.kind === 'translated' && layoutTabId(translatedDoc) === 'translated|',
  translatedDoc)

const splitFocusRight = chapterOf('split', 1, [noteTab], [readerTab, notebookTab], 0, 1)
const splitActions = chapterOpenActions(splitFocusRight, KEY, readerDoc)
ok('the entry lights the document in the focused pane first',
  splitActions.length === 2
  && splitActions[0].type === 'openTab' && splitActions[0].chapter === KEY
  && splitActions[0].pane === 1 && layoutTabId(splitActions[0].tab) === 'reader|',
  splitActions)
ok('the entry then enters the single layout, unconditionally',
  splitActions[1].type === 'setLayout' && splitActions[1].layout === 'single',
  splitActions[1])
ok('a chapter focused on the left names pane 0',
  chapterOpenActions(chapterOf('single', 0, [readerTab], []), KEY, readerDoc)[0].pane === 0,
  chapterOpenActions(chapterOf('single', 0, [readerTab], []), KEY, readerDoc))
ok('a chapter focused on the right names pane 1',
  chapterOpenActions(chapterOf('single', 1, [readerTab], []), KEY, readerDoc)[0].pane === 1,
  chapterOpenActions(chapterOf('single', 1, [readerTab], []), KEY, readerDoc))

/* ------------------------------------- 2. a split left on the notebook -- */

const afterSplitRight = applyActions(splitFocusRight, splitActions)
ok('a split left on the notebook opens the document, not the notebook',
  afterSplitRight.layout === 'single' && afterSplitRight.focus === 1
  && litOf(afterSplitRight).kind === 'reader',
  afterSplitRight)
ok('a document tab already in that pane is re-lit, not duplicated',
  JSON.stringify(afterSplitRight.panes[1].tabs) === JSON.stringify([readerTab, notebookTab])
  && afterSplitRight.panes[1].active === 0,
  afterSplitRight.panes[1])
ok('the other pane keeps the note it was showing',
  JSON.stringify(afterSplitRight.panes[0].tabs) === JSON.stringify([noteTab])
  && afterSplitRight.panes[0].active === 0,
  afterSplitRight.panes[0])
// Control: the old switch only set the layout, so the notebook stayed lit and
// the 100% column kept drawing it. The test above is the regression it catches.
ok('a layout-only switch would still draw the notebook (negative control)',
  (() => {
    const old = applyActions(splitFocusRight, [{ type: 'setLayout', chapter: KEY, layout: 'single' }])
    return old.layout === 'single' && litOf(old).kind === 'notebook'
  })(), true)

// The reader itself may sit in the other pane while the notebook is lit here.
const crossed = chapterOf('split', 1, [readerTab], [noteTab, notebookTab], 0, 1)
const afterCrossed = applyActions(crossed, chapterOpenActions(crossed, KEY, readerDoc))
ok('a reader tab in the other pane is focused and lit before the single layout',
  afterCrossed.layout === 'single' && afterCrossed.focus === 0
  && litOf(afterCrossed).kind === 'reader',
  afterCrossed)
ok('the single column then draws the pane that holds the reader',
  afterCrossed.panes[0].active === 0
  && afterCrossed.panes[0].tabs.some(tab => tab.kind === 'reader'),
  afterCrossed.panes[0])

/* --------------------------------- 3. the single column, notebook lit -- */

const singleNotebookLit = chapterOf('single', 0, [readerTab, notebookTab], [], 1)
const afterSingle = applyActions(singleNotebookLit, chapterOpenActions(singleNotebookLit, KEY, readerDoc))
ok('the single column only re-lights the reader tab',
  afterSingle.layout === 'single' && afterSingle.focus === 0
  && litOf(afterSingle).kind === 'reader' && afterSingle.panes[0].active === 0,
  afterSingle)
ok('the notebook tab stays stored but unlit, with nothing duplicated',
  JSON.stringify(afterSingle.panes[0].tabs) === JSON.stringify([readerTab, notebookTab]),
  afterSingle.panes[0].tabs)

/* ---------------------------------------------- 4. the translated file -- */

const singleTranslated = chapterOf('single', 0, [readerTab, notebookTab], [], 1)
const translatedActions = chapterOpenActions(singleTranslated, KEY, translatedDoc)
ok('the translated variant asks for the translated tab',
  translatedActions[0].tab.kind === 'translated',
  translatedActions[0])
const afterTranslated = applyActions(singleTranslated, translatedActions)
ok('the translated document is lit, not the chapter PDF',
  afterTranslated.layout === 'single'
  && litOf(afterTranslated).kind === 'translated'
  && afterTranslated.panes[0].tabs.filter(tab => tab.kind === 'translated').length === 1,
  afterTranslated)
ok('opening the translation keeps the chapter PDF stored',
  afterTranslated.panes[0].tabs.some(tab => tab.kind === 'reader'),
  afterTranslated.panes[0].tabs)

const splitTranslatedOther = chapterOf('split', 1, [translatedTab], [readerTab, notebookTab], 0, 0)
const afterTranslatedMove = applyActions(splitTranslatedOther, chapterOpenActions(splitTranslatedOther, KEY, translatedDoc))
ok('a translated tab in the other pane is focused and lit',
  afterTranslatedMove.layout === 'single' && afterTranslatedMove.focus === 0
  && litOf(afterTranslatedMove).kind === 'translated',
  afterTranslatedMove)

/* -------------------------------------- 5. empty and invalid records -- */

ok('a missing chapter opens nothing', chapterOpenActions(null, KEY, readerDoc).length === 0)
ok('a missing key opens nothing', chapterOpenActions(singleNotebookLit, '', readerDoc).length === 0)
ok('a chapter without panes opens nothing',
  chapterOpenActions({ layout: 'single', focus: 0 }, KEY, readerDoc).length === 0,
  chapterOpenActions({ layout: 'single', focus: 0 }, KEY, readerDoc))
ok('an unknown tab opens nothing', chapterOpenActions(singleNotebookLit, KEY, { kind: 'video' }).length === 0)
ok('a missing tab opens nothing', chapterOpenActions(singleNotebookLit, KEY, null).length === 0)

const empty = emptyLayout(0.5)
let untouched = empty
for (const action of chapterOpenActions(emptyChapter(0.5), KEY, readerDoc)) untouched = reduceWorkspace(untouched, action)
ok('the empty record is single with its reader tab lit',
  emptyChapter(0.5).layout === 'single'
  && JSON.stringify(emptyChapter(0.5).panes[0].tabs) === JSON.stringify([readerTab]),
  emptyChapter(0.5))
ok('an empty record is not written when the chapter page opens it',
  untouched === empty && empty.chapters[KEY] === undefined,
  Object.keys(untouched.chapters))

const alreadyLit = chapterOf('single', 0, [readerTab, notebookTab], [], 0)
ok('a chapter already on its reader tab is not written again',
  applyActions(alreadyLit, chapterOpenActions(alreadyLit, KEY, readerDoc)) === alreadyLit)

/* ---------------------------------------------------- 6. idempotence -- */

const twice = applyActions(splitFocusRight,
  [...splitActions, ...chapterOpenActions(afterSplitRight, KEY, readerDoc)])
ok('opening the same document twice lands on the same content',
  twice.layout === 'single'
  && JSON.stringify(twice.panes[1].tabs) === JSON.stringify([readerTab, notebookTab])
  && litOf(twice).kind === 'reader',
  twice)

/* ------------------------------------------------------- 7. the seams -- */

const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const navigationText = source('features/sessions/navigation.js')
const layoutText = source('features/workspace/layout.js')
ok('the chapter page computes the tab from the variant the caller gave',
  navigationText.includes("layoutTabOfDocument({ name: '', variant: variant === 'translated' ? 'translated' : '' })"), true)
ok('the chapter page hands its entry to the pure action list',
  navigationText.includes('chapterOpenActions(chapterLayout(getWorkspace(), key), key, tab)'), true)
ok('the chapter page no longer special-cases the split layout',
  !/LAYOUT_SPLIT/u.test(navigationText), true)
ok('the chapter page still opens the reader after the layout switch', (() => {
  const start = navigationText.indexOf('const openPdf = useCallback')
  const loaded = navigationText.indexOf('openReader({', start)
  const next = navigationText.indexOf('const openQuestionRow', start)
  return start >= 0 && loaded > start && (next < 0 || loaded < next)
})(), true)
ok('the pure function lives beside the other open action builders',
  /function chapterOpenActions\(chapter, key, tab\) \{[\s\S]{0,600}setLayout', chapter: key, layout: LAYOUT_SINGLE/u.test(layoutText), true)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAPTER OPEN FAILED (${failures})`)
  process.exit(1)
}
console.log('chapter open ok')
