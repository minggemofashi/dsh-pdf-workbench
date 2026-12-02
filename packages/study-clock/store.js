/**
 * dsh-study-clock · records store.
 *
 * One append-only event log per profile (`records.jsonl`), replayed into
 * sessions and daily totals. The log is the source of truth; aggregates are
 * derived, so a bad line or a crash costs at most the tail.
 *
 * Event shapes:
 *   { type: 'start', id, kind, at, plan, book, chapter }
 *   { type: 'segment', id, kind, from, to }
 *   { type: 'end', id, at, outcome }
 *
 * @module dsh-study-clock/store
 */
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** Segments never exceed this, so a clock jump affects one segment. */
export const MAX_SEGMENT_MS = 60_000

/** A lease older than this belongs to a dead window. */
export const LEASE_TTL_MS = 15_000

/**
 * The data folder for this profile.
 * @returns {string} absolute directory.
 */
export function dataDir() {
  const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')
  return join(home, 'study-clock')
}

function recordsPath() {
  return join(dataDir(), 'records.jsonl')
}

function leasePath() {
  return join(dataDir(), 'lease.json')
}

/** Local calendar day of one timestamp. */
export function localDay(at) {
  const date = new Date(at)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/**
 * Append one event. The line is written in one call so a crash leaves either
 * the whole line or nothing.
 * @param {object} event record to append.
 * @returns {Promise<void>} when written.
 */
export async function appendEvent(event) {
  const dir = dataDir()
  await mkdir(dir, { recursive: true })
  await appendFile(recordsPath(), `${JSON.stringify(event)}\n`, 'utf8')
}

/**
 * Read every event, skipping unparsable lines.
 * @returns {Promise<object[]>} the events in write order.
 */
export async function loadEvents() {
  let text = ''
  try {
    text = await readFile(recordsPath(), 'utf8')
  } catch {
    return []
  }
  const events = []
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue
    try {
      const value = JSON.parse(line)
      if (value !== null && typeof value === 'object' && typeof value.type === 'string') events.push(value)
    } catch {
      // A torn last line after a crash: drop it, keep the rest.
    }
  }
  return events
}

/**
 * Replay events into sessions.
 * @param {object[]} events the log.
 * @returns {Map<string, object>} sessions keyed by id.
 */
export function replay(events) {
  const sessions = new Map()
  for (const event of events) {
    const id = typeof event.id === 'string' ? event.id : ''
    if (id === '') continue
    if (event.type === 'start') {
      sessions.set(id, {
        id,
        kind: event.kind === 'rest' ? 'rest' : 'focus',
        startedAt: Number(event.at) || 0,
        endedAt: null,
        outcome: null,
        plan: event.plan !== null && typeof event.plan === 'object' ? event.plan : null,
        book: event.book !== null && typeof event.book === 'object' ? event.book : null,
        chapter: event.chapter !== null && typeof event.chapter === 'object' ? event.chapter : null,
        seg: { reading: 0, awayVisible: 0, awayHidden: 0, paused: 0 },
        // Segment time is attributed per book: a focus session may span a
        // book switch, and shelf time carries `book: null`.
        byBook: {},
        segmentEvents: 0,
      })
      continue
    }
    const session = sessions.get(id)
    if (session === undefined) continue
    if (event.type === 'segment') {
      const kind = ['reading', 'awayVisible', 'awayHidden', 'paused'].includes(event.kind) ? event.kind : 'reading'
      const from = Number(event.from)
      const to = Number(event.to)
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) continue
      const duration = Math.min(to - from, MAX_SEGMENT_MS)
      session.seg[kind] += duration
      session.segmentEvents += 1
      // Old logs had no `book` field and inherit the session's opening book.
      // A present-but-null value means "shelf/away", never the old book.
      const hasBookField = Object.prototype.hasOwnProperty.call(event, 'book')
      const sourceBook = hasBookField
        ? (event.book !== null && typeof event.book === 'object' ? event.book : null)
        : session.book
      if (sourceBook !== null && typeof sourceBook.id === 'string' && sourceBook.id !== '') {
        const entry = session.byBook[sourceBook.id] ?? {
          book: sourceBook,
          netReadingMs: 0,
          awayMs: 0,
          lastAt: 0,
        }
        if (kind === 'reading') entry.netReadingMs += duration
        else if (kind === 'awayVisible' || kind === 'awayHidden') entry.awayMs += duration
        entry.lastAt = Math.max(entry.lastAt, to)
        session.byBook[sourceBook.id] = entry
      }
      continue
    }
    if (event.type === 'end') {
      session.endedAt = Number(event.at) || Date.now()
      session.outcome = ['completed', 'interrupted', 'abandoned'].includes(event.outcome) ? event.outcome : 'completed'
    }
  }
  return sessions
}

/**
 * Aggregate sessions into daily and per-book readings.
 *
 * A pomodoro is a focus round that **ran out**: only `outcome: 'completed'`
 * counts. A round the reader ended by hand — or one a closed window lost — is
 * an interruption, not a finished pomodoro, so it raises `interrupted` and
 * leaves `pomodoros` alone. The two used to be counted together, which made
 * "结束" look like a finished round in the day's tally.
 * @param {Map<string, object>} sessions replayed sessions.
 * @returns {{ days: object, books: object }} aggregates.
 */
export function aggregate(sessions) {
  const days = {}
  const books = {}
  for (const session of sessions.values()) {
    if (session.kind !== 'focus' || session.startedAt <= 0) continue
    const day = localDay(session.startedAt)
    const target = days[day] ?? { netReadingMs: 0, awayVisibleMs: 0, awayHiddenMs: 0, pomodoros: 0, interrupted: 0 }
    target.netReadingMs += session.seg.reading
    target.awayVisibleMs += session.seg.awayVisible
    target.awayHiddenMs += session.seg.awayHidden
    if (session.outcome === 'completed') target.pomodoros += 1
    else if (session.outcome === 'interrupted') target.interrupted += 1
    days[day] = target
    const entries = Object.values(session.byBook ?? {})
    // A log written before per-book segments only has the opening book; it
    // keeps the old behaviour and attributes the whole session to that book.
    if (entries.length === 0 && (session.segmentEvents ?? 0) === 0
      && session.book !== null && typeof session.book.id === 'string' && session.book.id !== '') {
      entries.push({ book: session.book, netReadingMs: 0, awayMs: 0, lastAt: 0 })
    }
    // The pomodoro is counted once, for the book that carried most of the
    // reading; the other books still receive their own segment time. Same rule
    // as the daily tally: a finished round, or an interruption.
    let primary = null
    for (const entry of entries) {
      if (primary === null || entry.netReadingMs > primary.netReadingMs
        || (entry.netReadingMs === primary.netReadingMs && entry.awayMs > primary.awayMs)) {
        primary = entry
      }
    }
    for (const entry of entries) {
      const id = entry.book.id
      const book = books[id] ?? { netReadingMs: 0, awayMs: 0, pomodoros: 0, interrupted: 0, lastAt: 0 }
      book.netReadingMs += entry.netReadingMs
      book.awayMs += entry.awayMs
      if (entry === primary) {
        if (session.outcome === 'completed') book.pomodoros += 1
        else if (session.outcome === 'interrupted') book.interrupted += 1
      }
      book.lastAt = Math.max(book.lastAt, entry.lastAt, session.endedAt ?? session.startedAt)
      books[id] = book
    }
  }
  return { days, books }
}

/**
 * Consecutive days with any net reading, counting back from today.
 * @param {object} days daily aggregates.
 * @returns {number} the streak length.
 */
export function streak(days) {
  let count = 0
  const cursor = new Date()
  for (let index = 0; index < 400; index += 1) {
    const day = localDay(cursor.getTime())
    const entry = days[day]
    if (entry === undefined || entry.netReadingMs < 1000) break
    count += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return count
}

/**
 * Totals the floating panel shows.
 * @returns {Promise<object>} today, streak, and the current book's totals.
 */
export async function todaySnapshot() {
  const { days, books } = aggregate(replay(await loadEvents()))
  const key = localDay(Date.now())
  const today = days[key] ?? { netReadingMs: 0, awayVisibleMs: 0, awayHiddenMs: 0, pomodoros: 0, interrupted: 0 }
  return { today, days, books, streakDays: streak(days) }
}

/**
 * The reader's summary for one book, or null when it has no records.
 * @param {string} bookId - the book id.
 * @returns {Promise<object|null>} the summary.
 */
export async function summaryForBook(bookId) {
  const { books } = aggregate(replay(await loadEvents()))
  const book = books[bookId]
  if (book === undefined) return null
  return {
    netReadingSec: Math.round(book.netReadingMs / 1000),
    awaySec: Math.round(book.awayMs / 1000),
    pomodoros: book.pomodoros,
    interrupted: book.interrupted,
    lastAt: book.lastAt,
  }
}

async function writeLease(lease) {
  const dir = dataDir()
  await mkdir(dir, { recursive: true })
  const target = leasePath()
  const temporary = `${target}.tmp`
  await writeFile(temporary, JSON.stringify(lease), 'utf8')
  await rename(temporary, target)
}

/**
 * Read the current lease.
 * @returns {Promise<{owner: string, at: number, id: string} | null>} the lease.
 */
export async function readLease() {
  try {
    const parsed = JSON.parse(await readFile(leasePath(), 'utf8'))
    if (parsed === null || typeof parsed !== 'object') return null
    return { owner: String(parsed.owner ?? ''), at: Number(parsed.at) || 0, id: String(parsed.id ?? '') }
  } catch {
    return null
  }
}

/**
 * Take or renew the timer lease. A stale owner loses it.
 * @param {string} owner - the window identifier.
 * @param {string} sessionId - the running session, or ''.
 * @param {'acquire' | 'renew' | 'release'} action - what to do.
 * @returns {Promise<{ ok: boolean, lease: object | null }>} the result.
 */
export async function lease(owner, sessionId, action) {
  if (owner === '') return { ok: false, lease: null }
  const current = await readLease()
  const now = Date.now()
  const stale = current === null || current.at === 0 || now - current.at > LEASE_TTL_MS
  if (action === 'release') {
    if (current !== null && current.owner === owner) await writeLease({ owner: '', at: 0, id: '' })
    return { ok: current === null || current.owner === owner, lease: null }
  }
  if (current !== null && current.owner !== owner && !stale) {
    return { ok: false, lease: current }
  }
  const next = { owner, at: now, id: sessionId }
  await writeLease(next)
  return { ok: true, lease: next }
}

/** Ensure the data folder exists (used by the routes before the first write). */
export async function ensureDir() {
  await mkdir(dirname(recordsPath()), { recursive: true })
}
