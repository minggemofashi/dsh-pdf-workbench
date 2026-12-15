/**
 * Commutative diagram → fixed-grid/template SVG.
 *
 * Objects live on an integer [column,row] grid resolved by validation (from
 * custom `at` cells or a square/pullback/pushout template). Edges are clipped
 * at their object boxes, parallel arrows get deterministic quadratic lanes,
 * and semantic cells add a small pullback/pushout badge. No graph-layout
 * dependency or unordered iteration enters the geometry.
 *
 * @module math-figure/illustration/commutative
 */
import { escapeXml, num } from '../svg.js'
import { ILLUSTRATION_SCHEMA_VERSION } from './schema.js'
import { layoutTextBox } from './text.js'
import { layoutRichLabel, mathStyleElement, richLabelMarkup } from './rich-text.js'
import {
  COLORS,
  arrowHead,
  boxEdgePoint,
  hookTail,
  roundedRect,
  svgDocument,
  textBlock,
  unitVector,
} from './svg-kit.js'

const PADDING = 26
const COLUMN_GAP = 108
const ROW_GAP = 68
const LANE_STEP = 28

/**
 * Lay out object label boxes on the compressed grid.
 * @param {object} doc - normalized commutative document.
 * @returns {{ objects: object[], byId: Map<string, object> }} positioned objects.
 */
function layoutObjects(doc) {
  const objects = doc.objects.map(object => {
    const box = layoutRichLabel(object.label, {
      maxWidth: 190,
      minWidth: 22,
      paddingX: object.shape === 'box' ? 11 : 4,
      paddingY: object.shape === 'box' ? 8 : 2,
      fontSize: 14,
      lineHeight: 20,
    })
    return {
      ...object,
      box,
      w: box.width,
      h: box.height,
      paddingX: box.paddingX,
      paddingY: box.paddingY,
    }
  })
  const columns = [...new Set(objects.map(object => object.at[0]))].sort((a, b) => a - b)
  const rows = [...new Set(objects.map(object => object.at[1]))].sort((a, b) => a - b)
  const columnWidth = new Map(columns.map(column => [
    column,
    Math.max(...objects.filter(object => object.at[0] === column).map(object => object.w)),
  ]))
  const rowHeight = new Map(rows.map(row => [
    row,
    Math.max(...objects.filter(object => object.at[1] === row).map(object => object.h)),
  ]))

  const columnLeft = new Map()
  let x = 0
  for (const column of columns) {
    columnLeft.set(column, x)
    x += columnWidth.get(column) + COLUMN_GAP
  }
  const rowTop = new Map()
  let y = 0
  for (const row of rows) {
    rowTop.set(row, y)
    y += rowHeight.get(row) + ROW_GAP
  }

  for (const object of objects) {
    const column = object.at[0]
    const row = object.at[1]
    object.x = columnLeft.get(column) + (columnWidth.get(column) - object.w) / 2
    object.y = rowTop.get(row) + (rowHeight.get(row) - object.h) / 2
    object.cx = object.x + object.w / 2
    object.cy = object.y + object.h / 2
  }
  return { objects, byId: new Map(objects.map(object => [object.id, object])) }
}

/**
 * Give every arrow a lane offset. Parallel arrows (same unordered pair of
 * objects) are spread symmetrically; explicit left/right bends keep their side.
 * Positive offset means the left side of travel on screen.
 * @param {object[]} morphisms - normalized morphisms.
 * @returns {Map<string, number>} arrow id → lane offset.
 */
function laneOffsets(morphisms) {
  const groups = new Map()
  for (const morphism of morphisms) {
    const key = morphism.source < morphism.target
      ? `${morphism.source}\u0000${morphism.target}`
      : `${morphism.target}\u0000${morphism.source}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(morphism)
  }
  const lanes = new Map()
  for (const group of groups.values()) {
    const directed = group.map(morphism => ({
      morphism,
      sign: morphism.source < morphism.target ? 1 : -1,
    }))
    if (!group.some(morphism => morphism.bend !== 'auto')) {
      directed.forEach(({ morphism, sign }, index) => {
        const geometric = (index - (group.length - 1) / 2) * LANE_STEP
        lanes.set(morphism.id, sign * geometric)
      })
      continue
    }
    const used = new Set()
    let left = 0
    let right = 0
    for (const { morphism, sign } of directed) {
      if (morphism.bend === 'auto') continue
      const offset = morphism.bend === 'left' ? 24 + left++ * 20 : -(24 + right++ * 20)
      lanes.set(morphism.id, offset)
      used.add(sign * offset)
    }
    const candidates = [0, 26, -26, 52, -52, 78, -78, 104, -104, 130, -130, 156, -156]
    let candidate = 0
    for (const { morphism, sign } of directed) {
      if (morphism.bend !== 'auto') continue
      while (candidate < candidates.length && used.has(candidates[candidate])) candidate += 1
      const geometric = candidate < candidates.length ? candidates[candidate] : (used.size + 1) * 26
      lanes.set(morphism.id, sign * geometric)
      used.add(geometric)
      candidate += 1
    }
  }
  return lanes
}

/**
 * Base attachment points for an arrow between two object boxes.
 * @param {object} source - source object geometry.
 * @param {object} target - target object geometry.
 * @returns {{ start: [number, number], end: [number, number], direction: [number, number] }} shaft endpoints.
 */
function attach(source, target) {
  const dx = target.cx - source.cx
  const dy = target.cy - source.cy
  let start
  let end
  if (Math.abs(dy) < 1e-6) {
    const sign = dx >= 0 ? 1 : -1
    start = [source.cx + sign * source.w / 2, source.cy]
    end = [target.cx - sign * target.w / 2, target.cy]
  } else if (Math.abs(dx) < 1e-6) {
    const sign = dy >= 0 ? 1 : -1
    start = [source.cx, source.cy + sign * source.h / 2]
    end = [target.cx, target.cy - sign * target.h / 2]
  } else {
    const direction = unitVector([source.cx, source.cy], [target.cx, target.cy]) ?? [1, 0]
    start = boxEdgePoint(
      { x: source.x, y: source.y, width: source.w, height: source.h },
      direction[0],
      direction[1],
    )
    end = boxEdgePoint(
      { x: target.x, y: target.y, width: target.w, height: target.h },
      -direction[0],
      -direction[1],
    )
  }
  const direction = unitVector(start, end) ?? unitVector([source.cx, source.cy], [target.cx, target.cy]) ?? [1, 0]
  return { start, end, direction }
}

/**
 * Render one normalized commutative diagram.
 * @param {object} doc - normalized commutative document.
 * @returns {{ svg: string, width: number, height: number }} rendered SVG.
 */
export function renderCommutative(doc) {
  const { objects, byId } = layoutObjects(doc)
  const lanes = laneOffsets(doc.morphisms)
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  const includeRect = (x, y, width, height) => {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x + width)
    maxY = Math.max(maxY, y + height)
  }
  const includePoint = point => {
    minX = Math.min(minX, point[0])
    minY = Math.min(minY, point[1])
    maxX = Math.max(maxX, point[0])
    maxY = Math.max(maxY, point[1])
  }
  for (const object of objects) includeRect(object.x - 2, object.y - 2, object.w + 4, object.h + 4)

  const arrowGeometry = doc.morphisms.map(morphism => {
    const source = byId.get(morphism.source)
    const target = byId.get(morphism.target)
    const base = attach(source, target)
    const offset = lanes.get(morphism.id) ?? 0
    const direction = base.direction
    const leftNormal = [direction[1], -direction[0]]
    const chordMid = [(base.start[0] + base.end[0]) / 2, (base.start[1] + base.end[1]) / 2]
    const curved = Math.abs(offset) > 1e-6
    const control = curved
      ? [chordMid[0] + leftNormal[0] * offset * 2, chordMid[1] + leftNormal[1] * offset * 2]
      : null
    const endDirection = curved
      ? unitVector(control, base.end) ?? direction
      : direction
    const startDirection = curved
      ? unitVector(base.start, control) ?? direction
      : direction
    const path = curved
      ? `M ${num(base.start[0])} ${num(base.start[1])} Q ${num(control[0])} ${num(control[1])} ${num(base.end[0])} ${num(base.end[1])}`
      : `M ${num(base.start[0])} ${num(base.start[1])} L ${num(base.end[0])} ${num(base.end[1])}`

    if (curved) includePoint(control)
    includePoint(base.start)
    includePoint(base.end)

    let label = null
    if (morphism.label !== undefined && morphism.label !== '') {
      const box = layoutRichLabel(morphism.label, {
        maxWidth: 128,
        minWidth: 18,
        paddingX: 4,
        paddingY: 2,
        fontSize: 11.5,
        lineHeight: 15,
      })
      const labelOffset = offset + (offset < 0 ? -15 : 15)
      const centre = [
        chordMid[0] + leftNormal[0] * labelOffset,
        chordMid[1] + leftNormal[1] * labelOffset,
      ]
      label = {
        x: centre[0] - box.width / 2,
        y: centre[1] - box.height / 2,
        w: box.width,
        h: box.height,
        cx: centre[0],
        cy: centre[1],
        box,
        paddingX: box.paddingX,
        paddingY: box.paddingY,
      }
      includeRect(label.x - 2, label.y - 2, label.w + 4, label.h + 4)
    }
    return { morphism, base, curved, control, path, endDirection, startDirection, offset, label }
  })

  const badges = []
  for (const cell of doc.cells ?? []) {
    if (cell.kind === 'commutes') continue
    const corners = cell.corners.map(id => byId.get(id))
    const xs = corners.map(object => object.cx)
    const ys = corners.map(object => object.cy)
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2
    const label = cell.kind === 'pullback' ? '拉回' : '推出'
    const box = layoutTextBox(label, {
      maxWidth: 72,
      minWidth: 34,
      paddingX: 8,
      paddingY: 3,
      fontSize: 10.5,
      lineHeight: 14,
    })
    const badge = {
      cell,
      label,
      x: cx - box.width / 2,
      y: cy - box.height / 2,
      w: box.width,
      h: box.height,
      cx,
      cy,
      lines: box.lines,
      fontSize: box.fontSize,
      lineHeight: box.lineHeight,
      paddingY: box.paddingY,
    }
    badges.push(badge)
    includeRect(badge.x - 2, badge.y - 2, badge.w + 4, badge.h + 4)
  }

  if (!Number.isFinite(minX)) {
    minX = 0
    minY = 0
    maxX = 1
    maxY = 1
  }
  const shiftX = PADDING - minX
  const shiftY = PADDING - minY
  const width = Math.ceil(maxX - minX + PADDING * 2)
  const height = Math.ceil(maxY - minY + PADDING * 2)
  const usesMath = objects.some(object => object.box.math === true)
    || arrowGeometry.some(item => item.label !== null && item.label.box.math === true)

  const objectBody = objects.map(object => {
    const box = object.shape === 'box'
      ? roundedRect({
        x: object.x,
        y: object.y,
        width: object.w,
        height: object.h,
        radius: 6,
        fill: COLORS.white,
        stroke: COLORS.claimStroke,
        strokeWidth: 1.2,
      })
      : ''
    const text = richLabelMarkup(object.box, {
      x: object.x + object.paddingX,
      top: object.y + object.paddingY,
      width: object.w - object.paddingX * 2,
      height: object.box.textHeight,
      fill: COLORS.ink,
      align: 'center',
    })
    return `<g data-mi-id="${escapeXml(object.id)}" data-mi-role="object" data-mi-at="${object.at[0]},${object.at[1]}" data-mi-shape="${object.shape}">${box}${text}</g>`
  }).join('')

  const arrowBody = arrowGeometry.map(item => {
    const { morphism, base, path, endDirection, startDirection, curved, control } = item
    const color = COLORS.edge
    const dash = morphism.line === 'dashed' ? ' stroke-dasharray="5 4"' : ''
    let head = ''
    if (morphism.head === 'to' || morphism.head === 'hook') {
      head += arrowHead(base.end, endDirection, { color, length: 7.5, halfWidth: 3.2 })
    }
    if (morphism.head === 'twohead') {
      const backDirection = curved && control !== null
        ? unitVector(control, base.start) ?? [-endDirection[0], -endDirection[1]]
        : [-endDirection[0], -endDirection[1]]
      head += arrowHead(base.end, endDirection, { color, length: 7.5, halfWidth: 3.2 })
      head += arrowHead(base.start, backDirection, { color, length: 7.5, halfWidth: 3.2 })
    }
    const hook = morphism.head === 'hook'
      ? hookTail(base.start, startDirection, color)
      : ''
    const labelAttr = morphism.label === undefined ? '' : ` data-mi-label="${escapeXml(morphism.label)}"`
    return `<g data-mi-morphism="${escapeXml(morphism.id)}" data-mi-role="morphism" data-mi-from="${escapeXml(morphism.source)}" data-mi-to="${escapeXml(morphism.target)}" data-mi-line="${morphism.line}" data-mi-head="${morphism.head}" data-mi-bend="${morphism.bend}"${labelAttr}>`
      + `<path d="${path}" fill="none" stroke="${color}" stroke-width="1.4" stroke-linecap="round"${dash}/>`
      + `${hook}${head}</g>`
  }).join('')

  const labelBody = arrowGeometry.filter(item => item.label !== null).map(item => {
    const label = item.label
    return `<g data-mi-label-for="${escapeXml(item.morphism.id)}" data-mi-role="morphism-label">`
      + roundedRect({
        x: label.x,
        y: label.y,
        width: label.w,
        height: label.h,
        radius: 4,
        fill: COLORS.bg,
        stroke: 'none',
      })
      + richLabelMarkup(label.box, {
        x: label.x + label.paddingX,
        top: label.y + label.paddingY,
        width: label.w - label.paddingX * 2,
        height: label.box.textHeight,
        fill: COLORS.ink,
        align: 'center',
      })
      + '</g>'
  }).join('')

  const cellBody = (doc.cells ?? []).map(cell => {
    const attrs = `data-mi-cell="${escapeXml(cell.id)}" data-mi-cell-kind="${cell.kind}" data-mi-corners="${escapeXml(cell.corners.join(' '))}"`
    if (cell.kind === 'commutes') return `<g ${attrs}/>`
    const badge = badges.find(item => item.cell === cell)
    if (badge === undefined) return `<g ${attrs}/>`
    const shape = roundedRect({
      x: badge.x,
      y: badge.y,
      width: badge.w,
      height: badge.h,
      radius: badge.h / 2,
      fill: COLORS.cellFill,
      stroke: COLORS.cellStroke,
      strokeWidth: 1,
    })
    const text = textBlock({
      x: badge.cx,
      top: badge.y + badge.paddingY,
      lines: badge.lines,
      fontSize: badge.fontSize,
      lineHeight: badge.lineHeight,
      fill: COLORS.ink,
      fontWeight: 600,
    })
    return `<g ${attrs}>${shape}${text}</g>`
  }).join('')

  const cellSummary = (doc.cells ?? []).filter(cell => cell.kind !== 'commutes').length
  const desc = `交换图：${doc.objects.length} 个对象，${doc.morphisms.length} 个箭头`
    + (cellSummary > 0 ? `，${cellSummary} 个拉回/推出单元` : '')
  const svg = svgDocument({
    width,
    height,
    title: doc.title,
    desc,
    kind: 'commutative',
    id: doc.id,
    schema: ILLUSTRATION_SCHEMA_VERSION,
    head: usesMath ? mathStyleElement() : '',
    body: `<g transform="translate(${num(shiftX)} ${num(shiftY)})" data-mi-layer="content-shifted">`
      + `<g data-mi-layer="objects">${objectBody}</g>`
      + `<g data-mi-layer="morphisms">${arrowBody}</g>`
      + `<g data-mi-layer="labels">${labelBody}</g>`
      + `<g data-mi-layer="cells">${cellBody}</g>`
      + '</g>',
  })
  return { svg, width, height }
}
