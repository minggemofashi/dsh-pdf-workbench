/**
 * Chat intent: is this 答疑 sentence an exercise to solve, a request for a
 * whole-chapter problem overview, or a request for a whole-chapter exam-review
 * long form?
 *
 * boss 2026-12-12 22:1x: 答疑 is a Q&A conversation, not a solver. Before a
 * 答疑 draft becomes a turn the pane asks the Host's one-shot classifier
 * (`POST /pdfdesk/intent`, body `{ text }` → `{ ok, kind }`) and stops on
 * `exercise` (confirm / move to 习题) or `longform` (confirm a long answer).
 *
 * The classifier is fail-open by design: every transport failure, timeout,
 * 400/413/502/503 and every reply that is neither `exercise` nor `longform`
 * reads as `other`, so a broken route can never block an ordinary question or
 * lose a draft. A local, deterministic cue table still recognises the
 * explicit exam-review / long-form wording when the model call is unavailable
 * or says `other`, so a flaky classifier cannot miss “准备考试” on its own.
 * The Host owns the model call; this module only reads its envelope.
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

    /** The verdict for a whole-chapter exam-review long form. */
    const LONGFORM_INTENT = 'longform'

    /** The verdict for a whole-chapter "what is it about / why study it" overview. */
    const OVERVIEW_INTENT = 'overview'

    /**
     * Whether a Host verdict asks for an exercise to be solved.
     * @param {*} kind - the `kind` of a successful `/intent` reply.
     * @returns {boolean} true only for the exact `exercise` verdict.
     */
    function isExerciseIntent(kind) {
      return kind === EXERCISE_INTENT
    }

    /**
     * Whether a Host verdict asks for a whole-chapter long form.
     * @param {*} kind - the `kind` of a successful `/intent` reply.
     * @returns {boolean} true only for the exact `longform` verdict.
     */
    function isLongformIntent(kind) {
      return kind === LONGFORM_INTENT
    }

    /**
     * Whether a Host verdict asks for the chapter's problem overview.
     * @param {*} kind - the `kind` of a successful `/intent` reply.
     * @returns {boolean} true only for the exact `overview` verdict.
     */
    function isOverviewIntent(kind) {
      return kind === OVERVIEW_INTENT
    }

    /**
     * Strong, explicit wording for a whole-chapter exam-review long form.
     *
     * This is deliberately narrow: a single-point “复习一下这个定理” and a short
     * follow-up do not match. The confirmation bubble is still the last line
     * of defence for a false positive.
     * @type {RegExp[]}
     */
    const LONGFORM_CUES = [
      /备考/u,
      /准备.{0,3}考试/u,
      /(?:整章|全章|这一章|这章|本章|整本书|整节|这一节|这一部分).{0,8}(?:复习|梳理|总结|串讲|脉络|讲一遍|讲一下)/u,
      /(?:复习|梳理|总结|串讲|讲一遍).{0,6}(?:整章|全章|这一章|这章|本章|整本书|整节|这一节|这一部分)/u,
      /(?:系统|详细|完整)(?:地)?(?:讲|梳理|串讲|过一遍|讲一遍)/u,
      /讲(?:详细|系统)(?:一)?点/u,
      /(?:讲得|写得)(?:详细|系统)/u,
      /长文/u,
    ]

    /**
     * Whether the draft itself names an exam-review / long-form request.
     * @param {unknown} text - the draft about to be sent.
     * @returns {boolean} true when one of the explicit cues matches.
     */
    function chatLongformCue(text) {
      const sentence = typeof text === 'string' ? text.trim() : ''
      if (sentence === '') return false
      return LONGFORM_CUES.some(pattern => pattern.test(sentence))
    }

    /**
     * Narrow wording that asks for the chapter's main problem rather than a
     * detailed review. Used only when the classifier is unavailable or says
     * `other`, so a network failure does not turn “这一章讲什么” back into a
     * one-point short answer. A real `longform` verdict or cue keeps priority.
     * @param {unknown} text - the reader's draft.
     * @returns {boolean} true when the sentence asks for a chapter overview.
     */
    function chatOverviewCue(text) {
      const sentence = typeof text === 'string' ? text.trim() : ''
      if (sentence === '') return false
      const chapter = '(?:这一章|这一节|这章|本章|本节|这一部分|整章)'
      return [
        new RegExp(`${chapter}.{0,12}(?:讲|说|谈|研究).{0,4}什么`, 'u'),
        new RegExp(`${chapter}.{0,12}(?:主要问题|核心问题|中心问题|要解决.{0,4}问题|为什么(?:要)?(?:研究|学)|有什么用|有什么意义)`, 'u'),
      ].some(pattern => pattern.test(sentence))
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
     * Never throws and never resolves anything but `exercise`, `longform` or
     * `other`: an unreachable or misbehaving classifier must not turn a normal
     * question into a lost draft. An `exercise` verdict wins; otherwise a
     * `longform` verdict or an explicit local cue asks the long-form question.
     * @param {unknown} text - the draft about to be sent.
     * @param {{ request?: Function, timeoutMs?: number }} [options] - transport
     *   overrides for tests; production passes nothing.
     * @returns {Promise<'exercise' | 'overview' | 'longform' | 'other'>} the verdict, `other` on any doubt.
     */
    async function classifyChatIntent(text, options) {
      const body = intentBody(text)
      if (body.text === '') return 'other'
      const settings = options !== null && typeof options === 'object' ? options : {}
      const send = typeof settings.request === 'function' ? settings.request : postIntent
      const timeoutMs = typeof settings.timeoutMs === 'number' && settings.timeoutMs > 0
        ? settings.timeoutMs
        : INTENT_TIMEOUT_MS
      const fallback = () => {
        if (chatLongformCue(body.text)) return LONGFORM_INTENT
        return chatOverviewCue(body.text) ? OVERVIEW_INTENT : 'other'
      }
      try {
        const payload = await send(body, timeoutMs)
        if (payload === null || typeof payload !== 'object' || payload.ok !== true) {
          return fallback()
        }
        if (isExerciseIntent(payload.kind)) return EXERCISE_INTENT
        if (isOverviewIntent(payload.kind)) return OVERVIEW_INTENT
        if (isLongformIntent(payload.kind) || chatLongformCue(body.text)) return LONGFORM_INTENT
        return chatOverviewCue(body.text) ? OVERVIEW_INTENT : 'other'
      } catch {
        return fallback()
      }
    }

export {
  INTENT_PATH,
  INTENT_TIMEOUT_MS,
  EXERCISE_INTENT,
  LONGFORM_INTENT,
  OVERVIEW_INTENT,
  chatLongformCue,
  chatOverviewCue,
  classifyChatIntent,
  intentBody,
  isExerciseIntent,
  isLongformIntent,
  isOverviewIntent,
  postIntent,
}
