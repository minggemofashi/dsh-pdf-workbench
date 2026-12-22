/**
 * The chapter-level exercise index: one canonical record of every 课本习题 of a
 * chapter, its legacy answers and the metadata the new three-level exercise
 * bank reads (片 A, 2026-12-19).
 *
 * Until this module the printed exercises lived only in the chapter source and
 * their answers only in the old per-group products under `产物/` (Markdown,
 * `.solutions.json`, `.addresses.json`, `.catalog.json`, `.scaffold.json`).
 * The new bank does not read those products on every open: this module projects
 * the source's `exr` records (through the same `exerciseGroupsOf` the note page
 * uses) into `groups` + `questions`, merges the legacy data by **address only**
 * and writes one `index.json` under
 * `<library>/.pdfdesk/exercises/<book>/<code>/`.
 *
 * Rules that matter (all covered by `test/exercise-quiz.test.mjs`):
 *
 *   - the source's `statement` is canonical and is never rewritten; a legacy
 *     `::: stmt` is not even read here;
 *   - legacy answers are keyed by the address their own sidecar (or the
 *     sidecar-registered Markdown anchors) names — never by the stem's 习题
 *     label, which the c02 「习题一」 draft proves can disagree with the group
 *     the current source derives;
 *   - an answer whose address is not a current `exr` is kept in
 *     `orphanAnswers` (never displayed, never deleted);
 *   - `chapterQuizHash` covers everything the new bank renders — questions,
 *     answers, metadata, scaffolds, legacy report — so any of those changing
 *     invalidates a cached page; only the write timestamp (`generatedAt`) and
 *     the diagnostic source `mtimeMs` are left out.
 *
 * @module dsh-pdf-workbench/exercise-quiz
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { SCAFFOLD_MODES } from './artifact-scaffold.js'
import { buildNoteIndex, isNoteAddress } from './note-cards.js'
import { exerciseGroupsOf } from './exercise-page.js'

/** Format written into `<chapter>/index.json`; a different number is not ours. */
export const QUIZ_INDEX_FORMAT = 1

/** Schema version of the index; bump only for a breaking shape change. */
export const QUIZ_INDEX_VERSION = 1

/** The `kind` marker every index carries. */
export const QUIZ_INDEX_KIND = 'chapter-exercise-index'

/** The index file name inside one chapter's quiz folder. */
export const QUIZ_INDEX_NAME = 'index.json'

/**
 * Origin of an answer written by the new bank itself. Legacy answers carry
 * `solutions` (their `.solutions.json`) or `md` (a sidecar-registered
 * `::: prf`); anything else is treated as canonical on the next rebuild.
 */
export const CANONICAL_ANSWER_ORIGIN = 'canonical'

/** Origin of a scaffold written by the canonical exercise-sheet action. */
export const CANONICAL_SCAFFOLD_ORIGIN = 'canonical'

/** The two origins the legacy reader produces; those are re-read every rebuild. */
export const LEGACY_ANSWER_ORIGINS = Object.freeze(['solutions', 'md'])

/** One path segment: no separators, no traversal, no drive colon. */
const SEGMENT = /^[^\\/:*?"<>|]{1,200}$/u

/** A plain object record, never null or an array. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A string, or '' for anything else. */
function textOf(value) {
  return typeof value === 'string' ? value : ''
}

/** A trimmed string, or '' for anything else. */
function trimOf(value) {
  return textOf(value).trim()
}

/** Whether a value can be used as one directory segment. */
function isSegment(value) {
  return typeof value === 'string' && SEGMENT.test(value) && value !== '.' && value !== '..'
}

/** The root of a library: either the object or a plain directory string. */
function libraryDirOf(library) {
  if (typeof library === 'string') return library
  return isRecord(library) && typeof library.libraryDir === 'string' ? library.libraryDir : ''
}

/* ------------------------------------------------------------- location -- */

/**
 * The folder one chapter's exercise index lives in.
 *
 * It sits beside the other per-book data under `<library>/.pdfdesk/`, never in
 * `产物/`: the new bank is not an artifact the reading list should discover, so
 * disabling the math-figure add-on leaves no new entry behind. The folder is in
 * `book-rename.js`'s `SIDE_DIRS` and `book-ids.js`'s `SIDECAR_DIRS`, so a book
 * renamed by id keeps its answers.
 * @param {object | string} library - the active library (or its root).
 * @param {string} book - catalog book id.
 * @param {string} code - canonical chapter code (`c02`).
 * @returns {string} the absolute folder, or '' when a segment is unusable.
 */
export function chapterQuizDir(library, book, code) {
  const root = libraryDirOf(library)
  if (root === '' || !isSegment(book) || !isSegment(code)) return ''
  return join(root, '.pdfdesk', 'exercises', book, code)
}

/**
 * The index file path of one chapter.
 * @param {object | string} library - the active library (or its root).
 * @param {string} book - catalog book id.
 * @param {string} code - canonical chapter code.
 * @returns {string} the absolute path, or '' when a segment is unusable.
 */
export function chapterQuizPath(library, book, code) {
  const dir = chapterQuizDir(library, book, code)
  return dir === '' ? '' : join(dir, QUIZ_INDEX_NAME)
}

/* ---------------------------------------------------------- canonical JSON -- */

/**
 * Deep-copy a value with object keys in sorted order, so the hash does not
 * depend on which producer wrote which property first. Arrays keep their order;
 * `undefined` members are dropped exactly like `JSON.stringify` would.
 * @param {unknown} value - candidate value.
 * @returns {unknown} the canonical value.
 */
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(item => canonicalize(item))
  if (isRecord(value)) {
    const out = {}
    for (const key of Object.keys(value).sort()) {
      if (value[key] === undefined) continue
      out[key] = canonicalize(value[key])
    }
    return out
  }
  return value
}

/** SHA-256 of a UTF-8 string, as lowercase hex. */
function sha256(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex')
}

/**
 * What `chapterQuizHash` hashes.
 *
 * Everything the bank reads is kept: questions (statements included), answers,
 * orphan answers, metadata, scaffolds, the legacy report, format/version and
 * the source's content identity. Only values that change without changing the
 * content are removed: the index's own `generatedAt`/`hash`, and the source's
 * file `mtimeMs` (a touch or a copy must not invalidate a cached page).
 * @param {unknown} index - a quiz index.
 * @returns {unknown} the canonical hash payload.
 */
export function quizHashPayload(index) {
  const record = isRecord(index) ? index : {}
  const copy = { ...record }
  delete copy.generatedAt
  delete copy.hash
  if (isRecord(copy.source)) {
    copy.source = { ...copy.source }
    delete copy.source.mtimeMs
  }
  if (!isRecord(copy.orphanAnswers)) copy.orphanAnswers = {}
  if (!isRecord(copy.legacy)) copy.legacy = { products: [], unmapped: [], warnings: [] }
  return canonicalize(copy)
}

/**
 * Stable content hash of one index (sha256 over {@link quizHashPayload}).
 *
 * A rebuild whose hash equals the stored one writes nothing: the background
 * refresh triggered by every note page open is therefore a read plus a hash,
 * not a file write. The answers/metadata/scaffolds are part of the hash, so an
 * answer written into the index (or a catalog update) does invalidate a cached
 * page rendered from the old index.
 * @param {unknown} index - a quiz index (with or without `generatedAt`/`hash`).
 * @returns {string} the lowercase hex hash.
 */
export function chapterQuizHash(index) {
  return sha256(JSON.stringify(quizHashPayload(index)))
}

/**
 * Keep every answer already stored in the canonical index when a rebuild
 * deliberately skips legacy-product adoption.
 *
 * `buildChapterQuizIndex` drops previous rows whose `origin` is a legacy
 * origin (`solutions` / `md`) because the normal browser path re-reads the
 * legacy sidecars on every rebuild. The AI batch bridge does not want to adopt
 * arbitrary legacy files, but it must never lose the answers the canonical
 * index already had. This helper restores those existing rows (and existing
 * orphan answers) and refreshes the content hash.
 * @param {object} index - the freshly built index.
 * @param {object | null} previous - the canonical index read before the rebuild.
 * @returns {object} the index with previous answers preserved and its hash current.
 */
export function preservePreviousExerciseAnswers(index, previous) {
  if (!isRecord(index) || !isRecord(previous)) return index
  const questions = new Set((Array.isArray(index.questions) ? index.questions : [])
    .map(question => question.address)
    .filter(address => isNoteAddress(address)))
  const answers = isRecord(index.answers) ? { ...index.answers } : {}
  for (const [address, value] of Object.entries(isRecord(previous.answers) ? previous.answers : {})) {
    if (!isNoteAddress(address) || !questions.has(address) || answers[address] !== undefined) continue
    if (!isRecord(value) || typeof value.body !== 'string' || value.body.trim() === '') continue
    answers[address] = value
  }
  const orphanAnswers = isRecord(index.orphanAnswers) ? { ...index.orphanAnswers } : {}
  for (const [address, value] of Object.entries(isRecord(previous.orphanAnswers) ? previous.orphanAnswers : {})) {
    if (!isNoteAddress(address) || questions.has(address) || orphanAnswers[address] !== undefined) continue
    if (!isRecord(value) || typeof value.body !== 'string' || value.body.trim() === '') continue
    orphanAnswers[address] = value
  }
  const next = { ...index, answers, orphanAnswers }
  next.hash = chapterQuizHash(next)
  return next
}

/* ------------------------------------------------------------- identity -- */

/**
 * The source identity kept in the index.
 *
 * `sha256`/`size` describe the chosen chapter text when the caller has it
 * (`readNotePreviewSource`'s `chosen.text`, the same text the note page is
 * rendered from), otherwise the canonical projection of the source record with
 * its volatile `updatedAt` removed. `mtimeMs` is diagnostic only and excluded
 * from {@link chapterQuizHash}; `parserVersion` is kept because a different
 * parser can produce a different address space from the same text.
 * @param {object | null} source - the chapter source record.
 * @param {object | null} chosen - `{ text, mtimeMs }` of the chosen text, when known.
 * @returns {{ sha256: string, size: number, mtimeMs: number, parserVersion: number }} the identity.
 */
function sourceIdentityOf(source, chosen) {
  const record = isRecord(source) ? source : {}
  let text = ''
  const chosenText = isRecord(chosen) ? chosen.text : undefined
  if (typeof chosenText === 'string') {
    text = chosenText
  } else {
    const projection = { ...record }
    delete projection.updatedAt
    text = JSON.stringify(canonicalize(projection))
  }
  const mtime = Number(isRecord(chosen) ? chosen.mtimeMs : 0)
  const parserVersion = Number(record.parserVersion)
  return {
    sha256: sha256(text),
    size: Buffer.byteLength(text, 'utf8'),
    mtimeMs: Number.isFinite(mtime) && mtime > 0 ? Math.round(mtime) : 0,
    parserVersion: Number.isFinite(parserVersion) && parserVersion > 0 ? Math.trunc(parserVersion) : 0,
  }
}

/* ----------------------------------------------------------- legacy input -- */

/** Map or plain-object entries, in insertion order. */
function entriesOf(value) {
  if (value instanceof Map) return [...value.entries()]
  if (isRecord(value)) return Object.entries(value)
  return []
}

/** A legacy reader report from either its report object or a bare product list. */
function normalizeLegacyReport(legacy) {
  if (Array.isArray(legacy)) return { products: legacy.filter(isRecord), unmapped: [], warnings: [] }
  if (isRecord(legacy)) {
    return {
      products: Array.isArray(legacy.products) ? legacy.products.filter(isRecord) : [],
      unmapped: Array.isArray(legacy.unmapped) ? legacy.unmapped : [],
      warnings: Array.isArray(legacy.warnings) ? legacy.warnings.filter(item => typeof item === 'string') : [],
    }
  }
  return { products: [], unmapped: [], warnings: [] }
}

/** One canonical answer entry of the previous index, or null for legacy/unusable rows. */
function canonicalAnswerOf(value) {
  if (!isRecord(value)) return null
  const body = textOf(value.body)
  if (body.trim() === '') return null
  const origin = trimOf(value.origin)
  if (LEGACY_ANSWER_ORIGINS.includes(origin)) return null
  return { body, updatedAt: trimOf(value.updatedAt), origin: origin === '' ? CANONICAL_ANSWER_ORIGIN : origin }
}

/** One legacy answer entry; `solutions` outranks an adopted `md` proof. */
function legacyAnswerOf(value) {
  if (!isRecord(value)) return null
  const body = textOf(value.body)
  if (body.trim() === '') return null
  const origin = trimOf(value.origin) === 'md' ? 'md' : 'solutions'
  return { body, updatedAt: trimOf(value.updatedAt), origin, rank: origin === 'solutions' ? 2 : 1 }
}

/** One metadata row, reduced to the catalog fields the bank reads. */
function metaOf(value) {
  if (!isRecord(value)) return null
  const stars = Number(value.stars)
  const template = Number(value.summaryTemplate)
  return {
    shortTitle: textOf(value.shortTitle),
    stars: Number.isFinite(stars) ? stars : 0,
    tags: Array.isArray(value.tags) ? value.tags.filter(tag => typeof tag === 'string') : [],
    summary: textOf(value.summary),
    summaryTemplate: Number.isFinite(template) ? template : 0,
  }
}

/** One address's scaffold modes (`same`/`steps`/`auto`), each with its steps. */
function scaffoldEntryOf(value) {
  if (!isRecord(value)) return null
  const out = {}
  for (const mode of SCAFFOLD_MODES) {
    const slot = value[mode]
    if (!isRecord(slot) || !Array.isArray(slot.steps) || slot.steps.length === 0) continue
    const steps = []
    for (const step of slot.steps) {
      if (!isRecord(step)) continue
      steps.push({
        title: textOf(step.title),
        statement: textOf(step.statement),
        proof: textOf(step.proof),
      })
    }
    if (steps.length > 0) {
      out[mode] = textOf(slot.origin) === CANONICAL_SCAFFOLD_ORIGIN
        ? { steps, origin: CANONICAL_SCAFFOLD_ORIGIN, updatedAt: trimOf(slot.updatedAt) }
        : { steps }
    }
  }
  return Object.keys(out).length > 0 ? out : null
}

/* ---------------------------------------------------------------- build -- */

/**
 * Project one chapter's source and legacy products into the canonical index.
 *
 * Pure: no disk access, no clock read except the default `now`, and the input
 * objects are not mutated.
 *
 * Merge precedence:
 *   - `answers`: canonical answers already in `previous` (origin not `solutions`
 *     /`md`) win; otherwise legacy `solutions` beats an adopted `md` proof, and
 *     the first product (sorted file order) wins a tie. Legacy-origin rows in
 *     `previous` are ignored on purpose — legacy sidecars are re-read on every
 *     rebuild, so editing one must show up; a canonical answer must not be
 *     pinned to an old legacy body.
 *   - `orphanAnswers`: canonical orphan answers from `previous` plus the
 *     current legacy answers whose address is not a current `exr`; an answer
 *     whose question returns moves back into `answers`.
 *   - `meta`: freshly derived from the legacy sidecars; a previous row is kept
 *     only as fallback when the legacy side has nothing for that address.
 *   - `scaffolds`: each mode is merged separately. A canonical scaffold in
 *     `previous` wins over the legacy sidecar for that mode; any other
 *     previous mode only fills a gap the fresh legacy sidecars leave.
 *   - `statement` comes only from the source; the legacy Markdown is never used
 *     to replace it.
 *
 * @param {{ book?: unknown, code?: unknown, source?: object | null, legacy?: object | object[] | null, chosen?: object | null, previous?: object | null, now?: string }} [input] - the chapter, its source, the legacy report and the previous index.
 * @returns {object} the canonical index, including `generatedAt` and `hash`.
 */
export function buildChapterQuizIndex(input = {}) {
  const record = isRecord(input) ? input : {}
  const book = trimOf(record.book)
  const code = trimOf(record.code)
  const source = isRecord(record.source) ? record.source : null
  const previous = isRecord(record.previous) ? record.previous : null
  const report = normalizeLegacyReport(record.legacy)
  const generatedAt = typeof record.now === 'string' && record.now !== '' ? record.now : new Date().toISOString()

  const noteIndex = buildNoteIndex(source)
  const sectionById = new Map()
  for (const section of noteIndex.sections) {
    if (!isRecord(section)) continue
    const id = trimOf(section.id)
    if (id !== '') sectionById.set(id, section)
  }

  // Groups keep the projection's order, labels and section attribution; only the
  // section's printed number/title are added from the same note index.
  const groups = []
  const questions = []
  for (const group of exerciseGroupsOf(source)) {
    const section = sectionById.get(group.sectionId) ?? null
    groups.push({
      sectionId: group.sectionId,
      label: group.label,
      order: group.order,
      number: trimOf(isRecord(section) ? section.number : ''),
      title: trimOf(isRecord(section) ? section.title : ''),
      addresses: Array.isArray(group.addresses) ? [...group.addresses] : [],
    })
    if (!Array.isArray(group.problems)) continue
    group.problems.forEach((problem, position) => {
      const page = Number(problem.page)
      questions.push({
        address: problem.address,
        sectionId: group.sectionId,
        position,
        number: trimOf(problem.number),
        page: Number.isFinite(page) && page > 0 ? page : 0,
        statement: textOf(problem.statement),
      })
    })
  }
  const questionAddresses = new Set(questions.map(question => question.address))

  // Canonical answers already in the index: current questions move to `answers`,
  // vanished ones stay in `orphanAnswers` (and return when the address returns).
  const canonicalAnswers = new Map()
  const canonicalOrphans = new Map()
  for (const [address, value] of [...entriesOf(previous?.answers), ...entriesOf(previous?.orphanAnswers)]) {
    if (!isNoteAddress(address)) continue
    const entry = canonicalAnswerOf(value)
    if (entry === null) continue
    if (questionAddresses.has(address)) canonicalAnswers.set(address, entry)
    else canonicalOrphans.set(address, entry)
  }

  // Legacy answers by address. `solutions` outranks `md`; a conflicting answer at
  // the same rank keeps the first product (files are listed in sorted order).
  const legacyAnswers = new Map()
  const legacyRanks = new Map()
  const mergeWarnings = []
  for (const product of report.products) {
    const stem = trimOf(product.stem)
    for (const [address, value] of entriesOf(product.answers)) {
      if (!isNoteAddress(address)) continue
      const entry = legacyAnswerOf(value)
      if (entry === null) continue
      const existing = legacyAnswers.get(address)
      const rank = legacyRanks.get(address) ?? 0
      if (existing === undefined) {
        legacyAnswers.set(address, entry)
        legacyRanks.set(address, entry.rank)
        continue
      }
      if (entry.rank > rank) {
        legacyAnswers.set(address, entry)
        legacyRanks.set(address, entry.rank)
        continue
      }
      if (entry.rank === rank && existing.body.trim() !== entry.body.trim()) {
        mergeWarnings.push(`answer conflict at ${address}: kept ${existing.origin}, ignored ${entry.origin}${stem === '' ? '' : ` from ${stem}`}`)
      }
    }
  }

  /** @type {Map<string, { body: string, updatedAt: string, origin: string }>} */
  const answerMap = new Map(canonicalAnswers)
  for (const [address, entry] of legacyAnswers) {
    if (questionAddresses.has(address)) {
      if (!answerMap.has(address)) answerMap.set(address, entry)
    } else if (!canonicalOrphans.has(address)) {
      canonicalOrphans.set(address, entry)
    }
  }
  const answers = {}
  for (const question of questions) {
    const entry = answerMap.get(question.address)
    if (entry !== undefined) answers[question.address] = entry
  }
  const orphanAnswers = {}
  for (const address of [...canonicalOrphans.keys()].sort()) orphanAnswers[address] = canonicalOrphans.get(address)

  // Metadata and scaffolds: legacy first, the previous index only fills gaps.
  const legacyMeta = new Map()
  for (const product of report.products) {
    for (const [address, value] of entriesOf(product.meta)) {
      if (!isNoteAddress(address) || legacyMeta.has(address)) continue
      const entry = metaOf(value)
      if (entry !== null) legacyMeta.set(address, entry)
    }
  }
  const meta = {}
  for (const question of questions) {
    let entry = legacyMeta.get(question.address)
    const prior = isRecord(previous?.meta) ? metaOf(previous.meta[question.address]) : null
    if (entry === undefined) {
      if (prior !== null) entry = prior
    } else if (prior !== null) {
      // Legacy catalog data wins for the fields it carries. A partial entry
      // recovered from old Markdown (heading title/star only) keeps richer
      // previously persisted fields instead of erasing them.
      entry = {
        shortTitle: entry.shortTitle !== '' ? entry.shortTitle : prior.shortTitle,
        stars: entry.stars > 0 ? entry.stars : prior.stars,
        tags: entry.tags.length > 0 ? entry.tags : prior.tags,
        summary: entry.summary !== '' ? entry.summary : prior.summary,
        summaryTemplate: entry.summary !== '' ? entry.summaryTemplate : prior.summaryTemplate,
      }
    }
    if (entry !== undefined) meta[question.address] = entry
  }

  const legacyScaffolds = new Map()
  for (const product of report.products) {
    for (const [address, value] of entriesOf(product.scaffolds)) {
      if (!isNoteAddress(address)) continue
      const entry = scaffoldEntryOf(value)
      if (entry === null) continue
      let target = legacyScaffolds.get(address)
      if (target === undefined) {
        target = {}
        legacyScaffolds.set(address, target)
      }
      for (const [mode, slot] of Object.entries(entry)) {
        if (target[mode] === undefined) target[mode] = slot
      }
    }
  }
  const scaffolds = {}
  for (const question of questions) {
    const prior = isRecord(previous?.scaffolds)
      ? scaffoldEntryOf(previous.scaffolds[question.address])
      : null
    const legacy = legacyScaffolds.get(question.address)
    const entry = {}
    if (legacy !== undefined) {
      for (const [mode, slot] of Object.entries(legacy)) entry[mode] = slot
    }
    if (prior !== null) {
      for (const [mode, slot] of Object.entries(prior)) {
        if (slot.origin === CANONICAL_SCAFFOLD_ORIGIN || entry[mode] === undefined) entry[mode] = slot
      }
    }
    if (Object.keys(entry).length > 0) scaffolds[question.address] = entry
  }

  // Report what the legacy side carried but the current source cannot place.
  const orphanWarnings = []
  for (const address of legacyAnswers.keys()) {
    if (!questionAddresses.has(address)) orphanWarnings.push(`orphan-answer: ${address}`)
  }
  for (const address of legacyMeta.keys()) {
    if (!questionAddresses.has(address)) orphanWarnings.push(`orphan-meta: ${address}`)
  }
  for (const address of legacyScaffolds.keys()) {
    if (!questionAddresses.has(address)) orphanWarnings.push(`orphan-scaffold: ${address}`)
  }

  const index = {
    format: QUIZ_INDEX_FORMAT,
    version: QUIZ_INDEX_VERSION,
    kind: QUIZ_INDEX_KIND,
    book,
    code,
    source: sourceIdentityOf(source, isRecord(record.chosen) ? record.chosen : null),
    groups,
    questions,
    answers,
    orphanAnswers,
    meta,
    scaffolds,
    legacy: {
      products: report.products.map(product => ({
        stem: trimOf(product.stem),
        label: trimOf(product.label),
        addresses: Array.isArray(product.addresses) ? product.addresses.filter(address => typeof address === 'string') : [],
        answers: entriesOf(product.answers).length,
        meta: entriesOf(product.meta).length,
        scaffolds: entriesOf(product.scaffolds).length,
        unmapped: Array.isArray(product.unmapped) ? product.unmapped.filter(item => typeof item === 'string') : [],
        warnings: Array.isArray(product.warnings) ? product.warnings.filter(item => typeof item === 'string') : [],
      })),
      unmapped: report.unmapped,
      warnings: [...report.warnings, ...mergeWarnings, ...orphanWarnings],
    },
    generatedAt,
  }
  index.hash = chapterQuizHash(index)
  return index
}

/* ------------------------------------------------------------- read/write -- */

/**
 * Parse one index body. A file that is not this schema, names another book or
 * chapter, or misses a required field reads as null: the caller rebuilds.
 * @param {unknown} text - the file's content.
 * @param {{ book: string, code: string }} expected - the chapter being read.
 * @returns {object | null} the index, or null.
 */
export function parseChapterQuizIndex(text, expected) {
  if (!isRecord(expected) || typeof expected.book !== 'string' || typeof expected.code !== 'string') return null
  let parsed
  try {
    parsed = JSON.parse(String(text))
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  if (parsed.format !== QUIZ_INDEX_FORMAT || parsed.version !== QUIZ_INDEX_VERSION || parsed.kind !== QUIZ_INDEX_KIND) return null
  if (parsed.book !== expected.book || parsed.code !== expected.code) return null
  if (!isRecord(parsed.source)) return null
  if (!Array.isArray(parsed.groups) || !Array.isArray(parsed.questions)) return null
  if (!isRecord(parsed.answers) || !isRecord(parsed.meta) || !isRecord(parsed.scaffolds)) return null
  if (!isRecord(parsed.legacy) || !Array.isArray(parsed.legacy.products)) return null
  const index = {
    ...parsed,
    orphanAnswers: isRecord(parsed.orphanAnswers) ? parsed.orphanAnswers : {},
    generatedAt: typeof parsed.generatedAt === 'string' ? parsed.generatedAt : '',
  }
  index.hash = typeof parsed.hash === 'string' && parsed.hash !== '' ? parsed.hash : chapterQuizHash(index)
  return index
}

/**
 * Read one chapter's index. A missing, damaged or foreign file reads as null;
 * the caller then builds the index from the source and the legacy sidecars.
 * @param {{ library: object | string, book: string, code: string }} input - the chapter.
 * @returns {Promise<object | null>} the index, or null.
 */
export async function readChapterQuiz(input = {}) {
  const record = isRecord(input) ? input : {}
  const dir = chapterQuizDir(record.library, record.book, record.code)
  if (dir === '') return null
  const raw = await readFile(join(dir, QUIZ_INDEX_NAME), 'utf8').catch(() => null)
  if (typeof raw !== 'string') return null
  return parseChapterQuizIndex(raw, { book: trimOf(record.book), code: trimOf(record.code) })
}

/**
 * Write one chapter's index atomically, unless its content hash is unchanged.
 *
 * A changed index is written to a sibling temporary file and renamed over the
 * target, so a reader never sees a half-written JSON. An unchanged index
 * (same {@link chapterQuizHash}) is not rewritten at all, which keeps the
 * per-note-page background refresh write-free once the story is current. The
 * stored `hash` is always the hash of what was written; the caller's object is
 * not mutated.
 *
 * `previous` is the index the caller read **before** editing. When omitted (the
 * simplest call for a writer) the current file is read back for the hash
 * comparison; passing the edited object itself is treated the same as omitting
 * it, so a read-modify-write can never skip itself.
 * @param {{ library: object | string, book: string, code: string, index: object, previous?: object | null }} input - what to write and the pre-edit index it may replace.
 * @returns {Promise<{ path: string, hash: string, written: boolean }>} where and whether it landed.
 */
export async function writeChapterQuiz(input = {}) {
  const record = isRecord(input) ? input : {}
  const book = trimOf(record.book)
  const code = trimOf(record.code)
  const dir = chapterQuizDir(record.library, book, code)
  if (dir === '') throw new Error('exercise quiz index: invalid chapter path')
  const candidate = record.index
  if (!isRecord(candidate)
    || candidate.format !== QUIZ_INDEX_FORMAT
    || candidate.version !== QUIZ_INDEX_VERSION
    || candidate.kind !== QUIZ_INDEX_KIND
    || candidate.book !== book || candidate.code !== code
    || !Array.isArray(candidate.groups) || !Array.isArray(candidate.questions)
    || !isRecord(candidate.answers) || !isRecord(candidate.meta) || !isRecord(candidate.scaffolds)) {
    throw new Error('exercise quiz index: invalid index body')
  }
  const normalized = {
    ...candidate,
    orphanAnswers: isRecord(candidate.orphanAnswers) ? candidate.orphanAnswers : {},
    legacy: isRecord(candidate.legacy) ? candidate.legacy : { products: [], unmapped: [], warnings: [] },
  }
  const hash = chapterQuizHash(normalized)
  const path = join(dir, QUIZ_INDEX_NAME)
  // The edited object passed back as `previous` carries the new hash already;
  // read the file instead so a read-modify-write never mistakes itself for the
  // old content and skips.
  const previous = record.previous === undefined || record.previous === candidate
    ? await readChapterQuiz({ library: record.library, book, code })
    : record.previous
  if (isRecord(previous) && chapterQuizHash(previous) === hash) {
    return { path, hash, written: false }
  }
  const payload = { ...normalized, hash }
  const temporary = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  await mkdir(dir, { recursive: true })
  try {
    await writeFile(temporary, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
  return { path, hash, written: true }
}
