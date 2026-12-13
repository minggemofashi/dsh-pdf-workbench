/**
 * The blank sheet's feel: a released pan keeps gliding, the zoom travels in one
 * continuous motion and the pen follows the pointer instead of the event rate
 * (2026-12-13).
 *
 *   node test/blanks-feel.test.mjs
 *
 * The sheet used to stop dead on pointerup, took a fixed 12% step per Ctrl+wheel
 * event, and drew one point per pointermove (a fast pen drew a staircase). The
 * editor now composes a handful of pure pieces: the release speed, the per-frame
 * glide decay (every frame passes the pan limit), the wheel delta → zoom map, the
 * ease step, and the ink gesture's batch path. Those are checked for real below;
 * the wiring that needs a browser (rAF, coalesced events) is checked against the
 * module source, like the other seam tests in this folder.
 *
 * The scrollbar lanes are one more such piece (2026-12-13): the track is the
 * ink's box, the thumb is the pane's share of it, and a drag maps back onto the
 * same `view` — so both the numbers and the wiring are checked here as well.
 */
import { readFile } from 'node:fs/promises'

import {
  BLANK_PAN_STOP_SPEED,
  BLANK_SCROLL_LANE,
  BLANK_SCROLL_MIN_THUMB,
  blankScrollBars,
  blankScrollBox,
  blankScrollShift,
  blankScrollTrack,
  clampBlankView,
  createInkGestures,
  glideStep,
  panFlickSpeed,
  pointerSamples,
  zoomEaseStep,
  zoomFromWheel,
} from '../src/client/features/blanks/blanks.js'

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
/** Exact-value comparison (JSON), for arrays and small records. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/* ------------------------------------------------- coalesced pointer samples -- */

// A pen reports several positions between two paints; the sheet asks for them.
const first = { clientX: 10, clientY: 20 }
const penMove = {
  clientX: 30,
  clientY: 40,
  getCoalescedEvents: () => [first, { clientX: 20, clientY: 30 }, { clientX: 30, clientY: 40 }],
}
const expanded = pointerSamples(penMove)
same('a move expands into every sample the device reported', expanded.length, 3)
ok('the samples keep the device order, oldest first', expanded[0] === first && expanded[2].clientX === 30, expanded[0])

const plain = { clientX: 7, clientY: 8 }
const plainSamples = pointerSamples(plain)
ok('an event without getCoalescedEvents stands for itself',
  plainSamples.length === 1 && plainSamples[0] === plain, plainSamples.length)
const emptyList = { clientX: 9, getCoalescedEvents: () => [] }
ok('an empty coalesced list falls back to the event itself', pointerSamples(emptyList)[0] === emptyList)
const broken = { clientX: 11, getCoalescedEvents: 42 }
ok('a non-callable getCoalescedEvents falls back to the event itself', pointerSamples(broken)[0] === broken)

// React's synthetic pointer event does not forward the method: the native
// event behind it is the one that knows the samples.
const synthetic = {
  clientX: 30,
  clientY: 40,
  nativeEvent: { getCoalescedEvents: () => [first, { clientX: 25, clientY: 35 }] },
}
const fromNative = pointerSamples(synthetic)
ok('the native event behind a synthetic one reports the samples',
  fromNative.length === 2 && fromNative[0] === first, fromNative.length)
const plainSynthetic = { clientX: 12, clientY: 13, nativeEvent: {} }
ok('a synthetic event without the method stands for itself',
  pointerSamples(plainSynthetic)[0] === plainSynthetic)

/* --------------------------------------------------------- wheel zoom map -- */

const notch = zoomFromWheel(1, -100, 0)
ok('a wheel notch zooms in, near the old 12% step', notch > 1.1 && notch < 1.25, notch)
const nudge = zoomFromWheel(1, -10, 0)
ok('a small delta moves the zoom less than a full notch',
  nudge > 1 && nudge - 1 < notch - 1, { nudge, notch })
ok('scrolling the other way zooms out', zoomFromWheel(1, 100, 0) < 1, zoomFromWheel(1, 100, 0))
same('line deltas are read as pixels',
  Number(zoomFromWheel(1, -10, 1).toFixed(9)), Number(zoomFromWheel(1, -160, 0).toFixed(9)))
same('the zoom never leaves 0.2–4',
  [zoomFromWheel(3.9, -400, 0), zoomFromWheel(0.21, 400, 0)], [4, 0.2])
ok('a non-finite delta is a no-op', zoomFromWheel(1.5, Number.NaN, 0) === 1.5, zoomFromWheel(1.5, Number.NaN, 0))

/* -------------------------------------------------------- the zoom ease -- */

let zoom = 1
const target = notch
const seen = []
let steps = 0
while (steps < 60) {
  steps += 1
  zoom = zoomEaseStep(zoom, target)
  seen.push(zoom)
  if (zoom === target) break
}
ok('the zoom closes the gap over a few frames instead of jumping', steps > 2 && steps < 20, steps)
ok('the eased zoom stays between its two ends, inside 0.2–4',
  seen.every(value => value >= 0.2 && value <= 4), { first: seen[0], last: seen[seen.length - 1] })
ok('the ease lands exactly on its target', zoom === target, { zoom, target })

// Many wheel events in one burst: the targets accumulate and the clamp holds.
let burst = 1
for (let index = 0; index < 200; index += 1) burst = zoomFromWheel(burst, -100, 0)
ok('a burst of wheel events stops at the 4x ceiling', burst === 4, burst)
let out = 4
let outSteps = 0
while (out !== 0.2 && outSteps < 200) {
  out = zoomEaseStep(out, 0.2)
  outSteps += 1
}
ok('easing out lands on the floor without undershooting',
  out === 0.2 && outSteps > 2 && outSteps < 40, { out, outSteps })

/* ---------------------------------------------------------- release speed -- */

const flick = panFlickSpeed([0, 1, 2, 3, 4].map(index => ({ t: index * 16, x: index * 40, y: 0 })))
ok('a flick keeps a speed', flick !== null && Math.abs(flick.x - (160 / 64) * (1000 / 60)) < 1e-9, flick)
ok('a release below the threshold does not glide',
  panFlickSpeed([0, 1, 2, 3, 4].map(index => ({ t: index * 16, x: index * 0.5, y: 0 }))) === null)
ok('a pointer that came to rest before lifting does not glide',
  panFlickSpeed([{ t: 0, x: 0, y: 0 }, { t: 16, x: 300, y: 0 }, { t: 200, x: 300, y: 0 }, { t: 216, x: 300, y: 0 }]) === null)
ok('one sample is not a speed', panFlickSpeed([{ t: 0, x: 0, y: 0 }]) === null)
ok('a gesture without samples is not a speed', panFlickSpeed(null) === null)
ok('a release with broken coordinates does not glide',
  panFlickSpeed([{ t: 0, x: 0, y: 0 }, { t: 16, x: Number.NaN, y: 0 }]) === null)
const back = panFlickSpeed([0, 1, 2, 3].map(index => ({ t: index * 16, x: -index * 40, y: index * 10 })))
ok('the speed keeps its direction', back !== null && back.x < 0 && back.y > 0, back)

/* ------------------------------- the glide: decay, and the pan limit stop -- */

const SIZE = { width: 600, height: 800 }
const UNIT = { width: 794, height: 1123 }
const BASE = { u0: -8, v0: -8 }
/** The canvas centre a view shows, in sheets — what `clampView` clamps. */
const centreOf = view => ({
  x: BASE.u0 + (SIZE.width / 2 + view.x) / (view.zoom * UNIT.width),
  y: BASE.v0 + (SIZE.height / 2 + view.y) / (view.zoom * UNIT.height),
})

let speed = { x: 20, y: 0 }
let view = { x: 0, y: 0, zoom: 1 }
let frames = 0
let travelled = 0
let stopped = false
const wide = { x0: -40, y0: -40, x1: 40, y1: 40 }
while (frames < 400) {
  frames += 1
  const step = glideStep(speed, 1000 / 60)
  speed = step.speed
  const wanted = { x: view.x + step.dx / view.zoom, y: view.y + step.dy / view.zoom, zoom: view.zoom }
  const clamped = clampBlankView(wanted, SIZE, wide)
  travelled += clamped.x - view.x
  view = clamped
  if (Math.hypot(speed.x, speed.y) < BLANK_PAN_STOP_SPEED) {
    stopped = true
    break
  }
  if (clamped !== wanted) break
}
ok('the glide decays to a stop on its own', stopped && frames > 10 && frames < 120, { frames, speed })
ok('the glide travels forward and a finite distance', travelled > 0 && travelled < 2000, travelled)
ok('every frame slows down', glideStep({ x: 20, y: 0 }, 1000 / 60).speed.x < 20)
const noStamp = glideStep({ x: 20, y: 0 }, Number.NaN)
ok('a frame without a timestamp still counts as one 60 Hz frame', noStamp.dx > 0 && noStamp.speed.x < 20, noStamp)

const start = { x: 0, y: 0, zoom: 1 }
const startCentre = centreOf(start)
const tight = { x0: startCentre.x - 1, y0: -40, x1: startCentre.x + 0.001, y1: 40 }
let near = { x: 0, y: 0, zoom: 1 }
let nearSpeed = { x: 20, y: 0 }
let nearFrames = 0
let hitLimit = false
while (nearFrames < 60) {
  nearFrames += 1
  const step = glideStep(nearSpeed, 1000 / 60)
  nearSpeed = step.speed
  const wanted = { x: near.x + step.dx / near.zoom, y: near.y, zoom: near.zoom }
  const clamped = clampBlankView(wanted, SIZE, tight)
  near = clamped
  if (clamped !== wanted) {
    hitLimit = true
    break
  }
}
ok('the glide stops at the pan limit instead of sliding into empty canvas', hitLimit && nearFrames === 1, nearFrames)
ok('the view it leaves is the clamped one',
  Math.abs(centreOf(near).x - tight.x1) < 1e-9, centreOf(near).x - tight.x1)
const inside = { x: 0, y: 0, zoom: 1 }
ok('a view inside the limit comes back unchanged (that is how the glide knows it hit)',
  clampBlankView(inside, SIZE, wide) === inside)

/* -------------------------------------------------- the pen's batch path -- */

const sampleOf = (event, point) => [point[0], point[1], Number(event.pressure) || 0.5]
function pen(extra = {}) {
  const draftRef = { current: null }
  const strokesRef = { current: [] }
  const erasing = { current: false }
  const published = []
  const gestures = createInkGestures({
    tool: 'pen',
    strokesRef,
    draftRef,
    erasing,
    saveAnnots: next => { strokesRef.current = next },
    setDraftStroke: draft => published.push(draft),
    hitTest: () => false,
    color: '#111111',
    width: 2,
    smooth: true,
    sample: sampleOf,
    ...extra,
  })
  return { gestures, draftRef, strokesRef, published }
}

const live = pen({ smoothLive: true })
live.gestures.down({ pressure: 0.5 }, [0.1, 0.1])
same('the press publishes its first point at once', live.published[live.published.length - 1].points, [[0.1, 0.1, 0.5]])
const beforeBatch = live.published.length
live.gestures.moveMany([
  { event: { pressure: 0.5 }, point: [0.2, 0.3] },
  { event: { pressure: 0.6 }, point: [0.3, 0.3] },
  // within 0.0025 of the previous sample: dropped, exactly as before
  { event: { pressure: 0.6 }, point: [0.302, 0.3] },
])
same('one frame of samples is one publish, not one per sample', live.published.length, beforeBatch + 1)
same('the raw draft keeps every sample that moved', live.draftRef.current.points.length, 3)
const shown = live.published[live.published.length - 1]
ok('the live draft is smoothed while drawing', shown.points[1][1] !== 0.3, shown.points[1])
const rawSnapshot = JSON.stringify(live.draftRef.current.points)
live.gestures.up()
const committed = live.strokesRef.current[live.strokesRef.current.length - 1]
same('the release commits exactly what the last frame showed', committed.points, shown.points)
ok('the release still runs the smoothing pass',
  committed.points[1][1] === 0.25 && committed.points[1][1] !== JSON.parse(rawSnapshot)[1][1],
  { committed: committed.points[1], raw: JSON.parse(rawSnapshot)[1] })
same('the stored stroke is only the stroke (no live-draft leftovers)',
  Object.keys(committed).sort(), ['color', 'kind', 'points', 'width'])

const plainPen = pen()
plainPen.gestures.down({ pressure: 0.5 }, [0.1, 0.1])
plainPen.gestures.move({ pressure: 0.5 }, [0.2, 0.3])
plainPen.gestures.move({ pressure: 0.5 }, [0.3, 0.3])
ok('a pane that did not ask for it keeps the raw draft (the reader is unchanged)',
  plainPen.published[plainPen.published.length - 1].points[1][1] === 0.3,
  plainPen.published[plainPen.published.length - 1].points[1])
plainPen.gestures.up()
ok('and still commits the smoothed stroke',
  plainPen.strokesRef.current[0].points[1][1] === 0.25, plainPen.strokesRef.current[0].points[1])

// The eraser sweeps with the same batch: every sample of a frame is one commit.
const hit = (entry, point) => entry.points.some(spot => Math.hypot(spot[0] - point[0], spot[1] - point[1]) < 0.05)
const eraserStrokes = { current: [{ kind: 'stroke', points: [[0.1, 0.1]] }, { kind: 'stroke', points: [[0.5, 0.5]] }] }
let commits = 0
const eraser = createInkGestures({
  tool: 'erase',
  strokesRef: eraserStrokes,
  draftRef: { current: null },
  erasing: { current: false },
  saveAnnots: next => {
    commits += 1
    eraserStrokes.current = next
  },
  setDraftStroke: () => {},
  hitTest: hit,
  eraseHit: hit,
  color: '#111111',
  width: 2,
})
eraser.down({ pressure: 0.5 }, [0.1, 0.1])
eraser.moveMany([{ event: {}, point: [0.5, 0.5] }, { event: {}, point: [0.5, 0.5] }])
same('a batched eraser sweep is one commit for the whole frame', commits, 2)
same('the sweep wiped the marks it crossed', eraserStrokes.current.length, 0)

/* ----------------------------------------------------------- the scrollbars -- */

// Two lanes float over the sheet's edges (2026-12-13). The track is the ink's
// box (the origin A4 on an empty sheet), the thumb is the share of it the pane
// shows, and dragging the thumb writes the same `view` a hand pan does.
const TRACK = blankScrollTrack(SIZE)
same('a lane is the pane minus its own insets', [TRACK.x, TRACK.y],
  [SIZE.width - BLANK_SCROLL_LANE.inset - BLANK_SCROLL_LANE.end, SIZE.height - BLANK_SCROLL_LANE.inset * 2])

const emptyBox = blankScrollBox([])
same('an empty sheet scrolls the origin A4', [emptyBox.x, emptyBox.y, emptyBox.w, emptyBox.h], [0, 0, 1, 1])
const inkBox = blankScrollBox([
  { kind: 'image', x: 0.2, y: 0.3, w: 0.25, h: 0.25, src: 'data:,' },
  { kind: 'image', x: 1.2, y: 1.4, w: 0.25, h: 0.25, src: 'data:,' },
])
ok('the lane follows the marks, not the pane',
  inkBox.x === 0.2 && inkBox.y === 0.3
  && Math.abs(inkBox.w - 1.25) < 1e-12 && Math.abs(inkBox.h - 1.35) < 1e-12, inkBox)

/** A view that puts the box's top-left corner on the pane's top-left corner. */
const cornerView = zoom => ({ x: -BASE.u0 * UNIT.width * zoom, y: -BASE.v0 * UNIT.height * zoom, zoom })

const whole = blankScrollBars(emptyBox, SIZE, cornerView(1))
ok('the thumb is the pane\'s share of the content',
  Math.abs(whole.y.length - (SIZE.height / UNIT.height) * TRACK.y) < 1e-9
  && Math.abs(whole.x.length - (SIZE.width / UNIT.width) * TRACK.x) < 1e-9, { x: whole.x.length, y: whole.y.length })
ok('a thumb starts at its lane\'s start when the content does',
  whole.y.position === 0 && whole.y.at === 0 && whole.x.position === 0, { at: whole.y.at, position: whole.y.position })
ok('a content that fits the pane has nothing to drag',
  blankScrollBars(emptyBox, SIZE, cornerView(0.4)).y.travel === 0)

// A canvas far larger than the pane must still leave something to grab.
const spread = [
  { kind: 'image', x: 0, y: 0, w: 0.25, h: 0.25, src: '' },
  { kind: 'image', x: 39, y: 39, w: 0.25, h: 0.25, src: '' },
]
const wideBars = blankScrollBars(blankScrollBox(spread), SIZE, { x: 0, y: 0, zoom: 1 })
ok('a huge canvas leaves the 24px floor instead of a sliver',
  wideBars.y.length === BLANK_SCROLL_MIN_THUMB && wideBars.x.length === BLANK_SCROLL_MIN_THUMB,
  { x: wideBars.x.length, y: wideBars.y.length })
ok('the floored thumb still has room to travel',
  wideBars.y.room === TRACK.y - BLANK_SCROLL_MIN_THUMB && wideBars.y.room > 0, wideBars.y.room)
const tiny = blankScrollBars(emptyBox, { width: 20, height: 20 }, cornerView(4))
ok('a pane shorter than the floor keeps the thumb inside its lane',
  tiny.y.length === tiny.y.track && tiny.y.room === 0, tiny.y)

// The drag: the thumb's room stands for the content's travel.
const lane = whole.y
ok('dragging the thumb across its room scrolls the whole travel',
  Math.abs(blankScrollShift(lane, lane.room) - lane.travel) < 1e-9, blankScrollShift(lane, lane.room))
ok('half the room is half the travel',
  Math.abs(blankScrollShift(lane, lane.room / 2) - lane.travel / 2) < 1e-9)
ok('a lane with no room does not move the sheet',
  blankScrollShift({ room: 0, travel: 10 }, 50) === 0)
ok('a broken drag does not move the sheet',
  blankScrollShift(lane, Number.NaN) === 0 && blankScrollShift(lane, Number.POSITIVE_INFINITY) === 0
  && blankScrollShift(lane, -Number.POSITIVE_INFINITY) === 0)

const startView = cornerView(1)
const toEnd = { x: startView.x, y: startView.y + blankScrollShift(whole.y, whole.y.room), zoom: 1 }
ok('a thumb dragged to the end ends the content at the pane\'s edge',
  Math.abs(blankScrollBars(emptyBox, SIZE, toEnd).y.at - 1) < 1e-9,
  blankScrollBars(emptyBox, SIZE, toEnd).y.at)
ok('a thumb dragged back up returns the view it started from',
  Math.abs(blankScrollShift(whole.y, -whole.y.room) + whole.y.travel) < 1e-9)

// The pan limit still decides how far a drag can go: the lane is a second way
// to pan, so it obeys the same clamp.
const past = { x: startView.x, y: startView.y + blankScrollShift(whole.y, whole.y.room * 8), zoom: 1 }
const bounded = { x0: 0, y0: 0, x1: 1, y1: 1 }
const clamped = clampBlankView(past, SIZE, bounded)
ok('a drag past the lane\'s end is clamped like a pan', centreOf(clamped).y === 1, centreOf(clamped))
ok('the clamp leaves the zoom alone', clamped.zoom === 1)

// A zoom changes the content's length, so the thumb is re-derived with it.
const zoomed = blankScrollBars(emptyBox, SIZE, cornerView(2))
ok('zooming in shortens the thumb', zoomed.y.length < whole.y.length, { before: whole.y.length, after: zoomed.y.length })
ok('...by exactly the new share of the track',
  Math.abs(zoomed.y.length - (SIZE.height / (2 * UNIT.height)) * TRACK.y) < 1e-9, zoomed.y.length)
ok('the thumb of a zoomed-out sheet fills the lane',
  blankScrollBars(emptyBox, SIZE, cornerView(0.4)).y.length === TRACK.y)

/* ------------------------------------------------------------- the wiring -- */

const source = await readFile(new URL('../src/client/features/blanks/blanks.js', import.meta.url), 'utf8')
ok('the move asks the event for its coalesced samples',
  /pointerSamples\(event\)/u.test(source) && /getCoalescedEvents/u.test(source))
ok('the press and the moves publish once per animation frame',
  /queueInk\(\{ kind: 'down', event, point \}\)/u.test(source)
  && /requestAnimationFrame\(flushInk\)/u.test(source))
ok('the release reads the speed of the last moves and glides',
  /panFlickSpeed\(pan\.samples\)/u.test(source) && /startGlide\(speed\)/u.test(source))
ok('every glide frame passes the pan limit and stops there',
  /const clamped = clampView\(wanted\)/u.test(source) && /clamped !== wanted/u.test(source))
ok('a press interrupts the glide',
  /const down = event => \{[\s\S]{0,200}stopGlide\(\)/u.test(source))
ok('the wheel zooms by its delta, anchored at the pointer, eased on a frame',
  /zoomFromWheel\(zoomBase\(\), event\.deltaY, event\.deltaMode\)/u.test(source)
  && /anchorAt\(event\.clientX - rect\.left, event\.clientY - rect\.top\)/u.test(source)
  && /requestAnimationFrame\(zoomFrame\)/u.test(source))
ok('the fixed 1.12 wheel step is gone', !/1\.12/u.test(source))
ok('the −/+ buttons keep their 1.2 step', /zoomBy\(1 \/ 1\.2\)/u.test(source) && /zoomBy\(1\.2\)/u.test(source))

// The scrollbars: the thumb is the only press target, every frame goes through
// the pan limit, and the drag writes the same `view` (one debounced save on
// release, not one per frame).
ok('the thumb takes the press and the lane leaves it to the canvas',
  /onPointerDown: event => beginScrollDrag\(axis, lane, event\)/u.test(source)
  && /md-blank-scroll md-blank-scroll-/u.test(source))
ok('every scrollbar frame passes the pan limit like a pan',
  /const shift = blankScrollShift\(lane, now - startClient\)/u.test(source)
  && /applyView\(clampView\(axis === 'y'/u.test(source))
ok('the release flushes the same debounced save',
  /const onUp = \(\) => \{[\s\S]{0,160}flushView\(\)/u.test(source))
ok('a lane is hidden when that axis cannot scroll',
  /!\s*\(lane\.travel > 0\)\) return null/u.test(source))

// The stylesheet repeats the lane numbers: a drift would walk the thumb off its
// lane without any obvious symptom.
const theme = await readFile(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')
/** One CSS rule body by exact selector, '' when the rule is missing. */
function cssRule(selector) {
  const at = theme.indexOf(`\n${selector} {`)
  if (at < 0) return ''
  const open = theme.indexOf('{', at)
  const close = theme.indexOf('}', open)
  return open < 0 || close < 0 ? '' : theme.slice(open + 1, close)
}
/** One `NNpx` declaration out of a rule body, NaN when absent. */
function cssPx(body, property) {
  const match = new RegExp(`(?:^|;)\\s*${property}:\\s*(-?[\\d.]+)px`, 'u').exec(body)
  return match === null ? Number.NaN : Number(match[1])
}
const laneY = cssRule('.md-blank-scroll-y')
const laneX = cssRule('.md-blank-scroll-x')
same('the vertical lane sits where the math puts it',
  [cssPx(laneY, 'top'), cssPx(laneY, 'right'), cssPx(laneY, 'bottom'), cssPx(laneY, 'width')],
  [BLANK_SCROLL_LANE.inset, BLANK_SCROLL_LANE.inset, BLANK_SCROLL_LANE.inset, BLANK_SCROLL_LANE.width])
same('the bottom lane stops short of the vertical one',
  [cssPx(laneX, 'left'), cssPx(laneX, 'right'), cssPx(laneX, 'bottom'), cssPx(laneX, 'height')],
  [BLANK_SCROLL_LANE.inset, BLANK_SCROLL_LANE.end, BLANK_SCROLL_LANE.inset, BLANK_SCROLL_LANE.width])
ok('a lane is out of the flow and never blocks the pen',
  /position:\s*absolute/u.test(cssRule('.md-blank-scroll')) && /pointer-events:\s*none/u.test(cssRule('.md-blank-scroll')),
  cssRule('.md-blank-scroll'))
const thumbRule = cssRule('.md-blank-scroll-thumb')
ok('only the thumb takes a press', /pointer-events:\s*auto/u.test(thumbRule), thumbRule)
ok('the idle thumb is faint', /opacity:\s*0?\.35/u.test(thumbRule), thumbRule)
const hotRule = theme.split('\n').find(line => line.includes('md-blank-scroll-thumb[data-on="true"]'))
ok('the thumb goes solid under the pointer and while dragged',
  hotRule !== undefined && /opacity:\s*1\s*;/u.test(hotRule), hotRule)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BLANK FEEL FAILED (${failures})`)
  process.exit(1)
}
console.log('blank feel ok')
