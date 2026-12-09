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

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`INK DOCUMENT SCOPE FAILED (${failures})`)
  process.exit(1)
}
console.log('ink document scope ok')
