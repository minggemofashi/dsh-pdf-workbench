/**
 * Chapter-level blank paper: a free A4 sheet that belongs to a chapter but
 * carries no PDF. One JSON per chapter holds the chapter's sheets; the list
 * returns cards only, and one sheet is fetched by id when it is opened.
 *
 * Moved out of `routes/notes.js` in P2-1 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/blanks
 */
import { resolveChapter } from '../artifacts.js'
import { PREFIX } from '../contracts.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { createBlank, deleteBlank, listBlanks, readBlank, saveBlank } from '../stores/blanks.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createBlankRoutes(context) {
  const { activeLibrary, chapterFromQuery, catalog, mutationBody } = context

  return [
      // Blank paper: a free A4 sheet that belongs to a chapter but carries no
      // PDF. One JSON per chapter holds the chapter's sheets; the list returns
      // cards only, and one sheet is fetched by id when it is opened.
    {
      path: `${PREFIX}/blanks`,
      async handler(request, response, url) {
        const method = request.method
        if (method === 'GET') {
          const match = await chapterFromQuery(url)
          if (match.ok !== true) {
            fail(response, match.status, match.code, match.message)
            return
          }
          try {
            const library = await activeLibrary()
            const id = url.searchParams.get('id') ?? ''
            if (id !== '') {
              const blank = await readBlank(library.libraryDir, match.book.id, match.chapter.code, id)
              if (blank === null) {
                fail(response, 404, 'blank-not-found', '这张白纸不存在或已删除')
                return
              }
              sendJson(response, 200, { ok: true, blank })
              return
            }
            sendJson(response, 200, { ok: true, ...(await listBlanks(library.libraryDir, match.book.id, match.chapter.code)) })
          } catch (error) {
            fail(response, 500, 'blanks-failed', String(error && error.message ? error.message : error))
          }
          return
        }
        if (method === 'DELETE') {
          if (!isSameOrigin(request)) {
            fail(response, 403, 'cross-origin', '拒绝跨站写入')
            return
          }
          const match = resolveChapter(await catalog(), url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
          if (match.ok !== true) {
            fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
            return
          }
          try {
            const library = await activeLibrary()
            sendJson(response, 200, {
              ok: true,
              ...(await deleteBlank(library.libraryDir, match.book.id, match.chapter.code, url.searchParams.get('id') ?? '')),
            })
          } catch (error) {
            const missing = error !== null && error !== undefined && error.code === 'blank-not-found'
            fail(response, missing ? 404 : 400, 'blanks-failed', String(error && error.message ? error.message : error))
          }
          return
        }
        if (method !== 'POST' && method !== 'PUT') {
          fail(response, 405, 'method-not-allowed', '这个接口接受 GET / POST / PUT / DELETE')
          return
        }
        const body = await mutationBody(request, response, 8 * 1024 * 1024)
        if (body === undefined) return
        const record = bodyRecord(body)
        const match = resolveChapter(await catalog(), typeof record.book === 'string' ? record.book : '', typeof record.code === 'string' ? record.code.toLowerCase() : '')
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        try {
          const library = await activeLibrary()
          const stored = method === 'POST'
            ? await createBlank(library.libraryDir, match.book.id, match.chapter.code, record)
            : await saveBlank(library.libraryDir, match.book.id, match.chapter.code, record)
          sendJson(response, 200, { ok: true, blank: stored })
        } catch (error) {
          const code = error !== null && error !== undefined && typeof error.code === 'string' ? error.code : ''
          const status = code === 'blank-not-found' ? 404 : code === 'blanks-full' ? 409 : 400
          fail(response, status, code === '' ? 'blanks-failed' : code, String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
