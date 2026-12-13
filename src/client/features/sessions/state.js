/**
 * Session bookkeeping: the title format, the mode word, the answer tier and
 * the host session list.
 *
 * A chapter conversation's title carries its code and mode (`【123】提取 c01`),
 * so parsing it back is the only way an old session finds its chapter; the same
 * helpers serve the settings' Q&A tab and the session panel.
 * @module dsh-pdf-workbench/client/features/sessions/state
 */

import { useEffect, useState } from '../../shared/react.js'
import { clientContext } from '../../shared/plugin-context.js'
import { KNOWN_TIERS } from '../../shared/session-modes.js'
import { SESSION_TIER_PREFIX } from '../../shared/storage-keys.js'

    /**
     * The answer tier chosen for one session, or '' when it never had one.
     * @param {string} sessionId - the session.
     * @returns {string} one of `KNOWN_TIERS` (an old record still has one), or ''.
     */
    function readSessionTier(sessionId) {
      try {
        const value = window.localStorage.getItem(`${SESSION_TIER_PREFIX}${sessionId}`) ?? ''
        return KNOWN_TIERS.includes(value) ? value : ''
      } catch {
        return ''
      }
    }

    /** A workbench session title: `[<book> cNN] <mode>`, half- or full-width brackets. */
    const SESSION_TITLE = /^[\[【](.+?)[\s\u3000]+(c\d{2,3})[\]】][\s\u3000]*(.+?)[\s\u3000]*$/i

    /** Mode word (Chinese canonical, English alias) → mode key; tolerant of a suffix such as `答疑（续）`. */
    const MODE_OF = [
      ['会话', 'general'],
      ['提取', 'extract'],
      ['答疑', 'qa'],
      ['习题', 'exercise'],
      ['导读', 'guide'],
      ['general', 'general'],
      ['extract', 'extract'],
      ['qa', 'qa'],
      ['exercise', 'exercise'],
      ['guide', 'guide'],
    ]

    /**
     * Map a title's mode text to a mode key.
     * @param {string} text - the text after the code.
     * @returns {string | null} the mode key, or null when it names no known mode.
     */
    function modeOf(text) {
      const value = String(text).trim().toLowerCase()
      for (const [word, mode] of MODE_OF) {
        if (value.startsWith(word)) return mode
      }
      return null
    }

    /** The Client Session service captured by `apply`. */
    /** The cached `sessions` service; `apply` parks it once. */
    let sessionsService = null

    /**
     * Park the `sessions` service the client root handed over.
     * @param {object | null} service - the host's sessions service, or null.
     * @returns {void}
     */
    function setSessionsService(service) {
      sessionsService = service
    }

    /**
     * Resolve the Client Session service lazily: it is a `reflect.provide`
     * service, so ordering it with `inject` is not something a plugin should
     * rely on.
     * @returns {object | null} the service, when available.
     */
    function sessionService() {
      if (sessionsService === null && clientContext !== null) {
        sessionsService = clientContext.get('sessions') ?? null
      }
      return sessionsService
    }

    /**
     * Subscribe the page to the Client Session list.
     * @returns {object | null} the current `SessionListState`, or null before the service is ready.
     */
    function useSessionList() {
      const read = () => {
        const service = sessionService()
        return service === null || service.list === undefined ? null : service.list.getSnapshot()
      }
      const [snapshot, setSnapshot] = useState(read)
      useEffect(() => {
        let cancelled = false
        let unsubscribe = null
        let timer = null
        let attempts = 0
        // The service is reflect-provided; if it is not there yet, re-check for a while.
        const attach = () => {
          if (cancelled) return
          const service = sessionService()
          if (service === null || service.list === undefined) {
            attempts += 1
            if (attempts <= 20) timer = setTimeout(attach, 500)
            return
          }
          setSnapshot(service.list.getSnapshot())
          unsubscribe = service.list.subscribe(() => setSnapshot(service.list.getSnapshot()))
        }
        attach()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
          if (unsubscribe !== null) unsubscribe()
        }
      }, [])
      return snapshot
    }

    /**
     * Parse one workbench session title.
     * @param {string} title - durable session title.
     * @returns {{ bookKey: string, code: string, mode: string | null, artifact?: string } | null} the binding; `mode` is null for a bracket-shaped title with an unknown mode, `artifact` is the product stem the title names (when it names one), and null overall when the title is not workbench-shaped.
     */
    function parseSessionTitle(title) {
      if (typeof title !== 'string') return null
      const match = SESSION_TITLE.exec(title)
      if (match === null) return null
      const rest = match[3].trim()
      let artifact = ''
      let mode = modeOf(rest)
      if (mode === null) {
        // Artifact-owned session: `[book cNN] <product> · <mode>`. The mode may
        // itself carry a tier (`答疑·精读（续 2）`), so the separator is found by
        // walking from the right until the tail names a mode, not by taking the
        // last `·` outright.
        for (let cut = rest.lastIndexOf('·'); cut > 0; cut = rest.lastIndexOf('·', cut - 1)) {
          const candidate = rest.slice(cut + 1).trim()
          const candidateMode = modeOf(candidate)
          if (candidateMode !== null) {
            artifact = rest.slice(0, cut).trim()
            mode = candidateMode
            break
          }
        }
      }
      return { bookKey: match[1].trim(), code: match[2].toLowerCase(), mode, artifact }
    }

    /**
     * Put a chapter outline into a fresh continuation's composer, where it is
     * visible and editable, instead of hiding it in the model context. Uses the
     * Conversation input API the host itself uses for new-session drafts. The
     * returned reference keeps the session's input alive until the caller opens
     * it; the caller must release it.
     * @param {string} sessionId - the session that will hold the draft.
     * @param {string} text - the outline Markdown.
     * @param {'append' | 'keep' | 'replace'} [whenDraftExists] - how an existing draft is treated.
     * @returns {Promise<{ applied: boolean, status: 'applied' | 'preserved' | 'blocked' | 'unavailable', reference: object | null }>} the result and the held retention.
     */
    async function beginPrefill(sessionId, text, whenDraftExists = 'append') {
      const sessions = sessionService()
      const conversation = clientContext === null ? null : clientContext.get('conversation')
      if (sessions === null || sessions === undefined || conversation === null || conversation === undefined) {
        return { applied: false, status: 'unavailable', reference: null }
      }
      if (typeof sessions.retain !== 'function' || conversation.input === undefined
        || typeof conversation.input.requestDraftInitialization !== 'function') {
        return { applied: false, status: 'unavailable', reference: null }
      }
      let reference = null
      try {
        reference = sessions.retain(sessionId, { source: 'controllerOperation' })
        const binding = await reference.ready
        const result = conversation.input.requestDraftInitialization(binding, {
          prompt: text,
          // New sessions append, because a reused blank may hold the user's
          // draft; resuming uses keep so an existing draft is never duplicated.
          whenDraftExists,
        })
        const status = result === 'applied' || result === 'preserved' || result === 'blocked' ? result : 'blocked'
        return { applied: status === 'applied', status, reference }
      } catch {
        if (reference !== null) {
          try { reference.release() } catch { /* already released */ }
        }
        return { applied: false, status: 'blocked', reference: null }
      }
    }

export {
  readSessionTier,
  useSessionList,
  parseSessionTitle,
  SESSION_TITLE,
  modeOf,
  MODE_OF,
  beginPrefill,
  sessionService,
  setSessionsService,
}
