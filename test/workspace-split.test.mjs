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

import { DEFAULT_RATIO, RATIO_MAX, RATIO_MIN, blankTabActions, chatOpenActions, notebookOpenActions, placeTabActions, readerBesideActions, reduceWorkspace } from '../src/client/features/workspace/layout.js'
import { TabAddMenu, showableIndex } from '../src/client/features/workspace/tabs.js'
import {
  PaneAddMenu,
  PaneTabStrip,
  bilingualActions,
  bilingualPaneActions,
  chatProducts,
  exitTargetOf,
  paneStartPage,
  productFiles,
  ratioFromDrag,
  savedExitPageOf,
  leaveTargetOf,
  writeThroughPageOf,
} from '../src/client/features/workspace/split.js'
import { closeDocumentTabActions, documentOpenActions, emptyPaneActions } from '../src/client/features/workspace/layout.js'
import { counterpartHtmlTab } from '../src/client/features/workspace/address-bridge.js'
import { sideMenuProviderOf, sideMenuProviders } from '../src/client/shared/side-panel.js'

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
const pluginText = source('app/plugin.js')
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
// 片 D: the `＋` menu offers every produced file a pane can show — a produced
// PDF (`note` tab) and the HTML screen product (the `html` tab the artifacts
// panel draws). One row per stem, HTML first, sorted by display name.
// 2026-12-14: a `format:"html"` product has only its `.md` on disk until the
// reader opens it, so the menu now names the screen page that source produces
// (`<stem>.html`) — ranking `.html` > `.md` > `.pdf`, exactly like the chat.
const items = [
  { name: 'b 笔记.pdf', kind: 'pdf' },
  { name: 'a 笔记.pdf', kind: 'pdf' },
  { name: 'a 笔记.pdf', kind: 'pdf' },
  { name: 'b 笔记.md', kind: 'text' },
  { name: 'a 笔记.html', kind: 'html' },
  { name: 'c.png', kind: 'image' },
]
const products = productFiles({ items })
ok('the HTML and the PDF products are both pane documents', products.length === 2, products)
ok('a same-stem HTML wins over its PDF',
  products[0].name === 'a 笔记.html' && products[0].kind === 'html', products)
ok('a Markdown product names the screen page it is rendered from',
  products[1].name === 'b 笔记.html' && products[1].kind === 'html', products)
ok('the add menu sorts by display name',
  products.map(item => item.name).join('|') === 'a 笔记.html|b 笔记.html', products)
ok('duplicate rows collapse', products.filter(item => item.name === 'a 笔记.html').length === 1, products)
ok('a chapter with only PDFs is still one note row',
  (() => {
    const only = productFiles({ items: [{ name: 'only.pdf', kind: 'pdf' }] })
    return only.length === 1 && only[0].name === 'only.pdf' && only[0].kind === 'note'
  })(), productFiles({ items: [{ name: 'only.pdf', kind: 'pdf' }] }))
ok('a chapter with only a Markdown product lists its screen page',
  (() => {
    const only = productFiles({ items: [{ name: 'only.md', kind: 'text' }] })
    return only.length === 1 && only[0].name === 'only.html' && only[0].kind === 'html'
  })(), productFiles({ items: [{ name: 'only.md', kind: 'text' }] }))
ok('a missing listing is an empty menu', productFiles(undefined).length === 0, productFiles(undefined))
ok('a malformed listing is an empty menu', productFiles({ items: [null, 1, {}] }).length === 0, productFiles({ items: [null, 1, {}] }))

/* ------------------------------------------------ chat product targets (S4) -- */
// The chat names the screen product, so one stem is one target: a real HTML
// wins, Markdown without one synthesizes `<stem>.html` (the Host renders it on
// the first request), and only a PDF-only product stays a PDF. The `＋` menu
// has its own list (`productFiles` above); the two stay separate lists.
const chatListing = {
  items: [
    { name: 'a 笔记.md', kind: 'text' },
    { name: 'a 笔记.html', kind: 'html' },
    { name: 'a 笔记.pdf', kind: 'pdf' },
    { name: 'b 笔记.md', kind: 'text' },
    { name: 'b 笔记.pdf', kind: 'pdf' },
    { name: 'c 笔记.pdf', kind: 'pdf' },
    { name: 'c 笔记.pdf', kind: 'pdf' },
    { name: 'd 笔记.markdown', kind: 'text' },
    { name: 'c.png', kind: 'image' },
  ],
}
const chatItems = chatProducts(chatListing)
ok('the chat target lists one product per stem', chatItems.length === 4, chatItems)
ok('a real HTML wins over Markdown and PDF of the same stem',
  chatItems.some(item => item.name === 'a 笔记.html' && item.kind === 'html'), chatItems)
ok('Markdown without HTML synthesizes the generated HTML',
  chatItems.some(item => item.name === 'b 笔记.html' && item.kind === 'html'), chatItems)
ok('a PDF-only product stays a PDF note',
  chatItems.some(item => item.name === 'c 笔记.pdf' && item.kind === 'note'), chatItems)
ok('.markdown synthesizes the same stem name',
  chatItems.some(item => item.name === 'd 笔记.html' && item.kind === 'html'), chatItems)
const htmlAndPdf = chatProducts({ items: [{ name: 'e.pdf', kind: 'pdf' }, { name: 'e.html', kind: 'html' }] })
ok('an HTML file wins over the same stem\'s PDF',
  htmlAndPdf.length === 1 && htmlAndPdf[0].name === 'e.html' && htmlAndPdf[0].kind === 'html', htmlAndPdf)
ok('chat targets sort by name and drop duplicate rows',
  chatItems.map(item => item.name).join('|') === 'a 笔记.html|b 笔记.html|c 笔记.pdf|d 笔记.html', chatItems)
ok('a missing chat listing is empty', chatProducts(undefined).length === 0, chatProducts(undefined))
ok('a malformed chat listing is empty',
  chatProducts({ items: [null, 1, {}, 'x', { name: '' }, { name: '.md' }, { name: 'c.png' }] }).length === 0,
  chatProducts({ items: [null, 1, {}, 'x', { name: '' }, { name: '.md' }, { name: 'c.png' }] }))
// 片 D: the `＋` menu's list is folded by the same stem rule as the chat's, but
// it offers the real files (no synthesized HTML) and always names the tab kind.
ok('the pane menu folds the same stems as the chat, HTML first',
  productFiles(chatListing).map(item => item.name).join('|') === 'a 笔记.html|b 笔记.html|c 笔记.pdf|d 笔记.html',
  productFiles(chatListing))
ok('the pane menu names the tab kind of every row',
  productFiles(chatListing).map(item => item.kind).join('|') === 'html|html|note|html',
  productFiles(chatListing))

/* -------------------------------- a picked product opens its own tab kind -- */
// 片 D: the row names the file and the suffix picks the tab the pane opens —
// the HTML screen product is the same `html` tab the artifacts panel draws,
// everything else is a produced PDF's `note` tab. Both are static pins: the
// verb lives inside SplitWorkspace and needs a DOM to run.
const openProductAt = splitText.indexOf('const openProduct = useCallback(')
const openProductEnd = openProductAt < 0 ? -1 : splitText.indexOf('), [openInPane])', openProductAt)
const openProductText = openProductAt < 0 || openProductEnd < 0 ? '' : splitText.slice(openProductAt, openProductEnd)
ok('opening an HTML product asks for an html tab',
  openProductText !== ''
  && openProductText.includes('/\\.html$/iu.test(name)')
  && openProductText.includes("{ kind: 'html', name }"), openProductText)
ok('opening a produced PDF still asks for a note tab',
  openProductText !== '' && openProductText.includes("{ kind: 'note', name }"), openProductText)
// The row shows the stem, so the menu reads the same whether the product is a
// PDF or the HTML screen product (the group is folded on render, so this is a
// source pin rather than a markup check).
ok('the menu shows the product stem with either extension stripped',
  splitText.includes("item.name.replace(/\\.(?:pdf|html)$/iu, '')"), true)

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
// S2b: an html tab is a split-only surface, exactly like `blank`: the 100%
// reader has no document to hand back for it.
ok('an html tab has no reader target on exit',
  exitTargetOf(chapterOf(0, [{ kind: 'html', name: 'a 笔记.html' }], []), chapterBase, pageOf) === null,
  exitTargetOf(chapterOf(0, [{ kind: 'html', name: 'a 笔记.html' }], []), chapterBase, pageOf))
const htmlExitTab = { kind: 'html', name: '4.1 笔记.html' }
const focusedHtmlExit = exitTargetOf(chapterOf(1, [readerTab], [htmlExitTab]), chapterBase, pageOf)
ok('a focused html tab stops the exit so the single column keeps showing it',
  focusedHtmlExit === null, focusedHtmlExit)
ok('leaving for good still saves the chapter PDF behind an html tab',
  savedExitPageOf(leaveTargetOf(chapterOf(1, [readerTab], [htmlExitTab]), base, () => 33), base) === 33,
  leaveTargetOf(chapterOf(1, [readerTab], [htmlExitTab]), base, () => 33))

/* ------------------------------------------ saving the page before leaving -- */
const leaveTarget = exitTargetOf(chapterOf(0, [readerTab], []), { ...base, fileName: '' }, pageOf)
ok('leaving the split saves this chapter PDF\'s pane page',
  savedExitPageOf(leaveTarget, base) === 33, savedExitPageOf(leaveTarget, base))
ok('a focused chat stays in the main column while leaving-page cleanup still remembers the other pane PDF',
  (() => {
    const byTab = (_, tab) => (tab.kind === 'reader' ? 33 : 1)
    const chapter = chapterOf(0, [{ kind: 'chat', name: 'chat' }], [readerTab])
    const target = exitTargetOf(chapter, { ...base, fileName: '' }, byTab)
    return target === null && savedExitPageOf(leaveTargetOf(chapter, { ...base, fileName: '' }, byTab), base) === 33
  })(), exitTargetOf(chapterOf(0, [{ kind: 'chat', name: 'chat' }], [readerTab]), { ...base, fileName: '' }, (_, tab) => (tab.kind === 'reader' ? 33 : 1)))
ok('a translated chapter tab saves its pane page too',
  savedExitPageOf(exitTargetOf(chapterOf(0, [{ kind: 'translated' }], []), base, () => 11), base) === 11,
  savedExitPageOf(exitTargetOf(chapterOf(0, [{ kind: 'translated' }], []), base, () => 11), base))
ok('a produced PDF never writes the chapter page',
  savedExitPageOf(exitTargetOf(chapterOf(0, [noteTab], []), base, () => 42), base) === 0,
  savedExitPageOf(exitTargetOf(chapterOf(0, [noteTab], []), base, () => 42), base))
ok('another chapter\'s PDF never writes this chapter\'s page',
  savedExitPageOf({ ...base, bookId: 'other-book', code: 'c09', name: '', page: 42 }, base) === 0
  && savedExitPageOf({ ...base, code: 'c09', name: '', page: 42 }, base) === 0,
  savedExitPageOf({ ...base, code: 'c09', name: '', page: 42 }, base))
ok('a missing or non-positive exit page saves nothing',
  savedExitPageOf(null, base) === 0
  && savedExitPageOf({ ...base, name: '', page: 0 }, base) === 0
  && savedExitPageOf({ ...base, name: '', page: 'x' }, base) === 0, true)
// T-20261216-04 follow-up: the same fallback the explicit leave uses is the
// one an automatic save (unmount / chapter switch / hidden page) must use.
const notePageTab = { kind: 'notebook' }
const translatedPageTab = { kind: 'translated' }
ok('the leave fallback saves the other pane\'s chapter PDF when the notebook is focused',
  savedExitPageOf(leaveTargetOf(chapterOf(1, [readerTab], [notePageTab]), base, () => 33), base) === 33,
  leaveTargetOf(chapterOf(1, [readerTab], [notePageTab]), base, () => 33))
ok('the leave fallback saves the other pane\'s chapter PDF when the chat is focused',
  savedExitPageOf(leaveTargetOf(chapterOf(1, [{ kind: 'chat', name: 'chat' }], [readerTab]), base, (index, tab) => (
    tab.kind === 'reader' ? 27 : 1
  )), base) === 27,
  leaveTargetOf(chapterOf(1, [{ kind: 'chat', name: 'chat' }], [readerTab]), base, (index, tab) => (
    tab.kind === 'reader' ? 27 : 1
  )))
ok('the leave fallback keeps an empty split at null',
  leaveTargetOf(chapterOf(0, [], []), base, pageOf) === null, leaveTargetOf(chapterOf(0, [], []), base, pageOf))
ok('the leave fallback never turns a produced PDF into a chapter page',
  savedExitPageOf(leaveTargetOf(chapterOf(1, [readerTab], [noteTab]), base, () => 33), base) === 0,
  leaveTargetOf(chapterOf(1, [readerTab], [noteTab]), base, () => 33))
// A page report may write-through only when the reporting pane is the focused
// one and shows this chapter's own PDF or its translation.
const focusedReader = chapterOf(0, [readerTab], [translatedPageTab])
const foreignReaderTab = { kind: 'reader', bookId: 'other-book', code: 'c09' }
ok('only the focused pane\'s own chapter PDF or translation writes through',
  writeThroughPageOf(focusedReader, 0, readerTab, base)
  && writeThroughPageOf(chapterOf(1, [readerTab], [translatedPageTab]), 1, translatedPageTab, base)
  && !writeThroughPageOf(focusedReader, 1, translatedPageTab, base),
  [writeThroughPageOf(focusedReader, 0, readerTab, base), writeThroughPageOf(focusedReader, 1, translatedPageTab, base)])
ok('a produced PDF, foreign PDF, non-document tab or replaced report never writes through',
  !writeThroughPageOf(chapterOf(0, [noteTab], []), 0, noteTab, base)
  && !writeThroughPageOf(chapterOf(0, [foreignReaderTab], []), 0, foreignReaderTab, base)
  && !writeThroughPageOf(chapterOf(0, [notePageTab], []), 0, notePageTab, base)
  && !writeThroughPageOf(chapterOf(0, [noteTab, readerTab], []), 0, readerTab, base)
  && !writeThroughPageOf(focusedReader, 0, readerTab, { bookId: '', code: 'c04' }), true)
const rememberAt = splitText.indexOf('const rememberPage = useCallback(')
const rememberEnd = rememberAt < 0 ? -1 : splitText.indexOf('}, [])', rememberAt)
const rememberBody = rememberAt < 0 || rememberEnd < 0 ? '' : splitText.slice(rememberAt, rememberEnd)
ok('a focused page report writes through the one existing chapter key',
  rememberBody.includes('writeThroughPageOf(current.chapter, index, tab, current.base)')
  && rememberBody.includes('saveReaderPage(current.base.bookId, current.base.code, value)')
  && rememberBody.indexOf('pages.current.set(') < rememberBody.indexOf('writeThroughPageOf('),
  rememberBody)
ok('the split bar\'s shelf and chapter buttons save before they leave',
  /title: format\('readerShelfHint'\)[\s\S]*?onClick: \(\) => leave\(props\.onShelf\)/u.test(splitText)
  && /title: format\('readerBackHint'\)[\s\S]*?onClick: \(\) => leave\(props\.onBack\)/u.test(splitText)
  && /const leave = useCallback\(after => \{[\s\S]*?saveExitPage\(target\)\s*\n\s*if \(typeof after === 'function'\) after\(\)/u.test(splitText)
  && splitText.includes('if (target === null) {')
  && splitText.includes('exitTargetOf({ ...chapter, focus: otherFocus }, base'), true)
ok('all split exits save through the one guard and never publish a shared page',
  (() => {
    const open = splitText.indexOf('const saveExitPage = useCallback(')
    const end = splitText.indexOf('// The divider is dragged', open)
    const block = splitText.slice(open, end)
    return open >= 0 && end > open
      && block.includes('savedExitPageOf(target, { bookId: props.bookId, code: props.code })')
      && block.includes('saveReaderPage(props.bookId, props.code, page)')
      && (block.match(/saveExitPage\(target\)/gu) ?? []).length === 2
      && !block.includes('setChapterPage')
      && !block.includes('syncView')
  })(), splitText.slice(splitText.indexOf('const saveExitPage = useCallback('), splitText.indexOf('// The divider is dragged')))

/* ------------------------------------------------------------- the viewer -- */
ok('the split mounts the right column viewer', /import \{ SidePdfView, usePaneInfo \} from '\.\.\/reader\/side\.js'/u.test(splitText), splitText.slice(0, 200))
ok('a pane is told its document and its menu key',
  /useTabInfo: usePaneInfo,/u.test(splitText)
  && /menuKey: `\$\{props\.bookId\}:\$\{props\.code\}:pane:\$\{props\.index\}`,/u.test(splitText)
  && /pane: \{/u.test(splitText), splitText.slice(0, 900))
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
  /children: \[masksLayer, annotLayer, editLayer, questionLayer, textSelectLayer\]\.filter\(Boolean\)/u.test(sideText)
  && /overlay: \[sideBounds, masksLayer, annotLayer, editLayer, questionLayer, textSelectLayer\]\.filter\(Boolean\)/u.test(sideText)
  && sideText.includes('const sideNeighbourOverlay = page => {')
  && /overlayFor: sideNeighbourOverlay/u.test(sideText)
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

/* ---------------------- the pane's ⋯ / right-click menu (slice A) -- */
// The right column and a split pane contribute to ONE shared menu. The right
// column stays `book:code`; the workspace names each pane with its own key, so
// two panes on the same chapter are two providers instead of one slot the
// second mount overwrites. The resolver asks the target's key first and falls
// back to the chapter (the right column's old behaviour).
ok('a pane has its own shared menu slot, not the chapter slot',
  /if \(bookId === '' \|\| code === '' \|\| menuKey === ''\) return undefined/u.test(sideText)
  && /sideMenuProviders\.set\(menuKey, provider\)/u.test(sideText)
  && /if \(sideMenuProviders\.get\(menuKey\) === provider\) sideMenuProviders\.delete\(menuKey\)/u.test(sideText)
  && !/if \(paneMode \|\| bookId === '' \|\| code === ''\) return undefined/u.test(sideText), true)
ok('the right column keeps its book:code key',
  /const menuKey = paneMode\s*\n\s*\? \([\s\S]{0,200}?\)\s*\n\s*: `\$\{bookId\}:\$\{code\}`/u.test(sideText), true)
ok('a pane menu target carries its pane key',
  /const value = paneMode\s*\n\s*\? \{ bookId, code, page, key: menuKey \}\s*\n\s*: \{ bookId, code, page \}/u.test(sideText)
  && /menus\.open\(\{ kind: SIDE_MENU_KIND, value \}, point\)/u.test(sideText), true)
ok('a pane opens the shared menu on right-click and on ⋯',
  /onContextMenu: openSideMenu,/u.test(sideText)
  && !sideText.includes('blockSideMenu'), true)
const moreAt = sideText.indexOf("className: 'md-btn md-btn-small md-side-more'")
const moreText = moreAt < 0 ? '' : sideText.slice(Math.max(0, moreAt - 500), moreAt)
ok('the ⋯ tail belongs to both surfaces',
  moreAt >= 0 && !/paneMode\s*\n\s*\? null/u.test(moreText)
  && /onClick: event => openSideMenu\(event\)/u.test(sideText), true)
const handleAt = sideText.indexOf("className: 'md-btn md-btn-small md-side-handle'")
const handleEnd = handleAt < 0 ? -1 : sideText.indexOf("}, '⋯')", handleAt)
const handleText = handleAt < 0 || handleEnd < 0 ? '' : sideText.slice(handleAt, handleEnd)
ok('a hidden toolbar reopens the menu from the ⋯ handle',
  handleText !== ''
  && handleText.includes("'aria-haspopup': 'menu'")
  && /onClick: event => openSideMenu\(event\)/u.test(handleText)
  && !/toggleTools\(\)|md-side-quick/u.test(handleText), handleText.slice(0, 300))
// Boss 2026-12-11: the ⋯ handle only opens the menu, so with the toolbar hidden
// the way back was two presses. A chip beside the handle restores the toolbar
// in one press; the shared menu keeps its own 「显示工具条」 row untouched.
const quickAt = sideText.indexOf("className: 'md-btn md-btn-small md-side-quick'")
const quickEnd = quickAt < 0 ? -1 : sideText.indexOf('}, annotIcon(', quickAt)
const quickText = quickAt < 0 || quickEnd < 0 ? '' : sideText.slice(quickAt, quickEnd)
ok('a hidden toolbar has a one-press way back beside the ⋯ handle',
  quickAt > handleAt && quickEnd > quickAt
  && quickText.includes("title: format('sideShowToolbar')")
  && quickText.includes("'aria-label': format('sideShowToolbar')")
  && /onClick: \(\) => toggleTools\(\)/u.test(quickText)
  && !/openSideMenu|aria-haspopup|disabled:/u.test(quickText)
  && !/sideHideToolbar|md-side-more/u.test(quickText)
  && sideText.slice(quickEnd, quickEnd + 14) === "}, annotIcon('", quickText.slice(0, 300))
ok('the shared menu keeps its own show-toolbar row',
  /id: 'toolbar', label: format\(state\.toolsHidden \? 'sideShowToolbar' : 'sideHideToolbar'\), run: \(\) => toggleTools\(\)/u.test(sideText), true)
ok('a pane menu keeps the preview rows and drops the tab rows',
  /item\.id !== 'sessions' && item\.id !== 'desk'/u.test(sideText)
  && /children\.filter\(child => child\.id !== 'close'\)/u.test(sideText)
  && !/item\.id !== 'enhance'/u.test(sideText)
  && /id: 'enhance',/u.test(sideText)
  && /\[\['off', 'paperEnhanceOff'\]/u.test(sideText)
  // The level a pane's menu sets is the level its own root paints.
  && /'data-enh': enhActive\(sideEnhance\) \? sideEnhance : undefined/u.test(sideText), true)
// The menu contribution is registered once, in the client entry, and resolves
// through the shared helper; a pane never registers a second menu kind.
const pluginResolveAt = pluginText.indexOf('sideMenuProviderOf(target)')
ok('the menu resolver asks the target key before the chapter',
  pluginResolveAt > 0
  && /import \{[^}]*sideMenuProviderOf[^}]*\} from '\.\.\/shared\/side-panel\.js'/u.test(pluginText)
  && /provider === null \? \[\] : provider\(\)/u.test(pluginText)
  && !/sideMenuProviders\.get/u.test(pluginText), pluginText.slice(0, 200))
ok('the 100% reader is not wired to the side menu',
  !/sideMenuProviders|SIDE_MENU_KIND/u.test(readerText), true)
// Runtime: the map the entry forwards to, with two panes on one chapter.
const columnProvider = () => [{ id: 'column' }]
const paneZeroProvider = () => [{ id: 'pane-0' }]
const paneOneProvider = () => [{ id: 'pane-1' }]
sideMenuProviders.set('b:c', columnProvider)
sideMenuProviders.set('b:c:pane:0', paneZeroProvider)
sideMenuProviders.set('b:c:pane:1', paneOneProvider)
const paneTarget = (key, bookId = 'b', code = 'c') => ({ bookId, code, page: 3, key })
ok('a target without a key resolves the right column',
  sideMenuProviderOf({ bookId: 'b', code: 'c', page: 3 }) === columnProvider, sideMenuProviderOf({ bookId: 'b', code: 'c', page: 3 }))
ok('a target with a pane key resolves that pane',
  sideMenuProviderOf(paneTarget('b:c:pane:0')) === paneZeroProvider, sideMenuProviderOf(paneTarget('b:c:pane:0')))
ok('a foreign chapter shown in a pane still resolves by its pane key',
  sideMenuProviderOf(paneTarget('b:c:pane:0', 'x', 'y')) === paneZeroProvider
  && sideMenuProviderOf(paneTarget('b:c:pane:1', 'x', 'y')) === paneOneProvider, true)
ok('two panes on one chapter resolve apart',
  sideMenuProviderOf(paneTarget('b:c:pane:0')) !== sideMenuProviderOf(paneTarget('b:c:pane:1'))
  && sideMenuProviderOf(paneTarget('b:c:pane:1'))()[0].id === 'pane-1'
  && sideMenuProviderOf(paneTarget('b:c:pane:0'))()[0].id === 'pane-0', true)
ok('an unmounted pane key falls back to the chapter provider',
  sideMenuProviderOf(paneTarget('b:c:pane:9')) === columnProvider, sideMenuProviderOf(paneTarget('b:c:pane:9')))
ok('an unknown chapter and a missing target have no provider',
  sideMenuProviderOf({ bookId: 'x', code: 'y' }) === null
  && sideMenuProviderOf(null) === null
  && sideMenuProviderOf(undefined) === null, true)
sideMenuProviders.clear()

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
// S2b: the HTML screen product opens the same way as a produced PDF (beside
// the chapter), and deleting the HTML closes its own tab in either pane.
const htmlTab = { kind: 'html', name: 'a 笔记.html' }
const openedHtml = applyActions(singleChapter, documentOpenActions(singleChapter, KEY, htmlTab))
ok('an html product from a single chapter opens the right pane',
  openedHtml.layout === 'split'
  && openedHtml.panes[1].tabs.some(tab => tab.kind === 'html' && tab.name === 'a 笔记.html')
  && openedHtml.focus === 1, openedHtml)
const withHtmlDeleted = splitRecord([readerTab, htmlTab], [{ kind: 'note', name: 'a 笔记.pdf' }, { kind: 'html', name: 'a 笔记.html' }])
const afterHtmlDelete = applyActions(withHtmlDeleted, closeDocumentTabActions(withHtmlDeleted, KEY, 'a 笔记.html'))
ok('a deleted html product loses its tab in either pane',
  afterHtmlDelete.panes.every(pane => pane.tabs.every(tab => !(tab.kind === 'html' && tab.name === 'a 笔记.html')))
  && afterHtmlDelete.panes[0].tabs.some(tab => tab.kind === 'reader')
  && afterHtmlDelete.panes[1].tabs.some(tab => tab.kind === 'note'), afterHtmlDelete.panes)
ok('deleting an html product leaves the other product tab alone',
  afterHtmlDelete.panes[1].tabs.some(tab => tab.kind === 'note' && tab.name === 'a 笔记.pdf'), afterHtmlDelete.panes)

/* ---------------------------- the reading page beside a product (A) -- */
// 2026-12-13: opening a product from the book drawer placed it in one half but
// left the other half on whatever tab the record held, so the page being read
// could be missing from the screen. The chapter PDF is lit there first.
const notebookTab = { kind: 'notebook' }
const focusRightNotebook = {
  layout: 'split',
  ratio: 0.5,
  focus: 1,
  panes: [{ tabs: [readerTab, notebookTab], active: 1 }, { tabs: [], active: 0 }],
}
const besideRight = readerBesideActions(focusRightNotebook, KEY)
ok('a split chapter asks for the reading page in the other pane',
  besideRight.length === 1 && besideRight[0].type === 'openTab'
  && besideRight[0].pane === 0 && besideRight[0].tab.kind === 'reader', besideRight)
ok('a half already showing the chapter PDF is not asked for again',
  readerBesideActions(splitRecord([readerTab], [], 1), KEY).length === 0,
  readerBesideActions(splitRecord([readerTab], [], 1), KEY))
ok('the single column and a missing record keep their old open path',
  readerBesideActions(singleChapter, KEY).length === 0
  && readerBesideActions(null, KEY).length === 0
  && readerBesideActions(splitLeft, '').length === 0, true)
const besideAndProduct = applyActions(focusRightNotebook, [
  ...readerBesideActions(focusRightNotebook, KEY),
  ...documentOpenActions(focusRightNotebook, KEY, noteTab),
])
ok('the product and the lit chapter PDF end up side by side',
  besideAndProduct.focus === 1
  && besideAndProduct.panes[0].tabs[besideAndProduct.panes[0].active].kind === 'reader'
  && besideAndProduct.panes[1].tabs.some(tab => tab.kind === 'note'), besideAndProduct)
ok('the reading page is never duplicated across the panes',
  besideAndProduct.panes.reduce((count, pane) => count + pane.tabs.filter(tab => tab.kind === 'reader').length, 0) === 1,
  besideAndProduct.panes)
const artifactsPanelText = source('features/artifacts/panel.js')
const openVerbAt = artifactsPanelText.indexOf('const openArtifact = useCallback(')
const openVerbText = openVerbAt < 0 ? '' : artifactsPanelText.slice(openVerbAt)
const firstBeside = openVerbText.indexOf('readerBesideActions(')
const firstPlacement = openVerbText.indexOf('documentOpenActions(')
ok('the open verb lights the other half before the product is placed',
  firstBeside >= 0 && firstPlacement > firstBeside
  && (openVerbText.match(/readerBesideActions\(/gu) ?? []).length === 1, openVerbText.slice(0, 300))

/* ------------------------- the pane `＋` → 笔记 stays in the split (12-17) -- */
// User 2026-12-17 10:2x: "从分栏的+里打开笔记应该就保持在分栏，现在会跳转到主栏".
// The pane's `＋` menu calls `openNotebook(index)` → `notebookOpenActions(chapter,
// key, index)`: the notebook opens in the pane whose menu was used, the PDF in
// the other pane stays, and the chapter record stays `split` (no `setLayout`).
const clickedRight = splitRecord([readerTab], [noteTab], 0)
const rightMenuActions = notebookOpenActions(clickedRight, KEY, 1)
ok('the pane ＋ notes row opens the notebook in the pane that asked, not the main column',
  rightMenuActions.every(action => action.type !== 'setLayout')
  && rightMenuActions.some(action => action.type === 'openTab' && action.pane === 1 && action.tab.kind === 'notebook')
  && rightMenuActions[rightMenuActions.length - 1].type === 'focusPane'
  && rightMenuActions[rightMenuActions.length - 1].pane === 1, rightMenuActions)
const openedRightNotebook = applyActions(clickedRight, rightMenuActions)
ok('the split ＋ notebook keeps the split, its PDF and the other pane',
  openedRightNotebook.layout === 'split'
  && openedRightNotebook.panes[0].tabs.some(tab => tab.kind === 'reader')
  && openedRightNotebook.panes[1].tabs.some(tab => tab.kind === 'note' && tab.name === 'a 笔记.pdf')
  && openedRightNotebook.panes[1].tabs[openedRightNotebook.panes[1].active].kind === 'notebook'
  && openedRightNotebook.focus === 1, openedRightNotebook)
// The menu on pane 1 of a chapter whose notebook sits in pane 0 moves it here
// (one copy per chapter), still without a layout change and without losing the PDF.
const notebookLeft = splitRecord([readerTab, notebookTab], [], 1)
const movedRightNotebook = applyActions(notebookLeft, notebookOpenActions(notebookLeft, KEY, 1))
ok('the ＋ notebook moves the one copy into this pane and keeps the PDF beside it',
  movedRightNotebook.layout === 'split'
  && movedRightNotebook.panes[1].tabs[movedRightNotebook.panes[1].active].kind === 'notebook'
  && movedRightNotebook.panes[0].tabs.some(tab => tab.kind === 'reader')
  && movedRightNotebook.panes[0].tabs.every(tab => tab.kind !== 'notebook'), movedRightNotebook.panes)
// The 100% strip's opener is the other entry: a single chapter still opens the
// split so the notebook has a second half beside the document.
const singleForNotebook = {
  layout: 'single',
  ratio: 0.5,
  focus: 0,
  panes: [{ tabs: [readerTab], active: 0 }, { tabs: [], active: 0 }],
}
ok('the single-column opener still opens the split beside the document',
  notebookOpenActions(singleForNotebook, KEY, 1).some(action => action.type === 'setLayout' && action.layout === 'split'),
  notebookOpenActions(singleForNotebook, KEY, 1))
ok('the split ＋ menu hands the clicked pane index to its opener',
  /onNotebook: \(\) => props\.onOpenNotebook\(props\.index\)/u.test(splitText)
  && /const openNotebook = useCallback\(index => \{[\s\S]{0,160}notebookOpenActions\(chapter, key, index\)/u.test(splitText)
  && !splitText.includes('onOpenNotebookPage')
  && !splitText.includes('openNotebookPage'), true)

/* ------------------------------- an emptied pane falls back (B) -- */
// 2026-12-13: closing a pane's last tab left `tabs: []`, and the split drew
// nothing but the bare `＋` hint there. The chapter PDF is the fallback: the
// store keeps one copy, so the action lights it where it already is (taking the
// focus back to that half) or appends it when the pane held the only one.
const closedRight = splitRecord([readerTab], [noteTab], 1)
const closeRightActions = [{ type: 'closeTab', chapter: KEY, pane: 1, index: 0 }]
const emptiedRight = applyActions(closedRight, closeRightActions)
const rightFallback = emptyPaneActions(emptiedRight, KEY, 1)
ok('a pane that lost its last tab asks for the chapter PDF back',
  rightFallback.length === 1 && rightFallback[0].type === 'openTab'
  && rightFallback[0].pane === 1 && rightFallback[0].tab.kind === 'reader', rightFallback)
const restoredRight = applyActions(emptiedRight, rightFallback)
ok('the reading page takes the focus instead of the empty half',
  restoredRight.focus === 0 && restoredRight.panes[0].tabs[restoredRight.panes[0].active].kind === 'reader',
  restoredRight)
ok('a focused half never stays an empty `＋` hint',
  restoredRight.panes[restoredRight.focus].tabs.length > 0, restoredRight.panes)
const noReaderChapter = splitRecord([], [noteTab], 1)
const emptiedNoReader = applyActions(noReaderChapter, closeRightActions)
const appendedReader = applyActions(emptiedNoReader, emptyPaneActions(emptiedNoReader, KEY, 1))
ok('with no chapter PDF anywhere the emptied pane gets a fresh one',
  appendedReader.panes[1].tabs.some(tab => tab.kind === 'reader') && appendedReader.focus === 1,
  appendedReader.panes)
ok('a pane that still has tabs is left alone',
  emptyPaneActions(closedRight, KEY, 0).length === 0
  && emptyPaneActions(splitRecord([], [], 0), KEY, 0).length === 1, true)
ok('a missing record or a bad pane asks for nothing',
  emptyPaneActions(null, KEY, 0).length === 0
  && emptyPaneActions(closedRight, '', 0).length === 0
  && emptyPaneActions({ panes: [] }, KEY, 1).length === 0, true)
ok('the split falls back after a close instead of leaving the pane empty',
  /const fillEmptyPane = useCallback\(index => \{/u.test(splitText)
  && /emptyPaneActions\(after, key, index\)/u.test(splitText)
  && /fillEmptyPane\(index\)/u.test(splitText), true)
ok('deleting a product also falls back when it emptied its pane',
  /emptyPaneActions\(chapterLayout\(getWorkspace\(\), key\), key, pane\)/u.test(artifactsPanelText), true)

/* ----------------------------------------------------- the blank tab set -- */
const singleRecord = (left, right, focus = 0) => ({
  layout: 'single',
  ratio: 0.5,
  focus,
  panes: [{ tabs: left, active: 0 }, { tabs: right, active: 0 }],
})
const leftBlank = singleRecord([readerTab, { kind: 'blank' }], [noteTab])
const fromLeftBlank = applyActions(leftBlank, blankTabActions(leftBlank, KEY))
ok('the blank entry lights an existing main-pane sheet in place without duplicating or closing it',
  fromLeftBlank.panes[0].tabs.filter(tab => tab.kind === 'blank').length === 1
  && fromLeftBlank.panes[0].tabs[fromLeftBlank.panes[0].active].kind === 'blank'
  && fromLeftBlank.panes[1].tabs.every(tab => tab.kind !== 'blank'), fromLeftBlank.panes)
ok('the blank entry keeps the single main layout focused on its pane',
  fromLeftBlank.focus === 0 && fromLeftBlank.layout === 'single', fromLeftBlank)
const leftNoBlank = singleRecord([readerTab], [noteTab])
const addedLeftBlank = applyActions(leftNoBlank, blankTabActions(leftNoBlank, KEY))
ok('from a plain single page the blank entry appends the sheet to the main pane',
  addedLeftBlank.panes[0].tabs.map(tab => tab.kind).join('|') === 'reader|blank'
  && addedLeftBlank.panes[0].active === 1 && addedLeftBlank.panes[1].tabs.length === 1
  && addedLeftBlank.panes[1].tabs[0].kind === 'note' && addedLeftBlank.layout === 'single', addedLeftBlank)
const blankRight = splitRecord([readerTab], [{ kind: 'blank' }])
const alreadyRightBlank = applyActions(blankRight, blankTabActions(blankRight, KEY))
ok('a split right-pane sheet is reused and brought forward into the single main column',
  alreadyRightBlank.layout === 'single' && alreadyRightBlank.focus === 1
  && alreadyRightBlank.panes[0].tabs.every(tab => tab.kind !== 'blank')
  && alreadyRightBlank.panes[1].tabs.filter(tab => tab.kind === 'blank').length === 1
  && alreadyRightBlank.panes[1].active === 0, alreadyRightBlank)
ok('exiting a split whose focused pane shows a blank sheet or chat keeps that main-column stage instead of a PDF target',
  exitTargetOf(chapterOf(1, [readerTab], [{ kind: 'blank' }]), chapterBase, pageOf) === null
  && exitTargetOf(chapterOf(1, [readerTab], [{ kind: 'chat', name: 'chat' }]), chapterBase, pageOf) === null)
ok('a blank preset without a chapter key is a no-op', blankTabActions(splitRecord([readerTab], []), '').length === 0, true)
ok('a blank preset tolerates a chapter with no panes', blankTabActions({ panes: [] }, KEY).length > 0, blankTabActions({ panes: [] }, KEY))

/* -------------------------------------- the main-column chat entry (12-17) -- */
// User 2026-12-17: chat is a main-column stage like the notebook and HTML
// page, not a split-only right-pane surface. The 聊天 entry opens or lights
// one chat in the focused pane and keeps/returns to the single layout.
const chatTab = { kind: 'chat', name: 'chat' }
const chatEntry = applyActions(singleChapter, chatOpenActions(singleChapter, KEY, readerTab))
ok('the chat entry opens chat in the focused main pane and leaves the PDF behind it',
  chatEntry.panes[0].tabs.map(tab => tab.kind).join('|') === 'reader|chat'
  && chatEntry.panes[0].active === 1 && chatEntry.panes[0].tabs[1].name === 'chat'
  && chatEntry.panes[1].tabs.length === 0, chatEntry.panes)
ok('the chat entry stays in the single main layout with chat lit',
  chatEntry.layout === 'single' && chatEntry.focus === 0, [chatEntry.layout, chatEntry.focus])
const chatEntryActions = chatOpenActions(singleChapter, KEY, readerTab)
ok('the chat entry only opens the chat in the main pane and sets the single layout',
  chatEntryActions.length === 2
  && chatEntryActions[0].type === 'openTab' && chatEntryActions[0].pane === 0 && chatEntryActions[0].tab.kind === 'chat'
  && chatEntryActions[1].type === 'setLayout' && chatEntryActions[1].layout === 'single', chatEntryActions)

// Chat already on the left: the entry lights it where it is and returns to the
// one-column view; leaving it in the left pane avoids moving the same record.
const leftChat = splitRecord([readerTab, chatTab], [noteTab], 0)
const movedChat = applyActions(leftChat, chatOpenActions(leftChat, KEY, readerTab))
ok('a left-pane chat is lit in place in the main column without duplication or moving',
  movedChat.layout === 'single' && movedChat.focus === 0
  && movedChat.panes[0].tabs.filter(tab => tab.kind === 'chat').length === 1
  && movedChat.panes[0].active === 1
  && movedChat.panes[1].tabs.every(tab => tab.kind !== 'chat'), movedChat)

// Chat already on the right: the focused right pane becomes the single main
// column, so the same one copy is lit full-width without moving it.
const rightChat = splitRecord([readerTab], [noteTab, chatTab], 0)
const reusedChat = applyActions(rightChat, chatOpenActions(rightChat, KEY, readerTab))
ok('a right-pane chat is reused as the focused single-column stage, not duplicated',
  reusedChat.layout === 'single' && reusedChat.focus === 1
  && reusedChat.panes[1].tabs.filter(tab => tab.kind === 'chat').length === 1
  && reusedChat.panes[1].tabs[reusedChat.panes[1].active].kind === 'chat'
  && reusedChat.panes[0].tabs.every(tab => tab.kind !== 'chat'), reusedChat)
ok('the chat entry ignores a missing chapter or key',
  chatOpenActions(null, KEY, readerTab).length === 0
  && chatOpenActions(singleChapter, '', readerTab).length === 0, true)
const openChatAt = paneText.indexOf('const openChat = () => {')
const openChatBody = openChatAt < 0 ? '' : paneText.slice(openChatAt, paneText.indexOf('const revealChat', openChatAt))
ok('the main-column toolbar entry hands the layout only the chapter and key, never a split document placement',
  /for \(const action of chatOpenActions\(chapter, key\)\) dispatchWorkspace\(action\)/u.test(openChatBody)
  && !openChatBody.includes('layoutTabOfDocument') && !openChatBody.includes('chatOpenActions(chapter, key, tab)')
  && !openChatBody.includes('LAYOUT_SPLIT') && !openChatBody.includes('placeTabActions'))

/* ------------------------------------ the pane `＋` chat row (P3, 12-11) -- */
// Boss 2026-12-10 12:2x put `开始聊天` on each pane's strip and opened the chat
// in the *other* pane; boss 2026-12-11 10:2x moved the row into the `＋` menu
// and made it open the chat in *this* pane, beside the PDF being read, leaving
// the other pane alone. The store's one-copy rule decides the rest (a chat the
// other pane holds moves here, one already here is focused).
const paneChatEntry = (chapter, index) => placeTabActions(chapter, KEY, chatTab, index)
const leftPaneChat = splitRecord([readerTab], [], 0)
const fromLeftPane = applyActions(leftPaneChat, paneChatEntry(leftPaneChat, 0))
ok('the left pane\'s chat row keeps the chat beside its PDF',
  fromLeftPane.panes[0].tabs.map(tab => tab.kind).join('|') === 'reader|chat'
  && fromLeftPane.panes[0].active === 1
  && fromLeftPane.panes[1].tabs.length === 0
  && fromLeftPane.focus === 0, fromLeftPane.panes)
const rightPaneChat = splitRecord([readerTab], [noteTab], 1)
const fromRightPane = applyActions(rightPaneChat, paneChatEntry(rightPaneChat, 1))
ok('the right pane\'s chat row keeps the chat in the right pane',
  fromRightPane.panes[1].tabs.map(tab => tab.kind).join('|') === 'note|chat'
  && fromRightPane.panes[1].active === 1
  && fromRightPane.panes[0].tabs.length === 1
  && fromRightPane.focus === 1, fromRightPane.panes)
const targetChat = splitRecord([readerTab], [chatTab], 0)
const movedTargetChat = applyActions(targetChat, paneChatEntry(targetChat, 0))
ok('a chat the other pane held moves here, not duplicated',
  movedTargetChat.panes[1].tabs.length === 0
  && movedTargetChat.panes[0].tabs.filter(tab => tab.kind === 'chat').length === 1
  && movedTargetChat.panes[0].active === 1
  && movedTargetChat.focus === 0, movedTargetChat.panes)
const heldChat = splitRecord([readerTab, chatTab], [noteTab], 0)
const hereChat = applyActions(heldChat, paneChatEntry(heldChat, 0))
ok('a chat this pane already holds is focused, not duplicated',
  hereChat.panes[0].tabs.length === 2 && hereChat.panes[0].active === 1
  && hereChat.panes[1].tabs.length === 1, hereChat.panes)

const stripStart = splitText.indexOf('function PaneTabStrip(')
const stripText = stripStart < 0 ? '' : splitText.slice(stripStart, splitText.indexOf('function SplitPane(', stripStart))
ok('a pane strip offers the add button and no separate start-chat button',
  /md-pane-add-wrap/u.test(stripText) && !/chatStart/u.test(stripText)
  && !/h\(KitButton/u.test(stripText), stripText.slice(0, 300))
const startChatAt = splitText.indexOf('const startChat = useCallback(')
// The dep list is not the slice marker: it changes when the verb learns a new
// callback, and a pinned copy used to turn six wiring checks into empty strings.
const startChatEnd = splitText.indexOf('\n      }, [', startChatAt)
const startChatSource = startChatAt < 0 || startChatEnd < 0
  ? ''
  : splitText.slice(startChatAt, startChatEnd)
ok('the split starts the chat in the pane whose menu was used',
  /placeTabActions\(chapter, key, \{ kind: 'chat', name: 'chat' \}, index\)/u.test(startChatSource)
  && !/index === 0 \? 1 : 0/u.test(startChatSource), startChatSource)
ok('both panes wire the start-chat action',
  (splitText.match(/onStartChat: startChat/gu) ?? []).length === 2,
  (splitText.match(/onStartChat: startChat/gu) ?? []).length)
ok('a pane passes its own index to the start-chat action',
  /onStartChat: \(\) => props\.onStartChat\(props\.index\)/u.test(splitText), true)
ok('the 100% New actions are the tab strip add menu, not a top-bar group',
  /h\(TabAddMenu,/u.test(readerText)
  && /format\('chatStart'\)/u.test(tabsText) && /format\('blankNew'\)/u.test(tabsText)
  && !/readerSectionNew/u.test(readerText) && !/SessionGroupMenu/u.test(readerText)
  && !/\bMODES\.map/u.test(readerText), true)
ok('the reader pane hands the 100% chat entry to the reader',
  /onStartChat: openChat/u.test(paneText), true)
ok('both locale tables carry the start-chat key',
  (localeText.match(/^\s{6}chatStart:/gmu) ?? []).length === 2,
  (localeText.match(/^\s{6}chatStart:/gmu) ?? []).length)
ok('the 100% tab strip has no separate chat button (top bar only)',
  !/onOpenChat/u.test(tabsText) && !/onOpenChat/u.test(paneText) && !/chatEntry/u.test(tabsText), true)

/* ----------------------------------- the N6b-3 bridge wiring (12-11) -- */
// The Host pages carry the fixed bridge script; the split is the parent that
// turns a click into "bring the counterpart forward in the other half". The
// pure registry is `test/address-bridge.test.mjs`; here are the seams that
// cannot run without a DOM.
const viewText = source('features/notes/view.js')
const bridgeText = source('features/workspace/address-bridge.js')
const openAddressAt = splitText.indexOf('const openAddress = useCallback(')
const openAddressEnd = splitText.indexOf('\n      }, [', openAddressAt)
const openAddressBody = openAddressAt < 0 || openAddressEnd < 0 ? '' : splitText.slice(openAddressAt, openAddressEnd)
const attachHtmlStart = splitText.indexOf('const attachHtmlFrame = useCallback(')
const attachHtmlEnd = splitText.indexOf('}, [])', attachHtmlStart)
const attachHtmlBody = attachHtmlStart < 0 || attachHtmlEnd < 0 ? '' : splitText.slice(attachHtmlStart, attachHtmlEnd)
ok('the split imports the one address bridge',
  /from '\.\/address-bridge\.js'/u.test(splitText)
  && /registerAddressFrame/u.test(bridgeText) && /requestFrameFocus/u.test(bridgeText)
  && /readOpenAddress/u.test(bridgeText) && /counterpartHtmlTab/u.test(bridgeText), true)
ok('the html tab registers its frame on load and drops it on unmount',
  /ref: attachHtmlFrame,/u.test(splitText) && /onLoad: bindHtmlFrame,/u.test(splitText)
  && /registerAddressFrame\(win, \{ kind: 'html', bookId: props\.bookId, code: props\.code \}\)/u.test(splitText)
  && attachHtmlBody.includes('htmlFrameOff.current()'), attachHtmlBody.slice(0, 400))
ok('the html tab only hears its own frame and only a P4 open message',
  /const address = readOpenAddress\(event, win\)/u.test(splitText)
  && /if \(address === ''\) return/u.test(splitText)
  && !/event\.data\.address/u.test(splitText), true)
ok('a pane hands the open address up with its own index, kind and chapter',
  /props\.onOpenAddress\(props\.index, address, 'html', props\.bookId, props\.code\)/u.test(splitText), true)
ok('a note stage hands its clicks up with the pane index',
  /const noteAddress = useCallback\(\(address, kind, bookId, code\)/u.test(splitText)
  && /props\.onOpenAddress\(props\.index, address, kind, bookId, code\)/u.test(splitText), true)
ok('the pane notebook stage receives the address verb',
  /active: true,\s*\n\s*onOpenAddress: noteAddress,/u.test(splitText), true)
ok('both panes receive the one resolver',
  (splitText.match(/onOpenAddress: openAddress,/gu) ?? []).length === 2,
  (splitText.match(/onOpenAddress: openAddress,/gu) ?? []).length)
ok('the old note counterpart is still the fallback, not the first answer',
  /const target = counterpartHtmlTab\(liveChapter\(\), fromPane\)/u.test(openAddressBody)
  && /dispatchWorkspace\(\{ type: 'openTab', chapter: key, pane: target\.pane, tab: \{ kind: 'html', name: target\.name \} \}\)/u.test(openAddressBody)
  && /requestFrameFocus\('html', props\.bookId, props\.code, address\)/u.test(openAddressBody)
  && /if \(target === null\) return false/u.test(openAddressBody), openAddressBody)
ok('an exercise click still knows how to light the notebook in the other pane',
  /notebookOpenActions\(liveChapter\(\), key, other\)/u.test(openAddressBody)
  && /requestFrameFocus\('note', props\.bookId, props\.code, address\)/u.test(openAddressBody), openAddressBody)
ok('the bridge resolves this chapter through the one source read',
  /readChapterSource\(props\.bookId, props\.code\)/u.test(openAddressBody)
  && /addressPageOf\(source, address\)/u.test(openAddressBody)
  && /openPdfAt\(props\.bookId, props\.code, props\.title, page, fromPane, requestId\)/u.test(openAddressBody),
  openAddressBody.slice(0, 800))
ok('a page from another chapter opens that chapter instead of pretending',
  /messageBook !== props\.bookId \|\| messageCode !== props\.code/u.test(openAddressBody)
  && /openPdfAt\(messageBook, messageCode, title, page, fromPane, requestId\)/u.test(openAddressBody)
  && /readChapterSource\(messageBook, messageCode\)/u.test(openAddressBody), openAddressBody.slice(0, 800))
ok('a cold read announces itself before it awaits',
  /notice\(ADDRESS_LOCATING\)[\s\S]{0,180}readChapterSource/u.test(openAddressBody)
  && /readCachedChapterSource\(props\.bookId, props\.code\)/u.test(openAddressBody), openAddressBody)
ok('an address that cannot be placed is visible and warned',
  /notice\(addressMissingText\(address\)\)/u.test(openAddressBody)
  && /console\.warn\(`\[pdfdesk:address\]/u.test(openAddressBody), openAddressBody)
ok('the address jump never switches the layout',
  !openAddressBody.includes('setLayout'), openAddressBody.slice(0, 400))
ok('the 100% column hands the notebook stage the PDF-page resolver',
  /const openNoteAddress = useCallback\(\(address, kind, bookId, code\) =>/u.test(paneText)
  && /onOpenAddress: openNoteAddress/u.test(paneText), true)
ok('the note stage registers itself as the note page of its chapter',
  /registerAddressFrame\(win, \{ kind: 'note', bookId, code \}\)/u.test(viewText), true)
// N7 (2026-12-13): the page cannot read its own scroll into the parent (opaque
// sandbox origin), so the parent remembers the position it was told and posts it
// back on the next load. The restore goes BEFORE the registration on purpose:
// registration may deliver a pending `focus-address` for a card the reader just
// clicked, and that message must be the later of the two so the explicit jump
// wins over the remembered place.
ok('the produced page is restored before it is registered',
  /restoreScrollPosition\(win, htmlScrollKey\)\s*\n\s*htmlFrameOff\.current = registerAddressFrame\(win, \{ kind: 'html'/u.test(splitText),
  true)
ok('the note page is restored before it is registered',
  /restoreScrollPosition\(win, noteScrollKey\)\s*\n\s*frameOff\.current = registerAddressFrame\(win, \{ kind: 'note'/u.test(viewText),
  true)
ok('each surface keys the position by the page it shows',
  /scrollMemoryKey\('html', props\.bookId, props\.code, tab\.name\)/u.test(splitText)
  && /scrollMemoryKey\('note', bookId, code, view\)/u.test(viewText), true)
ok('the pane remembers what its own page reports',
  /const top = readScrollMessage\(event, win\)/u.test(splitText)
  && /rememberScrollPosition\(htmlScrollKey, top\)/u.test(splitText), true)
ok('the note stage remembers what its own page reports',
  /const top = readScrollMessage\(event, win\)/u.test(viewText)
  && /rememberScrollPosition\(noteScrollKey, top\)/u.test(viewText), true)
// 2026-12-13: a finished selection is a third page report. It never becomes a
// chip on its own — both parents only open a「引用」button, and the click is the
// only path into `addQuoteToChat` (the 答疑 draft). The page kind is not in the
// quote's payload (it is an address plus an optional page), so the parent does
// not try to remember it either.
const splitSelectAt = splitText.indexOf('const picked = readSelectionMessage(event, win)')
const splitSelectBlock = splitSelectAt < 0 ? '' : splitText.slice(splitSelectAt, splitSelectAt + 320)
const splitPickAt = splitText.indexOf('const pickQuote = () => {')
const splitPickEnd = splitPickAt < 0 ? -1 : splitText.indexOf('}, [', splitPickAt)
const splitPickBlock = splitPickAt < 0 || splitPickEnd < splitPickAt ? '' : splitText.slice(splitPickAt, splitPickEnd)
ok('the produced page reports a selection the split only offers to quote',
  /const picked = readSelectionMessage\(event, win\)/u.test(splitText)
  && splitSelectBlock.includes('setQuotePick(picked)')
  && !splitSelectBlock.includes('addQuoteToChat'), splitSelectBlock)
ok('only the quote click writes the chip, into the chapter this pane shows',
  splitPickBlock.includes('addQuoteToChat(props.bookId, props.code, pick)')
  && splitPickBlock.indexOf('setQuotePick(null)') < splitPickBlock.indexOf('addQuoteToChat('),
  splitPickBlock)
ok('the html frame box keeps the frame and anchors the quote button',
  /quotePick === null \? null : h\(QuotePickButton, \{ onPick: pickQuote \}\)/u.test(splitText)
  && /flexDirection: 'column',\s*flex: '1 1 auto',\s*minWidth: 0,\s*minHeight: 0,/u.test(splitText)
  && /ref: attachHtmlFrame,\s*onLoad: bindHtmlFrame,/u.test(splitText), true)
ok('a page selection dies with the tab or chapter it came from',
  /useEffect\(\(\) => \{\s*setQuotePick\(null\)\s*\}, \[htmlScrollKey, props\.bookId, props\.code\]\)/u.test(splitText), true)
ok('the chat pane gets this pane\'s address jump for its quote rows',
  /paneIndex: props\.index,\s*onOpenAddress: props\.onOpenAddress,/u.test(splitText), true)
ok('the note page reports its selection and quotes on the click',
  /const picked = readSelectionMessage\(event, win\)/u.test(viewText)
  && /addQuoteToChat\(bookId, code, pick\)/u.test(viewText)
  && /onQuote: quotePick === null \? undefined : pickQuote/u.test(viewText)
  && /h\(QuotePickButton, \{ onPick: props\.onQuote \}\)/u.test(viewText), true)

ok('the scroll report is read before the click paths, never mixed with them',
  splitText.indexOf('readScrollMessage(event, win)') < splitText.indexOf('readActMessage(event, win)')
  && viewText.indexOf('readScrollMessage(event, win)') < viewText.indexOf('readOpenAddress(event, win)'),
  true)
ok('the note stage re-listens per chapter and refreshes its host state when the gallery, task or page changes',
  /\[bookId, code, noteScrollKey, props\.onOpenAddress\]/u.test(viewText)
  && /\[hostUiKey, page\.html, preview\.html\]/u.test(viewText), true)
// The note -> exercise move end to end at the layout level: the helper names
// the other pane's tab, and the one store action the resolver dispatches lights
// that tab and moves the focus there. An absent counterpart stays a no-op.
const bridgeChapter = splitRecord([{ kind: 'notebook' }], [{ kind: 'html', name: 'ex.html' }], 0)
const bridgeTarget = counterpartHtmlTab(bridgeChapter, 0)
const openedBridgeHtml = bridgeTarget === null
  ? bridgeChapter
  : applyActions(bridgeChapter, [{
    type: 'openTab', chapter: KEY, pane: bridgeTarget.pane, tab: { kind: 'html', name: bridgeTarget.name },
  }])
ok('the note click opens the counterpart html tab and focuses its pane',
  bridgeTarget !== null && bridgeTarget.pane === 1 && bridgeTarget.index === 0
  && openedBridgeHtml.focus === 1 && openedBridgeHtml.panes[1].active === 0, { bridgeTarget, focus: openedBridgeHtml.focus })
ok('no counterpart means no layout change at all',
  counterpartHtmlTab(splitRecord([{ kind: 'notebook' }], [{ kind: 'reader' }], 1), 0) === null, true)

/* ------------------------------------ N2b/N3: the four pane actions (12-13) -- */
// 隐藏/恢复 a note block and opening the counterpart document are the page
// layer's own moves: they never become a chat turn, and the note page is re-read
// through the stage's own fetch entry. The pure gate is `test/act-bridge.test.mjs`.
const paneActAt = paneText.indexOf('const dispatchPaneAct = useCallback(')
// 2026-12-14 (T-111): the pane action list gained the 习题 picker's opener.
// 2026-12-19 (片 B): the branch reads `figureAddon` to route old exercise acts
// into the reserved 课本习题 tab, so the dependency list gained it.
const paneActEnd = paneText.indexOf('}, [artifacts, loadArtifacts, openExercisePicker, showNotice, figureAddon])', paneActAt)
const paneActBody = paneActAt < 0 || paneActEnd < 0 ? '' : paneText.slice(paneActAt, paneActEnd)
const paneListenerAt = paneText.indexOf('const onMessage = event => {')
const paneListenerEnd = paneText.indexOf('window.addEventListener(\'message\', onMessage)', paneListenerAt)
const paneListenerBody = paneListenerAt < 0 || paneListenerEnd < 0 ? '' : paneText.slice(paneListenerAt, paneListenerEnd)
ok('the page layer takes the four pane actions out of the chat path first',
  /BRIDGE_ACT_PANE_ACTIONS\.includes\(action\)/u.test(paneActBody)
  && paneListenerBody.indexOf('if (dispatchPaneAct(payload)) return') > 0
  && paneListenerBody.indexOf('dispatchPaneAct(payload)') < paneListenerBody.indexOf('dispatchHtmlAction(payload)'),
  paneListenerBody.slice(0, 400))
ok('the pane actions are never queued as a chat turn',
  !/queueChatAct|dispatchHtmlAction/u.test(paneActBody), paneActBody.slice(0, 400))
ok('hide/restore write the notebook through its one route, naming the block',
  /request\('POST', 'notebook', \{[\s\S]{0,220}blockId: block,/u.test(paneActBody)
  && /action: action === 'hide-block' \? 'hide' : 'restore',/u.test(paneActBody), paneActBody.slice(0, 800))
ok('a successful write re-reads the note page through the existing entries',
  /forgetNoteHtml\(bookId, code\)/u.test(paneActBody)
  && /setNotePageRevision\(value => value \+ 1\)/u.test(paneActBody), paneActBody.slice(0, 800))
// 片 I (2026-12-14): an example's card renders its 条目 as one group, and the
// group's title line prunes all of them at once. The act carries the whole list
// and the pane posts it in ONE notebook request (`hide-blocks` /
// `restore-blocks`), never once per block — the single write is what stops a
// half-hidden group. Both outcomes re-read the page, so a refused write also puts
// the pressed title line back.
const groupActAt = paneActBody.indexOf("if (action === 'hide-example-group' || action === 'restore-example-group')")
const groupActEnd = groupActAt < 0 ? -1 : paneActBody.indexOf("if (action === 'open-note'", groupActAt)
const groupActBody = groupActAt < 0 || groupActEnd < groupActAt ? '' : paneActBody.slice(groupActAt, groupActEnd)
ok('the example group branch sits between the block verbs and the open verbs',
  paneActBody.indexOf("action === 'hide-block'") < groupActAt
  && groupActAt >= 0 && groupActEnd > groupActAt, { groupActAt, groupActEnd })
ok('an example group is pruned in one notebook write naming the whole list',
  groupActBody.includes("action: action === 'hide-example-group' ? 'hide-blocks' : 'restore-blocks'")
  && /payload\.blocks\.split\(','\)\.filter\(block => block !== ''\)/u.test(groupActBody)
  && /request\('POST', 'notebook', \{[\s\S]{0,200}blockIds,/u.test(groupActBody))
ok('the group write names no address: a group spans several cards',
  /book: bookId,\s*code,\s*blockIds,/u.test(groupActBody)
  && !/address,/u.test(groupActBody) && !/warn\('no address'\)/u.test(groupActBody),
  groupActBody.slice(0, 700))
ok('the group branch warns instead of posting an act with no list',
  groupActBody.includes("warn('no blocks')"), groupActBody.slice(0, 500))
ok('a group write re-reads the note page whatever the outcome',
  /const reread = \(\) => \{\s*forgetNoteHtml\(bookId, code\)\s*setNotePageRevision\(value => value \+ 1\)\s*\}/u.test(groupActBody)
  && /\.then\(\(\) => \{\s*reread\(\)/u.test(groupActBody)
  && /showNotice\(text\)[\s\S]{0,240}reread\(\)/u.test(groupActBody), groupActBody.slice(-700))
ok('the group verbs never queue a chat act',
  !/queueChatAct|revealChatNow|HTML_ACTION_EVENT/u.test(groupActBody))
ok('a failed write is a line plus a log, never a dead click',
  /showNotice\(text\)/u.test(paneActBody) && /console\.warn\(`\[pdfdesk:act\]/u.test(paneActBody))
ok('the note stage remounts on the revision in both surfaces',
  /key: `notebook\|\$\{bookId\}\|\$\{code\}\|\$\{notePageRevision\}`/u.test(paneText)
  && /key: `\$\{props\.index\}\|\$\{layoutTabId\(tab\)\}\|\$\{props\.bookId\}\|\$\{props\.code\}\|\$\{noteRevision\}`/u.test(splitText)
  && /noteRevision: props\.noteRevision,/u.test(splitText)
  && /noteRevision: notePageRevision,/u.test(paneText), true)
// 2026-12-14 (T-104): a notebook write made by the chat pane (加载卡片 / 收入笔记 /
// locate 落点 / 自动写回) is a write the open note page cannot see, so the chat
// reports it up; only the reader owns the revision the note stage remounts on.
ok('a chat-side notebook write re-reads the chapter\'s open note page',
  /const markNoteWritten = useCallback\(\(\) => \{[\s\S]{0,400}forgetNoteHtml\(bookId, code\)[\s\S]{0,200}setNotePageRevision\(value => value \+ 1\)/u.test(paneText)
  && /onNoteWritten: markNoteWritten,/u.test(paneText)
  && (splitText.match(/onNoteWritten: props\.onNoteWritten,/gu) ?? []).length === 3,
  (splitText.match(/onNoteWritten[^,\n]*/gu) ?? []))
ok('open-note lights the notebook where it already is, else in the other half',
  /const openAt = paneHolding\('notebook'\)/u.test(paneActBody)
  && /notebookOpenActions\(live, key, pane\)/u.test(paneActBody)
  && /requestFrameFocus\('note', bookId, code, address\)/u.test(paneActBody))
// N7e (2026-12-13): the note page's per-section 「生成本节」 starts the chapter's
// notes job scoped to that section and lights the notes tab that shows it. The
// start goes through the task store, so the stage picks the run up by itself.
ok('generate-section starts the section job and lights the notes tab that shows it',
  /action === 'generate-section'/u.test(paneActBody)
  && /startNoteTaskFor\(bookId, code, \{ section: address \}\)\.catch/u.test(paneActBody)
  && /if \(typeof showNotice === 'function'\) showNotice\(text\)/u.test(paneActBody)
  && /const openAt = paneHolding\('notebook'\)/u.test(paneActBody)
  && /requestFrameFocus\('note', bookId, code, address\)/u.test(paneActBody)
  && /import \{ startNoteTaskFor \} from '\.\.\/\.\.\/features\/notes\/task-store\.js'/u.test(paneText))
// 2026-12-13: the note page that explains an unusable OCR offers one button
// naming the pages that came back truncated. The pane re-recognises exactly
// those (billed per page), polls the Host's own job, and re-reads the page once
// it settles — that is what turns the explanation into the real skeleton.
ok('re-ocr re-recognises only the named pages and re-reads the note page after',
  /action === 're-ocr'/u.test(paneActBody)
  && /payload\.pages\.split\(','\)\.map\(Number\)/u.test(paneActBody)
  && /onlyPages: pages/u.test(paneActBody) && /force: true/u.test(paneActBody)
  && /action: 'status', book: bookId, code/u.test(paneActBody)
  && /forgetNoteHtml\(bookId, code\)/u.test(paneActBody)
  && /setNotePageRevision\(value => value \+ 1\)/u.test(paneActBody)
  && /poll\(750\)/u.test(paneActBody))
// 2026-12-14: the page cached before the press is dropped at once, so a tab
// switch away and back asks the Host again — the Host renders the button
// disabled while the OCR job runs (no 60 s self-heal to press it again).
ok('re-ocr drops the cached page before starting, so a rebuilt page shows the Host-rendered busy button',
  /if \(pages\.length === 0\) \{[\s\S]{0,900}\n\s*forgetNoteHtml\(bookId, code\)\n[\s\S]{0,200}const refresh = \(\) =>/u.test(paneActBody))
// 2026-12-15: the blocked note page's explicit override records the allowance
// through `chapter-ocr accept` and then re-reads the page, which the Host now
// renders as the chapter skeleton.
ok('allow-ocr records the chapter allowance and re-reads the note page',
  /action === 'allow-ocr'/u.test(paneActBody)
  && /action: 'accept', book: bookId, code/u.test(paneActBody)
  && /forgetNoteHtml\(bookId, code\)/u.test(paneActBody)
  && /setNotePageRevision\(value => value \+ 1\)/u.test(paneActBody))
// 2026-12-14 (片 B): the note page's two answer buttons (按例子证明 / 检验) start
// one short Host answer task and the page is re-read when it settles;
// `answer-again` is the same press on a block that already holds an answer,
// naming that block and which answer it replaces. The answer is written by the
// Host, so the branch never becomes a chat turn, and a 409 `already-answered`
// only re-reads the page the client is showing from before the write.
const answerAt = paneActBody.indexOf("if (action === 'walk' || action === 'check' || action === 'answer-again')")
const answerEnd = paneActBody.indexOf('// `open-exercise`', answerAt)
const answerBody = answerAt < 0 || answerEnd < answerAt ? '' : paneActBody.slice(answerAt, answerEnd)
ok('the answer branch sits after re-ocr and before the open-exercise fallback',
  paneActBody.indexOf("action === 're-ocr'") < answerAt
  && answerAt >= 0 && answerEnd > answerAt, { answerAt, answerEnd })
ok('walk/check/answer-again start the Host answer task at the address',
  answerBody.includes("const answer = action === 'answer-again' ? payload.answer : action")
  && /if \(answer !== 'walk' && answer !== 'check'\)/u.test(answerBody)
  && answerBody.includes("warn('bad answer action')")
  && answerBody.includes("warn('no address')")
  && answerBody.includes("warn('no block id')")
  && /request\('POST', 'note-task', \{[\s\S]{0,220}kind: 'answer',/u.test(answerBody)
  && /action: answer,\s*address,\s*book: bookId,\s*code,/u.test(answerBody)
  && /replace: action === 'answer-again',/u.test(answerBody)
  && /blockId: action === 'answer-again' \? block : undefined,/u.test(answerBody)
  && /\}, 60000\)/u.test(answerBody), answerBody.slice(0, 700))
ok('the answer task is polled every 1.2 s, at most 750 times (the Host\'s 15 minutes)',
  /request\('GET', `note-task\?task=\$\{encodeURIComponent\(taskId\)\}`\)/u.test(answerBody)
  && /\}, 1200\)/u.test(answerBody)
  && /poll\(taskId, 750\)/u.test(answerBody), answerBody.slice(0, 700))
ok('a settled answer and a refused start both re-read the note page',
  /const refresh = \(\) => \{\s*forgetNoteHtml\(bookId, code\)\s*setNotePageRevision\(value => value \+ 1\)\s*\}/u.test(answerBody)
  && /state === 'done'[\s\S]{0,200}refresh\(\)[\s\S]{0,120}requestFrameFocus\('note', bookId, code, address\)/u.test(answerBody)
  && /state === 'failed' \|\| state === 'cancelled'[\s\S]{0,800}refresh\(\)/u.test(answerBody)
  && /state === 'failed' \|\| state === 'cancelled'[\s\S]{0,800}showNotice\(text\)/u.test(answerBody)
  && /failureCode === 'unknown-task'[\s\S]{0,200}refresh\(\)/u.test(answerBody), answerBody.slice(0, 900))
ok('already-answered only re-reads the page, with no line and no log',
  /typeof failure\.code === 'string' && failure\.code === 'already-answered'/u.test(answerBody)
  && (() => {
    const at = answerBody.indexOf('if (answeredAlready(reason)) {')
    const end = at < 0 ? -1 : answerBody.indexOf('return', at)
    const block = at < 0 || end < at ? '' : answerBody.slice(at, end)
    return at >= 0 && block.includes('refresh()') && !block.includes('showNotice') && !block.includes('warn(')
  })(), answerBody.slice(0, 1200))
ok('the answer branch never queues a chat act',
  !/queueChatAct|revealChatNow|HTML_ACTION_EVENT/u.test(answerBody), answerBody.slice(0, 500))
// 2026-12-14 (片 E): the answer task is accepted before it is polled, and the
// Host draws its 「正在生成」 placeholder as soon as it knows one is running. The
// page is therefore re-read *at once* on the POST's success, not only when the
// poll settles — the settle path re-reads again, which is what swaps the
// placeholder for the written answer.
const postThenAt = answerBody.indexOf('}, 60000).then(payload => {')
const postTaskIdAt = postThenAt < 0 ? -1 : answerBody.indexOf('const taskId =', postThenAt)
const postThenBody = postThenAt < 0 || postTaskIdAt < postThenAt ? '' : answerBody.slice(postThenAt, postTaskIdAt)
ok('the answer task re-reads the note page as soon as the Host accepts it',
  /showNotice\(format\(answer === 'walk' \? 'answerWalkRunning' : 'answerCheckRunning'\)\)/u.test(postThenBody)
  && /refresh\(\)/u.test(postThenBody)
  && postThenBody.indexOf('showNotice(') < postThenBody.indexOf('refresh()'), postThenBody)
// 片 E: a quiz block's 提交 arrives as its own message, not as an act. The pane
// writes the chosen options onto that block through the notebook route's
// `answer-quiz` verb (the card address travels in the message beside the block
// id) and re-reads the page; a refusal is a line plus a log, never a dead press.
const quizAt = paneText.indexOf('const submitQuizAnswer = useCallback(')
const quizEnd = quizAt < 0 ? -1 : paneText.indexOf('}, [showNotice])', quizAt)
const quizBody = quizAt < 0 || quizEnd < quizAt ? '' : paneText.slice(quizAt, quizEnd)
ok('the quiz sheet is read before the act, from a registered frame only',
  quizAt >= 0 && /readQuizMessage\(event\)/u.test(paneListenerBody)
  && paneListenerBody.indexOf('readQuizMessage(event)') < paneListenerBody.indexOf('readActMessage(event)')
  && /const quizFrame = bridgeFrameOfSource\(event\.source\)/u.test(paneListenerBody)
  && /submitQuizAnswer\(quizFrame, quiz\)/u.test(paneListenerBody), { quizAt, quizEnd })
ok('a quiz sheet is written to its block through the notebook route',
  /request\('POST', 'notebook', \{[\s\S]{0,200}action: 'answer-quiz',/u.test(quizBody)
  && /book: quizBook,/u.test(quizBody) && /code: quizCode,/u.test(quizBody)
  && /address,/u.test(quizBody) && /blockId: quiz\.block,/u.test(quizBody)
  && /answers: quiz\.answers,/u.test(quizBody), quizBody.slice(0, 700))
ok('a quiz write re-reads the note page, and a refusal is a line plus a log',
  /const reread = \(\) => \{\s*forgetNoteHtml\(quizBook, quizCode\)\s*setNotePageRevision\(value => value \+ 1\)\s*\}/u.test(quizBody)
  && /if \(typeof showNotice === 'function'\) showNotice\(text\)/u.test(quizBody)
  && /console\.warn\(`\[pdfdesk:quiz\]/u.test(quizBody), quizBody.slice(0, 900))
ok('a quiz sheet with no card address is never written to a guessed card',
  quizBody.includes("warn('no address')") && quizBody.indexOf("warn('no address')") < quizBody.indexOf("'answer-quiz'"), quizBody.slice(0, 700))
ok('the quiz gate and its message type come from the bridge module',
  /import \{ BRIDGE_ACT_PANE_ACTIONS, addQuoteToChat, askQuoteFromAct, bridgeFrameOfSource, exerciseTabOf, isBridgeExtensionAct, readActMessage, readQuizMessage, requestFrameFocus \} from '\.\.\/\.\.\/features\/workspace\/address-bridge\.js'/u.test(paneText), true)
ok('open-exercise opens the stem\'s produced page opposite the notes and asks for the address',
  // Canonical note rows resolve to the reserved tab inside exerciseTabOf;
  // legacy/custom stems still resolve to their own old product page.
  /exerciseTabOf\(chatProducts\(entry\), payload\.link\)/u.test(paneActBody)
  && /const notesAt = paneHolding\('notebook'\)/u.test(paneActBody)
  && /placeTabActions\(live, key, tab, target\)/u.test(paneActBody)
  && /requestFrameFocus\('html', bookId, code, address\)/u.test(paneActBody))
ok('the counterpart half is read off the record, not off the focused pane',
  /const paneHolding = kind =>/u.test(paneActBody)
  && /never bubbles to the pane's own pointer/u.test(paneText))
ok('a cold product listing is asked for once instead of guessing a page',
  paneActBody.indexOf('loadArtifacts(bookId, code)') > 0 && /warn\(`no produced page/u.test(paneActBody))
ok('the 100% column warms the chapter product list while the notes are on screen',
  (() => {
    const warmAt = paneText.indexOf("// N2b/N3: the note page's linked exercise cards name their product")
    const warmBody = warmAt < 0 ? '' : paneText.slice(warmAt, warmAt + 1200)
    return /lit\.kind !== 'notebook'/u.test(warmBody) && /loadArtifacts\(bookId, code\)/u.test(warmBody)
  })(), true)
ok('an act from another chapter is logged and dropped',
  /current\.bookId !== bookId \|\| current\.code !== code/u.test(paneActBody)
  && /ignored, this column shows/u.test(paneActBody))
ok('the split pane stops a pane act before the chat path',
  /if \(isBridgePaneAct\(act\.action\) \|\| isBridgeExtensionAct\(act\.action\)\) return/u.test(splitText)
  && splitText.indexOf('isBridgePaneAct(act.action)') < splitText.indexOf('props.onHtmlAction({ ...act'),
  splitText.slice(splitText.indexOf('isBridgePaneAct'), splitText.indexOf('isBridgePaneAct') + 240))

/* ------------------------------------- 2026-12-14 T-111: the 习题 picker -- */
// The exercise circle no longer queues a request: it opens the plugin-side
// picker (reader state) and stops. The panel's submit is the one door to the
// chat, and it runs the frozen order — ensure the page, re-read the note page
// and the products, park the act, reveal the chat.
const pickerAt = paneText.indexOf('const openExercisePicker = useCallback(')
const pickerEnd = pickerAt < 0 ? -1 : paneText.indexOf('const submitExercisePicker = useCallback(', pickerAt)
const pickerOpenBody = pickerAt < 0 || pickerEnd < pickerAt ? '' : paneText.slice(pickerAt, pickerEnd)
const submitAt = pickerEnd
const submitEnd = submitAt < 0 ? -1 : paneText.indexOf('}, [exercisePicker, loadArtifacts, showNotice])', submitAt)
const pickerSubmitBody = submitAt < 0 || submitEnd < submitAt ? '' : paneText.slice(submitAt, submitEnd)
ok('the exercise circle opens the picker instead of queueing a turn',
  // 2026-12-19 (片 B): the branch first lets the chapter page's group-scoped
  // direct-solve act through to the chat door; the old circle still opens the
  // picker and the pane body itself still never queues a turn.
  /if \(action === 'exercise-solve'\) \{[\s\S]{0,600}openExercisePicker\(payload\)[\s\S]{0,60}return true/u.test(paneActBody)
  && !/queueChatAct|dispatchHtmlAction/u.test(paneActBody)
  && /const \[exercisePicker, setExercisePicker\] = useState\(null\)/u.test(paneText))
ok('the chapter page direct-solve act (with exercises + group) is handed to the chat door, not the picker',
  /function isTextbookSolveAct\(payload\)/u.test(paneText)
  && /typeof payload\.exercises === 'string' && payload\.exercises !== ''/u.test(paneText)
  && /typeof payload\.group === 'string' && payload\.group !== ''/u.test(paneText)
  && /if \(isTextbookSolveAct\(payload\)\) return false/u.test(paneActBody)
  && /if \(frame\.kind !== 'note' && !isTextbookSolveAct\(payload\)\) return/u.test(paneListenerBody)
  && paneListenerBody.indexOf('if (dispatchPaneAct(payload)) return') < paneListenerBody.indexOf('isTextbookSolveAct(payload)'),
  paneListenerBody.slice(-700))
ok('the picker is opened by the press\'s own chapter, address and label',
  /bookId: pressBook,\s*code: pressCode,\s*address,\s*label: typeof payload\.text === 'string' \? payload\.text\.trim\(\) : ''/u.test(pickerOpenBody)
  && pickerOpenBody.includes("warn('no address')")
  && pickerOpenBody.includes("warn('no chapter')"))
ok('a cached page\'s old exercise-ask press opens the same panel',
  /if \(payload\.action === 'exercise-ask'\) \{[\s\S]{0,80}if \(openExercisePicker\(payload\)\) return/u.test(paneText)
  && paneText.indexOf("payload.action === 'exercise-ask'") < paneText.indexOf('queueChatAct(payload)'))
ok('the submit writes the page skeleton first, through the frozen ensure body',
  /request\('POST', 'exercise-page', pickerSubmitBody\(pickBook, pickCode, pickAddress\), 60000\)/u.test(pickerSubmitBody)
  && pickerSubmitBody.indexOf("'exercise-page'") < pickerSubmitBody.indexOf('forgetNoteHtml('))
ok('a written skeleton re-reads the note page and the chapter products',
  /forgetNoteHtml\(pickBook, pickCode\)\s*setNotePageRevision\(value => value \+ 1\)/u.test(pickerSubmitBody)
  && /loadArtifacts\(pickBook, pickCode, true\)/u.test(pickerSubmitBody)
  && pickerSubmitBody.indexOf('setNotePageRevision') < pickerSubmitBody.indexOf('loadArtifacts('))
ok('the ensure response stem rides the act and this chapter\'s chat is revealed last',
  /request\('POST', 'exercise-page', pickerSubmitBody\(pickBook, pickCode, pickAddress\), 60000\)\.then\(payload =>/u.test(pickerSubmitBody)
  && /const stem = payload !== null && typeof payload === 'object' && typeof payload\.stem === 'string'\s*\? payload\.stem\s*: ''/u.test(pickerSubmitBody)
  && /const group = payload !== null && typeof payload === 'object'[\s\S]{0,180}\? payload\.group\.addresses\s*: \[\]/u.test(pickerSubmitBody)
  && /queueChatAct\(pickerActBody\(pickBook, pickCode, pickAddress, picker\.label, selected, stem, group\)\)/u.test(pickerSubmitBody)
  && /revealChatNow\.current\(\)/u.test(pickerSubmitBody)
  && pickerSubmitBody.indexOf('queueChatAct(') < pickerSubmitBody.indexOf('revealChatNow.current()'))
ok('a refused ensure is a line plus a log, and the panel stays open',
  /if \(typeof showNotice === 'function'\) showNotice\(text\)/u.test(pickerSubmitBody)
  && /console\.warn\(`\[pdfdesk:exercise-solve\]/u.test(pickerSubmitBody)
  && (() => {
    const catchAt = pickerSubmitBody.indexOf('.catch(reason => {')
    return catchAt > 0 && !pickerSubmitBody.slice(catchAt).includes('setExercisePicker(null)')
  })())
ok('the panel is rendered by the reader and closes through its own verb',
  /h\(ExercisePicker, \{[\s\S]{0,240}onClose: \(\) => setExercisePicker\(null\)/u.test(paneText)
  && /onSubmit: submitExercisePicker/u.test(paneText)
  && /^\s+return h\('div', \{ className: 'md-reader-area', ref: areaRef \}, content, picker, scaffoldPanel, scaffoldReopen\)$/mu.test(paneText))
ok('the picker module is the notes feature\'s own, imported by the pane',
  /import \{ ExercisePicker, pickerActBody, pickerSubmitBody \} from '\.\.\/\.\.\/features\/notes\/exercise-picker\.js'/u.test(paneText))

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
ok('the reader pane mounts the split workspace', /import \{[^}]*\bSplitWorkspace\b/u.test(paneText), paneText.slice(0, 200))
ok('the reader pane picks the layout from the chapter record', /chapter\.layout === LAYOUT_SPLIT/u.test(paneText), true)
ok('entering the split places the open document',
  /const tab = layoutTabOfDocument\(\{ name: reader\.name, variant: reader\.variant \}\)/u.test(paneText)
  && /placeTabActions\(chapter, key, tab, pane\)/u.test(paneText), true)
ok('entering the split no longer closes a beside-the-PDF sheet',
  !/closeBlankPane/u.test(paneText) && !/blankPane/u.test(paneText), true)
ok('leaving the split hands the reader its target', /onExit: exitSplit/u.test(paneText) && /if \(target !== null\) openReader\(target\)/u.test(paneText), true)
ok('the view switch is wired to the layout', /onPick: switchView/u.test(paneText), true)
const switchViewAt = paneText.indexOf('const switchView = (mode, pane) => {')
const switchViewBody = switchViewAt < 0 ? '' : paneText.slice(switchViewAt, paneText.indexOf('const openBilingual', switchViewAt))
ok('switching the visible chat, blank, notebook or HTML stage to split places that visible stage, not the hidden PDF',
  switchViewBody.includes("shownTab.kind === 'notebook' || shownTab.kind === 'chat' || shownTab.kind === 'blank'")
  && switchViewBody.includes("shownTab.kind === 'addon'")
  && /const tab = shownTab !== undefined[\s\S]{0,320}\? shownTab\s*\n\s*: layoutTabOfDocument/u.test(switchViewBody)
  && !/shownTab\.kind === 'html'[\s\S]{0,120}\? \{ kind: 'html', name: shownTab\.name \}/u.test(switchViewBody)
  && /for \(const action of placeTabActions\(chapter, key, tab, pane\)\) dispatchWorkspace\(action\)/u.test(switchViewBody))
ok('the split keeps one instance per tab', /key: `\$\{props\.index\}\|\$\{layoutTabId\(tab\)\}`/u.test(splitText), true)
ok('the split divider writes the ratio on release', /type: 'setRatio', chapter: key, ratio: current\.ratioNow/u.test(splitText), true)
ok('the split loads the chapter products', /props\.loadArtifacts\(props\.bookId, props\.code\)/u.test(splitText), true)
ok('the pane menu offers the translation only when it exists',
  /translated\s*\n\s*\? h\('button'/u.test(splitText)
  && /format\('workspacePaneAddTranslated'\)/u.test(splitText)
  && !/disabled: !translated/u.test(splitText)
  && !/workspacePaneNoTranslation/u.test(splitText), true)
ok('the split asks the Host about the translation', /useTranslationFacts\(props\.bookId, props\.code\)/u.test(splitText) && /refreshTranslationFacts\(props\.bookId, props\.code\)/u.test(splitText), true)
ok('the reader sends bilingual to the split preset', /if \(mode === 'dual'\) \{[\s\S]{0,400}props\.onBilingual\(\)/u.test(readerText), true)
ok('the reader pane computes the preset actions', /bilingualActions\(chapter, key\)/u.test(paneText) && /onBilingual: openBilingual/u.test(paneText), true)
ok('the split global bar keeps the shared controls only', /md-split-bar/u.test(splitText) && /readerShelf/u.test(splitText) && /readerBack/u.test(splitText) && /ViewMenu/u.test(splitText), true)
ok('the split falls back to single below 900px', /SPLIT_MIN_WIDTH = 900/u.test(splitText) && /useTooNarrow/u.test(splitText) && /const showSplit = chapter\.layout === LAYOUT_SPLIT && !tooNarrow/u.test(paneText), true)
ok('the reader area is measured, not assumed', /className: 'md-reader-area', ref: areaRef/u.test(paneText) && themeText.includes('.md-reader-area {'), true)
ok('the stylesheet defines the split chrome', ['.md-workspace-split {', '.md-split-bar {', '.md-workspace-split-body {', '.md-split-pane {', '.md-split-divider {', '.md-pane-empty {']
  .every(selector => themeText.includes(selector)), true)
/* ------------------------------- subbar grouping & chrome icon paths -- */
const subbarOrder = ['readerSectionRead', 'readerSectionTranslate', 'readerSectionSession', 'readerSectionView', 'readerSectionAnnot', 'chatTabLabel']
  .map(key => readerText.indexOf(key))
ok('the reader subbar orders reading → translation → questions → view → marking → chat',
  subbarOrder.every(index => index >= 0)
  && subbarOrder.every((index, position) => position === 0 || index > subbarOrder[position - 1]), subbarOrder)
ok('the reader subbar sections are soft blocks with no order hacks',
  /\.md-reader-section \{ display: flex;[^}]*border-radius: 8px;[^}]*color-mix\(in srgb, var\(--pdf-text/u.test(themeText)
  && /\.md-reader-section::before \{ content: attr\(data-label\); flex: 0 0 auto;/u.test(themeText)
  && /\.md-reader-section \{[^}]*min-height: 40px;/u.test(themeText)
  && !/md-reader-subbar > :has|md-reader-section:nth-child\(4\) \{ order/u.test(themeText), true)
ok('the tool and view icons are a four-line menu and a window',
  readerText.includes("annotIcon('M4 5h16M4 9h16M4 13h16M4 17h16', 16)")
  && tabsText.includes("annotIcon('M3 5h18v14H3zM5 7.5h6v9H5zM13 7.5h6v9h-6z', 17)"), true)
const iconsText = source('features/reader/icons.js')
ok('the icon helper keeps 15px by default and takes a size for the top bar',
  /function annotIcon\(d, size = 15\)/u.test(iconsText)
  && /width: size,/u.test(iconsText) && /height: size,/u.test(iconsText), true)
ok('the subbar has the AI chat entry and no general-session button',
  /format\('chatOpenPanel'\)/u.test(readerText)
  && /onClick: \(\) => props\.onStartChat\(\)/u.test(readerText)
  && !/format\('generalSession'\)/u.test(readerText)
  && !/format\('generalSessionHint'\)/u.test(readerText), true)
ok('the split divider paints a 1px line inside its 8px drag target',
  /\.md-split-divider \{ position: relative;[^}]*background: transparent;/u.test(themeText)
  && /\.md-split-divider::after \{[^}]*width: 1px;[^}]*background: var\(--pdf-hairline/u.test(themeText)
  && /\.md-split-divider:hover::after, \.md-split-divider:focus-visible::after \{ background: var\(--pdf-accent/u.test(themeText), true)
ok('the split workspace does not borrow the book-split dialog classes',
  /className: 'md-workspace-split'/u.test(splitText) && /className: 'md-workspace-split-body'/u.test(splitText)
  && !/className: 'md-split'/u.test(splitText) && !/className: 'md-split-body'/u.test(splitText), true)
ok('the top bar outranks the tab row so the view menu is not covered',
  /\.md-reader-bar \{ z-index: 42; \}/u.test(themeText)
  && /\.md-workspace-tabrow \{[^}]*z-index: 41;/u.test(themeText), true)
// Boss 2026-12-10 23:5x (C2b addendum): the split bar owns the view menu, so it
// must outrank the pane toolbar (.md-side-bar / .md-workspace-tabrow, both 41);
// at 41 the menu was painted under the neighbour's tools and clicks fell
// through to 翻译/撤销/显示. 43 keeps .md-reader-bar's 42 untouched.
ok('the split bar outranks the pane toolbars so its view menu stays on top', (() => {
  const bar = themeText.match(/\.md-split-bar \{[^}]*\}/u)
  const side = themeText.match(/\.md-side-bar \{[^}]*\}/u)
  return bar !== null && side !== null
    && /z-index: 43;/.test(bar[0]) && /z-index: 41;/.test(side[0])
})())
ok('the book-split dialog keeps its own md-split classes and grid',
  /className: 'md-split'/u.test(source('features/split/dialog.js'))
  && /className: 'md-split-body'/u.test(source('features/split/dialog.js'))
  && /\.md-split \{ display: grid; grid-template-columns: minmax\(0, 1fr\) 280px;/u.test(themeText), true)
const paneKeys = ['workspacePaneAdd', 'workspacePaneEmpty', 'workspacePaneAddReader', 'workspacePaneAddProducts', 'workspacePaneNoProducts', 'workspacePaneAddTranslated', 'workspacePaneResizer', 'workspaceViewSplitLeft', 'workspaceViewSplitRight']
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
  /chapterOpenActions\(chapterLayout\(getWorkspace\(\), key\), key, tab\)/u.test(navigationText)
  && /function chapterOpenActions\(chapter, key, tab\) \{[\s\S]{0,600}setLayout', chapter: key, layout: LAYOUT_SINGLE/u.test(layoutText), true)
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
  /const openBlank = useCallback\(index => \{/u.test(splitText)
  && /const owner = chapterOwnerOf\(active\)/u.test(splitText)
  && /kind: 'blank', bookId: owner\.bookId, code: owner\.code/u.test(splitText)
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
ok('the single strip hides split-only tabs, and shows the notebook (B1)',
  /const showable = tab => tab\.kind === 'notebook' \|\| tab\.kind === 'html' \|\| tab\.kind === 'addon' \|\| layoutTabTarget\(tab, base\) !== null/u.test(tabsText)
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
  const menuProps = {
    products: [{ name: 'a 笔记.pdf' }, { name: 'b 笔记.pdf' }],
    chapters: [{ code: 'c03', title: '第三章' }],
    translation: { exists: true, translating: false },
    chatActive: false,
    onReader() {},
    onBlank() {},
    onProduct() {},
    onTranslated() {},
    onChapter() {},
    onStartChat() {},
  }
  const menuHtml = renderToStaticMarkup(createElement(PaneAddMenu, menuProps))
  ok('the add menu opens with the product group folded',
    /aria-expanded="false"/u.test(menuHtml) && menuHtml.includes('workspacePaneAddProducts'), menuHtml)
  ok('a folded product group shows no product rows',
    !menuHtml.includes('a 笔记') && !menuHtml.includes('b 笔记'), menuHtml)
  ok('a folded product group keeps its empty text out of the menu',
    !menuHtml.includes('workspacePaneNoProducts'), menuHtml)
  // 2026-12-16: the current-chapter row folded into 「本书 PDF」. A translation
  // that does not exist is not a grey row: it is no row at all.
  const rowOrder = ['blankNew', 'workspacePaneAddTranslated', 'chatStart',
    'workspacePaneAddChapters', 'workspacePaneAddProducts'].map(key => menuHtml.indexOf(key))
  ok('the add menu lists its rows in the agreed order',
    rowOrder.every((index, at) => index >= 0 && (at === 0 || index > rowOrder[at - 1])), rowOrder)
  const noTranslationHtml = renderToStaticMarkup(createElement(PaneAddMenu, {
    ...menuProps,
    translation: { exists: false, translating: false },
  }))
  ok('a chapter without a translation shows no translation row at all',
    !noTranslationHtml.includes('workspacePaneAddTranslated')
    && !noTranslationHtml.includes('workspacePaneNoTranslation'), noTranslationHtml)
  const chatPaneHtml = renderToStaticMarkup(createElement(PaneAddMenu, { ...menuProps, chatActive: true }))
  ok('a pane already showing the chat drops the start-chat row',
    !chatPaneHtml.includes('chatStart') && chatPaneHtml.includes('workspacePaneAddChapters'), chatPaneHtml.slice(0, 400))
  ok('the foldable groups look like ordinary rows and carry a chevron',
    (menuHtml.match(/md-pane-menu-toggle/gu) ?? []).length === 2
    && (menuHtml.match(/md-pane-menu-caret/gu) ?? []).length === 2
    && menuHtml.includes('&gt;')
    && !menuHtml.includes('▸') && !menuHtml.includes('▾'), menuHtml)
  const stripProps = pane => ({
    pane,
    index: 0,
    focus: false,
    title: '第一章',
    onActivate() {},
    onClose() {},
    onAdd() {},
    addOpen: false,
  })
  const pdfStripHtml = renderToStaticMarkup(createElement(PaneTabStrip, stripProps({ tabs: [readerTab], active: 0 })))
  ok('the pane strip renders the add button only',
    pdfStripHtml.includes('md-pane-add') && !pdfStripHtml.includes('chatStart'), pdfStripHtml.slice(0, 400))
  const chatStripHtml = renderToStaticMarkup(createElement(PaneTabStrip, stripProps({ tabs: [chatTab], active: 0 })))
  ok('a chat tab is just another tab on the strip',
    chatStripHtml.includes('md-workspace-tab') && !chatStripHtml.includes('chatStart'), chatStripHtml.slice(0, 400))
  // The 100% strip's `＋` (boss 19:0x): the top-bar New group moved into it.
  const addHtml = renderToStaticMarkup(createElement(TabAddMenu, { onStartChat() {}, onNewBlank() {} }))
  ok('the 100% add button renders when it has actions',
    addHtml.includes('md-workspace-add-wrap') && addHtml.includes('md-pane-add')
    && addHtml.includes('aria-haspopup="menu"') && addHtml.includes('aria-expanded="false"'), addHtml)
  ok('the 100% add menu stays closed until it is opened',
    !addHtml.includes('chatStart') && !addHtml.includes('blankNew'), addHtml)
  const emptyAddHtml = renderToStaticMarkup(createElement(TabAddMenu, {}))
  ok('the 100% add button disappears when both actions are missing', emptyAddHtml === '', emptyAddHtml)
  const blankOnlyHtml = renderToStaticMarkup(createElement(TabAddMenu, { onNewBlank() {} }))
  ok('one action still keeps the 100% add button', blankOnlyHtml.includes('workspacePaneAdd'), blankOnlyHtml)
  const addStart = tabsText.indexOf('function TabAddMenu(')
  const addText = addStart < 0 ? '' : tabsText.slice(addStart, tabsText.indexOf('function ViewMenu(', addStart))
  ok('the 100% add menu offers the chat and the blank sheet',
    /props\.onStartChat/u.test(addText) && /props\.onNewBlank/u.test(addText)
    && /format\('chatStart'\)/u.test(addText) && /format\('blankNew'\)/u.test(addText), addText.slice(0, 300))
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
ok('the lit tab is a gray block, not a bordered surface',
  /\.md-workspace-tab\[data-on='true'\] \{ background: color-mix\(in srgb, var\(--pdf-text, var\(--dsw-alias-label-primary\)\) 12%, transparent\); color: var\(--pdf-text, var\(--dsw-alias-label-primary\)\); \}/u.test(themeText), true)
ok('the tab grades are three gray mixes of one token',
  /\.md-workspace-tab \{[^}]*background: color-mix\(in srgb, var\(--pdf-text, var\(--dsw-alias-label-primary\)\) 4%, transparent\); \}/u.test(themeText)
  && /\.md-split-tabs\[data-focus='false'\] \.md-workspace-tab\[data-on='true'\] \{ background: color-mix\(in srgb, var\(--pdf-text, var\(--dsw-alias-label-primary\)\) 8%, transparent\); \}/u.test(themeText)
  && !/\.md-workspace-tab \{[^}]*border: 1px solid/u.test(themeText), true)
ok('the tabs are compact rounded blocks without a frame',
  /\.md-workspace-tab \{ position: relative; box-sizing: border-box;[^}]*height: 28px; max-width: 220px; border: 0; border-radius: 6px;/u.test(themeText), true)
ok('the tab text is 13px and the close has no rule line',
  /\.md-workspace-tab-label \{[^}]*font-size: 13px;/u.test(themeText)
  && /\.md-workspace-tab-close \{[^}]*border: 0;[^}]*border-radius: 50%;/u.test(themeText)
  && !/\.md-workspace-tab-close \{[^}]*border-left/u.test(themeText), true)
ok('a faint divider sits only between neighbours, never beside the lit tab',
  /\.md-workspace-tab \+ \.md-workspace-tab::before \{[^}]*width: 1px; background: color-mix\(in srgb, var\(--pdf-text-sub, var\(--dsw-alias-label-secondary\)\) 20%, transparent\);/u.test(themeText)
  && /\.md-workspace-tab\[data-on='true'\]::before,\s*\n\.md-workspace-tab\[data-on='true'\] \+ \.md-workspace-tab::before \{ content: none; \}/u.test(themeText), true)
ok('the tab close stays keyboard-reachable and shows on hover/active/focus',
  /\.md-workspace-tab-close \{[^}]*opacity: 0;/u.test(themeText)
  && /\.md-workspace-tab:hover \.md-workspace-tab-close,\s*\n\.md-workspace-tab\[data-on='true'\] \.md-workspace-tab-close,\s*\n\.md-workspace-tab-close:focus-visible \{ opacity: 1; \}/u.test(themeText)
  && !/\.md-workspace-tab-close \{[^}]*display: none/u.test(themeText), true)
ok('the add button follows the last tab inside the scrolling strip',
  /\.md-workspace-tabrow \{ flex: none; display: flex; align-items: center; gap: 4px; position: relative; z-index: 41; padding: 2px 8px; overflow-x: auto;/u.test(themeText)
  && /\.md-workspace-tabs \{ display: flex; align-items: center; flex: 0 0 auto; gap: 4px; \}/u.test(themeText)
  && !/\.md-workspace-tabs \{[^}]*flex: 1 1 auto/u.test(themeText)
  && /h\('div', \{ className: 'md-workspace-tabrow', ref: tabsRef \},\s*\n\s*props\.tabStrip,\s*\n\s*h\(TabAddMenu,/u.test(readerText), true)
ok('the add menu escapes the scrolling row through the reader portal',
  /createPortal\(h\('div', \{[\s\S]{0,240}md-workspace-add-menu/u.test(tabsText)
  && /closest\('\.md-reader'\)/u.test(tabsText)
  && /\.md-workspace-add-menu \{ z-index: 61; \}/u.test(themeText), true)
ok('the pane add button is quiet, not dashed', (() => {
  const rule = themeText.match(/\.md-pane-add \{[^}]*\}/u)
  return rule !== null && !rule[0].includes('dashed')
    && /\.md-pane-add:hover \{[^}]*background: var\(--pdf-bg-sub/u.test(themeText)
})(), true)
ok('the pane add button follows the last tab instead of a spacer',
  /props\.pane\.tabs\.map\([\s\S]{0,1200}md-pane-add-wrap/u.test(stripText)
  && !/margin-left: auto/u.test(stripText), true)
// T-20261211-01: a pane's tabs are reordered by dragging inside that pane,
// through the same hook and tab block the 100% strip uses.
ok('the pane strip reorders its own tabs through the shared drag hook',
  /const drag = useTabDrag\(\{/u.test(stripText) && /h\(TabItem, \{/u.test(stripText)
  && /onMove: props\.onMove,/u.test(splitText), true)
ok('the dragged tab and its drop line are styled for both strips',
  /\.md-workspace-tab\[data-dragging='true'\]/u.test(themeText)
  && /\.md-workspace-tab\[data-drop='before'\]::after/u.test(themeText), true)
ok('the pane strip uses the same tab block at a smaller budget',
  /\.md-split-tabs \.md-workspace-tab \{ max-width: 180px; \}/u.test(themeText)
  && /\.md-split-tabs \.md-workspace-tab-label \{ max-width: 180px; \}/u.test(themeText)
  && /\.md-split-tabs \{[^}]*padding: 2px 8px;/u.test(themeText), true)
// T-20261211-04: SplitPane never passed `index`, and its `onMove` wrapper also
// re-bound the pane index that PaneTabStrip already supplies. The result was a
// shifted (pane, from, to) call, so the drop indicator moved nothing. Pin the
// whole chain: index prop, the raw callback, and the strip's own binding.
const paneStripCall = splitText.slice(
  splitText.indexOf('h(PaneTabStrip, {'),
  splitText.indexOf('addOpen: props.addOpen', splitText.indexOf('h(PaneTabStrip, {')),
)
ok('a pane strip is told its pane index for the drag callback',
  paneStripCall.includes('index: props.index,')
  && paneStripCall.includes('onMove: props.onMove,')
  && !/onMove: \(from, to\) => props\.onMove/u.test(paneStripCall), paneStripCall.slice(0, 300))
ok('the pane strip hands the drag callback its own index',
  /onMove: move === null \? null : \(from, to\) => move\(props\.index, from, to\)/u.test(stripText)
  && (splitText.match(/onMove: move,/gu) ?? []).length === 2, stripText.slice(0, 300))
ok('the foldable group caret turns down without changing type',
  /\.md-pane-menu \.md-view-row \{ font-size: 13px; \}/u.test(themeText)
  && /\.md-pane-menu-toggle \{[^}]*font-size: 13px;[^}]*color: var\(--pdf-text, var\(--dsw-alias-label-primary\)\);/u.test(themeText)
  && /\.md-pane-menu-toggle\[aria-expanded='true'\] \.md-pane-menu-caret \{ transform: rotate\(90deg\); \}/u.test(themeText), true)
ok('the pane focus is a gray grade, not a line',
  /\.md-split-tabs\[data-focus='false'\] \.md-workspace-tab\[data-on='true'\]/u.test(themeText)
  && !/\.md-split-pane\[data-focus='true'\] \.md-split-tabs \{ box-shadow/u.test(themeText), true)
ok('a pane toolbar follows the right column preference',
  /const hideTools = toolsHidden\b/u.test(sideText), true)
ok('a hidden pane toolbar keeps the ⋯ way back',
  /hideTools[\s\S]{0,900}md-side-handle/u.test(sideText), true)
ok('the right column keeps its ⋯ entry and its chapter provider',
  (sideText.match(/md-side-more/gu) ?? []).length === 1
  && /const menuKey = paneMode[\s\S]{0,200}: `\$\{bookId\}:\$\{code\}`/u.test(sideText)
  && /sideMenuProviderOf\(target\)/u.test(pluginText), true)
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
  /paneMode && !hideTools\s*\n\s*\? h\(KitButton, \{\s*\n\s*type: 'button',\s*\n\s*className: 'md-btn md-btn-small md-side-hide',/u.test(sideText)
  && /'aria-label': format\('sideHideToolbar'\)/u.test(sideText)
  && /onClick: \(\) => toggleTools\(\)/u.test(sideText), true)
ok('a hidden pane toolbar keeps its way back visible',
  /\.md-side\[data-pane='true'\] \.md-side-handle \{ opacity: 1; \}/u.test(themeText)
  && /onClick: event => openSideMenu\(event\)/u.test(sideText)
  && !/paneMode \? toggleTools\(\) : openSideMenu/u.test(sideText), true)
// The two corner chips (U2/U3, 2026-12-12) are one box pair: the same quiet
// chip, the same 32x32 box, 8px apart, with no shadow and no new colour. The
// gap is a fixed schedule (8 + 32 + 8), not a guess at the ⋯ glyph width.
ok('the corner chips are one 32x32 box pair, 8px apart', (() => {
  const quickRule = themeText.match(/\.md-side-quick \{[^}]*\}/u)
  const handleRule = themeText.match(/\.md-side-handle \{[^}]*\}/u)
  return quickRule !== null && handleRule !== null
    && /position: absolute; top: 6px; right: 8px; z-index: 7;/u.test(quickRule[0])
    && /width: 32px; min-width: 32px; height: 32px;/u.test(quickRule[0])
    && /background: color-mix\(in srgb, var\(--pdf-surface, var\(--dsw-alias-bg-layer-2\)\) 90%, transparent\);/u.test(quickRule[0])
    && !/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/iu.test(quickRule[0])
    && !/box-shadow/u.test(quickRule[0])
    && /position: absolute; top: 6px; right: 48px; z-index: 7;/u.test(handleRule[0])
    && /width: 32px; min-width: 32px; height: 32px;/u.test(handleRule[0])
    && !/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/iu.test(handleRule[0])
    && !/box-shadow/u.test(handleRule[0])
    && /\.md-side-quick svg \{ transform: rotate\(180deg\); \}/u.test(themeText)
    && /\.md-side\[data-pane='true'\] \.md-side-quick \{ opacity: 1; \}/u.test(themeText)
    && /\.md-side:hover \.md-side-quick, \.md-side-quick:focus-visible \{ opacity: 1; \}/u.test(themeText)
})(), true)
/* ------------- split-bar rows and group boxes (T-20261210-32) -- */
// The split pane and the right column are one component: the top row folds the
// occasional controls into click-open group boxes, and the marking row keeps
// the marking tools unfolded with the three note entries closing it.
// Boss 2026-12-11 15:2x: 疑问 and 定理 left the row and became boxes too.
// Boss 2026-12-11 16:1x: the note entries left their own row for the marking
// row (the 笔记 label keeps them apart), and the pane's hide action moved out
// of the top row's tail.
// Boss 2026-12-11 17:5x: the notes entries now ride the marking *section*
// itself (a `display: contents` group), so a pane shows one toolbar row instead
// of a 标注 block and a 笔记 block; the hide action sits in the bar's own
// bottom-right corner instead of floating over the preview.
const groupKeys = ['question', 'readerSectionRead', 'readerSectionTranslate', 'undo', 'readerSectionView']
const topRowStart = sideText.indexOf("className: 'md-side-row md-side-row-top'")
const annotRowStart = sideText.indexOf("className: 'md-side-row md-side-row-annot'")
const topRowText = sideText.slice(topRowStart, annotRowStart)
const notesRowStart = sideText.indexOf('const notesRow = chapterDocument')
const notesRowText = sideText.slice(notesRowStart, sideText.indexOf('const groupContent = {', notesRowStart))
const annotRowText = annotRowStart < 0 ? '' : sideText.slice(annotRowStart, sideText.indexOf('// The pointer layer lives beside the scroller', annotRowStart))
const groupOrder = groupKeys.map(key => topRowText.indexOf(`groupBox('${key}')`))
ok('a split bar stacks its top and marking rows, with the notes in the marking row',
  /\.md-side-bar \{ position: relative; z-index: 41; flex: none; display: flex; flex-direction: column; align-items: stretch; gap: 4px; padding: 4px 8px; border-bottom: 1px solid var\(--dsw-alias-border-l3\); \}/u.test(themeText)
  && /\.md-side-row \{ display: flex; align-items: center; flex-wrap: wrap; gap: 4px; min-height: 40px; \}/u.test(themeText)
  && /\.md-side-row-top \{ position: relative; \}/u.test(themeText)
  && (sideText.match(/className: 'md-side-row md-side-row-top'/gu) ?? []).length === 1
  && (sideText.match(/className: 'md-side-row md-side-row-annot'/gu) ?? []).length === 1
  && !sideText.includes('md-side-row-notes')
  && !sideText.includes('md-side-notes-zone'), true)
ok('the top row keeps paging, five boxes and the menu tail; the shared index entry moved to the marking row, with no inline jump',
  topRowText.includes("className: 'md-side-pager'")
  && !topRowText.includes("className: 'md-question-jump'")
  && !topRowText.includes('h(AddressChip,')
  && !topRowText.includes('indexEntry,')
  && annotRowText.includes('indexEntry,')
  && sideText.includes('h(IndexDrawer, {')
  && topRowText.includes("className: 'md-side-gap'")
  && !topRowText.includes("title: format('sideHideToolbar')")
  && topRowText.includes("className: 'md-btn md-btn-small md-side-more'")
  && groupOrder.every((index, position) => index >= 0 && (position === 0 || index > groupOrder[position - 1]))
  && (topRowText.match(/groupBox\('/gu) ?? []).length === 5
  && !topRowText.includes("groupBox('notes')")
  && /'aria-haspopup': 'true',\s*\n\s*'aria-expanded': openGroup === key \? 'true' : 'false'/u.test(sideText)
  && /\.md-side \.md-side-bar \.md-question-jump \{ min-width: 100px; max-width: 140px;/u.test(themeText), groupOrder)
ok('the question box holds the old inline jump', (() => {
  const open = sideText.indexOf('const questionGroup = [')
  const end = sideText.indexOf('const indexEntry = h(IndexDrawer, {')
  const group = sideText.slice(open, end)
  return open >= 0 && end > open
    && group.includes('h(KitSelect,')
    && group.includes("className: 'md-question-jump'")
    && group.includes("format('questionJumpEmpty')")
    && group.includes('questionsRef.current.find')
})(), true)
ok('the index entry replaces the old theorem box and keeps the side/pane jump writers', (() => {
  const open = sideText.indexOf('const indexEntry = h(IndexDrawer, {')
  const end = sideText.indexOf('const chapterDocument =')
  const group = sideText.slice(open, end)
  return open >= 0 && end > open
    && group.includes('h(IndexDrawer, {')
    && group.includes("origin: 'side'")
    && group.includes('goPage(target.page)')
    && group.includes("setChapterPage(bookId, code, 'side', target.page)")
})(), true)
ok('the notes entries ride the marking section, not a block below it', (() => {
  const sectionAt = annotRowText.indexOf("className: 'md-side-section'")
  const sectionText = sectionAt < 0 ? '' : annotRowText.slice(sectionAt)
  return notesRowStart >= 0
    // The group keeps its old class and label, but generates no box of its own.
    && notesRowText.includes("className: 'md-side-section md-side-notes'")
    && notesRowText.includes("'data-label': format('noteGroup')")
    && /style: \{ display: 'contents' \}/u.test(notesRowText)
    // One section on the marking row; the three entries follow the seven tools.
    && sectionAt >= 0
    && (sectionText.match(/className: 'md-side-section'/gu) ?? []).length === 1
    && sectionText.includes('notesRow,')
    && sectionText.indexOf('notesRow,') > sectionText.lastIndexOf("toggleTool('")
    && (sectionText.match(/toggleTool\('/gu) ?? []).length === 7
})(), annotRowText.slice(-400))
ok('the notes group only keeps the safe open entry', (() => {
  return notesRowText.includes('h(NoteViewButton,')
    && notesRowText.includes('review: false')
    && !notesRowText.includes('h(NoteTaskButton,')
    && !notesRowText.includes('h(NotesReviewButton,')
    && !notesRowText.includes('h(NotesReviewPanel,')
    && !notesRowText.includes('activeNotesPanel === \'task\'')
    && !notesRowText.includes('activeNotesPanel === \'review\'')
})(), notesRowText.slice(0, 300))
ok('the split pane has no whole-chapter note generation entry', (() => {
  return !notesRowText.includes('h(NoteTaskButton,')
    && !/startNoteTaskFor|startNoteTask\(/u.test(notesRowText)
})(), notesRowText.slice(0, 600))
ok('the notes group only exists on a chapter document', (() => {
  return /const chapterDocument = paneName === '' && bookId !== '' && code !== ''/u.test(sideText)
    && /const notesRow = chapterDocument\s*\n\s*\? h\('div', \{/u.test(sideText)
})(), true)
ok('the marking row is the notes panels\' full-width relative zone', (() => {
  const rowOpen = sideText.slice(annotRowStart, sideText.indexOf("'data-label': format('readerSectionAnnot')", annotRowStart))
  return annotRowStart >= 0
    && rowOpen.includes("style: { position: 'relative' }")
    && annotRowText.includes('notesRow,')
})(), true)
ok('one notes panel opens at a time and a second press closes it', (() => {
  const open = sideText.indexOf('const toggleNotesPanel = name => {')
  const end = sideText.indexOf('const notesRow =', open)
  const block = sideText.slice(open, end)
  return open >= 0 && end > open
    && /setOpenGroup\(null\)/u.test(block)
    && /current\.owner === notesOwner \? current\.name : null/u.test(block)
    && /=== name \? null : name/u.test(block)
    && /useEffect\(\(\) => \{\s*\n\s*setNotesPanel\(\{ owner: '', name: null \}\)\s*\n\s*\}, \[bookId, code, paneKey\]\)/u.test(sideText)
})(), true)
ok('the reading group turns single, continuous and center into icons', (() => {
  const open = sideText.indexOf('const readGroup = [')
  const next = sideText.indexOf('const translateGroup = [')
  const read = sideText.slice(open, next)
  return open >= 0 && next > open
    && (read.match(/annotIcon\(/gu) ?? []).length === 3
    && read.includes("annotIcon('M6 3h7l5 5v13H6zM13 3v5h5')")
    && read.includes("annotIcon('M5 7h9v13H5zM9 3h9v13')")
    && read.includes("annotIcon('M12 4v16M4 12h16M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8')")
    && /title: format\('readerModeSingle'\)/.test(read)
    && /title: format\('readerModeContinuous'\)/.test(read)
    && /'aria-label': format\('canvasCenter'\)/.test(read)
    && !/mode === 'single' \? format\('readerModeSingle'\)/u.test(sideText)
})(), true)
// Boss 2026-12-11 08:2x: the popover used to be one strip across the whole top
// row. It now opens under the box that was pressed, so the base rule's
// left/right (still in the stylesheet) is only a fallback the inline style
// overrides; the assertions below follow that change.
ok('one popover opens under the pressed box, not across the row', (() => {
  const popover = topRowText.slice(topRowText.indexOf('openGroup === null'))
  return (topRowText.match(/className: 'md-side-popover'/gu) ?? []).length === 1
    && popover.includes("'aria-label': groupLabel(openGroup)")
    && popover.includes("role: 'group'")
    && /groupContent\[openGroup\] \?\? \[\]/u.test(popover)
    && topRowText.indexOf("className: 'md-side-popover'") > topRowText.indexOf("className: 'md-side-gap'")
    && groupKeys.every(key => new RegExp(`^\\s{8}${key}: `, 'mu').test(sideText))
    && /current === key \? null : key/u.test(sideText)
    && /window\.addEventListener\('pointerdown', close\)/u.test(sideText)
    && /event\.key !== 'Escape'/u.test(sideText)
    && /closest\('\.md-side-groupbox'\) !== null\s*\n\s*\|\| event\.target\.closest\('\.md-side-popover'\) !== null/u.test(sideText)
    && /\.md-side \.md-side-bar \.md-side-popover \{ position: absolute; top: calc\(100% \+ 4px\);[^}]*z-index: 44;/u.test(themeText)
    && !/data-group=[^\]]*\] \.md-side-popover/u.test(themeText)
    && /box-shadow: var\(--pdf-shadow, var\(--dsw-elevation-soft\)\);/u.test(themeText)
})(), true)
ok('the popover anchor is measured on the pressed box, against its row', (() => {
  const open = sideText.indexOf('const groupBox = key =>')
  const end = sideText.indexOf('const readGroup = [')
  const box = sideText.slice(open, end)
  return open >= 0 && end > open
    && /event\.currentTarget\.closest\('\.md-side-groupbox'\)/u.test(box)
    && /box\.closest\('\.md-side-row-top'\)/u.test(box)
    && /left: box\.offsetLeft,/u.test(box)
    && /width: box\.offsetWidth,/u.test(box)
    && /rowWidth: row\.clientWidth,/u.test(box)
    && !/window\.innerWidth/u.test(box)
})(), true)
ok('the popover clamps inside the row and follows its content width', (() => {
  const open = sideText.indexOf('function groupPopoverStyle(anchor)')
  const end = sideText.indexOf('function SidePdfView(props)')
  const helper = sideText.slice(open, end)
  return open >= 0 && end > open
    && /Math\.max\(MIN_GROUP_POPOVER_WIDTH, Math\.min\(anchor\.width, rowWidth\)\)/u.test(helper)
    && /Math\.max\(0, Math\.min\(anchor\.left, rowWidth - minWidth\)\)/u.test(helper)
    && /right: 'auto',/u.test(helper)
    && /top: 'calc\(100% \+ 4px\)',/u.test(helper)
    && /width: 'auto',/u.test(helper)
    && /maxWidth: `\$\{Math\.max\(0, rowWidth - left - 4\)\}px`/u.test(helper)
})(), true)
ok('the stylesheet is no longer the popover width source', (() => {
  const popover = topRowText.slice(topRowText.indexOf('openGroup === null'))
  return popover.includes('style: groupPopoverStyle(groupAnchor)')
    && /right: 'auto'/u.test(sideText)
    && /maxWidth: `\$\{/u.test(sideText)
    && /\.md-side-row-top \{ position: relative; \}/u.test(themeText)
})(), true)
ok('the bottom row keeps the seven marking tools unfolded', (() => {
  const open = sideText.indexOf("className: 'md-side-row md-side-row-annot'")
  const next = sideText.indexOf('// The pointer layer lives beside the scroller')
  const annot = sideText.slice(open, next)
  return open >= 0 && next > open
    && annot.includes("className: 'md-side-section'")
    && annot.includes("'data-label': format('readerSectionAnnot')")
    && (annot.match(/toggleTool\('/gu) ?? []).length === 7
    && /\.md-side \.md-side-bar \.md-side-section \{/u.test(themeText)
    && /\.md-side \.md-side-bar \.md-side-section::before \{ content: attr\(data-label\);/u.test(themeText)
})(), true)
ok('the 100% reader keeps its words for the reading modes',
  /\}, format\('readerModeSingle'\)\)/u.test(readerText)
  && /\}, format\('readerModeContinuous'\)\)/u.test(readerText)
  && /\}, format\('canvasCenter'\)\)/u.test(readerText), true)
ok('the pane hide button sits in the toolbar\'s bottom-right corner', (() => {
  const barAt = sideText.indexOf("className: 'md-side-bar'")
  const hideAt = sideText.indexOf("className: 'md-btn md-btn-small md-side-hide'")
  const bodyAt = sideText.indexOf("className: 'md-side-body'")
  return barAt >= 0 && hideAt > barAt && hideAt < bodyAt
    && /style: toolsMotion === null\s*\n\s*\? \{ position: 'relative' \}\s*\n\s*: \{ position: 'absolute', top: 0, left: 0, right: 0 \},/u.test(sideText)
    && /paneMode && !hideTools\s*\n\s*\? h\(KitButton, \{\s*\n\s*type: 'button',\s*\n\s*className: 'md-btn md-btn-small md-side-hide',/u.test(sideText)
    && /style: \{\s*\n\s*position: 'absolute',\s*\n\s*right: '8px',\s*\n\s*bottom: '8px',\s*\n\s*zIndex: 42,/u.test(sideText)
    && /title: format\('sideHideToolbar'\)/u.test(sideText)
    && !topRowText.includes("title: format('sideHideToolbar')")
    && (sideText.match(/disabled: paneReadOnly/gu) ?? []).length === 1
    && (sideText.match(/overlayUnavailable \|\| paneReadOnly/gu) ?? []).length === 2
    && /\.md-side-gap \{ flex: 1 1 auto; \}/u.test(themeText)
})(), [sideText.indexOf("className: 'md-side-bar'"), sideText.indexOf('md-side-hide'), sideText.indexOf("className: 'md-side-body'")])
// 2026-12-17: the pane toolbar's fold/unfold is a short FLIP. The bar and body
// move by transform only; the real layout switches at the two endpoints.
ok('the pane toolbar folds with a 160ms transform-only FLIP', (() => {
  const motionAt = sideText.indexOf('const SIDE_TOOLBAR_MOTION_MS')
  const layoutAt = motionAt < 0 ? -1 : sideText.indexOf('useLayoutEffect(() => {', motionAt)
  const measureAt = layoutAt < 0 ? -1 : sideText.indexOf('bar.getBoundingClientRect().height', layoutAt)
  const animateAt = layoutAt < 0 ? -1 : sideText.indexOf('bar.animate([', layoutAt)
  return /const SIDE_TOOLBAR_MOTION_MS = 160\b/u.test(sideText)
    && /const SIDE_TOOLBAR_EASING = 'cubic-bezier\(\.22, \.61, \.36, 1\)'/u.test(sideText)
    && /const SIDE_STAGE_PAD_DELTA = 24\b/u.test(sideText)
    && /\.md-side\[data-toolbar='hidden'\] \.md-side-body \.md-reader-stage \{ padding-top: 32px; \}/u.test(themeText)
    && /\.md-side-body \.md-reader-stage \{ padding: 8px 10px 16px;/u.test(themeText)
    && motionAt >= 0 && layoutAt > motionAt && measureAt > layoutAt && animateAt > measureAt
    && (sideText.match(/transform: `translate3d\(0, \$\{from\./gu) ?? []).length === 2
    && (sideText.match(/transform: `translate3d\(0, \$\{to\./gu) ?? []).length === 2
    && /Promise\.all\(\[barAnimation\.finished, bodyAnimation\.finished\]\)\.then\(settle, \(\) => \{\}\)/u.test(sideText)
    && /window\.setTimeout\(settle, SIDE_TOOLBAR_MOTION_MS \+ 80\)/u.test(sideText)
    && !/grid-template-rows/u.test(themeText)
})(), true)
ok('the pane toolbar stays mounted while moving and is inert until it lands', (() => {
  const barAt = sideText.indexOf("hideTools && toolsMotion === null ? null : h('div', {")
  const rowAt = barAt < 0 ? -1 : sideText.indexOf("h('div', { className: 'md-side-row md-side-row-top' }", barAt)
  const barBlock = barAt < 0 || rowAt < 0 ? '' : sideText.slice(barAt, rowAt)
  return barAt >= 0 && rowAt > barAt
    && barBlock.includes('ref: sideBarRef')
    && /inert: toolsMotion === null \? undefined : ''/u.test(barBlock)
    && /style: toolsMotion === null\s*\n\s*\? \{ position: 'relative' \}/u.test(barBlock)
    && /: \{ position: 'absolute', top: 0, left: 0, right: 0 \},/u.test(barBlock)
    && /'data-motion': toolsMotion === null \? undefined : toolsMotion/u.test(sideText)
    && /'data-toolbar': hideTools && toolsMotion === null \? 'hidden' : 'shown'/u.test(sideText)
    && (sideText.match(/hideTools && toolsMotion === null/gu) ?? []).length >= 4
})(), true)
ok('the memoized preview menu toggles against the latest toolbar state', (() => {
  return /const toolsHiddenRef = useRef\(toolsHidden\)/u.test(sideText)
    && /const toolsMotionRef = useRef\(toolsMotion\)/u.test(sideText)
    && /if \(toolsMotionRef\.current !== null\) return/u.test(sideText)
    && /const next = !toolsHiddenRef\.current/u.test(sideText)
})(), true)
ok('the goto menu reveal uses the same opening motion without touching the saved preference', (() => {
  const gotoAt = sideText.indexOf("id: 'goto'")
  const gotoEnd = gotoAt < 0 ? -1 : sideText.indexOf("id: 'tools'", gotoAt)
  const goto = gotoAt < 0 || gotoEnd < 0 ? '' : sideText.slice(gotoAt, gotoEnd)
  return goto.includes('setGotoOpen(true)')
    && goto.includes('if (state.toolsHidden)')
    && goto.includes("setToolsMotion('opening')")
    && /if \(prefersReducedMotion\(\)\) setToolsHidden\(false\)/u.test(goto)
    && !/localStorage\.setItem/u.test(goto)
    && /if \(!gotoOpen \|\| toolsMotion !== null\) return[\s\S]{0,500}\}, \[gotoOpen, toolsMotion\]\)/u.test(sideText)
})(), true)
ok('the toolbar fold clips the root only while moving, keeping popovers visible at rest', (() => {
  const start = themeText.indexOf('/* 2026-12-17: the pane toolbar')
  const end = start < 0 ? -1 : themeText.indexOf('.md-side-body { position: relative;', start)
  const motionCss = start < 0 || end < 0 ? '' : themeText.slice(start, end).replace(/\/\*[\s\S]*?\*\//gu, '')
  const toggleAt = sideText.indexOf('const toggleTools = () => {')
  const toggleEnd = toggleAt < 0 ? -1 : sideText.indexOf('// The top toolbar row folds', toggleAt)
  const toggle = toggleAt < 0 || toggleEnd < 0 ? '' : sideText.slice(toggleAt, toggleEnd)
  return motionCss !== ''
    && /\.md-side\[data-motion\] \{ overflow: hidden; \}/u.test(motionCss)
    && /\.md-side\[data-motion\] \.md-side-bar,\s*\n\.md-side\[data-motion\] \.md-side-body \{ pointer-events: none; will-change: transform; \}/u.test(motionCss)
    && !/transition|animation|height|grid-template-rows/u.test(motionCss)
    && toggle.includes('setOpenGroup(null)')
    && toggle.includes("setNotesPanel({ owner: '', name: null })")
    && /\.md-side \.md-side-bar \.md-side-popover \{/u.test(themeText)
    && /\.md-rail-wrap \{ position: absolute; top: var\(--pdf-reader-rail-top, 0px\);/u.test(themeText)
})(), true)
ok('reduced motion commits the toolbar without starting the FLIP', (() => {
  const toggleAt = sideText.indexOf('const toggleTools = () => {')
  const toggleEnd = toggleAt < 0 ? -1 : sideText.indexOf('// The top toolbar row folds', toggleAt)
  const toggle = toggleAt < 0 || toggleEnd < 0 ? '' : sideText.slice(toggleAt, toggleEnd)
  return toggle.includes('if (prefersReducedMotion()) {')
    && /if \(prefersReducedMotion\(\)\) \{\s*\n\s*setToolsHidden\(next\)\s*\n\s*return\s*\n\s*\}/u.test(toggle)
    && toggle.indexOf('prefersReducedMotion()') < toggle.indexOf("setToolsMotion(next ? 'closing' : 'opening')")
    && /function prefersReducedMotion\(\)[\s\S]{0,400}window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)/u.test(sideText)
})(), true)
ok('the pane toolbar FLIP cancels its timer and animations on settle and unmount', (() => {
  return /const cancelMotion = \(\) => \{[\s\S]{0,500}window\.clearTimeout\(motion\.timer\)[\s\S]{0,300}animation\.cancel\(\)/u.test(sideText)
    && /let disposed = false[\s\S]{0,400}if \(disposed\) return/u.test(sideText)
    && /return \(\) => \{\s*\n\s*disposed = true\s*\n\s*cancelMotion\(\)\s*\n\s*\}/u.test(sideText)
    && /motion\.animations\.push\(barAnimation\)[\s\S]{0,400}motion\.animations\.push\(bodyAnimation\)/u.test(sideText)
    && /fill: 'both'/u.test(sideText)
})(), true)
ok('the box titles reuse existing locale keys',
  ['readerSectionRead', 'readerSectionTranslate', 'undo', 'readerSectionView', 'readerSectionAnnot']
    .every(key => (localeText.match(new RegExp(`^\\s{6}${key}:`, 'gmu')) ?? []).length === 2)
  && ['questionGroup', 'addressGroup']
    .every(key => (localeText.match(new RegExp(`^\\s{6}${key}:`, 'gmu')) ?? []).length === 2), true)
ok('the two box titles say 疑问 / 定理 and 笔记 labels the notes group',
  localeText.includes("questionGroup: '疑问'")
  && localeText.includes("addressGroup: '定理'")
  && localeText.includes("noteGroup: '笔记'")
  && notesRowText.includes("format('noteGroup')"), true)

ok('the artifact stage answers only its own exercise export request and forwards a valid canonical section id', (() => {
  const apiText = source('shared/api.js')
  return splitText.includes('const exportArtifactPdf = useCallback')
    && splitText.includes("data.type === 'pdfdesk:artifact-export-pdf'")
    && splitText.includes('event.source === win')
    && splitText.includes("props.name === TEXTBOOK_EXERCISES_TAB")
    && splitText.includes('/^[A-Za-z0-9_][A-Za-z0-9._:-]{0,199}$/u.test(data.section.trim())')
    && splitText.includes('void exportArtifactPdf(win, section)')
    && splitText.includes('downloadArtifactPdf(props.bookId, props.code, props.name, section)')
    && splitText.includes("type: 'pdfdesk:artifact-export-pdf-result'")
    && splitText.includes('win.postMessage(result')
    && apiText.includes('fetch(`${ENDPOINT}artifact-pdf`')
    && apiText.includes("method: 'POST'")
    && apiText.includes('const payload = { book: bookId, code, name }')
    && apiText.includes("if (canonicalSection !== '') payload.section = canonicalSection")
    && apiText.includes('body: JSON.stringify(payload)')
    && apiText.includes('anchor.download = fileName')
   && apiText.includes('URL.revokeObjectURL(url)')
})(), true)

// T-32: a focused pane's accepted page must reach the one workbench reader
// state, and that callback must actually be wired into SplitWorkspace.
const splitSyncAt = panelText.indexOf('const readerSplitPage = useCallback')
const splitSyncEnd = splitSyncAt < 0 ? -1 : panelText.indexOf('}, [])', splitSyncAt)
const splitSyncBody = splitSyncAt < 0 || splitSyncEnd < splitSyncAt
  ? ''
  : panelText.slice(splitSyncAt, splitSyncEnd)
ok('the reader hook syncs original split pages into chapter view and shared position, translated only into reader page',
  /if \(kind === 'reader'\) \{[\s\S]*setChapterPage\(bookId, code, 'reader', next, 'navigate'\)[\s\S]*saveSharedReadingPosition\(bookId, code, next\)/u.test(splitSyncBody)
  && !/if \(kind === 'translated'\) \{[\s\S]*saveSharedReadingPosition/u.test(splitSyncBody)
  && /const variant = kind === 'translated' \? 'translated' : ''/u.test(splitSyncBody)
  && /setReader\(previous => \{/u.test(splitSyncBody),
  splitSyncBody)
const splitCallAt = paneText.indexOf('h(SplitWorkspace, {')
const splitCallEnd = splitCallAt < 0 ? -1 : paneText.indexOf(': h(ReaderView, {', splitCallAt)
const splitCallText = splitCallAt < 0 || splitCallEnd < splitCallAt
  ? ''
  : paneText.slice(splitCallAt, splitCallEnd)
ok('the split-page callback is wired through the hook, paneProps and the SplitWorkspace call',
  splitCallText.includes('onReaderPage: readerSplitPage')
  && (workbenchText.match(/readerSplitPage,/gu) ?? []).length === 2
  && paneText.includes('readerSplitPage,')
  && paneText.includes('onReaderPage: readerSplitPage'), {
    splitCall: splitCallText.includes('onReaderPage: readerSplitPage'),
    workbench: (workbenchText.match(/readerSplitPage,/gu) ?? []).length,
  })

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`WORKSPACE SPLIT FAILED (${failures})`)
  process.exit(1)
}
console.log('workspace split ok')
