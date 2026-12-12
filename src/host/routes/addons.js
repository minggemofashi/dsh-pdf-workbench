/**
 * Optional companion bundles: list what can be installed and install one.
 *
 * The browser sends only a table key (`study-clock` / `math-figure`); the Host
 * resolves the directory shipped beside this plugin. This is deliberately not a
 * general package installer — the DSH Plugin Manager owns that.
 *
 * @module dsh-pdf-workbench/routes/addons
 */
import { fail, isSameOrigin, sendJson } from '../http.js'
import { PREFIX } from '../contracts.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createAddonRoutes(context) {
  const { options, mutationBody } = context

  /** The service, or undefined when the host half did not provide one. */
  const service = () => options.addons

  return [
    {
      path: `${PREFIX}/addons`,
      async handler(request, response) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const addons = service()
        if (addons === undefined) {
          fail(response, 503, 'unavailable', '附属功能服务不可用')
          return
        }
        try {
          sendJson(response, 200, { ok: true, items: await addons.list() })
        } catch (error) {
          fail(response, 500, 'addon-list-failed', String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/addons/install`,
      async handler(request, response) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const addons = service()
        if (addons === undefined) {
          fail(response, 503, 'unavailable', '附属功能服务不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        const key = typeof record.key === 'string' ? record.key : ''
        try {
          const installed = await addons.install(key)
          sendJson(response, 200, { ok: true, ...installed })
        } catch (error) {
          const code = error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : 'addon-install-failed'
          const status = code === 'unknown-addon' ? 400 : code === 'installer-unavailable' ? 503 : 502
          fail(response, status, code, String(error && error.message ? error.message : error))
        }
      },
    },
  ]
}
