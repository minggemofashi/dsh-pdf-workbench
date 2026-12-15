/**
 * Per-library storage for companion illustrations.
 *
 * Each figure lives in its chapter folder as `<id>.json` (the durable semantic
 * document plus list metadata) and `<id>.svg` (the deterministic rendering).
 * The folder is `<libraryDir>/.pdfdesk/illustrations/<book>/<code>/`, the same
 * directory the workbench resolves note image references against, so a figure
 * referenced by a note travels with the library backup.
 *
 * A soft-deleted ("recycled") figure carries an optional `deletedAt` epoch and
 * keeps both files until the service's TTL purge; `listFigures` hides it unless
 * the caller asks for deleted rows (`{includeDeleted: true}`).
 *
 * @module math-figure/illustration-store
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

/** On-disk metadata format. */
export const ILLUSTRATION_FORMAT = 1

/**
 * Statuses a stored figure may carry. `generating` and `failed` are durable
 * job placeholders: they carry no rendered document yet (and are never written
 * by `writeFigure`, which only stores complete drafts/confirmations). Existing
 * `draft`/`confirmed` records are read exactly as before.
 */
export const ILLUSTRATION_STATUSES = Object.freeze(['draft', 'confirmed', 'generating', 'failed'])

/** The same short-id shape the illustration schema enforces. */
const FIGURE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/u

/** A book directory segment: no separators, controls, or drive colon. */
const SEGMENT = /^[^\\/:*?"<>|]{1,200}$/u

/** A canonical chapter code. */
const CODE = /^c\d{2,3}$/u

/**
 * Whether a value can be an illustration file id.
 * @param {unknown} value - candidate.
 * @returns {boolean} true when safe and schema-shaped.
 */
export function isFigureId(value) {
  return typeof value === 'string' && FIGURE_ID.test(value) && value !== '.' && value !== '..'
}

/**
 * A fresh figure id that fits the schema's 32-character limit.
 * @returns {string} a `fig-` id.
 */
export function newFigureId() {
  return `fig-${randomUUID().replaceAll('-', '').slice(0, 16)}`
}

/**
 * @param {unknown} value - candidate.
 * @returns {value is Record<string, unknown>} true for a non-array object.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * @param {unknown} value - candidate.
 * @returns {boolean} true when it is a safe book segment.
 */
function isSegment(value) {
  return typeof value === 'string' && SEGMENT.test(value) && value !== '.' && value !== '..'
}

/**
 * The library root behind a config object or a library entry.
 * @param {unknown} target - `{libraryDir}` or the root string.
 * @returns {string} the root, or '' when absent.
 */
function rootOf(target) {
  if (typeof target === 'string') return target
  if (isRecord(target) && typeof target.libraryDir === 'string') return target.libraryDir
  return ''
}

/**
 * Whether `target` stays inside `root`.
 * @param {string} root - containing directory.
 * @param {string} target - candidate path.
 * @returns {boolean} true when contained.
 */
function isInside(root, target) {
  const rel = relative(resolve(root), resolve(target))
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/**
 * The directory holding one chapter's illustrations.
 * @param {{libraryDir: string}|string} target - library entry or library root.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @returns {string} absolute directory, or '' for unsafe inputs.
 */
export function illustrationDir(target, book, code) {
  const root = rootOf(target)
  if (root === '' || !isSegment(book) || typeof code !== 'string' || !CODE.test(code)) return ''
  const dir = join(root, '.pdfdesk', 'illustrations', book, code)
  return isInside(root, dir) ? dir : ''
}

/**
 * The JSON and SVG paths of one figure.
 * @param {{libraryDir: string}|string} target - library entry or library root.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @param {string} id - figure id.
 * @returns {{json: string, svg: string}|null} the paths, or null for unsafe inputs.
 */
export function figurePaths(target, book, code, id) {
  const dir = illustrationDir(target, book, code)
  if (dir === '' || !isFigureId(id)) return null
  const json = join(dir, `${id}.json`)
  const svg = join(dir, `${id}.svg`)
  if (!isInside(dir, json) || !isInside(dir, svg)) return null
  return { json, svg }
}

/**
 * @param {unknown} value - candidate string.
 * @param {number} max - maximum length.
 * @returns {string} trimmed, bounded text.
 */
function textOf(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/**
 * @param {unknown} value - candidate timestamp.
 * @returns {number} positive epoch milliseconds, or 0.
 */
function stampOf(value) {
  const stamp = Number(value)
  return Number.isFinite(stamp) && stamp > 0 ? Math.round(stamp) : 0
}

/**
 * @param {unknown} value - candidate dimension.
 * @returns {number} positive finite number, or 0.
 */
function dimensionOf(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : 0
}

/**
 * @param {unknown} value - candidate status.
 * @returns {'draft'|'confirmed'|'generating'|'failed'} a known status, draft by default.
 */
function statusOf(value) {
  return value === 'confirmed' || value === 'generating' || value === 'failed' ? value : 'draft'
}

/**
 * @param {unknown} value - candidate error details.
 * @returns {{code: string, message: string}|null} bounded error, or null.
 */
function errorOf(value) {
  if (!isRecord(value)) return null
  const message = textOf(value.message, 600)
  if (message === '') return null
  return { code: textOf(value.code, 60) || 'failed', message }
}

/**
 * @param {unknown} value - candidate revision job metadata.
 * @returns {object|null} normalized job metadata, or null when unusable.
 */
function jobOf(value) {
  if (!isRecord(value) || (value.state !== 'generating' && value.state !== 'failed')) return null
  const error = errorOf(value.error)
  const startedAt = stampOf(value.startedAt)
  const finishedAt = stampOf(value.finishedAt)
  const instruction = textOf(value.instruction, 2000)
  return {
    mode: value.mode === 'revise' ? 'revise' : 'new',
    state: value.state,
    startedAt,
    ...(finishedAt > 0 ? { finishedAt } : {}),
    ...(error === null ? {} : { error }),
    ...(instruction === '' ? {} : { instruction }),
  }
}

/**
 * The list-facing view of one stored figure.
 * @param {object} record - internal figure record.
 * @returns {object} meta without doc or SVG.
 */
export function figureMeta(record) {
  return {
    id: record.id,
    kind: record.kind,
    title: record.title,
    status: record.status,
    address: record.address,
    book: record.book,
    code: record.code,
    width: record.width === undefined ? 0 : record.width,
    height: record.height === undefined ? 0 : record.height,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    ...(record.deletedAt === undefined ? {} : { deletedAt: record.deletedAt }),
    ...(record.error === undefined ? {} : { error: record.error }),
    ...(record.job === undefined ? {} : { job: record.job }),
  }
}

/**
 * Parse one stored JSON file against its addressed identity.
 * @param {unknown} parsed - parsed JSON.
 * @param {string} book - addressed book id.
 * @param {string} code - addressed chapter code.
 * @param {string} id - addressed figure id.
 * @returns {object|null} the canonical record, or null when unusable.
 */
function recordOf(parsed, book, code, id) {
  if (!isRecord(parsed) || parsed.format !== ILLUSTRATION_FORMAT) return null
  if (parsed.id !== id || typeof parsed.kind !== 'string') return null
  const status = statusOf(parsed.status)
  const hasDoc = isRecord(parsed.doc)
  const width = dimensionOf(parsed.width)
  const height = dimensionOf(parsed.height)
  if (status === 'draft' || status === 'confirmed') {
    if (!hasDoc || width === 0 || height === 0) return null
  }
  const error = errorOf(parsed.error)
  const job = jobOf(parsed.job)
  const deletedAt = stampOf(parsed.deletedAt)
  return {
    id,
    kind: parsed.kind,
    title: textOf(parsed.title, 200),
    status,
    address: textOf(parsed.address, 200),
    book,
    code,
    ...(hasDoc ? { doc: parsed.doc } : {}),
    width,
    height,
    createdAt: stampOf(parsed.createdAt),
    updatedAt: stampOf(parsed.updatedAt),
    ...(deletedAt > 0 ? { deletedAt } : {}),
    ...(error === null ? {} : { error }),
    ...(job === null ? {} : { job }),
  }
}

/**
 * Read one figure including its rendered SVG.
 * @param {{libraryDir: string}|string} target - library entry or root.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @param {string} id - figure id.
 * @returns {Promise<object|null>} the figure, or null when missing/unreadable.
 */
export async function readFigure(target, book, code, id) {
  const paths = figurePaths(target, book, code, id)
  if (paths === null) return null
  let parsed
  try {
    parsed = JSON.parse(await readFile(paths.json, 'utf8'))
  } catch {
    return null
  }
  const record = recordOf(parsed, book, code, id)
  if (record === null) return null
  // Job placeholders deliberately have no rendered document/SVG yet.
  if (record.status === 'generating' || record.status === 'failed') return { ...record, svg: '' }
  let svg
  try {
    svg = await readFile(paths.svg, 'utf8')
  } catch {
    return null
  }
  if (typeof svg !== 'string' || svg.trim() === '') return null
  return { ...record, svg }
}

/**
 * List figure metadata newest first. Soft-deleted rows are hidden by default;
 * pass `{includeDeleted: true}` for the recycle bin / TTL purge.
 * @param {{libraryDir: string}|string} target - library entry or root.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @param {{includeDeleted?: boolean}} [options] - include recycled rows when true.
 * @returns {Promise<object[]>} metadata rows.
 */
export async function listFigures(target, book, code, options = {}) {
  const dir = illustrationDir(target, book, code)
  if (dir === '') return []
  const includeDeleted = isRecord(options) && options.includeDeleted === true
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const items = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    const id = entry.name.slice(0, -5)
    if (!isFigureId(id)) continue
    try {
      const parsed = JSON.parse(await readFile(join(dir, entry.name), 'utf8'))
      const record = recordOf(parsed, book, code, id)
      if (record !== null && (includeDeleted || record.deletedAt === undefined)) items.push(figureMeta(record))
    } catch {
      // A damaged or foreign JSON row does not break the rest of the list.
    }
  }
  items.sort((left, right) => (
    right.updatedAt - left.updatedAt
    || right.createdAt - left.createdAt
    || left.id.localeCompare(right.id)
  ))
  return items
}

/**
 * Store a validated document and its SVG.
 * @param {{libraryDir: string}|string} target - library entry or root.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @param {{id: string, doc: object, svg: string, width: number, height: number, status?: string, address?: string}} input - validated content.
 * @returns {Promise<object>} the figure as read back.
 */
export async function writeFigure(target, book, code, input) {
  if (!isRecord(input) || !isFigureId(input.id)) throw Object.assign(new Error('图 id 不合法'), { code: 'invalid-id' })
  const paths = figurePaths(target, book, code, input.id)
  if (paths === null) throw Object.assign(new Error('图路径不合法'), { code: 'invalid-path' })
  if (!isRecord(input.doc) || typeof input.svg !== 'string' || input.svg.trim() === '') {
    throw Object.assign(new Error('图文档或 SVG 不合法'), { code: 'invalid-figure' })
  }
  const width = dimensionOf(input.width)
  const height = dimensionOf(input.height)
  if (width === 0 || height === 0) throw Object.assign(new Error('图尺寸不合法'), { code: 'invalid-figure' })
  const existing = await readFigure(target, book, code, input.id)
  const now = Date.now()
  const record = {
    format: ILLUSTRATION_FORMAT,
    id: input.id,
    kind: typeof input.doc.kind === 'string' ? input.doc.kind : '',
    title: textOf(input.doc.title, 200),
    // A complete figure never carries a job placeholder status or stale error.
    status: input.status === 'confirmed' ? 'confirmed' : 'draft',
    address: textOf(input.address, 200),
    book,
    code,
    doc: input.doc,
    width,
    height,
    createdAt: existing === null || existing.createdAt === 0 ? now : existing.createdAt,
    updatedAt: now,
    // A soft-deleted row stays in the recycle bin even if a racing job write
    // lands after the trash; only an explicit restore clears `deletedAt`.
    ...(existing !== null && existing.deletedAt !== undefined ? { deletedAt: existing.deletedAt } : {}),
  }
  const json = `${JSON.stringify(record, null, 2)}\n`
  await mkdir(dirname(paths.json), { recursive: true })
  const jsonTemp = `${paths.json}.${process.pid}.${randomUUID()}.tmp`
  const svgTemp = `${paths.svg}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(jsonTemp, json, 'utf8')
    await writeFile(svgTemp, input.svg, 'utf8')
    await rename(svgTemp, paths.svg)
    await rename(jsonTemp, paths.json)
  } catch (error) {
    await rm(jsonTemp, { force: true }).catch(() => {})
    await rm(svgTemp, { force: true }).catch(() => {})
    throw error
  }
  return { ...figureMeta(record), doc: record.doc, svg: input.svg }
}

/**
 * Write one JSON file atomically (temp file in the same folder + rename).
 * @param {{json: string, svg: string}} paths - the figure's paths.
 * @param {object} record - JSON-serializable record.
 * @returns {Promise<void>} resolves after the rename.
 */
async function writeJsonRecord(paths, record) {
  const json = `${JSON.stringify(record, null, 2)}\n`
  await mkdir(dirname(paths.json), { recursive: true })
  const temp = `${paths.json}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, json, 'utf8')
    await rename(temp, paths.json)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {})
    throw error
  }
}

/**
 * Read a raw JSON record that passes the same shape rules as listing.
 * @param {{json: string, svg: string}} paths - the figure's paths.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @param {string} id - figure id.
 * @returns {Promise<object|null>} the raw JSON object, or null.
 */
async function readRawRecord(paths, book, code, id) {
  try {
    const parsed = JSON.parse(await readFile(paths.json, 'utf8'))
    return recordOf(parsed, book, code, id) === null ? null : parsed
  } catch {
    return null
  }
}

/**
 * Persist a generation job's placeholder as a figure row (no doc or SVG yet).
 * Used for `status: 'generating'` and, when the job fails, `status: 'failed'`.
 * Reusing the same id for a retry keeps the gallery free of duplicates.
 *
 * @param {{libraryDir: string}|string} target - library entry or root.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @param {{id: string, kind: string, title?: string, address?: string, status?: 'generating'|'failed', error?: object, createdAt?: number, updatedAt?: number}} input - placeholder content.
 * @returns {Promise<object>} the stored placeholder metadata.
 */
export async function writeFigurePlaceholder(target, book, code, input) {
  if (!isRecord(input) || !isFigureId(input.id)) {
    throw Object.assign(new Error('图 id 不合法'), { code: 'invalid-id' })
  }
  if (typeof input.kind !== 'string' || input.kind === '') {
    throw Object.assign(new Error('图类型不合法'), { code: 'invalid-figure' })
  }
  const paths = figurePaths(target, book, code, input.id)
  if (paths === null) throw Object.assign(new Error('图路径不合法'), { code: 'invalid-path' })
  const raw = await readRawRecord(paths, book, code, input.id)
  const now = Date.now()
  const createdAt = stampOf(input.createdAt) || stampOf(raw?.createdAt) || now
  const updatedAt = stampOf(input.updatedAt) || now
  const error = errorOf(input.error)
  const deletedAt = stampOf(raw?.deletedAt)
  const record = {
    format: ILLUSTRATION_FORMAT,
    id: input.id,
    kind: input.kind,
    title: textOf(input.title, 200),
    status: input.status === 'failed' ? 'failed' : 'generating',
    address: textOf(input.address, 200),
    book,
    code,
    createdAt,
    updatedAt,
    ...(deletedAt > 0 ? { deletedAt } : {}),
    ...(error === null ? {} : { error }),
  }
  await writeJsonRecord(paths, record)
  const written = await readRawRecord(paths, book, code, input.id)
  const parsed = written === null ? null : recordOf(written, book, code, input.id)
  if (parsed === null) throw Object.assign(new Error('生成任务占位写入后无法读回'), { code: 'store-failed' })
  return figureMeta(parsed)
}

/**
 * Attach, update, or clear the background revision job metadata on a complete
 * figure without touching its document, SVG, or draft/confirmed status.
 *
 * @param {{libraryDir: string}|string} target - library entry or root.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @param {string} id - figure id.
 * @param {object|null} job - job metadata, or null to clear it.
 * @returns {Promise<object|null>} updated metadata, or null when no complete figure exists.
 */
export async function setFigureJob(target, book, code, id, job) {
  if (!isFigureId(id)) throw Object.assign(new Error('图 id 不合法'), { code: 'invalid-id' })
  const paths = figurePaths(target, book, code, id)
  if (paths === null) throw Object.assign(new Error('图路径不合法'), { code: 'invalid-path' })
  const raw = await readRawRecord(paths, book, code, id)
  if (raw === null) return null
  const record = recordOf(raw, book, code, id)
  if (record === null || !isRecord(record.doc)) return null
  const next = { ...raw }
  if (job === null || job === undefined) {
    delete next.job
  } else {
    const normalized = jobOf(job)
    if (normalized === null) throw Object.assign(new Error('任务状态不合法'), { code: 'invalid-job' })
    next.job = normalized
  }
  await writeJsonRecord(paths, next)
  const written = await readRawRecord(paths, book, code, id)
  const parsed = written === null ? null : recordOf(written, book, code, id)
  if (parsed === null) throw Object.assign(new Error('任务状态写入后无法读回'), { code: 'store-failed' })
  return figureMeta(parsed)
}

/**
 * Mark one still-`generating` placeholder as failed. Used when a persisted
 * job has no live worker in this process (for example after a DSH restart).
 * If the record is no longer `generating`, nothing is changed.
 *
 * @param {{libraryDir: string}|string} target - library entry or root.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @param {string} id - figure id.
 * @param {{code?: string, message?: string}} error - failure details.
 * @returns {Promise<object|null>} updated metadata, or null when nothing changed.
 */
export async function failFigurePlaceholder(target, book, code, id, error) {
  if (!isFigureId(id)) return null
  const paths = figurePaths(target, book, code, id)
  if (paths === null) return null
  const raw = await readRawRecord(paths, book, code, id)
  if (raw === null) return null
  const record = recordOf(raw, book, code, id)
  if (record === null || record.status !== 'generating') return null
  const normalizedError = errorOf(error) || { code: 'failed', message: '生成失败，请重试' }
  const next = {
    ...raw,
    status: 'failed',
    error: normalizedError,
    updatedAt: Date.now(),
  }
  await writeJsonRecord(paths, next)
  const written = await readRawRecord(paths, book, code, id)
  const parsed = written === null ? null : recordOf(written, book, code, id)
  return parsed === null ? null : figureMeta(parsed)
}

/**
 * Soft-delete one figure: stamp `deletedAt` on its JSON record and leave the
 * document, SVG and draft/confirmed/failed status untouched. The files are only
 * removed later by the TTL purge (or by the legacy hard `deleteFigure`).
 *
 * @param {{libraryDir: string}|string} target - library entry or root.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @param {string} id - figure id.
 * @param {number} [deletedAt] - epoch ms to record.
 * @returns {Promise<object|null>} updated metadata (with `deletedAt`), or null when missing/unusable.
 */
export async function trashFigure(target, book, code, id, deletedAt = Date.now()) {
  if (!isFigureId(id)) return null
  const paths = figurePaths(target, book, code, id)
  if (paths === null) return null
  const raw = await readRawRecord(paths, book, code, id)
  if (raw === null) return null
  const at = stampOf(deletedAt)
  if (at === 0) throw Object.assign(new Error('回收时间不合法'), { code: 'invalid-time' })
  await writeJsonRecord(paths, { ...raw, deletedAt: at })
  const written = await readRawRecord(paths, book, code, id)
  const parsed = written === null ? null : recordOf(written, book, code, id)
  if (parsed === null) throw Object.assign(new Error('回收站写入后无法读回'), { code: 'store-failed' })
  return figureMeta(parsed)
}

/**
 * Clear the `deletedAt` stamp so the same figure (same id, document, SVG and
 * status) is listed again. Restoring never touches the notebook.
 *
 * @param {{libraryDir: string}|string} target - library entry or root.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @param {string} id - figure id.
 * @returns {Promise<object|null>} updated metadata, or null when missing/unusable.
 */
export async function restoreFigure(target, book, code, id) {
  if (!isFigureId(id)) return null
  const paths = figurePaths(target, book, code, id)
  if (paths === null) return null
  const raw = await readRawRecord(paths, book, code, id)
  if (raw === null) return null
  const next = { ...raw }
  delete next.deletedAt
  await writeJsonRecord(paths, next)
  const written = await readRawRecord(paths, book, code, id)
  const parsed = written === null ? null : recordOf(written, book, code, id)
  if (parsed === null) throw Object.assign(new Error('恢复写入后无法读回'), { code: 'store-failed' })
  return figureMeta(parsed)
}

/**
 * Delete a figure's two files, best effort.
 * @param {{libraryDir: string}|string} target - library entry or root.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @param {string} id - figure id.
 * @returns {Promise<void>} resolves after both removals were attempted.
 */
export async function deleteFigure(target, book, code, id) {
  const paths = figurePaths(target, book, code, id)
  if (paths === null) return
  await rm(paths.json, { force: true }).catch(() => {})
  await rm(paths.svg, { force: true }).catch(() => {})
}
