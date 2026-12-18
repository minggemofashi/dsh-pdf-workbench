/**
 * The card JSONL a note-generation session writes back, and the bridge from
 * that text to the notebook store's input shape.
 *
 * N2 asks one model turn for a whole chapter's notes. The contract is JSONL:
 * one line, one card, no explanation and no Markdown fence. The model may only
 * choose an `address` and the blocks at it; `kind`, `title`, `page`, `id`,
 * `createdAt` and `source` belong to the Host, because they are facts about the
 * chapter, not about the model's answer. This module is the pure half of that
 * promise: it parses the text, validates every address against the chapter's
 * `ChapterSource`, merges repeated addresses, and returns inputs `upsertCard`
 * can take. It opens no file, starts no model and writes nothing.
 *
 * The batch is all-or-nothing. One unknown address (a stale chapter, a card
 * meant for the next chapter, a typo), one block type outside the agreed five,
 * one over-long field, or one truncated last line rejects the whole run: a
 * notebook half-written from a broken answer cannot be distinguished later
 * from one the reader edited. `errors` carries the input line number so the
 * task log can point at the offending line.
 *
 * N2's generation task opts into `{ tolerateUnknown: true }`: an address that
 * {@link resolveAddress} can map to exactly one canonical spelling is repaired,
 * a card that stays unknown is skipped with a warning (the rest of the batch
 * still lands), and a batch whose every card is unknown still fails. The
 * default stays strict for N0's preview and N3's notebook routes, and every
 * other contract error still rejects the whole run.
 *
 * Two model habits that cost a whole batch are read the way they were meant,
 * because both are unambiguous and neither touches the strictness of a wrong
 * card: the named fields may sit at the block's top level instead of under
 * `fields` (`{"type":"guide-card","condition":"…"}`), and one surplus closing
 * brace at the end of a block (`…"text":"…"}}`) is dropped before parsing. A
 * cut-short line is still `truncated` and still fails the run.
 *
 * A block may carry `intent`, the question class the note answers
 * (`why` / `what` / `origin` / `boundary` / `example` / `check` / `gap` /
 * `overview` / `other`, 2026-12-13). It is optional and additive, and an
 * unknown value is dropped with the rest of the unknown keys — a bad tag never
 * costs the card.
 *
 * Limits mirror `stores/notebook.js` (N0): 2 000 cards per run, 200 blocks per
 * card, 20 000 characters of block text, 8 000 per named field, 200 of title.
 * They are duplicated here instead of imported so this module stays usable
 * without the store, and are exported so a caller/test can lower them.
 *
 * Repeated addresses follow §2.3: a second `guide-card` or `guide-derivation`
 * at one address is ignored (first block wins, so a re-run fills the missing
 * class without replacing the first), a `guide-gap` is appended unless its
 * `text` already exists there, and `exercise` blocks append. `qa` is a valid
 * N0 block type but N2 must never produce one (N3 writes those), so it is a
 * validation error here rather than a silently dropped block.
 *
 * @module dsh-pdf-workbench/note-cards
 */
import { stepId } from './chapter-source.js'

/** The block types N0 accepts (two answers joined in 2026-12-14). */
export const NOTE_BLOCK_TYPES = Object.freeze([
  'guide-card',
  'guide-derivation',
  'guide-gap',
  'qa',
  'exercise',
  // 2026-12-14 (片 B): the two answers a note page's buttons produce. They are
  // a generated answer to one 条目, not note-writing: one block per action at
  // that address, folded under its card. The names match the page actions
  // (`walk` = 按例子的证明, `check` = 检验理解) so the two layers never need a
  // translation table.
  'walk',
  'check',
  // An optional companion's portable illustration: `text` is the Markdown image
  // reference and `title` its short caption. No model prompt writes this type;
  // only the notebook route accepts it from the illustration panel.
  'figure',
])

/**
 * The named block fields, in the order N0 stores them.
 *
 * `lens` / `question` / `why` are the 2026-12-13 intent-card fields (定性 /
 * 具体疑问 / 为什么有疑问), read before the legacy `position` / `stuck` so the
 * card's own order survives. The same order is used by `stores/notebook.js`.
 */
export const NOTE_FIELD_KEYS = Object.freeze([
  'name',
  'condition',
  'conclusion',
  'trigger',
  'example',
  'lens',
  'question',
  'why',
  'position',
  'stuck',
  'answer',
  'check',
])

/**
 * The only fields a `qa` block may carry (N3). The notebook store accepts all
 * of them, but N3's answer card is the five-field intent card — 定性 / 具体疑问 /
 * 为什么有疑问 / 一句话 / 检验 — plus the legacy `stuck` (卡在哪) that an older
 * client still writes; a helper field on a qa block would render as guide copy
 * under a Q&A headline.
 *
 * `position` is kept for the same reason the store keeps it: the 2026-12-13
 * intent card does not write it (the address says where the card sits), but the
 * answer-card fence and the absorb prompt still produce it today, and a
 * validator that dropped it would silently strip half of a card written by a
 * Host path that has not moved yet. It is read order here, never a reason for
 * anything to write it again.
 */
export const QA_FIELD_KEYS = Object.freeze(['lens', 'question', 'why', 'position', 'stuck', 'answer', 'check'])

/**
 * Every block intent tag (2026-12-13): the question class a note answers. The
 * tag only labels — it changes no field, no ordering and no storage shape — and
 * a value outside this list is dropped like an unknown field.
 */
export const NOTE_INTENTS = Object.freeze([
  'why',
  'what',
  'origin',
  'boundary',
  'example',
  'check',
  'gap',
  'overview',
  'other',
])

/** Cards one N2 run may produce (N0's per-chapter cap). */
export const NOTE_CARD_LIMIT = 2_000

/** Blocks one card may carry (N0's per-card cap). */
export const NOTE_BLOCK_LIMIT = 200

/** Longest block `text` kept (N0's cap). */
export const NOTE_TEXT_LIMIT = 20_000

/** Longest one named field kept (N0's cap). */
export const NOTE_FIELD_LIMIT = 8_000

/** Longest card title the Host will write (N0's cap). */
export const NOTE_TITLE_LIMIT = 200

/** Longest artifact path kept on an exercise block's provenance. */
const NOTE_ARTIFACT_LIMIT = 500

/**
 * Most answers one `check` block's quiz may carry (2026-12-14, 片 E): a quiz
 * with more questions than this is not a shape the note page writes, so it is
 * dropped rather than stored half-understood.
 */
const QUIZ_MAX_ANSWERS = 20

/** Highest answer index a quiz may carry (the ten choices A–J). */
const QUIZ_MAX_CHOICE = 9

/**
 * An `exercise` block's `link`: one artifact stem, the same rule the notebook
 * store applies (a bare file name, no path punctuation, at most 160
 * characters).
 */
const BLOCK_LINK = /^[^\\/:*?"<>|]{1,160}$/u

/** Longest session id kept on a block's provenance. */
const SESSION_ID = /^[\w-]{1,80}$/u

/** A P4 address: the same shape `stores/notebook.js` accepts. */
const ADDRESS = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/u

/**
 * Whether a value is a usable P4 address.
 *
 * This is the syntax rule the notebook store, the note projection and an HTML
 * note's deep-link attributes all share; it says nothing about whether the
 * address exists in the chapter source. The store keeps its own copy on
 * purpose (see the module header), so callers that already depend on this
 * module should import this predicate instead of writing the pattern again.
 * @param {unknown} value - candidate.
 * @returns {boolean} true when a card may carry it.
 */
export function isNoteAddress(value) {
  return typeof value === 'string' && ADDRESS.test(value)
}

/** Block types as a set, for the hot checks. */
const BLOCK_TYPES = new Set(NOTE_BLOCK_TYPES)

/** Intent tags as a set, for the hot checks. */
const INTENT_TAGS = new Set(NOTE_INTENTS)

/**
 * Theorem `kind` → notebook card kind; independent of the address.
 * @type {Map<string, 'theorem' | 'definition' | 'example' | 'exercise' | 'guide'>}
 */
const THEOREM_CARD_KINDS = new Map([
  ['thm', 'theorem'],
  ['lem', 'theorem'],
  ['cor', 'theorem'],
  ['prop', 'theorem'],
  ['ax', 'theorem'],
  ['def', 'definition'],
  ['ex', 'example'],
  ['exr', 'exercise'],
  // A slide/handout page-group card: free-form 要点 text, not a printed theorem.
  ['point', 'guide'],
])

/** Theorem `kind` → printed label. */
const THEOREM_LABELS = new Map([
  ['thm', '定理'],
  ['lem', '引理'],
  ['cor', '推论'],
  ['prop', '命题'],
  ['ax', '公理'],
  ['def', '定义'],
  ['ex', '例'],
  ['exr', '习题'],
  ['point', '要点'],
])

/** A Markdown fence line: ```` ``` ````, ```` ```json ````, or `~~~`. */
const FENCE = /^(?:```|~~~)(?:json)?$/iu

/** Messages for the envelope half of a line (JSON, not card semantics). */
const PARSE_MESSAGES = {
  'invalid-json': '这一行不是合法 JSON',
  truncated: '最后一行 JSON 不完整（输出可能被截断）',
  'not-object': '每一行必须是一个 JSON 对象',
  'bad-address': '卡片地址必须是非空字符串',
  'bad-blocks': 'blocks 必须是数组',
  'bad-block': 'blocks 的每一项必须是对象',
}

/** Messages for the card-contract half of a line. */
const CARD_MESSAGES = {
  'not-card': '卡片必须是对象',
  'bad-address': '地址不合法',
  'unknown-address': '地址不在本章 sourceIds（未知或跨章）',
  'no-blocks': '卡片至少需要一个块',
  'bad-block': '块必须是对象',
  'bad-block-type': '块类型不在五类之内',
  'qa-not-allowed': 'N2 不产出 qa 块',
  'bad-text': 'text 必须是字符串',
  'bad-fields': 'fields 必须是对象',
  'bad-field': '字段值必须是字符串',
  'empty-block': '块没有任何内容',
}

/**
 * Whether a value is a plain object.
 * @param {unknown} value - candidate.
 * @returns {boolean} true for an object that is not null and not an array.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * A string, or '' for anything else.
 * @param {unknown} value - candidate.
 * @returns {string} the string.
 */
function textOf(value) {
  return typeof value === 'string' ? value : ''
}

/**
 * A trimmed string, or '' for anything else.
 * @param {unknown} value - candidate.
 * @returns {string} the trimmed string.
 */
function trimOf(value) {
  return textOf(value).trim()
}

/**
 * A 1-based page number, or 0 when the value is unusable.
 * @param {unknown} value - candidate.
 * @returns {number} the page.
 */
function pageOf(value) {
  const page = Math.round(Number(value))
  return Number.isFinite(page) && page >= 1 ? page : 0
}

/**
 * A positive timestamp, or 0 when the value is unusable.
 * @param {unknown} value - candidate.
 * @returns {number} the timestamp.
 */
function stampOf(value) {
  const stamp = Number(value)
  return Number.isFinite(stamp) && stamp > 0 ? stamp : 0
}

/**
 * The reader's answers on one `check` block, or null when the shape is unusable.
 *
 * 2026-12-14 (片 E): the quiz a `check` block's text carries is a set of
 * questions, and the answers the reader picked are stored on the block itself
 * as `{ answers, submitted, at }`. `answers` holds zero-based choice indices, so
 * a value outside 0–9 is not an answer this page can prefill and the whole quiz
 * is dropped — never the block, whose text is still the note. The rule is
 * duplicated in `stores/notebook.js` on purpose, exactly like the address and
 * text limits above.
 * @param {unknown} value - the block's incoming `quiz`.
 * @returns {{ answers: number[], submitted: boolean, at: number } | null} the quiz.
 */
function sanitizeQuiz(value) {
  if (!isRecord(value)) return null
  const record = /** @type {{ answers?: unknown, submitted?: unknown, at?: unknown }} */ (value)
  if (!Array.isArray(record.answers)) return null
  if (record.answers.length === 0 || record.answers.length > QUIZ_MAX_ANSWERS) return null
  const answers = []
  for (const raw of record.answers) {
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > QUIZ_MAX_CHOICE) return null
    answers.push(raw)
  }
  if (typeof record.submitted !== 'boolean') return null
  const at = stampOf(record.at)
  if (at === 0) return null
  return { answers, submitted: record.submitted, at }
}

/**
 * The 1-based input line of a card, or 0 when it was built in memory.
 * @param {unknown} value - a card.
 * @returns {number} the line.
 */
function lineOf(value) {
  const card = /** @type {{ line?: unknown }} */ (value)
  const line = Math.trunc(Number(isRecord(value) ? card.line : 0))
  return Number.isFinite(line) && line > 0 ? line : 0
}

/**
 * The records of one source list, dropping non-objects.
 * @param {unknown} value - a source list.
 * @returns {object[]} the records.
 */
function recordsOf(value) {
  return Array.isArray(value) ? value.filter(isRecord) : []
}

/**
 * A positive count from an option, or the module default.
 * @param {unknown} value - caller option.
 * @param {number} fallback - default.
 * @returns {number} the count.
 */
function positiveOf(value, fallback) {
  const count = Math.trunc(Number(value))
  return Number.isFinite(count) && count > 0 ? count : fallback
}

/**
 * The effective limits for one call.
 * @param {object | string | null} [options] - caller options.
 * @returns {{ maxCards: number, maxBlocks: number, maxText: number, maxField: number }} limits.
 */
function limitsOf(options) {
  const value = isRecord(options) ? options : {}
  return {
    maxCards: positiveOf(value.maxCards, NOTE_CARD_LIMIT),
    maxBlocks: positiveOf(value.maxBlocks, NOTE_BLOCK_LIMIT),
    maxText: positiveOf(value.maxText, NOTE_TEXT_LIMIT),
    maxField: positiveOf(value.maxField, NOTE_FIELD_LIMIT),
  }
}

/**
 * The notebook card kind an address implies, as fixed by §2.3.
 *
 * `s-*` is a section (guide), a theorem address carries its own kind
 * (`thm-def-1.2` is a definition), `proof`/`step` are theorem-like, and
 * `fig`/`tbl` stay guide. An address outside those families is null: the
 * caller decides whether that is an error (validation says yes).
 * @param {unknown} address - a P4 address.
 * @returns {'theorem' | 'definition' | 'example' | 'exercise' | 'guide' | null} the kind.
 */
export function cardKindOf(address) {
  if (typeof address !== 'string' || address === '') return null
  if (/^s-.+/u.test(address)) return 'guide'
  if (/^(?:proof|step)-.+/u.test(address)) return 'theorem'
  if (/^(?:fig|tbl)-.+/u.test(address)) return 'guide'
  const match = /^thm-([a-z]+)-/u.exec(address)
  if (match === null) return null
  return THEOREM_CARD_KINDS.get(match[1]) ?? null
}

/**
 * The card kind of one theorem record, falling back to its printed kind when
 * the address is unusual.
 * @param {object} theorem - a source theorem.
 * @returns {string} a notebook card kind.
 */
function theoremCardKind(theorem) {
  const fromAddress = cardKindOf(theorem.id)
  if (fromAddress !== null) return fromAddress
  return THEOREM_CARD_KINDS.get(theorem.kind) ?? 'theorem'
}

/**
 * Drop the OCR star run that can follow a printed number: `5.2**` → `5.2`,
 * `定理 5.2** Picard…` → `定理 5.2 Picard…`. Only two or more `*` attached to
 * a digit are removed, so a single `*` exercise number (`习题 6*`) and a TeX
 * superscript (`$^{*}$6.3.3`, `$A^{**}$`) stay as written.
 * @param {unknown} value - a printed label, number or title.
 * @returns {string} the label without its number-attached star run.
 */
export function stripTitleNumberStars(value) {
  return textOf(value).replace(/(\d)\*{2,}(?![\p{L}\p{N}*])/gu, '$1')
}

/**
 * A theorem's printed label: `定理 2.1 基本定理`, number/title optional.
 * @param {object} theorem - a source theorem.
 * @returns {string} the label.
 */
function theoremLabel(theorem) {
  const kind = THEOREM_LABELS.get(theorem.kind) ?? ''
  const number = stripTitleNumberStars(trimOf(theorem.number))
  const title = stripTitleNumberStars(trimOf(theorem.title))
  const head = [kind, number].filter(part => part !== '').join(' ')
  if (title === '') return head
  return head === '' ? title : `${head} ${title}`
}

/**
 * A section's printed label: `§2.1 环的零因子和单位`.
 * @param {object} section - a source section.
 * @returns {string} the label.
 */
function sectionLabel(section) {
  const number = stripTitleNumberStars(trimOf(section.number))
  const title = stripTitleNumberStars(trimOf(section.title))
  const head = number === '' ? '' : `§${number}`
  if (head === '') return title
  return title === '' ? head : `${head} ${title}`
}

/**
 * A proof's label, naming the theorem it proves when it has one.
 * @param {object | null} theorem - the attached theorem, or null.
 * @returns {string} `证明` or `证明（定理 …）`.
 */
function proofLabel(theorem) {
  if (theorem === null) return '证明'
  const label = theoremLabel(theorem)
  return label === '' ? '证明' : `证明（${label}）`
}

/**
 * A proof step's label: `步骤 2（定理 …）`.
 * @param {object} step - the step record.
 * @param {object | null} theorem - its theorem, or null.
 * @returns {string} the label.
 */
function stepLabel(step, theorem) {
  const n = Math.trunc(Number(step.n))
  const base = Number.isFinite(n) && n > 0 ? `步骤 ${n}` : '步骤'
  if (theorem === null) return base
  const label = theoremLabel(theorem)
  return label === '' ? base : `${base}（${label}）`
}

/**
 * A figure/table label: `图 3 示意图`.
 * @param {object} record - the source record.
 * @param {'图' | '表'} family - printed family.
 * @returns {string} the label.
 */
function figureLabel(record, family) {
  const number = stripTitleNumberStars(trimOf(record.number) || trimOf(record.label))
  const title = stripTitleNumberStars(trimOf(record.title) || trimOf(record.caption))
  const head = number === '' ? family : `${family} ${number}`
  if (title === '') return head
  return head === '' ? title : `${head} ${title}`
}

/**
 * Every address one chapter source offers, with the facts the Host owns:
 * the address family, the notebook kind, the printed title and the page.
 *
 * Building it once is what keeps `toNotebookCards` and the projection from
 * re-deriving labels slightly differently. `byAddress` is the validation set
 * (`sourceIds()` plus the proof/step details) and the map the projection walks
 * to place cards in book order.
 * @param {object | null} source - a `ChapterSource` record (or anything).
 * @returns {{ sections: object[], theorems: object[], proofs: object[],
 *   figures: object[], tables: object[],
 *   byAddress: Map<string, { family: string, kind: string, title: string,
 *     page: number, order: number, record: object, theorem?: object,
 *     proof?: object, step?: object }> }} the index.
 */
export function buildNoteIndex(source) {
  const value = isRecord(source) ? source : {}
  const sections = recordsOf(value.sections)
  const theorems = recordsOf(value.theorems)
  const proofs = recordsOf(value.proofs)
  const figures = recordsOf(value.figures)
  const tables = recordsOf(value.tables)
  const byAddress = new Map()
  const add = (address, entry) => {
    if (typeof address !== 'string' || address === '' || byAddress.has(address)) return
    byAddress.set(address, entry)
  }

  const theoremById = new Map()
  for (const theorem of theorems) {
    if (typeof theorem.id === 'string' && theorem.id !== '') theoremById.set(theorem.id, theorem)
  }

  sections.forEach((section, order) => {
    add(section.id, {
      family: 'section',
      kind: 'guide',
      title: sectionLabel(section),
      page: pageOf(section.page),
      order,
      record: section,
    })
  })

  theorems.forEach((theorem, order) => {
    add(theorem.id, {
      family: 'theorem',
      kind: theoremCardKind(theorem),
      title: theoremLabel(theorem),
      page: pageOf(theorem.page),
      order,
      record: theorem,
    })
  })

  proofs.forEach((proof, order) => {
    const theorem = typeof proof.theoremId === 'string'
      ? theoremById.get(proof.theoremId) ?? null
      : null
    const steps = recordsOf(proof.steps)
    const first = steps.length > 0 ? steps[0] : null
    add(proof.id, {
      family: 'proof',
      kind: 'theorem',
      title: proofLabel(theorem),
      page: theorem === null ? pageOf(first?.page) : (pageOf(theorem.page) || pageOf(first?.page)),
      order,
      record: proof,
      theorem,
    })
    for (const step of steps) {
      add(stepId(proof, step.n), {
        family: 'step',
        kind: 'theorem',
        title: stepLabel(step, theorem),
        page: pageOf(step.page) || (theorem === null ? 0 : pageOf(theorem.page)),
        order,
        record: step,
        proof,
        theorem,
      })
    }
  })

  figures.forEach((figure, order) => {
    add(figure.id, {
      family: 'figure',
      kind: 'guide',
      title: figureLabel(figure, '图'),
      page: pageOf(figure.page),
      order,
      record: figure,
    })
  })

  tables.forEach((table, order) => {
    add(table.id, {
      family: 'table',
      kind: 'guide',
      title: figureLabel(table, '表'),
      page: pageOf(table.page),
      order,
      record: table,
    })
  })

  return { sections, theorems, proofs, figures, tables, byAddress }
}

/** The theorem kinds a bare `thm-<number>` address may have left out. */
const THEOREM_KIND_KEYS = [...THEOREM_CARD_KINDS.keys()]

/**
 * Whether one address is a known source id.
 * @param {Set<string> | Map<string, unknown> | string[] | null | undefined} sourceIds - the known addresses.
 * @param {string} address - the address.
 * @returns {boolean} true when the collection has it.
 */
function hasSourceId(sourceIds, address) {
  if (sourceIds === null || sourceIds === undefined) return false
  // Arrays have no `has`; the runtime check below decides which of the three
  // collection shapes the caller handed in, so the cast is for tsc only.
  const lookup = /** @type {Set<string> | Map<string, unknown>} */ (sourceIds)
  if (typeof lookup.has === 'function') return lookup.has(address) === true
  if (Array.isArray(sourceIds)) return sourceIds.includes(address)
  return false
}

/**
 * The canonical spellings one abridged address may mean.
 *
 * A proof/step address is `<family>-<theoremId>` and the theorem id already
 * starts with its own kind (`thm-thm-2.3.2`); the model sometimes copies only
 * one `thm-` (`proof-thm-2.3.2`). Repairing that means adding the missing
 * `thm-` after `proof-`/`step-`. A bare `thm-<number>` has lost the kind
 * segment itself, so every known kind is a candidate and the caller accepts
 * only a unique hit.
 * @param {string} address - a syntactically valid address that is not in the source.
 * @returns {string[]} candidate canonical addresses, never the input.
 */
function addressAliases(address) {
  const candidates = []
  const proof = /^proof-(.+)$/u.exec(address)
  if (proof !== null) candidates.push(`proof-thm-${proof[1]}`)
  const step = /^step-(.+)$/u.exec(address)
  if (step !== null) candidates.push(`step-thm-${step[1]}`)
  const theorem = /^thm-(\d+(?:\.\d+)*)$/u.exec(address)
  if (theorem !== null) {
    for (const kind of THEOREM_KIND_KEYS) candidates.push(`thm-${kind}-${theorem[1]}`)
  }
  return [...new Set(candidates)].filter(item => item !== address)
}

/**
 * Resolve one model-written address to the chapter's canonical spelling.
 *
 * The source's address list is the only truth. An address already in it is
 * returned untouched; otherwise one of the known abridged spellings is accepted
 * only when exactly one candidate exists. Two candidates (a theorem and a lemma
 * sharing one number) are a guess and return null, as does an address no
 * candidate explains. Nothing is fuzzy-matched.
 * @param {unknown} address - the model's address.
 * @param {Set<string> | Map<string, unknown> | string[] | null} sourceIds - the known addresses, e.g. `buildNoteIndex(source).byAddress`.
 * @returns {string | null} the canonical address, or null when it cannot be resolved uniquely.
 */
export function resolveAddress(address, sourceIds) {
  const value = trimOf(address)
  if (value === '') return null
  if (hasSourceId(sourceIds, value)) return value
  const hits = addressAliases(value).filter(candidate => hasSourceId(sourceIds, candidate))
  return hits.length === 1 ? hits[0] : null
}

/**
 * The Host-owned title of one address, capped to N0's 200 characters.
 * @param {object | null} source - a `ChapterSource` record.
 * @param {string} address - a P4 address.
 * @returns {string} the title, or '' when the address is not in the source.
 */
export function noteCardTitle(source, address) {
  const entry = buildNoteIndex(source).byAddress.get(address)
  return entry === undefined ? '' : entry.title.slice(0, NOTE_TITLE_LIMIT)
}

/**
 * Whether a line is a Markdown fence and therefore not card data.
 * @param {string} line - one trimmed line.
 * @returns {boolean} true for a fence.
 */
function isFence(line) {
  return FENCE.test(line)
}

/**
 * Whether unparsed text looks like a JSON value cut in half.
 * @param {string} line - one trimmed line.
 * @returns {boolean} true when the line opens an object or array.
 */
function isIncomplete(line) {
  return line.startsWith('{') || line.startsWith('[')
}

/**
 * A line with every closing brace/bracket that has no opener removed.
 *
 * A model that closes a block twice (`{"type":"…","text":"…"}}`, as if the
 * block had a nested `fields` object) writes otherwise complete cards that
 * JSON rejects; one such line used to reject the whole answer. Only closers
 * with no matching opener are dropped, so a line that is cut short (an
 * unterminated string, a missing closer) is returned unchanged and still
 * takes the truncated/invalid-json path.
 * @param {string} line - one trimmed, non-JSON line.
 * @returns {string} the repaired line, or '' when nothing was unmatched.
 */
function dropUnmatchedClosers(line) {
  const stack = []
  let out = ''
  let changed = false
  let inString = false
  let escaped = false
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index]
    if (inString) {
      out += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
      continue
    }
    if (ch === '{' || ch === '[') {
      stack.push(ch)
      out += ch
      continue
    }
    if (ch === '}' || ch === ']') {
      const top = stack[stack.length - 1]
      if ((ch === '}' && top === '{') || (ch === ']' && top === '[')) {
        stack.pop()
        out += ch
      } else {
        changed = true
      }
      continue
    }
    out += ch
  }
  return changed ? out : ''
}

/**
 * The index of the last unescaped quote at or before a parser error position.
 * @param {string} text - the line being repaired.
 * @param {number} position - the error offset `JSON.parse` reported.
 * @returns {number} the index, or -1 when none is left.
 */
function strayQuoteAt(text, position) {
  const limit = Math.min(Number.isFinite(position) && position >= 0 ? position : text.length, text.length)
  for (let index = limit; index >= 0; index -= 1) {
    if (text[index] !== '"') continue
    let slashes = 0
    for (let back = index - 1; back >= 0 && text[back] === '\\'; back -= 1) slashes += 1
    if (slashes % 2 === 0) return index
  }
  return -1
}

/**
 * Escape the double quotes a model used as prose quotation marks.
 *
 * 2026-12-13 (袁荣 c05 §5.4/§5.5 run): three of 123 lines wrote `解只是"消失"而非…`
 * inside a JSON string, so the parser closed the string at the first `"` and the
 * whole batch — 120 good cards — was rejected. The repair is iterative and
 * self-checking: take the offset `JSON.parse` complains about, escape the last
 * unescaped quote at or before it, parse again, and keep the result only when it
 * parses. A line that is genuinely broken (a missing closer, a cut tail) has no
 * quote to escape and is returned as '' — it keeps the error it had.
 * @param {string} line - one trimmed, non-JSON line.
 * @returns {string} the repaired line, or '' when no repair parses.
 */
function escapeStrayQuotes(line) {
  let attempt = line
  for (let guard = 0; guard < 40; guard += 1) {
    let message = ''
    try {
      JSON.parse(attempt)
      return attempt
    } catch (error) {
      message = String(error !== null && typeof error === 'object' && error.message !== undefined ? error.message : error)
    }
    const found = /position (\d+)/u.exec(message)
    if (found === null) return ''
    const index = strayQuoteAt(attempt, Number(found[1]))
    if (index < 0) return ''
    attempt = `${attempt.slice(0, index)}\\"${attempt.slice(index + 1)}`
  }
  return ''
}

/**
 * The envelope of one JSONL line: exactly `{ address, blocks }`.
 * @param {unknown} value - parsed JSON.
 * @returns {{ address?: string, blocks?: object[], code?: string }} the envelope.
 */
function readEnvelope(value) {
  if (!isRecord(value)) return { code: 'not-object' }
  const record = /** @type {Record<string, unknown>} */ (value)
  const address = trimOf(record.address)
  if (address === '') return { code: 'bad-address' }
  if (!Array.isArray(record.blocks)) return { code: 'bad-blocks' }
  for (const block of record.blocks) {
    if (!isRecord(block)) return { code: 'bad-block' }
  }
  return { address, blocks: record.blocks.map(block => ({ ...block })) }
}

/**
 * Parse the model's JSONL into cards, per-line records, and errors.
 *
 * Blank lines and Markdown fences (```` ```json ````, ```` ``` ````) are
 * ignored wherever they appear. A line that is not a JSON object is an error
 * with its input line number. An unparseable **last** data line that opens an
 * object/array is reported twice on purpose: the line record carries
 * `truncated: true` and the result's `truncated` flag is true, so a caller that
 * only looks at `errors` cannot silently drop the tail of a cut-off answer.
 * A line rejected only for unmatched closing braces is repaired and its record
 * carries `repaired: true` (see {@link dropUnmatchedClosers}).
 * @param {unknown} text - the model's raw output.
 * @returns {{ lines: object[], cards: object[], errors: object[], truncated: boolean }} the parse.
 */
export function parseNoteJsonl(text) {
  const body = String(text ?? '').replace(/^\uFEFF/u, '')
  const rawLines = body.split(/\r?\n/u)
  let lastData = -1
  for (let index = 0; index < rawLines.length; index += 1) {
    const trimmed = rawLines[index].trim()
    if (trimmed !== '' && !isFence(trimmed)) lastData = index
  }

  const lines = []
  const cards = []
  const errors = []
  let truncated = false

  for (let index = 0; index < rawLines.length; index += 1) {
    const raw = rawLines[index]
    const trimmed = raw.trim()
    if (trimmed === '' || isFence(trimmed)) continue
    const line = index + 1
    let parsed
    let repaired = false
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      // One surplus closer (a block closed twice) is repaired; the line is
      // otherwise complete, so it is read as the card the model meant to write.
      const candidate = dropUnmatchedClosers(trimmed)
      let recovered
      try {
        recovered = candidate === '' ? undefined : JSON.parse(candidate)
      } catch {
        recovered = undefined
      }
      // Prose quotation marks typed as bare `"` inside a string value: the same
      // kind of "the model wrote a card, the envelope is just damaged" case.
      if (recovered === undefined) {
        const quoted = escapeStrayQuotes(trimmed)
        try {
          recovered = quoted === '' ? undefined : JSON.parse(quoted)
        } catch {
          recovered = undefined
        }
      }
      if (recovered === undefined) {
        if (index === lastData && isIncomplete(trimmed)) {
          truncated = true
          lines.push({ n: line, raw, ok: false, truncated: true })
          errors.push({ line, code: 'truncated', message: PARSE_MESSAGES.truncated })
        } else {
          lines.push({ n: line, raw, ok: false })
          errors.push({ line, code: 'invalid-json', message: PARSE_MESSAGES['invalid-json'] })
        }
        continue
      }
      parsed = recovered
      repaired = true
    }
    const envelope = readEnvelope(parsed)
    if (envelope.code !== undefined) {
      lines.push({ n: line, raw, ok: false })
      errors.push({ line, code: envelope.code, message: PARSE_MESSAGES[envelope.code] })
      continue
    }
    lines.push({
      n: line,
      raw,
      ok: true,
      address: envelope.address,
      blocks: envelope.blocks,
      ...(repaired ? { repaired: true } : {}),
    })
    cards.push({ address: envelope.address, blocks: envelope.blocks, line })
  }

  return { lines, cards, errors, truncated }
}

/**
 * Read one block against the N2 contract.
 *
 * Only `type`, `intent`, `text` and `fields` survive, plus — for an `exercise`
 * block only — the product `link` it opens and the `title` that names it
 * (2026-12-13: 「加载习题」 writes exactly those two fields). `id`, `source` and
 * `createdAt` are the Host's to fill and are discarded even when the model
 * sends them, and a title on any other block type is still dropped. Unknown
 * field keys and an intent tag outside
 * {@link NOTE_INTENTS} are dropped (not errors) and empty values are dropped,
 * and the named fields are read from the block's top level too when they are
 * not under `fields`. Anything else that is malformed, over the limits, a `qa`
 * block, or carries no content at all is an error.
 *
 * A `check` block may also carry `quiz`, the answers the reader submitted
 * (2026-12-14, 片 E). The field is additive: it is kept on a check block when
 * its shape holds, dropped on every other type, and a malformed quiz costs the
 * quiz only — never the block. It is not content: a quiz without text is still
 * an empty block.
 * @param {unknown} value - one incoming block.
 * @param {{ maxText: number, maxField: number }} limits - effective limits.
 * @param {{ allowQa?: boolean }} [options] - N3's notebook route accepts qa
 *   blocks (`allowQa: true`); its qa fields are narrowed to
 *   {@link QA_FIELD_KEYS}.
 * @returns {{ block?: object, code?: string }} the block or the error code.
 */
/**
 * Models occasionally wrap the content in its JSON field name (`text：…`, or
 * bold `**text：** …`) even though the field was already nested under `text`.
 * That is transport decoration, never part of the book quote; strip it for new
 * and already-saved guide cards alike.
 * @param {unknown} value - raw block text.
 * @returns {string} the text without a leading `text:` label.
 */
export function stripGuideTextLabel(value) {
  if (typeof value !== 'string') return ''
  let text = value
  let previous = ''
  while (text !== previous) {
    previous = text
    text = text.replace(/^\s*(?:\*\*|__)?\s*text\s*(?:\*\*|__)?\s*[:：]\s*(?:\*\*|__)?\s*/iu, '')
  }
  return text
}

/**
 * Comparison form for a definition quote: whitespace, Markdown emphasis and
 * full-width punctuation are presentation, not missing source text. Formulas
 * stay untouched; only their spacing and emphasis around them are ignored.
 * @param {unknown} value - candidate text.
 * @returns {string} the comparison form.
 */
function definitionCoverageText(value) {
  return stripGuideTextLabel(typeof value === 'string' ? value : '')
    .replace(/\uFEFF/gu, '')
    .replace(/\*\*|__/gu, '')
    .replace(/[\uFF01-\uFF5E]/gu, char => String.fromCharCode(char.charCodeAt(0) - 0xFEE0))
    .replace(/。/gu, '.')
    .replace(/、/gu, ',')
    .replace(/\s+/gu, '')
}

/**
 * The statement the Host owns for one definition address, or '' for every
 * other source entry. The card's model-written text is never authoritative.
 * @param {unknown} entry - one `buildNoteIndex(...).byAddress` entry.
 * @returns {string} the authoritative statement.
 */
function authoritativeDefinitionStatement(entry) {
  if (!isRecord(entry) || entry.family !== 'theorem' || entry.kind !== 'definition') return ''
  const record = isRecord(entry.record) ? entry.record : null
  return record !== null && typeof record.statement === 'string' ? record.statement.trim() : ''
}

/**
 * Complete one definition guide-card body from the Host's source statement.
 *
 * Only guide cards that already quote a body (`text` is a non-empty string)
 * are checked. If that text covers the whole source statement, the model's
 * formatting (bold terms, line breaks, punctuation) is kept. If any part is
 * missing or changed, the body is replaced with the authoritative statement;
 * fields, intent and every other block property stay as they are. Legacy cards
 * that only carry named fields are left untouched, as are non-definition
 * addresses and definitions without a statement.
 * @param {object} block - one stored/validated block.
 * @param {unknown} entry - the address's source index entry.
 * @returns {object} the original block, or a repaired copy.
 */
export function repairDefinitionGuideBlock(block, entry) {
  if (!isRecord(block) || block.type !== 'guide-card'
    || typeof block.text !== 'string' || block.text.trim() === '') return block
  const statement = authoritativeDefinitionStatement(entry)
  if (statement === '') return block
  const wanted = definitionCoverageText(statement)
  if (wanted === '' || definitionCoverageText(block.text).includes(wanted)) return block
  return { ...block, text: statement }
}

/**
 * A read-only copy of one definition card with its guide-card body completed
 * from the source. Every other card is returned unchanged (same reference);
 * the input card and its blocks are never mutated.
 * @param {object} card - one stored/draft card.
 * @param {unknown} entry - the card address's source index entry.
 * @returns {object} the original card, or a shallow copy with repaired blocks.
 */
export function repairDefinitionGuideCard(card, entry) {
  if (!isRecord(card) || !Array.isArray(card.blocks)) return card
  const statement = authoritativeDefinitionStatement(entry)
  if (statement === '') return card
  let changed = false
  const blocks = card.blocks.map(block => {
    const next = repairDefinitionGuideBlock(block, entry)
    if (next !== block) changed = true
    return next
  })
  return changed ? { ...card, blocks } : card
}

function readBlock(value, limits, options = {}) {
  if (!isRecord(value)) return { code: 'bad-block' }
  const record = /** @type {Record<string, unknown>} */ (value)
  const allowQa = isRecord(options) && options.allowQa === true
  const type = textOf(record.type)
  if (!BLOCK_TYPES.has(type)) return { code: 'bad-block-type' }
  if (type === 'qa' && allowQa !== true) return { code: 'qa-not-allowed' }

  const block = { type }
  // The intent tag only classifies the note; a value outside the agreed list is
  // dropped with the unknown keys, so a model guessing at a tag never costs the
  // whole card.
  const intent = trimOf(record.intent)
  if (INTENT_TAGS.has(intent)) block.intent = intent
  if (record.text !== undefined) {
    if (typeof record.text !== 'string') return { code: 'bad-text' }
    if (record.text.length > limits.maxText) return { code: 'text-too-long' }
    if (record.text.trim() !== '') {
      block.text = type === 'guide-card' || type === 'guide-derivation'
        ? stripGuideTextLabel(record.text) : record.text
    }
  }
  // The client's 「加载习题」 writes an `exercise` block that carries only the
  // product it opens (`{ type, title, link }`, no text). The notebook store has
  // always kept both fields, but this validator used to drop them and then
  // refuse the block as empty, so the link never reached the page
  // (2026-12-13). Only an exercise block can own them, and only a bare stem is
  // accepted; anything else is dropped like an unknown key, never an error.
  if (type === 'exercise' || type === 'figure') {
    const title = trimOf(record.title)
    if (title !== '') block.title = title.slice(0, NOTE_TITLE_LIMIT)
    const link = trimOf(record.link)
    if (BLOCK_LINK.test(link)) block.link = link
  }

  const keys = type === 'qa' ? QA_FIELD_KEYS : NOTE_FIELD_KEYS
  const fields = {}
  /**
   * Read the named fields of one object into `fields`, returning an error code.
   * @param {Record<string, unknown>} incoming - the object to read.
   * @param {boolean} keepExisting - true to leave an already-read key alone.
   * @returns {string} '' or the error code.
   */
  const readFields = (incoming, keepExisting) => {
    for (const key of keys) {
      if (keepExisting && key in fields) continue
      if (!(key in incoming)) continue
      const field = incoming[key]
      if (typeof field !== 'string') return 'bad-field'
      if (field.length > limits.maxField) return 'field-too-long'
      if (field.trim() !== '') fields[key] = field
    }
    return ''
  }
  if (record.fields !== undefined) {
    if (!isRecord(record.fields)) return { code: 'bad-fields' }
    const code = readFields(/** @type {Record<string, unknown>} */ (record.fields), false)
    if (code !== '') return { code }
  }
  // A model sometimes writes the named fields at the block's top level instead
  // of nesting them under `fields` (`{"type":"guide-card","condition":"…"}`).
  // Those keys mean nothing else on a block, so they are read as fields; an
  // explicit `fields` entry wins over a top-level duplicate. Without this the
  // block had no content at all and the whole batch died on `empty-block`.
  const topLevel = readFields(record, true)
  if (topLevel !== '') return { code: topLevel }
  if (Object.keys(fields).length > 0) block.fields = fields

  let hasText = typeof block.text === 'string' && block.text.trim() !== ''
  // A guide card's `name` is its short label for the 条目, not body: a card that
  // wrote only a name has nothing the note page can print, so it is as empty as
  // one with no content at all (2026-12-13). Any other field, or a text, is
  // still content — and a `qa` block's fields are unaffected.
  const hasBody = (block.fields !== undefined
    && (type !== 'guide-card' || Object.keys(block.fields).some(key => key !== 'name')))
    // A block that exists only to open a product is content: the note page
    // draws it as the link card that opens that page (2026-12-13).
    || block.link !== undefined
  // 2026-12-13 (袁荣 c05 §5.4/§5.5 run): 14 of 123 cards wrote their fields with
  // the names the *prompt* uses in Chinese (`设置`/`解法`/`结论`) instead of the
  // contract's keys, so every unknown key was dropped and the block came out
  // empty — and one empty block rejects the whole batch. When that happens the
  // dropped values are folded into `text` (the block's body), which the note page
  // prints as-is. A block that had content of its own is untouched.
  // Only the guide family is salvaged: a `qa` block's five fields are a closed
  // vocabulary the absorb turn owns, and a qa block that carried none of them is
  // still a bad card (its route pins that 400).
  if (!hasText && !hasBody && type !== 'qa') {
    const salvaged = salvageFields(record.fields, limits.maxText, keys)
    if (salvaged !== '') {
      block.text = salvaged
      hasText = true
    }
  }
  if (!hasText && !hasBody) return { code: 'empty-block' }
  // The reader's own answers live on the block, not in the model's envelope:
  // only a check block can own them, and a bad quiz is dropped instead of
  // failing a card the reader already has (2026-12-14, 片 E).
  if (type === 'check') {
    const quiz = sanitizeQuiz(record.quiz)
    if (quiz !== null) block.quiz = quiz
  }
  return { block }
}

/**
 * The message for one block/limit error code, using the effective limits.
 * @param {string} code - error code.
 * @param {{ maxText: number, maxField: number, maxCards: number, maxBlocks: number }} limits - limits.
 * @returns {string} the message.
 */
function blockMessage(code, limits) {
  if (code === 'text-too-long') return `text 超过 ${limits.maxText} 字`
  if (code === 'field-too-long') return `字段超过 ${limits.maxField} 字`
  return CARD_MESSAGES[code] ?? code
}

/**
 * Fold field names the contract does not have into one block body.
 *
 * A model that reads `flex 用 fields 写设置与结论` in the prompt sometimes writes
 * `{"fields":{"设置":…,"解法":…,"结论":…}}`. Those keys are dropped (they are the
 * Host's, not the model's), and dropping the last one used to leave an empty
 * block that rejected the whole batch. Keeping the readable values as a labelled
 * body loses nothing and invents nothing: the note page prints them as text.
 * Values are capped by the block's own `text` limit, and a field that is not a
 * non-empty string is skipped exactly as it was before.
 * @param {unknown} fields - the block's incoming `fields` object.
 * @param {number} maxText - the effective block text limit.
 * @param {readonly string[]} known - the field names this block type may carry.
 *   A known name is never folded: `name` is a label, not body, and a card that
 *   wrote only a label is still empty (T-71).
 * @returns {string} the folded body, '' when there is nothing to keep.
 */
function salvageFields(fields, maxText, known) {
  if (!isRecord(fields)) return ''
  const carried = new Set(known)
  const parts = []
  let length = 0
  for (const [key, value] of Object.entries(/** @type {Record<string, unknown>} */ (fields))) {
    if (carried.has(key)) continue
    if (typeof value !== 'string' || value.trim() === '') continue
    const label = key.trim()
    if (label === '') continue
    const line = `**${label}**：${value.trim()}`
    if (length + line.length > maxText) break
    parts.push(line)
    length += line.length + 2
  }
  return parts.join('\n\n')
}

/**
 * Whether one incoming block should join a card's blocks under §2.3.
 * @param {object[]} blocks - blocks already on the card.
 * @param {object} block - the new, already validated block.
 * @returns {boolean} true when the block is appended.
 */
function shouldMerge(blocks, block) {
  if (block.type === 'guide-card' || block.type === 'guide-derivation') {
    return !blocks.some(item => item.type === block.type)
  }
  if (block.type === 'guide-gap') {
    const text = textOf(block.text)
    return !blocks.some(item => item.type === 'guide-gap' && textOf(item.text) === text)
  }
  return true
}

/**
 * Validate and merge one run's cards against one chapter's source.
 *
 * The batch is atomic: a single error returns `{ ok: false, cards: [] }`, so a
 * caller that forgets to look at `ok` still cannot write half a notebook.
 * Errors carry `{ line, code, message }`; `line` is 0 for cards built in
 * memory without one, and the account-limit errors point at the line that
 * crossed the limit.
 *
 * With `tolerateUnknown` (N2's generation task) an address is first repaired
 * through {@link resolveAddress}; a card that stays unknown is skipped and
 * reported in `warnings` (`{ line, address, code: 'unknown-address' }`) while
 * the rest of the batch is validated normally. A batch whose cards are all
 * unknown still fails, and every non-address error (a bad block, an over-long
 * field, a cap) still rejects the whole run. The option is off by default, so
 * N0's preview and N3's patch keep their strict verdict.
 * @param {object[]} cards - cards parsed from JSONL (or built in memory).
 * @param {object | null} source - the chapter's `ChapterSource`.
 * @param {{ maxCards?: number, maxBlocks?: number, maxText?: number,
 *   maxField?: number, tolerateUnknown?: boolean }} [options] - optional lowered limits and address tolerance.
 * @returns {{ ok: boolean, cards: object[], errors: object[], warnings?: object[] }} the verdict.
 */
export function validateNoteCards(cards, source, options = {}) {
  const settings = isRecord(options) ? options : {}
  const index = buildNoteIndex(source)
  const limits = limitsOf(options)
  const tolerateUnknown = settings.tolerateUnknown === true
  const sourceIds = tolerateUnknown ? new Set(index.byAddress.keys()) : null
  const errors = []
  const warnings = []
  const merged = new Map()
  let overflowLine = 0

  for (const raw of Array.isArray(cards) ? cards : []) {
    const line = lineOf(raw)
    if (!isRecord(raw)) {
      errors.push({ line, code: 'not-card', message: CARD_MESSAGES['not-card'] })
      continue
    }
    const writtenAddress = trimOf(raw.address)
    if (!ADDRESS.test(writtenAddress)) {
      errors.push({ line, code: 'bad-address', message: CARD_MESSAGES['bad-address'] })
      continue
    }
    let address = writtenAddress
    if (!index.byAddress.has(address)) {
      if (!tolerateUnknown) {
        errors.push({ line, code: 'unknown-address', message: CARD_MESSAGES['unknown-address'] })
        continue
      }
      const resolved = resolveAddress(address, sourceIds)
      if (resolved === null) {
        warnings.push({ line, address, code: 'unknown-address' })
        continue
      }
      address = resolved
    }
    if (!Array.isArray(raw.blocks) || raw.blocks.length === 0) {
      errors.push({ line, code: 'no-blocks', message: CARD_MESSAGES['no-blocks'] })
      continue
    }

    const blocks = []
    let refused = false
    for (const candidate of raw.blocks) {
      const result = readBlock(candidate, limits)
      if (result.block === undefined) {
        errors.push({ line, code: result.code, message: blockMessage(result.code ?? 'bad-block', limits) })
        refused = true
        continue
      }
      blocks.push(repairDefinitionGuideBlock(result.block, index.byAddress.get(address)))
    }
    if (refused) continue

    let entry = merged.get(address)
    if (entry === undefined) {
      entry = { address, blocks: [], line }
      merged.set(address, entry)
      if (merged.size > limits.maxCards && overflowLine === 0) overflowLine = line
    }
    for (const block of blocks) {
      if (shouldMerge(entry.blocks, block)) entry.blocks.push(block)
    }
  }

  if (merged.size > limits.maxCards) {
    errors.push({
      line: overflowLine,
      code: 'too-many-cards',
      message: `单任务卡片超过 ${limits.maxCards} 张`,
    })
  }
  for (const entry of merged.values()) {
    if (entry.blocks.length <= limits.maxBlocks) continue
    errors.push({
      line: entry.line,
      code: 'too-many-blocks',
      message: `单卡块数超过 ${limits.maxBlocks}`,
    })
  }

  if (errors.length > 0) {
    return tolerateUnknown
      ? { ok: false, cards: [], errors, warnings }
      : { ok: false, cards: [], errors }
  }
  // Only unknown cards arrived: the batch as a whole is still a failure, so a
  // caller that ignores `warnings` cannot mistake it for an empty success.
  if (merged.size === 0 && warnings.length > 0) {
    return {
      ok: false,
      cards: [],
      errors: warnings.map(item => ({
        line: item.line,
        code: item.code,
        message: CARD_MESSAGES[item.code],
      })),
      warnings,
    }
  }
  if (tolerateUnknown) return { ok: true, cards: [...merged.values()], errors: [], warnings }
  return { ok: true, cards: [...merged.values()], errors: [] }
}

/**
 * Validate one card/block patch for N3's notebook route.
 *
 * N2's `validateNoteCards` rejects `qa` by design (the generator must not write
 * Q&A blocks). The notebook route is the one that does, so it needs the same
 * address and block checks with qa allowed and a narrowed qa field list. The
 * address must be in the chapter's `ChapterSource` **or** already on a card of
 * the notebook: a qa card for a figure/proof step is as legitimate as one for a
 * section, while a typo or a cross-chapter address is still refused.
 *
 * @param {{ address?: unknown, block?: unknown, blocks?: unknown }} input - the
 *   patch; `block` (one) or `blocks` (a list) is accepted.
 * @param {object | null} source - the chapter's `ChapterSource`.
 * @param {{ knownAddresses?: string[], maxCards?: number, maxBlocks?: number,
 *   maxText?: number, maxField?: number }} [options] - addresses already on
 *   cards and optional lowered limits.
 * @returns {{ ok: true, address: string, blocks: object[] } |
 *   { ok: false, errors: object[] }} the patch or every contract error.
 */
export function validateNotePatch(input, source, options = {}) {
  const value = isRecord(input) ? input : {}
  const settings = isRecord(options) ? options : {}
  const limits = limitsOf(settings)
  const index = buildNoteIndex(source)
  const known = new Set(
    (Array.isArray(settings.knownAddresses) ? settings.knownAddresses : [])
      .filter(item => typeof item === 'string' && item !== ''),
  )
  const errors = []
  const address = trimOf(value.address)
  if (!ADDRESS.test(address)) {
    errors.push({ line: 0, code: 'bad-address', message: CARD_MESSAGES['bad-address'] })
  } else if (!index.byAddress.has(address) && !known.has(address)) {
    errors.push({ line: 0, code: 'unknown-address', message: CARD_MESSAGES['unknown-address'] })
  }

  let candidates = null
  if (Array.isArray(value.blocks)) candidates = value.blocks
  else if (isRecord(value.block)) candidates = [value.block]
  else errors.push({ line: 0, code: 'bad-blocks', message: PARSE_MESSAGES['bad-blocks'] })
  if (candidates !== null && candidates.length === 0) {
    errors.push({ line: 0, code: 'no-blocks', message: CARD_MESSAGES['no-blocks'] })
  }

  const blocks = []
  for (const candidate of candidates ?? []) {
    const result = readBlock(candidate, limits, { allowQa: true })
    if (result.block === undefined) {
      errors.push({ line: 0, code: result.code, message: blockMessage(result.code ?? 'bad-block', limits) })
      continue
    }
    blocks.push(result.block)
  }
  if (blocks.length > limits.maxBlocks) {
    errors.push({
      line: 0,
      code: 'too-many-blocks',
      message: `单卡块数超过 ${limits.maxBlocks}`,
    })
  }
  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, address, blocks }
}

/**
 * The provenance object one block should carry, or null when the caller gave
 * nothing usable. A session id belongs on every block; an artifact path is the
 * exercise HTML's and is only attached to an `exercise` block.
 * @param {string} type - block type.
 * @param {{ sessionId?: string, artifact?: string }} provenance - sanitized values.
 * @returns {{ sessionId?: string, artifact?: string } | null} the source.
 */
function sourceFor(type, provenance) {
  const source = {}
  if (provenance.sessionId !== '') source.sessionId = provenance.sessionId
  if (type === 'exercise' && provenance.artifact !== '') source.artifact = provenance.artifact
  return Object.keys(source).length === 0 ? null : source
}

/**
 * The provenance values a caller supplied, dropping anything unusable.
 * @param {object} options - `toNotebookCards` options.
 * @returns {{ sessionId: string, artifact: string }} sanitized provenance.
 */
function provenanceOf(options) {
  const nested = isRecord(options.source) ? options.source : {}
  const sessionId = trimOf(options.sessionId ?? nested.sessionId)
  const artifact = trimOf(options.artifact ?? nested.artifact)
  return {
    sessionId: SESSION_ID.test(sessionId) ? sessionId : '',
    artifact: artifact === '' ? '' : artifact.slice(0, NOTE_ARTIFACT_LIMIT),
  }
}

/**
 * Turn validated cards into `upsertCard` inputs, with every Host-owned field
 * filled from the chapter source.
 *
 * The model's `id`, `kind`, `title`, `page`, `createdAt` and `source` are never
 * copied: a card is `{ id: 'card-<address>', address, kind, title?, page?,
 * blocks }`, its title/page come from the source, and each block gets the
 * caller's `createdAt` and `source` when supplied. No clock is read and
 * nothing is written; a card whose address is unknown or whose blocks all
 * fail the contract is skipped defensively (validation should already have
 * rejected it).
 * @param {object[]} cards - validated cards (or anything card-shaped).
 * @param {object | null} source - the chapter's `ChapterSource`.
 * @param {{ createdAt?: number, now?: number, sessionId?: string,
 *   artifact?: string, source?: { sessionId?: string, artifact?: string },
 *   maxCards?: number, maxBlocks?: number, maxText?: number,
 *   maxField?: number }} [options] - Host facts.
 * @returns {object[]} inputs for `upsertCard`.
 */
export function toNotebookCards(cards, source, options = {}) {
  const index = buildNoteIndex(source)
  const settings = isRecord(options) ? options : {}
  const limits = limitsOf(settings)
  const provenance = provenanceOf(settings)
  const createdAt = stampOf(settings.createdAt) || stampOf(settings.now)
  const collected = new Map()

  for (const raw of Array.isArray(cards) ? cards : []) {
    if (!isRecord(raw)) continue
    const address = trimOf(raw.address)
    if (!ADDRESS.test(address) || !index.byAddress.has(address)) continue
    let entry = collected.get(address)
    if (entry === undefined) {
      entry = { address, blocks: [] }
      collected.set(address, entry)
    }
    for (const candidate of Array.isArray(raw.blocks) ? raw.blocks : []) {
      if (entry.blocks.length >= limits.maxBlocks) break
      const result = readBlock(candidate, limits)
      if (result.block === undefined) continue
      const block = repairDefinitionGuideBlock(result.block, index.byAddress.get(address))
      if (shouldMerge(entry.blocks, block)) entry.blocks.push(block)
    }
  }

  const output = []
  for (const entry of collected.values()) {
    if (entry.blocks.length === 0) continue
    const meta = index.byAddress.get(entry.address)
    if (meta === undefined) continue
    const card = { id: `card-${entry.address}`, address: entry.address, kind: meta.kind }
    const title = trimOf(meta.title).slice(0, NOTE_TITLE_LIMIT)
    if (title !== '') card.title = title
    if (meta.page > 0) card.page = meta.page
    card.blocks = entry.blocks.map(block => {
      const result = { type: block.type }
      if (block.intent !== undefined) result.intent = block.intent
      if (block.text !== undefined) result.text = block.text
      if (block.fields !== undefined) result.fields = { ...block.fields }
      const blockSource = sourceFor(block.type, provenance)
      if (blockSource !== null) result.source = blockSource
      if (createdAt > 0) result.createdAt = createdAt
      return result
    })
    output.push(card)
  }
  return output
}

/**
 * Counts for a task log or a test: cards, blocks, and the block-type mix.
 * @param {unknown} cards - any card list.
 * @returns {{ cards: number, blocks: number, byType: Record<string, number> }} the counts.
 */
export function noteCardStats(cards) {
  const stats = { cards: 0, blocks: 0, byType: {} }
  for (const card of Array.isArray(cards) ? cards : []) {
    if (!isRecord(card)) continue
    stats.cards += 1
    for (const block of Array.isArray(card.blocks) ? card.blocks : []) {
      if (!isRecord(block)) continue
      stats.blocks += 1
      const type = textOf(block.type) || 'unknown'
      stats.byType[type] = (stats.byType[type] ?? 0) + 1
    }
  }
  return stats
}
