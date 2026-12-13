/**
 * The one payload the browser half boots from: the library list, the catalog
 * with a resolved PDF path per chapter, the stored reading position, pending
 * sessions, attached sessions, shelves, cover ids and the environment summary.
 * Also the signed-in account's picture (`GET /avatar`), the one read the chat's
 * user marker needs.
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
 * A profile picture the browser may load: an http(s) or inline image URL.
 * Platform returns a plain URL; rejecting any other scheme keeps a malformed
 * profile from putting `javascript:` or a local path into an `<img src>`.
 * @param {{ avatarUrl?: unknown } | null | undefined} profile - the account profile, or nothing.
 * @returns {string} the URL, or `''` when there is no usable picture.
 */
function avatarUrlOf(profile) {
  if (profile === null || profile === undefined || typeof profile !== 'object') return ''
  const value = typeof profile.avatarUrl === 'string' ? profile.avatarUrl.trim() : ''
  if (value === '') return ''
  return /^(?:https?:\/\/|data:image\/)/iu.test(value) ? value : ''
}

/**
 * The UI language to name on the account request: the browser's first
 * preferred tag, or `zh` when it sends none. Only the primary subtag matters
 * to the Platform, which picks its wire locale from it.
 * @param {import('node:http').IncomingMessage} request - inbound request.
 * @returns {string} a BCP-47-looking tag.
 */
function avatarLocale(request) {
  const header = request !== null && request !== undefined && request.headers !== null && request.headers !== undefined
    ? request.headers['accept-language']
    : undefined
  if (typeof header !== 'string' || header === '') return 'zh'
  const tag = header.split(',')[0].split(';')[0].trim()
  return /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u.test(tag) ? tag : 'zh'
}

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createBootstrapRoutes(context) {
  const { config, options, libraries, pending, links, catalog, activeLibrary } = context

  return [
    {
      // Read-only: the signed-in account's picture for the chat's user marker.
      // Every failure (no account service, signed out, no picture, a failed
      // read) is an empty URL on a 200, never an error page: the marker just
      // keeps its neutral tile.
      path: `${PREFIX}/avatar`,
      async handler(request, response) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        let profile = null
        try {
          profile = typeof options.accountProfile === 'function'
            ? await options.accountProfile(avatarLocale(request))
            : null
        } catch {
          profile = null
        }
        sendJson(response, 200, { ok: true, url: avatarUrlOf(profile) })
      },
    },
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
