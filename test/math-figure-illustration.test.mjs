/**
 * Browser/Node illustration renderer: validation, deterministic layout,
 * semantic SVG output, prompt guides and hostile-text escaping.
 *
 *   node test/math-figure-illustration.test.mjs
 *
 * Runs with plain Node: no DOM, no Typst, no browser, no network.
 */
import {
  ILLUSTRATION_KINDS,
  ILLUSTRATION_KIND_INFO,
  ILLUSTRATION_LIMITS,
  ILLUSTRATION_SCHEMA_VERSION,
  IllustrationValidationError,
  illustrationPromptGuide,
  isIllustrationKind,
  normalizeIllustration,
  renderIllustrationSvg,
  validateIllustration,
} from '../packages/math-figure/src/illustration/index.js'
import {
  layoutTextBox,
  measureText,
  wrapText,
} from '../packages/math-figure/src/illustration/text.js'
import {
  layoutRichLabel,
  mathStyleElement,
  renderRichLabelHtml,
} from '../packages/math-figure/src/illustration/rich-text.js'
import {
  mathExtents,
  mathStyleSheet,
  splitLabel,
} from '../packages/math-figure/src/illustration/math-text.js'
import { estimateMathWidth } from '../packages/math-figure/src/illustration/math-measure.js'
import { renderMarkdownHtml } from '../src/host/html-render.js'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/** Deep copy through JSON, enough for these plain documents. */
function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

/** Codes in a validation result. */
function codes(result) {
  return result.errors.map(error => error.code)
}

/** Whether a validation error with `code` exists at a path containing `fragment`. */
function hasError(result, code, pathFragment) {
  return result.errors.some(error => error.code === code && error.path.includes(pathFragment))
}

/** A safe standalone SVG: no active/external content. */
function safeSvg(svg) {
  return svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')
    && !/<(script|style|image|foreignObject|iframe|object|embed)\b/iu.test(svg)
    && !/(?:href|src)\s*=/iu.test(svg)
    && !/url\(/iu.test(svg)
    && !/\son[a-z]+\s*=/iu.test(svg)
    && !/NaN|Infinity|undefined/u.test(svg)
    && svg.includes('font-family="-apple-system')
    && svg.includes('fill="#fffdf9"')
}

/** Count non-overlapping occurrences of `needle`. */
function count(haystack, needle) {
  return haystack.split(needle).length - 1
}

/** Text of the one `<g>` carrying a given semantic data attribute. */
function groupOf(svg, attribute, value) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const match = svg.match(new RegExp(`<g[^>]*${attribute}="${escaped}"[^>]*>[\\s\\S]*?<\\/g>`, 'u'))
  return match === null ? '' : match[0]
}

/** Attributes of one opening tag, as a plain object. */
function tagAttrs(tag) {
  const attrs = {}
  for (const match of tag.matchAll(/([A-Za-z_:][-A-Za-z0-9_:.]*)="([^"]*)"/gu)) attrs[match[1]] = match[2]
  return attrs
}

/**
 * A math SVG is self-contained: the only URLs are W3C namespace ids and
 * `data:font/woff2` payloads, there is no script/handler/link, and every
 * formula is renderer-generated KaTeX HTML inside the SVG's own markup.
 */
function safeMathSvg(svg) {
  if (!svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')) return false
  if (/<(script|iframe|object|embed|image|link|meta|base|form|video|audio)\b/iu.test(svg)) return false
  if (/(?:href|src)\s*=/iu.test(svg)) return false
  if (/\son[a-z]+\s*=/iu.test(svg)) return false
  if (/javascript:|@import|expression\(/iu.test(svg)) return false
  const external = [...svg.matchAll(/https?:\/\/[^\s"'<>)]+/gu)].map(match => match[0])
  if (!external.every(url => url.startsWith('http://www.w3.org/'))) return false
  const urls = [...svg.matchAll(/url\(([^)]*)\)/gu)].map(match => match[1].trim())
  if (urls.length === 0 || !urls.every(url => url.startsWith('data:font/woff2;base64,'))) return false
  // Base64 payloads can contain the letter run "NaN"; only geometry is checked.
  if (/NaN|Infinity|undefined/u.test(svg.replace(/<style>[\s\S]*?<\/style>/gu, ''))) return false
  return svg.includes('fill="#fffdf9"')
    && svg.includes('data-mi-layer="math-style"')
    && svg.includes('class="mi-math"')
}

/**
 * Sample one orthogonal M/L/Q path into a polyline (quadratic corners sampled
 * at quarter steps). Argument paths never contain a cubic C command.
 */
function pathPolyline(d) {
  const tokens = d.match(/[MLQ]|-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/giu) ?? []
  let index = 0
  let command = ''
  let current = [0, 0]
  const points = []
  const read = () => {
    const value = Number(tokens[index])
    index += 1
    return value
  }
  while (index < tokens.length) {
    if (/^[MLQ]$/iu.test(tokens[index])) {
      command = tokens[index].toUpperCase()
      index += 1
    }
    if (command === 'M') {
      current = [read(), read()]
      points.push(current)
      command = 'L'
    } else if (command === 'L') {
      current = [read(), read()]
      points.push(current)
    } else if (command === 'Q') {
      const control = [read(), read()]
      const end = [read(), read()]
      for (let t = 0.25; t <= 1.0001; t += 0.25) {
        const mt = 1 - t
        points.push([
          mt * mt * current[0] + 2 * mt * t * control[0] + t * t * end[0],
          mt * mt * current[1] + 2 * mt * t * control[1] + t * t * end[1],
        ])
      }
      current = end
    } else {
      throw new Error(`unexpected path command ${command}`)
    }
  }
  return points
}

/**
 * Parse an argument SVG into nodes (from the node rects), edges (path, sampled
 * polyline, arrow tip and arrow count). Plain-label documents are expected
 * here, so a node group contains no nested `<g>`.
 */
function argumentGeometry(svg) {
  const nodes = []
  for (const match of svg.matchAll(/<g class="mi-(statement|step)"([^>]*)>([\s\S]*?)<\/g>/gu)) {
    const attrs = tagAttrs(match[2])
    const rect = /<rect [^>]*>/u.exec(match[3])
    if (rect === null) continue
    const box = tagAttrs(rect[0])
    nodes.push({
      id: attrs['data-mi-id'] ?? attrs['data-mi-step'],
      role: match[1],
      x: Number(box.x),
      y: Number(box.y),
      w: Number(box.width),
      h: Number(box.height),
    })
  }
  const nodeById = new Map(nodes.map(node => [node.id, node]))
  const edges = []
  for (const match of svg.matchAll(/<g data-mi-edge="([^"]*)"[^>]*data-mi-role="([^"]*)" data-mi-from="([^"]*)" data-mi-to="([^"]*)"[^>]*>([\s\S]*?)<\/g>/gu)) {
    const path = /<path d="([^"]*)"/u.exec(match[5])
    const polygon = /<polygon points="([^"]*)"/u.exec(match[5])
    const d = path === null ? '' : path[1]
    edges.push({
      key: match[1],
      role: match[2],
      from: match[3],
      to: match[4],
      d,
      points: d === '' ? [] : pathPolyline(d),
      tip: polygon === null ? null : polygon[1].split(' ')[0].split(',').map(Number),
      arrows: count(match[5], '<polygon'),
    })
  }
  return { nodes, nodeById, edges }
}

/** Whether segment a→b enters a rectangle inset by `inset` (Liang–Barsky). */
function segmentEntersRect(a, b, rect, inset = 1) {
  const minX = rect.x + inset
  const maxX = rect.x + rect.w - inset
  const minY = rect.y + inset
  const maxY = rect.y + rect.h - inset
  if (minX >= maxX || minY >= maxY) return false
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  let t0 = 0
  let t1 = 1
  const p = [-dx, dx, -dy, dy]
  const q = [a[0] - minX, maxX - a[0], a[1] - minY, maxY - a[1]]
  for (let k = 0; k < 4; k += 1) {
    if (Math.abs(p[k]) < 1e-12) {
      if (q[k] < 0) return false
      continue
    }
    const t = q[k] / p[k]
    if (p[k] < 0) {
      if (t > t1) return false
      if (t > t0) t0 = t
    } else {
      if (t < t0) return false
      if (t < t1) t1 = t
    }
  }
  return t0 <= t1
}

/** Edge segments that enter some node's box (endpoints excluded by the inset). */
function edgesThroughNodes(geometry) {
  const hits = []
  for (const edge of geometry.edges) {
    for (let index = 0; index < edge.points.length - 1; index += 1) {
      for (const node of geometry.nodes) {
        if (segmentEntersRect(edge.points[index], edge.points[index + 1], node, 1)) {
          hits.push(`${edge.key}@${index}→${node.id}`)
        }
      }
    }
  }
  return hits
}

/** Pairs of arrow tips into the same target that sit closer than `minimum` px. */
function crowdedTips(geometry, minimum = 12) {
  const byTarget = new Map()
  for (const edge of geometry.edges) {
    if (edge.tip === null) continue
    if (!byTarget.has(edge.to)) byTarget.set(edge.to, [])
    byTarget.get(edge.to).push({ key: edge.key, tip: edge.tip })
  }
  const problems = []
  for (const [target, list] of byTarget) {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const distance = Math.hypot(list[i].tip[0] - list[j].tip[0], list[i].tip[1] - list[j].tip[1])
        if (distance < minimum) problems.push(`${target}:${list[i].key}/${list[j].key}=${distance.toFixed(1)}`)
      }
    }
  }
  return problems
}

/** Whether nodes pairwise overlap (with `gap` px of air) or leave the canvas. */
function layoutProblems(geometry, width, height) {
  const problems = []
  for (let i = 0; i < geometry.nodes.length; i += 1) {
    for (let j = i + 1; j < geometry.nodes.length; j += 1) {
      const a = geometry.nodes[i]
      const b = geometry.nodes[j]
      if (a.x < b.x + b.w + 2 && b.x < a.x + a.w + 2 && a.y < b.y + b.h + 2 && b.y < a.y + a.h + 2) {
        problems.push(`overlap ${a.id}/${b.id}`)
      }
    }
  }
  for (const node of geometry.nodes) {
    if (node.x < -1e-6 || node.y < -1e-6 || node.x + node.w > width + 1e-6 || node.y + node.h > height + 1e-6) {
      problems.push(`outside ${node.id}`)
    }
  }
  return problems
}

/* ------------------------------------------------------------- sample docs -- */

const argument = {
  schema: ILLUSTRATION_SCHEMA_VERSION,
  kind: 'argument',
  id: 'arg-composite-injective',
  title: '复合映射单射推出因子单射',
  scope: {
    level: 'card',
    book: 'linear-algebra',
    chapter: 'c03',
    address: 'thm-prop-3.4',
  },
  target: 'goal',
  statements: [
    { id: 'hyp', kind: 'given', label: 'g∘f 是单射' },
    { id: 'pick', kind: 'assumption', label: '任取 x₁,x₂∈V，设 f(x₁)=f(x₂)' },
    { id: 'gf-eq', kind: 'claim', label: '(g∘f)(x₁)=(g∘f)(x₂)' },
    { id: 'eq', kind: 'claim', label: 'x₁=x₂' },
    { id: 'goal', kind: 'goal', label: 'f 是单射' },
  ],
  steps: [
    {
      id: 's-apply',
      kind: 'infer',
      premises: ['pick'],
      conclusion: 'gf-eq',
      rule: '两边作用 g',
    },
    {
      id: 's-inj',
      kind: 'infer',
      premises: ['hyp', 'gf-eq'],
      conclusion: 'eq',
      rule: 'g∘f 单射',
      evidence: [
        { kind: 'note-block', block: 'blk-12' },
        { kind: 'pdf-page', page: 57 },
      ],
    },
    {
      id: 's-end',
      kind: 'discharge',
      premises: ['eq'],
      conclusion: 'goal',
      rule: '单射定义',
      discharges: ['pick'],
    },
  ],
  layout: { rankdir: 'TB' },
}

const commutative = {
  schema: ILLUSTRATION_SCHEMA_VERSION,
  kind: 'commutative',
  id: 'pullback-sets',
  title: '集合的拉回方块',
  scope: {
    level: 'card',
    book: 'category-theory',
    chapter: 'c02',
    address: 'thm-def-2.7',
  },
  objects: [
    { id: 'P', label: 'A ×C B' },
    { id: 'B', label: 'B' },
    { id: 'A', label: 'A' },
    { id: 'C', label: 'C' },
  ],
  morphisms: [
    { id: 'pA', source: 'P', target: 'A', label: 'p₁' },
    { id: 'pB', source: 'P', target: 'B', label: 'p₂' },
    { id: 'f', source: 'A', target: 'C', label: 'f' },
    { id: 'g', source: 'B', target: 'C', label: 'g' },
  ],
  cells: [
    {
      id: 'pb',
      kind: 'pullback',
      corners: ['P', 'B', 'A', 'C'],
      equations: [{ left: ['pA', 'f'], right: ['pB', 'g'] }],
    },
  ],
  layout: { template: 'pullback' },
}

const mindmap = {
  schema: ILLUSTRATION_SCHEMA_VERSION,
  kind: 'mindmap',
  id: 'map-ch-continuity',
  title: '第 4 章 · 连续与紧性',
  scope: { level: 'chapter', book: 'real-analysis', chapter: 'c04' },
  root: 'ch-continuity',
  nodes: [
    { id: 'ch-continuity', parent: null, kind: 'chapter', label: '连续与紧性' },
    { id: 'sec-cont', parent: 'ch-continuity', kind: 'section', label: '连续映射' },
    {
      id: 'def-cont',
      parent: 'sec-cont',
      kind: 'definition',
      label: '连续：lim x→a f(x)=f(a)',
      refs: [{ kind: 'note-block', block: 'blk-12' }],
    },
    {
      id: 'thm-evt',
      parent: 'sec-cont',
      kind: 'theorem',
      label: '紧集上连续函数一致连续',
      refs: [{ kind: 'note-block', block: 'blk-17' }],
    },
    {
      id: 'proof-evt',
      parent: 'thm-evt',
      kind: 'method',
      label: '证明思路：有限开覆盖',
      refs: [{ kind: 'note-block', block: 'blk-18' }],
    },
    { id: 'sec-compact', parent: 'ch-continuity', kind: 'section', label: '紧致性' },
    {
      id: 'def-cover',
      parent: 'sec-compact',
      kind: 'definition',
      label: '开覆盖与有限子覆盖',
      refs: [{ kind: 'note-block', block: 'blk-21' }],
    },
    {
      id: 'warn-compact',
      parent: 'sec-compact',
      kind: 'pitfall',
      label: '有界闭 ≠ 紧（一般拓扑空间）',
      refs: [{ kind: 'note-block', block: 'blk-24' }],
    },
  ],
}

/* -------------------------------------------------------------- public API -- */

ok('schema version is the dsh.illustration/1 marker', ILLUSTRATION_SCHEMA_VERSION === 'dsh.illustration/1')
ok('the three kinds and their info are exposed',
  ILLUSTRATION_KINDS.length === 3
  && ILLUSTRATION_KINDS.every(kind => typeof ILLUSTRATION_KIND_INFO[kind]?.label === 'string')
  && ILLUSTRATION_KIND_INFO.argument.scope === 'card'
  && ILLUSTRATION_KIND_INFO.mindmap.scope === 'chapter')
ok('kind helper accepts only the three kinds',
  isIllustrationKind('argument') && isIllustrationKind('mindmap') && !isIllustrationKind('graph'))
ok('numeric limits are sane',
  ILLUSTRATION_LIMITS.argument.statements === 24
  && ILLUSTRATION_LIMITS.argument.steps === 32
  && ILLUSTRATION_LIMITS.mindmap.nodes === 80
  && ILLUSTRATION_LIMITS.commutative.objects === 16)

/* ---------------------------------------------------------- argument: valid -- */

{
  const inputBefore = JSON.stringify(argument)
  const verdict = validateIllustration(argument)
  ok('argument sample validates', verdict.ok && verdict.errors.length === 0, verdict.errors)
  ok('argument sample has no warnings', verdict.warnings.length === 0, verdict.warnings)
  const normalized = normalizeIllustration(argument)
  ok('normalization fills argument defaults without mutating input',
    normalized.layout.rankdir === 'TB'
    && normalized.steps[0].kind === 'infer'
    && normalized.steps[1].premises.length === 2
    && JSON.stringify(argument) === inputBefore)
  ok('argument keeps its evidence refs', normalized.steps[1].evidence?.length === 2)

  const withDraft = clone(argument)
  delete withDraft.layout
  ok('argument defaults rankdir to TB', normalizeIllustration(withDraft).layout.rankdir === 'TB')

  const drawing = renderIllustrationSvg(argument)
  ok('argument drawing has usable dimensions and warnings array',
    drawing.width > 280 && drawing.height > 350 && drawing.warnings.length === 0,
    { width: drawing.width, height: drawing.height })
  ok('argument drawing is safe, standalone SVG', safeSvg(drawing.svg))
  ok('argument SVG declares its kind, id and viewBox',
    drawing.svg.includes(`data-mi-kind="argument" data-mi-id="${argument.id}"`)
    && drawing.svg.includes(`viewBox="0 0 ${drawing.width} ${drawing.height}"`))
  ok('every statement and step is represented semantically',
    count(drawing.svg, 'class="mi-statement"') === 5
    && count(drawing.svg, 'class="mi-step"') === 3
    && ['hyp', 'pick', 'gf-eq', 'eq', 'goal'].every(id => drawing.svg.includes(`data-mi-id="${id}"`))
    && ['s-apply', 's-inj', 's-end'].every(id => drawing.svg.includes(`data-mi-step="${id}"`)))
  ok('hyperedges and discharge edges are visible in the graph output',
    count(drawing.svg, 'data-mi-edge=') === 8
    && count(drawing.svg, '<polygon') === 8
    && drawing.svg.includes('data-mi-role="premise"')
    && drawing.svg.includes('data-mi-role="conclusion"')
    && drawing.svg.includes('data-mi-role="discharge"'))
  ok('step evidence is serialized as a semantic attribute and a caption line',
    drawing.svg.includes('data-mi-evidence="note-block:blk-12 pdf-page:57"')
    && drawing.svg.includes('证据：blk-12'))
  ok('argument labels are plain SVG text with a system font stack',
    drawing.svg.includes('>g∘f 是单射<') || drawing.svg.includes('>g∘f 是单射</tspan>')
    && drawing.svg.includes('f 是单射')
    && drawing.svg.includes("'Segoe UI'")
    && !drawing.svg.includes('<text font-family='))
  ok('argument render is deterministic and leaves the input unchanged',
    drawing.svg === renderIllustrationSvg(argument).svg
    && JSON.stringify(argument) === inputBefore)

  const lr = clone(argument)
  lr.layout.rankdir = 'LR'
  const lrDrawing = renderIllustrationSvg(lr)
  ok('argument LR transposes the layered layout',
    lrDrawing.width > lrDrawing.height && safeSvg(lrDrawing.svg),
    { width: lrDrawing.width, height: lrDrawing.height })

  const warningsDoc = clone(argument)
  warningsDoc.statements.push({ id: 'side', kind: 'claim', label: '旁支结论' })
  warningsDoc.statements.push({ id: 'side-given', kind: 'given', label: '旁支条件' })
  warningsDoc.steps.push({ id: 's-side', kind: 'infer', premises: ['side-given'], conclusion: 'side', rule: '旁支' })
  const warned = validateIllustration(warningsDoc)
  ok('a dead branch is legal but warned',
    warned.ok && warned.warnings.some(item => item.code === 'step-not-reaching-target'),
    warned.warnings)
}

/* -------------------------------------------------------- argument: invalid -- */

{
  const cyclic = clone(argument)
  cyclic.statements = [
    { id: 'g', kind: 'given', label: '已知' },
    { id: 'c1', kind: 'claim', label: 'C1' },
    { id: 'c2', kind: 'claim', label: 'C2' },
    { id: 'goal', kind: 'goal', label: '目标' },
  ]
  cyclic.target = 'goal'
  cyclic.steps = [
    { id: 's1', premises: ['g'], conclusion: 'c1', rule: 'r1' },
    { id: 's2', premises: ['c1'], conclusion: 'c2', rule: 'r2' },
    { id: 's3', premises: ['c2'], conclusion: 'c1', rule: '循环' },
    { id: 's4', premises: ['c2'], conclusion: 'goal', rule: 'r4' },
  ]
  const cycleVerdict = validateIllustration(cyclic)
  ok('argument cycles are rejected', !cycleVerdict.ok && codes(cycleVerdict).includes('cycle'), cycleVerdict.errors)
  let cycleThrew = false
  try {
    renderIllustrationSvg(cyclic)
  } catch (error) {
    cycleThrew = error instanceof IllustrationValidationError
      && Array.isArray(error.errors)
      && error.errors.some(item => item.code === 'cycle')
  }
  ok('rendering a cycle throws IllustrationValidationError with errors', cycleThrew)

  const dangling = clone(argument)
  dangling.steps[1].premises[1] = 'not-a-statement'
  const danglingVerdict = validateIllustration(dangling)
  ok('dangling argument premises fail at the exact field',
    !danglingVerdict.ok && hasError(danglingVerdict, 'dangling-ref', 'steps[1].premises[1]'),
    danglingVerdict.errors)

  const badTarget = clone(argument)
  badTarget.target = 'gf-eq'
  const targetVerdict = validateIllustration(badTarget)
  ok('target must point at the goal', !targetVerdict.ok && codes(targetVerdict).includes('target-not-goal'))

  const twoGoals = clone(argument)
  twoGoals.statements.push({ id: 'goal2', kind: 'goal', label: '另一个目标' })
  ok('exactly one goal is required',
    codes(validateIllustration(twoGoals)).includes('goal-count'))

  const missingInference = clone(argument)
  missingInference.statements.push({ id: 'orphan', kind: 'claim', label: '没有推理步骤' })
  const orphanVerdict = validateIllustration(missingInference)
  ok('a claim without an incoming step is rejected',
    !orphanVerdict.ok && hasError(orphanVerdict, 'missing-inference', 'statements[5]'),
    orphanVerdict.errors)

  const badCase = clone(argument)
  badCase.steps[0].kind = 'case'
  ok('case steps need at least two premises',
    codes(validateIllustration(badCase)).includes('case-premises'))

  const badDischarge = clone(argument)
  badDischarge.steps[2].discharges = ['hyp']
  ok('discharge must release an assumption statement',
    codes(validateIllustration(badDischarge)).includes('discharge-not-assumption'))

  const evidenceDoc = clone(argument)
  evidenceDoc.steps[0].evidence = [{ kind: 'note-block', block: 'block-12' }, { kind: 'pdf-page', page: 0 }]
  const evidenceVerdict = validateIllustration(evidenceDoc)
  ok('bad evidence refs are rejected structurally',
    hasError(evidenceVerdict, 'invalid-block-ref', 'steps[0].evidence[0].block')
    && hasError(evidenceVerdict, 'invalid-page', 'steps[0].evidence[1].page'),
    evidenceVerdict.errors)

  const extra = clone(argument)
  extra.foo = 'bar'
  ok('unknown top-level fields are rejected', codes(validateIllustration(extra)).includes('unknown-field'))

  const tooMany = clone(argument)
  for (let index = 0; index < 20; index += 1) {
    tooMany.statements.push({ id: `extra-${index}`, kind: 'claim', label: `分支 ${index}` })
  }
  ok('the statement limit is enforced',
    codes(validateIllustration(tooMany)).includes('too-many'))

  const badShape = validateIllustration({ schema: ILLUSTRATION_SCHEMA_VERSION, kind: 'argument' })
  ok('malformed argument reports errors without throwing',
    badShape.ok === false && badShape.errors.length > 0)
}

/* ------------------------------------------------------- commutative: valid -- */

{
  const verdict = validateIllustration(commutative)
  ok('commutative pullback sample validates', verdict.ok, verdict.errors)
  const normalized = normalizeIllustration(commutative)
  const positions = Object.fromEntries(normalized.objects.map(object => [object.id, object.at.join(',')]))
  ok('pullback template positions its four objects TL,TR,BL,BR',
    positions.P === '0,0' && positions.B === '1,0' && positions.A === '0,1' && positions.C === '1,1',
    positions)
  ok('commutative normalization fills arrow defaults',
    normalized.morphisms[0].line === 'solid'
    && normalized.morphisms[0].head === 'to'
    && normalized.morphisms[0].bend === 'auto'
    && normalized.layout.template === 'pullback')

  const drawing = renderIllustrationSvg(commutative)
  ok('commutative drawing has usable size and clean SVG',
    drawing.width > 180 && drawing.height > 140 && safeSvg(drawing.svg),
    { width: drawing.width, height: drawing.height })
  ok('commutative semantic roles are all present',
    count(drawing.svg, 'data-mi-role="object"') === 4
    && count(drawing.svg, 'data-mi-role="morphism"') === 4
    && drawing.svg.includes('data-mi-cell="pb" data-mi-cell-kind="pullback"'))
  ok('commutative labels and pullback badge are rendered',
    ['A ×C B', 'B', 'A', 'C', 'p₁', 'p₂', 'f', 'g', '拉回'].every(text => drawing.svg.includes(text)))
  ok('commutative cells keep explicit equations in normalized output',
    normalized.cells?.[0]?.equations?.[0]?.left.join('>') === 'pA>f'
    && normalized.cells?.[0]?.equations?.[0]?.right.join('>') === 'pB>g')
  ok('commutative render is deterministic',
    drawing.svg === renderIllustrationSvg(commutative).svg)

  const square = clone(commutative)
  delete square.cells
  delete square.layout
  const squareNormalized = normalizeIllustration(square)
  const squareDrawing = renderIllustrationSvg(square)
  ok('four objects without positions default to a square grid',
    squareNormalized.layout.template === 'square'
    && squareNormalized.objects[0].at.join(',') === '0,0'
    && safeSvg(squareDrawing.svg)
    && !squareDrawing.svg.includes('data-mi-cell='))

  const templateOnly = clone(square)
  templateOnly.layout = { template: 'pullback' }
  const templateVerdict = validateIllustration(templateOnly)
  ok('a pullback template without a semantic cell validates with a warning',
    templateVerdict.ok
    && templateVerdict.warnings.some(item => item.code === 'template-without-cell'),
    templateVerdict.warnings)
  ok('template name alone never draws a pullback badge',
    !renderIllustrationSvg(templateOnly).svg.includes('data-mi-cell-kind="pullback"'))

  const custom = {
    ...clone(commutative),
    layout: { template: 'custom' },
    objects: [
      { id: 'P', label: '起', at: [0, 0] },
      { id: 'B', label: '右', at: [2, 0] },
      { id: 'A', label: '下', at: [0, 1] },
      { id: 'C', label: '终', at: [2, 1] },
    ],
  }
  delete custom.cells
  ok('custom grid positions are honored', validateIllustration(custom).ok)
  const customDrawing = renderIllustrationSvg(custom)
  ok('custom grid renders at explicit cells', customDrawing.width > 180 && safeSvg(customDrawing.svg))

  const aliased = clone(custom)
  aliased.objects = [{ id: 'A', label: 'A', at: [0, 0] }, { id: 'B', label: 'B', at: [1, 0] }]
  aliased.arrows = [{ id: 'f', source: 'A', target: 'B', label: 'f' }]
  delete aliased.morphisms
  const aliasedNormalized = normalizeIllustration(aliased)
  ok('arrows is accepted as an input alias and normalized to morphisms',
    aliasedNormalized.morphisms.length === 1
    && aliasedNormalized.morphisms[0].id === 'f'
    && aliasedNormalized.arrows === undefined
    && validateIllustration(aliased).ok)
}

/* --------------------------------------------------- commutative: invalid -- */

{
  const noPosition = {
    ...clone(commutative),
    objects: [{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }, { id: 'C', label: 'C' }],
    morphisms: [{ id: 'f', source: 'A', target: 'B' }],
    layout: { template: 'custom' },
  }
  delete noPosition.cells
  const noPositionVerdict = validateIllustration(noPosition)
  ok('custom layout without at is rejected',
    !noPositionVerdict.ok && hasError(noPositionVerdict, 'missing-position', 'objects[0].at'),
    noPositionVerdict.errors)

  const selfLoop = {
    ...clone(commutative),
    objects: [{ id: 'A', label: 'A', at: [0, 0] }],
    morphisms: [{ id: 'f', source: 'A', target: 'A' }],
    layout: { template: 'custom' },
  }
  delete selfLoop.cells
  ok('self-loops are rejected', codes(validateIllustration(selfLoop)).includes('self-loop'))

  const duplicateCell = {
    ...clone(commutative),
    objects: [{ id: 'A', label: 'A', at: [0, 0] }, { id: 'B', label: 'B', at: [0, 0] }],
    morphisms: [{ id: 'f', source: 'A', target: 'B' }],
    layout: { template: 'custom' },
  }
  delete duplicateCell.cells
  ok('two objects cannot share a grid cell',
    codes(validateIllustration(duplicateCell)).includes('duplicate-position'))

  const missingLeg = clone(commutative)
  missingLeg.morphisms = missingLeg.morphisms.filter(morphism => morphism.id !== 'pA')
  const legVerdict = validateIllustration(missingLeg)
  ok('a pullback cell without its four directed legs is rejected',
    !legVerdict.ok && hasError(legVerdict, 'missing-leg', 'cells[0].corners'),
    legVerdict.errors)

  const badEquation = clone(commutative)
  badEquation.cells[0].equations = [{ left: ['pA', 'g'], right: ['pB', 'f'] }]
  const equationVerdict = validateIllustration(badEquation)
  ok('cell equations must be composable',
    !equationVerdict.ok && codes(equationVerdict).includes('not-composable'),
    equationVerdict.errors)

  const badEquationEnds = clone(commutative)
  badEquationEnds.cells[0].equations = [{ left: ['pA', 'f'], right: ['pB'] }]
  ok('both sides of a cell equation must share endpoints',
    codes(validateIllustration(badEquationEnds)).includes('equation-endpoints'))

  const bothNames = clone(commutative)
  bothNames.arrows = bothNames.morphisms
  ok('morphisms and arrows cannot both be supplied',
    codes(validateIllustration(bothNames)).includes('conflicting-alias'))

  const badCellKind = clone(commutative)
  badCellKind.cells[0].kind = 'limit'
  ok('cell kinds are closed', codes(validateIllustration(badCellKind)).includes('invalid-enum'))

  const manyObjects = []
  for (let index = 0; index < ILLUSTRATION_LIMITS.commutative.objects + 1; index += 1) {
    manyObjects.push({ id: `O${index}`, label: `O${index}`, at: [index, 0] })
  }
  const overflow = {
    ...clone(commutative),
    objects: manyObjects,
    morphisms: [{ id: 'f', source: 'O0', target: 'O1' }],
    layout: { template: 'custom' },
  }
  delete overflow.cells
  ok('object count limit is enforced',
    codes(validateIllustration(overflow)).includes('too-many'))
}

/* -------------------------------------------- commutative: arrows and heads -- */

{
  const lanes = {
    schema: ILLUSTRATION_SCHEMA_VERSION,
    kind: 'commutative',
    id: 'arrow-styles',
    title: '箭头样式',
    scope: { level: 'card', book: 'b', chapter: 'c01', address: 'thm-ex-1.1' },
    objects: [{ id: 'A', label: 'A', at: [0, 0] }, { id: 'B', label: 'B', at: [1, 0] }],
    morphisms: [
      { id: 'hook', source: 'A', target: 'B', label: '↪', head: 'hook' },
      { id: 'two', source: 'A', target: 'B', label: '↠', head: 'twohead', line: 'dashed' },
      { id: 'plain', source: 'B', target: 'A', head: 'none' },
      { id: 'back', source: 'B', target: 'A', label: 'h' },
    ],
    layout: { template: 'custom' },
  }
  const drawing = renderIllustrationSvg(lanes)
  const hookGroup = groupOf(drawing.svg, 'data-mi-morphism', 'hook')
  const twoGroup = groupOf(drawing.svg, 'data-mi-morphism', 'two')
  const plainly = groupOf(drawing.svg, 'data-mi-morphism', 'plain')
  ok('commutative arrow-head variants render',
    count(hookGroup, '<polygon') === 1
    && count(twoGroup, '<polygon') === 2
    && twoGroup.includes('stroke-dasharray="5 4"')
    && count(plainly, '<polygon') === 0,
    { hook: hookGroup.length, two: twoGroup.length, plain: plainly.length })
  ok('parallel arrows receive distinct curved lanes',
    ['hook', 'two', 'plain', 'back'].every(id => groupOf(drawing.svg, 'data-mi-morphism', id).includes(' Q ')),
    drawing.svg.match(/<path d="[^"]+"/gu))
  const backed = groupOf(drawing.svg, 'data-mi-morphism', 'back')
  ok('arrow fields are carried as semantic attributes',
    backed.includes('data-mi-from="B" data-mi-to="A" data-mi-line="solid" data-mi-head="to" data-mi-bend="auto"')
    && backed.includes('data-mi-label="h"'))

  const explicit = {
    ...clone(lanes),
    morphisms: [
      { id: 'one', source: 'A', target: 'B', label: 'f', bend: 'left' },
      { id: 'two', source: 'A', target: 'B', label: 'g', bend: 'right' },
    ],
  }
  const explicitDrawing = renderIllustrationSvg(explicit)
  ok('explicit left/right bends are honored and serialized',
    groupOf(explicitDrawing.svg, 'data-mi-morphism', 'one').includes(' Q ')
    && groupOf(explicitDrawing.svg, 'data-mi-morphism', 'two').includes(' Q ')
    && explicitDrawing.svg.includes('data-mi-bend="left"')
    && explicitDrawing.svg.includes('data-mi-bend="right"'))

  const diagonal = {
    ...clone(lanes),
    objects: [
      { id: 'A', label: 'A', at: [0, 0] },
      { id: 'B', label: 'B', at: [1, 1] },
    ],
    morphisms: [{ id: 'diag', source: 'A', target: 'B', label: '斜' }],
    layout: { template: 'custom' },
  }
  const diagonalDrawing = renderIllustrationSvg(diagonal)
  ok('a diagonal arrow clips at both boxes and keeps finite label coordinates',
    safeSvg(diagonalDrawing.svg)
    && diagonalDrawing.width > 100
    && diagonalDrawing.height > 100
    && groupOf(diagonalDrawing.svg, 'data-mi-morphism', 'diag').includes(' L '))
}

/* ------------------------------------------------------------- mind-map valid -- */

{
  const verdict = validateIllustration(mindmap)
  ok('mind-map sample validates', verdict.ok, verdict.errors)
  const drawing = renderIllustrationSvg(mindmap)
  ok('mind-map drawing has usable size and clean SVG',
    drawing.width > 600 && drawing.height > 200 && safeSvg(drawing.svg),
    { width: drawing.width, height: drawing.height })
  ok('all mind-map nodes and edges are semantic',
    count(drawing.svg, 'data-mi-role="node"') === 8
    && count(drawing.svg, 'data-mi-edge=') === 7
    && drawing.svg.includes('data-mi-node-kind="chapter"')
    && drawing.svg.includes('data-mi-node-kind="pitfall"')
    && drawing.svg.includes('data-mi-parent="thm-evt"'))
  ok('note-block refs are attributes and visible footer captions',
    drawing.svg.includes('data-mi-refs="blk-12"')
    && drawing.svg.includes('data-mi-refs="blk-24"')
    && drawing.svg.includes('注：blk-12')
    && drawing.svg.includes('注：blk-24'))
  ok('mind-map labels are rendered',
    ['连续与紧性', '紧集上连续函数一致连续', '证明思路：有限开覆盖', '有界闭 ≠ 紧（一般拓扑空间）'].every(label => drawing.svg.includes(label)))
  ok('mind-map render is deterministic', drawing.svg === renderIllustrationSvg(mindmap).svg)

  const manyRefs = clone(mindmap)
  manyRefs.nodes[2].refs = [
    { kind: 'note-block', block: 'blk-1' },
    { kind: 'note-block', block: 'blk-2' },
    { kind: 'note-block', block: 'blk-3' },
  ]
  ok('more than two refs are summarized with +N in the footer',
    renderIllustrationSvg(manyRefs).svg.includes('+1'))
  const noRefs = clone(mindmap)
  for (const node of noRefs.nodes) delete node.refs
  const noRefsDrawing = renderIllustrationSvg(noRefs)
  ok('refs are optional and omitted cleanly',
    validateIllustration(noRefs).ok
    && !noRefsDrawing.svg.includes('data-mi-refs=')
    && !noRefsDrawing.svg.includes('注：'))
}

/* ----------------------------------------------------------- mind-map invalid -- */

{
  const danglingParent = clone(mindmap)
  danglingParent.nodes.push({ id: 'lost', parent: 'missing-parent', kind: 'concept', label: '孤立' })
  const danglingVerdict = validateIllustration(danglingParent)
  ok('mind-map dangling parents are rejected',
    !danglingVerdict.ok && hasError(danglingVerdict, 'dangling-ref', 'nodes[8].parent'), danglingVerdict.errors)

  const cycle = clone(mindmap)
  cycle.nodes.push({ id: 'x', parent: 'y', kind: 'concept', label: 'X' })
  cycle.nodes.push({ id: 'y', parent: 'x', kind: 'concept', label: 'Y' })
  ok('mind-map cycles/disconnected components are rejected',
    codes(validateIllustration(cycle)).includes('disconnected'))

  const noRoot = clone(mindmap)
  noRoot.nodes[0].parent = 'sec-cont'
  ok('a mind map needs exactly one parent:null root',
    codes(validateIllustration(noRoot)).includes('root-count'))

  const wrongRoot = clone(mindmap)
  wrongRoot.nodes[0].kind = 'section'
  ok('the root must be a chapter node',
    codes(validateIllustration(wrongRoot)).includes('root-kind'))

  const secondRoot = clone(mindmap)
  secondRoot.nodes.push({ id: 'other-root', parent: null, kind: 'chapter', label: '第二根' })
  ok('multiple roots are rejected',
    codes(validateIllustration(secondRoot)).includes('root-count'))

  const badRef = clone(mindmap)
  badRef.nodes[2].refs[0].block = 'bad'
  ok('bad note-block refs are rejected',
    codes(validateIllustration(badRef)).includes('invalid-block-ref'))

  const badKind = clone(mindmap)
  badKind.nodes[1].kind = 'topic'
  ok('mind-map node kinds are closed',
    codes(validateIllustration(badKind)).includes('invalid-enum'))

  const tooMany = clone(mindmap)
  for (let index = 0; index < ILLUSTRATION_LIMITS.mindmap.nodes; index += 1) {
    tooMany.nodes.push({ id: `extra-${index}`, parent: 'ch-continuity', kind: 'concept', label: `额外 ${index}` })
  }
  ok('the 80-node mind-map limit is enforced',
    codes(validateIllustration(tooMany)).includes('too-many'))

  const tooDeep = clone(mindmap)
  let parent = 'warn-compact'
  for (let depth = 0; depth < 6; depth += 1) {
    const id = `deep-${depth}`
    tooDeep.nodes.push({ id, parent, kind: 'concept', label: `深度 ${depth}` })
    parent = id
  }
  ok('mind-map depth is capped',
    codes(validateIllustration(tooDeep)).includes('too-deep'))

  const duplicateSibling = clone(mindmap)
  duplicateSibling.nodes.push({ id: 'dup-sibling', parent: 'ch-continuity', kind: 'section', label: '紧致性' })
  const dupVerdict = validateIllustration(duplicateSibling)
  ok('duplicate sibling labels warn but still render',
    dupVerdict.ok && dupVerdict.warnings.some(item => item.code === 'duplicate-sibling-label'),
    dupVerdict.warnings)
  ok('a warned mind map still renders', safeSvg(renderIllustrationSvg(duplicateSibling).svg))
}

/* --------------------------------------------------------------- text layout -- */

{
  ok('CJK measurement is one em per glyph', Math.abs(measureText('连续映射', 20) - 80) < 1e-9)
  ok('Latin measurement is about 0.58 em per glyph', Math.abs(measureText('abcdef', 20) - 69.6) < 1e-9)
  const wrapped = wrapText('紧集上连续函数一致连续，并且这个标签足够长需要换行显示', 90, 13)
  ok('CJK labels wrap inside the width budget',
    wrapped.length > 1 && wrapped.every(line => line.width <= 90 + 1e-6),
    wrapped)
  const longWord = wrapText('abcdefghijklmnopqrstuvwxyz', 50, 13)
  ok('a long Latin token is split rather than overflowing',
    longWord.length > 1
    && longWord.every(line => line.width <= 50 + 1e-6)
    && longWord.map(line => line.text).join('') === 'abcdefghijklmnopqrstuvwxyz')
  const forced = wrapText('第一行\n第二行', 100, 13)
  ok('explicit newlines are preserved', forced.length === 2 && forced[0].text === '第一行' && forced[1].text === '第二行')
  const box = layoutTextBox('紧集上连续函数一致连续', {
    maxWidth: 120, paddingX: 10, paddingY: 7, fontSize: 13, lineHeight: 18,
  })
  ok('text boxes stay within the width cap and grow in height',
    box.width <= 120 && box.lines.length === 2 && box.height === box.lines.length * 18 + 14,
    box)

  const longLabel = clone(argument)
  longLabel.statements[1].label = '任取 x₁,x₂∈V，设 f(x₁)=f(x₂)，再把这个较长的假设标签继续写下去直到它需要自动换行'
  const longDrawing = renderIllustrationSvg(longLabel)
  const group = groupOf(longDrawing.svg, 'data-mi-id', 'pick')
  ok('a long argument label wraps into multiple SVG tspans',
    count(group, '<tspan') >= 2 && safeSvg(longDrawing.svg), { tspans: count(group, '<tspan') })
}

/* --------------------------------------------------------------- XML escaping -- */

{
  const hostile = {
    ...clone(commutative),
    title: '<script>alert("x")</script> & 标题',
    objects: [
      { id: 'P', label: 'A < B & "C"', at: [0, 0] },
      { id: 'Q', label: 'x > y \'z\'', at: [1, 0] },
    ],
    morphisms: [
      { id: 'f', source: 'P', target: 'Q', label: 'f<g & "h"' },
    ],
    layout: { template: 'custom' },
  }
  delete hostile.cells
  const verdict = validateIllustration(hostile)
  ok('plain mathematical punctuation and angle brackets are accepted', verdict.ok, verdict.errors)
  const drawing = renderIllustrationSvg(hostile)
  ok('hostile title and labels are XML-escaped in text',
    drawing.svg.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; 标题')
    && drawing.svg.includes('A &lt; B &amp; &quot;C&quot;')
    && drawing.svg.includes('x &gt; y &apos;z&apos;')
    && !drawing.svg.includes('<script>'))
  ok('quotes are also escaped inside data attributes',
    drawing.svg.includes('data-mi-label="f&lt;g &amp; &quot;h&quot;"'))
  ok('escaped output remains safe standalone SVG', safeSvg(drawing.svg))

  const control = clone(commutative)
  control.title = 'bad\u0001title'
  const controlVerdict = validateIllustration(control)
  ok('control characters are rejected rather than emitted',
    !controlVerdict.ok && hasError(controlVerdict, 'invalid-character', 'title'))

  const nonObject = validateIllustration(null)
  const arrayDoc = validateIllustration([])
  const wrongSchema = validateIllustration({ ...clone(argument), schema: 'dsh.illustration/2' })
  const wrongKind = validateIllustration({ ...clone(argument), kind: 'graph' })
  ok('non-object, array, wrong-schema and wrong-kind inputs all fail cleanly',
    !nonObject.ok && nonObject.errors[0]?.code === 'expected-object'
    && !arrayDoc.ok && arrayDoc.errors[0]?.code === 'expected-object'
    && codes(wrongSchema).includes('unsupported-schema')
    && codes(wrongKind).includes('invalid-kind'))
}

/* --------------------------------------------------------------- prompt guide -- */

{
  const exampleDocs = {}
  for (const kind of ILLUSTRATION_KINDS) {
    const guide = illustrationPromptGuide(kind)
    ok(`${kind} prompt guide is concise Chinese with JSON-only instruction`,
      guide.length > 600 && guide.length < 6000
      && guide.includes('只输出一个 JSON 对象')
      && guide.includes(ILLUSTRATION_SCHEMA_VERSION)
      && guide.includes(`kind="${kind}"`)
      && guide.includes('KaTeX')
      && guide.includes('$…$')
      && guide.includes('$$…$$')
      && guide.includes('trust:false')
      && guide.includes('\\href')
      && !guide.includes('禁止 LaTeX、$…$')
      && guide.includes('不要编造')
      && guide.includes('JSON')
      && !guide.includes('undefined'),
      { length: guide.length })
    const lastJson = guide.slice(guide.lastIndexOf('\n{\n') + 1)
    let example = null
    try {
      example = JSON.parse(lastJson)
    } catch {
      example = null
    }
    exampleDocs[kind] = example
    const exampleVerdict = example === null ? { ok: false, errors: [{ code: 'parse' }] } : validateIllustration(example)
    ok(`${kind} prompt guide embeds a valid JSON example`,
      example !== null && example.kind === kind && exampleVerdict.ok,
      exampleVerdict.errors)
  }
  ok('all three guide examples demonstrate KaTeX math',
    exampleDocs.argument.statements.some(statement => statement.label.includes('$'))
    && exampleDocs.argument.steps.some(step => step.rule.includes('$'))
    && exampleDocs.commutative.objects.some(object => object.label.includes('$'))
    && exampleDocs.commutative.morphisms.some(morphism => morphism.label.includes('$'))
    && exampleDocs.mindmap.nodes.some(node => node.label.includes('$')))
  ok('the argument guide example shows both inline and display formulas',
    exampleDocs.argument.statements.some(statement => /\$[^$]+\$/u.test(statement.label))
    && exampleDocs.argument.statements.some(statement => /\$\$[^$]+\$\$/u.test(statement.label)))
  const argumentGuide = illustrationPromptGuide('argument')
  ok('argument guide names hyperedges, evidence and no-invention rules',
    argumentGuide.includes('超边')
    && argumentGuide.includes('evidence')
    && argumentGuide.includes('不要跳过必要步骤或编造依据')
    && argumentGuide.includes('恰好一个 goal'))
  ok('the argument guide explains math labels and the trust limits',
    argumentGuide.includes('行内公式用 $…$')
    && argumentGuide.includes('独立公式用 $$…$$')
    && argumentGuide.includes('trust:false')
    && argumentGuide.includes('字面美元符号')
    && argumentGuide.includes('title 用纯文本'))
  const commGuide = illustrationPromptGuide('commutative')
  ok('commutative guide explains templates, cells and the arrow schema',
    commGuide.includes('layout.template')
    && commGuide.includes('corners')
    && commGuide.includes('morphisms')
    && commGuide.includes('template 只负责排布，不会声明语义'))
  const mapGuide = illustrationPromptGuide('mindmap')
  ok('mind-map guide explains flat nodes, depth and note-block refs',
    mapGuide.includes('扁平数组')
    && mapGuide.includes('note-block')
    && mapGuide.includes('禁止编造 block id'))
  let guideThrew = false
  try {
    illustrationPromptGuide('graph')
  } catch (error) {
    guideThrew = error instanceof RangeError
  }
  ok('unknown prompt-guide kind throws RangeError', guideThrew)
}

/* ------------------------------------------------------- math label parsing -- */

{
  const inline = splitLabel('设 $f:P\\to\\mathbb{R}$，且 $x>0$。')
  ok('splitLabel separates text from $…$ inline math',
    inline.error === null
    && inline.segments.length === 5
    && inline.segments[1].type === 'math'
    && inline.segments[1].display === false
    && inline.segments[1].tex === 'f:P\\to\\mathbb{R}'
    && inline.segments[3].tex === 'x>0',
    inline)
  const both = splitLabel('由 $x$ 与 $$y^{2}$$ 得')
  const bothMath = both.segments.filter(segment => segment.type === 'math')
  ok('splitLabel recognises $$…$$ display math between text runs',
    both.error === null
    && bothMath.length === 2
    && bothMath[0].display === false
    && bothMath[1].display === true
    && bothMath[1].tex === 'y^{2}',
    both)
  const dollar = splitLabel('价格 \\$5，且 $x>0$')
  ok('a backslash-dollar is literal text and does not open math',
    dollar.error === null
    && dollar.segments[0].type === 'text'
    && dollar.segments[0].value.includes('$5')
    && dollar.segments.some(segment => segment.type === 'math' && segment.tex === 'x>0'),
    dollar)
  ok('splitLabel reports unmatched $ and $$ delimiters instead of guessing',
    splitLabel('缺 $x').error?.code === 'unclosed-math'
    && splitLabel('缺 $$x$').error?.code === 'unclosed-math'
    && splitLabel('缺 $x$ 但 $$y').error?.code === 'unclosed-math')
  const plainParsed = splitLabel('g∘f 是单射')
  ok('a plain label has no math and no error',
    plainParsed.hasMath === false && plainParsed.error === null && plainParsed.segments.length === 1)
}

/* ------------------------------------------------ math label validation -- */

const mathScope = { level: 'card', book: 'real-analysis', chapter: 'c17', address: 'thm-1' }
const mathArgument = {
  schema: ILLUSTRATION_SCHEMA_VERSION,
  kind: 'argument',
  id: 'arg-math-labels',
  title: '含参积分连续性',
  scope: mathScope,
  target: 'goal',
  statements: [
    { id: 'g1', kind: 'given', label: '设 $f:P\\to\\mathbb{R}$' },
    { id: 'g2', kind: 'given', label: '已知 $\\tilde{\\omega}\\in U$' },
    { id: 'goal', kind: 'goal', label: '$$F(y)=\\int_a^b f(x,y)\\,dx$$ 在 $[c,d]$ 上连续' },
  ],
  steps: [{
    id: 's1',
    kind: 'infer',
    premises: ['g1', 'g2'],
    conclusion: 'goal',
    rule: '由 $\\varepsilon$–$\\delta$ 语言',
    evidence: [{ kind: 'note-block', block: 'blk-12' }],
  }],
}

{
  const verdict = validateIllustration(mathArgument)
  ok('labels with inline and display TeX validate', verdict.ok && verdict.errors.length === 0, verdict.errors)
  const normalized = normalizeIllustration(mathArgument)
  ok('normalization keeps the TeX source untouched',
    normalized.statements[0].label === '设 $f:P\\to\\mathbb{R}$'
    && normalized.statements[2].label === '$$F(y)=\\int_a^b f(x,y)\\,dx$$ 在 $[c,d]$ 上连续'
    && normalized.steps[0].rule === '由 $\\varepsilon$–$\\delta$ 语言')

  const badLabel = clone(mathArgument)
  badLabel.statements[0].label = '设 $\\int_c^\\tilde{\\omega}$'
  const badLabelVerdict = validateIllustration(badLabel)
  const badLabelError = badLabelVerdict.errors.find(error => error.code === 'invalid-math')
  ok('bad TeX in a statement label is an invalid-math error at statements[0].label',
    !badLabelVerdict.ok && hasError(badLabelVerdict, 'invalid-math', 'statements[0].label'), badLabelVerdict.errors)
  ok('the invalid-math message carries the KaTeX reason and the formula excerpt',
    badLabelError !== undefined
    && badLabelError.path === 'statements[0].label'
    && /KaTeX/u.test(badLabelError.message)
    && badLabelError.message.includes('\\tilde'),
    badLabelError)
  let renderThrew = null
  try {
    renderIllustrationSvg(badLabel)
  } catch (error) {
    renderThrew = error
  }
  ok('rendering bad TeX throws during validation with the same field path (never paints a red error)',
    renderThrew instanceof IllustrationValidationError
    && renderThrew.errors.some(error => error.path === 'statements[0].label' && error.code === 'invalid-math'))

  const badRule = clone(mathArgument)
  badRule.steps[0].rule = '由 $x^$ 得'
  ok('bad TeX in step.rule reports steps[0].rule',
    hasError(validateIllustration(badRule), 'invalid-math', 'steps[0].rule'))

  const badObject = clone(commutative)
  badObject.objects[0].label = '$\\frac{a}{$'
  ok('bad TeX in an object label reports objects[0].label',
    hasError(validateIllustration(badObject), 'invalid-math', 'objects[0].label'))

  const badMorphism = clone(commutative)
  badMorphism.morphisms[0].label = '$x^$'
  ok('bad TeX in a morphism label reports morphisms[0].label',
    hasError(validateIllustration(badMorphism), 'invalid-math', 'morphisms[0].label'))

  const badNode = clone(mindmap)
  badNode.nodes[0].label = '$\\sqrt{$'
  ok('bad TeX in a mind-map node label reports nodes[0].label',
    hasError(validateIllustration(badNode), 'invalid-math', 'nodes[0].label'))

  const unclosed = clone(mathArgument)
  unclosed.statements[0].label = '设 $f:P\\to\\mathbb{R}'
  ok('an unterminated $ is an unclosed-math error at its field path',
    hasError(validateIllustration(unclosed), 'unclosed-math', 'statements[0].label'))

  const emptyMath = clone(mathArgument)
  emptyMath.statements[1].label = '空 $ $ 与 $$$$ 公式'
  const emptyVerdict = validateIllustration(emptyMath)
  ok('empty math segments are rejected at the field path',
    codes(emptyVerdict).filter(code => code === 'empty-math').length === 2
    && emptyVerdict.errors.every(error => error.path === 'statements[1].label'),
    emptyVerdict.errors)

  for (const command of ['\\href{https://evil.example}{x}', '\\url{https://evil.example}', '\\htmlClass{leak}{x}', '\\includegraphics{x.png}']) {
    const dangerous = clone(mathArgument)
    dangerous.statements[0].label = `看 $${command}$ 这里`
    const dangerousVerdict = validateIllustration(dangerous)
    ok(`trust-requiring command is rejected at the field path: ${command}`,
      !dangerousVerdict.ok && hasError(dangerousVerdict, 'untrusted-math', 'statements[0].label'),
      dangerousVerdict.errors)
  }

  const literalDollar = clone(mathArgument)
  literalDollar.statements[0].label = '价格 \\$5，且 $x>0$'
  ok('a literal \\$ stays text and coexists with inline math',
    validateIllustration(literalDollar).ok === true
    && renderIllustrationSvg(literalDollar).svg.includes('$5'),
    validateIllustration(literalDollar).errors)

  const hostileMath = clone(mathArgument)
  hostileMath.statements[0].label = '设 $x<y$ 且 <b>& "q"'
  const hostileVerdict = validateIllustration(hostileMath)
  const hostileDrawing = hostileVerdict.ok ? renderIllustrationSvg(hostileMath) : null
  ok('text next to math is XML/HTML escaped and the SVG stays self-contained',
    hostileVerdict.ok && hostileDrawing !== null
    && safeMathSvg(hostileDrawing.svg)
    && hostileDrawing.svg.includes('&lt;b&gt;')
    && !hostileDrawing.svg.includes('<b>')
    && hostileDrawing.svg.includes('&amp;'),
    hostileVerdict.errors)

  const plainDollar = {
    schema: ILLUSTRATION_SCHEMA_VERSION,
    kind: 'argument',
    id: 'arg-plain-dollar',
    title: '字面美元',
    scope: mathScope,
    target: 'goal',
    statements: [
      { id: 'g1', kind: 'given', label: '价格 \\$5' },
      { id: 'goal', kind: 'goal', label: '结论' },
    ],
    steps: [{ id: 's1', kind: 'infer', premises: ['g1'], conclusion: 'goal', rule: '规则' }],
  }
  const plainDollarDrawing = renderIllustrationSvg(plainDollar)
  ok('a plain label with an escaped dollar renders the dollar, not the backslash',
    validateIllustration(plainDollar).ok
    && plainDollarDrawing.svg.includes('价格 $5')
    && !plainDollarDrawing.svg.includes('\\$5')
    && !plainDollarDrawing.svg.includes('<foreignObject'))
}

/* ----------------------------------- math label rendering and SVG budget -- */

{
  const drawing = renderIllustrationSvg(mathArgument)
  const svg = drawing.svg
  const bytes = Buffer.byteLength(svg, 'utf8')
  const base64Length = Buffer.from(svg, 'utf8').toString('base64').length
  ok('a math argument renders KaTeX HTML for every inline and display segment',
    count(svg, 'class="katex"') === 6
    && count(svg, 'class="katex-display"') === 1
    && count(svg, 'data-mi-role="math-label"') === 4
    && count(svg, '<foreignObject') === 5,
    { katex: count(svg, 'class="katex"'), display: count(svg, 'class="katex-display"'), labels: count(svg, 'data-mi-role="math-label"') })
  ok('the inline formula is not marked as display math',
    !groupOf(svg, 'data-mi-id', 'g1').includes('katex-display')
    && groupOf(svg, 'data-mi-id', 'goal').includes('katex-display'))
  ok('math labels keep the evidence footer and semantic attributes',
    svg.includes('data-mi-evidence="note-block:blk-12"')
    && svg.includes('证据：blk-12')
    && count(svg, 'data-mi-edge=') === 3
    && count(svg, 'class="mi-statement"') === 3
    && count(svg, 'class="mi-step"') === 1)
  ok('the math SVG is safe and self-contained', safeMathSvg(svg))
  ok('each figure carries exactly one scoped KaTeX style carrier and all 20 WOFF2 fonts',
    count(svg, 'data-mi-layer="math-style"') === 1
    && count(svg, '@font-face{') === 20
    && count(svg, 'url(data:font/woff2;base64,') === 20
    && svg.includes('.mi-math .katex')
    && !/(?:^|\})body\{/u.test(svg))
  ok('the math argument is deterministic', drawing.svg === renderIllustrationSvg(mathArgument).svg)
  ok('a math figure fits the 2MB note inlining cap (raw and base64)',
    bytes < 2 * 1024 * 1024 && base64Length < 2 * 1024 * 1024 && bytes > 100000,
    { bytes, base64: base64Length })

  const style = mathStyleSheet()
  ok('the embedded stylesheet scopes every KaTeX rule under .mi-math and drops the page body rule',
    style.includes('.mi-math .katex')
    && !/(?:^|\})body\{/u.test(style)
    && !style.includes('@import')
    && style.includes('font-display:block'))
  ok('all 20 vendored KaTeX faces are embedded as data:font/woff2 URLs',
    count(style, '@font-face{') === 20 && count(style, 'url(data:font/woff2;base64,') === 20)
  ok('the style carrier is a single inert foreignObject',
    mathStyleElement().startsWith('<foreignObject x="0" y="0" width="1" height="1"')
    && mathStyleElement().includes('pointer-events="none"'))

  // Note pipeline: the core accepts the .svg as a local image, inlines it as a
  // base64 data URL (its 2MB check is on the SVG file size) and keeps the v1
  // image embed contract. This does not require a browser.
  const dir = mkdtempSync(join(tmpdir(), 'math-figure-illustration-'))
  try {
    writeFileSync(join(dir, 'fig-math.svg'), svg, 'utf8')
    const html = await renderMarkdownHtml('> [!图] 含参积分的连续性\n>\n> ![图](fig-math.svg)\n', {
      title: '含参积分的连续性',
      assetDir: dir,
    })
    const embedded = /<img class="pdfdesk-image" src="data:image\/svg\+xml;base64,([^"]+)" alt="图">/u.exec(html)
    ok('the core note renderer inlines the math SVG as a data-URL image (under the 2MB cap)',
      embedded !== null && !html.includes('未能内联'))
    const decoded = embedded === null ? '' : Buffer.from(embedded[1], 'base64').toString('utf8')
    ok('the inlined data URL round-trips byte-for-byte to the rendered math SVG',
      decoded === svg)
    ok('the base64 data URL in the note page is under 2MB',
      embedded !== null && embedded[1].length < 2 * 1024 * 1024,
      { base64: embedded?.[1]?.length ?? 0 })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/* -------------------------------------- math in commutative and mind maps -- */

{
  const mathCommutative = clone(commutative)
  mathCommutative.id = 'comm-math-labels'
  mathCommutative.objects[0].label = '$A\\otimes_C B$'
  mathCommutative.objects[1].label = '$\\mathbb{R}^n$'
  mathCommutative.morphisms[0].label = '$\\pi_1$'
  mathCommutative.morphisms[1].label = '$\\int_c^{\\tilde{\\omega}}$'
  const commVerdict = validateIllustration(mathCommutative)
  const commDrawing = renderIllustrationSvg(mathCommutative)
  ok('commutative objects and morphisms accept math labels',
    commVerdict.ok && safeMathSvg(commDrawing.svg)
    && count(commDrawing.svg, 'class="katex"') === 4
    && count(commDrawing.svg, 'data-mi-role="object"') === 4
    && count(commDrawing.svg, 'data-mi-role="morphism"') === 4
    && count(commDrawing.svg, 'data-mi-role="math-label"') === 4,
    { errors: commVerdict.errors, katex: count(commDrawing.svg, 'class="katex"') })
  ok('a math morphism keeps the raw label in its semantic attribute (with the tex inside)',
    commDrawing.svg.includes('data-mi-label="$\\int_c^{\\tilde{\\omega}}$"')
    && commDrawing.svg.includes('data-mi-cell="pb"')
    && commDrawing.svg.includes('拉回'))
  ok('commutative math SVG stays under the 2MB cap', Buffer.byteLength(commDrawing.svg, 'utf8') < 2 * 1024 * 1024)

  const mathMindmap = clone(mindmap)
  mathMindmap.id = 'map-math-labels'
  mathMindmap.nodes[0].label = '含参积分 $I(y)=\\int_a^b f(x,y)\\,dx$'
  mathMindmap.nodes[2].label = '连续：$F(y)\\to F(y_0)$'
  const mapVerdict = validateIllustration(mathMindmap)
  const mapDrawing = renderIllustrationSvg(mathMindmap)
  ok('mind-map node labels accept inline and display math',
    mapVerdict.ok && safeMathSvg(mapDrawing.svg)
    && count(mapDrawing.svg, 'class="katex"') === 2
    && count(mapDrawing.svg, 'data-mi-role="node"') === 8
    && count(mapDrawing.svg, 'data-mi-role="math-label"') === 2
    && mapDrawing.svg.includes('data-mi-refs="blk-12"'),
    { errors: mapVerdict.errors, katex: count(mapDrawing.svg, 'class="katex"') })
  ok('mind-map math SVG stays under the 2MB cap', Buffer.byteLength(mapDrawing.svg, 'utf8') < 2 * 1024 * 1024)

  const mathDisplayMap = clone(mindmap)
  mathDisplayMap.nodes[0].label = '$$\\sum_{k=1}^n k=\\frac{n(n+1)}{2}$$'
  ok('a display formula on a dark chapter node is wrapped in its own centred block',
    validateIllustration(mathDisplayMap).ok
    && count(renderIllustrationSvg(mathDisplayMap).svg, 'class="katex-display"') === 1)
}

/* ------------------------------------------------ inline math label layout -- */

{
  const box = layoutRichLabel('由 $x^2+1$ 与 $$\\frac{a}{b}$$ 得', {
    maxWidth: 220, paddingX: 10, paddingY: 7, fontSize: 13, lineHeight: 19,
  })
  ok('a math label lays out inline and display formulas on their own lines with real heights',
    box.math === true
    && box.layoutLines.length === 3
    && box.layoutLines[0].kind === 'text'
    && box.layoutLines[1].kind === 'display'
    && box.layoutLines[2].kind === 'text'
    && box.lineHeights[1] > box.lineHeight
    && box.height === box.textHeight + 14,
    box.layoutLines.map(line => ({ kind: line.kind, height: line.height })))
  const html = renderRichLabelHtml(box, { fill: '#1f2933', fontWeight: 400 })
  ok('the math label HTML is explicit about colour, font size and line heights',
    html.includes('class="mi-math"')
    && html.includes('color:#1f2933')
    && html.includes('font-size:13px')
    && html.includes('mi-math-display')
    && html.includes('class="katex"'))
  ok('math label colour is explicit, so white text works on the dark chapter node',
    renderRichLabelHtml(box, { fill: '#ffffff', fontWeight: 700 }).includes('color:#ffffff'))

  const longRich = layoutRichLabel('任取 $x\\in A$，并把这一长串关于 $\\varepsilon$ 与 $\\delta$ 的说明继续写下去直到需要换行', {
    maxWidth: 180, paddingX: 10, paddingY: 7, fontSize: 13, lineHeight: 19,
  })
  ok('a long math label wraps between atoms into several lines',
    longRich.math === true
    && longRich.layoutLines.length > 1
    && longRich.lineHeights.length === longRich.layoutLines.length
    && longRich.lineWidths.every(width => Number.isFinite(width) && width > 0),
    { lines: longRich.layoutLines.length, widths: longRich.lineWidths })
  ok('every formula is rendered exactly once in the math label HTML',
    count(renderRichLabelHtml(longRich), 'class="katex"') === 3)

  const wideFormula = layoutRichLabel('$$\\int_0^1\\int_0^1\\int_0^1 f(x,y,z)\\,dx\\,dy\\,dz$$', {
    maxWidth: 120, paddingX: 8, paddingY: 6, fontSize: 13, lineHeight: 19,
  })
  ok('an unbreakable formula wider than maxWidth widens its box instead of being clipped',
    wideFormula.math === true
    && wideFormula.layoutLines.length === 1
    && wideFormula.layoutLines[0].kind === 'display'
    && wideFormula.width > 120)

  const plainOptions = { maxWidth: 200, paddingX: 11, paddingY: 8, fontSize: 13, lineHeight: 19 }
  const plainRich = layoutRichLabel('紧集上连续函数一致连续', plainOptions)
  const legacy = layoutTextBox('紧集上连续函数一致连续', plainOptions)
  ok('a plain label in layoutRichLabel is the legacy layout, unchanged',
    plainRich.math === false
    && plainRich.width === legacy.width
    && plainRich.height === legacy.height
    && JSON.stringify(plainRich.lines) === JSON.stringify(legacy.lines))

  const shortWidth = estimateMathWidth('x', false, 13)
  const longWidth = estimateMathWidth('F(y)=\\int_a^b f(x,y)\\,dx', false, 13)
  const tall = mathExtents('<span class="katex-strut" style="height:1.5em;vertical-align:-0.5em;"></span>')
  ok('formula width estimation is finite, positive and grows with the formula',
    Number.isFinite(shortWidth) && Number.isFinite(longWidth)
    && shortWidth > 0 && longWidth > shortWidth * 2)
  ok('formula extents are read from KaTeX struts',
    tall.ascentEm === 1 && tall.depthEm === 0.5 && tall.totalEm === 1.5)
}

/* ------------------------------------- argument geometry: orthogonal edges -- */

{
  const scope = { level: 'card', book: 'b', chapter: 'c01', address: 'thm-1' }
  const makeArgument = (id, statements, steps, extra = {}) => ({
    schema: ILLUSTRATION_SCHEMA_VERSION,
    kind: 'argument',
    id,
    title: id,
    scope,
    target: 'goal',
    statements,
    steps,
    ...extra,
  })
  const fanin = makeArgument('geom-fanin', [
    { id: 'p1', kind: 'given', label: '前提一' },
    { id: 'p2', kind: 'given', label: '前提二' },
    { id: 'p3', kind: 'given', label: '前提三' },
    { id: 'goal', kind: 'goal', label: '结论' },
  ], [{ id: 's1', kind: 'infer', premises: ['p1', 'p2', 'p3'], conclusion: 'goal', rule: '推出' }])

  const fanDrawing = renderIllustrationSvg(fanin)
  const fan = argumentGeometry(fanDrawing.svg)
  const step = fan.nodeById.get('s1')
  const tips = ['p1', 'p2', 'p3'].map(from => fan.edges.find(edge => edge.from === from).tip)
  ok('three-premise fan-in has one single-arrow edge per premise plus the conclusion',
    fan.nodes.length === 5 && fan.edges.length === 4
    && fan.edges.every(edge => edge.arrows === 1)
    && fan.edges.filter(edge => edge.to === 's1').length === 3)
  ok('all three premise arrows land on the step top edge, inside its width and clear of the corners',
    tips.every(tip => tip !== null
      && Math.abs(tip[1] - step.y) < 0.01
      && tip[0] >= step.x + 10 && tip[0] <= step.x + step.w - 10),
    { step, tips })
  ok('fan-in arrow tips are evenly spaced (>= 19px apart) and ordered like their sources',
    crowdedTips(fan, 19).length === 0
    && Math.abs(tips[1][0] - (step.x + step.w / 2)) < 0.01
    && tips[0][0] < tips[1][0] && tips[1][0] < tips[2][0]
    && fan.nodeById.get('p1').x < fan.nodeById.get('p2').x
    && fan.nodeById.get('p2').x < fan.nodeById.get('p3').x,
    { tips, step })
  const middle = fan.edges.find(edge => edge.from === 'p2')
  const middleCoords = /^M ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+)$/u.exec(middle.d)
  ok('the middle premise runs straight down: an aligned port pair is a single vertical L, no bend',
    middleCoords !== null
    && middleCoords[1] === middleCoords[3]
    && Number(middleCoords[4]) > Number(middleCoords[2]),
    middle.d)
  ok('argument edges are orthogonal with rounded corners — never a cubic S-curve',
    fan.edges.every(edge => !/[Cc]/.test(edge.d))
    && fan.edges.filter(edge => / Q /.test(edge.d)).length === 2
    && fan.edges.filter(edge => / Q /.test(edge.d)).every(edge => count(edge.d, ' Q ') === 2),
    fan.edges.map(edge => edge.d))
  ok('no argument edge segment enters any node box (fan-in)',
    edgesThroughNodes(fan).length === 0, edgesThroughNodes(fan))
  ok('fan-in nodes do not overlap and stay inside the canvas',
    layoutProblems(fan, fanDrawing.width, fanDrawing.height).length === 0,
    layoutProblems(fan, fanDrawing.width, fanDrawing.height))

  const single = clone(fanin)
  single.statements = single.statements.filter(statement => statement.id === 'p1' || statement.id === 'goal')
  single.steps[0].premises = ['p1']
  const singleStep = argumentGeometry(renderIllustrationSvg(single).svg).nodeById.get('s1')
  ok('a three-premise chip widens for its ports compared with the same rule on one premise',
    step.w > singleStep.w && step.w >= 64 && singleStep.w >= 58,
    { three: step.w, one: singleStep.w })

  const fanLR = clone(fanin)
  fanLR.layout = { rankdir: 'LR' }
  const lrDrawing = renderIllustrationSvg(fanLR)
  const lr = argumentGeometry(lrDrawing.svg)
  const lrStep = lr.nodeById.get('s1')
  const lrTips = ['p1', 'p2', 'p3'].map(from => lr.edges.find(edge => edge.from === from).tip)
  ok('LR fan-in enters the chip left edge through three spaced ports on a taller chip',
    lrTips.length === 3
    && lrTips.every(tip => Math.abs(tip[0] - lrStep.x) < 0.01
      && tip[1] >= lrStep.y + 10 && tip[1] <= lrStep.y + lrStep.h - 10)
    && crowdedTips(lr, 19).length === 0
    && lrStep.h >= 64,
    { step: lrStep, tips: lrTips })
  ok('the LR layout is wider than tall, orthogonal and collision-free',
    lrDrawing.width > lrDrawing.height
    && lr.edges.every(edge => !/[Cc]/.test(edge.d))
    && edgesThroughNodes(lr).length === 0
    && layoutProblems(lr, lrDrawing.width, lrDrawing.height).length === 0)

  // Long chain: 8 statements and 7 steps → 15 nodes, 14 straight vertical runs.
  const chainStatements = [{ id: 'x0', kind: 'given', label: '起点' }]
  const chainSteps = []
  for (let index = 1; index <= 7; index += 1) {
    chainStatements.push({ id: `x${index}`, kind: index === 7 ? 'goal' : 'claim', label: index === 7 ? '终点' : `中间结论 ${index}` })
  }
  for (let index = 1; index <= 7; index += 1) {
    chainSteps.push({ id: `t${index}`, kind: 'infer', premises: [`x${index - 1}`], conclusion: `x${index}`, rule: '一步推理' })
  }
  const chainDrawing = renderIllustrationSvg(makeArgument('geom-chain', chainStatements, chainSteps, { target: 'x7' }))
  const chain = argumentGeometry(chainDrawing.svg)
  ok('a long chain keeps every node on one straight vertical track',
    chain.nodes.length === 15 && chain.edges.length === 14
    && chain.edges.every(edge => !/ Q /.test(edge.d) && /^M [\d.]+ [\d.]+ L [\d.]+ [\d.]+$/u.test(edge.d)),
    chain.edges.filter(edge => / Q /.test(edge.d)).map(edge => edge.d))
  ok('the long chain grows vertically without overlaps, node crossings or crowded arrow tips',
    chainDrawing.height > 600
    && edgesThroughNodes(chain).length === 0
    && crowdedTips(chain, 19).length === 0
    && layoutProblems(chain, chainDrawing.width, chainDrawing.height).length === 0)

  // Two groups of three premises converge into chips, then into a shared step.
  const twoStatements = []
  const twoSteps = []
  for (let index = 0; index < 3; index += 1) twoStatements.push({ id: `a${index}`, kind: 'given', label: `左侧前提 ${index}` })
  for (let index = 0; index < 3; index += 1) twoStatements.push({ id: `b${index}`, kind: 'given', label: `右侧前提 ${index}` })
  twoStatements.push({ id: 'c1', kind: 'claim', label: '中间结论一' })
  twoStatements.push({ id: 'c2', kind: 'claim', label: '中间结论二' })
  twoStatements.push({ id: 'goal', kind: 'goal', label: '最终目标' })
  twoSteps.push({ id: 's1', kind: 'infer', premises: ['a0', 'a1', 'a2'], conclusion: 'c1', rule: '第一组' })
  twoSteps.push({ id: 's2', kind: 'infer', premises: ['b0', 'b1', 'b2'], conclusion: 'c2', rule: '第二组' })
  twoSteps.push({ id: 's3', kind: 'infer', premises: ['c1', 'c2'], conclusion: 'goal', rule: '合并' })
  const twoDrawing = renderIllustrationSvg(makeArgument('geom-two-fanin', twoStatements, twoSteps))
  const two = argumentGeometry(twoDrawing.svg)
  ok('multi-group figure: 12 nodes, 11 edges and every arrow lands on its target boundary',
    two.nodes.length === 12 && two.edges.length === 11
    && two.edges.every(edge => {
      const target = two.nodeById.get(edge.to)
      const [x, y] = edge.tip
      const onTop = Math.abs(y - target.y) < 0.01 && x >= target.x - 0.01 && x <= target.x + target.w + 0.01
      return onTop
    }),
    two.edges.map(edge => `${edge.key}:${edge.tip}`))
  ok('multi-group figure: no segment enters a node, no tip pairs touch, no nodes overlap',
    edgesThroughNodes(two).length === 0
    && crowdedTips(two, 19).length === 0
    && layoutProblems(two, twoDrawing.width, twoDrawing.height).length === 0,
    { hits: edgesThroughNodes(two), crowded: crowdedTips(two, 19) })

  // Eight premises into one chip: the chip must widen and keep ports apart.
  const eightStatements = []
  for (let index = 0; index < 8; index += 1) eightStatements.push({ id: `m${index}`, kind: 'given', label: `前提 ${index}` })
  eightStatements.push({ id: 'goal', kind: 'goal', label: '结论' })
  const eightDrawing = renderIllustrationSvg(makeArgument('geom-fan8', eightStatements, [{
    id: 's1', kind: 'infer', premises: eightStatements.filter(statement => statement.kind === 'given').map(statement => statement.id), conclusion: 'goal', rule: '八个前提共同推出',
  }]))
  const eight = argumentGeometry(eightDrawing.svg)
  const eightStep = eight.nodeById.get('s1')
  const eightTips = eight.edges.filter(edge => edge.to === 's1').map(edge => edge.tip)
  const eightGaps = eightTips.map(tip => tip[0]).sort((a, b) => a - b).slice(1).map((x, index, list) => x - (index === 0 ? Math.min(...eightTips.map(tip => tip[0])) : list[index - 1]))
  ok('an eight-premise fan-in widens its chip and keeps all eight arrow tips >= 19px apart',
    eightTips.length === 8
    && eightStep.w >= 164
    && eightTips.every(tip => tip[0] >= eightStep.x + 10 && tip[0] <= eightStep.x + eightStep.w - 10)
    && eightGaps.every(gap => gap >= 19)
    && crowdedTips(eight, 19).length === 0
    && edgesThroughNodes(eight).length === 0,
    { width: eightStep.w, gaps: eightGaps })

  // The original mixed sample includes a discharge edge and dummy nodes for a
  // long edge across five ranks.
  const mixedDrawing = renderIllustrationSvg(argument)
  const mixed = argumentGeometry(mixedDrawing.svg)
  ok('the mixed sample (long discharge edge through dummies) has no edge through a node or crowded tips',
    mixed.nodes.length === 8 && mixed.edges.length === 8
    && edgesThroughNodes(mixed).length === 0
    && crowdedTips(mixed, 12).length === 0
    && layoutProblems(mixed, mixedDrawing.width, mixedDrawing.height).length === 0,
    { hits: edgesThroughNodes(mixed), crowded: crowdedTips(mixed, 12) })
  ok('the mixed sample has only orthogonal rounded paths (no cubic Bezier at all)',
    mixed.edges.every(edge => !/[Cc]/.test(edge.d))
    && mixed.edges.some(edge => / Q /.test(edge.d))
    && mixed.edges.some(edge => !/ Q /.test(edge.d)),
    mixed.edges.map(edge => edge.d))
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`MATH-FIGURE ILLUSTRATION FAILED (${failures})`)
  process.exit(1)
}
console.log('math-figure illustration ok')
