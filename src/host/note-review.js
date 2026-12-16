/**
 * One user-triggered, read-only retrospective of a finished note-generation
 * task. It is deliberately separate from generation: it never creates cards,
 * writes the notebook or changes the task state. The same selected model gets
 * the bounded process trace and the reader's question, and answers why the run
 * was slow and what should change in the plugin.
 *
 * @module dsh-pdf-workbench/note-review
 */
import { randomUUID } from 'node:crypto'

/** Default question offered by the UI. */
export const NOTE_REVIEW_DEFAULT_QUESTION = '你这次的生成为什么这么慢？哪些工具或规范让你多走了步骤？请给插件提出可执行的改进建议。'

/** User-authored review questions are short; this is a reflection, not another task. */
export const NOTE_REVIEW_QUESTION_CHARS = 1000

/** Wall-clock ceiling of the optional retrospective. */
export const NOTE_REVIEW_TIMEOUT_MS = 90_000

/** Output budget of the optional retrospective. */
export const NOTE_REVIEW_MAX_TOKENS = 1800

/** Longest reasoning excerpt sent to the retrospective (keeps the newest tail). */
const NOTE_REVIEW_THINKING_CHARS = 90_000

/**
 * Build the one user message of a retrospective. Only the bounded process
 * snapshot and the question are included; the notebook/chapter text is not
 * sent again.
 * @param {{ question?: unknown, process?: unknown, error?: unknown }} input - the finished run's process.
 * @returns {string} the review prompt.
 */
export function noteReviewPrompt(input) {
  const value = input !== null && typeof input === 'object' ? input : {}
  const asked = typeof value.question === 'string' && value.question.trim() !== ''
    ? value.question.trim().slice(0, NOTE_REVIEW_QUESTION_CHARS)
    : NOTE_REVIEW_DEFAULT_QUESTION
  const process = value.process !== null && typeof value.process === 'object' && !Array.isArray(value.process)
    ? value.process : {}
  const thinking = process.thinking !== null && typeof process.thinking === 'object' ? process.thinking : {}
  const trim = text => {
    const raw = typeof text === 'string' ? text : ''
    return raw.length > NOTE_REVIEW_THINKING_CHARS ? `…${raw.slice(raw.length - NOTE_REVIEW_THINKING_CHARS + 1)}` : raw
  }
  const compact = {
    phase: process.phase,
    stages: process.stages,
    thinking: { discover: trim(thinking.discover), generate: trim(thinking.generate) },
    tools: process.tools,
    draftCount: process.draftCount,
    total: process.total,
    notes: process.notes,
  }
  const error = value.error !== null && typeof value.error === 'object'
    ? { code: value.error.code, message: value.error.message }
    : null
  return [
    '你在复盘一次已经结束的“替用户生成数学书笔记卡片”后台任务，不是继续生成笔记。',
    '只依据下面的过程记录回答，不要重做任务，不要写文件，也不要调用任何工具。',
    '用户的问题：',
    asked,
    '',
    '请用中文给一段简短、具体的反馈：',
    '1. 按阶段说明时间主要花在哪里、有没有重复或无效步骤；',
    '2. 哪些工具、提示词、信息缺口或相互矛盾的规范让你多想了、多调用了工具、反复校验；引用具体工具名、阶段或 notes 中的事件；',
    '3. 给插件 2–4 条可落地的改进建议，按收益排序；不要建议降低推理强度。',
    '不要复述完整推理。记录里没有依据的内容要直说不知道。',
    '',
    '【过程记录（JSON；thinking 是模型当时自己输出的推理文本）】',
    JSON.stringify({ error, process: compact }),
  ].join('\n')
}

/**
 * Run the user-triggered retrospective on the selected model route.
 * @param {{ process?: unknown, error?: unknown, model?: unknown, question?: unknown, llm: object }} input - task snapshot and llm service.
 * @returns {Promise<string>} the answer text.
 */
export async function reviewNoteTask(input) {
  const value = input !== null && typeof input === 'object' ? input : {}
  const llm = value.llm
  const model = value.model
  if (llm === null || llm === undefined || typeof llm.stream !== 'function') {
    throw Object.assign(new Error('模型服务尚未就绪，不能复盘这次任务'), { code: 'no-llm' })
  }
  if (model === null || typeof model !== 'object'
    || typeof model.provider !== 'string' || model.provider === ''
    || typeof model.model !== 'string' || model.model === '') {
    throw Object.assign(new Error('这次任务没有记录可用的模型，不能复盘'), { code: 'no-model' })
  }
  if (!value.process || typeof value.process !== 'object') {
    throw Object.assign(new Error('这次任务没有过程记录，无法复盘'), { code: 'no-process' })
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), NOTE_REVIEW_TIMEOUT_MS)
  const request = {
    provider: model.provider,
    model: model.model,
    messages: [{ role: 'user', content: [{ type: 'text', text: noteReviewPrompt(value) }] }],
    temperature: 0.2,
    maxTokens: NOTE_REVIEW_MAX_TOKENS,
    sessionId: `session-pdfdesk-review-${randomUUID()}`,
    signal: controller.signal,
  }
  if (typeof model.reasoningEffort === 'string' && model.reasoningEffort !== '') {
    request.reasoningEffort = model.reasoningEffort
  }
  let output = ''
  let failure = ''
  try {
    for await (const chunk of llm.stream(request)) {
      if (chunk === null || typeof chunk !== 'object') continue
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
        output += chunk.text
        continue
      }
      if (chunk.type !== 'finish') continue
      const reason = chunk.reason !== null && typeof chunk.reason === 'object' ? chunk.reason : {}
      if (reason.kind === 'error' || reason.kind === 'aborted') {
        failure = reason.failure !== null && typeof reason.failure === 'object'
          && typeof reason.failure.message === 'string' && reason.failure.message !== ''
          ? reason.failure.message
          : '模型未能完成复盘'
      }
    }
  } catch (error) {
    const aborted = controller.signal.aborted
    const detail = error !== null && error !== undefined && typeof error.message === 'string'
      ? error.message : '模型调用失败'
    throw Object.assign(new Error(aborted ? '复盘超时，请稍后再试' : detail), {
      code: aborted ? 'review-timeout' : 'review-failed',
    })
  } finally {
    clearTimeout(timer)
  }
  if (failure !== '') throw Object.assign(new Error(failure), { code: 'review-failed' })
  const answer = output.trim()
  if (answer === '') throw Object.assign(new Error('模型没有返回复盘内容'), { code: 'empty-review' })
  return answer
}
