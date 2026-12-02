/**
 * Pomodoro counting rules (dsh-study-clock).
 *
 * Runs with plain Node, no fixtures and no filesystem:
 *
 *   node test/study-clock-pomodoro.test.mjs
 *
 * The rule under test: a pomodoro is a focus round that ran out. A round the
 * reader ended by hand — or one a closed window lost — is an interruption and
 * must not raise the pomodoro tally (it used to, because every session with any
 * outcome counted).
 */
import { aggregate, localDay } from '../packages/study-clock/store.js'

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

/** Deep equality on plain JSON values. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

const FOCUS_MS = 25 * 60 * 1000
const startedAt = new Date(2026, 11, 2, 9, 0, 0).getTime()
const day = localDay(startedAt)

/**
 * One replayed focus session, shaped like `replay()` builds it.
 * @param {object} input - id, outcome, reading time and per-book entries.
 * @returns {object} the session record.
 */
function session(input) {
  const reading = input.reading === undefined ? FOCUS_MS : input.reading
  const book = input.book === undefined ? { id: 'book-a', title: 'A' } : input.book
  const byBook = input.byBook === undefined
    ? { [book === null ? 'x' : book.id]: { book, netReadingMs: reading, awayMs: 0, lastAt: startedAt + reading } }
    : input.byBook
  return {
    id: input.id,
    kind: input.kind === undefined ? 'focus' : input.kind,
    startedAt: input.startedAt === undefined ? startedAt : input.startedAt,
    endedAt: startedAt + reading,
    outcome: input.outcome === undefined ? 'completed' : input.outcome,
    plan: { focusMin: 25, restMin: 5, round: 1, long: false },
    book,
    chapter: null,
    seg: { reading, awayVisible: 0, awayHidden: 0, paused: 0 },
    byBook,
    segmentEvents: input.segmentEvents === undefined ? 1 : input.segmentEvents,
  }
}

/** Aggregate one or more sessions. */
function totals(list) {
  const { days, books } = aggregate(new Map(list.map(item => [item.id, item])))
  return { day: days[day], bookA: books['book-a'], bookB: books['book-b'], days, books }
}

/* ---------------------------------------------------------------- daily -- */

const completed = totals([session({ id: 's1', outcome: 'completed' })])
same('completed round: one pomodoro', completed.day.pomodoros, 1)
same('completed round: no interruption', completed.day.interrupted, 0)

const stopped = totals([session({ id: 's2', outcome: 'interrupted' })])
same('主动结束: pomodoro tally unchanged', stopped.day.pomodoros, 0)
same('主动结束: counted as an interruption', stopped.day.interrupted, 1)

const abandoned = totals([session({ id: 's3', outcome: 'abandoned' })])
same('abandoned round: no pomodoro', abandoned.day.pomodoros, 0)
same('abandoned round: no interruption', abandoned.day.interrupted, 0)

const running = totals([session({ id: 's4', outcome: null })])
same('still running: no pomodoro', running.day.pomodoros, 0)
same('still running: no interruption', running.day.interrupted, 0)

const mixed = totals([
  session({ id: 'm1', outcome: 'completed' }),
  session({ id: 'm2', outcome: 'interrupted' }),
  session({ id: 'm3', outcome: 'completed' }),
  session({ id: 'm4', outcome: 'interrupted' }),
  session({ id: 'm5', outcome: null }),
])
same('mixed day: only finished rounds count', mixed.day.pomodoros, 2)
same('mixed day: interruptions counted apart', mixed.day.interrupted, 2)

/* ------------------------------------------------------------- per book -- */

same('completed round credits the book', completed.bookA.pomodoros, 1)
same('主动结束 does not credit the book', stopped.bookA.pomodoros, 0)
same('主动结束 still records the book interruption', stopped.bookA.interrupted, 1)

// Two books in one round: the round credits the primary book only, while both
// keep their reading time.
const twoBooks = totals([session({
  id: 'b1',
  outcome: 'completed',
  byBook: {
    'book-a': { book: { id: 'book-a' }, netReadingMs: 4 * 60 * 1000, awayMs: 0, lastAt: 0 },
    'book-b': { book: { id: 'book-b' }, netReadingMs: 14 * 60 * 1000, awayMs: 0, lastAt: 0 },
  },
})])
same('primary book gets the pomodoro', twoBooks.bookB.pomodoros, 1)
same('secondary book gets no pomodoro', twoBooks.bookA.pomodoros, 0)
same('secondary book keeps its minutes', twoBooks.bookA.netReadingMs, 4 * 60 * 1000)
same('primary book keeps its minutes', twoBooks.bookB.netReadingMs, 14 * 60 * 1000)

// The primary book is a decision about the *round*, so an interrupted round
// must not hand the interruption to the other book either.
const stoppedTwoBooks = totals([session({
  id: 'b2',
  outcome: 'interrupted',
  byBook: {
    'book-a': { book: { id: 'book-a' }, netReadingMs: 14 * 60 * 1000, awayMs: 0, lastAt: 0 },
    'book-b': { book: { id: 'book-b' }, netReadingMs: 4 * 60 * 1000, awayMs: 0, lastAt: 0 },
  },
})])
same('interruption goes to the primary book', stoppedTwoBooks.bookA.interrupted, 1)
same('interruption is not duplicated on the other book', stoppedTwoBooks.bookB.interrupted, 0)

/* --------------------------------------------------------------- legacy -- */

// A log written before per-book segments has no `byBook` and no segment count:
// the opening book receives everything, as before.
const legacy = totals([session({
  id: 'l1',
  outcome: 'completed',
  byBook: {},
  segmentEvents: 0,
})])
same('legacy log: opening book keeps the pomodoro', legacy.bookA.pomodoros, 1)
same('legacy log: day tally still counts one', legacy.day.pomodoros, 1)

const legacyStopped = totals([session({
  id: 'l2',
  outcome: 'interrupted',
  byBook: {},
  segmentEvents: 0,
})])
same('legacy log stopped early: no pomodoro', legacyStopped.day.pomodoros, 0)

// A rest round never creates a day (or a book) entry: it has no reading time
// and can never be a pomodoro, whatever its outcome.
const rest = totals([session({ id: 'r1', kind: 'rest', outcome: 'completed' })])
same('rest round: no day entry at all', rest.days, {})
same('rest round: no book entry at all', rest.books, {})

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`POMODORO RULES FAILED (${failures})`)
  process.exit(1)
}
console.log('pomodoro rules ok')
