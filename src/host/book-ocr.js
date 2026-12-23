/**
 * Whole-book OCR: one confirmed plan, a Host-owned chapter loop, durable
 * per-book run records and per-batch checkpoints.
 *
 * This is deliberately a thin coordinator over the existing chapter OCR
 * service (`createOcrService`): it never talks to the OCR API itself, never
 * keeps a second OCR result store, and never starts a session just to run
 * recognition. The OCR sidecar + embedded package remain the durable truth;
 * this module only remembers which chapters the reader confirmed, how far the
 * loop got, and what had already been paid for.
 *
 * The run file is derived coordination state under `<dataDir>/book-ocr-runs/`:
 * one file per library + book (a new run replaces the old one), never part of
 * a backup, and safe to delete — the OCR results themselves live in the PDF and
 * the chapter cache. A run whose state is still `running` at Host start-up is
 * resumed automatically when its library and book still exist; a `failed` or
 * `cancelled` run is never resumed automatically.
 *
 * @module dsh-pdf-workbench/book-ocr
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { boundarySeq, ensureBaseSession } from './base-session.js'
import {
  beginPrefixBuild,
  chapterSessionsStale,
  endPrefixBuild,
  isPrefixBuilding,
  readChapterSessions,
} from './chapter-sessions.js'
import {
  formatChapterText,
  prepareChapterText,
  readChapterText,
  textLayerDamagedOf,
  textQualityOf,
} from './chapter-text.js'
import { scanOcrText } from './chapter-ocr-text.js'
import { loadCatalog } from './index-source.js'
import {
  auditOcrEmptyPages,
  formatOcrMarkdown,
  loadOcr,
  missingOcrPages,
  ocrAllowFor,
  ocrPaths,
  OCR_CNY_PER_PAGE,
  OCR_MAX_PAGES,
  OCR_MAX_WHOLE_PAGES,
  readOcrAllow,
  verifiedOcrAnchor,
} from './ocr.js'
import { ocrQualityFlagsReview, ocrQualityUsable } from './ocr-quality.js'
import { chapterPdfPath } from './pdf-source.js'

/** Version of one durable book OCR run record. */
export const BOOK_OCR_RUN_FORMAT = 1
/** Subfolder under the plugin data dir. */
export const BOOK_OCR_RUNS_DIR = 'book-ocr-runs'
/** Default status poll cadence while an OCR job runs. */
export const BOOK_OCR_DEFAULT_POLL_MS = 300
/** Per-chapter wait ceiling for one background job. */
export const BOOK_OCR_TIMEOUT_MS = 30 * 60 * 1000
/** Finished run files older than this are pruned on recovery. */
export const BOOK_OCR_RUN_TTL_MS = 30 * 24 * 60 * 60 * 1000

/** A plain object record (never null and never an array). */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A trimmed string, or ''. */
function textOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** One readable error line. */
function messageOf(error) {
  if (error === null || error === undefined) return 'unknown error'
  const detail = /** @type {{ message?: unknown }} */ (error)
  if (isRecord(detail) && typeof detail.message === 'string' && detail.message !== '') return detail.message
  return String(error)
}

/** A positive finite number, else the fallback. */
function positiveNumber(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : fallback
}

/** Round to a stable cost precision. */
function roundCny(value, digits = 6) {
  return Number((Number(value) || 0).toFixed(digits))
}

/** Unique ascending positive page numbers. */
function pageSet(values, pages = 0) {
  const limit = Number.isFinite(Number(pages)) ? Math.max(0, Math.trunc(Number(pages))) : 0
  const wanted = new Set()
  for (const value of Array.isArray(values) ? values : []) {
    const n = Number(value)
    if (Number.isInteger(n) && n >= 1 && (limit === 0 || n <= limit)) wanted.add(n)
  }
  return [...wanted].sort((left, right) => left - right)
}

/** Every page in 1..pages. */
function allPages(pages) {
  return Array.from({ length: Math.max(0, Math.trunc(Number(pages) || 0)) }, (_, index) => index + 1)
}

/** A Windows-safe identity for one library directory + book. */
function runKeyOf(libraryDir, bookId) {
  const key = `${String(libraryDir ?? '').replace(/\\/gu, '/').replace(/\/+$/u, '').toLowerCase()}\u0000${String(bookId ?? '')}`
  return createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 24)
}

/** Abort-aware sleep. */
function sleep(ms, signal) {
  return new Promise(resolve => {
    if (signal !== undefined && signal !== null && signal.aborted === true) {
      resolve()
      return
    }
    const timer = setTimeout(done, Math.max(1, ms))
    let cleanup = null
    function done() {
      if (cleanup !== null) {
        try { cleanup() } catch { /* already gone */ }
      }
      resolve()
    }
    if (signal !== undefined && signal !== null && typeof signal.addEventListener === 'function') {
      const onAbort = () => {
        clearTimeout(timer)
        done()
      }
      signal.addEventListener('abort', onAbort, { once: true })
      cleanup = () => signal.removeEventListener('abort', onAbort)
    }
  })
}

/**
 * Build the book OCR planner/runner.
 * @param {{
 *   ocr?: { start: Function, status: Function, cancel?: Function } | null,
 *   ocrVault?: object | null,
 *   ocrConfigured?: () => Promise<string | null>,
 *   config?: { dataDir?: string, toolsDir?: string },
 *   toolOutput?: (script: string, args: string[]) => Promise<string>,
 *   libraries?: { active: () => Promise<object | null>, list: () => Promise<{ items: object[] }> },
 *   sessionServices?: () => object | null,
 *   pending?: object,
 *   runsDir?: string,
 *   pollMs?: number,
 *   targetTimeoutMs?: number,
 *   runTtlMs?: number,
 *   now?: () => number,
 *   ensurePrefix?: (input: object) => Promise<object>,
 * }} deps - Host services and test seams.
 * @returns {{ plan: Function, start: Function, status: Function, cancel: Function, recover: Function, idle: Function, runFileOf: Function, runsDir: string }} the service.
 */
export function createBookOcrService(deps) {
  const options = isRecord(deps) ? deps : {}
  const ocr = isRecord(options.ocr) ? options.ocr : null
  const vault = options.ocrVault !== undefined ? options.ocrVault : null
  const config = isRecord(options.config) ? options.config : {}
  const toolOutput = typeof options.toolOutput === 'function' ? options.toolOutput : null
  const libraries = isRecord(options.libraries) && typeof options.libraries.active === 'function'
    ? options.libraries
    : null
  const runsDir = typeof options.runsDir === 'string' && options.runsDir !== ''
    ? options.runsDir
    : typeof config.dataDir === 'string' && config.dataDir !== ''
      ? join(config.dataDir, BOOK_OCR_RUNS_DIR)
      : ''
  const pollMs = positiveNumber(options.pollMs, BOOK_OCR_DEFAULT_POLL_MS)
  const targetTimeoutMs = positiveNumber(options.targetTimeoutMs, BOOK_OCR_TIMEOUT_MS)
  const runTtlMs = positiveNumber(options.runTtlMs, BOOK_OCR_RUN_TTL_MS)
  const now = typeof options.now === 'function' ? options.now : () => Date.now()

  /** runKey -> { record, promise, cancelRequested }. */
  const active = new Map()
  /** runKey -> pending record write promise (serializes atomic writes). */
  const writes = new Map()
  /** Native text verdicts, keyed by chapter + PDF identity. */
  const nativeCache = new Map()
  /** Page counts, keyed by file + stat identity. */
  const pageCountCache = new Map()

  const ocrAvailable = () => ocr !== null
    && typeof ocr.start === 'function'
    && typeof ocr.status === 'function'
  const toolsReady = () => typeof config.toolsDir === 'string' && config.toolsDir !== '' && toolOutput !== null

  function runsPath() {
    return runsDir
  }

  function runFileOf(libraryDir, bookId) {
    if (runsDir === '') return ''
    return join(runsDir, `${runKeyOf(libraryDir, bookId)}.json`)
  }

  /** Queue one atomic write of the current record snapshot. */
  function save(record) {
    const file = runFileOf(record.library?.libraryDir, record.book?.id)
    if (file === '') return Promise.resolve()
    const key = runKeyOf(record.library?.libraryDir, record.book?.id)
    record.updatedAt = now()
    const previous = writes.get(key) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(async () => {
      await mkdir(runsDir, { recursive: true })
      const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
      try {
        await writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`, 'utf8')
        // Windows can transiently refuse a replace while an indexer or a
        // reader still holds the previous file; retry the replace before
        // declaring the checkpoint lost.
        let replaced = false
        let lastError = null
        for (let attempt = 0; attempt < 4 && !replaced; attempt += 1) {
          try {
            await rename(temporary, file)
            replaced = true
          } catch (error) {
            lastError = error
            await sleep(15 * (attempt + 1))
          }
        }
        if (!replaced) throw lastError ?? new Error('run file could not be replaced')
      } catch (error) {
        await rm(temporary, { force: true }).catch(() => {})
        throw error
      }
    })
    writes.set(key, next.catch(() => {}))
    return next
  }

  /** Read one run record from disk; malformed records read as null. */
  async function loadRecord(libraryDir, bookId) {
    const file = runFileOf(libraryDir, bookId)
    if (file === '') return null
    const raw = await readFile(file, 'utf8').catch(() => null)
    if (raw === null) return null
    try {
      const parsed = JSON.parse(raw)
      if (!isRecord(parsed) || parsed.format !== BOOK_OCR_RUN_FORMAT || !isRecord(parsed.book) || !isRecord(parsed.library)) return null
      return parsed
    } catch {
      return null
    }
  }

  /** Resolve one book by id or exact title inside a library's catalog. */
  async function resolveBook(library, input) {
    const wanted = textOf(input)
    if (wanted === '') return { ok: false, status: 400, code: 'bad-book', message: '缺少 book（书名或 id）' }
    const catalog = await loadCatalog({
      fragmentDir: library.fragmentDir,
      indexPath: library.indexPath,
      libraryDir: library.libraryDir,
      artifactDir: library.artifactDir,
      coverDir: library.coverDir,
    })
    const books = Array.isArray(catalog.books) ? catalog.books : []
    const lower = wanted.toLowerCase()
    const matches = books.filter(book => book.id === wanted || book.title === wanted
      || textOf(book.id).toLowerCase() === lower || textOf(book.title).toLowerCase() === lower)
    if (matches.length === 1) return { ok: true, book: matches[0], catalog }
    if (matches.length > 1) {
      return { ok: false, status: 400, code: 'ambiguous-book', message: `书库里有 ${matches.length} 本书匹配「${wanted}」，请用 book id` }
    }
    return { ok: false, status: 404, code: 'unknown-book', message: `当前书库里没有「${wanted}」这本书` }
  }

  /** Snapshot of the active library row for a durable run. */
  function librarySnapshot(library) {
    return {
      id: textOf(library.id),
      name: textOf(library.name),
      libraryDir: textOf(library.libraryDir),
      fragmentDir: textOf(library.fragmentDir),
      artifactDir: textOf(library.artifactDir),
      coverDir: textOf(library.coverDir),
      indexPath: textOf(library.indexPath),
    }
  }

  /** Page count of one chapter: catalog range first, then PyMuPDF. */
  async function pageCountOf(chapter, source, info) {
    const from = Number(chapter.from)
    const to = Number(chapter.to)
    if (Number.isFinite(from) && Number.isFinite(to) && from > 0 && to >= from) return to - from + 1
    // The normal catalog keeps the splitter's range as a display string
    // ("9-40") rather than from/to; read that before spawning PyMuPDF.
    const rangeText = textOf(chapter.pages)
    const range = /^(\d+)\s*[-–—]\s*(\d+)$/u.exec(rangeText)
    if (range !== null) {
      const first = Number(range[1])
      const last = Number(range[2])
      if (first > 0 && last >= first) return last - first + 1
    }
    const single = /^(\d+)$/u.exec(rangeText)
    if (single !== null && Number(single[1]) > 0) return 1
    if (toolOutput === null || config.toolsDir === undefined || config.toolsDir === '') return 0
    const key = `${source}\u0000${info.size}\u0000${Math.round(info.mtimeMs)}`
    if (pageCountCache.has(key)) return pageCountCache.get(key) ?? 0
    let count = 0
    try {
      const sizes = JSON.parse(await toolOutput(join(config.toolsDir, 'pdf_pagesizes.py'), [source]))
      count = Array.isArray(sizes) ? sizes.length : 0
    } catch {
      count = 0
    }
    if (count > 0) {
      if (pageCountCache.size > 100) pageCountCache.clear()
      pageCountCache.set(key, count)
    }
    return count
  }

  /**
   * Resolve one chapter's PDF and identity.
   * @param {object} library - library row.
   * @param {object} book - catalog book row.
   * @param {object} chapter - catalog chapter row.
   * @returns {Promise<object>} `{ ok:true, source, info, pdf, pages, whole }` or a refusal.
   */
  async function targetOf(library, book, chapter) {
    const resolved = chapterPdfPath(library, book, chapter)
    if (resolved.ok !== true) {
      return { ok: false, code: resolved.reason === 'bad-name' ? 'bad-name' : 'missing-file', message: '这个文件不能作为 PDF 打开' }
    }
    const source = resolved.path
    const info = await stat(source).catch(() => null)
    if (info === null || !info.isFile()) return { ok: false, code: 'missing-file', message: '找不到这一章的 PDF 文件' }
    const pages = await pageCountOf(chapter, source, info)
    return {
      ok: true,
      source,
      info,
      pages,
      whole: chapter.whole === true,
      pdf: { size: info.size, mtimeMs: Math.round(info.mtimeMs), pages },
    }
  }

  /**
   * Read-only native text / scan verdict, mirroring `routes/ocr.js nativeOf`.
   * It uses the cached text.md only when it matches the current PDF; otherwise
   * it runs `pdf_text.py` to memory and never writes the derived cache.
   * @param {object} library - library row.
   * @param {object} book - catalog book row.
   * @param {object} chapter - catalog chapter row.
   * @param {object} target - `targetOf` result.
   * @returns {Promise<{ verdict: 'ok'|'low'|'unknown', damaged: boolean, quality: string, imageRatio: number }>} the verdict.
   */
  async function nativeOf(library, book, chapter, target) {
    const key = `${textOf(book.id)}\u0000${textOf(chapter.code)}\u0000${target.info.size}\u0000${Math.round(target.info.mtimeMs)}`
    if (nativeCache.has(key)) return nativeCache.get(key)
    let quality = 'unknown'
    let damaged = false
    let imageRatio = 0
    let scanProbed = false
    const textPath = join(library.libraryDir, '.pdfdesk', 'cache', book.id, chapter.code, 'text.md')
    let cached = null
    const metaRaw = await readFile(`${textPath}.meta.json`, 'utf8').catch(() => null)
    let meta = null
    if (metaRaw !== null) {
      try { meta = JSON.parse(metaRaw) } catch { meta = null }
    }
    const cachedText = await readChapterText(library.libraryDir, book.id, chapter.code)
    const samePdf = meta !== null && Number(meta.size) === Number(target.info.size)
      && Number(meta.mtimeMs) === Math.round(target.info.mtimeMs)
    if (cachedText !== null && samePdf) {
      cached = cachedText
      const metaQuality = meta !== null && (meta.quality === 'ok' || meta.quality === 'low') ? meta.quality : null
      const pageCount = meta !== null && Number.isFinite(Number(meta.pageCount)) && Number(meta.pageCount) > 0
        ? Number(meta.pageCount)
        : (cachedText.match(/^## 第 /gm) ?? []).length
      quality = metaQuality ?? textQualityOf(cachedText, pageCount)
      damaged = textLayerDamagedOf(cachedText)
    } else if (toolsReady()) {
      try {
        const stdout = await toolOutput(join(config.toolsDir, 'pdf_text.py'), [target.source])
        const parsed = JSON.parse(stdout)
        const pages = Array.isArray(parsed.pages) ? parsed.pages : []
        const text = formatChapterText(pages)
        quality = textQualityOf(text, pages.length)
        damaged = textLayerDamagedOf(text)
      } catch {
        quality = 'unknown'
      }
    }
    if (toolsReady()) {
      try {
        const scan = JSON.parse(await toolOutput(join(config.toolsDir, 'pdf_scan.py'), [target.source]))
        imageRatio = Number(scan !== null && typeof scan === 'object' ? scan.imageRatio : 0) || 0
        scanProbed = true
      } catch {
        imageRatio = 0
      }
    }
    const verdict = quality === 'low' || imageRatio >= 0.5
      ? 'low'
      : quality === 'ok' && scanProbed
        ? 'ok'
        : 'unknown'
    const value = { verdict, damaged, quality, imageRatio }
    if (verdict !== 'unknown') {
      if (nativeCache.size > 200) nativeCache.clear()
      nativeCache.set(key, value)
    }
    return value
  }

  /**
   * Read-only OCR facts for one chapter: cache sidecar → verified embedded
   * package → nothing. It never hydrates, embeds or updates the cache.
   * @param {object} library - library row.
   * @param {object} book - catalog book row.
   * @param {object} chapter - catalog chapter row.
   * @param {object} target - `targetOf` result.
   * @returns {Promise<object>} the facts and raw quality fields.
   */
  async function readOcrFacts(library, book, chapter, target) {
    const paths = ocrPaths(library.libraryDir, book.id, chapter.code)
    const cacheExists = (await stat(paths.json).catch(() => null))?.isFile() === true
    const cached = await loadOcr(library.libraryDir, book.id, chapter.code, target.pdf).catch(() => null)
    let sidecar = cached !== null ? cached.sidecar : null
    let stale = false
    if (sidecar === null) {
      let embedded = null
      if (vault !== null && vault !== undefined && typeof vault.readVerified === 'function') {
        try { embedded = await vault.readVerified(target.source, target.pdf) } catch { embedded = null }
      }
      if (embedded !== null && isRecord(embedded.sidecar)) {
        sidecar = embedded.sidecar
      } else if (cacheExists) {
        stale = true
      }
    }
    if (sidecar !== null) {
      try { sidecar = await auditOcrEmptyPages(vault, target.source, sidecar) } catch { /* audit is advisory */ }
    }
    const allow = await readOcrAllow(library.libraryDir, book.id, chapter.code).catch(() => null)
    const allowed = sidecar !== null && allow !== null && ocrAllowFor(allow, sidecar)
    const quality = sidecar !== null && isRecord(sidecar.quality) ? sidecar.quality : {}
    const coverage = Number(quality.coverage)
    const clean = sidecar !== null && ocrQualityUsable(quality)
    const usable = clean || allowed
    const flagsReview = sidecar !== null && !allowed && ocrQualityFlagsReview(quality)
    const reviewPages = sidecar !== null && Array.isArray(quality.needsReview)
      ? pageSet(quality.needsReview, target.pages)
      : []
    const missingPages = target.pages > 0
      ? sidecar !== null
        ? missingOcrPages(sidecar, target.pages)
        : allPages(target.pages)
      : []
    const presentPages = sidecar !== null && Array.isArray(sidecar.pages) ? sidecar.pages.length : 0
    return {
      present: sidecar !== null,
      stale,
      clean,
      usable,
      allowed,
      flagsReview,
      coverage: Number.isFinite(coverage) ? coverage : 0,
      reviewPages,
      missingPages,
      presentPages,
    }
  }

  /** Read-only shared-prefix state for one chapter. */
  async function prefixStateOf(library, book, chapter, target) {
    if (isPrefixBuilding(book.id, chapter.code)) return { state: 'building', needed: true, sessionId: '' }
    const manifest = await readChapterSessions(library.libraryDir, book.id, chapter.code).catch(() => null)
    if (manifest === null) return { state: 'missing', needed: true, sessionId: '' }
    const storedBase = isRecord(manifest.base) && textOf(manifest.base.id) !== '' && Number(manifest.base.atSeq) >= 1
      ? manifest.base
      : null
    let anchor = null
    if (chapterSessionsStale(manifest, target.pdf)) {
      anchor = await verifiedOcrAnchor(vault, target.source, target.pdf).catch(() => null)
    }
    if (chapterSessionsStale(manifest, target.pdf, anchor)) return { state: 'stale', needed: true, sessionId: '' }
    if (storedBase === null) return { state: 'missing', needed: true, sessionId: '' }
    return { state: 'ready', needed: false, sessionId: textOf(storedBase.id) }
  }

  /** A chapter-level failure with a readable code. */
  function blocked(code, message) {
    return { code, message }
  }

  /**
   * Classify one chapter for the plan. Read-only: it never writes the text
   * cache, OCR cache, PDF, run file, prefix or session.
   * @param {object} library - library row.
   * @param {object} book - catalog book row.
   * @param {object} chapter - catalog chapter row.
   * @returns {Promise<object>} the public chapter plan plus an internal `target`.
   */
  async function inspectChapter(library, book, chapter) {
    const code = textOf(chapter.code)
    const title = textOf(chapter.title)
    const result = {
      code,
      title,
      pages: 0,
      native: 'unknown',
      nativeTextDamaged: false,
      state: 'blocked',
      selectable: false,
      blockers: [],
      ocr: {
        state: 'blocked',
        needs: false,
        running: false,
        present: false,
        stale: false,
        clean: false,
        usable: false,
        allowed: false,
        coverage: 0,
        presentPages: 0,
        missingPages: [],
        reviewPages: [],
        plannedPages: 0,
        onlyPages: null,
        estimatedCny: 0,
      },
      prefix: { state: 'missing', needed: false, sessionId: '' },
    }
    let target = null
    const resolved = await targetOf(library, book, chapter)
    if (resolved.ok !== true) {
      result.blockers.push(blocked(resolved.code, resolved.message))
      return { ...result, target }
    }
    target = resolved
    result.pages = target.pages
    const native = await nativeOf(library, book, chapter, target)
    result.native = native.verdict
    result.nativeTextDamaged = native.damaged
    const facts = await readOcrFacts(library, book, chapter, target)
    const prefix = await prefixStateOf(library, book, chapter, target)
    result.prefix = {
      state: prefix.state,
      needed: native.verdict === 'low' && prefix.state !== 'ready',
      sessionId: prefix.sessionId,
    }
    const job = ocrAvailable() ? safeStatus(book.id, code) : null
    const running = job !== null && job.state === 'running'

    let state = 'missing'
    let wouldNeed = false
    let planned = null
    let blocker = null
    if (target.pages <= 0) {
      result.blockers.push(blocked('unknown-page-count', '目录里没有这一章的页数，无法估算 OCR 页数'))
    }
    if (facts.present) {
      if (facts.usable && facts.missingPages.length === 0) {
        state = facts.allowed && !facts.clean ? 'allowed' : 'ready'
      } else {
        const review = facts.allowed ? [] : facts.reviewPages
        const patch = pageSet([...facts.missingPages, ...review], target.pages)
        if (patch.length > 0) {
          planned = patch
          wouldNeed = true
          state = facts.usable ? 'partial' : review.length > 0 ? 'review' : 'partial'
        } else {
          state = 'blocked'
          blocker = blocked(
            'ocr-quality-failed',
            `现有 OCR 未通过质量门（覆盖率 ${Math.round((Number.isFinite(facts.coverage) ? facts.coverage : 0) * 100)}%）；不会自动重做完整页，可在笔记页明确放行或人工处理`,
          )
        }
      }
    } else {
      state = facts.stale ? 'stale' : 'missing'
      wouldNeed = true
      planned = null
    }

    if (native.verdict === 'ok') {
      // A usable native text layer means no OCR purchase for this chapter.
      state = 'native'
      wouldNeed = false
      planned = null
      blocker = null
    } else if (native.verdict === 'unknown' && !(facts.usable && facts.missingPages.length === 0)) {
      result.blockers.push(blocked('native-unknown', '这一章是原生文字层还是扫描件没能判断出来（通常是阅读工具包没装好）'))
    }
    if (blocker !== null) result.blockers.push(blocker)

    const plannedPages = wouldNeed ? (planned === null ? target.pages : planned.length) : 0
    const cap = target.whole === true ? OCR_MAX_WHOLE_PAGES : OCR_MAX_PAGES
    if (wouldNeed && plannedPages > cap) {
      result.blockers.push(blocked(
        'too-many-pages',
        target.whole === true
          ? `这是整本、共 ${target.pages} 页，超过整本 OCR 的 ${cap} 页上限；先按章拆分，再对需要的章做 OCR`
          : `这一章需要识别 ${plannedPages} 页，超过单次 OCR 的 ${cap} 页上限；先拆分再用`,
      ))
    }
    const runnable = wouldNeed && result.blockers.length === 0
    // A usable native text layer makes the OCR page ledger irrelevant: do not
    // report its (possibly empty) sidecar as "missing pages" in the book plan.
    const displayMissing = native.verdict === 'ok' ? [] : facts.missingPages
    const displayReview = native.verdict === 'ok' ? [] : facts.reviewPages
    result.state = result.blockers.length > 0 ? 'blocked' : state
    result.selectable = result.blockers.length === 0 && (runnable || (native.verdict === 'low' && result.prefix.needed))
    result.ocr = {
      state: result.blockers.length > 0 ? 'blocked' : state,
      needs: runnable,
      running,
      present: facts.present,
      stale: facts.stale,
      clean: facts.clean,
      usable: facts.usable,
      allowed: facts.allowed,
      coverage: facts.coverage,
      presentPages: facts.presentPages,
      missingPages: displayMissing,
      reviewPages: displayReview,
      plannedPages,
      onlyPages: runnable && planned !== null ? planned : null,
      estimatedCny: runnable ? roundCny(plannedPages * OCR_CNY_PER_PAGE, 4) : 0,
    }
    return { ...result, target }
  }

  /** Safe OCR service status read. */
  function safeStatus(bookId, code) {
    if (!ocrAvailable()) return null
    try {
      const snapshot = ocr.status(bookId, code)
      return isRecord(snapshot) ? snapshot : null
    } catch {
      return null
    }
  }

  /** Public chapter row (internal target stripped). */
  function publicChapter(chapter) {
    const { target, ...rest } = chapter
    return rest
  }

  /** Public book plan. */
  async function planFor(library, book, chapterInput) {
    const chapters = Array.isArray(book.chapters) ? book.chapters : []
    const wanted = chapterInput === undefined || chapterInput === null || chapterInput === ''
      ? null
      : (Array.isArray(chapterInput) ? chapterInput.map(textOf).filter(Boolean) : [textOf(chapterInput)])
    let chosen = chapters
    if (wanted !== null) {
      chosen = []
      for (const code of wanted) {
        const found = chapters.find(chapter => textOf(chapter.code) === code.toLowerCase())
        if (found === undefined) {
          return { ok: false, status: 404, code: 'unknown-chapter', message: `这一章不在《${textOf(book.title) || textOf(book.id)}》里：${code}` }
        }
        if (!chosen.includes(found)) chosen.push(found)
      }
    }
    const inspected = []
    for (const chapter of chosen) inspected.push(await inspectChapter(library, book, chapter))
    const chaptersOut = inspected.map(publicChapter)
    const runnable = chaptersOut.filter(chapter => chapter.ocr.needs)
    const prefixRunnable = chaptersOut.filter(chapter => chapter.native === 'low' && chapter.prefix.needed && chapter.blockers.length === 0)
    const blockedChapters = chaptersOut.filter(chapter => chapter.blockers.length > 0)
    const credential = await credentialState()
    const globalBlockers = []
    if (!ocrAvailable()) globalBlockers.push(blocked('ocr-service-unavailable', '宿主没有可用的 OCR 服务'))
    else if (credential === null) globalBlockers.push(blocked('ocr-credential-missing', '没有可用的 DeepSeek OCR 凭据；不会启动 OCR'))
    const summary = {
      chapters: chaptersOut.length,
      nativeChapters: chaptersOut.filter(chapter => chapter.native === 'ok').length,
      ocrReadyChapters: chaptersOut.filter(chapter => chapter.ocr.state === 'ready' || chapter.ocr.state === 'allowed').length,
      missingPages: chaptersOut.reduce((sum, chapter) => sum + chapter.ocr.missingPages.length, 0),
      reviewPages: chaptersOut.reduce((sum, chapter) => sum + chapter.ocr.reviewPages.length, 0),
      plannedPages: runnable.reduce((sum, chapter) => sum + chapter.ocr.plannedPages, 0),
      estimatedCny: roundCny(runnable.reduce((sum, chapter) => sum + chapter.ocr.estimatedCny, 0), 4),
      selectableChapters: chaptersOut.filter(chapter => chapter.selectable).length,
      ocrChapters: runnable.length,
      prefixChapters: prefixRunnable.length,
      blockedChapters: blockedChapters.length,
    }
    const runStatus = await statusFor(library, book.id)
    return {
      ok: true,
      action: 'book-plan',
      book: { id: textOf(book.id), title: textOf(book.title) },
      library: { id: textOf(library.id), name: textOf(library.name) },
      credential,
      serviceAvailable: ocrAvailable(),
      priceCnyPerPage: OCR_CNY_PER_PAGE,
      maxChapterPages: OCR_MAX_PAGES,
      maxWholePages: OCR_MAX_WHOLE_PAGES,
      chapters: chaptersOut,
      summary,
      blockers: globalBlockers,
      // Flattened like `book-status`: `run` is the public run snapshot (or
      // null), never a nested `{ state, active, run }` wrapper.
      ...runStatus,
      notes: {
        fee: 'OCR 按成功识别页计费（页数 × ¥1.5 / 1000 页），从 DeepSeek 账号余额扣；预计只按缺页/待复核页计算，实际可能因同书页匹配或失败而更低。',
        prefix: '同时建立共享前缀会额外调用模型，token 费用另计，无法预先精确估算；不作为 OCR 费用的一部分。',
      },
    }
  }

  /** Credential kind without reading a key. */
  async function credentialState() {
    if (typeof options.ocrConfigured !== 'function') return 'unknown'
    try {
      const kind = await options.ocrConfigured()
      return kind === 'api-key' || kind === 'account' ? kind : null
    } catch {
      return 'unknown'
    }
  }

  /** Public snapshot of one run record. */
  function publicRun(record) {
    const chapters = Array.isArray(record.chapters) ? record.chapters : []
    const selected = new Set(Array.isArray(record.selected) ? record.selected : [])
    const selectedChapters = chapters.filter(chapter => selected.has(chapter.code))
    const done = selectedChapters.filter(chapter => chapter.state === 'done').length
    const failed = selectedChapters.filter(chapter => chapter.state === 'failed').length
    const pending = selectedChapters.filter(chapter => !['done', 'failed'].includes(chapter.state)).length
    const recognizedPages = chapters.reduce((sum, chapter) => sum + (Number(chapter.recognizedPages) || 0), 0)
    const costCny = roundCny(chapters.reduce((sum, chapter) => sum + (Number(chapter.costCny) || 0), 0), 6)
    const prefixTokens = chapters.reduce((sum, chapter) => {
      const usage = chapter.prefix !== null && typeof chapter.prefix === 'object' ? chapter.prefix.usage : null
      return sum + (usage !== null && typeof usage === 'object' ? Number(usage.total) || 0 : 0)
    }, 0)
    return {
      id: textOf(record.id),
      state: textOf(record.state) || 'running',
      prefix: record.options?.prefix === true,
      book: { id: textOf(record.book?.id), title: textOf(record.book?.title) },
      selected: [...selected],
      current: textOf(record.current) || null,
      startedAt: Number(record.startedAt) || 0,
      updatedAt: Number(record.updatedAt) || 0,
      finishedAt: Number(record.finishedAt) || 0,
      cancelledAt: Number(record.cancelledAt) || 0,
      error: isRecord(record.error) ? record.error : null,
      chapters: chapters.map(chapter => ({
        code: textOf(chapter.code),
        title: textOf(chapter.title),
        pages: Number(chapter.pages) || 0,
        native: textOf(chapter.native) || 'unknown',
        state: textOf(chapter.state) || 'pending',
        selected: selected.has(chapter.code),
        plannedPages: Number(chapter.plannedPages) || 0,
        recognizedPages: Number(chapter.recognizedPages) || 0,
        costCny: roundCny(chapter.costCny, 6),
        ocrDone: Number(chapter.ocrDone) || 0,
        ocrTotal: Number(chapter.ocrTotal) || 0,
        onlyPages: Array.isArray(chapter.onlyPages) ? chapter.onlyPages : [],
        error: isRecord(chapter.error) ? chapter.error : null,
        warnings: Array.isArray(chapter.warnings) ? chapter.warnings : [],
        prefix: isRecord(chapter.prefix) ? chapter.prefix : { state: 'not-requested', needed: false },
      })),
      summary: {
        chapters: selectedChapters.length,
        done,
        failed,
        pending,
        plannedPages: selectedChapters.reduce((sum, chapter) => sum + (Number(chapter.plannedPages) || 0), 0),
        recognizedPages,
        costCny: roundCny(costCny, 4),
        prefixTokens,
        estimatedCny: Number(record.estimatedCny) || 0,
      },
      priceCnyPerPage: OCR_CNY_PER_PAGE,
    }
  }

  /** Run snapshot for the UI; `null` when this book has no run file. */
  async function statusFor(library, bookInput) {
    const bookId = textOf(bookInput)
    if (bookId === '') return { state: 'idle', active: false, run: null }
    const key = runKeyOf(library.libraryDir, bookId)
    const entry = active.get(key)
    const record = entry !== undefined ? entry.record : await loadRecord(library.libraryDir, bookId)
    if (record === null) return { state: 'idle', active: false, run: null }
    const run = publicRun(record)
    return { state: run.state, active: entry !== undefined, run }
  }

  /**
   * Resolve one chapter row for execution and build a run-chapter work item.
   * @returns {Promise<object>} `{ ok, plan, book, chapter, target }` or refusal.
   */
  async function chapterWork(record, book, code) {
    const chapters = Array.isArray(book.chapters) ? book.chapters : []
    const chapter = chapters.find(item => textOf(item.code) === code)
    if (chapter === undefined) return { ok: false, code: 'unknown-chapter', message: `书里没有这一章：${code}` }
    const plan = await inspectChapter(record.library, book, chapter)
    return { ok: true, plan, book, chapter, target: plan.target }
  }

  /** Resolve one run's catalog/book (record carries the library snapshot). */
  async function bookOfRecord(record) {
    if (!isRecord(record.library) || textOf(record.library.libraryDir) === '') {
      return { ok: false, code: 'missing-library', message: 'run 记录缺少书库路径' }
    }
    if (!isRecord(record.book) || textOf(record.book.id) === '') {
      return { ok: false, code: 'missing-book', message: 'run 记录缺少书 id' }
    }
    try {
      const catalog = await loadCatalog({
        fragmentDir: record.library.fragmentDir,
        indexPath: record.library.indexPath,
        libraryDir: record.library.libraryDir,
        artifactDir: record.library.artifactDir,
        coverDir: record.library.coverDir,
      })
      const book = (Array.isArray(catalog.books) ? catalog.books : []).find(item => item.id === textOf(record.book.id))
      if (book === undefined) return { ok: false, code: 'missing-book', message: '这本书已不在书库里' }
      return { ok: true, book }
    } catch (error) {
      return { ok: false, code: 'catalog-failed', message: `读取书库目录失败：${messageOf(error)}` }
    }
  }

  /** Build a run chapter from its plan. */
  function runChapterOf(plan, selected, prefix) {
    const work = plan.ocr.needs || (prefix && plan.native === 'low' && plan.prefix.needed)
    return {
      code: plan.code,
      title: plan.title,
      pages: plan.pages,
      native: plan.native,
      nativeTextDamaged: plan.nativeTextDamaged,
      plannedPages: plan.ocr.needs ? plan.ocr.plannedPages : 0,
      missingPages: plan.ocr.missingPages,
      reviewPages: plan.ocr.reviewPages,
      onlyPages: plan.ocr.needs && Array.isArray(plan.ocr.onlyPages) ? [...plan.ocr.onlyPages] : [],
      state: selected ? (work ? 'pending' : 'skipped') : 'excluded',
      recognizedPages: 0,
      ocrDone: 0,
      ocrTotal: 0,
      costCny: 0,
      error: null,
      warnings: [],
      prefix: {
        state: plan.prefix.state,
        needed: prefix && plan.native === 'low' && plan.prefix.needed,
        created: false,
        reused: false,
        sessionId: plan.prefix.sessionId,
        mode: '',
        usage: null,
      },
      startedAt: 0,
      finishedAt: 0,
    }
  }

  /** Build a brand-new run from a confirmed selection. */
  async function startNewRun(library, book, input, plan) {
    const prefix = input.prefix === true
    const wanted = Array.isArray(input.chapters) ? input.chapters.map(textOf).filter(Boolean) : null
    const bookChapters = Array.isArray(book.chapters) ? book.chapters : []
    let selected
    if (wanted !== null) {
      for (const code of wanted) {
        if (!bookChapters.some(chapter => textOf(chapter.code) === code.toLowerCase())) {
          return { ok: false, status: 404, code: 'unknown-chapter', message: `这一章不在《${textOf(book.title) || textOf(book.id)}》里：${code}` }
        }
      }
      const chosen = new Set(wanted.map(code => code.toLowerCase()))
      selected = plan.chapters.filter(chapter => chosen.has(chapter.code))
      const blockedSelected = selected.filter(chapter => chapter.blockers.length > 0)
      if (blockedSelected.length > 0) {
        return {
          ok: false,
          status: 422,
          code: 'chapter-blocked',
          message: `所选章节有无法开始的原因：${blockedSelected.map(chapter => `${chapter.code}：${chapter.blockers[0].message}`).join('；')}`,
          blockers: blockedSelected.flatMap(chapter => chapter.blockers.map(item => ({ ...item, code: chapter.code, chapter: chapter.code }))),
        }
      }
    } else {
      selected = plan.chapters.filter(chapter => chapter.blockers.length === 0
        && (chapter.ocr.needs || (prefix && chapter.native === 'low' && chapter.prefix.needed)))
    }
    const work = selected.filter(chapter => chapter.ocr.needs || (prefix && chapter.native === 'low' && chapter.prefix.needed))
    if (work.length === 0) {
      return { ok: false, status: 400, code: 'no-work', message: '所选章节没有需要 OCR 或建立前缀的内容' }
    }
    if (prefix) {
      const building = work.find(chapter => chapter.native === 'low' && chapter.prefix.state === 'building')
      if (building !== undefined) {
        return { ok: false, status: 409, code: 'prefix-building', message: `${building.code} 的共享前缀正在建立中，请稍后再试` }
      }
    }
    const selectedCodes = new Set(work.map(chapter => chapter.code))
    const planByCode = new Map(plan.chapters.map(chapter => [chapter.code, chapter]))
    const chapters = plan.chapters.map(chapter => runChapterOf(planByCode.get(chapter.code) ?? chapter, selectedCodes.has(chapter.code), prefix))
    const estimatedCny = roundCny(work.reduce((sum, chapter) => sum + (Number(chapter.ocr.estimatedCny) || 0), 0), 4)
    const record = {
      format: BOOK_OCR_RUN_FORMAT,
      id: `bo-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`,
      library: librarySnapshot(library),
      book: { id: textOf(book.id), title: textOf(book.title) },
      options: { prefix },
      selected: [...selectedCodes],
      chapters,
      state: 'running',
      current: null,
      error: null,
      startedAt: now(),
      updatedAt: now(),
      finishedAt: 0,
      cancelledAt: 0,
      confirmedAt: now(),
      estimatedCny,
    }
    return { ok: true, record }
  }

  /** Reset unfinished chapters of an existing run for continuation. */
  function prepareResume(record) {
    record.state = 'running'
    record.error = null
    record.cancelledAt = 0
    record.finishedAt = 0
    record.resumedAt = now()
    record.current = null
    for (const chapter of Array.isArray(record.chapters) ? record.chapters : []) {
      if (chapter.state === 'done' || chapter.state === 'excluded' || chapter.state === 'skipped') continue
      chapter.state = 'pending'
      chapter.error = null
      chapter.startedAt = 0
      chapter.finishedAt = 0
      chapter.warnings = Array.isArray(chapter.warnings) ? chapter.warnings : []
    }
  }

  /** Mark the run failed without losing per-chapter progress. */
  async function failRun(record, chapter, error, entry, code = 'ocr-failed') {
    if (chapter !== null && chapter !== undefined) {
      chapter.state = 'failed'
      chapter.error = { code, message: messageOf(error) }
      chapter.finishedAt = now()
    }
    if (record.state !== 'cancelled') {
      record.state = 'failed'
      record.error = { code, message: messageOf(error) }
      record.finishedAt = now()
      if (entry !== undefined && entry !== null) entry.failed = true
    }
    record.current = null
    await save(record)
  }

  /**
   * Ensure the optional shared prefix for one scanned chapter, reusing the
   * same `prepareChapterText` + `ensureBaseSession` flow as the reader's
   * 「新建前缀与 OCR」 and the AI exercise-batch prepare action.
   */
  async function buildPrefix(record, book, chapter, target) {
    if (typeof options.ensurePrefix === 'function') {
      return await options.ensurePrefix({ record, library: record.library, book, chapter, target })
    }
    if (!toolsReady()) {
      return { ok: false, code: 'text-extractor-unavailable', message: '文本提取工具尚未就绪，无法建立共享前缀' }
    }
    const services = typeof options.sessionServices === 'function' ? options.sessionServices() : null
    if (!isRecord(services) || !isRecord(services.agents) || typeof services.agents.create !== 'function'
      || !isRecord(services.query) || typeof services.query.readSession !== 'function') {
      return { ok: false, code: 'session-unavailable', message: '会话服务尚未就绪，无法建立共享前缀' }
    }
    if (!isRecord(services.workspace) || typeof services.workspace.archiveSession !== 'function') {
      return { ok: false, code: 'archive-unavailable', message: '会话归档服务不可用，不能新建隐藏前缀会话' }
    }
    const model = typeof services.agentOptions === 'function' ? services.agentOptions(null) : null
    if (!isRecord(model) || textOf(model.provider) === '' || textOf(model.model) === '') {
      return { ok: false, code: 'no-model', message: '没有可用的默认模型，不能新建共享前缀' }
    }
    if (isPrefixBuilding(book.id, chapter.code)) {
      return { ok: false, code: 'prefix-building', message: '这一章的共享前缀正在建立中，稍后再试' }
    }
    beginPrefixBuild(book.id, chapter.code)
    try {
      const text = await prepareChapterText({
        script: join(config.toolsDir, 'pdf_text.py'),
        source: target.source,
        libraryDir: record.library.libraryDir,
        book: book.id,
        code: chapter.code,
        pdf: target.pdf,
        run: (script, args) => toolOutput(script, args),
        allowEmpty: true,
      })
      const scan = text.quality === 'low'
      if (scan && (!isRecord(options.pending) || typeof options.pending.put !== 'function')) {
        return { ok: false, code: 'pending-unavailable', message: '扫描件前缀需要会话意图服务' }
      }
      let ocrText = ''
      if (scan) ocrText = await scanOcrText(record.library.libraryDir, book.id, chapter.code, target.pdf, vault, target.source).catch(() => '')
      const manifest = await readChapterSessions(record.library.libraryDir, book.id, chapter.code).catch(() => null)
      let ocrAppendAnchor = null
      if (manifest !== null && chapterSessionsStale(manifest, target.pdf)) {
        ocrAppendAnchor = await verifiedOcrAnchor(vault, target.source, target.pdf).catch(() => null)
      }
      const base = await ensureBaseSession({
        agents: services.agents,
        workspace: services.workspace,
        sessionQuery: services.query,
        presets: services.presets,
        libraryDir: record.library.libraryDir,
        book: book.id,
        code: chapter.code,
        cwd: scan ? config.dataDir : record.library.libraryDir,
        pdf: target.pdf,
        textPath: text.path,
        scan,
        ocrText,
        ocrAppendAnchor,
        pdfPath: target.source,
        pageCount: text.pageCount,
        pending: options.pending,
        forgetChapter: typeof services.forgetChapter === 'function' ? services.forgetChapter : undefined,
        toolVisibilityChanged: typeof services.toolVisibilityChanged === 'function' ? services.toolVisibilityChanged : undefined,
        bookTitle: textOf(book.title),
        chapterTitle: textOf(chapter.title),
        agentOptions: model,
        createMessage: value => ({
          role: 'user',
          id: `pdfdesk-${randomUUID()}`,
          content: [{ type: 'text', text: value }],
          source: { kind: 'user' },
        }),
        newId: () => `session-${randomUUID()}`,
        atSeqOf: boundarySeq,
      })
      if (scan && typeof base.mapText === 'string' && base.mapText.trim() === '') {
        return { ok: false, code: 'scan-map-missing', message: '扫描章的前缀没有写回章节地图，已停止' }
      }
      return {
        ok: true,
        base,
        mode: scan ? (ocrText === '' ? 'page-image' : 'ocr-map') : 'text',
        warning: scan && ocrText === ''
          ? 'OCR 文本不可用或超过前缀长度上限，共享前缀改用页图路径（基础会话会产生模型费用）。'
          : '',
      }
    } catch (error) {
      return {
        ok: false,
        code: isRecord(error) && textOf(error.code) !== '' ? textOf(error.code) : 'prefix-create-failed',
        message: messageOf(error),
      }
    } finally {
      endPrefixBuild(book.id, chapter.code)
    }
  }

  /** Wait for one chapter's OCR job to settle, with cancel and timeout checks. */
  async function waitJob(entry, record, bookId, code, startedHere, initial) {
    const baseCny = Number(entry.baseCny) || 0
    const basePages = Number(entry.basePages) || 0
    let final = initial
    const deadline = now() + targetTimeoutMs
    let cancelled = false
    for (;;) {
      if (entry.cancelRequested === true || record.state === 'cancelled') {
        cancelled = true
        if (ocrAvailable() && typeof ocr.cancel === 'function') {
          try { ocr.cancel(bookId, code) } catch { /* already settled */ }
        }
        break
      }
      if (final === null || final.state !== 'running') break
      if (now() > deadline) {
        if (startedHere && ocrAvailable() && typeof ocr.cancel === 'function') {
          try { ocr.cancel(bookId, code) } catch { /* already settled */ }
        }
        return { ok: false, cancelled: false, snapshot: final, code: 'ocr-timeout', message: `等待 OCR 完成超时（${Math.round(targetTimeoutMs / 1000)} 秒）` }
      }
      await sleep(pollMs)
      final = safeStatus(bookId, code) ?? final
    }
    if (cancelled) return { ok: false, cancelled: true, snapshot: final, code: 'cancelled', message: '已取消' }
    // Final cost reconciliation: a checkpoint may not have arrived for the last
    // status (or the job was started elsewhere); never subtract an earlier one.
    if (isRecord(final) && startedHere) {
      const finalCny = Math.max(0, Number(final.cny) || 0)
      const attemptCny = Math.max(0, finalCny)
      const attemptPages = Math.max(0, Math.round(finalCny / OCR_CNY_PER_PAGE))
      const chapter = (record.chapters || []).find(item => item.code === code)
      if (chapter !== undefined) {
        chapter.ocrDone = Number(final.done) || chapter.ocrDone || 0
        chapter.ocrTotal = Number(final.total) || chapter.ocrTotal || 0
        const mergedCny = roundCny(Math.max(Number(chapter.costCny) || 0, baseCny + attemptCny), 6)
        const mergedPages = Math.max(Number(chapter.recognizedPages) || 0, basePages + attemptPages)
        chapter.costCny = mergedCny
        chapter.recognizedPages = mergedPages
        await save(record)
      }
    }
    return { ok: true, cancelled: false, snapshot: final }
  }

  /**
   * Execute (or resume) one confirmed run, chapter by chapter. Failure stops the
   * loop; cancel stops without being overwritten as a failure; completed
   * chapters and paid checkpoints stay on disk.
   */
  async function executeRun(record, entry) {
    try {
      let resolved = await bookOfRecord(record)
      if (resolved.ok !== true) {
        record.state = 'failed'
        record.error = { code: resolved.code, message: resolved.message }
        record.finishedAt = now()
        await save(record)
        return
      }
      let book = resolved.book
      for (const chapter of Array.isArray(record.chapters) ? record.chapters : []) {
        if (record.state === 'cancelled' || entry.cancelRequested === true) break
        if (chapter.state === 'done' || chapter.state === 'excluded' || chapter.state === 'skipped') continue
        record.current = chapter.code
        chapter.state = 'preparing'
        chapter.startedAt = chapter.startedAt || now()
        chapter.error = null
        await save(record)
        // Refresh the catalog row in case a rename/re-import happened since the
        // run was confirmed.
        resolved = await bookOfRecord(record)
        if (resolved.ok !== true) {
          await failRun(record, chapter, new Error(resolved.message), entry, resolved.code)
          return
        }
        book = resolved.book

        let work = await chapterWork(record, book, chapter.code)
        if (work.ok !== true) {
          await failRun(record, chapter, new Error(work.message), entry, work.code)
          return
        }
        if (record.state === 'cancelled' || entry.cancelRequested === true) {
          chapter.state = 'cancelled'
          chapter.finishedAt = now()
          record.current = null
          break
        }
        let plan = work.plan
        if (plan.blockers.length > 0) {
          const first = plan.blockers[0]
          await failRun(record, chapter, new Error(first.message), entry, first.code)
          return
        }
        chapter.native = plan.native
        chapter.nativeTextDamaged = plan.nativeTextDamaged
        chapter.pages = plan.pages
        chapter.plannedPages = plan.ocr.needs ? plan.ocr.plannedPages : 0
        chapter.onlyPages = plan.ocr.needs && Array.isArray(plan.ocr.onlyPages) ? [...plan.ocr.onlyPages] : []
        if (plan.native === 'ok') {
          chapter.state = 'skipped'
          chapter.finishedAt = now()
          record.current = null
          await save(record)
          continue
        }
        const prefixWanted = record.options?.prefix === true && plan.native === 'low'
        const needsPrefix = prefixWanted && plan.prefix.state !== 'ready'
        if (!plan.ocr.needs && !needsPrefix) {
          chapter.state = 'done'
          chapter.finishedAt = now()
          chapter.prefix = {
            ...chapter.prefix,
            state: plan.prefix.state,
            needed: false,
            reused: plan.prefix.state === 'ready',
            sessionId: plan.prefix.sessionId || chapter.prefix?.sessionId || '',
          }
          record.current = null
          await save(record)
          continue
        }

        // ---- OCR (only missing / review pages; never force, never redo a full sidecar) ----
        if (plan.ocr.needs) {
          chapter.state = 'ocr'
          record.current = chapter.code
          if (chapter.onlyPages.length > 0) chapter.plannedPages = chapter.onlyPages.length
          await save(record)
          if (record.state === 'cancelled' || entry.cancelRequested === true) {
            chapter.state = 'cancelled'
            chapter.finishedAt = now()
            record.current = null
            break
          }
          const target = plan.target
          if (target === null || target === undefined) {
            await failRun(record, chapter, new Error('找不到这一章的 PDF 文件'), entry, 'missing-file')
            return
          }
          const before = safeStatus(book.id, chapter.code)
          const joined = before !== null && before.state === 'running'
          entry.baseCny = Number(chapter.costCny) || 0
          entry.basePages = Number(chapter.recognizedPages) || 0
          let started = null
          if (!joined) {
            try {
              started = await ocr.start({
                libraryDir: record.library.libraryDir,
                book: book.id,
                code: chapter.code,
                source: target.source,
                pdf: target.pdf,
                pages: target.pages,
                whole: target.whole === true,
                force: false,
                ...(chapter.onlyPages.length > 0 ? { onlyPages: chapter.onlyPages } : {}),
                onCheckpoint: async payload => {
                  const billedPages = Math.max(0, Number(payload.pages) || 0)
                  const attemptCny = Math.max(0, Number(payload.cny) || 0)
                  chapter.recognizedPages = (Number(entry.basePages) || 0) + billedPages
                  chapter.costCny = roundCny((Number(entry.baseCny) || 0) + attemptCny, 6)
                  chapter.ocrDone = Number(payload.done) || 0
                  chapter.ocrTotal = Number(payload.total) || 0
                  chapter.updatedAt = now()
                  await save(record)
                },
              })
            } catch (error) {
              await failRun(record, chapter, error, entry, isRecord(error) ? textOf(error.code) || 'ocr-failed' : 'ocr-failed')
              return
            }
          } else {
            started = before
          }
          if (!isRecord(started)) {
            await failRun(record, chapter, new Error('OCR 服务没有返回任务'), entry, 'ocr-start-failed')
            return
          }
          const cached = started.cached === true || started.state === 'done'
          if (cached && !joined) {
            // Another caller finished this chapter between planning and start;
            // it is free to reuse, and the book run must not bill it again.
            const after = await inspectChapter(record.library, book, work.chapter)
            if (after.blockers.length === 0 && after.ocr.needs === false) {
              chapter.state = 'done'
              chapter.finishedAt = now()
              chapter.plannedPages = 0
              chapter.prefix = { ...chapter.prefix, state: after.prefix.state, needed: prefixWanted && after.prefix.state !== 'ready', reused: after.prefix.state === 'ready' }
              record.current = null
              await save(record)
              // Continue into the prefix step below when requested.
              plan = after
              if (!(prefixWanted && after.native === 'low' && after.prefix.state !== 'ready')) continue
              chapter.state = 'pending'
              chapter.finishedAt = 0
            } else {
              await failRun(record, chapter, new Error('OCR 没有完成但也没有可用结果'), entry, 'ocr-incomplete')
              return
            }
          } else {
            const waited = await waitJob(entry, record, book.id, chapter.code, !joined, started)
            if (waited.cancelled === true || (record.state === 'cancelled' || entry.cancelRequested === true)) {
              chapter.state = 'cancelled'
              chapter.finishedAt = now()
              record.current = null
              record.state = 'cancelled'
              record.cancelledAt = record.cancelledAt || now()
              await save(record)
              return
            }
            if (waited.ok !== true) {
              await failRun(record, chapter, new Error(waited.message), entry, waited.code)
              return
            }
            const final = waited.snapshot
            if (final.state === 'cancelled') {
              await failRun(record, chapter, new Error('OCR 已取消'), entry, 'ocr-cancelled')
              return
            }
            // A paid result whose PDF append failed is still usable from cache;
            // keep it as a warning instead of charging the pages again.
            if (final.state === 'error' && !(typeof final.embedError === 'string' && final.embedError !== '')) {
              await failRun(record, chapter, new Error(textOf(final.error) || 'OCR 失败'), entry, 'ocr-failed')
              return
            }
            if (final.state === 'error' && typeof final.embedError === 'string' && final.embedError !== '') {
              const after = await inspectChapter(record.library, book, work.chapter)
              if (after.ocr.needs || after.blockers.length > 0) {
                await failRun(record, chapter, new Error(textOf(final.error) || 'OCR 失败'), entry, 'ocr-failed')
                return
              }
              chapter.warnings = [...new Set([...(chapter.warnings || []), 'OCR 文本已识别，但写回 PDF 内嵌失败；已使用缓存 OCR 文本，本次不重复计费。'])]
            }
          }
          // Verify the sidecar really fixes this chapter before moving on.
          const after = await inspectChapter(record.library, book, work.chapter)
          if (after.blockers.length > 0 || after.ocr.needs) {
            const message = after.blockers[0]?.message ?? 'OCR 结束后仍缺页或未通过质量门'
            await failRun(record, chapter, new Error(message), entry, after.blockers[0]?.code ?? 'ocr-incomplete')
            return
          }
          plan = after
        }

        // ---- Optional shared prefix (scanned chapters only; OCR first) ----
        if (record.options?.prefix === true && plan.native === 'low') {
          if (plan.prefix.state !== 'ready') {
            if (plan.prefix.state === 'building') {
              await failRun(record, chapter, new Error('这一章的共享前缀正在建立中，稍后再试'), entry, 'prefix-building')
              return
            }
            chapter.state = 'prefix'
            record.current = chapter.code
            await save(record)
            if (record.state === 'cancelled' || entry.cancelRequested === true) {
              chapter.state = 'cancelled'
              chapter.finishedAt = now()
              record.current = null
              break
            }
            const built = await buildPrefix(record, book, work.chapter, plan.target)
            if (built.ok !== true) {
              chapter.prefix = { ...chapter.prefix, state: 'failed', needed: true }
              await failRun(record, chapter, new Error(built.message), entry, built.code)
              return
            }
            chapter.prefix = {
              state: 'ready',
              needed: false,
              created: built.base?.created === true,
              reused: built.base?.created !== true,
              sessionId: textOf(built.base?.sessionId),
              mode: textOf(built.mode),
              usage: isRecord(built.base?.usage) ? built.base.usage : null,
            }
            if (built.warning !== '') chapter.warnings = [...new Set([...(chapter.warnings || []), built.warning])]
          } else {
            chapter.prefix = {
              ...chapter.prefix,
              state: 'ready',
              needed: false,
              reused: true,
              sessionId: plan.prefix.sessionId || chapter.prefix?.sessionId || '',
            }
          }
        } else if (plan.prefix.state === 'ready') {
          chapter.prefix = { ...chapter.prefix, state: 'ready', needed: false, reused: true, sessionId: plan.prefix.sessionId || chapter.prefix?.sessionId || '' }
        }

        chapter.state = 'done'
        chapter.finishedAt = now()
        record.current = null
        await save(record)
      }
      if (record.state === 'cancelled' || entry.cancelRequested === true) {
        if (record.state !== 'cancelled') {
          record.state = 'cancelled'
          record.cancelledAt = now()
        }
        for (const chapter of Array.isArray(record.chapters) ? record.chapters : []) {
          if (chapter.state === 'pending' || chapter.state === 'preparing' || chapter.state === 'ocr' || chapter.state === 'prefix') {
            chapter.state = 'cancelled'
            chapter.finishedAt = chapter.finishedAt || now()
          }
        }
      } else if (record.state !== 'failed') {
        record.state = 'done'
        record.finishedAt = now()
      }
      record.current = null
      await save(record)
    } catch (error) {
      if (record.state !== 'cancelled') {
        record.state = 'failed'
        record.error = { code: 'book-ocr-failed', message: messageOf(error) }
        record.finishedAt = now()
      }
      record.current = null
      await save(record)
    } finally {
      const key = runKeyOf(record.library?.libraryDir, record.book?.id)
      if (active.get(key)?.record === record) active.delete(key)
    }
  }

  /** Launch one run's background loop. */
  function launch(record) {
    const key = runKeyOf(record.library?.libraryDir, record.book?.id)
    if (active.has(key)) return active.get(key)
    const entry = { record, cancelRequested: false, promise: null, baseCny: 0, basePages: 0 }
    active.set(key, entry)
    entry.promise = executeRun(record, entry)
    return entry
  }

  /** Wait for every active run to settle (tests and shutdown). */
  async function idle() {
    for (;;) {
      const pending = [...active.values()].map(entry => entry.promise).filter(promise => promise !== null)
      if (pending.length === 0) return
      await Promise.allSettled(pending)
    }
  }

  /** Read a run for the active library; missing run reads as idle. */
  async function status(library, bookInput) {
    const bookId = textOf(bookInput)
    if (bookId === '') return { ok: false, status: 400, code: 'bad-book', message: '缺少 book' }
    return { ok: true, ...(await statusFor(library, bookId)) }
  }

  /** Read-only preflight plan for a whole book (or one chapter when `code` is set). */
  async function plan(library, bookInput, input = {}) {
    const resolved = await resolveBook(library, bookInput)
    if (resolved.ok !== true) return resolved
    const book = resolved.book
    const result = await planFor(library, book, input.code)
    if (result.ok !== true) return result
    return result
  }

  /**
   * Confirm and start (or resume) a book OCR run. Requires `confirm: true`.
   * @param {object} library - active library.
   * @param {unknown} bookInput - book id/title.
   * @param {{ confirm?: boolean, chapters?: string[], prefix?: boolean }} input - the confirmed selection.
   * @returns {Promise<object>} the public run snapshot or an error envelope.
   */
  async function start(library, bookInput, input = {}) {
    const value = isRecord(input) ? input : {}
    if (value.confirm !== true) {
      return { ok: false, status: 400, code: 'confirm-required', message: '全书 OCR 需要用户明确确认整份计划后才能开始' }
    }
    const resolved = await resolveBook(library, bookInput)
    if (resolved.ok !== true) return resolved
    const book = resolved.book
    const bookId = textOf(book.id)
    const key = runKeyOf(library.libraryDir, bookId)
    if (active.has(key)) {
      const entry = active.get(key)
      const stopping = entry.record?.state === 'cancelled' || entry.cancelRequested === true
      if (!stopping) return { ok: true, action: 'book-start', reused: true, ...(await statusFor(library, bookId)) }
      // A cancelled loop may still be unwinding its in-flight batch; let it
      // finish before starting the fresh run the reader just confirmed.
      await entry.promise.catch(() => {})
    }
    const existing = await loadRecord(library.libraryDir, bookId)
    if (existing !== null && (existing.state === 'running' || existing.state === 'failed') && Number(existing.cancelledAt) === 0) {
      prepareResume(existing)
      await save(existing)
      launch(existing)
      return { ok: true, action: 'book-start', reused: true, resumed: true, ...(await statusFor(library, bookId)) }
    }
    const planned = await planFor(library, book)
    if (planned.ok !== true) return planned
    if (planned.blockers.length > 0) {
      const first = planned.blockers[0]
      return { ok: false, status: 422, code: first.code, message: first.message, blockers: planned.blockers }
    }
    const built = await startNewRun(library, book, value, planned)
    if (built.ok !== true) return built
    const record = built.record
    await save(record)
    launch(record)
    return { ok: true, action: 'book-start', ...(await statusFor(library, bookId)) }
  }

  /** Cancel the active run (or mark an orphaned running/failed run cancelled). */
  async function cancel(library, bookInput) {
    const resolved = await resolveBook(library, bookInput)
    if (resolved.ok !== true) return resolved
    const book = resolved.book
    const bookId = textOf(book.id)
    const key = runKeyOf(library.libraryDir, bookId)
    const entry = active.get(key)
    let record = entry !== undefined ? entry.record : await loadRecord(library.libraryDir, bookId)
    if (record === null) return { ok: true, action: 'book-cancel', cancelled: false, ...(await statusFor(library, bookId)) }
    if (record.state === 'done' || record.state === 'cancelled') {
      return { ok: true, action: 'book-cancel', cancelled: record.state === 'cancelled', ...(await statusFor(library, bookId)) }
    }
    if (entry !== undefined) entry.cancelRequested = true
    record.state = 'cancelled'
    record.cancelledAt = record.cancelledAt || now()
    record.error = null
    record.finishedAt = now()
    await save(record)
    if (entry !== undefined && entry.record.current !== null && ocrAvailable() && typeof ocr.cancel === 'function') {
      try { ocr.cancel(bookId, entry.record.current) } catch { /* already settled */ }
    }
    return { ok: true, action: 'book-cancel', cancelled: true, ...(await statusFor(library, bookId)) }
  }

  /**
   * Resume confirmed, uncancelled runs after a Host restart. Only runs whose
   * library directory and book still exist are launched; the rest are marked
   * failed so they are not retried forever.
   * @returns {Promise<{ started: number, checked: number }>} how many were resumed.
   */
  async function recover() {
    const result = { started: 0, checked: 0 }
    if (runsDir === '') return result
    const names = await readdir(runsDir).catch(() => [])
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const file = join(runsDir, name)
      let record = null
      try {
        const raw = await readFile(file, 'utf8')
        const parsed = JSON.parse(raw)
        if (isRecord(parsed) && parsed.format === BOOK_OCR_RUN_FORMAT && isRecord(parsed.book) && isRecord(parsed.library)) record = parsed
      } catch {
        record = null
      }
      if (record === null) continue
      result.checked += 1
      if (record.state !== 'running' || Number(record.cancelledAt) > 0 || record.cancelled === true) continue
      const key = runKeyOf(record.library?.libraryDir, record.book?.id)
      if (active.has(key)) continue
      const libraryDir = textOf(record.library?.libraryDir)
      const dirInfo = libraryDir === '' ? null : await stat(libraryDir).catch(() => null)
      if (dirInfo === null || !dirInfo.isDirectory()) {
        record.state = 'failed'
        record.error = { code: 'library-missing', message: '自动续跑跳过：原书库目录已不存在' }
        record.finishedAt = now()
        await save(record)
        continue
      }
      const resolved = await bookOfRecord(record)
      if (resolved.ok !== true) {
        record.state = 'failed'
        record.error = { code: resolved.code, message: `自动续跑跳过：${resolved.message}` }
        record.finishedAt = now()
        await save(record)
        continue
      }
      launch(record)
      result.started += 1
    }
    // One record per library+book is kept; remove long-finished files so removed
    // libraries/books cannot leave the folder growing without bound.
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const file = join(runsDir, name)
      let record = null
      try { record = JSON.parse(await readFile(file, 'utf8')) } catch { record = null }
      if (!isRecord(record)) continue
      if (record.state === 'running') continue
      if (now() - (Number(record.updatedAt) || 0) <= runTtlMs) continue
      if (active.has(runKeyOf(record.library?.libraryDir, record.book?.id))) continue
      await rm(file, { force: true }).catch(() => {})
    }
    return result
  }

  return {
    plan,
    start,
    status,
    cancel,
    recover,
    idle,
    runFileOf,
    runsDir: runsPath(),
  }
}
