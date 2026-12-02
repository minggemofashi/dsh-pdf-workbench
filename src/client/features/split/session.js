/**
 * The split session's local memory: which sessions a split already opened, the
 * storyboard id it can resume, and the host opt-in that lets a split run in a
 * session of its own.
 * @module dsh-pdf-workbench/client/features/split/session
 */

import { sameDirectory } from '../sessions/index.js'
import { HOST_SESSION_KEY, SPLIT_SESSION_STORAGE } from '../../shared/storage-keys.js'

    /** Split-tool conversations this page visit has created or reopened. */
    const splitSessionIds = new Set()

    /**
     * Every split-tool conversation this browser remembers, for any library.
     * A split conversation carries the split preset in its composer until the
     * user sends it, so it stays "blank" and a chapter New could otherwise adopt
     * it; the preset would then look like the new chapter's prompt. No chapter
     * session may reuse one, so every library's pointer counts.
     * @returns {Set<string>} the known split session ids.
     */
    function storedSplitSessionIds() {
      try {
        const storage = window.localStorage
        for (let index = 0; index < storage.length; index += 1) {
          const key = storage.key(index)
          if (typeof key !== 'string' || !key.startsWith(SPLIT_SESSION_STORAGE)) continue
          const raw = storage.getItem(key)
          if (raw === null || raw === '') continue
          const parsed = JSON.parse(raw)
          if (parsed === null || typeof parsed !== 'object') continue
          if (typeof parsed.sessionId === 'string' && parsed.sessionId !== '') splitSessionIds.add(parsed.sessionId)
        }
      } catch {
        // storage unavailable: keep the ids this visit already saw
      }
      return splitSessionIds
    }

    /**
     * The split-tool conversation remembered for one library. Only a pointer
     * written by this version is trusted: older pointers cannot prove which
     * conversation they name, and reopening one is how the tool could land in
     * an unrelated conversation. `sessionId` alone is never enough to open.
     * @param {string} libraryId - library id.
     * @returns {{ sessionId: string, workspaceId: string, cwd: string } | null} the stored pointer.
     */
    function readStoredSplitSession(libraryId) {
      if (typeof libraryId !== 'string' || libraryId === '') return null
      try {
        const raw = window.localStorage.getItem(`${SPLIT_SESSION_STORAGE}${libraryId}`)
        if (raw === null || raw === '') return null
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object') return null
        // A pre-marker pointer is discarded, not reused: the tool then creates
        // a fresh conversation and stores a verifiable pointer instead.
        if (parsed.kind !== 'split') return null
        if (typeof parsed.sessionId !== 'string' || parsed.sessionId === '') return null
        return {
          sessionId: parsed.sessionId,
          workspaceId: typeof parsed.workspaceId === 'string' ? parsed.workspaceId : '',
          cwd: typeof parsed.cwd === 'string' ? parsed.cwd : '',
        }
      } catch {
        return null
      }
    }

    /**
     * Whether a remembered split conversation may be reopened. Four things must
     * agree: the pointer is ours (a marker), it belongs to the chosen workspace
     * and library folder, the session is not archived, and — once the catalog is
     * ready — the session still exists. Anything else creates a fresh
     * conversation instead of opening something unrelated.
     * @param {{ stored: object | null, target: { workspaceId: string } | null, list: object | null, archived: Set<string> | string[], cwd: string }} input - the pointer and the current catalog state.
     * @returns {boolean} true only when reopening is safe.
     */
    function splitSessionReusable(input) {
      const source = input === null || input === undefined ? {} : input
      const stored = source.stored
      if (stored === null || stored === undefined) return false
      if (typeof stored.sessionId !== 'string' || stored.sessionId === '') return false
      const target = source.target
      if (target === null || target === undefined || typeof target.workspaceId !== 'string' || target.workspaceId === '') return false
      if (stored.workspaceId !== target.workspaceId) return false
      // A pointer from another library folder is not this library's conversation.
      const storedDir = typeof stored.cwd === 'string' ? stored.cwd : ''
      const currentDir = typeof source.cwd === 'string' ? source.cwd : ''
      if (storedDir !== '' && currentDir !== '' && !sameDirectory(storedDir, currentDir)) return false
      const archived = source.archived
      if (archived instanceof Set
        ? archived.has(stored.sessionId)
        : Array.isArray(archived) && archived.includes(stored.sessionId)) return false
      const list = source.list
      if (list !== null && list !== undefined && list.phase === 'ready') {
        const row = list.byId === null || list.byId === undefined ? undefined : list.byId[stored.sessionId]
        if (row === undefined) return false
      }
      return true
    }

    /**
     * Forget one library's split conversation, so the next click creates one
     * instead of retrying a session that could not be opened.
     * @param {string} libraryId - library id.
     * @returns {void}
     */
    function clearStoredSplitSession(libraryId) {
      if (typeof libraryId !== 'string' || libraryId === '') return
      try {
        window.localStorage.removeItem(`${SPLIT_SESSION_STORAGE}${libraryId}`)
      } catch {
        // storage unavailable: nothing was remembered anyway
      }
    }

    /**
     * Remember the split-tool conversation of one library. The pointer carries
     * its own kind and library folder so a later click can prove it names this
     * library's conversation before reopening anything.
     * @param {string} libraryId - library id.
     * @param {string} sessionId - the conversation.
     * @param {string} workspaceId - its workspace.
     * @param {string} [cwd] - the library folder the conversation serves.
     * @returns {void}
     */
    function writeStoredSplitSession(libraryId, sessionId, workspaceId, cwd) {
      if (typeof libraryId !== 'string' || libraryId === '' || typeof sessionId !== 'string' || sessionId === '') return
      // Remember it even when storage is unavailable: this visit must not reuse it.
      splitSessionIds.add(sessionId)
      try {
        window.localStorage.setItem(`${SPLIT_SESSION_STORAGE}${libraryId}`, JSON.stringify({
          kind: 'split',
          sessionId,
          workspaceId,
          cwd: typeof cwd === 'string' ? cwd : '',
        }))
      } catch {
        // storage unavailable
      }
    }

export {
  splitSessionIds,
  storedSplitSessionIds,
  readStoredSplitSession,
  clearStoredSplitSession,
  writeStoredSplitSession,
  splitSessionReusable,
}
