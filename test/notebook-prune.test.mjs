/**
 * N5: pruning tombstones and the 1/3/7/30 silent review schedule.
 *
 *   node test/notebook-prune.test.mjs
 *
 * The store half runs on a fixed clock: hiding downgrades a card and schedules
 * its first review one day out, a pass walks the 1/3/7/30 ladder, a fail
 * resets it, and reaching 30 days still keeps the card as a hidden tombstone
 * (pruning never removes data; there is no purge verb). The route half drives
 * `/pdfdesk/notebook`'s hide / restore / review actions and the `due=1` read
 * against a temp library, including the "invalid input writes nothing" promise.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/notebook-prune
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resolveChapter } from '../src/host/artifacts.js'
import { createNoteRoutes } from '../src/host/routes/notes.js'
import {
  advanceReview,
  deleteCard,
  duePruned,
  emptyNotebook,
  hideCard,
  nextReviewDays,
  readNotebook,
  restoreCard,
  upsertCard,
  writeNotebook,
} from '../src/host/stores/notebook.js'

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

/** Two JSON values are equal. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

const DAY = 24 * 60 * 60 * 1000
const NOW = 1_768_000_000_000
const BOOK = 'book1'
const CODE = 'c01'
const ADDRESS = 'thm-thm-2.1'
const OTHER = 'thm-def-1.1'

/** A notebook with two bare cards at the fixed clock. */
function baseNotebook() {
  let notebook = emptyNotebook(BOOK, CODE)
  notebook = upsertCard(notebook, { address: ADDRESS, kind: 'theorem', page: 12 }, NOW)
  notebook = upsertCard(notebook, {
    address: OTHER,
    kind: 'definition',
    page: 3,
    blocks: [{ type: 'guide-card', text: '只给答案看的正文' }],
  }, NOW)
  return notebook
}

/* ------------------------------------------------------- hide schedule -- */
{
  const base = baseNotebook()
  const before = JSON.stringify(base)
  const hidden = hideCard(base, ADDRESS, NOW)
  same('hideCard keeps the input untouched', JSON.stringify(base), before)
  same('hideCard keeps the card, marks it hidden',
    [hidden.cards.length, hidden.cards[0].hidden, hidden.cards[0].deletedAt], [2, true, null])
  same('the first prune schedules one day out',
    hidden.cards[0].review, { dueAt: NOW + DAY, lastAt: null, intervalDays: 1, streak: 0 })
  same('hideCard records the prune',
    hidden.prune.at(-1), { cardId: `card-${ADDRESS}`, at: NOW, action: 'hide' })
  ok('hidden card starts at ladder step 0', nextReviewDays(hidden.cards[0].review.streak) === 1)
  ok('hiding twice is a no-op and does not restart the schedule',
    hideCard(hidden, ADDRESS, NOW + DAY) === hidden)

  const legacyCard = { ...base.cards[0], hidden: true, review: { dueAt: null, lastAt: null, intervalDays: 0, streak: 0 } }
  const legacy = { ...base, cards: [legacyCard, base.cards[1]] }
  const migrated = hideCard(legacy, ADDRESS, NOW + 2 * DAY)
  same('a hidden card from before the schedule existed gets one',
    migrated.cards[0].review, { dueAt: NOW + 3 * DAY, lastAt: null, intervalDays: 1, streak: 0 })
  same('the migrated hidden card enters the queue', duePruned(migrated, NOW + 3 * DAY).map(card => card.address), [ADDRESS])
  ok('the migration is not repeated by a second hide', hideCard(migrated, ADDRESS, NOW + 4 * DAY) === migrated)

  const deleted = deleteCard(base, ADDRESS, NOW)
  const hiddenDeleted = hideCard(deleted, ADDRESS, NOW + 1)
  same('hideCard leaves an existing tombstone untouched',
    [hiddenDeleted.cards[0].hidden, hiddenDeleted.cards[0].deletedAt], [true, NOW])
  same('a tombstoned card is not in the pruned review queue',
    duePruned(hiddenDeleted, NOW + 2 * DAY).map(card => card.address), [])
}

/* ------------------------------------------------------ 1/3/7/30 ladder -- */
{
  const hidden = hideCard(baseNotebook(), ADDRESS, NOW)
  const before = JSON.stringify(hidden)
  const r1 = advanceReview(hidden, ADDRESS, { result: 'pass' }, NOW + DAY)
  same('the first pass moves to three days',
    r1.cards[0].review, { dueAt: NOW + DAY + 3 * DAY, lastAt: NOW + DAY, intervalDays: 3, streak: 1 })
  ok('the first pass stays hidden', r1.cards[0].hidden === true && r1.cards[0].deletedAt === null)
  const r2 = advanceReview(r1, ADDRESS, { result: 'pass' }, NOW + 4 * DAY)
  const r3 = advanceReview(r2, ADDRESS, { result: 'pass' }, NOW + 11 * DAY)
  const r4 = advanceReview(r3, ADDRESS, { result: 'pass' }, NOW + 41 * DAY)
  same('the ladder walks 3 / 7 / 30 / 30',
    [r1, r2, r3, r4].map(notebook => notebook.cards[0].review.intervalDays), [3, 7, 30, 30])
  same('the ladder keeps its streak', [r1, r2, r3, r4].map(notebook => notebook.cards[0].review.streak), [1, 2, 3, 4])
  same('the 30-day pass still keeps every card',
    [r4.cards.length, hidden.cards.length, r4.prune.length], [2, 2, 1])
  ok('the 30-day pass is still a hidden tombstone, never deleted',
    r4.cards[0].hidden === true && r4.cards[0].deletedAt === null)
  same('the review passes leave the prune history alone', r4.prune, hidden.prune)
  ok('the review passes are pure', JSON.stringify(hidden) === before)

  const failed = advanceReview(r2, ADDRESS, { result: 'fail' }, NOW + 9 * DAY)
  same('a fail resets the ladder (streak 0, one day)',
    failed.cards[0].review, { dueAt: NOW + 9 * DAY + DAY, lastAt: NOW + 9 * DAY, intervalDays: 1, streak: 0 })
  ok('a fail does not restore the card', failed.cards[0].hidden === true && failed.cards[0].deletedAt === null)
  const afterFail = advanceReview(failed, ADDRESS, { result: 'pass' }, NOW + 10 * DAY)
  same('a pass after a fail goes back to three days',
    [afterFail.cards[0].review.streak, afterFail.cards[0].review.intervalDays, afterFail.cards[0].review.dueAt],
    [1, 3, NOW + 10 * DAY + 3 * DAY])
  ok('an unusable review result is refused without a change',
    advanceReview(r2, ADDRESS, { result: 'maybe' }, NOW) === r2)
  ok('reviewing an unknown card is a no-op', advanceReview(r2, 'card-nope', { result: 'pass' }, NOW) === r2)
}

/* --------------------------------------------------------------- restore -- */
{
  const reviewed = advanceReview(hideCard(baseNotebook(), ADDRESS, NOW), ADDRESS, { result: 'pass' }, NOW + DAY)
  const restored = restoreCard(reviewed, ADDRESS, NOW + 2 * DAY)
  same('restoreCard un-hides and un-deletes',
    [restored.cards[0].hidden, restored.cards[0].deletedAt], [false, null])
  same('restoreCard clears the review schedule',
    restored.cards[0].review, { dueAt: null, lastAt: null, intervalDays: 0, streak: 0 })
  same('restoreCard records the restore and keeps the card',
    [restored.prune.at(-1), restored.cards.length], [{ cardId: `card-${ADDRESS}`, at: NOW + 2 * DAY, action: 'restore' }, 2])
  same('the restored card is no longer in the pruned queue', duePruned(restored, NOW + 3 * DAY), [])
  const visible = baseNotebook()
  ok('restoring a visible card is a no-op', restoreCard(visible, ADDRESS, NOW) === visible)
}

/* -------------------------------------------------------------- duePruned -- */
{
  let notebook = baseNotebook()
  const firstHidden = hideCard(notebook, ADDRESS, NOW)
  const bothHidden = hideCard(firstHidden, OTHER, NOW + 1_000)
  const dueAt = NOW + DAY
  same('nothing is due before the first interval',
    duePruned(bothHidden, dueAt - 1).map(card => card.address), [])
  const queue = duePruned(bothHidden, dueAt)
  same('the hidden card comes due after one day', queue.map(card => card.address), [ADDRESS])
  same('a due queue entry is the stored card, content included',
    [queue[0].id, queue[0].page, queue[0].blocks.length], [`card-${ADDRESS}`, 12, 0])
  // A visible card with the same review date is not a pruning review; a
  // tombstoned one still is not either.
  let mixed = baseNotebook()
  mixed = advanceReview(mixed, ADDRESS, NOW - 5 * DAY)
  mixed = deleteCard(upsertCard(mixed, { address: 'thm-new-1', kind: 'theorem' }, NOW), 'thm-new-1', NOW)
  same('visible cards and tombstoned cards are not pruned reviews',
    duePruned(mixed, NOW).map(card => card.address), [])
  const three = hideCard(hideCard(
    hideCard(
      upsertCard(upsertCard(baseNotebook(), { address: 'thm-a-1', kind: 'theorem' }, NOW), { address: 'thm-b-1', kind: 'theorem' }, NOW),
      ADDRESS, NOW + 2 * DAY,
    ),
    OTHER, NOW + DAY,
  ), 'thm-a-1', NOW)
  const beforeDue = JSON.stringify(three)
  const sorted = duePruned(three, NOW + 3 * DAY)
  same('the due queue is ordered by due date', sorted.map(card => card.address), ['thm-a-1', OTHER, ADDRESS])
  ok('duePruned does not mutate its input', JSON.stringify(three) === beforeDue)
}

/* --------------------------------------------------------- persistence -- */
const root = await mkdtemp(join(tmpdir(), 'pdfdesk-notebook-prune-'))
const libraryDir = join(root, '库')
const fragmentDir = join(libraryDir, '分片')
const library = { id: 'lib', name: '测试库', libraryDir, fragmentDir }
const catalog = {
  books: [{
    id: BOOK,
    dir: BOOK,
    title: '一本书',
    chapters: [{ code: CODE, title: '第一章', file: 'book1_c01_p1-2', from: 1, to: 2 }],
  }],
}

const persisted = advanceReview(hideCard(baseNotebook(), ADDRESS, NOW), ADDRESS, { result: 'pass' }, NOW + DAY)
await writeNotebook(library, BOOK, CODE, persisted)
const reread = await readNotebook(library, BOOK, CODE)
same('a reviewed tombstone survives a roundtrip', reread, persisted)
same('the roundtrip keeps the schedule', reread.cards[0].review,
  { dueAt: NOW + DAY + 3 * DAY, lastAt: NOW + DAY, intervalDays: 3, streak: 1 })
same('the roundtrip keeps the prune record', reread.prune.map(entry => entry.action), ['hide'])
same('the roundtrip keeps the card in the refused review queue',
  duePruned(reread, NOW + DAY + 3 * DAY).map(card => card.address), [ADDRESS])

/* --------------------------------------------------------- route actions -- */
await writeNotebook(library, BOOK, CODE, baseNotebook())
/** A response `sendJson`/`fail` can write to. */
function fakeResponse() {
  const response = {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers) {
      response.statusCode = status
      response.headers = headers
    },
    end(body) {
      response.writableEnded = true
      const text = Buffer.isBuffer(body) ? body.toString('utf8') : typeof body === 'string' ? body : ''
      response.text = text
      try {
        response.json = JSON.parse(text)
      } catch {
        response.json = undefined
      }
    },
  }
  return response
}

/** The notebook route harness: temp library, fake body, fake response. */
function makeHarness() {
  const state = { body: null }
  const context = {
    config: { dataDir: join(root, 'data'), toolsDir: join(root, 'data', 'tools') },
    options: {},
    catalog: async () => catalog,
    activeLibrary: async () => library,
    chapterFromQuery: async url => {
      const match = resolveChapter(catalog, url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
      return match.ok === true ? match : { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
    },
    mutationBody: async () => state.body,
  }
  const routes = createNoteRoutes(context)
  return {
    state,
    route: routes.find(item => item.path === '/pdfdesk/notebook'),
  }
}

/** One notebook route call. */
async function call(harness, method, query = '') {
  const response = fakeResponse()
  const url = new URL(`http://127.0.0.1/pdfdesk/notebook${query}`)
  await harness.route.handler({ method, headers: {}, socket: { remoteAddress: '127.0.0.1' } }, response, url)
  return response
}

/** POST one notebook action. */
async function post(harness, body) {
  harness.state.body = body
  return call(harness, 'POST')
}

async function readCard() {
  return (await readNotebook(library, BOOK, CODE)).cards[0]
}

{
  const harness = makeHarness()
  const hiddenResponse = await post(harness, { action: 'hide', book: BOOK, code: CODE, address: ADDRESS })
  const hidden = hiddenResponse.json?.notebook?.cards?.[0]
  ok('POST hide answers 200 with the stored notebook',
    hiddenResponse.statusCode === 200 && hiddenResponse.json?.ok === true, hiddenResponse.json)
  ok('POST hide marks the card and schedules one day',
    hidden?.hidden === true && hidden?.review?.intervalDays === 1 && hidden?.review?.streak === 0
    && hidden?.review?.dueAt > Date.now(), hidden?.review)
  ok('POST hide writes the schedule to disk',
    (await readCard()).hidden === true && (await readCard()).review.intervalDays === 1)

  const dueNow = await call(harness, 'GET', `?book=${BOOK}&code=${CODE}&due=1`)
  same('GET due right after a hide is empty (it is due tomorrow)',
    [dueNow.statusCode, dueNow.json?.ok, dueNow.json?.due], [200, true, []])

  const passed = await post(harness, { action: 'review', book: BOOK, code: CODE, address: ADDRESS, result: 'pass' })
  const passedCard = passed.json?.notebook?.cards?.[0]
  ok('POST review pass answers 200 and moves to three days',
    passed.statusCode === 200 && passedCard?.review?.intervalDays === 3 && passedCard?.review?.streak === 1,
    passedCard?.review)
  ok('a pass keeps the card hidden', passedCard?.hidden === true && passedCard?.deletedAt === null)

  const failed = await post(harness, { action: 'review', book: BOOK, code: CODE, address: ADDRESS, result: 'fail' })
  const failedCard = failed.json?.notebook?.cards?.[0]
  ok('POST review fail resets to one day and keeps it hidden',
    failed.statusCode === 200 && failedCard?.review?.streak === 0
    && failedCard?.review?.intervalDays === 1 && failedCard?.hidden === true, failedCard?.review)

  const restored = await post(harness, { action: 'restore', book: BOOK, code: CODE, address: ADDRESS })
  const restoredCard = restored.json?.notebook?.cards?.[0]
  ok('POST restore un-hides and clears the schedule',
    restored.statusCode === 200 && restoredCard?.hidden === false
    && restoredCard?.review?.dueAt === null && restoredCard?.review?.streak === 0, restoredCard)

  await post(harness, { action: 'hide', book: BOOK, code: CODE, address: ADDRESS })
  const plain = await call(harness, 'GET', `?book=${BOOK}&code=${CODE}`)
  ok('GET without due=1 keeps the old shape', plain.statusCode === 200 && plain.json.ok === true
    && plain.json.notebook !== undefined && plain.json.due === undefined, Object.keys(plain.json ?? {}))

  const beforeBad = await readFile(join(libraryDir, '.pdfdesk', 'notebook', BOOK, `${CODE}.json`), 'utf8')
  const noCard = await post(harness, { action: 'hide', book: BOOK, code: CODE, address: 'card-unknown' })
  ok('an address with no card is a 400 no-card',
    noCard.statusCode === 400 && noCard.json?.error?.code === 'no-card', noCard.json)
  const badResult = await post(harness, { action: 'review', book: BOOK, code: CODE, address: ADDRESS, result: 'maybe' })
  ok('a review without pass/fail is a 400 invalid-result',
    badResult.statusCode === 400 && badResult.json?.error?.code === 'invalid-result', badResult.json)
  const badAction = await post(harness, { action: 'purge', book: BOOK, code: CODE, address: ADDRESS })
  ok('purge/delete is not an exposed action',
    badAction.statusCode === 400 && badAction.json?.error?.code === 'invalid-action', badAction.json)
  const afterBad = await readFile(join(libraryDir, '.pdfdesk', 'notebook', BOOK, `${CODE}.json`), 'utf8')
  ok('a refused action writes nothing', afterBad === beforeBad)
  ok('the refused purge did not remove the card', (await readNotebook(library, BOOK, CODE)).cards.length === 2)

  await writeNotebook(library, BOOK, CODE, hideCard(await readNotebook(library, BOOK, CODE), OTHER, Date.now() - 2 * DAY))
  const dueResponse = await call(harness, 'GET', `?book=${BOOK}&code=${CODE}&due=1`)
  ok('GET due=1 lists a past-due pruned card',
    dueResponse.statusCode === 200 && dueResponse.json?.due?.length === 1
    && dueResponse.json.due[0].address === OTHER && dueResponse.json.due[0].hidden === true, dueResponse.json?.due)
}

/* -------------------------------------------------------------- source seam -- */
const storeText = await readFile(new URL('../src/host/stores/notebook.js', import.meta.url), 'utf8')
ok('the store never grows a purge/remove-card verb',
  !/export\s+function\s+purge/iu.test(storeText) && !/purgeCard/u.test(storeText))
ok('deleteCard is still a tombstone', storeText.includes("action: 'delete'"))
ok('reviews never write a physical-delete action',
  !/action:\s*'delete'/u.test(storeText.slice(storeText.indexOf('export function advanceReview'))))

await rm(root, { recursive: true, force: true })

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`NOTEBOOK PRUNE FAILED (${failures})`)
  process.exit(1)
}
console.log('notebook prune ok')
