/**
 * Split workspace (P1 1.3):
 *
 *   node test/workspace-split.test.mjs
 *
 * Two halves, both plain Node:
 *   1. the pure helpers the split adds (divider ratio, `＋` menu rows, the page
 *      a pane starts at, and the document the split hands back to the reader);
 *   2. the seams — the split is only useful if the reader pane actually mounts
 *      it, the viewer keeps each pane's page to itself, a product pane draws
 *      its own notes while its product-scope doors stay shut (questions,
 *      translation), and the new chrome exists in the stylesheet and the
 *      locale. These are static on purpose: no browser is available here.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/workspace-split
 */
import { readFileSync } from 'node:fs'

import { DEFAULT_RATIO, RATIO_MAX, RATIO_MIN, blankTabActions, chatOpenActions, placeTabActions, reduceWorkspace } from '../src/client/features/workspace/layout.js'
import { showableIndex } from '../src/client/features/workspace/tabs.js'
import {
  PaneAddMenu,
  PaneTabStrip,
  bilingualActions,
  bilingualPaneActions,
  exitTargetOf,
  paneStartPage,
  productPdfs,
  ratioFromDrag,
} from '../src/client/features/workspace/split.js'
import { closeDocumentTabActions, documentOpenActions } from '../src/client/features/workspace/layout.js'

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

const storage = fakeStorage()
globalThis.window = { localStorage: storage }

const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const splitText = source('features/workspace/split.js')
const sideText = source('features/reader/side.js')
const readerText = source('features/reader/reader.js')
const paneText = source('app/panes/reader.js')
const themeText = source('app/theme.js')
const localeText = source('shared/locale.js')
const tabsText = source('features/workspace/tabs.js')
const layoutText = source('features/workspace/layout.js')
const workbenchText = source('app/use-workbench.js')
const navigationText = source('features/sessions/navigation.js')
const prefsText = source('features/reader/view-prefs.js')
const panelText = source('features/reader/panel.js')
const eventsText = source('shared/events.js')
const blankText = source('features/blanks/blanks.js')

/* --------------------------------------------------------- divider drag -- */
ok('the default ratio is a half', DEFAULT_RATIO === 0.5, DEFAULT_RATIO)
ok('dragging right widens the left pane', ratioFromDrag(0.5, 100, 200, 400) === 0.75, ratioFromDrag(0.5, 100, 200, 400))
ok('dragging left narrows the left pane', ratioFromDrag(0.5, 400, 100, 400) === 0.25, ratioFromDrag(0.5, 400, 100, 400))
ok('the ratio never leaves the contract', ratioFromDrag(0.5, 0, 4000, 400) <= RATIO_MAX && ratioFromDrag(0.5, 4000, 0, 400) >= RATIO_MIN, [
  ratioFromDrag(0.5, 0, 4000, 400), ratioFromDrag(0.5, 4000, 0, 400),
])
ok('a zero-width body keeps the ratio', ratioFromDrag(0.5, 100, 300, 0) === 0.5, ratioFromDrag(0.5, 100, 300, 0))
ok('the drag rounds to three decimals', String(ratioFromDrag(0.5, 0, 123, 400)).length <= 5, ratioFromDrag(0.5, 0, 123, 400))

/* ---------------------------------------------------------- add menu rows -- */
const items = [
  { name: 'b 笔记.pdf', kind: 'pdf' },
  { name: 'a 笔记.pdf', kind: 'pdf' },
  { name: 'a 笔记.pdf', kind: 'pdf' },
  { name: 'b 笔记.md', kind: 'text' },
  { name: 'c.png', kind: 'image' },
]
const products = productPdfs({ items })
ok('only PDFs become pane documents', products.length === 2, products)
ok('the add menu sorts by name', products[0].name === 'a 笔记.pdf' && products[1].name === 'b 笔记.pdf', products)
ok('duplicate rows collapse', products.filter(item => item.name === 'a 笔记.pdf').length === 1, products)
ok('a missing listing is an empty menu', productPdfs(undefined).length === 0, productPdfs(undefined))
ok('a malformed listing is an empty menu', productPdfs({ items: [null, 1, {}] }).length === 0, productPdfs({ items: [null, 1, {}] }))

/* --------------------------------------------------------- pane start page -- */
storage.setItem('pdfdesk:page:book:c04', '12')
const readerTab = { kind: 'reader' }
const noteTab = { kind: 'note', name: 'a 笔记.pdf' }
const base = { bookId: 'book', code: 'c04', paneIndex: 0, reader: null }
ok('a remembered page wins', paneStartPage(readerTab, { ...base, remembered: 7 }) === 7, paneStartPage(readerTab, { ...base, remembered: 7 }))
ok('the left pane continues the stored page', paneStartPage(readerTab, base) === 12, paneStartPage(readerTab, base))
ok('the right pane starts at page one', paneStartPage(readerTab, { ...base, paneIndex: 1 }) === 1, paneStartPage(readerTab, { ...base, paneIndex: 1 }))
ok('a produced PDF starts at page one', paneStartPage(noteTab, { ...base, paneIndex: 1 }) === 1, paneStartPage(noteTab, { ...base, paneIndex: 1 }))
const sameDoc = { name: '', variant: '', page: 9 }
ok('the open document hands its page to the pane', paneStartPage(readerTab, { ...base, reader: sameDoc }) === 9, paneStartPage(readerTab, { ...base, reader: sameDoc }))
ok('a bad remembered page falls back', paneStartPage(readerTab, { ...base, remembered: -3 }) === 12, paneStartPage(readerTab, { ...base, remembered: -3 }))

/* ------------------------------------------------------- exit hand-over -- */
const chapterOf = (focus, left, right) => ({
  layout: 'split',
  ratio: 0.5,
  focus,
  panes: [{ tabs: left, active: 0 }, { tabs: right, active: 0 }],
})
const chapterBase = { bookId: 'book', code: 'c04', title: '第四章', bookTitle: '代数学基础' }
const pageOf = (index, tab) => (index === 0 && tab.kind === 'reader' ? 33 : 1)
const rightNote = exitTargetOf(chapterOf(1, [readerTab], [noteTab]), chapterBase, pageOf)
ok('the focused pane decides what the reader shows', rightNote !== null && rightNote.name === 'a 笔记.pdf', rightNote)
ok('a produced PDF carries no chapter page', rightNote !== null && rightNote.page === undefined, rightNote)
const leftChapter = exitTargetOf(chapterOf(1, [readerTab], []), chapterBase, pageOf)
ok('an empty focused pane falls back to the left pane', leftChapter !== null && leftChapter.name === '', leftChapter)
ok('the chapter page travels with the target', leftChapter !== null && leftChapter.page === 33, leftChapter)
const fileChapter = exitTargetOf(chapterOf(0, [readerTab], []), { ...chapterBase, fileName: 'serre.pdf' }, pageOf)
ok('the exit target keeps the chapter file name', fileChapter !== null && fileChapter.fileName === 'serre.pdf', fileChapter)
ok('two empty panes hand nothing back', exitTargetOf(chapterOf(0, [], []), chapterBase, pageOf) === null, exitTargetOf(chapterOf(0, [], []), chapterBase, pageOf))
ok('a kind without a reader target is skipped', exitTargetOf(chapterOf(0, [{ kind: 'blank' }], []), chapterBase, pageOf) === null, exitTargetOf(chapterOf(0, [{ kind: 'blank' }], []), chapterBase, pageOf))

/* ------------------------------------------------------------- the viewer -- */
ok('the split mounts the right column viewer', /import \{ SidePdfView, usePaneInfo \} from '\.\.\/reader\/side\.js'/u.test(splitText), splitText.slice(0, 200))
ok('a pane is told its document', /useTabInfo: usePaneInfo,\s*\n\s*pane: \{/u.test(splitText), splitText.slice(0, 200))
ok('a pane reports its own page', /onPage: page => props\.onPageChange/u.test(splitText), true)
ok('the pane mode owns its page', /const pane = props\.pane \?\? null/u.test(sideText) && /if \(paneMode\) \{[\s\S]{0,400}setPage\(next\)/u.test(sideText), true)
ok('a pane never writes the chapter page', /if \(paneMode\) \{[\s\S]{0,400}return\s*\}[\s\S]{0,80}setChapterPage\(bookId, code, 'side'/u.test(sideText), true)
ok('a pane never reports the chapter page', /if \(paneMode\) \{[\s\S]{0,200}return\s*\}[\s\S]{0,80}reportChapterPage\(bookId, code, 'side'/u.test(sideText), true)
ok('a pane publishes no page to the shared view', /if \(paneMode \|\| !started/u.test(sideText), true)
ok('a pane keeps the ink revisions', /if \(paneMode\) \{\s*\n\s*const ink = Number\(state\.annotRev\)/u.test(sideText), true)
ok('only the focused pane answers keys', (sideText.match(/if \(!paneFocused\) return/gu) ?? []).length === 2, (sideText.match(/if \(!paneFocused\) return/gu) ?? []).length)
// Interim rule (boss 2026-12-10 10:0x): a produced PDF's pane draws its own
// notes under its own `doc:<file name>` key; only the product-scope doors
// (questions, translation) stay shut until P3's session choice exists.
ok('a product pane still marks itself for product scope',
  /const paneReadOnly = paneMode && paneName !== ''/u.test(sideText), true)
ok('a product pane keeps its page layers',
  /children: \[masksLayer, annotLayer, editLayer, questionLayer\]\.filter\(Boolean\)/u.test(sideText)
  && /overlay: \[sideBounds, masksLayer, annotLayer, editLayer, questionLayer\]\.filter\(Boolean\)/u.test(sideText)
  && /overlayFor: page => h\(StaticInk, \{/u.test(sideText)
  && !/paneReadOnly \? \[\] :/u.test(sideText)
  && !/paneReadOnly \? undefined :/u.test(sideText), true)
ok('a product pane draws with its ink tools',
  /disabled: disabled === true \|\| \(paneReadOnly && \(id === 'question' \|\| id === 'mask'\)\)/u.test(sideText)
  && /disabled: undoCount === 0/u.test(sideText)
  && /disabled: redoCount === 0/u.test(sideText), true)
ok('a product pane no longer greys the whole rail or the drawing buttons',
  (sideText.match(/disabled: paneReadOnly/gu) ?? []).length === 1
  && (sideText.match(/disabled: paneReadOnly \|\| undoCount === 0/gu) ?? []).length === 0
  && (sideText.match(/disabled: paneReadOnly \|\| redoCount === 0/gu) ?? []).length === 0,
  (sideText.match(/disabled: paneReadOnly/gu) ?? []).length)
ok('a product pane keeps the question door shut',
  /if \(paneReadOnly && \(name === 'question' \|\| name === 'mask'\)\) return/u.test(sideText)
  && /disabled: paneReadOnly,\s*\n\s*'aria-pressed': tool === 'question'/u.test(sideText), true)
ok('a product pane keeps the translation door shut',
  (sideText.match(/overlayUnavailable \|\| paneReadOnly/gu) ?? []).length === 2
  && /sideRailTool\('mask',[^)]*overlayUnavailable\)/u.test(sideText), true)
ok('a product pane loads no chapter questions', /if \(paneReadOnly\) return undefined/u.test(sideText), true)
ok('a pane takes no shared menu slot', /if \(paneMode \|\| bookId === '' \|\| code === ''\) return undefined/u.test(sideText), true)

/* ------------------------------------------------------ bilingual preset -- */
const KEY = 'book|c04'
/** Apply an action list to one chapter with the real reducer. */
function applyActions(chapter, actions) {
  let layout = { version: 1, defaultRatio: 0.5, chapters: { [KEY]: chapter } }
  for (const action of actions) layout = reduceWorkspace(layout, action)
  return layout.chapters[KEY]
}
const splitRecord = (left, right, focus = 0) => ({
  layout: 'split',
  ratio: 0.5,
  focus,
  panes: [{ tabs: left, active: 0 }, { tabs: right, active: 0 }],
})
const plain = applyActions(splitRecord([readerTab], []), bilingualActions(splitRecord([readerTab], []), KEY))
ok('the preset lights the chapter PDF on the left',
  plain.panes[0].tabs.length === 1 && plain.panes[0].tabs[0].kind === 'reader' && plain.panes[0].active === 0,
  plain.panes[0])
ok('the preset puts the translation on the right',
  plain.panes[1].tabs.length === 1 && plain.panes[1].tabs[0].kind === 'translated' && plain.panes[1].active === 0,
  plain.panes[1])
ok('the preset starts reading on the original', plain.focus === 0, plain.focus)
const fromTranslated = applyActions(splitRecord([{ kind: 'translated' }], []), bilingualActions(splitRecord([{ kind: 'translated' }], []), KEY))
ok('a translated tab in the left pane moves to the right',
  fromTranslated.panes[0].tabs.every(tab => tab.kind !== 'translated')
  && fromTranslated.panes[1].tabs.some(tab => tab.kind === 'translated'),
  fromTranslated.panes)
ok('the left pane gets the chapter PDF back', fromTranslated.panes[0].tabs[0].kind === 'reader', fromTranslated.panes[0])
const alreadyRight = applyActions(
  splitRecord([readerTab], [{ kind: 'note', name: 'a.pdf' }, { kind: 'translated' }]),
  bilingualActions(splitRecord([readerTab], [{ kind: 'note', name: 'a.pdf' }, { kind: 'translated' }]), KEY),
)
ok('an existing translation is lit, not duplicated',
  alreadyRight.panes[1].tabs.length === 2 && alreadyRight.panes[1].tabs[alreadyRight.panes[1].active].kind === 'translated',
  alreadyRight.panes[1])
ok('the preset ends on the left pane', (() => {
  const actions = bilingualActions(splitRecord([readerTab], []), KEY)
  const last = actions[actions.length - 1]
  return last.type === 'focusPane' && last.pane === 0
})(), bilingualActions(splitRecord([readerTab], []), KEY))
ok('an empty chapter key is a no-op', bilingualActions(splitRecord([readerTab], []), '').length === 0, true)
// P2 x (boss 23:3x): the same pair is reachable from a pane's translation menu.
const inReaderPane = applyActions(splitRecord([readerTab], []), bilingualPaneActions(splitRecord([readerTab], []), KEY, 0))
ok('bilingual from the left reader pane fills the right with the translation',
  inReaderPane.panes[1].tabs.some(tab => tab.kind === 'translated') && inReaderPane.panes[1].active === 0,
  inReaderPane.panes)
ok('bilingual from a pane keeps the focus there', inReaderPane.focus === 0, inReaderPane.focus)
const inTranslatedPane = applyActions(
  splitRecord([readerTab], [{ kind: 'translated' }], 1),
  bilingualPaneActions(splitRecord([readerTab], [{ kind: 'translated' }], 1), KEY, 1),
)
ok('bilingual from the right translated pane opens the original next to it',
  inTranslatedPane.panes[0].tabs.some(tab => tab.kind === 'reader') && inTranslatedPane.focus === 1,
  inTranslatedPane)
ok('bilingual from a product or blank pane does nothing',
  bilingualPaneActions(splitRecord([noteTab], []), KEY, 1).length === 0
  && bilingualPaneActions(splitRecord([{ kind: 'blank' }], []), KEY, 0).length === 0, true)
ok('bilingual from an empty pane or a missing chapter does nothing',
  bilingualPaneActions({ panes: [{ tabs: [], active: 0 }, { tabs: [], active: 0 }], focus: 0 }, KEY, 1).length === 0
  && bilingualPaneActions(null, KEY, 0).length === 0, true)

/* ------------------------------------------- product files open in a pane -- */
// P2 2.3: a produced PDF opens beside the chapter, not in the 100% reader.
const singleChapter = {
  layout: 'single',
  ratio: 0.5,
  focus: 0,
  panes: [{ tabs: [readerTab], active: 0 }, { tabs: [], active: 0 }],
}
const openedSingle = applyActions(singleChapter, documentOpenActions(singleChapter, KEY, noteTab))
ok('a product from a single chapter opens the right pane',
  openedSingle.layout === 'split'
  && openedSingle.panes[1].tabs.some(tab => tab.kind === 'note' && tab.name === 'a 笔记.pdf')
  && openedSingle.focus === 1, openedSingle)
const splitLeft = splitRecord([readerTab], [], 0)
const openedLeft = applyActions(splitLeft, documentOpenActions(splitLeft, KEY, noteTab))
ok('a product from the focused left pane stays left',
  openedLeft.panes[0].tabs.some(tab => tab.kind === 'note') && openedLeft.focus === 0, openedLeft.panes)
const splitRight = splitRecord([readerTab], [], 1)
const openedRight = applyActions(splitRight, documentOpenActions(splitRight, KEY, noteTab))
ok('a product from the focused right pane stays right',
  openedRight.panes[1].tabs.some(tab => tab.kind === 'note') && openedRight.focus === 1, openedRight.panes)
ok('a missing layout opens nothing', documentOpenActions(null, KEY, noteTab).length === 0, true)
const withDeleted = splitRecord([readerTab, { kind: 'note', name: 'a 笔记.pdf' }], [{ kind: 'note', name: 'a 笔记.pdf' }])
const afterDelete = applyActions(withDeleted, closeDocumentTabActions(withDeleted, KEY, 'a 笔记.pdf'))
ok('a deleted product loses its tab in either pane',
  afterDelete.panes.every(pane => pane.tabs.every(tab => !(tab.kind === 'note' && tab.name === 'a 笔记.pdf')))
  && afterDelete.panes[0].tabs.some(tab => tab.kind === 'reader'), afterDelete.panes)
const otherProduct = splitRecord([readerTab], [{ kind: 'note', name: 'b 笔记.pdf' }])
const untouched = applyActions(otherProduct, closeDocumentTabActions(otherProduct, KEY, 'a 笔记.pdf'))
ok('deleting one product leaves another product tab alone',
  untouched.panes[1].tabs.some(tab => tab.kind === 'note' && tab.name === 'b 笔记.pdf'), untouched.panes)
ok('deleting without a name or chapter does nothing',
  closeDocumentTabActions(withDeleted, KEY, '').length === 0
  && closeDocumentTabActions(withDeleted, '', 'a 笔记.pdf').length === 0, true)

/* ----------------------------------------------------- the blank tab set -- */
const singleRecord = (left, right, focus = 0) => ({
  layout: 'single',
  ratio: 0.5,
  focus,
  panes: [{ tabs: left, active: 0 }, { tabs: right, active: 0 }],
})
const leftBlank = singleRecord([{ kind: 'blank' }, readerTab], [noteTab])
const fromLeftBlank = applyActions(leftBlank, blankTabActions(leftBlank, KEY))
ok('the blank preset closes a blank tab the left pane was holding',
  fromLeftBlank.panes[0].tabs.every(tab => tab.kind !== 'blank'), fromLeftBlank.panes[0])
ok('the blank preset puts the sheet in the right pane',
  fromLeftBlank.panes[1].tabs.some(tab => tab.kind === 'blank')
  && fromLeftBlank.panes[1].active === fromLeftBlank.panes[1].tabs.length - 1,
  fromLeftBlank.panes[1])
ok('the blank preset focuses the right pane', fromLeftBlank.focus === 1, fromLeftBlank.focus)
ok('the blank preset switches the chapter to split', fromLeftBlank.layout === 'split', fromLeftBlank.layout)
const blankRight = splitRecord([readerTab], [{ kind: 'blank' }])
const alreadyRightBlank = applyActions(blankRight, blankTabActions(blankRight, KEY))
ok('an existing right-pane sheet is reused, not duplicated',
  alreadyRightBlank.panes[1].tabs.filter(tab => tab.kind === 'blank').length === 1
  && alreadyRightBlank.panes[1].active === 0,
  alreadyRightBlank.panes[1])
ok('a blank preset without a chapter key is a no-op', blankTabActions(splitRecord([readerTab], []), '').length === 0, true)
ok('a blank preset tolerates a chapter with no panes', blankTabActions({ panes: [] }, KEY).length > 0, blankTabActions({ panes: [] }, KEY))

/* ------------------------------------------- the 100% chat entry (P3) -- */
// Boss 2026-12-10: the 聊天 button under the 100% PDF switches to the split,
// leaves the document being read in the left pane and opens the chapter's chat
// in the right one with the focus on it.
const chatTab = { kind: 'chat', name: 'chat' }
const chatEntry = applyActions(singleChapter, chatOpenActions(singleChapter, KEY, readerTab))
ok('the chat entry leaves the current document in the left pane',
  chatEntry.panes[0].tabs.length === 1 && chatEntry.panes[0].tabs[0].kind === 'reader', chatEntry.panes[0])
ok('the chat entry opens one chat in the right pane',
  chatEntry.panes[1].tabs.length === 1
  && chatEntry.panes[1].tabs[0].kind === 'chat'
  && chatEntry.panes[1].tabs[0].name === 'chat', chatEntry.panes[1])
ok('the chat entry switches to the split and focuses the chat',
  chatEntry.layout === 'split' && chatEntry.focus === 1, [chatEntry.layout, chatEntry.focus])
const chatEntryActions = chatOpenActions(singleChapter, KEY, readerTab)
ok('the chat entry names the document, the chat, the split and the focus',
  chatEntryActions.some(action => action.type === 'openTab' && action.pane === 0 && action.tab.kind === 'reader')
  && chatEntryActions.some(action => action.type === 'openTab' && action.pane === 1 && action.tab.kind === 'chat')
  && chatEntryActions.some(action => action.type === 'setLayout' && action.layout === 'split')
  && chatEntryActions.some(action => action.type === 'focusPane' && action.pane === 1),
  chatEntryActions)

// Chat already on the left (a split that came back to 100% with the chat in
// the record): the entry moves it to the right instead of copying it.
const leftChat = splitRecord([readerTab, chatTab], [noteTab], 0)
const movedChat = applyActions(leftChat, chatOpenActions(leftChat, KEY, readerTab))
ok('a left-pane chat moves to the right pane',
  movedChat.panes[0].tabs.every(tab => tab.kind !== 'chat')
  && movedChat.panes[1].tabs.filter(tab => tab.kind === 'chat').length === 1,
  movedChat.panes)
ok('the moved chat ends focused', movedChat.focus === 1, movedChat.focus)

// Chat already on the right: one copy per chapter, so the entry only lights it.
const rightChat = splitRecord([readerTab], [noteTab, chatTab], 0)
const reusedChat = applyActions(rightChat, chatOpenActions(rightChat, KEY, readerTab))
ok('a right-pane chat is focused, not duplicated',
  reusedChat.panes[1].tabs.filter(tab => tab.kind === 'chat').length === 1
  && reusedChat.panes[1].tabs[reusedChat.panes[1].active].kind === 'chat'
  && reusedChat.focus === 1, reusedChat.panes[1])
ok('the chat entry ignores a missing chapter or key',
  chatOpenActions(null, KEY, readerTab).length === 0
  && chatOpenActions(singleChapter, '', readerTab).length === 0, true)

/* ------------------------------------- the pane strip chat entry (P3) -- */
// Boss 2026-12-10 12:2x: each pane's strip carries `开始聊天`, which opens the
// chapter's chat in the *other* pane so the PDF being read stays where it is.
// The store's one-copy rule decides the rest (a chat the current pane holds is
// moved out, one already in the other pane is focused).
const paneChatEntry = (chapter, index) => placeTabActions(chapter, KEY, chatTab, index === 0 ? 1 : 0)
const leftPaneChat = splitRecord([readerTab], [], 0)
const fromLeftStrip = applyActions(leftPaneChat, paneChatEntry(leftPaneChat, 0))
ok('the left strip entry opens the chat in the right pane',
  fromLeftStrip.panes[0].tabs.every(tab => tab.kind !== 'chat')
  && fromLeftStrip.panes[1].tabs.some(tab => tab.kind === 'chat')
  && fromLeftStrip.focus === 1, fromLeftStrip.panes)
const rightPaneChat = splitRecord([readerTab], [noteTab], 1)
const fromRightStrip = applyActions(rightPaneChat, paneChatEntry(rightPaneChat, 1))
ok('the right strip entry opens the chat in the left pane',
  fromRightStrip.panes[1].tabs.every(tab => tab.kind !== 'chat')
  && fromRightStrip.panes[0].tabs.some(tab => tab.kind === 'chat')
  && fromRightStrip.focus === 0, fromRightStrip.panes)
const targetChat = splitRecord([readerTab], [chatTab], 0)
const reusedTargetChat = applyActions(targetChat, paneChatEntry(targetChat, 0))
ok('a chat already in the other pane is focused, not duplicated',
  reusedTargetChat.panes[1].tabs.filter(tab => tab.kind === 'chat').length === 1
  && reusedTargetChat.panes[1].active === reusedTargetChat.panes[1].tabs.findIndex(tab => tab.kind === 'chat')
  && reusedTargetChat.focus === 1, reusedTargetChat.panes[1])
const heldChat = splitRecord([readerTab, chatTab], [noteTab], 0)
const movedPaneChat = applyActions(heldChat, paneChatEntry(heldChat, 0))
ok('a chat the current pane still holds moves to the other pane',
  movedPaneChat.panes[0].tabs.every(tab => tab.kind !== 'chat')
  && movedPaneChat.panes[1].tabs.filter(tab => tab.kind === 'chat').length === 1, movedPaneChat.panes)

const stripStart = splitText.indexOf('function PaneTabStrip(')
const stripText = stripStart < 0 ? '' : splitText.slice(stripStart, splitText.indexOf('function SplitPane(', stripStart))
ok('a pane strip offers the start-chat button next to the add button',
  /md-pane-add-wrap/u.test(stripText) && /format\('chatStart'\)/u.test(stripText), stripText.slice(0, 300))
ok('a pane strip hides the button while the chat is its active tab',
  /activeTab\.kind === 'chat'/u.test(stripText) && /chatActive \? null : h\(KitButton/u.test(stripText), stripText)
ok('the split starts the chat in the other pane',
  /const other = index === 0 \? 1 : 0/u.test(splitText)
  && /placeTabActions\(chapter, key, \{ kind: 'chat', name: 'chat' \}, other\)/u.test(splitText), splitText.slice(0, 300))
ok('both panes wire the start-chat action',
  (splitText.match(/onStartChat: startChat/gu) ?? []).length === 2,
  (splitText.match(/onStartChat: startChat/gu) ?? []).length)
ok('a pane passes its own index to the start-chat action',
  /onStartChat: \(\) => props\.onStartChat\(props\.index\)/u.test(splitText), true)
ok('the 100% New group is one start-chat button, not four mode menus',
  !/SessionGroupMenu/u.test(readerText) && !/\bMODES\.map/u.test(readerText)
  && /format\('chatStart'\)/u.test(readerText) && /props\.onStartChat/u.test(readerText), true)
ok('the reader pane hands the 100% chat entry to the reader',
  /onStartChat: openChat/u.test(paneText), true)
ok('both locale tables carry the start-chat key',
  (localeText.match(/^\s{6}chatStart:/gmu) ?? []).length === 2,
  (localeText.match(/^\s{6}chatStart:/gmu) ?? []).length)
ok('the 100% tab strip has no separate chat button (top bar only)',
  !/onOpenChat/u.test(tabsText) && !/onOpenChat/u.test(paneText) && !/chatEntry/u.test(tabsText), true)

/* ------------------------------------------------ single-strip filtering -- */
const showable = tab => tab.kind !== 'blank'
ok('the single strip skips a hidden active tab',
  showableIndex([readerTab, { kind: 'blank' }, noteTab], 1, showable) === 2,
  showableIndex([readerTab, { kind: 'blank' }, noteTab], 1, showable))
ok('the single strip falls back to the left',
  showableIndex([noteTab, { kind: 'blank' }], 1, showable) === 0,
  showableIndex([noteTab, { kind: 'blank' }], 1, showable))
ok('a pane holding only hidden tabs has no strip target',
  showableIndex([{ kind: 'blank' }], 0, showable) === -1,
  showableIndex([{ kind: 'blank' }], 0, showable))

/* ------------------------------------------------------------- the seams -- */
ok('the reader pane mounts the split workspace', /import \{ SplitWorkspace/u.test(paneText), paneText.slice(0, 200))
ok('the reader pane picks the layout from the chapter record', /chapter\.layout === LAYOUT_SPLIT/u.test(paneText), true)
ok('entering the split places the open document',
  /const tab = layoutTabOfDocument\(\{ name: reader\.name, variant: reader\.variant \}\)/u.test(paneText)
  && /placeTabActions\(chapter, key, tab, pane\)/u.test(paneText), true)
ok('entering the split no longer closes a beside-the-PDF sheet',
  !/closeBlankPane/u.test(paneText) && !/blankPane/u.test(paneText), true)
ok('leaving the split hands the reader its target', /onExit: exitSplit/u.test(paneText) && /if \(target !== null\) openReader\(target\)/u.test(paneText), true)
ok('the view switch is wired to the layout', /onPick: switchView/u.test(paneText), true)
ok('the split keeps one instance per tab', /key: `\$\{props\.index\}\|\$\{layoutTabId\(tab\)\}`/u.test(splitText), true)
ok('the split divider writes the ratio on release', /type: 'setRatio', chapter: key, ratio: current\.ratioNow/u.test(splitText), true)
ok('the split loads the chapter products', /props\.loadArtifacts\(props\.bookId, props\.code\)/u.test(splitText), true)
ok('the pane menu offers the translation only when it exists', /disabled: !translated/u.test(splitText) && /workspacePaneAddTranslated/u.test(splitText), true)
ok('the split asks the Host about the translation', /useTranslationFacts\(props\.bookId, props\.code\)/u.test(splitText) && /refreshTranslationFacts\(props\.bookId, props\.code\)/u.test(splitText), true)
ok('the reader sends bilingual to the split preset', /if \(mode === 'dual'\) \{[\s\S]{0,400}props\.onBilingual\(\)/u.test(readerText), true)
ok('the reader pane computes the preset actions', /bilingualActions\(chapter, key\)/u.test(paneText) && /onBilingual: openBilingual/u.test(paneText), true)
ok('the split global bar keeps the shared controls only', /md-split-bar/u.test(splitText) && /readerShelf/u.test(splitText) && /readerBack/u.test(splitText) && /ViewMenu/u.test(splitText), true)
ok('the split falls back to single below 900px', /SPLIT_MIN_WIDTH = 900/u.test(splitText) && /useTooNarrow/u.test(splitText) && /const showSplit = chapter\.layout === LAYOUT_SPLIT && !tooNarrow/u.test(paneText), true)
ok('the reader area is measured, not assumed', /className: 'md-reader-area', ref: areaRef/u.test(paneText) && themeText.includes('.md-reader-area {'), true)
ok('the stylesheet defines the split chrome', ['.md-workspace-split {', '.md-split-bar {', '.md-workspace-split-body {', '.md-split-pane {', '.md-split-divider {', '.md-pane-empty {']
  .every(selector => themeText.includes(selector)), true)
ok('the split workspace does not borrow the book-split dialog classes',
  /className: 'md-workspace-split'/u.test(splitText) && /className: 'md-workspace-split-body'/u.test(splitText)
  && !/className: 'md-split'/u.test(splitText) && !/className: 'md-split-body'/u.test(splitText), true)
ok('the top bar outranks the tab row so the view menu is not covered',
  /\.md-reader-bar \{ z-index: 42; \}/u.test(themeText)
  && /\.md-workspace-tabrow \{ flex: none; z-index: 41;/u.test(themeText), true)
ok('the book-split dialog keeps its own md-split classes and grid',
  /className: 'md-split'/u.test(source('features/split/dialog.js'))
  && /className: 'md-split-body'/u.test(source('features/split/dialog.js'))
  && /\.md-split \{ display: grid; grid-template-columns: minmax\(0, 1fr\) 280px;/u.test(themeText), true)
const paneKeys = ['workspacePaneAdd', 'workspacePaneEmpty', 'workspacePaneAddReader', 'workspacePaneAddProducts', 'workspacePaneNoProducts', 'workspacePaneAddTranslated', 'workspacePaneNoTranslation', 'workspacePaneResizer', 'workspaceViewSplitLeft', 'workspaceViewSplitRight']
ok('both locale tables carry the split keys', paneKeys.every(key => (localeText.match(new RegExp(`^\\s{6}${key}:`, 'gmu')) ?? []).length === 2), true)

/* ----------------------------------------------- the old dual view is gone -- */
// P1.4b: bilingual is the split preset, so the reader no longer draws a second
// column of its own. Nothing may grow back into a third page state.
const controlsText = source('features/ink/controls.js')
ok('the bilingual column ink layer is deleted',
  !/ColumnInk/u.test(readerText) && !/ColumnInk/u.test(controlsText), true)
ok('the bilingual two-column markup and styles are deleted',
  !/md-reader-dual|md-reader-col(?:umn|head|title)/u.test(readerText)
  && !/md-reader-dual|md-reader-col(?:umn|head|title)/u.test(themeText), true)
ok('the bilingual dropdown keeps its one entry to the preset',
  /value: 'dual', label: format\('translateDual'\)/u.test(readerText), true)
ok('the dead dual locale keys are deleted', ['dualToggle', 'dualHint', 'dualOriginal', 'dualTranslated', 'dualPage', 'annotDualHint']
  .every(key => (localeText.match(new RegExp(`^\\s{6}${key}:`, 'gmu')) ?? []).length === 0), true)

/* --------------------------------------------- the view switch pictures -- */
ok('the view switch is two pictures with three click targets',
  /className: 'md-view-thumb'/u.test(tabsText)
  && /half\(0, 'workspaceViewSplitLeft'\)/u.test(tabsText)
  && /half\(1, 'workspaceViewSplitRight'\)/u.test(tabsText)
  && /md-view-figure-split/u.test(tabsText), true)
ok('a split half places the document in that pane',
  /pick\(LAYOUT_SPLIT, pane\)/u.test(tabsText)
  && /placeTabActions\(chapter, key, tab, pane\)/u.test(splitText)
  && /placeTabActions\(chapter, key, tab, pane\)/u.test(paneText), true)
ok('the split bar moves the focused tab to the clicked half',
  /const source = chapter\.panes\[chapter\.focus === 1 \? 1 : 0\]/u.test(splitText), true)
ok('the chapter page always enters in the single layout',
  /chapterLayout\(getWorkspace\(\), key\)\.layout === LAYOUT_SPLIT/u.test(navigationText)
  && /type: 'setLayout', chapter: key, layout: LAYOUT_SINGLE/u.test(navigationText), true)
ok('the reader reloads when only the document variant changes',
  /\$\{reader\.bookId\}\|\$\{reader\.code\}\|\$\{reader\.name\}\|\$\{reader\.variant\}\|\$\{reader\.attempt\}/u.test(panelText), true)

/* ------------------------------------------------- blank tab (P1.5b) seams -- */
ok('a blank tab renders the sheet editor instead of a viewer',
  /tab\.kind === 'blank'/u.test(splitText) && /h\(BlankPane, \{/u.test(splitText)
  && /from '\.\.\/blanks\/blanks\.js'/u.test(splitText), true)
ok('the pane menu offers the chapter blank sheet',
  /onBlank: \(\) => props\.onOpenBlank\(props\.index\)/u.test(splitText)
  && /format\('blankNew'\)/u.test(splitText), true)
ok('the split wires the blank tab opener',
  /const openBlank = useCallback\(index => openInPane\(index, \{ kind: 'blank' \}\), \[openInPane\]\)/u.test(splitText)
  && (splitText.match(/onOpenBlank: openBlank/gu) ?? []).length === 2, true)
const retired = ['blankPane', 'closeBlankPane', 'openBlankPane', 'md-blank-pane', 'beginBlankSplit', 'readBlankSplit', 'writeBlankSplit']
ok('the beside-the-PDF blank pane is retired',
  retired.every(name => !readerText.includes(name) && !paneText.includes(name) && !workbenchText.includes(name)),
  retired.filter(name => readerText.includes(name) || paneText.includes(name) || workbenchText.includes(name)))
ok('a blank request opens the split blank tab',
  /blankTabActions\(chapterLayout\(getWorkspace\(\), key\), key\)/u.test(navigationText), true)
ok('the old blank split ratio no longer seeds the split',
  !/readBlankSplit|writeBlankSplit/u.test(prefsText)
  && !/readBlankSplitSeed/u.test(layoutText)
  && /migrateSeededRatio/u.test(layoutText), true)
ok('the blank cards and their CSS are gone',
  !/BlankCards/u.test(splitText)
  && !/md-blank-card|md-blank-grip|--md-blank-pane/u.test(themeText)
  && !/pdfdesk:edit-blank|EDIT_BLANK_EVENT/u.test(eventsText), true)
ok('the single strip hides split-only tabs',
  /const showable = tab => layoutTabTarget\(tab, base\) !== null/u.test(tabsText)
  && /filter\(entry => showable\(entry\.tab\)\)/u.test(tabsText)
  && /showableIndex\(nextPane\.tabs, nextPane\.active, showable\)/u.test(tabsText), true)

/* ------------------------------------ the ＋ menu finishing touches (P1.5b) -- */
// The product group starts folded (boss 22:10): a chapter with many produced
// PDFs made the menu longer than the pane. The menu unmounts when it closes, so
// a fresh open always starts folded again.
let renderToStaticMarkup = null
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the add-menu render check is skipped')
}
if (renderToStaticMarkup !== null) {
  const { createElement } = await import('react')
  const menuHtml = renderToStaticMarkup(createElement(PaneAddMenu, {
    products: [{ name: 'a 笔记.pdf' }, { name: 'b 笔记.pdf' }],
    translation: { exists: true, translating: false },
    onReader() {},
    onBlank() {},
    onProduct() {},
    onTranslated() {},
  }))
  ok('the add menu opens with the product group folded',
    /aria-expanded="false"/u.test(menuHtml) && menuHtml.includes('workspacePaneAddProducts'), menuHtml)
  ok('a folded product group shows no product rows',
    !menuHtml.includes('a 笔记') && !menuHtml.includes('b 笔记'), menuHtml)
  ok('a folded product group keeps its empty text out of the menu',
    !menuHtml.includes('workspacePaneNoProducts'), menuHtml)
  const stripProps = pane => ({
    pane,
    focus: false,
    title: '第一章',
    onActivate() {},
    onClose() {},
    onAdd() {},
    onStartChat() {},
    addOpen: false,
  })
  const pdfStripHtml = renderToStaticMarkup(createElement(PaneTabStrip, stripProps({ tabs: [readerTab], active: 0 })))
  ok('the pane strip renders the start-chat button',
    pdfStripHtml.includes('chatStart') && pdfStripHtml.includes('md-pane-add'), pdfStripHtml.slice(0, 400))
  const chatStripHtml = renderToStaticMarkup(createElement(PaneTabStrip, stripProps({ tabs: [chatTab], active: 0 })))
  ok('a pane already showing the chat drops the start-chat button',
    !chatStripHtml.includes('chatStart'), chatStripHtml.slice(0, 400))
}
ok('the product toggle is the only handler that opens the group',
  /const \[productsOpen, setProductsOpen\] = useState\(false\)/u.test(splitText)
  && /setProductsOpen\(open => !open\)/u.test(splitText)
  && /className: 'md-pane-menu-toggle'/u.test(splitText), true)

// The pane's tab strip closes a tab; the sheet in a pane must not draw a
// second × on its toolbar (boss 22:10).
const blankCallStart = splitText.indexOf('h(BlankPane, {')
const blankCall = blankCallStart < 0 ? '' : splitText.slice(blankCallStart, splitText.indexOf('})', blankCallStart))
ok('a pane blank sheet is handed no close verb', blankCallStart >= 0 && !blankCall.includes('onClose'), blankCall)
const blankPaneStart = blankText.indexOf('function BlankPane(')
const blankPaneText = blankPaneStart < 0 ? '' : blankText.slice(blankPaneStart, blankText.indexOf('function readNoteFont('))
ok('the pane sheet editor draws no rail close button',
  blankPaneStart >= 0 && !blankPaneText.includes('onClose'), blankPaneText.slice(0, 200))
ok('the right-column editor keeps its own rail close button', /md-blank-close/u.test(blankText), true)
ok('the stylesheet styles the product toggle without a new colour literal',
  /\.md-pane-menu-toggle \{/u.test(themeText) && /\.md-pane-menu-caret \{/u.test(themeText)
  && !/\.md-pane-menu-title \{/u.test(themeText), true)

/* ------------------------------------ the pane chrome (P1.5b 收尾，第二轮) -- */
// The focused pane reads as a neutral surface (Edge-like tab) instead of an
// accent-blue block (boss 22:2x), and the pane toolbar follows the right
// column's global hide preference with a visible way back.
ok('the focused tab is a neutral surface, not an accent',
  /\.md-workspace-tab\[data-on='true'\] \{ border-color: var\(--pdf-border, var\(--dsw-alias-border-l2\)\); background: var\(--pdf-bg-sub, var\(--dsw-alias-bg-layer-1\)\); \}/u.test(themeText), true)
ok('the focused pane marks itself with a neutral edge',
  /\.md-split-pane\[data-focus='true'\] \.md-split-tabs \{ box-shadow: inset 0 2px 0 var\(--pdf-border-strong, var\(--dsw-alias-border-l3\)\); \}/u.test(themeText), true)
ok('a pane toolbar follows the right column preference',
  /const hideTools = toolsHidden\b/u.test(sideText), true)
ok('a hidden pane toolbar keeps the ⋯ way back',
  /hideTools[\s\S]{0,900}md-side-handle/u.test(sideText), true)
ok('a pane opens no chapter menu on right-click',
  /onContextMenu: paneMode \? blockSideMenu : openSideMenu/u.test(sideText), true)
ok('the ⋯ menu button belongs to the right column only',
  (sideText.match(/md-side-more/gu) ?? []).length === 1
  && /: h\(KitButton, \{[\s\S]{0,120}md-side-more/u.test(sideText), true)
ok('the pane translation menu offers bilingual',
  /\.\.\.\(paneMode && typeof props\.onBilingual === 'function'/u.test(sideText)
  && /props\.onBilingual\(\)/u.test(sideText), true)
// A pane is narrower than the right column and its toolbar is wide: without
// min-width it takes its content width and spills into the neighbour (boss
// screenshot, 22:5x), which also swallowed the clicks on the overflow.
ok('a pane shrinks instead of spilling into its neighbour',
  /\.md-side \{ position: relative; display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; height: 100%;/u.test(themeText)
  && /\.md-split-doc \{ position: relative; flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; \}/u.test(themeText), true)
ok('a pane toolbar can be hidden from a visible button',
  /\? h\(KitButton, \{\s*\n\s*type: 'button',\s*\n\s*className: 'md-btn md-btn-small md-icon-btn',\s*\n\s*title: format\('sideHideToolbar'\)/u.test(sideText)
  && /onClick: \(\) => toggleTools\(\)/u.test(sideText), true)
ok('a hidden pane toolbar keeps its way back visible',
  /\.md-side\[data-pane='true'\] \.md-side-handle \{ opacity: 1; \}/u.test(themeText)
  && /onClick: event => \(paneMode \? toggleTools\(\) : openSideMenu\(event\)\)/u.test(sideText), true)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`WORKSPACE SPLIT FAILED (${failures})`)
  process.exit(1)
}
console.log('workspace split ok')
