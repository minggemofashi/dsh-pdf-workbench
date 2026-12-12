/**
 * The shelf tree: the one implementation of "where does a shelf live".
 *
 * A library's shelf organisation is one JSON document per library:
 *
 *   { hidden: string[], shelves: { id, name, books, parent? }[], main: string[] }
 *
 * `parent` is either another shelf's id, the literal `'hidden'` (a shelf filed
 * under the hidden-books collection), or absent (a root shelf). Nesting is
 * *where a book lives*, not a second tag on it: a book filed in a nested shelf
 * is not listed by its ancestors.
 *
 * Before this module the tree rules were split between the Host (which only
 * stored `parent`, without constraints) and the browser (which re-derived
 * children, walked chains and trusted a 60-level guard). Two of the defects
 * that produced — a cycle `a→b→a` was accepted, and deleting a parent left its
 * children dangling — are repaired here, in one place, and tested.
 *
 * Everything in this module is pure: it takes a document and returns a new one.
 * No filesystem, no clock, no randomness, no HTTP.
 *
 * @module dsh-pdf-workbench/domain/shelf-tree
 */

/** Most shelves one library may hold; matches what the browser will draw. */
export const MAX_SHELVES = 60

/** Most books one list may name. */
export const MAX_BOOKS = 2000

/** Deepest nesting the tree honours; beyond this a parent link is dropped. */
export const MAX_DEPTH = 60

/** A shelf id the browser generates (`g-` + base36). */
export const SHELF_ID = /^g-[a-z0-9-]{1,40}$/u

/** A book id is a folder name, so only a path-safe string is a book. */
const BOOK_ID = /^[^\\/:*?"<>|]{1,200}$/u

/** Why {@link normalizedGroups} changed something, for tests and diagnostics. */
const REPAIR = Object.freeze({
  DROPPED: 'dropped-shelf',
  DANGLING: 'dangling-parent',
  SELF: 'self-parent',
  CYCLE: 'cycle',
  TOO_DEEP: 'too-deep',
  DUPLICATE: 'duplicate-id',
})

/**
 * One shelf as stored: any field may be missing or of the wrong type, and every
 * one of them is re-checked by {@link analyzeGroups}.
 * @typedef {object} StoredShelf
 * @property {unknown} [id] - shelf id, as the browser generates it.
 * @property {unknown} [name] - the shelf's name.
 * @property {unknown} [books] - book ids filed in the shelf.
 * @property {unknown} [parent] - parent shelf id, `'hidden'`, or absent for a root shelf.
 */

/**
 * One validated shelf.
 * @typedef {object} Shelf
 * @property {string} id - shelf id.
 * @property {string} name - the shelf's name.
 * @property {string[]} books - book ids filed in the shelf.
 * @property {string} [parent] - parent shelf id or `'hidden'`; absent for a root shelf.
 */

/**
 * A stored document before normalization: any field may be missing or of the
 * wrong type, and every one of them is re-checked by {@link analyzeGroups}.
 * @typedef {object} StoredShelfDocument
 * @property {unknown} [hidden] - hidden book ids.
 * @property {unknown} [shelves] - the stored shelves.
 * @property {unknown} [main] - the main-shelf order overlay.
 */

/**
 * One normalized document: the shape the store writes and every pure function
 * in this module consumes.
 * @typedef {object} ShelfDocument
 * @property {string[]} hidden - hidden book ids.
 * @property {Shelf[]} shelves - the shelves, with parent links repaired.
 * @property {string[]} main - main-shelf order overlay.
 */

/**
 * One repair {@link analyzeGroups} made.
 * @typedef {object} ShelfRepair
 * @property {string} shelf - the shelf id, or '' when the entry had none.
 * @property {string} reason - why the repair was made.
 * @property {string} [parent] - the parent link that was dropped.
 */

/**
 * A normalized document plus the repairs made to it.
 * @typedef {object} ShelfAnalysis
 * @property {ShelfDocument} groups - the repaired document.
 * @property {ShelfRepair[]} repairs - what changed.
 */

/**
 * One book list, sanitized: path-safe, unique, bounded.
 * @param {unknown} value - candidate book list.
 * @returns {string[]} the usable ids, in stored order.
 */
function bookIds(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const ids = []
  for (const item of value) {
    if (typeof item !== 'string' || !BOOK_ID.test(item) || seen.has(item)) continue
    seen.add(item)
    ids.push(item)
    if (ids.length >= MAX_BOOKS) break
  }
  return ids
}

/**
 * One shelf's `parent`, sanitized to a shelf id, `'hidden'` or `undefined`.
 * @param {unknown} value - candidate parent.
 * @returns {string | undefined} the parent, or undefined when unusable.
 */
function parentOf(value) {
  if (value === 'hidden') return 'hidden'
  if (typeof value === 'string' && SHELF_ID.test(value)) return value
  return undefined
}

/**
 * Read a stored document, with every tree defect repaired.
 *
 * Repairs, in order:
 *   - an invalid or duplicate shelf is dropped (a duplicate keeps the first);
 *   - a parent that names no shelf is dropped (the shelf becomes a root one);
 *   - a shelf cannot be its own parent;
 *   - a cycle is broken by dropping the parent link of the shelf that closes it;
 *   - a chain deeper than {@link MAX_DEPTH} is cut at the depth limit.
 *
 * Repairs favour keeping the user's data: a broken link is dropped, the shelf
 * and its books survive as a root shelf.
 *
 * @param {unknown} value - stored groups.
 * @returns {ShelfDocument} a new document.
 */
export function normalizedGroups(value) {
  return analyzeGroups(value).groups
}

/**
 * {@link normalizedGroups} plus the list of repairs it made.
 *
 * @param {unknown} value - stored groups.
 * @returns {ShelfAnalysis} the document and what changed.
 */
export function analyzeGroups(value) {
  const source = /** @type {StoredShelfDocument} */ (value !== null && typeof value === 'object' ? value : {})
  const repairs = []
  const shelves = []
  const seen = new Set()
  for (const entry of /** @type {StoredShelf[]} */ (Array.isArray(source.shelves) ? source.shelves : [])) {
    if (entry === null || typeof entry !== 'object') {
      repairs.push({ shelf: '', reason: REPAIR.DROPPED })
      continue
    }
    if (typeof entry.id !== 'string' || !SHELF_ID.test(entry.id)) {
      repairs.push({ shelf: typeof entry.id === 'string' ? entry.id : '', reason: REPAIR.DROPPED })
      continue
    }
    if (seen.has(entry.id)) {
      repairs.push({ shelf: entry.id, reason: REPAIR.DUPLICATE })
      continue
    }
    const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, 60) : ''
    if (name === '') {
      repairs.push({ shelf: entry.id, reason: REPAIR.DROPPED })
      continue
    }
    seen.add(entry.id)
    shelves.push({ id: entry.id, name, books: bookIds(entry.books), parent: parentOf(entry.parent) })
    if (shelves.length >= MAX_SHELVES) break
  }

  const byId = new Map(shelves.map(shelf => [shelf.id, shelf]))
  for (const shelf of shelves) {
    if (shelf.parent === undefined) continue
    const parent = shelf.parent
    if (parent === shelf.id) {
      repairs.push({ shelf: shelf.id, reason: REPAIR.SELF, parent })
      shelf.parent = undefined
      continue
    }
    if (parent !== 'hidden' && !byId.has(parent)) {
      repairs.push({ shelf: shelf.id, reason: REPAIR.DANGLING, parent })
      shelf.parent = undefined
      continue
    }
    // Walk to the root once: a repeated id means this link closes a cycle, and
    // the height counts the hidden collection as a level of its own.
    const seen = new Set([shelf.id])
    let cursor = parent
    let level = 1
    let closed = false
    let dangling = false
    while (true) {
      if (seen.has(cursor)) {
        closed = true
        break
      }
      seen.add(cursor)
      const next = cursor === 'hidden' ? undefined : byId.get(cursor)
      if (cursor !== 'hidden' && next === undefined) {
        dangling = true
        break
      }
      level += 1
      if (cursor === 'hidden') break
      if (next === undefined || next.parent === undefined) break
      cursor = next.parent
    }
    if (closed) {
      repairs.push({ shelf: shelf.id, reason: REPAIR.CYCLE, parent })
      shelf.parent = undefined
    } else if (dangling) {
      repairs.push({ shelf: shelf.id, reason: REPAIR.DANGLING, parent })
      shelf.parent = undefined
    } else if (level > MAX_DEPTH) {
      repairs.push({ shelf: shelf.id, reason: REPAIR.TOO_DEEP, parent })
      shelf.parent = undefined
    }
  }

  return {
    groups: {
      hidden: bookIds(source.hidden),
      shelves: shelves.map(shelf => (shelf.parent === undefined
        ? { id: shelf.id, name: shelf.name, books: shelf.books }
        : { id: shelf.id, name: shelf.name, books: shelf.books, parent: shelf.parent })),
      // `main` is an order overlay, not membership: it may name hidden or
      // shelved books, and those simply drop out of the main shelf.
      main: bookIds(source.main),
    },
    repairs,
  }
}

/**
 * Normalise a document that is already known to be one.
 * @param {unknown} groups - candidate document.
 * @returns {ShelfDocument} the document, or an empty one.
 */
function groupsOf(groups) {
  return /** @type {ShelfDocument} */ (groups !== null && typeof groups === 'object' ? groups : {})
}

/**
 * The shelves of one document, as an array.
 * @param {unknown} groups - candidate document.
 * @returns {Shelf[]} the shelves (not re-validated here).
 */
function shelvesOf(groups) {
  const source = groupsOf(groups)
  return Array.isArray(source.shelves) ? source.shelves : []
}

/**
 * One shelf by id, or null.
 * @param {object} groups - a shelf document.
 * @param {unknown} id - the shelf id.
 * @returns {Shelf | null} the shelf, or null.
 */
export function shelfById(groups, id) {
  if (typeof id !== 'string' || id === '') return null
  return shelvesOf(groups).find(shelf => shelf !== null && typeof shelf === 'object' && shelf.id === id) ?? null
}

/**
 * The shelves directly under one place.
 * @param {object} groups - a shelf document.
 * @param {string | null} parent - null for the root, `'hidden'` for the hidden collection, or a shelf id.
 * @returns {Shelf[]} the direct children, in document order.
 */
export function childrenOf(groups, parent) {
  const wanted = parent === undefined ? null : parent
  return shelvesOf(groups).filter(shelf => (shelf !== null && typeof shelf === 'object'
    ? (shelf.parent ?? null) : null) === wanted)
}

/**
 * Every shelf under one shelf, however deep, excluding itself.
 * @param {object} groups - a shelf document.
 * @param {string} id - the shelf whose descendants are wanted.
 * @returns {string[]} descendant ids, in breadth-first document order.
 */
export function descendants(groups, id) {
  if (typeof id !== 'string' || id === '') return []
  const shelves = shelvesOf(groups)
  const found = []
  const seen = new Set([id])
  const queue = [id]
  while (queue.length > 0) {
    const parent = queue.shift()
    for (const shelf of shelves) {
      if (shelf === null || typeof shelf !== 'object') continue
      if ((shelf.parent ?? null) !== parent) continue
      if (seen.has(shelf.id)) continue
      seen.add(shelf.id)
      found.push(shelf.id)
      queue.push(shelf.id)
      if (found.length > MAX_SHELVES) return found
    }
  }
  return found
}

/**
 * How deep a shelf sits; a root shelf is 1, a shelf under `'hidden'` is 2.
 * @param {object} groups - a shelf document.
 * @param {string} id - the shelf id.
 * @returns {number} the depth, or 0 when the shelf is absent.
 */
export function depthOf(groups, id) {
  let depth = 0
  let current = shelfById(groups, id)
  const seen = new Set()
  while (current !== null && !seen.has(current.id)) {
    seen.add(current.id)
    depth += 1
    const parent = current.parent
    if (parent === undefined) break
    if (parent === 'hidden') return depth + 1
    current = shelfById(groups, parent)
  }
  return depth
}

/**
 * Whether the document has no cycle at all.
 * @param {object} groups - a shelf document.
 * @returns {{ ok: boolean, cycle: string[] }} the verdict and, when it fails, one cycle path.
 */
export function assertAcyclic(groups) {
  const shelves = shelvesOf(groups)
  const byId = new Map()
  for (const shelf of shelves) {
    if (shelf !== null && typeof shelf === 'object' && typeof shelf.id === 'string') byId.set(shelf.id, shelf)
  }
  for (const shelf of byId.values()) {
    const path = [shelf.id]
    const seen = new Set([shelf.id])
    let parent = shelf.parent
    while (parent !== undefined && parent !== 'hidden') {
      if (seen.has(parent)) return { ok: false, cycle: [...path, parent] }
      seen.add(parent)
      path.push(parent)
      const next = byId.get(parent)
      if (next === undefined) break
      parent = next.parent
    }
  }
  return { ok: true, cycle: [] }
}

/**
 * The breadcrumb from a root shelf down to one shelf.
 *
 * A missing parent stops the walk instead of guessing, and a cycle cannot loop.
 * @param {object} groups - a shelf document.
 * @param {string | null} group - null for the main shelf, `'hidden'`, or a shelf id.
 * @param {string} hiddenLabel - localized name of the hidden collection.
 * @returns {{ id: string, name: string }[]} root first; empty on the main shelf.
 */
export function chainOf(groups, group, hiddenLabel) {
  if (group === null || group === undefined) return []
  if (group === 'hidden') return [{ id: 'hidden', name: hiddenLabel }]
  const chain = []
  const seen = new Set()
  let current = shelfById(groups, group)
  while (current !== null && seen.size < MAX_DEPTH) {
    seen.add(current.id)
    chain.unshift({ id: current.id, name: typeof current.name === 'string' ? current.name : '' })
    const parent = current.parent
    if (parent === undefined) break
    if (parent === 'hidden') {
      chain.unshift({ id: 'hidden', name: hiddenLabel })
      break
    }
    if (seen.has(parent)) break
    current = shelfById(groups, parent)
  }
  return chain
}

/**
 * The breadcrumb for a book whose shelf was not remembered.
 *
 * The workbench stores the open book but not the shelf it was opened from, so a
 * restored position (open a conversation, come back) lost the shelf levels and
 * with them the jump back. Membership is stored, so the trail is rebuilt from
 * it: the hidden collection first, else the shallowest shelf that holds the
 * book. A book on no shelf answers with the main shelf (an empty chain).
 *
 * @param {object} groups - a shelf document.
 * @param {string} bookId - the open book.
 * @param {string} hiddenLabel - localized name of the hidden collection.
 * @returns {{ id: string, name: string }[]} root first; empty when the book sits on the main shelf.
 */
export function chainOfBook(groups, bookId, hiddenLabel) {
  if (typeof bookId !== 'string' || bookId === '') return []
  const doc = groups !== null && typeof groups === 'object' ? groups : {}
  const hidden = Array.isArray(doc.hidden) ? doc.hidden : []
  if (hidden.includes(bookId)) return chainOf(doc, 'hidden', hiddenLabel)
  let best = null
  let bestDepth = Number.POSITIVE_INFINITY
  for (const shelf of shelvesOf(doc)) {
    if (shelf === null || typeof shelf !== 'object') continue
    if (!Array.isArray(shelf.books) || !shelf.books.includes(bookId)) continue
    const depth = depthOf(doc, shelf.id)
    // Document order breaks a tie, so the same book always shows one trail.
    if (depth < bestDepth) {
      best = shelf
      bestDepth = depth
    }
  }
  return best === null ? [] : chainOf(doc, best.id, hiddenLabel)
}

/**
 * Add one shelf, refusing to create a cycle, a second root with the same id, or
 * a nesting deeper than {@link MAX_DEPTH}.
 * @param {object} groups - a shelf document.
 * @param {{ id: string, name: string, books?: string[], parent?: string }} shelf - the shelf to add.
 * @returns {{ groups: ShelfDocument, shelf: Shelf } | null} the next document, or null when the shelf cannot be added.
 */
export function addChild(groups, shelf) {
  const current = groupsOf(groups)
  const shelves = shelvesOf(current).slice()
  if (shelf === null || typeof shelf !== 'object') return null
  if (typeof shelf.id !== 'string' || !SHELF_ID.test(shelf.id)) return null
  if (typeof shelf.name !== 'string' || shelf.name.trim() === '') return null
  if (shelves.some(item => item !== null && typeof item === 'object' && item.id === shelf.id)) return null
  if (shelves.length >= MAX_SHELVES) return null
  const parent = shelf.parent === undefined ? undefined : parentOf(shelf.parent)
  if (shelf.parent !== undefined && parent === undefined) return null
  if (parent !== undefined && shelfById(current, parent) === null) return null
  const next = {
    ...current,
    hidden: bookIds(current.hidden),
    main: bookIds(current.main),
    shelves: [...shelves, { id: shelf.id, name: shelf.name.trim().slice(0, 60), books: bookIds(shelf.books), ...(parent === undefined ? {} : { parent }) }],
  }
  if (depthOf(next, shelf.id) > MAX_DEPTH) return null
  return { groups: next, shelf: next.shelves[next.shelves.length - 1] }
}

/**
 * Move books into a shelf nested directly under the one they are shown in.
 *
 * A nested shelf is where a book lives, so moving means the book leaves the
 * shelf it came from. On the main shelf there is nothing to leave — the main
 * shelf lists unfiled books — so a move there only files the books.
 * @param {object} groups - a shelf document.
 * @param {string | null} from - the shelf the books are shown in (null at the main shelf).
 * @param {string} shelfId - the direct child shelf to move into.
 * @param {string[]} ids - book ids.
 * @returns {{ groups: ShelfDocument, shelf: Shelf, moved: number } | null} the next document, or null when the move changes nothing.
 */
export function moveBooks(groups, from, shelfId, ids) {
  const current = groupsOf(groups)
  const shelves = shelvesOf(current)
  const shelf = shelfById(current, shelfId)
  if (shelf === null) return null
  const parent = from === null || from === undefined ? null : from
  if ((shelf.parent ?? null) !== parent) return null
  const moving = [...new Set(bookIds(ids))]
  if (moving.length === 0) return null
  const held = bookIds(shelf.books)
  const nextBooks = [...held, ...moving.filter(id => !held.includes(id))]
  const source = parent === null || parent === 'hidden' ? null : shelfById(current, parent)
  const sourceBooks = source === null ? [] : bookIds(source.books)
  const leaving = sourceBooks.filter(id => moving.includes(id))
  if (nextBooks.length === held.length && leaving.length === 0) return null
  const nextShelf = { ...shelf, books: nextBooks }
  return {
    shelf: nextShelf,
    moved: moving.length,
    groups: {
      ...current,
      hidden: bookIds(current.hidden),
      main: bookIds(current.main),
      shelves: shelves.map(item => {
        if (item === null || typeof item !== 'object') return item
        if (item.id === shelfId) return nextShelf
        if (source !== null && item.id === source.id) return { ...item, books: sourceBooks.filter(id => !moving.includes(id)) }
        return item
      }),
    },
  }
}

/**
 * Whether one shelf can be moved under another.
 *
 * Moving is the gesture that could create a cycle, so it is the one place that
 * refuses one: a shelf cannot move into itself or into any of its descendants.
 * @param {object} groups - a shelf document.
 * @param {string} shelfId - the shelf being moved.
 * @param {string | null} parent - the new parent (null for the root).
 * @returns {{ ok: boolean, reason: string }} the verdict.
 */
export function canMoveShelf(groups, shelfId, parent) {
  const shelf = shelfById(groups, shelfId)
  if (shelf === null) return { ok: false, reason: 'unknown-shelf' }
  const target = parent === null || parent === undefined ? null : parent
  if (target === null) return { ok: true, reason: '' }
  if (target === 'hidden') return { ok: true, reason: '' }
  if (target === shelfId) return { ok: false, reason: 'self-parent' }
  if (shelfById(groups, target) === null) return { ok: false, reason: 'dangling-parent' }
  if (descendants(groups, shelfId).includes(target)) return { ok: false, reason: 'cycle' }
  return { ok: true, reason: '' }
}

/**
 * Move one shelf under another (or to the root).
 * @param {object} groups - a shelf document.
 * @param {string} shelfId - the shelf being moved.
 * @param {string | null} parent - the new parent (null for the root, `'hidden'` for the hidden collection).
 * @returns {{ groups: ShelfDocument, shelf: Shelf | null } | null} the next document, or null when the move is refused.
 */
export function moveShelf(groups, shelfId, parent) {
  const verdict = canMoveShelf(groups, shelfId, parent)
  if (verdict.ok !== true) return null
  const current = groupsOf(groups)
  const target = parent === null || parent === undefined ? undefined : parent
  const shelves = shelvesOf(current).map(shelf => {
    if (shelf === null || typeof shelf !== 'object' || shelf.id !== shelfId) return shelf
    const { parent: _drop, ...rest } = shelf
    return target === undefined ? rest : { ...rest, parent: target }
  })
  return { groups: { ...current, shelves }, shelf: shelves.find(shelf => shelf !== null && typeof shelf === 'object' && shelf.id === shelfId) ?? null }
}

/**
 * Delete one shelf. Its children are re-attached to the shelf's own parent
 * (the root when it was a root shelf) so nothing is left dangling; its books
 * are simply unfiled, which is what the main shelf shows.
 * @param {object} groups - a shelf document.
 * @param {string} shelfId - the shelf to delete.
 * @returns {{ groups: ShelfDocument, reparented: string[], books: string[] } | null} the next document, or null when the shelf is absent.
 */
export function removeShelf(groups, shelfId) {
  const current = groupsOf(groups)
  const shelf = shelfById(current, shelfId)
  if (shelf === null) return null
  const heir = shelf.parent
  const reparented = []
  const shelves = []
  for (const item of shelvesOf(current)) {
    if (item === null || typeof item !== 'object') continue
    if (item.id === shelfId) continue
    if ((item.parent ?? null) === shelfId) {
      reparented.push(item.id)
      const { parent: _drop, ...rest } = item
      shelves.push(heir === undefined ? rest : { ...rest, parent: heir })
      continue
    }
    shelves.push(item)
  }
  return {
    groups: { ...current, hidden: bookIds(current.hidden), main: bookIds(current.main), shelves },
    reparented,
    books: bookIds(shelf.books),
  }
}

/**
 * Every book id filed in a shelf or below it.
 * @param {object} groups - a shelf document.
 * @param {string} shelfId - the shelf to collect from.
 * @returns {string[]} the book ids, deduplicated.
 */
export function subtreeBooks(groups, shelfId) {
  const ids = []
  const shelf = shelfById(groups, shelfId)
  if (shelf !== null) ids.push(...bookIds(shelf.books))
  for (const id of descendants(groups, shelfId)) {
    const below = shelfById(groups, id)
    if (below !== null) ids.push(...bookIds(below.books))
  }
  return [...new Set(ids)]
}

/**
 * Drop a book from every shelf that also files it in a descendant shelf, so the
 * data says what the view already shows: a book lives in its deepest shelf, not
 * in every ancestor on the way down. Two shelves that are not ancestors of one
 * another both keep the book — there is no reason to guess which one the reader
 * meant, and the view does not hide either.
 * @param {ShelfDocument} groups - a sanitized document.
 * @returns {{ groups: ShelfDocument, removed: { shelf: string, book: string }[] }} the document and what was dropped.
 */
export function dedupeAncestorBooks(groups) {
  const shelves = shelvesOf(groups)
  const removed = []
  let changed = false
  const next = shelves.map(shelf => {
    if (shelf === null || typeof shelf !== 'object') return shelf
    const below = new Set()
    for (const id of descendants(groups, shelf.id)) {
      const child = shelfById(groups, id)
      if (child === null) continue
      for (const book of bookIds(child.books)) below.add(book)
    }
    if (below.size === 0) return shelf
    const own = bookIds(shelf.books)
    const kept = own.filter(book => !below.has(book))
    if (kept.length === own.length) return shelf
    changed = true
    for (const book of own) {
      if (below.has(book)) removed.push({ shelf: shelf.id, book })
    }
    return { ...shelf, books: kept }
  })
  return { groups: changed ? { ...groups, shelves: next } : groups, removed }
}

