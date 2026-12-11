/**
 * `POST /pdfdesk/trash-artifact` hardening (T-20261211-31).
 *
 *   node test/trash-artifact-hardening.test.mjs
 *
 * The route used to join `<库根>/产物/<book>/<code>/<name>` from whatever the
 * browser sent. This freezes the three fences it gained: the same-origin guard
 * every other mutation has, the catalog gate (an unknown book/chapter is a 404,
 * only a real chapter may lose a file) and the path fence (one plain name, no
 * traversal, no dotfile). It also freezes the custom `artifactDir`: a library
 * that keeps its products somewhere else must delete the right file there, not
 * look in the old hardcoded folder. The product provenance row still goes only
 * when the last format of a stem left the chapter folder, and a leftover
 * `<stem>.html.meta.json` never keeps it alive.
 *
 * Plain Node and a temporary library; the transport, the catalog and the
 * request streams are stubs, `mutationBody` is the real one.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import { createTrashRoutes } from '../src/host/routes/trash.js'
import { mutationBody } from '../src/host/routes/context.js'
import { readProductRecords, upsertProduct } from '../src/host/stores/products.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/** A response object `sendJson`/`fail` can write to. */
function responseStub() {
  return {
    writableEnded: false,
    destroyed: false,
    status: 0,
    headers: {},
    body: null,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
    },
    end(body) {
      this.body = body === undefined ? '' : body
      this.writableEnded = true
    },
  }
}

/** The parsed JSON of one stub response. */
function jsonOf(response) {
  return response.body === null || response.body === '' ? null : JSON.parse(response.body)
}

/**
 * A request the real `mutationBody` reader can consume: a one-chunk stream plus
 * the headers the same-origin fence looks at.
 * @param {unknown} payload - body to send; an object is JSON-encoded.
 * @param {Record<string, string>} [headers] - request headers.
 * @returns {import('node:stream').Readable} the fake request.
 */
function requestOf(payload, headers = {}) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload)
  const request = Readable.from([Buffer.from(text, 'utf8')])
  request.method = 'POST'
  request.headers = headers
  return request
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-trash-artifact-'))
try {
  /* ---------------------------------------------------------------- fixture -- */

  const libraryDir = join(root, '库')
  // The custom product root: inside the library, but not the standard `产物`
  // folder the route used to hardcode.
  const artifactDir = join(libraryDir, '我的产物')
  const chapterDir = join(artifactDir, '书', 'c01')
  await mkdir(chapterDir, { recursive: true })
  // The decoy layout: a file there must never be the one deleted.
  const decoyDir = join(libraryDir, '产物', '书', 'c01')
  await mkdir(decoyDir, { recursive: true })
  await writeFile(join(decoyDir, '诱饵.md'), 'decoy', 'utf8')
  await writeFile(join(decoyDir, '同名.md'), 'decoy-same', 'utf8')

  const chapters = [{ code: 'c01', title: '第一章' }, { code: 'c02', title: '第二章' }]
  const catalog = { books: [{ id: '书', dir: '书', title: '书', chapters }] }
  const library = {
    id: 'lib-test',
    name: '测试库',
    mode: 'math',
    libraryDir,
    fragmentDir: join(libraryDir, '分片'),
    artifactDir,
    coverDir: join(libraryDir, '封面'),
    indexPath: join(libraryDir, '索引.json'),
  }

  const context = {
    catalog: async () => catalog,
    activeLibrary: async () => library,
    requireLibrary: async () => library,
    invalidateCatalog: () => {},
    chapterPdf: async () => null,
    mutationBody,
  }
  const route = createTrashRoutes(context).find(item => item.path === '/pdfdesk/trash-artifact')

  /** POST one body through the route. */
  async function post(payload, headers = {}) {
    const response = responseStub()
    await route.handler(requestOf(payload, headers), response)
    return response
  }

  /** The stems the product store still holds for the fixture chapter. */
  async function productStems() {
    const records = await readProductRecords(libraryDir, '书', 'c01')
    return Object.keys(records.products).sort()
  }

  await writeFile(join(chapterDir, '笔记.md'), '# 笔记', 'utf8')
  await writeFile(join(chapterDir, '笔记.pdf'), '%PDF 笔记', 'utf8')
  await writeFile(join(chapterDir, '另一份.md'), '# 另一份', 'utf8')
  await writeFile(join(chapterDir, '带meta.md'), '# 带 sidecar', 'utf8')
  await writeFile(join(chapterDir, '带meta.html.meta.json'), '{"format":1}', 'utf8')
  await writeFile(join(chapterDir, '定制.md'), '# 定制产物', 'utf8')
  await writeFile(join(chapterDir, '同名.md'), '# 同名产物', 'utf8')
  for (const stem of ['笔记', '另一份', '带meta']) {
    await upsertProduct(libraryDir, '书', 'c01', { stem, sessionId: 'sess-trash-artifact', mode: 'general' })
  }

  /* -------------------------------------------------------------- the route -- */

  ok('the hardened route answers at /pdfdesk/trash-artifact',
    route !== undefined && route.path === '/pdfdesk/trash-artifact', route?.path)
  ok('the fixture recorded the three products before any delete',
    JSON.stringify(await productStems()) === JSON.stringify(['另一份', '带meta', '笔记']), await productStems())

  /* ----------------------------------------------------------- same-origin -- */

  const crossOrigin = await post(
    { book: '书', code: 'c01', name: '笔记.md' },
    { origin: 'http://evil.example', host: '127.0.0.1:6000' },
  )
  ok('a cross-origin delete is refused with 403 cross-origin',
    crossOrigin.status === 403 && jsonOf(crossOrigin)?.error?.code === 'cross-origin', jsonOf(crossOrigin))
  ok('a refused cross-origin delete leaves the file where it was',
    existsSync(join(chapterDir, '笔记.md')))

  const wrongMethod = responseStub()
  await route.handler({ method: 'GET', headers: {} }, wrongMethod)
  ok('a GET is refused with 405 before anything else',
    wrongMethod.status === 405 && jsonOf(wrongMethod)?.ok === false, jsonOf(wrongMethod))

  const badJson = await post('{not json')
  ok('an unparsable body is a 400 invalid-body, not a 500',
    badJson.status === 400 && jsonOf(badJson)?.error?.code === 'invalid-body', jsonOf(badJson))

  /* ------------------------------------------------------------ name fence -- */

  const emptyName = await post({ book: '书', code: 'c01', name: '' })
  ok('an empty file name is a 400 bad-name',
    emptyName.status === 400 && jsonOf(emptyName)?.error?.code === 'bad-name', jsonOf(emptyName))

  const slashTraversal = await post({ book: '书', code: 'c01', name: '../逃逸.md' })
  ok('a name with a path separator is a 400 bad-name, never a path',
    slashTraversal.status === 400 && jsonOf(slashTraversal)?.error?.code === 'bad-name', jsonOf(slashTraversal))

  const backslashTraversal = await post({ book: '书', code: 'c01', name: '..\\逃逸.md' })
  ok('a backslash path is refused too',
    backslashTraversal.status === 400 && jsonOf(backslashTraversal)?.error?.code === 'bad-name', jsonOf(backslashTraversal))

  const dotfile = await post({ book: '书', code: 'c01', name: '.隐藏.md' })
  ok('a dotfile never appears in the listing, so it is a 400',
    dotfile.status === 400 && jsonOf(dotfile)?.error?.code === 'bad-name', jsonOf(dotfile))

  ok('no traversal file was created or moved outside the chapter',
    !existsSync(join(libraryDir, '逃逸.md')) && !existsSync(join(root, '逃逸.md')))

  /* --------------------------------------------------------- catalog fence -- */

  const unknownBook = await post({ book: '没有这本书', code: 'c01', name: '笔记.md' })
  ok('an unknown book is a 404 unknown-chapter',
    unknownBook.status === 404 && jsonOf(unknownBook)?.error?.code === 'unknown-chapter', jsonOf(unknownBook))

  const unknownChapter = await post({ book: '书', code: 'c99', name: '笔记.md' })
  ok('an unknown chapter is a 404 unknown-chapter',
    unknownChapter.status === 404 && jsonOf(unknownChapter)?.error?.code === 'unknown-chapter', jsonOf(unknownChapter))

  const badBook = await post({ book: '../书', code: 'c01', name: '笔记.md' })
  ok('a book id with a parent step is a 400 invalid-book',
    badBook.status === 400 && jsonOf(badBook)?.error?.code === 'invalid-book', jsonOf(badBook))

  const badCode = await post({ book: '书', code: '../c01', name: '笔记.md' })
  ok('a chapter code with a parent step is a 400 invalid-code',
    badCode.status === 400 && jsonOf(badCode)?.error?.code === 'invalid-code', jsonOf(badCode))

  ok('a catalog refusal deletes nothing',
    existsSync(join(chapterDir, '笔记.md')) && existsSync(join(chapterDir, '笔记.pdf')))

  /* -------------------------------------------------------------- missing -- */

  const missing = await post({ book: '书', code: 'c01', name: '不存在.md' })
  ok('a file that is not there is a 404 missing',
    missing.status === 404 && jsonOf(missing)?.error?.code === 'missing', jsonOf(missing))

  // Only the custom artifactDir counts: a name that exists solely in the old
  // hardcoded `<库根>/产物` copy must not be found, let alone deleted.
  const decoy = await post({ book: '书', code: 'c01', name: '诱饵.md' })
  ok('the old hardcoded 产物 folder is not consulted',
    decoy.status === 404 && jsonOf(decoy)?.error?.code === 'missing', jsonOf(decoy))
  ok('the decoy file in the old folder is untouched', existsSync(join(decoyDir, '诱饵.md')))

  await mkdir(join(chapterDir, '不是文件.md'))
  const directory = await post({ book: '书', code: 'c01', name: '不是文件.md' })
  ok('a directory named like a product is a 404, not a directory move',
    directory.status === 404 && jsonOf(directory)?.error?.code === 'missing', jsonOf(directory))
  ok('the directory is still in the chapter folder', existsSync(join(chapterDir, '不是文件.md')))

  /* ------------------------------------------------- custom artifactDir ---- */

  const custom = await post({ book: '书', code: 'c01', name: '定制.md' })
  const customJson = jsonOf(custom)
  ok('deleting from a custom artifactDir answers 200 with exactly { ok, path }',
    custom.status === 200 && customJson?.ok === true
    && JSON.stringify(Object.keys(customJson).sort()) === JSON.stringify(['ok', 'path']), customJson)
  ok('the file left the custom artifactDir', !existsSync(join(chapterDir, '定制.md')))
  ok('the file landed inside <库根>/回收站',
    typeof customJson?.path === 'string' && customJson.path.startsWith(join(libraryDir, '回收站'))
    && existsSync(customJson.path), customJson?.path)

  const customRecord = JSON.parse(await readFile(`${customJson.path}.trash.json`, 'utf8'))
  ok('the trash sidecar keeps kind and the library-relative origin',
    customRecord.kind === 'artifact' && customRecord.name === '定制.md'
    && customRecord.from === '我的产物/书/c01/定制.md', customRecord)

  const sameName = await post({ book: '书', code: 'c01', name: '同名.md' })
  ok('a same-name file in the custom folder is deleted, not the old copy',
    sameName.status === 200 && !existsSync(join(chapterDir, '同名.md'))
    && existsSync(join(decoyDir, '同名.md')), jsonOf(sameName))

  /* ------------------------------------------ provenance, last format only -- */

  const firstFormat = await post({ book: '书', code: 'c01', name: '笔记.md' })
  ok('deleting one format keeps the product while a sibling format remains',
    firstFormat.status === 200 && (await productStems()).includes('笔记'), await productStems())

  const lastFormat = await post({ book: '书', code: 'c01', name: '笔记.pdf' })
  ok('deleting the last format forgets the product',
    lastFormat.status === 200 && !(await productStems()).includes('笔记'), await productStems())

  const singleFormat = await post({ book: '书', code: 'c01', name: '另一份.md' })
  ok('a single-format product is forgotten on its only delete',
    singleFormat.status === 200 && !(await productStems()).includes('另一份'), await productStems())

  ok('the leftover <stem>.html.meta.json is still on disk',
    existsSync(join(chapterDir, '带meta.html.meta.json')))
  const withMeta = await post({ book: '书', code: 'c01', name: '带meta.md' })
  ok('a meta sidecar does not keep the product alive',
    withMeta.status === 200 && !(await productStems()).includes('带meta'), await productStems())

  /* ------------------------------------- a library entry without artifactDir -- */

  const legacyDir = join(root, '旧库')
  await mkdir(join(legacyDir, '产物', '书', 'c01'), { recursive: true })
  await writeFile(join(legacyDir, '产物', '书', 'c01', '旧库.md'), '# 旧库', 'utf8')
  // The entry predates the stored artifactDir: the route must fall back to the
  // standard `<库根>/产物`, which is exactly where this file is.
  const legacyLibrary = {
    id: 'lib-legacy',
    mode: 'math',
    libraryDir: legacyDir,
    fragmentDir: join(legacyDir, '分片'),
    coverDir: join(legacyDir, '封面'),
    indexPath: join(legacyDir, '索引.json'),
  }
  const legacyRoute = createTrashRoutes({
    ...context,
    activeLibrary: async () => legacyLibrary,
    requireLibrary: async () => legacyLibrary,
  }).find(item => item.path === '/pdfdesk/trash-artifact')
  const legacyResponse = responseStub()
  await legacyRoute.handler(requestOf({ book: '书', code: 'c01', name: '旧库.md' }), legacyResponse)
  const legacyJson = jsonOf(legacyResponse)
  ok('a library without artifactDir falls back to <库根>/产物 and deletes there',
    legacyResponse.status === 200 && legacyJson?.ok === true
    && !existsSync(join(legacyDir, '产物', '书', 'c01', '旧库.md'))
    && typeof legacyJson?.path === 'string' && existsSync(legacyJson.path), legacyJson)
  ok('the fallback delete also lands in the library trash',
    typeof legacyJson?.path === 'string' && legacyJson.path.startsWith(join(legacyDir, '回收站')),
    legacyJson?.path)
} finally {
  await rm(root, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`TRASH-ARTIFACT HARDENING FAILED (${failures})`)
  process.exit(1)
}
console.log('trash-artifact hardening ok')
