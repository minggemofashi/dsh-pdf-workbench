/**
 * Model-assisted discovery of prose definitions that the structural parser
 * cannot label on its own.
 *
 * A textbook often introduces a term in a paragraph (「如果 …，就称 … 为 …」)
 * instead of behind a `定义 N` label. No keyword list can know every wording,
 * so the model only chooses *which paragraphs* are definitions and their short
 * names. The Host owns every address fact: it numbers the real paragraph
 * blocks, takes the statement verbatim from them, reads their pages and hashes
 * the result into a stable id. The model's reply never becomes statement text.
 *
 * The result is shaped as the existing `source.theorems` definition rows, so
 * the index, prompts, validation, coverage and projection carry it without a
 * new family, route or store. This module is pure: note-task owns the one
 * model call and the persistence.
 *
 * @module dsh-pdf-workbench/definition-discovery
 */
import { createHash } from 'node:crypto'

import { MAX_STATEMENT } from './chapter-source.js'
import { buildNoteIndex } from './note-cards.js'

/** Most definitions one discovery call may add. */
export const DEFINITION_DISCOVERY_MAX = 60

/**
 * Version of the discovery task whose result may be cached in the source.
 * Bump it when the prompt or the accepted reply shape changes.
 */
export const DEFINITION_DISCOVERY_VERSION = 1

/** Longest model-chosen short name kept for a discovered definition. */
export const DEFINITION_NAME_LIMIT = 40

/**
 * Cache identity for one completed discovery scan.
 *
 * The chapter/section text, the model route (including its reasoning effort)
 * and this prompt version all change what the scan can find. The existing
 * source index is deliberately not part of the key: the first scan writes its
 * discovered rows into that index, so including them would make the very next
 * run look like a different scan and never hit the cache.
 * @param {{ text?: unknown, model?: unknown }} input - scan input.
 * @returns {string} a stable hex key.
 */
export function definitionDiscoveryCacheKey(input) {
  const value = isRecord(input) ? input : {}
  const model = isRecord(value.model) ? value.model : {}
  const text = textOf(value.text)
  return createHash('sha256').update([
    `pdfdesk-definition-discovery-v${String(DEFINITION_DISCOVERY_VERSION)}`,
    textOf(model.provider),
    textOf(model.model),
    textOf(model.reasoningEffort),
    text,
  ].join('\n')).digest('hex')
}

/** Most existing indexed rows listed to the discovery model. */
const DISCOVERY_INDEX_LINES = 1200

/** Character budget of the existing-index hint sent to the discovery model. */
const DISCOVERY_INDEX_CHARS = 80_000

/** `## 第 12 页` — the page marker of `chapter-text.js` and `ocr.js`. */
const PAGE_MARKER = /^#{1,3}\s*第\s*(\d+)\s*页\s*$/u

/** A Markdown heading, which is context rather than a selectable paragraph. */
const HEADING = /^#{1,6}\s*\S/u

/** A divider / lone display delimiter: not a paragraph. */
const DIVIDER = /^(?:[-*_]{3,}|\$\$)$/u

/** The extractor's marker for a page it could not read. */
const SCAN_MARKER = /^[（(]\s*本页无文本[^）)]*[）)]$/u

/** A body paragraph id the model may cite. */
const PARAGRAPH_ID = /^P\d+$/u

/**
 * A string, or '' for anything else.
 * @param {unknown} value - candidate.
 * @returns {string} the string.
 */
function textOf(value) {
  return typeof value === 'string' ? value : ''
}

/**
 * A plain object, or false.
 * @param {unknown} value - candidate.
 * @returns {boolean} true for a non-array object.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Split chapter text into selectable body paragraphs and structural context.
 *
 * Blank lines separate paragraphs and Markdown heading lines are structural
 * even when the next paragraph has no blank line between them. Page markers
 * only update the page. Every body paragraph gets a process-local id in
 * reading order; structural blocks get no id and can never be cited.
 * @param {unknown} text - the real chapter / section text.
 * @returns {{ id: string, page: number, text: string, body: boolean }[]} the units.
 */
export function definitionParagraphs(text) {
  const lines = textOf(text).replace(/\r\n?/gu, '\n').split('\n')
  /** @type {{ id: string, page: number, text: string, body: boolean }[]} */
  const units = []
  let page = 1
  let startPage = 1
  let buffer = []

  const flush = () => {
    if (buffer.length === 0) return
    const block = buffer.join('\n').trim()
    buffer = []
    if (block === '') return
    const structural = HEADING.test(block) || DIVIDER.test(block) || SCAN_MARKER.test(block)
    units.push({ id: '', page: startPage, text: block, body: !structural })
  }

  for (const line of lines) {
    const trimmed = line.trim()
    const marker = PAGE_MARKER.exec(trimmed)
    if (marker !== null) {
      flush()
      page = Math.max(1, Math.round(Number(marker[1])) || 1)
      continue
    }
    if (trimmed === '') {
      flush()
      continue
    }
    if (HEADING.test(trimmed) || SCAN_MARKER.test(trimmed)) {
      flush()
      units.push({ id: '', page, text: trimmed, body: false })
      continue
    }
    if (buffer.length === 0) startPage = page
    buffer.push(line.replace(/[ \t]+$/u, ''))
  }
  flush()

  let n = 0
  for (const unit of units) {
    if (!unit.body) continue
    n += 1
    unit.id = `P${String(n).padStart(4, '0')}`
  }
  return units
}

/**
 * The already-indexed theorem-like rows, in the compact address-line shape.
 * It is a hint for the model to avoid re-reporting indexed material; the Host
 * still enforces coverage below rather than trusting this hint.
 * @param {object | null | undefined} source - the chapter source.
 * @returns {string[]} the address lines.
 */
function existingIndexLines(source) {
  if (!isRecord(source)) return []
  const index = buildNoteIndex(source)
  const lines = []
  let chars = 0
  for (const [address, entry] of index.byAddress) {
    if (entry.family !== 'theorem') continue
    const title = String(entry.title ?? '').replace(/\s+/gu, ' ').slice(0, 160)
    const line = `${address} | ${entry.kind} | ${title} | p.${entry.page}`
    if (lines.length >= DISCOVERY_INDEX_LINES || chars + line.length + 1 > DISCOVERY_INDEX_CHARS) break
    lines.push(line)
    chars += line.length + 1
  }
  return lines
}

/**
 * The one high-reasoning prompt used to discover paragraph definitions.
 *
 * It deliberately has no wording rules: the model decides by meaning whether
 * a paragraph defines or names something. The Host then accepts only paragraph
 * ids + a short name; the statement and every citation fact are materialised
 * from the real text by {@link applyDefinitionDiscovery}.
 * @param {{ source?: object | null, text?: unknown, bookTitle?: unknown, chapterTitle?: unknown }} input - context.
 * @returns {string} the prompt.
 */
export function definitionDiscoveryPrompt(input) {
  const value = isRecord(input) ? input : {}
  const units = definitionParagraphs(value.text)
  const title = [value.bookTitle, value.chapterTitle]
    .filter(part => typeof part === 'string' && part !== '')
    .join(' · ')
  const lines = [
    '你在为一本数学书建立“段落定义”的补充索引。请通读下面的真实章节文本，仅凭语义判断哪些自然段在定义一个数学概念、对象、术语或命名约定。',
    '不要按措辞关键词匹配：同一个意图可以用“如果…就称…为…”“称…为…”“…叫作…”“把…称为…”“以下把…记作…”或任何其他自然语言表达；反过来，出现这些字眼也可能只是证明、例题或背景说明。是否构成定义、它的短名叫什么，由你判断。',
    '规则：',
    '- 只返回尚未被现有 source 条目收录的定义。若一段文字是某个已有“定义 N / 定理 N / …”条目的正文（含其后的续段、命名说明或解释），不要把它拆出来重复返回；主生成会完整抄入那个已有条目。',
    '- 不要返回标题、目录、习题、证明步骤、例题、历史背景、纯重复复述或仅引用前文而没有给出新定义/命名的文字。',
    '- 每个发现必须是原文中一个连续的自然段范围：同一段则 start=end；定义含紧随其后的独立公式段或续段时可跨相邻正文段，但不得跳过中间的标题或非正文段。',
    '- 只输出段号 start/end 与 name；绝对不要输出或改写 statement 原文，也不要输出地址、页号或 id——程序会从真实文本逐字提取并校验。',
    `- name 用简短中文/书中术语（尽量 2–16 字，最多 ${DEFINITION_NAME_LIMIT} 字）；不要写“关于……的定义”这类空名。`,
    `- 最多返回 ${DEFINITION_DISCOVERY_MAX} 项。没有发现就返回空数组。`,
    '只输出下面这个 JSON 对象，不要解释、不要 Markdown 围栏：',
    '{"definitions":[{"start":"P0001","end":"P0001","name":"代数扩域"}]}',
    '',
    ...(title === '' ? [] : [`本章：${title}`]),
    '',
    '【已有 source 条目（address | kind | 印刷标题 | 页；仅供排除，不要重复返回其中已含的正文）】',
    ...existingIndexLines(value.source),
    '',
    '【真实章节文本：下面 [P0001 · 第 N 页] 是程序加的段号，不属于原文；没有段号的标题只是上下文】',
  ]
  for (const unit of units) {
    if (unit.body) {
      lines.push('', `[${unit.id} · 第 ${unit.page} 页]`, unit.text)
    } else {
      lines.push('', unit.text)
    }
  }
  return `${lines.join('\n')}\n`
}

/**
 * Find the first balanced JSON object in a string, ignoring braces in strings.
 * @param {string} text - candidate text.
 * @returns {string | null} the object slice, or null.
 */
function firstJsonObject(text) {
  let attempts = 0
  for (let start = 0; start < text.length; start += 1) {
    if (text[start] !== '{') continue
    attempts += 1
    if (attempts > 64) break
    let depth = 0
    let inString = false
    let escaped = false
    for (let index = start; index < text.length; index += 1) {
      const char = text[index]
      if (inString) {
        if (escaped) escaped = false
        else if (char === '\\') escaped = true
        else if (char === '"') inString = false
        continue
      }
      if (char === '"') {
        inString = true
        continue
      }
      if (char === '{') depth += 1
      else if (char === '}') {
        depth -= 1
        if (depth === 0) return text.slice(start, index + 1)
      }
    }
  }
  return null
}

/**
 * Parse one model reply as JSON, accepting a fenced object or surrounding
 * prose around one balanced object. Never reads statement text from it.
 * @param {unknown} output - the model's text.
 * @returns {{ ok: true, value: unknown } | { ok: false, error: string }} the value.
 */
function readJsonReply(output) {
  const source = textOf(output).replace(/^\uFEFF/u, '').trim()
  if (source === '') return { ok: false, error: 'empty-reply' }
  const candidates = []
  for (const match of source.matchAll(/```[^\n`]*\r?\n?([\s\S]*?)```/gu)) candidates.push(match[1])
  candidates.push(source)
  const seen = new Set()
  for (const candidate of candidates) {
    const text = candidate.trim()
    if (text === '' || seen.has(text)) continue
    seen.add(text)
    try {
      return { ok: true, value: JSON.parse(text) }
    } catch {
      const object = firstJsonObject(text)
      if (object !== null) {
        try {
          return { ok: true, value: JSON.parse(object) }
        } catch {
          // Try the next candidate.
        }
      }
    }
  }
  return { ok: false, error: 'bad-json' }
}

/**
 * Normalise one model-cited paragraph id (`P0001`, `[p0001]` tolerated).
 * @param {unknown} value - candidate.
 * @returns {string} the canonical id, or ''.
 */
function paragraphIdOf(value) {
  const id = textOf(value).trim().replace(/^[\[`'"“”]+/u, '').replace(/[\]`'"“”]+$/u, '').toUpperCase()
  return PARAGRAPH_ID.test(id) ? id : ''
}

/**
 * Keep a model-chosen short name bounded and one-line. It is a title, never
 * the definition statement; the Host owns the latter.
 * @param {unknown} value - candidate.
 * @returns {string} the name, or ''.
 */
function nameOf(value) {
  let name = textOf(value).replace(/\s+/gu, ' ').trim()
  name = name.replace(/^[`'"「『]+/u, '').replace(/[`'"」』]+$/u, '')
  return [...name.trim()].slice(0, DEFINITION_NAME_LIMIT).join('').trim()
}

/**
 * Read the only fields the model is allowed to choose: paragraph range and
 * short name. Extra fields (including any model-written statement/address)
 * are ignored. Malformed individual candidates are dropped, not trusted.
 * @param {unknown} output - the model's raw text.
 * @returns {{ ok: boolean, definitions: { start: string, end: string, name: string }[], error?: string }} the candidates.
 */
export function parseDefinitionDiscovery(output) {
  const read = readJsonReply(output)
  if (read.ok !== true) return { ok: false, definitions: [], error: read.error }
  const value = read.value
  const list = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.definitions)
      ? value.definitions
      : null
  if (list === null) return { ok: false, definitions: [], error: 'bad-shape' }
  const definitions = []
  for (const raw of list) {
    if (!isRecord(raw)) continue
    let start = paragraphIdOf(raw.start)
    let end = paragraphIdOf(raw.end ?? raw.start)
    if ((start === '' || end === '') && Array.isArray(raw.paragraphs)) {
      start = paragraphIdOf(raw.paragraphs[0])
      end = paragraphIdOf(raw.paragraphs[raw.paragraphs.length - 1])
    }
    const name = nameOf(raw.name ?? raw.title)
    if (start === '' || end === '' || name === '') continue
    definitions.push({ start, end, name })
  }
  return { ok: true, definitions }
}

/**
 * Text used to compare a candidate with already-indexed material. Whitespace
 * is insignificant across wrapped lines and paragraph breaks.
 * @param {unknown} value - text.
 * @returns {string} the comparison form.
 */
function comparisonText(value) {
  return textOf(value).replace(/\uFEFF/gu, '').replace(/\s+/gu, '')
}

/**
 * Whether a candidate is already inside an existing statement/step, or wraps
 * one whole. Both directions prevent duplicate definition rows while allowing
 * the main generation prompt to copy an existing item's later paragraphs.
 * @param {string} candidate - normalised candidate statement.
 * @param {string[]} covered - normalised existing texts.
 * @returns {boolean} true when already covered.
 */
function isCovered(candidate, covered) {
  if ([...candidate].length < 8) return true
  for (const item of covered) {
    if ([...item].length < 8) continue
    if (item.includes(candidate) || candidate.includes(item)) return true
  }
  return false
}

/**
 * Insert the new rows at their reading-order positions without reordering any
 * existing row. Page is authoritative; an approximate text offset decides
 * positions on the same page. When an existing statement cannot be located,
 * it keeps its current place and new rows on that page follow it.
 * @param {object[]} existing - existing source theorem rows.
 * @param {{ row: object, page: number, offset: number | null }[]} additions - new rows with hints.
 * @param {{ id: string, page: number, text: string, body: boolean }[]} units - paragraph units.
 * @returns {object[]} merged rows.
 */
function insertInReadingOrder(existing, additions, units) {
  const joined = units.map(unit => comparisonText(unit.text)).join('')
  const startOffsets = new Map()
  let cursor = 0
  for (const unit of units) {
    if (!startOffsets.has(unit.page)) startOffsets.set(unit.page, cursor)
    cursor += comparisonText(unit.text).length
  }
  const entries = existing.map(row => {
    const page = Number(row.page) || 0
    const wanted = comparisonText(row.statement)
    let offset = null
    if (wanted !== '') {
      const from = startOffsets.get(page) ?? 0
      const at = joined.indexOf(wanted, from)
      if (at >= 0) offset = at
    }
    return { row, page, offset }
  })
  const ordered = [...additions].sort((left, right) => (left.page - right.page)
    || (Number(left.offset ?? 0) - Number(right.offset ?? 0)))
  for (const item of ordered) {
    let at = entries.length
    for (let index = 0; index < entries.length; index += 1) {
      const current = entries[index]
      if (current.page > item.page) {
        at = index
        break
      }
      if (current.page < item.page) continue
      if (current.offset !== null && item.offset !== null && current.offset > item.offset) {
        at = index
        break
      }
    }
    entries.splice(at, 0, item)
  }
  return entries.map(item => item.row)
}

/**
 * Validate the model's paragraph choices against the real chapter text and
 * materialise them as existing-shape definition rows.
 *
 * The statement is the selected raw blocks joined with blank lines; no text
 * from the model reaches it. Page/pageEnd come from those blocks, the id is a
 * content hash with collision suffix, and title is the bounded model name.
 * @param {object | null | undefined} source - the current chapter source.
 * @param {unknown} text - the real chapter / section text sent to the model.
 * @param {unknown} output - the model's raw reply.
 * @returns {{ ok: boolean, source: object, added: object[], addedAddresses: string[], skipped: string[] }} the merged source and additions.
 */
export function applyDefinitionDiscovery(source, text, output) {
  const base = isRecord(source) ? source : {}
  const parsed = parseDefinitionDiscovery(output)
  if (parsed.ok !== true) return { ok: false, source: base, added: [], addedAddresses: [], skipped: ['parse'] }

  const units = definitionParagraphs(text)
  const byId = new Map()
  units.forEach((unit, index) => {
    if (unit.body && unit.id !== '') byId.set(unit.id, index)
  })
  const existingWords = []
  for (const theorem of Array.isArray(base.theorems) ? base.theorems : []) {
    const word = comparisonText(isRecord(theorem) ? theorem.statement : '')
    if (word !== '') existingWords.push(word)
  }
  for (const proof of Array.isArray(base.proofs) ? base.proofs : []) {
    for (const step of Array.isArray(proof?.steps) ? proof.steps : []) {
      const word = comparisonText(step?.text)
      if (word !== '') existingWords.push(word)
    }
  }
  const used = new Set(buildNoteIndex(base).byAddress.keys())
  const accepted = []
  const acceptedWords = []
  const skipped = []
  for (const candidate of parsed.definitions.slice(0, DEFINITION_DISCOVERY_MAX)) {
    const startIndex = byId.get(candidate.start)
    const endIndex = byId.get(candidate.end)
    if (startIndex === undefined || endIndex === undefined || startIndex > endIndex) {
      skipped.push('range')
      continue
    }
    const selected = []
    let pureBody = true
    for (let index = startIndex; index <= endIndex; index += 1) {
      if (!units[index].body) {
        pureBody = false
        break
      }
      selected.push(units[index])
    }
    if (!pureBody || selected.length === 0) {
      skipped.push('non-body')
      continue
    }
    const statement = selected.map(unit => unit.text).join('\n\n')
    if (statement.length > MAX_STATEMENT) {
      skipped.push('too-long')
      continue
    }
    const word = comparisonText(statement)
    if (isCovered(word, existingWords) || isCovered(word, acceptedWords)) {
      skipped.push('covered')
      continue
    }
    const page = selected[0].page
    const pageEnd = selected[selected.length - 1].page
    const digest = createHash('sha256').update(`${page}\n${pageEnd}\n${statement}`).digest('hex').slice(0, 12)
    let id = `def-prose-${digest}`
    let suffix = 1
    while (used.has(id)) {
      suffix += 1
      id = `def-prose-${digest}-${suffix}`
    }
    used.add(id)
    const row = {
      id,
      kind: 'def',
      number: '',
      title: candidate.name,
      page,
      pageEnd,
      statement,
      proofId: '',
    }
    let offset = 0
    for (let index = 0; index < startIndex; index += 1) offset += comparisonText(units[index].text).length
    accepted.push({ row, page, offset })
    acceptedWords.push(word)
  }
  if (accepted.length === 0) {
    return { ok: true, source: base, added: [], addedAddresses: [], skipped }
  }
  const existing = Array.isArray(base.theorems) ? base.theorems : []
  const theorems = insertInReadingOrder(existing, accepted, units)
  const rows = accepted.map(item => item.row)
  return {
    ok: true,
    source: { ...base, theorems },
    added: rows,
    addedAddresses: rows.map(row => row.id),
    skipped,
  }
}
