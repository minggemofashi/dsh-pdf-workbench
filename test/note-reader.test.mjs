/**
 * The saved note page's reading shell (2026-12-17): 按节 / 连读 / 目录.
 *
 *   node test/note-reader.test.mjs
 *
 * Pure Node: decorateNoteReader only wraps the rendered body. The checks pin
 * that original cards and buttons survive byte-for-byte, that the first
 * numbered section is the default page with every other page off, that the
 * unnumbered chapter-title pseudo-section stays out of the directory, that
 * extra unsorted cards are still reachable, that next links and the end link
 * follow document order, that the real explicit TOC feeds the active section's
 * subentries, and that the complete document carries the shell's scoped CSS
 * and fixed script only when asked. The browser checks (mode switching,
 * drawer, print media, reload) live in the programmer's screenshot harness.
 *
 * @module dsh-pdf-workbench/test/note-reader
 */
import { decorateNoteReader, noteHostMenuHtml, NOTE_READER_CSS, NOTE_READER_SCRIPT, readerSubtoc } from '../src/host/note-reader.js'
import { NOTE_READER_THEME_CSS } from '../src/host/note-reader-theme.js'
import { renderMarkdownFragment, renderMarkdownHtml } from '../src/host/html-render.js'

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

/* ---------------------------------------------------------- fixture -- */
const body = [
  '<div class="pdfdesk-ext-bar"><button type="button" class="pdfdesk-ext-btn" data-pdfdesk-action="ext-demo">外部动作</button></div>',
  '<details class="pdfdesk-toc"><summary class="pdfdesk-toc-title">目录</summary><ol><li><a href="#a">§1.1 甲</a></li></ol></details>',
  '<h1 id="笔记">笔记</h1>',
  '<h2 id="chapter">第一章 示例章<button type="button" class="pdfdesk-sec-act" data-pdfdesk-action="generate-section">icon</button></h2>',
  '<h2 id="a">§1.1 甲<button type="button" class="pdfdesk-sec-act" data-pdfdesk-action="generate-section" data-pdfdesk-address="sa">icon</button></h2>',
  '<div class="pdfdesk-co pdfdesk-co--theorem" id="addr-x"><p class="pdfdesk-co-title">定理 1.1.1 甲 · 第 1 页</p><p>原卡片字节 A</p><button type="button" class="pdfdesk-act" data-pdfdesk-action="walk" data-pdfdesk-address="x">原按钮</button></div>',
  '<h2 id="b">§1.2 乙<button type="button" class="pdfdesk-sec-act" data-pdfdesk-action="generate-section" data-pdfdesk-address="sb">icon</button></h2>',
  '<div class="pdfdesk-co pdfdesk-co--definition" id="addr-y"><p class="pdfdesk-co-title">定义 乙 · 第 2 页</p><p>原卡片字节 B</p></div>',
  '<h2 id="未归类">未归类</h2>',
  '<div class="pdfdesk-co pdfdesk-co--remark" id="addr-z"><p class="pdfdesk-co-title">未归类卡</p><p>原卡片字节 Z</p></div>',
].join('\n')
const model = {
  cover: {
    totalCards: 4,
    sections: [
      { number: '1.1', title: '甲', count: 2, anchor: 'a' },
      { number: '1.2', title: '乙', count: 1, anchor: 'b' },
    ],
    keywords: [],
    formula: null,
  },
  toc: [
    { level: 1, label: '§1.1 甲', anchor: 'a' },
    { level: 2, label: '定理 1.1.1 甲', anchor: 'addr-x' },
    { level: 1, label: '§1.2 乙', anchor: 'b' },
    { level: 2, label: '定义 乙', anchor: 'addr-y' },
  ],
  sections: [
    { anchor: 'chapter', address: 'chapter', label: '第一章 示例章' },
    { anchor: 'a', address: 'sa', label: '§1.1 甲' },
    { anchor: 'b', address: 'sb', label: '§1.2 乙' },
  ],
}

/* ------------------------------------------------------ wrapper rules -- */
{
  const result = decorateNoteReader(body, model)
  ok('a body with sections becomes a reading shell', result !== null
    && result.body.includes('data-pdfdesk-reader data-reader-mode="section" data-reader-nav="closed" data-note-view="full" data-note-host="compact"'))
  const menuHtml = noteHostMenuHtml()
  ok('the reading bar keeps only navigation/view controls and one hidden overflow trigger until the host opens it',
    result.body.includes('data-reader-doc-controls role="group" aria-label="笔记范围" hidden>')
    && result.body.includes('data-reader-view="full" aria-pressed="true">全部')
    && result.body.includes('data-reader-view="polished" aria-pressed="false">节选')
    && result.body.includes('class="pdfdesk-reader-menu-toggle" data-reader-menu-toggle aria-haspopup="dialog"')
    && result.body.includes('aria-label="笔记操作" title="笔记操作" hidden>⋯</button>')
    && !result.body.includes('data-reader-host-action="gallery"')
    && !result.body.includes('data-reader-host-action="process"'))
  ok('the shared overflow menu carries the existing host tools and notebook actions, not a new capability',
    menuHtml.includes('data-reader-view="full" aria-pressed="true">全部')
    && menuHtml.includes('data-reader-menu-action="gallery" hidden>本章图库')
    && menuHtml.includes('data-reader-menu-action="process" hidden disabled>生成过程')
    && menuHtml.includes('data-reader-menu-action="print">打印')
    && ['fill-empty', 'fill-coverage', 'delete'].every(action => menuHtml.includes(`data-reader-menu-action="${action}"`))
    && !menuHtml.includes('data-reader-menu-action="organize"')
    && !menuHtml.includes('data-reader-menu-action="rebuild"')
    && menuHtml.includes('data-host-menu-view') && menuHtml.includes('data-host-warnings')
    && menuHtml.includes('data-host-usage') && menuHtml.includes('data-host-error'))
  const polishedModel = decorateNoteReader(body, { ...model, view: 'polished' })
  ok('a polished projection marks 节选 pressed on the server-rendered page',
    polishedModel !== null && polishedModel.body.includes('data-note-view="polished"')
    && polishedModel.body.includes('data-reader-view="full" aria-pressed="false">全部')
    && polishedModel.body.includes('data-reader-view="polished" aria-pressed="true">节选'))
  ok('the original cards, actions and renderer markup are kept byte-for-byte',
    ['原卡片字节 A', '原卡片字节 B', '原卡片字节 Z', 'data-pdfdesk-action="walk"', 'data-pdfdesk-action="ext-demo"', 'id="addr-x"', 'data-pdfdesk-action="generate-section"']
      .every(part => result.body.includes(part)))
  ok('all four headings are wrapped and the unnumbered chapter-title one is auxiliary',
    (result.body.match(/class="pdfdesk-reading-section/g) ?? []).length === 4
    && result.body.includes('<section class="pdfdesk-reading-section is-aux" data-pdfdesk-section="chapter" aria-hidden="true" inert>'))
  ok('the first real section is current and the other real sections start off',
    /<section class="pdfdesk-reading-section is-current" data-pdfdesk-section="a" data-reader-index="0">/u.test(result.body)
    && /<section class="pdfdesk-reading-section is-off" data-pdfdesk-section="b" data-reader-index="1">/u.test(result.body)
    && /<section class="pdfdesk-reading-section is-off" data-pdfdesk-section="未归类" data-reader-index="2">/u.test(result.body))
  ok('the directory lists only real sections and gives each a real count in 张卡片',
    result.body.includes('href="#a" data-reader-goto="a" aria-current="location"')
    && result.body.includes('href="#b" data-reader-goto="b"')
    && result.body.includes('href="#未归类" data-reader-goto="未归类"')
    && !result.body.includes('data-reader-goto="chapter"')
    && result.body.includes('2 张卡片') && result.body.includes('1 张卡片'))
  ok('the unsorted cards keep their own final page and its real card count',
    result.body.includes('>未归类</span>') && result.body.includes('>1 张卡片</span>'))
  ok('the real explicit TOC feeds only the active section subentries as non-bridge buttons',
    result.body.includes('data-reader-jump="addr-x"') && result.body.includes('定理 1.1.1 甲')
    && result.body.includes('data-reader-jump="addr-y"') && !result.body.includes('href="#addr-x"'))
  ok('the initial page position and mode controls are rendered in their default state',
    result.body.includes('第 1 / 3 节') && result.body.includes('data-reader-mode="section" aria-pressed="true">按节')
    && result.body.includes('data-reader-mode="flow" aria-pressed="false">连读'))
  const aStart = result.body.indexOf('data-pdfdesk-section="a" data-reader-index="0"')
  const aEnd = result.body.indexOf('<section class="pdfdesk-reading-section is-off" data-pdfdesk-section="b"', aStart)
  const sectionA = result.body.slice(aStart, aEnd)
  ok('the first section ends with a next link to the real next section',
    sectionA.includes('class="pdfdesk-reading-next"') && sectionA.includes('data-reader-goto="b"')
    && sectionA.includes('下一节 <strong>1.2 乙</strong>') && sectionA.includes('继续阅读'))
  const lastStart = result.body.indexOf('data-pdfdesk-section="未归类" data-reader-index="2"')
  const last = result.body.slice(lastStart, result.body.indexOf('</main>', lastStart))
  ok('the last page ends by returning to the chapter cover, not by a fake next section',
    last.includes('pdfdesk-reading-next--end') && last.includes('data-reader-action="home"')
    && last.includes('回到卷首') && !last.includes('下一节'))
  ok('the cover is the only new top-level cover jump target',
    result.body.includes('data-reader-action="home"') && result.body.includes('class="pdfdesk-reader-drawer-toggle"'))
  ok('the hidden legacy TOC and h1 stay in the DOM for old deep links, under a hidden preamble',
    result.body.includes('<div class="pdfdesk-reader-preamble"><div class="pdfdesk-ext-bar">')
    && result.body.includes('<details class="pdfdesk-toc">')
    && result.body.includes('<h1 id="笔记">笔记</h1>'))
  ok('the fixed reading script handles goto, subentry jumps, mode buttons, drawer, home, print and address jumps',
    result.script.includes("target.closest('[data-reader-goto]')")
    && result.script.includes("target.closest('[data-reader-jump]')")
    && result.script.includes("target.closest('button[data-reader-mode]')")
    && result.script.includes('setNav(') && result.script.includes('window.print()')
    && result.script.includes("window.name = 'pdfdesk-reader-v2|'"))
  ok('the script is an independent home <-> reading controller that remembers each section and the mode',
    result.script.includes("var view = 'home'")
    && result.script.includes("view = 'read'")
    && result.script.includes("html.setAttribute('data-pdfdesk-note-view', view)")
    && result.script.includes('positions[signature()] = top')
    && result.script.includes('var saved = positions[signature()]')
    && result.script.includes('showHome()') && result.script.includes('parsed.view'))
  ok('the script receives host layout/capability state and sends view/gallery/process/manage intents',
    result.script.includes("data.type === 'pdfdesk:note-host'") && result.script.includes('applyHostState(data)')
    && result.script.includes('applyManage(data.manage)')
    && result.script.includes("type: 'pdfdesk:note-view'") && result.script.includes("type: 'pdfdesk:note-host-action'")
    && result.script.includes('data.processReady !== true')
    && result.script.includes("menuItem('gallery')") && result.script.includes("menuItem('process')"))
  ok('the overflow menu is one delegated popover: it toggles, closes on Escape/outside and only posts whitelisted actions',
    result.script.includes("target.closest('[data-reader-menu-toggle]')")
    && result.script.includes("target.closest('[data-reader-menu-action]')")
    && result.script.includes('function closeMenus()') && result.script.includes('function applyManage(manage)')
    && ['organize', 'delete', 'fill-empty', 'fill-coverage', 'rebuild', 'summary-retry'].every(action => result.script.includes(`'${action}'`))
    && result.script.includes('window.print()') && result.script.includes('data-host-usage')
    && result.script.includes("type: 'pdfdesk:note-host-action'"))
  ok('every card gets one bottom-right action rail with an explicit SVG+text jump button',
    result.script.includes("document.createElement('div')")
    && result.script.includes("footer.className = 'pdfdesk-card-actions'")
    && result.script.includes("jump.className = 'pdfdesk-jump-card'")
    && result.script.includes("jump.setAttribute('data-reader-jump-card', '')")
    && result.script.includes("jump.innerHTML = JUMP_ICON + '<span>跳转原文</span>'")
    && result.script.includes("prepareCards();"))
  ok('a plain card-title click no longer posts open-address; only the explicit button does',
    result.script.includes("target.closest('[data-reader-jump-card]')")
    && result.script.includes("window.parent.postMessage({ type: 'pdfdesk:open-address', address: address }, '*')")
    && result.script.includes("target.closest('[data-pdfdesk-action], a[href^=\"#addr-\"]') !== null) return;")
    && result.script.includes('event.stopPropagation();'))
  ok('a folded details keeps its actions inside the summary, then moves them to the true card foot when opened',
    result.script.includes("card.tagName === 'DETAILS' && card.open !== true && summary !== null")
    && result.script.includes("summary.appendChild(footer)")
    && result.script.includes("card.addEventListener('toggle', placeFooter)"))
  ok('the reader remembers each chapter place to the parent and restores it on a rebuilt iframe',
    result.script.includes("type: 'pdfdesk:note-place'")
    && result.script.includes("data.type === 'pdfdesk:note-place-restore'")
    && result.script.includes('applyRememberedPlace(data.state)')
    && result.script.includes('function saveInitialState()') && result.script.includes('saveInitialState();')
    && result.script.includes('positions = {};') && result.script.includes('mode + \'|\' + anchorOf(sections[current])'))
  ok('clicking a section adds a short arrival animation, and the jump button nudges its SVG',
    result.script.includes('animateArrival(index)')
    && result.script.includes("section.classList.add('is-arriving')")
    && result.script.includes("jumpButton.classList.add('is-jumping')"))
  ok('generation state is an in-page themed card with stop/retry/process and a target-section mark',
    result.script.includes("data.type === 'pdfdesk:note-task'") && result.script.includes('applyTaskUi(data.task)')
    && result.script.includes("taskCard.className = 'pdfdesk-generation'")
    && result.script.includes('data-reader-task-action="stop"')
    && result.script.includes('data-reader-task-action="retry"')
    && result.script.includes('data-reader-task-action="process"')
    && result.script.includes("type: 'pdfdesk:note-task-action'")
    && result.script.includes("sections[target].classList.add('is-generating')"))
  ok('reader controls match only real buttons: the root data-reader-mode state never cancels quiz or step clicks',
    result.script.includes("target.closest('button[data-reader-mode]')")
    && !result.script.includes("var button = target.closest('[data-reader-mode]');"))
  ok('the stylesheet is scoped to the reader and uses only the note palette tokens',
    result.css.includes('.pdfdesk-has-reader .pdfdesk-reader') && result.css.includes('var(--note-link)')
    && result.css.includes('.pdfdesk-has-reader .pdfdesk-reading-section.is-off { display: none; }'))
  ok('the home screen and reading page are independent views, with print restoring the notes',
    result.css.includes('html[data-pdfdesk-note-view="read"] .pdfdesk-ww { display: none !important; }')
    && result.css.includes('html:not([data-pdfdesk-note-view="read"]) .pdfdesk-doc.pdfdesk-has-reader { display: none !important; }')
    && result.css.includes('html[data-pdfdesk-note-view="home"] { height: 100%; overflow: hidden !important; overscroll-behavior: none; }')
    && result.css.includes('html[data-pdfdesk-note-view="home"] body { height: 100%; overflow: hidden !important; overscroll-behavior: none; }')
    && result.css.includes('html:not([data-pdfdesk-note-view="read"]) .pdfdesk-doc.pdfdesk-has-reader,\n  html[data-pdfdesk-note-view="read"] .pdfdesk-doc.pdfdesk-has-reader { display: block !important; }'))
  ok('full-column host mode removes the width cap and lets the directory and main fill the column',
    result.css.includes('.pdfdesk-reader[data-note-host="full"] .pdfdesk-reader-bar { max-width: none; }')
    && result.css.includes('.pdfdesk-reader[data-note-host="full"] .pdfdesk-reader-grid { grid-template-columns: minmax(236px, 300px) minmax(0, 1fr); gap: 32px; justify-content: stretch; }'))
  ok('moved host controls are hidden until full-column mode and disabled state is styled',
    result.css.includes('.pdfdesk-has-reader .pdfdesk-reader-bar [hidden] { display: none !important; }')
    && result.css.includes('.pdfdesk-has-reader .pdfdesk-reader-bar button:disabled { opacity: .42; cursor: default; }'))
  ok('the overflow menu is themed for both surfaces, shows the view switch only on home, and never prints',
    result.css.includes('.pdfdesk-host-menu {') && result.css.includes('.pdfdesk-host-menu[hidden]')
    && result.css.includes('html[data-pdfdesk-note-view="read"] .pdfdesk-host-menu-group[data-host-menu-view] { display: none !important; }')
    && result.css.includes('.pdfdesk-host-menu, .pdfdesk-reader-menu-toggle, .pdfdesk-ww-menu-toggle, .pdfdesk-generation { display: none !important; }')
    && result.css.includes('.pdfdesk-ww-top .pdfdesk-ww-menu-toggle {'))
  ok('the narrow split top bar keeps its drawer label light on the dark bar',
    result.css.includes('.pdfdesk-has-reader .pdfdesk-reader-drawer-toggle { display: inline-flex !important; border-color: rgba(223,255,82,.35) !important; background: rgba(241,244,231,.06); color: #f1f4e7 !important; }'))
  ok('the unified footer sits bottom-right, resets old absolute controls, and the jump button is an SVG+text control',
    /\.pdfdesk-has-reader \.pdfdesk-card-actions \{[^}]*justify-content: flex-end;/u.test(result.css)
    && result.css.includes('.pdfdesk-has-reader .pdfdesk-card-actions > * { position: static !important;')
    && result.css.includes('.pdfdesk-has-reader .pdfdesk-card-actions .pdfdesk-jump-card { border: 1px solid color-mix')
    && result.css.includes('content: "重新生成";'))
  ok('all note cards share the same inner rail so type badges align across theorem, proof, example, answer and definition',
    result.css.includes('.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co:not(.pdfdesk-co--anchor) { padding: 18px 22px 14px !important; }'))
  ok('reading arrival and jump-button motion are short and disabled for reduced motion',
    result.css.includes('animation: pdfdesk-reading-arrive .18s') && result.css.includes('@keyframes pdfdesk-reading-arrive')
    && result.css.includes('animation: pdfdesk-jump-nudge .24s') && result.css.includes('@keyframes pdfdesk-jump-nudge')
    && /@media \(prefers-reduced-motion: reduce\) \{\s*\.pdfdesk-has-reader \.pdfdesk-reading-section\.is-arriving/u.test(result.css))
  ok('the chosen theme is appended: V3 paper is the light base, A 夜校样 overrides under dark',
    NOTE_READER_THEME_CSS.includes('--note-bg: #edf0df; --note-text: #1f2d26;')
    && NOTE_READER_THEME_CSS.includes('html[data-theme="dark"] .pdfdesk-has-reader .pdfdesk-reader')
    && NOTE_READER_THEME_CSS.includes('--note-bg: #101a15; --note-text: #e5ecdf;')
    && NOTE_READER_THEME_CSS.includes('--note-bg: #edf0df; --note-text: #1f2d26;') && result.css.endsWith(NOTE_READER_THEME_CSS))
  ok('the paper and night themes share semantic type colours and one-character stamps',
    NOTE_READER_THEME_CSS.includes('--type-theorem: #2946cf;') && NOTE_READER_THEME_CSS.includes('--type-theorem: #9fb8ff;')
    && NOTE_READER_THEME_CSS.includes('content: "定";') && NOTE_READER_THEME_CSS.includes('content: "理";')
    && NOTE_READER_THEME_CSS.includes('content: "推";') && NOTE_READER_THEME_CSS.includes('content: "例";')
    && NOTE_READER_THEME_CSS.includes('content: "答";') && NOTE_READER_THEME_CSS.includes('content: "证";')
    && NOTE_READER_THEME_CSS.includes('content: "题";') && NOTE_READER_THEME_CSS.includes('content: "待";')
    && NOTE_READER_THEME_CSS.includes('[data-pdfdesk-address^="proof-"] > .pdfdesk-co-title::before'))
  ok('the current-section pill keeps only its soft fill, with no extra blue left stripe',
    !NOTE_READER_THEME_CSS.includes('inset 3px 0 0')
    && !result.css.includes('box-shadow: inset 3px 0 0')
    && result.css.includes('.pdfdesk-reader-nav-item.is-current > .pdfdesk-reader-nav-link { background: #dce9a0; color: #17231e; box-shadow: none; }'))
  ok('print restores every real section and removes the reading chrome',
    /@media print \{[\s\S]*?\.pdfdesk-has-reader \.pdfdesk-reader-bar, \.pdfdesk-has-reader \.pdfdesk-reader-nav[\s\S]*?display: none !important;[\s\S]*?\.pdfdesk-reading-section\.is-off \{ display: block !important; \}/u.test(result.css))
  ok('the narrow layout turns the directory into a drawer and keeps the article full width',
    result.css.includes('@media (max-width: 1080px)') && result.css.includes('transform: translateX(-104%)')
    && result.css.includes('data-reader-nav="open"') && result.css.includes('grid-template-columns: minmax(0, 760px)'))
  ok('the refined cards keep actions in one quiet row instead of floating over text',
    result.css.includes('.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group { display: inline-flex')
    && result.css.includes('content: "隐藏";') && result.css.includes('content: "重载";'))
  ok('the example run toggle stays in the title row and is never moved into the action footer',
    !result.script.includes('.pdfdesk-example-group-toggle')
    && result.script.includes(".pdfdesk-act-group, .pdfdesk-act-block, .pdfdesk-chat-jump")) 
  ok('closed example cards style their footer line, type and title-row toggle like the other cards',
    result.css.includes('@media screen {\n  .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example.pdfdesk-co--details:not([open]) > .pdfdesk-co-title')
    && result.css.includes('border-top: 1px solid var(--note-border)')
    && result.css.includes('font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif')
    && result.css.includes('flex: 1 1 0;'))
}

/* --------------------------------------------- hover tips / fold fixes -- */
{
  const result = decorateNoteReader(body, model)
  const menuHtml = noteHostMenuHtml()
  const tagTip = (html, pattern) => {
    const tag = (html.match(pattern) ?? [''])[0]
    const match = /data-tip="([^"]*)"/u.exec(tag)
    return match === null ? '' : match[1]
  }
  const menuTip = action => tagTip(menuHtml, new RegExp(`<button[^>]*data-reader-menu-action="${action}"[^>]*>`, 'u'))
  const viewTip = (html, view) => tagTip(html, new RegExp(`<button[^>]*data-reader-view="${view}"[^>]*>`, 'u'))

  ok('every overflow-menu action carries an explanation of its real behaviour',
    viewTip(menuHtml, 'full') === '显示整章笔记，包括被隐藏或删除的卡片'
    && viewTip(menuHtml, 'polished') === '只显示保留下来的卡片，不显示被隐藏或删除的内容'
    && menuTip('gallery') === '打开本章插图图库，集中查看插图'
    && menuTip('process') === '查看本次生成的阶段、思考与工具记录'
    && menuTip('print') === '打印当前笔记（按节也会展开全部小节）'
    && menuTip('fill-empty') === '全章扫描：发现段落里的非显式定义，补写漏掉的卡片；不重写已有卡片，不生成习题'
    && menuTip('fill-coverage') === '只补本轮生成时遗漏的条目'
    && menuTip('delete') === '删除本章全部导读笔记卡片（答疑、习题等保留），不可撤销'
    && tagTip(menuHtml, /<button[^>]*data-reader-menu-close[^>]*>/u) === '关闭笔记操作菜单')
  ok('the retired organize/rebuild entries are gone while delete keeps its real meaning',
    !menuHtml.includes('data-reader-menu-action="organize"')
    && !menuHtml.includes('data-reader-menu-action="rebuild"') && menuTip('delete').includes('不可撤销')
    && menuTip('delete').includes('答疑、习题等保留'))

  ok('the reading bar controls carry their own explanations, and the ⋯ trigger names all four menu jobs',
    tagTip(result.body, /<button[^>]*data-reader-action="nav"[^>]*>/u) === '打开或收起本章目录'
    && tagTip(result.body, /<button[^>]*data-reader-action="home"[^>]*>/u) === '卷首页：回到章首封面'
    && viewTip(result.body, 'full') === '显示整章笔记，包括被隐藏或删除的卡片'
    && viewTip(result.body, 'polished') === '只显示保留下来的卡片，不显示被隐藏或删除的内容'
    && tagTip(result.body, /<button[^>]*data-reader-mode="section"[^>]*>/u) === '一次只读一节，目录跟随当前节'
    && tagTip(result.body, /<button[^>]*data-reader-mode="flow"[^>]*>/u) === '全章各节连成一篇连续滚动'
    && tagTip(result.body, /<button[^>]*data-reader-menu-toggle[^>]*>/u) === '打开笔记操作菜单：视图、图库、打印和管理'
    && tagTip(result.body, /<button[^>]*data-reader-action="close-nav"[^>]*>/u) === '关闭本章目录')

  ok('the script builds one hidden role=tooltip layer on <body> and fills it with textContent only',
    result.script.includes("var TIP_ID = 'pdfdesk-hover-tip'")
    && result.script.includes("hoverTip.className = 'pdfdesk-hover-tip'")
    && result.script.includes('hoverTip.id = TIP_ID')
    && result.script.includes("hoverTip.setAttribute('role', 'tooltip')")
    && result.script.includes('hoverTip.hidden = true')
    && result.script.includes('document.body.appendChild(hoverTip)')
    && result.script.includes('hoverTip.textContent = text')
    && !result.script.includes('hoverTip.innerHTML'))
  ok('pointermove/focusin show the tip and scroll, click, Escape, resize, blur and pointerleave hide it',
    result.script.includes("document.addEventListener('pointermove', function (event)")
    && result.script.includes("document.addEventListener('focusin', function (event)")
    && result.script.includes("document.addEventListener('focusout', hideTip)")
    && result.script.includes("document.addEventListener('click', hideTip, true)")
    && result.script.includes("if (event.key === 'Escape') hideTip();")
    && result.script.includes("window.addEventListener('scroll', hideTip, true)")
    && result.script.includes("window.addEventListener('resize', hideTip)")
    && result.script.includes("window.addEventListener('blur', hideTip)")
    && result.script.includes("addEventListener('pointerleave', hideTip)"))
  ok('the tip is wired with aria-describedby, removes the native title, ignores touch and hit-tests disabled menu items',
    result.script.includes("node.setAttribute('aria-describedby', TIP_ID)")
    && result.script.includes("tipOldDescribedBy = node.getAttribute('aria-describedby') || ''")
    && result.script.includes("if (tipOldDescribedBy === '') tipTarget.removeAttribute('aria-describedby')")
    && result.script.includes("if (node.getAttribute('title') !== null) node.removeAttribute('title')")
    && result.script.includes("event.pointerType === 'touch'")
    && result.script.includes('document.elementFromPoint(event.clientX, event.clientY)'))
  ok('menu items place their tip to the left when it fits; other controls go above, then below; everything clamps to 8px',
    result.script.includes('var TIP_GAP = 8')
    && result.script.includes('var beside = rect.left - width - TIP_GAP;')
    && result.script.includes('if (beside >= TIP_GAP)')
    && result.script.includes('var top = rect.top - height - TIP_GAP;')
    && result.script.includes('if (top < TIP_GAP) top = rect.bottom + TIP_GAP;')
    && result.script.includes('if (left + width > vw - TIP_GAP) left = vw - width - TIP_GAP;')
    && result.script.includes("node.closest('.pdfdesk-host-menu') !== null")
    && result.script.includes("hoverTip.style.left = Math.round(left) + 'px'")
    && result.script.includes("hoverTip.style.top = Math.round(top) + 'px'"))
  ok('card actions are mapped from data-pdfdesk-action, only on button/a elements so the open-exercise card container stays out',
    result.script.includes("document.querySelectorAll('button[data-pdfdesk-action], a[data-pdfdesk-action]')")
    && !result.script.includes("querySelectorAll('[data-pdfdesk-action]')")
    && result.script.includes("walk: '用例子里的思路一步步写出这个条目的证明'")
    && result.script.includes("check: '就这个条目生成几道新习题检验理解'")
    && result.script.includes("'reload-card': '只重新生成这一张卡，不重跑整节'")
    && result.script.includes("'hide-block': '隐藏这一块，可在“全部”视图恢复'")
    && result.script.includes("'restore-block': '恢复显示这一块'")
    && result.script.includes("'answer-again': '重新生成这张卡的回答'")
    && result.script.includes("'exercise-solve': '选择题目让 AI 生成解答'")
    && result.script.includes("'generate-section': '发现并填充本节卡片（扫描本节定义并补写缺卡）'")
    && result.script.includes("'toggle-example-group'")
    && result.script.includes("'展开这一组全部例子' : '收起这一组全部例子'")
    && result.script.includes("'ext-math-figure-open': '在插图面板中打开这张插图'")
    && result.script.includes("'open-chat': '跳到这条回答在对话里的位置'"))
  ok('the script-created jump button, task card buttons and dynamic summary retry all carry data-tip',
    result.script.includes("jump.setAttribute('data-tip', '跳转到这条笔记对应的 PDF 原文')")
    && result.script.includes('data-tip="停止本次生成；已收下的草稿会保留"')
    && result.script.includes('data-tip="重试本次生成（有草稿时从已有草稿继续）"')
    && result.script.includes('data-tip="查看本次生成的阶段、思考与工具记录"')
    && result.script.includes("retry.setAttribute('data-tip', '重新发起上次的生成请求（沿用相同范围）')")
    && result.script.includes('applyActionTips();'))
  ok('the reader script itself parses after the tooltip and fold changes', (() => {
    try { new Function(result.script); return true } catch (error) { return String(error && error.message) }
  })() === true)
  ok('the reader script copies selected KaTeX as source LaTeX (inline $…$, display $$…$$)',
    result.script.includes("document.addEventListener('copy'")
    && result.script.includes("setData('text/plain', text)")
    && result.script.includes("getAttribute('data-pdfdesk-tex')")
    && result.script.includes(".katex-display, .pdfdesk-math-block, .pdfdesk-math-inline-display")
    && result.script.includes("out.push('$' + tex + '$')")
    && result.script.includes("$$' + tex + '$$"))
  ok('copy leaves ordinary text to the browser and only intercepts a selection containing math',
    result.script.includes("if (atoms.length === 0) return '';")
    && result.script.includes("if (text === '') return;")
    && result.script.includes('cut.setStartBefore(atoms[0].node)')
    && result.script.includes('cut.setEndAfter(last.node)')
    && result.script.includes("if (typeof event.preventDefault === 'function') event.preventDefault()"))

  ok('a captured summary click toggles its own details card explicitly instead of being swallowed',
    result.script.includes("var summary = title.tagName === 'SUMMARY' ? title : title.closest('summary');")
    && result.script.includes("var fold = summary === null ? null : summary.parentElement;")
    && result.script.includes("fold.tagName === 'DETAILS'")
    && result.script.includes("fold.classList.contains('pdfdesk-co')")
    && result.script.includes('event.preventDefault();')
    && result.script.includes('event.stopPropagation();')
    && result.script.includes('fold.open = fold.open !== true;')
    && !result.script.includes("title !== null && title.closest('.pdfdesk-co') !== null"))
  ok('buttons, links and the 全部展开 pill inside a summary are left to their own handlers and never fold the card',
    result.script.includes("if (target.closest('[data-pdfdesk-action], a[href^=\"#addr-\"]') !== null) return;")
    && result.script.includes('var jumpButton = target.closest(\'[data-reader-jump-card]\');')
    && result.script.includes('event.stopImmediatePropagation()'))
  ok('folded note cards get a short ::details-content height/opacity transition, guarded and reduced-motion safe',
    NOTE_READER_THEME_CSS.includes('@supports selector(::details-content)')
    && NOTE_READER_THEME_CSS.includes('interpolate-size: allow-keywords;')
    && NOTE_READER_THEME_CSS.includes('details.pdfdesk-co--details::details-content {')
    && NOTE_READER_THEME_CSS.includes('transition: height .16s ease, opacity .16s ease, content-visibility .16s allow-discrete;')
    && NOTE_READER_THEME_CSS.includes('details.pdfdesk-co--details[open]::details-content { height: auto; opacity: 1; }')
    && /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?details\.pdfdesk-co--details::details-content \{ transition: none !important; \}/u.test(NOTE_READER_THEME_CSS)
    && !NOTE_READER_THEME_CSS.includes('details.pdfdesk-toc::details-content')
    && !NOTE_READER_THEME_CSS.includes('pdfdesk-scaffold-fold::details-content'))
  ok('the tooltip is fixed above the menu, styled 12px/1.55 ink-on-paper with one shadow, no animation',
    NOTE_READER_THEME_CSS.includes('.pdfdesk-hover-tip {')
    && NOTE_READER_THEME_CSS.includes('position: fixed; z-index: 130;')
    && NOTE_READER_THEME_CSS.includes('max-width: min(280px, calc(100vw - 16px));')
    && NOTE_READER_THEME_CSS.includes('padding: 8px 10px;')
    && NOTE_READER_THEME_CSS.includes('border-radius: 8px;')
    && NOTE_READER_THEME_CSS.includes('font-size: 12px; font-weight: 500; line-height: 1.55;')
    && NOTE_READER_THEME_CSS.includes('background: #111c17; color: #f1f4e7;')
    && NOTE_READER_THEME_CSS.includes('box-shadow: 0 8px 20px rgba(6,15,11,.28);')
    && NOTE_READER_THEME_CSS.includes('.pdfdesk-hover-tip[hidden] { display: none !important; }')
    && NOTE_READER_THEME_CSS.includes('html[data-theme="dark"] .pdfdesk-hover-tip')
    && NOTE_READER_THEME_CSS.includes('pointer-events: none; user-select: none;')
    && NOTE_READER_THEME_CSS.includes('.pdfdesk-hover-tip { display: none !important; }')
    && !/\.pdfdesk-hover-tip \{[^}]*transition:/u.test(NOTE_READER_THEME_CSS))
}

/* ----------------------------------------------------- pure helpers -- */
{
  ok('no h2 means no reading shell', decorateNoteReader('<p>只有段落</p>', model) === null)
  ok('an empty body is left alone', decorateNoteReader('', model) === null)
  const groups = readerSubtoc([{ level: 1, label: 'A', anchor: 'a' }, { level: 2, label: 'a1', anchor: 'x' }, { level: 1, label: 'B', anchor: 'b' }])
  ok('TOC subtrees are grouped under their balanced level-1 anchors',
    groups.get('a')?.length === 1 && groups.get('a')[0].label === 'a1' && groups.get('b')?.length === 0)
  const evil = decorateNoteReader('<h2 id="a">&lt;img src=x onerror=1&gt;<script>x</script></h2><p>safe</p>', {
    cover: { totalCards: 1, sections: [{ number: '1', title: '<img src=x onerror=1>', count: 1, anchor: 'a' }] }, toc: [], sections: [],
  })
  ok('all directory labels are escaped', evil !== null
    && !evil.body.includes('<img src=x') && evil.body.includes('&lt;img src=x onerror=1&gt;'))
}

/* ------------------------------------------------- complete document -- */
{
  const markdown = '# 笔记\n\n## §1.1 甲\n\n正文甲。\n\n$$\n\\int_0^1 x\\,dx=\\frac12\n$$\n\n## §1.2 乙\n\n正文乙。\n'
  const probe = await renderMarkdownFragment(markdown)
  const anchors = [...probe.body.matchAll(/<h2 id="([^"]+)"/gu)].map(match => match[1])
  const reading = {
    cover: {
      totalCards: 2,
      sections: [
        { number: '1.1', title: '甲', count: 1, anchor: anchors[0] },
        { number: '1.2', title: '乙', count: 1, anchor: anchors[1] },
      ],
    },
    toc: [], sections: [],
  }
  const page = await renderMarkdownHtml(markdown, { note: true, noteReader: reading })
  ok('the complete page marks its article as having the reading shell',
    page.includes('<article class="pdfdesk-doc pdfdesk-note pdfdesk-has-reader">'))
  ok('the complete page carries the wrapped sections, scoped CSS and fixed reading script',
    page.includes('data-pdfdesk-reader') && page.includes('class="pdfdesk-reading-section is-current"')
    && page.includes(NOTE_READER_CSS) && page.includes(NOTE_READER_SCRIPT)
    && (page.match(/<script>/gu) ?? []).length === 2)
  ok('existing KaTeX math in the wrapped section still renders as before',
    page.includes('class="katex') && page.includes('katex-display'))
  const plain = await renderMarkdownHtml(markdown, { note: true })
  ok('a caller without noteReader keeps the old article and no reader assets',
    plain.includes('<article class="pdfdesk-doc pdfdesk-note">')
    && !plain.includes('pdfdesk-has-reader') && !plain.includes('data-pdfdesk-reader')
    && !plain.includes('pdfdesk-reader-bar'))
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`NOTE-READER FAILED (${failures})`)
  process.exit(1)
}
console.log('note-reader ok')
