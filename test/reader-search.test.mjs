/**
 * Reader full-text search route: local only, OCR-first, native fallback.
 *
 *   node test/reader-search.test.mjs
 */
import { mkdir, mkdtemp, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { chapterTextPath } from '../src/host/chapter-text.js'
import { fail, sendJson } from '../src/host/http.js'
import { formatOcrMarkdown, ocrPaths, OCR_PURPOSE_RICH, toOcrSidecar, writeOcr } from '../src/host/ocr.js'
import { createReaderSearchRoutes } from '../src/host/routes/reader-search.js'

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

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-reader-search-'))
try {
  const libraryDir = join(work, 'lib')
  const source = join(libraryDir, 'book_c01.pdf')
  await mkdir(libraryDir, { recursive: true })
  await writeFile(source, '%PDF-1.4 search sample')
  await mkdir(dirname(chapterTextPath(libraryDir, 'book', 'c01')), { recursive: true })
  await writeFile(chapterTextPath(libraryDir, 'book', 'c01'), '## 第 1 页\n\n这是原生文字层里的原生词。\n\n## 第 2 页\n\n第二页原生词。', 'utf8')
  const info = await stat(source)
  const pdf = { size: info.size, mtimeMs: Math.round(info.mtimeMs), pages: 2 }
  const sidecar = toOcrSidecar({
    id: 'ocr-search', page_count: 2,
    pages: [
      { index: 0, text: '扫描页含有 一致连续性 定理。', finish_reason: 'stop' },
      { index: 1, text: '第二页讲述 傅里叶级数。', finish_reason: 'stop' },
    ],
    usage: {},
  }, pdf, { mode: OCR_PURPOSE_RICH, expectedPages: 2, elapsedMs: 10, requests: 1 })
  await writeOcr(ocrPaths(libraryDir, 'book', 'c01'), sidecar, formatOcrMarkdown(sidecar))

  const catalog = { books: [{ id: 'book', dir: 'book', title: 'Book', chapters: [{ code: 'c01', title: 'One', file: 'book_c01', from: 1, to: 2 }] }] }
  const context = {
    activeLibrary: async () => ({ id: 'lib', libraryDir }),
    chapterFromQuery: async url => {
      if (url.searchParams.get('code') !== 'c01') return { ok: false, status: 404, code: 'unknown-chapter', message: 'unknown' }
      return { ok: true, book: catalog.books[0], chapter: catalog.books[0].chapters[0] }
    },
    chapterPdf: async () => source,
    options: {},
    fail, sendJson,
  }
  const handler = createReaderSearchRoutes(context)[0].handler
  function response() {
    return {
      statusCode: 0, headers: {}, writableEnded: false, destroyed: false,
      writeHead(status, headers) { this.statusCode = status; this.headers = headers },
      end(body) { this.json = body === undefined ? undefined : JSON.parse(body); this.writableEnded = true },
    }
  }
  async function search(q, method = 'GET') {
    const res = response()
    await handler({ method, headers: {} }, res, new URL(`http://localhost/pdfdesk/reader-search?book=book&code=c01&q=${encodeURIComponent(q)}`))
    return { status: res.statusCode, json: res.json }
  }

  const ocrHit = await search('一致连续性')
  ok('a usable OCR sidecar wins and returns page + snippet hits', ocrHit.status === 200 && ocrHit.json.source === 'ocr'
    && ocrHit.json.hits.length === 1 && ocrHit.json.hits[0].page === 1
    && ocrHit.json.hits[0].snippet.includes('一致连续性'), ocrHit.json)
  const secondPage = await search('傅里叶级数')
  ok('the page number follows the OCR page marker', secondPage.json.hits.length === 1 && secondPage.json.hits[0].page === 2, secondPage.json)
  const nativeWhileOcr = await search('原生词')
  ok('when OCR is usable it is the searched source instead of silently merging native duplicates',
    nativeWhileOcr.json.source === 'ocr' && nativeWhileOcr.json.hits.length === 0, nativeWhileOcr.json)

  await unlink(ocrPaths(libraryDir, 'book', 'c01').json)
  await unlink(ocrPaths(libraryDir, 'book', 'c01').markdown)
  const native = await search('原生词')
  ok('without OCR the cached native text layer is used and returns both page hits',
    native.json.source === 'native' && native.json.hits.length === 2
    && native.json.hits[0].page === 1 && native.json.hits[1].page === 2, native.json)
  const empty = await search('   ')
  ok('an empty query performs no search and returns no hits', empty.json.hits.length === 0 && empty.json.source === 'none', empty.json)
  const long = await search('x'.repeat(121))
  ok('a too-long query is refused', long.status === 400 && long.json.error.code === 'query-too-long', long.json)
  const post = await search('原生词', 'POST')
  ok('the route is read-only GET', post.status === 405 && post.json.error.code === 'method-not-allowed', post.json)
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
