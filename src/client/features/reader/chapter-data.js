/**
 * Per-chapter sidecar reads and writes the workbench previews: bookmarks, the
 * attachment list, and the concept names a chapter has marked.
 * @module dsh-pdf-workbench/client/features/reader/chapter-data
 */

import { request } from '../../shared/api.js'

    /**
     * Read one chapter's bookmarks (the manual outline).
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<object[]>} the list, sorted by page.
     */
    async function loadChapterBookmarks(bookId, code) {
      const payload = await request('GET', `bookmarks?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`)
      return payload !== null && payload !== undefined && Array.isArray(payload.bookmarks) ? payload.bookmarks : []
    }

    /**
     * Replace one chapter's bookmarks.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {object[]} bookmarks - the list to keep.
     * @returns {Promise<object[]>} what the Host stored.
     */
    async function saveChapterBookmarks(bookId, code, bookmarks) {
      const result = await request('PUT', 'bookmarks', { book: bookId, code, bookmarks })
      return result !== null && result !== undefined && Array.isArray(result.bookmarks) ? result.bookmarks : bookmarks
    }

    /**
     * The latest reading position shared by copies of the same book, already
     * resolved to this chapter's local page. Best effort: null when unavailable.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<{ page: number, updatedAt: number } | null>} shared position.
     */
    async function loadSharedReadingPosition(bookId, code) {
      try {
        const payload = await request('GET', `page-position?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`)
        const page = Number(payload?.page)
        return payload?.shared === true && Number.isInteger(page) && page > 0
          ? { page, updatedAt: Number(payload.updatedAt) || 0 }
          : null
      } catch {
        return null
      }
    }

    /**
     * Report the page this reader is on for cross-copy sharing. Best effort:
     * failure never interrupts reading or the existing local page memory.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {number} page - local 1-based page.
     * @returns {Promise<void>}
     */
    async function saveSharedReadingPosition(bookId, code, page) {
      try {
        await request('PUT', 'page-position', { book: bookId, code, page })
      } catch {
        // Best-effort derived state.
      }
    }

    /**
     * The chapter's attachment files as absolute host paths. A new conversation
     * gets them by address, so the model opens the PDFs and pictures the reader
     * already collected instead of asking where they are.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<{ name: string, path: string }[]>} the files (empty when none).
     */
    async function loadChapterAttachmentPaths(bookId, code) {
      try {
        const payload = await request('GET', `attachments?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`)
        const dir = payload !== null && payload !== undefined && typeof payload.dir === 'string' ? payload.dir : ''
        const items = payload !== null && payload !== undefined && Array.isArray(payload.items) ? payload.items : []
        if (dir === '') return []
        return items
          .filter(item => item !== null && typeof item === 'object' && typeof item.name === 'string' && item.name !== '')
          .map(item => ({ name: item.name, path: `${dir}\\${item.name}` }))
      } catch {
        return []
      }
    }

    /**
     * The chapter's concept-ledger entries, for the conversation seed. Best
     * effort: a book without a ledger seeds nothing.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<{ name: string, state: string }[]>} up to eight concepts.
     */
    async function loadChapterConcepts(bookId, code) {
      try {
        const payload = await request('GET', `concepts?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`)
        const list = payload !== null && payload !== undefined && Array.isArray(payload.concepts) ? payload.concepts : []
        return list
          .filter(item => item !== null && typeof item === 'object' && typeof item.name === 'string' && item.name !== '')
          .slice(0, 8)
          .map(item => ({ name: item.name, state: typeof item.state === 'string' ? item.state : 'shaky' }))
      } catch {
        return []
      }
    }

export {
  loadChapterBookmarks,
  saveChapterBookmarks,
  loadSharedReadingPosition,
  saveSharedReadingPosition,
  loadChapterAttachmentPaths,
  loadChapterConcepts,
}
