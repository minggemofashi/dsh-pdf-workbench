/**
 * Journal full-text search (T-20261201-T13).
 *
 *   node test/journal-search.test.mjs
 *
 * The heat map's search box sends `journal?q=…` with no date range, so the store
 * must match across every year, case-insensitively, and return a snippet around
 * the match (newest first). A plain listing keeps its old contract: range filter
 * and oldest first.
 */
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { listJournalDays, writeJournal } from '../src/host/stores/journal.js'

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

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-journal-search-'))
const library = join(work, 'library')
await mkdir(library, { recursive: true })
try {
  await writeJournal(library, '2024-01-02', '今天读了极限的定义，ε-δ 很难。')
  await writeJournal(library, '2024-02-03', '复习 Limit 与连续。')
  await writeJournal(library, '2025-03-04', '极限再次出现：夹逼定理。')

  const chinese = await listJournalDays(library, '', '', '极限')
  ok('a Chinese term matches across years', chinese.days.length === 2, chinese.days.map(item => item.day))
  ok('matches come newest first', chinese.days[0].day === '2025-03-04' && chinese.days[1].day === '2024-01-02', chinese.days.map(item => item.day))
  ok('each match carries a snippet around the term', chinese.days.every(item => typeof item.snippet === 'string' && item.snippet.includes('极限')), chinese.days.map(item => item.snippet))
  ok('the snippet keeps the day readable', chinese.days[0].snippet.includes('夹逼定理'), chinese.days[0].snippet)

  const latin = await listJournalDays(library, '', '', 'LIMIT')
  ok('Latin terms match case-insensitively', latin.days.length === 1 && latin.days[0].day === '2024-02-03', latin.days.map(item => item.day))

  const missing = await listJournalDays(library, '', '', '不存在的词')
  ok('a term with no match returns an empty list', missing.days.length === 0)

  const ranged = await listJournalDays(library, '2024-01-01', '2024-12-31', '')
  ok('a plain listing keeps the date filter', ranged.days.length === 2 && ranged.days[0].day === '2024-01-02', ranged.days.map(item => item.day))
  ok('a plain listing stays oldest first', ranged.days[1].day === '2024-02-03')

  const withRangeAndTerm = await listJournalDays(library, '2024-01-01', '2024-12-31', '极限')
  ok('a search honours an explicit range when given', withRangeAndTerm.days.length === 1 && withRangeAndTerm.days[0].day === '2024-01-02', withRangeAndTerm.days.map(item => item.day))

  const tooLong = await listJournalDays(library, '', '', 'x'.repeat(200))
  ok('an over-long term is capped, not an error', tooLong.days.length === 0)

  const blanks = await listJournalDays(library, '', '', '   ')
  ok('a whitespace term behaves like an empty search', blanks.days.length === 3 && blanks.days[0].day === '2024-01-02', blanks.days.map(item => item.day))
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`JOURNAL SEARCH FAILED (${failures})`)
  process.exit(1)
}
console.log('journal search ok')
