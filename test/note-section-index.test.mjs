/**
 * The note projection's section placement when OCR lost a section heading page.
 *
 *   node test/note-section-index.test.mjs
 *
 * 袁荣常微分方程 c06: §6.2's real heading is on p4, which OCR returned as
 * `（本页无文本）`; the first text the parser saw for that section is the p6
 * running header `§6.2 Lyapunov稳定性`, so `sections[s-6.2].page` is 6. The
 * page rule then gave p5's 定义 6.2–6.4, 例 6.1 and its proof to §6.1, while
 * §6.2 already owned 定理 6.1 and all 11 习题二 cards. This file freezes:
 *   - the corrected effective starts (s-6.2 → p5) from `effectiveSectionsOf`;
 *   - that p5's records move together and §6.3's own records stay in §6.3;
 *   - that the exercise map / exercise plan is unchanged — the 习题二 group
 *     stays under §6.2, never under §6.1, and its old per-problem cards
 *     collapse into one summary card;
 *   - that a normal chapter keeps its stored section pages and placement.
 *
 * Pure Node: no file, no clock, no DOM.
 * @module dsh-pdf-workbench/test/note-section-index
 */
import {
  effectiveSectionsOf,
  exerciseSectionIdsOf,
  projectNoteDocument,
  sectionForTheorem,
} from '../src/host/note-projection.js'
import { noteSectionAddresses, noteSectionRange } from '../src/host/note-task.js'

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

const STEM = '袁荣常微分方程 第六章 定性理论初步 习题二 解答'

/** One theorem row with every field `buildNoteIndex` reads. */
function theorem(id, kind, number, page, title = '') {
  return { id, kind, number, title, page, pageEnd: page, statement: `正文 ${id}`, proofId: '' }
}

/**
 * A compressed copy of the real c06 shape: an unnumbered §6.1 of prose
 * definitions on p1–3, §6.2 declared at p6 (its heading page p4 was lost), p5
 * carrying 定义 6.2/6.3/6.4 + 例 6.1 + its proof before the declared start,
 * 定理 6.1 on p6, and 11 习题二 records printed p16–17 where §6.3 opens.
 */
function c06LikeSource() {
  const exr = []
  for (let n = 1; n <= 11; n += 1) {
    const page = n <= 3 ? 16 : 17
    exr.push(theorem(`thm-exr-${n}`, 'exr', String(n), page))
  }
  return {
    format: 1,
    version: 1,
    book: '袁荣常微分方程',
    code: 'c06',
    provider: 'ocr',
    parserVersion: 9,
    sections: [
      { id: 's-6.1', number: '6.1', title: '动力系统概念', page: 1, order: 0 },
      { id: 's-6.2', number: '6.2', title: 'Lyapunov稳定性', page: 6, order: 1 },
      { id: 's-6.3', number: '6.3', title: '平面动力系统', page: 17, order: 2 },
    ],
    theorems: [
      theorem('def-prose-a', 'def', '', 1, '自治系统'),
      theorem('def-prose-b', 'def', '', 2, '轨线'),
      theorem('def-prose-c', 'def', '', 3, '流'),
      theorem('thm-def-6.2', 'def', '6.2', 5),
      theorem('thm-def-6.3', 'def', '6.3', 5),
      theorem('thm-def-6.4', 'def', '6.4', 5),
      { ...theorem('thm-ex-6.1', 'ex', '6.1', 5), proofId: 'proof-thm-ex-6.1' },
      theorem('thm-thm-6.1', 'thm', '6.1', 6),
      theorem('thm-ex-6.2', 'ex', '6.2', 7),
      theorem('thm-ex-6.7', 'ex', '6.7', 15),
      ...exr,
      theorem('thm-thm-6.6', 'thm', '6.6', 23),
    ],
    proofs: [{ id: 'proof-thm-ex-6.1', theoremId: 'thm-ex-6.1', steps: [] }],
    figures: [],
    tables: [],
  }
}

/** One stored card with a guide-card block (block ids are deterministic). */
function guideCard(address, name) {
  return {
    id: `card-${address}`,
    address,
    kind: 'definition',
    blocks: [{
      id: `blk-${address}`,
      type: 'guide-card',
      fields: { name },
      text: `笔记 ${address}`,
    }],
    hidden: false,
    deletedAt: null,
  }
}

/** One legacy stored linked exercise card, the shape old auto-sync wrote. */
function exerciseCard(n) {
  const address = `thm-exr-${n}`
  return {
    id: `card-${address}`,
    address,
    kind: 'exercise',
    title: `习题二 · 第 ${n} 题`,
    page: n <= 3 ? 16 : 17,
    blocks: [{
      id: `blk-${address}`,
      type: 'exercise',
      title: `习题二 · 第 ${n} 题`,
      text: `打开《习题二 解答》第 ${n} 题`,
      link: STEM,
    }],
    hidden: false,
    deletedAt: null,
  }
}

/** The notebook: every c06-like entry has a card, plus the 11 exercise cards. */
function c06LikeNotebook() {
  const guide = [
    ['s-6.1', '动力系统概念'],
    ['def-prose-a', '自治系统'],
    ['def-prose-b', '轨线'],
    ['def-prose-c', '流'],
    ['thm-def-6.2', '渐近稳定性'],
    ['thm-def-6.3', '全局渐近稳定性'],
    ['thm-def-6.4', '不稳定性'],
    ['thm-ex-6.1', '稳定但非渐近稳定'],
    ['proof-thm-ex-6.1', '例6.1的证明'],
    ['thm-thm-6.1', '线性方程组零解稳定性'],
    ['thm-ex-6.2', '例6.2'],
    ['thm-ex-6.7', '例6.7'],
    ['thm-thm-6.6', '初等奇点类型的判定'],
  ].map(([address, name]) => guideCard(address, name))
  const exr = []
  for (let n = 1; n <= 11; n += 1) exr.push(exerciseCard(n))
  return {
    format: 1,
    version: 1,
    book: '袁荣常微分方程',
    code: 'c06',
    updatedAt: 1,
    cards: [...guide, ...exr],
    prune: [],
  }
}

/** The part of the projected Markdown under one `## …` heading. */
function sectionBlock(markdown, headingPrefix) {
  const start = markdown.indexOf(`\n## ${headingPrefix}`)
  if (start < 0) return ''
  const rest = markdown.slice(start + 1)
  const next = rest.indexOf('\n## ', 4)
  return next < 0 ? rest : rest.slice(0, next)
}

/* --------------------------------------------- the lost-heading c06 shape -- */

{
  const source = c06LikeSource()
  const notebook = c06LikeNotebook()
  const exercises = [{
    stem: STEM,
    label: '习题二',
    addresses: Array.from({ length: 11 }, (_, index) => `thm-exr-${index + 1}`),
  }]

  const effective = effectiveSectionsOf(source.theorems, source.sections)
  same('a lost heading page pulls only the declared start back one page (6 → 5)',
    effective.map(section => section.page), [1, 5, 17])
  same('the effective sections never mutate the stored source',
    [source.sections[0].page, source.sections[1].page, source.sections[2].page], [1, 6, 17])
  same('sectionForTheorem reads the corrected start: 例 6.1 on p5 is §6.2',
    sectionForTheorem(source.theorems.find(item => item.id === 'thm-ex-6.1'), effective)?.id, 's-6.2')
  same('定理 6.1 on p6 stays in §6.2',
    sectionForTheorem(source.theorems.find(item => item.id === 'thm-thm-6.1'), effective)?.id, 's-6.2')
  same('定理 6.6 on p23 stays in §6.3',
    sectionForTheorem(source.theorems.find(item => item.id === 'thm-thm-6.6'), effective)?.id, 's-6.3')
  same('the whole p5 band is one section: 定义 6.2–6.4 and 例 6.1',
    ['thm-def-6.2', 'thm-def-6.3', 'thm-def-6.4', 'thm-ex-6.1'].map(id => (
      sectionForTheorem(source.theorems.find(item => item.id === id), effective)?.id
    )), ['s-6.2', 's-6.2', 's-6.2', 's-6.2'])
  // The running-header page need not itself carry a numbered record: the lost
  // heading page is proven by the detached, section-numbered band alone.
  const noPageRecord = {
    ...source,
    theorems: source.theorems.filter(item => item.id !== 'thm-thm-6.1'),
  }
  same('the declared start page need not itself carry a record',
    effectiveSectionsOf(noPageRecord.theorems, noPageRecord.sections).map(section => section.page),
    [1, 5, 17])

  const projected = projectNoteDocument(notebook, source, { view: 'full', exercises })
  const s61 = sectionBlock(projected.markdown, '§6.1')
  const s62 = sectionBlock(projected.markdown, '§6.2')
  const s63 = sectionBlock(projected.markdown, '§6.3')

  ok('§6.1 keeps its own prose definitions',
    ['定义 自治系统', '定义 轨线', '定义 流'].every(label => s61.includes(label)), s61)
  ok('§6.1 no longer contains 定义 6.2/6.3/6.4, 例 6.1 or its proof',
    ['定义 6.2', '定义 6.3', '定义 6.4', '例 6.1', '证明（例 6.1）', '定理 6.1'].every(label => !s61.includes(label)), s61)
  ok('§6.2 opens with 定义 6.2, 6.3, 6.4 and 例 6.1',
    ['定义 6.2 渐近稳定性', '定义 6.3 全局渐近稳定性', '定义 6.4 不稳定性', '例 6.1 稳定但非渐近稳定']
      .every(label => s62.includes(label)), s62)
  ok('§6.2 keeps the 例 6.1 proof and the p6 定理 6.1',
    s62.includes('证明（例 6.1）') && s62.includes('定理 6.1') && s62.includes('例 6.2'), s62)
  ok('§6.3 keeps only its own records',
    s63.includes('定理 6.6') && !s63.includes('定义 6.2') && !s63.includes('定理 6.1'), s63)
  ok('the 11 old per-problem cards collapse into one 习题二 summary inside §6.2',
    s62.includes('> [!习题] 习题二 · 第 16 页\n> 本节有 11 道习题 · 打开《习题二 解答》')
    && !s62.includes('习题二 · 第 1 题') && !s62.includes('习题二 · 第 11 题'), s62)
  ok('no 习题二 summary or old problem card prints under §6.1',
    !s61.includes('习题二 · 第 16 页') && !s61.includes('打开《习题二 解答》')
    && !s61.includes('习题二 · 第 1 题'), s61)

  // Order inside §6.2: p5 statements, their proof, then the p6 theorem; the
  // exercise cards close the section after 例 6.7 (exercises always sort last).
  const at = needle => s62.indexOf(needle)
  ok('§6.2 order is 定义 6.2 → 例 6.1 → proof → 定理 6.1 → 例 6.2 → 例 6.7 → 习题二',
    at('定义 6.2') < at('例 6.1') && at('例 6.1') < at('证明（例 6.1）')
    && at('证明（例 6.1）') < at('定理 6.1') && at('定理 6.1') < at('例 6.2')
    && at('例 6.2') < at('例 6.7') && at('例 6.7') < at('习题二 · 第 16 页'), s62)

  same('the cover counts follow the corrected placement and count the exercise group once (4 / 9 / 1)',
    projected.cover.sections.map(section => [section.number, section.count]),
    [['6.1', 4], ['6.2', 9], ['6.3', 1]])
  same('the cover totals the 13 guide cards plus one exercise summary', projected.cover.totalCards, 14)

  // The exercise map must not move: all 11 problems are 习题二 of §6.2 both from
  // the stored section starts and from the effective ones. That map is what
  // `exerciseGroupsOf` and the projection plan consume.
  const expected = Object.fromEntries(Array.from({ length: 11 }, (_, index) => [`thm-exr-${index + 1}`, 's-6.2']))
  same('exerciseSectionIdsOf maps all 11 习题二 problems to s-6.2',
    Object.fromEntries(exerciseSectionIdsOf(source.theorems, source.sections)), expected)
  same('effective starts do not change the exercise mapping',
    Object.fromEntries(exerciseSectionIdsOf(source.theorems, effective)), expected)
  same('only the one group descriptor carries the product link under §6.2',
    projected.callouts.filter(item => item.address.startsWith('thm-exr-') && item.link === STEM)
      .map(item => [item.address, item.label, item.exercises.length]),
    [['thm-exr-1', '习题二', 11]])
  same('no §6.1 descriptor owns an 习题 address',
    projected.callouts.slice(0, projected.callouts.findIndex(item => item.address === 'thm-def-6.2'))
      .filter(item => item.address.startsWith('thm-exr-')).map(item => item.address), [])
  // A notebook without old linked exercise blocks gets the same derived summary.
  const legacy = c06LikeNotebook()
  legacy.cards = legacy.cards.filter(card => card.kind !== 'exercise')
  const legacyProjection = projectNoteDocument(legacy, source, { view: 'full', exercises })
  ok('a notebook without old linked blocks keeps the same single 习题二 summary inside §6.2',
    sectionBlock(legacyProjection.markdown, '§6.2')
      .includes('> [!习题] 习题二 · 第 16 页\n> 本节有 11 道习题 · 打开《习题二 解答》')
    && !sectionBlock(legacyProjection.markdown, '§6.1').includes('> [!习题] 习题二'),
    legacyProjection.markdown)
  same('the old per-problem blocks and their absence yield the same cover counts and total',
    [legacyProjection.cover.totalCards, legacyProjection.cover.sections.map(section => section.count)],
    [projected.cover.totalCards, projected.cover.sections.map(section => section.count)])
  const legacySkeleton = projectNoteDocument({ cards: [] }, source, { view: 'full', exercises, skeleton: true })
  ok('the skeleton keeps the 习题二 row in §6.2 even before any card exists',
    sectionBlock(legacySkeleton.markdown, '§6.2').includes('> [!习题] 习题二')
    && !sectionBlock(legacySkeleton.markdown, '§6.1').includes('> [!习题] 习题二'),
    legacySkeleton.markdown)

  // 「生成本节」 reads the same effective starts: §6.1 now owns pages 1–4 only
  // and §6.2 owns pages 5–16, so a §6.1 run can no longer be handed p5's
  // 定义 6.2–6.4, and a §6.2 run does receive them.
  const range61 = noteSectionRange(effective, effective[0], 42)
  const range62 = noteSectionRange(effective, effective[1], 42)
  same('the §6.1 generation window ends before the lost p4/p5 boundary',
    range61, { page: 1, pageEnd: 4 })
  same('the §6.2 generation window starts on p5 and ends before §6.3',
    range62, { page: 5, pageEnd: 16 })
  const owned61 = noteSectionAddresses(source, effective[0], range61)
  const owned62 = noteSectionAddresses(source, effective[1], range62)
  ok('§6.1 no longer offers 定义 6.2–6.4 / 例 6.1 to the model',
    !['thm-def-6.2', 'thm-def-6.3', 'thm-def-6.4', 'thm-ex-6.1', 'proof-thm-ex-6.1']
      .some(address => owned61.has(address)), [...owned61])
  ok('§6.2 offers 定义 6.2–6.4, 例 6.1 and its proof to the model',
    ['thm-def-6.2', 'thm-def-6.3', 'thm-def-6.4', 'thm-ex-6.1', 'proof-thm-ex-6.1', 'thm-thm-6.1']
      .every(address => owned62.has(address)), [...owned62])
}

/* ------------------------------------------------- normal books stay as-is -- */

{
  // A plain book: §2 starts on p5, §1's last statements sit on p4 right before
  // it. No gap before that page band → nothing is pulled back, §1 keeps p4.
  const normal = {
    sections: [
      { id: 's-1', number: '1', title: '集合', page: 1, order: 0 },
      { id: 's-2', number: '2', title: '极限', page: 5, order: 1 },
      { id: 's-3', number: '3', title: '连续', page: 10, order: 2 },
    ],
    theorems: [
      theorem('thm-def-1.1', 'def', '1.1', 1),
      theorem('thm-thm-1.2', 'thm', '1.2', 2),
      theorem('thm-ex-1.3', 'ex', '1.3', 4),
      theorem('thm-thm-2.1', 'thm', '2.1', 5),
      theorem('thm-def-2.2', 'def', '2.2', 7),
      theorem('thm-ex-2.3', 'ex', '2.3', 9),
      theorem('thm-thm-3.1', 'thm', '3.1', 10),
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  same('a normal chapter keeps every stored section page',
    effectiveSectionsOf(normal.theorems, normal.sections).map(section => section.page), [1, 5, 10])
  same('the p4 statement stays in §1 when the boundary is ordinary',
    sectionForTheorem(normal.theorems.find(item => item.id === 'thm-ex-1.3'),
      effectiveSectionsOf(normal.theorems, normal.sections))?.id, 's-1')

  // A one-page detach with no section-number witness is a previous-section tail
  // after a figure page, not a lost heading — it must stay in §1.
  const gapTail = {
    sections: [
      { id: 's-1', number: '1', title: '集合', page: 1, order: 0 },
      { id: 's-2', number: '2', title: '极限', page: 6, order: 1 },
    ],
    theorems: [
      theorem('thm-thm-1.1', 'thm', '1.1', 1),
      theorem('thm-ex-1.2', 'ex', '1.2', 2),
      // p3–4 empty in the record list (figure / blank page)
      theorem('thm-cor-1.3', 'cor', '1.3', 5),
      theorem('thm-ex-1.4', 'ex', '1.4', 5),
      theorem('thm-thm-2.1', 'thm', '2.1', 6),
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  same('a detached p5 tail of §1 without a §2-numbered record is not moved',
    effectiveSectionsOf(gapTail.theorems, gapTail.sections).map(section => section.page), [1,6])

  // Same-page opening (Serre): §2 starts on p5 where §1's last theorem also sits;
  // the page rule + id suffix still decide it, and no start is shifted.
  const samePage = {
    sections: [
      { id: 's-1.3', number: '1.3', title: 'Subrepresentations', page: 3, order: 0 },
      { id: 's-1.4', number: '1.4', title: 'Irreducible representations', page: 5, order: 1 },
      { id: 's-1.5', number: '1.5', title: 'Tensor product', page: 5, order: 2 },
    ],
    theorems: [
      theorem('ex-s1.3-n1', 'ex', '', 3),
      theorem('thm-thm-1', 'thm', '1', 4),
      theorem('thm-thm-2', 'thm', '2', 5),
      theorem('thm-thm-3-s1.5', 'thm', '3', 5),
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  same('sections opening on the same page keep their stored pages',
    effectiveSectionsOf(samePage.theorems, samePage.sections).map(section => section.page), [3, 5, 5])
  same('the pre-heading theorem on p4 stays in §1.3',
    sectionForTheorem(samePage.theorems.find(item => item.id === 'thm-thm-1'),
      effectiveSectionsOf(samePage.theorems, samePage.sections))?.id, 's-1.3')
  same('the restarted-id theorem on the §1.5 page keeps its suffix section',
    sectionForTheorem(samePage.theorems.find(item => item.id === 'thm-thm-3-s1.5'),
      effectiveSectionsOf(samePage.theorems, samePage.sections))?.id, 's-1.5')

  // c05 §5.2 shape: §5.1 runs right up to p12, where a theorem numbered `5.2`
  // (chapter numbering, legitimately §5.1's) sits before §5.2 opens on p13.
  // Because p11 is part of the same continuous run there is no gap, so nothing
  // is moved even though the number equals the next section's.
  const c05Tail = {
    sections: [
      { id: 's-5.1', number: '5.1', title: 'Picard存在和唯一性定理', page: 1, order: 0 },
      { id: 's-5.2', number: '5.2', title: 'Peano 存在性定理的证明', page: 13, order: 1 },
    ],
    theorems: [
      theorem('thm-def-5.1', 'def', '5.1', 2),
      theorem('thm-thm-5.2', 'thm', '5.2', 8),
      theorem('thm-ex-5.2', 'ex', '5.2', 9),
      theorem('thm-thm-5.9', 'thm', '5.9', 10),
      theorem('thm-thm-5.10', 'thm', '5.10', 11),
      theorem('thm-cor-5.2', 'cor', '5.2', 12),
      theorem('thm-def-5.4', 'def', '5.4', 13),
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  same('a continuous p12 tail of §5.1 is not pulled into §5.2 (c05 shape)',
    effectiveSectionsOf(c05Tail.theorems, c05Tail.sections).map(section => section.page), [1, 13])
  same('the chapter-numbered 定理 5.2 on p12 stays in §5.1',
    sectionForTheorem(c05Tail.theorems.find(item => item.id === 'thm-cor-5.2'),
      effectiveSectionsOf(c05Tail.theorems, c05Tail.sections))?.id, 's-5.1')
}

/* --------------------------------------------------------------- finish -- */

if (failures > 0) {
  console.log(`\n${failures} of ${checks} checks failed`)
  process.exit(1)
}
console.log(`\n${checks}/${checks} checks passed`)
console.log('note section index ok')
