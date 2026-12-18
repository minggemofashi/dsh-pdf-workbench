/**
 * QA answers show the fixed lead sentence as its own bubble.
 *
 *   node test/qa-lead-bubble.test.mjs
 *
 * Pure display splitter: only a settled QA answer whose first top-level
 * paragraph starts with `你问的是` and is followed by a real blank line splits
 * in two. Formulas, fenced code and lists/tables are not cut; old messages and
 * streaming rows stay one bubble because the caller only invokes this on
 * settled QA answers. The stored message text/key is never changed here.
 */
import { splitQaLead } from '../src/client/features/chat/qa-lead.js'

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
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

const LEAD = '你问的是：为什么 $f$ 在 $x=0$ 连续？'
const BODY = '由定义，$\\lim_{x\\to0}f(x)=f(0)$，所以 $f$ 在 0 处连续。'
same('a settled QA answer splits into exactly [lead, body]',
  splitQaLead(`${LEAD}\n\n${BODY}`), [LEAD, BODY])
same('the lead can contain inline formulas without being split at a period',
  splitQaLead(`${LEAD}这里 $a.b$ 与 $c$。\n\n${BODY}`),
  [`${LEAD}这里 $a.b$ 与 $c$。`, BODY])
same('multiple body paragraphs all stay in the second bubble',
  splitQaLead(`${LEAD}\n\n${BODY}\n\n第二段仍然在正文气泡里。`),
  [LEAD, `${BODY}\n\n第二段仍然在正文气泡里。`])
same('an old message without the fixed lead stays one bubble',
  splitQaLead(BODY), [BODY])
same('no real blank line after the lead means no split',
  splitQaLead(`${LEAD}\n${BODY}`), [`${LEAD}\n${BODY}`])
same('a lead without following content stays one bubble',
  splitQaLead(`${LEAD}\n\n`), [LEAD])
same('CRLF is normalized before the paragraph scan',
  splitQaLead(`${LEAD}\r\n\r\n${BODY}`), [LEAD, BODY])
same('a BOM before the lead does not stop the split',
  splitQaLead(`\uFEFF${LEAD}\n\n${BODY}`), [LEAD, BODY])

const formula = [
  '你问的是下面这个式子是否收敛？',
  '$$',
  'a_1=1',
  '',
  'a_2=2',
  '$$',
  '',
  '正文从公式后开始。',
].join('\n')
same('a blank line inside display math is not mistaken for the paragraph boundary',
  splitQaLead(formula),
  [['你问的是下面这个式子是否收敛？', '$$', 'a_1=1', '', 'a_2=2', '$$'].join('\n'), '正文从公式后开始。'])

const fenced = [
  '你问的是这段代码输出什么？',
  '```text',
  'line one',
  '',
  'line two',
  '```',
  '',
  '正文。',
].join('\n')
same('a blank line inside a fenced code block is not mistaken for the paragraph boundary',
  splitQaLead(fenced),
  [['你问的是这段代码输出什么？', '```text', 'line one', '', 'line two', '```'].join('\n'), '正文。'])

const blockBody = [
  '- 第一项',
  '- 第二项',
  '',
  '| 变量 | 值 |',
  '| --- | --- |',
  '| $x$ | $0$ |',
  '',
  '```js',
  'const x = 1',
  '',
  'const y = 2',
  '```',
  '',
  '结尾段落。',
].join('\n')
const blockSplit = splitQaLead(`${LEAD}\n\n${blockBody}`)
same('lists, tables and fenced code in the body survive as one untouched second bubble',
  blockSplit, [LEAD, blockBody])
ok('the body keeps all interior blank lines and markdown tables',
  blockSplit[1].includes('| $x$ | $0$ |') && blockSplit[1].includes('const x = 1\n\nconst y = 2'))

const withFence = `${LEAD}\n\n${BODY}\n\n\`\`\`pdfdesk-card\n{"address":"thm-thm-1.1","blocks":[]}\n\`\`\``
const stripped = splitQaLead(withFence)
ok('the protocol card fence is stripped before splitting and never leaks into either bubble',
  stripped.length === 2 && stripped[0] === LEAD && stripped[1] === BODY
  && !stripped.join('\n').includes('pdfdesk-card'), stripped)

same('empty input yields one empty piece',
  splitQaLead(''), [''])
same('non-string input yields one empty piece',
  splitQaLead(null), [''])
same('a paragraph that only mentions the phrase later is not split',
  splitQaLead(`有人问：${LEAD}\n\n${BODY}`), [`有人问：${LEAD}\n\n${BODY}`])
same('the stored source text is not changed by the pure splitter',
  (() => {
    const original = `${LEAD}\n\n${BODY}`
    splitQaLead(original)
    return original
  })(), `${LEAD}\n\n${BODY}`)

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`QA LEAD BUBBLE FAILED (${failures})`)
  process.exit(1)
}
console.log('qa lead bubble ok')
