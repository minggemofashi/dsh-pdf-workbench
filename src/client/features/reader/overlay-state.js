/**
 * Per-chapter memory of the overlay reflow: which pages the translated text
 * layer needed re-fitting on, so a reopened chapter lays out the same way.
 * @module dsh-pdf-workbench/client/features/reader/overlay-state
 */

import { OVERLAY_REFLOW_PREFIX } from '../../shared/storage-keys.js'

    /**
     * The localStorage key for one chapter's last whole-page (reflow) overlay.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {string} the storage key.
     */
    function overlayReflowKey(bookId, code) {
      return `${OVERLAY_REFLOW_PREFIX}${encodeURIComponent(String(bookId ?? ''))}:${encodeURIComponent(String(code ?? ''))}`
    }

    /**
     * Pages that the current overlay had to rebuild as whole-page text.
     *
     * A reflow overlay keeps one PDF page per chapter page, so its page count
     * cannot tell it apart from a positioned one; the last translation is the
     * only place that knows. The reader uses this to explain the misalignment
     * and to offer the paragraph rebuild instead of showing a broken overlay.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {number[]} the page numbers (empty when the overlay is positioned).
     */
    function readOverlayReflow(bookId, code) {
      try {
        const raw = window.localStorage.getItem(overlayReflowKey(bookId, code))
        const list = raw === null ? [] : JSON.parse(raw)
        return Array.isArray(list) ? list.filter(page => Number.isInteger(page) && page > 0) : []
      } catch {
        return []
      }
    }

    /**
     * Remember which pages of the last overlay were a whole-page reflow.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {number[]} pages - reflowed page numbers (empty clears the hint).
     * @returns {void}
     */
    function writeOverlayReflow(bookId, code, pages) {
      if (bookId === '' || bookId === undefined || code === '' || code === undefined) return
      const list = Array.isArray(pages) ? pages.filter(page => Number.isInteger(page) && page > 0) : []
      try {
        if (list.length === 0) window.localStorage.removeItem(overlayReflowKey(bookId, code))
        else window.localStorage.setItem(overlayReflowKey(bookId, code), JSON.stringify(list))
      } catch {
        // storage unavailable: the hint is an explanation, never a blocker
      }
    }

export {
  overlayReflowKey,
  readOverlayReflow,
  writeOverlayReflow,
}
