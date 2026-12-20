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

/* ------------------------------------------------------- source seams -- */

const readerPath = new URL('../src/client/features/reader/reader.js', import.meta.url)
const viewPath = new URL('../src/client/features/reader/view.js', import.meta.url)
const pagePath = new URL('../src/client/features/reader/page.js', import.meta.url)
const sidePath = new URL('../src/client/features/reader/side.js', import.meta.url)
const reader = readFileSync(readerPath, 'utf8').replace(/\r\n/g, '\n')
const view = readFileSync(viewPath, 'utf8').replace(/\r\n/g, '\n')
const pageSource = readFileSync(pagePath, 'utf8').replace(/\r\n/g, '\n')
const sideSource = readFileSync(sidePath, 'utf8').replace(/\r\n/g, '\n')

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
ok('each new zoom gesture captures the actual top page before previewing, and fit does too',
  gestureBlock.includes('if (!gesture.active()) {') && gestureBlock.includes('captureZoomAnchor()')
  && gestureBlock.includes('jumpingUntil.current = Date.now() + 1100')
  && reader.includes('onClick: () => { captureZoomAnchor(); props.onFit() }'))
const fitPreview = reader.slice(reader.indexOf('const fitResizePreview = useCallback'), reader.indexOf('// Moving to another chapter'))
ok('a fit-width resize captures the top page before its transform preview and holds page reports',
  fitPreview.includes('captureZoomAnchor()') && fitPreview.includes('jumpingUntil.current = Date.now() + 1100')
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
ok('the fit-width settle restores that point across the null and numeric scale commits instead of page top',
  reader.includes('fitResizeAnchor.current = payload')
  && reader.includes('fitAnchor.fraction * rect.height - fitAnchor.reference')
  && reader.includes('if (reader.scale !== null) fitResizeAnchor.current = null'))

const scrollToPage = reader.slice(reader.indexOf('const scrollToPage = useCallback'), reader.indexOf('// A jump scrolls the column'))
ok('scrollToPage keeps its four settle retries',
  scrollToPage.includes('for (const delay of [80, 240, 600, 1000])'), scrollToPage.length)
ok('scrollToPage still runs from the committed scale change',
  reader.includes('const anchorPage = zoomAnchorPage.current ?? reader.page')
  && reader.includes('jumpingUntil.current = Date.now() + 1100')
  && reader.includes('scrollToPage(anchorPage)\n      }, [reader.mode, reader.scale, reader.phase, scrollToPage, clearScrollJumpTimers, props.stageRef])'))

const zoomSection = pageSource.slice(pageSource.indexOf('const ZOOM_SETTLE_MS'), pageSource.indexOf('// Page heights at scale 1'))
ok('the preview never calls the PDF painter',
  !zoomSection.includes('paintPageCanvas') && !zoomSection.includes('page.render'), zoomSection.length)
ok('the transform target is the page box',
  zoomSection.includes('entry.box.style.transform = `scale(${ratio})`'))
ok('the continuous column registers every mounted page for the gesture',
  pageSource.includes('return registerZoomPage({ canvas: node, box: wrap, slot: holder.current })'))
ok('the single view registers its page box for the gesture',
  view.includes('return registerZoomPage({ canvas: node, box, slot: null })'))
ok('the split-pane viewer captures its top page before direct zoom/fit changes and scrolls back after the scale change',
  sideSource.includes('captureSideZoomAnchor()')
  && sideSource.includes('const anchorPage = zoomAnchorPage.current ?? displayPageRef.current')
  && sideSource.includes('scrollToPage(anchorPage)'))
const sideFitAnchorEffect = sideSource.slice(sideSource.indexOf('const lastSideScale = useRef(renderScale)'), sideSource.indexOf('// A mode switch invalidates'))
ok('the split-pane auto-fit pauses stage-width renders and reuses the main viewer fit preview and refit callback',
  sideSource.includes('const sideFitActive = autoFit && !(follow && typeof followScale === \'number\')')
  && sideSource.includes('if (!force && sideFitActiveRef.current) return')
  && sideSource.includes('fitMode: sideFitActive')
  && sideSource.includes('onRefit: refitSide')
  && sideSource.includes('onFitStart: onSideFitStart'))
ok('the split-pane fit settle restores the exact viewport anchor once instead of scrolling to the page top',
  sideFitAnchorEffect.includes('const fitAnchor = sideFitAnchor.current')
  && sideFitAnchorEffect.includes('sideFitAnchor.current = null')
  && sideFitAnchorEffect.includes('fitAnchor.fraction * rect.height - fitAnchor.reference')
  && sideFitAnchorEffect.includes('sideFitCommit'))
ok('the split-pane fit anchor retries past the top-plane commit using the same exact anchor',
  sideFitAnchorEffect.includes('requestAnimationFrame(jump)')
  && sideFitAnchorEffect.includes('for (const delay of [80, 240, 600, 1000])')
  && sideSource.includes('fitPadAnchor: sideFitActive')
  && view.includes('props.fitPadAnchor === true')
  && view.includes('settledFitAnchor.current = scrollAnchor'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`ZOOM GESTURE FAILED (${failures})`)
  process.exit(1)
}
console.log('zoom gesture ok')
