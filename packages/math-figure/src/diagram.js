/**
 * Commutative diagrams → SVG.
 *
 * Nodes sit on an integer grid (`at: [column, row]`, row 0 at the top, like a
 * matrix). The renderer owns spacing, box sizing and arrow trimming; the model
 * only says what points where. Arrows may bend left or right so two parallel
 * maps between the same pair stay readable.
 *
 * @module math-figure/diagram
 */

import { STYLE, num, svgDocument, textElement } from './svg.js'

/** Outer margins: room for the outermost labels. */
const PAD_X = 52
const PAD_Y = 40

/** Node label size, in pixels. */
const NODE_SIZE = 16

/** Arrow label size, in pixels. */
const LABEL_SIZE = 13

/** Arrow head length and half-width. */
const HEAD_LENGTH = 10
const HEAD_WIDTH = 4.6

/** How far a bent arrow bows out, in pixels. */
const BEND = 42

/**
 * Approximate text width, wide enough for spacing decisions.
 * @param {string} text - the label.
 * @param {number} size - font size.
 * @returns {number} width in pixels.
 */
function textWidth(text, size) {
  let width = 0
  for (const character of text) width += /[\u2e80-\u9fff\uf900-\ufaff]/u.test(character) ? 1 : 0.56
  return Math.max(size, width * size)
}

/**
 * Half size of a node's keep-out ellipse along one direction.
 * @param {{ label: string, shape: string }} node - the node.
 * @param {[number, number]} direction - unit direction.
 * @returns {number} distance from centre to the node edge.
 */
function halfExtent(node, direction) {
  const rx = node.shape === 'box' ? textWidth(node.label, NODE_SIZE) / 2 + 11 : textWidth(node.label, NODE_SIZE) / 2 + 3
  const ry = node.shape === 'box' ? 15 : 10
  const term = (direction[0] / rx) ** 2 + (direction[1] / ry) ** 2
  return term === 0 ? Math.min(rx, ry) : 1 / Math.sqrt(term)
}

/**
 * @param {readonly number[]} from - start point.
 * @param {readonly number[]} to - end point.
 * @returns {[number, number]} unit vector.
 */
function unit(from, to) {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const length = Math.hypot(dx, dy) || 1
  return [dx / length, dy / length]
}

/**
 * Filled arrow head at `tip`, pointing along `direction`.
 * @param {readonly number[]} tip - the tip point.
 * @param {readonly number[]} direction - unit direction of travel.
 * @returns {string} SVG markup.
 */
function head(tip, direction) {
  const [dx, dy] = direction
  const px = -dy
  const py = dx
  const base = [tip[0] - dx * HEAD_LENGTH, tip[1] - dy * HEAD_LENGTH]
  const left = [base[0] + px * HEAD_WIDTH, base[1] + py * HEAD_WIDTH]
  const right = [base[0] - px * HEAD_WIDTH, base[1] - py * HEAD_WIDTH]
  return `<polygon points="${num(tip[0])},${num(tip[1])} ${num(left[0])},${num(left[1])} ${num(right[0])},${num(right[1])}" fill="${STYLE.ink}"/>`
}

/**
 * Render one diagram spec.
 * @param {object} spec - normalized spec.
 * @returns {{ width: number, height: number, svg: string }} the drawing.
 */
export function renderDiagram(spec) {
  const width = spec.width
  const height = spec.height
  const columns = spec.nodes.map(node => node.at[0])
  const rows = spec.nodes.map(node => node.at[1])
  const minColumn = Math.min(...columns)
  const maxColumn = Math.max(...columns)
  const minRow = Math.min(...rows)
  const maxRow = Math.max(...rows)
  const spanColumn = maxColumn - minColumn
  const spanRow = maxRow - minRow
  const centerX = (minColumn + maxColumn) / 2
  const centerY = (minRow + maxRow) / 2

  /**
   * Grid cell → screen point.
   * @param {{ at: [number, number] }} node - normalized node.
   * @returns {[number, number]} screen point.
   */
  const place = node => [
    spanColumn === 0
      ? width / 2 + (node.at[0] - centerX) * 60
      : PAD_X + ((node.at[0] - minColumn) / spanColumn) * (width - PAD_X * 2),
    spanRow === 0
      ? height / 2 + (node.at[1] - centerY) * 60
      : PAD_Y + ((node.at[1] - minRow) / spanRow) * (height - PAD_Y * 2),
  ]

  const spots = new Map()
  for (const node of spec.nodes) spots.set(node.id, { node, at: place(node) })

  const body = []

  for (const arrow of spec.arrows) {
    const from = spots.get(arrow.from)
    const to = spots.get(arrow.to)
    const direction = unit(from.at, to.at)
    const gapFrom = halfExtent(from.node, direction)
    const gapTo = halfExtent(to.node, direction)
    let start = [from.at[0] + direction[0] * gapFrom, from.at[1] + direction[1] * gapFrom]
    let end = [to.at[0] - direction[0] * gapTo, to.at[1] - direction[1] * gapTo]
    let path = ''
    let mid = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2]
    let labelNormal = [-direction[1], direction[0]]

    if (arrow.bend !== 'none') {
      const sign = arrow.bend === 'left' ? -1 : 1
      const control = [
        mid[0] + -direction[1] * BEND * sign,
        mid[1] + direction[0] * BEND * sign,
      ]
      const startDirection = unit(from.at, control)
      const endDirection = unit(control, to.at)
      start = [from.at[0] + startDirection[0] * gapFrom, from.at[1] + startDirection[1] * gapFrom]
      end = [to.at[0] - endDirection[0] * gapTo, to.at[1] - endDirection[1] * gapTo]
      path = `M ${num(start[0])} ${num(start[1])} Q ${num(control[0])} ${num(control[1])} ${num(end[0])} ${num(end[1])}`
      mid = [
        0.25 * start[0] + 0.5 * control[0] + 0.25 * end[0],
        0.25 * start[1] + 0.5 * control[1] + 0.25 * end[1],
      ]
      labelNormal = [-endDirection[1], endDirection[0]]
      const dash = arrow.style === 'dashed' ? ' stroke-dasharray="6 4"' : ''
      body.push(`<path d="${path}" fill="none" stroke="${STYLE.ink}" stroke-width="1.2"${dash}/>`)
      body.push(head(end, endDirection))
      if (arrow.style === 'twohead') body.push(head(start, [-startDirection[0], -startDirection[1]]))
      if (arrow.style === 'hook') {
        const px = -startDirection[1]
        const py = startDirection[0]
        body.push(
          `<path d="M ${num(start[0] - startDirection[0] * 6)} ${num(start[1] - startDirection[1] * 6)}` +
          ` L ${num(start[0] + px * 6)} ${num(start[1] + py * 6)}" fill="none" stroke="${STYLE.ink}" stroke-width="1.2"/>`
        )
      }
    } else {
      const dash = arrow.style === 'dashed' ? ' stroke-dasharray="6 4"' : ''
      body.push(
        `<line x1="${num(start[0])}" y1="${num(start[1])}" x2="${num(end[0])}" y2="${num(end[1])}"` +
        ` stroke="${STYLE.ink}" stroke-width="1.2"${dash}/>`
      )
      body.push(head(end, direction))
      if (arrow.style === 'twohead') body.push(head(start, [-direction[0], -direction[1]]))
      if (arrow.style === 'hook') {
        const px = -direction[1]
        const py = direction[0]
        body.push(
          `<path d="M ${num(start[0] - direction[0] * 7)} ${num(start[1] - direction[1] * 7)}` +
          ` L ${num(start[0] + px * 6)} ${num(start[1] + py * 6)}" fill="none" stroke="${STYLE.ink}" stroke-width="1.2"/>`
        )
      }
    }

    if (arrow.label !== '') {
      const offset = arrow.labelOffset ?? [labelNormal[0] * 14, labelNormal[1] * 14]
      body.push(textElement({
        x: mid[0] + offset[0],
        y: mid[1] + offset[1] + LABEL_SIZE * 0.35,
        text: arrow.label,
        size: LABEL_SIZE,
        anchor: 'middle',
        color: STYLE.accent,
      }))
    }
  }

  for (const { node, at } of spots.values()) {
    if (node.shape === 'box') {
      const boxWidth = textWidth(node.label, NODE_SIZE) + 22
      body.push(
        `<rect x="${num(at[0] - boxWidth / 2)}" y="${num(at[1] - 15)}" width="${num(boxWidth)}" height="30"` +
        ` rx="4" fill="${STYLE.fill}" stroke="${STYLE.ink}" stroke-width="1.1"/>`
      )
    }
    body.push(textElement({
      x: at[0],
      y: at[1] + NODE_SIZE * 0.35,
      text: node.label,
      size: NODE_SIZE,
      anchor: 'middle',
    }))
  }

  return { width, height, svg: svgDocument({ width, height, body: body.join('') }) }
}
