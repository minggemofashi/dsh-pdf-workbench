/**
 * Cross-layer feature-parity guards learned from repeated UI regressions.
 *
 *   node test/feature-parity-guards.test.mjs
 *
 * These are compile-time tripwires; the real click/write behavior is covered by
 * chapter-exercise-route.test.mjs, act-bridge.test.mjs and the browser fixtures.
 */
import { readFileSync } from 'node:fs'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}
const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const reader = source('src/client/app/panes/reader.js')
const readerFeature = source('src/client/features/reader/reader.js')
const theme = source('src/client/app/theme.js')
const split = source('src/client/features/workspace/split.js')
const addressBridge = source('src/client/features/workspace/address-bridge.js')
const html = source('packages/math-figure/src/mindmap/html.js')
const htmlClient = source('packages/math-figure/src/mindmap/html-client.js')
const htmlStyle = source('packages/math-figure/src/mindmap/html-style.js')

/* --------------------- host shell: PDF rail only on PDF -- */
ok('ReaderView marks the HTML stage so CSS can tell it apart from the PDF stage',
  readerFeature.includes("'data-html-stage': htmlStage === null ? undefined : 'true'")
  && readerFeature.includes("'data-addon-stage': addonStage === null ? undefined : 'true'"))
ok('the PDF annotation rail and its edge tab are hidden on HTML, add-on and blank stages',
  /\.md-reader\[data-html-stage="true"\] \.md-rail-wrap,[\s\S]*?\.md-reader\[data-blank-stage="true"\] \.md-rail-tab\s*\{\s*display:\s*none\s*!important;?\s*\}/u.test(theme)
  && theme.includes('.md-reader[data-addon-stage="true"] .md-rail-wrap')
  && theme.includes('.md-reader[data-addon-stage="true"] .md-rail-tab'))

/* -------------------------- mindmap focus / enlarge -- */
ok('专注 mode is visibly different: topbar hides and a floating exit control appears',
  htmlStyle.includes('.mm-app.is-focus .mm-topbar{display:none}')
  && htmlStyle.includes('.mm-app.is-focus .mm-focus-exit{display:inline-flex}')
  && html.includes('mm-focus-exit') && html.includes('data-mm-action="fullscreen"')
  && html.includes('退出专注模式（Esc）'))
ok('放大阅读 is handled in-page and requests real fullscreen instead of relying on target=_blank',
  htmlClient.includes("var popoutLink = t.closest('[data-mm-popout]')")
  && htmlClient.includes('if (e.preventDefault) e.preventDefault()') && htmlClient.includes('toggleReadingFullscreen()')
  && htmlClient.includes('root.requestFullscreen || root.webkitRequestFullscreen')
  && htmlClient.includes('doc.exitFullscreen || doc.webkitExitFullscreen')
  && htmlClient.includes("doc.addEventListener('fullscreenchange', syncReadingFullscreen)")
  && htmlClient.includes("active ? '退出放大' : '放大阅读'"))
const addonStart = split.indexOf('function AddonTabStage(')
const addonEnd = addonStart < 0 ? -1 : split.indexOf('function SplitPane(', addonStart)
const addonStage = addonStart < 0 || addonEnd < 0 ? '' : split.slice(addonStart, addonEnd)
const artifactStart = split.indexOf('function ArtifactHtmlStage(')
const artifactEnd = artifactStart < 0 ? -1 : split.indexOf('function readAddonStageMessage(', artifactStart)
const artifactStage = artifactStart < 0 || artifactEnd < 0 ? '' : split.slice(artifactStart, artifactEnd)
ok('the add-on (mindmap) iframe itself delegates fullscreen, not the HTML-artifact frame',
  addonStage.includes("allow: 'focus-without-user-activation *; fullscreen *'")
  && addonStage.includes('allowFullScreen: true')
  && artifactStage !== ''
  && artifactStage.includes("allow: 'focus-without-user-activation *'")
  && !artifactStage.includes('allowFullScreen'))

/* ------------------- exercise scaffold full loop -- */
ok('startScaffoldTask accepts canonical section targets without a legacy Markdown name',
  reader.includes("const section = typeof payload.section === 'string' ? payload.section : ''")
  && reader.includes("if (name === '' && section === '')")
  && reader.includes("...(section === '' ? {} : { section })")
  && reader.includes('section, homework, book: payload.bookId'))
ok('reopen and regenerate are distinct: running task reopens, finished task can start a new run',
  reader.includes('const active = existing !== null && (existing.state === \'starting\' || existing.state === \'running\')')
  && reader.includes('const reopen = sameTarget && (payload.regenerate !== true || active)')
  && reader.includes("(existing.section || '') === section"))
ok('the bridge forwards only well-shaped scaffold section/regenerate metadata',
  addressBridge.includes("const scaffoldAct = action.indexOf('scaffold') === 0")
  && addressBridge.includes('bridgeActSection(data.section)')
  && addressBridge.includes('...(regenerate ? { regenerate: true } : {})'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`FEATURE PARITY GUARDS FAILED (${failures})`)
  process.exit(1)
}
console.log('feature parity guards ok')
