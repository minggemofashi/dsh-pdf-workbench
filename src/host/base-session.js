/**
 * Orchestration for the chapter's shared-prefix sessions: prepare one hidden
 * base session that reads the chapter text once, then fork one independent
 * branch per conversation mode.
 *
 * A branch is created the way DSH requires: read the base session's raw log up
 * to the recorded turn boundary and hand that prefix to `ctx.agents.create`
 * with `meta.isSeeded` — only agent-loop-published sessions persist and get a
 * driver. The services are injected so the policy is unit-tested.
 * @module dsh-pdf-workbench/base-session
 */

import { chapterTextPath } from './chapter-text.js'
import {
  SESSION_MODES,
  branchSessionId,
  chapterSessionsStale,
  readChapterSessions,
  staleChapterSessions,
  withBaseSession,
  withBranchSession,
  writeChapterSessions,
} from './chapter-sessions.js'

/** What the base session is told to do; it must not answer anything yet. */
export const BASE_READY_PROMPT = '通读本章全文，只回复 READY，不要回答问题，不要输出摘要。'

/**
 * The `turn/end` reason of one log event. The event carries its payload under
 * `data` (SessionEvent), but older fixtures and projections flatten it, so both
 * shapes are read.
 * @param {object} event - a raw log event.
 * @returns {string} the reason kind, or '' when the event has none.
 */
export function turnEndKind(event) {
  if (event === null || typeof event !== 'object') return ''
  const data = event.data !== null && typeof event.data === 'object' ? event.data : null
  const reason = data !== null && data.reason !== undefined ? data.reason : event.reason
  return reason !== null && typeof reason === 'object' && typeof reason.kind === 'string' ? reason.kind : ''
}

/**
 * The error message of a failed `turn/end`, when it has one.
 * @param {object} event - a raw log event.
 * @returns {string} the message, or a generic fallback.
 */
export function turnEndMessage(event) {
  const data = event !== null && typeof event === 'object' && event.data !== null && typeof event.data === 'object' ? event.data : null
  const reason = data !== null && data.reason !== undefined ? data.reason : (event !== null && typeof event === 'object' ? event.reason : undefined)
  const error = reason !== null && typeof reason === 'object' ? reason.error : undefined
  return error !== null && typeof error === 'object' && typeof error.message === 'string' && error.message !== ''
    ? error.message
    : '基础会话通读失败'
}

/**
 * The seq a branch may fork at: the end boundary of the last completed turn.
 * The running version returns `{ openTurnStartSeq, lastStepStartSeq,
 * lastStepBoundary: { kind: 'end', seq }, lastTurn }`; an open turn has no end
 * boundary and must not be forked mid-turn.
 * @param {object} boundary - the value of `ctx.agents.turnBoundaryOf(session)`.
 * @returns {number} the inclusive event seq, or 0 when the turn is still open.
 */
export function boundarySeq(boundary) {
  if (boundary === null || typeof boundary !== 'object') return 0
  if (boundary.openTurnStartSeq !== null && boundary.openTurnStartSeq !== undefined) return 0
  const last = boundary.lastStepBoundary
  if (last === null || last === undefined || last.kind !== 'end') return 0
  return Number.isFinite(last.seq) && last.seq > 0 ? last.seq : 0
}

/**
 * The prompt for the hidden base session: read the extracted file, nothing else.
 * The path is the whole point of this turn — a prompt without it reads as
 * "请" and the model answers READY without opening the chapter, which is how
 * every branch used to inherit an empty prefix.
 * @param {{ textPath: string, bookTitle?: string, chapterTitle?: string }} input - the chapter and its text file.
 * @returns {string} the prompt.
 */
export function baseReadPrompt(input) {
  const title = [input.bookTitle, input.chapterTitle].filter(part => typeof part === 'string' && part !== '').join(' · ')
  const path = typeof input.textPath === 'string' ? input.textPath : ''
  const what = title === '' ? '这一章' : `《${title}》`
  return `请先读${what}的章节全文文件：${path}。\n${BASE_READY_PROMPT}`
}

/**
 * The Agent composition every chapter session runs under.
 *
 * DSH composes an agent preset only when the Agent's creator mounts one:
 * `ctx.agents.create` without `meta.agentPreset` and a `setup` that calls
 * `agentPresets.mount` produces a preset-free Agent whose tool catalog holds
 * only the globally registered tools — no `read`, no shell, no editor. The
 * hidden base session created that way could not open its own chapter file and
 * answered with a refusal, and every branch forked from it inherited the same
 * blindness (only `load_workspace_dependencies` and `music_control` were
 * callable). Compositions without a preset registry (SDK / headless) keep the
 * old behaviour: nothing to mount, nothing recorded.
 * @param {object | undefined} presets - `ctx.get('agentPresets')`.
 * @returns {Promise<{ agentPreset: string, setup: (agentCtx: object) => Promise<void> } | null>} the composition, or null.
 */
export async function chapterComposition(presets) {
  if (presets === undefined || presets === null
    || typeof presets.resolve !== 'function' || typeof presets.mount !== 'function') return null
  const preset = await presets.resolve()
  const agentPreset = preset !== null && typeof preset === 'object' ? preset.id : ''
  if (typeof agentPreset !== 'string' || agentPreset === '') return null
  return {
    agentPreset,
    setup: async agentCtx => { await presets.mount(agentCtx, agentPreset) },
  }
}

/**
 * Put a branch session into the Workspace that owns its directory. The sidebar
 * groups Sessions by Workspace membership, so a session created straight
 * through the Agent service — without the workspace attach the session
 * controller does — is listed under 未分组 even though its cwd is the library.
 * @param {object | undefined} registry - `ctx.get('workspaceRegistry')`.
 * @param {string} directory - the session's directory.
 * @param {string} sessionId - the branch session.
 * @returns {Promise<boolean>} whether a Workspace took it.
 */
export async function attachToWorkspace(registry, directory, sessionId) {
  if (registry === undefined || registry === null || typeof registry.resolveByPath !== 'function') return false
  const workspace = await registry.resolveByPath(directory)
  if (workspace === undefined || workspace === null || typeof workspace.attachSession !== 'function') return false
  await workspace.attachSession(sessionId)
  return true
}

/**
 * Prepare (or reuse) the hidden base session of one chapter.
 * @param {{
 *   agents: object, workspace?: object, sessionQuery?: object, presets?: object,
 *   libraryDir: string, book: string, code: string,
 *   cwd: string, pdf: { size: number, mtimeMs: number }, textPath: string,
 *   createMessage: (text: string) => object, newId: () => string,
 *   archive?: (id: string) => Promise<void>, bookTitle?: string, chapterTitle?: string,
 *   agentOptions: { provider: string, model: string },
 * }} options - the services, the chapter identity and the model the base runs on.
 *   Rejects with `no-model` when no selection is given and with `base-failed` /
 *   `no-boundary` when the read turn did not complete, so a broken base is never recorded.
 * @returns {Promise<{ manifest: object, created: boolean, sessionId: string }>} the map and the base id.
 */
export async function ensureBaseSession(options) {
  const { agents, libraryDir, book, code, pdf } = options
  const existing = await readChapterSessions(libraryDir, book, code)
  if (existing !== null && !chapterSessionsStale(existing, pdf)) {
    return { manifest: existing, created: false, sessionId: existing.base.id }
  }
  if (existing !== null) await staleChapterSessions(libraryDir, book, code)
  const agentOptions = options.agentOptions
  if (agentOptions === null || typeof agentOptions !== 'object'
    || typeof agentOptions.provider !== 'string' || agentOptions.provider === ''
    || typeof agentOptions.model !== 'string' || agentOptions.model === '') {
    // Without a model the agent would answer with an error turn, and the fork
    // would inherit that error instead of the chapter. Refuse before creating.
    throw Object.assign(new Error('基础会话缺少默认模型（provider/model）'), { code: 'no-model' })
  }
  const composition = await chapterComposition(options.presets)
  const id = options.newId()
  const handle = await agents.create({
    sessionId: id,
    meta: {
      cwd: options.cwd,
      ...(composition === null ? {} : { agentPreset: composition.agentPreset }),
    },
    agentOptions,
    ...(composition === null ? {} : { setup: composition.setup }),
  })
  const agent = handle !== null && handle !== undefined && handle.agent !== undefined ? handle.agent : handle
  const archive = typeof options.archive === 'function'
    ? options.archive
    : options.workspace !== undefined && typeof options.workspace.archiveSession === 'function'
      ? (sessionId) => options.workspace.archiveSession(sessionId, { stopActivity: true })
      : null
  // Disposing keeps the persisted log readable for forks; the base is never
  // handed to the UI, so a failure has to clean up the same way.
  const dispose = async () => {
    if (handle === null || handle === undefined || typeof handle.dispose !== 'function') return
    try {
      await handle.dispose()
    } catch {
      // Already gone.
    }
  }
  const prompt = baseReadPrompt({ textPath: options.textPath ?? chapterTextPath(libraryDir, book, code), bookTitle: options.bookTitle, chapterTitle: options.chapterTitle })
  agent.followup(options.createMessage(prompt))
  await agent.whenIdle()
  const boundary = agents.turnBoundaryOf(agent.session ?? agent)
  let atSeq = options.atSeqOf(boundary)
  let failure = ''
  // `lastStepBoundary` can end a step rather than the turn; a branch may only
  // fork at a closed turn, so prefer the log's last `turn/end` when readable.
  // That same event says whether the read happened: a turn that did not complete
  // must not become a recorded base.
  if (options.sessionQuery !== undefined && typeof options.sessionQuery.readSession === 'function') {
    try {
      const snapshot = await options.sessionQuery.readSession(id)
      const events = Array.isArray(snapshot.events) ? snapshot.events : []
      const ends = events.filter(event => event.type === 'turn/end' && Number.isFinite(event.seq))
      if (ends.length > 0) {
        const last = ends.reduce((left, right) => (Number(right.seq) > Number(left.seq) ? right : left))
        atSeq = Number(last.seq)
        const kind = turnEndKind(last)
        if (kind !== '' && kind !== 'completed') {
          failure = kind === 'error' ? turnEndMessage(last) : `基础会话没有完成（${kind}）`
        }
        // A completed turn that never produced a tool result never opened the
        // chapter: the branch would fork a READY-only prefix with no text.
        const opened = events.some(event => event.type === 'tool/result'
          && (event.data === null || event.data === undefined || event.data.error === undefined))
        if (failure === '' && !opened) failure = '基础会话没有读取章节文件'
      }
    } catch {
      // Keep the boundary value; the branch step will reject an open turn.
    }
  }
  if (failure !== '') {
    if (archive !== null) await archive(id)
    await dispose()
    throw Object.assign(new Error(failure), { code: 'base-failed' })
  }
  if (!Number.isFinite(atSeq) || atSeq < 1) {
    await dispose()
    throw Object.assign(new Error('基础会话没有可用的轮次边界'), { code: 'no-boundary' })
  }
  const manifest = withBaseSession(null, { id, atSeq }, pdf)
  await writeChapterSessions(libraryDir, book, code, manifest)
  if (archive !== null) await archive(id)
  await dispose()
  return { manifest, created: true, sessionId: id }
}

/**
 * The session one mode should talk in: its existing branch, or a fresh seeded
 * fork of the base at the recorded boundary.
 * @param {{ agents: object, sessionQuery: object, workspace?: object, presets?: object,
 *   libraryDir: string, book: string, code: string,
 *   cwd: string, manifest: object, mode: string, newId: () => string }} options - the services and the chapter map.
 * @returns {Promise<{ manifest: object, sessionId: string, created: boolean }>} the selected branch.
 */
export async function ensureBranchSession(options) {
  const { agents, sessionQuery, libraryDir, book, code, manifest, mode } = options
  if (!SESSION_MODES.includes(mode)) throw Object.assign(new Error(`未知模式：${mode}`), { code: 'bad-mode' })
  if (manifest === null || typeof manifest !== 'object' || typeof manifest.base !== 'object' || manifest.base === null) {
    throw Object.assign(new Error('本章还没有基础会话'), { code: 'no-base' })
  }
  const existing = branchSessionId(manifest, mode)
  if (existing !== '') return { manifest, sessionId: existing, created: false }
  const snapshot = await sessionQuery.readSession(manifest.base.id)
  // Fork through the base's last completed turn, never a step boundary.
  const events = Array.isArray(snapshot.events) ? snapshot.events : []
  const ends = events.filter(event => event.type === 'turn/end' && Number.isFinite(event.seq))
  const boundary = ends.length === 0 ? manifest.base.atSeq : Math.max(...ends.map(event => Number(event.seq)))
  const prefix = events.filter(event => Number(event.seq) <= boundary)
  if (prefix.length === 0) throw Object.assign(new Error('基础会话日志为空'), { code: 'no-seed' })
  const composition = await chapterComposition(options.presets)
  const sessionId = options.newId()
  await agents.create({
    sessionId,
    seed: prefix,
    inheritedEventCount: prefix.length,
    meta: {
      cwd: options.cwd,
      isSeeded: true,
      ...(composition === null ? {} : { agentPreset: composition.agentPreset }),
    },
    ...(composition === null ? {} : { setup: composition.setup }),
  })
  await attachToWorkspace(options.workspace, options.cwd, sessionId)
  const next = withBranchSession(manifest, mode, sessionId)
  await writeChapterSessions(libraryDir, book, code, next)
  return { manifest: next, sessionId, created: true }
}

/**
 * The modes a branch can be asked for.
 * @returns {string[]} the mode names.
 */
export function branchModes() {
  return [...SESSION_MODES]
}
