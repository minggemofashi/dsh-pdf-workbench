/**
 * Book covers: the user's own image, the fallback the cover studio painted,
 * and the route that saves or removes one.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change. The cover
 * ids are exported because `bootstrap` lists them for the shelf.
 *
 * @module dsh-pdf-workbench/routes/covers
 */
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { fail, sendBytes, sendJson, sendNotModified } from '../http.js'
import { PREFIX } from '../contracts.js'
import { optionalRecord } from './shared.js'

/** Cover image extensions the shelf accepts, in preference order. */
const COVER_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

/** Subfolder for covers painted by the cover studio. */
export const COVER_GENERATED_DIR = '生成'

/** One studio cover is a 360×480 JPEG; larger images do not belong in a library. */
const COVER_MAX_BYTES = 300 * 1024

/** A 300 KB JPEG is ~400 KB of base64, plus the JSON envelope. */
const COVER_BODY_MAX_BYTES = 512 * 1024

/**
 * Book ids that own a studio-painted cover (`封面/生成/<id>.jpg`).
 * @param {string} dir - the active library's cover directory.
 * @returns {Promise<string[]>} ids (may be empty).
 */
export async function generatedCoverIds(dir) {
  try {
    const names = await readdir(join(dir, COVER_GENERATED_DIR))
    const ids = []
    for (const name of names) {
      const match = /^(.+)\.jpg$/i.exec(name)
      if (match !== null) ids.push(match[1])
    }
    return ids
  } catch {
    return []
  }
}

/**
 * Book ids that have the user's own cover image (the top-level `封面/<id>.<ext>`).
 * @param {string} dir - the active library's cover directory.
 * @returns {Promise<string[]>} ids (may be empty).
 */
export async function userCoverIds(dir) {
  try {
    const names = await readdir(dir)
    const ids = []
    for (const name of names) {
      const match = /^(.+)\.(png|jpe?g|webp)$/i.exec(name)
      if (match !== null) ids.push(match[1])
    }
    return ids
  } catch {
    // a library without a cover folder simply has no covers
    return []
  }
}

/**
 * The bytes behind one `data:image/...;base64,` URL.
 * @param {string} value - the data URL the browser rasterized.
 * @returns {{ data: Buffer, mediaType: string } | null} the bytes and media type, or null when unusable.
 */
export function imageBytesOf(value) {
  const comma = value.indexOf(',')
  if (comma < 0) return null
  const match = /^data:(image\/(?:png|jpeg|webp));base64$/i.exec(value.slice(0, comma))
  if (match === null) return null
  try {
    const data = Buffer.from(value.slice(comma + 1), 'base64')
    return data.length === 0 ? null : { data, mediaType: match[1].toLowerCase() }
  } catch {
    return null
  }
}

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createCoverRoutes(context) {
  const { catalog, activeLibrary, mutationBody } = context

  return [
    {
      path: `${PREFIX}/cover`,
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
        // A user's own image wins; the studio's painted cover is the fallback.
        const library = await activeLibrary()
        const candidates = Object.entries(COVER_TYPES).map(([extension, contentType]) => ({
          path: join(library.coverDir, `${bookId}.${extension}`),
          contentType,
          maxAge: 300,
        }))
        candidates.push({
          path: join(library.coverDir, COVER_GENERATED_DIR, `${bookId}.jpg`),
          contentType: 'image/jpeg',
          // The studio can overwrite this file at any time; revalidate every
          // load instead of letting a saved cover look stale for five minutes.
          maxAge: 0,
        })
        for (const candidate of candidates) {
          const info = await stat(candidate.path).catch(() => null)
          if (info === null || !info.isFile()) continue
          // Cover images repeat on every shelf render, so they get an entity tag
          // and a short private cache instead of the server's usual `no-store`.
          const etag = `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`
          if (sendNotModified(request, response, etag, candidate.maxAge)) return
          try {
            const body = await readFile(candidate.path)
            sendBytes(response, 200, body, candidate.contentType, undefined, { etag, maxAge: candidate.maxAge })
            return
          } catch {
            // A cover that vanished between stat and read is simply absent.
          }
        }
        fail(response, 404, 'no-cover', '这本书没有自定义封面')
        return
      },
    },
      // Save (or remove) the one cover the studio painted for a book. The body
      // carries a 360×480 JPEG data URL; the file is written atomically so a
      // half-sent body never leaves a truncated cover behind.
    {
      path: `${PREFIX}/cover-generate`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response, COVER_BODY_MAX_BYTES)
        if (body === undefined) return
        const payload = optionalRecord(body)
        const bookId = payload !== null && typeof payload.book === 'string' ? payload.book : ''
        if (payload === null || bookId === '' || bookId.includes('/') || bookId.includes('\\')) {
          fail(response, 400, 'invalid-cover', '缺少书名')
          return
        }
        const current = await catalog()
        const book = Array.isArray(current.books) ? current.books.find(item => item.id === bookId) : undefined
        if (book === undefined) {
          fail(response, 404, 'unknown-book', `书库里没有 ${bookId}`)
          return
        }
        const library = await activeLibrary()
        const generatedDir = join(library.coverDir, COVER_GENERATED_DIR)
        const target = join(generatedDir, `${bookId}.jpg`)
        if (payload.remove === true) {
          try {
            await rm(target, { force: true })
          } catch (error) {
            fail(response, 500, 'cover-remove-failed', String(error !== null && error !== undefined && error.message ? error.message : error))
            return
          }
          sendJson(response, 200, { ok: true, removed: true, book: bookId })
          return
        }
        const image = typeof payload.data === 'string' ? imageBytesOf(payload.data) : null
        if (image === null || image.mediaType !== 'image/jpeg') {
          fail(response, 400, 'invalid-cover', '封面必须是 JPEG 图片')
          return
        }
        if (image.data.length > COVER_MAX_BYTES) {
          fail(response, 400, 'cover-too-large', `封面图超过 ${Math.round(COVER_MAX_BYTES / 1024)} KB`)
          return
        }
        if (image.data.length < 3 || image.data[0] !== 0xff || image.data[1] !== 0xd8 || image.data[2] !== 0xff) {
          fail(response, 400, 'invalid-cover', '封面不是完整的 JPEG 图片')
          return
        }
        let temporary = ''
        try {
          await mkdir(generatedDir, { recursive: true })
          temporary = join(generatedDir, `.${bookId}.${process.pid}.${Date.now()}.tmp`)
          await writeFile(temporary, image.data)
          await rename(temporary, target)
        } catch (error) {
          if (temporary !== '') await rm(temporary, { force: true }).catch(() => {})
          fail(response, 500, 'cover-save-failed', String(error !== null && error !== undefined && error.message ? error.message : error))
          return
        }
        const info = await stat(target).catch(() => null)
        const rev = info === null ? Date.now().toString(36) : Math.floor(info.mtimeMs).toString(36)
        sendJson(response, 200, {
          ok: true,
          book: bookId,
          bytes: image.data.length,
          url: `${PREFIX}/cover?book=${encodeURIComponent(bookId)}&rev=${rev}`,
        })
        return
      },
    },
  ]
}
