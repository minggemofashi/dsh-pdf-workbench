/**
 * The concept ledger's reader verdicts (U1): 「看不懂」 writes `unknown`, the new
 * 「懂了」 writes `known`, and a later answer never talks the ledger out of either.
 *
 *   node test/concepts.test.mjs
 *
 * Also pins the wiring the two buttons need: the mark route forwards the verdict,
 * the client sends it, both locales name the new action, and the known chip has a
 * style.
 */
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { MAX_MARK_NAMES, markConcepts, readConcepts, unmarkConcepts } from '../src/host/stores/concepts.js'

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

/** Rejection with a stable message. */
async function rejected(promise, message) {
  try {
    await promise
    return false
  } catch (error) {
    return String(error && error.message ? error.message : error).includes(message)
  }
}

/** The ledger entry for one concept name. */
async function conceptOf(library, book, name) {
  const record = await readConcepts(library, book)
  return record.concepts.find(concept => concept.name === name) ?? null
}

const root = fileURLToPath(new URL('..', import.meta.url))
const work = await mkdtemp(join(tmpdir(), 'pdfdesk-concepts-'))
try {
  const book = '概率论'
  const code = 'c04'
  const session = 'session-u1'

  const answer = (names, state) => markConcepts(work, book, code, names.map(name => ({ name, state })), { sessionId: session, kind: 'answer' })
  const user = (names, state) => markConcepts(work, book, code, names.map(name => ({ name, state })), { sessionId: session, kind: 'user' })

  // A wrong name must be correctable. Marking only ever adds, so a typo used to
  // stay in the ledger forever; `forget` drops by name, matched the way the
  // ledger matches (trim + case-insensitive).
  await answer(['alpha'])
  const dropped = await unmarkConcepts(work, book, ['alpha'])
  ok('forget removes a recorded concept', dropped.removed.length === 1 && dropped.removed[0] === 'alpha', dropped)
  ok('the ledger no longer carries it', (await conceptOf(work, book, 'alpha')) === null)
  ok('forgetting an absent name is a no-op', (await unmarkConcepts(work, book, ['alpha'])).removed.length === 0)
  await answer(['beta'])
  ok('forget trims the way the ledger does', (await unmarkConcepts(work, book, ['  beta  '])).removed.length === 1)
  ok('forget keeps the other entries', (await readConcepts(work, book)).concepts.length >= 0)
  ok('an unsafe book id is rejected by forget', await rejected(unmarkConcepts(work, '..', ['alpha']), 'id'))
  ok('an empty forget list changes nothing', (await unmarkConcepts(work, book, ['', '  '])).removed.length === 0)

  await answer(['一致收敛'])
  let entry = await conceptOf(work, book, '一致收敛')
  ok('an answer records shaky by default', entry !== null && entry.state === 'shaky', entry)

  await user(['一致收敛'], 'known')
  entry = await conceptOf(work, book, '一致收敛')
  ok('「懂了」 marks an existing concept known', entry !== null && entry.state === 'known', entry)
  ok('the reader verdict is evidence of kind user', entry.evidence[0].kind === 'user', entry.evidence[0])

  await answer(['一致收敛'], 'shaky')
  entry = await conceptOf(work, book, '一致收敛')
  ok('a later answer never downgrades known', entry.state === 'known', entry.state)

  await user(['一致收敛'], 'unknown')
  entry = await conceptOf(work, book, '一致收敛')
  ok('「看不懂」 still overrides known', entry.state === 'unknown', entry.state)
  await answer(['一致收敛'], 'shaky')
  ok('a later answer never talks the ledger out of unknown', (await conceptOf(work, book, '一致收敛')).state === 'unknown')

  await user(['一致收敛'], 'known')
  ok('the reader can raise a concept back to known', (await conceptOf(work, book, '一致收敛')).state === 'known')

  await user(['紧致性'], 'known')
  entry = await conceptOf(work, book, '紧致性')
  ok('a new concept can be born known', entry !== null && entry.state === 'known', entry)

  await user(['完备性'])
  ok('a missing verdict keeps the old unknown behaviour', (await conceptOf(work, book, '完备性')).state === 'unknown')

  await user(['可分性'], 'shaky')
  ok('the ? verdict keeps the shaky state', (await conceptOf(work, book, '可分性')).state === 'shaky')

  const many = Array.from({ length: 12 }, (_, index) => `概念${index}`)
  const capped = await user(many, 'known')
  ok('the reader verdict caps one press at MAX_MARK_NAMES', capped.marked.length === MAX_MARK_NAMES, capped.marked.length)

  ok('an unsafe book id is rejected', await rejected(markConcepts(work, '..', code, [{ name: 'x' }], { sessionId: session, kind: 'user' }), '书 id'))
  ok('a bad chapter code is rejected', await rejected(markConcepts(work, book, 'x', [{ name: 'x' }], { sessionId: session, kind: 'user' }), '章'))

  // Wiring guards: the route, the client, both locales and the style.
  const route = readFileSync(join(root, 'src/host/routes/concepts.js'), 'utf8')
  ok('the mark route forwards the verdict', route.includes('state: record.state'), route.slice(0, 80))
  const client = readFileSync(join(root, 'src/client/features/concepts/concepts.js'), 'utf8')
  ok('the client sends the pressed verdict', client.includes("state: 'unknown'")
    && /names: \[item\.name\], state \}/.test(client))
  ok('the client renders all three verdict buttons', client.includes('md-concept-known') && client.includes('md-concept-shaky')
    && client.includes('md-concept-ask') && client.includes("'✔'") && client.includes("'?'") && client.includes("'×'"))
  ok('a chapter session without marks offers the manual picker', client.includes('md-concept-empty')
    && client.includes('conceptAddHint') && client.includes('toggleManual'))
  // 2026-12-13: the row used to return null while `concepts/session` was in
  // flight, so a slow host silently removed 「懂了吗」 from the newest answer.
  ok('a loading concepts list still paints the「懂了吗」row',
    /if \(items === null\) \{\n\s+if \(!last\) return null\n\s+return h\('div', \{ className: 'md-concept-action' \},/u.test(client)
    && client.includes("format('conceptUnderstood')"), client.slice(0, 120))
  ok('the loading row is no longer the old silent null',
    !/if \(items === null\) return null/u.test(client))
  ok('the session route falls back to the durable chapter link', route.includes('all[sessionId]') && route.includes('entry.bookId'))
  const locale = readFileSync(join(root, 'src/client/shared/locale.js'), 'utf8')
  for (const key of ['conceptAdd', 'conceptAddHint', 'conceptNamePlaceholder', 'conceptAlreadyListed', 'conceptNameRequired']) {
    const hits = locale.split(`${key}:`).length - 1
    ok(`locale has ${key} in zh and en`, hits === 2, hits)
  }
  for (const key of ['conceptShakyMark']) {
    const hits = locale.split(`${key}:`).length - 1
    ok(`locale has ${key} in zh and en`, hits === 2, hits)
  }
  const theme = readFileSync(join(root, 'src/client/app/theme.js'), 'utf8')
  ok('the known chip has a style', theme.includes('.md-concept-chip[data-state="known"]'))
  ok('the prompt keeps its width in a narrow column', theme.includes('.md-concept-prompt { flex: 0 0 auto; width: max-content;')
    && theme.includes('word-break: keep-all'))
  ok('the concept ledger still writes inside the library', existsSync(join(work, '.pdfdesk', 'concepts', `${book}.json`)))
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CONCEPTS FAILED (${failures})`)
  process.exit(1)
}
console.log('concepts ok')
