/**
 * T-35: one continuous proof rendered inside the normal callout, with legacy
 * step JSON still readable.
 */
import { renderMarkdownHtml } from '../src/host/html-render.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) console.log(`PASS  ${name}`)
  else {
    failures += 1
    console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
  }
}

const proof = [
  '> [!推导]- 按例子的证明',
  '> ```pdfdesk-walk',
  '> {"proof":"例 3 的全椭圆积分说明一般论证。设 $k_0\\\\in(0,1)$。\\n\\n由一致连续性，$\\\\varphi_k$ 一致趋于 $\\\\varphi_{k_0}$，故可把极限移进积分。\\n\\n回到一般矩形，同样的估计给出 $F$ 连续。"}',
  '> ```',
].join('\n')
const proofHtml = await renderMarkdownHtml(proof, { title: 'proof' })
ok('a new proof fence renders prose paragraphs inside the single callout',
  proofHtml.includes('pdfdesk-walk-prose') && proofHtml.includes('<p>') && proofHtml.includes('一致连续性')
  && proofHtml.includes('回到一般矩形'), proofHtml.slice(-1200))
ok('a new proof fence does not render legacy per-step fold boxes',
  !proofHtml.includes('class="pdfdesk-walk-step"') && !proofHtml.includes('class="pdfdesk-walk-title"'), proofHtml.slice(-1200))

const legacy = [
  '> [!推导]- 按例子的证明',
  '> ```pdfdesk-walk',
  '> {"steps":[{"title":"第一步","body":"旧正文"}]}',
  '> ```',
].join('\n')
const legacyHtml = await renderMarkdownHtml(legacy, { title: 'legacy' })
ok('an old steps fence remains readable as a legacy step fold',
  legacyHtml.includes('class="pdfdesk-walk-step"') && legacyHtml.includes('第一步') && legacyHtml.includes('旧正文'),
  legacyHtml.slice(-800))

const bad = [
  '> [!推导]- 按例子的证明',
  '> ```pdfdesk-walk',
  '> {"proof":',
  '> ```',
].join('\n')
const badHtml = await renderMarkdownHtml(bad, { title: 'bad' })
ok('a broken proof fence still falls back without throwing',
  badHtml.includes('pdfdesk-walk-bad') || badHtml.includes('{"proof":'), badHtml.slice(-500))

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`WALK PROOF FAILED (${failures})`)
  process.exit(1)
}
console.log('walk proof ok')
