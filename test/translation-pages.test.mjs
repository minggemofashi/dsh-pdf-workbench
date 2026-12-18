/**
 * Shared per-page translation cache: portable across copies of the same page.
 *
 *   node test/translation-pages.test.mjs
 *
 * Pure Node, temporary files, no model call, no Python.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import {
  applyTranslationPage, makeTranslationPageRecord, readTranslationPage, translationIdentity, translationPageFile,
  writeTranslationPage,
} from '../src/host/translation-pages.js'
import { createOcrVault } from '../src/host/ocr-vault.js'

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

const fingerprint = 'a'.repeat(64)
const original = [
  { id: 'b-0337-01', page: 337, text: '定理 18.1 设函数 f 连续。', bbox: [0.1, 0.1, 0.8, 0.08], md: '译文一' },
  { id: 'b-0337-02', page: 337, text: 'The series converges.', bbox: [0.1, 0.2, 0.8, 0.05], md: '译文二' },
]
const splitCopy = original.map((block, index) => ({ ...block, id: `b-0001-0${index + 1}`, page: 1 }))
const identity = translationIdentity({ fingerprint, target: 'zh', model: 'provider / model', reference: 'OCR 原文  ', blocks: original })
const copyIdentity = translationIdentity({ fingerprint, target: 'zh', model: 'provider / model', reference: 'OCR 原文', blocks: splitCopy })
ok('the source hash ignores local page numbers and block ids', identity.sourceHash === copyIdentity.sourceHash)
ok('the full translation key is identical for the original and the split copy', identity.key === copyIdentity.key)
const changedModel = translationIdentity({ fingerprint, target: 'zh', model: 'provider / other', reference: 'OCR 原文', blocks: original })
const changedTarget = translationIdentity({ fingerprint, target: 'en', model: 'provider / model', reference: 'OCR 原文', blocks: original })
const changedOcr = translationIdentity({ fingerprint, target: 'zh', model: 'provider / model', reference: 'OCR 校正', blocks: original })
const changedText = translationIdentity({ fingerprint, target: 'zh', model: 'provider / model', reference: 'OCR 原文', blocks: [{ ...original[0], text: 'changed' }, original[1]] })
const otherFingerprint = translationIdentity({ fingerprint: 'b'.repeat(64), target: 'zh', model: 'provider / model', reference: 'OCR 原文', blocks: original })
ok('model, target language, OCR text, source text and page fingerprint each invalidate the key',
  new Set([identity.key, changedModel.key, changedTarget.key, changedOcr.key, changedText.key, otherFingerprint.key]).size === 6)
ok('blank OCR reference has the same empty OCR hash regardless of whitespace',
  translationIdentity({ fingerprint, target: 'zh', model: 'm', reference: '  ', blocks: [] }).ocrHash === ''
  && translationIdentity({ fingerprint, target: 'zh', model: 'm', reference: undefined, blocks: [] }).ocrHash === '')
ok('only fixed-width digest identities are accepted as cache paths',
  translationPageFile('root', identity).includes(fingerprint) && (() => {
    try { translationPageFile('root', { fingerprint: '../x', target: 'zh', key: 'a'.repeat(64) }); return false } catch { return true }
  })() && (() => {
    try { translationPageFile('root', { fingerprint, target: 'zh', key: '../../x' }); return false } catch { return true }
  })())

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-translation-pages-'))
try {
  const root = join(work, '.pages')
  const record = makeTranslationPageRecord(identity, original, original.map(block => ({ ...block })), '译文一\n\n译文二')
  const path = await writeTranslationPage(root, record)
  ok('a translated page round-trips through the shared store', path === translationPageFile(root, identity)
    && (await readTranslationPage(root, identity))?.markdown === '译文一\n\n译文二')
  const read = await readTranslationPage(root, copyIdentity)
  const applied = applyTranslationPage(read, splitCopy)
  ok('a split copy reuses the text and gets its own block ids and local geometry',
    applied !== null && applied.translated?.length === 2 && applied.translated[0].id === 'b-0001-01'
    && applied.translated[1].md === '译文二' && applied.translated[0].page === 1 && applied.markdown === '译文一\n\n译文二',
    applied)
  ok('a changed local source block no longer matches the cached row',
    applyTranslationPage(read, [splitCopy[0], { ...splitCopy[1], text: 'different' }]) === null)
  ok('a cache record for another identity is a miss',
    (await readTranslationPage(root, changedModel)) === null && (await readTranslationPage(root, changedOcr)) === null)
  const markdownOnly = makeTranslationPageRecord(identity, null, null, '整页回退译文')
  await writeTranslationPage(root, markdownOnly)
  const fallback = applyTranslationPage(await readTranslationPage(root, copyIdentity), splitCopy)
  ok('a whole-page fallback record is reusable without claiming block alignment',
    fallback !== null && fallback.markdown === '整页回退译文' && fallback.translated === null)
  const corruptPath = translationPageFile(root, changedTarget)
  await mkdir(dirname(corruptPath), { recursive: true })
  await writeFile(corruptPath, '{not json', 'utf8')
  ok('a corrupt shared record is a miss rather than a translation failure',
    (await readTranslationPage(root, changedTarget)) === null)
  const mismatched = JSON.parse(await readFile(path, 'utf8'))
  mismatched.model = 'other model'
  const wrongPath = translationPageFile(root, changedModel)
  await mkdir(dirname(wrongPath), { recursive: true })
  await writeFile(wrongPath, JSON.stringify({ ...mismatched, ...changedModel, model: 'tampered' }), 'utf8')
  const stored = JSON.parse(await readFile(wrongPath, 'utf8'))
  ok('the stored identity is verified again on read', stored.key === changedModel.key && stored.model === 'tampered'
    && (await readTranslationPage(root, changedModel)) === null)
} finally {
  await rm(work, { recursive: true, force: true })
}

/* ------------------------------------------------------- vault fingerprints -- */
{
  const fingerprintWork = await mkdtemp(join(tmpdir(), 'pdfdesk-vault-fingerprints-'))
  const sample = join(fingerprintWork, 'sample.pdf')
  await writeFile(sample, '%PDF-1.4 sample')
  const calls = []
  const pageHashes = ['1'.repeat(64), '2'.repeat(64)]
  const vault = createOcrVault({
    script: 'fake.py',
    run: async (script, args) => { calls.push([script, ...args]); return JSON.stringify({ ok: true, pages: pageHashes }) },
  })
  const got = await vault.fingerprints(sample)
  ok('the vault bridge asks the local tool for every page fingerprint and returns them in order',
    got.length === 2 && got[0] === pageHashes[0] && got[1] === pageHashes[1]
    && calls.length === 1 && calls[0][0] === 'fake.py' && calls[0][1] === 'fingerprints' && calls[0][2] === sample,
    { got, calls })
  const bad = createOcrVault({ script: 'fake.py', run: async () => JSON.stringify({ ok: true, pages: ['bad'] }) })
  let rejected = ''
  try { await bad.fingerprints(sample) } catch (error) { rejected = error.code }
  ok('an invalid fingerprint response is refused rather than trusted', rejected === 'invalid', rejected)
  await rm(fingerprintWork, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
