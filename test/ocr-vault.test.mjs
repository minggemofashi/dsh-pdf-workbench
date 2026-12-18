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
import { appendFile, mkdtemp, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  createOcrService, embedOcrCopy, loadOcr, loadOcrDurable, ocrPaths, matchedOcrSidecar, mergeLinkedOcrSidecar, sliceLinkedOcrSidecar,
  OCR_ENGINE, OCR_PURPOSE_RICH, toOcrSidecar, writeOcr, formatOcrMarkdown,
} from '../src/host/ocr.js'
import {
  anchorOf, makeOcrPackage, parseOcrPackage, sha256Bytes as vaultSha,
} from '../src/host/ocr-vault.js'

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
function fakeVault() {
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
  }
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
ok('a partial content-fingerprint cover is not mistaken for a complete OCR run',
  matchedOcrSidecar({ pdf: { size: 10, mtimeMs: 20, pages: 2 } }, peerMatches.slice(0, 1), 2) === null)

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
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
