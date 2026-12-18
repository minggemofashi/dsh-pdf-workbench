/**
 * N2a: the notebook → Markdown projection.
 *
 *   node test/note-projection.test.mjs
 *
 * The projection is the one place that decides what a chapter's notes look
 * like in book order. The tests freeze that order (sections by `order`, then
 * theorems by page and source order, a proof/steps immediately after their
 * theorem, figures/tables by page), the two views (full keeps and marks pruned
 * cards, polished drops them), the block-to-callout rendering, the empty state,
 * and byte-for-byte determinism (no timestamps, no clock). Pure Node: no file,
 * no model, no DOM.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/note-projection
 */
import {
  EMPTY_NOTE_MARKDOWN,
  NOTE_VIEWS,
  noteDocumentLang,
  projectNoteDocument,
  projectNoteMarkdown,
} from '../src/host/note-projection.js'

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

/* ---------------------------------------------------------------- fixture -- */

function makeSource() {
  return {
    format: 1,
    version: 1,
    book: '数学分析',
    code: 'c01',
    provider: 'text',
    updatedAt: 987_654_321,
    sections: [
      { id: 's-1', number: '1', title: '集合', page: 1, order: 0 },
      { id: 's-2', number: '2', title: '极限', page: 5, order: 1 },
      { id: 's-3', number: '3', title: '连续', page: 10, order: 2 },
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
const PRUNED_AT = 1_768_000_000_001

/** One stored card; the projection never trusts its id, only address/blocks. */
function card(address, kind, blocks, extra = {}) {
  return {
    id: `card-${address}`,
    address,
    kind,
    blocks,
    hidden: false,
    deletedAt: null,
    ...extra,
  }
}

/** One block, with an id like N0 stores. */
let blockSeq = 0
function block(type, body) {
  blockSeq += 1
  return { id: `blk-${blockSeq}`, type, ...body }
}

function makeNotebook() {
  return {
    format: 1,
    version: 1,
    book: '数学分析',
    code: 'c01',
    updatedAt: 111_222_333,
    cards: [
      card('s-1', 'guide', [block('guide-gap', { text: '节一缺口' })]),
      card('thm-ex-1.1', 'example', [block('guide-card', {
        fields: { condition: '例条件', conclusion: '例结论' },
      })]),
      card('fig-p2-1', 'guide', [block('guide-card', { fields: { condition: '图条件' } })]),
      card('thm-thm-2.1', 'theorem', [
        block('guide-card', {
          fields: { condition: '条件一', conclusion: '结论一', trigger: '触发一', example: '最小对象一' },
        }),
        block('guide-derivation', { text: '推导过程\n第二行' }),
      ]),
      card('proof-thm-thm-2.1', 'theorem', [block('guide-gap', { text: '已删证明卡' })], { deletedAt: PRUNED_AT }),
      card('step-thm-thm-2.1-1', 'theorem', [block('guide-gap', { text: '步骤一缺口' })]),
      card('thm-def-2.2', 'definition', [block('qa', {
        fields: { position: '第 6 页', stuck: '卡在定义', answer: '一句话答案', check: '最小检验' },
      })]),
      card('tbl-p6-1', 'guide', [block('guide-card', { fields: { condition: '表条件' } })]),
      card('thm-exr-3.1', 'exercise', [block('exercise', { text: '习题结果' })]),
      card('proof-p9-1', 'theorem', [block('guide-gap', { text: '独立证明缺口' })]),
      card('s-2', 'guide', [block('guide-gap', { text: '隐藏的节二' })], { hidden: true }),
      card('s-3', 'guide', []),
      card('thm-thm-5.5', 'theorem', [block('essay', { text: '不该出现' })]),
      card('thm-thm-9.9', 'theorem', [block('guide-gap', { text: '旧卡九内容' })], { page: 9, title: '旧卡九' }),
      card('thm-thm-8.8', 'theorem', [block('guide-gap', { text: '旧卡三内容' })], { page: 3, title: '旧卡三' }),
      card('thm-thm-7.7', 'theorem', [block('guide-gap', { text: '旧卡三B内容' })], { page: 3, title: '旧卡三B' }),
      card('thm-thm-6.6', 'theorem', [block('guide-gap', { text: '无页码内容' })], { title: '无页码旧卡' }),
    ],
  }
}

const NOTEBOOK = makeNotebook()
const full = projectNoteMarkdown(NOTEBOOK, SOURCE, { view: 'full' })
const polished = projectNoteMarkdown(NOTEBOOK, SOURCE, { view: 'polished' })

/** The first index of a needle in the full projection. */
function at(needle) {
  return full.indexOf(needle)
}

/* ---------------------------------------------------------------- empty -- */

same('the two views are fixed', NOTE_VIEWS, ['full', 'polished'])
same('the empty state is fixed copy', EMPTY_NOTE_MARKDOWN, '# 笔记\n\n本章还没有笔记卡片。\n')
same('an empty notebook returns the empty state', projectNoteMarkdown({ format: 1, cards: [] }, SOURCE), EMPTY_NOTE_MARKDOWN)
same('a null notebook returns the empty state', projectNoteMarkdown(null, SOURCE), EMPTY_NOTE_MARKDOWN)
same('a malformed notebook returns the empty state', projectNoteMarkdown({ cards: 'nope' }, SOURCE), EMPTY_NOTE_MARKDOWN)
same('a source-only notebook returns the empty state', projectNoteMarkdown({ cards: [] }, SOURCE, 'polished'), EMPTY_NOTE_MARKDOWN)
const onlyEmptyCards = {
  cards: [
    card('s-1', 'guide', []),
    card('thm-thm-2.1', 'theorem', [{ type: 'guide-gap' }]),
    card('thm-thm-9.9', 'theorem', [{ type: 'essay', text: 'x' }]),
  ],
}
same('cards with nothing to show return the empty state',
  projectNoteMarkdown(onlyEmptyCards, SOURCE), EMPTY_NOTE_MARKDOWN)
same('the empty state ends in one newline', EMPTY_NOTE_MARKDOWN.endsWith('\n'), true)

/* ----------------------------------------------------------- book order -- */

ok('the first section starts the document', at('## §1 集合') > 0)
ok('a section card precedes the section\'s theorems', at('节一缺口') < at('例 1.1 例子'))
ok('a theorem is ordered by page, not source-array position', at('例 1.1 例子') < at('定理 2.1 基本定理'))
ok('a figure on the same page follows the theorem', at('例 1.1 例子') < at('图 1 示意图'))
ok('the next section follows the previous section\'s items', at('图 1 示意图') < at('## §2 极限'))
ok('a hidden section card is in full before the theorem', at('隐藏的节二') < at('定理 2.1 基本定理'))
ok('a theorem card precedes the cards written on its proof',
  at('定理 2.1 基本定理') < at('证明（定理 2.1 基本定理）'))
// 2026-12-13: 笔记里不给证明. A step address renders nothing and is given no
// invisible anchor; the proof address keeps only the cards the reader wrote on
// it, because that content is the reader's, not the book's proof.
ok('a step card renders nothing at all', !full.includes('步骤一缺口'), full)
ok('a step address is given no callout and no anchor',
  !full.includes('步骤 1（定理 2.1 基本定理）'), full)
ok('a definition on a later page follows the proof group', at('证明（定理 2.1 基本定理）') < at('定义 2.2'))
ok('a table on the definition\'s page follows it', at('定义 2.2') < at('表 1 数据'))
// 2026-12-14: the exercise card is retired, so the table is followed directly by
// the unattached proof; the exercise address keeps only its invisible anchor.
ok('an exercise address keeps no row of its own', !full.includes('> [!习题] 习题 3.1'))
// 2026-12-14 (T-109): the same rule on the skeleton pass — an exercise address
// is carried by its 「习题一」 group/product card, not by a 待写 row per problem.
const exerciseSkeleton = projectNoteDocument({ format: 1, cards: [] }, SOURCE, { view: 'full', skeleton: true })
ok('an exercise address with no card gets no 待写 row and no index row',
  !exerciseSkeleton.markdown.includes('习题 3.1')
  && !(Array.isArray(exerciseSkeleton.toc) ? exerciseSkeleton.toc : []).some(entry => String(entry.label ?? '').includes('习题 3.1')),
  exerciseSkeleton.markdown.slice(0, 400))
ok('an unattached proof follows by page', at('表 1 数据') < at('证明 · 第 9 页'))
ok('unknown cards come last', at('证明 · 第 9 页') < at('## 未归类'))
ok('a section with no note content still renders its heading', full.includes('## §3 连续'))
ok('an empty section renders nothing but its heading',
  full.slice(at('## §3 连续'), at('## 未归类')).trim() === '## §3 连续',
  full.slice(at('## §3 连续'), at('## 未归类')))
ok('a card with an unknown block type is omitted', !full.includes('不该出现'))

const sectionOne = full.slice(at('## §1 集合'), at('## §2 极限'))
ok('the section card uses the section label', sectionOne.includes('> [!问题] §1 集合'))
ok('a section card is rendered before the theorem', sectionOne.indexOf('节一缺口') < sectionOne.indexOf('例 1.1 例子'))

/* ------------------------------------------------------------ full/polished -- */

ok('full keeps a hidden card', full.includes('隐藏的节二'))
ok('full keeps a deleted card', full.includes('已删证明卡'))
ok('full marks hidden and deleted cards', full.split('已剪枝').length - 1 === 2, full.split('已剪枝').length - 1)
ok('full does not mark a kept card', !full.includes('定理 2.1 基本定理 · 第 5 页 · 已剪枝'))
ok('polished drops a hidden card', !polished.includes('隐藏的节二'))
ok('polished drops a deleted card', !polished.includes('已删证明卡'))
ok('polished carries no pruning mark', !polished.includes('已剪枝'))
ok('polished keeps the visible cards', polished.includes('定理 2.1 基本定理'))
ok('polished keeps the section of a pruned direct card', polished.includes('## §2 极限'))
const allPruned = { cards: [card('s-1', 'guide', [block('guide-gap', { text: '仅此一张' })], { hidden: true })] }
same('a fully pruned notebook is empty in polished',
  projectNoteMarkdown(allPruned, SOURCE, 'polished'), EMPTY_NOTE_MARKDOWN)
ok('the same fully pruned card is visible in full',
  projectNoteMarkdown(allPruned, SOURCE, 'full').includes('仅此一张'))

/* ------------------------------------------------------------- rendering -- */

ok('a theorem card uses the theorem callout', full.includes('> [!定理] 定理 2.1 基本定理 · 第 5 页'))
ok('a qa card on a definition uses the 答疑 callout', full.includes('> [!答疑] 定义 2.2 · 第 6 页'))
ok('an example card uses the folded example callout', full.includes('> [!例子]- 例 1.1 例子 · 第 2 页'))
ok('a gap card on a section uses the question callout', full.includes('> [!问题] §2 极限 · 第 5 页 · 已剪枝'))
// 2026-12-14: 推导 and 解 are retired. A notebook that still stores them renders
// nothing — the page looks exactly like one generated under the new contract.
ok('a stored derivation renders nothing (retired)',
  !full.includes('> [!推导]') && !full.includes('推导过程'), full.slice(0, 400))
ok('a gap block uses the question callout', full.includes('> [!问题] 证明（定理 2.1 基本定理） · 第 5 页'))
ok('a qa block uses the 答疑 callout', full.includes('> [!答疑] 定义 2.2 · 第 6 页'))
ok('a stored exercise block renders nothing (retired)',
  !full.includes('> [!解]') && !full.includes('习题结果'), full.slice(0, 400))
ok('a figure card uses the guide callout', full.includes('> [!说明] 图 1 示意图 · 第 2 页'))
ok('a table card uses the guide callout', full.includes('> [!说明] 表 1 数据 · 第 6 页'))

/** The slice of one card, from its first callout to the next one. */
function cardSlice(text, start) {
  const from = text.indexOf(start)
  if (from < 0) return ''
  const next = text.indexOf('\n\n> [!', from + start.length)
  return next < 0 ? text.slice(from) : text.slice(from, next)
}
const theoremCard = cardSlice(full, '> [!定理] 定理 2.1 基本定理')
// 2026-12-13: 定理直接给原文就行了 — the skeleton is **one** line, the statement as
// the book wrote it. A Chinese statement prints no 白话 row; the guide card's
// `conclusion` then follows as a labelled field below the row.
ok('the skeleton row is one line: the statement as the book wrote it',
  theoremCard.includes('> [!定理] 定理 2.1 基本定理 · 第 5 页\n> 若 A 则 B。\n'), theoremCard)
ok('a Chinese statement prints no 白话 row', !theoremCard.includes('白话'), theoremCard)
ok('the guide card\'s conclusion follows a Chinese statement as a labelled field',
  theoremCard.includes('> 若 A 则 B。\n>\n> **条件**：条件一\n>\n> **结论**：结论一'), theoremCard)
ok('a guide card renders the condition first', theoremCard.indexOf('**条件**') < theoremCard.indexOf('**触发**'))
ok('a guide card renders the trigger before the minimal object', theoremCard.indexOf('**触发**') < theoremCard.indexOf('**最小对象**'))
ok('a guide card keeps its three labelled field values',
  ['条件一', '触发一', '最小对象一'].every(value => theoremCard.includes(value)))
ok('the skeleton row and its fields are one blank quoted line apart',
  theoremCard.includes('若 A 则 B。\n>\n> **条件**：条件一'), theoremCard)
ok('each labelled field is its own paragraph',
  theoremCard.includes('**条件**：条件一\n>\n> **结论**：结论一\n>\n> **触发**：触发一'), theoremCard)
ok('a retired derivation contributes no line to the card', !full.includes('推导过程'))

const qaCard = full.slice(at('> [!答疑] 定义 2.2'), at('> [!说明] 表 1 数据'))
ok('a qa block renders where the problem is, under 问题在哪', qaCard.includes('**问题在哪**：卡在定义'))
ok('a qa block renders the one-sentence point, under 要点', qaCard.includes('**要点**：一句话答案'))
ok('a qa block no longer prints 位置 / 检验', !qaCard.includes('**位置**') && !qaCard.includes('**检验**'), qaCard)
ok('a legacy qa block prints no intent tag', qaCard.startsWith('> [!答疑] 定义 2.2 · 第 6 页\n'), qaCard.slice(0, 120))

/* --------------------------------------------- the intent card (2026-12-13) -- */
// 一个笔记卡不再固定叫「答疑卡」：block 顶层带 intent（只作标签，不影响排序）。
// 2026-12-14 (T-105): the question is the title and only 问题在哪 / 要点 print.
const INTENT_FIELDS = {
  lens: '前置知识欠缺',
  question: '为什么这一步成立',
  why: '把同态想成了群的',
  answer: '一句话答案',
  check: '最小检验',
}
const intentGuide = projectNoteMarkdown({
  cards: [card('thm-def-2.2', 'definition', [block('qa', { intent: 'why', fields: INTENT_FIELDS })])],
}, SOURCE)
// 2026-12-14 (T-105): the question is the card's title — 「问题：…？」 — with no
// page mark and no intent tag, and the body keeps only the two short lines.
ok('a qa card with a question is titled 问题：…？ and carries no page or intent tag',
  intentGuide.includes('> [!答疑] 问题：为什么这一步成立？\n'), intentGuide)
ok('a qa card prints only 要点 from the old field set',
  intentGuide.includes('> **要点**：一句话答案')
  && !intentGuide.includes('**定性**') && !intentGuide.includes('**具体疑问**')
  && !intentGuide.includes('**为什么有疑问**') && !intentGuide.includes('**检验**')
  && !intentGuide.includes('问题：为什么这一步成立？ · 第'), intentGuide)
const intentOrdered = projectNoteMarkdown({
  cards: [card('thm-def-2.2', 'definition', [
    block('qa', { intent: 'gap', fields: { question: '缺了什么' } }),
    block('guide-gap', { text: '缺口' }),
  ])],
}, SOURCE)
ok('the intent tag never reorders a card\'s blocks',
  intentOrdered.indexOf('> [!问题]') < intentOrdered.indexOf('> [!答疑]'), intentOrdered)
const unknownIntentGuide = projectNoteMarkdown({
  cards: [card('thm-def-2.2', 'definition', [block('qa', { intent: 'because', fields: { answer: '一句话答案' } })])],
}, SOURCE)
ok('an unknown intent tag prints nothing extra',
  unknownIntentGuide.includes('> [!答疑] 定义 2.2 · 第 6 页\n') && !unknownIntentGuide.includes('because'),
  unknownIntentGuide)
ok('a pruned intent card keeps the tag before the pruning mark',
  projectNoteMarkdown({
    cards: [card('thm-def-2.2', 'definition', [block('qa', { intent: 'why', fields: { answer: '一句话答案' } })], { hidden: true })],
  }, SOURCE, 'full').includes('> [!答疑] 定义 2.2 · 第 6 页 · 为什么 · 已剪枝\n'))
ok('a card whose second block was retired renders only the first',
  full.includes('> [!定理] 定理 2.1 基本定理 · 第 5 页') && !full.includes('> [!推导]-'))

const definitionGuide = projectNoteMarkdown({
  cards: [card('thm-def-2.2', 'definition', [block('guide-card', { fields: { condition: '定义条件' } })])],
}, SOURCE)
ok('a guide block on a definition card uses the definition callout',
  definitionGuide.includes('> [!定义] 定义 2.2 · 第 6 页'))
const sectionGuide = projectNoteMarkdown({
  cards: [card('s-1', 'guide', [block('guide-card', { fields: { condition: '节条件' } })])],
}, SOURCE)
ok('a guide block on a section uses the note callout',
  sectionGuide.includes('> [!说明] §1 集合 · 第 1 页'))

const bracketSource = makeSource()
bracketSource.theorems.push({
  id: 'thm-thm-4.1', kind: 'thm', number: '4.1', title: '区间 [a,b]', page: 11, proofId: '',
})
const bracket = projectNoteMarkdown({
  cards: [card('thm-thm-4.1', 'theorem', [block('guide-gap', { text: '区间标题缺口' })])],
}, bracketSource)
ok('a bracket in a title does not break the callout tag',
  bracket.includes('> [!问题] 定理 4.1 区间 ［a,b］ · 第 11 页'))

same('a card without a page gets no page mark',
  full.split('\n').find(line => line.includes('无页码旧卡')).includes('第 '), false)

/* ------------------------------------------------------ unknown fallback -- */

ok('unknown cards fall back under 未归类', full.includes('## 未归类'))
ok('unknown cards are sorted by page first',
  at('旧卡三B') < at('旧卡九'))
ok('unknown cards on the same page are sorted by address',
  at('旧卡三B · 第 3 页') < at('旧卡三 · 第 3 页'))
ok('a page-less unknown card comes after paged ones',
  at('旧卡九') < at('无页码旧卡'))
ok('an unknown card uses its stored title', full.includes('旧卡九'))
const noFigures = { ...SOURCE, figures: [], tables: [] }
const figureFallback = projectNoteMarkdown({
  cards: [card('fig-p2-1', 'guide', [block('guide-gap', { text: '无源图表卡' })])],
}, noFigures)
ok('a card whose figure is absent falls back to 未归类', figureFallback.includes('## 未归类'))
ok('that fallback card still renders', figureFallback.includes('无源图表卡'))

const noSections = { ...SOURCE, sections: [] }
const sectionless = projectNoteMarkdown({
  cards: [card('thm-thm-2.1', 'theorem', [block('guide-gap', { text: '无节定理卡' })])],
}, noSections)
ok('a source without sections renders the theorem', sectionless.includes('> [!问题] 定理 2.1 基本定理'))
ok('a source without sections does not invent 未归类', !sectionless.includes('未归类'))

const nullSource = projectNoteMarkdown({
  cards: [card('thm-thm-2.1', 'theorem', [block('guide-gap', { text: '无源内容' })], { title: '无源卡', page: 4 })],
}, null)
ok('a null source sends every card to 未归类', nullSource.includes('## 未归类'))
ok('a null-source card falls back to its stored title', nullSource.includes('无源卡 · 第 4 页'))

/* --------------------------------------------------------- section order -- */

const swapped = makeSource()
swapped.sections = swapped.sections.slice().reverse()
const swappedOutput = projectNoteMarkdown({
  cards: [
    card('s-1', 'guide', [block('guide-gap', { text: '第一节卡' })]),
    card('s-2', 'guide', [block('guide-gap', { text: '第二节卡' })]),
  ],
}, swapped)
ok('sections are ordered by order, not array position',
  swappedOutput.indexOf('## §1 集合') < swappedOutput.indexOf('## §2 极限'))

const splitPageSource = {
  sections: [
    { id: 's-1', number: '1', title: '甲', page: 1, order: 0 },
    { id: 's-2', number: '2', title: '乙', page: 1, order: 1 },
  ],
  theorems: [{ id: 'thm-thm-1.5', kind: 'thm', number: '1.5', title: '前半页定理', page: 1, proofId: '' }],
  proofs: [],
  figures: [],
  tables: [],
}
const splitPage = projectNoteMarkdown({
  cards: [
    card('thm-thm-1.5', 'theorem', [block('guide-gap', { text: '前一节定理' })]),
    card('s-2', 'guide', [block('guide-gap', { text: '第二节卡' })]),
  ],
}, splitPageSource)
ok('a numbered theorem stays in its own section when the next section starts on the same page',
  splitPage.indexOf('前一节定理') < splitPage.indexOf('## §2 乙'))
ok('the later section is still emitted', splitPage.includes('## §2 乙'))

const thirdSection = projectNoteMarkdown({
  cards: [card('s-3', 'guide', [block('guide-gap', { text: '第三节卡' })])],
}, SOURCE)
ok('a later section with content is emitted', thirdSection.includes('## §3 连续'))
ok('the later section appears after the earlier one',
  thirdSection.indexOf('## §3 连续') > thirdSection.indexOf('## §2 极限'))

/* ---------------------------------------------------------- printed types -- */

// The notebook kind is too coarse for the printed type: thm/lem/cor/prop/ax are
// all `theorem`. The projection must pass the source record's own `kind` through
// so a 引理 card does not print as 定理, and an exr guide card prints 习题.
const TYPED_SOURCE = {
  sections: [{ id: 's-1', number: '1', title: '类型', page: 1, order: 0 }],
  theorems: [
    { id: 'thm-exr-6', kind: 'exr', number: '6', title: '', page: 6, proofId: '' },
    { id: 'thm-lem-1.1', kind: 'lem', number: '1.1', title: '', page: 6, proofId: '' },
    { id: 'thm-cor-1.2', kind: 'cor', number: '1.2', title: '', page: 6, proofId: '' },
    { id: 'thm-prop-1.3', kind: 'prop', number: '1.3', title: '', page: 6, proofId: '' },
    { id: 'thm-ax-1.4', kind: 'ax', number: '1.4', title: '', page: 6, proofId: '' },
    { id: 'thm-thm-1.5', kind: 'thm', number: '1.5', title: '', page: 6, proofId: 'proof-thm-1.5' },
  ],
  proofs: [{ id: 'proof-thm-1.5', theoremId: 'thm-thm-1.5', steps: [{ n: 1, page: 6, text: '' }] }],
  figures: [],
  tables: [],
}
const typedGuide = fields => [block('guide-card', { fields })]
const typed = projectNoteMarkdown({
  cards: [
    card('thm-exr-6', 'exercise', typedGuide({ condition: '习题条件' })),
    card('thm-lem-1.1', 'theorem', typedGuide({ condition: '引理条件' })),
    card('thm-cor-1.2', 'theorem', typedGuide({ condition: '推论条件' })),
    card('thm-prop-1.3', 'theorem', typedGuide({ condition: '命题条件' })),
    card('thm-ax-1.4', 'theorem', typedGuide({ condition: '公理条件' })),
    card('thm-thm-1.5', 'theorem', typedGuide({ condition: '定理条件' })),
    card('proof-thm-1.5', 'theorem', typedGuide({ condition: '证明条件' })),
    card('step-thm-thm-1.5-1', 'theorem', typedGuide({ condition: '步骤条件' })),
  ],
}, TYPED_SOURCE, 'full')

ok('an exr guide card prints 习题 with its own headline',
  typed.includes('> [!习题] 习题 6 · 第 6 页'))
ok('a lem guide card prints 引理', typed.includes('> [!引理] 引理 1.1 · 第 6 页'))
ok('a cor guide card prints 推论', typed.includes('> [!推论] 推论 1.2 · 第 6 页'))
ok('a prop guide card prints 命题', typed.includes('> [!命题] 命题 1.3 · 第 6 页'))
ok('an ax guide card prints 公理', typed.includes('> [!公理] 公理 1.4 · 第 6 页'))
ok('a thm guide card still prints 定理', typed.includes('> [!定理] 定理 1.5 · 第 6 页'))
ok('a proof guide card falls back to 定理', typed.includes('> [!定理] 证明（定理 1.5） · 第 6 页'))
// A step is a fragment of the book's proof: 笔记里不给证明, so its card renders
// nowhere, not even as a 定理 card.
ok('a step guide card renders nothing', !typed.includes('步骤 1（定理 1.5）'), typed)

const unknownTyped = projectNoteMarkdown({
  cards: [card('thm-exr-9.9', 'exercise', typedGuide({ condition: '未知习题条件' }), {
    title: '未知习题卡', page: 9,
  })],
}, TYPED_SOURCE, 'full')
ok('an unknown exercise card falls back to its own kind and title',
  unknownTyped.includes('> [!习题] 未知习题卡 · 第 9 页'))

/* --------------------------------------------------- the entry structure -- */

// The structure the product fixed on 2026-12-13: a chapter's note page is a
// main-line index plus 条目. Every 条目 opens with its **skeleton row** — the
// printed label and the source statement's first sentence, cut to 80 characters
// with the formulas kept — and then carries its blocks in one fixed order: the
// proof walkthrough (folded), the stuck point, the Q&A card, the exercise cards.
// An address with no content draws nothing: it keeps only an invisible anchor.
// One formula straddles the 80th character, one statement has no formula at all.
const MATH_CUT_STATEMENT = `${'甲'.repeat(76)}$x+y=z$。第二句不出现。`
const PLAIN_LONG_STATEMENT = `${'乙'.repeat(200)}。第二句不出现。`

const STRUCTURE_SOURCE = {
  sections: [{ id: 's-1', number: '1', title: '结构', page: 1, order: 0 }],
  theorems: [
    {
      id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '短句', page: 1,
      statement: '若 $a>0$ 则 $a+1>0$。第二句不出现。', proofId: 'proof-thm-1.1',
    },
    {
      id: 'thm-thm-1.2', kind: 'thm', number: '1.2', title: '长句', page: 1,
      statement: MATH_CUT_STATEMENT, proofId: '',
    },
    {
      id: 'thm-thm-1.3', kind: 'thm', number: '1.3', title: '纯长句', page: 1,
      statement: PLAIN_LONG_STATEMENT, proofId: '',
    },
  ],
  proofs: [{ id: 'proof-thm-1.1', theoremId: 'thm-thm-1.1', steps: [] }],
  figures: [],
  tables: [],
}

const structureCards = {
  format: 1,
  cards: [
    card('thm-thm-1.1', 'theorem', [
      block('exercise', { text: '习题结果' }),
      block('qa', { fields: { answer: '一句话答案' } }),
      block('guide-gap', { text: '卡住的地方' }),
      block('guide-derivation', { text: '推导过程' }),
      block('guide-card', { fields: { condition: '条件一', conclusion: '结论一' } }),
    ]),
  ],
}
const structureDocument = projectNoteDocument(structureCards, STRUCTURE_SOURCE, 'full')
const structure = structureDocument.markdown
/** The first index of a needle in the structured projection. */
function inStructure(needle) {
  return structure.indexOf(needle)
}

ok('an entry opens with its skeleton row',
  inStructure('> [!定理] 定理 1.1 短句') === inStructure('> [!'))
ok('the skeleton row prints the statement\'s first sentence with its math',
  structure.includes('> 若 $a>0$ 则 $a+1>0$。'))
ok('the statement\'s second sentence is not printed', !structure.includes('第二句不出现'))
ok('a guide-card rides inside the skeleton row instead of its own card',
  (structure.match(/> \[!定理\]/gu) ?? []).length === 1)

const skeletonBlock = structure.slice(inStructure('> [!定理]'), inStructure('> [!推导]-'))
ok('the skeleton carries the statement first, then the card fields, with no 白话 row',
  skeletonBlock.indexOf('若 $a>0$') < skeletonBlock.indexOf('**条件**')
  && skeletonBlock.indexOf('**条件**') < skeletonBlock.indexOf('**结论**')
  && !skeletonBlock.includes('白话'), skeletonBlock)
ok('the skeleton row and its fields are one blank quoted line apart',
  skeletonBlock.includes('若 $a>0$ 则 $a+1>0$。\n>\n> **条件**：条件一'), skeletonBlock)

// The long statements' entries have no card above, so they are only anchors
// there; one card at each is enough to see how the excerpt is cut.
const longDocument = projectNoteDocument({
  cards: [
    card('thm-thm-1.2', 'theorem', [block('guide-gap', { text: '长句缺口' })]),
    card('thm-thm-1.3', 'theorem', [block('guide-gap', { text: '纯长句缺口' })]),
  ],
}, STRUCTURE_SOURCE, 'full')
const mathCutLine = (longDocument.markdown.split('\n').find(line => line.startsWith('> 甲')) ?? '').slice(2)
const plainLongLine = (longDocument.markdown.split('\n').find(line => line.startsWith('> 乙')) ?? '').slice(2)
ok('a long statement is cut at 80 characters with an ellipsis',
  [...plainLongLine].length === 80 && plainLongLine.endsWith('…'),
  { length: [...plainLongLine].length, tail: plainLongLine.slice(-8) })
ok('the cut never leaves a formula open',
  mathCutLine !== '' && [...mathCutLine].length <= 80 && mathCutLine.endsWith('…') && !mathCutLine.includes('$'),
  { length: [...mathCutLine].length, tail: mathCutLine.slice(-8) })

ok('the entry keeps the fixed element order',
  inStructure('> **条件**：条件一') < inStructure('卡住的地方')
  && inStructure('卡住的地方') < inStructure('一句话答案')
  && inStructure('一句话答案') < inStructure('> [!锚] 定理 1.2'), structure)
// 2026-12-14: the derivation was the one folded callout and is retired. The only
// fold a note page has now is the example 条目 (one visible line plus the book's
// text below, see the example block). This document holds no example, so nothing
// here folds.
ok('the only fold a note page has is the example 条目: the derivation is retired',
  !structure.includes('> [!推导]') && !structure.includes('推导过程')
  && !/^> \[![^\]]+\]-/mu.test(structure), structure)

const anchorLine = structure.split('\n')
ok('a content-less address keeps only an invisible anchor',
  structure.includes('> [!锚] 定理 1.2 长句 · 第 1 页')
  && anchorLine[anchorLine.findIndex(line => line.startsWith('> [!锚] 定理 1.2')) + 1] === '', structure)
// Only cards make a proof render: this one carries none, so 证明（定理 1.1 短句）
// appears nowhere — not as a card and not as an anchor that would open an empty
// spot.
ok('a proof nobody wrote a card on renders nothing and is not anchored',
  !structure.includes('证明（定理 1.1 短句）'), structure)
same('the entries of the projection are the ones the index lists', structureDocument.toc, [
  { level: 1, label: '§1 结构', anchor: '1-结构' },
  { level: 2, label: '定理 1.1 短句', anchor: 'addr-thm-thm-1.1' },
])

const proofOnly = projectNoteMarkdown({
  cards: [card('proof-thm-1.1', 'theorem', [block('guide-gap', { text: '证明缺口' })])],
}, STRUCTURE_SOURCE, 'full')
ok('an entry whose only content sits on its proof still opens with the skeleton row',
  proofOnly.includes('> [!定理] 定理 1.1 短句 · 第 1 页\n> 若 $a>0$ 则 $a+1>0$。')
  && proofOnly.includes('> [!问题] 证明（定理 1.1 短句） · 第 1 页'), proofOnly)

/* ----------------------------------------------------------- determinism -- */

same('two full projections are byte-identical',
  projectNoteMarkdown(NOTEBOOK, SOURCE, { view: 'full' }), full)
same('two polished projections are byte-identical',
  projectNoteMarkdown(NOTEBOOK, SOURCE, { view: 'polished' }), polished)
same('a cloned input projects identically',
  projectNoteMarkdown(JSON.parse(JSON.stringify(NOTEBOOK)), JSON.parse(JSON.stringify(SOURCE)), { view: 'full' }), full)
ok('the projection ends in exactly one newline', full.endsWith('\n') && !full.endsWith('\n\n'))
ok('no notebook timestamp leaks', !full.includes('111222333'))
ok('no source timestamp leaks', !full.includes('987654321'))
ok('no update field leaks', !full.includes('updatedAt'))
ok('no ISO timestamp leaks', !/\d{4}-\d{2}-\d{2}/u.test(full))
ok('the polished view is the same call shape as full',
  projectNoteMarkdown(NOTEBOOK, SOURCE, 'polished') === polished)
ok('an unknown view falls back to full',
  projectNoteMarkdown(NOTEBOOK, SOURCE, { view: 'weird' }) === full)
ok('the default view is full',
  projectNoteMarkdown(NOTEBOOK, SOURCE) === full)

/* ------------------------------------------------------------- anchors -- */

const documentFull = projectNoteDocument(NOTEBOOK, SOURCE, { view: 'full' })
const documentPolished = projectNoteDocument(NOTEBOOK, SOURCE, { view: 'polished' })

same('the document keeps the Markdown byte-identical', documentFull.markdown, full)
same('projectNoteMarkdown is the document\'s Markdown half',
  projectNoteMarkdown(NOTEBOOK, SOURCE, { view: 'full' }), documentFull.markdown)
same('the empty state carries no callouts', projectNoteDocument(null, SOURCE).callouts, [])
same('a fully pruned polished notebook has no callouts',
  projectNoteDocument(allPruned, SOURCE, 'polished').callouts, [])

const tagCount = full.split('\n').filter(line => /^> \[![^\]]+\]/u.test(line)).length
same('one descriptor per rendered callout', documentFull.callouts.length, tagCount)
same('descriptors follow the render order',
  documentFull.callouts.slice(0, 3).map(item => item.address), ['s-1', 'thm-ex-1.1', 'fig-p2-1'])

const theoremCallout = documentFull.callouts.findIndex(item => item.address === 'thm-thm-2.1')
const theoremBlocks = NOTEBOOK.cards.find(item => item.address === 'thm-thm-2.1').blocks
// 2026-12-14: this card's second block was a derivation, retired, so the card now
// contributes exactly one descriptor — the skeleton row it owns.
same('a card whose second block was retired contributes one descriptor',
  documentFull.callouts.slice(theoremCallout, theoremCallout + 1),
  [
    { address: 'thm-thm-2.1', anchorId: true, block: theoremBlocks[0].id, hidden: false, link: '' },
  ])

// One theorem in one section: the entry renders its skeleton row, the empty
// block renders nothing, and the section's own address has no card, so it is
// the one invisible anchor.
const SINGLE_SOURCE = {
  sections: [{ id: 's-1', number: '1', title: '单节', page: 1, order: 0 }],
  theorems: [{ id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '唯一', page: 1, statement: '', proofId: '' }],
  proofs: [],
  figures: [],
  tables: [],
}
const skippedBlock = {
  cards: [card('thm-thm-1.1', 'theorem', [
    { type: 'guide-gap' },
    block('guide-card', { fields: { condition: '只此一块' } }),
  ])],
}
const skipped = projectNoteDocument(skippedBlock, SINGLE_SOURCE, { view: 'full' })
same('a block with nothing to show contributes no descriptor',
  skipped.callouts,
  [
    { address: 'thm-thm-1.1', anchorId: true, block: skippedBlock.cards[0].blocks[1].id, hidden: false, link: '' },
    { address: 's-1', anchorId: true, block: '', hidden: false, link: '' },
  ])
same('that block is absent from the Markdown too',
  skipped.markdown.split('> [!').length - 1, 2)
ok('the skeleton row still owns the entry anchor', skipped.markdown.includes('只此一块'))

const noAddressBlock = block('guide-gap', { text: '无地址' })
const badAddressBlock = block('guide-gap', { text: '坏地址' })
const goodAddressBlock = block('guide-gap', { text: '好地址' })
const badAddresses = projectNoteDocument({
  cards: [
    card('', 'guide', [noAddressBlock]),
    card('bad address!', 'guide', [badAddressBlock]),
    card('s-1', 'guide', [goodAddressBlock]),
  ],
}, SOURCE, { view: 'full' })
// §1 renders its own card, then anchors the two addresses of the section that
// stayed empty; the two unaddressable cards keep their slot under 未归类.
same('no-address and bad-address callouts keep their slot without an anchor',
  badAddresses.callouts,
  [
    { address: 's-1', anchorId: true, block: goodAddressBlock.id, hidden: false, link: '' },
    { address: 'thm-ex-1.1', anchorId: true, block: '', hidden: false, link: '' },
    { address: 'fig-p2-1', anchorId: true, block: '', hidden: false, link: '' },
    { address: '', anchorId: false, block: noAddressBlock.id, hidden: false, link: '' },
    { address: '', anchorId: false, block: badAddressBlock.id, hidden: false, link: '' },
  ])

const unknownBlock = block('guide-gap', { text: '源里没有的卡' })
const unknownSource = projectNoteDocument({
  cards: [card('thm-thm-9.9', 'theorem', [unknownBlock], { page: 9 })],
}, SOURCE, { view: 'full' })
same('a card absent from the source keeps its slot but gets no anchor address',
  unknownSource.callouts, [{ address: '', anchorId: false, block: unknownBlock.id, hidden: false, link: '' }])
ok('that card still renders under 未归类 with its address as the label',
  unknownSource.markdown.includes('## 未归类')
  && unknownSource.markdown.includes('> [!问题] thm-thm-9.9 · 第 9 页'))

same('two document projections are identical',
  projectNoteDocument(NOTEBOOK, SOURCE, { view: 'full' }), documentFull)
ok('polished drops the pruned card and keeps only its invisible anchor',
  !documentPolished.markdown.includes('隐藏的节二')
  && documentPolished.markdown.includes('> [!锚] §2 极限 · 第 5 页'))

/* ------------------------------------------------------------------ toc -- */

const tocFull = documentFull.toc
same('the main-line index lists the written sections and their 条目 in document order', tocFull, [
  { level: 1, label: '§1 集合', anchor: '1-集合' },
  { level: 2, label: '例 1.1 例子', anchor: 'addr-thm-ex-1.1' },
  { level: 1, label: '§2 极限', anchor: '2-极限' },
  { level: 2, label: '定理 2.1 基本定理', anchor: 'addr-thm-thm-2.1' },
  { level: 2, label: '定义 2.2', anchor: 'addr-thm-def-2.2' },
])
ok('a section with no note content is not an index entry, though its heading still renders',
  documentFull.markdown.includes('## §3 连续') && !tocFull.some(entry => entry.anchor === '3-连续'))
// An entry is listed as soon as it renders its skeleton row, whatever block
// types it carries: the row itself is the main-line item.
ok('a Q&A-only definition card is listed with its skeleton row',
  tocFull.some(entry => entry.anchor === 'addr-thm-def-2.2'))
// 2026-12-14: 习题 are listed by their 「习题一」 product row, never by an entry of
// their own — a stored exercise card is retired and leaves no row and no index.
ok('an exercise card is not listed and leaves no row',
  !tocFull.some(entry => entry.anchor === 'addr-thm-exr-3.1')
  && !full.includes('> [!习题] 习题 3.1'), tocFull)
ok('figure and table cards are not 条目',
  !tocFull.some(entry => entry.anchor === 'addr-fig-p2-1' || entry.anchor === 'addr-tbl-p6-1'))
ok('proof and step cards are not 条目',
  !tocFull.some(entry => entry.anchor.includes('proof-') || entry.anchor.includes('step-')))
ok('an invisible anchor is never an index entry',
  skipped.markdown.includes('> [!锚] §1 单节 · 第 1 页')
  && skipped.toc.some(entry => entry.anchor === 'addr-thm-thm-1.1')
  && !skipped.toc.some(entry => entry.anchor === 'addr-s-1'), skipped.toc)
ok('every TOC entry has a level, a label and an anchor',
  tocFull.every(entry => (entry.level === 1 || entry.level === 2) && entry.label !== '' && entry.anchor !== ''))
same('the polished TOC follows the polished sections', documentPolished.toc, tocFull)

const prunedReference = {
  cards: [card('thm-thm-2.1', 'theorem', [block('guide-card', { fields: { condition: '剪枝条件' } })], { hidden: true })],
}
same('the full TOC lists a pruned reference card whose block still renders',
  projectNoteDocument(prunedReference, SOURCE, 'full').toc, [
    { level: 1, label: '§2 极限', anchor: '2-极限' },
    { level: 2, label: '定理 2.1 基本定理', anchor: 'addr-thm-thm-2.1' },
  ])
same('a notebook whose only card was pruned projects the empty state in polished',
  projectNoteDocument(prunedReference, SOURCE, 'polished').toc, [])

const typedDocument = projectNoteDocument({
  cards: [
    card('thm-exr-6', 'exercise', typedGuide({ condition: '习题条件' })),
    card('thm-lem-1.1', 'theorem', typedGuide({ condition: '引理条件' })),
    card('thm-cor-1.2', 'theorem', typedGuide({ condition: '推论条件' })),
    card('thm-prop-1.3', 'theorem', typedGuide({ condition: '命题条件' })),
    card('thm-ax-1.4', 'theorem', typedGuide({ condition: '公理条件' })),
    card('thm-thm-1.5', 'theorem', typedGuide({ condition: '定理条件' })),
    card('proof-thm-1.5', 'theorem', typedGuide({ condition: '证明条件' })),
    card('step-thm-thm-1.5-1', 'theorem', typedGuide({ condition: '步骤条件' })),
  ],
}, TYPED_SOURCE, 'full')
same('every reference kind is listed with its printed label, proofs and steps are not', typedDocument.toc, [
  { level: 1, label: '§1 类型', anchor: '1-类型' },
  { level: 2, label: '引理 1.1', anchor: 'addr-thm-lem-1.1' },
  { level: 2, label: '推论 1.2', anchor: 'addr-thm-cor-1.2' },
  { level: 2, label: '命题 1.3', anchor: 'addr-thm-prop-1.3' },
  { level: 2, label: '公理 1.4', anchor: 'addr-thm-ax-1.4' },
  { level: 2, label: '定理 1.5', anchor: 'addr-thm-thm-1.5' },
  // 2026-12-14: 习题 close their section, whatever page they sit on.
  { level: 2, label: '习题 6', anchor: 'addr-thm-exr-6' },
])
same('a card under 未归类 is not a TOC entry, and no empty section is either', unknownSource.toc, [])
same('a source-less reference card is not a TOC entry',
  projectNoteDocument({
    cards: [card('thm-thm-9.9', 'theorem', [block('guide-card', { fields: { condition: '无源' } })], { page: 9 })],
  }, SOURCE, 'full').toc, [])

const orphanSource = {
  sections: [{ id: 's-1', number: '1', title: '集合', page: 1, order: 0 }],
  theorems: [{ id: 'thm-thm-9.1', kind: 'thm', number: '9.1', title: '孤儿定理', page: 0, proofId: '' }],
  proofs: [],
  figures: [],
  tables: [],
}
const orphanDocument = projectNoteDocument({
  cards: [card('thm-thm-9.1', 'theorem', [block('guide-card', { fields: { condition: '孤儿条件' } })])],
}, orphanSource, 'full')
same('a known reference card rendered under 未归类 is not a TOC entry', orphanDocument.toc, [])
ok('that card still renders under 未归类',
  orphanDocument.markdown.includes('## 未归类') && orphanDocument.markdown.includes('孤儿定理'))
same('a sectionless projection has no TOC',
  projectNoteDocument({
    cards: [card('thm-thm-2.1', 'theorem', [block('guide-card', { fields: { condition: '无节条件' } })])],
  }, { ...SOURCE, sections: [] }, 'full').toc, [])
// 2026-12-14: a card that only held a derivation is retired content, so the entry
// is as unwritten as one with no card at all — no row, no index entry.
same('a derivation-only theorem card leaves no entry',
  projectNoteDocument({
    cards: [card('thm-thm-2.1', 'theorem', [block('guide-derivation', { text: '只有推导' })])],
  }, SOURCE, 'full').toc, [])
same('a gap-only theorem card keeps its skeleton entry',
  projectNoteDocument({
    cards: [card('thm-thm-2.1', 'theorem', [block('guide-gap', { text: '只有缺口' })])],
  }, SOURCE, 'full').toc, [
    { level: 1, label: '§2 极限', anchor: '2-极限' },
    { level: 2, label: '定理 2.1 基本定理', anchor: 'addr-thm-thm-2.1' },
  ])

const slugSource = {
  sections: [
    { id: 's-a', number: '', title: '笔记', page: 1, order: 0 },
    { id: 's-b', number: '', title: '同名', page: 1, order: 1 },
    { id: 's-c', number: '', title: '同名', page: 1, order: 2 },
  ],
  theorems: [],
  proofs: [],
  figures: [],
  tables: [],
}
const slugDocument = projectNoteDocument({
  cards: [
    card('s-a', 'guide', [block('guide-gap', { text: '第一节' })]),
    card('s-b', 'guide', [block('guide-gap', { text: '第二节' })]),
    card('s-c', 'guide', [block('guide-gap', { text: '第三节' })]),
  ],
}, slugSource, 'full')
same('section anchors reserve the fixed h1 slug and dedupe repeated labels', slugDocument.toc, [
  { level: 1, label: '笔记', anchor: '笔记-2' },
  { level: 1, label: '同名', anchor: '同名' },
  { level: 1, label: '同名', anchor: '同名-2' },
])

const manyTheorems = []
const manyCards = []
for (let index = 1; index <= 205; index += 1) {
  manyTheorems.push({
    id: `thm-thm-1.${index}`, kind: 'thm', number: `1.${index}`, title: '', page: 1, proofId: '',
  })
  manyCards.push(card(`thm-thm-1.${index}`, 'theorem', [block('guide-card', { fields: { condition: `条件 ${index}` } })]))
}
const manySource = {
  sections: [{ id: 's-1', number: '1', title: '多', page: 1, order: 0 }],
  theorems: manyTheorems,
  proofs: [],
  figures: [],
  tables: [],
}
const manyDocument = projectNoteDocument({ cards: manyCards }, manySource, 'full')
same('the TOC is capped at 200 entries', manyDocument.toc.length, 200)
same('the cap keeps document order and truncates the tail', [
  manyDocument.toc[0], manyDocument.toc[1], manyDocument.toc[199],
], [
  { level: 1, label: '§1 多', anchor: '1-多' },
  { level: 2, label: '定理 1.1', anchor: 'addr-thm-thm-1.1' },
  { level: 2, label: '定理 1.199', anchor: 'addr-thm-thm-1.199' },
])
ok('the TOC limit is never written into the Markdown',
  !manyDocument.markdown.includes('共 200') && !manyDocument.markdown.includes('目录'))

same('the empty state carries no TOC', projectNoteDocument(null, SOURCE).toc, [])
same('a fully pruned polished notebook has no TOC',
  projectNoteDocument(allPruned, SOURCE, 'polished').toc, [])

/* --------------------------------- written sections only, empty ones -- */
{
  // 2026-12-13: the index lists only the sections that actually render
  // something. A section with no note content still renders its `##` heading —
  // the chapter keeps the book's structure — but a jump to an empty page is
  // not an index entry (the boss's 目录里不要什么有的没的都堆进来).
  const THREE = {
    sections: [
      { id: 's-1', number: '1', title: '已写', page: 1, order: 0 },
      { id: 's-2', number: '2', title: '未写', page: 5, order: 1 },
      { id: 's-3', number: '3', title: '也未写', page: 9, order: 2 },
    ],
    theorems: [{ id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '唯一', page: 1, proofId: '' }],
    proofs: [],
    figures: [],
    tables: [],
  }
  const written = projectNoteDocument({
    cards: [card('thm-thm-1.1', 'theorem', [block('guide-gap', { text: '唯一的缺口' })])],
  }, THREE, 'full')
  same('the index lists the written section only', written.toc, [
    { level: 1, label: '§1 已写', anchor: '1-已写' },
    { level: 2, label: '定理 1.1 唯一', anchor: 'addr-thm-thm-1.1' },
  ])
  ok('an unwritten section keeps its heading and stays out of the index',
    written.markdown.includes('## §2 未写') && !written.markdown.includes('待写')
    && !written.toc.some(entry => entry.anchor === '2-未写'), written.markdown)
  ok('an unwritten section renders nothing but its heading',
    written.markdown.slice(written.markdown.indexOf('## §2 未写')).trim()
    === '## §2 未写\n\n## §3 也未写', written.markdown.slice(written.markdown.indexOf('## §2 未写')))
  ok('an unwritten section adds no invisible anchor',
    !written.markdown.includes('§2 未写 · 第 5 页') && written.markdown.includes('> [!锚] §1 已写 · 第 1 页'))
  // A section renders once and is published once: the render that decides
  // whether it is a placeholder must not double its callouts or index entries.
  const writtenTags = written.markdown.split('\n').filter(line => /^> \[![^\]]+\]/u.test(line)).length
  same('a written section describes each rendered callout exactly once',
    written.callouts.length, writtenTags)
  same('a written section renders its heading once',
    written.markdown.split('## §1 已写').length - 1, 1)
  same('a written section has one index entry',
    written.toc.filter(entry => entry.anchor === '1-已写').length, 1)

  // The same section with its only card pruned away in the 精品 view is written
  // nowhere: it keeps the heading but leaves the index, exactly like a source
  // section that never had a note.
  const prunedCards = [
    card('thm-thm-1.1', 'theorem', [block('guide-gap', { text: '定理缺口' })]),
    card('s-2', 'guide', [block('guide-gap', { text: '写在第二节的卡' })], { hidden: true }),
  ]
  const pruned = projectNoteDocument({
    cards: prunedCards,
  }, THREE, 'polished')
  same('a section whose only card was pruned leaves the polished index', pruned.toc, [
    { level: 1, label: '§1 已写', anchor: '1-已写' },
    { level: 2, label: '定理 1.1 唯一', anchor: 'addr-thm-thm-1.1' },
  ])
  ok('the full view keeps that section written',
    projectNoteDocument({ cards: prunedCards }, THREE, 'full').toc[2].label === '§2 未写')
  ok('that section keeps its heading and loses only its pruned content',
    pruned.markdown.includes('## §2 未写') && !pruned.markdown.includes('写在第二节的卡'), pruned.markdown)

  // `## 未归类` closes the section context: a card the source cannot place must
  // not hang under the last section now that every section is listed.
  const misplaced = projectNoteDocument({
    cards: [card('thm-thm-9.9', 'theorem', [block('guide-gap', { text: '无源卡' })], { page: 9 })],
  }, THREE, 'full')
  ok('a card under 未归类 is no level-2 entry even when every section is listed',
    misplaced.toc.every(entry => entry.level === 1), misplaced.toc)
}

/* --------------------------------------------------- the skeleton row -- */
{
  // 2026-12-13: 定理直接给原文就行了. The skeleton is one line — the statement as
  // the book wrote it — and a Chinese book prints no 白话 row, so the guide
  // card's `conclusion` is not the row (it *was* that row). It becomes the row
  // only when the statement is English; otherwise it is a labelled field.
  const PLAIN_SOURCE = {
    sections: [{ id: 's-1', number: '1', title: '白话', page: 1, order: 0 }],
    theorems: [
      { id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '有结论', page: 1, statement: '若 A 则 B。', proofId: '' },
      { id: 'thm-thm-1.2', kind: 'thm', number: '1.2', title: '无结论', page: 2, statement: '若 C 则 D。', proofId: '' },
      { id: 'thm-thm-1.3', kind: 'thm', number: '1.3', title: '长结论', page: 3, statement: '若 E 则 F。', proofId: '' },
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  const plainDocument = projectNoteDocument({
    cards: [
      card('thm-thm-1.1', 'theorem', [block('guide-card', { fields: { conclusion: '大白话结论' } })]),
      card('thm-thm-1.2', 'theorem', [block('guide-card', { fields: { condition: '只写条件' } })]),
      card('thm-thm-1.3', 'theorem', [block('guide-card', { fields: { conclusion: '丙'.repeat(150) } })]),
    ],
  }, PLAIN_SOURCE, 'full')
  ok('a Chinese entry prints the statement and no 白话 row at all',
    plainDocument.markdown.includes('> [!定理] 定理 1.1 有结论 · 第 1 页\n> 若 A 则 B。'), plainDocument.markdown)
  ok('the projection never writes a 白话 label',
    !plainDocument.markdown.includes('白话：'), plainDocument.markdown)
  ok('a Chinese entry prints the guide card\'s conclusion as a field after the row',
    plainDocument.markdown.includes('> 若 A 则 B。\n>\n> **结论**：大白话结论'),
    plainDocument.markdown)
  ok('the conclusion is printed once, and not as the row',
    plainDocument.markdown.split('大白话结论').length - 1 === 1
    && !plainDocument.markdown.includes('> 大白话结论'), plainDocument.markdown)
  ok('a long conclusion is not truncated into the field',
    plainDocument.markdown.includes(`**结论**：${'丙'.repeat(150)}`), plainDocument.markdown)
  const noConclusion = plainDocument.markdown.slice(
    plainDocument.markdown.indexOf('> [!定理] 定理 1.2'),
    plainDocument.markdown.indexOf('> [!定理] 定理 1.3'))
  ok('a card without a conclusion gains no 结论 line',
    noConclusion.includes('**条件**：只写条件') && !noConclusion.includes('**结论**'), noConclusion)

  // A bare `**` or a lone `.` left over from a bold label (`**Example.** When…`)
  // must not reach the row; an emphasis mark inside a formula stays.
  const markedSource = {
    ...PLAIN_SOURCE,
    theorems: [
      {
        id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '裸星',
        page: 1, statement: '** When $G$ is finite the module is induced.', proofId: '',
      },
      {
        id: 'thm-thm-1.2', kind: 'thm', number: '1.2', title: '裸点',
        page: 2, statement: '. If $a>0$, then $a+1>0$.', proofId: '',
      },
      {
        id: 'thm-thm-1.3', kind: 'thm', number: '1.3', title: '式内星',
        page: 3, statement: '若 $A^{**}$ 则 $B$。', proofId: '',
      },
    ],
  }
  const marked = projectNoteMarkdown({
    cards: [
      card('thm-thm-1.1', 'theorem', [block('guide-gap', { text: '裸星缺口' })]),
      card('thm-thm-1.2', 'theorem', [block('guide-gap', { text: '裸点缺口' })]),
      card('thm-thm-1.3', 'theorem', [block('guide-gap', { text: '式内星缺口' })]),
    ],
  }, markedSource, 'full')
  ok('a bare emphasis mark at the statement head is not printed',
    marked.includes('> When $G$ is finite the module is induced.') && !marked.includes('> ** When'), marked)
  ok('a lone leading period is skipped instead of becoming the row',
    marked.includes('> If $a>0$, then $a+1>0$.') && !marked.includes('\n> .\n'), marked)
  ok('an emphasis mark inside the statement is kept',
    marked.includes('$A^{**}$') && !marked.includes('若 $A$ 则'), marked)

  const markedEnglish = projectNoteMarkdown({
    cards: [card('thm-thm-1.1', 'theorem', [
      block('guide-card', { fields: { conclusion: '有限群时它是单项的。' } }),
    ])],
  }, {
    ...PLAIN_SOURCE,
    theorems: [{
      id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '带点英文',
      page: 1, statement: '.** When $G$ is finite, $V$ is monomial.', proofId: '',
    }],
  }, 'full')
  ok('a leading label mark does not stop an English statement from using its conclusion',
    markedEnglish.includes('有限群时它是单项的。') && !markedEnglish.includes('When $G$ is finite'),
    markedEnglish)

  // The statement row is the book's own words: only a lead-in label goes, never a
  // symbol or a condition.
  const leadIn = projectNoteMarkdown({
    cards: [card('thm-thm-1.1', 'theorem', [block('guide-gap', { text: '缺口' })])],
  }, {
    ...PLAIN_SOURCE,
    theorems: [{
      id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '带引导词',
      page: 1, statement: '证明：由 $a>0$ 得 $a+1>0$。', proofId: '',
    }],
  }, 'full')
  ok('a lead-in label is dropped from the statement row',
    leadIn.includes('> 由 $a>0$ 得 $a+1>0$。'), leadIn)
  const condition = projectNoteMarkdown({
    cards: [card('thm-thm-1.1', 'theorem', [block('guide-gap', { text: '缺口' })])],
  }, {
    ...PLAIN_SOURCE,
    theorems: [{
      id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '带条件',
      page: 1, statement: '设 $x>0$，则 $x+1>0$。', proofId: '',
    }],
  }, 'full')
  ok('a condition that opens the statement is kept as written',
    condition.includes('> 设 $x>0$，则 $x+1>0$。'), condition)
  ok('a single-row skeleton ends without a hard break',
    !condition.includes('。\\\n'), condition)
}

/* -------------------------------------------- the quoted card (2026-12-13) -- */
{
  // 2026-12-13: 定理/定义卡的正文就是书上原文. The model writes a 4–8 字 `name`
  // and copies the statement into `text` — paragraphs kept, key places bold —
  // so the page prints the whole statement and no 条件/结论 rows. A card from
  // before the field keeps the old row and its four labelled fields.
  const QUOTE_TEXT = '设 $F$ 是一个域。若 $F$ 没有真子域，则称 $F$ 为**素域**。'
    + '\n\n每个域都含唯一一个素域：$\\mathbb{Q}$ 或 $\\mathbb{F}_p$。'
  const QUOTE_SOURCE = {
    sections: [{ id: 's-1', number: '1', title: '素域', page: 1, order: 0 }],
    theorems: [
      { id: 'thm-def-1.1', kind: 'def', number: '1.1', title: '', page: 1, statement: '设 $F$ 是一个域。', proofId: '' },
      { id: 'thm-thm-1.2', kind: 'thm', number: '1.2', title: '基本定理', page: 2, statement: '若 $A$ 则 $B$。', proofId: '' },
      { id: 'thm-thm-1.3', kind: 'thm', number: '1.3', title: '', page: 3, statement: '若 $C$ 则 $D$。', proofId: '' },
      { id: 'thm-thm-1.4', kind: 'thm', number: '1.4', title: '', page: 4, statement: '若 $E$ 则 $F$。', proofId: '' },
      { id: 'thm-weird-1', kind: 'weird', number: '', title: '', page: 5, statement: '无标签陈述。', proofId: '' },
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  const quoteGuide = block('guide-card', { fields: { name: '素域' }, text: QUOTE_TEXT })
  const quoteDocument = projectNoteDocument({
    cards: [
      card('thm-def-1.1', 'definition', [quoteGuide]),
      card('thm-thm-1.2', 'theorem', [block('guide-card', {
        fields: { name: '基本定理', condition: '条件二' },
      })]),
      card('thm-thm-1.3', 'theorem', [block('guide-card', {
        fields: { name: '甲'.repeat(30), condition: '条件三' },
      })]),
      card('thm-thm-1.4', 'theorem', [block('guide-card', {
        fields: { name: '素[域]', condition: '条件四' },
      })]),
      card('thm-weird-1', 'theorem', [block('guide-card', {
        fields: { name: '无名定理', condition: '条件五' },
      })]),
    ],
  }, QUOTE_SOURCE, 'full')
  const quoteMarkdown = quoteDocument.markdown
  const quoteCallout = quoteMarkdown.slice(
    quoteMarkdown.indexOf('> [!定义]'),
    quoteMarkdown.indexOf('> [!定理] 定理 1.2'),
  )
  ok('a quoted card prints the whole statement, paragraph for paragraph in one callout',
    quoteCallout.includes('> [!定义] 定义 1.1 素域 · 第 1 页')
    && quoteCallout.includes('> 设 $F$ 是一个域。若 $F$ 没有真子域，则称 $F$ 为**素域**。\n>\n> '
      + '每个域都含唯一一个素域：$\\mathbb{Q}$ 或 $\\mathbb{F}_p$。'), quoteCallout)
  ok('the quoted body keeps its bold and prints no 条件/结论 rows',
    quoteCallout.includes('**素域**')
    && !quoteCallout.includes('**条件**') && !quoteCallout.includes('**结论**')
    && !quoteCallout.includes('条件：') && !quoteCallout.includes('结论：'), quoteCallout)
  same('the quoted card still describes exactly one callout',
    quoteDocument.callouts.filter(item => item.address === 'thm-def-1.1'),
    [{ address: 'thm-def-1.1', anchorId: true, block: quoteGuide.id, hidden: false, link: '' }])

  // The name belongs to the 条目: the headline and the index print
  // 「定义 1.1 素域」, and a source title that already holds the name is not
  // printed twice; a long name is cut to 24 characters; a bracket is rewritten
  // so it cannot break the callout tag; an entry with no label of its own gets
  // the name alone, with no leading space.
  const longNameLabel = `定理 1.3 ${'甲'.repeat(24)}`
  same('the index prints the short name in the card label, once', quoteDocument.toc, [
    { level: 1, label: '§1 素域', anchor: '1-素域' },
    { level: 2, label: '定义 1.1 素域', anchor: 'addr-thm-def-1.1' },
    { level: 2, label: '定理 1.2 基本定理', anchor: 'addr-thm-thm-1.2' },
    { level: 2, label: longNameLabel, anchor: 'addr-thm-thm-1.3' },
    { level: 2, label: '定理 1.4 素[域]', anchor: 'addr-thm-thm-1.4' },
  ])
  ok('a name the source title already carries is not printed twice',
    (quoteMarkdown.match(/定理 1\.2 基本定理/gu) ?? []).length === 1, quoteMarkdown)
  ok('a name longer than 24 characters is cut',
    quoteMarkdown.includes(`> [!定理] ${longNameLabel} · 第 3 页`)
    && !quoteMarkdown.includes('甲'.repeat(25)), quoteMarkdown)
  ok('a bracket in the name cannot break the callout tag',
    quoteMarkdown.includes('> [!定理] 定理 1.4 素［域］ · 第 4 页'), quoteMarkdown)
  ok('an entry with no label of its own prints the name without a leading space',
    quoteMarkdown.includes('> [!定理] 无名定理 · 第 5 页')
    && !quoteMarkdown.includes('> [!定理]  无名定理'), quoteMarkdown)

  // A card written before `name`/`text` renders exactly as it always did.
  const LEGACY_SOURCE = {
    sections: [{ id: 's-1', number: '1', title: '旧卡', page: 1, order: 0 }],
    theorems: [{
      id: 'thm-thm-4.1.1', kind: 'thm', number: '4.1.1', title: '', page: 1,
      statement: '旧的陈述。', proofId: '',
    }],
    proofs: [],
    figures: [],
    tables: [],
  }
  const legacyDocument = projectNoteDocument({
    cards: [card('thm-thm-4.1.1', 'theorem', [block('guide-card', {
      fields: { condition: '旧条件', conclusion: '旧结论', trigger: '旧触发', example: '旧最小对象' },
    })])],
  }, LEGACY_SOURCE, 'full')
  ok('a legacy card keeps 定理 4.1.1 · 第 1 页 and its four field rows',
    legacyDocument.markdown.includes('> [!定理] 定理 4.1.1 · 第 1 页\n> 旧的陈述。\n>\n> **条件**：旧条件'
      + '\n>\n> **结论**：旧结论\n>\n> **触发**：旧触发\n>\n> **最小对象**：旧最小对象'),
    legacyDocument.markdown)
  same('a legacy card still describes exactly one callout for its entry',
    legacyDocument.callouts.filter(item => item.address === 'thm-thm-4.1.1').length, 1)
}

/* ------------------------------------------------ the document language -- */
{
  // The note page's words follow the book, not the UI locale (2026-12-13): an
  // English chapter prints `Theorem 1.1 …` in the card headline and the TOC,
  // while every Chinese assertion above stays byte-identical.
  const EN_SOURCE = {
    format: 1,
    sections: [{ id: 's-1', number: '1', title: 'Groups', page: 1, order: 0 }],
    theorems: [{
      id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: 'Group axioms',
      page: 1, statement: 'A group is a set with an associative operation.', proofId: '',
    }],
    proofs: [],
    figures: [],
    tables: [],
  }
  const EN_NOTEBOOK = {
    format: 1,
    cards: [card('thm-thm-1.1', 'theorem', [block('guide-card', { fields: { condition: 'closure' } })])],
  }
  const enDocument = projectNoteDocument(EN_NOTEBOOK, EN_SOURCE)
  ok('the English chapter is judged from its own titles',
    noteDocumentLang(EN_SOURCE) === 'en' && noteDocumentLang(SOURCE) === 'zh',
    { en: noteDocumentLang(EN_SOURCE), zh: noteDocumentLang(SOURCE) })
  ok('an English chapter prints its card label in English',
    enDocument.markdown.includes('> [!定理] Theorem 1.1 Group axioms · 第 1 页'), enDocument.markdown)
  // 英文的给中文：an English statement is replaced by the guide card's own Chinese
  // conclusion, because the reader can click back to the original. A card with no
  // conclusion keeps the statement — nothing is invented.
  ok('an English statement without a conclusion keeps its original text',
    enDocument.markdown.includes('> A group is a set with an associative operation.'), enDocument.markdown)
  const enConcluded = projectNoteDocument({
    format: 1,
    cards: [card('thm-thm-1.1', 'theorem', [
      block('guide-card', { fields: { condition: 'closure', conclusion: '群是带结合运算的集合。' } }),
    ])],
  }, EN_SOURCE)
  ok('an English statement with a conclusion prints the Chinese conclusion as its row',
    enConcluded.markdown.includes('> [!定理] Theorem 1.1 Group axioms · 第 1 页\n> 群是带结合运算的集合。'),
    enConcluded.markdown)
  ok('that entry does not print the English statement again',
    !enConcluded.markdown.includes('A group is a set'), enConcluded.markdown)
  ok('the conclusion appears once, as the row, never as a field',
    enConcluded.markdown.split('群是带结合运算的集合。').length - 1 === 1
    && !enConcluded.markdown.includes('**结论**'), enConcluded.markdown)
  same('its TOC label follows the document language', enDocument.toc, [
    { level: 1, label: '§1 Groups', anchor: '1-groups' },
    { level: 2, label: 'Theorem 1.1 Group axioms', anchor: 'addr-thm-thm-1.1' },
  ])
  same('a chapter with no language evidence keeps the Chinese labels',
    noteDocumentLang({ sections: [{ title: '§1' }], theorems: [] }) === '' ? 'unchanged' : 'changed', 'unchanged')
}

/* ------------------------------------------- block pruning and link cards -- */
{
  // N2b: `hiddenBlockIds` is the block axis of pruning, and the two views read
  // it differently. `full` keeps a hidden block and marks it; `polished` skips
  // it, keeps a 条目 whose 导读 content was all hidden (the row is the anchor,
  // and the excerpt is book text), and drops a 条目 whose note content was all
  // hidden 答疑/习题.
  const PRUNE_SOURCE = {
    format: 1,
    sections: [{ id: 's-1', number: '1', title: '一节', page: 1, order: 0 }],
    theorems: [
      {
        id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '带导读',
        page: 1, statement: '若 A 则 B。', proofId: '',
      },
      { id: 'thm-thm-1.2', kind: 'thm', number: '1.2', title: '只有答疑', page: 2, statement: '', proofId: '' },
      { id: 'thm-exr-1.3', kind: 'exr', number: '1.3', title: '练习一', page: 3, statement: '', proofId: '' },
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  const guideBlock = block('guide-card', { fields: { condition: '导读条件' } })
  const qaBlock = block('qa', { fields: { answer: '答疑一句话' } })
  const exerciseLink = block('exercise', { title: '习题 1.3 的超链', text: '习题正文', link: '习题 1.3 · 解答' })
  const exercisePlain = block('exercise', { text: '普通习题正文' })
  const at = 1_768_000_000_500
  const pruneNotebook = {
    format: 1,
    cards: [
      card('thm-thm-1.1', 'theorem', [guideBlock]),
      card('thm-thm-1.2', 'theorem', [qaBlock]),
      card('thm-exr-1.3', 'exercise', [exerciseLink, exercisePlain]),
    ],
    prune: [
      { cardId: 'card-thm-thm-1.1', blockId: guideBlock.id, at, action: 'hide' },
      { cardId: 'card-thm-thm-1.2', blockId: qaBlock.id, at, action: 'hide' },
    ],
  }
  const pruneFull = projectNoteDocument(pruneNotebook, PRUNE_SOURCE, 'full')
  const prunePolished = projectNoteDocument(pruneNotebook, PRUNE_SOURCE, 'polished')

  // Full: every block is still rendered, dimmed by the page, and its descriptor
  // names the block so the card can draw 恢复 instead of 隐.
  const hiddenGuide = pruneFull.callouts.find(item => item.block === guideBlock.id)
  ok('full keeps a hidden block and reports it hidden',
    pruneFull.markdown.includes('导读条件') && hiddenGuide !== undefined && hiddenGuide.hidden === true,
    hiddenGuide)
  ok('full reports the visible blocks of the same address as visible',
    pruneFull.callouts.filter(item => item.address === 'thm-exr-1.3')
      .every(item => item.hidden === false))
  same('the skeleton row names the one guide block it renders', [
    hiddenGuide.address, hiddenGuide.anchorId,
  ], ['thm-thm-1.1', true])

  // Polished, case 1: all 导读 hidden → the row stays, its body does not.
  ok('polished keeps the skeleton row of an address whose 导读 block was hidden',
    prunePolished.markdown.includes('> [!定理] 定理 1.1 带导读 · 第 1 页'),
    prunePolished.markdown)
  ok('that retained row shows the statement excerpt and not the hidden body',
    prunePolished.markdown.includes('若 A 则 B。') && !prunePolished.markdown.includes('导读条件'))
  ok('the retained row keeps its anchor and its index entry',
    prunePolished.callouts.some(item => item.address === 'thm-thm-1.1' && item.anchorId === true)
    && prunePolished.toc.some(entry => entry.anchor === 'addr-thm-thm-1.1'))

  // Polished, case 2: all 答疑/习题 hidden and nothing else → the entry goes.
  ok('polished drops an address whose only block was a hidden Q&A card',
    !prunePolished.markdown.includes('> [!定理] 定理 1.2 只有答疑')
    && !prunePolished.markdown.includes('答疑一句话'),
    prunePolished.markdown)
  ok('the dropped address keeps no descriptor and no index entry',
    prunePolished.callouts.filter(item => item.address === 'thm-thm-1.2').every(item => item.block === '')
    && !prunePolished.toc.some(entry => entry.anchor === 'addr-thm-thm-1.2'))
  ok('the dropped address still owns its invisible anchor',
    prunePolished.markdown.includes('> [!锚] 定理 1.2 只有答疑 · 第 2 页'), prunePolished.markdown)
  // Polished, case 3: a stored exercise card prints nothing at all any more —
  // 习题 live on their 「习题一」 product page (2026-12-14).
  ok('a visible exercise card renders nothing (retired)',
    !prunePolished.markdown.includes('> [!解]') && !prunePolished.markdown.includes('普通习题正文'),
    prunePolished.markdown)
  ok('the polished projection never marks a block hidden',
    prunePolished.callouts.every(item => item.hidden === false)
    && !prunePolished.markdown.includes('已剪枝'))

  // A linked exercise card is retired with the type: neither the linked nor the
  // plain form prints, and no descriptor carries the old stem.
  ok('neither a linked nor a plain exercise card prints, and no stem survives',
    !pruneFull.markdown.includes('> [!解]') && !pruneFull.markdown.includes('习题正文')
    && pruneFull.callouts.every(item => item.link === ''), pruneFull.markdown)
  ok('an exercise card contributes no row at all',
    !projectNoteDocument({
      format: 1,
      cards: [card('thm-exr-1.3', 'exercise', [block('exercise', { text: '只有习题卡' })])],
    }, PRUNE_SOURCE, 'full').markdown.includes('习题 1.3'), 'retired cards leave no row')
  ok('block pruning never leaks a clock or a file into the page',
    !pruneFull.markdown.includes(String(at)) && !pruneFull.markdown.includes('prune')
    && pruneFull.markdown === projectNoteDocument(pruneNotebook, PRUNE_SOURCE, 'full').markdown)
}

/* ----------------------------- the grouped exercise page (2026-12-13) -- */
{
  // A produced 习题四 covers seven problems of this chapter. Those addresses no
  // longer render one card each and are not laid out in the index one by one:
  // the group prints **one** link row where its first problem sits, and that row
  // is both the index entry and the page's way into the product
  // (`> [!习题] 习题四 · 第 7 页` / `> 打开《习题四 解答》`).
  const EXR_IDS = [
    'thm-exr-1-s4.4',
    'thm-exr-2-s4.4',
    'thm-exr-3-s4.4',
    'thm-exr-4-s4.4',
    'thm-exr-5-s4.4',
    'thm-exr-6-s4.4',
    'thm-exr-7x',
  ]
  const GROUP_STEM = '代数学基础 第四章 习题四 解答'
  const GROUP_SOURCE = {
    format: 1,
    sections: [
      { id: 's-1', number: '1', title: '集合', page: 1, order: 0 },
      { id: 's-4', number: '4', title: '习题课', page: 6, order: 1 },
    ],
    theorems: [
      {
        id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '基本定理',
        page: 2, statement: '若 A 则 B。', proofId: '',
      },
      ...EXR_IDS.map((id, index) => ({
        id, kind: 'exr', number: `${index + 1}`, title: '', page: 7, statement: '', proofId: '',
      })),
      { id: 'thm-exr-9-s5.1', kind: 'exr', number: '9', title: '没做的题', page: 9, statement: '', proofId: '' },
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  const coveredLink = block('exercise', { title: '习题 1', text: '', link: GROUP_STEM })
  const coveredAnswer = block('exercise', { text: '被覆盖题正文' })
  const coveredQa = block('qa', { fields: { question: '读者疑问', answer: '读者回答' } })
  const uncoveredAnswer = block('exercise', { text: '未覆盖习题正文' })
  const groupNotebook = {
    format: 1,
    cards: [
      card('thm-thm-1.1', 'theorem', [block('guide-card', { fields: { condition: '定理条件' } })]),
      // The first covered problem: the reader's own Q&A card still prints.
      card(EXR_IDS[0], 'exercise', [coveredLink, coveredQa]),
      // Another covered problem: its exercise block is the product's, so the
      // group row stands for it.
      card(EXR_IDS[1], 'exercise', [coveredAnswer]),
      // A problem no product covers keeps the old per-problem rendering.
      card('thm-exr-9-s5.1', 'exercise', [uncoveredAnswer]),
    ],
  }
  const exercises = [{ stem: GROUP_STEM, label: '习题四', addresses: EXR_IDS }]
  const grouped = projectNoteDocument(groupNotebook, GROUP_SOURCE, { view: 'full', exercises })
  const ungrouped = projectNoteDocument(groupNotebook, GROUP_SOURCE, { view: 'full' })

  // 2026-12-14: exercise cards are retired, so a problem's own card prints
  // nothing; the reader's Q&A card at that address still prints.
  ok('without the exercises option a retired exercise card prints nothing',
    !ungrouped.markdown.includes('> [!解]')
    && !ungrouped.markdown.includes('被覆盖题正文')
    && !ungrouped.markdown.includes('未覆盖习题正文')
    && ungrouped.markdown.includes('读者疑问'), ungrouped.markdown)
  ok('an empty exercises list is exactly the old projection',
    projectNoteDocument(groupNotebook, GROUP_SOURCE, { view: 'full', exercises: [] }).markdown === ungrouped.markdown)

  const groupRows = grouped.markdown.split('> [!习题] 习题四').length - 1
  same('a covered group prints one row for all its problems', groupRows, 1)
  ok('the row names the group and its first problem\'s page',
    grouped.markdown.includes('> [!习题] 习题四 · 第 7 页\n> 本节有 7 道习题 · 打开《习题四 解答》'), grouped.markdown)
  ok('no covered problem prints its own entry or its exercise body',
    !grouped.markdown.includes('> [!解] 习题 1')
    && !grouped.markdown.includes('被覆盖题正文'), grouped.markdown)
  ok('an uncovered exercise keeps no per-problem row, only its invisible anchor',
    !grouped.markdown.includes('> [!解]')
    && !grouped.markdown.includes('未覆盖习题正文')
    && grouped.markdown.includes('> [!锚] 习题 9 没做的题 · 第 9 页'), grouped.markdown)
  // A card the reader wrote at a covered address is not the exercise entry: its
  // Q&A blocks still render, under that problem's own label.
  ok('a Q&A card at a covered address still renders',
    grouped.markdown.includes('读者疑问') && grouped.markdown.includes('读者回答'), grouped.markdown)
  same('the covered addresses are not laid out as their own entries',
    grouped.toc.filter(entry => entry.level === 2).map(entry => entry.label),
    ['定理 1.1 基本定理', '习题四'])
  const groupToc = grouped.toc.find(entry => entry.link !== undefined)
  same('the group is one index entry with the product to open',
    [groupToc?.level, groupToc?.label, groupToc?.link, groupToc?.address],
    [2, '习题四', GROUP_STEM, EXR_IDS[0]])
  ok('no covered address is listed as its own index entry',
    !grouped.toc.some(entry => typeof entry.anchor === 'string' && EXR_IDS.some(id => entry.anchor.includes(id))),
    grouped.toc)
  // The row's descriptor is exactly what html-render.js needs to make the whole
  // card open the product: the group's first address, no anchor id, no block.
  const groupCallout = grouped.callouts.filter(item => item.link === GROUP_STEM)
  same('one descriptor carries the product stem for the whole group',
    groupCallout.map(item => [item.address, item.anchorId, item.block, item.hidden]),
    [[EXR_IDS[0], false, '', false]])
  // 2026-12-14: the row's 习题 circle names the run it covers and the group's own
  // label, so its chat round asks for these problems instead of 「本章习题」.
  ok('the group descriptor carries the run and the label for the circle',
    groupCallout.length === 1
    && groupCallout[0].label === '习题四'
    && JSON.stringify(groupCallout[0].exercises) === JSON.stringify(EXR_IDS),
    groupCallout)
  // A covered address has no place of its own, so it must not get an invisible
  // anchor either — the group row is where the reader is sent.
  ok('no covered address gets an invisible anchor',
    grouped.callouts.filter(item => item.anchorId === true && item.block === '')
      .every(item => !EXR_IDS.includes(item.address)),
    grouped.callouts)
  same('the covered group adds no callout beyond its row and the reader\'s card',
    grouped.callouts.filter(item => EXR_IDS.includes(item.address)).length, 2)
  // A fresh chapter's page lists the section's exercises as one 待写 row; that row
  // carries the same scope, so its circle is useful before any product exists.
  const freshSkeleton = projectNoteDocument({ format: 1, cards: [] }, GROUP_SOURCE, { view: 'full', skeleton: true })
  const skeletonRow = freshSkeleton.callouts.find(item => item.skeleton === true && Array.isArray(item.exercises))
  ok('a 待写 exercise row names its run and its group label too',
    skeletonRow !== undefined
    && skeletonRow.label === '习题四'
    && skeletonRow.exercises.includes(EXR_IDS[0])
    && skeletonRow.exercises.includes(EXR_IDS[EXR_IDS.length - 1]),
    skeletonRow)

  // A notebook whose only card is the client's 「加载习题」 block (a title and a
  // product stem, no text) is not the empty state: it renders the link card.
  const linkOnly = {
    format: 1,
    cards: [card(EXR_IDS[2], 'exercise', [
      { id: 'blk-link-only', type: 'exercise', title: '习题 3 的超链', text: '', link: GROUP_STEM },
    ])],
  }
  const linkOnlyProjection = projectNoteDocument(linkOnly, GROUP_SOURCE, { view: 'full' })
  // 2026-12-14: a stored 「加载习题」 link card is retired with the type; the group
  // row is the only way into a product now, so a notebook holding nothing else is
  // the empty state.
  ok('a link-only exercise card is retired and leaves the empty state',
    !projectNoteMarkdown(linkOnly, GROUP_SOURCE).includes('> [!')
    && !linkOnlyProjection.markdown.includes('> [!解]')
    && linkOnlyProjection.callouts.every(item => item.link === ''), linkOnlyProjection.markdown)
}

/* ------------------------------------------- the always-complete skeleton -- */
{
  // 2026-12-13: the note page opens with the chapter's whole index before any
  // card exists. `skeleton: true` renders every section and every 条目 — an
  // entry nobody wrote on is one 待写 row with the same address anchor — and
  // lists all of them; a caller that does not ask keeps the old empty state.
  const empty = { format: 1, version: 1, cards: [] }
  const skeleton = projectNoteDocument(empty, SOURCE, { view: 'full', skeleton: true })
  ok('an empty notebook renders the chapter skeleton, not the empty state',
    skeleton.markdown !== EMPTY_NOTE_MARKDOWN && skeleton.markdown.startsWith('# 笔记'), skeleton.markdown)
  ok('the skeleton renders every section heading',
    skeleton.markdown.includes('## §1 集合') && skeleton.markdown.includes('## §2 极限')
    && skeleton.markdown.includes('## §3 连续'), skeleton.markdown)
  same('the skeleton lists every section and every 条目',
    skeleton.toc.map(entry => [entry.level, entry.label, entry.anchor]), [
      [1, '§1 集合', '1-集合'],
      [2, '例 1.1 例子', 'addr-thm-ex-1.1'],
      [1, '§2 极限', '2-极限'],
      [2, '定理 2.1 基本定理', 'addr-thm-thm-2.1'],
      [2, '定义 2.2', 'addr-thm-def-2.2'],
      // 2026-12-13: the section's unwritten 习题 run is one group row named
      // after the section (§2 → 习题二), not one row per problem.
      [2, '习题二', 'addr-thm-exr-3.1'],
      [1, '§3 连续', '3-连续'],
    ])
  ok('an empty 条目 is one 待写 row with its printed type and page',
    skeleton.markdown.includes('> [!定理] 定理 2.1 基本定理 · 第 5 页\n> 待写')
    && skeleton.markdown.includes('> [!定义] 定义 2.2 · 第 6 页\n> 待写')
    && skeleton.markdown.includes('> [!习题] 习题二\n> 待写')
    && skeleton.markdown.includes('> [!例子] 例 1.1 例子 · 第 2 页\n> 待写'), skeleton.markdown)
  same('the skeleton row descriptors are marked skeleton and carry no action',
    skeleton.callouts.filter(item => item.skeleton === true)
      .map(item => [item.address, item.anchorId, item.block, item.hidden, item.link]), [
      ['thm-ex-1.1', true, '', false, ''],
      ['thm-thm-2.1', true, '', false, ''],
      ['thm-def-2.2', true, '', false, ''],
      ['thm-exr-3.1', true, '', false, ''],
    ])
  same('every section reports the heading slug and address its button needs',
    skeleton.sections, [
      { anchor: '1-集合', address: 's-1', label: '§1 集合' },
      { anchor: '2-极限', address: 's-2', label: '§2 极限' },
      { anchor: '3-连续', address: 's-3', label: '§3 连续' },
    ])
  ok('two skeleton projections are byte-identical',
    projectNoteDocument(empty, SOURCE, { view: 'full', skeleton: true }).markdown === skeleton.markdown)
  same('without the skeleton option the same empty notebook keeps the empty state',
    projectNoteDocument(empty, SOURCE, { view: 'full' }).markdown, EMPTY_NOTE_MARKDOWN)
  same('a source with no section keeps the fixed empty state even as a skeleton',
    projectNoteDocument(empty, { ...SOURCE, sections: [] }, { view: 'full', skeleton: true }).markdown,
    EMPTY_NOTE_MARKDOWN)

  // A written entry still renders its content; only an entry with nothing to
  // show becomes 待写 — and in the polished view a pruned card is "not written
  // yet" again, so its entry shows the same skeleton row as an unwritten one.
  const partialSource = {
    sections: [{ id: 's-1', number: '1', title: '集合', page: 1, order: 0 }],
    theorems: [
      { id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '', page: 1, proofId: '' },
      { id: 'thm-def-1.2', kind: 'def', number: '1.2', title: '', page: 2, proofId: '' },
      { id: 'thm-cor-1.3', kind: 'cor', number: '1.3', title: '', page: 3, proofId: '' },
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  const partial = {
    format: 1,
    cards: [
      card('thm-thm-1.1', 'theorem', [block('guide-card', { text: '定理原文甲' })]),
      card('thm-def-1.2', 'definition', [block('guide-gap', { text: '隐藏定义卡' })], { hidden: true }),
    ],
  }
  const partialFull = projectNoteDocument(partial, partialSource, { view: 'full', skeleton: true })
  ok('a written 条目 keeps its content in the skeleton',
    partialFull.markdown.includes('定理原文甲')
    && partialFull.markdown.includes('隐藏定义卡'), partialFull.markdown)
  same('only the entry with no card is 待写 in the full skeleton',
    partialFull.markdown.split('> 待写').length - 1, 1)
  const partialPolished = projectNoteDocument(partial, partialSource, { view: 'polished', skeleton: true })
  ok('a pruned entry is 待写 in the polished skeleton',
    !partialPolished.markdown.includes('隐藏定义卡')
    && partialPolished.markdown.split('> 待写').length - 1 === 2, partialPolished.markdown)
  ok('both views keep every entry anchor in the skeleton',
    partialPolished.callouts.filter(item => item.skeleton === true)
      .map(item => item.address).join(',') === 'thm-def-1.2,thm-cor-1.3', partialPolished.callouts)

  // 2026-12-13: a section's unwritten 习题 run is one 待写 group row named after
  // the section (习题一 / 习题二 …) plus one index entry, instead of one row per
  // problem — the boss's §4.1 listed 习题 1 … 10 as ten rows.
  const runTheorems = []
  for (let index = 1; index <= 10; index += 1) {
    runTheorems.push({
      id: `thm-exr-4.${index}`, kind: 'exr', number: `4.${index}`, title: '', page: 1, proofId: '',
    })
  }
  const runSource = {
    sections: [
      { id: 's-4.1', number: '4.1', title: '环', page: 1, order: 0 },
      { id: 's-4.2', number: '4.2', title: '域', page: 9, order: 1 },
    ],
    theorems: [
      { id: 'thm-def-4.0', kind: 'def', number: '4.0', title: '预备', page: 1, proofId: '' },
      ...runTheorems,
      { id: 'thm-exr-4.2.1', kind: 'exr', number: '4.2.1', title: '', page: 9, proofId: '' },
      { id: 'thm-exr-4.2.2', kind: 'exr', number: '4.2.2', title: '', page: 9, proofId: '' },
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  const runSkeleton = projectNoteDocument(empty, runSource, { view: 'full', skeleton: true })
  same('ten unwritten 习题 entries in one section print one row, and one per section',
    runSkeleton.markdown.split('> [!习题]').length - 1, 2)
  ok('the group row is named after its section and marked 待写',
    runSkeleton.markdown.includes('> [!习题] 习题一\n> 待写')
    && runSkeleton.markdown.includes('> [!习题] 习题二\n> 待写'), runSkeleton.markdown)
  same('the group owns its first problem\'s address and the rest print no row',
    runSkeleton.callouts.filter(item => item.skeleton === true && item.address.includes('exr'))
      .map(item => item.address), ['thm-exr-4.1', 'thm-exr-4.2.1'])
  same('the group is one index entry, not one per problem',
    runSkeleton.toc.filter(entry => entry.level === 2).map(entry => [entry.label, entry.anchor]), [
      ['定义 4.0 预备', 'addr-thm-def-4.0'],
      ['习题一', 'addr-thm-exr-4.1'],
      ['习题二', 'addr-thm-exr-4.2.1'],
    ])
  ok('the section\'s other 条目 are untouched',
    runSkeleton.markdown.includes('> [!定义] 定义 4.0 预备 · 第 1 页\n> 待写'), runSkeleton.markdown)
  // A produced exercise page still owns its run (T-72): the link row replaces
  // the group row, and no duplicate 待写 row prints beside it.
  const coveredRun = projectNoteDocument(empty, runSource, {
    view: 'full',
    skeleton: true,
    exercises: [{
      stem: '习题一 解答',
      label: '习题一',
      addresses: runTheorems.map(item => item.id),
    }],
  })
  ok('a covered run keeps the product link row and no 待写 group row',
    coveredRun.markdown.includes('> [!习题] 习题一 · 第 1 页\n> 本节有 10 道习题 · 打开《习题一 解答》')
    && !coveredRun.markdown.includes('> [!习题] 习题一\n> 待写'), coveredRun.markdown)
  same('the covered run is one row, and the other section keeps its group row',
    coveredRun.markdown.split('> [!习题]').length - 1, 2)
  same('the covered run is one product index entry',
    coveredRun.toc.filter(entry => entry.level === 2).map(entry => entry.label),
    ['定义 4.0 预备', '习题一', '习题二'])
  // A section with no number names its group by appearance order.
  const unnumbered = projectNoteDocument(empty, {
    sections: [
      { id: 's-a', number: '', title: '甲', page: 1, order: 0 },
      { id: 's-b', number: '', title: '乙', page: 5, order: 1 },
    ],
    theorems: [
      { id: 'thm-exr-a1', kind: 'exr', number: '', title: '', page: 2, proofId: '' },
      { id: 'thm-exr-b1', kind: 'exr', number: '', title: '', page: 6, proofId: '' },
    ],
    proofs: [],
    figures: [],
    tables: [],
  }, { view: 'full', skeleton: true })
  ok('an unnumbered section names its group by appearance order',
    unnumbered.markdown.includes('> [!习题] 习题一\n> 待写')
    && unnumbered.markdown.includes('> [!习题] 习题二\n> 待写'), unnumbered.markdown)
  // 2026-12-14 (user-reported): 「习题一」 has eight problems and #8 is printed on
  // p16, where §2 opens — the page rule alone split the block into 「习题一(7) +
  // 习题二(1)」. A printed block keeps the section of its own run.
  const boundarySource = {
    sections: [
      { id: 's-1', number: '1', title: '甲', page: 1, order: 0 },
      { id: 's-2', number: '2', title: '乙', page: 16, order: 1 },
    ],
    theorems: [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({
      id: `thm-exr-${n}`,
      kind: 'exr',
      number: String(n),
      title: '',
      page: n === 8 ? 16 : 13 + Math.floor(n / 3),
      proofId: '',
    })),
    proofs: [],
    figures: [],
    tables: [],
  }
  const boundary = projectNoteDocument(empty, boundarySource, { view: 'full', skeleton: true })
  ok('a block whose last problem sits on the next section page is one row',
    boundary.markdown.split('> [!习题]').length - 1 === 1
    && boundary.markdown.includes('> [!习题] 习题一\n> 待写')
    && !boundary.markdown.includes('> [!习题] 习题二'), boundary.markdown)
  same('that one row carries all eight addresses',
    boundary.callouts.filter(item => item.skeleton === true && Array.isArray(item.exercises))
      .map(item => item.exercises.length), [8])

  // The TOC cap is unchanged: a skeleton of 205 entries lists the first 200.
  const manyTheorems = []
  for (let index = 1; index <= 205; index += 1) {
    manyTheorems.push({
      id: `thm-thm-1.${index}`, kind: 'thm', number: `1.${index}`, title: '', page: 1, proofId: '',
    })
  }
  const capSkeleton = projectNoteDocument(empty, {
    sections: [{ id: 's-1', number: '1', title: '多', page: 1, order: 0 }],
    theorems: manyTheorems,
    proofs: [],
    figures: [],
    tables: [],
  }, { view: 'full', skeleton: true })
  same('the skeleton TOC is capped at 200 entries', capSkeleton.toc.length, 200)
}

/* ---------------------------------------------- the example 条目 (2026-12-14) -- */
{
  // The real 袁荣常微分方程/c05 例 5.2 (handoff 2026-12-14): the statement opens
  // with a display formula whose `,\;` was read as a sentence stop, so the row
  // printed a lone `$$`. An example is the headline plus the card's own `example`
  // sentence and nothing else — never the book's text, never a field row — and
  // since 片 II the sentence is folded under the row (`> [!例子]-`), so a section
  // of examples opens as its title rows. An old-shape card writes no such
  // sentence, so its example is the folded headline row alone.
  const EXAMPLE_STATEMENT = '研究初值问题\n'
    + '$$ y^{\\prime}=2x-2\\sqrt{y_{+}},\\quad y(0)=0,\\;y_{+}=\\max\\{y,0\\}. $$\n'
    + '记  $f(x,y)=2x-2\\sqrt{y_{+}}$，易见它是连续的且关于 y 是单调递减的，所以初值问题的解存在且唯一（见习题）。'
  const OLD_FIELDS = {
    name: '迭代序列不收敛',
    condition: '研究初值问题 $y\'=2x-2\\sqrt{y_+}$，$y(0)=0$，其中 $y_+=\\max\\{y,0\\}$；取 $\\phi_0(x)=0$ 作 Picard 序列。',
    conclusion: '$f$ 连续且关于 $y$ 单调递减，故解存在且唯一；但 $\\phi_1(x)=x^2$，$\\phi_2(x)=0$，一般地 $\\phi_{2n}(x)=0$，$\\phi_{2n+1}(x)=x^2$，Picard 序列不收敛。',
    trigger: '想知道「解存在唯一」是否等于「Picard 迭代可用」；不满足 Lipschitz 条件时，逐次迭代可能根本不收敛。',
    example: '$y\'=2x-2\\sqrt{y_+}$，$y(0)=0$：解唯一，但迭代在 $0$ 与 $x^2$ 间振荡。',
  }
  const NEW_FIELDS = {
    name: '迭代序列不收敛',
    example: '用 $\\phi_0=0$ 迭代，奇偶项在 $0$ 与 $x^2$ 之间跳，说明解唯一但迭代不收敛。',
  }
  const EXAMPLE_SOURCE = {
    format: 1,
    version: 1,
    book: '袁荣常微分方程',
    code: 'c05',
    sections: [{ id: 's-5.1', number: '5.1', title: 'Picard 存在和唯一性定理', page: 1, order: 0 }],
    theorems: [{
      id: 'thm-ex-5.2', kind: 'ex', number: '5.2', title: '迭代序列不收敛',
      page: 9, pageEnd: 9, statement: EXAMPLE_STATEMENT, proofId: '',
    }],
    proofs: [],
    figures: [],
    tables: [],
  }
  const oldBlock = block('guide-card', { fields: OLD_FIELDS })
  const realExample = projectNoteDocument({
    cards: [card('thm-ex-5.2', 'example', [oldBlock])],
  }, EXAMPLE_SOURCE, 'full')
  const realMarkdown = realExample.markdown
  /** The 例子 callout of a page: its tag line plus its body lines. */
  function exampleCalloutOf(markdown) {
    return markdown.split('\n\n').find(chunk => chunk.startsWith('> [!例子]-')) ?? ''
  }
  same('an old-shape example is its folded title row alone',
    exampleCalloutOf(realMarkdown), '> [!例子]- 例 5.2 迭代序列不收敛 · 第 9 页')
  ok('an old-shape example never prints the book statement',
    !realMarkdown.includes('研究初值问题')
    && !realMarkdown.includes('记  $f(x,y)=2x-2\\sqrt{y_{+}}$'), realMarkdown)
  ok('an example prints no field row at all',
    ['**条件**', '**结论**', '**触发**', '**最小对象**']
      .every(label => !realMarkdown.includes(label)), realMarkdown)
  ok('an old card\'s 最小对象 field is never reused as the body',
    !realMarkdown.includes('解唯一，但迭代在'), realMarkdown)
  same('an example still contributes one descriptor with its address anchor',
    realExample.callouts.filter(item => item.address === 'thm-ex-5.2'),
    [{
      address: 'thm-ex-5.2', anchorId: true, block: oldBlock.id, hidden: false, link: '',
      exampleGroup: {
        blocks: [oldBlock.id], hidden: false, label: '例 5.2 · 第 9 页', key: oldBlock.id,
      },
      exampleGroupPos: 'only',
    }])
  same('an example keeps its index entry', realExample.toc.filter(entry => entry.anchor === 'addr-thm-ex-5.2'),
    [{ level: 2, label: '例 5.2 迭代序列不收敛', anchor: 'addr-thm-ex-5.2' }])

  // A card that only quotes the book (`text`, no `example`) is an old card too:
  // the row prints the label and nothing else — the quote is not the example.
  const textOnlyExample = projectNoteMarkdown({
    cards: [card('thm-ex-5.2', 'example', [block('guide-card', { text: '书上原文第一段\n\n第二段' })])],
  }, EXAMPLE_SOURCE, 'full')
  same('an example card that only quotes the book is its folded title row alone',
    exampleCalloutOf(textOnlyExample), '> [!例子]- 例 5.2 迭代序列不收敛 · 第 9 页')
  ok('that card never prints the quoted book text',
    !textOnlyExample.includes('书上原文第一段') && !textOnlyExample.includes('第二段'), textOnlyExample)

  // 精品 view, only guide card hidden: the body belongs to the card, so it goes
  // with it; the row stays because it is the anchor and the index entry.
  const hiddenExample = projectNoteMarkdown({
    cards: [card('thm-ex-5.2', 'example', [oldBlock])],
    prune: [{ cardId: 'card-thm-ex-5.2', blockId: oldBlock.id, at: 1_768_000_000_600, action: 'hide' }],
  }, EXAMPLE_SOURCE, 'polished')
  ok('a hidden guide card leaves the example row alone, with no body',
    exampleCalloutOf(hiddenExample) === '> [!例子]- 例 5.2 迭代序列不收敛 · 第 9 页'
    && !hiddenExample.includes('**条件**'), hiddenExample)

  // The same statement on a 定理 entry still goes through the excerpt rule: the
  // 80-character cut lands outside the display formula, so the row is prose plus
  // `…`, never half a formula and never the `,\;` fragment the bug printed.
  const summaryLine = (projectNoteMarkdown({
    cards: [card('thm-thm-5.1', 'theorem', [block('guide-gap', { text: '摘要缺口' })])],
  }, {
    ...EXAMPLE_SOURCE,
    theorems: [{
      id: 'thm-thm-5.1', kind: 'thm', number: '5.1', title: '原文摘要',
      page: 9, pageEnd: 9, statement: EXAMPLE_STATEMENT, proofId: '',
    }],
  }, 'full').split('\n').find(line => line.startsWith('> 研究初值问题')) ?? '').slice(2)
  ok('a long statement with a display formula is an excerpt, never half a formula',
    summaryLine !== '' && summaryLine.endsWith('…') && [...summaryLine].length <= 80
    && (summaryLine.match(/\$\$/gu) ?? []).length % 2 === 0
    && !summaryLine.endsWith('y(0)=0,\\;'), { summaryLine })

  // A new-shape card (name + example only) supplies the body: its `example`
  // sentence, printed as written and folded under the headline.
  const newExample = projectNoteMarkdown({
    cards: [card('thm-ex-5.2', 'example', [block('guide-card', { fields: NEW_FIELDS })])],
  }, EXAMPLE_SOURCE, 'full')
  same('a new-shape example folds its sentence under the title row',
    exampleCalloutOf(newExample),
    '> [!例子]- 例 5.2 迭代序列不收敛 · 第 9 页\n> 用 $\\phi_0=0$ 迭代，'
      + '奇偶项在 $0$ 与 $x^2$ 之间跳，说明解唯一但迭代不收敛。')
  ok('no example callout is left unfolded',
    !/^> \[!例子\](?:[^-\n]|$)/mu.test(newExample), newExample)
  ok('the body is the card\'s sentence, not the book statement',
    newExample.split('用 $\\phi_0=0$ 迭代').length - 1 === 1
    && !newExample.includes('研究初值问题') && !newExample.includes('记  $f(x,y)'), newExample)
  same('the example row is the only folded callout of its page',
    newExample.split('\n').filter(line => /^> \[![^\]]+\]-/mu.test(line)),
    ['> [!例子]- 例 5.2 迭代序列不收敛 · 第 9 页'])

  // The body keeps the card's paragraph split: a second paragraph is its own
  // blockquote paragraph, never a soft-wrapped continuation.
  const TWO_PARAGRAPH = {
    name: '迭代序列不收敛',
    example: '第一段：用 $\\phi_0=0$ 迭代。\n\n第二段：奇偶项在 $0$ 与 $x^2$ 之间跳。',
  }
  same('a two-paragraph example keeps its two paragraphs',
    exampleCalloutOf(projectNoteMarkdown({
      cards: [card('thm-ex-5.2', 'example', [block('guide-card', { fields: TWO_PARAGRAPH })])],
    }, EXAMPLE_SOURCE, 'full')),
    '> [!例子]- 例 5.2 迭代序列不收敛 · 第 9 页\n> 第一段：用 $\\phi_0=0$ 迭代。\n>\n'
      + '> 第二段：奇偶项在 $0$ 与 $x^2$ 之间跳。')

  // A short sentence keeps its paired display formula in full (no 80-char cut).
  const shortSource = {
    sections: [{ id: 's-1', number: '1', title: '短句', page: 1, order: 0 }],
    theorems: [{
      id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '短句', page: 1,
      statement: '设 $\\alpha>0$，且 $$x^{2}=1$$。第二句不出现。', proofId: '',
    }],
    proofs: [],
    figures: [],
    tables: [],
  }
  const shortMarkdown = projectNoteMarkdown({
    cards: [card('thm-thm-1.1', 'theorem', [block('guide-gap', { text: '短句缺口' })])],
  }, shortSource, 'full')
  ok('a short sentence keeps its paired display formula whole',
    shortMarkdown.includes('> 设 $\\alpha>0$，且 $$x^{2}=1$$。\n')
    && !shortMarkdown.includes('…') && !shortMarkdown.includes('第二句不出现'), shortMarkdown)

  // A damaged source with one `$$` is cut at that opener: a display formula is
  // printed whole or not at all.
  const brokenMarkdown = projectNoteMarkdown({
    cards: [card('thm-thm-1.1', 'theorem', [block('guide-gap', { text: '坏公式缺口' })])],
  }, {
    ...shortSource,
    theorems: [{
      id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '坏公式', page: 1,
      statement: '研究 $$ x=1 与 y=2。第二句不出现。', proofId: '',
    }],
  }, 'full')
  const brokenLine = (brokenMarkdown.split('\n').find(line => line.startsWith('> 研究')) ?? '').slice(2)
  ok('an unpaired display formula is cut at its opener, not printed',
    brokenLine === '研究…' && !brokenLine.includes('$$'), { brokenLine })

  // The red line: a non-example 条目 keeps its exact old shape, field rows and
  // all. `theoremCard` is the 定理 2.1 slice of the fixture projection above.
  same('a 定理 条目 keeps its old shape, field rows included', theoremCard,
    '> [!定理] 定理 2.1 基本定理 · 第 5 页\n> 若 A 则 B。\n>\n> **条件**：条件一\n>\n> **结论**：结论一'
      + '\n>\n> **触发**：触发一\n>\n> **最小对象**：最小对象一')
}

/* --------------------------------------- the example run (2026-12-14, 片 I) -- */
{
  // Consecutive example 条目 of one section are one visual card, and the first
  // card's title row carries the run's 全部隐藏 / 全部恢复. The projection marks
  // them; the renderer draws the frame and the button. Only the entry's own row
  // descriptor carries the fields — an answer under it is a card of its own.
  /** One example theorem record. */
  function exampleTheorem(id, number, page, title = '') {
    return { id, kind: 'ex', number, title, page, pageEnd: page, statement: '', proofId: '' }
  }
  /** One section with the given theorems, all of them examples unless noted. */
  function exampleSource(theorems) {
    return {
      format: 1,
      version: 1,
      book: '数学分析',
      code: 'c09',
      sections: [{ id: 's-1', number: '1', title: '一节', page: 1, order: 0 }],
      theorems,
      proofs: [],
      figures: [],
      tables: [],
    }
  }
  const exampleA = block('guide-card', { fields: { name: '甲', example: '怎么用甲。' } })
  const exampleB = block('guide-card', { fields: { name: '乙', example: '怎么用乙。' } })
  const exampleC = block('guide-card', { fields: { name: '丙', example: '怎么用丙。' } })
  /** The three consecutive examples of one section. */
  const threeRun = projectNoteDocument({
    format: 1,
    cards: [
      card('thm-ex-1.1', 'example', [exampleA]),
      card('thm-ex-1.2', 'example', [exampleB]),
      card('thm-ex-1.3', 'example', [exampleC]),
    ],
  }, exampleSource([
    exampleTheorem('thm-ex-1.1', '1.1', 1, '甲'),
    exampleTheorem('thm-ex-1.2', '1.2', 1, '乙'),
    exampleTheorem('thm-ex-1.3', '1.3', 1, '丙'),
  ]), 'full')
  /** The row descriptors of one projection, by address. */
  function rowOf(projection, address) {
    return projection.callouts.find(item => item.address === address && item.anchorId === true)
  }
  const runRows = ['thm-ex-1.1', 'thm-ex-1.2', 'thm-ex-1.3'].map(address => rowOf(threeRun, address))
  same('three consecutive examples are one group of all their blocks',
    runRows.map(row => row.exampleGroup.blocks),
    [[exampleA.id, exampleB.id, exampleC.id], [exampleA.id, exampleB.id, exampleC.id],
      [exampleA.id, exampleB.id, exampleC.id]])
  ok('every row of the run shares the very same blocks array and hidden state',
    runRows[0].exampleGroup.blocks === runRows[1].exampleGroup.blocks
    && runRows[0].exampleGroup.blocks === runRows[2].exampleGroup.blocks
    && runRows[0].exampleGroup.hidden === false,
    runRows.map(row => row.exampleGroup))
  same('the run positions are first, mid and last',
    runRows.map(row => row.exampleGroupPos), ['first', 'mid', 'last'])
  // 片 II: the run is one card with one header, and every row of it carries the
  // same label and the same key, so the page can draw and act on the run as one.
  same('every row of the run shares one label and one key',
    runRows.map(row => [row.exampleGroup.label, row.exampleGroup.key]),
    [['例 1.1–1.3 · 第 1 页', exampleA.id], ['例 1.1–1.3 · 第 1 页', exampleA.id],
      ['例 1.1–1.3 · 第 1 页', exampleA.id]])
  const theoremRow = documentFull.callouts.find(item => item.address === 'thm-thm-2.1' && item.anchorId === true)
  ok('a non-example 条目 carries neither group field',
    !('exampleGroup' in theoremRow) && !('exampleGroupPos' in theoremRow), theoremRow)

  // The header names the run's first and last example number as their titles
  // print them, and the smallest and largest page the run covers.
  const spannedRun = projectNoteDocument({
    format: 1,
    cards: [
      card('thm-ex-2.1', 'example', [exampleA]),
      card('thm-ex-2.2', 'example', [exampleB]),
      card('thm-ex-2.3', 'example', [exampleC]),
    ],
  }, exampleSource([
    exampleTheorem('thm-ex-2.1', '1', 1, '甲'),
    exampleTheorem('thm-ex-2.2', '2', 1, '乙'),
    exampleTheorem('thm-ex-2.3', '3', 2, '丙'),
  ]), 'full')
  same('the group label is the first–last number and the page span',
    rowOf(spannedRun, 'thm-ex-2.1').exampleGroup.label, '例 1–3 · 第 1–2 页')
  same('the group key is the run\'s first block id',
    rowOf(spannedRun, 'thm-ex-2.2').exampleGroup.key, exampleA.id)
  same('every example row of a run is folded',
    spannedRun.markdown.split('\n').filter(line => /^> \[!例子\]/u.test(line)),
    ['> [!例子]- 例 1 甲 · 第 1 页', '> [!例子]- 例 2 乙 · 第 1 页', '> [!例子]- 例 3 丙 · 第 2 页'])

  // A non-example 条目 between two examples breaks the run: the first two stay
  // one pair, the third is a run of its own.
  const brokenRun = projectNoteDocument({
    format: 1,
    cards: [
      card('thm-ex-1.1', 'example', [exampleA]),
      card('thm-ex-1.2', 'example', [exampleB]),
      card('thm-thm-1.3', 'theorem', [block('guide-card', { fields: { condition: '条件' } })]),
      card('thm-ex-1.4', 'example', [exampleC]),
    ],
  }, exampleSource([
    exampleTheorem('thm-ex-1.1', '1.1', 1, '甲'),
    exampleTheorem('thm-ex-1.2', '1.2', 1, '乙'),
    {
      id: 'thm-thm-1.3', kind: 'thm', number: '1.3', title: '定理', page: 2, pageEnd: 2,
      statement: '若 A 则 B。', proofId: '',
    },
    exampleTheorem('thm-ex-1.4', '1.4', 3, '丙'),
  ]), 'full')
  const pairRows = ['thm-ex-1.1', 'thm-ex-1.2'].map(address => rowOf(brokenRun, address))
  same('a theorem between examples breaks the run into two groups',
    pairRows.map(row => row.exampleGroupPos).concat(rowOf(brokenRun, 'thm-ex-1.4').exampleGroupPos),
    ['first', 'last', 'only'])
  same('the pair names only the blocks of its own two examples',
    pairRows[0].exampleGroup.blocks, [exampleA.id, exampleB.id])
  ok('the theorem between them carries no group fields',
    !('exampleGroup' in rowOf(brokenRun, 'thm-thm-1.3'))
    && !('exampleGroupPos' in rowOf(brokenRun, 'thm-thm-1.3')))

  // A run of one is `only`: its card keeps the frame it always had and gets no
  // group action, and its hidden state is the one block's state.
  const singleRun = projectNoteDocument({
    format: 1,
    cards: [card('thm-ex-1.1', 'example', [exampleA])],
  }, exampleSource([exampleTheorem('thm-ex-1.1', '1.1', 1, '甲')]), 'full')
  same('a single example is a run of one, not shown yet',
    rowOf(singleRun, 'thm-ex-1.1').exampleGroup,
    { blocks: [exampleA.id], hidden: false, label: '例 1.1 · 第 1 页', key: exampleA.id })
  // The single form of the header: `例 5 · 第 2 页` — one number and one page.
  const fiveExample = projectNoteDocument({
    format: 1,
    cards: [card('thm-ex-5.1', 'example', [exampleA])],
  }, exampleSource([exampleTheorem('thm-ex-5.1', '5', 2)]), 'full')
  same('a run of one labels itself 例 5 · 第 2 页',
    rowOf(fiveExample, 'thm-ex-5.1').exampleGroup.label, '例 5 · 第 2 页')
  const hiddenSingle = projectNoteDocument({
    format: 1,
    cards: [card('thm-ex-1.1', 'example', [exampleA])],
    prune: [{ cardId: 'card-thm-ex-1.1', blockId: exampleA.id, at: 1_768_000_000_900, action: 'hide' }],
  }, exampleSource([exampleTheorem('thm-ex-1.1', '1.1', 1, '甲')]), 'full')
  same('a fully hidden single example still says its group is hidden',
    rowOf(hiddenSingle, 'thm-ex-1.1').exampleGroup,
    { blocks: [exampleA.id], hidden: true, label: '例 1.1 · 第 1 页', key: exampleA.id })
  // The known limit of a hidden block in the 精品 view: it renders no callout, so
  // it contributes no block id and the row names no group. Such a card is
  // restored from the 全程 view, where the block still renders and the group
  // carries `hidden: true`.
  const hiddenPolished = projectNoteDocument({
    format: 1,
    cards: [card('thm-ex-1.1', 'example', [exampleA])],
    prune: [{ cardId: 'card-thm-ex-1.1', blockId: exampleA.id, at: 1_768_000_000_901, action: 'hide' }],
  }, exampleSource([exampleTheorem('thm-ex-1.1', '1.1', 1, '甲')]), 'polished')
  const hiddenPolishedRow = hiddenPolished.callouts.find(item => item.address === 'thm-ex-1.1')
  ok('a 精品 row whose only block is hidden names no group block',
    hiddenPolishedRow.block === '' && hiddenPolishedRow.exampleGroup === undefined,
    hiddenPolishedRow)

  // The run's blocks are the blocks it actually renders: the answer under an
  // example joins the group (it is the example's own content), a retired block
  // does not (it renders nothing).
  const runWalk = block('walk', { text: '按例子走一遍。' })
  const withAnswer = projectNoteDocument({
    format: 1,
    cards: [card('thm-ex-1.1', 'example', [exampleA, runWalk, block('guide-derivation', { text: '旧推导' })])],
  }, exampleSource([exampleTheorem('thm-ex-1.1', '1.1', 1, '甲')]), 'full')
  same('an example\'s own answer block joins the group, a retired block does not',
    rowOf(withAnswer, 'thm-ex-1.1').exampleGroup.blocks, [exampleA.id, runWalk.id])
  ok('the answer callout itself keeps its own old descriptor',
    withAnswer.callouts.filter(item => item.block === runWalk.id)
      .every(item => !('exampleGroup' in item) && !('exampleGroupPos' in item)),
    withAnswer.callouts.filter(item => item.block === runWalk.id))

  // 片 II: the run is one card, and the address a chat round hangs on is the
  // run's first one. The cards written there follow the whole run — exactly the
  // order `renderExerciseNode` gives a 习题 group and its reader's blocks — so a
  // Q&A card can never split the run it belongs to.
  const groupQa = block('qa', { fields: { answer: '组首的疑问' } })
  const groupReader = projectNoteDocument({
    format: 1,
    cards: [
      card('thm-ex-2.1', 'example', [exampleA, groupQa]),
      card('thm-ex-2.2', 'example', [exampleB]),
      card('thm-ex-2.3', 'example', [exampleC]),
    ],
  }, exampleSource([
    exampleTheorem('thm-ex-2.1', '1', 1, '甲'),
    exampleTheorem('thm-ex-2.2', '2', 1, '乙'),
    exampleTheorem('thm-ex-2.3', '3', 2, '丙'),
  ]), 'full')
  ok('a reader card at the run\'s first address prints below the whole run',
    groupReader.markdown.indexOf('> [!例子]- 例 3 丙') < groupReader.markdown.indexOf('组首的疑问')
    && groupReader.markdown.indexOf('> [!例子]- 例 1 甲') < groupReader.markdown.indexOf('组首的疑问'),
    groupReader.markdown)
  same('its descriptor follows the run\'s rows too',
    groupReader.callouts.filter(item => item.address.startsWith('thm-ex-2.')).map(item => item.address),
    ['thm-ex-2.1', 'thm-ex-2.2', 'thm-ex-2.3', 'thm-ex-2.1'])
  same('the moved card is a block descriptor, not the run\'s anchored row',
    groupReader.callouts.filter(item => item.block === groupQa.id).map(item => item.anchorId), [false])
  same('the run still names every block it renders',
    rowOf(groupReader, 'thm-ex-2.1').exampleGroup.blocks,
    [exampleA.id, groupQa.id, exampleB.id, exampleC.id])
  // A run of one is no group card: the reader's card keeps the place the entry
  // always gave it, right after the row.
  const singleReader = projectNoteDocument({
    format: 1,
    cards: [card('thm-ex-1.1', 'example', [exampleA, groupQa])],
  }, exampleSource([exampleTheorem('thm-ex-1.1', '1.1', 1, '甲')]), 'full')
  ok('a run of one leaves the reader card right after its row',
    singleReader.markdown.indexOf('> [!例子]- 例 1.1 甲') < singleReader.markdown.indexOf('组首的疑问'),
    singleReader.markdown)
}

/* ---------------------------------------- the two answer blocks (2026-12-14) -- */
{
  // 片 B: the note page's two buttons write one folded answer block each —
  // `walk` (按例子的证明) and `check` (检验理解). An answer belongs to the 条目 it
  // was generated for, so it prints a fixed name of its own instead of the
  // passage's label, sits after the (retired) derivation and before the stuck
  // point, and names its kind in the descriptor's `answer` field — the field
  // `html-render.js` uses to draw its 「重新生成」 circle. Every other callout
  // keeps its exact old five-field descriptor.
  const ANSWER_SOURCE = {
    sections: [{ id: 's-1', number: '1', title: '答案', page: 1, order: 0 }],
    theorems: [
      {
        id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '答案条',
        page: 1, statement: '若 A 则 B。', proofId: '',
      },
      {
        id: 'thm-thm-1.2', kind: 'thm', number: '1.2', title: '别的条',
        page: 2, statement: '若 C 则 D。', proofId: '',
      },
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  const answerGuide = block('guide-card', { fields: { condition: '答案条件' } })
  // The paragraphs are separated by an empty quoted line, exactly like every
  // other block body (a soft break would print as a space).
  const answerWalk = block('walk', { text: '第一段\n第二行\n\n第二段' })
  const answerCheck = block('check', { text: '判断题：…（A）…（B）\n\n答案：…' })
  const answerGap = block('guide-gap', { text: '还卡着的地方' })
  // Stored out of order on purpose: the projection owns the reading order, not
  // the notebook.
  const answerDocument = projectNoteDocument({
    format: 1,
    cards: [card('thm-thm-1.1', 'theorem', [answerGap, answerCheck, answerWalk, answerGuide])],
  }, ANSWER_SOURCE, 'full')
  const answerMarkdown = answerDocument.markdown
  /** The first index of a needle in the answer projection. */
  function inAnswer(needle) {
    return answerMarkdown.indexOf(needle)
  }

  ok('a walk block prints 按例子的证明 as its own folded callout',
    answerMarkdown.includes('> [!按例子的证明]- 按例子的证明 · 第 1 页\n'
      + '> 第一段\n> 第二行\n>\n> 第二段'), answerMarkdown)
  ok('a check block prints 检验 as its own folded callout',
    answerMarkdown.includes('> [!检验]- 检验理解 · 第 1 页\n'
      + '> 判断题：…（A）…（B）\n>\n> 答案：…'), answerMarkdown)
  ok('the two answers follow the entry row and precede the stuck point',
    inAnswer('> [!') === inAnswer('> [!定理] 定理 1.1 答案条')
    && inAnswer('> [!定理] 定理 1.1 答案条') < inAnswer('> [!按例子的证明]-')
    && inAnswer('> [!按例子的证明]-') < inAnswer('> [!检验]-')
    && inAnswer('> [!检验]-') < inAnswer('> [!问题] 定理 1.1 答案条'), answerMarkdown)
  ok('both answers are folded and the entry row itself is not',
    /^> \[!按例子的证明\]- /mu.test(answerMarkdown)
    && /^> \[!检验\]- /mu.test(answerMarkdown)
    && answerMarkdown.includes('\n> [!定理] 定理 1.1 答案条 · 第 1 页\n'), answerMarkdown)
  same('the only folded callouts of the page are the two answers',
    answerMarkdown.split('\n').filter(line => /^> \[![^\]]+\]-/u.test(line)).length, 2)
  ok('a pruned answer keeps its page and its pruning mark',
    projectNoteDocument({
      format: 1,
      cards: [card('thm-thm-1.1', 'theorem', [answerCheck], { hidden: true })],
    }, ANSWER_SOURCE, 'full').markdown.includes('> [!检验]- 检验理解 · 第 1 页 · 已剪枝\n'))

  // The descriptor names the answer kind; every other callout — the row, the
  // stuck point, the invisible anchors — is the same object it always was.
  same('only the two answer callouts carry an answer field', answerDocument.callouts, [
    { address: 'thm-thm-1.1', anchorId: true, block: answerGuide.id, hidden: false, link: '' },
    {
      address: 'thm-thm-1.1', anchorId: false, block: answerWalk.id, hidden: false, link: '', answer: 'walk',
    },
    {
      address: 'thm-thm-1.1', anchorId: false, block: answerCheck.id, hidden: false, link: '', answer: 'check',
    },
    { address: 'thm-thm-1.1', anchorId: false, block: answerGap.id, hidden: false, link: '' },
    { address: 's-1', anchorId: true, block: '', hidden: false, link: '' },
    { address: 'thm-thm-1.2', anchorId: true, block: '', hidden: false, link: '' },
  ])
  same('the fixture projection gains no answer field anywhere',
    documentFull.callouts.filter(item => 'answer' in item).length, 0)
  ok('an answer block with no text renders nothing',
    !projectNoteMarkdown({
      format: 1,
      cards: [card('thm-thm-1.1', 'theorem', [answerGuide, block('walk', { text: '' })])],
    }, ANSWER_SOURCE).includes('> [!按例子的证明]'))

  // The 精品 view: a hidden answer renders nowhere, and the address keeps the
  // anchor it always keeps — the row while a 导读 block is still visible, the
  // invisible anchor once the answer was the last visible block.
  const hiddenWalkCards = [
    card('thm-thm-1.1', 'theorem', [answerWalk]),
    card('thm-thm-1.2', 'theorem', [block('guide-gap', { text: '别的条的缺口' })]),
  ]
  const hiddenWalkPrune = [
    { cardId: 'card-thm-thm-1.1', blockId: answerWalk.id, at: 1_768_000_000_700, action: 'hide' },
  ]
  const hiddenWalkOnly = projectNoteDocument({
    format: 1, cards: hiddenWalkCards, prune: hiddenWalkPrune,
  }, ANSWER_SOURCE, 'polished')
  ok('the polished view renders no hidden walk block',
    !hiddenWalkOnly.markdown.includes('> [!按例子的证明]')
    && !hiddenWalkOnly.markdown.includes('第一段'), hiddenWalkOnly.markdown)
  ok('an address whose only block was a hidden walk keeps its invisible anchor',
    hiddenWalkOnly.markdown.includes('> [!锚] 定理 1.1 答案条 · 第 1 页')
    && hiddenWalkOnly.callouts.filter(item => item.address === 'thm-thm-1.1')
      .every(item => item.block === '' && item.anchorId === true)
    && !hiddenWalkOnly.toc.some(entry => entry.anchor === 'addr-thm-thm-1.1'),
    { markdown: hiddenWalkOnly.markdown, toc: hiddenWalkOnly.toc })
  const hiddenWalkWithGuide = projectNoteDocument({
    format: 1,
    cards: [card('thm-thm-1.1', 'theorem', [answerGuide, answerWalk])],
    prune: hiddenWalkPrune,
  }, ANSWER_SOURCE, 'polished')
  ok('a hidden walk leaves the skeleton row when a 导读 block is still visible',
    hiddenWalkWithGuide.markdown.includes('> [!定理] 定理 1.1 答案条 · 第 1 页\n> 若 A 则 B。'
      + '\n>\n> **条件**：答案条件')
    && !hiddenWalkWithGuide.markdown.includes('> [!按例子的证明]'), hiddenWalkWithGuide.markdown)

  // An answer-only card is content: the 条目 still opens with its skeleton row
  // (label + the book's statement), never with 待写, on both pages.
  const walkOnly = { format: 1, cards: [card('thm-thm-1.1', 'theorem', [answerWalk])] }
  const walkOnlyDocument = projectNoteDocument(walkOnly, ANSWER_SOURCE, 'full')
  ok('a walk-only card keeps its entry row and adds the folded answer',
    walkOnlyDocument.markdown.includes('> [!定理] 定理 1.1 答案条 · 第 1 页\n> 若 A 则 B。')
    && !walkOnlyDocument.markdown.includes('待写')
    && walkOnlyDocument.markdown.includes('> [!按例子的证明]- 按例子的证明 · 第 1 页\n> 第一段'),
    walkOnlyDocument.markdown)
  same('a walk-only entry is its row plus the answer, with no descriptor on the row',
    walkOnlyDocument.callouts, [
      { address: 'thm-thm-1.1', anchorId: true, block: '', hidden: false, link: '' },
      {
        address: 'thm-thm-1.1', anchorId: false, block: answerWalk.id, hidden: false, link: '', answer: 'walk',
      },
      { address: 's-1', anchorId: true, block: '', hidden: false, link: '' },
      { address: 'thm-thm-1.2', anchorId: true, block: '', hidden: false, link: '' },
    ])
  same('a walk-only entry is still an index entry', walkOnlyDocument.toc, [
    { level: 1, label: '§1 答案', anchor: '1-答案' },
    { level: 2, label: '定理 1.1 答案条', anchor: 'addr-thm-thm-1.1' },
  ])
  ok('even the always-complete page keeps a walk-only 条目 as its row, not 待写',
    projectNoteMarkdown(walkOnly, ANSWER_SOURCE, { view: 'full', skeleton: true })
      .includes('> [!定理] 定理 1.1 答案条 · 第 1 页\n> 若 A 则 B。\n\n> [!按例子的证明]- '))

  // 2026-12-14 (片 H): a walk's text is now one ```pdfdesk-walk fence — the 3–5
  // steps of 按例子的证明 — and the fence is printed verbatim in its callout for
  // the renderer to parse. The descriptor still names the answer, so the page's
  // 「重新生成」 circle stays exactly where it was.
  const WALK_FENCE_TEXT = '```pdfdesk-walk\n'
    + '{"steps":[{"title":"取元素","body":"先把 $A$ 的元素取出来。"},'
    + '{"title":"验证","body":"再逐条验证。"}]}\n```'
  const fencedWalk = block('walk', { text: WALK_FENCE_TEXT })
  const fencedDocument = projectNoteDocument({
    format: 1,
    cards: [card('thm-thm-1.1', 'theorem', [answerGuide, fencedWalk])],
  }, ANSWER_SOURCE, 'full')
  ok('a walk fence is printed verbatim inside its 按例子的证明 callout',
    fencedDocument.markdown.includes(
      `> [!按例子的证明]- 按例子的证明 · 第 1 页\n> ${WALK_FENCE_TEXT.replaceAll('\n', '\n> ')}`,
    ), fencedDocument.markdown)
  same('a fenced walk keeps its answer descriptor',
    fencedDocument.callouts.find(item => item.block === fencedWalk.id),
    {
      address: 'thm-thm-1.1', anchorId: false, block: fencedWalk.id, hidden: false, link: '',
      answer: 'walk',
    })
  // The answer cleaner may peel one outer fence off the model's output, so a
  // stored walk can be the bare JSON object; it is wrapped back into one fence.
  const bareWalk = block('walk', { text: '{"steps":[{"title":"一","body":"二"}]}' })
  ok('a bare walk JSON is wrapped back into one fence',
    projectNoteMarkdown({
      format: 1,
      cards: [card('thm-thm-1.1', 'theorem', [answerGuide, bareWalk])],
    }, ANSWER_SOURCE, 'full').includes('> [!按例子的证明]- 按例子的证明 · 第 1 页\n'
      + '> ```pdfdesk-walk\n> {"steps":[{"title":"一","body":"二"}]}\n> ```'))
  // Old data: a walk written before the fence has no `steps` array, so it keeps
  // rendering its plain paragraphs — never swallowed by the fence rule.
  ok('a walk without a fence (old data) still renders its paragraphs',
    projectNoteMarkdown({
      format: 1,
      cards: [card('thm-thm-1.1', 'theorem', [answerGuide, answerWalk])],
    }, ANSWER_SOURCE, 'full').includes('> [!按例子的证明]- 按例子的证明 · 第 1 页\n'
      + '> 第一段\n> 第二行\n>\n> 第二段'))
}

/* --------------------------------------- the quiz block (2026-12-14, 片 E) -- */
{
  // A `check` block's text is one ```pdfdesk-quiz fence — the questions — and
  // the reader's answers ride on the block as `quiz`. The fence is printed
  // verbatim inside the folded 检验 callout (the renderer parses it), and the
  // descriptor carries the answers so the renderer can prefill them. A check
  // block written before the quiz existed has no fence and no quiz, and keeps
  // its exact old rendering.
  const QUIZ_FENCE_TEXT = '```pdfdesk-quiz\n{"questions":[{"type":"judge","stem":"$A$ 成立"}]}\n```'
  const quizGuide = block('guide-card', { fields: { condition: '测验条件' } })
  const quizBlock = block('check', {
    text: QUIZ_FENCE_TEXT,
    quiz: { answers: [1, 0], submitted: true, at: 1_768_000_000_002 },
  })
  const quizDocument = projectNoteDocument({
    format: 1,
    cards: [card('thm-thm-2.1', 'theorem', [quizGuide, quizBlock])],
  }, SOURCE, 'full')
  ok('a quiz block prints its fence verbatim in the folded 检验 callout',
    quizDocument.markdown.includes(
      `> [!检验]- 检验理解 · 第 5 页\n> ${QUIZ_FENCE_TEXT.replaceAll('\n', '\n> ')}`,
    ),
    quizDocument.markdown)
  same('the quiz callout names the answers on its descriptor',
    quizDocument.callouts.find(item => item.block === quizBlock.id),
    {
      address: 'thm-thm-2.1', anchorId: false, block: quizBlock.id, hidden: false, link: '',
      answer: 'check', quiz: { answers: [1, 0], submitted: true },
    })
  same('only the quiz callout gains the quiz field',
    quizDocument.callouts.filter(item => 'quiz' in item).length, 1)

  const plainCheck = block('check', { text: '判断题：…\n\n答案：…' })
  const plainDocument = projectNoteDocument({
    format: 1,
    cards: [card('thm-thm-2.1', 'theorem', [quizGuide, plainCheck])],
  }, SOURCE, 'full')
  ok('a check block without a fence keeps its plain text',
    plainDocument.markdown.includes('> [!检验]- 检验理解 · 第 5 页\n> 判断题：…\n>\n> 答案：…'),
    plainDocument.markdown)
  same('a check block without a quiz grows no quiz field', plainDocument.callouts.some(item => 'quiz' in item), false)

  // A quiz is printed with the reader's submission state, and an unsubmitted
  // one still travels (the renderer decides); it is not the projection's call.
  const unsubmitted = projectNoteDocument({
    format: 1,
    cards: [card('thm-thm-2.1', 'theorem', [
      quizGuide, block('check', { text: QUIZ_FENCE_TEXT, quiz: { answers: [0], submitted: false, at: 5 } }),
    ])],
  }, SOURCE, 'full')
  same('an unsubmitted quiz travels with submitted false',
    unsubmitted.callouts.find(item => 'quiz' in item).quiz, { answers: [0], submitted: false })
}

/* ------------------------------ the pending answer placeholder (2026-12-14) -- */
{
  // 片 E: while a task generates a walk/check answer, the page shows a quiet
  // `正在生成…` card right after the entry — the answer's own printed type, one
  // body line, no address, no anchor, no index entry and no actions.
  const pendingGuide = block('guide-card', { fields: { condition: '条件一' } })
  const pendingNotebook = {
    format: 1,
    cards: [card('thm-thm-2.1', 'theorem', [pendingGuide])],
  }
  const before = projectNoteDocument(pendingNotebook, SOURCE, 'full')
  const waiting = projectNoteDocument(pendingNotebook, SOURCE, {
    view: 'full',
    pendingAnswers: [
      { action: 'walk', address: 'thm-thm-2.1' },
      { action: 'check', address: 'thm-thm-2.1' },
    ],
  })
  ok('the two pending answers print one quiet card each, after the entry',
    waiting.markdown.includes('> [!定理] 定理 2.1 基本定理 · 第 5 页\n> 若 A 则 B。\n>\n> **条件**：条件一'
      + '\n\n> [!按例子的证明] 正在生成…\n> 正在生成…'
      + '\n\n> [!检验] 正在生成…\n> 正在生成…'),
    waiting.markdown)
  ok('the placeholder sits before the next 条目',
    waiting.markdown.indexOf('> [!按例子的证明] 正在生成…')
      < waiting.markdown.indexOf('> [!锚] 定义 2.2'), waiting.markdown)
  same('a placeholder is a skeleton descriptor with no address, anchor or block',
    waiting.callouts.filter(item => item.skeleton === true), [
      { address: '', anchorId: false, block: '', hidden: false, link: '', skeleton: true },
      { address: '', anchorId: false, block: '', hidden: false, link: '', skeleton: true },
    ])
  same('the placeholder adds no index entry', waiting.toc, before.toc)
  same('the placeholder owns no anchor', waiting.callouts.filter(item => item.anchorId).length,
    before.callouts.filter(item => item.anchorId).length)
  same('without pending answers the page is byte-identical',
    projectNoteMarkdown(pendingNotebook, SOURCE, { view: 'full', pendingAnswers: [] }), before.markdown)
  same('one action renders one placeholder, never two',
    projectNoteMarkdown(pendingNotebook, SOURCE, {
      view: 'full',
      pendingAnswers: [
        { action: 'walk', address: 'thm-thm-2.1' },
        { action: 'walk', address: 'thm-thm-2.1' },
      ],
    }).split('> [!按例子的证明] 正在生成…').length - 1,
    1)
  same('a pending answer for an address with no 条目 prints nothing',
    projectNoteMarkdown(pendingNotebook, SOURCE, {
      view: 'full',
      pendingAnswers: [
        { action: 'walk', address: 'thm-thm-9.9' },
        { action: 'bogus', address: 'thm-thm-2.1' },
        { action: 'check', address: 'not an address' },
      ],
    }),
    before.markdown)
  ok('a pending answer follows a 待写 row too',
    projectNoteDocument({ format: 1, cards: [] }, SOURCE, {
      view: 'full',
      skeleton: true,
      pendingAnswers: [{ action: 'check', address: 'thm-thm-2.1' }],
    }).markdown.includes('> [!定理] 定理 2.1 基本定理 · 第 5 页\n> 待写'
      + '\n\n> [!检验] 正在生成…\n> 正在生成…'))
}

/* ------------------------- the figure callout's illustration id (2026-12-15) -- */
{
  // A companion illustration is a note-level insert whose whole body is one
  // Markdown image. The descriptor names its id only for a `figure` block whose
  // image target is exactly `<id>.svg`; other callouts, other targets and
  // malformed ids keep the old descriptor shape and the Markdown is untouched.
  const FIGURE_ID = 'fig-6f91ec74a5e346d9'
  const c17Figure = block('figure', {
    title: '矩形上连续函数的含参积分连续性',
    text: `![图](${FIGURE_ID}.svg)`,
  })
  const c17Document = projectNoteDocument({
    format: 1,
    cards: [card('thm-thm-2.1', 'theorem', [
      block('guide-card', { fields: { condition: '条件一' } }),
      c17Figure,
    ])],
  }, SOURCE, 'full')
  same('a figure callout whose image is one illustration names the figure id on its descriptor',
    c17Document.callouts.find(item => item.block === c17Figure.id),
    { address: 'thm-thm-2.1', anchorId: false, block: c17Figure.id, hidden: false, link: '', figure: FIGURE_ID })
  ok('the projection keeps the figure image Markdown byte-identical',
    c17Document.markdown.includes(`> [!图] 矩形上连续函数的含参积分连续性\n> ![图](${FIGURE_ID}.svg)`),
    c17Document.markdown)
  same('only the figure callout of the document gains the figure field',
    c17Document.callouts.filter(item => 'figure' in item).length, 1)

  const projectFigure = text => {
    const figure = block('figure', { title: '图', text })
    const doc = projectNoteDocument({ format: 1, cards: [card('thm-thm-2.1', 'theorem', [figure])] }, SOURCE, 'full')
    const descriptor = doc.callouts.find(item => item.block === figure.id)
    return { doc, descriptor: descriptor ?? null }
  }

  // The first valid Markdown image reference wins; a non-image mention of the
  // same file name, or an image target that is not a bare `<id>.svg`, is not a
  // figure reference. An id must be the illustration schema's short shape.
  const firstValid = projectFigure('说明 ![图](../fig-bad.svg) ![图](fig-first.svg) ![图](fig-second.svg)')
  same('the first valid figure image reference names the id, later images are ignored',
    firstValid.descriptor.figure, 'fig-first')
  const badTargets = [
    '![图](../fig-parent.svg)',
    '![图](sub/fig-dir.svg)',
    '![图](https://example.com/fig-url.svg)',
    '![图](fig-query.svg?x=1)',
    '![图](fig-frag.svg#a)',
    '![图](fig-not-svg.png)',
    '![图](图.svg)',
    '![图](1fig-digit.svg)',
    '![图](fig-bad id.svg)',
    '![图](<fig-bad id.svg>)',
    `![图](${'a'.repeat(33)}.svg)`,
    '图见 fig-plain.svg',
    '![图](fig-no-close.svg',
    '![图]()',
    '![图](fig-svg.svg", "x)',
  ]
  ok('a figure image target outside the bare `<id>.svg` shape adds no figure field',
    badTargets.every(text => {
      const { descriptor } = projectFigure(text)
      return descriptor !== null && descriptor.address === 'thm-thm-2.1' && !('figure' in descriptor)
    }),
    badTargets.map(text => [text, projectFigure(text).descriptor])
  )
  same('a 32-character illustration id is the longest accepted id',
    projectFigure(`![图](${'a'.repeat(32)}.svg)`).descriptor.figure, 'a'.repeat(32))
  const noFigure = projectFigure('图 没有图片引用').descriptor
  same('a figure block whose text has no usable image keeps the old five-field descriptor',
    noFigure,
    { address: 'thm-thm-2.1', anchorId: false, block: noFigure.block, hidden: false, link: '' })

  const sameTextOtherType = block('guide-card', { text: `![图](${FIGURE_ID}.svg)` })
  const otherTypeDoc = projectNoteDocument({
    format: 1,
    cards: [card('thm-thm-2.1', 'theorem', [sameTextOtherType])],
  }, SOURCE, 'full')
  same('the same image reference on a non-figure callout adds no figure field',
    otherTypeDoc.callouts.find(item => item.block === sameTextOtherType.id),
    { address: 'thm-thm-2.1', anchorId: true, block: sameTextOtherType.id, hidden: false, link: '' })
  ok('a non-figure callout carrying the image text still renders it',
    otherTypeDoc.markdown.includes(`![图](${FIGURE_ID}.svg)`), otherTypeDoc.markdown)
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`NOTE-PROJECTION FAILED (${failures})`)
  process.exit(1)
}
console.log('note-projection ok')
