/**
 * The trash: put a translated chapter, a book or one produced file aside, and
 * empty the whole trash on request.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/trash
 */
import { mkdir, readdir, stat } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'

import { artifactFilePath, isFileName, resolveChapter } from '../artifacts.js'
import { resolveDerived } from '../derived.js'
import { pickBookName } from '../book-match.js'
import { fail, isSameOrigin, readJson, sendJson } from '../http.js'
import { emptyTrash } from '../storage.js'
import { forgetProduct } from '../stores/products.js'
import { listTrash, restoreTrashEntry, toTrash } from '../trash-store.js'
import { PREFIX } from '../contracts.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createTrashRoutes(context) {
  const { catalog, requireLibrary, invalidateCatalog, activeLibrary, chapterPdf, mutationBody } = context

  return [
    {
      path: `${PREFIX}/trash-translated`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        try {
          const body = bodyRecord(await readJson(request))
          const name = basename(String(body.name ?? ''))
          if (!/\.pdf$/i.test(name)) {
            fail(response, 400, 'bad-name', '只支持 PDF 章节')
            return
          }
          const library = await activeLibrary()
          const book = typeof body.book === 'string' ? body.book : ''
          const code = typeof body.code === 'string' ? body.code : ''
          const source = await chapterPdf(library, book, code)
          if (source === null) {
            fail(response, 404, 'missing-file', '找不到这一章的 PDF 文件')
            return
          }
          const out = resolveDerived(dirname(source), name.slice(0, name.length - 4), 'translated')
          try {
            await stat(out)
          } catch {
            fail(response, 404, 'missing-file', '译文文件不存在')
            return
          }
          const trashDir = join(library.libraryDir, '回收站', '译文')
          await mkdir(trashDir, { recursive: true })
          await toTrash({ libraryDir: library.libraryDir, source: out, bucket: '译文', kind: 'translated' })
          sendJson(response, 200, { ok: true })
        } catch (error) {
          fail(response, 500, 'trash-translated-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/trash-book`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = bodyRecord(await readJson(request))
        const record = body
        const book = typeof record.book === 'string' ? record.book : ''
        const file = typeof record.file === 'string' ? record.file.trim() : ''
        const wholeOnly = record.whole === true
        if (book === '' || /[\\/:*?"<>|]/.test(book)) {
          fail(response, 400, 'bad-book', '书名不合法')
          return
        }
        if (file !== '' && /[\\/:*?"<>|]/.test(file)) {
          fail(response, 400, 'bad-file', '整本文件名不合法')
          return
        }
        const library = await activeLibrary()
        // "Remove the whole-book form" must never touch the split folder that
        // shares the book id: look only for the original whole PDF.
        if (wholeOnly) {
          const stem = (file === '' ? book : file).replace(/\.pdf$/i, '')
          let source = ''
          for (const dir of [join(library.libraryDir, '整本'), library.libraryDir, join(library.libraryDir, '分片')]) {
            const candidate = join(dir, `${stem}.pdf`)
            try {
              const info = await stat(candidate)
              if (info.isFile()) {
                source = candidate
                break
              }
            } catch {
              // try the next layout
            }
          }
          if (source === '') {
            fail(response, 404, 'missing', `找不到整本 PDF（${stem}.pdf）`)
            return
          }
          const moved = await toTrash({ libraryDir: library.libraryDir, source, kind: 'whole' })
          invalidateCatalog()
          sendJson(response, 200, { ok: true, path: moved.path })
          return
        }
        const current = await catalog()
        const row = current.books.find(item => item.id === book)
        const fragmentRoot = join(library.libraryDir, '分片')
        let source = ''
        const candidates = []
        if (row !== undefined && typeof row.dir === 'string' && row.dir !== '') candidates.push(join(fragmentRoot, row.dir))
        candidates.push(join(fragmentRoot, book))
        for (const candidate of candidates) {
          try {
            await stat(candidate)
            source = candidate
            break
          } catch {
            // try the next naming variant
          }
        }
        if (source === '') {
          // The hidden id may be a book title while the folder carries another
          // suffix: accept exact or a separator-bounded prefix, and only when it
          // is unique (a bare prefix would hand `拓扑学白皮书` to `拓扑学`).
          try {
            const entries = await readdir(fragmentRoot, { withFileTypes: true })
            const name = pickBookName(entries.filter(entry => entry.isDirectory()).map(entry => entry.name), book)
            if (name !== '') source = join(fragmentRoot, name)
          } catch {
            // no fragment root at all: fall through to whole-book lookup
          }
        }
        if (source === '') {
          for (const sub of ['整本', '']) {
            try {
              const entries = await readdir(join(library.libraryDir, sub), { withFileTypes: true })
              const name = pickBookName(entries
                .filter(entry => entry.isFile() && /\.pdf$/i.test(entry.name))
                .map(entry => entry.name.replace(/\.pdf$/i, '')), book)
              if (name !== '') source = join(library.libraryDir, sub, `${name}.pdf`)
            } catch {
              // that folder does not exist
            }
            if (source !== '') break
          }
        }
        if (source === '') {
          fail(response, 404, 'missing', `找不到这本书的分片目录或整本 PDF（书 id: ${book}）`)
          return
        }
        const trash = join(library.libraryDir, '回收站')
        await mkdir(trash, { recursive: true })
        const moved = await toTrash({ libraryDir: library.libraryDir, source, kind: 'book' })
        invalidateCatalog()
        sendJson(response, 200, { ok: true, path: moved.path })
        return
      },
    },
    {
      // Moving one produced file into the trash is a write like any other: it
      // goes through the same-origin fence, the browser may only name a row, and
      // the path is rebuilt from the catalog (`<artifactDir>/<book>/<code>/`).
      path: `${PREFIX}/trash-artifact`,
      async handler(request, response) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        const name = typeof record.name === 'string' ? record.name : ''
        // A dotfile never appears in the listing, and a name carrying a
        // separator is a path, not a row: neither may reach the filesystem.
        if (!isFileName(name) || name.startsWith('.')) {
          fail(response, 400, 'bad-name', '文件名不合法')
          return
        }
        const library = await requireLibrary(response)
        if (library === null) return
        // Only a real chapter may lose a file; an unknown book/chapter is a 404
        // instead of a stray folder lookup.
        const match = resolveChapter(
          await catalog(),
          typeof record.book === 'string' ? record.book : '',
          typeof record.code === 'string' ? record.code : '',
        )
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        // A library entry written before `artifactDir` was stored still keeps
        // its products in the standard `<库根>/产物`.
        const config = {
          artifactDir: typeof library.artifactDir === 'string' && library.artifactDir !== ''
            ? library.artifactDir
            : join(library.libraryDir, '产物'),
        }
        // `artifactFilePath` is the double fence: one plain name, a catalog
        // chapter, and the resolved path under both the chapter and the root.
        const source = artifactFilePath(config, match.book, match.chapter, name)
        if (source === null) {
          fail(response, 400, 'bad-name', '文件名不合法')
          return
        }
        let info = null
        try {
          info = await stat(source)
        } catch {
          info = null
        }
        // A directory named like a product is not a product: the row is a file.
        if (info === null || !info.isFile()) {
          fail(response, 404, 'missing', '文件不存在（可能已被删除）')
          return
        }
        const trash = join(library.libraryDir, '回收站')
        await mkdir(trash, { recursive: true })
        const moved = await toTrash({ libraryDir: library.libraryDir, source, kind: 'artifact' })
        // The provenance row belongs to the product, not to one format: it goes
        // only when the last `<stem>.md`/`<stem>.pdf` left the chapter folder.
        // `meta 残留`（`<stem>.html.meta.json`）is a sidecar, not a format, and
        // never keeps the product alive.
        const dir = dirname(source)
        const stem = basename(name, extname(name))
        const siblings = await readdir(dir).catch(() => [])
        const stillThere = siblings.some(entry => basename(entry, extname(entry)) === stem)
        if (!stillThere) await forgetProduct(library.libraryDir, match.book.id, match.chapter.code, stem).catch(() => false)
        sendJson(response, 200, { ok: true, path: moved.path })
      },
    },
      // Empties one library's `回收站`. Deleting a book only moves it there, so
      // the folder is the one place where user documents pile up; it is emptied
      // only on an explicit, confirmed click.
    {
      path: `${PREFIX}/trash/empty`,
      async handler(request, response, url) {
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        const library = await requireLibrary(response)
        if (library === null) return
        try {
          const result = await emptyTrash(library)
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 500, 'trash-empty-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/trash`,
      async handler(request, response, url) {
        if (request.method !== 'GET') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET')
          return
        }
        const library = await requireLibrary(response)
        if (library === null) return
        try {
          sendJson(response, 200, { ok: true, items: await listTrash(library.libraryDir) })
        } catch (error) {
          fail(response, 500, 'trash-list-failed', String(error && error.message ? error.message : error))
        }
        return
      },
    },
    {
      path: `${PREFIX}/trash/restore`,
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
          body = bodyRecord(await readJson(request, 64 * 1024))
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const record = body
        const entries = Array.isArray(record.entries)
          ? record.entries.filter(value => typeof value === 'string' && value !== '')
          : typeof record.entry === 'string' && record.entry !== '' ? [record.entry] : []
        if (entries.length === 0) {
          fail(response, 400, 'invalid-body', '缺少要还原的条目')
          return
        }
        const library = await requireLibrary(response)
        if (library === null) return
        const restored = []
        const failed = []
        for (const entry of entries) {
          try {
            restored.push(await restoreTrashEntry({ libraryDir: library.libraryDir, entry }))
          } catch (error) {
            failed.push({ entry, reason: String(error && error.message ? error.message : error) })
          }
        }
        if (restored.length > 0) invalidateCatalog()
        sendJson(response, 200, { ok: true, restored, failed })
        return
      },
    },
  ]
}
