/**
 * Programmatic scroll notices shared by the readers and the auto-hiding chrome.
 *
 * Only a real wheel/touch scroll may fold or expand the plugin's top chrome.
 * The reader writes `scrollTop` itself for page jumps, mode switches, the
 * fit-width preview, zoom anchors and the continuous top-plane padding; those
 * writes must never be mistaken for the user scrolling to the top.
 *
 * A write marks its scroll region for a short window. The chrome hook ignores
 * the scroll events that arrive inside that window and still updates its
 * per-region baseline so the next real wheel delta is measured correctly.
 *
 * @module dsh-pdf-workbench/client/features/reader/scroll-intent
 */

    /** Duration that a programmatic `scrollTop` write owns the next scroll event. */
    const PROGRAMMATIC_SCROLL_MS = 160

    /** Region → timestamp until which its scroll events belong to a write. */
    const programmaticUntil = new WeakMap()

    const clockNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now())

    /**
     * Mark one scroll region as being moved by code.
     * @param {any} region - the scrolling element.
     * @param {number} [ms] - how long the notice stays active.
     * @returns {void}
     */
    function markProgrammaticScroll(region, ms = PROGRAMMATIC_SCROLL_MS) {
      if (region === null || region === undefined || typeof region !== 'object') return
      const duration = Number.isFinite(Number(ms)) && Number(ms) > 0 ? Number(ms) : PROGRAMMATIC_SCROLL_MS
      programmaticUntil.set(region, clockNow() + duration)
    }

    /**
     * Whether the region's current scroll events belong to a programmatic write.
     * Reading an expired notice clears it.
     * @param {any} region - the scrolling element.
     * @returns {boolean} true while the notice is active.
     */
    function isProgrammaticScroll(region) {
      if (region === null || region === undefined || typeof region !== 'object') return false
      const until = programmaticUntil.get(region)
      if (until === undefined) return false
      if (clockNow() < until) return true
      programmaticUntil.delete(region)
      return false
    }

    /**
     * Drop the notice as soon as a real user wheel takes the region over.
     * @param {any} region - the scrolling element.
     * @returns {void}
     */
    function clearProgrammaticScroll(region) {
      if (region === null || region === undefined || typeof region !== 'object') return
      programmaticUntil.delete(region)
    }

export {
  PROGRAMMATIC_SCROLL_MS,
  clearProgrammaticScroll,
  isProgrammaticScroll,
  markProgrammaticScroll,
}
