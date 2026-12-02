/**
 * Getting books in: the one import pipeline (PDF, Markdown/text, book ZIP,
 * migration ZIP), the staged uploads, the book wizard's inspect / apply, and
 * the bundled samples.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/imports
 */
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'

import { readBackup } from '../backup.js'
import { applyBookPack, discardStage, inspectBookPack } from '../book-wizard.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { checkArchiveFile, importArchive, importSingle, MAX_ARCHIVE_FILE_BYTES, MAX_ARCHIVE_TOTAL_BYTES, MAX_UPLOAD_BYTES, receiveUpload, RejectError } from '../imports.js'
import { renderMarkdown } from '../render.js'
import { PREFIX } from '../contracts.js'
import { backupSummary, rejectStatus } from './shared.js'

/**
 * @param {object} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createImportRoutes(context) {
  const {
    config,
    options,
    requireLibrary,
    activeLibrary,
    mutationBody,
    engineToolEnv,
    stagedPath,
    readSampleManifest,
    invalidateCatalog,
  } = context

  return [
    {
      path: `${PREFIX}/imports`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const kind = url.searchParams.get('kind') ?? ''
        const name = url.searchParams.get('name') ?? ''
        const target = url.searchParams.get('target') === 'whole' ? 'whole' : 'fragment'
        const wantedStrategy = url.searchParams.get('strategy') ?? ''
        const strategy = wantedStrategy === 'overwrite' || wantedStrategy === 'skip' ? wantedStrategy : 'merge'
        const subdir = url.searchParams.get('subdir') ?? ''
        let received = null
        try {
          if (kind === 'pdf' || kind === 'md') {
            const library = await requireLibrary(response)
            if (library === null) return
            const extension = extname(String(name)).toLowerCase()
            // A whole-book PDF over the normal ceiling is allowed only when the
            // user already accepted the "split it first" warning: the client
            // sends allowLarge=1 after the second confirmation.
            const allowLarge = kind === 'pdf' && url.searchParams.get('allowLarge') === '1'
            const uploadLimit = allowLarge ? MAX_ARCHIVE_FILE_BYTES : MAX_UPLOAD_BYTES
            received = await receiveUpload(request, {
              dataDir: config.dataDir,
              limit: uploadLimit,
              extension: kind === 'pdf' ? '.pdf' : (['.md', '.markdown', '.txt'].includes(extension) ? extension : ''),
            })
            const report = await importSingle({
              targetDir: join(library.libraryDir, '整本'),
              dataDir: config.dataDir,
              name,
              kind,
              sourcePath: received.path,
              maxBytes: uploadLimit,
              render: options.md2texScript === undefined
                ? undefined
                : (source, out) => renderMarkdown(options.md2texScript, source, out, engineToolEnv(options)),
            })
            received = null
            invalidateCatalog()
            const first = report.imported[0] ?? null
            const duplicate = report.duplicates[0] ?? null
            sendJson(response, 200, {
              ok: true,
              report,
              ...(first === null ? {} : { path: first.path, pdf: first.path, bytes: first.bytes }),
              ...(first === null && duplicate !== null
                ? { path: join(report.targetDir, duplicate.existing), pdf: join(report.targetDir, duplicate.existing), bytes: 0, duplicate: true }
                : {}),
            })
            return
          }
          // Legacy surface: the pre-v1.5 workbench posted `kind=book-zip` with a
          // split-book ZIP. The current client only sends pdf / md / migration
          // (a book ZIP opens the wizard's `/imports/stage` instead), but the
          // branch stays for older pages and for the documented API shape.
          if (kind === 'book-zip') {
            const library = await requireLibrary(response)
            if (library === null) return
            if (/(^|[\\/])\.\.([\\/]|$)/.test(subdir)) {
              fail(response, 400, 'invalid-subdir', '子目录不能包含 ..')
              return
            }
            const parts = subdir.split(/[\\/]+/).filter(part => part !== '' && part !== '.' && part !== '..')
            const base = target === 'whole'
              ? join(library.libraryDir, '整本')
              : (typeof library.fragmentDir === 'string' && library.fragmentDir !== '' ? library.fragmentDir : join(library.libraryDir, '分片'))
            received = await receiveUpload(request, { dataDir: config.dataDir, limit: MAX_ARCHIVE_TOTAL_BYTES, extension: '.zip' })
            const report = await importArchive({
              archivePath: received.path,
              targetDir: parts.length === 0 ? base : join(base, ...parts),
              strategy,
            })
            invalidateCatalog()
            sendJson(response, 200, { ok: true, report })
            return
          }
          if (kind === 'migration') {
            received = await receiveUpload(request, { dataDir: config.dataDir, limit: MAX_ARCHIVE_TOTAL_BYTES, extension: '.zip' })
            await checkArchiveFile(received.path)
            const verified = await readBackup(received.path)
            const path = received.path
            const bytes = received.bytes
            // The client imports it next through /backup; that route deletes the file.
            received = null
            sendJson(response, 200, { ok: true, path, bytes, manifest: backupSummary(verified) })
            return
          }
          fail(response, 400, 'bad-kind', '未知的导入类型（kind 应为 pdf / md / book-zip / migration）')
        } catch (error) {
          const code = error instanceof RejectError ? error.code : (kind === 'migration' ? 'bad-archive' : 'import-failed')
          const status = error instanceof RejectError ? rejectStatus(code) : (kind === 'migration' ? 400 : 500)
          fail(response, status, code, String(error && error.message ? error.message : error))
        } finally {
          if (received !== null) await rm(received.path, { force: true }).catch(() => {})
        }
        return
      },
    },
      // Book-import wizard: stage each package once, inspect it, then apply the
      // ticked books. Staging keeps the raw uploads out of the request that does
      // the work, so a slow inspect cannot cut the upload short.
    {
      path: `${PREFIX}/imports/stage`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const tmpDir = join(config.dataDir, 'tmp')
        await mkdir(tmpDir, { recursive: true })
        // Two hours are plenty to finish a wizard; older stage files are dead.
        for (const name of await readdir(tmpDir).catch(() => [])) {
          if (!/^stage-[0-9a-f-]{36}\.zip$/.test(name)) continue
          const info = await stat(join(tmpDir, name)).catch(() => null)
          if (info !== null && Date.now() - info.mtimeMs > 2 * 60 * 60 * 1000) {
            await rm(join(tmpDir, name), { force: true }).catch(() => {})
          }
        }
        let received = null
        try {
          received = await receiveUpload(request, { dataDir: config.dataDir, limit: MAX_ARCHIVE_TOTAL_BYTES, extension: '.zip' })
          await checkArchiveFile(received.path)
          const token = `stage-${randomUUID()}.zip`
          await rename(received.path, join(tmpDir, token))
          received = null
          sendJson(response, 200, { ok: true, token })
        } catch (error) {
          const code = error instanceof RejectError ? error.code : 'stage-failed'
          fail(response, error instanceof RejectError ? rejectStatus(code) : 400, code, String(error && error.message ? error.message : error))
        } finally {
          if (received !== null) await rm(received.path, { force: true }).catch(() => {})
        }
        return
      },
    },
    {
      path: `${PREFIX}/book-import/inspect`,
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
        const pdfPath = stagedPath(record.pdf)
        if (pdfPath === null) {
          fail(response, 400, 'bad-package', '请先选择 PDF 包')
          return
        }
        const notesPath = record.notes === undefined || record.notes === null || record.notes === '' ? null : stagedPath(record.notes)
        if (notesPath === null && record.notes !== undefined && record.notes !== null && record.notes !== '') {
          fail(response, 400, 'bad-notes', '笔记包无效，请重新选择')
          return
        }
        if (await stat(pdfPath).catch(() => null) === null) {
          fail(response, 404, 'missing-package', 'PDF 包已过期，请重新选择')
          return
        }
        if (notesPath !== null && await stat(notesPath).catch(() => null) === null) {
          fail(response, 404, 'missing-notes', '笔记包已过期，请重新选择')
          return
        }
        try {
          const result = await inspectBookPack({
            archivePath: pdfPath,
            ...(notesPath === null ? {} : { notesPath }),
            libraryDir: library.libraryDir,
          })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 400, 'bad-package', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/book-import/apply`,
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
        const pdfPath = stagedPath(record.pdf)
        if (pdfPath === null) {
          fail(response, 400, 'bad-package', '请先选择 PDF 包')
          return
        }
        const notesPath = record.notes === undefined || record.notes === null || record.notes === '' ? null : stagedPath(record.notes)
        if (notesPath === null && record.notes !== undefined && record.notes !== null && record.notes !== '') {
          fail(response, 400, 'bad-notes', '笔记包无效，请重新选择')
          return
        }
        try {
          const result = await applyBookPack({
            archivePath: pdfPath,
            ...(notesPath === null ? {} : { notesPath }),
            libraryDir: library.libraryDir,
            selection: Array.isArray(record.books) ? record.books : [],
          })
          invalidateCatalog()
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'book-import-failed', String(error && error.message ? error.message : error))
        } finally {
          await discardStage(pdfPath)
          if (notesPath !== null) await discardStage(notesPath)
        }
        return
      },
    },
      // One version of compatibility: the old browser-upload route forwards to
      // the unified pipeline and keeps its response shape for older pages.
      // `/import` and `/library-import` were the pre-v1.5 upload routes, kept one
      // release as thin wrappers. The client has used `/imports` since v1.5 and
      // the compatibility window is over: both routes are gone in this release.
    {
      path: `${PREFIX}/samples`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const manifest = await readSampleManifest()
        if (manifest === null) {
          fail(response, 404, 'no-samples', '插件没有附带示例书')
          return
        }
        sendJson(response, 200, { ok: true, ...manifest })
        return
      },
    },
    {
      path: `${PREFIX}/samples/install`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const manifest = await readSampleManifest()
        if (manifest === null || manifest.book === undefined) {
          fail(response, 404, 'no-samples', '插件没有附带示例书')
          return
        }
        const bookId = String(manifest.book.id ?? '')
        if (!/^[^\\/:*?"<>|]{1,120}$/.test(bookId)) {
          fail(response, 400, 'bad-sample', '示例书的书 id 不合法')
          return
        }
        const library = await activeLibrary()
        const source = join(config.samplesDir, '分片', bookId)
        const target = join(library.fragmentDir, bookId)
        await mkdir(target, { recursive: true })
        let copied = 0
        let skipped = 0
        const names = Array.isArray(manifest.files) ? manifest.files : []
        for (const entry of names) {
          const name = typeof entry === 'string' ? entry : String(entry?.name ?? '')
          if (!/^[^\\/:*?"<>|]{1,200}\.pdf$/i.test(name)) continue
          // Always refresh: the bundled sample is ours, and an older copy in the
          // library (e.g. the pre-embedded-font render) must be replaced.
          try {
            await copyFile(join(source, name), join(target, name))
            copied += 1
          } catch {
            skipped += 1
          }
        }
        invalidateCatalog()
        sendJson(response, 200, { ok: true, book: bookId, dir: target, copied, skipped })
        return
      },
    },
  ]
}
