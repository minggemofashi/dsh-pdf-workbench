/**
 * Turning a split result into shelves: which whole book a file stem came from,
 * which shelf the pieces land in, and the call that files them.
 * @module dsh-pdf-workbench/client/features/split/books
 */

import { shelfAddBooksTo, wholeBaseId } from '../shelf/view.js'

    /**
     * The whole book a just-imported PDF became. The import route renames on a
     * collision (`书-2.pdf`), so the stem to match is the one the route returned,
     * never the name the user picked.
     * @param {object[]} books - catalog books.
     * @param {string} stem - the imported PDF's file name without `.pdf`.
     * @returns {object | null} the book, or null when the catalog has not listed it.
     */
    function wholeBookByFileStem(books, stem) {
      if (typeof stem !== 'string' || stem === '' || !Array.isArray(books)) return null
      // A whole book carries its file on the synthetic `c00` chapter, not on the
      // book object itself.
      return books.find(book => book.whole === true && Array.isArray(book.chapters)
        && book.chapters.some(chapter => String(chapter.file ?? '') === stem)) ?? null
    }

    /**
     * Every shelf a split book belongs in. A shelf that already holds the whole
     * book is where its split pieces belong, no matter where the split panel was
     * opened from; the shelf the split started in is included too, and the
     * hidden list is never a target (it is a filter, not a place).
     * @param {{ hidden?: string[], shelves?: object[] }} groups - stored groups.
     * @param {string} bookId - the whole book that was split.
     * @param {string | null} group - the group that was open when the split started.
     * @returns {string[]} target shelf ids, in shelf order.
     */
    function splitTargetShelves(groups, bookId, group) {
      const shelves = groups !== null && groups !== undefined && Array.isArray(groups.shelves) ? groups.shelves : []
      const base = typeof bookId === 'string' ? wholeBaseId(bookId) : ''
      const targets = []
      for (const shelf of shelves) {
        if (shelf === null || shelf === undefined || shelf.id === 'hidden') continue
        if (base === '') continue
        const held = Array.isArray(shelf.books) ? shelf.books : []
        // Both sides drop a possible `@hash` suffix: the whole card and its
        // shelf entry can be the same file keyed slightly differently.
        if (!held.some(id => typeof id === 'string' && wholeBaseId(id) === base)) continue
        if (!targets.includes(shelf.id)) targets.push(shelf.id)
      }
      const started = group !== null && group !== undefined && group !== 'hidden' ? group : ''
      if (started !== '' && !targets.includes(started)) targets.push(started)
      return targets
    }

    /**
     * The books one split wrote: split chapters whose `dir` is the whole book's
     * id. A split book's own id comes from the file names, so the folder is the
     * only reliable link back; the whole row carries `whole: true` and is not a
     * split result.
     * @param {object[]} books - catalog rows, freshly read.
     * @param {string} wholeId - id of the book that was split.
     * @returns {string[]} ids of the new split books.
     */
    function splitBookIds(books, wholeId) {
      if (typeof wholeId !== 'string' || wholeId === '' || !Array.isArray(books)) return []
      return books.filter(item => item.dir === wholeId && item.whole !== true).map(item => item.id)
    }

    /**
     * The split completion: wait for the refresh that lists the new folders,
     * find the books the split wrote, and file them into every shelf that held
     * the whole book (plus the shelf the split started from). The result dialog
     * opens only after this settles, so it never reads the stale catalog; a
     * failed or empty refresh still settles, as [].
     * @param {object} options - the whole book, its shelves and the workbench's refresh/store functions.
     * @param {object} options.book - the whole book that was split.
     * @param {string | null} options.group - the group that was open when the split started.
     * @param {{ hidden?: string[], shelves?: object[] }} options.groups - shelf groups as the split started.
     * @param {Function} options.reload - resolves with the refreshed catalog books.
     * @param {Function} options.saveShelfGroups - persists the next groups.
     * @returns {Promise<{ shelfIds: string[], ids: string[], added: number }>} the target shelves and what was filed.
     */
    async function fileSplitBooks(options) {
      const freshBooks = await options.reload()
      const bookId = options.book === null || options.book === undefined ? '' : options.book.id
      const ids = splitBookIds(freshBooks, bookId)
      const targets = splitTargetShelves(options.groups, bookId, options.group)
      if (targets.length === 0 || ids.length === 0) return { shelfIds: targets, ids, added: 0 }
      const result = shelfAddBooksTo(options.groups, targets, ids)
      if (result === null) return { shelfIds: targets, ids, added: 0 }
      await options.saveShelfGroups(result.groups)
      return { shelfIds: targets, ids, added: result.added }
    }

export {
  wholeBookByFileStem,
  splitTargetShelves,
  splitBookIds,
  fileSplitBooks,
}
