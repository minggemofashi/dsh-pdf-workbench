/**
 * The shelf as one view: who is in a shelf, what the grid shows, the cards
 * under it, the switches' numbers and the tree edits behind drag and drop.
 *
 * Pure data in, plain data out: these functions receive the catalog rows and
 * the stored groups and return the next state, which keeps the workbench's
 * components thin and the rules testable. Storage access is only for the
 * per-library display choices (top-card order, whole/loose switches, pins).
 * @module dsh-pdf-workbench/client/features/shelf/view
 */
import {
  SHELF_ADD_PDF_PREFIX,
  SHELF_TOP_PREFIX,
  WHOLE_ALWAYS_PREFIX,
} from '../../shared/storage-keys.js'
// The tree rules are the Host's domain module, not a second copy: Phase 3 makes
// `parent`, cycles, dangling links and "where a book lives" one implementation
// for both halves (see docs/REFACTOR-PLAN-2026-12.md §Phase 3).
import {
  chainOf,
  chainOfBook,
  childrenOf,
  descendants,
  moveBooks,
} from '../../../host/domain/shelf-tree.js'

    /**
     * Read one shelf visibility switch that defaults to shown: only an explicit
     * '0' hides it, so a missing key keeps the existing behavior.
     * @param {string} key - the storage key.
     * @returns {boolean} whether that shelf item is shown.
     */
    function readShelfShown(key) {
      try {
        return window.localStorage.getItem(key) !== '0'
      } catch {
        return true
      }
    }

    /** How many user-perceived characters a heat-map cover label may hold. */
    const HEATMAP_LABEL_GRAPHEMES = 4

    /**
     * Split text into user-perceived characters. `Intl.Segmenter` keeps a
     * composed emoji (a family, a skin-tone pair, a flag) in one piece; the
     * code-point fallback is the best a bare engine can do.
     * @param {string} text - the text to split.
     * @returns {string[]} the graphemes.
     */
    function segmentGraphemes(text) {
      if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
        try {
          return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)]
            .map(part => part.segment)
        } catch {
          // an engine with a partial Intl.Segmenter: fall through to code points
        }
      }
      return [...text]
    }

    /**
     * Four graphemes at most, so the tile keeps its shape; grapheme aware so
     * an emoji is never cut in half.
     * @param {unknown} value - typed text.
     * @returns {string} the cleaned label.
     */
    function cleanHeatmapLabel(value) {
      const text = typeof value === 'string' ? value.trim() : ''
      return segmentGraphemes(text).slice(0, HEATMAP_LABEL_GRAPHEMES).join('')
    }

    /** Per-library, per-shelf order of the cards above the book grid. */

    /**
     * Read the top-card order for one shelf. The main shelf uses `'main'`,
     * custom shelves their id, the hidden shelf `'hidden'`.
     * @param {string} libraryId - active library id.
     * @param {string | null} group - the open shelf.
     * @returns {string[]} item ids in reading order (may be empty for the default).
     */
    function readShelfTop(libraryId, group) {
      if (typeof libraryId !== 'string' || libraryId === '') return []
      const key = `${SHELF_TOP_PREFIX}${libraryId}:${group === null ? 'main' : group}`
      try {
        const parsed = JSON.parse(window.localStorage.getItem(key) ?? '[]')
        if (!Array.isArray(parsed)) return []
        return [...new Set(parsed.filter(id => typeof id === 'string' && id !== ''))].slice(0, 200)
      } catch {
        return []
      }
    }

    /**
     * Save the top-card order for one shelf.
     * @param {string} libraryId - active library id.
     * @param {string | null} group - the open shelf.
     * @param {string[]} order - item ids in reading order.
     * @returns {void}
     */
    function writeShelfTop(libraryId, group, order) {
      if (typeof libraryId !== 'string' || libraryId === '') return
      const key = `${SHELF_TOP_PREFIX}${libraryId}:${group === null ? 'main' : group}`
      try {
        window.localStorage.setItem(key, JSON.stringify([...new Set(order)].slice(0, 200)))
      } catch {
        // Storage unavailable: the order still applies this visit.
      }
    }

    /**
     * Read one shelf visibility switch. Both default to hidden: the shelf stays
     * about properly named books until the reader asks for the rest.
     * @param {string} key - the storage key.
     * @returns {boolean} whether that kind of book is shown.
     */
    function readShelfFlag(key) {
      try {
        return window.localStorage.getItem(key) === '1'
      } catch {
        return false
      }
    }

    /**
     * Save one shelf visibility switch.
     * @param {string} key - the storage key.
     * @param {boolean} next - the new value.
     * @returns {void}
     */
    function writeShelfFlag(key, next) {
      try {
        window.localStorage.setItem(key, next ? '1' : '0')
      } catch {
        // Storage unavailable: the choice still applies this visit.
      }
    }

    /**
     * Per-library allowlist of whole-PDF forms that are always shown. An opt-in
     * list, not a hide list: a card you pinned stays visible, so you can always
     * select it again to unpin it — a hidden card could never be selected.
     */

    /**
     * The base id a whole form and its split sibling share. A whole card can
     * carry an `@hash` suffix when two books share a file name; the split card
     * keeps the folder name, so both sides compare without the suffix.
     * @param {unknown} id - book id (or folder name).
     * @returns {string} the id without the `@hash` suffix.
     */
    function wholeBaseId(id) {
      return String(id ?? '').replace(/@[a-z0-9]{1,8}$/, '')
    }

    /**
     * The key one book remembers its whole-PDF form under: a whole card uses its
     * own id, a split card the folder its whole sibling was imported as.
     * @param {object} book - catalog row.
     * @returns {string} the base id, or '' when the row is unusable.
     */
    function wholeFormKey(book) {
      if (book === null || typeof book !== 'object') return ''
      if (book.whole === true) return wholeBaseId(book.id)
      return wholeBaseId(typeof book.dir === 'string' && book.dir !== '' ? book.dir : book.id)
    }

    /**
     * Read one library's "always show this whole form" list.
     * @param {string} libraryId - active library id.
     * @returns {string[]} base ids.
     */
    function readWholeAlways(libraryId) {
      if (typeof libraryId !== 'string' || libraryId === '') return []
      try {
        const parsed = JSON.parse(window.localStorage.getItem(`${WHOLE_ALWAYS_PREFIX}${libraryId}`) ?? '[]')
        if (!Array.isArray(parsed)) return []
        return [...new Set(parsed.filter(id => typeof id === 'string' && id !== ''))].slice(0, 2000)
      } catch {
        return []
      }
    }

    /**
     * Save one library's list.
     * @param {string} libraryId - active library id.
     * @param {string[]} ids - base ids.
     * @returns {void}
     */
    function writeWholeAlways(libraryId, ids) {
      if (typeof libraryId !== 'string' || libraryId === '') return
      try {
        window.localStorage.setItem(`${WHOLE_ALWAYS_PREFIX}${libraryId}`, JSON.stringify([...new Set(ids)]))
      } catch {
        // Storage unavailable: the choice still applies this visit.
      }
    }

    /** Per-library shelves whose "add PDF" card is turned off in the header. */

    /**
     * Read the shelf ids whose add-PDF card is off.
     * @param {string} libraryId - active library id.
     * @returns {string[]} shelf ids.
     */
    function readShelfAddPdfOff(libraryId) {
      if (typeof libraryId !== 'string' || libraryId === '') return []
      try {
        const parsed = JSON.parse(window.localStorage.getItem(`${SHELF_ADD_PDF_PREFIX}${libraryId}`) ?? '[]')
        if (!Array.isArray(parsed)) return []
        return [...new Set(parsed.filter(id => typeof id === 'string' && id !== ''))].slice(0, 200)
      } catch {
        return []
      }
    }

    /**
     * Save the shelf ids whose add-PDF card is off.
     * @param {string} libraryId - active library id.
     * @param {string[]} ids - shelf ids.
     * @returns {void}
     */
    function writeShelfAddPdfOff(libraryId, ids) {
      if (typeof libraryId !== 'string' || libraryId === '') return
      try {
        window.localStorage.setItem(`${SHELF_ADD_PDF_PREFIX}${libraryId}`, JSON.stringify([...new Set(ids)]))
      } catch {
        // Storage unavailable: the choice still applies this visit.
      }
    }

    /**
     * One shelf's view: which books belong to it, which of them the grid shows,
     * the collection cards under it, and the numbers on its switches. The main,
     * custom and hidden shelves all answer through this one function, so
     * membership and counts cannot drift between the grid, the cards and the
     * breadcrumb.
     *
     * Reading, in this order: a hidden book is out of the main and custom
     * shelves but *in* the hidden shelf (that is where "取消隐藏" finds it); a
     * custom shelf holds exactly its ids minus hidden ones; the main shelf holds
     * books that are neither hidden nor filed anywhere. Hidden and custom
     * shelves are explicit places, so the whole/loose switches only filter the
     * main shelf — a split book is `loose` until renamed, and it was just filed
     * here on purpose.
     *
     * @param {object} input - catalog rows, stored groups, the open shelf and the view switches.
     * @param {object[]} input.books - catalog rows.
     * @param {{ hidden?: string[], shelves?: object[] }} input.groups - stored shelf groups.
     * @param {string | null} input.group - null for the main shelf, 'hidden', or a custom shelf id.
     * @param {boolean} input.showWhole - whether unpinned whole books are shown on the main shelf.
     * @param {boolean} input.showLoose - whether hand-named split books are shown on the main shelf.
     * @param {string[]} input.wholeAlways - whole-form keys pinned to always show.
     * @param {boolean} [input.showHidden] - whether the main shelf offers the hidden-books collection (default true).
     * @param {string[]} [input.mainOrder] - persisted order of the main shelf (order overlay, not membership).
     * @param {string} input.hiddenLabel - localized name of the hidden shelf.
     * @returns {{ group: string | null, scope: string, shelf: object | null, groupName: string | null, explicit: boolean, members: object[], visibleBooks: object[], collections: object[], counts: { whole: number, loose: number, pinned: number }, empty: boolean }} the shelf's view.
     */
    function shelfView(input) {
      const source = input === null || input === undefined ? {} : input
      const list = Array.isArray(source.books) ? source.books : []
      const groups = source.groups === null || source.groups === undefined ? {} : source.groups
      const hidden = Array.isArray(groups.hidden) ? groups.hidden : []
      const shelves = Array.isArray(groups.shelves) ? groups.shelves : []
      const group = source.group === undefined ? null : source.group
      const showWhole = source.showWhole === true
      const showLoose = source.showLoose === true
      const wholeAlways = Array.isArray(source.wholeAlways) ? source.wholeAlways : []
      // Missing means shown: the setting is opt-out, like the read side of the tile.
      const showHidden = source.showHidden !== false
      const mainOrder = Array.isArray(source.mainOrder) ? source.mainOrder : []
      const hiddenLabel = typeof source.hiddenLabel === 'string' ? source.hiddenLabel : ''
      const hiddenIds = new Set(hidden)
      const shelved = new Set()
      for (const item of shelves) for (const id of Array.isArray(item.books) ? item.books : []) shelved.add(id)
      const shelf = group === null || group === 'hidden'
        ? null
        : shelves.find(item => item.id === group) ?? null
      const shelfBooks = shelf === null || !Array.isArray(shelf.books) ? [] : shelf.books
      // Books that already live in a shelf *below* this one are not listed here:
      // nesting is where the book lives, not a second tag on it. The walk itself
      // is the shared domain module, so the client cannot drift from the Host.
      const belowBooks = new Set()
      if (shelf !== null) {
        const below = new Set(descendants(groups, shelf.id))
        for (const item of shelves) {
          if (item === null || typeof item !== 'object' || !below.has(item.id)) continue
          for (const id of Array.isArray(item.books) ? item.books : []) belowBooks.add(id)
        }
      }
      const explicit = group !== null
      const byId = new Map(list.map(item => [item.id, item]))
      const inOrder = ids => {
        const rows = []
        const seen = new Set()
        for (const id of ids) {
          if (seen.has(id)) continue
          seen.add(id)
          const item = byId.get(id)
          if (item !== undefined) rows.push(item)
        }
        return rows
      }
      const mainBooks = list.filter(item => !hiddenIds.has(item.id) && !shelved.has(item.id))
      const mainOrderSet = new Set(mainOrder)
      const orderedMain = mainOrder.length === 0
        ? mainBooks
        : [
          ...inOrder(mainOrder).filter(item => !hiddenIds.has(item.id) && !shelved.has(item.id)),
          ...mainBooks.filter(item => !mainOrderSet.has(item.id)),
        ]
      const members = group === 'hidden'
        ? inOrder(hidden)
        : shelf !== null
          ? inOrder(shelfBooks).filter(item => !hiddenIds.has(item.id) && !belowBooks.has(item.id))
          : orderedMain
      const collections = [
        ...(group !== null || hidden.length === 0 || !showHidden
          ? []
          : [{
            id: 'hidden',
            name: hiddenLabel,
            count: hidden.filter(id => list.some(item => item.id === id)).length,
          }]),
        ...shelves
          .filter(item => (item.parent ?? null) === group)
          .map(item => ({
            id: item.id,
            name: item.name,
            count: (Array.isArray(item.books) ? item.books : [])
              .filter(id => !hiddenIds.has(id) && list.some(book => book.id === id)).length,
          })),
      ]
      const visibleBooks = explicit
        ? members
        : members.filter(book => {
          // A pinned whole form shows whatever the switch says; the rest follow it.
          if (book.whole === true) return showWhole || wholeAlways.includes(wholeBaseId(book.id))
          if (book.loose === true) return showLoose
          return true
        })
      return {
        group,
        scope: group === 'hidden' ? 'hidden' : group === null ? 'main' : 'custom',
        shelf,
        groupName: group === 'hidden' ? hiddenLabel : shelf === null ? null : shelf.name,
        explicit,
        members,
        visibleBooks,
        collections,
        // The switches count every catalog book, not just this shelf's members:
        // they describe the main shelf even while a book page is open.
        counts: {
          whole: list.filter(item => item.whole === true && !wholeAlways.includes(wholeBaseId(item.id))).length,
          loose: list.filter(item => item.loose === true && item.whole !== true).length,
          pinned: wholeAlways.length,
        },
        empty: members.length === 0 && collections.length === 0,
      }
    }

    /**
     * Apply one drag-and-drop move to the stored shelf organisation.
     *
     * - `{ kind: 'book', beforeId }` reorders within `sourceGroup`; `beforeId`
     *   null means "after the last book". The main shelf uses `main` (falling
     *   back to the current catalog members), a custom shelf its `books` array,
     *   the hidden shelf its `hidden` array.
     * - `{ kind: 'shelf', shelfId }` moves the book to that custom shelf:
     *   removed from a custom/hidden source, appended to the target. The main
     *   shelf is membership-free, so only the target list changes.
     *
     * @param {{ groups: object, mainMembers: string[], sourceGroup: string | null, bookId: string, target: object | null }} input - current groups and the drop.
     * @returns {{ groups: { hidden: string[], shelves: object[], main: string[] }, main: string[] } | null} the next groups, or null when the drop is a no-op.
     */
    function reorderShelfGroups(input) {
      const source = input === null || input === undefined ? {} : input
      const groups = source.groups !== null && typeof source.groups === 'object' ? source.groups : {}
      const next = {
        hidden: Array.isArray(groups.hidden) ? [...groups.hidden] : [],
        shelves: Array.isArray(groups.shelves)
          ? groups.shelves.map(shelf => ({ ...shelf, books: Array.isArray(shelf.books) ? [...shelf.books] : [] }))
          : [],
        main: Array.isArray(groups.main) ? [...groups.main] : [],
      }
      const bookId = source.bookId
      const target = source.target
      const sourceGroup = source.sourceGroup === undefined ? null : source.sourceGroup
      if (typeof bookId !== 'string' || bookId === '' || target === null || typeof target !== 'object') return null

      if (target.kind === 'book') {
        const shelf = sourceGroup === null || sourceGroup === 'hidden'
          ? null
          : next.shelves.find(shelf => shelf.id === sourceGroup) ?? null
        if (sourceGroup !== null && sourceGroup !== 'hidden' && shelf === null) return null
        const order = sourceGroup === 'hidden'
          ? next.hidden
          : shelf !== null
            ? shelf.books
            : next.main.length > 0 ? next.main : [...(Array.isArray(source.mainMembers) ? source.mainMembers : [])]
        if (sourceGroup === null && order.length === 0) order.push(...(Array.isArray(source.mainMembers) ? source.mainMembers : []))
        if (sourceGroup === null) {
          for (const id of Array.isArray(source.mainMembers) ? source.mainMembers : []) {
            if (!order.includes(id)) order.push(id)
          }
        }
        const from = order.indexOf(bookId)
        if (from >= 0) order.splice(from, 1)
        const beforeId = typeof target.beforeId === 'string' && target.beforeId !== '' ? target.beforeId : null
        if (beforeId === bookId) {
          if (from >= 0) order.splice(from, 0, bookId)
          return null
        }
        let to = beforeId === null ? order.length : order.indexOf(beforeId)
        if (to < 0) to = order.length
        order.splice(to, 0, bookId)
        if (sourceGroup === 'hidden') next.hidden = order
        if (shelf !== null) shelf.books = order
        if (sourceGroup === null) next.main = order
        return { groups: next, main: next.main }
      }

      if (target.kind === 'exit') {
        if (sourceGroup === null) return null
        // "Once back to the main library": drop the membership from every
        // custom shelf and from the hidden list. The main order is untouched.
        next.hidden = next.hidden.filter(id => id !== bookId)
        for (const shelf of next.shelves) shelf.books = shelf.books.filter(id => id !== bookId)
        return { groups: next, main: next.main }
      }

      if (target.kind === 'shelf') {
        const shelfId = typeof target.shelfId === 'string' ? target.shelfId : ''
        const targetShelf = next.shelves.find(shelf => shelf.id === shelfId) ?? null
        if (targetShelf === null || targetShelf.id === sourceGroup) return null
        if (sourceGroup === 'hidden') next.hidden = next.hidden.filter(id => id !== bookId)
        if (sourceGroup !== null && sourceGroup !== 'hidden') {
          const sourceShelf = next.shelves.find(shelf => shelf.id === sourceGroup) ?? null
          if (sourceShelf !== null) sourceShelf.books = sourceShelf.books.filter(id => id !== bookId)
        }
        if (!targetShelf.books.includes(bookId)) targetShelf.books.push(bookId)
        return { groups: next, main: next.main }
      }

      return null
    }

    /**
     * Move one top-card id before another in a visual order.
     * @param {string[]} order - current top-card ids.
     * @param {string} itemId - the card being dragged.
     * @param {string | null} beforeId - insert before this id, or at the end.
     * @returns {string[]} the new order.
     */
    function reorderTopOrder(order, itemId, beforeId) {
      const current = Array.isArray(order) ? [...order] : []
      if (beforeId === itemId) return current
      const from = current.indexOf(itemId)
      if (from >= 0) current.splice(from, 1)
      const to = beforeId === null ? current.length : current.indexOf(beforeId)
      current.splice(to < 0 ? current.length : to, 0, itemId)
      return current
    }

    /**
     * Saved top-card orders made before the general-conversation tile existed
     * must not push that fixed-purpose entry to the end of the grid. Insert it
     * directly after the heat map for that first display; if the heat map is
     * absent (hidden by its switch) or no longer in the saved order, put the
     * general tile first. Once a drag stores an order that names `__general`,
     * its saved position is authoritative and this function is an identity.
     * @param {string[]} order - saved top-card ids.
     * @returns {string[]} display order with the legacy general tile placed.
     */
    function displayTopOrder(order) {
      const current = Array.isArray(order) ? [...order] : []
      if (current.length === 0 || current.includes('__general')) return current
      const heatmap = current.indexOf('heatmap')
      const at = heatmap >= 0 ? heatmap + 1 : 0
      return [...current.slice(0, at), '__general', ...current.slice(at)]
    }

    /**
     * The shelves above the open one, root first. A nested shelf keeps its
     * parent id, so the breadcrumb can walk up instead of only naming the
     * current level. A missing parent, a cycle or a runaway depth stops the
     * walk: the crumbs then show the levels that were provable, never a guess.
     * @param {{ hidden?: string[], shelves?: object[] }} groups - stored groups.
     * @param {string | null} group - the open group ('hidden' for the hidden shelf).
     * @param {string} hiddenLabel - localized name of the hidden shelf.
     * @returns {{ id: string, name: string }[]} root→current chain (empty on the main shelf).
     */
    function shelfChain(groups, group, hiddenLabel) {
      if (group === null || group === undefined) return []
      return chainOf(groups === null || groups === undefined ? {} : groups, group, hiddenLabel)
    }

    /**
     * The crumbs for a book page restored from a stored position: the shelf the
     * book lives in is not part of the stored state, so it is read back from the
     * shelf document. Without this, leaving for a conversation and returning
     * dropped every level above the book and the crumb jump with it.
     * @param {{ hidden?: string[], shelves?: object[] }} groups - stored groups.
     * @param {string} bookId - the open book.
     * @param {string} hiddenLabel - localized name of the hidden shelf.
     * @returns {{ id: string, name: string }[]} root→shelf chain (empty when the book sits on the main shelf).
     */
    function shelfChainOfBook(groups, bookId, hiddenLabel) {
      return chainOfBook(groups === null || groups === undefined ? {} : groups, bookId, hiddenLabel)
    }

    /**
     * Put books into one shelf. Existing ids keep their order and are not
     * repeated; the caller learns whether anything was added. Filing the
     * selection, an imported PDF and the books a split just wrote all go
     * through here, so those paths cannot disagree about membership.
     * @param {{ hidden?: string[], shelves?: object[] }} groups - stored groups.
     * @param {string} shelfId - target shelf id.
     * @param {string[]} ids - book ids to add.
     * @returns {{ groups: object, shelf: object, added: number } | null} the next groups, or null when the shelf is unknown or already holds every id.
     */
    function shelfAddBooks(groups, shelfId, ids) {
      const current = groups === null || groups === undefined ? {} : groups
      const shelves = Array.isArray(current.shelves) ? current.shelves : []
      const shelf = shelves.find(item => item.id === shelfId)
      if (shelf === undefined) return null
      const held = Array.isArray(shelf.books) ? shelf.books : []
      const next = [...new Set([...held, ...(Array.isArray(ids) ? ids : [])])]
      if (next.length === held.length) return null
      return {
        shelf,
        added: next.length - held.length,
        groups: {
          hidden: Array.isArray(current.hidden) ? current.hidden : [],
          shelves: shelves.map(item => (item.id === shelfId ? { ...item, books: next } : item)),
        },
      }
    }

    /**
     * Put the same books into several shelves with one resulting groups object,
     * so a split can join every shelf that already held the whole book without
     * writing the shelf file once per shelf.
     * @param {{ hidden?: string[], shelves?: object[] }} groups - stored groups.
     * @param {string[]} shelfIds - target shelf ids.
     * @param {string[]} ids - book ids to add.
     * @returns {{ groups: object, shelves: object[], added: number } | null} the next groups, or null when nothing was added anywhere.
     */
    function shelfAddBooksTo(groups, shelfIds, ids) {
      let current = groups
      let added = 0
      const shelves = []
      for (const shelfId of Array.isArray(shelfIds) ? shelfIds : []) {
        const result = shelfAddBooks(current, shelfId, ids)
        if (result === null) continue
        current = result.groups
        added += result.added
        shelves.push(result.shelf)
      }
      return added > 0 ? { groups: current, added, shelves } : null
    }

    /**
     * The shelves one place can move books into: the direct children of the
     * shelf on screen, or the top-level shelves on the main shelf. Nesting is one
     * level per gesture, which is what keeps a move from ever making a cycle.
     * @param {{ shelves?: object[] }} groups - stored groups.
     * @param {string | null} group - null for the main shelf, or the open shelf id.
     * @returns {object[]} the candidate shelves.
     */
    function shelfChildShelves(groups, group) {
      return childrenOf(groups === null || groups === undefined ? {} : groups, group === undefined ? null : group)
    }

    /**
     * Move books into a shelf nested under the one they are shown in.
     *
     * Inside a shelf the target is always a direct child, and moving means the
     * book leaves the shelf it came from: a nested shelf is where the book lives,
     * not another tag on it. On the main shelf there is nothing to leave — the
     * main shelf lists unfiled books — so a move there only files the books.
     * @param {{ hidden?: string[], shelves?: object[] }} groups - stored groups.
     * @param {string | null} from - the shelf the books are shown in (null at the main shelf).
     * @param {string} shelfId - the child shelf to move into.
     * @param {string[]} ids - book ids to move.
     * @returns {{ groups: object, shelf: object, moved: number } | null} the next groups, or null when the move changes nothing.
     */
    function shelfMoveBooks(groups, from, shelfId, ids) {
      return moveBooks(groups, from, shelfId, ids)
    }

export {
  readShelfShown,
  HEATMAP_LABEL_GRAPHEMES,
  segmentGraphemes,
  cleanHeatmapLabel,
  readShelfTop,
  writeShelfTop,
  readShelfFlag,
  writeShelfFlag,
  wholeBaseId,
  wholeFormKey,
  readWholeAlways,
  writeWholeAlways,
  readShelfAddPdfOff,
  writeShelfAddPdfOff,
  shelfView,
  reorderShelfGroups,
  reorderTopOrder,
  displayTopOrder,
  shelfChain,
  shelfChainOfBook,
  shelfAddBooks,
  shelfAddBooksTo,
  shelfChildShelves,
  shelfMoveBooks,
}
