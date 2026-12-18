/**
 * A chapter's page: the stored position, the page-draft store, and the three
 * writers every pane goes through (jump, scroll report, page count). The page
 * box, both previews, the annotation keys and the undo keys all derive from
 * the one value in `viewLink().state`.
 * @module dsh-pdf-workbench/client/features/reader/state
 */

import { h, useEffect, useState } from '../../shared/react.js'
import { broadcastView, readView, subscribeView, viewLink } from '../../shared/viewer-bus.js'

    /**
     * The page stored for one chapter, when the reader ever wrote one.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {number | null} a positive page number, or null when unknown.
     */
    function readStoredPage(bookId, code) {
      try {
        const raw = window.localStorage.getItem(`pdfdesk:page:${bookId}:${code}`)
        if (raw === null || raw === '') return null
        const value = Number.parseInt(raw, 10)
        return Number.isFinite(value) && value > 0 ? value : null
      } catch {
        return null
      }
    }

    /**
     * Last page read for one chapter, so leaving the reader does not reset it.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {number} a positive page number, or 1.
     */
    function readReaderPage(bookId, code) {
      return readStoredPage(bookId, code) ?? 1
    }

    /**
     * In-memory page drafts: unsaved note edits and unfinished strokes, one per
     * page. They never enter the annotation store, never reach the disk and are
     * never exported; leaving the page stashes them, returning restores them.
     * @returns {{ stash: Function, take: Function, peek: Function, clear: Function, size: number }} the store.
     */
    function createPageDraftStore() {
      const drafts = new Map()
      const pageKey = page => {
        const value = Math.round(Number(page))
        return Number.isFinite(value) && value >= 1 ? String(value) : ''
      }
      return {
        stash(page, draft) {
          const key = pageKey(page)
          if (key !== '' && draft !== null && draft !== undefined) drafts.set(key, draft)
        },
        take(page) {
          const key = pageKey(page)
          const value = key === '' ? undefined : drafts.get(key)
          if (key !== '') drafts.delete(key)
          return value
        },
        peek(page) {
          const key = pageKey(page)
          return key === '' ? undefined : drafts.get(key)
        },
        clear() {
          drafts.clear()
        },
        get size() {
          return drafts.size
        },
      }
    }

    /**
     * Remember the last page read for one chapter.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {number} page - 1-based page number.
     * @returns {void}
     */
    function saveReaderPage(bookId, code, page) {
      try {
        window.localStorage.setItem(`pdfdesk:page:${bookId}:${code}`, String(page))
      } catch {
        // storage unavailable
      }
    }

    /**
     * The page a fresh bootstrap restore should use for an original chapter PDF.
     *
     * `/state` is written after a debounce, while the per-chapter local page is
     * written synchronously on every page report. On a remount the stored reader
     * snapshot may therefore still be the previous page; a valid local page is
     * the newer truth for this chapter PDF. Produced PDFs (a non-empty name) do
     * not own that chapter key and always keep the stored snapshot.
     * @param {{ name?: unknown, page?: unknown } | null} storedReader - bootstrap reader snapshot.
     * @param {unknown} localPage - page read from `pdfdesk:page:<book>:<code>`, or null.
     * @returns {number} a positive page.
     */
    function restoredReaderPage(storedReader, localPage) {
      const stored = storedReader !== null && storedReader !== undefined && typeof storedReader === 'object'
        ? storedReader
        : {}
      if (typeof stored.name !== 'string' || stored.name === '') {
        const local = Math.round(Number(localPage))
        if (Number.isFinite(local) && local > 0) return local
      }
      const page = Math.round(Number(stored.page))
      return Number.isFinite(page) && page > 0 ? page : 1
    }

    /**
     * Which chapter document the focused split pane was showing at rest.
     * Bootstrap has no saved `variant`; the workspace layout does, so a focused
     * translated pane reopens on the translated document instead of falling
     * back to the original file.
     * @param {object | null} chapter - one chapter layout record.
     * @returns {'' | 'translated'} the reader variant to restore.
     */
    function restoredReaderVariant(chapter) {
      if (chapter === null || chapter === undefined || typeof chapter !== 'object' || chapter.layout !== 'split') return ''
      const panes = Array.isArray(chapter.panes) ? chapter.panes : []
      const pane = panes[chapter.focus === 1 ? 1 : 0]
      if (pane === null || pane === undefined || typeof pane !== 'object' || !Array.isArray(pane.tabs)) return ''
      const tab = pane.tabs[pane.active]
      return tab !== null && tab !== undefined && typeof tab === 'object' && tab.kind === 'translated'
        ? 'translated'
        : ''
    }

    /** How long one programmatic scroll keeps scroll reports from winning. */
    const JUMP_WINDOW_MS = 800

    /**
     * The page a chapter should show, clamped to the chapter's page count (the
     * source document's count — never the translated file's own count).
     * @param {number} page - the wanted page.
     * @param {number} count - the chapter's page count (0 while unknown).
     * @returns {number} a page number of at least 1.
     */
    function clampChapterPage(page, count) {
      const wanted = Math.max(1, Math.round(Number(page) || 1))
      return count > 0 ? Math.min(count, wanted) : wanted
    }

    /**
     * Move one chapter to a page on behalf of a user action. This is the single
     * writer of a chapter's page: the page box, both previews, the annotation
     * keys and the undo keys all derive from the same value, and a jump marks
     * the moment so the views can scroll there without their own scroll reports
     * bouncing the page back.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {'reader'|'side'} origin - which end moved.
     * @param {number} page - the wanted page.
     * @param {'navigate'|'load'} [cause] - a user jump, or a restored position.
     * @returns {number} the page that is now current.
     */
    function setChapterPage(bookId, code, origin, page, cause) {
      const link = viewLink(bookId, code)
      const next = clampChapterPage(page, Number(link.state.count) || 0)
      const reason = cause === 'load' ? 'load' : 'navigate'
      Object.assign(link.state, {
        page: next,
        jump: (Number(link.state.jump) || 0) + 1,
        cause: reason,
        origin,
        jumpUntil: Date.now() + JUMP_WINDOW_MS,
      })
      broadcastView(link)
      return next
    }

    /**
     * Report the page a view has scrolled to. A report never beats a jump that
     * is still settling: the intermediate pages crossed by a programmatic
     * scroll must not pull the chapter back to where the scroll started.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {'reader'|'side'} origin - which end scrolled.
     * @param {number} page - the page now on screen.
     * @returns {boolean} whether the report was accepted.
     */
    function reportChapterPage(bookId, code, origin, page) {
      const link = viewLink(bookId, code)
      const next = clampChapterPage(page, Number(link.state.count) || 0)
      if (Number(link.state.page) === next) return true
      if (Date.now() < (Number(link.state.jumpUntil) || 0)) return false
      Object.assign(link.state, { page: next, cause: 'report', origin })
      broadcastView(link)
      return true
    }

    /**
     * Record the chapter's page count (the source document's). A page restored
     * past the end of the file is corrected once, as a jump, so both views move
     * there together instead of each clamping to a different number.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {number} count - pages in the source document.
     * @param {'reader'|'side'} [origin] - which end vouched for the count.
     * @returns {void}
     */
    function setChapterCount(bookId, code, count, origin) {
      const link = viewLink(bookId, code)
      const total = Math.max(0, Math.round(Number(count) || 0))
      if (Number(link.state.count) === total) return
      link.state.count = total
      if (total > 0 && Number(link.state.page) > total) {
        Object.assign(link.state, {
          page: total,
          jump: (Number(link.state.jump) || 0) + 1,
          cause: 'load',
          origin: origin === 'side' ? 'side' : 'reader',
          jumpUntil: Date.now() + JUMP_WINDOW_MS,
        })
        broadcastView(link)
      }
    }

    /**
     * Live view of one chapter's shared state: the reader, the preview and the
     * diagnostic overlay all read the same record.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {object} the merged state (empty when the chapter has none yet).
     */
    function useChapterView(bookId, code) {
      const [view, setView] = useState(() => (bookId === '' || code === '' ? {} : { ...readView(bookId, code) }))
      useEffect(() => {
        if (bookId === '' || code === '') {
          setView({})
          return undefined
        }
        setView({ ...readView(bookId, code) })
        return subscribeView(bookId, code, state => setView({ ...state }))
      }, [bookId, code])
      return view
    }

export {
  readStoredPage,
  readReaderPage,
  createPageDraftStore,
  saveReaderPage,
  restoredReaderPage,
  restoredReaderVariant,
  JUMP_WINDOW_MS,
  clampChapterPage,
  setChapterPage,
  reportChapterPage,
  setChapterCount,
  useChapterView,
}
