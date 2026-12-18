/**
 * WorkspaceLayout store (P1 1.1):
 *
 *   node test/workspace-layout.test.mjs
 *
 * The layout rules are pure, so this runs in plain Node with a fake
 * `localStorage`: the schema/P0 §3.1 shape, the reducer's seven actions
 * (including the tab drag's `moveTab`), the validation that turns bad stored
 * JSON into the empty layout, and the one writer that persists and notifies.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/workspace-layout
 */
import { readFileSync } from 'node:fs'

import { BLANK_SPLIT_KEY, WORKSPACE_LAYOUT_KEY } from '../src/client/shared/storage-keys.js'
import {
  DEFAULT_RATIO,
  LAYOUT_SINGLE,
  LAYOUT_SPLIT,
  RATIO_MAX,
  RATIO_MIN,
  WORKSPACE_VERSION,
  blankTabActions,
  chapterLayout,
  clampRatio,
  dispatchWorkspace,
  emptyLayout,
  getWorkspace,
  layoutKey,
  layoutTabId,
  layoutTabOfDocument,
  layoutTabTarget,
  migrateSeededRatio,
  placeTabActions,
  readLayout,
  readWorkspaceStorage,
  reduceWorkspace,
  resetWorkspace,
  subscribeWorkspace,
  validTab,
  writeWorkspaceStorage,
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

/** A fake `window.localStorage` backed by a Map. */
function fakeStorage(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    store,
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  }
}

globalThis.window = { localStorage: fakeStorage() }

/* --------------------------------------------------------- schema shape -- */
ok('the storage key is pdfdesk:workspace', WORKSPACE_LAYOUT_KEY === 'pdfdesk:workspace', WORKSPACE_LAYOUT_KEY)
ok('the retired blank split key is unchanged', BLANK_SPLIT_KEY === 'pdfdesk:blankSplit', BLANK_SPLIT_KEY)

const empty = emptyLayout()
ok('an empty layout is version 1', empty.version === WORKSPACE_VERSION && WORKSPACE_VERSION === 1, empty.version)
ok('an empty layout defaults the ratio to 0.5', empty.defaultRatio === DEFAULT_RATIO && DEFAULT_RATIO === 0.5, empty.defaultRatio)
ok('an empty layout starts with no chapters', Object.keys(empty.chapters).length === 0, Object.keys(empty.chapters))

const chapter = chapterLayout(empty, 'book|c04')
ok('a new chapter is single column', chapter.layout === LAYOUT_SINGLE, chapter.layout)
ok('a new chapter has the chapter PDF tab lit', JSON.stringify(chapter.panes[0]) === JSON.stringify({ tabs: [{ kind: 'reader' }], active: 0 }), chapter.panes[0])
ok('a new chapter keeps an empty right pane', JSON.stringify(chapter.panes[1]) === JSON.stringify({ tabs: [], active: 0 }), chapter.panes[1])
ok('a new chapter focuses the left pane', chapter.focus === 0, chapter.focus)
ok('a chapter key is book|code', layoutKey('book', 'c04') === 'book|c04', layoutKey('book', 'c04'))
ok('a chapter key needs both halves', layoutKey('book', '') === '' && layoutKey('', 'c04') === '', [layoutKey('book', ''), layoutKey('', 'c04')])

/* ------------------------------------------------------------ tab rules -- */
ok('a reader tab is valid', JSON.stringify(validTab({ kind: 'reader' })) === JSON.stringify({ kind: 'reader' }), validTab({ kind: 'reader' }))
ok('a note tab needs its file name', validTab({ kind: 'note' }) === null, validTab({ kind: 'note' }))
ok('a note tab keeps its file name', JSON.stringify(validTab({ kind: 'note', name: 'a.pdf' })) === JSON.stringify({ kind: 'note', name: 'a.pdf' }), validTab({ kind: 'note', name: 'a.pdf' }))
ok('a chat tab (P3) is already a valid kind', JSON.stringify(validTab({ kind: 'chat', name: '答疑' })) === JSON.stringify({ kind: 'chat', name: '答疑' }), validTab({ kind: 'chat', name: '答疑' }))
ok('an unknown tab kind is dropped', validTab({ kind: 'video' }) === null, validTab({ kind: 'video' }))
ok('a blank tab carries no name', JSON.stringify(validTab({ kind: 'blank', name: 'x' })) === JSON.stringify({ kind: 'blank' }), validTab({ kind: 'blank', name: 'x' }))
ok('note tabs are identified by file name', layoutTabId({ kind: 'note', name: 'a.pdf' }) !== layoutTabId({ kind: 'note', name: 'b.pdf' }), [layoutTabId({ kind: 'note', name: 'a.pdf' }), layoutTabId({ kind: 'note', name: 'b.pdf' })])
// S2b: the produced HTML is a named tab, persisted with the same version 1
// contract so an older client only drops it instead of wiping the layout.
ok('an html tab is a valid kind', JSON.stringify(validTab({ kind: 'html', name: 'a.html' })) === JSON.stringify({ kind: 'html', name: 'a.html' }), validTab({ kind: 'html', name: 'a.html' }))
ok('an html tab needs its file name', validTab({ kind: 'html' }) === null, validTab({ kind: 'html' }))
ok('an html tab drops fields that are not its kind or name',
  JSON.stringify(validTab({ kind: 'html', name: 'a.html', bookId: 'b', code: 'c01' })) === JSON.stringify({ kind: 'html', name: 'a.html' }),
  validTab({ kind: 'html', name: 'a.html', bookId: 'b', code: 'c01' }))
ok('html tabs are identified by file name', layoutTabId({ kind: 'html', name: 'a.html' }) === 'html|a.html' && layoutTabId({ kind: 'html', name: 'a.html' }) !== layoutTabId({ kind: 'html', name: 'b.html' }), [layoutTabId({ kind: 'html', name: 'a.html' }), layoutTabId({ kind: 'html', name: 'b.html' })])
ok('the chapter PDF is the reader tab', layoutTabOfDocument({ name: '' }).kind === 'reader', layoutTabOfDocument({ name: '' }))
ok('a produced PDF is a note tab', JSON.stringify(layoutTabOfDocument({ name: 'a.pdf' })) === JSON.stringify({ kind: 'note', name: 'a.pdf' }), layoutTabOfDocument({ name: 'a.pdf' }))
ok('a translated document is a translated tab', layoutTabOfDocument({ name: '', variant: 'translated' }).kind === 'translated', layoutTabOfDocument({ name: '', variant: 'translated' }))

const base = { bookId: 'b', code: 'c04', title: '第4章', bookTitle: '代数学基础' }
const readerTarget = layoutTabTarget({ kind: 'reader' }, base)
ok('a reader tab opens the chapter PDF', readerTarget.name === '' && readerTarget.fileName === '' && readerTarget.bookId === 'b', readerTarget)
const noteTarget = layoutTabTarget({ kind: 'note', name: 'a.pdf' }, base)
ok('a note tab opens its produced PDF', noteTarget.name === 'a.pdf' && noteTarget.title === '第4章', noteTarget)
const translatedTarget = layoutTabTarget({ kind: 'translated' }, base)
ok('a translated tab opens the translated variant', translatedTarget.variant === 'translated' && translatedTarget.name === '', translatedTarget)
const namedBase = { ...base, fileName: 'serre.pdf' }
ok('a reader target keeps the chapter file name',
  layoutTabTarget({ kind: 'reader' }, namedBase).fileName === 'serre.pdf',
  layoutTabTarget({ kind: 'reader' }, namedBase))
ok('a translated target keeps the chapter file name',
  layoutTabTarget({ kind: 'translated' }, namedBase).fileName === 'serre.pdf',
  layoutTabTarget({ kind: 'translated' }, namedBase))
ok('a blank tab has no reader target yet', layoutTabTarget({ kind: 'blank' }, base) === null, layoutTabTarget({ kind: 'blank' }, base))
// S2b: the HTML is a split surface, not a reader document; the single layout
// hides it (`showable` is this same null) and leaving the split skips it.
ok('an html tab has no reader target', layoutTabTarget({ kind: 'html', name: 'a.html' }, base) === null, layoutTabTarget({ kind: 'html', name: 'a.html' }, base))

/* -------------------------------------------------------------- reducer -- */
const key = 'book|c04'
const openNote = reduceWorkspace(empty, { type: 'openTab', chapter: key, pane: 0, tab: { kind: 'note', name: '笔记.pdf' } })
ok('openTab appends and activates the new tab', JSON.stringify(openNote.chapters[key].panes[0].tabs) === JSON.stringify([{ kind: 'reader' }, { kind: 'note', name: '笔记.pdf' }]) && openNote.chapters[key].panes[0].active === 1, openNote.chapters[key].panes[0])
ok('openTab leaves the original layout untouched', empty.chapters[key] === undefined && openNote !== empty, empty.chapters)

const reopen = reduceWorkspace(openNote, { type: 'openTab', chapter: key, pane: 0, tab: { kind: 'note', name: '笔记.pdf' } })
ok('opening the same tab again is a no-op', reopen === openNote, reopen === openNote)

const inRight = reduceWorkspace(openNote, { type: 'openTab', chapter: key, pane: 1, tab: { kind: 'note', name: '笔记.pdf' } })
ok('the same content focuses the pane that already has it', inRight.chapters[key].focus === 0 && inRight.chapters[key].panes[0].active === 1 && inRight.chapters[key].panes[1].tabs.length === 0, inRight.chapters[key])

const split = reduceWorkspace(empty, { type: 'setLayout', chapter: key, layout: LAYOUT_SPLIT })
ok('setLayout switches to split', split.chapters[key].layout === LAYOUT_SPLIT, split.chapters[key].layout)
const rightOpen = reduceWorkspace(split, { type: 'openTab', chapter: key, pane: 1, tab: { kind: 'note', name: 'n.pdf' } })
ok('openTab writes into the right pane when asked', rightOpen.chapters[key].panes[1].active === 0 && rightOpen.chapters[key].focus === 1, rightOpen.chapters[key])
const backToSingle = reduceWorkspace(rightOpen, { type: 'setLayout', chapter: key, layout: LAYOUT_SINGLE })
ok('switching back to single keeps the right pane', backToSingle.chapters[key].panes[1].tabs.length === 1 && backToSingle.chapters[key].layout === LAYOUT_SINGLE, backToSingle.chapters[key])

const ratio = reduceWorkspace(empty, { type: 'setRatio', chapter: key, ratio: 0.9 })
ok('setRatio clamps to 0.75', ratio.chapters[key].ratio === RATIO_MAX, ratio.chapters[key].ratio)
ok('setRatio clamps up to 0.25', reduceWorkspace(empty, { type: 'setRatio', chapter: key, ratio: 0.1 }).chapters[key].ratio === RATIO_MIN, RATIO_MIN)
ok('setRatio ignores a non-number', reduceWorkspace(openNote, { type: 'setRatio', chapter: key, ratio: 'wide' }).chapters[key].ratio === DEFAULT_RATIO, DEFAULT_RATIO)
ok('clampRatio rounds to three decimals', clampRatio(0.456789) === 0.457, clampRatio(0.456789))

const focusRight = reduceWorkspace(empty, { type: 'focusPane', chapter: key, pane: 1 })
ok('focusPane moves focus to the right pane', focusRight.chapters[key].focus === 1, focusRight.chapters[key].focus)
const activateReader = reduceWorkspace(openNote, { type: 'activateTab', chapter: key, pane: 0, index: 0 })
ok('activateTab selects the tab', activateReader.chapters[key].panes[0].active === 0 && activateReader.chapters[key].focus === 0, activateReader.chapters[key].panes[0])
ok('activateTab ignores an out-of-range index', reduceWorkspace(openNote, { type: 'activateTab', chapter: key, pane: 0, index: 9 }) === openNote, true)

const closeFirst = reduceWorkspace(openNote, { type: 'closeTab', chapter: key, pane: 0, index: 0 })
ok('closing an inactive tab keeps the active one', closeFirst.chapters[key].panes[0].active === 0 && JSON.stringify(closeFirst.chapters[key].panes[0].tabs) === JSON.stringify([{ kind: 'note', name: '笔记.pdf' }]), closeFirst.chapters[key].panes[0])
const closeActive = reduceWorkspace(closeFirst, { type: 'closeTab', chapter: key, pane: 0, index: 0 })
ok('closing the last tab leaves an empty pane', closeActive.chapters[key].panes[0].tabs.length === 0 && closeActive.chapters[key].panes[0].active === 0, closeActive.chapters[key].panes[0])
ok('closing a tab out of range is a no-op', reduceWorkspace(openNote, { type: 'closeTab', chapter: key, pane: 0, index: 5 }) === openNote, true)

const three = reduceWorkspace(openNote, { type: 'openTab', chapter: key, pane: 0, tab: { kind: 'note', name: '导读.pdf' } })
const middle = reduceWorkspace(three, { type: 'activateTab', chapter: key, pane: 0, index: 1 })
const closeMiddle = reduceWorkspace(middle, { type: 'closeTab', chapter: key, pane: 0, index: 1 })
ok('closing the active middle tab lights the next one', closeMiddle.chapters[key].panes[0].active === 1 && closeMiddle.chapters[key].panes[0].tabs[1].name === '导读.pdf', closeMiddle.chapters[key].panes[0])
const closeLast = reduceWorkspace(middle, { type: 'closeTab', chapter: key, pane: 0, index: 2 })
ok('closing the active last tab lights the previous one', closeLast.chapters[key].panes[0].active === 1 && closeLast.chapters[key].panes[0].tabs.length === 2, closeLast.chapters[key].panes[0])
ok('an unknown action is a no-op', reduceWorkspace(openNote, { type: 'explode', chapter: key }) === openNote, true)
ok('an action without a chapter is a no-op', reduceWorkspace(openNote, { type: 'openTab', chapter: '', pane: 0, tab: { kind: 'reader' } }) === openNote, true)

/* --------------------------------------------- moveTab (drag, T-1) -- */
// T-20261211-01: dragging a tab reorders one pane. `to` is the index in the
// list *after* the source was removed (the strip maps its drop slot to that),
// and the active tab follows the content it pointed at.
const idsOf = (layout, paneIndex = 0) => layout.chapters[key].panes[paneIndex].tabs.map(layoutTabId).join(',')
const moveBase = reduceWorkspace(openNote, { type: 'openTab', chapter: key, pane: 0, tab: { kind: 'note', name: '导读.pdf' } })
ok('the move fixture has three tabs and lights the new one',
  idsOf(moveBase) === 'reader|,note|笔记.pdf,note|导读.pdf' && moveBase.chapters[key].panes[0].active === 2,
  moveBase.chapters[key].panes[0])

const movedToEnd = reduceWorkspace(moveBase, { type: 'moveTab', chapter: key, pane: 0, from: 0, to: 2 })
ok('moveTab moves the first tab to the end',
  idsOf(movedToEnd) === 'note|笔记.pdf,note|导读.pdf,reader|', idsOf(movedToEnd))
ok('moving a tab from before the active one shifts the active index left',
  movedToEnd.chapters[key].panes[0].active === 1, movedToEnd.chapters[key].panes[0].active)

const movedToFront = reduceWorkspace(moveBase, { type: 'moveTab', chapter: key, pane: 0, from: 2, to: 0 })
ok('moveTab moves the last tab to the front',
  idsOf(movedToFront) === 'note|导读.pdf,reader|,note|笔记.pdf', idsOf(movedToFront))
ok('moving the active tab carries the active index with it',
  movedToFront.chapters[key].panes[0].active === 0, movedToFront.chapters[key].panes[0].active)

const movedMiddle = reduceWorkspace(moveBase, { type: 'moveTab', chapter: key, pane: 0, from: 0, to: 1 })
ok('a move that stops before the active tab keeps it',
  idsOf(movedMiddle) === 'note|笔记.pdf,reader|,note|导读.pdf' && movedMiddle.chapters[key].panes[0].active === 2,
  movedMiddle.chapters[key].panes[0])

const activeFirst = reduceWorkspace(moveBase, { type: 'activateTab', chapter: key, pane: 0, index: 0 })
const overActive = reduceWorkspace(activeFirst, { type: 'moveTab', chapter: key, pane: 0, from: 2, to: 0 })
ok('moving a tab from after the active one shifts the active index right',
  idsOf(overActive) === 'note|导读.pdf,reader|,note|笔记.pdf' && overActive.chapters[key].panes[0].active === 1,
  overActive.chapters[key].panes[0])

ok('from === to is a no-op and returns the same layout',
  reduceWorkspace(moveBase, { type: 'moveTab', chapter: key, pane: 0, from: 1, to: 1 }) === moveBase, true)
ok('a move out of range is a no-op',
  reduceWorkspace(moveBase, { type: 'moveTab', chapter: key, pane: 0, from: 3, to: 0 }) === moveBase
  && reduceWorkspace(moveBase, { type: 'moveTab', chapter: key, pane: 0, from: 0, to: 3 }) === moveBase
  && reduceWorkspace(moveBase, { type: 'moveTab', chapter: key, pane: 0, from: -1, to: 1 }) === moveBase, true)
ok('a non-integer move is a no-op',
  reduceWorkspace(moveBase, { type: 'moveTab', chapter: key, pane: 0, from: 0.5, to: 1 }) === moveBase
  && reduceWorkspace(moveBase, { type: 'moveTab', chapter: key, pane: 0, from: 0, to: '1' }) === moveBase, true)
const oneTab = reduceWorkspace(openNote, { type: 'closeTab', chapter: key, pane: 0, index: 1 })
ok('a pane with one tab cannot be reordered',
  reduceWorkspace(oneTab, { type: 'moveTab', chapter: key, pane: 0, from: 0, to: 0 }) === oneTab
  && reduceWorkspace(oneTab, { type: 'moveTab', chapter: key, pane: 0, from: 0, to: 1 }) === oneTab, true)
ok('a move without a chapter key is a no-op',
  reduceWorkspace(moveBase, { type: 'moveTab', chapter: '', pane: 0, from: 0, to: 1 }) === moveBase, true)
// A pane outside 0/1 is refused rather than normalised: only the two strips
// emit this action. A chapter that is actually missing the pane is a no-op too.
ok('a pane outside 0/1 is a no-op',
  reduceWorkspace(moveBase, { type: 'moveTab', chapter: key, pane: 2, from: 0, to: 1 }) === moveBase
  && reduceWorkspace(moveBase, { type: 'moveTab', chapter: key, pane: -1, from: 0, to: 1 }) === moveBase, true)
const shortPanes = {
  ...moveBase,
  chapters: { [key]: { ...moveBase.chapters[key], panes: [moveBase.chapters[key].panes[0]] } },
}
ok('a pane the chapter does not have is a no-op',
  reduceWorkspace(shortPanes, { type: 'moveTab', chapter: key, pane: 1, from: 0, to: 1 }) === shortPanes, true)

const rightTwo = reduceWorkspace(empty, { type: 'openTab', chapter: key, pane: 1, tab: { kind: 'note', name: 'a.pdf' } })
const rightThree = reduceWorkspace(rightTwo, { type: 'openTab', chapter: key, pane: 1, tab: { kind: 'note', name: 'b.pdf' } })
const rightMoved = reduceWorkspace(rightThree, { type: 'moveTab', chapter: key, pane: 1, from: 1, to: 0 })
ok('moveTab reorders the right pane too',
  idsOf(rightMoved, 1) === 'note|b.pdf,note|a.pdf' && idsOf(rightMoved, 0) === 'reader|',
  [idsOf(rightMoved, 1), idsOf(rightMoved, 0)])

/* ---------------------------------------------------- blank tab actions -- */
const blankPreset = blankTabActions(split.chapters[key], key)
ok('the blank entry opens the sheet in the focused pane of the main column',
  blankPreset.some(action => action.type === 'openTab' && action.pane === split.chapters[key].focus && action.tab.kind === 'blank'), blankPreset)
ok('the blank entry uses openTab focus instead of a split-only focusPane action',
  blankPreset.every(action => action.type !== 'focusPane'), blankPreset)
ok('the blank entry returns the chapter to single instead of splitting it',
  blankPreset.some(action => action.type === 'setLayout' && action.layout === LAYOUT_SINGLE)
  && blankPreset.every(action => !(action.type === 'setLayout' && action.layout === LAYOUT_SPLIT)), blankPreset)
ok('a blank preset without a chapter key is a no-op', blankTabActions(split.chapters[key], '').length === 0, true)
const withLeftBlank = reduceWorkspace(empty, { type: 'openTab', chapter: key, pane: 0, tab: { kind: 'blank' } })
const leftBlankActions = blankTabActions(withLeftBlank.chapters[key], key)
ok('a blank tab the left pane already holds is lit in place instead of closed or duplicated',
  leftBlankActions.every(action => action.type !== 'closeTab'), leftBlankActions)
let moved = withLeftBlank
for (const action of leftBlankActions) moved = reduceWorkspace(moved, action)
ok('the sheet stays one lit copy in the main left pane within the single layout',
  moved.chapters[key].layout === LAYOUT_SINGLE && moved.chapters[key].focus === 0
  && moved.chapters[key].panes[0].tabs.filter(tab => tab.kind === 'blank').length === 1
  && moved.chapters[key].panes[0].tabs[moved.chapters[key].panes[0].active].kind === 'blank'
  && moved.chapters[key].panes[1].tabs.every(tab => tab.kind !== 'blank'),
  moved.chapters[key])

/* ----------------------------------------------------- placing one tab -- */
const placeNoTab = placeTabActions(split.chapters[key], key, null, 1)
ok('placing nothing only focuses the clicked pane',
  placeNoTab.every(action => action.type === 'focusPane' || action.type === 'setLayout'), placeNoTab)
ok('placing nothing still switches the chapter to split',
  placeNoTab.some(action => action.type === 'setLayout' && action.layout === LAYOUT_SPLIT), placeNoTab)
const placeReaderRight = placeTabActions(split.chapters[key], key, { kind: 'reader' }, 1)
ok('a tab held by the other pane is closed there first',
  placeReaderRight[0].type === 'closeTab' && placeReaderRight[0].pane === 0, placeReaderRight)
let placed = split
for (const action of placeReaderRight) placed = reduceWorkspace(placed, action)
ok('the document ends up in the clicked pane',
  placed.chapters[key].panes[0].tabs.length === 0
  && placed.chapters[key].panes[1].tabs.length === 1
  && placed.chapters[key].panes[1].tabs[0].kind === 'reader'
  && placed.chapters[key].focus === 1,
  placed.chapters[key])
const placeReaderLeft = placeTabActions(split.chapters[key], key, { kind: 'reader' }, 0)
ok('placing into the pane that already holds the tab closes nothing',
  placeReaderLeft.every(action => action.type !== 'closeTab'), placeReaderLeft)
const placeNote = placeTabActions(split.chapters[key], key, { kind: 'note', name: 'a.pdf' }, 1)
ok('a produced PDF can be placed in the clicked pane',
  placeNote.some(action => action.type === 'openTab' && action.pane === 1 && action.tab.name === 'a.pdf'), placeNote)
ok('placing one tab without a chapter key is a no-op',
  placeTabActions(split.chapters[key], '', { kind: 'reader' }, 1).length === 0, true)
const leftBlankChapter = reduceWorkspace(empty, { type: 'openTab', chapter: key, pane: 0, tab: { kind: 'blank' } })
const moveBlank = placeTabActions(leftBlankChapter.chapters[key], key, { kind: 'blank' }, 1)
ok('a blank tab can be placed in the clicked pane',
  moveBlank[0].type === 'closeTab' && moveBlank[0].pane === 0
  && moveBlank.some(action => action.type === 'openTab' && action.pane === 1 && action.tab.kind === 'blank'),
  moveBlank)

/* ----------------------------------------------------------- validation -- */
ok('null reads as the empty layout', JSON.stringify(readLayout(null)) === JSON.stringify(emptyLayout()), readLayout(null))
ok('a future version reads as the empty layout', Object.keys(readLayout({ version: 2, chapters: { 'b|c': {} } }).chapters).length === 0, readLayout({ version: 2 }).chapters)

const corrupt = readLayout({
  version: 1,
  defaultRatio: 0.5,
  chapters: {
    'b|c04': {
      layout: 'grid',
      ratio: 0.99,
      focus: 7,
      panes: [
        {
          tabs: [
            { kind: 'note' },
            { kind: 'note', name: 'a.pdf' },
            { kind: 'note', name: 'a.pdf' },
            { kind: 'video' },
            'nope',
          ],
          active: 9,
        },
        { tabs: [] },
      ],
    },
  },
})
const cleaned = corrupt.chapters['b|c04']
ok('an unknown layout reads as single', cleaned.layout === LAYOUT_SINGLE, cleaned.layout)
ok('a stored ratio is clamped', cleaned.ratio === RATIO_MAX, cleaned.ratio)
ok('an out-of-range focus reads as 0', cleaned.focus === 0, cleaned.focus)
ok('unnamed and unknown tabs are dropped, duplicates collapse', JSON.stringify(cleaned.panes[0].tabs) === JSON.stringify([{ kind: 'note', name: 'a.pdf' }]), cleaned.panes[0].tabs)
ok('an out-of-range active is clamped', cleaned.panes[0].active === 0, cleaned.panes[0].active)
ok('a chapter with no panes falls back to the chapter PDF', JSON.stringify(readLayout({ version: 1, chapters: { 'b|c': {} } }).chapters['b|c'].panes[0]) === JSON.stringify({ tabs: [{ kind: 'reader' }], active: 0 }), readLayout({ version: 1, chapters: { 'b|c': {} } }).chapters['b|c'].panes)
ok('a bad defaultRatio falls back to 0.5', readLayout({ version: 1, defaultRatio: 'wide', chapters: {} }).defaultRatio === DEFAULT_RATIO, readLayout({ version: 1, defaultRatio: 'wide' }).defaultRatio)

// S2b: an html tab is part of the version-1 contract; a record written by this
// build reads back unchanged, and a nameless one is still dropped like a note.
const htmlRecord = readLayout({
  version: 1,
  defaultRatio: 0.5,
  chapters: {
    'b|c04': {
      layout: 'split',
      ratio: 0.5,
      focus: 1,
      panes: [
        { tabs: [{ kind: 'reader' }], active: 0 },
        { tabs: [{ kind: 'html', name: '4.1 笔记.html' }, { kind: 'html' }], active: 0 },
      ],
    },
  },
})
ok('a stored html tab survives the version-1 read',
  JSON.stringify(htmlRecord.chapters['b|c04'].panes[1].tabs) === JSON.stringify([{ kind: 'html', name: '4.1 笔记.html' }]),
  htmlRecord.chapters['b|c04'].panes[1].tabs)
ok('a nameless stored html tab is dropped',
  htmlRecord.chapters['b|c04'].panes[1].tabs.length === 1, htmlRecord.chapters['b|c04'].panes[1].tabs)
ok('the html kind does not bump the workspace version',
  htmlRecord.version === WORKSPACE_VERSION && WORKSPACE_VERSION === 1, htmlRecord.version)

/* --------------------------------------------------------------- storage -- */
const storage = fakeStorage()
globalThis.window = { localStorage: storage }
writeWorkspaceStorage(openNote)
ok('writeWorkspaceStorage writes the pdfdesk:workspace key', storage.store.has(WORKSPACE_LAYOUT_KEY), [...storage.store.keys()])
const stored = JSON.parse(storage.store.get(WORKSPACE_LAYOUT_KEY))
ok('the stored record carries the version', stored.version === WORKSPACE_VERSION, stored.version)
ok('the stored chapter keeps both tabs', stored.chapters['book|c04'].panes[0].tabs.length === 2, stored.chapters['book|c04'].panes[0].tabs)
ok('the stored chapter is read back the same', JSON.stringify(readWorkspaceStorage().chapters['book|c04']) === JSON.stringify(openNote.chapters['book|c04']), readWorkspaceStorage().chapters['book|c04'])

globalThis.window = { localStorage: fakeStorage({ [WORKSPACE_LAYOUT_KEY]: '{not json' }) }
ok('a broken stored record reads as the empty layout', JSON.stringify(readWorkspaceStorage()) === JSON.stringify(emptyLayout()), readWorkspaceStorage())

// P1.5b-2 follow-up: the old blank-pane share is not a split ratio. A fresh
// record starts at 50/50, and a record still carrying the 0.382 seed is
// migrated once; a chapter the user dragged keeps its own ratio.
globalThis.window = { localStorage: fakeStorage({ [BLANK_SPLIT_KEY]: '0.4' }) }
const fresh = readWorkspaceStorage()
ok('the retired blank split no longer seeds a new layout', fresh.defaultRatio === DEFAULT_RATIO, fresh.defaultRatio)

const seededRecord = {
  version: WORKSPACE_VERSION,
  defaultRatio: 0.382,
  chapters: {
    'b|seeded': { layout: 'split', ratio: 0.382, focus: 0, panes: [{ tabs: [{ kind: 'reader' }], active: 0 }, { tabs: [], active: 0 }] },
    'b|dragged': { layout: 'split', ratio: 0.62, focus: 0, panes: [{ tabs: [{ kind: 'reader' }], active: 0 }, { tabs: [], active: 0 }] },
    'b|missing': { layout: 'single', panes: [{ tabs: [{ kind: 'reader' }], active: 0 }, { tabs: [], active: 0 }] },
  },
}
const seededStorage = fakeStorage({ [WORKSPACE_LAYOUT_KEY]: JSON.stringify(seededRecord) })
globalThis.window = { localStorage: seededStorage }
const migrated = readWorkspaceStorage()
ok('a legacy seeded defaultRatio returns to the 50/50 default', migrated.defaultRatio === DEFAULT_RATIO, migrated.defaultRatio)
ok('a chapter still carrying the seeded ratio returns to 50/50', migrated.chapters['b|seeded'].ratio === DEFAULT_RATIO, migrated.chapters['b|seeded'].ratio)
ok('a chapter with no stored ratio follows the migrated default', migrated.chapters['b|missing'].ratio === DEFAULT_RATIO, migrated.chapters['b|missing'].ratio)
ok('a chapter the user dragged keeps its ratio', migrated.chapters['b|dragged'].ratio === 0.62, migrated.chapters['b|dragged'].ratio)
ok('the ratio migration is written back', JSON.parse(seededStorage.store.get(WORKSPACE_LAYOUT_KEY)).defaultRatio === DEFAULT_RATIO, seededStorage.store.get(WORKSPACE_LAYOUT_KEY))
ok('the ratio migration is idempotent', migrateSeededRatio(migrated) === migrated, true)

const truthy = fakeStorage()
globalThis.window = { localStorage: truthy }
resetWorkspace()
const notifications = []
const unsubscribe = subscribeWorkspace(next => notifications.push(next))
dispatchWorkspace({ type: 'openTab', chapter: key, pane: 0, tab: { kind: 'note', name: 'a.pdf' } })
ok('dispatch persists the change', JSON.parse(truthy.store.get(WORKSPACE_LAYOUT_KEY)).chapters[key].panes[0].tabs.length === 2, truthy.store.get(WORKSPACE_LAYOUT_KEY))
ok('dispatch notifies subscribers once', notifications.length === 1, notifications.length)
ok('a subscriber can unsubscribe', (() => {
  unsubscribe()
  dispatchWorkspace({ type: 'openTab', chapter: key, pane: 0, tab: { kind: 'note', name: 'b.pdf' } })
  return notifications.length === 1
})(), notifications.length)
ok('a no-op dispatch does not notify', (() => {
  dispatchWorkspace({ type: 'openTab', chapter: key, pane: 0, tab: { kind: 'note', name: 'b.pdf' } })
  return notifications.length === 1
})(), notifications.length)
ok('a from === to moveTab neither writes nor notifies', (() => {
  const layoutBefore = getWorkspace()
  const stored = truthy.store.get(WORKSPACE_LAYOUT_KEY)
  dispatchWorkspace({ type: 'moveTab', chapter: key, pane: 0, from: 1, to: 1 })
  return getWorkspace() === layoutBefore && truthy.store.get(WORKSPACE_LAYOUT_KEY) === stored
    && notifications.length === 1
})(), notifications.length)
ok('getWorkspace reflects the last dispatch', getWorkspace().chapters[key].panes[0].tabs.length === 3, getWorkspace().chapters[key].panes[0].tabs.length)
resetWorkspace()
ok('resetWorkspace re-reads storage', getWorkspace().chapters[key].panes[0].tabs.length === 3, getWorkspace().chapters[key].panes[0].tabs.length)

/* ------------------------------------------------------------- wiring -- */
// The store is only useful if 1.2 actually renders it. These are static on
// purpose: no browser is available here, and the seams are one line each.
const paneText = readFileSync(new URL('../src/client/app/panes/reader.js', import.meta.url), 'utf8')
const readerText = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
const themeText = readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')
const localeText = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')
const prefsText = readFileSync(new URL('../src/client/features/settings/prefs.js', import.meta.url), 'utf8')

ok('the reader pane imports the workspace strip', paneText.includes("from '../../features/workspace/tabs.js'"), true)
ok('the reader pane passes the strip and the view switch', /tabStrip,\s*\n\s*viewMenu,/u.test(paneText), paneText.slice(0, 120))
ok('the reader renders the strip under its top bar', readerText.includes('className: \'md-workspace-tabrow\', ref: tabsRef') && readerText.includes('props.tabStrip'), true)
ok('the reader places the view menu in its top bar', readerText.includes('props.viewMenu'), true)
ok('the stylesheet defines the strip, the tab and the view menu', ['.md-workspace-tabrow {', '.md-workspace-tab-label {', '.md-view-menu {'].every(selector => themeText.includes(selector)), true)
ok('both locale tables carry the six new keys', ['workspaceTabs', 'workspaceTabClose', 'workspaceView', 'workspaceViewSingle', 'workspaceViewSplit', 'workspaceViewSplitHint']
  .every(key => (localeText.match(new RegExp(`^\\s{6}${key}:`, 'gmu')) ?? []).length === 2), true)
ok('the workspace layout stays out of backup settings', /key === WORKSPACE_LAYOUT_KEY\) return false/u.test(prefsText), true)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`WORKSPACE LAYOUT FAILED (${failures})`)
  process.exit(1)
}
console.log('workspace layout ok')
