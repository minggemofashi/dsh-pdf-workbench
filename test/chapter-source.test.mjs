/**
 * P4a: the ChapterSource parser and the `source` store.
 *
 *   node test/chapter-source.test.mjs
 *
 * Pure Node: no library path, no Python, no network, no PDF. The chapter
 * fixtures are embedded strings, shrunk from a real `代数学基础` chapter's OCR
 * text (labels, numbering, page headers, a cross-page proof, per-section
 * renumbering) and an English algebra text, an OCR text whose `##` markers are
 * gone (bare numbered section titles), plus a broken-font sample. The store half
 * runs in `os.tmpdir()`.
 *
 * What is frozen here: the record shape and id rules, the degradation paths
 * (empty text, low-quality OCR, glyph loss — never a throw), deterministic ids
 * across two parses, and the store's atomic write / damaged-file / bad-id
 * promises.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chapter-source
 */
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  PARSER_VERSION,
  SOURCE_FORMAT,
  SOURCE_VERSION,
  buildSourceRecord,
  parseChapterSource,
  placeholderId,
  sourceIds,
  stepId,
} from '../src/host/chapter-source.js'
import {
  SOURCE_FORMAT as STORE_FORMAT,
  clearSource,
  readSource,
  sourceFile,
  writeSource,
} from '../src/host/stores/source.js'
import { STORES } from '../src/host/stores/registry.js'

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

/* ------------------------------------------------------------- fixtures -- */

// Shrunk from 《代数学基础》(下册) 第二章 c02 OCR text, which lives at
// `<库>/.pdfdesk/cache/代数学基础/c02/ocr.md` on the author's machine. Only the
// structural lines are kept; the formulas are cut short on purpose.
const CHINESE = String.raw`## 第 1 页

## 第二章 环

### §2.1 环的零因子和单位

例 1 整环是有单位元、无零因子的交换环.

命题 2.1.1 如果 R 是无零因子环，那么在 R 中两个消去律成立：

$$ a\neq0,\quad ab=ac\Longrightarrow b=c. $$

证明 设 R 没有零因子。

(i) 任取 $a \in R$，则 $a \neq 0$；

(ii) 于是 $b = c$.

□

定义 2.1.2 环 R 的一个非空子集 I 叫作 R 的理想.

## 第 2 页

48

代数学基础(下册)

第二章 环

推论 2.1.3 (同构基本定理) 设 $f: R \to \bar R$ 是满同态.

证明 记 $\mathrm{Ker}(f)=I$.

第一步 令 $g: R/I \to \bar R$；

## 第 3 页

49

代数学基础(下册)

第二章 环

第二步 验证 $g$ 是环同构.

□

推论 2.1.3 告诉我们，整环的商域是包含它的极小域.

定理 2.2.1 设 D 是一个整环，

## 第 4 页

50

代数学基础(下册)

那么存在一个以 D 为子环的域.

证明 (i) 令集合

$$ S=\left\{\frac{a}{b}\right\}. $$

## 第 5 页

51

代数学基础(下册)

(ii) 在 Q 中规定加法.

□

例 2 设 F 是一个域，在多项式环 $F[x]$ 中， $I$ 是一个真理想.

## 第 6 页

### §2.2 整环的商域

例 设 $F[x]$ 是一个域 F 上的一元多项式环.

例 1 在整数环 Z 中，任意子环 $nZ$ 都是 Z 的理想.

## 习题二

1. 验证公式 (2).

2. 证明定理 2.2.1 证明中规定的关系是等价关系.

3. 设 I, J 是环 R 的两个理想，证明

(i) $I \cap J$ 是 R 的理想；

(ii) $I + J$ 也是 R 的理想.
`

// Visual group theory style: English labels, `Step N` steps, and a stray `D`
// (an OCR misread of ∎) that must not close or corrupt the proof.
const ENGLISH = String.raw`## 第 1 页

Visual Group Theory

Definition 3.1. A group is a set G together with a binary operation.

Example 3.2. The integers form a group under addition.

Proposition 1. The identity element of a group is unique.

Proof. Suppose e and f are both identities.

Step 1: Then e = ef = f.

Step 2: So e = f.

□

## 第 2 页

Visual Group Theory

Theorem 3.4. Every element of a group has a unique inverse.

Proof. Let a be an element, and suppose ab = e and ac = e.

Step 1: Then b = eb = (ca)b = c(ab) = ce = c.

D

Step 2: Hence b = c and the inverse is unique.

## 第 3 页

Visual Group Theory

Definition 3.5. A subgroup is a subset closed under the operation.
`

// A font whose ToUnicode table is broken: labels come back as private-use
// glyphs, so only the numbers survive. The PUA ratio is far above the 0.5%
// threshold `textQualityOf` uses.
const PUA = [
  '## 第 1 页',
  '',
  '\uE000\uE001 2.2.1 \uE002\uE003 设 D 是整环，那么存在一个以 D 为子环的域。\uE004\uE005',
  '',
  '\uE006\uE007 2.2.2 \uE008 设 I 是环 R 的理想。\uE009\uE00A\uE00B\uE00C',
  '',
  '证明 \uE00D\uE00E\uE00F\uE010\uE011\uE012\uE013\uE014\uE015\uE016\uE017\uE018\uE019\uE01A',
].join('\n')

// P4-EN: an OCR chapter whose `##` markers are gone. Section titles arrive as
// bare `1.1 Definitions` lines — this is the shape of `Serre表示论`'s `ocr.md` —
// beside a numbered sentence and a numbered statement that must not become
// sections, and a running header that repeats a number already opened.
const EN_OCR = [
  '## 第 1 页',
  '',
  '1.1 Definitions',
  '',
  '**Theorem 1.** Let G be a group.',
  '',
  '**Example.** The trivial group is a group.',
  '',
  '## 第 2 页',
  '',
  '**Theorem 2.** Every subgroup of a group is a group.',
  '',
  '1.2. Basic examples',
  '',
  '**Theorem 1.** The integers form a group under addition.',
  '',
  '## 第 3 页',
  '',
  '1.3: Subrepresentations',
  '',
  '**Theorem 3.** The sum of two subrepresentations is a subrepresentation.',
  '',
  '1.4 Let V be a finite-dimensional vector space over an algebraically closed field of characteristic zero',
  '',
  '1.5 Theorem',
  '',
  '1.3: Subrepresentations',
  '',
  '2.1 The sum of two subrepresentations is again a subrepresentation.',
  '',
  '## 第 4 页',
  '',
  '1.6 Tensor product of two representations',
].join('\n')

/* ------------------------------------------------- Chinese chapter shape -- */

const chinese = buildSourceRecord({ book: '代数学基础', code: 'c02', text: CHINESE, provider: 'text', quality: 'ok' })

same('a built record is format 1', chinese.format, 1)
same('a built record carries version 1', chinese.version, SOURCE_VERSION)
same('the built record keeps the book and chapter', [chinese.book, chinese.code], ['代数学基础', 'c02'])
same('the provider is recorded', chinese.provider, 'text')
same('no PDF identity means null', chinese.pdf, null)
same('the chapter title is a section', chinese.sections.map(section => section.title), ['第二章 环', '环的零因子和单位', '整环的商域'])
same('sections carry their page and order',
  chinese.sections.map(section => [section.id, section.page, section.order]),
  [['s-p1-1', 1, 0], ['s-2.1', 1, 1], ['s-2.2', 6, 2]])
same('section ids use the printed number', chinese.sections[1].number, '2.1')

same('the theorem id list is stable and ordered', sourceIds(chinese).theorems,
  ['thm-ex-1', 'thm-thm-2.1.1', 'thm-def-2.1.2', 'thm-cor-2.1.3', 'thm-thm-2.2.1', 'thm-ex-2',
    'ex-s2.2-n1', 'thm-ex-1-s2.2', 'thm-exr-1', 'thm-exr-2', 'thm-exr-3'])

const byId = id => chinese.theorems.find(theorem => theorem.id === id)
same('定理 and 命题 are both thm', [byId('thm-thm-2.1.1').kind, byId('thm-thm-2.2.1').kind], ['thm', 'thm'])
same('定义 is def', byId('thm-def-2.1.2').kind, 'def')
same('推论 is cor', byId('thm-cor-2.1.3').kind, 'cor')
same('例 is ex', [byId('thm-ex-1').kind, byId('thm-ex-2').kind], ['ex', 'ex'])
same('习题 items are exr', [byId('thm-exr-1').kind, byId('thm-exr-3').kind], ['exr', 'exr'])
same('a numbered item keeps its printed number', byId('thm-thm-2.1.1').number, '2.1.1')
same('a parenthesised name becomes the title', byId('thm-cor-2.1.3').title, '同构基本定理')
same('the first 例 1 keeps the bare id', byId('thm-ex-1').number, '1')
same('a 例 1 restarting in §2.2 gets the section prefix', byId('thm-ex-1-s2.2').number, '1')
ok('two 例 1 do not collide', byId('thm-ex-1') !== undefined && byId('thm-ex-1-s2.2') !== undefined
  && byId('thm-ex-1').page === 1 && byId('thm-ex-1-s2.2').page === 6)
same('an unnumbered 例 is scoped by its section', [byId('ex-s2.2-n1').kind, byId('ex-s2.2-n1').number], ['ex', ''])
same('the example statement is its body', byId('thm-ex-1').statement, '整环是有单位元、无零因子的交换环.')
same('the definition keeps its statement', byId('thm-def-2.1.2').statement, '环 R 的一个非空子集 I 叫作 R 的理想.')
ok('a statement keeps its display formula', byId('thm-thm-2.1.1').statement.includes('$$ a\\neq0'), byId('thm-thm-2.1.1').statement)

/* --------------------------------------------------- proofs and steps -- */

same('three proofs are found', sourceIds(chinese).proofs,
  ['proof-thm-thm-2.1.1', 'proof-thm-cor-2.1.3', 'proof-thm-thm-2.2.1'])
same('a proof is linked from its theorem', byId('thm-thm-2.1.1').proofId, 'proof-thm-thm-2.1.1')
same('a theorem without a proof has an empty link', byId('thm-def-2.1.2').proofId, '')
same('a proof names its theorem', chinese.proofs[0].theoremId, 'thm-thm-2.1.1')
same('parenthesised steps are collected',
  chinese.proofs[0].steps.map(step => [step.n, step.page, step.text]),
  [[1, 1, '任取 $a \\in R$，则 $a \\neq 0$；'], [2, 1, '于是 $b = c$.']])
same('a proof step across a page keeps both pages',
  chinese.proofs[1].steps.map(step => step.page), [2, 3])
same('第一步 / 第二步 are steps',
  chinese.proofs[1].steps.map(step => step.text.slice(0, 2)), ['令 ', '验证'])
same('a proof starting with a step keeps that step',
  chinese.proofs[2].steps.map(step => [step.n, step.page, step.text]),
  [[1, 4, '令集合'], [2, 5, '在 Q 中规定加法.']])
same('step ids extend the theorem id',
  sourceIds(chinese).steps,
  ['step-thm-thm-2.1.1-1', 'step-thm-thm-2.1.1-2', 'step-thm-cor-2.1.3-1', 'step-thm-cor-2.1.3-2',
    'step-thm-thm-2.2.1-1', 'step-thm-thm-2.2.1-2'])
same('stepId derives the same id', stepId({ theoremId: 'thm-thm-2.1.1' }, 2), 'step-thm-thm-2.1.1-2')
same('an unattached proof falls back to its own id', stepId({ theoremId: '', id: 'proof-p3-n1' }, 1), 'step-proof-p3-n1-1')
same('stepId without a base is empty', stepId('', 1), '')
same('a figure placeholder id is page-scoped', placeholderId('fig', 12, 1), 'fig-p12-1')
same('a table placeholder id is page-scoped', placeholderId('tbl', 3, 2), 'tbl-p3-2')
same('a placeholder without a page has no id', placeholderId('fig', 0, 1), '')
same('exercise sub-items never become proof steps', sourceIds(chinese).steps.length, 6)
ok('the exercise item keeps its own (i)/(ii) text', byId('thm-exr-3').statement.includes('(i) $I \\cap J$'), byId('thm-exr-3').statement)

/* ------------------------------------------- pages, headers, pageEnd -- */

same('a theorem keeps the page of its label', [byId('thm-thm-2.2.1').page, byId('thm-thm-2.2.1').pageEnd], [3, 4])
same('a cross-page statement keeps the whole text', byId('thm-thm-2.2.1').statement, '设 D 是一个整环，\n那么存在一个以 D 为子环的域.')
ok('page furniture is not part of a statement',
  !byId('thm-thm-2.2.1').statement.includes('代数学基础') && !byId('thm-thm-2.2.1').statement.includes('50'),
  byId('thm-thm-2.2.1').statement)
ok('no statement carries the running chapter line',
  chinese.theorems.every(theorem => !theorem.statement.includes('第二章 环')))
same('an unnumbered section uses its page', chinese.sections[0].id, 's-p1-1')
same('the page count comes from the markers', chinese.quality.pageCount, 6)

/* -------------------------------------------------- back-references -- */

const references = chinese.theorems.filter(theorem => theorem.id.startsWith('thm-cor-2.1.3-s'))
same('a numbered back-reference is not a second theorem', references, [])
same('the reference did not break the id order', chinese.theorems.length, 11)

/* ------------------------------------------------------ quality block -- */

same('quality names the provider', chinese.quality.provider, 'text')
same('label loss is false on clean text', chinese.quality.labelLoss, false)
same('clean text has no warnings', chinese.quality.warnings, [])
ok('quality counts visible characters', chinese.quality.chars > 200, chinese.quality.chars)

/* --------------------------------------------------------- determinism -- */

const first = sourceIds(buildSourceRecord({ book: '代数学基础', code: 'c02', text: CHINESE }))
const second = sourceIds(buildSourceRecord({ book: '代数学基础', code: 'c02', text: CHINESE }))
same('parsing the same chapter twice gives the same ids', first, second)
ok('every id is unique', new Set([...first.sections, ...first.theorems, ...first.proofs, ...first.steps]).size
  === first.sections.length + first.theorems.length + first.proofs.length + first.steps.length)

/* ------------------------------------------------------ English labels -- */

const english = buildSourceRecord({ book: 'Visual group theory', code: 'c03', text: ENGLISH, provider: 'text' })
same('English labels map to the same kinds',
  english.theorems.map(theorem => [theorem.id, theorem.kind]),
  [['thm-def-3.1', 'def'], ['thm-ex-3.2', 'ex'], ['thm-thm-1', 'thm'], ['thm-thm-3.4', 'thm'], ['thm-def-3.5', 'def']])
same('an English statement drops the number and the period', english.theorems[0].statement, 'A group is a set G together with a binary operation.')
same('an English proof is attached', english.theorems[2].proofId, 'proof-thm-thm-1')
same('Step lines are steps', english.proofs[0].steps.map(step => step.text), ['Then e = ef = f.', 'So e = f.'])
same('a stray D neither closes the proof nor becomes a step',
  english.proofs[1].steps.map(step => step.n), [1, 2])
ok('the repeated English header does not reach a statement',
  english.theorems.every(theorem => !theorem.statement.includes('Visual Group Theory')))
same('the last definition starts a new statement page', [english.theorems[4].page, english.theorems[4].pageEnd], [3, 3])

// A bold label (`**Example.** When…`) leaves its closing `**` and separator at
// the head of the body; the parser strips that decoration, not an emphasis mark
// the statement itself carries.
const boldLabels = parseChapterSource({
  text: [
    '## 第 1 页',
    '',
    '**Example.** When the $W_i$ are of dimension 1, the representation V is said to be monomial.',
    '',
    '**Theorem 4.** If $A$ then $B$.',
    '',
    'Theorem 5. ** If $C$ then $D$.',
    '',
    '定理 6. 若 $A^{**}$ 则 $B$。',
  ].join('\n'),
})
same('a bold label leaves no closing mark or period at the head of a statement',
  boldLabels.theorems.map(theorem => theorem.statement),
  ['When the $W_i$ are of dimension 1, the representation V is said to be monomial.',
    'If $A$ then $B$.', 'If $C$ then $D$.', '若 $A^{**}$ 则 $B$。'])

/* -------------------------- P4-EN: bare numbered section titles (OCR) -- */

const enOcr = buildSourceRecord({ book: 'Representation theory', code: 'c01', text: EN_OCR, provider: 'ocr' })

same('a bare `1.1 Definitions` line is a section, with its page and order',
  enOcr.sections.map(section => [section.id, section.title, section.page, section.order]),
  [['s-1.1', 'Definitions', 1, 0], ['s-1.2', 'Basic examples', 2, 1],
    ['s-1.3', 'Subrepresentations', 3, 2], ['s-1.6', 'Tensor product of two representations', 4, 3]])
same('`1.1.` and `1.1:` keep the printed number and drop the separator',
  enOcr.sections.map(section => section.number), ['1.1', '1.2', '1.3', '1.6'])
same('a long numbered sentence is not a section',
  enOcr.sections.some(section => section.number === '1.4'), false)
same('a numbered theorem-like line is not a section',
  enOcr.sections.some(section => section.number === '1.5'), false)
same('a numbered line ending like a sentence is not a section',
  enOcr.sections.some(section => section.number === '2.1'), false)
same('a repeated section number does not open a second section',
  enOcr.sections.filter(section => section.number === '1.3').length, 1)
same('a statement belongs to the bare-text section it sits in',
  enOcr.theorems.map(theorem => theorem.id),
  ['thm-thm-1', 'ex-s1.1-n1', 'thm-thm-2', 'thm-thm-1-s1.2', 'thm-thm-3'])
same('the record states the parser generation it was built with',
  [enOcr.parserVersion, PARSER_VERSION], [6, 6])

/* --------------------------- parser v4: one printed section, one entry -- */
// The 袁荣常微分方程 c05 report (2026-12-13): a chapter with six sections showed
// twenty-eight, because every page's running header (`5.1 Picard存在和唯一性定理`
// / `5.1 … 167`) was taken for a new section — and every one of them could be
// generated again over the same pages. A printed number that already exists is
// the same section; a deeper number (`5.1.1`) is a sub-heading inside it; a
// trailing page number belongs to the header, not to the title.
const RUNNING = [
  '## 第 1 页', '', '## 5.1 Picard存在和唯一性定理', '',
  '定理 5.1 Picard 定理 设 f 在区域 D 内连续.', '',
  '## 第 2 页', '', '5.1 Picard存在和唯一性定理 167', '',
  '定义 5.1 设函数 f(x,y) 满足 Lipschitz 条件.', '',
  '5.1.1 Picard 存在和唯一性定理', '',
  '定理 5.2 设 f 在区域上连续，则解存在.', '',
  '## 第 3 页', '', '## 5.4 解的延伸 193', '',
  '定理 5.4 解可以延伸到边界.', '',
  '## 第 4 页', '', '5.4 解的延伸', '',
  '定理 5.5 延伸的唯一性.', '',
].join('\n')
const running = parseChapterSource({ text: RUNNING, provider: 'ocr' })
same('parser v4: a repeated running header is not a second section',
  running.sections.map(section => section.number), ['5.1', '5.4'])
same('parser v4: each section keeps the first printed title',
  running.sections.map(section => section.title), ['Picard存在和唯一性定理', '解的延伸'])
ok('parser v4: a header page number is not part of the title',
  running.sections.every(section => !/\s+\d{1,4}$/u.test(section.title)),
  running.sections.map(section => section.title))
ok('parser v4: a sub-heading folds into the section above it',
  running.theorems.some(theorem => theorem.number === '5.2')
  && running.sections.find(section => section.number === '5.1') !== undefined,
  running.theorems.map(theorem => theorem.number))
ok('parser v4: the repeated page still indexes its own statements',
  running.theorems.some(theorem => String(theorem.statement ?? '').includes('Lipschitz')
    && theorem.page === 2),
  running.theorems.map(theorem => [theorem.number, theorem.page, theorem.statement]))

/* ------------------- parser v5: the 选读 mark and running headers -- */
// 袁荣常微分方程 c05 prints §5.2 as `*§5.2 Peano存在性定理的证明` (the asterisk
// marks a selectable reading). The section was invisible in the notes, and its
// running header opens page 13 *before* the last two items of 习题 5.1 — so
// opening the section on the header silently dropped those two items.
const STARRED_RUNNING = [
  '## 第 1 页', '', '## 5.1 第一节', '',
  '定理 5.1 甲命题.', '',
  '## 习题 5.1', '', '1. 第一题.', '',
  '## 第 2 页', '', '*§5.2 Peano 存在性定理的证明', '', '177', '',
  '2. 第二题.', '',
  '### *§5.2 Peano 存在性定理的证明', '',
  '定理 5.2 乙命题.', '',
].join('\n')
const starredRunning = parseChapterSource({ text: STARRED_RUNNING, provider: 'ocr' })
same('parser v5: a starred section sign opens the section the book printed',
  starredRunning.sections.map(section => section.number), ['5.1', '5.2'])
same('parser v5: the mark is not part of the title',
  starredRunning.sections.map(section => section.title), ['第一节', 'Peano 存在性定理的证明'])
ok('parser v5: a header before the previous section\'s tail does not cut it off',
  starredRunning.theorems.filter(theorem => theorem.page === 2).length >= 2,
  starredRunning.theorems.map(theorem => [theorem.number, theorem.page]))
ok('parser v5: a starred list item is still content, not a section',
  parseChapterSource({ text: '## 第 1 页\n\n## 5.1 节\n\n*3. 证明推论 5.2.\n', provider: 'ocr' })
    .sections.map(section => section.number).join(',') === '5.1')
ok('parser v5: a starred sign with no marked heading still opens a section',
  parseChapterSource({ text: '## 第 1 页\n\n*§1.2 选读节\n\n定理 1.2 甲.\n', provider: 'ocr' })
    .sections.map(section => [section.number, section.title].join('|'))
    .join(',') === '1.2|选读节')

/* ---------------------------------------------------------- degradation -- */

const empty = parseChapterSource({ text: '' })
same('empty text: no sections', empty.sections, [])
same('empty text: no theorems', empty.theorems, [])
same('empty text: no proofs', empty.proofs, [])
same('empty text: a no-text warning', empty.warnings, ['no-text'])
same('empty text: no pages', empty.pages, 0)

const scanOnly = parseChapterSource({ text: '## 第 1 页\n\n（本页无文本，可能是扫描页）\n\n## 第 2 页\n\n（本页无文本，可能是扫描页）' })
same('a scanned chapter degrades instead of throwing', [scanOnly.sections, scanOnly.theorems, scanOnly.warnings], [[], [], ['no-text']])

const lowText = parseChapterSource({ text: CHINESE, provider: 'text', quality: 'low' })
ok('low-quality text is still parsed and flagged', lowText.theorems.length === 11 && lowText.warnings.includes('quality-low'), lowText.warnings)

const lowOcr = buildSourceRecord({ book: '书', code: 'c01', text: CHINESE, provider: 'ocr', quality: 'low' })
same('low-quality OCR is not parsed at all', [lowOcr.sections, lowOcr.theorems, lowOcr.proofs], [[], [], []])
same('low-quality OCR says why', lowOcr.quality.warnings, ['ocr-low-quality'])

const pua = buildSourceRecord({ book: '代数学基础', code: 'c02', text: PUA, provider: 'text', quality: 'low' })
same('glyph loss is flagged', pua.quality.labelLoss, true)
ok('glyph loss is a warning', pua.quality.warnings.includes('label-loss'), pua.quality.warnings)
same('the numbers survive a broken font', pua.theorems.map(theorem => theorem.number), ['2.2.1', '2.2.2'])
same('the numbers carry the ids', pua.theorems.map(theorem => theorem.id), ['thm-thm-2.2.1', 'thm-thm-2.2.2'])
same('a proof still attaches to the numbered item', pua.theorems[1].proofId, 'proof-thm-thm-2.2.2')

const noMarkers = parseChapterSource({ text: '### §1 群\n\n证明 显然.\n\n定理 1.1 设 G 是一个群.' })
same('no page markers reads as one page', noMarkers.pages, 1)
same('no page markers is a warning', noMarkers.warnings, ['no-page-markers'])
same('the section and theorem survive without pages',
  [noMarkers.sections[0].page, noMarkers.theorems[0].page], [1, 1])
ok('an unattached proof is still addressable', noMarkers.proofs[0].id === 'proof-p1-n1', noMarkers.proofs)

let threw = false
try {
  parseChapterSource(null)
  parseChapterSource({ text: 42 })
  parseChapterSource(undefined)
  buildSourceRecord(undefined)
  sourceIds(null)
} catch {
  threw = true
}
ok('garbage input never throws', threw === false)

const sheets = buildSourceRecord({})
same('a record from nothing is still shaped', [sheets.format, sheets.provider, sheets.pdf], [1, 'text', null])
same('figures and tables stay empty in v1', [sheets.figures, sheets.tables], [[], []])
same('figures and tables stay empty on a real chapter', [chinese.figures, chinese.tables], [[], []])

const withPdf = buildSourceRecord({ text: CHINESE, pdf: { size: 1200, mtimeMs: 99, pages: 6 } })
same('the PDF identity is carried through', withPdf.pdf, { size: 1200, mtimeMs: 99, pages: 6 })
same('an unusable PDF identity is null', buildSourceRecord({ text: CHINESE, pdf: { size: 'x' } }).pdf, null)

/* ------------------------------------------------------------- the store -- */

same('the store and parser agree on the format', STORE_FORMAT, SOURCE_FORMAT)

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-source-'))
const library = { libraryDir: join(root, 'library') }
const expectedFile = join(root, 'library', '.pdfdesk', 'source', '代数学基础', 'c02.json')
same('sourceFile lives under .pdfdesk/source', sourceFile(library, '代数学基础', 'c02'), expectedFile)
same('sourceFile accepts a bare root', sourceFile(library.libraryDir, '代数学基础', 'c02'), expectedFile)
same('a path-ish book is refused', sourceFile(library, '../坏', 'c02'), '')
same('a traversal book is refused', sourceFile(library, '..', 'c02'), '')
same('a non-chapter code is refused', sourceFile(library, '代数学基础', 'ch1'), '')
same('no library root means no file', sourceFile({}, '代数学基础', 'c02'), '')
same('a missing record reads as null', await readSource(library, '代数学基础', 'c02'), null)

const toWrite = buildSourceRecord({
  book: '别的书',
  code: 'c99',
  text: CHINESE,
  provider: 'text',
  pdf: { size: 10, mtimeMs: 20, pages: 6 },
})
const written = await writeSource(library, '代数学基础', 'c02', toWrite)
ok('writing returns the stored record', written !== null && written.format === 1 && written.book === '代数学基础', written.book)
ok('the record lands on the addressed path', existsSync(expectedFile))
const raw = JSON.parse(await readFile(expectedFile, 'utf8'))
same('the file on disk is format 1, version 1', [raw.format, raw.version], [1, 1])
same('the file is addressed by the arguments, not the record', [raw.book, raw.code], ['代数学基础', 'c02'])
same('the file keeps the parsed ids', raw.theorems.map(theorem => theorem.id), toWrite.theorems.map(theorem => theorem.id))
const leftovers = await readdir(join(root, 'library', '.pdfdesk', 'source', '代数学基础'))
ok('no temp file is left behind', leftovers.every(name => !name.endsWith('.tmp')), leftovers)

const back = await readSource(library, '代数学基础', 'c02')
same('reading back gives the same ids', sourceIds(back), sourceIds(toWrite))
same('reading back keeps the PDF identity', back.pdf, { size: 10, mtimeMs: 20, pages: 6 })
same('reading back keeps the quality block', back.quality.warnings, [])
same('reading back keeps the parser generation', back.parserVersion, PARSER_VERSION)
ok('reading back keeps a timestamp', typeof back.updatedAt === 'number' && back.updatedAt > 0, back.updatedAt)

await writeFile(expectedFile, '{ this is not json', 'utf8')
same('a damaged file reads as null', await readSource(library, '代数学基础', 'c02'), null)
await writeFile(expectedFile, JSON.stringify({ format: 2, sections: [] }), 'utf8')
same('a file at another format reads as null', await readSource(library, '代数学基础', 'c02'), null)
await writeFile(expectedFile, JSON.stringify({ format: 1, book: '别的书', code: 'c99', theorems: 'nope' }), 'utf8')
const rescued = await readSource(library, '代数学基础', 'c02')
same('a hand-edited file cannot claim another chapter', [rescued.book, rescued.code], ['代数学基础', 'c02'])
same('a broken list field reads as empty', [rescued.theorems, rescued.proofs], [[], []])

let refused = false
try {
  await writeSource(library, '代数学基础', 'c02', { format: 2, sections: [] })
} catch {
  refused = true
}
ok('an unsupported format is refused', refused)
refused = false
try {
  await writeSource(library, '代数学基础', 'c02', { sections: [] })
} catch {
  refused = true
}
ok('a record without format 1 is refused', refused)
refused = false
try {
  await writeSource(library, '../坏', 'c02', rewrittenSource())
} catch {
  refused = true
}
ok('a bad book is refused on write', refused)

/** A minimal valid record, for the refusal checks above. */
function rewrittenSource() {
  return { format: 1, sections: [], theorems: [], proofs: [], figures: [], tables: [] }
}

same('clearing removes the file', await clearSource(library, '代数学基础', 'c02'), true)
same('clearing an absent file is a no-op', await clearSource(library, '代数学基础', 'c02'), false)
same('a bad chapter clears nothing', await clearSource(library, '../坏', 'c02'), false)

/* ----------------------------------------------------------- registry -- */

const entry = STORES.find(store => store.id === 'source')
ok('the registry knows the source store', entry !== undefined)
same('the source store is library-scoped', entry.scope, 'library')
same('the source store is source.js', entry.module, './source.js')
ok('the registry states the format', entry.format.startsWith('format 1:'), entry.format)

/* ------------------------------------------------------------ finish -- */

await rm(root, { recursive: true, force: true })

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`CHAPTER-SOURCE FAILED (${failures})`)
  process.exit(1)
}
console.log('chapter-source ok')
