/**
 * The plugin body: dictionaries, the stylesheet, the sidebar entry, the page,
 * the journal bridge and the right column's shared menu. Everything the DSH
 * client sees of this bundle is registered here.
 * @module dsh-pdf-workbench/client/app/plugin
 */

import { CSS } from './theme.js'
import { WorkbenchRoot } from './workbench.js'
import { requestDeskSettings } from './settings-request.js'
import { JournalBridge } from '../features/journal/journal.js'
import { startReadingPresence } from '../features/reader/presence.js'
import { ADDON_TABS_GLOBAL, createAddonTabBridge } from '../features/workspace/addon-registry.js'
import { PANEL_ID } from '../features/sessions/host.js'
import { setSessionsService } from '../features/sessions/state.js'
import { DeskIcon } from '../features/shell/chrome.js'
import { bindLocale, en, format, zh } from '../shared/locale.js'
import { setClientContext } from '../shared/plugin-context.js'
import { SIDE_MENU_KIND, setSideMenuReady, sideMenuProviderOf, sideMenuReady } from '../shared/side-panel.js'
import { trace, traceRing } from '../shared/trace.js'

    /**
     * The browser window with this plugin's two debug bridges. The offline
     * checker has no DSH client types, so the bridges are declared here.
     * @typedef {Window & {
     *   __pdfdeskTrace?: string[],
     *   pdfdeskOpenSettings?: (tab?: string) => void,
     *   __pdfdeskAddonTabs?: ReturnType<typeof createAddonTabBridge>,
     * }} PdfDeskWindow
     */

    const NS = 'pdfDesk'

    /**
     * Contribute the right column's shared actions. The column's own tab preview
     * is retired (2026-12-13): this bundle registers no tab type and no
     * `sidebar.right.pane.tab` body any more, so the column shows the host's own
     * file preview. What remains is the one shared menu contribution the column
     * and a split pane both resolve their rows through.
     * @param {import('@deepseek-ai/cordis').Context} ctx - client root context.
     * @returns {void}
     */
    function registerSidePreview(ctx) {
      // The preview's rows live in the shared context menu, contributed once for
      // the whole target kind; a host without that menu keeps its own rows.
      const menusUp = host => {
        if (sideMenuReady) return true
        const menus = typeof host.get === 'function' ? host.get('contextMenus') : undefined
        if (menus === null || menus === undefined || typeof menus.register !== 'function') return false
        host.effect(() => menus.register({
          id: 'math-desk-side',
          target: SIDE_MENU_KIND,
          order: 20,
          resolve: target => {
            // A split pane adds its own `key`, so two panes on one chapter
            // resolve to their own actions; a keyless target falls back to the
            // chapter's provider.
            const provider = sideMenuProviderOf(target)
            return provider === null ? [] : provider()
          },
        }), 'pdfdesk: side menu')
        setSideMenuReady(true)
        trace('side', 'menu contribution registered')
        return true
      }
      // Take it now when the menu service is already up, and again when it arrives.
      const menusHere = menusUp(ctx)
      if (!menusHere && typeof ctx.inject === 'function') {
        try {
          ctx.inject(['contextMenus'], host => { menusUp(host) })
        } catch (error) {
          trace('side', 'menu inject failed', String(error))
        }
      }
    }

    /**
     * Browser plugin body: copy, the sidebar entry, and the page.
     * @param {import('@deepseek-ai/cordis').Context} ctx - client root context.
     * @returns {void}
     */
    function apply(ctx) {
      setClientContext(ctx)
      if (typeof window !== 'undefined') /** @type {PdfDeskWindow} */ (window).__pdfdeskTrace = traceRing
      bindLocale(ctx.get('locale') ?? null, NS)
      setSessionsService(ctx.get('sessions') ?? null)
      ctx.effect(() => {
        const disposers = []
        disposers.push(ctx.locale.register(NS, 'zh', zh))
        disposers.push(ctx.locale.register(NS, 'en', en))
        return () => { for (const dispose of disposers) dispose() }
      }, 'pdfdesk: dictionaries')

      // The right column's preview is visible while this page is not mounted, so
      // the stylesheet lives in the document head for the plugin's lifetime; the
      // page keeps its own copy for the frames before this effect runs.
      ctx.effect(() => {
        if (typeof document === 'undefined' || document.head === undefined) return () => {}
        const style = document.createElement('style')
        style.dataset.pdfdesk = 'stylesheet'
        style.textContent = CSS
        document.head.appendChild(style)
        return () => { style.remove() }
      }, 'pdfdesk: stylesheet')

      // The pomodoro capsule (another bundle) calls this from any page; switch
      // the main panel back to the PDF workbench first, then open Settings on
      // the requested tab. The workbench consumes a request that arrived while
      // it was still mounting.
      ctx.effect(() => {
        if (typeof window === 'undefined') return () => {}
        const win = /** @type {PdfDeskWindow} */ (window)
        const bridge = tab => { requestDeskSettings(tab) }
        win.pdfdeskOpenSettings = bridge
        return () => {
          if (win.pdfdeskOpenSettings === bridge) delete win.pdfdeskOpenSettings
        }
      }, 'pdfdesk: settings bridge')

      // The optional companions' tab bridge (D3, 2026-12-19): a companion
      // client plugin registers its provider on this object and the workspace
      // renders its page from the provider's `urlOf`. The workbench hard-codes
      // no companion name or route. Removed with the plugin, so a reloaded
      // bundle never sees a dead registry.
      ctx.effect(() => {
        if (typeof window === 'undefined') return () => {}
        const win = /** @type {PdfDeskWindow} */ (window)
        const bridge = createAddonTabBridge()
        win[ADDON_TABS_GLOBAL] = bridge
        return () => {
          if (win[ADDON_TABS_GLOBAL] === bridge) delete win[ADDON_TABS_GLOBAL]
          bridge.dispose()
        }
      }, 'pdfdesk: addon tabs bridge')

      ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 30,
        label: () => format('navLabel'),
      }, DeskIcon)), 'pdfdesk: sidebar entry')

      ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
      }, WorkbenchRoot)), 'pdfdesk: page')

      // Today's 感悟 seat: it must exist on every page, because the pomodoro
      // capsule (another bundle) can open the journal from anywhere.
      ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'pdfdesk-journal',
        order: 45,
      }, JournalBridge)), 'pdfdesk: journal bridge')

      // The right column's shared menu contribution. It is optional wiring: a
      // build without that menu service keeps its own rows.
      try {
        registerSidePreview(ctx)
      } catch (error) {
        trace('side', 'registration failed', String(error))
      }

      // Reading presence: while the right column shows a chapter PDF (our own
      // preview or the host's file viewer) the study clock should count reading,
      // even when nothing of this plugin is mounted in that tab.
      // The feature types the returned disposer as `Function`; narrow it here
      // rather than widening the feature's export.
      ctx.effect(() => startReadingPresence(), 'pdfdesk: reading presence')
    }

export {
  NS,
  apply,
  registerSidePreview,
}
