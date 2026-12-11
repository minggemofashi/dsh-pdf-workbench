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
 *     { format: 1, version: 1, book, code, provider, pdf, quality,
 *       sections, theorems, proofs, figures, tables, updatedAt }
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
const KINDS = new Set(['thm', 'def', 'lem', 'cor', 'prop', 'ex', 'ax', 'exr'])

/** One path segment: no separators, no traversal, no drive colon. */
const SEGMENT = /^[^\\/:*?"<>|]{1,200}$/u

/** A chapter code, canonical form. */
const CODE = /^c\d{2,3}$/u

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
    const root = target.libraryDir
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
 * @param {unknown} value - stored row.
 * @param {number} index - position in the list.
 * @returns {object | null} the row.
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
 * @param {unknown} value - stored row.
 * @returns {object | null} the row.
 */
function sanitizeTheorem(value) {
  if (value === null || typeof value !== 'object') return null
  const id = textOf(value.id)
  if (id === '') return null
  const kind = KINDS.has(value.kind) ? value.kind : 'thm'
  const page = pageOf(value.page) || 1
  const pageEnd = pageOf(value.pageEnd)
  return {
    id,
    kind,
    number: textOf(value.number),
    title: textOf(value.title),
    page,
    pageEnd: pageEnd >= page ? pageEnd : page,
    statement: textOf(value.statement),
    proofId: textOf(value.proofId),
  }
}

/**
 * One proof row, or null when it has no usable id.
 * @param {unknown} value - stored row.
 * @returns {object | null} the row.
 */
function sanitizeProof(value) {
  if (value === null || typeof value !== 'object') return null
  const id = textOf(value.id)
  if (id === '') return null
  const steps = []
  for (const step of Array.isArray(value.steps) ? value.steps : []) {
    if (step === null || typeof step !== 'object') continue
    const text = textOf(step.text)
    if (text === '') continue
    steps.push({ n: steps.length + 1, page: pageOf(step.page) || 1, text })
  }
  return { id, theoremId: textOf(value.theoremId), steps }
}

/**
 * One figure/table page-level placeholder.
 * @param {unknown} value - stored row.
 * @returns {object | null} the row.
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
 * @param {unknown} value - stored value.
 * @returns {{ size: number, mtimeMs: number, pages: number } | null} the identity.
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
 * @param {unknown} value - stored value.
 * @returns {{ chars: number, pageCount: number, provider: string, labelLoss: boolean, warnings: string[] }} the block.
 */
function sanitizeQuality(value) {
  const source = value !== null && typeof value === 'object' ? value : {}
  const chars = Number(source.chars)
  const pageCount = Number(source.pageCount)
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
 * Keep the agreed fields of one record, dropping anything else. The book and
 * code are the ones the file was addressed by, never the ones it claims.
 * @param {object} record - parsed JSON.
 * @param {string} book - addressed book.
 * @param {string} code - addressed chapter.
 * @returns {object} the sanitized record.
 */
function sanitizeRecord(record, book, code) {
  const list = key => (Array.isArray(record[key]) ? record[key] : [])
  return {
    format: SOURCE_FORMAT,
    version: SOURCE_VERSION,
    book,
    code,
    provider: record.provider === 'ocr' ? 'ocr' : 'text',
    pdf: sanitizePdf(record.pdf),
    quality: sanitizeQuality(record.quality),
    sections: list('sections').map(sanitizeSection).filter(Boolean),
    theorems: list('theorems').map(sanitizeTheorem).filter(Boolean),
    proofs: list('proofs').map(sanitizeProof).filter(Boolean),
    figures: list('figures').map(sanitizePlaceholder).filter(Boolean),
    tables: list('tables').map(sanitizePlaceholder).filter(Boolean),
    updatedAt: stampOf(record.updatedAt),
  }
}

/**
 * Read one chapter's source record.
 * @param {{ libraryDir: string } | string} target - the active library or its root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<object | null>} the record, or null when absent/damaged/unsupported.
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
 * @param {object} record - a `format: 1` record (`buildSourceRecord` output).
 * @returns {Promise<object>} the record as stored.
 */
export async function writeSource(target, book, code, record) {
  const file = sourceFile(target, book, code)
  if (file === '') throw new Error('书或章不合法')
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error('章节源记录不合法')
  }
  if (record.format !== SOURCE_FORMAT) {
    throw new Error(`章节源格式必须是 ${SOURCE_FORMAT}`)
  }
  const payload = sanitizeRecord(record, book, code)
  payload.updatedAt = stampOf(record.updatedAt) || Date.now()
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
    if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return false
    throw error
  }
}
