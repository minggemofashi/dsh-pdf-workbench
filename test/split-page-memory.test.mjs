/**
 * Split workspace page memory without an explicit exit button.
 *
 *   node test/split-page-memory.test.mjs
 *
 * Regression for the gap left by T-20261216-04: opening a Host session or
 * otherwise unmounting the split, switching the chapter, or hiding the browser
 * page used to leave the latest pane page only in `SplitWorkspace`'s `pages`
 * ref, so the next visit started from the older stored page.
 *
 * Plain Node, no browser: a tiny fake React hooks runtime runs the real
 * `SplitWorkspace` against the real layout store and a fake localStorage.
 * Child components are not rendered; the real `onPageChange` callbacks handed
 * to the two `SplitPane` elements are invoked to turn pages, and the microtask
 * queue is not needed for any check.
 */
import React from 'react'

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

/* -------------------------------------------------- fake browser globals -- */

const store = new Map()
const storage = {
  getItem: key => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => { store.set(key, String(value)) },
  removeItem: key => { store.delete(key) },
}
const docListeners = new Map()
const fakeDocument = {
  visibilityState: 'visible',
  addEventListener(type, listener) {
    if (!docListeners.has(type)) docListeners.set(type, new Set())
    docListeners.get(type).add(listener)
  },
  removeEventListener(type, listener) {
    const listeners = docListeners.get(type)
    if (listeners !== undefined) listeners.delete(listener)
  },
}
function fireDocument(type) {
  for (const listener of [...(docListeners.get(type) ?? [])]) listener()
}

globalThis.window = { localStorage: storage }
globalThis.document = fakeDocument
globalThis.fetch = async () => ({ ok: false, status: 404 })

/* ------------------------------------------- the minimal hooks runtime -- */

let activeInstance = null

const sameDeps = (left, right) => Array.isArray(left) && Array.isArray(right)
  && left.length === right.length
  && left.every((value, index) => Object.is(value, right[index]))

const fakeHooks = {
  useState(initial) {
    const instance = activeInstance
    const slot = instance.hooks[instance.cursor] ??= {
      kind: 'state',
      value: typeof initial === 'function' ? initial() : initial,
    }
    instance.cursor += 1
    const setValue = next => {
      const value = typeof next === 'function' ? next(slot.value) : next
      if (Object.is(value, slot.value)) return
      slot.value = value
      instance.dirty = true
    }
    return [slot.value, setValue]
  },
  useRef(initial) {
    const instance = activeInstance
    const at = instance.cursor
    instance.cursor += 1
    instance.hooks[at] ??= { kind: 'ref', current: initial }
    return instance.hooks[at]
  },
  useMemo(factory, deps) {
    const instance = activeInstance
    const at = instance.cursor
    instance.cursor += 1
    const previous = instance.hooks[at]
    if (previous === undefined || deps === undefined || !sameDeps(previous.deps, deps)) {
      const value = factory()
      instance.hooks[at] = { kind: 'memo', value, deps }
      return value
    }
    previous.deps = deps
    return previous.value
  },
  useCallback(fn, deps) {
    return fakeHooks.useMemo(() => fn, deps)
  },
  useEffect(create, deps) {
    const instance = activeInstance
    const at = instance.cursor
    instance.cursor += 1
    const previous = instance.hooks[at]
    const changed = previous === undefined || deps === undefined || !sameDeps(previous.deps, deps)
    if (previous === undefined) {
      instance.hooks[at] = { kind: 'effect', create, deps, cleanup: null, changed: true }
      return
    }
    previous.create = create
    previous.deps = deps
    previous.changed = changed
  },
}

const reactHookNames = ['useState', 'useRef', 'useMemo', 'useCallback', 'useEffect']
const realHooks = {}
for (const name of reactHookNames) {
  realHooks[name] = React[name]
  React[name] = fakeHooks[name]
}

// Imported AFTER the hooks are patched: `shared/react.js` captures them at
// module evaluation, exactly like the browser bundle does.
const { SplitWorkspace } = await import('../src/client/features/workspace/split.js')

/** Run the real component once (plus the re-renders its effects ask for). */
function createHarness() {
  const instance = { hooks: [], cursor: 0, dirty: false }
  const effectsOf = () => instance.hooks.filter(slot => slot !== undefined && slot.kind === 'effect')
  const flushEffects = () => {
    const changed = effectsOf().filter(slot => slot.changed)
    // React runs every cleanup of a commit before any setup of that commit.
    for (const slot of changed) {
      if (typeof slot.cleanup === 'function') slot.cleanup()
      slot.cleanup = null
    }
    for (const slot of changed) {
      slot.changed = false
      const result = slot.create()
      slot.cleanup = typeof result === 'function' ? result : null
    }
  }
  return {
    render(props) {
      for (let pass = 0; pass < 40; pass += 1) {
        instance.cursor = 0
        instance.dirty = false
        activeInstance = instance
        let tree
        try {
          tree = SplitWorkspace(props)
        } finally {
          activeInstance = null
        }
        flushEffects()
        if (!instance.dirty) return tree
      }
      throw new Error('SplitWorkspace render did not settle')
    },
    unmount() {
      for (const slot of effectsOf()) {
        if (typeof slot.cleanup === 'function') slot.cleanup()
        slot.cleanup = null
      }
    },
  }
}

/** The two real SplitPane element props (and so their onPageChange callbacks). */
function paneElements(tree) {
  const body = tree.props.children.find(child => child !== null && typeof child === 'object'
    && child.props !== undefined && child.props.className === 'md-workspace-split-body')
  if (body === undefined) return []
  return body.props.children.filter(child => child !== null && typeof child === 'object'
    && child.props !== undefined && typeof child.props.onPageChange === 'function')
}

function paneOf(tree, index) {
  const found = paneElements(tree).find(child => child.props.index === index)
  if (found === undefined) throw new Error(`pane ${index} was not rendered`)
  return found.props
}

const splitRecord = (focus, left, right) => ({
  layout: 'split',
  ratio: 0.5,
  focus,
  panes: [{ tabs: left, active: 0 }, { tabs: right, active: 0 }],
})

function propsFor(code, extra = {}) {
  return {
    bookId: 'book',
    code,
    title: `章节 ${code}`,
    bookTitle: '测试书',
    chapters: [],
    reader: { bookId: 'book', code, name: '', variant: '', fileName: 'chapter.pdf', page: 2 },
    artifacts: {},
    sessionRecords: [],
    onCreateChatSession() {},
    onCreateChatPrefix() {},
    aiCatalog: null,
    sessionModel: null,
    sessionModelPinned: false,
    onChooseSessionModel() {},
    workspaceTarget: null,
    workspaceLabel: '',
    onChooseWorkspace() {},
    bookChapters: [],
    onExit() {},
    onShelf() {},
    onBack() {},
    ...extra,
  }
}

const pageKey = (bookId, code) => `pdfdesk:page:${bookId}:${code}`
const C04 = pageKey('book', 'c04')
const C05 = pageKey('book', 'c05')
const C06 = pageKey('book', 'c06')

store.set('pdfdesk:workspace', JSON.stringify({
  version: 1,
  defaultRatio: 0.5,
  chapters: {
    'book|c04': splitRecord(0, [{ kind: 'reader' }], [{ kind: 'translated' }]),
    'book|c05': splitRecord(0, [{ kind: 'reader' }], []),
    'book|c06': splitRecord(1, [{ kind: 'reader' }], [{ kind: 'notebook' }]),
  },
}))

const readerTab = { kind: 'reader' }
const translatedTab = { kind: 'translated' }

/* --------------------------- focused page turn writes through immediately -- */

store.set(C04, '3')
const exitByUnmount = createHarness()
const firstTree = exitByUnmount.render(propsFor('c04'))
ok('the split renders both real pane callbacks', paneElements(firstTree).length === 2,
  paneElements(firstTree).map(child => child.props.index))

paneOf(firstTree, 0).onPageChange(0, readerTab, 37)
ok('a focused chapter PDF page turn writes the chapter key at once',
  store.get(C04) === '37', store.get(C04))

paneOf(firstTree, 1).onPageChange(1, translatedTab, 99)
ok('an unfocused translated pane report does not overwrite the chapter page',
  store.get(C04) === '37', store.get(C04))

/* ----------------------- unmount without any exit button saves the page -- */

// Drop the key on purpose: the cleanup, not the write-through above, has to
// produce the value from the in-memory `pages` ref for this assertion.
store.delete(C04)
exitByUnmount.unmount()
ok('unmounting with no leave click still writes the latest pane page from the ref',
  store.get(C04) === '37', store.get(C04))

/* ------------------------------- a hidden browser page saves the page -- */

store.set(C04, '3')
const hidden = createHarness()
const hiddenTree = hidden.render(propsFor('c04'))
paneOf(hiddenTree, 0).onPageChange(0, readerTab, 44)
store.delete(C04)
fireDocument('visibilitychange') // still visible: nothing to save
ok('a visible visibilitychange does not save',
  store.get(C04) === undefined, store.get(C04))
fakeDocument.visibilityState = 'hidden'
fireDocument('visibilitychange')
ok('hiding the browser page saves the latest chapter page',
  store.get(C04) === '44', store.get(C04))
fakeDocument.visibilityState = 'visible'
hidden.unmount()

/* --------------------- notebook focus falls back to the other pane PDF -- */

store.set(C06, '2')
const notebookFocus = createHarness()
const notebookTree = notebookFocus.render(propsFor('c06'))
paneOf(notebookTree, 0).onPageChange(0, readerTab, 21)
ok('an unfocused pane report while the notebook is focused writes nothing',
  store.get(C06) === '2', store.get(C06))
store.delete(C06)
notebookFocus.unmount()
ok('leaving with the notebook focused saves the other pane\'s chapter PDF page',
  store.get(C06) === '21', store.get(C06))

/* ------------------------ switching the chapter saves the outgoing page -- */

store.set(C04, '3')
store.set(C05, '8')
const switching = createHarness()
const chapterTree = switching.render(propsFor('c04'))
paneOf(chapterTree, 0).onPageChange(0, readerTab, 52)
store.delete(C04)
switching.render(propsFor('c05'))
ok('switching the chapter saves the outgoing chapter\'s latest pane page',
  store.get(C04) === '52', store.get(C04))
ok('switching the chapter does not write the incoming chapter\'s page',
  store.get(C05) === '8', store.get(C05))
switching.unmount()

/* ------------------------------------------------ restore the globals -- */

for (const name of reactHookNames) React[name] = realHooks[name]

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SPLIT PAGE MEMORY FAILED (${failures})`)
  process.exit(1)
}
console.log('split page memory ok')
