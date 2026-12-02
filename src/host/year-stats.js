/**
 * One year's totals for the heat-map dialog: how many notes were written, how
 * many characters they hold, the longest note streak inside the year, and the
 * books/chapters the year's chapter sessions touched.
 *
 * Notes come from the journal store; the book/chapter counts come from the
 * session links (`links.json`), which record when a session was bound to a
 * chapter. Study minutes stay client-side: they belong to the study-clock
 * add-on, which the dialog already reads.
 *
 * @module dsh-pdf-workbench/year-stats
 */
import { listJournalDays } from './stores/journal.js'

/** A calendar year the dialog may ask for. */
const YEAR = /^\d{4}$/

/** One day in milliseconds. */
const DAY_MS = 86_400_000

/**
 * The longest run of consecutive days in a list of day keys.
 * @param {{ day?: string }[]} days - journal rows (any order, duplicates allowed).
 * @returns {number} the streak length (0 for an empty list).
 */
export function noteStreak(days) {
  const keys = [...new Set((Array.isArray(days) ? days : [])
    .map(item => String(item?.day ?? ''))
    .filter(day => /^\d{4}-\d{2}-\d{2}$/u.test(day)))].sort()
  let best = 0
  let run = 0
  let previous = 0
  for (const day of keys) {
    const at = Date.parse(`${day}T00:00:00Z`)
    run = previous !== 0 && at - previous === DAY_MS ? run + 1 : 1
    if (run > best) best = run
    previous = at
  }
  return best
}

/**
 * Aggregate one year.
 * @param {{ libraryDir: string, year: number | string, links?: object }} input - the library, the year and the session links (`links.list()`).
 * @returns {Promise<{ year: number, notes: number, chars: number, noteStreak: number, books: number, chapters: number }>} the totals (all zero for an unusable year).
 */
export async function yearStats({ libraryDir, year, links }) {
  const value = Number(year)
  if (!Number.isInteger(value) || !YEAR.test(String(value))) {
    return { year: 0, notes: 0, chars: 0, noteStreak: 0, books: 0, chapters: 0 }
  }
  const { days } = await listJournalDays(libraryDir, `${value}-01-01`, `${value}-12-31`)
  const chars = days.reduce((sum, item) => sum + (Number(item.chars) || 0), 0)
  const start = new Date(value, 0, 1).getTime()
  const end = new Date(value + 1, 0, 1).getTime()
  const books = new Set()
  const chapters = new Set()
  const groups = links !== null && typeof links === 'object' ? Object.values(links) : []
  for (const group of groups) {
    for (const entry of Array.isArray(group) ? group : []) {
      const at = Number(entry?.createdAt)
      if (!Number.isFinite(at) || at < start || at >= end) continue
      const bookId = typeof entry.bookId === 'string' ? entry.bookId : ''
      if (bookId === '') continue
      books.add(bookId)
      const code = typeof entry.code === 'string' ? entry.code : ''
      if (code !== '') chapters.add(`${bookId}\u0000${code}`)
    }
  }
  return { year: value, notes: days.length, chars, noteStreak: noteStreak(days), books: books.size, chapters: chapters.size }
}
