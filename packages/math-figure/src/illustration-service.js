/**
 * Host service and HTTP prefix handler for companion illustrations.
 *
 * The service owns the durable per-chapter figure documents, calls the
 * deployment's selected model synchronously through `llm.stream` (no agent
 * session), and exposes a small JSON API under `/math-figure`. Wiring lives in
 * the package entry: this module only builds the service and its handler.
 *
 * @module math-figure/illustration-service
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  ILLUSTRATION_SCHEMA_VERSION,
  illustrationPromptGuide,
  renderIllustrationSvg,
  validateIllustration,
} from './illustration/index.js'
import {
  deleteFigure,
  failFigurePlaceholder,
  figureMeta,
  isFigureId,
  listFigures as listStoredFigures,
  newFigureId,
  readFigure as readStoredFigure,
  restoreFigure as restoreStoredFigure,
  setFigureJob,
  trashFigure as trashStoredFigure,
  writeFigure,
  writeFigurePlaceholder,
} from './illustration-store.js'

/** The routes the companion registers on the Host web server. */
export const ILLUSTRATION_PREFIX = '/math-figure'

/** Kinds accepted by the renderer and the generation route. */
export const ILLUSTRATION_KINDS = Object.freeze(['argument', 'commutative', 'mindmap'])

/** Buttons registered with the workbench's note-page extension registry. */
export const ILLUSTRATION_EXTENSION = Object.freeze({
  id: 'math-figure',
  noteActions: Object.freeze([
    Object.freeze({ action: 'ext-math-figure-logic', label: '逻辑图', title: '生成逻辑图', icon: 'logic' }),
  ]),
  pageActions: Object.freeze([
      Object.freeze({ action: 'ext-math-figure-mindmap', label: '本节思维导图', title: '打开当前节的思维导图' }),
  ]),
})

/** Largest JSON body a mutation route reads. */
export const ILLUSTRATION_BODY_LIMIT = 512 * 1024

/**
 * Most generation jobs one service runs at the same time. A duplicate request
 * for the same context reuses its job and never counts against this cap.
 */
export const ILLUSTRATION_MAX_JOBS = 3

/**
 * How long a soft-deleted figure stays in the recycle bin before its JSON and
 * SVG are purged. The service accepts `{clock, trashTtlMs}` options so tests
 * can exercise the TTL deterministically.
 */
export const ILLUSTRATION_TRASH_TTL_MS = 300000

const MAX_INSTRUCTION_CHARS = 2000
const MAX_CURRENT_CHARS = 12000
const MAX_NOTES_CHARS = 14000
const MAX_CARDS = 60
const MAX_BLOCKS_PER_CARD = 10
const MAX_BLOCK_TEXT = 360
const MAX_RESPONSE_CHARS = 64 * 1024
const MAX_FAILURE_CHARS = 300
const MAX_ERROR_LINES = 8
const ADDRESS = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/u
const REASONING_ORDER = ['high', 'medium', 'low', 'minimal', 'none', 'off']
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const JOB_INTERRUPTED_NEW = Object.freeze({ code: 'interrupted', message: '上次生成被中断（服务可能已重启），请重试。' })
const JOB_INTERRUPTED_REVISE = Object.freeze({ code: 'interrupted', message: '上次修改被中断（服务可能已重启），原图稿仍保留，可重试。' })

/** The package directory (for the request-time `ui.html` read). */
const PACKAGE_DIR = fileURLToPath(new URL('../', import.meta.url))

/** The package version, kept in one read-only place. */
const PACKAGE_VERSION = (() => {
  try {
    const parsed = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    return typeof parsed.version === 'string' && parsed.version !== '' ? parsed.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
})()

/** An error that maps directly to one JSON HTTP response. */
export class IllustrationServiceError extends Error {
  /**
   * @param {number} status - HTTP status.
   * @param {string} code - stable machine code.
   * @param {string} message - user-facing Chinese message.
   */
  constructor(status, code, message) {
    super(message)
    this.name = 'IllustrationServiceError'
    this.status = status
    this.code = code
  }
}

/**
 * @param {number} status - HTTP status.
 * @param {string} code - stable machine code.
 * @param {string} message - user-facing Chinese message.
 * @returns {never} always throws.
 */
function fail(status, code, message) {
  throw new IllustrationServiceError(status, code, message)
}

/**
 * @param {unknown} value - candidate.
 * @returns {value is Record<string, unknown>} true for a non-array object.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Read one optional Host service without letting Cordis's absent-service throw
 * escape into a request.
 * @param {object|null} ctx - plugin context, when available.
 * @param {string} name - service name.
 * @returns {any} the service, or undefined.
 */
function safeGet(ctx, name) {
  if (ctx === null || ctx === undefined || typeof ctx.get !== 'function') return undefined
  try {
    return ctx.get(name)
  } catch {
    return undefined
  }
}

/**
 * @param {unknown} value - thrown value or provider message.
 * @returns {string} a bounded, redacted message safe to return.
 */
function safeMessage(value) {
  const raw = value instanceof Error ? value.message : String(value ?? '')
  return raw
    .replace(/\b(?:sk|rk)[-_][A-Za-z0-9_-]{8,}/gu, '[已隐藏]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/giu, 'Bearer [已隐藏]')
    .replace(/((?:api[_-]?key|token|secret|authorization)\s*[:=]\s*)[^\s,;]+/giu, '$1[已隐藏]')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, MAX_FAILURE_CHARS) || '模型调用失败'
}

/**
 * Compose a short, dependency-injected service.
 *
 * Both `createIllustrationService(ctx, {desk,llm,defaultModel,...})` and
 * `createIllustrationService({desk,llm,defaultModel,...})` are accepted; the
 * latter is convenient in tests and still works without a Cordis context.
 *
 * @param {object} [ctxOrOptions] - Cordis context, or the deps object when no context is needed.
 * @param {object} [maybeOptions] - optional deps when the first argument is a context.
 * @returns {object} service methods and the prefix `handle(request,response)`.
 */
export function createIllustrationService(ctxOrOptions = {}, maybeOptions = {}) {
  const first = isRecord(ctxOrOptions) ? ctxOrOptions : {}
  const hasContext = typeof first.get === 'function'
  const ctx = hasContext ? first : null
  const options = hasContext && isRecord(maybeOptions) ? maybeOptions : first
  const packagesDir = typeof options.packagesDir === 'string' && options.packagesDir !== ''
    ? options.packagesDir
    : PACKAGE_DIR

  /**
   * Explicit deps win even when null; absent deps are read lazily from `ctx`.
   * @param {string} key - options key.
   * @param {string} service - Host service name.
   * @returns {() => any} the current dependency.
   */
  function dependency(key, service) {
    if (Object.prototype.hasOwnProperty.call(options, key)) {
      const value = options[key]
      return () => value
    }
    return () => safeGet(ctx, service)
  }

  const deskOf = dependency('desk', 'pdfdesk')
  const llmOf = dependency('llm', 'llm')
  const defaultModelOf = dependency('defaultModel', 'agentDefaultModel')
  const connectionOf = dependency('connection', 'connection')
  const clock = typeof options.clock === 'function' ? options.clock : () => Date.now()
  const requestedTtl = Number(options.trashTtlMs ?? options.ttlMs)
  const trashTtlMs = Number.isFinite(requestedTtl) && requestedTtl >= 0
    ? Math.round(requestedTtl)
    : ILLUSTRATION_TRASH_TTL_MS

  /**
   * Current epoch ms from the injectable clock (falling back to real time when
   * the injected clock throws or yields no usable number).
   * @returns {number} epoch milliseconds.
   */
  function nowMs() {
    try {
      const value = Number(clock())
      return Number.isFinite(value) && value > 0 ? Math.round(value) : Date.now()
    } catch {
      return Date.now()
    }
  }

  /**
   * Background jobs owned by this service instance. Persisted placeholders are
   * the durable source of truth across a restart; these maps only track the
   * workers that are actually running here right now.
   * @type {Map<string, object>}
   */
  const activeJobs = new Map()
  /** @type {Map<string, object>} */
  const activeByContext = new Map()

  /**
   * One chapter/kind/address is the single-flight unit: double clicks, a second
   * tab or a reopened workbench ask for the same job instead of paying twice.
   * @param {{book: string, code: string}} context - canonical chapter.
   * @param {string} kind - illustration kind.
   * @param {string} address - canonical card address ('' for mindmaps).
   * @returns {string} map key.
   */
  function contextKeyOf(context, kind, address) {
    return [context.book, context.code, kind, address].join('\u0000')
  }

  /**
   * Resolve one canonical chapter through the workbench seam.
   * @param {unknown} book - requested book id.
   * @param {unknown} code - requested chapter code.
   * @returns {Promise<{library: object, book: string, code: string, bookInfo: object, chapterInfo: object, notebook: object, source: object|null}>} the context.
   */
  async function chapterOf(book, code) {
    const desk = deskOf()
    if (desk === undefined || desk === null || typeof desk.chapterContext !== 'function') {
      fail(503, 'unavailable', '阅读插件的章节服务尚不可用')
    }
    let result
    try {
      result = await desk.chapterContext(typeof book === 'string' ? book : '', typeof code === 'string' ? code : '')
    } catch (error) {
      fail(500, 'chapter-context-failed', `读取章节失败：${safeMessage(error)}`)
    }
    if (!isRecord(result) || result.ok !== true) {
      const reason = isRecord(result) ? result : {}
      const refusal = typeof reason.code === 'string' && reason.code !== '' ? reason.code : 'unknown-chapter'
      const status = refusal === 'no-library' ? 409 : refusal === 'unknown-chapter' ? 404 : 400
      fail(status, refusal, typeof reason.message === 'string' && reason.message !== '' ? reason.message : '无法打开这一章')
    }
    const library = isRecord(result.library) ? result.library : null
    const bookInfo = isRecord(result.book) ? result.book : null
    const chapterInfo = isRecord(result.chapter) ? result.chapter : null
    const canonicalBook = bookInfo !== null && typeof bookInfo.id === 'string' ? bookInfo.id : ''
    const canonicalCode = chapterInfo !== null && typeof chapterInfo.code === 'string' ? chapterInfo.code : ''
    if (library === null || typeof library.libraryDir !== 'string' || library.libraryDir === ''
      || canonicalBook === '' || canonicalCode === '') {
      fail(500, 'chapter-context-failed', '阅读插件返回的章节信息不完整')
    }
    return {
      library,
      book: canonicalBook,
      code: canonicalCode,
      bookInfo,
      chapterInfo,
      notebook: isRecord(result.notebook) ? result.notebook : { cards: [] },
      source: isRecord(result.source) ? result.source : null,
    }
  }

  /**
   * Whether one stored figure is currently in the recycle bin.
   * @param {object|null} figure - stored figure metadata.
   * @returns {boolean} true when it carries a `deletedAt` stamp.
   */
  function isTrashed(figure) {
    return isRecord(figure) && typeof figure.deletedAt === 'number' && figure.deletedAt > 0
  }

  /**
   * @param {object} figure - a trashed figure metadata row.
   * @returns {number} epoch ms at which the row is purged.
   */
  function trashExpiresAt(figure) {
    return figure.deletedAt + trashTtlMs
  }

  /**
   * @param {string} text - literal text.
   * @returns {string} a regex-safe literal.
   */
  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  }

  /**
   * Where a figure is actually inserted in the notebook: every `figure` block
   * whose Markdown references `<id>.svg`. This is the truth for "已插入" — not
   * the figure's status — so a hidden block still counts until its block is
   * physically removed. A card may carry several figure blocks, and the same
   * figure may appear in several cards.
   * @param {object} notebook - chapter notebook from `chapterOf`.
   * @param {string} id - figure id.
   * @returns {Array<{address: string, blockId: string, title: string, cardTitle: string}>} usages.
   */
  function usedInOf(notebook, id) {
    const cards = isRecord(notebook) && Array.isArray(notebook.cards) ? notebook.cards : []
    if (!isFigureId(id)) return []
    const reference = new RegExp(`(?:^|[^A-Za-z0-9_-])${escapeRegExp(id)}\\.svg(?![A-Za-z0-9_-])`, 'u')
    const used = []
    for (const card of cards) {
      if (!isRecord(card) || typeof card.address !== 'string' || card.address.trim() === '') continue
      const blocks = Array.isArray(card.blocks) ? card.blocks : []
      for (const block of blocks) {
        if (!isRecord(block) || block.type !== 'figure') continue
        if (typeof block.text !== 'string' || !reference.test(block.text)) continue
        used.push({
          address: card.address.trim(),
          blockId: typeof block.id === 'string' ? block.id : '',
          title: typeof block.title === 'string' ? block.title : '',
          cardTitle: typeof card.title === 'string' ? card.title : '',
        })
      }
    }
    return used
  }

  /**
   * The existing notebook cards a new figure or insertion may target, in
   * notebook order. Only cards already in the notebook are listed (never source
   * addresses); pruning flags do not remove a card from this list.
   * @param {object} notebook - chapter notebook from `chapterOf`.
   * @returns {Array<{address: string, title: string, page: number, kind: string}>} targets.
   */
  function targetsOf(notebook) {
    const cards = isRecord(notebook) && Array.isArray(notebook.cards) ? notebook.cards : []
    const targets = []
    const seen = new Set()
    for (const card of cards) {
      if (!isRecord(card) || typeof card.address !== 'string') continue
      const address = card.address.trim()
      if (address === '' || seen.has(address)) continue
      seen.add(address)
      const page = Number(card.page)
      targets.push({
        address,
        title: typeof card.title === 'string' ? card.title : '',
        page: Number.isFinite(page) && page > 0 ? Math.round(page) : 0,
        kind: typeof card.kind === 'string' ? card.kind : '',
      })
    }
    return targets
  }

  /**
   * List one chapter's figures, newest first (recycled rows excluded). Each row
   * carries its live `usedIn` truth from the notebook.
   * @param {string} book - canonical book id.
   * @param {string} code - canonical chapter code.
   * @returns {Promise<object[]>} metadata rows.
   */
  async function listFigures(book, code) {
    const context = await chapterOf(book, code)
    const rows = await listChapterFigures(context)
    return rows.map(row => ({ ...row, usedIn: usedInOf(context.notebook, row.id) }))
  }

  /**
   * Read one figure including document and SVG. Recycled figures are hidden from
   * this read (`/figure` answers 404); the recycle bin lists them separately.
   * @param {string} book - canonical book id.
   * @param {string} code - canonical chapter code.
   * @param {string} id - figure id.
   * @returns {Promise<object>} the full figure.
   */
  async function readFigure(book, code, id) {
    if (!isFigureId(id)) fail(400, 'invalid-id', '图 id 不合法')
    const context = await chapterOf(book, code)
    let figure = await readStoredFigure(context.library, context.book, context.code, id)
    if (figure === null) fail(404, 'figure-not-found', '没有找到这张图')
    if (isTrashed(figure)) fail(404, 'figure-not-found', '这张图在回收站里，请先在回收站恢复')
    if (needsReconcile(figure)) {
      figure = await reconcileFigure(context, figure)
      if (figure === null) fail(404, 'figure-not-found', '没有找到这张图')
    }
    return { ...figure, usedIn: usedInOf(context.notebook, figure.id) }
  }

  /**
   * A persisted `generating` marker whose worker is not running in this
   * process was left behind by a crash/restart. The next read turns it into a
   * visible, retryable failure instead of an eternal spinner or empty result.
   * @param {object} figure - stored figure or placeholder.
   * @returns {boolean} whether this row needs reconciliation.
   */
  function needsReconcile(figure) {
    if (figure === null || activeJobs.has(figure.id)) return false
    return figure.status === 'generating' || (isRecord(figure.job) && figure.job.state === 'generating')
  }

  /**
   * Replace a stale `generating` marker with a durable failure placeholder.
   * @param {object} context - canonical chapter context.
   * @param {object} figure - stored figure or placeholder.
   * @returns {Promise<object|null>} the re-read figure.
   */
  async function reconcileFigure(context, figure) {
    if (figure.status === 'generating') {
      await failFigurePlaceholder(context.library, context.book, context.code, figure.id, JOB_INTERRUPTED_NEW).catch(() => null)
    } else if (isRecord(figure.job) && figure.job.state === 'generating') {
      await setFigureJob(context.library, context.book, context.code, figure.id, {
        ...figure.job,
        mode: figure.job.mode === 'revise' ? 'revise' : 'new',
        state: 'failed',
        finishedAt: Date.now(),
        error: JOB_INTERRUPTED_REVISE,
      }).catch(() => null)
    }
    return await readStoredFigure(context.library, context.book, context.code, figure.id)
  }

  /**
   * List a chapter and reconcile any stale job placeholders first.
   * @param {object} context - canonical chapter context.
   * @returns {Promise<object[]>} metadata rows.
   */
  async function listChapterFigures(context) {
    const rows = await listStoredFigures(context.library, context.book, context.code)
    let touched = false
    for (const row of rows) {
      if (!needsReconcile(row)) continue
      const stored = await readStoredFigure(context.library, context.book, context.code, row.id)
      if (stored === null) continue
      await reconcileFigure(context, stored)
      touched = true
    }
    return touched ? await listStoredFigures(context.library, context.book, context.code) : rows
  }

  /**
   * Public job state for one figure id (used by the workbench poll loop).
   * @param {string} book - canonical book id.
   * @param {string} code - canonical chapter code.
   * @param {string} id - figure/job id.
   * @returns {Promise<{job: object, figure: object|null}>} job and metadata.
   */
  async function getJob(book, code, id) {
    if (!isFigureId(id)) fail(400, 'invalid-id', '图 id 不合法')
    const context = await chapterOf(book, code)
    const active = activeJobs.get(id)
    if (active !== undefined && active.book === context.book && active.code === context.code) {
      return { job: jobView(active), figure: active.placeholderMeta || null }
    }
    let figure = await readStoredFigure(context.library, context.book, context.code, id)
    if (figure === null) fail(404, 'figure-not-found', '没有找到这张图')
    if (isTrashed(figure)) fail(404, 'figure-not-found', '这张图在回收站里，请先在回收站恢复')
    if (needsReconcile(figure)) {
      figure = await reconcileFigure(context, figure)
      if (figure === null) fail(404, 'figure-not-found', '没有找到这张图')
    }
    return { job: persistedJobView(figure), figure: figureMeta(figure) }
  }

  /**
   * Validate and render one document; never writes anything.
   * @param {object} doc - candidate document.
   * @returns {{verdict: {ok: boolean, errors: object[], warnings: object[]}, rendered?: object}} validation and optional render.
   */
  function checkDoc(doc) {
    let verdict
    try {
      verdict = validateIllustration(doc)
    } catch (error) {
      verdict = { ok: false, errors: [{ path: '', code: 'validator-failed', message: safeMessage(error) }], warnings: [] }
    }
    if (!isRecord(verdict)) {
      verdict = { ok: false, errors: [{ path: '', code: 'validator-failed', message: '校验器没有返回结果' }], warnings: [] }
    }
    const errors = Array.isArray(verdict.errors) ? verdict.errors : []
    const warnings = Array.isArray(verdict.warnings) ? verdict.warnings : []
    if (verdict.ok !== true) return { verdict: { ok: false, errors, warnings } }
    let rendered
    try {
      rendered = renderIllustrationSvg(doc)
    } catch (error) {
      return {
        verdict: {
          ok: false,
          errors: [{ path: '', code: 'render-failed', message: `图渲染失败：${safeMessage(error)}` }],
          warnings,
        },
      }
    }
    if (!isRecord(rendered) || typeof rendered.svg !== 'string' || rendered.svg.trim() === ''
      || !Number.isFinite(Number(rendered.width)) || Number(rendered.width) <= 0
      || !Number.isFinite(Number(rendered.height)) || Number(rendered.height) <= 0) {
      return {
        verdict: {
          ok: false,
          errors: [{ path: '', code: 'render-failed', message: '图渲染器没有返回有效 SVG' }],
          warnings,
        },
      }
    }
    return {
      verdict: { ok: true, errors, warnings },
      rendered: { svg: rendered.svg, width: Number(rendered.width), height: Number(rendered.height) },
    }
  }

  /**
   * Turn structured validation errors into a short prompt/user sentence.
   * @param {unknown} errors - validation errors.
   * @returns {string} compact text.
   */
  function errorsText(errors) {
    const all = Array.isArray(errors) ? errors : []
    const parts = all.slice(0, MAX_ERROR_LINES).map(error => {
      if (typeof error === 'string') return error
      if (!isRecord(error)) return '未知错误'
      const path = typeof error.path === 'string' && error.path !== '' ? `${error.path}：` : ''
      const message = typeof error.message === 'string' ? error.message : String(error.code ?? '不合法')
      return `${path}${message}`
    })
    const more = all.length > MAX_ERROR_LINES ? `；另有 ${all.length - MAX_ERROR_LINES} 项` : ''
    return `${parts.join('；')}${more}` || '图文档不合法'
  }

  /**
   * Read the address a document claims, if any.
   * @param {unknown} doc - document.
   * @returns {string} the address.
   */
  function scopeAddressOf(doc) {
    if (!isRecord(doc) || !isRecord(doc.scope) || typeof doc.scope.address !== 'string') return ''
    const address = doc.scope.address.trim()
    return ADDRESS.test(address) ? address : ''
  }

  /**
   * @param {unknown} value - requested status.
   * @returns {'draft'|'confirmed'|null} the status, or null when absent.
   */
  function requestedStatus(value) {
    if (value === undefined || value === null) return null
    if (value === 'draft' || value === 'confirmed') return value
    fail(400, 'invalid-status', 'status 只能是 draft 或 confirmed')
  }

  /**
   * Save a document submitted by the client, re-rendering its SVG.
   * @param {object} input - `{book,code,doc,status?}`.
   * @returns {Promise<object>} the stored figure.
   */
  async function saveFigure(input) {
    if (!isRecord(input)) fail(400, 'invalid-body', '请求体必须是 JSON 对象')
    if (!isRecord(input.doc)) fail(400, 'invalid-document', '缺少图文档（doc）')
    const status = requestedStatus(input.status)
    let doc = input.doc
    if (typeof doc.id === 'string') {
      const id = doc.id.trim()
      if (id === '') doc = { ...doc, id: newFigureId() }
      else if (id !== doc.id) doc = { ...doc, id }
    } else if (doc.id === undefined || doc.id === null) {
      doc = { ...doc, id: newFigureId() }
    }
    if (!isFigureId(doc.id)) fail(400, 'invalid-document', '图的 id 必须是以字母开头的短字符串')
    const context = await chapterOf(input.book, input.code)
    if (activeJobs.has(doc.id)) fail(409, 'job-in-progress', '这张图正在后台生成或修改，请等待任务结束后再保存')
    const existing = await readStoredFigure(context.library, context.book, context.code, doc.id)
    if (isTrashed(existing)) fail(409, 'figure-trashed', '这张图在回收站里，请先从回收站恢复再保存')
    if (existing !== null && (existing.status === 'generating'
      || (isRecord(existing.job) && existing.job.state === 'generating'))) {
      fail(409, 'job-in-progress', '这张图正在后台生成或修改，请等待任务结束后再保存')
    }
    const finalStatus = status === null ? (existing === null ? 'draft' : existing.status) : status
    const checked = checkDoc(doc)
    if (!checked.verdict.ok) fail(400, 'invalid-document', `图文档不合法：${errorsText(checked.verdict.errors)}`)
    if (checked.rendered === undefined) fail(500, 'render-failed', '图渲染失败')
    const address = scopeAddressOf(doc) || (existing === null ? '' : existing.address)
    await writeFigure(context.library, context.book, context.code, {
      id: doc.id,
      doc,
      svg: checked.rendered.svg,
      width: checked.rendered.width,
      height: checked.rendered.height,
      status: finalStatus,
      address,
    })
    const stored = await readStoredFigure(context.library, context.book, context.code, doc.id)
    if (stored === null) fail(500, 'store-failed', '图已写入但无法读回')
    return { ...stored, usedIn: usedInOf(context.notebook, stored.id) }
  }

  /**
   * Delete a figure's JSON and SVG.
   * @param {object} input - `{book,code,id}`.
   * @returns {Promise<void>} resolves after both removals were attempted.
   */
  async function removeFigure(input) {
    if (!isRecord(input)) fail(400, 'invalid-body', '请求体必须是 JSON 对象')
    if (!isFigureId(input.id)) fail(400, 'invalid-id', '图 id 不合法')
    const context = await chapterOf(input.book, input.code)
    await deleteFigure(context.library, context.book, context.code, input.id)
  }

  /**
   * Move one figure to the recycle bin: a soft delete that leaves its JSON, SVG
   * and status intact for the TTL. A figure still referenced by a notebook
   * figure block is refused (`409 used-in-note`): the client removes the blocks
   * first so a restoration cannot silently resurrect a dangling reference.
   * @param {object} input - `{book,code,id}`.
   * @returns {Promise<{figure: object, expiresAt: number}>} recycled metadata and its expiry.
   */
  async function trashFigure(input) {
    if (!isRecord(input)) fail(400, 'invalid-body', '请求体必须是 JSON 对象')
    if (!isFigureId(input.id)) fail(400, 'invalid-id', '图 id 不合法')
    const context = await chapterOf(input.book, input.code)
    const running = activeJobs.get(input.id)
    if (running !== undefined && running.book === context.book && running.code === context.code) {
      fail(409, 'job-in-progress', '这张图正在后台生成或修改，请等待任务结束后再删除')
    }
    const existing = await readStoredFigure(context.library, context.book, context.code, input.id)
    if (existing === null) fail(404, 'figure-not-found', '没有找到这张图')
    if (isTrashed(existing)) {
      // A stale recycle-bin row past its TTL is purged here too, so re-posting
      // trash can never keep an expired record alive.
      if (trashExpiresAt(existing) <= nowMs()) {
        await deleteFigure(context.library, context.book, context.code, input.id)
        fail(404, 'figure-not-found', '这张图在回收站里已过期，已自动清除')
      }
      fail(404, 'already-trashed', '这张图已经在回收站里了')
    }
    if (existing.status === 'generating' || (isRecord(existing.job) && existing.job.state === 'generating')) {
      fail(409, 'job-in-progress', '这张图正在后台生成或修改，请等待任务结束后再删除')
    }
    // The notebook snapshot comes from the fresh chapterContext above: a figure
    // that is still referenced (even by a hidden block) cannot be recycled,
    // otherwise restoring it would duplicate or dangle an insertion.
    if (usedInOf(context.notebook, input.id).length > 0) {
      fail(409, 'used-in-note', '这张图还插在笔记里，请先从笔记移除图块再删除')
    }
    const raced = activeJobs.get(input.id)
    if (raced !== undefined && raced.book === context.book && raced.code === context.code) {
      fail(409, 'job-in-progress', '这张图正在后台生成或修改，请等待任务结束后再删除')
    }
    const deletedAt = nowMs()
    let figure
    try {
      figure = await trashStoredFigure(context.library, context.book, context.code, input.id, deletedAt)
    } catch (error) {
      fail(500, 'store-failed', `无法移到回收站：${safeMessage(error)}`)
    }
    if (figure === null) fail(404, 'figure-not-found', '没有找到这张图')
    return { figure, expiresAt: deletedAt + trashTtlMs }
  }

  /**
   * Restore one recycled figure: clear `deletedAt` and keep its original id,
   * document, SVG and status (draft stays draft, confirmed stays confirmed).
   * Past the TTL the files are purged and the restore answers 410. Restoring
   * never writes the notebook — `usedIn` stays the client's truth for insertion.
   * @param {object} input - `{book,code,id}`.
   * @returns {Promise<{figure: object}>} restored metadata.
   */
  async function restoreFigure(input) {
    if (!isRecord(input)) fail(400, 'invalid-body', '请求体必须是 JSON 对象')
    if (!isFigureId(input.id)) fail(400, 'invalid-id', '图 id 不合法')
    const context = await chapterOf(input.book, input.code)
    const existing = await readStoredFigure(context.library, context.book, context.code, input.id)
    if (existing === null) fail(404, 'figure-not-found', '没有找到这张图')
    if (!isTrashed(existing)) fail(404, 'not-in-trash', '这张图不在回收站里')
    if (trashExpiresAt(existing) <= nowMs()) {
      await deleteFigure(context.library, context.book, context.code, input.id)
      fail(410, 'trash-expired', '这张图在回收站里已过期，已自动清除，无法恢复')
    }
    let figure
    try {
      figure = await restoreStoredFigure(context.library, context.book, context.code, input.id)
    } catch (error) {
      fail(500, 'store-failed', `无法恢复：${safeMessage(error)}`)
    }
    if (figure === null) fail(404, 'figure-not-found', '没有找到这张图')
    return { figure }
  }

  /**
   * The recycle bin for one chapter. Expired rows are purged (JSON + SVG) before
   * listing, so neither the items nor `trashCount` ever include stale rows.
   * @param {string} book - canonical book id.
   * @param {string} code - canonical chapter code.
   * @returns {Promise<{items: object[], ttlMs: number}>} live trash entries and the TTL.
   */
  async function listTrash(book, code) {
    const context = await chapterOf(book, code)
    const at = nowMs()
    const rows = await listStoredFigures(context.library, context.book, context.code, { includeDeleted: true })
    const items = []
    for (const row of rows) {
      if (!isTrashed(row)) continue
      const expiresAt = trashExpiresAt(row)
      if (expiresAt <= at) {
        await deleteFigure(context.library, context.book, context.code, row.id)
        continue
      }
      items.push({
        id: row.id,
        kind: row.kind,
        title: row.title,
        status: row.status,
        deletedAt: row.deletedAt,
        expiresAt,
        remainingMs: expiresAt - at,
      })
    }
    items.sort((left, right) => right.deletedAt - left.deletedAt || left.id.localeCompare(right.id))
    return { items, ttlMs: trashTtlMs }
  }

  /**
   * Count (and purge) expired recycle-bin rows for the gallery payload.
   * @param {object} context - canonical chapter context.
   * @returns {Promise<number>} live recycled rows.
   */
  async function liveTrashCount(context) {
    const at = nowMs()
    const rows = await listStoredFigures(context.library, context.book, context.code, { includeDeleted: true })
    let count = 0
    for (const row of rows) {
      if (!isTrashed(row)) continue
      if (trashExpiresAt(row) <= at) {
        await deleteFigure(context.library, context.book, context.code, row.id)
        continue
      }
      count += 1
    }
    return count
  }

  /**
   * The `/figures` payload pieces: active rows with their live `usedIn`, the
   * existing notebook cards available as targets, and the live recycle count.
   * Expired trash is purged as a side effect so `trashCount` never counts it.
   * @param {string} book - canonical book id.
   * @param {string} code - canonical chapter code.
   * @returns {Promise<{items: object[], targets: object[], trashCount: number}>} gallery data.
   */
  async function galleryOf(book, code) {
    const context = await chapterOf(book, code)
    const rows = await listChapterFigures(context)
    const trashCount = await liveTrashCount(context)
    return {
      items: rows.map(row => ({ ...row, usedIn: usedInOf(context.notebook, row.id) })),
      targets: targetsOf(context.notebook),
      trashCount,
    }
  }

  /**
   * Validate a revision source, object or stored id.
   * @param {object} context - canonical chapter context.
   * @param {unknown} raw - `current` from the request.
   * @returns {Promise<object|null>} a valid current document.
   */
  async function currentDocOf(context, raw) {
    if (raw === undefined || raw === null || raw === '') return null
    let current
    if (typeof raw === 'string') {
      if (!isFigureId(raw)) fail(400, 'invalid-current', '当前图的 id 不合法')
      const stored = await readStoredFigure(context.library, context.book, context.code, raw)
      if (stored === null || isTrashed(stored)) fail(404, 'figure-not-found', '要修改的图已经不存在')
      current = stored.doc
    } else if (isRecord(raw)) {
      current = raw
    } else {
      fail(400, 'invalid-current', 'current 必须是当前图文档或其 id')
    }
    if (!isRecord(current)) fail(400, 'invalid-current', '当前图文档不合法')
    let id = ''
    if (typeof current.id === 'string') id = current.id.trim()
    if (!isFigureId(id)) fail(400, 'invalid-current', '当前图缺少合法的 id')
    if (id !== current.id) current = { ...current, id }
    const verdict = checkDoc(current).verdict
    if (verdict.ok !== true) fail(400, 'invalid-current', `当前图文档不合法：${errorsText(verdict.errors)}`)
    let serialized
    try {
      serialized = JSON.stringify(current)
    } catch {
      fail(400, 'invalid-current', '当前图文档无法序列化')
    }
    if (serialized.length > MAX_CURRENT_CHARS) {
      fail(413, 'too-large', '当前图文档过大，无法作为修改依据')
    }
    return current
  }

  /**
   * One compact block line.
   * @param {unknown} raw - stored block.
   * @returns {string} readable text, or ''.
   */
  function blockLine(raw) {
    if (!isRecord(raw) || raw.type === 'figure') return ''
    const parts = []
    if (typeof raw.title === 'string' && raw.title.trim() !== '') parts.push(raw.title.replace(/\s+/gu, ' ').trim())
    if (typeof raw.text === 'string' && raw.text.trim() !== '') parts.push(raw.text.replace(/\s+/gu, ' ').trim())
    if (isRecord(raw.fields)) {
      for (const [key, value] of Object.entries(raw.fields)) {
        if (typeof value === 'string' && value.trim() !== '') {
          parts.push(`${key}: ${value.replace(/\s+/gu, ' ').trim()}`)
        }
      }
    }
    const joined = parts.join(' | ').slice(0, MAX_BLOCK_TEXT)
    if (joined === '') return ''
    const type = typeof raw.type === 'string' ? raw.type : 'block'
    const intent = typeof raw.intent === 'string' && raw.intent !== '' ? `/${raw.intent}` : ''
    return `  [${type}${intent}] ${joined}`
  }

  /**
   * One card's compact text.
   * @param {unknown} raw - stored card.
   * @returns {string} readable card text, or ''.
   */
  function cardBlock(raw) {
    if (!isRecord(raw) || typeof raw.address !== 'string' || raw.address === '') return ''
    const lines = []
    const blocks = Array.isArray(raw.blocks) ? raw.blocks : []
    for (const block of blocks) {
      if (lines.length >= MAX_BLOCKS_PER_CARD) break
      const line = blockLine(block)
      if (line !== '') lines.push(line)
    }
    if (lines.length === 0) return ''
    const kind = typeof raw.kind === 'string' && raw.kind !== '' ? `（${raw.kind}）` : ''
    const title = typeof raw.title === 'string' && raw.title.trim() !== ''
      ? ` · ${raw.title.replace(/\s+/gu, ' ').trim()}`
      : ''
    return `卡片 ${raw.address}${kind}${title}\n${lines.join('\n')}`
  }

  /**
   * Build the bounded notes/card context for one prompt.
   * @param {object} context - canonical chapter context.
   * @param {string} kind - illustration kind.
   * @param {string} address - target card address.
   * @returns {{text: string, omittedCards: number}} the context and omitted count.
   */
  function notesContext(context, kind, address) {
    const cards = Array.isArray(context.notebook.cards) ? context.notebook.cards : []
    const candidates = kind === 'mindmap'
      ? cards
      : cards.filter(card => isRecord(card) && card.address === address)
    if (candidates.length === 0) return { text: '', omittedCards: 0 }
    const parts = []
    let total = 0
    let omitted = 0
    let considered = 0
    for (const card of candidates) {
      if (considered >= MAX_CARDS) {
        omitted += 1
        continue
      }
      considered += 1
      const text = cardBlock(card)
      if (text === '') continue
      const separator = parts.length === 0 ? '' : '\n\n'
      const remaining = MAX_NOTES_CHARS - total - separator.length
      if (remaining <= 0) {
        omitted += 1
        continue
      }
      if (text.length > remaining) {
        parts.push(`${text.slice(0, Math.max(0, remaining - 22)).trimEnd()}\n…（卡片过长，已截断）`)
        total = MAX_NOTES_CHARS
        omitted += 1
        continue
      }
      parts.push(text)
      total += separator.length + text.length
    }
    const more = omitted > 0 ? `\n\n（另有 ${omitted} 张/段笔记因长度上限未列出）` : ''
    return { text: `${parts.join('\n\n')}${more}`.slice(0, MAX_NOTES_CHARS + 80), omittedCards: omitted }
  }

  /**
   * The main generation prompt. The renderer guide owns the document schema.
   * @param {object} input - all prompt parts.
   * @returns {string} a single user message.
   */
  function generationPrompt(input) {
    const { context, kind, guide, notes, instruction, currentDoc, id, address } = input
    const lines = [
      '你是帮助数学读者梳理结构图的助手。只输出一个符合下面格式的 JSON 对象，不要 Markdown 代码围栏，不要解释，不要输出 SVG 或任何绘图代码。',
      `顶层字段：schema 必须是 ${JSON.stringify(ILLUSTRATION_SCHEMA_VERSION)}；kind 必须是 ${JSON.stringify(kind)}；id 必须是 ${JSON.stringify(id)}。`,
    ]
    if (kind === 'mindmap') {
      lines.push(`scope 必须是 ${JSON.stringify({ level: 'chapter', book: context.book, chapter: context.code })}。`)
    } else {
      lines.push(`scope 必须是 ${JSON.stringify({ level: 'card', book: context.book, chapter: context.code, address })}。`)
    }
    lines.push('标签（label）和推理依据（rule）可以写短中文，并鼓励把真正的数学式写成标准 KaTeX：行内公式用 $…$（如 "设 $f:P\\to\\mathbb{R}$"），独立公式用 $$…$$（如 "$$F(y)=\\int_a^b f(x,y)\\,dx$$"）；上下标必须用花括号（$x^{2}$、$\\int_c^{\\tilde{\\omega}}$），不要用 Unicode 字符拼凑上下标或积分限。不要把裸 TeX（没有 $ 包裹的反斜杠命令）写进文字；字面美元符号写 \\$。公式要能被 KaTeX 解析；始终以 trust:false 渲染，禁止 \\href、\\url、\\includegraphics、\\htmlClass、\\htmlId、\\htmlStyle、\\htmlData 等需要信任的命令，也不要写 Markdown、HTML、自定义宏或 \\begin{document}。title 用纯文本，不要放 $…$。每条标签最多 120 字，短而可读，并忠实于笔记内容。')
    lines.push(`【格式说明：${kind}】\n${guide}`)
    if (currentDoc !== null) {
      lines.push('这是修改任务。请在 current 的基础上按本次要求做最小必要修改，保留 id、kind、schema，并保证所有引用仍然自洽。')
      lines.push(`【current 图文档】\n${JSON.stringify(currentDoc)}`)
    } else {
      lines.push(`这是新建任务。id 已确定为 ${id}，请在输出中使用它。`)
    }
    if (notes !== '') {
      lines.push(`【笔记材料${kind === 'mindmap' ? '（本章笔记卡片）' : `（目标卡片 ${address}）`}】\n${notes}`)
    }
    if (instruction !== '') lines.push(`【本次要求】\n${instruction}`)
    lines.push('只返回一个完整、可被 JSON.parse 解析的 JSON 对象；不要有多余文字。')
    return lines.join('\n\n')
  }

  /**
   * @param {string} prompt - current prompt.
   * @param {string} problem - what the last output got wrong.
   * @returns {string} the one retry prompt.
   */
  function retryPrompt(prompt, problem) {
    return `${prompt}\n\n【上一次输出未通过校验，请修正后重新输出】\n${problem}\n请直接输出修正后的完整 JSON 对象，不要解释，不要重复上一次的错误。`
  }

  /**
   * Choose the strongest advertised reasoning effort no higher than `high`.
   * Unsupported effort ids are never sent.
   * @param {unknown} info - `llm.resolveModelInfo` result.
   * @returns {string|undefined} an advertised id, or undefined.
   */
  function cappedReasoningEffort(info) {
    const efforts = isRecord(info) && isRecord(info.reasoning) && Array.isArray(info.reasoning.efforts)
      ? info.reasoning.efforts
      : []
    for (const wanted of REASONING_ORDER) {
      const hit = efforts.find(item => isRecord(item) && String(item.id ?? '').toLowerCase() === wanted)
      if (hit !== undefined && typeof hit.id === 'string' && hit.id !== '') return hit.id
    }
    return undefined
  }

  /**
   * Read one model reply from `llm.stream`, following the same chunk contract
   * as the workbench translation calls.
   * @param {object} input - provider/model, prompt, routing id, and effort.
   * @returns {Promise<string>} concatenated text.
   */
  async function askModel(input) {
    let output = ''
    try {
      for await (const chunk of input.llm.stream({
        provider: input.provider,
        model: input.model,
        messages: [{ role: 'user', content: [{ type: 'text', text: input.prompt }] }],
        temperature: 0.2,
        ...(input.reasoningEffort === undefined ? {} : { reasoningEffort: input.reasoningEffort }),
        sessionId: input.routingId,
      })) {
        if (!isRecord(chunk)) continue
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
          output += chunk.text
          if (output.length > MAX_RESPONSE_CHARS) fail(502, 'model-failed', '模型返回内容过长，无法生成图')
          continue
        }
        if (chunk.type !== 'finish') continue
        const reason = isRecord(chunk.reason) ? chunk.reason : {}
        const kind = String(reason.kind ?? '')
        if (kind === 'error' || kind === 'aborted') {
          const failure = isRecord(reason.failure) ? reason.failure : {}
          const message = typeof failure.message === 'string' && failure.message !== '' ? failure.message : '模型调用中断'
          fail(502, 'model-failed', `模型调用失败：${safeMessage(message)}`)
        }
      }
    } catch (error) {
      if (error instanceof IllustrationServiceError) throw error
      fail(502, 'model-failed', `模型调用失败：${safeMessage(error)}`)
    }
    return output
  }

  /**
   * The model a generation request's `choice` pins. The shape is the workbench's
   * AI choice: `{mode:'follow'}` follows the deployment default and
   * `{mode:'pinned',provider,model}` pins one model when both fields are
   * non-empty. Missing/malformed/incomplete choices fall back to the default.
   * @param {unknown} value - request `choice`.
   * @returns {{provider: string, model: string}|null} pinned selection, or null.
   */
  function pinnedSelectionOf(value) {
    if (!isRecord(value) || value.mode !== 'pinned') return null
    const provider = typeof value.provider === 'string' ? value.provider.trim() : ''
    const model = typeof value.model === 'string' ? value.model.trim() : ''
    if (provider === '' || model === '') return null
    return { provider, model }
  }

  /**
   * Validate one generation/revision request and resolve everything needed to
   * run it: trusted chapter context, bounded notes, and the selected model.
   * No model call and no write happen here, so both the synchronous legacy path
   * and the background job path share one contract.
   * @param {object} raw - `{book,code,kind,address?,instruction?,current?,retryOf?,choice?}`.
   * @returns {Promise<object>} the resolved generation input.
   */
  async function resolveGeneration(raw) {
    if (!isRecord(raw)) fail(400, 'invalid-body', '请求体必须是 JSON 对象')
    const kind = typeof raw.kind === 'string' ? raw.kind : ''
    if (!ILLUSTRATION_KINDS.includes(kind)) {
      fail(400, 'invalid-kind', 'kind 只能是 argument、commutative 或 mindmap')
    }
    let instruction = typeof raw.instruction === 'string' ? raw.instruction.trim() : ''
    if (instruction.length > MAX_INSTRUCTION_CHARS) {
      fail(413, 'too-large', `补充说明最长 ${MAX_INSTRUCTION_CHARS} 字`)
    }
    let address = typeof raw.address === 'string' ? raw.address.trim() : ''
    if (address !== '' && !ADDRESS.test(address)) fail(400, 'invalid-address', '地址不合法')
    if (kind === 'mindmap') address = ''

    const context = await chapterOf(raw.book, raw.code)
    const current = await currentDocOf(context, raw.current)
    if (current !== null) {
      // A figure in the recycle bin cannot be revised: only an explicit restore
      // brings it back, and a revision must never silently un-delete it.
      const storedCurrent = await readStoredFigure(context.library, context.book, context.code, current.id)
      if (storedCurrent !== null && isTrashed(storedCurrent)) {
        fail(404, 'figure-not-found', '要修改的图已经不存在')
      }
    }
    if (current !== null && current.kind !== kind) {
      fail(400, 'kind-mismatch', '修改现有图时不能更改图类型')
    }
    if (kind !== 'mindmap' && address === '') address = scopeAddressOf(current)
    if (kind !== 'mindmap' && address === '') {
      fail(400, 'invalid-address', '生成论证图或交换图需要指定条目地址（address）')
    }

    const notes = notesContext(context, kind, address)
    const meaningful = notes.text.trim() !== '' || instruction !== '' || current !== null
    if (!meaningful) {
      fail(400, 'no-input', '目标卡片没有可用的笔记内容；请先写一些笔记，或补充本次要求')
    }

    const llm = llmOf()
    if (llm === undefined || llm === null || typeof llm.stream !== 'function') {
      fail(503, 'no-model', '模型服务尚未就绪，请稍后再试')
    }
    // An explicit pinned choice wins for this request only; everything else
    // (follow, missing, malformed or incomplete) uses the live DSH default.
    // The global default is only read, never written.
    let selection = pinnedSelectionOf(raw.choice)
    if (selection === null) {
      try {
        const defaultModel = defaultModelOf()
        selection = defaultModel !== undefined && defaultModel !== null
          && typeof defaultModel.currentSelection === 'function'
          ? defaultModel.currentSelection()
          : null
      } catch (error) {
        fail(503, 'no-model', `无法读取当前默认模型：${safeMessage(error)}`)
      }
      if (!isRecord(selection) || typeof selection.provider !== 'string' || selection.provider === ''
        || typeof selection.model !== 'string' || selection.model === '') {
        fail(503, 'no-model', '没有可用的默认模型，请先在设置中选择模型')
      }
    }
    selection = { provider: selection.provider, model: selection.model }
    let info = null
    if (typeof llm.resolveModelInfo === 'function') {
      try {
        info = await llm.resolveModelInfo(selection.provider, selection.model)
      } catch {
        info = null
      }
    }
    const reasoningEffort = cappedReasoningEffort(info)
    const routingId = `session-math-figure-${randomUUID()}`
    let guide = ''
    try {
      guide = illustrationPromptGuide(kind)
    } catch (error) {
      fail(500, 'guide-failed', `图格式说明不可用：${safeMessage(error)}`)
    }
    if (typeof guide !== 'string' || guide.trim() === '') fail(500, 'guide-failed', '图格式说明为空')
    return { kind, instruction, address, context, current, notes, llm, selection, reasoningEffort, routingId, guide }
  }

  /**
   * Run the existing generate → validate → one retry → write SVG/draft logic
   * for a resolved input under a fixed figure id. Identity and scope always
   * come from the trusted request, never from the model.
   * @param {object} input - resolved generation input.
   * @param {string} id - figure id to write.
   * @returns {Promise<object>} the stored figure.
   */
  async function runGeneration(input, id) {
    const { kind, instruction, address, context, current, notes, llm, selection, reasoningEffort, routingId, guide } = input
    let prompt = generationPrompt({
      context,
      kind,
      guide,
      notes: notes.text,
      instruction,
      currentDoc: current,
      id,
      address,
    })
    let lastProblem = ''
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const rawText = await askModel({
        llm,
        provider: selection.provider,
        model: selection.model,
        prompt,
        reasoningEffort,
        routingId,
      })
      const parsed = parseIllustrationJson(rawText)
      if (!parsed.ok) {
        lastProblem = parsed.error
      } else {
        // Identity and scope come from the trusted request, never from the
        // model. The guide shows the exact shape, but an echoed example
        // placeholder (book-id/c01) must not turn a correct diagram into a
        // validation failure — nor let a generated doc claim another card.
        const candidate = {
          ...parsed.doc,
          id,
          kind,
          scope: kind === 'mindmap'
            ? { level: 'chapter', book: context.book, chapter: context.code }
            : { level: 'card', book: context.book, chapter: context.code, address },
        }
        const checked = checkDoc(candidate)
        if (checked.verdict.ok && checked.rendered !== undefined) {
          const savedAddress = kind === 'mindmap' ? '' : (address || scopeAddressOf(candidate) || scopeAddressOf(current))
          const saved = await writeFigure(context.library, context.book, context.code, {
            id,
            doc: candidate,
            svg: checked.rendered.svg,
            width: checked.rendered.width,
            height: checked.rendered.height,
            status: 'draft',
            address: savedAddress,
          })
          return { ...saved, usedIn: usedInOf(context.notebook, id) }
        }
        lastProblem = errorsText(checked.verdict.errors)
      }
      if (attempt === 0) prompt = retryPrompt(prompt, lastProblem)
    }
    fail(422, 'invalid-document', `模型两次生成的图文档都未通过校验：${lastProblem}`)
  }

  /**
   * Generate one draft document synchronously and store it with its SVG.
   * Kept as the legacy synchronous contract (`mode: 'sync'` on the route and
   * the exported service method).
   * @param {object} raw - `{book,code,kind,address?,instruction?,current?,choice?}`.
   * @returns {Promise<object>} the stored figure.
   */
  async function generateFigure(raw) {
    const input = await resolveGeneration(raw)
    const id = input.current !== null ? input.current.id : newFigureId()
    return await runGeneration(input, id)
  }

  /**
   * Public metadata of one active job.
   * @param {object} job - internal job object.
   * @returns {object} JSON-serializable job view.
   */
  function jobView(job) {
    return {
      id: job.id,
      jobId: job.id,
      figureId: job.id,
      state: job.state,
      mode: job.mode,
      kind: job.kind,
      address: job.address,
      book: job.book,
      code: job.code,
      startedAt: job.startedAt,
      ...(typeof job.provider === 'string' && job.provider !== ''
        && typeof job.model === 'string' && job.model !== ''
        ? { model: { provider: job.provider, model: job.model } }
        : {}),
      ...(typeof job.finishedAt === 'number' && job.finishedAt > 0 ? { finishedAt: job.finishedAt } : {}),
      ...(isRecord(job.error) ? { error: job.error } : {}),
      ...(job.mode === 'revise' && typeof job.instruction === 'string' && job.instruction !== ''
        ? { instruction: job.instruction }
        : {}),
    }
  }

  /**
   * Job view derived from a persisted row (used by `GET /job`).
   * @param {object} figure - stored figure or placeholder.
   * @returns {object} JSON-serializable job view.
   */
  function persistedJobView(figure) {
    const base = {
      id: figure.id,
      jobId: figure.id,
      figureId: figure.id,
      kind: figure.kind,
      address: figure.address || '',
      book: figure.book,
      code: figure.code,
    }
    const startedAt = Number(figure.createdAt) || Number(figure.updatedAt) || Date.now()
    if (figure.status === 'generating') {
      return { ...base, state: 'generating', mode: 'new', startedAt }
    }
    if (isRecord(figure.job) && figure.job.state === 'generating') {
      return {
        ...base,
        state: 'generating',
        mode: figure.job.mode === 'revise' ? 'revise' : 'new',
        startedAt: Number(figure.job.startedAt) || startedAt,
        ...(typeof figure.job.instruction === 'string' && figure.job.instruction !== ''
          ? { instruction: figure.job.instruction }
          : {}),
      }
    }
    if (figure.status === 'failed') {
      return {
        ...base,
        state: 'failed',
        mode: 'new',
        startedAt,
        ...(Number(figure.updatedAt) > 0 ? { finishedAt: Number(figure.updatedAt) } : {}),
        error: isRecord(figure.error) ? figure.error : { code: 'failed', message: '生成失败，请重试。' },
      }
    }
    if (isRecord(figure.job) && figure.job.state === 'failed') {
      return {
        ...base,
        state: 'failed',
        mode: figure.job.mode === 'revise' ? 'revise' : 'new',
        startedAt: Number(figure.job.startedAt) || startedAt,
        ...(Number(figure.job.finishedAt) > 0 ? { finishedAt: Number(figure.job.finishedAt) } : {}),
        error: isRecord(figure.job.error) ? figure.job.error : { code: 'failed', message: '修改失败，请重试。' },
        ...(typeof figure.job.instruction === 'string' && figure.job.instruction !== ''
          ? { instruction: figure.job.instruction }
          : {}),
      }
    }
    return {
      ...base,
      state: 'done',
      mode: 'new',
      startedAt,
      ...(Number(figure.updatedAt) > 0 ? { finishedAt: Number(figure.updatedAt) } : {}),
    }
  }

  /**
   * Bound one thrown background error into the persisted failure shape.
   * @param {unknown} error - thrown error.
   * @returns {{code: string, message: string}} failure details.
   */
  function jobFailureOf(error) {
    if (error instanceof IllustrationServiceError) {
      return { code: error.code, message: String(error.message).slice(0, 600) }
    }
    return { code: 'internal-error', message: '生成任务失败，请稍后重试' }
  }

  /**
   * Start one background job (or return the already-running job for the same
   * context). Validation/model-resolution errors still fail the POST directly;
   * once accepted, all model/validation/save work runs detached from the HTTP
   * response and its result or failure is persisted.
   *
   * @param {object} raw - `{book,code,kind,address?,instruction?,current?,retryOf?,choice?}`.
   * @returns {Promise<{job: object, figure: object|null, deduplicated: boolean}>} accepted job.
   */
  async function startGenerateJob(raw) {
    const input = await resolveGeneration(raw)
    const { context, kind, address, instruction, current } = input
    const key = contextKeyOf(context, kind, address)
    const running = activeByContext.get(key)
    if (running !== undefined) {
      return { job: jobView(running), figure: running.placeholderMeta || null, deduplicated: true }
    }
    if (activeByContext.size >= ILLUSTRATION_MAX_JOBS) {
      fail(429, 'too-many-jobs', '同时生成的任务太多，请等前面的图生成完再试')
    }

    const mode = current !== null ? 'revise' : 'new'
    let id = ''
    if (mode === 'revise') {
      id = current.id
    } else {
      const rows = await listChapterFigures(context)
      const raced = activeByContext.get(key)
      if (raced !== undefined) {
        return { job: jobView(raced), figure: raced.placeholderMeta || null, deduplicated: true }
      }
      if (activeByContext.size >= ILLUSTRATION_MAX_JOBS) {
        fail(429, 'too-many-jobs', '同时生成的任务太多，请等前面的图生成完再试')
      }
      const retryRaw = raw.retryOf
      const retryOf = typeof retryRaw === 'string' ? retryRaw.trim() : ''
      if (retryRaw !== undefined && retryRaw !== null && retryRaw !== '' && typeof retryRaw !== 'string') {
        fail(400, 'invalid-retry', '要重试的图 id 不合法')
      }
      if (retryOf !== '') {
        if (!isFigureId(retryOf)) fail(400, 'invalid-retry', '要重试的图 id 不合法')
        const row = rows.find(item => item.id === retryOf)
        if (row === undefined) fail(404, 'figure-not-found', '要重试的图稿不存在')
        const rowAddress = kind === 'mindmap' ? '' : (typeof row.address === 'string' ? row.address : '')
        if (row.status !== 'failed' || row.kind !== kind || rowAddress !== address) {
          fail(400, 'invalid-retry', '只能重试同一上下文里生成失败的任务')
        }
        id = retryOf
      } else {
        const failed = rows.find(item => item.status === 'failed' && item.kind === kind
          && (kind === 'mindmap' || (item.address || '') === address))
        id = failed === undefined ? newFigureId() : failed.id
      }
    }

    const raced = activeByContext.get(key)
    if (raced !== undefined) {
      return { job: jobView(raced), figure: raced.placeholderMeta || null, deduplicated: true }
    }
    const sameFigure = activeJobs.get(id)
    if (sameFigure !== undefined) {
      return { job: jobView(sameFigure), figure: sameFigure.placeholderMeta || null, deduplicated: true }
    }
    if (activeByContext.size >= ILLUSTRATION_MAX_JOBS) {
      fail(429, 'too-many-jobs', '同时生成的任务太多，请等前面的图生成完再试')
    }

    const now = Date.now()
    const job = {
      id,
      mode,
      kind,
      address,
      book: context.book,
      code: context.code,
      startedAt: now,
      state: 'generating',
      instruction: mode === 'revise' ? instruction : '',
      // The resolved model of this job, kept in memory only (and mirrored in
      // the active job view). The deployment default is never changed.
      provider: input.selection.provider,
      model: input.selection.model,
      key,
      placeholderMeta: null,
    }
    // Reserve synchronously before awaiting the placeholder write so that a
    // concurrent duplicate can only attach to this job, never start another.
    activeByContext.set(key, job)
    activeJobs.set(id, job)
    try {
      if (mode === 'revise') {
        const stored = await readStoredFigure(context.library, context.book, context.code, id)
        if (stored !== null) {
          job.placeholderMeta = await setFigureJob(context.library, context.book, context.code, id, {
            mode: 'revise',
            state: 'generating',
            startedAt: now,
            instruction,
          })
        }
      } else {
        job.placeholderMeta = await writeFigurePlaceholder(context.library, context.book, context.code, {
          id,
          kind,
          title: '',
          address,
          status: 'generating',
          createdAt: now,
          updatedAt: now,
        })
      }
    } catch (error) {
      if (activeByContext.get(key) === job) activeByContext.delete(key)
      if (activeJobs.get(id) === job) activeJobs.delete(id)
      if (error instanceof IllustrationServiceError) throw error
      fail(500, 'job-start-failed', `无法创建生成任务：${safeMessage(error)}`)
    }
    void runJob(job, input)
    return { job: jobView(job), figure: job.placeholderMeta, deduplicated: false }
  }

  /**
   * Detached worker for one accepted job. Never rejects: success writes the
   * draft/updated figure, failure writes a durable failed placeholder (new
   * generation) or failed job metadata while preserving the previous figure
   * (revision), then the job always leaves the active maps.
   * @param {object} job - internal job object.
   * @param {object} input - resolved generation input.
   * @returns {Promise<void>} resolves when done/failed state is persisted.
   */
  async function runJob(job, input) {
    const context = input.context
    try {
      const figure = await runGeneration(input, job.id)
      job.state = 'done'
      job.finishedAt = Date.now()
      job.figure = figure
    } catch (error) {
      const failure = jobFailureOf(error)
      const finishedAt = Date.now()
      // Persist before publishing the failed state: a poll that observes
      // `failed` must also see the failed row/figure metadata on disk.
      try {
        if (job.mode === 'revise') {
          const stored = await readStoredFigure(context.library, context.book, context.code, job.id)
          if (stored !== null && (stored.status === 'draft' || stored.status === 'confirmed')) {
            job.placeholderMeta = await setFigureJob(context.library, context.book, context.code, job.id, {
              mode: 'revise',
              state: 'failed',
              startedAt: job.startedAt,
              finishedAt,
              error: failure,
              instruction: job.instruction,
            })
          }
        } else {
          job.placeholderMeta = await writeFigurePlaceholder(context.library, context.book, context.code, {
            id: job.id,
            kind: job.kind,
            address: job.address,
            status: 'failed',
            error: failure,
            createdAt: job.startedAt,
            updatedAt: finishedAt,
          })
        }
      } catch {
        // The in-memory job view still reports this failure right now; if the
        // disk write failed too, the next read turns the generating marker into
        // an interrupted failure instead of an empty result.
      }
      job.state = 'failed'
      job.finishedAt = finishedAt
      job.error = failure
    } finally {
      if (activeByContext.get(job.key) === job) activeByContext.delete(job.key)
      if (activeJobs.get(job.id) === job) activeJobs.delete(job.id)
    }
  }

  /**
   * Send one JSON response with no-store caching.
   * @param {object} response - Node ServerResponse.
   * @param {number} status - HTTP status.
   * @param {unknown} payload - JSON-serializable body.
   * @returns {void}
   */
  function sendJson(response, status, payload) {
    if (response.writableEnded || response.destroyed) return
    const body = JSON.stringify(payload)
    response.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': String(Buffer.byteLength(body)),
    })
    response.end(body)
  }

  /**
   * @param {object} response - Node ServerResponse.
   * @param {number} status - HTTP status.
   * @param {string} text - plain text.
   * @returns {void}
   */
  function sendText(response, status, text) {
    if (response.writableEnded || response.destroyed) return
    response.writeHead(status, {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': String(Buffer.byteLength(text)),
    })
    response.end(text)
  }

  /**
   * @param {object} response - Node ServerResponse.
   * @param {unknown} error - thrown error.
   * @returns {void}
   */
  function sendError(response, error) {
    if (error instanceof IllustrationServiceError) {
      sendJson(response, error.status, { ok: false, error: { code: error.code, message: error.message } })
      return
    }
    sendJson(response, 500, { ok: false, error: { code: 'internal-error', message: '服务内部错误，请稍后重试' } })
  }

  /**
   * @param {object} request - Node IncomingMessage.
   * @returns {boolean} whether the connection is local.
   */
  function isLoopbackRequest(request) {
    const address = String(request?.socket?.remoteAddress ?? request?.remoteAddress ?? '')
    if (address === '') return true
    return LOOPBACK.has(address) || address.startsWith('127.') || address.startsWith('::ffff:127.')
  }

  /**
   * @param {object} request - Node IncomingMessage.
   * @returns {boolean} whether a present Origin matches Host.
   */
  function isSameOriginRequest(request) {
    const headers = isRecord(request?.headers) ? request.headers : {}
    const origin = typeof headers.origin === 'string' ? headers.origin : ''
    if (origin === '') return true
    const host = typeof headers.host === 'string' ? headers.host : ''
    if (host === '') return false
    try {
      return new URL(origin).host === host
    } catch {
      return false
    }
  }

  /**
   * Read a bounded JSON object body.
   * @param {object} request - Node IncomingMessage.
   * @returns {Promise<Record<string, unknown>>} parsed object.
   */
  async function readBody(request) {
    const chunks = []
    let size = 0
    try {
      for await (const chunk of request) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        size += buffer.length
        if (size > ILLUSTRATION_BODY_LIMIT) fail(413, 'too-large', '请求体过大')
        chunks.push(buffer)
      }
    } catch (error) {
      if (error instanceof IllustrationServiceError) throw error
      fail(400, 'invalid-body', '请求体读取失败')
    }
    let parsed
    try {
      parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      fail(400, 'invalid-body', '请求体不是合法 JSON')
    }
    if (!isRecord(parsed)) fail(400, 'invalid-body', '请求体必须是 JSON 对象')
    return parsed
  }

  /**
   * @param {object} response - Node ServerResponse.
   * @param {string} method - actual method.
   * @param {string} wanted - accepted method.
   * @returns {boolean} whether the method is accepted (answers 405 otherwise).
   */
  function allowsMethod(response, method, wanted) {
    if (method === wanted) return true
    sendJson(response, 405, {
      ok: false,
      error: { code: 'method-not-allowed', message: `这个接口只接受 ${wanted}` },
    })
    return false
  }

  /**
   * The route now accepts jobs by default. Old callers can keep the previous
   * synchronous response (HTTP 200 `{ok:true, figure}`) by asking for it:
   * `mode: 'sync'` in the body, `?mode=sync` / `?wait=1` / `?sync=1`, or a
   * `Prefer: wait=…` header. No marker means the new 202 job contract.
   * @param {object} request - Node IncomingMessage.
   * @param {URL} url - parsed request URL.
   * @param {unknown} body - parsed JSON body.
   * @returns {boolean} whether to run the legacy synchronous path.
   */
  function wantsSyncGeneration(request, url, body) {
    if (isRecord(body) && body.mode === 'sync') return true
    for (const key of ['mode', 'sync']) {
      if (url.searchParams.get(key) === 'sync' || url.searchParams.get(key) === '1') return true
    }
    if (url.searchParams.get('wait') === '1') return true
    const headers = isRecord(request?.headers) ? request.headers : {}
    const prefer = typeof headers.prefer === 'string' ? headers.prefer.toLowerCase() : ''
    return prefer.split(',').some(part => part.trim().startsWith('wait'))
  }

  /**
   * Prefix handler. When wired via `webServer`, `request.url` is still the full
   * `/math-figure/...` path; trailing slashes are ignored.
   * @param {object} request - Node IncomingMessage.
   * @param {object} response - Node ServerResponse.
   * @returns {Promise<void>} resolves after the response ends.
   */
  async function handle(request, response) {
    try {
      const connection = connectionOf()
      if (connection !== undefined && connection !== null && typeof connection.requestRejection === 'function') {
        const rejection = connection.requestRejection(request)
        if (rejection !== undefined) {
          response.statusCode = rejection
          response.end()
          return
        }
      }
      if (!isLoopbackRequest(request)) {
        sendJson(response, 403, { ok: false, error: { code: 'forbidden', message: '只接受本机请求' } })
        return
      }
      const url = new URL(typeof request.url === 'string' ? request.url : '/', 'http://localhost')
      const path = url.pathname.replace(/\/+$/u, '')
      const method = String(request.method ?? 'GET').toUpperCase()
      const base = ILLUSTRATION_PREFIX

      if (path === `${base}/health`) {
        if (!allowsMethod(response, method, 'GET')) return
        sendJson(response, 200, { ok: true, version: PACKAGE_VERSION })
        return
      }
      if (path === `${base}/ui`) {
        if (!allowsMethod(response, method, 'GET')) return
        let html
        try {
          html = await readFile(join(packagesDir, 'ui.html'), 'utf8')
        } catch {
          sendText(response, 404, '没有找到界面文件 ui.html\n')
          return
        }
        if (response.writableEnded || response.destroyed) return
        response.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'content-length': String(Buffer.byteLength(html)),
        })
        response.end(html)
        return
      }
      if (path === `${base}/figures`) {
        if (!allowsMethod(response, method, 'GET')) return
        const gallery = await galleryOf(url.searchParams.get('book') ?? '', url.searchParams.get('code') ?? '')
        sendJson(response, 200, {
          ok: true,
          items: gallery.items,
          targets: gallery.targets,
          trashCount: gallery.trashCount,
        })
        return
      }
      if (path === `${base}/trash`) {
        if (method === 'GET') {
          const listing = await listTrash(url.searchParams.get('book') ?? '', url.searchParams.get('code') ?? '')
          sendJson(response, 200, { ok: true, items: listing.items, ttlMs: listing.ttlMs })
          return
        }
        if (method === 'POST') {
          if (!isSameOriginRequest(request)) fail(403, 'cross-origin', '拒绝跨站写入')
          const body = await readBody(request)
          const result = await trashFigure(body)
          sendJson(response, 200, { ok: true, figure: result.figure, expiresAt: result.expiresAt })
          return
        }
        sendJson(response, 405, {
          ok: false,
          error: { code: 'method-not-allowed', message: '这个接口只接受 GET 或 POST' },
        })
        return
      }
      if (path === `${base}/restore`) {
        if (!allowsMethod(response, method, 'POST')) return
        if (!isSameOriginRequest(request)) fail(403, 'cross-origin', '拒绝跨站写入')
        const body = await readBody(request)
        const result = await restoreFigure(body)
        sendJson(response, 200, { ok: true, figure: result.figure })
        return
      }
      if (path === `${base}/figure`) {
        if (!allowsMethod(response, method, 'GET')) return
        const figure = await readFigure(
          url.searchParams.get('book') ?? '',
          url.searchParams.get('code') ?? '',
          url.searchParams.get('id') ?? '',
        )
        sendJson(response, 200, { ok: true, figure })
        return
      }
      if (path === `${base}/job`) {
        if (!allowsMethod(response, method, 'GET')) return
        const result = await getJob(
          url.searchParams.get('book') ?? '',
          url.searchParams.get('code') ?? '',
          url.searchParams.get('id') ?? '',
        )
        sendJson(response, 200, { ok: true, job: result.job, figure: result.figure })
        return
      }
      if (path === `${base}/generate`) {
        if (!allowsMethod(response, method, 'POST')) return
        if (!isSameOriginRequest(request)) fail(403, 'cross-origin', '拒绝跨站写入')
        const body = await readBody(request)
        if (wantsSyncGeneration(request, url, body)) {
          const figure = await generateFigure(body)
          sendJson(response, 200, { ok: true, figure })
          return
        }
        const started = await startGenerateJob(body)
        sendJson(response, started.deduplicated ? 200 : 202, {
          ok: true,
          jobId: started.job.id,
          job: started.job,
          figure: started.figure,
          ...(started.deduplicated ? { deduplicated: true } : {}),
        })
        return
      }
      if (path === `${base}/save`) {
        if (!allowsMethod(response, method, 'POST')) return
        if (!isSameOriginRequest(request)) fail(403, 'cross-origin', '拒绝跨站写入')
        const body = await readBody(request)
        const figure = await saveFigure(body)
        sendJson(response, 200, { ok: true, figure })
        return
      }
      if (path === `${base}/delete`) {
        if (!allowsMethod(response, method, 'POST')) return
        if (!isSameOriginRequest(request)) fail(403, 'cross-origin', '拒绝跨站写入')
        const body = await readBody(request)
        await removeFigure(body)
        sendJson(response, 200, { ok: true })
        return
      }
      sendJson(response, 404, { ok: false, error: { code: 'not-found', message: '没有这个接口' } })
    } catch (error) {
      sendError(response, error)
    }
  }

  return {
    handle,
    listFigures,
    readFigure,
    getJob,
    saveFigure,
    generateFigure,
    startGenerateJob,
    deleteFigure: removeFigure,
    trashFigure,
    restoreFigure,
    listTrash,
    extension: ILLUSTRATION_EXTENSION,
  }
}

/**
 * Build only the prefix handler for `ctx.webServer.register`.
 * @param {object} ctx - Cordis plugin context.
 * @param {object} [options] - injectable deps for tests (desk, llm, defaultModel, packagesDir, connection, clock, trashTtlMs).
 * @returns {(request: object, response: object) => Promise<void>} the HTTP handler.
 */
export function createIllustrationRouteHandler(ctx, options = {}) {
  return createIllustrationService(ctx, options).handle
}

/**
 * Parse one model reply: `{...}`, a fenced block, or an object surrounded by
 * prose. Only a JSON object is accepted.
 * @param {unknown} text - raw model output.
 * @returns {{ok: true, doc: object}|{ok: false, error: string}} parsed object or a short reason.
 */
export function parseIllustrationJson(text) {
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, error: '模型没有返回内容' }
  const source = text.replace(/^\uFEFF/u, '')
  const candidates = []
  for (const match of source.matchAll(/```[^\n`]*\r?\n?([\s\S]*?)```/gu)) candidates.push(match[1])
  candidates.push(source)
  const seen = new Set()
  for (const candidate of candidates) {
    const trimmed = candidate.trim()
    if (trimmed === '' || seen.has(trimmed)) continue
    seen.add(trimmed)
    try {
      const parsed = JSON.parse(trimmed)
      if (isRecord(parsed)) return { ok: true, doc: parsed }
    } catch {
      // Fall through to brace scanning for this candidate.
    }
    const extracted = firstJsonObject(trimmed)
    if (extracted !== null) return { ok: true, doc: extracted }
  }
  return { ok: false, error: '模型输出不是有效的 JSON 对象' }
}

/**
 * Find the first balanced `{...}` that parses as an object, ignoring braces
 * inside JSON strings.
 * @param {string} text - candidate text.
 * @returns {object|null} parsed object, or null.
 */
function firstJsonObject(text) {
  let attempts = 0
  for (let start = 0; start < text.length; start += 1) {
    if (text[start] !== '{') continue
    attempts += 1
    if (attempts > 128) break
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
      if (char === '"') {
        inString = true
        continue
      }
      if (char === '{') depth += 1
      else if (char === '}') {
        depth -= 1
        if (depth === 0) {
          try {
            const parsed = JSON.parse(text.slice(start, index + 1))
            if (isRecord(parsed)) return parsed
          } catch {
            // Try the next opening brace.
          }
          break
        }
      }
    }
  }
  return null
}
