/**
 * Unified chapter textbook-exercise entry + reserved tab wiring (2026-12-19).
 *
 *   node test/chapter-exercise-gating.test.mjs
 *
 * 章节习题 is core UI, independent of the optional illustration add-on:
 *   - the chapter page's 习题 row is the single 「课本习题」 entry, which opens
 *     the reserved html tab (no 生成习题 / old exercise-product quick-open row);
 *   - `artifactHtmlUrl` maps the reserved name to the chapter route, and the
 *     tab/page title is 课本习题;
 *   - an exercise link (`open-exercise` / old picker acts) resolves to the
 *     reserved tab instead of an old product page / old picker;
 *   - `pdfdesk:bank-view` remembers the new section/question views by id.
 * The opt-in flag may still be passed down, but it never hides the entry nor
 * folds old artifacts. Note rows synthesized by the canonical collector use a
 * reserved link; real/custom product stems still open their own old HTML.
 *
 * Plain Node: `react-dom/server` renders the real ChapterEntries / BookSheet;
 * the browser-only seams are pinned on source. No real library or network.
 *
 * @module dsh-pdf-workbench/test/chapter-exercise-gating
 */
import { readFileSync } from 'node:fs'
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

const read = relative => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8')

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
const { figureAddonAvailable } = await import('../src/client/features/settings/addons.js')
const textbook = await import('../src/client/shared/textbook.js')
const { artifactHtmlUrl } = await import('../src/client/shared/api.js')
const { tabLabel, tabDisplayOf } = await import('../src/client/features/workspace/tabs.js')
const { registerAddressFrame, readActMessage, resetAddressFrames, exerciseTabOf } = await import('../src/client/features/workspace/address-bridge.js')
const { normalizeBankView } = await import('../src/client/features/workspace/html-view.js')
const { ChapterEntries } = await import('../src/client/features/artifacts/artifacts.js')
const { BookSheet } = await import('../src/client/features/env/diagnostics.js')
const events = await import('../src/client/shared/events.js')

const MATH_FIGURE_ON = [{ key: 'math-figure', package: 'dsh-math-figure', installed: true, enabled: true }]
const MATH_FIGURE_OFF = [{ key: 'math-figure', package: 'dsh-math-figure', installed: true, enabled: false }]

/* ------------------------------------------------------------ the gate -- */
ok('the text book tab identity is the one shared constant',
  textbook.TEXTBOOK_EXERCISES_TAB === '__textbook-exercises__'
  && textbook.TEXTBOOK_EXERCISES_LABEL === '章节习题'
  && textbook.CHAPTER_EXERCISES_PATH === '/pdfdesk/chapter-exercises')
ok('the client gate is the same figureAddonAvailable condition as the other illustration surfaces',
  figureAddonAvailable(MATH_FIGURE_ON) === true && figureAddonAvailable(MATH_FIGURE_OFF) === false
  && figureAddonAvailable(undefined) === false)

/* -------------------------------------------------------- reserved URLs -- */
ok('artifactHtmlUrl maps the reserved tab to the chapter route, with the same theme rule',
  artifactHtmlUrl('代数学基础', 'c02', textbook.TEXTBOOK_EXERCISES_TAB)
    === '/pdfdesk/chapter-exercises?book=%E4%BB%A3%E6%95%B0%E5%AD%A6%E5%9F%BA%E7%A1%80&code=c02'
  && artifactHtmlUrl('b', 'c', textbook.TEXTBOOK_EXERCISES_TAB, 'dark') === '/pdfdesk/chapter-exercises?book=b&code=c&theme=dark'
  && artifactHtmlUrl('b', 'c', textbook.TEXTBOOK_EXERCISES_TAB, 'light') === '/pdfdesk/chapter-exercises?book=b&code=c&theme=light'
  && artifactHtmlUrl('b', 'c', textbook.TEXTBOOK_EXERCISES_TAB, 'sepia') === '/pdfdesk/chapter-exercises?book=b&code=c')
ok('every other artifact name still goes to artifact-html exactly as before',
  artifactHtmlUrl('b', 'c', '第一章 习题一 解答.html')
    === '/pdfdesk/artifact-html?book=b&code=c&name=%E7%AC%AC%E4%B8%80%E7%AB%A0%20%E4%B9%A0%E9%A2%98%E4%B8%80%20%E8%A7%A3%E7%AD%94.html'
  && artifactHtmlUrl('b', 'c', 'x.html', 'dark') === '/pdfdesk/artifact-html?book=b&code=c&name=x.html&theme=dark')

/* -------------------------------------------------------------- titles -- */
ok('the reserved html tab is titled 章节习题 in the strip and on the page',
  tabLabel({ kind: 'html', name: textbook.TEXTBOOK_EXERCISES_TAB }, '第二章') === '章节习题'
  && tabDisplayOf({ kind: 'html', name: textbook.TEXTBOOK_EXERCISES_TAB }, { bookId: 'b', code: 'c', title: '第二章', bookTitle: '一本书' }, []).title === '章节习题')
ok('an old product tab keeps its short product title',
  tabLabel({ kind: 'html', name: '一本书 第二章 习题一 解答.html' }, '第二章') === '一本书 第二章 习题一 解答'
  && tabDisplayOf({ kind: 'html', name: '一本书 第二章 习题一 解答.html' }, { bookId: 'b', code: 'c', title: '第二章', bookTitle: '一本书' }, []).title === '习题一 解答')

/* ----------------------------------------------------- link resolution -- */
const products = [{ kind: 'html', name: 'a.html' }, { kind: 'html', name: 'b.html' }]
ok('legacy and user/custom product stems always open their own old HTML page; the add-on flag no longer hijacks them',
  JSON.stringify(exerciseTabOf(products, 'a')) === JSON.stringify({ kind: 'html', name: 'a.html' })
  && JSON.stringify(exerciseTabOf(products, 'a', true)) === JSON.stringify({ kind: 'html', name: 'a.html' })
  && exerciseTabOf(products, 'zzz') === null && exerciseTabOf([], 'a') === null)
const textbookNoteLink = textbook.textbookExerciseLink('s-2.2')
ok('a canonical note exercise row uses a unique reserved-prefix link that opens the one 章节习题 tab',
  textbookNoteLink !== textbook.textbookExerciseLink('s-2.3')
  && textbook.isTextbookExerciseLink(textbookNoteLink)
  && JSON.stringify(exerciseTabOf(products, textbookNoteLink)) === JSON.stringify({ kind: 'html', name: textbook.TEXTBOOK_EXERCISES_TAB })
  && JSON.stringify(exerciseTabOf([], textbookNoteLink)) === JSON.stringify({ kind: 'html', name: textbook.TEXTBOOK_EXERCISES_TAB })
  && JSON.stringify(exerciseTabOf([], textbook.TEXTBOOK_EXERCISES_TAB)) === JSON.stringify({ kind: 'html', name: textbook.TEXTBOOK_EXERCISES_TAB }))

/* ------------------------------------------- new page's act scope shape -- */
resetAddressFrames()
const frame = { postMessage() {} }
registerAddressFrame(frame, { kind: 'html', bookId: 'book1', code: 'c01' })
const eventOf = (data, source = frame) => ({ source, data })
const scoped = readActMessage(eventOf({
  type: 'pdfdesk:act', action: 'exercise-solve', address: 'thm-exr-3', text: '习题二',
  exercises: 'thm-exr-3', group: 'thm-exr-3,thm-exr-4,thm-exr-5', bookId: 'book1', code: 'c01',
}), frame)
ok('the page act carries the pressed address as the solving scope and the whole section as group',
  scoped !== null && scoped.action === 'exercise-solve' && scoped.address === 'thm-exr-3'
  && scoped.exercises === 'thm-exr-3' && scoped.group === 'thm-exr-3,thm-exr-4,thm-exr-5'
  && scoped.text === '习题二', scoped)
const noGroup = readActMessage(eventOf({
  type: 'pdfdesk:act', action: 'exercise-solve', address: 'thm-exr-3', text: '习题二', exercises: 'thm-exr-3',
}), frame)
ok('an old act without group keeps exactly the old key shape (no group key)',
  noGroup !== null && noGroup.group === undefined
  && JSON.stringify(Object.keys(noGroup)) === '["action","address","text","block","blocks","link","pages","answer","exercises"]', noGroup)
const badGroup = readActMessage(eventOf({
  type: 'pdfdesk:act', action: 'exercise-solve', address: 'thm-exr-3', text: '习题二', exercises: 'thm-exr-3', group: 'bad address',
}), frame)
ok('a malformed group is dropped and the act is kept', badGroup !== null && badGroup.group === undefined && badGroup.action === 'exercise-solve')
resetAddressFrames()

/* --------------------------------------------------- bank-view memory -- */
ok('the section view is now a remembered bank view; bad ids are refused',
  JSON.stringify(normalizeBankView({ view: 'section', sectionId: 's-2.2' })) === '{"view":"section","sectionId":"s-2.2"}'
  && normalizeBankView({ view: 'section', sectionId: '<script>' }) === null
  && normalizeBankView({ view: 'section' }) === null)
const questionView = normalizeBankView({
  view: 'question', index: 4, tab: '', waiting: false, beforeSame: '', beforeSteps: '',
  address: 'thm-exr-1-s2.3', sectionId: 's-2.2',
})
ok('the question view remembers its address and section and keeps the old fields',
  questionView !== null && questionView.view === 'question' && questionView.index === 4
  && questionView.address === 'thm-exr-1-s2.3' && questionView.sectionId === 's-2.2'
  && questionView.tab === '' && questionView.waiting === false, questionView)
ok('the old question view shape is byte-identical when no new fields are present',
  JSON.stringify(normalizeBankView({ view: 'question', index: 3, tab: 'steps', waiting: true, beforeSame: 'ABC123', beforeSteps: 'x' }))
    === '{"view":"question","index":3,"tab":"steps","waiting":true,"beforeSame":"abc123","beforeSteps":""}'
  && normalizeBankView({ view: 'question', index: -1 }) === null
  && normalizeBankView({ view: 'question', index: 5001 }) === null)
ok('a question view may be restored by address alone; a malformed address is dropped, not trusted',
  normalizeBankView({ view: 'question', address: 'thm-exr-1' })?.address === 'thm-exr-1'
  && normalizeBankView({ view: 'question', index: 2, address: '<img onerror=x>' })?.address === undefined)

/* ------------------------------------------------ ChapterEntries render -- */
const chapter = { code: 'c01', title: '第二章', file: 'book1_c01_p1-3', pages: '1-3' }
const exerciseItems = [
  { name: '一本书 第二章 习题一 解答.html', kind: 'html', size: 10, mtime: 1000 },
  { name: '一本书 第二章 习题一 解答.md', kind: 'text', size: 10, mtime: 1000 },
]
const baseEntries = {
  bookId: 'book1', bookTitle: '一本书', chapter, code: 'c01',
  state: { phase: 'ready', items: exerciseItems },
  onOpen() {}, onNewSession() {}, onOpenNotebook() {}, onRetry() {}, onReload() {},
  onRender() {}, onPrint() {}, onTrashArtifact() {}, onReveal() {}, onCopyPath() {},
  registerRef() {}, registerFileRef() {}, sessionIndex: { loaded: true, knownIds: new Set(), byChapter: new Map() },
}
const entriesOff = renderToStaticMarkup(createElement(ChapterEntries, baseEntries))
const entriesOn = renderToStaticMarkup(createElement(ChapterEntries, { ...baseEntries, figureAddon: true }))
ok('gate off: ChapterEntries still shows the one 章节习题 entry, not per-section quick rows',
  entriesOff.includes('data-chapter-entry="exercises"') && entriesOff.includes('md-chapter-exercise-textbook')
  && entriesOff.includes('>章节习题</button>') && !entriesOff.includes('md-chapter-exercise-open')
  && !entriesOff.includes('md-chapter-exercise-start'),
  entriesOff.slice(entriesOff.indexOf('data-chapter-entry="exercises"'), entriesOff.indexOf('data-chapter-entry="exercises"') + 400))
ok('gate on: the 习题 row is the same single 章节习题 entry — no old quick-open row, no 生成习题',
  entriesOn.includes('data-chapter-entry="exercises"') && entriesOn.includes('md-chapter-exercise-textbook')
  && entriesOn.includes('>章节习题</button>')
  && !entriesOn.includes('md-chapter-exercise-open') && !entriesOn.includes('md-chapter-exercise-start')
  && !entriesOn.includes(zh.chapterExerciseGenerate),
  entriesOn.slice(entriesOn.indexOf('data-chapter-entry="exercises"'), entriesOn.indexOf('data-chapter-entry="exercises"') + 400))
ok('gate on: the notes entry, historical 过往产物 list and 白纸 group are untouched',
  entriesOn.includes('data-chapter-entry="notes"') && entriesOn.includes('>笔记</span>')
  && entriesOn.includes('过往产物') && entriesOn.includes('md-chapter-blanks'),
  entriesOn.slice(0, 300))
const entriesNoProducts = { ...baseEntries, state: { phase: 'ready', items: [] } }
const entriesNoProductsOff = renderToStaticMarkup(createElement(ChapterEntries, entriesNoProducts))
const entriesNoProductsOn = renderToStaticMarkup(createElement(ChapterEntries, { ...entriesNoProducts, figureAddon: true }))
ok('both with and without old products, the only exercise entry is 章节习题 (no legacy 生成习题 action)',
  entriesNoProductsOff.includes('md-chapter-exercise-textbook') && !entriesNoProductsOff.includes('md-chapter-exercise-start')
  && entriesNoProductsOn.includes('md-chapter-exercise-textbook') && !entriesNoProductsOn.includes('md-chapter-exercise-start'))
const entriesLoadingOn = renderToStaticMarkup(createElement(ChapterEntries, { ...baseEntries, state: undefined, figureAddon: true }))
ok('the 章节习题 entry does not wait for the artifact list to load',
  entriesLoadingOn.includes('md-chapter-exercise-textbook') && entriesLoadingOn.includes('>章节习题</button>')
  && !entriesLoadingOn.includes('md-chapter-exercise-start'))
const artifactsText = read('src/client/features/artifacts/artifacts.js')
ok('the 章节习题 button opens the reserved html tab through the existing onOpen seam',
  /props\.onOpen\(\{ kind: 'html', name: TEXTBOOK_EXERCISES_TAB \}\)/u.test(artifactsText)
  && /const exerciseBody = textbookEntry/u.test(artifactsText)
  && /h\(ChapterFiles, \{ \.\.\.props, state, title: format\('pastArtifacts'\) \}\)/u.test(artifactsText))

/* ------------------------------------------------------ BookSheet render -- */
const book = { id: 'book1', title: '一本书', chapters: [chapter] }
const sessionIndex = {
  loaded: true,
  knownIds: new Set(),
  records: [],
  byChapter: new Map([['book1|c01', { qa: [], extract: [], exercise: [], general: [] }]]),
}
const sheetProps = {
  book,
  expanded: ['c01'],
  sessionIndex,
  sessionAvailable: true,
  onEnvRequired() {}, onSplit() {}, artifacts: { 'book1|c01': { phase: 'ready', items: exerciseItems } },
  counts: {}, onOpenQuestion() {}, creatingKey: '', creatingMode: '', createError: null,
  onClickRow() {}, onOpenPdf() {}, onNewSession() {}, onOpenSession() {}, onOpenNotebook() {},
  onRetryRename() {}, onOpenArtifact() {}, onRetryArtifacts() {}, onReloadArtifacts() {},
  onCopyPath() {}, registerChapterRef() {}, registerFileRef() {},
  onArchiveSession() {}, onDigest() {}, onTraceProducts() {},
  onRenderArtifact() {}, onTrashArtifact() {}, onRevealArtifact() {}, onPrint() {},
}
let sheetOff = ''
let sheetOn = ''
try {
  sheetOff = renderToStaticMarkup(createElement(BookSheet, sheetProps))
  sheetOn = renderToStaticMarkup(createElement(BookSheet, { ...sheetProps, figureAddon: true }))
} catch (error) {
  ok('BookSheet renders on the server for the gate check', false, String(error && error.message ? error.message : error))
}
if (sheetOff !== '' && sheetOn !== '') {
  ok('gate off: BookSheet shows the unified 章节习题 entry for the expanded chapter',
    sheetOff.includes('md-chapter-exercise-textbook') && sheetOff.includes('>章节习题</button>')
    && !sheetOff.includes('md-chapter-exercise-open'))
  ok('gate on: BookSheet shows the same 章节习题 entry and keeps old products listed',
    sheetOn.includes('md-chapter-exercise-textbook') && sheetOn.includes('>章节习题</button>')
    && !sheetOn.includes('md-chapter-exercise-open') && !sheetOn.includes('md-chapter-exercise-start'))
}

/* ------------------------------------------------ browser-only wiring -- */
const workbench = read('src/client/app/use-workbench.js')
const diagnostics = read('src/client/features/env/diagnostics.js')
const reader = read('src/client/app/panes/reader.js')
const pane = read('src/client/features/chat/pane.js')
const split = read('src/client/features/workspace/split.js')
const eventsSource = read('src/client/shared/events.js')
const client = read('client.js')
ok('use-workbench computes the one figureAddon gate and hands it to BookSheet',
  /import \{ figureAddonAvailable, useAddons \} from '\.\.\/features\/settings\/addons\.js'/u.test(workbench)
  && /const figureAddon = figureAddonAvailable\(addons\)/u.test(workbench)
  && /h\(BookSheet, \{\s*book,[\s\S]{0,420}?figureAddon,/u.test(workbench))
ok('BookSheet forwards figureAddon to ChapterRow and ChapterRow to ChapterEntries',
  (diagnostics.match(/figureAddon: props\.figureAddon === true/gu) ?? []).length === 2)
ok('the reader resolves canonical note links to the reserved tab and keeps legacy solve acts on the picker path',
  /exerciseTabOf\(chatProducts\(entry\), payload\.link\)/u.test(reader)
  && /const openTextbookAt = useCallback/u.test(reader)
  && !/if \(figureAddon && openTextbookAt\(payload\.address\)\) return true/u.test(reader)
  && /function isTextbookSolveAct\(payload\)/u.test(reader)
  && /typeof payload\.exercises === 'string' && payload\.exercises !== ''/u.test(reader)
  && /typeof payload\.group === 'string' && payload\.group !== ''/u.test(reader)
  && /if \(isTextbookSolveAct\(payload\)\) return false/u.test(reader)
  && /if \(frame\.kind !== 'note' && !isTextbookSolveAct\(payload\)\) return/u.test(reader))
ok('the shared html iframe delegates only focus-without-user-activation so real-input heading focus stays accessible without a policy log',
  /sandbox: 'allow-scripts allow-modals'/u.test(split)
  && /allow: 'focus-without-user-activation \*'/u.test(split))
ok('the new answers written by the old chain broadcast the chapter-exercises-changed event; the tab listens',
  /CHAPTER_EXERCISES_CHANGED_EVENT/u.test(pane) && /new CustomEvent\(CHAPTER_EXERCISES_CHANGED_EVENT, \{/u.test(pane)
  && /window\.addEventListener\(CHAPTER_EXERCISES_CHANGED_EVENT, onChanged\)/u.test(split)
  && /win\.postMessage\(\{ type: 'pdfdesk:refresh-bank' \}, '\*'\)/u.test(split)
  && eventsSource.includes("const CHAPTER_EXERCISES_CHANGED_EVENT = 'pdfdesk:chapter-exercises-changed'")
  && Array.isArray(events.CROSS_BUNDLE_EVENTS) && events.CROSS_BUNDLE_EVENTS.includes('pdfdesk:chapter-exercises-changed'))
ok('the built client.js contains the reserved-tab route mapping and identity (client-build guards its hash)',
  client.includes('/pdfdesk/chapter-exercises') && client.includes('__textbook-exercises__')
  && client.includes('CHAPTER_EXERCISES_PATH')
  && client.includes('pdfdesk:chapter-exercises-changed'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAPTER EXERCISE GATING FAILED (${failures})`)
  process.exit(1)
}
console.log('chapter exercise gating ok')
