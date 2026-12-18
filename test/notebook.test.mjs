/**
 * The chapter notebook store: address-aggregated cards, pruning tombstones and
 * the 1/3/7/30 review schedule.
 *
 *   node test/notebook.test.mjs
 *
 * The notebook is a pure model over a `format: 1` document: every mutator
 * returns a new notebook, the same address always keeps one card, block ids are
 * chapter-wide and stable, pruning hides instead of deleting, and a damaged /
 * wrong-format file reads as an empty notebook. The file itself is written
 * atomically beside the other library stores.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  NOTEBOOK_FORMAT,
  NOTEBOOK_VERSION,
  addBlock,
  advanceReview,
  blockSignature,
  cardHasBlock,
  cardOf,
  clearGuide,
  clearNotebook,
  deleteCard,
  dueCards,
  emptyNotebook,
  hiddenBlockIds,
  hideBlock,
  hideCard,
  nextReviewDays,
  normalizeNotebook,
  notebookFile,
  organizeNotebook,
  projectNotebook,
  readNotebook,
  removeBlock,
  replaceBlock,
  restoreBlock,
  restoreCard,
  setBlocksHidden,
  setQuizAnswer,
  upsertCard,
  writeNotebook,
} from '../src/host/stores/notebook.js'
import { STORES, STORE_IDS } from '../src/host/stores/registry.js'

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

/** No `*.tmp` file is left in a directory. */
async function noTempFiles(dir, name) {
  const names = await readdir(dir)
  ok(`no temp file left for ${name}`, names.every(entry => !entry.endsWith('.tmp')), names)
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-notebook-'))
const library = join(root, '库')
const BOOK = '数学分析'
const CODE = 'c01'
const NOW = 1_768_000_000_000
const DAY = 24 * 60 * 60 * 1000

/* --------------------------------------------------------- format, paths -- */
same('the notebook format is 1', NOTEBOOK_FORMAT, 1)
same('the notebook schema version is 1', NOTEBOOK_VERSION, 1)
same(
  'the notebook lives under .pdfdesk/notebook',
  notebookFile(library, BOOK, CODE),
  join(library, '.pdfdesk', 'notebook', BOOK, `${CODE}.json`),
)
same('a library entry is enough to address the file', notebookFile({ libraryDir: library }, BOOK, CODE),
  join(library, '.pdfdesk', 'notebook', BOOK, `${CODE}.json`))
same('a path-like book has no file', notebookFile(library, '../坏', CODE), '')
same('a traversal book has no file', notebookFile(library, '..', CODE), '')
same('a drive-qualified book has no file', notebookFile(library, 'C:\\书', CODE), '')
same('a path-like chapter has no file', notebookFile(library, BOOK, '../c02'), '')
same('a traversal chapter has no file', notebookFile(library, BOOK, '..'), '')
same('a non-chapter code has no file', notebookFile(library, BOOK, 'ch01'), '')
same('a caller without a library has no file', notebookFile({}, BOOK, CODE), '')

/* ------------------------------------------------------------- empty/read -- */
const empty = emptyNotebook(BOOK, CODE)
same('an empty notebook is format 1', empty.format, NOTEBOOK_FORMAT)
same('an empty notebook carries no cards, prune records or time',
  [empty.cards, empty.prune, empty.updatedAt], [[], [], 0])
same('an absent file reads as empty', await readNotebook(library, BOOK, CODE), empty)
same('an absent file creates no directory', existsSync(join(library, '.pdfdesk', 'notebook')), false)

const notebookPath = notebookFile(library, BOOK, CODE)
await mkdir(join(library, '.pdfdesk', 'notebook', BOOK), { recursive: true })
await writeFile(notebookPath, '{ not json', 'utf8')
same('a damaged file reads as empty', await readNotebook(library, BOOK, CODE), empty)
same('a damaged file keeps the addressed ids',
  [(await readNotebook(library, BOOK, CODE)).book, (await readNotebook(library, BOOK, CODE)).code], [BOOK, CODE])
await writeFile(notebookPath, JSON.stringify({ format: 2, cards: [{ address: 'thm-thm-2.1', kind: 'theorem' }] }), 'utf8')
same('a format-2 file reads as empty', (await readNotebook(library, BOOK, CODE)).cards, [])
await writeFile(notebookPath, JSON.stringify([1, 2, 3]), 'utf8')
same('a non-object document reads as empty', await readNotebook(library, BOOK, CODE), empty)
same('an unsafe book reads as empty', (await readNotebook(library, '../坏', CODE)).cards, [])

/* ------------------------------------------------------------ write/read -- */
const first = upsertCard(empty, {
  address: 'thm-thm-2.1',
  kind: 'theorem',
  title: '定理 2.1',
  page: 12,
  blocks: [{
    type: 'guide-card',
    title: '一句话',
    text: '条件成立则结论成立',
    fields: { condition: '对任意 x', conclusion: 'f(x) > 0', bogus: 'drop' },
    source: { sessionId: 'session-1', artifact: '导读.md', bogus: 'drop' },
  }],
}, NOW)
same('the empty input is not mutated', empty.cards.length, 0)
same('a first upsert creates one card', first.cards.length, 1)
same('the card id is derived from the address', first.cards[0].id, 'card-thm-thm-2.1')
same('a new card is visible and unscheduled',
  [first.cards[0].hidden, first.cards[0].deletedAt, first.cards[0].review],
  [false, null, { dueAt: null, lastAt: null, intervalDays: 0, streak: 0 }])
same('the first block is blk-1', first.cards[0].blocks[0].id, 'blk-1')
same('the block records when it was written', first.cards[0].blocks[0].createdAt, NOW)

const stored = await writeNotebook(library, BOOK, CODE, first)
same('a write stamps the update time', stored.updatedAt, NOW)
const rawFile = JSON.parse(await readFile(notebookPath, 'utf8'))
same('the file says format 1', rawFile.format, NOTEBOOK_FORMAT)
same('the file says schema version 1', rawFile.version, NOTEBOOK_VERSION)
same('the file keeps the addressed book and code', [rawFile.book, rawFile.code], [BOOK, CODE])
same('the file keeps the derived card id', rawFile.cards[0].id, 'card-thm-thm-2.1')
same('the file keeps the block id', rawFile.cards[0].blocks[0].id, 'blk-1')
same('unknown block fields are dropped', Object.keys(rawFile.cards[0].blocks[0].fields), ['condition', 'conclusion'])
same('unknown provenance fields are dropped', Object.keys(rawFile.cards[0].blocks[0].source), ['sessionId', 'artifact'])
await noTempFiles(join(library, '.pdfdesk', 'notebook', BOOK), 'notebook.json')
const reread = await readNotebook(library, BOOK, CODE)
same('a written notebook reads back unchanged', reread, stored)
same('normalization is idempotent', normalizeNotebook(JSON.parse(JSON.stringify(stored)), BOOK, CODE), stored)

let refused = false
try {
  await writeNotebook(library, BOOK, CODE, { format: 2, cards: [] })
} catch {
  refused = true
}
ok('a format-2 write is refused', refused)
refused = false
try {
  await writeNotebook(library, '../坏', CODE, empty)
} catch {
  refused = true
}
ok('a write with a path-like book is refused', refused)
refused = false
try {
  await writeNotebook(library, BOOK, CODE, null)
} catch {
  refused = true
}
ok('a write without a document is refused', refused)

/* --------------------------------------------------------------- normalize -- */
const raw = {
  format: 1,
  version: 99,
  book: '别的书',
  code: 'c99',
  updatedAt: 1234,
  extra: 'drop',
  cards: [
    {
      id: 'card-fake',
      address: 'thm-thm-2.1',
      kind: 'theorem',
      title: '  定理 2.1  ',
      page: '12',
      extra: 'drop',
      hidden: true,
      deletedAt: 0,
      review: { dueAt: 500, lastAt: 400, intervalDays: -2, streak: '3', bogus: 1 },
      blocks: [
        { id: 'blk-2', type: 'qa', title: '问', text: '答', fields: { answer: '42', bogus: 'x' }, source: { sessionId: 'session-1', bogus: 'x' }, createdAt: 10, extra: 'drop' },
        { id: 'blk-bad', type: 'qa', text: 'bad id' },
        { id: 'blk-1', type: 'bogus', text: 'bad type' },
        { id: 'blk-2', type: 'guide-gap', text: 'duplicate id' },
      ],
    },
    { address: 'thm-thm-2.1', kind: 'definition', blocks: [] },
    { address: 'bad address!', kind: 'theorem', blocks: [] },
    { address: 'proof-thm-2.1', kind: 'bogus', blocks: [] },
    {
      address: 'thm-def-1.1',
      kind: 'definition',
      title: '',
      page: 0,
      blocks: [
        { id: 'blk-2', type: 'qa', text: 'cross-card duplicate id' },
        { id: 'blk-7', type: 'qa', text: 'kept' },
      ],
    },
  ],
  prune: [
    { cardId: 'card-thm-thm-2.1', at: 100, action: 'hide', extra: 'x' },
    { cardId: 'card-thm-thm-2.1', blockId: 'blk-9', at: 200, action: 'delete' },
    { cardId: 'card-thm-thm-2.1', at: 300, action: 'bogus' },
    { cardId: 'not-a-card', at: 400, action: 'hide' },
    { cardId: 'card-thm-thm-2.1', at: 0, action: 'hide' },
  ],
}
const clean = normalizeNotebook(raw, BOOK, CODE)
same('normalize keeps the agreed top-level keys', Object.keys(clean),
  ['format', 'version', 'book', 'code', 'updatedAt', 'cards', 'prune', 'reflections'])
same('normalize forces the schema version', clean.version, NOTEBOOK_VERSION)
same('the addressed book and code win over the file', [clean.book, clean.code], [BOOK, CODE])
same('normalize keeps the update time', clean.updatedAt, 1234)
same('normalize drops an extra top-level field', clean.extra, undefined)
same('normalize drops a duplicate address', clean.cards.length, 2)
same('normalize recomputes the card id', clean.cards[0].id, 'card-thm-thm-2.1')
same('normalize trims a title', clean.cards[0].title, '定理 2.1')
same('normalize keeps a page', clean.cards[0].page, 12)
same('normalize turns a zero tombstone into null', clean.cards[0].deletedAt, null)
same('normalize keeps the agreed review keys', clean.cards[0].review,
  { dueAt: 500, lastAt: 400, intervalDays: 0, streak: 3 })
same('normalize keeps one block of the first card', clean.cards[0].blocks.map(block => block.id), ['blk-2'])
same('normalize keeps the agreed block keys', Object.keys(clean.cards[0].blocks[0]),
  ['id', 'type', 'title', 'text', 'fields', 'source', 'createdAt'])
same('normalize keeps only named block fields', clean.cards[0].blocks[0].fields, { answer: '42' })
same('normalize keeps only provenance fields', clean.cards[0].blocks[0].source, { sessionId: 'session-1' })
same('normalize drops a bad address', clean.cards.some(card => card.address.includes(' ')), false)
same('normalize drops an unknown kind', clean.cards.some(card => card.kind === 'bogus'), false)
same('normalize drops a cross-card duplicate block id', clean.cards[1].blocks.map(block => block.id), ['blk-7'])
same('normalize drops optional empty fields', [clean.cards[1].title, clean.cards[1].page], [undefined, undefined])
same('normalize keeps the agreed prune keys', clean.prune[1], {
  cardId: 'card-thm-thm-2.1', blockId: 'blk-9', at: 200, action: 'delete',
})
same('normalize drops bad prune records', clean.prune.length, 2)
same('a format-2 document normalizes empty', [normalizeNotebook({ format: 2 }, BOOK, CODE).cards, normalizeNotebook({ format: 2 }, BOOK, CODE).prune], [[], []])
same('a non-object normalizes empty', normalizeNotebook('x', BOOK, CODE).cards, [])

/* --------------------------------------- intent card, additive (2026-12-13) -- */
// A block may carry an `intent` tag (the question class the note answers) and
// the three intent-card fields (定性 / 具体疑问 / 为什么有疑问). Both are additive:
// `format` stays 1, an unknown tag is dropped like an unknown field, `position`
// is still read off the blocks written before that date, and nothing migrates.
const INTENT_DOC = {
  format: 1,
  version: 1,
  book: BOOK,
  code: CODE,
  updatedAt: 7,
  cards: [{
    address: 'thm-def-1.1',
    kind: 'definition',
    blocks: [
      {
        id: 'blk-1',
        type: 'qa',
        intent: 'why',
        fields: {
          lens: '前置知识欠缺',
          question: '为什么这一步成立',
          why: '把同态想成了群的',
          answer: '由定义',
          check: '拿 Z/2 试一遍',
          position: 'p.1',
        },
      },
      { id: 'blk-2', type: 'qa', intent: 'because', fields: { answer: '另一句' } },
      { id: 'blk-3', type: 'qa', intent: '   ', fields: { answer: '空标签' } },
    ],
  }],
  prune: [],
}
const intentClean = normalizeNotebook(INTENT_DOC, BOOK, CODE)
same('normalize keeps the block intent tag', intentClean.cards[0].blocks[0].intent, 'why')
same('normalize keeps the three intent-card fields and the legacy position',
  Object.keys(intentClean.cards[0].blocks[0].fields),
  ['lens', 'question', 'why', 'position', 'answer', 'check'])
same('normalize drops an unknown intent tag but keeps the block',
  [intentClean.cards[0].blocks[1].intent, intentClean.cards[0].blocks[1].fields],
  [undefined, { answer: '另一句' }])
same('normalize drops a blank intent tag', intentClean.cards[0].blocks[2].intent, undefined)
same('normalize is idempotent for an intent card',
  normalizeNotebook(JSON.parse(JSON.stringify(intentClean)), BOOK, CODE), intentClean)

const intentAdded = addBlock(intentClean, 'thm-def-1.1', {
  type: 'qa',
  intent: 'boundary',
  fields: { lens: '条件边界', question: '能不能去掉 A 有限', why: '  ', answer: '不能', check: '取无限集' },
}, NOW)
same('addBlock stores the intent and the new fields on a new block',
  [intentAdded.cards[0].blocks.at(-1).id, intentAdded.cards[0].blocks.at(-1).intent,
    intentAdded.cards[0].blocks.at(-1).fields],
  ['blk-4', 'boundary', { lens: '条件边界', question: '能不能去掉 A 有限', answer: '不能', check: '取无限集' }])

// The write path is the only one that can prove the fields survive a restart:
// the same key order, the same values, `format: 1` on disk.
const intentLibrary = join(root, '意图库')
await writeNotebook(intentLibrary, BOOK, CODE, upsertCard(emptyNotebook(BOOK, CODE), {
  address: 'thm-def-1.1',
  kind: 'definition',
  blocks: [{
    type: 'qa',
    intent: 'gap',
    fields: { lens: '动机缺环', question: '中间缺了什么', answer: '补一步', check: '重写一遍' },
  }],
}, NOW))
same('a stored intent card reads back byte for byte',
  (await readNotebook(intentLibrary, BOOK, CODE)).cards[0].blocks[0],
  {
    id: 'blk-1',
    type: 'qa',
    intent: 'gap',
    fields: {
      lens: '动机缺环',
      question: '中间缺了什么',
      answer: '补一步',
      check: '重写一遍',
    },
    createdAt: NOW,
  })
same('the intent card keeps format 1 on disk',
  JSON.parse(await readFile(notebookFile(intentLibrary, BOOK, CODE), 'utf8')).format, NOTEBOOK_FORMAT)

/* ----------------------------------------------------------------- upsert -- */
const one = upsertCard(empty, {
  address: 'thm-thm-2.1',
  kind: 'theorem',
  title: '定理 2.1',
  page: 12,
  blocks: [{ type: 'guide-card', text: '条件' }, { type: 'guide-gap', text: '为什么' }],
}, NOW)
same('two blocks are numbered in order', one.cards[0].blocks.map(block => block.id), ['blk-1', 'blk-2'])

const two = upsertCard(one, {
  address: 'thm-def-1.1',
  kind: 'definition',
  title: '定义 1.1',
  blocks: [{ type: 'qa', text: '问' }],
}, NOW + 1_000)
same('a different address is a second card', two.cards.length, 2)
same('block ids keep counting across cards', two.cards[1].blocks[0].id, 'blk-3')

const beforeMerge = JSON.stringify(two)
const merged = upsertCard(two, {
  address: 'thm-thm-2.1',
  blocks: [
    { id: 'blk-2', type: 'guide-gap', title: '卡点', text: '改过' },
    { id: 'blk-1', type: 'guide-card', text: '条件' },
    { type: 'qa', text: '新块' },
  ],
}, NOW + 2_000)
same('a same-address upsert keeps one card', merged.cards.length, 2)
same('an existing block is updated in place', merged.cards[0].blocks[1].text, '改过')
same('merged blocks keep their order', merged.cards[0].blocks.map(block => block.id), ['blk-1', 'blk-2', 'blk-4'])
same('a merged block keeps its createdAt', merged.cards[0].blocks[1].createdAt, NOW)
same('a card keeps its title when the update omits it', merged.cards[0].title, '定理 2.1')
same('the other card is untouched by the merge', merged.cards[1].blocks[0].id, 'blk-3')
same('upsert does not mutate its input', JSON.stringify(two), beforeMerge)
same('upsert moves the update time', merged.updatedAt, NOW + 2_000)

const pruned = deleteCard(hideCard(merged, 'card-thm-thm-2.1', NOW + 3_000), 'card-thm-thm-2.1', NOW + 4_000)
const reviewed = advanceReview(pruned, 'thm-thm-2.1', NOW + 5_000)
const regenerated = upsertCard(reviewed, {
  address: 'thm-thm-2.1',
  kind: 'theorem',
  blocks: [{ type: 'qa', text: '再生成' }],
}, NOW + 6_000)
same('a regenerate keeps the pruning tombstones', [regenerated.cards[0].hidden, regenerated.cards[0].deletedAt], [true, NOW + 4_000])
same('a regenerate keeps the review schedule', [regenerated.cards[0].review.streak, regenerated.cards[0].review.dueAt],
  [1, NOW + 5_000 + DAY])
same('a regenerate appends after the known blocks', regenerated.cards[0].blocks.map(block => block.id).at(-1), 'blk-5')

same('upsert refuses a bad address', upsertCard(merged, { address: 'bad address!', kind: 'theorem' }) === merged, true)
same('upsert refuses a new card without a valid kind', upsertCard(merged, { address: 'thm-new-1', kind: 'bogus' }) === merged, true)
same('upsert refuses a null input', upsertCard(merged, null) === merged, true)
const partial = upsertCard(merged, {
  address: 'thm-ex-1.1',
  kind: 'example',
  blocks: [{ type: 'bogus' }, { type: 'qa', text: '有效块' }],
}, NOW + 7_000)
same('upsert drops an unsupported block and keeps the valid one',
  partial.cards.at(-1).blocks.map(block => [block.id, block.text]), [['blk-5', '有效块']])

/* --------------------------------------------------------------- addBlock -- */
const added = addBlock(merged, 'thm-thm-2.1', { type: 'guide-gap', text: '追加' }, NOW + 8_000)
same('addBlock appends the next chapter id', added.cards[0].blocks.map(block => block.id), ['blk-1', 'blk-2', 'blk-4', 'blk-5'])
same('addBlock moves the update time', added.updatedAt, NOW + 8_000)
const added2 = addBlock(added, 'card-thm-def-1.1', { type: 'exercise', text: '练习' }, NOW + 9_000)
same('addBlock takes a card id as its handle', added2.cards[1].blocks.map(block => block.id), ['blk-3', 'blk-6'])
same('addBlock leaves the other card alone', added2.cards[0].blocks.length, 4)
same('addBlock refuses an unknown card', addBlock(added2, 'card-nope', { type: 'qa', text: 'x' }) === added2, true)
same('addBlock refuses an unsupported type', addBlock(added2, 'thm-def-1.1', { type: 'bogus' }) === added2, true)
const duplicated = addBlock(added2, 'thm-def-1.1', { id: 'blk-1', type: 'qa', text: '重复 id' }, NOW + 10_000)
same('addBlock never reuses an existing id', duplicated.cards[1].blocks.at(-1).id, 'blk-7')

const explicitBase = upsertCard(emptyNotebook(BOOK, CODE), { address: 'thm-x-1', kind: 'qa' }, NOW)
const explicit = addBlock(explicitBase, 'thm-x-1', { id: 'blk-9', type: 'qa', text: '外部编号' }, NOW + 1)
same('addBlock accepts a free explicit id', explicit.cards[0].blocks[0].id, 'blk-9')
same('the next automatic id follows an explicit one',
  addBlock(explicit, 'thm-x-1', { type: 'qa', text: '下一个' }, NOW + 2).cards[0].blocks.at(-1).id, 'blk-10')

/* ----------------------------------------------------------- replaceBlock -- */
// 2026-12-14 (片 B): 「重新生成」 swaps one answer's content where it sits, so a
// second run cannot leave two answers under one 条目.
const answers = addBlock(upsertCard(emptyNotebook(BOOK, CODE), {
  address: 'thm-thm-2.1',
  kind: 'theorem',
  blocks: [{ id: 'blk-1', type: 'guide-card', text: '原文' }],
}, NOW), 'thm-thm-2.1', { id: 'blk-2', type: 'walk', text: '第一版' }, NOW + 1)
same('a walk block is stored with its id and its place', answers.cards[0].blocks.map(block => [block.id, block.type]),
  [['blk-1', 'guide-card'], ['blk-2', 'walk']])
const rerun = replaceBlock(answers, 'thm-thm-2.1', 'blk-2', { type: 'walk', text: '第二版' }, NOW + 2)
same('replaceBlock swaps the content in place, keeping id and index',
  rerun.cards[0].blocks.map(block => [block.id, block.type, block.text]),
  [['blk-1', 'guide-card', '原文'], ['blk-2', 'walk', '第二版']])
same('replaceBlock stamps the new block and moves the update time',
  [rerun.cards[0].blocks[1].createdAt, rerun.updatedAt], [NOW + 2, NOW + 2])
same('replaceBlock refuses a block id the card does not carry',
  replaceBlock(answers, 'thm-thm-2.1', 'blk-9', { type: 'walk', text: 'x' }, NOW + 3) === answers, true)
same('replaceBlock refuses an unknown card',
  replaceBlock(answers, 'card-nope', 'blk-2', { type: 'walk', text: 'x' }, NOW + 3) === answers, true)
same('replaceBlock refuses a block type the store does not know',
  replaceBlock(answers, 'thm-thm-2.1', 'blk-2', { type: 'bogus', text: 'x' }, NOW + 3) === answers, true)
same('a check block is stored beside a walk block',
  addBlock(answers, 'thm-thm-2.1', { type: 'check', text: '判断：对' }, NOW + 4)
    .cards[0].blocks.map(block => block.type),
  ['guide-card', 'walk', 'check'])

/* --------------------------------------- the reader's quiz (2026-12-14, 片 E) -- */
// A `check` block's answers are additive: the reader's choices live on the
// block as `quiz`, survive a reload, and are wiped when the answer is
// regenerated (a new question must never show the old answers). A notebook
// written before the field reads exactly as it did.
const QUIZ_FENCE = '```pdfdesk-quiz\n{"questions":[{"type":"judge","stem":"…"}]}\n```'
const quizBase = addBlock(upsertCard(emptyNotebook(BOOK, CODE), {
  address: 'thm-thm-2.1',
  kind: 'theorem',
  blocks: [{ id: 'blk-1', type: 'guide-card', text: '原文' }],
}, NOW), 'thm-thm-2.1', { id: 'blk-2', type: 'check', text: QUIZ_FENCE }, NOW + 1)
const answeredQuiz = setQuizAnswer(quizBase, 'thm-thm-2.1', 'blk-2', [0, 2], NOW + 2)
same('setQuizAnswer writes the submitted answers on the check block',
  answeredQuiz.cards[0].blocks[1].quiz, { answers: [0, 2], submitted: true, at: NOW + 2 })
same('setQuizAnswer keeps the block id, place and text',
  [
    answeredQuiz.cards[0].blocks.length,
    answeredQuiz.cards[0].blocks[1].id,
    answeredQuiz.cards[0].blocks[1].type,
    answeredQuiz.cards[0].blocks[1].text,
  ],
  [2, 'blk-2', 'check', QUIZ_FENCE])
same('setQuizAnswer keeps the guide block untouched', answeredQuiz.cards[0].blocks[0], quizBase.cards[0].blocks[0])
same('setQuizAnswer moves the update time to the submission',
  answeredQuiz.updatedAt, NOW + 2)
same('setQuizAnswer is pure, the input keeps no quiz', 'quiz' in quizBase.cards[0].blocks[1], false)
same('setQuizAnswer takes a card id as its handle',
  setQuizAnswer(quizBase, 'card-thm-thm-2.1', 'blk-2', [1], NOW + 3).cards[0].blocks[1].quiz.answers, [1])
same('a re-answer replaces the stored entries',
  setQuizAnswer(answeredQuiz, 'thm-thm-2.1', 'blk-2', [3], NOW + 4).cards[0].blocks[1].quiz,
  { answers: [3], submitted: true, at: NOW + 4 })

same('setQuizAnswer refuses an unknown card', setQuizAnswer(quizBase, 'card-nope', 'blk-2', [0], NOW) === quizBase, true)
same('setQuizAnswer refuses an unknown address', setQuizAnswer(quizBase, 'thm-def-9.9', 'blk-2', [0], NOW) === quizBase, true)
same('setQuizAnswer refuses an unknown block', setQuizAnswer(quizBase, 'thm-thm-2.1', 'blk-9', [0], NOW) === quizBase, true)
same('setQuizAnswer refuses an unusable block id', setQuizAnswer(quizBase, 'thm-thm-2.1', 'evil', [0], NOW) === quizBase, true)
same('setQuizAnswer refuses a non-check block',
  setQuizAnswer(quizBase, 'thm-thm-2.1', 'blk-1', [0], NOW) === quizBase, true)
for (const [name, answers] of [
  ['a non-array', '2'],
  ['an empty list', []],
  ['too many choices', Array.from({ length: 21 }, () => 0)],
  ['an out-of-range choice', [0, 10]],
  ['a negative choice', [-1]],
  ['a fractional choice', [1.5]],
  ['a stringified choice', ['2']],
]) {
  same(`setQuizAnswer refuses ${name}`, setQuizAnswer(quizBase, 'thm-thm-2.1', 'blk-2', answers, NOW) === quizBase, true)
}

// The roundtrip is the only proof the answers survive a restart.
const quizLibrary = join(root, '答题库')
await writeNotebook(quizLibrary, BOOK, CODE, answeredQuiz)
const quizBack = await readNotebook(quizLibrary, BOOK, CODE)
same('a stored quiz survives a roundtrip', quizBack.cards[0].blocks[1].quiz,
  { answers: [0, 2], submitted: true, at: NOW + 2 })
same('a quiz roundtrip keeps format 1', quizBack.format, NOTEBOOK_FORMAT)

const quizDoc = {
  format: 1,
  version: 1,
  book: BOOK,
  code: CODE,
  updatedAt: 5,
  cards: [{
    address: 'thm-thm-2.1',
    kind: 'theorem',
    blocks: [
      { id: 'blk-1', type: 'check', text: '题一', quiz: { answers: [1, 0], submitted: true, at: 5 } },
      { id: 'blk-2', type: 'check', text: '题二', quiz: { answers: [10], submitted: true, at: 5 } },
      { id: 'blk-3', type: 'walk', text: '证明', quiz: { answers: [1], submitted: true, at: 5 } },
      { id: 'blk-4', type: 'check', text: '旧题' },
    ],
  }],
}
const quizClean = normalizeNotebook(quizDoc, BOOK, CODE)
same('normalize keeps a valid quiz on a check block',
  quizClean.cards[0].blocks[0].quiz, { answers: [1, 0], submitted: true, at: 5 })
same('normalize drops an out-of-range quiz and keeps the block',
  ['quiz' in quizClean.cards[0].blocks[1], quizClean.cards[0].blocks[1].text], [false, '题二'])
same('normalize drops a quiz on a non-check block',
  ['quiz' in quizClean.cards[0].blocks[2], quizClean.cards[0].blocks[2].text], [false, '证明'])
same('an older check block stays without a quiz', 'quiz' in quizClean.cards[0].blocks[3], false)
same('normalize is idempotent for a quiz block',
  normalizeNotebook(JSON.parse(JSON.stringify(quizClean)), BOOK, CODE), quizClean)

// A regenerated answer is a fresh question: the old answers must not prefill it.
const regeneratedCheck = replaceBlock(answeredQuiz, 'thm-thm-2.1', 'blk-2', {
  type: 'check', text: '```pdfdesk-quiz\n{"questions":[{"type":"choice"}]}\n```',
}, NOW + 5)
same('replaceBlock clears the old quiz when the answer is regenerated',
  ['quiz' in regeneratedCheck.cards[0].blocks[1], regeneratedCheck.cards[0].blocks[1].text],
  [false, '```pdfdesk-quiz\n{"questions":[{"type":"choice"}]}\n```'])
same('a merge by id through upsertCard clears the old quiz too',
  'quiz' in upsertCard(answeredQuiz, {
    address: 'thm-thm-2.1',
    blocks: [{ id: 'blk-2', type: 'check', text: '新题' }],
  }, NOW + 6).cards[0].blocks[1],
  false)

/* ----------------------------------------------------- prune and the views -- */
const base = duplicated
const hidden = hideCard(base, 'thm-def-1.1', NOW + 11_000)
same('hideCard marks the card, not the store', [hidden.cards[1].hidden, hidden.cards.length], [true, 2])
same('hideCard records the prune', hidden.prune.at(-1), { cardId: 'card-thm-def-1.1', at: NOW + 11_000, action: 'hide' })
same('hiding twice is a no-op', hideCard(hidden, 'card-thm-def-1.1', NOW + 12_000) === hidden, true)
same('the full view is the stored notebook', projectNotebook(hidden, { view: 'full' }) === hidden, true)
same('the polished view hides a hidden card', projectNotebook(hidden, { view: 'polished' }).cards.map(card => card.address),
  ['thm-thm-2.1'])

const deleted = deleteCard(hidden, 'thm-thm-2.1', NOW + 13_000)
same('deleteCard tombstones instead of removing', [deleted.cards.length, deleted.cards[0].deletedAt], [2, NOW + 13_000])
same('deleteCard records the prune', deleted.prune.at(-1), { cardId: 'card-thm-thm-2.1', at: NOW + 13_000, action: 'delete' })
same('the polished view drops a deleted card too', projectNotebook(deleted, { view: 'polished' }).cards, [])
same('the full view still shows a deleted card', projectNotebook(deleted, { view: 'full' }).cards.length, 2)

const restoredSecond = restoreCard(deleted, 'card-thm-def-1.1', NOW + 14_000)
same('restoreCard un-hides', restoredSecond.cards[1].hidden, false)
same('restoreCard records the prune', restoredSecond.prune.at(-1),
  { cardId: 'card-thm-def-1.1', at: NOW + 14_000, action: 'restore' })
same('restoring a second time is a no-op', restoreCard(restoredSecond, 'thm-def-1.1', NOW + 15_000) === restoredSecond, true)
const restoredFirst = restoreCard(restoredSecond, 'thm-thm-2.1', NOW + 16_000)
same('restoreCard brings a deleted card back', [restoredFirst.cards[0].deletedAt, projectNotebook(restoredFirst, { view: 'polished' }).cards.length], [null, 2])
same('the prune history keeps every action', restoredFirst.prune.map(entry => entry.action),
  ['hide', 'delete', 'restore', 'restore'])
same('prune records always name a card id', restoredFirst.prune.every(entry => entry.cardId.startsWith('card-')), true)
same('the polished projection does not mutate the notebook',
  JSON.stringify(projectNotebook(restoredFirst, { view: 'polished' }).cards.map(card => card.hidden)), '[false,false]')
same('hiding an unknown card is a no-op', hideCard(base, 'card-nope', NOW) === base, true)
same('restoring an unknown card is a no-op', restoreCard(base, 'card-nope', NOW) === base, true)
same('deleting an unknown card is a no-op', deleteCard(base, 'card-nope', NOW) === base, true)
const beforePrune = JSON.stringify(base)
hideCard(base, 'thm-thm-2.1', NOW)
deleteCard(base, 'thm-thm-2.1', NOW)
addBlock(base, 'thm-thm-2.1', { type: 'qa', text: '不改原对象' }, NOW)
same('the prune/add helpers do not mutate their input', JSON.stringify(base), beforePrune)

/* ------------------------------------ 片 I: one example group, one write -- */
// An example's 条目 form one group and the group's title line prunes them all
// (2026-12-14). The group is chapter-wide — its first item's card holds the title
// line, the later items' blocks sit on their own cards — so the mutator resolves
// the list against every card and records one tombstone per hit, on the card that
// owns the block, in one write.
let groupBase = upsertCard(emptyNotebook(BOOK, CODE), {
  address: 'thm-ex-2.1',
  kind: 'example',
  title: '例 2.1',
  blocks: [
    { id: 'blk-1', type: 'guide-card', text: '一句话' },
    { id: 'blk-2', type: 'guide-gap', text: '卡点' },
  ],
}, NOW)
groupBase = upsertCard(groupBase, {
  address: 'thm-ex-2.2',
  kind: 'example',
  blocks: [
    { id: 'blk-3', type: 'qa', text: '第二条例子的答疑' },
    { id: 'blk-4', type: 'qa', text: '不在这一组里' },
  ],
}, NOW)
const groupBefore = JSON.stringify(groupBase)

const groupHidden = setBlocksHidden(groupBase, ['blk-1', 'blk-3'], true, NOW + 20_000)
same('setBlocksHidden hides a group that spans two cards',
  [[...hiddenBlockIds(groupHidden, 'thm-ex-2.1')], [...hiddenBlockIds(groupHidden, 'thm-ex-2.2')]],
  [['blk-1'], ['blk-3']])
same('setBlocksHidden records one prune per block, on the card that owns it',
  groupHidden.prune.map(entry => [entry.cardId, entry.blockId, entry.action]),
  [['card-thm-ex-2.1', 'blk-1', 'hide'], ['card-thm-ex-2.2', 'blk-3', 'hide']])
same('setBlocksHidden moves the update time once', groupHidden.updatedAt, NOW + 20_000)
same('setBlocksHidden stamps every record with that one time',
  groupHidden.prune.map(entry => entry.at), [NOW + 20_000, NOW + 20_000])
same('setBlocksHidden keeps every block and every card itself',
  [groupHidden.cards[0].hidden, groupHidden.cards[0].deletedAt,
    groupHidden.cards[0].blocks.map(block => block.id), groupHidden.cards[1].blocks.map(block => block.id)],
  [false, null, ['blk-1', 'blk-2'], ['blk-3', 'blk-4']])
same('setBlocksHidden leaves a block the group did not name alone',
  [hiddenBlockIds(groupHidden, 'thm-ex-2.1').has('blk-2'), hiddenBlockIds(groupHidden, 'thm-ex-2.2').has('blk-4')],
  [false, false])
ok('setBlocksHidden does not mutate its input', JSON.stringify(groupBase) === groupBefore)

const partlyHidden = hideBlock(groupBase, 'thm-ex-2.1', 'blk-1', NOW + 1)
const completedGroup = setBlocksHidden(partlyHidden, ['blk-1', 'blk-3'], true, NOW + 3)
same('setBlocksHidden writes only the blocks that are not hidden yet',
  [completedGroup.prune.map(entry => [entry.blockId, entry.action]), completedGroup.prune.length],
  [[['blk-1', 'hide'], ['blk-3', 'hide']], 2])
same('the resumed group is fully hidden on both cards',
  [[...hiddenBlockIds(completedGroup, 'thm-ex-2.1')], [...hiddenBlockIds(completedGroup, 'thm-ex-2.2')]],
  [['blk-1'], ['blk-3']])

const oneCardOnly = setBlocksHidden(groupBase, ['blk-3'], true, NOW + 10_000)
same('a list that only one card carries still writes that card',
  oneCardOnly.prune.map(entry => [entry.cardId, entry.blockId]),
  [['card-thm-ex-2.2', 'blk-3']])

const groupRestored = setBlocksHidden(groupHidden, ['blk-1', 'blk-3'], false, NOW + 30_000)
same('setBlocksHidden restores the whole group on both cards',
  [[...hiddenBlockIds(groupRestored, 'thm-ex-2.1')], [...hiddenBlockIds(groupRestored, 'thm-ex-2.2')]], [[], []])
same('setBlocksHidden records the way back per block',
  groupRestored.prune.slice(-2).map(entry => [entry.cardId, entry.blockId, entry.action]),
  [['card-thm-ex-2.1', 'blk-1', 'restore'], ['card-thm-ex-2.2', 'blk-3', 'restore']])
same('a restored group moves the update time again', groupRestored.updatedAt, NOW + 30_000)

same('a fully hidden group is the very same notebook',
  setBlocksHidden(groupHidden, ['blk-1', 'blk-3'], true, NOW + 40_000) === groupHidden, true)
same('a fully visible group is the very same notebook',
  setBlocksHidden(groupRestored, ['blk-3', 'blk-1'], false, NOW + 40_000) === groupRestored, true)
same('a duplicated id is one record',
  setBlocksHidden(groupBase, ['blk-1', 'blk-1'], true, NOW + 41_000).prune.length, 1)
same('an empty list is untouched',
  setBlocksHidden(groupBase, [], true, NOW) === groupBase, true)
same('a list no card carries is untouched',
  setBlocksHidden(groupBase, ['blk-99'], true, NOW) === groupBase, true)
same('a list of ids from another chapter is untouched',
  setBlocksHidden(groupBase, ['blk-97', 'block-98'], true, NOW) === groupBase, true)
same('a malformed id is skipped, the rest of the group still writes',
  setBlocksHidden(groupBase, ['blk-1', 'block-2', ''], true, NOW + 42_000).prune.map(entry => entry.blockId),
  ['blk-1'])
same('a non-array list is untouched',
  setBlocksHidden(groupBase, 'blk-1', true, NOW) === groupBase, true)
same('a non-boolean flag is untouched',
  setBlocksHidden(groupBase, ['blk-1'], 'hide', NOW) === groupBase, true)
same('a group over the 50-block ceiling is untouched',
  setBlocksHidden(groupBase,
    Array.from({ length: 51 }, (_, index) => `blk-${index + 1}`), true, NOW) === groupBase, true)

/* ------------------------------------------------------------- clearGuide -- */
let guided = emptyNotebook(BOOK, CODE)
guided = upsertCard(guided, {
  address: 'thm-thm-2.1',
  kind: 'theorem',
  title: '定理 2.1',
  page: 12,
  blocks: [
    { type: 'guide-card', text: '一句话：条件成立' },
    { type: 'guide-derivation', text: '推导三步' },
    { type: 'guide-gap', text: '为什么可以先交换' },
    { type: 'qa', text: '答疑：交换的理由' },
  ],
}, NOW)
guided = upsertCard(guided, {
  address: 'thm-def-1.1',
  kind: 'definition',
  blocks: [{ type: 'guide-card', text: '只有导读的卡' }],
}, NOW + 1_000)
guided = upsertCard(guided, {
  address: 'thm-ex-1.1',
  kind: 'example',
  blocks: [{ type: 'qa', text: '问' }, { type: 'exercise', text: '解' }],
}, NOW + 2_000)
const guidedBefore = JSON.stringify(guided)
const guideCleared = clearGuide(guided, NOW + 3_000)
same('clearGuide removes all three 导读 block types',
  guideCleared.cards[0].blocks.map(block => block.type), ['qa'])
same('clearGuide keeps a card that still has blocks',
  guideCleared.cards.map(card => card.address), ['thm-thm-2.1', 'thm-ex-1.1'])
same('clearGuide leaves the non-guide blocks of another card alone',
  guideCleared.cards[1].blocks.map(block => block.type), ['qa', 'exercise'])
same('clearGuide keeps the card fields it does not own',
  [guideCleared.cards[0].title, guideCleared.cards[0].page, guideCleared.cards[0].kind], ['定理 2.1', 12, 'theorem'])
same('clearGuide moves the update time', guideCleared.updatedAt, NOW + 3_000)
ok('clearGuide never leaves a tombstone on a kept card',
  guideCleared.cards.every(card => card.deletedAt === null && card.hidden === false))
ok('clearGuide does not mutate its input', JSON.stringify(guided) === guidedBefore)
ok('clearGuide is a no-op once the guide is gone', clearGuide(guideCleared, NOW + 4_000) === guideCleared)
same('clearGuide on an empty notebook returns it unchanged',
  clearGuide(empty, NOW + 4_000) === empty, true)

const guideOnlyTombstone = deleteCard(upsertCard(emptyNotebook(BOOK, CODE), {
  address: 'thm-g-1',
  kind: 'theorem',
  blocks: [{ type: 'guide-card', text: '读过的导读' }],
}, NOW), 'thm-g-1', NOW + 1_000)
same('clearGuide physically removes a tombstoned guide-only card',
  clearGuide(guideOnlyTombstone, NOW + 2_000).cards, [])
same('a physically removed guide card regenerates as a visible card',
  upsertCard(clearGuide(guideOnlyTombstone, NOW + 2_000), {
    address: 'thm-g-1',
    kind: 'theorem',
    blocks: [{ type: 'guide-card', text: '再生成的导读' }],
  }, NOW + 3_000).cards[0].deletedAt, null)
same('clearGuide drops a card that has no blocks at all (it renders nothing)',
  clearGuide(upsertCard(emptyNotebook(BOOK, CODE), { address: 'thm-empty-1', kind: 'theorem' }, NOW), NOW + 1_000).cards, [])

/* ------------------------------------------------------- organizeNotebook -- */
same('blockSignature ignores id, createdAt and source',
  blockSignature({ id: 'blk-1', type: 'qa', text: 'x', createdAt: 5, source: { sessionId: 's' } }),
  blockSignature({ id: 'blk-9', type: 'qa', text: 'x', createdAt: 6 }))
ok('blockSignature separates type, text and fields', new Set([
  blockSignature({ type: 'qa', text: 'x' }),
  blockSignature({ type: 'guide-card', text: 'x' }),
  blockSignature({ type: 'qa', text: 'y' }),
  blockSignature({ type: 'qa', text: 'x', fields: { answer: '1' } }),
]).size === 4)
same('blockSignature of garbage is empty', blockSignature(null), '')
ok('blockSignature separates two intents of the same answer', new Set([
  blockSignature({ type: 'qa', text: 'x' }),
  blockSignature({ type: 'qa', text: 'x', intent: 'why' }),
  blockSignature({ type: 'qa', text: 'x', intent: 'check' }),
]).size === 3)

/* -------------------------------------------------------- cardHasBlock -- */
// 「加载卡片」 posts a block the walk turn already wrote back; the store answers
// "the card already carries this content" by signature, not by id.
const dedupeCard = {
  id: 'card-thm-1.2',
  address: 'thm-1.2',
  kind: 'theorem',
  blocks: [
    {
      id: 'blk-7',
      type: 'guide-derivation',
      title: '推导',
      text: '取 A={1} 把关键步骤走一遍。',
      createdAt: 5,
      source: { sessionId: 'session-1' },
    },
    { id: 'blk-8', type: 'qa', title: '问', fields: { position: 'p.1', answer: '由定义' }, createdAt: 6 },
  ],
}
ok('cardHasBlock matches the same content whatever the id/title/createdAt/source are',
  cardHasBlock(dedupeCard, { type: 'guide-derivation', text: '取 A={1} 把关键步骤走一遍。' }) === true)
ok('cardHasBlock reads the named fields in storage order',
  cardHasBlock(dedupeCard, { type: 'qa', fields: { answer: '由定义', position: 'p.1' } }) === true)
ok('cardHasBlock separates a different text, type or field value',
  cardHasBlock(dedupeCard, { type: 'guide-derivation', text: '另一段推导' }) === false
  && cardHasBlock(dedupeCard, { type: 'guide-card', text: '取 A={1} 把关键步骤走一遍。' }) === false
  && cardHasBlock(dedupeCard, { type: 'qa', fields: { position: 'p.1', answer: '换一句' } }) === false)
ok('cardHasBlock drops the empty and unknown fields the store would drop',
  cardHasBlock(dedupeCard, { type: 'qa', fields: { answer: '由定义', position: 'p.1', bogus: 'x' } }) === true
  && cardHasBlock(dedupeCard, { type: 'qa', fields: { answer: '由定义', position: 'p.1', check: '  ' } }) === true)
ok('cardHasBlock treats a different intent as a different note',
  cardHasBlock({ blocks: [{ id: 'blk-1', type: 'qa', intent: 'why', text: '同一句' }] },
    { type: 'qa', intent: 'why', text: '同一句' }) === true
  && cardHasBlock({ blocks: [{ id: 'blk-1', type: 'qa', intent: 'why', text: '同一句' }] },
    { type: 'qa', intent: 'check', text: '同一句' }) === false)
ok('cardHasBlock drops an unknown intent tag like an unknown field',
  cardHasBlock({ blocks: [{ id: 'blk-1', type: 'qa', text: '同一句' }] },
    { type: 'qa', intent: 'because', text: '同一句' }) === true)
ok('cardHasBlock compares an exercise block by its link too',
  cardHasBlock({ blocks: [{ id: 'blk-1', type: 'exercise', text: '解', link: 'ex-1' }] },
    { type: 'exercise', text: '解', link: 'ex-1' }) === true
  && cardHasBlock({ blocks: [{ id: 'blk-1', type: 'exercise', text: '解', link: 'ex-1' }] },
    { type: 'exercise', text: '解', link: 'ex-2' }) === false)
ok('cardHasBlock of garbage is false',
  cardHasBlock(null, { type: 'qa', text: 'x' }) === false
  && cardHasBlock(dedupeCard, null) === false
  && cardHasBlock(dedupeCard, { type: 'not-a-type', text: 'x' }) === false
  && cardHasBlock(dedupeCard, { type: 'qa', fields: { answer: '由定义' } }) === false)

/* ----------------------------------------------------- the exercise link -- */
// N2b: an exercise block may name the artifact it opens. It is a bare stem —
// no path, no extension, at most 160 characters — and no other block type takes
// it, because no other type describes a product of the chapter.
{
  const linked = upsertCard(emptyNotebook(BOOK, CODE), {
    address: 'thm-exr-3.1',
    kind: 'exercise',
    blocks: [
      { type: 'exercise', text: '解出来的结果', link: '  习题 3.1 · 解答  ' },
      { type: 'qa', text: '答疑也带了 link', link: '不该留下' },
    ],
  }, NOW)
  same('an exercise block keeps its trimmed link', linked.cards[0].blocks[0].link, '习题 3.1 · 解答')
  same('the link is stored after the text, before the fields',
    Object.keys(linked.cards[0].blocks[0]), ['id', 'type', 'text', 'link', 'createdAt'])
  same('another block type ignores the link', linked.cards[0].blocks[1].link, undefined)
  const written = await writeNotebook(library, BOOK, 'c09', linked)
  same('the link survives a write and read',
    (await readNotebook(library, BOOK, 'c09')).cards[0].blocks[0].link, '习题 3.1 · 解答')
  same('a reloaded notebook is the one that was written',
    (await readNotebook(library, BOOK, 'c09')), written)

  const rejected = upsertCard(emptyNotebook(BOOK, CODE), {
    address: 'thm-exr-3.2',
    kind: 'exercise',
    blocks: [
      { type: 'exercise', text: '路径', link: '../越界' },
      { type: 'exercise', text: '扩展名', link: 'a/b.pdf' },
      { type: 'exercise', text: '太长', link: 'x'.repeat(161) },
      { type: 'exercise', text: '空', link: '   ' },
      { type: 'exercise', text: '正好 160', link: 'y'.repeat(160) },
    ],
  }, NOW)
  same('a path, an extension, an over-long or an empty stem is dropped',
    rejected.cards[0].blocks.map(block => block.link === undefined),
    [true, true, true, true, false])
  same('the longest accepted stem is 160 characters',
    rejected.cards[0].blocks[4].link.length, 160)
  same('the link takes part in the block signature',
    blockSignature({ type: 'exercise', text: 'x', link: 'a' })
      !== blockSignature({ type: 'exercise', text: 'x', link: 'b' }),
    true)
  same('a block with no link keeps the old signature shape',
    blockSignature({ type: 'exercise', text: 'x' }), blockSignature({ type: 'exercise', text: 'x', link: '' }))
}

let messy = emptyNotebook(BOOK, CODE)
messy = upsertCard(messy, {
  address: 'thm-thm-2.1',
  kind: 'theorem',
  title: '定理 2.1',
  blocks: [
    { type: 'qa', text: '先写的答疑' },
    { type: 'guide-gap', text: '卡点' },
    { type: 'guide-card', text: '一句话' },
    { type: 'exercise', text: '解' },
    { type: 'guide-derivation', text: '推导' },
    { type: 'qa', text: '后写的答疑' },
  ],
}, NOW)
messy = upsertCard(messy, {
  address: 'thm-def-1.1',
  kind: 'definition',
  blocks: [{ type: 'guide-card', text: '定义卡' }],
}, NOW + 1_000)
const messyBefore = JSON.stringify(messy)
const tidy = organizeNotebook(messy, NOW + 2_000)
same('organizeNotebook groups blocks 导读三件套 → 答疑 → 习题',
  tidy.cards[0].blocks.map(block => block.type),
  ['guide-card', 'guide-derivation', 'guide-gap', 'qa', 'qa', 'exercise'])
same('organizeNotebook keeps the original order inside one type',
  tidy.cards[0].blocks.filter(block => block.type === 'qa').map(block => block.text),
  ['先写的答疑', '后写的答疑'])
same('organizeNotebook keeps every block id with its block',
  tidy.cards[0].blocks.map(block => block.id),
  ['blk-3', 'blk-5', 'blk-2', 'blk-1', 'blk-6', 'blk-4'])
same('organizeNotebook changes no text',
  tidy.cards[0].blocks.map(block => block.text).sort(),
  ['一句话', '先写的答疑', '卡点', '后写的答疑', '推导', '解'].sort())
same('organizeNotebook keeps the card order and the untouched cards',
  [tidy.cards.map(card => card.address), tidy.cards[1]], [
    ['thm-thm-2.1', 'thm-def-1.1'], messy.cards[1],
  ])
same('organizeNotebook moves the update time', tidy.updatedAt, NOW + 2_000)
ok('organizeNotebook does not mutate its input', JSON.stringify(messy) === messyBefore)
ok('organizeNotebook is idempotent', organizeNotebook(tidy, NOW + 3_000) === tidy)
const alreadyTidy = upsertCard(emptyNotebook(BOOK, CODE), {
  address: 'thm-c-1',
  kind: 'theorem',
  blocks: [{ type: 'guide-card', text: '一' }, { type: 'qa', text: '二' }],
}, NOW)
same('an already tidy notebook is returned as the same object',
  organizeNotebook(alreadyTidy, NOW + 1_000) === alreadyTidy, true)

const duplicateCard = upsertCard(emptyNotebook(BOOK, CODE), {
  address: 'thm-x-1',
  kind: 'theorem',
  blocks: [
    { type: 'guide-card', text: '同一段', fields: { condition: '条件' } },
    { type: 'qa', text: '不同' },
    { type: 'guide-card', text: '同一段', fields: { condition: '条件' } },
  ],
}, NOW)
const deduped = organizeNotebook(duplicateCard, NOW + 1_000)
same('organizeNotebook drops a block whose value repeats',
  deduped.cards[0].blocks.map(block => block.type), ['guide-card', 'qa'])
same('organizeNotebook keeps the first copy of a duplicate', deduped.cards[0].blocks[0].id, 'blk-1')
const crossType = upsertCard(emptyNotebook(BOOK, CODE), {
  address: 'thm-y-1',
  kind: 'theorem',
  blocks: [{ type: 'guide-card', text: '同文' }, { type: 'qa', text: '同文' }],
}, NOW)
same('organizeNotebook only dedupes the same type',
  organizeNotebook(crossType, NOW + 1_000).cards[0].blocks.map(block => block.type), ['guide-card', 'qa'])
const otherFields = upsertCard(emptyNotebook(BOOK, CODE), {
  address: 'thm-z-1',
  kind: 'theorem',
  blocks: [
    { type: 'qa', text: '同文', fields: { answer: '一' } },
    { type: 'qa', text: '同文', fields: { answer: '二' } },
  ],
}, NOW)
same('organizeNotebook keeps blocks that differ in a named field',
  organizeNotebook(otherFields, NOW + 1_000).cards[0].blocks.length, 2)

/* ---------------------------------------------------------------- review -- */
same('review intervals are 1/3/7/30', [0, 1, 2, 3, 4, 99].map(nextReviewDays), [1, 3, 7, 30, 30, 30])
same('an unusable streak behaves as zero', [-1, Number.NaN, 'x'].map(nextReviewDays), [1, 1, 1])
const reviewBase = upsertCard(emptyNotebook(BOOK, CODE), { address: 'thm-thm-2.1', kind: 'theorem' }, NOW)
const r1 = advanceReview(reviewBase, 'thm-thm-2.1', NOW)
same('the first review schedules one day out', r1.cards[0].review,
  { dueAt: NOW + DAY, lastAt: NOW, intervalDays: 1, streak: 1 })
same('advancing a review is pure', reviewBase.cards[0].review.dueAt, null)
const r2 = advanceReview(r1, 'card-thm-thm-2.1', NOW + 1_000)
const r3 = advanceReview(r2, 'thm-thm-2.1', NOW + 2_000)
const r4 = advanceReview(r3, 'thm-thm-2.1', NOW + 3_000)
const r5 = advanceReview(r4, 'thm-thm-2.1', NOW + 4_000)
same('review intervals grow 1/3/7/30 and then stay 30',
  [r1, r2, r3, r4, r5].map(notebook => notebook.cards[0].review.intervalDays), [1, 3, 7, 30, 30])
same('each review closes the previous due date',
  r2.cards[0].review.dueAt, NOW + 1_000 + 3 * DAY)
same('each review increments the streak', r5.cards[0].review.streak, 5)
same('each review keeps the last review time', r3.cards[0].review.lastAt, NOW + 2_000)
same('advancing an unknown card is a no-op', advanceReview(reviewBase, 'card-nope', NOW) === reviewBase, true)

/* -------------------------------------------------------------- due cards -- */
let due = emptyNotebook(BOOK, CODE)
for (const address of ['thm-a', 'thm-b', 'thm-c', 'thm-d', 'thm-e', 'thm-f']) {
  due = upsertCard(due, { address, kind: 'theorem' }, NOW)
}
due = advanceReview(due, 'thm-a', NOW - 5 * DAY)
due = advanceReview(due, 'thm-b', NOW - 2 * DAY)
due = advanceReview(due, 'thm-c', NOW)
due = hideCard(advanceReview(due, 'thm-d', NOW - 2 * DAY), 'thm-d', NOW)
due = deleteCard(advanceReview(due, 'thm-e', NOW - 2 * DAY), 'thm-e', NOW)
same('dueCards lists only due, visible cards in due order',
  dueCards(due, NOW).map(card => card.address), ['thm-a', 'thm-b'])
same('a future card is not due yet', dueCards(due, NOW - 3 * DAY).map(card => card.address), ['thm-a'])
same('an unscheduled card never comes due', dueCards(due, NOW).some(card => card.address === 'thm-f'), false)
same('hidden and deleted cards stay out of the review queue',
  dueCards(due, NOW).every(card => !card.hidden && card.deletedAt === null), true)

/* ------------------------------------------------------------ removeBlock -- */
{
  const twoBlockCard = upsertCard(emptyNotebook(BOOK, CODE), {
    address: 'thm-rm-1',
    kind: 'theorem',
    title: '原卡',
    page: 3,
    blocks: [
      { id: 'blk-1', type: 'guide-card', fields: { name: '留下的一句话' } },
      { id: 'blk-2', type: 'qa', fields: { question: '问', answer: '要删的答疑' } },
    ],
  }, NOW)
  const oneBlockCard = upsertCard(twoBlockCard, {
    address: 'thm-rm-2',
    kind: 'definition',
    blocks: [{ id: 'blk-3', type: 'qa', fields: { question: '问2', answer: '只有这一块' } }],
  }, NOW)
  const beforeRemove = JSON.stringify(oneBlockCard)
  const removedOne = removeBlock(oneBlockCard, 'thm-rm-1', 'blk-2', NOW + 1000)
  same('removeBlock physically removes only the named block from its card',
    removedOne.cards[0].blocks.map(block => block.id), ['blk-1'])
  same('removeBlock keeps the other blocks content, the card title and page untouched',
    [removedOne.cards[0].blocks[0].fields.name, removedOne.cards[0].title, removedOne.cards[0].page],
    ['留下的一句话', '原卡', 3])
  same('removeBlock leaves every other card as it was', removedOne.cards[1], oneBlockCard.cards[1])
  ok('removeBlock moves updatedAt and records no hide prune',
    removedOne.updatedAt === NOW + 1000 && removedOne.prune.length === 0, removedOne)
  same('removeBlock never mutates its input', JSON.stringify(oneBlockCard), beforeRemove)
  const removedLast = removeBlock(oneBlockCard, 'thm-rm-2', 'blk-3', NOW + 2000)
  same('removing the last block physically removes the whole card',
    removedLast.cards.map(card => card.address), ['thm-rm-1'])
  same('removing the last block leaves no tombstone', removedLast.prune, [])
  ok('a missing block, missing card or malformed id returns the same notebook',
    removeBlock(oneBlockCard, 'thm-rm-1', 'blk-999') === oneBlockCard
    && removeBlock(oneBlockCard, 'thm-nope', 'blk-1') === oneBlockCard
    && removeBlock(oneBlockCard, 'thm-rm-1', 'not-a-block') === oneBlockCard
    && removeBlock(null, 'thm-rm-1', 'blk-1') === null)
  const hidden = hideBlock(oneBlockCard, 'thm-rm-1', 'blk-2', NOW + 300)
  const removedHidden = removeBlock(hidden, 'thm-rm-1', 'blk-2', NOW + 3000)
  same('removing a pruned block also drops its block-level prune history', removedHidden.prune, [])
  const tombstoned = deleteCard(oneBlockCard, 'thm-rm-2', NOW + 400)
  const removedTombstoned = removeBlock(tombstoned, 'thm-rm-2', 'blk-3', NOW + 4000)
  same('removing the last block of a tombstoned card drops the card and its prune history',
    [removedTombstoned.cards.map(card => card.address), removedTombstoned.prune], [['thm-rm-1'], []])
  const readded = upsertCard(removedLast, {
    address: 'thm-rm-2',
    kind: 'definition',
    blocks: [{ type: 'qa', fields: { question: '重新问', answer: '重新插入的答疑' } }],
  }, NOW + 5000)
  ok('the physically removed address can be created again without inheriting a tombstone',
    cardOf(readded, 'thm-rm-2') !== null && cardOf(readded, 'thm-rm-2').deletedAt === null
    && cardOf(readded, 'thm-rm-2').blocks.length === 1)
}

/* --------------------------------------------------------- persistence -- */
const secondLibrary = join(root, '库-2')
const persisted = await writeNotebook(secondLibrary, BOOK, CODE, restoredFirst)
const persistedBack = await readNotebook(secondLibrary, BOOK, CODE)
same('a pruned notebook survives a roundtrip', persistedBack, persisted)
same('the roundtrip keeps the prune history', persistedBack.prune.map(entry => entry.action),
  ['hide', 'delete', 'restore', 'restore'])
same('the roundtrip keeps block ids', persistedBack.cards[0].blocks.map(block => block.id), ['blk-1', 'blk-2', 'blk-4', 'blk-5'])
same('the roundtrip keeps the card handle', cardOf(persistedBack, 'thm-thm-2.1')?.id, 'card-thm-thm-2.1')
same('cardOf finds a card by address', cardOf(persistedBack, 'thm-def-1.1')?.blocks.length, 3)
same('cardOf misses an unknown address', cardOf(persistedBack, 'thm-nope'), null)

same('clearing removes the file', await clearNotebook(secondLibrary, BOOK, CODE), true)
same('clearing an absent file is a no-op', await clearNotebook(secondLibrary, BOOK, CODE), false)
same('clearing an unsafe chapter clears nothing', await clearNotebook(secondLibrary, '../坏', CODE), false)
same('a cleared notebook reads as empty', await readNotebook(secondLibrary, BOOK, CODE), emptyNotebook(BOOK, CODE))

/* --------------------------------------------------------------- registry -- */
const entry = STORES.find(store => store.id === 'notebook')
ok('the registry registers the notebook store', entry !== undefined)
same('the notebook store is library-scoped', entry?.scope, 'library')
same('the notebook entry points at notebook.js', entry?.module, './notebook.js')
same('the notebook entry states its constant format', entry?.format.startsWith(`format ${NOTEBOOK_FORMAT}:`), true)
ok('notebook is in the store id list', STORE_IDS.includes('notebook'))

await rm(root, { recursive: true, force: true })

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`NOTEBOOK FAILED (${failures})`)
  process.exit(1)
}
console.log('notebook ok')
