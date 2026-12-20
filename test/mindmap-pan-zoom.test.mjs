/**
 * Mindmap studio (C 聚焦图谱 / A 轨道图): collapsible left concept directory,
 * wheel pan (plain / Shift) and pointer-anchored Ctrl+wheel zoom.
 *
 * The real wheel/pointer/keyboard proof lives in the external Chrome harness
 * (.dsh-scratch/mindmap-parity/prove-panzoom.mjs); this repo test locks the
 * wiring so the studio render path cannot bypass the controls again.
 *
 *   node test/mindmap-pan-zoom.test.mjs
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appClientForTest, exportClientForTest } from '../packages/math-figure/src/mindmap/html.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail).slice(0, 900)}`)
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = rel => readFileSync(join(root, rel), 'utf8')
const core = read('packages/math-figure/src/mindmap/html-client.js')
const studio = read('packages/math-figure/src/mindmap/html-studio-client.js')
const studioCss = read('packages/math-figure/src/mindmap/mindmap-studio.css')
const htmlJs = read('packages/math-figure/src/mindmap/html.js')
const app = appClientForTest()
const exp = exportClientForTest()
function seg(src, startNeedle, endNeedle) {
  const a = src.indexOf(startNeedle), b = src.indexOf(endNeedle, a + startNeedle.length)
  return a < 0 || b < 0 ? '' : src.slice(a, b)
}

/* core: studio must receive the actions instead of being skipped. */
ok('core fitView/zoomBy/panBy delegate to the studio when studio is active',
  core.includes('if (studioViewOn()) { studio.fitBoard(true); return }')
  && core.includes('if (studioViewOn()) { studio.zoomBy(factor); return }')
  && core.includes('if (studioViewOn()) { studio.panBy(-dx, -dy); return }'))
const coreZoomAt = seg(core, 'function zoomAt(nextK, ax, ay) {', 'function zoomBy(factor) {')
ok('core zoomAt sends pointer coordinates to studio.zoomAt instead of touching a missing legacy world',
  coreZoomAt.includes('studio.zoomAt(nextK, sr.left + ax, sr.top + ay)') && coreZoomAt.includes('var sr = st.getBoundingClientRect()'))
const coreWheel = seg(core, 'function onWheel(e) {', 'function onPointerDown(e) {')
ok('core onWheel no longer returns early for studio; it hands the wheel event to studio.onWheel',
  coreWheel.includes('if (studioViewOn()) {') && coreWheel.includes('studio.onWheel(e)')
  && coreWheel.includes('wheelDeltaPx(e.deltaX, e.deltaMode)') && coreWheel.includes('wheelDeltaPx(e.deltaY, e.deltaMode)'))
ok('core legacy fallback now maps plain wheel to pan, Shift+wheel to horizontal pan, Ctrl/Meta+wheel to zoom',
  coreWheel.includes("if (e.ctrlKey || e.metaKey)") && coreWheel.includes('zoomAt(S.k * Math.exp(-dy * 0.0022), ax, ay)')
  && coreWheel.includes('if (e.shiftKey)') && coreWheel.includes('panBy(-horizontal, 0)') && coreWheel.includes('panBy(-dx, -dy)'))
const coreKey = seg(core, 'function onKeyDown(e) {', 'function onResize() {')
ok('core no longer blocks + / - / 0 / F / arrow shortcuts while studio is active',
  !coreKey.includes('if (studio && studio.active()) return') && coreKey.includes("key === '+'") && coreKey.includes('ArrowLeft'))
ok('getState reports the studio view (zoom, scroll, fitMode, directoryCollapsed)',
  core.includes('studio.getViewState()') && core.includes('zoom: sv ? sv.zoom : S.k') && core.includes('directoryCollapsed: sv ? !!sv.directoryCollapsed : false'))
ok('after chrome/fullscreen layout changes, studio gets a fitBoard call rather than the legacy fitView',
  core.includes('function reflowAfterChromeChange()') && core.includes('if (studioViewOn()) { studio.fitBoard(); return }')
  && core.includes('reflowAfterChromeChange()\n    buildMinimap()') && core.includes("link.title = active ? '退出全屏放大阅读（Esc）' : '全屏放大阅读导图（Esc 退出）'\n    }\n    reflowAfterChromeChange()"))

/* studio: view state, wheel mapping, pointer-anchored zoom and persistent scale. */
ok('studio exposes real wheel/zoom/pan/directory methods and view state',
  ['onWheel: onWheel', 'zoomAt: zoomAt', 'zoomBy: zoomBy', 'resetZoom100: resetZoom100', 'panBy: panBy', 'toggleDirectory: toggleDirectory', 'getViewState: getViewState'].every(s => studio.includes(s)))
const stWheel = seg(studio, 'function onWheel(e) {', 'function syncDirToggle() {')
ok('studio Ctrl/Meta+wheel uses exponential local zoom at the pointer; Shift+wheel scrolls horizontally; plain wheel scrolls vertically',
  stWheel.includes('if (e.ctrlKey || e.metaKey)') && stWheel.includes('Math.exp(-dy * 0.0022)') && stWheel.includes('zoomAt(currentScale * Math.exp')
  && stWheel.includes('if (e.shiftKey)') && stWheel.includes('panBy(horizontal, 0)') && stWheel.includes('panBy(dx, dy)'))
const stZoom = seg(studio, 'function zoomAt(nextK, clientX, clientY) {', 'function zoomBy(factor) {')
ok('studio zoom anchor is the cursor: world point comes from paper rect before/after resize and scroll is compensated',
  studio.includes('var MIN_ZOOM = 0.1') && studio.includes('var MAX_ZOOM = 8')
  && stZoom.includes('var wx = (x - pr.left) / old') && stZoom.includes('var wy = (y - pr.top) / old')
  && stZoom.includes('shell.scrollLeft = Math.max(0, Math.min(maxLeft, contentLeft + wx * nextK - (x - sr.left)))')
  && stZoom.includes('fitMode = false'))
const stRender = seg(studio, 'function render(opts) {', 'function fittedScale() {')
ok('studio preserves manual scale/scroll across same-map re-renders (node selection) and resets only on map/style change',
  stRender.includes('var sameView =') && stRender.includes('var savedScale = currentScale, savedFitMode = fitMode')
  && stRender.includes('fitMode = sameView ? savedFitMode : true') && stRender.includes('if (sameView) { shell.scrollTop = savedTop; shell.scrollLeft = savedLeft }')
  && stRender.includes('else { shell.scrollTop = 0; shell.scrollLeft = 0 }'))
ok('studio fitBoard(auto) respects manual zoom; fitBoard(true) resets fit and scroll for 适合窗口 / F',
  studio.includes('if (reset === true) {') && studio.includes('fitMode = true') && studio.includes('if (!fitMode) return')
  && studio.includes("shell.scrollTop = 0\n      shell.scrollLeft = 0"))

/* directory: actual toggle, aria, layout and hit target. */
ok('focus directory has a real toggle button with aria-controls/aria-expanded and a collapsed rail label',
  studio.includes('data-mm-dir-toggle') && studio.includes('aria-controls="mm-concept-directory"')
  && studio.includes("aria-expanded=\"' + (directoryCollapsed ? 'false' : 'true')") && studio.includes('dir-rail-title')
  && studio.includes('id="mm-concept-directory"'))
ok('directory toggle is handled by the studio root click handler and the state survives re-render',
  studio.includes("var dirBtn = t.closest('[data-mm-dir-toggle]')") && studio.includes('toggleDirectory()')
  && studio.includes('function toggleDirectory() {') && studio.includes('board.classList.toggle(\'is-dir-collapsed\', directoryCollapsed)') && studio.includes('redrawGeometry()'))
ok('collapsed layout gives the 608px directory width to the centre and recentres the three focus columns',
  studioCss.includes('.mm-studio-board.is-dir-collapsed .workspace{grid-template-columns:64px 1968px 528px}')
  && studioCss.includes('.mm-studio-board.is-dir-collapsed .focus-col.incoming{left:calc(50% - 664px)}')
  && studioCss.includes('.mm-studio-board.is-dir-collapsed .focus-hub{left:calc(50% - 284px)}')
  && studioCss.includes('.mm-studio-board.is-dir-collapsed .focus-col.outgoing{left:calc(50% + 216px)}'))
ok('collapsed directory hides tree/foot but keeps the toggle visible; toggle CSS uses existing studio tokens only',
  studioCss.includes('.mm-studio-board.is-dir-collapsed .directory .dir-tree') && studioCss.includes('display:none')
  && studioCss.includes('.mm-studio-board .dir-toggle{') && studioCss.includes('background:var(--surface)') && studioCss.includes('color:var(--muted)')
  && studioCss.includes('.mm-studio-board.is-dir-collapsed .dir-toggle{width:48px;height:48px;font-size:28px}'))
ok('stage aria label advertises the new wheel mapping instead of the old wheel-to-zoom copy',
  htmlJs.includes('滚轮上下移动，Shift+滚轮左右移动，Ctrl+滚轮缩放，方向键平移') && !htmlJs.includes('拖拽平移，滚轮缩放，方向键平移'))
ok('studio client remains present in both app and export bundles (read-only export also pans/zooms)',
  app.includes('__MM_STUDIO__') && exp.includes('__MM_STUDIO__') && app.includes('onWheel: onWheel') && exp.includes('onWheel: onWheel'))
ok('rail layout is generic: the c17 curated coordinates stay first, any non-empty atlas gets packed lanes otherwise',
  studio.includes('function railLayoutFor(d) {')
  && studio.includes("if (railLayoutMatches(d)) return { conf: RAIL_LAYOUT, titleBreaks: RAIL_TITLE_BREAKS, height: RAIL_H, curated: true }")
  && studio.includes('var perCol = Math.max(1, Math.ceil(ids.length / 6)), cols = []')
  && studio.includes("if (dataNow().style === 'rail') return railLayoutFor(d) !== null")
  && !studio.includes("if (style === 'rail' && !railLayoutMatches(d)) return false"))
ok('rail edge labels group inside their own lane, so different lanes cannot stack at the first lane top',
  studio.includes("job.row.left + ':' + job.row.top + ':' + job.gap")
  && studio.includes("var y1 = downward ? s.r.bottom : s.r.y") && studio.includes("var y2 = downward ? t.r.y : t.r.bottom"))

console.log(`\n${checks} checks`)
if (failures > 0) { console.log(`MINDMAP PAN ZOOM FAILED (${failures})`); process.exit(1) }
console.log('mindmap pan zoom ok')
