/**
 * Book-id repair after an external rename.
 *
 * A book's id is its folder name under `分片/` (or its file name under
 * `整本/`). Renaming that folder outside the workbench leaves the shelf lists,
 * the remembered position and the session links pointing at an id the catalog
 * no longer has — the book silently drops out of its shelf.
 *
 * Guessing is not allowed, but the rename ledger the splitter keeps
 * (`<库根>/缓存/重命名记录/*.json`) records the old directory and the new
 * chapter file names, and a chapter file starts with the new book id:
 *
 *   { "dir": "...\\分片\\Algebra Revised Third Edition (Serge Lang)...",
 *     "old": "..._17-97.pdf",
 *     "new": "Algebra_Lang_c01_ChapterI_Groups_p017-097.pdf" }
 *
 * So an unambiguous old → new mapping can be rebuilt, and only ids that are
 * genuinely gone are rewritten. Conflicting or ambiguous ledgers are skipped
 * and reported.
 *
 * @module dsh-pdf-workbench/book-ids
 */
import { copyFile, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

/** Where the splitter keeps its rename records, relative to the library root. */
const LEDGER_DIR = ['缓存', '重命名记录']

/** A chapter file name: `<book id>_cNN_<title>_p...pdf`. */
const CHAPTER_FILE = /^(.+?)_c\d{2,3}_/u

/** Stores repaired on demand, in write order. */
const STORE_FILES = ['shelves.json', 'state.json', 'links.json', 'pending.json']

/**
 * The book ids that exist on disk: every folder under `分片/` and every PDF
 * under `整本/`, across all libraries. Shelves for several libraries share one
 * file, so the check has to know all of them or every other library looks
 * dangling.
 * @param {string[]} libraryDirs - library roots.
 * @returns {Promise<string[]>} the ids.
 */
export async function collectBookIds(libraryDirs) {
  const ids = new Set()
  for (const libraryDir of Array.isArray(libraryDirs) ? libraryDirs : []) {
    if (typeof libraryDir !== 'string' || libraryDir === '') continue
    for (const entry of await readdir(join(libraryDir, '分片'), { withFileTypes: true }).catch(() => [])) {
      if (entry.isDirectory()) ids.add(entry.name)
    }
    for (const name of await readdir(join(libraryDir, '整本')).catch(() => [])) {
      if (!name.toLowerCase().endsWith('.pdf')) continue
      ids.add(name.slice(0, -4))
    }
  }
  return [...ids]
}

/**
 * Read every ledger file and vote for the new id of each old directory.
 * @param {string} libraryDir - library root.
 * @returns {Promise<Map<string, Set<string>>>} old id → candidate new ids.
 */
export async function readRenameLedger(libraryDir) {
  const votes = new Map()
  const dir = join(libraryDir, ...LEDGER_DIR)
  const files = await readdir(dir).catch(() => [])
  for (const name of files) {
    if (!name.toLowerCase().endsWith('.json')) continue
    let parsed = null
    try {
      parsed = JSON.parse(await readFile(join(dir, name), 'utf8'))
    } catch {
      continue
    }
    const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : []
    for (const row of rows) {
      if (row === null || typeof row !== 'object') continue
      if (typeof row.dir !== 'string' || typeof row.new !== 'string') continue
      const oldId = basename(row.dir)
      const match = CHAPTER_FILE.exec(basename(row.new))
      if (oldId === '' || match === null) continue
      const newId = match[1]
      if (newId === '' || newId === oldId) continue
      if (!votes.has(oldId)) votes.set(oldId, new Set())
      votes.get(oldId).add(newId)
    }
  }
  return votes
}

/**
 * Keep the ledger entries that are safe to apply: one candidate, the new id
 * exists now, the old one does not.
 * @param {Map<string, Set<string>>} votes - ledger votes.
 * @param {Set<string>} currentIds - ids the catalog has now.
 * @returns {{ mapping: Map<string, string>, conflicts: string[] }} the mapping.
 */
export function settleMapping(votes, currentIds) {
  const mapping = new Map()
  const conflicts = []
  for (const [oldId, candidates] of votes) {
    if (currentIds.has(oldId)) continue
    const list = [...candidates].filter(id => currentIds.has(id))
    if (list.length === 1) mapping.set(oldId, list[0])
    else if (list.length > 1) conflicts.push(oldId)
  }
  return { mapping, conflicts }
}

/**
 * Read one JSON store, or null when it is absent/unreadable.
 * @param {string} path - store file.
 * @returns {Promise<object | null>} the parsed value.
 */
async function readStore(path) {
  const raw = await readFile(path, 'utf8').catch(() => null)
  if (raw === null) return null
  try {
    const parsed = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

/**
 * Every book id a store mentions, with the store's name.
 * @param {string} name - store file name.
 * @param {object | null} value - parsed store.
 * @returns {string[]} ids.
 */
export function idsInStore(name, value) {
  if (value === null) return []
  const ids = new Set()
  if (name === 'shelves.json') {
    const libraries = value.libraries !== null && typeof value.libraries === 'object' ? value.libraries : {}
    for (const entry of Object.values(libraries)) {
      if (entry === null || typeof entry !== 'object') continue
      for (const id of Array.isArray(entry.hidden) ? entry.hidden : []) ids.add(id)
      for (const id of Array.isArray(entry.main) ? entry.main : []) ids.add(id)
      for (const shelf of Array.isArray(entry.shelves) ? entry.shelves : []) {
        for (const id of Array.isArray(shelf?.books) ? shelf.books : []) ids.add(id)
      }
    }
    return [...ids].filter(id => typeof id === 'string' && id !== '')
  }
  if (name === 'state.json') {
    if (typeof value.bookId === 'string' && value.bookId !== '') ids.add(value.bookId)
    if (value.reader !== null && typeof value.reader === 'object' && typeof value.reader.bookId === 'string') ids.add(value.reader.bookId)
    if (value.expandedByBook !== null && typeof value.expandedByBook === 'object') {
      for (const id of Object.keys(value.expandedByBook)) ids.add(id)
    }
    if (value.lastReadByBook !== null && typeof value.lastReadByBook === 'object') {
      for (const id of Object.keys(value.lastReadByBook)) ids.add(id)
    }
    return [...ids].filter(id => typeof id === 'string' && id !== '')
  }
  if (name === 'links.json') {
    const links = value.links !== null && typeof value.links === 'object' ? value.links : {}
    for (const list of Object.values(links)) {
      for (const link of Array.isArray(list) ? list : []) {
        if (link !== null && typeof link === 'object' && typeof link.bookId === 'string') ids.add(link.bookId)
      }
    }
    return [...ids]
  }
  if (name === 'pending.json') {
    const entries = value.entries !== null && typeof value.entries === 'object' ? value.entries : {}
    for (const entry of Object.values(entries)) {
      if (entry !== null && typeof entry === 'object' && typeof entry.bookId === 'string') ids.add(entry.bookId)
    }
    return [...ids]
  }
  return []
}

/**
 * Rewrite one store's ids in place. Only the id strings change; the shape,
 * version and every other field are kept as they were.
 * @param {string} name - store file name.
 * @param {object} value - parsed store.
 * @param {Map<string, string>} mapping - old → new.
 * @returns {{ changed: number, value: object }} the rewritten store.
 */
export function rewriteStore(name, value, mapping) {
  const mapId = id => (typeof id === 'string' && mapping.has(id) ? mapping.get(id) : id)
  let changed = 0
  const replaceList = list => {
    if (!Array.isArray(list)) return list
    return list.map(id => {
      const next = mapId(id)
      if (next !== id) changed += 1
      return next
    })
  }
  let next = value
  if (name === 'shelves.json') {
    const libraries = value.libraries !== null && typeof value.libraries === 'object' ? value.libraries : {}
    const rebuilt = {}
    for (const [key, entry] of Object.entries(libraries)) {
      if (entry === null || typeof entry !== 'object') {
        rebuilt[key] = entry
        continue
      }
      rebuilt[key] = {
        ...entry,
        hidden: replaceList(entry.hidden),
        main: replaceList(entry.main),
        shelves: Array.isArray(entry.shelves)
          ? entry.shelves.map(shelf => (shelf !== null && typeof shelf === 'object' ? { ...shelf, books: replaceList(shelf.books) } : shelf))
          : entry.shelves,
      }
    }
    next = { ...value, libraries: rebuilt }
  } else if (name === 'state.json') {
    const expanded = {}
    if (value.expandedByBook !== null && typeof value.expandedByBook === 'object') {
      for (const [key, list] of Object.entries(value.expandedByBook)) {
        const nextKey = mapId(key)
        if (nextKey !== key) changed += 1
        expanded[nextKey] = list
      }
    }
    const reader = value.reader !== null && typeof value.reader === 'object'
      ? { ...value.reader, bookId: mapId(value.reader.bookId) }
      : value.reader
    if (reader !== null && typeof reader === 'object' && reader.bookId !== value.reader.bookId) changed += 1
    const bookId = mapId(value.bookId)
    if (bookId !== value.bookId) changed += 1
    const lastReadByBook = {}
    if (value.lastReadByBook !== null && typeof value.lastReadByBook === 'object') {
      for (const [key, code] of Object.entries(value.lastReadByBook)) {
        const nextKey = mapId(key)
        if (nextKey !== key) changed += 1
        lastReadByBook[nextKey] = code
      }
    }
    next = {
      ...value,
      bookId,
      expandedByBook: expanded,
      ...(value.lastReadByBook !== null && typeof value.lastReadByBook === 'object'
        ? { lastReadByBook }
        : {}),
      reader,
    }
  } else if (name === 'links.json') {
    const links = value.links !== null && typeof value.links === 'object' ? value.links : {}
    const rebuilt = {}
    for (const [session, list] of Object.entries(links)) {
      rebuilt[session] = Array.isArray(list)
        ? list.map(link => {
          if (link === null || typeof link !== 'object') return link
          const nextId = mapId(link.bookId)
          if (nextId !== link.bookId) changed += 1
          return { ...link, bookId: nextId }
        })
        : list
    }
    next = { ...value, links: rebuilt }
  } else if (name === 'pending.json') {
    const entries = value.entries !== null && typeof value.entries === 'object' ? value.entries : {}
    const rebuilt = {}
    for (const [session, entry] of Object.entries(entries)) {
      if (entry === null || typeof entry !== 'object') {
        rebuilt[session] = entry
        continue
      }
      const nextId = mapId(entry.bookId)
      if (nextId !== entry.bookId) changed += 1
      rebuilt[session] = { ...entry, bookId: nextId }
    }
    next = { ...value, entries: rebuilt }
  }
  return { changed, value: next }
}

/**
 * Scan the stores against the catalog and the ledger. Read-only.
 * @param {{ libraryDir: string, dataDir: string, currentIds: string[] }} options - the library and the ids that exist now.
 * @returns {Promise<{ dangling: { id: string, stores: string[] }[], mapping: { old: string, new: string }[], conflicts: string[], unmapped: string[] }>} the report.
 */
export async function scanBookIds(options) {
  const current = new Set((Array.isArray(options.currentIds) ? options.currentIds : []).filter(id => typeof id === 'string' && id !== ''))
  const stores = new Map()
  const places = new Map()
  for (const name of STORE_FILES) {
    const value = await readStore(join(options.dataDir, name))
    stores.set(name, value)
    for (const id of idsInStore(name, value)) {
      if (current.has(id)) continue
      if (!places.has(id)) places.set(id, [])
      places.get(id).push(name)
    }
  }
  const votes = await readRenameLedger(options.libraryDir)
  const { mapping, conflicts } = settleMapping(votes, current)
  const dangling = [...places].map(([id, list]) => ({ id, stores: [...new Set(list)] }))
  const usable = mapping
  const repaired = new Map([...usable].filter(([oldId]) => places.has(oldId)))
  return {
    dangling,
    mapping: [...repaired].map(([oldId, newId]) => ({ old: oldId, new: newId })),
    conflicts,
    unmapped: dangling.map(item => item.id).filter(id => !repaired.has(id)),
  }
}

/** Per-book folders that must follow the id, relative to the library root. */
const SIDECAR_DIRS = [
  ['.pdfdesk', 'questions'],
  ['.pdfdesk', 'bookmarks'],
  ['.pdfdesk', 'attachments'],
  ['.pdfdesk', 'cache'],
  // The canonical chapter exercise index (片 A) carries the book id in its path
  // and its rows; it must follow an externally renamed book like the rest.
  ['.pdfdesk', 'exercises'],
  ['产物'],
]

/**
 * Apply the safe part of the scan: back up the stores, rewrite only the ids the
 * ledger maps unambiguously, move the per-book folders along, and write the
 * stores back atomically.
 * @param {{ libraryDir: string, dataDir: string, currentIds: string[] }} options - the library and the ids that exist now.
 * @returns {Promise<{ report: object, applied: { old: string, new: string }[], files: string[], moved: string[], backup: string }>} what happened.
 */
export async function repairBookIds(options) {
  const report = await scanBookIds(options)
  const mapping = new Map(report.mapping.map(item => [item.old, item.new]))
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
  const backup = join(options.dataDir, 'backup', `book-ids-${stamp}`)
  const files = []
  const moved = []
  if (mapping.size === 0) return { report, applied: [], files, moved, backup }
  await mkdir(backup, { recursive: true })
  for (const name of STORE_FILES) {
    const path = join(options.dataDir, name)
    const raw = await readFile(path, 'utf8').catch(() => null)
    if (raw === null) continue
    let parsed = null
    try {
      parsed = JSON.parse(raw)
    } catch {
      continue
    }
    if (parsed === null || typeof parsed !== 'object') continue
    const { changed, value } = rewriteStore(name, parsed, mapping)
    if (changed === 0) continue
    await copyFile(path, join(backup, name))
    const temporary = `${path}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    await rename(temporary, path)
    files.push(name)
  }
  // The per-book folders belong to the old id too: questions, bookmarks,
  // attachments, the extracted-text cache and the produced artifacts.
  for (const [oldId, newId] of mapping) {
    for (const parts of SIDECAR_DIRS) {
      const from = join(options.libraryDir, ...parts, oldId)
      const to = join(options.libraryDir, ...parts, newId)
      const source = await stat(from).catch(() => null)
      if (source === null || !source.isDirectory()) continue
      if ((await stat(to).catch(() => null)) !== null) continue
      await rename(from, to).catch(() => {})
      moved.push(`${parts.join('/')}/${oldId}`)
    }
  }
  return { report, applied: report.mapping, files, moved, backup }
}
