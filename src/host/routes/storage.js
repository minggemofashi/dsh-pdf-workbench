/**
 * Storage, backups and produced exports: what takes the space, what can be
 * cleaned, backup / restore, the duplicate scan, and the ZIP products (library
 * data, PDF pack).
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/storage
 */
import { readFile, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import { createBackup, importBackup, readBackup } from '../backup.js'
import { PLUGIN_VERSION } from '../config.js'
import { isExportName, listExports, listJobs, revealDirectory, revealInFileManager, startExportJob } from '../exports.js'
import { fail, isSameOrigin, sendBytes, sendJson } from '../http.js'
import { listImportSnapshots, restoreImportSnapshot } from '../import-snapshots.js'
import { exportLibrary, exportPdfPack } from '../library-export.js'
import { cleanTemporary, measureStorage, pruneAttachmentCache, pruneStaleJobs, pruneTranslationIdle, pruneTrash, scanDuplicates } from '../storage.js'
import { PREFIX } from '../contracts.js'
import { backupSummary } from './shared.js'

/**
 * @param {object} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createStorageRoutes(context) {
  const { config, options, libraries, activeLibrary, requireLibrary, mutationBody, invalidateCatalog } = context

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
        const record = body !== null && typeof body === 'object' ? body : {}
        const action = typeof record.action === 'string' ? record.action : ''
        try {
          if (action === 'create' || action === 'create-async') {
            const source = record.include !== null && typeof record.include === 'object' ? record.include : {}
            const include = {
              sessions: source.sessions !== false,
              workspace: source.workspace !== false,
              pluginState: source.pluginState !== false,
              libraryData: source.libraryData !== false,
              settings: source.settings === true,
              fonts: source.fonts === true,
              projcache: source.projcache === true,
            }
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
                settings: include.settings && record.settings !== null && typeof record.settings === 'object' ? record.settings : undefined,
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
            const roots = record.libraryRoots !== null && typeof record.libraryRoots === 'object' ? record.libraryRoots : {}
            const report = await importBackup({
              archivePath: source,
              dataDir: config.dataDir,
              libraryRoots: Object.fromEntries(Object.entries(roots).filter(([, value]) => typeof value === 'string' && value !== '')),
              strategy: typeof record.strategy === 'string' ? record.strategy : 'merge',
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
        const record = body !== null && typeof body === 'object' ? body : {}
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
        const record = body !== null && typeof body === 'object' ? body : {}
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
      // Content-duplicate report. Read-only by design: the PDFs belong to the
      // user, so the panel only tells them which files are the same.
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
