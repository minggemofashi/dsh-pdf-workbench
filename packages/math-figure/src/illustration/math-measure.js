/**
 * Deterministic width estimation for TeX labels.
 *
 * The renderer runs in Node and has no DOM or font engine. To size a node that
 * contains a formula we walk KaTeX's own parse tree and add up glyph advances
 * from KaTeX's font metrics (see `math-metrics-data.js`), plus the spacing and
 * structural rules KaTeX applies (binary/relation spacing, scripts, fractions,
 * radicals, arrays, delimiters). The estimate only drives node geometry; the
 * browser still typesets the real KaTeX HTML with the embedded fonts, and the
 * rich-text layout keeps a small safety margin so a few percent of error never
 * touches a border. Height comes from KaTeX's rendered struts, not from here.
 *
 * @module math-figure/illustration/math-measure
 */
import { KATEX_FONT_WIDTHS } from './math-metrics-data.js'
import { getKatex, MATH_SCALE } from './math-text.js'

/** `font` node name → vendored metric table. */
const FONT_FAMILIES = Object.freeze({
  mathbb: 'AMS-Regular',
  mathfrak: 'Fraktur-Regular',
  mathcal: 'Caligraphic-Regular',
  mathscr: 'Script-Regular',
  mathbf: 'Main-Bold',
  mathrm: 'Main-Regular',
  mathit: 'Main-Italic',
  mathsf: 'SansSerif-Regular',
  mathtt: 'Typewriter-Regular',
  mathnormal: 'Math-Italic',
  boldsymbol: 'Math-BoldItalic',
  bm: 'Math-BoldItalic',
  amsrm: 'AMS-Regular',
  mainrm: 'Main-Regular',
  text: 'Main-Regular',
  textnormal: 'Main-Regular',
  textrm: 'Main-Regular',
  textit: 'Main-Italic',
  textbf: 'Main-Bold',
  textbb: 'AMS-Regular',
  textsf: 'SansSerif-Regular',
  texttt: 'Typewriter-Regular',
  textfrak: 'Fraktur-Regular',
  textboldfrak: 'Fraktur-Bold',
  textscr: 'Script-Regular',
  mathboldfrak: 'Fraktur-Bold',
  mathboldsf: 'SansSerif-Bold',
  textboldsf: 'SansSerif-Bold',
  mathitsf: 'SansSerif-Italic',
  mathsfit: 'SansSerif-Italic',
  textitsf: 'SansSerif-Italic',
})

/** Extra horizontal room the CSS adds around atom families, in em. */
const ATOM_SPACE = Object.freeze({
  bin: 0.4444,
  rel: 0.5556,
  punct: 0.1667,
  inner: 0.3333,
  open: 0.02,
  close: 0.02,
})

/** mclass → spacing in em (MathML side of `\not`-style constructs). */
const MCLASS_SPACE = Object.freeze({
  mbin: 0.4444,
  mrel: 0.5556,
  mpunct: 0.1667,
  minner: 0.3333,
})

/** Spacing commands KaTeX represents as `spacing` nodes, in em. */
const SPACE_COMMANDS = Object.freeze({
  '\\,': 0.1667,
  '\\thinspace': 0.1667,
  '\\:': 0.2222,
  '\\>': 0.2222,
  '\\medspace': 0.2222,
  '\\;': 0.2778,
  '\\thickspace': 0.2778,
  '\\!': -0.1667,
  '\\negthinspace': -0.1667,
  '\\ ': 0.25,
  '\\space': 0.25,
  '\\enspace': 0.5,
  '\\quad': 1,
  '\\qquad': 2,
  '\\nobreak': 0,
  '\\allowbreak': 0,
  '\\relax': 0,
})

/** Operator commands that pull their glyph from the Size fonts. */
const BIG_OPERATORS = new Set([
  '\\int', '\\oint', '\\sum', '\\prod', '\\coprod',
  '\\bigcup', '\\bigcap', '\\bigvee', '\\bigwedge', '\\bigoplus',
  '\\bigotimes', '\\bigodot', '\\biguplus', '\\bigsqcup',
])

/** @type {Map<string, string>} command text → visible glyph(s). */
const glyphCache = new Map()

/**
 * Decode the small HTML entity set KaTeX emits in text nodes.
 * @param {string} text - escaped text.
 * @returns {string} plain text.
 */
function decodeEntities(text) {
  return text
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#x27;|&#39;/gu, "'")
    .replace(/&nbsp;/gu, '\u00a0')
}

/**
 * The visible glyph(s) a leaf TeX token renders to. Single characters pass
 * through; commands are resolved by typesetting the token alone once (cached).
 * @param {string} source - token text, e.g. `f`, `\alpha`, `\to`.
 * @returns {string} glyph text.
 */
function glyphText(source) {
  if (typeof source !== 'string') return ''
  if (!source.startsWith('\\')) return source
  if (source === '\\@not' || source === '\\nobreak' || source === '\\allowbreak' || source === '\\relax') return ''
  if (glyphCache.has(source)) return glyphCache.get(source)
  let result = ''
  try {
    const html = getKatex().renderToString(source, {
      displayMode: false, throwOnError: false, trust: false, strict: 'ignore', output: 'html',
    })
    result = decodeEntities(html.replace(/<[^>]*>/gu, '')).replace(/[\u200b\u2061\u2062\u2063\u2064]/gu, '')
  } catch {
    result = ''
  }
  glyphCache.set(source, result)
  return result
}

/**
 * @param {string} char - one code point.
 * @returns {boolean} whether it is a wide (CJK/fullwidth) glyph.
 */
function isWide(char) {
  return /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]|[\u{20000}-\u{3FFFD}]/u.test(char)
}

/**
 * Advance width of one glyph, in em of the current math font size.
 * @param {string} char - one code point.
 * @param {string | null} family - preferred metric table.
 * @returns {number} width in em.
 */
function glyphWidth(char, family) {
  if (char === '\u200b' || char === '\ufeff') return 0
  if (/\s/u.test(char)) return 0.25
  if (isWide(char)) return 1
  const code = String(char.codePointAt(0))
  const preferred = family === null ? [] : [family]
  const fallbacks = char.codePointAt(0) < 128 || /[\u0370-\u03FF]/u.test(char)
    ? ['Math-Italic', 'Main-Regular', 'Main-Italic', 'AMS-Regular', 'Size1-Regular']
    : ['Main-Regular', 'Math-Italic', 'Size1-Regular', 'Size2-Regular', 'AMS-Regular']
  for (const name of [...preferred, ...fallbacks]) {
    const table = KATEX_FONT_WIDTHS[name]
    if (table !== undefined && table[code] !== undefined) return table[code]
  }
  return 0.58
}

/**
 * Width of the glyphs of one leaf token in em.
 * @param {string} source - token text.
 * @param {string | null} family - preferred font table.
 * @returns {number} width in em.
 */
function leafWidth(source, family) {
  const glyphs = glyphText(source)
  let width = 0
  for (const char of glyphs) width += glyphWidth(char, family)
  return width
}

/**
 * Width of a `kern` dimension in em.
 * @param {{ number?: number, unit?: string }} dimension - TeX dimension.
 * @returns {number} width in em.
 */
function kernWidth(dimension) {
  if (dimension === null || typeof dimension !== 'object') return 0
  const number = Number(dimension.number)
  if (!Number.isFinite(number)) return 0
  const unit = String(dimension.unit ?? 'em')
  if (unit === 'mu') return number / 18
  if (unit === 'em') return number
  if (unit === 'ex') return number * 0.43
  if (unit === 'pt') return number / 10
  if (unit === 'pc') return number * 1.2
  if (unit === 'px') return number / 10
  if (unit === 'bp') return number / 10
  return number / 18
}

/**
 * Width of a leaf in a `\text{…}` run. CJK falls back to 1em (KaTeX hands it to
 * the system font); ASCII uses the Main-Regular metrics.
 * @param {string} text - text content.
 * @returns {number} width in em.
 */
function textModeWidth(text) {
  let width = 0
  for (const char of String(text)) width += glyphWidth(char, 'Main-Regular')
  return width
}

/**
 * Default family for a bare leaf: italic letters/Greek, upright everything
 * else (digits, operators, punctuation).
 * @param {string} glyph - visible glyph text.
 * @returns {string} metric table name.
 */
function defaultFamily(glyph) {
  return /^[A-Za-z\u0370-\u03FF]+$/u.test(glyph) ? 'Math-Italic' : 'Main-Regular'
}

/**
 * Width of one parse-tree node, in em.
 * @param {unknown} node - KaTeX parse node (or array).
 * @param {{ display: boolean, family?: string | null }} options - style context.
 * @returns {number} width in em.
 */
function measureNode(node, options) {
  if (node === null || node === undefined) return 0
  if (Array.isArray(node)) return node.reduce((sum, child) => sum + measureNode(child, options), 0)
  if (typeof node !== 'object') return 0
  const family = options.family ?? null
  switch (node.type) {
    case 'mathord':
    case 'textord': {
      const source = node.text ?? ''
      const glyph = glyphText(source)
      return leafWidth(source, family ?? (node.type === 'mathord' ? defaultFamily(glyph) : 'Main-Regular'))
    }
    case 'atom': {
      const glyph = glyphText(node.text ?? '')
      const width = leafWidth(node.text ?? '', family ?? 'Main-Regular')
      return width + (ATOM_SPACE[node.family] ?? 0)
    }
    case 'op': {
      const source = node.name ?? node.text ?? ''
      const big = BIG_OPERATORS.has(source)
      const table = big ? (options.display ? 'Size2-Regular' : 'Size1-Regular') : 'Main-Regular'
      const glyph = glyphText(source)
      let width = glyph === '' ? 0 : leafWidth(source, family ?? table)
      if (!big && glyph === '') width = textModeWidth(source.replace(/^\\/u, ''))
      return width
    }
    case 'font': {
      const key = String(node.font ?? '').replace(/^\\/u, '')
      return measureNode(node.body, { ...options, family: FONT_FAMILIES[key] ?? family })
    }
    case 'text': {
      let width = 0
      for (const child of node.body ?? []) {
        if (child?.type === 'spacing') width += textModeWidth(child.text === ' ' ? ' ' : (child.text ?? ' '))
        else if (child?.type === 'textord') width += textModeWidth(child.text ?? '')
        else width += measureNode(child, { ...options, family: 'Main-Regular' })
      }
      return width
    }
    case 'spacing': {
      const name = node.text ?? ''
      if (name === ' ' || name === '~') return 0.25
      return SPACE_COMMANDS[name] ?? 0.25
    }
    case 'kern':
      return kernWidth(node.dimension)
    case 'supsub': {
      const base = node.base
      const baseWidth = measureNode(base, options)
      const sup = node.sup === undefined || node.sup === null ? 0 : measureNode(node.sup, { ...options, display: false })
      const sub = node.sub === undefined || node.sub === null ? 0 : measureNode(node.sub, { ...options, display: false })
      const script = Math.max(sup, sub) * 0.7
      if (options.display && base?.type === 'op' && base.limits === true) {
        return Math.max(baseWidth, script)
      }
      return baseWidth + (script > 0 ? 0.07 + script : 0)
    }
    case 'genfrac': {
      const numer = measureNode(node.numer, { ...options, display: false })
      const denom = measureNode(node.denom, { ...options, display: false })
      let width = Math.max(numer, denom) + 0.24
      for (const delim of [node.leftDelim, node.rightDelim]) {
        if (typeof delim === 'string' && delim !== '' && delim !== '.') {
          width += leafWidth(delim, 'Main-Regular') + 0.12
        }
      }
      return width
    }
    case 'sqrt': {
      const body = measureNode(node.body, options)
      const index = node.index === undefined || node.index === null ? 0 : measureNode(node.index, { ...options, display: false }) * 0.45
      return body + 0.9 + index
    }
    case 'accent':
      return Math.max(measureNode(node.base, options), 0.45)
    case 'overline':
    case 'underline':
      return measureNode(node.body, options) + 0.06
    case 'leftright': {
      let width = measureNode(node.body, { ...options, family })
      for (const delim of [node.left, node.right]) {
        if (typeof delim === 'string' && delim !== '' && delim !== '.') {
          width += leafWidth(delim, 'Main-Regular') + 0.12
        }
      }
      return width
    }
    case 'array': {
      const rows = Array.isArray(node.body) ? node.body : []
      const columns = rows.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0)
      const widths = Array.from({ length: columns }, () => 0)
      for (const row of rows) {
        if (!Array.isArray(row)) continue
        row.forEach((cell, index) => {
          widths[index] = Math.max(widths[index], measureNode(cell, { ...options, display: false }))
        })
      }
      return widths.reduce((sum, value) => sum + value, 0) + Math.max(0, columns - 1) * 1 + 0.2
    }
    case 'operatorname':
      return measureNode(node.body, { ...options, family: 'Main-Regular' })
    case 'htmlmathml': {
      if (Array.isArray(node.mathml) && node.mathml.length > 0) return measureNode(node.mathml, options)
      return measureNode(node.html ?? [], options)
    }
    case 'mclass': {
      return measureNode(node.body, options) + (MCLASS_SPACE[node.mclass] ?? 0)
    }
    case 'horizBrace':
      return Math.max(measureNode(node.base, options), 0.7)
    case 'lap':
      return 0
    case 'ordgroup':
    case 'styling':
    case 'color':
    case 'sizing':
    case 'vcenter':
    case 'raisebox':
    case 'phantom':
    case 'pmb':
    case 'smash':
      return measureNode(node.body, options)
    case 'raw':
      return textModeWidth(node.text ?? '')
    case 'rule': {
      const width = node.width
      if (width && typeof width === 'object') return kernWidth(width)
      return 0.5
    }
    default: {
      // Unknown construct: walk the children that carry content, once each.
      let width = 0
      for (const key of ['body', 'base', 'numer', 'denom', 'sup', 'sub', 'index', 'html', 'mathml']) {
        if (node[key] !== undefined) width += measureNode(node[key], options)
      }
      if (width === 0 && typeof node.text === 'string') width = leafWidth(node.text, family ?? 'Main-Regular')
      return width
    }
  }
}

/**
 * Estimate the rendered width of one TeX segment, in CSS pixels of the label.
 *
 * @param {string} tex - TeX without delimiters (already validated).
 * @param {boolean} display - display style (`$$…$$`).
 * @param {number} fontSize - surrounding label font size in px (KaTeX renders at 1.21em).
 * @returns {number} estimated width in px.
 */
export function estimateMathWidth(tex, display, fontSize) {
  const katex = getKatex()
  let tree
  try {
    tree = katex.__parse(tex, {
      displayMode: display, throwOnError: true, trust: false, strict: 'ignore',
    })
  } catch {
    // Should never happen for a validated document; keep layout finite.
    return Math.max(fontSize * 2, glyphText(tex).length * fontSize * 0.7 * MATH_SCALE)
  }
  const em = measureNode(tree, { display })
  return Math.max(fontSize * 0.5, em * MATH_SCALE * fontSize)
}
