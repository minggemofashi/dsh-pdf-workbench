/**
 * Translation: the one-time cache migration, starting and tracking a chapter
 * job, the per-page translate / overlay / rebuild routes, the translated PDF
 * info and the shared prefix a flow-mode session carries.
 *
 * Two contiguous runs of the old `if (path === …)` chain belonged to this
 * domain; both were moved in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/translation
 */
import { copyFile, mkdir, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import { clearSharedPrefixCache } from '../chapter-sessions.js'
import { PLUGIN_VERSION } from '../config.js'
import { ensureDerived, resolveDerived, resolveDerivedFor } from '../derived.js'
import { fail, readJson, sendJson } from '../http.js'
import { clearNotices } from '../notices.js'
import { ocrTranslationBlocks } from '../ocr-translation-source.js'
import { loadOcrDurable, ocrAllowFor, readOcrAllow } from '../ocr.js'
import { renderMarkdown } from '../render.js'
import { translatePage } from '../translate.js'
import { fontClassOf, startChapterJob } from '../translate-job.js'
import { chapterCacheDir, legacyTranslationRoot, translationRoot } from '../translation-cache.js'
import { PREFIX } from '../contracts.js'
import { imageBytesOf } from './covers.js'
import { ocrQualityUsable } from './chapter.js'
import { bodyRecord } from './shared.js'

/**
 * Everything the rebuild buttons can read back without a model call. Layout
 * records are tiny but keep the reader's overlay a text layer instead of a
 * bitmap, so a cleanup must leave them in place too.
 */
const KEPT_PAGE_CACHE = /^(?:page-\d+\.(?:md|blocks\.json|layout\.json)|translation-target\.json)$/

/**
 * Bump when the translated-PDF renderer changes the shape of its output.
 * `.render-version` records it, so a cache from an older renderer is re-rendered
 * once (from the paid page cache, no model call) instead of being kept stale.
 * r2: the rebuild honours the chapter's body font size and the converter fix
 * for empty-base scripts; r1 markers only named the plugin version and engine.
 * r3: the reading PDF keeps the overlay's heading hierarchy (bold headings),
 * derived from the cached block rows by tools/translation_headings.py.
 * r4: those headings use absolute sizes (1.40/1.20/1.08 x body) and distinct
 * Typst levels instead of 16pt level-1 styling for both `#` and `##`.
 */
const TRANSLATED_RENDER_REVISION = 'r4'

/**
 * OCR pages a chapter's translation may use: only when the sidecar passed the
 * notes' quality gate (`ocrQualityUsable`), or the reader explicitly allowed
 * it. Flagged/truncated pages stay out even inside an allowed chapter.
 * @returns {Promise<Map<number, object>>} page number → trusted OCR page.
 */
async function trustedOcrTranslationPages(libraryDir, book, code, pdf, source = '', vault = null) {
  const ocr = (await loadOcrDurable(vault, libraryDir, book, code, source, pdf)).existing
  if (ocr === null) return new Map()
  const sidecar = ocr.sidecar
  const quality = sidecar !== null && typeof sidecar === 'object' ? sidecar.quality : null
  let usable = ocrQualityUsable(quality)
  if (!usable) {
    const allow = await readOcrAllow(libraryDir, book, code)
    usable = allow !== null && ocrAllowFor(allow, sidecar)
  }
  if (!usable) return new Map()
  const review = new Set(Array.isArray(quality?.needsReview) ? quality.needsReview.map(Number) : [])
  /** @type {Map<number, object>} */
  const pages = new Map()
  for (const page of Array.isArray(sidecar.pages) ? sidecar.pages : []) {
    const n = Number(page?.n)
    const text = typeof page?.text === 'string' ? page.text.trim() : ''
    if (!Number.isFinite(n) || n < 1 || text === '') continue
    if (page.finish !== 'stop' || review.has(n)) continue
    pages.set(n, page)
  }
  return pages
}

/**
 * The per-page plain OCR text a chapter's translation may quote as a reference.
 * Kept for callers that only need the legacy reference string.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {{ size: number, mtimeMs: number }} pdf - the current PDF identity.
 * @returns {Promise<Map<number, string>>} page number → OCR Markdown (1-based).
 */
export async function ocrTranslationReference(libraryDir, book, code, pdf, source = '', vault = null) {
  const trusted = await trustedOcrTranslationPages(libraryDir, book, code, pdf, source, vault)
  /** @type {Map<number, string>} */
  const pages = new Map()
  for (const [n, page] of trusted) {
    const text = typeof page?.text === 'string' ? page.text.trim() : ''
    if (text !== '') pages.set(n, text)
  }
  return pages
}

/**
 * The quality-gated pages that can become OCR-primary translation blocks.
 * Pages without usable rich blocks are omitted so the caller keeps the
 * existing PDF-block + OCR-reference fallback untouched.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {{ size: number, mtimeMs: number }} pdf - current PDF identity.
 * @param {string} [source] - chapter PDF path for durable embedded OCR.
 * @param {object | null} [vault] - OCR package bridge.
 * @param {string[] | null} [fingerprints] - rendered page fingerprints by page.
 * @returns {Promise<Map<number, { reference: string, blocks: object[] }>>} page → OCR source.
 */
export async function ocrTranslationPages(libraryDir, book, code, pdf, source = '', vault = null, fingerprints = null) {
  const trusted = await trustedOcrTranslationPages(libraryDir, book, code, pdf, source, vault)
  /** @type {Map<number, { reference: string, blocks: object[] }>} */
  const pages = new Map()
  for (const [n, page] of trusted) {
    const fingerprint = Array.isArray(fingerprints) ? fingerprints[n - 1] : ''
    const blocks = ocrTranslationBlocks(page, n, typeof fingerprint === 'string' ? fingerprint : '')
    if (blocks.length === 0) continue
    pages.set(n, { reference: String(page?.text ?? '').trim(), blocks })
  }
  return pages
}

/**
 * Sweep one translation cache root (`<root>/<book>/<chapter>/…`) and delete
 * everything except the per-page translation files. Empty book/chapter folders
 * are removed; a `.migrated-from-global` marker survives because it sits next
 * to the chapters and is not a cache file.
 *
 * @param {string} root - a library's `.pdfdesk/translation` or the legacy root.
 * @returns {Promise<number>} how many entries were deleted.
 */
async function pruneTranslationRoot(root) {
  let removed = 0
  const discard = async target => {
    if (await rm(target, { recursive: true, force: true }).then(() => true, () => false)) removed += 1
  }
  for (const book of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    const bookPath = join(root, book.name)
    if (!book.isDirectory()) {
      await discard(bookPath)
      continue
    }
    for (const chapter of await readdir(bookPath, { withFileTypes: true }).catch(() => [])) {
      const chapterPath = join(bookPath, chapter.name)
      if (!chapter.isDirectory()) {
        // The migration marker is bookkeeping, not a cache: keep it so a later
        // start does not try to migrate this book a second time.
        if (chapter.name !== '.migrated-from-global') await discard(chapterPath)
        continue
      }
      for (const file of await readdir(chapterPath, { withFileTypes: true }).catch(() => [])) {
        if (file.isFile() && KEPT_PAGE_CACHE.test(file.name)) continue
        await discard(join(chapterPath, file.name))
      }
      if ((await readdir(chapterPath).catch(() => [])).length === 0) await discard(chapterPath)
    }
    if ((await readdir(bookPath).catch(() => [])).length === 0) await discard(bookPath)
  }
  return removed
}

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createTranslationRoutes(context) {
  const {
    config,
    options,
    libraries,
    activeLibrary,
    chapterPdf,
    aiFor,
    answerAiFailure,
    runTool,
    toolOutput,
    engineToolEnv,
  } = context

  /**
   * Guess a translated file's language from its own first page. Old translations
   * have neither a sidecar nor a surviving job record; the page text (CJK vs
   * Latin words) still tells the answer, and the guess is cached below.
   * @param {string} out - the translated PDF path.
   * @returns {Promise<string>} `zh`, `en`, or an empty string when unclear.
   */
  const detectTargetOf = async out => {
    try {
      const text = await toolOutput(join(config.toolsDir, 'pdf_blocks.py'), [out, '1'])
      const cjk = (String(text).match(/[\u4e00-\u9fff]/g) ?? []).length
      const latin = (String(text).match(/[A-Za-z]{3,}/g) ?? []).length
      if (cjk >= 20 && cjk > latin * 2) return 'zh'
      if (latin >= 20 && latin > cjk * 2) return 'en'
    } catch {
      // an unreadable first page leaves the language unknown
    }
    return ''
  }

  /**
   * Which language a chapter's finished translation is in. The sidecar written
   * at job completion wins; older translations fall back to their newest done
   * job record, then to the translated page's own text.
   * @param {object} library - the active library.
   * @param {string} book - book id.
   * @param {string} code - chapter code.
   * @param {string} out - the translated PDF path.
   * @returns {Promise<string>} `zh`, `en`, or an empty string when unknown.
   */
  const translationTargetOf = async (library, book, code, out) => {
    if (book === '' || code === '') return ''
    try {
      const meta = JSON.parse(await readFile(join(chapterCacheDir(library, book, code), 'translation-target.json'), 'utf8'))
      if (meta !== null && typeof meta === 'object' && (meta.target === 'zh' || meta.target === 'en')) return meta.target
    } catch {
      // no sidecar (translated before this release, or the cache was pruned)
    }
    let best = null
    for (const entry of await readdir(join(config.dataDir, 'translate-jobs'), { withFileTypes: true }).catch(() => [])) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      try {
        const state = JSON.parse(await readFile(join(config.dataDir, 'translate-jobs', entry.name), 'utf8'))
        if (state === null || typeof state !== 'object' || state.status !== 'done') continue
        if (state.book !== book || state.code !== code) continue
        if (state.target !== 'zh' && state.target !== 'en') continue
        const at = Number(state.startedAt) || 0
        if (best === null || at > best.at) best = { target: state.target, at }
      } catch {
        // a half-written or foreign job file: skip it
      }
    }
    if (best !== null) return best.target
    const detected = await detectTargetOf(out)
    if (detected !== '') {
      try {
        const dir = chapterCacheDir(library, book, code)
        await mkdir(dir, { recursive: true })
        await writeFile(join(dir, 'translation-target.json'),
          JSON.stringify({ format: 1, target: detected, detectedAt: Date.now() }), 'utf8')
      } catch {
        // the hint is an optimisation, not a requirement
      }
    }
    return detected
  }

  return [
    {
      path: `${PREFIX}/clear-translation-cache`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          let removed = 0
          let skipped = 0
          // Every registered library owns its own cache now; the legacy global
          // folder is still swept so a pre-migration leftover cannot linger.
          // The per-page text is NOT unimportant: 「按段落重建」and「重建叠加层」
          // read it back without paying for translation again, so the cleanup
          // keeps page-NNN.md/.blocks.json/.layout.json and drops only job
          // records, render scratch files and other rebuildable leftovers.
          const cacheRoots = []
          const listed = libraries === undefined ? { items: [] } : await libraries.list()
          for (const item of Array.isArray(listed.items) ? listed.items : []) {
            if (item !== null && typeof item === 'object' && typeof item.libraryDir === 'string' && item.libraryDir !== '') {
              cacheRoots.push(translationRoot(item))
            }
          }
          cacheRoots.push(legacyTranslationRoot(config.dataDir))
          for (const root of cacheRoots) removed += await pruneTranslationRoot(root)
          const jobRoot = join(config.dataDir, 'translate-jobs')
          for (const entry of await readdir(jobRoot, { withFileTypes: true }).catch(() => [])) {
            const target = join(jobRoot, entry.name)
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
          // The reader's failure log is evidence for a bug report, not data the
          // reader needs: it sits under the same button as the caches, and the
          // settings page says so before the user confirms.
          const notices = await clearNotices(config.dataDir).catch(() => 0)
          sendJson(response, 200, { ok: true, removed, skipped, thumbs, notices })
        } catch (error) {
          fail(response, 500, 'clear-cache-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/translate-chapter`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request))
          const target = body.target === 'zh' ? 'zh' : 'en'
          // `resume` fills pages that never came back, reusing the cached
          // per-page markdown instead of paying to translate them again.
          const resume = body.resume === true
          const book = typeof body.book === 'string' ? body.book : ''
          const code = typeof body.code === 'string' ? body.code : ''
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const outPath = await ensureDerived(dirname(source), basename(source, '.pdf'), 'translated')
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
          // Page-content fingerprints let the same page in the original book
          // and a split copy reuse its translated text. Missing fingerprints
          // only lose the shortcut: translation continues with the chapter cache.
          const vault = options?.ocrVault ?? null
          let pageFingerprints = null
          if (vault !== null && typeof vault.fingerprints === 'function') {
            try {
              pageFingerprints = await vault.fingerprints(source)
            } catch {
              pageFingerprints = null
            }
          }
          // OCR text/blocks for translation: read only when the chapter has a
          // trusted (gate-passed or allowed) sidecar for this exact PDF.
          // Rich blocks become the primary source while the page image stays
          // attached for verification; anything else keeps the old prompt.
          let ocrPages = null
          let ocrStructuredPages = null
          try {
            const info = await stat(source)
            const pdf = { size: info.size, mtimeMs: Math.round(info.mtimeMs) }
            ocrPages = await ocrTranslationReference(library.libraryDir, book, code, pdf, source, vault)
            ocrStructuredPages = await ocrTranslationPages(library.libraryDir, book, code, pdf, source, vault, pageFingerprints)
          } catch {
            ocrPages = null
            ocrStructuredPages = null
          }
          const jobId = await startChapterJob({
            jobDir: join(config.dataDir, 'translate-jobs'),
            cacheDir: chapterCacheDir(library, book, code),
            sharedCacheRoot: join(translationRoot(library), '.pages'),
            pageFingerprints,
            toolsDir: config.toolsDir,
            overlayPath: resolveDerivedFor(source, 'overlay'),
            rasterScript: join(config.toolsDir, 'pdf_raster.py'),
            md2texScript: options.md2texScript,
            overlayScript: options.overlayScript,
            typstEnv: options.typstEnv,
            ai,
            ocrPages,
            ocrStructuredPages,
            source,
            outPath,
            target,
            book,
            code,
            resume,
          })
          sendJson(response, 200, { ok: true, jobId })
        } catch (error) {
          fail(response, 502, 'translate-start-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/translate-status`,
      async handler(request, response, url) {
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
      },
    },
    {
      path: `${PREFIX}/translate-cancel`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request))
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
      },
    },
    {
      path: `${PREFIX}/shared-prefix`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request))
          if (body.action !== 'clear') {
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
      },
    },
    {
      path: `${PREFIX}/rebuild-overlay`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request))
          const book = typeof body.book === 'string' ? body.book : ''
          const code = typeof body.code === 'string' ? body.code : ''
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const cacheDir = chapterCacheDir(library, book, code)
          const outPath = await ensureDerived(dirname(source), basename(source, '.pdf'), 'overlay')
          await runTool(join(config.toolsDir, 'rebuild_overlay.py'), [source, cacheDir, outPath, config.toolsDir],
            engineToolEnv(options))
          sendJson(response, 200, { ok: true, pdf: basename(outPath) })
        } catch (error) {
          fail(response, 500, 'rebuild-overlay-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/realign-overlay`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request))
          const book = typeof body.book === 'string' ? body.book : ''
          const code = typeof body.code === 'string' ? body.code : ''
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const cacheDir = chapterCacheDir(library, book, code)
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
          const outPath = await ensureDerived(dirname(source), basename(source, '.pdf'), 'overlay')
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
      },
    },
    {
      path: `${PREFIX}/rebuild-translated`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request))
          const book = typeof body.book === 'string' ? body.book : ''
          const code = typeof body.code === 'string' ? body.code : ''
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const cacheDir = chapterCacheDir(library, book, code)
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
          const outPath = await ensureDerived(dirname(source), basename(source, '.pdf'), 'translated')
          // Re-render only when the renderer (or its engine) changed: the marker
          // keeps re-opening bilingual mode from spending seconds in a compiler.
          const renderTag = `${PLUGIN_VERSION}-${typeof options.overlayName === 'string' && options.overlayName.includes('typst') ? 'typst' : 'latex'}-${TRANSLATED_RENDER_REVISION}`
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
          // The cached page markdown is plain joined block text. Add the same
          // `#` heading marks the box-view overlay derives from each block's
          // printed size, so bilingual / cover show the book's structure too.
          // A page without cached block rows keeps its plain text.
          let draftText = chunks.join('\n\n\\newpage\n\n')
          try {
            const marked = await toolOutput(join(config.toolsDir, 'translation_headings.py'), [cacheDir])
            if (typeof marked === 'string' && marked.trim() !== '') draftText = marked
          } catch {
            draftText = chunks.join('\n\n\\newpage\n\n')
          }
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
          // The reading PDF must keep the chapter's own body size, exactly as
          // the translation job renders it (`translate-job.js`). Without this a
          // rebuild silently fell back to the 11pt default and grew the chapter
          // (Serre c09: 6 pages -> 9/7), so later pages could not be paired
          // with the source.
          let fontClass = ''
          try {
            const fontPt = Number(JSON.parse(await toolOutput(join(config.toolsDir, 'pdf_fontsize.py'), [source]))) || 0
            fontClass = fontClassOf(fontPt)
          } catch {
            fontClass = ''
          }
          const draft = join(cacheDir, `.render-${renderTag}.md`)
          await writeFile(draft, draftText, 'utf8')
          try {
            await renderMarkdown(
              options.md2texScript,
              draft,
              outPath,
              {
                ...engineToolEnv(options),
                // No generated heading: the pages carry the book's own one.
                MATH_DESK_NO_TITLE: '1',
                // Distinct heading levels with compact absolute sizes for the
                // reading PDF (md2typst keeps its legacy heading look otherwise).
                MATH_DESK_TRANSLATED_READING: '1',
                ...(paper === '' ? {} : { MATH_DESK_PAPER: paper }),
                ...(fontClass === '' ? {} : { MATH_DESK_FONTSIZE: fontClass }),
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
      },
    },
    {
      path: `${PREFIX}/translate-page`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request, 16 * 1024 * 1024))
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
          const book = typeof body.book === 'string' ? body.book : ''
          const code = typeof body.code === 'string' ? body.code : ''
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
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
          const out = await ensureDerived(dir, name.slice(0, name.length - 4), 'translated')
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
      },
    },
    {
      path: `${PREFIX}/translate-render`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request, 32 * 1024 * 1024))
          const markdown = typeof body.md === 'string' ? body.md : ''
          if (markdown.trim() === '') {
            fail(response, 400, 'bad-markdown', '译文内容为空')
            return
          }
          const book = typeof body.book === 'string' ? body.book : ''
          const code = typeof body.code === 'string' ? body.code : ''
          const library = await activeLibrary()
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const dir = dirname(source)
          const name = basename(source)
          const mdPath = join(dir, `.translate-${Date.now()}.md`)
          await writeFile(mdPath, markdown, 'utf8')
          const out = await ensureDerived(dir, name.slice(0, name.length - 4), 'translated')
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
      },
    },
    {
      path: `${PREFIX}/translated-info`,
      async handler(request, response, url) {
        try {
          const book = url.searchParams.get('book') ?? ''
          const name = basename(url.searchParams.get('name') ?? '')
          if (!/\.pdf$/i.test(name)) {
            sendJson(response, 200, { ok: true, exists: false })
            return
          }
          const library = await activeLibrary()
          const code = url.searchParams.get('code') ?? ''
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            sendJson(response, 200, { ok: true, exists: false })
            return
          }
          const out = resolveDerived(dirname(source), name.slice(0, name.length - 4), 'translated')
          let exists = false
          try {
            await stat(out)
            exists = true
          } catch {
            exists = false
          }
          const target = exists ? await translationTargetOf(library, book, code, out) : ''
          sendJson(response, 200, { ok: true, exists, pdf: basename(out), target })
        } catch (error) {
          fail(response, 500, 'translated-info-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
