/**
 * The add-on tab registry and its window bridge (D3, 2026-12-19).
 *
 * The workbench itself knows nothing about `/math-figure` or any other
 * companion page. An optional client plugin registers one provider
 * `{ name, label, urlOf({ bookId, code, theme }), messageType? }` under a
 * `<provider>:<view>` name at apply time; the workspace tab only stores that
 * name plus the chapter, and `AddonTabStage` asks the provider for the page
 * URL. When no provider is registered (the companion is disabled or not
 * loaded) an add-on tab left in storage is drawn as a placeholder and no
 * request is made.
 *
 * `app/plugin.js` installs one bridge on `window.__pdfdeskAddonTabs` for the
 * lifetime of the plugin and removes it on unload. The same object is the
 * provider registry, the open verb (`openTab`) and the change subscription
 * the tab label / stage listen on. Everything is a no-op without a window, so
 * the plain-Node tests can import these helpers safely.
 * @module dsh-pdf-workbench/client/features/workspace/addon-registry
 */

import { chapterLayout, dispatchWorkspace, getWorkspace, isAddonTabName, layoutKey, validTab } from './layout.js'
import { useEffect, useState } from '../../shared/react.js'

    /** The one global a companion client plugin registers its provider on. */
    const ADDON_TABS_GLOBAL = '__pdfdeskAddonTabs'
    /** The bridge contract version, carried on the global object. */
    const ADDON_TABS_BRIDGE_VERSION = 1
    /** Longest provider label shown in a tab strip. */
    const ADDON_TAB_LABEL_MAX = 80

    /** Clean one provider label; anything unusable reads as no label. */
    function addonLabelOf(value) {
      if (typeof value !== 'string') return ''
      return value.replace(/\s+/gu, ' ').trim().slice(0, ADDON_TAB_LABEL_MAX)
    }

    /**
     * Validate and normalize one provider registration.
     * @param {*} provider - `{ name, label?, urlOf, messageType? }`.
     * @returns {{ name: string, label: string, urlOf: Function, messageType: string, styleAware: boolean } | null} the stored provider, or null.
     */
    function normalizeAddonProvider(provider) {
      if (provider === null || typeof provider !== 'object') return null
      const name = typeof provider.name === 'string' ? provider.name.trim() : ''
      if (!isAddonTabName(name)) return null
      if (typeof provider.urlOf !== 'function') return null
      return {
        name,
        label: addonLabelOf(provider.label),
        urlOf: provider.urlOf,
        // The page's own postMessage envelope (`{ type, action, ... }`). The
        // workbench never spells a companion's message type itself; without
        // one the frame still loads, it just gets no host bridge.
        messageType: typeof provider.messageType === 'string' ? provider.messageType.trim() : '',
        // Optional host→frame channel for a reading-style preference. The
        // host never names the companion; a provider that understands the
        // generic `{action:'style',style}` message opts in here.
        styleAware: provider.styleAware === true,
      }
    }

    /**
     * Create the registry + bridge object that lives on `window`.
     *
     * The default open verb writes the one workspace layout store. Tests may
     * pass their own `getWorkspace` / `dispatchWorkspace` to keep their own
     * store out of the module-level singleton.
     * @param {{ getWorkspace?: Function, dispatchWorkspace?: Function }} [options] - store overrides (tests).
     * @returns {object} the bridge: `register/unregister/providerOf/providers/subscribe/openTab/dispose`.
     */
    function createAddonTabBridge(options) {
      const settings = options !== null && options !== undefined && typeof options === 'object' ? options : {}
      const readLayout = typeof settings.getWorkspace === 'function' ? settings.getWorkspace : getWorkspace
      const writeLayout = typeof settings.dispatchWorkspace === 'function' ? settings.dispatchWorkspace : dispatchWorkspace
      /** @type {Map<string, object>} */
      const providers = new Map()
      /** @type {Set<Function>} */
      const listeners = new Set()
      let disposed = false

      const notify = () => {
        for (const listener of [...listeners]) {
          try {
            listener()
          } catch {
            // One broken tab strip must not stop the others from re-reading.
          }
        }
      }

      /**
       * Register one provider. Registering the same name again replaces it;
       * the previous disposer then becomes a no-op. Returns a disposer that
       * removes only this registration.
       * @param {*} provider - the provider object.
       * @returns {Function} the disposer (a no-op for unusable input).
       */
      function register(provider) {
        if (disposed) return () => {}
        const entry = normalizeAddonProvider(provider)
        if (entry === null) return () => {}
        providers.set(entry.name, entry)
        notify()
        return () => {
          if (providers.get(entry.name) === entry) {
            providers.delete(entry.name)
            notify()
          }
        }
      }

      /** Remove one provider by name. @returns {boolean} true when one was removed. */
      function unregister(name) {
        if (typeof name !== 'string' || !providers.has(name)) return false
        providers.delete(name)
        notify()
        return true
      }

      /** The registered provider for one tab name, or null. */
      function providerOf(name) {
        if (typeof name !== 'string') return null
        return providers.get(name) ?? null
      }

      /** Every registered provider, in registration order. */
      function listProviders() {
        return [...providers.values()]
      }

      /** Hear provider registration changes. @returns {Function} the disposer. */
      function subscribe(listener) {
        if (typeof listener !== 'function') return () => {}
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      }

      /**
       * Open (or focus) one add-on tab for one chapter.
       *
       * A provider must be registered: a stale caller cannot open a tab that
       * would only ever show the placeholder. `pane` is optional; without it
       * the chapter's focused pane receives the tab. The layout is not
       * switched: in the single column the lit tab of the focused pane is the
       * main stage, and a live split keeps both halves. The per-pane one-copy
       * rule lives in the layout reducer.
       * @param {{ name: string, bookId: string, code: string, title?: string, pane?: number }} request - what to open.
       * @returns {boolean} true when an openTab action was dispatched.
       */
      function openTab(request) {
        if (disposed || request === null || typeof request !== 'object') return false
        const name = typeof request.name === 'string' ? request.name : ''
        if (!providers.has(name)) return false
        const tab = validTab({
          kind: 'addon',
          name,
          bookId: request.bookId,
          code: request.code,
          title: request.title,
        })
        if (tab === null) return false
        const key = layoutKey(tab.bookId, tab.code)
        if (key === '') return false
        const live = readLayout()
        const chapter = chapterLayout(live, key)
        const pane = request.pane === 0 || request.pane === 1
          ? request.pane
          : (chapter.focus === 1 ? 1 : 0)
        writeLayout({ type: 'openTab', chapter: key, pane, tab })
        return true
      }

      /** Drop every provider and subscriber; the bridge is dead afterwards. */
      function dispose() {
        disposed = true
        providers.clear()
        listeners.clear()
      }

      return {
        version: ADDON_TABS_BRIDGE_VERSION,
        register,
        unregister,
        providerOf,
        providers: listProviders,
        subscribe,
        openTab,
        dispose,
      }
    }

    /**
     * The bridge the main plugin installed on `window`, when this build has
     * one. A host that predates the bridge (or a plain-Node render) reads null.
     * @returns {object | null} the bridge.
     */
    function addonTabsBridge() {
      if (typeof window === 'undefined' || window === null) return null
      const bridge = window[ADDON_TABS_GLOBAL]
      if (bridge === null || typeof bridge !== 'object') return null
      if (typeof bridge.providerOf !== 'function' || typeof bridge.register !== 'function') return null
      return bridge
    }

    /**
     * Look up one registered provider by tab name.
     * @param {string} name - the `<provider>:<view>` name stored on the tab.
     * @returns {object | null} the provider, or null when none is registered.
     */
    function addonProviderOf(name) {
      const bridge = addonTabsBridge()
      if (bridge === null) return null
      try {
        const provider = bridge.providerOf(name)
        return provider !== null && typeof provider === 'object' ? provider : null
      } catch {
        return null
      }
    }

    /**
     * Subscribe to provider registration changes.
     * @param {Function} listener - called when a provider registers or leaves.
     * @returns {Function} the disposer (a no-op without a bridge).
     */
    function subscribeAddonTabs(listener) {
      const bridge = addonTabsBridge()
      if (bridge === null || typeof bridge.subscribe !== 'function') return () => {}
      try {
        const off = bridge.subscribe(listener)
        return typeof off === 'function' ? off : () => {}
      } catch {
        return () => {}
      }
    }

    /**
     * Re-render a component when the add-on registry changes, so a tab restored
     * before its companion loaded picks up the provider label / page as soon as
     * the companion registers it.
     * @returns {number} a revision that changes on every registration change.
     */
    function useAddonTabRevision() {
      const [revision, setRevision] = useState(0)
      useEffect(() => subscribeAddonTabs(() => setRevision(value => value + 1)), [])
      return revision
    }

export {
  ADDON_TABS_GLOBAL,
  ADDON_TABS_BRIDGE_VERSION,
  ADDON_TAB_LABEL_MAX,
  addonLabelOf,
  normalizeAddonProvider,
  createAddonTabBridge,
  addonTabsBridge,
  addonProviderOf,
  subscribeAddonTabs,
  useAddonTabRevision,
}
