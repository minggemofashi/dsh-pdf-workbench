/**
 * Model-assisted prose-definition discovery.
 *
 *   node test/definition-discovery.test.mjs
 *
 * The model chooses only paragraph ids + a short name; the programme takes the
 * statement/page verbatim from the real source text and emits the existing
 * `theorems[].kind === 'def'` row. These checks pin that trust boundary and the
 * downstream index/prompt/validation/projection chain. Plain Node, no model,
 * no network, no real library.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/definition-discovery
 */
import { buildSourceRecord } from '../src/host/chapter-source.js'
import {
  applyDefinitionDiscovery, definitionDiscoveryPrompt, definitionParagraphs, parseDefinitionDiscovery,
} from '../src/host/definition-discovery.js'
import { buildNoteIndex, toNotebookCards, validateNoteCards } from '../src/host/note-cards.js'
import { projectNoteMarkdown } from '../src/host/note-projection.js'
import { noteTaskPrompt } from '../src/host/note-task.js'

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

const PARA_ONE = '如果 $E$ 是 $F$ 的扩域，且 $E/F$ 是代数扩张，那么就称 $E$ 为 $F$ 的代数扩域。'
const PARA_TWO = '设 $L$ 是包含 $K$ 的域；以下把 $L$ 叫作 $K$ 的一个扩张。'
const CHAPTER_TEXT = [
  '## 第 1 页',
  '',
  '## § 1.1 域扩张',
  '',
  PARA_ONE,
  '',
  '定理 1.1 设 $F$ 是域，则存在 $F$ 的代数闭包。',
  '',
  '## 第 2 页',
  '',
  '## § 1.2 单扩张',
  '',
  PARA_TWO,
].join('\n')

const units = definitionParagraphs(CHAPTER_TEXT)
same('body paragraphs get stable ids in reading order; headings get none',
  units.map(unit => [unit.id, unit.page, unit.body]),
  [['', 1, false], ['P0001', 1, true], ['P0002', 1, true], ['', 2, false], ['P0003', 2, true]])
same('the id-bearing text is the real paragraph, including formulas',
  units.find(unit => unit.id === 'P0001').text, PARA_ONE)

const before = buildSourceRecord({ book: '代数学', code: 'c01', text: CHAPTER_TEXT, provider: 'text' })
ok('the ordinary parser has no indexed definition for the prose paragraph',
  ![...buildNoteIndex(before).byAddress.values()].some(entry => entry.kind === 'definition'))

const prompt = definitionDiscoveryPrompt({ source: before, text: CHAPTER_TEXT, bookTitle: '代数学', chapterTitle: 'c01' })
ok('the discovery prompt carries the real paragraph with its program id and page',
  prompt.includes('[P0001 · 第 1 页]') && prompt.includes(PARA_ONE.slice(0, 20)), prompt.slice(0, 400))
ok('the prompt asks for semantic judgement rather than keyword matching',
  prompt.includes('不要按措辞关键词匹配') && prompt.includes('由你判断'))
ok('the prompt lets the model choose only ids + name and forbids rewriting the statement',
  prompt.includes('只输出段号 start/end 与 name') && prompt.includes('绝对不要输出或改写 statement 原文')
  && prompt.includes('程序会从真实文本逐字提取并校验'))
ok('the prompt shows existing indexed addresses for exclusion',
  prompt.includes('thm-thm-1.1 | theorem | 定理 1.1 | p.1'))

const malicious = [
  '说明：下面才是结果',
  '```json',
  JSON.stringify({
    definitions: [{
      start: 'p0001', end: '[P0001]', name: '  代数扩域  ',
      statement: '模型擅自改写的原文', address: 'def-model-made', page: 999,
    }],
  }),
  '```',
].join('\n')
const parsed = parseDefinitionDiscovery(malicious)
same('the reply parser keeps only the model-chosen range and short name',
  parsed, { ok: true, definitions: [{ start: 'P0001', end: 'P0001', name: '代数扩域' }] })
ok('a malformed reply is a clean non-throwing failure',
  parseDefinitionDiscovery('没有 JSON 的说明').ok === false
  && parseDefinitionDiscovery('{"definitions":"bad"}').ok === false)
same('a definition list with an unknown id still parses as a candidate',
  parseDefinitionDiscovery('{"definitions":[{"start":"P9999","end":"P9999","name":"不存在"}]}').definitions,
  [{ start: 'P9999', end: 'P9999', name: '不存在' }])

const applied = applyDefinitionDiscovery(before, CHAPTER_TEXT, malicious)
ok('a valid candidate becomes one existing-shape def row', applied.ok === true && applied.added.length === 1,
  applied)
const row = applied.added[0]
ok('the programme takes the statement verbatim from the real paragraph, never from the reply',
  row.statement === PARA_ONE && !row.statement.includes('模型擅自改写'), row.statement)
same('page/pageEnd/kind/title/number/proofId come from the Host and existing contract',
  [row.page, row.pageEnd, row.kind, row.title, row.number, row.proofId],
  [1, 1, 'def', '代数扩域', '', ''])
ok('the new address is a stable content-hash def-prose id, not the model address',
  /^def-prose-[0-9a-f]{12}$/u.test(row.id) && row.id !== 'def-model-made', row.id)
same('applying the same reply again is idempotent and yields the same id',
  applyDefinitionDiscovery(before, CHAPTER_TEXT, malicious).added.map(item => item.id), [row.id])
same('a second discovery pass over the persisted source adds nothing',
  applyDefinitionDiscovery(applied.source, CHAPTER_TEXT, malicious).added, [])
same('the original source object is untouched', before.theorems.map(item => item.id), ['thm-thm-1.1'])

const index = buildNoteIndex(applied.source)
same('the existing index maps the new row to a real definition entry',
  [index.byAddress.get(row.id)?.family, index.byAddress.get(row.id)?.kind, index.byAddress.get(row.id)?.title],
  ['theorem', 'definition', '定义 代数扩域'])
ok('the discovered definition sits before the later theorem on the same page',
  [...index.byAddress.keys()].indexOf(row.id) < [...index.byAddress.keys()].indexOf('thm-thm-1.1'),
  [...index.byAddress.keys()])
const promptAfter = noteTaskPrompt({
  source: applied.source, bookTitle: '代数学', chapterTitle: 'c01', scan: false,
}).prompt
ok('the main generation prompt lists the new definition address for the model',
  promptAfter.includes(`${row.id} | definition | 定义 代数扩域 | p.1`), promptAfter.split('\n').filter(line => line.startsWith('def-')))
ok('the expanded guide-card prompt requires later prose naming paragraphs verbatim',
  promptAfter.includes('后续自然段继续给出命名、约定或定义说明')
  && promptAfter.includes('必须完整抄入本卡的 text') && promptAfter.includes('不能截断'))

const verdict = validateNoteCards([{
  address: row.id,
  blocks: [{ type: 'guide-card', fields: { name: '代数扩域' }, text: PARA_ONE }],
}], applied.source)
ok('the normal card validator accepts a guide-card at the discovered definition address', verdict.ok === true, verdict)
const notebookCards = toNotebookCards(verdict.cards, applied.source, { now: 1 })
same('toNotebookCards fills the existing definition kind/title/page', notebookCards.map(card => [card.address, card.kind, card.title, card.page]),
  [[row.id, 'definition', '定义 代数扩域', 1]])
const notebook = {
  format: 1,
  version: 1,
  book: '代数学',
  code: 'c01',
  updatedAt: 1,
  cards: notebookCards.map(card => ({
    ...card,
    id: `card-${card.address}`,
    blocks: card.blocks.map((block, index) => ({ ...block, id: `blk-${index + 1}` })),
  })),
}
const markdown = projectNoteMarkdown(notebook, applied.source, { view: 'full' })
ok('the existing projection renders the discovered row as a definition with its card body',
  markdown.includes('> [!定义] 定义 代数扩域') && markdown.includes(PARA_ONE), markdown.slice(0, 500))

const range = applyDefinitionDiscovery(before, CHAPTER_TEXT, JSON.stringify({
  definitions: [{ start: 'P0001', end: 'P0003', name: '跨标题' }],
}))
same('a range crossing a structural heading is rejected', range.added, [])
ok('the rejection reason is non-body', range.skipped.includes('non-body'), range.skipped)
const unknown = applyDefinitionDiscovery(before, CHAPTER_TEXT, JSON.stringify({
  definitions: [{ start: 'P9999', end: 'P9999', name: '不存在' }],
}))
ok('an unknown paragraph id is rejected and nothing is added', unknown.added.length === 0 && unknown.skipped.includes('range'), unknown.skipped)

const longText = [
  '## 第 1 页',
  '',
  '## § 1 长段',
  '',
  `如果一个对象满足某种性质，那么就称它为某种对象，${'并且'.repeat(2100)}。`,
  '',
  '定理 1 后文。',
].join('\n')
const longSource = buildSourceRecord({ book: 'b', code: 'c02', text: longText, provider: 'text' })
const tooLong = applyDefinitionDiscovery(longSource, longText, JSON.stringify({
  definitions: [{ start: 'P0001', end: 'P0001', name: '长定义' }],
}))
ok('a paragraph beyond the established statement cap is skipped, never truncated',
  tooLong.added.length === 0 && tooLong.skipped.includes('too-long'), tooLong.skipped)

const spanningText = [
  '## 第 1 页',
  '',
  '## § 1 跨页定义',
  '',
  '如果对象满足下面两个条件，就称它为强对象：',
  '',
  '$$X=\\{x\\mid x\\text{ 满足某条件}\\}$$',
  '',
  '## 第 2 页',
  '',
  '并且它与所有既有对象相容。',
  '',
  '定理 1 后文。',
].join('\n')
const spanningUnits = definitionParagraphs(spanningText)
const spanningSource = buildSourceRecord({ book: 'b', code: 'c03', text: spanningText, provider: 'text' })
const spanning = applyDefinitionDiscovery(spanningSource, spanningText, JSON.stringify({
  definitions: [{
    start: spanningUnits.find(unit => unit.text.startsWith('如果对象')).id,
    end: spanningUnits.find(unit => unit.text.startsWith('并且它')).id,
    name: '强对象',
  }],
}))
ok('a contiguous multi-paragraph definition keeps the real formula and both page endpoints',
  spanning.added.length === 1 && spanning.added[0].page === 1 && spanning.added[0].pageEnd === 2
  && spanning.added[0].statement.includes('$$X=\\{x\\mid x\\text{ 满足某条件}\\}$$')
  && spanning.added[0].statement.includes('并且它与所有既有对象相容。')
  && !spanning.added[0].statement.includes('第 2 页'), spanning.added[0])

const continuation = [
  '## 第 1 页',
  '',
  '## § 1 积分',
  '',
  '1. 含参变量的积分的概念. 含参变量的积分是形如',
  '$$F(t)=\\int f(x,t)\\,dx$$',
  '的积分。',
  '',
  '如果积分对每个 $t$ 都是常义积分，就称 $F$ 为含参变量的常义积分。',
  '',
  '定理 1 后文。',
].join('\n')
const continuationSource = buildSourceRecord({ book: 'b', code: 'c17', text: continuation, provider: 'ocr' })
const continuationUnits = definitionParagraphs(continuation)
const continuationUnit = continuationUnits.find(unit => unit.text.startsWith('如果积分对每个'))
const covered = applyDefinitionDiscovery(continuationSource, continuation, JSON.stringify({
  definitions: [{ start: continuationUnit.id, end: continuationUnit.id, name: '常义积分' }],
}))
ok('a prose naming paragraph already inside an existing definition statement is not duplicated',
  covered.added.length === 0 && covered.skipped.includes('covered'), { skipped: covered.skipped, added: covered.added.length })

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`DEFINITION-DISCOVERY FAILED (${failures})`)
  process.exit(1)
}
console.log('definition-discovery ok')
