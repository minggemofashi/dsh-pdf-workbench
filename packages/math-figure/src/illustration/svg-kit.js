/**
 * Tiny SVG toolkit for the illustration renderers.
 *
 * Output is deliberately plain SVG: shapes, paths, polygons and text with
 * presentation attributes only. No scripts, markers, filters or external URLs.
 * Plain labels stay SVG `<text>` with the system font stack, so old documents
 * never need a font. A document that uses `$…$` math adds one self-contained
 * HTML `<style>` (scoped KaTeX CSS + data-URL WOFF2 fonts) and one
 * `<foreignObject>` per math label; the text itself still all comes from the
 * renderer, never from user HTML.
 *
 * @module math-figure/illustration/svg-kit
 */
import { escapeXml, num } from '../svg.js'

/** System font stack; shared by every label in every illustration. */
export const FONT_STACK = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Segoe UI Symbol', 'Cambria Math', 'Noto Sans CJK SC', 'Microsoft YaHei', 'PingFang SC', Arial, sans-serif"

/** One small palette for all three kinds. Keep it light and print-friendly. */
export const COLORS = Object.freeze({
  bg: '#fffdf9',
  ink: '#1f2933',
  muted: '#667085',
  faint: '#c8d0da',
  edge: '#3e4c59',
  accent: '#b03a48',
  accentFill: '#fff1f0',
  white: '#ffffff',
  givenFill: '#eef4fb',
  givenStroke: '#6b8fb8',
  assumptionFill: '#fff7e6',
  assumptionStroke: '#c18a2d',
  claimFill: '#ffffff',
  claimStroke: '#9aa9ba',
  goalFill: '#e9f5ee',
  goalStroke: '#4a8b6a',
  cellFill: '#edf4fb',
  cellStroke: '#6b8fb8',
})

/**
 * Build a multi-line `<text>` block with explicit `<tspan>` lines.
 * @param {{ x: number, top: number, lines: string[], fontSize?: number, lineHeight?: number, fill?: string, fontWeight?: number, anchor?: 'start'|'middle'|'end', opacity?: number }} options - text geometry.
 * @returns {string} SVG markup.
 */
export function textBlock(options) {
  const fontSize = options.fontSize ?? 13
  const lineHeight = options.lineHeight ?? Math.round(fontSize * 1.42)
  const lines = options.lines.length > 0 ? options.lines : ['']
  const anchor = options.anchor ?? 'middle'
  const x = num(options.x)
  const firstY = options.top + fontSize * 0.82
  const weight = options.fontWeight === undefined || options.fontWeight === 400
    ? ''
    : ` font-weight="${options.fontWeight}"`
  const opacity = options.opacity === undefined || options.opacity === 1
    ? ''
    : ` fill-opacity="${num(options.opacity)}"`
  const spans = lines.map((line, index) => (
    `<tspan x="${x}"${index === 0 ? ` y="${num(firstY)}"` : ` dy="${num(lineHeight)}"`}>${escapeXml(line)}</tspan>`
  )).join('')
  return `<text x="${x}" y="${num(firstY)}" text-anchor="${anchor}" font-size="${num(fontSize)}" fill="${options.fill ?? COLORS.ink}"${weight}${opacity}>${spans}</text>`
}

/**
 * A rounded rectangle.
 * @param {{ x: number, y: number, width: number, height: number, radius?: number, fill?: string, stroke?: string, strokeWidth?: number, extra?: string }} options - geometry and paint.
 * @returns {string} SVG markup.
 */
export function roundedRect(options) {
  const radius = Math.max(0, Math.min(options.radius ?? 6, options.width / 2, options.height / 2))
  const stroke = options.stroke === undefined || options.stroke === 'none'
    ? ' stroke="none"'
    : ` stroke="${options.stroke}" stroke-width="${num(options.strokeWidth ?? 1.2)}"`
  return `<rect x="${num(options.x)}" y="${num(options.y)}" width="${num(options.width)}" height="${num(options.height)}"`
    + ` rx="${num(radius)}" ry="${num(radius)}" fill="${options.fill ?? COLORS.white}"${stroke}${options.extra === undefined ? '' : ` ${options.extra}`}/>`
}

/**
 * Unit direction vector, or null when the points coincide.
 * @param {readonly [number, number]} from - start.
 * @param {readonly [number, number]} to - end.
 * @returns {[number, number] | null} unit vector.
 */
export function unitVector(from, to) {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const length = Math.hypot(dx, dy)
  if (!Number.isFinite(length) || length < 1e-9) return null
  return [dx / length, dy / length]
}

/**
 * Filled triangular arrow head whose tip is at `tip`.
 * @param {readonly [number, number]} tip - arrow tip.
 * @param {readonly [number, number]} direction - unit travel direction at the tip.
 * @param {{ color?: string, length?: number, halfWidth?: number, extra?: string }} [options] - paint options.
 * @returns {string} SVG polygon (empty string when direction is unusable).
 */
export function arrowHead(tip, direction, options = {}) {
  if (!Number.isFinite(direction[0]) || !Number.isFinite(direction[1])
    || (Math.abs(direction[0]) + Math.abs(direction[1])) < 1e-9) return ''
  const length = options.length ?? 8
  const halfWidth = options.halfWidth ?? 3.5
  const [dx, dy] = direction
  const bx = tip[0] - dx * length
  const by = tip[1] - dy * length
  const px = -dy * halfWidth
  const py = dx * halfWidth
  const points = [
    `${num(tip[0])},${num(tip[1])}`,
    `${num(bx + px)},${num(by + py)}`,
    `${num(bx - px)},${num(by - py)}`,
  ].join(' ')
  return `<polygon points="${points}" fill="${options.color ?? COLORS.edge}"${options.extra === undefined ? '' : ` ${options.extra}`}/>`
}

/**
 * A short perpendicular tick used as the tail of hook arrows (↪).
 * @param {readonly [number, number]} start - shaft start.
 * @param {readonly [number, number]} direction - unit direction leaving the start.
 * @param {string} color - stroke colour.
 * @returns {string} SVG path.
 */
export function hookTail(start, direction, color = COLORS.edge) {
  const back = 7
  const side = 5.5
  const tip = [start[0] - direction[0] * back, start[1] - direction[1] * back]
  const normal = [-direction[1], direction[0]]
  const end = [tip[0] + normal[0] * side, tip[1] + normal[1] * side]
  return `<path d="M ${num(tip[0])} ${num(tip[1])} L ${num(end[0])} ${num(end[1])}" fill="none" stroke="${color}" stroke-width="1.3" stroke-linecap="round"/>`
}

/**
 * Clip a ray from a rectangle's centre to the rectangle boundary.
 * @param {{ x: number, y: number, width: number, height: number }} rect - box.
 * @param {number} dx - direction x.
 * @param {number} dy - direction y.
 * @returns {[number, number]} boundary point.
 */
export function boxEdgePoint(rect, dx, dy) {
  const cx = rect.x + rect.width / 2
  const cy = rect.y + rect.height / 2
  const hw = rect.width / 2
  const hh = rect.height / 2
  const tx = Math.abs(dx) < 1e-9 ? Number.POSITIVE_INFINITY : hw / Math.abs(dx)
  const ty = Math.abs(dy) < 1e-9 ? Number.POSITIVE_INFINITY : hh / Math.abs(dy)
  const t = Math.min(tx, ty)
  return [cx + dx * t, cy + dy * t]
}

/**
 * Wrap a complete drawing in a standalone SVG document.
 * @param {{ width: number, height: number, title: string, desc: string, kind: string, id: string, schema: string, body: string, head?: string }} options - document parts; `head` is renderer-generated style/carrier markup placed after the background.
 * @returns {string} complete SVG markup.
 */
export function svgDocument(options) {
  const width = Math.max(1, Math.round(options.width))
  const height = Math.max(1, Math.round(options.height))
  const safe = options.id.replace(/[^A-Za-z0-9_-]/gu, '-')
  const titleId = `mi-title-${safe}`
  const descId = `mi-desc-${safe}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="${titleId} ${descId}" data-mi-schema="${escapeXml(options.schema)}" data-mi-kind="${escapeXml(options.kind)}" data-mi-id="${escapeXml(options.id)}">`
    + `<title id="${titleId}">${escapeXml(options.title)}</title>`
    + `<desc id="${descId}">${escapeXml(options.desc)}</desc>`
    + `<rect x="0" y="0" width="${width}" height="${height}" fill="${COLORS.bg}"/>`
    + (options.head ?? '')
    + `<g font-family="${FONT_STACK}" data-mi-layer="content">${options.body}</g>`
    + '</svg>'
}
