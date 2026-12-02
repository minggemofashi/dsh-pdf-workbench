/**
 * Per-library shelf organisation: hidden books and user-made shelves.
 *
 * Nothing here touches the filesystem of the library: these are just book id
 * lists the browser asked the Host to remember, keyed by library id so several
 * libraries can hide or group independently.
 *
 * Schema: `{ version: 1, libraries: { <libraryId>: { hidden, shelves, main } } }`,
 * atomic write. The tree rules themselves live in `domain/shelf-tree.js`; this
 * store only decides where the document lives.
 *
 * @module dsh-pdf-workbench/stores/shelves
 */
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { dedupeAncestorBooks, normalizedGroups } from '../domain/shelf-tree.js'

const VERSION = 1

/**
 * Sanitize one library's stored groups.
 *
 * The tree rules (parent must name a shelf, no cycles, bounded depth) live in
 * `domain/shelf-tree.js`; this store only decides where the document lives.
 * @param {unknown} value - stored groups.
 * @returns {{ hidden: string[], shelves: { id: string, name: string, books: string[], parent?: string }[], main: string[] }} safe groups.
 */
export function sanitizeGroups(value) {
  return normalizedGroups(value)
}

/** Durable per-library hidden list and shelves. */
export class ShelfGroups {
  /**
   * @param {string} file - absolute path of `shelves.json`.
   */
  constructor(file) {
    this.file = file
    this.data = {}
    this.ready = this.load()
  }

  async load() {
    let parsed
    try {
      parsed = JSON.parse(await readFile(this.file, 'utf8'))
    } catch {
      this.data = {}
      return
    }
    const libraries = parsed !== null && typeof parsed === 'object' && parsed.libraries !== null && typeof parsed.libraries === 'object'
      ? parsed.libraries
      : {}
    let migrated = false
    for (const [id, value] of Object.entries(libraries)) {
      const sanitized = sanitizeGroups(value)
      const { groups, removed } = dedupeAncestorBooks(sanitized)
      if (removed.length > 0) migrated = true
      this.data[id] = groups
    }
    if (!migrated) return
    // One-time repair of data written before the view started hiding ancestor
    // copies: keep a backup, then persist the cleaned document.
    try {
      const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
      const folder = join(dirname(this.file), 'backup')
      await mkdir(folder, { recursive: true })
      await copyFile(this.file, join(folder, `shelves-${stamp}.json`))
      await this.flush()
    } catch {
      // Keep the repaired view in memory; the next ordinary save persists it.
    }
  }

  /**
   * @param {string} libraryId - active library id.
   * @returns {Promise<{ hidden: string[], shelves: object[], main: string[] }>} its groups.
   */
  async get(libraryId) {
    await this.ready
    return this.data[libraryId] ?? { hidden: [], shelves: [], main: [] }
  }

  /**
   * Replace one library's groups. A body without `main` keeps the stored main
   * order: the ordinary save path (hide / add / delete) must not wipe sorting.
   * @param {string} libraryId - active library id.
   * @param {unknown} value - browser-provided groups.
   * @returns {Promise<{ hidden: string[], shelves: object[], main: string[] }>} the saved groups.
   */
  async put(libraryId, value) {
    await this.ready
    const sanitized = sanitizeGroups(value)
    const { groups: next } = dedupeAncestorBooks(sanitized)
    const source = value !== null && typeof value === 'object' ? value : {}
    if (!Array.isArray(source.main)) next.main = this.data[libraryId]?.main ?? []
    this.data[libraryId] = next
    await this.flush()
    return next
  }

  async flush() {
    await mkdir(dirname(this.file), { recursive: true })
    const temporary = `${this.file}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify({ version: VERSION, libraries: this.data }, null, 2)}\n`, 'utf8')
    await rename(temporary, this.file)
  }
}
