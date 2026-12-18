/**
 * C3 client module: the status-bar data shape, ring geometry and render.
 *
 *   node test/chat-status-bar.test.mjs
 *
 * The pure normalizer is checked against a real `GET /pdfdesk/context` payload
 * and against its own output (the hook passes normalized data back in). The
 * ring geometry is checked at 0 / 0.5 / 1 and with out-of-range input. The
 * server render pins the three blocks, the aria label, the whole-session
 * turns/steps text and the progress bar. `chatContextQuery` pins the one route
 * the hook asks for.
 */
import { readFileSync } from 'node:fs'

import { chatContextQuery, CHAT_CONTEXT_POLL_MS } from '../src/client/features/chat/context.js'
import { ChatStatusBar, chatRingGeometry, chatStatusData } from '../src/client/features/chat/status-bar.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/** Approximate float compare for geometry. */
function close(left, right) {
  return Math.abs(left - right) < 1e-9
}

/* ------------------------------------------------------------- normalize -- */

const payload = {
  ok: true,
  sessionId: 's-1',
  context: { tokens: 35000, window: 100000, ratio: 0.35, source: 'live' },
  usage: { input: 1000, output: 100, total: 10000, cacheRead: 850, cacheWrite: 0 },
  turns: 2,
  steps: 4,
  tokPerSec: 12.34,
}
const view = chatStatusData(payload)
ok('context ratio/tokens/window are read from the context block',
  view.ratio === 0.35 && view.tokens === 35000 && view.window === 100000, view)
ok('usage is normalized to input/output/total/cacheRead/cacheWrite',
  view.usage?.input === 1000 && view.usage?.output === 100 && view.usage?.total === 10000
  && view.usage?.cacheRead === 850 && view.usage?.cacheWrite === 0, view.usage)
ok('turns, steps and tokPerSec pass through', view.turns === 2 && view.steps === 4 && view.tokPerSec === 12.34, view)
ok('cacheHit is the input-side cache share', close(view.cacheHit, 850 / 1850), view.cacheHit)
ok('source is preserved', view.source === 'live', view.source)

const again = chatStatusData(view)
ok('the normalizer accepts its own output', JSON.stringify(again) === JSON.stringify(view), again)

ok('ratio above 1 is clamped', chatStatusData({ context: { ratio: 1.4, tokens: 0, window: 0 } }).ratio === 1)
ok('negative ratio is clamped to 0', chatStatusData({ context: { ratio: -0.2, tokens: 0, window: 0 } }).ratio === 0)
ok('a missing ratio is derived from tokens / window',
  chatStatusData({ context: { tokens: 50, window: 200 } }).ratio === 0.25)
const empty = chatStatusData(null)
ok('a missing payload is all zeroes and nulls',
  empty.ratio === 0 && empty.tokens === 0 && empty.window === 0 && empty.usage === null
  && empty.turns === 0 && empty.steps === 0 && empty.tokPerSec === null && empty.cacheHit === null && empty.source === '', empty)
ok('no usage means no cache hit',
  chatStatusData({ context: null, usage: null }).cacheHit === null)
ok('a fully cached input side is 100%',
  chatStatusData({ context: null, usage: { input: 0, output: 7, total: 7, cacheRead: 500 } }).cacheHit === 1)
ok('an input side with no cache read is 0%',
  chatStatusData({ context: null, usage: { input: 500, output: 7, total: 507, cacheRead: 0 } }).cacheHit === 0)
ok('a mixed input side uses cacheRead / (input + cacheRead)',
  close(chatStatusData({ context: null, usage: { input: 750, output: 1, total: 1001, cacheRead: 250 } }).cacheHit, 0.25))
ok('cache writes join the input-side denominator',
  close(chatStatusData({ context: null, usage: { input: 400, output: 1, total: 1001, cacheRead: 250, cacheWrite: 350 } }).cacheHit, 0.25))
ok('an empty input side is unknown',
  chatStatusData({ context: null, usage: { input: 0, output: 7, total: 7, cacheRead: 0 } }).cacheHit === null)
ok('negative usage fields are clamped to 0',
  chatStatusData({ context: null, usage: { input: -5, output: -1, total: -9, cacheRead: -2, cacheWrite: -3 } }).usage?.total === 0)
ok('a fractional turn and step count floors', chatStatusData({ context: null, turns: 2.9, steps: 3.9 }).turns === 2
  && chatStatusData({ context: null, turns: 2.9, steps: 3.9 }).steps === 3)
ok('a negative rate degrades to null', chatStatusData({ context: null, tokPerSec: -1 }).tokPerSec === null)

/* -------------------------------------------------------------- geometry -- */

const zero = chatRingGeometry(0)
ok('ring radius is 8 inside the 20x20 box', zero.radius === 8, zero)
ok('ring circumference is 2πr', close(zero.circumference, 2 * Math.PI * 8), zero.circumference)
ok('ratio 0 hides the whole arc', close(zero.offset, zero.circumference), zero.offset)
const half = chatRingGeometry(0.5)
ok('ratio 0.5 offsets half the circumference', close(half.offset, half.circumference / 2), half.offset)
const full = chatRingGeometry(1)
ok('ratio 1 closes the ring', full.offset === 0, full.offset)
ok('out-of-range geometry clamps', chatRingGeometry(2).ratio === 1 && chatRingGeometry(-1).ratio === 0)

/* ----------------------------------------------------------------- route -- */

ok('chatContextQuery uses the existing context route',
  chatContextQuery('abc-123') === 'context?session=abc-123', chatContextQuery('abc-123'))
ok('chatContextQuery encodes the session id',
  chatContextQuery('a b/c') === `context?session=${encodeURIComponent('a b/c')}`, chatContextQuery('a b/c'))
ok('chatContextQuery omits an empty id', chatContextQuery('') === 'context' && chatContextQuery(null) === 'context')
ok('the running poll interval is 2 seconds', CHAT_CONTEXT_POLL_MS === 2000, CHAT_CONTEXT_POLL_MS)

/* ----------------------------------------------------------------- render -- */

const statusSource = readFileSync(new URL('../src/client/features/chat/status-bar.js', import.meta.url), 'utf8')
ok('the status module does not import the locale table',
  !/from\s+['"][^'"]*locale\.js['"]/u.test(statusSource))

let renderToStaticMarkup = null
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the status render check is skipped')
}
if (renderToStaticMarkup !== null) {
  const { createElement } = await import('react')
  const labels = { steps: '步数', counts: '{turns} 轮 {steps} 步', tokens: '总 tok', cache: '缓存命中', context: '上下文' }
  const html = renderToStaticMarkup(createElement(ChatStatusBar, { data: view, running: false, labels }))
  ok('the bar renders its one FLUX telemetry row and three blocks',
    html.includes('class="md-chat-status md-flux-telemetry"') && html.includes('data-block="steps"')
    && html.includes('data-block="tokens"') && html.includes('data-block="context"')
    && html.indexOf('data-block="steps"') < html.indexOf('data-block="tokens"')
    && html.indexOf('data-block="tokens"') < html.indexOf('data-block="context"'), html.slice(0, 500))
  ok('block one is just the counts and the token rate, with no steps prefix',
    html.includes('data-block="steps"><strong>2 轮 4 步</strong>') && html.includes('>12 tok/s</strong>')
    && !html.includes('<small>步数</small>'), html.slice(0, 500))
  ok('block two shows the compact total and the cache hit',
    html.includes('<small>总 tok</small><strong>10k</strong>')
    && html.includes('<small>缓存命中</small><strong>46%</strong>'), html.slice(0, 700))
  ok('block three is a real progress bar with the context percentage and aria value',
    html.includes('role="progressbar"') && html.includes('35%')
    && html.includes('aria-label="上下文 35%"') && html.includes('aria-valuenow="35"')
    && html.includes('style="width:35%"'), html.slice(0, 1000))
  ok('the old circular SVG ring is gone',
    !html.includes('<svg') && !html.includes('<circle'), html.slice(0, 900))
  ok('block one shows the whole-session turns and steps together', html.includes('<strong>2 轮 4 步</strong>'), html.slice(0, 900))
  ok('an idle bar marks itself not running', html.includes('data-running="false"'), html)

  const running = renderToStaticMarkup(createElement(ChatStatusBar, { data: payload, running: true, labels }))
  ok('a running bar marks itself and shows the accent dot',
    running.includes('data-running="true"') && running.includes('class="md-flux-running-dot"'), running.slice(0, 500))
  ok('a raw route payload renders through the same normalizer',
    running.includes('<strong>10k</strong>') && running.includes('<strong>46%</strong>')
    && running.includes('aria-valuenow="35"'), running.slice(0, 800))

  const bare = renderToStaticMarkup(createElement(ChatStatusBar, {}))
  ok('a bare render uses fallback labels and does not throw',
    bare.includes('0 turns 0 steps') && bare.includes('Total tok') && bare.includes('Context')
    && !bare.includes('<small>Steps</small>'), bare)
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT STATUS BAR FAILED (${failures})`)
  process.exit(1)
}
console.log('chat status bar ok')
