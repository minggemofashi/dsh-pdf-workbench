/**
 * Definition guide cards must carry the complete authoritative statement.
 *
 *   node test/definition-guide-completeness.test.mjs
 *
 * Fixture shape mirrors the c17 `def-s1-n1` case (a model-written guide-card
 * keeps the opening paragraph but drops two later "如果…" paragraphs), without
 * committing the user's book text or local paths. Host validation/toNotebook
 * repair new cards before they are written; the note projection repairs old
 * cards in a read-only copy. Legacy field-only cards and non-definition cards
 * keep their old behavior.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/definition-guide-completeness
 */
import {
  buildNoteIndex, repairDefinitionGuideBlock, repairDefinitionGuideCard,
  toNotebookCards, validateNoteCards,
} from '../src/host/note-cards.js'
import { validateReloadReply } from '../src/host/note-card-reload.js'
import { projectNoteDocument, projectNoteMarkdown } from '../src/host/note-projection.js'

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

const LEAD = '设 $X$ 是集合，如果对每个 $x\\in X$ 都有 $x\\in X$，则称 $X$ 为自含集合.'
const IF_ONE = '如果 $X$ 中每个元素都满足 $x=x$，就称 $X$ 为自反集合.'
const IF_TWO = '如果 $X$ 中至少有一个元素，就称 $X$ 为非空集合.'
const STATEMENT = [LEAD, IF_ONE, IF_TWO].join('\n')
const PARTIAL = '设 $X$ 是集合，如果对每个 $x\\in X$ 都有 $x\\in X$，则称 $X$ 为**自含集合**。'
const FULL_FORMATTED = [
  '设 $X$ 是集合，如果对每个 $x\\in X$ 都有 $x\\in X$，则称 $X$ 为 **自含集合**。',
  '',
  '如果 $X$ 中每个元素都满足 $x=x$，就称 $X$ 为自反集合。',
  IF_TWO,
].join('\n')

const SOURCE = {
  format: 1,
  version: 1,
  book: '测试书',
  code: 'c01',
  sections: [{ id: 's-1', number: '1', title: '集合', page: 1, order: 0 }],
  theorems: [
    {
      id: 'def-s1-n1', kind: 'def', number: '1', title: '自含集合',
      page: 1, pageEnd: 1, statement: STATEMENT, proofId: '',
    },
    {
      id: 'thm-thm-s1-1', kind: 'thm', number: '1', title: '一条性质',
      page: 1, pageEnd: 1, statement: '若 $A$ 则 $B$。', proofId: '',
    },
  ],
  proofs: [],
  figures: [],
  tables: [],
}
const INDEX = buildNoteIndex(SOURCE)

function guideCard(text, extra = {}) {
  return { type: 'guide-card', fields: { name: '自含集合' }, text, ...extra }
}

/* ----------------------------------------------------------- write path -- */

const partial = guideCard(PARTIAL)
const verdict = validateNoteCards([{ address: 'def-s1-n1', blocks: [partial] }], SOURCE)
ok('a definition card with only its opening paragraph still passes the card contract',
  verdict.ok === true && verdict.cards.length === 1, verdict)
same('the validator completes the missing definition body from source.statement',
  verdict.cards[0]?.blocks[0]?.text, STATEMENT)
same('the same validator result keeps the model-chosen name',
  verdict.cards[0]?.blocks[0]?.fields, { name: '自含集合' })
ok('the validator repairs a copy and leaves the input block untouched',
  partial.text === PARTIAL && verdict.cards[0]?.blocks[0] !== partial)

const formatted = guideCard(FULL_FORMATTED)
const formattedVerdict = validateNoteCards([{ address: 'def-s1-n1', blocks: [formatted] }], SOURCE)
same('a complete quote keeps its bold terms, blank line and punctuation',
  formattedVerdict.cards[0]?.blocks[0]?.text, FULL_FORMATTED)

const theoremText = '若 **$A$**，则 $B$。'
const theoremVerdict = validateNoteCards([{
  address: 'thm-thm-s1-1', blocks: [guideCard(theoremText)],
}], SOURCE)
same('the same rule does not rewrite a non-definition theorem guide',
  theoremVerdict.cards[0]?.blocks[0]?.text, theoremText)

const legacy = { type: 'guide-card', fields: { name: '旧定义', condition: '旧条件', conclusion: '旧结论' } }
same('legacy field-only definition cards are not turned into quoted cards',
  repairDefinitionGuideBlock(legacy, INDEX.byAddress.get('def-s1-n1')), legacy)

const direct = toNotebookCards([{ address: 'def-s1-n1', blocks: [guideCard(PARTIAL)] }], SOURCE)
same('toNotebookCards also completes a new definition body before the notebook write',
  direct[0]?.blocks[0]?.text, STATEMENT)

const reply = validateReloadReply({
  address: 'def-s1-n1',
  blocks: [{ type: 'guide-card', fields: { name: '自含集合' }, text: PARTIAL }],
}, 'def-s1-n1', SOURCE)
ok('a definition reload reply is repaired too, instead of persisting a second half card',
  reply.ok === true && reply.blocks[0]?.text === STATEMENT, reply)

const noStatementSource = {
  ...SOURCE,
  theorems: SOURCE.theorems.map(row => row.id === 'def-s1-n1' ? { ...row, statement: '' } : row),
}
const noStatementVerdict = validateNoteCards([{
  address: 'def-s1-n1', blocks: [guideCard(PARTIAL)],
}], noStatementSource)
same('a definition without an authoritative statement is left unchanged',
  noStatementVerdict.cards[0]?.blocks[0]?.text, PARTIAL)

/* ----------------------------------------------------------- read path --- */

function makeCard(text) {
  return {
    id: 'card-def-s1-n1',
    address: 'def-s1-n1',
    kind: 'definition',
    title: '定义 1 自含集合',
    page: 1,
    blocks: [{
      id: 'blk-88', type: 'guide-card', fields: { name: '自含集合' },
      text, createdAt: 1,
    }],
    hidden: false,
    deletedAt: null,
  }
}

function makeNotebook(text) {
  return {
    format: 1,
    version: 1,
    book: '测试书',
    code: 'c01',
    updatedAt: 1,
    cards: [makeCard(text)],
    prune: [],
  }
}

const stored = makeNotebook(PARTIAL)
const storedBefore = JSON.stringify(stored)
const projected = projectNoteDocument(stored, SOURCE, { view: 'full', skeleton: true })
ok('projecting an old half definition card shows both missing 如果 paragraphs',
  projected.markdown.includes('如果 $X$ 中每个元素都满足 $x=x$，就称 $X$ 为自反集合.')
  && projected.markdown.includes('如果 $X$ 中至少有一个元素，就称 $X$ 为非空集合.'),
  projected.markdown)
ok('a short repaired definition stays one compact paragraph instead of one paragraph per source line',
  projected.markdown.includes(`> ${LEAD}\n> ${IF_ONE}\n> ${IF_TWO}`)
  && !projected.markdown.includes(`> ${LEAD}\n>\n> ${IF_ONE}`),
  projected.markdown)
const LONG_PREFIX = `设对象满足${'这是一段用于验证定义分段的长句，'.repeat(12)}`
const MATH_SOURCE = {
  ...SOURCE,
  theorems: [{
    id: 'def-s1-n1', kind: 'def', number: '1', title: '带公式的定义', page: 1, pageEnd: 1,
    statement: `${LONG_PREFIX}\n\\[\na = b.\n\\]\n就称它为好对象。\n另一段从新句开始。`,
    proofId: '',
  }],
}
const mathProjection = projectNoteMarkdown(makeNotebook(PARTIAL), MATH_SOURCE, { view: 'full' })
ok('a long definition split around display math keeps the formula in its sentence and breaks only after it is full',
  mathProjection.includes(`> ${LONG_PREFIX}\n> \\[\n> a = b.\n> \\]\n> 就称它为好对象。\n>\n> 另一段从新句开始。`),
  mathProjection)
same('projection does not mutate or write back the stored notebook',
  JSON.stringify(stored), storedBefore)
same('projection leaves the stored block text partial until a server write path repairs it',
  stored.cards[0].blocks[0].text, PARTIAL)

const fullStored = makeNotebook(FULL_FORMATTED)
const fullProjection = projectNoteMarkdown(fullStored, SOURCE, { view: 'full' })
ok('projection keeps a complete card\'s own emphasis instead of replacing it with raw source',
  fullProjection.includes('**自含集合**')
  && fullProjection.includes('如果 $X$ 中每个元素都满足 $x=x$，就称 $X$ 为自反集合。'),
  fullProjection)

const entry = INDEX.byAddress.get('def-s1-n1')
const sameCard = makeCard(FULL_FORMATTED)
ok('the card helper returns the same object when no repair is needed',
  repairDefinitionGuideCard(sameCard, entry) === sameCard)
const repairedCard = repairDefinitionGuideCard(makeCard(PARTIAL), entry)
ok('the card helper repairs with a new card and a new block, never mutating the input',
  repairedCard !== stored.cards[0]
  && repairedCard.blocks !== stored.cards[0].blocks
  && repairedCard.blocks[0] !== stored.cards[0].blocks[0]
  && repairedCard.blocks[0].id === 'blk-88'
  && repairedCard.blocks[0].text === STATEMENT)

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`DEFINITION-GUIDE-COMPLETENESS FAILED (${failures})`)
  process.exit(1)
}
console.log('definition-guide-completeness ok')
