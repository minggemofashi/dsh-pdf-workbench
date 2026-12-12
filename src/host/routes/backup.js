/**
 * Migration packages: create one (synchronously or as a job), inspect a
 * package, import it, list the browser settings one imported, and download a
 * package.
 *
 * Moved out of `routes/storage.js` in P2-1 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/backup
 */
import { readFile, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { createBackup, importBackup, readBackup } from '../backup.js'
import { PLUGIN_VERSION } from '../config.js'
import { isExportName, startExportJob } from '../exports.js'
import { fail, sendBytes, sendJson } from '../http.js'
import { PREFIX } from '../contracts.js'
import { backupSummary, bodyRecord, optionalRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createBackupRoutes(context) {
  const { config, libraries, activeLibrary, mutationBody } = context

  return [
    {
      path: `${PREFIX}/backup`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        // Browser settings are a portable JSON blob; the old 16 KB cap rejected a
        // profile once it carried a few preference keys and killed the socket
        // (the page showed net::ERR_UNEXPECTED instead of a readable error).
        const body = await mutationBody(request, response, 16 * 1024 * 1024)
        if (body === undefined) return
        const record = bodyRecord(body)
        const action = typeof record.action === 'string' ? record.action : ''
        try {
          if (action === 'create' || action === 'create-async') {
            const source = optionalRecord(record.include) ?? {}
            const include = {
              sessions: source.sessions !== false,
              workspace: source.workspace !== false,
              pluginState: source.pluginState !== false,
              libraryData: source.libraryData !== false,
              settings: source.settings === true,
              fonts: source.fonts === true,
              projcache: source.projcache === true,
            }
            const settings = include.settings && record.settings !== null && typeof record.settings === 'object'
              ? bodyRecord(record.settings)
              : undefined
            const runCreate = async () => {
              let list = []
              if (libraries !== undefined && typeof libraries.list === 'function') {
                // `list()` returns `{ items, activeId }`, not an array; reading it
                // as one made `list` empty and the package carried no library at
                // all. Paths travel read-only so `collectBackup` copies artifacts
                // and `索引.json` from where `libraries.json` says they are.
                const listed = await libraries.list().catch(() => ({ items: [] }))
                list = (Array.isArray(listed.items) ? listed.items : []).map(row => ({
                  id: row.id,
                  name: row.name,
                  libraryDir: row.libraryDir,
                  artifactDir: row.artifactDir,
                  coverDir: row.coverDir,
                  indexPath: row.indexPath,
                }))
              } else {
                const active = await activeLibrary()
                list = [{ id: active.id, name: active.name, libraryDir: active.libraryDir }]
              }
              return createBackup({
                dataDir: config.dataDir,
                libraries: list,
                include,
                settings,
                pluginVersion: PLUGIN_VERSION,
                machine: { platform: process.platform, oldHome: process.env.USERPROFILE ?? process.env.HOME ?? '' },
              })
            }
            if (action === 'create-async') {
              // A real profile's sessions make packing take long enough that a
              // synchronous request can be cut by the transport; return the job
              // and let the settings page poll `GET /exports`.
              try {
                sendJson(response, 200, { ok: true, job: startExportJob('backup', runCreate) })
              } catch (error) {
                fail(response, 409, 'busy', String(error && error.message ? error.message : error))
              }
              return
            }
            const backup = await runCreate()
            sendJson(response, 200, {
              ok: true,
              name: backup.name,
              bytes: backup.bytes,
              files: backup.files,
              included: backup.manifest.included,
              download: `${PREFIX}/backup/file?name=${encodeURIComponent(backup.name)}`,
            })
            return
          }
          if (action === 'inspect') {
            const source = typeof record.path === 'string' ? record.path : ''
            if (source === '') {
              fail(response, 400, 'invalid-path', '请选择迁移包文件')
              return
            }
            const verified = await readBackup(source)
            sendJson(response, 200, { ok: true, manifest: backupSummary(verified) })
            return
          }
          if (action === 'import') {
            const source = typeof record.path === 'string' ? record.path : ''
            if (source === '') {
              fail(response, 400, 'invalid-path', '请选择迁移包文件')
              return
            }
            const roots = optionalRecord(record.libraryRoots) ?? {}
            const libraryRoots = /** @type {Record<string, string>} */ (Object.fromEntries(
              Object.entries(roots).filter(([, value]) => typeof value === 'string' && value !== ''),
            ))
            const strategy = /** @type {'merge' | 'overwrite' | 'skip'} */ (
              typeof record.strategy === 'string' ? record.strategy : 'merge'
            )
            const report = await importBackup({
              archivePath: source,
              dataDir: config.dataDir,
              libraryRoots,
              strategy,
            })
            // An uploaded package lives in tmp/ only until its import finishes.
            if (/^import-[0-9a-f-]+\.zip$/.test(basename(source)) && source.startsWith(join(config.dataDir, 'tmp'))) {
              await rm(source, { force: true }).catch(() => {})
            }
            sendJson(response, 200, { ok: true, report })
            return
          }
          fail(response, 400, 'unknown-action', `未知的迁移操作：${action}`)
        } catch (error) {
          const message = String(error && error.message ? error.message : error)
          fail(response, 500, 'backup-failed', message)
        }
        return
      },
    },
    {
      path: `${PREFIX}/backup/settings`,
      async handler(request, response, url) {
        try {
          const raw = await readFile(join(config.dataDir, 'backup', 'imported-settings.json'), 'utf8')
          const parsed = JSON.parse(raw)
          sendJson(response, 200, { ok: true, settings: parsed !== null && typeof parsed === 'object' ? parsed : {} })
        } catch {
          fail(response, 404, 'missing-settings', '没有导入的浏览器设置')
        }
        return
      },
    },
    {
      path: `${PREFIX}/backup/file`,
      async handler(request, response, url) {
        const name = url.searchParams.get('name') ?? ''
        if (!isExportName(name)) {
          fail(response, 400, 'invalid-name', '迁移包名称不合法')
          return
        }
        try {
          const bytes = await readFile(join(config.dataDir, 'backup', name))
          sendBytes(response, 200, bytes, 'application/zip', `attachment; filename="${name}"`)
        } catch {
          fail(response, 404, 'missing-file', '找不到这个迁移包')
        }
        return
      },
    },
  ]
}
