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
import { exerciseGroupsOf } from '../src/host/exercise-page.js'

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
  [enOcr.parserVersion, PARSER_VERSION], [13, PARSER_VERSION])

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

/* ---------- parser v10: starred sub-headings and leading-star items -------- */
// 袁荣常微分方程 c06 printed `#### $^{*}$6.3.3 一个例子——摆方程` inside §6.3.
// The inline-maths star hid the deeper number, so it opened a phantom
// unnumbered section (s-p36-1) and every item of 习题 6.3 inherited the next
// section ordinal: 习题四. Its first item may also carry a leading `*` (`*5.`),
// which used to be dropped from the run.
const STARRED_SUBSECTION = [
  '## 第 1 页', '',
  '## 6.2 Lyapunov稳定性', '',
  '### 习题 6.2', '',
  '1. 第二组第一题.', '2. 第二组第二题.', '3. 第二组第三题.', '4. 第二组第四题.', '5. 第二组第五题.', '',
  '## 第 2 页', '',
  '## 6.3 平面动力系统', '',
  '#### $^{*}$6.3.3 一个例子——摆方程', '',
  '正文.', '',
  '### 习题 6.3', '',
  '1. 第三组第一题.', '2. 第三组第二题.', '3. 第三组第三题.', '4. 第三组第四题.',
  '*5. 第三组星号题.', '6. 第三组第六题.', '7. 第三组第七题.', '8. 第三组第八题.',
].join('\n')
const starredSubsection = parseChapterSource({ text: STARRED_SUBSECTION, provider: 'ocr' })
same('parser v10: a starred deeper heading stays inside its numbered section',
  starredSubsection.sections.map(section => section.number), ['6.2', '6.3'])
same('parser v10: the starred exercise run keeps its section label and all eight items',
  exerciseGroupsOf(starredSubsection).map(group => [group.label, group.sectionId, group.problems.map(problem => problem.number)]),
  [['习题二', 's-6.2', ['1', '2', '3', '4', '5']], ['习题三', 's-6.3', ['1', '2', '3', '4', '5', '6', '7', '8']]])
same('parser v10: the leading-star item is an addressable theorem in §6.3',
  starredSubsection.theorems.find(theorem => theorem.number === '5' && theorem.statement.includes('星号题'))?.id,
  'thm-exr-5-s6.3')

// c06 page 4 carries the §6.2 running header at the top, then the tail of
// §6.1 with 习题 6.1, then the real §6.2 heading. The header must not make
// those two problems look like the next section's exercise run.
const RUNNING_EXERCISES = [
  '## 第 1 页', '', '## 6.1 动力系统概念', '', '正文.', '',
  '## 第 2 页', '', '§6.2 Lyapunov稳定性', '', '217', '', '习题6.1', '',
  '1. 第一题.', '2. 第二题.', '',
  '§6.2 Lyapunov稳定性', '', '6.2.1 稳定性定义', '', '正文.', '',
  '## 第 3 页', '', '### 习题 6.2', '', '1. 第三页第一题.', '2. 第三页第二题.', '',
].join('\n')
const runningExercises = parseChapterSource({ text: RUNNING_EXERCISES, provider: 'ocr' })
same('parser v10: a printed exercise number keeps its own section when the next running header opens the page',
  exerciseGroupsOf(runningExercises).map(group => [group.label, group.sectionId, group.problems.map(problem => problem.number)]),
  [['习题一', 's-6.1', ['1', '2']], ['习题二', 's-6.2', ['1', '2']]])
same('parser v10: exercise blocks carry the owning section id for later projections',
  runningExercises.theorems.filter(theorem => theorem.kind === 'exr').map(theorem => theorem.sectionId),
  ['s-6.1', 's-6.1', 's-6.2', 's-6.2'])
same('parser v10: the resumed section heading closes the previous exercise item text',
  runningExercises.theorems.find(theorem => theorem.id === 'thm-exr-2')?.statement, '第二题.')

// 卓里奇 c19 §2 prints its exercise heading as `**习 题**`: OCR added both an
// emphasis wrapper and a space between the two glyphs. Parsing `习 题` before
// stripping the decoration left the stars around the label, so no exercise
// block opened and all 17 items of that section disappeared from the source.
const BOLD_SPACED_EXERCISES = [
  '## 第 1 页', '', '## § 1. 第一节', '', '习题', '',
  '1. 第一组第一题.', '2. 第一组第二题.', '',
  '## 第 2 页', '',
  '## § 2. 第二节', '', '**习 题**', '',
  '1. 第二组第一题.', '2. 第二组第二题.', '3. 第二组第三题.', '',
].join('\n')
const boldSpacedExercises = parseChapterSource({ text: BOLD_SPACED_EXERCISES, provider: 'ocr' })
same('parser v11: a bold, spaced exercise heading opens the next exercise block',
  exerciseGroupsOf(boldSpacedExercises).map(group => [group.label, group.sectionId, group.problems.map(problem => problem.number)]),
  [['习题一', 's-1', ['1', '2']], ['习题二', 's-2', ['1', '2', '3']]])
same('parser v11: the items under the bold heading stay in that section',
  boldSpacedExercises.theorems.filter(theorem => theorem.kind === 'exr').map(theorem => [theorem.number, theorem.sectionId]),
  [['1', 's-1'], ['2', 's-1'], ['1', 's-2'], ['2', 's-2'], ['3', 's-2']])

// 概率论 uses `练习题` as the exercise-block heading (no 习题 number). It was
// not a theorem label, so those numbered items used to stay ordinary prose.
const PRACTICE_EXERCISES = [
  '## 第 1 页', '', '## § 1. 第一节', '', '正文一.', '正文二.', '正文三.', '', '练习题', '',
  '1. 第一题.', '2. 第二题.', '',
  '## 第 2 页', '',
  '## § 2. 第二节', '', '正文一.', '正文二.', '正文三.', '', '练习题', '',
  '1. 第三题.', '',
].join('\n')
const practiceExercises = parseChapterSource({ text: PRACTICE_EXERCISES, provider: 'ocr' })
same('parser v11: a 练习题 heading opens an exercise block under its section',
  exerciseGroupsOf(practiceExercises).map(group => [group.label, group.sectionId, group.problems.map(problem => problem.number)]),
  [['习题一', 's-1', ['1', '2']], ['习题二', 's-2', ['1']]])

/* ---------- parser v12: repeated/named headings and implicit review -------- */
// 概率论习题集 c07 prints `练习题` in the top four lines of more than one page
// and twice on the same page (7.4 and 7.5). The old running-header detector
// treated the first copy as furniture and lost all of 7.4's six problems.
// 7.6 is titled `第七章复习题` and prints items directly below it without a
// separate `练习题` line; old code read those items as plain prose.
const REPEATED_AND_REVIEW_EXERCISES = [
  '## 第 1 页', '',
  '## §7.1 大数定律', '',
  '练习题', '',
  '1. 第一组第一题.', '2. 第一组第二题.', '',
  '## 第 2 页', '',
  '7.4 独立非同分布序列*', '',
  '练习题', '',
  '1. 第四组第一题.', '2. 第四组第二题.', '',
  '7.5 卡方独立性检验*', '',
  '练习题', '',
  '1. 第五组第一题.', '',
  '7.6 第七章复习题', '',
  '1. 第六组第一题.', '2. 第六组第二题.', '3. 第六组第三题.', '',
].join('\n')
const repeatedAndReview = parseChapterSource({ text: REPEATED_AND_REVIEW_EXERCISES, provider: 'ocr' })
same('parser v12: repeated 练习题 headings are structure, not running headers, and a 复习题 section opens its own run',
  exerciseGroupsOf(repeatedAndReview).map(group => [group.label, group.sectionId, group.problems.map(problem => problem.number)]),
  [['习题一', 's-7.1', ['1', '2']], ['习题四', 's-7.4', ['1', '2']],
    ['习题五', 's-7.5', ['1']], ['习题六', 's-7.6', ['1', '2', '3']]])
same('parser v12: every item under the repeated and review headings is an exr bound to its section',
  repeatedAndReview.theorems.filter(theorem => theorem.kind === 'exr').map(theorem => [theorem.number, theorem.sectionId, theorem.statement]),
  [['1', 's-7.1', '第一组第一题.'], ['2', 's-7.1', '第一组第二题.'],
    ['1', 's-7.4', '第四组第一题.'], ['2', 's-7.4', '第四组第二题.'],
    ['1', 's-7.5', '第五组第一题.'], ['1', 's-7.6', '第六组第一题.'],
    ['2', 's-7.6', '第六组第二题.'], ['3', 's-7.6', '第六组第三题.']])

// Other books use named collection headings, sometimes with OCR spaces or
// bold wrappers. Each should open the current section's exercise block.
const NAMED_EXERCISE_HEADINGS = [
  '复习题', '思考题', '总习题', '综合练习题', '课后练习', '练习与思考题',
  '期末复习题', '讨论题', '自测题', '**复 习 题**',
]
const NAMED_EXERCISES = ['## 第 1 页', '']
for (const [index, heading] of NAMED_EXERCISE_HEADINGS.entries()) {
  NAMED_EXERCISES.push(`## §${index + 1}.1 第${index + 1}节`, '', heading, '', `1. 第${index + 1}组题目.`, '')
}
const namedExercises = parseChapterSource({ text: NAMED_EXERCISES.join('\n'), provider: 'ocr' })
same('parser v12: named review/thinking/total/practice headings all open exercise runs',
  exerciseGroupsOf(namedExercises).map(group => [group.sectionId, group.problems.map(problem => problem.statement)]),
  NAMED_EXERCISE_HEADINGS.map((_, index) => [`s-${index + 1}.1`, [`第${index + 1}组题目.`]]))

// A running header printed before the previous section's spill-over exercises
// can differ from the real heading lower on the same page only by `§`/spacing.
// It is still the next section's header: the exercises belong to the previous
// section, and the lower numbered heading opens the next one.
const RUNNING_BEFORE_SPILLOVER = [
  '## 第 1 页', '',
  '## §5.1 第一节', '',
  '正文.', '',
  '## 第 2 页', '',
  '§5.3 多元特征函数', '',
  '143', '',
  '练习题', '',
  '1. 上一节溢出的第一题.', '2. 上一节溢出的第二题.', '',
  '5.3 多元特征函数', '',
  '5.3.1 小节', '',
  '正文.', '',
].join('\n')
const spillover = parseChapterSource({ text: RUNNING_BEFORE_SPILLOVER, provider: 'ocr' })
same('parser v12: section-like running headers with a dropped § do not steal the previous section’s exercises',
  exerciseGroupsOf(spillover).map(group => [group.label, group.sectionId, group.problems.map(problem => problem.number)]),
  [['习题一', 's-5.1', ['1', '2']]])
same('parser v12: the lower real numbered heading still opens section 5.3 after the spill-over run',
  spillover.sections.map(section => [section.id, section.title]),
  [['s-5.1', '第一节'], ['s-5.3', '多元特征函数']])

// Standalone assessment papers are not uniformly exercise lists (they can
// also contain exam outlines). Keep the conservative exclusion explicit.
const ASSESSMENT_TITLE = parseChapterSource({
  text: ['## 第 1 页', '', '# 单元测试题', '', '说明文字.', '', '1. 单元测试第一题.', ''].join('\n'),
  provider: 'ocr',
})
same('parser v12: an assessment-paper title is not mistaken for an exercise list',
  [ASSESSMENT_TITLE.sections.map(section => section.title), ASSESSMENT_TITLE.theorems.filter(theorem => theorem.kind === 'exr').length],
  [['单元测试题'], 0])
const LECTURE_TITLE = parseChapterSource({
  text: ['## 第 1 页', '', '## 5.1 习题课', '', '下面讨论练习题中的错误.', '1. 普通编号正文.', ''].join('\n'),
  provider: 'ocr',
})
same('parser v12: a 习题课 lesson title is not treated as an exercise collection',
  LECTURE_TITLE.theorems.filter(theorem => theorem.kind === 'exr').length, 0)

/* ---------- parser v13: chapter-opening exercise block -------------------- */
// 概率论习题集 c06 opens with 知识要点, an unnumbered 练习题 run, then 6.1.
// Without its own owner the page fallback folded those six items into 6.1's
// 习题一: the exercise home showed 3 groups instead of the book's 4.
const OPENING_EXERCISES = [
  '## 第 1 页', '',
  '知识要点', '',
  '1. 第一条要点.', '',
  '练习题', '',
  '1. 章首第一题.', '2. 章首第二题.', '',
  '## 6.1 第一节', '',
  '练习题', '',
  '1. 第一节第一题.', '2. 第一节第二题.', '',
].join('\n')
const openingExercises = parseChapterSource({ text: OPENING_EXERCISES, provider: 'ocr' })
same('parser v13: an unnumbered opening 练习题 gets its own synthetic section',
  openingExercises.sections.map(section => [section.id, section.number, section.title]),
  [['s-opening-exercises', '', '练习题'], ['s-6.1', '6.1', '第一节']])
same('parser v13: the opening 练习题 is a separate 章首练习 group, not merged into 习题一',
  exerciseGroupsOf(openingExercises).map(group => [group.label, group.sectionId, group.problems.map(problem => problem.number)]),
  [['章首练习', 's-opening-exercises', ['1', '2']], ['习题一', 's-6.1', ['1', '2']]])
same('parser v13: opening items carry the synthetic owner and following items keep 6.1',
  openingExercises.theorems.filter(theorem => theorem.kind === 'exr').map(theorem => theorem.sectionId),
  ['s-opening-exercises', 's-opening-exercises', 's-6.1', 's-6.1'])

/* ---------- parser v7: numbered run-in concept definitions (c17 §1) -------- */
// 卓里奇《数学分析》第二卷 c17 §1 (p1) prints its definition as a numbered
// run-in heading instead of `定义 N`:
//   `1. 含参变量的积分的概念. 含参变量的积分是形如 …`
// Parser v6 only knew `定义 N`, so p1 carried no address at all: the note
// projection enumerates source addresses, so the definition could never become
// a card. Parser v7 reads that explicit `…的概念` / `…的定义` heading as an
// unnumbered `def` row (`def-s1-n1`, title 含参变量的积分), leaving `定义 1`'s
// `thm-def-1` and every other id alone. Shrunk from the real OCR text; the
// dotted page number and repeated running chapter line reproduce the p1→p2
// boundary that must not become definition text.
const C17_CONCEPT = [
  '## 第 1 页',
  '',
  '# 第十七章 含参变量的积分',
  '',
  '## § 1. 含参变量的常义积分',
  '',
  '1. 含参变量的积分的概念. 含参变量的积分是形如',
  '$$F(t) = \\int_{E_t} f(x, t) \\, dx \\tag{1}$$',
  '的积分，其中 $t$ 是参变量.',
  '',
  '如果积分 (1) 对于每个 $t \\in T$ 都是常义积分，就称 $F$ 为含参变量的常义积分.',
  '',
  '## 第 2 页',
  '',
  '· 336 ·',
  '',
  '第十七章 含参变量的积分',
  '',
  '### 2. 含参变量的积分的连续性',
  '',
  '命题 1. 设 $f$ 在矩形 $P$ 上连续，则 $F$ 在 $[c, d]$ 上连续.',
  '',
  '证明 由一致连续性推出.',
  '',
  '□',
  '',
  '## 第 3 页',
  '',
  '第十七章 含参变量的积分',
  '',
  '命题 2. 设 $f$ 在矩形 $P$ 上连续，则 $F$ 在 $[c, d]$ 上可积.',
].join('\n')
const c17Concept = buildSourceRecord({ book: '卓里奇数分二', code: 'c17', text: C17_CONCEPT, provider: 'ocr' })
same('parser v7: the numbered run-in definition becomes a def row in the section it is printed in',
  c17Concept.theorems.map(theorem => [theorem.id, theorem.kind, theorem.number, theorem.title]),
  [['def-s1-n1', 'def', '', '含参变量的积分'], ['thm-thm-1', 'thm', '1', ''], ['thm-thm-2', 'thm', '2', '']])
same('parser v7: the definition keeps the original formula and the page-1 paragraphs',
  c17Concept.theorems[0].statement,
  '含参变量的积分是形如\n$$F(t) = \\int_{E_t} f(x, t) \\, dx \\tag{1}$$\n的积分，其中 $t$ 是参变量.\n'
  + '如果积分 (1) 对于每个 $t \\in T$ 都是常义积分，就称 $F$ 为含参变量的常义积分.')
same('parser v7: the definition stays on the page it is printed on',
  [c17Concept.theorems[0].page, c17Concept.theorems[0].pageEnd], [1, 1])
ok('parser v7: the next page’s dotted page number and running chapter line are not definition text',
  !/·\s*336\s*·|第十七章|###/u.test(c17Concept.theorems[0].statement), c17Concept.theorems[0].statement)
same('parser v7: the definition is in the chapter’s address list',
  sourceIds(c17Concept).theorems, ['def-s1-n1', 'thm-thm-1', 'thm-thm-2'])
same('parser v7: the chapter title and §1 keep their ids',
  c17Concept.sections.map(section => [section.id, section.page]),
  [['s-p1-1', 1], ['s-1', 1]])

// Boundary: a short term + the explicit marker, closed by a period, colon,
// whitespace or the line end; `、` as the item separator; a term that contains
// 若尔当 / 对偶 keeps working (the prose guard is made of multi-character words).
/** Parse one numbered line under a §1 heading; returns its theorem rows. */
function numberedLine(line) {
  return parseChapterSource({ text: `## 第 1 页\n\n## § 1. 节\n\n${line}\n` }).theorems
}
const acceptedConceptLines = [
  ['1. 含参变量的积分的概念. 含参变量的积分是形如', '含参变量的积分', '含参变量的积分是形如'],
  ['2. 极限的定义', '极限', ''],
  ['3、集合的并的定义：设 $A, B$ 为集合.', '集合的并', '设 $A, B$ 为集合.'],
  ['4. 连续函数的定义如下. 设 $f$ 在点 $x_0$ 连续.', '连续函数', '设 $f$ 在点 $x_0$ 连续.'],
  ['13. 若尔当标准形的定义. 设 $J$ 是若尔当标准形.', '若尔当标准形', '设 $J$ 是若尔当标准形.'],
  ['14. 对偶空间的定义. 设 $V$ 是线性空间.', '对偶空间', '设 $V$ 是线性空间.'],
  ['15. 测试函数的定义. 设 $f$ 是测试函数.', '测试函数', '设 $f$ 是测试函数.'],
  ['16. 对称矩阵的定义. 设 $A$ 为实对称矩阵.', '对称矩阵', '设 $A$ 为实对称矩阵.'],
]
same('parser v7: a numbered term + 概念/定义 marker is a def (separator and body variants)',
  acceptedConceptLines.map(([line]) => {
    const rows = numberedLine(line)
    return [rows.length, rows[0]?.kind, rows[0]?.title, rows[0]?.statement]
  }),
  acceptedConceptLines.map(([, title, body]) => [1, 'def', title, body]))

// Negative: ordinary numbered paragraphs, prose that only mentions a concept,
// sentences whose 定义 is part of a longer phrase, and task-like numbered items
// outside an exercise block. Two of these are real lines from 卓里奇 c19.
const rejectedConceptLines = [
  '1. 设 $f$ 在区间 $I$ 上连续.',
  '2. 定积分的概念是微积分的基础.',
  '3. 极限的定义与性质是本章重点.',
  '4. 方向导数与热容. 大家都知道函数沿向量的导数的概念:',
  '5. 欧拉积分 ($\\Gamma$ 函数和 $\\beta$ 函数), 它们的定义域很广.',
  '6. 请写出函数的连续的概念，并举一例.',
  '7. 矩阵的秩的定义域为空.',
  '8. 我们称这个性质为函数的定义. 这只是一个说法.',
  '9. 下面给出极限的定义. 在历史上，这一概念经过多次修改.',
  '10. 本节讨论含参变量的积分的概念. 这里不再展开.',
  '11. 复述极限的定义. 设 $x_n$ 是数列.',
  '12. 1.5 版的定义. 这是版本号.',
]
same('parser v7: ordinary numbered prose, mentions and task items never become a def',
  rejectedConceptLines.map(line => numberedLine(line).filter(theorem => theorem.kind === 'def').length),
  rejectedConceptLines.map(() => 0))

// A chapter with no explicit 概念/定义 marker keeps every existing item list
// and statement: numbered prose stays prose, ordinary numbered list items stay
// in the statement they belong to, exercise items stay exr, proof numbering
// stays in the proof, and an explicit `定义 1` stays `thm-def-1`.
const NO_CONCEPT_MARKERS = [
  '## 第 1 页',
  '',
  '## § 1. 预备',
  '',
  '1. 本节讨论极限的概念是如何在微积分中逐步形成的.',
  '',
  '2. 设 $f$ 在区间 $I$ 上连续. 证明 $f$ 在 $I$ 上有界.',
  '',
  '3. 方向导数与热容. 大家都知道函数沿向量的导数的概念:',
  '',
  '4. 极限的定义与性质是本章的重点，这里只作简述.',
  '',
  '5. 下面给出极限的定义. 在历史上，这一概念经过多次修改.',
  '',
  '6. 我们称这个性质为函数的定义. 这只是一个说法.',
  '',
  '定义 1. 设 $A$ 是数集. 若存在 $M$，使得对一切 $x \\in A$ 有 $x \\le M$，则称 $A$ 有上界.',
  '',
  '定理 1. 设 $f$ 连续. 以下两条等价:',
  '1. $f$ 在 $I$ 上有界.',
  '2. $f$ 在 $I$ 上一致连续.',
  '',
  '## 习题一',
  '',
  '1. 复述极限的定义. 说明它与邻域的关系.',
  '',
  '2. 请写出函数的连续的概念，并举一例.',
  '',
  '## 第 2 页',
  '',
  '定理 2. 设 $f$ 连续，则 $f$ 有界.',
  '',
  '证明 (i) 先证有界性.',
  '',
  '1. 请记住连续函数的定义. 这不是证明步骤.',
  '',
  '第一步 取 $M$.',
  '',
  '□',
].join('\n')
const noConceptMarkers = parseChapterSource({ text: NO_CONCEPT_MARKERS, provider: 'text' })
same('parser v7: a chapter without a 概念/定义 heading keeps the same theorem list',
  sourceIds(noConceptMarkers).theorems,
  ['thm-def-1', 'thm-thm-1', 'thm-exr-1', 'thm-exr-2', 'thm-thm-2'])
same('parser v7: an explicit 定义 1 is still the only def of that chapter',
  noConceptMarkers.theorems.filter(theorem => theorem.kind === 'def').map(theorem => theorem.id), ['thm-def-1'])
ok('parser v7: numbered list items inside a statement stay statement text',
  noConceptMarkers.theorems[1].statement.includes('1. $f$ 在 $I$ 上有界.'),
  noConceptMarkers.theorems[1].statement)
same('parser v7: exercise numbers stay exr and proof steps stay steps',
  [noConceptMarkers.theorems.filter(theorem => theorem.kind === 'exr').length,
    noConceptMarkers.proofs[0].steps.map(step => step.text)],
  [2, ['先证有界性.', '取 $M$.']])
same('parser v7: no numbered run-in definition is invented for the marker-less chapter',
  sourceIds(noConceptMarkers).theorems.filter(id => id.startsWith('def-')), [])

// Repeated numbering: two `1.` concept headings in §1 are two unnumbered defs
// (`def-s1-n1`, `def-s1-n2`), §2's `1.` gets its own section (`def-s2-n1`), and
// a real `定义 1` keeps `thm-def-1` — the printed subsection numbers never
// collide with the 定义 N numbering.
const CONCEPT_DUPLICATES = [
  '## 第 1 页',
  '',
  '## § 1. 极限',
  '',
  '1. 极限的概念. 设 $x_n$ 是数列，若对任意 $\\varepsilon > 0$ 存在 $N$，则称其收敛.',
  '',
  '1. 连续的概念. 设 $f$ 在点 $x_0$ 附近有定义，若 $\\lim_{x \\to x_0} f(x) = f(x_0)$，则称 $f$ 在 $x_0$ 连续.',
  '',
  '定义 1. 设 $E \\subset \\mathbb{R}$. 如果存在 $M$ 使得对一切 $x \\in E$ 有 $x \\le M$，则称 $E$ 有上界.',
  '',
  '## § 2. 导数',
  '',
  '1. 导数的概念. 设 $f$ 在点 $x_0$ 的邻域内有定义，若差商极限存在，则称该极限为 $f$ 在 $x_0$ 的导数.',
].join('\n')
const conceptDuplicates = parseChapterSource({ text: CONCEPT_DUPLICATES, provider: 'text' })
same('parser v7: repeated `1.` concept headings get section-scoped n-ids, not a collision',
  conceptDuplicates.theorems.map(theorem => [theorem.id, theorem.kind, theorem.number, theorem.title]),
  [['def-s1-n1', 'def', '', '极限'], ['def-s1-n2', 'def', '', '连续'],
    ['thm-def-1', 'def', '1', ''], ['def-s2-n1', 'def', '', '导数']])
ok('parser v7: the repeated concept headings keep their own statements',
  conceptDuplicates.theorems[0].statement.startsWith('设 $x_n$ 是数列')
  && conceptDuplicates.theorems[1].statement.includes('\\lim_{x \\to x_0}')
  && conceptDuplicates.theorems[3].statement.includes('差商极限存在'),
  conceptDuplicates.theorems.map(theorem => theorem.statement))
same('parser v7: the concept ids are deterministic across two parses',
  sourceIds(parseChapterSource({ text: CONCEPT_DUPLICATES, provider: 'text' })), sourceIds(conceptDuplicates))
ok('parser v7: every id in the duplicated-number chapter is unique',
  new Set(sourceIds(conceptDuplicates).theorems).size === conceptDuplicates.theorems.length,
  sourceIds(conceptDuplicates).theorems)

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
const hintedRecord = buildSourceRecord({ book: '习题源', code: 'c01', text: STARRED_SUBSECTION, provider: 'ocr' })
await writeSource(library, '习题源', 'c01', hintedRecord)
const hintedBack = await readSource(library, '习题源', 'c01')
same('reading back keeps optional exercise section ids for restart grouping',
  hintedBack.theorems.filter(theorem => theorem.kind === 'exr').map(theorem => theorem.sectionId),
  hintedRecord.theorems.filter(theorem => theorem.kind === 'exr').map(theorem => theorem.sectionId))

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
