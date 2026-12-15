/**
 * The optional companion bundles (settings → 附属功能): which ones ship beside
 * this plugin, whether they are installed, and the install verb.
 *
 * The browser never sends a path: it sends an add-on key and the Host resolves
 * the directory. Installation itself is the DSH Plugin Manager's job; this hook
 * only drives the two routes.
 * @module dsh-pdf-workbench/client/features/settings/addons
 */

import { errorText, request } from '../../shared/api.js'
import { format } from '../../shared/locale.js'
import { useCallback, useEffect, useState } from '../../shared/react.js'

/**
 * Whether the optional illustration bundle (`dsh-math-figure`) is installed
 * and enabled right now. Everything illustration-specific on the workbench is
 * gated on this: without the bundle there is no workbench to open and no model
 * choice to make. An unreadable list or an unknown state counts as unavailable.
 * @param {object[]} addons - rows from `GET /pdfdesk/addons`.
 * @returns {boolean} true only when the row says installed and not disabled.
 */
export function figureAddonAvailable(addons) {
  if (!Array.isArray(addons)) return false
  const row = addons.find(item => item !== null && typeof item === 'object' && item.key === 'math-figure')
  return row !== undefined && row.installed === true && row.enabled !== false
}

/**
 * @param {{ showNotice: Function }} deps - the page's transient notice line.
 * @returns {{ addons: object[], addonBusy: string, addonError: string, installAddon: Function, refreshAddons: Function }} the add-on state and verbs.
 */
export function useAddons({ showNotice }) {
  const [addons, setAddons] = useState([])
  const [addonBusy, setAddonBusy] = useState('')
  const [addonError, setAddonError] = useState('')

  /** Re-read the add-on rows; a failure leaves the last good list. */
  const refreshAddons = useCallback(async () => {
    try {
      const payload = await request('GET', 'addons')
      if (payload !== null && payload !== undefined && Array.isArray(payload.items)) setAddons(payload.items)
    } catch {
      // The settings page simply shows no rows; the install button is optional.
    }
  }, [])

  useEffect(() => { void refreshAddons() }, [refreshAddons])

  /**
   * Install one add-on by its table key and refresh the rows.
   * @param {string} key - `study-clock` or `math-figure`.
   * @returns {Promise<void>} completion.
   */
  const installAddon = useCallback(async key => {
    if (addonBusy !== '') return
    setAddonBusy(String(key))
    setAddonError('')
    try {
      await request('POST', 'addons/install', { key })
      await refreshAddons()
      showNotice(format('addonInstalledDone'))
    } catch (reason) {
      setAddonError(`${format('addonInstallFailed')}：${errorText(reason)}`)
    } finally {
      setAddonBusy('')
    }
  }, [addonBusy, refreshAddons, showNotice])

  return { addons, addonBusy, addonError, installAddon, refreshAddons }
}
