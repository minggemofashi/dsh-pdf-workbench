/**
 * Chapter bookmarks: a flat, named page list that stands in for an outline on
 * scanned chapters. The list is read by chapter and replaced whole by the
 * editor, and it lives in the library's bookmarks store keyed by book id and
 * chapter code — the same shape as the questions endpoint.
 *
 * Moved out of `routes/notes.js` in P2-1 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/bookmarks
 */
import { resolveChapter } from '../artifacts.js'
import { PREFIX } from '../contracts.js'
import { fail, sendJson } from '../http.js'
import {
  applyChapterBookmarkList, chapterPageKeys, readSharedPageBookmarks, visibleChapterBookmarks, writeSharedPageBookmarks,
} from '../page-bookmarks.js'
import { readBookmarks, writeBookmarks } from '../stores/bookmarks.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createBookmarkRoutes(context) {
  const { activeLibrary, chapterFromQuery, catalog, mutationBody, chapterPdf, options } = context
  const vault = options !== null && options !== undefined && options.ocrVault !== null && typeof options.ocrVault === 'object'
    ? options.ocrVault
    : null

  return [
    {
      path: `${PREFIX}/bookmarks`,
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
          const local = await readBookmarks(library.libraryDir, match.book.id, match.chapter.code)
          if (keys === null) {
            sendJson(response, 200, { ok: true, ...local })
            return
          }
          const shared = await readSharedPageBookmarks(library.libraryDir, match.book.id)
          sendJson(response, 200, { ok: true, format: local.format, bookmarks: visibleChapterBookmarks(local.bookmarks, shared, keys) })
          return
        }
        if (request.method !== 'PUT') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET 或 PUT')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        const match = resolveChapter(await catalog(), typeof record.book === 'string' ? record.book : '', typeof record.code === 'string' ? record.code.toLowerCase() : '')
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        try {
          const source = await chapterPdf(library, match.book.id, match.chapter.code).catch(() => null)
          const keys = await chapterPageKeys(library.libraryDir, match.book.id, match.chapter.code, source, vault)
          if (keys === null) {
            sendJson(response, 200, { ok: true, ...(await writeBookmarks(library.libraryDir, match.book.id, match.chapter.code, record)) })
            return
          }
          const local = await readBookmarks(library.libraryDir, match.book.id, match.chapter.code)
          const shared = await readSharedPageBookmarks(library.libraryDir, match.book.id)
          const next = applyChapterBookmarkList({
            book: match.book.id,
            local: local.bookmarks,
            shared,
            localKeys: keys,
            submitted: record.bookmarks,
            now: Date.now(),
          })
          await writeSharedPageBookmarks(library.libraryDir, next.record)
          sendJson(response, 200, { ok: true, format: local.format, bookmarks: next.bookmarks })
        } catch (error) {
          fail(response, 400, 'bookmarks-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
