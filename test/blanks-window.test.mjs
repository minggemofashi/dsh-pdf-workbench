/**
 * The blank sheet's drawing window follows the view (P0, 2026-12-13).
 *
 *   node test/blanks-window.test.mjs
 *
 * The editor used to size `.md-blank-world` to a fixed 17 x 17 sheets and hand
 * the ink `<svg>` that same `viewBox`, so the root viewport clipped every mark
 * past ~8 sheets: the stroke was stored and exported, the rail still reacted,
 * and the screen did not change (the "toolbar looks dead past page 8" report).
 * The window is now derived from `view` and the pane size on every render.
 *
 * These checks render the real component through `react-dom/server` (the same
 * SKIP rule as the other render tests) and read the world layer and the ink
 * viewBox back, so a fixed-world regression fails here instead of in the app.
 *
 * The scrollbar lanes are read the same way (2026-12-13): their thumbs are
 * written into the markup, so the same render shows whether a thumb is the
 * pane's share of the ink's box, whether a zoom shortens it, and whether an
 * axis with nothing to scroll draws a lane at all.
 */
import { createElement } from 'react'

import { BLANK_SCROLL_LANE, BlankView } from '../src/client/features/blanks/blanks.js'
import { format } from '../src/client/shared/locale.js'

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

/** The A4 reference the editor stores fractions against. */
const UNIT = { width: 794, height: 1123 }

/** The pane size the editor falls back to before it has measured the DOM. */
const PANE = { width: 600, height: 800 }

/** The canvas base the editor measures `view` from, in sheets (see blankWindow). */
const BLANK_BASE_U0 = -8

/** The two lanes' track lengths on that pane, CSS pixels. */
const TRACK = {
  x: PANE.width - BLANK_SCROLL_LANE.inset - BLANK_SCROLL_LANE.end,
  y: PANE.height - BLANK_SCROLL_LANE.inset * 2,
}

let renderToStaticMarkup = null
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the blank-window render checks are skipped')
}

/** One sheet's markup at the given stored view. */
function render(view, elements = []) {
  return renderToStaticMarkup(createElement(BlankView, {
    blank: { id: 'blank-1', title: '', size: UNIT, view, elements },
    bookId: 'book',
    code: 'c01',
    inline: true,
  }))
}

/** The `.md-blank-world` inline style, as a map. */
function worldStyle(html) {
  const match = /<div class="md-blank-world" style="([^"]*)"/u.exec(html)
  /** @type {Record<string, string>} */
  const style = {}
  if (match === null) return style
  for (const part of match[1].split(';')) {
    const at = part.indexOf(':')
    if (at > 0) style[part.slice(0, at)] = part.slice(at + 1)
  }
  return style
}

/** The four numbers of the ink layer's `viewBox`. */
function inkBox(html) {
  const match = /<svg class="md-annot-ink" viewBox="([^"]+)"/u.exec(html)
  return match === null ? null : match[1].split(' ').map(Number)
}

/** The two lanes' thumb styles, keyed by axis; null when that lane is absent. */
function scrollThumbs(html) {
  const found = { x: null, y: null }
  for (const axis of ['x', 'y']) {
    const match = new RegExp(
      `<div class="md-blank-scroll md-blank-scroll-${axis}"[^>]*><span class="md-blank-scroll-thumb" style="([^"]*)"`,
      'u').exec(html)
    if (match !== null) found[axis] = match[1]
  }
  return found
}

/** One `NNpx` declaration out of an inline style string; NaN when absent. */
function styleNumber(style, property) {
  if (style === null) return Number.NaN
  const match = new RegExp(`(?:^|;)\\s*${property}:\\s*(-?[\\d.]+)px`, 'u').exec(style)
  return match === null ? Number.NaN : Number(match[1])
}

if (renderToStaticMarkup !== null) {
  // The view sits 40 sheets from the canvas base (which is sheet -8), so the
  // window opens at sheet 32. The old 17-sheet world ended at sheet 9, so every
  // mark here used to fall outside the clipped root viewport.
  const farView = { x: 40 * UNIT.width, y: 40 * UNIT.height, zoom: 1 }
  const farStart = 32
  const farHtml = render(farView)
  const farStyle = worldStyle(farHtml)
  ok('the world layer is the pane, not a fixed 17 x 17 block',
    farStyle.width === `${PANE.width}px` && farStyle.height === `${PANE.height}px`, farStyle)
  ok('the view moves the window, not a translated world block',
    farStyle.transform === 'scale(1)' && !String(farStyle.transform).includes('translate'), farStyle.transform)
  ok('the world layer is anchored at the pane origin',
    farStyle['transform-origin'] === '0 0' && (farStyle.inset === '0' || farStyle.inset === '0px'),
    { origin: farStyle['transform-origin'], inset: farStyle.inset })

  const farBox = inkBox(farHtml)
  ok('the ink viewBox starts where the view says',
    farBox !== null && Math.abs(farBox[0] - farStart) < 1e-9 && Math.abs(farBox[1] - farStart) < 1e-9, farBox)
  ok('the ink viewBox covers exactly the pane, in sheets',
    farBox !== null
      && Math.abs(farBox[2] * UNIT.width - PANE.width) < 1e-9
      && Math.abs(farBox[3] * UNIT.height - PANE.height) < 1e-9, farBox)
  ok('the old fixed world size is gone',
    !farHtml.includes('13498px') && !farHtml.includes('19091px') && !farHtml.includes('17 17'), farHtml.length)

  const content = [
    { kind: 'image', x: farStart, y: farStart, w: 0.25, h: 0.25, src: 'data:image/png;base64,AA==' },
    { kind: 'text', x: farStart, y: farStart, w: 0.25, h: 0.1, text: 'far', fontSize: 14, color: '#111111' },
  ]
  const contentHtml = render(farView, content)
  ok('an image in the window sits at its stored spot',
    /<div class="md-blank-image" style="left:0px;top:0px;/u.test(contentHtml), contentHtml.length)
  ok('a text note in the window sits at its stored spot',
    /<div class="md-annot-text" style="left:0px;top:0px;/u.test(contentHtml), contentHtml.length)

  // Zooming out must grow the window (in sheets) so the same pane stays
  // covered: a constant viewBox would stretch the ink at a smaller zoom.
  const zoomView = { x: 0, y: 0, zoom: 0.5 }
  const zoomHtml = render(zoomView)
  const zoomStyle = worldStyle(zoomHtml)
  ok('zooming out grows the drawn window to keep the pane covered',
    zoomStyle.width === `${PANE.width / 0.5}px` && zoomStyle.height === `${PANE.height / 0.5}px`
      && zoomStyle.transform === 'scale(0.5)', zoomStyle)
  const zoomBox = inkBox(zoomHtml)
  ok('a view stored by an earlier build still opens on the same canvas point',
    zoomBox !== null && zoomBox[0] === -8 && zoomBox[1] === -8, zoomBox)
  ok('the zoomed window still maps a sheet to the same pixels',
    zoomBox !== null
      && Math.abs(zoomBox[2] * UNIT.width * 0.5 - PANE.width) < 1e-9
      && Math.abs(zoomBox[3] * UNIT.height * 0.5 - PANE.height) < 1e-9, zoomBox)

  // The way back from a pan: an entry centre-left of the zoom percentage.
  const centreLabel = format('canvasCenterHint')
  ok('the rail carries the center-on-content entry',
    farHtml.includes(`title="${centreLabel}"`) && farHtml.includes(`aria-label="${centreLabel}"`), centreLabel)
  ok('the center entry sits left of the zoom percentage',
    farHtml.indexOf(centreLabel) >= 0 && farHtml.indexOf(centreLabel) < farHtml.indexOf('md-blank-zoom'),
    { centre: farHtml.indexOf(centreLabel), percent: farHtml.indexOf('md-blank-zoom') })

  // The scrollbars (2026-12-13): one lane per edge, and the thumb is the pane's
  // share of the ink's box — so a zoom shortens it. A view whose content starts
  // at the pane's corner is the clean reading: the thumb sits at 0 and its
  // length is `pane / content * track`.
  const corner = { x: -BLANK_BASE_U0 * UNIT.width, y: -BLANK_BASE_U0 * UNIT.height, zoom: 1 }
  const cornerThumbs = scrollThumbs(render(corner))
  ok('the sheet carries one scrollbar lane per edge',
    cornerThumbs.x !== null && cornerThumbs.y !== null, cornerThumbs)
  ok('the vertical thumb is the pane\'s share of the A4',
    Math.abs(styleNumber(cornerThumbs.y, 'height') - (PANE.height / UNIT.height) * TRACK.y) < 1e-9,
    cornerThumbs.y)
  ok('the horizontal thumb is the pane\'s share of the A4',
    Math.abs(styleNumber(cornerThumbs.x, 'width') - (PANE.width / UNIT.width) * TRACK.x) < 1e-9,
    cornerThumbs.x)
  ok('a thumb sits at its lane\'s start when the pane is at the content\'s start',
    styleNumber(cornerThumbs.y, 'top') === 0 && styleNumber(cornerThumbs.x, 'left') === 0,
    { top: styleNumber(cornerThumbs.y, 'top'), left: styleNumber(cornerThumbs.x, 'left') })
  ok('the lanes carry no reading for a screen reader',
    (render(corner).match(/md-blank-scroll md-blank-scroll-[xy]" aria-hidden="true"/gu) ?? []).length === 2)

  const zoomThumbs = scrollThumbs(render({ ...corner, zoom: 2 }))
  ok('zooming in shortens the thumb on both lanes',
    styleNumber(zoomThumbs.y, 'height') < styleNumber(cornerThumbs.y, 'height')
      && styleNumber(zoomThumbs.x, 'width') < styleNumber(cornerThumbs.x, 'width'),
    { before: cornerThumbs.y, after: zoomThumbs.y })

  const fitThumbs = scrollThumbs(render({ x: 0, y: 0, zoom: 0.4 }))
  ok('a sheet whose marks fit the pane shows no lane at all',
    fitThumbs.x === null && fitThumbs.y === null, fitThumbs)
  ok('a normal-paper sheet does not mark itself inverted', !farHtml.includes('data-paper'))

  // Paper mode resolves through the same preference the reader uses: `on`
  // inverts the blank's paper on screen and maps its mono ink to light, while
  // the export stays white (blank-export.test.mjs pins the white artifact).
  const realWindow = globalThis.window
  globalThis.window = {
    localStorage: {
      getItem: key => (key === 'pdfdesk:paper-mode' ? 'on' : null),
      setItem: () => {},
      removeItem: () => {},
    },
  }
  try {
    const invertedHtml = render({ x: 0, y: 0, zoom: 0.5 }, [
      { kind: 'text', x: 0, y: 0, w: 0.25, h: 0.1, text: 'dark', fontSize: 14, color: '#1f1f1f' },
      { kind: 'stroke', points: [[0, 0], [0.25, 0.1]], color: '#1f1f1f', width: 2 },
    ])
    ok('the blank body marks itself as inverted paper',
      invertedHtml.includes('data-paper="invert"'), invertedHtml.slice(0, 240))
    ok('dark mono ink turns light on the inverted blank',
      invertedHtml.includes('color:#ffffff') && invertedHtml.includes('stroke="#ffffff"'), invertedHtml.length)
  } finally {
    globalThis.window = realWindow
  }
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BLANK WINDOW FAILED (${failures})`)
  process.exit(1)
}
console.log('blank window ok')
