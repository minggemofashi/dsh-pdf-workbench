/**
 * Daily 感悟: one Markdown note per day, kept inside the library.
 *
 * The note belongs to the library rather than to the machine, so it travels
 * with the books and appears in library/migration packages. One file per day
 * (`<库根>/.pdfdesk/journal/YYYY-MM-DD.md`) keeps it readable and diffable, and
 * an empty day simply has no file.
 *
 * Formulas are normalized on write to the `$` / `$$` forms the reader and the
 * typesetter already use; the LaTeX delimiter pairs `\[ \]` and `\( \)` are
 * accepted because people paste them.
 *
Schema: one Markdown file per day under `.pdfdesk/journal/<年>/<月>/<日>.md`; the module parses day keys and bounds the text.
 *
 * @module dsh-pdf-workbench/stores/journal
 */
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** A local calendar day. */
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Longer than this is a document, not a day's note. */
export const MAX_JOURNAL_CHARS = 20000

/** Longest accepted search term; longer means the caller is guessing. */
export const MAX_SEARCH_CHARS = 80

/** Newest matches one search returns; the rest is a narrower query. */
export const MAX_SEARCH_RESULTS = 100

/**
 * The folder holding the notes.
 * @param {string} libraryDir - library root.
 * @returns {string} absolute directory.
 */
export function journalDir(libraryDir) {
  return join(libraryDir, '.pdfdesk', 'journal')
}

/**
 * One day's note file.
 * @param {string} libraryDir - library root.
 * @param {string} day - `YYYY-MM-DD`.
 * @returns {string} absolute path.
 */
export function journalFile(libraryDir, day) {
  return join(journalDir(libraryDir), `${day}.md`)
}

/**
 * Normalize pasted formulas to the dollars the rest of the app accepts.
 * @param {unknown} markdown - the note body.
 * @returns {string} the normalized body (trimmed, capped).
 */
export function normalizeJournal(markdown) {
  const text = typeof markdown === 'string' ? markdown : ''
  const normalized = text
    .replace(/\r\n/gu, '\n')
    .replace(/\\\[([\s\S]*?)\\\]/gu, (match, body) => `$$${body}$$`)
    .replace(/\\\(([\s\S]*?)\\\)/gu, (match, body) => `$${body}$`)
    .trim()
  return normalized.slice(0, MAX_JOURNAL_CHARS)
}

/**
 * Read one day's note.
 * @param {string} libraryDir - library root.
 * @param {string} day - `YYYY-MM-DD`.
 * @returns {Promise<{ day: string, markdown: string, chars: number }>} the note (empty when absent).
 */
export async function readJournal(libraryDir, day) {
  if (!DAY.test(String(day ?? ''))) return { day: '', markdown: '', chars: 0 }
  const raw = await readFile(journalFile(libraryDir, day), 'utf8').catch(() => '')
  // The file ends with one newline because it is text; the value never does.
  const markdown = raw.endsWith('\n') ? raw.slice(0, -1) : raw
  return { day, markdown, chars: markdown.length }
}

/**
 * Write one day's note. An empty body removes the file.
 * @param {string} libraryDir - library root.
 * @param {string} day - `YYYY-MM-DD`.
 * @param {unknown} markdown - the note body.
 * @returns {Promise<{ day: string, markdown: string, chars: number }>} what was stored.
 */
export async function writeJournal(libraryDir, day, markdown) {
  if (!DAY.test(String(day ?? ''))) throw new Error('日期格式必须是 YYYY-MM-DD')
  const text = normalizeJournal(markdown)
  const path = journalFile(libraryDir, day)
  if (text === '') {
    await rm(path, { force: true })
    return { day, markdown: '', chars: 0 }
  }
  await mkdir(journalDir(libraryDir), { recursive: true })
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, `${text}\n`, 'utf8')
  await rename(temporary, path)
  return { day, markdown: text, chars: text.length }
}

/**
 * A one-line snippet around the first match, with whitespace collapsed.
 * @param {string} text - the note body.
 * @param {string} needle - the search term.
 * @returns {string} the snippet, or '' when the term is absent.
 */
function matchSnippet(text, needle) {
  const at = text.toLowerCase().indexOf(needle.toLowerCase())
  if (at < 0) return ''
  const radius = 40
  const start = Math.max(0, at - radius)
  const end = Math.min(text.length, at + needle.length + radius)
  const body = text.slice(start, end).replace(/\s+/gu, ' ').trim()
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`
}

/**
 * Days that have a note, inside a date range, with a one-line preview.
 *
 * With a `query`, the whole note is searched (case-insensitive) across the
 * range — the heat map passes no range, so a search spans every year — and the
 * result carries a `snippet` around the first match, newest first. The term is
 * capped, and a search returns at most {@link MAX_SEARCH_RESULTS} days.
 *
 * @param {string} libraryDir - library root.
 * @param {string} [from] - first day (inclusive, `YYYY-MM-DD`).
 * @param {string} [to] - last day (inclusive).
 * @param {string} [query] - optional full-text term.
 * @returns {Promise<{ days: { day: string, bytes: number, chars: number, updatedAt: number, preview: string, snippet?: string }[] }>} the list, oldest first (newest first for a search).
 */
export async function listJournalDays(libraryDir, from = '', to = '', query = '') {
  const dir = journalDir(libraryDir)
  const names = await readdir(dir).catch(() => [])
  const needle = String(query ?? '').trim().slice(0, MAX_SEARCH_CHARS)
  const searching = needle !== ''
  const days = []
  for (const name of names) {
    if (!name.toLowerCase().endsWith('.md')) continue
    const day = name.slice(0, -3)
    if (!DAY.test(day)) continue
    if (from !== '' && day < from) continue
    if (to !== '' && day > to) continue
    const info = await stat(join(dir, name)).catch(() => null)
    if (info === null || !info.isFile()) continue
    const text = await readFile(join(dir, name), 'utf8').catch(() => '')
    const preview = text.replace(/\s+/gu, ' ').trim().slice(0, 120)
    // Same count `readJournal` reports: the body without the file's trailing newline.
    const chars = (text.endsWith('\n') ? text.slice(0, -1) : text).length
    if (searching) {
      if (!text.toLowerCase().includes(needle.toLowerCase())) continue
      days.push({ day, bytes: info.size, chars, updatedAt: info.mtimeMs, preview, snippet: matchSnippet(text, needle) })
      continue
    }
    days.push({ day, bytes: info.size, chars, updatedAt: info.mtimeMs, preview })
  }
  if (searching) {
    days.sort((left, right) => (left.day < right.day ? 1 : -1))
    return { days: days.slice(0, MAX_SEARCH_RESULTS) }
  }
  return { days: days.sort((left, right) => (left.day < right.day ? -1 : 1)) }
}
