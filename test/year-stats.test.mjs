/**
 * One year's totals for the heat-map dialog (U2): notes, characters, the longest
 * note streak inside the year, and the books/chapters the year's chapter
 * sessions touched.
 *
 *   node test/year-stats.test.mjs
 *
 * Study minutes are not here: they belong to the study-clock add-on, which the
 * dialog reads separately.
 */
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { listJournalDays } from '../src/host/stores/journal.js'
import { noteStreak, yearStats } from '../src/host/year-stats.js'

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

/** One chapter link with a creation time. */
function link(bookId, code, at) {
  return { bookId, code, mode: 'qa', createdAt: at }
}

const root = fileURLToPath(new URL('..', import.meta.url))
const work = await mkdtemp(join(tmpdir(), 'pdfdesk-year-'))
try {
  const journal = join(work, '.pdfdesk', 'journal')
  await mkdir(journal, { recursive: true })
  const notes = {
    '2026-01-01': '甲乙丙',
    '2026-01-02': 'abcd',
    '2026-01-04': 'x',
    '2025-12-31': 'old',
  }
  for (const [day, text] of Object.entries(notes)) {
    await writeFile(join(journal, `${day}.md`), `${text}\n`, 'utf8')
  }

  const links = {
    s1: [link('概率论', 'c01', new Date(2026, 1, 10).getTime())],
    s2: [link('概率论', 'c02', new Date(2026, 2, 1).getTime())],
    s3: [link('分析', 'c01', new Date(2026, 3, 1).getTime())],
    s4: [link('旧书', 'c01', new Date(2025, 11, 1).getTime())],
    s5: [link('无时间', 'c01', 0)],
  }

  const stats = await yearStats({ libraryDir: work, year: 2026, links })
  ok('note days are counted for the year', stats.notes === 3, stats)
  ok('characters exclude the trailing newline', stats.chars === 8, stats.chars)
  ok('the longest note streak is measured inside the year', stats.noteStreak === 2, stats.noteStreak)
  ok('books come from links created in the year', stats.books === 2, stats.books)
  ok('chapters are book-and-code pairs', stats.chapters === 3, stats.chapters)

  const past = await yearStats({ libraryDir: work, year: 2025, links })
  ok('another year only counts its own notes', past.notes === 1 && past.chars === 3, past)
  ok('another year only counts its own links', past.books === 1 && past.chapters === 1, past)

  const bad = await yearStats({ libraryDir: work, year: 'abc', links })
  ok('an unusable year reads as zero', bad.year === 0 && bad.notes === 0 && bad.books === 0, bad)

  const listing = await listJournalDays(work, '2026-01-01', '2026-12-31')
  ok('journal rows carry their character count', listing.days.reduce((sum, item) => sum + item.chars, 0) === 8, listing.days)

  ok('an empty list has no streak', noteStreak([]) === 0)
  ok('a streak crosses a month boundary', noteStreak([{ day: '2026-01-31' }, { day: '2026-02-01' }, { day: '2026-02-02' }]) === 3)
  ok('a gap breaks the streak', noteStreak([{ day: '2026-01-01' }, { day: '2026-01-03' }, { day: '2026-01-04' }]) === 2)
  ok('unsorted duplicates count once', noteStreak([{ day: '2026-01-02' }, { day: '2026-01-01' }, { day: '2026-01-02' }]) === 2)
  ok('malformed day keys are ignored', noteStreak([{ day: 'x' }, { day: '2026-01-01' }]) === 1)

  // Wiring guards: the route, the client fetch, both locales and the style.
  const route = readFileSync(join(root, 'src/host/routes/journal.js'), 'utf8')
  ok('the year-stats route exists', route.includes('${PREFIX}/year-stats'))
  ok('an invalid year is a client error', route.includes("'invalid-year'"))
  const client = readFileSync(join(root, 'src/client/features/heatmap/dialog.js'), 'utf8')
  ok('the dialog asks for year totals', client.includes('year-stats?year='))
  const locale = readFileSync(join(root, 'src/client/shared/locale.js'), 'utf8')
  for (const key of ['heatmapTotalsLabel', 'heatmapTotalsNotes', 'heatmapTotalsChars', 'heatmapTotalsStreak', 'heatmapTotalsBooks']) {
    const hits = locale.split(`${key}:`).length - 1
    ok(`locale has ${key} in zh and en`, hits === 2, hits)
  }
  const theme = readFileSync(join(root, 'src/client/app/theme.js'), 'utf8')
  ok('the totals line has a style', theme.includes('.md-heatmap-totals {') && theme.includes('.md-heatmap-totals-label'))
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`YEAR STATS FAILED (${failures})`)
  process.exit(1)
}
console.log('year stats ok')
