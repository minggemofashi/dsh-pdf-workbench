/**
 * Content-duplicate report: which files in the library hold the same bytes.
 * Read-only by design: the PDFs belong to the user, so the panel only tells
 * them which files are the same.
 *
 * Moved out of `routes/storage.js` in P2-1 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/duplicates
 */
import { PREFIX } from '../contracts.js'
import { fail, sendJson } from '../http.js'
import { scanDuplicates } from '../storage.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createDuplicateRoutes(context) {
  const { requireLibrary } = context

  return [
    {
      path: `${PREFIX}/duplicates`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const library = await requireLibrary(response)
        if (library === null) return
        try {
          sendJson(response, 200, { ok: true, ...(await scanDuplicates({ library })) })
        } catch (error) {
          fail(response, 500, 'duplicates-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
