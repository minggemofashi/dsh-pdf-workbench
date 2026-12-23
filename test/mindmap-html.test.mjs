/**
 * Mindmap D-page: deterministic interactive HTML renderer + in-page client.
 *
 *   node test/mindmap-html.test.mjs
 *
 * Plain Node only (no DOM, no network, no model calls, no browser). It checks:
 *  - byte determinism, self-containment (no http(s), no external assets),
 *    KaTeX + WOFF2 data-URL inlining and `</script>`-safe JSON embedding;
 *  - label math via illustration/math-text (valid → KaTeX, invalid/untrusted →
 *    escaped plain text) and HTML/attribute escaping against injection;
 *  - the frozen D2↔D-page view contract (payload fields, fragments, state),
 *    entry-card generation buttons separated from the card itself, status
 *    badges, default-off layers, breadcrumbs (atlas → chain → inner/orphan),
 *    search index taken from the view without triggering generation;
 *  - export mode: no edit/generate/ask/delete/undo controls, no fetch, no
 *    postMessage, no `/math-figure/` endpoints, no node source/jump entries;
 *  - app-only client blocks are stripped for export and the read-only client
 *    keeps pan/zoom/search/layers/breadcrumb/entry-open; the app client keeps
 *    polling/edit/ask/generate wiring with no clock/randomness.
 *
 * Real interaction (wheel anchor, drag pan, search jump, generate → done,
 * revise/undo, JSON 400/409, delete, export no-network) is exercised by the
 * headless Edge script `.dsh-scratch/mindmap-samples/edge-verify.mjs`, which
 * runs outside this repo (Edge cannot be launched from the confined test box).
 */
import vm from 'node:vm'
import * as S from '../packages/math-figure/src/mindmap/schema.js'
import {
  renderMindmapPage,
  renderMindmapFragment,
  exportClientForTest,
  appClientForTest,
} from '../packages/math-figure/src/mindmap/html.js'
import { mindmapCss, mindmapStyleSheet } from '../packages/math-figure/src/mindmap/html-style.js'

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
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail).slice(0, 700)}`)
}

function section(title) {
  console.log(`\n== ${title} ==`)
}

function count(haystack, needle) {
  if (!needle) return 0
  return haystack.split(needle).length - 1
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

/** WCAG relative luminance / contrast for a #rrggbb token (for dark-theme AA checks). */
function relLuminance(hex) {
  const m = /^#([0-9a-f]{6})$/iu.exec(String(hex).trim())
  if (!m) return Number.NaN
  const n = Number.parseInt(m[1], 16)
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}
function contrastRatio(a, b) {
  const l1 = relLuminance(a)
  const l2 = relLuminance(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}
const CSS_TEXT = mindmapCss()
const DARK_BLOCK = (/:root\[data-theme="dark"\]\{([^}]+)\}/u.exec(CSS_TEXT) || ['', ''])[1]
function darkToken(name) {
  const m = new RegExp(name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&') + ':([^;]+);').exec(DARK_BLOCK)
  return m ? m[1].trim() : ''
}

/* ------------------------------------------------------------- fixture -- */

function makeFixture() {
  let bundle = S.createEmptyBundle('测试书', 'c02', 'fixture-hash', { now: 10 })
  const atlasRaw = {
    zones: [
      { id: 'z1', title: '分区 $\\mathbb{Z}$ 与零因子', order: 0 },
      { id: 'z2', title: '商域的构造', order: 1 },
    ],
    nodes: [
      { id: 'n1', label: '整环 $D$ 的商域', summary: '含 $\\frac{a}{b}$ 与 $D^{-1}R$', zone: 'z1', role: 'core' },
      { id: 'n2', label: '商域为什么存在', summary: '展开逻辑链', zone: 'z2', role: 'key', entry: true, mapKey: 'quotient-field' },
      { id: 'n3', label: '注入 </script><script>alert(1)</script> 与 <img src=x onerror=alert(1)>', summary: '普通节点的转义探针', zone: 'z2', role: 'normal' },
      { id: 'n4', label: '坏公式 $\\frac{', summary: '无效数学应回退为纯文本', zone: 'z1', role: 'warning' },
      { id: 'n5', label: '反例：$\\mathbb{Z}_6$', summary: '有零因子时消去律失效', zone: 'z2', role: 'counterexample' },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', label: '推出 $D^{-1}R$', kind: 'implies' },
      { id: 'e2', from: 'n4', to: 'n1', label: '零因子反例', kind: 'counter' },
      { id: 'e3', from: 'n3', to: 'n5', label: '普通边', kind: 'compare' },
    ],
  }
  bundle = S.applyGeneratedDoc(bundle, atlasRaw, { mapId: 'm-atlas', now: 11, sourceHash: 'fixture-hash' })
  const chainId = bundle.maps['m-atlas'].doc.nodes.find(node => node.entry === true).mapRef
  const chainRaw = {
    nodes: [
      { id: 'c1', label: '目标：存在且最小', summary: '从构造到泛性质', role: 'core' },
      { id: 'c2', label: '为什么良定义？', summary: '展开等值类与消去律的细节', role: 'key', entry: true, mapKey: 'well-defined' },
      { id: 'c3', label: '构造 $D^{-1}R$', summary: '形式分数与等值类', role: 'key' },
    ],
    edges: [
      { id: 'k1', from: 'c1', to: 'c2', label: '追问细节', kind: 'condition' },
      { id: 'k2', from: 'c1', to: 'c3', label: '构造', kind: 'implies' },
    ],
  }
  bundle = S.applyGeneratedDoc(bundle, chainRaw, { mapId: chainId, now: 12, sourceHash: 'fixture-hash' })
  const innerId = bundle.maps[chainId].doc.nodes.find(node => node.entry === true).mapRef
  const layers = {
    examples: {
      status: 'done',
      items: [
        { id: 'ex-1', address: 'thm-ex-1', kind: 'ex', number: '', label: '例 2.1', summary: '含 $x^2$ 的例题摘要', nodeIds: ['n1'], sectionId: 's-2.1' },
        { id: 'ex-2', address: 'thm-ex-2', kind: 'ex', number: '3', label: '', summary: '无标签时由 sectionId 推导编号', nodeIds: ['n3'], sectionId: 's-2.2' },
      ],
    },
    exercises: {
      status: 'done',
      items: [
        { id: 'exr-1', address: 'thm-exr-1', kind: 'exr', number: '3', label: '习题二·3', summary: '习题摘要含 <b>标签</b> 与 $\\mathbb{Z}$', nodeIds: ['n1', 'n5'], sectionId: 's-2' },
        { id: 'exr-2', address: 'thm-exr-2', kind: 'exr', number: '4', label: '', summary: '未标 label 的习题（回退推导）', nodeIds: ['n5'], sectionId: 's-2.2' },
      ],
    },
  }
  bundle = { ...bundle, layers, rev: (bundle.rev || 0) + 1, updatedAt: 20 }

  const view = {
    kind: 'mindmap-view',
    schema: 'dsh.mindmap/1',
    book: '测试书',
    code: 'c02',
    bookTitle: '测试书',
    chapterTitle: '第二章 环',
    theme: 'light',
    mode: 'app',
    rev: bundle.rev,
    initialMapId: 'm-atlas',
    atlas: 'm-atlas',
    maps: bundle.maps,
    layers: bundle.layers,
    searchIndex: S.buildSearchIndex(bundle),
    generator: bundle.generator,
    sourceHash: bundle.sourceHash,
    exerciseUrlBase: '/pdfdesk/chapter-exercises',
  }
  return { bundle, view, chainId, innerId }
}

const { bundle, view, chainId, innerId } = makeFixture()

function pageOf(v, opts) {
  return renderMindmapPage(v, opts)
}

function payloadOf(page) {
  const match = /<script type="application\/json" id="mm-view-data">([\s\S]*?)<\/script>/u.exec(page)
  if (!match) throw new Error('mm-view-data script not found')
  return { raw: match[1], data: JSON.parse(match[1]) }
}

function tagOf(fragment, needle) {
  const at = fragment.indexOf(needle)
  if (at < 0) return ''
  const openStart = fragment.lastIndexOf('<div', at)
  const openEnd = fragment.indexOf('>', at)
  return fragment.slice(openStart, openEnd + 1)
}

function withMap(v, mapId, patch) {
  return { ...v, maps: { ...v.maps, [mapId]: { ...v.maps[mapId], ...patch } } }
}

function withExtraMap(v, map) {
  return { ...v, maps: { ...v.maps, [map.id]: map } }
}

const appPage = pageOf(view)
const exportPage = pageOf(view, { mode: 'export' })
const appPayload = payloadOf(appPage)
const exportPayload = payloadOf(exportPage)
const atlasFragApp = renderMindmapFragment(view, 'm-atlas')
const atlasFragExport = renderMindmapFragment({ ...view, mode: 'export' }, 'm-atlas')
const chainFragApp = renderMindmapFragment(view, chainId)

/* ====================================================================== */
section('1. module surface & deterministic bytes')
ok('renderMindmapPage is a function', typeof renderMindmapPage === 'function')
ok('renderMindmapFragment is a function', typeof renderMindmapFragment === 'function')
ok('mindmapCss / mindmapStyleSheet are functions', typeof mindmapCss === 'function' && typeof mindmapStyleSheet === 'function')
ok('app page starts with <!doctype html>', appPage.startsWith('<!doctype html>'))
ok('app page is complete HTML', /<\/html>\s*$/u.test(appPage))
ok('same view → byte-identical app page', renderMindmapPage(view) === appPage)
ok('same view → byte-identical export page', renderMindmapPage(view, { mode: 'export' }) === exportPage)
ok('same view → byte-identical fragment', renderMindmapFragment(view, 'm-atlas') === atlasFragApp)
ok('deterministic with a cloned view', renderMindmapPage(clone(view)) === appPage)
ok('map key order in view does not change bytes', (() => {
  const reversed = { ...view, maps: Object.fromEntries(Object.entries(view.maps).reverse()) }
  return renderMindmapPage(reversed) === appPage
})())
ok('fragment deterministic across calls', renderMindmapFragment(view, chainId) === renderMindmapFragment(view, chainId))
ok('no clock / randomness tokens in the app page', !/Date\.now|Math\.random|new Date\(/u.test(appPage))
ok('no clock / randomness tokens in the export page', !/Date\.now|Math\.random|new Date\(/u.test(exportPage))
ok('no local machine paths leak into the page', !appPage.includes(process.cwd()) && !/[A-Za-z]:[\\/]Users[\\/]/u.test(appPage) && !appPage.includes('file://'))
ok('style is inlined in a single <style id="mm-style">', count(appPage, '<style id="mm-style">') === 1 && count(exportPage, '<style id="mm-style">') === 1)
ok('theme is on <html data-theme>', appPage.includes('<html lang="zh-CN" data-theme="light" data-mm-mode="app">'))
ok('dark theme override renders data-theme="dark"', pageOf({ ...view, theme: 'dark' }).includes('<html lang="zh-CN" data-theme="dark" data-mm-mode="app">'))
ok('unknown theme falls back to light', pageOf({ ...view, theme: 'neon' }).includes('data-theme="light"'))

/* ====================================================================== */
section('2. self-contained: no external URLs / resources')
ok('app page has no http(s) URL', !/https?:\/\//iu.test(appPage))
ok('export page has no http(s) URL', !/https?:\/\//iu.test(exportPage))
ok('fragment has no http(s) URL', !/https?:\/\//iu.test(atlasFragApp))
ok('no external script/link/img/iframe tags', !/<(?:script|link|img|iframe|object|embed|audio|video|source)\b[^>]*\b(?:src|href)=/iu.test(appPage))
// F1: the app topbar gains exactly one download link (导出整章); no node-level
// links exist and the export page still has no links at all.
ok('app links are export and visible pop-out reading; export page has no links at all', (() => {
  const anchors = appPage.match(/<a\b[^>]*>/gu) ?? []
  const exportAnchors = anchors.filter(tag => tag.includes('data-mm-export') && tag.includes('href="/math-figure/map-export?book=') && tag.includes('&amp;code=') && tag.includes('download'))
  return anchors.length === 2 && exportAnchors.length === 1 && anchors.some(tag => tag.includes('data-mm-popout') && tag.includes('target="_blank"') && tag.includes('放大阅读')) && count(appPage, 'href=') === 2 && count(exportPage, '<a ') === 0 && count(exportPage, 'href=') === 0
})())
ok('no CSS @import or url(http…)', !/@import\b/u.test(appPage) && !/url\(\s*['"]?https?:/iu.test(appPage))
ok('no relative font files left (url(fonts/…) stripped)', !/url\(['"]?fonts\//u.test(appPage))
ok('KaTeX fonts are inlined as data:font/woff2', appPage.includes('data:font/woff2;base64,') && exportPage.includes('data:font/woff2;base64,'))
ok('KaTeX stylesheet is scoped under .mi-math', appPage.includes('.mi-math .katex') && mindmapStyleSheet().includes('.mi-math .katex'))
ok('only two <script> elements in app page (JSON + client)', count(appPage, '<script') === 2 && count(appPage, '</script>') === 2)
ok('only two <script> elements in export page (JSON + read-only client)', count(exportPage, '<script') === 2 && count(exportPage, '</script>') === 2)
ok('no inline event-handler attributes in rendered markup', !/<[^>]*\son(?:click|load|error|mouseover|focus)\s*=\s*["']/iu.test(atlasFragApp))
ok('exerciseUrlBase is forced to a same-origin relative path', (() => {
  const evil = pageOf({ ...view, exerciseUrlBase: 'https://evil.example/x' })
  const data = payloadOf(evil).data
  return data.exerciseUrlBase === '/pdfdesk/chapter-exercises' && !/https?:\/\//iu.test(evil)
})())

/* ====================================================================== */
section('3. JSON embedding & injection safety')
ok('payload raw JSON contains no raw "<" or ">" or "&"', !/[<>&]/u.test(appPayload.raw) && !/[<>&]/u.test(exportPayload.raw))
ok('payload parses back to the contract shape', appPayload.data.kind === 'mindmap-view'
  && appPayload.data.schema === 'dsh.mindmap/1'
  && appPayload.data.book === '测试书' && appPayload.data.code === 'c02'
  && appPayload.data.theme === 'light' && appPayload.data.mode === 'app'
  && appPayload.data.atlas === 'm-atlas' && appPayload.data.initialMapId === 'm-atlas'
  && appPayload.data.rev === view.rev && appPayload.data.exerciseUrlBase === '/pdfdesk/chapter-exercises')
ok('payload carries maps/layers/searchIndex/generator/sourceHash/state/fragments', (() => {
  const d = appPayload.data
  return Object.keys(d.maps).length === 3
    && Array.isArray(d.layers.examples.items) && Array.isArray(d.layers.exercises.items)
    && Array.isArray(d.searchIndex) && d.generator && d.generator.name === bundle.generator.name
    && typeof d.sourceHash === 'string' && d.state && d.state['m-atlas'].status === 'done'
    && Object.keys(d.fragments).length === 3
})())
ok('payload state has hasPrev/status/rev/stale/orphan/error', (() => {
  const st = appPayload.data.state['m-atlas']
  return st && st.status === 'done' && st.hasPrev === false && st.stale === false && st.orphan === false && typeof st.error === 'string' && typeof st.rev === 'number'
})())
ok('fragments cover every map and equal renderMindmapFragment', (() => {
  const d = appPayload.data
  return d.fragments['m-atlas'] === atlasFragApp && d.fragments[chainId] === chainFragApp && d.fragments[innerId] === renderMindmapFragment(view, innerId)
})())
ok('payload does not carry stray view fields (allowlisted only)', (() => {
  const marker = { ...view, secretLocalPath: 'C:\\Users\\someone\\secret', injected: '</script>' }
  const p = payloadOf(pageOf(marker))
  return !('secretLocalPath' in p.data) && !('injected' in p.data) && !p.raw.includes('secretLocalPath') && !p.raw.includes('C:\\\\Users')
})())
ok('</script> in a label never closes the JSON script', !appPage.includes('</script><script>alert(1)'))
ok('injected <script> alert is escaped in HTML', appPage.includes('&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;'))
ok('injected <img onerror> is escaped', appPage.includes('&lt;img src=x onerror=alert(1)&gt;') && !appPage.includes('<img src=x'))
ok('script tag count stays 2 despite the injection label', count(appPage, '<script') === 2 && count(appPage, '</script>') === 2)
ok('injected label appears as JSON unicode escapes, not raw markup', appPayload.raw.includes('\\u003c/script\\u003e') && !appPayload.raw.includes('</script>'))
ok('quotes in titles/attrs are escaped', (() => {
  const evil = withMap(view, 'm-atlas', { title: '标题 " onmouseover="alert(1)" <x>' })
  const p = pageOf(evil)
  return p.includes('&quot; onmouseover=&quot;alert(1)&quot; &lt;x&gt;') && !/\sonmouseover="/u.test(p) && !p.includes('title="标题 " onmouseover')
})())
ok('layer summary injection is escaped', atlasFragApp.includes('习题摘要含 &lt;b&gt;标签&lt;/b&gt; 与') && !atlasFragApp.includes('<b>标签</b>'))
ok('edge/zone/error/layer-summary text is escaped (no raw tags)', (() => {
  const f = renderMindmapFragment(withMap(view, 'm-atlas', { error: '<img onerror=alert(9)>', status: 'failed', stale: true }), 'm-atlas')
  return f.includes('&lt;img onerror=alert(9)&gt;') && !f.includes('<img onerror=alert(9)>')
})())

/* ====================================================================== */
section('4. label math via illustration/math-text')
ok('valid inline math renders KaTeX spans', atlasFragApp.includes('class="mi-math"') && atlasFragApp.includes('class="katex"'))
ok('zone title math renders', (() => {
  const m = /<div class="mm-zone-title">([\s\S]*?)<\/div>/u.exec(atlasFragApp)
  return !!m && m[1].includes('mi-math') && m[1].includes('katex')
})())
ok('edge label math renders', (() => {
  const m = /<div class="mm-edge-label[^>]*>([\s\S]*?)<\/div><\/div>/u.exec(atlasFragApp)
  return !!m && m[1].includes('mi-math')
})())
ok('summary math renders', atlasFragApp.includes('含 <span class="mi-math">'))
ok('invalid math falls back to escaped plain text (no throw, no KaTeX)', (() => {
  const f = atlasFragApp
  const n = tagOf(f, 'data-mm-node-id="n4"')
  const start = f.indexOf('data-mm-node-id="n4"')
  const end = f.indexOf('data-mm-node-id="n5"', start)
  const seg = f.slice(start, end)
  return seg.includes('坏公式 $\\frac{') && !seg.includes('class="katex"')
})())
ok('invalid math label does not break the rest of the graph', atlasFragApp.includes('data-mm-node-id="n1"') && atlasFragApp.includes('data-mm-node-id="n5"'))
const noLayers = { examples: { status: 'none', items: [] }, exercises: { status: 'none', items: [] } }
function singleNodeFragment(label) {
  const doc = { nodes: [{ id: 'x1', label, role: 'normal' }], edges: [], zones: [] }
  const v = { ...withMap(view, 'm-atlas', { doc }), layers: noLayers }
  return renderMindmapFragment(v, 'm-atlas')
}
ok('untrusted \\href math is rejected and not turned into a link', (() => {
  const f = singleNodeFragment('危险 $\\href{https://evil.example/p}{点我}$')
  const plain = f.replace(/<[^>]+>/gu, '')
  return plain.includes('危险 $\\href{https://evil.example/p}{点我}$') && !f.includes('class="katex"') && !f.includes('href="') && !f.includes('<a ')
})())
ok('broken display math falls back without throwing', (() => {
  const f = singleNodeFragment('$$\\frac{$$')
  return typeof f === 'string' && f.includes('data-mm-node-id="x1"') && f.includes('$$\\frac{$$') && !f.includes('class="katex"')
})())
ok('math cache is deterministic (same math → identical bytes)', renderMindmapFragment(view, 'm-atlas') === atlasFragApp)
ok('summary math broken across layout lines is re-wrapped atomically and rendered by KaTeX', (() => {
  const doc = { nodes: [{ id: 's1', label: '数学摘要', summary: '分式构造的良定义会失效；反例：$\\mathbb{Z}_6$', role: 'normal' }], edges: [], zones: [] }
  const f = renderMindmapFragment({ ...withMap(view, 'm-atlas', { doc }), layers: { examples: { status: 'none', items: [] }, exercises: { status: 'none', items: [] } } }, 'm-atlas')
  const m = /<div class="mm-node-summary">([\s\S]*?)<\/div>/u.exec(f)
  return !!m && m[1].includes('class="katex"') && m[1].includes('mm-line--math') && !m[1].includes('$\\') && (m[1].match(/class="mm-line/g) || []).length === 2
})())
ok('summary with invalid math still falls back to escaped plain text (no throw)', (() => {
  const doc = { nodes: [{ id: 's1', label: '数学摘要', summary: '坏摘要 $\\frac{ 与 $\\href{https://evil.example/x}{x}$', role: 'normal' }], edges: [], zones: [] }
  const f = renderMindmapFragment({ ...withMap(view, 'm-atlas', { doc }), layers: { examples: { status: 'none', items: [] }, exercises: { status: 'none', items: [] } } }, 'm-atlas')
  return f.includes('坏摘要') && !f.includes('class="katex"') && !f.includes('href="') && f.includes('$\\frac{')
})())
ok('layer "关联知识节点" chip renders node-label math too', /class="mm-layer-link" data-mm-focus-node="n1"[^>]*>整环 <span class="mi-math">/u.test(atlasFragApp))

/* ====================================================================== */
section('5. contract: fragment, breadcrumbs, search, statuses, layers')
ok('fragment has no html/head/style/script wrappers', !/<(?:html|head|body|style|script)\b/iu.test(atlasFragApp))
ok('fragment carries canvas root attrs + mapbar + world', atlasFragApp.includes('class="mm-canvas"') && atlasFragApp.includes('data-mm-world') && atlasFragApp.includes('data-mm-mapbar') && atlasFragApp.includes('data-mm-width="') && atlasFragApp.includes('data-mm-height="'))
ok('fragment contains static nodes/edges/zones (no JS needed to see the map)', (atlasFragApp.match(/data-mm-node-id=/gu) || []).length === 5 && (atlasFragApp.match(/class="mm-edge mm-edge--/gu) || []).length === 3 && (atlasFragApp.match(/data-mm-zone-id=/gu) || []).length === 2)
ok('nodes are HTML text (selectable) not an image', atlasFragApp.includes('class="mm-node-label"') && !/<img\b/u.test(atlasFragApp) && !/<image\b/u.test(atlasFragApp))
ok('every node carries its inline absolute left/top/width/height from layout geometry (not static flow)', (() => {
  const tags = (atlasFragApp.match(/<div class="mm-node[^"]*" data-mm-node-id="[^"]+"[^>]*>/gu) || [])
  return tags.length === 5 && tags.every(tag => /style="left:-?\d+(?:\.\d+)?px;top:-?\d+(?:\.\d+)?px;width:(?:236|268)px;height:\d+(?:\.\d+)?px"/u.test(tag))
})())
ok('node geometry/style is byte-stable and sourced from layout (n1 at 62,103 236x72; entry 268 wide)', tagOf(atlasFragApp, 'data-mm-node-id="n1"').includes('style="left:62px;top:103px;width:236px;height:72px"') && tagOf(atlasFragApp, 'data-mm-node-id="n2"').includes('style="left:499px;top:103px;width:268px;height:107px"'))
ok('node label/summary lines come from layout labelLines/summaryLines (math line gets --math)', (() => {
  return atlasFragApp.includes('<span class="mm-line mm-line--math">整环 <span class="mi-math">') && atlasFragApp.includes('<div class="mm-node-summary"><span class="mm-line mm-line--math">含 <span class="mi-math">')
})())
ok('unknown mapId fragment is a safe empty state', (() => {
  const f = renderMindmapFragment(view, 'm-does-not-exist')
  return typeof f === 'string' && f.includes('这张图不存在') && f.includes('data-mm-missing="m-does-not-exist"') && !f.includes('data-mm-node-id=')
})())
ok('unknown mapId fragment does not throw for empty/null inputs', (() => {
  try {
    return renderMindmapFragment(null, 'x').includes('这张图不存在') && renderMindmapFragment(view, undefined).includes('这张图不存在')
  } catch { return false }
})())
ok('empty view renders a safe empty atlas page', (() => {
  const p = renderMindmapPage(null)
  return p.startsWith('<!doctype html>') && p.includes('本章思维导图还没有生成') && p.includes('data-mm-generate="m-atlas"')
})())
ok('broken stored doc → layout error state, no throw', (() => {
  const v = withMap(view, 'm-atlas', { doc: { nodes: [{ id: 'x' }] } })
  let f = ''
  let p = ''
  try { f = renderMindmapFragment(v, 'm-atlas'); p = pageOf(v) } catch { return false }
  return f.includes('data-mm-empty="layout-error"') && f.includes('暂时无法渲染') && p.includes('data-mm-empty="layout-error"')
})())
ok('initial page already contains the static atlas canvas (no JS needed)', appPage.includes('data-mm-node-id="n1"') && appPage.includes('data-mm-kind="zone"'))
ok('breadcrumb for atlas starts at 章总览', (() => {
  const m = /<nav class="mm-crumbs" data-mm-breadcrumb[^>]*>([\s\S]*?)<\/nav>/u.exec(appPage)
  return !!m && m[1].includes('章总览') && m[1].includes('aria-current="page"')
})())
ok('breadcrumb for chain: atlas → chain', (() => {
  const p = pageOf({ ...view, initialMapId: chainId })
  const m = /<nav class="mm-crumbs" data-mm-breadcrumb[^>]*>([\s\S]*?)<\/nav>/u.exec(p)
  if (!m) return false
  const s = m[1]
  return s.indexOf('章总览') >= 0 && s.indexOf('商域为什么存在') > s.indexOf('章总览') && s.includes('链图') && s.includes('aria-current="page"')
})())
ok('breadcrumb for inner: atlas → chain → inner (BFS via mapRef)', (() => {
  const p = pageOf({ ...view, initialMapId: innerId })
  const m = /<nav class="mm-crumbs" data-mm-breadcrumb[^>]*>([\s\S]*?)<\/nav>/u.exec(p)
  if (!m) return false
  const s = m[1]
  const ia = s.indexOf('章总览')
  const ic = s.indexOf('商域为什么存在')
  const ii = s.indexOf('为什么良定义？')
  return ia >= 0 && ic > ia && ii > ic && s.includes('内图') && count(s, 'mm-crumb is-current') === 1
})())
ok('orphan map breadcrumb shows 未挂接 and still falls back to atlas', (() => {
  const orphan = { id: 'm-deadbeef00', kind: 'inner', title: '孤儿图', summary: '', status: 'done', rev: 1, orphan: true, doc: { nodes: [{ id: 'o1', label: '没有入口指向我', role: 'normal' }], edges: [], zones: [] } }
  const v = { ...withExtraMap(view, orphan), initialMapId: orphan.id }
  const p = pageOf(v)
  const m = /<nav class="mm-crumbs" data-mm-breadcrumb[^>]*>([\s\S]*?)<\/nav>/u.exec(p)
  return !!m && m[1].includes('章总览') && m[1].includes('未挂接') && m[1].includes('孤儿图') && renderMindmapFragment(v, orphan.id).includes('未挂接')
})())
ok('searchIndex comes from the view verbatim (not rebuilt from docs)', (() => {
  const sentinel = [{ mapId: 'm-atlas', mapTitle: '本章思维导图', kind: 'node', targetId: 'n1', text: '搜索哨兵: 商域', excerpt: '哨兵摘要' }]
  const d = payloadOf(pageOf({ ...view, searchIndex: sentinel })).data
  return JSON.stringify(d.searchIndex) === JSON.stringify(sentinel)
})())
ok('empty searchIndex in view stays empty (renderer does not trigger generation/index)', (() => {
  const d = payloadOf(pageOf({ ...view, searchIndex: [] })).data
  return Array.isArray(d.searchIndex) && d.searchIndex.length === 0
})())
ok('search UI exists in both modes and reads from embedded index', appPage.includes('data-mm-search-input') && exportPage.includes('data-mm-search-input') && appPage.includes('data-mm-search-results') && exportPage.includes('data-mm-search-results'))
ok('searchRich pre-renders math excerpts (KaTeX HTML) addressed by content key; plain entries stay client-highlighted', (() => {
  const rich = appPayload.data.searchRich
  const keyOf = e => [e.mapId, e.kind, e.targetId, e.excerpt || e.text || ''].join('\u0001')
  const withMath = view.searchIndex.filter(e => (e.excerpt || e.text || '').includes('$'))
  const keys = Object.keys(rich || {})
  const first = withMath.find(e => typeof rich[keyOf(e)] === 'string' && rich[keyOf(e)].includes('class="katex"'))
  return keys.length > 0 && !!first && keys.length <= withMath.length && keys.every(k => rich[k].includes('class="mi-math"')) && !!exportPayload.data.searchRich && Object.keys(exportPayload.data.searchRich).length === keys.length
})())
ok('searchRich HTML is JSON-escaped in the payload (no raw "<" in mm-view-data)', !/[<>]/u.test(appPayload.raw) && appPayload.raw.includes('class=\\"katex\\"'))
ok('client renders searchRich excerpts + wraps query matches in text nodes (fallback = plain text)', (() => {
  const src = appClientForTest()
  return src.includes('data.searchRich[searchEntryKey(e2)]') && src.includes('function highlightRichText') && src.includes('ex.innerHTML = rich') && src.includes('appendHighlighted(ex, String(e2.excerpt') && src.includes("if (resp.searchRich && typeof resp.searchRich === 'object'")
})())
ok('default search is scoped to the whole bundle (index has atlas + chain hits)', (() => {
  const hits = appPayload.data.searchIndex
  return hits.some(h => h.mapId === 'm-atlas' && h.kind === 'node') && hits.some(h => h.mapId === chainId && h.kind === 'node') && hits.some(h => h.kind === 'layer')
})())
ok('layers are OFF by default in the fragment (rail + sections hidden, toolbar aria-pressed=false)', atlasFragApp.includes('data-mm-layer-rail hidden') && count(atlasFragApp, 'data-mm-layer-section="examples"') === 1 && /data-mm-layer-section="examples"[^>]*hidden/u.test(atlasFragApp) && /data-mm-layer-section="exercises"[^>]*hidden/u.test(atlasFragApp) && /data-mm-layer-toggle="examples"[^>]*aria-pressed="false"/u.test(appPage) && /data-mm-layer-toggle="exercises"[^>]*aria-pressed="false"/u.test(appPage))
ok('layer items are rendered (default off, shown by client toggle) with distinct marks 例/习', atlasFragApp.includes('mm-layer-item mm-layer-item--ex') && atlasFragApp.includes('mm-layer-item mm-layer-item--exr') && atlasFragApp.includes('mm-layer-mark mm-layer-mark--ex') && atlasFragApp.includes('mm-layer-mark mm-layer-mark--exr'))
ok('layer numbering: 例 2.1 / 习题二 · 3 / fallback 例 3 and 习题 2.2 · 4', atlasFragApp.includes('<span class="mm-layer-no">例 2.1</span>') && atlasFragApp.includes('<span class="mm-layer-no">习题二 · 3</span>') && atlasFragApp.includes('<span class="mm-layer-no">例 3</span>') && atlasFragApp.includes('<span class="mm-layer-no">习题 2.2 · 4</span>'))
ok('layer items carry one-line summary + linked node chips', atlasFragApp.includes('含 <span class="mi-math">') && atlasFragApp.includes('data-mm-focus-node="n1"') && atlasFragApp.includes('data-mm-focus-node="n5"') && atlasFragApp.includes('data-mm-address="thm-exr-1"') && atlasFragApp.includes('data-mm-section-id="s-2"'))
ok('layer detail has expandable summary + address + section', atlasFragApp.includes('class="mm-layer-detail" hidden') && atlasFragApp.includes('地址 thm-exr-1 · 节 s-2') && atlasFragApp.includes('点击打开章课本习题'))
ok('layer rail is not rendered on non-atlas maps', !chainFragApp.includes('data-mm-layer-rail'))
ok('toolbar layer counts come from view.layers', /data-mm-layer-count="examples">2</u.test(appPage) && /data-mm-layer-count="exercises">2</u.test(appPage))

/* status badges */
ok('atlas fragment shows 已生成 badge', atlasFragApp.includes('data-mm-status="done"') && atlasFragApp.includes('已生成'))
ok('stub inner map shows 未生成 + empty state (no canvas)', (() => {
  const f = renderMindmapFragment(view, innerId)
  return f.includes('data-mm-status="none"') && f.includes('未生成') && f.includes('这张内图还没有展开') && !f.includes('data-mm-node-id=')
})())
ok('generating inner (no doc) shows 生成中… and a disabled button', (() => {
  const f = renderMindmapFragment(withMap(view, innerId, { status: 'generating' }), innerId)
  return f.includes('生成中…') && f.includes('disabled') && f.includes('aria-busy="true"') && f.includes('正在生成')
})())
ok('failed inner shows 失败 + error + retry button (mode retry)', (() => {
  const f = renderMindmapFragment(withMap(view, innerId, { status: 'failed', error: '模型超时 500' }), innerId)
  return f.includes('失败') && f.includes('模型超时 500') && f.includes('data-mm-generate="' + innerId + '" data-mm-mode="retry"') && f.includes('重试')
})())
ok('generating with old doc keeps the old canvas + 显示上一版 note', (() => {
  const doneDoc = { nodes: [{ id: 'i1', label: '上一版内容', role: 'key' }], edges: [], zones: [] }
  const v = withMap(view, innerId, { status: 'generating', doc: doneDoc, rev: 2 })
  const f = renderMindmapFragment(v, innerId)
  return f.includes('data-mm-node-id="i1"') && f.includes('显示上一版') && f.includes('生成中…')
})())
ok('failed with old doc keeps the old canvas (failure never wipes the graph)', (() => {
  const doneDoc = { nodes: [{ id: 'i1', label: '上一版内容', role: 'key' }], edges: [], zones: [] }
  const v = withMap(view, innerId, { status: 'failed', error: '解析失败', doc: doneDoc, rev: 2 })
  const f = renderMindmapFragment(v, innerId)
  return f.includes('data-mm-node-id="i1"') && f.includes('显示上一版') && f.includes('data-mm-status="failed"') && f.includes('失败') && f.includes('失败原因：解析失败') && f.includes('data-mm-failure-reason')
})())
ok('stale map shows 可能过期', renderMindmapFragment(withMap(view, 'm-atlas', { stale: true }), 'm-atlas').includes('可能过期'))
ok('orphan map shows 未挂接', (() => {
  const orphan = { id: 'm-00000000aa', kind: 'inner', title: '未挂接图', summary: '', status: 'done', rev: 1, orphan: true, doc: { nodes: [{ id: 'o1', label: '孤点', role: 'normal' }], edges: [], zones: [] } }
  return renderMindmapFragment(withExtraMap(view, orphan), orphan.id).includes('未挂接')
})())
ok('layer status badge (none) is rendered when layer not done', (() => {
  const v = { ...view, layers: { examples: { status: 'none', items: [] }, exercises: { status: 'failed', error: '层生成失败', items: [] } } }
  const f = atlasFragApp.includes('data-mm-layer-section="examples"') ? renderMindmapFragment(v, 'm-atlas') : ''
  return f.includes('例题图层尚未生成') && f.includes('图层生成失败') && f.includes('层生成失败') && f.includes('未生成') && f.includes('失败')
})())

/* entry cards */
ok('entry card itself is only a selectable button — no generate/open attrs on the card', (() => {
  const open = tagOf(atlasFragApp, 'data-mm-node-id="n2"')
  return open.includes('role="button"') && open.includes('tabindex="0"') && open.includes('aria-selected="false"') && open.includes('data-mm-entry="1"') && open.includes('data-mm-ref="' + chainId + '"') && !open.includes('data-mm-generate') && !open.includes('data-mm-open')
})())
ok('generated entry footer offers the primary open control but no accidental rebuild icon', (() => {
  const at = atlasFragApp.indexOf('data-mm-node-id="n2"')
  const end = atlasFragApp.indexOf('data-mm-node-id="n3"', at)
  const seg = atlasFragApp.slice(at, end)
  return seg.includes('class="mm-entry-foot"') && seg.includes('data-mm-open="' + chainId + '"') && !seg.includes('data-mm-generate="' + chainId + '"') && seg.includes('<svg') && seg.includes('已生成')
})())
ok('ungenerated entry card has a 未生成 badge + independent 生成 button (mode new)', (() => {
  const seg = chainFragApp.slice(chainFragApp.indexOf('data-mm-node-id="c2"'))
  return seg.includes('data-mm-badge="target" data-mm-status="none"') && seg.includes('data-mm-generate="' + innerId + '" data-mm-mode="new"') && seg.includes('未生成') && !seg.includes('data-mm-open="' + innerId + '"')
})())
ok('generating target entry card disables generation and shows 生成中…', (() => {
  const v = withMap(view, innerId, { status: 'generating' })
  const seg = renderMindmapFragment(v, chainId).slice(renderMindmapFragment(v, chainId).indexOf('data-mm-node-id="c2"'))
  return seg.includes('data-mm-badge="target" data-mm-status="generating"') && seg.includes('生成中…') && seg.includes('disabled') && seg.includes('aria-busy="true"') && !seg.includes('data-mm-generate="' + innerId + '"')
})())
ok('failed target entry card offers retry (mode retry)', (() => {
  const v = withMap(view, innerId, { status: 'failed', error: 'x' })
  const f = renderMindmapFragment(v, chainId)
  const seg = f.slice(f.indexOf('data-mm-node-id="c2"'))
  return seg.includes('data-mm-badge="target" data-mm-status="failed"') && seg.includes('data-mm-generate="' + innerId + '" data-mm-mode="retry"')
})())
ok('D1 storage doc: entry nodes use mapRef, never mapKey', (() => {
  const docs = Object.values(view.maps).map(m => m.doc).filter(Boolean)
  return docs.every(doc => doc.nodes.every(n => n.mapKey === undefined)) && atlasFragApp.includes('data-mm-ref="' + chainId + '"')
})())
ok('no non-entry node has a footer/open/generate control', (() => {
  for (const id of ['n1', 'n3', 'n4', 'n5']) {
    const open = tagOf(atlasFragApp, 'data-mm-node-id="' + id + '"')
    if (open.includes('data-mm-generate') || open.includes('data-mm-open') || open.includes('data-mm-ref')) return false
  }
  return true
})())
ok('normal node has no source/jump affordances (no 来源/跳转/PDF/笔记 buttons)', (() => {
  for (const bad of ['查看来源', '跳转到笔记', '跳转笔记', '打开笔记', '打开 PDF', '原题来源', '关联笔记', 'PDF 原文']) {
    if (appPage.includes(bad) || exportPage.includes(bad)) return false
  }
  return !/window\.open\s*\(|location\.href\s*=/u.test(appPage) && !/window\.open\s*\(|location\.href\s*=/u.test(exportPage)
})())
ok('app page exposes at most one editing entry (顶栏编辑 + 单一编辑面板)', (() => {
  return count(appPage, 'data-mm-action="edit-toggle"') === 1 && count(appPage, 'data-mm-panel="edit"') === 1 && count(appPage, 'id="mm-edit-json"') === 1 && count(appPage, 'id="mm-edit-instruction"') === 1 && count(appPage, 'id="mm-edit-title"') === 1
})())

/* ====================================================================== */
section('6. export mode: read-only, no write controls, no network code')
ok('export override wins over view.mode=app', exportPayload.data.mode === 'export')
ok('app override wins over view.mode=export', payloadOf(pageOf({ ...view, mode: 'export' }, { mode: 'app' })).data.mode === 'app')
ok('export page has no generate buttons/attrs', !exportPage.includes('data-mm-generate') && !atlasFragExport.includes('data-mm-generate'))
ok('export page has no edit/ask toggle or panels', !exportPage.includes('data-mm-action="edit-toggle"') && !exportPage.includes('data-mm-action="ask-toggle"') && !exportPage.includes('data-mm-edit-') && !exportPage.includes('data-mm-ask-') && !exportPage.includes('mm-edit-panel') && !exportPage.includes('mm-ask-panel'))
ok('export page has no edit/ask/delete/undo wording', ['编辑当前图', '让 AI 按这句话改', '应用并重绘', '撤销上一版', '删除当前图', '删除整包', '问 AI 此节点', '保存标题'].every(s => !exportPage.includes(s)))
ok('export page contains no fetch / XMLHttpRequest / WebSocket / sendBeacon / postMessage(', ['fetch(', 'fetch (', 'XMLHttpRequest', 'WebSocket', 'sendBeacon(', 'postMessage('].every(s => !exportPage.includes(s)))
ok('export page contains no /math-figure/ endpoints', !exportPage.includes('/math-figure/') && !atlasFragExport.includes('/math-figure/'))
ok('export page contains no app-only function names', ['onGenerateClick', 'onRevise', 'onApplyJson', 'onUndo', 'onSaveTitle', 'onDeleteMap', 'onAskSubmit', 'openExercise', 'schedulePoll', 'map-ask', 'map-generate', 'map-save', 'map-undo', 'map-delete', 'map-state'].every(s => !exportPage.includes(s)))
ok('export page contains no open-exercise jump / host message call', !exportPage.includes('open-exercise') && !exportPage.includes("pdfdesk-ext:mindmap"))
ok('export keeps read-only interactions: zoom/fit/100%/fullscreen/search/layers/crumbs', ['data-mm-action="zoom-in"', 'data-mm-action="zoom-out"', 'data-mm-action="zoom-fit"', 'data-mm-action="zoom-reset"', 'data-mm-action="fullscreen"', 'data-mm-search-input', 'data-mm-layer-toggle="examples"', 'data-mm-layer-toggle="exercises"', 'data-mm-breadcrumb', 'data-mm-minimap'].every(s => exportPage.includes(s)))
ok('export still renders nodes/edges/zones statically', exportPage.includes('data-mm-node-id="n1"') && exportPage.includes('mm-edge-label') && exportPage.includes('data-mm-zone-id="z1"'))
ok('export ungenerated entry card keeps 未展开 (no generate button) and no disabled-generate control', (() => {
  const chainFragExport = renderMindmapFragment({ ...view, mode: 'export' }, chainId)
  const at = chainFragExport.indexOf('data-mm-node-id="c2"')
  const seg = chainFragExport.slice(at, chainFragExport.indexOf('data-mm-node-id="c3"', at))
  return seg.includes('<span class="mm-mini-note">未展开</span>') && !chainFragExport.includes('data-mm-generate') && !chainFragExport.includes('aria-busy')
})())
ok('export done entry card still offers open-inner navigation button (no rebuild button)', (() => {
  const chainFragExport = renderMindmapFragment({ ...view, mode: 'export' }, chainId)
  return atlasFragExport.includes('data-mm-open="' + chainId + '"') && !atlasFragExport.includes('data-mm-generate') && !chainFragExport.includes('data-mm-generate') && !chainFragExport.includes('data-mm-open="' + innerId + '"')
})())
ok('export layer items stay present, with export wording (no jump)', atlasFragExport.includes('mm-layer-item--exr') && atlasFragExport.includes('点击展开/收起摘要') && !atlasFragExport.includes('点击打开章课本习题'))
ok('export static atlas empty state has no generate button', (() => {
  const emptyAtlas = { ...view, maps: { 'm-atlas': { id: 'm-atlas', kind: 'atlas', title: '本章思维导图', summary: '', status: 'none', rev: 0 } }, layers: { examples: { status: 'none', items: [] }, exercises: { status: 'none', items: [] } }, initialMapId: 'm-atlas', rev: 1 }
  const p = pageOf(emptyAtlas, { mode: 'export' })
  return p.includes('本章思维导图还没有生成') && !p.includes('data-mm-generate') && !p.includes('fetch(')
})())
ok('export client source has no app-block content left (start/end directives gone)', !exportClientForTest().includes('mm:app-only:start') && !exportClientForTest().includes('mm:app-only:end') && !exportClientForTest().includes('var pollTimer'))
ok('export client source has no fetch( / /math-figure/ / postMessage(', !exportClientForTest().includes('fetch(') && !exportClientForTest().includes('/math-figure/') && !exportClientForTest().includes('postMessage('))
ok('raw client source still has the app-only block (unused in export)', appClientForTest().includes('mm:app-only:start') && appClientForTest().includes('/math-figure/map-generate'))

/* ====================================================================== */
section('7. app mode client wiring (static contract of the inlined script)')
ok('app page inlines the client plus JSON data (2 scripts)', count(appPage, '<script') === 2 && appPage.includes('window.__MM_VIEW__'))
ok('app page has edit toggle, edit panel and ask panel', appPage.includes('data-mm-action="edit-toggle"') && appPage.includes('id="mm-edit-panel"') && appPage.includes('id="mm-ask-panel"'))
ok('app page opens the generated chain and offers no inner rebuild button on the atlas page', !appPage.includes('data-mm-generate="' + chainId + '"') && appPage.includes('data-mm-open="' + chainId + '"') && !appPage.includes('data-mm-generate="' + innerId + '"') && !appPage.includes('data-mm-generate="m-atlas"'))
ok('app page exposes 1 edit panel only (no duplicate editing entry)', count(appPage, 'id="mm-edit-panel"') === 1 && count(appPage, 'id="mm-ask-panel"') === 1)
ok('app client polls map-state (800ms / hidden 3000ms) and pulls map-view on rev change', appClientForTest().includes("'/math-figure/map-state?'") && appClientForTest().includes("'/math-figure/map-view?'") && appClientForTest().includes('document.hidden ? 3000 : 800') && appClientForTest().includes('visibilitychange'))
ok('map-view pulls send the current theme; a poll response never overwrites the host theme', (() => {
  const src = appClientForTest()
  const pullAt = src.indexOf('async function pullView')
  const pull = src.slice(pullAt, src.indexOf('async function syncNow', pullAt))
  const mergeAt = src.indexOf('function mergeView')
  const merge = src.slice(mergeAt, src.indexOf('function schedulePoll', mergeAt))
  const themeAt = src.indexOf("msg.action === 'theme'")
  const themeSeg = src.slice(themeAt, themeAt + 420)
  return pullAt >= 0 && mergeAt >= 0
    && pull.includes("&theme=' + (data.theme === 'dark' ? 'dark' : 'light')")
    && !merge.includes('resp.theme') && !merge.includes("setAttribute('data-theme'")
    && themeSeg.includes("doc.documentElement.setAttribute('data-theme', msg.theme)") && themeSeg.includes('updateExportLink()')
})())
ok('a dark page ignores a light theme echoed by a poll response (data-theme and data.theme stay dark)', (() => {
  const src = appClientForTest()
  const start = src.indexOf('function mergeView')
  const body = src.slice(start, src.indexOf('function schedulePoll', start))
  const calls = { attrs: [], apply: 0, refresh: 0 }
  const ctx = {
    data: { theme: 'dark' },
    S: { mapId: 'm-atlas' },
    doc: { documentElement: { setAttribute: (name, value) => calls.attrs.push([name, value]) } },
    window: {},
    applyViewUpdate: () => { calls.apply += 1 },
    refreshConn: () => { calls.refresh += 1 },
  }
  vm.runInNewContext(body + '\nmergeView(' + JSON.stringify({ ok: true, rev: 9, theme: 'light' }) + ')', ctx)
  return start >= 0 && ctx.data.theme === 'dark' && ctx.data.rev === 9
    && calls.attrs.length === 0 && calls.apply === 1 && calls.refresh === 1
})())
ok('app client wires generate/save/undo/ask/delete endpoints', ['/math-figure/map-generate', '/math-figure/map-save', '/math-figure/map-undo', '/math-figure/map-ask', '/math-figure/map-delete'].every(s => appClientForTest().includes(s)))
ok('app client uses mode revise / baseRev / instruction for AI revise', appClientForTest().includes("mode: 'revise'") && appClientForTest().includes('baseRev: m.rev') && appClientForTest().includes('instruction: instruction'))
ok('app client sends title-only and doc-only map-save payloads', appClientForTest().includes('baseRev: m.rev, title: value') && appClientForTest().includes('baseRev: m.rev, doc: parsed'))
ok('app client asks {book,code,mapId,nodeId,question}', appClientForTest().includes("{ book: data.book, code: data.code, mapId: reqMapId, nodeId: reqNodeId, question: question }"))
ok('app client handles 400/404/409 explicitly', appClientForTest().includes('res.status === 409') && appClientForTest().includes('res.status === 400') && appClientForTest().includes('res.status === 404'))
ok('D2 error codes no-doc / nothing-to-undo / no-source are handled with specific messages', appClientForTest().includes("code === 'no-doc'") && appClientForTest().includes("code === 'nothing-to-undo'") && appClientForTest().includes("code !== 'no-source'") && appClientForTest().includes('没有可撤销的上一版'))
ok('title/JSON edits stay disabled until map.doc exists (matches D2 map-save no-doc 409)', appClientForTest().includes('editTitleEl.disabled = !m || !hasDoc || busy || busyEdit') && appClientForTest().includes('saveTitleBtn.disabled = !m || !hasDoc || busy || busyEdit || !S.dirty.title'))
ok('app client keeps zoom/tx/ty in memory only (no localStorage/sessionStorage)', !appClientForTest().includes('localStorage') && !appClientForTest().includes('sessionStorage') && !appClientForTest().includes('indexedDB'))
ok('app client has no clock/randomness/http URLs', !/Date\.now|Math\.random|new Date\(|https?:\/\//u.test(appClientForTest()))
ok('client source never contains a closing script tag', !appClientForTest().includes('</script') && !exportClientForTest().includes('</script'))
ok('app client implements wheel zoom with cursor anchor, 0.1–8 clamp', appClientForTest().includes('Math.exp(-dy * 0.0022)') && appClientForTest().includes('Math.min(8, Math.max(0.1, k))') && appClientForTest().includes('zoomAt(S.k * Math.exp'))
ok('app client implements drag pan and fit/100%/+/-/keyboard', appClientForTest().includes('onPointerMove') && appClientForTest().includes('fitView()') && appClientForTest().includes('resetZoom100()') && appClientForTest().includes("key === '+'") && appClientForTest().includes('ArrowLeft') && appClientForTest().includes("appEl.classList.toggle('is-focus'"))
ok('app client recomputes breadcrumb from mapRef BFS (atlas → chain → inner)', appClientForTest().includes('function crumbPath') && appClientForTest().includes('n.entry !== true') && appClientForTest().includes('function renderCrumbs'))
ok('app client search groups by map/crumb and jumps (select + center + hit)', appClientForTest().includes('function recomputeSearch') && appClientForTest().includes('function jumpToResult') && appClientForTest().includes("data.searchIndex") && appClientForTest().includes('is-search-hit'))
ok('search jump to a layer item reveals its layer even though the hidden item is already in the DOM', (() => {
  const src = appClientForTest()
  const seg = src.slice(src.indexOf('function revealLayerForItem'), src.indexOf('function selectTarget'))
  return seg.length > 0 && !seg.includes('if (item) return') && seg.includes('S.layers[keys[i]] = true') && seg.includes('applyLayerVisibility()')
})())
ok('search code path never calls fetch (search is pure from view.searchIndex)', (() => {
  const src = appClientForTest()
  const start = src.indexOf('function recomputeSearch')
  const end = src.indexOf('function jumpToResult')
  const seg = src.slice(start, end)
  return start > 0 && end > start && !seg.includes('fetch(') && !seg.includes('/math-figure/')
})())
ok('Ctrl/Cmd+F is only taken over outside inputs and edit panel', appClientForTest().includes("key === 'f' || key === 'F'") && appClientForTest().includes('if (typing || inPanel) return') && appClientForTest().includes('function isTypingField'))
ok('clicking an entry card only selects (generate only in the independent button handler)', (() => {
  const src = appClientForTest()
  const docClick = src.slice(src.indexOf('function onDocClick'), src.indexOf('function onCoreClick'))
  return docClick.includes("selectTarget('node', node.getAttribute('data-mm-node-id'), {})") && !docClick.includes('onGenerateClick') && !docClick.includes('data-mm-generate')
})())
ok('app client posts open-exercise message with contract fields', (() => {
  const src = appClientForTest()
  return src.includes("type: 'pdfdesk-ext:mindmap'") && src.includes("action: 'open-exercise'") && src.includes('bookId: data.book') && src.includes('code: data.code') && src.includes('address: address') && src.includes('sectionId') && src.includes('postMessage(msg') && src.includes('postMessage({ type: \'pdfdesk-ext:mindmap\', action: \'ready\'')
})())
ok('export core toggles layer detail; app delegates exr to openExercise only through appApi', (() => {
  const app = appClientForTest()
  const exp = exportClientForTest()
  return app.includes('onLayerActivate') && app.includes("item.getAttribute('data-mm-layer-kind') === 'exr'") && app.includes('openExercise(item)') && exp.includes('appApi.onLayerActivate(item)') && exp.includes('toggleLayerDetail(item)') && !exp.includes('openExercise')
})())
ok('polling preserves zoom/pan (applyViewUpdate only refits in fit mode)', (() => {
  const src = appClientForTest()
  const seg = src.slice(src.indexOf('function renderCurrentCanvas'), src.indexOf('function switchMap'))
  return seg.includes('if (S.fitMode) fitView()') && seg.includes('else { clampPan(); applyTransform() }')
})())
ok('dirty edit fields are not overwritten on poll (syncEditFields checks dirty flags)', (() => {
  const src = appClientForTest()
  return src.includes('if (force || !S.dirty.title) editTitleEl.value') && src.includes('if (force || !S.dirty.json) editJsonEl.value') && src.includes('服务端已更新，未保存内容已保留')
})())
ok('selected target is restored after canvas replacement; search hit reapplied', (() => {
  const src = appClientForTest()
  const seg = src.slice(src.indexOf('function renderCurrentCanvas'), src.indexOf('function switchMap'))
  return seg.includes('applySelectionDom()') && seg.includes('applyHit(S.results[S.active])') && seg.includes('targetElements(S.selected.kind, S.selected.id).length === 0')
})())
ok('Escape clears search, then exits focus, then closes panel', (() => {
  const src = appClientForTest()
  const seg = src.slice(src.indexOf('function onKeyDown'), src.indexOf('function onResize'))
  return seg.indexOf('clearSearch()') < seg.indexOf('toggleFocus(false)') && seg.indexOf('toggleFocus(false)') < seg.indexOf('closePanel()')
})())
ok('ask is read-only: no graph mutation in onAskSubmit', (() => {
  const src = appClientForTest()
  const seg = src.slice(src.indexOf('async function onAskSubmit'), src.indexOf('/* ---- wiring'))
  return seg.includes("/math-figure/map-ask") && !seg.includes('map-generate') && !seg.includes('map-save') && !seg.includes('applyViewUpdate') && seg.includes('图没有任何变化')
})())
ok('generate calls send mode new/retry, baseRev and theme; rebuild stays an explicit edit-panel action', (() => {
  const src = appClientForTest()
  return src.includes('mode: mode') && src.includes("if (mode === 'rebuild') payload.force = true") && src.includes('baseRev: typeof map.rev') && src.includes('theme: data.theme') && src.includes("btn.getAttribute('data-mm-mode')") && !chainFragApp.includes('data-mm-mode="rebuild"') && chainFragApp.includes('data-mm-mode="new"')
})())
ok('revise failure path mentions old graph preserved and 409 → 刷新', (() => {
  const src = appClientForTest()
  return src.includes('旧图保持不变') && src.includes('刷新服务端状态') && src.includes('版本已更新，未覆盖保存')
})())
ok('delete actions require window.confirm', (() => {
  const src = appClientForTest()
  return src.includes("window.confirm('删除当前图「") && src.includes("window.confirm('删除本章整包导图？")
})())
ok('minimap is wired in core (works in export too)', ['miniPanTo', 'buildMinimap', 'updateMinimapView', 'bindMinimap'].every(s => exportClientForTest().includes(s)))
ok('fullscreen/focus toggle works in core (export keeps pan/zoom)', exportClientForTest().includes('function toggleFocus') && exportClientForTest().includes('is-focus'))
ok('export core carries no app-only hook names beyond the nullable appApi interface', ['onGenerateClick', 'onRevise', 'onApplyJson', 'onUndo', 'onDeleteMap', 'onAskSubmit', 'openExercise', 'schedulePoll', 'onEditOpen', 'onAskOpen', "data-mm-action=\\\"edit-toggle\\\""].every(s => !exportClientForTest().includes(s)))

/* ====================================================================== */
section('8. accessibility & CSS tokens')
  ok('interactive controls carry aria-label/title', ['data-mm-action="zoom-fit" aria-label="适合窗口"', 'data-mm-action="fullscreen" aria-pressed="false" aria-label="进入专注模式（页内全屏）"', 'data-mm-search-input', 'aria-label="搜索本章导图（Ctrl+F）"', 'aria-label="上一处搜索结果"', 'aria-label="下一处搜索结果"', 'aria-label="清除搜索（Esc）"', 'aria-label="分区：', 'data-mm-action="edit-toggle"', 'aria-label="打开编辑面板"', 'data-mm-action="ask-toggle"'].every(s => appPage.includes(s)))
ok('nodes/edges/zones are keyboard reachable (role=button, tabindex=0, aria-label, aria-selected)', atlasFragApp.includes('data-mm-node-id="n1"') && /data-mm-node-id="n1"[^>]*role="button" tabindex="0" aria-selected="false" aria-label="[^"]+"/u.test(atlasFragApp) && /data-mm-edge-id="e1"[^>]*tabindex="0" role="button" aria-label="边：/u.test(atlasFragApp) && /data-mm-zone-id="z1"[^>]*role="button" tabindex="0" aria-label="分区：/u.test(atlasFragApp))
ok('app aria-selected state is managed by the client', appClientForTest().includes("setAttribute('aria-selected', 'true')") && appClientForTest().includes("setAttribute('aria-selected', 'false')"))
ok('search results are buttons with aria + active state', appClientForTest().includes("mk('button', 'mm-result'") && appClientForTest().includes("setAttribute('data-mm-result-index'") && appClientForTest().includes("' is-active'") && appClientForTest().includes("setAttribute('data-mm-result-map'"))
ok('toast is an aria-live status region', appPage.includes('data-mm-toast role="status" aria-live="polite"'))
ok('focus-visible styles exist for buttons/inputs/nodes', mindmapCss().includes(':focus-visible') && mindmapCss().includes('.mm-node:focus-visible') && mindmapCss().includes('.mm-edge:focus-visible'))
ok('reduced-motion media query exists', mindmapCss().includes('prefers-reduced-motion:reduce') && mindmapCss().includes('animation-duration:.001ms'))
ok('light + dark tokens exist (data-theme)', mindmapCss().includes(':root{') && mindmapCss().includes(':root[data-theme="dark"]') && mindmapCss().includes('--mm-bg:#f2f4f7') && mindmapCss().includes('--mm-bg:#0f141b'))
ok('dark theme defines its own deep role surfaces (no light pastel surfaces)', (() => {
  const bgs = ['core', 'key', 'question', 'counterexample', 'warning', 'normal'].map(role => darkToken('--mm-role-' + role + '-soft'))
  return bgs.every(bg => /^#[0-9a-f]{6}$/iu.test(bg) && relLuminance(bg) < 0.05)
})())
ok('dark theme: node label contrast ≥ 7:1 on every role surface', (() => {
  const text = darkToken('--mm-text')
  return ['core', 'key', 'question', 'counterexample', 'warning', 'normal'].every(role => contrastRatio(text, darkToken('--mm-role-' + role + '-soft')) >= 7)
})())
ok('dark theme: summary/secondary contrast ≥ 4.5:1 on every role surface', (() => {
  const text = darkToken('--mm-text-sub')
  return ['core', 'key', 'question', 'counterexample', 'warning', 'normal'].every(role => contrastRatio(text, darkToken('--mm-role-' + role + '-soft')) >= 4.5)
})())
ok('dark theme: zone titles ≥ 4.5:1 on every zone tone', (() => {
  const title = darkToken('--mm-zone-title')
  return [0, 1, 2, 3, 4, 5].every(i => contrastRatio(title, darkToken('--mm-zone-' + i)) >= 4.5)
})())
ok('dark theme: edge labels ≥ 7:1 on the label surface', contrastRatio(darkToken('--mm-text-sub'), darkToken('--mm-surface')) >= 7)
ok('theme switch does not animate backgrounds (instant final contrast, no mid-transition pastel)', (() => {
  const nodeRule = /\.mm-node\{[^}]+\}/u.exec(CSS_TEXT)[0]
  const searchRule = /\.mm-searchbox\{[^}]+\}/u.exec(CSS_TEXT)[0]
  const layerRule = /\.mm-layer-toggle\{[^}]+\}/u.exec(CSS_TEXT)[0]
  const btnRule = /\.mm-btn\{[^}]+\}/u.exec(CSS_TEXT)[0]
  return nodeRule.includes('transition:box-shadow .16s ease') && !nodeRule.includes('background .16s') && !searchRule.includes('background .15s') && !layerRule.includes('background .15s') && !btnRule.includes('background .15s')
})())
ok('brand is a fixed two-row block (12px small line + 5px gap + 18px title in 36px, ellipsis)', CSS_TEXT.includes('.mm-brand-text{display:flex;flex-direction:column;justify-content:center;gap:5px;min-width:0;height:36px;line-height:1.2}') && CSS_TEXT.includes('.mm-book{display:block;font-size:10.5px;line-height:12px;') && CSS_TEXT.includes('.mm-title{display:block;font-size:15.5px;line-height:18px;'))
ok('disabled buttons keep legible muted text on the flat disabled surface (no white-on-white)', CSS_TEXT.includes('.mm-btn:disabled{opacity:.68;background:var(--mm-surface-2);color:var(--mm-text-muted);border-color:var(--mm-border)}'))
ok('role emphasis colors exist for core/key/question/counterexample/warning/normal', ['core', 'key', 'question', 'counterexample', 'warning', 'normal'].every(role => mindmapCss().includes('.mm-node.mm-role--' + role)))
ok('edge kind styles exist', ['implies', 'reduces', 'equiv', 'compare', 'counter', 'condition', 'apply'].every(kind => mindmapCss().includes('.mm-edge--' + kind)))
ok('narrow-screen media queries exist', mindmapCss().includes('@media (max-width:980px)') && mindmapCss().includes('@media (max-width:640px)'))
ok('page CSS mirrors layout metrics (15/22 label, 12.5/18 summary, 12.5/17 edge, 13/19 zone)', mindmapCss().includes('font-size:15px;line-height:22px') && mindmapCss().includes('font-size:12.5px;line-height:18px') && mindmapCss().includes('font-size:12.5px;line-height:17px') && mindmapCss().includes('font-size:13px;line-height:19px'))
ok('no node image/SVG replacement: nodes are selectable text (user-select:text)', mindmapCss().includes('user-select:text') && mindmapCss().includes('.mm-node-label{font-size:15px'))
ok('all view titles are in <title>', appPage.includes('<title>第二章 环 · 测试书 · 思维导图</title>'))

/* ====================================================================== */
section('9. summary')
console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`MINDMAP HTML FAILED (${failures})`)
  process.exit(1)
}
console.log('mindmap html ok')
