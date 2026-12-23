/**
 * Host half of dsh-pdf-workbench.
 *
 * Owns the catalog (index file or file-name derivation), the persisted
 * workbench position, the pending-intent registry for created-but-unused
 * sessions, and the Workspace registered for the library directory — sessions
 * created from the workbench must live in that Workspace so the right-side
 * document preview can authorize their files.
 *
 * A workbench session is named only when its first turn starts: until then it
 * is an ordinary untitled blank that no other surface can mistake for a
 * classified session. The browser half never renames on creation for that
 * reason.
 *
 * @module dsh-pdf-workbench
 */
import { basename, dirname, join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createSplitRoleSection } from './src/host/split-role.js'
import { PLUGIN_VERSION, resolveConfig } from './src/host/config.js'
import { readState } from './src/host/stores/state.js'
import { resolveArticleTypeset, resolveTypeset } from './src/host/engine.js'
import { readTypesetPreferenceSync } from './src/host/typeset-preference.js'
import { collectTranscript, saveDigest, summarize } from './src/host/digest.js'
import { LibrariesStore } from './src/host/libraries.js'
import { LinksStore } from './src/host/stores/links.js'
import { PendingStore } from './src/host/stores/pending.js'
import { GeneralStore } from './src/host/stores/general.js'
import { GeneralDocumentsStore } from './src/host/stores/general-documents.js'
import { GeneralAttachmentSettingsStore } from './src/host/stores/general-attachment-settings.js'
import { PressureStore } from './src/host/pressure.js'
import { ShelfGroups } from './src/host/stores/shelves.js'
import { PREFIX, createHandler, runTool, toolOutput } from './src/host/routes.js'
import { createChapterLocator, createPageTool } from './src/host/page-tool.js'
import { createTextTools } from './src/host/text-tool.js'
import { createArticleTool } from './src/host/article-tool.js'
import { createConceptTool } from './src/host/concept-tool.js'
import { createGeneralAttachmentTool } from './src/host/general-attachment-tool.js'
import { createGeneralLibraryTool } from './src/host/general-library-tool.js'
import { createPdfdeskSplitTool } from './src/host/split-tool.js'
import { createExerciseBatchTool } from './src/host/exercise-batch-tool.js'
import { createExerciseQuizService } from './src/host/exercise-quiz-service.js'
import { createChapterExerciseService } from './src/host/chapter-exercise-service.js'
import { AgentGrantRegistry, createAgentToolVisibility } from './src/host/agent-tool-visibility.js'
import { generalModelCapabilities as probeGeneralModelCapabilities } from './src/host/general-model-capabilities.js'
import { createNoteCardTool } from './src/host/note-card-tool.js'
import { noteTaskAcceptsCards, submitNoteCards } from './src/host/note-task.js'
import { TOOLS } from './src/host/tools.js'
import { renderMarkdown } from './src/host/render.js'
import { installToolkit } from './src/host/toolkit.js'
import { purgeArchivedBlanks } from './src/host/purge.js'
import { workspaceDirectory } from './src/host/workspace-directory.js'
import { sessionUsageFromProjections, sessionUsageOf } from './src/host/session-usage.js'
import { migrateTranslationCache } from './src/host/translation-cache.js'
import { createAddonService } from './src/host/addons.js'
import { createExtensionRegistry } from './src/host/extensions.js'
import { createOcrService, ocrSliceArgs, OCR_API_URL } from './src/host/ocr.js'
import { createOcrVault } from './src/host/ocr-vault.js'
import { createBookOcrService } from './src/host/book-ocr.js'
import { loadCatalog } from './src/host/index-source.js'
import { resolveChapter } from './src/host/artifacts.js'
import { readNotebook } from './src/host/stores/notebook.js'
import { readSource } from './src/host/stores/source.js'

/** Cordis plugin name. */
export const name = 'pdfdesk'

/**
 * One error's message, whatever shape the throw took.
 * @param {unknown} error - the thrown value.
 * @returns {string} a readable message.
 */
function messageOf(error) {
  const detail = /** @type {{ message?: unknown }} */ (error)
  if (detail !== null && detail !== undefined && typeof detail.message === 'string') return detail.message
  return String(error)
}

/** The browser carrier and the trust fence guarding its routes. */
export const inject = ['webServer', 'connection', 'tools']

/**
 * DSH's event map is augmented by the host bundle, which the offline check does
 * not load; cast those names at the Cordis boundary instead of widening `on`.
 * @typedef {Parameters<import('@deepseek-ai/cordis').Context['on']>[0]} DshEventName
 */

/**
 * Mount the `/pdfdesk/*` routes and name pending sessions on their first turn.
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context.
 * @param {unknown} [rawConfig] - the Loader row's `config`.
 * @returns {void | Promise<void>}
 */
export async function apply(ctx, rawConfig) {
  const startedAt = Date.now()
  const config = resolveConfig(rawConfig)
  const connection = ctx.get('connection')
  const pending = new PendingStore(config.pendingPath)
  const general = new GeneralStore(config.generalPath)
  const generalDocuments = new GeneralDocumentsStore(config.generalDocumentsPath)
  const generalAttachmentSettings = new GeneralAttachmentSettingsStore(config.generalAttachmentSettingsPath, config.generalAttachmentsDir)
  const links = new LinksStore(config.linksPath)
  const pressure = new PressureStore(config.pressurePath)
  const shelves = new ShelfGroups(config.shelvesPath)
  const libraries = new LibrariesStore(config.librariesPath, {
    libraryDir: config.libraryDir,
    fragmentDir: config.fragmentDir,
    artifactDir: config.artifactDir,
    coverDir: config.coverDir,
    indexPath: config.indexPath,
    name: basename(config.libraryDir),
  })
  // The AI batch bridge and the browser routes share the same per-chapter
  // exercise index/page services, so their writes cannot interleave.
  const exerciseQuiz = createExerciseQuizService()
  const chapterExerciseService = createChapterExerciseService()
  // Companion bundles register generic buttons for the note page through the
  // pdfdesk service. The registry is shared with the route handler below.
  const extensions = createExtensionRegistry()

  // Read-only view of where the user is reading, for companion plugins such as
  // dsh-study-clock. The browser is the authority: it already persists the
  // reading position through `PUT /pdfdesk/state`, and this cache mirrors the
  // last stored reader. The browser also reports the page on every turn and as
  // a one-minute heartbeat, so this TTL only catches a reader that stopped
  // reporting entirely (a closed side preview, a dead window) — it is not the
  // "ten quiet minutes mean you left" rule it used to be.
  const READING_TTL_MS = 120_000
  /**
   * One reading report mirrored for companion plugins.
   * @typedef {object} ReadingMirror
   * @property {{ id: string, title: string } | null} book - the open book, or null.
   * @property {{ code: string, title: string } | null} chapter - the open chapter, or null.
   * @property {number} page - 1-based page.
   * @property {number} at - when the report was mirrored, epoch ms.
   */
  /** @type {{ value: ReadingMirror | null, at: number }} */
  const readingState = { value: null, at: 0 }
  /**
   * Mirror one stored state into the companion view.
   * @param {unknown} state - the sanitized `state.json` value.
   */
  function mirrorReading(state) {
    const stored = state !== null && typeof state === 'object' ? /** @type {Record<string, unknown>} */ (state) : null
    const reader = stored === null ? null : stored.reader
    const fields = reader !== null && typeof reader === 'object' ? /** @type {Record<string, unknown>} */ (reader) : null
    if (fields === null || typeof fields.bookId !== 'string' || fields.bookId === '') {
      readingState.value = null
      readingState.at = 0
      return
    }
    readingState.value = {
      book: { id: fields.bookId, title: fields.bookId },
      chapter: { code: String(fields.code ?? ''), title: String(fields.name ?? fields.code ?? '') },
      page: Number(fields.page) || 1,
      at: Date.now(),
    }
    readingState.at = Date.now()
  }
  /**
   * Mirror one reader page report. The browser posts this on every page turn
   * and once a minute while a chapter stays open; refreshing the timestamp here
   * is what keeps an attentive reader who sits on one page from looking idle.
   * Titles are kept from the last stored state when they name the same book or
   * chapter, because a page report carries ids only.
   * @param {unknown} book - book id.
   * @param {unknown} code - chapter code.
   * @param {unknown} page - 1-based page.
   * @returns {void}
   */
  function noteReading(book, code, page) {
    if (typeof book !== 'string' || book === '' || typeof code !== 'string' || code === '') return
    const value = Math.round(Number(page))
    if (!Number.isFinite(value) || value < 1) return
    const previous = readingState.value
    const previousBook = previous === null ? null : previous.book
    const previousChapter = previous === null ? null : previous.chapter
    const sameBook = previousBook !== null && previousBook.id === book
    const sameChapter = previousChapter !== null && previousChapter.code === code
    const at = Date.now()
    readingState.value = {
      book: { id: book, title: sameBook ? previousBook.title : book },
      chapter: { code, title: sameChapter ? previousChapter.title : code },
      page: value,
      at,
    }
    readingState.at = at
  }
  void readState(config.statePath).then(mirrorReading).catch(() => {})
  ctx.provide('pdfdesk', {
    /** @returns {ReadingMirror | null} the last reading report. */
    reading() {
      if (readingState.value === null) return null
      if (Date.now() - readingState.at > READING_TTL_MS) return null
      return readingState.value
    },
    /**
     * Register buttons a companion owns on the workbench's note page. Returns
     * the disposer so the companion's Cordis effect removes them on unload.
     * @param {{ id: string, noteActions?: object[], pageActions?: object[] }} extension - button descriptors.
     * @returns {() => void} the disposer.
     */
    registerNoteExtension(extension) {
      return extensions.register(extension)
    },
    /**
     * Resolve the active library and one chapter's durable notebooks for a
     * companion. The returned objects are read-only snapshots; all writes stay
     * on the workbench's validated routes or the companion's own store.
     * @param {string} book - canonical book id.
     * @param {string} code - canonical chapter code.
     * @returns {Promise<object>} `{ ok, library, book, chapter, notebook, source }` or a refusal.
     */
    async chapterContext(book, code) {
      const library = await libraries.active()
      if (library === null) return { ok: false, code: 'no-library', message: '还没有书库，请先在书库页添加一个' }
      const wanted = typeof book === 'string' ? book : ''
      const wantedCode = typeof code === 'string' ? code.toLowerCase() : ''
      const catalog = await loadCatalog({
        fragmentDir: library.fragmentDir,
        indexPath: library.indexPath,
        libraryDir: library.libraryDir,
        artifactDir: library.artifactDir,
        coverDir: library.coverDir,
      })
      const match = resolveChapter(catalog, wanted, wantedCode)
      if (match.ok !== true) return { ok: false, code: match.code, message: match.message }
      const [notebook, source] = await Promise.all([
        readNotebook(library, match.book.id, match.chapter.code),
        readSource(library, match.book.id, match.chapter.code).catch(() => null),
      ])
      return { ok: true, library, book: match.book, chapter: match.chapter, notebook, source }
    },
  })

  // 拆书角色：随插件分发的 `tools/split-role.md`，只注入到开在书库目录里的会话。
  // 这样拆分会话的身份跟着插件走（任何机器一致），会话里不用再粘一大段提示词。
  const splitRoleSection = createSplitRoleSection({ toolsDir: config.toolsDir, librariesPath: config.librariesPath })
  const splitSessionOf = sessionId => {
    const agents = typeof ctx.get === 'function' ? ctx.get('agents') : undefined
    const agent = agents !== undefined && agents !== null && typeof agents.get === 'function'
      ? agents.get(sessionId) : undefined
    return agent?.session ?? agent ?? null
  }
  const appliesToSplit = async sessionId => {
    const session = splitSessionOf(sessionId)
    return session !== null && splitRoleSection({ session }) !== ''
  }
  const systemPrompt = ctx.get('systemPrompt')
  if (systemPrompt !== undefined && systemPrompt !== null && typeof systemPrompt.section === 'function') {
    systemPrompt.section({
      name: 'pdfdesk-split-role',
      order: 12,
      text: splitRoleSection,
    })
  }

  // The per-page translation cache moved from this data folder into each
  // library (`<libraryDir>/.pdfdesk/translation/`), so two libraries cannot
  // share a same-named book's pages. The move starts once at mount and the
  // routes that touch the cache await it (DEC-0014 §5); a book whose owner is
  // ambiguous stays in the old folder and is reported instead of guessed.
  const translationMigration = (async () => {
    try {
      const listed = await libraries.list()
      const entries = listed.items.length === 0 ? [libraries.fallbackEntry()] : listed.items
      const report = await migrateTranslationCache({ dataDir: config.dataDir, libraries: entries })
      for (const warning of report.warnings) ctx.logger?.warn?.('pdfdesk: translation cache migration: %s', warning)
      return report
    } catch (error) {
      ctx.logger?.warn?.('pdfdesk: translation cache migration failed: %s', String(error))
      return { moved: [], skipped: [], warnings: [String(error)] }
    }
  })()

  /**
   * Read one session's context pressure, live when it is running and from the
   * last recorded snapshot when it is not.
   * @param {string} sessionId - the session.
   * @returns {Promise<{ tokens: number, window: number, ratio: number, source: 'live' | 'stored' } | null>} the pressure.
   */
  async function contextPressure(sessionId) {
    const meter = ctx.get('tokenMeter')
    if (meter !== undefined) {
      const sessions = ctx.get('sessions')
      const session = sessions === undefined ? undefined : sessions.get(sessionId)
      if (session !== undefined) {
        try {
          const reading = meter.contextPressure(session)
          const tokens = Number(reading?.pressureTokens)
          const window = Number(reading?.contextWindow)
          if (Number.isFinite(tokens) && tokens >= 0 && Number.isFinite(window) && window > 0) {
            void pressure.put(sessionId, { tokens, window }).catch(() => {})
            return { tokens, window, ratio: tokens / window, source: 'live' }
          }
        } catch {
          // Fall through to the stored snapshot.
        }
      }
    }
    const stored = await pressure.get(sessionId)
    return stored === null ? null : { tokens: stored.tokens, window: stored.window, ratio: stored.tokens / stored.window, source: 'stored' }
  }

  /**
   * The chat status line's token/step numbers for one session.
   *
   * Prefer DSH's native whole-session projections (`sessionStats` and
   * `tokenUsage`) through `sessionQuery.observeSession`: the counts, decode
   * throughput and billed token buckets then match the native chat pills field
   * for field. The observation is a disposable lease. A Host whose sessionQuery
   * cannot observe projections (or a session whose projections are unavailable)
   * falls back to the raw-log summarizer in `src/host/session-usage.js`, which
   * never touches the filesystem itself.
   * @param {string} sessionId - the session.
   * @returns {Promise<{ usage: object | null, turns?: number, steps: number, tokPerSec: number | null } | null>} the summary, or null without a session log service.
   */
  async function sessionUsage(sessionId) {
    const query = ctx.get('sessionQuery')
    if (query === undefined || query === null) return null
    if (typeof query.observeSession === 'function') {
      let observation = null
      try {
        observation = await query.observeSession(sessionId, { projectionMode: 'all' })
        const values = observation !== null && typeof observation === 'object'
          && observation.projections !== null && typeof observation.projections === 'object'
          ? observation.projections.values
          : null
        const stats = values !== null && typeof values === 'object' ? values.sessionStats : null
        const usage = values !== null && typeof values === 'object' ? values.tokenUsage : null
        if (stats !== null && typeof stats === 'object' && usage !== null && typeof usage === 'object') {
          return sessionUsageFromProjections(stats, usage)
        }
      } catch {
        // Fall through to the raw-log summary below.
      } finally {
        try { observation?.[Symbol.dispose]?.() } catch { /* the lease is already released */ }
      }
    }
    if (typeof query.readSession !== 'function') return null
    const snapshot = await query.readSession(sessionId)
    const events = snapshot !== null && typeof snapshot === 'object' && Array.isArray(snapshot.events)
      ? snapshot.events
      : []
    return sessionUsageOf(events)
  }

  /**
   * The models this deployment can route, for the settings page. Read-only: it
   * never selects a model and never writes the default, so opening settings can
   * never change which model a session uses.
   * @returns {Promise<{ providers: Array<object>, default: object | null, failures: Array<object> }>} the catalog.
   */
  async function aiCatalog() {
    const llm = ctx.get('llm')
    const defaultModel = ctx.get('agentDefaultModel')
    const providers = []
    const failures = []
    if (llm !== undefined && llm !== null) {
      let listed = []
      try {
        listed = typeof llm.listProviders === 'function' ? llm.listProviders() : []
      } catch (error) {
        failures.push({ id: '', name: '', message: messageOf(error) })
      }
      for (const provider of listed) {
        const id = String(provider.id)
        const name = String(provider.name === undefined || provider.name === null ? id : provider.name)
        try {
          const rows = await llm.listModels(id)
          providers.push({
            id,
            name,
            models: rows.map(row => ({
              id: String(row.id),
              name: String(row.name === undefined || row.name === null ? row.id : row.name),
              modalities: Array.isArray(row.inputModalities) ? row.inputModalities.map(String) : ['text'],
            })),
          })
        } catch (error) {
          failures.push({ id, name, message: messageOf(error) })
        }
      }
    }
    const selection = defaultModel === undefined || defaultModel === null || typeof defaultModel.currentSelection !== 'function'
      ? null
      : defaultModel.currentSelection()
    return {
      providers,
      default: selection === null || selection === undefined
        ? null
        : { provider: String(selection.provider), model: String(selection.model) },
      failures,
    }
  }

  /**
   * The model selection a stored choice asks for: `follow` reads the deployment
   * default (live), `pinned` uses what the user picked. Read-only either way.
   * @param {{ mode?: string, provider?: string, model?: string } | null | undefined} choice - the client's stored choice.
   * @returns {{ provider: string, model: string } | null} the selection, or null when none is available.
   */
  function resolveChoice(choice) {
    if (choice !== null && choice !== undefined && choice.mode === 'pinned') {
      const provider = String(choice.provider ?? '')
      const model = String(choice.model ?? '')
      return provider === '' || model === '' ? null : { provider, model }
    }
    const defaultModel = ctx.get('agentDefaultModel')
    const selection = defaultModel === undefined || defaultModel === null || typeof defaultModel.currentSelection !== 'function'
      ? null
      : defaultModel.currentSelection()
    return selection === null || selection === undefined
      ? null
      : { provider: String(selection.provider), model: String(selection.model) }
  }

  /**
   * The directory one session should live in: the requested one, the chosen
   * Workspace, or the active library.
   * @param {{ cwd?: string, workspaceId?: string }} request - the client request.
   * @returns {string} an absolute directory.
   */
  function sessionCwd(request) {
    if (typeof request.cwd === 'string' && request.cwd !== '') return request.cwd
    const registry = ctx.get('workspaceRegistry')
    if (typeof request.workspaceId === 'string' && request.workspaceId !== ''
      && registry !== undefined && registry !== null && typeof registry.get === 'function') {
      const workspace = registry.get(request.workspaceId)
      const directory = workspaceDirectory(registry, workspace)
      if (directory !== '') return directory
    }
    return config.libraryDir
  }

  /**
   * Create one reader session with an explicit model. The model travels as
   * creation options only: this never writes the deployment default, so other
   * conversations keep the model the user chose for them.
   * @param {{ cwd?: string, workspaceId?: string, sessionId?: string, choice?: object }} request - the client request.
   * @returns {Promise<{ sessionId: string, selection: { provider: string, model: string } }>} the created session.
   */
  async function aiSession(request) {
    const agents = ctx.get('agents')
    if (agents === undefined || agents === null || typeof agents.create !== 'function') {
      throw Object.assign(new Error('宿主没有会话服务'), { code: 'no-agents' })
    }
    const choice = request === null || request === undefined ? null : request.choice
    const selection = resolveChoice(choice)
    if (selection === null) throw Object.assign(new Error('没有可用的模型选择'), { code: 'no-selection' })
    const sessionId = typeof request.sessionId === 'string' && request.sessionId !== '' ? request.sessionId : `session-${randomUUID()}`
    await agents.create({ sessionId, meta: { cwd: sessionCwd(request) }, agentOptions: selection })
    return { sessionId, selection }
  }

  /**
   * One-click isolation probe: create a throwaway session with the chosen model
   * and confirm the deployment default did not move. The session is archived and
   * disposed, so it never becomes a visible conversation.
   * @param {{ choice?: object }} request - the client request.
   * @returns {Promise<{ sessionId: string, requested: object, before: object | null, after: object | null, same: boolean | null, note: string }>} the probe result.
   */
  async function aiProbe(request) {
    const agents = ctx.get('agents')
    if (agents === undefined || agents === null || typeof agents.create !== 'function') {
      throw Object.assign(new Error('宿主没有会话服务'), { code: 'no-agents' })
    }
    const requested = resolveChoice(request === null || request === undefined ? null : request.choice)
    if (requested === null) throw Object.assign(new Error('没有可用的模型选择'), { code: 'no-selection' })
    const before = resolveChoice(null)
    const sessionId = `session-${randomUUID()}`
    let handle = null
    try {
      handle = await agents.create({ sessionId, meta: { cwd: config.libraryDir }, agentOptions: requested })
      const after = resolveChoice(null)
      const registry = ctx.get('workspaceRegistry')
      if (registry !== undefined && registry !== null && typeof registry.archiveSession === 'function') {
        try {
          await registry.archiveSession(sessionId, { stopActivity: true })
        } catch {
          // The probe result is still valid without the archive.
        }
      }
      return {
        sessionId,
        requested,
        before,
        after,
        same: before === null || after === null ? null : before.provider === after.provider && before.model === after.model,
        note: '会话在第一次发言前不写请求头，所以这里验证的是“创建成功 + 全局默认未变”。',
      }
    } finally {
      if (handle !== null && handle !== undefined && typeof handle.dispose === 'function') {
        try {
          await handle.dispose()
        } catch {
          // Already gone.
        }
      }
    }
  }

  /**
   * The Host model channel one translation call uses. Read-only towards the
   * deployment default: the model travels as a call argument and is never
   * selected, so translating a chapter cannot change what other conversations
   * use. Page images are stored once per page and referenced by the request,
   * which is the only shape `llm.stream` accepts an image in.
   * @param {{ mode?: string, provider?: string, model?: string } | null | undefined} choice - the client's stored choice.
   * @returns {Promise<{ label: string, provider: string, model: string, image: Function, chat: Function }>} the channel.
   */
  /**
   * The cheapest reasoning effort the model advertises, for background work that
   * does not need a thinking pass (page translation). Only an advertised id is
   * returned: an explicit unsupported effort is rejected before dispatch.
   * @param {object | null} info - `llm.resolveModelInfo` result.
   * @returns {string | undefined} the effort id, or undefined to use the default.
   */
  function fastReasoningEffort(info) {
    const efforts = info !== null && info !== undefined && info.reasoning !== undefined
      && info.reasoning !== null && Array.isArray(info.reasoning.efforts)
      ? info.reasoning.efforts
      : []
    for (const wanted of ['minimal', 'low', 'none', 'off']) {
      const hit = efforts.find(item => item !== null && typeof item === 'object'
        && String(item.id).toLowerCase() === wanted)
      if (hit !== undefined) return hit.id
    }
    return undefined
  }

  async function aiTranslate(choice) {
    const llm = ctx.get('llm')
    const attachments = ctx.get('attachments')
    if (llm === undefined || llm === null || typeof llm.stream !== 'function'
      || attachments === undefined || attachments === null || typeof attachments.saveImage !== 'function') {
      throw Object.assign(new Error('宿主没有可用的模型或附件服务'), { code: 'no-llm' })
    }
    const selection = resolveChoice(choice)
    if (selection === null) {
      throw Object.assign(new Error('没有可用的翻译模型：请在 设置 → AI 模型 为「整章翻译」选一个模型'), { code: 'no-model' })
    }
    const label = `${selection.provider} / ${selection.model}`
    // OpenCode requires an `x-opencode-session` header for every request and DSH
    // fills it from `sessionId`; a background translation is not an Agent Session,
    // so it carries one stable per-run routing key instead. Without it the
    // provider answers 400 MissingSessionID.
    const routingId = `session-pdfdesk-${randomUUID()}`
    let info = null
    try {
      info = await llm.resolveModelInfo(selection.provider, selection.model)
    } catch (error) {
      throw Object.assign(new Error(`翻译模型 ${label} 不可用：${messageOf(error)}`), { code: 'model-missing' })
    }
    const modalities = info !== null && info !== undefined && Array.isArray(info.inputModalities)
      ? info.inputModalities.map(String)
      : ['text']
    if (!modalities.includes('image')) {
      throw Object.assign(new Error(`翻译模型 ${label} 不能读图，请在 设置 → AI 模型 换一个支持图片的模型`), { code: 'model-cannot-read-image' })
    }
    // Translation is a transcription task; a full thinking pass per page is the
    // main cost of a chapter (measured 191k output tokens for 15 pages on
    // 2026-12-04). Use the model's own cheapest effort when it advertises one.
    const reasoningEffort = fastReasoningEffort(info)
    return {
      label,
      provider: selection.provider,
      model: selection.model,
      /**
       * Store one page image so a request can reference it.
       * @param {Uint8Array | Buffer} bytes - PNG/JPEG/WebP bytes.
       * @param {string} [mediaType] - declared type, default PNG.
       * @returns {Promise<object>} the durable image reference.
       */
      async image(bytes, mediaType) {
        const data = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes)
        try {
          return await attachments.saveImage({
            data,
            mediaType: typeof mediaType === 'string' && mediaType !== '' ? mediaType : 'image/png',
            name: 'pdfdesk-page',
          })
        } catch (error) {
          throw new Error(`页图保存失败（${label}）：${messageOf(error)}`)
        }
      },
      /**
       * One model call carrying one page image and one prompt.
       * @param {{ prompt: string, image: object, signal?: AbortSignal, onUsage?: Function }} request - the call.
       * @returns {Promise<string>} the concatenated text blocks.
       */
      async chat(request) {
        const messages = [{
          role: 'user',
          content: [
            { type: 'text', text: String(request.prompt) },
            { type: 'image', attachment: request.image },
          ],
        }]
        let text = ''
        let usage = null
        try {
          for await (const chunk of llm.stream({
            provider: selection.provider,
            model: selection.model,
            messages,
            temperature: 0.2,
            ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
            signal: request.signal,
            sessionId: routingId,
          })) {
            if (chunk === null || chunk === undefined || typeof chunk !== 'object') continue
            if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
              text += chunk.text
              continue
            }
            if (chunk.type === 'usage' && chunk.usage !== null && chunk.usage !== undefined && typeof chunk.usage === 'object') {
              usage = chunk.usage
              continue
            }
            if (chunk.type !== 'finish') continue
            const reason = chunk.reason === null || chunk.reason === undefined ? {} : chunk.reason
            const kind = String(reason.kind ?? '')
            if (kind === 'error' || kind === 'aborted') {
              const failure = reason.failure === null || reason.failure === undefined ? {} : reason.failure
              throw new Error(String(failure.message ?? '模型调用中断'))
            }
          }
        } catch (error) {
          throw Object.assign(new Error(`翻译调用失败（${label}）：${messageOf(error)}`), { code: 'llm-failed' })
        }
        if (usage !== null && typeof request.onUsage === 'function') {
          const input = Number(usage.inputTokens) || 0
          const output = Number(usage.outputTokens) || 0
          request.onUsage({ input, output, total: Number(usage.totalTokens) || input + output })
        }
        return text
      },
    }
  }

  /**
   * Summarize one chapter's conversations into an outline file.
   * @param {{ book: object, chapter: object, sessionIds: string[], mode: string }} request - what to digest.
   * @returns {Promise<{ text: string, path: string, sessions: number, dropped: number }>} the outline.
   */
  async function digestChapter(request) {
    const query = ctx.get('sessionQuery')
    const model = ctx.get('agentDefaultModel')
    const llm = ctx.get('llm')
    if (query === undefined || model === undefined || llm === undefined) {
      throw new Error('模型或会话服务不可用')
    }
    const selection = model.currentSelection()
    if (selection === null || selection === undefined || typeof selection.provider !== 'string' || typeof selection.model !== 'string') {
      throw new Error('没有可用的默认模型')
    }
    const collected = await collectTranscript(request.sessionIds, id => query.readSession(id))
    if (collected.text.trim() === '') throw new Error('这些会话还没有可总结的内容')
    const text = await summarize(selection, options => llm.stream(options), {
      bookTitle: request.book.title,
      code: request.chapter.code,
      chapterTitle: request.chapter.title,
      mode: request.mode === 'all' ? '' : request.mode,
      transcript: collected.text,
    })
    if (text === '') throw new Error('模型没有返回内容')
    const library = await libraries.active()
    if (library === null) throw new Error('还没有选中的书库，请先在书架上选一本书')
    const path = await saveDigest(library, request.book.id, request.chapter.code, request.mode, text)
    return { text, path, sessions: collected.used.length, dropped: collected.dropped }
  }

  const typeset = resolveTypeset(config.toolsDir)
  // Generated article/guide PDFs can use LaTeX while the overlay/translation
  // keep Typst's speed. The preference requires a restart, like installing
  // Typst; the Settings row says so.
  const typesetPreference = readTypesetPreferenceSync(config.dataDir)
  const articleTypeset = resolveArticleTypeset(config.toolsDir, typesetPreference)
  // Optional companions that ship beside this plugin (`packages/<key>`). The
  // manager service is read lazily: it may finish loading after this apply.
  const addons = createAddonService({
    packagesDir: join(dirname(fileURLToPath(import.meta.url)), 'packages'),
    pluginManager: () => ctx.get('pluginManager'),
  })
  // Chapter OCR is optional and never automatic without an explicit user
  // request: the browser asks before spending anything, and the AI batch
  // prepare action only runs after the user confirms the whole plan. The Host
  // resolves that credential through the same account the rest of DSH uses, so
  // this plugin stores no key of its own.
  const ocrVault = createOcrVault({
    run: (script, args) => toolOutput(script, args),
    script: join(config.toolsDir, 'pdf_ocr_embed.py'),
    // Derived, deletable cache of rendered page fingerprints: avoids
    // re-rasterizing a book for every OCR match or translation-cache lookup.
    indexFile: join(config.dataDir, 'ocr-page-index.json'),
  })
  const ocr = createOcrService({
    authorize: async () => {
      const auth = ctx.get('deepseekAuth')
      if (auth === undefined || auth === null || typeof auth.authorize !== 'function') return null
      try {
        const granted = await auth.authorize({
          consumer: 'pdfdesk',
          accepts: ['api-key', 'account'],
          destination: { url: OCR_API_URL },
        })
        return granted === undefined || granted === null ? null : granted.headers
      } catch (error) {
        throw new Error(`DeepSeek 凭据不可用：${messageOf(error)}`)
      }
    },
    // A thick chapter is recognised ten pages at a time; the cut runs through
    // the same Python the rest of the plugin uses, and only for a batch of one.
    // `ocrSliceArgs` owns the argument order: `pdf_range.py` takes
    // `<in> <out> <from> <to>`, which is not the order this callback receives.
    slice: (source, from, to, out) => runTool(join(config.toolsDir, 'pdf_range.py'), ocrSliceArgs(source, from, to, out)),
    // A page a patch still got back truncated is retried as a rendered image
    // (2026-12-14): the PDF path can loop on a figure's labels until the output
    // cap, while the same page as a PNG came back whole.
    raster: (pdf, outDir, dpi) => runTool(join(config.toolsDir, 'pdf_raster.py'), [pdf, outDir, String(dpi)]),
    vault: ocrVault,
  })
  /**
   * Which DeepSeek credential would pay for OCR, without reading it.
   *
   * Settings states the billing source next to the model rows, so the user can
   * see that recognition comes out of the DeepSeek balance and not out of
   * whatever chat provider is selected above. `candidates()` only reports
   * whether a credential is configured; `authorize()` is what reads one.
   * @returns {Promise<'api-key' | 'account' | null>} the configured kind.
   */
  const ocrConfigured = async () => {
    const auth = ctx.get('deepseekAuth')
    if (auth === undefined || auth === null || typeof auth.candidates !== 'function') return null
    let candidates = []
    try {
      candidates = auth.candidates({
        consumer: 'pdfdesk',
        accepts: ['api-key', 'account'],
        destination: { url: OCR_API_URL },
      })
    } catch {
      return null
    }
    for (const candidate of Array.isArray(candidates) ? candidates : []) {
      if (candidate === null || typeof candidate !== 'object' || typeof candidate.configured !== 'function') continue
      try {
        if (await candidate.configured()) return candidate.kind
      } catch {
        // A broken candidate is not a reason to hide the other one.
      }
    }
    return null
  }
  /** @type {{ refresh: (agent: object) => Promise<void>, refreshAll: () => Promise<void> } | null} */
  let toolVisibility = null
  const refreshToolVisibility = async () => {
    if (toolVisibility !== null) await toolVisibility.refreshAll()
  }
  // Session services the base-session route drives (stage 7.6). Defined once
  // here because the whole-book OCR coordinator also builds optional scanned
  // chapter prefixes through the same hidden-base flow.
  const sessionServices = () => ({
    agents: ctx.get('agents'),
    query: ctx.get('sessionQuery'),
    workspace: ctx.get('workspaceRegistry'),
    // The hidden note generation asks this service for the selected model's
    // advertised reasoning levels; it only reads metadata, never credentials.
    llm: ctx.get('llm'),
    // A session created without a preset runs preset-free: only the globally
    // registered tools reach the model, so the hidden base session cannot
    // open its own chapter file. The registry is the only source of a
    // composition, and its default is the preset a Web conversation gets.
    presets: ctx.get('agentPresets'),
    // The hidden chapter-reading base session needs a model like any other
    // session. The create request may carry the user's stored choice; without
    // one (an older client, or an existing base/branch) it stays the
    // deployment default. Either way the model travels as creation options
    // only and never changes that default.
    agentOptions: choice => resolveChoice(choice),
    /**
     * The live assistant text of one session, published by the Agent loop.
     *
     * DSH's session log has no per-chunk event: while a step runs, its text
     * exists only in `agent/assistant-stream` frames and settles into one
     * durable `assistant/message`/`assistant/attempt` when the step ends. The
     * root context is unscoped, so this listener sees every agent; the payload
     * names the subject and is filtered here. Returns the Cordis disposer.
     * @param {string} sessionId - the session whose frames to listen for.
     * @param {(frame: object) => void} listener - receives each frame.
     * @returns {() => void} unsubscribes the listener.
     */
    watchAssistantStream: (sessionId, listener) => {
      const id = String(sessionId ?? '')
      if (id === '' || typeof listener !== 'function') return () => {}
      // A context without the event API cannot stream: the caller then keeps
      // its readSession fallback instead of failing the task.
      if (typeof ctx.on !== 'function') return () => {}
      return ctx.on(/** @type {DshEventName} */ ('agent/assistant-stream'), payload => {
        if (payload === null || typeof payload !== 'object') return
        const agent = payload.agent
        if (agent === null || typeof agent !== 'object' || agent.id !== id) return
        try {
          listener(payload.frame)
        } catch {
          // A progress observer must never disturb the model turn.
        }
      })
    },
    // Note generation changes `noteTaskAcceptsCards` in memory; let the
    // per-Agent tool registry follow that transition before the next step.
    toolVisibilityChanged: refreshToolVisibility,
    // A note task writes its temporary chapter binding after agent/created
    // has already asked the chapter locator. Drop that cached negative answer
    // before the registry refreshes pdf_text / pdf_page.
    forgetChapter: sessionId => chapters.forgetChapter(sessionId),
  })
  const bookOcr = createBookOcrService({
    ocr,
    ocrVault,
    ocrConfigured,
    config,
    toolOutput,
    libraries,
    sessionServices,
    pending,
  })
  const handler = createHandler(config, {
    extensions,
    // General-session registration and recycle-bin writes happen in the
    // browser-owned routes, not in Session events. Let the tool provider update
    // its per-Agent grants before the route reports success.
    generalSessionsChanged: refreshToolVisibility,
    // Mirror every stored reading position for companion plugins; the callback
    // only updates an in-memory cache and can never fail the state write.
    onState: mirrorReading,
    // The reader's page reports are heartbeats too: the study clock uses the
    // reading context to tell "still reading" from "left the reader", and the
    // side preview reports through the same route.
    onReaderPage: noteReading,
    // Every route sits behind DSH's own Host/Origin and browser-login fence.
    // A website open in the user's browser cannot call the workbench API, even
    // on loopback; without this the routes rely on the socket address alone.
    requestRejection: request => {
      if (connection === undefined || connection === null || typeof connection.requestRejection !== 'function') return undefined
      return connection.requestRejection(request)
    },
    /**
     * The signed-in DeepSeek account's profile, for `/pdfdesk/avatar`.
     *
     * The account service belongs to the Host; the browser only receives the
     * picture URL, never the id, name or contact. A Host without the service, a
     * signed-out account and a failed Platform read are all null — the route
     * turns that into `{ ok: true, url: '' }`, so the chat marker simply keeps
     * its neutral tile.
     * @param {string} locale - the browser's preferred UI language.
     * @returns {Promise<{ avatarUrl?: string } | null>} the ready profile, if any.
     */
    async accountProfile(locale) {
      const account = ctx.get('deepseekAccount')
      if (account === undefined || account === null || typeof account.getProfile !== 'function') return null
      try {
        const result = await account.getProfile({
          // Desktop forwards its build-inlined version to the Host; a plain web
          // build has none, so fall back to this plugin's version.
          version: typeof process.env.DSH_CLIENT_VERSION === 'string' && process.env.DSH_CLIENT_VERSION !== ''
            ? process.env.DSH_CLIENT_VERSION
            : PLUGIN_VERSION,
          locale: typeof locale === 'string' && locale !== '' ? locale : 'zh',
          // Platform wants seconds east of UTC; Date reports minutes west.
          timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
        })
        if (result === null || result === undefined || result.status !== 'ready') return null
        const value = result.value
        if (value === null || value === undefined || typeof value !== 'object') return null
        // Project the one field the route may expose; the id, name and contact
        // stay in the Host.
        return { avatarUrl: typeof value.avatarUrl === 'string' ? value.avatarUrl : '' }
      } catch {
        return null
      }
    },
    md2texScript: typeset.readingScript,
    overlayScript: typeset.overlayScript,
    overlayName: typeset.overlayName,
    typstEnv: typeset.env,
    // Engine provenance for the settings row and the on-demand installer.
    typeset: {
      engine: typeset.engine,
      typst: typeset.typst,
      version: typeset.typstVersion,
      source: typeset.typstSource,
    },
    // Generated article/guide PDFs have their own engine and preference.
    articleTypeset,
    typesetPreference,
    sessionServices,
    pending,
    // Shared with the AI exercise-batch bridge so both writers use the same
    // per-chapter index/page queues.
    exerciseQuiz,
    chapterExerciseService,
    general,
    generalDocuments,
    generalAttachmentSettings,
    async generalWebStatus(provider) {
      const web = ctx.get('web')
      if (web === undefined || web === null) return { search: null, fetch: null, known: false }
      const route = typeof provider === 'string' && provider !== '' ? provider : undefined
      const ready = async name => {
        try { return typeof web[name] === 'function' ? (await web[name](route)) === true : null } catch { return null }
      }
      return { search: await ready('searchReady'), fetch: await ready('fetchReady'), known: true }
    },
    generalModelCapabilities: (provider, model) => probeGeneralModelCapabilities(ctx.get('llm'), provider, model),
    async generalAttachmentPdfText(path) {
      return toolOutput(join(config.toolsDir, 'pdf_text.py'), [path])
    },
    links,
    libraries,
    shelves,
    addons,
    ocr,
    ocrVault,
    ocrConfigured,
    bookOcr,
    // Routes that read or write a chapter's translation cache await the move
    // from the old global folder before doing so.
    translationMigration: () => translationMigration,
    contextPressure,
    sessionUsage,
    aiCatalog,
    aiSession,
    aiProbe,
    aiTranslate,
    digest: digestChapter,
    installToolkit: libraryDir => installToolkit(config.toolsDir, libraryDir),
    /**
     * The Workspaces a user can choose for conversations. The browser never
     * creates one silently; it shows these and a create action.
     * @returns {Promise<Array<{ id: string, title: string, path: string }>>} the list.
     */
    async listWorkspaces() {
      const registry = ctx.get('workspaceRegistry')
      if (registry === undefined) return []
      try {
        return registry.list().map(workspace => ({
          id: String(workspace.id),
          title: typeof workspace.title === 'string' ? workspace.title : '',
          path: workspaceDirectory(registry, workspace),
        }))
      } catch {
        return []
      }
    },
    /**
     * Resolve the Workspace that owns the library directory, so the browser
     * creates sessions inside it instead of into an ungrouped cwd.
     * @returns {Promise<{ workspaceId: string | null, cwd: string }>} the create target.
     */
    async resolveTarget() {
      const registry = ctx.get('workspaceRegistry')
      const library = await libraries.active()
      const libraryDir = library === null ? config.libraryDir : library.libraryDir
      if (registry === undefined) return { workspaceId: null, cwd: libraryDir }
      try {
        const workspace = await registry.resolveByPath(libraryDir)
        if (workspace === undefined || workspace === null) return { workspaceId: null, cwd: libraryDir }
        const directory = workspaceDirectory(registry, workspace)
        return {
          workspaceId: String(workspace.id),
          cwd: directory !== '' ? directory : libraryDir,
        }
      } catch {
        return { workspaceId: null, cwd: libraryDir }
      }
    },
    /**
     * Remove the empty session records the workbench itself left behind.
     * @returns {Promise<{ purged: number }>} how many were removed.
     */
    async purge() {
      return await purgeArchivedBlanks(ctx, config, pending, links, pressure)
    },
  })

  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: PREFIX, handler }), 'pdfdesk: routes')

  // A whole-book OCR run confirmed before a Host restart resumes on its own
  // when its library and book still exist and it was not cancelled. Give the
  // lazy Host services a moment to settle first; setup and reads never wait on
  // this timer, and the recovery itself marks missing libraries/books failed.
  const bookOcrRecovery = setTimeout(() => {
    void bookOcr.recover().catch(error => {
      try {
        console.warn('[pdfdesk] book OCR recovery failed:', error && error.message ? error.message : error)
      } catch { /* logging must never break start-up */ }
    })
  }, 1500)
  if (typeof bookOcrRecovery.unref === 'function') bookOcrRecovery.unref()

  // `pdf_page` is how a reader conversation looks at a page. Without it the
  // model reached for `pwsh` plus a local PDF script and then `read_image` two
  // pages at a time — twenty-odd round trips before it could answer one
  // question about a scanned chapter.
  const titleOf = async sessionId => {
    const query = ctx.get('sessionQuery')
    if (query === undefined || query === null || typeof query.readTitle !== 'function') return ''
    const snapshot = await query.readTitle(sessionId)
    return snapshot !== null && snapshot !== undefined && typeof snapshot.title === 'string' ? snapshot.title : ''
  }
  const chapters = createChapterLocator({ libraries, pending, titleOf })
  const pageTool = createPageTool({
    config,
    libraries,
    pending,
    titleOf,
    attachments: () => ctx.get('attachments'),
    runTool,
    chapters,
  })
  // `pdf_text`/`pdf_find` read the text layer (the same `text.md` the shared
  // prefix uses). A scanned chapter has none, and both tools say so instead of
  // letting the model search an empty string.
const textTools = createTextTools({
    config,
    libraries,
    pending,
    titleOf,
    run: (script, args) => toolOutput(script, args),
  chapters,
  vault: ocrVault,
  })
  // `article_pdf` typesets the long-form answer into the chapter's products, so
  // "长文 → PDF" no longer needs a manual copy/export step.
  /**
   * `createArticleTool`'s options plus the `run` bridge it reads at call time;
   * the callee's own JSDoc has not listed that field yet.
   * @typedef {Parameters<typeof createArticleTool>[0] & {
   *   run: (script: string, args: string[]) => Promise<string>,
   * }} ArticleToolOptions
   */
  const articleTool = createArticleTool(/** @type {ArticleToolOptions} */ ({
    config,
    libraries,
    pending,
    titleOf,
    renderMarkdown,
    typeset: articleTypeset,
    chapters,
    run: (script, args) => toolOutput(script, args),
  }))
  // `concept_mark` writes the per-book concept ledger: only what an answer says
  // it covered, so the next answer can start at the reader's real level.
  const conceptTool = createConceptTool({ libraries, pending, titleOf, chapters })
  // General chat gets one read-only library tool, scoped to its own registry
  // entries. Other native chats (and the hidden base branch) never see it.
  const appliesToGeneral = async sessionId => {
    try {
      const entry = await general.get(sessionId)
      return entry !== null && entry.trashedAt === null
    } catch {
      return false
    }
  }
const generalLibraryTool = createGeneralLibraryTool({
  config, libraries, chapters, pageTool,
  runText: (script, args) => toolOutput(script, args),
  applies: appliesToGeneral,
  vault: ocrVault,
})
  const generalAttachmentTool = createGeneralAttachmentTool({
    root: () => generalAttachmentSettings.currentRoot(), script: join(config.toolsDir, 'pdf_text.py'),
    runText: (script, args) => toolOutput(script, args),
    saveImage: async file => {
      const store = ctx.get('attachments')
      if (store === undefined || store === null || typeof store.saveImages !== 'function') throw new Error('宿主还没有准备好图片附件服务。')
      const saved = await store.saveImages([file])
      return saved[0]
    },
    applies: appliesToGeneral,
  })
  // The hidden generation branch's structured card workbench. It is inherited
  // by every branch but `applies` admits only a live generate-task session.
  const noteCardTool = createNoteCardTool({
    submit: (sessionId, args) => submitNoteCards(sessionId, args),
    applies: sessionId => noteTaskAcceptsCards(sessionId),
  })
  // Split sessions may need to write the library's real `分片` directory, which
  // can be a junction outside their DSH workspace. The Host process performs
  // the write for the current library; no extra workspace or broader session
  // permission is needed. Visible only to a split-role session.
  const splitTool = createPdfdeskSplitTool({
    config,
    libraries,
    applies: appliesToSplit,
    sessionOf: splitSessionOf,
  })
  // The AI-facing bridge to 「生成解答」: a standard conversation or a chapter
  // conversation may call it, while general chats stay read-only and the
  // exercise sessions this tool creates are excluded by its own reserved set.
  const exerciseBatchTool = createExerciseBatchTool({
    libraries,
    sessionServices: () => ({
      agents: ctx.get('agents'),
      query: ctx.get('sessionQuery'),
      presets: ctx.get('agentPresets'),
      workspace: ctx.get('workspaceRegistry'),
      agentOptions: choice => resolveChoice(choice),
      forgetChapter: sessionId => chapters.forgetChapter(sessionId),
      toolVisibilityChanged: refreshToolVisibility,
    }),
    exerciseQuiz,
    chapterExerciseService,
    pending,
    ocrVault,
    config,
    toolOutput,
    ocr,
    ocrConfigured,
    isGeneralSession: async sessionId => {
      try {
        const entry = await general.get(sessionId)
        return entry !== null && entry !== undefined
      } catch {
        return false
      }
    },
  })
  /**
   * The host tool registry. `register` returns the Cordis disposer this plugin
   * hands to `ctx.effect`; the offline shim types it as `void`, so the contract
   * is written out here.
   * @typedef {{
   *   register: (tool: unknown) => () => void,
   *   include?: (registry: unknown) => () => void,
   * }} ToolRegistry
   */
  const toolRegistry = /** @type {ToolRegistry | undefined} */ (ctx.tools ?? ctx.get('tools'))
  if (toolRegistry !== undefined && toolRegistry !== null && typeof toolRegistry.register === 'function') {
    const created = new Map([
      [pageTool.name, pageTool],
      [textTools.text.name, textTools.text],
      [textTools.find.name, textTools.find],
      [textTools.index.name, textTools.index],
      [articleTool.name, articleTool],
      [conceptTool.name, conceptTool],
      [noteCardTool.name, noteCardTool],
      [generalLibraryTool.name, generalLibraryTool],
      [generalAttachmentTool.name, generalAttachmentTool],
      [splitTool.name, splitTool],
      [exerciseBatchTool.name, exerciseBatchTool],
    ])
    const tools = TOOLS.map(entry => {
      const tool = created.get(entry.name)
      if (tool === undefined) throw new Error(`TOOLS lists ${entry.name} but no such tool was created`)
      return tool
    })
    const agents = typeof ctx.get === 'function' ? ctx.get('agents') : undefined
    const agentRegistryReady = agents !== undefined && agents !== null
      && typeof agents.list === 'function' && typeof agents.get === 'function'
      && typeof ctx.on === 'function' && typeof ctx.effect === 'function'
      && typeof toolRegistry.include === 'function'
    if (agentRegistryReady) {
      // `include()` accepts the public registry shape (get/getAll); this linked
      // bundle owns that small implementation instead of importing a package it
      // does not declare. Only granted Agents see these definitions.
      const scoped = new AgentGrantRegistry()
      for (const entry of TOOLS) {
        const tool = created.get(entry.name)
        ctx.effect(() => scoped.register(tool), entry.effect)
      }
      ctx.effect(() => toolRegistry.include(scoped), 'pdfdesk: scoped tool registry')
      toolVisibility = createAgentToolVisibility({ ctx, agents, registry: scoped, tools })
      await toolVisibility.refreshAll()
    } else {
      // Offline/unit shim only: a real DSH context always has Agents and
      // `include`. Never use root registrations for role-specific tools here.
      for (const entry of TOOLS) {
        const tool = created.get(entry.name)
        ctx.effect(() => toolRegistry.register(tool), entry.effect)
      }
    }
  }



  // The first turn names a created session; every finished turn records how full
  // its context is, so "New" can decide between continuing and starting over.
  ctx.effect(() => ctx.on(/** @type {DshEventName} */ ('session/event'), (session, event) => {
    if (event === null || typeof event !== 'object') return
    if (event.type === 'turn/end') {
      const meter = ctx.get('tokenMeter')
      if (meter === undefined) return
      try {
        const reading = meter.contextPressure(session)
        const tokens = Number(reading?.pressureTokens)
        const window = Number(reading?.contextWindow)
        if (Number.isFinite(tokens) && tokens >= 0 && Number.isFinite(window) && window > 0) {
          void pressure.put(session.id, { tokens, window }).catch(() => {})
        }
      } catch {
        // A session without a measurable request simply has no snapshot yet.
      }
      return
    }
    if (event.type !== 'turn/start') return
    const titles = ctx.get('sessionTitle')
    if (titles === undefined) return
    void pending.get(session.id).then(async entry => {
      if (entry === null) return
      try {
        titles.rename(session, entry.title)
      } catch (error) {
        // Keep the intent: the workbench renames it on its next visit.
        ctx.logger?.warn?.('pdfdesk: failed to name session %s: %s', session.id, String(error))
        return
      }
      await pending.remove(session.id)
    }).catch(() => {})
  }), 'pdfdesk: pending naming and context pressure')

  // Start-up baseline (T-08): one record per DSH start, so the cost the plugin
  // adds is measurable without a profiler. A failed write must never block start.
  try {
    const file = join(config.dataDir, 'startup.json')
    let list = []
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'))
      if (Array.isArray(parsed)) list = parsed
    } catch {
      // first run, or the file was removed
    }
    list.push({ at: Date.now(), applyMs: Date.now() - startedAt, engine: typeset.engine })
    writeFileSync(file, JSON.stringify(list.slice(-30), null, 1))
  } catch {
    // measurement only
  }
}
