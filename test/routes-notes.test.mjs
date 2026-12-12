/**
 * S0 route freeze: the sixteen `/pdfdesk/*` endpoints owned by
 * `src/host/routes/notes.js`, exercised through the real `createHandler`
 * boundary.
 *
 *   node test/routes-notes.test.mjs
 *
 * `routes/notes.js` is being split into smaller modules; this file is the
 * freeze every slice must keep passing. It only says what the routes answer
 * today: one handler per endpoint, the method guard that lives inside the
 * handler, the missing-parameter statuses, and the three reads an empty library
 * can already answer. No store contents are asserted — a moved handler must not
 * change a single one of these answers.
 *
 * The handler is built here on purpose: `createRouteTable` refuses a duplicate
 * path, so "construction did not throw" is the one check that proves no two
 * routes registered the same path. The architecture snapshot de-duplicates the
 * path list and cannot see a duplicate, which is why this test exists.
 *
 * Plain Node, a temp library, no network, nothing written to the repository.
 * Exit: 0 = every check passes, 1 = at least one failed.
 *
 * @module dsh-pdf-workbench/test/routes-notes
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resolveConfig } from '../src/host/config.js'
import { createHandler } from '../src/host/routes.js'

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

/* --------------------------------------------------------------- harness -- */

/**
 * A request `isLoopback`/`isSameOrigin`/`readJson` accept.
 * @param {string} method - HTTP method.
 * @param {string} url - request target.
 * @returns {object} the fake inbound message.
 */
function fakeRequest(method, url) {
  const listeners = {}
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

/**
 * A response `sendJson`/`fail`/`sendNoteHtml` can write to.
 * @returns {object} the fake outbound message.
 */
function fakeResponse() {
  const response = {
    status: 0,
    body: '',
    headers: {},
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers) {
      response.status = status
      response.headers = headers ?? {}
    },
    end(chunk) {
      response.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : typeof chunk === 'string' ? chunk : ''
      response.writableEnded = true
    },
  }
  return response
}

/* --------------------------------------------------------------- checks -- */

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-routes-'))
try {
  const config = resolveConfig({ libraryDir: work, dataDir: join(work, 'data') })
  const library = {
    id: 'test',
    name: '',
    mode: 'math',
    libraryDir: work,
    fragmentDir: config.fragmentDir,
    artifactDir: config.artifactDir,
    coverDir: config.coverDir,
    indexPath: config.indexPath,
  }

  /** The handler under test, or null when construction failed. */
  let handler = null
  /** Why construction failed, for the assertion above it. */
  let buildError = null
  try {
    handler = createHandler(config, {
      libraries: {
        active: async () => library,
        list: async () => ({ items: [] }),
      },
    })
  } catch (error) {
    buildError = error
  }

  /**
   * One end-to-end request against the built handler.
   * @param {string} method - HTTP method.
   * @param {string} path - request target.
   * @returns {Promise<{ status: number, body: string, json: object | null }>} the answer.
   */
  async function call(method, path) {
    const response = fakeResponse()
    await handler(fakeRequest(method, path), response)
    let json = null
    try {
      json = JSON.parse(response.body)
    } catch {
      json = null
    }
    return { status: response.status, body: response.body, json }
  }

  // Proves the route table accepted every module exactly once: `createRouteTable`
  // throws on a repeated path, and the snapshot cannot (it stores a Set of paths).
  ok('creating the handler does not throw (no duplicate route path)',
    buildError === null && typeof handler === 'function',
    buildError === null ? undefined : String(buildError && buildError.message ? buildError.message : buildError))

  if (buildError === null) {
    // A request the router answers only after the whole table was built: if any
    // route threw while registering, nothing would answer here.
    const probe = await call('GET', '/pdfdesk/does-not-exist')
    ok('the built handler answers a request', probe.status === 404,
      { status: probe.status, body: probe.body.slice(0, 200) })

    // ------------------------------------------------ the method guards --
    // Every endpoint keeps its guard inside the handler; a split must not turn
    // one of these into a fall-through to another route.
    const wrongMethods = [
      ['POST', '/pdfdesk/questions'],
      ['POST', '/pdfdesk/book-ids'],
      ['GET', '/pdfdesk/book-ids/repair'],
      ['POST', '/pdfdesk/journal'],
      ['POST', '/pdfdesk/bookmarks'],
      ['PATCH', '/pdfdesk/blanks'],
      ['POST', '/pdfdesk/concepts'],
      ['POST', '/pdfdesk/concepts/session'],
      ['GET', '/pdfdesk/concepts/mark'],
      ['POST', '/pdfdesk/year-stats'],
      ['GET', '/pdfdesk/book-rename'],
      ['PUT', '/pdfdesk/notebook'],
      ['PUT', '/pdfdesk/note-task'],
      ['GET', '/pdfdesk/note-preview'],
      ['POST', '/pdfdesk/note-html'],
      ['GET', '/pdfdesk/answer-card'],
    ]
    for (const [method, path] of wrongMethods) {
      const answer = await call(method, path)
      ok(`${method} ${path} is a 405 method-not-allowed`,
        answer.status === 405 && answer.json?.error?.code === 'method-not-allowed', answer.json)
    }

    // ------------------------------------------------ the missing args --
    // A read without its chapter query is refused before any store is touched;
    // the codes that come from `chapterFromQuery` are plain 400s here.
    const missingChapter = [
      '/pdfdesk/questions',
      '/pdfdesk/bookmarks',
      '/pdfdesk/blanks',
      '/pdfdesk/notebook',
      '/pdfdesk/note-html',
    ]
    for (const path of missingChapter) {
      const answer = await call('GET', path)
      ok(`GET ${path} without a chapter is a 400`, answer.status === 400, answer.json)
    }

    const concepts = await call('GET', '/pdfdesk/concepts')
    ok('GET /pdfdesk/concepts without a book is a 400 invalid-book',
      concepts.status === 400 && concepts.json?.error?.code === 'invalid-book', concepts.json)

    const year = await call('GET', '/pdfdesk/year-stats')
    ok('GET /pdfdesk/year-stats without a year is a 400 invalid-year',
      year.status === 400 && year.json?.error?.code === 'invalid-year', year.json)

    const unknownTask = await call('GET', '/pdfdesk/note-task?task=missing')
    ok('GET /pdfdesk/note-task with an unknown task is a 404 unknown-task',
      unknownTask.status === 404 && unknownTask.json?.error?.code === 'unknown-task', unknownTask.json)

    // ------------------------------------------------ empty-library reads --
    const bookIds = await call('GET', '/pdfdesk/book-ids')
    ok('GET /pdfdesk/book-ids on an empty library is a 200',
      bookIds.status === 200 && bookIds.json?.ok === true, bookIds.json)

    const journal = await call('GET', '/pdfdesk/journal')
    ok('GET /pdfdesk/journal on an empty library is a 200',
      journal.status === 200 && journal.json?.ok === true, journal.json)

    const session = await call('GET', '/pdfdesk/concepts/session')
    ok('GET /pdfdesk/concepts/session on an empty library is a 200',
      session.status === 200 && session.json?.ok === true, session.json)

    // ------------------------------------------------ the 404 fallback --
    ok('a path no route owns is a 404 not-found',
      probe.status === 404 && probe.json?.error?.code === 'not-found', probe.json)
  }
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
