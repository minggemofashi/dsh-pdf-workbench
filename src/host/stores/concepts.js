/**
 * Per-book concept ledger: what the reader knows, has seen, or never met.
 *
 * The ledger exists so an answer can start at the reader's real level instead of
 * re-explaining a chapter that has already been read, or assuming a concept that
 * was never introduced. It stays deliberately small: three states, a name, the
 * chapter it first appeared in, and the evidence that produced the state.
 *
 * Stored inside the library so it travels with the book:
 *
 *   <库根>/.pdfdesk/concepts/<书>.json
 *     { format, book, concepts: [{ name, chapter, state, evidence: [{ sessionId, kind, at }], updatedAt }] }
 *
 * Three states: `known` (会), `shaky` (看过但虚), `unknown` (没学过). Two writers,
 * neither of which costs an extra model call: the `concept_mark` tool records
 * what an answer covered (`shaky`), and the reader's buttons record the reader's
 * own verdict — 「看不懂」 writes `unknown`, 「懂了」 writes `known`.
 *
Schema: `format: 1`, `{ book, concepts: [{ name, state, seenAt, … }] }`, one ledger per book under `.pdfdesk/concepts/<书>.json`.
 *
 * @module dsh-pdf-workbench/stores/concepts
 */
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** On-disk schema version. */
export const CONCEPTS_FORMAT = 1

/** Concepts kept per book: a map of the book, not a textbook glossary. */
export const MAX_CONCEPTS = 400

/** Longest accepted concept name. */
export const MAX_NAME = 80

/** Evidence entries kept per concept. */
export const MAX_EVIDENCE = 20

/** The most concepts one `concept_mark` call may record. */
export const MAX_MARK = 3

/** What one button press may flip at once. */
export const MAX_MARK_NAMES = 8

/** The three states, ordered from known to unknown. */
export const CONCEPT_STATES = ['known', 'shaky', 'unknown']

/** One path segment: no separators, no traversal, no drive colon. */
const SEGMENT = /^[^\\/:*?"<>|]{1,200}$/

/** A chapter code, canonical form. */
const CODE = /^c\d{2,3}$/

/** A session id, as the harness writes it. */
const SESSION = /^[A-Za-z0-9._-]{1,200}$/

/**
 * A stored evidence entry before validation: any field may be missing or of the
 * wrong type, and every one of them is re-checked below.
 * @typedef {object} StoredEvidence
 * @property {unknown} [sessionId] - the session that produced the evidence.
 * @property {unknown} [kind] - `user` for the reader's own verdict, `answer` otherwise.
 * @property {unknown} [at] - epoch ms.
 */

/**
 * One validated evidence entry.
 * @typedef {object} Evidence
 * @property {string} sessionId - the session that produced the evidence.
 * @property {'user' | 'answer'} kind - who produced it.
 * @property {number} at - epoch ms.
 */

/**
 * A stored concept before validation: any field may be missing or of the wrong
 * type, and every one of them is re-checked below.
 * @typedef {object} StoredConcept
 * @property {unknown} [name] - the concept's name.
 * @property {unknown} [chapter] - the chapter it first appeared in.
 * @property {unknown} [state] - `known`, `shaky`, or `unknown`.
 * @property {StoredEvidence[]} [evidence] - why the ledger says so.
 * @property {unknown} [updatedAt] - epoch ms.
 */

/**
 * One validated concept.
 * @typedef {object} Concept
 * @property {string} name - the concept's name.
 * @property {string} chapter - the chapter it first appeared in.
 * @property {string} state - `known`, `shaky`, or `unknown`.
 * @property {Evidence[]} evidence - why the ledger says so.
 * @property {number} updatedAt - epoch ms.
 */

/**
 * One `{ name, state? }` item a writer asked to record, before validation.
 * @typedef {object} MarkEntry
 * @property {unknown} [name] - the concept's name.
 * @property {unknown} [state] - the proposed state.
 */

/**
 * Whether a value can be one directory segment.
 * @param {unknown} value - candidate.
 * @returns {boolean} true when safe.
 */
function isSegment(value) {
  return typeof value === 'string' && SEGMENT.test(value) && value !== '.' && value !== '..'
}

/**
 * The ledger file of one book.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @returns {string} absolute path.
 */
export function conceptsFile(libraryDir, book) {
  return join(libraryDir, '.pdfdesk', 'concepts', `${book}.json`)
}

/**
 * Normalize a concept name: one line, trimmed, capped. Case is preserved so the
 * book's own spelling shows in the ledger; matching ignores case.
 * @param {unknown} value - proposed name.
 * @returns {string} the name, or '' when unusable.
 */
export function cleanName(value) {
  if (typeof value !== 'string') return ''
  const text = value.replace(/\s+/gu, ' ').trim()
  if (text === '') return ''
  return text.slice(0, MAX_NAME)
}

/**
 * The key two spellings of one concept share.
 * @param {string} name - a clean name.
 * @returns {string} lower-case, whitespace-free key.
 */
function nameKey(name) {
  return name.toLowerCase().replace(/\s+/gu, '')
}

/**
 * Keep one state, defaulting to `shaky`.
 * @param {string} value - proposed state.
 * @param {string} [fallback] - state when unusable.
 * @returns {string} a state.
 */
function cleanState(value, fallback = 'shaky') {
  return CONCEPT_STATES.includes(value) ? value : fallback
}

/**
 * Keep one evidence entry.
 * @param {StoredEvidence} value - stored entry.
 * @returns {Evidence | null} the entry, or null when unusable.
 */
function cleanEvidence(value) {
  if (value === null || typeof value !== 'object') return null
  const sessionId = typeof value.sessionId === 'string' && SESSION.test(value.sessionId) ? value.sessionId : ''
  if (sessionId === '') return null
  const kind = value.kind === 'user' ? 'user' : 'answer'
  const stamp = Number(value.at)
  return { sessionId, kind, at: Number.isFinite(stamp) && stamp > 0 ? stamp : Date.now() }
}

/**
 * Keep one stored concept.
 * @param {StoredConcept} value - stored entry.
 * @returns {Concept | null} the concept, or null when unusable.
 */
function sanitizeConcept(value) {
  if (value === null || typeof value !== 'object') return null
  const name = cleanName(value.name)
  if (name === '') return null
  const chapter = typeof value.chapter === 'string' && CODE.test(value.chapter) ? value.chapter : ''
  const evidence = []
  for (const entry of Array.isArray(value.evidence) ? value.evidence : []) {
    const clean = cleanEvidence(entry)
    if (clean === null) continue
    evidence.push(clean)
    if (evidence.length >= MAX_EVIDENCE) break
  }
  const stamp = Number(value.updatedAt)
  return {
    name,
    chapter,
    state: cleanState(/** @type {string} */ (value.state)),
    evidence,
    updatedAt: Number.isFinite(stamp) && stamp > 0 ? stamp : Date.now(),
  }
}

/**
 * Read one book's ledger.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @returns {Promise<{ format: number, book: string, concepts: Concept[] }>} the ledger (empty when absent).
 */
export async function readConcepts(libraryDir, book) {
  if (!isSegment(book)) return { format: CONCEPTS_FORMAT, book: '', concepts: [] }
  let parsed = null
  try {
    parsed = JSON.parse(await readFile(conceptsFile(libraryDir, book), 'utf8'))
  } catch {
    return { format: CONCEPTS_FORMAT, book, concepts: [] }
  }
  const raw = parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.concepts) ? parsed.concepts : []
  const concepts = []
  const seen = new Set()
  for (const value of raw) {
    const concept = sanitizeConcept(value)
    if (concept === null) continue
    const key = nameKey(concept.name)
    if (seen.has(key)) continue
    seen.add(key)
    concepts.push(concept)
    if (concepts.length >= MAX_CONCEPTS) break
  }
  return { format: CONCEPTS_FORMAT, book, concepts }
}

/**
 * Write one book's ledger atomically.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {Concept[]} concepts - the ledger to keep.
 * @returns {Promise<void>} resolves once the file is in place.
 */
async function persist(libraryDir, book, concepts) {
  if (!isSegment(book)) throw new Error('书 id 不合法')
  const target = conceptsFile(libraryDir, book)
  if (concepts.length === 0) {
    await writeFile(target, `${JSON.stringify({ format: CONCEPTS_FORMAT, book, concepts: [] }, null, 2)}\n`, 'utf8')
    return
  }
  await mkdir(dirname(target), { recursive: true })
  const temporary = `${target}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify({ format: CONCEPTS_FORMAT, book, concepts }, null, 2)}\n`, 'utf8')
  await rename(temporary, target)
}

/**
 * The reader's own verdict: 会 (`known`), 会一些但还不熟 (`shaky`), or 没学过
 * (`unknown`). Anything else is treated as `unknown`, which is what the
 * 「看不懂」 button has always written.
 * @param {unknown} value - proposed state.
 * @returns {'known' | 'shaky' | 'unknown'} the verdict to store.
 */
function userState(value) {
  if (value === 'known') return 'known'
  if (value === 'shaky') return 'shaky'
  return 'unknown'
}

/**
 * Record concepts one answer covered, or record the reader's own verdict.
 *
 * A `concept_mark` call passes `kind: 'answer'` (the state defaults to `shaky`
 * and never downgrades `known`); the reader's buttons pass `kind: 'user'`, whose
 * state (`known` or `unknown`) always wins.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {MarkEntry[]} entries - `{ name, state? }` items.
 * @param {{ sessionId: string, kind?: 'answer' | 'user' }} evidence - where the mark came from.
 * @returns {Promise<{ book: string, marked: { name: string, state: string }[] }>} what was stored.
 */
export async function markConcepts(libraryDir, book, code, entries, evidence) {
  if (!isSegment(book)) throw new Error('书 id 不合法')
  const cleanCode = typeof code === 'string' && CODE.test(code) ? code : ''
  if (cleanCode === '') throw new Error('章不合法')
  const sessionId = typeof evidence?.sessionId === 'string' && SESSION.test(evidence.sessionId) ? evidence.sessionId : ''
  if (sessionId === '') throw new Error('会话 id 不合法')
  /** @type {'user' | 'answer'} */
  const kind = evidence.kind === 'user' ? 'user' : 'answer'
  const wanted = []
  const seen = new Set()
  for (const entry of Array.isArray(entries) ? entries : []) {
    const name = cleanName(entry?.name)
    if (name === '') continue
    const key = nameKey(name)
    if (seen.has(key)) continue
    seen.add(key)
    const state = kind === 'user' ? userState(entry?.state) : cleanState(/** @type {string} */ (entry?.state))
    wanted.push({ name, state })
    if (wanted.length >= (kind === 'user' ? MAX_MARK_NAMES : MAX_MARK)) break
  }
  if (wanted.length === 0) throw new Error('没有可记录的概念')
  const record = await readConcepts(libraryDir, book)
  const now = Date.now()
  const index = new Map(record.concepts.map((concept, position) => [nameKey(concept.name), position]))
  const marked = []
  for (const item of wanted) {
    const key = nameKey(item.name)
    const position = index.get(key)
    if (position === undefined) {
      const concept = {
        name: item.name,
        chapter: cleanCode,
        state: item.state,
        evidence: [{ sessionId, kind, at: now }],
        updatedAt: now,
      }
      record.concepts.push(concept)
      index.set(key, record.concepts.length - 1)
      marked.push({ name: concept.name, state: concept.state })
      continue
    }
    const concept = record.concepts[position]
    // The reader's own verdict is sticky: a later answer about the same concept
    // adds evidence but never talks the ledger out of `unknown` or `known`.
    const state = kind === 'user'
      ? item.state
      : (concept.state === 'known' || concept.state === 'unknown' ? concept.state : item.state)
    concept.state = state
    concept.updatedAt = now
    concept.evidence = [{ sessionId, kind, at: now }, ...concept.evidence].slice(0, MAX_EVIDENCE)
    if (concept.chapter === '') concept.chapter = cleanCode
    marked.push({ name: concept.name, state })
  }
  await persist(libraryDir, book, record.concepts)
  return { book, marked }
}

/**
 * Forget concepts the ledger recorded by mistake.
 *
 * `concept_mark` only ever adds: a wrong name (a typo, or a concept the answer
 * never actually covered) stayed in the ledger forever, and the only remedy was
 * to mark another one. Removal is by name, matched the way the ledger already
 * matches (`cleanName` + `nameKey`), and the write stays atomic.
 *
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string[]} names - names to drop; unknown names are ignored.
 * @returns {Promise<{ book: string, removed: string[] }>} the names that were actually dropped.
 */
export async function unmarkConcepts(libraryDir, book, names) {
  if (!isSegment(book)) throw new Error('书 id 不合法')
  const wanted = new Set()
  for (const raw of Array.isArray(names) ? names : []) {
    const name = cleanName(raw)
    if (name !== '') wanted.add(nameKey(name))
  }
  if (wanted.size === 0) return { book, removed: [] }
  const record = await readConcepts(libraryDir, book)
  const removed = []
  const kept = []
  for (const concept of record.concepts) {
    if (wanted.has(nameKey(concept.name))) {
      removed.push(concept.name)
      continue
    }
    kept.push(concept)
  }
  if (removed.length > 0) await persist(libraryDir, book, kept)
  return { book, removed }
}

/**
 * One chapter's concepts, newest evidence first.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<{ format: number, book: string, code: string, concepts: Concept[] }>} the chapter's concepts.
 */
export async function chapterConcepts(libraryDir, book, code) {
  const record = await readConcepts(libraryDir, book)
  const target = typeof code === 'string' && CODE.test(code) ? code : ''
  const concepts = record.concepts
    .filter(concept => target === '' || concept.chapter === target)
    .sort((left, right) => right.updatedAt - left.updatedAt)
  return { format: CONCEPTS_FORMAT, book: record.book, code: target, concepts }
}

/**
 * Concepts one session has recorded, across the active library's books.
 *
 * The 「看不懂」 button only knows the session, so this scans the ledger folder:
 * a library has a handful of books and each file is small.
 * @param {string} libraryDir - library root.
 * @param {string} sessionId - the session.
 * @returns {Promise<{ book: string, code: string, items: { name: string, state: string, chapter: string, at: number }[] }>} what the session covered.
 */
export async function sessionConcepts(libraryDir, sessionId) {
  if (typeof sessionId !== 'string' || !SESSION.test(sessionId)) return { book: '', code: '', items: [] }
  const dir = join(libraryDir, '.pdfdesk', 'concepts')
  const books = await readdir(dir).catch(() => [])
  const items = []
  let book = ''
  let code = ''
  let newest = 0
  for (const name of books) {
    if (!name.toLowerCase().endsWith('.json')) continue
    const candidate = name.slice(0, -5)
    const record = await readConcepts(libraryDir, candidate)
    for (const concept of record.concepts) {
      const own = concept.evidence.filter(entry => entry.sessionId === sessionId)
      if (own.length === 0) continue
      const at = Math.max(...own.map(entry => entry.at))
      if (book === '' || at > newest) {
        book = candidate
        newest = at
      }
      if (code === '' && concept.chapter !== '') code = concept.chapter
      items.push({ name: concept.name, state: concept.state, at, chapter: concept.chapter })
    }
  }
  items.sort((left, right) => right.at - left.at)
  return {
    book,
    code,
    items: items.slice(0, MAX_MARK_NAMES).map(({ name, state, chapter, at }) => ({ name, state, chapter, at })),
  }
}
