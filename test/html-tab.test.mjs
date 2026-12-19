/**
 * HTML product tabs (S2b):
 *
 *   node test/html-tab.test.mjs
 *
 * The screen product is the self-contained HTML the Host renders from a
 * product's Markdown. This test pins the client half of that contract:
 *   1. `artifactHtmlUrl` encodes the route the split's iframe loads;
 *   2. a product's primary file is its HTML (then PDF, then Markdown), and the
 *      format badges sort HTML > MD > PDF;
 *   3. the layout store accepts `html` as a named tab, keeps schema version 1,
 *      gives it no reader target (so the single column hides it) and closes it
 *      when its file is deleted;
 *   4. the tab label drops the `.html` extension;
 *   5. the split pane draws the Host page in a sandboxed iframe (and only while
 *      the tab is active), and a deleted HTML deletes without the note opt-in.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/html-tab
 */
import { readFileSync } from 'node:fs'

import { productRank, productsOf } from '../src/client/features/artifacts/artifacts.js'
import {
  WORKSPACE_VERSION,
  closeDocumentTabActions,
  documentOpenActions,
  layoutTabId,
  layoutTabTarget,
  readLayout,
  reduceWorkspace,
  validTab,
} from '../src/client/features/workspace/layout.js'
import { WorkspaceTabs, shortProductLabel, tabDisplayOf, tabLabel } from '../src/client/features/workspace/tabs.js'
import { ArtifactHtmlStage, SplitPane } from '../src/client/features/workspace/split.js'
import { artifactHtmlUrl } from '../src/client/shared/api.js'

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

const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const splitText = source('features/workspace/split.js')
const artifactsText = source('features/artifacts/artifacts.js')
const panelText = source('features/artifacts/panel.js')
const paneText = source('app/panes/reader.js')
const readerText = source('features/reader/reader.js')

/* ------------------------------------------------------------- the URL -- */
ok('the html route keeps the Host contract',
  artifactHtmlUrl('b', 'c04', 'a.html') === '/pdfdesk/artifact-html?book=b&code=c04&name=a.html',
  artifactHtmlUrl('b', 'c04', 'a.html'))
ok('every URL part is encoded',
  artifactHtmlUrl('b 1', 'c 4', 'a b&c.html') === '/pdfdesk/artifact-html?book=b%201&code=c%204&name=a%20b%26c.html',
  artifactHtmlUrl('b 1', 'c 4', 'a b&c.html'))
ok('a Chinese file name is percent-encoded',
  artifactHtmlUrl('b', 'c04', '4.1 笔记.html').includes('name=4.1%20%E7%AC%94%E8%AE%B0.html'),
  artifactHtmlUrl('b', 'c04', '4.1 笔记.html'))
ok('percent, hash, plus and equals are encoded',
  artifactHtmlUrl('b', 'c04', '100% #1+=.html') === '/pdfdesk/artifact-html?book=b&code=c04&name=100%25%20%231%2B%3D.html',
  artifactHtmlUrl('b', 'c04', '100% #1+=.html'))
ok('empty halves still produce a stable URL',
  artifactHtmlUrl('', '', '') === '/pdfdesk/artifact-html?book=&code=&name=', artifactHtmlUrl('', '', ''))

/* ------------------------------------------------------------- products -- */
const allThree = productsOf([
  { name: '4.1 笔记.md', kind: 'text' },
  { name: '4.1 笔记.pdf', kind: 'pdf' },
  { name: '4.1 笔记.html', kind: 'html' },
])
ok('md, pdf and html of one stem stay one product', allThree.length === 1, allThree.length)
ok('the product stem ties the formats together', allThree[0].stem === '4.1 笔记', allThree[0].stem)
ok('the format rank is html first, then md, then pdf', productRank('html') === 0 && productRank('text') === 1
  && productRank('pdf') === 2 && productRank('html') < productRank('text') && productRank('text') < productRank('pdf'),
  [productRank('html'), productRank('text'), productRank('pdf')])
ok('an unknown format ranks last', productRank('image') === 3 && productRank('office') === 3, [productRank('image'), productRank('office')])
ok('the format badges sort html, md, pdf',
  allThree[0].files.map(file => file.kind).join(',') === 'html,text,pdf',
  allThree[0].files.map(file => file.kind))
ok('a product with an html opens the html', allThree[0].primary.kind === 'html', allThree[0].primary)
// S2b bootstrap: the Host writes `<stem>.html` on the first request only, so a
// product that has Markdown but no HTML file yet opens the name of the page the
// Host will generate. The descriptor stays out of `files` (badges/size/delete
// still describe real files).
const mdAndPdf = productsOf([
  { name: 'a.md', kind: 'text', size: 5, mtime: 11 },
  { name: 'a.pdf', kind: 'pdf', size: 6, mtime: 12 },
])
ok('an md product without its html file opens the generated html',
  mdAndPdf[0].primary.kind === 'html' && mdAndPdf[0].primary.name === 'a.html', mdAndPdf[0].primary)
ok('the generated html is not a listed file',
  mdAndPdf[0].files.length === 2 && mdAndPdf[0].files.every(file => file.kind !== 'html'),
  mdAndPdf[0].files)
ok('the generated html borrows the Markdown identity', mdAndPdf[0].primary.size === 0
  && mdAndPdf[0].primary.mtime === 11 && mdAndPdf[0].markdown.name === 'a.md', mdAndPdf[0].primary)
const pdfOnly = productsOf([{ name: 'b.pdf', kind: 'pdf' }])
ok('a pdf-only product still opens the pdf', pdfOnly[0].primary.kind === 'pdf' && pdfOnly[0].primary.name === 'b.pdf',
  pdfOnly[0].primary)
const textOnly = productsOf([{ name: 'a.md', kind: 'text' }, { name: 'a.png', kind: 'image' }])
ok('md plus a non-pdf file still opens the generated html', textOnly[0].primary.kind === 'html'
  && textOnly[0].primary.name === 'a.html' && textOnly[0].files.some(file => file.kind === 'image'),
  textOnly[0].primary)
const htmlOnly = productsOf([{ name: 'a.html', kind: 'html', size: 9 }])
ok('an html-only product opens the html', htmlOnly[0].primary.kind === 'html' && htmlOnly[0].primary.size === 9,
  htmlOnly[0].primary)
const realHtmlWins = productsOf([
  { name: 'a.md', kind: 'text', size: 5, mtime: 11 },
  { name: 'a.html', kind: 'html', size: 9, mtime: 12 },
])
ok('an existing html file wins over the generated name', realHtmlWins[0].primary.size === 9
  && realHtmlWins[0].primary.name === 'a.html', realHtmlWins[0].primary)
const markdownSource = productsOf([{ name: 'x.markdown', kind: 'text', size: 1, mtime: 3 }])
ok('a .markdown source generates the same stem', markdownSource[0].primary.name === 'x.html'
  && markdownSource[0].markdown === null, markdownSource[0].primary)
ok('the synthetic html is encoded like any other name',
  artifactHtmlUrl('b', 'c04', mdAndPdf[0].primary.name) === '/pdfdesk/artifact-html?book=b&code=c04&name=a.html',
  artifactHtmlUrl('b', 'c04', mdAndPdf[0].primary.name))

/* -------------------------------------------------------------- layout -- */
ok('an html tab is a valid named kind',
  JSON.stringify(validTab({ kind: 'html', name: 'a.html' })) === JSON.stringify({ kind: 'html', name: 'a.html' }),
  validTab({ kind: 'html', name: 'a.html' }))
ok('an html tab without a name is invalid', validTab({ kind: 'html' }) === null, validTab({ kind: 'html' }))
ok('an html tab stores only its kind and file name',
  JSON.stringify(validTab({ kind: 'html', name: 'a.html', bookId: 'b', code: 'c01' })) === JSON.stringify({ kind: 'html', name: 'a.html' }),
  validTab({ kind: 'html', name: 'a.html', bookId: 'b', code: 'c01' }))
ok('an html tab id is html|name', layoutTabId({ kind: 'html', name: 'a.html' }) === 'html|a.html',
  layoutTabId({ kind: 'html', name: 'a.html' }))
ok('an html tab has no reader target', layoutTabTarget({ kind: 'html', name: 'a.html' }, { bookId: 'b', code: 'c04', title: '第4章' }) === null,
  layoutTabTarget({ kind: 'html', name: 'a.html' }, { bookId: 'b', code: 'c04', title: '第4章' }))
ok('the workspace version stays 1 for html tabs', WORKSPACE_VERSION === 1, WORKSPACE_VERSION)

const htmlStored = readLayout({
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
  JSON.stringify(htmlStored.chapters['b|c04'].panes[1].tabs) === JSON.stringify([{ kind: 'html', name: '4.1 笔记.html' }]),
  htmlStored.chapters['b|c04'].panes[1].tabs)
ok('a stored html tab without a name is dropped', htmlStored.chapters['b|c04'].panes[1].tabs.length === 1,
  htmlStored.chapters['b|c04'].panes[1].tabs)

const KEY = 'b|c04'
/** Apply one action list to a chapter with the real reducer. */
function applyActions(chapter, actions) {
  let layout = { version: 1, defaultRatio: 0.5, chapters: { [KEY]: chapter } }
  for (const action of actions) layout = reduceWorkspace(layout, action)
  return layout.chapters[KEY]
}
const htmlTab = { kind: 'html', name: '4.1 笔记.html' }
const singleChapter = {
  layout: 'single',
  ratio: 0.5,
  focus: 0,
  panes: [{ tabs: [{ kind: 'reader' }], active: 0 }, { tabs: [], active: 0 }],
}
const opened = applyActions(singleChapter, documentOpenActions(singleChapter, KEY, htmlTab))
ok('opening an html from a single chapter splits the workspace',
  opened.layout === 'split' && opened.focus === 1, [opened.layout, opened.focus])
ok('the html tab lands in the right pane',
  opened.panes[1].tabs.length === 1 && opened.panes[1].tabs[0].kind === 'html'
  && opened.panes[1].tabs[0].name === '4.1 笔记.html' && opened.panes[1].active === 0, opened.panes[1])
const focusedLeft = {
  layout: 'split',
  ratio: 0.5,
  focus: 0,
  panes: [{ tabs: [{ kind: 'reader' }], active: 0 }, { tabs: [], active: 0 }],
}
const openedLeft = applyActions(focusedLeft, documentOpenActions(focusedLeft, KEY, htmlTab))
ok('a focused left pane receives the html tab',
  openedLeft.panes[0].tabs.some(tab => tab.kind === 'html') && openedLeft.focus === 0, openedLeft.panes)
const withTabs = {
  layout: 'split',
  ratio: 0.5,
  focus: 0,
  panes: [
    { tabs: [{ kind: 'reader' }, htmlTab], active: 0 },
    { tabs: [{ kind: 'note', name: 'a.pdf' }, { kind: 'html', name: '4.1 笔记.html' }], active: 0 },
  ],
}
const closeActions = closeDocumentTabActions(withTabs, KEY, '4.1 笔记.html')
ok('a deleted html closes its tab in either pane', closeActions.length === 2
  && closeActions.every(action => action.type === 'closeTab'), closeActions)
const closed = applyActions(withTabs, closeActions)
ok('the surviving tabs are untouched by the html close',
  closed.panes[0].tabs.some(tab => tab.kind === 'reader')
  && closed.panes[1].tabs.some(tab => tab.kind === 'note')
  && closed.panes.every(pane => pane.tabs.every(tab => !(tab.kind === 'html' && tab.name === '4.1 笔记.html'))),
  closed.panes)
const otherHtml = { ...withTabs, panes: [{ tabs: [{ kind: 'html', name: 'b.html' }], active: 0 }, { tabs: [], active: 0 }] }
ok('deleting one html leaves another html tab alone',
  closeDocumentTabActions(otherHtml, KEY, '4.1 笔记.html').length === 0,
  closeDocumentTabActions(otherHtml, KEY, '4.1 笔记.html'))

/* --------------------------------------------------------------- label -- */
ok('an html tab label drops the extension', tabLabel({ kind: 'html', name: '4.1 笔记.html' }, '') === '4.1 笔记',
  tabLabel({ kind: 'html', name: '4.1 笔记.html' }, ''))
ok('the extension strip is case-insensitive', tabLabel({ kind: 'html', name: 'A.HTML' }, '') === 'A',
  tabLabel({ kind: 'html', name: 'A.HTML' }, ''))
ok('an html tab name without an extension is kept', tabLabel({ kind: 'html', name: 'a' }, '') === 'a',
  tabLabel({ kind: 'html', name: 'a' }, ''))
const displayBase = { bookId: 'b', code: 'c04', title: '第十八章 傅里叶级数与傅里叶变换', bookTitle: '卓里奇数分二' }
const displayChapters = [{ code: 'c19', title: '第十九章 渐近展开式' }]
ok('the focused HTML title drops the book and chapter prefix',
  shortProductLabel('卓里奇数分二 第十八章 傅里叶级数与傅里叶变换 习题二 解答.html', displayBase) === '习题二 解答',
  shortProductLabel('卓里奇数分二 第十八章 傅里叶级数与傅里叶变换 习题二 解答.html', displayBase))
const pageDisplay = tabDisplayOf({ kind: 'html', name: '卓里奇数分二 第十八章 傅里叶级数与傅里叶变换 习题二 解答.html' }, displayBase, [])
ok('an HTML page is titled by its short product name and its chapter/book subtitle',
  pageDisplay.title === '习题二 解答' && pageDisplay.subtitle.includes('第十八章 傅里叶级数与傅里叶变换')
  && pageDisplay.subtitle.includes('卓里奇数分二'), pageDisplay)
const foreignDisplay = tabDisplayOf({ kind: 'reader', bookId: 'b', code: 'c19', title: '第十九章 渐近展开式' }, displayBase, displayChapters)
ok('a foreign chapter PDF titles the top bar by that chapter', foreignDisplay.title === '第十九章 渐近展开式', foreignDisplay)
const ownedBlankDisplay = tabDisplayOf({ kind: 'blank', bookId: 'b', code: 'c19', title: '第十九章 渐近展开式' }, displayBase, displayChapters)
ok('an owned worksheet keeps its own chapter in the subtitle even inside another chapter record',
  ownedBlankDisplay.title !== '第十九章 渐近展开式' && ownedBlankDisplay.chapterTitle === '第十九章 渐近展开式'
  && ownedBlankDisplay.subtitle.includes('第十九章 渐近展开式'), ownedBlankDisplay)

/* --------------------------------------------------------------- split -- */
// A row click on an `.html` product must take the split route: the open
// verb places an html tab and brings the chapter's reader up, and it never
// falls through to the `/artifact` text preview below it.
const htmlBranchStart = panelText.indexOf("if (item.kind === 'html')")
const officeBranchStart = panelText.indexOf("if (item.kind === 'office')")
const htmlBranchText = htmlBranchStart < 0 || officeBranchStart < htmlBranchStart
  ? ''
  : panelText.slice(htmlBranchStart, officeBranchStart)
ok('the open verb has an html branch', htmlBranchStart >= 0, htmlBranchStart)
ok('the html branch opens the html tab directly in the 100% column',
  htmlBranchText.includes("const tab = { kind: 'html', name: item.name }")
  && htmlBranchText.includes("dispatchWorkspace({ type: 'openTab'")
  && htmlBranchText.includes('layout: LAYOUT_SINGLE')
  && !htmlBranchText.includes('documentOpenActions('), htmlBranchText.slice(0, 300))
ok('the html branch never reaches the text preview',
  htmlBranchText.includes('return') && !htmlBranchText.includes('previewToken')
  && !htmlBranchText.includes('setPreview('), htmlBranchText.slice(0, 200))
const printStart = panelText.indexOf('const printArtifact = useCallback')
const printText = printStart < 0 ? '' : panelText.slice(printStart, panelText.indexOf('const trashBook = useCallback', printStart))
ok('print still accepts only Markdown', printStart >= 0 && printText.includes('/\\.md$/i.test'), printText.slice(0, 200))

const blankBranch = splitText.indexOf("tab.kind === 'blank'")
const chatBranch = splitText.indexOf(": tab.kind === 'chat'")
const htmlBranch = splitText.indexOf(": tab.kind === 'html'")
const sideView = splitText.indexOf('h(SidePdfView, {')
ok('the html branch sits after the chat branch and before the PDF viewer',
  blankBranch >= 0 && chatBranch > blankBranch && htmlBranch > chatBranch && sideView > htmlBranch,
  [blankBranch, chatBranch, htmlBranch, sideView])
ok('the split imports the URL helper', /import \{[^}]*artifactHtmlUrl[^}]*\} from '\.\.\/\.\.\/shared\/api\.js'/u.test(splitText), true)
ok('the iframe src is built from the pane chapter and the tab name',
  splitText.includes("src: artifactHtmlUrl(props.bookId, props.code, tab.name, themeDark ? 'dark' : 'light')")
  && splitText.includes('const themeDark = useThemeDark()'), true)
ok('the iframe is script-only sandboxed', splitText.includes("sandbox: 'allow-scripts allow-modals'"), true)
ok('the iframe fills the pane with inline style', splitText.includes("width: '100%'")
  && splitText.includes("height: '100%'") && splitText.includes("background: 'var(--dsw-alias-bg-base)'")
  && splitText.includes("border: '0'"), true)
ok('the iframe titles itself with the file name', splitText.includes('title: tab.name'), true)
ok('only the active tab is drawn (closing or switching unmounts the frame)',
  splitText.includes('const tab = pane.tabs[pane.active]'), true)
ok('the 100% column mounts the same HTML stage when an html tab is lit',
  /const htmlActive = litTab !== undefined && litTab !== null && litTab\.kind === 'html'/u.test(paneText)
  && /const htmlStage = htmlActive\s*\n\s*\? h\(ArtifactHtmlStage, \{/u.test(paneText)
  && /\n\s*htmlStage,/u.test(paneText), true)
ok('ReaderView renders the html stage instead of the PDF stage while it is lit',
  /const htmlStage = props\.htmlStage === null \|\| props\.htmlStage === undefined/u.test(readerText)
  && /noteStage === null && htmlStage === null && chatStage === null && blankStage === null && addonStage === null/u.test(readerText)
  // D3: the add-on stage joins the same `??` chain (only one stage is ever
  // non-null for the lit tab); the HTML stage still wins its own slot exactly
  // as before.
  && /: noteStage \?\? htmlStage \?\? chatStage \?\? blankStage \?\? addonStage,/u.test(readerText), true)
ok('the tab strip effect does not let the PDF behind an html tab steal its light',
  /if \(lit !== undefined && lit\.kind === 'html'\) return/u.test(source('features/workspace/tabs.js')), true)
ok('the single-column top bar names the focused tab and folds for HTML',
  /const pageDisplay = tabDisplayOf\(litTab/u.test(paneText)
  && /pageTitle: pageDisplay\.title/u.test(paneText) && /pageSubtitle: pageDisplay\.subtitle/u.test(paneText)
  && /const hasHtmlStage = props\.htmlStage !== null && props\.htmlStage !== undefined/u.test(readerText)
  && /const hideTopBar = hasHtmlStage \|\| hasBlankStage \|\| props\.immersiveNote === true/u.test(readerText)
  && /const \[barOpen, setBarOpen\] = useState\(!hideTopBar\)/u.test(readerText)
  && /const \[barMotion, setBarMotion\] = useState\(null\)/u.test(readerText)
  // 2026-12-17: the bar still hides with display:none once settled; while the
  // 160ms FLIP runs it is an absolute overlay and inert so it cannot be clicked.
  && /style: barMotion === null\s*\n\s*\? \(barOpen \? undefined : \{ display: 'none' \}\)\s*\n\s*: \{ position: 'absolute', top: 0, left: 0, right: 0 \}/u.test(readerText)
  && /inert: barOpen && barMotion === null \? undefined : ''/u.test(readerText)
  && /'data-bar-motion': barMotion === null \? undefined : barMotion/u.test(readerText)
  // A tab switch syncs immediately (layout effect, no animation) and cancels
  // any fold in flight instead of sliding the PDF bar over the new stage.
  && /useLayoutEffect\(\(\) => \{\s*setBarMotion\(null\)\s*\n\s*setBarOpen\(!hideTopBar\)\s*\n\s*if \(hideTopBar\) setToolsOpen\(false\)\s*\n\s*\}, \[hideTopBar\]\)/u.test(readerText)
  && /className: 'md-btn md-btn-small md-btn-ghost md-reader-bar-toggle'/u.test(readerText)
  && /format\(barOpen \? 'readerBarCollapse' : 'readerBarExpand'\)/u.test(readerText)
  // The toggle stays in the tab strip after the bar, outside the inert region
  // and before the tool row: collapsing never takes away the way back.
  && (() => {
    const barAt = readerText.indexOf("className: 'md-reader-bar'")
    const tabrowAt = readerText.indexOf("className: 'md-workspace-tabrow'")
    const toggleAt = readerText.indexOf("className: 'md-btn md-btn-small md-btn-ghost md-reader-bar-toggle'")
    const subbarAt = readerText.indexOf("className: 'md-reader-subbar'")
    return barAt >= 0 && tabrowAt > barAt && toggleAt > tabrowAt && subbarAt > toggleAt
  })(), true)
ok('the split top bar follows the focused pane tab, not the record chapter only',
  /const focusedDisplay = tabDisplayOf\(focusedTab, base,/u.test(splitText)
  && /h\('span', \{ className: 'md-reader-name', title: focusedDisplay\.title \}, focusedDisplay\.title\)/u.test(splitText)
  && /focusedDisplay\.subtitle === ''/u.test(splitText), true)

/* ------------------------------------------------------------- deletion -- */
const canDeleteLine = artifactsText.split('\n').find(line => line.includes('const canDelete = file =>')) ?? ''
ok('an html product is deletable like a pdf', canDeleteLine.includes("file.kind === 'pdf'")
  && canDeleteLine.includes("file.kind === 'html'"), canDeleteLine)
ok('the html delete does not depend on allowNonPdfDelete',
  canDeleteLine.includes("file.kind === 'pdf' || file.kind === 'html' || props.allowNonPdfDelete"),
  canDeleteLine)
ok('the delete menu only offers listed files (never the synthetic html)',
  artifactsText.includes('product.files.filter(canDelete)'), true)
ok('the reveal verb falls back to a real file for the synthetic html',
  artifactsText.includes('const revealTargetOf = product =>')
  && artifactsText.includes('product.files.find(file => file.name === product.primary.name)'), true)

/* --------------------------------------------------- rendered surfaces -- */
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
  const paneProps = (tabs, active) => ({
    chapter: {
      layout: 'split',
      ratio: 0.5,
      focus: 0,
      panes: [{ tabs, active }, { tabs: [], active: 0 }],
    },
    index: 0,
    bookId: 'b 1',
    code: 'c04',
    title: '第四章',
    bookTitle: '代数学基础',
    products: [],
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
    onStartChat: noop,
  })
  const htmlName = '4.1 笔记.html'
  const activeHtml = renderToStaticMarkup(createElement(SplitPane, paneProps([{ kind: 'reader' }, { kind: 'html', name: htmlName }], 1)))
  ok('an active html tab renders an iframe', activeHtml.includes('<iframe'), activeHtml.slice(0, 300))
  const stageHtml = renderToStaticMarkup(createElement(ArtifactHtmlStage, {
    bookId: 'b 1', code: 'c04', name: htmlName, index: -1,
  }))
  ok('the shared HTML stage renders the same sandboxed frame for the 100% column',
    stageHtml.includes('<iframe') && stageHtml.includes('sandbox="allow-scripts allow-modals"')
    && stageHtml.includes(`title="${htmlName}"`), stageHtml.slice(0, 300))
  const expectedSrc = artifactHtmlUrl('b 1', 'c04', htmlName, 'light').replaceAll('&', '&amp;')
  ok('the iframe loads the artifact-html route for this chapter',
    activeHtml.includes(`src="${expectedSrc}"`), expectedSrc)
  ok('the iframe is sandboxed and titled with the file name',
    activeHtml.includes('sandbox="allow-scripts allow-modals"')
    && !activeHtml.includes('allow-same-origin')
    && activeHtml.includes(`title="${htmlName}"`), activeHtml.indexOf('<iframe'))
  ok('the iframe fills the pane content area',
    activeHtml.includes('style="border:0;width:100%;height:100%;background:var(--dsw-alias-bg-base);display:block"'), activeHtml.indexOf('<iframe'))
  const inactiveHtml = renderToStaticMarkup(createElement(SplitPane, paneProps([{ kind: 'blank' }, { kind: 'html', name: htmlName }], 0)))
  ok('an inactive html tab draws no iframe', !inactiveHtml.includes('<iframe'), inactiveHtml.slice(0, 300))

  const store = new Map()
  globalThis.window = {
    localStorage: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: key => store.delete(key),
    },
  }
  store.set('pdfdesk:workspace', JSON.stringify({
    version: 1,
    defaultRatio: 0.5,
    chapters: {
      'b|c04': {
        layout: 'single',
        ratio: 0.5,
        focus: 0,
        panes: [{ tabs: [{ kind: 'reader' }, { kind: 'html', name: 'screen-only.html' }], active: 1 }, { tabs: [], active: 0 }],
      },
    },
  }))
  const strip = renderToStaticMarkup(createElement(WorkspaceTabs, {
    bookId: 'b',
    code: 'c04',
    title: '第四章',
    bookTitle: '代数学基础',
    name: '',
    variant: '',
    page: 1,
    onOpen: noop,
    onCloseReader: noop,
  }))
  ok('the single-column strip shows the chapter tab', strip.includes('第四章'), strip.slice(0, 400))
  ok('the single-column strip shows the html tab and lights it', strip.includes('screen-only')
    && strip.includes('data-on="true"'), strip.slice(0, 500))
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`HTML TAB FAILED (${failures})`)
  process.exit(1)
}
console.log('html tab ok')
