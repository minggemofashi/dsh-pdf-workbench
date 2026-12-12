/**
 * The two question-crop endpoints: one crop, and the batch.
 *
 *   node test/question-crop-route.test.mjs
 *
 * Both handlers were moved out of `routes.js` and kept a bare `path ===
 * `${PREFIX}/question-crop`` check without taking `path` from anywhere, so a
 * request reached that line and threw `ReferenceError: path is not defined`,
 * answered as `500 internal`. This freezes the wire shape the reader asks
 * for: `POST /pdfdesk/question-crop` answers one crop path, and
 * `POST /pdfdesk/question-crops` answers the list for the whole chapter.
 *
 * Plain Node, a temp library, no network and no real book: the catalog, the
 * library and the renderer are stubs, while the request/response objects are
 * real enough for `readJson`/`isSameOrigin`/`sendJson`.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 *
 * @module dsh-pdf-workbench/test/question-crop-route
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createAnnotationRoutes } from '../src/host/routes/annotations.js'
import { writeQuestions } from '../src/host/stores/questions.js'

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

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-question-crop-route-'))
try {
  const fragmentDir = join(work, '分片')
  const artifactDir = join(work, '产物')
  const coverDir = join(work, '封面')
  await mkdir(fragmentDir, { recursive: true })
  await mkdir(artifactDir, { recursive: true })
  await mkdir(coverDir, { recursive: true })

  const catalog = { books: [{ id: 'b', chapters: [{ code: 'c01' }] }] }
  const library = {
    id: 'lib',
    libraryDir: work,
    fragmentDir,
    artifactDir,
    coverDir,
    indexPath: join(work, '索引.json'),
  }
  const cropPath = join(work, 'crop.webp')
  await writeFile(cropPath, Buffer.from('RIFF fake webp', 'utf8'))

  /** One mark on page 1, so the batch has exactly one crop to report. */
  await writeQuestions(work, 'b', 'c01', {
    questions: [{
      id: 'q-1',
      name: 'Q1',
      page: 1,
      rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
      createdAt: 1,
    }],
  })

  const context = {
    config: { dataDir: join(work, 'data') },
    options: {},
    catalog: async () => catalog,
    activeLibrary: async () => library,
    renderQuestionCrop: async () => cropPath,
  }
  const routes = createAnnotationRoutes(context)
  const cropRoute = routes.find(route => route.path === '/pdfdesk/question-crop')
  const cropsRoute = routes.find(route => route.path === '/pdfdesk/question-crops')
  ok('both question-crop endpoints are registered',
    cropRoute !== undefined && cropsRoute !== undefined,
    routes.map(route => route.path))

  /**
   * A request `isSameOrigin`/`readJson` accept.
   *
   * The JSON body arrives as one `data` chunk followed by `end`, emitted from a
   * timer because `readJson` only subscribes once the handler has awaited its
   * way there and a macrotask always runs after that.
   *
   * @param {string} method - HTTP method.
   * @param {string} url - request target.
   * @param {unknown} body - JSON body to deliver.
   * @returns {object} the fake inbound message.
   */
  function fakeRequest(method, url, body) {
    const listeners = {}
    const emit = (event, value) => {
      for (const listener of listeners[event] ?? []) listener(value)
    }
    setTimeout(() => {
      emit('data', Buffer.from(JSON.stringify(body), 'utf8'))
      emit('end')
    }, 0)
    return {
      method,
      url,
      headers: {
        host: '127.0.0.1:53276',
        origin: 'http://127.0.0.1:53276',
        'content-type': 'application/json',
      },
      socket: { remoteAddress: '127.0.0.1' },
      on(event, listener) { (listeners[event] ??= []).push(listener) },
      destroy() {},
    }
  }

  /** A response `sendJson`/`fail` can write to. */
  function fakeResponse() {
    return {
      statusCode: 0,
      headers: {},
      writableEnded: false,
      destroyed: false,
      writeHead(status, headers) {
        this.statusCode = status
        this.headers = headers ?? {}
      },
      end(body) {
        this.json = body === undefined ? undefined : JSON.parse(body)
        this.writableEnded = true
      },
    }
  }

  /**
   * One call against a route, as the router makes it: handler(request,
   * response, url).
   *
   * @param {{ path: string, handler: Function }} route - the route under test.
   * @param {unknown} body - JSON body.
   * @returns {Promise<object>} the fake response.
   */
  async function call(route, body) {
    const response = fakeResponse()
    const url = new URL(route.path, 'http://localhost')
    await route.handler(fakeRequest('POST', route.path, body), response, url)
    return response
  }

  // One crop: the reader asks for the picture of one mark.
  const single = await call(cropRoute, {
    book: 'b',
    code: 'c01',
    id: 'q-1',
    page: 1,
    rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
  })
  ok('POST /pdfdesk/question-crop answers 200 with the rendered crop',
    single.statusCode === 200 && single.json.ok === true && single.json.path === cropPath,
    { status: single.statusCode, json: single.json })

  // Batch: the session seed wants a picture for every existing mark.
  const batch = await call(cropsRoute, { book: 'b', code: 'c01' })
  ok('POST /pdfdesk/question-crops answers 200 with one item for one mark',
    batch.statusCode === 200 && batch.json.ok === true && batch.json.items.length === 1,
    { status: batch.statusCode, json: batch.json })
  ok('the batch reports the true total and is not truncated',
    batch.json.total === 1 && batch.json.truncated === false, batch.json)
  ok('the batch item names the mark and its crop file',
    batch.json.items[0].id === 'q-1'
      && batch.json.items[0].path === join(work, '.pdfdesk', 'questions', 'b', 'c01', 'crops', 'q-1.webp'),
    batch.json.items[0])
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
