/**
 * Real-model hardening (2026-12-19): unescaped LaTeX in a JSON reply.
 *
 * On the real c02 layer retry the model wrote `$\delta(a)=|a|$` inside a JSON
 * string with a single backslash, so strict JSON.parse failed. The old brace
 * scan then fell through to the first inner item object (`{address, summary}`)
 * and the layer route reported the nonsense "unknown field address". The
 * service now retries with a LaTeX-safe repair before scanning braces; this
 * test pins the repair and the no-false-positive rules.
 *
 *   node test/mindmap-json-repair.test.mjs
 *
 * @module dsh-pdf-workbench/test/mindmap-json-repair
 */
import { parseModelJson } from '../packages/math-figure/src/mindmap/service.js'
import * as S from '../packages/math-figure/src/mindmap/schema.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/* -------------------------------------------------------------- repair ---- */

{
  const bad = '{"items":[{"address":"a","summary":"以绝对值范数 $\\delta(a)=|a|$ 验证欧氏除法。","nodeIds":[]}]}'
  let strictThrew = false
  try { JSON.parse(bad) } catch { strictThrew = true }
  ok('the raw single-backslash LaTeX reply really is invalid strict JSON', strictThrew === true)
  const parsed = parseModelJson(bad)
  ok('parseModelJson repairs the LaTeX reply into the full object (not an inner item)',
    parsed !== null && Array.isArray(parsed.items) && parsed.items.length === 1 && parsed.items[0].address === 'a',
    parsed)
  ok('the repaired summary keeps the LaTeX command text (single backslash in the value)',
    parsed?.items?.[0]?.summary === '以绝对值范数 $\\delta(a)=|a|$ 验证欧氏除法。', parsed?.items?.[0]?.summary)

  // Real malformed shapes seen in the wild: \frac, \beta, \theta, \rho, \nu,
  // \begin, \forall are all either invalid JSON escapes or legal ones that
  // would silently become control characters (\t, \r, \n, \b, \f).
  const tricky = '{"nodes":[{"id":"n1","label":"$\\frac{1}{2}$ 与 $\\beta,\\theta$","summary":"$\\rho$ 和 $\\nu$ 与 $\\begin{matrix} \\forall \\end{matrix}$","role":"normal"}]}'
  const parsedTricky = parseModelJson(tricky)
  ok('LaTeX commands that collide with legal JSON escapes (\\frac, \\beta, \\theta, \\rho, \\nu, \\begin, \\forall) stay literal LaTeX',
    parsedTricky !== null
    && parsedTricky.nodes[0].label === '$\\frac{1}{2}$ 与 $\\beta,\\theta$'
    && parsedTricky.nodes[0].summary === '$\\rho$ 和 $\\nu$ 与 $\\begin{matrix} \\forall \\end{matrix}$',
    parsedTricky?.nodes?.[0])

  const fenced = '这是图：\n```json\n{"zones":[],"nodes":[{"id":"n1","label":"$\\mathbb{Z}$ 的单位","role":"normal"}],"edges":[]}\n```\n'
  const parsedFenced = parseModelJson(fenced)
  ok('fenced JSON with single-backslash LaTeX is repaired too',
    parsedFenced !== null && parsedFenced.nodes?.[0]?.label === '$\\mathbb{Z}$ 的单位', parsedFenced)

  const prose = '前面的解释。\n{"zones":[],"nodes":[{"id":"n1","label":"域 $F$ 上 $\\frac{a}{b}$","role":"normal"}],"edges":[]}\n后面的说明。'
  const parsedProse = parseModelJson(prose)
  ok('prose around a LaTeX-carrying object still yields the object',
    parsedProse !== null && parsedProse.nodes?.[0]?.label === '域 $F$ 上 $\\frac{a}{b}$', parsedProse)

  // A reply that was valid strict JSON must not be altered by the repair pass.
  const strictValid = '{"items":[{"address":"a","summary":"普通句子，带 \\"引号\\" 与 \\\\ 反斜杠。","nodeIds":[]}]}'
  const strictParsed = parseModelJson(strictValid)
  ok('a strict-valid JSON reply is returned exactly as parsed (no repair side effect)',
    strictParsed !== null && strictParsed.items[0].summary === '普通句子，带 "引号" 与 \\ 反斜杠。', strictParsed?.items?.[0]?.summary)
}

/* ------------------------------------------ against the layer decoder ----- */

{
  // The full real failure shape: a layer reply with LaTeX and the observed
  // bare-id reuse. Parsing must yield `{items:[...]}` and the layer decoder
  // must repair addresses instead of reporting "unknown field address".
  const material = {
    kind: 'layer',
    items: [
      { address: 'thm-exr-5', kind: 'exr', number: '5', label: '习题 2.2 · 5', sectionId: 's-2.2', statement: 'a' },
      { address: 'thm-exr-5-s2.4', kind: 'exr', number: '5', label: '习题 2.4 · 5', sectionId: 's-2.4', statement: 'b' },
      { address: 'thm-exr-5-s2.5', kind: 'exr', number: '5', label: '习题 2.5 · 5', sectionId: 's-2.5', statement: 'c' },
    ],
    nodes: [{ id: 'n1', label: '知识节点', summary: '' }],
  }
  const rawReply = '{"items":['
    + '{"address":"thm-exr-5","summary":"设 $\\delta(a)=|a|$，考察 $\\frac{a}{b}$ 的运算。","nodeIds":["n1"]},'
    + '{"address":"thm-exr-5","summary":"以 $\\beta$ 与 $\\theta$ 计。","nodeIds":["n1"]},'
    + '{"address":"thm-exr-5","summary":"域 $\\mathbb{Z}$ 的嵌入。","nodeIds":[]}'
    + ']}'
  let strictThrew = false
  try { JSON.parse(rawReply) } catch { strictThrew = true }
  ok('the combined reply (LaTeX + repeated bare IDs) is invalid strict JSON before repair', strictThrew === true)
  const parsed = parseModelJson(rawReply)
  ok('parseModelJson returns the full `{items:[...]}` object (no inner-item fallback)',
    parsed !== null && Array.isArray(parsed.items) && parsed.items.length === 3 && parsed.items[0].address === 'thm-exr-5', parsed && Object.keys(parsed))
  const decoded = parsed === null ? null : S.validateLayerOutput(parsed, material)
  ok('the layer decoder then repairs the bare-ID reuse losslessly and keeps the LaTeX summaries',
    decoded?.ok === true
    && decoded.items.find(i => i.address === 'thm-exr-5-s2.4')?.summary === '以 $\\beta$ 与 $\\theta$ 计。'
    && decoded.items.find(i => i.address === 'thm-exr-5')?.summary === '设 $\\delta(a)=|a|$，考察 $\\frac{a}{b}$ 的运算。'
    && decoded.warnings.some(w => w.code === 'repaired-address'),
    decoded?.errors)
}

/* --------------------------------------------------------- invalid stays -- */

{
  ok('plain prose with no object still yields null', parseModelJson('模型今天不想输出 JSON。') === null)
  ok('a JSON array is not accepted as an object', parseModelJson('[1,2,3]') === null)
  ok('empty / non-string input yields null', parseModelJson('') === null && parseModelJson(null) === null && parseModelJson(undefined) === null)
  ok('a LaTeX-broken reply that is otherwise not an object does not get invented into one',
    parseModelJson(String.raw`{ this is not json: $\delta$ }`) === null)
  const truncated = String.raw`{"items":[{"address":"a","summary":"$\delta$` // unclosed on purpose
  ok('a truncated LaTeX reply returns null instead of a guessed partial object',
    parseModelJson(truncated) === null, parseModelJson(truncated))
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`MINDMAP JSON REPAIR FAILED (${failures})`)
  process.exit(1)
}
console.log('mindmap json repair ok')
