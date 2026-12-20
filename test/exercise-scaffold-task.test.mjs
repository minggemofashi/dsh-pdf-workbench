/**
 * The silent scaffold task's two historical failure points: the parser must
 * accept the scaffold-only `{address, scaffold}` card (not require `blocks`),
 * and c18's OCR `习 题` / `### 7.` exercise headings must keep the whole 12
 * problems inside exercise mode (2026-12-16).
 */
import { readFileSync } from 'node:fs'
import { buildSourceRecord } from '../src/host/chapter-source.js'
import { BANK_SCRIPT, bankScriptFor } from '../src/host/exercise-bank-assets.js'
import { exerciseGroupsOf } from '../src/host/exercise-page.js'
import { createExerciseScaffoldService, scaffoldFromAnswer } from '../src/host/exercise-scaffold-task.js'

let checks = 0
let failures = 0
function ok(name, pass, detail) {
  checks += 1
  if (pass) console.log(`PASS  ${name}`)
  else {
    failures += 1
    console.log(`FAIL  ${name}  ${typeof detail === 'string' ? detail : JSON.stringify(detail ?? '')}`)
  }
}

const steps = [
  { title: '更弱的命题', statement: '证明 $\\sin x$ 的相关级数。', proof: '这是更简单的情形。' },
  { title: '推出原题', statement: '由上一命题推出原题。', proof: '逐项应用即可。' },
]
const card = JSON.stringify({ address: 'thm-exr-1', scaffold: { mode: 'same', steps } })
const answer = `拆法：同逻辑\n已收到你的指令，我来把这道题拆成几步更简单的小题\n\n\`\`\`pdfdesk-card\n${card}\n\`\`\`\n`
const parsed = scaffoldFromAnswer(answer, 'thm-exr-1')
ok('a scaffold-only card with no blocks is a valid scaffold', parsed !== null && parsed.mode === 'same' && parsed.steps.length === 2, String(parsed))
ok('a card addressed to another problem is rejected', scaffoldFromAnswer(answer, 'thm-exr-2') === null, true)
ok('a scaffold card without an address is accepted for the known target', scaffoldFromAnswer(`\`\`\`pdfdesk-card\n${JSON.stringify({ scaffold: { mode: 'same', steps } })}\n\`\`\``, 'thm-exr-1') !== null, true)
ok('a note-shaped card without scaffold is rejected', scaffoldFromAnswer(`\`\`\`pdfdesk-card\n${JSON.stringify({ address: 'thm-exr-1', blocks: [{ type: 'qa' }] })}\n\`\`\``, 'thm-exr-1') === null, true)

const synthetic = [
  '## 第 1 页',
  '',
  '§ 1. 标题',
  '',
  '习 题',
  '',
  '1. 第一题.',
  '',
  '### 2. 第二题.',
  '',
  '3. 第三题.',
  '',
  '## 第 2 页',
  '',
  '§ 2. 下一节',
  '',
  '定理 2.1 一条正文。',
].join('\n')
const source = buildSourceRecord({ book: '测试书', code: 'c01', text: synthetic, provider: 'ocr', quality: 'ok', pdf: null })
const exr = source.theorems.filter(item => item.kind === 'exr')
const groups = exerciseGroupsOf(source)
ok('a spaced 习 题 heading opens the exercise block', exr.length === 3 && exr[0].number === '1', exr.map(item => item.id))
ok('an OCR markdown heading over an exercise item keeps exercise mode', exr.some(item => item.number === '2') && exr.some(item => item.number === '3'), exr.map(item => item.number))
ok('the three exercise items form one group', groups.length === 1 && groups[0].addresses.length === 3, groups.map(group => group.addresses.length))

const tableSource = buildSourceRecord({
  book: '测试书', code: 'c01',
  text: '## 第 1 页\n\n§ 1. 标题\n\n习题\n\n1. 下表：\n<table>\n<tr>\n<td>$x$</td><td>$y$</td>\n</tr>\n<tr>\n<td>1</td><td>2</td>\n</tr>\n</table>\n',
  provider: 'ocr', quality: 'ok', pdf: null,
})
const tableStatement = tableSource.theorems.find(item => item.kind === 'exr')?.statement || ''
ok('an OCR HTML table becomes a Markdown table', tableStatement.includes('| $x$ | $y$ |') && tableStatement.includes('| 1 | 2 |') && !tableStatement.includes('<table>'), tableStatement)

const bankText = readFileSync(new URL('../src/host/exercise-bank-assets.js', import.meta.url), 'utf8')
ok('the closed narrow TOC drawer casts no shadow', !/transform: translateX\(-104%\); transition: transform \.18s ease; box-shadow/u.test(bankText), bankText.match(/\.bank-toc \{[^}]*\}/u)?.[0])
ok('the open narrow TOC drawer keeps its shadow', /\.bank-reader\[data-toc-open="true"\] \.bank-toc \{ transform: translateX\(0\); box-shadow: 30px 0 70px -36px rgba\(0, 0, 0, \.6\); \}/u.test(bankText), true)

let reply = answer
const events = []
const archives = []
let sequence = 0
const writes = []
let taskId = ''
const agent = {
  followup() {
    events.push({ type: 'turn/start', seq: ++sequence })
    const text = reply
    setTimeout(() => {
      events.push({ type: 'assistant/message', seq: ++sequence, data: { message: { role: 'assistant', content: [{ type: 'text', text }] } } })
    }, 0)
  },
  whenIdle() { return new Promise(resolve => setTimeout(resolve, 15)) },
}
const services = {
  agents: { create: async () => ({ agent, dispose() {} }) },
  query: { readSession: async () => ({ events: events.map(event => ({ ...event })) }) },
  workspace: { archiveSession: async sessionId => { archives.push(sessionId) } },
  agentOptions: () => ({}),
}
const service = createExerciseScaffoldService({
  sessionServices: () => services,
  writeScaffold: async (target, scaffold) => { writes.push({ target, scaffold }) },
  timeoutMs: 1000,
  feedbackTimeoutMs: 1000,
  dataDir: 'test-data',
})
const tick = () => new Promise(resolve => setTimeout(resolve, 12))
taskId = service.start({
  book: '书', code: 'c01', name: '习题页.md', address: 'thm-exr-1', mode: 'same', prompt: '请拆解这道题。',
  target: { book: '书', code: 'c01', name: '习题页.md', address: 'thm-exr-1' },
}).taskId
for (let i = 0; i < 30 && service.status(taskId).state !== 'done' && service.status(taskId).state !== 'failed'; i += 1) await tick()
const settled = service.status(taskId)
ok('the silent task reaches done', settled.state === 'done' && settled.phase === 'done', settled.error)
ok('the task session is not archived before its turn runs', archives.length === 0, archives)
ok('the host writes the parsed scaffold exactly once', writes.length === 1 && writes[0].scaffold.mode === 'same' && writes[0].scaffold.steps.length === 2, writes)
ok('the task has a fresh hidden session id', typeof service.status(taskId).taskId === 'string' && events.length === 2, events.length)
ok('the chapter lookup finds the newest task for a returning panel', service.latestFor('书', 'c01')?.taskId === taskId && service.latestFor('书', 'c02') === null, service.latestFor('书', 'c01'))

const readerText = readFileSync(new URL('../src/client/app/panes/reader.js', import.meta.url), 'utf8')
ok('a returning reader asks the Host for its chapter task', readerText.includes('exercise-scaffold-task?book=') && readerText.includes('payload.task'))
ok('closing the process dialog hides it but keeps a reopen chip', readerText.includes('hidden: true') && readerText.includes('md-scaffold-reopen'))

reply = '反馈：第一步利用了更弱的命题，然后把它推广回原题。'
const feedbackStarted = await service.feedback({ taskId, question: '第一步为什么这样构造？' })
ok('feedback on a finished task is accepted', feedbackStarted.ok === true, feedbackStarted)
for (let i = 0; i < 30 && service.status(taskId).feedbackState === 'running'; i += 1) await tick()
const afterFeedback = service.status(taskId)
ok('feedback returns a model reply in the same task', afterFeedback.feedbackState === 'done' && afterFeedback.feedbackText.includes('更弱的命题'), afterFeedback.feedbackText)

// H52: a homework task is the same hidden-session flow with its target marked
// homework; the Host write callback receives that flag (and decides the file).
reply = `\`\`\`pdfdesk-card\n${JSON.stringify({
  address: 'hw-0123456789abcdef',
  scaffold: { mode: 'same', steps: [{ title: '更弱命题', statement: 'HOMEWORK_WEAKER', proof: '证明。' }] },
})}\n\`\`\``
const homeworkId = service.start({
  book: '书', code: 'c01', name: '作业13 解答.md', address: 'hw-0123456789abcdef', mode: 'auto',
  prompt: '请拆解这道作业题。', homework: true,
  target: { book: '书', code: 'c01', name: '作业13 解答.md', address: 'hw-0123456789abcdef', section: '', homework: true },
}).taskId
for (let i = 0; i < 30 && service.status(homeworkId).state !== 'done' && service.status(homeworkId).state !== 'failed'; i += 1) await tick()
const homeworkSettled = service.status(homeworkId)
ok('a homework task reaches done, reports homework:true and keeps its target flag for the Host write',
  homeworkSettled.state === 'done' && homeworkSettled.homework === true
  && writes.length === 2 && writes[1].target.homework === true
  && writes[1].target.address === 'hw-0123456789abcdef' && writes[1].scaffold.mode === 'same',
  { task: homeworkSettled, writes })
ok('a non-homework task keeps the old public shape and the newest lookup carries the homework flag',
  !('homework' in settled) && service.latestFor('书', 'c01')?.homework === true,
  { plain: settled, latest: service.latestFor('书', 'c01') })
ok('the reader forwards homework:true on the start request and compares it in sameTarget',
  readerText.includes('const homework = payload.homework === true')
  && readerText.includes('&& (existing.homework === true) === homework')
  && readerText.includes('...(homework ? { homework: true } : {})'),
  true)
const bridgeText = readFileSync(new URL('../src/client/features/workspace/address-bridge.js', import.meta.url), 'utf8')
ok('the bridge only forwards the literal homework:true on a scaffold act',
  bridgeText.includes('const homework = scaffoldAct && data.homework === true')
  && bridgeText.includes('...(homework ? { homework: true } : {})'),
  true)
const homeworkBankScript = bankScriptFor(true)
ok('the homework bank script posts the homework marker and restores a homework question by its hw-… address without changing the shared script',
  homeworkBankScript.includes("if (data.homework === true && action.indexOf('scaffold') === 0) payload.homework = true;")
  && homeworkBankScript.includes("if (canonicalSection !== '' || data.homework === true)")
  && bankScriptFor(false) === BANK_SCRIPT
  && !BANK_SCRIPT.includes('data.homework === true'),
  true)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`EXERCISE SCAFFOLD TASK FAILED (${failures})`)
  process.exit(1)
}
