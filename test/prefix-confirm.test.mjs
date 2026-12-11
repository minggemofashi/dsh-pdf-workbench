/**
 * A new chapter prefix says what it costs and waits for 确定 before jumping.
 *
 *   node test/prefix-confirm.test.mjs
 *
 * `base.created` is the only event that pays for the prefix; a branch created
 * under an existing base must keep the old instant jump. The modal is the same
 * one that shows the wait, now with a done state and one primary action.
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

const sessions = readFileSync(new URL('../src/client/features/sessions/index.js', import.meta.url), 'utf8')
const create = readFileSync(new URL('../src/client/features/sessions/create.js', import.meta.url), 'utf8')
const dialogs = readFileSync(new URL('../src/client/app/panes/dialogs.js', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')
const locale = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')
const baseSession = readFileSync(new URL('../src/host/base-session.js', import.meta.url), 'utf8')
const chapterRoute = readFileSync(new URL('../src/host/routes/chapter.js', import.meta.url), 'utf8')

ok('the client reads base.created, not only branch.created',
  sessions.includes('baseCreated: base !== null') && sessions.includes('base.created === true'))
ok('the base session sums per-step token usage',
  baseSession.includes('sumSessionUsage') && baseSession.includes('usage = sumSessionUsage'))
ok('the route returns the base usage with the branch',
  chapterRoute.includes('usage: base.usage ?? null'))
ok('the client forwards the token total to the modal',
  // The gate is deliberate: a reused (cached) prefix paid nothing, so the done
  // state gets `null` and the modal shows the "cost unknown" line instead of a
  // historical total. Only a base this click created carries a token cost.
  sessions.includes('total: Number(base.usage.total)')
  && create.includes('usage: branchInfo')
  && create.includes('baseCreated === true ? branchInfo.usage ?? null : null'))
ok('the confirm only fires when the base session was created',
  create.includes('branchInfo.baseCreated === true'))
ok('the done modal waits for the user',
  create.includes('done: true') && create.includes('onConfirm: () =>'))
ok('the jump is gated by the confirmation',
  create.includes('options.jump === true && prefixConfirmed'))
ok('the modal offers a primary 确定 action',
  dialogs.includes("format('prefixDoneConfirm')") && dialogs.includes('wait.onConfirm'))
ok('the token count is formatted into the done text',
  dialogs.includes('wait.usage') && dialogs.includes("format('prefixDoneBody', { tokens:"))
ok('the quiet modal no longer hides the 确定 button',
  theme.includes('.md-modal-quiet .md-prefix-actions button'))
ok('both locales name the token cost and the done state',
  (locale.match(/prefixDoneBody:/gu) ?? []).length === 2
  && (locale.match(/prefixDoneBodyUnknown:/gu) ?? []).length === 2
  && (locale.match(/prefixDoneConfirm:/gu) ?? []).length === 2
  && locale.includes('{tokens}')
  && locale.includes('consumed {tokens} tokens'))
ok('the done state uses the existing modal and token colours',
  theme.includes('.md-prefix-copy') && theme.includes('.md-prefix-check')
  && theme.includes('var(--pdf-accent') && !theme.includes('.md-prefix-check { color: #'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`PREFIX CONFIRM FAILED (${failures})`)
  process.exit(1)
}
console.log('prefix confirm ok')
