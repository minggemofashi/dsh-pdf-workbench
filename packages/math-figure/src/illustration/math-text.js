/**
 * Math-aware label support for the illustration renderer.
 *
 * Labels may mix ordinary text with inline TeX (`$…$`) and display TeX
 * (`$$…$$`). TeX is validated and typeset with the repository's vendored
 * KaTeX 0.19.1 (the same build the note renderer uses). Everything a figure
 * needs at display time — the KaTeX HTML, its stylesheet and the used WOFF2
 * fonts as `data:` URLs — is baked into the standalone SVG, so a note can show
 * the figure through `<img src="data:image/svg+xml;base64,…">` with no network
 * access and no script. `trust:false` is always in force.
 *
 * The module is Node-only (it reads the vendored KaTeX build through `vm`, like
 * the host's note renderer). Plain-text labels never touch it.
 *
 * @module math-figure/illustration/math-text
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

/** Repository root, so the vendored files are found from any working directory. */
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
const KATEX_FILE = join(ROOT, 'vendor', 'katex', 'katex.min.js')
const KATEX_CSS_FILE = join(ROOT, 'vendor', 'katex', 'katex.min.css')
const KATEX_FONT_DIR = join(ROOT, 'vendor', 'katex', 'fonts')

/** KaTeX renders at 1.21em relative to the surrounding label text. */
export const MATH_SCALE = 1.21

/** One inline-math span; exported so tests and the prompt guide share the syntax. */
export const MATH_DELIMITERS = Object.freeze({ inline: '$', display: '$$' })

/** Commands that would need `trust:true`; rejected before KaTeX sees them. */
const TRUST_COMMANDS = /\\(?:href|url|includegraphics|htmlClass|htmlId|htmlStyle|htmlData)\b/u

/** KaTeX marks a trust-denied command as a red `\href`-style text node. */
const UNTRUSTED_RENDERED = /class="mord text" style="color:#cc0000;"/u

/** Tags/attributes KaTeX must never emit; a defensive second check. */
const UNSAFE_MARKUP = /<(?:script|iframe|object|embed|form|link|meta|base|img)\b|\son[a-z]+\s*=/iu

/** @type {{ renderToString: Function, __parse: Function } | null} */
let katexCache = null
/** @type {Error | null} */
let katexFailure = null

/**
 * Load the repository's vendored KaTeX build once.
 * @returns {{ renderToString: Function, __parse: Function }} KaTeX.
 */
export function getKatex() {
  if (katexCache !== null) return katexCache
  if (katexFailure !== null) throw katexFailure
  try {
    const source = readFileSync(KATEX_FILE, 'utf8')
    const sandbox = {}
    sandbox.self = sandbox
    sandbox.window = sandbox
    vm.runInContext(source, vm.createContext(sandbox), { filename: KATEX_FILE })
    const value = sandbox.katex
    if (value === null || typeof value !== 'object' || typeof value.renderToString !== 'function') {
      throw new Error('vendor/katex/katex.min.js did not expose renderToString')
    }
    katexCache = value
    return value
  } catch (error) {
    katexFailure = Object.assign(
      new Error(`KaTeX 运行时不可用（${String(error?.message ?? error)}）`),
      { code: 'math-unavailable' },
    )
    throw katexFailure
  }
}

/**
 * Split a label into plain text and math segments.
 *
 * `$…$` is inline math, `$$…$$` is display math, and `\$` is a literal dollar
 * sign. Everything else is plain text. An unterminated delimiter is returned as
 * an error instead of throwing, so validation can report the field path.
 *
 * @param {string} text - label text.
 * @returns {{ segments: Array<{type: 'text', value: string} | {type: 'math', tex: string, display: boolean}>, hasMath: boolean, error: {code: string, message: string} | null }} parsed label.
 */
export function splitLabel(text) {
  const source = String(text ?? '')
  const segments = []
  let buffer = ''
  const flush = () => {
    if (buffer !== '') {
      segments.push({ type: 'text', value: buffer })
      buffer = ''
    }
  }
  let index = 0
  while (index < source.length) {
    const char = source[index]
    if (char === '\\' && source[index + 1] === '$') {
      buffer += '$'
      index += 2
      continue
    }
    if (char === '$') {
      const display = source[index + 1] === '$'
      const open = display ? 2 : 1
      const closer = display ? '$$' : '$'
      let cursor = index + open
      let close = -1
      while (cursor < source.length) {
        if (source[cursor] === '\\') {
          cursor += 2
          continue
        }
        if (display) {
          if (source[cursor] === '$' && source[cursor + 1] === '$') {
            close = cursor
            break
          }
          cursor += 1
          continue
        }
        if (source[cursor] === '$') {
          close = cursor
          break
        }
        cursor += 1
      }
      if (close === -1) {
        return {
          segments,
          hasMath: segments.some(segment => segment.type === 'math'),
          error: {
            code: 'unclosed-math',
            message: `数学片段缺少结束的 ${closer}（字面美元符号请写 \\$）`,
          },
        }
      }
      flush()
      segments.push({ type: 'math', tex: source.slice(index + open, close), display })
      index = close + open
      continue
    }
    buffer += char
    index += 1
  }
  flush()
  return {
    segments,
    hasMath: segments.some(segment => segment.type === 'math'),
    error: null,
  }
}

/**
 * Whether a label contains at least one math segment.
 * @param {string} text - label text.
 * @returns {boolean} true when math is present.
 */
export function hasMath(text) {
  return splitLabel(text).hasMath
}

/**
 * Shorten a TeX fragment for an error message.
 * @param {string} tex - TeX source.
 * @returns {string} a compact excerpt.
 */
function texExcerpt(tex) {
  const compact = String(tex).replace(/\s+/gu, ' ').trim()
  return compact.length <= 44 ? compact : `${compact.slice(0, 41)}…`
}

/**
 * KaTeX errors carry a caret-marked source suffix; keep the useful head.
 * @param {unknown} error - thrown value.
 * @returns {string} one-line reason.
 */
function katexReason(error) {
  const raw = String(error?.message ?? error ?? '未知错误').replace(/\s+/gu, ' ').trim()
  return raw.replace(/ at position \d+:[\s\S]*$/u, '').slice(0, 180)
}

/**
 * Options shared by every KaTeX call. `trust:false` blocks links, raw HTML and
 * external resources; `strict:'ignore'` keeps Unicode text from failing.
 * @param {boolean} displayMode - display style?
 * @returns {object} KaTeX options.
 */
function katexOptions(displayMode) {
  return {
    displayMode,
    throwOnError: true,
    trust: false,
    strict: 'ignore',
    output: 'html',
  }
}

/**
 * Validate the math segments of one label and append path-addressed errors to
 * the schema validation context. Plain labels return without loading KaTeX.
 * @param {string} text - normalized label text.
 * @param {string} path - field path, e.g. `statements[2].label`.
 * @param {{ errors: Array<{path: string, code: string, message: string}> }} ctx - validation context.
 * @returns {void}
 */
export function validateLabelMath(text, path, ctx) {
  const parsed = splitLabel(text)
  if (parsed.error !== null) {
    ctx.errors.push({ path, code: parsed.error.code, message: parsed.error.message })
    return
  }
  for (const segment of parsed.segments) {
    if (segment.type !== 'math') continue
    if (segment.tex.trim() === '') {
      ctx.errors.push({ path, code: 'empty-math', message: '数学片段不能为空' })
      continue
    }
    if (TRUST_COMMANDS.test(segment.tex)) {
      ctx.errors.push({
        path,
        code: 'untrusted-math',
        message: `数学公式 “${texExcerpt(segment.tex)}” 使用了受信任模式禁止的命令（\\href、\\url、\\includegraphics、\\html* 等）；只允许纯数学公式`,
      })
      continue
    }
    let html
    try {
      html = getKatex().renderToString(segment.tex, katexOptions(segment.display))
    } catch (error) {
      const unavailable = error?.code === 'math-unavailable'
      ctx.errors.push({
        path,
        code: unavailable ? 'math-unavailable' : 'invalid-math',
        message: unavailable
          ? String(error.message)
          : `数学公式 “${texExcerpt(segment.tex)}” 无法解析：${katexReason(error)}`,
      })
      continue
    }
    if (UNTRUSTED_RENDERED.test(html) || UNSAFE_MARKUP.test(html)) {
      ctx.errors.push({
        path,
        code: 'untrusted-math',
        message: `数学公式 “${texExcerpt(segment.tex)}” 包含不允许的命令或标记；只允许纯数学公式`,
      })
    }
  }
}

/**
 * Render one already-validated TeX segment to KaTeX HTML (`trust:false`).
 * @param {string} tex - TeX without delimiters.
 * @param {boolean} display - display style.
 * @returns {string} KaTeX HTML.
 */
export function renderMathHtml(tex, display) {
  return getKatex().renderToString(tex, katexOptions(display))
}

/**
 * Measure the vertical extent of one KaTeX HTML fragment from its own struts.
 * Returns em values relative to KaTeX's font size (multiply by `MATH_SCALE *
 * label fontSize` for pixels).
 * @param {string} html - KaTeX HTML.
 * @returns {{ ascentEm: number, depthEm: number, totalEm: number }} extents.
 */
export function mathExtents(html) {
  let ascent = 0
  let depth = 0
  let found = false
  for (const match of String(html).matchAll(/class="katex-strut"[^>]*style="([^"]*)"/gu)) {
    const style = match[1]
    const height = /height:([0-9.]+)em/u.exec(style)
    if (height === null) continue
    const vertical = /vertical-align:(-?[0-9.]+)em/u.exec(style)
    const h = Number(height[1])
    const v = vertical === null ? 0 : Number(vertical[1])
    if (!Number.isFinite(h) || !Number.isFinite(v)) continue
    found = true
    ascent = Math.max(ascent, h + v)
    depth = Math.max(depth, -v)
  }
  if (!found) {
    // No strut found (unusual): a conservative default keeps lines apart.
    ascent = 0.82
    depth = 0.28
  }
  return { ascentEm: ascent, depthEm: depth, totalEm: ascent + depth }
}

/* ------------------------------------------------------------------------- *
 * Self-contained KaTeX stylesheet + fonts
 * ------------------------------------------------------------------------- */

/** @type {string | null} */
let styleCache = null

/**
 * Read one `@font-face` block of the vendored stylesheet and inline its WOFF2.
 * @param {string} block - CSS declarations inside `@font-face{…}`.
 * @returns {string} a self-contained `@font-face` rule, or '' when unreadable.
 */
function embedFontFace(block) {
  const family = /font-family:([^;]+)/u.exec(block)
  const style = /font-style:([^;]+)/u.exec(block)
  const weight = /font-weight:([^;]+)/u.exec(block)
  const file = /url\(fonts\/([^)]+\.woff2)\)/u.exec(block)
  if (family === null || file === null) return ''
  const bytes = readFileSync(join(KATEX_FONT_DIR, file[1]))
  return '@font-face{font-display:block;font-family:' + family[1]
    + ';font-style:' + (style === null ? 'normal' : style[1])
    + ';font-weight:' + (weight === null ? '400' : weight[1])
    + ';src:url(data:font/woff2;base64,' + bytes.toString('base64') + ') format("woff2")}'
}

/**
 * Prefix every KaTeX selector with `.mi-math` so the embedded sheet can never
 * restyle the host page when the SVG is inlined (workbench preview). The
 * vendored sheet has only `@font-face` and `.katex…` rules plus one `body`
 * counter-reset rule, which is dropped.
 * @param {string} css - stylesheet without `@font-face` blocks.
 * @returns {string} scoped CSS.
 */
function scopeKatexCss(css) {
  let scoped = css
    .replace(/(^|\})body\{[^}]*\}/gu, '$1')
    .replace(/([^{}]+)\{([^{}]*)\}/gu, (whole, selector, body) => {
      const parts = selector.split(',').map(part => part.trim()).filter(Boolean)
      const prefixed = parts.map(part => (part.startsWith('.katex') ? `.mi-math ${part}` : part))
      return `${prefixed.join(',')}{${body}}`
    })
  scoped += '\n.mi-math{box-sizing:border-box}.mi-math *{box-sizing:border-box}'
  scoped += '\n.mi-math .katex-display{margin:0}'
  scoped += '\n.mi-math .katex-display>.katex{display:block;text-align:center;white-space:nowrap}'
  return scoped
}

/**
 * The complete, self-contained CSS for math labels: every vendored KaTeX font
 * as a base64 WOFF2 data URL + the scoped KaTeX rules. Cached for the process.
 * @returns {string} CSS text safe to place in an HTML `<style>` inside the SVG.
 */
export function mathStyleSheet() {
  if (styleCache !== null) return styleCache
  const raw = readFileSync(KATEX_CSS_FILE, 'utf8')
  const faces = []
  for (const match of raw.matchAll(/@font-face\{([^}]*)\}/gu)) {
    const face = embedFontFace(match[1])
    if (face !== '') faces.push(face)
  }
  const rest = raw.replace(/@font-face\{[^}]*\}/gu, '')
  styleCache = `${faces.join('\n')}\n${scopeKatexCss(rest)}`
  return styleCache
}

/**
 * Weight of the embedded math stylesheet in characters (for size accounting).
 * @returns {number} CSS length.
 */
export function mathStyleSheetLength() {
  return mathStyleSheet().length
}
