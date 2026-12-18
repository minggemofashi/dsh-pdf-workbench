/**
 * OCR-primary translation blocks: trusted rich blocks replace garbled native
 * blocks, while the page image stays attached for verification.
 *
 *   node test/ocr-translation-source.test.mjs
 *
 * Pure Node, temp files, fake model transport.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { mergeOcrTranslationBlocks, ocrTranslationBlocks } from '../src/host/ocr-translation-source.js'
import { translatePageBlocks } from '../src/host/translate-blocks.js'
import { formatOcrMarkdown, OCR_ENGINE, ocrPaths, writeOcr } from '../src/host/ocr.js'
import { ocrTranslationPages } from '../src/host/routes/translation.js'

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
const page = {
  n: 337,
  blocks: [
    { kind: 'page_number', bbox: [96, 35, 160, 47], text: '· 446 ·' },
    { kind: 'header', bbox: [359, 32, 700, 49], text: '第十八章 傅里叶级数与傅里叶变换' },
    { kind: 'text', bbox: [88, 74, 971, 213], text: '只要对实值函数完成证明即可. 利用函数 \\(f\\) 的一致连续性。' },
    { kind: 'image', bbox: [95, 379, 359, 474], text: '' },
    { kind: 'image_caption', bbox: [182, 492, 247, 508], text: '图105' },
    { kind: 'equation', bbox: [309, 736, 756, 783], text: '\\[\n\\int_ {0} ^ {x} f (t) d t = c _ {0} (f) x,\n\\]' },
    { kind: 'text', bbox: [92, 788, 971, 840], text: '其中求和按对称的部分和进行。' },
    { kind: 'list', bbox: [100, 850, 900, 870], text: '   ' },
    { kind: 'page_footnote', bbox: [92, 877, 971, 912], text: '① 克雷洛夫是俄国力学家和数学家。' },
    { kind: 'unknown_widget', bbox: [10, 10, 100, 100], text: 'not content' },
    { kind: 'text', bbox: [100, 100, 50, 200], text: 'bad box is dropped' },
  ],
}
const blocks = ocrTranslationBlocks(page, 337, fingerprint)
ok('noise and non-text blocks are dropped; text, captions, equations and footnotes remain',
  blocks.length === 5 && blocks.every(block => !['· 446 ·', '第十八章 傅里叶级数与傅里叶变换'].includes(block.text))
  && blocks.some(block => block.text === '图105') && blocks.some(block => block.text.includes('克雷洛夫')), blocks)
ok('OCR boxes convert from 0..1000 geometry to normalized rectangles',
  Math.abs(blocks[0].bbox[0] - 0.088) < 1e-12 && Math.abs(blocks[0].bbox[1] - 0.074) < 1e-12
  && Math.abs(blocks[0].bbox[2] - 0.883) < 1e-12 && Math.abs(blocks[0].bbox[3] - 0.139) < 1e-12,
  blocks[0])
ok('ids are fingerprint-based, not filename or local book page based',
  blocks[0].id === `ocr-${'a'.repeat(16)}-01` && blocks[1].id === `ocr-${'a'.repeat(16)}-02`, blocks.map(block => block.id))
const equation = blocks.find(block => block.kind === 'formula')
ok('the equation block keeps the OCR LaTeX as text and is classified as a formula',
  equation.text === page.blocks[5].text && equation.kind === 'formula' && equation.md === undefined, equation)
ok('heading/caption geometry is available to the overlay without becoming a hard translated-text box',
  blocks[0].kind === 'paragraph' && blocks[1].kind === 'paragraph' && blocks[1].align === 'center'
  && blocks[0].size === 1 && typeof blocks[0].firstBaseline === 'number')

const promptBlocks = blocks
const image = { attachmentId: 'page-image' }
let captured = null
const reply = Object.fromEntries(promptBlocks.map(block => [block.id, `EN ${block.id}`]))
reply[equation.id] = equation.text
const answer = await translatePageBlocks({
  chat: async request => { captured = request; return JSON.stringify(reply) },
  image, blocks: promptBlocks, target: 'en', ocrSource: true, ocrReference: 'ignored',
})
ok('the OCR-primary path keeps the page image for verification and marks the equation as a formula',
  captured.image === image && captured.prompt.includes(`[formula] ${equation.id}: ${equation.text}`)
  && !captured.prompt.includes('· 446 ·') && captured.prompt.includes('layout-aware OCR transcription')
  && captured.prompt.includes('Use the page image to verify') && captured.prompt.includes('do not translate or rephrase it'))
ok('the OCR-primary prompt does not append a duplicate OCR reference',
  !captured.prompt.includes('OCR REFERENCE') && captured.prompt.includes('Translate each block below into English.'))
ok('the model returns every requested block id with the equation kept as the returned formula',
  answer.length === promptBlocks.length && answer.every(row => row.id === equation.id ? row.md === equation.text : row.md.startsWith('EN ocr-')))
const merged = mergeOcrTranslationBlocks(blocks, answer)
ok('the equation answer stays in its reading-order position and translated blocks get their md',
  merged.length === blocks.length && merged[2].id === equation.id && merged[2].md === equation.text
  && merged[2].missing === false && merged[0].md.startsWith('EN ocr-') && merged[4].md.startsWith('EN ocr-'), merged)
const partiallyMissing = mergeOcrTranslationBlocks(blocks, answer.slice(0, 1))
ok('a skipped model block stays flagged instead of borrowing a neighbour translation',
  partiallyMissing[1].missing === true && partiallyMissing[1].md === '' && partiallyMissing[1].id === blocks[1].id
  && partiallyMissing[0].md === answer[0].md)

const onlyEquation = ocrTranslationBlocks({ blocks: [page.blocks[5]] }, 1, fingerprint)
let formulaRequest = null
const formulaAnswer = await translatePageBlocks({
  chat: async request => { formulaRequest = request; return JSON.stringify({ [onlyEquation[0].id]: '$$x^2$$' }) },
  image, blocks: onlyEquation, target: 'en', ocrSource: true,
})
const formulaOnly = mergeOcrTranslationBlocks(onlyEquation, formulaAnswer)
ok('a page with only an equation sends it as a formula the model returns rather than translating',
  onlyEquation.length === 1 && formulaRequest.prompt.includes(`[formula] ${onlyEquation[0].id}:`)
  && formulaOnly[0].missing === false && formulaOnly[0].md === '$$x^2$$')

// Real B-scheme output put raw LaTeX `\(f\)` inside a JSON string (invalid
// JSON escape). The parser must preserve the LaTeX instead of falling back to
// another paid whole-page call.
{
  const escapedBlocks = [{ id: 'ocr-esc-01', kind: 'paragraph', text: '\\(f\\) 连续' }]
  const rawModelReply = String.raw`{"ocr-esc-01":"Here \(f\) is continuous with \(\pi\) and \\ already escaped."}`
  let malformedRejected = false
  try { JSON.parse(rawModelReply) } catch { malformedRejected = true }
  const repairedAnswer = await translatePageBlocks({
    chat: async () => rawModelReply, image, blocks: escapedBlocks, target: 'en', ocrSource: true,
  })
  ok('raw LaTeX single-backslash escapes from a real model reply are repaired without losing parentheses or pi',
    malformedRejected && repairedAnswer.length === 1 && repairedAnswer[0].missing === false
    && repairedAnswer[0].md === 'Here \\(f\\) is continuous with \\(\\pi\\) and \\ already escaped.',
    repairedAnswer)
}

/* ------------------------------------------ trusted structured pages only -- */
const lib = await mkdtemp(join(tmpdir(), 'pdfdesk-ocr-translation-source-'))
try {
  const pdf = { size: 1000, mtimeMs: 2000 }
  const base = { version: 1, engine: { id: OCR_ENGINE, mode: 'rich_layout_recognition', api: 'v1/tools/ocr' }, pdf: { ...pdf, pages: 3 }, job: { id: 'j', elapsedMs: 1, requests: 1, pagesPerRequest: 3, expectedPages: 3 }, quality: { text: 'ocr', coverage: 1, needsReview: [] }, usage: null, cost: { pages: 3, cny: 0.0045 }, generatedAt: Date.now() }
  const plain = { n: 3, text: 'plain page', blocks: [], finish: 'stop', chars: 10 }
  const pageText = page.blocks.map(block => block.text).filter(Boolean).join('\n')
  const cleanPage = { ...page, n: 1, text: pageText, finish: 'stop', chars: pageText.length }
  const sidecar = { ...base, pages: [cleanPage, { ...page, n: 2, blocks: page.blocks, text: 'flagged page', finish: 'length', chars: 10 }, plain] }
  await writeOcr(ocrPaths(lib, 'book', 'c01'), sidecar, formatOcrMarkdown(sidecar))
  const got = await ocrTranslationPages(lib, 'book', 'c01', pdf, '', null, ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)])
  ok('only clean rich-OCR pages become structured sources; flagged and plain-text pages fall back',
    got.size === 1 && got.has(1) && got.get(1).reference.includes('只要对实值函数') && got.get(1).blocks.length === 5
    && got.get(1).blocks[0].id.startsWith('ocr-aaaaaaaaaaaaaaaa-'), [...got.keys()])
} finally {
  await rm(lib, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
