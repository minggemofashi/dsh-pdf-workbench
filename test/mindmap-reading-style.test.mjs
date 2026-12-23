/**
 * The two mindmap reading layouts and the shared light/dark preference.
 *   node test/mindmap-reading-style.test.mjs
 */
import { readFileSync } from 'node:fs'
import { renderMindmapPage, appClientForTest, exportClientForTest } from '../packages/math-figure/src/mindmap/html.js'
import { mindmapCss } from '../packages/math-figure/src/mindmap/html-style.js'
import { MINDMAP_STYLE_KEY } from '../src/client/shared/storage-keys.js'
import {
  MINDMAP_STYLES, normalizeMindmapStyle, readMindmapStyle, writeMindmapStyle, subscribeMindmapStyle,
} from '../src/client/shared/mindmap-style.js'
import { readAddonStageMessage } from '../src/client/features/workspace/split.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`)
}
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const src = name => read(`../src/client/${name}`)

/* ---- preference: default C, rail optional, invalid values fall back ---- */
ok('style values are focus (C default) and rail (A)', MINDMAP_STYLES.join(',') === 'focus,rail')
ok('unknown/missing values normalize to the C default', normalizeMindmapStyle(undefined) === 'focus' && normalizeMindmapStyle('neon') === 'focus' && normalizeMindmapStyle('rail') === 'rail')
ok('the storage key is the owned pdfdesk:mindmap-style preference', MINDMAP_STYLE_KEY === 'pdfdesk:mindmap-style')
const store = new Map()
const events = []
const listeners = new Map()
const fakeWindow = {
  localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)) },
  addEventListener: (n, f) => { listeners.set(n, [...(listeners.get(n) || []), f]); events.push(['add', n, f]) },
  removeEventListener: (n, f) => { listeners.set(n, (listeners.get(n) || []).filter(x => x !== f)); events.push(['remove', n, f]) },
  dispatchEvent: e => { events.push(['dispatch', e.type, e.detail]); for (const f of [...(listeners.get(e.type) || [])]) f(e) },
}
globalThis.window = fakeWindow
ok('nothing stored reads as the C default', readMindmapStyle() === 'focus')
ok('write rail persists rail and announces it', writeMindmapStyle('rail') === 'rail' && readMindmapStyle() === 'rail'
  && events.some(e => e[0] === 'dispatch' && e[2] === 'rail'))
ok('writing an invalid value persists the safe focus default', writeMindmapStyle('nope') === 'focus' && store.get(MINDMAP_STYLE_KEY) === 'focus')
let announced = ''
const off = subscribeMindmapStyle(next => { announced = next })
fakeWindow.dispatchEvent({ type: 'storage', key: MINDMAP_STYLE_KEY })
ok('a storage event from another window re-reads the style', typeof off === 'function' && announced === 'focus')
off()
ok('unsubscribe removes both witnesses', events.filter(e => e[0] === 'remove').length === 2
  && events.filter(e => e[0] === 'add').map(e => e[1]).join(',') === 'pdfdesk:mindmap-style,storage')
delete globalThis.window

/* ---- renderer: opt-in focus/rail, legacy default kept for raw callers ---- */
const view = {
  book: '测试书', code: 'c17', bookTitle: '测试书', chapterTitle: '第十七章', theme: 'light', rev: 1,
  atlas: 'm-atlas', initialMapId: 'm-atlas',
  maps: { 'm-atlas': { id: 'm-atlas', kind: 'atlas', title: '本章思维导图', summary: '', status: 'done', rev: 1, doc: { zones: [{ id: 'z1', title: '分区一', order: 0 }], nodes: [{ id: 'n1', zone: 'z1', role: 'core', label: '核心问题', summary: '摘要', entry: false }], edges: [] } } },
  layers: { examples: { status: 'none', items: [] }, exercises: { status: 'none', items: [] } },
  searchIndex: [], generator: { name: 'x', version: '1', promptVersion: 'p', layoutVersion: 'l' }, sourceHash: 'h',
}
const page = (extra) => renderMindmapPage({ ...view, ...extra })
const legacy = page({})
const focus = page({ style: 'focus' })
const rail = page({ style: 'rail', theme: 'dark' })
ok('raw callers without style keep the legacy byte shape & no style switch', legacy.includes('<html lang="zh-CN" data-theme="light" data-mm-mode="app">') && !legacy.includes('data-mm-style-choice='))
ok('focus page sets data-mm-style on html and carries style in the payload', focus.includes('<html lang="zh-CN" data-theme="light" data-mm-style="focus" data-mm-mode="app">') && JSON.parse(focus.match(/<script type="application\/json" id="mm-view-data">([\s\S]*?)<\/script>/)[1]).style === 'focus')
ok('focus is the default topbar choice', /data-mm-style-choice="focus" aria-pressed="true"/.test(focus) && /data-mm-style-choice="rail" aria-pressed="false"/.test(focus))
ok('rail page marks rail and dark theme on html', rail.includes('data-theme="dark" data-mm-style="rail"') && /data-mm-style-choice="rail" aria-pressed="true"/.test(rail))
ok('rail deep link carries &style=rail into export and popout', rail.includes('map-export?book=') && rail.includes('&amp;style=rail') && rail.includes('map?book=') && rail.includes('data-mm-popout'))
ok('focus uses no redundant style query', !focus.includes('&amp;style=rail') && focus.includes('map-export?book='))
const focusBar = focus.slice(focus.indexOf('<header class="mm-topbar">'), focus.indexOf('</header>', focus.indexOf('<header class="mm-topbar">')))
ok('both style switches stay inside the single topbar', focusBar.includes('class="mm-style-switch"') && focusBar.indexOf('mm-style-switch') < focusBar.indexOf('class="mm-tools"'))
const css = mindmapCss()
ok('styles expose both C focus and A rail roots', css.includes('.mm-studio-focus{') && css.includes('.mm-studio-rail{') && css.includes('.mm-studio-board'))
ok('reviewed light and dark palettes are both present', css.includes('--mm-bg:#F6F1E7') && css.includes('--mm-bg:#0A151E') && css.includes('.mm-style-switch'))
ok('studio client is included for app and export, legacy core still present', appClientForTest().includes('__MM_STUDIO__') && exportClientForTest().includes('__MM_STUDIO__') && appClientForTest().includes('setMindmapStyle'))
ok('export client has no app-only persistence or fetch hooks', !/fetch\(|updateExportLink|exportHrefNow|appOnStyleChange|localStorage/.test(exportClientForTest()))

/* ---- wiring: settings, add-on stage, theme inheritance ---- */
const dialog = src('features/settings/dialog.js')
const prefsSrc = src('shared/mindmap-style.js')
const split = src('features/workspace/split.js')
const theme = src('app/theme.js')
const figure = read('../packages/math-figure/client.js')
const htmlClient = read('../packages/math-figure/src/mindmap/html-client.js')
const locale = src('shared/locale.js')
ok('settings has the mindmap-style row with both choices', dialog.includes("data-setting': 'mindmap-style'") && dialog.includes('settingsMindmapStyleFocus') && dialog.includes('settingsMindmapStyleRail') && dialog.includes('writeMindmapStyle(event.target.value)'))
ok('both locale tables contain the new labels', ['zh', 'en'].every(() => (locale.match(/settingsMindmapStyle: /g) || []).length === 2) && locale.includes('聚焦图谱（默认）') && locale.includes('Focus Atlas (default)'))
ok('stage is style-aware and passes the style in its URL only when rail', figure.includes("styleAware: true") && figure.includes("const style = value.style === 'rail' ? 'rail' : ''") && figure.includes("'&style=' + style"))
ok('stage receives storage-backed style, forwards it by message and exposes data attributes', split.includes('useMindmapStyle') && split.includes("action: 'style'") && split.includes('style-changed') && split.includes("'data-reading-style'") && split.includes("'data-reading-theme'"))
ok('host chrome stays on the DSH token map; the mindmap palette stays inside the frame',
  !theme.includes('.md-root:has(.md-addon-stage[data-reading-style])')
  && !theme.includes('--pdf-bg: #F6F1E7') && !theme.includes('--pdf-bg: #0A151E')
  && theme.includes('--pdf-bg: var(--dsw-alias-bg-base)')
  && split.includes("'data-reading-style'") && split.includes("'data-reading-theme'"))
ok('client core owns the live switch, host message and export style sync', htmlClient.includes("data.theme = msg.theme") && htmlClient.includes("msg.action === 'style'") && htmlClient.includes("data.style === 'rail' ? '&style=rail' : ''") && htmlClient.includes("window.parent.postMessage({ type: 'pdfdesk-ext:mindmap', action: 'style-changed'"))
ok('preference hooks exist for settings and add-on stage', prefsSrc.includes('useMindmapStyle') && prefsSrc.includes('subscribeMindmapStyle'))
const frame = {}
globalThis.window = { location: { origin: 'http://same-origin.test' } }
const frameMeta = { messageType: 'pdfdesk-ext:mindmap', bookId: 'b', code: 'c' }
const styleMsg = { type: 'pdfdesk-ext:mindmap', action: 'style-changed', style: 'rail' }
ok('an addon frame may report a valid style change only from itself/same origin',
  JSON.stringify(readAddonStageMessage({ source: frame, origin: 'http://same-origin.test', data: styleMsg }, frame, frameMeta)) === JSON.stringify({ action: 'style-changed', style: 'rail' })
  && readAddonStageMessage({ source: {}, origin: 'http://same-origin.test', data: styleMsg }, frame, frameMeta) === null
  && readAddonStageMessage({ source: frame, origin: 'http://same-origin.test', data: { ...styleMsg, style: 'neon' } }, frame, frameMeta) === null)
delete globalThis.window

console.log(`\n${checks} checks`)
if (failures) { console.error(`MINDMAP READING STYLE FAILED (${failures})`); process.exit(1) }
console.log('mindmap reading style ok')
