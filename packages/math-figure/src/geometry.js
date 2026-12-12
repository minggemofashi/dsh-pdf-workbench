/**
 * Plane geometry → SVG.
 *
 * The spec carries coordinates, not drawing commands: the renderer owns scale,
 * centring and label placement. The scale is uniform on both axes so a circle
 * stays a circle; the canvas is filled by the tighter of the two axes.
 *
 * @module math-figure/geometry
 */

import { STYLE, num, pathFrom, svgDocument, textElement } from './svg.js'

/** Inner margin of the canvas, in pixels. */
const PAD = 22

/** Radius of a point dot. */
const DOT = 2.6

/** Radius of an angle arc, in pixels. */
const ANGLE_R = 26

/**
 * Collect every coordinate the drawing depends on.
 * @param {object[]} elements - normalized elements.
 * @returns {Array<[number, number]>} points that must fit.
 */
function pointsOf(elements) {
  /** @type {Array<[number, number]>} */
  const points = []
  const push = point => points.push(point)
  for (const element of elements) {
    if (element.kind === 'point' || element.kind === 'text') push(element.at)
    if (element.kind === 'segment') {
      push(element.from)
      push(element.to)
      if (element.labelAt) push(element.labelAt)
    }
    if (element.kind === 'circle') {
      points.push([element.center[0] - element.r, element.center[1] - element.r])
      points.push([element.center[0] + element.r, element.center[1] + element.r])
    }
    if (element.kind === 'polygon') for (const point of element.points) push(point)
    if (element.kind === 'angle') {
      push(element.vertex)
      push(element.from)
      push(element.to)
    }
  }
  return points
}

/**
 * Bounding box with a little breathing room.
 * @param {Array<[number, number]>} points - data points.
 * @returns {{ x: [number, number], y: [number, number] }} the box.
 */
function boundsOf(points) {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [x, y] of points) {
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  if (!Number.isFinite(minX)) {
    minX = 0
    maxX = 1
    minY = 0
    maxY = 1
  }
  const spanX = maxX - minX
  const spanY = maxY - minY
  // A single point (or a horizontal/vertical drawing) still needs a box.
  const padX = spanX > 1e-9 ? spanX * 0.08 : 0.5
  const padY = spanY > 1e-9 ? spanY * 0.08 : 0.5
  return { x: [minX - padX, maxX + padX], y: [minY - padY, maxY + padY] }
}

/**
 * Normalize an angle to (-π, π].
 * @param {number} angle - radians.
 * @returns {number} the shortest signed angle.
 */
function wrap(angle) {
  let value = angle
  while (value <= -Math.PI) value += Math.PI * 2
  while (value > Math.PI) value -= Math.PI * 2
  return value
}

/**
 * Render one geometry spec.
 * @param {object} spec - normalized spec.
 * @returns {{ width: number, height: number, svg: string }} the drawing.
 */
export function renderGeometry(spec) {
  const width = spec.width
  const height = spec.height
  const bounds = spec.domain === null || spec.domain === undefined ? boundsOf(pointsOf(spec.elements)) : spec.domain
  const spanX = bounds.x[1] - bounds.x[0]
  const spanY = bounds.y[1] - bounds.y[0]
  const availableW = width - PAD * 2
  const availableH = height - PAD * 2
  const scale = Math.min(availableW / spanX, availableH / spanY)
  const offsetX = PAD + (availableW - spanX * scale) / 2 - bounds.x[0] * scale
  const offsetY = PAD + (availableH - spanY * scale) / 2 + bounds.y[1] * scale
  /**
   * Data coordinates → screen pixels.
   * @param {[number, number]} point - data point.
   * @returns {[number, number]} screen point.
   */
  const map = point => [offsetX + point[0] * scale, offsetY - point[1] * scale]

  const body = []
  const polygons = spec.elements.filter(element => element.kind === 'polygon')
  const curves = spec.elements.filter(element => element.kind === 'circle')
  const lines = spec.elements.filter(element => element.kind === 'segment')
  const angles = spec.elements.filter(element => element.kind === 'angle')
  const dots = spec.elements.filter(element => element.kind === 'point')
  const texts = spec.elements.filter(element => element.kind === 'text')

  for (const polygon of polygons) {
    body.push(pathFrom(polygon.points.map(map), {
      close: true,
      fill: polygon.fill,
      dashed: polygon.style === 'dashed',
    }))
  }
  for (const circle of curves) {
    const [cx, cy] = map(circle.center)
    body.push(
      `<circle cx="${num(cx)}" cy="${num(cy)}" r="${num(circle.r * scale)}" fill="none"` +
      ` stroke="${STYLE.ink}" stroke-width="1.2"${circle.style === 'dashed' ? ' stroke-dasharray="6 4"' : ''}/>`
    )
    if (circle.label !== '') {
      const offset = circle.labelOffset ?? [DOT + 4, -DOT - 4]
      body.push(textElement({ x: cx + offset[0], y: cy + offset[1], text: circle.label }))
    }
  }
  for (const segment of lines) {
    const [x1, y1] = map(segment.from)
    const [x2, y2] = map(segment.to)
    body.push(
      `<line x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}"` +
      ` stroke="${STYLE.ink}" stroke-width="1.2"${segment.style === 'dashed' ? ' stroke-dasharray="6 4"' : ''}/>`
    )
    if (segment.label !== '') {
      const [lx, ly] = segment.labelAt === undefined
        ? [(x1 + x2) / 2, (y1 + y2) / 2]
        : map(segment.labelAt)
      body.push(textElement({ x: lx + 5, y: ly - 5, text: segment.label, color: STYLE.accent }))
    }
  }
  for (const angle of angles) {
    const [vx, vy] = map(angle.vertex)
    const [fx, fy] = map(angle.from)
    const [tx, ty] = map(angle.to)
    const a1 = Math.atan2(fy - vy, fx - vx)
    const a2 = Math.atan2(ty - vy, tx - vx)
    const delta = wrap(a2 - a1)
    if (angle.right) {
      const u1 = [Math.cos(a1), Math.sin(a1)]
      const u2 = [Math.cos(a2), Math.sin(a2)]
      const size = 12
      /** @type {[number, number]} */
      const p1 = [vx + u1[0] * size, vy + u1[1] * size]
      /** @type {[number, number]} */
      const p2 = [vx + u2[0] * size, vy + u2[1] * size]
      /** @type {[number, number]} */
      const corner = [p1[0] + u2[0] * size, p1[1] + u2[1] * size]
      body.push(pathFrom([p1, corner, p2], { stroke: STYLE.guide, width: 1 }))
    } else {
      const x1 = vx + Math.cos(a1) * ANGLE_R
      const y1 = vy + Math.sin(a1) * ANGLE_R
      const x2 = vx + Math.cos(a1 + delta) * ANGLE_R
      const y2 = vy + Math.sin(a1 + delta) * ANGLE_R
      body.push(
        `<path d="M ${num(x1)} ${num(y1)} A ${num(ANGLE_R)} ${num(ANGLE_R)} 0 0 ${delta > 0 ? 1 : 0} ${num(x2)} ${num(y2)}"` +
        ` fill="none" stroke="${STYLE.guide}" stroke-width="1"/>`
      )
    }
    if (angle.label !== '') {
      const bisector = a1 + delta / 2
      const radius = ANGLE_R + 14
      body.push(textElement({
        x: vx + Math.cos(bisector) * radius - 5,
        y: vy + Math.sin(bisector) * radius + 5,
        text: angle.label,
        color: STYLE.accent,
      }))
    }
  }
  for (const point of dots) {
    const [px, py] = map(point.at)
    body.push(`<circle cx="${num(px)}" cy="${num(py)}" r="${DOT}" fill="${STYLE.ink}"/>`)
    if (point.label !== '') {
      const offset = point.labelOffset ?? [DOT + 4, -DOT - 6]
      body.push(textElement({ x: px + offset[0], y: py + offset[1], text: point.label }))
    }
  }
  for (const text of texts) {
    const [px, py] = map(text.at)
    body.push(textElement({ x: px, y: py, text: text.text, size: text.size ?? 13 }))
  }

  return { width, height, svg: svgDocument({ width, height, body: body.join('') }) }
}
