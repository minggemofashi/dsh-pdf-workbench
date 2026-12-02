/**
 * The one place a book's place changes.
 *
 * Everything the workbench does to "where a book lives" goes through one of
 * these functions: hide, show, trash, file into a shelf, take out of a shelf,
 * delete a shelf. Each takes the stored document and returns a new one (never
 * mutates), so the workbench only ever writes what one of these produced — the
 * page cannot hand-build a half document that quietly drops `main`, or hide a
 * book without also taking it out of the shelf it sits in.
 *
 * Phase 3 of the 2026-12 refactor: the same rules for both halves would be
 * better still, but the tree operations that the Host owns (`moveBooks`,
 * `removeShelf`, `moveShelf`) already come from `domain/shelf-tree.js`; the
 * membership operations here are the browser's, because they are what the
 * buttons mean (trash = drop from hidden *and* shelves, delete a shelf = drop
 * its subtree, releasing the hidden shelf = unfile only its children).
 *
 * @module dsh-pdf-workbench/client/features/shelf/actions
 */

/** A groups document with its arrays copied, so a caller never mutates input. */
function copied(groups) {
  const source = groups === null || groups === undefined ? {} : groups
  return {
    ...source,
    hidden: Array.isArray(source.hidden) ? [...source.hidden] : [],
    shelves: Array.isArray(source.shelves) ? source.shelves.map(shelf => shelf) : [],
  }
}

/** The ids a caller asked for, as a set of strings. Any iterable (`Set` from the toolbar, an array, a single id) is accepted. */
function idSet(ids) {
  const list = typeof ids === 'string'
    ? [ids]
    : Array.isArray(ids)
      ? ids
      : ids !== null && ids !== undefined && typeof ids[Symbol.iterator] === 'function'
        ? [...ids]
        : []
  return new Set(list.filter(id => typeof id === 'string' && id !== ''))
}

/** One shelf's books with `drop` removed. */
function withoutBooks(shelf, drop) {
  const books = Array.isArray(shelf.books) ? shelf.books : []
  const next = books.filter(id => !drop.has(id))
  return next.length === books.length ? shelf : { ...shelf, books: next }
}

/**
 * Hide books: they leave the main and custom shelves' lists and appear in the
 * hidden collection. A book already hidden is not listed twice.
 * @param {object} groups - stored groups.
 * @param {Iterable<string>} ids - book ids to hide.
 * @returns {{ groups: object, added: number }} the next document.
 */
export function hideBooks(groups, ids) {
  const wanted = idSet(ids)
  const current = copied(groups)
  const added = [...wanted].filter(id => !current.hidden.includes(id))
  return { groups: { ...current, hidden: [...current.hidden, ...added] }, added: added.length }
}

/**
 * Show hidden books again: they return to the library (the main shelf), and a
 * shelf they were filed in still lists them if it did before.
 * @param {object} groups - stored groups.
 * @param {Iterable<string>} ids - book ids to reveal.
 * @returns {{ groups: object, removed: number }} the next document.
 */
export function showBooks(groups, ids) {
  const wanted = idSet(ids)
  const current = copied(groups)
  const hidden = current.hidden.filter(id => !wanted.has(id))
  return { groups: { ...current, hidden }, removed: current.hidden.length - hidden.length }
}

/**
 * Drop books entirely: the recycle bin took their files, so hidden and every
 * shelf must forget them.
 * @param {object} groups - stored groups.
 * @param {Iterable<string>} ids - book ids that no longer exist.
 * @returns {{ groups: object }} the next document.
 */
export function dropBooks(groups, ids) {
  const wanted = idSet(ids)
  const current = copied(groups)
  return {
    groups: {
      ...current,
      hidden: current.hidden.filter(id => !wanted.has(id)),
      shelves: current.shelves.map(shelf => withoutBooks(shelf, wanted)),
    },
  }
}

/**
 * Take books out of one shelf, leaving them in the library (the main shelf).
 * @param {object} groups - stored groups.
 * @param {string} shelfId - the shelf books leave.
 * @param {Iterable<string>} ids - book ids to take out.
 * @returns {{ groups: object, removed: number } | null} the next document, or null when the shelf is unknown or held none of them.
 */
export function unfiledBooks(groups, shelfId, ids) {
  const wanted = idSet(ids)
  const current = copied(groups)
  const shelf = current.shelves.find(item => item !== null && typeof item === 'object' && item.id === shelfId)
  if (shelf === undefined) return null
  const books = Array.isArray(shelf.books) ? shelf.books : []
  const kept = books.filter(id => !wanted.has(id))
  if (kept.length === books.length) return null
  return {
    groups: { ...current, shelves: current.shelves.map(item => (item.id === shelfId ? { ...item, books: kept } : item)) },
    removed: books.length - kept.length,
  }
}

/**
 * Rename one shelf.
 * @param {object} groups - stored groups.
 * @param {string} shelfId - the shelf to rename.
 * @param {string} name - the new name; trimmed, at most 60 characters.
 * @returns {{ groups: object, shelf: object } | null} the next document, or null when the shelf is unknown or the name is empty.
 */
export function renamedShelf(groups, shelfId, name) {
  const trimmed = typeof name === 'string' ? name.trim().slice(0, 60) : ''
  const current = copied(groups)
  const shelf = current.shelves.find(item => item !== null && typeof item === 'object' && item.id === shelfId)
  if (shelf === undefined || trimmed === '' || shelf.name === trimmed) return null
  return {
    groups: { ...current, shelves: current.shelves.map(item => (item.id === shelfId ? { ...item, name: trimmed } : item)) },
    shelf: { ...shelf, name: trimmed },
  }
}

/**
 * Delete a shelf and everything nested under it. The books of the whole subtree
 * return to the library, which is what the main shelf lists.
 *
 * The Host's `removeShelf` re-attaches children to the grandparent instead; the
 * button here means "this branch goes away", so this action removes the branch
 * and says how many shelves went with it.
 * @param {object} groups - stored groups.
 * @param {string} shelfId - the shelf to delete.
 * @returns {{ groups: object, removed: string[] } | null} the next document, or null when the shelf is unknown.
 */
export function deletedShelf(groups, shelfId) {
  const current = copied(groups)
  if (!current.shelves.some(item => item !== null && typeof item === 'object' && item.id === shelfId)) return null
  const doomed = new Set([shelfId])
  let grew = true
  while (grew) {
    grew = false
    for (const shelf of current.shelves) {
      if (shelf === null || typeof shelf !== 'object') continue
      if (!doomed.has(shelf.id) && typeof shelf.parent === 'string' && doomed.has(shelf.parent)) {
        doomed.add(shelf.id)
        grew = true
      }
    }
  }
  return {
    groups: { ...current, shelves: current.shelves.filter(shelf => !doomed.has(shelf.id)) },
    removed: [...doomed],
  }
}

/**
 * "Delete" the hidden collection: only books leave it, and the shelves that
 * were filed under it move to the root. No shelf is removed.
 * @param {object} groups - stored groups.
 * @returns {{ groups: object, released: number }} the next document.
 */
export function releasedHidden(groups) {
  const current = copied(groups)
  return {
    groups: {
      ...current,
      hidden: [],
      shelves: current.shelves.map(shelf => {
        if (shelf === null || typeof shelf !== 'object' || shelf.parent !== 'hidden') return shelf
        const { parent: _parent, ...rest } = shelf
        return rest
      }),
    },
    released: current.hidden.length,
  }
}
