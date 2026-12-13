/**
 * Product files (P2 2.2b/2.3): a product's provenance row names the conversation
 * that published it, the flat file list offers that conversation from each
 * file's "more" menu, and the panel is now one read-only file list with no
 * by-session grouping.
 *
 *   node test/artifact-source-session.test.mjs
 *
 * Two halves: the pure `sourceSessionState` rule (what the row may do when the
 * session index has not loaded yet, knows the session, or proves it is gone) and
 * the seams into the file list / menu / locale.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/artifact-source-session
 */
import { readFileSync } from 'node:fs'

import { productsOf, sourceSessionState } from '../src/client/features/artifacts/artifacts.js'

const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const artifactsText = source('features/artifacts/artifacts.js')
const localeText = source('shared/locale.js')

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

const loaded = ids => ({ loaded: true, knownIds: new Set(ids) })

/* ------------------------------------------------------------ the rule -- */
ok('a product with no provenance has no source row',
  sourceSessionState(undefined, loaded(['s1'])).sessionId === ''
  && sourceSessionState(null, loaded(['s1'])).available === false, true)
ok('a blank session id is not a row',
  sourceSessionState({ sessionId: '' }, loaded(['s1'])).available === false
  && sourceSessionState({ sessionId: 7 }, loaded(['s1'])).available === false, true)
ok('a known source session is openable',
  sourceSessionState({ sessionId: 's1' }, loaded(['s1'])).available === true, true)
ok('an unknown source session is reported, not opened',
  sourceSessionState({ sessionId: 'gone' }, loaded(['s1'])).available === false, true)
ok('an unloaded index does not hide the row',
  sourceSessionState({ sessionId: 's1' }, { loaded: false, knownIds: new Set() }).available === true, true)
ok('a missing index does not hide the row',
  sourceSessionState({ sessionId: 's1' }, undefined).available === true, true)

/* ----------------------------------------------------------- the seams -- */
ok('the product menu offers the source conversation',
  /id: 'source-session'/.test(artifactsText)
  && /props\.onOpenSession\(source\.sessionId\)/.test(artifactsText), true)
ok('a gone source says so instead of opening',
  /artifactSourceOpen/.test(artifactsText) && /artifactSourceGone/.test(artifactsText), true)
ok('the row is disabled when the session is gone',
  /disabled: !source\.available \|\| typeof props\.onOpenSession !== 'function'/.test(artifactsText), true)
ok('the popover honours a disabled row',
  /disabled: row\.disabled === true/.test(artifactsText)
  && /if \(row\.disabled === true\) return/.test(artifactsText), true)

// P2 2.3: the panel is a flat, read-only product list — one row per product
// (its md/pdf formats share the row), no session grouping and no
// artifact-conversation lists; the source conversation lives in the row menu.
ok('the panel renders one flat product list',
  /function ChapterFiles\(props\)/.test(artifactsText)
  && /function productsOf\(items\)/.test(artifactsText)
  && !/function ChapterArtifacts\(props\)/.test(artifactsText), true)
ok('the old grouping and conversation lists are gone',
  !/groupsBySource/.test(artifactsText)
  && !/SessionGroupMenu/.test(artifactsText)
  && !/md-product-group/.test(artifactsText)
  && !/artifactSessions/.test(artifactsText), true)
// B10 (2026-12-13) put the chapter's notebook at the head of this same list, so
// the map now walks the pinned rows instead of `products` directly. The claim
// is unchanged — one row per product, its primary on click — plus the pin first.
ok('a product row opens its primary file',
  /const listRows = withNoteRowFirst\(products, noteRow\)/u.test(artifactsText)
  && /listRows\.map\(row =>/u.test(artifactsText)
  && /props\.onOpen\(product\.primary\)/u.test(artifactsText)
  && /className: 'md-product-formats'/u.test(artifactsText), true)
// S2b: the primary is the screen product now. A product that has all three
// formats opens its `.html`; the `.md` and `.pdf` stay one row's other badges.
const formats = productsOf([
  { name: '4.1 笔记.md', kind: 'text' },
  { name: '4.1 笔记.pdf', kind: 'pdf' },
  { name: '4.1 笔记.html', kind: 'html' },
])
ok('a product with all three formats stays one row', formats.length === 1, formats.length)
ok('the product row opens the html screen product', formats[0].primary.kind === 'html', formats[0].primary)
ok('the product formats sort html, md, pdf', formats[0].files.map(file => file.kind).join(',') === 'html,text,pdf', formats[0].files.map(file => file.kind))
// The Host writes `<stem>.html` on the first request, so a Markdown product
// made before its HTML exists still opens the name the Host will render.
const mdOnly = productsOf([{ name: '4.2 笔记.md', kind: 'text' }])
ok('a markdown product opens the html the Host will generate',
  mdOnly[0].primary.kind === 'html' && mdOnly[0].primary.name === '4.2 笔记.html', mdOnly[0].primary)
const openCount = (localeText.match(/^\s{6}artifactSourceOpen:/gmu) ?? []).length
ok('both locale tables carry the open label', openCount === 2, openCount)
const productsCount = (localeText.match(/^\s{6}artifactProductsCount:/gmu) ?? []).length
ok('both locale tables carry the product/file count', productsCount === 2
  && !/artifactFilesCount/.test(localeText), productsCount)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ARTIFACT SOURCE SESSION FAILED (${failures})`)
  process.exit(1)
}
console.log('artifact source session ok')
