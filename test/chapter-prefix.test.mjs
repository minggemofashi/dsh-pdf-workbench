/**
 * P3-2a: the read-only `/pdfdesk/chapter-prefix` status route and the client
 * query/read helper.
 *
 *   node test/chapter-prefix.test.mjs
 *
 * Plain Node: a temp library with two chapter PDFs, a fake catalog, a fake
 * response, and `toolOutput` stubbed (no Python, no network). The one client
 * `fetch` is stubbed too, so nothing leaves this process.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chapter-prefix
 */
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  beginPrefixBuild,
  branchSessionId,
  CHAPTER_SESSIONS_FORMAT,
  endPrefixBuild,
  isPrefixBuilding,
  withoutBranchSession,
  writeChapterSessions,
} from '../src/host/chapter-sessions.js'
import { formatOcrMarkdown, ocrPaths, writeOcr } from '../src/host/ocr.js'
import { createChapterRoutes } from '../src/host/routes/chapter.js'
import { chapterPrefixQuery, readChapterPrefix } from '../src/client/features/chat/prefix.js'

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

/** Two JSON values are equal. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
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

/* ----------------------------------------------------------- fixtures -- */
const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-chapter-prefix-'))
const fragmentDir = join(libraryDir, '分片')
const bookDir = join(fragmentDir, 'book1')
await mkdir(bookDir, { recursive: true })
const chapterFile = join(bookDir, 'book1_c01_p1-2.pdf')
const scanFile = join(bookDir, 'book1_c02_p3-4.pdf')
await writeFile(chapterFile, Buffer.from('%PDF-1.4 chapter-prefix text', 'utf8'))
await writeFile(scanFile, Buffer.from('%PDF-1.4 chapter-prefix scan', 'utf8'))

const catalog = {
  books: [{
    id: 'book1',
    dir: 'book1',
    title: '一本书',
    chapters: [
      { code: 'c01', title: '1', file: 'book1_c01_p1-2', from: 1, to: 2 },
      { code: 'c02', title: '2', file: 'book1_c02_p3-4', from: 3, to: 4 },
    ],
  }],
}
const library = { id: 'lib', libraryDir, fragmentDir }

// Enough text to pass `textQualityOf` (>= 10 characters per page).
const CHAPTER_TEXT = '第一章正文。这里放足够长的中文，让文字层质量检查判定为可用文字层，而不是扫描页。'

const context = {
  config: { toolsDir: join(libraryDir, 'tools') },
  options: { ocr: null },
  catalog: async () => catalog,
  activeLibrary: async () => library,
  chapterPdf: async (lib, book, code) => {
    if (book !== 'book1') return null
    if (code === 'c01') return chapterFile
    if (code === 'c02') return scanFile
    return null
  },
  toolOutput: async (script, args) => {
    const source = typeof args?.[0] === 'string' ? args[0] : ''
    if (source.endsWith('book1_c02_p3-4.pdf')) {
      return JSON.stringify({ pages: [{ page: 1, text: '' }], chars: 0 })
    }
    return JSON.stringify({ pages: [{ page: 1, text: CHAPTER_TEXT }], chars: CHAPTER_TEXT.length })
  },
}

const routes = createChapterRoutes(context)
const route = routes.find(item => item.path === '/pdfdesk/chapter-prefix')

/**
 * One status call.
 * @param {string} method - HTTP method.
 * @param {object} [target] - route entry.
 * @param {string} [book] - book id.
 * @param {string} [code] - chapter code.
 * @returns {Promise<object>} the fake response.
 */
async function call(method, target = route, book = 'book1', code = 'c01') {
  const url = new URL(`http://127.0.0.1/pdfdesk/chapter-prefix?book=${encodeURIComponent(book)}&code=${encodeURIComponent(code)}`)
  const response = fakeResponse()
  await target.handler({ method, headers: {}, socket: { remoteAddress: '127.0.0.1' } }, response, url)
  return response
}

/* --------------------------------------------------- the route surface -- */
ok('the chapter routes gain one GET status route',
  route !== undefined && routes.length === 7, routes.map(item => item.path))

/* --------------------------------------- 1. no manifest: nothing built -- */
const missing = await call('GET')
ok('no sessions.json: 200 ok', missing.statusCode === 200 && missing.json.ok === true, missing.json)
ok('no sessions.json: prefix is missing', missing.json.prefix === 'missing', missing.json)
ok('no sessions.json: nothing is being built', missing.json.building === false, missing.json)
ok('no sessions.json: base is null', missing.json.base === null, missing.json)
ok('no sessions.json: branches is empty', JSON.stringify(missing.json.branches) === '{}', missing.json.branches)
ok('no sessions.json: OCR is missing', missing.json.ocr.state === 'missing'
  && missing.json.ocr.done === 0 && missing.json.ocr.total === 0, missing.json.ocr)
ok('a text chapter is not a scan', missing.json.scan === false, missing.json.scan)
ok('the response carries only the agreed fields',
  JSON.stringify(Object.keys(missing.json).sort()) === JSON.stringify(['base', 'branches', 'building', 'ocr', 'ok', 'prefix', 'scan'])
  && JSON.stringify(Object.keys(missing.json.ocr).sort()) === JSON.stringify(['done', 'state', 'total']),
  Object.keys(missing.json))
const cacheText = await readFile(join(libraryDir, '.pdfdesk', 'cache', 'book1', 'c01', 'text.md'), 'utf8').catch(() => '')
ok('the only write is the derived text.md cache', cacheText.includes('第一章正文'), cacheText.slice(0, 80))
const noSessions = await readFile(join(libraryDir, '.pdfdesk', 'cache', 'book1', 'c01', 'sessions.json'), 'utf8').catch(() => null)
ok('the status route never creates sessions.json', noSessions === null)

/* -------------------------------------- 2. a valid manifest: ready -- */
const initial = await stat(chapterFile)
const identity = { size: initial.size, mtimeMs: Math.round(initial.mtimeMs) }
await writeChapterSessions(libraryDir, 'book1', 'c01', {
  format: CHAPTER_SESSIONS_FORMAT,
  base: { id: 'session-base', atSeq: 3 },
  pdf: identity,
  branches: { qa: 's1', extract: 's2' },
})
const ready = await call('GET')
ok('a manifest matching the PDF: prefix ready', ready.json.prefix === 'ready', ready.json)
ok('a ready prefix returns the base id', ready.json.base !== null && ready.json.base.id === 'session-base', ready.json.base)
ok('a ready prefix returns the mode branches as stored',
  ready.json.branches.qa === 's1' && ready.json.branches.extract === 's2'
  && Object.keys(ready.json.branches).length === 2, ready.json.branches)
ok('a valid manifest does not fake OCR', ready.json.ocr.state === 'missing', ready.json.ocr)

/* ------------------- 2b. withoutBranchSession: forget one mode's branch -- */
// N7c 删除导读: the chapter map must keep every other mode's branch, drop the
// guide id and its section marker, and leave the caller's record untouched.
const guideRecord = {
  format: CHAPTER_SESSIONS_FORMAT,
  base: { id: 'session-base', atSeq: 3 },
  pdf: identity,
  branches: { guide: 'session-guide', qa: 'session-qa', exercise: 'session-exercise' },
  sections: { guide: true, qa: false },
}
const guideBefore = JSON.stringify(guideRecord)
const withoutGuide = withoutBranchSession(guideRecord)
same('withoutBranchSession drops the guide branch', branchSessionId(withoutGuide, 'guide'), '')
same('withoutBranchSession clears the guide section marker', withoutGuide.sections.guide, undefined)
same('withoutBranchSession keeps every other mode branch',
  withoutGuide.branches, { qa: 'session-qa', exercise: 'session-exercise' })
same('withoutBranchSession keeps the other section markers', withoutGuide.sections.qa, false)
same('withoutBranchSession keeps the rest of the map',
  [withoutGuide.format, withoutGuide.base, withoutGuide.pdf],
  [guideRecord.format, guideRecord.base, guideRecord.pdf])
ok('withoutBranchSession does not mutate its input', JSON.stringify(guideRecord) === guideBefore)
ok('withoutBranchSession defaults to the guide mode',
  branchSessionId(withoutBranchSession(guideRecord), 'guide') === '')
const noGuide = { format: CHAPTER_SESSIONS_FORMAT, branches: { qa: 'session-qa' } }
ok('withoutBranchSession is a no-op when the guide never forked',
  withoutBranchSession(noGuide) === noGuide)
const legacyRecord = { format: CHAPTER_SESSIONS_FORMAT, branches: { guide: 'session-guide' } }
same('an old map without sections still loses the guide branch',
  withoutBranchSession(legacyRecord).branches, {})
ok('a section-only guide marker is still cleared',
  withoutBranchSession({ format: CHAPTER_SESSIONS_FORMAT, sections: { guide: true } }).sections, {})
ok('withoutBranchSession tolerates an absent map', withoutBranchSession(null) === null)
let badModeThrew = false
try {
  withoutBranchSession(guideRecord, 'bogus')
} catch {
  badModeThrew = true
}
ok('withoutBranchSession refuses an unknown mode', badModeThrew)

/* -------------------------------- 3. the PDF changed: stale, still named -- */
await writeFile(chapterFile, Buffer.from('%PDF-1.4 chapter-prefix text, reimported with a longer body', 'utf8'))
const stale = await call('GET')
ok('a re-imported PDF: prefix stale', stale.json.prefix === 'stale', stale.json)
ok('stale still returns the old base for the UI hint',
  stale.json.base !== null && stale.json.base.id === 'session-base', stale.json.base)
ok('stale still returns the branches', stale.json.branches.qa === 's1', stale.json.branches)
ok('stale does not invent OCR', stale.json.ocr.state === 'missing', stale.json.ocr)

/* --------------------------------------- 4. a matching OCR sidecar: done -- */
const changed = await stat(chapterFile)
const changedIdentity = { size: changed.size, mtimeMs: Math.round(changed.mtimeMs) }
const sidecar = {
  version: 1,
  engine: { id: 'deepseek-ocr', mode: 'text_recognition', api: 'v1/tools/ocr' },
  pdf: { size: changedIdentity.size, mtimeMs: changedIdentity.mtimeMs },
  pages: [{ n: 1, text: '甲', chars: 1 }, { n: 2, text: '乙', chars: 1 }],
}
await writeOcr(ocrPaths(libraryDir, 'book1', 'c01'), sidecar, formatOcrMarkdown(sidecar))
const done = await call('GET')
ok('a sidecar matching the PDF: OCR done', done.json.ocr.state === 'done', done.json.ocr)
ok('a done sidecar reports its page count', done.json.ocr.done === 2 && done.json.ocr.total === 2, done.json.ocr)
ok('the OCR sidecar does not change the prefix verdict', done.json.prefix === 'stale', done.json.prefix)

/* ------------------------------------------- 5. a running job outranks it -- */
const runningRoute = createChapterRoutes({
  ...context,
  options: { ocr: { status: () => ({ state: 'running', done: 2, total: 5 }) } },
}).find(item => item.path === '/pdfdesk/chapter-prefix')
const running = await call('GET', runningRoute)
ok('a running job outranks the finished sidecar', running.json.ocr.state === 'running', running.json.ocr)
ok('a running job reports its own counters', running.json.ocr.done === 2 && running.json.ocr.total === 5, running.json.ocr)

const errorRoute = createChapterRoutes({
  ...context,
  options: { ocr: { status: () => ({ state: 'error', done: 0, total: 3 }) } },
}).find(item => item.path === '/pdfdesk/chapter-prefix')
const errorWithSidecar = await call('GET', errorRoute)
ok('a finished sidecar outranks an error job', errorWithSidecar.json.ocr.state === 'done', errorWithSidecar.json.ocr)
const failed = await call('GET', errorRoute, 'book1', 'c02')
ok('an error job with no sidecar: OCR error', failed.json.ocr.state === 'error', failed.json.ocr)
ok('an error job reports what it knew', failed.json.ocr.done === 0 && failed.json.ocr.total === 3, failed.json.ocr)

// A whole-book checkpoint writes a judged partial sidecar (quality over the
// chapter, missing pages in needsReview). It must NOT satisfy the note/chat
// "OCR done" gate: the reader still owes the missing page.
const partialSidecar = {
  ...sidecar,
  pdf: { size: changedIdentity.size, mtimeMs: changedIdentity.mtimeMs, pages: 2 },
  quality: { text: 'ocr', coverage: 0.5, needsReview: [2] },
  pages: [{ n: 1, text: 'p1', chars: 2 }],
}
await writeOcr(ocrPaths(libraryDir, 'book1', 'c01'), partialSidecar, formatOcrMarkdown(partialSidecar))
const partial = await call('GET')
ok('a checkpointed partial sidecar is reported as partial, not done',
  partial.json.ocr.state === 'partial' && partial.json.ocr.done === 1 && partial.json.ocr.total === 2,
  partial.json.ocr)
const flaggedSidecar = {
  ...partialSidecar,
  pages: [{ n: 1, text: 'p1', chars: 2, finish: 'stop' }, { n: 2, text: 'p2', chars: 2, finish: 'length' }],
  quality: { text: 'ocr', coverage: 1, needsReview: [2] },
}
await writeOcr(ocrPaths(libraryDir, 'book1', 'c01'), flaggedSidecar, formatOcrMarkdown(flaggedSidecar))
const flaggedPrefix = await call('GET')
ok('a complete sidecar that still needs review is not reported as done',
  flaggedPrefix.json.ocr.state === 'partial' && flaggedPrefix.json.ocr.total === 2,
  flaggedPrefix.json.ocr)

/* ------------------------------------------------------ 6. scan verdict -- */
const scan = await call('GET', route, 'book1', 'c02')
ok('a scan fixture reports scan:true', scan.json.scan === true, scan.json)
ok('a scan without a manifest starts from missing',
  scan.json.prefix === 'missing' && scan.json.base === null, scan.json)

/* --------------------------------------------------- 7. method + errors -- */
const post = await call('POST')
ok('a POST is refused with 405 method-not-allowed',
  post.statusCode === 405 && post.json.ok === false && post.json.error.code === 'method-not-allowed', post.json)
const missingFile = await call('GET', route, 'nope', 'c01')
ok('an unknown chapter PDF is a 404 missing-file',
  missingFile.statusCode === 404 && missingFile.json.error.code === 'missing-file', missingFile.json)

/* -------------------------------------- 8. the in-memory build tracker -- */
// P3-2e: while the Host builds a prefix, sessions.json does not exist yet. A
// client that leaves the page and comes back reads this flag instead of
// "missing". The tracker is process memory: never written, gone on restart.
beginPrefixBuild('book1', 'c01')
const sessionsBefore = await readFile(join(libraryDir, '.pdfdesk', 'cache', 'book1', 'c01', 'sessions.json'), 'utf8').catch(() => null)
const building = await call('GET')
ok('a chapter the Host is building reports building:true', building.json.building === true, building.json)
ok('building changes neither the prefix verdict nor the base',
  building.json.prefix === 'stale' && building.json.base !== null && building.json.base.id === 'session-base', building.json)
const sessionsAfter = await readFile(join(libraryDir, '.pdfdesk', 'cache', 'book1', 'c01', 'sessions.json'), 'utf8').catch(() => null)
ok('the build tracker is never written into sessions.json',
  sessionsBefore !== null && sessionsBefore === sessionsAfter, [sessionsBefore, sessionsAfter])
endPrefixBuild('book1', 'c01')
ok('after the build ends, building is false', (await call('GET')).json.building === false)
beginPrefixBuild('book1', 'c01')
beginPrefixBuild('book1', 'c01')
endPrefixBuild('book1', 'c01')
ok('two overlapping builds: one end still reports building',
  (await call('GET')).json.building === true)
endPrefixBuild('book1', 'c01')
ok('the second end reports not building', (await call('GET')).json.building === false)
ok('an unknown chapter is not building', isPrefixBuilding('book1', 'c99') === false)
ok('empty or non-string ids are safe and untracked',
  isPrefixBuilding('', 'c01') === false && isPrefixBuilding('book1', '') === false
  && isPrefixBuilding(null, undefined) === false)
beginPrefixBuild(null, undefined)
endPrefixBuild(null, undefined)
ok('garbage ids never begin a build', (await call('GET')).json.building === false)

// P3-2e follow-up: the flag must cover text extraction, which is the window
// boss reproduces (click then leave at once). In the base-session route the
// begin therefore sits after `stat` (the PDF exists) and before the extractor.
const routeSource = await readFile(new URL('../src/host/routes/chapter.js', import.meta.url), 'utf8')
const baseRouteAt = routeSource.indexOf('path: `${PREFIX}/base-session`')
const prefixRouteAt = routeSource.indexOf('path: `${PREFIX}/chapter-prefix`')
const baseSessionBlock = baseRouteAt >= 0 && prefixRouteAt > baseRouteAt
  ? routeSource.slice(baseRouteAt, prefixRouteAt)
  : ''
const statAt = baseSessionBlock.indexOf('await stat(source)')
const beginAt = baseSessionBlock.indexOf('beginPrefixBuild(book, code)')
const extractAt = baseSessionBlock.indexOf('prepareChapterText(')
ok('the build tracker starts after the PDF stat and before text extraction',
  baseSessionBlock !== '' && statAt >= 0 && beginAt > statAt && extractAt >= 0 && beginAt < extractAt,
  { statAt, beginAt, extractAt })
ok('the base-session route begins the tracker exactly once',
  (baseSessionBlock.match(/beginPrefixBuild\(book, code\)/gu) || []).length === 1)

/* -------------------------------------------------- 9. the client query -- */
ok('the query encodes the book and lowercases the code',
  chapterPrefixQuery('数学 书', 'C01') === 'chapter-prefix?book=%E6%95%B0%E5%AD%A6%20%E4%B9%A6&code=c01',
  chapterPrefixQuery('数学 书', 'C01'))
ok('the query still answers for two empty values',
  chapterPrefixQuery('', '') === 'chapter-prefix?book=&code=', chapterPrefixQuery('', ''))
ok('missing values read as empty', chapterPrefixQuery(undefined, undefined) === 'chapter-prefix?book=&code=',
  chapterPrefixQuery(undefined, undefined))

// The read itself, with `fetch` stubbed: no network, and the browser's `request`
// is the only thing between the helper and the route.
const realFetch = globalThis.fetch
let seenUrl = ''
let seenInit = null
globalThis.fetch = async (input, init) => {
  seenUrl = typeof input === 'string' ? input : String(input)
  seenInit = init
  return {
    ok: true,
    status: 200,
    json: async () => ({ ok: true, prefix: 'missing', scan: false, base: null, branches: {}, ocr: { state: 'missing', done: 0, total: 0 } }),
  }
}
try {
  const payload = await readChapterPrefix('数学 书', 'C01')
  ok('readChapterPrefix GETs the encoded, lowercase status query',
    seenUrl === 'pdfdesk/chapter-prefix?book=%E6%95%B0%E5%AD%A6%20%E4%B9%A6&code=c01', seenUrl)
  ok('readChapterPrefix sends no body', seenInit !== null && seenInit.method === 'GET' && seenInit.body === undefined, seenInit)
  ok('readChapterPrefix resolves the status payload',
    payload.prefix === 'missing' && payload.ocr.state === 'missing', payload)
} finally {
  globalThis.fetch = realFetch
}

// Leave the process-wide tracker clean for any later test in this process.
endPrefixBuild('book1', 'c01')
endPrefixBuild('book1', 'c02')
await rm(libraryDir, { recursive: true, force: true })
console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
