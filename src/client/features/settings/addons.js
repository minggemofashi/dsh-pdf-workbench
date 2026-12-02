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
