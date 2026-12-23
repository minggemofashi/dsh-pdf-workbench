/**
 * A produced PDF is not the chapter: its pages are its own, so the chapter's
 * question marks must not be painted (or created) on it.
 *
 *   node test/question-document-scope.test.mjs
 *
 * v1.8.0 scoped ink and masks by document name; question marks stayed
 * chapter-scoped and the reader loaded them for every document opened under the
 * same book+code. Opening e.g. `Homework 11 解答.pdf` at page 13 therefore drew
 * the chapter's `疑问 1` (chapter page 13) on that product page. The reader now
 * only arms/loads/draws questions for the chapter's own PDF.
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

ok('the chapter mask key is unchanged',
  chapter.storageKey('masks', 5) === 'pdfdesk:masks:book:c18:5',
  chapter.storageKey('masks', 5))
ok('the product mask key carries the document name',
  product.storageKey('masks', 5) === 'pdfdesk:masks:book:c18:5:doc:Homework 11 解答.pdf',
  product.storageKey('masks', 5))
memory.set(chapter.storageKey('masks', 5), JSON.stringify([{ id: 'chapter-box' }]))
ok('a product starts with no chapter overlay boxes', product.readList('masks', 5).length === 0)

const reader = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
/** The source from `marker` up to the next line that closes the block, bounded. */
const around = (marker, length = 320) => {
  const at = reader.indexOf(marker)
  return at < 0 ? '' : reader.slice(at, at + length)
}

ok('the reader knows which document is the chapter',
  reader.includes("const chapterDocument = reader.name === ''"))
// The translated variant shares the chapter's book+code but not its page ink:
// the boxes were drawn on the original page. Without the variant test the
// right-hand 译文 column painted the original's question boxes (2026-12-13).
ok('the translated variant is not the chapter document',
  /const chapterDocument = reader\.name === '' && reader\.variant !== 'translated'/u.test(reader),
  around('const chapterDocument', 160))
const load = around('if (!chapterDocument) {')
ok('questions are only loaded for the chapter document',
  load.includes('setQuestions([])') && load.includes('loadChapterQuestions'))
ok('the question layer is only mounted for the chapter document',
  reader.includes('const questionLayer = chapterDocument'))
const neighbour = around('const neighbourOverlay = page =>', 1200)
ok('neighbour pages keep read-only question boxes while they are still mounted',
  neighbour.includes('chapterDocument ? questions.filter')
  && neighbour.includes('readonly: true')
  && reader.includes('overlayFor: neighbourOverlay'), neighbour)
const side = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
const sideAt = side.indexOf('const sideNeighbourOverlay = page =>')
const sideNeighbour = sideAt < 0 ? '' : side.slice(sideAt, sideAt + 1200)
ok('the split pane neighbour layer also keeps read-only question boxes',
  sideNeighbour.includes('readonly: true') && side.includes('overlayFor: sideNeighbourOverlay'), sideNeighbour)
const questionsSource = readFileSync(new URL('../src/client/features/questions/questions.js', import.meta.url), 'utf8')
ok('QuestionMarks has a read-only mode that disables its gestures',
  questionsSource.includes('const readonly = props.readonly === true')
  && questionsSource.includes("'data-readonly': readonly ? 'true' : undefined")
  && questionsSource.includes('if (readonly) return'))
const themeSource = readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')
ok('read-only question boxes are painted but take no pointer events',
  themeSource.includes('.md-questions[data-readonly="true"] { pointer-events: none; }')
  && themeSource.includes('.md-questions[data-readonly="true"] * { pointer-events: none !important; }'))
const create = around('const createQuestion = rect =>', 220)
ok('creating a question is refused on a produced PDF',
  create.includes('if (!chapterDocument) return'))
ok('the sub-bar question tool is disabled on a produced PDF',
  /readerDrawTool\('question', 'questionTool',[\s\S]{0,180}!chapterDocument\)/.test(reader))
ok('the rail question tool is disabled on a produced PDF',
  /railTool\('question', 'questionTool',[\s\S]{0,180}!chapterDocument\)/.test(reader))
ok('the question shortcut is ignored on a produced PDF',
  reader.includes("if (tool === 'question' && !chapterDocument) return"))
ok('question undo/redo stays off the chapter stack on a produced PDF',
  reader.includes('const questionKindActive = chapterDocument'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`QUESTION DOCUMENT SCOPE FAILED (${failures})`)
  process.exit(1)
}
console.log('question document scope ok')
