/**
 * Book-name matching for the recycle-bin routes (N-7): exact first, then a
 * separator-bounded prefix, and only when it is the only candidate. `拓扑学`
 * must never resolve to `拓扑学白皮书`.
 *
 *   node test/book-match.test.mjs
 */
import { pickBookName } from '../src/host/book-match.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

ok('an exact name wins', pickBookName(['拓扑学', '拓扑学白皮书'], '拓扑学') === '拓扑学')
ok('the splitter suffix is matched', pickBookName(['概率论', '概率论-2'], '概率论-2') === '概率论-2')
ok('a book with -2 resolves to the -2 folder', pickBookName(['其他', '数学分析-2'], '数学分析') === '数学分析-2')
ok('a longer book never borrows a shorter folder', pickBookName(['拓扑学', '拓扑学白皮书'], '拓扑学白皮书') === '拓扑学白皮书')
ok('the shorter book never matches the longer folder', pickBookName(['拓扑学白皮书'], '拓扑学') === '')
ok('an ambiguous boundary prefix is refused', pickBookName(['书-2', '书-3'], '书') === '')
ok('a reverse boundary resolves', pickBookName(['数学分析'], '数学分析-上') === '数学分析')
ok('a bare substring is not a match', pickBookName(['ProbabilityTheory'], 'Probability') === '')
ok('an empty book matches nothing', pickBookName(['书'], '') === '' && pickBookName(['书'], '   ') === '')
ok('no candidates is a miss', pickBookName([], '书') === '' && pickBookName(null, '书') === '')

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`BOOK MATCH FAILED (${failures})`)
  process.exit(1)
}
console.log('book match ok')
