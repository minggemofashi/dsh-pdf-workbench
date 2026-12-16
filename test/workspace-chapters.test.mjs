/**
 * Multi-chapter panes (P3 W1, 2026-12-10):
 *
 *   node test/workspace-chapters.test.mjs
 *
 * The layout contract behind opening another chapter's PDF into a split pane:
 * a `reader` tab may name its owner chapter (`tabChapterOf`), the single-column
 * strip hides it and the exit hand-over refuses it (`layoutTabTarget`), the
 * stored record round-trips the foreign fields, the reducer keeps one copy per
 * owner chapter, and `openChapterOptions` lists only the chapters the panes
 * actually have open. Pure rules plus a storage round-trip, in plain Node with
 * a fake `localStorage`; the last block is static wiring for the seams.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/workspace-chapters
 */
import { readFileSync } from 'node:fs'

import { WORKSPACE_LAYOUT_KEY } from '../src/client/shared/storage-keys.js'
import {
  emptyChapter,
  chapterOwnerOf,
  layoutTabId,
  layoutTabTarget,
  openChapterOptions,
  readLayout,
  reduceWorkspace,
  tabChapterOf,
  validTab,
  writeWorkspaceStorage,
} from '../src/client/features/workspace/layout.js'
import { tabLabel } from '../src/client/features/workspace/tabs.js'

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

/** A fake `window.localStorage` backed by a Map. */
function fakeStorage(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    store,
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  }
}

globalThis.window = { localStorage: fakeStorage() }

const base = { bookId: 'b', code: 'c04', title: '第4章', bookTitle: '代数学基础' }
const foreignA = { kind: 'reader', bookId: 'b', code: 'c05', title: '第5章' }
const foreignB = { kind: 'reader', bookId: 'b', code: 'c06' }

/* ------------------------------------------------------------- ownership -- */
ok('a foreign reader names its chapter', JSON.stringify(tabChapterOf(foreignA)) === JSON.stringify({ bookId: 'b', code: 'c05' }), tabChapterOf(foreignA))
ok('a tab with no owner has no chapter', tabChapterOf({ kind: 'reader' }) === null, tabChapterOf({ kind: 'reader' }))
ok('a non-reader tab has no owner chapter', tabChapterOf({ kind: 'note', name: 'a.pdf', bookId: 'b', code: 'c05' }) === null, tabChapterOf({ kind: 'note', bookId: 'b', code: 'c05' }))
ok('a reader with only a book id has no owner', tabChapterOf({ kind: 'reader', bookId: 'b' }) === null, tabChapterOf({ kind: 'reader', bookId: 'b' }))
ok('a reader with only a code has no owner', tabChapterOf({ kind: 'reader', code: 'c05' }) === null, tabChapterOf({ kind: 'reader', code: 'c05' }))
ok('an empty half does not make an owner', tabChapterOf({ kind: 'reader', bookId: '', code: 'c05' }) === null, tabChapterOf({ kind: 'reader', bookId: '', code: 'c05' }))
ok('a non-object has no owner', tabChapterOf(null) === null && tabChapterOf('reader') === null, tabChapterOf('reader'))
const foreignBlank = { kind: 'blank', bookId: 'b', code: 'c05', title: '第5章' }
ok('an owned blank names its chapter too', JSON.stringify(chapterOwnerOf(foreignBlank)) === JSON.stringify({ bookId: 'b', code: 'c05' }), chapterOwnerOf(foreignBlank))
ok('a bare blank has no owner chapter; it belongs to the record chapter', chapterOwnerOf({ kind: 'blank' }) === null, chapterOwnerOf({ kind: 'blank' }))
ok('tabChapterOf stays reader-only for the older document callers', tabChapterOf(foreignBlank) === null, tabChapterOf(foreignBlank))

/* ---------------------------------------------------------- tab cleaning -- */
ok('a foreign reader keeps bookId, code and title', JSON.stringify(validTab(foreignA)) === JSON.stringify(foreignA), validTab(foreignA))
ok('a foreign reader drops an empty title', JSON.stringify(validTab({ kind: 'reader', bookId: 'b', code: 'c05', title: '' })) === JSON.stringify({ kind: 'reader', bookId: 'b', code: 'c05' }), validTab({ kind: 'reader', bookId: 'b', code: 'c05', title: '' }))
ok('a foreign reader drops a non-string title', JSON.stringify(validTab({ kind: 'reader', bookId: 'b', code: 'c05', title: 7 })) === JSON.stringify({ kind: 'reader', bookId: 'b', code: 'c05' }), validTab({ kind: 'reader', bookId: 'b', code: 'c05', title: 7 }))
ok('a reader with only a book id falls back to this chapter', JSON.stringify(validTab({ kind: 'reader', bookId: 'b' })) === JSON.stringify({ kind: 'reader' }), validTab({ kind: 'reader', bookId: 'b' }))
ok('a reader missing its code falls back to this chapter', JSON.stringify(validTab({ kind: 'reader', code: 'c05' })) === JSON.stringify({ kind: 'reader' }), validTab({ kind: 'reader', code: 'c05' }))
ok('a foreign reader drops the stray name', JSON.stringify(validTab({ ...foreignA, name: 'x.pdf' })) === JSON.stringify(foreignA), validTab({ ...foreignA, name: 'x.pdf' }))
ok('a plain reader is still exactly one kind', JSON.stringify(validTab({ kind: 'reader', name: 'x' })) === JSON.stringify({ kind: 'reader' }), validTab({ kind: 'reader', name: 'x' }))
ok('a blank keeps its owner chapter and title', JSON.stringify(validTab(foreignBlank)) === JSON.stringify(foreignBlank), validTab(foreignBlank))
ok('a plain blank stays exactly one kind', JSON.stringify(validTab({ kind: 'blank', name: 'x' })) === JSON.stringify({ kind: 'blank' }), validTab({ kind: 'blank', name: 'x' }))

const baseId = layoutTabId({ kind: 'reader' })
const idA = layoutTabId(foreignA)
const idB = layoutTabId({ kind: 'reader', bookId: 'b', code: 'c06' })
ok('this chapter keeps the reader| id', baseId === 'reader|', baseId)
ok('a foreign reader is reader|bookId|code', idA === 'reader|b|c05', idA)
ok('two foreign chapters have different ids', idA !== idB, [idA, idB])
ok('the base reader id differs from every foreign id', baseId !== idA && baseId !== idB, [baseId, idA, idB])
ok('the title is not part of a tab identity', layoutTabId({ ...foreignA, title: '另一个名字' }) === idA, layoutTabId({ ...foreignA, title: '另一个名字' }))
ok('owned blanks get one id per chapter, bare blanks keep blank|',
  layoutTabId(foreignBlank) === 'blank|b|c05' && layoutTabId({ kind: 'blank' }) === 'blank|'
  && layoutTabId({ ...foreignBlank, title: '另一个名字' }) === 'blank|b|c05',
  [layoutTabId(foreignBlank), layoutTabId({ kind: 'blank' })])

/* ---------------------------------------------------------- reader target -- */
ok('a foreign reader has no target in this chapter', layoutTabTarget(foreignA, base) === null, layoutTabTarget(foreignA, base))
ok('the base reader target is unchanged', JSON.stringify(layoutTabTarget({ kind: 'reader' }, base)) === JSON.stringify({ ...base, fileName: '', name: '' }), layoutTabTarget({ kind: 'reader' }, base))
ok('the translated target is unchanged', JSON.stringify(layoutTabTarget({ kind: 'translated' }, base)) === JSON.stringify({ ...base, fileName: '', name: '', variant: 'translated' }), layoutTabTarget({ kind: 'translated' }, base))
ok('the note target is unchanged', JSON.stringify(layoutTabTarget({ kind: 'note', name: 'a.pdf' }, base)) === JSON.stringify({ ...base, fileName: '', name: 'a.pdf' }), layoutTabTarget({ kind: 'note', name: 'a.pdf' }, base))
ok('a blank tab still has no target', layoutTabTarget({ kind: 'blank' }, base) === null, layoutTabTarget({ kind: 'blank' }, base))

/* --------------------------------------------------------- stored record -- */
const stored = {
  version: 1,
  defaultRatio: 0.5,
  chapters: {
    'b|c04': {
      layout: 'split',
      ratio: 0.5,
      focus: 1,
      panes: [
        { tabs: [{ kind: 'reader' }, foreignA], active: 1 },
        { tabs: [], active: 0 },
      ],
    },
  },
}
const read = readLayout(stored)
const readTabs = read.chapters['b|c04'].panes[0].tabs
ok('readLayout keeps the foreign tab', JSON.stringify(readTabs) === JSON.stringify([{ kind: 'reader' }, foreignA]), readTabs)
ok('readLayout does not add owner fields to the base reader', !('bookId' in readTabs[0]) && !('code' in readTabs[0]), readTabs[0])

writeWorkspaceStorage(read)
const written = JSON.parse(globalThis.window.localStorage.getItem(WORKSPACE_LAYOUT_KEY))
ok('the foreign tab survives the write-back', JSON.stringify(written.chapters['b|c04'].panes[0].tabs) === JSON.stringify([{ kind: 'reader' }, foreignA]), written.chapters['b|c04'].panes[0].tabs)

const deduped = readLayout({
  version: 1,
  chapters: {
    'b|c04': {
      panes: [
        { tabs: [foreignA, { kind: 'reader', bookId: 'b', code: 'c05', title: '重复' }] },
        { tabs: [] },
      ],
    },
  },
})
ok('one foreign chapter is stored once per pane', deduped.chapters['b|c04'].panes[0].tabs.length === 1, deduped.chapters['b|c04'].panes[0].tabs)

/* --------------------------------------------------------------- openTab -- */
const KEY = 'b|c04'
const empty = readLayout({ version: 1, chapters: {} })
const openedA = reduceWorkspace(empty, { type: 'openTab', chapter: KEY, pane: 1, tab: foreignA })
const withOwnBlank = reduceWorkspace(empty, { type: 'openTab', chapter: KEY, pane: 0, tab: { kind: 'blank' } })
const withTwoBlanks = reduceWorkspace(withOwnBlank, { type: 'openTab', chapter: KEY, pane: 1, tab: foreignBlank })
ok('a chapter-19 worksheet is a second tab beside chapter 18\'s blank',
  withTwoBlanks.chapters[KEY].panes[0].tabs.some(tab => layoutTabId(tab) === 'blank|')
  && withTwoBlanks.chapters[KEY].panes[1].tabs.some(tab => layoutTabId(tab) === 'blank|b|c05'),
  withTwoBlanks.chapters[KEY].panes)
ok('openTab puts the foreign chapter in the clicked pane', openedA.chapters[KEY].panes[1].tabs.length === 1 && JSON.stringify(openedA.chapters[KEY].panes[1].tabs[0]) === JSON.stringify(foreignA), openedA.chapters[KEY].panes)
ok('openTab focuses the pane that received it', openedA.chapters[KEY].focus === 1, openedA.chapters[KEY].focus)

const reopenedA = reduceWorkspace(openedA, { type: 'openTab', chapter: KEY, pane: 0, tab: foreignA })
ok('opening the same foreign chapter again adds no copy', reopenedA.chapters[KEY].panes[0].tabs.length === 1 && reopenedA.chapters[KEY].panes[1].tabs.length === 1, reopenedA.chapters[KEY].panes)
ok('opening the same foreign chapter again only focuses it', reopenedA.chapters[KEY].focus === 1 && reopenedA.chapters[KEY].panes[1].active === 0, reopenedA.chapters[KEY])

const bothForeign = reduceWorkspace(reopenedA, { type: 'openTab', chapter: KEY, pane: 0, tab: foreignB })
const allTabs = bothForeign.chapters[KEY].panes.flatMap(pane => pane.tabs)
ok('two different foreign chapters can coexist', allTabs.filter(tab => tab.code === 'c05').length === 1 && allTabs.filter(tab => tab.code === 'c06').length === 1, allTabs)
ok('the chapter PDF stays in the left pane', bothForeign.chapters[KEY].panes[0].tabs.some(tab => tab.kind === 'reader' && tabChapterOf(tab) === null), bothForeign.chapters[KEY].panes[0].tabs)

/* -------------------------------------------------- open chapter options -- */
const chapter = {
  layout: 'split',
  panes: [
    { tabs: [{ kind: 'reader' }, foreignA], active: 1 },
    { tabs: [{ kind: 'reader', bookId: 'b', code: 'c06', title: '第6章' }, { kind: 'reader', bookId: 'b', code: 'c05' }], active: 0 },
  ],
}
const options = openChapterOptions(chapter, base)
ok('every open chapter is offered once, in pane then tab order',
  JSON.stringify(options) === JSON.stringify([
    { bookId: 'b', code: 'c04', title: '第4章' },
    { bookId: 'b', code: 'c05', title: '第5章' },
    { bookId: 'b', code: 'c06', title: '第6章' },
  ]), options)
ok('a foreign chapter open in both panes is deduplicated', options.filter(item => item.code === 'c05').length === 1, options)

const untitled = openChapterOptions({
  panes: [
    { tabs: [{ kind: 'reader', bookId: 'b', code: 'c07' }] },
    { tabs: [{ kind: 'reader', bookId: 'b', code: 'c04' }] },
  ],
}, base)
ok('a foreign chapter without a title falls back to its code', JSON.stringify(untitled[0]) === JSON.stringify({ bookId: 'b', code: 'c07', title: 'c07' }), untitled)
ok('a foreign tab owned by this chapter falls back to the chapter title', JSON.stringify(untitled[1]) === JSON.stringify({ bookId: 'b', code: 'c04', title: '第4章' }), untitled)

const onlyBase = openChapterOptions(emptyChapter(), base)
ok('only the chapters already open are offered', JSON.stringify(onlyBase) === JSON.stringify([{ bookId: 'b', code: 'c04', title: '第4章' }]), onlyBase)
ok('no unopened chapter is injected', onlyBase.length === 1 && onlyBase[0].code === 'c04', onlyBase)

const noBase = openChapterOptions({ panes: [{ tabs: [{ kind: 'reader' }] }] }, { bookId: '', code: '' })
ok('a chapter with no book id cannot offer its own PDF', noBase.length === 0, noBase)

const otherKinds = openChapterOptions({
  panes: [
    { tabs: [{ kind: 'note', name: 'a.pdf' }, { kind: 'translated' }, { kind: 'blank' }, { kind: 'chat', name: 'chat' }] },
    { tabs: [] },
  ],
}, base)
ok('produced, translated, blank and chat tabs are not chapters', otherKinds.length === 0, otherKinds)

ok('a missing chapter layout has nothing to offer', openChapterOptions(null, base).length === 0 && openChapterOptions(undefined, base).length === 0, openChapterOptions(null, base))
ok('a malformed pane is skipped', openChapterOptions({ panes: [null, { tabs: 'nope' }, { tabs: [foreignA] }] }, base).length === 1, openChapterOptions({ panes: [null, { tabs: 'nope' }, { tabs: [foreignA] }] }, base))

/* --------------------------------------------------------------- labels -- */
ok('a foreign tab shows its stored title', tabLabel(foreignA, '第4章') === '第5章', tabLabel(foreignA, '第4章'))
ok('a foreign tab without a title shows its code', tabLabel(foreignB, '第4章') === 'c06', tabLabel(foreignB, '第4章'))
ok('this chapter still shows the chapter title', tabLabel({ kind: 'reader' }, '第4章') === '第4章', tabLabel({ kind: 'reader' }, '第4章'))
ok('this chapter with no title still says pdf', tabLabel({ kind: 'reader' }, '') === 'pdfLabel', tabLabel({ kind: 'reader' }, ''))
ok('a note tab still drops its extension', tabLabel({ kind: 'note', name: 'a.pdf' }, '') === 'a', tabLabel({ kind: 'note', name: 'a.pdf' }, ''))
// S2b: the produced HTML is a named tab like a note, and its label drops the
// `.html` extension too.
ok('an html tab drops its extension', tabLabel({ kind: 'html', name: '4.1 笔记.html' }, '') === '4.1 笔记', tabLabel({ kind: 'html', name: '4.1 笔记.html' }, ''))
ok('an html label keeps a stem that only contains dots', tabLabel({ kind: 'html', name: '4.1.2.html' }, '') === '4.1.2', tabLabel({ kind: 'html', name: '4.1.2.html' }, ''))

/* --------------------------------------------------------------- wiring -- */
const paneText = readFileSync(new URL('../src/client/app/panes/reader.js', import.meta.url), 'utf8')
ok('the reader pane hands the split the book chapters',
  // S4 added two props (artifactRevision / onArtifactWritten) with their comments
  // ahead of `chapters`, so the window is 900 rather than 600; the assertion still
  // says the pane hands the *book's* own chapter list down, not a copy.
  /h\(SplitWorkspace, \{[\s\S]{0,900}\bchapters: book !== null && book !== undefined && Array\.isArray\(book\.chapters\) \? book\.chapters : \[\]/u.test(paneText),
  paneText.slice(paneText.indexOf('h(SplitWorkspace'), paneText.indexOf('h(SplitWorkspace') + 400))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`WORKSPACE CHAPTERS FAILED (${failures})`)
  process.exit(1)
}
console.log('workspace chapters ok')
