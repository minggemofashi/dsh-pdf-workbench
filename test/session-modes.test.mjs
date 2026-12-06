/**
 * Every client session mode must be a host session mode.
 *
 *   node test/session-modes.test.mjs
 *
 * The client grew a `guide` (导读) mode; the host's fork allowlist did not, so
 * every 导读 session was rejected as `bad-mode` and silently fell back to a
 * plain session without the shared chapter prefix. This guard keeps the two
 * lists in step.
 */
import { ALL_MODES, SESSION_TYPES } from '../src/client/shared/session-modes.js'
import { SESSION_MODES } from '../src/host/chapter-sessions.js'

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

ok('the client exposes guide', ALL_MODES.includes('guide'), ALL_MODES)
ok('the host accepts guide', SESSION_MODES.includes('guide'), SESSION_MODES)
ok('every client mode is a host mode', ALL_MODES.every(mode => SESSION_MODES.includes(mode)), {
  client: ALL_MODES,
  host: SESSION_MODES,
})
ok('every session type is a host mode', SESSION_TYPES.every(type => SESSION_MODES.includes(type.id)), SESSION_TYPES.map(type => type.id))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exit(1)
}
