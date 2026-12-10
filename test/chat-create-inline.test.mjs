/**
 * P3-2d: a chat slot names its new session immediately.
 *
 *   node test/chat-create-inline.test.mjs
 *
 * Plain Node, source assertions only. The real behaviour (a rename on the
 * brand-new branch, before its first turn) needs the running UI; this test
 * pins what a regression would break: the inline-only guard, the ordering
 * before the link row, and the old entry points staying untouched.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-create-inline
 */
import { readFileSync } from 'node:fs'

const SOURCE = readFileSync(new URL('../src/client/features/sessions/create.js', import.meta.url), 'utf8')
const PANE = readFileSync(new URL('../src/client/features/chat/pane.js', import.meta.url), 'utf8')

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

/* the four chat options still default off -------------------------------- */
// P3-2f adds `prefixOnly`; it defaults off too, so the P3-2d inline rename path
// (and every old caller) is unchanged unless a caller asks for it.
ok('the inline / ensureOcr / requirePrefix / prefixOnly switches still default off',
  /options\.inline === true/u.test(SOURCE)
  && /options\.ensureOcr === true/u.test(SOURCE)
  && /options\.requirePrefix === true/u.test(SOURCE)
  && /options\.prefixOnly === true/u.test(SOURCE))

/* the inline rename ------------------------------------------------------ */
const guard = /if\s*\(\s*inline\s*&&\s*sessionId\s*!==\s*\u0027\u0027\s*\)\s*\{/u.exec(SOURCE)
ok('the title guard is inline-only', guard !== null)
const guardAt = guard === null ? -1 : guard.index
ok('the inline guard names the new branch from the pending title',
  guardAt !== -1 && SOURCE.slice(guardAt, guardAt + 320).includes('renameSession(sessionId, title)'))

const branchAt = SOURCE.indexOf('branchInfo = await ensureSharedBranch')
const renameAt = SOURCE.indexOf('renameSession(sessionId, title)')
const linkAt = SOURCE.indexOf('request(\u0027POST\u0027, \u0027links\u0027')
ok('the branch, the rename and the link row are all present',
  branchAt !== -1 && renameAt !== -1 && linkAt !== -1, [branchAt, renameAt, linkAt])
ok('the inline rename lands after the branch and before the link row',
  renameAt > branchAt && renameAt < linkAt, [branchAt, renameAt, linkAt])

/* the old entry points --------------------------------------------------- */
ok('the old entry points keep their created notice',
  /showNotice\(\s*format\(\s*\u0027sessionCreated\u0027/u.test(SOURCE))
const renameCalls = SOURCE.match(/renameSession\(/gu) ?? []
ok('create.js keeps exactly three rename call sites (settle / fallback / inline)',
  renameCalls.length === 3, renameCalls.length)
ok('the chat pane never renames a session itself', !PANE.includes('renameSession'))

/* the title algorithm ---------------------------------------------------- */
ok('the title algorithm is unchanged',
  SOURCE.includes('const title = `[${book.id} ${chapter.code}] ${modeTitle}${tierTitle}'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT CREATE INLINE FAILED (${failures})`)
  process.exit(1)
}
console.log('chat create inline ok')
