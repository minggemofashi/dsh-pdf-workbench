/**
 * Small SVG toolkit shared by the figure renderers.
 *
 * The output is deliberately plain: lines, paths, circles, polygons and text —
 * the subset both browsers and Typst's SVG rasterizer render identically. No
 * <marker>, no <style>, no filters, so a figure that looks right in the chat is
 * the same file later embedded in a PDF.
 *
 * @module math-figure/svg
 */

/** Ink, accent and fill used by every figure; changing them here changes all. */
export const STYLE = {
  ink: '#1f2933',
  accent: '#b03a48',
  fill: '#e8f0fb',
  guide: '#8a94a6',
}

/** Serif stack: math labels read as text, not as a UI caption. */
export const FONT = "Cambria, 'Times New Roman', serif"

/**
 * Escape text content and attribute values.
 * @param {unknown} value - raw text.
 * @returns {string} XML-safe text.
 */
export function escapeXml(value) {
  return String(value)
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&apos;')
}

/**
 * Format a coordinate without exponent noise.
 * @param {number} value - number.
 * @returns {string} at most two decimals.
 */
export function num(value) {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

/**
 * A text element; italic when the label is a single Latin letter (the usual
 * point/variable convention), upright otherwise (Chinese labels, words).
 * @param {{ x: number, y: number, text: string, size?: number, anchor?: 'start'|'middle'|'end', italic?: boolean, color?: string }} options - text.
 * @returns {string} SVG markup.
 */
export function textElement(options) {
  const size = options.size ?? 13
  const latin = /^[A-Za-z]$/u.test(options.text)
  const italic = options.italic ?? latin
  const anchor = options.anchor ?? 'start'
  return (
    `<text x="${num(options.x)}" y="${num(options.y)}" font-family="${FONT}"` +
    ` font-size="${num(size)}"${italic ? ' font-style="italic"' : ''}` +
    ` text-anchor="${anchor}" fill="${options.color ?? STYLE.ink}">${escapeXml(options.text)}</text>`
  )
}

/**
 * A polyline/path from points.
 * @param {Array<[number, number]>} points - screen points.
 * @param {{ close?: boolean, stroke?: string, width?: number, fill?: string, dashed?: boolean }} options - stroke options.
 * @returns {string} SVG markup.
 */
export function pathFrom(points, options = {}) {
  if (points.length === 0) return ''
  const head = points[0]
  const rest = points.slice(1).map(point => `L ${num(point[0])} ${num(point[1])}`).join(' ')
  const close = options.close === true ? ' Z' : ''
  const fill = options.fill === undefined || options.fill === 'none' ? 'none' : options.fill
  const dash = options.dashed === true ? ' stroke-dasharray="6 4"' : ''
  return (
    `<path d="M ${num(head[0])} ${num(head[1])}${rest === '' ? '' : ` ${rest}`}${close}"` +
    ` fill="${fill}" stroke="${options.stroke ?? STYLE.ink}" stroke-width="${num(options.width ?? 1.2)}"${dash}/>`
  )
}

/**
 * Wrap figure content in a stand-alone SVG document.
 * @param {{ width: number, height: number, body: string }} options - canvas and content.
 * @returns {string} the SVG document.
 */
export function svgDocument(options) {
  const { width, height, body } = options
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}" height="${num(height)}"` +
    ` viewBox="0 0 ${num(width)} ${num(height)}">` +
    `<rect x="0" y="0" width="${num(width)}" height="${num(height)}" fill="#ffffff"/>` +
    body +
    '</svg>'
  )
}
