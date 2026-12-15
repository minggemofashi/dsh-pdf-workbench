/**
 * Per-library storage for companion illustrations.
 *
 * Each figure lives in its chapter folder as `<id>.json` (the durable semantic
 * document plus list metadata) and `<id>.svg` (the deterministic rendering).
 * The folder is `<libraryDir>/.pdfdesk/illustrations/<book>/<code>/`, the same
 * directory the workbench resolves note image references against, so a figure
 * referenced by a note travels with the library backup.
 *
 * @module math-figure/illustration-store
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

/** On-disk metadata format. */
export const ILLUSTRATION_FORMAT = 1

/** Statuses a stored figure may carry. */
export const ILLUSTRATION_STATUSES = Object.freeze(['draft', 'confirmed'])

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
 * @returns {'draft'|'confirmed'} a known status, draft by default.
 */
function statusOf(value) {
  return value === 'confirmed' ? 'confirmed' : 'draft'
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
    width: record.width,
    height: record.height,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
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
  if (parsed.id !== id || typeof parsed.kind !== 'string' || !isRecord(parsed.doc)) return null
  const width = dimensionOf(parsed.width)
  const height = dimensionOf(parsed.height)
  if (width === 0 || height === 0) return null
  return {
    id,
    kind: parsed.kind,
    title: textOf(parsed.title, 200),
    status: statusOf(parsed.status),
    address: textOf(parsed.address, 200),
    book,
    code,
    doc: parsed.doc,
    width,
    height,
    createdAt: stampOf(parsed.createdAt),
    updatedAt: stampOf(parsed.updatedAt),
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
  let svg
  try {
    const [rawJson, rawSvg] = await Promise.all([readFile(paths.json, 'utf8'), readFile(paths.svg, 'utf8')])
    parsed = JSON.parse(rawJson)
    svg = rawSvg
  } catch {
    return null
  }
  const record = recordOf(parsed, book, code, id)
  if (record === null || typeof svg !== 'string' || svg.trim() === '') return null
  return { ...record, svg }
}

/**
 * List figure metadata newest first.
 * @param {{libraryDir: string}|string} target - library entry or root.
 * @param {string} book - canonical book id.
 * @param {string} code - canonical chapter code.
 * @returns {Promise<object[]>} metadata rows.
 */
export async function listFigures(target, book, code) {
  const dir = illustrationDir(target, book, code)
  if (dir === '') return []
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
      if (record !== null) items.push(figureMeta(record))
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
    status: statusOf(input.status),
    address: textOf(input.address, 200),
    book,
    code,
    doc: input.doc,
    width,
    height,
    createdAt: existing === null || existing.createdAt === 0 ? now : existing.createdAt,
    updatedAt: now,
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
