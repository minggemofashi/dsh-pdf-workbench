/**
 * The chat status line's numbers for one session, computed from its event log.
 *
 * `GET /pdfdesk/context` already answers "how full is the context window".
 * C3 adds two more questions the status bar asks — "how many steps did this
 * turn take" and "how fast did the model produce the last answer" — plus the
 * session's token sum. All three are derivable from the persisted
 * `SessionEvent[]`, so no second counter is written and no new route exists.
 *
 * Definitions (pinned by `test/session-usage.test.mjs`):
 *
 *   usage      Sum of every `assistant/message` usage object in the log:
 *              `input` / `output` / `total` / `cacheRead`. `total` already
 *              includes the cached input; `input` is the non-cached part. It
 *              is `null` when no assistant usage totals a positive number,
 *              which is the prefix dialog's existing `sumSessionUsage` rule.
 *
 *   steps      `assistant/message` count after the **last** `turn/start` event.
 *              A log with no `turn/start` (older projections, hand fixtures)
 *              falls back to every assistant message, so the field is always a
 *              number and never undefined. A brand-new turn with no answer yet
 *              therefore reports 0.
 *
 *   tokPerSec  `outputTokens` of the **last** `assistant/message` divided by its
 *              elapsed time. The start is the nearest preceding `turn/start`
 *              (preferred), otherwise the immediately preceding assistant
 *              message. `event.time` is epoch milliseconds. A missing usage,
 *              a non-positive output, or missing/non-advancing time yields
 *              `null` — never a division by zero and never Infinity.
 *
 * That raw-event summary remains the fallback for Hosts whose sessionQuery
 * cannot observe projections. The preferred summary is
 * `sessionUsageFromProjections(stats, usage)`: DSH's whole-session `sessionStats`
 * (turns, closed steps, decode time) and `tokenUsage` (billed input buckets +
 * output), matching the native chat pills field for field.
 *
 * @module dsh-pdf-workbench/session-usage
 */
import { sumSessionUsage } from './base-session.js'

/** One durable assistant step. */
const ASSISTANT = 'assistant/message'

/** One turn marker; `data.turn` is its ordinal, `seq`/`time` its position. */
const TURN_START = 'turn/start'

/**
 * The event's epoch-millisecond timestamp.
 * @param {object} event - one raw log event.
 * @returns {number} the time, or 0 when it is absent or unusable.
 */
function eventTime(event) {
  const time = Number(event.time)
  return Number.isFinite(time) && time > 0 ? time : 0
}

/**
 * The usage payload of one assistant event.
 * @param {object} event - one raw log event.
 * @returns {object | null} the usage object, or null for any other event.
 */
function usageOf(event) {
  if (event === null || typeof event !== 'object' || event.type !== ASSISTANT) return null
  const usage = event.data !== null && typeof event.data === 'object' ? event.data.usage : null
  return usage !== null && typeof usage === 'object' ? usage : null
}

/**
 * Summarize one session log for the context route.
 * @param {object[]} events - `snapshot.events` from `sessionQuery.readSession`.
 * @returns {{ usage: { input: number, output: number, total: number, cacheRead: number } | null, steps: number, tokPerSec: number | null }} the additive status fields.
 */
export function sessionUsageOf(events) {
  const log = Array.isArray(events) ? events.filter(event => event !== null && typeof event === 'object') : []

  // Total cost: the same helper the base-session prefix reports, so the chat
  // status line and the prefix dialog can never disagree about what "total" is.
  const usage = sumSessionUsage(log)

  // Steps belong to the current turn, not the whole conversation: the status
  // line answers "how long is the answer being written right now". When the log
  // has no turn marker at all, -1 starts the loop at 0 and counts every step.
  let lastTurnStart = -1
  for (let index = 0; index < log.length; index += 1) {
    if (log[index].type === TURN_START) lastTurnStart = index
  }
  let steps = 0
  for (let index = lastTurnStart + 1; index < log.length; index += 1) {
    if (log[index].type === ASSISTANT) steps += 1
  }

  // Rate: only the last answer is timed. A later message without usage makes
  // the rate unknown instead of silently falling back to an older answer.
  let lastAssistant = -1
  for (let index = 0; index < log.length; index += 1) {
    if (log[index].type === ASSISTANT) lastAssistant = index
  }

  let tokPerSec = null
  const lastUsage = lastAssistant === -1 ? null : usageOf(log[lastAssistant])
  const outputTokens = lastUsage === null ? 0 : Math.max(0, Number(lastUsage.outputTokens) || 0)
  if (lastAssistant !== -1 && outputTokens > 0) {
    const end = eventTime(log[lastAssistant])
    if (end > 0) {
      // Preferred start: the turn this answer belongs to. Only the nearest
      // preceding `turn/start` counts; if its time is missing we fall through
      // to the previous step instead of reaching across an earlier turn.
      let start = 0
      for (let index = lastAssistant - 1; index >= 0; index -= 1) {
        if (log[index].type !== TURN_START) continue
        const candidate = eventTime(log[index])
        if (candidate > 0 && end > candidate) start = candidate
        break
      }
      // Fallback: the immediately preceding assistant step, so an old log with
      // no turn markers can still show a rate.
      if (start === 0) {
        let previous = -1
        for (let index = lastAssistant - 1; index >= 0; index -= 1) {
          if (log[index].type !== ASSISTANT) continue
          previous = index
          break
        }
        const candidate = previous === -1 ? 0 : eventTime(log[previous])
        if (candidate > 0 && end > candidate) start = candidate
      }
      if (start > 0) {
        const rate = outputTokens / ((end - start) / 1000)
        // One decimal is what the 12px status line can show without jitter;
        // a finite check keeps a hostile clock from producing Infinity.
        if (Number.isFinite(rate) && rate >= 0) tokPerSec = Math.round(rate * 10) / 10
      }
    }
  }

  return { usage, steps, tokPerSec }
}

/**
 * Summarize DSH's native whole-session projections for the context route.
 *
 * Mirrors the native chat pills: `turns`/`steps` come from `sessionStats`
 * (whole-log, closed steps only, counted by `step/end`), the rate is the
 * whole-session decode throughput `decodeTokens / decodeMs`, and the token
 * total is the three disjoint prompt-side billing buckets plus output. The
 * incoming values are already validated by the projection registry; this
 * function still clamps non-finite input so a partial test fixture cannot
 * produce NaN or Infinity in the status line.
 *
 * @param {object | null | undefined} stats - `projections.values.sessionStats`.
 * @param {object | null | undefined} usage - `projections.values.tokenUsage`.
 * @returns {{ usage: { input: number, output: number, total: number, cacheRead: number, cacheWrite: number } | null, turns: number, steps: number, tokPerSec: number | null }} the additive status fields.
 */
export function sessionUsageFromProjections(stats, usage) {
  const stat = stats !== null && typeof stats === 'object' ? stats : {}
  const tokens = usage !== null && typeof usage === 'object' ? usage : {}

  /** A non-negative count; anything unusable reads as zero. */
  const count = value => {
    const number = Number(value)
    return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0
  }
  /** A non-negative amount; anything unusable reads as zero. */
  const amount = value => {
    const number = Number(value)
    return Number.isFinite(number) && number > 0 ? number : 0
  }

  const turns = count(stat.turns)
  const steps = count(stat.steps)
  const decodeMs = amount(stat.decodeMs)
  const decodeTokens = amount(stat.decodeTokens)
  let tokPerSec = null
  if (decodeMs > 0 && decodeTokens > 0) {
    const rate = decodeTokens / (decodeMs / 1000)
    if (Number.isFinite(rate) && rate >= 0) tokPerSec = Math.round(rate * 10) / 10
  }

  const input = amount(tokens.uncachedInputTokens)
  const output = amount(tokens.outputTokens)
  const cacheRead = amount(tokens.cacheReadTokens)
  const cacheWrite = amount(tokens.cacheWriteTokens)
  const total = input + output + cacheRead + cacheWrite
  return {
    usage: total > 0 ? { input, output, total, cacheRead, cacheWrite } : null,
    turns,
    steps,
    tokPerSec,
  }
}
