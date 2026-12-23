/**
 * F1 page actions (app-only): 导出整章 link + layer rail 生成/重试 buttons.
 *
 *   node test/mindmap-f-actions.test.mjs
 *
 * Plain Node only (no DOM, no network, no model). Static/byte assertions on the
 * real renderer (`html.js`/`html-style.js`) and inlined client source:
 *  - app page: exactly one download link (data-mm-export) with an encoded
 *    `/math-figure/map-export?book=&code=&theme=` URL, SVG + 导出整章 text,
 *    download attribute; the URL follows the current theme and safely encodes
 *    special characters in book/code;
 *  - export page: no export link, no layer generate buttons, no app-only client,
 *    no `/math-figure/` write/network code (existing export guarantees kept);
 *  - layer rail: app-only 生成 for `none`, 重试 for `failed`, a disabled spinner
 *    for `generating`; no buttons for `done`, on non-atlas maps, or in export;
 *  - client source: map-layer POST body/action mapping, busy state, toast +
 *    syncNow; export link href is kept in sync with host theme messages and no
 *    JS click handler hijacks the native download link;
 *  - CSS: small rail button / export link styles use existing tokens and keep
 *    AA contrast for the busy state in both light and dark.
 */
import * as S from '../packages/math-figure/src/mindmap/schema.js'
import {
  renderMindmapPage,
  renderMindmapFragment,
  exportClientForTest,
  appClientForTest,
} from '../packages/math-figure/src/mindmap/html.js'
import { mindmapCss } from '../packages/math-figure/src/mindmap/html-style.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return true
  }
  failures += 1
  console.error(`FAIL  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail).slice(0, 700)}`}`)
  return false
}
function section(title) { console.log(`\n== ${title} ==`) }
function count(haystack, needle) {
  if (!needle) return 0
  return haystack.split(needle).length - 1
}
function clone(value) { return JSON.parse(JSON.stringify(value)) }

/* ------------------------------------------------------------- fixture -- */

function makeFixture() {
  let bundle = S.createEmptyBundle('测试书', 'c02', 'fixture-hash', { now: 10 })
  const atlasRaw = {
    zones: [{ id: 'z1', title: '核心问题', order: 0 }],
    nodes: [
      { id: 'n1', label: '整环 $D$ 的商域', summary: '核心问题', zone: 'z1', role: 'core' },
      { id: 'n2', label: '商域为什么存在', summary: '展开逻辑链', zone: 'z1', role: 'key', entry: true, mapKey: 'quotient-field' },
      { id: 'n3', label: '唯一分解与理想', summary: '另一条逻辑链', zone: 'z1', role: 'normal' },
    ],
    edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '推出 $D^{-1}R$', kind: 'implies' }],
  }
  bundle = S.applyGeneratedDoc(bundle, atlasRaw, { mapId: 'm-atlas', now: 11, sourceHash: 'fixture-hash' })
  const chainId = bundle.maps['m-atlas'].doc.nodes.find(node => node.entry === true).mapRef
  bundle = S.applyGeneratedDoc(bundle, {
    nodes: [
      { id: 'c1', label: '目标：存在且最小', summary: '从构造到泛性质', role: 'core' },
      { id: 'c2', label: '为什么良定义？', summary: '等值类与消去律', role: 'key' },
    ],
    edges: [{ id: 'k1', from: 'c1', to: 'c2', label: '追问细节', kind: 'condition' }],
  }, { mapId: chainId, now: 12, sourceHash: 'fixture-hash' })
  const layers = {
    examples: {
      status: 'done',
      items: [{ id: 'ex-1', address: 'thm-ex-1', kind: 'ex', number: '', label: '例 2.1', summary: '例子摘要', nodeIds: ['n1'], sectionId: 's-2.1' }],
    },
    exercises: {
      status: 'done',
      items: [{ id: 'exr-1', address: 'thm-exr-1', kind: 'exr', number: '1', label: '习题一·1', summary: '习题摘要', nodeIds: ['n3'], sectionId: 's-2' }],
    },
  }
  const withLayers = { ...bundle, layers }
  const view = {
    kind: 'mindmap-view',
    schema: 'dsh.mindmap/1',
    book: '测试书',
    code: 'c02',
    bookTitle: '测试书',
    chapterTitle: '第二章 环',
    theme: 'light',
    mode: 'app',
    rev: bundle.rev + 1,
    initialMapId: 'm-atlas',
    atlas: 'm-atlas',
    maps: bundle.maps,
    layers,
    searchIndex: S.buildSearchIndex(withLayers),
    generator: bundle.generator,
    sourceHash: bundle.sourceHash,
    exerciseUrlBase: '/pdfdesk/chapter-exercises',
  }
  return { view, chainId }
}

const { view, chainId } = makeFixture()

function layersView(examples, exercises) {
  return {
    ...view,
    layers: {
      examples: { items: [], ...examples },
      exercises: { items: [], ...exercises },
    },
  }
}
const NONE = Object.freeze({ status: 'none' })
const FAILED = Object.freeze({ status: 'failed', error: '模型超时 500' })
const GENERATING = Object.freeze({ status: 'generating' })

const appPage = renderMindmapPage(view)
const exportPage = renderMindmapPage(view, { mode: 'export' })
const atlasApp = renderMindmapFragment(view, 'm-atlas')
const atlasExport = renderMindmapFragment({ ...view, mode: 'export' }, 'm-atlas')
const chainApp = renderMindmapFragment(view, chainId)
const appClient = appClientForTest()
const exportClient = exportClientForTest()
const CSS = mindmapCss()

function anchorOf(page) {
  const m = /<a\b[^>]*data-mm-export[^>]*>[\s\S]*?<\/a>/u.exec(page)
  return m ? m[0] : ''
}
function hrefOf(anchor) {
  const m = /\bhref="([^"]*)"/u.exec(anchor)
  return m ? m[1].replace(/&amp;/gu, '&') : ''
}
/** Extract the full <button …>…</button> for one layer key (or ''). */
function layerButton(fragment, key) {
  const re = new RegExp(`<button\\b[^>]*data-mm-layer-generate="${key}"[^>]*>[\\s\\S]*?</button>`, 'u')
  const m = re.exec(fragment)
  return m ? m[0] : ''
}
function openTagOf(button) {
  const at = button.indexOf('>')
  return at < 0 ? '' : button.slice(0, at + 1)
}
function relLuminance(hex) {
  const m = /^#([0-9a-f]{6})$/iu.exec(String(hex).trim())
  if (!m) return Number.NaN
  const n = Number.parseInt(m[1], 16)
  return [16, 8, 0].map(shift => ((n >> shift) & 255) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, index) => sum + v * [0.2126, 0.7152, 0.0722][index], 0)
}
function contrast(a, b) {
  const l1 = relLuminance(a)
  const l2 = relLuminance(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}
const LIGHT_BLOCK = (/:root\{([^}]+)\}/u.exec(CSS) || ['', ''])[1]
const DARK_BLOCK = (/:root\[data-theme="dark"\]\{([^}]+)\}/u.exec(CSS) || ['', ''])[1]
function token(block, name) {
  const m = new RegExp(name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&') + ':([^;]+);').exec(block)
  return m ? m[1].trim() : ''
}

/* ====================================================================== */
section('1. app-mode 导出整章 link (single native download anchor)')
{
  const anchor = anchorOf(appPage)
  const exportAnchors = appPage.match(/<a\b[^>]*data-mm-export/gu) ?? []
ok('app page contains one export anchor plus one visible pop-out reading anchor',
  exportAnchors.length === 1 && count(appPage, '<a ') === 2 && count(appPage, 'href=') === 2
  && appPage.includes('data-mm-popout') && appPage.includes('放大阅读')
    && anchor !== '', { exportAnchors: exportAnchors.length, anchors: count(appPage, '<a '), hrefs: count(appPage, 'href=') })
  ok('anchor is styled as a ghost button and labelled 导出整章 with an inline SVG icon',
    anchor.includes('class="mm-btn mm-btn--ghost mm-export"') && anchor.includes('<svg')
    && anchor.includes('<span class="mm-btn-label">导出整章</span>')
    && anchor.includes('aria-label="导出整章（离线自包含 HTML）"') && anchor.includes('title="导出整章为离线自包含 HTML'),
    { anchor: anchor.slice(0, 260) })
  const open = openTagOf(anchor)
  ok('anchor carries a valueless download attribute (browser uses server Content-Disposition filename)',
    /\bdownload(?:\s|>)/u.test(open) && !/\bdownload="/u.test(open), { open })
  ok('href is /math-figure/map-export with encoded canonical book/code and the current theme',
    hrefOf(anchor) === '/math-figure/map-export?book=' + encodeURIComponent('测试书') + '&code=c02&theme=light'
    && anchor.includes('href="/math-figure/map-export?book=' + encodeURIComponent('测试书') + '&amp;code=c02&amp;theme=light"'),
    { href: hrefOf(anchor) })
  const parsed = new URL(hrefOf(anchor), 'http://localhost')
  ok('parsed export URL: same-origin relative path, book/code/theme params round-trip',
    parsed.pathname === '/math-figure/map-export' && parsed.searchParams.get('book') === '测试书'
    && parsed.searchParams.get('code') === 'c02' && parsed.searchParams.get('theme') === 'light')

  const darkPage = renderMindmapPage({ ...view, theme: 'dark' })
  const darkAnchor = anchorOf(darkPage)
  ok('dark theme page renders theme=dark in the export href and data-theme="dark" on <html>',
    darkPage.includes('<html lang="zh-CN" data-theme="dark"') && hrefOf(darkAnchor).endsWith('&theme=dark'))

  const odd = renderMindmapPage({ ...view, book: '书 & "名"/x', code: 'c 02&x' })
  const oddAnchor = anchorOf(odd)
  const oddUrl = new URL(hrefOf(oddAnchor), 'http://localhost')
  ok('special characters (& " space /) in book/code are URI-encoded inside the href (no attribute breakout)',
    oddAnchor !== '' && oddUrl.searchParams.get('book') === '书 & "名"/x' && oddUrl.searchParams.get('code') === 'c 02&x'
    && oddAnchor.includes('%26') && oddAnchor.includes('%22') && oddAnchor.includes('%2F')
    && !oddAnchor.includes('& "'),
    { oddAnchor: oddAnchor.slice(0, 400) })
  ok('app page bytes stay deterministic with the export link',
    renderMindmapPage(view) === appPage && renderMindmapPage({ ...view, theme: 'dark' }) === darkPage)

  ok('app page still shows the 问 AI / 编辑 controls beside the export link', appPage.includes('data-mm-action="ask-toggle"')
    && appPage.includes('data-mm-action="edit-toggle"') && appPage.includes('data-mm-export'))
}

/* ====================================================================== */
section('2. export mode never renders the export link or layer generate buttons')
{
  ok('export page has no data-mm-export / map-export URL / <a> / href=',
    !exportPage.includes('data-mm-export') && !exportPage.includes('/math-figure/map-export')
    && !exportPage.includes('<a ') && !exportPage.includes('href='))
  ok('export page has no 导出整章 wording or download attribute', !exportPage.includes('导出整章')
    && !/\bdownload\b/u.test(exportPage))
  ok('export page and export atlas fragment have no layer generate/retry buttons',
    !exportPage.includes('data-mm-layer-generate') && !atlasExport.includes('data-mm-layer-generate')
    && !atlasExport.includes('mm-layer-generate'))
  ok('export page contains no /math-figure/ endpoint, fetch, or app-only layer/export handlers',
    ['/math-figure/', 'fetch(', 'map-layer', 'map-export', 'onLayerGenerateClick', 'setLayerBusy', 'updateExportLink', 'exportHrefNow']
      .every(needle => !exportPage.includes(needle)),
    { hits: ['/math-figure/', 'fetch(', 'map-layer', 'map-export', 'onLayerGenerateClick', 'setLayerBusy', 'updateExportLink', 'exportHrefNow'].filter(n => exportPage.includes(n)) })
  ok('existing export read-only guarantees: no generate/edit/ask panels and no data-mm-generate',
    !exportPage.includes('data-mm-generate') && !exportPage.includes('data-mm-action="edit-toggle"')
    && !exportPage.includes('data-mm-action="ask-toggle"') && !exportPage.includes('data-mm-panel="edit"')
    && !exportPage.includes('data-mm-panel="ask"'))
  ok('export page keeps read-only controls (zoom/search/layer toggles/layer rail/breadcrumb/minimap)',
    ['data-mm-action="zoom-in"', 'data-mm-search-input', 'data-mm-layer-toggle="examples"', 'data-mm-layer-toggle="exercises"',
      'data-mm-layer-rail', 'data-mm-breadcrumb', 'data-mm-minimap'].every(needle => exportPage.includes(needle)))
  ok('export client source has no app-only additions (map-layer / export link / updateExportLink / fetch)',
    ['data-mm-layer-generate', 'map-layer', '/math-figure/map-layer', 'data-mm-export', 'map-export', 'updateExportLink',
      'exportHrefNow', 'onLayerGenerateClick', 'setLayerBusy', 'fetch(', '/math-figure/'].every(needle => !exportClient.includes(needle)))
  ok('export client still strips the app-only markers (pollTimer absent)',
    !exportClient.includes('mm:app-only:start') && !exportClient.includes('var pollTimer'))

  for (const [label, layers] of [['none', layersView(NONE, NONE)], ['failed', layersView(FAILED, FAILED)], ['generating', layersView(GENERATING, GENERATING)]]) {
    const page = renderMindmapPage(layers, { mode: 'export' })
    const frag = renderMindmapFragment({ ...layers, mode: 'export' }, 'm-atlas')
    ok(`export with layers ${label}: no export link, no layer buttons, no write endpoints`,
      !page.includes('data-mm-export') && !page.includes('data-mm-layer-generate')
      && !frag.includes('data-mm-layer-generate') && !page.includes('/math-figure/') && !page.includes('data-mm-generate'),
      { label })
  }
}

/* ====================================================================== */
section('3. layer rail 生成/重试 buttons in app mode')
{
  ok('layers done (default fixture): app atlas fragment and page render no generate/retry button',
    !atlasApp.includes('data-mm-layer-generate')
    && !appPage.includes('data-mm-layer-generate="examples"') && !appPage.includes('data-mm-layer-generate="exercises"'))

  const noneView = layersView(NONE, NONE)
  const noneFrag = renderMindmapFragment(noneView, 'm-atlas')
  const noneEx = layerButton(noneFrag, 'examples')
  const noneExr = layerButton(noneFrag, 'exercises')
  ok('layers none: both rail buttons exist (data-mm-layer-generate=examples|exercises)',
    noneFrag.includes('data-mm-layer-generate="examples"') && noneFrag.includes('data-mm-layer-generate="exercises"')
    && noneEx !== '' && noneExr !== '')
  ok('layers none: examples button is enabled 生成 with SVG icon and aria-label/title',
    !openTagOf(noneEx).includes('disabled') && noneEx.includes('>生成</button>')
    && noneEx.includes('<svg') && noneEx.includes('aria-label="生成例题图层"') && noneEx.includes('title="生成例题图层'),
    { button: noneEx.slice(0, 300) })
  ok('layers none: exercises button is enabled 生成 with its own label',
    !openTagOf(noneExr).includes('disabled') && noneExr.includes('>生成</button>')
    && noneExr.includes('aria-label="生成习题图层"'))
  ok('layers none still keeps the existing explanatory empty text',
    noneFrag.includes('例题图层尚未生成') && noneFrag.includes('习题图层尚未生成'))

  const failedFrag = renderMindmapFragment(layersView(FAILED, FAILED), 'm-atlas')
  const failEx = layerButton(failedFrag, 'examples')
  const failExr = layerButton(failedFrag, 'exercises')
  ok('layers failed: buttons switch to 重试 (enabled) for both layers',
    failEx.includes('>重试</button>') && failExr.includes('>重试</button>')
    && !openTagOf(failEx).includes('disabled') && !openTagOf(failExr).includes('disabled')
    && failEx.includes('aria-label="重试例题图层"') && failExr.includes('aria-label="重试习题图层"'),
    { failEx: failEx.slice(0, 240) })
  ok('layers failed: error text is still shown and does not replace the retry button',
    failedFrag.includes('图层生成失败') && failedFrag.includes('模型超时 500') && failEx !== '')

  const genFrag = renderMindmapFragment(layersView(GENERATING, GENERATING), 'm-atlas')
  const genEx = layerButton(genFrag, 'examples')
  const genExr = layerButton(genFrag, 'exercises')
  ok('layers generating: buttons exist but are disabled with aria-busy and a spinner + 生成中…',
    genEx !== '' && genExr !== ''
    && openTagOf(genEx).includes('disabled') && openTagOf(genEx).includes('aria-busy="true"')
    && openTagOf(genExr).includes('disabled') && openTagOf(genExr).includes('aria-busy="true"')
    && genEx.includes('mm-spinner') && genEx.includes('生成中…')
    && !genEx.includes('>生成</button>') && !genEx.includes('>重试</button>'),
    { genEx: genEx.slice(0, 300) })
  ok('layers generating: the old 图层正在生成… body text remains',
    genFrag.includes('图层正在生成…'))

  const mixedFrag = renderMindmapFragment(layersView(NONE, FAILED), 'm-atlas')
  const mixedEx = layerButton(mixedFrag, 'examples')
  const mixedExr = layerButton(mixedFrag, 'exercises')
  ok('mixed states: examples none → 生成, exercises failed → 重试 (independent per layer)',
    mixedEx.includes('>生成</button>') && mixedEx.includes('aria-label="生成例题图层"')
    && mixedExr.includes('>重试</button>') && mixedExr.includes('aria-label="重试习题图层"')
    && mixedFrag.includes('例题图层尚未生成'), { mixedEx: mixedEx.slice(0, 160), mixedExr: mixedExr.slice(0, 160) })
  ok('mixed states: the failed layer keeps its error, the none layer does not',
    mixedFrag.includes('模型超时 500') && count(mixedFrag, '图层生成失败') === 1)

  ok('non-atlas maps never get layer rail buttons (rail only on atlas), even when layers are none/failed',
    !chainApp.includes('data-mm-layer-rail') && !chainApp.includes('data-mm-layer-generate'))
  ok('done layers: after a poll replaces the fragment with done, no button is left behind',
    renderMindmapFragment(view, 'm-atlas').includes('mm-layer-item') && !renderMindmapFragment(view, 'm-atlas').includes('data-mm-layer-generate'))
  ok('app page (initial atlas fragment) with none layers renders both buttons',
    count(renderMindmapPage(noneView), 'data-mm-layer-generate="examples"') === 1
    && count(renderMindmapPage(noneView), 'data-mm-layer-generate="exercises"') === 1)
  ok('the layer buttons are inside the layer rail sections (visible when the rail is open), not the topbar',
    (() => {
      const railAt = noneFrag.indexOf('data-mm-layer-rail')
      const topbar = appPage.slice(appPage.indexOf('<header class="mm-topbar">'), appPage.indexOf('</header>'))
      return railAt >= 0
        && noneFrag.indexOf('data-mm-layer-generate="examples"') > railAt
        && noneFrag.indexOf('data-mm-layer-generate="exercises"') > railAt
        && noneFrag.indexOf('mm-layer-generate') > noneFrag.indexOf('data-mm-layer-section="examples"')
        && !topbar.includes('data-mm-layer-generate')
    })())
}

/* ====================================================================== */
section('4. html-client.js wiring: map-layer POST, busy state, toast + syncNow')
{
  ok('app client references the map-layer endpoint and the layer button attribute',
    appClient.includes('/math-figure/map-layer') && appClient.includes('data-mm-layer-generate'))
  const clickStart = appClient.indexOf('async function onLayerGenerateClick')
  const clickEnd = appClient.indexOf('function onEditToggle', clickStart)
  ok('onLayerGenerateClick exists before onEditToggle (segment found)', clickStart > 0 && clickEnd > clickStart)
  const clickSeg = appClient.slice(clickStart, clickEnd)
  ok('map-layer body is {book, code, layer, action} with action failed→retry else generate',
    clickSeg.includes("appPost('/math-figure/map-layer', { book: data.book, code: data.code, layer: layer, action: action })")
    && clickSeg.includes("var action = status === 'failed' ? 'retry' : 'generate'")
    && clickSeg.includes("layer !== 'examples' && layer !== 'exercises'"), { clickSeg: clickSeg.slice(0, 200) })
  ok('layer click is guarded against double-submit and generating/done states',
    clickSeg.includes('if (layerBusy[layer]) return') && clickSeg.includes("status === 'generating'")
    && clickSeg.includes("status === 'done'"))
  ok('in-flight: disabled + aria-busy + spinner + 生成中…; success syncs immediately; failure shows an error toast',
    clickSeg.includes('setLayerBusy(layer, true)') && clickSeg.includes('syncNow()')
    && clickSeg.includes('notify(') && clickSeg.includes(', true)')
    && clickSeg.includes('后台进行中…'))
  ok('layer click never calls generate/save/ask/delete endpoints',
    !clickSeg.includes('map-generate') && !clickSeg.includes('map-save') && !clickSeg.includes('map-ask') && !clickSeg.includes('map-delete'))

  const busyStart = appClient.indexOf('function setLayerBusy')
  const busyEnd = appClient.indexOf('async function onLayerGenerateClick', busyStart)
  const busySeg = appClient.slice(busyStart, busyEnd)
  ok('setLayerBusy: disables the button, sets aria-busy/is-busy, and swaps in a spinner + 生成中…',
    busySeg.includes('b.disabled = true') && busySeg.includes("b.setAttribute('aria-busy', 'true')")
    && busySeg.includes("b.classList.add('is-busy')") && busySeg.includes("mk('span', 'mm-spinner', '')")
    && busySeg.includes('生成中…'))
  ok('setLayerBusy(false) leaves a server-rendered generating button disabled and restores 重试/生成 otherwise',
    busySeg.includes("if (status === 'generating') return") && busySeg.includes("var failed = status === 'failed'")
    && busySeg.includes("var label = failed ? '重试' : '生成'") && busySeg.includes('b.disabled = false'))

  const clickHandlerStart = appClient.indexOf('function onAppClick')
  const clickHandlerEnd = appClient.indexOf('function bindAppEvents', clickHandlerStart)
  const clickHandler = appClient.slice(clickHandlerStart, clickHandlerEnd)
  ok('onAppClick handles [data-mm-layer-generate] before the map-generate entry card handler',
    clickHandler.includes("var layerGen = t.closest('[data-mm-layer-generate]')")
    && clickHandler.includes('if (layerGen.disabled) return')
    && clickHandler.includes('onLayerGenerateClick(layerGen)')
    && clickHandler.indexOf("t.closest('[data-mm-layer-generate]')") < clickHandler.indexOf("t.closest('[data-mm-generate]')"),
    { handler: clickHandler.slice(0, 420) })

  ok('a canvas update during a pending layer POST re-applies the in-flight busy state',
    appClient.slice(appClient.indexOf('function appOnViewUpdate'), appClient.indexOf('/* ---- host bridge')).includes("if (layerBusy.examples) setLayerBusy('examples', true)"))
}

/* ====================================================================== */
section('5. html-client.js: export link href follows book/code/theme; native download is not hijacked')
{
  ok('exportHrefNow builds the encoded export URL from data.book/data.code/data.theme',
    appClient.includes('function exportHrefNow()') && appClient.includes("'/math-figure/map-export?book=' + encodeURIComponent(data.book || '')")
    && appClient.includes("'&code=' + encodeURIComponent(data.code || '')")
    && appClient.includes("'&theme=' + (data.theme === 'dark' ? 'dark' : 'light')"))
  ok('updateExportLink finds [data-mm-export] and updates its href',
    appClient.includes('function updateExportLink()') && appClient.includes("qs('[data-mm-export]', appEl)")
    && appClient.includes("link.setAttribute('href', exportHrefNow())"))
  ok('updateExportLink runs on init, on view updates, and after a host theme message',
    (() => {
      const ready = appClient.slice(appClient.indexOf('function appOnCoreReady'), appClient.indexOf('appApi = {'))
      const viewUpdate = appClient.slice(appClient.indexOf('function appOnViewUpdate'), appClient.indexOf('/* ---- host bridge'))
      const themeAt = appClient.indexOf("msg.action === 'theme'")
      const themeSeg = appClient.slice(themeAt, themeAt + 320)
      return ready.includes('updateExportLink()') && viewUpdate.includes('updateExportLink()')
        && themeSeg.includes('updateExportLink()') && themeSeg.includes("doc.documentElement.setAttribute('data-theme', msg.theme)")
    })())
  ok('poll responses never change the theme or the export link; only the host message and the initial URL own the theme',
    (() => {
      const at = appClient.indexOf('function mergeView')
      const seg = appClient.slice(at, appClient.indexOf('function schedulePoll', at))
      const pollAt = appClient.indexOf('async function pullView')
      const poll = appClient.slice(pollAt, appClient.indexOf('async function syncNow', pollAt))
      const viewUpdate = appClient.slice(appClient.indexOf('function appOnViewUpdate'), appClient.indexOf('/* ---- host bridge'))
      return at >= 0 && !seg.includes('resp.theme') && !seg.includes("setAttribute('data-theme'")
        && poll.includes("&theme=' + (data.theme === 'dark' ? 'dark' : 'light')")
        && viewUpdate.includes('updateExportLink()')
    })())
  ok('the download anchor is not handled in JS (no preventDefault, no location/window.open hijack)',
    !appClient.includes("t.closest('[data-mm-export]')") && !appClient.includes('location.href =')
    && !appClient.includes('window.open(') && !appClient.includes('URL.createObjectURL'))
  ok('app client keeps the app-only block markers so export strips these additions',
    appClient.includes('/* mm:app-only:start */') && appClient.includes('/* mm:app-only:end */'))
}

/* ====================================================================== */
section('6. CSS: small rail button + export link use existing tokens, dark/narrow readable')
{
  ok('CSS defines the rail action button, its icon/spinner sizing and the busy state',
    CSS.includes('.mm-layer-generate{flex:none;height:24px;') && CSS.includes('.mm-layer-generate svg{width:12px;height:12px}')
    && CSS.includes('.mm-layer-generate .mm-spinner{width:10px;height:10px;border-width:1.5px}')
    && CSS.includes('.mm-layer-generate.is-busy{color:var(--mm-info);border-color:var(--mm-info-border);background:var(--mm-surface-2);opacity:1}'))
  ok('CSS styles the export anchor as an underlined-free ghost button with a visible focus ring',
    CSS.includes('.mm-export{text-decoration:none}') && CSS.includes('.mm-export:focus-visible{outline:2px solid var(--mm-focus);outline-offset:2px}'))
  ok('busy-state text contrast is AA (≥4.5:1) in both light and dark token sets',
    contrast(token(LIGHT_BLOCK, '--mm-info'), token(LIGHT_BLOCK, '--mm-surface-2')) >= 4.5
    && contrast(token(DARK_BLOCK, '--mm-info'), token(DARK_BLOCK, '--mm-surface-2')) >= 4.5,
    {
      light: contrast(token(LIGHT_BLOCK, '--mm-info'), token(LIGHT_BLOCK, '--mm-surface-2')),
      dark: contrast(token(DARK_BLOCK, '--mm-info'), token(DARK_BLOCK, '--mm-surface-2')),
    })
  ok('dark tokens for the busy state are defined and light (not the pale light-theme colors)',
    token(DARK_BLOCK, '--mm-info') === '#9ab9ff' && token(DARK_BLOCK, '--mm-surface-2') === '#1b2330'
    && token(DARK_BLOCK, '--mm-info-border') === '#394f7c')
  const narrow = (/@media \(max-width:640px\)\{([\s\S]*?)\n\}/u.exec(CSS) || ['', ''])[1]
  ok('narrow layout keeps the ghost export link icon-only via the existing rule (aria-label provides the name) and never hides the rail text button',
    narrow.includes('.mm-btn--ghost span{display:none}') && narrow.includes('.mm-btn--ghost{width:34px;padding:0}')
    && !narrow.includes('.mm-layer-generate')
    && anchorOf(appPage).includes('aria-label="导出整章（离线自包含 HTML）"'))
  ok('reduced-motion keeps the spinner visible without animation (existing rule covers the new spinner)',
    CSS.includes('@media (prefers-reduced-motion:reduce)') && CSS.includes('.mm-spinner{animation:none;border-right-color:currentColor;opacity:.7}'))
}

/* ====================================================================== */
section('7. app page regression: existing controls/layers wiring untouched')
{
  ok('app page still has zoom/search/ask/edit panels, layer toggles, toolbar counts and breadcrumb',
    ['data-mm-action="zoom-in"', 'data-mm-search-input', 'data-mm-action="ask-toggle"', 'data-mm-action="edit-toggle"',
      'id="mm-ask-panel"', 'id="mm-edit-panel"', 'data-mm-layer-toggle="examples"', 'data-mm-layer-toggle="exercises"',
      'data-mm-breadcrumb', 'data-mm-minimap'].every(needle => appPage.includes(needle)))
ok('app page still opens generated entry cards and lists layer items without a rebuild shortcut',
  !appPage.includes('data-mm-generate="' + chainId + '"')
  && appPage.includes('data-mm-open="' + chainId + '"') && atlasApp.includes('mm-layer-item--exr'))
  ok('app page contains the client app block with ask/generate/save/undo/delete endpoints intact',
    ['/math-figure/map-ask', '/math-figure/map-generate', '/math-figure/map-save', '/math-figure/map-undo', '/math-figure/map-delete']
      .every(needle => appClient.includes(needle)))
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`MINDMAP F ACTIONS FAILED (${failures})`)
  process.exitCode = 1
} else {
  console.log('mindmap f actions ok')
}
