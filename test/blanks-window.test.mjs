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
 */
import { createElement } from 'react'

import { BlankView } from '../src/client/features/blanks/blanks.js'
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
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BLANK WINDOW FAILED (${failures})`)
  process.exit(1)
}
console.log('blank window ok')
