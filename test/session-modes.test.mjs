/**
 * Every client session mode must be a host session mode.
 *
 *   node test/session-modes.test.mjs
 *
 * The client grew a `guide` (导读) mode; the host's fork allowlist did not, so
 * every 导读 session was rejected as `bad-mode` and silently fell back to a
 * plain session without the shared chapter prefix. This guard keeps the two
 * lists in step. N7b narrowed the chat surface to 答疑 / 习题 but kept the
 * legacy modes in both lists, because old general / extract / guide sessions
 * must still parse and fork.
 */
import { ALL_MODES, CHAT_SLOTS, SESSION_TYPES, sessionModesFor } from '../src/client/shared/session-modes.js'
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
// N7b: 会话(general) merged into 答疑, so general left the chat surface. Both
// lists keep it: an old branch record and an old title still have to resolve.
ok('the chat slots are qa and exercise', CHAT_SLOTS.join('|') === 'qa|exercise', CHAT_SLOTS)
ok('every chat slot is a host mode', CHAT_SLOTS.every(mode => SESSION_MODES.includes(mode)), {
  slots: CHAT_SLOTS,
  host: SESSION_MODES,
})
ok('the host still accepts the legacy general mode', SESSION_MODES.includes('general'), SESSION_MODES)
ok('the client list still parses the legacy general mode', ALL_MODES.includes('general'), ALL_MODES)
// N7b: the general workflow (the default one) used to offer only the universal
// 会话 type; with that type merged into 答疑 it must offer the two chat slots,
// or the chapter session panel would have no group at all.
ok('the general workflow offers the two chat slots',
  sessionModesFor('').join('|') === CHAT_SLOTS.join('|'), sessionModesFor(''))
ok('the math workflow keeps the legacy types (old records still parse)',
  sessionModesFor('math').includes('general')
  && sessionModesFor('math').includes('qa') && sessionModesFor('math').includes('exercise'),
  sessionModesFor('math'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exit(1)
}
