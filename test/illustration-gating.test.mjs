/**
 * R2: illustration features are gated by the optional dsh-math-figure add-on.
 *
 *   node test/illustration-gating.test.mjs
 *
 * Three surfaces share one gate (`figureAddonAvailable(props.addons)`):
 *
 *   1. the note views' 本章图库 entry beside 全部 / 节选, in both the tab stage
 *      (single column and split pane) and the floating panel;
 *   2. the settings → AI models page's 绘图 row, stored under
 *      `pdfdesk:ai:figure`;
 *   3. the note-page HTML cache: the Host embeds the add-on's own buttons in
 *      the projection, so an add-on state change must drop the cached page.
 *
 * Plain Node: `react-dom/server` renders the real components; a fake
 * `window.localStorage` and a recording `dispatchEvent` are the only browser
 * stand-ins. The gate's route through paneProps → ReaderPane → ReaderView /
 * SplitWorkspace / SidePdfView is pinned on source (the browser-only seam).
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/illustration-gating
 */
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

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

/* ---------------------------------------------------------- fake surface -- */

const store = new Map()
const dispatched = []
globalThis.window = {
  localStorage: {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  },
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent(event) {
    dispatched.push(event)
    return true
  },
  setTimeout: () => 0,
  clearTimeout() {},
  setInterval: () => 0,
  clearInterval() {},
}
globalThis.Event = class Event {
  constructor(type) { this.type = type }
}

const { bindLocale, en, zh } = await import('../src/client/shared/locale.js')
bindLocale({ bind: () => key => zh[key] ?? en[key] ?? key }, 'pdfdesk')
const { EXTENSION_ACTION_EVENT } = await import('../src/client/shared/events.js')
const { figureAddonAvailable } = await import('../src/client/features/settings/addons.js')
const { AI_CHOICE_KEYS, readAiChoice, writeAiChoice } = await import('../src/client/features/settings/prefs.js')
const { AiModelRow, aiModelRows } = await import('../src/client/features/settings/dialog.js')
const notes = await import('../src/client/features/notes/view.js')

const read = relative => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8')

/** Every React element below `node` that matches `predicate`. */
function findElements(node, predicate, found = []) {
  if (node === null || node === undefined) return found
  if (Array.isArray(node)) {
    for (const child of node) findElements(child, predicate, found)
    return found
  }
  if (typeof node !== 'object' || node.props === undefined) return found
  if (predicate(node)) found.push(node)
  findElements(node.props.children, predicate, found)
  return found
}

const MATH_FIGURE_ON = [
  { key: 'study-clock', package: 'dsh-study-clock', installed: false, enabled: null },
  { key: 'math-figure', package: 'dsh-math-figure', installed: true, enabled: true },
]
const MATH_FIGURE_OFF = [
  { key: 'study-clock', package: 'dsh-study-clock', installed: true, enabled: true },
  { key: 'math-figure', package: 'dsh-math-figure', installed: true, enabled: false },
]

/* ------------------------------------------------------------ the gate -- */

ok('no add-on list means the illustration gate is closed',
  figureAddonAvailable(undefined) === false && figureAddonAvailable(null) === false
  && figureAddonAvailable([]) === false && figureAddonAvailable('math-figure') === false)
ok('an installed and enabled math-figure row opens the gate',
  figureAddonAvailable(MATH_FIGURE_ON) === true)
ok('an installed row whose enabled flag is not false still opens the gate',
  figureAddonAvailable([{ key: 'math-figure', installed: true, enabled: null }]) === true
  && figureAddonAvailable([{ key: 'math-figure', installed: true }]) === true)
ok('a disabled math-figure row keeps the gate closed',
  figureAddonAvailable(MATH_FIGURE_OFF) === false)
ok('an uninstalled or unknown math-figure row keeps the gate closed',
  figureAddonAvailable([{ key: 'math-figure', installed: false, enabled: true }]) === false
  && figureAddonAvailable([{ key: 'math-figure', installed: null, enabled: null, present: true }]) === false)
ok('another add-on being installed never opens the illustration gate',
  figureAddonAvailable([{ key: 'study-clock', installed: true, enabled: true }]) === false)

/* ----------------------------------------------------- renamed view copy -- */

ok('zh labels rename 全程/精品 to 全部/节选',
  zh.noteViewFull === '全部' && zh.noteViewPolished === '节选'
  && zh.noteViewHint === '查看本章已保存的笔记（全部 / 节选），可打印'
  && !zh.noteViewHint.includes('全程') && !zh.noteViewHint.includes('精品'))
ok('en labels follow the same rename',
  en.noteViewFull === 'All' && en.noteViewPolished === 'Excerpts'
  && en.noteViewHint === 'Read this chapter’s saved notes (all / excerpts); printable')
ok('the internal projection ids are unchanged',
  JSON.stringify(notes.NOTE_VIEWS) === JSON.stringify(['full', 'polished']))
ok('the gallery copy names 本章图库 in zh and a chapter gallery in en',
  zh.figureGallery === '本章图库' && zh.figureGalleryHint !== ''
  && en.figureGallery !== '' && en.figureGalleryHint !== ''
  && en.figureGallery !== zh.figureGallery)
ok('zh and en keep the same key set',
  Object.keys(zh).sort().join('|') === Object.keys(en).sort().join('|'),
  { zh: Object.keys(zh).length, en: Object.keys(en).length })

/* ------------------------------------------- note stage: real rendering -- */

const stageOff = renderToStaticMarkup(createElement(notes.NoteViewStage, {
  bookId: 'book-1', code: 'c01', fill: false, active: true,
}))
ok('without the add-on the note stage draws 全部 / 节选 and no gallery entry',
  stageOff.includes('>全部</button>') && stageOff.includes('>节选</button>')
  && !stageOff.includes('本章图库') && !stageOff.includes('md-note-gallery')
  && !stageOff.includes('全程') && !stageOff.includes('精品'), stageOff.slice(0, 600))

const stageOn = renderToStaticMarkup(createElement(notes.NoteViewStage, {
  bookId: 'book-1', code: 'c01', fill: false, active: true, figureAddon: true,
}))
ok('with the add-on the note stage offers 本章图库 beside 节选',
  stageOn.includes('>本章图库</button>') && stageOn.includes('md-note-gallery')
  && stageOn.includes(zh.figureGalleryHint)
  && stageOn.indexOf('>节选</button>') >= 0
  && stageOn.indexOf('>节选</button>') < stageOn.indexOf('>本章图库</button>'),
  stageOn.slice(0, 700))
ok('the stage gallery entry is inside the view-switch group, not the print corner',
  /md-reader-modes[^>]*>[\s\S]*?>节选<\/button>[\s\S]*?md-note-gallery[\s\S]*?<\/div>/u.test(stageOn),
  stageOn.slice(stageOn.indexOf('md-note-stage-bar'), stageOn.indexOf('md-note-stage-bar') + 700))
const paneStageOn = renderToStaticMarkup(createElement(notes.NoteViewStage, {
  bookId: 'book-1', code: 'c01', fill: true, active: true, figureAddon: true,
}))
ok('the split pane stage (fill) renders the same gallery entry',
  paneStageOn.includes('>本章图库</button>') && paneStageOn.includes('md-note-gallery')
  && paneStageOn.indexOf('>节选</button>') < paneStageOn.indexOf('>本章图库</button>'))
const stageExplicitOff = renderToStaticMarkup(createElement(notes.NoteViewStage, {
  bookId: 'book-1', code: 'c01', fill: true, active: true, figureAddon: false,
}))
ok('an explicit closed gate keeps the split pane stage clean too',
  !stageExplicitOff.includes('本章图库') && stageExplicitOff.includes('>节选</button>'))

/* ------------------------------------------ floating panel: same gate -- */

const panelOff = renderToStaticMarkup(createElement(notes.NoteViewPanel, {
  bookId: 'book-1', code: 'c01', onClose: () => {},
}))
ok('the floating notes panel hides the gallery entry while the add-on is off',
  panelOff.includes('md-note-view-panel') && panelOff.includes('>全部</button>')
  && panelOff.includes('>节选</button>') && !panelOff.includes('本章图库'),
  panelOff.slice(0, 500))

const panelOn = renderToStaticMarkup(createElement(notes.NoteViewPanel, {
  bookId: 'book-1', code: 'c01', onClose: () => {}, figureAddon: true,
}))
ok('the floating notes panel shows 本章图库 beside 节选 with the add-on on',
  panelOn.includes('>本章图库</button>') && panelOn.includes('md-note-gallery')
  && panelOn.indexOf('>节选</button>') < panelOn.indexOf('>本章图库</button>'),
  panelOn.slice(0, 700))

const buttonClosedOn = renderToStaticMarkup(createElement(notes.NoteViewButton, {
  bookId: 'book-1', code: 'c01', open: false, onToggle: () => {}, review: false, figureAddon: true,
}))
ok('a closed note entry renders no 本章图库 before its panel opens',
  !buttonClosedOn.includes('本章图库'), buttonClosedOn.slice(0, 400))

const buttonOpenOff = renderToStaticMarkup(createElement(notes.NoteViewButton, {
  bookId: 'book-1', code: 'c01', open: true, onToggle: () => {}, review: false,
}))
ok('the note entry forwards the closed gate into its open panel',
  buttonOpenOff.includes('md-note-view-panel') && !buttonOpenOff.includes('本章图库'),
  buttonOpenOff.slice(0, 500))

const buttonOpenOn = renderToStaticMarkup(createElement(notes.NoteViewButton, {
  bookId: 'book-1', code: 'c01', open: true, onToggle: () => {}, review: false, figureAddon: true,
}))
ok('the note entry forwards the open gate into its open panel',
  buttonOpenOn.includes('md-note-view-panel') && buttonOpenOn.includes('>本章图库</button>'),
  buttonOpenOn.slice(0, 700))

/* ------------------------------------ the gallery entry's click contract -- */

dispatched.length = 0
const galleryButton = findElements(notes.FigureGalleryButton({ bookId: 'book-1', code: 'c01' }), node =>
  typeof node.props.onClick === 'function' && String(node.props.className).includes('md-note-gallery'))
ok('the gallery entry is one button carrying its hint title',
  galleryButton.length === 1 && galleryButton[0].props.title === zh.figureGalleryHint
  && galleryButton[0].props.children === '本章图库', galleryButton.map(node => node.props))

galleryButton[0].props.onClick()
ok('pressing 本章图库 dispatches the shared extension event once',
  dispatched.length === 1 && dispatched[0].type === EXTENSION_ACTION_EVENT
  && dispatched[0].type === 'pdfdesk:extension-action', dispatched.map(event => event.type))
const galleryDetail = dispatched.length === 1 ? dispatched[0].detail : null
ok('the gallery click names ext-math-figure-gallery with book/code and an empty address',
  isDeepStrictEqual(galleryDetail, {
    action: 'ext-math-figure-gallery',
    bookId: 'book-1',
    code: 'c01',
    address: '',
    text: '本章图库',
  }), galleryDetail)
ok('the gallery detail carries exactly the five contract fields',
  galleryDetail !== null
  && JSON.stringify(Object.keys(galleryDetail).sort()) === JSON.stringify(['action', 'address', 'bookId', 'code', 'text']),
  galleryDetail === null ? null : Object.keys(galleryDetail))

ok('figureGalleryDetail normalizes missing ids to empty strings',
  isDeepStrictEqual(notes.figureGalleryDetail(undefined, null), {
    action: 'ext-math-figure-gallery', bookId: '', code: '', address: '', text: '本章图库',
  }))

const realWindow = globalThis.window
delete globalThis.window
ok('without a window the gallery click is a safe no-op', notes.openFigureGallery('book-1', 'c01') === false)
globalThis.window = realWindow

/* --------------------------------------------- stale HTML cache guard -- */

notes.clearNoteHtmlCache()
const fetched = []
const transport = async (method, path) => {
  fetched.push(path)
  return { ok: true, status: 200, text: `<p>page ${fetched.length}</p>` }
}
ok('the first sync records the add-on state without dropping anything',
  notes.syncNoteHtmlFigureAddon(true) === false)
const cachedPage = await notes.fetchNoteHtml('book-g', 'c01', 'full', { request: transport })
ok('the page is cached normally', cachedPage === '<p>page 1</p>' && fetched.length === 1)
ok('the same add-on state keeps the memory cache',
  notes.syncNoteHtmlFigureAddon(true) === false
  && await notes.fetchNoteHtml('book-g', 'c01', 'full', { request: transport }) === cachedPage
  && fetched.length === 1, fetched)
ok('a changed add-on state reports that old pages were dropped',
  notes.syncNoteHtmlFigureAddon(false) === true)
const afterFlip = await notes.fetchNoteHtml('book-g', 'c01', 'full', { request: transport })
ok('after the flip the page is read from the Host again',
  afterFlip === '<p>page 2</p>' && fetched.length === 2, { afterFlip, fetched })
ok('the flipped state is then remembered for the next page',
  notes.syncNoteHtmlFigureAddon(false) === false
  && await notes.fetchNoteHtml('book-g', 'c01', 'full', { request: transport }) === afterFlip
  && fetched.length === 2)
notes.clearNoteHtmlCache()
ok('clearing the cache resets the add-on stamp too',
  notes.syncNoteHtmlFigureAddon(false) === false)

/* ----------------------------------------------- figure model preference -- */

ok('AI_CHOICE_KEYS registers the figure choice under pdfdesk:ai:figure',
  AI_CHOICE_KEYS.figure === 'pdfdesk:ai:figure'
  && AI_CHOICE_KEYS.translate === 'pdfdesk:ai:translate' && AI_CHOICE_KEYS.session === 'pdfdesk:ai:session')

store.delete('pdfdesk:ai:figure')
ok('no stored figure choice reads as follow', isDeepStrictEqual(readAiChoice('figure'), { mode: 'follow' }))

writeAiChoice('figure', { mode: 'pinned', provider: 'deepseek', model: 'deepseek-chat' })
ok('a pinned figure choice is written to pdfdesk:ai:figure',
  store.get('pdfdesk:ai:figure') === JSON.stringify({ mode: 'pinned', provider: 'deepseek', model: 'deepseek-chat' }),
  store.get('pdfdesk:ai:figure'))
ok('a pinned figure choice reads back',
  isDeepStrictEqual(readAiChoice('figure'), { mode: 'pinned', provider: 'deepseek', model: 'deepseek-chat' }))

writeAiChoice('figure', { mode: 'follow' })
ok('follow is stored as the follow shape',
  store.get('pdfdesk:ai:figure') === JSON.stringify({ mode: 'follow' }), store.get('pdfdesk:ai:figure'))
ok('follow reads back as follow', isDeepStrictEqual(readAiChoice('figure'), { mode: 'follow' }))

store.set('pdfdesk:ai:figure', JSON.stringify({ mode: 'pinned', provider: 'deepseek', model: '' }))
ok('a half-pinned figure choice falls back to follow', isDeepStrictEqual(readAiChoice('figure'), { mode: 'follow' }))
store.set('pdfdesk:ai:figure', '{not json')
ok('an unreadable figure choice falls back to follow', isDeepStrictEqual(readAiChoice('figure'), { mode: 'follow' }))
store.delete('pdfdesk:ai:figure')

/* ------------------------------------------- the AI rows and 绘图 row -- */

ok('without the add-on the AI rows are only 整章翻译 and 阅读器会话',
  aiModelRows([]).map(row => row.kind).join(',') === 'translate,session')
ok('without the add-on nothing mentions 绘图 in the row set',
  aiModelRows(MATH_FIGURE_OFF).every(row => row.kind !== 'figure' && !row.label.includes('绘图')))
ok('with math-figure installed and enabled the 绘图 row joins them in order',
  aiModelRows(MATH_FIGURE_ON).map(row => row.kind).join(',') === 'translate,session,figure')

const figureRow = aiModelRows(MATH_FIGURE_ON)[2]
ok('the figure row is labelled 绘图 and carries the call-time note key',
  figureRow.label === '绘图' && figureRow.hintKey === 'settingsAiFigureHint'
  && figureRow.imagesOnly === false, figureRow)
ok('the note explains that drawing calls a model only on a click and stores drafts in the chapter gallery (zh)',
  zh.settingsAiFigureHint.includes('点击生成') && zh.settingsAiFigureHint.includes('修改')
  && zh.settingsAiFigureHint.includes('调用模型') && zh.settingsAiFigureHint.includes('本章图库'),
  zh.settingsAiFigureHint)
ok('the note says the same in en',
  en.settingsAiFigureHint.includes('model') && en.settingsAiFigureHint.includes('generate')
  && en.settingsAiFigureHint.includes('revise') && en.settingsAiFigureHint.includes('gallery'),
  en.settingsAiFigureHint)

const CATALOG = {
  providers: [
    {
      id: 'deepseek',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-chat', name: 'DeepSeek Chat', modalities: ['text'] },
        { id: 'deepseek-vision', name: 'DeepSeek Vision', modalities: ['text', 'image'] },
      ],
    },
    { id: 'empty', name: 'Empty', models: [] },
  ],
  default: { provider: 'deepseek', model: 'deepseek-chat' },
  failures: [],
}
const renderRow = choice => renderToStaticMarkup(createElement(AiModelRow, {
  row: figureRow, catalog: CATALOG, choice, onChoose: () => {},
}))

const followHtml = renderRow({ mode: 'follow' })
ok('the 绘图 row renders its label, follow state and note',
  followHtml.includes('>绘图</span>') && followHtml.includes('跟随 DSH 默认：开')
  && followHtml.includes(zh.settingsAiFigureHint), followHtml)
ok('following selects the live DSH default in the model select',
  /<option value="deepseek\|deepseek-chat"[^>]*selected=""/u.test(followHtml)
  && followHtml.includes('aria-label="绘图"'), followHtml)
ok('the 绘图 row offers text-only models as well as image-capable ones',
  followHtml.includes('value="deepseek|deepseek-chat"') && followHtml.includes('value="deepseek|deepseek-vision"'))

const pinnedHtml = renderRow({ mode: 'pinned', provider: 'deepseek', model: 'deepseek-vision' })
ok('a pinned 绘图 choice turns the follow switch off and selects the pin',
  pinnedHtml.includes('跟随 DSH 默认：关')
  && /<option value="deepseek\|deepseek-vision"[^>]*selected=""/u.test(pinnedHtml)
  && !/<option value="deepseek\|deepseek-chat"[^>]*selected=""/u.test(pinnedHtml), pinnedHtml)

const offRowHtml = renderToStaticMarkup(createElement(AiModelRow, {
  row: aiModelRows([])[0], catalog: CATALOG, choice: { mode: 'follow' }, onChoose: () => {},
}))
ok('the ordinary rows do not gain the 绘图 note',
  !offRowHtml.includes('绘图') && !offRowHtml.includes(zh.settingsAiFigureHint)
  && offRowHtml.includes('整章翻译'), offRowHtml)

/* ------------------------------- following / pinning through the real row -- */

const chooseLog = []
const choose = (kind, choice) => {
  writeAiChoice(kind, choice)
  chooseLog.push({ kind, choice })
}
const followTree = AiModelRow({ row: figureRow, catalog: CATALOG, choice: { mode: 'follow' }, onChoose: choose })
const followButton = findElements(followTree, node =>
  node.props !== undefined && node.props.title === zh.settingsAiFollowHint
  && typeof node.props.onClick === 'function')
ok('the rendered 绘图 row has one follow toggle', followButton.length === 1)

followButton[0].props.onClick()
ok('pressing follow while following pins the DSH default to pdfdesk:ai:figure',
  chooseLog.length === 1 && isDeepStrictEqual(chooseLog[0], {
    kind: 'figure', choice: { mode: 'pinned', provider: 'deepseek', model: 'deepseek-chat' },
  }), chooseLog)
ok('the pinned default lands in the stored figure key',
  isDeepStrictEqual(readAiChoice('figure'), { mode: 'pinned', provider: 'deepseek', model: 'deepseek-chat' }))

const pinnedTree = AiModelRow({
  row: figureRow, catalog: CATALOG,
  choice: { mode: 'pinned', provider: 'deepseek', model: 'deepseek-vision' }, onChoose: choose,
})
const pinnedButton = findElements(pinnedTree, node =>
  node.props !== undefined && node.props.title === zh.settingsAiFollowHint
  && typeof node.props.onClick === 'function')
pinnedButton[0].props.onClick()
ok('pressing follow while pinned returns the figure choice to follow',
  chooseLog.length === 2 && isDeepStrictEqual(chooseLog[1], { kind: 'figure', choice: { mode: 'follow' } }),
  chooseLog[1])
ok('following again stores the follow shape under pdfdesk:ai:figure',
  store.get('pdfdesk:ai:figure') === JSON.stringify({ mode: 'follow' }), store.get('pdfdesk:ai:figure'))

const select = findElements(followTree, node => node.type === 'select')
ok('the rendered 绘图 row has one model select', select.length === 1)
select[0].props.onChange({ target: { value: 'deepseek|deepseek-vision' } })
ok('picking a model pins that provider/model for the figure choice',
  chooseLog.length === 3 && isDeepStrictEqual(chooseLog[2], {
    kind: 'figure', choice: { mode: 'pinned', provider: 'deepseek', model: 'deepseek-vision' },
  }), chooseLog[2])
ok('the picked figure model is stored in pdfdesk:ai:figure',
  isDeepStrictEqual(readAiChoice('figure'), { mode: 'pinned', provider: 'deepseek', model: 'deepseek-vision' }))

const noDefaultLog = []
const noDefaultTree = AiModelRow({
  row: figureRow,
  catalog: { ...CATALOG, default: null },
  choice: { mode: 'follow' },
  onChoose: (kind, choice) => noDefaultLog.push({ kind, choice }),
})
const noDefaultButton = findElements(noDefaultTree, node =>
  node.props !== undefined && node.props.title === zh.settingsAiFollowHint
  && typeof node.props.onClick === 'function')
noDefaultButton[0].props.onClick()
ok('following with no DSH default is a no-op instead of pinning an empty model',
  noDefaultLog.length === 0, noDefaultLog)
const noDefaultHtml = renderToStaticMarkup(createElement(AiModelRow, {
  row: figureRow,
  catalog: { ...CATALOG, default: null },
  choice: { mode: 'follow' },
  onChoose: () => {},
}))
ok('a missing DSH default leaves the 绘图 select on the explanatory empty option',
  noDefaultHtml.includes(zh.settingsAiNoDefault) && noDefaultHtml.includes('value=""'), noDefaultHtml)

/* --------------------------------------------------------- pane wiring -- */

const page = read('src/client/app/use-workbench.js')
ok('the page exposes the add-on rows to every pane through paneProps (unchanged key)',
  /const paneProps = \{[\s\S]{0,400}?\n\s+addons,/u.test(page))

const pane = read('src/client/app/panes/reader.js')
ok('the reader pane imports the one add-on gate',
  pane.includes("import { figureAddonAvailable } from '../../features/settings/addons.js'"))
ok('the reader pane reads addons from paneProps and derives the gate',
  pane.includes('const figureAddon = figureAddonAvailable(addons)')
  && /function ReaderPaneBody\(paneProps\) \{[\s\S]{0,300}?\n\s+addons,/u.test(pane))
const stageAt = pane.indexOf('h(NoteViewStage, {')
const splitAt = pane.indexOf('h(SplitWorkspace, {')
const readerAt = pane.indexOf('h(ReaderView, {')
ok('the single-column notebook stage receives figureAddon',
  stageAt >= 0 && pane.slice(stageAt, stageAt + 1000).includes('figureAddon,'))
ok('the split workspace receives figureAddon',
  splitAt >= 0 && pane.slice(splitAt, splitAt + 900).includes('figureAddon,'))
ok('the single-column reader bar receives figureAddon',
  readerAt >= 0 && pane.slice(readerAt, readerAt + 1600).includes('figureAddon,'))

const reader = read('src/client/features/reader/reader.js')
const readerEntryAt = reader.lastIndexOf('h(NoteViewButton, {')
ok('the 100% reader bar forwards figureAddon to the notes entry',
  readerEntryAt >= 0 && reader.slice(readerEntryAt, readerEntryAt + 500).includes('figureAddon: props.figureAddon === true'))
ok('the reader view documents its figureAddon prop',
  /function ReaderView\(props\)[\s\S]{0,200}?figureAddon\?: boolean/u.test(reader)
  || reader.includes('figureAddon?: boolean'))

const split = read('src/client/features/workspace/split.js')
const splitStageAt = split.indexOf('h(NoteViewStage, {')
const sideViewAt = split.indexOf('h(SidePdfView, {')
ok('the split notebook stage receives figureAddon',
  splitStageAt >= 0 && split.slice(splitStageAt, splitStageAt + 500).includes('figureAddon: props.figureAddon === true'))
ok('the split PDF pane forwards figureAddon to its notes row',
  sideViewAt >= 0 && split.slice(sideViewAt, sideViewAt + 2000).includes('figureAddon: props.figureAddon === true'))
ok('both split panes receive figureAddon from SplitWorkspace',
  (split.match(/figureAddon: props\.figureAddon === true/gu) ?? []).length >= 4,
  (split.match(/figureAddon: props\.figureAddon === true/gu) ?? []).length)

const side = read('src/client/features/reader/side.js')
const sideEntryAt = side.indexOf('h(NoteViewButton, {')
ok('the side notes row forwards figureAddon to its view entry',
  sideEntryAt >= 0 && side.slice(sideEntryAt, sideEntryAt + 1000).includes('figureAddon: props.figureAddon === true'))

const viewText = read('src/client/features/notes/view.js')
ok('the floating panel is handed figureAddon by its entry',
  /h\(NoteViewPanel, \{[\s\S]{0,260}?figureAddon: props\.figureAddon === true/u.test(viewText))
ok('the stage and panel both gate the entry on props.figureAddon and reuse one button',
  (viewText.match(/props\.figureAddon === true/gu) ?? []).length >= 3
  && (viewText.match(/h\(FigureGalleryButton, \{ bookId, code \}\)/gu) ?? []).length === 2)
ok('the stage and panel drop cached pages when the add-on state changes',
  viewText.includes('syncNoteHtmlFigureAddon(figureAddon)')
  && (viewText.match(/syncNoteHtmlFigureAddon\(figureAddon\)/gu) ?? []).length === 2
  && viewText.includes('[figureAddon, bookId, code]'))
ok('the gallery entry uses the shared extension event constant, not a literal',
  viewText.includes("import { EXTENSION_ACTION_EVENT, NOTEBOOK_CHANGED_EVENT } from '../../shared/events.js'")
  && viewText.includes('new CustomEvent(EXTENSION_ACTION_EVENT')
  && !viewText.includes("'pdfdesk:extension-action'"))

/* ----------------------------------------------------- settings wiring -- */

const dialog = read('src/client/features/settings/dialog.js')
ok('the AI tab imports the add-on gate',
  dialog.includes("import { figureAddonAvailable } from './addons.js'"))
ok('the AI rows builder only adds 绘图 when the add-on is installed and enabled',
  /function aiModelRows\(addons\) \{[\s\S]{0,700}?if \(figureAddonAvailable\(addons\)\) \{[\s\S]{0,220}?kind: 'figure'[\s\S]{0,120}?hintKey: 'settingsAiFigureHint'/u.test(dialog),
  dialog.slice(dialog.indexOf('function aiModelRows(addons)'), dialog.indexOf('function aiModelRows(addons)') + 800))
ok('the settings dialog reads the stored figure choice',
  dialog.includes("figure: readAiChoice('figure')"))
ok('the AI tab renders rows through AiModelRow, so 绘图 gets the same follow/pin controls',
  dialog.includes('const aiRows = aiModelRows(props.addons)')
  && dialog.includes('...aiRows.map(row => h(AiModelRow, {')
  && dialog.includes('onChoose: chooseAi,'))
ok('choosing a model writes the choice through writeAiChoice and notifies the page',
  dialog.includes('const chooseAi = (kind, choice) => {')
  && dialog.includes('writeAiChoice(kind, choice)')
  && dialog.includes('if (typeof props.onAiChange === \'function\') props.onAiChange()'))
ok('AiModelRow offers follow and pinned writes through onChoose(row.kind, ...)',
  dialog.includes('onChoose(row.kind, { mode: \'follow\' })')
  && dialog.includes('mode: \'pinned\',\n                  provider: catalog.default.provider,')
  && dialog.includes('onChoose(row.kind, { mode: \'pinned\', provider: parts[0], model: parts[1] })'))
ok('the call-time note is rendered only for rows that carry hintKey',
  dialog.includes('row.hintKey === undefined ? null : h(\'p\', { className: \'md-settings-note\' }, format(row.hintKey))'))
ok('the settings dialog exports the row and row list for the plain-Node render',
  /export \{[\s\S]{0,120}?AiModelRow,[\s\S]{0,120}?aiModelRows,/u.test(dialog))

const workbench = read('src/client/app/use-workbench.js')
ok('opening Settings re-reads the add-on list (install/enable/disable is seen)',
  workbench.includes('refreshAddons,') && workbench.includes('void refreshAddons()')
  && workbench.includes('[settingsOpen, refreshAddons]'))

/* -------------------------------------------------------------- locale -- */

ok('the new locale keys keep the six-space dictionary shape in both tables',
  (read('src/client/shared/locale.js').match(/^ {6}figureGallery: '/gmu) ?? []).length === 2
  && (read('src/client/shared/locale.js').match(/^ {6}settingsAiFigure: '/gmu) ?? []).length === 2)
ok('the old labels do not survive in the note-view copy',
  !zh.noteViewFull.includes('全程') && !zh.noteViewPolished.includes('精品')
  && !en.noteViewHint.includes('full / polished'))

delete globalThis.window

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`ILLUSTRATION GATING FAILED (${failures})`)
  process.exit(1)
}
console.log('illustration gating ok')
