/**
 * Session classification: artifact-owned conversations live under their product.
 *
 *   node test/session-artifact.test.mjs
 *
 * The nesting rule from the product redesign: a conversation started from a
 * product is indexed by `(book, chapter, product)` and never in the chapter's
 * own mode groups; a chapter conversation never lists under a product. The
 * title carries the product (`[书 c18] 产物甲 · 答疑·精读（续 2）`), and a link
 * carries it too when the Host truncated a long title.
 */
import { buildSessionIndex } from '../src/client/features/sessions/index.js'
import { parseSessionTitle } from '../src/client/features/sessions/state.js'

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

const books = [{ id: '书', title: '书', chapters: [{ code: 'c18', title: '第十八章' }] }]
const now = Date.now()
const summaries = {
  's-extract': { title: '[书 c18] 提取', updatedAt: now - 3000, cwd: '' },
  's-product': { title: '[书 c18] 产物甲 · 提取', updatedAt: now - 2000, cwd: '' },
  's-product-qa': { title: '[书 c18] 产物甲 · 答疑·精读（续 2）', updatedAt: now - 1000, cwd: '' },
  's-truncated': { title: '[书 c18] 一个被截断得很厉害的产品名', updatedAt: now, cwd: '' },
}
const list = { phase: 'ready', ids: Object.keys(summaries), byId: summaries }
const links = {
  's-truncated': [{ bookId: '书', code: 'c18', mode: 'extract', artifact: '一个被截断得很厉害的产品名' }],
}

const index = buildSessionIndex(list, books, '', {}, new Set(), new Set(), links)

const chapter = index.byChapter.get('书|c18')
ok('a chapter session stays in the chapter groups', chapter !== undefined && chapter.extract.length === 1 && chapter.extract[0].id === 's-extract')
ok('the index knows every placed session id', index.knownIds.has('s-extract') && index.knownIds.has('s-product') && index.knownIds.has('s-truncated'))

const product = index.byArtifact.get('书|c18|产物甲')
ok('an artifact session is listed under its product', product !== undefined, [...index.byArtifact.keys()])
ok('a tiered Q&A artifact session is still its product’s', product !== undefined && product.qa.length === 1 && product.extract.length === 1,
  product === undefined ? null : Object.fromEntries(Object.entries(product).map(([mode, rows]) => [mode, rows.length])))
ok('artifact sessions are not repeated under the chapter', chapter !== undefined && chapter.qa.length === 0 && chapter.extract.length === 1)

const truncated = index.byArtifact.get('书|c18|一个被截断得很厉害的产品名')
ok('a truncated title still lands under its product via the link', truncated !== undefined && truncated.extract.length === 1)

const parsed = parseSessionTitle('[书 c18] 产物甲 · 答疑·精读（续 2）')
ok('the parser finds the product before a tiered mode', parsed !== null && parsed.artifact === '产物甲' && parsed.mode === 'qa', parsed)
ok('a chapter title parses with no product', parseSessionTitle('[书 c18] 提取').artifact === '')

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exit(1)
}
