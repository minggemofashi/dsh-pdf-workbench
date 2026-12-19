/**
 * Deterministic geometry for a mindmap doc (`dsh.mindmap/1`).
 *
 * The renderer (D-page) never invents coordinates: it passes a stored-stage
 * doc and a map kind here and draws the returned absolute geometry.
 *
 * Layout family: **zone lanes**. Every zone is one column (sorted by
 * `order`), nodes stack top-to-bottom inside it in document order, and the
 * zone's light background is the rounded rectangle around that column.
 * Nodes without a zone form trailing columns of at most 7. All edges are
 * routed orthogonally with rounded corners through the empty gaps between
 * columns and one top corridor, so no edge crosses a node. Edge labels are
 * placed in those gaps too (a gap is widened to the widest label), with a
 * deterministic collision shift when two labels in one gap would overlap.
 *
 * No clock, no randomness, no IO: the same `(doc, kind)` always returns the
 * exact same object. Node rectangles never overlap; every coordinate lies in
 * `[0, width] × [0, height]` (`bounds` mirrors that).
 *
 * @module math-figure/mindmap/layout
 */
import { MINDMAP_GENERATOR, normalizeDoc } from './schema.js'

/** Bumped whenever geometry changes; stored in `bundle.generator.layoutVersion`. */
export const LAYOUT_VERSION = MINDMAP_GENERATOR.layoutVersion

/** Font / padding numbers the HTML renderer should mirror in CSS. */
export const LAYOUT_METRICS = Object.freeze({
  labelFont: 15,
  labelLine: 22,
  labelMaxLines: 5,
  summaryFont: 12.5,
  summaryLine: 18,
  summaryMaxLines: 7,
  edgeLabelFont: 12.5,
  edgeLabelLine: 17,
  edgeLabelMaxWidth: 190,
  zoneTitleFont: 13,
  zoneTitleLine: 19,
  zoneTitleMaxLines: 3,
  nodePadX: 14,
  nodePadTop: 13,
  nodePadBottom: 13,
  normalWidth: 236,
  entryWidth: 268,
  entryFooterHeight: 28,
  entryFooterGap: 8,
  nodeGap: 24,
  zonePadX: 18,
  zonePadBottom: 18,
  zoneTitlePadTop: 14,
  zoneTitleGap: 12,
  gapMin: 160,
  gapLabelMargin: 48,
  outerGapMin: 140,
  topCorridor: 22,
  canvasPadLeft: 44,
  canvasPadTop: 58,
  canvasPadBottom: 40,
  cornerRadius: 10,
  unzonedPerColumn: 7,
})

const M = LAYOUT_METRICS
const ZONE_TONES = 6

/* ---------------------------------------------------------- text metrics -- */

/** Approximate advance width of one code point at `fontSize` px. */
function glyphWidth(text, at, fontSize) {
  const cp = text.codePointAt(at)
  if (cp === 32 || cp === 0x00A0) return fontSize * 0.33
  if (cp >= 0x2E80) return fontSize // CJK, full-width punctuation, kana …
  if (cp >= 0x41 && cp <= 0x5A) return fontSize * 0.68 // uppercase Latin
  if (cp >= 0x61 && cp <= 0x7A) return fontSize * 0.56 // lowercase Latin
  if (cp >= 0x30 && cp <= 0x39) return fontSize * 0.58 // digits
  return fontSize * 0.6
}

/** Estimated rendered width of a string at `fontSize` px. */
function estimateTextWidth(text, fontSize) {
  let width = 0
  for (let index = 0; index < text.length;) {
    const cp = text.codePointAt(index)
    const step = cp !== undefined && cp > 0xFFFF ? 2 : 1
    width += glyphWidth(text, index, fontSize)
    index += step
  }
  return width
}

function clipToWidth(text, maxWidth, fontSize) {
  const chars = [...text]
  const ellipsis = '…'
  const room = Math.max(0, maxWidth - estimateTextWidth(ellipsis, fontSize))
  let out = ''
  let width = 0
  for (const ch of chars) {
    const w = estimateTextWidth(ch, fontSize)
    if (width + w > room) break
    out += ch
    width += w
  }
  return `${out}${ellipsis}`
}

/**
 * Greedy character wrap (CJK-friendly) to a pixel width and a line cap. The
 * last allowed line is ellipsized when content is clipped.
 * @returns {string[]} display lines (empty array for empty text).
 */
function wrapText(text, maxWidth, fontSize, maxLines) {
  const source = String(text).replace(/\r\n?/gu, '\n').trim()
  if (source === '') return []
  const lines = []
  for (const paragraph of source.split('\n')) {
    let line = ''
    let width = 0
    for (const ch of paragraph) {
      const w = estimateTextWidth(ch, fontSize)
      if (line !== '' && width + w > maxWidth) {
        lines.push(line.replace(/\s+$/u, ''))
        line = ''
        width = 0
        if (ch === ' ' || ch === '\t') continue
      }
      if (line === '' && (ch === ' ' || ch === '\t')) continue
      line += ch
      width += w
    }
    if (line !== '' || paragraph === '') lines.push(line.replace(/\s+$/u, ''))
  }
  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  kept[maxLines - 1] = clipToWidth(kept[maxLines - 1], maxWidth, fontSize)
  return kept
}

/* ---------------------------------------------------------------- geometry -- */

const round1 = value => Math.round(value * 10) / 10
const roundUp = value => Math.ceil(value - 1e-9)

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function distance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

function dedupePoints(points) {
  const out = []
  for (const point of points) {
    const next = { x: round1(point.x), y: round1(point.y) }
    const last = out[out.length - 1]
    if (last !== undefined && last.x === next.x && last.y === next.y) continue
    out.push(next)
  }
  return out
}

/**
 * Build an SVG path with rounded orthogonal corners from a polyline.
 * Collinear midpoints are skipped; the path is deterministic (`M`, `L`, `Q`).
 */
function buildEdgePath(points) {
  const pts = dedupePoints(points)
  if (pts.length < 2) return ''
  let d = `M ${pts[0].x} ${pts[0].y}`
  for (let index = 1; index < pts.length - 1; index += 1) {
    const a = pts[index - 1]
    const b = pts[index]
    const c = pts[index + 1]
    const inX = Math.sign(b.x - a.x)
    const inY = Math.sign(b.y - a.y)
    const outX = Math.sign(c.x - b.x)
    const outY = Math.sign(c.y - b.y)
    if (inX === outX && inY === outY) continue // collinear, no corner
    if (inX === -outX && inY === -outY) continue // U-turn: leave as a straight join
    const radius = Math.min(M.cornerRadius, distance(a, b) / 2, distance(b, c) / 2)
    if (radius <= 0.2) {
      d += ` L ${b.x} ${b.y}`
      continue
    }
    const p1 = { x: b.x - inX * radius, y: b.y - inY * radius }
    const p2 = { x: b.x + outX * radius, y: b.y + outY * radius }
    d += ` L ${round1(p1.x)} ${round1(p1.y)} Q ${b.x} ${b.y} ${round1(p2.x)} ${round1(p2.y)}`
  }
  d += ` L ${pts[pts.length - 1].x} ${pts[pts.length - 1].y}`
  return d
}

function rectsOverlap(a, b, margin = 0) {
  return a.x < b.x + b.w + margin && b.x < a.x + a.w + margin
    && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin
}

/* ------------------------------------------------------------------ layout -- */

/**
 * Lay out one stored-stage mindmap doc.
 *
 * @param {object} doc - stored-stage doc `{zones?, nodes, edges}` (entry nodes carry `mapRef`).
 *   Re-validated here; an invalid doc throws `MindmapValidationError`.
 * @param {'atlas'|'chain'|'inner'} [kind] - map kind, selects the limits (default `atlas`).
 * @returns {{
 *   kind: string, width: number, height: number,
 *   bounds: {minX: number, minY: number, maxX: number, maxY: number},
 *   nodes: Array<{id: string, x: number, y: number, w: number, h: number, cx: number, cy: number, label: string, summary?: string, labelLines: string[], summaryLines: string[], role: string, entry: boolean, mapRef?: string, zone?: string, footer?: {x: number, y: number, w: number, h: number}}>,
 *   edges: Array<{id: string, from: string, to: string, kind: string, label: string, labelLines: string[], points: Array<{x: number, y: number}>, path: string, labelX: number, labelY: number, labelW: number, labelH: number}>,
 *   zones: Array<{id: string, title: string, titleLines: string[], order: number, x: number, y: number, w: number, h: number, colorIndex: number}>
 * }}
 *   `labelX`/`labelY` are the **centre** of the label box; render it at
 *   `(labelX - labelW/2, labelY - labelH/2)`. `footer` is the reserved strip
 *   inside an entry card (status / generate button), absolute coordinates.
 */
export function layoutDoc(doc, kind = 'atlas') {
  const normalized = normalizeDoc(doc, { kind, stage: 'stored' })
  const { zones, nodes: docNodes, edges: docEdges } = normalized

  /* ---- edge label metrics (needed to size the gaps) ---- */
  const edgeLabelMetrics = new Map()
  let maxLabelW = 0
  let maxLabelH = 0
  for (const edge of docEdges) {
    const lines = wrapText(edge.label, M.edgeLabelMaxWidth, M.edgeLabelFont, 6)
    const lineWidth = lines.reduce((max, line) => Math.max(max, estimateTextWidth(line, M.edgeLabelFont)), 0)
    const w = clamp(roundUp(lineWidth + 18), 42, M.edgeLabelMaxWidth + 18)
    const h = roundUp(lines.length * M.edgeLabelLine + 10)
    edgeLabelMetrics.set(edge.id, { lines, w, h })
    maxLabelW = Math.max(maxLabelW, w)
    maxLabelH = Math.max(maxLabelH, h)
  }
  const gap = Math.max(M.gapMin, maxLabelW + M.gapLabelMargin)

  /* ---- node text metrics ---- */
  const nodeMetrics = new Map()
  for (const node of docNodes) {
    const w = node.entry === true ? M.entryWidth : M.normalWidth
    const contentW = w - M.nodePadX * 2
    const labelLines = wrapText(node.label, contentW, M.labelFont, M.labelMaxLines)
    const summaryLines = typeof node.summary === 'string' && node.summary !== ''
      ? wrapText(node.summary, contentW, M.summaryFont, M.summaryMaxLines)
      : []
    const labelH = labelLines.length * M.labelLine
    const summaryGap = summaryLines.length > 0 ? 6 : 0
    const summaryH = summaryLines.length * M.summaryLine
    const bodyH = M.nodePadTop + labelH + summaryGap + summaryH
    const entry = node.entry === true
    const footerH = entry ? M.entryFooterHeight : 0
    const h = entry
      ? bodyH + M.entryFooterGap + footerH + 12
      : bodyH + M.nodePadBottom
    nodeMetrics.set(node.id, { w, h, labelLines, summaryLines, bodyH, entry })
  }

  /* ---- ordered lanes (columns) ---- */
  const zoneOrder = zones
    .map((zone, position) => ({ zone, position }))
    .sort((left, right) => (left.zone.order - right.zone.order) || (left.position - right.position))
    .map(item => item.zone)
  /** @type {Array<{key: string, zone: object|null, nodes: object[]}>} */
  const groups = []
  for (const zone of zoneOrder) {
    groups.push({ key: `zone:${zone.id}`, zone, nodes: docNodes.filter(node => node.zone === zone.id) })
  }
  const unzoned = docNodes.filter(node => node.zone === undefined)
  if (unzoned.length > 0) {
    const chunks = []
    for (let start = 0; start < unzoned.length; start += M.unzonedPerColumn) {
      chunks.push(unzoned.slice(start, start + M.unzonedPerColumn))
    }
    groups.push({ key: '__unzoned__', zone: null, chunks })
  }

  /** @type {Array<{index: number, x: number, w: number, zone: object|null, zoneX?: number, nodes: Array<{node: object, y: number, h: number, x: number}>}>} */
  const columns = []
  /** node id → column index (known before vertical placement). */
  const nodeColumn = new Map()
  let cursor = M.canvasPadLeft
  let lastColumn = null
  for (const group of groups) {
    if (group.zone !== null) {
      const zone = group.zone
      const columnW = Math.max(M.normalWidth, ...group.nodes.map(node => nodeMetrics.get(node.id).w))
      const zoneW = columnW + M.zonePadX * 2
      const column = { x: cursor + M.zonePadX, w: columnW, zone, zoneX: cursor, members: group.nodes, nodes: [] }
      columns.push(column)
      const columnIndex = columns.length - 1
      for (const member of group.nodes) nodeColumn.set(member.id, columnIndex)
      cursor += zoneW + gap
      lastColumn = column
    } else {
      for (const chunk of group.chunks) {
        const columnW = Math.max(M.normalWidth, ...chunk.map(node => nodeMetrics.get(node.id).w))
        const column = { x: cursor, w: columnW, zone: null, members: chunk, nodes: [] }
        columns.push(column)
        const columnIndex = columns.length - 1
        for (const member of chunk) nodeColumn.set(member.id, columnIndex)
        cursor += columnW + gap
        lastColumn = column
      }
    }
  }
  columns.forEach((column, index) => { column.index = index })
  const lastIndex = columns.length - 1

  /* ---- which gaps need reserved width for labels (last column edges) ---- */
  const lastColumnNeedsOuter = docEdges.some((edge) => {
    const colA = nodeColumn.get(edge.from)
    const colB = nodeColumn.get(edge.to)
    if (colA === undefined || colB === undefined) return false
    if (colA === colB) return colA === lastIndex
    if (colB > colA) {
      // forward: label sits in the gap before the target; the last gap only exists after the last column
      return colB - 1 === lastIndex
    }
    // backward: label sits in the gap after the target column
    return colB === lastIndex
  })
  const outerW = lastColumnNeedsOuter ? Math.max(M.outerGapMin, maxLabelW + M.gapLabelMargin) : 0
  const gapCenter = (index) => {
    const column = columns[index]
    if (index === lastIndex) return column.x + column.w + 16 + outerW / 2
    return column.x + column.w + gap / 2
  }

  /* ---- vertical layout of nodes and zone backgrounds ---- */
  const columnBoxes = []
  let contentBottom = 0
  for (const column of columns) {
    let y = M.canvasPadTop
    let headerH = 0
    let titleLines = []
    if (column.zone !== null) {
      titleLines = wrapText(column.zone.title, column.w, M.zoneTitleFont, M.zoneTitleMaxLines)
      headerH = M.zoneTitlePadTop + titleLines.length * M.zoneTitleLine + M.zoneTitleGap
      y += headerH
    }
    for (const node of column.members) {
      const metrics = nodeMetrics.get(node.id)
      const x = column.x + (column.w - metrics.w) / 2
      column.nodes.push({ node, x, y, w: metrics.w, h: metrics.h })
      y += metrics.h + M.nodeGap
    }
    const stackBottom = column.nodes.length > 0
      ? column.nodes[column.nodes.length - 1].y + column.nodes[column.nodes.length - 1].h
      : M.canvasPadTop + headerH
    let zoneBox = null
    if (column.zone !== null) {
      const h = (stackBottom - M.canvasPadTop) + M.zonePadBottom
      zoneBox = {
        id: column.zone.id,
        title: column.zone.title,
        titleLines,
        order: column.zone.order,
        x: column.zoneX,
        y: M.canvasPadTop,
        w: column.w + M.zonePadX * 2,
        h,
        colorIndex: zoneOrder.indexOf(column.zone) % ZONE_TONES,
      }
      contentBottom = Math.max(contentBottom, zoneBox.y + zoneBox.h)
    } else {
      contentBottom = Math.max(contentBottom, stackBottom)
    }
    columnBoxes.push({ column, zoneBox })
  }

  /* ---- nodes output (document order) ---- */
  const nodeGeometry = new Map()
  for (const column of columns) {
    for (const placed of column.nodes) {
      const { node, x, y, w, h } = placed
      const metrics = nodeMetrics.get(node.id)
      const geometry = {
        id: node.id,
        x: round1(x),
        y: round1(y),
        w,
        h,
        cx: round1(x + w / 2),
        cy: round1(y + h / 2),
        label: node.label,
        labelLines: metrics.labelLines,
        summaryLines: metrics.summaryLines,
        role: node.role,
        entry: metrics.entry,
      }
      if (node.summary !== undefined) geometry.summary = node.summary
      if (node.zone !== undefined) geometry.zone = node.zone
      if (node.entry === true && node.mapRef !== undefined) geometry.mapRef = node.mapRef
      if (metrics.entry) {
        geometry.footer = {
          x: round1(x + M.nodePadX),
          y: round1(y + metrics.bodyH + M.entryFooterGap),
          w: w - M.nodePadX * 2,
          h: M.entryFooterHeight,
        }
      }
      nodeGeometry.set(node.id, geometry)
    }
  }
  const nodes = docNodes.map(node => nodeGeometry.get(node.id))

  /* ---- edges ---- */
  const edgeGeometry = []
  /** @type {Array<{index: number, slot: string, baseY: number}>} */
  const labelSpecs = []

  docEdges.forEach((edge, edgeOrdinal) => {
    const a = nodeGeometry.get(edge.from)
    const b = nodeGeometry.get(edge.to)
    if (a === undefined || b === undefined) return
    const colA = nodeColumn.get(a.id)
    const colB = nodeColumn.get(b.id)
    if (colA === undefined || colB === undefined) return
    const label = edgeLabelMetrics.get(edge.id)
    /** @type {Array<{x: number, y: number}>} */
    let points
    let labelCenterX
    let baseLabelY
    let slot

    if (colA === colB) {
      const center = gapCenter(colA)
      const channel = center + ((edgeOrdinal % 3) - 1) * 10
      points = [
        { x: a.x + a.w, y: a.cy },
        { x: channel, y: a.cy },
        { x: channel, y: b.cy },
        { x: b.x + b.w, y: b.cy },
      ]
      labelCenterX = center
      baseLabelY = (a.cy + b.cy) / 2
      slot = `after:${colA}`
    } else if (colB > colA) {
      if (colB === colA + 1) {
        const center = gapCenter(colA)
        points = [
          { x: a.x + a.w, y: a.cy },
          { x: center, y: a.cy },
          { x: center, y: b.cy },
          { x: b.x, y: b.cy },
        ]
        labelCenterX = center
        baseLabelY = (a.cy + b.cy) / 2
        slot = `after:${colA}`
      } else {
        const channelA = gapCenter(colA)
        const channelB = gapCenter(colB - 1)
        points = [
          { x: a.x + a.w, y: a.cy },
          { x: channelA, y: a.cy },
          { x: channelA, y: M.topCorridor },
          { x: channelB, y: M.topCorridor },
          { x: channelB, y: b.cy },
          { x: b.x, y: b.cy },
        ]
        labelCenterX = channelB
        baseLabelY = (M.topCorridor + b.cy) / 2
        slot = `after:${colB - 1}`
      }
    } else {
      // backward edge: leave from the source's left side, travel the top corridor, enter the target's right side
      const centerAfterB = gapCenter(colB)
      const adjacent = colA === colB + 1
      const channelOut = adjacent ? centerAfterB - 12 : gapCenter(colA - 1)
      const channelIn = adjacent ? centerAfterB + 12 : centerAfterB
      points = [
        { x: a.x, y: a.cy },
        { x: channelOut, y: a.cy },
        { x: channelOut, y: M.topCorridor },
        { x: channelIn, y: M.topCorridor },
        { x: channelIn, y: b.cy },
        { x: b.x + b.w, y: b.cy },
      ]
      labelCenterX = centerAfterB
      baseLabelY = (M.topCorridor + b.cy) / 2
      slot = `after:${colB}`
    }

    edgeGeometry.push({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      kind: edge.kind,
      label: edge.label,
      labelLines: label.lines,
      points: dedupePoints(points),
      path: buildEdgePath(points),
      labelX: round1(labelCenterX),
      labelY: round1(baseLabelY),
      labelW: label.w,
      labelH: label.h,
    })
    labelSpecs.push({ index: edgeGeometry.length - 1, slot, baseY: baseLabelY })
  })

  // Labels in one gap share a centre line. Sort them by their preferred height
  // and push later ones down; this is deterministic and guarantees no two
  // labels in the same gap overlap (the canvas grows if they reach below it).
  const labelsBySlot = new Map()
  for (const spec of labelSpecs) {
    const list = labelsBySlot.get(spec.slot) ?? []
    list.push(spec)
    labelsBySlot.set(spec.slot, list)
  }
  for (const list of labelsBySlot.values()) {
    list.sort((left, right) => left.baseY - right.baseY || left.index - right.index)
    let previousY = null
    let previousH = 0
    for (const spec of list) {
      const edge = edgeGeometry[spec.index]
      const half = edge.labelH / 2
      let centerY = Math.max(half + 10, spec.baseY)
      if (previousY !== null) centerY = Math.max(centerY, previousY + previousH / 2 + half + 8)
      edge.labelY = round1(centerY)
      previousY = centerY
      previousH = edge.labelH
    }
  }

  /* ---- final canvas: grow to include every label / edge point ---- */
  let maxX = 0
  let maxY = 0
  for (const box of columnBoxes) {
    if (box.zoneBox !== null) {
      maxX = Math.max(maxX, box.zoneBox.x + box.zoneBox.w)
      maxY = Math.max(maxY, box.zoneBox.y + box.zoneBox.h)
    }
    for (const placed of box.column.nodes) {
      maxX = Math.max(maxX, placed.x + placed.w)
      maxY = Math.max(maxY, placed.y + placed.h)
    }
  }
  for (const edge of edgeGeometry) {
    for (const point of edge.points) {
      maxX = Math.max(maxX, point.x)
      maxY = Math.max(maxY, point.y)
    }
    maxX = Math.max(maxX, edge.labelX + edge.labelW / 2)
    maxY = Math.max(maxY, edge.labelY + edge.labelH / 2)
  }
  const baseRight = lastColumn === null ? M.canvasPadLeft : lastColumn.x + lastColumn.w + (outerW > 0 ? 16 + outerW + 12 : 0)
  const width = roundUp(Math.max(baseRight, maxX + 24))
  const height = roundUp(Math.max(contentBottom + M.canvasPadBottom, maxY + 24))
  const bounds = { minX: 0, minY: 0, maxX: width, maxY: height }

  return { kind, width, height, bounds, nodes, edges: edgeGeometry, zones: columnBoxes.filter(box => box.zoneBox !== null).map(box => box.zoneBox) }
}

/** Internal helpers exported for the layout tests only. */
export const __test = Object.freeze({ estimateTextWidth, wrapText, buildEdgePath, rectsOverlap })
