/**
 * Legacy provenance recovery: old products traced back through session logs.
 *
 *   node test/trace-products.test.mjs
 *
 * The rule being checked: only tool calls and tool results are evidence, an
 * `article_pdf` title beats a mere file name, the earliest event wins a tie, and
 * chat text never claims a product. Recovered rows are persisted exactly like
 * live ones, so the product list can group them.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { readProducts } from '../src/host/stores/products.js'
import { traceAndRecord, traceProducts } from '../src/host/trace-products.js'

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

const call = (seq, time, name, args) => ({ type: 'tool/call', seq, time, data: { name, arguments: JSON.stringify(args) } })
const result = (seq, time, text) => ({ type: 'tool/result', seq, time, data: { content: text } })
const chat = (seq, time, text) => ({ type: 'assistant/message', seq, time, data: { content: [{ type: 'text', text }] } })

const logs = {
  's-extract': { events: [
    chat(1, 1000, '我先写一篇导读。'),
    call(2, 2000, 'article_pdf', { title: '产物甲', markdown: '# 正文' }),
    result(3, 2100, '长文已排版：产物甲.pdf（typst，1234 字符）\n路径：/库/产物/书/c18/产物甲.pdf'),
  ] },
  's-qa': { events: [
    call(1, 5000, 'pwsh', { command: 'pdfkit.py render /库/产物/书/c18/产物甲.pdf' }),
    call(2, 5100, 'pwsh', { command: 'pdfkit.py render /库/产物/书/c18/作业 10_解析版.pdf' }),
    chat(3, 5200, '这是 别的.pdf 的说明，不是证据。'),
    // An image copied by a shell call: the file-name rule must know every kind
    // the chapter list shows, not only PDF/Markdown.
    call(4, 5300, 'pwsh', { command: "Copy-Item /tmp/rendered.png 'D:\\库\\产物\\书\\c18\\c18_logic.png'" }),
    // A longer CJK name that merely ends with the stem is not this product.
    call(5, 5400, 'pwsh', { command: 'render /库/产物/书/c18/总结逻辑图.pdf' }),
    // The generated HTML document is a product file too (S2a).
    call(6, 5500, 'pwsh', { command: 'render /库/产物/书/c18/网页产物.html' }),
  ] },
  's-late': { events: [
    call(1, 4000, 'pwsh', { command: 'render /库/产物/书/c18/产物甲.pdf' }),
    call(2, 4100, 'pwsh', { command: 'convert /库/产物/书/c18/报告.docx' }),
  ] },
}

const readSession = async id => {
  if (logs[id] === undefined) throw new Error('missing')
  return logs[id]
}
const titleOf = async id => ({
  's-extract': '[书 c18] 提取',
  's-qa': '[书 c18] 答疑',
  's-late': '[书 c18] 习题',
}[id] ?? '')

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-trace-'))
try {
  const rows = await traceProducts({
    sessionIds: ['s-extract', 's-qa', 's-late'],
    stems: ['产物甲', '作业 10_解析版', '别的', '无主', 'c18_logic', '报告', '逻辑图'],
    readSession,
    titleOf,
  })
  const byStem = new Map(rows.map(row => [row.stem, row]))
  ok('an article_pdf title wins over a later file mention', byStem.get('产物甲').sessionId === 's-extract', byStem.get('产物甲'))
  ok('the mode comes from the session title', byStem.get('产物甲').mode === 'extract')
  ok('a file name in a tool call is evidence', byStem.get('作业 10_解析版').sessionId === 's-qa', byStem.get('作业 10_解析版'))
  ok('chat text is not evidence', byStem.get('别的') === undefined)
  ok('a product nobody mentions stays unknown', byStem.get('无主') === undefined)
  ok('an image name in a shell call is evidence', byStem.get('c18_logic')?.sessionId === 's-qa', byStem.get('c18_logic'))
  ok('an Office document name is evidence', byStem.get('报告')?.sessionId === 's-late', byStem.get('报告'))
  ok('a longer name ending with the stem is not this product', byStem.get('逻辑图') === undefined, byStem.get('逻辑图'))

  const htmlRows = await traceProducts({
    sessionIds: ['s-qa'],
    stems: ['网页产物'],
    readSession,
    titleOf,
  })
  ok('a .html file name in a tool call is evidence',
    htmlRows.length === 1 && htmlRows[0].sessionId === 's-qa', htmlRows)

  const tracked = await traceAndRecord({
    libraryDir: root,
    book: '书',
    code: 'c18',
    sessionIds: ['s-extract', 's-qa', 's-late'],
    files: [{ name: '产物甲.pdf' }, { name: '产物甲.md' }, { name: '作业 10_解析版.pdf' }, { name: 'c18_logic.png' }, { name: '报告.docx' }],
    records: {},
    readSession,
    titleOf,
  })
  ok('one trace pass records every product it matched', tracked.traced === 4 && tracked.checked === 4, tracked)
  const stored = await readProducts(root, '书', 'c18')
  ok('the recovered rows are persisted', stored.products['产物甲'] !== undefined && stored.products['产物甲'].sessionId === 's-extract')
  ok('a recovered row keeps the file time, not the trace time', stored.products['产物甲'].createdAt === 2000, stored.products['产物甲'])

  const again = await traceAndRecord({
    libraryDir: root,
    book: '书',
    code: 'c18',
    sessionIds: ['s-extract', 's-qa'],
    files: [{ name: '产物甲.pdf' }],
    records: stored.products,
    readSession,
    titleOf,
  })
  ok('a chapter with records needs no second trace', again.traced === 0 && again.checked === 0, again)
} finally {
  await rm(root, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exit(1)
}
