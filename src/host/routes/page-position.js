/**
 * Shared reading position for copies of the same book: the latest canonical
 * page read in the original or any split chapter, resolved to this chapter's
 * local page number. Storage is the same per-book folder as shared bookmarks;
 * no vault fingerprints means the feature stays inert and the reader keeps its
 * existing local per-chapter position.
 *
 * @module dsh-pdf-workbench/routes/page-position
 */
import { resolveChapter } from '../artifacts.js'
import { PREFIX } from '../contracts.js'
import { fail, sendJson } from '../http.js'
import {
  chapterPageKeys, readSharedReadingPosition, writeSharedReadingPosition,
} from '../page-bookmarks.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - route context built by routes.js.
 * @returns {{ path: string, handler: Function }[]} page-position route.
 */
export function createPagePositionRoutes(context) {
  const { activeLibrary, chapterFromQuery, catalog, mutationBody, chapterPdf, options } = context
  const vault = options !== null && options !== undefined && options.ocrVault !== null && typeof options.ocrVault === 'object'
    ? options.ocrVault
    : null

  return [
    {
      path: `${PREFIX}/page-position`,
      async handler(request, response, url) {
        const library = await activeLibrary()
        if (request.method === 'GET') {
          const match = await chapterFromQuery(url)
          if (match.ok !== true) {
            fail(response, match.status, match.code, match.message)
            return
          }
          const source = await chapterPdf(library, match.book.id, match.chapter.code).catch(() => null)
          const keys = await chapterPageKeys(library.libraryDir, match.book.id, match.chapter.code, source, vault)
          if (keys === null) {
            sendJson(response, 200, { ok: true, page: null, updatedAt: 0, shared: false })
            return
          }
          const record = await readSharedReadingPosition(library.libraryDir, match.book.id)
          if (record === null) {
            sendJson(response, 200, { ok: true, page: null, updatedAt: 0, shared: true })
            return
          }
          const index = keys.indexOf(record.pageKey)
          sendJson(response, 200, {
            ok: true, page: index >= 0 ? index + 1 : null, updatedAt: record.updatedAt, shared: true,
          })
          return
        }
        if (request.method !== 'PUT') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET 或 PUT')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        const match = resolveChapter(
          await catalog(),
          typeof record.book === 'string' ? record.book : '',
          typeof record.code === 'string' ? record.code.toLowerCase() : '',
        )
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        try {
          const source = await chapterPdf(library, match.book.id, match.chapter.code).catch(() => null)
          const keys = await chapterPageKeys(library.libraryDir, match.book.id, match.chapter.code, source, vault)
          if (keys === null) {
            sendJson(response, 200, { ok: true, stored: false, page: null, updatedAt: 0, shared: false })
            return
          }
          const page = Number(record.page)
          if (!Number.isInteger(page) || page < 1 || page > keys.length) {
            fail(response, 400, 'bad-page', `页码不合法：${String(record.page)}（这一章共 ${keys.length} 页）`)
            return
          }
          const stored = await writeSharedReadingPosition(library.libraryDir, match.book.id, {
            pageKey: keys[page - 1], updatedAt: Date.now(),
          })
          const index = keys.indexOf(stored.pageKey)
          sendJson(response, 200, {
            ok: true, stored: true, page: index >= 0 ? index + 1 : null, updatedAt: stored.updatedAt, shared: true,
          })
        } catch (error) {
          fail(response, 400, 'page-position-failed', String(error && error.message ? error.message : error))
        }
      },
    },
  ]
}
