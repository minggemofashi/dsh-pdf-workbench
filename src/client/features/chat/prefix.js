/**
 * P3-2a/P3-2c: one chapter's shared prefix as the chat sees it.
 *
 * The chat pane must know whether this chapter already has a prefix before it
 * can offer 新建前缀与 OCR. Asking by POST would create the hidden base session,
 * so this module reads the GET status route: it never creates a base, forks a
 * branch, starts OCR or spends anything. On top of that read it derives the one
 * placeholder/composer action the pane may show, and owns the single-flight
 * creation the button triggers. The fixed placeholder is UI state only: it is
 * never written to a conversation and never starts a model turn.
 * @module dsh-pdf-workbench/client/features/chat/prefix
 */
import { useCallback, useEffect, useRef, useState } from '../../shared/react.js'
import { request } from '../../shared/api.js'

    /** The route suffix under `/pdfdesk/`. */
    const PREFIX_PATH = 'chapter-prefix'

    /**
     * The GET query for one chapter's prefix status. Pure, no I/O: the code is
     * lowercased to match the Host's catalog, and both values are encoded so a
     * book id with spaces or Chinese characters survives the URL.
     * @param {string} book - book id.
     * @param {string} code - chapter code (`c01`).
     * @returns {string} `chapter-prefix?book=…&code=…`.
     */
    function chapterPrefixQuery(book, code) {
      const bookId = typeof book === 'string' ? book : ''
      const chapter = (typeof code === 'string' ? code : '').toLowerCase()
      return `${PREFIX_PATH}?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(chapter)}`
    }

    /**
     * Read one chapter's shared-prefix and OCR status.
     *
     * Read-only: the Host may at most write the derived `text.md` cache (the
     * same side effect GET `/chapter-text` has); it never creates a session,
     * writes a prefix or starts a recognition. Callers use this to decide
     * whether to offer 新建前缀与 OCR, not to trigger it.
     * @param {string} book - book id.
     * @param {string} code - chapter code (`c01`).
     * @returns {Promise<{ ok: true,
     *   prefix: 'ready' | 'missing' | 'stale',
     *   scan: boolean,
     *   base: { id: string } | null,
     *   branches: Record<string, string>,
     *   ocr: { state: 'done' | 'running' | 'missing' | 'error', done: number, total: number }
     * }>} the status payload.
     */
    function readChapterPrefix(book, code) {
      return request('GET', chapterPrefixQuery(book, code))
    }

    /**
     * The phase of one status payload. A payload that has not arrived yet (or
     * is garbage) reads as `loading`, so the pane never offers 新建 before it
     * knows; only a manifest the Host calls `ready` unlocks a plain session.
     * `missing` and `stale` both need the prefix button: a re-imported PDF must
     * rebuild instead of reusing a prefix that no longer matches.
     * @param {*} status - the `chapter-prefix` payload, or null before the read.
     * @returns {'loading' | 'ready' | 'prefix'} the phase.
     */
    function chatPrefixPhase(status) {
      if (status === null || typeof status !== 'object') return 'loading'
      if (status.prefix === 'ready') return 'ready'
      return 'prefix'
    }

    /**
     * The one action the placeholder and composer show.
     *
     * Order is deliberate: a creation in flight outranks everything (the retry
     * button would otherwise be clickable during the build), a recorded failure
     * outranks the phase (failure locks and retries; it never silently falls
     * back to the normal send path), and only a ready chapter with no session in
     * this slot offers 新建<模式>会话. `none` is the only action that unlocks
     * sending.
     * @param {{ phase?: string, building?: boolean, failure?: object|null, hasSession?: boolean }} input - the pane state.
     * @returns {'building' | 'retry' | 'loading' | 'prefix' | 'session' | 'none'} the action.
     */
    function chatPrefixAction(input) {
      const state = input !== null && typeof input === 'object' ? input : {}
      if (state.building === true) return 'building'
      if (state.failure !== null && state.failure !== undefined) return 'retry'
      if (state.phase === 'loading') return 'loading'
      if (state.phase === 'prefix') return 'prefix'
      if (state.phase === 'ready' && state.hasSession !== true) return 'session'
      return 'none'
    }

    /**
     * Whether an action keeps the composer locked (draft editable, send off).
     * Only `none` may send.
     * @param {string} action - a {@link chatPrefixAction} result.
     * @returns {boolean} true when sending is gated.
     */
    function chatPrefixLocked(action) {
      return action !== 'none'
    }

    /**
     * Read the chapter status and run the one creation the placeholder offers.
     *
     * The read is replayed on chapter change and after a successful build. A
     * creation is single-flight through a ref (the four slots share one prefix
     * and one branch per slot, so four concurrent POSTs must not happen) and
     * never writes a conversation: the fixed placeholder stays UI state.
     * @param {{ bookId?: string, code?: string, onCreate?: Function, onCreated?: Function }} props - chapter and callbacks.
     * @returns {{ status: object|null, loading: boolean, building: boolean, failure: object|null, create: Function, reload: Function }} the state.
     */
    function useChatPrefix(props) {
      const options = props !== null && typeof props === 'object' ? props : {}
      const bookId = typeof options.bookId === 'string' ? options.bookId : ''
      const code = typeof options.code === 'string' ? options.code : ''
      const onCreate = options.onCreate
      const onCreated = options.onCreated
      const [status, setStatus] = useState(null)
      const [loading, setLoading] = useState(true)
      const [building, setBuilding] = useState(false)
      const [failure, setFailure] = useState(null)
      const alive = useRef(true)
      const busy = useRef(false)
      const generation = useRef(0)

      /**
       * Re-read the chapter status. Resolves when the payload (or its failure)
       * has been applied, so `create` can keep the button busy until the new
       * phase is visible. Stale reads (another chapter, another reload) are
       * dropped by generation, and unmounted hooks by `alive`.
       * @returns {Promise<void>} completion.
       */
      const reload = useCallback(() => {
        const run = generation.current + 1
        generation.current = run
        if (bookId === '' || code === '') {
          setStatus({ prefix: 'ready' })
          setLoading(false)
          return Promise.resolve()
        }
        setLoading(true)
        return readChapterPrefix(bookId, code)
          .then(payload => {
            if (generation.current !== run || !alive.current) return
            // A successful read clears an earlier read failure, so 重试 does
            // not stay stuck once the status is reachable again.
            setFailure(null)
            setStatus(payload)
          })
          .catch(reason => {
            if (generation.current !== run || !alive.current) return
            // This is a failed *read*: the pane must retry the read, not spend
            // tokens building a prefix. A create failure keeps its own kind.
            setFailure({
              kind: 'status',
              message: String(reason !== null && reason !== undefined && reason.message !== undefined ? reason.message : reason),
            })
          })
          .finally(() => {
            if (generation.current !== run || !alive.current) return
            setLoading(false)
          })
      }, [bookId, code])

      useEffect(() => {
        alive.current = true
        reload()
        return () => {
          alive.current = false
        }
      }, [reload])

      /**
       * Build the prefix (+ OCR on a scan) or, on a ready chapter, the current
       * slot's branch. `kind` is `prefix` for the button that builds both, or
       * `session` for the slot branch that reuses the base. A failure is kept
       * as `failure` so the pane turns the placeholder into 重试; nothing falls
       * back to a plain session and nothing is sent.
       * @param {'prefix' | 'session'} kind - what failed or is being built.
       * @param {string} mode - the active chat slot.
       * @returns {Promise<string>} the new session id, or '' on failure.
       */
      const create = useCallback(async (kind, mode) => {
        if (busy.current === true) return ''
        if (typeof onCreate !== 'function') return ''
        busy.current = true
        setFailure(null)
        setBuilding(true)
        const failureKind = kind === 'session' ? 'session' : 'prefix'
        try {
          const sessionId = await onCreate(bookId, code, mode)
          if (typeof sessionId !== 'string' || sessionId === '') return ''
          if (typeof onCreated === 'function') onCreated(sessionId, mode)
          await reload()
          return sessionId
        } catch (reason) {
          if (alive.current) {
            setFailure({
              kind: failureKind,
              message: String(reason !== null && reason !== undefined && reason.message !== undefined ? reason.message : reason),
            })
          }
          return ''
        } finally {
          busy.current = false
          if (alive.current) setBuilding(false)
        }
      }, [bookId, code, onCreate, onCreated, reload])

      return { status, loading, building, failure, create, reload }
    }

export {
  chapterPrefixQuery,
  readChapterPrefix,
  chatPrefixPhase,
  chatPrefixAction,
  chatPrefixLocked,
  useChatPrefix,
}
