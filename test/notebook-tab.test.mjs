/**
 * The notebook as a tab (B1, 2026-12-11):
 *
 *   node test/notebook-tab.test.mjs
 *
 * Boss's pick: the chapter's saved notes page is a **tab**, in the 100% column
 * and in a split pane, and one tab switches 全部 / 节选 inside itself. This test
 * pins the client half of that contract, plain Node only:
 *   1. `notebook` is a version-1 tab kind: no name, one id per chapter, and no
 *      reader target (so it is never opened as a document);
 *   2. `notebookOpenActions` lights the tab in the pane it is given, moves a copy
 *      out of the other pane, and turns a single chapter into the split so the
 *      notebook can sit *beside* the document instead of replacing it;
 *   3. the 100% strip shows it, labels it 笔记 and keeps it lit on a restore; the
 *      document tab may not take the activation back;
 *   4. a split pane draws the stage where the viewer would be, the `＋` menu
 *      offers it, and leaving the split keeps the reader instead of handing back
 *      some other pane's document;
 *   5. the entry opens the tab instead of the floating panel, while the right
 *      column (no tab strip) keeps the panel;
 *   6. the stage is the Host page in the same sandboxed frame, filling its
 *      surface, with the two views and print.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/notebook-tab
 */
import { readFileSync } from 'node:fs'

import {
  WORKSPACE_VERSION,
  layoutTabId,
  layoutTabOfDocument,
  layoutTabTarget,
  notebookOpenActions,
  readLayout,
  reduceWorkspace,
  resetWorkspace,
  validTab,
} from '../src/client/features/workspace/layout.js'
import { WorkspaceTabs, tabLabel } from '../src/client/features/workspace/tabs.js'
import { PaneAddMenu, SplitPane, exitTargetOf } from '../src/client/features/workspace/split.js'
import { NoteViewButton, NoteViewFrame, NoteViewStage, fetchNoteHtml, noteHtmlPath } from '../src/client/features/notes/view.js'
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

/** A fake `window.localStorage` backed by a Map. */
const store = new Map()
const storage = {
  getItem: key => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: key => store.delete(key),
}
globalThis.window = { localStorage: storage }

/** Bind a dictionary so `format()` resolves the labels under test. */
function useDictionary(table) {
  bindLocale({ bind: () => key => (typeof table[key] === 'string' ? table[key] : key) }, 'test')
}

useDictionary(zh)

const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const layoutText = source('features/workspace/layout.js')
const tabsText = source('features/workspace/tabs.js')
const splitText = source('features/workspace/split.js')
const viewText = source('features/notes/view.js')
const viewCode = stripCommentsAndStrings(viewText)
const readerText = source('features/reader/reader.js')
const sideText = source('features/reader/side.js')
const paneText = source('app/panes/reader.js')
const localeText = source('shared/locale.js')

const KEY = 'book|c04'
const base = { bookId: 'book', code: 'c04', title: '第四章', bookTitle: '代数学基础' }
const readerTab = { kind: 'reader' }
const noteTab = { kind: 'note', name: 'a 笔记.pdf' }
const notebookTab = { kind: 'notebook' }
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

/** Seed storage with one chapter and drop the store's memory copy. */
function seedChapter(chapter) {
  store.set('pdfdesk:workspace', JSON.stringify({
    version: WORKSPACE_VERSION,
    defaultRatio: 0.5,
    chapters: { [KEY]: chapter },
  }))
  resetWorkspace()
}

/* ---------------------------------------------------------- 1. the kind -- */

ok('the workspace version stays 1 for the notebook tab', WORKSPACE_VERSION === 1, WORKSPACE_VERSION)
ok('a notebook tab is a valid kind without a name',
  JSON.stringify(validTab({ kind: 'notebook' })) === JSON.stringify({ kind: 'notebook' }),
  validTab({ kind: 'notebook' }))
ok('a notebook tab drops a stray name and owner',
  JSON.stringify(validTab({ kind: 'notebook', name: '4.1', bookId: 'b', code: 'c01' })) === JSON.stringify({ kind: 'notebook' }),
  validTab({ kind: 'notebook', name: '4.1', bookId: 'b', code: 'c01' }))
ok('a notebook tab is one content per chapter',
  layoutTabId(notebookTab) === 'notebook|' && layoutTabId(validTab({ kind: 'notebook', name: 'x' })) === 'notebook|',
  [layoutTabId(notebookTab), layoutTabId(validTab({ kind: 'notebook', name: 'x' }))])
ok('a notebook tab has no reader target',
  layoutTabTarget(notebookTab, base) === null && layoutTabTarget({ kind: 'notebook', name: 'x' }, base) === null,
  layoutTabTarget(notebookTab, base))
ok('an unknown kind is still dropped', validTab({ kind: 'video' }) === null)
ok('the notebook never comes from the reader document',
  layoutTabOfDocument({ name: '' }).kind === 'reader' && layoutTabOfDocument({ name: 'a.pdf' }).kind === 'note',
  layoutTabOfDocument({ name: '' }))

const read = readLayout({
  version: 1,
  defaultRatio: 0.5,
  chapters: {
    [KEY]: {
      layout: 'split',
      ratio: 0.5,
      focus: 1,
      panes: [
        { tabs: [{ kind: 'reader' }], active: 0 },
        { tabs: [{ kind: 'notebook' }, { kind: 'notebook', name: 'stray' }, { kind: 'video' }], active: 0 },
      ],
    },
  },
})
ok('a stored notebook survives the version-1 read',
  JSON.stringify(read.chapters[KEY].panes[1].tabs) === JSON.stringify([{ kind: 'notebook' }]),
  read.chapters[KEY].panes[1].tabs)
ok('a duplicate notebook collapses to one tab', read.chapters[KEY].panes[1].tabs.length === 1, read.chapters[KEY].panes[1].tabs)

/* ------------------------------------------- 2. the store's open actions -- */

const single = chapterOf('single', 0, [readerTab], [noteTab])
const openSingle = notebookOpenActions(single, KEY, 1)
ok('the notebook entry lights the tab in the pane it was given',
  openSingle.slice(0, 2).map(action => action.type).join(',') === 'openTab,focusPane'
  && openSingle[0].pane === 1 && openSingle[0].tab.kind === 'notebook'
  && openSingle[1].pane === 1, openSingle)
ok('a single chapter turns into the split so the notebook has a second half',
  openSingle.map(action => action.type).join(',') === 'openTab,focusPane,setLayout'
  && openSingle[2].layout === 'split', openSingle)
ok('a split chapter never changes its layout for the notebook',
  notebookOpenActions(chapterOf('split', 0, [readerTab], [noteTab]), KEY, 1)
    .every(action => action.type !== 'setLayout'),
  notebookOpenActions(chapterOf('split', 0, [readerTab], [noteTab]), KEY, 1))
const afterSingle = applyActions(single, openSingle)
ok('the 100% column opens the notebook beside the document, never in its place',
  afterSingle.layout === 'split' && afterSingle.focus === 1
  && JSON.stringify(afterSingle.panes[0].tabs) === JSON.stringify([readerTab])
  && JSON.stringify(afterSingle.panes[1].tabs) === JSON.stringify([noteTab, notebookTab])
  && afterSingle.panes[1].active === 1, afterSingle)
ok('the document pane of the 100% column is left alone',
  JSON.stringify(afterSingle.panes[0].tabs) === JSON.stringify([readerTab]), afterSingle.panes[0])
ok('a notebook lights in the focused right pane without moving the focus left',
  (() => {
    const chapter = chapterOf('single', 1, [readerTab], [noteTab])
    const next = applyActions(chapter, notebookOpenActions(chapter, KEY, 1))
    return next.focus === 1 && next.panes[0].tabs.length === 1
      && next.panes[1].tabs.some(tab => tab.kind === 'notebook') && next.panes[1].active === 1
  })(), true)
ok('a notebook the other pane holds moves over instead of being copied',
  (() => {
    const chapter = chapterOf('split', 1, [readerTab], [readerTab, notebookTab], 0, 1)
    const actions = notebookOpenActions(chapter, KEY, 0)
    const next = applyActions(chapter, actions)
    return actions[0].type === 'closeTab' && actions[0].pane === 1 && actions[0].index === 1
      && next.panes[1].tabs.every(tab => tab.kind !== 'notebook')
      && next.panes[0].tabs.filter(tab => tab.kind === 'notebook').length === 1
      && next.panes[0].active === 1 && next.focus === 0 && next.layout === 'split'
  })(), true)
ok('a notebook already lit in the target pane is not duplicated',
  (() => {
    const chapter = chapterOf('split', 0, [readerTab, notebookTab], [noteTab], 1, 0)
    const next = applyActions(chapter, notebookOpenActions(chapter, KEY, 0))
    return JSON.stringify(next) === JSON.stringify(chapter)
  })(), true)
ok('the notebook keeps one copy in the whole chapter',
  (() => {
    const next = applyActions(single, [...notebookOpenActions(single, KEY, 0), ...notebookOpenActions(single, KEY, 0)])
    const count = next.panes.reduce((total, pane) => total + pane.tabs.filter(tab => tab.kind === 'notebook').length, 0)
    return count === 1
  })(), true)
ok('closing the notebook leaves the document tab lit',
  (() => {
    const chapter = chapterOf('single', 0, [readerTab, notebookTab], [], 1, 0)
    const next = applyActions(chapter, [{ type: 'closeTab', chapter: KEY, pane: 0, index: 1 }])
    return JSON.stringify(next.panes[0].tabs) === JSON.stringify([readerTab]) && next.panes[0].active === 0
  })(), true)
ok('a missing chapter or key opens nothing',
  notebookOpenActions(null, KEY, 0).length === 0 && notebookOpenActions(single, '', 0).length === 0
  && notebookOpenActions({ panes: [null] }, KEY, 1).length > 0,
  notebookOpenActions({ panes: [null] }, KEY, 1))

/* --------------------------------------------- 3. leaving the split (B1) -- */

const pageOf = () => 33
ok('leaving the split with the notebook lit keeps the reader, not the other pane',
  exitTargetOf(chapterOf('split', 0, [notebookTab], [noteTab]), base, pageOf) === null,
  exitTargetOf(chapterOf('split', 0, [notebookTab], [noteTab]), base, pageOf))
ok('a notebook beside the document also keeps the reader',
  exitTargetOf(chapterOf('split', 0, [readerTab, notebookTab], [], 1), base, pageOf) === null,
  exitTargetOf(chapterOf('split', 0, [readerTab, notebookTab], [], 1), base, pageOf))
ok('the document tab still hands its page over',
  (() => {
    const target = exitTargetOf(chapterOf('split', 0, [readerTab, notebookTab], [], 0), base, pageOf)
    return target !== null && target.name === '' && target.page === 33
  })(), true)
ok('the other pane\'s notebook does not change the document hand-over',
  (() => {
    const target = exitTargetOf(chapterOf('split', 0, [readerTab], [notebookTab]), base, pageOf)
    return target !== null && target.name === '' && target.bookId === 'book' && target.page === 33
  })(), true)
ok('the exit skips a notebook or html page instead of falling back to the PDF beside it',
  /if \(tab\.kind === 'notebook' \|\| tab\.kind === 'html' \|\| tab\.kind === 'chat' \|\| tab\.kind === 'blank' \|\| tab\.kind === 'addon'\) return null/u.test(splitText), true)

/* -------------------------------------------------------- 4. the label -- */

ok('the notebook tab is named 笔记', tabLabel(notebookTab, '第四章') === zh.noteGroup, tabLabel(notebookTab, '第四章'))
ok('the label comes from the existing notes key', tabsText.includes("if (tab.kind === 'notebook') return format('noteGroup')"), true)

/* --------------------------------------------------- 5. rendered surfaces -- */

let createElement = null
let renderToStaticMarkup = null
try {
  const reactModule = await import('react')
  const serverModule = await import('react-dom/server')
  createElement = reactModule.createElement
  renderToStaticMarkup = serverModule.renderToStaticMarkup
} catch {
  console.log('SKIP  react-dom/server is not installed; the render checks are skipped')
}

if (renderToStaticMarkup !== null) {
  const noop = () => {}
  const strip = () => renderToStaticMarkup(createElement(WorkspaceTabs, {
    bookId: 'book',
    code: 'c04',
    title: '第四章',
    bookTitle: '代数学基础',
    name: '',
    variant: '',
    page: 1,
    onOpen: noop,
    onCloseReader: noop,
    onOpenNotebook: noop,
  }))

  seedChapter(chapterOf('single', 0, [readerTab, notebookTab], [], 1, 0))
  const litStrip = strip()
  ok('the 100% strip shows the notebook tab', litStrip.includes('笔记'), litStrip.slice(0, 500))
  ok('the notebook is the lit tab', /title="笔记"[^>]*aria-selected="true"|aria-selected="true"[^>]*title="笔记"/u.test(litStrip), litStrip.slice(0, 700))
  ok('the chapter document tab is beside it', litStrip.includes('第四章'), litStrip.slice(0, 300))

  seedChapter(chapterOf('split', 0, [readerTab], [notebookTab]))
  const otherPaneStrip = strip()
  ok('a notebook in the other pane stays out of the 100% strip',
    !otherPaneStrip.includes('笔记') && otherPaneStrip.includes('第四章'), otherPaneStrip.slice(0, 400))

  seedChapter(chapterOf('single', 0, [readerTab, { kind: 'html', name: 'screen-only.html' }], [], 1, 0))
  const htmlStrip = strip()
  ok('the 100% strip now shows a produced html tab and lights it (2026-12-16)',
    htmlStrip.includes('screen-only') && /title="screen-only"[^>]*aria-selected="true"|aria-selected="true"[^>]*title="screen-only"/u.test(htmlStrip)
    && htmlStrip.includes('第四章'), htmlStrip.slice(0, 500))

  const paneProps = (tabs, active) => ({
    chapter: chapterOf('split', 0, tabs, [], active, 0),
    index: 0,
    bookId: 'book',
    code: 'c04',
    title: '第四章',
    bookTitle: '代数学基础',
    products: [],
    chatProducts: [],
    chapters: [],
    translation: { exists: false, translating: false },
    openChapters: [],
    productsFor: () => [],
    loadArtifacts: noop,
    chatRequest: null,
    onChatRequest: noop,
    sessionRecords: [],
    onCreateChatSession: noop,
    onCreateChatPrefix: noop,
    aiCatalog: null,
    sessionModel: null,
    sessionModelPinned: false,
    onChooseSessionModel: noop,
    workspaceTarget: null,
    workspaceLabel: '',
    onChooseWorkspace: noop,
    bookChapters: [],
    addOpen: false,
    pageOf: () => 1,
    onPageChange: noop,
    onFocus: noop,
    onActivate: noop,
    onClose: noop,
    onMove: noop,
    onAdd: noop,
    onOpenReader: noop,
    onOpenBlank: noop,
    onOpenProduct: noop,
    onOpenTranslated: noop,
    onOpenChapter: noop,
    onOpenBilingual: noop,
    onOpenNotebook: noop,
    onStartChat: noop,
  })
  const paneHtml = renderToStaticMarkup(createElement(SplitPane, paneProps([readerTab, notebookTab], 1)))
  ok('a split pane draws the notebook stage in the tab', paneHtml.includes('md-note-stage'), paneHtml.slice(0, 400))
  ok('the pane stage starts on the 全部 projection', paneHtml.includes('data-note-view="full"'), paneHtml.slice(0, 500))
  ok('the pane stage offers both views', paneHtml.includes('>全部<') && paneHtml.includes('>节选<'), paneHtml.slice(0, 800))
  ok('the pane draws no artifact iframe for the notebook', !paneHtml.includes('<iframe'), paneHtml.indexOf('<iframe'))
  ok('the pane draws no PDF viewer either', !paneHtml.includes('class="md-side"'), paneHtml.indexOf('md-side'))
  ok('the pane strip names the notebook tab', paneHtml.includes('title="笔记"'), paneHtml.slice(0, 700))

  const menuProps = {
    products: [],
    chapters: [],
    translation: { exists: false, translating: false },
    chatActive: false,
    onReader: noop,
    onBlank: noop,
    onNotebook: noop,
    onProduct: noop,
    onTranslated: noop,
    onChapter: noop,
    onStartChat: noop,
  }
  const menuHtml = renderToStaticMarkup(createElement(PaneAddMenu, { ...menuProps, notebookActive: false }))
  ok('the pane add menu offers the notebook', menuHtml.includes('>笔记<'), menuHtml.slice(0, 600))
  ok('the notebook row follows the blank sheet',
    menuHtml.indexOf('>笔记<') > menuHtml.indexOf('>白纸<') && menuHtml.indexOf('>笔记<') < menuHtml.indexOf('>开始聊天<'),
    [menuHtml.indexOf('>白纸<'), menuHtml.indexOf('>笔记<'), menuHtml.indexOf('>开始聊天<')])
  const menuLit = renderToStaticMarkup(createElement(PaneAddMenu, { ...menuProps, notebookActive: true }))
  ok('a pane already showing the notebook drops that row', !menuLit.includes('>笔记<') && menuLit.includes('>白纸<'), menuLit.slice(0, 600))

  const stageHtml = renderToStaticMarkup(createElement(NoteViewStage, { bookId: 'book', code: 'c04', fill: false, active: true }))
  ok('the stage is one absolute layer of its own', stageHtml.includes('class="md-note-stage"'), stageHtml.slice(0, 200))
  ok('the stage closes with no button of its own', !stageHtml.includes('md-note-view-panel') && !stageHtml.includes('>关闭<'), stageHtml.slice(-300))
  ok('the stage prints the Host page', stageHtml.includes('>打印<'), stageHtml.slice(0, 900))
  ok('print waits for the page', /<button[^>]*disabled=""[^>]*>打印<\/button>/u.test(stageHtml), stageHtml.slice(0, 900))
  ok('the stage reads the page it will show', stageHtml.includes('正在读取笔记…'), stageHtml.slice(0, 900))
  ok('the 100% stage keeps the reader padding', stageHtml.includes('padding:12px 24px 24px') && !stageHtml.includes('data-fill'), stageHtml.slice(0, 300))
  const paneStageHtml = renderToStaticMarkup(createElement(NoteViewStage, { bookId: 'book', code: 'c04', fill: true, active: true }))
  ok('the pane stage is tighter and marked as filling', paneStageHtml.includes('data-fill="true"')
    && paneStageHtml.includes('padding:6px 8px 8px'), paneStageHtml.slice(0, 300))

  const fillFrame = renderToStaticMarkup(createElement(NoteViewFrame, { html: '<p>x</p>', fill: true }))
  ok('the filling frame takes the height the stage has left',
    fillFrame.includes('height:auto') && fillFrame.includes('min-height:0') && fillFrame.includes('flex:1 1 auto'),
    fillFrame.slice(0, 300))
  // 2026-12-13: the frame sits in its own box so a live selection can put the
  // one「引用」button in the corner. The box is always there (adding it later
  // would remount the iframe); the button only when the stage passes an action.
  const quotedFrame = renderToStaticMarkup(createElement(NoteViewFrame, {
    html: '<p>x</p>', fill: true, onQuote: () => {},
  }))
  ok('a frame with a quote action draws the shared button in its box',
    quotedFrame.includes('class="md-note-frame-box"')
    && quotedFrame.includes('md-chat-quote-pick')
    && quotedFrame.includes('>引用</button>'), quotedFrame.slice(0, 400))
  ok('a frame without a quote action draws no quote button',
    !fillFrame.includes('md-chat-quote-pick') && !fillFrame.includes('>引用</button>'), fillFrame.slice(0, 400))
  ok('the filling frame keeps the sandbox and drops same-origin',
    fillFrame.includes('sandbox="allow-scripts allow-modals"') && !fillFrame.includes('allow-same-origin')
    && /srcDoc="&lt;p&gt;x&lt;\/p&gt;"/u.test(fillFrame), fillFrame.slice(0, 300))
  const panelFrame = renderToStaticMarkup(createElement(NoteViewFrame, { html: '<p>x</p>' }))
  ok('the panel frame keeps its printable height', panelFrame.includes('height:min(60vh, 560px)'), panelFrame.slice(0, 300))
  // 2026-12-11: the notebook is the Host page in a sandboxed frame, so it
  // follows the shell palette; the pane passes the same `dark` as the reader.
  const themedFrame = renderToStaticMarkup(createElement(NoteViewFrame, {
    html: '<!doctype html>\n<html lang="zh"><body>x</body></html>', fill: true, dark: true,
  }))
  ok('the notebook frame follows the shell palette',
    /data-theme=&quot;dark&quot;/u.test(themedFrame), themedFrame.slice(0, 400))

  const tabEntry = renderToStaticMarkup(createElement(NoteViewButton, { bookId: 'book', code: 'c04', onOpen: noop, review: false }))
  ok('the tab entry opens a tab instead of a panel',
    !tabEntry.includes('md-note-view-panel') && tabEntry.includes('>打开笔记<'), tabEntry.slice(0, 400))
  ok('the tab entry is a pressed state, not a dialog trigger',
    tabEntry.includes('aria-pressed="false"') && !tabEntry.includes('aria-haspopup'), tabEntry.slice(0, 400))
  const tabEntryLit = renderToStaticMarkup(createElement(NoteViewButton, { bookId: 'book', code: 'c04', onOpen: noop, review: false, active: true }))
  ok('the lit tab reads as pressed', tabEntryLit.includes('aria-pressed="true"'), tabEntryLit.slice(0, 400))
  const panelEntry = renderToStaticMarkup(createElement(NoteViewButton, { bookId: 'book', code: 'c04', open: true, onToggle: noop }))
  ok('the right column still opens the floating panel',
    panelEntry.includes('md-note-view-panel') && panelEntry.includes('aria-haspopup="dialog"'), panelEntry.slice(0, 400))
}

/* --------------------------------------------------- 6. the wiring seams -- */

ok('the page derives the lit notebook instead of keeping a flag',
  /const notebookActive = litTab !== undefined && litTab\.kind === 'notebook'/u.test(paneText), true)
ok('the reader pane keeps no second notes-open state: the lit tab is the only truth',
  // N2b/N3 (2026-12-13): the pane holds one revision counter, the note page's
  // — a hide/restore write remounts the stage so it reads the notebook again.
  // S4 (2026-12-13) adds a second counter of exactly the same kind, the
  // produced page's: a 拆解 write remounts that page's iframe. Both are
  // numeric revisions, named here on purpose, and a boolean open flag would
  // still be the second truth this check has always refused.
  // 2026-12-14 (T-111): the third `useState` is the 习题 picker's press (a
  // `{ bookId, code, address, label }` or null), which is a panel the reader
  // opened — not a document or page truth. The refusal below still holds: no
  // boolean open flag is allowed.
  !/useState\((?:true|false)\b/u.test(paneText)
  && (paneText.match(/useState\(/gu) ?? []).length === 4
  && /const \[notePageRevision, setNotePageRevision\] = useState\(0\)/u.test(paneText)
  && /const \[artifactRevision, setArtifactRevision\] = useState\(0\)/u.test(paneText)
  && /const \[exercisePicker, setExercisePicker\] = useState\(null\)/u.test(paneText)
  && /const \[scaffoldTask, setScaffoldTask\] = useState\(null\)/u.test(paneText),
  (paneText.match(/useState\([^)]*\)/gu) ?? []).slice(0, 4))
ok('the 100% strip still hands the notebook the other half while the reader bar opens the full-column page',
  (paneText.match(/onOpenNotebook: \(\) => openNotebook\(chapter\.focus === 1 \? 0 : 1\)/gu) ?? []).length === 1
  && (paneText.match(/onOpenNotebook: \(\) => openNotebookFull\(\)/gu) ?? []).length === 1,
  (paneText.match(/onOpenNotebook: [^\n]+/gu) ?? []))
ok('the entry keeps the read document in the focused half before the split',
  /if \(chapter\.layout === LAYOUT_SINGLE\) \{[\s\S]{0,500}placeTabActions\(chapter, key, tab, focus\)/u.test(paneText), true)
ok('the entry lights the notebook tab in the named pane',
  /const openNotebook = pane => \{[\s\S]{0,900}notebookOpenActions\(chapter, key, pane\)/u.test(paneText), true)
ok('the reader pane hands the reader the notebook stage',
  /viewMenu,\s*\n\s*\/\/ B1: the notebook stage takes the document's place[\s\S]{0,120}notebook,/u.test(paneText),
  paneText.slice(paneText.indexOf('tabStrip,'), paneText.indexOf('tabStrip,') + 400))

ok('the strip lights the notebook without opening a document',
  (() => {
    const start = tabsText.indexOf("if (tab.kind === 'notebook') {")
    const end = tabsText.indexOf('const target = layoutTabTarget(tab, base)', start)
    const branch = start < 0 || end < start ? '' : tabsText.slice(start, end)
    return branch.includes("dispatchWorkspace({ type: 'activateTab'")
      && branch.includes('props.onOpenNotebook()') && !branch.includes('props.onOpen(')
  })(), tabsText.indexOf("if (tab.kind === 'notebook') {"))
ok('closing a document whose neighbour is the notebook keeps the notebook',
  /if \(nextTab\.kind === 'notebook'\) \{[\s\S]{0,200}onOpenNotebook/u.test(tabsText), true)
ok('a restored notebook is not taken over by the document tab',
  (() => {
    const first = tabsText.indexOf('const first = before.key !== key')
    const changed = tabsText.indexOf('const changed = before.documentId !== documentId')
    const skip = tabsText.indexOf('if (!first && !changed) return')
    const live = tabsText.indexOf('const live = chapterLayout(getWorkspace(), key).panes[paneIndex]')
    const lit = tabsText.indexOf("lit.kind === 'notebook'")
    const open = tabsText.indexOf("dispatchWorkspace({ type: 'openTab', chapter: key, pane: paneIndex, tab: documentTab })")
    return first >= 0 && changed > first && skip > changed && live > skip && lit > live && open > lit
  })(), [tabsText.indexOf('const first ='), tabsText.indexOf("lit.kind === 'notebook'")])
ok('the strip reads the live record before it skips the document tab',
  /const live = chapterLayout\(getWorkspace\(\), key\)\.panes\[paneIndex\]/u.test(tabsText), true)
ok('the strip follows a real document jump but not a pane switch',
  /if \(!first && !changed\) return/u.test(tabsText)
  && /if \(first && lit !== undefined && lit\.kind === 'notebook'\) return/u.test(tabsText)
  && /if \(lit !== undefined && lit\.kind === 'html'\) return/u.test(tabsText), true)

ok('the reader draws the notebook instead of the document stages',
  /const noteStage = props\.notebook === null \|\| props\.notebook === undefined \? null : props\.notebook/u.test(readerText)
  && /noteStage === null && htmlStage === null && chatStage === null && blankStage === null && addonStage === null\s*\n\s*\? cover && translatedDoc === null/u.test(readerText)
  && /: noteStage \?\? htmlStage \?\? chatStage \?\? blankStage \?\? addonStage,/u.test(readerText), true)
ok('the top-bar entry asks the page for the tab and shows its state',
  /onOpen: props\.onOpenNotebook,\s*\n\s*active: noteStage !== null,/u.test(readerText), true)
ok('the reader stage is the same sandboxed frame', readerText.includes("from '../notes/view.js'"), true)

ok('the split wires the notebook opener into both panes',
  (splitText.match(/onOpenNotebook: openNotebook,/gu) ?? []).length === 2,
  (splitText.match(/onOpenNotebook: openNotebook,/gu) ?? []).length)
ok('the split opens the notebook in the pane opposite its notes row',
  /const openNotebook = useCallback\(index => \{[\s\S]{0,160}notebookOpenActions\(chapter, key, index\)/u.test(splitText)
  && splitText.includes('onOpenNotebook: () => props.onOpenNotebook(props.index === 0 ? 1 : 0)'), true)
ok('a pane tab draws the notebook stage and not the viewer',
  /: tab\.kind === 'notebook'\s*\n\s*\? h\(NoteViewStage, \{[\s\S]{0,260}fill: true,/u.test(splitText)
  // 2026-12-13: the pane also warms the notebook page before a card click asks
  // for it (`fetchNoteHtml`), so the same import carries the stage and the read.
  && /import \{ NoteViewStage, fetchNoteHtml \} from '\.\.\/notes\/view\.js'/u.test(splitText), true)
// User 2026-12-17 10:2x: the split `＋` → 笔记 used to jump to the main column
// (openNotebookPage → setLayout single). It is again the pane's own opener:
// `openNotebook(index)` lights the notebook tab in the clicked pane and the
// chapter stays split, its PDF preserved beside the notebook.
ok('the pane ＋ menu row opens the notebook in its own pane and keeps the split',
  /onNotebook: \(\) => props\.onOpenNotebook\(props\.index\)/u.test(splitText)
  && /const openNotebook = useCallback\(index => \{[\s\S]{0,160}notebookOpenActions\(chapter, key, index\)/u.test(splitText)
  && !splitText.includes('onOpenNotebookPage') && !splitText.includes('openNotebookPage')
  && /format\('noteGroup'\)/u.test(splitText), true)

ok('a pane\'s notes row hands the entry a tab opener',
  /const openNotebook = typeof props\.onOpenNotebook === 'function' \? props\.onOpenNotebook : null/u.test(sideText)
  && /onOpen: openNotebook,/u.test(sideText), true)
ok('the right column keeps its own panel state',
  /zone: true,\s*\n\s*open: activeNotesPanel === 'view',/u.test(sideText)
  && /onToggle: \(\) => toggleNotesPanel\('view'\)/u.test(sideText), true)

ok('the tab entry drops a stale page before it opens',
  /if \(props\.active !== true\) forgetNoteHtml\(bookId, code\)\s*\n\s*openTab\(\)/u.test(viewText), true)
ok('the tab entry only renders the panel without an opener',
  /openTab === null && open\s*\n\s*\? h\(NoteViewPanel/u.test(viewText), true)
ok('the stage asks for one projection at a time',
  /fetchNoteHtml\(bookId, code, view\)/u.test(viewText)
  // 2026-12-13: 整理/删除 bump `notebookRevision`, so that projection is re-read.
  && /\[bookId, code, view, active, mode, notebookRevision\]/u.test(viewText), true)
ok('the notebook keeps the existing note-html route',
  /fetchNoteHtml\(bookId, code, view\)/u.test(viewText) && noteHtmlPath('book', 'c04', 'polished') === 'note-html?book=book&code=c04&view=polished',
  noteHtmlPath('book', 'c04', 'polished'))
ok('the stage writes no storage and adds no route',
  !/localStorage|sessionStorage/u.test(viewCode)
  && !/requestRaw\(/u.test(viewCode.slice(viewCode.indexOf('function NoteViewStage'))),
  viewCode.slice(0, 200))
ok('the layout module still has no new endpoint',
  !/fetch|request\(/u.test(layoutText), true)
ok('every label the notebook uses already exists',
  ['noteGroup', 'noteViewTitle', 'noteViewFull', 'noteViewPolished', 'noteViewLoading', 'noteViewFailed', 'printAction', 'printBlocked']
    .every(key => typeof zh[key] === 'string' && zh[key] !== '' && typeof en[key] === 'string' && en[key] !== ''), true)
ok('the notebook adds no locale key',
  (localeText.match(/^\s{6}noteGroup:/gmu) ?? []).length === 2, (localeText.match(/^\s{6}noteGroup:/gmu) ?? []).length)
ok('the saved page still comes from the Host',
  await fetchNoteHtml('book', 'c04', 'full', {
    request: async () => ({ ok: true, status: 200, text: '<!doctype html><p>notes</p>' }),
  }) === '<!doctype html><p>notes</p>')

/* ------------------------------------- N6b-3: the notebook's bridge (12-11) -- */
// The sentence that links an exercise section back to the notebook rides the
// same stage as B1's saved page. The pure protocol lives in
// `test/address-bridge.test.mjs`; here, that the tab surfaces hand it over.
ok('the pane notebook stage carries the bridge verb',
  /: tab\.kind === 'notebook'\s*\n\s*\? h\(NoteViewStage, \{[\s\S]{0,300}fill: true,[\s\S]{0,120}onOpenAddress: noteAddress,/u.test(splitText),
  splitText.slice(splitText.indexOf("tab.kind === 'notebook'"), splitText.indexOf("tab.kind === 'notebook'") + 400))
ok('the note stage hands the click up with the pane index',
  /const noteAddress = useCallback\(\(address, kind, bookId, code\) => \{[\s\S]{0,200}props\.onOpenAddress\(props\.index, address, kind, bookId, code\)/u.test(splitText), true)
ok('the 100% notebook stage gets the PDF-page resolver',
  /onOpenAddress: openNoteAddress/u.test(paneText)
  && /const openNoteAddress = useCallback\(\(address, kind, bookId, code\) =>/u.test(paneText), true)
ok('the bridge does not take over the notebook entry',
  splitText.includes('onNotebook: () => props.onOpenNotebook(props.index)')
  && splitText.includes('onOpenNotebook: () => props.onOpenNotebook(props.index === 0 ? 1 : 0)')
  && !/onOpenAddress: props\.onOpenNotebook/u.test(splitText), true)


console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`NOTEBOOK TAB FAILED (${failures})`)
  process.exit(1)
}
console.log('notebook tab ok')
