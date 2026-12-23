/**
 * Zoom gestures (P0): a pinch must not re-raster the page on every wheel notch.
 *
 *   node test/zoom-gesture.test.mjs
 *
 * Three rules are pinned here:
 *   1. input is accumulated into one target scale per frame (clamped like the
 *      reader clamps), and the committed scale — the only thing that starts a
 *      PDF render — is written once, after the input has been quiet for 180 ms;
 *   2. while the gesture lasts the DOM gets a CSS transform and the slot's
 *      reserved height, never a new canvas bitmap;
 *   3. the reader's zoom entry (wheel and +/− buttons) goes through the
 *      gesture, and the gesture path never calls `scrollToPage`/`writeBookScale`.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/zoom-gesture
 */
import { readFileSync } from 'node:fs'

import {
  ZOOM_SETTLE_MS,
  applyPageZoom,
  createZoomGesture,
  registerZoomPage,
  zoomFactorProduct,
  zoomTargetScale,
} from '../src/client/features/reader/page.js'
import {
  applyScalePreview,
  captureViewportAnchor,
  restoreViewportAnchor,
} from '../src/client/features/reader/view.js'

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

/** A deterministic clock: timers and animation frames the test drives by hand. */
function fakeClock() {
  let now = 0
  let nextId = 1
  const timers = new Map()
  const frames = []
  return {
    now: () => now,
    setTimer(callback, delay) {
      const id = nextId
      nextId += 1
      timers.set(id, { at: now + delay, callback })
      return id
    },
    clearTimer(id) {
      timers.delete(id)
    },
    requestFrame(callback) {
      const id = nextId
      nextId += 1
      frames.push({ id, callback })
      return id
    },
    cancelFrame(id) {
      const at = frames.findIndex(frame => frame.id === id)
      if (at >= 0) frames.splice(at, 1)
    },
    /** Run the next scheduled frame (the engine schedules one per input burst). */
    runFrame() {
      const frame = frames.shift()
      if (frame === undefined) return false
      frame.callback()
      return true
    },
    /** Move time forward and fire every timer that came due. */
    advance(ms) {
      now += ms
      let fired = 0
      for (const [id, timer] of [...timers]) {
        if (timer.at > now) continue
        timers.delete(id)
        timer.callback()
        fired += 1
      }
      return fired
    },
    pending: () => timers.size,
  }
}

/** One engine wired to the fake clock, recording what it painted and committed. */
function harness(extra) {
  const clock = fakeClock()
  const events = []
  const commits = []
  const gesture = createZoomGesture({
    settleMs: ZOOM_SETTLE_MS,
    paint: event => events.push(event),
    commit: factor => commits.push(factor),
    requestFrame: clock.requestFrame,
    cancelFrame: clock.cancelFrame,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    ...(extra === undefined ? {} : extra),
  })
  return { clock, events, commits, gesture }
}

/* --------------------------------------------------- target scale math -- */

ok('the quiet threshold is 180 ms', ZOOM_SETTLE_MS === 180, ZOOM_SETTLE_MS)
ok('factors accumulate on the committed scale',
  zoomTargetScale(1.5, 1.2) === 1.8 && zoomTargetScale(1, 1.44) === 1.44, zoomTargetScale(1.5, 1.2))
ok('the target is rounded to whole percent',
  zoomTargetScale(1.33, 1.203) === 1.6, zoomTargetScale(1.33, 1.203))
ok('the target scale is clamped at both ends',
  zoomTargetScale(1, 0.01) === 0.3 && zoomTargetScale(1, 40) === 4, [zoomTargetScale(1, 0.01), zoomTargetScale(1, 40)])
ok('the accumulated product stops at the zoom limit',
  zoomFactorProduct(1, 40, 2) === 2 && zoomFactorProduct(1, 0.01, 2) === 0.15,
  [zoomFactorProduct(1, 40, 2), zoomFactorProduct(1, 0.01, 2)])
ok('one notch back leaves a limit that was hit',
  zoomTargetScale(2, zoomFactorProduct(2, 1.2, 2)) === 4
  && zoomTargetScale(2, zoomFactorProduct(zoomFactorProduct(2, 1.2, 2), 1 / 1.2, 2)) === 3.33,
  [zoomTargetScale(2, zoomFactorProduct(2, 1.2, 2)), zoomTargetScale(2, zoomFactorProduct(zoomFactorProduct(2, 1.2, 2), 1 / 1.2, 2))])

/* --------------------------------------------------------- the engine -- */

/* Several notches inside one frame become one target, and one commit. */
{
  const { clock, events, commits, gesture } = harness()
  gesture.step(1.2, 1)
  gesture.step(1.2, 1)
  gesture.step(1.2, 1)
  ok('input during a gesture paints nothing before the frame', events.length === 0, events.length)
  clock.runFrame()
  ok('one frame carries every notch as one target scale',
    events.length === 1 && events[0].phase === 'gesture' && events[0].from === 1 && events[0].to === 1.73, events)
  ok('no raster is requested while the wheel is moving', commits.length === 0, commits)
  ok('the gesture reports itself as active', gesture.active() === true)
  ok('the quiet window is still open at 179 ms', clock.advance(179) === 0 && commits.length === 0, commits)
  ok('settling paints once and commits once', clock.advance(1) === 1 && commits.length === 1, commits)
  ok('the committed factor is the accumulated zoom',
    Math.abs(commits[0] - 1.73) < 1e-9, commits[0])
  ok('the settle event carries the final scale',
    events.length === 2 && events[1].phase === 'settle' && events[1].to === 1.73, events)
  ok('a settled gesture is no longer active', gesture.active() === false)
  clock.advance(1000)
  ok('nothing else renders after the settle', commits.length === 1 && events.length === 2, [commits.length, events.length])
}

/* The quiet timer restarts on every input, so a long pinch settles once at the end. */
{
  const { clock, commits, gesture } = harness()
  gesture.step(1.2, 1)
  ok('the first input arms the quiet timer', clock.pending() === 1, clock.pending())
  clock.advance(100)
  gesture.step(1.2, 1)
  clock.advance(100)
  ok('input inside the window keeps the gesture open', commits.length === 0, commits)
  clock.advance(80)
  ok('the settle happens 180 ms after the last input', commits.length === 1, commits)
}

/* Cancel (chapter/mode change) drops the preview and commits nothing. */
{
  const { clock, events, commits, gesture } = harness()
  gesture.step(1.2, 1)
  clock.runFrame()
  gesture.cancel()
  ok('cancel puts the page back', events[events.length - 1].phase === 'cancel', events[events.length - 1])
  ok('cancel commits no zoom', commits.length === 0 && gesture.active() === false)
  clock.advance(1000)
  ok('a cancelled gesture stays cancelled', commits.length === 0, commits)
}

/* Zooming back to the starting scale needs no re-raster at all. */
{
  const { clock, events, commits, gesture } = harness()
  gesture.step(1.2, 1)
  gesture.step(1 / 1.2, 1)
  clock.advance(ZOOM_SETTLE_MS)
  ok('a round trip commits nothing and puts the preview back',
    commits.length === 0 && events[events.length - 1].phase === 'cancel', [commits, events[events.length - 1]])
}

/* A scale that moved underneath the gesture (keyboard zoom, "fit") wins. */
{
  let shown = 1
  const { clock, commits, events, gesture } = harness({ currentScale: () => shown })
  gesture.step(1.2, 1)
  shown = 2
  clock.advance(ZOOM_SETTLE_MS)
  ok('an interrupted gesture does not commit on a stale base',
    commits.length === 0 && events[events.length - 1].phase === 'cancel', [commits, events[events.length - 1]])
}

/* A zoom before the first page has painted still commits; it just has no CSS preview. */
{
  const { clock, events, commits, gesture } = harness()
  gesture.step(1.2, null)
  clock.runFrame()
  clock.advance(ZOOM_SETTLE_MS)
  ok('an unknown base skips the CSS preview but keeps the zoom',
    commits.length === 1 && Math.abs(commits[0] - 1.2) < 1e-9
    && events[0].preview === false && events[1].preview === false, [commits, events])
}

/* --------------------------------------------------- the DOM, one stage -- */

/** A page node that behaves like the real one for the gesture code. */
function fakePage(pageNo, width, height, top = 0) {
  const canvas = {
    width: 1200,
    height: 1600,
    style: { width: `${width}px`, height: `${height}px` },
  }
  const box = {
    style: { minHeight: `${height}px` },
    offsetHeight: height,
    getBoundingClientRect: () => ({ top }),
  }
  const slot = {
    style: { minHeight: '' },
    offsetHeight: height + 20,
  }
  return { pageNo, canvas, box, slot }
}

{
  const page = fakePage(4, 600, 800)
  const other = fakePage(5, 500, 700)
  const stage = { contains: node => node === page.box, getBoundingClientRect: () => ({ top: 0 }) }
  const unregister = registerZoomPage({ canvas: page.canvas, box: page.box, slot: page.slot })
  registerZoomPage({ canvas: other.canvas, box: other.box, slot: other.slot })

  applyPageZoom(stage, { from: 1, to: 1.2, phase: 'gesture', preview: true })
  ok('the gesture scales the page box with CSS',
    page.box.style.transform === 'scale(1.2)' && page.box.style.transformOrigin === '50% 0', page.box.style)
  ok('the slot reserves the zoomed height plus its page number',
    page.slot.style.minHeight === '980px', page.slot.style.minHeight)
  ok('the gesture does not touch the canvas bitmap',
    page.canvas.width === 1200 && page.canvas.style.width === '600px' && page.canvas.style.height === '800px',
    [page.canvas.width, page.canvas.style.width])
  ok('the page outside this stage is left alone',
    other.box.style.transform === undefined && other.slot.style.minHeight === '', other.box.style)

  applyPageZoom(stage, { from: 1, to: 1.2, phase: 'settle', preview: true })
  ok('the settle stretches the old bitmap to the final box',
    page.canvas.style.width === '720px' && page.canvas.style.height === '960px',
    [page.canvas.style.width, page.canvas.style.height])
  ok('the settle keeps the final page height', page.box.style.minHeight === '960px', page.box.style.minHeight)
  ok('the settle drops the transform so the raster lands unscaled',
    page.box.style.transform === '' && page.box.style.transformOrigin === '',
    page.box.style)
  ok('the slot goes back to its content-driven height', page.slot.style.minHeight === '', page.slot.style.minHeight)
  ok('settling still does not allocate a new bitmap', page.canvas.width === 1200, page.canvas.width)

  applyPageZoom(stage, { from: 1, to: 1.2, phase: 'cancel', preview: true })
  ok('a cancel after the settle is a no-op',
    page.canvas.style.width === '720px' && page.box.style.transform === '', page.canvas.style.width)

  unregister()
  ok('an unregistered page is no longer scaled',
    page.box.style.transform === '' && page.canvas.style.width === '720px', page.box.style.transform)
}

/* A page that never painted (1×1 canvas) is not scaled or stretched. */
{
  const page = fakePage(9, 1, 1)
  page.box.style.minHeight = '0px'
  const stage = { contains: node => node === page.box, getBoundingClientRect: () => ({ top: 0 }) }
  const unregister = registerZoomPage({ canvas: page.canvas, box: page.box, slot: null })
  applyPageZoom(stage, { from: 1, to: 2, phase: 'gesture', preview: true })
  ok('an unpainted page gets no transform', page.box.style.transform === undefined && page.canvas.style.width === '1px')
  applyPageZoom(stage, { from: 1, to: 2, phase: 'settle', preview: true })
  ok('an unpainted page is not stretched either', page.canvas.style.width === '1px' && page.box.style.transform === '')
  unregister()
}

/* The page above the viewport is left alone: growing it would shove the page
 * being read down while the reader is still pinching. */
{
  const above = fakePage(3, 600, 800, -500)
  const anchor = fakePage(4, 600, 800, 0)
  const below = fakePage(5, 600, 800, 820)
  const stage = { contains: node => node === above.box || node === anchor.box || node === below.box, getBoundingClientRect: () => ({ top: 0 }) }
  const unregister = [
    registerZoomPage({ canvas: above.canvas, box: above.box, slot: above.slot }),
    registerZoomPage({ canvas: anchor.canvas, box: anchor.box, slot: anchor.slot }),
    registerZoomPage({ canvas: below.canvas, box: below.box, slot: below.slot }),
  ]
  applyPageZoom(stage, { from: 1, to: 1.2, phase: 'gesture', preview: true })
  ok('the page above the viewport keeps its size', above.box.style.transform === undefined && above.slot.style.minHeight === '')
  ok('the page being read and the page below it zoom',
    anchor.box.style.transform === 'scale(1.2)' && below.box.style.transform === 'scale(1.2)',
    [anchor.box.style.transform, below.box.style.transform])
  ok('the page being read keeps its top edge in place',
    anchor.slot.style.minHeight === '980px' && below.slot.style.minHeight === '980px',
    [anchor.slot.style.minHeight, below.slot.style.minHeight])
  applyPageZoom(stage, { from: 1, to: 1.2, phase: 'settle', preview: true })
  ok('the settle clears the whole stage, above page included',
    above.box.style.transform === '' && anchor.box.style.transform === '' && below.box.style.transform === '')
  unregister.forEach(run => run())
}

/* Engine plus DOM sink: the wheel writes transforms, the settle writes the
 * canvas once, and the commit (the render trigger) fires once. */
{
  const writes = { width: 0, height: 0 }
  const canvas = {
    width: 1200,
    height: 1600,
    style: {},
  }
  Object.defineProperty(canvas.style, 'width', {
    get() { return this.savedWidth === undefined ? '600px' : this.savedWidth },
    set(value) { writes.width += 1; this.savedWidth = value },
  })
  Object.defineProperty(canvas.style, 'height', {
    get() { return this.savedHeight === undefined ? '800px' : this.savedHeight },
    set(value) { writes.height += 1; this.savedHeight = value },
  })
  const box = { style: { minHeight: '800px' }, offsetHeight: 800, getBoundingClientRect: () => ({ top: 0 }) }
  const slot = { style: { minHeight: '' }, offsetHeight: 820 }
  const stage = { contains: node => node === box, getBoundingClientRect: () => ({ top: 0 }) }
  const unregister = registerZoomPage({ canvas, box, slot })
  const clock = fakeClock()
  let rasters = 0
  const gesture = createZoomGesture({
    settleMs: ZOOM_SETTLE_MS,
    currentScale: () => 1,
    paint: event => applyPageZoom(stage, event),
    commit: () => { rasters += 1 },
    requestFrame: clock.requestFrame,
    cancelFrame: clock.cancelFrame,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  })
  for (let notch = 0; notch < 4; notch += 1) gesture.step(1.2, 1)
  clock.runFrame()
  ok('four notches in one frame cost no canvas write', writes.width === 0 && writes.height === 0, writes)
  ok('they leave the page scaled with CSS instead', box.style.transform === 'scale(2.07)', box.style.transform)
  clock.advance(ZOOM_SETTLE_MS)
  ok('the settle writes the canvas size exactly once', writes.width === 1 && writes.height === 1, writes)
  ok('the settle asks for exactly one raster', rasters === 1, rasters)
  ok('the settle leaves the canvas at its final size',
    canvas.style.width === '1242px' && canvas.style.height === '1656px', [canvas.style.width, canvas.style.height])
  clock.advance(1000)
  ok('nothing more happens after the settle', writes.width === 1 && rasters === 1 && box.style.transform === '')
  unregister()
}

/* A page measured before its height was cached still reserves its zoomed box. */
{
  const page = fakePage(8, 600, 800)
  page.box.style.minHeight = ''
  const stage = { contains: node => node === page.box, getBoundingClientRect: () => ({ top: 0 }) }
  const unregister = registerZoomPage({ canvas: page.canvas, box: page.box, slot: page.slot })
  applyPageZoom(stage, { from: 1, to: 1.2, phase: 'gesture', preview: true })
  ok('an unmeasured page still reserves its zoomed box', page.slot.style.minHeight === '980px', page.slot.style.minHeight)
  unregister()
}

/* ------------------------------------------- viewport anchors (shared) -- */

/** A page box good enough for capture/restore through the real helpers. */
function anchorBox(page, top, height) {
  const label = { textContent: String(page) }
  const slot = { querySelector: selector => (selector === '.md-reader-page-no' ? label : null) }
  const box = {
    isConnected: true,
    closest: selector => (selector === '.md-reader-slot' ? slot : null),
    getBoundingClientRect: () => ({ top, bottom: top + height, height }),
  }
  return box
}

/** A stage whose boxes are static in content coordinates. */
function anchorStage(boxes, options = {}) {
  const single = options.single === true
  return {
    scrollTop: options.scrollTop ?? 0,
    contains: node => boxes.includes(node),
    getAttribute: name => (name === 'data-mode' ? (single ? 'single' : 'continuous') : null),
    getBoundingClientRect: () => ({ top: options.top ?? 0, bottom: (options.top ?? 0) + (options.height ?? 800), height: options.height ?? 800 }),
    querySelectorAll: selector => (selector === (single ? '.md-reader-single-page' : '.md-reader-page-wrap') ? boxes : []),
    querySelector: selector => (single && selector === '.md-reader-single-page' ? (boxes[0] ?? null) : null),
  }
}

{
  const box = anchorBox(4, 0, 1000)
  const stage = anchorStage([box])
  const anchor = captureViewportAnchor(stage, { mode: 'continuous' })
  ok('capturing the viewport keeps the page under the top reading line and the exact fraction',
    anchor !== null && anchor.page === 4 && Math.abs(anchor.fraction - 0.024) < 1e-9 && anchor.reference === 24, anchor)
  stage.scrollTop = 500
  box.getBoundingClientRect = () => ({ top: 200, bottom: 1200, height: 1000 })
  const restored = restoreViewportAnchor(stage, anchor)
  ok('restoring the anchor puts the same point back under the top reading line',
    restored === true && Math.abs(stage.scrollTop - 700) < 0.01, stage.scrollTop)
}

{
  const above = anchorBox(3, -600, 600)
  const below = anchorBox(4, 80, 500)
  const stage = anchorStage([above, below])
  const anchor = captureViewportAnchor(stage, { mode: 'continuous' })
  ok('a line in the page-number band anchors the next page at its top',
    anchor !== null && anchor.page === 4 && anchor.fraction === 0 && anchor.reference === 80, anchor)
}

{
  const box = anchorBox(7, 10, 1000)
  const stage = anchorStage([box], { single: true })
  const anchor = captureViewportAnchor(stage, { mode: 'single', page: 7 })
  ok('single mode captures the one page with the same exact point',
    anchor !== null && anchor.page === 7 && Math.abs(anchor.fraction - 0.014) < 1e-9 && anchor.reference === 24, anchor)
}

{
  const box = anchorBox(4, 0, 1000)
  const stage = anchorStage([box])
  const captured = captureViewportAnchor(stage, { mode: 'continuous' })
  // Fit previews hand the reader only {page, fraction, reference}, without the node.
  const payload = captured === null ? null : { page: captured.page, fraction: captured.fraction, reference: captured.reference }
  stage.scrollTop = 500
  box.getBoundingClientRect = () => ({ top: 200, bottom: 1200, height: 1000 })
  const restored = restoreViewportAnchor(stage, payload)
  ok('an anchor without its node resolves the page label after React remounts it',
    restored === true && Math.abs(stage.scrollTop - 700) < 0.01, stage.scrollTop)
}

/* A direct Fit/follow settle stretches every painted page before React commits. */
{
  const above = fakePage(3, 600, 800, -500)
  const anchor = fakePage(4, 600, 800, 0)
  const stage = { contains: node => node === above.box || node === anchor.box, getBoundingClientRect: () => ({ top: 0 }) }
  const unregister = [
    registerZoomPage({ canvas: above.canvas, box: above.box, slot: above.slot }),
    registerZoomPage({ canvas: anchor.canvas, box: anchor.box, slot: anchor.slot }),
  ]
  const applied = applyScalePreview(stage, 1, 1.2, null)
  ok('a direct scale change stretches every mounted page bitmap in place, above page included',
    applied === true && above.canvas.style.width === '720px' && anchor.canvas.style.width === '720px',
    [applied, above.canvas.style.width, anchor.canvas.style.width])
  unregister.forEach(run => run())
}

/* ------------------------------------------------------- source seams -- */

const readerPath = new URL('../src/client/features/reader/reader.js', import.meta.url)
const viewPath = new URL('../src/client/features/reader/view.js', import.meta.url)
const pagePath = new URL('../src/client/features/reader/page.js', import.meta.url)
const sidePath = new URL('../src/client/features/reader/side.js', import.meta.url)
const panelPath = new URL('../src/client/features/reader/panel.js', import.meta.url)
const themePath = new URL('../src/client/app/theme.js', import.meta.url)
const reader = readFileSync(readerPath, 'utf8').replace(/\r\n/g, '\n')
const view = readFileSync(viewPath, 'utf8').replace(/\r\n/g, '\n')
const pageSource = readFileSync(pagePath, 'utf8').replace(/\r\n/g, '\n')
const sideSource = readFileSync(sidePath, 'utf8').replace(/\r\n/g, '\n')
const panelSource = readFileSync(panelPath, 'utf8').replace(/\r\n/g, '\n')
const themeSource = readFileSync(themePath, 'utf8').replace(/\r\n/g, '\n')

const wheel = reader.slice(reader.indexOf('const onWheel = event =>'), reader.indexOf("node.addEventListener('wheel', onWheel"))
ok('the wheel steps the gesture instead of writing the scale',
  wheel.includes('zoomStep(factor)') && !wheel.includes('onZoomBy'), wheel)
ok('the +/− buttons step the gesture too',
  reader.includes('onClick: () => zoomStep(1.2)') && reader.includes('onClick: () => zoomStep(1 / 1.2)'),
  reader.slice(reader.indexOf('readerZoomIn'), reader.indexOf('readerZoomIn') + 200))
ok('the reader never writes the zoom preference itself', !reader.includes('writeBookScale('))
ok('the gesture uses the 180 ms quiet threshold', reader.includes('settleMs: ZOOM_SETTLE_MS'))
ok('a chapter or view change abandons an open gesture', reader.includes('zoomGestureRef.current.cancel()'))

const gestureBlock = reader.slice(reader.indexOf('const zoomStep = useCallback'), reader.indexOf('const jobRef'))
ok('the gesture path never scrolls the column or writes storage',
  !gestureBlock.includes('scrollToPage') && !gestureBlock.includes('writeBookScale') && !gestureBlock.includes('localStorage'),
  gestureBlock)
ok('each new zoom gesture captures the exact viewport anchor before previewing, and Fit uses the same anchor path',
  gestureBlock.includes('if (!gesture.active()) {') && gestureBlock.includes('captureZoomAnchor()')
  && gestureBlock.includes('jumpingUntil.current = Date.now() + 1100')
  && reader.includes('onClick: fitExact')
  && reader.includes('const fitExact = useCallback')
  && reader.includes('const anchor = captureViewportAnchor(stage, { mode: reader.mode, page: reader.page })'))
const mainZoomPaint = reader.slice(reader.indexOf('const zoomGestureRef = useRef(null)'), reader.indexOf('const zoomStep = useCallback'))
ok('the main zoom preview scales every mounted page and ghost with the exact anchor on every frame',
  mainZoomPaint.includes('applyPageZoom(node, { ...event, allPages: true })')
  && mainZoomPaint.includes('scaleGhostSlots(zoomGhosts.current, ratio)')
  && mainZoomPaint.includes('restoreViewportAnchor(node, anchor)')
  && mainZoomPaint.includes('restoreGhostSlots(zoomGhosts.current)'))
const fitPreview = reader.slice(reader.indexOf('const fitResizePreview = useCallback'), reader.indexOf('// Moving to another chapter'))
ok('a fit-width resize hands the preview anchor to the reader and holds page reports',
  fitPreview.includes('fitResizeAnchor.current = { ...payload, mode: zoomModeRef.current }')
  && fitPreview.includes('jumpingUntil.current = Date.now() + 1100')
  && fitPreview.includes('for (const timer of scrollJumpTimers.current) window.clearTimeout(timer)')
  && reader.includes('onFitStart: fitResizePreview,'))
ok('fit-width transitions scale painted pages with the compositor and commit one real re-fit after the width settles',
  view.includes("applyPageZoom(stage, { phase: 'gesture', preview: true, from: 1, to: available / startAvailable, allPages: true })")
  && view.includes("applyPageZoom(stage, { phase: 'settle', preview: true, from: 1, to: ratio })")
  && view.includes('timer = setTimeout(finish, 120)')
  && view.includes('timer = setTimeout(() => { timer = null; onRefit() }, 120)')
  && view.includes('if (Math.abs(ratio - 1) < 0.001)'))
ok('fit-width previews scale every mounted page so a lower page does not reflow alone at settle',
  pageSource.includes('event.allPages !== true && anchorTop !== undefined')
  && view.includes('allPages: true'))
ok('continuous fit uses its known base width while a settled re-fit is pending, never a transient scale 1',
  view.includes('const baseWidth = useRef({ doc: null, width: 0 })')
  && view.includes('? (fittedWidth > 0 ? props.fitScale(fittedWidth) : 1)')
  && view.includes('baseWidth.current = { doc: props.doc, width: base.width }'))
ok('a fit-width transition pins the exact point under the viewport edge while previewing',
  view.includes('fraction: Math.max(0, Math.min(1, (line - rect.top) / rect.height))')
  && view.includes("reference: below.rect.top - stageRect.top")
  && view.includes('keepScrollAnchor(scrollAnchor)')
  && view.includes('onFitStart(scrollAnchor === null ? { anchor: null } : { anchor: { page: scrollAnchor.page, fraction: scrollAnchor.fraction, reference: scrollAnchor.reference } })'))
ok('zoom/fit settles restore the exact anchor in a layout effect across the null and numeric commits instead of page top',
  reader.includes('const placed = jumpTo(fitAnchor)')
  && reader.includes('if (reader.scale !== null) fitResizeAnchor.current = null')
  && reader.includes('useLayoutEffect(() => {')
  && reader.includes('return restoreViewportAnchor(stage, anchor)'))

const scrollToPage = reader.slice(reader.indexOf('const scrollToPage = useCallback'), reader.indexOf('// A jump scrolls the column'))
ok('scrollToPage keeps its four settle retries',
  scrollToPage.includes('for (const delay of [80, 240, 600, 1000])'), scrollToPage.length)
ok('anchored scale changes restore the exact point; unanchored ones still fall back to the page top',
  reader.includes('const zoom = zoomAnchor.current')
  && reader.includes('if (reader.scale !== null) zoomAnchor.current = null')
  && reader.includes('scrollToPage(reader.page)')
  && reader.includes('}, [reader.mode, reader.scale, reader.phase, scrollToPage, clearScrollJumpTimers, props.stageRef])'))
ok('keyboard zoom and Fit run through the mounted reader, not the panel direct writes',
  reader.includes("if (action === 'zoomIn' || action === 'zoomOut' || action === 'fitWidth')")
  && reader.includes('zoomStep(1.2)') && reader.includes('zoomStep(1 / 1.2)') && reader.includes('else fitExact()')
  && !panelSource.includes("action === 'zoomIn'")
  && !panelSource.includes("action === 'fitWidth'"))

const zoomSection = pageSource.slice(pageSource.indexOf('const ZOOM_SETTLE_MS'), pageSource.indexOf('// Page heights at scale 1'))
ok('the preview never calls the PDF painter',
  !zoomSection.includes('paintPageCanvas') && !zoomSection.includes('page.render'), zoomSection.length)
ok('the transform target is the page box',
  zoomSection.includes('entry.box.style.transform = `scale(${ratio})`'))
ok('the continuous column registers every mounted page for the gesture',
  pageSource.includes('return registerZoomPage({ canvas: node, box: wrap, slot: holder.current })'))
ok('the single view registers its page box for the gesture',
  view.includes('return registerZoomPage({ canvas: node, box, slot: null })'))
ok('the split-pane viewer previews buttons, menu and Ctrl+wheel through the same gesture engine and exact anchor',
  sideSource.includes('const zoomSideBy = useCallback')
  && sideSource.includes('gesture.step(factor, zoomShown.current)')
  && sideSource.includes('applyPageZoom(node, { ...event, allPages: true })')
  && sideSource.includes('restoreViewportAnchor(node, anchor)')
  && sideSource.includes('zoomSideBy(factor)')
  && !sideSource.includes('zoomTo('))
ok('split keyboard zoom and Fit act on the focused pane through the same exact-anchor paths',
  sideSource.includes("if (action === 'zoomIn' || action === 'zoomOut' || action === 'fitWidth')")
  && sideSource.includes('else fitToColumn()')
  && sideSource.includes('if (!paneMode || !paneFocused) return'))
ok('the split-pane direct Fit, auto-fit and follow changes keep the exact anchor and pre-stretch the pages',
  sideSource.includes('captureViewportAnchor(scrollport, { mode, page: displayPage })')
  && sideSource.includes('applyScalePreview(stage.current, from, target, anchor)')
  && sideSource.includes('const anchor = captureSideZoomAnchor()'))
const sideFitAnchorEffect = sideSource.slice(sideSource.indexOf('const lastSideScale = useRef(renderScale)'), sideSource.indexOf('// A mode switch invalidates'))
ok('the split-pane auto-fit pauses stage-width renders and reuses the main viewer fit preview and refit callback',
  sideSource.includes('const sideFitActive = autoFit && !(follow && typeof followScale === \'number\')')
  && sideSource.includes('if (!force && sideFitActiveRef.current) return')
  && sideSource.includes('fitMode: sideFitActive')
  && sideSource.includes('onRefit: refitSide')
  && sideSource.includes('onFitStart: onSideFitStart'))
ok('the split-pane fit settle restores the exact viewport anchor in a layout effect instead of scrolling to the page top',
  sideFitAnchorEffect.includes('useLayoutEffect(() => {')
  && sideFitAnchorEffect.includes('const fitAnchor = sideFitAnchor.current')
  && sideFitAnchorEffect.includes('sideFitAnchor.current = null')
  && sideFitAnchorEffect.includes('const jump = () => jumpTo(fitAnchor)')
  && sideFitAnchorEffect.includes('sideFitCommit'))
ok('split Fit and zoom anchor restores return the jump result so the page-top fallback only runs when placement fails',
  sideFitAnchorEffect.includes('const jump = () => jumpTo(fitAnchor)')
  && sideFitAnchorEffect.includes('const jump = () => jumpTo(anchor)')
  && !sideFitAnchorEffect.includes('const jump = () => { jumpTo(')
  && sideFitAnchorEffect.includes('const placed = jump()')
  && sideFitAnchorEffect.includes('if (!placed)')
  && sideFitAnchorEffect.includes('if (placed)'))
ok('the split-pane fit anchor retries past the top-plane commit using the same exact anchor',
  sideFitAnchorEffect.includes('requestAnimationFrame(jump)')
  && sideFitAnchorEffect.includes('for (const delay of [80, 240, 600, 1000])')
  && sideSource.includes('fitPadAnchor: sideFitActive')
  && view.includes('props.fitPadAnchor === true')
  && view.includes('settledFitAnchor.current = scrollAnchor'))
ok('the top-pad shift reuses the exact anchor when a scale settle landed with it instead of double-applying the raw delta',
  view.includes('const explicit = props.padAnchor === undefined ? null : props.padAnchor')
  && view.includes('const anchored = explicit !== null || props.fitPadAnchor === true')
  && view.includes('if (anchored && anchor !== null && anchor !== undefined)')
  && view.includes('if (restoreViewportAnchor(node, anchor)) return')
  && reader.includes('padAnchor: fitResizeAnchor.current !== null')
  && reader.includes('? fitResizeAnchor.current.anchor')
  && reader.includes('? zoomAnchor.current.anchor'))
ok('an explicit Fit while the scale is still null drops its stale pad anchor',
  reader.includes('if (!(Number.isFinite(current) && current > 0)) fitResizeAnchor.current = null'))
const stageRule = (themeSource.match(/\.md-reader-stage \{[^}]*\}/u) || [''])[0]
ok('only the reading stage opts out of native scroll anchoring; zoom, Fit and the top pad own scrollTop',
  /overflow-anchor:\s*none/u.test(stageRule)
  && (themeSource.match(/overflow-anchor\s*:/gu) || []).length === 1)
ok('readers mark every self-initiated scroll write so the auto-hiding chrome never treats it as a user gesture',
  reader.includes('markProgrammaticScroll(stage)')
  && view.includes('markProgrammaticScroll(stage)')
  && view.includes('markProgrammaticScroll(node)')
  && sideSource.includes('markProgrammaticScroll(scrollport)')
  && panelSource.includes('markProgrammaticScroll(stage)'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`ZOOM GESTURE FAILED (${failures})`)
  process.exit(1)
}
console.log('zoom gesture ok')
