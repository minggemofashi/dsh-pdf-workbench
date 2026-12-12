/**
 * The chat's "choose a conversation" model: every listed chapter conversation
 * of the current book, grouped chapter → mode.
 *
 * Pure data, no React and no storage: the session panel renders this tree and
 * the chat pane only decides when to show it. One Record says one session
 * belongs to one book/chapter, so only the chapter conversations of *this*
 * book belong here: a product Record (`artifact !== ''`) and a provenance-only
 * Record (`listed !== true`) never appear. Chapter codes are not globally
 * unique across books, so callers should pass the current `bookId` as the
 * fourth argument (or put `bookId` on every chapter row); without either, the
 * code alone decides and another book's `c01` would leak in.
 *
 * Group order follows the caller's chapter list and then the caller's mode
 * order (`ALL_MODES` by default); inside a mode the newest `updatedAt` comes
 * first. A chapter or mode with no row is not emitted at all. A known mode the
 * caller's order does not list is folded into its chat slot (`chatSlotOf`), so
 * a chat-slot list keeps the old 会话 / 提取 / 导读 conversations under 答疑; an
 * unknown mode is skipped because no heading can name it. One session is
 * one row per chapter even when a stale duplicate Record exists. The search is
 * a case-insensitive substring match over the session title, its display title,
 * the mode word, the chapter title and the mode id; an empty query keeps
 * everything.
 * @module dsh-pdf-workbench/client/features/chat/session-groups
 */

import { ALL_MODES, TITLE_MODE, chatSlotOf } from '../../shared/session-modes.js'

    /**
     * The mode word carried by a session title (`会话 / 提取 / 答疑 / …`).
     * Data, not UI copy: the panel's own mode labels come from its caller.
     * @param {string} mode - one of `ALL_MODES`.
     * @returns {string} the title word, or the mode id when unknown.
     */
    function modeWordOf(mode) {
      const word = TITLE_MODE[mode]
      return typeof word === 'string' && word !== '' ? word : mode
    }

    /**
     * The valid, ordered chapter rows of the current book.
     *
     * A missing, malformed or duplicate row is skipped; a non-string title
     * reads as ''. `bookId` is optional on a chapter row: when the caller puts
     * it there, it names the book the code belongs to.
     * @param {Array<object>} chapters - `{ code, title, bookId? }` rows.
     * @returns {{ list: Array<{ code: string, title: string, bookId: string }>, byCode: Map<string, { code: string, title: string, bookId: string }> }} the ordered rows and the code lookup.
     */
    function chapterTableOf(chapters) {
      const list = []
      const byCode = new Map()
      if (!Array.isArray(chapters)) return { list, byCode }
      for (const item of chapters) {
        if (item === null || typeof item !== 'object') continue
        const code = typeof item.code === 'string' ? item.code : ''
        if (code === '' || byCode.has(code)) continue
        const entry = {
          code,
          title: typeof item.title === 'string' ? item.title : '',
          bookId: typeof item.bookId === 'string' ? item.bookId : '',
        }
        list.push(entry)
        byCode.set(code, entry)
      }
      return { list, byCode }
    }

    /**
     * Whether one row answers the query. Every field is optional: a missing
     * field just cannot match. The comparison lowercases both sides so a
     * Latin title and an uppercase mode id are found either way.
     * @param {string} query - the trimmed, lowercased query ('' keeps everything).
     * @param {{ title: string, displayTitle: string, modeText: string }} row - the row.
     * @param {string} chapterTitle - the chapter's title.
     * @param {string} mode - the mode id.
     * @returns {boolean} whether any field contains the query.
     */
    function matchesQuery(query, row, chapterTitle, mode) {
      if (query === '') return true
      const fields = [row.title, row.displayTitle, row.modeText, mode, chapterTitle]
      for (const field of fields) {
        if (typeof field !== 'string' || field === '') continue
        if (field.toLowerCase().includes(query)) return true
      }
      return false
    }

    /**
     * Group the whole-library Records into the panel's chapter → mode tree.
     *
     * Read filter: `listed === true && artifact === ''` (the same rule as the
     * pane's chapter list), plus a chapter code the caller's list knows. A
     * Record whose mode is not in the caller's mode list is folded into its
     * chat slot when the mode is known (`general` / `extract` / `guide` under
     * 答疑); an unknown mode is skipped because the panel cannot name it.
     * @param {Array<object>} records - every Record the page knows (`sessionIndex.records`).
     * @param {Array<object>} chapters - the current book's `{ code, title }` rows, in display order.
     * @param {string} [query] - search text; case-insensitive substring, whitespace-only reads as empty.
     * @param {string} [bookId] - current book id; when given it is authoritative (otherwise a chapter row's `bookId` is used, else code-only).
     * @param {readonly string[]} [modeOrder] - the mode ids to list, in group order; defaults to `ALL_MODES`.
     * @returns {{ total: number, groups: Array<{ code: string, title: string, modes: Array<{ mode: string, modeText: string, rows: Array<{ sessionId: string, mode: string, title: string, displayTitle: string, running: boolean, updatedAt: number, modeText: string }> }> }> }} the tree and the number of rows it holds.
     */
    function bookSessionGroups(records, chapters, query, bookId, modeOrder) {
      const empty = { total: 0, groups: [] }
      if (!Array.isArray(records)) return empty
      const order = Array.isArray(modeOrder) ? modeOrder : ALL_MODES
      const table = chapterTableOf(chapters)
      const currentBook = typeof bookId === 'string' ? bookId : ''
      const buckets = new Map()
      for (const record of records) {
        if (record === null || typeof record !== 'object') continue
        if (record.listed !== true || record.artifact !== '') continue
        const code = typeof record.code === 'string' ? record.code : ''
        const chapter = table.byCode.get(code)
        if (chapter === undefined) continue
        const expectedBook = currentBook !== '' ? currentBook : chapter.bookId
        if (expectedBook !== '' && record.bookId !== expectedBook) continue
        // A known mode the caller's list omits folds into its chat slot; an
        // unknown one has no heading to sit under and is skipped.
        if (!ALL_MODES.includes(record.mode)) continue
        const mode = order.includes(record.mode) ? record.mode : chatSlotOf(record.mode)
        if (!order.includes(mode)) continue
        const sessionId = typeof record.sessionId === 'string' ? record.sessionId : ''
        if (sessionId === '') continue
        let modes = buckets.get(code)
        if (modes === undefined) {
          modes = new Map()
          buckets.set(code, modes)
        }
        let rows = modes.get(mode)
        if (rows === undefined) {
          rows = []
          modes.set(mode, rows)
        }
        rows.push({
          sessionId,
          mode,
          title: typeof record.title === 'string' ? record.title : '',
          displayTitle: typeof record.displayTitle === 'string' ? record.displayTitle : '',
          running: record.running === true,
          updatedAt: typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) ? record.updatedAt : 0,
          modeText: modeWordOf(mode),
        })
      }
      const needle = typeof query === 'string' ? query.trim().toLowerCase() : ''
      const groups = []
      let total = 0
      for (const chapter of table.list) {
        const modes = buckets.get(chapter.code)
        if (modes === undefined) continue
        const modeGroups = []
        // One row per session per chapter, even when a stale duplicate Record
        // survived a rename. The first mode in the caller's order keeps it,
        // matching the chapter list's de-duplication; a duplicate that does not
        // answer the query is skipped before it can claim the id.
        const seen = new Set()
        for (const mode of order) {
          const rows = modes.get(mode)
          if (rows === undefined) continue
          rows.sort((left, right) => right.updatedAt - left.updatedAt)
          const kept = []
          for (const row of rows) {
            if (seen.has(row.sessionId)) continue
            if (!matchesQuery(needle, row, chapter.title, mode)) continue
            seen.add(row.sessionId)
            kept.push(row)
          }
          if (kept.length === 0) continue
          modeGroups.push({ mode, modeText: modeWordOf(mode), rows: kept })
          total += kept.length
        }
        if (modeGroups.length === 0) continue
        groups.push({ code: chapter.code, title: chapter.title, modes: modeGroups })
      }
      return { total, groups }
    }

    /**
     * Every row of a group tree, in display order. Accepts the
     * `bookSessionGroups` result or a bare `groups` array, so a caller may
     * keep whichever half it needs; rows are returned unchanged.
     * @param {{ groups?: Array<object> } | Array<object> | null} groups - the tree.
     * @returns {Array<object>} the rows, chapter by chapter and mode by mode.
     */
    function flattenSessionGroups(groups) {
      const chapters = Array.isArray(groups)
        ? groups
        : groups !== null && typeof groups === 'object' && Array.isArray(groups.groups) ? groups.groups : []
      const rows = []
      for (const chapter of chapters) {
        if (chapter === null || typeof chapter !== 'object') continue
        const modes = Array.isArray(chapter.modes) ? chapter.modes : []
        for (const modeGroup of modes) {
          if (modeGroup === null || typeof modeGroup !== 'object') continue
          const list = Array.isArray(modeGroup.rows) ? modeGroup.rows : []
          for (const row of list) rows.push(row)
        }
      }
      return rows
    }

export {
  bookSessionGroups,
  flattenSessionGroups,
}
