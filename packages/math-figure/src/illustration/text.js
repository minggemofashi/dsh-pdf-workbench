/**
 * Deterministic plain-text measurement and wrapping.
 *
 * This module measures and wraps the plain-text parts of a label. The
 * approximate em widths below are deliberately simple and identical in browser
 * and Node: CJK/fullwidth glyphs are 1em, Latin is 0.58em, spaces are narrower,
 * and other symbols are 0.68em. Labels that contain `$…$` / `$$…$$` mix these
 * widths with `math-measure.js`; layout never depends on DOM measurements.
 *
 * @module math-figure/illustration/text
 */

/** CJK, Hangul, fullwidth forms and the supplementary ideograph planes. */
const WIDE_CHARACTERS = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]|[\u{20000}-\u{3FFFD}]/u
const COMBINING_MARK = /\p{Mark}/u
const ZERO_WIDTH = /[\u200B-\u200D\uFE0E\uFE0F]/u

/** Width ratios, in em, shared with the prompt guide's description. */
export const GLYPH_EM = Object.freeze({
  cjk: 1,
  latin: 0.58,
  space: 0.34,
  other: 0.68,
})

/**
 * Approximate advance width of one code point, in em.
 * @param {string} char - one code point.
 * @returns {number} width ratio.
 */
function charEm(char) {
  if (char === '' || ZERO_WIDTH.test(char) || COMBINING_MARK.test(char)) return 0
  if (/\s/u.test(char)) return GLYPH_EM.space
  if (WIDE_CHARACTERS.test(char)) return GLYPH_EM.cjk
  if (char.codePointAt(0) < 128) return GLYPH_EM.latin
  return GLYPH_EM.other
}

/**
 * Approximate width of one line of plain text.
 * @param {string} text - no newlines expected.
 * @param {number} fontSize - pixel size.
 * @returns {number} width in pixels.
 */
export function measureText(text, fontSize) {
  let em = 0
  for (const char of String(text)) em += charEm(char)
  return em * fontSize
}

/**
 * Split a too-wide word into code-point chunks that each fit one line.
 * @param {{ text: string, width: number, spaceBefore: boolean }} token - source token.
 * @param {number} maxWidth - content width in pixels.
 * @param {number} fontSize - font size.
 * @returns {Array<{ text: string, width: number, spaceBefore: boolean }>} chunks.
 */
function splitToken(token, maxWidth, fontSize) {
  if (token.width <= maxWidth) return [token]
  const chunks = []
  let text = ''
  let width = 0
  let first = true
  for (const char of token.text) {
    const advance = charEm(char) * fontSize
    if (text !== '' && width + advance > maxWidth) {
      chunks.push({ text, width, spaceBefore: first ? token.spaceBefore : false })
      first = false
      text = char
      width = advance
    } else {
      text += char
      width += advance
    }
  }
  if (text !== '') chunks.push({ text, width, spaceBefore: first ? token.spaceBefore : false })
  return chunks
}

/**
 * Break one paragraph into breakable units. CJK characters are individual
 * units; Latin/math runs stay together until they exceed the line width.
 * @param {string} text - one paragraph.
 * @param {number} fontSize - font size.
 * @returns {Array<{ text: string, width: number, spaceBefore: boolean }>} units.
 */
function tokenize(text, fontSize) {
  const tokens = []
  let word = ''
  let spaceBefore = false
  let pendingSpace = false
  const flushWord = () => {
    if (word !== '') {
      tokens.push({ text: word, width: measureText(word, fontSize), spaceBefore })
      word = ''
      spaceBefore = false
    }
  }
  for (const char of text) {
    if (/\s/u.test(char)) {
      flushWord()
      pendingSpace = true
      continue
    }
    if (WIDE_CHARACTERS.test(char)) {
      flushWord()
      tokens.push({ text: char, width: charEm(char) * fontSize, spaceBefore: pendingSpace })
      pendingSpace = false
      continue
    }
    if (word === '') spaceBefore = pendingSpace
    pendingSpace = false
    word += char
  }
  flushWord()
  return tokens
}

/**
 * Wrap a label to a maximum line width. Explicit `\n` starts a new line and is
 * the only guaranteed manual break. No word is allowed to overflow silently:
 * an over-wide token is split at code-point boundaries.
 * @param {string} text - plain-text label.
 * @param {number} maxWidth - maximum line width in pixels.
 * @param {number} fontSize - font size in pixels.
 * @returns {Array<{ text: string, width: number }>} wrapped lines.
 */
export function wrapText(text, maxWidth, fontSize) {
  const limit = Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : 1
  const spaceWidth = GLYPH_EM.space * fontSize
  const lines = []
  const paragraphs = String(text).split('\n')
  for (const paragraph of paragraphs) {
    const tokens = tokenize(paragraph, fontSize)
    const units = []
    for (const token of tokens) {
      units.push(...splitToken(token, limit, fontSize))
    }
    if (units.length === 0) {
      lines.push({ text: '', width: 0 })
      continue
    }
    let line = ''
    let width = 0
    for (const unit of units) {
      const gap = line === '' ? 0 : (unit.spaceBefore ? spaceWidth : 0)
      if (line !== '' && width + gap + unit.width > limit + 1e-6) {
        lines.push({ text: line, width })
        line = unit.text
        width = unit.width
      } else {
        line += (gap > 0 ? ' ' : '') + unit.text
        width += gap + unit.width
      }
    }
    lines.push({ text: line, width })
  }
  return lines
}

/**
 * Measure and wrap a label inside a padded box.
 * @param {string} text - plain-text label.
 * @param {{ maxWidth: number, minWidth?: number, minHeight?: number, paddingX?: number, paddingY?: number, fontSize?: number, lineHeight?: number }} options - box style.
 * @returns {{ width: number, height: number, lines: string[], lineWidths: number[], fontSize: number, lineHeight: number, paddingX: number, paddingY: number, textHeight: number }} box metrics.
 */
export function layoutTextBox(text, options) {
  const fontSize = options.fontSize ?? 13
  const lineHeight = options.lineHeight ?? Math.round(fontSize * 1.42)
  const paddingX = options.paddingX ?? 11
  const paddingY = options.paddingY ?? 8
  const maxWidth = Math.max(12, options.maxWidth)
  const minWidth = options.minWidth ?? 0
  const minHeight = options.minHeight ?? 0
  const contentWidth = Math.max(4, maxWidth - paddingX * 2)
  const wrapped = wrapText(text, contentWidth, fontSize)
  const longest = Math.max(0, ...wrapped.map(line => line.width))
  const width = Math.max(minWidth, Math.min(maxWidth, Math.ceil(longest + paddingX * 2 + 1e-6)))
  const textHeight = wrapped.length * lineHeight
  const height = Math.max(minHeight, textHeight + paddingY * 2)
  return {
    width,
    height,
    lines: wrapped.map(line => line.text),
    lineWidths: wrapped.map(line => line.width),
    fontSize,
    lineHeight,
    paddingX,
    paddingY,
    textHeight,
  }
}
