/**
 * The PDF surface: page geometry and thumbnails for the split panel, the PDF
 * bytes the reader loads (chapter or produced file), the pdf.js vendor files,
 * and the workspace-relative reference the new-session prompt names.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change. The vendor
 * prefix route still lives in `routes.js` until the router learns prefixes.
 *
 * @module dsh-pdf-workbench/routes/pdf
 */
import { createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { chapterArtifactDir, resolveChapter } from '../artifacts.js'
import { resolveDerivedFor } from '../derived.js'
import { fail, isSameOrigin, readJson, sendBytes, sendJson, sendNotModified } from '../http.js'
import { MAX_PDF_BYTES, artifactPdfPath, chapterPdfPath } from '../pdf-source.js'
import { fileEtag, matchesEtag, sendPdfFile } from '../pdf-stream.js'
import { PREFIX } from '../contracts.js'
import { bodyRecord } from './shared.js'

/** Largest image one chat bubble may load through the local-image route. */
const LOCAL_IMAGE_MAX_BYTES = 20 * 1024 * 1024

/**
 * The media type of one image's first bytes, or '' when it is not a raster
 * image. The attachment store's object files carry no extension, so the route
 * reads the bytes instead of trusting a name.
 * @param {Buffer} bytes - the file bytes.
 * @returns {string} the media type.
 */
function localImageMediaType(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (bytes.length >= 6) {
    const head = bytes.toString('ascii', 0, 6)
    if (head === 'GIF87a' || head === 'GIF89a') return 'image/gif'
  }
  return ''
}

/**
 * Read one image the workbench itself produced. Only the DSH attachment store
 * and the math-figure cache are roots: a model-written path is untrusted input
 * and must never turn this route into an arbitrary file reader.
 * @param {{ dataDir: string }} config - resolved plugin paths.
 * @param {string} raw - the query's path.
 * @returns {Promise<{ ok: true, bytes: Buffer, mediaType: string } | { ok: false, code: string }>} the image or a refusal.
 */
async function readLocalImage(config, raw) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text === '') return { ok: false, code: 'bad-path' }
  let real
  try {
    real = await realpath(resolve(text))
  } catch {
    return { ok: false, code: 'not-found' }
  }
  const home = dirname(config.dataDir)
  const roots = [
    join(home, 'attachments', 'v1', 'objects'),
    join(home, 'math-figure', 'cache'),
  ]
  for (const root of roots) {
    let realRoot
    try {
      realRoot = await realpath(root)
    } catch {
      continue
    }
    if (real !== realRoot && !real.startsWith(`${realRoot}${sep}`)) continue
    const info = await stat(real).catch(() => null)
    if (info === null || info.isFile() !== true || info.size === 0 || info.size > LOCAL_IMAGE_MAX_BYTES) {
      return { ok: false, code: 'not-found' }
    }
    const bytes = await readFile(real)
    const mediaType = localImageMediaType(bytes)
    if (mediaType === '') return { ok: false, code: 'not-image' }
    return { ok: true, bytes, mediaType }
  }
  return { ok: false, code: 'forbidden' }
}

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createPdfRoutes(context) {
  const {
    config,
    options,
    catalog,
    chapterFromQuery,
    activeLibrary,
    THUMB_BATCH_MAX,
    THUMB_CACHE_SECONDS,
    thumbWidth,
    thumbImageFile,
    thumbSource,
    runThumbJob,
    ensureThumbRange,
  } = context

  return [
    {
      path: `${PREFIX}/local-image`,
      async handler(request, response, url) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const found = await readLocalImage(config, url.searchParams.get('path') ?? '')
        if (found.ok !== true) {
          const status = found.code === 'bad-path' ? 400
            : found.code === 'forbidden' ? 403
              : found.code === 'not-image' ? 415
                : 404
          fail(response, status, found.code, found.code === 'not-image'
            ? '这个文件不是可显示的图片'
            : '找不到这张图片')
          return
        }
        const etag = `"${createHash('sha256').update(found.bytes).digest('hex').slice(0, 16)}"`
        if (matchesEtag(request.headers['if-none-match'], etag)) {
          sendNotModified(request, response, etag, 3600)
          return
        }
        if (request.method === 'HEAD') {
          response.writeHead(200, {
            'content-type': found.mediaType,
            'cache-control': 'private, max-age=3600',
            etag,
            'content-length': found.bytes.length,
          })
          response.end()
          return
        }
        sendBytes(response, 200, found.bytes, found.mediaType, undefined, { etag, maxAge: 3600 })
      },
    },
    {
      path: `${PREFIX}/pdf-layout`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        /** @type {import('./shared.js').RouteBody} */
        let body
        try {
          body = bodyRecord(await readJson(request))
        } catch (error) {
          fail(response, 400, 'bad-json', String(error && error.message ? error.message : error))
          return
        }
        const payload = body
        const match = resolveChapter(
          await catalog(),
          String(payload.book ?? ''),
          String(payload.code ?? '').toLowerCase(),
        )
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const source = await thumbSource(match)
        if (!source.ok) {
          fail(response, source.status, source.code, source.message)
          return
        }
        const width = thumbWidth(payload.w)
        const first = Math.max(1, Math.round(Number(payload.from) || 1))
        const requestedLast = Math.round(Number(payload.to) || (first + 11))
        const last = Math.max(first, Math.min(requestedLast, first + THUMB_BATCH_MAX - 1))
        try {
          const result = await runThumbJob(source.key, () => ensureThumbRange(source, width, first, last))
          sendJson(response, 200, {
            ok: true,
            pages: result.info.pages,
            pageWidth: result.info.pageWidth,
            pageHeight: result.info.pageHeight,
            aspect: result.info.pageHeight / result.info.pageWidth,
            width,
            v: source.key,
            rendered: result.rendered,
          })
        } catch (error) {
          fail(response, 503, 'thumbs-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/pdf-thumb`,
      async handler(request, response, url) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const page = Math.round(Number(url.searchParams.get('page')))
        if (!Number.isInteger(page) || page < 1 || page > 20000) {
          fail(response, 400, 'bad-page', '页码不合法')
          return
        }
        const width = thumbWidth(url.searchParams.get('w'))
        const source = await thumbSource(match)
        if (!source.ok) {
          fail(response, source.status, source.code, source.message)
          return
        }
        const version = url.searchParams.get('v') ?? ''
        if (version !== '' && version !== source.key) {
          fail(response, 409, 'stale-thumb', 'PDF 已更新，请重新载入缩略图')
          return
        }
        let bytes
        try {
          bytes = await readFile(thumbImageFile(source.key, width, page))
        } catch {
          fail(response, 404, 'not-prepared', '缩略图还没生成')
          return
        }
        const etag = `"${source.key}-${width}-${page}"`
        if (sendNotModified(request, response, etag)) return
        sendBytes(response, 200, bytes, 'image/jpeg', undefined, { etag, maxAge: THUMB_CACHE_SECONDS })
        return
      },
    },
    {
      path: `${PREFIX}/pdf`,
      async handler(request, response, url) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const match = await chapterFromQuery(url)
        if (!match.ok) {
          fail(response, match.status, match.code, match.message)
          return
        }
        const name = url.searchParams.get('name') ?? ''
        const library = await activeLibrary()
        const source = name === ''
          ? chapterPdfPath(library, match.book, match.chapter)
          : artifactPdfPath(library, match.book, match.chapter, name)
        if (source.ok !== true) {
          fail(response, 400, source.reason, '这个文件不能作为 PDF 打开')
          return
        }
        // A translation or overlay layer is this chapter's product; it lives in
        // `_产出/` now, and a library from an older version still reads fine.
        const variant = url.searchParams.get('variant') ?? ''
        let target = source.path
        if (variant === 'translated' || variant === 'overlay') {
          target = resolveDerivedFor(source.path, variant)
        }
        const sent = await sendPdfFile(request, response, target)
        if (sent.ok === true) return
        if (variant !== '') {
          fail(response, 404, 'missing-file', '还没有这一页/章的译文')
          return
        }
        const status = sent.reason === 'too-large' ? 413 : 404
        fail(response, status, sent.reason, sent.reason === 'too-large' ? '这个 PDF 太大了（上限 ' + Math.round(MAX_PDF_BYTES / 1024 / 1024) + ' MB）' : '找不到这个 PDF')
        return
      },
    },
    {
      path: `${PREFIX}/artifact-ref`,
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
        if (name === '' || name.includes('/') || name.includes('\\') || name.includes('..')) {
          fail(response, 400, 'bad-name', '文件名不合法')
          return
        }
        const library = await activeLibrary()
        const file = join(chapterArtifactDir(library, match.book.id, match.chapter.code), name)
        const info = await stat(file).catch(() => null)
        if (info === null || info.isFile() !== true) {
          fail(response, 404, 'not-found', '这个文件不存在')
          return
        }
        const rel = relative(library.libraryDir, file)
        sendJson(response, 200, { ok: true, rel: rel.replace(/\\/g, '/') })
        return
      },
    },
    {
      path: `${PREFIX}/pdf-ref`,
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
        const source = name === ''
          ? chapterPdfPath(await activeLibrary(), match.book, match.chapter)
          : artifactPdfPath(await activeLibrary(), match.book, match.chapter, name)
        if (source.ok !== true) {
          fail(response, 400, source.reason, '这个文件不能作为 PDF 打开')
          return
        }
        // What the host's right-pane preview needs: a path relative to the
        // session's workspace, so no absolute library path leaves the Host.
        const rel = relative((await activeLibrary()).libraryDir, source.path)
        const inside = rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
        sendJson(response, 200, { ok: true, rel: inside ? rel.replace(/\\/g, '/') : '' })
        return
      },
    },
  ]
}

/**
 * The reader's pdf.js build, by relative name so a path can never escape.
 * @param {string} name - path under `vendor/`.
 * @returns {string | null} the content type, or null when the name is not served.
 */
function vendorContentType(name) {
  if (name === 'pdf.min.mjs' || name === 'pdf.worker.min.mjs') return 'text/javascript; charset=utf-8'
  if (/^wasm\/[A-Za-z0-9._-]+\.wasm$/.test(name)) return 'application/wasm'
  if (/^wasm\/[A-Za-z0-9._-]+_nowasm_fallback\.js$/.test(name)) return 'text/javascript; charset=utf-8'
  if (/^cmaps\/[A-Za-z0-9._-]+\.bcmap$/.test(name)) return 'application/octet-stream'
  // The hand-drawn text face, split into upstream's unicode-range subsets.
  if (/^fonts\/excalifont\/Excalifont-Regular-[a-f0-9]+\.woff2$/.test(name)) return 'font/woff2'
  if (name === 'fonts/excalifont/OFL.txt') return 'text/plain; charset=utf-8'
  if (name === 'fonts/zhhand/Xiaolai-Regular.ttf') return 'font/ttf'
  if (name === 'fonts/zhhand/OFL.txt') return 'text/plain; charset=utf-8'
  if (/^rough\/[^/]+\.mjs$/.test(name)) return 'text/javascript; charset=utf-8'
  if (name === 'rough/LICENSE') return 'text/plain; charset=utf-8'
  // KaTeX renders the overlay text layer's formulas; only the browser build and
  // the woff2 subsets are vendored (the .woff/.ttf fallbacks are not served).
  if (name === 'katex/katex.min.js') return 'text/javascript; charset=utf-8'
  if (name === 'katex/katex.min.css') return 'text/css; charset=utf-8'
  if (/^katex\/fonts\/[A-Za-z0-9._-]+\.woff2$/.test(name)) return 'font/woff2'
  if (name === 'katex/LICENSE') return 'text/plain; charset=utf-8'
  if (/^chat\/[A-Za-z0-9._-]+\.png$/.test(name)) return 'image/png'
  if (name === 'host-ui.cjs') return 'text/javascript; charset=utf-8'
  if (name === 'host-ui.css') return 'text/css; charset=utf-8'
  return null
}

/**
 * The reader's pdf.js build, served by prefix. This is the one route whose
 * handler serves any depth under `vendor/`, so it is registered as a prefix
 * instead of an exact path; the whitelist still refuses an escape.
 *
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }} the prefix route.
 */
export function createVendorRoute(context) {
  const { config } = context
  const prefix = `${PREFIX}/vendor/`

  return {
    path: prefix,
    async handler(request, response, url) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
        return
      }
      const path = url.pathname.replace(/\/+$/, '')
      const name = path.slice(prefix.length)
      const contentType = vendorContentType(name)
      if (contentType === null) {
        fail(response, 404, 'not-found', '没有这个阅读器文件')
        return
      }
      const file = join(config.vendorDir, ...name.split('/'))
      let info
      try {
        info = await stat(file)
      } catch {
        fail(response, 404, 'missing-vendor', '阅读器文件缺失，请重新安装插件')
        return
      }
      // pdf.js fetches its worker for every document it opens. Without a
      // validator that was a fresh 1.26 MB download per open; with one the
      // browser revalidates or reuses it, and a plugin upgrade still lands
      // because the file's size/mtime changed.
      const etag = fileEtag(info)
      if (matchesEtag(request.headers['if-none-match'], etag)) {
        response.writeHead(304, { etag, 'cache-control': 'public, max-age=300' })
        response.end()
        return
      }
      let body
      try {
        body = await readFile(file)
      } catch {
        fail(response, 404, 'missing-vendor', '阅读器文件缺失，请重新安装插件')
        return
      }
      response.writeHead(200, {
        'content-type': contentType,
        'cache-control': 'public, max-age=300',
        etag,
        'content-length': body.length,
      })
      if (request.method === 'HEAD') response.end()
      else response.end(body)
    },
  }
}
