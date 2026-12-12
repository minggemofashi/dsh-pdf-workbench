/**
 * Storage usage and retention / cleanup: what takes the space, and the
 * explicit clean / prune buttons that give it back. Reading the report is
 * always safe; nothing is removed until one of the buttons asks for it.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/storage
 */
import { dirname } from 'node:path'

import { listJobs } from '../exports.js'
import { cleanTemporary, measureStorage, pruneAttachmentCache, pruneStaleJobs, pruneTranslationIdle, pruneTrash } from '../storage.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { PREFIX } from '../contracts.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createStorageRoutes(context) {
  const { config, libraries, requireLibrary, mutationBody } = context

  return [
      // Settings → 数据 shows where the space went. Reading is always safe and
      // costs nothing at startup: the panel asks when it opens (DEC-0014 §4).
    {
      path: `${PREFIX}/storage`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        try {
          const listed = libraries === undefined ? { items: [] } : await libraries.list().catch(() => ({ items: [] }))
          const report = await measureStorage({
            dataDir: config.dataDir,
            libraries: Array.isArray(listed.items) ? listed.items : [],
          })
          sendJson(response, 200, { ok: true, ...report })
        } catch (error) {
          fail(response, 500, 'storage-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // Only what an interrupted run left behind: upload scratch, stale stage
      // packages and a half-packed staging tree. A running packing job owns its
      // staging tree, so nothing under `backup/` is touched while one runs.
    {
      path: `${PREFIX}/storage/clean`,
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
          const busy = listJobs().some(job => job.status === 'running')
          const result = await cleanTemporary({ dataDir: config.dataDir, busy })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'storage-clean-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // Retention is a button, not a timer: the four windows below only ever run
      // because the user pressed one, and each one is explicit about its target.
    {
      path: `${PREFIX}/storage/prune`,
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
        const target = record.target === 'trash' || record.target === 'translation' || record.target === 'jobs' || record.target === 'imageCache'
          ? record.target
          : ''
        const days = Math.max(1, Math.min(3650, Math.round(Number(record.days) || 90)))
        if (target === '') {
          fail(response, 400, 'bad-target', '未知的清理目标')
          return
        }
        try {
          let result = { removed: 0, bytes: 0 }
          if (target === 'imageCache') {
            // DSH's request-image cache: rebuildable, so it needs no library and
            // no confirmation beyond the button that called it.
            result = await pruneAttachmentCache({ home: dirname(config.dataDir), days })
          } else if (target === 'jobs') {
            result = await pruneStaleJobs({ dataDir: config.dataDir, days })
          } else if (target === 'translation') {
            const listed = libraries === undefined ? { items: [] } : await libraries.list().catch(() => ({ items: [] }))
            result = await pruneTranslationIdle({
              libraries: Array.isArray(listed.items) ? listed.items : [],
              days,
            })
          } else {
            const library = await requireLibrary(response)
            if (library === null) return
            result = await pruneTrash({ library, days })
          }
          sendJson(response, 200, { ok: true, target, days, ...result })
        } catch (error) {
          fail(response, 500, 'storage-prune-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
