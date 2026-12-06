/**
 * Which session produced each chapter product.
 *
 * The artifact folder is a directory scan: a file's name says what it is, not
 * who wrote it. This store is the "who" — one record per product stem, shared
 * by `<stem>.md` and `<stem>.pdf`. `article_pdf` writes the record when a
 * product is published; the artifact section groups products by these records,
 * and a product with no record is shown as legacy (来源未记录).
 *
 * Stored inside the library so it travels with the books:
 *
 *   <库根>/.pdfdesk/products/<书>/<章>.json
 *     { format, book, code, products: { <stem>: { sessionId, title, mode,
 *       createdAt, updatedAt } } }
 *
 * The first writer is the creator and keeps that role; a later rewrite only
 * moves `updatedAt`, so "来由" never silently becomes "last touched by".
 *
 * Schema: `format: 1`, atomic write, a damaged file reads as empty.
 *
 * @module dsh-pdf-workbench/stores/products
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** On-disk schema version. */
export const PRODUCTS_FORMAT = 1

/** Products kept per chapter; a chapter with more is already extraordinary. */
export const MAX_PRODUCTS = 500

/** A chapter code, canonical form. */
const CODE = /^c\d{2,3}$/

/** One path segment: no separators, no traversal, no drive colon. */
const SEGMENT = /^[^\\/:*?"<>|]{1,200}$/

/** A session id: the only shape this store accepts. */
const SESSION_ID = /^[\w-]{1,80}$/

/** Modes a chapter groups its sessions by. Keep this in step with ALL_MODES. */
const MODES = new Set(['general', 'extract', 'qa', 'exercise', 'guide'])

/** Longest accepted stem and session title. */
const MAX_TITLE = 200

/**
 * Whether a value can be one directory segment.
 * @param {unknown} value - candidate.
 * @returns {boolean} true when safe.
 */
function isSegment(value) {
  return typeof value === 'string' && SEGMENT.test(value) && value !== '.' && value !== '..'
}

/**
 * One chapter's product-provenance file.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {string} absolute path.
 */
export function productsFile(libraryDir, book, code) {
  return join(libraryDir, '.pdfdesk', 'products', book, `${code}.json`)
}

/**
 * Keep one stored record if it is usable.
 * @param {unknown} value - stored record.
 * @returns {{ sessionId: string, title: string, mode: string, createdAt: number, updatedAt: number } | null} the record.
 */
function sanitizeRecord(value) {
  if (value === null || typeof value !== 'object') return null
  const sessionId = typeof value.sessionId === 'string' && SESSION_ID.test(value.sessionId) ? value.sessionId : ''
  if (sessionId === '') return null
  const createdAt = Number(value.createdAt)
  const updatedAt = Number(value.updatedAt)
  const created = Number.isFinite(createdAt) && createdAt > 0 ? createdAt : Date.now()
  const updated = Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : created
  return {
    sessionId,
    title: typeof value.title === 'string' ? value.title.trim().slice(0, MAX_TITLE) : '',
    mode: typeof value.mode === 'string' && MODES.has(value.mode) ? value.mode : '',
    createdAt: created,
    updatedAt: updated,
  }
}

/**
 * Read one chapter's provenance records; anything damaged reads as empty.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<{ format: number, products: Record<string, object> }>} the records.
 */
export async function readProducts(libraryDir, book, code) {
  const empty = { format: PRODUCTS_FORMAT, products: {} }
  if (!isSegment(book) || !CODE.test(code)) return empty
  let parsed = null
  try {
    parsed = JSON.parse(await readFile(productsFile(libraryDir, book, code), 'utf8'))
  } catch {
    return empty
  }
  const raw = parsed !== null && typeof parsed === 'object' && parsed.products !== null && typeof parsed.products === 'object'
    ? parsed.products
    : {}
  const products = {}
  for (const [stem, value] of Object.entries(raw)) {
    if (!isSegment(stem)) continue
    const record = sanitizeRecord(value)
    if (record !== null) products[stem] = record
  }
  return { format: PRODUCTS_FORMAT, products }
}

/**
 * Persist one chapter's records atomically.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {Record<string, object>} products - records to write.
 * @returns {Promise<void>} when the rename landed.
 */
async function writeProducts(libraryDir, book, code, products) {
  const target = productsFile(libraryDir, book, code)
  await mkdir(dirname(target), { recursive: true })
  const temporary = `${target}.${process.pid}.tmp`
  const body = { format: PRODUCTS_FORMAT, book, code, products }
  await writeFile(temporary, `${JSON.stringify(body, null, 2)}\n`, 'utf8')
  await rename(temporary, target)
}

/** The tail of the write chain: two sessions publishing at once must not lose a record. */
let writeQueue = Promise.resolve()

/**
 * Run one read-modify-write after the previous one.
 * @template T
 * @param {() => Promise<T>} task - the write.
 * @returns {Promise<T>} its result.
 */
function serial(task) {
  const run = writeQueue.then(task, task)
  writeQueue = run.then(() => undefined, () => undefined)
  return run
}

/**
 * Record that a session published (or rewrote) one product.
 *
 * The first writer keeps `createdAt` and stays the creator; a later write only
 * moves `updatedAt`. A record with no usable session id is ignored.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {{ stem: string, sessionId: string, title?: string, mode?: string }} entry - what was published and by whom.
 * @returns {Promise<object | null>} the stored record, or null when refused.
 */
export function recordProduct(libraryDir, book, code, entry) {
  return serial(async () => {
    if (!isSegment(book) || !CODE.test(code)) return null
    const input = entry !== null && typeof entry === 'object' ? entry : {}
    const stem = typeof input.stem === 'string' ? input.stem.trim().slice(0, MAX_TITLE) : ''
    if (stem === '' || !isSegment(stem)) return null
    const record = sanitizeRecord({ ...input, createdAt: Date.now(), updatedAt: Date.now() })
    if (record === null) return null
    // A traced legacy product should sit at the time its file was written, not
    // at the time the record was recovered.
    const stamp = Number(input.at)
    const created = Number.isFinite(stamp) && stamp > 0 ? stamp : record.createdAt
    record.createdAt = created
    record.updatedAt = Math.max(created, record.updatedAt)
    const current = await readProducts(libraryDir, book, code)
    const previous = current.products[stem]
    const products = {
      ...current.products,
      [stem]: previous === undefined
        ? record
        : { ...previous, updatedAt: record.updatedAt, title: record.title === '' ? previous.title : record.title, mode: record.mode === '' ? previous.mode : record.mode },
    }
    // Keep the newest records when a chapter somehow exceeds the cap.
    const entries = Object.entries(products)
    const kept = entries.length > MAX_PRODUCTS
      ? Object.fromEntries(entries.sort((left, right) => Number(right[1].updatedAt) - Number(left[1].updatedAt)).slice(0, MAX_PRODUCTS))
      : products
    await writeProducts(libraryDir, book, code, kept)
    return kept[stem]
  })
}

/**
 * Forget one product (its last file was deleted).
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {string} stem - product stem.
 * @returns {Promise<boolean>} whether a record was removed.
 */
export function forgetProduct(libraryDir, book, code, stem) {
  return serial(async () => {
    if (!isSegment(book) || !CODE.test(code) || !isSegment(stem)) return false
    const current = await readProducts(libraryDir, book, code)
    if (current.products[stem] === undefined) return false
    const next = { ...current.products }
    delete next[stem]
    await writeProducts(libraryDir, book, code, next)
    return true
  })
}
