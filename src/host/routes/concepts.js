/**
 * The concept ledger: what the reader already met in this book. The chapter
 * read is read-only; the session read is read-only too and falls back to the
 * durable chapter link when a session carries no marks; the 「看不懂」 button
 * and the `concept_mark` tool write what an answer covered.
 *
 * Moved out of `routes/notes.js` in P2-1 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/concepts
 */
import { PREFIX } from '../contracts.js'
import { fail, sendJson } from '../http.js'
import { chapterConcepts, markConcepts, sessionConcepts } from '../stores/concepts.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createConceptRoutes(context) {
  const { activeLibrary, links, mutationBody } = context

  return [
    {
      path: `${PREFIX}/concepts`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const book = url.searchParams.get('book') ?? ''
        if (book === '') {
          fail(response, 400, 'invalid-book', '缺少书 id')
          return
        }
        try {
          const library = await activeLibrary()
          sendJson(response, 200, { ok: true, ...(await chapterConcepts(library.libraryDir, book, url.searchParams.get('code') ?? '')) })
        } catch (error) {
          fail(response, 500, 'concepts-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/concepts/session`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        try {
          const library = await activeLibrary()
          const sessionId = url.searchParams.get('session') ?? ''
          const result = await sessionConcepts(library.libraryDir, sessionId)
          // A session with no marks yet still needs its chapter: the answer row
          // offers a manual concept picker when the model never called
          // `concept_mark`. The durable link is the only place that chapter
          // survives a truncated title (15 Puzzle).
          if (result.book === '' && links !== undefined && sessionId !== '') {
            const all = await links.list()
            const entry = Array.isArray(all[sessionId]) ? all[sessionId][0] : undefined
            if (entry !== undefined) {
              result.book = entry.bookId
              result.code = entry.code
            }
          }
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'concepts-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/concepts/mark`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response, 16 * 1024)
        if (body === undefined) return
        const record = bodyRecord(body)
        const names = Array.isArray(record.names) ? record.names : []
        if (names.length === 0) {
          fail(response, 400, 'invalid-body', '没有给概念')
          return
        }
        try {
          const library = await activeLibrary()
          const saved = await markConcepts(
            library.libraryDir,
            typeof record.book === 'string' ? record.book : '',
            typeof record.code === 'string' ? record.code : '',
            names.map(name => ({ name, state: record.state })),
            { sessionId: typeof record.session === 'string' ? record.session : '', kind: 'user' },
          )
          sendJson(response, 200, { ok: true, ...saved })
        } catch (error) {
          fail(response, 400, 'concepts-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
