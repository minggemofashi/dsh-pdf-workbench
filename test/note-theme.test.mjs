/**
 * The note frames follow the shell's light/dark palette (2026-12-11).
 *
 *   node test/note-theme.test.mjs
 *
 * The note pages are complete Host documents in a sandboxed iframe, so their
 * stylesheet cannot see the shell: the client stamps `data-theme="light|dark"`
 * on the page's `<html>` before it becomes `srcDoc`. This pins:
 *   1. `withDocumentTheme`: add / replace / no `<html>` / idempotent / the rest
 *      of the page untouched, and light written explicitly;
 *   2. `readThemeDark`: the theme service first, then the shell's DOM markers,
 *      then the OS preference for an older shell; nothing without a document;
 *   3. `subscribeThemeDark`: `theme/change`, `matchMedia` and the two shell
 *      attributes all re-read, and one disposer removes every witness;
 *   4. the wiring: the frames stamp the page, the note surfaces hand the shell
 *      palette down, and the print dialog's page is never stamped.
 *
 * Plain Node, no browser: the DOM waits are switched on per section through
 * `globalThis` fakes and restored right after.
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/note-theme
 */
import { readFileSync } from 'node:fs'

import { CSS } from '../src/client/app/theme.js'
import { setClientContext } from '../src/client/shared/plugin-context.js'
import {
  readThemeDark,
  subscribeThemeDark,
  useThemeDark,
  withDocumentTheme,
} from '../src/client/shared/theme.js'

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

/* -------------------------------------- 1. stamping the page (pure) -- */

const DARK_PAGE = '<!doctype html>\n<html lang="zh"><body><p>x</p></body></html>'
ok('the first <html> tag gets the dark scheme',
  withDocumentTheme(DARK_PAGE, true)
    === '<!doctype html>\n<html lang="zh" data-theme="dark"><body><p>x</p></body></html>',
  withDocumentTheme(DARK_PAGE, true))
ok('light is written explicitly instead of left to the page default',
  withDocumentTheme('<html lang="zh">', false) === '<html lang="zh" data-theme="light">')
ok('a bare <html> still gets the attribute',
  withDocumentTheme('<html><body>x</body></html>', true) === '<html data-theme="dark"><body>x</body></html>')
ok('a quoted existing data-theme is replaced, not duplicated',
  withDocumentTheme('<html lang="zh" data-theme="light">', true) === '<html lang="zh" data-theme="dark">',
  withDocumentTheme('<html lang="zh" data-theme="light">', true))
ok('an unquoted existing data-theme is replaced too',
  withDocumentTheme('<html data-theme=dark lang="zh">', false) === '<html lang="zh" data-theme="light">',
  withDocumentTheme('<html data-theme=dark lang="zh">', false))
const once = withDocumentTheme('<html lang="zh">', true)
ok('stamping twice is stamping once',
  withDocumentTheme(once, true) === once && once === '<html lang="zh" data-theme="dark">')
ok('the body and every other byte stay untouched',
  withDocumentTheme('<html>\n<body data-theme="dark" class="paper"><p data-theme="x">勿动</p></body>\n</html>', true)
    === '<html data-theme="dark">\n<body data-theme="dark" class="paper"><p data-theme="x">勿动</p></body>\n</html>')
ok('only the first <html> tag changes',
  withDocumentTheme('<html><body><div><html></div></body></html>', true)
    === '<html data-theme="dark"><body><div><html></div></body></html>')
ok('an escaped <html> in text is not an opening tag',
  withDocumentTheme('<p>&lt;html&gt;</p>', true) === '<p>&lt;html&gt;</p>')
ok('a tag that merely starts with html is not touched',
  withDocumentTheme('<htmlx lang="zh">', true) === '<htmlx lang="zh">')
ok('the tag name is matched case-insensitively',
  withDocumentTheme('<HTML LANG="zh">', true) === '<html LANG="zh" data-theme="dark">',
  withDocumentTheme('<HTML LANG="zh">', true))
ok('a fragment with no <html> comes back exactly as given',
  withDocumentTheme('<p data-theme="dark">x</p>', true) === '<p data-theme="dark">x</p>')
ok('a non-string page is the empty fragment',
  withDocumentTheme(null, true) === '' && withDocumentTheme(undefined, false) === '' && withDocumentTheme(42, true) === '')
ok('a newline inside the html tag is still the same tag',
  withDocumentTheme('<html\n  lang="zh"\n>', true) === '<html\n  lang="zh"\n data-theme="dark">',
  withDocumentTheme('<html\n  lang="zh"\n>', true))

/* --------------------------------- 2. reading the shell (fake DOM) -- */

const savedGlobals = {
  document: globalThis.document,
  window: globalThis.window,
  MutationObserver: globalThis.MutationObserver,
}

/** Put the fake browser globals back after a section. */
function restoreGlobals() {
  for (const [key, value] of Object.entries(savedGlobals)) {
    if (value === undefined) delete globalThis[key]
    else globalThis[key] = value
  }
  setClientContext(null)
}

/** A read-only element with just the attributes named. */
function fakeElement(attributes = []) {
  const set = new Set(attributes)
  return {
    hasAttribute: name => set.has(name),
    getAttribute: name => (set.has(name) ? '' : null),
  }
}

/** A document shaped like the shell's. */
function fakeDocument({ body = [], root = [] } = {}) {
  return { body: fakeElement(body), documentElement: fakeElement(root) }
}

/** A matchMedia that answers one scheme and records its listener. */
function fakeWindow({ mediaDark = false, listeners = [] } = {}) {
  const media = {
    matches: mediaDark,
    addEventListener: (type, listener) => listeners.push(listener),
    removeEventListener: (type, listener) => {
      const index = listeners.indexOf(listener)
      if (index >= 0) listeners.splice(index, 1)
    },
  }
  return { matchMedia: () => media, media }
}

/** A client context with an optional theme service and real event plumbing. */
function fakeContext(scheme) {
  const listeners = new Map()
  const service = scheme === null || scheme === undefined
    ? null
    : { getTheme: () => ({ active: { colorScheme: scheme } }) }
  return {
    get: name => (name === 'theme' ? service : null),
    on: (name, listener) => {
      if (!listeners.has(name)) listeners.set(name, new Set())
      listeners.get(name).add(listener)
      return () => listeners.get(name).delete(listener)
    },
    emit: (name, payload) => {
      for (const listener of [...(listeners.get(name) ?? [])]) listener(payload)
    },
    count: name => (listeners.get(name) ?? new Set()).size,
  }
}

/** A MutationObserver stand-in that records construction and observation. */
function fakeMutationObserver() {
  const instances = []
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback
      this.observed = []
      this.disconnected = false
      instances.push(this)
    }

    observe(target, options) {
      this.observed.push({ target, options })
    }

    disconnect() {
      this.disconnected = true
    }
  }
  return { FakeMutationObserver, instances }
}

ok('no document means light, not a throw', readThemeDark() === false)

// The theme service is the source of truth when the running shell has it.
setClientContext(fakeContext('dark'))
ok('the theme service answers dark', readThemeDark() === true)
globalThis.document = fakeDocument()
ok('the service wins over a light shell document', readThemeDark() === true)
setClientContext(fakeContext('light'))
globalThis.document = fakeDocument({ body: ['data-ds-dark-theme'] })
ok('the service also wins over a dark shell document', readThemeDark() === false)

setClientContext(fakeContext(null))
globalThis.document = fakeDocument({ body: ['data-ds-dark-theme'] })
ok('without a service the body marker answers dark', readThemeDark() === true)

globalThis.document = fakeDocument({ root: ['data-ds-theme-source'] })
globalThis.window = fakeWindow({ mediaDark: true })
ok('an older shell with a theme source does not fall back to the OS', readThemeDark() === false)
globalThis.document = fakeDocument()
globalThis.window = fakeWindow({ mediaDark: true })
ok('an older shell without either marker follows the OS preference', readThemeDark() === true)
globalThis.window = fakeWindow({ mediaDark: false })
ok('a light OS preference is light', readThemeDark() === false)

setClientContext({ get: () => ({}) })
globalThis.document = fakeDocument({ body: ['data-ds-dark-theme'] })
ok('a theme service with no getTheme falls back to the DOM', readThemeDark() === true)
setClientContext({ get: () => { throw new Error('not ready') } })
ok('a service that cannot answer yet falls back to the DOM', readThemeDark() === true)

globalThis.document = { body: null, documentElement: fakeElement() }
ok('a document without a body is light', readThemeDark() === false)

restoreGlobals()
ok('the fake DOM did not leak into the next section',
  readThemeDark() === false && globalThis.document === undefined)

/* ---------------------------------- 3. hearing about the change -- */

const { FakeMutationObserver, instances } = fakeMutationObserver()
const mediaListeners = []
globalThis.MutationObserver = FakeMutationObserver
globalThis.window = fakeWindow({ mediaDark: false, listeners: mediaListeners })
globalThis.document = fakeDocument()
const ctx = fakeContext('dark')
setClientContext(ctx)

const seen = []
const off = subscribeThemeDark(dark => seen.push(dark))
ok('the subscription listens to the theme service',
  ctx.count('theme/change') === 1, ctx.count('theme/change'))
ctx.emit('theme/change', { active: { colorScheme: 'dark' } })
ok('a theme/change event reads the service again', seen.at(-1) === true, seen)

ok('the observer watches both shell attributes',
  instances.length === 1
  && instances[0].observed.length === 2
  && instances[0].observed.some(item => item.options.attributeFilter?.includes('data-ds-dark-theme'))
  && instances[0].observed.some(item => item.options.attributeFilter?.includes('data-ds-theme-source')),
  instances[0]?.observed?.map(item => item.options.attributeFilter))

// From here the DOM answers: no service is configured.
setClientContext(null)
instances[0].callback()
ok('a DOM mutation on a light shell reads light', seen.at(-1) === false, seen)
globalThis.document.body = fakeElement(['data-ds-dark-theme'])
instances[0].callback()
ok('a dark body marker makes the next reading dark', seen.at(-1) === true, seen)

globalThis.document = fakeDocument()
ok('the OS media query listener is attached', mediaListeners.length === 1, mediaListeners.length)
globalThis.window.media.matches = true
mediaListeners.at(-1)()
ok('the media listener re-reads the OS preference', seen.at(-1) === true, seen)

off()
ok('one disposer removes the service listener', ctx.count('theme/change') === 0)
ok('one disposer removes the observer', instances[0].disconnected === true)
ok('one disposer removes the media listener', mediaListeners.length === 0)
ok('calling the disposer twice is harmless', (off(), off(), true))

globalThis.MutationObserver = undefined
globalThis.window = undefined
globalThis.document = undefined
const bare = subscribeThemeDark(() => {})
bare()
ok('subscribing without a browser is a no-op, not a throw', true)
ok('a non-function listener is refused', typeof subscribeThemeDark(null) === 'function')

restoreGlobals()
ok('the browser fakes are gone again',
  globalThis.document === undefined && globalThis.window === undefined && globalThis.MutationObserver === undefined)

/* ------------------------------------- 4. the wiring in the surfaces -- */

const themeText = source('shared/theme.js')
ok('the hook is exported for the note surfaces', typeof useThemeDark === 'function')
ok('the hook starts from one reading and re-reads once subscribed',
  /const \[dark, setDark\] = useState\(readThemeDark\)/u.test(themeText)
  && /subscribeThemeDark\(setDark\)/u.test(themeText)
  && /setDark\(readThemeDark\(\)\)/u.test(themeText)
  && /return dark/u.test(themeText), true)

const viewText = source('features/notes/view.js')
const panelText = source('features/notes/panel.js')
const printText = source('features/sessions/dialogs.js')
ok('the note view frame stamps the page with the shell palette',
  viewText.includes("from '../../shared/theme.js'")
  && viewText.includes('srcDoc: withDocumentTheme(html, props.dark === true)'), true)
const stageText = viewText.slice(viewText.indexOf('function NoteViewStage('), viewText.indexOf('function NoteViewButton('))
const panelViewText = viewText.slice(viewText.indexOf('function NoteViewPanel('), viewText.indexOf('function NoteViewStage('))
ok('the floating panel reads the palette and hands it to its frame',
  /const dark = useThemeDark\(\)/u.test(panelViewText)
  && /frameRef: frame,\s*\n\s*dark,/u.test(panelViewText), panelViewText.slice(0, 400))
ok('the stage reads the palette and hands it to both of its frames',
  /const dark = useThemeDark\(\)/u.test(stageText)
  && (stageText.match(/fill: [^\n]+,\s*\n\s*dark,/gu) ?? []).length === 2,
  (stageText.match(/fill: [^\n]+,\s*\n\s*dark,/gu) ?? []).slice(0, 3))
ok('the live preview frame stamps the page with the shell palette',
  panelText.includes("from '../../shared/theme.js'")
  && panelText.includes("srcDoc: withDocumentTheme(typeof props.html === 'string' ? props.html : '', props.dark === true)")
  && /h\(NotePreviewFrame, \{ html: preview\.html, title: format\('notePreviewTitle'\), dark \}\)/u.test(panelText), true)
ok('the print dialog page is never stamped',
  printText.includes('srcDoc: props.html')
  && !printText.includes('withDocumentTheme') && !printText.includes('shared/theme.js') && !printText.includes('data-theme'), true)

const SHEET = CSS.replace(/\/\*[\s\S]*?\*\//g, '')
ok('the dark note frames take the stage background',
  /body\[data-ds-dark-theme\] \.md-note-view-frame,\s*body\[data-ds-dark-theme\] \.md-note-task-preview \{ background: var\(--pdf-bg, var\(--dsw-alias-bg-base\)\); \}/u.test(SHEET),
  SHEET.slice(0, 400))
ok('the print dialog frame keeps the white paper',
  /\.md-print-frame \{[^}]*background: #fff;/u.test(SHEET)
  && !/body\[data-ds-dark-theme\] \.md-print-frame/u.test(SHEET), true)

console.log(`\n${checks} checks`)
if (checks < 30) {
  console.log('FAIL  fewer than 30 checks')
  process.exitCode = 1
}
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exitCode = 1
}
