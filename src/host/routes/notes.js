/**
 * The chapter's own records: page-mark questions, book id repair, the journal,
 * bookmarks, blank pages and the concept ledger, plus the note endpoints
 * (`note-task`, `note-preview`, `note-html`).
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change; the note
 * endpoints were added in N2b (task/preview) and N4 (the saved notebook view).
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
import { addBlock, advanceReview, cardOf, duePruned, hideCard, readNotebook, restoreCard, upsertCard, writeNotebook } from '../stores/notebook.js'
import { readQuestions, writeQuestions } from '../stores/questions.js'
import { readSource } from '../stores/source.js'
import { allows, PREFIX } from '../contracts.js'
import { renderMarkdownHtml } from '../html-render.js'
import { readNoteLog } from '../note-log.js'
import { buildNoteIndex, toNotebookCards, validateNoteCards, validateNotePatch } from '../note-cards.js'
import { projectNoteDocument } from '../note-projection.js'
import { describeNoteCardErrors, readNotePreviewSource, readNoteTask, startNoteTask } from '../note-task.js'
import { renameBook } from '../book-rename.js'
import { yearStats } from '../year-stats.js'

/** Body and rendered-document ceiling for the note preview and the note view (same as artifact HTML). */
const NOTE_PREVIEW_MAX_BYTES = 16 * 1024 * 1024

/**
 * The note documents (live preview and the saved `note-html` view) are
 * self-contained exactly like `artifact-html`: no network, inline styles,
 * inline fonts as data URLs, the one fixed print helper and the one fixed
 * bridge script (both note pages are shown in the pane's iframe).
 */
const NOTE_PREVIEW_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'"

/**
 * Answer with a complete HTML document.
 * @param {import('node:http').ServerResponse} response - outbound response.
 * @param {Buffer} body - UTF-8 document bytes.
 * @returns {void}
 */
function sendNoteHtml(response, body) {
  if (response.writableEnded || response.destroyed) return
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': body.length,
    'content-security-policy': NOTE_PREVIEW_CSP,
  })
  response.end(body)
}

/**
 * @param {object} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createNoteRoutes(context) {
  const { config, options, libraries, catalog, chapterFromQuery, activeLibrary, mutationBody, links, invalidateCatalog, chapterPdf, pending } = context

  /**
   * The session services the note task runs on. Read at call time: the Host
   * may still be settling its agent registry when the route is mounted.
   * @returns {object | null} `{ agents, query, workspace, presets, agentOptions }`, or null.
   */
  function sessionServices() {
    if (options === null || options === undefined || typeof options.sessionServices !== 'function') return null
    try {
      return options.sessionServices()
    } catch {
      return null
    }
  }

  /** Rendered-document ceiling; a test may lower it through the context. */
  const previewMaxHtml = Number(options !== null && options !== undefined ? options.notePreviewMaxHtml : 0)
  const maxPreviewHtml = Number.isFinite(previewMaxHtml) && previewMaxHtml > 0 ? previewMaxHtml : NOTE_PREVIEW_MAX_BYTES
  // The saved notebook page has its own ceiling so a test can exercise the 413
  // path without building a 16 MB document; both default to the same limit.
  const noteViewMaxHtml = Number(options !== null && options !== undefined ? options.noteHtmlMaxHtml : 0)
  const maxNoteHtml = Number.isFinite(noteViewMaxHtml) && noteViewMaxHtml > 0 ? noteViewMaxHtml : NOTE_PREVIEW_MAX_BYTES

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
      // N3: the chapter notebook the answer card is saved into. GET reads it
      // (missing file is an empty notebook, never a 404); POST only applies the
      // two client verbs — append a block to an existing card, or create/merge
      // one card — with the N0 schema as the validator. N5 adds the pruning
      // verbs (hide / restore / review) and `due=1`, which also returns the
      // pruned cards whose silent review is due. There is deliberately no
      // delete/purge verb: a tombstone stays a tombstone.
    {
      path: `${PREFIX}/notebook`,
      async handler(request, response, url) {
        if (request.method === 'GET') {
          if (!allows(request, response, 'GET')) return
          const match = await chapterFromQuery(url)
          if (match.ok !== true) {
            fail(response, match.status, match.code, match.message)
            return
          }
          try {
            const library = await activeLibrary()
            const notebook = await readNotebook(library, match.book.id, match.chapter.code)
            const payload = { ok: true, notebook }
            // The review queue is the same notebook filtered by duePruned; the
            // full notebook still travels so the client can show the card and
            // keep one shape for both reads.
            if (url.searchParams.get('due') === '1') payload.due = duePruned(notebook, Date.now())
            sendJson(response, 200, payload)
          } catch (error) {
            fail(response, 500, 'notebook-failed', String(error && error.message ? error.message : error))
          }
          return
        }
        if (!allows(request, response, 'POST')) return
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const body = await mutationBody(request, response, 256 * 1024)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const action = String(record.action ?? '')
        if (action !== 'add-block' && action !== 'upsert' && action !== 'hide' && action !== 'restore' && action !== 'review') {
          fail(response, 400, 'invalid-action', '这个接口接受 add-block、upsert、hide、restore 或 review')
          return
        }
        const match = resolveChapter(await catalog(), String(record.book ?? ''), String(record.code ?? '').toLowerCase())
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        try {
          const library = await activeLibrary()
          const [notebook, storedSource] = await Promise.all([
            readNotebook(library, match.book.id, match.chapter.code),
            readSource(library, match.book.id, match.chapter.code),
          ])
          // N5 pruning verbs only touch a card the notebook already has: an
          // address that exists merely in the source is not a card yet, so
          // there is nothing to hide, restore or review.
          if (action === 'hide' || action === 'restore' || action === 'review') {
            const address = String(record.address ?? '')
            const target = cardOf(notebook, address)
            if (target === null) {
              fail(response, 400, 'no-card', '这张卡还没有收入笔记')
              return
            }
            if (action === 'review' && record.result !== 'pass' && record.result !== 'fail') {
              fail(response, 400, 'invalid-result', 'review 需要 result: pass 或 fail')
              return
            }
            const at = Date.now()
            const next = action === 'hide'
              ? hideCard(notebook, target.address, at)
              : action === 'restore'
                ? restoreCard(notebook, target.address, at)
                : advanceReview(notebook, target.address, { result: record.result }, at)
            sendJson(response, 200, {
              ok: true,
              notebook: await writeNotebook(library, match.book.id, match.chapter.code, next),
            })
            return
          }
          // A chapter P4b has not touched yet has no stored source record. The
          // address space is still derivable from its text, and a card must be
          // validatable before the reader opens the chapter in the new reader;
          // the preview route builds the same record in memory.
          let source = storedSource
          if (source === null) {
            const prepared = await readNotePreviewSource({ library, book: match.book.id, code: match.chapter.code })
            source = prepared.ok === true ? prepared.source : null
          }
          const card = record.card !== null && typeof record.card === 'object' ? record.card : null
          const knownAddresses = (Array.isArray(notebook.cards) ? notebook.cards : [])
            .map(item => (item !== null && typeof item === 'object' ? item.address : ''))
            .filter(item => typeof item === 'string' && item !== '')
          const patch = validateNotePatch({
            address: record.address ?? (card === null ? '' : card.address),
            block: record.block,
            blocks: Array.isArray(record.blocks) ? record.blocks : (card === null ? undefined : card.blocks),
          }, source, { knownAddresses })
          if (patch.ok !== true) {
            fail(response, 400, 'bad-card', describeNoteCardErrors(patch.errors))
            return
          }
          const now = Date.now()
          let next = notebook
          if (action === 'add-block') {
            // Inserting into a card needs that card: an address only in the
            // source is what kind `upsert` is for (the client asks exactly that).
            if (cardOf(next, patch.address) === null) {
              fail(response, 400, 'no-card', '这张卡还没有收入笔记，先用 upsert 建卡')
              return
            }
            for (const block of patch.blocks) next = addBlock(next, patch.address, block, now)
          } else {
            const meta = buildNoteIndex(source).byAddress.get(patch.address)
            const existing = cardOf(next, patch.address)
            const kind = meta === undefined || meta === null
              ? (existing === null ? '' : existing.kind)
              : meta.kind
            if (kind === '') {
              fail(response, 400, 'bad-card', '这个地址在 source 里没有卡片类型')
              return
            }
            next = upsertCard(next, {
              address: patch.address,
              kind,
              ...(meta === undefined || meta === null ? {} : { title: meta.title, page: meta.page }),
              blocks: patch.blocks,
            }, now)
          }
          sendJson(response, 200, {
            ok: true,
            notebook: await writeNotebook(library, match.book.id, match.chapter.code, next),
          })
        } catch (error) {
          fail(response, 400, 'notebook-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // 「生成本章笔记」后台任务. POST starts (or joins) one chapter's single-flight
      // generation; GET polls its state and, with `log=1`, the raw support log.
      // A missing prefix/source/OCR answers a 409 code the client can turn into
      // the matching action; missing session/model services answer 503.
    {
      path: `${PREFIX}/note-task`,
      async handler(request, response, url) {
        if (request.method === 'GET') {
          if (!allows(request, response, 'GET')) return
          const taskId = url.searchParams.get('task') ?? ''
          const task = readNoteTask(taskId)
          if (task === null) {
            fail(response, 404, 'unknown-task', '这个任务不存在或已过期（Host 可能重启过），请重试')
            return
          }
          const payload = { ok: true, task }
          if (url.searchParams.get('log') === '1') {
            payload.log = await readNoteLog(config.dataDir, taskId)
          }
          sendJson(response, 200, payload)
          return
        }
        if (!allows(request, response, 'POST')) return
        const body = await mutationBody(request, response, 64 * 1024)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const kind = record.kind === 'absorb' ? 'absorb' : (record.kind === 'generate' ? 'generate' : '')
        if (kind === '') {
          fail(response, 400, 'invalid-kind', '这个接口只支持生成本章笔记（kind:generate）或收入笔记（kind:absorb）')
          return
        }
        if (kind === 'absorb' && (record.card === null || typeof record.card !== 'object' || Array.isArray(record.card))) {
          fail(response, 400, 'bad-card', '缺少要收入的卡片（card）')
          return
        }
        const match = resolveChapter(await catalog(), String(record.book ?? ''), String(record.code ?? '').toLowerCase())
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const services = sessionServices()
        if (services === null || services.agents === undefined || services.agents === null
          || services.query === undefined || services.query === null
          || typeof services.query.readSession !== 'function') {
          fail(response, 503, 'session-unavailable', '会话服务尚未就绪，请稍后再试')
          return
        }
        if (typeof chapterPdf !== 'function') {
          fail(response, 503, 'unavailable', '会话服务尚未就绪，请稍后再试')
          return
        }
        try {
          const library = await activeLibrary()
          const result = await startNoteTask({
            kind,
            library,
            book: match.book.id,
            code: match.chapter.code,
            chapter: match.chapter,
            bookTitle: String(match.book.title ?? ''),
            chapterTitle: String(match.chapter.title ?? ''),
            choice: record.choice !== null && typeof record.choice === 'object' ? record.choice : null,
            card: kind === 'absorb' ? record.card : null,
            replace: record.replace === true,
            chapterPdf,
            pending,
            services,
            config,
          })
          if (result.ok !== true) {
            fail(response, result.status, result.code, result.message)
            return
          }
          sendJson(response, 202, { ok: true, taskId: result.taskId })
        } catch (error) {
          fail(response, 500, 'task-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // The live preview: render the cards the client has so far, against the
      // same address space the task validates against. It writes nothing — no
      // notebook, no HTML file, not even the derived source record (the preview
      // builds it in memory when P4b has not run yet). An address the model
      // copied short is repaired exactly like the task; a batch whose cards are
      // all unknown renders the fixed empty state with 200 so a live poll never
      // pauses the preview. A bad block or a cap still answers 400.
    {
      path: `${PREFIX}/note-preview`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        const body = await mutationBody(request, response, NOTE_PREVIEW_MAX_BYTES)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const match = resolveChapter(await catalog(), String(record.book ?? ''), String(record.code ?? '').toLowerCase())
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        if (!Array.isArray(record.cards)) {
          fail(response, 400, 'bad-cards', 'cards 必须是数组')
          return
        }
        try {
          const library = await activeLibrary()
          const prepared = await readNotePreviewSource({ library, book: match.book.id, code: match.chapter.code })
          if (prepared.ok !== true) {
            fail(response, prepared.status, prepared.code, prepared.message)
            return
          }
          const verdict = validateNoteCards(record.cards, prepared.source, { tolerateUnknown: true })
          // The live preview carries the raw cards the task has streamed so
          // far, including an address the model may have copied short. A batch
          // that is only unknown addresses is not an error here: the preview
          // renders the fixed empty state and the next poll tries again. Any
          // other contract error (a bad block, a cap, a malformed envelope)
          // still answers 400, exactly like the strict route did.
          const errors = Array.isArray(verdict.errors) ? verdict.errors : []
          const unknownOnly = errors.length > 0
            && errors.every(error => error !== null && typeof error === 'object' && error.code === 'unknown-address')
          if (verdict.ok !== true && !unknownOnly) {
            fail(response, 400, 'bad-cards', describeNoteCardErrors(errors))
            return
          }
          const cards = verdict.ok === true
            ? toNotebookCards(verdict.cards, prepared.source)
            : []
          const notebook = {
            format: 1,
            version: 1,
            book: match.book.id,
            code: match.chapter.code,
            updatedAt: 0,
            cards,
            prune: [],
          }
          const { markdown, callouts, toc } = projectNoteDocument(notebook, prepared.source, { view: 'full' })
          const title = [String(match.book.title ?? ''), String(match.chapter.title ?? '')]
            .filter(part => part !== '')
            .join(' · ')
          const html = await renderMarkdownHtml(markdown, {
            title: title === '' ? '本章笔记' : `${title} · 笔记`,
            callouts,
            tocEntries: toc,
            bridge: true,
          })
          const bytes = Buffer.from(html, 'utf8')
          if (bytes.length > maxPreviewHtml) {
            fail(response, 413, 'too-large', '笔记预览超过 16MB，请减少卡片后再试')
            return
          }
          sendNoteHtml(response, bytes)
        } catch (error) {
          fail(response, 500, 'preview-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // The saved notebook as one self-contained, printable page (N4). Both
      // views are projections of the same cards: `full` keeps hidden/tombstoned
      // cards and marks them 已剪枝, `polished` drops them. Reading only — it
      // writes no notebook and no HTML file. A chapter with no notebook renders
      // the projection's fixed empty state (200, never a 404); a notebook whose
      // source record is missing still renders, with its cards under 未归类.
    {
      path: `${PREFIX}/note-html`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        const match = await chapterFromQuery(url)
        if (match.ok !== true) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const requested = url.searchParams.get('view') ?? ''
        const view = requested === '' ? 'full' : requested
        if (view !== 'full' && view !== 'polished') {
          fail(response, 400, 'invalid-view', 'view 只能是 full 或 polished')
          return
        }
        try {
          const library = await activeLibrary()
          const [notebook, source] = await Promise.all([
            readNotebook(library, match.book.id, match.chapter.code),
            readSource(library, match.book.id, match.chapter.code),
          ])
          const { markdown, callouts, toc } = projectNoteDocument(notebook, source, { view })
          const title = [String(match.book.title ?? ''), String(match.chapter.title ?? '')]
            .filter(part => part !== '')
            .join(' · ')
          const html = await renderMarkdownHtml(markdown, {
            title: title === '' ? '本章笔记' : `${title} · 笔记`,
            callouts,
            tocEntries: toc,
            bridge: true,
          })
          const bytes = Buffer.from(html, 'utf8')
          if (bytes.length > maxNoteHtml) {
            fail(response, 413, 'too-large', '笔记页面超过 16MB，请减少卡片后再试')
            return
          }
          sendNoteHtml(response, bytes)
        } catch (error) {
          fail(response, 500, 'note-html-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
