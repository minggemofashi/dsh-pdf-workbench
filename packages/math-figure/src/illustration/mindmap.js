/**
 * Chapter mind map → horizontal tidy tree SVG.
 *
 * The flat `nodes` array carries the tree through `parent`; sibling order is
 * array order. Each subtree owns a vertical band, so subtrees never overlap and
 * the algorithm is linear. Columns are sized by the widest node at each depth.
 * Note-block refs are rendered as a small footer and as semantic attributes —
 * they are never expanded into copied note text here.
 *
 * @module math-figure/illustration/mindmap
 */
import { escapeXml, num } from '../svg.js'
import { ILLUSTRATION_SCHEMA_VERSION } from './schema.js'
import { wrapText } from './text.js'
import { layoutRichLabel, mathStyleElement, richLabelMarkup } from './rich-text.js'
import { COLORS, roundedRect, svgDocument, textBlock } from './svg-kit.js'

const PADDING = 26
const H_GAP = 46
const V_GAP = 14
const FOOTER_FONT = 10
const FOOTER_LINE = 14

const KIND_STYLE = Object.freeze({
  chapter: Object.freeze({
    fill: '#2f5578', stroke: '#24445f', text: '#ffffff', footer: '#dce8f3',
    weight: 700, fontSize: 15, lineHeight: 21, maxWidth: 252, minWidth: 92,
    paddingX: 15, paddingY: 10, radius: 9,
  }),
  section: Object.freeze({
    fill: '#e7eff8', stroke: '#6b8fb8', text: COLORS.ink, footer: '#4e6580',
    weight: 600, fontSize: 13, lineHeight: 19, maxWidth: 224, minWidth: 72,
    paddingX: 12, paddingY: 8, radius: 8,
  }),
  concept: Object.freeze({
    fill: '#ffffff', stroke: '#a7b4c3', text: COLORS.ink, footer: COLORS.muted,
    weight: 400, fontSize: 12.5, lineHeight: 18, maxWidth: 224, minWidth: 46,
    paddingX: 11, paddingY: 7, radius: 7,
  }),
  definition: Object.freeze({
    fill: '#f1f6fb', stroke: '#88a6c2', text: COLORS.ink, footer: COLORS.muted,
    weight: 400, fontSize: 12.5, lineHeight: 18, maxWidth: 224, minWidth: 46,
    paddingX: 11, paddingY: 7, radius: 7,
  }),
  theorem: Object.freeze({
    fill: '#eaf5ee', stroke: '#4f8a6b', text: COLORS.ink, footer: COLORS.muted,
    weight: 500, fontSize: 12.5, lineHeight: 18, maxWidth: 224, minWidth: 46,
    paddingX: 11, paddingY: 7, radius: 7,
  }),
  lemma: Object.freeze({
    fill: '#eff8f2', stroke: '#6c9b81', text: COLORS.ink, footer: COLORS.muted,
    weight: 400, fontSize: 12.5, lineHeight: 18, maxWidth: 224, minWidth: 46,
    paddingX: 11, paddingY: 7, radius: 7,
  }),
  method: Object.freeze({
    fill: '#fff7e8', stroke: '#c59a4a', text: COLORS.ink, footer: COLORS.muted,
    weight: 400, fontSize: 12.5, lineHeight: 18, maxWidth: 224, minWidth: 46,
    paddingX: 11, paddingY: 7, radius: 7,
  }),
  example: Object.freeze({
    fill: '#f5f1fa', stroke: '#a48bb8', text: COLORS.ink, footer: COLORS.muted,
    weight: 400, fontSize: 12.5, lineHeight: 18, maxWidth: 224, minWidth: 46,
    paddingX: 11, paddingY: 7, radius: 7,
  }),
  pitfall: Object.freeze({
    fill: '#fdf0f0', stroke: '#c66a6a', text: COLORS.ink, footer: COLORS.muted,
    weight: 400, fontSize: 12.5, lineHeight: 18, maxWidth: 224, minWidth: 46,
    paddingX: 11, paddingY: 7, radius: 7,
  }),
})

/**
 * Measure one mind-map node, including its optional note-block footer.
 * @param {object} source - normalized node.
 * @returns {object} node with layout metrics.
 */
function measureNode(source) {
  const style = KIND_STYLE[source.kind] ?? KIND_STYLE.concept
  const label = layoutRichLabel(source.label, {
    maxWidth: style.maxWidth,
    minWidth: style.minWidth,
    paddingX: style.paddingX,
    paddingY: style.paddingY,
    fontSize: style.fontSize,
    lineHeight: style.lineHeight,
  })
  const refs = source.refs ?? []
  let footer = null
  if (refs.length > 0) {
    const visible = refs.slice(0, 2).map(ref => ref.block)
    const text = `注：${visible.join(' · ')}${refs.length > 2 ? ` +${refs.length - 2}` : ''}`
    const lines = wrapText(text, style.maxWidth - style.paddingX * 2, FOOTER_FONT)
    const footerWidth = Math.max(0, ...lines.map(line => line.width))
    footer = {
      text,
      lines: lines.map(line => line.text),
      width: footerWidth,
      height: lines.length * FOOTER_LINE,
    }
  }
  const naturalWidth = Math.max(label.width, footer === null
    ? 0
    : Math.ceil(footer.width + style.paddingX * 2 + 1e-6))
  // A formula wider than the usual cap widens its node instead of being clipped.
  const width = label.math ? naturalWidth : Math.min(style.maxWidth, naturalWidth)
  const labelAreaHeight = style.paddingY + label.textHeight
  const height = labelAreaHeight + style.paddingY + (footer === null ? 0 : 2 + footer.height)
  return {
    ...source,
    style,
    w: width,
    h: height,
    cx: 0,
    cy: 0,
    x: 0,
    y: 0,
    label: {
      box: label,
      lines: label.lines,
      fontSize: label.fontSize,
      lineHeight: label.lineHeight,
      topOffset: style.paddingY,
    },
    footer,
    footerTopOffset: labelAreaHeight + 2,
    children: [],
    depth: 0,
  }
}

/**
 * Render one normalized mind-map document.
 * @param {object} doc - normalized mindmap document.
 * @returns {{ svg: string, width: number, height: number }} rendered SVG.
 */
export function renderMindmap(doc) {
  const nodes = new Map(doc.nodes.map(source => [source.id, measureNode(source)]))
  for (const source of doc.nodes) {
    if (source.parent === null) continue
    nodes.get(source.parent).children.push(nodes.get(source.id))
  }
  const root = nodes.get(doc.root)

  const depths = new Map([[root.id, 0]])
  const queue = [root]
  while (queue.length > 0) {
    const node = queue.shift()
    node.depth = depths.get(node.id) ?? 0
    for (const child of node.children) {
      depths.set(child.id, node.depth + 1)
      queue.push(child)
    }
  }
  const maxDepth = Math.max(0, ...nodes.values().map(node => node.depth))
  const columnWidth = Array.from({ length: maxDepth + 1 }, () => 0)
  for (const node of nodes.values()) {
    columnWidth[node.depth] = Math.max(columnWidth[node.depth], node.w)
  }
  const columnLeft = []
  let cursor = PADDING
  for (let depth = 0; depth <= maxDepth; depth += 1) {
    columnLeft.push(cursor)
    cursor += columnWidth[depth] + H_GAP
  }

  const computeHeight = node => {
    if (node.children.length === 0) {
      node.subtreeHeight = node.h
      return node.subtreeHeight
    }
    const childrenHeight = node.children.reduce((sum, child) => sum + computeHeight(child), 0)
      + V_GAP * (node.children.length - 1)
    node.subtreeHeight = Math.max(node.h, childrenHeight)
    return node.subtreeHeight
  }
  computeHeight(root)

  const place = (node, top) => {
    node.x = columnLeft[node.depth]
    node.y = top + (node.subtreeHeight - node.h) / 2
    node.cx = node.x + node.w / 2
    node.cy = node.y + node.h / 2
    if (node.children.length === 0) return
    const childrenHeight = node.children.reduce((sum, child) => sum + child.subtreeHeight, 0)
      + V_GAP * (node.children.length - 1)
    let childTop = top + (node.subtreeHeight - childrenHeight) / 2
    for (const child of node.children) {
      place(child, childTop)
      childTop += child.subtreeHeight + V_GAP
    }
  }
  place(root, PADDING)

  const width = Math.ceil(Math.max(...nodes.values().map(node => node.x + node.w)) + PADDING)
  const height = Math.ceil(root.subtreeHeight + PADDING * 2)

  const edgeBody = []
  const walkEdges = node => {
    for (const child of node.children) {
      const sx = node.x + node.w
      const sy = node.cy
      const ex = child.x
      const ey = child.cy
      const dx = ex - sx
      const c1 = [sx + dx * 0.45, sy]
      const c2 = [ex - dx * 0.45, ey]
      edgeBody.push(`<path data-mi-edge="${escapeXml(`${node.id}>${child.id}`)}" data-mi-from="${escapeXml(node.id)}" data-mi-to="${escapeXml(child.id)}" d="M ${num(sx)} ${num(sy)} C ${num(c1[0])} ${num(c1[1])} ${num(c2[0])} ${num(c2[1])} ${num(ex)} ${num(ey)}" fill="none" stroke="#8392a5" stroke-width="1.45" stroke-linecap="round"/>`)
      walkEdges(child)
    }
  }
  walkEdges(root)

  const usesMath = [...nodes.values()].some(node => node.label.box.math === true)
  const nodeBody = [...nodes.values()].map(node => {
    const style = node.style
    const rect = roundedRect({
      x: node.x,
      y: node.y,
      width: node.w,
      height: node.h,
      radius: style.radius,
      fill: style.fill,
      stroke: style.stroke,
      strokeWidth: node.kind === 'chapter' ? 1.5 : 1.15,
    })
    const label = richLabelMarkup(node.label.box, {
      x: node.x + style.paddingX,
      top: node.y + node.label.topOffset,
      width: node.w - style.paddingX * 2,
      height: node.label.box.textHeight,
      fill: style.text,
      fontWeight: style.weight,
      align: 'center',
    })
    let footer = ''
    if (node.footer !== null) {
      footer = textBlock({
        x: node.cx,
        top: node.y + node.footerTopOffset,
        lines: node.footer.lines,
        fontSize: FOOTER_FONT,
        lineHeight: FOOTER_LINE,
        fill: style.footer,
      })
    }
    const refs = (node.refs ?? []).map(ref => ref.block).join(' ')
    const refsAttr = refs === '' ? '' : ` data-mi-refs="${escapeXml(refs)}"`
    const parentAttr = node.parent === null ? '' : ` data-mi-parent="${escapeXml(node.parent)}"`
    return `<g data-mi-id="${escapeXml(node.id)}" data-mi-role="node" data-mi-node-kind="${node.kind}"${parentAttr}${refsAttr}>${rect}${label}${footer}</g>`
  }).join('')

  const refCount = doc.nodes.reduce((sum, node) => sum + (node.refs?.length ?? 0), 0)
  const desc = `章节思维导图：${doc.nodes.length} 个节点`
    + (refCount > 0 ? `，${refCount} 处笔记块引用` : '')
  const svg = svgDocument({
    width,
    height,
    title: doc.title,
    desc,
    kind: 'mindmap',
    id: doc.id,
    schema: ILLUSTRATION_SCHEMA_VERSION,
    head: usesMath ? mathStyleElement() : '',
    body: `<g data-mi-layer="edges">${edgeBody.join('')}</g><g data-mi-layer="nodes">${nodeBody}</g>`,
  })
  return { svg, width, height }
}
