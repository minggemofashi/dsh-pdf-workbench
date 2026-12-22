/**
 * The background writer of the chapter exercise index (片 A, 2026-12-19).
 *
 * `GET /pdfdesk/note-html` only renders a page; it must stay a read and must
 * never wait for an exercise index, let alone fail because of one. The route
 * therefore hands the chapter to this service with a fire-and-forget
 * `schedule(...)` and answers immediately. `ensure(...)` is the same queue
 * awaited by a caller that needs the index now (B's chapter page); it accepts
 * the same input and resolves with `{ ok: true, index, hash, written, ... }` or
 * `{ ok: false, error }` — never a rejection. This module owns the rest:
 *
 *   - one job per `book|code` at a time — a second schedule for the same
 *     chapter while the first is running marks the job dirty and re-runs it
 *     once with the newest input, so a page that changes mid-flight is not
 *     left with the old source;
 *   - a small global concurrency limit (1 by default, at most 2), so several
 *     note pages opening at once cannot start an unbounded number of sync
 *     projections in one tick;
 *   - every failure is a warning and a resolved `{ ok: false }`, never a
 *     rejection: `schedule`/`ensure` never throw at the caller;
 *   - `idle()` resolves when nothing is queued or running — the tests wait on
 *     it instead of sleeping.
 *
 * The job itself is `exercise-quiz.js`'s build + hash-aware write; legacy data
 * comes from `exercise-legacy.js` (injectable as `legacyOf` for tests).
 *
 * @module dsh-pdf-workbench/exercise-quiz-service
 */
import { buildChapterQuizIndex, chapterQuizDir, preservePreviousExerciseAnswers, readChapterQuiz, writeChapterQuiz } from './exercise-quiz.js'
import { readLegacyExerciseProducts } from './exercise-legacy.js'
import { readSource } from './stores/source.js'

/** A plain object record, never null or an array. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A trimmed string, or '' for anything else. */
function trimOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** One line for a warning; never the chapter's text. */
function messageOf(error) {
  if (error === null || error === undefined) return 'unknown error'
  return isRecord(error) && typeof error.message === 'string' ? error.message : String(error)
}

/**
 * Build one exercise-index background service.
 * @param {{ warn?: (message: string) => void, legacyOf?: Function, concurrency?: number }} [options] - logger, legacy reader and global concurrency (1–2).
 * @returns {{ ensure: (input: object) => Promise<object>, schedule: (input: object) => Promise<object>, idle: () => Promise<void> }} the service. `schedule` and `ensure` both queue (and coalesce) one chapter's refresh and never reject.
 */
export function createExerciseQuizService(options = {}) {
  const config = isRecord(options) ? options : {}
  const requested = Number(config.concurrency)
  const concurrency = Number.isFinite(requested) ? Math.min(2, Math.max(1, Math.trunc(requested))) : 1
  const legacyOf = typeof config.legacyOf === 'function' ? config.legacyOf : readLegacyExerciseProducts

  /** A warning is best-effort: a broken logger must not break the job. */
  function warn(message) {
    try {
      if (typeof config.warn === 'function') config.warn(message)
      else if (typeof console !== 'undefined' && typeof console.warn === 'function') console.warn(message)
    } catch {
      // ignore
    }
  }

  /** @type {Map<string, { key: string, latest: object, running: boolean, queued: boolean, dirty: boolean, waiters: Function[] }>} */
  const states = new Map()
  /** @type {string[]} */
  const ready = []
  let active = 0
  let pumpScheduled = false
  /** @type {Function[]} */
  let idleWaiters = []

  /**
   * Run one refresh. Never throws; a failed legacy read / build / write is
   * warned and answered as `{ ok: false, error }` without touching the index.
   * When `source` is omitted the stored chapter source is read; an explicit
   * `null` indexes the chapter as having no source (keeps canonical orphans).
   * @param {object} input - `{ library, book, code, source?, chosen?, products?, now? }`.
   * @returns {Promise<object>} the result.
   */
  async function ensureOne(input) {
    const value = isRecord(input) ? input : {}
    const book = trimOf(value.book)
    const code = trimOf(value.code)
    try {
      if (book === '' || code === '' || chapterQuizDir(value.library, book, code) === '') {
        warn(`[pdfdesk:exercise-quiz] skipped ${book || '?'}/${code || '?'}: invalid chapter`)
        return { ok: false, book, code, error: 'invalid chapter' }
      }
      const previous = await readChapterQuiz({ library: value.library, book, code })
      // The note page always hands its in-memory source; a caller that has none
      // (or omits it) falls back to the stored record rather than silently
      // indexing an empty chapter. Explicit `null` still means "no source".
      const source = value.source === undefined
        ? await readSource(value.library, book, code).catch(() => null)
        : value.source
      const match = { book: { id: book }, chapter: { code } }
      const legacyInput = {
        library: value.library,
        match,
        book,
        code,
        products: Array.isArray(value.products) ? value.products : null,
      }
      if (source !== undefined) legacyInput.source = source
      // The browser route adopts legacy products so old answers keep showing.
      // The AI batch bridge must not silently turn an uncounted legacy answer
      // into a canonical one before deciding what is still missing; its
      // explicit `adoptLegacy: false` preserves the stored canonical state and
      // renders the same source-only index/page.
      const legacy = value.adoptLegacy === false
        ? { products: [], unmapped: [], warnings: [] }
        : await legacyOf(legacyInput)
      let index = buildChapterQuizIndex({
        book,
        code,
        source: isRecord(source) ? source : null,
        chosen: isRecord(value.chosen) ? value.chosen : null,
        legacy,
        previous,
        now: typeof value.now === 'string' && value.now !== '' ? value.now : undefined,
      })
      if (value.adoptLegacy === false) index = preservePreviousExerciseAnswers(index, previous)
      const written = await writeChapterQuiz({ library: value.library, book, code, index, previous })
      return { ok: true, book, code, path: written.path, hash: written.hash, written: written.written, index }
    } catch (error) {
      const message = messageOf(error)
      warn(`[pdfdesk:exercise-quiz] refresh failed for ${book || '?'}/${code || '?'}: ${message}`)
      return { ok: false, book, code, error: message }
    }
  }

  /**
   * Drain one chapter's state: run `ensureOne` with the latest input, re-run it
   * once more if another schedule arrived while it was running.
   * @param {object} state - the chapter's state row.
   * @returns {Promise<void>} when the row is done and its waiters answered.
   */
  async function runState(state) {
    let result
    for (;;) {
      const input = state.latest
      state.dirty = false
      result = await ensureOne(input)
      if (state.dirty !== true) break
    }
    state.running = false
    state.queued = false
    if (states.get(state.key) === state) states.delete(state.key)
    const waiters = state.waiters
    state.waiters = []
    for (const resolve of waiters) resolve(result)
  }

  /** Whether nothing is queued, running or waiting for a pump turn. */
  function isIdle() {
    return active === 0 && ready.length === 0 && states.size === 0
  }

  /** Resolve every `idle()` waiter once the service has gone quiet. */
  function settleIdle() {
    if (!isIdle()) return
    const waiters = idleWaiters
    idleWaiters = []
    for (const resolve of waiters) resolve()
  }

  /** Start as many ready chapters as the global limit allows. */
  function pump() {
    while (active < concurrency && ready.length > 0) {
      const key = ready.shift()
      const state = states.get(key)
      if (state === undefined || state.running === true) continue
      state.queued = false
      state.running = true
      active += 1
      runState(state)
        .catch(error => {
          // `ensureOne` already catches; this is the belt to its braces so a
          // waiter can never hang on an unexpected throw.
          warn(`[pdfdesk:exercise-quiz] unexpected failure: ${messageOf(error)}`)
          state.running = false
          state.queued = false
          if (states.get(state.key) === state) states.delete(state.key)
          const waiters = state.waiters
          state.waiters = []
          for (const resolve of waiters) resolve({ ok: false, book: trimOf(state.latest?.book), code: trimOf(state.latest?.code), error: messageOf(error) })
        })
        .finally(() => {
          active -= 1
          pump()
          settleIdle()
        })
    }
    settleIdle()
  }

  /**
   * Queue one chapter's index refresh and return when that refresh (including
   * any dirty re-run) has finished. Never rejects.
   * @param {{ library: object, book: string, code: string, source?: object | null, chosen?: object | null, products?: object[] | null, now?: string, adoptLegacy?: boolean }} input - the chapter and what the note page already read; `adoptLegacy:false` keeps the stored canonical answers but skips legacy product adoption.
   * @returns {Promise<object>} `{ ok: true, book, code, path, hash, written, index }` or `{ ok: false, book, code, error }`.
   */
  function schedule(input) {
    const value = isRecord(input) ? input : {}
    const book = trimOf(value.book)
    const code = trimOf(value.code)
    try {
      if (book === '' || code === '' || chapterQuizDir(value.library, book, code) === '') {
        warn(`[pdfdesk:exercise-quiz] skipped ${book || '?'}/${code || '?'}: invalid chapter`)
        return Promise.resolve({ ok: false, book, code, error: 'invalid chapter' })
      }
    } catch (error) {
      warn(`[pdfdesk:exercise-quiz] skipped invalid input: ${messageOf(error)}`)
      return Promise.resolve({ ok: false, book, code, error: messageOf(error) })
    }
    const key = `${book}\u0000${code}`
    let state = states.get(key)
    if (state === undefined) {
      state = { key, latest: value, running: false, queued: false, dirty: false, waiters: [] }
      states.set(key, state)
    } else {
      state.latest = value
      if (state.running === true) state.dirty = true
    }
    const promise = new Promise(resolve => { state.waiters.push(resolve) })
    if (state.running !== true && state.queued !== true) {
      state.queued = true
      ready.push(key)
      if (!pumpScheduled) {
        pumpScheduled = true
        setImmediate(() => {
          pumpScheduled = false
          pump()
        })
      }
    }
    return promise
  }

  /**
   * Run (or join the queued run of) one chapter's index refresh and await its
   * result. A thin alias of {@link schedule}: both coalesce per `book|code` and
   * neither rejects.
   * @param {{ library: object, book: string, code: string, source?: object | null, chosen?: object | null, products?: object[] | null, adoptLegacy?: boolean }} input - the chapter.
   * @returns {Promise<object>} the refresh result.
   */
  function ensure(input) {
    return schedule(input)
  }

  /**
   * Wait until no refresh is queued or running. Resolves immediately when idle.
   * @returns {Promise<void>} when the service is quiet.
   */
  function idle() {
    if (isIdle()) return Promise.resolve()
    return new Promise(resolve => { idleWaiters.push(resolve) })
  }

  return { ensure, schedule, idle }
}
