/**
 * The document-language judgement the address labels follow (shared/text-lang).
 *
 *   node test/text-lang.test.mjs
 *
 * Plain Node, no DOM: the module under test is a pure function of strings, so
 * every case here is a literal. Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/text-lang
 */
import {
  cjkShare,
  documentLang,
  letterCount,
  textLang,
} from '../src/client/shared/text-lang.js'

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

/* ------------------------------------------------------- share of CJK -- */

ok('a Chinese sentence is all Han', cjkShare('定理由此可见') === 1, cjkShare('定理由此可见'))
ok('an English sentence has no Han',
  cjkShare('Every group has an identity') === 0, cjkShare('Every group has an identity'))
ok('digits and punctuation carry no language',
  cjkShare('定理 1.2') === 1 && cjkShare('Theorem 1.2') === 0,
  [cjkShare('定理 1.2'), cjkShare('Theorem 1.2')])

const mixed = cjkShare('定理 Theorem')
ok('a mixed sample divides Han by Han plus Latin letters',
  Math.abs(mixed - 2 / 9) < 1e-12, mixed)
ok('a mixed sample past the threshold reads Chinese',
  textLang('定理 Theorem') === 'zh', textLang('定理 Theorem'))
ok('a mostly-English sample with one Han character reads English',
  textLang('Theorem 的') === 'en' && cjkShare('Theorem 的') === 1 / 8,
  [textLang('Theorem 的'), cjkShare('Theorem 的')])

const boundary = `定理论${'abcdefghijklmnopq'}`
ok('exactly 15% Han is still English (the threshold is strictly above)',
  Math.abs(cjkShare(boundary) - 0.15) < 1e-12 && textLang(boundary) === 'en',
  [cjkShare(boundary), textLang(boundary)])

/* --------------------------------------------------- no text, no vote -- */

ok('an empty string has no share', cjkShare('') === 0 && letterCount('') === 0)
ok('an empty string has no language', textLang('') === '')
ok('a formula is not prose',
  textLang('$x^2+1$') === '' && letterCount('$x^2+1$') === 0,
  [textLang('$x^2+1$'), letterCount('$x^2+1$')])
ok('a display formula is not prose',
  textLang('$$\\frac{1}{2}$$') === '' && cjkShare('$$\\frac{1}{2}$$') === 0,
  textLang('$$\\frac{1}{2}$$'))
ok('numbers and punctuation alone have no language',
  textLang('1.2 — 3.4; (5)') === '' && letterCount('1.2 — 3.4; (5)') === 0,
  textLang('1.2 — 3.4; (5)'))
ok('a non-string has no language',
  textLang(null) === '' && textLang(undefined) === '' && cjkShare(null) === 0)
ok('an array of empty samples has no language', textLang(['', null, '  ']) === '')
ok('letterCount counts Han and Latin letters only',
  letterCount('定理 1.2') === 2 && letterCount('$x$') === 0,
  [letterCount('定理 1.2'), letterCount('$x$')])

/* ------------------------------------------------------- whole chapter -- */

const ZH_SOURCE = {
  sections: [
    { id: 's-1.1', number: '1.1', title: '集合与映射', page: 1 },
    { id: 's-1.2', number: '1.2', title: '群的定义', page: 4 },
  ],
  theorems: [
    { id: 'thm-1.2', kind: 'thm', number: '1.2', title: '并集', page: 6, statement: '两个集合的并仍是一个集合。' },
    { id: 'thm-1.4', kind: 'def', number: '1.4', title: '映射的定义', page: 9, statement: '映射是两个集合之间的对应。' },
  ],
}

const EN_SOURCE = {
  sections: [
    { id: 's-1.1', number: '1.1', title: 'Groups and homomorphisms', page: 1 },
    { id: 's-1.2', number: '1.2', title: 'Normal subgroups', page: 4 },
  ],
  theorems: [
    { id: 'thm-1.2', kind: 'thm', number: '1.2', title: 'First isomorphism theorem', page: 6, statement: 'Let f be a homomorphism; then G/ker f is isomorphic to im f.' },
  ],
}

ok('a Chinese chapter reads Chinese', documentLang(ZH_SOURCE) === 'zh', documentLang(ZH_SOURCE))
ok('an English chapter reads English', documentLang(EN_SOURCE) === 'en', documentLang(EN_SOURCE))
ok('a missing or empty source has no language',
  documentLang(null) === '' && documentLang(undefined) === '' && documentLang({}) === '',
  [documentLang(null), documentLang({})])
ok('a source with numbers-only titles has no language',
  documentLang({ sections: [{ title: '1' }, { title: '2.3' }], theorems: [] }) === '')
ok('non-string titles are not read',
  documentLang({ sections: [{ title: 42 }], theorems: [{ title: null, statement: null }] }) === '')

ok('an empty title falls back to the first statement that has text',
  documentLang({ sections: [], theorems: [{ title: '', statement: 'The identity element is unique.' }] }) === 'en',
  documentLang({ sections: [], theorems: [{ title: '', statement: 'The identity element is unique.' }] }))
ok('a Chinese first statement reads Chinese',
  documentLang({ sections: [], theorems: [{ title: '', statement: '单位元是唯一的。' }] }) === 'zh')

ok('a formula-only statement gives no vote',
  documentLang({ sections: [], theorems: [{ title: '', statement: '$x^2 + 1 = 0$' }] }) === '',
  documentLang({ sections: [], theorems: [{ title: '', statement: '$x^2 + 1 = 0$' }] }))

const zhWithTerms = ['第 1 章 群论', '本章讨论群、环、域与同态']
ok('a Chinese chapter with English terms stays Chinese',
  textLang(zhWithTerms) === 'zh' && textLang('设 $x\\in G$，则 $x$ 的阶整除群阶') === 'zh',
  [textLang(zhWithTerms), textLang('设 $x\\in G$，则 $x$ 的阶整除群阶')])
ok('an English chapter with a stray Chinese word stays English',
  textLang(['1 Groups', 'A group is a set with an operation 群']) === 'en',
  textLang(['1 Groups', 'A group is a set with an operation 群']))
ok('a chapter whose sample is only formulas has no language',
  documentLang({
    sections: [{ title: '$x^2$' }],
    theorems: [{ title: '$$\\int_0^1$$', statement: '$\\alpha$' }],
  }) === '')

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
