/**
 * N2a: the note-card JSONL parser, validator and `upsertCard` bridge.
 *
 *   node test/note-cards.test.mjs
 *
 * The model's answer is JSONL: one card per line, address + blocks only. The
 * tests freeze the envelope rules (blank lines, a wrapped ```json fence, a
 * truncated tail that is reported instead of silently dropped), the address
 * contract against one chapter source, the five-block/field limits that mirror
 * N0, the §2.3 merge rules for repeated addresses, and the fact that every
 * Host-owned field (id/kind/title/page/createdAt/source) is recomputed rather
 * than trusted. Pure Node: no file, no model, no network.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/note-cards
 */
import { parseChapterSource, sourceIds } from '../src/host/chapter-source.js'
import {
  NOTE_BLOCK_LIMIT,
  NOTE_BLOCK_TYPES,
  NOTE_CARD_LIMIT,
  NOTE_FIELD_KEYS,
  NOTE_FIELD_LIMIT,
  NOTE_INTENTS,
  NOTE_TEXT_LIMIT,
  NOTE_TITLE_LIMIT,
  QA_FIELD_KEYS,
  buildNoteIndex,
  cardKindOf,
  noteCardStats,
  noteCardTitle,
  parseNoteJsonl,
  resolveAddress,
  toNotebookCards,
  validateNoteCards,
  validateNotePatch,
} from '../src/host/note-cards.js'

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

/** A defensive copy, for the no-mutation checks. */
function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

/** One valid block, so fixtures stay readable. */
function gap(text) {
  return { type: 'guide-gap', text }
}

/* ---------------------------------------------------------------- fixture -- */

function makeSource() {
  return {
    format: 1,
    version: 1,
    book: '数学分析',
    code: 'c01',
    provider: 'text',
    sections: [
      { id: 's-1', number: '1', title: '集合', page: 1, order: 0 },
      { id: 's-2', number: '2', title: '极限', page: 5, order: 1 },
    ],
    theorems: [
      {
        id: 'thm-thm-2.1', kind: 'thm', number: '2.1', title: '基本定理',
        page: 5, pageEnd: 5, statement: '若 A 则 B。', proofId: 'proof-thm-thm-2.1',
      },
      { id: 'thm-def-2.2', kind: 'def', number: '2.2', title: '', page: 6, pageEnd: 6, statement: '', proofId: '' },
      { id: 'thm-ex-1.1', kind: 'ex', number: '1.1', title: '例子', page: 2, pageEnd: 2, statement: '', proofId: '' },
      { id: 'thm-exr-3.1', kind: 'exr', number: '3.1', title: '习题一', page: 8, pageEnd: 8, statement: '', proofId: '' },
    ],
    proofs: [
      {
        id: 'proof-thm-thm-2.1',
        theoremId: 'thm-thm-2.1',
        steps: [{ n: 1, page: 5, text: '第一步' }, { n: 2, page: 6, text: '第二步' }],
      },
      { id: 'proof-p9-1', theoremId: '', steps: [{ n: 1, page: 9, text: '独立证明' }] },
    ],
    figures: [{ id: 'fig-p2-1', number: '1', title: '示意图', page: 2 }],
    tables: [{ id: 'tbl-p6-1', number: '1', title: '数据', page: 6 }],
  }
}

const SOURCE = makeSource()
const NOW = 1_768_000_000_000

const VALID = [
  {
    address: 'thm-thm-2.1',
    line: 1,
    blocks: [{
      type: 'guide-card',
      fields: { condition: 'A 成立', conclusion: 'B 成立', bogus: 'drop', trigger: '   ' },
    }],
  },
  { address: 'step-thm-thm-2.1-1', line: 2, blocks: [gap('缺口')] },
]

/* --------------------------------------------------------------- constants -- */

// 2026-12-14 (片 B): `walk` / `check` are the two answers the note page's
// buttons generate; they join the list at the end and change no old type.
// 2026-12-15: `figure` is the optional companion's portable illustration block;
// it is appended after the model-written types and is never produced by a prompt.
same('the block types are fixed', NOTE_BLOCK_TYPES,
  ['guide-card', 'guide-derivation', 'guide-gap', 'qa', 'exercise', 'walk', 'check', 'figure'])
same('the field keys add name, then the intent-card keys before the legacy ones', NOTE_FIELD_KEYS,
  ['name', 'condition', 'conclusion', 'trigger', 'example', 'lens', 'question', 'why', 'position', 'stuck', 'answer', 'check'])
same('a qa block reads the intent-card keys and keeps the legacy ones', QA_FIELD_KEYS,
  ['lens', 'question', 'why', 'position', 'stuck', 'answer', 'check'])
same('the nine intent tags are fixed', NOTE_INTENTS,
  ['why', 'what', 'origin', 'boundary', 'example', 'check', 'gap', 'overview', 'other'])
same('the card cap mirrors N0', NOTE_CARD_LIMIT, 2_000)
same('the block cap mirrors N0', NOTE_BLOCK_LIMIT, 200)
same('the text cap mirrors N0', NOTE_TEXT_LIMIT, 20_000)
same('the field cap mirrors N0', NOTE_FIELD_LIMIT, 8_000)
same('the title cap mirrors N0', NOTE_TITLE_LIMIT, 200)

/* -------------------------------------------------------------- address map -- */

same('s-* is a section guide card', cardKindOf('s-2.1'), 'guide')
same('an unnumbered section is a guide card', cardKindOf('s-p3-1'), 'guide')
same('thm-thm is a theorem card', cardKindOf('thm-thm-2.1'), 'theorem')
same('a lemma is a theorem card', cardKindOf('thm-lem-1'), 'theorem')
same('a corollary is a theorem card', cardKindOf('thm-cor-1'), 'theorem')
same('a proposition is a theorem card', cardKindOf('thm-prop-1'), 'theorem')
same('an axiom is a theorem card', cardKindOf('thm-ax-1'), 'theorem')
same('a definition is a definition card', cardKindOf('thm-def-1.2'), 'definition')
same('an example is an example card', cardKindOf('thm-ex-1.2'), 'example')
same('an exercise is an exercise card', cardKindOf('thm-exr-1.2'), 'exercise')
same('a proof is a theorem card', cardKindOf('proof-thm-thm-2.1'), 'theorem')
same('a step is a theorem card', cardKindOf('step-thm-thm-2.1-1'), 'theorem')
same('a figure is a guide card', cardKindOf('fig-p2-1'), 'guide')
same('a table is a guide card', cardKindOf('tbl-p6-1'), 'guide')
same('an unknown family has no card kind', cardKindOf('foo-1'), null)
same('an unknown theorem kind has no card kind', cardKindOf('thm-zz-1'), null)
same('a longer word is not the ex kind', cardKindOf('thm-exercise-1'), null)
same('an empty address has no card kind', cardKindOf(''), null)
same('a non-string address has no card kind', cardKindOf(null), null)

const index = buildNoteIndex(SOURCE)
const ids = sourceIds(SOURCE)
const expectedIds = new Set([
  ...ids.sections, ...ids.theorems, ...ids.proofs,
  ...ids.steps, ...ids.figures, ...ids.tables,
])
same('the index covers exactly sourceIds()',
  [...index.byAddress.keys()].sort(), [...expectedIds].sort())

/* ---------------------------------------------------------- address repair -- */

same('a canonical address resolves to itself',
  resolveAddress('thm-thm-2.1', expectedIds), 'thm-thm-2.1')
same('a proof missing the theorem-id thm- segment resolves',
  resolveAddress('proof-thm-2.1', expectedIds), 'proof-thm-thm-2.1')
same('a step missing the theorem-id thm- segment resolves',
  resolveAddress('step-thm-2.1-1', expectedIds), 'step-thm-thm-2.1-1')
same('a bare thm-number resolves to the theorem kind',
  resolveAddress('thm-2.1', expectedIds), 'thm-thm-2.1')
same('a lemma proof keeps its own kind when the thm- segment is restored',
  resolveAddress('proof-lem-2.3.4', new Set(['proof-thm-lem-2.3.4'])), 'proof-thm-lem-2.3.4')
same('a lemma step keeps its own kind when the thm- segment is restored',
  resolveAddress('step-lem-2.4.3-1', new Set(['step-thm-lem-2.4.3-1'])), 'step-thm-lem-2.4.3-1')
same('the three real OCR aliases resolve to their canonical ids',
  ['proof-thm-2.3.2', 'proof-lem-2.3.4', 'proof-lem-2.4.3']
    .map(address => resolveAddress(address, new Set([
      'proof-thm-thm-2.3.2', 'proof-thm-lem-2.3.4', 'proof-thm-lem-2.4.3',
    ]))),
  ['proof-thm-thm-2.3.2', 'proof-thm-lem-2.3.4', 'proof-thm-lem-2.4.3'])
same('two kinds at one number are not guessed',
  resolveAddress('thm-2.1', new Set(['thm-thm-2.1', 'thm-lem-2.1'])), null)
same('an unknown family is not repaired', resolveAddress('foo-2.1', expectedIds), null)
same('an unknown proof is not repaired', resolveAddress('proof-thm-9.9', expectedIds), null)
same('an empty address is not repaired', resolveAddress('  ', expectedIds), null)
same('a non-string address is not repaired', resolveAddress(null, expectedIds), null)
same('without source ids nothing resolves', resolveAddress('thm-2.1', null), null)
same('a Set and an array of ids agree',
  resolveAddress('proof-thm-2.1', [...expectedIds]), 'proof-thm-thm-2.1')
same('a theorem title uses its source kind, number and title',
  noteCardTitle(SOURCE, 'thm-thm-2.1'), '定理 2.1 基本定理')
same('a section title uses its source number and title',
  noteCardTitle(SOURCE, 's-2'), '§2 极限')
same('an unnumbered definition title drops the number', noteCardTitle(SOURCE, 'thm-def-2.2'), '定义 2.2')
same('an example uses the printed 例 label', noteCardTitle(SOURCE, 'thm-ex-1.1'), '例 1.1 例子')
same('an exercise uses the printed 习题 label', noteCardTitle(SOURCE, 'thm-exr-3.1'), '习题 3.1 习题一')
same('a proof title names its theorem',
  noteCardTitle(SOURCE, 'proof-thm-thm-2.1'), '证明（定理 2.1 基本定理）')
same('a step title names its theorem',
  noteCardTitle(SOURCE, 'step-thm-thm-2.1-2'), '步骤 2（定理 2.1 基本定理）')
same('an unattached proof has no theorem name', noteCardTitle(SOURCE, 'proof-p9-1'), '证明')
same('a figure title uses its number and title', noteCardTitle(SOURCE, 'fig-p2-1'), '图 1 示意图')
same('a table title uses its number and title', noteCardTitle(SOURCE, 'tbl-p6-1'), '表 1 数据')
same('an unknown address has no title', noteCardTitle(SOURCE, 'thm-thm-9.9'), '')
same('a missing source has no title', noteCardTitle(null, 's-1'), '')

const longSource = makeSource()
longSource.theorems.push({
  id: 'thm-thm-7.7', kind: 'thm', number: '7.7', title: '长'.repeat(300), page: 7, proofId: '',
})
same('a source title is capped at N0\'s 200', noteCardTitle(longSource, 'thm-thm-7.7').length, 200)

/* ------------------------------------------------------- real P4a contract -- */

const REAL_TEXT = String.raw`## 第 1 页

## 第二章 环

### §2.1 环的零因子和单位

例 1 整环是有单位元、无零因子的交换环.

命题 2.1.1 如果 R 是无零因子环，那么在 R 中两个消去律成立.

证明 设 R 没有零因子。

(i) 任取 a，则 a 不是零因子；

(ii) 于是消去律成立.

□

## 第 2 页

定义 2.1.2 环 R 的一个非空子集 I 叫作 R 的理想.
`
const realSource = parseChapterSource({ text: REAL_TEXT })
const realIds = sourceIds(realSource)
same('a parsed chapter exposes its theorem ids', realIds.theorems.includes('thm-thm-2.1.1'), true)
same('a parsed chapter exposes its step ids', realIds.steps.includes('step-thm-thm-2.1.1-1'), true)
same('every parsed id has a card kind',
  [...realIds.sections, ...realIds.theorems, ...realIds.proofs, ...realIds.steps]
    .every(id => cardKindOf(id) !== null),
  true)
same('a parsed theorem gets its source title', noteCardTitle(realSource, 'thm-thm-2.1.1'), '定理 2.1.1')
same('a parsed theorem address passes validation',
  validateNoteCards([{
    address: 'thm-thm-2.1.1',
    blocks: [{ type: 'guide-card', fields: { condition: 'R 无零因子', conclusion: '消去律成立' } }],
  }], realSource).ok,
  true)

const realIdSet = new Set([
  ...realIds.sections, ...realIds.theorems, ...realIds.proofs,
  ...realIds.steps, ...realIds.figures, ...realIds.tables,
])
same('the real OCR proof alias proof-thm-2.1.1 resolves',
  resolveAddress('proof-thm-2.1.1', realIdSet), 'proof-thm-thm-2.1.1')
same('the real OCR step alias step-thm-2.1.1-1 resolves',
  resolveAddress('step-thm-2.1.1-1', realIdSet), 'step-thm-thm-2.1.1-1')

/* -------------------------------------------------------------- parse JSONL -- */

const twoLines = [
  '{"address":"thm-thm-2.1","blocks":[{"type":"guide-card","fields":{"condition":"A","conclusion":"B"}},{"type":"guide-derivation","text":"推导"}]}',
  '{"address":"step-thm-thm-2.1-1","blocks":[{"type":"guide-gap","text":"缺口"}]}',
].join('\n')

const parsed = parseNoteJsonl(twoLines)
same('two lines parse into two cards', parsed.cards.length, 2)
same('two lines produce no errors', parsed.errors, [])
same('a complete tail is not truncated', parsed.truncated, false)
same('the first card keeps its line number', parsed.cards[0].line, 1)
same('the second card keeps its line number', parsed.cards[1].line, 2)
same('a card carries two blocks', parsed.cards[0].blocks.length, 2)
same('blank input has no cards', parseNoteJsonl('').cards, [])
same('undefined input has no cards', parseNoteJsonl(undefined).cards, [])
same('blank input is not truncated', parseNoteJsonl('').truncated, false)

const fenced = '```json\n' + twoLines + '\n```'
const fencedParse = parseNoteJsonl(fenced)
same('a wrapped ```json fence is stripped', fencedParse.cards.length, 2)
same('the fence itself is not an error', fencedParse.errors, [])
same('fence-only input has no cards', parseNoteJsonl('```\n```').cards, [])

const spaced = '\n\n' + twoLines.replaceAll('\n', '\n\n') + '\n\n'
same('blank lines between cards are tolerated', parseNoteJsonl(spaced).cards.length, 2)
same('a CRLF file parses', parseNoteJsonl(twoLines.replaceAll('\n', '\r\n')).cards.length, 2)
same('a leading BOM is stripped', parseNoteJsonl('\uFEFF' + twoLines).cards.length, 2)
same('a trailing newline is not a truncation', parseNoteJsonl(twoLines + '\n').truncated, false)

const half = parseNoteJsonl(twoLines + '\n{"address":"s-1","blocks":[{"type":"guide-')
same('a half last line is marked truncated', half.truncated, true)
same('a half last line keeps the complete cards', half.cards.length, 2)
same('the half line appears in lines, not silently dropped', half.lines.length, 3)
same('the half line record says truncated', half.lines[2].truncated, true)
same('the half line error carries its line number', half.errors[0].line, 3)
same('the half line error code is truncated', half.errors[0].code, 'truncated')

const invalidMiddle = parseNoteJsonl(`${twoLines}\nnot json\n{"address":"s-1","blocks":[]}`)
same('invalid JSON is an error with its line', invalidMiddle.errors[0].line, 3)
same('invalid JSON is not called truncated', invalidMiddle.errors[0].code, 'invalid-json')
same('an invalid middle line does not truncate the result', invalidMiddle.truncated, false)

// A model that closes a block twice still wrote the card it meant (N2 log
// 2026-12-11, 165/165 unusable lines): one surplus closer is dropped, and a
// line that is really cut keeps the truncated verdict above.
const surplusCloser = '{"address":"s-1","blocks":[{"type":"guide-gap","text":"缺口"}}]}'
const surplusParse = parseNoteJsonl(surplusCloser)
same('one surplus closing brace is repaired', surplusParse.cards.length, 1)
same('a repaired line is not an error', surplusParse.errors, [])
same('a repaired line is not truncated', surplusParse.truncated, false)
same('a repaired line keeps its address', surplusParse.cards[0].address, 's-1')
same('a repaired line keeps its block text', surplusParse.cards[0].blocks[0].text, '缺口')
same('a repaired line says so', surplusParse.lines[0].repaired, true)
same('a well-formed line is not marked repaired', parsed.lines[0].repaired, undefined)
const extraBracket = parseNoteJsonl('{"address":"s-1","blocks":[]}]')
same('a surplus closing bracket is repaired too', extraBracket.errors, [])
same('the repaired bracket line keeps one card', extraBracket.cards.length, 1)
const cutWithSurplus = parseNoteJsonl(`${twoLines}\n{"address":"s-2","blocks":[{"type":"guide-gap","text":"半`)
same('a cut tail is still truncated, not repaired', cutWithSurplus.truncated, true)
same('a cut tail keeps an error', cutWithSurplus.errors.length, 1)

const notObject = parseNoteJsonl('{"address":"s-1","blocks":[]}\n[1,2,3]')
same('a JSON array is not a card envelope', notObject.errors[0].code, 'not-object')

// 2026-12-13 (袁荣 c05 run): the model used ASCII double quotes as Chinese
// quotation marks inside string values — `解只是"消失"而非趋于无穷` — so three of
// 123 lines were invalid JSON and the whole batch (120 good cards) was rejected.
const proseQuotes = '{"address":"thm-thm-2.1.1","blocks":[{"type":"guide-card","name":"消去律",'
  + '"fields":{"condition":"环 R 无零因子","conclusion":"在 $x=\\\\pm a$ 处解只是"消失"而非趋于无穷."}}]}'
const proseParse = parseNoteJsonl(proseQuotes)
same('prose quotation marks inside a string are repaired, not rejected',
  proseParse.cards.length, 1)
same('a quote-repaired line is not an error', proseParse.errors, [])
same('a quote-repaired line says so', proseParse.lines[0].repaired, true)
ok('a quote-repaired line keeps the quoted words',
  proseParse.cards[0].blocks[0].fields.conclusion.includes('解只是"消失"而非趋于无穷'),
  proseParse.cards[0].blocks[0].fields)
const twoProseLines = parseNoteJsonl(`${twoLines}\n${proseQuotes}`)
same('one repaired line does not cost the batch', twoProseLines.cards.length, 3)
same('a line with nothing to repair still fails as before',
  parseNoteJsonl('{"address":"s-1","blocks":[{"type":"guide-gap","text":"半截').errors.length, 1)

// The same run's second failure: fields named the way the prompt speaks Chinese
// (`设置`/`解法`/`结论`) instead of the contract's keys. Unknown keys are dropped,
// and dropping the last one used to leave an empty block — which rejects the
// whole batch. The readable values become the block's body instead.
const chineseParse = parseNoteJsonl('{"address":"thm-thm-2.1.1","blocks":[{"type":"guide-card","name":"估计",'
  + '"fields":{"设置":"初值问题 y=x+y^2","解法":"M=2","结论":"h=1/2"}}]}')
const chineseVerdict = validateNoteCards(chineseParse.cards, realSource)
const chineseBlock = chineseVerdict.cards[0]?.blocks[0]
same('unknown field names do not empty the block', chineseVerdict.ok, true)
ok('the dropped values become the block body',
  (chineseBlock.text ?? '').includes('**设置**：初值问题 y=x+y^2')
  && chineseBlock.text.includes('**解法**：M=2')
  && chineseBlock.text.includes('**结论**：h=1/2'), chineseBlock.text)
same('a block with no content at all is still empty',
  validateNoteCards(parseNoteJsonl('{"address":"thm-thm-2.1.1","blocks":[{"type":"guide-gap"}]}').cards, realSource)
    .errors[0].code, 'empty-block')
same('a JSON array on the last line is not truncated', notObject.truncated, false)
same('a line without an address is rejected', parseNoteJsonl('{"blocks":[]}').errors[0].code, 'bad-address')
same('an empty address is rejected', parseNoteJsonl('{"address":"","blocks":[]}').errors[0].code, 'bad-address')
same('a line without blocks is rejected', parseNoteJsonl('{"address":"s-1"}').errors[0].code, 'bad-blocks')
same('blocks must be an array', parseNoteJsonl('{"address":"s-1","blocks":{}}').errors[0].code, 'bad-blocks')
same('every block must be an object', parseNoteJsonl('{"address":"s-1","blocks":[1]}').errors[0].code, 'bad-block')

const forgedLine = parseNoteJsonl(
  '{"address":"s-1","id":"card-evil","kind":"qa","title":"evil","page":99,"createdAt":1,"source":{"sessionId":"x"},"blocks":[{"type":"guide-gap","text":"a"}]}',
)
same('the envelope drops AI card-level keys', Object.keys(forgedLine.cards[0]).sort(), ['address', 'blocks', 'line'])
same('the envelope drops AI kind', 'kind' in forgedLine.cards[0], false)

/* ---------------------------------------------------------------- validate -- */

const verdict = validateNoteCards(VALID, SOURCE)
same('two valid cards pass', verdict.ok, true)
same('the valid batch has no errors', verdict.errors, [])
same('the valid batch keeps both addresses', verdict.cards.map(card => card.address),
  ['thm-thm-2.1', 'step-thm-thm-2.1-1'])
same('unknown block fields are dropped', Object.keys(verdict.cards[0].blocks[0].fields),
  ['condition', 'conclusion'])
same('whitespace-only field values are dropped', 'trigger' in verdict.cards[0].blocks[0].fields, false)
same('a validated card keeps only address, blocks and line',
  Object.keys(verdict.cards[0]).sort(), ['address', 'blocks', 'line'])
same('a validated block keeps only type and fields',
  Object.keys(verdict.cards[0].blocks[0]).sort(), ['fields', 'type'])

const forged = validateNoteCards([{
  id: 'card-evil',
  address: 's-1',
  kind: 'qa',
  title: 'evil',
  page: 99,
  createdAt: 1,
  source: { sessionId: 'evil' },
  line: 4,
  blocks: [{ id: 'blk-99', title: 'evil', type: 'guide-gap', text: 'a', source: { sessionId: 'evil' }, createdAt: 1 }],
}], SOURCE)
same('AI card id is not trusted', forged.cards[0].id, undefined)
same('AI card kind is not trusted', forged.cards[0].kind, undefined)
same('AI card title/page are not trusted',
  [forged.cards[0].title, forged.cards[0].page], [undefined, undefined])
same('AI block fields are not trusted',
  Object.keys(forged.cards[0].blocks[0]).sort(), ['text', 'type'])

const unknownAddress = validateNoteCards([{ address: 'thm-thm-9.9', line: 7, blocks: [gap('x')] }], SOURCE)
same('an unknown address fails the batch', unknownAddress.ok, false)
same('an unknown address returns no cards', unknownAddress.cards, [])
same('an unknown address error carries the line', unknownAddress.errors[0].line, 7)
same('an unknown address error names the address problem', unknownAddress.errors[0].code, 'unknown-address')

const crossChapter = validateNoteCards([{ address: 'thm-thm-3.1', line: 8, blocks: [gap('x')] }], SOURCE)
same('a cross-chapter address also fails the batch', crossChapter.ok, false)
same('a cross-chapter error carries the line', crossChapter.errors[0].line, 8)

/* --------------------------------------------------- tolerant validation -- */

const tolerantVerdict = validateNoteCards([
  { address: 'thm-2.1', line: 1, blocks: [gap('定理别名')] },
  { address: 'proof-thm-2.1', line: 2, blocks: [gap('证明别名')] },
  { address: 'thm-thm-9.9', line: 3, blocks: [gap('跨章')] },
], SOURCE, { tolerateUnknown: true })
same('tolerant validation keeps the batch when one card is unknown', tolerantVerdict.ok, true)
same('tolerant validation resolves both aliases',
  tolerantVerdict.cards.map(card => card.address), ['thm-thm-2.1', 'proof-thm-thm-2.1'])
same('tolerant validation reports the skipped card with its line',
  tolerantVerdict.warnings, [{ line: 3, address: 'thm-thm-9.9', code: 'unknown-address' }])
same('tolerant validation has no batch error', tolerantVerdict.errors, [])

const tolerantAllUnknown = validateNoteCards([
  { address: 's-9.9', line: 4, blocks: [gap('a')] },
  { address: 'proof-thm-9.8', line: 5, blocks: [gap('b')] },
], SOURCE, { tolerateUnknown: true })
same('a batch where every address is unknown still fails', tolerantAllUnknown.ok, false)
same('the all-unknown failure writes no cards', tolerantAllUnknown.cards, [])
same('the all-unknown failure lists each line',
  tolerantAllUnknown.errors.map(error => [error.line, error.code]),
  [[4, 'unknown-address'], [5, 'unknown-address']])
same('the all-unknown failure keeps the warnings', tolerantAllUnknown.warnings.length, 2)

const tolerantBadBlock = validateNoteCards([
  { address: 's-1', line: 1, blocks: [gap('ok')] },
  { address: 's-2', line: 2, blocks: [{ type: 'essay', text: 'x' }] },
], SOURCE, { tolerateUnknown: true })
same('a non-address error still fails a tolerant batch', tolerantBadBlock.ok, false)
same('the non-address error keeps its code', tolerantBadBlock.errors[0].code, 'bad-block-type')

const strictAlias = validateNoteCards([
  { address: 'proof-thm-2.1', line: 2, blocks: [gap('别名')] },
], SOURCE)
same('without tolerateUnknown an alias is unknown (old semantics)', strictAlias.ok, false)
same('the strict alias error is unknown-address', strictAlias.errors[0].code, 'unknown-address')
same('a strict verdict adds no warnings field', 'warnings' in strictAlias, false)

const tolerantMerged = validateNoteCards([
  { address: 'thm-2.1', line: 1, blocks: [gap('a')] },
  { address: 'thm-thm-2.1', line: 2, blocks: [gap('b')] },
], SOURCE, { tolerateUnknown: true })
same('an alias merges into the canonical card it names', tolerantMerged.cards.length, 1)
same('the merged card keeps both blocks', tolerantMerged.cards[0].blocks.length, 2)
same('the merged card carries the canonical address', tolerantMerged.cards[0].address, 'thm-thm-2.1')

const tolerantAliasInput = toNotebookCards([{ address: 'proof-thm-2.1', blocks: [gap('x')] }], SOURCE)
same('toNotebookCards still accepts only canonical addresses', tolerantAliasInput.length, 0)

const qaVerdict = validateNoteCards([{
  address: 's-1', line: 2, blocks: [{ type: 'qa', fields: { position: 'p', stuck: 's', answer: 'a', check: 'c' } }],
}], SOURCE)
same('a qa block is rejected in N2', qaVerdict.ok, false)
same('a qa block has the qa-not-allowed code', qaVerdict.errors[0].code, 'qa-not-allowed')

/* --------------------------------------------- the intent card (N3 patch) -- */
// 2026-12-13: a qa card is the intent card — one tag plus five fields. The tag
// is additive and optional and an unknown one is dropped (never a reason to
// refuse the card); the legacy `position` / `stuck` keys are still accepted, so
// the answer-card fence and the absorb prompt keep landing until their own unit
// moves, and no stored block loses a field.
const intentPatch = validateNotePatch({
  address: 'thm-def-2.2',
  block: {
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
}, SOURCE)
same('a qa patch keeps its intent tag', intentPatch.blocks?.[0]?.intent, 'why')
same('a qa patch keeps the three intent-card fields and the legacy position', intentPatch.blocks?.[0]?.fields, {
  lens: '前置知识欠缺',
  question: '为什么这一步成立',
  why: '把同态想成了群的',
  position: 'p.1',
  answer: '由定义',
  check: '拿 Z/2 试一遍',
})
const badIntentPatch = validateNotePatch({
  address: 'thm-def-2.2',
  block: { type: 'qa', intent: 'because', fields: { answer: '一句话' } },
}, SOURCE)
same('an unknown intent is dropped, not refused', badIntentPatch.ok && badIntentPatch.blocks[0], {
  type: 'qa', fields: { answer: '一句话' },
})
const legacyPatch = validateNotePatch({
  address: 'thm-def-2.2',
  block: { type: 'qa', fields: { stuck: '卡在定义', answer: '一句话' } },
}, SOURCE)
same('a legacy qa patch still keeps where the reader is stuck',
  legacyPatch.blocks?.[0]?.fields, { stuck: '卡在定义', answer: '一句话' })

same('an unknown block type is rejected',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'essay', text: 'x' }] }], SOURCE).errors[0].code,
  'bad-block-type')
same('a non-string text is rejected',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'guide-gap', text: 42 }] }], SOURCE).errors[0].code,
  'bad-text')
same('a non-object fields value is rejected',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'guide-card', fields: [] }] }], SOURCE).errors[0].code,
  'bad-fields')
same('a non-string field value is rejected',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'guide-card', fields: { condition: 42 } }] }], SOURCE).errors[0].code,
  'bad-field')
same('an empty block is rejected',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'guide-gap' }] }], SOURCE).errors[0].code,
  'empty-block')

// A block whose named fields sit at its top level is the same card (N2 log
// 2026-12-11, 57 blocks read as empty and rejected the batch): read them as
// `fields`, letting an explicit `fields` entry win over a duplicate.
const topLevelFields = validateNoteCards([{
  address: 's-1',
  blocks: [{ type: 'guide-card', condition: 'R 无零因子', conclusion: '消去律成立', trigger: '想约分时' }],
}], SOURCE)
same('top-level named fields pass validation', topLevelFields.ok, true)
same('top-level named fields land under fields',
  Object.keys(topLevelFields.cards[0].blocks[0]).sort(), ['fields', 'type'])
same('top-level named fields keep their order',
  Object.keys(topLevelFields.cards[0].blocks[0].fields), ['condition', 'conclusion', 'trigger'])
const bothShapes = validateNoteCards([{
  address: 's-1',
  blocks: [{ type: 'guide-card', condition: '顶层', fields: { condition: 'nested' } }],
}], SOURCE)
same('an explicit fields entry wins over a top-level duplicate',
  bothShapes.cards[0].blocks[0].fields.condition, 'nested')
same('a non-string top-level field is still rejected',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'guide-card', condition: 42 }] }], SOURCE).errors[0].code,
  'bad-field')
same('an over-long top-level field is still capped',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'guide-card', condition: '1234' }] }], SOURCE,
    { maxField: 3 }).errors[0].code,
  'field-too-long')
// 2026-12-13: a theorem/definition card writes a 4–8 字 short `name` and quotes
// the book in `text`. Both are ordinary inputs — one named field and one text —
// so the validator keeps them and a run of quoted cards lands as before.
const quotedCard = validateNoteCards([{
  address: 'thm-thm-2.1',
  blocks: [{ type: 'guide-card', name: '基本定理', text: '若 $A$ 则 $B$。\n\n**关键**：$A$ 成立。' }],
}], SOURCE)
same('a quoted guide card passes validation', quotedCard.ok, true)
same('the short name lands in fields', quotedCard.cards[0].blocks[0].fields, { name: '基本定理' })
same('the quoted text is kept verbatim', quotedCard.cards[0].blocks[0].text,
  '若 $A$ 则 $B$。\n\n**关键**：$A$ 成立。')
same('the short name is the first canonical field', Object.keys(validateNoteCards([{
  address: 's-1',
  blocks: [{ type: 'guide-card', name: '素域', condition: '封闭', text: '原文' }],
}], SOURCE).cards[0].blocks[0].fields), ['name', 'condition'])
// A name is a label, not body (2026-12-13): a guide card that wrote only a name
// has nothing the note page can print, so it is refused like an empty block —
// and because a batch is atomic, it cannot ride in beside a valid card. A text,
// or any field other than the name, is still content.
const nameOnly = validateNoteCards([{
  address: 'thm-thm-2.1',
  line: 3,
  blocks: [{ type: 'guide-card', fields: { name: '素域' } }],
}], SOURCE)
same('a name-only guide card is not valid', nameOnly.ok, false)
same('a name-only guide card is an empty block', nameOnly.errors[0].code, 'empty-block')
same('a refused name-only card writes nothing', nameOnly.cards, [])
same('a top-level name alone is empty too',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'guide-card', name: '素域' }] }], SOURCE).errors[0].code,
  'empty-block')
same('a name-only card fails the whole batch beside a valid card',
  validateNoteCards([
    { address: 's-1', blocks: [gap('ok')] },
    { address: 'thm-thm-2.1', blocks: [{ type: 'guide-card', fields: { name: '素域' } }] },
  ], SOURCE).ok, false)
same('a guide card with a name and a body field passes',
  validateNoteCards([{
    address: 'thm-thm-2.1',
    blocks: [{ type: 'guide-card', fields: { name: '素域', condition: '无真子域' } }],
  }], SOURCE).ok, true)
same('a block with neither text nor fields is still empty',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'guide-card', title: 'evil' }] }], SOURCE).errors[0].code,
  'empty-block')
same('a card without blocks is rejected',
  validateNoteCards([{ address: 's-1', blocks: [] }], SOURCE).errors[0].code,
  'no-blocks')
same('a non-object card is rejected',
  validateNoteCards([null], SOURCE).errors[0].code,
  'not-card')

same('text over the cap is rejected',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'guide-gap', text: '12345' }] }], SOURCE, { maxText: 4 })
    .errors[0].code,
  'text-too-long')
same('text exactly at the cap passes',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'guide-gap', text: '1234' }] }], SOURCE, { maxText: 4 }).ok,
  true)
same('a field over the cap is rejected',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'guide-card', fields: { condition: '1234' } }] }], SOURCE,
    { maxField: 3 }).errors[0].code,
  'field-too-long')
same('a field exactly at the cap passes',
  validateNoteCards([{ address: 's-1', blocks: [{ type: 'guide-card', fields: { condition: '123' } }] }], SOURCE,
    { maxField: 3 }).ok,
  true)

const tooManyCards = validateNoteCards([
  { address: 's-1', blocks: [gap('a')] },
  { address: 's-2', blocks: [gap('b')] },
  { address: 'thm-def-2.2', blocks: [gap('c')] },
], SOURCE, { maxCards: 2 })
same('more cards than the cap fails the batch', tooManyCards.ok, false)
same('the card cap error says too-many-cards', tooManyCards.errors.some(error => error.code === 'too-many-cards'), true)
same('a card at the cap passes',
  validateNoteCards([
    { address: 's-1', blocks: [gap('a')] },
    { address: 's-2', blocks: [gap('b')] },
  ], SOURCE, { maxCards: 2 }).ok,
  true)

const tooManyBlocks = validateNoteCards([{
  address: 's-1', line: 5,
  blocks: [gap('a'), gap('b'), gap('c')],
}], SOURCE, { maxBlocks: 2 })
same('more blocks than the cap fails the batch', tooManyBlocks.ok, false)
same('the block cap error carries the card line', tooManyBlocks.errors[0].line, 5)
same('the block cap error says too-many-blocks', tooManyBlocks.errors[0].code, 'too-many-blocks')

const merged = validateNoteCards([{
  address: 'thm-thm-2.1',
  line: 1,
  blocks: [
    { type: 'guide-card', fields: { condition: 'first' } },
    { type: 'guide-derivation', text: 'derivation first' },
    { type: 'guide-gap', text: 'same' },
    { type: 'exercise', text: 'exercise one' },
  ],
}, {
  address: 'thm-thm-2.1',
  line: 2,
  blocks: [
    { type: 'guide-card', fields: { condition: 'second' } },
    { type: 'guide-derivation', text: 'derivation second' },
    { type: 'guide-gap', text: 'same' },
    { type: 'guide-gap', text: 'different' },
    { type: 'exercise', text: 'exercise two' },
  ],
}], SOURCE)
same('repeated addresses merge into one card', merged.cards.length, 1)
same('the merged card keeps first-appearance order',
  merged.cards[0].blocks.map(block => block.type),
  ['guide-card', 'guide-derivation', 'guide-gap', 'exercise', 'guide-gap', 'exercise'])
same('the first guide-card wins', merged.cards[0].blocks[0].fields.condition, 'first')
same('the first guide-derivation wins', merged.cards[0].blocks[1].text, 'derivation first')
same('a duplicate guide-gap text is skipped', merged.cards[0].blocks.filter(block => block.type === 'guide-gap').length, 2)
same('exercise blocks append', merged.cards[0].blocks.filter(block => block.type === 'exercise').length, 2)
same('a merged card reports no error', merged.errors, [])

const ordered = validateNoteCards([
  { address: 's-2', blocks: [gap('two')] },
  { address: 's-1', blocks: [gap('one')] },
], SOURCE)
same('cards keep output order, not source order',
  ordered.cards.map(card => card.address), ['s-2', 's-1'])

const canonicalFields = validateNoteCards([{
  address: 's-1',
  blocks: [{ type: 'guide-card', fields: { check: 'z', condition: 'a', bogus: 'drop' } }],
}], SOURCE)
same('fields are stored in the canonical field order',
  Object.keys(canonicalFields.cards[0].blocks[0].fields), ['condition', 'check'])

/* --------------------------------------------------------- toNotebookCards -- */

const inputs = toNotebookCards(VALID, SOURCE, {
  createdAt: NOW,
  sessionId: 'session-1',
  artifact: '习题/第2章.html',
})
same('one input per card', inputs.length, 2)
same('the card id is derived from the address', inputs[0].id, 'card-thm-thm-2.1')
same('the card kind comes from the address', inputs[0].kind, 'theorem')
same('the title comes from the source', inputs[0].title, '定理 2.1 基本定理')
same('the page comes from the source', inputs[0].page, 5)
same('the block createdAt is filled by the plugin', inputs[0].blocks[0].createdAt, NOW)
same('the block source is filled by the plugin', inputs[0].blocks[0].source, { sessionId: 'session-1' })
same('an artifact is not attached to a guide block', 'artifact' in inputs[0].blocks[0].source, false)
same('a step card gets its step page', inputs[1].page, 5)
same('a step title names its theorem', inputs[1].title, '步骤 1（定理 2.1 基本定理）')

const exerciseInput = toNotebookCards([{
  address: 'thm-exr-3.1',
  blocks: [{ type: 'exercise', text: '结果' }],
}], SOURCE, { createdAt: NOW, sessionId: 'session-1', artifact: '习题/第3章.html' })
same('an exercise block carries the artifact', exerciseInput[0].blocks[0].source,
  { sessionId: 'session-1', artifact: '习题/第3章.html' })

const nestedProvenance = toNotebookCards(VALID, SOURCE, {
  createdAt: String(NOW),
  source: { sessionId: 'session-2' },
})
same('a numeric-string createdAt is accepted', nestedProvenance[0].blocks[0].createdAt, NOW)
same('a nested source object is accepted', nestedProvenance[0].blocks[0].source, { sessionId: 'session-2' })

const bareInput = toNotebookCards(VALID, SOURCE)
same('without a time no createdAt is invented', 'createdAt' in bareInput[0].blocks[0], false)
same('without provenance no source is invented', 'source' in bareInput[0].blocks[0], false)
same('without options the card still carries its title and page',
  [bareInput[0].title, bareInput[0].page], ['定理 2.1 基本定理', 5])

const forgedInput = toNotebookCards([{
  id: 'card-evil',
  address: 's-1',
  kind: 'qa',
  title: 'evil',
  page: 99,
  createdAt: 1,
  source: { sessionId: 'evil' },
  blocks: [{
    id: 'blk-99',
    type: 'guide-gap',
    text: 'a',
    title: 'evil',
    source: { sessionId: 'evil' },
    createdAt: 1,
  }],
}], SOURCE, { createdAt: NOW, sessionId: 'good' })
same('toNotebookCards derives the card id', forgedInput[0].id, 'card-s-1')
same('toNotebookCards derives the card kind', forgedInput[0].kind, 'guide')
same('toNotebookCards derives the title', forgedInput[0].title, '§1 集合')
same('toNotebookCards derives the page', forgedInput[0].page, 1)
same('toNotebookCards replaces the block source', forgedInput[0].blocks[0].source, { sessionId: 'good' })
same('toNotebookCards replaces the block createdAt', forgedInput[0].blocks[0].createdAt, NOW)
same('toNotebookCards drops the AI block id/title',
  Object.keys(forgedInput[0].blocks[0]).sort(), ['createdAt', 'source', 'text', 'type'])

const qaSkipped = toNotebookCards([{
  address: 's-1',
  blocks: [{ type: 'qa', fields: { position: 'p' } }, gap('kept')],
}], SOURCE)
same('toNotebookCards defensively skips a qa block', qaSkipped[0].blocks.length, 1)
same('the surviving block is the guide-gap', qaSkipped[0].blocks[0].type, 'guide-gap')

const intentBridge = toNotebookCards([{
  address: 's-1',
  blocks: [{ type: 'guide-gap', text: '缺口', intent: 'gap' }],
}], SOURCE)
same('toNotebookCards carries the intent tag through', intentBridge[0].blocks[0].intent, 'gap')

const namedBridge = toNotebookCards([{
  address: 's-1',
  blocks: [{ type: 'guide-card', name: '素域', text: '原文' }],
}], SOURCE)
same('toNotebookCards carries the short name through', namedBridge[0].blocks[0].fields, { name: '素域' })
same('toNotebookCards skips a name-only guide card',
  toNotebookCards([{ address: 's-1', blocks: [{ type: 'guide-card', fields: { name: '素域' } }] }], SOURCE).length, 0)

const unknownInput = toNotebookCards([{ address: 'thm-thm-9.9', blocks: [gap('x')] }], SOURCE)
same('toNotebookCards skips an unknown address', unknownInput.length, 0)
const emptyInput = toNotebookCards([{ address: 's-1', blocks: [{ type: 'guide-gap' }] }], SOURCE)
same('toNotebookCards skips a card with no valid block', emptyInput.length, 0)

const longTitle = toNotebookCards([{ address: 'thm-thm-7.7', blocks: [gap('x')] }], longSource)
same('toNotebookCards caps the title at 200', longTitle[0].title.length, 200)

const inputSnapshot = clone(VALID)
toNotebookCards(VALID, SOURCE, { createdAt: NOW, sessionId: 'session-1' })
same('toNotebookCards does not mutate its input', VALID, inputSnapshot)

const cloned = toNotebookCards(VALID, SOURCE)
cloned[0].blocks[0].fields.condition = 'changed'
same('toNotebookCards clones block fields', VALID[0].blocks[0].fields.condition, 'A 成立')

const twice = toNotebookCards(VALID, SOURCE, { createdAt: NOW, sessionId: 'session-1' })
const again = toNotebookCards(VALID, SOURCE, { createdAt: NOW, sessionId: 'session-1' })
same('toNotebookCards is deterministic', twice, again)

/* --------------------------------------- the exercise link (2026-12-13) -- */
// The client's 「加载习题」 writes `{ type: 'exercise', title, text: '', link }`;
// the validator used to drop both extra fields and then refuse the block as
// empty, so the note page never received the product it should open.
{
  const linked = validateNoteCards([{
    address: 'thm-exr-3.1',
    blocks: [{ type: 'exercise', title: '习题 3.1', text: '', link: '习题 3.1 · 解答' }],
  }], SOURCE)
  same('a link-only exercise block is content, not an empty block', linked.ok, true)
  same('its title and product stem survive validation',
    [linked.cards[0].blocks[0].title, linked.cards[0].blocks[0].link], ['习题 3.1', '习题 3.1 · 解答'])
  same('an unusable stem is dropped and the block still stands',
    validateNoteCards([{
      address: 'thm-exr-3.1',
      blocks: [{ type: 'exercise', text: '答案', link: '../../逃逸' }],
    }], SOURCE).cards[0].blocks[0].link, undefined)
  same('an exercise title is capped at the note-title limit',
    validateNoteCards([{
      address: 'thm-exr-3.1',
      blocks: [{ type: 'exercise', text: '答案', title: '长'.repeat(300), link: '习题 3.1 · 解答' }],
    }], SOURCE).cards[0].blocks[0].title.length, 200)
  same('a title on any other block type is still dropped',
    validateNoteCards([{
      address: 'thm-exr-3.1',
      blocks: [{ type: 'exercise', text: '答案' }, { type: 'guide-gap', title: 'evil', text: 'x' }],
    }], SOURCE).cards[0].blocks[1].title, undefined)
}

/* --------------------------------------- the reader's quiz (2026-12-14, 片 E) -- */
// A `check` block's text is one ```pdfdesk-quiz fence (the questions), and the
// answers the reader picked ride on the block itself as `quiz`. The field is
// additive: a block without one (every check block written before it) reads
// exactly as it did; a well-formed quiz is kept; a malformed one costs the quiz
// only, never the block; and no other block type may own it.
{
  const QUIZ_TEXT = '```pdfdesk-quiz\n{"questions":[{"type":"judge","stem":"…"}]}\n```'

  /** The one validated block of a batch whose check block carried `quiz`. */
  function checkWith(quiz) {
    return validateNoteCards([{
      address: 'thm-thm-2.1',
      blocks: [{ type: 'check', text: '判断题：…', quiz }],
    }], SOURCE).cards[0].blocks[0]
  }

  const answered = validateNoteCards([{
    address: 'thm-thm-2.1',
    blocks: [{
      type: 'check',
      text: QUIZ_TEXT,
      quiz: { answers: [2, 0], submitted: true, at: NOW },
    }],
  }], SOURCE)
  same('a check block keeps a well-formed quiz', answered.cards[0].blocks[0].quiz,
    { answers: [2, 0], submitted: true, at: NOW })
  same('the quiz does not replace the block text', answered.cards[0].blocks[0].text, QUIZ_TEXT)
  same('a kept quiz adds the one key to the block',
    Object.keys(answered.cards[0].blocks[0]).sort(), ['quiz', 'text', 'type'])
  same('a quiz whose reader has not submitted is still a boolean',
    checkWith({ answers: [1], submitted: false, at: NOW }).quiz,
    { answers: [1], submitted: false, at: NOW })

  const badShapes = [
    ['a non-array answers list', { answers: '2', submitted: true, at: NOW }],
    ['an empty answers list', { answers: [], submitted: true, at: NOW }],
    ['more answers than the cap allows', { answers: Array.from({ length: 21 }, () => 0), submitted: true, at: NOW }],
    ['an out-of-range answer', { answers: [0, 10], submitted: true, at: NOW }],
    ['a negative answer', { answers: [-1], submitted: true, at: NOW }],
    ['a fractional answer', { answers: [1.5], submitted: true, at: NOW }],
    ['a stringified answer', { answers: ['2'], submitted: true, at: NOW }],
    ['a non-boolean submitted flag', { answers: [0], submitted: 'yes', at: NOW }],
    ['a missing submission time', { answers: [0], submitted: true }],
    ['a null quiz', null],
    ['a string quiz', 'quiz'],
  ]
  for (const [name, quiz] of badShapes) {
    const block = checkWith(quiz)
    same(`${name} drops only the quiz`, 'quiz' in block, false)
    same(`${name} keeps the block itself`, block.text, '判断题：…')
  }

  same('a check block without a quiz keeps no quiz key', 'quiz' in checkWith(undefined), false)
  const nonCheck = validateNoteCards([{
    address: 's-1',
    blocks: [{ type: 'guide-gap', text: '缺口', quiz: { answers: [0], submitted: true, at: NOW } }],
  }], SOURCE)
  same('a quiz on a non-check block is dropped', 'quiz' in nonCheck.cards[0].blocks[0], false)
  const walkQuiz = validateNoteCards([{
    address: 'thm-thm-2.1',
    blocks: [{ type: 'walk', text: '证明', quiz: { answers: [0], submitted: true, at: NOW } }],
  }], SOURCE)
  same('a walk block cannot own a quiz either', 'quiz' in walkQuiz.cards[0].blocks[0], false)
  same('a quiz is not content: a check block with no text is still empty',
    validateNoteCards([{
      address: 'thm-thm-2.1',
      blocks: [{ type: 'check', quiz: { answers: [0], submitted: true, at: NOW } }],
    }], SOURCE).errors[0].code,
    'empty-block')
}

/* ------------------------------------------------------------------- stats -- */

same('stats count cards, blocks and types', noteCardStats(inputs), {
  cards: 2,
  blocks: 2,
  byType: { 'guide-card': 1, 'guide-gap': 1 },
})
same('stats tolerate a non-list', noteCardStats(null), { cards: 0, blocks: 0, byType: {} })

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`NOTE-CARDS FAILED (${failures})`)
  process.exit(1)
}
console.log('note-cards ok')
