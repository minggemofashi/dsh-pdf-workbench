/**
 * Regenerate the KaTeX glyph-width table used by the illustration renderer.
 *
 *   node scripts/build-illustration-metrics.mjs
 *
 * The renderer runs in Node without a DOM or font engine, so it estimates the
 * width of a formula from KaTeX's own parse tree and KaTeX's own advance-width
 * metrics. The vendored bundle does not export those metrics; this script
 * evaluates a copy with one extra getter (`__getFontMetrics`) and writes the
 * non-zero widths (em) to `packages/math-figure/src/illustration/
 * math-metrics-data.js`. Nothing at runtime depends on this script; re-run it
 * only when `vendor/katex` is upgraded.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const KATEX_FILE = join(ROOT, 'vendor', 'katex', 'katex.min.js')
const OUT_FILE = join(ROOT, 'packages', 'math-figure', 'src', 'illustration', 'math-metrics-data.js')
const HOOK = '__setFontMetrics:function(e,t){K[e]=t}'

let source = readFileSync(KATEX_FILE, 'utf8')
if (!source.includes(HOOK)) throw new Error('KaTeX bundle does not contain the expected metrics hook')
source = source.replace(HOOK, `${HOOK},__getFontMetrics:function(){return K}`)
const sandbox = {}
sandbox.self = sandbox
sandbox.window = sandbox
vm.runInContext(source, vm.createContext(sandbox), { filename: 'katex-metrics-probe.js' })
const katex = sandbox.katex
if (katex === null || typeof katex !== 'object' || typeof katex.__getFontMetrics !== 'function') {
  throw new Error('could not expose KaTeX font metrics')
}
const metrics = katex.__getFontMetrics()
const fonts = {}
let glyphs = 0
for (const [font, table] of Object.entries(metrics)) {
  const widths = {}
  for (const [code, entry] of Object.entries(table)) {
    if (Array.isArray(entry) && typeof entry[4] === 'number' && entry[4] !== 0) {
      widths[code] = Math.round(entry[4] * 100000) / 100000
      glyphs += 1
    }
  }
  fonts[font] = widths
}
const output = [
  '/**',
  ` * Advance widths (em) of the glyphs in KaTeX ${katex.version}, keyed by Unicode code point.`,
  ' *',
  ' * Generated from the vendored `vendor/katex/katex.min.js` font metrics by',
  ' * `scripts/build-illustration-metrics.mjs` (KaTeX is MIT licensed). This table',
  ' * is only used for deterministic label measurement in Node, where no DOM or',
  ' * font engine is available. It is not a renderer — the browser still typesets',
  ' * with the real embedded KaTeX fonts.',
  ' *',
  ' * @module math-figure/illustration/math-metrics-data',
  ' */',
  `export const KATEX_FONT_WIDTHS = ${JSON.stringify(fonts)}`,
  '',
].join('\n')
writeFileSync(OUT_FILE, output, 'utf8')
console.log(`wrote ${OUT_FILE} (${Object.keys(fonts).length} fonts, ${glyphs} glyphs, ${Buffer.byteLength(output, 'utf8')} bytes)`)
