/**
 * A produced PDF's ink belongs to that PDF, not to its chapter.
 *
 *   node test/ink-document-scope.test.mjs
 *
 * The reader used to key every mark by `book:code:page`, so opening an artifact
 * under the same chapter painted the chapter's strokes on it. The store now
 * takes an optional document name; the chapter keeps the old keys exactly, so
 * existing annotations still load.
 */
import { readFileSync } from 'node:fs'

import { TRANSLATED_DOCUMENT, createAnnotationStore } from '../src/client/features/ink/state.js'
import { StaticInk } from '../src/client/features/ink/marks.js'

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

/** The smallest localStorage the store talks to. */
const memory = new Map()
globalThis.window = {
  localStorage: {
    getItem: key => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => { memory.set(key, String(value)) },
    removeItem: key => { memory.delete(key) },
    key: index => [...memory.keys()][index] ?? null,
    get length() { return memory.size },
  },
}

const chapter = createAnnotationStore('book', 'c18', 'reader')
const product = createAnnotationStore('book', 'c18', 'reader', 'Homework 11 解答.pdf')

ok('the chapter annotation key is unchanged',
  chapter.storageKey('annots', 5) === 'pdfdesk:annots:book:c18:5',
  chapter.storageKey('annots', 5))
ok('the chapter history key is unchanged',
  chapter.historyKeyOf(5) === 'pdfdesk:history:book:c18:5',
  chapter.historyKeyOf(5))
ok('the product key carries the document name',
  product.storageKey('annots', 5) === 'pdfdesk:annots:book:c18:5:doc:Homework 11 解答.pdf',
  product.storageKey('annots', 5))
ok('the product history key carries the document name',
  product.historyKeyOf(5) === 'pdfdesk:history:book:c18:5:doc:Homework 11 解答.pdf',
  product.historyKeyOf(5))

// The 100% reader and a split pane name the same produced PDF by its file, and
// the origin ('reader' / 'side') never enters the key: a note made in one view
// is the same note in the other, with no new key and no migration.
const paneProduct = createAnnotationStore('book', 'c18', 'side', 'Homework 11 解答.pdf')
ok('the reader and a split pane key the same product ink',
  paneProduct.storageKey('annots', 5) === product.storageKey('annots', 5)
  && paneProduct.storageKey('masks', 5) === product.storageKey('masks', 5)
  && paneProduct.historyKeyOf(5) === product.historyKeyOf(5)
  && paneProduct.storageKey('annots', 5) === 'pdfdesk:annots:book:c18:5:doc:Homework 11 解答.pdf',
  paneProduct.storageKey('annots', 5))
const side = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
ok('the split pane feeds its own document name to the store',
  /const inkDocument = paneMode\s*\n\s*\? \(paneVariant === 'translated' \? TRANSLATED_DOCUMENT : paneName\)/u.test(side)
  && /createAnnotationStore\(bookId, code, 'side', inkDocument, inkLegacy\)/u.test(side), true)
const sideOverlayAt = side.indexOf('const sideNeighbourOverlay = page => {')
const sideOverlay = sideOverlayAt < 0 ? '' : side.slice(sideOverlayAt, sideOverlayAt + 800)
ok('the pane neighbour layer is document-keyed',
  sideOverlay.includes('document: inkDocument') && side.includes('overlayFor: sideNeighbourOverlay'), sideOverlay)

memory.set(chapter.storageKey('annots', 5), JSON.stringify([{ id: 'chapter' }]))
ok('a product starts with no chapter ink', product.readList('annots', 5).length === 0)

const revision = product.save(5, 'annots', [{ id: 'product' }], { annots: [], masks: [] })
ok('saving product ink does not join the chapter revision', revision === 0)
ok('the product ink is saved', product.readList('annots', 5)[0]?.id === 'product')
ok('the chapter ink is untouched', chapter.readList('annots', 5)[0]?.id === 'chapter')

const reader = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
ok('the reader passes the document name to the store',
  reader.includes("createAnnotationStore(reader.bookId, reader.code, 'reader', documentKey, legacyInk)"))
ok('a produced PDF stays out of the chapter mirror',
  reader.includes("if (documentKey !== '') return undefined"))
ok('the translated variant is a document of its own',
  reader.includes('TRANSLATED_DOCUMENT') && reader.includes("reader.variant === 'translated' ? TRANSLATED_DOCUMENT : ''"))
const readerOverlayAt = reader.indexOf('const neighbourOverlay = page => {')
const readerOverlay = readerOverlayAt < 0 ? '' : reader.slice(readerOverlayAt, readerOverlayAt + 800)
ok('the reader neighbour layer is document-keyed',
  readerOverlay.includes('document: documentKey') && reader.includes('overlayFor: neighbourOverlay'), readerOverlay)

/* --------------------------------------------------- translated document -- */
const legacyKeys = (kind, page) => (kind === 'annots'
  ? [`pdfdesk:annots:book:c18:${page}:right`, `pdfdesk:annots:book:c18:${page}`]
  : [`pdfdesk:masks:book:c18:${page}`])
const translated = createAnnotationStore('book', 'c18', 'reader', TRANSLATED_DOCUMENT, legacyKeys)
ok('the translated key is its own document key',
  translated.storageKey('annots', 5) === 'pdfdesk:annots:book:c18:5:doc:translated',
  translated.storageKey('annots', 5))
ok('the translated history key follows the document',
  translated.historyKeyOf(5) === 'pdfdesk:history:book:c18:5:doc:translated',
  translated.historyKeyOf(5))
ok('old chapter-keyed translated marks are read as a fallback',
  translated.readList('annots', 5)[0]?.id === 'chapter',
  translated.readList('annots', 5))
memory.set('pdfdesk:annots:book:c18:5:right', JSON.stringify([{ id: 'bilingual' }]))
ok('the old bilingual column wins over the chapter fallback',
  translated.readList('annots', 5)[0]?.id === 'bilingual',
  translated.readList('annots', 5))
const translatedRev = translated.save(5, 'annots', [{ id: 'translated' }], { annots: [], masks: [] })
ok('translated ink does not join the chapter revision', translatedRev === 0, translatedRev)
ok('translated ink is written under its own key',
  translated.readList('annots', 5)[0]?.id === 'translated',
  translated.readList('annots', 5))
memory.set(translated.storageKey('annots', 5), '[]')
ok('an erased translated page does not resurrect old marks',
  translated.readList('annots', 5).length === 0,
  translated.readList('annots', 5))
memory.set(chapter.storageKey('masks', 5), JSON.stringify([{ id: 'chapter-mask' }]))
ok('boxes fall back to the chapter key too',
  translated.readList('masks', 5)[0]?.id === 'chapter-mask',
  translated.readList('masks', 5))

/* --------------------------------------- neighbour pages (StaticInk) ---- */
// Continuous mode paints every other page from `StaticInk`. That read must
// follow the same document key: a product's neighbour page must not show the
// chapter's strokes (the exact overlap boss called out), and the chapter must
// keep its old key exactly. Rendering it pins the pair as behaviour.
let renderToStaticMarkup = null
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the StaticInk render check is skipped')
}
if (renderToStaticMarkup !== null) {
  const { createElement } = await import('react')
  memory.set(chapter.storageKey('annots', 6), JSON.stringify([{ kind: 'text', text: 'CHAPTER-NEIGHBOUR', x: 0.1, y: 0.1 }]))
  memory.set(product.storageKey('annots', 6), JSON.stringify([{ kind: 'text', text: 'PRODUCT-NEIGHBOUR', x: 0.1, y: 0.1 }]))
  const renderNeighbour = props => renderToStaticMarkup(createElement(StaticInk, {
    bookId: 'book', code: 'c18', page: 6, rev: 0, ...props,
  }))
  const chapterHtml = renderNeighbour({ document: '' })
  const productHtml = renderNeighbour({ document: 'Homework 11 解答.pdf' })
  ok('a chapter neighbour page keeps the old key',
    chapterHtml.includes('CHAPTER-NEIGHBOUR') && !chapterHtml.includes('PRODUCT-NEIGHBOUR'), chapterHtml)
  ok('a product neighbour page reads its own doc key',
    productHtml.includes('PRODUCT-NEIGHBOUR') && !productHtml.includes('CHAPTER-NEIGHBOUR'), productHtml)
  ok('an omitted document keeps the chapter key',
    renderNeighbour({}).includes('CHAPTER-NEIGHBOUR'), true)
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`INK DOCUMENT SCOPE FAILED (${failures})`)
  process.exit(1)
}
console.log('ink document scope ok')
