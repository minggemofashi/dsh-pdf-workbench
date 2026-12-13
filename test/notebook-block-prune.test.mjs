/**
 * N2a: block-level pruning tombstones (`hideBlock` / `restoreBlock` /
 * `hiddenBlockIds`).
 *
 *   node test/notebook-block-prune.test.mjs
 *
 * A block is hidden by *recording* it: one `prune` entry `{ cardId, blockId,
 * at, action }`, no block removed, no field rewritten, no format change. The
 * store half runs on a fixed clock and checks the three promises every caller
 * depends on — the same notebook object comes back when nothing changes
 * (idempotent and isolating), a block that is not on the card is refused, and
 * the current hidden set is the *last* action per (card, block). The
 * persistence half writes the notebook and reads it back through
 * `readNotebook`, which is where a `blockId` dropped by `sanitizePrune` would
 * show up.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/notebook-block-prune
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  NOTEBOOK_FORMAT,
  NOTEBOOK_VERSION,
  emptyNotebook,
  hiddenBlockIds,
  hideBlock,
  hideCard,
  normalizeNotebook,
  readNotebook,
  restoreBlock,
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

/** One set as a sorted array, for the assertions below. */
function ids(set) {
  return [...set]
}

const NOW = 1_768_000_000_000
const DAY = 24 * 60 * 60 * 1000
const BOOK = 'book1'
const CODE = 'c01'
const ADDRESS = 'thm-thm-2.1'
const OTHER = 'thm-def-1.1'

/**
 * A notebook with two cards: the theorem carries two blocks (`blk-1` 一句话,
 * `blk-2` 答疑), the definition one (`blk-3` 卡点).
 * @returns {object} the notebook.
 */
function baseNotebook() {
  let notebook = emptyNotebook(BOOK, CODE)
  notebook = upsertCard(notebook, {
    address: ADDRESS,
    kind: 'theorem',
    page: 12,
    blocks: [
      { type: 'guide-card', text: '一句话' },
      { type: 'qa', text: '答疑' },
    ],
  }, NOW)
  return upsertCard(notebook, {
    address: OTHER,
    kind: 'definition',
    page: 3,
    blocks: [{ type: 'guide-gap', text: '卡点' }],
  }, NOW)
}

/** The card at `address`. */
function cardAt(notebook, address) {
  return notebook.cards.find(card => card.address === address)
}

/* ------------------------------------------------------------ the record -- */
{
  const base = baseNotebook()
  const before = JSON.stringify(base)
  same('the fixture numbers blocks chapter-wide', base.cards.map(card => card.blocks.map(block => block.id)),
    [['blk-1', 'blk-2'], ['blk-3']])

  const hidden = hideBlock(base, ADDRESS, 'blk-1', NOW)
  ok('hideBlock does not mutate its input', JSON.stringify(base) === before)
  ok('hideBlock returns a new notebook', hidden !== base)
  same('hideBlock records the block tombstone',
    hidden.prune.at(-1), { cardId: `card-${ADDRESS}`, blockId: 'blk-1', at: NOW, action: 'hide' })
  same('hideBlock keeps the prune history in order', hidden.prune.map(entry => entry.action), ['hide'])
  same('hideBlock moves the update time', hidden.updatedAt, NOW)

  // The whole point of a tombstone: the card is untouched. `cards` keeps the
  // block, its id, its text and its place, and the card's own pruning state and
  // review schedule are not involved in a block-level decision.
  same('hideBlock leaves every block in place, in order',
    cardAt(hidden, ADDRESS).blocks.map(block => [block.id, block.type, block.text]),
    [['blk-1', 'guide-card', '一句话'], ['blk-2', 'qa', '答疑']])
  same('hideBlock does not touch the card tombstone or the schedule',
    [cardAt(hidden, ADDRESS).hidden, cardAt(hidden, ADDRESS).deletedAt, cardAt(hidden, ADDRESS).review],
    [false, null, { dueAt: null, lastAt: null, intervalDays: 0, streak: 0 }])
  same('hideBlock keeps the schema version', [hidden.format, hidden.version], [NOTEBOOK_FORMAT, NOTEBOOK_VERSION])
  same('hideBlock leaves the other cards alone', cardAt(hidden, OTHER), base.cards[1])

  // Idempotency is object identity, not deep equality: a repeated hide is
  // refused before anything is copied, so a client retry cannot restart a clock.
  ok('hiding the same block twice returns the same notebook',
    hideBlock(hidden, ADDRESS, 'blk-1', NOW + DAY) === hidden)
  ok('the repeat did not append a second record', hidden.prune.length === 1)

  // A handle may be the card id as well as the address.
  const byId = hideBlock(base, `card-${OTHER}`, 'blk-3', NOW)
  same('hideBlock accepts a card id as its handle',
    byId.prune.at(-1), { cardId: `card-${OTHER}`, blockId: 'blk-3', at: NOW, action: 'hide' })
  const dflt = hideBlock(base, ADDRESS, 'blk-2')
  ok('hideBlock defaults `now` to the wall clock', dflt.prune.at(-1).at > 0)
}

/* ------------------------------------------------------------ isolation -- */
{
  const base = baseNotebook()
  // `blk-3` exists in the chapter but on the other card: hiding it through this
  // card must not write a record the other card's state would then disagree with.
  ok('a block of another card is refused', hideBlock(base, ADDRESS, 'blk-3', NOW) === base)
  ok('no record is written for a foreign block', base.prune.length === 0)
  ok('a missing block is refused', hideBlock(base, ADDRESS, 'blk-99', NOW) === base)
  ok('a block id that is not `blk-<n>` is refused', hideBlock(base, ADDRESS, 'nope', NOW) === base)
  ok('a non-string block id is refused', hideBlock(base, ADDRESS, 42, NOW) === base)
  ok('an unknown card handle is refused', hideBlock(base, 'card-nope', 'blk-1', NOW) === base)
  ok('an empty handle is refused', hideBlock(base, '', 'blk-1', NOW) === base)
  ok('a non-notebook is refused', hideBlock(null, ADDRESS, 'blk-1', NOW) === null)

  // Cross-card isolation the other way round: one card's tombstone says nothing
  // about the same id read through another card.
  const hidden = hideBlock(base, ADDRESS, 'blk-1', NOW)
  same('hiding on one card leaves the other card empty', ids(hiddenBlockIds(hidden, OTHER)), [])
  ok('the same id is still hidden on its own card', hiddenBlockIds(hidden, ADDRESS).has('blk-1'))

  // Card-level pruning is a different axis: `hideCard` writes no `blockId`, so a
  // card tombstone never hides a block and a block tombstone never hides a card.
  const cardHidden = hideCard(base, ADDRESS, NOW)
  same('hideCard hides no block', ids(hiddenBlockIds(cardHidden, ADDRESS)), [])
  same('hideCard is still a card-level record', cardHidden.prune.at(-1),
    { cardId: `card-${ADDRESS}`, at: NOW, action: 'hide' })
  same('a hidden block does not hide its card',
    [cardAt(hidden, ADDRESS).hidden, cardAt(hidden, ADDRESS).deletedAt], [false, null])
  same('restoreCard does not un-hide a block',
    ids(hiddenBlockIds(restoreCard(cardHidden, ADDRESS, NOW + DAY), ADDRESS)), [])
}

/* ------------------------------------------------------- hiddenBlockIds -- */
{
  const base = baseNotebook()
  same('a card with no records hides nothing', ids(hiddenBlockIds(base, ADDRESS)), [])
  ok('an unknown card hides nothing', hiddenBlockIds(base, 'card-nope').size === 0)

  const one = hideBlock(base, ADDRESS, 'blk-2', NOW)
  same('one hidden block is listed', ids(hiddenBlockIds(one, ADDRESS)), ['blk-2'])
  const both = hideBlock(one, ADDRESS, 'blk-1', NOW + 1)
  same('the set comes back in card order', ids(hiddenBlockIds(both, ADDRESS)), ['blk-1', 'blk-2'])

  const restored = restoreBlock(both, ADDRESS, 'blk-1', NOW + 2)
  same('restoreBlock records the way back', restored.prune.at(-1),
    { cardId: `card-${ADDRESS}`, blockId: 'blk-1', at: NOW + 2, action: 'restore' })
  same('the restored block leaves the set', ids(hiddenBlockIds(restored, ADDRESS)), ['blk-2'])
  same('restoreBlock keeps the block itself',
    cardAt(restored, ADDRESS).blocks.map(block => block.id), ['blk-1', 'blk-2'])
  same('the restore history is kept, not rewritten',
    restored.prune.map(entry => entry.action), ['hide', 'hide', 'restore'])
  ok('restoring a visible block is refused', restoreBlock(one, ADDRESS, 'blk-1', NOW) === one)
  ok('restoring the same block twice returns the same notebook',
    restoreBlock(restored, ADDRESS, 'blk-1', NOW + 3) === restored)
  ok('restoring a block of another card is refused', restoreBlock(restored, ADDRESS, 'blk-3', NOW) === restored)

  // Hide → restore → hide again: the last record wins, so the block is hidden.
  const again = hideBlock(restored, ADDRESS, 'blk-1', NOW + 4)
  same('the last action wins after a second hide',
    ids(hiddenBlockIds(again, ADDRESS)), ['blk-1', 'blk-2'])

  // The rule is "last record per (card, block)", not "first" and not "any":
  // a hand-built history proves both directions, including the case a mutator
  // cannot produce on its own.
  const history = normalizeNotebook({
    ...base,
    prune: [
      { cardId: `card-${ADDRESS}`, blockId: 'blk-1', at: 100, action: 'hide' },
      { cardId: `card-${ADDRESS}`, blockId: 'blk-1', at: 200, action: 'restore' },
      { cardId: `card-${ADDRESS}`, at: 300, action: 'hide' },
      { cardId: `card-${OTHER}`, blockId: 'blk-3', at: 400, action: 'hide' },
      { cardId: `card-${ADDRESS}`, blockId: 'blk-2', at: 500, action: 'delete' },
    ],
  }, BOOK, CODE)
  same('a restore after a hide clears the block', ids(hiddenBlockIds(history, ADDRESS)), [])
  same('a card-level record is not a block record', ids(hiddenBlockIds(history, OTHER)), ['blk-3'])

  // A block that is gone (the 导读 reset removes blocks outright) leaves its
  // tombstone behind; the set only ever names blocks the card still carries.
  const gone = { ...base, cards: [{ ...base.cards[0], blocks: [base.cards[0].blocks[1]] }, base.cards[1]] }
  const staled = { ...gone, prune: [{ cardId: `card-${ADDRESS}`, blockId: 'blk-1', at: NOW, action: 'hide' }] }
  same('a tombstone of a removed block is not reported', ids(hiddenBlockIds(staled, ADDRESS)), [])
}

/* ---------------------------------------------------------- persistence -- */
const root = await mkdtemp(join(tmpdir(), 'pdfdesk-block-prune-'))
const library = { id: 'lib', name: '测试库', libraryDir: join(root, '库') }
try {
  const persisted = hideBlock(hideBlock(baseNotebook(), ADDRESS, 'blk-1', NOW), ADDRESS, 'blk-2', NOW + DAY)
  await writeNotebook(library, BOOK, CODE, persisted)
  const reread = await readNotebook(library, BOOK, CODE)

  same('a written block tombstone reads back whole', reread.prune, [
    { cardId: `card-${ADDRESS}`, blockId: 'blk-1', at: NOW, action: 'hide' },
    { cardId: `card-${ADDRESS}`, blockId: 'blk-2', at: NOW + DAY, action: 'hide' },
  ])
  same('the roundtrip keeps both block ids', ids(hiddenBlockIds(reread, ADDRESS)), ['blk-1', 'blk-2'])
  same('the roundtrip keeps the card and its blocks',
    reread.cards.map(card => card.blocks.map(block => [block.id, block.text])),
    [[['blk-1', '一句话'], ['blk-2', '答疑']], [['blk-3', '卡点']]])
  same('the roundtrip keeps format 1', [reread.format, reread.version], [1, 1])
  same('the roundtrip is the notebook as stored', reread, persisted)

  const roundTripped = restoreBlock(reread, ADDRESS, 'blk-1', NOW + 2 * DAY)
  await writeNotebook(library, BOOK, CODE, roundTripped)
  const restoredAgain = await readNotebook(library, BOOK, CODE)
  same('a written restore reads back too',
    ids(hiddenBlockIds(restoredAgain, ADDRESS)), ['blk-2'])
  same('the restore survives the roundtrip',
    restoredAgain.prune.at(-1), { cardId: `card-${ADDRESS}`, blockId: 'blk-1', at: NOW + 2 * DAY, action: 'restore' })
} finally {
  await rm(root, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`NOTEBOOK BLOCK PRUNE FAILED (${failures})`)
  process.exit(1)
}
console.log('notebook block prune ok')
