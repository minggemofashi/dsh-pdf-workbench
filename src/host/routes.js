/**
 * The `/pdfdesk/*` assembly: the request preamble and the dispatch.
 *
 * Every route lives in one domain module under `routes/` (`create<Domain>Routes`
 * per domain, one `{ path, handler }` per route); the shared machinery lives in
 * `routes/context.js`. This file keeps only what the request itself needs:
 *
 *   - the trust fence (Host/Origin rejection hook + loopback check);
 *   - the "no library yet" 409 for routes that are not library-free;
 *   - the one-time translation-cache migration;
 *   - the route table, the prefix route and the 404 fallback.
 *
 * The browser half owns no filesystem access, so every read the page needs
 * arrives through `bootstrap` or one of the read routes.
 *
 * @module dsh-pdf-workbench/routes
 */
import { isLibraryFreePath, needsTranslationCache, PREFIX } from './contracts.js'
import { fail, isLoopback } from './http.js'
import { createAddonRoutes } from './routes/addons.js'
import { createAnnotationRoutes } from './routes/annotations.js'
import { createArtifactRoutes } from './routes/artifacts.js'
import { createAttachmentRoutes } from './routes/attachments.js'
import { createBackupRoutes } from './routes/backup.js'
import { createBlankRoutes } from './routes/blanks.js'
import { createBookIdentityRoutes } from './routes/book-identity.js'
import { createBookmarkRoutes } from './routes/bookmarks.js'
import { createBootstrapRoutes } from './routes/bootstrap.js'
import { createChapterRoutes } from './routes/chapter.js'
import { createConceptRoutes } from './routes/concepts.js'
import { createRouteContext, dependencyHint, runTool, toolOutput } from './routes/context.js'
import { createCoverRoutes } from './routes/covers.js'
import { createDuplicateRoutes } from './routes/duplicates.js'
import { createEnvironmentRoutes } from './routes/environment.js'
import { createGeneralRoutes } from './routes/general.js'
import { createExportPackageRoutes } from './routes/export-packages.js'
import { createExportRoutes } from './routes/exports.js'
import { createImportSnapshotRoutes } from './routes/import-snapshots.js'
import { createImportRoutes } from './routes/imports.js'
import { createJournalRoutes } from './routes/journal.js'
import { createLibraryRoutes } from './routes/library.js'
import { createNoteRoutes } from './routes/notes.js'
import { createNoticeLogRoutes } from './routes/notices.js'
import { createOcrRoutes } from './routes/ocr.js'
import { createPagePositionRoutes } from './routes/page-position.js'
import { createPdfRoutes, createVendorRoute } from './routes/pdf.js'
import { createQuestionRoutes } from './routes/questions.js'
import { createReaderSearchRoutes } from './routes/reader-search.js'
import { createRevealRoutes } from './routes/reveal.js'
import { createRouteTable } from './routes/router.js'
import { createSessionRoutes } from './routes/sessions.js'
import { createStorageRoutes } from './routes/storage.js'
import { createTrashRoutes } from './routes/trash.js'
import { createTranslationRoutes } from './routes/translation.js'

/** Route prefix owned by this plugin; the contract lives in `contracts.js`. */
export { PREFIX }

/** Tool helpers other Host modules and the tests import from here. */
export { dependencyHint, runTool, toolOutput }

/**
 * Build the prefix handler for the plugin's routes.
 * @param {object} config - resolved paths and behaviour (the profile's library is the fallback).
 * @param {object} [options] - host capabilities the routes expose.
 * @returns {(request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse) => Promise<void>} the handler.
 */
export function createHandler(config, options = {}) {
  const context = createRouteContext(config, options)
  const router = createRouteTable()
  router.add(createSessionRoutes(context))
  router.add(createAddonRoutes(context))
  router.add(createStorageRoutes(context))
  router.add(createBackupRoutes(context))
  router.add(createImportSnapshotRoutes(context))
  router.add(createRevealRoutes(context))
  router.add(createDuplicateRoutes(context))
  router.add(createEnvironmentRoutes(context))
  router.add(createGeneralRoutes(context))
  router.add(createBootstrapRoutes(context))
  router.add(createCoverRoutes(context))
  router.add(createChapterRoutes(context))
  router.add(createOcrRoutes(context))
  router.add(createTranslationRoutes(context))
  router.add(createBookmarkRoutes(context))
  router.add(createPagePositionRoutes(context))
  router.add(createQuestionRoutes(context))
  router.add(createReaderSearchRoutes(context))
  router.add(createConceptRoutes(context))
  router.add(createJournalRoutes(context))
  router.add(createBlankRoutes(context))
  router.add(createBookIdentityRoutes(context))
  router.add(createNoteRoutes(context))
  router.add(createNoticeLogRoutes(context))
  router.add(createAnnotationRoutes(context))
  router.add(createExportRoutes(context))
  router.add(createExportPackageRoutes(context))
  router.add(createTrashRoutes(context))
  router.add(createImportRoutes(context))
  router.add(createLibraryRoutes(context))
  router.add(createAttachmentRoutes(context))
  router.add(createArtifactRoutes(context))
  router.add(createPdfRoutes(context))
  router.addPrefix(`${PREFIX}/vendor/`, createVendorRoute(context).handler)

  return async function handle(request, response) {
    try {
      // DSH's trust fence: Host/Origin validation and browser authentication.
      // The loopback check below is defence-in-depth, not the authentication.
      if (typeof context.options.requestRejection === 'function') {
        const rejection = context.options.requestRejection(request)
        if (rejection !== undefined) {
          response.statusCode = rejection
          response.end()
          return
        }
      }
      if (!isLoopback(request)) {
        fail(response, 403, 'forbidden', '只接受本机请求')
        return
      }
      const url = new URL(request.url ?? '/', 'http://localhost')
      const path = url.pathname.replace(/\/+$/, '')

      // Features that need a catalog stop at a clear 409 instead of inventing a
      // default library. Library management, settings, static assets and session
      // bookkeeping remain available so the user can add the first library.
      if (!isLibraryFreePath(path)
        && (context.libraries === undefined || (await context.libraries.active()) === null)) {
        fail(response, 409, 'no-library', '还没有书库，请先在书库页添加一个')
        return
      }

      // The translation cache moved from the plugin data folder into the library
      // (DEC-0014 §5). Every route that reads or writes it waits for the one-time
      // migration first, so the new folder is never read half-migrated.
      if (needsTranslationCache(path)) await context.ensureTranslationCache()

      const matchedRoute = router.match(path)
      if (matchedRoute !== undefined) {
        await matchedRoute(request, response, url)
        return
      }
      const matchedPrefix = router.matchPrefix(path)
      if (matchedPrefix !== undefined) {
        await matchedPrefix(request, response, url)
        return
      }

      fail(response, 404, 'not-found', `没有这个接口：${path}`)
    } catch (error) {
      fail(response, 500, 'internal', String(error && error.message ? error.message : error))
    }
  }
}
