/**
 * Argument graph → layered SVG.
 *
 * Statements are statement boxes; inference steps are compact rule chips. A
 * step with k premises is a hyperedge: k arrows enter the chip, one arrow
 * leaves for the conclusion, and a discharge step adds a dashed assumption
 * arrow. Layout is a deterministic Sugiyama-style pass (longest-path ranks,
 * barycentre ordering, order-preserving coordinate alignment), implemented
 * here without any graph-layout dependency.
 *
 * @module math-figure/illustration/argument
 */
import { escapeXml, num } from '../svg.js'
import { ILLUSTRATION_SCHEMA_VERSION } from './schema.js'
import { layoutTextBox } from './text.js'
import { COLORS, arrowHead, roundedRect, svgDocument, textBlock, unitVector } from './svg-kit.js'

const PADDING = 24
const RANK_GAP_TB = 32
const RANK_GAP_LR = 40
const CROSS_GAP_TB = 24
const CROSS_GAP_LR = 16

const STATEMENT_STYLE = Object.freeze({
  given: { fill: COLORS.givenFill, stroke: COLORS.givenStroke, weight: 400 },
  assumption: { fill: COLORS.assumptionFill, stroke: COLORS.assumptionStroke, weight: 400 },
  claim: { fill: COLORS.claimFill, stroke: COLORS.claimStroke, weight: 400 },
  goal: { fill: COLORS.goalFill, stroke: COLORS.goalStroke, weight: 600 },
})

/**
 * Build the layout nodes from normalized statements and steps.
 * @param {object} doc - normalized argument document.
 * @returns {{ nodes: object[], edges: object[] }} nodes and semantic edges.
 */
function collectNodes(doc) {
  const nodes = []
  const edges = []
  doc.statements.forEach((statement, index) => {
    const box = layoutTextBox(statement.label, {
      maxWidth: 226,
      minWidth: 56,
      paddingX: 13,
      paddingY: 9,
      fontSize: 13,
      lineHeight: 19,
    })
    nodes.push({
      id: statement.id,
      role: 'statement',
      kind: statement.kind,
      label: statement.label,
      lines: box.lines,
      fontSize: box.fontSize,
      lineHeight: box.lineHeight,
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
    const box = layoutTextBox(chipText, {
      maxWidth: 178,
      minWidth: 30,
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
      lines: box.lines,
      fontSize: box.fontSize,
      lineHeight: box.lineHeight,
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
 * @returns {{ nodes: object[], edges: object[], maxRank: number, layers: object[][] }} ranked graph.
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
 * Assign screen boxes and route every semantic edge through its dummy chain.
 * @param {object} graph - result of buildRankedGraph with ordering applied.
 * @param {'TB'|'LR'} rankdir - layer direction.
 * @returns {{ width: number, height: number, edges: object[], nodes: object[], maxRank: number }} geometry.
 */
function placeGraph(graph, rankdir) {
  const { nodes, edges, maxRank, layers, segOut, segIn, nodeById } = graph
  const gapRank = rankdir === 'TB' ? RANK_GAP_TB : RANK_GAP_LR
  const gapCross = rankdir === 'TB' ? CROSS_GAP_TB : CROSS_GAP_LR
  const crossSize = node => (rankdir === 'TB' ? node.w : node.h)
  const rankSize = node => (rankdir === 'TB' ? node.h : node.w)

  const layerThickness = layers.map(layer => Math.max(0, ...layer.map(rankSize)))
  const layerCentres = []
  let rankCursor = PADDING
  for (let rank = 0; rank <= maxRank; rank += 1) {
    layerCentres.push(rankCursor + layerThickness[rank] / 2)
    rankCursor += layerThickness[rank] + gapRank
  }
  const rankExtent = rankCursor - gapRank + PADDING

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

  for (let pass = 0; pass < 2; pass += 1) {
    for (let rank = 1; rank <= maxRank; rank += 1) {
      alignLayer(layers[rank], crossSize, node => {
        const neighbours = segIn.get(node.id) ?? []
        if (neighbours.length === 0) return node.cross
        return neighbours.reduce((sum, id) => sum + nodeById.get(id).cross, 0) / neighbours.length
      }, gapCross)
    }
    for (let rank = maxRank - 1; rank >= 0; rank -= 1) {
      alignLayer(layers[rank], crossSize, node => {
        const neighbours = segOut.get(node.id) ?? []
        if (neighbours.length === 0) return node.cross
        return neighbours.reduce((sum, id) => sum + nodeById.get(id).cross, 0) / neighbours.length
      }, gapCross)
    }
  }

  const minCross = Math.min(...nodes.map(node => node.cross - node.crossSize / 2))
  const maxCross = Math.max(...nodes.map(node => node.cross + node.crossSize / 2))
  const shift = PADDING - minCross
  for (const node of nodes) node.cross += shift
  const crossExtent = maxCross - minCross + PADDING * 2

  for (const node of nodes) {
    const rankCentre = layerCentres[node.rank]
    const centreX = rankdir === 'TB' ? node.cross : rankCentre
    const centreY = rankdir === 'TB' ? rankCentre : node.cross
    node.x = centreX - node.w / 2
    node.y = centreY - node.h / 2
    node.cx = centreX
    node.cy = centreY
  }

  for (const edge of edges) {
    edge.startNode = nodeById.get(edge.chain[0])
    edge.endNode = nodeById.get(edge.chain[edge.chain.length - 1])
    edge.mids = edge.chain.slice(1, -1).map(id => nodeById.get(id))
  }

  const outgoing = new Map(nodes.map(node => [node.id, []]))
  const incoming = new Map(nodes.map(node => [node.id, []]))
  for (const edge of edges) {
    outgoing.get(edge.startNode.id).push(edge)
    incoming.get(edge.endNode.id).push(edge)
  }
  const portOffsets = (group, key, sideOf, otherCrossOf) => {
    group.sort((a, b) => otherCrossOf(a) - otherCrossOf(b) || a.order - b.order)
    const usable = Math.max(0, (sideOf(group) ?? 0) - 18)
    group.forEach((edge, index) => {
      edge[key] = group.length === 1
        ? 0
        : -usable / 2 + (usable * index) / (group.length - 1)
    })
  }
  for (const node of nodes) {
    if (node.dummy) continue
    const out = outgoing.get(node.id)
    const inn = incoming.get(node.id)
    portOffsets(out, 'startOffset',
      () => (rankdir === 'TB' ? node.w : node.h),
      edge => (edge.mids.length > 0 ? edge.mids[0].cross : edge.endNode.cross))
    portOffsets(inn, 'endOffset',
      () => (rankdir === 'TB' ? node.w : node.h),
      edge => (edge.mids.length > 0 ? edge.mids[edge.mids.length - 1].cross : edge.startNode.cross))
  }

  for (const edge of edges) {
    const start = edge.startNode
    const end = edge.endNode
    const startPoint = rankdir === 'TB'
      ? [start.cx + edge.startOffset, start.y + start.h]
      : [start.x + start.w, start.cy + edge.startOffset]
    const endPoint = rankdir === 'TB'
      ? [end.cx + edge.endOffset, end.y]
      : [end.x, end.cy + edge.endOffset]
    const points = [startPoint, ...edge.mids.map(node => [node.cx, node.cy]), endPoint]
    let d = ''
    let lastControl = null
    for (let index = 0; index < points.length - 1; index += 1) {
      const a = points[index]
      const b = points[index + 1]
      const c1 = rankdir === 'TB'
        ? [a[0], a[1] + (b[1] - a[1]) * 0.45]
        : [a[0] + (b[0] - a[0]) * 0.45, a[1]]
      const c2 = rankdir === 'TB'
        ? [b[0], b[1] - (b[1] - a[1]) * 0.45]
        : [b[0] - (b[0] - a[0]) * 0.45, b[1]]
      d += `${index === 0 ? `M ${num(a[0])} ${num(a[1])}` : ''} C ${num(c1[0])} ${num(c1[1])} ${num(c2[0])} ${num(c2[1])} ${num(b[0])} ${num(b[1])}`
      lastControl = c2
    }
    edge.path = d
    edge.endPoint = endPoint
    edge.endDirection = unitVector(lastControl, endPoint) ?? [0, 1]
  }

  const width = Math.ceil((rankdir === 'TB' ? crossExtent : rankExtent))
  const height = Math.ceil((rankdir === 'TB' ? rankExtent : crossExtent))
  return { width, height, edges, nodes, maxRank }
}

/**
 * Render one normalized argument document.
 * @param {object} doc - normalized argument document.
 * @returns {{ svg: string, width: number, height: number }} rendered SVG.
 */
export function renderArgument(doc) {
  const rankdir = doc.layout?.rankdir === 'LR' ? 'LR' : 'TB'
  const collected = collectNodes(doc)
  const graph = buildRankedGraph(collected.nodes, collected.edges)
  orderLayers(graph.layers, graph.segIn, graph.segOut)
  const placed = placeGraph(graph, rankdir)

  const edgeBody = placed.edges.map(edge => {
    const color = edge.accent ? COLORS.accent : COLORS.edge
    const dash = edge.dashed ? ' stroke-dasharray="5 4"' : ''
    return `<g data-mi-edge="${escapeXml(edge.key)}" data-mi-step="${escapeXml(edge.stepId)}" data-mi-role="${edge.role}" data-mi-from="${escapeXml(edge.from)}" data-mi-to="${escapeXml(edge.to)}">`
      + `<path d="${edge.path}" fill="none" stroke="${color}" stroke-width="1.35" stroke-linecap="round"${dash}/>`
      + arrowHead(edge.endPoint, edge.endDirection, { color, length: 7.5, halfWidth: 3.2 })
      + '</g>'
  }).join('')

  const nodeBody = placed.nodes.filter(node => !node.dummy).map(node => {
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
      const text = textBlock({
        x: node.cx,
        top: node.y + node.paddingY,
        lines: node.lines,
        fontSize: node.fontSize,
        lineHeight: node.lineHeight,
        fill: COLORS.ink,
        fontWeight: style.weight,
      })
      return `<g class="mi-statement" data-mi-id="${escapeXml(node.id)}" data-mi-role="statement" data-mi-kind="${escapeXml(node.kind)}">${rect}${text}</g>`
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
    const text = textBlock({
      x: node.cx,
      top: node.y + node.paddingY,
      lines: node.lines,
      fontSize: node.fontSize,
      lineHeight: node.lineHeight,
      fill: COLORS.ink,
    })
    return `<g class="mi-step" data-mi-step="${escapeXml(node.id)}" data-mi-role="step" data-mi-step-kind="${escapeXml(node.kind)}"${evidenceAttr}>${rect}${text}</g>`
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
    body: `<g data-mi-layer="edges">${edgeBody}</g><g data-mi-layer="nodes">${nodeBody}</g>`,
  })
  return { svg, width: placed.width, height: placed.height }
}
