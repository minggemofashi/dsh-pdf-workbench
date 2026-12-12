/**
 * The workbench's diagnostic ring: the last 40 events, readable from the
 * console as `window.__pdfdeskTrace`.
 *
 * A ring buffer, not a log: normal use keeps the console clean, and printing is
 * opt-in (`window.__pdfdeskDebug = true` or `localStorage['pdfdesk:debug'] = '1'`).
 * Every layer may call `trace`; none has to know where the buffer lives.
 * @module dsh-pdf-workbench/client/shared/trace
 */

import { DEBUG_KEY } from './storage-keys.js'

    /** Recent workbench events for debugging (and `window.__pdfdeskTrace`). */
    const traceRing = []

    /**
     * Whether the console copy of `trace` is wanted. Diagnostics stay in the ring
     * buffer; printing is opt-in so normal use keeps a clean console:
     * `localStorage.setItem('pdfdesk:debug', '1')` then reload.
     * @returns {boolean} whether to print.
     */
    function traceEnabled() {
      if (typeof window === 'undefined') return false
      const win = /** @type {Window & { __pdfdeskDebug?: boolean }} */ (window)
      if (win.__pdfdeskDebug === true) return true
      try {
        return win.localStorage.getItem(DEBUG_KEY) === '1'
      } catch {
        return false
      }
    }

    /**
     * Record one diagnostic event for the workbench.
     * @param {...unknown} parts - what happened.
     * @returns {void}
     */
    function trace(...parts) {
      const line = `${new Date().toISOString().slice(11, 23)} ${parts.map(part => (
        part !== null && typeof part === 'object' ? JSON.stringify(part) : String(part)
      )).join(' ')}`
      traceRing.push(line)
      if (traceRing.length > 40) traceRing.shift()
      if (traceEnabled()) console.log('[pdfdesk]', line)
    }

export { traceRing, traceEnabled, trace }
