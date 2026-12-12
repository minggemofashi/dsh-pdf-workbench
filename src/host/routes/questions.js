/**
 * Page-mark questions: the question list a chapter carries, read by chapter and
 * replaced whole by the editor. The record lives in the library's questions
 * store, keyed by book id and chapter code.
 *
 * Moved out of `routes/notes.js` in P2-1 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/questions
 */
import { resolveChapter } from '../artifacts.js'
import { PREFIX } from '../contracts.js'
import { fail, sendJson } from '../http.js'
import { readQuestions, writeQuestions } from '../stores/questions.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createQuestionRoutes(context) {
  const { activeLibrary, chapterFromQuery, catalog, mutationBody } = context

  return [
    {
      path: `${PREFIX}/questions`,
      async handler(request, response, url) {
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
        const record = bodyRecord(body)
        const match = resolveChapter(await catalog(), typeof record.book === 'string' ? record.book : '', typeof record.code === 'string' ? record.code.toLowerCase() : '')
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
      },
    },
  ]
}
