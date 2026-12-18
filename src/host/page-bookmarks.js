/**
 * Page-identity bookmarks shared by copies of the same book.
 *
 * Legacy `<book>/<code>.json` files stay untouched. New writes promote the
 * visible list into one per-book shared store keyed by rendered page
 * fingerprint + occurrence, so duplicate blank/template pages never collapse.
 * Per-chapter resolution only maps keys present in this chapter; tombstones
 * suppress deleted legacy ids so reopening the old file cannot resurrect them.
 *
 *   <library>/.pdfdesk/bookmarks/<book>/_shared.json
 *     { format:1, book, bookmarks:[{id,title,key,createdAt,updatedAt}],
 *       tombstones:[{id,deletedAt}] }
 *
 * @module dsh-pdf-workbench/page-bookmarks
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

export const PAGE_BOOKMARKS_FORMAT = 1
export const PAGE_POSITION_FORMAT = 1
const ID = /^b-[A-Za-z0-9._-]{1,64}$/u
const MAX_TITLE = 100
const MAX_SHARED = 1000
const MAX_TOMBSTONES = 2000
const SEGMENT = /^[^\\/:*?"<>|]{1,200}$/u

/**
 * Fingerprint keys with occurrence disambiguation inside one ordered sequence.
 * Identical blank/template pages get different occurrence numbers and cannot
 * alias each other.
 * @param {string[]} fingerprints - rendered page fingerprints in reading order.
 * @returns {string[]} `<sha256>:<occurrence>` keys.
 */
export function fingerprintSequenceKeys(fingerprints) {
  const counts = new Map()
  return (Array.isArray(fingerprints) ? fingerprints : []).map(fingerprint => {
    const occurrence = counts.get(fingerprint) ?? 0
    counts.set(fingerprint, occurrence + 1)
    return `${String(fingerprint)}:${occurrence}`
  })
}

/**
 * Keys of this chapter's pages in the canonical whole-book sequence. When a
 * split manifest gives the parent range and parent fingerprints, occurrence is
 * counted from the book's first page rather than restarting at the child copy.
 * A mismatch falls back to a private non-shareable key instead of guessing.
 * @param {string[]} localFingerprints - this source's page fingerprints.
 * @param {string[] | null} [parentFingerprints] - canonical sequence, when known.
 * @param {number} [from] - canonical 1-based page number of local page 1.
 * @returns {string[]} keys aligned to localFingerprints.
 */
export function canonicalPageKeys(localFingerprints, parentFingerprints = null, from = 1) {
  const local = Array.isArray(localFingerprints) ? localFingerprints : []
  const localKeys = fingerprintSequenceKeys(local)
  const parent = Array.isArray(parentFingerprints) ? parentFingerprints : null
  const start = Number.isInteger(from) && from >= 1 ? from : 1
  if (parent === null) return localKeys
  const parentKeys = fingerprintSequenceKeys(parent)
  return local.map((fingerprint, index) => {
    const canonicalIndex = start - 1 + index
    if (canonicalIndex < 0 || canonicalIndex >= parent.length || parent[canonicalIndex] !== fingerprint) {
      return `${String(fingerprint)}:unmapped:${index}`
    }
    return parentKeys[canonicalIndex]
  })
}

function sameFilePath(left, right) {
  const normal = value => resolve(String(value ?? '')).replace(/\\/gu, '/').toLowerCase()
  return normal(left) === normal(right) && normal(left) !== ''
}

/**
 * Canonical page keys for one chapter PDF. A same-book split manifest maps a
 * child's pages back to the parent sequence; occurrence numbers come from the
 * parent so repeated blank/template pages cannot collapse. Returns null when
 * no fingerprint source is available (callers keep legacy behaviour).
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {string | null} source - chapter PDF path.
 * @param {{ fingerprints?: Function } | null} vault - OCR vault bridge.
 * @returns {Promise<string[] | null>} keys aligned to the chapter's pages.
 */
export async function chapterPageKeys(libraryDir, book, code, source, vault) {
  if (source === null || source === undefined || source === '' || vault === null || vault === undefined || typeof vault.fingerprints !== 'function') return null
  let localFingerprints
  try {
    localFingerprints = await vault.fingerprints(source)
  } catch {
    return null
  }
  let parentFingerprints = null
  let from = 1
  try {
    const manifest = JSON.parse(await readFile(join(libraryDir, '分片', book, '拆分清单.json'), 'utf8'))
    if (typeof manifest?.input === 'string' && sameFilePath(manifest.input, source)) {
      parentFingerprints = localFingerprints
    } else {
      const parts = Array.isArray(manifest?.parts) ? manifest.parts : []
      const part = parts.find(item => item !== null && typeof item === 'object' && sameFilePath(item.path, source))
      if (part !== undefined) {
        const start = Number(part.from)
        if (Number.isInteger(start) && start >= 1) {
          from = start
          try {
            parentFingerprints = await vault.fingerprints(manifest.input)
          } catch {
            parentFingerprints = null
          }
        }
      }
    }
  } catch {
    // No manifest: this source's own sequence is the identity sequence.
  }
  return canonicalPageKeys(localFingerprints, parentFingerprints, from)
}

/** One book's shared page-identity bookmark file. */
export function sharedBookmarksFile(libraryDir, book) {
  if (typeof book !== 'string' || !SEGMENT.test(book) || book === '.' || book === '..') throw new Error('书不合法')
  return join(libraryDir, '.pdfdesk', 'bookmarks', book, '_shared.json')
}

/** One book's latest shared reading position file, beside its shared bookmarks. */
export function readingPositionFile(libraryDir, book) {
  if (typeof book !== 'string' || !SEGMENT.test(book) || book === '.' || book === '..') throw new Error('书不合法')
  return join(libraryDir, '.pdfdesk', 'bookmarks', book, '_position.json')
}

/**
 * Latest canonical page read anywhere in this book family.
 * @returns {Promise<{format:number, book:string, pageKey:string, updatedAt:number} | null>}
 */
export async function readSharedReadingPosition(libraryDir, book) {
  let parsed
  try {
    parsed = JSON.parse(await readFile(readingPositionFile(libraryDir, book), 'utf8'))
  } catch {
    return null
  }
  if (parsed === null || typeof parsed !== 'object' || parsed.format !== PAGE_POSITION_FORMAT) return null
  if (typeof parsed.pageKey !== 'string' || parsed.pageKey === '' || !Number.isFinite(Number(parsed.updatedAt))) return null
  return { format: PAGE_POSITION_FORMAT, book, pageKey: parsed.pageKey, updatedAt: Number(parsed.updatedAt) }
}

/**
 * Record the latest read page, last write wins only when its timestamp is not
 * older than the stored one (a delayed stale request cannot move the reader).
 * @returns {Promise<{format:number, book:string, pageKey:string, updatedAt:number}>} stored value.
 */
export async function writeSharedReadingPosition(libraryDir, book, input) {
  const target = readingPositionFile(libraryDir, book)
  const existing = await readSharedReadingPosition(libraryDir, book)
  const pageKey = typeof input?.pageKey === 'string' ? input.pageKey : ''
  const stamp = Number(input?.updatedAt)
  if (pageKey === '' || !pageKey.includes(':') || !Number.isFinite(stamp) || stamp <= 0) throw new Error('阅读位置不合法')
  if (existing !== null && existing.updatedAt > stamp) return existing
  const record = { format: PAGE_POSITION_FORMAT, book, pageKey, updatedAt: stamp }
  const temporary = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  await mkdir(dirname(target), { recursive: true })
  await writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`, 'utf8')
  await rename(temporary, target)
  return record
}

function cleanTitle(value, fallback) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, MAX_TITLE) : fallback
}

function sanitizeShared(raw, index) {
  if (raw === null || typeof raw !== 'object') return null
  const id = typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : ''
  const key = typeof raw.key === 'string' && raw.key.includes(':') ? raw.key : ''
  if (id === '' || key === '') return null
  const created = Number(raw.createdAt)
  const updated = Number(raw.updatedAt)
  return {
    id,
    title: cleanTitle(raw.title, `书签 ${index + 1}`),
    key,
    createdAt: Number.isFinite(created) && created > 0 ? created : Date.now(),
    updatedAt: Number.isFinite(updated) && updated > 0 ? updated : Date.now(),
  }
}

function sanitizeTombstones(raw) {
  const tombstones = new Map()
  for (const value of Array.isArray(raw) ? raw : []) {
    if (value === null || typeof value !== 'object') continue
    const id = typeof value.id === 'string' && ID.test(value.id) ? value.id : ''
    if (id === '') continue
    const deletedAt = Number(value.deletedAt)
    tombstones.set(id, Number.isFinite(deletedAt) && deletedAt > 0 ? deletedAt : Date.now())
  }
  return [...tombstones.entries()]
    .sort((left, right) => left[1] - right[1])
    .slice(-MAX_TOMBSTONES)
    .map(([id, deletedAt]) => ({ id, deletedAt }))
}

/**
 * Read one book's shared bookmark record. Missing/damaged files read empty.
 * @returns {Promise<{ format: number, book: string, bookmarks: object[], tombstones: {id:string,deletedAt:number}[] }>}
 */
export async function readSharedPageBookmarks(libraryDir, book) {
  const empty = { format: PAGE_BOOKMARKS_FORMAT, book, bookmarks: [], tombstones: [] }
  let parsed
  try {
    parsed = JSON.parse(await readFile(sharedBookmarksFile(libraryDir, book), 'utf8'))
  } catch {
    return empty
  }
  if (parsed === null || typeof parsed !== 'object' || parsed.format !== PAGE_BOOKMARKS_FORMAT) return empty
  const bookmarks = []
  const seen = new Set()
  for (const raw of Array.isArray(parsed.bookmarks) ? parsed.bookmarks : []) {
    const row = sanitizeShared(raw, bookmarks.length)
    if (row === null || seen.has(row.id)) continue
    seen.add(row.id)
    bookmarks.push(row)
    if (bookmarks.length >= MAX_SHARED) break
  }
  return {
    format: PAGE_BOOKMARKS_FORMAT,
    book,
    bookmarks: bookmarks.sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id)),
    tombstones: sanitizeTombstones(parsed.tombstones),
  }
}

/** Atomically persist one book's shared page bookmark record. */
export async function writeSharedPageBookmarks(libraryDir, record) {
  const target = sharedBookmarksFile(libraryDir, record.book)
  const clean = {
    format: PAGE_BOOKMARKS_FORMAT,
    book: record.book,
    bookmarks: (Array.isArray(record.bookmarks) ? record.bookmarks : []).slice(0, MAX_SHARED),
    tombstones: sanitizeTombstones(record.tombstones),
  }
  await mkdir(dirname(target), { recursive: true })
  const temporary = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  await writeFile(temporary, `${JSON.stringify(clean, null, 2)}\n`, 'utf8')
  await rename(temporary, target)
  return clean
}

/**
 * Legacy per-chapter rows plus shared rows whose page key is in this chapter,
 * filtered by tombstones and de-duplicated by id (shared row wins).
 * @param {object[]} local - rows from readBookmarks().
 * @param {{ bookmarks?: object[], tombstones?: object[] }} shared - shared record.
 * @param {string[]} localKeys - canonical key for each local page.
 * @returns {object[]} visible bookmarks in local page numbers.
 */
export function visibleChapterBookmarks(local, shared, localKeys) {
  const deleted = new Set((Array.isArray(shared?.tombstones) ? shared.tombstones : []).map(row => row?.id))
  const keyPage = new Map()
  ;(Array.isArray(localKeys) ? localKeys : []).forEach((key, index) => {
    if (!keyPage.has(key)) keyPage.set(key, index + 1)
  })
  const merged = new Map()
  for (const row of Array.isArray(local) ? local : []) {
    if (row === null || typeof row !== 'object' || typeof row.id !== 'string' || deleted.has(row.id)) continue
    const page = Math.round(Number(row.page))
    if (!Number.isFinite(page) || page < 1) continue
    merged.set(row.id, {
      id: row.id,
      title: cleanTitle(row.title, `第 ${page} 页`),
      page,
      createdAt: Number(row.createdAt) > 0 ? Number(row.createdAt) : Date.now(),
    })
  }
  for (const row of Array.isArray(shared?.bookmarks) ? shared.bookmarks : []) {
    if (row === null || typeof row !== 'object' || typeof row.id !== 'string' || deleted.has(row.id)) continue
    const page = keyPage.get(row.key)
    if (page === undefined) continue
    merged.set(row.id, {
      id: row.id,
      title: cleanTitle(row.title, `第 ${page} 页`),
      page,
      createdAt: Number(row.createdAt) > 0 ? Number(row.createdAt) : Date.now(),
    })
  }
  return [...merged.values()].sort((left, right) => left.page - right.page || left.createdAt - right.createdAt)
}

/**
 * Apply one chapter's whole-list save as page-identity writes.
 *
 * Rows absent from the submitted list are tombstoned (whether they came from
 * the legacy file or shared store). Present rows are promoted with this
 * chapter's canonical page key; tombstones cannot be resurrected by a stale
 * list. Legacy local files are never rewritten here.
 * @param {{ book: string, local: object[], shared: object, localKeys: string[], submitted: unknown, now?: number }} input
 * @returns {{ record: object, bookmarks: object[] }} next shared record and visible rows.
 */
export function applyChapterBookmarkList(input) {
  const now = Number.isFinite(input.now) ? Number(input.now) : Date.now()
  const localKeys = Array.isArray(input.localKeys) ? input.localKeys : []
  const shared = input.shared !== null && typeof input.shared === 'object' ? input.shared : {}
  const tombstones = new Map((Array.isArray(shared.tombstones) ? shared.tombstones : []).map(row => [row.id, Number(row.deletedAt) || now]))
  const active = new Map((Array.isArray(shared.bookmarks) ? shared.bookmarks : []).map(row => [row.id, { ...row }]))
  const before = visibleChapterBookmarks(input.local, { ...shared, tombstones: [...tombstones].map(([id, deletedAt]) => ({ id, deletedAt })) }, localKeys)
  const submitted = []
  const seen = new Set()
  for (const raw of Array.isArray(input.submitted) ? input.submitted : []) {
    if (raw === null || typeof raw !== 'object') continue
    const id = typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : ''
    const page = Math.round(Number(raw.page))
    if (id === '' || seen.has(id) || !Number.isFinite(page) || page < 1 || page > localKeys.length) continue
    seen.add(id)
    submitted.push({
      id,
      title: cleanTitle(raw.title, `第 ${page} 页`),
      page,
      createdAt: Number(raw.createdAt) > 0 ? Number(raw.createdAt) : now,
    })
  }
  for (const item of submitted) {
    if (tombstones.has(item.id)) continue
    const previous = active.get(item.id)
    active.set(item.id, {
      id: item.id,
      title: item.title,
      key: localKeys[item.page - 1],
      createdAt: previous?.createdAt ?? item.createdAt,
      updatedAt: now,
    })
  }
  for (const item of before) {
    if (seen.has(item.id)) continue
    active.delete(item.id)
    tombstones.set(item.id, now)
  }
  const record = {
    format: PAGE_BOOKMARKS_FORMAT,
    book: input.book,
    bookmarks: [...active.values()].slice(-MAX_SHARED).sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id)),
    tombstones: sanitizeTombstones([...tombstones].map(([id, deletedAt]) => ({ id, deletedAt }))),
  }
  return { record, bookmarks: visibleChapterBookmarks(input.local, record, localKeys) }
}
