/**
 * PDF text selection MVP: transparent PDF.js TextLayer, copy, quote excerpt.
 *
 *   node test/pdf-text-select.test.mjs
 *
 * Pure checks cover the excerpt payload/extraction contract and static wiring
 * cover the reader/split tool entry, overlay, and PDF.js TextLayer lifecycle.
 * No browser/PDF is spawned here; real selection geometry is listed as a manual
 * check in the change record.
 */
import { readFileSync } from 'node:fs'
import { attachmentContextText, quoteAttachmentOf } from '../src/client/features/chat/attachment-model.js'
import { zh, en } from '../src/client/shared/locale.js'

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

const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')

/* ------------------------------------------------ excerpt payload -------- */
const selected = '设 $f$ 在 $x=0$ 连续，取 $\\varepsilon=1$。'
const pdfQuote = quoteAttachmentOf({
  text: selected, address: '', page: 12, excerpt: true, bookId: 'book-1', code: 'c03',
})
ok('a PDF selection quote keeps its label and carries the full selected excerpt for the model',
  pdfQuote !== null && pdfQuote.kind === 'quote'
  && pdfQuote.payload.address === '' && pdfQuote.payload.page === 12
  && pdfQuote.payload.excerpt === selected && pdfQuote.payload.source === 'pdf'
  && pdfQuote.payload.bookId === 'book-1' && pdfQuote.payload.code === 'c03',
  pdfQuote)
const ordinaryQuote = quoteAttachmentOf({ text: '普通选区', address: 'thm-thm-1.1', page: 3 })
same('an ordinary DOM quote keeps its old address-only payload',
  ordinaryQuote.payload, { address: 'thm-thm-1.1', page: 3 })
ok('the hidden prompt context tells the model to read an excerpt directly, not fetch only by address',
  attachmentContextText([pdfQuote]).includes('payload.excerpt 是用户直接选中的原文全文')
  && attachmentContextText([pdfQuote]).includes('设 $f$ 在 $x=0$ 连续')
  && !attachmentContextText([pdfQuote]).includes('选区正文不发过来'),
  attachmentContextText([pdfQuote]).slice(0, 700))
ok('the ordinary quote still tells the model to look up by address and not quote a body',
  attachmentContextText([ordinaryQuote]).includes('选区正文不发过来'))
ok('the excerpt field is opt-in: a plain quote never gets an excerpt or source',
  ordinaryQuote.payload.excerpt === undefined && ordinaryQuote.payload.source === undefined)

/* -------------------------------------------------- tool & overlay wiring -- */
const readerText = source('features/reader/reader.js')
const sideText = source('features/reader/side.js')
const layerText = source('features/reader/text-select.js')
const themeText = source('app/theme.js')
ok('the main reader adds an independent 选择文字 tool with its own label/icon, not reusing object select',
  readerText.includes("readerDrawTool('readtext', 'textSelect'")
  && readerText.includes("railTool('readtext', 'textSelect'")
  && readerText.includes("annotTool === 'readtext'"))
ok('the reader mounts the selection layer for an eligible original PDF only, not for translation/produced files',
  readerText.includes('const canSelectText = chapterDocument')
  && readerText.includes("const textSelectLayer = canSelectText && annotTool === 'readtext'")
  && readerText.includes('PdfTextSelectLayer')
  && readerText.includes("annotTool !== 'mask' && annotTool !== 'readtext'")
  && readerText.includes("annotTool === '' || annotTool === 'readtext'"))
ok('the selection layer rides both single-page children and continuous interactive overlay',
  /children: \[[\s\S]{0,600}textSelectLayer/.test(readerText)
  && /overlay:[\s\S]{0,260}textSelectLayer/.test(readerText)
  && /overlay: \(masksLayer === null[\s\S]{0,300}textSelectLayer/.test(readerText))
ok('the split/right preview adds the same 选择文字 button and shares the same layer component',
  sideText.includes("import { PdfTextSelectLayer } from './text-select.js'")
  && sideText.includes("format('textSelect')")
  && sideText.includes("onClick: () => toggleTool('readtext')")
  && sideText.includes("tool === 'readtext'")
  && sideText.includes('const textSelectLayer = tool === \'readtext\' && canSelectText')
  && sideText.includes("docVariant !== 'translated'"))
ok('the selection layer uses PDF.js TextLayer over getTextContent with cleanup and transparent native-selectable text',
  layerText.includes('const page = await props.doc.getPage(props.pageNumber)')
  && layerText.includes('await page.getTextContent()')
  && layerText.includes('new lib.TextLayer({ textContentSource: textContent, container: node, viewport })')
  && layerText.includes('await layer.render()')
  && layerText.includes('typeof layer.cancel === \'function\'')
  && layerText.includes('node.replaceChildren()')
  && layerText.includes('loadPdfjs()'))
ok('the floating selection bar offers copy and quote, and only quote sends a PDF excerpt to the QA draft',
  layerText.includes("format('textSelectCopy')")
  && layerText.includes("format('textSelectQuote')")
  && layerText.includes("addQuoteToChat(props.bookId, props.code, {")
  && layerText.includes("page: props.pageNumber, excerpt: true")
  && layerText.includes('navigator.clipboard')
  && layerText.includes("input.setAttribute('readonly'"))
ok('the text layer CSS is transparent, user-selectable, and uses project theme tokens for selection',
  themeText.includes('.md-pdf-text-layer {') && themeText.includes('user-select: text')
  && themeText.includes('.md-pdf-text-layer ::selection')
  && themeText.includes('var(--dsw-alias-brand-primary)')
  && !themeText.includes('.md-pdf-text-layer { color: #'))
ok('a scanned page (no PDF text) falls back to its stored OCR text in a selectable panel',
  layerText.includes("request('POST', 'chapter-ocr'")
  && layerText.includes("action: 'page-text'")
  && layerText.includes('hasPdfText')
  && layerText.includes('md-pdf-text-fallback')
  && layerText.includes("format('textSelectOcrFallback')")
  && layerText.includes("format('textSelectNoText')")
  && themeText.includes('.md-pdf-text-fallback {')
  && themeText.includes('user-select: text'))
ok('the scanned-page fallback and empty-state copy exist in both languages',
  typeof zh.textSelectNoText === 'string' && zh.textSelectNoText !== ''
  && typeof en.textSelectNoText === 'string' && en.textSelectNoText !== ''
  && typeof zh.textSelectOcrFallback === 'string' && zh.textSelectOcrFallback !== ''
  && typeof en.textSelectOcrFallback === 'string' && en.textSelectOcrFallback !== '')
ok('the copy/quote action bar overrides the overlay pointer-events:none so its buttons are clickable',
  layerText.includes("pointerEvents: 'auto'"))
ok('PDF.js markedContent spans use display: contents (not a zero-size absolute box) so selected ranges stay on the intended text',
  themeText.includes('.md-pdf-text-layer .markedContent { display: contents; }')
  && !themeText.includes('.md-pdf-text-layer .markedContent { top: 0; height: 0; }'))
ok('the endOfContent box stays below the page: expanding it over the text on mousedown blocks Chromium drag selection',
  layerText.includes("className = 'endOfContent'")
  && !layerText.includes("node.classList.add('selecting')")
  && !layerText.includes("node.classList.remove('selecting')")
  && !layerText.includes("addEventListener('mousedown', beginSelection)")
  && themeText.includes('.md-pdf-text-layer .endOfContent { display: block;')
  && !themeText.includes('.md-pdf-text-layer.selecting .endOfContent { top: 0; }'))
ok('the UI label is localized in both tables, and the new keys exist in zh and en',
  zh.textSelect === '选择文字' && en.textSelect === 'Select text'
  && zh.textSelectCopy === '复制原文' && en.textSelectCopy === 'Copy text'
  && typeof zh.textSelectQuote === 'string' && typeof en.textSelectQuote === 'string')

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`PDF TEXT SELECT FAILED (${failures})`)
  process.exit(1)
}
console.log('pdf text select ok')
