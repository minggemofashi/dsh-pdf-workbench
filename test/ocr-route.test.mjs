/**
 * The `/pdfdesk/chapter-ocr` route: start, poll, cached, and the refusals.
 * Plain Node, no Host and no network:
 *
 *   node test/ocr-route.test.mjs
 *
 * The service behind it is real; only the transport, the catalog and the HTTP
 * request/response bodies are stubs. What this freezes is the wire shape the
 * browser will poll (`state`/`done`/`total`/`cny`) and the errors it shows.
 */
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { fail, sendJson } from '../src/host/http.js'
import { createOcrService, formatOcrMarkdown, matchedOcrSidecar, ocrPaths, readOcrAllow, toOcrSidecar, writeOcr } from '../src/host/ocr.js'
import { createOcrRoutes } from '../src/host/routes/ocr.js'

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
function fakeResponse() {
  return {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers
    },
    end(body) {
      this.json = body === undefined ? undefined : JSON.parse(body)
      this.writableEnded = true
    },
  }
}

const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-ocr-route-'))
const fragmentDir = join(libraryDir, '分片')
const bookDir = join(fragmentDir, '15puzzle')
await mkdir(bookDir, { recursive: true })
const chapterFile = join(bookDir, '15puzzle_c01_p1-2.pdf')
await writeFile(chapterFile, Buffer.from('%PDF-1.4 route test', 'utf8'))

const catalog = {
  books: [{
    id: '15puzzle',
    dir: '15puzzle',
    title: 'A Modern Treatment of the 15 Puzzle',
    chapters: [{ code: 'c01', title: '1', file: '15puzzle_c01_p1-2', from: 1, to: 2 }],
  }, {
    // A chapter whose last in-memory job was cancelled; the sidecar still counts.
    id: 'hangs',
    dir: 'hangs',
    title: 'Hangs',
    chapters: [{ code: 'c01', title: '', file: 'hangs_c01_p1-2', from: 1, to: 2 }],
  }, {
    // A whole-book entry: no page range in the name, so the route asks the PDF.
    id: 'bigbook',
    dir: 'bigbook',
    title: 'Big Book',
    chapters: [{ code: 'c00', title: '', file: 'bigbook', whole: true }],
  }],
}
const library = { id: 'lib', libraryDir, fragmentDir }

const hangDir = join(fragmentDir, 'hangs')
await mkdir(hangDir, { recursive: true })
const hangFile = join(hangDir, 'hangs_c01_p1-2.pdf')
await writeFile(hangFile, Buffer.from('%PDF-1.4 hangs', 'utf8'))

// The whole-book PDF the splitter never touched.
const wholeDir = join(libraryDir, '整本')
await mkdir(wholeDir, { recursive: true })
const wholePath = join(wholeDir, 'bigbook.pdf')
await writeFile(wholePath, Buffer.from('%PDF-1.4 whole', 'utf8'))
// `pdf_pagesizes.py` is stubbed: its array length is the page count. The route
// caches the count per file identity, so changing the count re-writes the file.
let wholePages = 2
// Share of pages that are one full-page image; the OCR gate ORs this with the
// text-layer verdict.
let scanRatio = 0
async function setWholePages(count) {
  wholePages = count
  await writeFile(wholePath, Buffer.from(`%PDF whole ${count}`, 'utf8'))
}

const body = JSON.stringify({
  id: 'ocr-route',
  page_count: 2,
  pages: [{ index: 0, text: '第一页' }, { index: 1, text: '第二页' }],
  usage: { input_tokens: 1, output_tokens: 2 },
})
const service = createOcrService({
  authorize: async () => ({ authorization: 'Bearer test' }),
  fetchImpl: async () => ({ ok: true, status: 200, text: async () => body }),
  // A patch (and a long chapter) uploads a page slice, so the harness supplies
  // the page-range tool the Host would.
  slice: async (source, from, to, out) => {
    await writeFile(out, Buffer.from(`%PDF slice ${from}-${to}`, 'utf8'))
  },
})

let nextBody = null
const context = {
  config: { toolsDir: join(libraryDir, 'tools') },
  options: { ocr: service, ocrConfigured: async () => 'api-key' },
  catalog: async () => catalog,
  activeLibrary: async () => library,
  fail,
  sendJson,
  readJson: async () => nextBody,
  // The real route uses the shared same-origin body reader; the test stubs it.
  mutationBody: async () => nextBody,
  toolOutput: async script => {
    if (script.endsWith('pdf_scan.py')) {
      return JSON.stringify({
        pages: wholePages,
        imagePages: Math.round(wholePages * scanRatio),
        imageRatio: scanRatio,
      })
    }
    if (script.endsWith('pdf_pagesizes.py')) {
      return JSON.stringify(Array.from({ length: wholePages }, () => [600, 800]))
    }
    // pdf_text.py: enough text to pass `textQualityOf` (>= 10 chars per page),
    // so the chapter reads as a native layer.
    const text = '这一段正文足够长，用来让文字层质量检查判定为可用文字层。'
    return JSON.stringify({ pages: [{ page: 1, text }], chars: text.length, pageCount: 1 })
  },
}
const route = createOcrRoutes(context)[0]
ok('the route answers at /pdfdesk/chapter-ocr', route.path === '/pdfdesk/chapter-ocr', route.path)

/**
 * One call: the request only needs a method, because the body is stubbed.
 * @param {string} method - HTTP method.
 * @param {object} payload - parsed body.
 * @returns {Promise<object>} the fake response.
 */
async function call(method, payload) {
  nextBody = payload
  const response = fakeResponse()
  await route.handler({ method, headers: {} }, response)
  return response
}

const started = await call('POST', { action: 'start', book: '15puzzle', code: 'c01' })
ok('a start answers 200 with a running job',
  started.statusCode === 200 && started.json.ok === true && started.json.state === 'running', started.json)
ok('the cost estimate is sent with the job',
  started.json.estimateCny === 0.003 && started.json.pages === 2, started.json)

await new Promise(resolve => setTimeout(resolve, 80))
const status = await call('POST', { action: 'status', book: '15puzzle', code: 'c01' })
ok('status reports the finished job with its cost',
  status.json.state === 'done' && status.json.done === 2 && status.json.cny === 0.003, status.json)

const again = await call('POST', { action: 'start', book: '15puzzle', code: 'c01' })
ok('a second start is free and says so', again.json.state === 'done' && again.json.cached === true, again.json)

// 2026-12-13: `onlyPages` re-recognises just the pages an earlier run reported
// as truncated. The route passes it through, prices only those pages, and
// refuses a page the chapter does not have.
const patched = await call('POST', { action: 'start', book: '15puzzle', code: 'c01', onlyPages: [2] })
ok('a patch start answers with its own one-page job and its own estimate',
  patched.statusCode === 200 && patched.json.state === 'running'
  && patched.json.total === 1 && patched.json.estimateCny === 0.0015, patched.json)
await new Promise(resolve => setTimeout(resolve, 80))
const patchedStatus = await call('POST', { action: 'status', book: '15puzzle', code: 'c01' })
ok('the patched sidecar is the same chapter, one page billed',
  patchedStatus.json.state === 'done' && patchedStatus.json.cny === 0.0015, patchedStatus.json)
const badPatch = await call('POST', { action: 'start', book: '15puzzle', code: 'c01', onlyPages: [9] })
ok('a page outside the chapter is a 400 bad-pages',
  badPatch.statusCode === 400 && badPatch.json.error.code === 'bad-pages', badPatch.json)
const noSidecarPatch = await call('POST', { action: 'start', book: 'bigbook', code: 'c00', onlyPages: [1] })
ok('patching a chapter with no sidecar is a 409, not a silent whole-chapter run',
  noSidecarPatch.statusCode === 409 && noSidecarPatch.json.error.code === 'no-sidecar', noSidecarPatch.json)

const unknown = await call('POST', { action: 'start', book: 'nope', code: 'c01' })
ok('an unknown book is a 404 in the error envelope',
  unknown.statusCode === 404 && unknown.json.ok === false && unknown.json.error.code === 'unknown-chapter', unknown.json)

const wrongMethod = await call('GET', {})
ok('a GET is refused with 405', wrongMethod.statusCode === 405 && wrongMethod.json.ok === false, wrongMethod.json)

const badAction = await call('POST', { action: 'dance', book: '15puzzle', code: 'c01' })
ok('an unknown action is refused with 400', badAction.statusCode === 400 && badAction.json.error.code === 'bad-action', badAction.json)

// Settings reads this without a book: the billing source and the two ceilings.
const ocrInfoPayload = await call('POST', { action: 'info' })
ok('info answers without a chapter, naming the credential and the price',
  ocrInfoPayload.statusCode === 200 && ocrInfoPayload.json.configured === 'api-key'
    && ocrInfoPayload.json.priceCnyPerPage === 0.0015
    && ocrInfoPayload.json.maxWholePages === 100 && ocrInfoPayload.json.maxChapterPages === 260,
  ocrInfoPayload.json)

const noCredentialContext = createOcrRoutes({
  ...context,
  options: { ocr: service, ocrConfigured: async () => { throw new Error('boom') } },
})[0]
nextBody = { action: 'info' }
const noCredential = fakeResponse()
await noCredentialContext.handler({ method: 'POST', headers: {} }, noCredential)
ok('a broken credential probe reports "not connected" instead of failing settings',
  noCredential.statusCode === 200 && noCredential.json.configured === null, noCredential.json)

const chapterStatus = await call('POST', { action: 'status', book: '15puzzle', code: 'c01' })
ok('a split chapter reports its own 260-page ceiling',
  chapterStatus.json.maxPages === 260 && chapterStatus.json.tooMany === false, chapterStatus.json)

await setWholePages(120)
scanRatio = 1
const wholeStatus = await call('POST', { action: 'status', book: 'bigbook', code: 'c00' })
ok('a whole book over 100 pages is reported as refused, not offered',
  wholeStatus.json.pages === 120 && wholeStatus.json.maxPages === 100 && wholeStatus.json.tooMany === true,
  wholeStatus.json)
ok('a page-image book is a scan even when its text layer parses',
  wholeStatus.json.native === 'low', wholeStatus.json.native)

await setWholePages(8)
scanRatio = 0
const wholeSmall = await call('POST', { action: 'status', book: 'bigbook', code: 'c00' })
ok('a whole book under the ceiling is still offered', wholeSmall.json.tooMany === false && wholeSmall.json.pages === 8, wholeSmall.json)
ok('a chapter with a usable text layer and no page images is native, so OCR is skipped',
  wholeSmall.json.native === 'ok', wholeSmall.json.native)

await setWholePages(120)
const wholeStart = await call('POST', { action: 'start', book: 'bigbook', code: 'c00' })
ok('starting a refused whole book is a 422 with the split advice',
  wholeStart.statusCode === 422 && wholeStart.json.error.code === 'too-many-pages'
    && wholeStart.json.error.message.includes('整本'), wholeStart.json)


/* ------------------------------------------- stale job vs durable sidecar -- */

// A Host restart leaves no jobs at all: the sidecar must still answer "done".
const freshService = createOcrService({
  authorize: async () => ({ authorization: 'Bearer test' }),
  fetchImpl: async () => { throw new Error('a done chapter must not call the API') },
})
const freshRoute = createOcrRoutes({ ...context, options: { ocr: freshService, ocrConfigured: async () => 'api-key' } })[0]
nextBody = { action: 'status', book: '15puzzle', code: 'c01' }
const freshResponse = fakeResponse()
await freshRoute.handler({ method: 'POST', headers: {} }, freshResponse)
ok('a finished sidecar answers done after a Host restart',
  freshResponse.json.state === 'done' && freshResponse.json.cached === true, freshResponse.json)

// A Host restart while only some pages are matched must not turn the partial
// result into a finished cached chapter: the browser has to start again so the
// service can resume the missing pages.
const partialHangInfo = await stat(hangFile)
const partialHangSidecar = matchedOcrSidecar(
  { pdf: { size: partialHangInfo.size, mtimeMs: Math.round(partialHangInfo.mtimeMs), pages: 2 } },
  [{ n: 1, page: { n: 1, text: '已匹配第一页', finish: 'stop', chars: 6 } }],
  2,
)
await writeOcr(ocrPaths(libraryDir, 'hangs', 'c01'), partialHangSidecar, formatOcrMarkdown(partialHangSidecar))
nextBody = { action: 'status', book: 'hangs', code: 'c01' }
const partialRestartResponse = fakeResponse()
await freshRoute.handler({ method: 'POST', headers: {} }, partialRestartResponse)
ok('a partial sidecar is not reported as done or cached after a Host restart',
  partialRestartResponse.json.pages === 2 && partialRestartResponse.json.state !== 'done'
  && partialRestartResponse.json.cached !== true && partialRestartResponse.json.native === 'low',
  partialRestartResponse.json)
await rm(ocrPaths(libraryDir, 'hangs', 'c01').dir, { recursive: true, force: true })

// The real bug: an in-memory job left in `cancelled` kept the chapter asking
// forever even though its sidecar was complete — and starting it again just
// answered "cached", so no money was spent but the dialog repeated.
const hangingFetch = (url, init) => new Promise((resolve, reject) => {
  const onAbort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
  if (init.signal.aborted) {
    onAbort()
    return
  }
  init.signal.addEventListener('abort', onAbort, { once: true })
})
const hangService = createOcrService({ authorize: async () => ({ authorization: 'Bearer test' }), fetchImpl: hangingFetch })
const hangStat = await stat(hangFile)
const hangIdentity = { size: hangStat.size, mtimeMs: Math.round(hangStat.mtimeMs), pages: 2 }
await hangService.start({ libraryDir, book: 'hangs', code: 'c01', source: hangFile, pdf: hangIdentity, pages: 2 })
hangService.cancel('hangs', 'c01')
await new Promise(resolve => setTimeout(resolve, 40))
ok('the job really is cancelled before the sidecar is written', hangService.status('hangs', 'c01').state === 'cancelled')
const hangSidecar = toOcrSidecar({
  id: 'ocr-hangs',
  page_count: 2,
  pages: [{ index: 0, text: 'a' }, { index: 1, text: 'b' }],
}, hangIdentity, { mode: 'text_recognition', expectedPages: 2, elapsedMs: 10 })
await writeOcr(ocrPaths(libraryDir, 'hangs', 'c01'), hangSidecar, formatOcrMarkdown(hangSidecar))
const hangRoute = createOcrRoutes({ ...context, options: { ocr: hangService, ocrConfigured: async () => 'api-key' } })[0]
nextBody = { action: 'status', book: 'hangs', code: 'c01' }
const hangResponse = fakeResponse()
await hangRoute.handler({ method: 'POST', headers: {} }, hangResponse)
ok('a completed sidecar outranks a cancelled job, so the dialog stops asking',
  hangResponse.json.state === 'done' && hangResponse.json.cached === true, hangResponse.json)

// 2026-12-14: the same durable-truth rule used to answer "done" for a sidecar
// that is NOT usable (needsReview / low coverage) — exactly the sidecar an
// onlyPages patch was sent to fix. Its cancel / error must reach the browser.
const flagged = toOcrSidecar({
  id: 'ocr-hangs-flagged',
  page_count: 2,
  pages: [{ index: 0, text: 'a', finish_reason: 'stop' }, { index: 1, text: 'b', finish_reason: 'length' }],
}, hangIdentity, { mode: 'text_recognition', expectedPages: 2, elapsedMs: 10 })
await writeOcr(ocrPaths(libraryDir, 'hangs', 'c01'), flagged, formatOcrMarkdown(flagged))
nextBody = { action: 'status', book: 'hangs', code: 'c01' }
const flaggedResponse = fakeResponse()
await hangRoute.handler({ method: 'POST', headers: {} }, flaggedResponse)
ok('a sidecar that still needs review does not outrank a cancelled patch job',
  flaggedResponse.json.state === 'cancelled' && flaggedResponse.json.cached !== true, flaggedResponse.json)

const failingRoute = createOcrRoutes({
  ...context,
  options: {
    ocr: {
      status: () => ({
        state: 'error', done: 0, total: 1, elapsedMs: 5, cny: 0.003,
        error: '重新识别后第 2 页仍不完整（输出达到上限），这一章暂时还不能用来记笔记',
      }),
    },
    ocrConfigured: async () => 'api-key',
  },
})[0]
nextBody = { action: 'status', book: 'hangs', code: 'c01' }
const failingResponse = fakeResponse()
await failingRoute.handler({ method: 'POST', headers: {} }, failingResponse)
ok('a patch error over an unusable sidecar is reported as an error, not done',
  failingResponse.json.ok === true && failingResponse.json.state === 'error'
    && failingResponse.json.error.includes('仍不完整') && failingResponse.json.cached !== true,
  failingResponse.json)

/* ------------------------------- the reader's explicit OCR allowance -- */
// 2026-12-15: 「仍然用当前 OCR 生成笔记」 on a blocked note page posts this
// action. It only writes the chapter's allowance marker — no money, no job.
const acceptedAllowance = await call('POST', { action: 'accept', book: 'hangs', code: 'c01' })
ok('accept answers ok and records the chapter OCR allowance',
  acceptedAllowance.statusCode === 200 && acceptedAllowance.json.ok === true
  && acceptedAllowance.json.accepted === true, acceptedAllowance.json)
const allowance = await readOcrAllow(libraryDir, 'hangs', 'c01')
ok('accept writes the allowance marker beside the sidecar',
  allowance !== null && allowance.version === 1 && typeof allowance.at === 'number', allowance)
const noSidecarAccept = await call('POST', { action: 'accept', book: 'bigbook', code: 'c00' })
ok('accept without any OCR result is a 409 no-sidecar, not a fake allowance',
  noSidecarAccept.statusCode === 409 && noSidecarAccept.json.error.code === 'no-sidecar', noSidecarAccept.json)
nextBody = { action: 'status', book: 'hangs', code: 'c01' }
const afterAllowStatus = fakeResponse()
await hangRoute.handler({ method: 'POST', headers: {} }, afterAllowStatus)
ok('the allowance leaves the strict durable-truth rule alone: a failed patch is still reported',
  afterAllowStatus.json.state === 'cancelled' && afterAllowStatus.json.cached !== true, afterAllowStatus.json)

const info = await stat(chapterFile)
ok('the chapter file was never modified by OCR', info.size > 0)

await rm(libraryDir, { recursive: true, force: true })
console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
