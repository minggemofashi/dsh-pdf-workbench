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
     *   building: boolean,
     *   scan: boolean,
     *   base: { id: string } | null,
     *   branches: Record<string, string>,
 *   ocr: { state: 'done' | 'partial' | 'running' | 'missing' | 'error', done: number, total: number }
     * }>} the status payload (`building` is the Host's in-memory build flag).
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
     *
     * A build outlives this hook: leaving the page and coming back remounts it
     * with no local `building`, so the returned flag also merges the Host's
     * additive `building` from the status read, and a chapter the Host reports
     * as building is polled (read-only, every 1.5 s, quietly) until it flips.
     * @param {{ bookId?: string, code?: string, onCreate?: Function, onCreatePrefix?: Function, onCreated?: Function }} props - chapter and callbacks.
     * @returns {{ status: object|null, loading: boolean, building: boolean, failure: object|null, create: Function, reload: Function }} the state; `building` is local or Host-reported, `reload(quiet)` skips the loading flag.
     */
    /**
     * Serialize one hook's explicit create tasks. Ordinary calls are dropped
     * while busy (double-click guard); calls with `wait: true` queue behind
     * the active task instead of being lost or reusing its result.
     * @returns {{ enqueue: (wait: boolean, work: Function) => Promise<string> }} serial queue.
     */
    function createCreateQueue() {
      let busy = false
      let tail = Promise.resolve()
      const enqueue = (wait, work) => {
        if (busy && wait !== true) return Promise.resolve('')
        if (!busy) busy = true
        const previous = tail
        const task = previous.then(async () => {
          busy = true
          try {
            return await work()
          } finally {
            busy = false
          }
        })
        tail = task.then(() => undefined, () => undefined)
        return task
      }
      return { enqueue }
    }

    function useChatPrefix(props) {
      const options = props !== null && typeof props === 'object' ? props : {}
      const bookId = typeof options.bookId === 'string' ? options.bookId : ''
      const code = typeof options.code === 'string' ? options.code : ''
      const onCreate = options.onCreate
      const onCreatePrefix = options.onCreatePrefix
      const onCreated = options.onCreated
      const [status, setStatus] = useState(null)
      const [loading, setLoading] = useState(true)
      const [localBuilding, setLocalBuilding] = useState(false)
      const [failure, setFailure] = useState(null)
      const alive = useRef(true)
      const generation = useRef(0)
      // Creation requests are serialized. Ordinary clicks still drop while a
      // create is busy (no accidental double click), while an explicit solve
      // submit passes `wait: true`: its fresh branch must be created after the
      // automatic blank session rather than being dropped or falling back to
      // that blank/running conversation.
      const queue = useRef(null)
      if (queue.current === null) queue.current = createCreateQueue()
      // The Host keeps building even when this pane unmounts (the POST is the
      // page's, not the pane's). Its status read says so, so an in-flight build
      // started elsewhere/earlier still disables the button after a remount.
      const remoteBuilding = status !== null && typeof status === 'object' && status.building === true
      const building = localBuilding || remoteBuilding

      /**
       * Re-read the chapter status. Resolves when the payload (or its failure)
       * has been applied, so `create` can keep the button busy until the new
       * phase is visible. Stale reads (another chapter, another reload) are
       * dropped by generation, and unmounted hooks by `alive`.
       * @param {boolean} [quiet] - true for the build poll: do not set `loading`,
       *   so the action button does not flash while waiting for the Host.
       * @returns {Promise<void>} completion.
       */
      const reload = useCallback(quiet => {
        const run = generation.current + 1
        generation.current = run
        if (bookId === '' || code === '') {
          setStatus({ prefix: 'ready' })
          setLoading(false)
          return Promise.resolve()
        }
        if (quiet !== true) {
          // A non-quiet read is a chapter switch (or a fresh mount): the
          // previous chapter's status and failure must not be read as this
          // chapter's while the new read is in flight, otherwise a ready old
          // chapter could unlock sending before this one's prefix is known.
          // The build poll is quiet and deliberately keeps what it has.
          setStatus(null)
          setFailure(null)
          setLoading(true)
        }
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

      // A build started before this pane mounted keeps running in the Host;
      // poll the read-only status until `building` flips (ready on success,
      // missing/stale after a failure), so a page switch no longer pins the
      // pane on 新建前缀与 OCR. The poll is quiet: no loading flash, and it
      // stops by itself once the response says the Host is done. Skipped where
      // there is no browser window (plain Node tests).
      useEffect(() => {
        if (remoteBuilding !== true) return undefined
        if (typeof window === 'undefined' || typeof window.setInterval !== 'function') return undefined
        const timer = window.setInterval(() => {
          void reload(true)
        }, 1500)
        return () => {
          window.clearInterval(timer)
        }
      }, [remoteBuilding, reload])

      /**
       * Build the chapter's shared prefix (P3-2f) or, on a ready chapter, the
       * current slot's branch. `kind` is `prefix` for the button that builds
       * the hidden base only, or `session` for the slot branch that reuses it.
       * A prefix build returns the base session id, which is not a slot
       * conversation: only `session` reports it through `onCreated`, and
       * `prefix` just reloads so the placeholder becomes 新建<模式>会话. A
       * failure is kept as `failure` so the pane turns the placeholder into
       * 重试; nothing falls back to a plain session and nothing is sent.
       * @param {'prefix' | 'session'} kind - what failed or is being built.
       * @param {string} mode - the active chat slot.
       * @param {object} [options] - create options for the slot verb (`{ fresh: true }` starts a new continuation, `wait: true` queues behind an in-flight create); the prefix kind ignores them.
       * @returns {Promise<string>} the new (base or branch) session id, or '' on failure.
       */
      const create = useCallback((kind, mode, options) => {
        const wait = options !== null && typeof options === 'object' && options.wait === true
        const handler = kind === 'session' ? onCreate : onCreatePrefix
        if (typeof handler !== 'function') return Promise.resolve('')
        const failureKind = kind === 'session' ? 'session' : 'prefix'
        return queue.current.enqueue(wait, async () => {
          setFailure(null)
          setLocalBuilding(true)
          try {
            const sessionId = await handler(bookId, code, mode, options)
            if (typeof sessionId !== 'string' || sessionId === '') return ''
            // P3-2f: only a slot branch may become the slot's conversation. The
            // prefix answer is the hidden base, so picking it would open a
            // chapter-read session as 答疑/提取/习题/导读.
            if (kind === 'session' && typeof onCreated === 'function') onCreated(sessionId, mode)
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
            if (alive.current) setLocalBuilding(false)
          }
        })
      }, [bookId, code, onCreate, onCreatePrefix, onCreated, reload])

      return { status, loading, building, failure, create, reload }
    }

export {
  chapterPrefixQuery,
  readChapterPrefix,
  chatPrefixPhase,
  chatPrefixAction,
  chatPrefixLocked,
  createCreateQueue,
  useChatPrefix,
}
