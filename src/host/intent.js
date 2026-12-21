/**
 * `/pdfdesk/intent`: one very short judgement — is the user asking for a
 * specific exercise to be solved, a whole-chapter problem overview, or a
 * whole-chapter exam-review long form?
 *
 * A 答疑 message can ask what a concept means, ask for one exercise to be
 * solved, ask what a chapter is broadly about or why it is studied, or ask
 * for a whole-chapter review long form, and the chat flow differs. The client
 * asks this endpoint once before
 * sending, so the Host must be cheap, fast and side-effect free: one model turn
 * with no history, no preset, no tools and no writes — never a local keyword
 * table, because “这题怎么做” and “这个定理怎么用” share almost every word.
 *
 * The short-call shape is copied from `answer-card.js` on purpose: the
 * deployment's model selection travels as `agentOptions`, the session is
 * created preset-free (`isSeeded: false`), a wall-clock deadline (20 s) bounds
 * the turn, and the session is archived and disposed in `finally` on every
 * exit. Nothing else is written: no chapter `sessions.json`, no notebook, no
 * task record and no support log.
 *
 * A failed call is a 502, never a guess. The client fail-opens (it sends the
 * message as usual), while an invented `other` would silently route a real
 * exercise into the concept flow without the caller ever knowing.
 *
 * @module dsh-pdf-workbench/intent
 */
import { randomUUID } from 'node:crypto'

/** The one sentence a request may carry; longer is a client bug, not data. */
export const INTENT_TEXT_MAX_BYTES = 4 * 1024

/**
 * The wall-clock deadline of one classification turn (20 s — shorter than the
 * 45 s answer card: this call sits in front of every send, not behind a click).
 */
export const INTENT_TIMEOUT_MS = 20 * 1000

/**
 * Whether a value is a plain object.
 * @param {unknown} value - the candidate.
 * @returns {value is Record<string, unknown>} true for a plain object.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** The message of a thrown value, or its string form. */
function messageOf(error) {
  if (error !== null && error !== undefined && typeof error === 'object'
    && typeof error.message === 'string' && error.message !== '') return error.message
  return String(error ?? '')
}

/**
 * One refusal the route turns into `fail(status, code, message)`.
 * @param {number} status - HTTP status.
 * @param {string} code - the contract's stable machine code.
 * @param {string} message - human-readable message.
 * @returns {{ ok: false, status: number, code: string, message: string }} the refusal.
 */
function refusal(status, code, message) {
  return { ok: false, status, code, message }
}

/* ------------------------------------------------------------------ prompt -- */

/**
 * The one-turn prompt that asks for the classification.
 *
 * It carries the sentence and the exact allowed answers, nothing else; the
 * endpoint exists to be short. The answer is a single JSON object so a chatty
 * reply still has one parseable object in it.
 * @param {string} text - the already-trimmed sentence.
 * @returns {string} the prompt.
 */
export function intentPrompt(text) {
  const sentence = typeof text === 'string' ? text : ''
  return [
    '判断下面这句话属于哪一类，只输出一行 JSON，不要解释、不要代码块、不要多余文字：',
    '要求解答具体的习题/题目 → {"kind":"exercise"}',
    '笼统地问这一章或这一节大概讲什么、主要问题是什么、为什么值得研究（只要问题概括，不要展开细节）→ {"kind":"overview"}',
    '要求整章或整节的系统复习、备考串讲、讲成长文（如“准备考试，帮我复习整章”“系统讲一遍”“讲详细点”）→ {"kind":"longform"}',
    '只问概括才是 overview；若同时要求详细展开或系统复习，按 longform。',
    '其它 → {"kind":"other"}',
    '只问一个点的“复习一下这个定理”、长文之后的简短追问，都属于 other。',
    '',
    `句子：${sentence}`,
  ].join('\n')
}

/* ------------------------------------------------------------------ parse -- */

/**
 * The index of the `}` closing the object that starts at `start`, or -1.
 *
 * Braces inside JSON strings do not count, and prose before or after the object
 * is ignored, so “好的：{…} 以上” still parses.
 * @param {string} text - the reply.
 * @param {number} start - index of the opening `{`.
 * @returns {number} the closing index, or -1.
 */
function closingBrace(text, start) {
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return index
    }
  }
  return -1
}

/**
 * The kind one model reply claims, or `'other'` when it does not.
 *
 * Fail-open on purpose: a fenced reply, a chatty one, broken JSON, a missing
 * `kind` or an unknown value all read as `'other'` — the concept flow is the
 * safe default, and the client treats an unclassified message as `other` anyway.
 * This function never throws and never returns a third value.
 * @param {unknown} reply - the model's answer.
 * @returns {'exercise' | 'overview' | 'longform' | 'other'} the kind.
 */
export function parseIntentReply(reply) {
  try {
    // A fenced answer is the common case (```json … ```); strip the marker
    // lines before looking for the object. `\x60` is the backtick, spelled out
    // so this regex never reads as a stray template literal to a source scanner.
    const text = String(reply === null || reply === undefined ? '' : reply).replace(/\x60{3}[^\n]*/gu, '')
    const start = text.indexOf('{')
    if (start < 0) return 'other'
    const end = closingBrace(text, start)
    if (end < 0) return 'other'
    const value = JSON.parse(text.slice(start, end + 1))
    if (!isRecord(value)) return 'other'
    return value.kind === 'exercise' || value.kind === 'overview' || value.kind === 'longform' ? value.kind : 'other'
  } catch {
    return 'other'
  }
}

/* ------------------------------------------------------------------ model -- */

/**
 * The provider/model one short turn runs on, reduced to the two fields DSH
 * needs, or null when the deployment has no selection.
 * @param {object} services - the session services.
 * @returns {{ provider: string, model: string } | null} the creation options.
 */
function modelOf(services) {
  let candidate = null
  try {
    candidate = typeof services.agentOptions === 'function' ? services.agentOptions(null) : null
  } catch {
    return null
  }
  if (!isRecord(candidate)) return null
  const provider = typeof candidate.provider === 'string' ? candidate.provider : ''
  const model = typeof candidate.model === 'string' ? candidate.model : ''
  if (provider === '' || model === '') return null
  return { provider, model }
}

/** The text blocks of one assistant settlement's message. */
function messageTextOf(event) {
  const data = isRecord(event.data) ? event.data : {}
  const message = isRecord(data.message) ? data.message : isRecord(event.message) ? event.message : {}
  const content = Array.isArray(message.content)
    ? message.content
    : Array.isArray(event.content) ? event.content : []
  return content
    .filter(block => isRecord(block) && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
}

/** The text carried by one settlement's compact `stream`, when the message has none. */
function streamTextOf(event) {
  const data = isRecord(event.data) ? event.data : {}
  const stream = Array.isArray(data.stream) ? data.stream : Array.isArray(event.stream) ? event.stream : []
  let text = ''
  for (const record of stream) {
    if (!isRecord(record)) continue
    if (record.type === 'text-chunks' && Array.isArray(record.texts)) {
      text += record.texts.filter(part => typeof part === 'string').join('')
      continue
    }
    if (record.type === 'chunk' && isRecord(record.chunk)
      && record.chunk.type === 'text-delta' && typeof record.chunk.text === 'string') {
      text += record.chunk.text
    }
  }
  return text
}

/**
 * The answer of one settled turn: the last non-empty assistant text anywhere in
 * the log. A one-step classification turn has exactly one, so "the last text"
 * is the answer; scanning earlier settlements too keeps a tool-call-only last
 * step from hiding it (the same fallback `answer-card` uses).
 * @param {object[]} events - the session log events.
 * @returns {string} the answer, trimmed.
 */
function replyTextOf(events) {
  let text = ''
  for (const event of Array.isArray(events) ? events : []) {
    if (!isRecord(event) || (event.type !== 'assistant/message' && event.type !== 'assistant/attempt')) continue
    const message = messageTextOf(event)
    const body = message.trim() !== '' ? message : streamTextOf(event)
    if (body.trim() !== '') text = body
  }
  return text.trim()
}

/** Read one session's durable log (empty when unreadable). */
async function readSessionEvents(query, sessionId) {
  const snapshot = await query.readSession(sessionId)
  if (!isRecord(snapshot) || !Array.isArray(snapshot.events)) return []
  return snapshot.events
}

/**
 * Run one promise against a wall-clock deadline.
 * @template T
 * @param {Promise<T>} promise - the work.
 * @param {number} milliseconds - the deadline.
 * @param {() => void} onTimeout - called once when the deadline passes.
 * @param {string} message - the failure message.
 * @returns {Promise<T>} the work's value.
 */
function withTimeout(promise, milliseconds, onTimeout, message) {
  let timer = null
  const deadline = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      try {
        onTimeout()
      } catch {
        // Cancelling is best-effort; the call is still reported as timed out.
      }
      reject(Object.assign(new Error(message), { code: 'timeout' }))
    }, milliseconds)
  })
  return Promise.race([promise, deadline]).finally(() => {
    if (timer !== null) clearTimeout(timer)
  })
}

/**
 * Archive one short session so it never appears as a chat conversation.
 * @param {object | undefined} workspace - `workspaceRegistry`.
 * @param {string} sessionId - the session.
 * @returns {Promise<boolean>} whether the archive landed.
 */
async function archiveSession(workspace, sessionId) {
  if (sessionId === '') return false
  if (workspace === undefined || workspace === null || typeof workspace.archiveSession !== 'function') return false
  try {
    await workspace.archiveSession(sessionId, { stopActivity: true })
    return true
  } catch {
    return false
  }
}

/**
 * Give the agent handle back. Disposing is best-effort cleanup: the caller
 * already has its answer (or its refusal).
 * @param {object | null} handle - whatever `agents.create` returned.
 * @returns {Promise<void>} resolves once disposal was attempted.
 */
async function disposeHandle(handle) {
  if (handle === null || handle === undefined || typeof handle.dispose !== 'function') return
  try {
    await handle.dispose()
  } catch {
    // Already gone.
  }
}

/**
 * Classify one 答疑 message: exercise, long form, or neither.
 *
 * The model call is the same preset-free, history-free, archived-and-disposed
 * turn `generateAnswerCard` runs, with a 20 s deadline and no card contract:
 * the reply only has to contain `{"kind":"exercise"}`, `{"kind":"overview"}`,
 * `{"kind":"longform"}` or `{"kind":"other"}`.
 *
 * Refusals carry the endpoint's contract codes: `400 bad-request` (empty),
 * `413 too-long` (over 4 KB), `503 no-service` (no session services or no model
 * selection, the same test as answer-card) and `502 intent-model-failed`
 * (transport failure, timeout, or no output at all). The route answers them
 * with the repository's `{ ok: false, error: { code, message } }` envelope.
 * @param {unknown} text - the message body's `text` field.
 * @param {{ services?: unknown, cwd?: string, timeoutMs?: number }} [options] - the session services, working directory and deadline.
 * @returns {Promise<{ ok: true, kind: 'exercise' | 'overview' | 'longform' | 'other' } | { ok: false, status: number, code: string, message: string }>} the kind or the refusal.
 */
export async function classifyIntent(text, options = {}) {
  const sentence = typeof text === 'string' ? text.trim() : ''
  if (sentence === '') return refusal(400, 'bad-request', '缺少要判断的文本')
  if (Buffer.byteLength(sentence, 'utf8') > INTENT_TEXT_MAX_BYTES) {
    return refusal(413, 'too-long', '文本超过 4KB，请缩短后再试')
  }

  const input = isRecord(options) ? options : {}
  const services = input.services
  if (!isRecord(services)) return refusal(503, 'no-service', '会话服务尚未就绪，请稍后再试')
  const model = modelOf(services)
  if (model === null) return refusal(503, 'no-service', '没有可用的默认模型，先选一个模型再试')
  const agents = isRecord(services.agents) ? services.agents : null
  if (agents === null || typeof agents.create !== 'function') {
    return refusal(503, 'no-service', '会话服务尚未就绪，请稍后再试')
  }
  const query = isRecord(services.query) ? services.query : null
  if (query === null || typeof query.readSession !== 'function') {
    return refusal(503, 'no-service', '会话服务尚未就绪，请稍后再试')
  }

  const requested = Number(input.timeoutMs)
  const timeoutMs = Number.isFinite(requested) && requested > 0 ? requested : INTENT_TIMEOUT_MS
  const sessionId = `session-${randomUUID()}`
  const prompt = intentPrompt(sentence)
  let handle = null
  try {
    handle = await agents.create({
      sessionId,
      meta: {
        ...(typeof input.cwd === 'string' && input.cwd !== '' ? { cwd: input.cwd } : {}),
        isSeeded: false,
      },
      agentOptions: model,
    })
    const agent = handle !== null && handle !== undefined && handle.agent !== undefined ? handle.agent : handle
    if (agent === null || agent === undefined
      || typeof agent.followup !== 'function' || typeof agent.whenIdle !== 'function') {
      return refusal(502, 'intent-model-failed', '短判断会话缺少 followup/whenIdle')
    }
    agent.followup(prompt)
    await withTimeout(
      agent.whenIdle(),
      timeoutMs,
      () => {
        if (typeof agent.cancel === 'function') agent.cancel({ kind: 'user' })
      },
      `意图判断超时（${Math.round(timeoutMs / 1000)} 秒），请重试`,
    )
    const events = await readSessionEvents(query, sessionId)
    const output = replyTextOf(events)
    if (output === '') return refusal(502, 'intent-model-failed', '模型没有输出分类结果')
    return { ok: true, kind: parseIntentReply(output) }
  } catch (error) {
    return refusal(502, 'intent-model-failed', messageOf(error))
  } finally {
    await archiveSession(services.workspace, sessionId)
    await disposeHandle(handle)
  }
}
