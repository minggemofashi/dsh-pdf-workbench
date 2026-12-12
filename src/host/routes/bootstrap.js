/**
 * The one payload the browser half boots from: the library list, the catalog
 * with a resolved PDF path per chapter, the stored reading position, pending
 * sessions, attached sessions, shelves, cover ids and the environment summary.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/bootstrap
 */
import { PLUGIN_VERSION } from '../config.js'
import { detectEnvironment } from '../environment.js'
import { findTypst } from '../engine.js'
import { fail, sendJson } from '../http.js'
import { chapterPdfPath } from '../pdf-source.js'
import { readState } from '../stores/state.js'
import { PREFIX } from '../contracts.js'
import { generatedCoverIds, userCoverIds } from './covers.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createBootstrapRoutes(context) {
  const { config, options, libraries, pending, links, catalog, activeLibrary } = context

  return [
    {
      path: `${PREFIX}/bootstrap`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        // The Refresh button is a deliberate look: bypass the short reuse window.
        // A first run has no library: return an explicit empty payload so the
        // browser shows the add-a-library page instead of a fabricated default.
        const libraryList = libraries === undefined || typeof libraries.list !== 'function'
          ? { items: [], activeId: null }
          : await libraries.list()
        const library = libraryList.items.length === 0 ? null : await activeLibrary()
        const state = await readState(config.statePath)
        if (library === null) {
          sendJson(response, 200, {
            ok: true,
            version: PLUGIN_VERSION,
            source: 'missing',
            indexIgnored: false,
            problem: null,
            library: null,
            libraries: libraryList,
            libraryDir: '',
            fragmentDir: '',
            artifactDir: '',
            indexPath: '',
            covers: [],
            target: { workspaceId: null, cwd: '' },
            // Read-only display value: the settings page shows it and never writes it.
            dataDir: config.dataDir,
            environment: { ...detectEnvironment(), typst: findTypst(config.toolsDir) !== '' },
            workspaces: typeof options.listWorkspaces === 'function' ? await options.listWorkspaces() : [],
            resumeRatio: typeof config.resumeRatio === 'number' ? config.resumeRatio : 0.85,
            pending: pending === undefined ? {} : await pending.list(),
            links: links === undefined ? {} : await links.list(),
            shelves: { hidden: [], shelves: [], main: [] },
            books: [],
            skipped: [],
            warnings: [],
            state,
          })
          return
        }
        let fresh
        try {
          fresh = await catalog(true)
        } catch (error) {
          fresh = {
            source: 'missing',
            indexIgnored: false,
            problem: String(error !== null && error !== undefined && error.message ? error.message : error),
            books: [],
            skipped: [],
            warnings: [],
          }
        }
        const target = typeof options.resolveTarget === 'function'
          ? await options.resolveTarget()
          : { workspaceId: null, cwd: library.libraryDir }
        // Every chapter carries its absolute PDF path once. A new conversation's
        // prompt can then name the file directly instead of paying for a search;
        // an unplaceable chapter (hand-edited catalog) simply has no path.
        const pdfConfig = { libraryDir: library.libraryDir, fragmentDir: library.fragmentDir }
        const booksWithPaths = (Array.isArray(fresh.books) ? fresh.books : []).map(book => ({
          ...book,
          chapters: Array.isArray(book.chapters)
            ? book.chapters.map(chapter => {
              const pdf = chapterPdfPath(pdfConfig, book, chapter)
              return pdf.ok ? { ...chapter, pdfPath: pdf.path } : chapter
            })
            : book.chapters,
        }))
        const userCovers = await userCoverIds(library.coverDir)
        const generatedCovers = await generatedCoverIds(library.coverDir)
        const userCoverSet = new Set(userCovers)
        sendJson(response, 200, {
          ok: true,
          version: PLUGIN_VERSION,
          source: fresh.source,
          indexIgnored: fresh.indexIgnored,
          problem: fresh.problem,
          library: {
            id: library.id,
            name: library.name,
            mode: library.mode,
            libraryDir: library.libraryDir,
            fragmentDir: library.fragmentDir,
            artifactDir: library.artifactDir,
            coverDir: library.coverDir,
          },
          libraries: libraryList,
          libraryDir: library.libraryDir,
          fragmentDir: library.fragmentDir,
          artifactDir: library.artifactDir,
          indexPath: library.indexPath,
          covers: [...userCoverSet, ...generatedCovers.filter(id => !userCoverSet.has(id))],
          // Only covers the shelf actually shows from `生成/`: a user image wins,
          // so a stale generated file behind it must not make the studio think
          // the active cover is disposable.
          generated: generatedCovers.filter(id => !userCoverSet.has(id)),
          target,
          // Read-only display value: the settings page shows it and never writes it.
          dataDir: config.dataDir,
          environment: { ...detectEnvironment(), typst: findTypst(config.toolsDir) !== '' },
          workspaces: typeof options.listWorkspaces === 'function' ? await options.listWorkspaces() : [],
          resumeRatio: typeof config.resumeRatio === 'number' ? config.resumeRatio : 0.85,
          pending: pending === undefined ? {} : await pending.list(),
          links: links === undefined ? {} : await links.list(),
          shelves: options.shelves === undefined ? { hidden: [], shelves: [], main: [] } : await options.shelves.get(library.id),
          books: booksWithPaths,
          skipped: fresh.skipped,
          warnings: fresh.warnings,
          state,
        })
        return
      },
    },
  ]
}
