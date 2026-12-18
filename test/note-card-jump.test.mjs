/**
 * Saved-note card actions (2026-12-17): the explicit 跳转原文 goes to a split
 * with the PDF on the left and the note on the right; the title itself never
 * sends open-address. The note's reading place is remembered by the parent
 * module so a rebuilt iframe (split jump, plugin exit and return) resumes it.
 *
 *   node test/note-card-jump.test.mjs
 * @module dsh-pdf-workbench/test/note-card-jump
 */
import { readFileSync } from 'node:fs'

import { LAYOUT_SINGLE, LAYOUT_SPLIT, notebookOpenActions, placeTabActions, reduceWorkspace } from '../src/client/features/workspace/layout.js'

let checks = 0
let failures = 0
function ok(name, value, detail) {
  checks += 1
  if (value === true) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.error(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail).slice(0, 1200)}`)
}
function source(path) {
  return readFileSync(new URL(`../src/client/${path}`, import.meta.url), 'utf8')
}

const readerPanel = source('app/panes/reader.js')
const notesView = source('features/notes/view.js')
const splitWorkspace = source('features/workspace/split.js')

// The pure layout sequence used by openNoteBesidePage: notebook → pane 1,
// reader → pane 0, final focus on the PDF pane.
{
  const key = 'book|code'
  const start = {
    defaultRatio: 0.5,
    chapters: {
      [key]: {
        layout: LAYOUT_SINGLE,
        ratio: 0.5,
        focus: 0,
        panes: [
          { tabs: [{ kind: 'reader' }, { kind: 'notebook' }], active: 1 },
          { tabs: [], active: 0 },
        ],
      },
    },
  }
  const apply = (layout, actions) => actions.reduce(
    (current, action) => reduceWorkspace(current, { ...action, chapter: key }), layout)
  let layout = apply(start, placeTabActions(start.chapters[key], key, { kind: 'notebook' }, 1))
  layout = apply(layout, placeTabActions(layout.chapters[key], key, { kind: 'reader' }, 0))
  const chapter = layout.chapters[key]
  const left = chapter.panes[0]
  const right = chapter.panes[1]
  ok('the note jump layout is a split', chapter.layout === LAYOUT_SPLIT, chapter)
  ok('left pane shows the reader and right pane shows the notebook',
    left.tabs[left.active]?.kind === 'reader' && right.tabs[right.active]?.kind === 'notebook', chapter)
  ok('the jump ends with the PDF pane focused', chapter.focus === 0, chapter.focus)
}

ok('only a note-originated, same-chapter address uses the note split; HTML keeps its old open-page move',
  /if \(kind === 'note'\) openNoteBesidePage\(page\)\s*\n\s*else openAtPage\(page\)/u.test(readerPanel))
ok('the note split places notebook right and reader left with the workspace helpers',
  readerPanel.includes("placeTabActions(live, key, { kind: 'notebook' }, 1)")
  && readerPanel.includes("placeTabActions(withNotebook, key, { kind: 'reader' }, 0)")
  && readerPanel.includes('openAtPage(page, 0)'))
ok('the split path still reports itself through openNoteBesidePage and keeps the fallback dependency',
  /const openNoteBesidePage = useCallback\(page => \{[\s\S]*?openAtPage\(page, 0\)[\s\S]*?\}, \[key, openAtPage\]\)/u.test(readerPanel))
ok('the parent note stage stores a validated place and sends it back on every rebuilt iframe',
  notesView.includes('const noteReaderPlaces = new Map()')
  && notesView.includes('function rememberNoteReaderPlace(bookId, code, state)')
  && notesView.includes("if (message.type === 'pdfdesk:note-place')")
  && notesView.includes("type: 'pdfdesk:note-place-restore'")
  && notesView.includes('readNoteReaderPlace(bookId, code)')
  && notesView.includes('view, current, mode, positions, scroll'))
ok('the place memory is session-memory only, not a new persisted storage key',
  !notesView.includes('window.localStorage') && !notesView.includes('window.sessionStorage')
  && !notesView.includes("localStorage.setItem") && !notesView.includes("sessionStorage.setItem"))
// User 2026-12-17 10:2x: the split `＋` → 笔记 must stay in the split. The old
// entry `openNotebook(index)` only lights the notebook tab in the clicked pane
// (notebookOpenActions): no `setLayout(single)` and no lost PDF.
{
  const key = 'book|code'
  const start = {
    defaultRatio: 0.5,
    chapters: {
      [key]: {
        layout: LAYOUT_SPLIT,
        ratio: 0.5,
        focus: 0,
        panes: [
          { tabs: [{ kind: 'reader' }], active: 0 },
          { tabs: [], active: 0 },
        ],
      },
    },
  }
  const actions = notebookOpenActions(start.chapters[key], key, 1)
  let layout = start
  for (const action of actions) layout = reduceWorkspace(layout, { ...action, chapter: key })
  const chapter = layout.chapters[key]
  ok('the split ＋ notes entry keeps the split and puts the notebook in the clicked pane',
    chapter.layout === LAYOUT_SPLIT && chapter.focus === 1
    && chapter.panes[1].tabs[chapter.panes[1].active]?.kind === 'notebook'
    && chapter.panes[0].tabs[chapter.panes[0].active]?.kind === 'reader'
    && actions.every(action => action.type !== 'setLayout'), { actions, chapter })
}
ok('the split ＋ menu notes entry uses the pane opener again, not a full-column jump',
  /onNotebook: \(\) => props\.onOpenNotebook\(props\.index\)/u.test(splitWorkspace)
  && /const openNotebook = useCallback\(index => \{[\s\S]{0,160}notebookOpenActions\(chapter, key, index\)/u.test(splitWorkspace)
  && !splitWorkspace.includes('onOpenNotebookPage')
  && !splitWorkspace.includes('openNotebookPage'))
ok('the pane notes row still opens beside its document in the other half',
  splitWorkspace.includes('onOpenNotebook: () => props.onOpenNotebook(props.index === 0 ? 1 : 0)'))

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`NOTE CARD JUMP FAILED (${failures})`)
  process.exitCode = 1
}
