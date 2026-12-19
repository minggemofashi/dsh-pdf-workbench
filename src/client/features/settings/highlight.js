/**
 * The highlight pen's width setting and its opacity, read by the pen rail and
 * the settings dialog from one live value.
 * @module dsh-pdf-workbench/client/features/settings/highlight
 */

import { readInkStyle, useInkStyle, writeInkStyle } from './ink-style.js'
import { HIGHLIGHT_WIDTH_EVENT } from '../../shared/events.js'

    const HIGHLIGHT_OPACITY = 0.38

    /**
     * The remembered highlighter width.
     * @returns {number} the width in CSS pixels.
     */
    function readHighlightWidth() {
      return readInkStyle().highlightWidth
    }

    /**
     * Remember the highlighter width and tell the other surface.
     * @param {number|string} value - the proposed width.
     * @returns {number} the stored width.
     */
    function writeHighlightWidth(value) {
      const next = writeInkStyle({ highlightWidth: value }).highlightWidth
      // Keep the old width event for any external listener; the built-in
      // panes follow the shared style record directly.
      try {
        window.dispatchEvent(new CustomEvent(HIGHLIGHT_WIDTH_EVENT, { detail: next }))
      } catch {
        // a host without CustomEvent: the next mount reads the stored value
      }
      return next
    }

    /**
     * The shared highlighter width plus its setter.
     * @returns {[number, Function]} the width and a setter.
     */
    function useHighlightWidth() {
      const [style, setStyle] = useInkStyle()
      const setWidth = next => {
        const written = writeHighlightWidth(next)
        setStyle({ highlightWidth: written })
        return written
      }
      return [style.highlightWidth, setWidth]
    }

export {
  HIGHLIGHT_OPACITY,
  readHighlightWidth,
  writeHighlightWidth,
  useHighlightWidth,
}
