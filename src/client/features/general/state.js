/**
 * General-conversation navigation and the remembered Workspace.
 *
 * This is a module-level view state, not a second Session store: the native
 * Session list remains the authority for every conversation's data. The small
 * state here only chooses whether the general page is showing its list or one
 * retained chat and which Workspace its list is filtered to.
 *
 * @module dsh-pdf-workbench/client/features/general/state
 */
import { useEffect, useState } from '../../shared/react.js'
import { GENERAL_WORKSPACE_KEY } from '../../shared/storage-keys.js'

    /** @type {{ view: 'closed' | 'list' | 'chat', sessionId: string, workspaceId: string, newToken: number, highlightQuery: string, openAttachments: boolean, openDocumentId: string, openDocumentQuestionId: string }} */
    let generalNavigation = { view: 'closed', sessionId: '', workspaceId: '', newToken: 0, highlightQuery: '', openAttachments: false, openDocumentId: '', openDocumentQuestionId: '' }
    const generalNavListeners = new Set()
    let generalNextNewToken = 0

    /**
     * What one general chat last showed underneath its header: the active
     * question-HTML document, its question anchor, open attachment PDF tabs,
     * and whether the attachment library was open. This is page memory, not
     * session data: it survives switching the main slot to a native DSH chat
     * and back, without adding a storage key.
     * @type {Map<string, { openAttachments: boolean, openDocumentId: string, openDocumentQuestionId: string, openPdfTabs: string[], activePdfName: string, closedDocumentIds: string[] }>}
     */
    const generalChatViews = new Map()

    /** @returns {{ openAttachments: boolean, openDocumentId: string, openDocumentQuestionId: string, openPdfTabs: string[], activePdfName: string, closedDocumentIds: string[] }} a fresh default chat view. */
    function emptyGeneralChatView() {
      return { openAttachments: false, openDocumentId: '', openDocumentQuestionId: '', openPdfTabs: [], activePdfName: '', closedDocumentIds: [] }
    }

    /**
     * Keep only strings in one open-tab list, without duplicates.
     * @param {unknown} value - candidate list.
     * @returns {string[]} the clean list.
     */
    function generalViewNames(value) {
      if (!Array.isArray(value)) return []
      const seen = new Set()
      const names = []
      for (const item of value) {
        if (typeof item !== 'string' || item === '' || seen.has(item)) continue
        seen.add(item)
        names.push(item)
      }
      return names
    }

    /**
     * Normalize one remembered chat view and copy its arrays.
     * @param {object | null | undefined} value - stored or supplied view.
     * @returns {{ openAttachments: boolean, openDocumentId: string, openDocumentQuestionId: string, openPdfTabs: string[], activePdfName: string, closedDocumentIds: string[] }} the clean view.
     */
    function normalizeGeneralChatView(value) {
      const record = value !== null && value !== undefined && typeof value === 'object' ? value : {}
      const openPdfTabs = generalViewNames(record.openPdfTabs)
      return {
        openAttachments: record.openAttachments === true,
        openDocumentId: typeof record.openDocumentId === 'string' ? record.openDocumentId : '',
        openDocumentQuestionId: typeof record.openDocumentQuestionId === 'string' ? record.openDocumentQuestionId : '',
        openPdfTabs,
        activePdfName: typeof record.activePdfName === 'string' && openPdfTabs.includes(record.activePdfName) ? record.activePdfName : '',
        closedDocumentIds: generalViewNames(record.closedDocumentIds),
      }
    }

    /**
     * Read the last view shown for one general chat. A missing entry is the
     * ordinary chat tab. Callers get their own copy, safe to keep in state.
     * @param {string} sessionId - native Session id.
     * @returns {{ openAttachments: boolean, openDocumentId: string, openDocumentQuestionId: string, openPdfTabs: string[], activePdfName: string, closedDocumentIds: string[] }} the remembered view.
     */
    function readGeneralChatView(sessionId) {
      if (typeof sessionId !== 'string' || sessionId === '') return emptyGeneralChatView()
      const stored = generalChatViews.get(sessionId)
      return stored === undefined ? emptyGeneralChatView() : normalizeGeneralChatView(stored)
    }

    /**
     * Remember the view one general chat is showing, for this page's lifetime.
     * @param {string} sessionId - native Session id.
     * @param {object} view - the complete visible view snapshot.
     * @returns {void}
     */
    function rememberGeneralChatView(sessionId, view) {
      if (typeof sessionId !== 'string' || sessionId === '') return
      generalChatViews.set(sessionId, normalizeGeneralChatView(view))
    }

    /**
     * Replace the navigation snapshot and notify every mounted general page.
     * @param {object} patch - fields to change.
     * @returns {void}
     */
    function updateGeneralNavigation(patch) {
      generalNavigation = { ...generalNavigation, ...patch }
      for (const listener of [...generalNavListeners]) {
        try { listener() } catch { /* a dead component must not block navigation */ }
      }
    }

    /** @returns {string} the last Workspace id saved on this machine, or ''. */
    function readRememberedGeneralWorkspace() {
      try {
        const value = window.localStorage.getItem(GENERAL_WORKSPACE_KEY)
        return typeof value === 'string' ? value : ''
      } catch {
        return ''
      }
    }

    /**
     * Remember (or forget, for '') the selected Workspace on this machine.
     * @param {string} workspaceId - selected Workspace id.
     * @returns {void}
     */
    function rememberGeneralWorkspace(workspaceId) {
      try {
        if (typeof workspaceId === 'string' && workspaceId !== '') window.localStorage.setItem(GENERAL_WORKSPACE_KEY, workspaceId)
        else window.localStorage.removeItem(GENERAL_WORKSPACE_KEY)
      } catch {
        // Storage unavailable: the choice still lasts for this page visit.
      }
    }

    /**
     * Find the remembered Workspace in the currently known list.
     *
     * A missing entry can just mean the asynchronous Workspace list is loading
     * or temporarily unavailable. Return no selection for this render, never
     * rewrite the remembered id, so a later list can restore it.
     * @param {Array<object>} workspaces - the Workspaces known for this render.
     * @param {string} workspaceId - the remembered or navigated Workspace id.
     * @returns {object | null} the matching entry, or null until it is known.
     */
    function findGeneralWorkspace(workspaces, workspaceId) {
      if (!Array.isArray(workspaces) || typeof workspaceId !== 'string' || workspaceId === '') return null
      return workspaces.find(item => item !== null && typeof item === 'object' && String(item.id) === workspaceId) ?? null
    }

    /** Open the general store page from the shelf. */
    function openGeneral() {
      updateGeneralNavigation({
        view: 'list',
        sessionId: '',
        workspaceId: readRememberedGeneralWorkspace(),
        newToken: 0,
        highlightQuery: '',
        openAttachments: false,
        openDocumentId: '',
        openDocumentQuestionId: '',
      })
    }

    /**
     * Select a Workspace and return to its list; the choice is device-local.
     * @param {string} workspaceId - selected Workspace id.
     * @returns {void}
     */
    function chooseGeneralWorkspace(workspaceId) {
      const value = typeof workspaceId === 'string' ? workspaceId : ''
      rememberGeneralWorkspace(value)
      updateGeneralNavigation({ view: 'list', sessionId: '', workspaceId: value, highlightQuery: '', openAttachments: false, openDocumentId: '', openDocumentQuestionId: '' })
    }

    /**
     * Open one registered conversation in the plugin's main column.
     * @param {string} sessionId - native Session id.
     * @param {{ highlightQuery?: string, openAttachments?: boolean, openDocumentId?: string, openDocumentQuestionId?: string }} [options] - optional keyword, attachment panel or document hit to locate.
     * @returns {void}
     */
    function openGeneralChat(sessionId, options) {
      if (typeof sessionId !== 'string' || sessionId === '') return
      const remembered = readGeneralChatView(sessionId)
      const targeted = options !== null && options !== undefined && typeof options === 'object'
      const hint = targeted ? options : null
      const hintDocument = hint !== null && typeof hint.openDocumentId === 'string' ? hint.openDocumentId : ''
      const view = targeted
        ? {
          openAttachments: hint.openAttachments === true,
          openDocumentId: hintDocument,
          openDocumentQuestionId: hintDocument === '' || typeof hint.openDocumentQuestionId !== 'string' ? '' : hint.openDocumentQuestionId,
          openPdfTabs: remembered.openPdfTabs,
          activePdfName: '',
          closedDocumentIds: remembered.closedDocumentIds,
        }
        : remembered
      if (targeted) rememberGeneralChatView(sessionId, view)
      updateGeneralNavigation({
        view: 'chat',
        sessionId,
        highlightQuery: hint !== null && typeof hint.highlightQuery === 'string'
          ? hint.highlightQuery.trim()
          : '',
        openAttachments: view.openAttachments,
        openDocumentId: view.openDocumentId,
        openDocumentQuestionId: view.openDocumentQuestionId,
      })
    }

    /**
     * Open a new blank chat immediately; its creator replaces the empty id.
     * @returns {number} the one-shot creation token.
     */
    function startGeneralNew() {
      generalNextNewToken += 1
      updateGeneralNavigation({ view: 'chat', sessionId: '', newToken: generalNextNewToken, highlightQuery: '', openAttachments: false, openDocumentId: '', openDocumentQuestionId: '' })
      return generalNextNewToken
    }

    /**
     * Replace the pending blank only if the user is still looking at it.
     * @param {number} token - token from `startGeneralNew`.
     * @param {string} sessionId - newly created native Session id.
     * @returns {void}
     */
    function settleGeneralNew(token, sessionId) {
      if (generalNavigation.view !== 'chat' || generalNavigation.sessionId !== '' || generalNavigation.newToken !== token) return
      updateGeneralNavigation({ sessionId })
    }

    /** Return to the current Workspace's list without stopping any running answer. */
    function backToGeneralList() {
      updateGeneralNavigation({ view: 'list', sessionId: '', highlightQuery: '', openAttachments: false, openDocumentId: '', openDocumentQuestionId: '' })
    }

    /** Close the general page and reveal the shelf underneath. */
    function closeGeneral() {
      updateGeneralNavigation({ view: 'closed', sessionId: '', newToken: 0, highlightQuery: '', openAttachments: false, openDocumentId: '', openDocumentQuestionId: '' })
    }

    /**
     * Explicitly clear the selected Workspace and forget its local memory.
     * Never call this from a validity check: the list may only be loading.
     */
    function clearGeneralWorkspace() {
      rememberGeneralWorkspace('')
      updateGeneralNavigation({ view: 'list', sessionId: '', workspaceId: '', highlightQuery: '', openAttachments: false, openDocumentId: '', openDocumentQuestionId: '' })
    }

    /**
     * Subscribe a component to the general navigation snapshot.
     * @returns {{ view: 'closed' | 'list' | 'chat', sessionId: string, workspaceId: string, newToken: number, highlightQuery: string, openAttachments: boolean, openDocumentId: string, openDocumentQuestionId: string }} current state.
     */
    function useGeneralNav() {
      const [snapshot, setSnapshot] = useState(generalNavigation)
      useEffect(() => {
        const listener = () => setSnapshot(generalNavigation)
        generalNavListeners.add(listener)
        setSnapshot(generalNavigation)
        return () => { generalNavListeners.delete(listener) }
      }, [])
      return snapshot
    }

export {
  useGeneralNav,
  openGeneral,
  chooseGeneralWorkspace,
  openGeneralChat,
  startGeneralNew,
  settleGeneralNew,
  backToGeneralList,
  closeGeneral,
  clearGeneralWorkspace,
  findGeneralWorkspace,
  readRememberedGeneralWorkspace,
  rememberGeneralWorkspace,
  readGeneralChatView,
  rememberGeneralChatView,
}
