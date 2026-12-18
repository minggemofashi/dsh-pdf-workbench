/**
 * The context every route domain shares: the resolved plugin paths, the Host
 * capabilities the caller injected, the short-lived catalog cache, the active
 * library, and the page-thumbnail helpers.
 *
 * `createHandler` in `routes.js` builds one context per handler, hands it to
 * each domain factory, and keeps only the request preamble and the dispatch.
 * Nothing here answers a request by itself.
 *
 * @module dsh-pdf-workbench/routes/context
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { resolveChapter } from '../artifacts.js'
import { fail, isSameOrigin, readJson, sendJson } from '../http.js'
import { loadCatalog } from '../index-source.js'
import { chapterPdfPath } from '../pdf-source.js'
import { installToolkit as installReadingToolkit, pythonCandidates, pythonEnv, toolkitState } from '../python-install.js'
import { writeState } from '../stores/state.js'

/* ------------------------------------------------------------------ tools -- */

/**
 * Read the request body for a mutation.
 * @param {import('node:http').IncomingMessage} request - inbound request.
 * @param {import('node:http').ServerResponse} response - outbound response.
 * @param {number} [limit] - body ceiling; defaults to the tiny position-sized cap.
 * @returns {Promise<unknown | undefined>} the body, or undefined after a failure was answered.
 */
export async function mutationBody(request, response, limit) {
  if (!isSameOrigin(request)) {
    fail(response, 403, 'cross-origin', '拒绝跨站写入')
    return undefined
  }
  try {
    return limit === undefined ? await readJson(request) : await readJson(request, limit)
  } catch (error) {
    fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
    return undefined
  }
}

/**
 * Turn Python's "No module named 'fitz'" into the pip command a user can run.
 * Every bundled tool runs through runTool/toolOutput, so one mapping covers the
 * split, text, translate and export paths instead of showing a traceback that
 * looks like a plugin crash.
 * @param {unknown} stderr - the failed tool's stderr.
 * @returns {string | null} a human hint, or null when this is not a missing package.
 */
export function dependencyHint(stderr) {
  const text = String(stderr ?? '')
  if (/No module named ['"]?fitz['"]?/.test(text) || /No module named ['"]?pymupdf['"]?/i.test(text)) {
    return '缺少 Python 包 PyMuPDF：请运行 py -m pip install pymupdf（只阅读 PDF 不需要它）'
  }
  if (/No module named ['"]?PIL['"]?/.test(text) || /No module named ['"]?Pillow['"]?/i.test(text)) {
    return '缺少 Python 包 Pillow：请运行 py -m pip install pillow'
  }
  return null
}

/**
 * Run one bundled tool.
 * @param {string} script - absolute tool path.
 * @param {string[]} args - tool arguments.
 * @param {Record<string, string>} [env] - extra environment variables.
 * @returns {Promise<void>} resolves when the tool exits 0.
 */
export function runTool(script, args, env = {}) {
  // The reading toolkit can be installed while the Host runs, so candidates are
  // resolved per call instead of once at module load.
  const pythons = pythonCandidates()
  return new Promise((resolve, reject) => {
    let lastFailure = null
    const next = index => {
      if (index >= pythons.length) {
        // No interpreter at all is the only case where "没有可用的 Python" is
        // true. If one ran and the tool failed, repeat that error: the old
        // message hid real failures (bad ranges, a bad script path) as a
        // missing Python.
        reject(lastFailure ?? new Error('没有可用的 Python'))
        return
      }
      execFile(pythons[index], [script, ...args], { timeout: 240000, windowsHide: true, env: pythonEnv(env) }, (error, stdout, stderr) => {
        if (error === null) {
          resolve()
          return
        }
        // ENOENT means this interpreter is absent; keep trying the next one.
        // Other failures are kept and reported after the last candidate.
        if (error.code !== 'ENOENT') {
          const missing = dependencyHint(stderr)
          const detail = missing ?? (String(stderr ?? '').trim() || String(error.message ?? error))
          lastFailure = Object.assign(new Error(detail.slice(0, 2000)), { code: error.code ?? 'tool-failed' })
        }
        next(index + 1)
      })
    }
    next(0)
  })
}

/**
 * Environment for a tool that renders through the overlay kernel: the Typst
 * location plus the overlay script name, so rebuild/realign follow the same
 * engine the Host resolved at start-up.
 * @param {object} options - the handler options.
 * @returns {Record<string, string>} extra environment variables.
 */
export function engineToolEnv(options) {
  /** @type {Record<string, string>} */
  const env = {}
  if (options !== null && options !== undefined && options.typstEnv !== null && typeof options.typstEnv === 'object') {
    Object.assign(env, options.typstEnv)
  }
  if (options !== null && options !== undefined && typeof options.overlayName === 'string' && options.overlayName !== '') {
    env.MATH_DESK_OVERLAY_SCRIPT = options.overlayName
  }
  return env
}

/**
 * Run one bundled tool and return its stdout (PDF sizes, font sizes, blocks).
 * @param {string} script - absolute tool path.
 * @param {string[]} args - tool arguments.
 * @param {Record<string, string>} [env] - extra environment variables.
 * @returns {Promise<string>} the tool's stdout.
 */
export function toolOutput(script, args, env = {}) {
  const pythons = pythonCandidates()
  return new Promise((resolve, reject) => {
    let lastFailure = null
    const next = index => {
      if (index >= pythons.length) {
        // Same rule as `runTool`: "没有可用的 Python" only when no interpreter
        // started at all. A tool that ran and failed repeats its own error —
        // swallowing it made an encoding crash read as a missing interpreter.
        reject(lastFailure ?? new Error('没有可用的 Python'))
        return
      }
      execFile(
        pythons[index],
        [script, ...args],
        { timeout: 180000, windowsHide: true, maxBuffer: 8 * 1024 * 1024, env: pythonEnv(env) },
        (error, stdout, stderr) => {
          if (error === null) {
            resolve(stdout)
            return
          }
          // A missing Python package fails on every interpreter: report the pip
          // command instead of retrying and then claiming no Python exists.
          const missing = dependencyHint(stderr)
          if (missing !== null) {
            reject(Object.assign(new Error(missing), { code: 'missing-package' }))
            return
          }
          if (error.code !== 'ENOENT') {
            const detail = String(stderr ?? '').trim() || String(error.message ?? error)
            lastFailure = Object.assign(new Error(detail.slice(0, 2000)), { code: error.code ?? 'tool-failed' })
          }
          next(index + 1)
        }
      )
    }
    next(0)
  })
}

/* ------------------------------------------------------------------ context -- */

/**
 * The route context `routes.js` hands each domain factory. Only the two body
 * readers are narrowed here: a route body stays `unknown` until its handler
 * proves otherwise, while the other members keep the shape this module builds.
 * @typedef {Record<string, any> & {
 *   readJson: typeof readJson,
 *   mutationBody: typeof mutationBody
 * }} RouteContext
 */

/**
 * Build the shared route context.
 * @param {{ libraryDir: string, fragmentDir: string, artifactDir: string, coverDir: string, indexPath: string, statePath: string, dataDir: string, samplesDir: string, toolsDir: string, resumeRatio?: number }} config - resolved plugin paths and behaviour.
 * @param {{ resolveTarget?: Function, listWorkspaces?: Function, pending?: object, links?: object, contextPressure?: Function, libraries?: object, translationMigration?: Function, revealFile?: Function, installToolkit?: Function, aiTranslate?: Function, renderThumbs?: Function, onState?: Function, requestRejection?: Function, purge?: Function, digest?: Function, aiCatalog?: Function, aiSession?: Function, aiProbe?: Function, readingToolkitState?: Function, readingToolkitInstall?: Function, shelves?: object, mediaTypes?: object }} [options] - host capabilities the routes expose.
 * @returns {RouteContext} everything the domain route factories need.
 */
export function createRouteContext(config, options = {}) {
  const pending = options.pending
  const general = options.general
  const links = options.links
  const libraries = options.libraries
  // The reading-toolkit install is injectable so its routes can be tested
  // without a network download; the real one is the default.
  const readReadingToolkit = options.readingToolkitState ?? toolkitState
  const installReadingToolkitNow = options.readingToolkitInstall ?? installReadingToolkit
  // A burst of artifact reads (expand a chapter, click three files) must not
  // rescan the whole library each time; a short window is enough for that and
  // still refreshes on the next deliberate look.
  const CATALOG_TTL_MS = 2000
  let cachedCatalog = null
  let cachedAt = 0
  let cachedLibraryId = ''

  /**
   * Render one question mark's framed region to a PNG beside the question store.
   * The picture is what a scanned page can give the model: text extraction is
   * empty there, and “page 13” alone does not tell it what was framed.
   * @param {object} library - the active library.
   * @param {{ book: object, chapter: object }} match - the catalog rows.
   * @param {object} question - `{ id, page, rect }`.
   * @returns {Promise<string>} the absolute PNG path.
   */
  async function renderQuestionCrop(library, match, question) {
    const source = chapterPdfPath(library, match.book, match.chapter)
    if (source.ok !== true || typeof source.path !== 'string') {
      throw Object.assign(new Error('找不到这一章的 PDF'), { code: 'no-pdf' })
    }
    const id = question !== null && typeof question === 'object' && typeof question.id === 'string' ? question.id : ''
    const page = Math.round(Number(question !== null && typeof question === 'object' ? question.page : 0))
    if (!/^q-[A-Za-z0-9._-]{1,64}$/.test(id) || !Number.isFinite(page) || page < 1) {
      throw Object.assign(new Error('疑问不合法'), { code: 'bad-question' })
    }
    const rect = question.rect !== null && typeof question.rect === 'object' ? question.rect : {}
    const outDir = join(library.libraryDir, '.pdfdesk', 'questions', match.book.id, match.chapter.code, 'crops')
    const out = join(outDir, `${id}.webp`)
    await mkdir(outDir, { recursive: true })
    // Drop a PNG left by the first build of this feature: the model now reads the
    // lossless WebP, and the old file would only take space.
    await unlink(join(outDir, `${id}.png`)).catch(() => {})
    await runTool(join(config.toolsDir, 'crop_question.py'), [
      source.path,
      String(page),
      String(Number(rect.x) || 0),
      String(Number(rect.y) || 0),
      String(Number(rect.w) || 0),
      String(Number(rect.h) || 0),
      out,
    ])
    const info = await stat(out).catch(() => null)
    if (info === null || !info.isFile() || info.size === 0) {
      throw Object.assign(new Error('框选区域渲染失败'), { code: 'crop-failed' })
    }
    return out
  }

  /**
   * Locate a chapter's own PDF through the catalog (the same path the reader uses).
   * @param {object} library - active library entry.
   * @param {string} bookId - book id.
   * @param {string} code - chapter code.
   * @returns {Promise<string|null>} absolute path, or null when missing.
   */
  async function chapterPdf(library, bookId, code) {
    const current = await catalog()
    const match = resolveChapter(current, bookId, code)
    if (match.ok !== true) return null
    const source = chapterPdfPath(library, match.book, match.chapter)
    return source.ok ? source.path : null
  }

  /**
   * The Host model channel one translation call uses. The client sends its stored
   * choice; the Host resolves `follow` to the live deployment default, so the
   * plugin never writes a model anywhere.
   * @param {object | undefined} choice - the client's stored choice.
   * @returns {Promise<object>} the channel (`label`, `image(bytes)`, `chat(request)`).
   */
  async function aiFor(choice) {
    if (typeof options.aiTranslate !== 'function') {
      throw Object.assign(new Error('宿主没有可用的模型服务'), { code: 'no-llm' })
    }
    return await options.aiTranslate(choice)
  }

  /**
   * Answer one model-resolution failure with the code the client can act on.
   * @param {import('node:http').ServerResponse} response - outbound response.
   * @param {{ code?: unknown, message?: unknown } | null | undefined} error - the thrown value.
   * @returns {boolean} whether the failure was answered here.
   */
  function answerAiFailure(response, error) {
    const code = error !== null && error !== undefined && typeof error.code === 'string' ? error.code : ''
    const message = String(error && error.message ? error.message : error)
    if (code === 'model-cannot-read-image') {
      fail(response, 422, code, message)
      return true
    }
    if (code === 'no-model' || code === 'no-llm' || code === 'model-missing') {
      fail(response, 503, code, message)
      return true
    }
    return false
  }

  /**
   * The library every read route works on.
   * @returns {Promise<object>} the active library, or the profile's fallback.
   */
  async function activeLibrary() {
    if (libraries !== undefined && typeof libraries.active === 'function') {
      return await libraries.active()
    }
    return {
      id: 'default',
      name: '',
      mode: 'math',
      libraryDir: config.libraryDir,
      fragmentDir: config.fragmentDir,
      artifactDir: config.artifactDir,
      coverDir: config.coverDir,
      indexPath: config.indexPath,
    }
  }

  /**
   * The active library, or a 409 answer when the user has not added one.
   * @param {import('node:http').ServerResponse} response - outbound response.
   * @returns {Promise<object | null>} the library, or null after answering.
   */
  async function requireLibrary(response) {
    const library = await activeLibrary()
    if (library === null || typeof library.libraryDir !== 'string' || library.libraryDir === '') {
      fail(response, 409, 'no-library', '还没有书库，请先在书库页添加一个')
      return null
    }
    return library
  }

  /**
   * Wait for the one-time move of the old global translation cache. Routes that
   * read or write a chapter's cache call this first, so they never look in the
   * new folder before the migration put the old pages there.
   * @returns {Promise<void>}
   */
  async function ensureTranslationCache() {
    if (typeof options.translationMigration !== 'function') return
    try {
      await options.translationMigration()
    } catch {
      // The migration reports its own failures; a broken migration must not take
      // every cache route down with it.
    }
  }

  /**
   * Resolve a staged wizard upload token to its temp path.
   * @param {unknown} token - `stage-<uuid>.zip`.
   * @returns {string | null} absolute path, or null when the token is malformed.
   */
  function stagedPath(token) {
    if (typeof token !== 'string' || !/^stage-[0-9a-f-]{36}\.zip$/.test(token)) return null
    return join(config.dataDir, 'tmp', token)
  }

  /**
   * The bundled sample library's manifest, when the package ships one.
   * @returns {Promise<object | null>} `{ book, files }` or null.
   */
  async function readSampleManifest() {
    try {
      const manifest = JSON.parse(await readFile(join(config.samplesDir, 'manifest.json'), 'utf8'))
      return manifest !== null && typeof manifest === 'object' ? manifest : null
    } catch {
      return null
    }
  }

  /**
   * Drop the short-lived catalog copy. Every write that adds, removes or
   * renames books calls this, otherwise the client's immediate reload after a
   * delete is answered from the cache and the deleted book keeps showing up.
   * @returns {void}
   */
  function invalidateCatalog() {
    cachedCatalog = null
    cachedAt = 0
  }

  /**
   * The catalog of one library, reused for a couple of seconds; `fresh` rescans.
   * @param {boolean} [fresh] - ignore the cached copy.
   * @returns {Promise<Awaited<ReturnType<typeof loadCatalog>>>} the catalog.
   */
  async function catalog(fresh) {
    const library = await activeLibrary()
    if (fresh !== true && cachedCatalog !== null && cachedLibraryId === library.id && Date.now() - cachedAt < CATALOG_TTL_MS) {
      return cachedCatalog
    }
    cachedCatalog = await loadCatalog({
      fragmentDir: library.fragmentDir,
      indexPath: library.indexPath,
      libraryDir: library.libraryDir,
      artifactDir: library.artifactDir,
      coverDir: library.coverDir,
    })
    cachedLibraryId = library.id
    cachedAt = Date.now()
    return cachedCatalog
  }

  /**
   * Resolve `book` + `code` from the query against the live catalog.
   * @param {URL} url - the request URL.
   * @returns {Promise<{ ok: true, book: object, chapter: object } | { ok: false, status: number, code: string, message: string }>} the match or the refusal to answer.
   */
  async function chapterFromQuery(url) {
    const match = resolveChapter(await catalog(), url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
    if (match.ok === true) return match
    return { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
  }

  /* ---------------------------------------------------------- thumbnails -- */

  /** Thumbnail widths the split panel may ask for, in CSS pixels. */
  const THUMB_WIDTH_MIN = 80
  // 240 is the grid cell; the double-click preview asks for one page at reading
  // size (1200) so a low-quality scan's title still lands above 480 px.
  const THUMB_WIDTH_MAX = 1600
  const THUMB_WIDTH_DEFAULT = 240
  /**
   * Width of the page picture handed to the model. It is the reader's preview
   * width: a scanned page has no text layer, so formulas are only legible at
   * reading size, and the thumbnail cache already renders it.
   */
  const PAGE_IMAGE_WIDTH = 1600
  /** One Python run renders at most this many pages; the panel scrolls in batches. */
  const THUMB_BATCH_MAX = 60
  /** A cached thumbnail is immutable: its directory key contains the file mtime. */
  const THUMB_CACHE_SECONDS = 31536000

  /**
   * Per-PDF render jobs, so a fast scroll cannot start two Python renders for
   * the same file at once. Later requests wait for the one already running.
   * @type {Map<string, Promise<unknown>>}
   */
  const thumbJobs = new Map()

  /**
   * Clamp a requested thumbnail width to the supported range.
   * @param {unknown} value - the query/body value.
   * @returns {number} an integer CSS width.
   */
  function thumbWidth(value) {
    const width = Math.round(Number(value))
    if (!Number.isFinite(width)) return THUMB_WIDTH_DEFAULT
    return Math.min(THUMB_WIDTH_MAX, Math.max(THUMB_WIDTH_MIN, width))
  }

  /**
   * Cache root of one PDF identity.
   * @param {string} key - identity hash.
   * @returns {string} absolute directory.
   */
  function thumbRoot(key) {
    return join(config.dataDir, 'thumbs', key)
  }

  /**
   * The geometry file of one PDF identity.
   * @param {string} key - identity hash.
   * @returns {string} absolute path.
   */
  function thumbInfoFile(key) {
    return join(thumbRoot(key), 'info.json')
  }

  /**
   * One cached page image.
   * @param {string} key - identity hash.
   * @param {number} width - CSS width.
   * @param {number} page - 1-based page number.
   * @returns {string} absolute path.
   */
  function thumbImageFile(key, width, page) {
    return join(thumbRoot(key), String(width), `p${String(page).padStart(4, '0')}.jpg`)
  }

  /**
   * Read the cached page geometry, or null when nothing was rendered yet.
   * @param {string} key - identity hash.
   * @returns {Promise<{ pages: number, pageWidth: number, pageHeight: number } | null>} the geometry.
   */
  async function readThumbInfo(key) {
    try {
      const parsed = JSON.parse(await readFile(thumbInfoFile(key), 'utf8'))
      if (parsed === null || typeof parsed !== 'object') return null
      if (!Number.isInteger(parsed.pages) || parsed.pages <= 0) return null
      if (!(Number(parsed.pageWidth) > 0) || !(Number(parsed.pageHeight) > 0)) return null
      return { pages: parsed.pages, pageWidth: Number(parsed.pageWidth), pageHeight: Number(parsed.pageHeight) }
    } catch {
      return null
    }
  }

  /**
   * Resolve a chapter match to its PDF and a cache key that changes with the
   * file's bytes (path + size + mtime), so a re-import never serves old pages.
   * @param {{ ok: true, book: object, chapter: object }} match - resolved chapter.
   * @returns {Promise<{ ok: true, path: string, key: string } | { ok: false, status: number, code: string, message: string }>} the source or the refusal.
   */
  async function thumbSource(match) {
    const library = await activeLibrary()
    const source = chapterPdfPath(library, match.book, match.chapter)
    if (source.ok !== true) {
      return { ok: false, status: 400, code: source.reason, message: '这个文件不能作为 PDF 打开' }
    }
    let info
    try {
      info = await stat(source.path)
    } catch {
      info = null
    }
    if (info === null || !info.isFile()) {
      return { ok: false, status: 404, code: 'not-found', message: '找不到这个 PDF' }
    }
    const key = createHash('sha1')
      .update(`${source.path}|${info.size}|${Math.floor(info.mtimeMs)}`)
      .digest('hex')
      .slice(0, 16)
    return { ok: true, path: source.path, key }
  }

  /**
   * Serialize render jobs per PDF, so overlapping scroll batches do not run
   * several Python processes over the same file.
   * @param {string} key - identity hash.
   * @param {() => Promise<unknown>} task - the job.
   * @returns {Promise<unknown>} the job's result.
   */
  function runThumbJob(key, task) {
    const previous = thumbJobs.get(key) ?? Promise.resolve()
    const next = previous.catch(() => {}).then(task)
    thumbJobs.set(key, next)
    next.then(
      () => { if (thumbJobs.get(key) === next) thumbJobs.delete(key) },
      () => { if (thumbJobs.get(key) === next) thumbJobs.delete(key) },
    )
    return next
  }

  /**
   * Ensure the requested page range is in the thumbnail cache.
   * @param {{ path: string, key: string }} source - the PDF.
   * @param {number} width - CSS width.
   * @param {number} first - first page (1-based).
   * @param {number} last - last page (inclusive).
   * @returns {Promise<{ info: object, rendered: number[] }>} geometry and rendered pages.
   */
  async function ensureThumbRange(source, width, first, last) {
    const info = await readThumbInfo(source.key)
    const total = info === null ? 0 : info.pages
    if (total > 0 && first > total) return { info, rendered: [] }
    const end = total > 0 ? Math.min(last, total) : last
    const start = Math.max(1, Math.min(first, end))
    const pages = []
    for (let page = start; page <= end; page += 1) pages.push(page)
    const missing = pages.filter(page => !existsSync(thumbImageFile(source.key, width, page)))
    if (info !== null && missing.length === 0) return { info, rendered: pages }
    const job = { path: source.path, root: thumbRoot(source.key), width, first: start, last: end }
    if (typeof options.renderThumbs === 'function') {
      await options.renderThumbs(job)
    } else {
      await runTool(join(config.toolsDir, 'pdf_thumbs.py'), [
        job.path,
        job.root,
        String(job.width),
        String(job.first),
        String(job.last),
      ])
    }
    const fresh = await readThumbInfo(source.key)
    if (fresh === null) throw new Error('缩略图信息没有生成')
    return { info: fresh, rendered: pages.filter(page => page <= fresh.pages) }
  }

  return {
    config,
    options,
    pending,
    general,
    links,
    libraries,
    catalog,
    invalidateCatalog,
    activeLibrary,
    requireLibrary,
    ensureTranslationCache,
    stagedPath,
    readSampleManifest,
    fail,
    sendJson,
    readJson,
    mutationBody,
    isSameOrigin,
    writeState,
    runTool,
    toolOutput,
    engineToolEnv,
    chapterPdf,
    chapterFromQuery,
    renderQuestionCrop,
    PAGE_IMAGE_WIDTH,
    THUMB_BATCH_MAX,
    THUMB_CACHE_SECONDS,
    thumbWidth,
    thumbImageFile,
    thumbSource,
    runThumbJob,
    ensureThumbRange,
    readReadingToolkit,
    installReadingToolkitNow,
    aiFor,
    answerAiFailure,
  }
}
