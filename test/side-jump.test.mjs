/**
 * The right column's "跳到会话" menu: it lists every conversation the chapter
 * has instead of one entry per mode.
 *
 *   node test/side-jump.test.mjs
 *
 * Once 另起 created `答疑` and `答疑·精读（续 2）`, a per-mode entry could not
 * name the session the user meant. The menu now asks the host session list for
 * the chapter's own sessions, newest first, and keeps a separate "new" row per
 * mode. Drafts (`blank: true`) stay out: they have no turn to resume.
 */
import { readFileSync } from 'node:fs'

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

const side = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
const locale = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')

/* ----- the lookup ----- */

ok('the preview lists a chapter\'s sessions instead of one per mode',
  side.includes('const chapterSessions = (book, code) =>') && !side.includes('const findSession = mode =>'))
ok('the chapter is a parameter, so a chapter switch cannot reuse a stale one',
  side.includes('chapterSessions(state.bookId, state.code)'))
ok('archived, subagent and draft sessions are skipped',
  side.includes('archivedRef.current.has(id)')
  && side.includes("summary.origin === 'subagent'")
  && side.includes('summary.blank === true'))
ok('a session whose title names no mode is skipped',
  side.includes('parsed === null || parsed.mode === null'))
ok('only the chapter\'s own sessions are listed',
  side.includes('parsed.bookKey !== book || parsed.code !== code'))
ok('the list is newest first with a stable title tiebreak',
  side.includes('right.updatedAt - left.updatedAt || left.label.localeCompare(right.label)'))
ok('the binding prefix is stripped from the menu label',
  side.includes("String(summary.title).replace(SESSION_TITLE, '$3').trim()"))
ok('the title regex is imported from the session state module',
  side.includes("import { SESSION_TITLE, parseSessionTitle, useSessionList } from '../sessions/state.js'"))

/* ----- the menu ----- */

ok('every listed session opens itself',
  side.includes('conversations.map(entry => ({') && side.includes('openHostSession(entry.id)'))
ok('a failed open still reports the unavailable session service',
  side.includes("notifySide(format('sessionUnavailable'))"))
ok('one new-conversation row per chat slot remains (no extract/guide)',
  side.includes("import { CHAT_SLOTS } from '../../shared/session-modes.js'")
  && side.includes('...CHAT_SLOTS.map(mode => ({')
  && side.includes('separatorBefore: mode === CHAT_SLOTS[0]')
  && side.includes('label: `＋ ${format(`mode.${mode}`)}`')
  && side.includes('requestDeskSession(state.bookId, state.code, mode)'))
ok('an empty chapter says so before the new rows',
  side.includes("format('sideSessionsEmpty')") && side.includes("id: 'session-none'"))
ok('the empty row is disabled, not a dead action',
  side.includes("label: format('sideSessionsEmpty'), disabled: true"))
ok('the empty key exists in both dictionaries',
  locale.includes("sideSessionsEmpty: '还没有对话'") && locale.includes("sideSessionsEmpty: 'No conversations yet'"))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SIDE JUMP FAILED (${failures})`)
  process.exit(1)
}
console.log('side jump ok')
