/**
 * The 感悟 journal and the heat map's yearly totals: one Markdown file per day
 * inside the library, plus one year's note/book/chapter totals read from the
 * journal store and the session links.
 *
 * Moved out of `routes/notes.js` in P2-1 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/journal
 */
import { PREFIX } from '../contracts.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { listJournalDays, readJournal, writeJournal } from '../stores/journal.js'
import { yearStats } from '../year-stats.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createJournalRoutes(context) {
  const { activeLibrary, mutationBody, links } = context

  return [
      // Daily notes (感悟): one Markdown file per day inside the library. A day
      // without a file is simply empty; saving an empty body removes it.
    {
      path: `${PREFIX}/journal`,
      async handler(request, response, url) {
        if (request.method === 'GET') {
          try {
            const library = await activeLibrary()
            const day = url.searchParams.get('day') ?? ''
            if (day !== '') {
              sendJson(response, 200, { ok: true, ...(await readJournal(library.libraryDir, day)) })
              return
            }
            const from = url.searchParams.get('from') ?? ''
            const to = url.searchParams.get('to') ?? ''
            // `q` searches every note in the range (the heat map sends no range,
            // so a search spans all years); the store caps the term and results.
            const query = url.searchParams.get('q') ?? ''
            sendJson(response, 200, { ok: true, ...(await listJournalDays(library.libraryDir, from, to, query)) })
          } catch (error) {
            fail(response, 500, 'journal-failed', String(error && error.message ? error.message : error))
          }
          return
        }
        if (request.method !== 'PUT') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET 或 PUT')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        try {
          const library = await activeLibrary()
          sendJson(response, 200, { ok: true, ...(await writeJournal(library.libraryDir, typeof record.day === 'string' ? record.day : '', record.markdown)) })
        } catch (error) {
          fail(response, 400, 'journal-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // One year's totals for the heat-map dialog: notes/chars/streak from the
      // journal, books/chapters from the session links. Study minutes are not
      // here — they belong to the study-clock add-on and stay client-side.
    {
      path: `${PREFIX}/year-stats`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const year = Number(url.searchParams.get('year'))
        if (!Number.isInteger(year) || year < 1900 || year > 2999) {
          fail(response, 400, 'invalid-year', '年份不合法')
          return
        }
        try {
          const library = await activeLibrary()
          const all = links === undefined ? {} : await links.list()
          sendJson(response, 200, { ok: true, ...(await yearStats({ libraryDir: library.libraryDir, year, links: all })) })
        } catch (error) {
          fail(response, 500, 'year-stats-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
