/**
 * The optional, user-triggered retrospective of a finished note task.
 *
 *   node test/note-review.test.mjs
 */
import { noteReviewPrompt, NOTE_REVIEW_DEFAULT_QUESTION, reviewNoteTask } from '../src/host/note-review.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name} ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const runProcess = {
  phase: 'failed',
  stages: { generate: { startedAt: 1, endedAt: 900001, status: 'failed', detail: '超时' } },
  thinking: { discover: '先通读段落', generate: '我再用代码整理一下卡片' },
  tools: [{ name: 'cua_run_code', args: 'cards=[]', at: 3 }],
  draftCount: 2,
  total: 53,
  notes: [{ at: 4, text: '收下 2 张草稿' }],
}

const prompt = noteReviewPrompt({ process: runProcess, error: { code: 'timeout', message: '15 分钟超时' } })
ok('the default question is the one the reader wanted to ask', prompt.includes(NOTE_REVIEW_DEFAULT_QUESTION))
ok('the review prompt carries stage timings, tools, notes and thinking as evidence',
  prompt.includes('900001') && prompt.includes('cua_run_code') && prompt.includes('收下 2 张草稿')
  && prompt.includes('我再用代码整理一下卡片') && prompt.includes('15 分钟超时'))
ok('the review explicitly forbids redoing the task, writing files or calling tools',
  prompt.includes('不要重做任务') && prompt.includes('不要写文件') && prompt.includes('不要调用任何工具'))
ok('the review asks for ranked plugin improvements without lowering reasoning',
  prompt.includes('2–4 条') && prompt.includes('不要建议降低推理强度'))
ok('a custom question is trimmed and bounded',
  noteReviewPrompt({ process: runProcess, question: '  哪里最慢？  ' }).includes('哪里最慢？')
  && !noteReviewPrompt({ process: runProcess, question: '  哪里最慢？  ' }).includes('  哪里最慢？  '))

const calls = []
const llm = {
  async *stream(request) {
    calls.push(request)
    yield { type: 'reasoning-delta', text: '先看时间线' }
    yield { type: 'text-delta', text: '时间主要花在主生成阶段。' }
    yield { type: 'text-delta', text: '建议提供专用的卡片工具。' }
    yield { type: 'finish', reason: { kind: 'completed' } }
  },
}
const answer = await reviewNoteTask({
  process: runProcess,
  error: { code: 'timeout', message: '15 分钟超时' },
  model: { provider: 'fake', model: 'fake-model', reasoningEffort: 'high' },
  question: '为什么这么慢？',
  llm,
})
ok('the retrospective returns only the final answer text, not its reasoning deltas',
  answer === '时间主要花在主生成阶段。建议提供专用的卡片工具。', answer)
ok('it runs on the recorded task model and keeps the high effort',
  calls.length === 1 && calls[0].provider === 'fake' && calls[0].model === 'fake-model'
  && calls[0].reasoningEffort === 'high' && calls[0].maxTokens === 1800, calls[0])
ok('it is a short text-only request, not a tools-enabled generation session',
  !calls[0].tools && calls[0].messages.length === 1 && calls[0].messages[0].role === 'user')

let failed = ''
try {
  await reviewNoteTask({
    process: runProcess,
    model: { provider: 'fake', model: 'fake-model' },
    llm: {
      async *stream() {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: '上游失败' } } }
      },
    },
  })
} catch (error) {
  failed = error.code + ':' + error.message
}
ok('a failed retrospective is a normal error with its own code', failed.startsWith('review-failed:'), failed)

let noProcess = ''
try {
  await reviewNoteTask({ model: { provider: 'fake', model: 'fake' }, llm, process: null })
} catch (error) {
  noProcess = error.code
}
ok('a task without a process snapshot cannot be sent to the model', noProcess === 'no-process', noProcess)
let noModel = ''
try {
  await reviewNoteTask({ process: runProcess, model: null, llm })
} catch (error) {
  noModel = error.code
}
ok('a task without a recorded model cannot be reviewed', noModel === 'no-model', noModel)

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
