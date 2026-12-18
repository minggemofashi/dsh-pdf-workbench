/**
 * The chapter notebook: one card per address, plus its pruning and review
 * history.
 *
 * A notebook is a *view over addresses*, not a document of its own. The P4
 * `ChapterSource` assigns the addresses (`thm-<kind>-<number>`,
 * `proof-<theoremId>`, `step-<theoremId>-<n>`, …); this store keeps the string
 * and never parses it. Everything the reader writes about an address — the
 * guide cards (一句话 / 推导 / 卡点), a Q&A exchange, an exercise result — is a
 * block on that one card. There is no acceptance state: 全程 and 精品 are two
 * views of the same data, and 精品 hides what the user pruned.
 *
 * Stored beside the other library stores so it travels with the books:
 *
 *   <库根>/.pdfdesk/notebook/<书>/<章>.json
 *     { format: 1, version: 1, book, code, updatedAt,
 *       cards: [ { id, address, kind, title?, page?,
 *                  blocks: [ { id, type, intent?, title?, text?, link?, fields?, source?, createdAt } ],
 *                  hidden, deletedAt, review } ],
 *       prune: [ { cardId, blockId?, at, action } ] }
 *
 * A block may also carry `intent`: the reader's own classification of the
 * question the card answers (`why` / `what` / `origin` / `boundary` /
 * `example` / `check` / `gap` / `overview` / `other`). It is additive and
 * optional — a block without one (every block written before 2026-12-13) reads
 * and renders exactly as it did, and nothing is migrated — and it takes part in
 * {@link blockSignature}, so two notes that differ only in intent are two
 * notes.
 *
 * An `exercise` block may also carry `link`: the stem of the exercise product
 * it came from, so the note card can open that page. It is the one type that
 * takes the field — a guide card or a Q&A has no product of its own — and it is
 * a bare stem, never a path or an extension.
 *
 * A `check` block may also carry `quiz`: the answers the reader submitted on
 * the note page (2026-12-14, 片 E). It is additive and optional — a notebook
 * written before that date has no such key and reads exactly as it did, and
 * nothing is migrated — and it is the one type that takes it. The shape is
 * validated here like every other stored field, so a malformed quiz is dropped
 * and its block still reads.
 *
 * Every mutator is pure: it returns a new notebook and never edits its input.
 * `hidden` / `deletedAt` are pruning tombstones — `deleteCard` never removes a
 * card from `cards`, so a delete can be reviewed (and restored) later.
 * `hideBlock` / `restoreBlock` are the block-level tombstones: they append one
 * `prune` record with its `blockId` and leave `cards` untouched, so a hidden
 * block keeps its content, its id and its place in the card. `setBlocksHidden`
 * (2026-12-14, 片 I) is the same tombstone for a whole group of blocks — one
 * example's 条目, which may span several cards — recorded in one write.
 * Writes are atomic (temp file + rename); a missing, damaged or wrong-format
 * file reads as an empty notebook.
 *
 * Schema: `format: 1`; there is no migration yet — a file at another format
 * reads as absent rather than being half-understood.
 *
 * @module dsh-pdf-workbench/stores/notebook
 */
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

/** On-disk schema version. */
export const NOTEBOOK_FORMAT = 1

/** Document shape version written beside `format`. */
export const NOTEBOOK_VERSION = 1

/** One day of review scheduling. */
const DAY_MS = 24 * 60 * 60 * 1000

/** Review intervals by current streak: 0 → 1 day, 1 → 3, 2 → 7, 3+ → 30. */
const REVIEW_DAYS = [1, 3, 7, 30]

/** Every card kind a stored notebook may carry. */
const KINDS = new Set(['theorem', 'definition', 'example', 'exercise', 'qa', 'guide'])

/**
 * Every block type a card may carry, in the order `organizeNotebook` groups
 * them: the 导读 three (一句话 / 推导 / 卡点) first, then a Q&A exchange, then
 * an exercise result.
 */
const BLOCK_TYPE_ORDER = ['guide-card', 'guide-derivation', 'walk', 'check', 'guide-gap', 'qa', 'exercise', 'figure']

/** Every block type a card may carry. */
const BLOCK_TYPES = new Set(BLOCK_TYPE_ORDER)

/** The block types the 导读 generation writes; `clearGuide` removes exactly these. */
const GUIDE_BLOCK_TYPES = new Set(['guide-card', 'guide-derivation', 'guide-gap'])

/**
 * The agreed block fields, in storage order; anything else is dropped.
 *
 * `position` is kept on purpose: it is no longer written (the card's address
 * says where the card sits), but every block stored before 2026-12-13 carries
 * it and a schema change must not eat old data. `lens` / `question` / `why`
 * are the 2026-12-13 intent-card fields, in the order the card reads.
 */
const FIELD_KEYS = ['name', 'condition', 'conclusion', 'trigger', 'example', 'lens', 'question', 'why', 'position', 'stuck', 'answer', 'check']

/**
 * Every block intent tag a stored notebook may carry.
 *
 * Mirrors `note-cards.js` (`NOTE_INTENTS`) on purpose: the store keeps its own
 * copy for the same reason it keeps its own address pattern, so it stays usable
 * without the validator. An unknown tag is dropped, never an error.
 */
const INTENTS = new Set(['why', 'what', 'origin', 'boundary', 'example', 'check', 'gap', 'overview', 'other'])

/** Prune actions. */
const ACTIONS = new Set(['hide', 'restore', 'delete'])

/** One path segment: no separators, no traversal, no drive colon. */
const SEGMENT = /^[^\\/:*?"<>|]{1,200}$/u

/** A chapter code, canonical form. */
const CODE = /^c\d{2,3}$/u

/** A P4 address: non-empty, ASCII, no whitespace and no path punctuation. */
const ADDRESS = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/u

/** A block id: `blk-<n>`, numbered from 1. */
const BLOCK_ID = /^blk-([1-9]\d{0,6})$/u

/**
 * An `exercise` block's `link`: one artifact stem — a product name without its
 * extension — at most 160 characters and no path punctuation, so it can never
 * name a file outside the chapter's product folder.
 */
const BLOCK_LINK = /^[^\\/:*?"<>|]{1,160}$/u

/** A session id, the shape the rest of the stores accept. */
const SESSION_ID = /^[\w-]{1,80}$/u

/** Longest accepted card/block title. */
const MAX_TITLE = 200

/** Longest accepted block text: a guide card, not a whole chapter. */
const MAX_TEXT = 20_000

/** Longest accepted value of one named block field. */
const MAX_FIELD = 8_000

/** Longest accepted artifact path, for provenance display only. */
const MAX_ARTIFACT = 500

/** Cards kept per chapter. */
const MAX_CARDS = 2_000

/** Blocks kept per card. */
const MAX_BLOCKS = 200

/** Prune records kept per chapter. */
const MAX_PRUNE = 5_000

/**
 * Blocks one group write may prune at once (2026-12-14, 片 I). An example is
 * one group of 条目 and its blocks may sit on several cards; the group's own
 * title line prunes them together, and the ceiling keeps one press from
 * rewriting the whole chapter.
 */
const MAX_GROUP_BLOCKS = 50

/**
 * Most answers one `check` block's quiz may carry (2026-12-14, 片 E). Mirrors
 * `note-cards.js` (`QUIZ_MAX_ANSWERS`) on purpose, like the address and text
 * limits: the store keeps its own copy so it stays usable without the validator.
 */
const QUIZ_MAX_ANSWERS = 20

/** Highest answer index a quiz may carry (the ten choices A–J). */
const QUIZ_MAX_CHOICE = 9

/** `card-<address>`, the only id a card may carry. */
const CARD_PREFIX = 'card-'

/**
 * A stored review block before validation: any field may be missing or of the
 * wrong type, and every one of them is re-checked below.
 * @typedef {object} StoredReview
 * @property {unknown} [dueAt] - epoch ms of the next review.
 * @property {unknown} [lastAt] - epoch ms of the last review.
 * @property {unknown} [intervalDays] - days until the next review.
 * @property {unknown} [streak] - completed reviews so far.
 */

/**
 * One validated review schedule.
 * @typedef {object} Review
 * @property {number | null} dueAt - epoch ms of the next review.
 * @property {number | null} lastAt - epoch ms of the last review.
 * @property {number} intervalDays - days until the next review.
 * @property {number} streak - completed reviews so far.
 */

/**
 * A stored block source before validation.
 * @typedef {object} StoredSource
 * @property {unknown} [sessionId] - the session that wrote the block.
 * @property {unknown} [artifact] - the artifact the block came from.
 */

/**
 * One validated block source.
 * @typedef {object} Source
 * @property {string} [sessionId] - the session that wrote the block.
 * @property {string} [artifact] - the artifact the block came from.
 */

/**
 * A stored block before validation: any field may be missing or of the wrong
 * type, and every one of them is re-checked below.
 * @typedef {object} StoredBlock
 * @property {unknown} [id] - `blk-<n>`, allocated by the store.
 * @property {unknown} [type] - one of `BLOCK_TYPES`.
 * @property {unknown} [intent] - one of `INTENTS`, the question class.
 * @property {unknown} [title] - the block's title.
 * @property {unknown} [text] - the block's text.
 * @property {unknown} [link] - an exercise's artifact stem.
 * @property {StoredQuiz} [quiz] - the reader's answers on a check block.
 * @property {unknown} [fields] - the agreed named fields.
 * @property {StoredSource} [source] - where the block came from.
 * @property {unknown} [createdAt] - epoch ms.
 */

/**
 * A stored quiz before validation (2026-12-14, 片 E).
 * @typedef {object} StoredQuiz
 * @property {unknown} [answers] - zero-based choice indices.
 * @property {unknown} [submitted] - whether the reader handed the quiz in.
 * @property {unknown} [at] - epoch ms of the submission.
 */

/**
 * One validated quiz: the reader's answers on a `check` block.
 * @typedef {object} Quiz
 * @property {number[]} answers - zero-based choice indices, one per question.
 * @property {boolean} submitted - whether the reader handed the quiz in.
 * @property {number} at - epoch ms of the submission.
 */

/**
 * One validated block body: everything but its id.
 * @typedef {object} BlockBody
 * @property {string} type - one of `BLOCK_TYPES`.
 * @property {string} [intent] - one of `INTENTS`, the question class.
 * @property {string} [title] - the block's title.
 * @property {string} [text] - the block's text.
 * @property {string} [link] - the artifact stem an exercise block opens.
 * @property {Record<string, string>} [fields] - the agreed named fields.
 * @property {Source} [source] - where the block came from.
 * @property {number} createdAt - epoch ms.
 * @property {Quiz} [quiz] - the reader's answers, on a `check` block only.
 */

/**
 * One validated block: its body plus the id the store allocated.
 * @typedef {BlockBody & { id: string }} Block
 */

/**
 * A stored card before validation: any field may be missing or of the wrong
 * type, and every one of them is re-checked below.
 * @typedef {object} StoredCard
 * @property {unknown} [id] - ignored; recomputed from `address`.
 * @property {unknown} [address] - the P4 address.
 * @property {unknown} [kind] - one of `KINDS`.
 * @property {unknown} [title] - the card's title.
 * @property {unknown} [page] - 1-based page number.
 * @property {StoredBlock[]} [blocks] - the blocks on the card.
 * @property {unknown} [hidden] - true when pruned from the 精品 view.
 * @property {unknown} [deletedAt] - epoch ms tombstone, or null.
 * @property {StoredReview} [review] - the review schedule.
 */

/**
 * One validated card.
 * @typedef {object} Card
 * @property {string} id - `card-<address>`.
 * @property {string} address - the P4 address.
 * @property {string} kind - one of `KINDS`.
 * @property {string} [title] - the card's title.
 * @property {number} [page] - 1-based page number.
 * @property {Block[]} blocks - the blocks on the card.
 * @property {boolean} hidden - true when pruned from the 精品 view.
 * @property {number | null} deletedAt - epoch ms tombstone, or null.
 * @property {Review} review - the review schedule.
 */

/**
 * A stored prune record before validation.
 * @typedef {object} StoredPrune
 * @property {unknown} [cardId] - the card the action applied to.
 * @property {unknown} [blockId] - the block, when only one was pruned.
 * @property {unknown} [at] - epoch ms.
 * @property {unknown} [action] - `hide`, `restore`, or `delete`.
 */

/**
 * One validated prune record.
 * @typedef {object} Prune
 * @property {string} cardId - the card the action applied to.
 * @property {string} [blockId] - the block, when only one was pruned.
 * @property {number} at - epoch ms.
 * @property {'hide' | 'restore' | 'delete'} action - what was done.
 */

/**
 * A stored notebook before validation.
 * @typedef {object} StoredNotebook
 * @property {unknown} [format] - on-disk schema version.
 * @property {unknown} [version] - document shape version.
 * @property {unknown} [book] - book id.
 * @property {unknown} [code] - chapter code.
 * @property {unknown} [updatedAt] - epoch ms of the last write.
 * @property {StoredCard[]} [cards] - the cards.
 * @property {StoredPrune[]} [prune] - the prune history.
 */

/**
 * One validated notebook, as read back or handed to a mutator.
 * @typedef {object} Notebook
 * @property {number} format - on-disk schema version.
 * @property {number} version - document shape version.
 * @property {string} book - book id.
 * @property {string} code - chapter code.
 * @property {number} updatedAt - epoch ms of the last write.
 * @property {Card[]} cards - the cards.
 * @property {Prune[]} prune - the prune history.
 */

/**
 * The fields and blocks a caller hands to `upsertCard`, before validation.
 * @typedef {object} CardInput
 * @property {string} address - the P4 address.
 * @property {string} [kind] - one of `KINDS`; required at a new address.
 * @property {string} [title] - the card's title.
 * @property {number} [page] - 1-based page number.
 * @property {StoredBlock[]} [blocks] - blocks to merge, validated one by one.
 */

/**
 * Whether a value is a plain object.
 * @param {unknown} value - candidate.
 * @returns {boolean} true when it is an object, not null, not an array.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Whether a value can be one directory segment.
 * @param {unknown} value - candidate.
 * @returns {boolean} true when safe.
 */
function isSegment(value) {
  return typeof value === 'string' && SEGMENT.test(value) && value !== '.' && value !== '..'
}

/**
 * Whether `target` really lives under `root`.
 * @param {string} root - directory that must contain the target.
 * @param {string} target - resolved candidate.
 * @returns {boolean} true when contained.
 */
function isInside(root, target) {
  const rel = relative(resolve(root), resolve(target))
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/**
 * The library root behind a config object or a library entry.
 * @param {unknown} target - `{ libraryDir }` or the root itself.
 * @returns {string} the root, or '' when the caller has none.
 */
function libraryRootOf(target) {
  if (typeof target === 'string' && target !== '') return target
  if (target !== null && typeof target === 'object') {
    const root = /** @type {Record<string, unknown>} */ (target).libraryDir
    if (typeof root === 'string' && root !== '') return root
  }
  return ''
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
 * A positive timestamp, or 0 when the value is unusable.
 * @param {unknown} value - candidate.
 * @returns {number} the timestamp.
 */
function stampOf(value) {
  const stamp = Number(value)
  return Number.isFinite(stamp) && stamp > 0 ? stamp : 0
}

/**
 * A non-negative whole number, or 0 when the value is unusable.
 * @param {unknown} value - candidate.
 * @returns {number} the count.
 */
function countOf(value) {
  const count = Math.trunc(Number(value))
  return Number.isFinite(count) && count > 0 ? count : 0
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
 * A stamp for a write: the caller's time when usable, now otherwise.
 * @param {unknown} value - supplied time.
 * @returns {number} epoch milliseconds.
 */
function nowOf(value) {
  const stamp = stampOf(value)
  return stamp === 0 ? Date.now() : stamp
}

/**
 * Whether a value is a usable P4 address.
 * @param {unknown} value - candidate.
 * @returns {boolean} true when a card may carry it.
 */
function isAddress(value) {
  return typeof value === 'string' && ADDRESS.test(value)
}

/**
 * The only id a card at one address may carry.
 * @param {string} address - P4 address.
 * @returns {string} `card-<address>`.
 */
function cardIdOf(address) {
  return `${CARD_PREFIX}${address}`
}

/**
 * The canonical form of a stored block id, or '' when unusable.
 * @param {unknown} value - candidate.
 * @returns {string} `blk-<n>`, or ''.
 */
function blockIdOf(value) {
  const match = typeof value === 'string' ? BLOCK_ID.exec(value) : null
  return match === null ? '' : `blk-${match[1]}`
}

/**
 * Whether a value is a canonical card id (`card-<address>`).
 * @param {unknown} value - candidate.
 * @returns {boolean} true when usable in a prune record.
 */
function isCardId(value) {
  return typeof value === 'string' && value.startsWith(CARD_PREFIX) && isAddress(value.slice(CARD_PREFIX.length))
}

/**
 * One chapter's notebook file.
 * @param {{ libraryDir: string } | string} target - the active library or its root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {string} the absolute path, or '' when the caller or the ids are unsafe.
 */
export function notebookFile(target, book, code) {
  const root = libraryRootOf(target)
  if (root === '' || !isSegment(book) || !CODE.test(code)) return ''
  const file = join(root, '.pdfdesk', 'notebook', book, `${code}.json`)
  return isInside(root, file) ? file : ''
}

/**
 * The empty notebook for one chapter: no cards, no prune records, unscheduled.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Notebook} the empty, `format: 1` notebook.
 */
export function emptyNotebook(book, code) {
  return {
    format: NOTEBOOK_FORMAT,
    version: NOTEBOOK_VERSION,
    book: textOf(book),
    code: textOf(code),
    updatedAt: 0,
    cards: [],
    prune: [],
    reflections: [],
  }
}

/**
 * The default review state: not scheduled, never reviewed.
 * @returns {Review} the state.
 */
function blankReview() {
  return { dueAt: null, lastAt: null, intervalDays: 0, streak: 0 }
}

/**
 * The agreed subset of one stored review block.
 * @param {unknown} value - stored value.
 * @returns {Review} the review.
 */
function sanitizeReview(value) {
  const source = /** @type {StoredReview} */ (isRecord(value) ? value : {})
  return {
    dueAt: stampOf(source.dueAt) || null,
    lastAt: stampOf(source.lastAt) || null,
    intervalDays: countOf(source.intervalDays),
    streak: countOf(source.streak),
  }
}

/**
 * The agreed fields of one block, dropping empty values and unknown keys.
 * @param {unknown} value - stored value.
 * @returns {Record<string, string> | null} the fields, or null when none survive.
 */
function sanitizeFields(value) {
  if (!isRecord(value)) return null
  const source = /** @type {Record<string, unknown>} */ (value)
  /** @type {Record<string, string>} */
  const fields = {}
  for (const key of FIELD_KEYS) {
    const text = textOf(source[key])
    if (text.trim() === '') continue
    fields[key] = text.slice(0, MAX_FIELD)
  }
  return Object.keys(fields).length === 0 ? null : fields
}

/**
 * The agreed provenance block, dropping unknown keys and empty values.
 * @param {unknown} value - stored value.
 * @returns {Source | null} the source, or null.
 */
function sanitizeSource(value) {
  if (!isRecord(value)) return null
  const record = /** @type {StoredSource} */ (value)
  const source = {}
  const sessionId = trimOf(record.sessionId)
  if (SESSION_ID.test(sessionId)) source.sessionId = sessionId
  const artifact = trimOf(record.artifact)
  if (artifact !== '') source.artifact = artifact.slice(0, MAX_ARTIFACT)
  return Object.keys(source).length === 0 ? null : source
}

/**
 * The reader's answers on one `check` block, or null when the shape is unusable.
 *
 * 2026-12-14 (片 E): `answers` holds zero-based choice indices (0–9), at most
 * {@link QUIZ_MAX_ANSWERS} of them, plus the submission flag and its time. A
 * stored quiz that fails any of those checks is dropped rather than repaired,
 * and the block it sits on is untouched — the answer is the reader's, and a
 * half-read one could prefill the page with the wrong choices.
 * @param {unknown} value - stored or incoming quiz.
 * @returns {Quiz | null} the quiz, or null.
 */
function sanitizeQuiz(value) {
  if (!isRecord(value)) return null
  const record = /** @type {StoredQuiz} */ (value)
  if (!Array.isArray(record.answers)) return null
  if (record.answers.length === 0 || record.answers.length > QUIZ_MAX_ANSWERS) return null
  /** @type {number[]} */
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
 * One block's body (everything but its id), or null when its type is unusable.
 * @param {unknown} value - stored or incoming block.
 * @returns {BlockBody | null} `{ type, title?, text?, fields?, source?, createdAt }`.
 */
function sanitizeBlockBody(value) {
  if (!isRecord(value)) return null
  const record = /** @type {StoredBlock} */ (value)
  const type = typeof record.type === 'string' && BLOCK_TYPES.has(record.type) ? record.type : ''
  if (type === '') return null
  const body = { type }
  // The intent tag is the reader's own classification of the question; an
  // unknown value is dropped like an unknown field, never a reason to lose the
  // note. An absent tag is the pre-2026-12-13 block and stays absent.
  const intent = trimOf(record.intent)
  if (INTENTS.has(intent)) body.intent = intent
  const title = trimOf(record.title)
  if (title !== '') body.title = title.slice(0, MAX_TITLE)
  const text = textOf(record.text)
  if (text.trim() !== '') body.text = text.slice(0, MAX_TEXT)
  // Only an exercise block opens a product page, so only it can carry the
  // stem; the same key on any other block type is dropped like an unknown one.
  if (type === 'exercise') {
    const link = trimOf(record.link)
    if (BLOCK_LINK.test(link)) body.link = link
  }
  const fields = sanitizeFields(record.fields)
  if (fields !== null) body.fields = fields
  const source = sanitizeSource(record.source)
  if (source !== null) body.source = source
  body.createdAt = stampOf(record.createdAt)
  // The reader's answers are additive (2026-12-14, 片 E): only a check block
  // may own them, a malformed quiz is dropped, and a block written before the
  // key existed reads exactly as it did.
  if (type === 'check') {
    const quiz = sanitizeQuiz(record.quiz)
    if (quiz !== null) body.quiz = quiz
  }
  return /** @type {BlockBody} */ (body)
}

/**
 * A body with its id placed first, in schema order.
 * @param {BlockBody} body - sanitized block body.
 * @param {string} id - canonical block id.
 * @returns {Block} the block.
 */
function blockWithId(body, id) {
  return { id, ...body }
}

/**
 * A value-level signature of one block, ignoring the Host-owned `id`,
 * `createdAt` and `source`: two blocks with the same type, intent, text, `link`
 * and named fields are the same note even when different turns wrote them.
 * `organizeNotebook` uses it to drop a duplicate inside one card, and the absorb
 * task uses it to skip a block the card already carries. `link` takes part
 * because it is the product an exercise block opens: re-running an exercise
 * against the same text but a new product must be recorded, not swallowed.
 * `intent` takes part for the same reason: the same answer filed under a
 * different question class is a different note.
 * @param {unknown} block - a stored or incoming block.
 * @returns {string} a stable signature ('' for garbage).
 */
export function blockSignature(block) {
  if (!isRecord(block)) return ''
  const record = /** @type {Record<string, unknown>} */ (block)
  return JSON.stringify({
    type: typeof record.type === 'string' ? record.type : '',
    intent: typeof record.intent === 'string' ? record.intent : '',
    text: typeof record.text === 'string' ? record.text : '',
    link: typeof record.link === 'string' ? record.link : '',
    fields: isRecord(record.fields) ? record.fields : {},
  })
}

/**
 * Whether one card already carries a block with the same content signature.
 *
 * The comparison is {@link blockSignature}'s value-level signature, so the
 * Host-owned `id`, `title`, `createdAt` and `source` never make a difference:
 * two turns that wrote the same note are one note even when they wrote it at
 * different times. Both sides are read through `sanitizeBlockBody` first, so
 * the named fields come out in storage order (an incoming `{ answer, position }`
 * equals a stored `{ position, answer }`) and a value the store would drop — an
 * unknown field key, a `link` on a non-exercise block — cannot make an
 * otherwise identical block look new.
 *
 * `add-block` uses this to make 「加载卡片」 / the walk turn's write-back
 * idempotent: the block the card already has is not appended a second time.
 * @param {unknown} card - the card.
 * @param {unknown} block - a stored or incoming block.
 * @returns {boolean} true when the card already has an equivalent block.
 */
export function cardHasBlock(card, block) {
  if (!isRecord(card) || !isRecord(block)) return false
  const incoming = sanitizeBlockBody(block)
  if (incoming === null) return false
  const signature = blockSignature(incoming)
  if (signature === '') return false
  const storedBlocks = /** @type {{ blocks?: unknown }} */ (card)
  const blocks = Array.isArray(storedBlocks.blocks) ? storedBlocks.blocks : []
  for (const stored of blocks) {
    const body = sanitizeBlockBody(stored)
    if (body === null) continue
    if (blockSignature(body) === signature) return true
  }
  return false
}

/**
 * The group of one block type: the 导读 three first, then 答疑, then 习题.
 * @param {unknown} block - a stored block.
 * @returns {number} the rank; an unknown type sorts after every known one.
 */
function blockRank(block) {
  if (!isRecord(block)) return BLOCK_TYPE_ORDER.length
  const type = /** @type {{ type?: unknown }} */ (block).type
  const rank = typeof type === 'string' ? BLOCK_TYPE_ORDER.indexOf(type) : -1
  return rank < 0 ? BLOCK_TYPE_ORDER.length : rank
}

/**
 * One card from a stored document, or null when it is unusable/duplicated.
 * `id` is recomputed from `address`; a block needs a valid, chapter-unique
 * `blk-<n>` id, and anything else about it is dropped.
 * @param {unknown} value - stored card.
 * @param {Set<string>} addresses - addresses already taken in this chapter.
 * @param {Set<string>} blockIds - block ids already taken in this chapter.
 * @returns {Card | null} the card.
 */
function sanitizeCard(value, addresses, blockIds) {
  if (!isRecord(value)) return null
  const record = /** @type {StoredCard} */ (value)
  const address = textOf(record.address)
  if (!isAddress(address) || addresses.has(address)) return null
  const kind = typeof record.kind === 'string' && KINDS.has(record.kind) ? record.kind : ''
  if (kind === '') return null
  addresses.add(address)
  const card = { id: cardIdOf(address), address, kind }
  const title = trimOf(record.title)
  if (title !== '') card.title = title.slice(0, MAX_TITLE)
  const page = pageOf(record.page)
  if (page > 0) card.page = page
  const blocks = []
  for (const raw of Array.isArray(record.blocks) ? record.blocks : []) {
    if (blocks.length >= MAX_BLOCKS) break
    const body = sanitizeBlockBody(raw)
    if (body === null) continue
    const id = blockIdOf(raw.id)
    if (id === '' || blockIds.has(id)) continue
    blockIds.add(id)
    blocks.push(blockWithId(body, id))
  }
  card.blocks = blocks
  card.hidden = record.hidden === true
  card.deletedAt = stampOf(record.deletedAt) || null
  card.review = sanitizeReview(record.review)
  return /** @type {Card} */ (card)
}

/**
 * The agreed prune records: a known action, a canonical card id and a time.
 * @param {unknown} value - stored list.
 * @returns {Prune[]} the surviving records.
 */
function sanitizePrune(value) {
  const prune = /** @type {Prune[]} */ ([])
  for (const raw of Array.isArray(value) ? value : []) {
    if (prune.length >= MAX_PRUNE) break
    if (!isRecord(raw)) continue
    const cardId = textOf(raw.cardId)
    if (!isCardId(cardId) || !ACTIONS.has(raw.action)) continue
    const at = stampOf(raw.at)
    if (at === 0) continue
    const entry = { cardId }
    const blockId = blockIdOf(raw.blockId)
    if (blockId !== '') entry.blockId = blockId
    entry.at = at
    entry.action = raw.action
    prune.push(/** @type {Prune} */ (entry))
  }
  return prune
}

/**
 * Keep the agreed fields of a notebook, dropping anything else. The addressed
 * book/code win over whatever the document claims.
 * @param {unknown} value - parsed JSON or a notebook built in memory.
 * @param {string} [book] - addressed book.
 * @param {string} [code] - addressed chapter.
 * @returns {Notebook} a `format: 1` notebook.
 */
export function normalizeNotebook(value, book = '', code = '') {
  const record = /** @type {StoredNotebook} */ (isRecord(value) ? value : {})
  const addressedBook = typeof book === 'string' && book !== '' ? book : textOf(record.book)
  const addressedCode = typeof code === 'string' && code !== '' ? code : textOf(record.code)
  const notebook = emptyNotebook(addressedBook, addressedCode)
  if (!isRecord(value) || Number(record.format) !== NOTEBOOK_FORMAT) return notebook
  notebook.updatedAt = stampOf(record.updatedAt)
  const cards = []
  const addresses = new Set()
  const blockIds = new Set()
  for (const raw of Array.isArray(record.cards) ? record.cards : []) {
    if (cards.length >= MAX_CARDS) break
    const card = sanitizeCard(raw, addresses, blockIds)
    if (card !== null) cards.push(card)
  }
  notebook.cards = cards
  notebook.prune = sanitizePrune(record.prune)
  const reflections = []
  const reflectionIds = new Set()
  for (const raw of Array.isArray(record.reflections) ? record.reflections : []) {
    if (reflections.length >= 200 || !isRecord(raw)) continue
    const id = textOf(raw.id).trim()
    if (!/^ref-[A-Za-z0-9_-]{1,64}$/u.test(id) || reflectionIds.has(id)) continue
    const anchor = textOf(raw.anchor).trim()
    const position = raw.position === 'before' ? 'before' : raw.position === 'after' ? 'after' : ''
    const markdown = typeof raw.markdown === 'string' ? raw.markdown.trim() : ''
    if (anchor === '' || anchor.length > 200 || position === '' || markdown === '' || markdown.length > MAX_TEXT) continue
    reflectionIds.add(id)
    reflections.push({
      id, anchor, position, markdown,
      createdAt: stampOf(raw.createdAt) || 0,
      updatedAt: stampOf(raw.updatedAt) || stampOf(raw.createdAt) || 0,
      deletedAt: stampOf(raw.deletedAt) || null,
    })
  }
  notebook.reflections = reflections
  return notebook
}

/**
 * Create or update one user-written reflection without touching any AI block.
 * `anchor` names a rendered card address; `position` is before/after it. The
 * title is fixed in UI/rendering and deletion is a tombstone (`deletedAt`).
 * @param {Notebook} notebook - the notebook.
 * @param {unknown} input - `{id?, anchor, position, markdown}`.
 * @param {number} [now] - write time.
 * @returns {Notebook} the new notebook (same reference when refused).
 */
export function saveReflection(notebook, input, now) {
  if (!isRecord(notebook) || !isRecord(input)) return notebook
  const at = nowOf(now)
  const list = Array.isArray(notebook.reflections) ? notebook.reflections : []
  const anchor = textOf(input.anchor).trim()
  const position = input.position === 'before' ? 'before' : input.position === 'after' ? 'after' : ''
  const markdown = typeof input.markdown === 'string' ? input.markdown.trim() : ''
  if (anchor === '' || anchor.length > 200 || position === '' || markdown === '' || markdown.length > MAX_TEXT) return notebook
  const given = textOf(input.id).trim()
  const existing = given === '' ? null : list.find(item => isRecord(item) && item.id === given) ?? null
  const id = existing !== null ? existing.id : `ref-${at.toString(36)}-${list.length.toString(36)}`
  const record = {
    id, anchor: existing !== null ? existing.anchor : anchor,
    position: existing !== null ? existing.position : position,
    markdown,
    createdAt: existing !== null ? existing.createdAt : at,
    updatedAt: at,
    deletedAt: null,
  }
  return {
    ...notebook,
    updatedAt: at,
    reflections: existing === null
      ? [...list, record]
      : list.map(item => (isRecord(item) && item.id === id ? record : item)),
  }
}

/**
 * Tombstone one user reflection; never physically removes the record.
 * @param {Notebook} notebook - the notebook.
 * @param {unknown} id - reflection id.
 * @param {number} [now] - time.
 * @returns {Notebook} the new notebook, or the same one when not found.
 */
export function deleteReflection(notebook, id, now) {
  if (!isRecord(notebook) || typeof id !== 'string') return notebook
  const at = nowOf(now)
  const list = Array.isArray(notebook.reflections) ? notebook.reflections : []
  if (!list.some(item => isRecord(item) && item.id === id && item.deletedAt == null)) return notebook
  return {
    ...notebook,
    updatedAt: at,
    reflections: list.map(item => (isRecord(item) && item.id === id ? { ...item, updatedAt: at, deletedAt: at } : item)),
  }
}

/**
 * Read one chapter's notebook.
 * @param {{ libraryDir: string } | string} target - the active library or its root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<Notebook>} the notebook (empty when absent/damaged/unsupported).
 */
export async function readNotebook(target, book, code) {
  const file = notebookFile(target, book, code)
  if (file === '') return emptyNotebook(book, code)
  let parsed
  try {
    parsed = JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return emptyNotebook(book, code)
  }
  return normalizeNotebook(parsed, book, code)
}

/**
 * Write one chapter's notebook atomically.
 * @param {{ libraryDir: string } | string} target - the active library or its root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {Notebook} notebook - a `format: 1` notebook (a mutator's output).
 * @returns {Promise<Notebook>} the notebook as stored.
 */
export async function writeNotebook(target, book, code, notebook) {
  const file = notebookFile(target, book, code)
  if (file === '') throw new Error('书或章不合法')
  if (!isRecord(notebook)) throw new Error('笔记本记录不合法')
  if (notebook.format !== NOTEBOOK_FORMAT) throw new Error(`笔记本格式必须是 ${NOTEBOOK_FORMAT}`)
  const payload = normalizeNotebook(notebook, book, code)
  payload.updatedAt = stampOf(notebook.updatedAt) || Date.now()
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  await rename(temporary, file)
  return payload
}

/**
 * Forget one chapter's notebook. A missing file is not an error.
 * @param {{ libraryDir: string } | string} target - the active library or its root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<boolean>} true when a file was removed.
 */
export async function clearNotebook(target, book, code) {
  const file = notebookFile(target, book, code)
  if (file === '') return false
  try {
    await unlink(file)
    return true
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return false
    throw error
  }
}

/**
 * The cards of a notebook, defensively read.
 * @param {unknown} notebook - any notebook-shaped value.
 * @returns {Card[]} the cards.
 */
function cardsOf(notebook) {
  if (!isRecord(notebook)) return []
  const record = /** @type {{ cards?: unknown }} */ (notebook)
  return Array.isArray(record.cards) ? record.cards : []
}

/**
 * The prune records of a notebook, defensively read.
 * @param {unknown} notebook - any notebook-shaped value.
 * @returns {Prune[]} the records.
 */
function pruneOf(notebook) {
  if (!isRecord(notebook)) return []
  const record = /** @type {{ prune?: unknown }} */ (notebook)
  return Array.isArray(record.prune) ? record.prune : []
}

/**
 * The index of the card a handle names. A handle is the card id
 * (`card-<address>`) or the address itself.
 * @param {unknown} notebook - the notebook.
 * @param {unknown} handle - card id or address.
 * @returns {number} the index, or -1.
 */
function locateCard(notebook, handle) {
  const wanted = textOf(handle)
  if (wanted === '') return -1
  return cardsOf(notebook).findIndex(card => card.id === wanted || card.address === wanted)
}

/**
 * One card by address (or by its `card-<address>` id).
 * @param {Notebook} notebook - the notebook.
 * @param {string} address - P4 address.
 * @returns {Card | null} the card, or null when absent.
 */
export function cardOf(notebook, address) {
  const index = locateCard(notebook, address)
  return index < 0 ? null : cardsOf(notebook)[index]
}

/**
 * Every block id already taken in a chapter.
 * @param {Card[]} cards - the chapter's cards.
 * @returns {Set<string>} the ids.
 */
function usedBlockIds(cards) {
  const used = new Set()
  for (const card of cards) {
    for (const block of Array.isArray(card.blocks) ? card.blocks : []) {
      if (isRecord(block) && blockIdOf(block.id) !== '') used.add(block.id)
    }
  }
  return used
}

/**
 * The block types no generation writes any more (2026-12-14).
 *
 * 推导 (`guide-derivation`) and 习题 (`exercise`) were retired at the user's
 * request: every theorem carried a derivation and every exercise address carried
 * an exercise card, and 习题 belong on their 「习题一」 product page, which the
 * exercise session writes. The validator still parses the two types (an older
 * notebook stays readable) and the projection prints nothing for them; this list
 * is what the one-off cleanup takes out of the files.
 */
export const RETIRED_BLOCK_TYPES = Object.freeze(['guide-derivation', 'exercise'])

/**
 * Drop the retired block types from a notebook.
 *
 * A card left with no block at all is dropped (an anchor with nothing under it is
 * noise), and so is every prune record that pointed at a removed card or block.
 * Everything else — ids, review schedules, hidden flags, block order — is carried
 * over untouched, so a chapter that never had one of these blocks reads back the
 * same.
 * `options.dropAddress` removes whole cards by address: the same 2026-12-14
 * decision retired the exercise cards too (习题 live on their 「习题一」 product
 * page), and an exercise address is `thm-exr-…`.
 * @param {Notebook} notebook - the notebook to clean.
 * @param {{ dropAddress?: (card: Card) => boolean }} [options] - extra cards to drop.
 * @returns {{ notebook: Notebook, blocks: number, cards: number }} the cleaned copy and what went.
 */
export function stripRetiredBlocks(notebook, options = {}) {
  const retired = new Set(RETIRED_BLOCK_TYPES)
  const dropAddress = typeof options.dropAddress === 'function' ? options.dropAddress : null
  /** @type {Card[]} */
  const cards = []
  let removedBlocks = 0
  let removedCards = 0
  for (const card of cardsOf(notebook)) {
    if (dropAddress !== null && dropAddress(card) === true) {
      removedCards += 1
      continue
    }
    const blocks = Array.isArray(card.blocks) ? card.blocks : []
    const kept = blocks.filter(block => !retired.has(textOf(block.type)))
    removedBlocks += blocks.length - kept.length
    if (kept.length === 0 && blocks.length > 0) {
      removedCards += 1
      continue
    }
    cards.push(kept.length === blocks.length ? card : { ...card, blocks: kept })
  }
  const blockIds = new Map(cards.map(card => [
    card.id,
    new Set((Array.isArray(card.blocks) ? card.blocks : []).map(block => textOf(block.id))),
  ]))
  const prune = pruneOf(notebook).filter(record => {
    const ids = blockIds.get(textOf(record?.cardId))
    if (ids === undefined) return false
    const block = textOf(record?.blockId)
    return block === '' || ids.has(block)
  })
  return {
    notebook: { ...notebook, cards, prune },
    blocks: removedBlocks,
    cards: removedCards,
  }
}

/**
 * The next free block number in a chapter: one past the highest stored id.
 * @param {Card[]} cards - the chapter's cards.
 * @returns {number} the next number.
 */
function nextBlockNumber(cards) {
  let highest = 0
  for (const card of cards) {
    for (const block of Array.isArray(card.blocks) ? card.blocks : []) {
      const id = isRecord(block) ? blockIdOf(block.id) : ''
      const match = id === '' ? null : BLOCK_ID.exec(id)
      if (match !== null) highest = Math.max(highest, Number(match[1]))
    }
  }
  return highest + 1
}

/**
 * Allocate the next free id without reusing a tombstoned one.
 * @param {Set<string>} used - ids already taken.
 * @param {number} next - first candidate number.
 * @returns {{ id: string, next: number }} the id and the number after it.
 */
function allocateBlockId(used, next) {
  let number = Math.max(1, Math.trunc(next) || 1)
  while (used.has(`blk-${number}`)) number += 1
  return { id: `blk-${number}`, next: number + 1 }
}

/**
 * The notebook with one card replaced and the update time moved.
 * @param {Notebook} notebook - the input notebook.
 * @param {number} index - card index.
 * @param {Card} card - the replacement card.
 * @param {Prune | null} pruneEntry - a prune record to append, or null.
 * @param {number} at - update time.
 * @returns {Notebook} the new notebook.
 */
function withCard(notebook, index, card, pruneEntry, at) {
  const cards = cardsOf(notebook).slice()
  cards[index] = card
  const prune = pruneEntry === null ? pruneOf(notebook) : [...pruneOf(notebook), pruneEntry]
  return { ...notebook, updatedAt: at, cards, prune }
}

/**
 * The review interval, in days, for a current streak.
 * 0 → 1, 1 → 3, 2 → 7, 3+ → 30; anything unusable behaves as 0.
 * @param {number} streak - completed reviews so far.
 * @returns {number} days until the next review.
 */
export function nextReviewDays(streak) {
  const value = Math.trunc(Number(streak))
  if (!Number.isFinite(value) || value < 0) return REVIEW_DAYS[0]
  return REVIEW_DAYS[Math.min(value, REVIEW_DAYS.length - 1)]
}

/**
 * Create or update the one card at an address.
 *
 * An existing card keeps its identity, pruning state and review schedule; the
 * incoming blocks are merged by id (an existing block is updated in place, so
 * re-parsing never reorders or renumbers it) and blocks without a usable id are
 * appended with the next chapter-wide `blk-<n>`. A card at a new address needs
 * a valid kind; a bad address or kind leaves the notebook untouched.
 * @param {Notebook} notebook - the notebook.
 * @param {CardInput} input - card fields and blocks.
 * @param {number} [now] - update time (defaults to now).
 * @returns {Notebook} the new notebook (the same one when refused).
 */
export function upsertCard(notebook, input, now) {
  if (!isRecord(notebook) || !isRecord(input)) return notebook
  const address = textOf(input.address)
  if (!isAddress(address)) return notebook
  const index = locateCard(notebook, address)
  const existing = index < 0 ? null : cardsOf(notebook)[index]
  const kind = typeof input.kind === 'string' && KINDS.has(input.kind) ? input.kind : (existing === null ? '' : existing.kind)
  if (kind === '') return notebook
  const at = nowOf(now)
  const cards = cardsOf(notebook)
  const blocks = existing !== null && Array.isArray(existing.blocks) ? existing.blocks.slice() : []
  const positions = new Map()
  for (let position = 0; position < blocks.length; position += 1) {
    const block = blocks[position]
    if (isRecord(block) && blockIdOf(block.id) !== '') positions.set(block.id, position)
  }
  const used = usedBlockIds(cards)
  let next = nextBlockNumber(cards)
  for (const raw of Array.isArray(input.blocks) ? input.blocks : []) {
    if (blocks.length >= MAX_BLOCKS) break
    const body = sanitizeBlockBody(raw)
    if (body === null) continue
    const given = blockIdOf(raw.id)
    if (given !== '' && positions.has(given)) {
      const position = positions.get(given)
      blocks[position] = blockWithId({ ...body, createdAt: blocks[position].createdAt }, given)
      continue
    }
    let id = given
    if (id === '' || used.has(id)) {
      const allocated = allocateBlockId(used, next)
      id = allocated.id
      next = allocated.next
    }
    used.add(id)
    const created = stampOf(body.createdAt) || at
    blocks.push(blockWithId({ ...body, createdAt: created }, id))
    positions.set(id, blocks.length - 1)
  }
  const title = trimOf(input.title)
  const shownTitle = title !== '' ? title.slice(0, MAX_TITLE) : trimOf(existing?.title).slice(0, MAX_TITLE)
  const page = pageOf(input.page)
  const shownPage = page > 0 ? page : pageOf(existing?.page)
  const card = {
    id: cardIdOf(address),
    address,
    kind,
    ...(shownTitle !== '' ? { title: shownTitle } : {}),
    ...(shownPage > 0 ? { page: shownPage } : {}),
    blocks,
    hidden: existing === null ? false : existing.hidden === true,
    deletedAt: existing === null ? null : stampOf(existing.deletedAt) || null,
    review: existing === null ? blankReview() : sanitizeReview(existing.review),
  }
  if (index < 0) return { ...notebook, updatedAt: at, cards: [...cards, card] }
  return withCard(notebook, index, card, null, at)
}

/**
 * Append one block to an existing card.
 * @param {Notebook} notebook - the notebook.
 * @param {string} handle - card id or address.
 * @param {unknown} input - block fields (`type` required).
 * @param {number} [now] - update time.
 * @returns {Notebook} the new notebook (the same one when refused).
 */
export function addBlock(notebook, handle, input, now) {
  if (!isRecord(notebook) || !isRecord(input)) return notebook
  const record = /** @type {StoredBlock} */ (input)
  const index = locateCard(notebook, handle)
  if (index < 0) return notebook
  const body = sanitizeBlockBody(record)
  if (body === null) return notebook
  const at = nowOf(now)
  const card = cardsOf(notebook)[index]
  const blocks = Array.isArray(card.blocks) ? card.blocks : []
  if (blocks.length >= MAX_BLOCKS) return notebook
  const used = usedBlockIds(cardsOf(notebook))
  const given = blockIdOf(record.id)
  let id = given
  if (id === '' || used.has(id)) id = allocateBlockId(used, nextBlockNumber(cardsOf(notebook))).id
  used.add(id)
  const createdAt = stampOf(body.createdAt) || at
  return withCard(notebook, index, { ...card, blocks: [...blocks, blockWithId({ ...body, createdAt }, id)] }, null, at)
}

/**
 * Physically remove one block from a card (2026-12-15).
 *
 * Unlike `hideBlock` (a `prune` tombstone that leaves the block in `cards`),
 * this is the one destructive block verb: the matching block leaves the card,
 * and a card with no blocks left leaves `cards` too — no tombstone remains to
 * make a later `upsertCard` / 「重新插入」 invisible. Other blocks on the same
 * card stay untouched, in order, with their ids and fields. Prune records that
 * named the removed block (or the whole removed card) are dropped with it, so
 * the history has no dangling target. A missing card/block or malformed id
 * returns the very same notebook; nothing else in the document is rewritten
 * except `updatedAt` on a real removal.
 * @param {Notebook} notebook - the notebook.
 * @param {string} handle - card id or address.
 * @param {unknown} blockId - the stored block to remove (`blk-…`).
 * @param {number} [now] - action time.
 * @returns {Notebook} the new notebook (the same one when nothing matches).
 */
export function removeBlock(notebook, handle, blockId, now) {
  if (!isRecord(notebook)) return notebook
  const wanted = blockIdOf(blockId)
  if (wanted === '') return notebook
  const index = locateCard(notebook, handle)
  if (index < 0) return notebook
  const cards = cardsOf(notebook)
  const card = cards[index]
  const blocks = Array.isArray(card.blocks) ? card.blocks : []
  if (!blocks.some(block => isRecord(block) && blockIdOf(block.id) === wanted)) return notebook
  const at = nowOf(now)
  const remaining = blocks.filter(block => !(isRecord(block) && blockIdOf(block.id) === wanted))
  if (remaining.length === 0) {
    const keptCards = cards.filter((_, position) => position !== index)
    const keptPrune = pruneOf(notebook).filter(entry => textOf(entry.cardId) !== card.id)
    return { ...notebook, updatedAt: at, cards: keptCards, prune: keptPrune }
  }
  const nextCard = { ...card, blocks: remaining }
  const nextCards = cards.map((item, position) => (position === index ? nextCard : item))
  const nextPrune = pruneOf(notebook).filter(entry => !(
    textOf(entry.cardId) === card.id && blockIdOf(entry.blockId) === wanted
  ))
  return { ...notebook, updatedAt: at, cards: nextCards, prune: nextPrune }
}

/**
 * Replace one stored block in place (2026-12-14, 片 B).
 *
 * 「重新生成」 asks the same question again and the answer belongs where the
 * previous one sat: the block keeps its id and its index inside the card, only
 * its content is swapped. Nothing is appended, so a regeneration cannot leave
 * two answers under one 条目, and a card that has no block with that id is left
 * exactly as it was (only the caller's own stored id is replaced — never a
 * block another turn wrote meanwhile).
 * @param {Notebook} notebook - the notebook.
 * @param {string} handle - card id or address.
 * @param {string} blockId - the stored block to replace.
 * @param {unknown} input - the new block fields (`type` required).
 * @param {number} [now] - update time.
 * @returns {Notebook} the new notebook (the same one when refused).
 */
export function replaceBlock(notebook, handle, blockId, input, now) {
  if (!isRecord(notebook) || !isRecord(input)) return notebook
  const wanted = blockIdOf(blockId)
  if (wanted === '') return notebook
  const index = locateCard(notebook, handle)
  if (index < 0) return notebook
  const body = sanitizeBlockBody(/** @type {StoredBlock} */ (input))
  if (body === null) return notebook
  const card = cardsOf(notebook)[index]
  const blocks = Array.isArray(card.blocks) ? card.blocks : []
  const at2 = blocks.findIndex(block => isRecord(block) && blockIdOf(block.id) === wanted)
  if (at2 < 0) return notebook
  const at = nowOf(now)
  const next = blocks.slice()
  // The replacement is a fresh answer, so it carries this write's timestamp
  // rather than the old block's: the page's 复习 ladder reads `createdAt`.
  // The same rule drops an answer the reader gave on the old question
  // (2026-12-14, 片 E): `sanitizeBlockBody(input)` starts from the new block
  // only, so a regenerated `check` block carries no `quiz` — a new quiz must
  // never show the choices submitted for the previous one.
  next[at2] = blockWithId({ ...body, createdAt: at }, wanted)
  return withCard(notebook, index, { ...card, blocks: next }, null, at)
}

/**
 * Store the reader's answers on one `check` block (2026-12-14, 片 E).
 *
 * The quiz lives on the block, so a submitted answer survives a reload without
 * a second store and without touching the notebook's shape: the block keeps its
 * id, its place in the card and every other field, and only `quiz` is written.
 * The field is additive — an older notebook has none and is never migrated.
 *
 * A caller that names a card the notebook does not have, a block the card does
 * not carry, a block that is not a `check`, or answers that are not zero-based
 * indices (0–9, at most {@link QUIZ_MAX_ANSWERS}) gets the **same** notebook
 * back: a bad write changes nothing, exactly like every other mutator here.
 * @param {Notebook} notebook - the notebook.
 * @param {string} handle - card id or address.
 * @param {string} blockId - the stored `check` block to answer.
 * @param {number[]} answers - zero-based choice indices, one per question.
 * @param {number} [now] - submission time (defaults to now).
 * @returns {Notebook} the new notebook (the same one when refused).
 */
export function setQuizAnswer(notebook, handle, blockId, answers, now) {
  if (!isRecord(notebook)) return notebook
  const wanted = blockIdOf(blockId)
  if (wanted === '') return notebook
  const index = locateCard(notebook, handle)
  if (index < 0) return notebook
  const card = cardsOf(notebook)[index]
  const blocks = Array.isArray(card.blocks) ? card.blocks : []
  const position = blocks.findIndex(block => isRecord(block) && blockIdOf(block.id) === wanted)
  if (position < 0) return notebook
  const block = blocks[position]
  if (textOf(block.type) !== 'check') return notebook
  const quiz = sanitizeQuiz({ answers, submitted: true, at: nowOf(now) })
  if (quiz === null) return notebook
  const next = blocks.slice()
  next[position] = { ...block, quiz }
  return withCard(notebook, index, { ...card, blocks: next }, null, quiz.at)
}

/**
 * Hide one card from the 精品 view and schedule its first silent review.
 *
 * Pruning is a downgrade, never a removal: `deletedAt` is left exactly as it
 * was (a tombstone stays a tombstone), and the card is due one day from now at
 * the first step of the 1/3/7/30 ladder. Hiding an already-scheduled card is a
 * no-op, so the schedule is not repeatedly restarted by redundant writes; a
 * card hidden before this schedule existed is picked up once.
 * @param {Notebook} notebook - the notebook.
 * @param {string} handle - card id or address.
 * @param {number} [now] - action time.
 * @returns {Notebook} the new notebook (the same one when already hidden/missing).
 */
export function hideCard(notebook, handle, now) {
  if (!isRecord(notebook)) return notebook
  const index = locateCard(notebook, handle)
  if (index < 0) return notebook
  const card = cardsOf(notebook)[index]
  if (card.hidden === true) {
    const dueAt = isRecord(card.review) ? stampOf(card.review.dueAt) : 0
    if (dueAt > 0) return notebook
  }
  const at = nowOf(now)
  const review = { dueAt: at + DAY_MS, lastAt: null, intervalDays: 1, streak: 0 }
  return withCard(
    notebook,
    index,
    { ...card, hidden: true, review },
    { cardId: card.id, at, action: 'hide' },
    at,
  )
}

/**
 * Un-hide and un-delete one card (the explicit way back from a tombstone).
 * The review schedule is cleared with the tombstone: a restored card is visible
 * in both views again, so it must not keep coming back in the pruning queue.
 * @param {Notebook} notebook - the notebook.
 * @param {string} handle - card id or address.
 * @param {number} [now] - action time.
 * @returns {Notebook} the new notebook (the same one when nothing is pruned).
 */
export function restoreCard(notebook, handle, now) {
  if (!isRecord(notebook)) return notebook
  const index = locateCard(notebook, handle)
  if (index < 0) return notebook
  const card = cardsOf(notebook)[index]
  if (card.hidden !== true && card.deletedAt == null) return notebook
  const at = nowOf(now)
  return withCard(
    notebook,
    index,
    { ...card, hidden: false, deletedAt: null, review: blankReview() },
    { cardId: card.id, at, action: 'restore' },
    at,
  )
}

/**
 * Tombstone one card for the 精品 view. The card stays in `cards`: deletion is
 * a view decision, so the prune record and the data can still be inspected and
 * restored.
 * @param {Notebook} notebook - the notebook.
 * @param {string} handle - card id or address.
 * @param {number} [now] - action time.
 * @returns {Notebook} the new notebook (the same one when already deleted/missing).
 */
export function deleteCard(notebook, handle, now) {
  if (!isRecord(notebook)) return notebook
  const index = locateCard(notebook, handle)
  if (index < 0) return notebook
  const card = cardsOf(notebook)[index]
  if (card.deletedAt != null) return notebook
  const at = nowOf(now)
  return withCard(notebook, index, { ...card, deletedAt: at }, { cardId: card.id, at, action: 'delete' }, at)
}

/**
 * Whether one card really carries a block.
 * @param {Card} card - the card.
 * @param {string} blockId - canonical block id.
 * @returns {boolean} true when the block is stored on this card.
 */
function carriesBlock(card, blockId) {
  if (blockId === '') return false
  const blocks = Array.isArray(card.blocks) ? card.blocks : []
  return blocks.some(block => isRecord(block) && blockIdOf(block.id) === blockId)
}

/**
 * The last block-level prune action recorded for one block of one card.
 * Card-level records (`hideCard` / `restoreCard`) carry no `blockId` and are
 * skipped: pruning a whole card says nothing about its blocks.
 * @param {Prune[]} prune - the notebook's prune history.
 * @param {string} cardId - canonical card id.
 * @param {string} blockId - canonical block id.
 * @returns {string} `hide`, `restore`, `delete`, or '' when never pruned.
 */
function lastBlockAction(prune, cardId, blockId) {
  let action = ''
  for (const entry of prune) {
    if (entry.cardId !== cardId) continue
    if (blockIdOf(entry.blockId) !== blockId) continue
    if (!ACTIONS.has(entry.action)) continue
    action = entry.action
  }
  return action
}

/**
 * Record one block-level prune action: the block stays in `cards`, untouched,
 * and the `prune` history gains `{ cardId, blockId, at, action }`. A no-op
 * unless the block is really on that card and it is not already in the state
 * the action would produce, so a repeated hide/restore returns the very same
 * notebook.
 * @param {Notebook} notebook - the notebook.
 * @param {unknown} handle - card id or address.
 * @param {unknown} blockId - block id to prune.
 * @param {'hide' | 'restore'} action - what to record.
 * @param {number} [now] - action time.
 * @returns {Notebook} the new notebook (the same one when nothing changes).
 */
function pruneBlock(notebook, handle, blockId, action, now) {
  if (!isRecord(notebook)) return notebook
  const index = locateCard(notebook, handle)
  if (index < 0) return notebook
  const card = cardsOf(notebook)[index]
  const id = blockIdOf(blockId)
  // A block the card does not carry (a typo, or one another card owns) is
  // refused: only this card's own blocks can be pruned from it.
  if (!carriesBlock(card, id)) return notebook
  const hidden = lastBlockAction(pruneOf(notebook), card.id, id) === 'hide'
  // Hiding a hidden block and restoring a visible one are both no-ops: the
  // history already says what the caller asked for.
  if (action === 'hide' ? hidden : !hidden) return notebook
  const at = nowOf(now)
  return withCard(notebook, index, card, { cardId: card.id, blockId: id, at, action }, at)
}

/**
 * Hide one block of a card (N2a): a block-level tombstone in `prune`, nothing
 * else. The block is not removed, not reordered and not rewritten — `blocks`
 * keeps it, so the full view can still read it and `restoreBlock` is the way
 * back. The card itself is untouched (`hidden` / `deletedAt` / `review`), and
 * `format` / `version` are never changed.
 * @param {Notebook} notebook - the notebook.
 * @param {unknown} handle - card id or address.
 * @param {unknown} blockId - the block to hide.
 * @param {number} [now] - action time.
 * @returns {Notebook} the new notebook (the same one when already hidden, when
 * the block is missing, or when the block is not on that card).
 */
export function hideBlock(notebook, handle, blockId, now) {
  return pruneBlock(notebook, handle, blockId, 'hide', now)
}

/**
 * Show one block of a card again (N2a): the explicit way back from
 * `hideBlock`, recorded as its own `restore` tombstone. Restoring a block that
 * is not hidden (or not on that card) changes nothing.
 * @param {Notebook} notebook - the notebook.
 * @param {unknown} handle - card id or address.
 * @param {unknown} blockId - the block to restore.
 * @param {number} [now] - action time.
 * @returns {Notebook} the new notebook (the same one when nothing changes).
 */
export function restoreBlock(notebook, handle, blockId, now) {
  return pruneBlock(notebook, handle, blockId, 'restore', now)
}

/**
 * Hide or restore a whole group of blocks in a single write (2026-12-14, 片 I).
 *
 * An example is one *group* of 条目 and the group's title line prunes all of
 * them at once — and a group is not one card: its first item's card carries the
 * title line, while the 推导 / 卡点 blocks of later items sit on their own cards.
 * The list is therefore resolved against the whole chapter, not against one
 * address, and every hit is recorded in one pass.
 *
 * Doing that block by block would move `updatedAt` once per block and could
 * leave a half-hidden group behind; this mutator appends one block tombstone per
 * hit — each naming the card that owns the block — and moves the update time
 * once. `cards` is carried over untouched: hiding a block is a view decision
 * about that block, never about its card, exactly like `hideBlock` /
 * `restoreBlock`, whose `prune` records are the state this reads and writes (the
 * last block-level record for a block is its state).
 *
 * A block already in the target state is skipped, so a group whose blocks are
 * all there already answers with the very same notebook, and a group with a few
 * of them hidden records only the rest. An id no card carries is skipped, never
 * an error: the route decides whether "nothing matched" is a 404, because a
 * store cannot tell a stale page from a typo.
 *
 * A caller that names no block at all, more than {@link MAX_GROUP_BLOCKS}
 * distinct ids, or a `hidden` that is not a boolean gets the same notebook back,
 * exactly like every other mutator here.
 * @param {Notebook} notebook - the notebook.
 * @param {unknown} blockIds - the blocks to prune (`blk-…`, at most
 * {@link MAX_GROUP_BLOCKS}, duplicates ignored), on any card of the chapter.
 * @param {unknown} hidden - true to hide the group, false to show it again.
 * @param {number} [now] - action time.
 * @returns {Notebook} the new notebook (the same one when nothing changes, when
 * no block matches, or when every matched block already is in that state).
 */
export function setBlocksHidden(notebook, blockIds, hidden, now) {
  if (!isRecord(notebook) || typeof hidden !== 'boolean') return notebook
  if (!Array.isArray(blockIds)) return notebook
  /** @type {Set<string>} */
  const wanted = new Set()
  for (const raw of blockIds) {
    const id = blockIdOf(raw)
    if (id === '') continue
    wanted.add(id)
  }
  // Nothing to write, or one press asking for more than a group may carry.
  if (wanted.size === 0 || wanted.size > MAX_GROUP_BLOCKS) return notebook
  const at = nowOf(now)
  const prune = pruneOf(notebook)
  /** @type {Prune[]} */
  const entries = []
  let matched = 0
  for (const card of cardsOf(notebook)) {
    if (!isRecord(card)) continue
    for (const block of Array.isArray(card.blocks) ? card.blocks : []) {
      if (!isRecord(block)) continue
      const id = blockIdOf(block.id)
      if (id === '' || !wanted.has(id)) continue
      matched += 1
      const isHidden = lastBlockAction(prune, card.id, id) === 'hide'
      if (hidden === isHidden) continue
      entries.push({ cardId: card.id, blockId: id, at, action: hidden ? 'hide' : 'restore' })
    }
  }
  // No card of this chapter carries one of these blocks, or every one that does
  // is already in the state the caller asked for: the notebook did not change.
  if (matched === 0 || entries.length === 0) return notebook
  return {
    ...notebook,
    updatedAt: at,
    cards: cardsOf(notebook),
    prune: [...prune, ...entries],
  }
}

/**
 * The block ids of one card that are hidden right now: the blocks the last
 * recorded block-level action hides. Only `hide` hides — a later `restore`
 * (or a `delete` record) takes the block out of the set — and only blocks the
 * card still carries are returned, so a tombstone left behind by a removed
 * block never leaks out.
 * @param {Notebook} notebook - the notebook.
 * @param {unknown} handle - card id or address.
 * @returns {Set<string>} the hidden block ids (empty when the card is missing).
 */
export function hiddenBlockIds(notebook, handle) {
  const index = locateCard(notebook, handle)
  if (index < 0) return new Set()
  const card = cardsOf(notebook)[index]
  /** @type {Map<string, string>} */
  const last = new Map()
  for (const entry of pruneOf(notebook)) {
    if (entry.cardId !== card.id) continue
    const id = blockIdOf(entry.blockId)
    if (id === '') continue
    last.set(id, entry.action)
  }
  const hidden = new Set()
  const blocks = Array.isArray(card.blocks) ? card.blocks : []
  for (const block of blocks) {
    if (!isRecord(block)) continue
    const id = blockIdOf(block.id)
    if (id !== '' && last.get(id) === 'hide') hidden.add(id)
  }
  return hidden
}

/**
 * Remove every 导读 block from a notebook (N7c): the three 导读 types
 * (`guide-card` / `guide-derivation` / `guide-gap`) go, everything else stays.
 *
 * A card that ends up with no blocks is physically removed from `cards`, not
 * tombstoned: `deleteCard` keeps the card and `upsertCard` preserves its
 * `deletedAt`, so a regenerated guide on a tombstoned card would never show
 * again. Removing the card is what lets the next generation start over.
 * @param {Notebook} notebook - the notebook.
 * @param {number} [now] - update time.
 * @returns {Notebook} the new notebook (the same one when no card changes).
 */
export function clearGuide(notebook, now) {
  if (!isRecord(notebook)) return notebook
  const kept = []
  let changed = false
  for (const card of cardsOf(notebook)) {
    const blocks = Array.isArray(card.blocks) ? card.blocks : []
    const remaining = blocks.filter(block => !(isRecord(block) && GUIDE_BLOCK_TYPES.has(block.type)))
    // A card with no blocks renders nothing in either view; leaving it behind
    // would only make the next generation's card invisible.
    if (remaining.length === 0) {
      changed = true
      continue
    }
    if (remaining.length === blocks.length) {
      kept.push(card)
      continue
    }
    changed = true
    kept.push({ ...card, blocks: remaining })
  }
  if (!changed) return notebook
  return { ...notebook, updatedAt: nowOf(now), cards: kept }
}

/**
 * Tidy every card's blocks in place (N7c): blocks are grouped by type (the 导读
 * three first, then 答疑, then 习题), keeping the original order inside one
 * type, and a block whose value repeats an earlier one in the same card is
 * dropped. No title, text, field, id or timestamp is rewritten, cards are not
 * reordered or merged, and the projection groups cards by address
 * (`layoutCards`), so this changes what one card renders, not where it appears.
 * @param {Notebook} notebook - the notebook.
 * @param {number} [now] - update time.
 * @returns {Notebook} the new notebook (the same one when every card is already tidy).
 */
export function organizeNotebook(notebook, now) {
  if (!isRecord(notebook)) return notebook
  let changed = false
  const cards = cardsOf(notebook).map(card => {
    const blocks = Array.isArray(card.blocks) ? card.blocks : []
    /** @type {Set<string>} */
    const seen = new Set()
    const kept = []
    for (const block of blocks) {
      const signature = isRecord(block) ? blockSignature(block) : ''
      if (signature !== '') {
        if (seen.has(signature)) {
          changed = true
          continue
        }
        seen.add(signature)
      }
      kept.push(block)
    }
    // `Array.prototype.sort` is stable: blocks of one type keep their order.
    kept.sort((left, right) => blockRank(left) - blockRank(right))
    if (kept.length === blocks.length && kept.every((block, index) => block === blocks[index])) return card
    changed = true
    return { ...card, blocks: kept }
  })
  if (!changed) return notebook
  return { ...notebook, updatedAt: nowOf(now), cards }
}

/**
 * One view of a notebook. `full` is the stored notebook; `polished` drops the
 * cards hidden or deleted by pruning (the prune history stays).
 * @param {Notebook} notebook - the notebook.
 * @param {{ view?: 'full' | 'polished' } | string} [options] - the view.
 * @returns {Notebook} the notebook (the same object for `full`).
 */
export function projectNotebook(notebook, options = {}) {
  if (!isRecord(notebook)) return notebook
  const view = typeof options === 'string' ? options : (isRecord(options) ? options.view : '')
  if (view !== 'polished') return notebook
  return {
    ...notebook,
    cards: cardsOf(notebook).filter(card => card.hidden !== true && card.deletedAt == null),
  }
}

/**
 * Record one review of a card and schedule the next one.
 *
 * The N5 call is `advanceReview(notebook, handle, { result }, now)`:
 *   pass → streak + 1, interval `nextReviewDays(streak)` (1 → 3 → 7 → 30),
 *   fail → streak 0, one day again.
 * Spike scheduling is deliberately not an acceptance test: a fail only resets
 * the ladder, a pass only moves it, and neither restores the tombstone. The
 * older positional form `advanceReview(notebook, handle, now)` keeps its
 * pre-N5 behaviour (first interval 1 day) for existing callers and tests.
 * @param {Notebook} notebook - the notebook.
 * @param {string} handle - card id or address.
 * @param {{ result?: 'pass' | 'fail' } | number} [options] - review result, or the legacy timestamp.
 * @param {number} [now] - review time (result form only).
 * @returns {Notebook} the new notebook (the same one when the card is missing or the result is unusable).
 */
export function advanceReview(notebook, handle, options, now) {
  if (!isRecord(notebook)) return notebook
  const index = locateCard(notebook, handle)
  if (index < 0) return notebook
  const choice = /** @type {Record<string, unknown>} */ (isRecord(options) ? options : {})
  const modern = isRecord(options)
  if (modern && choice.result !== 'pass' && choice.result !== 'fail') return notebook
  const at = nowOf(modern ? now : options)
  const card = cardsOf(notebook)[index]
  const previous = sanitizeReview(card.review)
  let review
  if (!modern) {
    const intervalDays = nextReviewDays(previous.streak)
    review = {
      dueAt: at + intervalDays * DAY_MS,
      lastAt: at,
      intervalDays,
      streak: countOf(previous.streak) + 1,
    }
  } else if (choice.result === 'fail') {
    review = { dueAt: at + DAY_MS, lastAt: at, intervalDays: 1, streak: 0 }
  } else {
    const streak = countOf(previous.streak) + 1
    const intervalDays = nextReviewDays(streak)
    review = { dueAt: at + intervalDays * DAY_MS, lastAt: at, intervalDays, streak }
  }
  return withCard(notebook, index, { ...card, review }, null, at)
}

/**
 * The cards due for a silent pruning review now, earliest first.
 *
 * Only hidden cards with no tombstone qualify: a deleted card is not reviewed,
 * and a visible card belongs to `dueCards` instead. `restoreCard` is the way
 * out, so 30-day completion never removes the card.
 * @param {Notebook} notebook - the notebook.
 * @param {number} [now] - the moment to compare against.
 * @returns {Card[]} the due, pruned cards.
 */
export function duePruned(notebook, now) {
  const at = nowOf(now)
  return cardsOf(notebook)
    .filter(card => {
      if (card.hidden !== true || card.deletedAt != null) return false
      const dueAt = isRecord(card.review) ? stampOf(card.review.dueAt) : 0
      return dueAt > 0 && dueAt <= at
    })
    .sort((left, right) => (left.review.dueAt ?? 0) - (right.review.dueAt ?? 0) || (left.id < right.id ? -1 : 1))
}

/**
 * The cards due for review now, earliest first. Hidden and deleted cards stay
 * out: pruning a card also silences its reminders.
 * @param {Notebook} notebook - the notebook.
 * @param {number} [now] - the moment to compare against.
 * @returns {Card[]} the due cards.
 */
export function dueCards(notebook, now) {
  const at = nowOf(now)
  return cardsOf(notebook)
    .filter(card => {
      if (card.hidden === true || card.deletedAt != null) return false
      const dueAt = isRecord(card.review) ? stampOf(card.review.dueAt) : 0
      return dueAt > 0 && dueAt <= at
    })
    .sort((left, right) => (left.review.dueAt ?? 0) - (right.review.dueAt ?? 0) || (left.id < right.id ? -1 : 1))
}
