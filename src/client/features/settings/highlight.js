/**
 * The highlight pen's width setting and its opacity, read by the pen rail and
 * the settings dialog from one live value.
 * @module dsh-pdf-workbench/client/features/settings/highlight
 */

import { HIGHLIGHT_WIDTH, clampHighlightWidth } from '../ink/controls.js'
import { HIGHLIGHT_WIDTH_EVENT } from '../../shared/events.js'
import { useCallback, useEffect, useState } from '../../shared/react.js'
import { HIGHLIGHT_WIDTH_KEY } from '../../shared/storage-keys.js'

    const HIGHLIGHT_OPACITY = 0.38

    /**
     * The remembered highlighter width.
     * @returns {number} the width in CSS pixels.
     */
    function readHighlightWidth() {
      try {
        const raw = window.localStorage.getItem(HIGHLIGHT_WIDTH_KEY)
        return raw === null ? HIGHLIGHT_WIDTH : clampHighlightWidth(raw)
      } catch {
        return HIGHLIGHT_WIDTH
      }
    }

    /**
     * Remember the highlighter width and tell the other surface.
     * @param {number|string} value - the proposed width.
     * @returns {number} the stored width.
     */
    function writeHighlightWidth(value) {
      const next = clampHighlightWidth(value)
      try {
        window.localStorage.setItem(HIGHLIGHT_WIDTH_KEY, String(next))
      } catch {
        // storage unavailable: the choice lasts for this visit
      }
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
      const [width, setWidthState] = useState(readHighlightWidth)
      useEffect(() => {
        const reread = () => setWidthState(readHighlightWidth())
        const onStorage = event => {
          if (event !== null && event !== undefined && event.key !== null && event.key !== HIGHLIGHT_WIDTH_KEY) return
          reread()
        }
        window.addEventListener(HIGHLIGHT_WIDTH_EVENT, reread)
        window.addEventListener('storage', onStorage)
        return () => {
          window.removeEventListener(HIGHLIGHT_WIDTH_EVENT, reread)
          window.removeEventListener('storage', onStorage)
        }
      }, [])
      const setWidth = useCallback(next => {
        const written = writeHighlightWidth(next)
        setWidthState(written)
        return written
      }, [])
      return [width, setWidth]
    }

export {
  HIGHLIGHT_OPACITY,
  readHighlightWidth,
  writeHighlightWidth,
  useHighlightWidth,
}
