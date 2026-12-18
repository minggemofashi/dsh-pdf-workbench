/**
 * Management verbs for general conversations (G2).
 *
 * Pin / archive state lives in DSH's native Workspace service, so the plugin
 * list and the native sidebar stay in sync. Trash is a plugin-only recyclable
 * marker in the general registry plus the native archive flag: the browser
 * hides it in both places and restores the pair together. Clearing the plugin
 * trash removes registry tags only; DSH exposes no public session-log delete
 * here, and the native archived Sessions/files are deliberately not touched.
 *
 * @module dsh-pdf-workbench/client/features/general/actions
 */
import { workspacesService } from '../sessions/host.js'
import { renameSession } from '../sessions/index.js'
import { sessionService } from '../sessions/state.js'
import { clientContext } from '../../shared/plugin-context.js'
import { trace } from '../../shared/trace.js'
import { clearGeneralTrash, registerGeneralSession } from './model.js'

    const GENERAL_PROMOTION_WAIT_MS = 3000
    const GENERAL_PROMOTION_POLL_MS = 50
    const GENERAL_PROMOTION_UNPIN_ATTEMPTS = 4

    /**
     * Whether the native snapshots know a freshly created Session: its
     * Workspace account contains it and the native Session list has its row.
     * Pinning before that would write a saved order without the Session's
     * Workspace account, so the promotion waits for both.
     * @param {object | null | undefined} workspaces - native Workspace service.
     * @param {object | null | undefined} sessions - native Session service.
     * @param {string} sessionId - freshly created Session id.
     * @returns {boolean} true when pin can account for the Session.
     */
    function generalPromotionReady(workspaces, sessions, sessionId) {
      try {
        const workspaceSnapshot = workspaces !== null && workspaces !== undefined ? workspaces.list.getSnapshot() : null
        const known = workspaceSnapshot !== null && workspaceSnapshot !== undefined
          && Array.isArray(workspaceSnapshot.items)
          && workspaceSnapshot.items.some(item => item !== null && item !== undefined
            && Array.isArray(item.sessionIds) && item.sessionIds.includes(sessionId))
        const sessionSnapshot = sessions !== null && sessions !== undefined ? sessions.list.getSnapshot() : null
        return known && sessionSnapshot !== null && sessionSnapshot !== undefined
          && sessionSnapshot.byId !== null && sessionSnapshot.byId !== undefined
          && sessionSnapshot.byId[sessionId] !== undefined
      } catch {
        return false
      }
    }

    /**
     * Move a freshly created general Session to the front of DSH's saved
     * manual sidebar order without keeping it pinned.
     *
     * General chats are created through the Session service directly, so they
     * never become the native current blank that the Workspace browser writes
     * to the front of its manual order. `uiWorkspace.pinSession` makes that
     * public ordering write (it reconciles the saved orders from the Host
     * snapshots), and `unpinSession` drops only the Host pin, leaving the saved
     * position. Both lists can lag the create response; wait for them and
     * retry the cleanup. This is cosmetic: every failure is traced and never
     * throws into (or delays) the chat creation that called it.
     * @param {string} sessionId - newly created native Session id.
     * @param {{ uiWorkspace?: object | null, workspaces?: object | null, sessions?: object | null, waitMs?: number, pollMs?: number }} [options] - injectable services and bounded timing for tests.
     * @returns {Promise<boolean>} true only when the pin and its cleanup both completed.
     */
    async function promoteNewGeneralSession(sessionId, options = {}) {
      if (typeof sessionId !== 'string' || sessionId === '') return false
      const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
      const report = message => trace('general', message, sessionId)
      try {
        const uiWorkspace = options.uiWorkspace !== undefined
          ? options.uiWorkspace
          : (clientContext === null ? null : clientContext.get('uiWorkspace'))
        if (uiWorkspace === null || uiWorkspace === undefined
          || typeof uiWorkspace.pinSession !== 'function' || typeof uiWorkspace.unpinSession !== 'function') {
          report('sidebar promotion skipped: uiWorkspace unavailable')
          return false
        }
        const workspaces = options.workspaces !== undefined ? options.workspaces : workspacesService()
        const sessions = options.sessions !== undefined ? options.sessions : sessionService()
        const waitMs = Number.isFinite(options.waitMs) ? Math.max(0, options.waitMs) : GENERAL_PROMOTION_WAIT_MS
        const pollMs = Number.isFinite(options.pollMs) ? Math.max(1, options.pollMs) : GENERAL_PROMOTION_POLL_MS
        const deadline = Date.now() + waitMs
        while (!generalPromotionReady(workspaces, sessions, sessionId)) {
          if (Date.now() >= deadline) {
            report('sidebar promotion skipped: native lists not ready')
            return false
          }
          await pause(Math.min(pollMs, Math.max(1, deadline - Date.now())))
        }
        let pinned = false
        try {
          await uiWorkspace.pinSession(sessionId)
          pinned = true
        } catch (reason) {
          report(`sidebar promotion pin failed: ${String(reason)}`)
        }
        // Always remove the pin after attempting it: a rejected pin may still
        // have committed on the Host, and a freshly created Session was not
        // pinned by the user beforehand. Retry so a failed unpin cannot leave
        // an unwanted permanent pin in the native sidebar.
        let unpinned = false
        for (let attempt = 1; attempt <= GENERAL_PROMOTION_UNPIN_ATTEMPTS && !unpinned; attempt += 1) {
          try {
            await uiWorkspace.unpinSession(sessionId)
            unpinned = true
          } catch (reason) {
            report(`sidebar promotion unpin failed (${attempt}/${GENERAL_PROMOTION_UNPIN_ATTEMPTS}): ${String(reason)}`)
            if (attempt < GENERAL_PROMOTION_UNPIN_ATTEMPTS) await pause(pollMs)
          }
        }
        return pinned && unpinned
      } catch (reason) {
        report(`sidebar promotion failed: ${String(reason)}`)
        return false
      }
    }

    /**
     * Resolve the native Workspace service for a management action.
     * @returns {object} service.
     */
    function generalWorkspaceActions() {
      const service = workspacesService()
      if (service === null || service === undefined) throw new Error('workspace service unavailable')
      return service
    }

    /** Ask the native Session list to refresh after a management mutation. */
    async function refreshGeneralNativeList() {
      const service = sessionService()
      if (service !== null && service !== undefined && typeof service.refresh === 'function') {
        try { await service.refresh() } catch { /* the Session list stream will catch up */ }
      }
    }

    /**
     * Pin or unpin a Session through the native Workspace projection.
     * @param {string} sessionId - native Session id.
     * @param {boolean} pinned - wanted state.
     * @returns {Promise<void>} after the native mutation.
     */
    async function setGeneralPinned(sessionId, pinned) {
      const service = generalWorkspaceActions()
      if (pinned === true) {
        if (typeof service.pinSession !== 'function') throw new Error('pinSession unavailable')
        await service.pinSession(sessionId)
      } else {
        if (typeof service.unpinSession !== 'function') throw new Error('unpinSession unavailable')
        await service.unpinSession(sessionId)
      }
      await refreshGeneralNativeList()
    }

    /**
     * Archive a Session through the native Workspace service. It disappears
     * from the active general list and the native sidebar, remaining visible
     * in this plugin's archived tab for restore.
     * @param {string} sessionId - native Session id.
     * @returns {Promise<void>} after the native mutation.
     */
    async function archiveGeneralSession(sessionId) {
      const service = generalWorkspaceActions()
      if (typeof service.archiveSession !== 'function') throw new Error('archiveSession unavailable')
      await service.archiveSession(sessionId)
      await refreshGeneralNativeList()
    }

    /**
     * Undo a native archive.
     * @param {string} sessionId - native Session id.
     * @returns {Promise<void>} after the native mutation.
     */
    async function unarchiveGeneralSession(sessionId) {
      const service = generalWorkspaceActions()
      if (typeof service.unarchiveSession !== 'function') throw new Error('unarchiveSession unavailable')
      await service.unarchiveSession(sessionId)
      await refreshGeneralNativeList()
    }

    /**
     * Move one Session into the plugin recycle bin.
     *
     * The native archive call comes first so the DSH sidebar hides it at the
     * same time; the plugin tag is the durable trash timestamp. If tagging
     * fails, a Session that was active before is unarchived best-effort.
     * Running work is stopped only for a delete (`stopActivity:true`), which
     * is the "delete to trash" intent; plain archive never silently stops a
     * running answer.
     * @param {string} sessionId - native Session id.
     * @param {{ wasArchived?: boolean }} [options] - whether it was already in the native archive.
     * @returns {Promise<object | null>} updated plugin entry.
     */
    async function trashGeneralSession(sessionId, options = {}) {
      const service = generalWorkspaceActions()
      const wasArchived = options.wasArchived === true
      if (!wasArchived) {
        if (typeof service.archiveSession !== 'function') throw new Error('archiveSession unavailable')
        await service.archiveSession(sessionId, { stopActivity: true })
      }
      let entry
      try {
        entry = await registerGeneralSession({ sessionId, trashedAt: Date.now() })
      } catch (error) {
        if (!wasArchived && typeof service.unarchiveSession === 'function') {
          try { await service.unarchiveSession(sessionId) } catch { /* keep the original error */ }
        }
        throw error
      }
      await refreshGeneralNativeList()
      return entry
    }

    /**
     * Restore a trashed Session: bring the native archive state back and clear
     * the plugin trash timestamp together. If the registry write fails after
     * the native unarchive, re-archive best-effort so the Session does not leak
     * into the native sidebar while still marked trashed here.
     * @param {string} sessionId - native Session id.
     * @returns {Promise<object | null>} updated plugin entry.
     */
    async function restoreGeneralSession(sessionId) {
      const service = generalWorkspaceActions()
      if (typeof service.unarchiveSession !== 'function') throw new Error('unarchiveSession unavailable')
      await service.unarchiveSession(sessionId)
      let entry
      try {
        entry = await registerGeneralSession({ sessionId, trashedAt: null })
      } catch (error) {
        if (typeof service.archiveSession === 'function') {
          try { await service.archiveSession(sessionId) } catch { /* keep the original error */ }
        }
        throw error
      }
      await refreshGeneralNativeList()
      return entry
    }

    /**
     * Clear the plugin recycle bin for one Workspace (registry tags only).
     * @param {string} workspaceId - selected Workspace.
     * @returns {Promise<{ removed: number }>} plugin rows removed.
     */
    async function clearGeneralTrashForWorkspace(workspaceId) {
      const result = await clearGeneralTrash(workspaceId)
      await refreshGeneralNativeList()
      return result
    }

    /**
     * Rename a Session through the native Session face and refresh its list row.
     * @param {string} sessionId - native Session id.
     * @param {string} title - new title.
     * @returns {Promise<void>} completion.
     */
    async function renameGeneralSession(sessionId, title) {
      await renameSession(sessionId, title)
      await refreshGeneralNativeList()
    }

export {
  promoteNewGeneralSession,
  setGeneralPinned,
  archiveGeneralSession,
  unarchiveGeneralSession,
  trashGeneralSession,
  restoreGeneralSession,
  clearGeneralTrashForWorkspace,
  renameGeneralSession,
}
