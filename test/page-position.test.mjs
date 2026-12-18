/**
 * Shared reading position: the latest canonical page read in the original or a
 * split copy resolves to the local page of another copy.
 *
 *   node test/page-position.test.mjs
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  readSharedReadingPosition, readingPositionFile, writeSharedReadingPosition,
} from '../src/host/page-bookmarks.js'
import { createPagePositionRoutes } from '../src/host/routes/page-position.js'
import { fail, sendJson } from '../src/host/http.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`)
}

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-page-position-'))
try {
  const book = 'series'
  ok('no stored position reads as null and the file sits beside shared bookmarks',
    (await readSharedReadingPosition(work, book)) === null
    && readingPositionFile(work, book).endsWith(join('.pdfdesk', 'bookmarks', book, '_position.json')))
  const newer = await writeSharedReadingPosition(work, book, { pageKey: 'a:1', updatedAt: 100 })
  const older = await writeSharedReadingPosition(work, book, { pageKey: 'b:0', updatedAt: 90 })
  const equal = await writeSharedReadingPosition(work, book, { pageKey: 'b:0', updatedAt: 100 })
  ok('a delayed older write cannot move the shared position backwards; an equal/later write wins',
    newer.pageKey === 'a:1' && older.pageKey === 'a:1' && equal.pageKey === 'b:0'
    && (await readSharedReadingPosition(work, book))?.updatedAt === 100)
  await writeFile(readingPositionFile(work, book), '{broken', 'utf8')
  ok('a damaged position file reads null rather than breaking the reader', (await readSharedReadingPosition(work, book)) === null)

  const libraryDir = join(work, 'lib')
  const fragmentDir = join(libraryDir, '分片', book)
  const parent = join(libraryDir, '整本', 'series.pdf')
  const part1 = join(fragmentDir, 'series_c01_p1.pdf')
  const part2 = join(fragmentDir, 'series_c02_p2-3.pdf')
  await mkdir(join(libraryDir, '整本'), { recursive: true })
  await mkdir(fragmentDir, { recursive: true })
  for (const file of [parent, part1, part2]) await writeFile(file, `%PDF ${file}`)
  await writeFile(join(fragmentDir, '拆分清单.json'), JSON.stringify({
    input: parent, page_count: 3,
    parts: [{ code: 'c01', from: 1, to: 1, path: part1 }, { code: 'c02', from: 2, to: 3, path: part2 }],
  }), 'utf8')
  const A = 'a'.repeat(64)
  const B = 'b'.repeat(64)
  const fps = new Map([[parent, [A, B, A]], [part1, [A]], [part2, [B, A]]])
  const sources = { c01: part1, c02: part2, c00: parent }
  const chapters = [
    { code: 'c00', title: '原书', file: 'series', from: 1, to: 3, whole: true },
    { code: 'c01', title: '一', file: 'series_c01_p1', from: 1, to: 1 },
    { code: 'c02', title: '二', file: 'series_c02_p2-3', from: 2, to: 3 },
  ]
  const catalog = { books: [{ id: book, dir: book, title: 'Series', chapters }] }
  const library = { id: 'lib', libraryDir }
  const vault = { fingerprints: async source => fps.get(source) ?? [] }
  let nextBody = null
  const options = { ocrVault: vault }
  const context = {
    activeLibrary: async () => library,
    chapterFromQuery: async url => {
      const code = url.searchParams.get('code')
      const chapter = chapters.find(item => item.code === code)
      if (chapter === undefined) return { ok: false, status: 404, code: 'unknown-chapter', message: 'unknown' }
      return { ok: true, book: catalog.books[0], chapter }
    },
    catalog: async () => catalog,
    mutationBody: async () => nextBody,
    chapterPdf: async (lib, id, code) => sources[code] ?? null,
    options, fail, sendJson,
  }
  const handler = createPagePositionRoutes({ ...context, options })[0].handler
  function response() {
    return {
      statusCode: 0, headers: {}, writableEnded: false, destroyed: false,
      writeHead(status, headers) { this.statusCode = status; this.headers = headers },
      end(body) { this.json = body === undefined ? undefined : JSON.parse(body); this.writableEnded = true },
    }
  }
  async function call(method, code, page) {
    const url = new URL(`http://localhost/pdfdesk/page-position?book=${book}&code=${code}`)
    if (method === 'PUT') nextBody = { book, code, page }
    const res = response()
    await handler({ method, headers: {} }, res, url)
    return { status: res.statusCode, json: res.json }
  }
  // Reset the corrupted store file from the pure tests.
  await writeSharedReadingPosition(libraryDir, book, { pageKey: 'b:0', updatedAt: 1 })

  const first = await call('GET', 'c00')
  ok('before any shared write the API reports no position', first.status === 200 && first.json.page === null && first.json.shared === true, first.json)
  const savedParent = await call('PUT', 'c00', 3)
  ok('saving the parent page 3 stores its occurrence key and returns its timestamp',
    savedParent.status === 200 && savedParent.json.stored === true && savedParent.json.page === 3 && savedParent.json.updatedAt > 0, savedParent.json)
  const child = await call('GET', 'c02')
  ok('the split child resolves that page to its own local page 2', child.json.page === 2 && child.json.updatedAt === savedParent.json.updatedAt, child.json)
  const other = await call('GET', 'c01')
  ok('a chapter that does not contain the page reports no local position rather than a wrong page',
    other.status === 200 && other.json.page === null, other.json)
  await new Promise(resolve => setTimeout(resolve, 3))
  const savedChild = await call('PUT', 'c02', 1)
  const parentAfter = await call('GET', 'c00')
  ok('a later read in the child becomes the latest shared position and maps back to the parent page 2',
    savedChild.json.stored === true && parentAfter.json.page === 2 && parentAfter.json.updatedAt === savedChild.json.updatedAt, parentAfter.json)
  await new Promise(resolve => setTimeout(resolve, 3))
  const savedBack = await call('PUT', 'c02', 2)
  const parentBack = await call('GET', 'c00')
  ok('reading the second A occurrence in the child moves the parent to page 3, not page 1',
    savedBack.json.page === 2 && parentBack.json.page === 3, { savedBack: savedBack.json, parentBack: parentBack.json })
  const badPage = await call('PUT', 'c02', 9)
  ok('an out-of-range page is refused without moving the stored position',
    badPage.status === 400 && badPage.json.error.code === 'bad-page' && (await call('GET', 'c00')).json.page === 3, badPage.json)
  const noVault = createPagePositionRoutes({ ...context, options: {} })[0].handler
  const resNoVault = response()
  await noVault({ method: 'GET', headers: {} }, resNoVault, new URL(`http://localhost/pdfdesk/page-position?book=${book}&code=c00`))
  ok('without vault fingerprints the route stays inert instead of failing the reader',
    resNoVault.statusCode === 200 && resNoVault.json.shared === false && resNoVault.json.page === null, resNoVault.json)
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
