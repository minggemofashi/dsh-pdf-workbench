/**
 * In-reader full-text search over text the chapter already has. It is a plain
 * local read: no model, no OCR start, no network. A usable OCR sidecar wins;
 * otherwise the cached native text layer is searched. Directory/bookmark
 * matches are merged by the drawer on the client from data it already has.
 *
 * @module dsh-pdf-workbench/routes/reader-search
 */
import { stat } from 'node:fs/promises'

import { readChapterText } from '../chapter-text.js'
import { PREFIX } from '../contracts.js'
import { fail, sendJson } from '../http.js'
import { findInPages, parsePageText } from '../text-tool.js'
import { ocrTranslationReference } from './translation.js'

const MAX_QUERY = 120
const MAX_HITS = 50

/**
 * @param {import('./context.js').RouteContext} context - route context built by routes.js.
 * @returns {{ path: string, handler: Function }[]} read-only reader search route.
 */
export function createReaderSearchRoutes(context) {
  const { activeLibrary, chapterFromQuery, chapterPdf, options } = context
  const vault = options !== null && options !== undefined && options.ocrVault !== null && typeof options.ocrVault === 'object'
    ? options.ocrVault
    : null

  return [
    {
      path: `${PREFIX}/reader-search`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (match.ok !== true) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const query = (url.searchParams.get('q') ?? '').trim()
        if (query === '') {
          sendJson(response, 200, { ok: true, query: '', source: 'none', pages: 0, hits: [] })
          return
        }
        if (query.length > MAX_QUERY) {
          fail(response, 400, 'query-too-long', `搜索词太长（最多 ${MAX_QUERY} 个字符）`)
          return
        }
        try {
          const library = await activeLibrary()
          const book = match.book.id
          const code = match.chapter.code
          const source = await chapterPdf(library, book, code).catch(() => null)
          let pages = new Map()
          let provider = 'none'
          if (source !== null) {
            const info = await stat(source).catch(() => null)
            if (info !== null) {
              try {
                const ocr = await ocrTranslationReference(
                  library.libraryDir, book, code,
                  { size: info.size, mtimeMs: Math.round(info.mtimeMs) }, source, vault,
                )
                if (ocr.size > 0) {
                  pages = ocr
                  provider = 'ocr'
                }
              } catch {
                // A damaged OCR cache falls through to the native text layer.
              }
            }
          }
          if (provider === 'none') {
            const text = await readChapterText(library.libraryDir, book, code).catch(() => null)
            const native = parsePageText(text ?? '')
            if (native.size > 0) {
              pages = native
              provider = 'native'
            }
          }
          sendJson(response, 200, {
            ok: true, query, source: provider, pages: pages.size, hits: findInPages(pages, query, MAX_HITS),
          })
        } catch (error) {
          fail(response, 500, 'reader-search-failed', String(error && error.message ? error.message : error))
        }
      },
    },
  ]
}
