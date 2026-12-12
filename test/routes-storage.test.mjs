/**
 * S0 route freeze: the fifteen `/pdfdesk/*` endpoints owned by
 * `src/host/routes/storage.js`, exercised through the real `createHandler`
 * boundary.
 *
 *   node test/routes-storage.test.mjs
 *
 * `routes/storage.js` is being split into five domains (duplicates, reveal,
 * import snapshots, exports, backup), which leaves the three `storage`
 * endpoints behind; this file is the freeze every slice must keep passing. It
 * only says what the routes answer today: one handler per endpoint, the method
 * guard that lives inside the handler, the missing-parameter statuses, and the
 * reads an empty library and an empty data folder can already answer. No store
 * contents are asserted — a moved handler must not change a single one of these
 * answers.
 *
 * The handler is built here on purpose: `createRouteTable` refuses a duplicate
 * path, so "construction did not throw" is the one check that proves no two
 * routes registered the same path. The architecture snapshot de-duplicates the
 * path list and cannot see a duplicate, which is why this test exists.
 *
 * The two file-manager hooks are injected as no-ops: `POST /reveal` and
 * `POST /library/reveal` would otherwise open Explorer on a real machine.
 *
 * Plain Node, a temp library, no network, nothing written to the repository.
 * Exit: 0 = every check passes, 1 = at least one failed.
 *
 * @module dsh-pdf-workbench/test/routes-storage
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
 *
 * The JSON body is optional: when one is given it arrives as a single `data`
 * chunk (a Buffer, which is what `readJson` collects) followed by `end`. Both
 * are emitted from a timer because `readJson` only subscribes once the route
 * handler has awaited its way into `mutationBody`, and a macrotask always runs
 * after that. The stream ends even without a body, so a route that reads one
 * the test did not pass answers `400 invalid-body` instead of hanging the run.
 *
 * @param {string} method - HTTP method.
 * @param {string} url - request target.
 * @param {unknown} [body] - JSON body to deliver; omitted means no content.
 * @returns {object} the fake inbound message.
 */
function fakeRequest(method, url, body) {
  const listeners = {}
  const emit = (event, value) => {
    for (const listener of listeners[event] ?? []) listener(value)
  }
  setTimeout(() => {
    if (body !== undefined) emit('data', Buffer.from(JSON.stringify(body), 'utf8'))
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

/**
 * A response `sendJson`/`fail`/`sendBytes` can write to.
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

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-storage-routes-'))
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
      // Neither route may open a file manager during a test run.
      revealFile: () => {},
      revealDirectory: () => {},
    })
  } catch (error) {
    buildError = error
  }

  /**
   * One end-to-end request against the built handler.
   * @param {string} method - HTTP method.
   * @param {string} path - request target.
   * @param {unknown} [body] - JSON body, for the routes that read one.
   * @returns {Promise<{ status: number, body: string, json: object | null }>} the answer.
   */
  async function call(method, path, body) {
    const response = fakeResponse()
    await handler(fakeRequest(method, path, body), response)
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
      ['GET', '/pdfdesk/backup'],
      ['POST', '/pdfdesk/exports'],
      ['GET', '/pdfdesk/reveal'],
      ['POST', '/pdfdesk/storage'],
      ['GET', '/pdfdesk/storage/clean'],
      ['GET', '/pdfdesk/exports/delete'],
      ['GET', '/pdfdesk/library/reveal'],
      ['GET', '/pdfdesk/storage/prune'],
      ['POST', '/pdfdesk/import-snapshots'],
      ['GET', '/pdfdesk/import-snapshots/restore'],
      ['POST', '/pdfdesk/duplicates'],
      ['GET', '/pdfdesk/library-export'],
      ['GET', '/pdfdesk/pdf-export'],
    ]
    for (const [method, path] of wrongMethods) {
      const answer = await call(method, path)
      ok(`${method} ${path} is a 405 method-not-allowed`,
        answer.status === 405 && answer.json?.error?.code === 'method-not-allowed', answer.json)
    }

    // ------------------------------------------------ backup --
    // No imported settings and no package on disk: both are refusals, not 500s.
    const settings = await call('GET', '/pdfdesk/backup/settings')
    ok('GET /pdfdesk/backup/settings without an imported file is a 404 missing-settings',
      settings.status === 404 && settings.json?.error?.code === 'missing-settings', settings.json)

    const backupFile = await call('GET', '/pdfdesk/backup/file?name=bad')
    ok('GET /pdfdesk/backup/file with a foreign name is a 400 invalid-name',
      backupFile.status === 400 && backupFile.json?.error?.code === 'invalid-name', backupFile.json)

    const backup = await call('POST', '/pdfdesk/backup', {})
    ok('POST /pdfdesk/backup without an action is a 400 unknown-action',
      backup.status === 400 && backup.json?.error?.code === 'unknown-action', backup.json)

    // ------------------------------------------------ exports --
    const exports = await call('GET', '/pdfdesk/exports')
    ok('GET /pdfdesk/exports on an empty data folder is a 200',
      exports.status === 200 && exports.json?.ok === true, exports.json)

    const exportsDelete = await call('POST', '/pdfdesk/exports/delete', {})
    ok('POST /pdfdesk/exports/delete without a name is a 400 invalid-name',
      exportsDelete.status === 400 && exportsDelete.json?.error?.code === 'invalid-name', exportsDelete.json)

    // ------------------------------------------------ reveal --
    const reveal = await call('POST', '/pdfdesk/reveal', {})
    ok('POST /pdfdesk/reveal without a name is a 400 invalid-name',
      reveal.status === 400 && reveal.json?.error?.code === 'invalid-name', reveal.json)

    // The injected no-op is what keeps this from opening Explorer; the route only
    // answers 200 once it reached the hook.
    const libraryReveal = await call('POST', '/pdfdesk/library/reveal', {})
    ok('POST /pdfdesk/library/reveal on the active library is a 200',
      libraryReveal.status === 200 && libraryReveal.json?.ok === true, libraryReveal.json)

    // ------------------------------------------------ storage --
    const storage = await call('GET', '/pdfdesk/storage')
    ok('GET /pdfdesk/storage on an empty data folder is a 200',
      storage.status === 200 && storage.json?.ok === true, storage.json)

    const clean = await call('POST', '/pdfdesk/storage/clean')
    ok('POST /pdfdesk/storage/clean with nothing to remove is a 200',
      clean.status === 200 && clean.json?.ok === true, clean.json)

    const prune = await call('POST', '/pdfdesk/storage/prune', {})
    ok('POST /pdfdesk/storage/prune without a target is a 400 bad-target',
      prune.status === 400 && prune.json?.error?.code === 'bad-target', prune.json)

    // ------------------------------------------------ import snapshots / duplicates --
    const snapshots = await call('GET', '/pdfdesk/import-snapshots')
    ok('GET /pdfdesk/import-snapshots on an empty data folder is a 200',
      snapshots.status === 200 && snapshots.json?.ok === true, snapshots.json)

    const restore = await call('POST', '/pdfdesk/import-snapshots/restore', {})
    ok('POST /pdfdesk/import-snapshots/restore without a name is a 400 invalid-body',
      restore.status === 400 && restore.json?.error?.code === 'invalid-body', restore.json)

    const duplicates = await call('GET', '/pdfdesk/duplicates')
    ok('GET /pdfdesk/duplicates on an empty library is a 200',
      duplicates.status === 200 && duplicates.json?.ok === true, duplicates.json)

    // ------------------------------------------------ the 404 fallback --
    ok('a path no route owns is a 404 not-found',
      probe.status === 404 && probe.json?.error?.code === 'not-found', probe.json)
  }
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
