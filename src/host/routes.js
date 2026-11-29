/**
 * The `/pdfdesk/*` surface.
 *
 *   GET  /pdfdesk/bootstrap        catalog + stored position + pending intents + links
 *   GET  /pdfdesk/artifacts        one chapter's produced files
 *   GET  /pdfdesk/artifact         one produced file's text, for the preview
 *   GET  /pdfdesk/pdf              one chapter's PDF, or a produced PDF, for the reader
 *   GET  /pdfdesk/pdf-ref          that PDF as a workspace-relative path
 *   GET  /pdfdesk/pdf-thumb        one cached page thumbnail for the split panel
 *   POST /pdfdesk/pdf-layout       page geometry + render one thumbnail range
 *   GET  /pdfdesk/cover            a user-provided or studio-painted cover image
 *   POST /pdfdesk/cover-generate   save or remove one studio-painted cover
 *   GET  /pdfdesk/context          how full one session's context is
 *   GET  /pdfdesk/questions        one chapter's page-mark questions
 *   PUT  /pdfdesk/questions        replace one chapter's questions
 *   POST /pdfdesk/print-page       one Markdown product as a printable HTML page
 *   POST /pdfdesk/imports          the one import pipeline (PDF, md/txt, book ZIP, migration ZIP)
 *   POST /pdfdesk/library-export   one library's data (index, .pdfdesk, optional artifacts; no PDFs) as a ZIP
 *   POST /pdfdesk/digest           summarize a chapter's conversations
 *   GET  /pdfdesk/vendor/<file>    the reader's pdf.js build
 *   POST /pdfdesk/links            attach an existing session to a chapter
 *   POST /pdfdesk/links/remove     detach one chapter from a session
 *   PUT  /pdfdesk/state            persist the position
 *   POST /pdfdesk/pending          record a created-but-unused session
 *   POST /pdfdesk/pending/remove   forget one pending session
 *
 * The browser half owns no filesystem access, so every read the page needs
 * arrives through `bootstrap` or one of the read routes.
 *
 * @module dsh-pdf-workbench/routes
 */
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative } from 'node:path'

import { chapterArtifactDir, countArtifacts, listArtifacts, readArtifact, resolveChapter } from './artifacts.js'
import { pathSegment, readAnnotations, seedAnnotations, writeAnnotations } from './annotations.js'
import { readQuestions, writeQuestions } from './questions.js'
import { prepareChapterText } from './chapter-text.js'
import { boundarySeq, ensureBaseSession, ensureBranchSession } from './base-session.js'
import { clearSharedPrefixCache } from './chapter-sessions.js'
import { addAttachment, attachmentsDir, listAttachments, MAX_ATTACHMENT_BYTES, removeAttachment, safeAttachmentName } from './attachments.js'
import { convertPptToPdf, isPptPath, pdfNameForPpt } from './ppt.js'
import { MAX_FONT_BYTES, downloadFont, fontStatus, installFont, readFont, removeFont } from './fonts.js'
import { createBackup, importBackup, readBackup } from './backup.js'
import { isExportName, listExports, listJobs, revealDirectory, revealInFileManager, startExportJob } from './exports.js'
import { exportLibrary, exportPdfPack } from './library-export.js'
import { checkArchiveFile, importArchive, importSingle, MAX_ARCHIVE_FILE_BYTES, MAX_ARCHIVE_TOTAL_BYTES, MAX_UPLOAD_BYTES, receiveUpload, RejectError } from './imports.js'
import { applyBookPack, discardStage, inspectBookPack } from './book-wizard.js'
import { markdownToHtml, printPageHtml } from './print.js'
import { PLUGIN_VERSION } from './config.js'
import { fail, isLoopback, isSameOrigin, readJson, sendBytes, sendJson, sendNotModified } from './http.js'
import { installTypst, installed, TYPST_VERSION } from './typst-install.js'
import { loadCatalog } from './index-source.js'
import { readPageBlocks } from './blocks.js'
import { chapterCacheDir, legacyTranslationRoot, translationRoot } from './translation-cache.js'
import { translatePage } from './translate.js'
import { startChapterJob } from './translate-job.js'
import { artifactPdfPath, chapterPdfPath } from './pdf-source.js'
import { sendPdfFile, fileEtag, matchesEtag } from './pdf-stream.js'
import { checkForUpdate } from './update.js'
import { detectEnvironment } from './environment.js'
import { renderMarkdown } from './render.js'
import { readState, writeState } from './state.js'
import { cleanTemporary, emptyTrash, measureStorage, pruneStaleJobs, pruneTranslationIdle, pruneTrash, scanDuplicates } from './storage.js'

/** Route prefix owned by this plugin. */
export const PREFIX = '/pdfdesk'

/** The reader's pdf.js build, by relative name so a path can never escape. */
function vendorContentType(name) {
  if (name === 'pdf.min.mjs' || name === 'pdf.worker.min.mjs') return 'text/javascript; charset=utf-8'
  if (/^wasm\/[A-Za-z0-9._-]+\.wasm$/.test(name)) return 'application/wasm'
  if (/^wasm\/[A-Za-z0-9._-]+_nowasm_fallback\.js$/.test(name)) return 'text/javascript; charset=utf-8'
  if (/^cmaps\/[A-Za-z0-9._-]+\.bcmap$/.test(name)) return 'application/octet-stream'
  // The hand-drawn text face, split into upstream's unicode-range subsets.
  if (/^fonts\/excalifont\/Excalifont-Regular-[a-f0-9]+\.woff2$/.test(name)) return 'font/woff2'
  if (name === 'fonts/excalifont/OFL.txt') return 'text/plain; charset=utf-8'
  if (name === 'fonts/zhhand/Xiaolai-Regular.ttf') return 'font/ttf'
  if (name === 'fonts/zhhand/OFL.txt') return 'text/plain; charset=utf-8'
  if (/^rough\/[^/]+\.mjs$/.test(name)) return 'text/javascript; charset=utf-8'
  if (name === 'rough/LICENSE') return 'text/plain; charset=utf-8'
  // KaTeX renders the overlay text layer's formulas; only the browser build and
  // the woff2 subsets are vendored (the .woff/.ttf fallbacks are not served).
  if (name === 'katex/katex.min.js') return 'text/javascript; charset=utf-8'
  if (name === 'katex/katex.min.css') return 'text/css; charset=utf-8'
  if (/^katex\/fonts\/[A-Za-z0-9._-]+\.woff2$/.test(name)) return 'font/woff2'
  if (name === 'katex/LICENSE') return 'text/plain; charset=utf-8'
  if (name === 'host-ui.cjs') return 'text/javascript; charset=utf-8'
  if (name === 'host-ui.css') return 'text/css; charset=utf-8'
  return null
}

/** Cover image extensions the shelf accepts, in preference order. */
const COVER_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

/** Subfolder for covers painted by the cover studio. */
const COVER_GENERATED_DIR = '生成'

/** One studio cover is a 360×480 JPEG; larger images do not belong in a library. */
const COVER_MAX_BYTES = 300 * 1024

/** A 300 KB JPEG is ~400 KB of base64, plus the JSON envelope. */
const COVER_BODY_MAX_BYTES = 512 * 1024

/**
 * Book ids that own a studio-painted cover (`封面/生成/<id>.jpg`).
 * @param {string} dir - the active library's cover directory.
 * @returns {Promise<string[]>} ids (may be empty).
 */
async function generatedCoverIds(dir) {
  try {
    const names = await readdir(join(dir, COVER_GENERATED_DIR))
    const ids = []
    for (const name of names) {
      const match = /^(.+)\.jpg$/i.exec(name)
      if (match !== null) ids.push(match[1])
    }
    return ids
  } catch {
    return []
  }
}

/**
 * Book ids that have the user's own cover image (the top-level `封面/<id>.<ext>`).
 * @param {string} dir - the active library's cover directory.
 * @returns {Promise<string[]>} ids (may be empty).
 */
async function userCoverIds(dir) {
  try {
    const names = await readdir(dir)
    const ids = []
    for (const name of names) {
      const match = /^(.+)\.(png|jpe?g|webp)$/i.exec(name)
      if (match !== null) ids.push(match[1])
    }
    return ids
  } catch {
    // a library without a cover folder simply has no covers
    return []
  }
}

/**
 * The manifest summary both the JSON path-import and the upload import return,
 * so the settings page renders one shape either way.
 * @param {{ manifest: object }} verified - a checksum-verified backup.
 * @returns {object} the summary.
 */
function backupSummary(verified) {
  const included = verified.manifest.included ?? {}
  return {
    format: verified.manifest.format,
    createdAt: verified.manifest.createdAt,
    plugin: verified.manifest.plugin ?? null,
    machine: verified.manifest.machine ?? null,
    included,
    paths: verified.manifest.paths ?? null,
    files: Array.isArray(verified.manifest.files) ? verified.manifest.files.length : 0,
  }
}

/**
 * HTTP status for one import-pipeline refusal.
 * @param {string} code - `RejectError.code`.
 * @returns {number} status.
 */
function rejectStatus(code) {
  if (code === 'too-large') return 413
  if (code === 'render-unavailable') return 503
  if (code === 'render-failed') return 502
  if (code === 'no-library') return 409
  return 400
}

/**
 * Read the request body for a mutation.
 * @param {import('node:http').IncomingMessage} request - inbound request.
 * @param {import('node:http').ServerResponse} response - outbound response.
 * @param {number} [limit] - body ceiling; defaults to the tiny position-sized cap.
 * @returns {Promise<unknown | undefined>} the body, or undefined after a failure was answered.
 */
async function mutationBody(request, response, limit) {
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
 * The bytes behind one `data:image/...;base64,` URL.
 * @param {string} value - the data URL the browser rasterized.
 * @returns {{ data: Buffer, mediaType: string } | null} the bytes and media type, or null when unusable.
 */
function imageBytesOf(value) {
  const comma = value.indexOf(',')
  if (comma < 0) return null
  const match = /^data:(image\/(?:png|jpeg|webp));base64$/i.exec(value.slice(0, comma))
  if (match === null) return null
  try {
    const data = Buffer.from(value.slice(comma + 1), 'base64')
    return data.length === 0 ? null : { data, mediaType: match[1].toLowerCase() }
  } catch {
    return null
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
 * Build the prefix handler for the plugin's routes.
 * @param {{ libraryDir: string, fragmentDir: string, artifactDir: string, coverDir: string, indexPath: string, statePath: string, resumeRatio?: number, toolsDir?: string }} config - resolved paths and behavior (the profile's library is the fallback).
 * @param {{ resolveTarget?: () => Promise<{ workspaceId: string | null, cwd: string }>, listWorkspaces?: () => Promise<Array<{ id: string, title: string, path: string }>>, pending?: { list: Function, put: Function, remove: Function }, links?: { list: Function, add: Function, remove: Function }, contextPressure?: (sessionId: string) => Promise<object | null>, libraries?: { list: Function, active: Function, add: Function, setActive: Function, remove: Function }, translationMigration?: () => Promise<object>, revealFile?: (path: string) => void, installToolkit?: (libraryDir: string) => Promise<object>, aiTranslate?: (choice: object) => Promise<object>, renderThumbs?: (job: { path: string, root: string, width: number, first: number, last: number }) => Promise<void> }} [options] - host capabilities the routes expose.
 * @returns {(request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse) => Promise<void>} the handler.
 */
export function createHandler(config, options = {}) {
  const pending = options.pending
  const links = options.links
  const libraries = options.libraries
  // A burst of artifact reads (expand a chapter, click three files) must not
  // rescan the whole library each time; a short window is enough for that and
  // still refreshes on the next deliberate look.
  const CATALOG_TTL_MS = 2000
  let cachedCatalog = null
  let cachedAt = 0
  let cachedLibraryId = ''

  /**
   * The library every read route works on.
   * @returns {Promise<object>} the active library, or the profile's fallback.
   */
  /**
 * Locate a chapter's own PDF through the catalog (the same path the reader uses).
 * @param {object} library - active library entry.
 * @param {string} bookId - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<string|null>} absolute path, or null when missing.
 */


function runTool(script, args, env = {}) {
  const pythons = [process.env.MATH_DESK_PYTHON, 'python', 'py'].filter(Boolean)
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
      execFile(pythons[index], [script, ...args], { timeout: 240000, windowsHide: true, env: { ...process.env, ...env } }, (error, stdout, stderr) => {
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
function engineToolEnv(options) {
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
 * @returns {Promise<string>} the tool's stdout.
 */
function toolOutput(script, args, env = {}) {
  const pythons = [process.env.MATH_DESK_PYTHON, 'python', 'py'].filter(Boolean)
  return new Promise((resolve, reject) => {
    const next = index => {
      if (index >= pythons.length) {
        reject(new Error('没有可用的 Python'))
        return
      }
      execFile(
        pythons[index],
        [script, ...args],
        { timeout: 180000, windowsHide: true, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, ...env } },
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
          next(index + 1)
        }
      )
    }
    next(0)
  })
}

/**
 * Render one question mark's framed region to a PNG beside the question store.
 * The picture is what a scanned page can give the model: text extraction is
 * empty there, and “page 13” alone does not tell it what was framed.
 * @param {object} config - resolved plugin paths.
 * @param {object} library - the active library.
 * @param {{ book: object, chapter: object }} match - the catalog rows.
 * @param {object} question - `{ id, page, rect }`.
 * @returns {Promise<string>} the absolute PNG path.
 */
async function renderQuestionCrop(config, library, match, question) {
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

async function chapterPdf(library, bookId, code) {
  const current = await catalog()
  const match = resolveChapter(current, bookId, code)
  if (match.ok !== true) return null
  const source = chapterPdfPath(library, match.book, match.chapter)
  return source.ok ? source.path : null
}

/**
 * The DeepSeek key for translation: config or env first, then the stored file.
 * @returns {Promise<string>} the key, or '' when none is configured.
 */
async function deepseekKey() {
  if (typeof config.deepseekApiKey === 'string' && config.deepseekApiKey !== '') return config.deepseekApiKey
  try {
    const raw = await readFile(join(config.dataDir, 'deepseek.json'), 'utf8')
    const stored = JSON.parse(raw)
    return typeof stored.apiKey === 'string' ? stored.apiKey : ''
  } catch {
    return ''
  }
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
 * @param {unknown} error - the thrown value.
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
    if (match.ok) return match
    return { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
  }

  /* ---------------------------------------------------------- thumbnails -- */

  /** Thumbnail widths the split panel may ask for, in CSS pixels. */
  const THUMB_WIDTH_MIN = 80
  // 240 is the grid cell; the double-click preview asks for one page at reading
  // size (1200) so a low-quality scan's title still lands above 480 px.
  const THUMB_WIDTH_MAX = 1600
  const THUMB_WIDTH_DEFAULT = 240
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
    if (!source.ok) {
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

  return async function handle(request, response) {
    try {
      // DSH's trust fence: Host/Origin validation and browser authentication.
      // The loopback check below is defence-in-depth, not the authentication.
      if (typeof options.requestRejection === 'function') {
        const rejection = options.requestRejection(request)
        if (rejection !== undefined) {
          response.statusCode = rejection
          response.end()
          return
        }
      }
      if (!isLoopback(request)) {
        fail(response, 403, 'forbidden', '只接受本机请求')
        return
      }
      const url = new URL(request.url ?? '/', 'http://localhost')
      const path = url.pathname.replace(/\/+$/, '')


      // Features that need a catalog stop at a clear 409 instead of inventing a
      // default library. Library management, settings, static assets and session
      // bookkeeping remain available so the user can add the first library.
      const libraryFree = path === `${PREFIX}/bootstrap`
        || path.startsWith(`${PREFIX}/libraries`)
        || path === `${PREFIX}/update`
        || path === `${PREFIX}/qa-persona`
        || path === `${PREFIX}/deepseek-key`
        || path.startsWith(`${PREFIX}/vendor/`)
        || path === `${PREFIX}/font`
        || path === `${PREFIX}/engine`
        || path === `${PREFIX}/font/file`
        || path === `${PREFIX}/backup/settings`
        || path === `${PREFIX}/state`
        || path === `${PREFIX}/pending`
        || path === `${PREFIX}/pending/remove`
        || path === `${PREFIX}/context`
        || path === `${PREFIX}/ai-catalog`
        || path === `${PREFIX}/ai-session`
        || path === `${PREFIX}/ai-probe`
        || path === `${PREFIX}/clear-translation-cache`
        || path === `${PREFIX}/purge`
        || path === `${PREFIX}/imports`
        || path === `${PREFIX}/exports`
        || path === `${PREFIX}/reveal`
        || path === `${PREFIX}/imports/stage`
        || path === `${PREFIX}/storage`
        || path === `${PREFIX}/storage/clean`
        || path === `${PREFIX}/exports/delete`
        || path === `${PREFIX}/storage/prune`
      if (!libraryFree && (libraries === undefined || (await libraries.active()) === null)) {
        fail(response, 409, 'no-library', '还没有书库，请先在书库页添加一个')
        return
      }

      // The translation cache moved from the plugin data folder into the library
      // (DEC-0014 §5). Every route that reads or writes it waits for the one-time
      // migration first, so the new folder is never read half-migrated.
      if (path === `${PREFIX}/blocks`
        || path === `${PREFIX}/translate-chapter`
        || path === `${PREFIX}/clear-translation-cache`
        || path === `${PREFIX}/rebuild-overlay`
        || path === `${PREFIX}/realign-overlay`
        || path === `${PREFIX}/rebuild-translated`) {
        await ensureTranslationCache()
      }

      if (path === `${PREFIX}/backup`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        // Browser settings are a portable JSON blob; the old 16 KB cap rejected a
        // profile once it carried a few preference keys and killed the socket
        // (the page showed net::ERR_UNEXPECTED instead of a readable error).
        const body = await mutationBody(request, response, 16 * 1024 * 1024)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const action = typeof record.action === 'string' ? record.action : ''
        try {
          if (action === 'create' || action === 'create-async') {
            const source = record.include !== null && typeof record.include === 'object' ? record.include : {}
            const include = {
              sessions: source.sessions !== false,
              workspace: source.workspace !== false,
              pluginState: source.pluginState !== false,
              libraryData: source.libraryData !== false,
              settings: source.settings === true,
              fonts: source.fonts === true,
              projcache: source.projcache === true,
            }
            const runCreate = async () => {
              let list = []
              if (libraries !== undefined && typeof libraries.list === 'function') {
                const rows = await libraries.list().catch(() => [])
                list = (Array.isArray(rows) ? rows : []).map(row => ({ id: row.id, name: row.name, libraryDir: row.libraryDir }))
              } else {
                const active = await activeLibrary()
                list = [{ id: active.id, name: active.name, libraryDir: active.libraryDir }]
              }
              return createBackup({
                dataDir: config.dataDir,
                libraries: list,
                include,
                settings: include.settings && record.settings !== null && typeof record.settings === 'object' ? record.settings : undefined,
                pluginVersion: PLUGIN_VERSION,
                machine: { platform: process.platform, oldHome: process.env.USERPROFILE ?? process.env.HOME ?? '' },
              })
            }
            if (action === 'create-async') {
              // A real profile's sessions make packing take long enough that a
              // synchronous request can be cut by the transport; return the job
              // and let the settings page poll `GET /exports`.
              try {
                sendJson(response, 200, { ok: true, job: startExportJob('backup', runCreate) })
              } catch (error) {
                fail(response, 409, 'busy', String(error && error.message ? error.message : error))
              }
              return
            }
            const backup = await runCreate()
            sendJson(response, 200, {
              ok: true,
              name: backup.name,
              bytes: backup.bytes,
              files: backup.files,
              included: backup.manifest.included,
              download: `${PREFIX}/backup/file?name=${encodeURIComponent(backup.name)}`,
            })
            return
          }
          if (action === 'inspect') {
            const source = typeof record.path === 'string' ? record.path : ''
            if (source === '') {
              fail(response, 400, 'invalid-path', '请选择迁移包文件')
              return
            }
            const verified = await readBackup(source)
            sendJson(response, 200, { ok: true, manifest: backupSummary(verified) })
            return
          }
          if (action === 'import') {
            const source = typeof record.path === 'string' ? record.path : ''
            if (source === '') {
              fail(response, 400, 'invalid-path', '请选择迁移包文件')
              return
            }
            const roots = record.libraryRoots !== null && typeof record.libraryRoots === 'object' ? record.libraryRoots : {}
            const report = await importBackup({
              archivePath: source,
              dataDir: config.dataDir,
              libraryRoots: Object.fromEntries(Object.entries(roots).filter(([, value]) => typeof value === 'string' && value !== '')),
              strategy: typeof record.strategy === 'string' ? record.strategy : 'merge',
            })
            // An uploaded package lives in tmp/ only until its import finishes.
            if (/^import-[0-9a-f-]+\.zip$/.test(basename(source)) && source.startsWith(join(config.dataDir, 'tmp'))) {
              await rm(source, { force: true }).catch(() => {})
            }
            sendJson(response, 200, { ok: true, report })
            return
          }
          fail(response, 400, 'unknown-action', `未知的迁移操作：${action}`)
        } catch (error) {
          const message = String(error && error.message ? error.message : error)
          fail(response, 500, 'backup-failed', message)
        }
        return
      }

      if (path === `${PREFIX}/backup/settings`) {
        try {
          const raw = await readFile(join(config.dataDir, 'backup', 'imported-settings.json'), 'utf8')
          const parsed = JSON.parse(raw)
          sendJson(response, 200, { ok: true, settings: parsed !== null && typeof parsed === 'object' ? parsed : {} })
        } catch {
          fail(response, 404, 'missing-settings', '没有导入的浏览器设置')
        }
        return
      }

      if (path === `${PREFIX}/backup/file`) {
        const name = url.searchParams.get('name') ?? ''
        if (!isExportName(name)) {
          fail(response, 400, 'invalid-name', '迁移包名称不合法')
          return
        }
        try {
          const bytes = await readFile(join(config.dataDir, 'backup', name))
          sendBytes(response, 200, bytes, 'application/zip', `attachment; filename="${name}"`)
        } catch {
          fail(response, 404, 'missing-file', '找不到这个迁移包')
        }
        return
      }

      if (path === `${PREFIX}/exports`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        sendJson(response, 200, {
          ok: true,
          items: await listExports(config.dataDir),
          jobs: listJobs(),
        })
        return
      }

      if (path === `${PREFIX}/reveal`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const name = typeof record.name === 'string' ? record.name : ''
        if (!isExportName(name)) {
          fail(response, 400, 'invalid-name', '不是插件的打包文件')
          return
        }
        const file = join(config.dataDir, 'backup', name)
        const info = await stat(file).catch(() => null)
        if (info === null || !info.isFile()) {
          fail(response, 404, 'missing-file', '找不到这个文件')
          return
        }
        try {
          const reveal = typeof options.revealFile === 'function' ? options.revealFile : revealInFileManager
          reveal(file)
          sendJson(response, 200, { ok: true })
        } catch (error) {
          fail(response, 500, 'reveal-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      // Settings → 数据 shows where the space went. Reading is always safe and
      // costs nothing at startup: the panel asks when it opens (DEC-0014 §4).
      if (path === `${PREFIX}/storage`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        try {
          const listed = libraries === undefined ? { items: [] } : await libraries.list().catch(() => ({ items: [] }))
          const report = await measureStorage({
            dataDir: config.dataDir,
            libraries: Array.isArray(listed.items) ? listed.items : [],
          })
          sendJson(response, 200, { ok: true, ...report })
        } catch (error) {
          fail(response, 500, 'storage-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      // Only what an interrupted run left behind: upload scratch, stale stage
      // packages and a half-packed staging tree. A running packing job owns its
      // staging tree, so nothing under `backup/` is touched while one runs.
      if (path === `${PREFIX}/storage/clean`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        try {
          const busy = listJobs().some(job => job.status === 'running')
          const result = await cleanTemporary({ dataDir: config.dataDir, busy })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'storage-clean-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      // The user asked for a way off the packing history: a package is only a
      // file in `backup/`, so deleting removes exactly that one file and the
      // record disappears with it (the history is a directory scan).
      if (path === `${PREFIX}/exports/delete`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const name = typeof record.name === 'string' ? record.name : ''
        if (!isExportName(name)) {
          fail(response, 400, 'invalid-name', '不是插件的打包文件')
          return
        }
        const file = join(config.dataDir, 'backup', name)
        const info = await stat(file).catch(() => null)
        if (info === null || !info.isFile()) {
          fail(response, 404, 'missing-file', '找不到这个打包文件')
          return
        }
        try {
          await rm(file, { force: true })
          sendJson(response, 200, { ok: true })
        } catch (error) {
          fail(response, 500, 'export-delete-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      // Opens one library's folder in the OS file manager. The card already
      // shows the path; this saves the user from copying it into Explorer.
      if (path === `${PREFIX}/library/reveal`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const wanted = typeof record.library === 'string' ? record.library : ''
        const library = await requireLibrary(response)
        if (library === null) return
        let target = library
        if (wanted !== '' && libraries !== undefined) {
          const listed = await libraries.list().catch(() => ({ items: [] }))
          const found = (Array.isArray(listed.items) ? listed.items : [])
            .find(item => item !== null && typeof item === 'object' && item.id === wanted)
          if (found !== undefined && typeof found.libraryDir === 'string' && found.libraryDir !== '') target = found
        }
        try {
          const reveal = typeof options.revealDirectory === 'function' ? options.revealDirectory : revealDirectory
          reveal(target.libraryDir)
          sendJson(response, 200, { ok: true, path: target.libraryDir })
        } catch (error) {
          fail(response, 500, 'reveal-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      // Retention is a button, not a timer: the three windows below only ever run
      // because the user pressed one, and each one is explicit about its target.
      if (path === `${PREFIX}/storage/prune`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const target = record.target === 'trash' || record.target === 'translation' || record.target === 'jobs' ? record.target : ''
        const days = Math.max(1, Math.min(3650, Math.round(Number(record.days) || 90)))
        if (target === '') {
          fail(response, 400, 'bad-target', '未知的清理目标')
          return
        }
        try {
          let result = { removed: 0, bytes: 0 }
          if (target === 'jobs') {
            result = await pruneStaleJobs({ dataDir: config.dataDir, days })
          } else if (target === 'translation') {
            const listed = libraries === undefined ? { items: [] } : await libraries.list().catch(() => ({ items: [] }))
            result = await pruneTranslationIdle({
              libraries: Array.isArray(listed.items) ? listed.items : [],
              days,
            })
          } else {
            const library = await requireLibrary(response)
            if (library === null) return
            result = await pruneTrash({ library, days })
          }
          sendJson(response, 200, { ok: true, target, days, ...result })
        } catch (error) {
          fail(response, 500, 'storage-prune-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      // Content-duplicate report. Read-only by design: the PDFs belong to the
      // user, so the panel only tells them which files are the same.
      if (path === `${PREFIX}/duplicates`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const library = await requireLibrary(response)
        if (library === null) return
        try {
          sendJson(response, 200, { ok: true, ...(await scanDuplicates({ library })) })
        } catch (error) {
          fail(response, 500, 'duplicates-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/library-export`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const library = await requireLibrary(response)
        if (library === null) return
        const runExport = () => exportLibrary({
          library,
          dataDir: config.dataDir,
          includeArtifacts: record.includeArtifacts === true,
        })
        if (record.async === true) {
          try {
            sendJson(response, 200, { ok: true, job: startExportJob('library-export', runExport) })
          } catch (error) {
            fail(response, 409, 'busy', String(error && error.message ? error.message : error))
          }
          return
        }
        try {
          const result = await runExport()
          sendJson(response, 200, {
            ok: true,
            ...result,
            download: `${PREFIX}/backup/file?name=${encodeURIComponent(result.name)}`,
          })
        } catch (error) {
          fail(response, 500, 'library-export-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/pdf-export`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const library = await requireLibrary(response)
        if (library === null) return
        const runExport = () => exportPdfPack({
          library,
          dataDir: config.dataDir,
          scope: record.scope === 'fragments' || record.scope === 'whole' ? record.scope : 'both',
        })
        if (record.async === true) {
          try {
            sendJson(response, 200, { ok: true, job: startExportJob('pdf-pack', runExport) })
          } catch (error) {
            fail(response, 409, 'busy', String(error && error.message ? error.message : error))
          }
          return
        }
        try {
          const result = await runExport()
          sendJson(response, 200, { ok: true, ...result, download: `${PREFIX}/backup/file?name=${encodeURIComponent(result.name)}` })
        } catch (error) {
          fail(response, 500, 'pdf-export-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/engine`) {
        const typeset = options.typeset ?? {}
        if (request.method === 'GET') {
          sendJson(response, 200, {
            ok: true,
            engine: typeof typeset.engine === 'string' ? typeset.engine : 'latex',
            typst: typeof typeset.typst === 'string' ? typeset.typst : '',
            version: typeof typeset.version === 'string' ? typeset.version : '',
            source: typeof typeset.source === 'string' ? typeset.source : 'missing',
            installed: installed(),
            pinnedVersion: TYPST_VERSION,
            platform: process.platform,
          })
          return
        }
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET 或 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        try {
          sendJson(response, 200, { ok: true, ...(await installTypst()) })
        } catch (error) {
          const code = error !== null && error !== undefined && error.code ? String(error.code) : 'install-failed'
          fail(response, code === 'unsupported' ? 400 : 502, code, String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/split`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        let body
        try {
          body = await readJson(request, 1024 * 1024)
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const book = typeof body.book === 'string' ? body.book : ''
        const ranges = typeof body.ranges === 'string' ? body.ranges : ''
        if (book === '' || ranges === '') {
          fail(response, 400, 'invalid-body', '缺少 book 或 ranges')
          return
        }
        // Resolve the book against the library the user is looking at: `config`
        // still points at the profile's default library, so a book in any other
        // active library was reported as missing.
        const current = await catalog(true)
        const row = Array.isArray(current.books) ? current.books.find(item => item.id === book) : undefined
        if (row === undefined) {
          fail(response, 404, 'unknown-book', '没有这本书')
          return
        }
        const chapters = Array.isArray(row.chapters) ? row.chapters : []
        const chapter = chapters.find(item => item.whole === true) ?? chapters[0]
        if (chapter === undefined) {
          fail(response, 404, 'unknown-chapter', '这本书没有可拆分的 PDF')
          return
        }
        const library = await activeLibrary()
        const source = chapterPdfPath(library, row, chapter)
        if (source.ok !== true || typeof source.path !== 'string') {
          fail(response, 404, 'not-found', '找不到整本 PDF')
          return
        }
        // 输出按书库规则写进 `分片/<书id>/`，命名交给 split_pdf.py（与书库同一套规则）。
        const outDir = join(library.fragmentDir, book)
        try {
          const output = await runTool(join(config.toolsDir, 'split_pdf.py'), [source.path, outDir, '--id', book, '--ranges', ranges])
          invalidateCatalog()
          sendJson(response, 200, { ok: true, outDir, output })
        } catch (error) {
          fail(response, 502, 'split-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/font`) {
        if (request.method === 'GET') {
          sendJson(response, 200, { ok: true, ...(await fontStatus(config.dataDir)) })
          return
        }
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET 或 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        let body
        try {
          body = await readJson(request, 90 * 1024 * 1024)
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const record = body !== null && typeof body === 'object' ? body : {}
        const action = typeof record.action === 'string' ? record.action : ''
        try {
          if (action === 'remove') {
            sendJson(response, 200, { ok: true, ...(await removeFont(config.dataDir)) })
            return
          }
          if (action === 'download') {
            sendJson(response, 200, { ok: true, ...(await downloadFont({ dataDir: config.dataDir })) })
            return
          }
          if (action === 'install') {
            const bytes = typeof record.data === 'string' ? Buffer.from(record.data, 'base64') : Buffer.alloc(0)
            sendJson(response, 200, { ok: true, ...(await installFont({ dataDir: config.dataDir, bytes })) })
            return
          }
          fail(response, 400, 'unknown-action', `未知的字体操作：${action}`)
        } catch (error) {
          const reason = error !== null && error !== undefined ? error.code : ''
          fail(
            response,
            reason === 'too-large' ? 413 : reason === 'download-failed' || reason === 'no-fetch' ? 502 : 400,
            reason === 'too-large' ? 'too-large' : reason === 'download-failed' ? 'download-failed' : 'font-failed',
            String(error && error.message ? error.message : error)
          )
        }
        return
      }

      if (path === `${PREFIX}/font/file`) {
        const bytes = await readFont(config.dataDir)
        if (bytes === null) {
          fail(response, 404, 'missing-font', '还没有安装手写字体')
          return
        }
        sendBytes(response, 200, bytes, 'font/ttf', 'inline; filename="Xiaolai-Regular.ttf"')
        return
      }

      if (path === `${PREFIX}/qa-persona`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        // The Socratic persona is a local workflow file, never shipped with the
        // plugin: `~/.dsh/pdfdesk/qa-persona.md`. A missing file is simply empty.
        try {
          const raw = await readFile(join(config.dataDir, 'qa-persona.md'), 'utf8')
          sendJson(response, 200, { ok: true, persona: raw })
        } catch {
          sendJson(response, 200, { ok: true, persona: '' })
        }
        return
      }

      if (path === `${PREFIX}/bootstrap`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        // The Refresh button is a deliberate look: bypass the short reuse window.
        // A first run has no library: return an explicit empty payload so the
        // browser shows the add-a-library page instead of a fabricated default.
        const libraryList = libraries === undefined || typeof libraries.list !== 'function'
          ? { items: [], activeId: null }
          : await libraries.list()
        const library = libraryList.items.length === 0 ? null : await activeLibrary()
        const state = await readState(config.statePath)
        if (library === null) {
          sendJson(response, 200, {
            ok: true,
            version: PLUGIN_VERSION,
            source: 'missing',
            indexIgnored: false,
            problem: null,
            library: null,
            libraries: libraryList,
            libraryDir: '',
            fragmentDir: '',
            artifactDir: '',
            indexPath: '',
            covers: [],
            target: { workspaceId: null, cwd: '' },
            // Read-only display value: the settings page shows it and never writes it.
            dataDir: config.dataDir,
            environment: { ...detectEnvironment(), apiKey: (await deepseekKey()) !== '' },
            workspaces: typeof options.listWorkspaces === 'function' ? await options.listWorkspaces() : [],
            resumeRatio: typeof config.resumeRatio === 'number' ? config.resumeRatio : 0.85,
            pending: pending === undefined ? {} : await pending.list(),
            links: links === undefined ? {} : await links.list(),
            shelves: { hidden: [], shelves: [] },
            books: [],
            skipped: [],
            warnings: [],
            state,
          })
          return
        }
        let fresh
        try {
          fresh = await catalog(true)
        } catch (error) {
          fresh = {
            source: 'missing',
            indexIgnored: false,
            problem: String(error !== null && error !== undefined && error.message ? error.message : error),
            books: [],
            skipped: [],
            warnings: [],
          }
        }
        const target = typeof options.resolveTarget === 'function'
          ? await options.resolveTarget()
          : { workspaceId: null, cwd: library.libraryDir }
        // Every chapter carries its absolute PDF path once. A new conversation's
        // prompt can then name the file directly instead of paying for a search;
        // an unplaceable chapter (hand-edited catalog) simply has no path.
        const pdfConfig = { libraryDir: library.libraryDir, fragmentDir: library.fragmentDir }
        const booksWithPaths = (Array.isArray(fresh.books) ? fresh.books : []).map(book => ({
          ...book,
          chapters: Array.isArray(book.chapters)
            ? book.chapters.map(chapter => {
              const pdf = chapterPdfPath(pdfConfig, book, chapter)
              return pdf.ok ? { ...chapter, pdfPath: pdf.path } : chapter
            })
            : book.chapters,
        }))
        const userCovers = await userCoverIds(library.coverDir)
        const generatedCovers = await generatedCoverIds(library.coverDir)
        const userCoverSet = new Set(userCovers)
        sendJson(response, 200, {
          ok: true,
          version: PLUGIN_VERSION,
          source: fresh.source,
          indexIgnored: fresh.indexIgnored,
          problem: fresh.problem,
          library: {
            id: library.id,
            name: library.name,
            mode: library.mode,
            libraryDir: library.libraryDir,
            fragmentDir: library.fragmentDir,
            artifactDir: library.artifactDir,
            coverDir: library.coverDir,
          },
          libraries: libraryList,
          libraryDir: library.libraryDir,
          fragmentDir: library.fragmentDir,
          artifactDir: library.artifactDir,
          indexPath: library.indexPath,
          covers: [...userCoverSet, ...generatedCovers.filter(id => !userCoverSet.has(id))],
          // Only covers the shelf actually shows from `生成/`: a user image wins,
          // so a stale generated file behind it must not make the studio think
          // the active cover is disposable.
          generated: generatedCovers.filter(id => !userCoverSet.has(id)),
          target,
          // Read-only display value: the settings page shows it and never writes it.
          dataDir: config.dataDir,
          environment: { ...detectEnvironment(), apiKey: (await deepseekKey()) !== '' },
          workspaces: typeof options.listWorkspaces === 'function' ? await options.listWorkspaces() : [],
          resumeRatio: typeof config.resumeRatio === 'number' ? config.resumeRatio : 0.85,
          pending: pending === undefined ? {} : await pending.list(),
          links: links === undefined ? {} : await links.list(),
          shelves: options.shelves === undefined ? { hidden: [], shelves: [] } : await options.shelves.get(library.id),
          books: booksWithPaths,
          skipped: fresh.skipped,
          warnings: fresh.warnings,
          state,
        })
        return
      }

      if (path === `${PREFIX}/update`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const result = await checkForUpdate(config.updateProxy)
        sendJson(response, 200, result)
        return
      }

      if (path === `${PREFIX}/render`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const current = await catalog()
          const chapter = resolveChapter(current, body.book, body.code)
          if (chapter.ok !== true) {
            fail(response, 404, 'no-chapter', '找不到这一章')
            return
          }
          const name = basename(String(body.name ?? ''))
          if (!/\.md$/i.test(name)) {
            fail(response, 400, 'bad-name', '只支持渲染 .md 文件')
            return
          }
          const library = await activeLibrary()
          const dir = join(library.libraryDir, '产物', body.book, body.code)
          const source = join(dir, name)
          try {
            await stat(source)
          } catch {
            fail(response, 404, 'missing-file', '文件不存在（可能已被删除），请点「重新读取」刷新列表')
            return
          }
          const out = `${source.slice(0, source.length - 3)}.pdf`
          await renderMarkdown(options.md2texScript, source, out, engineToolEnv(options))
          sendJson(response, 200, { ok: true, path: out })
        } catch (error) {
          fail(response, 503, 'render-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/print-page`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const match = resolveChapter(await catalog(), record.book, String(record.code ?? '').toLowerCase())
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const name = typeof record.name === 'string' ? record.name : ''
        // Only a text product can become a print page; a PDF prints itself.
        if (!/\.(md|markdown|txt)$/i.test(name)) {
          fail(response, 400, 'not-printable', '只有 Markdown 产物可以生成打印页')
          return
        }
        const library = await activeLibrary()
        const artifact = await readArtifact(library, match.book, match.chapter, name)
        if (artifact.ok !== true) {
          fail(response, artifact.reason === 'not-found' ? 404 : 400, 'print-read-failed', '读不到这个产物')
          return
        }
        const html = printPageHtml(`${match.book.id} / ${match.chapter.code} / ${name}`, markdownToHtml(artifact.text))
        sendJson(response, 200, { ok: true, title: name, html })
        return
      }

      if (path === `${PREFIX}/deepseek-key`) {
        if (request.method === 'GET') {
          sendJson(response, 200, { ok: true, configured: (await deepseekKey()) !== '' })
          return
        }
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET 或 POST')
          return
        }
        try {
          const body = await readJson(request)
          const key = typeof body.key === 'string' ? body.key.trim() : ''
          if (key !== '' && !key.startsWith('sk-')) {
            fail(response, 400, 'bad-key', 'API Key 应以 sk- 开头')
            return
          }
          await mkdir(config.dataDir, { recursive: true })
          await writeFile(join(config.dataDir, 'deepseek.json'), `${JSON.stringify({ apiKey: key })}\n`, { encoding: 'utf8', mode: 0o600 })
          sendJson(response, 200, { ok: true, configured: key !== '' })
        } catch (error) {
          fail(response, 500, 'key-save-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/blocks`) {
        try {
          const book = url.searchParams.get('book') ?? ''
          const code = (url.searchParams.get('code') ?? '').toLowerCase()
          const page = Number.parseInt(url.searchParams.get('page') ?? '', 10)
          if (!Number.isFinite(page) || page < 1) {
            fail(response, 400, 'bad-page', '页码不合法')
            return
          }
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const blocks = await readPageBlocks({
            script: join(config.toolsDir, 'pdf_blocks.py'),
            source,
            pageIndex: page,
          })
          // The overlay records where each translated block actually landed; the
          // reader's "框选整页" boxes are cut from that record when it exists, so
          // a frame never has to guess the translation's size. Older translations
          // have no layout and keep the original-box fallback.
          let pageSize = null
          try {
            const layout = JSON.parse(await readFile(
              join(chapterCacheDir(library, book, code), `page-${String(page).padStart(3, '0')}.layout.json`),
              'utf8'))
            const rows = layout !== null && typeof layout === 'object' && Array.isArray(layout.blocks) ? layout.blocks : []
            if (layout !== null && typeof layout === 'object' && layout.page !== null && typeof layout.page === 'object'
              && Number.isFinite(Number(layout.page.width)) && Number.isFinite(Number(layout.page.height))) {
              pageSize = { width: Number(layout.page.width), height: Number(layout.page.height) }
            }
            const byId = new Map(rows.map(row => [String(row.id), row]))
            for (const block of blocks) {
              const row = byId.get(String(block.id))
              if (row === undefined || !Array.isArray(row.dst) || row.dst.length !== 4) continue
              const dst = row.dst.map(Number)
              if (!dst.every(Number.isFinite)) continue
              block.dst = dst
              if (Number.isFinite(Number(row.fontPt))) block.fontPt = Number(row.fontPt)
              // What a DOM text layer needs to put the same text on the same
              // printed baseline; absent in sidecars written before v1.5.
              if (Array.isArray(row.box) && row.box.length === 4) {
                const box = row.box.map(Number)
                if (box.every(Number.isFinite)) block.box = box
              }
              if (Number.isFinite(Number(row.baseline))) block.baseline = Number(row.baseline)
              if (Number.isFinite(Number(row.leadingPt))) block.leadingPt = Number(row.leadingPt)
              if (typeof row.align === 'string') block.align = row.align
              if (typeof row.overflow === 'boolean') block.overflow = row.overflow
            }
          } catch {
            // No layout for this page yet.
          }
          sendJson(response, 200, { ok: true, blocks, page: pageSize })
        } catch (error) {
          fail(response, 500, 'blocks-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/chapter-text`) {
        try {
          const book = url.searchParams.get('book') ?? ''
          const code = (url.searchParams.get('code') ?? '').toLowerCase()
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const result = await prepareChapterText({
            script: join(config.toolsDir, 'pdf_text.py'),
            source,
            libraryDir: library.libraryDir,
            book,
            code,
            refresh: url.searchParams.get('refresh') === '1',
            run: (script, args) => toolOutput(script, args),
          })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          const noText = error !== null && error !== undefined && error.code === 'no-text'
          fail(
            response,
            noText ? 422 : 500,
            noText ? 'no-text' : 'text-failed',
            String(error && error.message ? error.message : error)
          )
        }
        return
      }

      if (path === `${PREFIX}/base-session`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const book = typeof body.book === 'string' ? body.book : ''
          const code = typeof body.code === 'string' ? body.code.toLowerCase() : ''
          const mode = typeof body.mode === 'string' ? body.mode : ''
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const info = await stat(source)
          const text = await prepareChapterText({
            script: join(config.toolsDir, 'pdf_text.py'),
            source,
            libraryDir: library.libraryDir,
            book,
            code,
            pdf: { size: info.size, mtimeMs: Math.round(info.mtimeMs) },
            run: (script, args) => toolOutput(script, args),
          })
          const services = typeof options.sessionServices === 'function' ? options.sessionServices() : null
          if (services === null || services === undefined || services.agents === undefined || services.query === undefined) {
            fail(response, 503, 'session-unavailable', '会话服务尚未就绪')
            return
          }
          // Archiving is what keeps the base session out of the sidebar; without
          // it we would create a visible conversation the user never asked for.
          if (services.workspace === undefined || typeof services.workspace.archiveSession !== 'function') {
            fail(response, 503, 'archive-unavailable', '会话归档服务尚未就绪')
            return
          }
          const base = await ensureBaseSession({
            agents: services.agents,
            workspace: services.workspace,
            sessionQuery: services.query,
            libraryDir: library.libraryDir,
            book,
            code,
            cwd: library.libraryDir,
            pdf: { size: info.size, mtimeMs: Math.round(info.mtimeMs) },
            textPath: text.path,
            createMessage: value => ({
              role: 'user',
              id: `pdfdesk-${randomUUID()}`,
              content: [{ type: 'text', text: value }],
              source: { kind: 'user' },
            }),
            newId: () => `session-${randomUUID()}`,
            atSeqOf: boundarySeq,
          })
          let branch = null
          if (mode !== '') {
            branch = await ensureBranchSession({
              agents: services.agents,
              sessionQuery: services.query,
              libraryDir: library.libraryDir,
              book,
              code,
              cwd: library.libraryDir,
              manifest: base.manifest,
              mode,
              newId: () => `session-${randomUUID()}`,
            })
          }
          sendJson(response, 200, {
            ok: true,
            base: { id: base.sessionId, created: base.created },
            branch: branch === null ? null : { id: branch.sessionId, created: branch.created },
          })
        } catch (error) {
          const reason = error !== null && error !== undefined ? error.code : ''
          if (reason === 'no-text') {
            fail(response, 422, 'no-text', '这一章没有可提取的文本（可能是扫描件）')
          } else if (reason === 'bad-mode' || reason === 'no-base') {
            fail(response, 400, String(reason), String(error && error.message ? error.message : error))
          } else if (reason === 'no-boundary') {
            fail(response, 409, 'no-boundary', '基础会话没有完成一个完整回合')
          } else {
            fail(response, 500, 'base-session-failed', String(error && error.message ? error.message : error))
          }
        }
        return
      }

      // The per-page Markdown/block caches only matter while a chapter is being
      // translated or resumed; once the PDF is produced they are dead weight.
      // Settings → 数据 offers one button instead of asking the user to find the
      // folder. Running jobs own their state file and are left alone.
      if (path === `${PREFIX}/clear-translation-cache`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          let removed = 0
          let skipped = 0
          // Every registered library owns its own cache now; the legacy global
          // folder is still cleared so a pre-migration leftover cannot linger.
          const roots = []
          const listed = libraries === undefined ? { items: [] } : await libraries.list()
          for (const item of Array.isArray(listed.items) ? listed.items : []) {
            if (item !== null && typeof item === 'object' && typeof item.libraryDir === 'string' && item.libraryDir !== '') {
              roots.push(translationRoot(item))
            }
          }
          roots.push(legacyTranslationRoot(config.dataDir))
          roots.push(join(config.dataDir, 'translate-jobs'))
          for (const root of roots) {
            const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
            for (const entry of entries) {
              const target = join(root, entry.name)
              if (entry.isFile() && entry.name.endsWith('.json')) {
                let running = false
                try {
                  const state = JSON.parse(await readFile(target, 'utf8'))
                  running = state !== null && typeof state === 'object' && state.status === 'running'
                } catch {
                  running = false
                }
                if (running) {
                  skipped += 1
                  continue
                }
              }
              await rm(target, { recursive: true, force: true })
              removed += 1
            }
          }
          // The split panel's thumbnails (240 px) and the double-click preview
          // images (1200 px) are rebuildable too, and this button is the one
          // "unimportant cache" entry in Settings → 数据. Report them apart so
          // the note can say how much of the cleanup was thumbnails.
          let thumbs = 0
          const thumbRoot = join(config.dataDir, 'thumbs')
          for (const entry of await readdir(thumbRoot, { withFileTypes: true }).catch(() => [])) {
            const target = join(thumbRoot, entry.name)
            if (!(await rm(target, { recursive: true, force: true }).then(() => true, () => false))) continue
            thumbs += 1
          }
          sendJson(response, 200, { ok: true, removed, skipped, thumbs })
        } catch (error) {
          fail(response, 500, 'clear-cache-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/translate-chapter`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const target = body.target === 'zh' ? 'zh' : 'en'
          // `resume` fills pages that never came back, reusing the cached
          // per-page markdown instead of paying to translate them again.
          const resume = body.resume === true
          const library = await activeLibrary()
          const source = await chapterPdf(library, body.book, body.code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const outPath = join(dirname(source), `${basename(source, '.pdf')}_translated.pdf`)
          // Resolve the model before the job starts: a model that cannot read
          // images (or a missing one) is a 4xx the user can act on, not a job
          // that runs to the end with zero translated pages.
          let ai
          try {
            ai = await aiFor(body.ai)
          } catch (error) {
            if (answerAiFailure(response, error)) return
            throw error
          }
          const jobId = await startChapterJob({
            jobDir: join(config.dataDir, 'translate-jobs'),
            cacheDir: chapterCacheDir(library, body.book, body.code),
            toolsDir: config.toolsDir,
            overlayPath: join(dirname(source), `${basename(source, '.pdf')}_overlay.pdf`),
            rasterScript: join(config.toolsDir, 'pdf_raster.py'),
            md2texScript: options.md2texScript,
            overlayScript: options.overlayScript,
            typstEnv: options.typstEnv,
            ai,
            source,
            outPath,
            target,
            book: body.book,
            code: body.code,
            resume,
          })
          sendJson(response, 200, { ok: true, jobId })
        } catch (error) {
          fail(response, 502, 'translate-start-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/translate-status`) {
        try {
          const jobId = url.searchParams.get('job') ?? ''
          if (!/^tr-[a-z0-9]+$/.test(jobId)) {
            fail(response, 400, 'bad-job', '任务编号不合法')
            return
          }
          const raw = await readFile(join(config.dataDir, 'translate-jobs', `${jobId}.json`), 'utf8')
          const state = JSON.parse(raw)
          sendJson(response, 200, { ...state, ok: true })
        } catch (error) {
          fail(response, 404, 'job-missing', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/translate-cancel`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const jobId = typeof body.job === 'string' ? body.job : ''
          if (!/^tr-[a-z0-9]+$/.test(jobId)) {
            fail(response, 400, 'bad-job', '任务编号不合法')
            return
          }
          await mkdir(join(config.dataDir, 'translate-jobs'), { recursive: true })
          await writeFile(join(config.dataDir, 'translate-jobs', `${jobId}.cancel`), '1', 'utf8')
          sendJson(response, 200, { ok: true })
        } catch (error) {
          fail(response, 500, 'cancel-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/shared-prefix`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          if (body === null || typeof body !== 'object' || body.action !== 'clear') {
            fail(response, 400, 'unknown-action', '未知的共享前缀操作')
            return
          }
          const library = await activeLibrary()
          const result = await clearSharedPrefixCache(library.libraryDir)
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'shared-prefix-clear-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/attachments/file`) {
        const match = await chapterFromQuery(url)
        if (match.ok !== true) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const name = safeAttachmentName(url.searchParams.get('name') ?? '')
        if (name === 'manifest.json') {
          fail(response, 404, 'missing-file', '找不到这个附件')
          return
        }
        const library = await activeLibrary()
        const dir = attachmentsDir(library.libraryDir, match.book.id, match.chapter.code)
        try {
          const body = await readFile(join(dir, name))
          const extension = extname(name).slice(1).toLowerCase()
          const type = extension === 'pdf'
            ? 'application/pdf'
            : extension === 'png' ? 'image/png'
              : extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg'
                : extension === 'webp' ? 'image/webp'
                  : extension === 'gif' ? 'image/gif'
                    : extension === 'bmp' ? 'image/bmp'
                      : 'application/octet-stream'
          sendBytes(response, 200, body, type, `inline; filename*=UTF-8''${encodeURIComponent(name)}`)
        } catch {
          fail(response, 404, 'missing-file', '找不到这个附件')
        }
        return
      }

      if (path === `${PREFIX}/attachments`) {
        if (request.method === 'GET') {
          const match = await chapterFromQuery(url)
          if (match.ok !== true) {
            fail(response, match.status, match.code, match.message)
            return
          }
          const library = await activeLibrary()
          sendJson(response, 200, { ok: true, ...(await listAttachments(library.libraryDir, match.book.id, match.chapter.code)) })
          return
        }
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET 或 POST')
          return
        }
        // An upload is a base64 file body: the default 16 KB JSON limit would
        // reject every real attachment before it reached the size check.
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        let body
        try {
          body = await readJson(request, 80 * 1024 * 1024)
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const match = resolveChapter(await catalog(), record.book, String(record.code ?? '').toLowerCase())
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        try {
          const library = await activeLibrary()
          let sourcePath = typeof record.path === 'string' ? record.path : ''
          let cleanup = null
          if (sourcePath === '' && typeof record.data === 'string' && record.data !== '') {
            // Browser upload: decode into a temp file, then reuse the copy-in
            // path so naming, limits and the manifest behave identically.
            const bytes = Buffer.from(record.data, 'base64')
            if (bytes.length > MAX_ATTACHMENT_BYTES) {
              fail(response, 413, 'too-large', '附件超过 50 MB')
              return
            }
            cleanup = join(tmpdir(), `pdfdesk-upload-${randomUUID()}${extname(String(record.name ?? '')).toLowerCase()}`)
            await writeFile(cleanup, bytes)
            sourcePath = cleanup
          }
          try {
            let storedPath = sourcePath
            let pdfPath = null
            const originalName = typeof record.name === 'string' && record.name !== '' ? record.name : sourcePath
            if (isPptPath(originalName)) {
              pdfPath = join(tmpdir(), `pdfdesk-ppt-${randomUUID()}.pdf`)
              await convertPptToPdf({ source: sourcePath, outPath: pdfPath })
              storedPath = pdfPath
            }
            try {
              const item = await addAttachment({
                libraryDir: library.libraryDir,
                book: match.book.id,
                code: match.chapter.code,
                sourcePath: storedPath,
                name: pdfPath === null ? (typeof record.name === 'string' ? record.name : undefined) : pdfNameForPpt(originalName),
              })
              sendJson(response, 200, { ok: true, item })
            } finally {
              if (pdfPath !== null) await unlink(pdfPath).catch(() => {})
            }
          } finally {
            if (cleanup !== null) await unlink(cleanup).catch(() => {})
          }
        } catch (error) {
          const reason = error !== null && error !== undefined ? error.code : ''
          if (reason === 'no-converter') {
            fail(response, 503, 'no-converter', String(error.message ?? '没有可用的 PPT 转换器'))
            return
          }
          fail(
            response,
            reason === 'too-large' ? 413 : reason === 'bad-type' || reason === 'not-file' ? 400 : 500,
            reason === 'too-large' ? 'too-large' : reason === 'bad-type' ? 'bad-type' : 'attachment-add-failed',
            String(error && error.message ? error.message : error)
          )
        }
        return
      }

      if (path === `${PREFIX}/attachments/remove`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const match = resolveChapter(await catalog(), record.book, String(record.code ?? '').toLowerCase())
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        try {
          const library = await activeLibrary()
          const result = await removeAttachment({
            libraryDir: library.libraryDir,
            book: match.book.id,
            code: match.chapter.code,
            name: typeof record.name === 'string' ? record.name : '',
          })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'attachment-remove-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/questions`) {
        const library = await activeLibrary()
        if (request.method === 'GET') {
          const match = await chapterFromQuery(url)
          if (match.ok !== true) {
            fail(response, match.status, match.code, match.message)
            return
          }
          sendJson(response, 200, { ok: true, ...(await readQuestions(library.libraryDir, match.book.id, match.chapter.code)) })
          return
        }
        if (request.method !== 'PUT') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET 或 PUT')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const match = resolveChapter(await catalog(), record.book, String(record.code ?? '').toLowerCase())
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        try {
          sendJson(response, 200, { ok: true, ...(await writeQuestions(library.libraryDir, match.book.id, match.chapter.code, record)) })
        } catch (error) {
          fail(response, 400, 'questions-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/question-crop` || path === `${PREFIX}/question-crops`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        let body
        try {
          body = await readJson(request, 2 * 1024 * 1024)
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const record = body !== null && typeof body === 'object' ? body : {}
        const match = resolveChapter(await catalog(), record.book, String(record.code ?? '').toLowerCase())
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const library = await activeLibrary()
        if (path === `${PREFIX}/question-crop`) {
          try {
            sendJson(response, 200, { ok: true, path: await renderQuestionCrop(config, library, match, record) })
          } catch (error) {
            const reason = error !== null && error !== undefined ? error.code : ''
            fail(
              response,
              reason === 'no-pdf' || reason === 'bad-question' ? 400 : 502,
              reason === 'no-pdf' ? 'no-pdf' : reason === 'bad-question' ? 'bad-question' : 'crop-failed',
              String(error && error.message ? error.message : error),
            )
          }
          return
        }
        // Batch: session seed wants a picture for every existing mark, including
        // ones created before this feature. Cached crops are reused until the
        // PDF itself changes.
        const stored = await readQuestions(library.libraryDir, match.book.id, match.chapter.code)
        const questions = Array.isArray(stored.questions) ? stored.questions : []
        const source = chapterPdfPath(library, match.book, match.chapter)
        const pdfInfo = source.ok === true ? await stat(source.path).catch(() => null) : null
        const items = []
        for (const question of questions.slice(0, 40)) {
          const out = join(library.libraryDir, '.pdfdesk', 'questions', match.book.id, match.chapter.code, 'crops', `${question.id}.webp`)
          const existing = await stat(out).catch(() => null)
          if (existing === null || existing.isFile() !== true || (pdfInfo !== null && existing.mtimeMs < pdfInfo.mtimeMs)) {
            try {
              await renderQuestionCrop(config, library, match, question)
            } catch {
              continue
            }
          }
          items.push({ id: question.id, path: out })
        }
        sendJson(response, 200, { ok: true, items, total: questions.length, truncated: questions.length > 40 })
        return
      }

      if (path === `${PREFIX}/annotations`) {
        try {
          const library = await activeLibrary()
          if (request.method === 'POST') {
            const body = await readJson(request)
            const book = pathSegment(body.book)
            const code = pathSegment(String(body.code ?? '').toLowerCase())
            const page = Number.parseInt(String(body.page ?? ''), 10)
            if (book === '' || code === '' || !Number.isFinite(page) || page < 1) {
              fail(response, 400, 'bad-annotations-request', '书、章或页码不合法')
              return
            }
            const result = await writeAnnotations(library.libraryDir, book, code, page, body)
            sendJson(response, 200, { ok: true, updatedAt: result.updatedAt })
            return
          }
          const book = pathSegment(url.searchParams.get('book'))
          const code = pathSegment((url.searchParams.get('code') ?? '').toLowerCase())
          if (book === '' || code === '') {
            fail(response, 400, 'bad-annotations-request', '书或章不合法')
            return
          }
          sendJson(response, 200, { ok: true, ...(await readAnnotations(library.libraryDir, book, code)) })
        } catch (error) {
          fail(response, 500, 'annotations-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/annotations-bulk`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const book = pathSegment(body.book)
          const code = pathSegment(String(body.code ?? '').toLowerCase())
          if (book === '' || code === '') {
            fail(response, 400, 'bad-annotations-request', '书或章不合法')
            return
          }
          const library = await activeLibrary()
          const result = await seedAnnotations(library.libraryDir, book, code, body.pages)
          sendJson(response, 200, { ok: true, added: result.added })
        } catch (error) {
          fail(response, 500, 'annotations-bulk-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/import-annots`) {        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const library = await activeLibrary()
          const file = join(library.artifactDir, body.book, body.code, `${body.code}_export.annots.json`)
          let spec = null
          try {
            spec = JSON.parse(await readFile(file, 'utf8'))
          } catch {
            fail(response, 404, 'no-sidecar', '没有找到标注 sidecar，请先「导出整章」')
            return
          }
          const pages = spec !== null && Array.isArray(spec.pages) ? spec.pages : []
          sendJson(response, 200, { ok: true, pages })
        } catch (error) {
          fail(response, 500, 'import-annots-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/export-chapter`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request, 8 * 1024 * 1024)
          const library = await activeLibrary()
          const source = await chapterPdf(library, body.book, body.code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const pages = Array.isArray(body.pages) ? body.pages : []
          const jobDir = join(config.dataDir, 'export-jobs')
          await mkdir(jobDir, { recursive: true })
          const jobId = `ex-${Date.now().toString(36)}`
          const progressPath = join(jobDir, `${jobId}.progress.json`)
          const specPath = join(jobDir, `${jobId}.spec.json`)
          await writeFile(specPath, JSON.stringify({ pages }), 'utf8')
          const overlayPath = join(dirname(source), `${basename(source, '.pdf')}_overlay.pdf`)
          const outDir = join(library.artifactDir, body.book, body.code)
          await mkdir(outDir, { recursive: true })
          const outName = `${body.code}_export.pdf`
          const jsonName = `${body.code}_export.annots.json`
          await writeFile(join(outDir, jsonName),
            JSON.stringify({ version: 1, book: body.book, code: body.code, pages }, null, 2), 'utf8')
          const outPath = join(outDir, outName)
          // Compose in the background and let the client poll the progress file;
          // a long chapter must not hang one HTTP request.
          void runTool(join(config.toolsDir, 'export_chapter.py'),
            [source, overlayPath, specPath, outPath, progressPath])
            .then(() => {})
            .catch(() => writeFile(`${progressPath}.error`, '1', 'utf8').catch(() => {}))
          sendJson(response, 200, { ok: true, jobId, pdf: outName, json: jsonName, pages: pages.length })
        } catch (error) {
          fail(response, 500, 'export-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/export-status`) {
        try {
          const jobId = url.searchParams.get('job') ?? ''
          if (!/^ex-[a-z0-9]+$/.test(jobId)) {
            fail(response, 400, 'bad-job', '任务编号不合法')
            return
          }
          const progressPath = join(config.dataDir, 'export-jobs', `${jobId}.progress.json`)
          let state = { status: 'running', done: 0, total: 0 }
          try {
            state = JSON.parse(await readFile(progressPath, 'utf8'))
          } catch {
            state = { status: 'running', done: 0, total: 0 }
          }
          if (existsSync(`${progressPath}.error`)) state = { status: 'error', error: '导出失败' }
          sendJson(response, 200, { ...state, ok: true })
        } catch (error) {
          fail(response, 404, 'status-missing', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/export-cancel`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const jobId = typeof body.job === 'string' ? body.job : ''
          if (!/^ex-[a-z0-9]+$/.test(jobId)) {
            fail(response, 400, 'bad-job', '任务编号不合法')
            return
          }
          await mkdir(join(config.dataDir, 'export-jobs'), { recursive: true })
          await writeFile(join(config.dataDir, 'export-jobs', `${jobId}.progress.json.cancel`), '1', 'utf8')
          sendJson(response, 200, { ok: true })
        } catch (error) {
          fail(response, 500, 'cancel-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/export-page`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request, 8 * 1024 * 1024)
          const library = await activeLibrary()
          const source = await chapterPdf(library, body.book, body.code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const page = Math.max(1, Math.round(Number(body.page) || 1))
          const masks = Array.isArray(body.masks) ? body.masks : []
          const annots = Array.isArray(body.annots) ? body.annots : []
          const tmpDir = join(config.dataDir, 'tmp')
          await mkdir(tmpDir, { recursive: true })
          const stamp = Date.now().toString(36)
          const masksPath = join(tmpDir, `export-${stamp}-masks.json`)
          const annotsPath = join(tmpDir, `export-${stamp}-annots.json`)
          await writeFile(masksPath, JSON.stringify(masks), 'utf8')
          await writeFile(annotsPath, JSON.stringify(annots), 'utf8')
          const overlayPath = join(dirname(source), `${basename(source, '.pdf')}_overlay.pdf`)
          const outDir = join(library.artifactDir, body.book, body.code)
          await mkdir(outDir, { recursive: true })
          const outName = `${body.code}_p${String(page).padStart(3, '0')}_export.pdf`
          const outPath = join(outDir, outName)
          try {
            await runTool(join(config.toolsDir, 'export_page.py'), [
              source, overlayPath, String(page), masksPath, annotsPath, outPath,
            ])
          } finally {
            await unlink(masksPath).catch(() => {})
            await unlink(annotsPath).catch(() => {})
          }
          sendJson(response, 200, { ok: true, pdf: outName, page })
        } catch (error) {
          fail(response, 500, 'export-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/rebuild-overlay`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const library = await activeLibrary()
          const source = await chapterPdf(library, body.book, body.code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const cacheDir = chapterCacheDir(library, body.book, body.code)
          const outPath = join(dirname(source), `${basename(source, '.pdf')}_overlay.pdf`)
          await runTool(join(config.toolsDir, 'rebuild_overlay.py'), [source, cacheDir, outPath, config.toolsDir],
            engineToolEnv(options))
          sendJson(response, 200, { ok: true, pdf: basename(outPath) })
        } catch (error) {
          fail(response, 500, 'rebuild-overlay-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/realign-overlay`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const library = await activeLibrary()
          const source = await chapterPdf(library, body.book, body.code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const cacheDir = chapterCacheDir(library, body.book, body.code)
          let pages = []
          try {
            pages = (await readdir(cacheDir)).filter(name => /^page-\d+\.md$/.test(name))
          } catch {
            pages = []
          }
          if (pages.length === 0) {
            fail(response, 404, 'no-cache', '还没有可复用的逐页译文，请先翻译这一章')
            return
          }
          const outPath = join(dirname(source), `${basename(source, '.pdf')}_overlay.pdf`)
          // This is an approximation built from cached text, so the overlay it
          // replaces stays next to it as `.bak` instead of just vanishing.
          await copyFile(outPath, `${outPath}.bak`).catch(() => {})
          await runTool(join(config.toolsDir, 'realign_overlay.py'), [source, cacheDir, outPath, config.toolsDir],
            engineToolEnv(options))
          sendJson(response, 200, { ok: true, pdf: basename(outPath) })
        } catch (error) {
          fail(response, 500, 'realign-overlay-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/rebuild-translated`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const library = await activeLibrary()
          const source = await chapterPdf(library, body.book, body.code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const cacheDir = chapterCacheDir(library, body.book, body.code)
          let pages = []
          try {
            pages = (await readdir(cacheDir)).filter(name => /^page-\d+\.md$/.test(name)).sort()
          } catch {
            pages = []
          }
          if (pages.length === 0) {
            fail(response, 404, 'no-cache', '还没有可复用的逐页译文，请先翻译这一章')
            return
          }
          const outPath = join(dirname(source), `${basename(source, '.pdf')}_translated.pdf`)
          // Re-render only when the renderer (or its engine) changed: the marker
          // keeps re-opening bilingual mode from spending seconds in a compiler.
          const renderTag = `${PLUGIN_VERSION}-${typeof options.overlayName === 'string' && options.overlayName.includes('typst') ? 'typst' : 'latex'}`
          const marker = join(cacheDir, '.render-version')
          let rendered = ''
          try {
            rendered = (await readFile(marker, 'utf8')).trim()
          } catch {
            rendered = ''
          }
          if (rendered === renderTag) {
            sendJson(response, 200, { ok: true, skipped: true, pdf: basename(outPath) })
            return
          }
          const chunks = []
          for (const name of pages) chunks.push(await readFile(join(cacheDir, name), 'utf8'))
          // Render on the source's own paper size: bilingual columns then look
          // like one book instead of "chapter page next to an A4 sheet".
          let paper = ''
          try {
            const sizes = JSON.parse(await toolOutput(join(config.toolsDir, 'pdf_pagesizes.py'), [source]))
            const size = Array.isArray(sizes) ? sizes[0] : null
            if (Array.isArray(size) && size.length === 2) paper = `${size[0] / 72},${size[1] / 72}`
          } catch {
            paper = ''
          }
          const draft = join(cacheDir, `.render-${renderTag}.md`)
          await writeFile(draft, chunks.join('\n\n\\newpage\n\n'), 'utf8')
          try {
            await renderMarkdown(
              options.md2texScript,
              draft,
              outPath,
              {
                ...engineToolEnv(options),
                // No generated heading: the pages carry the book's own one.
                MATH_DESK_NO_TITLE: '1',
                ...(paper === '' ? {} : { MATH_DESK_PAPER: paper }),
              }
            )
          } finally {
            await unlink(draft).catch(() => {})
          }
          await writeFile(marker, renderTag, 'utf8').catch(() => {})
          sendJson(response, 200, { ok: true, pdf: basename(outPath) })
        } catch (error) {
          fail(response, 500, 'rebuild-translated-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/translate-page`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request, 16 * 1024 * 1024)
          const image = typeof body.image === 'string' ? body.image : ''
          if (!image.startsWith('data:image/')) {
            fail(response, 400, 'bad-image', '缺少页面图片')
            return
          }
          if (image.length > 24 * 1024 * 1024) {
            fail(response, 413, 'image-too-large', '页面图片过大，请降低渲染倍率')
            return
          }
          const decoded = imageBytesOf(image)
          if (decoded === null) {
            fail(response, 400, 'bad-image', '页面图片格式不支持（需要 PNG/JPEG/WebP）')
            return
          }
          const target = body.target === 'zh' ? 'zh' : 'en'
          const library = await activeLibrary()
          const source = await chapterPdf(library, body.book, body.code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const dir = dirname(source)
          const name = basename(source)
          let ai
          try {
            ai = await aiFor(body.ai)
          } catch (error) {
            if (answerAiFailure(response, error)) return
            throw error
          }
          const imageRef = await ai.image(decoded.data, decoded.mediaType)
          const markdown = await translatePage({ chat: ai.chat, image: imageRef, target })
          if (body.mdOnly === true) {
            sendJson(response, 200, { ok: true, md: markdown })
            return
          }
          const mdPath = join(dir, `.translate-${Date.now()}.md`)
          await writeFile(mdPath, markdown, 'utf8')
          const out = join(dir, `${name.slice(0, name.length - 4)}_translated.pdf`)
          try {
            // The translated page keeps the book's own chapter heading; a
            // generated one would print the temp file name above it.
            await renderMarkdown(options.md2texScript, mdPath, out, { ...engineToolEnv(options), MATH_DESK_NO_TITLE: '1' })
          } finally {
            await unlink(mdPath).catch(() => {})
          }
          sendJson(response, 200, { ok: true, pdf: basename(out) })
        } catch (error) {
          fail(response, 502, 'translate-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/translate-render`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request, 32 * 1024 * 1024)
          const markdown = typeof body.md === 'string' ? body.md : ''
          if (markdown.trim() === '') {
            fail(response, 400, 'bad-markdown', '译文内容为空')
            return
          }
          const library = await activeLibrary()
          const source = await chapterPdf(library, body.book, body.code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const dir = dirname(source)
          const name = basename(source)
          const mdPath = join(dir, `.translate-${Date.now()}.md`)
          await writeFile(mdPath, markdown, 'utf8')
          const out = join(dir, `${name.slice(0, name.length - 4)}_translated.pdf`)
          try {
            await renderMarkdown(options.md2texScript, mdPath, out, { ...engineToolEnv(options), MATH_DESK_NO_TITLE: '1' })
          } finally {
            await unlink(mdPath).catch(() => {})
          }
          sendJson(response, 200, { ok: true, pdf: basename(out) })
        } catch (error) {
          fail(response, 502, 'translate-render-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/translated-info`) {
        try {
          const book = url.searchParams.get('book') ?? ''
          const name = basename(url.searchParams.get('name') ?? '')
          if (!/\.pdf$/i.test(name)) {
            sendJson(response, 200, { ok: true, exists: false })
            return
          }
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, url.searchParams.get('code') ?? '')
          if (source === null) {
            sendJson(response, 200, { ok: true, exists: false })
            return
          }
          const out = join(dirname(source), `${name.slice(0, name.length - 4)}_translated.pdf`)
          let exists = false
          try {
            await stat(out)
            exists = true
          } catch {
            exists = false
          }
          sendJson(response, 200, { ok: true, exists, pdf: basename(out) })
        } catch (error) {
          fail(response, 500, 'translated-info-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/trash-translated`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const name = basename(String(body.name ?? ''))
          if (!/\.pdf$/i.test(name)) {
            fail(response, 400, 'bad-name', '只支持 PDF 章节')
            return
          }
          const library = await activeLibrary()
          const source = await chapterPdf(library, body.book, body.code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const out = join(dirname(source), `${name.slice(0, name.length - 4)}_translated.pdf`)
          try {
            await stat(out)
          } catch {
            fail(response, 404, 'missing-file', '译文文件不存在')
            return
          }
          const trashDir = join(library.libraryDir, '回收站', '译文')
          await mkdir(trashDir, { recursive: true })
          await rename(out, join(trashDir, `${Date.now()}_${basename(out)}`))
          sendJson(response, 200, { ok: true })
        } catch (error) {
          fail(response, 500, 'trash-translated-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/trash-book`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await readJson(request)
        const record = body !== null && typeof body === 'object' ? body : {}
        const book = typeof record.book === 'string' ? record.book : ''
        const file = typeof record.file === 'string' ? record.file.trim() : ''
        const wholeOnly = record.whole === true
        if (book === '' || /[\\/:*?"<>|]/.test(book)) {
          fail(response, 400, 'bad-book', '书名不合法')
          return
        }
        if (file !== '' && /[\\/:*?"<>|]/.test(file)) {
          fail(response, 400, 'bad-file', '整本文件名不合法')
          return
        }
        const library = await activeLibrary()
        // "Remove the whole-book form" must never touch the split folder that
        // shares the book id: look only for the original whole PDF.
        if (wholeOnly) {
          const stem = (file === '' ? book : file).replace(/\.pdf$/i, '')
          let source = ''
          for (const dir of [join(library.libraryDir, '整本'), library.libraryDir, join(library.libraryDir, '分片')]) {
            const candidate = join(dir, `${stem}.pdf`)
            try {
              const info = await stat(candidate)
              if (info.isFile()) {
                source = candidate
                break
              }
            } catch {
              // try the next layout
            }
          }
          if (source === '') {
            fail(response, 404, 'missing', `找不到整本 PDF（${stem}.pdf）`)
            return
          }
          const trashDir = join(library.libraryDir, '回收站')
          await mkdir(trashDir, { recursive: true })
          const target = join(trashDir, `${Date.now()}-${basename(source)}`)
          await rename(source, target)
          invalidateCatalog()
          sendJson(response, 200, { ok: true, path: target })
          return
        }
        const current = await catalog()
        const row = current.books.find(item => item.id === book)
        const fragmentRoot = join(library.libraryDir, '分片')
        let source = ''
        const candidates = []
        if (row !== undefined && typeof row.dir === 'string' && row.dir !== '') candidates.push(join(fragmentRoot, row.dir))
        candidates.push(join(fragmentRoot, book))
        for (const candidate of candidates) {
          try {
            await stat(candidate)
            source = candidate
            break
          } catch {
            // try the next naming variant
          }
        }
        if (source === '') {
          // The hidden id may be a book title while the folder carries another
          // suffix: accept a single unambiguous prefix match.
          try {
            const entries = await readdir(fragmentRoot, { withFileTypes: true })
            const match = entries.find(entry => entry.isDirectory()
              && (entry.name === book || book.startsWith(entry.name) || entry.name.startsWith(book)))
            if (match !== undefined) source = join(fragmentRoot, match.name)
          } catch {
            // no fragment root at all: fall through to whole-book lookup
          }
        }
        if (source === '') {
          for (const sub of ['整本', '']) {
            try {
              const entries = await readdir(join(library.libraryDir, sub), { withFileTypes: true })
              const match = entries.find(entry => {
                if (!entry.isFile() || !/\.pdf$/i.test(entry.name)) return false
                const stem = entry.name.replace(/\.pdf$/i, '')
                return stem === book || stem.startsWith(book) || book.startsWith(stem)
              })
              if (match !== undefined) source = join(library.libraryDir, sub, match.name)
            } catch {
              // that folder does not exist
            }
            if (source !== '') break
          }
        }
        if (source === '') {
          fail(response, 404, 'missing', `找不到这本书的分片目录或整本 PDF（书 id: ${book}）`)
          return
        }
        const trash = join(library.libraryDir, '回收站')
        await mkdir(trash, { recursive: true })
        const target = join(trash, `${Date.now()}-${book}`)
        await rename(source, target)
        invalidateCatalog()
        sendJson(response, 200, { ok: true, path: target })
        return
      }

      if (path === `${PREFIX}/trash-artifact`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await readJson(request)
        const name = basename(String(body.name ?? ''))
        if (name === '') {
          fail(response, 400, 'bad-name', '文件名不能为空')
          return
        }
        const library = await activeLibrary()
        const source = join(library.libraryDir, '产物', body.book, body.code, name)
        try {
          await stat(source)
        } catch {
          fail(response, 404, 'missing', '文件不存在（可能已被删除）')
          return
        }
        const trash = join(library.libraryDir, '回收站')
        await mkdir(trash, { recursive: true })
        const target = join(trash, `${Date.now()}-${name}`)
        await rename(source, target)
        sendJson(response, 200, { ok: true, path: target })
        return
      }

      // Empties one library's `回收站`. Deleting a book only moves it there, so
      // the folder is the one place where user documents pile up; it is emptied
      // only on an explicit, confirmed click.
      if (path === `${PREFIX}/trash/empty`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const library = await requireLibrary(response)
        if (library === null) return
        try {
          const result = await emptyTrash(library)
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'trash-empty-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/imports`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const kind = url.searchParams.get('kind') ?? ''
        const name = url.searchParams.get('name') ?? ''
        const target = url.searchParams.get('target') === 'whole' ? 'whole' : 'fragment'
        const wantedStrategy = url.searchParams.get('strategy') ?? ''
        const strategy = wantedStrategy === 'overwrite' || wantedStrategy === 'skip' ? wantedStrategy : 'merge'
        const subdir = url.searchParams.get('subdir') ?? ''
        let received = null
        try {
          if (kind === 'pdf' || kind === 'md') {
            const library = await requireLibrary(response)
            if (library === null) return
            const extension = extname(String(name)).toLowerCase()
            // A whole-book PDF over the normal ceiling is allowed only when the
            // user already accepted the "split it first" warning: the client
            // sends allowLarge=1 after the second confirmation.
            const allowLarge = kind === 'pdf' && url.searchParams.get('allowLarge') === '1'
            const uploadLimit = allowLarge ? MAX_ARCHIVE_FILE_BYTES : MAX_UPLOAD_BYTES
            received = await receiveUpload(request, {
              dataDir: config.dataDir,
              limit: uploadLimit,
              extension: kind === 'pdf' ? '.pdf' : (['.md', '.markdown', '.txt'].includes(extension) ? extension : ''),
            })
            const report = await importSingle({
              targetDir: join(library.libraryDir, '整本'),
              dataDir: config.dataDir,
              name,
              kind,
              sourcePath: received.path,
              maxBytes: uploadLimit,
              render: options.md2texScript === undefined
                ? undefined
                : (source, out) => renderMarkdown(options.md2texScript, source, out, engineToolEnv(options)),
            })
            received = null
            invalidateCatalog()
            const first = report.imported[0] ?? null
            const duplicate = report.duplicates[0] ?? null
            sendJson(response, 200, {
              ok: true,
              report,
              ...(first === null ? {} : { path: first.path, pdf: first.path, bytes: first.bytes }),
              ...(first === null && duplicate !== null
                ? { path: join(report.targetDir, duplicate.existing), pdf: join(report.targetDir, duplicate.existing), bytes: 0, duplicate: true }
                : {}),
            })
            return
          }
          if (kind === 'book-zip') {
            const library = await requireLibrary(response)
            if (library === null) return
            if (/(^|[\\/])\.\.([\\/]|$)/.test(subdir)) {
              fail(response, 400, 'invalid-subdir', '子目录不能包含 ..')
              return
            }
            const parts = subdir.split(/[\\/]+/).filter(part => part !== '' && part !== '.' && part !== '..')
            const base = target === 'whole'
              ? join(library.libraryDir, '整本')
              : (typeof library.fragmentDir === 'string' && library.fragmentDir !== '' ? library.fragmentDir : join(library.libraryDir, '分片'))
            received = await receiveUpload(request, { dataDir: config.dataDir, limit: MAX_ARCHIVE_TOTAL_BYTES, extension: '.zip' })
            const report = await importArchive({
              archivePath: received.path,
              targetDir: parts.length === 0 ? base : join(base, ...parts),
              strategy,
            })
            invalidateCatalog()
            sendJson(response, 200, { ok: true, report })
            return
          }
          if (kind === 'migration') {
            received = await receiveUpload(request, { dataDir: config.dataDir, limit: MAX_ARCHIVE_TOTAL_BYTES, extension: '.zip' })
            await checkArchiveFile(received.path)
            const verified = await readBackup(received.path)
            const path = received.path
            const bytes = received.bytes
            // The client imports it next through /backup; that route deletes the file.
            received = null
            sendJson(response, 200, { ok: true, path, bytes, manifest: backupSummary(verified) })
            return
          }
          fail(response, 400, 'bad-kind', '未知的导入类型（kind 应为 pdf / md / book-zip / migration）')
        } catch (error) {
          const code = error instanceof RejectError ? error.code : (kind === 'migration' ? 'bad-archive' : 'import-failed')
          const status = error instanceof RejectError ? rejectStatus(code) : (kind === 'migration' ? 400 : 500)
          fail(response, status, code, String(error && error.message ? error.message : error))
        } finally {
          if (received !== null) await rm(received.path, { force: true }).catch(() => {})
        }
        return
      }

      // Book-import wizard: stage each package once, inspect it, then apply the
      // ticked books. Staging keeps the raw uploads out of the request that does
      // the work, so a slow inspect cannot cut the upload short.
      if (path === `${PREFIX}/imports/stage`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const tmpDir = join(config.dataDir, 'tmp')
        await mkdir(tmpDir, { recursive: true })
        // Two hours are plenty to finish a wizard; older stage files are dead.
        for (const name of await readdir(tmpDir).catch(() => [])) {
          if (!/^stage-[0-9a-f-]{36}\.zip$/.test(name)) continue
          const info = await stat(join(tmpDir, name)).catch(() => null)
          if (info !== null && Date.now() - info.mtimeMs > 2 * 60 * 60 * 1000) {
            await rm(join(tmpDir, name), { force: true }).catch(() => {})
          }
        }
        let received = null
        try {
          received = await receiveUpload(request, { dataDir: config.dataDir, limit: MAX_ARCHIVE_TOTAL_BYTES, extension: '.zip' })
          await checkArchiveFile(received.path)
          const token = `stage-${randomUUID()}.zip`
          await rename(received.path, join(tmpDir, token))
          received = null
          sendJson(response, 200, { ok: true, token })
        } catch (error) {
          const code = error instanceof RejectError ? error.code : 'stage-failed'
          fail(response, error instanceof RejectError ? rejectStatus(code) : 400, code, String(error && error.message ? error.message : error))
        } finally {
          if (received !== null) await rm(received.path, { force: true }).catch(() => {})
        }
        return
      }

      if (path === `${PREFIX}/book-import/inspect`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const library = await requireLibrary(response)
        if (library === null) return
        const pdfPath = stagedPath(record.pdf)
        if (pdfPath === null) {
          fail(response, 400, 'bad-package', '请先选择 PDF 包')
          return
        }
        const notesPath = record.notes === undefined || record.notes === null || record.notes === '' ? null : stagedPath(record.notes)
        if (notesPath === null && record.notes !== undefined && record.notes !== null && record.notes !== '') {
          fail(response, 400, 'bad-notes', '笔记包无效，请重新选择')
          return
        }
        if (await stat(pdfPath).catch(() => null) === null) {
          fail(response, 404, 'missing-package', 'PDF 包已过期，请重新选择')
          return
        }
        if (notesPath !== null && await stat(notesPath).catch(() => null) === null) {
          fail(response, 404, 'missing-notes', '笔记包已过期，请重新选择')
          return
        }
        try {
          const result = await inspectBookPack({
            archivePath: pdfPath,
            ...(notesPath === null ? {} : { notesPath }),
            libraryDir: library.libraryDir,
          })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 400, 'bad-package', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/book-import/apply`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const library = await requireLibrary(response)
        if (library === null) return
        const pdfPath = stagedPath(record.pdf)
        if (pdfPath === null) {
          fail(response, 400, 'bad-package', '请先选择 PDF 包')
          return
        }
        const notesPath = record.notes === undefined || record.notes === null || record.notes === '' ? null : stagedPath(record.notes)
        if (notesPath === null && record.notes !== undefined && record.notes !== null && record.notes !== '') {
          fail(response, 400, 'bad-notes', '笔记包无效，请重新选择')
          return
        }
        try {
          const result = await applyBookPack({
            archivePath: pdfPath,
            ...(notesPath === null ? {} : { notesPath }),
            libraryDir: library.libraryDir,
            selection: Array.isArray(record.books) ? record.books : [],
          })
          invalidateCatalog()
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'book-import-failed', String(error && error.message ? error.message : error))
        } finally {
          await discardStage(pdfPath)
          if (notesPath !== null) await discardStage(notesPath)
        }
        return
      }

      // One version of compatibility: the old browser-upload route forwards to
      // the unified pipeline and keeps its response shape for older pages.
      // `/import` and `/library-import` were the pre-v1.5 upload routes, kept one
      // release as thin wrappers. The client has used `/imports` since v1.5 and
      // the compatibility window is over: both routes are gone in this release.
      if (path === `${PREFIX}/samples`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const manifest = await readSampleManifest()
        if (manifest === null) {
          fail(response, 404, 'no-samples', '插件没有附带示例书')
          return
        }
        sendJson(response, 200, { ok: true, ...manifest })
        return
      }

      if (path === `${PREFIX}/samples/install`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const manifest = await readSampleManifest()
        if (manifest === null || manifest.book === undefined) {
          fail(response, 404, 'no-samples', '插件没有附带示例书')
          return
        }
        const bookId = String(manifest.book.id ?? '')
        if (!/^[^\\/:*?"<>|]{1,120}$/.test(bookId)) {
          fail(response, 400, 'bad-sample', '示例书的书 id 不合法')
          return
        }
        const library = await activeLibrary()
        const source = join(config.samplesDir, '分片', bookId)
        const target = join(library.fragmentDir, bookId)
        await mkdir(target, { recursive: true })
        let copied = 0
        let skipped = 0
        const names = Array.isArray(manifest.files) ? manifest.files : []
        for (const entry of names) {
          const name = typeof entry === 'string' ? entry : String(entry?.name ?? '')
          if (!/^[^\\/:*?"<>|]{1,200}\.pdf$/i.test(name)) continue
          // Always refresh: the bundled sample is ours, and an older copy in the
          // library (e.g. the pre-embedded-font render) must be replaced.
          try {
            await copyFile(join(source, name), join(target, name))
            copied += 1
          } catch {
            skipped += 1
          }
        }
        invalidateCatalog()
        sendJson(response, 200, { ok: true, book: bookId, dir: target, copied, skipped })
        return
      }

      if (path === `${PREFIX}/shelves`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (options.shelves === undefined) {
          fail(response, 503, 'unavailable', '书架分组存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const library = await activeLibrary()
        try {
          const saved = await options.shelves.put(library.id, body)
          sendJson(response, 200, { ok: true, ...saved })
        } catch (error) {
          fail(response, 400, 'invalid-shelves', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/libraries`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        if (libraries === undefined) {
          fail(response, 503, 'unavailable', '书库存储不可用')
          return
        }
        sendJson(response, 200, { ok: true, ...(await libraries.list()) })
        return
      }

      if (path === `${PREFIX}/libraries/add`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (libraries === undefined) {
          fail(response, 503, 'unavailable', '书库存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        try {
          const library = await libraries.add({
            libraryDir: typeof record.libraryDir === 'string' ? record.libraryDir : '',
            name: typeof record.name === 'string' ? record.name : '',
          })
          cachedLibraryId = ''
          sendJson(response, 200, { ok: true, library, ...(await libraries.list()) })
        } catch (error) {
          fail(response, 400, 'invalid-library', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/libraries/active`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (libraries === undefined) {
          fail(response, 503, 'unavailable', '书库存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const changed = typeof record.id === 'string' && await libraries.setActive(record.id)
        if (!changed) {
          fail(response, 404, 'unknown-library', '没有这个书库')
          return
        }
        cachedLibraryId = ''
        sendJson(response, 200, { ok: true, ...(await libraries.list()) })
        return
      }

      if (path === `${PREFIX}/libraries/remove`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (libraries === undefined) {
          fail(response, 503, 'unavailable', '书库存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        if (typeof record.id === 'string') await libraries.remove(record.id)
        cachedLibraryId = ''
        sendJson(response, 200, { ok: true, ...(await libraries.list()) })
        return
      }

      if (path === `${PREFIX}/toolkit/install`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (typeof options.installToolkit !== 'function') {
          fail(response, 503, 'unavailable', '工具包不可用')
          return
        }
        const library = await activeLibrary()
        try {
          const result = await options.installToolkit(library.libraryDir)
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'toolkit-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/artifact-counts`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const bookId = url.searchParams.get('book') ?? ''
        const current = await catalog()
        const book = Array.isArray(current.books) ? current.books.find(item => item.id === bookId) : undefined
        if (book === undefined) {
          fail(response, 404, 'unknown-book', `书库里没有 ${bookId}`)
          return
        }
        sendJson(response, 200, {
          ok: true,
          book: { id: book.id, title: book.title },
          counts: await countArtifacts(await activeLibrary(), book),
        })
        return
      }

      if (path === `${PREFIX}/artifacts`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const listing = await listArtifacts(await activeLibrary(), match.book, match.chapter)
        sendJson(response, 200, {
          ok: true,
          book: { id: match.book.id, title: match.book.title },
          chapter: { code: match.chapter.code, title: match.chapter.title },
          dir: listing.dir,
          missing: listing.missing,
          truncated: listing.truncated,
          artifacts: listing.artifacts,
        })
        return
      }

      if (path === `${PREFIX}/artifact`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const name = url.searchParams.get('name') ?? ''
        const preview = await readArtifact(await activeLibrary(), match.book, match.chapter, name)
        if (!preview.ok) {
          const status = preview.reason === 'not-found' ? 404 : preview.reason === 'bad-name' ? 400 : 415
          const messages = {
            'bad-name': '文件名不合法',
            'not-found': `这个章里没有 ${name}`,
            'not-text': '这种文件不在页内预览里显示（PDF 阅读器还没接入）',
            binary: '看起来是二进制文件，不在页内预览里显示',
            directory: '这是一个目录，不是文件',
          }
          fail(response, status, preview.reason, messages[preview.reason] ?? '读不了这个文件')
          return
        }
        sendJson(response, 200, { ok: true, ...preview })
        return
      }

      if (path === `${PREFIX}/pdf-layout`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        let body
        try {
          body = await readJson(request)
        } catch (error) {
          fail(response, 400, 'bad-json', String(error && error.message ? error.message : error))
          return
        }
        const payload = body !== null && typeof body === 'object' ? body : {}
        const match = resolveChapter(
          await catalog(),
          String(payload.book ?? ''),
          String(payload.code ?? '').toLowerCase(),
        )
        if (!match.ok) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const source = await thumbSource(match)
        if (!source.ok) {
          fail(response, source.status, source.code, source.message)
          return
        }
        const width = thumbWidth(payload.w)
        const first = Math.max(1, Math.round(Number(payload.from) || 1))
        const requestedLast = Math.round(Number(payload.to) || (first + 11))
        const last = Math.max(first, Math.min(requestedLast, first + THUMB_BATCH_MAX - 1))
        try {
          const result = await runThumbJob(source.key, () => ensureThumbRange(source, width, first, last))
          sendJson(response, 200, {
            ok: true,
            pages: result.info.pages,
            pageWidth: result.info.pageWidth,
            pageHeight: result.info.pageHeight,
            aspect: result.info.pageHeight / result.info.pageWidth,
            width,
            v: source.key,
            rendered: result.rendered,
          })
        } catch (error) {
          fail(response, 503, 'thumbs-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/pdf-thumb`) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const page = Math.round(Number(url.searchParams.get('page')))
        if (!Number.isInteger(page) || page < 1 || page > 20000) {
          fail(response, 400, 'bad-page', '页码不合法')
          return
        }
        const width = thumbWidth(url.searchParams.get('w'))
        const source = await thumbSource(match)
        if (!source.ok) {
          fail(response, source.status, source.code, source.message)
          return
        }
        const version = url.searchParams.get('v') ?? ''
        if (version !== '' && version !== source.key) {
          fail(response, 409, 'stale-thumb', 'PDF 已更新，请重新载入缩略图')
          return
        }
        let bytes
        try {
          bytes = await readFile(thumbImageFile(source.key, width, page))
        } catch {
          fail(response, 404, 'not-prepared', '缩略图还没生成')
          return
        }
        const etag = `"${source.key}-${width}-${page}"`
        if (sendNotModified(request, response, etag)) return
        sendBytes(response, 200, bytes, 'image/jpeg', undefined, { etag, maxAge: THUMB_CACHE_SECONDS })
        return
      }

      if (path === `${PREFIX}/pdf`) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const name = url.searchParams.get('name') ?? ''
        const library = await activeLibrary()
        const source = name === ''
          ? chapterPdfPath(library, match.book, match.chapter)
          : artifactPdfPath(library, match.book, match.chapter, name)
        if (!source.ok) {
          fail(response, 400, source.reason, '这个文件不能作为 PDF 打开')
          return
        }
        // A translation or overlay layer lives beside the chapter PDF; the
        // reader serves it through the same ranged, cacheable route.
        const variant = url.searchParams.get('variant') ?? ''
        let target = source.path
        if (variant === 'translated' || variant === 'overlay') {
          const suffix = variant === 'overlay' ? '_overlay' : '_translated'
          target = join(dirname(source.path), `${basename(source.path, '.pdf')}${suffix}.pdf`)
        }
        const sent = await sendPdfFile(request, response, target)
        if (sent.ok) return
        if (variant !== '') {
          fail(response, 404, 'missing-file', '还没有这一页/章的译文')
          return
        }
        const status = sent.reason === 'too-large' ? 413 : 404
        fail(response, status, sent.reason, sent.reason === 'too-large' ? '这个 PDF 太大了' : '找不到这个 PDF')
        return
      }

      if (path.startsWith(`${PREFIX}/vendor/`)) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const name = path.slice(`${PREFIX}/vendor/`.length)
        const contentType = vendorContentType(name)
        if (contentType === null) {
          fail(response, 404, 'not-found', '没有这个阅读器文件')
          return
        }
        const file = join(config.vendorDir, ...name.split('/'))
        let info
        try {
          info = await stat(file)
        } catch {
          fail(response, 404, 'missing-vendor', '阅读器文件缺失，请重新安装插件')
          return
        }
        // pdf.js fetches its worker for every document it opens. Without a
        // validator that was a fresh 1.26 MB download per open; with one the
        // browser revalidates or reuses it, and a plugin upgrade still lands
        // because the file's size/mtime changed.
        const etag = fileEtag(info)
        if (matchesEtag(request.headers['if-none-match'], etag)) {
          response.writeHead(304, { etag, 'cache-control': 'public, max-age=300' })
          response.end()
          return
        }
        let body
        try {
          body = await readFile(file)
        } catch {
          fail(response, 404, 'missing-vendor', '阅读器文件缺失，请重新安装插件')
          return
        }
        response.writeHead(200, {
          'content-type': contentType,
          'cache-control': 'public, max-age=300',
          etag,
          'content-length': body.length,
        })
        if (request.method === 'HEAD') response.end()
        else response.end(body)
        return
      }

      if (path === `${PREFIX}/artifact-ref`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const name = url.searchParams.get('name') ?? ''
        if (name === '' || name.includes('/') || name.includes('\\') || name.includes('..')) {
          fail(response, 400, 'bad-name', '文件名不合法')
          return
        }
        const library = await activeLibrary()
        const file = join(chapterArtifactDir(library, match.book.id, match.chapter.code), name)
        const info = await stat(file).catch(() => null)
        if (info === null || info.isFile() !== true) {
          fail(response, 404, 'not-found', '这个文件不存在')
          return
        }
        const rel = relative(library.libraryDir, file)
        sendJson(response, 200, { ok: true, rel: rel.replace(/\\/g, '/') })
        return
      }

      if (path === `${PREFIX}/pdf-ref`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const name = url.searchParams.get('name') ?? ''
        const source = name === ''
          ? chapterPdfPath(await activeLibrary(), match.book, match.chapter)
          : artifactPdfPath(await activeLibrary(), match.book, match.chapter, name)
        if (!source.ok) {
          fail(response, 400, source.reason, '这个文件不能作为 PDF 打开')
          return
        }
        // What the host's right-pane preview needs: a path relative to the
        // session's workspace, so no absolute library path leaves the Host.
        const rel = relative((await activeLibrary()).libraryDir, source.path)
        const inside = rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
        sendJson(response, 200, { ok: true, rel: inside ? rel.replace(/\\/g, '/') : '' })
        return
      }

      if (path === `${PREFIX}/cover`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const bookId = url.searchParams.get('book') ?? ''
        const current = await catalog()
        const book = Array.isArray(current.books) ? current.books.find(item => item.id === bookId) : undefined
        if (book === undefined) {
          fail(response, 404, 'unknown-book', `书库里没有 ${bookId}`)
          return
        }
        // A user's own image wins; the studio's painted cover is the fallback.
        const library = await activeLibrary()
        const candidates = Object.entries(COVER_TYPES).map(([extension, contentType]) => ({
          path: join(library.coverDir, `${bookId}.${extension}`),
          contentType,
          maxAge: 300,
        }))
        candidates.push({
          path: join(library.coverDir, COVER_GENERATED_DIR, `${bookId}.jpg`),
          contentType: 'image/jpeg',
          // The studio can overwrite this file at any time; revalidate every
          // load instead of letting a saved cover look stale for five minutes.
          maxAge: 0,
        })
        for (const candidate of candidates) {
          const info = await stat(candidate.path).catch(() => null)
          if (info === null || !info.isFile()) continue
          // Cover images repeat on every shelf render, so they get an entity tag
          // and a short private cache instead of the server's usual `no-store`.
          const etag = `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`
          if (sendNotModified(request, response, etag, candidate.maxAge)) return
          try {
            const body = await readFile(candidate.path)
            sendBytes(response, 200, body, candidate.contentType, undefined, { etag, maxAge: candidate.maxAge })
            return
          } catch {
            // A cover that vanished between stat and read is simply absent.
          }
        }
        fail(response, 404, 'no-cover', '这本书没有自定义封面')
        return
      }

      // Save (or remove) the one cover the studio painted for a book. The body
      // carries a 360×480 JPEG data URL; the file is written atomically so a
      // half-sent body never leaves a truncated cover behind.
      if (path === `${PREFIX}/cover-generate`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response, COVER_BODY_MAX_BYTES)
        if (body === undefined) return
        const payload = body !== null && typeof body === 'object' ? body : null
        const bookId = payload !== null && typeof payload.book === 'string' ? payload.book : ''
        if (payload === null || bookId === '' || bookId.includes('/') || bookId.includes('\\')) {
          fail(response, 400, 'invalid-cover', '缺少书名')
          return
        }
        const current = await catalog()
        const book = Array.isArray(current.books) ? current.books.find(item => item.id === bookId) : undefined
        if (book === undefined) {
          fail(response, 404, 'unknown-book', `书库里没有 ${bookId}`)
          return
        }
        const library = await activeLibrary()
        const generatedDir = join(library.coverDir, COVER_GENERATED_DIR)
        const target = join(generatedDir, `${bookId}.jpg`)
        if (payload.remove === true) {
          try {
            await rm(target, { force: true })
          } catch (error) {
            fail(response, 500, 'cover-remove-failed', String(error !== null && error !== undefined && error.message ? error.message : error))
            return
          }
          sendJson(response, 200, { ok: true, removed: true, book: bookId })
          return
        }
        const image = typeof payload.data === 'string' ? imageBytesOf(payload.data) : null
        if (image === null || image.mediaType !== 'image/jpeg') {
          fail(response, 400, 'invalid-cover', '封面必须是 JPEG 图片')
          return
        }
        if (image.data.length > COVER_MAX_BYTES) {
          fail(response, 400, 'cover-too-large', `封面图超过 ${Math.round(COVER_MAX_BYTES / 1024)} KB`)
          return
        }
        if (image.data.length < 3 || image.data[0] !== 0xff || image.data[1] !== 0xd8 || image.data[2] !== 0xff) {
          fail(response, 400, 'invalid-cover', '封面不是完整的 JPEG 图片')
          return
        }
        let temporary = ''
        try {
          await mkdir(generatedDir, { recursive: true })
          temporary = join(generatedDir, `.${bookId}.${process.pid}.${Date.now()}.tmp`)
          await writeFile(temporary, image.data)
          await rename(temporary, target)
        } catch (error) {
          if (temporary !== '') await rm(temporary, { force: true }).catch(() => {})
          fail(response, 500, 'cover-save-failed', String(error !== null && error !== undefined && error.message ? error.message : error))
          return
        }
        const info = await stat(target).catch(() => null)
        const rev = info === null ? Date.now().toString(36) : Math.floor(info.mtimeMs).toString(36)
        sendJson(response, 200, {
          ok: true,
          book: bookId,
          bytes: image.data.length,
          url: `${PREFIX}/cover?book=${encodeURIComponent(bookId)}&rev=${rev}`,
        })
        return
      }

      // The model inventory this deployment can route, for the settings page.
      // Read-only: it never selects a model and never writes the default.
      if (path === `${PREFIX}/ai-catalog`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const catalog = typeof options.aiCatalog === 'function' ? await options.aiCatalog() : null
        sendJson(response, 200, {
          ok: true,
          providers: catalog === null || catalog === undefined ? [] : catalog.providers,
          default: catalog === null || catalog === undefined ? null : catalog.default,
          failures: catalog === null || catalog === undefined ? [] : catalog.failures,
        })
        return
      }

      // Create one reader session with an explicit model. The model is creation
      // options only; the deployment default is never written.
      if (path === `${PREFIX}/ai-session`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const created = typeof options.aiSession === 'function' ? await options.aiSession(body) : null
          if (created === null) {
            fail(response, 409, 'ai-unavailable', '宿主没有提供模型会话')
            return
          }
          sendJson(response, 200, { ok: true, sessionId: created.sessionId, selection: created.selection })
        } catch (error) {
          fail(response, 400, 'ai-session-failed', String(error !== null && error !== undefined && error.message ? error.message : error))
        }
        return
      }

      // One-click isolation probe: build a throwaway session with the chosen
      // model and report whether the deployment default moved.
      if (path === `${PREFIX}/ai-probe`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = await readJson(request)
          const result = typeof options.aiProbe === 'function' ? await options.aiProbe(body) : null
          if (result === null) {
            fail(response, 409, 'ai-unavailable', '宿主没有提供模型会话')
            return
          }
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 400, 'ai-probe-failed', String(error !== null && error !== undefined && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/context`) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const sessionId = url.searchParams.get('session') ?? ''
        if (!/^[\w-]{1,80}$/.test(sessionId)) {
          fail(response, 400, 'invalid-session', '会话 id 不合法')
          return
        }
        const reading = typeof options.contextPressure === 'function'
          ? await options.contextPressure(sessionId)
          : null
        sendJson(response, 200, {
          ok: true,
          sessionId,
          context: reading === null ? null : {
            tokens: reading.tokens,
            window: reading.window,
            ratio: reading.ratio,
            source: reading.source,
          },
        })
        return
      }

      if (path === `${PREFIX}/digest`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (typeof options.digest !== 'function') {
          fail(response, 503, 'unavailable', '提纲生成不可用（缺少模型服务）')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const match = resolveChapter(await catalog(), typeof record.bookId === 'string' ? record.bookId : '', String(record.code ?? '').toLowerCase())
        if (!match.ok) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const ids = Array.isArray(record.sessionIds)
          ? record.sessionIds.filter(id => typeof id === 'string' && /^[\w-]{1,80}$/.test(id)).slice(0, 50)
          : []
        if (ids.length === 0) {
          fail(response, 400, 'no-sessions', '这一章还没有可总结的会话')
          return
        }
        try {
          const result = await options.digest({
            book: match.book,
            chapter: match.chapter,
            sessionIds: ids,
            mode: typeof record.mode === 'string' && /^[\w-]{1,16}$/.test(record.mode) ? record.mode : 'all',
          })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 502, 'digest-failed', String(error && error.message ? error.message : error))
        }
        return
      }

      if (path === `${PREFIX}/links`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (links === undefined) {
          fail(response, 503, 'unavailable', '挂载存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        if (typeof record.sessionId !== 'string' || record.sessionId === '') {
          fail(response, 400, 'invalid-body', 'sessionId 缺失')
          return
        }
        // Only a chapter the catalog knows can be linked, so a typo cannot
        // create a placement the page would never render.
        const match = resolveChapter(await catalog(), typeof record.bookId === 'string' ? record.bookId : '', String(record.code ?? '').toLowerCase())
        if (!match.ok) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        try {
          await links.add(record.sessionId, {
            bookId: match.book.id,
            code: match.chapter.code,
            mode: typeof record.mode === 'string' ? record.mode : 'qa',
          })
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        sendJson(response, 200, { ok: true, links: await links.list() })
        return
      }

      if (path === `${PREFIX}/links/remove`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        if (links !== undefined && typeof record.sessionId === 'string' && record.sessionId !== '') {
          try {
            await links.remove(record.sessionId, String(record.bookId ?? ''), String(record.code ?? '').toLowerCase())
          } catch (error) {
            fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
            return
          }
        }
        sendJson(response, 200, { ok: true, links: links === undefined ? {} : await links.list() })
        return
      }

      if (path === `${PREFIX}/pending`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (pending === undefined) {
          fail(response, 503, 'unavailable', 'pending 存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        if (typeof record.sessionId !== 'string' || record.sessionId === '') {
          fail(response, 400, 'invalid-body', 'sessionId 缺失')
          return
        }
        try {
          await pending.put(record.sessionId, record)
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        sendJson(response, 200, { ok: true, pending: await pending.list() })
        return
      }

      if (path === `${PREFIX}/pending/remove`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        if (pending !== undefined && typeof record.sessionId === 'string' && record.sessionId !== '') {
          await pending.remove(record.sessionId)
        }
        sendJson(response, 200, { ok: true, pending: pending === undefined ? {} : await pending.list() })
        return
      }

      if (path === `${PREFIX}/purge`) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const result = typeof options.purge === 'function' ? await options.purge() : { purged: 0 }
        sendJson(response, 200, { ok: true, purged: result.purged })
        return
      }

      if (path === `${PREFIX}/state`) {
        if (request.method !== 'PUT' && request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 PUT')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const state = await writeState(config.statePath, body)
        sendJson(response, 200, { ok: true, state })
        return
      }

      fail(response, 404, 'not-found', `没有这个接口：${path}`)
    } catch (error) {
      fail(response, 500, 'internal', String(error && error.message ? error.message : error))
    }
  }
}
