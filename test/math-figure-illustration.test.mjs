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
  for (const kind of ILLUSTRATION_KINDS) {
    const guide = illustrationPromptGuide(kind)
    ok(`${kind} prompt guide is concise Chinese with JSON-only instruction`,
      guide.length > 600 && guide.length < 6000
      && guide.includes('只输出一个 JSON 对象')
      && guide.includes(ILLUSTRATION_SCHEMA_VERSION)
      && guide.includes(`kind="${kind}"`)
      && guide.includes('Unicode 数学符号')
      && guide.includes('禁止 LaTeX')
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
    const exampleVerdict = example === null ? { ok: false, errors: [{ code: 'parse' }] } : validateIllustration(example)
    ok(`${kind} prompt guide embeds a valid JSON example`,
      example !== null && example.kind === kind && exampleVerdict.ok,
      exampleVerdict.errors)
  }
  const argumentGuide = illustrationPromptGuide('argument')
  ok('argument guide names hyperedges, evidence and no-invention rules',
    argumentGuide.includes('超边')
    && argumentGuide.includes('evidence')
    && argumentGuide.includes('不要跳过必要步骤或编造依据')
    && argumentGuide.includes('恰好一个 goal'))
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

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`MATH-FIGURE ILLUSTRATION FAILED (${failures})`)
  process.exit(1)
}
console.log('math-figure illustration ok')
