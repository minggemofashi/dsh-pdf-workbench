/**
 * One chapter's parsed structure, kept inside the library.
 *
 * A `SourceRecord` is derived data — re-parsing the chapter rebuilds it — but
 * it is *not* rebuild-for-free like `text.md`: a later phase writes it once and
 * reads it on every citation lookup. So it lives beside the other library
 * stores, not under `.pdfdesk/cache/`, which `clearSharedPrefixCache` wipes as
 * a whole tree:
 *
 *   <库根>/.pdfdesk/source/<书>/<章>.json
 *     { format: 1, version: 1, parserVersion, book, code, provider, pdf,
 *       quality, sections, theorems, proofs, figures, tables, updatedAt }
 *
 * The record is produced by `src/host/chapter-source.js`; this module only
 * stores it. Writes are atomic (temp file + rename), a damaged or missing file
 * reads as `null` instead of throwing, and the addressed book/code always wins
 * over whatever the file claims, so a copy cannot answer for another chapter.
 *
 * Schema: `format: 1`; there is no migration yet — a file at another format
 * reads as absent rather than being half-understood.
 *
 * @module dsh-pdf-workbench/stores/source
 */
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

/** On-disk schema version. */
export const SOURCE_FORMAT = 1

/** Record shape version written beside `format`. */
export const SOURCE_VERSION = 1

/** Every kind a theorem-like row may carry; anything else is stored as `thm`. */
// `point` (2026-12-15): a slide/handout page-group "要点" row. It shares the
// theorem table shape (id, page, pageEnd) but is not a printed theorem.
const KINDS = new Set(['thm', 'def', 'lem', 'cor', 'prop', 'ex', 'ax', 'exr', 'point'])

/** One path segment: no separators, no traversal, no drive colon. */
const SEGMENT = /^[^\\/:*?"<>|]{1,200}$/u

/** A chapter code, canonical form. */
const CODE = /^c\d{2,3}$/u

/**
 * A stored section row before validation: any field may be missing or of the
 * wrong type, and every one of them is re-checked below.
 * @typedef {object} StoredSection
 * @property {unknown} [id] - stable id.
 * @property {unknown} [number] - printed number, e.g. `4.1`.
 * @property {unknown} [title] - section title.
 * @property {unknown} [page] - 1-based PDF page.
 * @property {unknown} [order] - order inside the chapter.
 */

/**
 * One validated section row.
 * @typedef {object} Section
 * @property {string} id - stable id.
 * @property {string} number - printed number, e.g. `4.1`.
 * @property {string} title - section title.
 * @property {number} page - 1-based PDF page.
 * @property {number} order - order inside the chapter.
 */

/**
 * A stored theorem row before validation: any field may be missing or of the
 * wrong type, and every one of them is re-checked below.
 * @typedef {object} StoredTheorem
 * @property {unknown} [id] - stable id.
 * @property {unknown} [kind] - theorem-like kind.
 * @property {unknown} [number] - printed number.
 * @property {unknown} [title] - the theorem's name, if it has one.
 * @property {unknown} [page] - 1-based PDF page.
 * @property {unknown} [pageEnd] - last page the statement spans.
 * @property {unknown} [statement] - the statement text.
 * @property {unknown} [proofId] - the proof that belongs to it.
 */

/**
 * One validated theorem row.
 * @typedef {object} Theorem
 * @property {string} id - stable id.
 * @property {string} kind - theorem-like kind; `thm` when unrecognized.
 * @property {string} number - printed number.
 * @property {string} title - the theorem's name, if it has one.
 * @property {number} page - 1-based PDF page.
 * @property {number} pageEnd - last page the statement spans.
 * @property {string} statement - the statement text.
 * @property {string} proofId - the proof that belongs to it.
 */

/**
 * A stored proof step before validation.
 * @typedef {object} StoredProofStep
 * @property {unknown} [page] - 1-based PDF page.
 * @property {unknown} [text] - step text.
 */

/**
 * One validated proof step.
 * @typedef {object} ProofStep
 * @property {number} n - 1-based step number.
 * @property {number} page - 1-based PDF page.
 * @property {string} text - step text.
 */

/**
 * A stored proof row before validation.
 * @typedef {object} StoredProof
 * @property {unknown} [id] - stable id.
 * @property {unknown} [theoremId] - the theorem it proves.
 * @property {unknown} [steps] - the steps.
 */

/**
 * One validated proof row.
 * @typedef {object} Proof
 * @property {string} id - stable id.
 * @property {string} theoremId - the theorem it proves.
 * @property {ProofStep[]} steps - the steps.
 */

/**
 * A stored figure/table placeholder before validation.
 * @typedef {object} StoredPlaceholder
 * @property {unknown} [id] - stable id.
 * @property {unknown} [page] - 1-based PDF page.
 * @property {unknown} [label] - printed label.
 */

/**
 * One validated figure/table placeholder.
 * @typedef {object} Placeholder
 * @property {string} id - stable id.
 * @property {number} page - 1-based PDF page.
 * @property {string} [label] - printed label.
 */

/**
 * A stored PDF identity before validation.
 * @typedef {object} StoredPdf
 * @property {unknown} [size] - bytes.
 * @property {unknown} [mtimeMs] - file mtime, epoch ms.
 * @property {unknown} [pages] - page count.
 */

/**
 * The stored PDF identity.
 * @typedef {object} PdfIdentity
 * @property {number} size - bytes.
 * @property {number} mtimeMs - file mtime, epoch ms.
 * @property {number} pages - page count; 0 when unknown.
 */

/**
 * A stored quality block before validation.
 * @typedef {object} StoredQuality
 * @property {unknown} [chars] - extracted characters.
 * @property {unknown} [pageCount] - pages with text.
 * @property {unknown} [provider] - `text` or `ocr`.
 * @property {unknown} [labelLoss] - whether the PDF's labels were lost.
 * @property {unknown} [warnings] - extraction warnings.
 */

/**
 * The quality block kept beside a source record.
 * @typedef {object} Quality
 * @property {number} chars - extracted characters.
 * @property {number} pageCount - pages with text.
 * @property {'text' | 'ocr'} provider - where the text came from.
 * @property {boolean} labelLoss - whether the PDF's labels were lost.
 * @property {string[]} warnings - extraction warnings.
 */

/**
 * A stored source record before validation: any field may be missing or of the
 * wrong type, and every one of them is re-checked below.
 * @typedef {object} StoredSourceRecord
 * @property {unknown} [format] - on-disk schema version.
 * @property {unknown} [version] - record shape version.
 * @property {unknown} [parserVersion] - the parser generation that wrote it.
 * @property {unknown} [provider] - `text` or `ocr`.
 * @property {StoredPdf} [pdf] - the PDF identity.
 * @property {StoredQuality} [quality] - the quality block.
 * @property {unknown} [sections] - section rows.
 * @property {unknown} [theorems] - theorem rows.
 * @property {unknown} [proofs] - proof rows.
 * @property {unknown} [figures] - figure placeholders.
 * @property {unknown} [tables] - table placeholders.
 * @property {unknown} [definitionScans] - completed model discovery scan stamps.
 * @property {unknown} [updatedAt] - epoch ms.
 */

/**
 * One validated chapter source record.
 * @typedef {object} SourceRecord
 * @property {number} format - on-disk schema version.
 * @property {number} version - record shape version.
 * @property {number} [parserVersion] - the parser generation that wrote it; 0 when the record predates the field.
 * @property {string} book - book id.
 * @property {string} code - chapter code.
 * @property {'text' | 'ocr'} provider - where the text came from.
 * @property {PdfIdentity | null} pdf - the PDF identity.
 * @property {Quality} quality - the quality block.
 * @property {Section[]} sections - section rows.
 * @property {Theorem[]} theorems - theorem rows.
 * @property {Proof[]} proofs - proof rows.
 * @property {Placeholder[]} figures - figure placeholders.
 * @property {Placeholder[]} tables - table placeholders.
 * @property {{ key: string, at: number, added: number }[]} [definitionScans] - bounded scan cache stamps.
 * @property {number} updatedAt - epoch ms.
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
export function libraryRootOf(target) {
  if (typeof target === 'string' && target !== '') return target
  if (target !== null && typeof target === 'object') {
    const entry = /** @type {Record<string, unknown>} */ (target)
    const root = entry.libraryDir
    if (typeof root === 'string' && root !== '') return root
  }
  return ''
}

/**
 * One chapter's source-record file.
 * @param {{ libraryDir: string } | string} target - the active library or its root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {string} the absolute path, or '' when the caller or the ids are unsafe.
 */
export function sourceFile(target, book, code) {
  const root = libraryRootOf(target)
  if (root === '' || !isSegment(book) || !CODE.test(code)) return ''
  const file = join(root, '.pdfdesk', 'source', book, `${code}.json`)
  return isInside(root, file) ? file : ''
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
 * A positive timestamp, or 0 when the value is unusable.
 * @param {unknown} value - candidate.
 * @returns {number} the timestamp.
 */
function stampOf(value) {
  const stamp = Number(value)
  return Number.isFinite(stamp) && stamp > 0 ? stamp : 0
}

/**
 * A parser generation, or 0 when the record was written before the field
 * existed: a caller that needs the current rules must re-parse such a record.
 * @param {unknown} value - candidate.
 * @returns {number} the generation.
 */
function parserVersionOf(value) {
  const version = Number(value)
  return Number.isFinite(version) && version >= 0 ? Math.round(version) : 0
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
 * One section row, or null when it has no usable id.
 * @param {StoredSection} value - stored row.
 * @param {number} index - position in the list.
 * @returns {Section | null} the row.
 */
function sanitizeSection(value, index) {
  if (value === null || typeof value !== 'object') return null
  const id = textOf(value.id)
  if (id === '') return null
  const order = Number(value.order)
  return {
    id,
    number: textOf(value.number),
    title: textOf(value.title),
    page: pageOf(value.page) || 1,
    order: Number.isFinite(order) && order >= 0 ? Math.round(order) : index,
  }
}

/**
 * One theorem row, or null when it has no usable id.
 * @param {StoredTheorem} value - stored row.
 * @returns {Theorem | null} the row.
 */
function sanitizeTheorem(value) {
  if (value === null || typeof value !== 'object') return null
  const id = textOf(value.id)
  if (id === '') return null
  const kind = typeof value.kind === 'string' && KINDS.has(value.kind) ? value.kind : 'thm'
  const page = pageOf(value.page) || 1
  const pageEnd = pageOf(value.pageEnd)
  // Parser v10 stores the owning section for an exercise block as an optional
  // hint (it survives an OCR re-run even when a running header opens on the
  // same page). Dropping it here made the reader rebuild 习题一 into 习题二
  // after restart. Keep a bounded string; old records without it stay valid.
  const sectionId = textOf(value.sectionId).trim().slice(0, 200)
  return {
    id,
    kind,
    number: textOf(value.number),
    title: textOf(value.title),
    page,
    pageEnd: pageEnd >= page ? pageEnd : page,
    statement: textOf(value.statement),
    proofId: textOf(value.proofId),
    ...(sectionId === '' ? {} : { sectionId }),
  }
}

/**
 * One proof row, or null when it has no usable id.
 * @param {StoredProof} value - stored row.
 * @returns {Proof | null} the row.
 */
function sanitizeProof(value) {
  if (value === null || typeof value !== 'object') return null
  const id = textOf(value.id)
  if (id === '') return null
  /** @type {ProofStep[]} */
  const steps = []
  for (const step of Array.isArray(value.steps) ? value.steps : []) {
    if (step === null || typeof step !== 'object') continue
    const stored = /** @type {StoredProofStep} */ (step)
    const text = textOf(stored.text)
    if (text === '') continue
    steps.push({ n: steps.length + 1, page: pageOf(stored.page) || 1, text })
  }
  return { id, theoremId: textOf(value.theoremId), steps }
}

/**
 * One figure/table page-level placeholder.
 * @param {StoredPlaceholder} value - stored row.
 * @returns {Placeholder | null} the row.
 */
function sanitizePlaceholder(value) {
  if (value === null || typeof value !== 'object') return null
  const id = textOf(value.id)
  const page = pageOf(value.page)
  if (id === '' || page === 0) return null
  const label = textOf(value.label)
  return label === '' ? { id, page } : { id, page, label }
}

/**
 * The stored PDF identity, or null.
 * @param {StoredPdf | undefined} value - stored value.
 * @returns {PdfIdentity | null} the identity.
 */
function sanitizePdf(value) {
  if (value === null || typeof value !== 'object') return null
  const size = Number(value.size)
  const mtimeMs = Number(value.mtimeMs)
  const pages = Math.round(Number(value.pages))
  if (!Number.isFinite(size) || !Number.isFinite(mtimeMs)) return null
  return { size, mtimeMs, pages: Number.isFinite(pages) && pages > 0 ? pages : 0 }
}

/**
 * The stored quality block, keeping only the five agreed fields.
 * @param {StoredQuality | undefined} value - stored value.
 * @returns {Quality} the block.
 */
function sanitizeQuality(value) {
  const source = /** @type {StoredQuality} */ (value !== null && typeof value === 'object' ? value : {})
  const chars = Number(source.chars)
  const pageCount = Number(source.pageCount)
  /** @type {string[]} */
  const warnings = []
  for (const warning of Array.isArray(source.warnings) ? source.warnings : []) {
    const text = textOf(warning)
    if (text !== '' && !warnings.includes(text)) warnings.push(text)
  }
  return {
    chars: Number.isFinite(chars) && chars > 0 ? Math.round(chars) : 0,
    pageCount: Number.isFinite(pageCount) && pageCount > 0 ? Math.round(pageCount) : 0,
    provider: source.provider === 'ocr' ? 'ocr' : 'text',
    labelLoss: source.labelLoss === true,
    warnings,
  }
}

/**
 * Keep bounded, well-formed completion stamps of paragraph-definition scans.
 * These are only a cache hint; a damaged or oversized list is simply ignored.
 * @param {unknown} value - stored scan stamps.
 * @returns {{ key: string, at: number, added: number }[]} usable stamps.
 */
function sanitizeDefinitionScans(value) {
  const rows = []
  const seen = new Set()
  for (const item of Array.isArray(value) ? value : []) {
    if (item === null || typeof item !== 'object') continue
    const key = typeof item.key === 'string' && /^[0-9a-f]{64}$/u.test(item.key) ? item.key : ''
    const at = stampOf(item.at)
    const added = Number.isFinite(Number(item.added)) ? Math.max(0, Math.round(Number(item.added))) : 0
    if (key === '' || at === 0 || seen.has(key)) continue
    seen.add(key)
    rows.push({ key, at, added })
  }
  return rows.slice(-12)
}

/**
 * Keep the agreed fields of one record, dropping anything else. The book and
 * code are the ones the file was addressed by, never the ones it claims.
 * @param {StoredSourceRecord} record - parsed JSON.
 * @param {string} book - addressed book.
 * @param {string} code - addressed chapter.
 * @returns {SourceRecord} the sanitized record.
 */
function sanitizeRecord(record, book, code) {
  /**
   * @param {keyof StoredSourceRecord} key - a stored row list.
   */
  function list(key) {
    const value = record[key]
    return Array.isArray(value) ? value : []
  }
  const scans = sanitizeDefinitionScans(record.definitionScans)
  return {
    format: SOURCE_FORMAT,
    version: SOURCE_VERSION,
    parserVersion: parserVersionOf(record.parserVersion),
    book,
    code,
    provider: record.provider === 'ocr' ? 'ocr' : 'text',
    pdf: sanitizePdf(record.pdf),
    quality: sanitizeQuality(record.quality),
    sections: list('sections').map(sanitizeSection).filter(section => section !== null),
    theorems: list('theorems').map(sanitizeTheorem).filter(theorem => theorem !== null),
    proofs: list('proofs').map(sanitizeProof).filter(proof => proof !== null),
    figures: list('figures').map(sanitizePlaceholder).filter(placeholder => placeholder !== null),
    tables: list('tables').map(sanitizePlaceholder).filter(placeholder => placeholder !== null),
    ...(scans.length === 0 ? {} : { definitionScans: scans }),
    updatedAt: stampOf(record.updatedAt),
  }
}

/**
 * Read one chapter's source record.
 * @param {{ libraryDir: string } | string} target - the active library or its root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<SourceRecord | null>} the record, or null when absent/damaged/unsupported.
 */
export async function readSource(target, book, code) {
  const file = sourceFile(target, book, code)
  if (file === '') return null
  let parsed
  try {
    parsed = JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  if (Number(parsed.format) !== SOURCE_FORMAT) return null
  return sanitizeRecord(parsed, book, code)
}

/**
 * Write one chapter's source record atomically.
 * @param {{ libraryDir: string } | string} target - the active library or its root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {unknown} record - a `format: 1` record (`buildSourceRecord` output).
 * @returns {Promise<SourceRecord>} the record as stored.
 */
export async function writeSource(target, book, code, record) {
  const file = sourceFile(target, book, code)
  if (file === '') throw new Error('书或章不合法')
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error('章节源记录不合法')
  }
  const stored = /** @type {StoredSourceRecord} */ (record)
  if (stored.format !== SOURCE_FORMAT) {
    throw new Error(`章节源格式必须是 ${SOURCE_FORMAT}`)
  }
  const payload = sanitizeRecord(stored, book, code)
  payload.updatedAt = stampOf(stored.updatedAt) || Date.now()
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  await rename(temporary, file)
  return payload
}

/**
 * Forget one chapter's source record. A missing file is not an error: the
 * caller asked for the derived data to be gone, and it is.
 * @param {{ libraryDir: string } | string} target - the active library or its root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<boolean>} true when a file was removed.
 */
export async function clearSource(target, book, code) {
  const file = sourceFile(target, book, code)
  if (file === '') return false
  try {
    await unlink(file)
    return true
  } catch (error) {
    const failure = /** @type {Error & { code?: string }} */ (error)
    if (failure !== null && typeof failure === 'object' && failure.code === 'ENOENT') return false
    throw error
  }
}
