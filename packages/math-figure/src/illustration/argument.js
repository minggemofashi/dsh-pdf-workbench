/**
 * Argument graph → layered SVG with orthogonal, rounded connectors.
 *
 * Statements are statement boxes; inference steps are compact rule chips. A
 * step with k premises is a hyperedge: k arrows enter the chip, one arrow
 * leaves for the conclusion, and a discharge step adds a dashed assumption
 * arrow. Layout is a deterministic Sugiyama-style pass (longest-path ranks,
 * barycentre ordering, order-preserving coordinate alignment), implemented
 * here without any graph-layout dependency.
 *
 * Edges are routed orthogonally: every segment leaves the source's bottom port
 * straight down, turns through a horizontal lane in the gap between two ranks,
 * and enters the target's top port from straight above. Aligned ports produce a
 * single straight vertical line (no S-curve); bends use a 6px rounded corner.
 * Lanes in a gap are assigned by interval colouring so horizontal runs never
 * overlap, and ports are spread evenly and ordered by the other end so several
 * premises fan into a chip without crowding its top edge. Step chips widen when
 * they receive many arrows. There are no lines through boxes: lanes live only
 * in the inter-rank gaps and every vertical run sits at its own node's port.
 *
 * @module math-figure/illustration/argument
 */
import { escapeXml, num } from '../svg.js'
import { ILLUSTRATION_SCHEMA_VERSION } from './schema.js'
import { layoutRichLabel, mathStyleElement, richLabelMarkup } from './rich-text.js'
import { COLORS, arrowHead, roundedRect, svgDocument, unitVector } from './svg-kit.js'

const PADDING = 24

/** Horizontal (cross-axis) gap between adjacent boxes in one layer. */
const CROSS_GAP_TB = 30
const CROSS_GAP_LR = 22

/** Gap between lanes and the bounds of an inter-rank gap. */
const BASE_RANK_GAP = 34
const LANE_TOP_PAD = 12
const LANE_BOTTOM_PAD = 22
const LANE_STEP = 9
/** Minimum horizontal separation between two runs sharing one lane. */
const LANE_GAP = 10
/** Corner radius of an orthogonal bend. */
const CORNER_RADIUS = 6

/** Port layout: arrows stay at least 20px apart; max fan-out spacing is 30px. */
const PORT_MARGIN = 12
const MIN_PORT_SPACING = 20
const MAX_PORT_SPACING = 30

const STATEMENT_MAX_WIDTH = 240
const STEP_MAX_WIDTH = 210

const STATEMENT_STYLE = Object.freeze({
  given: { fill: COLORS.givenFill, stroke: COLORS.givenStroke, weight: 400 },
  assumption: { fill: COLORS.assumptionFill, stroke: COLORS.assumptionStroke, weight: 400 },
  claim: { fill: COLORS.claimFill, stroke: COLORS.claimStroke, weight: 400 },
  goal: { fill: COLORS.goalFill, stroke: COLORS.goalStroke, weight: 600 },
})

/**
 * Minimum width a box needs so its ports stay comfortably apart.
 * @param {number} count - number of edges on that side of the node.
 * @returns {number} pixels (0 when at most one edge).
 */
function portMinWidth(count) {
  if (count <= 1) return 0
  return PORT_MARGIN * 2 + (count - 1) * MIN_PORT_SPACING
}

/**
 * Build the layout nodes from normalized statements and steps.
 * @param {object} doc - normalized argument document.
 * @param {'TB'|'LR'} rankdir - layer direction; LR spreads ports vertically.
 * @returns {{ nodes: object[], edges: object[] }} nodes and semantic edges.
 */
function collectNodes(doc, rankdir) {
  const incoming = new Map()
  const outgoing = new Map()
  const bump = (map, key) => map.set(key, (map.get(key) ?? 0) + 1)
  for (const step of doc.steps) {
    bump(outgoing, step.id)
    bump(incoming, step.conclusion)
    for (const premise of step.premises) {
      bump(outgoing, premise)
      bump(incoming, step.id)
    }
    for (const assumption of step.discharges ?? []) {
      bump(outgoing, assumption)
      bump(incoming, step.id)
    }
  }

  const nodes = []
  const edges = []
  doc.statements.forEach((statement, index) => {
    const fan = Math.max(incoming.get(statement.id) ?? 0, outgoing.get(statement.id) ?? 0)
    const portSize = portMinWidth(fan)
    const box = layoutRichLabel(statement.label, {
      maxWidth: STATEMENT_MAX_WIDTH,
      minWidth: rankdir === 'TB' ? Math.max(60, portSize) : 60,
      minHeight: rankdir === 'LR' ? portSize : 0,
      paddingX: 14,
      paddingY: 9,
      fontSize: 13,
      lineHeight: 19,
    })
    nodes.push({
      id: statement.id,
      role: 'statement',
      kind: statement.kind,
      label: statement.label,
      box,
      w: box.width,
      h: box.height,
      paddingX: box.paddingX,
      paddingY: box.paddingY,
      initialOrder: index,
      dummy: false,
    })
  })
  doc.steps.forEach((step, index) => {
    const evidence = (step.evidence ?? []).map(ref => (
      ref.kind === 'note-block' ? ref.block : `p.${ref.page}`
    ))
    const chipText = evidence.length > 0
      ? `${step.rule}\n证据：${evidence.join(' · ')}`
      : step.rule
    const fan = Math.max(incoming.get(step.id) ?? 0, outgoing.get(step.id) ?? 0)
    const portSize = portMinWidth(fan)
    const box = layoutRichLabel(chipText, {
      maxWidth: STEP_MAX_WIDTH,
      minWidth: rankdir === 'TB' ? Math.max(58, portSize) : 58,
      minHeight: rankdir === 'LR' ? portSize : 0,
      paddingX: 10,
      paddingY: 6,
      fontSize: 11.5,
      lineHeight: 15,
    })
    nodes.push({
      id: step.id,
      role: 'step',
      kind: step.kind,
      rule: step.rule,
      evidence: (step.evidence ?? []).map(ref => (
        ref.kind === 'note-block' ? `note-block:${ref.block}` : `pdf-page:${ref.page}`
      )).join(' '),
      label: step.rule,
      box,
      w: box.width,
      h: box.height,
      paddingX: box.paddingX,
      paddingY: box.paddingY,
      initialOrder: 1000 + index,
      dummy: false,
    })
    step.premises.forEach((premise, at) => {
      edges.push({
        key: `${step.id}:premise:${at}`,
        stepId: step.id,
        role: 'premise',
        from: premise,
        to: step.id,
        dashed: false,
        accent: false,
        order: edges.length,
      })
    })
    edges.push({
      key: `${step.id}:conclusion`,
      stepId: step.id,
      role: 'conclusion',
      from: step.id,
      to: step.conclusion,
      dashed: false,
      accent: false,
      order: edges.length,
    })
    for (const [at, assumption] of (step.discharges ?? []).entries()) {
      edges.push({
        key: `${step.id}:discharge:${at}`,
        stepId: step.id,
        role: 'discharge',
        from: assumption,
        to: step.id,
        dashed: true,
        accent: true,
        order: edges.length,
      })
    }
  })
  return { nodes, edges }
}

/**
 * Assign longest-path ranks and insert dummy nodes for long edges.
 * @param {object[]} sourceNodes - statement and step nodes.
 * @param {object[]} edges - semantic edges.
 * @returns {{ nodes: object[], edges: object[], maxRank: number, layers: object[][], nodeById: Map<string, object>, segOut: Map<string, string[]>, segIn: Map<string, string[]> }} ranked graph.
 */
function buildRankedGraph(sourceNodes, edges) {
  const nodes = sourceNodes.map(node => ({ ...node }))
  const outgoing = new Map(nodes.map(node => [node.id, []]))
  const indegree = new Map(nodes.map(node => [node.id, 0]))
  for (const edge of edges) {
    outgoing.get(edge.from).push(edge.to)
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1)
  }
  const queue = nodes.filter(node => indegree.get(node.id) === 0)
    .sort((a, b) => a.initialOrder - b.initialOrder).map(node => node.id)
  const topological = []
  while (queue.length > 0) {
    const id = queue.shift()
    topological.push(id)
    for (const next of outgoing.get(id)) {
      indegree.set(next, indegree.get(next) - 1)
      if (indegree.get(next) === 0) queue.push(next)
    }
  }
  const rankById = new Map(nodes.map(node => [node.id, 0]))
  for (const id of topological) {
    for (const next of outgoing.get(id)) {
      rankById.set(next, Math.max(rankById.get(next), rankById.get(id) + 1))
    }
  }

  const dummies = []
  let dummySerial = 10000
  for (const [edgeIndex, edge] of edges.entries()) {
    const fromRank = rankById.get(edge.from) ?? 0
    const toRank = rankById.get(edge.to) ?? fromRank
    const chain = [edge.from]
    for (let rank = fromRank + 1; rank < toRank; rank += 1) {
      const dummy = {
        id: `dummy-${edgeIndex}-${rank}`,
        role: 'dummy',
        dummy: true,
        w: 0,
        h: 0,
        initialOrder: dummySerial,
        rank,
      }
      dummySerial += 1
      dummies.push(dummy)
      rankById.set(dummy.id, rank)
      chain.push(dummy.id)
    }
    chain.push(edge.to)
    edge.chain = chain
  }
  nodes.push(...dummies.map(dummy => ({ ...dummy })))
  for (const node of nodes) node.rank = rankById.get(node.id) ?? 0
  const nodeById = new Map(nodes.map(node => [node.id, node]))
  const maxRank = Math.max(0, ...nodes.map(node => node.rank))
  const layers = Array.from({ length: maxRank + 1 }, () => [])
  for (const node of nodes) layers[node.rank].push(node)
  for (const layer of layers) {
    layer.sort((a, b) => a.initialOrder - b.initialOrder
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  }

  // Segment adjacency includes dummy chains; semantic rendering still uses `edges`.
  const segOut = new Map(nodes.map(node => [node.id, []]))
  const segIn = new Map(nodes.map(node => [node.id, []]))
  for (const edge of edges) {
    for (let index = 0; index < edge.chain.length - 1; index += 1) {
      const a = edge.chain[index]
      const b = edge.chain[index + 1]
      segOut.get(a).push(b)
      segIn.get(b).push(a)
    }
  }
  return { nodes, edges, maxRank, layers, nodeById, segOut, segIn }
}

/**
 * Reduce crossings with deterministic barycentre sweeps.
 * @param {object[][]} layers - nodes grouped by rank, ordered.
 * @param {Map<string, string[]>} segIn - incoming segment adjacency.
 * @param {Map<string, string[]>} segOut - outgoing segment adjacency.
 * @returns {void}
 */
function orderLayers(layers, segIn, segOut) {
  const sweep = (layer, neighbours, otherLayer) => {
    const otherPositions = new Map(otherLayer.map((node, index) => [node.id, index]))
    const scored = layer.map((node, index) => {
      const ids = (neighbours.get(node.id) ?? []).filter(id => otherPositions.has(id))
      const barycentre = ids.length === 0
        ? null
        : ids.reduce((sum, id) => sum + otherPositions.get(id), 0) / ids.length
      return { node, index, barycentre }
    })
    scored.sort((a, b) => {
      if (a.barycentre === null && b.barycentre === null) return a.index - b.index
      if (a.barycentre === null) return 1
      if (b.barycentre === null) return -1
      return a.barycentre - b.barycentre || a.index - b.index
    })
    layer.splice(0, layer.length, ...scored.map(item => item.node))
  }
  for (let pass = 0; pass < 4; pass += 1) {
    for (let rank = 1; rank < layers.length; rank += 1) {
      sweep(layers[rank], segIn, layers[rank - 1])
    }
    for (let rank = layers.length - 2; rank >= 0; rank -= 1) {
      sweep(layers[rank], segOut, layers[rank + 1])
    }
  }
}

/**
 * Pool-adjacent-violators isotonic regression for a non-decreasing sequence.
 * @param {number[]} values - desired z values.
 * @returns {number[]} least-squares non-decreasing fit.
 */
function isotonic(values) {
  const blocks = []
  for (const value of values) {
    blocks.push({ sum: value, count: 1 })
    while (blocks.length > 1) {
      const current = blocks[blocks.length - 1]
      const previous = blocks[blocks.length - 2]
      if (previous.sum / previous.count <= current.sum / current.count) break
      previous.sum += current.sum
      previous.count += current.count
      blocks.pop()
    }
  }
  const result = []
  for (const block of blocks) {
    const mean = block.sum / block.count
    for (let index = 0; index < block.count; index += 1) result.push(mean)
  }
  return result
}

/**
 * Place one layer's cross coordinates as close as possible to `desired`,
 * keeping its existing order without overlaps.
 * @param {object[]} layer - ordered nodes.
 * @param {(node: object) => number} sizeOf - cross-axis size of a node.
 * @param {(node: object) => number} desiredOf - desired centre for a node.
 * @param {number} gap - minimum gap between adjacent nodes.
 * @returns {void}
 */
function alignLayer(layer, sizeOf, desiredOf, gap) {
  if (layer.length === 0) return
  const sizes = layer.map(sizeOf)
  const offsets = [0]
  for (let index = 1; index < layer.length; index += 1) {
    offsets.push(offsets[index - 1] + (sizes[index - 1] + sizes[index]) / 2 + gap)
  }
  const fitted = isotonic(layer.map((node, index) => desiredOf(node) - offsets[index]))
  layer.forEach((node, index) => {
    node.cross = fitted[index] + offsets[index]
  })
}

/**
 * Median of a node's neighbours' cross coordinates. The median (rather than
 * the mean) keeps a fan-in target centred on its middle premise, so the middle
 * arrow runs straight down and the outer arrows fan symmetrically into the
 * side ports — the natural shape for "several premises support one conclusion".
 * @param {string[]} neighbourIds - neighbour node ids.
 * @param {Map<string, object>} nodeById - node lookup.
 * @returns {number | null} desired cross coordinate, or null without neighbours.
 */
function medianCross(neighbourIds, nodeById) {
  if (neighbourIds.length === 0) return null
  const values = neighbourIds.map(id => nodeById.get(id).cross).sort((a, b) => a - b)
  const middle = Math.floor(values.length / 2)
  return values.length % 2 === 1
    ? values[middle]
    : (values[middle - 1] + values[middle]) / 2
}

/**
 * Spread a node's ports across its edge, ordered by the other end so no two
 * edges cross just outside the node. A single port sits at the centre.
 * @param {object[]} group - edges on one side of the node.
 * @param {'startOffset'|'endOffset'} key - field to write.
 * @param {(edge: object) => number} otherCrossOf - cross coordinate of the next/previous hop.
 * @param {number} size - node edge length along the cross axis.
 * @returns {void}
 */
function assignPorts(group, key, otherCrossOf, size) {
  if (group.length === 0) return
  group.sort((a, b) => otherCrossOf(a) - otherCrossOf(b) || a.order - b.order)
  const spacing = group.length === 1
    ? 0
    : Math.min(MAX_PORT_SPACING, Math.max(0, size - PORT_MARGIN * 2) / (group.length - 1))
  group.forEach((edge, index) => {
    edge[key] = (index - (group.length - 1) / 2) * spacing
  })
}

/**
 * Build an SVG path from an orthogonal polyline, replacing each right-angle
 * bend with a small quadratic corner. Straight runs stay plain `L` commands.
 * @param {Array<[number, number]>} points - corner points in order.
 * @param {number} radius - maximum corner radius.
 * @returns {string} path data.
 */
function roundedOrthogonalPath(points, radius) {
  if (points.length === 0) return ''
  if (points.length === 1) return `M ${num(points[0][0])} ${num(points[0][1])}`
  let d = `M ${num(points[0][0])} ${num(points[0][1])}`
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]
    const corner = points[index]
    const next = points[index + 1]
    if (next === undefined) {
      d += ` L ${num(corner[0])} ${num(corner[1])}`
      break
    }
    const incoming = unitVector(previous, corner)
    const outgoing = unitVector(corner, next)
    if (incoming === null || outgoing === null) {
      d += ` L ${num(corner[0])} ${num(corner[1])}`
      continue
    }
    const dot = incoming[0] * outgoing[0] + incoming[1] * outgoing[1]
    if (dot > 0.999) {
      d += ` L ${num(corner[0])} ${num(corner[1])}`
      continue
    }
    if (dot < -0.999) {
      d += ` L ${num(corner[0])} ${num(corner[1])}`
      continue
    }
    const inLength = Math.hypot(corner[0] - previous[0], corner[1] - previous[1])
    const outLength = Math.hypot(next[0] - corner[0], next[1] - corner[1])
    const trim = Math.min(radius, inLength / 2, outLength / 2)
    if (trim < 1e-6) {
      d += ` L ${num(corner[0])} ${num(corner[1])}`
      continue
    }
    const before = [corner[0] - incoming[0] * trim, corner[1] - incoming[1] * trim]
    const after = [corner[0] + outgoing[0] * trim, corner[1] + outgoing[1] * trim]
    d += ` L ${num(before[0])} ${num(before[1])} Q ${num(corner[0])} ${num(corner[1])} ${num(after[0])} ${num(after[1])}`
  }
  return d
}

/**
 * Assign screen boxes, ports, lanes and orthogonal paths for every edge.
 *
 * @param {object} graph - result of buildRankedGraph with ordering applied.
 * @param {'TB'|'LR'} rankdir - layer direction.
 * @returns {{ width: number, height: number, edges: object[], nodes: object[], maxRank: number }} geometry.
 */
function placeGraph(graph, rankdir) {
  const { nodes, edges, maxRank, layers, segIn, nodeById } = graph
  const isTB = rankdir === 'TB'
  const gapCross = isTB ? CROSS_GAP_TB : CROSS_GAP_LR
  const crossSize = node => (isTB ? node.w : node.h)
  const rankSize = node => (isTB ? node.h : node.w)
  const rankStartOf = node => (isTB ? node.y : node.x)
  const rankEndOf = node => (isTB ? node.y + node.h : node.x + node.w)

  // 1. Initial cross coordinates: each layer is centred on the widest one.
  const layerWidths = layers.map(layer => (
    layer.reduce((sum, node) => sum + crossSize(node), 0) + gapCross * Math.max(0, layer.length - 1)
  ))
  const widestLayer = Math.max(0, ...layerWidths)
  for (const [rank, layer] of layers.entries()) {
    let crossCursor = (widestLayer - layerWidths[rank]) / 2
    for (const node of layer) {
      const size = crossSize(node)
      node.cross = crossCursor + size / 2
      node.crossSize = size
      crossCursor += size + gapCross
    }
  }

  // 2. Order-preserving top-down sweeps: each rank is centred on the median of
  //    its predecessors, so a fan-in step sits exactly under its middle
  //    premise and the middle arrow stays straight. (Pulling the source layer
  //    back towards the children would re-centre it by total width, which
  //    breaks that alignment when the premises have different widths; sources
  //    keep the balanced initial positions computed above.)
  for (let pass = 0; pass < 2; pass += 1) {
    for (let rank = 1; rank <= maxRank; rank += 1) {
      alignLayer(layers[rank], crossSize, node => (
        medianCross(segIn.get(node.id) ?? [], nodeById) ?? node.cross
      ), gapCross)
    }
  }

  const minCross = Math.min(...nodes.map(node => node.cross - node.crossSize / 2))
  const maxCross = Math.max(...nodes.map(node => node.cross + node.crossSize / 2))
  const shift = PADDING - minCross
  for (const node of nodes) node.cross += shift
  const crossExtent = maxCross - minCross + PADDING * 2

  // 3. Ports: sorted by the other end, evenly spread around the centre.
  const outGroups = new Map(nodes.map(node => [node.id, []]))
  const inGroups = new Map(nodes.map(node => [node.id, []]))
  for (const edge of edges) {
    outGroups.get(edge.chain[0]).push(edge)
    inGroups.get(edge.chain[edge.chain.length - 1]).push(edge)
  }
  for (const node of nodes) {
    if (node.dummy) continue
    const size = crossSize(node)
    assignPorts(outGroups.get(node.id), 'startOffset', edge => nodeById.get(edge.chain[1]).cross, size)
    assignPorts(inGroups.get(node.id), 'endOffset', edge => nodeById.get(edge.chain[edge.chain.length - 2]).cross, size)
  }

  // 4. Every chain step becomes a segment in the gap between two ranks.
  for (const edge of edges) {
    edge.routeSegments = []
    for (let index = 0; index < edge.chain.length - 1; index += 1) {
      const from = nodeById.get(edge.chain[index])
      const to = nodeById.get(edge.chain[index + 1])
      const startCross = from.cross + (index === 0 ? edge.startOffset : 0)
      const endCross = to.cross + (index === edge.chain.length - 2 ? edge.endOffset : 0)
      edge.routeSegments.push({
        gap: from.rank,
        startCross,
        endCross,
        lane: null,
      })
    }
  }

  // 5. One lane per overlapping horizontal run, without sharing a track between
  //    runs that meet. Gap heights grow with the number of lanes they carry.
  const gapSegments = Array.from({ length: maxRank }, () => [])
  for (const edge of edges) {
    for (const segment of edge.routeSegments) {
      if (gapSegments[segment.gap] !== undefined) gapSegments[segment.gap].push(segment)
    }
  }
  const gapHeights = []
  for (const list of gapSegments) {
    const crossing = list
      .filter(segment => Math.abs(segment.endCross - segment.startCross) > 0.5)
      .sort((a, b) => Math.min(a.startCross, a.endCross) - Math.min(b.startCross, b.endCross))
    const laneEnds = []
    for (const segment of crossing) {
      const left = Math.min(segment.startCross, segment.endCross)
      const right = Math.max(segment.startCross, segment.endCross)
      let lane = laneEnds.findIndex(end => end + LANE_GAP <= left)
      if (lane === -1) {
        lane = laneEnds.length
        laneEnds.push(right)
      } else {
        laneEnds[lane] = right
      }
      segment.lane = lane
    }
    const laneCount = laneEnds.length
    gapHeights.push(laneCount === 0
      ? BASE_RANK_GAP
      : Math.max(BASE_RANK_GAP, LANE_TOP_PAD + (laneCount - 1) * LANE_STEP + LANE_BOTTOM_PAD))
  }

  // 6. Rank coordinates: each layer is centred in its thickness; a gap is sized
  //    by the lanes it carries.
  const layerThickness = layers.map(layer => Math.max(0, ...layer.map(rankSize)))
  const layerStart = []
  let cursor = PADDING
  for (let rank = 0; rank <= maxRank; rank += 1) {
    layerStart.push(cursor)
    cursor += layerThickness[rank] + (gapHeights[rank] ?? 0)
  }
  const rankExtent = cursor + PADDING
  const layerCentres = layerStart.map((start, rank) => start + layerThickness[rank] / 2)

  for (const node of nodes) {
    const rankCentre = layerCentres[node.rank]
    const centreX = isTB ? node.cross : rankCentre
    const centreY = isTB ? rankCentre : node.cross
    node.x = centreX - node.w / 2
    node.y = centreY - node.h / 2
    node.cx = centreX
    node.cy = centreY
  }

  // 7. Paths: straight when the two ports align; otherwise out → lane → in,
  //    with rounded corners at every right-angle bend.
  const gapTop = rank => layerStart[rank] + layerThickness[rank]
  for (const edge of edges) {
    const points = []
    const append = point => {
      const last = points[points.length - 1]
      if (last !== undefined && Math.abs(last[0] - point[0]) < 1e-6 && Math.abs(last[1] - point[1]) < 1e-6) return
      points.push(point)
    }
    for (let index = 0; index < edge.chain.length - 1; index += 1) {
      const from = nodeById.get(edge.chain[index])
      const to = nodeById.get(edge.chain[index + 1])
      const segment = edge.routeSegments[index]
      const start = isTB
        ? [segment.startCross, rankEndOf(from)]
        : [rankEndOf(from), segment.startCross]
      const end = isTB
        ? [segment.endCross, rankStartOf(to)]
        : [rankStartOf(to), segment.endCross]
      append(start)
      if (segment.lane === null) {
        append(end)
        continue
      }
      const laneCoord = gapTop(segment.gap) + LANE_TOP_PAD + segment.lane * LANE_STEP
      append(isTB ? [segment.startCross, laneCoord] : [laneCoord, segment.startCross])
      append(isTB ? [segment.endCross, laneCoord] : [laneCoord, segment.endCross])
      append(end)
    }
    edge.points = points
    edge.path = roundedOrthogonalPath(points, CORNER_RADIUS)
    edge.endPoint = points[points.length - 1] ?? [0, 0]
    edge.endDirection = isTB ? [0, 1] : [1, 0]
    edge.startPoint = points[0] ?? [0, 0]
  }

  const width = Math.ceil(isTB ? crossExtent : rankExtent)
  const height = Math.ceil(isTB ? rankExtent : crossExtent)
  return { width, height, edges, nodes, maxRank }
}

/**
 * Render one normalized argument document.
 * @param {object} doc - normalized argument document.
 * @returns {{ svg: string, width: number, height: number }} rendered SVG.
 */
export function renderArgument(doc) {
  const rankdir = doc.layout?.rankdir === 'LR' ? 'LR' : 'TB'
  const collected = collectNodes(doc, rankdir)
  const graph = buildRankedGraph(collected.nodes, collected.edges)
  orderLayers(graph.layers, graph.segIn, graph.segOut)
  const placed = placeGraph(graph, rankdir)

  const usesMath = placed.nodes.some(node => node.dummy !== true && node.box?.math === true)

  const edgeBody = placed.edges.map(edge => {
    const color = edge.accent ? COLORS.accent : COLORS.edge
    const dash = edge.dashed ? ' stroke-dasharray="5 4"' : ''
    return `<g data-mi-edge="${escapeXml(edge.key)}" data-mi-step="${escapeXml(edge.stepId)}" data-mi-role="${edge.role}" data-mi-from="${escapeXml(edge.from)}" data-mi-to="${escapeXml(edge.to)}">`
      + `<path d="${edge.path}" fill="none" stroke="${color}" stroke-width="1.35" stroke-linecap="round"${dash}/>`
      + arrowHead(edge.endPoint, edge.endDirection, { color, length: 7.5, halfWidth: 3.2 })
      + '</g>'
  }).join('')

  const nodeBody = placed.nodes.filter(node => !node.dummy).map(node => {
    const label = richLabelMarkup(node.box, {
      x: node.x + node.paddingX,
      top: node.y + (node.h - node.box.height) / 2 + node.paddingY,
      width: node.w - node.paddingX * 2,
      height: node.box.textHeight,
      fill: COLORS.ink,
      align: 'center',
    })
    if (node.role === 'statement') {
      const style = STATEMENT_STYLE[node.kind] ?? STATEMENT_STYLE.claim
      const rect = roundedRect({
        x: node.x,
        y: node.y,
        width: node.w,
        height: node.h,
        radius: 7,
        fill: style.fill,
        stroke: style.stroke,
        strokeWidth: node.kind === 'goal' ? 1.7 : 1.2,
        extra: node.kind === 'assumption' ? 'stroke-dasharray="4 3"' : undefined,
      })
      return `<g class="mi-statement" data-mi-id="${escapeXml(node.id)}" data-mi-role="statement" data-mi-kind="${escapeXml(node.kind)}">${rect}${label}</g>`
    }
    const evidenceAttr = node.evidence === '' ? '' : ` data-mi-evidence="${escapeXml(node.evidence)}"`
    const rect = roundedRect({
      x: node.x,
      y: node.y,
      width: node.w,
      height: node.h,
      radius: Math.min(11, node.h / 2),
      fill: COLORS.accentFill,
      stroke: COLORS.accent,
      strokeWidth: 1.25,
    })
    return `<g class="mi-step" data-mi-step="${escapeXml(node.id)}" data-mi-role="step" data-mi-step-kind="${escapeXml(node.kind)}"${evidenceAttr}>${rect}${label}</g>`
  }).join('')

  const goal = doc.statements.find(statement => statement.id === doc.target)
  const desc = `论证图：${doc.statements.length} 个命题，${doc.steps.length} 个推理步骤；目标：${goal?.label ?? ''}`
  const svg = svgDocument({
    width: placed.width,
    height: placed.height,
    title: doc.title,
    desc,
    kind: 'argument',
    id: doc.id,
    schema: ILLUSTRATION_SCHEMA_VERSION,
    head: usesMath ? mathStyleElement() : '',
    body: `<g data-mi-layer="edges">${edgeBody}</g><g data-mi-layer="nodes">${nodeBody}</g>`,
  })
  return { svg, width: placed.width, height: placed.height }
}
