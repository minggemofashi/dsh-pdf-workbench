/**
 * The saved note page's in-page search (C, 2026-12-19).
 *
 *   node test/note-search.test.mjs
 *
 * Pure Node. The saved note page is a self-contained HTML document inside an
 * opaque sandbox iframe, so its search is an inline controller and the
 * parent only forwards Ctrl/Cmd+F. These checks pin:
 *   1. the reading bar's 搜索 entry and hidden find row, beside the old controls;
 *   2. the TeX source that only the note-reader page keeps on `.katex-html`;
 *   3. the find CSS (highlight, print, narrow) and the script seams;
 *   4. a real small notebook+source projection through the save pipeline;
 *   5. the parent ownership seams in reader.js / view.js / split.js.
 * The real c02 page and the sandbox iframe are exercised by the programmer's
 * out-of-repo headless harness (`.dsh-scratch/note-search/browser-test.mjs`).
 *
 * @module dsh-pdf-workbench/test/note-search
 */
import { readFileSync } from 'node:fs'
import { decorateNoteReader, NOTE_READER_CSS, NOTE_READER_SCRIPT } from '../src/host/note-reader.js'
import { renderMarkdownFragment, renderMarkdownHtml, renderTocLabel } from '../src/host/html-render.js'
import { projectNoteDocument } from '../src/host/note-projection.js'
import { renderNoteCover } from '../src/host/note-cover.js'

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
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}
function section(title) {
  console.log(`\n-- ${title} --`)
}

/* ---------------------------------------------- 1. reading bar markup -- */
section('reading bar: 搜索 entry + hidden find row + old controls')
const body = [
  '<h1 id="chapter">第一章 示例章</h1>',
  '<h2 id="a">§1.1 甲</h2>',
  '<div class="pdfdesk-co pdfdesk-co--theorem"><p class="pdfdesk-co-title">定理 1.1.1 甲</p>',
  '<p>正文 <strong>Riemann</strong> 和 <em>积分</em>。</p>',
  '<p>含公式 <span class="katex"><span class="katex-html" data-pdfdesk-tex="\\frac{a}{b}" aria-hidden="true">ab</span></span> 的段落。</p></div>',
  '<details class="pdfdesk-co pdfdesk-co--example pdfdesk-co--details"><summary class="pdfdesk-co-title">例 折叠</summary><p>折叠里的可逆元。</p></details>',
  '<h2 id="b">§1.2 乙</h2>',
  '<p>第二节的正文。</p>',
].join('\n')
const model = {
  cover: {
    totalCards: 1,
    sections: [
      { number: '1.1', title: '甲', count: 1, anchor: 'a' },
      { number: '1.2', title: '乙', count: 0, anchor: 'b' },
    ],
  },
  toc: [],
  sections: [],
}
const result = decorateNoteReader(body, model)
ok('the note body still becomes the reading shell', result !== null
  && result.body.includes('<div class="pdfdesk-reader" data-pdfdesk-reader'))
const barStart = result.body.indexOf('<div class="pdfdesk-reader-bar" data-reader-bar>')
const barEnd = result.body.indexOf('<div class="pdfdesk-reader-grid">', barStart)
const bar = barStart < 0 || barEnd < 0 ? '' : result.body.slice(barStart, barEnd)
ok('the reading bar offers the 搜索 entry before 我的感悟, with aria wired to its row',
  bar.includes('<button type="button" class="pdfdesk-reader-find-toggle" data-reader-find-toggle aria-controls="pdfdesk-reader-find" aria-expanded="false" data-tip="在当前笔记里查找关键词或公式（Ctrl/⌘+F）">搜索</button>')
  && bar.indexOf('data-reader-find-toggle') < bar.indexOf('data-reader-action="reflection-add-mode"'))
ok('the find row starts hidden inside the same sticky bar, as a search landmark',
  bar.includes('<div class="pdfdesk-reader-find" id="pdfdesk-reader-find" data-reader-find role="search" aria-label="在本章笔记里查找" hidden>'))
ok('the find row carries a search input whose placeholder shows the formula example',
  bar.includes('type="search" class="pdfdesk-reader-find-input" data-reader-find-input')
  && bar.includes('placeholder="查找关键词或公式，如 可逆元、\\frac"')
  && bar.includes('aria-label="查找关键词或公式"')
  && bar.includes('autocomplete="off"'))
ok('the find row carries a live count, previous, next and close controls',
  bar.includes('class="pdfdesk-reader-find-count" data-reader-find-count role="status" aria-live="polite"')
  && bar.includes('data-reader-find-prev') && bar.includes('aria-label="上一处"')
  && bar.includes('data-reader-find-next') && bar.includes('aria-label="下一处"')
  && bar.includes('data-reader-find-close') && bar.includes('aria-label="关闭查找"'))
ok('the old reading-bar controls all remain: 目录/卷首页/全部/节选/按节/连读/我的感悟/⋯',
  bar.includes('data-reader-action="nav"') && bar.includes('data-reader-action="home"')
  && bar.includes('data-reader-view="full"') && bar.includes('data-reader-view="polished"')
  && bar.includes('data-reader-mode="section"') && bar.includes('data-reader-mode="flow"')
  && bar.includes('data-reader-action="reflection-add-mode"')
  && bar.includes('data-reader-menu-toggle') && bar.includes('第 1 / 2 节'))
ok('the find row sits after the tools row (a full-width grid row, not a new toolbar)',
  bar.indexOf('</div>\n    <div class="pdfdesk-reader-find"') > bar.indexOf('data-reader-menu-toggle'))

/* ------------------------------------------- 2. TeX source on math -- */
section('TeX source: only on the note-reader page, on the inner .katex-html')
const md = [
  '## §1.1 甲',
  '',
  '行内 $\\frac{a}{b}$ 与 $\\alpha$、$U(R)$ 和 $\\text{a "q" < b}$。',
  '',
  '$$',
  '\\sum_{i=1}^{n} x_i',
  '$$',
  '',
  '## §1.2 乙',
  '',
  '正文。',
].join('\n')
const probe = await renderMarkdownFragment(md)
const anchors = [...probe.body.matchAll(/<h2 id="([^"]+)"/gu)].map(match => match[1])
const reading = {
  cover: {
    totalCards: 1,
    sections: [
      { number: '1.1', title: '甲', count: 1, anchor: anchors[0] },
      { number: '1.2', title: '乙', count: 0, anchor: anchors[1] },
    ],
  },
  toc: [],
  sections: [],
}
const page = await renderMarkdownHtml(md, { note: true, noteReader: reading })
ok('the note-reader page keeps the outer <span class="katex"> and adds the source on the inner span',
  page.includes('<span class="katex"><span class="katex-html" data-pdfdesk-tex="\\frac{a}{b}" aria-hidden="true">')
  && page.includes('<span class="katex"><span class="katex-html" data-pdfdesk-tex="\\alpha" aria-hidden="true">')
  && page.includes('data-pdfdesk-tex="U(R)"'))
ok('display math carries its whole TeX source too',
  page.includes('data-pdfdesk-tex="\\sum_{i=1}^{n} x_i"'))
ok('the source attribute is HTML-attribute-escaped (quotes and angle brackets)',
  page.includes('data-pdfdesk-tex="\\text{a &quot;q&quot; &lt; b}"')
  && !page.includes('data-pdfdesk-tex="\\text{a "q"'))
const plain = await renderMarkdownHtml(md, { note: true })
ok('the same Markdown without noteReader (plain artifact) has no source attribute',
  plain.includes('class="katex"') && !plain.includes('data-pdfdesk-tex='))
const fragment = await renderMarkdownFragment(md)
ok('the Markdown fragment never gets the source attribute',
  fragment.body.includes('class="katex"') && !fragment.body.includes('data-pdfdesk-tex='))
ok('a TOC label (and so the cover/nav math) never gets the source attribute',
  renderTocLabel('$\\frac{a}{b}$').includes('class="katex"')
  && !renderTocLabel('$\\frac{a}{b}$').includes('data-pdfdesk-tex'))
const noShell = await renderMarkdownHtml('# 只有标题\n\n正文 $x$。', { note: true, noteReader: { cover: {}, toc: [], sections: [] } })
ok('a noteReader request that yields no reading shell leaves no source attribute',
  !noShell.includes('pdfdesk-has-reader') && !noShell.includes('data-pdfdesk-tex='))

/* --------------------------------------------- 3. CSS + script pins -- */
section('find CSS: highlight, fallback, print and narrow')
ok('the highlight CSS names the all-hits and current-hit highlights for both themes',
  NOTE_READER_CSS.includes('::highlight(pdfdesk-note-find) { background-color: #ffe680; color: #17231e; }')
  && NOTE_READER_CSS.includes('::highlight(pdfdesk-note-find-current) { background-color: #2b4cff; color: #fbfbf3; }')
  && NOTE_READER_CSS.includes('html[data-theme="dark"] ::highlight(pdfdesk-note-find)')
  && NOTE_READER_CSS.includes('html[data-theme="dark"] ::highlight(pdfdesk-note-find-current)'))
ok('the fallback marks the hit block/formula without wrapping text',
  NOTE_READER_CSS.includes('.pdfdesk-find-hit { background: #ffe680 !important;')
  && NOTE_READER_CSS.includes('.pdfdesk-find-current { background: #2b4cff !important;')
  && NOTE_READER_CSS.includes('html[data-theme="dark"] .pdfdesk-find-current'))
const printBlock = NOTE_READER_CSS.slice(NOTE_READER_CSS.indexOf('@media print {'))
ok('print hides the find row and the 搜索 entry, and makes hits transparent',
  printBlock.includes('.pdfdesk-has-reader .pdfdesk-reader-find, .pdfdesk-has-reader .pdfdesk-reader-find-toggle { display: none !important; }')
  && printBlock.includes('::highlight(pdfdesk-note-find), ::highlight(pdfdesk-note-find-current) { background-color: transparent !important; color: inherit !important; }')
  && printBlock.includes('.pdfdesk-find-hit, .pdfdesk-find-current { background: transparent !important; color: inherit !important; outline: none !important; }'))
ok('the narrow 620px layout gives the find row compact controls',
  /@media \(max-width: 620px\) \{[\s\S]*?\.pdfdesk-reader-bar \{ position: sticky; display: flex; flex-wrap: wrap;[\s\S]*?\.pdfdesk-reader-tools \{ flex: 1 1 100%; flex-wrap: wrap; justify-content: flex-start; \}[\s\S]*?\.pdfdesk-reader-find input\.pdfdesk-reader-find-input \{ height: 30px; padding: 0 8px; font-size: 12px; \}[\s\S]*?\.pdfdesk-reader-find button \{ width: 30px; \}/u.test(NOTE_READER_CSS))
ok('the find row wraps as a full-width row inside the bar and can be hidden',
  NOTE_READER_CSS.includes('.pdfdesk-reader-find { grid-column: 1 / -1; display: flex;')
  && NOTE_READER_CSS.includes('.pdfdesk-reader-find[hidden] { display: none !important; }'))

section('find script: index, matching, highlight, navigation, keys, messages')
const script = NOTE_READER_SCRIPT
const has = part => script.includes(part)
ok('the inline script still parses after the find controller is added', (() => {
  try { new Function(script); return true } catch (error) { return String(error && error.message) }
})() === true)
ok('the index only visits real sections (is-aux excluded) and is rebuilt from the section nodes',
  has("root.querySelectorAll('.pdfdesk-reading-section:not(.is-aux)')")
  && has('collectFindEntries(sections[s], s, entries)'))
ok('the index excludes chrome/actions/hidden/scripts and treats .katex as an atom',
  has("var FIND_EXCLUDE = '.pdfdesk-reader-bar, .pdfdesk-reader-nav, .pdfdesk-reading-next, .pdfdesk-sec-act, .pdfdesk-card-actions, .pdfdesk-act-group, .pdfdesk-act-block, .pdfdesk-act, .pdfdesk-reflection-seam, .pdfdesk-reflection-actions, button, textarea, select, input, script, style, noscript, template, [hidden]';")
  && has("node.querySelector('.katex-html')")
  && has("inner.getAttribute('data-pdfdesk-tex')")
  && has('FIND_SPACE') && has('FIND_GAP'))
ok('prose matching lowercases and collapses whitespace across inline nodes (map back to text nodes)',
  has('function findTextOf(value)') && has(".toLowerCase().replace(FIND_GAP, ' ').trim()")
  && has('chars.push(low.charAt(k))') && has('map.push({ node: node, offset: i })')
  && has('range.setStart(start.node, start.offset)') && has('range.setEnd(end.node, end.offset + 1)'))
ok('formula matching uses the TeX source or the rendered text with all whitespace removed',
  has('entry.tex.indexOf(qFormula) !== -1 || entry.rendered.indexOf(qFormula) !== -1')
  && has('function findFormulaText(value)') && has("replace(FIND_GAP, '').toLowerCase()"))
ok('the query may be wrapped in $...$, $$...$$, \\(...\\) or \\[...\\] delimiters',
  has('function findQueryOf(value)') && has("FIND_BS + '('") && has("FIND_BS + '['") && has("q.slice(0, 2) === '$$'"))
ok('hits are collected in document order over prose and formula atoms',
  has('for (var s = 0; s < sections.length; s += 1) collectFindEntries(sections[s], s, entries)')
  && has('entry.kind === \'math\'') && has('mathRange.selectNodeContents(entry.node)')
  && has('at = entry.hay.indexOf(qText, at + qText.length)'))
ok('the counter shows current/total or 无匹配 and lives in the aria-live row',
  has("text = total === 0 ? '无匹配' : (findState.current + 1) + ' / ' + total")
  && has("if (findCount !== null) findCount.textContent = text"))
ok('highlighting uses CSS Custom Highlight API with a render cap, and marks the current range separately',
  has('var allHighlights = new Highlight();')
  && has('allHighlights.add(hits[i].range);')
  && has('CSS.highlights.set(FIND_ALL, allHighlights);')
  && has('var currentHighlights = new Highlight();')
  && has('currentHighlights.add(hits[findState.current].range);')
  && has('CSS.highlights.set(FIND_CUR, currentHighlights);')
  && has('var FIND_CAP = 500;') && has('CSS.highlights.delete(FIND_ALL)')
  && has("clearFallbackMarks") && has("el.classList.add('pdfdesk-find-hit')"))
ok('the Highlight object is filled with .add(range) (its constructor is variadic, not array-taking) and current is registered after all hits',
  !has('new Highlight(all)') && !has('new Highlight(hits[findState.current]')
  && script.indexOf('CSS.highlights.set(FIND_ALL, allHighlights);') < script.indexOf('CSS.highlights.set(FIND_CUR, currentHighlights);'))
ok('next/previous wrap around at both ends',
  has('if (next < 0) next = hits.length - 1;') && has('if (next >= hits.length) next = 0;'))
ok('Enter is next and Shift+Enter is previous, with IME composition protection',
  has("event.shiftKey === true ? -1 : 1")
  && has("if (event.isComposing === true || findState.composing === true || event.keyCode === 229) return;")
  && has("findInput.addEventListener('compositionstart'")
  && has("findInput.addEventListener('compositionend'"))
ok('Esc closes the find row first and stops there (before the menu/directory Esc), and IME Esc is left alone',
  script.indexOf('if (findState.open === true) { closeFind(); return; }') > -1
  && script.indexOf('if (menu !== null && !menu.hasAttribute(\'hidden\')) { closeMenus(); return; }') > -1
  && script.indexOf('if (findState.open === true) { closeFind(); return; }') < script.indexOf('if (menu !== null && !menu.hasAttribute(\'hidden\')) { closeMenus(); return; }')
  && has("if (event.isComposing === true || event.keyCode === 229) return;"))
ok('Ctrl/Cmd+F is taken over inside the page (no Alt/Shift) and focuses/selects the input',
  has('event.ctrlKey === true || event.metaKey === true') && has("event.key.toLowerCase() === 'f'")
  && has('event.preventDefault();') && has('openFind();')
  && has('function focusFindInput()') && has('findInput.focus()') && has('findInput.select()')
  && has('if (findState.open === true && document.activeElement !== findInput) focusFindInput();'))
ok('closing clears highlights/count/query and returns focus to the 搜索 button',
  has('function closeFind()') && has('clearFindHighlight();') && has('findToggle.focus()')
  && has("findRow.setAttribute('hidden', '')")
  && has("if (findInput !== null) {") && has("try { findInput.value = ''; } catch (error) {}"))
ok('a hit is located by switching section via go(index) when needed (cover or section mode)',
  has('var needGo = view !== \'read\' || (mode === \'section\' && sectionIndex >= 0 && sectionIndex !== current);')
  && has('if (needGo && sectionIndex >= 0 && sectionIndex < sections.length) go(sectionIndex);'))
ok('a hit opens its closed ancestor details (unless it sits in the summary) and scrolls after the fold settles',
  has("var details = typeof el.closest === 'function' ? el.closest('details') : null;")
  && has('details.open = true;') && has('function openFindAncestors(hit)')
  && has('function scrollFindHit(hit)') && has('bar.getBoundingClientRect()')
  && has('window.setTimeout(function () {') && has('}, 220);'))
ok('the message listener accepts only the parent and handles pdfdesk:note-find open',
  has("if (event.source !== window.parent) return;")
  && has("if (data.type === 'pdfdesk:note-find') {")
  && has("if (data.action === 'open') openFind();"))
ok('printing clears the live highlight and restores it afterwards if the row is open',
  has("window.addEventListener('beforeprint', clearFindHighlight);")
  && has("window.addEventListener('afterprint', function () {"))
ok('the find controller adds no storage, network or parent message access',
  !script.includes('localStorage') && !script.includes('fetch(')
  && !script.includes("type: 'pdfdesk:note-find'"))

/* --------------------------------- 4. real small sample through pipeline -- */
section('real small sample: notebook + source -> projection -> cover -> note-html')
const SOURCE = {
  format: 1, version: 1, book: 'book', code: 'c01', provider: 'text', updatedAt: 1,
  sections: [
    { id: 's-p1-1', number: '', title: '第一章 示例章', page: 1, order: 0 },
    { id: 's-1', number: '1.1', title: '第一节', page: 1, order: 1 },
    { id: 's-2', number: '1.2', title: '第二节', page: 3, order: 2 },
  ],
  theorems: [
    { id: 'thm-thm-1', kind: 'thm', number: '1.1.1', title: '甲定理', page: 1, pageEnd: 1, statement: '原文甲。', proofId: '' },
  ],
  proofs: [], figures: [], tables: [],
}
const notebook = {
  format: 1, version: 1, book: 'book', code: 'c01', updatedAt: 1,
  cards: [{
    id: 'card-1', address: 'thm-thm-1', kind: 'theorem', hidden: false, deletedAt: null,
    blocks: [{
      id: 'blk-1', type: 'guide-card',
      // One-line display math, the shape the real c02 projection writes inside a callout.
      text: '甲定理正文含 $\\frac{a}{b}$，还有**可逆元**的说明。\n\n$$\\alpha + \\beta$$\n\n末尾。',
      fields: { name: '甲的关键式' },
    }],
  }],
}
const projected = projectNoteDocument(notebook, SOURCE, { view: 'full', skeleton: true })
const cover = await renderNoteCover({
  book: '书', code: 'c01', chapterTitle: '第一章 示例章', cover: projected.cover,
})
const sampleReader = cover.html === ''
  ? undefined
  : { cover: projected.cover, toc: projected.toc, sections: projected.sections, view: 'full' }
const sample = await renderMarkdownHtml(projected.markdown, {
  title: '书 · c01 · 笔记',
  callouts: projected.callouts,
  tocEntries: projected.toc,
  sectionActions: projected.sections,
  note: true,
  tocOpen: false,
  bridge: true,
  coverHtml: cover.html,
  coverCss: cover.css,
  noteReader: sampleReader,
})
const articleAt = sample.indexOf('<article')
const coverPart = articleAt < 0 ? '' : sample.slice(0, articleAt)
ok('the saved page from a real projection carries both the find entry and the TeX sources',
  sample.includes('data-reader-find-toggle') && sample.includes('data-reader-find-input')
  && sample.includes('data-pdfdesk-tex="\\frac{a}{b}"')
  && sample.includes('data-pdfdesk-tex="\\alpha + \\beta"')
  && sample.includes(NOTE_READER_SCRIPT))
ok('the cover formula renders KaTeX but never gets the source attribute',
  coverPart.includes('class="katex"') && !coverPart.includes('data-pdfdesk-tex='))
ok('the searchable prose from the card survives into the page',
  sample.includes('可逆元') && sample.includes('甲定理正文含'))
const samplePlain = await renderMarkdownHtml(projected.markdown, {
  title: '书 · c01 · 笔记', note: true, bridge: true, callouts: projected.callouts,
  tocEntries: projected.toc, sectionActions: projected.sections,
})
ok('the same content as an ordinary artifact page has no find entry, script or TeX attribute',
  !samplePlain.includes('data-reader-find-toggle') && !samplePlain.includes('data-pdfdesk-reader')
  && !samplePlain.includes('pdfdesk:note-find') && !samplePlain.includes('data-pdfdesk-tex='))

/* ------------------------------------- 5. parent ownership/seam pins -- */
section('parent ownership: reader.js IndexDrawer, view.js Ctrl+F forwarding, split.js focused')
const readerText = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
ok('the PDF index drawer is disabled while the PDF top bar is hidden (notebook/HTML/blank)',
  readerText.includes("enabled: !hideTopBar && reader.name === '' && reader.phase === 'ready',")
  && (readerText.match(/enabled: !hideTopBar && reader\.name === ''/gu) ?? []).length === 1
  && readerText.includes('const hideTopBar = hasHtmlStage || hasBlankStage || props.immersiveNote === true'))
const viewText = readFileSync(new URL('../src/client/features/notes/view.js', import.meta.url), 'utf8')
const stageAt = viewText.indexOf('function NoteViewStage(')
const stageText = stageAt < 0 ? '' : viewText.slice(stageAt, viewText.indexOf('function NoteViewButton(', stageAt))
const findAt = stageText.indexOf('const onNoteFind = event => {')
const findEnd = findAt < 0 ? -1 : stageText.indexOf('document.addEventListener(\'keydown\', onNoteFind, true)', findAt)
const findHandler = findAt < 0 || findEnd < 0 ? '' : stageText.slice(findAt, findEnd)
ok('the note stage takes a focused prop, defaulting to the single-column (true) case',
  stageText.includes('const focused = props.focused !== false')
  && stageText.includes("if (!focused || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined"))
ok('the stage claims Ctrl/Cmd+F only without Alt/Shift, not already handled, and with a live frame',
  findHandler.includes('if (event === null || event === undefined || event.defaultPrevented === true) return')
  && findHandler.includes("if (!(event.ctrlKey === true || event.metaKey === true) || event.altKey === true || event.shiftKey === true) return")
  && findHandler.includes("if (typeof event.key !== 'string' || event.key.toLowerCase() !== 'f') return")
  && findHandler.includes('const node = frame.current')
  && findHandler.includes('if (win === null || win === undefined) return'))
ok('typing in an input/textarea/select/contenteditable keeps the native Ctrl+F',
  findHandler.includes("target.closest('input, textarea, select, [contenteditable]:not([contenteditable=\"false\"])') !== null) return"))
ok('the claim is limited to body focus or focus inside this pane root (data-pane / md-reader-area)',
  findHandler.includes("const scope = typeof node.closest === 'function' ? node.closest('[data-pane], .md-reader-area') : null")
  && findHandler.includes('const bodyHasFocus = active === null || active === undefined || active === document.body || active === document.documentElement')
  && findHandler.includes('const paneHasFocus = active === node || (scope !== null && scope !== undefined && scope.contains(active))')
  && findHandler.includes('if (!bodyHasFocus && !paneHasFocus) return'))
ok('the claim prevents the browser find, stops the other handlers, focuses the frame and posts note-find open',
  findHandler.includes('event.preventDefault()')
  && findHandler.includes('event.stopImmediatePropagation()')
  && findHandler.includes("if (typeof node.focus === 'function') node.focus()")
  && findHandler.includes('win.focus()')
  && findHandler.includes("win.postMessage({ type: 'pdfdesk:note-find', action: 'open' }, '*')"))
ok('the iframe element is focused before its window (a sandboxed frame that was never clicked only takes keyboard focus that way)',
  findHandler.indexOf("if (typeof node.focus === 'function') node.focus()") < findHandler.indexOf('win.focus()'))
ok('the capture listener is installed on document for a focused stage and removed on cleanup',
  stageText.includes('document.addEventListener(\'keydown\', onNoteFind, true)')
  && stageText.includes("return () => document.removeEventListener('keydown', onNoteFind, true)")
  && stageText.includes('}, [focused])'))
ok('the stage still keeps its own iframe message listener unchanged (only its own frame counts)',
  stageText.includes("if (win === null || win === undefined) return")
  && stageText.includes('event.source === win')
  && stageText.includes("message.type === 'pdfdesk:note-place'"))
const splitText = readFileSync(new URL('../src/client/features/workspace/split.js', import.meta.url), 'utf8')
const splitAt = splitText.indexOf("tab.kind === 'notebook'")
const splitSlice = splitAt < 0 ? '' : splitText.slice(splitAt, splitText.indexOf('h(SidePdfView', splitAt))
ok('the split pane passes its focused flag to NoteViewStage',
  splitSlice.includes('h(NoteViewStage, {') && /^\s+focused,$/mu.test(splitSlice)
  && splitSlice.includes('bookId: props.bookId') && splitSlice.includes('onOpenAddress: noteAddress'))

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`NOTE-SEARCH FAILED (${failures})`)
  process.exit(1)
}
console.log('note-search ok')
