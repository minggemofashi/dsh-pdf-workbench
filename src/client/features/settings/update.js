/**
 * The workbench's update center: ask GitHub Releases whether a newer version
 * exists, read the marketplace's answer, and install a marketplace update with
 * its progress polled back into the page.
 * @module dsh-pdf-workbench/client/features/settings/update
 */

import { compareVersions } from '../sessions/index.js'
import { errorText, request } from '../../shared/api.js'
import { format } from '../../shared/locale.js'
import { useCallback } from '../../shared/react.js'

    /**
     * The update verbs.
     *
     * The page owns the flags they drive (busy, the found version, the install
     * progress), so "what the settings page shows" stays the page's decision.
     *
     * @param {object} deps - the page's handles.
     * @param {*} deps.catalog - the catalog (the update is about the plugin, the catalog just has to be loaded).
     * @param {*} deps.error - the page's error line.
     * @param {*} deps.marketUpdate - the marketplace update the host reported (`null` when none).
     * @param {*} deps.setMarketUpdate - rewrites the marketplace update.
     * @param {*} deps.setUpdateBusy - the update-click guard.
     * @param {*} deps.setUpdateInfo - the "a newer version exists" line.
     * @param {*} deps.setUpdateOperation - progress of a marketplace install.
     * @param {*} deps.showNotice - the transient notice line.
     * @param {*} deps.updateBusy - read side of the update-click guard.
     * @param {*} deps.updateInfo - the "a newer version exists" line, read side.
     * @returns {object} `checkUpdates` (ask GitHub) and `installUpdate` (marketplace).
     */
    export function useUpdateCenter(deps) {
      const {
        catalog,
        error,
        marketUpdate,
        setMarketUpdate,
        setUpdateBusy,
        setUpdateInfo,
        setUpdateOperation,
        showNotice,
        updateBusy,
        updateInfo,
      } = deps

      /** Ask GitHub Releases whether a newer version exists (only on click). */
      const checkUpdates = useCallback(async () => {
        if (updateBusy) return
        setUpdateBusy(true)
        setUpdateOperation(null)
        try {
          // The Host performs the request: it can follow a local proxy, while the
          // Electron renderer cannot.
          const payload = await request('GET', 'update')
          const current = catalog !== null && typeof catalog.version === 'string' ? catalog.version : '0.0.0'
          if (payload === null || payload.ok !== true) {
            showNotice(format('updateFailed'))
            return
          }
          const latest = typeof payload.latest === 'string' ? payload.latest : ''
          if (latest === '') {
            setUpdateInfo(null)
            showNotice(format('updateNoRelease'))
            return
          }
          const version = typeof payload.version === 'string' && payload.version !== ''
            ? payload.version
            : latest.replace(/^v/i, '')
          const download = typeof payload.download === 'string' ? payload.download : ''
          const comparison = compareVersions(latest, current)
          if (comparison <= 0) {
            setUpdateInfo(null)
            setMarketUpdate(null)
            showNotice(format('updateLatest', { version: current }))
            return
          }
          setUpdateInfo({ latest, version, current, download, url: typeof payload.url === 'string' ? payload.url : '' })
          setMarketUpdate(await discoverMarketUpdate(current))
          showNotice(format('updateNew', { version, current }))
        } catch {
          showNotice(format('updateFailed'))
        } finally {
          setUpdateBusy(false)
        }
      }, [catalog, showNotice, updateBusy])

      /**
       * Discover whether dshmarket can update this installed package.
       * @param {string} current - installed version.
       * @returns {Promise<object | null>} market update info, or null.
       */
      const discoverMarketUpdate = useCallback(async current => {
        try {
          const capabilityResponse = await window.fetch('/dsh-market/api/v1/capabilities', { credentials: 'same-origin' })
          if (!capabilityResponse.ok) return null
          const capabilities = await capabilityResponse.json()
          if (capabilities === null || typeof capabilities !== 'object'
            || capabilities.features === undefined || capabilities.features.update !== true
            || capabilities.endpoints === undefined || typeof capabilities.endpoints.updates !== 'string') return null
          const url = new URL(capabilities.endpoints.updates, window.location.origin)
          url.searchParams.set('name', 'dsh-pdf-workbench')
          url.searchParams.set('force', '1')
          const response = await window.fetch(url, { credentials: 'same-origin' })
          if (!response.ok) return null
          const payload = await response.json()
          const item = payload !== null && typeof payload === 'object' ? payload.package : null
          if (item === null || typeof item !== 'object' || item.updateAvailable !== true) return null
          if (compareVersions(String(item.latestVersion ?? ''), current) <= 0) return null
          return { item, endpoints: capabilities.endpoints, restart: capabilities.restart }
        } catch {
          return null
        }
      }, [])

      /** Start the one-click update: market operation when managed, otherwise download. */
      const installUpdate = useCallback(async () => {
        if (updateInfo === null || updateBusy) return
        if (marketUpdate !== null && typeof marketUpdate.endpoints?.updates === 'string') {
          setUpdateBusy(true)
          setUpdateOperation({ state: 'starting', message: format('updateMarketStarting') })
          try {
            const response = await window.fetch(marketUpdate.endpoints.updates, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ packageName: 'dsh-pdf-workbench' }),
            })
            if (!response.ok) {
              setUpdateOperation({ state: 'failed', message: format('updateMarketFailed', { message: `HTTP ${response.status}` }) })
              return
            }
            const started = await response.json()
            const operationId = typeof started.operationId === 'string' ? started.operationId : ''
            if (operationId === '') {
              setUpdateOperation({ state: 'failed', message: format('updateMarketFailed', { message: 'no operationId' }) })
              return
            }
            const terminal = new Set(['succeeded', 'failed', 'cancelled', 'rolled-back'])
            for (let attempt = 0; attempt < 180; attempt += 1) {
              await new Promise(resolve => window.setTimeout(resolve, 1000))
              const pollUrl = new URL(marketUpdate.endpoints.operations, window.location.origin)
              pollUrl.searchParams.set('operationId', operationId)
              const pollResponse = await window.fetch(pollUrl, { credentials: 'same-origin' })
              if (!pollResponse.ok) continue
              const pollPayload = await pollResponse.json()
              const operation = pollPayload !== null && typeof pollPayload === 'object' && pollPayload.operation !== undefined
                ? pollPayload.operation
                : pollPayload
              const state = operation !== null && typeof operation === 'object' && typeof operation.state === 'string' ? operation.state : ''
              setUpdateOperation({ state, message: format('updateMarketProgress', { state: state === '' ? '…' : state }) })
              if (!terminal.has(state)) continue
              if (state === 'succeeded') {
                const version = typeof operation.installedVersion === 'string' && operation.installedVersion !== ''
                  ? operation.installedVersion
                  : updateInfo.version
                setUpdateInfo(null)
                setMarketUpdate(null)
                setUpdateOperation({ state, message: format('updateMarketDone', { version }) })
              } else {
                const message = typeof operation.message === 'string' && operation.message !== '' ? operation.message : state
                setUpdateOperation({ state, message: format('updateMarketFailed', { message }) })
              }
              return
            }
            setUpdateOperation({ state: 'failed', message: format('updateMarketFailed', { message: 'timeout' }) })
          } catch (error) {
            setUpdateOperation({ state: 'failed', message: format('updateMarketFailed', { message: errorText(error) }) })
          } finally {
            setUpdateBusy(false)
          }
          return
        }
        if (updateInfo.download !== '') {
          try {
            window.open(updateInfo.download, '_blank', 'noopener')
          } catch {
            // popup blocked
          }
        }
      }, [format, marketUpdate, updateBusy, updateInfo])

      return {
        checkUpdates,
        installUpdate,
      }
    }
