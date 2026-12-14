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
  // already exist in the dictionary, so they cannot prove anything here).
  && [PICKER_TITLE, PICKER_SOLVED, PICKER_LOADING, PICKER_EMPTY, PICKER_FAILED, '全选']
    .every(text => text === '' || !localeText.includes(text)))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`EXERCISE PICKER FAILED (${failures})`)
  process.exit(1)
}
console.log('exercise picker ok')
