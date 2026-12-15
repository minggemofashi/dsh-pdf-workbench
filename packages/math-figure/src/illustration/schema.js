/**
 * Semantic illustration documents (`dsh.illustration/1`): validation and
 * normalization.
 *
 * The model describes facts and structure, never drawing commands. Layout
 * coordinates are either explicit object grid cells or derived by the renderer.
 * Everything here is synchronous and deterministic. Plain labels need no
 * dependency; a label with `$…$` / `$$…$$` is checked with the repository's
 * vendored KaTeX so a bad formula is reported at its exact field path during
 * validation instead of turning into a red error inside the SVG.
 *
 * @module math-figure/illustration/schema
 */
import { validateLabelMath } from './math-text.js'

/** The value of every document's `schema` field. */
export const ILLUSTRATION_SCHEMA_VERSION = 'dsh.illustration/1'

/** The three supported illustration kinds, in display order. */
export const ILLUSTRATION_KINDS = Object.freeze(['argument', 'commutative', 'mindmap'])

/** User-facing labels and scope for host/client pickers. */
export const ILLUSTRATION_KIND_INFO = Object.freeze({
  argument: Object.freeze({
    kind: 'argument',
    label: '论证图',
    scope: 'card',
    summary: '命题节点与推理步骤（超边）；可带证据引用。',
  }),
  commutative: Object.freeze({
    kind: 'commutative',
    label: '交换图',
    scope: 'card',
    summary: '对象与带标签箭头；支持方格、拉回/推出模板。',
  }),
  mindmap: Object.freeze({
    kind: 'mindmap',
    label: '思维导图',
    scope: 'chapter',
    summary: '章节层级树；节点可引用本章笔记块。',
  }),
})

/** Hard limits, exported so prompt guides and host forms share one source. */
export const ILLUSTRATION_LIMITS = Object.freeze({
  common: Object.freeze({ idLength: 32, titleLength: 120, labelLength: 120, quoteLength: 300 }),
  argument: Object.freeze({
    statements: 24,
    steps: 32,
    premisesPerStep: 8,
    dischargesPerStep: 4,
    evidencePerStep: 8,
  }),
  commutative: Object.freeze({
    objects: 16,
    morphisms: 24,
    cells: 8,
    equationsPerCell: 8,
    grid: 12,
  }),
  mindmap: Object.freeze({ nodes: 80, depth: 6, refsPerNode: 8 }),
})

const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/u
const BLOCK_PATTERN = /^blk-[1-9]\d{0,6}$/u
const ADDRESS_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/u
const CHAPTER_PATTERN = /^c\d{2,3}$/u
const CONTROL_CHARACTER_TEST = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu

const STATEMENT_KINDS = ['given', 'assumption', 'claim', 'goal']
const STEP_KINDS = ['infer', 'case', 'contradiction', 'discharge']
const OBJECT_SHAPES = ['plain', 'box']
const LINE_STYLES = ['solid', 'dashed']
const MORPHISM_HEADS = ['to', 'hook', 'twohead', 'none']
const MORPHISM_BENDS = ['auto', 'left', 'right']
const CELL_KINDS = ['commutes', 'pullback', 'pushout']
const TEMPLATES = ['custom', 'square', 'pullback', 'pushout']
const MINDMAP_KINDS = [
  'chapter',
  'section',
  'concept',
  'definition',
  'theorem',
  'lemma',
  'method',
  'example',
  'pitfall',
]

/** A spec that failed validation; carries the structured error list. */
export class IllustrationValidationError extends Error {
  /**
   * @param {Array<{path: string, code: string, message: string}>} errors - what is wrong.
   * @param {Array<{path: string, code: string, message: string}>} [warnings] - soft findings.
   */
  constructor(errors, warnings = []) {
    const first = errors[0]
    super(first === undefined
      ? '插图规格不合法'
      : `插图规格不合法：${first.path === '' ? '' : `${first.path}：`}${first.message}`)
    this.name = 'IllustrationValidationError'
    this.code = 'bad_illustration'
    this.errors = errors
    this.warnings = warnings
  }
}

/**
 * @param {unknown} value - candidate.
 * @returns {value is Record<string, unknown>} whether it is a plain object.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Record one hard validation error.
 * @param {{ errors: object[] }} ctx - validation context.
 * @param {string} path - dotted/indexed document path.
 * @param {string} code - stable machine-readable code.
 * @param {string} message - explanation for the model/user.
 * @returns {void}
 */
function fail(ctx, path, code, message) {
  ctx.errors.push({ path, code, message })
}

/**
 * Record one non-blocking warning.
 * @param {{ warnings: object[] }} ctx - validation context.
 * @param {string} path - dotted/indexed document path.
 * @param {string} code - stable machine-readable code.
 * @param {string} message - explanation for the model/user.
 * @returns {void}
 */
function warn(ctx, path, code, message) {
  ctx.warnings.push({ path, code, message })
}

/**
 * Reject keys the schema does not know.
 * @param {Record<string, unknown>} value - object to check.
 * @param {readonly string[]} allowed - allowed keys.
 * @param {string} path - object path.
 * @param {{ errors: object[] }} ctx - validation context.
 * @returns {void}
 */
function onlyKeys(value, allowed, path, ctx) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      fail(ctx, path === '' ? key : `${path}.${key}`, 'unknown-field',
        `不接受字段 “${key}”；可用字段：${allowed.join('、')}`)
    }
  }
}

/**
 * Normalize a short plain-text field and check its length.
 * @param {unknown} value - raw value.
 * @param {string} path - field path.
 * @param {{ errors: object[] }} ctx - validation context.
 * @param {{ max?: number, multiline?: boolean, allowEmpty?: boolean }} [options] - rules.
 * @returns {string | null} normalized text, or null when the type was wrong.
 */
function textAt(value, path, ctx, options = {}) {
  const max = options.max ?? ILLUSTRATION_LIMITS.common.labelLength
  const multiline = options.multiline === true
  const allowEmpty = options.allowEmpty === true
  if (typeof value !== 'string') {
    fail(ctx, path, 'invalid-string', '必须是非空字符串')
    return null
  }
  let text = value.replace(/\r\n?/gu, '\n').replace(/\t/gu, ' ')
  if (CONTROL_CHARACTER_TEST.test(text)) {
    fail(ctx, path, 'invalid-character', '不能包含控制字符')
    text = text.replace(CONTROL_CHARACTERS, '')
  }
  if (!multiline) text = text.replace(/\n+/gu, ' ')
  text = text.trim()
  if (!allowEmpty && text === '') {
    fail(ctx, path, 'empty-text', '不能为空')
  }
  if (text.length > max) {
    fail(ctx, path, 'text-too-long', `最多 ${max} 字，收到 ${text.length} 字`)
  }
  return text
}

/**
 * Normalize a visible label/rule field and validate its math segments.
 *
 * Labels accept plain text with optional `$…$` inline / `$$…$$` display TeX.
 * A bad formula is reported at this exact field path during validation — never
 * left for the SVG renderer to paint as a red KaTeX error. Plain labels (the
 * only thing older documents contain) take the old path unchanged.
 *
 * @param {unknown} value - raw label.
 * @param {string} path - field path, e.g. `statements[0].label`.
 * @param {{ errors: object[] }} ctx - validation context.
 * @param {{ max?: number, multiline?: boolean, allowEmpty?: boolean }} [options] - text rules.
 * @returns {string | null} normalized text, or null when the type was wrong.
 */
function labelAt(value, path, ctx, options = {}) {
  const text = textAt(value, path, ctx, options)
  if (text !== null && text !== '') validateLabelMath(text, path, ctx)
  return text
}

/**
 * Parse an entity/document id and enforce uniqueness within `seen`.
 * @param {unknown} value - raw id.
 * @param {string} path - field path.
 * @param {{ errors: object[] }} ctx - validation context.
 * @param {Set<string> | null} seen - ids already used at this scope.
 * @returns {string} normalized id ('' on a type error).
 */
function idAt(value, path, ctx, seen) {
  if (typeof value !== 'string') {
    fail(ctx, path, 'invalid-id', 'id 必须是字母开头的短字符串，例如 s1 或 obj-A')
    return ''
  }
  const id = value.trim()
  if (!ID_PATTERN.test(id)) {
    fail(ctx, path, 'invalid-id', 'id 必须以字母开头，只含字母、数字、下划线或连字符，最多 32 字符')
    return ''
  }
  if (seen !== null) {
    if (seen.has(id)) {
      fail(ctx, path, 'duplicate-id', `id “${id}” 重复`)
    } else {
      seen.add(id)
    }
  }
  return id
}

/**
 * Parse and normalize the document scope.
 * @param {unknown} raw - raw scope.
 * @param {'card'|'chapter'} expected - what this kind requires.
 * @param {{ errors: object[] }} ctx - validation context.
 * @returns {object | null} normalized scope.
 */
function scopeAt(raw, expected, ctx) {
  if (!isRecord(raw)) {
    fail(ctx, 'scope', 'invalid-scope', 'scope 必须是对象')
    return null
  }
  const allowed = expected === 'card'
    ? ['level', 'book', 'chapter', 'address']
    : ['level', 'book', 'chapter']
  onlyKeys(raw, allowed, 'scope', ctx)
  if (raw.level !== expected) {
    fail(ctx, 'scope.level', 'invalid-scope', `scope.level 必须是 “${expected}”`)
  }
  const book = textAt(raw.book, 'scope.book', ctx, { max: 120 })
  const chapter = textAt(raw.chapter, 'scope.chapter', ctx, { max: 12 })
  if (chapter !== null && !CHAPTER_PATTERN.test(chapter)) {
    fail(ctx, 'scope.chapter', 'invalid-chapter', 'scope.chapter 必须形如 c03')
  }
  if (expected === 'chapter') {
    return { level: 'chapter', book: book ?? '', chapter: chapter ?? '' }
  }
  const address = textAt(raw.address, 'scope.address', ctx, { max: 200 })
  if (address !== null && !ADDRESS_PATTERN.test(address)) {
    fail(ctx, 'scope.address', 'invalid-address', 'scope.address 必须是笔记卡片地址，例如 thm-prop-3.4')
  }
  return { level: 'card', book: book ?? '', chapter: chapter ?? '', address: address ?? '' }
}

/**
 * Validate the common envelope fields.
 * @param {Record<string, unknown>} raw - document.
 * @param {string} kind - already-checked kind.
 * @param {readonly string[]} extraKeys - kind-specific top-level keys.
 * @param {{ errors: object[] }} ctx - validation context.
 * @returns {object} normalized common fields (safe defaults when errors exist).
 */
function commonAt(raw, kind, extraKeys, ctx) {
  onlyKeys(raw, ['schema', 'kind', 'id', 'title', 'scope', ...extraKeys], '', ctx)
  if (raw.schema !== ILLUSTRATION_SCHEMA_VERSION) {
    fail(ctx, 'schema', 'unsupported-schema', `schema 必须是 “${ILLUSTRATION_SCHEMA_VERSION}”`)
  }
  const id = idAt(raw.id, 'id', ctx, null)
  const title = textAt(raw.title, 'title', ctx, { max: ILLUSTRATION_LIMITS.common.titleLength })
  const expectedScope = ILLUSTRATION_KIND_INFO[kind].scope
  const scope = scopeAt(raw.scope, expectedScope, ctx)
  return {
    schema: ILLUSTRATION_SCHEMA_VERSION,
    kind,
    id,
    title: title ?? '',
    scope: scope ?? (expectedScope === 'card'
      ? { level: 'card', book: '', chapter: '', address: '' }
      : { level: 'chapter', book: '', chapter: '' }),
  }
}

/**
 * Parse an optional plain-text label; an absent label normalizes to ''.
 * @param {unknown} value - raw label.
 * @param {string} path - field path.
 * @param {{ errors: object[] }} ctx - validation context.
 * @returns {string} label.
 */
function optionalLabel(value, path, ctx) {
  if (value === undefined) return ''
  const label = labelAt(value, path, ctx, {
    max: ILLUSTRATION_LIMITS.common.labelLength,
    multiline: true,
    allowEmpty: true,
  })
  return label ?? ''
}

/**
 * Parse evidence refs for an inference step.
 * @param {unknown} raw - candidate array.
 * @param {string} path - field path.
 * @param {{ errors: object[], warnings: object[] }} ctx - validation context.
 * @returns {object[]} valid refs.
 */
function evidenceAt(raw, path, ctx) {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    fail(ctx, path, 'invalid-array', 'evidence 必须是数组')
    return []
  }
  if (raw.length > ILLUSTRATION_LIMITS.argument.evidencePerStep) {
    fail(ctx, path, 'too-many', `evidence 最多 ${ILLUSTRATION_LIMITS.argument.evidencePerStep} 条`)
  }
  const refs = []
  for (let index = 0; index < Math.min(raw.length, ILLUSTRATION_LIMITS.argument.evidencePerStep); index += 1) {
    const item = raw[index]
    const at = `${path}[${index}]`
    if (!isRecord(item)) {
      fail(ctx, at, 'invalid-ref', '证据引用必须是对象')
      continue
    }
    if (item.kind === 'note-block') {
      onlyKeys(item, ['kind', 'block'], at, ctx)
      if (typeof item.block !== 'string' || !BLOCK_PATTERN.test(item.block)) {
        fail(ctx, `${at}.block`, 'invalid-block-ref', 'block 必须形如 blk-12')
        continue
      }
      refs.push({ kind: 'note-block', block: item.block })
    } else if (item.kind === 'pdf-page') {
      onlyKeys(item, ['kind', 'page', 'quote'], at, ctx)
      if (!Number.isInteger(item.page) || item.page < 1 || item.page > 100000) {
        fail(ctx, `${at}.page`, 'invalid-page', 'page 必须是正整数')
        continue
      }
      const ref = { kind: 'pdf-page', page: item.page }
      if (item.quote !== undefined) {
        const quote = textAt(item.quote, `${at}.quote`, ctx, {
          max: ILLUSTRATION_LIMITS.common.quoteLength,
          multiline: true,
        })
        if (quote !== null && quote !== '') ref.quote = quote
      }
      refs.push(ref)
    } else {
      fail(ctx, `${at}.kind`, 'invalid-ref-kind', '证据只能是 note-block 或 pdf-page')
    }
  }
  return refs
}

/**
 * Parse one argument-graph document.
 * @param {Record<string, unknown>} raw - candidate.
 * @param {{ errors: object[], warnings: object[] }} ctx - validation context.
 * @returns {object} normalized candidate (only used when ctx.errors is empty).
 */
function argumentAt(raw, ctx) {
  const common = commonAt(raw, 'argument', ['target', 'statements', 'steps', 'layout'], ctx)
  const ids = new Set()
  const statements = []
  const statementById = new Map()

  if (!Array.isArray(raw.statements)) {
    fail(ctx, 'statements', 'invalid-array', 'statements 必须是数组')
  } else {
    if (raw.statements.length < 1) fail(ctx, 'statements', 'too-few', '至少需要一个 statement')
    if (raw.statements.length > ILLUSTRATION_LIMITS.argument.statements) {
      fail(ctx, 'statements', 'too-many',
        `statements 最多 ${ILLUSTRATION_LIMITS.argument.statements} 个，收到 ${raw.statements.length} 个`)
    }
    const count = Math.min(raw.statements.length, ILLUSTRATION_LIMITS.argument.statements)
    for (let index = 0; index < count; index += 1) {
      const entry = raw.statements[index]
      const path = `statements[${index}]`
      if (!isRecord(entry)) {
        fail(ctx, path, 'invalid-object', 'statement 必须是对象')
        continue
      }
      onlyKeys(entry, ['id', 'kind', 'label'], path, ctx)
      const id = idAt(entry.id, `${path}.id`, ctx, ids)
      let kind = entry.kind
      if (!STATEMENT_KINDS.includes(kind)) {
        fail(ctx, `${path}.kind`, 'invalid-enum', 'kind 只能是 given / assumption / claim / goal')
        kind = 'claim'
      }
      const label = labelAt(entry.label, `${path}.label`, ctx, {
        max: ILLUSTRATION_LIMITS.common.labelLength,
        multiline: true,
      }) ?? ''
      const statement = { id, kind, label }
      statements.push(statement)
      if (id !== '' && !statementById.has(id)) statementById.set(id, statement)
    }
  }

  let target = ''
  if (typeof raw.target !== 'string' || raw.target.trim() === '') {
    fail(ctx, 'target', 'invalid-target', 'target 必须是一个 goal statement 的 id')
  } else {
    target = raw.target.trim()
    if (!statementById.has(target)) {
      fail(ctx, 'target', 'dangling-ref', `target 引用了不存在的 statement “${target}”`)
    } else if (statementById.get(target).kind !== 'goal') {
      fail(ctx, 'target', 'target-not-goal', 'target 指向的 statement 必须是 kind “goal”')
    }
  }
  const goals = statements.filter(statement => statement.kind === 'goal')
  if (goals.length !== 1) {
    fail(ctx, 'statements', 'goal-count', `必须恰好有一个 kind 为 “goal” 的 statement，当前有 ${goals.length} 个`)
  }

  const steps = []
  const stepById = new Map()
  if (!Array.isArray(raw.steps)) {
    fail(ctx, 'steps', 'invalid-array', 'steps 必须是数组')
  } else {
    if (raw.steps.length < 1) fail(ctx, 'steps', 'too-few', '至少需要一个推理 step')
    if (raw.steps.length > ILLUSTRATION_LIMITS.argument.steps) {
      fail(ctx, 'steps', 'too-many',
        `steps 最多 ${ILLUSTRATION_LIMITS.argument.steps} 个，收到 ${raw.steps.length} 个`)
    }
    const count = Math.min(raw.steps.length, ILLUSTRATION_LIMITS.argument.steps)
    for (let index = 0; index < count; index += 1) {
      const entry = raw.steps[index]
      const path = `steps[${index}]`
      if (!isRecord(entry)) {
        fail(ctx, path, 'invalid-object', 'step 必须是对象')
        continue
      }
      onlyKeys(entry, ['id', 'kind', 'premises', 'conclusion', 'rule', 'discharges', 'evidence'], path, ctx)
      const id = idAt(entry.id, `${path}.id`, ctx, ids)
      let kind = entry.kind === undefined ? 'infer' : entry.kind
      if (!STEP_KINDS.includes(kind)) {
        fail(ctx, `${path}.kind`, 'invalid-enum', 'kind 只能是 infer / case / contradiction / discharge')
        kind = 'infer'
      }
      const rule = labelAt(entry.rule, `${path}.rule`, ctx, {
        max: ILLUSTRATION_LIMITS.common.labelLength,
        multiline: true,
      }) ?? ''

      const premises = []
      if (!Array.isArray(entry.premises)) {
        fail(ctx, `${path}.premises`, 'invalid-array', 'premises 必须是非空数组')
      } else {
        if (entry.premises.length < 1) fail(ctx, `${path}.premises`, 'too-few', 'premises 不能为空')
        if (entry.premises.length > ILLUSTRATION_LIMITS.argument.premisesPerStep) {
          fail(ctx, `${path}.premises`, 'too-many',
            `每个 step 最多 ${ILLUSTRATION_LIMITS.argument.premisesPerStep} 个 premises`)
        }
        const premiseSeen = new Set()
        for (let at = 0; at < Math.min(entry.premises.length, ILLUSTRATION_LIMITS.argument.premisesPerStep); at += 1) {
          const premise = entry.premises[at]
          if (typeof premise !== 'string' || premise.trim() === '') {
            fail(ctx, `${path}.premises[${at}]`, 'invalid-ref', 'premise 必须是 statement id')
            continue
          }
          const ref = premise.trim()
          if (!statementById.has(ref)) {
            fail(ctx, `${path}.premises[${at}]`, 'dangling-ref', `premise 引用了不存在的 statement “${ref}”`)
            continue
          }
          if (premiseSeen.has(ref)) {
            fail(ctx, `${path}.premises[${at}]`, 'duplicate-ref', `premise “${ref}” 重复`)
            continue
          }
          premiseSeen.add(ref)
          premises.push(ref)
        }
      }

      let conclusion = ''
      if (typeof entry.conclusion !== 'string' || entry.conclusion.trim() === '') {
        fail(ctx, `${path}.conclusion`, 'invalid-ref', 'conclusion 必须是 statement id')
      } else {
        conclusion = entry.conclusion.trim()
        if (!statementById.has(conclusion)) {
          fail(ctx, `${path}.conclusion`, 'dangling-ref', `conclusion 引用了不存在的 statement “${conclusion}”`)
        }
      }
      if (conclusion !== '' && premises.includes(conclusion)) {
        fail(ctx, `${path}.conclusion`, 'self-inference', 'conclusion 不能同时出现在 premises 中')
      }
      if (kind === 'case' && premises.length < 2) {
        fail(ctx, `${path}.premises`, 'case-premises', 'case 步骤至少需要两个 premises')
      }

      const discharges = []
      if (entry.discharges !== undefined) {
        if (!Array.isArray(entry.discharges)) {
          fail(ctx, `${path}.discharges`, 'invalid-array', 'discharges 必须是 assumption id 的数组')
        } else {
          if (entry.discharges.length > ILLUSTRATION_LIMITS.argument.dischargesPerStep) {
            fail(ctx, `${path}.discharges`, 'too-many', 'discharges 数量过多')
          }
          if (kind !== 'discharge' && entry.discharges.length > 0) {
            fail(ctx, `${path}.discharges`, 'discharge-only', '只有 kind 为 “discharge” 的 step 才能写 discharges')
          }
          const seen = new Set()
          for (let at = 0; at < Math.min(entry.discharges.length, ILLUSTRATION_LIMITS.argument.dischargesPerStep); at += 1) {
            const refValue = entry.discharges[at]
            if (typeof refValue !== 'string' || !statementById.has(refValue.trim())) {
              fail(ctx, `${path}.discharges[${at}]`, 'dangling-ref', 'discharge 引用了不存在的 assumption')
              continue
            }
            const ref = refValue.trim()
            if (statementById.get(ref).kind !== 'assumption') {
              fail(ctx, `${path}.discharges[${at}]`, 'discharge-not-assumption',
                'discharges 只能引用 kind 为 “assumption” 的 statement')
              continue
            }
            if (seen.has(ref)) {
              fail(ctx, `${path}.discharges[${at}]`, 'duplicate-ref', `discharge “${ref}” 重复`)
              continue
            }
            seen.add(ref)
            discharges.push(ref)
          }
        }
      }
      if (kind === 'discharge' && discharges.length === 0) {
        fail(ctx, `${path}.discharges`, 'discharge-required', 'discharge 步骤必须至少释放一个 assumption')
      }

      const evidence = evidenceAt(entry.evidence, `${path}.evidence`, ctx)
      const step = { id, kind, premises, conclusion, rule }
      if (discharges.length > 0) step.discharges = discharges
      if (evidence.length > 0) step.evidence = evidence
      steps.push(step)
      if (id !== '' && !stepById.has(id)) stepById.set(id, step)
    }
  }

  let rankdir = 'TB'
  if (raw.layout !== undefined) {
    if (!isRecord(raw.layout)) {
      fail(ctx, 'layout', 'invalid-layout', 'layout 必须是对象')
    } else {
      onlyKeys(raw.layout, ['rankdir'], 'layout', ctx)
      if (raw.layout.rankdir !== undefined) {
        if (raw.layout.rankdir !== 'TB' && raw.layout.rankdir !== 'LR') {
          fail(ctx, 'layout.rankdir', 'invalid-enum', 'layout.rankdir 只能是 TB 或 LR')
        } else {
          rankdir = raw.layout.rankdir
        }
      }
    }
  }

  /* Structural graph checks: cycles, unsupported conclusions, dead branches. */
  const allNodes = new Set()
  for (const statement of statements) if (statement.id !== '') allNodes.add(statement.id)
  for (const step of steps) if (step.id !== '') allNodes.add(step.id)
  const outgoing = new Map([...allNodes].map(id => [id, []]))
  const incomingCount = new Map([...allNodes].map(id => [id, 0]))
  const incoming = new Map([...allNodes].map(id => [id, []]))
  const edge = (from, to) => {
    if (!outgoing.has(from) || !outgoing.has(to)) return
    outgoing.get(from).push(to)
    incoming.get(to).push(from)
    incomingCount.set(to, (incomingCount.get(to) ?? 0) + 1)
  }
  for (const step of steps) {
    if (step.id === '') continue
    for (const premise of step.premises) edge(premise, step.id)
    if (statementById.has(step.conclusion)) edge(step.id, step.conclusion)
    for (const assumption of step.discharges ?? []) edge(assumption, step.id)
  }

  const indegree = new Map([...allNodes].map(id => [id, incomingCount.get(id) ?? 0]))
  const queue = [...allNodes].filter(id => indegree.get(id) === 0)
  let visited = 0
  while (queue.length > 0) {
    const id = queue.shift()
    visited += 1
    for (const next of outgoing.get(id) ?? []) {
      indegree.set(next, indegree.get(next) - 1)
      if (indegree.get(next) === 0) queue.push(next)
    }
  }
  if (visited !== allNodes.size) {
    fail(ctx, 'steps', 'cycle', '推理依赖有环；每条推理链必须从已知/假设出发并走向目标，不能循环论证')
  }

  for (let index = 0; index < statements.length; index += 1) {
    const statement = statements[index]
    if (statement.kind === 'given' || statement.kind === 'assumption') continue
    if ((incomingCount.get(statement.id) ?? 0) === 0) {
      fail(ctx, `statements[${index}]`, 'missing-inference', `${statement.kind} 结论 “${statement.label}” 没有推理步骤推出它`)
    }
  }

  // A step conclusion should be a derived claim, never a given/assumption.
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index]
    const conclusion = statementById.get(step.conclusion)
    if (conclusion !== undefined && conclusion.kind !== 'claim' && conclusion.kind !== 'goal') {
      fail(ctx, `steps[${index}].conclusion`, 'conclusion-kind',
        'step 的 conclusion 必须是 claim 或 goal，不能推出 given/assumption')
    }
  }

  if (visited === allNodes.size && statementById.has(target)) {
    const reachesTarget = new Set()
    const stack = [target]
    while (stack.length > 0) {
      const id = stack.pop()
      if (reachesTarget.has(id)) continue
      reachesTarget.add(id)
      for (const previous of incoming.get(id) ?? []) stack.push(previous)
    }
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index]
      if (step.id !== '' && !reachesTarget.has(step.id)) {
        warn(ctx, `steps[${index}]`, 'step-not-reaching-target',
          `step “${step.id}” 不在通向 target 的路径上`)
      }
    }
    const usedDischarges = new Set(steps.flatMap(step => step.discharges ?? []))
    for (let index = 0; index < statements.length; index += 1) {
      const statement = statements[index]
      if (statement.id === '') continue
      if ((statement.kind === 'given' || statement.kind === 'assumption')
        && (outgoing.get(statement.id)?.length ?? 0) === 0) {
        warn(ctx, `statements[${index}]`, 'unused-statement',
          `${statement.kind} “${statement.id}” 没有被任何步骤使用`)
      }
      if (statement.kind === 'assumption' && !usedDischarges.has(statement.id)) {
        warn(ctx, `statements[${index}]`, 'assumption-not-discharged',
          `assumption “${statement.id}” 没有被 discharge 步骤释放`)
      }
    }
  }

  const tupleSeen = new Set()
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index]
    const key = `${[...step.premises].sort().join('|')}>${step.conclusion}:${step.rule}`
    if (tupleSeen.has(key)) {
      warn(ctx, `steps[${index}]`, 'duplicate-step', '这个推理步骤与前面的步骤完全相同')
    }
    tupleSeen.add(key)
  }

  return {
    ...common,
    target,
    statements,
    steps,
    layout: { rankdir },
  }
}

/**
 * Parse an object's optional grid cell.
 * @param {unknown} value - candidate [col,row].
 * @param {string} path - field path.
 * @param {{ errors: object[] }} ctx - validation context.
 * @returns {[number, number] | null} normalized cell or null.
 */
function gridCellAt(value, path, ctx) {
  const limit = ILLUSTRATION_LIMITS.commutative.grid
  if (!Array.isArray(value) || value.length !== 2) {
    fail(ctx, path, 'invalid-grid-cell', 'at 必须是 [列, 行] 两个整数')
    return null
  }
  if (!Number.isInteger(value[0]) || !Number.isInteger(value[1])) {
    fail(ctx, path, 'invalid-grid-cell', 'at 的列和行必须是整数')
    return null
  }
  if (Math.abs(value[0]) > limit || Math.abs(value[1]) > limit) {
    fail(ctx, path, 'grid-out-of-range', `at 的列和行必须在 ±${limit} 之内`)
    return null
  }
  return [value[0], value[1]]
}

/**
 * Parse commutative-diagram morphisms.
 * @param {unknown} raw - candidate array.
 * @param {string} path - field path.
 * @param {Set<string>} objectIds - known object ids.
 * @param {{ errors: object[], warnings: object[] }} ctx - validation context.
 * @returns {{ items: object[], byId: Map<string, object> }} normalized morphisms.
 */
function morphismsAt(raw, path, objectIds, ctx) {
  const items = []
  const byId = new Map()
  if (!Array.isArray(raw)) {
    fail(ctx, path, 'invalid-array', `${path} 必须是数组`)
    return { items, byId }
  }
  if (raw.length < 1) fail(ctx, path, 'too-few', '至少需要一个箭头')
  if (raw.length > ILLUSTRATION_LIMITS.commutative.morphisms) {
    fail(ctx, path, 'too-many',
      `箭头最多 ${ILLUSTRATION_LIMITS.commutative.morphisms} 条，收到 ${raw.length} 条`)
  }
  const seen = new Set()
  for (let index = 0; index < Math.min(raw.length, ILLUSTRATION_LIMITS.commutative.morphisms); index += 1) {
    const entry = raw[index]
    const at = `${path}[${index}]`
    if (!isRecord(entry)) {
      fail(ctx, at, 'invalid-object', '箭头必须是对象')
      continue
    }
    onlyKeys(entry, ['id', 'source', 'target', 'label', 'line', 'head', 'bend'], at, ctx)
    const id = idAt(entry.id, `${at}.id`, ctx, seen)
    let source = typeof entry.source === 'string' ? entry.source.trim() : ''
    let target = typeof entry.target === 'string' ? entry.target.trim() : ''
    if (!objectIds.has(source)) {
      fail(ctx, `${at}.source`, 'dangling-ref', `source 引用了不存在的 object “${source}”`)
      source = ''
    }
    if (!objectIds.has(target)) {
      fail(ctx, `${at}.target`, 'dangling-ref', `target 引用了不存在的 object “${target}”`)
      target = ''
    }
    if (source !== '' && source === target) {
      fail(ctx, `${at}.target`, 'self-loop', 'v1 不支持自环箭头（source 与 target 相同）')
    }
    const label = optionalLabel(entry.label, `${at}.label`, ctx)
    const line = entry.line === undefined ? 'solid' : entry.line
    if (!LINE_STYLES.includes(line)) {
      fail(ctx, `${at}.line`, 'invalid-enum', 'line 只能是 solid 或 dashed')
    }
    const head = entry.head === undefined ? 'to' : entry.head
    if (!MORPHISM_HEADS.includes(head)) {
      fail(ctx, `${at}.head`, 'invalid-enum', 'head 只能是 to / hook / twohead / none')
    }
    const bend = entry.bend === undefined ? 'auto' : entry.bend
    if (!MORPHISM_BENDS.includes(bend)) {
      fail(ctx, `${at}.bend`, 'invalid-enum', 'bend 只能是 auto / left / right')
    }
    const morphism = {
      id,
      source,
      target,
      line: LINE_STYLES.includes(line) ? line : 'solid',
      head: MORPHISM_HEADS.includes(head) ? head : 'to',
      bend: MORPHISM_BENDS.includes(bend) ? bend : 'auto',
    }
    if (label !== '') morphism.label = label
    items.push(morphism)
    if (id !== '' && !byId.has(id)) byId.set(id, morphism)
  }
  return { items, byId }
}

/**
 * Validate an optional equation (two composable paths with equal endpoints).
 * @param {unknown} raw - candidate equation.
 * @param {string} path - field path.
 * @param {Map<string, object>} morphisms - known morphisms.
 * @param {{ errors: object[] }} ctx - validation context.
 * @returns {{ left: string[], right: string[] } | null} normalized equation.
 */
function equationAt(raw, path, morphisms, ctx) {
  if (!isRecord(raw)) {
    fail(ctx, path, 'invalid-equation', 'equation 必须是 { left: [...], right: [...] }')
    return null
  }
  onlyKeys(raw, ['left', 'right'], path, ctx)
  const paths = []
  let valid = true
  for (const side of ['left', 'right']) {
    const value = raw[side]
    if (!Array.isArray(value) || value.length === 0 || value.length > 12) {
      fail(ctx, `${path}.${side}`, 'invalid-path', `${side} 必须是 1–12 个箭头 id 的数组`)
      valid = false
      paths.push([])
      continue
    }
    const ids = []
    for (let at = 0; at < value.length; at += 1) {
      const id = typeof value[at] === 'string' ? value[at].trim() : ''
      if (!morphisms.has(id)) {
        fail(ctx, `${path}.${side}[${at}]`, 'dangling-ref', `引用了不存在的箭头 “${id}”`)
        valid = false
        continue
      }
      ids.push(id)
    }
    for (let at = 1; at < ids.length; at += 1) {
      if (morphisms.get(ids[at - 1]).target !== morphisms.get(ids[at]).source) {
        fail(ctx, `${path}.${side}`, 'not-composable',
          `箭头 “${ids[at - 1]}” 的终点不是下一个箭头 “${ids[at]}” 的起点`)
        valid = false
      }
    }
    paths.push(ids)
  }
  if (valid && paths[0].length > 0 && paths[1].length > 0) {
    const left = morphisms.get(paths[0][0])
    const leftEnd = morphisms.get(paths[0][paths[0].length - 1])
    const right = morphisms.get(paths[1][0])
    const rightEnd = morphisms.get(paths[1][paths[1].length - 1])
    if (left.source !== right.source || leftEnd.target !== rightEnd.target) {
      fail(ctx, path, 'equation-endpoints', 'left 与 right 的起点和终点必须相同')
      valid = false
    }
  }
  return valid ? { left: paths[0], right: paths[1] } : null
}

/**
 * Parse one commutative-diagram document.
 * @param {Record<string, unknown>} raw - candidate.
 * @param {{ errors: object[], warnings: object[] }} ctx - validation context.
 * @returns {object} normalized candidate.
 */
function commutativeAt(raw, ctx) {
  const common = commonAt(raw, 'commutative', ['objects', 'morphisms', 'arrows', 'cells', 'layout'], ctx)
  if (raw.morphisms !== undefined && raw.arrows !== undefined) {
    fail(ctx, 'arrows', 'conflicting-alias', 'morphisms 与 arrows 只能写一个；请统一用 morphisms')
  }
  const objects = []
  const objectById = new Map()
  const objectIds = new Set()
  if (!Array.isArray(raw.objects)) {
    fail(ctx, 'objects', 'invalid-array', 'objects 必须是数组')
  } else {
    if (raw.objects.length < 1) fail(ctx, 'objects', 'too-few', '至少需要一个 object')
    if (raw.objects.length > ILLUSTRATION_LIMITS.commutative.objects) {
      fail(ctx, 'objects', 'too-many',
        `objects 最多 ${ILLUSTRATION_LIMITS.commutative.objects} 个，收到 ${raw.objects.length} 个`)
    }
    for (let index = 0; index < Math.min(raw.objects.length, ILLUSTRATION_LIMITS.commutative.objects); index += 1) {
      const entry = raw.objects[index]
      const path = `objects[${index}]`
      if (!isRecord(entry)) {
        fail(ctx, path, 'invalid-object', 'object 必须是对象')
        continue
      }
      onlyKeys(entry, ['id', 'label', 'shape', 'at'], path, ctx)
      const id = idAt(entry.id, `${path}.id`, ctx, objectIds)
      const label = labelAt(entry.label, `${path}.label`, ctx, {
        max: ILLUSTRATION_LIMITS.common.labelLength,
        multiline: true,
      }) ?? ''
      const shape = entry.shape === undefined ? 'plain' : entry.shape
      if (!OBJECT_SHAPES.includes(shape)) {
        fail(ctx, `${path}.shape`, 'invalid-enum', 'shape 只能是 plain 或 box')
      }
      const at = entry.at === undefined ? null : gridCellAt(entry.at, `${path}.at`, ctx)
      const object = { id, label, shape: OBJECT_SHAPES.includes(shape) ? shape : 'plain' }
      if (at !== null) object.at = at
      objects.push(object)
      if (id !== '' && !objectById.has(id)) objectById.set(id, object)
    }
  }

  const morphismRaw = raw.morphisms !== undefined ? raw.morphisms : raw.arrows
  const morphismPath = raw.morphisms !== undefined ? 'morphisms' : 'arrows'
  const { items: morphisms, byId: morphismById } = morphismsAt(morphismRaw, morphismPath, objectIds, ctx)

  const cells = []
  if (raw.cells !== undefined) {
    if (!Array.isArray(raw.cells)) {
      fail(ctx, 'cells', 'invalid-array', 'cells 必须是数组')
    } else {
      if (raw.cells.length > ILLUSTRATION_LIMITS.commutative.cells) {
        fail(ctx, 'cells', 'too-many', `cells 最多 ${ILLUSTRATION_LIMITS.commutative.cells} 个`)
      }
      const cellSeen = new Set()
      for (let index = 0; index < Math.min(raw.cells.length, ILLUSTRATION_LIMITS.commutative.cells); index += 1) {
        const entry = raw.cells[index]
        const path = `cells[${index}]`
        if (!isRecord(entry)) {
          fail(ctx, path, 'invalid-object', 'cell 必须是对象')
          continue
        }
        onlyKeys(entry, ['id', 'kind', 'corners', 'equations'], path, ctx)
        const id = idAt(entry.id, `${path}.id`, ctx, cellSeen)
        const kind = entry.kind
        if (!CELL_KINDS.includes(kind)) {
          fail(ctx, `${path}.kind`, 'invalid-enum', 'cell.kind 只能是 commutes / pullback / pushout')
        }
        let cornersOk = Array.isArray(entry.corners) && entry.corners.length === 4
        const corners = []
        if (!Array.isArray(entry.corners) || entry.corners.length !== 4) {
          fail(ctx, `${path}.corners`, 'invalid-corners', 'corners 必须是 [左上, 右上, 左下, 右下] 四个 object id')
          cornersOk = false
        } else {
          const seen = new Set()
          for (let at = 0; at < 4; at += 1) {
            const ref = typeof entry.corners[at] === 'string' ? entry.corners[at].trim() : ''
            if (!objectIds.has(ref)) {
              fail(ctx, `${path}.corners[${at}]`, 'dangling-ref', `corners 引用了不存在的 object “${ref}”`)
              cornersOk = false
              continue
            }
            if (seen.has(ref)) {
              fail(ctx, `${path}.corners[${at}]`, 'duplicate-ref', `corners 不能重复使用 object “${ref}”`)
              cornersOk = false
              continue
            }
            seen.add(ref)
            corners.push(ref)
          }
        }

        let equations
        if (entry.equations !== undefined) {
          if (!Array.isArray(entry.equations)) {
            fail(ctx, `${path}.equations`, 'invalid-array', 'equations 必须是数组')
          } else if (entry.equations.length === 0 || entry.equations.length > ILLUSTRATION_LIMITS.commutative.equationsPerCell) {
            fail(ctx, `${path}.equations`, 'invalid-array',
              `equations 必须是 1–${ILLUSTRATION_LIMITS.commutative.equationsPerCell} 项的数组`)
          } else {
            equations = []
            for (let at = 0; at < entry.equations.length; at += 1) {
              const equation = equationAt(entry.equations[at], `${path}.equations[${at}]`, morphismById, ctx)
              if (equation !== null) equations.push(equation)
            }
          }
        }

        if (cornersOk && (kind === 'pullback' || kind === 'pushout')) {
          const [tl, tr, bl, br] = corners
          for (const [from, to] of [[tl, tr], [tl, bl], [tr, br], [bl, br]]) {
            if (!morphisms.some(morphism => morphism.source === from && morphism.target === to)) {
              fail(ctx, `${path}.corners`, 'missing-leg',
                `${kind} 需要方向正确的四条边：${tl}→${tr}、${tl}→${bl}、${tr}→${br}、${bl}→${br}`)
              break
            }
          }
        }

        if (cornersOk) {
          const cell = { id, kind: CELL_KINDS.includes(kind) ? kind : 'commutes', corners }
          if (equations !== undefined && equations.length > 0) cell.equations = equations
          cells.push(cell)
        }
      }
    }
  }

  let requestedTemplate = ''
  let templateGiven = false
  if (raw.layout !== undefined) {
    if (!isRecord(raw.layout)) {
      fail(ctx, 'layout', 'invalid-layout', 'layout 必须是对象')
    } else {
      onlyKeys(raw.layout, ['template'], 'layout', ctx)
      if (raw.layout.template !== undefined) {
        templateGiven = true
        if (!TEMPLATES.includes(raw.layout.template)) {
          fail(ctx, 'layout.template', 'invalid-enum', 'layout.template 只能是 custom / square / pullback / pushout')
        } else {
          requestedTemplate = raw.layout.template
        }
      }
    }
  }

  let template = requestedTemplate
  if (!templateGiven) {
    if (objects.length > 0 && objects.every(object => Array.isArray(object.at))) {
      template = 'custom'
    } else if (objects.length === 4) {
      template = 'square'
    } else {
      fail(ctx, 'layout.template',
        '请给每个 object 写 at（并可用 template:"custom"），或用四对象方形模板与 layout.template')
    }
  }

  if (template !== 'custom' && template !== '') {
    const slots = cells.length > 0 && cells[0].corners.length === 4
      ? cells[0].corners
      : objects.slice(0, 4).map(object => object.id)
    const coordinates = [[0, 0], [1, 0], [0, 1], [1, 1]]
    for (const object of objects) {
      if (object.at !== undefined) continue
      const slot = slots.indexOf(object.id)
      if (slot < 0 || slot > 3) {
        fail(ctx, 'layout.template', 'missing-position',
          `模板 “${template}” 只给前四个角排位；请为 object “${object.id}” 写 at`)
      } else {
        object.at = [coordinates[slot][0], coordinates[slot][1]]
      }
    }
  } else if (template === 'custom') {
    for (let index = 0; index < objects.length; index += 1) {
      if (objects[index].at === undefined) {
        fail(ctx, `objects[${index}].at`, 'missing-position', 'template 为 custom 时每个 object 都需要 at:[列,行]')
      }
    }
  }

  const spots = new Map()
  for (let index = 0; index < objects.length; index += 1) {
    const object = objects[index]
    if (object.at === undefined) continue
    const spot = `${object.at[0]},${object.at[1]}`
    if (spots.has(spot)) {
      fail(ctx, `objects[${index}].at`, 'duplicate-position',
        `object “${object.id}” 与 “${spots.get(spot)}” 占用了同一个格子 ${spot}`)
    } else {
      spots.set(spot, object.id)
    }
  }

  if ((template === 'pullback' || template === 'pushout')
    && !cells.some(cell => cell.kind === template)) {
    warn(ctx, 'layout.template', 'template-without-cell',
      `layout.template 为 “${template}” 只控制排布；没有对应的 ${template} cell 时不会画语义标记`)
  }

  const result = {
    ...common,
    objects: objects.map(object => ({
      id: object.id,
      label: object.label,
      shape: object.shape,
      at: Array.isArray(object.at) ? object.at : [0, 0],
    })),
    morphisms,
    layout: { template: TEMPLATES.includes(template) ? template : 'custom' },
  }
  if (cells.length > 0) result.cells = cells
  return result
}

/**
 * Parse note-block references on a mind-map node.
 * @param {unknown} raw - candidate array.
 * @param {string} path - field path.
 * @param {{ errors: object[], warnings: object[] }} ctx - validation context.
 * @returns {object[]} normalized refs.
 */
function mindRefsAt(raw, path, ctx) {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    fail(ctx, path, 'invalid-array', 'refs 必须是数组')
    return []
  }
  if (raw.length > ILLUSTRATION_LIMITS.mindmap.refsPerNode) {
    fail(ctx, path, 'too-many', `每个节点最多 ${ILLUSTRATION_LIMITS.mindmap.refsPerNode} 个 refs`)
  }
  const refs = []
  const seen = new Set()
  for (let index = 0; index < Math.min(raw.length, ILLUSTRATION_LIMITS.mindmap.refsPerNode); index += 1) {
    const item = raw[index]
    const at = `${path}[${index}]`
    if (!isRecord(item)) {
      fail(ctx, at, 'invalid-ref', 'ref 必须是 { kind:"note-block", block:"blk-…" }')
      continue
    }
    onlyKeys(item, ['kind', 'block'], at, ctx)
    if (item.kind !== 'note-block') {
      fail(ctx, `${at}.kind`, 'invalid-ref-kind', '思维导图的 refs 只支持 kind “note-block”')
      continue
    }
    if (typeof item.block !== 'string' || !BLOCK_PATTERN.test(item.block)) {
      fail(ctx, `${at}.block`, 'invalid-block-ref', 'block 必须形如 blk-12')
      continue
    }
    if (seen.has(item.block)) {
      fail(ctx, `${at}.block`, 'duplicate-ref', `ref “${item.block}” 重复`)
      continue
    }
    seen.add(item.block)
    refs.push({ kind: 'note-block', block: item.block })
  }
  return refs
}

/**
 * Parse one chapter mind-map document.
 * @param {Record<string, unknown>} raw - candidate.
 * @param {{ errors: object[], warnings: object[] }} ctx - validation context.
 * @returns {object} normalized candidate.
 */
function mindmapAt(raw, ctx) {
  const common = commonAt(raw, 'mindmap', ['root', 'nodes'], ctx)
  const nodes = []
  const nodeById = new Map()
  const ids = new Set()
  if (!Array.isArray(raw.nodes)) {
    fail(ctx, 'nodes', 'invalid-array', 'nodes 必须是数组')
  } else {
    if (raw.nodes.length < 1) fail(ctx, 'nodes', 'too-few', '至少需要一个 node')
    if (raw.nodes.length > ILLUSTRATION_LIMITS.mindmap.nodes) {
      fail(ctx, 'nodes', 'too-many',
        `思维导图最多 ${ILLUSTRATION_LIMITS.mindmap.nodes} 个节点，收到 ${raw.nodes.length} 个`)
    }
    for (let index = 0; index < Math.min(raw.nodes.length, ILLUSTRATION_LIMITS.mindmap.nodes); index += 1) {
      const entry = raw.nodes[index]
      const path = `nodes[${index}]`
      if (!isRecord(entry)) {
        fail(ctx, path, 'invalid-object', 'node 必须是对象')
        continue
      }
      onlyKeys(entry, ['id', 'parent', 'kind', 'label', 'refs'], path, ctx)
      const id = idAt(entry.id, `${path}.id`, ctx, ids)
      let parent = null
      if (entry.parent === null) {
        parent = null
      } else if (typeof entry.parent === 'string' && entry.parent.trim() !== '') {
        parent = entry.parent.trim()
      } else {
        fail(ctx, `${path}.parent`, 'invalid-parent', 'parent 必须是父节点 id，根节点写 null')
      }
      let kind = entry.kind
      if (!MINDMAP_KINDS.includes(kind)) {
        fail(ctx, `${path}.kind`, 'invalid-enum', `kind 只能是 ${MINDMAP_KINDS.join(' / ')}`)
        kind = 'concept'
      }
      const label = labelAt(entry.label, `${path}.label`, ctx, {
        max: ILLUSTRATION_LIMITS.common.labelLength,
        multiline: true,
      }) ?? ''
      const refs = mindRefsAt(entry.refs, `${path}.refs`, ctx)
      const node = { id, parent, kind, label }
      if (refs.length > 0) node.refs = refs
      nodes.push(node)
      if (id !== '' && !nodeById.has(id)) nodeById.set(id, node)
    }
  }

  let root = ''
  if (typeof raw.root !== 'string' || raw.root.trim() === '') {
    fail(ctx, 'root', 'invalid-root', 'root 必须是根节点 id')
  } else {
    root = raw.root.trim()
    if (!nodeById.has(root)) fail(ctx, 'root', 'dangling-ref', `root 引用了不存在的 node “${root}”`)
  }

  const nullParents = nodes.filter(node => node.parent === null)
  if (nullParents.length !== 1) {
    fail(ctx, 'nodes', 'root-count', `必须恰好有一个 parent:null 的根节点，当前有 ${nullParents.length} 个`)
  }
  const rootNode = root === '' ? undefined : nodeById.get(root)
  if (rootNode !== undefined) {
    if (rootNode.parent !== null) {
      fail(ctx, 'root', 'root-parent', 'root 指向的节点必须写 parent:null')
    }
    if (rootNode.kind !== 'chapter') {
      fail(ctx, 'root', 'root-kind', '根节点的 kind 必须是 chapter')
    }
  }
  for (let index = 0; index < nodes.length; index += 1) {
    if (nodes[index].id !== root && nodes[index].kind === 'chapter') {
      fail(ctx, `nodes[${index}].kind`, 'chapter-outside-root', '只有根节点可以使用 kind “chapter”')
    }
  }

  const children = new Map(nodes.map(node => [node.id, []]))
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]
    if (node.parent === null) continue
    if (!nodeById.has(node.parent)) {
      fail(ctx, `nodes[${index}].parent`, 'dangling-ref', `parent 引用了不存在的 node “${node.parent}”`)
      continue
    }
    if (node.parent === node.id) {
      fail(ctx, `nodes[${index}].parent`, 'self-parent', '节点不能以自己为父节点')
      continue
    }
    children.get(node.parent).push(node.id)
  }

  if (rootNode !== undefined) {
    const depth = new Map([[rootNode.id, 0]])
    const queue = [rootNode.id]
    let maxDepth = 0
    while (queue.length > 0) {
      const id = queue.shift()
      const current = depth.get(id) ?? 0
      maxDepth = Math.max(maxDepth, current)
      for (const child of children.get(id) ?? []) {
        if (depth.has(child)) continue
        depth.set(child, current + 1)
        queue.push(child)
      }
    }
    if (depth.size !== nodes.length) {
      fail(ctx, 'nodes', 'disconnected', '所有节点都必须通过 parent 连到 root；存在孤立节点或环')
    }
    if (maxDepth > ILLUSTRATION_LIMITS.mindmap.depth) {
      fail(ctx, 'nodes', 'too-deep',
        `思维导图最多 ${ILLUSTRATION_LIMITS.mindmap.depth} 层（根为第 0 层），当前 ${maxDepth + 1} 层`)
    }
  }

  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]
    if (node.parent === null || !nodeById.has(node.parent)) continue
    const siblings = nodes.filter(other => other.parent === node.parent)
    const first = siblings.find(other => other.label === node.label)
    if (first !== undefined && first !== node && first.id !== node.id) {
      warn(ctx, `nodes[${index}].label`, 'duplicate-sibling-label',
        `与同一父节点下的另一个节点使用了相同标签 “${node.label}”`)
    }
  }

  return { ...common, root, nodes }
}

/**
 * Parse any illustration document, collecting errors and warnings.
 * @param {unknown} raw - candidate document.
 * @returns {{ doc: object | null, errors: Array<{path: string, code: string, message: string}>, warnings: Array<{path: string, code: string, message: string}> }} parsed result.
 */
export function parseIllustration(raw) {
  const ctx = { errors: [], warnings: [] }
  if (!isRecord(raw)) {
    fail(ctx, '', 'expected-object', '插图规格必须是一个 JSON 对象')
    return { doc: null, ...ctx }
  }
  if (!ILLUSTRATION_KINDS.includes(raw.kind)) {
    fail(ctx, 'kind', 'invalid-kind', `kind 只能是 ${ILLUSTRATION_KINDS.join(' / ')}`)
    return { doc: null, ...ctx }
  }
  let candidate
  if (raw.kind === 'argument') candidate = argumentAt(raw, ctx)
  else if (raw.kind === 'commutative') candidate = commutativeAt(raw, ctx)
  else candidate = mindmapAt(raw, ctx)
  return { doc: ctx.errors.length === 0 ? candidate : null, ...ctx }
}

/**
 * Validate one illustration document without throwing.
 * @param {unknown} doc - candidate semantic JSON.
 * @returns {{ ok: boolean, errors: Array<{path: string, code: string, message: string}>, warnings: Array<{path: string, code: string, message: string}> }} validation verdict.
 */
export function validateIllustration(doc) {
  const parsed = parseIllustration(doc)
  return { ok: parsed.errors.length === 0, errors: parsed.errors, warnings: parsed.warnings }
}

/**
 * Return a normalized document with defaults filled, or throw the structured errors.
 * @param {unknown} doc - candidate semantic JSON.
 * @returns {object} normalized semantic JSON.
 */
export function normalizeIllustration(doc) {
  const parsed = parseIllustration(doc)
  if (parsed.errors.length > 0) {
    throw new IllustrationValidationError(parsed.errors, parsed.warnings)
  }
  return parsed.doc
}
