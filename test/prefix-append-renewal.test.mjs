/**
 * OCR append-only prefix renewal (2026-12-19).
 *
 *   node test/prefix-append-renewal.test.mjs
 *
 * A prefix may be reused after the PDF's size/mtime changed only when a
 * verified embedded-OCR anchor proves the current PDF is the original PDF's
 * bytes plus an append. Plain stat-aware checks, the embed-time carry-over and
 * the read-only chapter-prefix verdict are pinned here; no Python/model/network
 * is used.
 */
import { appendFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  CHAPTER_SESSIONS_FORMAT,
  chapterSessionsStale,
  readChapterSessions,
  renewChapterSessionsAfterAppend,
  writeChapterSessions,
} from '../src/host/chapter-sessions.js'
import {
  embedOcrCopy,
  formatOcrMarkdown,
  loadOcr,
  ocrPaths,
  verifiedOcrAnchor,
  writeOcr,
} from '../src/host/ocr.js'
import { anchorOf, makeOcrPackage, sha256Bytes } from '../src/host/ocr-vault.js'
import { createChapterRoutes } from '../src/host/routes/chapter.js'
import { ensureBaseSession } from '../src/host/base-session.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

const original = Buffer.from('%PDF-1.4 original chapter bytes for prefix renewal\n')
const appended = Buffer.from('\n% pdfdesk-ocr appended package bytes\n')
const oldIdentity = { size: original.length, mtimeMs: 1700000000000 }
const newIdentity = { size: original.length + appended.length, mtimeMs: 1700000005000 }
const anchor = anchorOf(original)
const manifest = () => ({
  format: CHAPTER_SESSIONS_FORMAT,
  base: { id: 'session-base', atSeq: 7 },
  pdf: { ...oldIdentity },
  branches: { qa: 'session-qa', exercise: 'session-exercise' },
  scan: true,
  scanText: '- **§1** 地图',
})

/* ------------------------------------------- 1. pure staleness evidence -- */
ok('the unchanged PDF identity is still fresh without any proof',
  chapterSessionsStale(manifest(), { ...oldIdentity }) === false)
ok('a changed identity is still stale without proof',
  chapterSessionsStale(manifest(), { ...newIdentity }) === true)
ok('a verified anchor matching the manifest old size keeps the prefix fresh',
  chapterSessionsStale(manifest(), { ...newIdentity }, anchor) === false)
ok('an anchor with another byte length is refused',
  chapterSessionsStale(manifest(), { ...newIdentity }, { ...anchor, bytes: anchor.bytes - 1 }) === true)
ok('a malformed anchor hash is refused',
  chapterSessionsStale(manifest(), { ...newIdentity }, { ...anchor, sha256: 'not-a-sha' }) === true)
ok('an anchor for a PDF that did not grow is refused',
  chapterSessionsStale(manifest(), { ...oldIdentity, mtimeMs: oldIdentity.mtimeMs + 1 }, anchor) === true)
ok('a stale manifest whose old size does not equal the anchor is refused (real content growth)',
  chapterSessionsStale({ ...manifest(), pdf: { size: oldIdentity.size + 3, mtimeMs: oldIdentity.mtimeMs } }, { ...newIdentity }, anchor) === true)
const postAppendManifest = { ...manifest(), pdf: { size: newIdentity.size, mtimeMs: newIdentity.mtimeMs - 132 } }
ok('a post-append manifest whose mtime drifted stays fresh with the verified anchor and matching current size',
  chapterSessionsStale(postAppendManifest, newIdentity, anchor) === false)
ok('the same drifted post-append manifest is still stale without the verified anchor',
  chapterSessionsStale(postAppendManifest, newIdentity) === true)
ok('an anchor cannot resurrect a malformed manifest',
  chapterSessionsStale({ ...manifest(), format: 2 }, { ...newIdentity }, anchor) === true
  && chapterSessionsStale({ ...manifest(), base: null }, { ...newIdentity }, anchor) === true
  && chapterSessionsStale(null, { ...newIdentity }, anchor) === true)

/* ------------------------------------------- 2. embed carry-over helper -- */
const root = await mkdtemp(join(tmpdir(), 'pdfdesk-prefix-renew-'))
try {
  const lib = join(root, 'lib')
  await mkdir(lib, { recursive: true })
  await writeChapterSessions(lib, 'book', 'c01', manifest())
  const renewed = await renewChapterSessionsAfterAppend(lib, 'book', 'c01', oldIdentity, newIdentity)
  const afterRenew = await readChapterSessions(lib, 'book', 'c01')
  ok('renewal carries only the pdf identity to the appended file',
    renewed === true && afterRenew.pdf.size === newIdentity.size && afterRenew.pdf.mtimeMs === newIdentity.mtimeMs
    && afterRenew.base.id === 'session-base' && afterRenew.base.atSeq === 7
    && afterRenew.branches.qa === 'session-qa' && afterRenew.branches.exercise === 'session-exercise'
    && afterRenew.scanText === manifest().scanText && afterRenew.format === CHAPTER_SESSIONS_FORMAT, afterRenew)
  ok('the renewed manifest checks fresh with plain stat', chapterSessionsStale(afterRenew, { ...newIdentity }) === false)
  await writeChapterSessions(lib, 'book', 'c01', manifest())
  ok('a manifest naming another PDF is not touched',
    await renewChapterSessionsAfterAppend(lib, 'book', 'c01', { ...oldIdentity, size: oldIdentity.size + 1 }, newIdentity) === false
    && JSON.stringify((await readChapterSessions(lib, 'book', 'c01')).pdf) === JSON.stringify(oldIdentity))
  ok('an embed that did not grow the file does not renew',
    await renewChapterSessionsAfterAppend(lib, 'book', 'c01', oldIdentity, oldIdentity) === false)
  ok('a missing manifest is not created by renewal',
    await renewChapterSessionsAfterAppend(lib, 'book', 'c99', oldIdentity, newIdentity) === false
    && await readChapterSessions(lib, 'book', 'c99') === null)
} finally {
  await rm(root, { recursive: true, force: true })
}

/* -------------------- 3. real embedOcrCopy carries a matching prefix -- */
const work = await mkdtemp(join(tmpdir(), 'pdfdesk-prefix-embed-'))
try {
  const lib = join(work, 'lib')
  const source = join(lib, 'chapter.pdf')
  await mkdir(lib, { recursive: true })
  await writeFile(source, original)
  const before = await stat(source)
  const beforeId = { size: before.size, mtimeMs: Math.round(before.mtimeMs) }
  await writeChapterSessions(lib, 'book', 'c01', {
    ...manifest(), pdf: { ...beforeId },
  })
  const sidecar = {
    version: 1,
    engine: { id: 'deepseek-ocr' },
    pdf: { size: beforeId.size, mtimeMs: beforeId.mtimeMs, pages: 1 },
    pages: [{ n: 1, text: '第一页 OCR', chars: 7, finish: 'stop' }],
    quality: { text: 'ocr', coverage: 1, needsReview: [] },
  }
  let stored = null
  const vault = {
    async embed(path, value) {
      const bytes = await readFile(path)
      const packageValue = makeOcrPackage(value, anchorOf(bytes))
      stored = { anchor: packageValue.anchor, data: packageValue.data }
      await appendFile(path, appended)
      return { anchor: packageValue.anchor, package: packageValue }
    },
    async readVerified(path) {
      if (stored === null) return null
      const bytes = await readFile(path)
      if (sha256Bytes(bytes.subarray(0, stored.anchor.bytes)) !== stored.anchor.sha256) throw new Error('anchor-mismatch')
      return { anchor: stored.anchor, sidecar: stored.data }
    },
  }
  const updated = await embedOcrCopy(vault, lib, 'book', 'c01', source, sidecar, formatOcrMarkdown(sidecar))
  const after = await stat(source)
  const afterId = { size: after.size, mtimeMs: Math.round(after.mtimeMs) }
  const carried = await readChapterSessions(lib, 'book', 'c01')
  ok('embedOcrCopy appended bytes and refreshed the OCR sidecar to the new identity',
    after.size > before.size && updated.pdf.size === afterId.size && updated.pdf.mtimeMs === afterId.mtimeMs)
  ok('embedOcrCopy renews the matching prefix identity without changing its base/branches',
    carried.pdf.size === afterId.size && carried.pdf.mtimeMs === afterId.mtimeMs
    && carried.base.id === 'session-base' && carried.branches.qa === 'session-qa', carried)
  ok('after the embed the prefix is fresh by plain stat and the paid OCR cache still loads',
    chapterSessionsStale(carried, afterId) === false
    && (await loadOcr(lib, 'book', 'c01', updated.pdf)).sidecar.pages[0].text === '第一页 OCR')
  ok('the verified anchor helper returns the verified anchor of this embedded PDF',
    JSON.stringify(await verifiedOcrAnchor(vault, source, updated.pdf)) === JSON.stringify(anchor))
  ok('the verified anchor helper fails closed when the package is absent or damaged',
    await verifiedOcrAnchor(null, source, updated.pdf) === null
    && await verifiedOcrAnchor({ async readVerified() { throw new Error('bad anchor') } }, source, updated.pdf) === null
    && await verifiedOcrAnchor({ async readVerified() { return { anchor: { bytes: 0, sha256: 'x' } } } }, source, updated.pdf) === null)

  // Reusing a pre-embed scan prefix needs the optional evidence; no agent or
  // model is created when the evidence is right.
  await writeChapterSessions(lib, 'book', 'c01', manifest())
  const reused = await ensureBaseSession({
    agents: null, libraryDir: lib, book: 'book', code: 'c01', pdf: oldIdentity,
    scan: true, ocrText: '地图', ocrAppendAnchor: anchor, agentOptions: null,
  })
  ok('ensureBaseSession reuses the old base when the verified append evidence matches',
    reused.created === false && reused.sessionId === 'session-base' && reused.manifest.base.atSeq === 7, reused)
} finally {
  await rm(work, { recursive: true, force: true })
}

/* --------------------- 4. read-only chapter-prefix verdict with proof -- */
const routeRoot = await mkdtemp(join(tmpdir(), 'pdfdesk-prefix-route-'))
try {
  const lib = join(routeRoot, 'lib')
  const bookDir = join(lib, '分片', 'book1')
  await mkdir(bookDir, { recursive: true })
  const source = join(bookDir, 'book1_c01_p1.pdf')
  await writeFile(source, Buffer.concat([original, appended]))
  const info = await stat(source)
  const current = { size: info.size, mtimeMs: Math.round(info.mtimeMs) }
  await writeChapterSessions(lib, 'book1', 'c01', {
    ...manifest(), pdf: { ...oldIdentity }, branches: { qa: 'session-qa' }, base: { id: 'session-base', atSeq: 7 },
  })
  const sidecar = {
    version: 1, engine: { id: 'deepseek-ocr' }, pdf: { ...current, pages: 1 },
    pages: [{ n: 1, text: '地图', chars: 2 }],
    embedded: { format: 1, anchor: { ...anchor } },
  }
  await writeOcr(ocrPaths(lib, 'book1', 'c01'), sidecar, formatOcrMarkdown(sidecar))
  const catalog = {
    books: [{ id: 'book1', dir: 'book1', title: '书', chapters: [{ code: 'c01', title: '第一章', file: 'book1_c01_p1', from: 1, to: 1 }] }],
  }
  const library = { id: 'lib', libraryDir: lib, fragmentDir: join(lib, '分片') }
  const context = {
    config: { toolsDir: join(routeRoot, 'tools') },
    options: {},
    catalog: async () => catalog,
    activeLibrary: async () => library,
    chapterPdf: async () => source,
    toolOutput: async () => JSON.stringify({ pages: [{ page: 1, text: '第一章正文。这里放足够长的中文，让文字层质量可用，不是扫描页。' }], chars: 34 }),
  }
  const response = () => ({ statusCode: 0, headers: {}, writableEnded: false, destroyed: false,
    writeHead(status, headers) { this.statusCode = status; this.headers = headers },
    end(body) { this.json = body === undefined ? undefined : JSON.parse(body); this.writableEnded = true } })
  const statusWith = async options => {
    const routes = createChapterRoutes({ ...context, options })
    const route = routes.find(item => item.path === '/pdfdesk/chapter-prefix')
    const out = response()
    await route.handler({ method: 'GET', headers: {}, socket: { remoteAddress: '127.0.0.1' } }, out,
      new URL('http://127.0.0.1/pdfdesk/chapter-prefix?book=book1&code=c01'))
    return out
  }
  const noProof = await statusWith({ ocr: null, ocrVault: null })
  ok('without an OCR vault the changed stat still reads stale', noProof.json.prefix === 'stale', noProof.json)
  const goodVault = { async readVerified(_path, identity) {
    return { anchor: { ...anchor }, sidecar: { ...sidecar, pdf: identity } }
  } }
  const proven = await statusWith({ ocr: null, ocrVault: goodVault })
  ok('with a verified append anchor the same manifest reads ready and keeps its base/branches',
    proven.json.prefix === 'ready' && proven.json.base.id === 'session-base' && proven.json.branches.qa === 'session-qa'
    && proven.json.ocr.state === 'done', proven.json)
  const badVault = { async readVerified() { throw new Error('anchor-mismatch') } }
  const mismatch = await statusWith({ ocr: null, ocrVault: badVault })
  ok('an anchor mismatch fails closed to stale', mismatch.json.prefix === 'stale', mismatch.json)
  const wrongAnchorVault = { async readVerified() { return { anchor: { bytes: anchor.bytes + 1, sha256: anchor.sha256 } } } }
  const wrongAnchor = await statusWith({ ocr: null, ocrVault: wrongAnchorVault })
  ok('a verified anchor for a different original length is refused by the route', wrongAnchor.json.prefix === 'stale', wrongAnchor.json)
} finally {
  await rm(routeRoot, { recursive: true, force: true })
}

/* --------------------------- 5. all consumers use the same verified proof -- */
const noteTaskText = await readFile(new URL('../src/host/note-task.js', import.meta.url), 'utf8')
const chapterRouteText = await readFile(new URL('../src/host/routes/chapter.js', import.meta.url), 'utf8')
ok('the note-task gate asks for the verified anchor and passes it into its stale check',
  /appendAnchor = await verifiedOcrAnchor\(input\.vault \?\? null, pdfPath, identity\)/u.test(noteTaskText)
  && /chapterSessionsStale\(manifest, identity, appendAnchor\)/u.test(noteTaskText))
ok('the base-session route passes the verified anchor into ensureBaseSession',
  /ocrAppendAnchor = await verifiedOcrAnchor\(options\?\.ocrVault \?\? null, source, pdfIdentity\)/u.test(chapterRouteText)
  && /const base = await ensureBaseSession\(\{[\s\S]{0,2200}ocrAppendAnchor,/u.test(chapterRouteText))

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
