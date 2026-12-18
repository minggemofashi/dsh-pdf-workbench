/**
 * Host sessions and workspaces: the Client workspace service, the archived-id
 * set the reader hides, and the right column's panel requests (`pendingDesk*`
 * plus the listeners both directions wait on).
 * @module dsh-pdf-workbench/client/features/sessions/host
 */

import { request } from '../../shared/api.js'
import { clientContext } from '../../shared/plugin-context.js'
import { useEffect, useState } from '../../shared/react.js'
import { trace } from '../../shared/trace.js'

    const PANEL_ID = 'pdfdesk'

    /** The Client workspace service captured by `apply` (archive state and archiving). */
    let workspacesServiceCache = null

    /** Shared empty set so an unavailable workspace service does not allocate per render. */
    const NO_IDS = new Set()

    /**
     * Resolve the Client workspace service lazily.
     * @returns {object | null} the service, when available.
     */
    function workspacesService() {
      if (workspacesServiceCache === null && clientContext !== null) {
        workspacesServiceCache = clientContext.get('workspaces') ?? null
      }
      return workspacesServiceCache
    }

    /**
     * Subscribe to the durable archive set, so archived sessions vanish from
     * the chapter lists the way they vanish from the sidebar.
     * @returns {Set<string>} archived session ids.
     */
    function useArchivedIds() {
      const read = () => {
        const service = workspacesService()
        if (service === null || service.list === undefined) return NO_IDS
        return new Set(service.list.getSnapshot().archivedSessionIds ?? [])
      }
      const [ids, setIds] = useState(read)
      useEffect(() => {
        let cancelled = false
        let unsubscribe = null
        let timer = null
        let attempts = 0
        const attach = () => {
          if (cancelled) return
          const service = workspacesService()
          if (service === null || service.list === undefined) {
            attempts += 1
            if (attempts <= 20) timer = setTimeout(attach, 500)
            return
          }
          setIds(new Set(service.list.getSnapshot().archivedSessionIds ?? []))
          unsubscribe = service.list.subscribe(() => {
            setIds(new Set(service.list.getSnapshot().archivedSessionIds ?? []))
          })
        }
        attach()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
          if (unsubscribe !== null) unsubscribe()
        }
      }, [])
      return ids
    }

    /**
     * Subscribe to the durable native pin order. General conversations use the
     * same pin set as the DSH sidebar so pinned state stays shared.
     * @returns {Set<string>} pinned session ids (newest pin first in the service).
     */
    function usePinnedIds() {
      const read = () => {
        const service = workspacesService()
        if (service === null || service.list === undefined) return NO_IDS
        return new Set(service.list.getSnapshot().pinnedSessionIds ?? [])
      }
      const [ids, setIds] = useState(read)
      useEffect(() => {
        let cancelled = false
        let unsubscribe = null
        let timer = null
        let attempts = 0
        const attach = () => {
          if (cancelled) return
          const service = workspacesService()
          if (service === null || service.list === undefined) {
            attempts += 1
            if (attempts <= 20) timer = setTimeout(attach, 500)
            return
          }
          setIds(new Set(service.list.getSnapshot().pinnedSessionIds ?? []))
          unsubscribe = service.list.subscribe(() => {
            setIds(new Set(service.list.getSnapshot().pinnedSessionIds ?? []))
          })
        }
        attach()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
          if (unsubscribe !== null) unsubscribe()
        }
      }, [])
      return ids
    }

    /**
     * Open a Session in the host Conversation, leaving the workbench. An empty
     * or malformed id is refused here: handing it to the host would reveal
     * whatever conversation is current, which reads as "an unrelated session".
     * @param {string} sessionId - target Session.
     * @returns {boolean} false when the id is unusable, the workspace service is unavailable, or opening threw.
     */
    function openHostSession(sessionId) {
      if (typeof sessionId !== 'string' || sessionId === '') return false
      const uiWorkspace = clientContext === null ? null : clientContext.get('uiWorkspace')
      if (uiWorkspace === null || uiWorkspace === undefined || typeof uiWorkspace.openSession !== 'function') return false
      try {
        uiWorkspace.openSession(sessionId)
      } catch {
        return false
      }
      return true
    }

    /** A chapter the side preview asked the page to open; the page consumes it on mount. */
    let pendingDeskOpen = null

    const deskOpenListeners = new Set()

    /**
     * Ask for a chapter's reader page, switching the main panel back to the workbench.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {number} [page] - 1-based page.
     * @param {string} [blankId] - a blank sheet to open beside the PDF once the page is up.
     * @returns {void}
     */
    function requestDeskOpen(bookId, code, page, blankId) {
      const layout = clientContext === null ? null : clientContext.get('layout')
      if (layout !== null && layout !== undefined && typeof layout.selectPanel === 'function') {
        try {
          layout.selectPanel(PANEL_ID)
        } catch (error) {
          // The panel is not registered yet; the request below still reaches a
          // mounted page, and the click can simply be repeated.
          trace('side', 'selectPanel failed', String(error))
        }
      }
      const target = { bookId, code, page, blankId: typeof blankId === 'string' ? blankId : '' }
      pendingDeskOpen = target
      const listeners = [...deskOpenListeners]
      listeners.forEach(listener => {
        try {
          listener(target)
        } catch (error) {
          trace('side', 'desk open failed', String(error))
        }
      })
    }

    /** A chapter session the side preview asked the page to resume or create. */
    let pendingDeskSession = null

    const deskSessionListeners = new Set()

    /**
     * Ask for a chapter's 提取/答疑/习题 conversation. The workbench owns session
     * creation (title, outline, workspace), so the request goes through it; the
     * panel is switched first because its page must be mounted to answer.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} mode - which conversation (`general` / `qa` / `exercise`, or an older mode id).
     * @returns {void}
     */
    function requestDeskSession(bookId, code, mode) {
      const layout = clientContext === null ? null : clientContext.get('layout')
      if (layout !== null && layout !== undefined && typeof layout.selectPanel === 'function') {
        try {
          layout.selectPanel(PANEL_ID)
        } catch (error) {
          trace('side', 'selectPanel failed', String(error))
        }
      }
      const target = { bookId, code, mode }
      pendingDeskSession = target
      const listeners = [...deskSessionListeners]
      listeners.forEach(listener => {
        try {
          listener(target)
        } catch (error) {
          trace('side', 'session request failed', String(error))
        }
      })
    }

    /**
     * Clear the pending 在工作台打开 request once the page has replayed it.
     * The pending value lives here, so the replay goes through this setter
     * (imports are immutable).
     * @param {object | null} value - the target, or null once delivered.
     * @returns {void}
     */
    function setPendingDeskOpen(value) {
      pendingDeskOpen = value
    }

    /**
     * Clear the pending 跳到会话 request once the page has replayed it.
     * @param {object | null} value - the target, or null once delivered.
     * @returns {void}
     */
    function setPendingDeskSession(value) {
      pendingDeskSession = value
    }

export {
  PANEL_ID,
  NO_IDS,
  workspacesService,
  useArchivedIds,
  usePinnedIds,
  openHostSession,
  pendingDeskOpen,
  deskOpenListeners,
  requestDeskOpen,
  pendingDeskSession,
  deskSessionListeners,
  requestDeskSession,
  setPendingDeskOpen,
  setPendingDeskSession,
}
