/**
 * P4b: the read-only `/pdfdesk/chapter-source` route.
 *
 *   node test/chapter-source-route.test.mjs
 *
 * Plain Node: a temp library, a fake catalog and a fake response. The route may
 * only read derived files — `text.md`, and an OCR sidecar whose quality verdict
 * says the recognition succeeded — so `toolOutput` and the OCR service are
 * wired to fail loudly if this route ever tries to start one.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chapter-source-route
 */
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resolveChapter } from '../src/host/artifacts.js'
import { buildSourceRecord, PARSER_VERSION } from '../src/host/chapter-source.js'
import { chapterCacheDir, chapterTextPath } from '../src/host/chapter-text.js'
import { formatOcrMarkdown, ocrPaths, writeOcr, writeOcrAllow } from '../src/host/ocr.js'
import { createChapterRoutes } from '../src/host/routes/chapter.js'
import { readSource, sourceFile, writeSource } from '../src/host/stores/source.js'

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

/** Let wall-clock time advance so a rewrite gets a later mtime. */
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

/* ----------------------------------------------------------- fixtures -- */
const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-chapter-source-'))
const fragmentDir = join(libraryDir, '分片')
const bookDir = join(fragmentDir, 'book1')
await mkdir(bookDir, { recursive: true })
const pdfPaths = {
  c01: join(bookDir, 'book1_c01_p1-2.pdf'),
  c02: join(bookDir, 'book1_c02_p3-4.pdf'),
  c03: join(bookDir, 'book1_c03_p5-6.pdf'),
}
for (const [code, path] of Object.entries(pdfPaths)) {
  await writeFile(path, Buffer.from(`%PDF-1.4 chapter-source ${code}`, 'utf8'))
}

const catalog = {
  books: [{
    id: 'book1',
    dir: 'book1',
    title: '一本书',
    chapters: [
      { code: 'c01', title: '1', file: 'book1_c01_p1-2', from: 1, to: 2 },
      { code: 'c02', title: '2', file: 'book1_c02_p3-4', from: 3, to: 4 },
      { code: 'c03', title: '3', file: 'book1_c03_p5-6', from: 5, to: 6 },
      { code: 'c04', title: '4', file: 'book1_c04_p7-8', from: 7, to: 8 },
      { code: 'c05', title: '5', file: 'book1_c05_p9-10', from: 9, to: 10 },
      { code: 'c06', title: '6', file: 'book1_c06_p11-12', from: 11, to: 12 },
      { code: 'c07', title: '7', file: 'book1_c07_p13-14', from: 13, to: 14 },
      { code: 'c08', title: '8', file: 'book1_c08_p15-16', from: 15, to: 16 },
      { code: 'c09', title: '9', file: 'book1_c09_p17-18', from: 17, to: 18 },
      { code: 'c10', title: '10', file: 'book1_c10_p19-20', from: 19, to: 20 },
      { code: 'c11', title: '11', file: 'book1_c11_p21-22', from: 21, to: 22 },
      { code: 'c12', title: '12', file: 'book1_c12_p23-24', from: 23, to: 24 },
    ],
  }],
}
const library = { id: 'lib', libraryDir, fragmentDir }

/** A chapter's text with page markers, a section, a theorem and a proof. */
const TEXT_V1 = [
  '## 第 1 页',
  '',
  '## 1.1 集合',
  '',
  '定理 1.1 对任意集合 A，都有 A 包含于 A 自身。',
  '',
  '证明 由定义直接得到。 □',
  '',
  '## 第 2 页',
  '',
  '推论 1.2 空集是唯一的。',
].join('\n')
const TEXT_V2 = `${TEXT_V1}\n\n## 1.3 映射\n\n定义 1.3 映射是两个集合之间的对应。`
const TEXT_V3 = `${TEXT_V2}\n\n## 1.4 基数\n\n定理 1.4 两个有限集的基数相等当且仅当存在双射。`

const textPath = code => chapterTextPath(libraryDir, 'book1', code)
for (const code of ['c01', 'c02', 'c03', 'c04', 'c07', 'c09', 'c11']) {
  await mkdir(chapterCacheDir(libraryDir, 'book1', code), { recursive: true })
}
await writeFile(textPath('c01'), `${TEXT_V1}\n`, 'utf8')
await writeFile(textPath('c02'), '## 第 1 页\n\n定理 1.1 这是文字层，不应被选中。\n', 'utf8')
await writeFile(textPath('c03'), '## 第 1 页\n\n定理 1.1 回退到文字层。\n', 'utf8')
await writeFile(textPath('c04'), '## 第 1 页\n\n定理 1.1 没有 PDF 也能解析。\n', 'utf8')

const OCR_TEXT = '定义 9.9 这是 OCR 识别出来的定义。'
const ocrSidecar = {
  version: 1,
  engine: { id: 'deepseek-ocr', mode: 'text_recognition', api: 'v1/tools/ocr' },
  pdf: { size: 1, mtimeMs: 1, pages: 2 },
  quality: { text: 'ocr', coverage: 1, needsReview: [] },
  pages: [{ n: 1, text: OCR_TEXT, blocks: [], chars: OCR_TEXT.length }],
  job: { id: 'job-1', elapsedMs: 10, requests: 1, pagesPerRequest: 2, expectedPages: 1 },
  usage: null,
  cost: { pages: 1, cny: 0 },
  generatedAt: Date.now(),
}
await mkdir(ocrPaths(libraryDir, 'book1', 'c02').dir, { recursive: true })
await writeOcr(ocrPaths(libraryDir, 'book1', 'c02'), ocrSidecar, formatOcrMarkdown(ocrSidecar))
const lowSidecar = {
  version: 1,
  engine: { id: 'deepseek-ocr', mode: 'text_recognition', api: 'v1/tools/ocr' },
  pdf: { size: 1, mtimeMs: 1, pages: 2 },
  quality: { text: 'low', coverage: 0.2, needsReview: [1] },
  pages: [{ n: 1, text: '无法辨认', blocks: [], chars: 4 }],
}
await writeOcr(ocrPaths(libraryDir, 'book1', 'c03'), lowSidecar, formatOcrMarkdown(lowSidecar))

/* ------------------------------------------- the OCR quality gate files -- */
/**
 * Write one chapter's OCR pair with a given quality block, so every gate case
 * is one line of data instead of a copy of the whole sidecar.
 * @param {string} code - chapter code.
 * @param {object} quality - the sidecar's `quality` block.
 * @returns {Promise<void>}
 */
async function writeOcrQuality(code, quality) {
  const sidecar = {
    version: 1,
    engine: { id: 'deepseek-ocr', mode: 'text_recognition', api: 'v1/tools/ocr' },
    pdf: { size: 1, mtimeMs: 1, pages: 2 },
    quality,
    pages: [{ n: 1, text: OCR_TEXT, blocks: [], chars: OCR_TEXT.length }],
  }
  await writeOcr(ocrPaths(libraryDir, 'book1', code), sidecar, formatOcrMarkdown(sidecar))
}

// Coverage above the 80% bar with no page flagged: the OCR view is the source.
await writeOcrQuality('c06', { text: 'ocr', coverage: 0.9, needsReview: [] })
// Coverage below the bar: fall back to text.md (c07) or 404 (c08).
await writeOcrQuality('c07', { text: 'ocr', coverage: 0.7, needsReview: [] })
await writeOcrQuality('c08', { text: 'ocr', coverage: 0.7, needsReview: [] })
// A page the recogniser asked to review fails the gate too.
await writeOcrQuality('c09', { text: 'ocr', coverage: 0.95, needsReview: ['p1'] })
await writeOcrQuality('c10', { text: 'ocr', coverage: 0.95, needsReview: true })
// A pre-gate sidecar has no coverage score: fail closed and use the text layer.
await writeOcrQuality('c11', { text: 'ocr' })
// Exactly 80% passes: the bar is `>=`, not `>`.
await writeOcrQuality('c12', { text: 'ocr', coverage: 0.8, needsReview: [] })

// The text layer the below-the-bar chapters fall back to.
const GATE_TEXT = '## 第 1 页\n\n定理 1.1 质量门回退到文字层。\n'
for (const code of ['c07', 'c09', 'c11']) {
  await writeFile(textPath(code), GATE_TEXT, 'utf8')
}

/* -------------------------------------------------------- the context -- */
let ocrStarted = false
let toolCalls = 0
const context = {
  config: { toolsDir: join(libraryDir, 'tools') },
  options: {
    ocr: {
      start: () => {
        ocrStarted = true
        throw new Error('OCR must not start from a source lookup')
      },
    },
  },
  catalog: async () => catalog,
  chapterFromQuery: async url => {
    const match = resolveChapter(catalog, url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
    if (match.ok) return match
    return { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
  },
  activeLibrary: async () => library,
  chapterPdf: async (activeLibrary, book, code) => pdfPaths[code] ?? null,
  toolOutput: async () => {
    toolCalls += 1
    throw new Error('no Python tool may run from a source lookup')
  },
}

const routes = createChapterRoutes(context)
const route = routes.find(item => item.path === '/pdfdesk/chapter-source')

/**
 * One source call.
 * @param {Record<string, string>} [fields] - query fields.
 * @param {string} [method] - HTTP method.
 * @returns {Promise<object>} the fake response.
 */
async function call(fields = {}, method = 'GET') {
  const url = new URL(`http://127.0.0.1/pdfdesk/chapter-source?${new URLSearchParams(fields)}`)
  const response = fakeResponse()
  await route.handler({ method, headers: {}, socket: { remoteAddress: '127.0.0.1' } }, response, url)
  return response
}

/* --------------------------------------------------- the route surface -- */
ok('the chapter routes gain one GET source route',
  route !== undefined && routes.length === 7, routes.map(item => item.path))

const post = await call({ book: 'book1', code: 'c01' }, 'POST')
ok('a POST is refused with 405 method-not-allowed',
  post.statusCode === 405 && post.json.ok === false && post.json.error.code === 'method-not-allowed', post.json)

const badBook = await call({ book: '../book1', code: 'c01' })
ok('an invalid book is a 400 invalid-book',
  badBook.statusCode === 400 && badBook.json.error.code === 'invalid-book', badBook.json)
const badCode = await call({ book: 'book1', code: 'x9' })
ok('an invalid code is a 400 invalid-code',
  badCode.statusCode === 400 && badCode.json.error.code === 'invalid-code', badCode.json)
const unknown = await call({ book: 'book1', code: 'c99' })
ok('an unknown chapter is a 404 unknown-chapter',
  unknown.statusCode === 404 && unknown.json.error.code === 'unknown-chapter', unknown.json)

const empty = await call({ book: 'book1', code: 'c05' })
ok('a chapter with neither text.md nor a usable OCR sidecar is a 404 no-chapter-text',
  empty.statusCode === 404 && empty.json.ok === false && empty.json.error.code === 'no-chapter-text', empty.json)

/* --------------------------------------------- 1. the native text layer -- */
const first = await call({ book: 'book1', code: 'c01' })
const source = first.json?.source ?? {}
ok('text.md is parsed into a source record with 200 ok',
  first.statusCode === 200 && first.json.ok === true && first.json.cached === false, first.json)
ok('the record is format 1, version 1, addressed by the catalog ids',
  source.format === 1 && source.version === 1 && source.book === 'book1' && source.code === 'c01'
  && source.provider === 'text', source)
ok('the section is parsed with its stable id',
  Array.isArray(source.sections) && source.sections.length === 1
  && source.sections[0].id === 's-1.1' && source.sections[0].title === '集合', source.sections)
ok('the theorem is parsed with its number, statement and proof link',
  source.theorems[0].id === 'thm-thm-1.1' && source.theorems[0].number === '1.1'
  && source.theorems[0].statement.includes('A 包含于 A 自身')
  && source.theorems[0].proofId === 'proof-thm-thm-1.1', source.theorems[0])
ok('the proof knows the theorem it belongs to',
  source.proofs.length === 1 && source.proofs[0].id === 'proof-thm-thm-1.1'
  && source.proofs[0].theoremId === 'thm-thm-1.1', source.proofs)

const pdfInfo = await stat(pdfPaths.c01)
ok('the record carries the chapter PDF identity from the catalog range',
  source.pdf !== null && source.pdf.size === pdfInfo.size
  && source.pdf.mtimeMs === Math.round(pdfInfo.mtimeMs) && source.pdf.pages === 2, source.pdf)
ok('the quality block reports the parsed text',
  source.quality.provider === 'text' && source.quality.chars > 0
  && source.quality.pageCount === 2 && source.quality.labelLoss === false
  && Array.isArray(source.quality.warnings), source.quality)
ok('the record has a numeric updatedAt', Number.isFinite(source.updatedAt) && source.updatedAt > 0, source.updatedAt)

const expectedFile = join(libraryDir, '.pdfdesk', 'source', 'book1', 'c01.json')
const stored = await readSource(library, 'book1', 'c01')
ok('the source record is written under .pdfdesk/source and reads back',
  sourceFile(library, 'book1', 'c01') === expectedFile
  && stored !== null && stored.updatedAt === source.updatedAt, { expectedFile, stored })

const firstRaw = await readFile(expectedFile, 'utf8')
const second = await call({ book: 'book1', code: 'c01' })
const secondRaw = await readFile(expectedFile, 'utf8')
ok('a second request is served from the record with cached:true',
  second.statusCode === 200 && second.json.cached === true
  && second.json.source.updatedAt === source.updatedAt, second.json)
ok('a cache hit does not rewrite the record', firstRaw === secondRaw)

/* ------------------------------------------ 2. a newer text invalidates -- */
await writeFile(textPath('c01'), `${TEXT_V2}\n`, 'utf8')
await delay(25)
const grown = await call({ book: 'book1', code: 'c01' })
ok('a rewritten text.md is parsed again instead of serving the old record',
  grown.json.cached === false && grown.json.source.sections.some(item => item.id === 's-1.3'), grown.json)
ok('the rewritten record has a newer updatedAt',
  grown.json.source.updatedAt > source.updatedAt, { before: source.updatedAt, after: grown.json.source.updatedAt })
ok('the fresh parse is cached for the next request',
  (await call({ book: 'book1', code: 'c01' })).json.cached === true)

/* ------------------------------------------------- 3. refresh=1 forces -- */
await writeFile(textPath('c01'), `${TEXT_V3}\n`, 'utf8')
await delay(25)
const forced = await call({ book: 'book1', code: 'c01', refresh: '1' })
ok('refresh=1 reparses even when the record is still fresh',
  forced.json.cached === false && forced.json.source.sections.some(item => item.id === 's-1.4'), forced.json)
const forcedAgain = await call({ book: 'book1', code: 'c01' })
ok('after the forced reparse, the new record is served from cache',
  forcedAgain.json.cached === true && forcedAgain.json.source.updatedAt === forced.json.source.updatedAt)

const names = await readdir(join(libraryDir, '.pdfdesk', 'source', 'book1'))
ok('the atomic write leaves only the final JSON (no temp file)',
  names.includes('c01.json') && names.every(name => name.endsWith('.json')), names)

/* ----------------------------------------------- 4. a successful OCR wins -- */
const ocrFirst = await call({ book: 'book1', code: 'c02' })
ok('a successful OCR sidecar is the provider even when text.md exists',
  ocrFirst.statusCode === 200 && ocrFirst.json.source.provider === 'ocr'
  && ocrFirst.json.source.quality.provider === 'ocr', ocrFirst.json)
ok('the OCR markdown is what gets parsed (not the text layer)',
  ocrFirst.json.source.theorems.length === 1
  && ocrFirst.json.source.theorems[0].number === '9.9', ocrFirst.json.source.theorems)
ok('the OCR record is cached for the next request',
  (await call({ book: 'book1', code: 'c02' })).json.cached === true)
const ocrForced = await call({ book: 'book1', code: 'c02', refresh: '1' })
ok('refresh=1 on an OCR chapter still answers provider ocr',
  ocrForced.json.cached === false && ocrForced.json.source.provider === 'ocr', ocrForced.json)

/* ------------------------------------ 5. a low-quality OCR falls back to text -- */
const low = await call({ book: 'book1', code: 'c03' })
ok('an OCR sidecar whose quality is not "ocr" falls back to text.md',
  low.statusCode === 200 && low.json.source.provider === 'text'
  && low.json.source.quality.provider === 'text', low.json)
ok('the fallback parses the text layer, not the low-quality OCR markdown',
  low.json.source.theorems[0].number === '1.1', low.json.source.theorems)

/* ----------------------- 6. the OCR quality gate: coverage / needsReview -- */
const goodOcr = await call({ book: 'book1', code: 'c06' })
ok('a coverage of 0.9 with nothing to review is the OCR source',
  goodOcr.statusCode === 200 && goodOcr.json.source?.provider === 'ocr'
  && goodOcr.json.source.theorems?.[0]?.number === '9.9', goodOcr.json)

const boundaryOcr = await call({ book: 'book1', code: 'c12' })
ok('coverage exactly 0.8 passes the gate',
  boundaryOcr.statusCode === 200 && boundaryOcr.json.source?.provider === 'ocr', boundaryOcr.json)

// An OCR record cached before this gate existed must not survive the fallback.
await writeSource(library, 'book1', 'c07', {
  format: 1,
  version: 1,
  book: 'book1',
  code: 'c07',
  provider: 'ocr',
  pdf: null,
  quality: { chars: 1, pageCount: 1, provider: 'ocr', labelLoss: false, warnings: [] },
  sections: [], theorems: [], proofs: [], figures: [], tables: [],
  updatedAt: Date.now(),
})
const belowCoverage = await call({ book: 'book1', code: 'c07' })
ok('coverage 0.7 falls back to text.md instead of the OCR view',
  belowCoverage.statusCode === 200 && belowCoverage.json.source?.provider === 'text'
  && belowCoverage.json.source.theorems?.[0]?.number === '1.1', belowCoverage.json)
ok('a cached OCR record does not outrank a sidecar that fails the gate',
  belowCoverage.json.cached === false && belowCoverage.json.source.provider === 'text', belowCoverage.json)

// H29: c02's real regression — the blocked OCR fallback used to write the
// placeholder text.md source over the last OCR-derived source. The note page
// then lost every address and its reading-shell cover. Return the same text
// fallback, but keep the previous OCR source on disk while the sidecar exists.
const previousOcrSource = buildSourceRecord({
  book: 'book1',
  code: 'c07',
  text: '## 第 1 页\n\n定义 9.9 上一次 OCR 保留的地址。',
  provider: 'ocr',
  quality: 'ok',
  pdf: null,
})
await writeSource(library, 'book1', 'c07', previousOcrSource)
await writeFile(textPath('c07'), '## 第 1 页\n\n（本页无文本，可能是扫描页）\n', 'utf8')
const keptOcr = await call({ book: 'book1', code: 'c07' })
const keptRecord = await readSource(library, 'book1', 'c07')
ok('a low-quality text fallback does not replace the stored OCR source while its sidecar is blocked',
  keptOcr.statusCode === 200 && keptOcr.json.source.provider === 'text'
    && keptOcr.json.source.quality.warnings.includes('no-text')
    && keptOcr.json.cached === false
    && keptRecord !== null && keptRecord.provider === 'ocr'
    && keptRecord.updatedAt === previousOcrSource.updatedAt
    && keptRecord.sections.length === previousOcrSource.sections.length,
  { response: keptOcr.json.source?.provider, warnings: keptOcr.json.source?.quality?.warnings, cached: keptRecord?.updatedAt === previousOcrSource.updatedAt })

const belowNoText = await call({ book: 'book1', code: 'c08' })
ok('coverage 0.7 without text.md is a 404 no-chapter-text, not the OCR',
  belowNoText.statusCode === 404 && belowNoText.json.error.code === 'no-chapter-text', belowNoText.json)

const needsReviewArray = await call({ book: 'book1', code: 'c09' })
ok('a needsReview page falls back to text.md',
  needsReviewArray.statusCode === 200 && needsReviewArray.json.source?.provider === 'text'
  && needsReviewArray.json.source.theorems?.[0]?.number === '1.1', needsReviewArray.json)

const needsReviewTrue = await call({ book: 'book1', code: 'c10' })
ok('needsReview:true without text.md is a 404 no-chapter-text',
  needsReviewTrue.statusCode === 404 && needsReviewTrue.json.error.code === 'no-chapter-text', needsReviewTrue.json)

const legacy = await call({ book: 'book1', code: 'c11' })
ok('a pre-gate sidecar without coverage fails closed and uses text.md',
  legacy.statusCode === 200 && legacy.json.source?.provider === 'text', legacy.json)

// 2026-12-15: the reader's explicit allow button on the blocked note page is
// the one way past the gate. It applies to that chapter's OCR only — c08 had
// no text layer and 404'd above, c09 would have fallen back to text.md.
await writeOcrAllow(libraryDir, 'book1', 'c08', { pdf: { size: 1, mtimeMs: 1 } })
const allowedNoText = await call({ book: 'book1', code: 'c08' })
ok('an explicit OCR allowance lets a low-coverage scan without text.md use its OCR',
  allowedNoText.statusCode === 200 && allowedNoText.json.source?.provider === 'ocr'
    && allowedNoText.json.source.theorems?.[0]?.number === '9.9', allowedNoText.json)
await writeOcrAllow(libraryDir, 'book1', 'c09', { pdf: { size: 1, mtimeMs: 1 } })
const allowedOverText = await call({ book: 'book1', code: 'c09' })
ok('an explicit OCR allowance lets a needsReview OCR outrank a readable text layer',
  allowedOverText.statusCode === 200 && allowedOverText.json.source?.provider === 'ocr',
  allowedOverText.json)

/* --------------------------------------------- 7. a missing PDF is not fatal -- */
const noPdf = await call({ book: 'book1', code: 'c04' })
ok('a chapter whose PDF cannot be found still answers from its text',
  noPdf.statusCode === 200 && noPdf.json.ok === true && noPdf.json.source.provider === 'text', noPdf.json)
ok('the record stores pdf:null instead of failing',
  noPdf.json.source.pdf === null, noPdf.json.source.pdf)

/* ------------------------------------------------ 8. no OCR / no tool run -- */
ok('no source lookup started an OCR job', ocrStarted === false)
ok('no source lookup spawned a Python tool', toolCalls === 0)

/* -------------------- 9. a record from an older parser is re-parsed -- */
// c04 carries a current record from step 7. Replace it with the shape an earlier
// parser wrote — every field the store keeps except `parserVersion` — and the
// route must not trust it: section detection changed, so the old rows are not
// the rows this text yields now.
await writeSource(library, 'book1', 'c04', {
  format: 1,
  version: 1,
  book: 'book1',
  code: 'c04',
  provider: 'text',
  pdf: null,
  quality: { chars: 10, pageCount: 1, provider: 'text', labelLoss: false, warnings: [] },
  sections: [], theorems: [], proofs: [], figures: [], tables: [],
  updatedAt: Date.now(),
})
const oldRecord = await readSource(library, 'book1', 'c04')
ok('a stored record without parserVersion reads back as generation 0',
  oldRecord !== null && oldRecord.parserVersion === 0, oldRecord?.parserVersion)
const olderParser = await call({ book: 'book1', code: 'c04' })
ok('an older parser\'s record is not served from cache',
  olderParser.statusCode === 200 && olderParser.json.cached === false
  && olderParser.json.source.parserVersion === PARSER_VERSION, olderParser.json)
const rewrittenJson = JSON.parse(await readFile(sourceFile(library, 'book1', 'c04'), 'utf8'))
ok('the rewrite stamps the current parser generation',
  rewrittenJson.parserVersion === PARSER_VERSION, rewrittenJson.parserVersion)
const currentRecord = await call({ book: 'book1', code: 'c04' })
ok('a record at the current generation is cached again',
  currentRecord.json.cached === true
  && currentRecord.json.source.updatedAt === olderParser.json.source.updatedAt, currentRecord.json)

await rm(libraryDir, { recursive: true, force: true })
console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
