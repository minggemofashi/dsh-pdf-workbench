/**
 * Packaged exports: the packing history, deleting one package, the library ZIP
 * and the PDF pack ZIP.
 *
 * Moved out of `routes/storage.js` in P2-1 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/export-packages
 */
import { rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

import { isExportName, listExports, listJobs, startExportJob } from '../exports.js'
import { exportLibrary, exportPdfPack } from '../library-export.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { PREFIX } from '../contracts.js'

/**
 * @param {object} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createExportPackageRoutes(context) {
  const { config, requireLibrary, mutationBody } = context

  return [
    {
      path: `${PREFIX}/exports`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        sendJson(response, 200, {
          ok: true,
          items: await listExports(config.dataDir),
          jobs: listJobs(),
        })
        return
      },
    },
      // The user asked for a way off the packing history: a package is only a
      // file in `backup/`, so deleting removes exactly that one file and the
      // record disappears with it (the history is a directory scan).
    {
      path: `${PREFIX}/exports/delete`,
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
        const record = body !== null && typeof body === 'object' ? body : {}
        const name = typeof record.name === 'string' ? record.name : ''
        if (!isExportName(name)) {
          fail(response, 400, 'invalid-name', '不是插件的打包文件')
          return
        }
        const file = join(config.dataDir, 'backup', name)
        const info = await stat(file).catch(() => null)
        if (info === null || !info.isFile()) {
          fail(response, 404, 'missing-file', '找不到这个打包文件')
          return
        }
        try {
          await rm(file, { force: true })
          sendJson(response, 200, { ok: true })
        } catch (error) {
          fail(response, 500, 'export-delete-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/library-export`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const library = await requireLibrary(response)
        if (library === null) return
        const runExport = () => exportLibrary({
          library,
          dataDir: config.dataDir,
          includeArtifacts: record.includeArtifacts === true,
        })
        if (record.async === true) {
          try {
            sendJson(response, 200, { ok: true, job: startExportJob('library-export', runExport) })
          } catch (error) {
            fail(response, 409, 'busy', String(error && error.message ? error.message : error))
          }
          return
        }
        try {
          const result = await runExport()
          sendJson(response, 200, {
            ok: true,
            ...result,
            download: `${PREFIX}/backup/file?name=${encodeURIComponent(result.name)}`,
          })
        } catch (error) {
          fail(response, 500, 'library-export-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/pdf-export`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const library = await requireLibrary(response)
        if (library === null) return
        const runExport = () => exportPdfPack({
          library,
          dataDir: config.dataDir,
          scope: record.scope === 'fragments' || record.scope === 'whole' ? record.scope : 'both',
        })
        if (record.async === true) {
          try {
            sendJson(response, 200, { ok: true, job: startExportJob('pdf-pack', runExport) })
          } catch (error) {
            fail(response, 409, 'busy', String(error && error.message ? error.message : error))
          }
          return
        }
        try {
          const result = await runExport()
          sendJson(response, 200, { ok: true, ...result, download: `${PREFIX}/backup/file?name=${encodeURIComponent(result.name)}` })
        } catch (error) {
          fail(response, 500, 'pdf-export-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
