/**
 * Host service and HTTP handler for the new chapter mindmaps (`dsh.mindmap/1`).
 *
 * One chapter is one durable bundle (`<library>/.pdfdesk/mindmaps/<book>/<code>/bundle.json`,
 * owned by `store.js`). This module adds the `/math-figure/map*` routes on top of
 * the pure D1 kernel: it resolves the trusted chapter through
 * `desk.chapterContext`, projects the chapter source with `project.js`, builds
 * prompts with `guide.js`, runs model calls through the deployment's `llm.stream`
 * (a `signal` is always passed so a provider may abort), applies results through
 * `schema.js`, and serializes every read-modify-write through `store.js`'s
 * per-bundle lock. Generation runs as an in-memory background job, so closing a
 * tab or switching away never interrupts it; the durable `generating` marker in
 * the bundle is what a poll observes.
 *
 * D2 × D-page seam (frozen in `.dsh-scratch/mindmap-view-contract.md`): the
 * page/fragment HTML is produced by `./html.js` (`renderMindmapPage`,
 * `renderMindmapFragment`). A `render` option (`{renderMindmapPage,
 * renderMindmapFragment}`) may be injected by tests; otherwise `./html.js` is
 * imported lazily on the first page/view request so that state/mutation routes
 * keep working while the renderer is absent.
 *
 * Wiring lives in the package entry: this module only builds the service and its
 * handler. No old `illustration/*` code is imported or modified.
 *
 * @module math-figure/mindmap/service
 */
import { createHash, randomUUID } from 'node:crypto'

import * as G from './guide.js'
import * as P from './project.js'
import * as S from './schema.js'
import * as ST from './store.js'

/** Route prefix shared with the illustration service. */
export const MINDMAP_PREFIX = '/math-figure'

/** Most generation jobs (maps + layers) one service runs at the same time. */
export const MINDMAP_MAX_JOBS = 3

/** Largest JSON body a mutation route reads. */
export const MINDMAP_BODY_LIMIT = 512 * 1024

const MAX_INSTRUCTION_CHARS = 2000
/** Longest accepted `/map-ask` question; the visible context is clipped again by guide.js. */
const MAX_QUESTION_CHARS = 2000
/** Bounded `user` text handed to `guide.buildAskContext` (default budget). */
const ASK_MAX_CHARS = 4000
/** Low temperature for the read-only answer (generation keeps 0.2). */
const ASK_TEMPERATURE = 0.1
/** Hard timeout for one ask model call; the provider also receives the AbortSignal. */
const ASK_TIMEOUT_MS = 60_000
const MAX_RESPONSE_CHARS = 64 * 1024
const MAX_FAILURE_CHARS = S.MINDMAP_LIMITS.error
const LAYER_KEYS = Object.freeze(['examples', 'exercises'])
const MAP_MODES = Object.freeze(['new', 'revise', 'retry', 'rebuild'])
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const REASONING_ORDER = ['high', 'medium', 'low', 'minimal', 'none', 'off']

const JOB_INTERRUPTED = '上次生成被中断（服务可能已重启），原图仍保留（如有），请重试。'
const LAYER_INTERRUPTED = '上次图层生成被中断（服务可能已重启），可重试。'

/** A chapter without a `source` still has a stable hash (empty projection). */
const EMPTY_SOURCE = Object.freeze({ format: 1, sections: [], theorems: [], proofs: [] })

/** Allowed POST bodies per route (unknown fields are rejected with `errors`). */
const GENERATE_FIELDS = ['book', 'code', 'section', 'mapId', 'mode', 'instruction', 'baseRev', 'force', 'theme', 'choice']
const SAVE_FIELDS = ['book', 'code', 'section', 'mapId', 'baseRev', 'title', 'doc', 'summary']
const UNDO_FIELDS = ['book', 'code', 'section', 'mapId', 'baseRev']
const DELETE_FIELDS = ['book', 'code', 'section', 'mapId', 'bundle']
const LAYER_FIELDS = ['book', 'code', 'section', 'layer', 'action']
const ASK_FIELDS = ['book', 'code', 'section', 'mapId', 'nodeId', 'question', 'choice']

/**
 * Fixed system preamble for `/map-ask`. It is composed in front of the fixed
 * `guide.buildAskContext().system`; both say "read-only" and nothing here asks
 * the model for JSON, nodes or any graph mutation.
 */
const MAP_ASK_SYSTEM_PROMPT = [
  '你是数学学习助手，正在就用户当前打开的思维导图回答一个具体疑问。',
  '',
  '【只读边界（必须遵守）】',
  '- 只读：只依据所给当前图与选中节点/邻接边回答；不得修改图，不得生成或新增节点、边、分区，不得输出新的 doc 或 JSON 补丁，也不要要求系统保存任何东西。',
  '- 你只看到当前这一张图（标题、概括、图 id、修订号、生成器）、选中的节点及其直接邻接边、以及问题；不要假装看到整章教材、笔记、PDF 或其它图。',
  '- 回答基于图内容；信息不足时直接说明缺什么，不要编造图中没有的节点、边、教材编号或定理。可以补充一般性的数学解释。',
  '- 用中文，先给结论再给理由；公式用 $…$；除非用户要求展开，回答保持简洁。',
].join('\n')

/** An error that maps directly to one flat JSON error response. */
export class MindmapServiceError extends Error {
  /**
   * @param {number} status - HTTP status.
   * @param {string} code - stable machine code.
   * @param {string} message - user-facing Chinese message.
   * @param {object} [extra] - extra JSON fields (e.g. `errors`, `currentRev`).
   */
  constructor(status, code, message, extra = {}) {
    super(message)
    this.name = 'MindmapServiceError'
    this.status = status
    this.code = code
    this.extra = extra
  }
}

/**
 * @param {number} status - HTTP status.
 * @param {string} code - stable machine code.
 * @param {string} message - user-facing Chinese message.
 * @param {object} [extra] - extra JSON fields.
 * @returns {never} always throws.
 */
function fail(status, code, message, extra = {}) {
  throw new MindmapServiceError(status, code, message, extra)
}

/** Internal cancellation sentinel; never persisted as a failure. */
class MindmapAbortedError extends Error {
  constructor() {
    super('aborted')
    this.name = 'AbortError'
    this.code = 'aborted'
  }
}

/**
 * @param {unknown} value - candidate.
 * @returns {value is Record<string, unknown>} true for a non-array object.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const own = (record, key) => Object.prototype.hasOwnProperty.call(record, key)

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
 * Redact secrets and local absolute paths, collapse whitespace and bound the
 * result. Error text can come from the model or a provider, so it is never
 * echoed verbatim.
 * @param {unknown} value - thrown value or provider message.
 * @param {number} [max] - maximum characters.
 * @returns {string} a bounded, redacted message safe to return.
 */
function cleanMessage(value, max = MAX_FAILURE_CHARS) {
  const raw = value instanceof Error ? value.message : String(value ?? '')
  const redacted = raw
    .replace(/file:\/\/\/[^\s"'`<>|]+/gu, '[路径已隐藏]')
    .replace(/[A-Za-z]:[\\/][^\s"'`<>|]+/gu, '[路径已隐藏]')
    .replace(/\\\\[^\s"'`<>|]+/gu, '[路径已隐藏]')
    .replace(/(^|[\s"'(=])\/(?:Users|home|root|tmp|var|opt|private)\/[^\s"')]+/gu, '$1[路径已隐藏]')
    .replace(/\b(?:sk|rk)[-_][A-Za-z0-9_-]{8,}/gu, '[已隐藏]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/giu, 'Bearer [已隐藏]')
    .replace(/((?:api[_-]?key|token|secret|authorization)\s*[:=]\s*)[^\s,;]+/giu, '$1[已隐藏]')
    .replace(/\s+/gu, ' ')
    .trim()
  return redacted.slice(0, Math.max(1, max))
}

/** Mirror of `store.js`'s safe-segment rule, so a bad id never reaches the store. */
function isSafeSegment(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  return text !== '' && text !== '.' && text !== '..' && text.length <= 160
    && !/[\\/\u0000-\u001F\u007F]/u.test(text) && !/[. ]$/u.test(text)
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
 * Whether a request URL belongs to the new `/math-figure/map*` surface. Used by
 * the package entry to intercept those paths before the old illustration
 * prefix handler: `/math-figure/map` and `/math-figure/map-*` only; every old
 * route (`/health`, `/ui`, `/figures`, `/trash`, `/figure`, `/job`, `/generate`,
 * `/save`, `/delete`, …) does not match and falls through unchanged.
 * @param {unknown} value - request URL, absolute URL, or pathname (query allowed).
 * @returns {boolean} true for a mindmap route.
 */
export function isMindmapPath(value) {
  let text = typeof value === 'string' ? value : ''
  if (text === '') return false
  try {
    text = new URL(text, 'http://localhost').pathname
  } catch {
    const cut = text.search(/[?#]/u)
    if (cut >= 0) text = text.slice(0, cut)
  }
  const path = text.replace(/\/+$/u, '')
  return path === `${MINDMAP_PREFIX}/map` || path.startsWith(`${MINDMAP_PREFIX}/map-`)
}

/** @param {unknown} value - request body `mapId`. */
function requireMapId(value) {
  const mapId = typeof value === 'string' ? value.trim() : ''
  if (mapId === '' || !S.MAP_ID_PATTERN.test(mapId)) {
    fail(400, 'invalid-map-id', 'mapId 不合法（应为 m-atlas 或 m-<10位十六进制>）', {
      errors: [{ path: 'mapId', code: 'invalid-map-id', message: 'mapId 不合法' }],
    })
  }
  return mapId
}

/** @param {string} book @param {string} code @param {string} mapId */
const mapJobKey = (book, code, mapId) => `${book}\u0000${code}\u0000${mapId}`
/** @param {string} book @param {string} code */
const bundleJobKey = (book, code) => `${book}\u0000${code}`

/** Empty layers table (the atlas changed, so old layer nodeIds are not kept). */
function emptyLayers() {
  return {
    examples: { status: 'none', items: [] },
    exercises: { status: 'none', items: [] },
  }
}

/** @param {unknown} a @param {unknown} b @returns {boolean} same generator identity. */
function sameGenerator(a, b) {
  return isRecord(a) && isRecord(b)
    && a.name === b.name && a.version === b.version
    && a.promptVersion === b.promptVersion && a.layoutVersion === b.layoutVersion
}

/**
 * Content signature of the atlas doc; used to decide whether a layer job may
 * still write. A title-only save keeps the signature, a doc change does not.
 * @param {object} bundle - valid bundle.
 * @returns {string} hex digest (or `'none'` when there is no atlas doc).
 */
function atlasSignature(bundle) {
  const doc = bundle?.maps?.[S.ATLAS_MAP_ID]?.doc
  if (!isRecord(doc)) return 'none'
  return createHash('sha1').update(JSON.stringify(doc)).digest('hex')
}

/**
 * Compose the mindmap service.
 *
 * Both `createMindmapService(ctx, {desk,llm,defaultModel,render,clock,connection})`
 * and `createMindmapService({desk,llm,...})` are accepted; the latter is
 * convenient in tests and still works without a Cordis context.
 *
 * @param {object} [ctxOrOptions] - Cordis context, or the deps object when no context is needed.
 * @param {object} [maybeOptions] - optional deps when the first argument is a context.
 * @returns {object} `{handle, dispose, isMindmapPath}`.
 */
export function createMindmapService(ctxOrOptions = {}, maybeOptions = {}) {
  const first = isRecord(ctxOrOptions) ? ctxOrOptions : {}
  const hasContext = typeof first.get === 'function'
  const ctx = hasContext ? first : null
  const options = hasContext && isRecord(maybeOptions) ? maybeOptions : first

  /**
   * Explicit deps win even when null; absent deps are read lazily from `ctx`.
   * @param {string} key - options key.
   * @param {string} service - Host service name.
   * @returns {() => any} the current dependency.
   */
  function dependency(key, service) {
    if (own(options, key)) {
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
  const injectedRender = isRecord(options.render) ? options.render : null
  const askTimeoutMs = typeof options.askTimeoutMs === 'number' && Number.isFinite(options.askTimeoutMs) && options.askTimeoutMs > 0
    ? Math.min(Math.round(options.askTimeoutMs), 600_000)
    : ASK_TIMEOUT_MS

  /** @type {Map<string, object>} live map jobs, key `book|code|mapId`. */
  const activeJobs = new Map()
  /** @type {Map<string, object>} live layer jobs, key `book|code` (one per bundle). */
  const activeLayerJobs = new Map()
  /** @type {Map<string, AbortController>} live read-only ask requests. */
  const activeAsks = new Map()

  /** @type {object|null} lazily imported `./html.js`. */
  let rendererModule = null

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
   * Number of workers actually running in this service instance (map + layer).
   * @returns {number} active job count.
   */
  function totalActiveJobs() {
    return activeJobs.size + activeLayerJobs.size + activeAsks.size
  }

  /**
   * Resolve one canonical chapter through the workbench seam. Book/code are
   * taken from the host's canonical reply (never from the raw request), the
   * code is lowercased, and both must be safe path segments before any store
   * call.
   * @param {unknown} book - requested book id.
   * @param {unknown} code - requested chapter code.
   * @returns {Promise<{library: object, book: string, code: string, bookTitle: string, chapterTitle: string, source: object|null, currentHash: string}>} the context.
   */
  async function chapterOf(book, code, sectionId = '') {
    if (typeof book !== 'string' || book.trim() === '' || typeof code !== 'string' || code.trim() === '') {
      fail(400, 'invalid-request', '缺少 book 或 code')
    }
    const desk = deskOf()
    if (desk === undefined || desk === null || typeof desk.chapterContext !== 'function') {
      fail(503, 'unavailable', '阅读插件的章节服务尚不可用')
    }
    let result
    try {
      result = await desk.chapterContext(book.trim(), code.trim())
    } catch (error) {
      fail(500, 'chapter-context-failed', `读取章节失败：${cleanMessage(error, 300)}`)
    }
    if (!isRecord(result) || result.ok !== true) {
      const reason = isRecord(result) ? result : {}
      const refusal = typeof reason.code === 'string' && reason.code !== '' ? reason.code : 'unknown-chapter'
      const status = refusal === 'no-library' ? 409 : refusal === 'unknown-chapter' ? 404 : 400
      fail(status, refusal, typeof reason.message === 'string' && reason.message !== '' ? cleanMessage(reason.message, 300) : '无法打开这一章')
    }
    const library = isRecord(result.library) ? result.library : null
    const bookInfo = isRecord(result.book) ? result.book : null
    const chapterInfo = isRecord(result.chapter) ? result.chapter : null
    const canonicalBook = bookInfo !== null && typeof bookInfo.id === 'string' ? bookInfo.id : ''
    const rawCode = chapterInfo !== null && typeof chapterInfo.code === 'string' ? chapterInfo.code : ''
    const canonicalCode = rawCode.toLowerCase()
    if (library === null || typeof library.libraryDir !== 'string' || library.libraryDir === ''
      || canonicalBook === '' || canonicalCode === '') {
      fail(500, 'chapter-context-failed', '阅读插件返回的章节信息不完整')
    }
    if (!isSafeSegment(canonicalBook) || !isSafeSegment(canonicalCode)) {
      fail(400, 'invalid-chapter', '章节标识不合法')
    }
    let source = isRecord(result.source) ? result.source : null
    const wantedSection = typeof sectionId === 'string' ? sectionId.trim() : ''
    if (wantedSection !== '' && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/u.test(wantedSection)) {
      fail(400, 'invalid-section', 'section 标识不合法')
    }
    if (wantedSection !== '') {
      const scoped = P.scopeSourceToSection(source, wantedSection)
      if (scoped === null) fail(404, 'unknown-section', '这一章没有指定的小节，请回到笔记当前节后重试')
      source = scoped
    }
    const section = wantedSection === '' ? null : (Array.isArray(source?.sections) ? source.sections[0] : null)
    let currentHash = ''
    try {
      currentHash = P.sourceHashOf(source ?? EMPTY_SOURCE)
    } catch (error) {
      fail(500, 'chapter-context-failed', `章节原文无法投影：${cleanMessage(error, 300)}`)
    }
    return {
      library,
      book: canonicalBook,
      code: canonicalCode,
      bookTitle: bookInfo !== null && typeof bookInfo.title === 'string' ? bookInfo.title : '',
      chapterTitle: chapterInfo !== null && typeof chapterInfo.title === 'string' ? chapterInfo.title : '',
      sectionId: wantedSection,
      sectionTitle: section !== null && typeof section.title === 'string' ? section.title : '',
      sectionNumber: section !== null && typeof section.number === 'string' ? section.number : '',
      storageCode: wantedSection === '' ? canonicalCode : `${canonicalCode}--${wantedSection}`,
      source,
      currentHash,
    }
  }

  /**
   * One map is "fresh" (cache-reusable) when it is done with a doc, was built
   * from the current source hash, and with the current generator identity.
   * @param {object} bundle - valid bundle.
   * @param {object} map - map record.
   * @param {string} currentHash - hash of the current chapter source.
   * @returns {boolean} true when `new`/`retry` may reuse the stored doc.
   */
  function mapFresh(bundle, map, currentHash) {
    if (!isRecord(map) || map.status !== 'done' || !isRecord(map.doc) || map.stale === true) return false
    const hash = typeof map.sourceHash === 'string' && map.sourceHash !== '' ? map.sourceHash : bundle.sourceHash
    if (hash !== currentHash) return false
    return sameGenerator(bundle.generator, S.MINDMAP_GENERATOR)
  }

  /**
   * Both layers are done and were built from the current source hash.
   * @param {object} layers - bundle.layers.
   * @param {string} currentHash - hash of the current chapter source.
   * @returns {boolean} true when the stored layers can be reused.
   */
  function layersFresh(layers, currentHash) {
    if (!isRecord(layers)) return false
    return LAYER_KEYS.every((key) => {
      const layer = layers[key]
      return isRecord(layer) && layer.status === 'done' && Array.isArray(layer.items)
        && typeof layer.sourceHash === 'string' && layer.sourceHash === currentHash
    })
  }

  /**
   * Turn orphan `generating` markers (left by a process restart, or by a worker
   * that is no longer tracked here) into durable, retryable `failed` states.
   * A map/layer whose worker is live in this service instance is untouched.
   * Pure: returns a new bundle or the same object, and bumps `rev` when changed.
   * @param {object} bundle - valid bundle.
   * @param {number} now - clock for the state change.
   * @param {string} book - canonical book id.
   * @param {string} code - canonical chapter code.
   * @returns {{bundle: object, changed: boolean}} normalized view.
   */
  function interruptedState(bundle, now, book, code) {
    let changed = false
    const maps = {}
    for (const [id, map] of Object.entries(bundle.maps)) {
      if (map.status === 'generating' && !activeJobs.has(mapJobKey(book, code, id))) {
        changed = true
        maps[id] = { ...map, status: 'failed', error: JOB_INTERRUPTED, updatedAt: now }
      } else {
        maps[id] = map
      }
    }
    let layers = bundle.layers
    if (!activeLayerJobs.has(bundleJobKey(book, code))) {
      let layerChanged = false
      const nextLayers = {}
      for (const key of LAYER_KEYS) {
        const layer = isRecord(bundle.layers?.[key]) ? bundle.layers[key] : { status: 'none', items: [] }
        if (layer.status === 'generating') {
          layerChanged = true
          nextLayers[key] = { ...layer, status: 'failed', error: LAYER_INTERRUPTED, updatedAt: now }
        } else {
          nextLayers[key] = layer
        }
      }
      if (layerChanged) {
        layers = nextLayers
        changed = true
      }
    }
    if (!changed) return { bundle, changed: false }
    return { bundle: { ...bundle, maps, layers, rev: bundle.rev + 1, updatedAt: now }, changed: true }
  }

  /**
   * Recompute `stale`/`orphan` flags for a read-only response. Pure; never
   * writes and never changes `rev`.
   * @param {object} bundle - bundle (possibly with repaired state).
   * @param {string} currentHash - hash of the current chapter source.
   * @returns {object} bundle with display-accurate flags.
   */
  function decorateForRead(bundle, currentHash) {
    const orphans = S.markOrphans(bundle).bundle
    return S.markStale(orphans, { sourceHash: currentHash }).bundle
  }

  /**
   * Persist an interrupted-state repair (best effort). Under the bundle lock
   * the repair is recomputed, so a worker that started in between is respected.
   * @param {object} context - canonical chapter context.
   * @param {object} fallback - in-memory repaired bundle.
   * @param {boolean} couldWrite - whether a bundle file existed to repair.
   * @returns {Promise<object>} the current bundle (written or not).
   */
  async function persistRepair(context, fallback, couldWrite) {
    if (!couldWrite) return fallback
    try {
      return await ST.withBundleLock(context.library, context.book, context.storageCode, async () => {
        const read = await ST.readBundle(context.library, context.book, context.storageCode)
        if (read.status !== 'ok') return fallback
        const again = interruptedState(read.bundle, nowMs(), context.book, context.storageCode)
        if (!again.changed) return read.bundle
        const written = await ST.writeBundle(context.library, context.book, context.storageCode, again.bundle)
        return written.bundle
      })
    } catch {
      // A read must still answer: the in-memory repair is returned and the next
      // poll retries the durable write.
      return fallback
    }
  }

  /**
   * Read the bundle for a display/state route. Missing files yield a fresh
   * in-memory empty bundle (never written here); an invalid file is a 500.
   * @param {object} context - canonical chapter context.
   * @returns {Promise<{bundle: object, exists: boolean}>} display-accurate bundle.
   */
  async function readDisplay(context) {
    const read = await ST.readBundle(context.library, context.book, context.storageCode)
    if (read.status === 'invalid') fail(500, 'bundle-invalid', '本章思维导图数据损坏，无法读取；请删除整包后重试')
    const exists = read.status === 'ok'
    const base = exists
      ? read.bundle
      : S.createEmptyBundle(context.book, context.code, context.currentHash, { now: 0, ...(context.sectionId === '' ? {} : { atlasTitle: '本节思维导图' }) })
    const repaired = interruptedState(base, nowMs(), context.book, context.storageCode)
    const bundle = repaired.changed
      ? await persistRepair(context, repaired.bundle, exists)
      : base
    return { bundle: decorateForRead(bundle, context.currentHash), exists }
  }

  /**
   * Build the view object handed to the D-page renderer (contract §2).
   * @param {object} context - canonical chapter context.
   * @param {object} bundle - (display) bundle.
   * @param {{theme?: string, mode?: 'app'|'export', mapId?: string}} options - view options.
   * @returns {object} the `mindmap-view` object.
   */
  function viewOf(context, bundle, options = {}) {
    const atlas = typeof bundle.atlas === 'string' && bundle.atlas !== '' ? bundle.atlas : S.ATLAS_MAP_ID
    const requested = typeof options.mapId === 'string' ? options.mapId : ''
    const initialMapId = requested !== '' && own(bundle.maps, requested) ? requested : atlas
    return {
      kind: 'mindmap-view',
      schema: S.MINDMAP_SCHEMA_VERSION,
      book: context.book,
      code: context.code,
      bookTitle: context.bookTitle,
      chapterTitle: context.chapterTitle,
      sectionId: context.sectionId || '',
      sectionTitle: context.sectionTitle || '',
      sectionNumber: context.sectionNumber || '',
      scope: context.sectionId === '' ? 'chapter' : 'section',
      theme: options.theme === 'dark' ? 'dark' : 'light',
      mode: options.mode === 'export' ? 'export' : 'app',
      rev: bundle.rev,
      initialMapId,
      atlas,
      maps: bundle.maps,
      layers: bundle.layers,
      searchIndex: S.buildSearchIndex(bundle),
      generator: bundle.generator,
      sourceHash: bundle.sourceHash,
      exerciseUrlBase: '/pdfdesk/chapter-exercises',
    }
  }

  /**
   * Export-only projection of a bundle: done maps keep their doc; every other
   * map (generating/failed/regenerating, even with an old doc) becomes a plain
   * entry card stub, and `prev`/`error` editing state is dropped. `stale` and
   * `orphan` are recomputed from the projected map table.
   * @param {object} bundle - display bundle.
   * @param {string} currentHash - hash of the current chapter source.
   * @returns {object} export-safe bundle.
   */
  function exportBundleOf(bundle, currentHash) {
    const maps = {}
    for (const [id, map] of Object.entries(bundle.maps)) {
      if (map.status === 'done' && isRecord(map.doc)) {
        const copy = {
          id: map.id,
          kind: map.kind,
          title: map.title,
          summary: typeof map.summary === 'string' ? map.summary : '',
          status: 'done',
          rev: map.rev,
          doc: map.doc,
        }
        if (typeof map.sourceHash === 'string' && map.sourceHash !== '') copy.sourceHash = map.sourceHash
        if (map.stale === true) copy.stale = true
        if (map.orphan === true) copy.orphan = true
        if (typeof map.updatedAt === 'number') copy.updatedAt = map.updatedAt
        maps[id] = copy
      } else {
        const copy = {
          id: map.id,
          kind: map.kind,
          title: map.title,
          summary: typeof map.summary === 'string' ? map.summary : '',
          status: 'none',
          rev: 0,
        }
        if (map.orphan === true) copy.orphan = true
        maps[id] = copy
      }
    }
    const base = { ...bundle, maps, layers: bundle.layers }
    const orphans = S.markOrphans(base).bundle
    return S.markStale(orphans, { sourceHash: currentHash }).bundle
  }

  /**
   * First node in any map whose entry `mapRef` points at `mapId` (reachable
   * maps first, then orphans, deterministic). Used to project chain/inner
   * material from the parent map.
   * @param {object} bundle - bundle.
   * @param {string} mapId - target map id.
   * @returns {{parent: object|null, entry: object|null}} parent map and entry node.
   */
  function findParentEntry(bundle, mapId) {
    const reachable = S.computeReachable(bundle)
    const seen = new Set(reachable)
    const ids = [...reachable, ...Object.keys(bundle.maps).filter(id => !seen.has(id))]
    for (const id of ids) {
      if (id === mapId) continue
      const map = bundle.maps[id]
      const doc = isRecord(map?.doc) ? map.doc : null
      if (doc === null || !Array.isArray(doc.nodes)) continue
      for (const node of doc.nodes) {
        if (isRecord(node) && node.entry === true && node.mapRef === mapId) return { parent: map, entry: node }
      }
    }
    return { parent: null, entry: null }
  }

  /**
   * Project the right chapter material for one map kind (atlas outline, chain
   * or inner relevant-theorem context). Parent/entry are resolved from the
   * bundle so the material always matches the map's own entry node.
   * @param {object} bundle - current bundle.
   * @param {object} source - chapter source record.
   * @param {string} mapId - target map id.
   * @param {string} kind - map kind.
   * @returns {object} a `project.js` material projection.
   */
  function materialFor(bundle, source, mapId, kind) {
    if (kind === 'atlas') return P.buildAtlasMaterial(source)
    const { parent, entry } = findParentEntry(bundle, mapId)
    const options = {}
    if (parent !== null) options.map = parent
    if (entry !== null) options.entry = entry
    return kind === 'chain' ? P.buildChainMaterial(source, options) : P.buildInnerMaterial(source, options)
  }

  /**
   * Assembled generation prompt (system + user) for one map in one mode.
   * @param {object} bundle - current bundle.
   * @param {object} source - chapter source.
   * @param {string} mapId - target map id.
   * @param {string} kind - map kind.
   * @param {string} mode - request mode.
   * @param {string} instruction - revise instruction (ignored otherwise).
   * @returns {string} single user-message text.
   */
  function promptFor(bundle, source, mapId, kind, mode, instruction, sectionScoped = false) {
    const material = materialFor(bundle, source, mapId, kind)
    let built
    if (mode === 'revise') built = G.buildRevisePrompt({ bundle, mapId, instruction, material })
    else if (kind === 'atlas') built = G.buildAtlasPrompt(material)
    else if (kind === 'chain') built = G.buildChainPrompt(material)
    else built = G.buildInnerPrompt(material)
    const scoped = text => sectionScoped
      ? String(text).replaceAll('整章', '本节').replaceAll('本章', '本节').replaceAll('章总览', '节总览').replaceAll('章纲', '节纲').replaceAll('章内', '节内').replace('不是按节切分，不是每节一张卡片', '只聚焦当前这一节，不扩写整章')
      : String(text)
    return `${scoped(built.system)}\n\n${scoped(built.user)}`
  }

  /**
   * Map record summary for `map-state` (contract §4 shape).
   * @param {object} map - map record.
   * @returns {object} summary.
   */
  function stateSummaryOf(map) {
    return {
      id: map.id,
      kind: map.kind,
      title: map.title,
      summary: typeof map.summary === 'string' ? map.summary : '',
      status: map.status,
      error: typeof map.error === 'string' ? map.error : '',
      rev: map.rev,
      stale: map.stale === true,
      orphan: map.orphan === true,
      hasDoc: isRecord(map.doc),
      hasPrev: isRecord(map.prev),
      updatedAt: typeof map.updatedAt === 'number' ? map.updatedAt : 0,
    }
  }

  /**
   * Per-map state for `map-view` (contract §4 `state` shape + hasDoc).
   * @param {object} map - map record.
   * @returns {object} summary.
   */
  function viewStateOf(map) {
    return {
      status: map.status,
      rev: map.rev,
      stale: map.stale === true,
      orphan: map.orphan === true,
      hasPrev: isRecord(map.prev),
      hasDoc: isRecord(map.doc),
      error: typeof map.error === 'string' ? map.error : '',
    }
  }

  /**
   * Layer summary for `map-state`.
   * @param {unknown} layer - layer record.
   * @returns {object} summary.
   */
  function layerSummaryOf(layer) {
    const items = Array.isArray(layer?.items) ? layer.items : []
    return {
      status: isRecord(layer) && typeof layer.status === 'string' ? layer.status : 'none',
      error: isRecord(layer) && typeof layer.error === 'string' ? layer.error : '',
      hasItems: items.length > 0,
      itemCount: items.length,
      updatedAt: isRecord(layer) && typeof layer.updatedAt === 'number' ? layer.updatedAt : 0,
    }
  }

  /**
   * Resolve `llm` + provider/model selection + capped reasoning effort. Same
   * seam as the illustration service: pinned `choice` wins for this request
   * only; missing/malformed falls back to the deployment default (read-only).
   * @param {unknown} choice - optional `{mode:'pinned',provider,model}`.
   * @returns {Promise<{llm: object, selection: {provider: string, model: string}, reasoningEffort: string|undefined}>} model call config.
   */
  async function resolveModel(choice) {
    const llm = llmOf()
    if (llm === undefined || llm === null || typeof llm.stream !== 'function') {
      fail(503, 'no-model', '模型服务尚未就绪，请稍后再试')
    }
    let selection = pinnedSelectionOf(choice)
    if (selection === null) {
      try {
        const defaultModel = defaultModelOf()
        selection = defaultModel !== undefined && defaultModel !== null && typeof defaultModel.currentSelection === 'function'
          ? defaultModel.currentSelection()
          : null
      } catch (error) {
        fail(503, 'no-model', `无法读取当前默认模型：${cleanMessage(error, 300)}`)
      }
      if (!isRecord(selection) || typeof selection.provider !== 'string' || selection.provider === ''
        || typeof selection.model !== 'string' || selection.model === '') {
        fail(503, 'no-model', '没有可用的默认模型，请先在设置中选择模型')
      }
    }
    const picked = { provider: selection.provider, model: selection.model }
    let info = null
    if (typeof llm.resolveModelInfo === 'function') {
      try {
        info = await llm.resolveModelInfo(picked.provider, picked.model)
      } catch {
        info = null
      }
    }
    return { llm, selection: picked, reasoningEffort: cappedReasoningEffort(info) }
  }

  /**
   * Choose the strongest advertised reasoning effort no higher than `high`.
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
   * The model a generation request's `choice` pins (same shape as the
   * workbench AI choice). Missing/malformed/incomplete choices fall back to the
   * deployment default.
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
   * Read one model reply from `llm.stream`. A `signal` is always passed; if the
   * provider ignores it, runMapJob/runLayerJob still verify job identity before
   * writing anything.
   * @param {{llm: object, selection: {provider: string, model: string}, reasoningEffort?: string, routingId: string, prompt: string, signal: AbortSignal, system?: string, temperature?: number}} input - call config.
   * @returns {Promise<string>} concatenated text.
   */
  async function askModel(input) {
    let output = ''
    try {
      for await (const chunk of input.llm.stream({
        provider: input.selection.provider,
        model: input.selection.model,
        messages: [{ role: 'user', content: [{ type: 'text', text: input.prompt }] }],
        // `llm.stream` takes the system prompt as a top-level string (not a
        // pseudo message); generation calls omit it and keep temperature 0.2.
        ...(typeof input.system === 'string' && input.system !== '' ? { system: input.system } : {}),
        temperature: typeof input.temperature === 'number' ? input.temperature : 0.2,
        ...(input.reasoningEffort === undefined ? {} : { reasoningEffort: input.reasoningEffort }),
        sessionId: input.routingId,
        signal: input.signal,
      })) {
        if (input.signal?.aborted) throw new MindmapAbortedError()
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
          fail(502, 'model-failed', `模型调用失败：${cleanMessage(message, 300)}`)
        }
      }
    } catch (error) {
      if (input.signal !== undefined && input.signal !== null && input.signal.aborted) throw new MindmapAbortedError()
      if (error instanceof MindmapServiceError) throw error
      fail(502, 'model-failed', `模型调用失败：${cleanMessage(error, 300)}`)
    }
    if (input.signal !== undefined && input.signal !== null && input.signal.aborted) throw new MindmapAbortedError()
    return output
  }

  /**
   * Bound one thrown background error into the durable `map.error` string.
   * @param {unknown} error - thrown error.
   * @returns {string} redacted, bounded message (1–800 chars).
   */
  function mapFailureMessageOf(error) {
    if (error instanceof S.MindmapValidationError) {
      const details = (error.errors ?? []).slice(0, 3)
        .map(item => `${item.path === '' ? '' : `${item.path}：`}${item.message}`).join('；')
      return cleanMessage(`模型输出未通过校验：${details === '' ? error.message : details}`) || '模型输出未通过校验'
    }
    if (error instanceof S.MindmapConflictError) return '图在生成期间已被修改，本次结果未写入；请刷新后再试。'
    if (error instanceof MindmapServiceError) return cleanMessage(error.message) || '生成失败，请稍后重试。'
    return '生成失败，请稍后重试。'
  }

  /**
   * Bound one thrown layer error into the durable `layers.*.error` string.
   * @param {unknown} error - thrown error.
   * @returns {string} redacted, bounded message.
   */
  function layerFailureMessageOf(error) {
    if (error instanceof S.MindmapValidationError) {
      const details = (error.errors ?? []).slice(0, 2)
        .map(item => `${item.path === '' ? '' : `${item.path}：`}${item.message}`).join('；')
      return cleanMessage(`模型输出的图层未通过校验：${details === '' ? error.message : details}`) || '模型输出的图层未通过校验'
    }
    if (error instanceof MindmapServiceError) return cleanMessage(error.message) || '图层生成失败，请稍后重试。'
    return '图层生成失败，请稍后重试。'
  }

  /**
   * Delete a persisted map failure: `status:'failed'`, bounded error, old
   * doc/prev untouched, `bundle.rev+1`. Never writes for a cancelled/deleted
   * job or a deleted map. If the map was manually saved while the job ran, the
   * saved doc is kept and the job's failure is still recorded truthfully.
   * @param {object} context - canonical chapter context.
   * @param {object} job - job object.
   * @param {unknown} error - thrown error.
   * @returns {Promise<void>} resolves after the best-effort durable write.
   */
  async function persistMapFailure(context, job, error) {
    const message = mapFailureMessageOf(error) || '生成失败，请稍后重试。'
    try {
      await ST.withBundleLock(context.library, context.book, context.storageCode, async () => {
        if (job.cancelled || activeJobs.get(job.key) !== job) return
        const read = await ST.readBundle(context.library, context.book, context.storageCode)
        if (read.status !== 'ok') return
        const current = read.bundle
        const map = own(current.maps, job.mapId) ? current.maps[job.mapId] : null
        if (map === null) return
        const now = nowMs()
        const next = {
          ...current,
          rev: current.rev + 1,
          updatedAt: now,
          maps: { ...current.maps, [job.mapId]: { ...map, status: 'failed', error: message, updatedAt: now } },
        }
        await ST.writeBundle(context.library, context.book, context.storageCode, next)
      })
    } catch {
      // Best effort: the bundle still carries `generating`, which the next read
      // turns into a retryable interrupted failure.
    }
  }

  /**
   * Delete a persisted layer failure: both layer statuses become `failed` with
   * the same bounded error; old items are kept (search ignores non-done
   * layers); the atlas is never touched. `bundle.rev+1`.
   * @param {object} context - canonical chapter context.
   * @param {object} job - layer job object.
   * @param {unknown} error - thrown error.
   * @returns {Promise<void>} resolves after the best-effort durable write.
   */
  async function persistLayerFailure(context, job, error) {
    const message = layerFailureMessageOf(error) || '图层生成失败，请稍后重试。'
    try {
      await ST.withBundleLock(context.library, context.book, context.storageCode, async () => {
        if (job.cancelled || job.controller.signal.aborted || activeLayerJobs.get(job.key) !== job) return
        const read = await ST.readBundle(context.library, context.book, context.storageCode)
        if (read.status !== 'ok') return
        const current = read.bundle
        if (atlasSignature(current) !== job.atlasSig) return
        if (!LAYER_KEYS.some(key => current.layers?.[key]?.status === 'generating')) return
        const now = nowMs()
        const layers = {}
        for (const key of LAYER_KEYS) {
          const old = isRecord(current.layers?.[key]) ? current.layers[key] : { status: 'none', items: [] }
          layers[key] = { ...old, status: 'failed', error: message, updatedAt: now }
        }
        const next = { ...current, rev: current.rev + 1, updatedAt: now, layers }
        await ST.writeBundle(context.library, context.book, context.storageCode, next)
      })
    } catch {
      // Best effort; a read then reports the interrupted layer failure.
    }
  }

  /**
   * Cancel the live layer job for one bundle (if any). The worker is removed
   * from the active table synchronously, so its completion can never write.
   * @param {string} book - canonical book id.
   * @param {string} code - canonical chapter code.
   * @returns {boolean} whether a layer job was cancelled.
   */
  function cancelLayerJob(book, code) {
    const key = bundleJobKey(book, code)
    const job = activeLayerJobs.get(key)
    if (job === undefined) return false
    job.cancelled = true
    activeLayerJobs.delete(key)
    try { job.controller.abort() } catch {}
    return true
  }

  /**
   * Cancel the live map job for one map (if any).
   * @param {string} book - canonical book id.
   * @param {string} code - canonical chapter code.
   * @param {string} mapId - map id.
   * @returns {boolean} whether a job was cancelled.
   */
  function cancelMapJob(book, code, mapId) {
    const key = mapJobKey(book, code, mapId)
    const job = activeJobs.get(key)
    if (job === undefined) return false
    job.cancelled = true
    activeJobs.delete(key)
    try { job.controller.abort() } catch {}
    return true
  }

  /**
   * Cancel every live job (map + layer) of one bundle. Used by whole-bundle
   * delete; the worker identity checks are the tombstone that prevents a late
   * completion from writing after the delete.
   * @param {string} book - canonical book id.
   * @param {string} code - canonical chapter code.
   * @returns {void}
   */
  function cancelBundleJobs(book, code) {
    for (const [key, job] of [...activeJobs.entries()]) {
      if (job.book !== book || job.code !== code) continue
      job.cancelled = true
      activeJobs.delete(key)
      try { job.controller.abort() } catch {}
    }
    cancelLayerJob(book, code)
  }

  /**
   * Detached worker for one accepted map generation. Never rejects. Success
   * applies the generated doc under the bundle lock (identity re-checked), or
   * does nothing when the job was cancelled/deleted/superseded. Failure writes a
   * durable `failed` marker while keeping old doc/prev. On atlas success the
   * layer table is reset when the atlas doc changed and a best-effort layer job
   * is enqueued once after this worker leaves the active table.
   * @param {object} job - job object.
   * @param {object} input - resolved prompt/model input.
   * @returns {Promise<void>} resolves after done/failed state is persisted.
   */
  async function runMapJob(job, input) {
    const context = input.context
    let shouldAutoLayer = false
    try {
      const text = await askModel({
        llm: input.llm,
        selection: input.selection,
        reasoningEffort: input.reasoningEffort,
        routingId: input.routingId,
        prompt: input.prompt,
        signal: job.controller.signal,
      })
      if (job.cancelled || job.controller.signal.aborted || activeJobs.get(job.key) !== job) return
      const rawDoc = parseModelJson(text)
      if (rawDoc === null) fail(502, 'model-failed', '模型输出不是有效的 JSON 对象')
      let written = null
      try {
        written = await ST.withBundleLock(context.library, context.book, context.storageCode, async () => {
          if (job.cancelled || job.controller.signal.aborted || activeJobs.get(job.key) !== job) return null
          const read = await ST.readBundle(context.library, context.book, context.storageCode)
          // The bundle was deleted while the model was running: never recreate it.
          if (read.status !== 'ok') return null
          const now = nowMs()
          const base = interruptedState(read.bundle, now, context.book, context.storageCode).bundle
          const beforeAtlasDoc = base.maps[S.ATLAS_MAP_ID]?.doc
          const kind = isRecord(base.maps[job.mapId]) ? base.maps[job.mapId].kind : undefined
          let next
          try {
            next = S.applyGeneratedDoc(base, rawDoc, {
              mapId: job.mapId,
              kind,
              baseRev: input.baseRev,
              now,
              sourceHash: input.currentHash,
              generator: S.MINDMAP_GENERATOR,
            })
          } catch (error) {
            if (error instanceof S.MindmapConflictError) {
              fail(409, 'stale-revision', '图在生成期间已被修改，本次结果未写入；请刷新后再试。', { currentRev: error.currentRev })
            }
            throw error
          }
          let autoLayer = false
          if (job.mapId === S.ATLAS_MAP_ID) {
            const afterAtlasDoc = next.maps[S.ATLAS_MAP_ID]?.doc
            const changed = JSON.stringify(beforeAtlasDoc ?? null) !== JSON.stringify(afterAtlasDoc ?? null)
            if (changed) {
              next = { ...next, layers: emptyLayers() }
              // An in-flight layer job was built from the old atlas nodes.
              cancelLayerJob(context.book, context.storageCode)
            }
            autoLayer = changed || !layersFresh(base.layers, input.currentHash)
          }
          const saved = await ST.writeBundle(context.library, context.book, context.storageCode, next)
          return { bundle: saved.bundle, autoLayer }
        })
      } catch (error) {
        if (job.cancelled || job.controller.signal.aborted || error instanceof MindmapAbortedError) return
        await persistMapFailure(context, job, error)
        return
      }
      if (written !== null && written.autoLayer === true) shouldAutoLayer = true
    } catch (error) {
      if (job.cancelled || job.controller.signal.aborted || error instanceof MindmapAbortedError) return
      await persistMapFailure(context, job, error)
    } finally {
      if (activeJobs.get(job.key) === job) activeJobs.delete(job.key)
      if (shouldAutoLayer && job.cancelled !== true) {
        void (async () => {
          try {
            await startLayerJob(context, { layer: 'examples', action: 'generate', auto: true })
          } catch {
            // Auto layer generation is best effort; the user can retry it via
            // `POST /math-figure/map-layer` with action:'retry'.
          }
        })()
      }
    }
  }

  /**
   * Detached worker for the combined layer generation (all ex + exr in one
   * model call). Writes both layer tables only if the job is still the live
   * layer job and the atlas doc is unchanged; failures mark both layers failed
   * without touching the atlas.
   * @param {object} job - layer job object.
   * @param {object} input - resolved layer prompt/material/model input.
   * @returns {Promise<void>} resolves after done/failed state is persisted.
   */
  async function runLayerJob(job, input) {
    const context = input.context
    const material = input.material
    const decodeFailure = (error) => {
      if (error instanceof S.MindmapValidationError) {
        const details = (error.errors ?? []).slice(0, 2)
          .map(item => `${item.path === '' ? '' : `${item.path}：`}${item.message}`).join('；')
        return new MindmapServiceError(422, 'invalid-layer-output', `模型输出的图层未通过校验：${details}`)
      }
      return error
    }
    try {
      const text = await askModel({
        llm: input.llm,
        selection: input.selection,
        reasoningEffort: input.reasoningEffort,
        routingId: input.routingId,
        prompt: input.prompt,
        signal: job.controller.signal,
      })
      if (job.cancelled || job.controller.signal.aborted || activeLayerJobs.get(job.key) !== job) return
      const raw = parseModelJson(text)
      if (raw === null) fail(502, 'model-failed', '模型输出不是有效的 JSON 对象')
      let decoded
      try {
        decoded = S.decodeLayerOutput(raw, material)
      } catch (error) {
        throw decodeFailure(error)
      }
      await ST.withBundleLock(context.library, context.book, context.storageCode, async () => {
        if (job.cancelled || job.controller.signal.aborted || activeLayerJobs.get(job.key) !== job) return
        const read = await ST.readBundle(context.library, context.book, context.storageCode)
        if (read.status !== 'ok') return
        const current = read.bundle
        const atlas = current.maps[S.ATLAS_MAP_ID]
        if (!isRecord(atlas) || atlas.status !== 'done' || !isRecord(atlas.doc)) return
        if (atlasSignature(current) !== job.atlasSig) return
        const now = nowMs()
        const next = {
          ...current,
          rev: current.rev + 1,
          updatedAt: now,
          layers: {
            examples: { status: 'done', items: decoded.examples, sourceHash: material.sourceHash, updatedAt: now },
            exercises: { status: 'done', items: decoded.exercises, sourceHash: material.sourceHash, updatedAt: now },
          },
        }
        await ST.writeBundle(context.library, context.book, context.storageCode, next)
      })
    } catch (error) {
      if (job.cancelled || job.controller.signal.aborted || error instanceof MindmapAbortedError) return
      await persistLayerFailure(context, job, error)
    } finally {
      if (activeLayerJobs.get(job.key) === job) activeLayerJobs.delete(job.key)
    }
  }

  /**
   * Start (or reuse/cache-hit) the combined layer job for one bundle.
   *
   * Single-flight: one layer job per bundle; a duplicate returns the running
   * job. `action:'retry'` forces regeneration; `action:'generate'` reuses done
   * layers whose `sourceHash` still matches the current source. `auto:true` is
   * the post-atlas trigger and additionally returns/skips quietly in the caller
   * (it still throws here; the caller swallows it).
   *
   * @param {object} context - canonical chapter context (with current source).
   * @param {{layer?: string, action?: string, auto?: boolean}} options - request options.
   * @returns {Promise<{accepted: boolean, deduplicated?: boolean, cached?: boolean, status: string, layer: string, rev: number, jobId?: string}>} result.
   */
  async function startLayerJob(context, options = {}) {
    const layer = options.layer === 'exercises' ? 'exercises' : 'examples'
    const action = options.action === 'retry' ? 'retry' : 'generate'
    if (context.source === null) fail(409, 'no-source', '这一章还没有可用的章节原文，无法生成例题/习题层')
    const model = await resolveModel(undefined)
    const key = bundleJobKey(context.book, context.storageCode)
    const now = nowMs()
    const outcome = await ST.withBundleLock(context.library, context.book, context.storageCode, async () => {
      const read = await ST.readBundle(context.library, context.book, context.storageCode)
      if (read.status === 'invalid') fail(500, 'bundle-invalid', '本章思维导图数据损坏，无法读取；请删除整包后重试')
      if (read.status === 'missing') fail(409, 'atlas-not-ready', '请先生成章总览，再生成例题/习题层')
      const normalized = interruptedState(read.bundle, now, context.book, context.storageCode)
      const current = normalized.bundle
      const running = activeLayerJobs.get(key)
      if (running !== undefined) return { kind: 'dedup', rev: current.rev, jobId: running.id }
      const atlas = current.maps[S.ATLAS_MAP_ID]
      if (!isRecord(atlas) || atlas.status !== 'done' || !isRecord(atlas.doc)) {
        fail(409, 'atlas-not-ready', '请先生成章总览，再生成例题/习题层')
      }
      const force = action === 'retry'
      if (!force && layersFresh(current.layers, context.currentHash)) {
        if (normalized.changed) await ST.writeBundle(context.library, context.book, context.storageCode, current)
        return { kind: 'cached', rev: current.rev }
      }
      if (totalActiveJobs() >= MINDMAP_MAX_JOBS) {
        fail(429, 'too-many-jobs', '同时生成的任务太多，请等前面的任务完成后再试')
      }
      let material
      let prompt
      try {
        material = P.buildLayerMaterial(context.source, { bundle: current })
        const built = G.buildLayerPrompt(material)
        prompt = `${built.system}\n\n${built.user}`
      } catch (error) {
        if (error instanceof S.MindmapValidationError) {
          fail(400, 'invalid-request', cleanMessage(error.message, 300), { errors: error.errors })
        }
        throw error
      }
      const startedAt = nowMs()
      const job = {
        id: `mmjob-${randomUUID()}`,
        key,
        kind: 'layer',
        layer,
        state: 'generating',
        startedAt,
        controller: new AbortController(),
        cancelled: false,
        atlasSig: atlasSignature(current),
        sourceHash: context.currentHash,
        book: context.book,
        code: context.storageCode,
      }
      const placeholder = withLayerGenerating(current, startedAt)
      activeLayerJobs.set(key, job)
      try {
        await ST.writeBundle(context.library, context.book, context.storageCode, placeholder)
      } catch {
        if (activeLayerJobs.get(key) === job) activeLayerJobs.delete(key)
        fail(500, 'job-start-failed', '无法创建图层生成任务，请稍后重试')
      }
      return {
        kind: 'accepted',
        rev: placeholder.rev,
        job,
        input: {
          context,
          material,
          prompt,
          llm: model.llm,
          selection: model.selection,
          reasoningEffort: model.reasoningEffort,
          routingId: `session-math-figure-mmlayer-${randomUUID()}`,
        },
      }
    })
    if (outcome.kind === 'accepted') {
      void runLayerJob(outcome.job, outcome.input)
      return { accepted: true, status: 'generating', layer, rev: outcome.rev, jobId: outcome.job.id }
    }
    if (outcome.kind === 'dedup') {
      return { accepted: true, deduplicated: true, status: 'generating', layer, rev: outcome.rev, jobId: outcome.jobId }
    }
    return { accepted: false, cached: true, status: 'done', layer, rev: outcome.rev }
  }

  /**
   * Mark one map's status as `generating` (keeps old doc/prev, clears error,
   * bumps bundle.rev). Content `map.rev` is not touched by a placeholder.
   * @param {object} bundle - current bundle.
   * @param {string} mapId - target map id.
   * @param {number} now - clock.
   * @returns {object} new bundle.
   */
  function withGenerating(bundle, mapId, now) {
    const map = bundle.maps[mapId]
    const nextMap = { ...map, status: 'generating', updatedAt: now }
    delete nextMap.error
    return { ...bundle, rev: bundle.rev + 1, updatedAt: now, maps: { ...bundle.maps, [mapId]: nextMap } }
  }

  /**
   * Mark both layer tables as `generating` (keeps old items, clears error,
   * bumps bundle.rev).
   * @param {object} bundle - current bundle.
   * @param {number} now - clock.
   * @returns {object} new bundle.
   */
  function withLayerGenerating(bundle, now) {
    const layers = {}
    for (const key of LAYER_KEYS) {
      const old = isRecord(bundle.layers?.[key]) ? bundle.layers[key] : { status: 'none', items: [] }
      const next = { ...old, status: 'generating', updatedAt: now }
      delete next.error
      layers[key] = next
    }
    return { ...bundle, rev: bundle.rev + 1, updatedAt: now, layers }
  }

  /* ------------------------------------------------------- HTTP plumbing -- */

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
   * Send one HTML response with no-store caching and optional extra headers.
   * @param {object} response - Node ServerResponse.
   * @param {number} status - HTTP status.
   * @param {string} html - HTML text.
   * @param {object} [extraHeaders] - additional headers (e.g. content-disposition).
   * @returns {void}
   */
  function sendHtml(response, status, html, extraHeaders = {}) {
    if (response.writableEnded || response.destroyed) return
    response.writeHead(status, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': String(Buffer.byteLength(html)),
      ...extraHeaders,
    })
    response.end(html)
  }

  /**
   * Map a thrown error onto the flat contract error JSON
   * `{ok:false, code, message, errors?, currentRev?}`. Internal errors never
   * expose their message (it could carry a local absolute path).
   * @param {object} response - Node ServerResponse.
   * @param {unknown} error - thrown error.
   * @returns {void}
   */
  function sendError(response, error) {
    if (error instanceof MindmapServiceError) {
      sendJson(response, error.status, { ok: false, code: error.code, message: error.message, ...error.extra })
      return
    }
    if (error instanceof S.MindmapConflictError) {
      if (error.code === 'unknown-map') {
        sendJson(response, 404, { ok: false, code: 'unknown-map', message: '这张图不存在或已被删除', mapId: error.mapId ?? '' })
        return
      }
      if (error.code === 'invalid-base-rev') {
        sendJson(response, 400, {
          ok: false,
          code: 'invalid-base-rev',
          message: '缺少或非法的 baseRev',
          errors: [{ path: 'baseRev', code: 'invalid-base-rev', message: 'baseRev 必须是非负整数' }],
        })
        return
      }
      sendJson(response, 409, { ok: false, code: 'stale-revision', message: '图已被更新，请刷新后再试', currentRev: error.currentRev, mapId: error.mapId ?? '' })
      return
    }
    if (error instanceof S.MindmapValidationError) {
      sendJson(response, 400, {
        ok: false,
        code: 'invalid-document',
        message: cleanMessage(error.message, 500) || '思维导图数据不合法',
        errors: Array.isArray(error.errors) ? error.errors : [],
      })
      return
    }
    sendJson(response, 500, { ok: false, code: 'internal-error', message: '服务内部错误，请稍后重试' })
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
      code: 'method-not-allowed',
      message: `这个接口只接受 ${wanted}`,
    })
    return false
  }

  /**
   * Read a bounded JSON object body. A present non-JSON content type is 415;
   * any JSON body that is not an object is 400.
   * @param {object} request - Node IncomingMessage.
   * @returns {Promise<Record<string, unknown>>} parsed object.
   */
  async function readBody(request) {
    const headers = isRecord(request?.headers) ? request.headers : {}
    const contentType = typeof headers['content-type'] === 'string' ? headers['content-type'].toLowerCase() : ''
    if (contentType !== '' && !contentType.includes('application/json') && !contentType.includes('+json')) {
      fail(415, 'unsupported-media-type', '只接受 application/json 请求体')
    }
    const chunks = []
    let size = 0
    try {
      for await (const chunk of request) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        size += buffer.length
        if (size > MINDMAP_BODY_LIMIT) fail(413, 'too-large', '请求体过大')
        chunks.push(buffer)
      }
    } catch (error) {
      if (error instanceof MindmapServiceError) throw error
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
   * Reject unknown body fields with a 400 carrying `errors` (map-save and all
   * other POST bodies stay strict).
   * @param {Record<string, unknown>} body - parsed body.
   * @param {string[]} allowed - accepted keys.
   * @returns {void}
   */
  function rejectUnknownFields(body, allowed) {
    const errors = []
    for (const key of Object.keys(body)) {
      if (!allowed.includes(key)) errors.push({ path: key, code: 'unknown-field', message: `不支持的字段：${key}` })
    }
    if (errors.length > 0) {
      fail(400, 'invalid-body', `请求包含不支持的字段：${errors.map(item => item.path).join('、')}`, { errors })
    }
  }

  /**
   * @param {Record<string, unknown>} body - parsed body.
   * @param {string} key - field name.
   * @returns {string} trimmed non-empty string.
   */
  function requiredString(body, key) {
    if (typeof body[key] !== 'string' || body[key].trim() === '') {
      fail(400, 'invalid-body', `缺少 ${key}`, {
        errors: [{ path: key, code: 'missing-field', message: `${key} 必须是非空字符串` }],
      })
    }
    return body[key].trim()
  }

  /**
   * @param {unknown} value - submitted `baseRev`.
   * @param {{required?: boolean}} [options] - whether the field is mandatory.
   * @returns {number|undefined} the validated revision.
   */
  function parseBaseRev(value, options = {}) {
    if (value === undefined || value === null) {
      if (options.required === true) {
        fail(400, 'invalid-base-rev', '缺少 baseRev', {
          errors: [{ path: 'baseRev', code: 'invalid-base-rev', message: 'baseRev 必须是非负整数' }],
        })
      }
      return undefined
    }
    if (!Number.isInteger(value) || value < 0) {
      fail(400, 'invalid-base-rev', 'baseRev 必须是非负整数', {
        errors: [{ path: 'baseRev', code: 'invalid-base-rev', message: 'baseRev 必须是非负整数' }],
      })
    }
    return value
  }

  /**
   * Turn a `MindmapConflictError` verdict into the right HTTP error.
   * @param {S.MindmapConflictError} error - conflict error.
   * @returns {never} always throws.
   */
  function failFromConflict(error) {
    if (error.code === 'unknown-map') fail(404, 'unknown-map', '这张图不存在或已被删除', { mapId: error.mapId ?? '' })
    if (error.code === 'invalid-base-rev') {
      fail(400, 'invalid-base-rev', '缺少或非法的 baseRev', {
        errors: [{ path: 'baseRev', code: 'invalid-base-rev', message: 'baseRev 必须是非负整数' }],
        mapId: error.mapId ?? '',
      })
    }
    fail(409, 'stale-revision', '图已被更新，请刷新后再试', { currentRev: error.currentRev, mapId: error.mapId ?? '' })
  }

  /**
   * @param {URL} url - parsed request URL.
   * @param {string} key - param name.
   * @returns {string} param or ''.
   */
  const queryOf = (url, key) => url.searchParams.get(key) ?? ''

  /** @param {URL} url @returns {'light'|'dark'} theme param. */
  const themeOf = (url) => (queryOf(url, 'theme') === 'dark' ? 'dark' : 'light')

  /**
   * Renderer module resolution: injected `render` object wins; otherwise
   * `./html.js` is imported lazily (so state/mutation routes work before the
   * D-page renderer exists).
   * @returns {Promise<object>} renderer module.
   */
  async function rendererOf() {
    if (injectedRender !== null) return injectedRender
    if (rendererModule !== null) return rendererModule
    try {
      rendererModule = await import('./html.js')
      return rendererModule
    } catch {
      fail(503, 'renderer-unavailable', '思维导图页面渲染器尚不可用，请稍后再试')
    }
  }

  /**
   * @param {object} view - mindmap view.
   * @param {{mode?: string}} [opts] - render options.
   * @returns {Promise<string>} full HTML page.
   */
  async function renderPage(view, opts) {
    const renderer = await rendererOf()
    if (typeof renderer.renderMindmapPage !== 'function') {
      fail(503, 'renderer-unavailable', '思维导图页面渲染器尚不可用，请稍后再试')
    }
    let html
    try {
      html = await renderer.renderMindmapPage(view, opts)
    } catch (error) {
      if (error instanceof MindmapServiceError) throw error
      fail(500, 'render-failed', '渲染思维导图页面失败')
    }
    if (typeof html !== 'string') fail(500, 'render-failed', '渲染思维导图页面失败')
    return html
  }

  /**
   * @param {object} view - mindmap view.
   * @param {string} mapId - map id.
   * @returns {Promise<string>} canvas fragment HTML.
   */
  async function renderFragment(view, mapId) {
    const renderer = await rendererOf()
    if (typeof renderer.renderMindmapFragment !== 'function') {
      fail(503, 'renderer-unavailable', '思维导图页面渲染器尚不可用，请稍后再试')
    }
    let html
    try {
      html = await renderer.renderMindmapFragment(view, mapId)
    } catch (error) {
      if (error instanceof MindmapServiceError) throw error
      fail(500, 'render-failed', '渲染思维导图页面失败')
    }
    if (typeof html !== 'string') fail(500, 'render-failed', '渲染思维导图页面失败')
    return html
  }

  /* ------------------------------------------------------------ routes -- */

  /**
   * GET `/math-figure/map` — full app-mode page. Missing bundle renders the
   * empty atlas page (`status:'none'`) without writing anything.
   * @param {URL} url - request URL.
   * @param {object} response - ServerResponse.
   * @returns {Promise<void>} resolves after the response ends.
   */
  async function handleMapPage(url, response) {
      const context = await chapterOf(queryOf(url, 'book'), queryOf(url, 'code'), queryOf(url, 'section'))
    const { bundle } = await readDisplay(context)
    const view = viewOf(context, bundle, { theme: themeOf(url), mode: 'app', mapId: queryOf(url, 'mapId') })
    const html = await renderPage(view)
    sendHtml(response, 200, html)
  }

  /**
   * GET `/math-figure/map-view` — JSON view + fragments for every map + light
   * per-map state. Two tabs polling this share one bundle revision.
   * @param {URL} url - request URL.
   * @param {object} response - ServerResponse.
   * @returns {Promise<void>} resolves after the response ends.
   */
  async function handleMapView(url, response) {
    const context = await chapterOf(queryOf(url, 'book'), queryOf(url, 'code'), queryOf(url, 'section'))
    const { bundle, exists } = await readDisplay(context)
    const theme = themeOf(url)
    const mapId = queryOf(url, 'mapId')
    const view = viewOf(context, bundle, { theme, mode: 'app', mapId })
    const fragments = {}
    const state = {}
    for (const id of Object.keys(bundle.maps)) {
      fragments[id] = await renderFragment(view, id)
      state[id] = viewStateOf(bundle.maps[id])
    }
    const payload = {
      ok: true,
      rev: bundle.rev,
      atlas: view.atlas,
      book: context.book,
      code: context.code,
      bookTitle: context.bookTitle,
      chapterTitle: context.chapterTitle,
      sectionId: context.sectionId || '',
      sectionTitle: context.sectionTitle || '',
      sectionNumber: context.sectionNumber || '',
      scope: context.sectionId === '' ? 'chapter' : 'section',
      theme,
      mode: 'app',
      initialMapId: view.initialMapId,
      maps: bundle.maps,
      layers: bundle.layers,
      searchIndex: view.searchIndex,
      generator: bundle.generator,
      sourceHash: bundle.sourceHash,
      fragments,
      state,
      meta: { generator: bundle.generator, sourceHash: bundle.sourceHash },
      exerciseUrlBase: view.exerciseUrlBase,
      exists,
    }
    sendJson(response, 200, payload)
  }

  /**
   * GET `/math-figure/map-state` — light polling/state payload (no doc bodies).
   * @param {URL} url - request URL.
   * @param {object} response - ServerResponse.
   * @returns {Promise<void>} resolves after the response ends.
   */
  async function handleMapState(url, response) {
    const context = await chapterOf(queryOf(url, 'book'), queryOf(url, 'code'), queryOf(url, 'section'))
    const { bundle, exists } = await readDisplay(context)
    const maps = {}
    for (const [id, map] of Object.entries(bundle.maps)) maps[id] = stateSummaryOf(map)
    const layers = {
      examples: layerSummaryOf(bundle.layers?.examples),
      exercises: layerSummaryOf(bundle.layers?.exercises),
    }
    const jobs = [...activeJobs.values()]
      .filter(job => job.book === context.book && job.code === context.storageCode)
      .map(job => ({ mapId: job.mapId, phase: 'running' }))
      .sort((left, right) => left.mapId.localeCompare(right.mapId))
    sendJson(response, 200, {
      ok: true,
      rev: bundle.rev,
      atlas: typeof bundle.atlas === 'string' && bundle.atlas !== '' ? bundle.atlas : S.ATLAS_MAP_ID,
      sectionId: context.sectionId || '',
      sectionTitle: context.sectionTitle || '',
      sectionNumber: context.sectionNumber || '',
      scope: context.sectionId === '' ? 'chapter' : 'section',
      exists,
      maps,
      layers,
      jobs,
      sourceHash: bundle.sourceHash,
      currentSourceHash: context.currentHash,
    })
  }

  /**
   * GET `/math-figure/map-export` — self-contained HTML attachment built from an
   * export-only projection (done maps keep docs; everything else is an entry
   * card). The renderer receives `mode:'export'`; the route itself performs no
   * model call and no write.
   * @param {URL} url - request URL.
   * @param {object} response - ServerResponse.
   * @returns {Promise<void>} resolves after the response ends.
   */
  async function handleMapExport(url, response) {
    const context = await chapterOf(queryOf(url, 'book'), queryOf(url, 'code'), queryOf(url, 'section'))
    const { bundle } = await readDisplay(context)
    const exported = exportBundleOf(bundle, context.currentHash)
    const view = viewOf(context, exported, { theme: themeOf(url), mode: 'export', mapId: queryOf(url, 'mapId') })
    const html = await renderPage(view, { mode: 'export' })
    const filename = exportFilenameOf(context)
    const disposition = `attachment; filename="mindmap.html"; filename*=UTF-8''${encodeRFC5987(filename)}`
    sendHtml(response, 200, html, { 'content-disposition': disposition })
  }

  /**
   * Build the download name: book title + chapter title + `思维导图.html`,
   * with path separators / control characters removed.
   * @param {object} context - canonical chapter context.
   * @returns {string} safe file name ending in `.html`.
   */
  function exportFilenameOf(context) {
    const sectionLabel = context.sectionId === ''
      ? ''
      : `${context.sectionNumber === '' ? '' : `§${context.sectionNumber} `}${context.sectionTitle}`.trim()
    const parts = [context.bookTitle, context.chapterTitle, sectionLabel]
      .map(sanitizeFilenamePart)
      .filter(part => part !== '')
    const stem = parts.length > 0 ? `${parts.join(' ')} 思维导图` : '思维导图'
    return `${[...stem].slice(0, 150).join('')}.html`
  }

  /**
   * @param {unknown} value - title part.
   * @returns {string} filename-safe text.
   */
  function sanitizeFilenamePart(value) {
    const sanitized = String(value ?? '')
      .replace(/[\u0000-\u001F\u007F]/gu, ' ')
      .replace(/[\\/:*?"<>|]/gu, ' ')
      .replace(/\s+/gu, ' ')
      .trim()
      .replace(/[. ]+$/u, '')
    const chars = [...sanitized]
    return chars.length > 80 ? chars.slice(0, 80).join('') : sanitized
  }

  /**
   * RFC 5987 attribute encoding for `filename*=UTF-8''…`.
   * @param {string} text - raw file name.
   * @returns {string} percent-encoded value.
   */
  function encodeRFC5987(text) {
    return encodeURIComponent(text).replace(/['()*]/gu, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
  }

  /**
   * POST `/math-figure/map-generate` — new/revise/retry/rebuild one map.
   * @param {object} request - IncomingMessage.
   * @param {object} response - ServerResponse.
   * @param {string} method - HTTP method.
   * @returns {Promise<void>} resolves after the response ends.
   */
  async function handleGenerate(request, response, method) {
    if (!allowsMethod(response, method, 'POST')) return
    if (!isSameOriginRequest(request)) fail(403, 'cross-origin', '拒绝跨站写入')
    const body = await readBody(request)
    rejectUnknownFields(body, GENERATE_FIELDS)
    const book = requiredString(body, 'book')
    const code = requiredString(body, 'code')
    const mapId = requireMapId(body.mapId)
    const mode = body.mode === undefined ? 'new' : body.mode
    if (!MAP_MODES.includes(mode)) {
      fail(400, 'invalid-mode', 'mode 只能是 new、revise、retry 或 rebuild', {
        errors: [{ path: 'mode', code: 'invalid-mode', message: `mode 只能是 ${MAP_MODES.join(' / ')}` }],
      })
    }
    if (body.instruction !== undefined && typeof body.instruction !== 'string') {
      fail(400, 'invalid-body', 'instruction 必须是字符串', {
        errors: [{ path: 'instruction', code: 'invalid-type', message: 'instruction 必须是字符串' }],
      })
    }
    const instruction = typeof body.instruction === 'string' ? body.instruction.trim() : ''
    if ([...instruction].length > MAX_INSTRUCTION_CHARS) {
      fail(400, 'instruction-too-long', `修改要求最长 ${MAX_INSTRUCTION_CHARS} 字`)
    }
    if (mode === 'revise' && instruction === '') {
      fail(400, 'empty-instruction', '修订需要填写修改要求', {
        errors: [{ path: 'instruction', code: 'empty-field', message: '修改要求不能为空' }],
      })
    }
    const baseRev = parseBaseRev(body.baseRev)
    if (body.force !== undefined && typeof body.force !== 'boolean') {
      fail(400, 'invalid-body', 'force 必须是布尔值', {
        errors: [{ path: 'force', code: 'invalid-type', message: 'force 必须是布尔值' }],
      })
    }
    const force = body.force === true || mode === 'rebuild'
    if (body.theme !== undefined && body.theme !== 'light' && body.theme !== 'dark') {
      fail(400, 'invalid-body', 'theme 只能是 light 或 dark', {
        errors: [{ path: 'theme', code: 'invalid-value', message: 'theme 只能是 light 或 dark' }],
      })
    }
    const context = await chapterOf(book, code, typeof body.section === 'string' ? body.section : '')
    if (context.source === null) fail(409, 'no-source', '这一章还没有可用的章节原文，无法生成思维导图')
    const model = await resolveModel(body.choice)
    const key = mapJobKey(context.book, context.storageCode, mapId)
    const now = nowMs()
    let outcome
    try {
      outcome = await ST.withBundleLock(context.library, context.book, context.storageCode, async () => {
        const read = await ST.readBundle(context.library, context.book, context.storageCode)
        if (read.status === 'invalid') fail(500, 'bundle-invalid', '本章思维导图数据损坏，无法读取；请删除整包后重试')
        const base = read.status === 'ok'
          ? read.bundle
          : S.createEmptyBundle(context.book, context.code, context.currentHash, { now: 0, ...(context.sectionId === '' ? {} : { atlasTitle: '本节思维导图' }) })
        const normalized = interruptedState(base, now, context.book, context.storageCode)
        const current = normalized.bundle
        const running = activeJobs.get(key)
        if (running !== undefined) return { kind: 'dedup', rev: current.rev, jobId: running.id }
        if (totalActiveJobs() >= MINDMAP_MAX_JOBS) {
          fail(429, 'too-many-jobs', '同时生成的任务太多，请等前面的任务完成后再试')
        }
        const map = own(current.maps, mapId) ? current.maps[mapId] : null
        if (map === null) fail(404, 'unknown-map', '这张图不存在或已被删除', { mapId })
        if (baseRev !== undefined) {
          const verdict = S.checkRev(current, mapId, baseRev)
          if (!verdict.ok) {
            if (verdict.code === 'stale-revision') {
              fail(409, 'stale-revision', '图已被更新，请刷新后再试', { currentRev: verdict.currentRev, mapId })
            }
            fail(400, 'invalid-base-rev', '缺少或非法的 baseRev', {
              errors: [{ path: 'baseRev', code: 'invalid-base-rev', message: 'baseRev 必须是非负整数' }],
              mapId,
            })
          }
        }
        if (mode === 'revise') {
          if (!isRecord(map.doc)) fail(400, 'no-doc', '这张图还没有已生成的内容，不能修订；请先生成', { mapId })
        } else if (!force && mapFresh(current, map, context.currentHash)) {
          if (normalized.changed) await ST.writeBundle(context.library, context.book, context.storageCode, current)
          return { kind: 'cached', rev: current.rev, mapId }
        }
        let prompt
        try {
          prompt = promptFor(current, context.source, mapId, map.kind, mode, instruction, context.sectionId !== '')
        } catch (error) {
          if (error instanceof S.MindmapValidationError) {
            fail(400, 'invalid-request', cleanMessage(error.message, 300), { errors: error.errors })
          }
          throw error
        }
        const startedAt = nowMs()
        const job = {
          id: `mmjob-${randomUUID()}`,
          key,
          mapId,
          mode,
          book: context.book,
          code: context.storageCode,
          state: 'generating',
          startedAt,
          controller: new AbortController(),
          cancelled: false,
          shouldAutoLayer: false,
          sourceHash: context.currentHash,
        }
        const placeholder = withGenerating(current, mapId, startedAt)
        activeJobs.set(key, job)
        try {
          await ST.writeBundle(context.library, context.book, context.storageCode, placeholder)
        } catch {
          if (activeJobs.get(key) === job) activeJobs.delete(key)
          fail(500, 'job-start-failed', '无法创建生成任务，请稍后重试')
        }
        return {
          kind: 'accepted',
          rev: placeholder.rev,
          job,
          input: {
            context,
            mode,
            mapId,
            instruction,
            baseRev,
            currentHash: context.currentHash,
            prompt,
            llm: model.llm,
            selection: model.selection,
            reasoningEffort: model.reasoningEffort,
            routingId: `session-math-figure-mm-${randomUUID()}`,
          },
        }
      })
    } catch (error) {
      if (error instanceof S.MindmapConflictError) failFromConflict(error)
      if (error instanceof S.MindmapValidationError) {
        fail(400, 'invalid-request', cleanMessage(error.message, 300), { errors: error.errors })
      }
      throw error
    }
    if (outcome.kind === 'accepted') {
      void runMapJob(outcome.job, outcome.input)
      sendJson(response, 202, { ok: true, accepted: true, mapId, status: 'generating', rev: outcome.rev, jobId: outcome.job.id })
      return
    }
    if (outcome.kind === 'dedup') {
      sendJson(response, 200, {
        ok: true, accepted: true, dedup: true, deduplicated: true, mapId, status: 'generating', rev: outcome.rev, jobId: outcome.jobId,
      })
      return
    }
    sendJson(response, 200, { ok: true, cached: true, mapId, status: 'done', rev: outcome.rev })
  }

  /**
   * POST `/math-figure/map-save` — title/summary/stored-doc edit of exactly one
   * map (`applyDocRev`). Old doc → prev; `map.rev`/`bundle.rev` bump. Invalid
   * input rejects the whole request and the old bundle stays byte-identical.
   * @param {object} request - IncomingMessage.
   * @param {object} response - ServerResponse.
   * @param {string} method - HTTP method.
   * @returns {Promise<void>} resolves after the response ends.
   */
  async function handleSave(request, response, method) {
    if (!allowsMethod(response, method, 'POST')) return
    if (!isSameOriginRequest(request)) fail(403, 'cross-origin', '拒绝跨站写入')
    const body = await readBody(request)
    rejectUnknownFields(body, SAVE_FIELDS)
    const book = requiredString(body, 'book')
    const code = requiredString(body, 'code')
    const mapId = requireMapId(body.mapId)
    const baseRev = parseBaseRev(body.baseRev, { required: true })
    if (body.doc === undefined && body.title === undefined && body.summary === undefined) {
      fail(400, 'empty-update', '没有要保存的改动（title、summary、doc 至少给一个）')
    }
    if (body.title !== undefined && typeof body.title !== 'string') {
      fail(400, 'invalid-body', 'title 必须是字符串', { errors: [{ path: 'title', code: 'invalid-type', message: 'title 必须是字符串' }] })
    }
    if (body.summary !== undefined && typeof body.summary !== 'string') {
      fail(400, 'invalid-body', 'summary 必须是字符串', { errors: [{ path: 'summary', code: 'invalid-type', message: 'summary 必须是字符串' }] })
    }
    if (body.doc !== undefined && !isRecord(body.doc)) {
      fail(400, 'invalid-document', 'doc 必须是 JSON 对象', {
        errors: [{ path: 'doc', code: 'expected-object', message: 'doc 必须是 JSON 对象（存储态）' }],
      })
    }
    const context = await chapterOf(book, code, typeof body.section === 'string' ? body.section : '')
    const now = nowMs()
    let result
    try {
      result = await ST.withBundleLock(context.library, context.book, context.storageCode, async () => {
        const read = await ST.readBundle(context.library, context.book, context.storageCode)
        if (read.status === 'invalid') fail(500, 'bundle-invalid', '本章思维导图数据损坏，无法读取；请删除整包后重试')
        if (read.status === 'missing') fail(404, 'unknown-map', '这张图不存在或已被删除', { mapId })
        const current = interruptedState(read.bundle, now, context.book, context.storageCode).bundle
        const map = own(current.maps, mapId) ? current.maps[mapId] : null
        if (map === null) fail(404, 'unknown-map', '这张图不存在或已被删除', { mapId })
        const verdict = S.checkRev(current, mapId, baseRev)
        if (!verdict.ok) {
          if (verdict.code === 'stale-revision') {
            fail(409, 'stale-revision', '图已被更新，请刷新后再试', { currentRev: verdict.currentRev, mapId })
          }
          fail(400, 'invalid-base-rev', '缺少或非法的 baseRev', {
            errors: [{ path: 'baseRev', code: 'invalid-base-rev', message: 'baseRev 必须是非负整数' }],
            mapId,
          })
        }
        if (!isRecord(map.doc)) {
          fail(409, 'no-doc', '这张图还没有已生成的内容，不能保存标题或摘要；请先生成', { mapId })
        }
        const doc = body.doc !== undefined ? body.doc : map.doc
        const beforeAtlasDoc = current.maps[S.ATLAS_MAP_ID]?.doc
        let next
        try {
          next = S.applyDocRev(current, mapId, doc, {
            baseRev,
            now,
            ...(body.title === undefined ? {} : { title: body.title }),
            ...(body.summary === undefined ? {} : { summary: body.summary }),
            sourceHash: context.currentHash,
          })
        } catch (error) {
          if (error instanceof S.MindmapConflictError) failFromConflict(error)
          if (error instanceof S.MindmapValidationError) {
            fail(400, 'invalid-document', '保存的内容未通过校验，旧图未改动', { errors: error.errors })
          }
          throw error
        }
        if (mapId === S.ATLAS_MAP_ID) {
          const afterAtlasDoc = next.maps[S.ATLAS_MAP_ID]?.doc
          if (JSON.stringify(beforeAtlasDoc ?? null) !== JSON.stringify(afterAtlasDoc ?? null)) {
            next = { ...next, layers: emptyLayers() }
            cancelLayerJob(context.book, context.storageCode)
          }
        }
        const saved = await ST.writeBundle(context.library, context.book, context.storageCode, next)
        return { rev: saved.bundle.rev, mapRev: saved.bundle.maps[mapId].rev }
      })
    } catch (error) {
      if (error instanceof S.MindmapConflictError) failFromConflict(error)
      if (error instanceof S.MindmapValidationError) {
        fail(400, 'invalid-document', '保存的内容未通过校验，旧图未改动', { errors: error.errors })
      }
      throw error
    }
    sendJson(response, 200, { ok: true, rev: result.rev, mapRev: result.mapRev, mapId })
  }

  /**
   * POST `/math-figure/map-undo` — swap current/prev of one map (second undo is
   * redo). Atlas doc changes reset layers (no auto layer job; manual retry via
   * map-layer).
   * @param {object} request - IncomingMessage.
   * @param {object} response - ServerResponse.
   * @param {string} method - HTTP method.
   * @returns {Promise<void>} resolves after the response ends.
   */
  async function handleUndo(request, response, method) {
    if (!allowsMethod(response, method, 'POST')) return
    if (!isSameOriginRequest(request)) fail(403, 'cross-origin', '拒绝跨站写入')
    const body = await readBody(request)
    rejectUnknownFields(body, UNDO_FIELDS)
    const book = requiredString(body, 'book')
    const code = requiredString(body, 'code')
    const mapId = requireMapId(body.mapId)
    const baseRev = parseBaseRev(body.baseRev, { required: true })
    const context = await chapterOf(book, code, typeof body.section === 'string' ? body.section : '')
    const now = nowMs()
    let result
    try {
      result = await ST.withBundleLock(context.library, context.book, context.storageCode, async () => {
        const read = await ST.readBundle(context.library, context.book, context.storageCode)
        if (read.status === 'invalid') fail(500, 'bundle-invalid', '本章思维导图数据损坏，无法读取；请删除整包后重试')
        if (read.status === 'missing') fail(404, 'unknown-map', '这张图不存在或已被删除', { mapId })
        const current = interruptedState(read.bundle, now, context.book, context.storageCode).bundle
        const map = own(current.maps, mapId) ? current.maps[mapId] : null
        if (map === null) fail(404, 'unknown-map', '这张图不存在或已被删除', { mapId })
        const verdict = S.checkRev(current, mapId, baseRev)
        if (!verdict.ok) {
          if (verdict.code === 'stale-revision') {
            fail(409, 'stale-revision', '图已被更新，请刷新后再试', { currentRev: verdict.currentRev, mapId })
          }
          fail(400, 'invalid-base-rev', '缺少或非法的 baseRev', {
            errors: [{ path: 'baseRev', code: 'invalid-base-rev', message: 'baseRev 必须是非负整数' }],
            mapId,
          })
        }
        if (!isRecord(map.prev) || !isRecord(map.doc)) {
          fail(409, 'nothing-to-undo', '没有可撤销的上一版', { mapId })
        }
        const beforeAtlasDoc = current.maps[S.ATLAS_MAP_ID]?.doc
        let next
        try {
          next = S.undoMap(current, mapId, { baseRev, now })
        } catch (error) {
          if (error instanceof S.MindmapConflictError) failFromConflict(error)
          if (error instanceof S.MindmapValidationError) {
            if (error.errors?.[0]?.code === 'no-prev') fail(409, 'nothing-to-undo', '没有可撤销的上一版', { mapId })
            fail(400, 'invalid-request', cleanMessage(error.message, 300), { errors: error.errors })
          }
          throw error
        }
        if (mapId === S.ATLAS_MAP_ID) {
          const afterAtlasDoc = next.maps[S.ATLAS_MAP_ID]?.doc
          if (JSON.stringify(beforeAtlasDoc ?? null) !== JSON.stringify(afterAtlasDoc ?? null)) {
            next = { ...next, layers: emptyLayers() }
            cancelLayerJob(context.book, context.storageCode)
          }
        }
        const saved = await ST.writeBundle(context.library, context.book, context.storageCode, next)
        return { rev: saved.bundle.rev, mapRev: saved.bundle.maps[mapId].rev }
      })
    } catch (error) {
      if (error instanceof S.MindmapConflictError) failFromConflict(error)
      if (error instanceof S.MindmapValidationError) {
        fail(400, 'invalid-request', cleanMessage(error.message, 300), { errors: error.errors })
      }
      throw error
    }
    sendJson(response, 200, { ok: true, rev: result.rev, mapRev: result.mapRev, mapId })
  }

  /**
   * POST `/math-figure/map-delete` — remove one map (atlas is refused; detaches
   * entries, keeps orphan children) or the whole bundle (`bundle:true`). Any
   * live job for the deleted target is aborted and removed from the active
   * table before the disk change, which is the tombstone its completion checks.
   * @param {object} request - IncomingMessage.
   * @param {object} response - ServerResponse.
   * @param {string} method - HTTP method.
   * @returns {Promise<void>} resolves after the response ends.
   */
  async function handleDelete(request, response, method) {
    if (!allowsMethod(response, method, 'POST')) return
    if (!isSameOriginRequest(request)) fail(403, 'cross-origin', '拒绝跨站写入')
    const body = await readBody(request)
    rejectUnknownFields(body, DELETE_FIELDS)
    const book = requiredString(body, 'book')
    const code = requiredString(body, 'code')
    if (body.bundle !== undefined && typeof body.bundle !== 'boolean') {
      fail(400, 'invalid-body', 'bundle 必须是布尔值', { errors: [{ path: 'bundle', code: 'invalid-type', message: 'bundle 必须是布尔值' }] })
    }
    if (body.bundle === true) {
      const context = await chapterOf(book, code, typeof body.section === 'string' ? body.section : '')
      let deleted = false
      await ST.withBundleLock(context.library, context.book, context.storageCode, async () => {
        cancelBundleJobs(context.book, context.storageCode)
        const result = await ST.deleteBundle(context.library, context.book, context.storageCode)
        deleted = result.deleted === true
      })
      sendJson(response, 200, { ok: true, rev: 0, bundle: true, deleted })
      return
    }
    const mapId = requireMapId(body.mapId)
    const context = await chapterOf(book, code, typeof body.section === 'string' ? body.section : '')
    const now = nowMs()
    let result
    try {
      result = await ST.withBundleLock(context.library, context.book, context.storageCode, async () => {
        const read = await ST.readBundle(context.library, context.book, context.storageCode)
        if (read.status === 'invalid') fail(500, 'bundle-invalid', '本章思维导图数据损坏，无法读取；请删除整包后重试')
        if (read.status === 'missing') fail(404, 'unknown-map', '这张图不存在或已被删除', { mapId })
        const current = interruptedState(read.bundle, now, context.book, context.storageCode).bundle
        const map = own(current.maps, mapId) ? current.maps[mapId] : null
        if (map === null) fail(404, 'unknown-map', '这张图不存在或已被删除', { mapId })
        let next
        try {
          next = S.removeMap(current, mapId, { now })
        } catch (error) {
          if (error instanceof S.MindmapValidationError) {
            if (error.errors?.[0]?.code === 'cannot-remove-atlas') {
              fail(400, 'cannot-remove-atlas', '不能删除章总览；如需清空整章请用 bundle:true 删除整包', { mapId })
            }
            fail(404, 'unknown-map', '这张图不存在或已被删除', { mapId })
          }
          throw error
        }
        // Remove the live worker before the write: a late completion re-checks
        // `activeJobs.get(key) === job` and therefore can never write back.
        cancelMapJob(context.book, context.storageCode, mapId)
        const saved = await ST.writeBundle(context.library, context.book, context.storageCode, next)
        const orphaned = Object.keys(saved.bundle.maps).filter(id => saved.bundle.maps[id].orphan === true)
        return { rev: saved.bundle.rev, orphaned }
      })
    } catch (error) {
      if (error instanceof S.MindmapValidationError) {
        fail(400, 'invalid-request', cleanMessage(error.message, 300), { errors: error.errors })
      }
      throw error
    }
    sendJson(response, 200, { ok: true, rev: result.rev, mapId, orphaned: result.orphaned })
  }

  /**
   * POST `/math-figure/map-layer` — generate/retry the combined examples +
   * exercises layer job. Single-flight per bundle; 202 on accept, 200 on
   * dedupe or a fresh cached result.
   * @param {object} request - IncomingMessage.
   * @param {object} response - ServerResponse.
   * @param {string} method - HTTP method.
   * @returns {Promise<void>} resolves after the response ends.
   */
  async function handleLayer(request, response, method) {
    if (!allowsMethod(response, method, 'POST')) return
    if (!isSameOriginRequest(request)) fail(403, 'cross-origin', '拒绝跨站写入')
    const body = await readBody(request)
    rejectUnknownFields(body, LAYER_FIELDS)
    const book = requiredString(body, 'book')
    const code = requiredString(body, 'code')
    if (body.layer !== 'examples' && body.layer !== 'exercises') {
      fail(400, 'invalid-layer', 'layer 只能是 examples 或 exercises', {
        errors: [{ path: 'layer', code: 'invalid-value', message: 'layer 只能是 examples 或 exercises' }],
      })
    }
    const action = body.action === undefined ? 'generate' : body.action
    if (action !== 'generate' && action !== 'retry') {
      fail(400, 'invalid-action', 'action 只能是 generate 或 retry', {
        errors: [{ path: 'action', code: 'invalid-value', message: 'action 只能是 generate 或 retry' }],
      })
    }
    const context = await chapterOf(book, code, typeof body.section === 'string' ? body.section : '')
    if (context.source === null) fail(409, 'no-source', '这一章还没有可用的章节原文，无法生成例题/习题层')
    const result = await startLayerJob(context, { layer: body.layer, action })
    if (result.accepted === true) {
      if (result.deduplicated === true) {
        sendJson(response, 200, {
          ok: true, accepted: true, dedup: true, deduplicated: true, layer: body.layer, status: 'generating', rev: result.rev, jobId: result.jobId,
        })
      } else {
        sendJson(response, 202, { ok: true, accepted: true, layer: body.layer, status: 'generating', rev: result.rev, jobId: result.jobId })
      }
      return
    }
    sendJson(response, 200, { ok: true, cached: true, layer: body.layer, status: 'done', rev: result.rev })
  }

  /**
   * POST `/math-figure/map-ask` — read-only Q&A about the current map,
   * optionally scoped to one selected node. The bundle is read once (never
   * repaired or written), `guide.buildAskContext` bounds and narrows the
   * visible context, and exactly one `llm.stream` call (low temperature, 60s
   * signal) produces the answer. No job is created and no later write exists,
   * so the bundle bytes are identical before and after the request.
   * @param {object} request - IncomingMessage.
   * @param {object} response - ServerResponse.
   * @param {string} method - HTTP method.
   * @returns {Promise<void>} resolves after the response ends.
   */
  async function handleAsk(request, response, method) {
    if (!allowsMethod(response, method, 'POST')) return
    if (!isSameOriginRequest(request)) fail(403, 'cross-origin', '拒绝跨站写入')
    const body = await readBody(request)
    rejectUnknownFields(body, ASK_FIELDS)
    const book = requiredString(body, 'book')
    const code = requiredString(body, 'code')
    const rawMapId = typeof body.mapId === 'string' ? body.mapId.trim() : ''
    if (rawMapId === '') {
      fail(400, 'invalid-map-id', '缺少 mapId', {
        errors: [{ path: 'mapId', code: 'missing-field', message: 'mapId 必须是非空字符串' }],
      })
    }
    const mapId = requireMapId(rawMapId)
    let nodeId = ''
    if (body.nodeId !== undefined && body.nodeId !== null) {
      if (typeof body.nodeId !== 'string') {
        fail(400, 'invalid-node', 'nodeId 必须是字符串（整图提问请省略或留空）', {
          errors: [{ path: 'nodeId', code: 'invalid-node', message: 'nodeId 必须是字符串' }],
        })
      }
      nodeId = body.nodeId.trim()
    }
    if (typeof body.question !== 'string' || body.question.trim() === '') {
      fail(400, 'empty-question', '请输入你的问题', {
        errors: [{ path: 'question', code: 'empty-field', message: 'question 不能为空' }],
      })
    }
    const question = body.question.trim()
    if (question.length > MAX_QUESTION_CHARS) {
      fail(400, 'question-too-long', `问题最长 ${MAX_QUESTION_CHARS} 字`, {
        errors: [{ path: 'question', code: 'too-long', message: `问题最长 ${MAX_QUESTION_CHARS} 字` }],
      })
    }
    const context = await chapterOf(book, code, typeof body.section === 'string' ? body.section : '')
    // Deliberately NOT `readDisplay`: that helper may persist an interrupted
    // `generating` repair. A question must leave the bundle file byte-identical.
    const read = await ST.readBundle(context.library, context.book, context.storageCode)
    if (read.status === 'invalid') fail(500, 'bundle-invalid', '本章思维导图数据损坏，无法读取；请删除整包后重试')
    if (read.status !== 'ok') fail(404, 'unknown-map', '这张图不存在或已被删除', { mapId })
    const bundle = decorateForRead(read.bundle, context.currentHash)
    const map = own(bundle.maps, mapId) ? bundle.maps[mapId] : null
    if (!isRecord(map)) fail(404, 'unknown-map', '这张图不存在或已被删除', { mapId })
    if (!isRecord(map.doc)) fail(409, 'no-doc', '这张图还没有生成，暂时不能提问；请先生成这张图', { mapId })
    let ask
    try {
      ask = G.buildAskContext(bundle, mapId, nodeId, question, { maxChars: ASK_MAX_CHARS })
    } catch (error) {
      if (error instanceof S.MindmapValidationError) {
        const codes = (Array.isArray(error.errors) ? error.errors : []).map(item => String(item?.code ?? ''))
        if (codes.includes('unknown-node')) {
          fail(400, 'invalid-node', '当前图中没有这个节点（可能已删除或不属于这张图）', {
            errors: [{ path: 'nodeId', code: 'invalid-node', message: 'nodeId 不在当前图中' }],
            mapId,
          })
        }
        if (codes.includes('unknown-map')) fail(404, 'unknown-map', '这张图不存在或已被删除', { mapId })
        if (codes.includes('empty-field')) {
          fail(400, 'empty-question', '请输入你的问题', {
            errors: [{ path: 'question', code: 'empty-field', message: 'question 不能为空' }],
          })
        }
        fail(400, 'invalid-ask', cleanMessage(error.message, 300) || '提问内容不合法')
      }
      throw error
    }
    const model = await resolveModel(body.choice)
    if (totalActiveJobs() >= MINDMAP_MAX_JOBS) {
      fail(429, 'too-many-jobs', '同时进行的生成或提问太多，请等前面的任务完成后再试')
    }
    const controller = new AbortController()
    const askToken = `mmask-${randomUUID()}`
    activeAsks.set(askToken, controller)
    let timedOut = false
    let timer = null
    // Race the model against a hard timeout: a provider that ignores `signal`
    // must not keep the HTTP request open forever. The request never writes,
    // so a late-arriving text after the race simply has no effect.
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true
        try { controller.abort() } catch {}
        reject(new MindmapAbortedError())
      }, askTimeoutMs)
    })
    let rawAnswer
    try {
      rawAnswer = await Promise.race([
        askModel({
          llm: model.llm,
          selection: model.selection,
          reasoningEffort: model.reasoningEffort,
          routingId: `session-math-figure-mmask-${randomUUID()}`,
          prompt: ask.user,
          system: `${MAP_ASK_SYSTEM_PROMPT}\n\n${ask.system}`,
          temperature: ASK_TEMPERATURE,
          signal: controller.signal,
        }),
        timeout,
      ])
    } catch {
      // Never echo provider text here: it can contain paths, keys or prompt
      // fragments. The user gets one safe, bounded message either way.
      if (timedOut) fail(502, 'ask-failed', '模型回答超时，请稍后重试')
      fail(502, 'ask-failed', '模型暂时无法回答这个问题，请稍后重试')
    } finally {
      if (timer !== null) clearTimeout(timer)
      activeAsks.delete(askToken)
    }
    const answer = String(rawAnswer ?? '').trim()
    if (answer === '') fail(502, 'ask-failed', '模型没有返回回答，请稍后重试')
    const meta = ask.meta
    sendJson(response, 200, {
      ok: true,
      answer,
      meta: {
        mapId: meta.mapId,
        rev: meta.rev,
        nodeId: meta.nodeId,
        nodeLabel: meta.nodeLabel,
        title: meta.title,
        generator: meta.generator,
        truncated: meta.truncated === true,
        adjacentCount: meta.adjacentCount,
        includedAdjacent: meta.includedAdjacent,
        kind: meta.kind,
        promptVersion: meta.promptVersion,
        maxChars: meta.maxChars,
        usedChars: meta.usedChars,
      },
    })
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
        sendJson(response, 403, { ok: false, code: 'forbidden', message: '只接受本机请求' })
        return
      }
      const url = new URL(typeof request.url === 'string' ? request.url : '/', 'http://localhost')
      const path = url.pathname.replace(/\/+$/u, '')
      const method = String(request.method ?? 'GET').toUpperCase()
      const base = MINDMAP_PREFIX

      if (path === `${base}/map`) {
        if (!allowsMethod(response, method, 'GET')) return
        await handleMapPage(url, response)
        return
      }
      if (path === `${base}/map-view`) {
        if (!allowsMethod(response, method, 'GET')) return
        await handleMapView(url, response)
        return
      }
      if (path === `${base}/map-state`) {
        if (!allowsMethod(response, method, 'GET')) return
        await handleMapState(url, response)
        return
      }
      if (path === `${base}/map-export`) {
        if (!allowsMethod(response, method, 'GET')) return
        await handleMapExport(url, response)
        return
      }
      if (path === `${base}/map-generate`) {
        await handleGenerate(request, response, method)
        return
      }
      if (path === `${base}/map-save`) {
        await handleSave(request, response, method)
        return
      }
      if (path === `${base}/map-undo`) {
        await handleUndo(request, response, method)
        return
      }
      if (path === `${base}/map-delete`) {
        await handleDelete(request, response, method)
        return
      }
      if (path === `${base}/map-layer`) {
        await handleLayer(request, response, method)
        return
      }
      if (path === `${base}/map-ask`) {
        await handleAsk(request, response, method)
        return
      }
      sendJson(response, 404, { ok: false, code: 'not-found', message: '没有这个接口' })
    } catch (error) {
      sendError(response, error)
    }
  }

  /**
   * Abort and forget every live job owned by this service (used by tests and
   * available to a host that unloads the addon). Any persisted `generating`
   * marker is turned into a retryable interrupted failure by the next read.
   * @returns {void}
   */
  function dispose() {
    const jobs = [...activeJobs.values(), ...activeLayerJobs.values()]
    activeJobs.clear()
    activeLayerJobs.clear()
    for (const controller of activeAsks.values()) {
      try { controller.abort() } catch {}
    }
    activeAsks.clear()
    for (const job of jobs) {
      job.cancelled = true
      try { job.controller.abort() } catch {}
    }
  }

  return {
    handle,
    dispose,
    /** Number of live workers (tests/introspection). */
    activeJobCount: () => totalActiveJobs(),
  }
}

/**
 * Build only the prefix handler for `ctx.webServer.register`.
 * @param {object} ctx - Cordis plugin context.
 * @param {object} [options] - injectable deps for tests (desk, llm, defaultModel, render, connection, clock).
 * @returns {(request: object, response: object) => Promise<void>} the HTTP handler.
 */
export function createMindmapRouteHandler(ctx, options = {}) {
  return createMindmapService(ctx, options).handle
}

/**
 * Double the lone backslashes inside JSON strings so LaTeX a model wrote
 * unescaped (`"\delta"`, `"\frac{a}{b}"`, `"\theta"`) becomes valid JSON text
 * instead of breaking `JSON.parse` (or worse, silently turning into a tab /
 * form-feed because `\t` / `\f` happen to be legal JSON escapes).
 *
 * Only applied after the strict parse failed. `\"` and `\\` are preserved;
 * a real `\n` inside the same broken reply becomes the two characters `\n`
 * rather than a newline — for this domain (short Chinese summaries with
 * LaTeX) keeping the formula intact is the right trade.
 * @param {string} text - candidate JSON text (may be malformed).
 * @returns {string} the repaired text (not necessarily valid JSON).
 */
function latexSafeJson(text) {
  let out = ''
  let inString = false
  let index = 0
  while (index < text.length) {
    const char = text[index]
    if (!inString) {
      out += char
      if (char === '"') inString = true
      index += 1
      continue
    }
    if (char === '"') {
      inString = false
      out += char
      index += 1
      continue
    }
    if (char === '\\') {
      const next = text[index + 1] ?? ''
      if (next === '\\' || next === '"') {
        out += '\\' + next
        index += 2
        continue
      }
      out += '\\\\' + next
      index += 2
      continue
    }
    out += char
    index += 1
  }
  return out
}

/** Control characters that an unescaped LaTeX command can turn into. */
const LATEX_CONTROL_COLLISIONS = /[\u0008\u0009\u000a\u000b\u000c\u000d]/u

/**
 * Whether any string value in a parsed object carries a control character.
 *
 * A strict `JSON.parse` is not proof the reply was intended as written: the
 * legal escapes `\b \t \n \f \r` are exactly the first two letters of `\beta`,
 * `\theta`, `\nu`, `\frac`, `\rho` etc. A model that wrote `$\frac{a}{b}$`
 * with one backslash would otherwise silently turn into a form-feed followed
 * by "rac". Such a reply is re-parsed from the LaTeX-safe form instead.
 * @param {unknown} value - parsed JSON value.
 * @returns {boolean} true when a string carries U+0008…U+000D.
 */
function hasLatexControlCollision(value) {
  if (typeof value === 'string') return LATEX_CONTROL_COLLISIONS.test(value)
  if (Array.isArray(value)) return value.some(item => hasLatexControlCollision(item))
  if (isRecord(value)) return Object.values(value).some(item => hasLatexControlCollision(item))
  return false
}

/** Strict `JSON.parse` that accepts only a JSON object. */
function parseStrictObject(text) {
  try {
    const parsed = JSON.parse(text)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

/**
 * Parse one model reply: `{...}`, a fenced block, or an object surrounded by
 * prose. Only a JSON object is accepted.
 *
 * Two real-model failures shape this parser:
 *   - unescaped LaTeX (`$\delta$`, `$\frac{a}{b}$`) makes strict JSON invalid,
 *     and the old brace scan then fell through to the first inner item object
 *     (`{address, summary}`) — producing a nonsense "unknown field address"
 *     layer error. Candidates are therefore retried in {@link latexSafeJson}
 *     form before scanning braces;
 *   - `\frac` / `\beta` / `\theta` / `\rho` / `\nu` ARE valid JSON escapes
 *     (form-feed, backspace, tab, CR, LF). A reply that parses but carries
 *     such control characters is treated as corrupted LaTeX and the repaired
 *     form is preferred when it parses.
 * @param {unknown} text - raw model output.
 * @returns {object|null} parsed object, or null.
 */
export function parseModelJson(text) {
  if (typeof text !== 'string' || text.trim() === '') return null
  const source = text.replace(/^\uFEFF/u, '')
  const candidates = []
  for (const match of source.matchAll(/```[^\n`]*\r?\n?([\s\S]*?)```/gu)) candidates.push(match[1])
  candidates.push(source)
  const seen = new Set()
  for (const candidate of candidates) {
    const trimmed = candidate.trim()
    if (trimmed === '' || seen.has(trimmed)) continue
    seen.add(trimmed)
    const repaired = latexSafeJson(trimmed)
    const forms = repaired === trimmed ? [trimmed] : [trimmed, repaired]
    // 1. Direct parse. Prefer the repaired form when the strict one carries
    //    control characters that look like corrupted LaTeX.
    let strictDirect = null
    for (const form of forms) {
      const parsed = parseStrictObject(form)
      if (parsed === null) continue
      if (form === trimmed) strictDirect = parsed
      if (!hasLatexControlCollision(parsed)) return parsed
      if (form !== trimmed) return parsed // repaired form is clean enough
    }
    if (strictDirect !== null && forms.length === 1) return strictDirect
    // 2. Brace scan (prose / broken envelope). Same preference: a clean
    //    repaired extraction wins over a strict one with control collisions.
    let strictExtracted = null
    for (const form of forms) {
      const extracted = firstJsonObject(form)
      if (extracted === null) continue
      if (form === trimmed) strictExtracted = extracted
      if (!hasLatexControlCollision(extracted)) return extracted
      if (form !== trimmed) return extracted
    }
    if (strictExtracted !== null) return strictExtracted
  }
  return null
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
