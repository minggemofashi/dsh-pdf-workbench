/**
 * D3 (2026-12-19): generic add-on tabs in the workspace, the window bridge and
 * the math-figure new-mindmap entry points.
 *
 *   node test/workspace-addon-tab.test.mjs
 *
 * Plain Node, no browser. Covers:
 *   A. layout: `kind:'addon'` validation, one copy per pane (two panes may each
 *      hold one), persistence round-trip, old/unknown records tolerated;
 *   B. tab labels: provider label → stored title → generic fallback;
 *   C. the window bridge: register/unregister/urlOf/openTab/dispose, the
 *      plugin's install + cleanup seam, SSR/no-window no-ops;
 *   D. `AddonTabStage`: iframe sandbox/allow/src/title, theme in the first URL,
 *      provider-missing placeholder (no request), only-this-frame message gate,
 *      ready→theme, open-exercise routing/chapter/address checks;
 *   E. the real `packages/math-figure/client.js`: register provider at apply,
 *      `ext-math-figure-mindmap` opens the tab through the bridge (no overlay),
 *      other actions keep the old overlay, old hosts fall back to it, the old
 *      preview's `pdfdesk-ext:open-mindmap-tab` opens the tab and hides the
 *      overlay;
 *   F. `ui.html`: one SVG “在标签中打开” button, gated by book/code, posts the
 *      chapter to the parent; old preview behavior untouched;
 *   G. gating: the workbench spells no `/math-figure` route and no
 *      `ext-math-figure-mindmap` button itself.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/workspace-addon-tab
 */
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import vm from 'node:vm'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { bindLocale, en, zh } from '../src/client/shared/locale.js'
import { WORKSPACE_LAYOUT_KEY } from '../src/client/shared/storage-keys.js'
import {
  ADDON_TAB_TITLE_MAX,
  WORKSPACE_VERSION,
  emptyChapter,
  emptyLayout,
  isAddonTabName,
  layoutTabId,
  layoutTabTarget,
  placeTabActions,
  readLayout,
  readWorkspaceStorage,
  reduceWorkspace,
  resetWorkspace,
  validTab,
  writeWorkspaceStorage,
} from '../src/client/features/workspace/layout.js'
import {
  ADDON_TABS_GLOBAL,
  addonProviderOf,
  addonTabsBridge,
  createAddonTabBridge,
  normalizeAddonProvider,
  subscribeAddonTabs,
} from '../src/client/features/workspace/addon-registry.js'
import { tabDisplayOf, tabLabel } from '../src/client/features/workspace/tabs.js'
import { AddonTabStage, SplitPane, readAddonStageMessage } from '../src/client/features/workspace/split.js'

bindLocale({ bind: () => key => zh[key] ?? en[key] ?? key }, 'pdfdesk')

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

const read = relative => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8')
const splitText = read('src/client/features/workspace/split.js')
const tabsText = read('src/client/features/workspace/tabs.js')
const layoutText = read('src/client/features/workspace/layout.js')
const registryText = read('src/client/features/workspace/addon-registry.js')
const pluginText = read('src/client/app/plugin.js')
const paneText = read('src/client/app/panes/reader.js')
const readerText = read('src/client/features/reader/reader.js')
const clientSource = read('packages/math-figure/client.js')
const uiHtml = read('packages/math-figure/ui.html')

const NAME = 'math-figure:mindmap'
const BOOK = 'book-1'
const CODE = 'c01'
const KEY = `${BOOK}|${CODE}`
const ADDON = { kind: 'addon', name: NAME, bookId: BOOK, code: CODE }

/** Apply one action to a fresh one-chapter layout. */
function apply(layout, action) {
  return reduceWorkspace(layout, action)
}
function chapterOf(layout) {
  return layout.chapters[KEY]
}

/* ================================================= A. layout: addon tabs ==== */

ok('an addon tab with a provider:view name and its chapter is valid',
  isDeepStrictEqual(validTab(ADDON), ADDON), validTab(ADDON))
ok('an addon tab name must be <provider>:<view>',
  isAddonTabName('math-figure:mindmap') === true && isAddonTabName('a:b') === true
  && ['', 'math-figure', ':mindmap', 'math-figure:', 'a:b:c', 'math figure:mindmap', 'math-figure/mindmap:x', 'x:y z', 'a'.repeat(65) + ':v', 'p:' + 'v'.repeat(65)].every(name => isAddonTabName(name) === false),
  ['', 'math-figure', ':mindmap', 'math-figure:', 'a:b:c'].map(isAddonTabName))
ok('an addon tab without a well-formed provider name is dropped',
  ['', 'math-figure', 'math-figure:', ':view', 'a b:c', 'a/b:c', 'a:b/c'].every(name => validTab({ ...ADDON, name }) === null))
ok('an addon tab needs a non-empty bookId and code',
  validTab({ kind: 'addon', name: NAME }) === null
  && validTab({ kind: 'addon', name: NAME, bookId: BOOK }) === null
  && validTab({ kind: 'addon', name: NAME, bookId: '', code: CODE }) === null
  && validTab({ kind: 'addon', name: NAME, bookId: BOOK, code: '' }) === null
  && validTab({ kind: 'addon', name: NAME, bookId: 7, code: CODE }) === null)
ok('an addon tab keeps an optional title, trimmed and bounded',
  isDeepStrictEqual(validTab({ ...ADDON, title: '  本章  思维导图 ' }), { ...ADDON, title: '本章 思维导图' })
  && validTab({ ...ADDON, title: '   ' }).title === undefined
  && validTab({ ...ADDON, title: 'x'.repeat(500) }).title.length === ADDON_TAB_TITLE_MAX)
ok('an addon tab stores only its known fields',
  isDeepStrictEqual(validTab({ ...ADDON, title: '思维导图', address: 'thm-1', pane: 1, url: '/x' }), { ...ADDON, title: '思维导图' }))
ok('an addon tab id carries name, book and code, never the title',
  layoutTabId(ADDON) === `addon|${NAME}|${BOOK}|${CODE}`
  && layoutTabId({ ...ADDON, title: 'a' }) === layoutTabId({ ...ADDON, title: 'b' })
  && layoutTabId({ ...ADDON, name: 'other:view' }) !== layoutTabId(ADDON)
  && layoutTabId({ ...ADDON, bookId: 'book-2' }) !== layoutTabId(ADDON)
  && layoutTabId({ ...ADDON, code: 'c02' }) !== layoutTabId(ADDON), layoutTabId(ADDON))
ok('the workspace version stays 1 for addon tabs', WORKSPACE_VERSION === 1 && readLayout({ version: 1, chapters: {} }).version === 1)

/* openTab: one copy per pane; both panes may each hold one */
let layout = { version: 1, defaultRatio: 0.5, chapters: { [KEY]: emptyChapter() } }
layout = apply(layout, { type: 'openTab', chapter: KEY, pane: 0, tab: ADDON })
let chapter = chapterOf(layout)
ok('opening an addon tab in pane 0 appends and lights it',
  chapter.panes[0].tabs.length === 2 && isDeepStrictEqual(chapter.panes[0].tabs[1], ADDON)
  && chapter.panes[0].active === 1 && chapter.focus === 0, chapter.panes[0])
ok('opening the same addon tab in the same pane is a no-op (it is only focused)',
  apply(layout, { type: 'openTab', chapter: KEY, pane: 0, tab: ADDON }) === layout)
const layoutRight = apply(layout, { type: 'openTab', chapter: KEY, pane: 1, tab: ADDON })
const chapterRight = chapterOf(layoutRight)
ok('the other pane may hold its own copy of the same addon view',
  chapterRight.panes[0].tabs.filter(tab => tab.kind === 'addon').length === 1
  && chapterRight.panes[1].tabs.filter(tab => tab.kind === 'addon').length === 1
  && chapterRight.panes[1].active === 0 && chapterRight.focus === 1, chapterRight.panes)
const layoutBack = apply(layoutRight, { type: 'openTab', chapter: KEY, pane: 0, tab: ADDON })
ok('re-opening it in the first pane only focuses that pane; the other copy stays',
  chapterOf(layoutBack).focus === 0 && chapterOf(layoutBack).panes[0].active === 1
  && chapterOf(layoutBack).panes[0].tabs.length === 2
  && chapterOf(layoutBack).panes[1].tabs.length === 1
  && chapterOf(layoutBack).panes[1].active === 0, chapterOf(layoutBack).panes)
const otherAddon = { kind: 'addon', name: 'other:view', bookId: BOOK, code: CODE }
const layoutOther = apply(layoutBack, { type: 'openTab', chapter: KEY, pane: 1, tab: otherAddon })
ok('a different addon view is a different tab in the same pane',
  chapterOf(layoutOther).panes[1].tabs.filter(tab => tab.kind === 'addon').length === 2
  && chapterOf(layoutOther).panes[1].active === 1, chapterOf(layoutOther).panes[1].tabs)
const placeAddon = placeTabActions(chapterRight, KEY, ADDON, 1)
ok('placing an addon tab in one pane never closes the other pane’s copy (placeTabActions)',
  placeAddon.every(action => action.type !== 'closeTab')
  && placeAddon.some(action => action.type === 'openTab' && action.pane === 1 && action.tab.kind === 'addon'),
  placeAddon)
const placedChapter = (() => {
  let next = chapterRight
  for (const action of placeAddon) next = reduceWorkspace({ version: 1, defaultRatio: 0.5, chapters: { [KEY]: next } }, action).chapters[KEY]
  return next
})()
ok('after the place the addon view still sits once in each pane',
  placedChapter.panes[0].tabs.filter(tab => tab.kind === 'addon').length === 1
  && placedChapter.panes[1].tabs.filter(tab => tab.kind === 'addon').length === 1
  && placedChapter.focus === 1, placedChapter.panes)

/* Other kinds keep the chapter-wide one-copy rule (negative control). */
let noteLayout = { version: 1, defaultRatio: 0.5, chapters: { [KEY]: emptyChapter() } }
noteLayout = apply(noteLayout, { type: 'openTab', chapter: KEY, pane: 0, tab: { kind: 'note', name: 'a.pdf' } })
noteLayout = apply(noteLayout, { type: 'openTab', chapter: KEY, pane: 1, tab: { kind: 'note', name: 'a.pdf' } })
ok('a note tab is still one per chapter: opening it in the other pane focuses the first',
  chapterOf(noteLayout).panes[0].tabs.filter(tab => tab.kind === 'note').length === 1
  && chapterOf(noteLayout).panes[1].tabs.length === 0
  && chapterOf(noteLayout).focus === 0, chapterOf(noteLayout).panes)

/* Persistence round-trip through the real storage helpers. */
const fakeStorage = (seed = {}) => {
  const store = new Map(Object.entries(seed))
  return {
    store,
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  }
}
const titled = { ...ADDON, title: '本章思维导图' }
const bothPanes = { version: 1, defaultRatio: 0.5, chapters: { [KEY]: { layout: 'split', ratio: 0.5, focus: 1, panes: [
  { tabs: [{ kind: 'reader' }, titled], active: 1 },
  { tabs: [titled, { kind: 'reader' }], active: 0 },
] } } }
const seeded = fakeStorage({ [WORKSPACE_LAYOUT_KEY]: JSON.stringify(bothPanes) })
globalThis.window = { localStorage: seeded }
resetWorkspace()
const readBack = readWorkspaceStorage()
ok('an addon tab in either pane survives the storage round-trip (name, book, code, title)',
  isDeepStrictEqual(readBack.chapters[KEY].panes[0].tabs[1], titled)
  && isDeepStrictEqual(readBack.chapters[KEY].panes[1].tabs[0], titled), readBack.chapters[KEY].panes)
const again = fakeStorage()
globalThis.window = { localStorage: again }
writeWorkspaceStorage(readBack)
ok('the written record is byte-identical to a fresh read (no hidden field added)',
  JSON.stringify(readLayout(JSON.parse(again.store.get(WORKSPACE_LAYOUT_KEY)))) === JSON.stringify(readBack))
resetWorkspace()

/* Unknown / broken tabs are dropped one by one; the rest of the record stays. */
const legacy = {
  version: 1,
  defaultRatio: 0.5,
  chapters: {
    [KEY]: {
      layout: 'split', ratio: 0.5, focus: 0,
      panes: [
        { tabs: [
          { kind: 'video', name: 'x' },
          { kind: 'reader' },
          { kind: 'addon', name: 'no-colon', bookId: BOOK, code: CODE },
          { kind: 'addon', name: NAME, bookId: '', code: CODE },
          ADDON,
          { kind: 'note', name: 'a.pdf' },
          { kind: 'note' },
          'garbage',
        ], active: 4 },
        { tabs: [{ kind: 'html', name: 'p.html' }, { kind: 'addon', name: NAME, bookId: BOOK, code: CODE }], active: 1 },
      ],
    },
  },
}
const cleaned = readLayout(JSON.parse(JSON.stringify(legacy))).chapters[KEY]
ok('an unknown tab kind (e.g. a newer build’s tab) is dropped alone; the other tabs survive',
  JSON.stringify(cleaned.panes[0].tabs.map(tab => tab.kind)) === JSON.stringify(['reader', 'addon', 'note'])
  && cleaned.panes[0].tabs[1].name === NAME && cleaned.panes[0].tabs[2].name === 'a.pdf', cleaned.panes[0].tabs)
ok('a malformed addon tab is dropped without taking the valid addon tab with it',
  cleaned.panes[0].tabs.filter(tab => tab.kind === 'addon').length === 1
  && cleaned.panes[1].tabs[0].kind === 'html' && cleaned.panes[1].tabs[1].kind === 'addon')
ok('the active index is clamped to the surviving list', cleaned.panes[0].active === 2, cleaned.panes[0].active)
ok('an old record without any addon tab is read exactly as before',
  !JSON.stringify(readLayout({ version: 1, defaultRatio: 0.5, chapters: { 'b|c': { layout: 'single', focus: 0, panes: [{ tabs: [{ kind: 'reader' }], active: 0 }, { tabs: [], active: 0 }] } } })).includes('"addon"'))

/* ================================================= B. tab labels =========== */

const store = (() => {
  let value = emptyLayout()
  const calls = []
  return {
    calls,
    getWorkspace: () => value,
    dispatchWorkspace: action => { calls.push(action); value = reduceWorkspace(value, action) },
    value: () => value,
  }
})()
const registry = createAddonTabBridge({ getWorkspace: store.getWorkspace, dispatchWorkspace: store.dispatchWorkspace })
const unregister = registry.register({ name: NAME, label: '  思维导图 ', messageType: ' pdfdesk-ext:mindmap ', urlOf: () => '/math-figure/map?book=b&code=c&theme=light' })
globalThis.window = { __pdfdeskAddonTabs: registry }
ok('a registered provider labels its addon tab', tabLabel(ADDON, '') === '思维导图', tabLabel(ADDON, ''))
ok('the provider label wins over a title stored on the tab',
  tabLabel({ ...ADDON, title: '旧标题' }, '') === '思维导图', tabLabel({ ...ADDON, title: '旧标题' }, ''))
ok('a focused addon tab titles the column with the provider label and keeps the chapter/book subtitle',
  (() => {
    const display = tabDisplayOf(ADDON, { bookId: BOOK, code: CODE, title: '第二章 环', bookTitle: '代数学基础' }, [])
    return display.title === '思维导图' && display.chapterTitle === '第二章 环'
      && display.subtitle === '第二章 环 · 代数学基础' && display.owner === null
  })(), tabDisplayOf(ADDON, { bookId: BOOK, code: CODE, title: '第二章 环', bookTitle: '代数学基础' }, []))
// A provider without a label falls back to the tab title, then to the generic word.
const unregisterBlank = registry.register({ name: 'provider:labelless', label: '   ', urlOf: () => '/' })
ok('a provider without a label uses the title stored on the tab',
  tabLabel({ kind: 'addon', name: 'provider:labelless', bookId: BOOK, code: CODE, title: '自定义页面' }, '') === '自定义页面')
ok('a provider without a label and no stored title uses the generic add-on word',
  tabLabel({ kind: 'addon', name: 'provider:labelless', bookId: BOOK, code: CODE }, '') === zh.addonTabFallback,
  tabLabel({ kind: 'addon', name: 'provider:labelless', bookId: BOOK, code: CODE }, ''))
unregisterBlank()
ok('with no provider a stored title still labels the tab',
  tabLabel({ kind: 'addon', name: 'missing:view', bookId: BOOK, code: CODE, title: '留下的标题' }, '') === '留下的标题')
ok('with no provider and no title the tab still has a label (generic add-on word)',
  tabLabel({ kind: 'addon', name: 'missing:view', bookId: BOOK, code: CODE }, '') === zh.addonTabFallback
  && en.addonTabFallback !== zh.addonTabFallback && en.addonUnavailable !== zh.addonUnavailable
  && en.addonUnavailableHint !== zh.addonUnavailableHint)
ok('the locale tables keep the same addon keys in both languages',
  Object.keys(zh).sort().join('|') === Object.keys(en).sort().join('|')
  && /^ {6}addonTabFallback: '/gmu.test(read('src/client/shared/locale.js'))
  && (read('src/client/shared/locale.js').match(/^ {6}addonTabFallback: '/gmu) ?? []).length === 2)
delete globalThis.window

/* ================================================= C. the registry bridge === */

ok('the bridge exposes the one global name and version 1',
  ADDON_TABS_GLOBAL === '__pdfdeskAddonTabs' && registry.version === 1)
ok('without a window the registry helpers are safe no-ops',
  (() => {
    delete globalThis.window
    return addonTabsBridge() === null && addonProviderOf(NAME) === null
      && (() => { const off = subscribeAddonTabs(() => { throw new Error('must not subscribe') }); off(); return typeof off === 'function' })()
  })())
ok('a window without a usable bridge reads as none',
  (() => {
    globalThis.window = {}
    const a = addonTabsBridge() === null && addonProviderOf(NAME) === null
    globalThis.window = { __pdfdeskAddonTabs: { providerOf: () => null } }
    const b = addonTabsBridge() === null
    delete globalThis.window
    return a && b
  })())

const freshStore = (() => {
  let value = emptyLayout()
  const calls = []
  return {
    calls,
    getWorkspace: () => value,
    dispatchWorkspace: action => { calls.push(action); value = reduceWorkspace(value, action) },
    value: () => value,
  }
})()
const local = createAddonTabBridge({ getWorkspace: freshStore.getWorkspace, dispatchWorkspace: freshStore.dispatchWorkspace })
const notes = []
const stopListening = local.subscribe(() => notes.push(1))
ok('unusable providers are refused quietly',
  (() => {
    local.register(null); local.register(undefined); local.register('x')
    local.register({ name: 'no-colon', urlOf: () => '/' })
    local.register({ name: 'a:b' })
    local.register({ name: 'a:b', urlOf: 'not-a-function' })
    return local.providers().length === 0 && notes.length === 0
  })(), local.providers())
let off = local.register({ name: NAME, label: ' 思维导图 ', messageType: ' pdfdesk-ext:mindmap ', urlOf: () => '/math-figure/map' })
const stored = local.providerOf(NAME)
ok('register normalizes and stores one provider',
  stored !== null && stored.name === NAME && stored.label === '思维导图'
  && stored.messageType === 'pdfdesk-ext:mindmap' && typeof stored.urlOf === 'function'
  && local.providers().length === 1 && notes.length === 1, stored)
ok('providerOf rejects non-strings and unknown names',
  local.providerOf(7) === null && local.providerOf('nope:view') === null)
const offAgain = local.register({ name: NAME, label: '新标签', urlOf: () => '/x' })
ok('registering the same name replaces the provider and tells listeners',
  local.providerOf(NAME).label === '新标签' && notes.length === 2)
off()
ok('the replaced provider’s disposer no longer removes the newer one',
  local.providerOf(NAME) !== null && local.providerOf(NAME).label === '新标签')
ok('the current disposer removes only its own registration',
  (() => { offAgain(); return local.providerOf(NAME) === null && notes.length === 3 })())
ok('unregister removes a provider and reports whether it did',
  (() => {
    const off3 = local.register({ name: 'x:y', urlOf: () => '/' })
    const removed = local.unregister('x:y')
    const missing = local.unregister('x:y')
    off3()
    return removed === true && missing === false
  })())
stopListening()
off = local.register({ name: NAME, label: '思维导图', urlOf: () => '/math-figure/map' })
ok('openTab refuses an unknown provider (a dead placeholder is never opened)',
  local.openTab({ name: 'nope:view', bookId: BOOK, code: CODE }) === false
  && local.openTab({ name: NAME, bookId: '', code: CODE }) === false
  && local.openTab({ name: NAME, bookId: BOOK, code: '' }) === false
  && local.openTab(null) === false
  && freshStore.calls.length === 0, freshStore.calls)
ok('openTab dispatches one openTab action for the focused pane',
  local.openTab({ name: NAME, bookId: BOOK, code: CODE }) === true
  && freshStore.calls.length === 1
  && isDeepStrictEqual(freshStore.calls[0], {
    type: 'openTab', chapter: KEY, pane: 0, tab: { kind: 'addon', name: NAME, bookId: BOOK, code: CODE },
  }), freshStore.calls)
ok('the dispatched action lands in the real layout store',
  freshStore.value().chapters[KEY].panes[0].tabs.some(tab => tab.kind === 'addon')
  && freshStore.value().chapters[KEY].panes[0].active === 1)
ok('openTab can target the other pane explicitly with a sanitized title',
  local.openTab({ name: NAME, bookId: BOOK, code: CODE, pane: 1, title: ' 自定义 ' }) === true
  && freshStore.calls.length === 2
  && freshStore.calls[1].pane === 1 && freshStore.calls[1].tab.title === '自定义'
  && freshStore.value().chapters[KEY].panes[1].tabs.some(tab => tab.kind === 'addon'))
ok('openTab defaults to the focused pane, not always pane 0',
  (() => {
    // A brand-new chapter starts focused on pane 0; after a tab lights pane 1
    // in book-2/c09, the next default open for that chapter goes to pane 1.
    local.register({ name: 'provider:second', label: '第二', urlOf: () => '/second' })
    const first = local.openTab({ name: NAME, bookId: 'book-2', code: 'c09', pane: 1 })
    const second = local.openTab({ name: 'provider:second', bookId: 'book-2', code: 'c09' })
    const last = freshStore.calls[freshStore.calls.length - 1]
    return first === true && second === true && last.pane === 1 && last.chapter === 'book-2|c09'
      && freshStore.value().chapters['book-2|c09'].focus === 1
  })(), freshStore.calls[freshStore.calls.length - 1])
off()
local.dispose()
ok('dispose empties the registry and makes the bridge inert',
  local.providers().length === 0 && local.providerOf(NAME) === null
  && local.openTab({ name: NAME, bookId: BOOK, code: CODE }) === false
  && (() => { local.register({ name: 'z:z', urlOf: () => '/' }); return local.providers().length === 0 })())

ok('normalizeAddonProvider returns null for unusable input and a plain record otherwise',
  normalizeAddonProvider(null) === null && normalizeAddonProvider({ name: 'a:b' }) === null
  && (() => {
    const p = normalizeAddonProvider({ name: ' a:b ', label: 'x'.repeat(200), urlOf: () => '/', extra: 'drop' })
    return p.name === 'a:b' && p.label.length === 80 && p.extra === undefined && p.messageType === ''
  })())

/* ---- plugin.js installs / removes the bridge (source seam; browser-only) ---- */
const bridgeAt = pluginText.indexOf("'pdfdesk: addon tabs bridge'")
const bridgeBody = bridgeAt < 0 ? '' : pluginText.slice(Math.max(0, bridgeAt - 900), bridgeAt)
ok('the plugin imports the registry factory and installs the bridge on window',
  pluginText.includes("import { ADDON_TABS_GLOBAL, createAddonTabBridge } from '../features/workspace/addon-registry.js'")
  && bridgeBody.includes('createAddonTabBridge()')
  && bridgeBody.includes('win[ADDON_TABS_GLOBAL] = bridge'), bridgeBody.slice(-420))
ok('the plugin cleans the bridge up on unload (only its own object, then disposes)',
  /if \(win\[ADDON_TABS_GLOBAL\] === bridge\) delete win\[ADDON_TABS_GLOBAL\]/u.test(bridgeBody)
  && bridgeBody.includes('bridge.dispose()')
  && /if \(typeof window === 'undefined'\) return \(\) => \{\}/u.test(bridgeBody), bridgeBody.slice(-420))
ok('the workbench never spells the companion route or its page-action id',
  (() => {
    // Comments may mention the first companion as an example; the code may not.
    const codeOnly = text => text.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^[ \t]*\/\/.*$/gmu, '')
    return !/\/math-figure\b/u.test(codeOnly(splitText)) && !/\/math-figure\b/u.test(codeOnly(registryText))
      && !/\/math-figure\b/u.test(codeOnly(pluginText)) && !/\/math-figure\b/u.test(codeOnly(tabsText))
      && !/ext-math-figure-mindmap/u.test(codeOnly(splitText)) && !/ext-math-figure-mindmap/u.test(codeOnly(pluginText))
      && !/pdfdesk-ext:mindmap/u.test(codeOnly(splitText)) && !/pdfdesk-ext:mindmap/u.test(codeOnly(registryText))
  })())

/* ================================================= D. AddonTabStage ========= */

const ENCODED = (params) => {
  const book = params !== null && typeof params === 'object' && typeof params.bookId === 'string' ? params.bookId : ''
  const code = params !== null && typeof params === 'object' && typeof params.code === 'string' ? params.code : ''
  const theme = params !== null && typeof params === 'object' && params.theme === 'dark' ? 'dark' : 'light'
  return `/math-figure/map?book=${encodeURIComponent(book)}&code=${encodeURIComponent(code)}&theme=${theme}`
}
const stageBridge = createAddonTabBridge({ getWorkspace: () => emptyLayout(), dispatchWorkspace: () => {} })
const stageStore = (() => {
  let value = emptyLayout()
  const calls = []
  return {
    calls,
    getWorkspace: () => value,
    dispatchWorkspace: action => { calls.push(action); value = reduceWorkspace(value, action) },
  }
})()
const sBridge = createAddonTabBridge({ getWorkspace: stageStore.getWorkspace, dispatchWorkspace: stageStore.dispatchWorkspace })
sBridge.register({ name: NAME, label: '思维导图', messageType: 'pdfdesk-ext:mindmap', urlOf: ENCODED })
const calls = []
globalThis.window = { __pdfdeskAddonTabs: sBridge }
const rendered = renderToStaticMarkup(createElement(AddonTabStage, {
  bookId: 'book 1', code: 'c 01', name: NAME, title: '', index: 0,
}))
const call = calls.length === 0 ? null : calls[0]
ok('the stage embeds the provider’s URL for this chapter in a same-origin iframe',
  rendered.includes('<iframe') && rendered.includes('class="md-addon-frame"')
  && rendered.includes('src="/math-figure/map?book=book%201&amp;code=c%2001&amp;theme=light"'), rendered.slice(0, 500))
ok('the addon iframe gets the one sandbox pair it needs (same-origin fetch + postMessage only)',
  rendered.includes('sandbox="allow-scripts allow-modals allow-same-origin"')
  && !rendered.includes('allow-top-navigation') && !rendered.includes('allow-popups')
  && rendered.includes('allow="focus-without-user-activation *"'), rendered.slice(rendered.indexOf('<iframe')))
ok('the addon iframe is titled with its provider label (and aria-labelled)',
  rendered.includes('title="思维导图"') && rendered.includes('aria-label="思维导图"'), rendered.slice(0, 400))
ok('theme is passed to the provider for the first URL and comes from useThemeDark',
  rendered.includes('theme=light') && /const theme = themeDark \? 'dark' : 'light'/u.test(splitText)
  && splitText.includes('theme: themeNow.current'), splitText.slice(splitText.indexOf('function AddonTabStage'), splitText.indexOf('function AddonTabStage') + 1800))

/* A dark shell at mount builds a dark URL. */
globalThis.document = {
  body: { hasAttribute: name => name === 'data-ds-dark-theme' },
  documentElement: { hasAttribute: () => false },
}
const darkHtml = renderToStaticMarkup(createElement(AddonTabStage, { bookId: 'book 1', code: 'c 01', name: NAME, title: '', index: 1 }))
ok('a dark shell at mount builds the first URL with theme=dark', darkHtml.includes('theme=dark'), darkHtml.slice(0, 400))
delete globalThis.document

/* The theme flip is a message, never a new src/key. */
const stageAt = splitText.indexOf('function AddonTabStage(props)')
const stageEnd = splitText.indexOf('One pane: its tab strip', stageAt)
const stageBody = stageAt < 0 ? '' : splitText.slice(stageAt, stageEnd)
ok('a later theme flip posts one theme message instead of changing the URL',
  /if \(messageType === '' \|\| !ready\.current\) return\s*\n\s*postToFrame\(\{ type: messageType, action: 'theme', theme \}\)/u.test(stageBody)
  && /key: `\$\{props\.index \?\? 0\}\|\$\{layoutTabId\(\{ kind: 'addon'/u.test(stageBody)
  && /const built = useMemo\(\(\) => \{[\s\S]{0,900}?theme: themeNow\.current[\s\S]{0,900}?\}, \[provider, props\.bookId, props\.code\]\)/u.test(stageBody),
  stageBody.slice(0, 1400))
ok('the stage posts theme only after ready (or on load), never before the page can listen',
  stageBody.includes("if (message.action === 'ready')") && stageBody.includes('ready.current = true')
  && stageBody.includes('postToFrame({ type: messageType, action: \'theme\', theme: themeNow.current })')
  && stageBody.includes('onLoad: () => {')
  && stageBody.includes('useEffect(() => {\n        ready.current = false\n      }, [src])'), stageBody.slice(-3000))
ok('the iframe key is not keyed on the theme (a flip must not remount the frame)',
  !/key: `[^`]*\$\{theme/u.test(stageBody) && !/key: [^,\n]*theme/u.test(stageBody))

/* Provider gone: placeholder, no iframe, no request. */
delete globalThis.window
const missingHtml = renderToStaticMarkup(createElement(AddonTabStage, { bookId: BOOK, code: CODE, name: NAME, title: '', index: 0 }))
ok('with no provider the stage is a quiet placeholder (no iframe, no URL)',
  missingHtml.includes('md-addon-stage--empty') && missingHtml.includes('role="status"')
  && missingHtml.includes(zh.addonUnavailable) && missingHtml.includes(zh.addonUnavailableHint)
  && !missingHtml.includes('<iframe') && !missingHtml.includes('src=') && !missingHtml.includes('postMessage'),
  missingHtml.slice(0, 500))
ok('a provider that throws or returns a non-same-origin URL is a placeholder too',
  (() => {
    const bad = createAddonTabBridge({ getWorkspace: () => emptyLayout(), dispatchWorkspace: () => {} })
    bad.register({ name: 'bad:throw', label: 'X', urlOf: () => { throw new Error('boom') } })
    bad.register({ name: 'bad:remote', label: 'X', urlOf: () => 'https://example.invalid/page' })
    bad.register({ name: 'bad:proto', label: 'X', urlOf: () => 'javascript:alert(1)' })
    bad.register({ name: 'bad:empty', label: 'X', urlOf: () => '' })
    globalThis.window = { __pdfdeskAddonTabs: bad }
    const out = ['bad:throw', 'bad:remote', 'bad:proto', 'bad:empty'].map(name => renderToStaticMarkup(createElement(AddonTabStage, { bookId: BOOK, code: CODE, name, index: 0 })))
    delete globalThis.window
    return out.every(html => html.includes(zh.addonUnavailable) && !html.includes('<iframe') && !html.includes('src='))
  })())

/* Label fallback when the provider has no label and the tab has no title. */
globalThis.window = { __pdfdeskAddonTabs: sBridge }
sBridge.register({ name: 'plain:view', label: '', messageType: 'pdfdesk-ext:plain', urlOf: () => '/plain' })
const plainHtml = renderToStaticMarkup(createElement(AddonTabStage, { bookId: BOOK, code: CODE, name: 'plain:view', title: '', index: 0 }))
ok('with no provider label the iframe falls back to the generic add-on word',
  plainHtml.includes(`title="${zh.addonTabFallback}"`) && plainHtml.includes('src="/plain"'), plainHtml.slice(0, 300))

/* ---- message gate: only this frame, this envelope, this chapter ---- */
const winA = { postMessage() {} }
const winB = { postMessage() {} }
globalThis.window = { location: { origin: 'http://127.0.0.1:5000' } }
const META = { messageType: 'pdfdesk-ext:mindmap', bookId: BOOK, code: CODE }
const event = (extra = {}) => ({ source: winA, origin: 'http://127.0.0.1:5000', data: { type: 'pdfdesk-ext:mindmap', ...extra } })
ok('a message from any other window is ignored (a sibling pane cannot steer this stage)',
  readAddonStageMessage(event({ action: 'ready' }), winB, META) === null
  && readAddonStageMessage({ ...event({ action: 'ready' }), source: null }, winA, META) === null)
ok('a message from another origin is ignored',
  readAddonStageMessage({ ...event({ action: 'ready' }), origin: 'https://evil.invalid' }, winA, META) === null)
ok('a message in another envelope is ignored',
  readAddonStageMessage({ ...event({ action: 'ready' }), data: { type: 'pdfdesk:act', action: 'ready' } }, winA, META) === null
  && readAddonStageMessage(event({ action: 'ready' }), winA, { ...META, messageType: '' }) === null)
ok('ready from this frame is recognized',
  isDeepStrictEqual(readAddonStageMessage(event({ action: 'ready' }), winA, META), { action: 'ready' }))
ok('an unknown action is ignored',
  readAddonStageMessage(event({ action: 'generate-all' }), winA, META) === null)
ok('open-exercise for this chapter keeps the address and section',
  isDeepStrictEqual(readAddonStageMessage(event({ action: 'open-exercise', bookId: BOOK, code: CODE, address: 'thm-exr-1', sectionId: 's-2.2' }), winA, META),
    { action: 'open-exercise', address: 'thm-exr-1', sectionId: 's-2.2' }))
ok('open-exercise for another chapter or book is ignored',
  readAddonStageMessage(event({ action: 'open-exercise', bookId: BOOK, code: 'c02', address: 'thm-exr-1' }), winA, META) === null
  && readAddonStageMessage(event({ action: 'open-exercise', bookId: 'book-2', code: CODE, address: 'thm-exr-1' }), winA, META) === null
  && readAddonStageMessage(event({ action: 'open-exercise', code: CODE, address: 'thm-exr-1' }), winA, META) === null)
ok('open-exercise with a malformed address or section is ignored',
  ['<script>', 'a b', '../x', 'x'.repeat(201)].every(address => readAddonStageMessage(event({ action: 'open-exercise', bookId: BOOK, code: CODE, address }), winA, META) === null)
  && readAddonStageMessage(event({ action: 'open-exercise', bookId: BOOK, code: CODE, address: 'thm-1', sectionId: 's 2' }), winA, META) === null)
ok('open-exercise with nothing to focus is ignored; a section-only request is kept',
  readAddonStageMessage(event({ action: 'open-exercise', bookId: BOOK, code: CODE }), winA, META) === null
  && isDeepStrictEqual(readAddonStageMessage(event({ action: 'open-exercise', bookId: BOOK, code: CODE, sectionId: 's-2.2' }), winA, META),
    { action: 'open-exercise', address: '', sectionId: 's-2.2' }))
delete globalThis.window

/* ---- stage wiring in the reader pane / reader view ---- */
ok('SplitPane draws the addon stage from the lit addon tab and passes the chapter + opener',
  /: tab\.kind === 'addon'\s*\n\s*\? h\(AddonTabStage, \{/u.test(splitText)
  && /bookId: typeof tab\.bookId === 'string' \? tab\.bookId : props\.bookId/u.test(splitText)
  && /code: typeof tab\.code === 'string' \? tab\.code : props\.code/u.test(splitText)
  && /onOpenExercise: props\.onOpenExercise,/u.test(splitText)
  && (splitText.match(/onOpenExercise: props\.onOpenExercise,/gu) ?? []).length === 3, (splitText.match(/onOpenExercise: props\.onOpenExercise,/gu) ?? []).length)
ok('the single column mounts the same addon stage for its lit addon tab and passes the legacy-exercise notice',
  /const addonActive = litTab !== undefined && litTab !== null && litTab\.kind === 'addon'/u.test(paneText)
  && /const addonStage = addonActive\s*\n\s*\? h\(AddonTabStage, \{/u.test(paneText)
  && /onOpenExercise: explainLegacyExerciseJump,/u.test(paneText)
  && /\n\s*addonStage,/u.test(paneText)
  && /onOpenExercise: explainLegacyExerciseJump,\s*\n\s*onExit: exitSplit,/u.test(paneText)
  && /const explainLegacyExerciseJump = useCallback\(\(\) => \{[\s\S]{0,220}showNotice\('请从章节页打开旧的「习题X 解答」产物/u.test(paneText)
  && !/chapter-exercises|TEXTBOOK_EXERCISES|openTextbookAt/u.test(paneText), paneText.slice(paneText.indexOf('const addonStage'), paneText.indexOf('const addonStage') + 900))
ok('ReaderView renders the addon stage in the lit-tab chain and folds the PDF toolbar for it',
  /const addonStage = props\.addonStage === null \|\| props\.addonStage === undefined/u.test(readerText)
  && /const hasAddonStage = props\.addonStage !== null && props\.addonStage !== undefined/u.test(readerText)
  && /const hideTopBar = hasHtmlStage \|\| hasBlankStage \|\| props\.immersiveNote === true \|\| hasAddonStage/u.test(readerText)
  && /: noteStage \?\? htmlStage \?\? chatStage \?\? blankStage \?\? addonStage,/u.test(readerText)
  && /'data-addon-stage': addonStage === null \? undefined : 'true'/u.test(readerText))
ok('a single-column switch to split places a lit addon tab in the chosen pane (like HTML)',
  /shownTab\.kind === 'notebook' \|\| shownTab\.kind === 'chat' \|\| shownTab\.kind === 'blank'[\s\S]{0,80}shownTab\.kind === 'addon'/u.test(paneText))
ok('leaving the split keeps a focused addon tab lit instead of borrowing the other pane’s PDF',
  /tab\.kind === 'notebook' \|\| tab\.kind === 'html' \|\| tab\.kind === 'chat' \|\| tab\.kind === 'blank' \|\| tab\.kind === 'addon'/u.test(splitText))
ok('the single-column strip shows an addon tab and does not let the PDF behind it steal the light',
  tabsText.includes("const showable = tab => tab.kind === 'notebook' || tab.kind === 'html' || tab.kind === 'addon' || layoutTabTarget(tab, base) !== null")
  && /if \(lit !== undefined && lit\.kind === 'addon'\) return/u.test(tabsText)
  && /if \(tab\.kind === 'addon'\) \{\s*\n\s*\/\/ An add-on page is a main-column stage/u.test(tabsText))
ok('the split and the 100% column share the one AddonTabStage export',
  /AddonTabStage,/u.test(splitText.slice(splitText.lastIndexOf('export {')))
  && /import \{ AddonTabStage, ArtifactHtmlStage, SplitWorkspace/u.test(paneText))
ok('the addon tab is a reader stage with no reader target (the PDF stays behind it)',
  layoutTabTarget(ADDON, { bookId: BOOK, code: CODE, title: '第二章 环', fileName: '' }) === null
  && layoutTabTarget({ kind: 'reader' }, { bookId: BOOK, code: CODE, title: '第二章 环', fileName: '' }) !== null)

/* ================================================= E. addon client.js ======= */

/* ---- fake browser for the real packages/math-figure/client.js ---- */
function bootAddonClient(options = {}) {
  const windowListeners = new Map()
  const observers = []
  class FakeMutationObserver {
    constructor(callback) { this.callback = callback; this.disconnected = false; observers.push(this) }
    observe() {}
    disconnect() { this.disconnected = true }
  }
  const makeElement = tag => {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      title: '',
      src: '',
      style: { cssText: '', display: '', background: '' },
      dataset: {},
      attributes: {},
      children: [],
      parentNode: null,
      removed: false,
      listeners: new Map(),
      contentWindow: { messages: [], postMessage(data, origin) { this.messages.push({ data, origin }) } },
      setAttribute(name, value) { this.attributes[String(name)] = String(value) },
      getAttribute(name) { return this.attributes[String(name)] ?? null },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child },
      removeChild(child) { this.children = this.children.filter(item => item !== child); if (child) child.parentNode = null; return child },
      remove() { this.removed = true; if (this.parentNode) this.parentNode.removeChild(this) },
      addEventListener(type, fn) { const list = this.listeners.get(type) || []; list.push(fn); this.listeners.set(type, list) },
      removeEventListener() {},
      focus() { this.focused = true },
    }
    return el
  }
  const body = {
    children: [],
    appendChild(child) { child.parentNode = this; this.children.push(child); return child },
    removeChild(child) { this.children = this.children.filter(item => item !== child); if (child) child.parentNode = null; return child },
    hasAttribute() { return false },
  }
  const document = {
    body,
    documentElement: { hasAttribute: () => false },
    activeElement: null,
    createElement(tag) { return makeElement(tag) },
    getElementById(id) {
      const walk = node => {
        for (const child of node.children || []) {
          if (child.id === id) return child
          const found = walk(child)
          if (found !== null) return found
        }
        return null
      }
      return walk(body)
    },
  }
  const fakeWindow = {
    location: { origin: 'http://127.0.0.1:59721' },
    addEventListener(type, fn) { const list = windowListeners.get(type) || []; list.push(fn); windowListeners.set(type, list) },
    removeEventListener(type, fn) { windowListeners.set(type, (windowListeners.get(type) || []).filter(item => item !== fn)) },
    dispatchEvent(event) { for (const fn of [...(windowListeners.get(event.type) || [])]) fn(event); return true },
    setTimeout: () => 1,
    clearTimeout() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  }
  if (Object.prototype.hasOwnProperty.call(options, 'bridge')) fakeWindow[ADDON_TABS_GLOBAL] = options.bridge
  let loaded = null
  fakeWindow.__ModuleLoader__ = { load(spec) { loaded = spec } }
  class FakeCustomEvent {
    constructor(type, init = {}) { this.type = type; this.detail = init.detail }
  }
  const sandbox = {
    window: fakeWindow,
    document,
    MutationObserver: FakeMutationObserver,
    CustomEvent: FakeCustomEvent,
    console,
    setTimeout: fakeWindow.setTimeout,
    clearTimeout: fakeWindow.clearTimeout,
  }
  vm.createContext(sandbox)
  vm.runInContext(clientSource, sandbox, { filename: 'math-figure-client.js' })
  const factory = loaded.factory(() => ({}))
  const effects = []
  factory.apply({
    effect(fn) { effects.push(fn()) },
    get() { return null },
    on() { return () => {} },
  })
  const fireAction = detail => fakeWindow.dispatchEvent(new FakeCustomEvent('pdfdesk:extension-action', { detail }))
  const sendMessage = (source, data) => {
    for (const fn of [...(windowListeners.get('message') || [])]) fn({ source, data })
  }
  const fireLoad = frame => {
    for (const fn of [...(frame.listeners.get('load') || [])]) fn({})
  }
  return {
    window: fakeWindow,
    document,
    fireAction,
    sendMessage,
    fireLoad,
    overlay: () => document.getElementById('dsh-math-figure-overlay'),
    frame: () => document.getElementById('dsh-math-figure-frame'),
    dispose: () => { for (const effect of effects) if (typeof effect === 'function') effect() },
    listeners: windowListeners,
  }
}
const memoryStore = () => {
  let value = emptyLayout()
  const calls = []
  return {
    calls,
    getWorkspace: () => value,
    dispatchWorkspace: action => { calls.push(action); value = reduceWorkspace(value, action) },
    value: () => value,
  }
}
const openCalls = storeObj => storeObj.calls.filter(action => action.type === 'openTab')

/* ---- bridge present: provider registers and mindmap opens a tab ---- */
{
  const backing = memoryStore()
  const bridge = createAddonTabBridge({ getWorkspace: backing.getWorkspace, dispatchWorkspace: backing.dispatchWorkspace })
  const env = bootAddonClient({ bridge })
  const provider = bridge.providerOf(NAME)
  ok('the addon client registers its mindmap provider at apply (name, label, message type, urlOf)',
    provider !== null && provider.name === NAME && provider.label === '思维导图'
    && provider.messageType === 'pdfdesk-ext:mindmap' && typeof provider.urlOf === 'function', provider)
  ok('the provider URL is the chapter Atlas page: encoded book/code, theme in the query',
    provider.urlOf({ bookId: 'book 1', code: 'c&01', theme: 'dark' }) === '/math-figure/map?book=book%201&code=c%2601&theme=dark'
    && provider.urlOf({ bookId: '书 1', code: 'c01', theme: 'light' }) === '/math-figure/map?book=%E4%B9%A6%201&code=c01&theme=light'
    && provider.urlOf({ bookId: 'b', code: 'c' }) === '/math-figure/map?book=b&code=c&theme=light'
    && provider.urlOf({ bookId: 'b', code: 'c', theme: 'weird' }) === '/math-figure/map?book=b&code=c&theme=light',
    provider === null ? null : provider.urlOf({ bookId: 'book 1', code: 'c&01', theme: 'dark' }))

  env.fireAction({ action: 'ext-math-figure-mindmap', bookId: BOOK, code: CODE, address: '', text: '本章思维导图' })
  ok('ext-math-figure-mindmap opens a workspace tab through the bridge instead of the old overlay',
    openCalls(backing).length === 1 && env.overlay() === null && env.document.body.children.length === 0
    && isDeepStrictEqual(openCalls(backing)[0], {
      type: 'openTab', chapter: KEY, pane: 0,
      tab: { kind: 'addon', name: NAME, bookId: BOOK, code: CODE },
    }), { calls: backing.calls, overlay: env.overlay() !== null })
  ok('the opened tab lands in the real layout store with the addon page staged',
    backing.value().chapters[KEY].panes[0].tabs.some(tab => tab.kind === 'addon')
    && backing.value().chapters[KEY].panes[0].active === 1)
  ok('opening the tab does not generate anything (no fetch/generate call from the bridge)',
    !/map-generate/u.test(clientSource) && !/\/math-figure\/generate/u.test(clientSource)
    && backing.calls.every(action => action.type === 'openTab'))

  // Other actions keep the old overlay and its open payload.
  env.fireAction({ action: 'ext-math-figure-gallery', bookId: 'book-2', code: 'c09', address: '', text: '本章图库' })
  const overlay = env.overlay()
  const frame = env.frame()
  ok('other extension actions still mount the old overlay iframe (src /math-figure/ui)',
    overlay !== null && overlay.style.display === 'flex' && frame !== null && frame.src === '/math-figure/ui',
    { overlay: overlay !== null, src: frame && frame.src })
  env.fireLoad(frame)
  const messages = frame.contentWindow.messages
  ok('the old overlay still receives its theme then the queued open payload',
    messages.length === 2 && messages[0].data.type === 'pdfdesk-ext:theme'
    && messages[0].data.payload.dark === false && messages[1].data.type === 'pdfdesk-ext:open'
    && messages[1].data.payload.action === 'ext-math-figure-gallery'
    && messages[1].data.payload.bookId === 'book-2' && messages[1].data.payload.code === 'c09',
    messages.map(message => message.data))
  messages.length = 0
  env.fireAction({ action: 'ext-math-figure-logic', bookId: BOOK, code: CODE, address: 'thm-1.1', text: '逻辑图' })
  ok('the 逻辑图 action keeps going to the old overlay (not an addon tab)',
    openCalls(backing).length === 1 && overlay.style.display === 'flex'
    && messages.some(message => message.data.type === 'pdfdesk-ext:open' && message.data.payload.action === 'ext-math-figure-logic'),
    { opens: openCalls(backing).length, messages: messages.map(message => message.data) })

  // The old preview button asks for the same chapter’s tab; the overlay hides.
  messages.length = 0
  env.sendMessage(frame.contentWindow, { type: 'pdfdesk-ext:open-mindmap-tab', bookId: 'book-2', code: 'c09' })
  ok('the preview’s pdfdesk-ext:open-mindmap-tab message opens that chapter’s addon tab',
    openCalls(backing).length === 2
    && openCalls(backing)[1].chapter === 'book-2|c09'
    && openCalls(backing)[1].tab.kind === 'addon' && openCalls(backing)[1].tab.name === NAME,
    openCalls(backing))
  ok('after opening the tab the old overlay hides without being removed or reloaded',
    overlay.style.display === 'none' && overlay.removed !== true && env.document.body.children.length === 1
    && frame.src === '/math-figure/ui')
  ok('the preview message from a foreign source is ignored',
    (() => {
      const before = openCalls(backing).length
      env.sendMessage({ messages: [] }, { type: 'pdfdesk-ext:open-mindmap-tab', bookId: 'book-3', code: 'c10' })
      return openCalls(backing).length === before
    })())
  env.dispose()
  ok('disposing the addon bridge unregisters the provider from the host and drops its listeners',
    bridge.providerOf(NAME) === null)
  env.fireAction({ action: 'ext-math-figure-gallery', bookId: BOOK, code: CODE })
  ok('after dispose no overlay is mounted any more', env.overlay() === null || env.overlay().removed === true)
}

/* ---- no bridge (old host): the mindmap action keeps the old overlay ---- */
{
  const env = bootAddonClient({})
  env.fireAction({ action: 'ext-math-figure-mindmap', bookId: BOOK, code: CODE, address: '', text: '本章思维导图' })
  const overlay = env.overlay()
  const frame = env.frame()
  ok('without a host bridge ext-math-figure-mindmap falls back to the old overlay',
    overlay !== null && overlay.style.display === 'flex' && frame !== null && frame.src === '/math-figure/ui')
  env.fireLoad(frame)
  ok('the fallback still forwards the mindmap open payload to the old workbench',
    frame.contentWindow.messages.some(message => message.data.type === 'pdfdesk-ext:open'
      && message.data.payload.action === 'ext-math-figure-mindmap'
      && message.data.payload.bookId === BOOK && message.data.payload.code === CODE),
    frame.contentWindow.messages.map(message => message.data))
  frame.contentWindow.messages.length = 0
  env.sendMessage(frame.contentWindow, { type: 'pdfdesk-ext:open-mindmap-tab', bookId: BOOK, code: CODE })
  ok('the new preview message is a harmless no-op without a bridge (the old preview stays open)',
    overlay.style.display === 'flex' && overlay.removed !== true
    && frame.contentWindow.messages.every(message => message.data.type !== 'pdfdesk-ext:open'))
  // The host's main plugin may apply after this companion: the bridge appears
  // on the window later and the next action registers the provider then.
  const lateBacking = memoryStore()
  const lateBridge = createAddonTabBridge({ getWorkspace: lateBacking.getWorkspace, dispatchWorkspace: lateBacking.dispatchWorkspace })
  env.window[ADDON_TABS_GLOBAL] = lateBridge
  env.fireAction({ action: 'ext-math-figure-mindmap', bookId: 'book-late', code: 'c11' })
  ok('a host bridge that appears after the addon applied still gets the provider on the next action',
    lateBridge.providerOf(NAME) !== null && openCalls(lateBacking).length === 1
    && openCalls(lateBacking)[0].chapter === 'book-late|c11'
    && overlay.style.display === 'none', { provider: lateBridge.providerOf(NAME) !== null, calls: lateBacking.calls, display: overlay.style.display })
  env.dispose()
  ok('dispose unregisters the late provider from the late bridge', lateBridge.providerOf(NAME) === null)
}

/* ---- a bridge that cannot open (old shape / refusal): fall back to overlay ---- */
{
  const env = bootAddonClient({ bridge: { register: () => () => {}, providerOf: () => null, subscribe: () => () => {} } })
  env.fireAction({ action: 'ext-math-figure-mindmap', bookId: BOOK, code: CODE })
  ok('a bridge without openTab keeps the old overlay fallback', env.overlay() !== null && env.overlay().style.display === 'flex')
  env.dispose()
}
{
  const env = bootAddonClient({ bridge: { register: () => () => {}, openTab: () => false, providerOf: () => null, subscribe: () => () => {} } })
  env.fireAction({ action: 'ext-math-figure-mindmap', bookId: BOOK, code: CODE })
  ok('a bridge that refuses the tab keeps the old overlay fallback', env.overlay() !== null && env.overlay().style.display === 'flex')
  env.dispose()
}

/* ================================================= F. ui.html preview button = */

const openTabButton = /<button[^>]*id="btnOpenTab"[^>]*>([\s\S]*?)<\/button>/u.exec(uiHtml)
const openTabMarkup = openTabButton === null ? '' : openTabButton[0]
ok('the old preview has exactly one “在标签中打开” button in its top bar',
  (uiHtml.match(/id="btnOpenTab"/gu) ?? []).length === 1
  && openTabMarkup.includes('type="button"') && openTabMarkup.includes('aria-label="在标签中打开"')
  && openTabMarkup.includes('title="在标签中打开（本章思维导图）"') && /\bhidden\b/u.test(openTabMarkup),
  openTabMarkup.slice(0, 300))
ok('the button is an SVG icon (aria-hidden, decorative) with a currentColor stroke',
  (openTabMarkup.match(/<svg\b/gu) ?? []).length === 1 && openTabMarkup.includes('aria-hidden="true"')
  && openTabMarkup.includes('focusable="false"') && openTabMarkup.includes('stroke="currentColor"')
  && openTabMarkup.includes('viewBox="0 0 24 24"'), openTabMarkup.slice(0, 500))
ok('the button sits before the close button in the top bar (not inside the new-figure toolbar)',
  (() => {
    const bar = uiHtml.slice(uiHtml.indexOf('<header class="topbar"'), uiHtml.indexOf('</header>'))
    const buttonAt = bar.indexOf('id="btnOpenTab"')
    const toolbarAt = bar.indexOf('id="toolbar"')
    const closeAt = bar.indexOf('id="btnClose"')
    return buttonAt > toolbarAt && buttonAt < closeAt
  })())
ok('the button is only visible with a chapter context (book/code) and its click checks it too',
  /els\.btnOpenTab\.hidden = !ready;/u.test(uiHtml)
  && /els\.btnOpenTab\.addEventListener\('click', function \(\) \{\s*\n\s*if \(!contextReady\(\)\) return;\s*\n\s*notifyParentOpenMindmapTab\(\);/u.test(uiHtml))
ok('clicking it posts { type: pdfdesk-ext:open-mindmap-tab, bookId, code } to the parent only',
  /function notifyParentOpenMindmapTab\(\) \{\s*\n\s*if \(!contextReady\(\) \|\| !window\.parent \|\| window\.parent === window\) return;[\s\S]{0,420}window\.parent\.postMessage\(\{\s*\n\s*type: 'pdfdesk-ext:open-mindmap-tab',\s*\n\s*bookId: state\.context\.bookId,\s*\n\s*code: state\.context\.code,\s*\n\s*\}, '\*'\);/u.test(uiHtml),
  uiHtml.slice(uiHtml.indexOf('function notifyParentOpenMindmapTab'), uiHtml.indexOf('function notifyParentOpenMindmapTab') + 600))
ok('the old preview semantics are untouched: mindmap still generates new, close still closes, insert/change notices remain',
  /els\.btnMindmap\.addEventListener\('click', function \(\) \{\s*\n\s*if \(state\.busy\) return;\s*\n\s*void generateNew\('mindmap'\);/u.test(uiHtml)
  && uiHtml.includes("els.btnClose.addEventListener('click', function () {") && uiHtml.includes("window.parent.postMessage({ type: 'pdfdesk-ext:close' }, '*');")
  && uiHtml.includes("type: 'pdfdesk-ext:inserted'") && uiHtml.includes("type: 'pdfdesk-ext:changed'"))
ok('the new preview message type is spelled only in ui.html and the addon client (not in the workbench)',
  uiHtml.includes("type: 'pdfdesk-ext:open-mindmap-tab'") && clientSource.includes("'pdfdesk-ext:open-mindmap-tab'")
  && !/'pdfdesk-ext:open-mindmap-tab'/u.test(splitText) && !/'pdfdesk-ext:open-mindmap-tab'/u.test(registryText))

/* ================================================= G. gating ================ */
ok('the workbench’s “本章思维导图” entry remains the Host extension button (no new client button)',
  !/本章思维导图/u.test(splitText) && !/本章思维导图/u.test(tabsText) && !/本章思维导图/u.test(pluginText)
  && !/本章思维导图/u.test(paneText) && !/本章思维导图/u.test(readerText))
ok('the addon tab kind is only rendered from stored state (an unknown kind is dropped, not invented)',
  /const TAB_KINDS = new Set\(\['reader', 'note', 'blank', 'translated', 'chat', 'html', 'notebook', 'addon'\]\)/u.test(layoutText)
  && !/addonTabActions|openAddonTabEntry/u.test(tabsText))
ok('the new tests’ only source of a provider is the window bridge (no direct import of the addon)',
  !/packages\/math-figure/u.test(registryText) && !/packages\/math-figure/u.test(splitText)
  && !/_pdfdeskAddonTabs/u.test(splitText))

delete globalThis.window
delete globalThis.document

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`WORKSPACE ADDON TAB FAILED (${failures})`)
  process.exit(1)
}
console.log('workspace addon tab ok')
