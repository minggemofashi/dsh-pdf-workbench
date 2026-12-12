/**
 * Chat intent: is this 答疑 sentence an exercise to solve?
 *
 * boss 2026-12-12 22:1x: 答疑 is a Q&A conversation, not a solver. Before a
 * 答疑 draft becomes a turn the pane asks the Host's one-shot classifier
 * (`POST /pdfdesk/intent`, body `{ text }` → `{ ok, kind }`) and stops on
 * `exercise`, so the person can confirm or move the question to 习题.
 *
 * The classifier is fail-open by design: every transport failure, timeout,
 * 400/413/502/503 and every reply that is not exactly `exercise` reads as
 * `other`, so a broken route can never block an ordinary question or lose a
 * draft. The reply is not parsed here — the Host owns the model call and its
 * envelope — and a `kind` added later stays `other` until this module learns it.
 * @module dsh-pdf-workbench/client/features/chat/intent
 */
import { request } from '../../shared/api.js'

    /** The route suffix under `/pdfdesk/`. */
    const INTENT_PATH = 'intent'

    /**
     * The production transport: one `POST /pdfdesk/intent` with the caller's
     * budget. It stays its own function so the route literal is visible to the
     * architecture snapshot (`request('POST', 'intent', …)`) while a test can
     * still inject a transport through `options.request`.
     * @param {{ text: string }} body - the sentence.
     * @param {number} timeoutMs - the request budget.
     * @returns {Promise<any>} the Host payload.
     */
    function postIntent(body, timeoutMs) {
      return request('POST', 'intent', body, timeoutMs)
    }

    /**
     * One classification's budget. The Host caps its own model turn; 25 s
     * outlasts a slow provider without pinning the composer forever.
     */
    const INTENT_TIMEOUT_MS = 25 * 1000

    /** The only verdict that gates a 答疑 send. */
    const EXERCISE_INTENT = 'exercise'

    /**
     * Whether a Host verdict asks for an exercise to be solved.
     * @param {*} kind - the `kind` of a successful `/intent` reply.
     * @returns {boolean} true only for the exact `exercise` verdict.
     */
    function isExerciseIntent(kind) {
      return kind === EXERCISE_INTENT
    }

    /**
     * The body of one classification call. The Host refuses an empty sentence
     * (400) and counts UTF-8 bytes (413), so the caller trims first; a
     * non-string reads as empty instead of throwing.
     * @param {*} text - the draft about to be sent.
     * @returns {{ text: string }} the request body.
     */
    function intentBody(text) {
      return { text: typeof text === 'string' ? text.trim() : '' }
    }

    /**
     * Ask the Host whether one 答疑 sentence is an exercise.
     *
     * Never throws and never resolves anything but `exercise` or `other`: the
     * guard is a courtesy, so an unreachable or misbehaving classifier must not
     * turn a normal question into a lost draft.
     * @param {unknown} text - the draft about to be sent.
     * @param {{ request?: Function, timeoutMs?: number }} [options] - transport
     *   overrides for tests; production passes nothing.
     * @returns {Promise<'exercise' | 'other'>} the verdict, `other` on any doubt.
     */
    async function classifyChatIntent(text, options) {
      const body = intentBody(text)
      if (body.text === '') return 'other'
      const settings = options !== null && typeof options === 'object' ? options : {}
      const send = typeof settings.request === 'function' ? settings.request : postIntent
      const timeoutMs = typeof settings.timeoutMs === 'number' && settings.timeoutMs > 0
        ? settings.timeoutMs
        : INTENT_TIMEOUT_MS
      try {
        const payload = await send(body, timeoutMs)
        if (payload === null || typeof payload !== 'object' || payload.ok !== true) return 'other'
        return isExerciseIntent(payload.kind) ? 'exercise' : 'other'
      } catch {
        return 'other'
      }
    }

export {
  INTENT_PATH,
  INTENT_TIMEOUT_MS,
  EXERCISE_INTENT,
  classifyChatIntent,
  intentBody,
  isExerciseIntent,
  postIntent,
}
