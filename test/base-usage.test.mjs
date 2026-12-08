/**
 * The chapter prefix reports what it cost: every assistant step's usage adds up.
 *
 *   node test/base-usage.test.mjs
 *
 * The Host runs the base turn as several steps (scan pages, then the map); the
 * modal must show the sum, not the last step, and must fall back to "unknown"
 * when the provider sent no usage at all.
 */
import { sumSessionUsage } from '../src/host/base-session.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const events = [
  { type: 'assistant/message', seq: 1, data: { usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110 } } },
  { type: 'assistant/message', seq: 2, data: { usage: { inputTokens: 200, outputTokens: 20, totalTokens: 330, cacheReadTokens: 110 } } },
  { type: 'tool/result', seq: 3, data: { ok: true } },
  { type: 'assistant/message', seq: 4, data: { usage: { inputTokens: 300, outputTokens: 30, totalTokens: 440, cacheReadTokens: 110 } } },
]
const sum = sumSessionUsage(events)
ok('the total adds every assistant step', sum?.total === 880, sum)
ok('input and output are kept separately', sum?.input === 600 && sum?.output === 60, sum)
ok('cache reads are kept separately', sum?.cacheRead === 220, sum)
ok('a log without usage reads as unknown', sumSessionUsage([{ type: 'assistant/message', seq: 1, data: {} }]) === null)
ok('non-assistant events are ignored', sumSessionUsage([{ type: 'tool/result', data: { usage: { totalTokens: 99 } } }]) === null)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BASE USAGE FAILED (${failures})`)
  process.exit(1)
}
console.log('base usage ok')
