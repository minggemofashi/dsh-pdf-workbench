/**
 * T-111: the 习题 picker (client half).
 *
 *   node test/exercise-picker.test.mjs
 *
 * The note page's exercise circle used to queue one chat request for the whole
 * run. It now opens a plugin-side panel listing that group's problems, so the
 * reader picks which ones the answer should solve. The contract is frozen:
 *
 *   GET  exercise-index?book&code&address
 *        → { ok, group: { label, sectionId, stem, addresses },
 *            problems: [{ address, number, page, title, statement, hasSolution }] }
 *   POST exercise-page { action: 'ensure', book, code, address }
 *   POST exercise-page { action: 'solutions', book, code, address, text }
 *
 * This file pins the pure half (`pickerRowsOf`, the selection verbs, the two
 * body builders) and the panel's static contract: one read of the index, greyed
 * rows for problems that already have a solution, and the four footer buttons.
 * The component itself needs a browser; its fetch, hover and Escape behaviour is
 * covered by the user's manual check.
 *
 * No new locale key: the panel's copy is inline, like `ChatAnswerCard`'s.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/exercise-picker
 */
import { readFileSync } from 'node:fs'

import {
  ExercisePicker,
  PICKER_EMPTY,
  PICKER_FAILED,
  PICKER_LOADING,
  PICKER_SOLVED,
  PICKER_STATEMENT_MAX,
  PICKER_TITLE,
  exerciseIndexQuery,
  pickerActBody,
  pickerAllRows,
  pickerExcerptOf,
  pickerExcerptSegments,
  pickerOrdered,
  pickerPageOf,
  pickerRowsOf,
  pickerSelectable,
  pickerSubmitBody,
  pickerToggle,
} from '../src/client/features/notes/exercise-picker.js'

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

const pickerText = readFileSync(new URL('../src/client/features/notes/exercise-picker.js', import.meta.url), 'utf8')
const localeText = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')

/* ------------------------------------------- the Host's index → the rows -- */
// The frozen answer shape the Host promised (2026-12-14): the group it named,
// then one problem per address in book order.
const INDEX = {
  ok: true,
  group: { label: '习题一', sectionId: 's-19.1', stem: '', addresses: ['thm-exr-1', 'thm-exr-3'] },
  problems: [
    { address: 'thm-exr-1', number: '1', page: 12, title: '', statement: '设 $f$ 在 $[a,b]$ 上连续。证明 $f$ 有界。', hasSolution: true },
    { address: 'thm-exr-3', number: '3', page: 12, title: '求 $y$。', statement: '', hasSolution: false },
    { address: 'bad address', number: '4', page: 0, title: '', statement: '不该出现的行', hasSolution: false },
  ],
}
const indexed = pickerRowsOf(INDEX)
ok('the index yields the group name and one row per usable problem',
  indexed.label === '习题一' && indexed.rows.length === 2
  && indexed.rows[0].address === 'thm-exr-1' && indexed.rows[1].address === 'thm-exr-3',
  indexed)
ok('a problem without a P4 address is dropped, never painted',
  !indexed.rows.some(row => row.address.includes(' ')))
ok('hasSolution is the existing-solution flag',
  indexed.rows[0].solved === true && indexed.rows[1].solved === false, indexed.rows.map(row => row.solved))
ok('the row keeps the printed number and the page',
  indexed.rows[0].number === '1' && indexed.rows[0].page === 12
  && indexed.rows[1].number === '3' && indexed.rows[1].page === 12, indexed.rows)
ok('a row shows the statement\'s first sentence, or its title when it has none',
  indexed.rows[0].statement === '设 $f$ 在 $[a,b]$ 上连续。'
  && indexed.rows[1].statement === '求 $y$。', indexed.rows.map(row => row.statement))
ok('the full statement stays available for the row tooltip',
  indexed.rows[0].title === '设 $f$ 在 $[a,b]$ 上连续。证明 $f$ 有界。', indexed.rows[0].title)
ok('a missing number falls back to the row\'s own position',
  pickerRowsOf({ problems: [{ address: 'thm-exr-9' }] }).rows[0].number === '1')
ok('no payload, no group and no problems are all empty, never a throw',
  pickerRowsOf(null).rows.length === 0 && pickerRowsOf({}).rows.length === 0
  && pickerRowsOf('garbage').rows.length === 0
  && pickerRowsOf({ problems: [null, 'x', 3] }).rows.length === 0)
ok('the old `exercises` list is still read as the row source',
  pickerRowsOf({ exercises: [{ address: 'thm-exr-2', statement: '第二题。' }] }).rows[0].address === 'thm-exr-2')
ok('a snake-case solution flag is understood too',
  pickerRowsOf({ problems: [{ address: 'thm-exr-1', has_solution: true }] }).rows[0].solved === true)

/* ------------------------------------------------- statement excerpts ---- */
ok('the excerpt keeps the opening sentence',
  pickerExcerptOf('设 $f$ 连续。证明它有界。') === '设 $f$ 连续。')
ok('a statement with no terminator is cut at the ceiling with an ellipsis',
  pickerExcerptOf('x'.repeat(PICKER_STATEMENT_MAX + 10)) === `${'x'.repeat(PICKER_STATEMENT_MAX)}…`)
ok('the excerpt collapses the Host\'s hard line breaks',
  pickerExcerptOf('第一行\n第二行') === '第一行 第二行')
ok('an empty statement is an empty excerpt',
  pickerExcerptOf('') === '' && pickerExcerptOf(null) === '' && pickerExcerptOf(undefined) === '')
ok('the ceiling can be lowered for a caller that needs a shorter row',
  pickerExcerptOf('abcdefghij', 4) === 'abcd…')

/* --------------------------------------- formulas in the row (T-115) ----- */
// The panel used to print the excerpt as raw text, so a row showed `$|z|>R$`
// and a hard cut could leave half a `\sum` behind. The excerpt is now a list of
// text/formula segments: every formula stays whole, and the ceiling counts prose
// only.
const mathStatement = '设当 $|z| > R$，$z \\in \\mathbb{C}$ 时 $h(z)=\\sum_{n=0}^{\\infty} a_n z^{-n}$。请证明。'
const segments = pickerExcerptSegments(mathStatement)
ok('the excerpt is split into prose and whole formulas',
  segments.length === 7
  && segments[0].type === 'text' && segments[0].value === '设当 '
  && segments[1].type === 'math' && segments[1].value === '|z| > R'
  && segments[2].type === 'text' && segments[2].value === '，'
  && segments[3].type === 'math' && segments[3].value === 'z \\in \\mathbb{C}'
  && segments[5].type === 'math' && segments[5].value === 'h(z)=\\sum_{n=0}^{\\infty} a_n z^{-n}'
  && segments[6].type === 'text',
  segments)
ok('no segment carries a bare $ or an unbalanced formula',
  segments.every(segment => !segment.value.includes('$') || segment.type === 'math')
  && segments.every(segment => segment.type !== 'math' || (segment.value !== '' && !/^\s|\s$/u.test(segment.value))),
  segments)
ok('a display formula is marked display, the row typesets it flat',
  pickerExcerptSegments('先看 $$\\int_0^1 f$$ 再算。').some(segment => segment.type === 'math' && segment.display === true)
  && pickerExcerptSegments('先看 $x$。')[1].display === false)
ok('the ceiling cuts prose and never leaves half a formula',
  (() => {
    const long = `开头${'字'.repeat(80)} $\\sum_{k=1}^{n} k$ 结尾。`
    const pieces = pickerExcerptSegments(long, 10)
    const prose = pieces.filter(segment => segment.type === 'text').map(segment => segment.value).join('')
    const formulas = pieces.filter(segment => segment.type === 'math').map(segment => segment.value)
    return prose.endsWith('…') && formulas.every(value => value === '\\sum_{k=1}^{n} k')
      || (prose.endsWith('…') && formulas.length === 0)
  })(),
  pickerExcerptSegments(`开头${'字'.repeat(80)} $\\sum_{k=1}^{n} k$ 结尾。`, 10))
ok('a row carries the segments beside the plain excerpt',
  Array.isArray(pickerRowsOf({ problems: [{ address: 'thm-exr-1', statement: '设 $f$ 连续。' }] }).rows[0].segments)
  && pickerRowsOf({ problems: [{ address: 'thm-exr-1', statement: '设 $f$ 连续。' }] }).rows[0].segments
    .some(segment => segment.type === 'math' && segment.value === 'f'))
ok('the panel typesets each formula with the reader’s own KaTeX',
  /import \{ loadKatex, overlayMathNode \} from '\.\.\/reader\/overlay\.js'/u.test(pickerText)
  && /void loadKatex\(\)/u.test(pickerText)
  && /overlayMathNode\(katex, segment\.value, false, /u.test(pickerText))

/* ------------------- real c06 习题二 statements (2026-12-17) ------------- */
// Verbatim `statement` values from .pdfdesk/source/袁荣常微分方程/c06.json
// (group s-6.2, 习题二). thm-exr-1/2/3 carry \(...\), thm-exr-5 has $$…$$ with a
// TeX `\right.` period that used to end the excerpt inside the formula.
const REAL_EXR_ONE = "从定义出发, 研究方程  \\( x' = 1 + t - x \\)  满足条件  \\( x(0) = 0 \\)  的解的稳定性."
const REAL_EXR_TWO = "试确定下列方程的平衡点, 并判断其稳定性:\n(1) \\(\\frac{\\mathrm{d}x}{\\mathrm{d}t} = x(x - 1)(x - 2);\\)\n(2) \\(\\frac{\\mathrm{d}x}{\\mathrm{d}t} = (x - 1)(\\mathrm{e}^x - 1)\\);\n(3) \\(\\frac{\\mathrm{d}x}{\\mathrm{d}t} = Ax + Bx^2\\) ，其中 \\(A > 0, B > 0\\) 是常数."
const REAL_EXR_THREE = "讨论下列方程组零解的稳定性:\n(1) \\(\\frac{\\mathrm{d}x}{\\mathrm{d}t} = -2x + y + x^2\\mathrm{e}^x,\\quad \\frac{\\mathrm{d}y}{\\mathrm{d}t} = x - y + x^3 y;\\)\n(2) \\(\\frac{\\mathrm{d}x}{\\mathrm{d}t} = \\sin (x + y),\\quad \\frac{\\mathrm{d}y}{\\mathrm{d}t} = -\\ln (1 + y);\\)\n(3) \\(\\frac{\\mathrm{d}x}{\\mathrm{d}t} = -3x + y + x^2\\sin y,\\quad \\frac{\\mathrm{d}y}{\\mathrm{d}t} = -2x - 3y + y^2\\mathrm{e}^x.\\)"
const REAL_EXR_FIVE = "求下列方程组的平衡点，并研究其稳定性：\n(1)\n$$ \\left\\{\\begin{aligned}\\frac{\\mathrm{d}x}{\\mathrm{d}t}&=-y+(x-1)^{3},\\\\ \\frac{\\mathrm{d}y}{\\mathrm{d}t}&=x-1+y^{3};\\end{aligned}\\right. $$\n(2)\n$$ \\left\\{\\begin{aligned}\\frac{\\mathrm{d}x}{\\mathrm{d}t}&=y-x^{2}-x,\\\\ \\frac{\\mathrm{d}y}{\\mathrm{d}t}&=3x-x^{2}-y.\\end{aligned}\\right. $$"

const rawTextOf = parts => parts.filter(segment => segment.type === 'text').map(segment => segment.value).join('')
const mathOf = parts => parts.filter(segment => segment.type === 'math').map(segment => segment.value)
const hasRawDelimiter = parts => parts.some(segment => segment.type === 'text'
  && /\\\(|\\\)|\\\[|\\\]|\$\$/u.test(segment.value))

const exrOne = pickerExcerptSegments(REAL_EXR_ONE)
ok('real thm-exr-1: \\(...\\) becomes inline math and prose carries no delimiter',
  exrOne.length === 5
  && exrOne[1].type === 'math' && exrOne[1].value === "x' = 1 + t - x" && exrOne[1].display === false
  && exrOne[3].type === 'math' && exrOne[3].value === 'x(0) = 0'
  && !hasRawDelimiter(exrOne),
  exrOne)
ok('real thm-exr-1: the plain excerpt agrees and uses the canonical $…$ form',
  pickerExcerptOf(REAL_EXR_ONE) === "从定义出发, 研究方程 $x' = 1 + t - x$ 满足条件 $x(0) = 0$ 的解的稳定性.")

const exrTwo = pickerExcerptSegments(REAL_EXR_TWO)
ok('real thm-exr-2: \\(...\\) fractions become math, never raw text',
  mathOf(exrTwo).length === 2
  && mathOf(exrTwo)[0] === '\\frac{\\mathrm{d}x}{\\mathrm{d}t} = x(x - 1)(x - 2);'
  && mathOf(exrTwo)[1] === '\\frac{\\mathrm{d}x}{\\mathrm{d}t} = (x - 1)(\\mathrm{e}^x - 1)'
  && exrTwo[exrTwo.length - 1].type === 'text' && exrTwo[exrTwo.length - 1].value === ';'
  && !hasRawDelimiter(exrTwo),
  exrTwo)

const exrThree = pickerExcerptSegments(REAL_EXR_THREE)
ok('real thm-exr-3: three \\(...\\) systems are kept whole as three math segments',
  mathOf(exrThree).length === 3
  && mathOf(exrThree).every(value => value.startsWith('\\frac{\\mathrm{d}x}{\\mathrm{d}t}'))
  && !hasRawDelimiter(exrThree),
  exrThree)

const exrFive = pickerExcerptSegments(REAL_EXR_FIVE)
ok('real thm-exr-5: a TeX \\right. period inside $$…$$ no longer cuts the formula',
  mathOf(exrFive).length === 2
  && exrFive.filter(segment => segment.type === 'math').every(segment => segment.display === true
    && segment.value.includes('\\begin{aligned}') && segment.value.endsWith('\\right.'))
  && !rawTextOf(exrFive).includes('\\right')
  && !hasRawDelimiter(exrFive),
  exrFive)
ok('real thm-exr-5: both display formulas stay whole in the plain excerpt',
  (() => {
    const text = pickerExcerptOf(REAL_EXR_FIVE)
    return (text.match(/\$\$/gu) ?? []).length === 4
      && text.includes('$$\\left\\{\\begin{aligned}')
      && text.includes('\\end{aligned}\\right.$$')
  })(),
  pickerExcerptOf(REAL_EXR_FIVE))

/* ------------------------ delimiters and formula punctuation ------------- */
const bracketDisplay = '研究方程组\n\\[\n\\frac{\\mathrm{d}x}{\\mathrm{d}t}=x, \\quad \\frac{\\mathrm{d}y}{\\mathrm{d}t}=y\n\\] 的稳定性.'
const bracketParts = pickerExcerptSegments(bracketDisplay)
ok('\\(\\[…\\]\\) display math is normalised and kept whole',
  bracketParts.some(segment => segment.type === 'math' && segment.display === true
    && segment.value === '\\frac{\\mathrm{d}x}{\\mathrm{d}t}=x, \\quad \\frac{\\mathrm{d}y}{\\mathrm{d}t}=y')
  && !hasRawDelimiter(bracketParts)
  && pickerExcerptOf(bracketDisplay) === '研究方程组 $$\\frac{\\mathrm{d}x}{\\mathrm{d}t}=x, \\quad \\frac{\\mathrm{d}y}{\\mathrm{d}t}=y$$ 的稳定性.',
  bracketParts)

const punctuationParts = pickerExcerptSegments('求 $$\\frac{dx}{dt}=x;\\quad \\frac{dy}{dt}=y.$$ 的平衡点. 再看下一句。')
ok('a semicolon and a period inside $$…$$ do not end the sentence',
  punctuationParts.length === 3
  && punctuationParts[1].type === 'math' && punctuationParts[1].display === true
  && punctuationParts[1].value === '\\frac{dx}{dt}=x;\\quad \\frac{dy}{dt}=y.'
  && punctuationParts[2].value === ' 的平衡点.',
  punctuationParts)
ok('a decimal point inside inline math does not end the sentence',
  (() => {
    const parts = pickerExcerptSegments('设 $x=0.5$ 为参数，研究稳定性. 下一句。')
    return parts.some(segment => segment.type === 'math' && segment.value === 'x=0.5')
      && parts[parts.length - 1].type === 'text' && parts[parts.length - 1].value === ' 为参数，研究稳定性.'
      && !hasRawDelimiter(parts)
  })())
ok('a period inside \\(...\\) does not end the sentence',
  (() => {
    const parts = pickerExcerptSegments('设 \\(\\lim_{x\\to 0} f(x) = 0.\\) 则结论成立。')
    return mathOf(parts).length === 1 && mathOf(parts)[0] === '\\lim_{x\\to 0} f(x) = 0.'
      && parts[parts.length - 1].value === ' 则结论成立。'
  })())

/* ----------------------------- lookahead boundary ------------------------ */
const gluedParts = pickerExcerptSegments('结论.$$x$$ 后文。')
ok('a period immediately before a formula is not a sentence end (lookahead)',
  gluedParts.length === 3 && gluedParts[0].type === 'text' && gluedParts[0].value === '结论.'
  && gluedParts[1].type === 'math' && gluedParts[1].value === 'x' && gluedParts[1].display === true
  && gluedParts[2].value === ' 后文。',
  gluedParts)
ok('a period followed by a space is still a sentence end',
  (() => {
    const parts = pickerExcerptSegments('结论. 后文。')
    return parts.length === 1 && parts[0].type === 'text' && parts[0].value === '结论.'
  })())

/* ------------------------------ prose ceiling ---------------------------- */
const withinBudget = `开头${'字'.repeat(20)} $\\sum_{k=1}^{n} k$ ${'字'.repeat(40)}。`
const withinParts = pickerExcerptSegments(withinBudget)
ok('a formula inside the prose budget is kept whole when the prose is cut later',
  withinParts.some(segment => segment.type === 'math' && segment.value === '\\sum_{k=1}^{n} k')
  && !rawTextOf(withinParts).includes('\\sum') && !rawTextOf(withinParts).includes('$')
  && withinParts[withinParts.length - 1].value === '…'
  && Array.from(rawTextOf(withinParts).replace(/…$/u, '')).length === PICKER_STATEMENT_MAX,
  withinParts)
ok('a formula the prose ceiling never reaches is dropped whole, never split',
  (() => {
    const parts = pickerExcerptSegments(`开头${'字'.repeat(60)} $\\sum_{k=1}^{n} k$ 结尾。`)
    return parts.every(segment => segment.type === 'text')
      && !parts.some(segment => segment.value.includes('\\sum') || segment.value.includes('$'))
      && parts[parts.length - 1].value === '…'
  })())
ok('an escaped backslash before ( stays prose and is not a math delimiter',
  (() => {
    const parts = pickerExcerptSegments('代码里的 \\\\( 不是公式，继续正文.')
    return parts.length === 1 && parts[0].type === 'text'
      && parts[0].value === '代码里的 \\\\( 不是公式，继续正文.'
  })())
ok('a host row from 习题二 carries the same normalised segments',
  (() => {
    const row = pickerRowsOf({ problems: [{ address: 'thm-exr-5', statement: REAL_EXR_FIVE }] }).rows[0]
    return !hasRawDelimiter(row.segments) && mathOf(row.segments).length === 2
      && row.statement.includes('$$\\left\\{\\begin{aligned}')
  })())

/* ------------------------ picker normalisation wiring -------------------- */
ok('the picker normalises LaTeX-style delimiters through the shared pure helper',
  /import \{ normalizeMathDelimiters \} from '\.\.\/\.\.\/\.\.\/host\/domain\/math-delimiters\.js'/u.test(pickerText)
  && /function pickerStatementOf\(value\)/u.test(pickerText)
  && /normalizeMathDelimiters\(value\.replace/u.test(pickerText)
  && /textOf\(normalizeMathDelimiters\(value\.replace/u.test(pickerText))
ok('the sentence scan only runs on prose spans (math spans bypass it)',
  /pickerSentenceEndIn\(text, span\.start, span\.start \+ part\.length\)/u.test(pickerText)
  && /const boundary = span\.math/u.test(pickerText))
ok('the plain excerpt is derived from the same segment core',
  /function pickerExcerptOf\(value, limit\) \{\s*return pickerExcerptSegments\(value, limit\)/u.test(pickerText))
ok('the statement is never injected as HTML; formulas keep overlayMathNode',
  /overlayMathNode\(katex, segment\.value, false, /u.test(pickerText)
  && !pickerText.includes('dangerouslySetInnerHTML'))

/* ------------------------------------------------------ page numbers ----- */
ok('a numeric page survives, a numeric string is read, junk is 0',
  pickerPageOf(12) === 12 && pickerPageOf('12') === 12
  && pickerPageOf(0) === 0 && pickerPageOf(-3) === 0 && pickerPageOf('x') === 0
  && pickerPageOf(null) === 0 && pickerPageOf(1.5) === 0)

/* --------------------------------------------------------- selection ----- */
const rows = indexed.rows
ok('a solved row is never selectable',
  pickerSelectable(rows[0]) === false && pickerSelectable(rows[1]) === true
  && pickerSelectable(null) === false && pickerSelectable({ address: 'thm-exr-4', solved: false }) === true)
ok('toggling adds and removes one address',
  JSON.stringify(pickerToggle([], 'thm-exr-3')) === '["thm-exr-3"]'
  && JSON.stringify(pickerToggle(['thm-exr-3'], 'thm-exr-3')) === '[]'
  && JSON.stringify(pickerToggle(['thm-exr-3'], 'thm-exr-5')) === '["thm-exr-3","thm-exr-5"]')
ok('toggling an unusable address keeps the same array (no repaint)',
  (() => {
    const current = ['thm-exr-3']
    return pickerToggle(current, '') === current && pickerToggle(current, null) === current
  })())
ok('全选 takes every selectable row, in book order, and never a solved one',
  JSON.stringify(pickerAllRows(rows)) === '["thm-exr-3"]'
  && JSON.stringify(pickerAllRows([])) === '[]')
ok('the picked addresses are reported in the book\'s order, however they were clicked',
  JSON.stringify(pickerOrdered(rows, ['thm-exr-3'])) === '["thm-exr-3"]'
  && JSON.stringify(pickerOrdered([
    { address: 'thm-exr-1', solved: false }, { address: 'thm-exr-2', solved: false },
  ], ['thm-exr-2', 'thm-exr-1'])) === '["thm-exr-1","thm-exr-2"]')
ok('a solved address is never reported, even if a stale selection names it',
  JSON.stringify(pickerOrdered(rows, ['thm-exr-1', 'thm-exr-3'])) === '["thm-exr-3"]')

/* ------------------------------------------------------------ requests --- */
ok('the index read names the book, the chapter and the group address',
  exerciseIndexQuery('book 1', 'c19', 'thm-exr-1')
    === 'exercise-index?book=book%201&code=c19&address=thm-exr-1',
  exerciseIndexQuery('book 1', 'c19', 'thm-exr-1'))
ok('the ensure body is exactly the frozen four keys',
  JSON.stringify(Object.keys(pickerSubmitBody('book', 'c19', 'thm-exr-1')).sort())
    === JSON.stringify(['action', 'address', 'book', 'code'])
  && pickerSubmitBody('book', 'c19', 'thm-exr-1').action === 'ensure'
  && pickerSubmitBody('book', 'c19', 'thm-exr-1').address === 'thm-exr-1')
ok('the ensure body carries no selection: the page is built for the whole group',
  !('exercises' in pickerSubmitBody('book', 'c19', 'thm-exr-1'))
  && !('problems' in pickerSubmitBody('book', 'c19', 'thm-exr-1')))
const pickerStem = '卓里奇数分二 第十九章 渐近展开式 习题一 解答'
const act = pickerActBody('book', 'c19', 'thm-exr-1', '习题一', ['thm-exr-3', 'thm-exr-1'], pickerStem)
ok('the chat act names the group, the label and the picked problems',
  act.action === 'exercise-solve' && act.bookId === 'book' && act.code === 'c19'
  && act.address === 'thm-exr-1' && act.text === '习题一'
  && act.exercises === 'thm-exr-3,thm-exr-1', act)
ok('the act carries the ensure stem as its link so the answer can show the HTML product row',
  act.link === pickerStem
  && pickerActBody('book', 'c19', 'thm-exr-1', '习题一', ['thm-exr-1']).link === ''
  && pickerActBody('book', 'c19', 'thm-exr-1', '习题一', ['thm-exr-1'], '  ').link === '',
  act)
ok('the act dedupes and drops unusable addresses instead of posting them',
  pickerActBody('book', 'c19', 'thm-exr-1', '习题一',
    ['thm-exr-3', 'thm-exr-3', 'bad address', '', 'thm-exr-1']).exercises === 'thm-exr-3,thm-exr-1')
ok('an empty selection is still a well-formed act',
  pickerActBody('book', 'c19', 'thm-exr-1', '习题一', []).exercises === ''
  && pickerActBody('book', 'c19', 'thm-exr-1', '习题一', null).exercises === '')

/* ------------------------------------------------------- the component --- */
ok('the panel is exported and is a component',
  typeof ExercisePicker === 'function')
ok('the panel reads the frozen index endpoint with the group address',
  /request\('GET', exerciseIndexQuery\(bookId, code, address\)\)/u.test(pickerText)
  && /PICKER_INDEX_ROUTE = 'exercise-index'/u.test(pickerText)
  && pickerText.includes('`${PICKER_INDEX_ROUTE}?book='))
ok('a row with an existing solution is greyed out and cannot be pressed',
  /const selectable = pickerSelectable\(row\)/u.test(pickerText)
  && /disabled: !selectable/u.test(pickerText)
  && /style: selectable \? ROW_STYLE : ROW_SOLVED_STYLE/u.test(pickerText)
  && /row\.solved \? h\('span', \{ style: META_STYLE \}, PICKER_SOLVED\)/u.test(pickerText)
  && PICKER_SOLVED === '已有解答')
ok('the footer carries exactly 全选 / 清空 / 取消 / 生成解答',
  /PICKER_SELECT_ALL = '全选'/u.test(pickerText)
  && /PICKER_CLEAR = '清空'/u.test(pickerText)
  && /PICKER_CANCEL = '取消'/u.test(pickerText)
  && /PICKER_SUBMIT = '生成解答'/u.test(pickerText)
  && /\}, PICKER_SELECT_ALL\)/u.test(pickerText)
  && /\}, PICKER_CLEAR\)/u.test(pickerText)
  && /\}, PICKER_CANCEL\)/u.test(pickerText)
  && /\}, PICKER_SUBMIT\)/u.test(pickerText))
ok('the submit hands the picked addresses (in book order) to the reader',
  /Promise\.resolve\(onSubmit\(picked, groupLabel\)\)/u.test(pickerText)
  && /const picked = pickerOrdered\(rows, selected\)/u.test(pickerText))
ok('生成解答 stays disabled while nothing is picked or the write is running',
  /disabled: busy \|\| picked\.length === 0/u.test(pickerText))
ok('the panel is one read per mount, with a live guard',
  /let alive = true/u.test(pickerText) && /return \(\) => \{ alive = false \}/u.test(pickerText))
ok('an empty index and a refused read are each one line, never a dead panel',
  /role: 'status' \}, PICKER_LOADING\)/u.test(pickerText)
  && /role: 'status' \}, PICKER_EMPTY\)/u.test(pickerText)
  && /role: 'status' \}, `\$\{PICKER_FAILED\}\$\{failure\}`\)/u.test(pickerText)
  && PICKER_LOADING !== '' && PICKER_FAILED !== ''
  // The empty line names the group, not a blank panel.
  && PICKER_EMPTY === '这一组还没有可选的题。'
  && /: rows\.length === 0/u.test(pickerText))
ok('a group the index named nothing for still gets a title, never a blank one',
  /PICKER_GROUP_FALLBACK = '习题'/u.test(pickerText)
  && /index\.label === '' \? PICKER_GROUP_FALLBACK : index\.label/u.test(pickerText))
ok('the panel is the existing dialog shell: backdrop + 1px/12px/one shadow',
  /className: 'md-env-backdrop'/u.test(pickerText)
  && /className: 'md-env-dialog'/u.test(pickerText)
  && /borderRadius: '12px'/u.test(pickerText)
  && /border: '1px solid var\(--pdf-border/u.test(pickerText)
  && /boxShadow: 'var\(--pdf-shadow/u.test(pickerText))
ok('the title is 生成解答 · <group>',
  PICKER_TITLE === '生成解答' && /PICKER_TITLE_SEP = ' · '/u.test(pickerText)
  && /const title = `\$\{PICKER_TITLE\}\$\{PICKER_TITLE_SEP\}\$\{groupLabel\}`/u.test(pickerText))
ok('Escape and a press on the scrim close the panel',
  /window\.addEventListener\('keydown', onEscape\)/u.test(pickerText)
  && /event\.target !== event\.currentTarget/u.test(pickerText))
ok('the panel brings no new dependency and no UI library',
  !/from '[^']*(?:react-dom|antd|@mui|bootstrap|styled-components)[^']*'/u.test(pickerText)
  && /from '\.\.\/\.\.\/shared\/react\.js'/u.test(pickerText)
  && /from '\.\.\/\.\.\/shared\/kit\.js'/u.test(pickerText))
ok('no locale key was added for the picker',
  !pickerText.includes("from '../../shared/locale.js'")
  && !/format\('/u.test(pickerText)
  // The words that are distinctive to this panel (the generic ones — 取消, 清空 —
  // already exist in the dictionary, so they cannot prove anything here). 全选
  // is no longer picker-only either: H94's bookOcrPlanSelectAll carries it.
  && [PICKER_TITLE, PICKER_SOLVED, PICKER_LOADING, PICKER_EMPTY, PICKER_FAILED]
    .every(text => text === '' || !localeText.includes(text)))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`EXERCISE PICKER FAILED (${failures})`)
  process.exit(1)
}
console.log('exercise picker ok')
