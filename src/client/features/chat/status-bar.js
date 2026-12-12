/**
 * C3: the chat status line and its pure data/geometry helpers.
 *
 * One row, three blocks: `steps · tok/s | total tok · cache hit% | ring context%`.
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
 * @returns {{ input: number, output: number, total: number, cacheRead: number } | null} the usage.
 */
function normalizeUsage(value) {
  if (value === null || value === undefined || typeof value !== 'object') return null
  const record = /** @type {{ input?: unknown, output?: unknown, total?: unknown, cacheRead?: unknown }} */ (value)
  return {
    input: nonNegative(record.input),
    output: nonNegative(record.output),
    total: nonNegative(record.total),
    cacheRead: nonNegative(record.cacheRead),
  }
}

/**
 * Normalize one context response into the shape the status bar renders.
 *
 * Accepts both the raw `GET /pdfdesk/context` payload and an already-normalized
 * value, so the hook's output can be passed back without a second shape.
 *
 * @param {unknown} payload - the route payload, or a normalized value.
 * @returns {{ ratio: number, tokens: number, window: number, usage: { input: number, output: number, total: number, cacheRead: number } | null, steps: number, tokPerSec: number | null, cacheHit: number | null, source: string }} the view.
 */
export function chatStatusData(payload) {
  const source = payload !== null && typeof payload === 'object'
    ? /** @type {{ context?: unknown, tokens?: unknown, window?: unknown, ratio?: unknown, usage?: unknown, steps?: unknown, tokPerSec?: unknown, source?: unknown }} */ (payload)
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
  const steps = Math.floor(nonNegative(source.steps))
  const rate = Number(source.tokPerSec)
  const tokPerSec = Number.isFinite(rate) && rate >= 0 ? rate : null
  const cacheInput = usage === null ? 0 : usage.input + usage.cacheRead
  const cacheHit = usage !== null && cacheInput > 0
    ? Math.min(1, Math.max(0, usage.cacheRead / cacheInput))
    : null
  const sourceName = context === null ? source.source : context.source
  return {
    ratio,
    tokens,
    window: windowSize,
    usage,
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
 * Rate text without a trailing `.0`; an unknown rate stays a dash.
 * @param {number | null} tokPerSec - tokens per second.
 * @returns {string} e.g. `65.6 tok/s` or `— tok/s`.
 */
function rateText(tokPerSec) {
  if (tokPerSec === null) return '— tok/s'
  const rounded = Math.round(tokPerSec * 10) / 10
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
 * @returns {{ steps: string, tokens: string, cache: string, context: string }} complete labels.
 */
function labelSet(value) {
  const source = value !== null && typeof value === 'object' ? value : {}
  const pick = key => typeof source[key] === 'string' && source[key] !== '' ? source[key] : DEFAULT_LABELS[key]
  return {
    steps: pick('steps'),
    tokens: pick('tokens'),
    cache: pick('cache'),
    context: pick('context'),
  }
}

/**
 * The chat status bar. Renders the three blocks from normalized data; no turn
 * count is shown, only the current turn's step count.
 * @param {{ data?: object | null, running?: boolean, labels?: { steps?: string, tokens?: string, cache?: string, context?: string } }} props - view data, live flag and localised labels.
 * @returns {import('react').ReactElement} the row.
 */
export function ChatStatusBar(props) {
  const shown = props !== null && props !== undefined ? props : {}
  const labels = labelSet(shown.labels)
  const data = chatStatusData(shown.data)
  const geometry = chatRingGeometry(data.ratio)
  const percent = Math.round(geometry.ratio * 100)
  return h('div', {
    className: 'md-chat-status',
    'data-running': shown.running === true ? 'true' : 'false',
    'data-source': data.source === '' ? undefined : data.source,
    style: ROOT_STYLE,
  },
    shown.running === true ? h('span', { 'aria-hidden': 'true', style: DOT_STYLE }) : null,
    h('span', { 'data-block': 'steps', style: BLOCK_STYLE },
      `${labels.steps} ${data.steps}`,
      h('span', { style: SEP_STYLE }, ' · '),
      rateText(data.tokPerSec)),
    h('span', { 'data-block': 'tokens', style: BLOCK_STYLE },
      `${labels.tokens} ${tokenText(data.usage)}`,
      h('span', { style: SEP_STYLE }, ' · '),
      cacheText(data.cacheHit, labels.cache)),
    h('span', { 'data-block': 'context', style: BLOCK_STYLE },
      h('span', { style: RING_STYLE },
        h('svg', {
          viewBox: '0 0 20 20',
          width: 20,
          height: 20,
          role: 'img',
          'aria-label': `${labels.context} ${percent}%`,
          focusable: 'false',
          style: { display: 'block', flex: '0 0 auto' },
        },
          h('circle', {
            cx: 10,
            cy: 10,
            r: geometry.radius,
            fill: 'none',
            stroke: 'var(--pdf-border)',
            strokeWidth: '2.5',
          }),
          h('circle', {
            cx: 10,
            cy: 10,
            r: geometry.radius,
            fill: 'none',
            stroke: 'var(--pdf-accent)',
            strokeWidth: '2.5',
            strokeLinecap: 'round',
            strokeDasharray: `${geometry.circumference} ${geometry.circumference}`,
            strokeDashoffset: geometry.offset,
            transform: 'rotate(-90 10 10)',
          })),
        h('span', { 'aria-hidden': 'true' }, `${percent}%`)))
  )
}
