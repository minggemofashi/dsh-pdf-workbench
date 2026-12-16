/**
 * Multi-chapter panes, the split half (P3 W2, 2026-12-10):
 *
 *   node test/workspace-pane-chapters.test.mjs
 *
 * What the split workspace does once a pane holds another chapter's PDF: the
 * pane starts at that chapter's stored page, leaving the split never hands the
 * foreign tab to the reader or writes its page into this chapter, the bilingual
 * presets keep pairing this chapter's original with its translation, `开始聊天`
 * names the chapter the pane is actually reading, the `＋` menu lists the book's
 * other chapters folded, and the owner's bookId/code reach the viewer. Pure
 * helpers plus static seam checks, in plain Node; the menu block renders with
 * `react-dom/server` when that package is installed.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/workspace-pane-chapters
 */
import { readFileSync } from 'node:fs'

import {
  PaneAddMenu,
  bilingualActions,
  bilingualPaneActions,
  chatChapterOf,
  exitTargetOf,
  paneStartPage,
} from '../src/client/features/workspace/split.js'
import { placeTabActions, reduceWorkspace } from '../src/client/features/workspace/layout.js'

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

const source = name => readFileSync(new URL(`../src/client/${name}`, import.meta.url), 'utf8')
const splitText = source('features/workspace/split.js')

const base = { bookId: 'b', code: 'c04', title: '第4章' }
const readerTab = { kind: 'reader' }
const foreign = { kind: 'reader', bookId: 'b', code: 'c05', title: '第5章' }
const foreignB = { kind: 'reader', bookId: 'b', code: 'c06' }
const noteTab = { kind: 'note', name: 'a.pdf' }
const htmlTab = { kind: 'html', name: 'a 笔记.html' }
const chatTab = { kind: 'chat', name: 'chat' }
const blankTab = { kind: 'blank' }
const translatedTab = { kind: 'translated' }

/* --------------------------------------------------------- pane start page -- */
globalThis.window.localStorage.setItem('pdfdesk:page:b:c04', '12')
globalThis.window.localStorage.setItem('pdfdesk:page:b:c05', '42')
const at = (bookId, code, paneIndex = 0, extra = {}) => ({ bookId, code, paneIndex, reader: null, ...extra })
ok('the left pane starts a foreign chapter at its own stored page',
  paneStartPage(foreign, at('b', 'c04')) === 42, paneStartPage(foreign, at('b', 'c04')))
ok('a foreign chapter never reads this chapter\'s stored page',
  paneStartPage(foreign, at('b', 'c04')) !== 12
  && globalThis.window.localStorage.getItem('pdfdesk:page:b:c05') === '42', true)
ok('the right pane still starts at page one for a foreign chapter',
  paneStartPage(foreign, at('b', 'c04', 1)) === 1, paneStartPage(foreign, at('b', 'c04', 1)))
ok('a foreign chapter with no stored page starts at one',
  paneStartPage(foreignB, at('b', 'c04')) === 1, paneStartPage(foreignB, at('b', 'c04')))
ok('this chapter\'s own reader still reads its stored page',
  paneStartPage(readerTab, at('b', 'c04')) === 12, paneStartPage(readerTab, at('b', 'c04')))
ok('a remembered page still wins over the foreign chapter\'s stored page',
  paneStartPage(foreign, at('b', 'c04', 0, { remembered: 7 })) === 7,
  paneStartPage(foreign, at('b', 'c04', 0, { remembered: 7 })))
ok('a translated tab is still this chapter, not a foreign owner',
  paneStartPage(translatedTab, at('b', 'c04')) === 12, paneStartPage(translatedTab, at('b', 'c04')))

/* --------------------------------------------------------- exit hand-over -- */
const chap = (focus, left, right, leftActive = 0, rightActive = 0) => ({
  layout: 'split',
  ratio: 0.5,
  focus,
  panes: [
    { tabs: left, active: leftActive },
    { tabs: right, active: rightActive },
  ],
})
const pageOf = (index, tab) => (index === 0 && tab.kind === 'reader' ? 33 : 1)
ok('a focused foreign reader hands nothing back',
  exitTargetOf(chap(0, [foreign], []), { ...base, fileName: '' }, pageOf) === null,
  exitTargetOf(chap(0, [foreign], []), { ...base, fileName: '' }, pageOf))
ok('a foreign reader is skipped even when it is the only tab of the left pane',
  exitTargetOf(chap(0, [readerTab, foreign], [], 1), { ...base, fileName: '' }, pageOf) === null,
  exitTargetOf(chap(0, [readerTab, foreign], [], 1), { ...base, fileName: '' }, pageOf))
ok('an empty focused pane falls back to a displayable base tab',
  (() => {
    const target = exitTargetOf(chap(1, [readerTab], [foreign]), { ...base, fileName: '' }, pageOf)
    return target !== null && target.name === '' && target.page === 33
  })(), exitTargetOf(chap(1, [readerTab], [foreign]), { ...base, fileName: '' }, pageOf))
ok('the exit target of a foreign-only split is null, not a foreign document',
  exitTargetOf(chap(1, [foreign], [foreignB]), { ...base, fileName: '' }, pageOf) === null,
  exitTargetOf(chap(1, [foreign], [foreignB]), { ...base, fileName: '' }, pageOf))
// 2026-12-16: an html tab now lives in the 100% column too, so a focused html
// tab stops the exit hand-over (the single layout keeps showing that page).
ok('a focused html tab stops the exit hand-over',
  (() => {
    const target = exitTargetOf(chap(1, [readerTab], [htmlTab]), { ...base, fileName: '' }, pageOf)
    return target === null
  })(), exitTargetOf(chap(1, [readerTab], [htmlTab]), { ...base, fileName: '' }, pageOf))
ok('an html-only split hands nothing back',
  exitTargetOf(chap(0, [htmlTab], []), { ...base, fileName: '' }, pageOf) === null,
  exitTargetOf(chap(0, [htmlTab], []), { ...base, fileName: '' }, pageOf))

/* ------------------------------------------------------ bilingual preset -- */
const KEY = 'b|c04'
const withForeignLeft = chap(0, [foreign], [])
const preset = bilingualActions(withForeignLeft, KEY)
ok('the 100% preset still opens this chapter\'s original on the left',
  preset.some(action => action.type === 'openTab' && action.pane === 0 && action.tab.kind === 'reader'),
  preset)
ok('a foreign reader is not this chapter\'s original',
  !preset.some(action => action.type === 'activateTab' && action.pane === 0), preset)
ok('the 100% preset still opens the translation on the right',
  preset.some(action => action.type === 'openTab' && action.pane === 1 && action.tab.kind === 'translated'),
  preset)
ok('a foreign reader is left alone by the preset (no close of another chapter)',
  !preset.some(action => action.type === 'closeTab'), preset)
const withBaseLeft = chap(0, [readerTab, foreign], [])
const basePreset = bilingualActions(withBaseLeft, KEY)
ok('this chapter\'s reader beside a foreign one is still the one lit',
  basePreset.some(action => action.type === 'activateTab' && action.pane === 0 && action.index === 0), basePreset)
const translatedRight = chap(0, [foreign], [translatedTab])
ok('the translation is still lit, not duplicated, beside a foreign reader',
  bilingualActions(translatedRight, KEY).some(action => action.type === 'activateTab' && action.pane === 1),
  bilingualActions(translatedRight, KEY))
ok('an empty chapter key is still a no-op',
  bilingualActions(withForeignLeft, '').length === 0, bilingualActions(withForeignLeft, ''))

/* -------------------------------------------------- bilingual from a pane -- */
ok('another chapter\'s PDF has no bilingual pair in its own menu',
  bilingualPaneActions(chap(0, [foreign], []), KEY, 0).length === 0,
  bilingualPaneActions(chap(0, [foreign], []), KEY, 0))
ok('another chapter\'s PDF in the right pane has no pair either',
  bilingualPaneActions(chap(1, [], [foreign]), KEY, 1).length === 0,
  bilingualPaneActions(chap(1, [], [foreign]), KEY, 1))
ok('this chapter\'s reader still gets the pair from its menu',
  bilingualPaneActions(chap(0, [readerTab], []), KEY, 0).length > 0,
  bilingualPaneActions(chap(0, [readerTab], []), KEY, 0))
ok('this chapter\'s translated tab still gets the pair from its menu',
  bilingualPaneActions(chap(1, [], [translatedTab]), KEY, 1).length > 0,
  bilingualPaneActions(chap(1, [], [translatedTab]), KEY, 1))
ok('a note tab still gets no pair', bilingualPaneActions(chap(1, [], [noteTab]), KEY, 1).length === 0,
  bilingualPaneActions(chap(1, [], [noteTab]), KEY, 1))
ok('an html tab gets no bilingual pair either', bilingualPaneActions(chap(1, [], [htmlTab]), KEY, 1).length === 0,
  bilingualPaneActions(chap(1, [], [htmlTab]), KEY, 1))
ok('an html pane still starts at page one', paneStartPage(htmlTab, at('b', 'c04', 0)) === 1,
  paneStartPage(htmlTab, at('b', 'c04', 0)))

/* ---------------------------------------------------------- chat chapter -- */
ok('a foreign reader starts the chat on its own chapter',
  JSON.stringify(chatChapterOf(chap(0, [foreign], []), 0, base)) === JSON.stringify({ bookId: 'b', code: 'c05', title: '第5章' }),
  chatChapterOf(chap(0, [foreign], []), 0, base))
ok('an owned blank (chapter 19 worksheet) starts the chat on its own chapter',
  JSON.stringify(chatChapterOf(chap(0, [{ kind: 'blank', bookId: 'b', code: 'c05', title: '第5章' }], []), 0, base))
    === JSON.stringify({ bookId: 'b', code: 'c05', title: '第5章' }),
  chatChapterOf(chap(0, [{ kind: 'blank', bookId: 'b', code: 'c05', title: '第5章' }], []), 0, base))
ok('a foreign reader without a title starts the chat on its code',
  JSON.stringify(chatChapterOf(chap(1, [], [foreignB]), 1, base)) === JSON.stringify({ bookId: 'b', code: 'c06', title: 'c06' }),
  chatChapterOf(chap(1, [], [foreignB]), 1, base))
ok('a non-string title falls back to the code',
  JSON.stringify(chatChapterOf(chap(0, [{ kind: 'reader', bookId: 'b', code: 'c07', title: 7 }], []), 0, base))
    === JSON.stringify({ bookId: 'b', code: 'c07', title: 'c07' }),
  chatChapterOf(chap(0, [{ kind: 'reader', bookId: 'b', code: 'c07', title: 7 }], []), 0, base))
for (const [name, tab] of [['this chapter\'s reader', readerTab], ['a produced PDF', noteTab],
  ['the chat itself', chatTab], ['the blank sheet', blankTab], ['the translation', translatedTab]]) {
  ok(`${name} starts the chat on the chapter around the workspace`,
    JSON.stringify(chatChapterOf(chap(0, [tab], []), 0, base)) === JSON.stringify(base),
    chatChapterOf(chap(0, [tab], []), 0, base))
}
ok('an empty pane starts the chat on the chapter around the workspace',
  JSON.stringify(chatChapterOf(chap(0, [], []), 0, base)) === JSON.stringify(base),
  chatChapterOf(chap(0, [], []), 0, base))
ok('the base is copied, not returned by reference',
  chatChapterOf(chap(0, [], []), 0, base) !== base, chatChapterOf(chap(0, [], []), 0, base))
ok('a missing chapter layout still answers with the base chapter',
  JSON.stringify(chatChapterOf(null, 0, base)) === JSON.stringify(base), chatChapterOf(null, 0, base))
ok('a missing pane index still answers with the base chapter',
  JSON.stringify(chatChapterOf(chap(0, [foreign], []), 1, base)) === JSON.stringify(base),
  chatChapterOf(chap(0, [foreign], []), 1, base))

/* ---------------------------------------------------------- the add menu -- */
// The layout contract decides which tabs exist; these are the split's own
// rules for the menu and the viewer.
ok('the add menu folds the other-chapters group by default',
  /const \[chaptersOpen, setChaptersOpen\] = useState\(false\)/u.test(splitText)
  && /setChaptersOpen\(open => !open\)/u.test(splitText), splitText.slice(0, 400))
ok('the other-chapters toggle reports its folded state',
  /'aria-expanded': chaptersOpen \? 'true' : 'false'/u.test(splitText), true)
ok('picking another chapter calls the workspace with that chapter',
  /onClick: \(\) => props\.onChapter\(item\)/u.test(splitText), true)
ok('the other-chapters group is not drawn when the book has none',
  /chapters\.length === 0\s*\n?\s*\? null/u.test(splitText)
  && /chapters\.length === 0 \|\| !chaptersOpen/u.test(splitText), true)
ok('the menu opens another chapter as this chapter\'s reader tab with its owner',
  /openInPane\(index, \{ kind: 'reader', bookId: props\.bookId, code, title \}\)/u.test(splitText),
  splitText.slice(splitText.indexOf('const openChapter'), splitText.indexOf('const openChapter') + 400))
ok('the other chapters reach the pane menu from the workspace',
  /chapters: otherChapters,/u.test(splitText) && /onOpenChapter: openChapter,/u.test(splitText)
  && (splitText.match(/onOpenChapter: openChapter,/gu) ?? []).length === 2,
  (splitText.match(/onOpenChapter: openChapter,/gu) ?? []).length)
ok('the 本书 PDF list keeps every chapter with a PDF, including this one',
  /code === '' \|\| item\.whole === true/u.test(splitText)
  && !/code === '' \|\| code === props\.code \|\| item\.whole/u.test(splitText)
  && /if \(file === '' && pdfPath === ''\) continue/u.test(splitText)
  && /seen\.has\(code\)/u.test(splitText), true)
ok('the other-chapters row falls back to the code',
  /title: typeof item\.title === 'string' && item\.title !== '' \? item\.title : code/u.test(splitText), true)
ok('the chat request names the pane\'s chapter and carries a nonce',
  /const target = chatChapterOf\(chapter, index, \{ bookId: props\.bookId, code: props\.code, title: props\.title \}\)/u.test(splitText)
  && /setChatRequest\(\{ nonce: chatNonce\.current, \.\.\.target \}\)/u.test(splitText), true)
// Boss 2026-12-11 10:2x: the `＋` menu's chat row opens the chat in the pane
// whose menu was used, not in the other half.
const startChatStart = splitText.indexOf('const startChat = useCallback(')
// The dep list is not the slice marker: it changes when the verb learns a new
// callback, and a pinned copy turns the wiring checks below into empty strings.
const startChatEnd = splitText.indexOf('\n      }, [', startChatStart)
const startChatText = startChatStart < 0 || startChatEnd < 0
  ? ''
  : splitText.slice(startChatStart, startChatEnd)
ok('the chat row places the chat in the pane whose menu was used',
  /placeTabActions\(chapter, key, \{ kind: 'chat', name: 'chat' \}, index\)/u.test(startChatText),
  startChatText)
ok('the start-chat placement no longer flips to the other half',
  !/index === 0 \? 1 : 0/u.test(startChatText), startChatText)
const placeChat = (chapter, pane) => {
  let layout = { version: 1, defaultRatio: 0.5, chapters: { [KEY]: chapter } }
  for (const action of placeTabActions(chapter, KEY, chatTab, pane)) layout = reduceWorkspace(layout, action)
  return layout.chapters[KEY]
}
const leftChat = placeChat(chap(0, [readerTab], [noteTab]), 0)
ok('the chat opens beside the PDF here and leaves the other pane alone',
  leftChat.panes[0].tabs.map(tab => tab.kind).join('|') === 'reader|chat'
  && leftChat.panes[0].active === 1
  && leftChat.panes[1].tabs.length === 1 && leftChat.panes[1].tabs[0].kind === 'note'
  && leftChat.focus === 0, leftChat.panes)
const rightChat = placeChat(chap(1, [readerTab], [noteTab]), 1)
ok('the right pane\'s chat row keeps the chat in the right pane',
  rightChat.panes[1].tabs.map(tab => tab.kind).join('|') === 'note|chat'
  && rightChat.panes[1].active === 1
  && rightChat.panes[0].tabs.length === 1 && rightChat.panes[0].tabs[0].kind === 'reader'
  && rightChat.focus === 1, rightChat.panes)
ok('both panes receive the chat request and its clear verb',
  (splitText.match(/\n\s*chatRequest,\n\s*onChatRequest: \(\) => setChatRequest\(null\),/gu) ?? []).length === 2,
  (splitText.match(/\n\s*chatRequest,\n\s*onChatRequest: \(\) => setChatRequest\(null\),/gu) ?? []).length)
ok('the whole-book chapter list reaches both panes and their chat',
  (splitText.match(/\n\s*bookChapters: props\.bookChapters,/gu) ?? []).length === 3,
  (splitText.match(/\n\s*bookChapters: props\.bookChapters,/gu) ?? []).length)
ok('a cross-chapter chat pick opens the chapter in the pane the chat is not in',
  /onOpenChatChapter: item => props\.onOpenChapter\(props\.index === 0 \? 1 : 0, item\)/u.test(splitText),
  splitText.slice(splitText.indexOf('onOpenChatChapter'), splitText.indexOf('onOpenChatChapter') + 200))
ok('the chat pane is handed W3\'s chapter list and its product listing',
  /h\(ChatPane,[\s\S]{0,1400}openChapters: props\.openChapters/u.test(splitText)
  && /h\(ChatPane,[\s\S]{0,1400}productsFor: props\.productsFor/u.test(splitText)
  && /h\(ChatPane,[\s\S]{0,1400}loadArtifacts: props\.loadArtifacts/u.test(splitText), true)
ok('the workspace computes the open-chapter list with the layout contract',
  /useMemo\(\(\) => openChapterOptions\(chapter, base\), \[chapter, base\]\)/u.test(splitText), true)
ok('the exit guard only writes this chapter\'s page',
  /target\.bookId === props\.bookId && target\.code === props\.code/u.test(splitText), true)

/* ------------------------------------------------------------- the viewer -- */
ok('a pane reads the owner chapter behind a reader tab',
  /const owner = tabChapterOf\(tab\)/u.test(splitText), true)
ok('the viewer is given the owner chapter\'s book id and code',
  /bookId: owner === null \? props\.bookId : owner\.bookId/u.test(splitText)
  && /code: owner === null \? props\.code : owner\.code/u.test(splitText), true)
ok('a foreign reader has no bilingual entry in the pane',
  /\.\.\.\(owner === null \? \{ onBilingual: \(\) => props\.onOpenBilingual\(props\.index\) \} : \{\}\)/u.test(splitText), true)

/* --------------------------------------------------------------- render -- */
let renderToStaticMarkup = null
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the add-menu render check is skipped')
}
if (renderToStaticMarkup !== null) {
  const { createElement } = await import('react')
  const chapters = [{ code: 'c05', title: '第5章' }, { code: 'c06', title: 'c06' }]
  const menuProps = {
    products: [],
    chapters,
    translation: { exists: false, translating: false },
    onReader() {},
    onBlank() {},
    onProduct() {},
    onTranslated() {},
    onChapter() {},
    onChat() {},
  }
  const menuHtml = renderToStaticMarkup(createElement(PaneAddMenu, menuProps))
  ok('the add menu draws the other-chapters group when the book has chapters',
    menuHtml.includes('workspacePaneAddChapters'), menuHtml.slice(0, 400))
  ok('the other-chapters group starts folded',
    !menuHtml.includes('第5章') && !menuHtml.includes('c06'), menuHtml)
  ok('the folded group keeps its expanded state on the toggle',
    /aria-expanded="false"/u.test(menuHtml), menuHtml.slice(0, 400))
  const emptyHtml = renderToStaticMarkup(createElement(PaneAddMenu, { ...menuProps, chapters: [] }))
  ok('a book with no other chapter draws no group',
    !emptyHtml.includes('workspacePaneAddChapters'), emptyHtml.slice(0, 400))
  const absentHtml = renderToStaticMarkup(createElement(PaneAddMenu, { ...menuProps, chapters: undefined }))
  ok('a caller that passes no chapter list (older surface) draws no group',
    !absentHtml.includes('workspacePaneAddChapters'), absentHtml.slice(0, 400))
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`WORKSPACE PANE CHAPTERS FAILED (${failures})`)
  process.exit(1)
}
console.log('workspace pane chapters ok')
