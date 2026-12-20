/**
 * Silent exercise-scaffold tasks (2026-12-16).
 *
 * A 同逻辑 / 按逻辑 / 自动 press used to inject a prompt into the visible chat
 * session. It now starts a fresh, hidden exercise session in the background:
 * no chat pane opens and the visible exercise conversation receives no turn.
 * The service streams the model's reasoning into a public process record,
 * parses the `pdfdesk-card` scaffold fence, and lets the caller write the page.
 * A finished task can answer follow-up feedback questions in the same hidden
 * session until the runtime is restarted (tasks are memory-only).
 * @module dsh-pdf-workbench/host/exercise-scaffold-task
 */

const THINKING_MAX = 120000
const REPLY_MAX = 40000
const FEEDBACK_MAX = 8000
const TURN_START_POLL_MS = 120
const DEFAULT_TIMEOUT_MS = 180000
const DEFAULT_FEEDBACK_TIMEOUT_MS = 90000

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value : ''
}

function clipped(text, max) {
  const value = String(text ?? '')
  return value.length > max ? `…${value.slice(value.length - max + 1)}` : value
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function withTimeout(promise, ms, label) {
  let timer = null
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label)), ms)
    if (timer !== null && typeof timer.unref === 'function') timer.unref()
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== null) clearTimeout(timer)
  })
}

function contentText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  let out = ''
  for (const block of content) {
    if (isRecord(block) && block.type === 'text' && typeof block.text === 'string') out += block.text
  }
  return out
}

function assistantTextOf(events) {
  let found = ''
  for (const event of Array.isArray(events) ? events : []) {
    if (!isRecord(event) || event.type !== 'assistant/message') continue
    const data = isRecord(event.data) ? event.data : {}
    const message = isRecord(data.message) ? data.message : {}
    const text = contentText(message.content) || contentText(data.content)
    if (text.trim() !== '') found = text
  }
  return found.trim()
}

function countTurnStarts(events) {
  return Array.isArray(events) ? events.filter(event => isRecord(event) && event.type === 'turn/start').length : 0
}

/**
 * Parse the one scaffold card a silent answer owes. Unlike the old client
 * `extractCard`, this envelope is `{ address, scaffold }`: there is no
 * `blocks` array, because the answer is not a notebook card. Requiring blocks
 * there was why every real scaffold answer was dropped silently.
 * @param {string} text - the model's final answer.
 * @param {string} address - the problem address the request named.
 * @returns {{ mode: 'same' | 'steps', steps: Array<{ title: string, statement: string, proof: string }> } | null} the scaffold, or null.
 */
export function scaffoldFromAnswer(text, address) {
  const source = String(text ?? '').replace(/\r\n?/gu, '\n')
  const match = /^[ \t]*```+[ \t]*pdfdesk-card[ \t]*\n([\s\S]*?)\n[ \t]*```+[ \t]*$/mu.exec(source)
  if (match === null) return null
  let card = null
  try {
    card = JSON.parse(match[1])
  } catch {
    return null
  }
  if (!isRecord(card)) return null
  // The Host already knows which page asked. A model may omit the address
  // (2026-12-16 real c18 reply did); accept that, but never accept a card that
  // explicitly names another problem.
  const cardAddress = textOf(card.address).trim()
  if (cardAddress !== '' && cardAddress !== address) return null
  const scaffold = card.scaffold
  if (!isRecord(scaffold) || !Array.isArray(scaffold.steps)) return null
  let mode = textOf(scaffold.mode).trim()
  if (mode === 'auto') {
    const declared = /拆法\s*[:：]\s*自动\s*[（(]\s*本次用\s*(同逻辑|按逻辑)\s*[）)]/u.exec(source)
    if (declared === null) return null
    mode = declared[1] === '同逻辑' ? 'same' : 'steps'
  }
  if (mode !== 'same' && mode !== 'steps') return null
  if (scaffold.steps.length === 0 || scaffold.steps.length > 6) return null
  const steps = []
  for (const item of scaffold.steps) {
    if (!isRecord(item)) return null
    const statement = textOf(item.statement).trim()
    if (statement === '') return null
    if (item.title !== undefined && typeof item.title !== 'string') return null
    if (item.proof !== undefined && typeof item.proof !== 'string') return null
    steps.push({ title: textOf(item.title), statement, proof: textOf(item.proof) })
  }
  return { mode, steps }
}

/**
 * @param {{
 *   sessionServices: () => object | null,
 *   writeScaffold: (target: object, scaffold: { mode: string, steps: object[] }) => Promise<void>,
 *   timeoutMs?: number,
 *   feedbackTimeoutMs?: number,
 *   dataDir?: string,
 * }} options - runtime services, the Host's one write, and budgets.
 * @returns {{ start: Function, status: Function, feedback: Function }} the in-memory task service.
 */
export function createExerciseScaffoldService(options) {
  const getServices = typeof options.sessionServices === 'function' ? options.sessionServices : () => null
  const writeScaffold = typeof options.writeScaffold === 'function' ? options.writeScaffold : null
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : DEFAULT_TIMEOUT_MS
  const feedbackTimeoutMs = Number.isFinite(options.feedbackTimeoutMs) && options.feedbackTimeoutMs > 0
    ? options.feedbackTimeoutMs : DEFAULT_FEEDBACK_TIMEOUT_MS
  const tasks = new Map()

  function publicTask(task) {
    return {
      ok: true,
      taskId: task.taskId,
      book: task.book,
      code: task.code,
      createdAt: task.createdAt,
      state: task.state,
      phase: task.phase,
      thinking: task.thinking,
      reply: task.reply,
      error: task.error,
      mode: task.mode,
      address: task.address,
      name: task.name,
      section: task.section,
      ...(task.homework === true ? { homework: true } : {}),
      feedbackState: task.feedbackState,
      feedbackQuestion: task.feedbackQuestion,
      feedbackThinking: task.feedbackThinking,
      feedbackText: task.feedbackText,
      feedbackError: task.feedbackError,
    }
  }

  function status(taskId) {
    const task = tasks.get(String(taskId ?? ''))
    return task === undefined ? null : publicTask(task)
  }

  /**
   * The newest task of one chapter, for a reader that closed its panel or
   * remounted while the Host kept working. It never exposes the prompt.
   * @param {string} book - canonical book id.
   * @param {string} code - chapter code.
   * @returns {object | null} the public task, or null.
   */
  function latestFor(book, code) {
    let latest = null
    for (const task of tasks.values()) {
      if (task.book !== book || task.code !== code) continue
      if (latest === null || task.createdAt > latest.createdAt) latest = task
    }
    return latest === null ? null : publicTask(latest)
  }

  function remember(task) {
    tasks.set(task.taskId, task)
    if (tasks.size > 24) {
      const oldest = [...tasks.keys()][0]
      const gone = tasks.get(oldest)
      tasks.delete(oldest)
      if (gone !== undefined && typeof gone.dispose === 'function') {
        try { Promise.resolve(gone.dispose()).catch(() => {}) } catch { /* best effort */ }
      }
      if (gone !== undefined && typeof gone.unsubscribe === 'function') {
        try { gone.unsubscribe() } catch { /* best effort */ }
      }
    }
  }

  async function readEvents(task, services) {
    try {
      const snapshot = await services.query.readSession(task.sessionId)
      return isRecord(snapshot) && Array.isArray(snapshot.events) ? snapshot.events : []
    } catch {
      return []
    }
  }

  async function waitForTurnStart(task, services, previousStarts, deadlineAt) {
    for (;;) {
      if (Date.now() >= deadlineAt) throw new Error('模型回合启动超时')
      const events = await readEvents(task, services)
      if (countTurnStarts(events) > previousStarts) return
      await wait(TURN_START_POLL_MS)
    }
  }

  async function runTurn(task, services, text, feedback) {
    const previousStarts = countTurnStarts(await readEvents(task, services))
    if (feedback) {
      task.feedbackThinking = ''
      task.feedbackText = ''
      task.feedbackError = ''
      task.feedbackState = 'running'
    } else {
      task.thinking = ''
      task.reply = ''
    }
    task.phase = feedback ? 'feedback' : 'generate'
    task.agent.followup({
      role: 'user',
      id: `pdfdesk-scaffold-${task.taskId}-${feedback ? 'feedback' : 'ask'}-${Date.now()}`,
      content: [{ type: 'text', text }],
      source: { kind: 'user' },
    })
    const deadlineAt = Date.now() + (feedback ? feedbackTimeoutMs : timeoutMs)
    await waitForTurnStart(task, services, previousStarts, deadlineAt)
    await withTimeout(Promise.resolve(task.agent.whenIdle()), Math.max(1000, deadlineAt - Date.now()),
      feedback ? '模型反馈超时' : '模型生成超时')
    const events = await readEvents(task, services)
    return assistantTextOf(events)
  }

  async function runGenerate(task) {
    const services = getServices()
    if (services === null || services.agents === undefined || services.agents === null
      || typeof services.agents.create !== 'function') {
      throw new Error('宿主没有会话服务')
    }
    const sessionId = `session-pdfdesk-scaffold-${task.taskId}`
    task.sessionId = sessionId
    const handle = await services.agents.create({
      sessionId,
      meta: { ...(typeof options.dataDir === 'string' && options.dataDir !== '' ? { cwd: options.dataDir } : {}), isSeeded: false },
      ...(services.agentOptions === undefined ? {} : { agentOptions: services.agentOptions(null) }),
    })
    task.handle = handle
    task.agent = handle !== null && handle !== undefined && handle.agent !== undefined ? handle.agent : handle
    task.dispose = typeof handle?.dispose === 'function' ? () => handle.dispose() : null
    if (!isRecord(task.agent) || typeof task.agent.followup !== 'function' || typeof task.agent.whenIdle !== 'function') {
      throw new Error('任务会话缺少 followup/whenIdle')
    }
    // Do NOT archive here: DSH marks an archived session as blocked and ends
    // its next turn with `turn/end { reason: { kind: 'blocked' } }` before any
    // model call. That early archive made every silent task return an empty
    // answer (2026-12-16 21:44–21:47 sessions). The fresh task session lives
    // only for this in-memory task and is not added to the user's workspace.
    let unsubscribe = null
    if (typeof services.watchAssistantStream === 'function') {
      try {
        unsubscribe = services.watchAssistantStream(sessionId, frame => {
          if (!isRecord(frame)) return
          const chunk = isRecord(frame.chunk) ? frame.chunk : null
          if (chunk === null) return
          if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') {
            if (task.phase === 'feedback') task.feedbackThinking = clipped(task.feedbackThinking + chunk.text, THINKING_MAX)
            else task.thinking = clipped(task.thinking + chunk.text, THINKING_MAX)
          } else if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
            if (!task.phase || task.phase !== 'feedback') task.reply = clipped(task.reply + chunk.text, REPLY_MAX)
          }
        })
      } catch { /* the durable log still supplies the final text */ }
    }
    task.unsubscribe = typeof unsubscribe === 'function' ? unsubscribe : null
    task.state = 'running'
    const reply = await runTurn(task, services, task.prompt, false)
    task.reply = reply
    const scaffold = scaffoldFromAnswer(reply, task.address)
    if (scaffold === null) throw new Error('模型回答里没有可用的 pdfdesk-card 拆解卡')
    if (writeScaffold === null) throw new Error('Host 没有配置拆解写入')
    await writeScaffold(task.target, scaffold)
    task.mode = scaffold.mode
    task.state = 'done'
    task.phase = 'done'
  }

  function start(input) {
    const taskId = `exscaffold-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    const task = {
      taskId,
      book: textOf(input.book),
      code: textOf(input.code),
      createdAt: Date.now(),
      state: 'starting',
      phase: 'prepare',
      thinking: '',
      reply: '',
      error: '',
      mode: textOf(input.mode),
      address: textOf(input.address),
      name: textOf(input.name),
      section: textOf(input.section),
      homework: input.homework === true,
      prompt: textOf(input.prompt),
      target: input.target,
      feedbackState: 'idle',
      feedbackQuestion: '',
      feedbackThinking: '',
      feedbackText: '',
      feedbackError: '',
      agent: null,
      handle: null,
      dispose: null,
      unsubscribe: null,
    }
    remember(task)
    task.promise = Promise.resolve().then(() => runGenerate(task)).catch(error => {
      task.state = 'failed'
      task.phase = 'failed'
      task.error = error !== null && error !== undefined && typeof error.message === 'string' ? error.message : String(error)
    })
    return { ok: true, taskId }
  }

  function feedback(input) {
    const task = tasks.get(String(input.taskId ?? ''))
    if (task === undefined) return Promise.resolve({ ok: false, error: { code: 'unknown-task', message: '这个拆解任务已不在（可能重启过 DSH）' } })
    if (task.state !== 'done' || task.agent === null) {
      return Promise.resolve({ ok: false, error: { code: 'not-ready', message: '拆解还没完成，或任务已经结束' } })
    }
    const question = textOf(input.question).trim()
    if (question === '' || question.length > 2000) {
      return Promise.resolve({ ok: false, error: { code: 'bad-question', message: '请输入 1–2000 字的反馈问题' } })
    }
    if (task.feedbackState === 'running') {
      return Promise.resolve({ ok: false, error: { code: 'busy', message: '上一条反馈还在等模型回答' } })
    }
    task.feedbackQuestion = question
    task.feedbackState = 'running'
    task.feedbackError = ''
    task.feedbackText = ''
    const services = getServices()
    if (services === null) {
      task.feedbackState = 'error'
      task.feedbackError = '宿主没有会话服务'
      return Promise.resolve({ ok: false, error: { code: 'no-services', message: task.feedbackError } })
    }
    void runTurn(task, services, `关于你刚才给这道题做的「${task.mode === 'same' ? '同逻辑' : '按逻辑'}」拆解，请回答读者的反馈：\n${question}`, true)
      .then(reply => {
        task.feedbackText = reply === '' ? '' : clipped(reply, FEEDBACK_MAX)
        task.feedbackState = task.feedbackText === '' ? 'error' : 'done'
        task.feedbackError = task.feedbackText === '' ? '模型没有返回反馈' : ''
      })
      .catch(error => {
        task.feedbackState = 'error'
        task.feedbackError = error !== null && error !== undefined && typeof error.message === 'string' ? error.message : String(error)
      })
    return Promise.resolve({ ok: true })
  }

  return { start, status, latestFor, feedback }
}
