/**
 * The library itself: shelves, the main-shelf order, the library list (add /
 * switch / remove) and the one-click reading-toolkit install.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change, except for
 * one mechanical substitution: the three "forget the cached library id" lines
 * became `invalidateCatalog()`, which the next `catalog()` call treats the same
 * way (it rescans) and keeps the cache state inside `routes.js`.
 *
 * @module dsh-pdf-workbench/routes/library
 */
import { fail, sendJson } from '../http.js'
import { commitReorder } from '../reorder.js'
import { PREFIX } from '../contracts.js'

/**
 * @param {object} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createLibraryRoutes(context) {
  const { options, libraries, requireLibrary, invalidateCatalog, activeLibrary, mutationBody } = context

  return [
    {
      path: `${PREFIX}/shelves`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (options.shelves === undefined) {
          fail(response, 503, 'unavailable', '书架分组存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const library = await activeLibrary()
        try {
          const saved = await options.shelves.put(library.id, body)
          sendJson(response, 200, { ok: true, ...saved })
        } catch (error) {
          fail(response, 400, 'invalid-shelves', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/reorder`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (options.shelves === undefined) {
          fail(response, 503, 'unavailable', '书架分组存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        if (body === null || typeof body !== 'object' || body.groups === null || typeof body.groups !== 'object'
          || !Array.isArray(body.groups.hidden) || !Array.isArray(body.groups.shelves) || !Array.isArray(body.main)) {
          fail(response, 400, 'invalid-order', '重排请求需要 groups 与 main')
          return
        }
        const library = await requireLibrary(response)
        if (library === null) return
        try {
          const result = await commitReorder({
            shelves: options.shelves,
            indexPath: library.indexPath,
            libraryId: library.id,
            groups: body.groups,
            main: body.main,
          })
          invalidateCatalog()
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 400, 'reorder-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/libraries`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        if (libraries === undefined) {
          fail(response, 503, 'unavailable', '书库存储不可用')
          return
        }
        sendJson(response, 200, { ok: true, ...(await libraries.list()) })
        return
      },
    },
    {
      path: `${PREFIX}/libraries/add`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (libraries === undefined) {
          fail(response, 503, 'unavailable', '书库存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        try {
          const library = await libraries.add({
            libraryDir: typeof record.libraryDir === 'string' ? record.libraryDir : '',
            name: typeof record.name === 'string' ? record.name : '',
          })
          invalidateCatalog()
          sendJson(response, 200, { ok: true, library, ...(await libraries.list()) })
        } catch (error) {
          fail(response, 400, 'invalid-library', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/libraries/active`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (libraries === undefined) {
          fail(response, 503, 'unavailable', '书库存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const changed = typeof record.id === 'string' && await libraries.setActive(record.id)
        if (!changed) {
          fail(response, 404, 'unknown-library', '没有这个书库')
          return
        }
        invalidateCatalog()
        sendJson(response, 200, { ok: true, ...(await libraries.list()) })
        return
      },
    },
    {
      path: `${PREFIX}/libraries/remove`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (libraries === undefined) {
          fail(response, 503, 'unavailable', '书库存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        if (typeof record.id === 'string') await libraries.remove(record.id)
        invalidateCatalog()
        sendJson(response, 200, { ok: true, ...(await libraries.list()) })
        return
      },
    },
    {
      path: `${PREFIX}/toolkit/install`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (typeof options.installToolkit !== 'function') {
          fail(response, 503, 'unavailable', '工具包不可用')
          return
        }
        const library = await activeLibrary()
        try {
          const result = await options.installToolkit(library.libraryDir)
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'toolkit-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
