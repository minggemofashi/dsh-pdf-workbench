/**
 * The chapter's own records: page-mark questions, book id repair, the journal,
 * bookmarks, blank pages and the concept ledger.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/notes
 */
import { rename } from 'node:fs/promises'

import { readBookmarks, writeBookmarks } from '../stores/bookmarks.js'
import { createBlank, deleteBlank, listBlanks, readBlank, saveBlank } from '../stores/blanks.js'
import { collectBookIds, repairBookIds, scanBookIds } from '../book-ids.js'
import { chapterConcepts, markConcepts, sessionConcepts } from '../stores/concepts.js'
import { resolveChapter } from '../artifacts.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { listJournalDays, readJournal, writeJournal } from '../stores/journal.js'
import { readQuestions, writeQuestions } from '../stores/questions.js'
import { PREFIX } from '../contracts.js'
import { renameBook } from '../book-rename.js'
import { yearStats } from '../year-stats.js'

/**
 * @param {object} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createNoteRoutes(context) {
  const { config, libraries, catalog, chapterFromQuery, activeLibrary, mutationBody, links, invalidateCatalog } = context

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
      },
    },
      // Book-id repair: a book renamed outside the app (its folder name is its
      // id) leaves shelf lists and remembered positions pointing at an id the
      // catalog no longer has. The splitter's rename ledger maps old → new
      // without guessing; this endpoint reports, and the POST applies.
    {
      path: `${PREFIX}/book-ids`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        try {
          const library = await activeLibrary()
          const listed = libraries === undefined ? { items: [] } : await libraries.list().catch(() => ({ items: [] }))
          const dirs = (Array.isArray(listed.items) ? listed.items : [])
            .map(item => (item !== null && typeof item === 'object' ? item.libraryDir : ''))
            .filter(dir => typeof dir === 'string' && dir !== '')
          if (dirs.length === 0) dirs.push(library.libraryDir)
          const currentIds = await collectBookIds(dirs)
          sendJson(response, 200, {
            ok: true,
            ...(await scanBookIds({ libraryDir: library.libraryDir, dataDir: config.dataDir, currentIds })),
          })
        } catch (error) {
          fail(response, 500, 'book-ids-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/book-ids/repair`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        try {
          const library = await activeLibrary()
          const listed = libraries === undefined ? { items: [] } : await libraries.list().catch(() => ({ items: [] }))
          const dirs = (Array.isArray(listed.items) ? listed.items : [])
            .map(item => (item !== null && typeof item === 'object' ? item.libraryDir : ''))
            .filter(dir => typeof dir === 'string' && dir !== '')
          if (dirs.length === 0) dirs.push(library.libraryDir)
          const currentIds = await collectBookIds(dirs)
          sendJson(response, 200, {
            ok: true,
            ...(await repairBookIds({ libraryDir: library.libraryDir, dataDir: config.dataDir, currentIds })),
          })
        } catch (error) {
          fail(response, 500, 'book-ids-repair-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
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
        const record = body !== null && typeof body === 'object' ? body : {}
        try {
          const library = await activeLibrary()
          sendJson(response, 200, { ok: true, ...(await writeJournal(library.libraryDir, String(record.day ?? ''), record.markdown)) })
        } catch (error) {
          fail(response, 400, 'journal-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // Chapter bookmarks: a flat, named page list that stands in for an
      // outline on scanned chapters. Same shape as the questions endpoint.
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
          sendJson(response, 200, { ok: true, ...(await readBookmarks(library.libraryDir, match.book.id, match.chapter.code)) })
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
          sendJson(response, 200, { ok: true, ...(await writeBookmarks(library.libraryDir, match.book.id, match.chapter.code, record)) })
        } catch (error) {
          fail(response, 400, 'bookmarks-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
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
        const record = body !== null && typeof body === 'object' ? body : {}
        const match = resolveChapter(await catalog(), record.book, String(record.code ?? '').toLowerCase())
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
      // Concept ledger: what the reader already met in this book. The chapter
      // seed reads it (read-only), the 「看不懂」 button writes `unknown`, and the
      // `concept_mark` tool writes what an answer covered.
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
        const record = body !== null && typeof body === 'object' ? body : {}
        const names = Array.isArray(record.names) ? record.names : []
        if (names.length === 0) {
          fail(response, 400, 'invalid-body', '没有给概念')
          return
        }
        try {
          const library = await activeLibrary()
          const saved = await markConcepts(
            library.libraryDir,
            String(record.book ?? ''),
            String(record.code ?? ''),
            names.map(name => ({ name, state: record.state })),
            { sessionId: String(record.session ?? ''), kind: 'user' },
          )
          sendJson(response, 200, { ok: true, ...saved })
        } catch (error) {
          fail(response, 400, 'concepts-failed', String(error && error.message ? error.message : error))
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
      // Rename a book: its title (folder / whole PDF), its id (chapter-file
      // prefix) and every per-book store. `dryRun` returns the plan only.
    {
      path: `${PREFIX}/book-rename`,
      async handler(request, response) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const body = await mutationBody(request, response, 64 * 1024)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        try {
          const library = await activeLibrary()
          const result = await renameBook({
            paths: {
              libraryDir: library.libraryDir,
              fragmentDir: library.fragmentDir,
              artifactDir: library.artifactDir,
              coverDir: library.coverDir,
              indexPath: library.indexPath,
            },
            dataDir: config.dataDir,
            catalog: await catalog(),
            bookId: String(record.bookId ?? ''),
            title: record.title,
            dryRun: record.dryRun === true,
          })
          if (result.dryRun !== true) invalidateCatalog()
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          const code = error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : 'rename-failed'
          const status = code === 'unknown-book' ? 404 : code === 'conflict' ? 409 : code === 'rename-failed' ? 500 : 400
          fail(response, status, code, String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
