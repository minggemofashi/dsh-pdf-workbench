/**
 * File-manager reveal: open one packed export file or one library folder in
 * the OS file manager.
 *
 * Moved out of `routes/storage.js` in P2-1 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/reveal
 */
import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import { isExportName, revealDirectory, revealInFileManager } from '../exports.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { PREFIX } from '../contracts.js'

/**
 * @param {object} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createRevealRoutes(context) {
  const { config, options, libraries, requireLibrary, mutationBody } = context

  return [
    {
      path: `${PREFIX}/reveal`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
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
          fail(response, 404, 'missing-file', '找不到这个文件')
          return
        }
        try {
          const reveal = typeof options.revealFile === 'function' ? options.revealFile : revealInFileManager
          reveal(file)
          sendJson(response, 200, { ok: true })
        } catch (error) {
          fail(response, 500, 'reveal-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
      // Opens one library's folder in the OS file manager. The card already
      // shows the path; this saves the user from copying it into Explorer.
    {
      path: `${PREFIX}/library/reveal`,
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
        const wanted = typeof record.library === 'string' ? record.library : ''
        const library = await requireLibrary(response)
        if (library === null) return
        let target = library
        if (wanted !== '' && libraries !== undefined) {
          const listed = await libraries.list().catch(() => ({ items: [] }))
          const found = (Array.isArray(listed.items) ? listed.items : [])
            .find(item => item !== null && typeof item === 'object' && item.id === wanted)
          if (found !== undefined && typeof found.libraryDir === 'string' && found.libraryDir !== '') target = found
        }
        try {
          const reveal = typeof options.revealDirectory === 'function' ? options.revealDirectory : revealDirectory
          reveal(target.libraryDir)
          sendJson(response, 200, { ok: true, path: target.libraryDir })
        } catch (error) {
          fail(response, 500, 'reveal-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
