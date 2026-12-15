/**
 * OCR reference for the vision translation prompt (T-20261215-07).
 *
 *   node test/translate-ocr-reference.test.mjs
 *
 * The translation call stays a vision call: the same page image, the same
 * block ids and the same JSON contract. These checks pin that the optional
 * per-page OCR text is only extra evidence, that the no-reference prompt is
 * unchanged, and that the gate in front of the reference is the notes' gate
 * (clean OCR or an explicit ocr-allow.json), never a flagged/truncated page.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { translatePageBlocks } from '../src/host/translate-blocks.js'
import { translatePage } from '../src/host/translate.js'
import { ocrTranslationReference } from '../src/host/routes/translation.js'
import { ocrPaths, writeOcr, formatOcrMarkdown, writeOcrAllow, OCR_ENGINE } from '../src/host/ocr.js'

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

const IMAGE = { attachmentId: 'sha256:test-page-image' }

/* ---------------------------------------------- block prompt + reference -- */
{
  const blocks = [
    { id: 'b-001', text: 'Hello world' },
    { id: 'b-002', text: 'The energy is E.' },
  ]
  let captured = null
  const reply = JSON.stringify({ 'b-001': '你好，世界', 'b-002': '能量是 $E$。' })
  const chat = async request => {
    captured = request
    return reply
  }

  const plain = await translatePageBlocks({ chat, image: IMAGE, blocks, target: 'zh' })
  ok('without a reference the block prompt is the old one (no OCR section, old ending)',
    captured.prompt.includes('BLOCKS:\nb-001: Hello world\nb-002: The energy is E.')
    && !captured.prompt.includes('OCR REFERENCE')
    && captured.prompt.endsWith('BLOCKS:\nb-001: Hello world\nb-002: The energy is E.'), captured.prompt)
  ok('without a reference the parsed blocks come back unchanged',
    plain.length === 2 && plain[0].md === '你好，世界' && plain[1].md === '能量是 $E$。')

  const beforeBlank = captured.prompt
  await translatePageBlocks({ chat, image: IMAGE, blocks, target: 'zh', reference: '   ' })
  ok('a blank reference leaves the prompt byte-for-byte the old one', captured.prompt === beforeBlank)

  const reference = '  定理 18.1：$\\vec{E}_{内}=0$（第 20 页 OCR）  '
  await translatePageBlocks({ chat, image: IMAGE, blocks, target: 'zh', reference, onUsage: () => {} })
  ok('a non-empty reference is appended with its purpose and trimmed text',
    captured.prompt.includes('OCR REFERENCE')
    && captured.prompt.includes('定理 18.1：$\\vec{E}_{内}=0$（第 20 页 OCR）')
    && !captured.prompt.includes('OCR REFERENCE — 定理')
    && captured.prompt.includes('BLOCKS:\nb-001: Hello world'), captured.prompt)
  ok('the OCR reference explicitly keeps the block-id and no-merge contract',
    captured.prompt.includes('never add, drop, merge or split blocks')
    && captured.prompt.includes('block ids above are still the only ids to return')
    && captured.prompt.includes('JSON object only'), captured.prompt)
  ok('the image object, target language and onUsage path are unchanged',
    captured.image === IMAGE && captured.prompt.includes('Simplified Chinese')
    && typeof captured.onUsage === 'function' && captured.signal === undefined)
  ok('the reference does not change the returned block md',
    plain[0].md === '你好，世界' && plain[1].md === '能量是 $E$。')
  ok('the English direction still works with a reference',
    (await (async () => {
      await translatePageBlocks({ chat, image: IMAGE, blocks, target: 'en', reference: '原文 OCR' })
      return captured.prompt.startsWith('You are a mathematics textbook translator.')
        && captured.prompt.includes('Translate each block below into English.')
        && captured.prompt.includes('原文 OCR')
    })()) === true)
}

/* -------------------------------------------------- page prompt + reference -- */
{
  let captured = null
  const chat = async request => {
    captured = request
    return '# 译文'
  }
  await translatePage({ chat, image: IMAGE, target: 'zh' })
  const oldPrompt = captured.prompt
  ok('without a reference the whole-page prompt is the old Markdown-only prompt',
    oldPrompt.includes('Return Markdown only') && !oldPrompt.includes('OCR REFERENCE'))
  await translatePage({ chat, image: IMAGE, target: 'zh', reference: 'OCR 文本 $a^2+b^2$' })
  ok('the whole-page fallback also takes the OCR text as extra evidence',
    captured.prompt.includes('OCR REFERENCE:') && captured.prompt.includes('OCR 文本 $a^2+b^2$')
    && captured.prompt.includes('included below as a reference')
    && captured.prompt.includes('Return Markdown only') && captured.image === IMAGE,
    captured.prompt)
  await translatePage({ chat, image: IMAGE, target: 'zh', reference: '   ' })
  ok('a blank reference leaves the whole-page prompt byte-for-byte the old one', captured.prompt === oldPrompt)
}

/* ---------------------------------------------------------- OCR gate helper -- */
{
  const lib = await mkdtemp(join(tmpdir(), 'pdfdesk-ocr-ref-'))
  const book = 'book-ocr-ref'
  const code = 'c01'
  const pdf = { size: 1000, mtimeMs: 2000 }
  const paths = ocrPaths(lib, book, code)

  const page = (n, text, finish = 'stop') => ({ n, text, blocks: [], finish, chars: text.length })
  const sidecarOf = (pages, coverage, needsReview) => ({
    version: 1,
    engine: { id: OCR_ENGINE, mode: 'text_recognition', api: 'v1/tools/ocr' },
    pdf: { size: pdf.size, mtimeMs: pdf.mtimeMs, pages: 3 },
    job: { id: 'job', elapsedMs: 1, requests: 1, pagesPerRequest: 3, expectedPages: 3 },
    quality: { text: 'ocr', coverage, needsReview },
    pages,
    usage: null,
    cost: { pages: 3, cny: 0.0045 },
    generatedAt: Date.now(),
  })
  const save = async sidecar => writeOcr(paths, sidecar, formatOcrMarkdown(sidecar))

  try {
    ok('no sidecar → no reference pages (empty Map)',
      (await ocrTranslationReference(lib, book, code, pdf)) instanceof Map
      && (await ocrTranslationReference(lib, book, code, pdf)).size === 0)

    // Clean gate (coverage 1, no needsReview): every page with text is usable.
    await save(sidecarOf([page(1, ' 第一页原文 '), page(2, ''), page(3, '第三页 $x^2$ ')],
      1, []))
    let got = await ocrTranslationReference(lib, book, code, pdf)
    ok('a clean OCR chapter yields page number → trimmed text (empty pages omitted)',
      got instanceof Map && got.size === 2 && got.get(1) === '第一页原文'
      && got.get(3) === '第三页 $x^2$' && !got.has(2), [...got])

    // Gate fails without an allowance: the chapter is ignored entirely.
    await save(sidecarOf([page(1, '第一页原文'), page(2, '坏页文字'), page(3, '第三页原文')],
      0.5, [2]))
    got = await ocrTranslationReference(lib, book, code, pdf)
    ok('OCR below the coverage gate without an allowance gives no reference', got.size === 0)

    // Same failed gate but coverage 0.99 with a flagged page (finished length).
    const flaggedSidecar = sidecarOf([page(1, '第一页原文'), page(2, '坏页文字', 'length'), page(3, '第三页原文')],
      0.99, [2])
    await save(flaggedSidecar)
    got = await ocrTranslationReference(lib, book, code, pdf)
    ok('a chapter with a flagged page is not usable automatically (notes gate)', got.size === 0)

    // The reader's explicit allowance opens the gate; the flagged page itself
    // still stays out of the prompt.
    await writeOcrAllow(lib, book, code, flaggedSidecar)
    got = await ocrTranslationReference(lib, book, code, pdf)
    ok('with ocr-allow.json the clean pages become references but the flagged page is skipped',
      got.size === 2 && got.get(1) === '第一页原文' && got.get(3) === '第三页原文' && !got.has(2),
      [...got])

    // A stale PDF identity invalidates even an allowed sidecar.
    got = await ocrTranslationReference(lib, book, code, { size: pdf.size + 1, mtimeMs: pdf.mtimeMs })
    ok('a stale sidecar (other PDF identity) gives no reference', got.size === 0)

    // A page whose finish is not stop is skipped even if needsReview omits it.
    await save(sidecarOf([page(1, '第一页原文'), page(2, '坏页文字', 'length'), page(3, '第三页原文')], 1, []))
    got = await ocrTranslationReference(lib, book, code, pdf)
    ok('per-page finish=length pages are excluded even when the quality gate is clean',
      got.size === 2 && !got.has(2), [...got])

    // Stale allow from an older sidecar must not leak through a new PDF identity.
    got = await ocrTranslationReference(lib, book, code, { size: pdf.size, mtimeMs: pdf.mtimeMs + 1 })
    ok('an allow for a previous PDF does not resurrect the new one', got.size === 0)
  } finally {
    await rm(lib, { recursive: true, force: true })
  }
}

console.log(failures === 0 ? `\n${checks} checks\ntranslate OCR reference ok` : `\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
