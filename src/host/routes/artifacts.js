/**
 * The produced files of a chapter: their counts, the list, and one file's text
 * for the preview pane.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/artifacts
 */
import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import { chapterArtifactDir, countArtifacts, findChapter, isFileName, listArtifacts, productsInListing, readArtifact } from '../artifacts.js'
import { revealInFileManager } from '../exports.js'
import { fail, isSameOrigin, sendJson } from '../http.js'
import { PREFIX } from '../contracts.js'
import { readProducts } from '../stores/products.js'
import { traceAndRecord } from '../trace-products.js'

/**
 * @param {object} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createArtifactRoutes(context) {
  const { catalog, chapterFromQuery, activeLibrary, options, mutationBody } = context

  return [
    {
      path: `${PREFIX}/artifact-counts`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const bookId = url.searchParams.get('book') ?? ''
        const current = await catalog()
        const book = Array.isArray(current.books) ? current.books.find(item => item.id === bookId) : undefined
        if (book === undefined) {
          fail(response, 404, 'unknown-book', `书库里没有 ${bookId}`)
          return
        }
        sendJson(response, 200, {
          ok: true,
          book: { id: book.id, title: book.title },
          counts: await countArtifacts(await activeLibrary(), book),
        })
        return
      },
    },
    {
      path: `${PREFIX}/artifacts`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const library = await activeLibrary()
        const listing = await listArtifacts(library, match.book, match.chapter)
        // Provenance rows are only meaningful while at least one format of the
        // product still exists; a deleted product must not keep a ghost group.
        const provenance = await readProducts(library.libraryDir, match.book.id, match.chapter.code)
        const products = productsInListing(provenance.products, listing.artifacts)
        sendJson(response, 200, {
          ok: true,
          book: { id: match.book.id, title: match.book.title },
          chapter: { code: match.chapter.code, title: match.chapter.title },
          dir: listing.dir,
          missing: listing.missing,
          truncated: listing.truncated,
          artifacts: listing.artifacts,
          products,
        })
        return
      },
    },
    {
      // Products written before the provenance store have no row yet. Their
      // sessions still hold the evidence (an `article_pdf` title or the output
      // path in a tool call), so the page asks for one trace pass and the result
      // is persisted like a live record.
      path: `${PREFIX}/trace-products`,
      async handler(request, response) {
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
        const match = findChapter(await catalog(), record.book, record.code)
        if (match === null) {
          fail(response, 404, 'unknown-chapter', '书库里没有这一章')
          return
        }
        const services = typeof options.sessionServices === 'function' ? options.sessionServices() : null
        const query = services !== null && services !== undefined ? services.query : undefined
        if (query === undefined || query === null || typeof query.readSession !== 'function') {
          fail(response, 503, 'session-unavailable', '会话服务尚未就绪')
          return
        }
        const sessionIds = Array.isArray(record.sessionIds)
          ? record.sessionIds.filter(id => typeof id === 'string' && id !== '').slice(0, 40)
          : []
        try {
          const library = await activeLibrary()
          const listing = await listArtifacts(library, match.book, match.chapter)
          const provenance = await readProducts(library.libraryDir, match.book.id, match.chapter.code)
          const titleOf = async id => {
            try {
              const title = await query.readTitle(id)
              return title !== null && title !== undefined && typeof title.title === 'string' ? title.title : ''
            } catch {
              return ''
            }
          }
          const result = await traceAndRecord({
            libraryDir: library.libraryDir,
            book: match.book.id,
            code: match.chapter.code,
            sessionIds,
            files: listing.artifacts,
            records: provenance.products,
            readSession: id => query.readSession(id),
            titleOf,
          })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'trace-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/artifact`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const name = url.searchParams.get('name') ?? ''
        const preview = await readArtifact(await activeLibrary(), match.book, match.chapter, name)
        if (!preview.ok) {
          const status = preview.reason === 'not-found' ? 404 : preview.reason === 'bad-name' ? 400 : 415
          const messages = {
            'bad-name': '文件名不合法',
            'not-found': `这个章里没有 ${name}`,
            'not-text': '这种文件不在页内预览里显示（PDF 阅读器还没接入）',
            binary: '看起来是二进制文件，不在页内预览里显示',
            directory: '这是一个目录，不是文件',
          }
          fail(response, status, preview.reason, messages[preview.reason] ?? '读不了这个文件')
          return
        }
        sendJson(response, 200, { ok: true, ...preview })
        return
      },
    },
    {
      // The browser names the row it shows; the Host rebuilds the path from the
      // catalog, so a reveal can only ever point at a produced file of a real
      // chapter — the same rule the listing and the preview follow.
      path: `${PREFIX}/artifact/reveal`,
      async handler(request, response) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        if (!isFileName(record.name)) {
          fail(response, 400, 'bad-name', '文件名不合法')
          return
        }
        const library = await activeLibrary()
        const match = findChapter(await catalog(), record.book, record.code)
        if (match === null) {
          fail(response, 404, 'unknown-chapter', '书库里没有这一章')
          return
        }
        const target = join(chapterArtifactDir(library, match.book.id, match.chapter.code), record.name)
        const info = await stat(target).catch(() => null)
        if (info === null || !info.isFile()) {
          fail(response, 404, 'missing-file', '文件不存在（可能已被删除）')
          return
        }
        try {
          const reveal = typeof options.revealFile === 'function' ? options.revealFile : revealInFileManager
          reveal(target)
          sendJson(response, 200, { ok: true })
        } catch (error) {
          fail(response, 500, 'reveal-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
  ]
}
