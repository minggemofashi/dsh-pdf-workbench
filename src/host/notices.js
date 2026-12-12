/**
 * The reader's failure log.
 *
 * A failure notice is worth keeping after its bar is closed: the user can go
 * back and reproduce it, and whoever debugs the plugin can read the same file
 * without a screenshot. It is deliberately disposable — the one
 * 「清理不重要缓存」 button deletes it with the other rebuildable caches.
 *
 *   ~/.dsh/pdfdesk/notices.json
 *     { format: 1, notices: [ { at, book, code, page, text } ] }
 *
 * Newest first, capped, atomic write; a damaged file reads as an empty list so
 * a half-written log can never block the reader.
 *
 * @module dsh-pdf-workbench/notices
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** On-disk schema version. */
export const NOTICES_FORMAT = 1

/** How many failures are kept; the settings list is a debugging aid, not a log server. */
export const MAX_NOTICES = 50

/** Longest accepted notice text. */
const MAX_TEXT = 500

/** Longest accepted book title / chapter code. */
const MAX_LABEL = 120
const MAX_CODE = 40

/**
 * One log file path.
 * @param {string} dataDir - the plugin data directory.
 * @returns {string} absolute path.
 */
export function noticesFile(dataDir) {
  return join(dataDir, 'notices.json')
}

/**
 * A notice row before validation: a browser post body or a stored entry.
 * @typedef {object} StoredNotice
 * @property {unknown} [at] - timestamp, ISO string or epoch ms.
 * @property {unknown} [book] - book title.
 * @property {unknown} [code] - chapter code.
 * @property {unknown} [page] - 1-based page number.
 * @property {unknown} [text] - the failure message.
 */

/**
 * One validated notice row.
 * @typedef {object} Notice
 * @property {string} at - ISO timestamp.
 * @property {string} book - book title, possibly empty.
 * @property {string} code - chapter code, possibly empty.
 * @property {number} page - page number, 0 when unknown.
 * @property {string} text - the failure message.
 */

/**
 * Keep one entry if it is usable.
 * @param {unknown} value - a post body or a stored row.
 * @param {number} [now] - timestamp for an entry that carries no valid `at`.
 * @returns {Notice | null} the entry, or null.
 */
function sanitizeNotice(value, now = Date.now()) {
  if (value === null || typeof value !== 'object') return null
  const stored = /** @type {StoredNotice} */ (value)
  const text = typeof stored.text === 'string' ? stored.text.trim().slice(0, MAX_TEXT) : ''
  if (text === '') return null
  const stamp = typeof stored.at === 'string' ? Date.parse(stored.at) : Number(stored.at)
  const at = Number.isFinite(stamp) && stamp > 0 ? new Date(stamp).toISOString() : new Date(now).toISOString()
  const page = Math.round(Number(stored.page))
  return {
    at,
    book: typeof stored.book === 'string' ? stored.book.trim().slice(0, MAX_LABEL) : '',
    code: typeof stored.code === 'string' ? stored.code.trim().slice(0, MAX_CODE) : '',
    page: Number.isFinite(page) && page > 0 ? page : 0,
    text,
  }
}

/** The tail of the write chain: two failures in the same second must not lose one. */
let writeQueue = Promise.resolve()

/**
 * Run one write after the previous one; a rejected task still releases the chain.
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
 * Read the stored notices, newest first.
 * @param {string} dataDir - the plugin data directory.
 * @returns {Promise<{ format: number, notices: Notice[] }>} the log (empty when absent or damaged).
 */
export async function readNotices(dataDir) {
  let parsed = null
  try {
    parsed = JSON.parse(await readFile(noticesFile(dataDir), 'utf8'))
  } catch {
    return { format: NOTICES_FORMAT, notices: [] }
  }
  const raw = parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.notices) ? parsed.notices : []
  const notices = []
  for (const value of raw) {
    const entry = sanitizeNotice(value)
    if (entry === null) continue
    notices.push(entry)
  }
  notices.sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
  return { format: NOTICES_FORMAT, notices: notices.slice(0, MAX_NOTICES) }
}

/**
 * Replace the log atomically.
 * @param {string} dataDir - the plugin data directory.
 * @param {Notice[]} notices - already sanitized, newest first.
 * @returns {Promise<void>} when the rename landed.
 */
async function writeNotices(dataDir, notices) {
  const target = noticesFile(dataDir)
  await mkdir(dirname(target), { recursive: true })
  const temporary = `${target}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify({ format: NOTICES_FORMAT, notices }, null, 2)}\n`, 'utf8')
  await rename(temporary, target)
}

/**
 * Prepend one failure and keep the list capped.
 * @param {string} dataDir - the plugin data directory.
 * @param {unknown} body - `{ book, code, page, text }` from the browser.
 * @returns {Promise<{ format: number, notices: Notice[] }>} the stored log.
 */
export function appendNotice(dataDir, body) {
  return serial(async () => {
    const entry = sanitizeNotice(body)
    const current = await readNotices(dataDir)
    if (entry === null) return current
    const notices = [entry, ...current.notices].slice(0, MAX_NOTICES)
    await writeNotices(dataDir, notices)
    return { format: NOTICES_FORMAT, notices }
  })
}

/**
 * Delete the log (the unimportant-cache button).
 * @param {string} dataDir - the plugin data directory.
 * @returns {Promise<number>} how many entries were removed.
 */
export function clearNotices(dataDir) {
  return serial(async () => {
    const current = await readNotices(dataDir)
    await rm(noticesFile(dataDir), { force: true })
    return current.notices.length
  })
}
