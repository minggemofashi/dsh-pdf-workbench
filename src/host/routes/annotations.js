/**
 * Page images, the reader's own cached page, question crops, handwritten /
 * masked annotations and the annotation import.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/annotations
 */
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { pathSegment, readAnnotations, seedAnnotations, writeAnnotations } from '../stores/annotations.js'
import { resolveChapter } from '../artifacts.js'
import { fail, isSameOrigin, readJson, sendJson } from '../http.js'
import { chapterPdfPath } from '../pdf-source.js'
import { readQuestions } from '../stores/questions.js'
import { setReaderPage } from '../reader-page.js'
import { PREFIX } from '../contracts.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createAnnotationRoutes(context) {
  const {
    config,
    options,
    catalog,
    activeLibrary,
    mutationBody,
    renderQuestionCrop,
    PAGE_IMAGE_WIDTH,
    thumbWidth,
    thumbImageFile,
    thumbSource,
    ensureThumbRange,
  } = context

  return [
    // The reader can hand the model the page it is looking at. A scanned
    // chapter has no text layer, so a picture is the only way the model sees
    // the formulas at all. The file is the reader's own cached page image at
    // preview width — no second cache, no copy.
    {
      path: `${PREFIX}/page-image`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        /** @type {import('./shared.js').RouteBody} */
        let body
        try {
          body = bodyRecord(await readJson(request, 64 * 1024))
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const record = body
        const match = resolveChapter(await catalog(), record.book, String(record.code ?? '').toLowerCase())
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const page = Math.round(Number(record.page))
        if (!Number.isFinite(page) || page < 1) {
          fail(response, 400, 'bad-page', '页码不合法')
          return
        }
        try {
          const source = await thumbSource(match)
          if (source.ok !== true) {
            fail(response, source.status, source.code, source.message)
            return
          }
          const width = thumbWidth(record.width === undefined ? PAGE_IMAGE_WIDTH : record.width)
          const { info, rendered } = await ensureThumbRange(source, width, page, page)
          if (rendered.length === 0) {
            fail(response, 404, 'page-not-found', `这一章只有 ${info.pages} 页`)
            return
          }
          const file = thumbImageFile(source.key, width, page)
          const info2 = await stat(file).catch(() => null)
          if (info2 === null || !info2.isFile() || info2.size === 0) {
            fail(response, 502, 'page-image-failed', '页面渲染失败')
            return
          }
          sendJson(response, 200, { ok: true, path: file, page, width, pages: info.pages })
        } catch (error) {
          fail(response, 502, 'page-image-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // The reader reports where it is on every turn of a page, so the
      // `pdf_page` tool can default to "the page I am looking at" without any
      // session pinning a page. Memory only: a stale page is worse than none.
    {
      path: `${PREFIX}/reader-page`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        /** @type {import('./shared.js').RouteBody} */
        let body
        try {
          body = bodyRecord(await readJson(request, 8 * 1024))
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const record = body
        const book = typeof record.book === 'string' ? record.book : ''
        const code = typeof record.code === 'string' ? record.code : ''
        const page = Number(record.page)
        setReaderPage(book, code, page)
        // Companion plugins mirror the same report as a heartbeat, so a reader
        // who stays on one page keeps counting as reading (the TTL is only a
        // guard for a closed window). A listener never fails the report.
        if (typeof options.onReaderPage === 'function') {
          try {
            options.onReaderPage(book, code, page)
          } catch {
            // ignore a broken listener
          }
        }
        sendJson(response, 200, { ok: true })
        return
      },
    },
    {
      path: `${PREFIX}/question-crop`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        /** @type {import('./shared.js').RouteBody} */
        let body
        try {
          body = bodyRecord(await readJson(request, 2 * 1024 * 1024))
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const record = body
        const match = resolveChapter(await catalog(), record.book, String(record.code ?? '').toLowerCase())
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const library = await activeLibrary()
        const path = url.pathname
        if (path === `${PREFIX}/question-crop`) {
          try {
            sendJson(response, 200, { ok: true, path: await renderQuestionCrop(library, match, record) })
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
              await renderQuestionCrop(library, match, question)
            } catch {
              continue
            }
          }
          items.push({ id: question.id, path: out })
        }
        sendJson(response, 200, { ok: true, items, total: questions.length, truncated: questions.length > 40 })
        return
      },
    },
    {
      path: `${PREFIX}/question-crops`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        /** @type {import('./shared.js').RouteBody} */
        let body
        try {
          body = bodyRecord(await readJson(request, 2 * 1024 * 1024))
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const record = body
        const match = resolveChapter(await catalog(), record.book, String(record.code ?? '').toLowerCase())
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const library = await activeLibrary()
        const path = url.pathname
        if (path === `${PREFIX}/question-crop`) {
          try {
            sendJson(response, 200, { ok: true, path: await renderQuestionCrop(library, match, record) })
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
              await renderQuestionCrop(library, match, question)
            } catch {
              continue
            }
          }
          items.push({ id: question.id, path: out })
        }
        sendJson(response, 200, { ok: true, items, total: questions.length, truncated: questions.length > 40 })
        return
      },
    },
    {
      path: `${PREFIX}/annotations`,
      async handler(request, response, url) {
        try {
          const library = await activeLibrary()
          if (request.method === 'POST') {
            const body = bodyRecord(await readJson(request))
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
      },
    },
    {
      path: `${PREFIX}/annotations-bulk`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request))
          const book = pathSegment(body.book)
          const code = pathSegment(String(body.code ?? '').toLowerCase())
          if (book === '' || code === '') {
            fail(response, 400, 'bad-annotations-request', '书或章不合法')
            return
          }
          const library = await activeLibrary()
          const pages = Array.isArray(body.pages) ? body.pages : []
          const result = await seedAnnotations(library.libraryDir, book, code, pages)
          sendJson(response, 200, { ok: true, added: result.added })
        } catch (error) {
          fail(response, 500, 'annotations-bulk-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/import-annots`,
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
          const file = join(library.artifactDir, book, code, `${code}_export.annots.json`)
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
      },
    },
  ]
}
