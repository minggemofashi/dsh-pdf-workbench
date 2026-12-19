/**
 * Chapter-source → bounded generation material for the mindmap prompts.
 *
 * The model never receives the whole notebook or every proof. It receives a
 * compact, deterministic projection of the chapter **source** JSON:
 *   - atlas: sections + one compact line per theorem (id/kind/number/title/
 *     promise, proof step count only; ex/exr get their first sentence only);
 *   - chain: the parent map outline + the most relevant theorem statements
 *     (truncated) and proof-step titles;
 *   - inner: same, focused on one chain node and its neighbours;
 *   - layer: every `ex`/`exr` with its statement (truncated, ≤200 chars when
 *     the budget allows) plus the atlas knowledge nodes to link to.
 *
 * Every builder returns `{text, budget, ...}` where `text.length <=
 * budget.maxChars` always holds (defaults: atlas 24k, chain 20k, inner 12k,
 * layer 16k — the layer keeps all items by shortening statements stepwise;
 * `budget.fitsAll` says whether all items survived). No clocks, no randomness,
 * no file IO: pass the parsed source record. Inputs are never mutated.
 *
 * @module math-figure/mindmap/project
 */
import { createHash } from 'node:crypto'

/** Default material character budgets (UTF-16 code units, `text.length`). */
export const MATERIAL_BUDGETS = Object.freeze({
  atlas: 24000,
  chain: 20000,
  inner: 12000,
  layer: 16000,
})

/** Per-field truncation caps shared by the projectors and the guide text. */
export const MATERIAL_CAPS = Object.freeze({
  atlasTitle: 42,
  atlasTheoryPromise: 96,
  atlasExamplePromise: 56,
  atlasExercisePromise: 44,
  chainStatement: 480,
  chainProofStep: 56,
  innerStatement: 360,
  innerProofStep: 44,
  layerStatement: 200,
  layerNodeSummary: 64,
  parentSummary: 72,
  edgeLabel: 60,
})

const THEORY_KINDS = new Set(['def', 'thm', 'lem', 'cor'])
const KIND_LABEL = Object.freeze({
  def: '定义', thm: '定理', lem: '引理', cor: '推论', ex: '例题', exr: '习题',
})

/* ------------------------------------------------------------- helpers -- */

const own = (record, key) => Object.prototype.hasOwnProperty.call(record, key)

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function trimOf(value) {
  return textOf(value).trim()
}

/** Collapse all whitespace (including newlines) into single spaces. */
function oneLine(value) {
  return String(value ?? '').replace(/\s+/gu, ' ').trim()
}

/** Clip text to at most `max` code points, marking the cut with `…`. */
function clip(text, max) {
  const chars = [...String(text ?? '')]
  if (chars.length <= max) return chars.join('')
  if (max <= 1) return max === 1 ? '…' : ''
  return `${chars.slice(0, max - 1).join('')}…`
}

/** One-line clip (whitespace collapsed first). */
function clipLine(value, max) {
  return clip(oneLine(value), max)
}

/** First sentence of a text, clipped to `max` code points. */
function firstSentence(value, max) {
  const line = oneLine(value)
  if (line === '') return ''
  const match = /^(.{1,240}?[。！？；;.!?])(?:\s|$)/u.exec(line)
  const head = match === null ? line : match[1]
  return clip(head, max)
}

function pageOf(value) {
  const page = Math.round(Number(value))
  return Number.isFinite(page) && page >= 1 ? page : 0
}

function sourceParts(source) {
  if (!isRecord(source)) throw new TypeError('source 必须是章节 source 对象')
  return {
    sections: Array.isArray(source.sections) ? source.sections.filter(isRecord) : [],
    theorems: Array.isArray(source.theorems) ? source.theorems.filter(isRecord) : [],
    proofs: Array.isArray(source.proofs) ? source.proofs.filter(isRecord) : [],
    book: trimOf(source.book),
    code: trimOf(source.code),
  }
}

/** Sections in reading order (`order`, then array position). */
function orderedSections(sections) {
  return sections
    .map((section, position) => ({ section, position }))
    .sort((left, right) => {
      const leftOrder = Number.isFinite(Number(left.section.order)) ? Number(left.section.order) : left.position
      const rightOrder = Number.isFinite(Number(right.section.order)) ? Number(right.section.order) : right.position
      return leftOrder - rightOrder || left.position - right.position
    })
    .map(item => item.section)
}

/**
 * The section a theorem belongs to. Mirrors the host projection's rule
 * (page containment, the `-s2.3` id hint, a dotted theorem number), without
 * the rare lost-heading page correction — the two real chapters used for
 * verification are unaffected by that correction.
 * @param {object} theorem - source theorem record.
 * @param {object[]} sections - ordered sections (see the builders).
 * @returns {object | null} the owning section or null.
 */
export function sectionForTheorem(theorem, sections) {
  if (!isRecord(theorem)) return null
  const list = Array.isArray(sections) ? sections : []
  const page = pageOf(theorem.page)
  if (page === 0) return null
  const idHint = /-s([0-9][0-9.]*)(?:-|$)/u.exec(trimOf(theorem.id))
  if (idHint !== null) {
    for (const section of list) {
      const start = pageOf(section.page)
      if (trimOf(section.number) === idHint[1] && start > 0 && start <= page) return section
    }
  }
  const number = trimOf(theorem.number)
  if (number.includes('.')) {
    let best = null
    let bestLength = -1
    for (const section of list) {
      const sectionNumber = trimOf(section.number)
      const start = pageOf(section.page)
      if (sectionNumber === '' || start === 0 || start > page) continue
      if (!number.startsWith(`${sectionNumber}.`)) continue
      if (sectionNumber.length <= bestLength) continue
      best = section
      bestLength = sectionNumber.length
    }
    if (best !== null) return best
  }
  let chosen = null
  for (const section of list) {
    const start = pageOf(section.page)
    if (start > 0 && start <= page) chosen = section
  }
  return chosen
}

/**
 * Narrow a chapter source to one real section and the theorems/examples/
 * exercises that belong to it. Returns null when the section is not in this
 * chapter. Proofs are kept only for retained theorems. Deterministic and
 * side-effect free; the caller still owns the section-scoped store key.
 * @param {object} source - chapter source record.
 * @param {string} sectionId - canonical source.sections[].id.
 * @returns {object|null} filtered source, or null for an unknown section.
 */
export function scopeSourceToSection(source, sectionId) {
  const parts = sourceParts(source)
  const wanted = trimOf(sectionId)
  if (wanted === '') return null
  const sections = orderedSections(parts.sections)
  const target = sections.find(section => trimOf(section.id) === wanted)
  if (target === undefined) return null
  const keptTheorems = parts.theorems.filter(theorem => {
    const owner = sectionForTheorem(theorem, sections)
    return owner !== null && trimOf(owner.id) === wanted
  })
  const ids = new Set(keptTheorems.map(theorem => trimOf(theorem.id)))
  return {
    ...source,
    sections: [target],
    theorems: keptTheorems,
    proofs: parts.proofs.filter(proof => ids.has(trimOf(proof.theoremId))),
  }
}

/** Normalize a `budget` option (number or `{maxChars}`) against a default. */
function resolveBudget(budget, fallback) {
  let value = fallback
  if (typeof budget === 'number') value = budget
  else if (isRecord(budget) && typeof budget.maxChars === 'number') value = budget.maxChars
  if (!Number.isFinite(value)) return fallback
  return Math.max(64, Math.trunc(value))
}

/* ------------------------------------------------------ source hashing -- */

/** Recursively key-sorted JSON with stable number/string rendering. */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(item => canonicalJson(item === undefined ? null : item)).join(',')}]`
  if (isRecord(value)) {
    const keys = Object.keys(value).filter(key => value[key] !== undefined).sort()
    return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  if (typeof value === 'number' && !Number.isFinite(value)) return 'null'
  return JSON.stringify(value ?? null)
}

/**
 * The canonical source projection hashed by {@link sourceHashOf}: identity,
 * parserVersion, updatedAt and exactly the records the mindmap materials read
 * (sections, theorems, proof steps). Figures/tables are not part of it.
 * @param {object} source - chapter source record.
 * @returns {object} plain JSON projection (stable key order when canonicalized).
 */
export function canonicalSourceProjection(source) {
  const parts = sourceParts(source)
  return {
    book: parts.book,
    code: parts.code,
    parserVersion: source.parserVersion ?? null,
    updatedAt: source.updatedAt ?? null,
    sections: parts.sections.map(section => ({
      id: trimOf(section.id),
      number: trimOf(section.number),
      title: textOf(section.title),
      order: section.order ?? null,
      page: section.page ?? null,
    })),
    theorems: parts.theorems.map(theorem => ({
      id: trimOf(theorem.id),
      kind: trimOf(theorem.kind),
      number: trimOf(theorem.number),
      title: textOf(theorem.title),
      page: theorem.page ?? null,
      pageEnd: theorem.pageEnd ?? null,
      statement: textOf(theorem.statement),
      proofId: trimOf(theorem.proofId),
    })),
    proofs: parts.proofs.map(proof => ({
      id: trimOf(proof.id),
      theoremId: trimOf(proof.theoremId),
      steps: (Array.isArray(proof.steps) ? proof.steps : []).filter(isRecord).map(step => ({
        n: step.n ?? null,
        page: step.page ?? null,
        text: textOf(step.text),
      })),
    })),
  }
}

/**
 * Stable sha256 of the canonical source projection. Includes `updatedAt` and
 * `parserVersion`, so a re-extraction or a parser bump changes the hash even
 * when the visible statements happen to be identical. Used for `stale` flags
 * and as the generated maps' `sourceHash`.
 * @param {object} source - chapter source record.
 * @returns {string} lowercase 64-char sha256 hex.
 */
export function sourceHashOf(source) {
  return createHash('sha256').update(canonicalJson(canonicalSourceProjection(source)), 'utf8').digest('hex')
}

/* ------------------------------------------------------------ material -- */

/** Read the parent map record/doc: accepts a map record or a doc with `.nodes`. */
function resolveParentMap(map) {
  if (!isRecord(map)) return { title: '', summary: '', kind: '', doc: null }
  const doc = isRecord(map.doc) && Array.isArray(map.doc.nodes)
    ? map.doc
    : (Array.isArray(map.nodes) ? map : null)
  return { title: trimOf(map.title), summary: trimOf(map.summary), kind: trimOf(map.kind), doc }
}

/** Resolve an entry node (object or node id in the parent doc). */
function resolveEntry(doc, entry) {
  if (typeof entry === 'string') {
    if (doc === null) return null
    return (Array.isArray(doc.nodes) ? doc.nodes : []).find(node => isRecord(node) && node.id === entry) ?? null
  }
  if (isRecord(entry)) {
    if (doc !== null && typeof entry.id === 'string') {
      const found = (Array.isArray(doc.nodes) ? doc.nodes : []).find(node => isRecord(node) && node.id === entry.id)
      if (found !== undefined) return found
    }
    return entry
  }
  return null
}

function proofFor(theorem, proofs, proofById) {
  const proofId = trimOf(theorem.proofId)
  let proof = proofId !== '' ? proofById.get(proofId) : undefined
  if (proof === undefined) proof = proofs.find(item => trimOf(item.theoremId) === trimOf(theorem.id))
  const steps = Array.isArray(proof?.steps) ? proof.steps.filter(isRecord) : []
  return { exists: proof !== undefined, steps }
}

function proofStepTitles(proof, cap) {
  return proof.steps.map((step, index) => {
    const raw = oneLine(step.text)
    const label = raw === '' ? '（空步骤）' : clip(raw, cap)
    return clip(`${index + 1}) ${label}`, cap + 4)
  })
}

/* ---- tiny budgeted text composer ---- */

/**
 * Fit lines in order into `maxChars`, reserving room for an omission footer.
 * Deterministic; the returned `text.length` never exceeds `maxChars`.
 */
function fitLines(lines, maxChars, footerFor) {
  const reserve = 96
  let text = ''
  let included = 0
  for (const line of lines) {
    const piece = (text === '' ? '' : '\n') + line
    if (text.length + piece.length + reserve > maxChars) break
    text += piece
    included += 1
  }
  const omitted = lines.length - included
  if (omitted > 0) {
    const room = Math.max(0, maxChars - text.length - 2)
    if (room > 1) text += `\n${clip(footerFor(included, omitted), room - 1)}`
  }
  if (text.length > maxChars) text = clip(text, Math.max(1, maxChars))
  return { text, included, omitted, truncated: omitted > 0 }
}

/* ---- atlas ---- */

/**
 * Compact chapter outline for the atlas prompt: sections + one line per
 * theorem (id/kind/number/title/promise; proof step count only). ex/exr get
 * only a short first sentence; no proof text and no full example/exercise
 * statements ever enter this material.
 *
 * @param {object} source - chapter source record.
 * @param {{budget?: number|{maxChars?: number}}} [options] - character budget (default 24000).
 * @returns {{kind: 'atlas', sourceHash: string, book: string, code: string, sections: object[], theorems: object[], text: string, budget: {maxChars: number, usedChars: number, truncated: boolean, omittedLines: number, includedLines: number}}}
 *   `theorems[]` rows are `{id, kind, number, title, promise, sectionId, hasProof, proofSteps}`;
 *   `title`/`promise` are already clipped for display.
 */
export function buildAtlasMaterial(source, options = {}) {
  const parts = sourceParts(source)
  const sections = orderedSections(parts.sections)
  const maxChars = resolveBudget(options.budget, MATERIAL_BUDGETS.atlas)
  const proofs = parts.proofs
  const proofById = new Map(proofs.map(proof => [trimOf(proof.id), proof]))

  const rows = parts.theorems.map((theorem) => {
    const kind = trimOf(theorem.kind) || 'unknown'
    const id = trimOf(theorem.id)
    const number = trimOf(theorem.number)
    const section = sectionForTheorem(theorem, sections)
    const proof = proofFor(theorem, proofs, proofById)
    const titleCap = MATERIAL_CAPS.atlasTitle
    const isExercise = kind === 'exr'
    const isExample = kind === 'ex'
    return {
      id,
      kind,
      number,
      title: clipLine(theorem.title, titleCap),
      promise: firstSentence(theorem.statement, isExercise ? MATERIAL_CAPS.atlasExercisePromise : isExample ? MATERIAL_CAPS.atlasExamplePromise : MATERIAL_CAPS.atlasTheoryPromise),
      sectionId: section === null ? '' : trimOf(section.id),
      hasProof: proof.steps.length > 0,
      proofSteps: proof.steps.length,
      proofRecord: proof.exists,
    }
  })
  const rowByIndex = new Map(rows.map((row, index) => [index, row]))

  const lines = []
  lines.push(`== 章节材料（章纲；book=${parts.book}；code=${parts.code}）==`)
  lines.push('本材料只含节与定理摘要行：理论条目给要点，ex/exr 只给首句，证明只给步数；不含证明全文，不含例题/习题全文。不要逐条复述本材料。')
  lines.push('格式：id | kind | 编号 | 标题 | 要点 | 证明；## 行是节。')
  lines.push('')

  const bySection = new Map()
  for (let index = 0; index < sections.length; index += 1) bySection.set(trimOf(sections[index].id), [])
  const unowned = []
  parts.theorems.forEach((_, index) => {
    const row = rowByIndex.get(index)
    const bucket = bySection.get(row.sectionId)
    if (bucket !== undefined) bucket.push(index)
    else unowned.push(index)
  })
  const emitRows = (indexes) => {
    for (const index of indexes) {
      const row = rowByIndex.get(index)
      const proofText = row.hasProof ? `${row.proofSteps}步` : (row.proofRecord ? '有记录' : '无')
      const title = row.title === '' ? '—' : row.title
      const promise = row.promise === '' ? '—' : row.promise
      lines.push(`- ${row.id} | ${row.kind} | ${row.number === '' ? '—' : row.number} | ${title} | 要点：${promise} | 证明：${proofText}`)
    }
  }
  for (const section of sections) {
    lines.push(`## ${trimOf(section.id)} | ${trimOf(section.number) === '' ? '—' : trimOf(section.number)} | ${oneLine(section.title)}`)
    emitRows(bySection.get(trimOf(section.id)) ?? [])
    lines.push('')
  }
  if (unowned.length > 0) {
    lines.push('## 未归节')
    emitRows(unowned)
    lines.push('')
  }

  const fitted = fitLines(lines, maxChars, (included, omitted) => `[预算截断：按节顺序保留前 ${included} 行，省略后文 ${omitted} 行；预算 ${maxChars} 字符]`)
  return {
    kind: 'atlas',
    sourceHash: sourceHashOf(source),
    book: parts.book,
    code: parts.code,
    sections: sections.map(section => ({
      id: trimOf(section.id),
      number: trimOf(section.number),
      title: oneLine(section.title),
      order: section.order ?? null,
      page: section.page ?? null,
    })),
    theorems: rows.map(row => ({
      id: row.id, kind: row.kind, number: row.number, title: row.title, promise: row.promise,
      sectionId: row.sectionId, hasProof: row.hasProof, proofSteps: row.proofSteps,
    })),
    text: fitted.text,
    budget: {
      maxChars,
      usedChars: fitted.text.length,
      truncated: fitted.truncated,
      omittedLines: fitted.omitted,
      includedLines: fitted.included,
    },
  }
}

/* ---- relevance selection (chain / inner) ---- */

function addTerm(target, term, weight) {
  if (term === '') return
  target.set(term, (target.get(term) ?? 0) + weight)
}

/** CJK bigrams + ASCII words; deterministic. */
function addTerms(target, text, weight) {
  const lower = String(text ?? '').toLowerCase()
  for (const match of lower.matchAll(/[a-z0-9]{2,}/gu)) addTerm(target, match[0], weight)
  for (const match of lower.matchAll(/[\u4e00-\u9fff]{2,}/gu)) {
    const run = match[0]
    if (run.length <= 8) addTerm(target, run, weight)
    for (let index = 0; index < run.length - 1; index += 1) addTerm(target, run.slice(index, index + 2), weight * 0.6)
  }
}

function scoreTheorems(theorems, focusTexts, parentTexts) {
  const terms = new Map()
  for (const text of parentTexts) addTerms(terms, text, 1)
  for (const text of focusTexts) addTerms(terms, text, 3)
  const hints = new Set()
  for (const text of [...focusTexts, ...parentTexts]) {
    const raw = String(text ?? '')
    for (const match of raw.matchAll(/thm-[A-Za-z0-9.'-]+/gu)) hints.add(match[0].toLowerCase())
    for (const match of raw.matchAll(/\d+(?:\.\d+)+/gu)) hints.add(match[0])
  }
  return theorems.map((theorem, index) => {
    const id = trimOf(theorem.id).toLowerCase()
    const number = trimOf(theorem.number)
    const hay = `${trimOf(theorem.title)} ${textOf(theorem.statement)} ${number} ${id}`.toLowerCase()
    let score = 0
    for (const [term, weight] of terms) {
      if (term !== '' && hay.includes(term)) score += weight
    }
    if (hints.has(id) || (number !== '' && hints.has(number))) score += 100
    const kind = trimOf(theorem.kind)
    if (kind === 'thm' || kind === 'lem' || kind === 'cor') score += 0.5
    else if (kind === 'def') score += 0.3
    else if (kind === 'ex') score -= 0.2
    else if (kind === 'exr') score -= 5
    return { theorem, index, score }
  })
}

function selectTheorems(parts, options, { focusTexts, parentTexts, maxTheorems, minItems }) {
  const scored = scoreTheorems(parts.theorems, focusTexts, parentTexts)
  const byIndex = new Map(scored.map(item => [item.index, item]))
  const indexById = new Map(parts.theorems.map((theorem, index) => [trimOf(theorem.id), index]))
  /** @type {Map<number, {theorem: object, index: number, score: number, reason: string, rank: number}>} */
  const selected = new Map()
  const requested = Array.isArray(options.theoremIds) ? options.theoremIds : []
  let requestedRank = 0
  for (const rawId of requested) {
    const index = indexById.get(trimOf(rawId))
    if (index === undefined || selected.has(index)) continue
    selected.set(index, { ...byIndex.get(index), reason: 'requested', rank: requestedRank })
    requestedRank += 1
  }
  let relevantRank = 0
  const ranked = [...scored].sort((left, right) => right.score - left.score || left.index - right.index)
  for (const item of ranked) {
    if (selected.size >= maxTheorems) break
    if (item.score <= 0) break
    if (selected.has(item.index)) continue
    // Exercises never crowd a chain/inner unless the caller asked for them by id.
    if (trimOf(item.theorem.kind) === 'exr') continue
    selected.set(item.index, { ...item, reason: 'relevant', rank: 1000 + relevantRank })
    relevantRank += 1
  }
  if (selected.size < Math.min(minItems, maxTheorems)) {
    for (const item of scored) {
      if (selected.size >= Math.min(minItems, maxTheorems)) break
      if (selected.has(item.index)) continue
      const kind = trimOf(item.theorem.kind)
      if (!THEORY_KINDS.has(kind)) continue
      selected.set(item.index, { ...item, reason: 'context', rank: 5000 + item.index })
    }
  }
  const ordered = [...selected.values()].sort((left, right) => left.rank - right.rank)
  return { ordered, theorems: parts.theorems, proofs: parts.proofs }
}

function theoremBlocks(selected, parts, { statementCap, proofStepCap }) {
  const proofs = parts.proofs
  const proofById = new Map(proofs.map(proof => [trimOf(proof.id), proof]))
  const sections = orderedSections(parts.sections)
  return selected.ordered.map((item) => {
    const theorem = item.theorem
    const id = trimOf(theorem.id)
    const kind = trimOf(theorem.kind) || 'unknown'
    const number = trimOf(theorem.number)
    const section = sectionForTheorem(theorem, sections)
    const proof = proofFor(theorem, proofs, proofById)
    const title = clipLine(theorem.title, 56)
    const heading = `## ${id} | ${kind} | ${number === '' ? '无编号' : `编号 ${number}`} | ${section === null ? '未归节' : `节 ${trimOf(section.id)}`}${title === '' ? '' : ` | ${title}`}`
    const statement = clipLine(theorem.statement, statementCap)
    const lines = [heading, `原文节选：${statement === '' ? '（无正文）' : statement}`]
    if (!proof.exists) lines.push('证明：材料无证明记录')
    else if (proof.steps.length === 0) lines.push('证明：有证明记录但无步骤文本')
    else lines.push(`证明步骤（${proof.steps.length} 步，仅标题；不要逐步骤复述）：${proofStepTitles(proof, proofStepCap).join('；')}`)
    return { id, index: item.index, reason: item.reason, score: Math.round(item.score * 100) / 100, block: lines.join('\n'), kind, number, title: clipLine(theorem.title, 56) }
  })
}

function parentOutlineLines(parent) {
  const lines = []
  const doc = parent.doc
  if (doc === null) {
    lines.push('[父图] 未提供（按入口标题与章节材料选题）')
    return lines
  }
  const nodes = Array.isArray(doc.nodes) ? doc.nodes.filter(isRecord) : []
  const edges = Array.isArray(doc.edges) ? doc.edges.filter(isRecord) : []
  lines.push(`[父图节点（仅供定位与取舍，不要照搬整张）]`)
  for (const node of nodes) {
    const bits = [`- ${trimOf(node.id)}`, trimOf(node.role) || 'normal', clipLine(node.label, 80)]
    if (node.summary !== undefined) bits.push(`摘要：${clipLine(node.summary, MATERIAL_CAPS.parentSummary)}`)
    if (node.entry === true) bits.push('入口卡')
    lines.push(bits.join(' | '))
  }
  if (edges.length > 0) {
    lines.push('[父图边（类型 | 标签）]')
    for (const edge of edges) {
      lines.push(`- ${trimOf(edge.from)} → ${trimOf(edge.to)} | ${trimOf(edge.kind)} | ${clipLine(edge.label, MATERIAL_CAPS.edgeLabel)}`)
    }
  }
  return lines
}

function entryLine(entry) {
  if (entry === null) return '入口节点：未指定（按父图整体与章节材料选题）'
  const bits = [trimOf(entry.id) || '?', clipLine(entry.label, 80)]
  if (entry.summary !== undefined) bits.push(`概括：${clipLine(entry.summary, 120)}`)
  return `入口节点：${bits.join(' | ')}`
}

function sectionLine(sections) {
  return `[章节] ${sections.map(section => `${trimOf(section.id)} ${trimOf(section.number)} ${oneLine(section.title)}`.trim()).join('；')}`
}

function appendBlocks(contextText, blocks, maxChars) {
  let text = contextText
  const included = []
  const omitted = []
  for (const item of blocks) {
    const piece = `\n\n${item.block}`
    if (text.length + piece.length + 96 <= maxChars) {
      text += piece
      included.push(item)
    } else {
      omitted.push(item)
    }
  }
  if (omitted.length > 0) {
    const room = Math.max(0, maxChars - text.length - 2)
    if (room > 1) {
      const names = omitted.slice(0, 4).map(item => item.id).join('、')
      text += `\n${clip(`[预算截断：省略 ${omitted.length} 条材料（${names}${omitted.length > 4 ? '…' : ''}）；优先保留更相关条目；预算 ${maxChars} 字符]`, room - 1)}`
    }
  }
  if (text.length > maxChars) text = clip(text, Math.max(1, maxChars))
  return { text, included, omitted }
}

function selectedSummary(included, omitted) {
  return [...included, ...omitted].map(item => ({
    id: item.id, kind: item.kind, number: item.number, title: item.title, reason: item.reason, score: item.score, included: included.includes(item),
  }))
}

/* ---- chain ---- */

/**
 * Material for one chain map: parent (atlas) outline + relevant theorem
 * statements (truncated) + proof-step titles (never full proofs).
 *
 * Relevance is deterministic lexical scoring of the entry node (or the whole
 * parent map when no entry is given) against title/statement/number, plus
 * explicit `theoremIds`; `minItems` theory rows fill the tail so a chain
 * always has context. `exr` rows are never auto-included.
 *
 * @param {object} source - chapter source record.
 * @param {{map?: object, entry?: object|string, budget?: number|{maxChars?: number}, theoremIds?: string[], maxTheorems?: number, minItems?: number, statementCap?: number}} [options]
 *   `map` = parent map record (or parent doc); `entry` = the entry node object
 *   (or its id) from that parent that triggered this chain.
 * @returns {{kind: 'chain', sourceHash: string, text: string, budget: object, selected: object[], query: object, parent: {title: string, kind: string, nodeCount: number, edgeCount: number}, entry: object|null, sections: object[]}}
 */
export function buildChainMaterial(source, options = {}) {
  const parts = sourceParts(source)
  const sections = orderedSections(parts.sections)
  const maxChars = resolveBudget(options.budget, MATERIAL_BUDGETS.chain)
  const statementCap = Number.isFinite(options.statementCap) ? Math.max(40, Math.trunc(options.statementCap)) : MATERIAL_CAPS.chainStatement
  const maxTheorems = Number.isFinite(options.maxTheorems) ? Math.max(1, Math.trunc(options.maxTheorems)) : 14
  const minItems = Number.isFinite(options.minItems) ? Math.max(0, Math.trunc(options.minItems)) : 8
  const parent = resolveParentMap(options.map)
  const entry = resolveEntry(parent.doc, options.entry)
  const parentNodes = parent.doc === null ? [] : (Array.isArray(parent.doc.nodes) ? parent.doc.nodes.filter(isRecord) : [])
  const parentEdges = parent.doc === null ? [] : (Array.isArray(parent.doc.edges) ? parent.doc.edges.filter(isRecord) : [])

  const focusTexts = []
  if (entry !== null) {
    if (entry.label !== undefined) focusTexts.push(trimOf(entry.label))
    if (entry.summary !== undefined) focusTexts.push(trimOf(entry.summary))
  }
  if (focusTexts.length === 0) {
    focusTexts.push(parent.title, parent.summary)
  }
  const parentTexts = []
  for (const node of parentNodes) {
    if (node.label !== undefined) parentTexts.push(trimOf(node.label))
    if (node.summary !== undefined) parentTexts.push(trimOf(node.summary))
  }
  for (const edge of parentEdges) parentTexts.push(trimOf(edge.label))
  parentTexts.push(parent.title, parent.summary)

  const selected = selectTheorems(parts, options, { focusTexts, parentTexts, maxTheorems, minItems })
  const blocks = theoremBlocks(selected, parts, { statementCap, proofStepCap: MATERIAL_CAPS.chainProofStep })

  const header = [
    `== 逻辑链材料（父图 + 相关定理原文节选 + 证明步骤标题；book=${parts.book}；code=${parts.code}）==`,
    `父图：${parent.title === '' ? '（未提供标题）' : clipLine(parent.title, 80)}${parent.summary === '' ? '' : `｜${clipLine(parent.summary, 100)}`}`,
    entryLine(entry),
    sectionLine(sections),
    '说明：以下定理按与入口的相关度选取，原文均为节选（截断），证明只给步骤标题；材料之外不要编造定理编号、公式或结论。',
    '[父图（供选题与定位）]',
    ...parentOutlineLines(parent),
  ]
  const fittedContext = fitLines(header, maxChars, (included, omitted) => `[预算截断：父图上下文保留前 ${included} 行，省略 ${omitted} 行]`)
  const appended = appendBlocks(fittedContext.text, blocks, maxChars)
  const summary = selectedSummary(appended.included, appended.omitted)

  return {
    kind: 'chain',
    sourceHash: sourceHashOf(source),
    book: parts.book,
    code: parts.code,
    text: appended.text,
    budget: {
      maxChars,
      usedChars: appended.text.length,
      truncated: appended.omitted.length > 0 || fittedContext.truncated,
      omittedBlocks: appended.omitted.length,
      includedBlocks: appended.included.length,
      statementCap,
    },
    selected: summary,
    query: {
      entryId: entry === null ? '' : trimOf(entry.id),
      entryLabel: entry === null ? '' : clipLine(entry.label, 80),
      entrySummary: entry === null ? '' : clipLine(entry.summary, 160),
    },
    parent: { title: parent.title, kind: parent.kind, nodeCount: parentNodes.length, edgeCount: parentEdges.length },
    entry: entry === null ? null : { id: trimOf(entry.id), label: clipLine(entry.label, 160), summary: entry.summary === undefined ? '' : clipLine(entry.summary, 360) },
    sections: sections.map(section => ({ id: trimOf(section.id), number: trimOf(section.number), title: oneLine(section.title) })),
  }
}

/* ---- inner ---- */

/**
 * Material for an inner map: the chain node being expanded, its neighbours and
 * the relevant theorem statements (truncated shorter than a chain's) with
 * proof-step titles. Accepts the same options as {@link buildChainMaterial}.
 *
 * @param {object} source - chapter source record.
 * @param {{map?: object, entry?: object|string, budget?: number|{maxChars?: number}, theoremIds?: string[], maxTheorems?: number, minItems?: number, statementCap?: number}} [options]
 *   `map` = the chain map record (or its doc); `entry` = the node to expand.
 * @returns {{kind: 'inner', sourceHash: string, text: string, budget: object, selected: object[], query: object, parent: {title: string, kind: string, nodeCount: number, edgeCount: number}, entry: object|null, sections: object[]}}
 */
export function buildInnerMaterial(source, options = {}) {
  const parts = sourceParts(source)
  const sections = orderedSections(parts.sections)
  const maxChars = resolveBudget(options.budget, MATERIAL_BUDGETS.inner)
  const statementCap = Number.isFinite(options.statementCap) ? Math.max(40, Math.trunc(options.statementCap)) : MATERIAL_CAPS.innerStatement
  const maxTheorems = Number.isFinite(options.maxTheorems) ? Math.max(1, Math.trunc(options.maxTheorems)) : 9
  const minItems = Number.isFinite(options.minItems) ? Math.max(0, Math.trunc(options.minItems)) : 5
  const parent = resolveParentMap(options.map)
  const entry = resolveEntry(parent.doc, options.entry)
  const parentNodes = parent.doc === null ? [] : (Array.isArray(parent.doc.nodes) ? parent.doc.nodes.filter(isRecord) : [])
  const parentEdges = parent.doc === null ? [] : (Array.isArray(parent.doc.edges) ? parent.doc.edges.filter(isRecord) : [])
  const nodeById = new Map(parentNodes.map(node => [trimOf(node.id), node]))

  const neighbours = []
  if (entry !== null) {
    for (const edge of parentEdges) {
      const from = trimOf(edge.from)
      const to = trimOf(edge.to)
      const me = trimOf(entry.id)
      if (from === me) neighbours.push({ direction: '出', edge, other: nodeById.get(to) ?? null, otherId: to })
      else if (to === me) neighbours.push({ direction: '入', edge, other: nodeById.get(from) ?? null, otherId: from })
    }
  }

  const focusTexts = []
  if (entry !== null) {
    if (entry.label !== undefined) focusTexts.push(trimOf(entry.label))
    if (entry.summary !== undefined) focusTexts.push(trimOf(entry.summary))
    for (const item of neighbours) {
      if (item.other !== null) {
        if (item.other.label !== undefined) focusTexts.push(trimOf(item.other.label))
        if (item.other.summary !== undefined) focusTexts.push(trimOf(item.other.summary))
      }
      focusTexts.push(trimOf(item.edge.label))
    }
  }
  if (focusTexts.length === 0) focusTexts.push(parent.title, parent.summary)
  const parentTexts = []
  for (const node of parentNodes) {
    if (node.label !== undefined) parentTexts.push(trimOf(node.label))
    if (node.summary !== undefined) parentTexts.push(trimOf(node.summary))
  }
  for (const edge of parentEdges) parentTexts.push(trimOf(edge.label))
  parentTexts.push(parent.title, parent.summary)

  const selected = selectTheorems(parts, options, { focusTexts, parentTexts, maxTheorems, minItems })
  const blocks = theoremBlocks(selected, parts, { statementCap, proofStepCap: MATERIAL_CAPS.innerProofStep })

  const lines = [
    `== 内图材料（展开父图中的一个节点；父图 + 该节点邻接上下文 + 相关定理原文节选 + 证明步骤标题；book=${parts.book}；code=${parts.code}）==`,
    `父图：${parent.title === '' ? '（未提供标题）' : clipLine(parent.title, 80)}${parent.summary === '' ? '' : `｜${clipLine(parent.summary, 100)}`}`,
  ]
  if (entry !== null) {
    lines.push(`要展开的节点：${trimOf(entry.id) || '?'} | ${trimOf(entry.role) || 'normal'} | ${clipLine(entry.label, 80)}${entry.summary === undefined ? '' : ` | 概括：${clipLine(entry.summary, 160)}`}`)
  } else {
    lines.push('要展开的节点：未指定（按父图整体选题）')
  }
  lines.push(sectionLine(sections))
  lines.push('说明：只展开这一个节点背后的构造/障碍/承重步骤/反例/边界，不要把父图复制一遍；原文为节选，证明只给步骤标题；材料之外不要编造定理编号、公式或结论。')
  if (neighbours.length > 0) {
    lines.push('[邻接边（相对要展开的节点）]')
    for (const item of neighbours) {
      const other = item.other
      const otherLabel = other === null ? '' : `｜${clipLine(other.label, 60)}`
      lines.push(`- ${item.direction}边：${trimOf(item.edge.from)} → ${trimOf(item.edge.to)} | ${trimOf(item.edge.kind)} | ${clipLine(item.edge.label, MATERIAL_CAPS.edgeLabel)}${otherLabel}`)
    }
    lines.push('[邻接节点（含必要概括）]')
    for (const item of neighbours) {
      if (item.other === null) continue
      const other = item.other
      const bits = [`- ${trimOf(other.id)}`, trimOf(other.role) || 'normal', clipLine(other.label, 80)]
      if (other.summary !== undefined) bits.push(`摘要：${clipLine(other.summary, MATERIAL_CAPS.parentSummary)}`)
      lines.push(bits.join(' | '))
    }
  } else if (entry !== null) {
    lines.push('[邻接边] 该节点在父图中没有邻接边。')
  }
  lines.push('[父图全部节点（id | 角色 | 标签；用于理解这张链图的结构）]')
  for (const node of parentNodes) {
    lines.push(`- ${trimOf(node.id)} | ${trimOf(node.role) || 'normal'} | ${clipLine(node.label, 80)}${node.entry === true ? ' | 入口卡' : ''}`)
  }
  if (parentEdges.length > 0) {
    lines.push('[父图全部边（类型 | 标签）]')
    for (const edge of parentEdges) {
      lines.push(`- ${trimOf(edge.from)} → ${trimOf(edge.to)} | ${trimOf(edge.kind)} | ${clipLine(edge.label, MATERIAL_CAPS.edgeLabel)}`)
    }
  }
  const fittedContext = fitLines(lines, maxChars, (included, omitted) => `[预算截断：父图上下文保留前 ${included} 行，省略 ${omitted} 行]`)
  const appended = appendBlocks(fittedContext.text, blocks, maxChars)
  const summary = selectedSummary(appended.included, appended.omitted)

  return {
    kind: 'inner',
    sourceHash: sourceHashOf(source),
    book: parts.book,
    code: parts.code,
    text: appended.text,
    budget: {
      maxChars,
      usedChars: appended.text.length,
      truncated: appended.omitted.length > 0 || fittedContext.truncated,
      omittedBlocks: appended.omitted.length,
      includedBlocks: appended.included.length,
      statementCap,
    },
    selected: summary,
    query: {
      entryId: entry === null ? '' : trimOf(entry.id),
      entryLabel: entry === null ? '' : clipLine(entry.label, 80),
      entrySummary: entry === null ? '' : clipLine(entry.summary, 160),
    },
    parent: { title: parent.title, kind: parent.kind, nodeCount: parentNodes.length, edgeCount: parentEdges.length },
    entry: entry === null ? null : { id: trimOf(entry.id), label: clipLine(entry.label, 160), summary: entry.summary === undefined ? '' : clipLine(entry.summary, 360) },
    sections: sections.map(section => ({ id: trimOf(section.id), number: trimOf(section.number), title: oneLine(section.title) })),
  }
}

/* ---- layer ---- */

/** Short display label for a layer item: `例 12` or `习题 2.2·3`. */
function layerLabelOf(kind, number, sectionNumber) {
  const num = number === '' ? '' : ` ${number}`
  if (kind === 'ex') return `例${num}`.trim()
  if (sectionNumber !== '') return number === '' ? `习题 ${sectionNumber}` : `习题 ${sectionNumber}·${number}`
  return `习题${num}`.trim()
}

/**
 * All `ex`/`exr` of a chapter for the layer prompt, plus the knowledge nodes
 * the model may link each item to (`nodeIds`). Statements are capped at 200
 * chars when the budget allows; if not, the cap steps down (160, 140, …) so
 * **every** item stays in the material, and `budget.fitsAll` is false only
 * when even the minimum representation cannot fit.
 *
 * @param {object} source - chapter source record.
 * @param {{bundle?: object, nodes?: object[], budget?: number|{maxChars?: number}}} [options]
 *   `nodes` overrides the knowledge-node list; otherwise `bundle` supplies the
 *   atlas map's doc nodes (id/label/summary/role). Callers should pass the
 *   atlas's node list so `nodeIds` reference real knowledge nodes.
 * @returns {{kind: 'layer', sourceHash: string, text: string, budget: {maxChars: number, usedChars: number, truncated: boolean, fitsAll: boolean, statementCap: number, nodeSummaryCap: number, itemCount: number, nodeCount: number}, items: object[], nodes: object[], sections: object[]}}
 *   `items[]` = `{id, address, kind, number, label, sectionId, sectionNumber, sectionTitle, statement, statementLength, statementCap}` in source order.
 *   If the budget is tight, statements are shortened first, then node summaries are
 *   shortened (32) and finally dropped (0); node ids/labels always remain so
 *   `nodeIds` stays meaningful and every item stays in the material. `budget.fitsAll`
 *   is false only when even the 10-char-statement/minimal-node form exceeds `maxChars`
 *   (then `text` is clipped and the caller should raise the budget before generating).
 */
export function buildLayerMaterial(source, options = {}) {
  const parts = sourceParts(source)
  const sections = orderedSections(parts.sections)
  const maxChars = resolveBudget(options.budget, MATERIAL_BUDGETS.layer)

  let nodeList = []
  if (Array.isArray(options.nodes)) {
    nodeList = options.nodes.filter(isRecord).map(node => ({
      id: trimOf(node.id),
      label: clipLine(node.label, 80),
      summary: node.summary === undefined ? '' : clipLine(node.summary, MATERIAL_CAPS.layerNodeSummary),
      role: trimOf(node.role) || 'normal',
    })).filter(node => node.id !== '')
  } else if (isRecord(options.bundle) && isRecord(options.bundle.maps)) {
    const atlasId = typeof options.bundle.atlas === 'string' ? options.bundle.atlas : 'm-atlas'
    const atlasMap = options.bundle.maps[atlasId]
    const doc = isRecord(atlasMap) && isRecord(atlasMap.doc) ? atlasMap.doc : null
    const docNodes = doc !== null && Array.isArray(doc.nodes) ? doc.nodes : []
    nodeList = docNodes.filter(isRecord).map(node => ({
      id: trimOf(node.id),
      label: clipLine(node.label, 80),
      summary: node.summary === undefined ? '' : clipLine(node.summary, 60),
      role: trimOf(node.role) || 'normal',
    })).filter(node => node.id !== '')
  }
  const records = []
  for (const theorem of parts.theorems) {
    const kind = trimOf(theorem.kind)
    if (kind !== 'ex' && kind !== 'exr') continue
    const address = trimOf(theorem.id)
    const number = trimOf(theorem.number)
    const section = sectionForTheorem(theorem, sections)
    const sectionId = section === null ? '' : trimOf(section.id)
    const sectionNumber = section === null ? '' : trimOf(section.number)
    const sectionTitle = section === null ? '' : oneLine(section.title)
    records.push({
      id: address,
      address,
      kind,
      number,
      label: layerLabelOf(kind, number, sectionNumber),
      sectionId,
      sectionNumber,
      sectionTitle,
      rawStatement: oneLine(theorem.statement),
    })
  }

  const buildHeader = (nodeSummaryCap) => {
    const lines = [
      `== 例题/习题层材料（全部 ex/exr；为每题写一句话概括并关联知识节点；book=${parts.book}；code=${parts.code}）==`,
      '只输出 JSON：{"items":[{"address":"…","summary":"一句话概括","nodeIds":["n1"]}]}。必须覆盖下面全部 address，各出现一次；nodeIds 只能从[知识节点]里选（0–3 个，无合适给 []）。summary 只概括题目内容，不写解答过程；不要返回 address/kind/number 以外的多余字段。',
      `[知识节点]（共 ${nodeList.length} 个；nodeIds 只能从这里选）`,
    ]
    if (nodeList.length === 0) lines.push('（本次未提供知识节点：所有 nodeIds 必须为 []）')
    for (const node of nodeList) {
      const summary = nodeSummaryCap > 0 && node.summary !== '' ? ` | ${clip(node.summary, nodeSummaryCap)}` : ''
      lines.push(`- ${node.id} | ${node.role} | ${node.label}${summary}`)
    }
    lines.push('说明：题干已截断（≤200 字，预算不足时更短）；题干中的公式用 $…$ 表示。下面按源文顺序列出全部例题（ex）与习题（exr）。')
    return lines
  }

  const render = (cap, nodeSummaryCap) => {
    const lines = buildHeader(nodeSummaryCap)
    for (const group of [{ kind: 'ex', title: '例题 ex' }, { kind: 'exr', title: '习题 exr' }]) {
      const members = records.filter(record => record.kind === group.kind)
      lines.push(`[${group.title}（共 ${members.length} 题）]`)
      for (const record of members) {
        const statement = record.rawStatement === '' ? '（无题干）' : clip(record.rawStatement, cap)
        lines.push(`- address=${record.address} | kind=${record.kind} | number=${record.number === '' ? '—' : record.number} | label=${record.label} | section=${record.sectionId === '' ? '—' : record.sectionId} | 题干：${statement}`)
      }
    }
    return lines.join('\n')
  }

  const caps = [200, 160, 140, 120, 100, 80, 64, 48, 36, 28, 20, 14, 10]
  // When the budget is tight, shorten statements first; only then shrink or drop
  // node summaries (labels always stay so nodeIds remain meaningful).
  const nodeSummaryCaps = [MATERIAL_CAPS.layerNodeSummary, 32, 0]
  let chosenCap = caps[caps.length - 1]
  let chosenNodeSummaryCap = 0
  let text = ''
  let fitsAll = false
  search:
  for (const cap of caps) {
    for (const nodeSummaryCap of nodeSummaryCaps) {
      const candidate = render(cap, nodeSummaryCap)
      chosenCap = cap
      chosenNodeSummaryCap = nodeSummaryCap
      text = candidate
      if (candidate.length <= maxChars) {
        fitsAll = true
        break search
      }
    }
  }
  if (!fitsAll) text = clip(text, Math.max(1, maxChars))

  const items = records.map((record) => ({
    id: record.id,
    address: record.address,
    kind: record.kind,
    number: record.number,
    label: record.label,
    sectionId: record.sectionId,
    sectionNumber: record.sectionNumber,
    sectionTitle: record.sectionTitle,
    statement: record.rawStatement === '' ? '' : clip(record.rawStatement, chosenCap),
    statementLength: record.rawStatement.length,
    statementCap: chosenCap,
  }))
  const truncated = fitsAll && records.some(record => [...record.rawStatement].length > chosenCap)

  return {
    kind: 'layer',
    sourceHash: sourceHashOf(source),
    book: parts.book,
    code: parts.code,
    text,
    budget: {
      maxChars,
      usedChars: text.length,
      truncated,
      fitsAll,
      statementCap: chosenCap,
      nodeSummaryCap: chosenNodeSummaryCap,
      itemCount: items.length,
      nodeCount: nodeList.length,
    },
    items,
    nodes: nodeList.map(node => ({
      ...node,
      summary: chosenNodeSummaryCap > 0 && node.summary !== '' ? clip(node.summary, chosenNodeSummaryCap) : '',
    })),
    sections: sections.map(section => ({ id: trimOf(section.id), number: trimOf(section.number), title: oneLine(section.title) })),
  }
}

/**
 * Normalize a projection (or a plain string) to its prompt text. Guide
 * builders accept either.
 * @param {string|{text?: string}|null|undefined} material - projection or text.
 * @returns {string} material text ('' when absent).
 */
export function materialText(material) {
  if (typeof material === 'string') return material
  if (isRecord(material) && typeof material.text === 'string') return material.text
  return ''
}

/** Internal helpers exported for tests only. */
export const __test = Object.freeze({ canonicalJson, clip, clipLine, firstSentence, oneLine, layerLabelOf, fitLines, addTerms })
