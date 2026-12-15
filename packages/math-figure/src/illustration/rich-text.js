/**
 * Math-aware label layout for the illustration renderers.
 *
 * A label without math is laid out exactly as before (`layoutTextBox`) and is
 * still drawn as SVG `<text>` with the system font stack, so old documents
 * render byte-for-byte as they did. A label that contains `$…$` / `$$…$$` gets
 * a deterministic line layout (mixed text is measured with `text.js`, math with
 * `math-measure.js`) and is drawn as KaTeX HTML inside an SVG `<foreignObject>`.
 * Every line has a fixed height computed from KaTeX's own struts, so tall
 * formulas never overlap the next line. Widths carry a small safety margin;
 * a little error only uses the node's padding and can never touch a border.
 *
 * @module math-figure/illustration/rich-text
 */
import { escapeXml, num } from '../svg.js'
import { layoutTextBox, measureText } from './text.js'
import { FONT_STACK, textBlock } from './svg-kit.js'
import { mathExtents, MATH_SCALE, mathStyleSheet, renderMathHtml, splitLabel } from './math-text.js'
import { estimateMathWidth } from './math-measure.js'

/** CJK, Hangul, fullwidth forms and the supplementary ideograph planes. */
const WIDE_CHARACTER = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]|[\u{20000}-\u{3FFFD}]/u

/** Estimated math widths are biased slightly wide so text never clips. */
const MATH_SAFETY = 1.05
const MATH_SLACK_PX = 2

/**
 * Split a text run into breakable atoms: CJK characters are single units,
 * Latin runs stay together, whitespace becomes one collapsible `space` atom and
 * a newline is a hard `break`.
 * @param {string} text - plain text run.
 * @param {number} fontSize - label font size in px.
 * @returns {Array<{kind: 'text'|'space'|'break', text?: string, width?: number}>} atoms.
 */
function textAtoms(text, fontSize) {
  const atoms = []
  let word = ''
  const flush = () => {
    if (word !== '') {
      atoms.push({ kind: 'text', text: word, width: measureText(word, fontSize) })
      word = ''
    }
  }
  for (const char of text) {
    if (char === '\n') {
      flush()
      atoms.push({ kind: 'break' })
    } else if (/\s/u.test(char)) {
      flush()
      atoms.push({ kind: 'space' })
    } else if (WIDE_CHARACTER.test(char)) {
      flush()
      atoms.push({ kind: 'text', text: char, width: measureText(char, fontSize) })
    } else {
      word += char
    }
  }
  flush()
  return atoms
}

/**
 * Break a too-wide Latin run at code-point boundaries so it cannot overflow.
 * @param {{ kind: 'text', text: string, width: number }} atom - source atom.
 * @param {number} limit - content width in px.
 * @param {number} fontSize - label font size in px.
 * @returns {Array<{kind: 'text', text: string, width: number}>} fitting pieces.
 */
function splitWideTextAtom(atom, limit, fontSize) {
  if (atom.width <= limit || [...atom.text].length <= 1) return [atom]
  const pieces = []
  let current = ''
  let width = 0
  for (const char of atom.text) {
    const advance = measureText(char, fontSize)
    if (current !== '' && width + advance > limit) {
      pieces.push({ kind: 'text', text: current, width })
      current = char
      width = advance
    } else {
      current += char
      width += advance
    }
  }
  if (current !== '') pieces.push({ kind: 'text', text: current, width })
  return pieces
}

/**
 * Lay out a label that may contain inline/display TeX.
 *
 * @param {string} text - label text, possibly with `$…$` / `$$…$$`.
 * @param {{ maxWidth: number, minWidth?: number, minHeight?: number, paddingX?: number, paddingY?: number, fontSize?: number, lineHeight?: number }} options - box style (same as `layoutTextBox`).
 * @returns {object} box metrics. Plain labels return the legacy `layoutTextBox` shape plus `math:false`; math labels add `math:true`, `layoutLines` and per-line heights.
 */
export function layoutRichLabel(text, options) {
  const parsed = splitLabel(text)
  if (!parsed.hasMath || parsed.error !== null) {
    // With no math, `\$` is the only escape: render it as a literal dollar.
    const plainText = parsed.error !== null
      ? text
      : parsed.segments.map(segment => (segment.type === 'text' ? segment.value : '')).join('')
    const box = layoutTextBox(plainText, options)
    return {
      ...box,
      math: false,
      lineHeights: box.lines.map(() => box.lineHeight),
    }
  }
  const fontSize = options.fontSize ?? 13
  const lineHeight = options.lineHeight ?? Math.round(fontSize * 1.42)
  const paddingX = options.paddingX ?? 11
  const paddingY = options.paddingY ?? 8
  const maxWidth = Math.max(12, options.maxWidth)
  const minWidth = options.minWidth ?? 0
  const minHeight = options.minHeight ?? 0
  const contentWidth = Math.max(8, maxWidth - paddingX * 2)
  const spaceWidth = measureText(' ', fontSize)

  // 1. Atoms: plain text runs, inline math, display math, spaces and breaks.
  const atoms = []
  for (const segment of parsed.segments) {
    if (segment.type === 'text') {
      for (const atom of textAtoms(segment.value, fontSize)) {
        if (atom.kind === 'text') atoms.push(...splitWideTextAtom(atom, contentWidth, fontSize))
        else atoms.push(atom)
      }
    } else {
      const estimated = estimateMathWidth(segment.tex, segment.display, fontSize)
      atoms.push({
        kind: segment.display ? 'display' : 'math',
        tex: segment.tex,
        width: segment.display ? estimated * MATH_SAFETY + MATH_SLACK_PX : estimated * MATH_SAFETY + MATH_SLACK_PX,
      })
    }
  }

  // 2. Greedy line breaking. Only math atoms are atomic; display math gets its
  //    own centred block line. Long Latin runs were pre-split above.
  const rawLines = []
  let current = []
  let currentWidth = 0
  let pendingSpace = false
  const pushCurrent = force => {
    if (current.length === 0 && force !== true) return
    rawLines.push({ kind: 'text', atoms: current })
    current = []
    currentWidth = 0
    pendingSpace = false
  }
  for (const atom of atoms) {
    if (atom.kind === 'space') {
      if (current.length > 0) pendingSpace = true
      continue
    }
    if (atom.kind === 'break') {
      pushCurrent(true)
      continue
    }
    if (atom.kind === 'display') {
      pushCurrent(false)
      rawLines.push({ kind: 'display', atoms: [atom] })
      pendingSpace = false
      continue
    }
    const gap = current.length > 0 && pendingSpace ? spaceWidth : 0
    if (current.length > 0 && currentWidth + gap + atom.width > contentWidth + 1e-6) {
      pushCurrent(false)
    }
    const spaceBefore = current.length > 0 && pendingSpace
    current.push({ ...atom, spaceBefore })
    currentWidth += (spaceBefore ? spaceWidth : 0) + atom.width
    pendingSpace = false
  }
  pushCurrent(false)
  if (rawLines.length === 0) rawLines.push({ kind: 'text', atoms: [] })

  // 3. Render each formula once, derive line heights from KaTeX's struts and
  //    recompute exact estimated line widths.
  const layoutLines = []
  for (const line of rawLines) {
    if (line.kind === 'display') {
      const atom = line.atoms[0]
      const html = renderMathHtml(atom.tex, true)
      const extents = mathExtents(html)
      const height = Math.ceil(extents.totalEm * MATH_SCALE * fontSize) + 4
      layoutLines.push({ kind: 'display', width: atom.width, height, html, tex: atom.tex })
      continue
    }
    let height = lineHeight
    let width = 0
    const items = []
    for (const atom of line.atoms) {
      if (items.length > 0 && atom.spaceBefore) {
        items.push({ type: 'space' })
        width += spaceWidth
      }
      if (atom.kind === 'text') {
        items.push({ type: 'text', text: atom.text })
        width += atom.width
      } else {
        const html = renderMathHtml(atom.tex, false)
        const extents = mathExtents(html)
        height = Math.max(height, Math.ceil(extents.totalEm * MATH_SCALE * fontSize) + 2)
        items.push({ type: 'math', html })
        width += atom.width
      }
    }
    layoutLines.push({ kind: 'text', width, height, items })
  }

  const lineWidths = layoutLines.map(line => line.width)
  const lineHeights = layoutLines.map(line => line.height)
  const longest = Math.max(0, ...lineWidths)
  const textHeight = lineHeights.reduce((sum, value) => sum + value, 0)
  // A formula may be wider than maxWidth: widen the box rather than clip it.
  const width = Math.max(minWidth, Math.ceil(longest + paddingX * 2 + 1e-6))
  const height = Math.max(minHeight, textHeight + paddingY * 2)
  return {
    width,
    height,
    fontSize,
    lineHeight,
    paddingX,
    paddingY,
    textHeight,
    lines: layoutLines.map(line => (
      line.kind === 'display'
        ? `$$${line.tex}$$`
        : line.items.map(item => (item.type === 'text' ? item.text : item.type === 'space' ? ' ' : item.html.replace(/<[^>]*>/gu, ''))).join('')
    )),
    lineWidths,
    lineHeights,
    math: true,
    layoutLines,
  }
}

/**
 * Build the HTML for one math-containing label. The root carries its own
 * colour, font stack, size and line height so it is independent of the host
 * page (inline workbench preview) and of the dark theme.
 * @param {object} box - result of `layoutRichLabel` with `math:true`.
 * @param {{ fill?: string, fontWeight?: number, align?: 'center'|'start', fontFamily?: string }} [options] - paint options.
 * @returns {string} XHTML fragment for a foreignObject.
 */
export function renderRichLabelHtml(box, options = {}) {
  const fill = options.fill ?? '#1f2933'
  const fontWeight = options.fontWeight ?? 400
  const align = options.align ?? 'center'
  const fontFamily = options.fontFamily ?? FONT_STACK
  const rootStyle = [
    'display:block',
    'margin:0',
    'padding:0',
    `color:${fill}`,
    `font-family:${fontFamily}`,
    `font-size:${num(box.fontSize)}px`,
    `line-height:${num(box.lineHeight)}px`,
    `font-weight:${num(fontWeight)}`,
    'font-style:normal',
    `text-align:${align}`,
    'white-space:normal',
    'letter-spacing:normal',
    'word-spacing:normal',
  ].join(';')
  const parts = []
  for (const line of box.layoutLines) {
    if (line.kind === 'display') {
      parts.push(`<div class="mi-math-line mi-math-display" style="height:${num(line.height)}px;line-height:${num(line.height)}px;white-space:nowrap;">${line.html}</div>`)
      continue
    }
    let inner = ''
    for (const item of line.items) {
      if (item.type === 'text') inner += escapeXml(item.text)
      else if (item.type === 'space') inner += ' '
      else inner += item.html
    }
    parts.push(`<div class="mi-math-line" style="height:${num(line.height)}px;line-height:${num(line.height)}px;white-space:nowrap;">${inner}</div>`)
  }
  return `<div xmlns="http://www.w3.org/1999/xhtml" class="mi-math" style="${rootStyle}">${parts.join('')}</div>`
}

/**
 * Render one label into SVG markup: legacy `<text>` for plain labels, an HTML
 * `<foreignObject>` for labels containing math. `x` is the left edge of the
 * label's content area and `top` its top edge; the caller supplies the content
 * width/height (box minus padding).
 *
 * @param {object} box - result of `layoutRichLabel`.
 * @param {{ x: number, top: number, width: number, height: number, fill: string, fontWeight?: number, align?: 'center'|'start' }} options - placement/paint.
 * @returns {string} SVG markup.
 */
export function richLabelMarkup(box, options) {
  const align = options.align ?? 'center'
  if (box.math !== true) {
    return textBlock({
      x: align === 'center' ? options.x + options.width / 2 : options.x,
      top: options.top,
      lines: box.lines,
      fontSize: box.fontSize,
      lineHeight: box.lineHeight,
      fill: options.fill,
      fontWeight: options.fontWeight ?? 400,
      anchor: align === 'center' ? 'middle' : 'start',
    })
  }
  const html = renderRichLabelHtml(box, {
    fill: options.fill,
    fontWeight: options.fontWeight ?? 400,
    align,
  })
  return `<foreignObject x="${num(options.x)}" y="${num(options.top)}" width="${num(options.width)}" height="${num(options.height)}" data-mi-role="math-label">${html}</foreignObject>`
}

/**
 * The style carrier for a figure that contains math: one zero-impact
 * foreignObject whose HTML `<style>` holds the scoped KaTeX CSS and the
 * base64 WOFF2 fonts. It is emitted once per SVG. It lives inside the HTML
 * context of a foreignObject on purpose: Chromium's SVG-image renderer does
 * not take `@font-face` declarations from the embedding page, but it does
 * honour data-URL fonts declared inside the SVG's own HTML subtree.
 * @returns {string} SVG foreignObject markup.
 */
export function mathStyleElement() {
  return `<foreignObject x="0" y="0" width="1" height="1" data-mi-layer="math-style" pointer-events="none" aria-hidden="true"><div xmlns="http://www.w3.org/1999/xhtml"><style>${mathStyleSheet()}</style></div></foreignObject>`
}
