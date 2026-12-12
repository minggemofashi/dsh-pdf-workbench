/**
 * The plugin body: dictionaries, the stylesheet, the sidebar entry, the page,
 * the journal bridge, the concept action and the right column's chapter tab.
 * Everything the DSH client sees of this bundle is registered here.
 * @module dsh-pdf-workbench/client/app/plugin
 */

import { CSS } from './theme.js'
import { WorkbenchRoot } from './workbench.js'
import { requestDeskSettings } from './settings-request.js'
import { ConceptAction } from '../features/concepts/concepts.js'
import { JournalBridge } from '../features/journal/journal.js'
import { BlankSideTitle, BlankSideView } from '../features/blanks/blanks.js'
import { SideTitle } from '../features/reader/chrome.js'
import { SidePdfView } from '../features/reader/side.js'
import { startReadingPresence } from '../features/reader/presence.js'
import { PANEL_ID } from '../features/sessions/host.js'
import { setSessionsService } from '../features/sessions/state.js'
import { DeskIcon } from '../features/shell/chrome.js'
import { bindLocale, en, format, zh } from '../shared/locale.js'
import { setClientContext } from '../shared/plugin-context.js'
import { SIDE_ADDRESS, SIDE_BLANK_ADDRESS, SIDE_BLANK_TAB_ID, SIDE_BLANK_TAB_KIND, SIDE_MENU_KIND, SIDE_TAB_ID, SIDE_TAB_KIND, blankSideTarget, setSideMenuReady, setSideTabsReady, sideMenuProviderOf, sideMenuReady, sideTabsReady, sideTarget } from '../shared/side-panel.js'
import { trace, traceRing } from '../shared/trace.js'

    /**
     * The browser window with this plugin's two debug bridges. The offline
     * checker has no DSH client types, so the bridges are declared here.
     * @typedef {Window & {
     *   __pdfdeskTrace?: string[],
     *   pdfdeskOpenSettings?: (tab?: string) => void,
     * }} PdfDeskWindow
     */

    const NS = 'pdfDesk'

    /**
     * Contribute the side preview: a tab type that claims math desk chapter
     * addresses, its body, and its chip title. A build without the right column
     * never calls back, and the reader keeps opening the plain file tab.
     * @param {import('@deepseek-ai/cordis').Context} ctx - client root context.
     * @returns {void}
     */
    function registerSidePreview(ctx) {
      const start = scope => {
        if (sideTabsReady) return
        // The slot service must be read as a property so the registration's
        // effect lands in this scope's fiber; the tab registry is a plain object
        // whose own disposer we keep instead.
        const tabs = typeof scope.get === 'function' ? scope.get('sidebarRightTabs') : undefined
        if (tabs === null || tabs === undefined) return
        const slots = scope.slots
        if (slots === null || slots === undefined) return
        scope.effect(() => tabs.register({
          id: SIDE_TAB_ID,
          kind: SIDE_TAB_KIND,
          patterns: [`${SIDE_ADDRESS}**`],
          keepMounted: true,
          title: address => {
            const target = sideTarget(address)
            return target === null
              ? format('sideForeign')
              : format('sideTabTitle', { book: target.bookId, code: target.code })
          },
        }), 'pdfdesk: side preview type')
        scope.effect(() => slots.inject('sidebar.right.pane.tab', () => slots.register({
          name: 'sidebar.right.pane.tab',
          key: SIDE_TAB_ID,
        }, SidePdfView)), 'pdfdesk: side preview body')
        scope.effect(() => slots.inject('sidebar.right.pane.tab.title', () => slots.register({
          name: 'sidebar.right.pane.tab.title',
          key: SIDE_TAB_ID,
        }, SideTitle)), 'pdfdesk: side preview title')
        // Blank sheets use their own tab kind: no PDF is fetched for them, and
        // the same editor that the modal shows renders inline here.
        scope.effect(() => tabs.register({
          id: SIDE_BLANK_TAB_ID,
          kind: SIDE_BLANK_TAB_KIND,
          patterns: [`${SIDE_BLANK_ADDRESS}**`],
          keepMounted: true,
          title: address => (blankSideTarget(address) === null ? format('sideForeign') : format('blankTitle')),
        }), 'pdfdesk: blank side type')
        scope.effect(() => slots.inject('sidebar.right.pane.tab', () => slots.register({
          name: 'sidebar.right.pane.tab',
          key: SIDE_BLANK_TAB_ID,
        }, BlankSideView)), 'pdfdesk: blank side body')
        scope.effect(() => slots.inject('sidebar.right.pane.tab.title', () => slots.register({
          name: 'sidebar.right.pane.tab.title',
          key: SIDE_BLANK_TAB_ID,
        }, BlankSideTitle)), 'pdfdesk: blank side title')
        setSideTabsReady(true)
        trace('side', 'tab type registered')
        // The preview's actions live in the shared context menu, contributed once
        // for the whole target kind; a build without that menu still previews.
        const menusUp = host => {
          if (sideMenuReady) return true
          const menus = typeof host.get === 'function' ? host.get('contextMenus') : undefined
          if (menus === null || menus === undefined || typeof menus.register !== 'function') return false
          host.effect(() => menus.register({
            id: 'math-desk-side',
            target: SIDE_MENU_KIND,
            order: 20,
            resolve: target => {
              // The right column targets a chapter; a split pane adds its own
              // `key`, so two panes on one chapter resolve to their own actions.
              const provider = sideMenuProviderOf(target)
              return provider === null ? [] : provider()
            },
          }), 'pdfdesk: side menu')
          setSideMenuReady(true)
          trace('side', 'menu contribution registered')
          return true
        }
        const menusHere = menusUp(scope)
        if (!menusHere && typeof ctx.inject === 'function') {
          try {
            ctx.inject(['contextMenus'], host => { menusUp(host) })
          } catch (error) {
            trace('side', 'menu inject failed', String(error))
          }
        }
      }
      // Take it now when the column is already up, and again when it arrives.
      start(ctx)
      if (typeof ctx.inject === 'function') {
        try {
          ctx.inject(['sidebarRightTabs', 'slots'], start)
        } catch (error) {
          trace('side', 'inject failed', String(error))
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

      // The「懂了吗」row sits on every finished answer; it hides itself until the
      // answer has fresh concept marks, and each concept carries its own ✔ / ×.
      ctx.effect(() => ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register({
        name: 'conversation.chat.assistant-actions',
        id: 'pdfdesk-concepts',
        order: 60,
        label: () => format('conceptUnderstood'),
      }, ConceptAction)), 'pdfdesk: concept action')

      // The right column's chapter tab. It is optional wiring: without that
      // column the reader keeps opening the plain file tab instead.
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
