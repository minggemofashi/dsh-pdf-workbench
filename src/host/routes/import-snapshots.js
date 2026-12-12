/**
 * Migration import snapshots: list them, and put one back. A restore first
 * copies the current file aside, so the restore is itself reversible.
 *
 * Moved out of `routes/storage.js` in P2-1 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/import-snapshots
 */
import { listImportSnapshots, restoreImportSnapshot } from '../import-snapshots.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { PREFIX } from '../contracts.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createImportSnapshotRoutes(context) {
  const { config, mutationBody, invalidateCatalog } = context

  return [
    // The migration import's snapshots used to be write-only. List them and put
    // one back; a restore first copies the current file aside, so it is itself
    // reversible.
    {
      path: `${PREFIX}/import-snapshots`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        try {
          sendJson(response, 200, { ok: true, items: await listImportSnapshots(config.dataDir) })
        } catch (error) {
          fail(response, 500, 'snapshot-list-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/import-snapshots/restore`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        const name = typeof record.name === 'string' ? record.name : ''
        if (name === '') {
          fail(response, 400, 'invalid-body', '缺少快照名')
          return
        }
        try {
          const result = await restoreImportSnapshot({ dataDir: config.dataDir, name })
          if (typeof invalidateCatalog === 'function') invalidateCatalog()
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          const code = error !== null && error !== undefined && error.code !== undefined ? String(error.code) : 'snapshot-restore-failed'
          fail(response, code === 'no-targets' ? 409 : 400, code, String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
