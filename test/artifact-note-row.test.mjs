/**
 * The notebook as a product (B10, 2026-12-13).
 *
 *   node test/artifact-note-row.test.mjs
 *
 * Boss: 「笔记也应该进入产物区，而且置顶，因为笔记也是一种产物」. The produced-files
 * list therefore leads with one 笔记 row that says how many cards the chapter's
 * notebook holds and opens the existing notebook tab. This test pins the three
 * things that can silently rot:
 *
 *   1. the pure rules — the row exists only when the notebook has cards, and
 *      pinning it first never reorders the file rows;
 *   2. the seams — ChapterFiles reads the existing `GET notebook`, draws the row
 *      with the same markup as a product row, and the click goes to the page's
 *      `onOpenNotebook` through the two forwarding hops in diagnostics.js;
 *   3. the page's opener — it moves the layout with the reader's own
 *      `notebookOpenActions` (the notebook sits *beside* the document) and only
 *      opens the reader when it is not already on that chapter.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/artifact-note-row
 */
import { readFileSync } from 'node:fs'

import { noteRowOf, withNoteRowFirst } from '../src/client/features/artifacts/artifacts.js'

const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const artifactsText = source('features/artifacts/artifacts.js')
const diagnosticsText = source('features/env/diagnostics.js')
const pageText = source('app/use-workbench.js')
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

/* ------------------------------------------------------- the rule: show -- */
ok('an empty notebook has no row', noteRowOf({ cards: [], updatedAt: 0 }) === null, noteRowOf({ cards: [] }))
ok('a notebook that was never read has no row',
  noteRowOf(null) === null && noteRowOf(undefined) === null && noteRowOf({}) === null, true)
ok('a malformed card list is not a count',
  noteRowOf({ cards: 'three' }) === null && noteRowOf({ cards: null }) === null, true)
ok('a notebook with cards has a row',
  noteRowOf({ cards: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], updatedAt: 1700000000000 }).cards === 3,
  noteRowOf({ cards: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }))
ok('the row is marked so the list can tell it from a product',
  noteRowOf({ cards: [{ id: 'a' }] }).note === true, noteRowOf({ cards: [{ id: 'a' }] }))
ok('the row carries the last write',
  noteRowOf({ cards: [{}], updatedAt: 1700000000000 }).mtime === 1700000000000,
  noteRowOf({ cards: [{}], updatedAt: 1700000000000 }))
ok('a missing or broken timestamp reads as unknown, not as 1970',
  noteRowOf({ cards: [{}], updatedAt: undefined }).mtime === 0
  && noteRowOf({ cards: [{}], updatedAt: 'yesterday' }).mtime === 0
  && noteRowOf({ cards: [{}], updatedAt: -5 }).mtime === 0, true)

/* --------------------------------------------------- the rule: pin first -- */
const one = { stem: '4.1' }
const two = { stem: '4.2' }
const note = noteRowOf({ cards: [{}, {}], updatedAt: 1 })
const pinned = withNoteRowFirst([one, two], note)
ok('the note row is first', pinned[0] === note, pinned)
ok('pinning does not reorder or copy the products',
  pinned.length === 3 && pinned[1] === one && pinned[2] === two, pinned)
ok('without a note row the products keep their own order',
  withNoteRowFirst([one, two], null).join() === [one, two].join(), withNoteRowFirst([one, two], null))
ok('an empty product list still shows the note row',
  withNoteRowFirst([], note).length === 1 && withNoteRowFirst([], note)[0] === note, withNoteRowFirst([], note))
ok('an empty list without a note row stays empty',
  withNoteRowFirst([], null).length === 0 && withNoteRowFirst(undefined, null).length === 0, true)

/* --------------------------------------------------------- the row itself -- */
// The note row is drawn with the product row's own markup, so the list keeps
// one row shape: a badge, a name button and the 打开 button. Both controls are
// real buttons, which is what makes Tab/Enter work without a second path.
const noteItemBody = /const noteItem = row => \{([\s\S]*?)\n      \}/u.exec(artifactsText)
ok('the list draws a dedicated note row', noteItemBody !== null, artifactsText.includes('noteItem'))
const itemText = noteItemBody === null ? '' : noteItemBody[1]
ok('the note row reuses the product row classes',
  /className: 'md-product'/u.test(itemText)
  && /className: 'md-product-head'/u.test(itemText)
  && /className: 'md-product-formats'/u.test(itemText)
  && /className: 'md-file-kind md-product-badge'/u.test(itemText), itemText.slice(0, 200))
ok('the label and the badge are the notebook tab\'s own word',
  (itemText.match(/format\('noteGroup'\)/gu) ?? []).length === 2, itemText.slice(0, 600))
ok('the row says how many cards there are',
  /format\('noteCards', \{ n: row\.cards \}\)/u.test(itemText), itemText.slice(0, 600))
ok('the note row opens as a button, not as decoration',
  /className: 'md-product-name'/u.test(itemText)
  && /type: 'button'/u.test(itemText)
  && /onClick: openNotebook/u.test(itemText), itemText.slice(0, 600))
ok('the row has no second, off-list keyboard path',
  !/tabIndex/u.test(itemText) && !/role: 'button'/u.test(itemText), itemText.slice(0, 600))
ok('the badge is not a control of its own',
  /'aria-hidden': true/u.test(itemText), itemText.slice(0, 600))

/* -------------------------------------------------------- the list wiring -- */
ok('the note row leads the one product list',
  /const listRows = withNoteRowFirst\(products, noteRow\)/u.test(artifactsText)
  && /listRows\.map\(row => \{/u.test(artifactsText), true)
ok('the note row is drawn before the product rows',
  /if \(row\.note === true\) return noteItem\(row\)/u.test(artifactsText), true)
ok('there is still one list, not a third one',
  (artifactsText.match(/className: 'md-product-list'/gu) ?? []).length === 1,
  (artifactsText.match(/className: 'md-product-list'/gu) ?? []).length)
ok('the click goes to the page\'s notebook opener',
  /props\.onOpenNotebook\(props\.chapter\)/u.test(artifactsText), true)
ok('a chapter with cards but no file keeps its list',
  /items\.length === 0 && noteRow === null/u.test(artifactsText), true)

/* ------------------------------------------------------------- the read -- */
ok('the count comes from the existing notebook route',
  /request\('GET', `notebook\?book=\$\{encodeURIComponent\(bookId\)\}&code=\$\{encodeURIComponent\(code\)\}`\)/u.test(artifactsText), true)
ok('a failed read hides the row instead of breaking the list',
  /\.catch\(\(\) => \{\n\s*if \(alive\) setNotebook\(null\)/u.test(artifactsText), true)

/* ------------------------------------------------------- the two hops up -- */
const forwards = (diagnosticsText.match(/onOpenNotebook:\s*props\.onOpenNotebook/gu) ?? []).length
ok('the chapter row and the book sheet both forward the opener', forwards === 2, { forwards })
ok('the page hands the opener to the book sheet',
  /onOpenNotebook: openChapterNotebook/u.test(pageText), true)

/* ------------------------------------------------------- the page's verb -- */
const openerBody = /const openChapterNotebook = useCallback\(chapter => \{([\s\S]*?)\n      \}, \[book, openReader, reader\]\)/u.exec(pageText)
ok('the page owns one notebook opener', openerBody !== null, pageText.includes('openChapterNotebook'))
const opener = openerBody === null ? '' : openerBody[1]
ok('the chapter-page opener lights the notebook in the focused pane',
  /dispatchWorkspace\(\{ type: 'openTab', chapter: key, pane: live\.focus === 1 \? 1 : 0, tab: \{ kind: 'notebook' \} \}\)/u.test(opener), opener.slice(0, 500))
ok('the chapter-page opener enters the full column instead of splitting',
  /dispatchWorkspace\(\{ type: 'setLayout', chapter: key, layout: LAYOUT_SINGLE \}\)/u.test(opener)
  && !opener.includes('notebookOpenActions('), opener.slice(0, 700))
ok('a reader already on the chapter is left alone',
  /if \(showing\) return/u.test(opener), opener.slice(0, 800))
ok('otherwise the chapter is opened first, like a product row',
  /openReader\(\{/u.test(opener) && /name: ''/u.test(opener), opener.slice(0, 800))

/* ------------------------------------------------------------- the copy -- */
const notesKeys = (localeText.match(/^\s{6}noteCards:/gmu) ?? []).length
ok('the row reuses the notebook copy — no new locale key', notesKeys === 2, notesKeys)
ok('the card count reads as 「N 张卡片」',
  /^\s{6}noteCards: '已生成 \{n\} 张卡片',$/mu.test(localeText), true)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ARTIFACT NOTE ROW FAILED (${failures})`)
  process.exit(1)
}
console.log('artifact note row ok')
