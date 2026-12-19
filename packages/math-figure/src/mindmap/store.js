/**
 * Disk store for chapter mindmap bundles.
 *
 * One file per chapter:
 *   `<library>/.pdfdesk/mindmaps/<book>/<code>/bundle.json`
 *
 * `<library>` may be the active library **object** (`{libraryDir, ...}`, as
 * the host's `desk.chapterContext().library` returns) or a plain library-root
 * string (the object's `libraryDir`). `book` and `code` must be safe path
 * segments (no `/`, `\`, `..`, control chars).
 *
 * Concurrency contract:
 *  - `writeBundle` is atomic (same-directory temp file + fsync + rename) but
 *    does **not** lock; `deleteBundle` does not lock either. Call them inside
 *    `withBundleLock` when they may race a generation job.
 *  - `withBundleLock(library, book, code, fn)` serializes callbacks per bundle
 *    **in this process** (FIFO queue, re-entrancy is not supported: never call
 *    it again for the same bundle from inside its own callback — use
 *    `writeBundle`/`readBundle` there).
 *  - `updateBundle` = lock + read + mutate + validate + atomic write; it does
 *    not bump `rev`/`updatedAt` for you (use the pure `apply*` helpers from
 *    `schema.js`, or set them yourself).
 *
 * `readBundle` never throws for missing/corrupt/invalid files; it returns a
 * discriminated result so the caller can tell "absent" from "unreadable":
 *   `{status: 'ok', bundle, path}`
 *   `{status: 'missing', bundle: null, path}`
 *   `{status: 'invalid', bundle: null, path, error, errors?, reason}`
 *
 * `markStale`, `markOrphans`, `computeReachable`, `checkRev` and
 * `checkBundleRev` are pure helpers re-exported here so D2 can import
 * everything it needs from this module.
 *
 * @module math-figure/mindmap/store
 */
import { mkdir, open, readFile, rename, rm, rmdir } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import {
  createEmptyBundle,
  normalizeBundle,
  parseBundle,
} from './schema.js'

export {
  assertRev,
  checkBundleRev,
  checkRev,
  computeReachable,
  markOrphans,
  markStale,
  MindmapConflictError,
  MindmapValidationError,
} from './schema.js'

/** Directory under a library root that holds all mindmap bundles. */
export const MINDMAP_STORE_DIR = '.pdfdesk/mindmaps'

/* ---------------------------------------------------------------- paths -- */

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Resolve a library argument to a root directory string.
 * @param {string | {libraryDir?: string}} library - library root or active-library object.
 * @returns {string} root path ('' when unusable).
 */
function libraryRootOf(library) {
  if (typeof library === 'string') return library.trim()
  if (isRecord(library) && typeof library.libraryDir === 'string') return library.libraryDir.trim()
  return ''
}

function checkSegment(value, what) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (text === '' || text === '.' || text === '..' || text.length > 160 || /[\\/\u0000-\u001F\u007F]/u.test(text) || /[. ]$/u.test(text)) {
    throw new TypeError(`${what} 必须是不含路径分隔符/首尾点或空格的路径段`)
  }
  return text
}

function libraryOf(library) {
  const root = libraryRootOf(library)
  if (root === '') throw new TypeError('library 必须是书库根目录字符串或带 libraryDir 的对象')
  return resolve(root)
}

/**
 * Directory that holds one chapter's bundle (`<library>/.pdfdesk/mindmaps/<book>/<code>`).
 * @param {string | {libraryDir?: string}} library - library root or active-library object.
 * @param {string} book - book id / name.
 * @param {string} code - chapter code (e.g. `c02`).
 * @returns {string} absolute directory path.
 */
export function mindmapBundleDir(library, book, code) {
  return join(libraryOf(library), '.pdfdesk', 'mindmaps', checkSegment(book, 'book'), checkSegment(code, 'code'))
}

/**
 * Absolute path of a chapter's `bundle.json`.
 * @param {string | {libraryDir?: string}} library - library root or active-library object.
 * @param {string} book - book id / name.
 * @param {string} code - chapter code.
 * @returns {string} absolute file path.
 */
export function mindmapBundlePath(library, book, code) {
  return join(mindmapBundleDir(library, book, code), 'bundle.json')
}

/* ---------------------------------------------------------------- reads -- */

/**
 * Read and validate one bundle. Never throws for a missing/corrupt/invalid file.
 * @param {string | {libraryDir?: string}} library - library root or active-library object.
 * @param {string} book - book id / name.
 * @param {string} code - chapter code.
 * @returns {Promise<{status: 'ok', bundle: object, path: string} | {status: 'missing', bundle: null, path: string} | {status: 'invalid', bundle: null, path: string, error: string, reason: 'io'|'json'|'schema', errors?: Array<object>}>}
 */
export async function readBundle(library, book, code) {
  const path = mindmapBundlePath(library, book, code)
  let text
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ENOENT') {
      return { status: 'missing', bundle: null, path }
    }
    return { status: 'invalid', bundle: null, path, error: `读取失败：${error instanceof Error ? error.message : String(error)}`, reason: 'io' }
  }
  let raw
  try {
    raw = JSON.parse(text)
  } catch (error) {
    return { status: 'invalid', bundle: null, path, error: `JSON 解析失败：${error instanceof Error ? error.message : String(error)}`, reason: 'json' }
  }
  const parsed = parseBundle(raw)
  if (!parsed.ok || parsed.bundle === null) {
    const first = parsed.errors[0]
    return {
      status: 'invalid',
      bundle: null,
      path,
      error: first === undefined ? 'bundle 校验失败' : `${first.path === '' ? '(root)' : first.path}: ${first.message}`,
      reason: 'schema',
      errors: parsed.errors,
    }
  }
  return { status: 'ok', bundle: parsed.bundle, path }
}

/**
 * Like {@link readBundle} but always returns a usable bundle: a missing or
 * invalid file yields a fresh `createEmptyBundle` (the file is **not**
 * written here). `status`/'error' still say what happened.
 * @param {string | {libraryDir?: string}} library - library root or active-library object.
 * @param {string} book - book id / name.
 * @param {string} code - chapter code.
 * @param {{sourceHash?: string}} [options] - `sourceHash` for the fresh empty bundle.
 * @returns {Promise<{bundle: object, status: 'ok'|'missing'|'invalid', path: string, error?: string, reason?: string}>}
 */
export async function readBundleOrEmpty(library, book, code, options = {}) {
  const read = await readBundle(library, book, code)
  if (read.status === 'ok') return { bundle: read.bundle, status: 'ok', path: read.path }
  const sourceHash = typeof options.sourceHash === 'string' ? options.sourceHash : ''
  return {
    bundle: createEmptyBundle(checkSegment(book, 'book'), checkSegment(code, 'code'), sourceHash),
    status: read.status,
    path: read.path,
    error: read.error,
    reason: read.reason,
  }
}

/* --------------------------------------------------------------- writes -- */

let tempCounter = 0

async function atomicWrite(path, text) {
  const dir = dirname(path)
  await mkdir(dir, { recursive: true })
  const temp = join(dir, `.bundle.${process.pid}.${tempCounter += 1}.${randomBytes(4).toString('hex')}.tmp`)
  let handle = null
  try {
    handle = await open(temp, 'wx')
    await handle.writeFile(text, 'utf8')
    await handle.sync().catch(() => {})
    await handle.close()
    handle = null
    let attempt = 0
    for (;;) {
      try {
        await rename(temp, path)
        break
      } catch (error) {
        const retryable = error !== null && typeof error === 'object' && ['EPERM', 'EACCES', 'EBUSY'].includes(error.code)
        if (!retryable || attempt >= 5) throw error
        attempt += 1
        await new Promise(resolve => setTimeout(resolve, 20 * attempt))
      }
    }
  } catch (error) {
    if (handle !== null) await handle.close().catch(() => {})
    await rm(temp, { force: true }).catch(() => {})
    throw error
  }
}

/**
 * Validate + atomically write a bundle (temp file in the same directory,
 * fsync, rename). Serializes to pretty JSON with a trailing newline, so equal
 * normalized content is equal bytes. Does **not** lock — call inside
 * `withBundleLock` when racing other writers.
 *
 * @param {string | {libraryDir?: string}} library - library root or active-library object.
 * @param {string} book - book id / name.
 * @param {string} code - chapter code.
 * @param {object} bundle - bundle; normalized and validated before writing (invalid input throws `MindmapValidationError` and leaves the old file untouched).
 * @returns {Promise<{path: string, bundle: object, bytes: number}>} normalized bundle that was written.
 */
export async function writeBundle(library, book, code, bundle) {
  const path = mindmapBundlePath(library, book, code)
  const normalized = normalizeBundle(bundle)
  const text = `${JSON.stringify(normalized, null, 2)}\n`
  await atomicWrite(path, text)
  return { path, bundle: normalized, bytes: Buffer.byteLength(text, 'utf8') }
}

/**
 * Delete a chapter's bundle file and prune the now-empty `<code>` / `<book>`
 * directories. Does not lock and does not touch old `illustrations/`.
 * @param {string | {libraryDir?: string}} library - library root or active-library object.
 * @param {string} book - book id / name.
 * @param {string} code - chapter code.
 * @returns {Promise<{deleted: boolean, path: string}>} `deleted:false` when there was nothing to delete.
 */
export async function deleteBundle(library, book, code) {
  const path = mindmapBundlePath(library, book, code)
  try {
    await rm(path, { force: false })
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return { deleted: false, path }
    throw error
  }
  // Best-effort prune: <code>/ then <book>/; never above the per-book folder.
  for (const dir of [dirname(path), dirname(dirname(path))]) {
    try {
      await rmdir(dir)
    } catch {
      break
    }
  }
  return { deleted: true, path }
}

/* ---------------------------------------------------------------- locks -- */

/** Per-bundle FIFO tail promises; key = absolute bundle path (lowercased on Windows). */
const lockTails = new Map()

/**
 * Serialize work on one bundle within this process. Callbacks run one at a
 * time in call order; a thrown callback releases the lock for the next one.
 * Not re-entrant: inside `fn` call `readBundle`/`writeBundle`, not
 * `withBundleLock`/`updateBundle` again for the same bundle.
 *
 * @template T
 * @param {string | {libraryDir?: string}} library - library root or active-library object.
 * @param {string} book - book id / name.
 * @param {string} code - chapter code.
 * @param {() => Promise<T> | T} fn - critical section.
 * @returns {Promise<T>} whatever `fn` returns.
 */
export async function withBundleLock(library, book, code, fn) {
  if (typeof fn !== 'function') throw new TypeError('withBundleLock 需要回调函数')
  const key = mindmapBundlePath(library, book, code)
  const lockKey = process.platform === 'win32' ? key.toLowerCase() : key
  const previous = lockTails.get(lockKey) ?? Promise.resolve()
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const tail = previous.catch(() => {}).then(() => gate)
  lockTails.set(lockKey, tail)
  await previous.catch(() => {})
  try {
    return await fn()
  } finally {
    release()
    if (lockTails.get(lockKey) === tail) lockTails.delete(lockKey)
  }
}

/**
 * Locked read → mutate → validate → write helper (prevents lost updates).
 *
 * `mutator(current, read)` receives the current bundle or `null` (missing,
 * or invalid) and the raw read result. Return
 * the next bundle to write it, or `null`/`undefined`/the same object to skip
 * writing. Returning a new bundle from an `invalid` read overwrites the
 * corrupt file. `rev`/`updatedAt` are the mutator's job (the `apply*` helpers
 * in `schema.js` bump them).
 *
 * @param {string | {libraryDir?: string}} library - library root or active-library object.
 * @param {string} book - book id / name.
 * @param {string} code - chapter code.
 * @param {(current: object|null, read: object) => object|null|undefined|Promise<object|null|undefined>} mutator - pure-ish update.
 * @returns {Promise<{changed: boolean, bundle: object|null, status: 'ok'|'missing'|'invalid', path: string, error?: string}>}
 */
export async function updateBundle(library, book, code, mutator) {
  if (typeof mutator !== 'function') throw new TypeError('updateBundle 需要 mutator 函数')
  return withBundleLock(library, book, code, async () => {
    const read = await readBundle(library, book, code)
    const current = read.status === 'ok' ? read.bundle : null
    const next = await mutator(current, read)
    if (next === null || next === undefined || (read.status === 'ok' && next === current)) {
      return { changed: false, bundle: current, status: read.status, path: read.path, error: read.error }
    }
    const written = await writeBundle(library, book, code, next)
    return { changed: true, bundle: written.bundle, status: read.status, path: written.path, error: read.error }
  })
}

/** Internal helpers exported for tests only. */
export const __test = Object.freeze({ libraryRootOf, atomicWrite, lockTails })
