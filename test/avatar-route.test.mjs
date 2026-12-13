/**
 * The chat avatar's account route: `GET /pdfdesk/avatar`.
 *
 *   node test/avatar-route.test.mjs
 *
 * The route lives in `src/host/routes/bootstrap.js` (the browser's boot
 * domain). It is read-only and always answers `{ ok: true, url }`:
 *
 *   - a ready account profile with a usable picture returns that URL;
 *   - no account service, a signed-out account, a failed read, a null profile
 *     and a malformed/unsafe URL all return `url: ''` on a 200;
 *   - the method guard is 405, and the response is never cached.
 *
 * The account service itself is injected: this test never talks to Platform.
 * Plain Node, a temp library, nothing written to the repository.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 *
 * @module dsh-pdf-workbench/test/avatar-route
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
 * A request `isLoopback`/`isSameOrigin` accept.
 * @param {string} method - HTTP method.
 * @param {string} url - request target.
 * @param {Record<string, string>} [headers] - extra request headers.
 * @returns {object} the fake inbound message.
 */
function fakeRequest(method, url, headers = {}) {
  return {
    method,
    url,
    headers: {
      host: '127.0.0.1:53276',
      origin: 'http://127.0.0.1:53276',
      'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      ...headers,
    },
    socket: { remoteAddress: '127.0.0.1' },
    on() {},
    destroy() {},
  }
}

/**
 * A response `sendJson`/`fail` can write to.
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

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-avatar-route-'))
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
  const libraries = {
    active: async () => library,
    list: async () => ({ items: [] }),
  }

  /**
   * Build one handler with an injected account bridge.
   * @param {Function | undefined} accountProfile - the bridge, or undefined to omit it.
   * @returns {{ handler: Function | null, error: Error | null }} the built handler.
   */
  function build(accountProfile) {
    try {
      return {
        handler: createHandler(config, {
          libraries,
          ...(accountProfile === undefined ? {} : { accountProfile }),
        }),
        error: null,
      }
    } catch (error) {
      return { handler: null, error }
    }
  }

  /**
   * One request against a built handler.
   * @param {Function} handler - the handler under test.
   * @param {string} method - HTTP method.
   * @param {string} [headers] - extra request headers.
   * @returns {Promise<{ status: number, headers: object, json: object | null }>} the answer.
   */
  async function call(handler, method, headers) {
    const response = fakeResponse()
    await handler(fakeRequest(method, '/pdfdesk/avatar', headers), response)
    let json = null
    try {
      json = JSON.parse(response.body)
    } catch {
      json = null
    }
    return { status: response.status, headers: response.headers, json }
  }

  /* -------------------------------------------------------- construction -- */
  const ready = build(async () => ({ avatarUrl: 'https://example.com/me.png' }))
  ok('the handler builds with the avatar route registered',
    ready.error === null && typeof ready.handler === 'function',
    ready.error === null ? undefined : String(ready.error && ready.error.message))

  /* ------------------------------------------------------------- success -- */
  let seenLocale = ''
  const withPicture = build(async locale => {
    seenLocale = locale
    return { avatarUrl: 'https://example.com/me.png' }
  })
  const picture = await call(withPicture.handler, 'GET')
  ok('a ready account picture returns its URL',
    picture.status === 200 && picture.json !== null && picture.json.ok === true
    && picture.json.url === 'https://example.com/me.png', picture)
  ok('the answer carries only ok and url, never the profile identity',
    picture.json !== null && Object.keys(picture.json).sort().join(',') === 'ok,url', picture.json)
  ok('the browser locale is passed to the account bridge',
    seenLocale === 'zh-CN', seenLocale)
  ok('the picture answer is never cached',
    picture.headers['cache-control'] === 'no-store', picture.headers)

  /* --------------------------------------------------------- empty cases -- */
  const noService = await call(build(undefined).handler, 'GET')
  ok('a Host without the account service answers an empty URL on a 200',
    noService.status === 200 && noService.json !== null && noService.json.ok === true
    && noService.json.url === '', noService)

  const signedOut = await call(build(async () => null).handler, 'GET')
  ok('a signed-out/null profile answers an empty URL on a 200',
    signedOut.status === 200 && signedOut.json !== null && signedOut.json.ok === true
    && signedOut.json.url === '', signedOut)

  const failed = await call(build(async () => ({ status: 'failed' })).handler, 'GET')
  ok('a failed profile read answers an empty URL on a 200',
    failed.status === 200 && failed.json !== null && failed.json.ok === true
    && failed.json.url === '', failed)

  const thrown = await call(build(async () => { throw new Error('platform down') }).handler, 'GET')
  ok('a thrown account read answers an empty URL on a 200 instead of 500',
    thrown.status === 200 && thrown.json !== null && thrown.json.ok === true
    && thrown.json.url === '', thrown)

  const noPicture = await call(build(async () => ({ avatarUrl: '' })).handler, 'GET')
  ok('a profile without a picture answers an empty URL',
    noPicture.status === 200 && noPicture.json !== null && noPicture.json.url === '', noPicture)

  /* ------------------------------------------------------------ sanitize -- */
  for (const [label, url] of [
    ['javascript:', 'javascript:alert(1)'],
    ['file:', 'file:///C:/secret.png'],
    ['a relative path', '//example.com/me.png'],
  ]) {
    const unsafe = await call(build(async () => ({ avatarUrl: url })).handler, 'GET')
    ok(`an unusable picture URL (${label}) is dropped`,
      unsafe.status === 200 && unsafe.json !== null && unsafe.json.url === '', unsafe)
  }
  const inline = await call(build(async () => ({ avatarUrl: 'data:image/png;base64,AAAA' })).handler, 'GET')
  ok('an inline data:image picture is kept',
    inline.status === 200 && inline.json !== null && inline.json.url === 'data:image/png;base64,AAAA', inline)

  /* ---------------------------------------------------------- method guard -- */
  const post = await call(build(async () => ({ avatarUrl: 'https://example.com/me.png' })).handler, 'POST')
  ok('a non-GET request is refused with 405',
    post.status === 405 && post.json !== null && post.json.ok === false, post)
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`AVATAR ROUTE FAILED (${failures})`)
  process.exit(1)
}
console.log('avatar route ok')
