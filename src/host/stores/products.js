/**
 * The product catalogue: one `ProductRecord` per produced product.
 *
 * The artifact folder is a directory scan: a file's name says what it is, not
 * who wrote it. This store is the "who" plus the product's identity — one
 * record per product stem, shared by `<stem>.md` and `<stem>.pdf`, and the
 * `book|code|stem` id the product's ink is keyed by.
 *
 * Stored inside the library so it travels with the books:
 *
 *   <库根>/.pdfdesk/products/<书>/<章>.json
 *     { format: 2, book, code, products: { <stem>: ProductRecord } }
 *
 * A `ProductRecord` is the frozen P2 contract (`docs` outside the repo,
 * 2026-12-09 §3.2):
 *
 *   { id, stem, book, code, files: [{ name, kind }],
 *     source: { sessionId, mode }, createdAt, updatedAt }
 *
 *     id       `book|code|stem`; the middle segment of the ink key
 *              `product:<id>:<page>`. Recomputed on every read and write — an
 *              id on disk is a cache, never trusted.
 *     files    the formats that exist right now, `md` / `pdf` / `html` /
 *              `image` / `office`. Empty means "not recorded": 2.1 publishers
 *              pass provenance only, and 2.2 fills the list from the directory
 *              scan (the folder stays the authority; `files` is a snapshot).
 *     source   the session that first published it. The first writer stays the
 *              creator, so "来由" never silently becomes "last touched by".
 *     title    legacy display cache (the publishing session's title). P3
 *              SessionRecord owns session titles; this survives only until the
 *              product section reads them from the session index.
 *
 * Schema: `format: 2`, atomic write, a damaged file reads as empty. Format 1
 * (`{ sessionId, title, mode, createdAt, updatedAt }` per stem) is adapted on
 * read, and nothing on disk is moved, renamed or rewritten by a read.
 *
 * @module dsh-pdf-workbench/stores/products
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'

/** On-disk schema version. 1 = flat provenance rows, 2 = `ProductRecord`. */
export const PRODUCTS_FORMAT = 2

/** Products kept per chapter; a chapter with more is already extraordinary. */
export const MAX_PRODUCTS = 500

/** Files one product may list; a stem with more files is a folder, not a product. */
const MAX_FILES = 50

/** A chapter code, canonical form. */
const CODE = /^c\d{2,3}$/

/** One path segment: no separators, no traversal, no drive colon, no id bar. */
const SEGMENT = /^[^\\/:*?"<>|]{1,200}$/

/** A session id: the only shape this store accepts. */
const SESSION_ID = /^[\w-]{1,80}$/

/** Modes a chapter groups its sessions by. Keep this in step with ALL_MODES. */
const MODES = new Set(['general', 'extract', 'qa', 'exercise', 'guide'])

/** Longest accepted stem or session title. */
const MAX_TITLE = 200

/** Picture formats a product may carry (contract kind `image`). */
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'])

/** Word documents a product may carry (contract kind `office`). */
const OFFICE_EXTENSIONS = new Set(['doc', 'docx'])

/**
 * A stored product file before validation: any field may be missing or of the
 * wrong type, and every one of them is re-checked below.
 * @typedef {object} StoredProductFile
 * @property {unknown} [name] - file name.
 */

/**
 * One validated product file.
 * @typedef {object} ProductFile
 * @property {string} name - file name.
 * @property {string} kind - contract kind (`md` / `pdf` / `html` / `image` / `office`).
 */

/**
 * A stored source block before validation.
 * @typedef {object} StoredProductSource
 * @property {unknown} [sessionId] - the session that published it.
 * @property {unknown} [mode] - the session mode.
 */

/**
 * The session that first published a product.
 * @typedef {object} ProductSource
 * @property {string} sessionId - the session that published it; '' when unknown.
 * @property {string} mode - the session mode; '' when unknown.
 */

/**
 * A stored product row before validation: any field may be missing or of the
 * wrong type, and every one of them is re-checked below.
 * @typedef {object} StoredProduct
 * @property {unknown} [id] - `book|code|stem`, as the caller sent it.
 * @property {unknown} [stem] - product stem.
 * @property {unknown} [book] - book id.
 * @property {unknown} [code] - chapter code.
 * @property {unknown} [files] - the formats that exist.
 * @property {unknown} [source] - `{ sessionId, mode }`.
 * @property {unknown} [sessionId] - format-1 provenance.
 * @property {unknown} [title] - legacy display title.
 * @property {unknown} [mode] - format-1 provenance.
 * @property {unknown} [at] - trace file time, epoch ms.
 * @property {unknown} [createdAt] - epoch ms.
 * @property {unknown} [updatedAt] - epoch ms.
 */

/**
 * One validated product record (the frozen P2 contract).
 * @typedef {object} ProductRecord
 * @property {string} id - `book|code|stem`, recomputed.
 * @property {string} stem - product stem.
 * @property {string} book - book id.
 * @property {string} code - chapter code.
 * @property {ProductFile[]} files - the formats that exist.
 * @property {ProductSource} source - the session that first published it.
 * @property {number} createdAt - epoch ms.
 * @property {number} updatedAt - epoch ms.
 * @property {string} title - legacy display title.
 */

/**
 * The identity a record or a bare descriptor carries.
 * @typedef {object} ProductIdentity
 * @property {string} book - book id.
 * @property {string} code - chapter code.
 * @property {string} stem - product stem.
 * @property {string} id - `book|code|stem`, or '' when a part is unusable.
 */

/**
 * The pre-P2 flat provenance row.
 * @typedef {object} LegacyProductRow
 * @property {string} sessionId - the session that published it.
 * @property {string} title - the publishing session's title.
 * @property {string} mode - the session mode.
 * @property {number} createdAt - epoch ms.
 * @property {number} updatedAt - epoch ms.
 */

/**
 * One chapter's products file.
 * @typedef {object} ProductsFile
 * @property {number} format - on-disk schema version.
 * @property {string} book - book id.
 * @property {string} code - chapter code.
 * @property {Record<string, ProductRecord>} products - records by stem.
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
 * Whether a value is a plain product file name (not a path, not a dotfile).
 * @param {unknown} value - candidate.
 * @returns {boolean} true when safe.
 */
function isFileName(value) {
  return isSegment(value) && typeof value === 'string' && !value.startsWith('.')
}

/**
 * A usable timestamp, or 0 for "unknown".
 * @param {unknown} value - stored or supplied time.
 * @returns {number} epoch milliseconds, or 0.
 */
function stampOf(value) {
  const stamp = Number(value)
  return Number.isFinite(stamp) && stamp > 0 ? stamp : 0
}

/**
 * One chapter's product file.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {string} absolute path.
 */
export function productsFile(libraryDir, book, code) {
  return join(libraryDir, '.pdfdesk', 'products', book, `${code}.json`)
}

/**
 * The product stem a produced file belongs to (`第一章 笔记.pdf` → `第一章 笔记`).
 * @param {string} name - file name.
 * @returns {string} the stem, possibly empty.
 */
export function productStem(name) {
  return typeof name === 'string' ? name.replace(/\.[^.]+$/u, '') : ''
}

/**
 * The contract kind of one produced file. This is the product vocabulary
 * (`md` / `pdf` / `html` / `image` / `office`), deliberately not the listing's
 * display kind: a record says what a file *is*, the listing says how to draw a
 * badge. `html` is the generated document of the same product, so it shares the
 * stem with its Markdown source instead of opening a product of its own.
 * @param {string} name - file name.
 * @returns {'pdf' | 'md' | 'html' | 'image' | 'office' | 'other'} the kind.
 */
export function productFileKind(name) {
  const extension = extname(typeof name === 'string' ? name : '').replace(/^\./, '').toLowerCase()
  if (extension === 'pdf') return 'pdf'
  if (extension === 'md' || extension === 'markdown') return 'md'
  if (extension === 'html') return 'html'
  if (IMAGE_EXTENSIONS.has(extension)) return 'image'
  if (OFFICE_EXTENSIONS.has(extension)) return 'office'
  return 'other'
}

/**
 * The record id of one product: `book|code|stem`. `|` cannot appear in any of
 * the three parts (it is not a legal file-name character), so the id is
 * unambiguous and the ink key can be split back apart.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {string} stem - product stem.
 * @returns {string} the id, or '' when a part is unusable.
 */
export function productId(book, code, stem) {
  if (!isSegment(book) || !CODE.test(code) || !isSegment(stem)) return ''
  return `${book}|${code}|${stem}`
}

/**
 * The identity a stored record or a bare descriptor carries, with the id
 * recomputed from `book` + `code` + `stem` and recovered from `id` only when a
 * part is missing. A record read from disk therefore cannot claim someone
 * else's ink key.
 * @param {unknown} value - a `ProductRecord` or `{ book, code, stem }`.
 * @returns {ProductIdentity} the identity.
 */
function identityOf(value) {
  const record = /** @type {Record<string, unknown>} */ (value !== null && typeof value === 'object' ? value : {})
  let book = typeof record.book === 'string' && isSegment(record.book) ? record.book : ''
  let code = typeof record.code === 'string' && CODE.test(record.code) ? record.code : ''
  let stem = typeof record.stem === 'string' && isSegment(record.stem) ? record.stem : ''
  if ((book === '' || code === '' || stem === '') && typeof record.id === 'string') {
    const parts = record.id.split('|')
    if (parts.length === 3) {
      if (book === '' && isSegment(parts[0])) book = parts[0]
      if (code === '' && CODE.test(parts[1])) code = parts[1]
      if (stem === '' && isSegment(parts[2])) stem = parts[2]
    }
  }
  return { book, code, stem, id: productId(book, code, stem) }
}

/**
 * Keep the files of one record that a browser could ever open.
 * @param {unknown} value - supplied `files`.
 * @returns {ProductFile[]} the usable files.
 */
function filesOf(value) {
  if (!Array.isArray(value)) return []
  /** @type {ProductFile[]} */
  const kept = []
  for (const item of value) {
    const stored = /** @type {StoredProductFile} */ (item !== null && typeof item === 'object' ? item : {})
    const name = typeof item === 'string'
      ? item
      : (typeof stored.name === 'string' ? stored.name : '')
    if (!isFileName(name) || kept.some(file => file.name === name)) continue
    const kind = productFileKind(name)
    if (kind === 'other') continue
    kept.push({ name, kind })
    if (kept.length >= MAX_FILES) break
  }
  return kept
}

/**
 * One `ProductRecord` from anything that describes a product: a stored format-2
 * record, a format-1 provenance row (`sessionId` / `title` / `mode` at the top
 * level), a trace-products row (`stem` / `sessionId` / `mode` / `at`), or a
 * directory-scan row (`stem` / `files`). This is the single adaptation point —
 * the three readers below only feed it.
 *
 * `at` is the trace's file time: a recovered legacy product should sit at the
 * time its file was written, not at the time the record was recovered.
 * @param {StoredProduct} input - the fields to adapt.
 * @returns {ProductRecord | null} the record, or null when it cannot identify a product.
 */
export function toProductRecord(input) {
  if (input === null || typeof input !== 'object') return null
  const book = typeof input.book === 'string' ? input.book : ''
  const code = typeof input.code === 'string' ? input.code : ''
  const stem = typeof input.stem === 'string' ? input.stem.trim().slice(0, MAX_TITLE) : ''
  const id = productId(book, code, stem)
  if (id === '') return null
  const source = /** @type {StoredProductSource} */ (input.source !== null && typeof input.source === 'object' ? input.source : {})
  const sessionId = [source.sessionId, input.sessionId]
    .find(value => typeof value === 'string' && SESSION_ID.test(value.trim()))
  const mode = [source.mode, input.mode].find(value => typeof value === 'string' && MODES.has(value))
  const created = stampOf(input.at) > 0 ? stampOf(input.at) : stampOf(input.createdAt)
  return {
    id,
    stem,
    book,
    code,
    files: filesOf(input.files),
    // A directory-only product has no source; the record says "unknown" rather
    // than inventing a session.
    source: {
      sessionId: typeof sessionId === 'string' ? sessionId.trim() : '',
      mode: typeof mode === 'string' ? mode : '',
    },
    createdAt: created,
    updatedAt: Math.max(created, stampOf(input.updatedAt)),
    title: typeof input.title === 'string' ? input.title.trim().slice(0, MAX_TITLE) : '',
  }
}

/**
 * The pre-P2 row shape, projected back out of a record. Kept for the callers
 * that still read the flat shape (the artifacts route, `traceAndRecord`, the
 * client's source grouping) until 2.2 moves them onto `ProductRecord`.
 * @param {ProductRecord} record - a `ProductRecord`.
 * @returns {LegacyProductRow} the flat row.
 */
function legacyRowOf(record) {
  return {
    sessionId: record.source.sessionId,
    title: record.title,
    mode: record.source.mode,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

/**
 * Keep the newest records when a chapter somehow exceeds the cap.
 * @param {Record<string, ProductRecord>} products - records by stem.
 * @returns {Record<string, ProductRecord>} the records to keep.
 */
function capped(products) {
  const entries = Object.entries(products)
  if (entries.length <= MAX_PRODUCTS) return products
  return Object.fromEntries(
    entries
      .sort((left, right) => Number(right[1].updatedAt) - Number(left[1].updatedAt))
      .slice(0, MAX_PRODUCTS),
  )
}

/**
 * Read one chapter's product records. Format 1 rows are adapted in memory;
 * anything damaged, unreadable or addressed at an unusable chapter reads as
 * empty. The file itself is never modified by a read.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<ProductsFile>} the records.
 */
export async function readProductRecords(libraryDir, book, code) {
  /** @type {ProductsFile} */
  const empty = { format: PRODUCTS_FORMAT, book, code, products: {} }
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
  /** @type {Record<string, ProductRecord>} */
  const products = {}
  for (const [stem, value] of Object.entries(raw)) {
    if (!isSegment(stem)) continue
    const record = toProductRecord({ ...(value !== null && typeof value === 'object' ? value : {}), stem, book, code })
    if (record !== null) products[record.stem] = record
  }
  return { format: PRODUCTS_FORMAT, book, code, products: capped(products) }
}

/**
 * The flat provenance rows the artifacts route and `traceAndRecord` still
 * expect. Deprecated: 2.2 reads `readProductRecords`; this stays so 2.1 changes
 * no observable behaviour before that wiring lands.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<{ format: number, products: Record<string, LegacyProductRow> }>} the flat rows.
 */
export async function readProducts(libraryDir, book, code) {
  const records = await readProductRecords(libraryDir, book, code)
  /** @type {Record<string, LegacyProductRow>} */
  const products = {}
  for (const [stem, record] of Object.entries(records.products)) products[stem] = legacyRowOf(record)
  return { format: PRODUCTS_FORMAT, products }
}

/**
 * Persist one chapter's records atomically: temp file + rename, so a crash
 * never leaves a half file that the next read would treat as empty.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {Record<string, ProductRecord>} products - records to write.
 * @returns {Promise<void>} when the rename landed.
 */
async function writeProductRecords(libraryDir, book, code, products) {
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
 * The one way to write a product. Creates the record, or updates the existing
 * one for the same stem.
 *
 * The first writer is the creator and keeps `source.sessionId`; a later write
 * only moves `updatedAt` (and may refresh `title` / `mode`). `files` replaces
 * the known formats when the caller supplies an array, and is left alone when
 * it does not — a publisher that knows only its own provenance must not erase
 * the formats another pass recorded.
 *
 * A record with no usable session id is refused: a row exists to say who
 * published the product, and a directory-only product stays a synthesis (see
 * `adaptDirectoryFiles`).
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {{ stem: string, sessionId?: string, title?: string, mode?: string, files?: unknown, source?: StoredProductSource, at?: number }} entry - the product and its source.
 * @returns {Promise<ProductRecord | null>} the stored record, or null when refused.
 */
export function upsertProduct(libraryDir, book, code, entry) {
  return serial(async () => {
    if (!isSegment(book) || !CODE.test(code)) return null
    const input = /** @type {StoredProduct} */ (entry !== null && typeof entry === 'object' ? entry : {})
    const incoming = toProductRecord({ ...input, book, code })
    if (incoming === null || incoming.source.sessionId === '') return null
    const current = await readProductRecords(libraryDir, book, code)
    const previous = current.products[incoming.stem]
    const now = Date.now()
    const createdAt = previous !== undefined ? previous.createdAt : (incoming.createdAt > 0 ? incoming.createdAt : now)
    const record = {
      ...incoming,
      createdAt,
      updatedAt: Math.max(createdAt, now, incoming.updatedAt),
      files: Array.isArray(input.files) ? incoming.files : (previous !== undefined ? previous.files : incoming.files),
      source: {
        sessionId: previous !== undefined && previous.source.sessionId !== ''
          ? previous.source.sessionId
          : incoming.source.sessionId,
        mode: incoming.source.mode !== '' ? incoming.source.mode : (previous !== undefined ? previous.source.mode : ''),
      },
      title: incoming.title === '' && previous !== undefined ? previous.title : incoming.title,
    }
    const kept = capped({ ...current.products, [incoming.stem]: record })
    await writeProductRecords(libraryDir, book, code, kept)
    return kept[incoming.stem] ?? null
  })
}

/**
 * Forget one product (its last file was deleted). Accepts the stem or the full
 * record id, but an id must name this very chapter — a mistyped id removes
 * nothing instead of reaching into another chapter's file.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {string} target - product stem or `book|code|stem`.
 * @returns {Promise<boolean>} whether a record was removed.
 */
export function removeProduct(libraryDir, book, code, target) {
  return serial(async () => {
    if (!isSegment(book) || !CODE.test(code)) return false
    const wanted = typeof target === 'string' ? target.trim() : ''
    let stem = wanted
    if (wanted.includes('|')) {
      const parts = wanted.split('|')
      stem = parts.length === 3 && parts[0] === book && parts[1] === code ? parts[2] : ''
    }
    if (!isSegment(stem)) return false
    const current = await readProductRecords(libraryDir, book, code)
    if (current.products[stem] === undefined) return false
    const next = { ...current.products }
    delete next[stem]
    await writeProductRecords(libraryDir, book, code, next)
    return true
  })
}

/**
 * Pre-P2 write entry: record that a session published (or rewrote) one product.
 * Deprecated — `article_pdf` still calls it and 2.2 moves that call onto
 * `upsertProduct`; it behaves exactly as before and returns the flat row the
 * old tests expect.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {{ stem: string, sessionId: string, title?: string, mode?: string, at?: number }} entry - what was published and by whom.
 * @returns {Promise<LegacyProductRow | null>} the stored flat row, or null when refused.
 */
export function recordProduct(libraryDir, book, code, entry) {
  return upsertProduct(libraryDir, book, code, entry).then(record => record === null ? null : legacyRowOf(record))
}

/**
 * Pre-P2 delete entry: forget one product by stem.
 * Deprecated with `recordProduct`; kept so the trash route needs no change yet.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {string} stem - product stem.
 * @returns {Promise<boolean>} whether a record was removed.
 */
export function forgetProduct(libraryDir, book, code, stem) {
  return removeProduct(libraryDir, book, code, stem)
}

/**
 * Adapter 1 — old provenance rows. Accepts the `products` object of a format-1
 * file (or an array of rows) and turns each entry into a `ProductRecord`. It
 * only reads: no file is touched, so old data keeps its old shape on disk.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {unknown} rows - `{ <stem>: { sessionId, title, mode, … } }` or `Array<{ stem, … }>`.
 * @returns {Record<string, ProductRecord>} records by stem.
 */
export function adaptLegacyProducts(book, code, rows) {
  /** @type {Record<string, ProductRecord>} */
  const products = {}
  if (!isSegment(book) || !CODE.test(code)) return products
  const pairs = Array.isArray(rows)
    ? rows.map(row => [row !== null && typeof row === 'object' && typeof row.stem === 'string' ? row.stem : '', row])
    : Object.entries(rows !== null && typeof rows === 'object' ? rows : {})
  for (const [stem, row] of pairs) {
    const record = toProductRecord({ ...(row !== null && typeof row === 'object' ? row : {}), stem, book, code })
    if (record !== null) products[record.stem] = record
  }
  return products
}

/**
 * Adapter 2 — the directory scan. Folds the visible files of one chapter into
 * one record per stem, so `<stem>.md` + `<stem>.pdf` are one product and a
 * `.png` or a `.docx` under its own stem is another. Kinds come from the file
 * name, not from the caller's badge. A product that exists only on disk has no
 * source and no timestamps beyond the files' mtimes: this adapter never invents
 * a session and never writes.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {unknown} files - listing rows (`{ name, mtime? }`) or file names.
 * @returns {Record<string, ProductRecord>} records by stem.
 */
export function adaptDirectoryFiles(book, code, files) {
  /** @type {Record<string, ProductRecord>} */
  const products = {}
  if (!isSegment(book) || !CODE.test(code)) return products
  for (const item of Array.isArray(files) ? files : []) {
    const name = typeof item === 'string'
      ? item
      : (item !== null && typeof item === 'object' && typeof item.name === 'string' ? item.name : '')
    if (!isFileName(name)) continue
    const kind = productFileKind(name)
    if (kind === 'other') continue
    const stem = productStem(name)
    let record = products[stem]
    if (record === undefined) {
      const made = toProductRecord({ book, code, stem })
      if (made === null) continue
      record = made
      products[stem] = record
    }
    if (record.files.length < MAX_FILES && !record.files.some(file => file.name === name)) {
      record.files.push({ name, kind })
    }
    const stamp = stampOf(item !== null && typeof item === 'object' ? item.mtime : 0)
    if (stamp > 0) {
      record.createdAt = record.createdAt > 0 ? Math.min(record.createdAt, stamp) : stamp
      record.updatedAt = Math.max(record.updatedAt, stamp)
    }
  }
  return products
}

/**
 * Adapter 3 — `traceProducts` rows. A traced row already carries the session,
 * its title, the mode and the event time, so it maps straight onto a record;
 * turning it into a *written* row is 2.2's call (the parity list says trace is
 * read-only from now on), and this adapter writes nothing.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {unknown} rows - `[{ stem, sessionId, title?, mode?, at? }]`.
 * @returns {Record<string, ProductRecord>} records by stem.
 */
export function adaptTracedProducts(book, code, rows) {
  /** @type {Record<string, ProductRecord>} */
  const products = {}
  if (!isSegment(book) || !CODE.test(code)) return products
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row === null || typeof row !== 'object') continue
    const record = toProductRecord({ ...row, book, code })
    if (record !== null) products[record.stem] = record
  }
  return products
}

/**
 * A product's ink key: `product:<id>:<page>`.
 *
 * This is the only key a product's marks may use. The chapter's own keys are
 * `pdfdesk:<kind>:<book>:<code>:<page>`, so a product can never draw on the
 * chapter page it happens to share a number with (and two chapters' products
 * with the same stem get different ids).
 * @param {object} record - a `ProductRecord` (or `{ book, code, stem }`).
 * @param {number} page - 1-based page number.
 * @returns {string} the key, or '' when the record or page cannot be keyed.
 */
export function productInkKey(record, page) {
  const { id } = identityOf(record)
  const number = Number(page)
  if (id === '' || !Number.isInteger(number) || number < 1) return ''
  return `product:${id}:${number}`
}

/**
 * The old (v1.8.0–P1) browser keys a product's ink was stored under. Read-only
 * compatibility: 2.1 describes them, it does not read or move them.
 *
 *   pdfdesk:annots:<book>:<code>:<page>:doc:<stem>
 *   pdfdesk:masks:<book>:<code>:<page>:doc:<stem>
 *   pdfdesk:history:<book>:<code>:<page>:doc:<stem>
 *
 * Before v1.8.0 a product's ink was written to the bare chapter key
 * `pdfdesk:<kind>:<book>:<code>:<page>` — the 「书:章:页」 form — so old marks
 * cannot be attributed to one product and stay where they are (that
 * "产物笔迹串章" defect is what `:doc:` fixed). `productInkKey` is the only key
 * new writes may use.
 * @param {object} record - a `ProductRecord` (or `{ book, code, stem }`).
 * @param {number} page - 1-based page number.
 * @returns {{ annots: string, masks: string, history: string }} the old keys, each '' when the record or page cannot be keyed.
 */
export function legacyProductInkKeys(record, page) {
  const { book, code, stem } = identityOf(record)
  const number = Number(page)
  if (book === '' || code === '' || stem === '' || !Number.isInteger(number) || number < 1) {
    return { annots: '', masks: '', history: '' }
  }
  const base = `${book}:${code}:${number}:doc:${stem}`
  return {
    annots: `pdfdesk:annots:${base}`,
    masks: `pdfdesk:masks:${base}`,
    history: `pdfdesk:history:${base}`,
  }
}
