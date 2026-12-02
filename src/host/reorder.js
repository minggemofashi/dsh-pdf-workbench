/**
 * Atomic order commit for the shelf: one request rewrites the per-library
 * order in `shelves.json` (`shelves[].books`, `hidden`, `main`) and, when the
 * library has one, the `books` order inside `索引.json`.
 *
 * `main` is an order overlay, not membership: it may name a hidden or shelved
 * book, which simply drops out of the main shelf until it returns. Unknown ids
 * are ignored; index entries not named in `main` keep their relative order at
 * the end.
 *
 * @module dsh-pdf-workbench/reorder
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { sanitizeGroups } from './stores/shelves.js'

const MAX_ORDER = 2000
const ID = /^[^\\/:*?"<>|]{1,200}$/
const HASH_SUFFIX = /@[a-z0-9]{1,8}$/

/**
 * Sanitize a book-id order: strings only, no duplicates, bounded.
 * @param {unknown} value - the browser's order.
 * @returns {string[]} the safe order.
 */
function orderIds(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const ids = []
  for (const item of value) {
    if (typeof item !== 'string' || !ID.test(item) || seen.has(item)) continue
    seen.add(item)
    ids.push(item)
    if (ids.length >= MAX_ORDER) break
  }
  return ids
}

/**
 * Write a file through a sibling temp file, then rename. Rename is atomic on
 * the same volume, so a reader never sees a half-written JSON document.
 * @param {string} file - target file.
 * @param {string} text - complete contents.
 * @returns {Promise<void>}
 */
async function atomicWrite(file, text) {
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, text, 'utf8')
  await rename(temporary, file)
}

/**
 * Read `索引.json` without ever writing it on a parse failure.
 * @param {string} indexPath - absolute path.
 * @returns {Promise<{ status: 'ok', text: string, parsed: object } | { status: 'missing' } | { status: 'invalid' }>} the outcome.
 */
async function readIndex(indexPath) {
  let text
  try {
    text = await readFile(indexPath, 'utf8')
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return { status: 'missing' }
    throw error
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return { status: 'invalid' }
  }
  if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.books)) return { status: 'invalid' }
  return { status: 'ok', text, parsed }
}

/**
 * Reorder the `books` array inside `索引.json` by the catalog ids in `main`.
 * Every field keeps its value; the file is re-serialized with two-space
 * indentation, so hand formatting is not preserved.
 * @param {string} indexPath - absolute path.
 * @param {string[]} main - ordered catalog ids.
 * @returns {Promise<{ status: 'missing'|'invalid'|'unchanged'|'reordered', before: string }>} outcome and the old text for rollback.
 */
async function reorderIndex(indexPath, main) {
  const source = await readIndex(indexPath)
  if (source.status !== 'ok') return { status: source.status, before: '' }
  const books = source.parsed.books
  const byId = new Map()
  const used = new Set()
  for (const entry of books) {
    if (entry === null || typeof entry !== 'object' || typeof entry.id !== 'string') continue
    if (!byId.has(entry.id)) byId.set(entry.id, entry)
  }
  const ordered = []
  for (const id of main) {
    // Catalog ids can carry an `@hash` suffix for two books with one short name;
    // the authored index only knows the base id.
    const base = String(id).replace(HASH_SUFFIX, '')
    const entry = byId.get(base)
    if (entry === undefined || used.has(entry)) continue
    used.add(entry)
    ordered.push(entry)
  }
  for (const entry of books) {
    if (!used.has(entry)) ordered.push(entry)
  }
  if (ordered.every((entry, index) => entry === books[index])) {
    return { status: 'unchanged', before: source.text }
  }
  source.parsed.books = ordered
  await atomicWrite(indexPath, `${JSON.stringify(source.parsed, null, 2)}\n`)
  return { status: 'reordered', before: source.text }
}

/**
 * Commit one whole reorder.
 *
 * Validation order matters: groups are sanitized before anything is written,
 * then `索引.json` is rewritten, then `shelves.json`. If the shelves write
 * fails, the index is restored from its previous text. A crash between the
 * two renames can still leave the index ahead; shelf order is authoritative,
 * so the visible shelf is unchanged until the next successful commit.
 *
 * @param {{ shelves: object, indexPath: string, libraryId: string, groups: object, main: string[] }} input - the action.
 * @returns {Promise<{ groups: object, main: string[], index: string }>} saved groups and index outcome.
 */
export async function commitReorder(input) {
  const body = input === null || input === undefined ? {} : input
  const groups = body.groups !== null && typeof body.groups === 'object' ? body.groups : {}
  if (!Array.isArray(groups.hidden) || !Array.isArray(groups.shelves)) {
    throw new Error('groups.hidden and groups.shelves must be arrays')
  }
  const main = orderIds(body.main)
  const nextGroups = sanitizeGroups({ hidden: groups.hidden, shelves: groups.shelves, main })
  const index = await reorderIndex(body.indexPath, main)
  try {
    const saved = await body.shelves.put(body.libraryId, nextGroups)
    return { groups: saved, main: saved.main, index: index.status }
  } catch (error) {
    if (index.status === 'reordered') {
      try {
        await atomicWrite(body.indexPath, index.before)
      } catch {
        // The original failure matters more than a failed rollback; the index
        // is still the authored file, just in the new order.
      }
    }
    throw error
  }
}
