/**
 * C3: the chat status line and its pure data/geometry helpers.
 *
 * One row, three blocks: `turns/steps · tok/s | total tok · cache hit% | ring context%`.
 * The line is presentation only — it never starts a job, writes storage or asks
 * the model. Data arrives from `GET /pdfdesk/context` (see `context.js`).
 *
 * The labels are passed in by the pane (localised there), so this module stays
 * free of `locale` imports and can be server-rendered in tests. Logs of older
 * sessions may lack `usage`/`time`; every helper degrades to `—` or `0` instead
 * of throwing.
 *
 * @module dsh-pdf-workbench/client/features/chat/status-bar
 */
import { h } from '../../shared/react.js'

/** Radius inside the 20×20 ring viewBox; 2.5px stroke leaves a 0.75px margin. */
const RING_RADIUS = 8

/** The circumference the dash geometry is based on. */
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

/** Fallback labels for a bare render; the pane always passes localised ones. */
const DEFAULT_LABELS = Object.freeze({
  steps: 'Steps',
  counts: '{turns} turns {steps} steps',
  tokens: 'Total tok',
  cache: 'Cache hit',
  context: 'Context',
})

/** One row; wraps instead of overflowing a narrow split pane. */
const ROOT_STYLE = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '12px',
  minWidth: 0,
  padding: '4px 0',
  color: 'var(--pdf-text-sub)',
  fontSize: '12px',
  lineHeight: 1.4,
}

/** One block; the separator belongs inside, not between blocks. */
const BLOCK_STYLE = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  minWidth: 0,
  whiteSpace: 'nowrap',
}

/** The thin `·` between the two values of one block. */
const SEP_STYLE = { color: 'var(--pdf-border-strong)' }

/** The live-turn dot; no text, so it needs no locale key. */
const DOT_STYLE = {
  width: '6px',
  height: '6px',
  borderRadius: '50%',
  background: 'var(--pdf-accent)',
  flex: '0 0 auto',
}

/** Ring plus its visible percentage. */
const RING_STYLE = { display: 'inline-flex', alignItems: 'center', gap: '4px' }

/**
 * A finite non-negative number, or the fallback.
 * @param {unknown} value - raw value.
 * @param {number} [fallback] - value when unusable.
 * @returns {number} the sanitized number.
 */
function nonNegative(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : fallback
}

/**
 * Clamp a ring/pressure ratio to 0..1.
 * @param {unknown} value - raw ratio.
 * @returns {number} the clamped ratio.
 */
function clampUnit(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.min(1, Math.max(0, number))
}

/**
 * Sanitize one usage object from the context route.
 * @param {unknown} value - `payload.usage`.
 * @returns {{ input: number, output: number, total: number, cacheRead: number, cacheWrite: number } | null} the usage.
 */
function normalizeUsage(value) {
  if (value === null || value === undefined || typeof value !== 'object') return null
  const record = /** @type {{ input?: unknown, output?: unknown, total?: unknown, cacheRead?: unknown, cacheWrite?: unknown }} */ (value)
  return {
    input: nonNegative(record.input),
    output: nonNegative(record.output),
    total: nonNegative(record.total),
    cacheRead: nonNegative(record.cacheRead),
    cacheWrite: nonNegative(record.cacheWrite),
  }
}

/**
 * Normalize one context response into the shape the status bar renders.
 *
 * Accepts both the raw `GET /pdfdesk/context` payload and an already-normalized
 * value, so the hook's output can be passed back without a second shape.
 *
 * @param {unknown} payload - the route payload, or a normalized value.
 * @returns {{ ratio: number, tokens: number, window: number, usage: { input: number, output: number, total: number, cacheRead: number, cacheWrite: number } | null, turns: number, steps: number, tokPerSec: number | null, cacheHit: number | null, source: string }} the view.
 */
export function chatStatusData(payload) {
  const source = payload !== null && typeof payload === 'object'
    ? /** @type {{ context?: unknown, tokens?: unknown, window?: unknown, ratio?: unknown, usage?: unknown, turns?: unknown, steps?: unknown, tokPerSec?: unknown, source?: unknown }} */ (payload)
    : {}
  const context = source.context !== null && typeof source.context === 'object'
    ? /** @type {{ tokens?: unknown, window?: unknown, ratio?: unknown, source?: unknown }} */ (source.context)
    : null
  const tokens = nonNegative(context === null ? source.tokens : context.tokens)
  const windowSize = nonNegative(context === null ? source.window : context.window)
  const rawRatio = context === null ? source.ratio : context.ratio
  const ratio = rawRatio === undefined || rawRatio === null
    ? (windowSize > 0 ? clampUnit(tokens / windowSize) : 0)
    : clampUnit(rawRatio)
  const usage = normalizeUsage(source.usage)
  const turns = Math.floor(nonNegative(source.turns))
  const steps = Math.floor(nonNegative(source.steps))
  const rate = Number(source.tokPerSec)
  const tokPerSec = Number.isFinite(rate) && rate >= 0 ? rate : null
  const cacheInput = usage === null ? 0 : usage.input + usage.cacheRead + usage.cacheWrite
  const cacheHit = usage !== null && cacheInput > 0
    ? Math.min(1, Math.max(0, usage.cacheRead / cacheInput))
    : null
  const sourceName = context === null ? source.source : context.source
  return {
    ratio,
    tokens,
    window: windowSize,
    usage,
    turns,
    steps,
    tokPerSec,
    cacheHit,
    source: typeof sourceName === 'string' ? sourceName : '',
  }
}

/**
 * Ring geometry for one ratio. The visible ring is a dashed circle whose
 * dasharray is the whole circumference and whose dashoffset hides the unfilled
 * part, so a ratio of 0 draws no accent arc and 1 closes the ring.
 * @param {unknown} ratio - context ratio.
 * @returns {{ radius: number, circumference: number, offset: number, ratio: number }} the geometry.
 */
export function chatRingGeometry(ratio) {
  const clamped = clampUnit(ratio)
  return {
    radius: RING_RADIUS,
    circumference: RING_CIRCUMFERENCE,
    offset: RING_CIRCUMFERENCE * (1 - clamped),
    ratio: clamped,
  }
}

/**
 * Compact token total for the 12px line.
 * @param {{ total: number } | null} usage - sanitized usage.
 * @returns {string} e.g. `880`, `12.9k`, `1.2M`, or `—`.
 */
function tokenText(usage) {
  if (usage === null) return '—'
  const total = usage.total
  if (total < 1000) return String(total)
  if (total >= 1e6) {
    const scaled = total / 1e6
    return `${scaled.toFixed(scaled >= 100 ? 0 : 1).replace(/\.0$/u, '')}M`
  }
  const scaled = total / 1000
  return `${scaled.toFixed(scaled >= 100 ? 0 : 1).replace(/\.0$/u, '')}k`
}

/**
 * Rate text in the native pill's shape: whole tokens from ten up, one decimal
 * below; an unknown rate stays a dash.
 * @param {number | null} tokPerSec - tokens per second.
 * @returns {string} e.g. `65 tok/s`, `9.4 tok/s` or `— tok/s`.
 */
function rateText(tokPerSec) {
  if (tokPerSec === null) return '— tok/s'
  const clamped = Math.max(0, tokPerSec)
  const rounded = clamped >= 10 ? Math.round(clamped) : Math.round(clamped * 10) / 10
  return `${rounded} tok/s`
}

/**
 * Cache-hit text. `cacheHit` is the input-side cache share:
 * `cacheRead / (input + cacheRead)`, already clamped to 0..1.
 * @param {number | null} cacheHit - fraction, or null when unknown.
 * @param {string} label - localised label.
 * @returns {string} e.g. `缓存命中 85%` or `缓存命中 —`.
 */
function cacheText(cacheHit, label) {
  if (cacheHit === null) return `${label} —`
  return `${label} ${Math.round(cacheHit * 100)}%`
}

/**
 * Fill missing labels without importing the locale table.
 * @param {unknown} value - caller labels.
 * @returns {{ steps: string, counts: string, tokens: string, cache: string, context: string }} complete labels.
 */
function labelSet(value) {
  const source = value !== null && typeof value === 'object' ? value : {}
  const pick = key => typeof source[key] === 'string' && source[key] !== '' ? source[key] : DEFAULT_LABELS[key]
  return {
    steps: pick('steps'),
    counts: pick('counts'),
    tokens: pick('tokens'),
    cache: pick('cache'),
    context: pick('context'),
  }
}

/**
 * Fill the native-style counts template with the session's turns and steps.
 * @param {string} template - e.g. `{turns} 轮 {steps} 步`.
 * @param {number} turns - whole-session turns.
 * @param {number} steps - whole-session closed steps.
 * @returns {string} the filled label.
 */
function countsText(template, turns, steps) {
  return template.replaceAll('{turns}', String(turns)).replaceAll('{steps}', String(steps))
}

/**
 * The chat status bar. Renders the three blocks from normalized data, with the
 * native whole-session `turns` and `steps` in the first block.
 * @param {{ data?: object | null, running?: boolean, labels?: { steps?: string, counts?: string, tokens?: string, cache?: string, context?: string } }} props - view data, live flag and localised labels.
 * @returns {import('react').ReactElement} the row.
 */
export function ChatStatusBar(props) {
  const shown = props !== null && props !== undefined ? props : {}
  const labels = labelSet(shown.labels)
  const data = chatStatusData(shown.data)
  const geometry = chatRingGeometry(data.ratio)
  const percent = Math.round(geometry.ratio * 100)
  return h('div', {
    className: 'md-chat-status md-flux-telemetry',
    'data-running': shown.running === true ? 'true' : 'false',
    'data-source': data.source === '' ? undefined : data.source,
  },
    shown.running === true
      ? h('span', { className: 'md-flux-running-dot', 'aria-hidden': 'true' })
      : null,
    h('span', { className: 'md-flux-stat', 'data-block': 'steps' },
      h('strong', null, countsText(labels.counts, data.turns, data.steps)),
      h('span', { className: 'md-flux-stat-sep', 'aria-hidden': 'true' }, '·'),
      h('strong', null, rateText(data.tokPerSec))),
    h('span', { className: 'md-flux-stat', 'data-block': 'tokens' },
      h('small', null, labels.tokens),
      h('strong', null, tokenText(data.usage)),
      h('span', { className: 'md-flux-stat-sep', 'aria-hidden': 'true' }, '·'),
      h('small', null, labels.cache),
      h('strong', null, data.cacheHit === null ? '—' : `${Math.round(data.cacheHit * 100)}%`)),
    h('span', { className: 'md-flux-progress', 'data-block': 'context' },
      h('small', null, labels.context),
      h('span', {
        className: 'md-flux-progress-track',
        role: 'progressbar',
        'aria-label': `${labels.context} ${percent}%`,
        'aria-valuemin': 0,
        'aria-valuemax': 100,
        'aria-valuenow': percent,
      },
        h('span', {
          className: 'md-flux-progress-fill',
          'aria-hidden': 'true',
          style: { width: `${percent}%` },
        })),
      h('strong', { 'aria-hidden': 'true' }, `${percent}%`))
  )
}
