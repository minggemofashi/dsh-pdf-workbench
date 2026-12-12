/**
 * Book identity: a book's id is its folder name, so a book renamed outside the
 * app leaves shelf lists and remembered positions pointing at an id the catalog
 * no longer has. The splitter's rename ledger reports the old id, the repair
 * action applies old → new, and a whole-book rename changes the title, the id
 * and every per-book store.
 *
 * Moved out of `routes/notes.js` in P2-1 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/book-identity
 */
import { collectBookIds, repairBookIds, scanBookIds } from '../book-ids.js'
import { renameBook } from '../book-rename.js'
import { PREFIX } from '../contracts.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createBookIdentityRoutes(context) {
  const { config, libraries, catalog, activeLibrary, mutationBody, invalidateCatalog } = context

  return [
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
        const record = bodyRecord(body)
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
            bookId: typeof record.bookId === 'string' ? record.bookId : '',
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
