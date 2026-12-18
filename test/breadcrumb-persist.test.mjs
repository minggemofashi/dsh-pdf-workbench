/**
 * The breadcrumb view must be written, not only remembered (2026-12-18).
 *
 *   node test/breadcrumb-persist.test.mjs
 *
 * Repro: open the PDF workbench → click another Session in the DSH sidebar →
 * click PDF阅读 again (the stored reader reopens) → close the reader (or the
 * restored page has no reader) → click the 书库 breadcrumb. `backToLibraries`
 * used a bare `setWork`, so only the in-memory view became `libraries`; the
 * Host state stayed `view: 'book'`, and the next bootstrap/reload reopened the
 * previous chapter page instead of the library list. The reader's save effect
 * (`features/reader/panel`) only runs when `reader` changes, so with the
 * reader already closed nothing persisted the new view. `goShelf` and
 * `openGroup` had the same bare `setWork` on the other breadcrumbs.
 *
 * This pins the fix behaviorally: each breadcrumb verb must call `commit`
 * (setWork + save, use-workbench.js) with the next view, so the same payload
 * the reader effect would have written is scheduled for the next bootstrap.
 */
import { readFileSync } from 'node:fs'
import { createElement } from 'react'

let renderToStaticMarkup
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the breadcrumb-persist render check needs it')
  process.exit(0)
}

globalThis.window = {
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  addEventListener() {},
  removeEventListener() {},
  setTimeout: () => 0,
  clearTimeout() {},
}

const { useSessionPanel } = await import('../src/client/features/sessions/panel.js')
const { useShelfPanel } = await import('../src/client/features/shelf/panel.js')
const { viewAfterBootstrap } = await import('../src/client/features/artifacts/panel.js')

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const WORK = {
  view: 'book',
  bookId: 'B',
  activeChapter: 'c01',
  expandedByBook: { B: ['c01'] },
}

/* ------------------------------------------------------- 书库 breadcrumb -- */
const commits = []
const commit = next => { commits.push(next) }
const readerRef = { current: { bookId: 'B', code: 'c01' } }
const pendingFocus = { current: 'card:B' }
const touched = { reader: 0, preview: 0, group: 0, selected: 0 }
let sessionPanel = null

function SessionHarness() {
  sessionPanel = useSessionPanel({
    archiveSessionRow: async () => false,
    book: null,
    catalog: null,
    commit,
    createError: null,
    creatingRef: { current: false },
    ensureWorkspaceTarget: async () => null,
    libBusy: false,
    library: null,
    pendingFocus,
    reader: null,
    readerRef,
    refreshSessions: () => {},
    resumeOrCreate: async () => {},
    sessionIndex: { loaded: false },
    setCreateError: () => {},
    setCreatingKey: () => {},
    setCreatingMode: () => {},
    setGroup: () => { touched.group += 1 },
    setLibBusy: () => {},
    setLibError: () => {},
    setPreview: () => { touched.preview += 1 },
    setReader: () => { touched.reader += 1 },
    setSelected: () => { touched.selected += 1 },
    settlePending: async () => 0,
    showNotice: () => {},
    work: WORK,
  })
  return null
}

renderToStaticMarkup(createElement(SessionHarness))
ok('the session panel exposes its breadcrumb verb', sessionPanel !== null && typeof sessionPanel.backToLibraries === 'function')
sessionPanel.backToLibraries()

ok('clicking 书库 commits exactly one view change', commits.length === 1, commits)
ok('the committed view is the library list',
  commits.length === 1 && commits[0].view === 'libraries', commits[0])
ok('the committed view drops the book and its active chapter',
  commits.length === 1 && commits[0].bookId === null && commits[0].activeChapter === null, commits[0])
ok('the rest of the workbench position is carried over',
  commits.length === 1 && commits[0].expandedByBook === WORK.expandedByBook, commits[0])
ok('the reader is closed and its ref cleared',
  touched.reader === 1 && readerRef.current === null, { touched, readerRef: readerRef.current })
ok('the preview, group and selection follow the view change',
  touched.preview === 1 && touched.group === 1 && touched.selected === 1 && pendingFocus.current === '', touched)

// Why the write matters: the next bootstrap reads the stored view.
ok('a stored book view reopens the chapter page on the next bootstrap (the bug)',
  viewAfterBootstrap({ hasLibrary: true, stored: 'book', known: true, work: null }) === 'book')
ok('a stored libraries view opens the library list on the next bootstrap (the fix)',
  viewAfterBootstrap({ hasLibrary: true, stored: 'libraries', known: true, work: null }) === 'libraries')

/* ------------------------------------------- shelf breadcrumbs: goShelf -- */
const shelfCommits = []
let shelfPanel = null
let shelfReaderRef = { current: { bookId: 'B', code: 'c01' } }
const shelfTouched = { reader: 0, preview: 0, group: [], selected: 0, createError: 0 }

function ShelfHarness() {
  shelfPanel = useShelfPanel({
    activeLibraryId: '',
    addPdfOff: [],
    book: null,
    books: [],
    commit: next => { shelfCommits.push(next) },
    group: null,
    groupRef: { current: null },
    readerRef: shelfReaderRef,
    selected: new Set(),
    setAddPdfOff: () => {},
    setCreateError: () => { shelfTouched.createError += 1 },
    setGroup: value => { shelfTouched.group.push(value) },
    setPreview: () => { shelfTouched.preview += 1 },
    setReader: () => { shelfTouched.reader += 1 },
    setSelected: () => { shelfTouched.selected += 1 },
    setShelfGroups: () => {},
    setShelfHeatmap: () => {},
    setShelfName: () => {},
    setShelfPick: () => {},
    setShowHiddenShelf: () => {},
    setShowLoose: () => {},
    setShowWhole: () => {},
    setWholeAlways: () => {},
    shelfGroups: { hidden: [], shelves: [], main: [] },
    shelfName: null,
    showLoose: false,
    showNotice: () => {},
    showWhole: false,
    wholeAlways: [],
    work: WORK,
  })
  return null
}

renderToStaticMarkup(createElement(ShelfHarness))
ok('the shelf panel exposes its breadcrumb verbs',
  shelfPanel !== null && typeof shelfPanel.goShelf === 'function' && typeof shelfPanel.openGroup === 'function')

shelfPanel.goShelf()
ok('clicking a shelf crumb commits the shelf view',
  shelfCommits.length === 1 && shelfCommits[0].view === 'shelf'
    && shelfCommits[0].bookId === null && shelfCommits[0].activeChapter === null, shelfCommits)
ok('the shelf crumb closes the reader and clears the group',
  shelfTouched.reader === 1 && shelfReaderRef.current === null && shelfTouched.group.includes(null)
    && shelfTouched.createError === 1 && shelfTouched.selected === 1, shelfTouched)

shelfPanel.openGroup('shelf-a')
ok('clicking an ancestor shelf crumb also commits the shelf view',
  shelfCommits.length === 2 && shelfCommits[1].view === 'shelf'
    && shelfCommits[1].bookId === null && shelfCommits[1].activeChapter === null
    && shelfCommits[1].expandedByBook === WORK.expandedByBook, shelfCommits[1])
ok('opening a shelf still selects that shelf',
  shelfTouched.group.includes('shelf-a'), shelfTouched.group)

/* ------------------------------------------ no bare setWork on these verbs -- */
const sessionsText = readFileSync(new URL('../src/client/features/sessions/panel.js', import.meta.url), 'utf8')
const shelfText = readFileSync(new URL('../src/client/features/shelf/panel.js', import.meta.url), 'utf8')
const pageText = readFileSync(new URL('../src/client/app/use-workbench.js', import.meta.url), 'utf8')
ok('backToLibraries no longer writes the work view with a bare setWork',
  !/const backToLibraries = useCallback[\s\S]*?setWork\(/.test(sessionsText))
ok('goShelf / openGroup no longer write the work view with a bare setWork',
  !/const goShelf = useCallback[\s\S]*?setWork\(/.test(shelfText)
    && !/const openGroup = useCallback[\s\S]*?setWork\(/.test(shelfText))
const sessionCall = /useSessionPanel\(\{([\s\S]*?)\n      \}\)/.exec(pageText)
const shelfCall = /useShelfPanel\(\{([\s\S]*?)\n      \}\)/.exec(pageText)
ok('the page feeds commit and the current work position into useSessionPanel',
  sessionCall !== null && /\n\s+commit,/.test(sessionCall[1]) && /\n\s+work,/.test(sessionCall[1]))
ok('the page feeds commit and the current work position into useShelfPanel',
  shelfCall !== null && /\n\s+commit,/.test(shelfCall[1]) && /\n\s+work,/.test(shelfCall[1]))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BREADCRUMB PERSIST FAILED (${failures})`)
  process.exit(1)
}
console.log('breadcrumb persist ok')
