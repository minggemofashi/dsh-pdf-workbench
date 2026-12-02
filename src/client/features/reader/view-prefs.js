/**
 * Reader view preferences: the per-book zoom, the narrow-window breakpoint and
 * the reader actions a desk session can be asked to run.
 * @module dsh-pdf-workbench/client/features/reader/view-prefs
 */

import { deskStatus } from '../../shared/desk.js'
import { useEffect, useState } from '../../shared/react.js'
import { BLANK_SPLIT_KEY, WIDTH_PREFIX } from '../../shared/storage-keys.js'

    /** The blank pane's share of the split, kept between 25% and 75%. */
    const BLANK_SPLIT_DEFAULT = 0.5

    /**
     * The blank pane's share of the reader's width (0.25..0.75).
     * @returns {number} the stored ratio, or 0.5 when never set.
     */
    function readBlankSplit() {
      try {
        const raw = window.localStorage.getItem(BLANK_SPLIT_KEY)
        const ratio = Number(raw)
        if (!Number.isFinite(ratio) || ratio < 0.25 || ratio > 0.75) return BLANK_SPLIT_DEFAULT
        return ratio
      } catch {
        return BLANK_SPLIT_DEFAULT
      }
    }

    /**
     * Remember the blank pane's share.
     * @param {number} ratio - 0.25..0.75.
     * @returns {void}
     */
    function writeBlankSplit(ratio) {
      try {
        window.localStorage.setItem(BLANK_SPLIT_KEY, String(ratio))
      } catch {
        // storage unavailable: the split keeps its session value
      }
    }

    /**
     * The page width one book was last read at. `scale: null` means "fit the
     * width", which must be remembered as fit rather than as the fitted number:
     * a later window size should still fit the page.
     * @param {string} bookId - book id.
     * @returns {{ scale: number | null } | null} the stored width, or null when never set.
     */
    function readBookScale(bookId) {
      if (typeof bookId !== 'string' || bookId === '') return null
      try {
        const raw = window.localStorage.getItem(`${WIDTH_PREFIX}${bookId}`)
        if (raw === null || raw === '') return null
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object') return null
        if (parsed.scale === null) return { scale: null }
        const scale = Number(parsed.scale)
        if (!Number.isFinite(scale) || scale <= 0) return null
        return { scale }
      } catch {
        return null
      }
    }

    /**
     * Remember one book's page width.
     * @param {string} bookId - book id.
     * @param {number | null} scale - the zoom, or null for "fit the width".
     * @returns {void}
     */
    function writeBookScale(bookId, scale) {
      if (typeof bookId !== 'string' || bookId === '') return
      try {
        window.localStorage.setItem(`${WIDTH_PREFIX}${bookId}`, JSON.stringify({ scale: scale === null ? null : scale }))
      } catch {
        // storage unavailable
      }
    }

    /** Panel width under which the preview covers the page instead of splitting it. */
    const NARROW_WIDTH = 760

    /**
     * Whether the panel is narrow enough that the preview is an overlay. The
     * stylesheet's container query uses the same width; this copy exists only so
     * the covered part of the page can be taken out of the tab order.
     * @param {{ current: Element | null }} ref - the page root.
     * @returns {boolean} true while the panel is at or below {@link NARROW_WIDTH}.
     */
    function useNarrow(ref) {
      const [narrow, setNarrow] = useState(false)
      useEffect(() => {
        const node = ref.current
        if (node === null || typeof ResizeObserver !== 'function') return undefined
        const apply = width => setNarrow(width > 0 && width <= NARROW_WIDTH)
        const observer = new ResizeObserver(entries => {
          apply(entries[0]?.contentRect.width ?? node.clientWidth)
        })
        observer.observe(node)
        apply(node.clientWidth)
        return () => observer.disconnect()
      }, [ref])
      return narrow
    }

    /**
     * Actions whose state lives in the reader, not the workbench: the tool
     * picker, the page box and the question jump. The workbench's keyboard
     * listener must leave them to the reader so they are not swallowed.
     */
    const READER_ACTIONS = new Set(['jumpPage', 'questionJump', 'handTool', 'penTool', 'eraseTool', 'textTool', 'questionTool'])

    /**
     * @returns {string} the current sidebar state.
     */
    function useDeskStatus() {
      const [value, setValue] = useState(deskStatus.value)
      useEffect(() => {
        deskStatus.listeners.add(setValue)
        return () => {
          deskStatus.listeners.delete(setValue)
        }
      }, [])
      return value
    }

export {
  NARROW_WIDTH,
  useNarrow,
  readBookScale,
  writeBookScale,
  readBlankSplit,
  writeBlankSplit,
  READER_ACTIONS,
  useDeskStatus,
}
