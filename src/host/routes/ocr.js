/**
 * Chapter OCR: start / poll / cancel one chapter's recognition, plus the
 * whole-book plan/start/status/cancel actions that coordinate many chapters
 * through the same service (`book-ocr.js`).
 *
 * The browser asks once before spending money, then polls this route while the
 * chapter prefix is being built in parallel; the recognition itself is owned by
 * the Host so closing the reader does not cancel it. Nothing here writes to the
 * PDF — the result is the `ocr.json`/`ocr.md` sidecar `pdf_text` already reads.
 *
 * @module dsh-pdf-workbench/routes/ocr
 */
import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import { resolveChapter } from '../artifacts.js'
import { createBookOcrService } from '../book-ocr.js'
import { prepareChapterText } from '../chapter-text.js'
import { PREFIX } from '../contracts.js'
import { loadOcr, loadOcrDurable, missingOcrPages, OCR_CNY_PER_PAGE, OCR_MAX_PAGES, OCR_MAX_WHOLE_PAGES, writeOcrAllow } from '../ocr.js'
import { chapterPdfPath } from '../pdf-source.js'
import { ocrQualityUsable } from './chapter.js'
import { bodyRecord } from './shared.js'

/**
 * Actions the one route accepts. `book-*` are the whole-book coordinator;
 * `accept` records the reader's explicit
 * decision to use the chapter's OCR although the quality gate did not pass it
 * (the note page's override button, 2026-12-15); it spends nothing and needs
 * no OCR service.
 */
const ACTIONS = new Set([
  'start', 'status', 'cancel', 'info', 'accept', 'page-text',
  'book-plan', 'book-start', 'book-status', 'book-cancel',
])

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createOcrRoutes(context) {
  const { config, options, catalog, activeLibrary, fail, mutationBody, sendJson, toolOutput, pending } = context
  const service = options !== null && options !== undefined && options.ocr !== null && typeof options.ocr === 'object'
    ? options.ocr
    : null
  const vault = options !== null && options !== undefined && options.ocrVault !== null && typeof options.ocrVault === 'object'
    ? options.ocrVault
    : null
  // Whole-book OCR is a thin coordinator over this same OCR service. The Host
  // wires one instance at start-up so automatic recovery and the browser routes
  // share the same in-memory run map; a test (or an older caller) that injects
  // no coordinator still gets one scoped to this route factory.
  const bookOcr = options !== null && options !== undefined
    && options.bookOcr !== null && typeof options.bookOcr === 'object'
    ? options.bookOcr
    : createBookOcrService({
      ocr: service,
      ocrVault: vault,
      ocrConfigured: options !== null && options !== undefined ? options.ocrConfigured : undefined,
      config,
      toolOutput,
      libraries: options !== null && options !== undefined && options.libraries !== null
        && typeof options.libraries === 'object'
        ? options.libraries
        : {
          active: activeLibrary,
          list: async () => {
            const active = await activeLibrary()
            return { items: active === null ? [] : [active], activeId: active === null ? null : active.id }
          },
        },
      sessionServices: options !== null && options !== undefined ? options.sessionServices : undefined,
      pending,
      runsDir: options !== null && options !== undefined && typeof options.bookOcrRunsDir === 'string'
        ? options.bookOcrRunsDir
        : undefined,
    })
  /**
   * Page counts for whole-book entries, keyed by the PDF identity. A progress
   * poll runs several times a second; without this it would spawn PyMuPDF every
   * time just to answer "how many pages".
   * @type {Map<string, number>}
   */
  const pageCounts = new Map()
  /**
   * `ok` (native text layer) / `low` (scan or broken layer) per chapter and PDF
   * identity. The client needs this to decide whether OCR is mandatory, and a
   * progress poll must not re-run the extractor to answer it.
   * @type {Map<string, 'ok' | 'low'>}
   */
  const nativeVerdicts = new Map()

  /**
   * A chapter's page count: the catalog range when the splitter wrote one, else
   * the file itself. A whole-book entry has no range, and guessing from the file
   * name is exactly what the 260-page guard must not do.
   * @param {{ book: object, chapter: object }} match - the catalog match.
   * @param {string} source - absolute PDF path.
   * @param {{ size: number, mtimeMs: number } | null} [info] - the file's stat.
   * @returns {Promise<number>} the page count (0 when unknown).
   */
  async function pageCountOf(match, source, info) {
    const from = Number(match.chapter.from)
    const to = Number(match.chapter.to)
    if (Number.isFinite(from) && Number.isFinite(to) && to >= from && from > 0) return to - from + 1
    // The normal catalog carries the splitter's display range ("9-40") rather
    // than from/to; read it before asking PyMuPDF for the page count.
    const rangeText = typeof match.chapter.pages === 'string' ? match.chapter.pages.trim() : ''
    const range = /^(\d+)\s*[-–—]\s*(\d+)$/u.exec(rangeText)
    if (range !== null) {
      const first = Number(range[1])
      const last = Number(range[2])
      if (first > 0 && last >= first) return last - first + 1
    }
    const single = /^(\d+)$/u.exec(rangeText)
    if (single !== null && Number(single[1]) > 0) return 1
    const key = info === null || info === undefined
      ? source
      : `${source}\u0000${info.size}\u0000${Math.round(info.mtimeMs)}`
    if (pageCounts.has(key)) return pageCounts.get(key) ?? 0
    let count = 0
    try {
      const sizes = JSON.parse(await toolOutput(join(config.toolsDir, 'pdf_pagesizes.py'), [source]))
      count = Array.isArray(sizes) ? sizes.length : 0
    } catch {
      count = 0
    }
    if (count > 0) {
      if (pageCounts.size > 100) pageCounts.clear()
      pageCounts.set(key, count)
    }
    return count
  }

  /**
   * Whether this chapter has a trustworthy native text layer.
   *
   * The same extractor the base session uses decides it (`textQualityOf`), and
   * its `text.md` is cached beside the library, so a second call is two file
   * reads. The verdict is memoized per PDF identity: a re-import changes it.
   * @param {{ book: object, chapter: object }} match - the catalog match.
   * @param {object} library - the active library.
   * @param {string} source - absolute PDF path.
   * @param {{ size: number, mtimeMs: number }} identity - the PDF identity.
   * @returns {Promise<'ok' | 'low' | 'unknown'>} the verdict.
   */
  async function nativeOf(match, library, source, identity) {
    const key = `${match.book.id}\u0000${match.chapter.code}\u0000${identity.size}\u0000${identity.mtimeMs}`
    if (nativeVerdicts.has(key)) return nativeVerdicts.get(key) ?? 'unknown'
    // Two independent probes, OR-ed: a chapter is a scan when its text layer is
    // unusable *or* when most pages are one full-page image (a scanned book with
    // a decent OCR layer is still a scan).
    let quality = 'unknown'
    let imageRatio = 0
    try {
      const prepared = await prepareChapterText({
        script: join(config.toolsDir, 'pdf_text.py'),
        source,
        libraryDir: library.libraryDir,
        book: match.book.id,
        code: match.chapter.code,
        pdf: { size: identity.size, mtimeMs: identity.mtimeMs },
        run: (script, args) => toolOutput(script, args),
        allowEmpty: true,
      })
      quality = prepared.quality === 'low' ? 'low' : 'ok'
    } catch {
      quality = 'unknown'
    }
    try {
      const scan = JSON.parse(await toolOutput(join(config.toolsDir, 'pdf_scan.py'), [source]))
      imageRatio = Number(scan !== null && typeof scan === 'object' ? scan.imageRatio : 0) || 0
    } catch {
      imageRatio = 0
    }
    const verdict = quality === 'low' || imageRatio >= 0.5
      ? 'low'
      : quality === 'ok'
        ? 'ok'
        : 'unknown'
    if (verdict !== 'unknown') {
      if (nativeVerdicts.size > 100) nativeVerdicts.clear()
      nativeVerdicts.set(key, verdict)
    }
    return verdict
  }

  /**
   * The chapter a request names, resolved against the live catalog.
   * @param {object} library - the active library.
   * @param {unknown} book - the body's book id.
   * @param {unknown} code - the body's chapter code.
   * @returns {Promise<object | null>} `{ match, source, info, pages }`, or null after answering.
   */
  async function resolveTarget(response, library, book, code) {
    const match = resolveChapter(await catalog(), typeof book === 'string' ? book : '', typeof code === 'string' ? code.toLowerCase() : '')
    if (match.ok !== true) {
      fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
      return null
    }
    const source = chapterPdfPath(library, match.book, match.chapter)
    if (source.ok !== true) {
      fail(response, 400, source.reason, '这个文件不能作为 PDF 打开')
      return null
    }
    const info = await stat(source.path).catch(() => null)
    if (info === null || !info.isFile()) {
      fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
      return null
    }
    const pages = await pageCountOf(match, source.path, info)
    return { match, source: source.path, info, pages, whole: match.chapter.whole === true }
  }

  /**
   * What one chapter's OCR costs at the published rate.
   * @param {number} pages - page count.
   * @returns {number} CNY.
   */
  const estimate = pages => Number((Math.max(0, pages) * OCR_CNY_PER_PAGE).toFixed(4))

  return [
    {
      path: `${PREFIX}/chapter-ocr`,
      async handler(request, response) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        // `mutationBody` is the same-origin fence every other mutation uses; an
        // OCR call spends money, so a cross-site POST is refused before parsing.
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        const action = typeof record.action === 'string' ? record.action : 'status'
        if (!ACTIONS.has(action)) {
          fail(response, 400, 'bad-action', `OCR 不认识这个动作：${action}`)
          return
        }
        // Settings asks this without any chapter: which credential bills the
        // recognition, and what the published price and caps are. It is the one
        // action that needs neither a library nor a chapter.
        if (action === 'info') {
          let configured = null
          if (typeof options.ocrConfigured === 'function') {
            configured = await options.ocrConfigured().catch(() => null)
          }
          sendJson(response, 200, {
            ok: true,
            configured: configured === 'api-key' || configured === 'account' ? configured : null,
            priceCnyPerPage: OCR_CNY_PER_PAGE,
            maxWholePages: OCR_MAX_WHOLE_PAGES,
            maxChapterPages: OCR_MAX_PAGES,
          })
          return
        }
        if (action === 'book-plan' || action === 'book-start' || action === 'book-status' || action === 'book-cancel') {
          try {
            const library = await activeLibrary()
            if (library === null || library === undefined) {
              fail(response, 400, 'no-library', '还没有选中的书库')
              return
            }
            let result
            if (action === 'book-plan') {
              result = await bookOcr.plan(library, record.book, typeof record.code === 'string' ? { code: record.code } : {})
            } else if (action === 'book-start') {
              result = await bookOcr.start(library, record.book, {
                confirm: record.confirm === true,
                chapters: Array.isArray(record.chapters) ? record.chapters : undefined,
                prefix: record.prefix === true,
              })
            } else if (action === 'book-status') {
              result = await bookOcr.status(library, record.book)
            } else {
              result = await bookOcr.cancel(library, record.book)
            }
            if (result === null || typeof result !== 'object' || result.ok !== true) {
              fail(
                response,
                Number.isInteger(result?.status) ? result.status : 400,
                typeof result?.code === 'string' && result.code !== '' ? result.code : 'book-ocr-failed',
                typeof result?.message === 'string' && result.message !== '' ? result.message : '全书 OCR 请求失败',
              )
              return
            }
            sendJson(response, 200, result)
          } catch (error) {
            fail(response, 500, 'book-ocr-failed', String(error && error.message ? error.message : error))
          }
          return
        }
        if (action === 'accept') {
          const library = await activeLibrary()
          const target = await resolveTarget(response, library, record.book, record.code)
          if (target === null) return
          const identity = {
            size: target.info.size,
            mtimeMs: Math.round(target.info.mtimeMs),
            pages: target.pages,
          }
          const existing = (await loadOcrDurable(vault, library.libraryDir, target.match.book.id, target.match.chapter.code, target.source, identity)).existing
          if (existing === null) {
            fail(response, 409, 'no-sidecar', '这一章还没有 OCR 结果，不能放行')
            return
          }
          await writeOcrAllow(library.libraryDir, target.match.book.id, target.match.chapter.code, existing.sidecar)
          sendJson(response, 200, { ok: true, accepted: true })
          return
        }
        if (action === 'page-text') {
          // A scanned page has no PDF text layer, so the reader's 选择文字
          // overlay can fall back to the OCR text already stored for this page.
          // Read-only and cheap: no OCR service or model call is involved.
          const library = await activeLibrary()
          const target = await resolveTarget(response, library, record.book, record.code)
          if (target === null) return
          const identity = {
            size: target.info.size,
            mtimeMs: Math.round(target.info.mtimeMs),
            pages: target.pages,
          }
          const existing = (await loadOcrDurable(vault, library.libraryDir, target.match.book.id, target.match.chapter.code, target.source, identity)).existing
          if (existing === null) {
            fail(response, 404, 'no-sidecar', '这一章还没有 OCR 文本')
            return
          }
          const page = Number(record.page)
          if (!Number.isInteger(page) || page < 1 || page > target.pages) {
            fail(response, 400, 'bad-page', '页码不合法')
            return
          }
          const row = Array.isArray(existing.sidecar.pages)
            ? existing.sidecar.pages.find(item => item !== null && typeof item === 'object' && Number(item.n) === page)
            : null
          const text = row !== null && typeof row.text === 'string' ? row.text : ''
          if (text.trim() === '') {
            fail(response, 404, 'no-page-text', '这一页还没有 OCR 文本')
            return
          }
          sendJson(response, 200, { ok: true, page, text })
          return
        }
        if (service === null) {
          fail(response, 503, 'unavailable', 'OCR 服务不可用')
          return
        }
        const library = await activeLibrary()
        const book = record.book
        const code = record.code
        const target = await resolveTarget(response, library, book, code)
        if (target === null) return
        const identity = {
          size: target.info.size,
          mtimeMs: Math.round(target.info.mtimeMs),
          pages: target.pages,
        }
        // A whole book has its own, lower ceiling: the browser shows the refusal
        // instead of offering a button the Host would reject.
        const maxPages = target.whole ? OCR_MAX_WHOLE_PAGES : OCR_MAX_PAGES
        const limits = { pages: identity.pages, maxPages, tooMany: identity.pages > maxPages }
        try {
          if (action === 'cancel') {
            sendJson(response, 200, { ok: true, ...service.cancel(target.match.book.id, target.match.chapter.code), ...limits })
            return
          }
          if (action === 'status') {
            const job = service.status(target.match.book.id, target.match.chapter.code)
            // The sidecar is the durable truth when it is a *usable* recognition:
            // a chapter recognised earlier must answer "done" even when the
            // in-memory job is left in `error` or `cancelled` from an older
            // attempt (and even after a Host restart). Only a job that is
            // actually running outranks it.
            //
            // 2026-12-14: an unusable sidecar (coverage below the gate, or a page
            // flagged for review) is exactly what an `onlyPages` patch is sent to
            // fix. That patch's error / cancel must reach the browser instead of
            // being answered as "done" just because the old sidecar is still
            // there — otherwise a failed retry looked like a silent refresh. A
            // job in `done` (or no job at all) keeps the old answer: the sidecar
            // is then what the job produced.
            let partialExisting = false
            if (job.state !== 'running') {
              const failed = job.state === 'error' || job.state === 'cancelled'
              if (job.state === 'error' && job.embedError) {
                const cached = await loadOcr(library.libraryDir, target.match.book.id, target.match.chapter.code, identity)
                if (cached !== null) {
                  sendJson(response, 200, {
                    ok: true, ...job, ...limits, estimateCny: estimate(identity.pages),
                  })
                  return
                }
              }
              const existing = (await loadOcrDurable(vault, library.libraryDir, target.match.book.id, target.match.chapter.code, target.source, identity)).existing
              // A partial sidecar (some pages still waiting for OCR) is not a
              // finished result, even after a Host restart: report it as not
              // running so the browser starts and the service resumes the gaps.
              const complete = existing !== null && missingOcrPages(existing.sidecar, identity.pages).length === 0
              if (existing !== null && !complete) partialExisting = true
              if (complete && (!failed || ocrQualityUsable(existing.sidecar.quality))) {
                sendJson(response, 200, {
                  ok: true,
                  state: 'done',
                  cached: true,
                  done: existing.sidecar.pages.length,
                  total: existing.sidecar.pages.length,
                  elapsedMs: existing.sidecar.job?.elapsedMs ?? 0,
                  cny: existing.sidecar.cost?.cny ?? 0,
                  error: '',
                  ...limits,
                  estimateCny: estimate(identity.pages),
                })
                return
              }
            }
            // A finished or absent job also tells the browser whether this
            // chapter is a scan at all: OCR is automatic for scans and skipped
            // for a native text layer, so the decision belongs here, not in the
            // browser. The verdict is memoized per PDF identity.
            // A partial OCR result still describes a chapter that needs OCR;
            // its hidden text layer must not turn the resumed scan into
            // "native, skip OCR" before the missing pages are filled.
            const native = job.state === 'running'
              ? 'unknown'
              : partialExisting
                ? 'low'
                : await nativeOf(target.match, library, target.source, identity)
            sendJson(response, 200, {
              ok: true,
              ...job,
              ...limits,
              native,
              estimateCny: estimate(identity.pages),
            })
            return
          }
          // 2026-12-13: `onlyPages` re-recognises just the pages an earlier run
          // reported as truncated (the note page offers it when its explanation
          // names them). Absent means the whole chapter, exactly as before; the
          // service validates the numbers, because it is what spends money.
          const onlyPages = record.onlyPages
          const job = await service.start({
            libraryDir: library.libraryDir,
            book: target.match.book.id,
            code: target.match.chapter.code,
            source: target.source,
            pdf: identity,
            pages: identity.pages,
            whole: target.whole,
            force: record.force === true,
            onlyPages,
          })
          const planned = Array.isArray(onlyPages) ? onlyPages.length : identity.pages
          sendJson(response, 200, { ok: true, ...job, ...limits, estimateCny: estimate(planned) })
        } catch (error) {
          const code = error !== null && typeof error === 'object' ? error.code : ''
          const status = code === 'too-many-pages' ? 422 : code === 'bad-pages' ? 400 : code === 'no-sidecar' ? 409 : 502
          fail(response, status, error && error.code ? error.code : 'ocr-failed', String(error && error.message ? error.message : error))
        }
      },
    },
  ]
}
