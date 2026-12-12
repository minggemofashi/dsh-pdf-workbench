/**
 * Attachments: the file list, one attachment's bytes, the upload that also
 * converts a PPT, and the removal.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/attachments
 */
import { randomUUID } from 'node:crypto'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'

import { resolveChapter } from '../artifacts.js'
import { addAttachment, attachmentsDir, listAttachments, MAX_ATTACHMENT_BYTES, removeAttachment, safeAttachmentName } from '../stores/attachments.js'
import { fail, isSameOrigin, readJson, sendBytes, sendJson } from '../http.js'
import { convertPptToPdf, isPptPath, pdfNameForPpt } from '../ppt.js'
import { PREFIX } from '../contracts.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createAttachmentRoutes(context) {
  const { catalog, chapterFromQuery, activeLibrary, mutationBody } = context

  return [
    {
      path: `${PREFIX}/attachments/file`,
      async handler(request, response, url) {
        const match = await chapterFromQuery(url)
        if (match.ok !== true) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const name = safeAttachmentName(url.searchParams.get('name') ?? '')
        if (name === 'manifest.json') {
          fail(response, 404, 'missing-file', '找不到这个附件')
          return
        }
        const library = await activeLibrary()
        const dir = attachmentsDir(library.libraryDir, match.book.id, match.chapter.code)
        try {
          const body = await readFile(join(dir, name))
          const extension = extname(name).slice(1).toLowerCase()
          const type = extension === 'pdf'
            ? 'application/pdf'
            : extension === 'png' ? 'image/png'
              : extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg'
                : extension === 'webp' ? 'image/webp'
                  : extension === 'gif' ? 'image/gif'
                    : extension === 'bmp' ? 'image/bmp'
                      : 'application/octet-stream'
          sendBytes(response, 200, body, type, `inline; filename*=UTF-8''${encodeURIComponent(name)}`)
        } catch {
          fail(response, 404, 'missing-file', '找不到这个附件')
        }
        return
      },
    },
    {
      path: `${PREFIX}/attachments`,
      async handler(request, response, url) {
        if (request.method === 'GET') {
          const match = await chapterFromQuery(url)
          if (match.ok !== true) {
            fail(response, match.status, match.code, match.message)
            return
          }
          const library = await activeLibrary()
          sendJson(response, 200, { ok: true, ...(await listAttachments(library.libraryDir, match.book.id, match.chapter.code)) })
          return
        }
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET 或 POST')
          return
        }
        // An upload is a base64 file body: the default 16 KB JSON limit would
        // reject every real attachment before it reached the size check.
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        /** @type {import('./shared.js').RouteBody} */
        let body
        try {
          body = bodyRecord(await readJson(request, 80 * 1024 * 1024))
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        if (body === undefined) return
        const record = body
        const match = resolveChapter(await catalog(), record.book, String(record.code ?? '').toLowerCase())
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        try {
          const library = await activeLibrary()
          let sourcePath = typeof record.path === 'string' ? record.path : ''
          let cleanup = null
          if (sourcePath === '' && typeof record.data === 'string' && record.data !== '') {
            // Browser upload: decode into a temp file, then reuse the copy-in
            // path so naming, limits and the manifest behave identically.
            const bytes = Buffer.from(record.data, 'base64')
            if (bytes.length > MAX_ATTACHMENT_BYTES) {
              fail(response, 413, 'too-large', '附件超过 50 MB')
              return
            }
            cleanup = join(tmpdir(), `pdfdesk-upload-${randomUUID()}${extname(String(record.name ?? '')).toLowerCase()}`)
            await writeFile(cleanup, bytes)
            sourcePath = cleanup
          }
          try {
            let storedPath = sourcePath
            let pdfPath = null
            const originalName = typeof record.name === 'string' && record.name !== '' ? record.name : sourcePath
            if (isPptPath(originalName)) {
              pdfPath = join(tmpdir(), `pdfdesk-ppt-${randomUUID()}.pdf`)
              await convertPptToPdf({ source: sourcePath, outPath: pdfPath })
              storedPath = pdfPath
            }
            try {
              const item = await addAttachment({
                libraryDir: library.libraryDir,
                book: match.book.id,
                code: match.chapter.code,
                sourcePath: storedPath,
                name: pdfPath === null ? (typeof record.name === 'string' ? record.name : undefined) : pdfNameForPpt(originalName),
              })
              sendJson(response, 200, { ok: true, item })
            } finally {
              if (pdfPath !== null) await unlink(pdfPath).catch(() => {})
            }
          } finally {
            if (cleanup !== null) await unlink(cleanup).catch(() => {})
          }
        } catch (error) {
          const reason = error !== null && error !== undefined ? error.code : ''
          if (reason === 'no-converter') {
            fail(response, 503, 'no-converter', String(error.message ?? '没有可用的 PPT 转换器'))
            return
          }
          fail(
            response,
            reason === 'too-large' ? 413 : reason === 'bad-type' || reason === 'not-file' ? 400 : 500,
            reason === 'too-large' ? 'too-large' : reason === 'bad-type' ? 'bad-type' : 'attachment-add-failed',
            String(error && error.message ? error.message : error)
          )
        }
        return
      },
    },
    {
      path: `${PREFIX}/attachments/remove`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        const match = resolveChapter(
          await catalog(),
          typeof record.book === 'string' ? record.book : '',
          typeof record.code === 'string' ? record.code.toLowerCase() : '',
        )
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        try {
          const library = await activeLibrary()
          const result = await removeAttachment({
            libraryDir: library.libraryDir,
            book: match.book.id,
            code: match.chapter.code,
            name: typeof record.name === 'string' ? record.name : '',
          })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'attachment-remove-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
