/**
 * Durable OCR package (2026-12-18): package shape, append-only anchors, cache
 * reconstruction, and the no-second-charge invariant of the OCR service.
 *
 *   node test/ocr-vault.test.mjs
 *
 * Plain Node, temporary files, a fake package bridge and a fake transport.
 * The bridge follows the same anchor/append semantics as pdf_ocr_embed.py;
 * the real PyMuPDF round-trip is exercised by the scratch smoke, not this gate.
 */
import { appendFile, mkdir, mkdtemp, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  createOcrService, embedOcrCopy, loadOcr, loadOcrDurable, ocrPaths, matchedOcrSidecar, mergeLinkedOcrSidecar, mergeOcrPages,
  missingOcrPages, sliceLinkedOcrSidecar,
  OCR_ENGINE, OCR_PURPOSE_RICH, toOcrSidecar, writeOcr, formatOcrMarkdown,
} from '../src/host/ocr.js'
import {
  anchorOf, makeOcrPackage, parseOcrPackage, sha256Bytes as vaultSha,
} from '../src/host/ocr-vault.js'
import { ocrQualityUsable } from '../src/host/routes/chapter.js'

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

/* ------------------------------------------------------------- package shape -- */

const wrap = { format: 1, kind: 'pdfdesk-ocr', anchor: { bytes: 12, sha256: 'a'.repeat(64) }, data: { version: 1, pages: [{ n: 1, text: '甲' }] } }
const clean = parseOcrPackage(JSON.stringify(wrap))
ok('a valid package parses back with its anchor and page data', clean.anchor.bytes === 12 && clean.data.pages[0].text === '甲')
let rejected = ''
try { parseOcrPackage({ ...wrap, format: 2 }) } catch (error) { rejected = error.code }
ok('an unknown package version is rejected', rejected === 'unsupported')
rejected = ''
try { parseOcrPackage({ ...wrap, anchor: { bytes: 12, sha256: 'bad' } }) } catch (error) { rejected = error.code }
ok('a malformed anchor is rejected', rejected === 'invalid')
const anchors = anchorOf(Buffer.from('original pdf bytes'))
ok('an anchor hashes the whole original byte prefix', anchors.bytes === 18 && anchors.sha256 === vaultSha(Buffer.from('original pdf bytes')))
const pkg = makeOcrPackage({ version: 1, engine: { id: OCR_ENGINE }, pdf: { size: 999, mtimeMs: 123, pages: 3 }, pages: [{ n: 1, text: 'x' }] }, anchors)
ok('the package strips stat identity but keeps the page count', pkg.data.pdf.pages === 3 && pkg.data.pdf.size === undefined && pkg.data.pdf.mtimeMs === undefined)

/** A temporary append-only stand-in for the Python package tool. */
function fakeVault(matcher) {
  const store = new Map()
  let embeds = 0
  return {
    get embeds() { return embeds },
    get lastPackage() { return store.values().next().value ?? null },
    async readVerified(source, identity) {
      const saved = store.get(source)
      if (saved === undefined) return null
      const bytes = await readFile(source)
      if (saved.anchor.bytes > bytes.length || vaultSha(bytes.subarray(0, saved.anchor.bytes)) !== saved.anchor.sha256) throw new Error('anchor-mismatch')
      return {
        anchor: saved.anchor,
        sidecar: { ...saved.data, pdf: { size: identity.size, mtimeMs: identity.mtimeMs, pages: identity.pages }, embedded: { format: 1, anchor: saved.anchor } },
      }
    },
    async embed(source, sidecar) {
      const bytes = await readFile(source)
      const prior = store.get(source)
      const anchor = prior === undefined ? anchorOf(bytes) : prior.anchor
      if (anchor.bytes > bytes.length || vaultSha(bytes.subarray(0, anchor.bytes)) !== anchor.sha256) throw new Error('anchor-mismatch')
      const value = makeOcrPackage(sidecar, anchor)
      store.set(source, value)
      embeds += 1
      await appendFile(source, Buffer.from(`\n% fake incremental revision ${embeds}\n`))
      return { anchor, package: value }
    },
    async match(source, candidates) {
      return typeof matcher === 'function'
        ? matcher(source, candidates)
        : { targetPages: 0, matches: [] }
    },
  }
}

/** Wait for the background half of one OCR job to settle. */
async function settled(service, book, code) {
  for (let index = 0; index < 300; index += 1) {
    const state = service.status(book, code).state
    if (state !== 'running' && state !== 'idle') return service.status(book, code)
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  return service.status(book, code)
}

const linkedBase = { version: 1, pages: [{ n: 1, text: '第一章', finish: 'stop', chars: 3 }] }
const linkedChild = { version: 1, pages: [{ n: 1, text: '第二章', finish: 'stop', chars: 3 }] }
const linkedMerged = mergeLinkedOcrSidecar(linkedBase, linkedChild, 1, 2)
ok('whole-book merge places child page 1 at parent page 2 and recomputes coverage',
  linkedMerged.pages.map(page => page.n).join(',') === '1,2' && linkedMerged.pages[1].text === '第二章'
  && linkedMerged.quality.coverage === 1 && linkedMerged.pdf.pages === 2, linkedMerged)
const linkedSlice = sliceLinkedOcrSidecar(linkedMerged, 2, 2)
ok('splitting a whole-book sidecar renumbers the selected range back to child page 1',
  linkedSlice.pages.length === 1 && linkedSlice.pages[0].n === 1 && linkedSlice.pages[0].text === '第二章', linkedSlice)
ok('a split range with no recognized pages does not create a fake empty OCR result',
  sliceLinkedOcrSidecar(linkedBase, 2, 2) === null)
const peerMatches = [
  { n: 2, page: { n: 2, text: '后页', finish: 'stop', chars: 2 } },
  { n: 1, page: { n: 1, text: '前页', finish: 'stop', chars: 2 } },
]
const adopted = matchedOcrSidecar({ pdf: { size: 10, mtimeMs: 20, pages: 2 } }, peerMatches, 2)
ok('a complete content-fingerprint cover is adopted in page order with zero-page cost',
  adopted !== null && adopted.pages.map(page => page.text).join(',') === '前页,后页' && adopted.cost.cny === 0
  && adopted.quality.coverage === 1)
const partialMatched = matchedOcrSidecar({ pdf: { size: 10, mtimeMs: 20, pages: 2 } }, peerMatches.filter(item => item.n === 1), 2)
ok('a partial content-fingerprint cover keeps only matched pages and measures coverage over the chapter',
  partialMatched !== null && partialMatched.pages.length === 1 && partialMatched.pages[0].n === 1
  && partialMatched.quality.coverage === 0.5, partialMatched)
ok('missing pages are listed for review so a partial result cannot pass the OCR gate',
  partialMatched !== null && partialMatched.quality.needsReview.join(',') === '2'
  && !ocrQualityUsable(partialMatched.quality) && missingOcrPages(partialMatched, 2).join(',') === '2')
const almostComplete = matchedOcrSidecar(
  { pdf: { size: 10, mtimeMs: 20, pages: 10 } },
  Array.from({ length: 9 }, (_, index) => ({ n: index + 1, page: { n: index + 1, text: 'x', finish: 'stop', chars: 1 } })),
  10,
)
ok('a partial cover above 80% coverage still fails the gate while one page is missing',
  almostComplete !== null && almostComplete.quality.coverage === 0.9
  && almostComplete.quality.needsReview.join(',') === '10' && !ocrQualityUsable(almostComplete.quality))
const mergedPartial = mergeOcrPages(
  { ...partialMatched, embedded: { format: 1, anchor: { bytes: 1, sha256: 'a'.repeat(64) } }, layer: { format: 1, streams: { 1: [9] } } },
  [{ n: 2, text: '新页', finish: 'stop', chars: 2 }],
  { size: 10, mtimeMs: 20, pages: 2 },
  { elapsedMs: 7, requests: 1, pages: 1 },
)
ok('merging matched and fresh pages recomputes full coverage, clears transient PDF metadata and bills only fresh pages',
  mergedPartial.pages.map(page => page.text).join(',') === '前页,新页'
  && mergedPartial.quality.coverage === 1 && mergedPartial.quality.needsReview.length === 0
  && mergedPartial.cost.pages === 1 && mergedPartial.cost.cny === 0.0015
  && mergedPartial.embedded === undefined && mergedPartial.layer === undefined, mergedPartial)

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-ocr-vault-'))
try {
  const source = join(work, 'chapter.pdf')
  const original = Buffer.from('%PDF-1.4 fake chapter for vault tests\n')
  await writeFile(source, original)
  const info0 = await stat(source)
  const identity0 = { size: info0.size, mtimeMs: Math.round(info0.mtimeMs), pages: 1 }
  const baseSidecar = toOcrSidecar({
    id: 'fake-1', page_count: 1,
    pages: [{ index: 0, text: '第一页 OCR 正文', finish_reason: 'stop' }],
    usage: { total_tokens: 4 },
  }, identity0, { mode: OCR_PURPOSE_RICH, expectedPages: 1, elapsedMs: 20, requests: 1 })
  const paths = ocrPaths(work, 'book-vault', 'c01')
  await writeOcr(paths, baseSidecar, formatOcrMarkdown(baseSidecar))
  const vault = fakeVault()
  const updated = await embedOcrCopy(vault, work, 'book-vault', 'c01', source, baseSidecar, formatOcrMarkdown(baseSidecar))
  const info1 = await stat(source)
  ok('embedding appends the package and refreshes the sidecar cache identity',
    vault.embeds === 1 && updated.pdf.size === info1.size && updated.embedded.anchor.bytes === original.length
    && updated.embedded.anchor.sha256 === vaultSha(original))
  ok('the cache still holds the same paid pages after the identity refresh',
    (await loadOcr(work, 'book-vault', 'c01', updated.pdf)).sidecar.pages[0].text === '第一页 OCR 正文')

  const cachedAgain = await loadOcrDurable(vault, work, 'book-vault', 'c01', source, updated.pdf)
  ok('a normal cache hit does not write or re-embed a second time', cachedAgain.existing !== null && vault.embeds === 1)

  await unlink(paths.json)
  await unlink(paths.markdown)
  const afterClear = await loadOcrDurable(vault, work, 'book-vault', 'c01', source, updated.pdf)
  ok('after the cache directory is cleared, the package rebuilds the OCR result without a new recognition',
    afterClear.existing !== null && afterClear.existing.sidecar.pages[0].text === '第一页 OCR 正文'
    && afterClear.existing.sidecar.embedded?.format === 1 && vault.embeds === 1)
  ok('the rebuilt sidecar names the current PDF bytes rather than the pre-embed size',
    afterClear.existing.sidecar.pdf.size === info1.size && afterClear.existing.sidecar.pdf.pages === 1)

  await writeFile(`${source}.tampered`, original)
  await appendFile(`${source}.tampered`, 'different bytes')
  const corrupted = Buffer.from(await readFile(source))
  corrupted[5] = corrupted[5] ^ 1
  await writeFile(source, corrupted)
  const broken = await loadOcrDurable(vault, work, 'book-vault', 'c01', source, { ...updated.pdf, mtimeMs: updated.pdf.mtimeMs + 1 })
  ok('a PDF whose bound prefix no longer matches is refused instead of applying stale OCR',
    broken.existing === null && broken.warning.includes('anchor-mismatch'))

  /* ------------------------------------------- no second charge through service -- */
  const source2 = join(work, 'chapter2.pdf')
  await writeFile(source2, Buffer.from('%PDF-1.4 fake chapter two\n'))
  const infoA = await stat(source2)
  const identityA = { size: infoA.size, mtimeMs: Math.round(infoA.mtimeMs), pages: 1 }
  const vault2 = fakeVault()
  let requests = 0
  let requestedPurpose = ''
  const body = JSON.stringify({ id: 'fake-2', page_count: 1, pages: [{ index: 0, text: '付费页', finish_reason: 'stop' }], usage: {} })
  const service = createOcrService({
    authorize: async () => ({ authorization: 'Bearer fake' }),
    fetchImpl: async (url, init) => { requests += 1; requestedPurpose = init.body.get('purpose'); return { ok: true, status: 200, text: async () => body } },
    vault: vault2,
  })
  await service.start({ libraryDir: work, book: 'book-vault', code: 'c02', source: source2, pdf: identityA, pages: 1 })
  for (let i = 0; i < 100 && service.status('book-vault', 'c02').state === 'running'; i += 1) await new Promise(resolve => setTimeout(resolve, 10))
  const done = service.status('book-vault', 'c02')
  ok('a new OCR run asks for rich layout on its first and only purchase', requests === 1 && requestedPurpose === OCR_PURPOSE_RICH, { requests, requestedPurpose })
  ok('a new OCR job is done only after its result is embedded', done.state === 'done' && vault2.embeds === 1 && done.embedError === '', done)
  const paths2 = ocrPaths(work, 'book-vault', 'c02')
  const side2 = JSON.parse(await readFile(paths2.json, 'utf8'))
  ok('the cache sidecar after embedding records the embedded marker and new PDF identity',
    side2.embedded?.format === 1 && side2.pdf.size === (await stat(source2)).size, side2.embedded)
  await unlink(paths2.json)
  await unlink(paths2.markdown)
  const again = await service.start({ libraryDir: work, book: 'book-vault', code: 'c02', source: source2, pdf: side2.pdf, pages: 1 })
  ok('clearing the cache after recognition and starting again is cached and makes no second API call',
    again.state === 'done' && again.cached === true && requests === 1, { again, requests })

  /* ------------------------------------ a failed PDF write keeps the paid result -- */
  const source3 = join(work, 'chapter3.pdf')
  await writeFile(source3, Buffer.from('%PDF-1.4 fake read-only chapter\n'))
  const infoB = await stat(source3)
  let readOnlyCalls = 0
  const failingVault = {
    readVerified: async () => null,
    embed: async () => { throw new Error('这个 PDF 是只读文件，无法写入 OCR 存档') },
  }
  const readOnlyService = createOcrService({
    authorize: async () => ({ authorization: 'Bearer fake' }),
    fetchImpl: async () => { readOnlyCalls += 1; return { ok: true, status: 200, text: async () => body } },
    vault: failingVault,
  })
  await readOnlyService.start({ libraryDir: work, book: 'book-vault', code: 'c03', source: source3, pdf: { size: infoB.size, mtimeMs: Math.round(infoB.mtimeMs), pages: 1 }, pages: 1 })
  for (let i = 0; i < 100 && readOnlyService.status('book-vault', 'c03').state === 'running'; i += 1) await new Promise(resolve => setTimeout(resolve, 10))
  const failedEmbed = readOnlyService.status('book-vault', 'c03')
  ok('a failed PDF append is reported as not done, names the write error, and keeps the result in cache',
    failedEmbed.state === 'error' && failedEmbed.embedError.includes('只读') && failedEmbed.error.includes('已保存')
    && (await loadOcr(work, 'book-vault', 'c03', { size: infoB.size, mtimeMs: Math.round(infoB.mtimeMs) })) !== null, failedEmbed)
  const retry = await readOnlyService.start({ libraryDir: work, book: 'book-vault', code: 'c03', source: source3, pdf: { size: infoB.size, mtimeMs: Math.round(infoB.mtimeMs), pages: 1 }, pages: 1 })
  ok('starting again after that failure returns the paid cache and does not call OCR a second time',
    retry.cached === true && retry.state === 'done' && readOnlyCalls === 1, { retry, readOnlyCalls })

  /* ------------------------------------------ partial content match buys only gaps -- */
  await mkdir(join(work, '整本'), { recursive: true })
  await writeFile(join(work, '整本', 'peer-partial.pdf'), '%PDF-1.4 peer package carrier\n')
  const partialSource = join(work, 'chapter-partial.pdf')
  await writeFile(partialSource, '%PDF-1.4 fake two-page chapter\n')
  const partialInfo = await stat(partialSource)
  const partialIdentity = { size: partialInfo.size, mtimeMs: Math.round(partialInfo.mtimeMs), pages: 2 }
  const matchedFirst = { n: 1, text: '已付费第一页', blocks: [{ kind: 'text', bbox: [0, 0, 500, 100], text: '已付费第一页' }], finish: 'stop', chars: 6, fingerprint: 'a'.repeat(64) }
  const partialVault = fakeVault(async () => ({
    targetPages: 2,
    matches: [{ n: 1, page: matchedFirst, from: join(work, '整本', 'peer-partial.pdf') }],
  }))
  const partialSlices = []
  const partialUploads = []
  const partialService = createOcrService({
    authorize: async () => ({ authorization: 'Bearer fake' }),
    vault: partialVault,
    slice: async (input, from, to, out) => {
      partialSlices.push([from, to])
      await writeFile(out, `%PDF-1.4 slice ${from}-${to}\n`)
    },
    fetchImpl: async (url, init) => {
      const file = init.body.get('file')
      partialUploads.push(file.name)
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          id: 'ocr-missing-page', page_count: 1,
          pages: [{ index: 0, text: '新识别的第二页', finish_reason: 'stop', blocks: [{ kind: 'text', bbox: [0, 0, 500, 100], text: '新识别的第二页' }] }],
          usage: { input_tokens: 2, output_tokens: 3 },
        }),
      }
    },
  })
  const partialStarted = await partialService.start({
    libraryDir: work, book: 'partial-match', code: 'c01', source: partialSource, pdf: partialIdentity, pages: 2,
  })
  ok('a partial content match starts with only the missing page in the job',
    partialStarted.state === 'running' && partialStarted.total === 1, partialStarted)
  const partialDone = await settled(partialService, 'partial-match', 'c01')
  const partialSaved = await loadOcr(work, 'partial-match', 'c01')
  ok('only the missing page is sliced and uploaded, and exactly one page is billed',
    partialDone.state === 'done' && partialSlices.length === 1 && partialSlices[0].join('-') === '2-2'
    && partialUploads.length === 1 && partialUploads[0] === 'p2-2.pdf'
    && partialDone.done === 1 && partialDone.total === 1 && partialDone.cny === 0.0015, { partialDone, partialSlices, partialUploads })
  ok('the merged sidecar has the matched and fresh pages in order with full coverage and only the fresh-page cost',
    partialSaved !== null && partialSaved.sidecar.pages.map(page => page.n).join(',') === '1,2'
    && partialSaved.sidecar.pages[0].text === '已付费第一页' && partialSaved.sidecar.pages[1].text === '新识别的第二页'
    && partialSaved.sidecar.quality.coverage === 1 && partialSaved.sidecar.quality.needsReview.length === 0
    && partialSaved.sidecar.cost.pages === 1 && partialSaved.sidecar.cost.cny === 0.0015
    && partialSaved.sidecar.embedded?.format === 1, partialSaved?.sidecar)
  ok('the matched pages are first saved as a partial sidecar and then finalized with the missing page',
    partialVault.embeds === 2, partialVault.embeds)

  /* --------------------------------- a failed full-cover embed must not re-buy matched pages -- */
  const fullSource = join(work, 'chapter-full-adopt.pdf')
  await writeFile(fullSource, '%PDF-1.4 fake full-cover chapter\n')
  const fullInfo = await stat(fullSource)
  const fullIdentity = { size: fullInfo.size, mtimeMs: Math.round(fullInfo.mtimeMs), pages: 2 }
  let fullAdoptCalls = 0
  const readOnlyMatchVault = {
    readVerified: async () => null,
    embed: async () => { throw new Error('这个 PDF 是只读文件，无法写入 OCR 存档') },
    match: async () => ({
      targetPages: 2,
      matches: [
        { n: 1, page: { n: 1, text: '免费第一页', finish: 'stop', chars: 5 }, from: join(work, '整本', 'peer-partial.pdf') },
        { n: 2, page: { n: 2, text: '免费第二页', finish: 'stop', chars: 5 }, from: join(work, '整本', 'peer-partial.pdf') },
      ],
    }),
  }
  const readOnlyMatchService = createOcrService({
    authorize: async () => ({ authorization: 'Bearer fake' }),
    vault: readOnlyMatchVault,
    fetchImpl: async () => { fullAdoptCalls += 1; throw new Error('a matched chapter must not call OCR') },
  })
  const fullAdoptJob = await readOnlyMatchService.start({
    libraryDir: work, book: 'full-adopt', code: 'c01', source: fullSource, pdf: fullIdentity, pages: 2,
  })
  const fullAdoptCache = await loadOcr(work, 'full-adopt', 'c01', fullIdentity)
  ok('a failed PDF write for a fully matched chapter keeps the cached pages and makes no paid OCR request',
    fullAdoptJob.state === 'error' && fullAdoptJob.embedError.includes('只读')
    && fullAdoptJob.error.includes('已保存') && fullAdoptCalls === 0
    && fullAdoptCache !== null && fullAdoptCache.sidecar.pages.map(page => page.text).join(',') === '免费第一页,免费第二页',
    { fullAdoptJob, fullAdoptCalls, cached: fullAdoptCache?.sidecar?.pages })

  /* --------------------------------- a failed partial run resumes without re-buying matches -- */
  const resumePeer = join(work, '整本', 'peer-resume.pdf')
  await writeFile(resumePeer, '%PDF-1.4 resume peer carrier\n')
  const resumeSource = join(work, 'chapter-resume.pdf')
  await writeFile(resumeSource, '%PDF-1.4 fake three-page chapter\n')
  const resumeInfo0 = await stat(resumeSource)
  const resumeIdentity0 = { size: resumeInfo0.size, mtimeMs: Math.round(resumeInfo0.mtimeMs), pages: 3 }
  let resumeMatches = 0
  const resumeVault = fakeVault(async () => {
    resumeMatches += 1
    return {
      targetPages: 3,
      matches: [
        { n: 3, page: { n: 3, text: '已付费第三页', finish: 'stop', chars: 6 }, from: resumePeer },
        { n: 1, page: { n: 1, text: '已付费第一页', finish: 'stop', chars: 6 }, from: resumePeer },
      ],
    }
  })
  const firstAttemptUploads = []
  const failingPartial = createOcrService({
    authorize: async () => ({ authorization: 'Bearer fake' }),
    vault: resumeVault,
    slice: async (input, from, to, out) => { await writeFile(out, `%PDF-1.4 slice ${from}-${to}\n`) },
    fetchImpl: async (url, init) => {
      firstAttemptUploads.push(init.body.get('file').name)
      throw new Error('network down')
    },
  })
  await failingPartial.start({
    libraryDir: work, book: 'partial-resume', code: 'c01', source: resumeSource, pdf: resumeIdentity0, pages: 3,
  })
  const resumeFailed = await settled(failingPartial, 'partial-resume', 'c01')
  const resumePartial = await loadOcr(work, 'partial-resume', 'c01')
  ok('a failed missing-page attempt keeps the matched pages as a partial result',
    resumeFailed.state === 'error' && firstAttemptUploads.length === 1 && firstAttemptUploads[0] === 'p2-2.pdf'
    && resumePartial !== null && resumePartial.sidecar.pages.map(page => page.n).join(',') === '1,3'
    && resumePartial.sidecar.quality.coverage === 2 / 3 && resumePartial.sidecar.quality.needsReview.join(',') === '2'
    && !ocrQualityUsable(resumePartial.sidecar.quality) && resumeVault.embeds === 1,
    { resumeFailed, pages: resumePartial?.sidecar?.pages, quality: resumePartial?.sidecar?.quality })
  const resumeInfo1 = await stat(resumeSource)
  const resumeIdentity1 = { size: resumeInfo1.size, mtimeMs: Math.round(resumeInfo1.mtimeMs), pages: 3 }
  const resumedUploads = []
  const resumedService = createOcrService({
    authorize: async () => ({ authorization: 'Bearer fake' }),
    vault: resumeVault,
    slice: async (input, from, to, out) => { await writeFile(out, `%PDF-1.4 slice ${from}-${to}\n`) },
    fetchImpl: async (url, init) => {
      const file = init.body.get('file')
      resumedUploads.push(file.name)
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          id: 'ocr-resume-gap', page_count: 1,
          pages: [{ index: 0, text: '续跑识别的第二页', finish_reason: 'stop' }],
        }),
      }
    },
  })
  const resumeStarted = await resumedService.start({
    libraryDir: work, book: 'partial-resume', code: 'c01', source: resumeSource, pdf: resumeIdentity1, pages: 3,
  })
  const resumeDone = await settled(resumedService, 'partial-resume', 'c01')
  const resumeSaved = await loadOcr(work, 'partial-resume', 'c01')
  ok('after a failure or restart, a partial result is resumed for its missing page instead of being returned as cached done',
    resumeStarted.state === 'running' && resumeStarted.total === 1 && resumeStarted.cached !== true
    && resumeDone.state === 'done' && resumedUploads.length === 1 && resumedUploads[0] === 'p2-2.pdf'
    && resumeMatches === 1 && resumeVault.embeds === 2, { resumeStarted, resumeDone, resumedUploads, resumeMatches, embeds: resumeVault.embeds })
  ok('resuming fills the gap, recomputes full quality, and bills only the newly recognised page',
    resumeSaved !== null && resumeSaved.sidecar.pages.map(page => page.n).join(',') === '1,2,3'
    && resumeSaved.sidecar.pages.map(page => page.text).join(',') === '已付费第一页,续跑识别的第二页,已付费第三页'
    && resumeSaved.sidecar.quality.coverage === 1 && resumeSaved.sidecar.quality.needsReview.length === 0
    && resumeSaved.sidecar.cost.pages === 1 && resumeDone.cny === 0.0015, { sidecar: resumeSaved?.sidecar, resumeDone })
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
