/**
 * A page-wide "open the workbench settings" request.
 *
 * The pomodoro capsule is a separate bundle: it can set `window.pdfdeskOpenSettings`
 * but it has no way to bring the PDF panel back when the user is on a
 * conversation page. This bridge switches the host's main panel first and then
 * hands the tab to the mounted workbench; if that page is still mounting, the
 * request is kept until its handler registers. It is deliberately tiny and has
 * no React state of its own.
 *
 * @module dsh-pdf-workbench/client/app/settings-request
 */

import { PANEL_ID } from '../features/sessions/host.js'
import { clientContext } from '../shared/plugin-context.js'

/** The open-settings function of the mounted workbench, or null. */
let handler = null

/** A request made before the workbench mounted. */
let queuedTab = ''

/**
 * Register (or clear) the workbench's open-settings function. A request that
 * arrived while the page was mounting is delivered immediately.
 * @param {((tab: string) => void) | null} next - the handler, or null on unmount.
 * @returns {void}
 */
export function setSettingsHandler(next) {
  handler = typeof next === 'function' ? next : null
  if (handler !== null && queuedTab !== '') {
    const tab = queuedTab
    queuedTab = ''
    handler(tab)
  }
}

/**
 * Show the PDF workbench and open Settings on one tab.
 *
 * On any host page the PDF panel may be unmounted; selecting it mounts the
 * workbench, whose handler then consumes the queued tab. The call is safe
 * when the layout service is missing (the plugin's own page still updates).
 * @param {string} [tab] - the settings tab id, `clock` by default.
 * @returns {boolean} whether a mounted workbench consumed the request now.
 */
export function requestDeskSettings(tab) {
  const target = typeof tab === 'string' && tab !== '' ? tab : 'clock'
  const layout = clientContext === null ? null : clientContext.get('layout')
  if (layout !== null && layout !== undefined && typeof layout.selectPanel === 'function') {
    try {
      layout.selectPanel(PANEL_ID)
    } catch {
      // A refused panel switch still lets an already mounted page open Settings.
    }
  }
  if (handler !== null) {
    handler(target)
    return true
  }
  queuedTab = target
  return false
}

/**
 * Forget a request that was never consumed (only used by tests).
 * @returns {void}
 */
export function resetSettingsRequest() {
  handler = null
  queuedTab = ''
}
