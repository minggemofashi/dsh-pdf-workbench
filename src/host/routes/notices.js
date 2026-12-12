/**
 * The reader's failure log: read the recent failures, append one.
 *
 * The reader shows a failure on a bar the user can close. Closing is not the
 * same as forgetting: the bar disappears, the row stays here so the failure can
 * be reproduced or reported. It lives in the plugin data directory next to the
 * other rebuildable files, so 「清理不重要缓存」 removes it too.
 *
 * Moved out of the reader's own storage because the browser half owns no
 * filesystem access; the route is library-free (the settings page opens before
 * a library exists).
 *
 * @module dsh-pdf-workbench/routes/notices
 */
import { PREFIX } from '../contracts.js'
import { fail, isSameOrigin, readJson, sendJson } from '../http.js'
import { appendNotice, readNotices } from '../notices.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createNoticeLogRoutes(context) {
  const { config } = context

  return [
    {
      path: `${PREFIX}/notices`,
      async handler(request, response, url) {
        if (request.method !== 'GET' && request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET 或 POST')
          return
        }
        if (request.method === 'POST' && !isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        try {
          if (request.method === 'GET') {
            const { notices } = await readNotices(config.dataDir)
            sendJson(response, 200, { ok: true, notices })
            return
          }
          const body = await readJson(request)
          const { notices } = await appendNotice(config.dataDir, body)
          sendJson(response, 200, { ok: true, notices })
        } catch (error) {
          fail(response, 500, 'notices-failed', String(error && error.message ? error.message : error))
        }
      },
    },
  ]
}
