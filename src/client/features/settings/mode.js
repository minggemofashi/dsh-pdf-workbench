/**
 * The global reading mode (`single` | `continuous`), shared by every book.
 * @module dsh-pdf-workbench/client/features/settings/mode
 */

import { MODE_KEY } from '../../shared/storage-keys.js'

    /**
     * The reading mode shared by every book.
     * @returns {'single' | 'continuous' | null} the stored mode, or null when never set.
     */
    function readGlobalMode() {
      try {
        const raw = window.localStorage.getItem(MODE_KEY)
        // "canvas" was a third mode for one release. The shared annotation layer
        // replaced it, so an old stored value reads as the single page it looks
        // like, without touching the notes themselves.
        if (raw === 'single' || raw === 'continuous') return raw
        if (raw === 'canvas') return 'single'
        return null
      } catch {
        return null
      }
    }

    /**
     * Remember the reading mode for every book.
     * @param {string} mode - `single` or `continuous`.
     * @returns {void}
     */
    function writeGlobalMode(mode) {
      if (mode !== 'single' && mode !== 'continuous') return
      try {
        window.localStorage.setItem(MODE_KEY, mode)
      } catch {
        // storage unavailable
      }
    }

export {
  readGlobalMode,
  writeGlobalMode,
}
