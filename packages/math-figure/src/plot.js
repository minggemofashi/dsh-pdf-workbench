/**
 * Function plots → SVG.
 *
 * The spec is a list of expressions over one x-range; this module samples them
 * safely (no eval, see expr.js), clips each curve to the visible box, and breaks
 * the line where the function is undefined or jumps (tan, 1/x, log of a negative
 * number). Axes, ticks and labels are drawn with the same plain-SVG primitives as
 * the other figure types, so a plot rasterizes through Typst exactly like them.
 *
 * @module math-figure/plot
 */

import { compileExpression } from './expr.js'
import { FONT, STYLE, escapeXml, num, svgDocument } from './svg.js'

/** Plot box margins: room for tick labels and the axis names. */
const INSET = { left: 48, right: 18, top: 18, bottom: 34 }

/** Extra bottom room when a legend row is drawn under the x axis. */
const LEGEND_HEIGHT = 22

/** Stroke colours cycled per curve. */
const COLORS = [STYLE.ink, STYLE.accent, '#3d6fb4', '#2f8f5b']

/** Values beyond this are treated as an asymptote, not data. */
const RUNAWAY = 1e4

/**
 * One "nice" tick step (1/2/5 × 10ⁿ) for a span.
 * @param {number} span - data span.
 * @param {number} target - desired tick count.
 * @returns {number} step.
 */
function niceStep(span, target) {
  const raw = span / Math.max(1, target)
  if (!(raw > 0)) return 1
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const normalised = raw / magnitude
  const step = normalised <= 1.5 ? 1 : normalised <= 3 ? 2 : normalised <= 7 ? 5 : 10
  return step * magnitude
}

/**
 * @param {number} value - tick value.
 * @returns {string} compact label.
 */
function tickLabel(value) {
  const rounded = Math.abs(value) < 1e-9 ? 0 : Number(value.toPrecision(6))
  if (Math.abs(rounded) >= 1e5 || (Math.abs(rounded) < 1e-3 && rounded !== 0)) {
    return rounded.toExponential(1).replace(/\.0e/u, 'e')
  }
  return String(Number(rounded.toFixed(6)))
}

/**
 * Sample one compiled expression across [x0, x1].
 * @param {(x: number) => number} evaluate - compiled function.
 * @param {[number, number]} range - x range.
 * @param {number} count - samples (inclusive endpoints).
 * @returns {Array<{ x: number, y: number }>} points; y may be NaN.
 */
function sample(evaluate, range, count) {
  const points = []
  for (let index = 0; index <= count; index += 1) {
    const x = range[0] + ((range[1] - range[0]) * index) / count
    let y
    try {
      y = evaluate(x)
    } catch {
      y = Number.NaN
    }
    points.push({ x, y: Number.isFinite(y) ? y : Number.NaN })
  }
  return points
}

/**
 * Split sampled points into drawable polylines: undefined values and jumps break
 * the line, and crossings of the top/bottom edge are interpolated so a curve
 * leaving the box ends exactly on it.
 * @param {Array<{ x: number, y: number }>} points - samples.
 * @param {[number, number]} yRange - visible y range.
 * @returns {Array<Array<{ x: number, y: number }>>} segments.
 */
function segments(points, yRange) {
  const jump = Math.max(1e-6, (yRange[1] - yRange[0]) * 0.5)
  const inside = point => point.y >= yRange[0] && point.y <= yRange[1]
  const result = []
  let current = []
  let previous = null
  const flush = () => {
    if (current.length > 1) result.push(current)
    current = []
  }
  for (const point of points) {
    if (!Number.isFinite(point.y) || Math.abs(point.y) > RUNAWAY) {
      flush()
      previous = null
      continue
    }
    if (previous !== null && Math.abs(point.y - previous.y) > jump) {
      flush()
      previous = null
    }
    if (inside(point)) {
      current.push(point)
      previous = point
      continue
    }
    if (previous !== null) {
      const boundary = point.y > yRange[1] ? yRange[1] : yRange[0]
      const delta = point.y - previous.y
      if (delta !== 0) {
        const t = (boundary - previous.y) / delta
        if (t >= 0 && t <= 1) {
          current.push({ x: previous.x + (point.x - previous.x) * t, y: boundary })
        }
      }
    }
    flush()
    previous = null
  }
  flush()
  return result
}

/**
 * Pick a readable span from sample values: the 2–98% window plus 8% padding.
 * @param {number[]} values - finite samples.
 * @returns {[number, number]} range.
 */
function autoSpan(values) {
  if (values.length === 0) return [0, 1]
  values.sort((a, b) => a - b)
  const low = values[Math.floor(values.length * 0.02)]
  const high = values[Math.floor(values.length * 0.98)]
  const span = high - low
  if (!(span > 1e-9)) return [low - 1, high + 1]
  return [low - span * 0.08, high + span * 0.08]
}

/**
 * Pick a readable y range when the spec does not give one.
 * @param {Array<Array<{ x: number, y: number }>>} sampled - per-curve samples.
 * @returns {[number, number]} range.
 */
function autoRange(sampled) {
  const values = []
  for (const points of sampled) {
    for (const point of points) {
      if (Number.isFinite(point.y) && Math.abs(point.y) <= RUNAWAY) values.push(point.y)
    }
  }
  return autoSpan(values)
}

/**
 * The drawing box every curve figure shares.
 * @param {object} spec - normalized spec.
 * @param {number} legendCount - legend entries under the x axis.
 * @returns {{ left: number, top: number, plotWidth: number, plotHeight: number }} box.
 */
function boxOf(spec, legendCount) {
  const left = INSET.left
  const top = INSET.top
  const bottom = INSET.bottom + (legendCount === 0 ? 0 : LEGEND_HEIGHT)
  return { left, top, plotWidth: spec.width - INSET.left - INSET.right, plotHeight: spec.height - top - bottom }
}

/**
 * White box, grid, zero axes and tick labels; curves are drawn on top.
 * @param {{ grid: boolean, xRange: number[], yRange: number[], toX: Function, toY: Function,
 *   left: number, top: number, plotWidth: number, plotHeight: number }} box - drawing box.
 * @returns {string[]} SVG fragments in drawing order.
 */
function framePrefix({ grid, xRange, yRange, toX, toY, left, top, plotWidth, plotHeight }) {
  const body = []
  body.push(
    `<rect x="${num(left)}" y="${num(top)}" width="${num(plotWidth)}" height="${num(plotHeight)}"` +
    ' fill="#ffffff" stroke="none"/>'
  )

  // Grid + ticks on both axes; ticks sit on the frame, labels in the margins.
  const xStep = niceStep(xRange[1] - xRange[0], 6)
  const yStep = niceStep(yRange[1] - yRange[0], 5)
  const gridLines = []
  const labels = []
  const labelSize = 11
  for (let value = Math.ceil(xRange[0] / xStep) * xStep; value <= xRange[1] + 1e-9; value += xStep) {
    const x = toX(value)
    if (grid) {
      gridLines.push(`<line x1="${num(x)}" y1="${num(top)}" x2="${num(x)}" y2="${num(top + plotHeight)}" stroke="#eef1f6" stroke-width="1"/>`)
    }
    labels.push(
      `<text x="${num(x)}" y="${num(top + plotHeight + 16)}" font-family="${FONT}" font-size="${labelSize}"` +
      ` text-anchor="middle" fill="#6b7280">${escapeXml(tickLabel(value))}</text>`
    )
  }
  for (let value = Math.ceil(yRange[0] / yStep) * yStep; value <= yRange[1] + 1e-9; value += yStep) {
    const y = toY(value)
    if (grid) {
      gridLines.push(`<line x1="${num(left)}" y1="${num(y)}" x2="${num(left + plotWidth)}" y2="${num(y)}" stroke="#eef1f6" stroke-width="1"/>`)
    }
    labels.push(
      `<text x="${num(left - 8)}" y="${num(y + 4)}" font-family="${FONT}" font-size="${labelSize}"` +
      ` text-anchor="end" fill="#6b7280">${escapeXml(tickLabel(value))}</text>`
    )
  }
  body.push(...gridLines)

  // Zero axes, when they are inside the box.
  if (xRange[0] < 0 && xRange[1] > 0) {
    const x = toX(0)
    body.push(`<line x1="${num(x)}" y1="${num(top)}" x2="${num(x)}" y2="${num(top + plotHeight)}" stroke="${STYLE.guide}" stroke-width="1.2"/>`)
  }
  if (yRange[0] < 0 && yRange[1] > 0) {
    const y = toY(0)
    body.push(`<line x1="${num(left)}" y1="${num(y)}" x2="${num(left + plotWidth)}" y2="${num(y)}" stroke="${STYLE.guide}" stroke-width="1.2"/>`)
  }
  body.push(...labels)
  return body
}

/**
 * One legend row under the x axis, so it never covers a curve.
 * @param {{ items: Array<{ item: object, index: number }>, left: number, top: number,
 *   plotWidth: number, plotHeight: number }} input - labelled curves and the box.
 * @returns {string[]} SVG fragments.
 */
function legendBody({ items, left, top, plotWidth, plotHeight }) {
  const body = []
  if (items.length === 0) return body
  const row = items.map(entry => ({
    item: entry.item,
    color: entry.item.color ?? COLORS[entry.index % COLORS.length],
    width: entry.item.label.length * 6.4 + 22,
  }))
  const total = row.reduce((sum, entry) => sum + entry.width, 0)
  let cursor = left + Math.max(0, (plotWidth - total) / 2)
  const y = top + plotHeight + 46
  for (const entry of row) {
    body.push(`<line x1="${num(cursor)}" y1="${num(y - 4)}" x2="${num(cursor + 12)}" y2="${num(y - 4)}" stroke="${entry.color}" stroke-width="1.6"/>`)
    body.push(
      `<text x="${num(cursor + 17)}" y="${num(y)}" font-family="${FONT}" font-size="12"` +
      ` fill="${entry.color}" font-style="italic">${escapeXml(entry.item.label)}</text>`
    )
    cursor += entry.width
  }
  return body
}

/**
 * The italic `x` and `y` names at the frame edges.
 * @param {{ left: number, top: number, plotWidth: number, plotHeight: number }} box - drawing box.
 * @returns {string[]} SVG fragments.
 */
function axisNames({ left, top, plotWidth, plotHeight }) {
  return [
    `<text x="${num(left + plotWidth - 4)}" y="${num(top + plotHeight + 30)}" font-family="${FONT}" font-size="13" text-anchor="end" fill="#374151" font-style="italic">x</text>`,
    `<text x="${num(left - 8)}" y="${num(top - 4)}" font-family="${FONT}" font-size="13" text-anchor="end" fill="#374151" font-style="italic">y</text>`,
  ]
}

/**
 * Liang–Barsky: the visible part of one segment inside the box, or null.
 * @param {{ x: number, y: number }} a - start.
 * @param {{ x: number, y: number }} b - end.
 * @param {number[]} xRange - visible x range.
 * @param {number[]} yRange - visible y range.
 * @returns {[{ x: number, y: number }, { x: number, y: number }] | null} clipped pair.
 */
function clipSegment(a, b, xRange, yRange) {
  let t0 = 0
  let t1 = 1
  const dx = b.x - a.x
  const dy = b.y - a.y
  const edges = [
    [-dx, a.x - xRange[0]],
    [dx, xRange[1] - a.x],
    [-dy, a.y - yRange[0]],
    [dy, yRange[1] - a.y],
  ]
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null
      continue
    }
    const r = q / p
    if (p < 0) {
      if (r > t1) return null
      if (r > t0) t0 = r
    } else {
      if (r < t0) return null
      if (r < t1) t1 = r
    }
  }
  return [
    { x: a.x + t0 * dx, y: a.y + t0 * dy },
    { x: a.x + t1 * dx, y: a.y + t1 * dy },
  ]
}

/**
 * Split parametric samples into polylines clipped to the box. Unlike `plot`, the
 * parameter is not an axis: the curve may leave the window on any side.
 * @param {Array<{ x: number, y: number }>} points - samples.
 * @param {number[]} xRange - visible x range.
 * @param {number[]} yRange - visible y range.
 * @returns {Array<Array<{ x: number, y: number }>>} drawable polylines.
 */
function clipPolyline(points, xRange, yRange) {
  const result = []
  let current = []
  const flush = () => {
    if (current.length > 1) result.push(current)
    current = []
  }
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]
    const b = points[index]
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
      flush()
      continue
    }
    const clipped = clipSegment(a, b, xRange, yRange)
    if (clipped === null) {
      flush()
      continue
    }
    if (current.length === 0) {
      current.push(clipped[0])
    } else {
      const last = current[current.length - 1]
      if (Math.abs(last.x - clipped[0].x) > 1e-9 || Math.abs(last.y - clipped[0].y) > 1e-9) {
        flush()
        current.push(clipped[0])
      }
    }
    current.push(clipped[1])
  }
  flush()
  return result
}

/**
 * Sample `r = f(t)` and turn each value into a point.
 * @param {(t: number) => number} evaluate - compiled radius.
 * @param {number[]} range - θ range.
 * @param {number} count - samples.
 * @returns {Array<{ x: number, y: number }>} points (may be NaN).
 */
function samplePolar(evaluate, range, count) {
  const points = []
  for (let index = 0; index <= count; index += 1) {
    const t = range[0] + ((range[1] - range[0]) * index) / count
    let r
    try {
      r = evaluate(t)
    } catch {
      r = Number.NaN
    }
    const usable = Number.isFinite(r) && Math.abs(r) <= RUNAWAY
    points.push({ x: usable ? r * Math.cos(t) : Number.NaN, y: usable ? r * Math.sin(t) : Number.NaN })
  }
  return points
}

/**
 * Sample `(x(t), y(t))`.
 * @param {(t: number) => number} evaluateX - compiled x(t).
 * @param {(t: number) => number} evaluateY - compiled y(t).
 * @param {number[]} range - t range.
 * @param {number} count - samples.
 * @returns {Array<{ x: number, y: number }>} points (may be NaN).
 */
function sampleParametric(evaluateX, evaluateY, range, count) {
  const points = []
  for (let index = 0; index <= count; index += 1) {
    const t = range[0] + ((range[1] - range[0]) * index) / count
    let x
    let y
    try {
      x = evaluateX(t)
      y = evaluateY(t)
    } catch {
      x = Number.NaN
      y = Number.NaN
    }
    const usable = Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= RUNAWAY && Math.abs(y) <= RUNAWAY
    points.push({ x: usable ? x : Number.NaN, y: usable ? y : Number.NaN })
  }
  return points
}

/**
 * Expand two ranges so one data unit is the same length on both axes: a circle
 * must look like a circle. Only applied when both ranges were auto-detected.
 * @param {number[]} xRange - x range.
 * @param {number[]} yRange - y range.
 * @param {number} plotWidth - pixels.
 * @param {number} plotHeight - pixels.
 * @returns {[number[], number[]]} the adjusted ranges.
 */
function equalize(xRange, yRange, plotWidth, plotHeight) {
  const xSpan = xRange[1] - xRange[0]
  const ySpan = yRange[1] - yRange[0]
  if (!(xSpan > 0) || !(ySpan > 0) || !(plotWidth > 0) || !(plotHeight > 0)) return [xRange, yRange]
  const target = plotWidth / plotHeight
  if (xSpan / ySpan < target) {
    const extra = (ySpan * target - xSpan) / 2
    return [[xRange[0] - extra, xRange[1] + extra], yRange]
  }
  const extra = (xSpan / target - ySpan) / 2
  return [xRange, [yRange[0] - extra, yRange[1] + extra]]
}

/**
 * Ranges for a polar or parametric figure: the spec's own, or a fitted window.
 * @param {Array<Array<{ x: number, y: number }>>} sampled - per-curve points.
 * @param {number[] | null} xSpec - explicit x range.
 * @param {number[] | null} ySpec - explicit y range.
 * @param {number} plotWidth - pixels.
 * @param {number} plotHeight - pixels.
 * @returns {{ xRange: number[], yRange: number[] }} ranges.
 */
function curveRanges(sampled, xSpec, ySpec, plotWidth, plotHeight) {
  const xs = []
  const ys = []
  for (const points of sampled) {
    for (const point of points) {
      if (Number.isFinite(point.x) && Math.abs(point.x) <= RUNAWAY) xs.push(point.x)
      if (Number.isFinite(point.y) && Math.abs(point.y) <= RUNAWAY) ys.push(point.y)
    }
  }
  let xRange = xSpec ?? autoSpan(xs)
  let yRange = ySpec ?? autoSpan(ys)
  if (xSpec === null && ySpec === null) [xRange, yRange] = equalize(xRange, yRange, plotWidth, plotHeight)
  return { xRange, yRange }
}

/**
 * Render one plot spec.
 * @param {object} spec - normalized spec.
 * @returns {{ width: number, height: number, svg: string }} the drawing.
 */
export function renderPlot(spec) {
  const width = spec.width
  const height = spec.height
  const compiled = spec.functions.map(item => ({
    ...item,
    evaluate: compileExpression(item.expr).evaluate,
  }))
  // Legend entries keep their curve index: the object identity changes here, so
  // indexOf would find nothing and the first swatch would lose its colour.
  const legendItems = compiled
    .map((item, index) => ({ item, index }))
    .filter(entry => entry.item.label !== '')
  const { left, top, plotWidth, plotHeight } = boxOf(spec, legendItems.length)
  const sampled = compiled.map(item => sample(item.evaluate, spec.x, spec.samples))
  const yRange = spec.y === null || spec.y === undefined ? autoRange(sampled) : spec.y
  const xRange = spec.x

  const toX = x => left + ((x - xRange[0]) / (xRange[1] - xRange[0])) * plotWidth
  const toY = y => top + plotHeight - ((y - yRange[0]) / (yRange[1] - yRange[0])) * plotHeight

  const body = framePrefix({ grid: spec.grid, xRange, yRange, toX, toY, left, top, plotWidth, plotHeight })

  // Curves.
  compiled.forEach((item, index) => {
    const color = item.color ?? COLORS[index % COLORS.length]
    const dash = item.style === 'dashed' ? ' stroke-dasharray="6 4"' : ''
    for (const segment of segments(sampled[index], yRange)) {
      const path = segment
        .map((point, at) => `${at === 0 ? 'M' : 'L'} ${num(toX(point.x))} ${num(toY(point.y))}`)
        .join(' ')
      body.push(`<path d="${path}" fill="none" stroke="${color}" stroke-width="1.6"${dash} stroke-linejoin="round"/>`)
    }
  })

  body.push(...legendBody({ items: legendItems, left, top, plotWidth, plotHeight }))
  body.push(...axisNames({ left, top, plotWidth, plotHeight }))

  return { width, height, svg: svgDocument({ width, height, body: body.join('') }) }
}

/**
 * Render one polar spec: `r = f(t)` over `spec.theta`, drawn as (r·cos t, r·sin t).
 * @param {object} spec - normalized spec.
 * @returns {{ width: number, height: number, svg: string }} the drawing.
 */
export function renderPolar(spec) {
  const width = spec.width
  const height = spec.height
  const compiled = spec.functions.map(item => ({
    ...item,
    evaluate: compileExpression(item.expr, ['t', 'theta']).evaluate,
  }))
  const legendItems = compiled
    .map((item, index) => ({ item, index }))
    .filter(entry => entry.item.label !== '')
  const { left, top, plotWidth, plotHeight } = boxOf(spec, legendItems.length)
  const sampled = compiled.map(item => samplePolar(item.evaluate, spec.theta, spec.samples))
  const { xRange, yRange } = curveRanges(sampled, spec.x, spec.y, plotWidth, plotHeight)

  const toX = x => left + ((x - xRange[0]) / (xRange[1] - xRange[0])) * plotWidth
  const toY = y => top + plotHeight - ((y - yRange[0]) / (yRange[1] - yRange[0])) * plotHeight

  const body = framePrefix({ grid: spec.grid, xRange, yRange, toX, toY, left, top, plotWidth, plotHeight })

  compiled.forEach((item, index) => {
    const color = item.color ?? COLORS[index % COLORS.length]
    const dash = item.style === 'dashed' ? ' stroke-dasharray="6 4"' : ''
    for (const segment of clipPolyline(sampled[index], xRange, yRange)) {
      const path = segment
        .map((point, at) => `${at === 0 ? 'M' : 'L'} ${num(toX(point.x))} ${num(toY(point.y))}`)
        .join(' ')
      body.push(`<path d="${path}" fill="none" stroke="${color}" stroke-width="1.6"${dash} stroke-linejoin="round"/>`)
    }
  })

  body.push(...legendBody({ items: legendItems, left, top, plotWidth, plotHeight }))
  body.push(...axisNames({ left, top, plotWidth, plotHeight }))

  return { width, height, svg: svgDocument({ width, height, body: body.join('') }) }
}

/**
 * Render one parametric spec: `(x(t), y(t))` over `spec.t`.
 * @param {object} spec - normalized spec.
 * @returns {{ width: number, height: number, svg: string }} the drawing.
 */
export function renderParametric(spec) {
  const width = spec.width
  const height = spec.height
  const compiled = spec.functions.map(item => ({
    ...item,
    evaluateX: compileExpression(item.x, ['t']).evaluate,
    evaluateY: compileExpression(item.y, ['t']).evaluate,
  }))
  const legendItems = compiled
    .map((item, index) => ({ item, index }))
    .filter(entry => entry.item.label !== '')
  const { left, top, plotWidth, plotHeight } = boxOf(spec, legendItems.length)
  const sampled = compiled.map(item => sampleParametric(item.evaluateX, item.evaluateY, spec.t, spec.samples))
  const { xRange, yRange } = curveRanges(sampled, spec.x, spec.y, plotWidth, plotHeight)

  const toX = x => left + ((x - xRange[0]) / (xRange[1] - xRange[0])) * plotWidth
  const toY = y => top + plotHeight - ((y - yRange[0]) / (yRange[1] - yRange[0])) * plotHeight

  const body = framePrefix({ grid: spec.grid, xRange, yRange, toX, toY, left, top, plotWidth, plotHeight })

  compiled.forEach((item, index) => {
    const color = item.color ?? COLORS[index % COLORS.length]
    const dash = item.style === 'dashed' ? ' stroke-dasharray="6 4"' : ''
    for (const segment of clipPolyline(sampled[index], xRange, yRange)) {
      const path = segment
        .map((point, at) => `${at === 0 ? 'M' : 'L'} ${num(toX(point.x))} ${num(toY(point.y))}`)
        .join(' ')
      body.push(`<path d="${path}" fill="none" stroke="${color}" stroke-width="1.6"${dash} stroke-linejoin="round"/>`)
    }
  })

  body.push(...legendBody({ items: legendItems, left, top, plotWidth, plotHeight }))
  body.push(...axisNames({ left, top, plotWidth, plotHeight }))

  return { width, height, svg: svgDocument({ width, height, body: body.join('') }) }
}
