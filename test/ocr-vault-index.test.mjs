/**
 * Derived page-fingerprint index: same-book matching avoids re-rendering an
 * unchanged PDF, survives a new vault instance, and invalidates by file stat.
 *
 *   node test/ocr-vault-index.test.mjs
 *
 * Pure Node, temp files, fake Python command runner (no PyMuPDF spawn).
 */
import { appendFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

import { anchorOf, createOcrVault, makeOcrPackage } from '../src/host/ocr-vault.js'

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

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-ocr-index-'))
try {
  const target = join(work, 'target.pdf')
  const peer = join(work, 'peer.pdf')
  const rich = join(work, 'peer-with-fingerprints.pdf')
  await writeFile(target, '%PDF target')
  await writeFile(peer, '%PDF peer')
  await writeFile(rich, '%PDF rich peer')
  const H = char => char.repeat(64)
  const fingerprintPages = new Map([
    [target, [H('a'), H('b')]],
    [peer, [H('b'), H('c')]],
    [rich, [H('d')]],
  ])
  const packages = new Map()
  const candidate = makeOcrPackage({
    version: 1, pages: [
      { n: 1, text: '候选第一页' },
      { n: 2, text: '候选第二页' },
    ],
  }, anchorOf(Buffer.from('%PDF peer')))
  packages.set(peer, { format: 1, kind: 'pdfdesk-ocr', anchor: anchorOf(Buffer.from('%PDF peer')), data: candidate.data })
  const richCandidate = makeOcrPackage({
    version: 1, pages: [{ n: 1, text: '已带指纹候选', fingerprint: H('a') }],
  }, anchorOf(Buffer.from('%PDF rich peer')))
  packages.set(rich, { format: 1, kind: 'pdfdesk-ocr', anchor: anchorOf(Buffer.from('%PDF rich peer')), data: richCandidate.data })

  const calls = []
  const run = async (script, args) => {
    calls.push(args)
    if (args[0] === 'fingerprints') {
      const pages = fingerprintPages.get(args[1]) ?? []
      return JSON.stringify({ ok: true, pages })
    }
    if (args[0] === 'read') {
      const pkg = packages.get(args[1])
      return JSON.stringify(pkg === undefined ? { ok: false, reason: 'missing' } : { ok: true, package: pkg })
    }
    if (args[0] === 'write') {
      const pkg = JSON.parse(await readFile(args[2], 'utf8'))
      await appendFile(args[1], `\n% fake revision ${Date.now()}\n`)
      return JSON.stringify({ ok: true, package: pkg })
    }
    return JSON.stringify({ ok: false, error: { code: 'unknown', message: 'unknown command' } })
  }
  const indexFile = join(work, '.data', 'ocr-page-index.json')
  const vault = createOcrVault({ script: 'fake.py', run, indexFile })
  const fpCalls = path => calls.filter(args => args[0] === 'fingerprints' && args[1] === path).length
  const totalFpCalls = () => calls.filter(args => args[0] === 'fingerprints').length

  const targetFps = await vault.fingerprints(target)
  ok('the first fingerprint request renders and returns pages in order', targetFps.join(',') === `${H('a')},${H('b')}`)
  await vault.fingerprints(target)
  ok('an unchanged file uses the in-memory index without rendering again', fpCalls(target) === 1)
  const stored = JSON.parse(await readFile(indexFile, 'utf8'))
  ok('the derived index persists only fingerprint data for the file identity',
    stored.format === 1 && Object.keys(stored.files).length === 1
    && Object.values(stored.files)[0].pages.length === 2, stored)

  const firstMatch = await vault.match(target, [peer, rich])
  ok('match returns target pages whose content fingerprints equal candidate pages',
    firstMatch.targetPages === 2 && firstMatch.matches.length === 2
    && firstMatch.matches[0].n === 1 && firstMatch.matches[0].from === rich && firstMatch.matches[0].page.text === '已带指纹候选'
    && firstMatch.matches[1].n === 2 && firstMatch.matches[1].from === peer && firstMatch.matches[1].page.n === 2
    && firstMatch.matches[1].page.fingerprint === H('b'), firstMatch)
  ok('a legacy candidate without stored fingerprints is rendered once; a rich candidate is not',
    fpCalls(target) === 1 && fpCalls(peer) === 1 && fpCalls(rich) === 0, calls.map(args => basename(args[1] ?? args[0])))
  const before = totalFpCalls()
  await vault.match(target, [peer, rich])
  ok('a repeated match renders neither the target nor that legacy candidate again', totalFpCalls() === before)

  const restarted = createOcrVault({ script: 'fake.py', run, indexFile })
  const afterRestart = await restarted.match(target, [peer, rich])
  ok('a new vault instance reuses the persisted index and still returns the same matches',
    afterRestart.matches.length === 2 && totalFpCalls() === before, { calls: totalFpCalls(), before })

  // Appending our own invisible layer/package changes bytes but not pixels.
  // Embedding a partial sidecar with one known fingerprint must carry the
  // previous page fingerprints forward for the new stat without re-rendering.
  const sidecar = { version: 1, engine: { id: 'deepseek-ocr' }, pdf: { pages: 2 }, pages: [{ n: 1, text: 'p', fingerprint: H('a') }] }
  await restarted.embed(target, sidecar)
  const afterEmbed = totalFpCalls()
  const carried = await restarted.fingerprints(target)
  ok('embedding refreshes the indexed stat and carries unchanged page fingerprints forward',
    carried.join(',') === `${H('a')},${H('b')}` && totalFpCalls() === afterEmbed, { carried, before: afterEmbed, after: totalFpCalls() })
  await restarted.embed(target, sidecar, { stripFrom: [peer] })
  const writeArgs = calls.filter(args => args[0] === 'write').at(-1) ?? []
  ok('matched-peer strip hints are forwarded to the package writer as extra arguments, never as package data',
    writeArgs[3] === peer && writeArgs.length === 4, writeArgs)

  await appendFile(target, '\n% external edit')
  const refreshed = await restarted.fingerprints(target)
  ok('an external byte change invalidates the cached identity and renders again',
    refreshed.length === 2 && fpCalls(target) === 2, { calls: fpCalls(target) })

  await writeFile(indexFile, '{broken json', 'utf8')
  const cold = createOcrVault({ script: 'fake.py', run, indexFile })
  const coldPages = await cold.fingerprints(peer)
  ok('a damaged derived index is ignored and rebuilt rather than failing OCR', coldPages.length === 2)
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
