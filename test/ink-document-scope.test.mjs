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

import { createAnnotationStore } from '../src/client/features/ink/state.js'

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
  reader.includes("createAnnotationStore(reader.bookId, reader.code, 'reader', documentKey)"))
ok('a produced PDF stays out of the chapter mirror',
  reader.includes("if (documentKey !== '') return undefined"))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`INK DOCUMENT SCOPE FAILED (${failures})`)
  process.exit(1)
}
console.log('ink document scope ok')
