/**
 * The saved note page's chapter home (2026-12-17).
 *
 *   node test/note-cover.test.mjs
 *
 * Pure Node: the projection reads real cards, counts them with the same
 * placement rules as the document, and renderNoteCover turns only those real
 * fields into the approved 「字即图」 poster. The checks freeze: cards (not
 * blocks) are the unit 「张卡片」, hidden/deleted cards follow the view, step
 * cards never count, no-name/no-formula chapters omit those blocks, a formula
 * is the first complete display $$…$$ of a non-pruned guide-card, the title is
 * split from its printed chapter marker, the cover is inserted before the
 * article, and print hides it.
 *
 * @module dsh-pdf-workbench/test/note-cover
 */
import { EMPTY_NOTE_MARKDOWN, projectNoteDocument } from '../src/host/note-projection.js'
import { buildNoteIndex } from '../src/host/note-cards.js'
import { NOTE_COVER_CSS, renderNoteCover, splitChapterTitle, wallFont } from '../src/host/note-cover.js'
import { NOTE_READER_THEME_CSS } from '../src/host/note-reader-theme.js'
import { renderMarkdownHtml } from '../src/host/html-render.js'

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

const SOURCE = {
  format: 1,
  version: 1,
  book: 'book',
  code: 'c01',
  provider: 'text',
  updatedAt: 1,
  sections: [
    { id: 's-p1-1', number: '', title: '第一章 示例章', page: 1, order: 0 },
    { id: 's-1', number: '1.1', title: '第一节', page: 1, order: 1 },
    { id: 's-2', number: '1.2', title: '第二节', page: 3, order: 2 },
    { id: 's-3', number: '1.3', title: '空节', page: 5, order: 3 },
  ],
  theorems: [
    { id: 'thm-thm-1', kind: 'thm', number: '1.1.1', title: '甲定理', page: 1, pageEnd: 1, statement: '原文甲。', proofId: 'proof-thm-1' },
    { id: 'thm-ex-2', kind: 'ex', number: '1.2.1', title: '例子乙', page: 3, pageEnd: 3, statement: '原文乙。', proofId: '' },
    { id: 'thm-exr-3', kind: 'exr', number: '1.3.1', title: '习题', page: 5, pageEnd: 5, statement: '', proofId: '' },
  ],
  proofs: [{ id: 'proof-thm-1', theoremId: 'thm-thm-1', steps: [{ n: 1, page: 1, text: '第一步' }] }],
  figures: [],
  tables: [],
}
const stepAddress = [...buildNoteIndex(SOURCE).byAddress].find(([, entry]) => entry.family === 'step')?.[0] ?? ''

let blockSeq = 0
const card = (address, kind, blocks, extra = {}) => ({
  id: `card-${address}-${blockSeq + 1}`,
  address,
  kind,
  blocks: blocks.map(block => ({ id: `blk-${++blockSeq}`, ...block })),
  hidden: false,
  deletedAt: null,
  ...extra,
})

const cards = [
  // Deliberately first: a pruned card must never be promoted to the cover,
  // although the full view still counts it as a rendered card.
  card('thm-ex-2', 'example', [
    { type: 'guide-card', text: '隐藏正文 $$z=0$$', fields: { name: '隐藏的名字' } },
  ], { hidden: true }),
  card('thm-thm-1', 'theorem', [
    { type: 'guide-card', text: '先给行内式 $x$。\n$$\na^2+b^2=c^2\n$$\n后文。', fields: { name: '甲的关键式' } },
    { type: 'guide-gap', text: '同一张卡的第二个块不另算一张。' },
  ]),
  card('s-1', 'guide', [
    { type: 'guide-card', text: '节上的一张卡。', fields: { name: '节卡' } },
  ]),
  card('proof-thm-1', 'theorem', [
    { type: 'guide-card', text: '证明地址上的卡也归甲定理所在节。', fields: { name: '证明卡' } },
  ]),
  card('thm-ex-2', 'example', [
    { type: 'guide-card', text: '这里只有行内式 $y$，不能充当独立公式。', fields: { name: '第二个短名' } },
  ]),
  card(stepAddress, 'theorem', [
    { type: 'guide-card', text: '步骤卡不应出现在笔记页面。', fields: { name: '步卡' } },
  ]),
]
const notebook = { format: 1, version: 1, book: 'book', code: 'c01', updatedAt: 1, cards }

/* ------------------------------------------------- projection: counts -- */
{
  const full = projectNoteDocument(notebook, SOURCE, { view: 'full', skeleton: true })
  same('a chapter cover is part of the projection', full.cover !== null && typeof full.cover === 'object', true)
  same('full counts renderable cards, one per card not per block; steps never count',
    full.cover.totalCards, 5)
  same('section counts use the same theorem/proof/section placement as the document',
    full.cover.sections.map(section => [section.number, section.title, section.count]), [
      ['1.1', '第一节', 3],
      ['1.2', '第二节', 2],
      ['1.3', '空节', 0],
    ])
  ok('every cover row carries the heading slug the document rendered',
    full.cover.sections.every(section => full.sections.some(item => item.anchor === section.anchor)))
  ok('the unnumbered chapter-title section with no cards repeats neither hero nor index',
    !full.cover.sections.some(section => section.title === '第一章 示例章'))
  same('keywords are real, unique guide-card short names; pruned cards are skipped',
    full.cover.keywords, ['甲的关键式', '节卡', '证明卡', '第二个短名'])
  same('the key formula is the first full display $$…$$ in a non-pruned card',
    full.cover.formula, { tex: 'a^2+b^2=c^2', name: '甲的关键式', source: '定理 1.1.1 甲定理' })

  const polished = projectNoteDocument(notebook, SOURCE, { view: 'polished', skeleton: true })
  same('polished drops a whole pruned card from the count',
    polished.cover.totalCards, 4)
  same('polished drops the pruned card from its section count',
    polished.cover.sections.map(section => section.count), [3, 1, 0])
  same('polished keeps the same real keyword and formula', [polished.cover.keywords, polished.cover.formula],
    [full.cover.keywords, full.cover.formula])

  const emptySkeleton = projectNoteDocument({ format: 1, cards: [] }, SOURCE, { view: 'full', skeleton: true })
  ok('an unwritten chapter keeps the existing skeleton in Markdown', emptySkeleton.markdown !== EMPTY_NOTE_MARKDOWN)
  same('an unwritten chapter has zero cards; numbered sections still list as zero', [
    emptySkeleton.cover.totalCards, emptySkeleton.cover.sections.map(section => section.count),
  ], [0, [0, 0, 0]])
  const fixedEmpty = projectNoteDocument({ format: 1, cards: [] }, SOURCE, { view: 'full' })
  same('the fixed empty state has no chapter cover', fixedEmpty.cover, null)
}

/* -------------------------------------------------- cover: real fields -- */
{
  const full = projectNoteDocument(notebook, SOURCE, { view: 'full', skeleton: true })
  const result = await renderNoteCover({ book: '数学分析', code: 'c01', chapterTitle: '第一章 示例章', cover: full.cover })
  const html = result.html
  ok('the rendered cover carries the title, chapter marker and book as separate real labels',
    html.includes('class="pdfdesk-ww-title"') && html.includes('>示例章</h1>')
    && html.includes('数学分析 · 第一章') && !html.includes('>第一章 示例章</h1>'), html.slice(0, 700))
  ok('the top strip and facts use the approved clear units',
    html.includes('<b>3</b> 个小节<span>·</span><b>5</b> 张卡片')
    && html.includes('<b>3</b> 个小节</span>') && html.includes('<b>5</b> 张卡片</span>'))
  ok('the home header carries a hidden overflow trigger and the one shared host menu after the cover',
    html.includes('class="pdfdesk-ww-menu-toggle" data-reader-menu-toggle aria-haspopup="dialog"')
    && html.includes('aria-label="笔记操作" title="笔记操作" hidden>⋯</button>')
    && html.includes('data-reader-host-menu')
    && html.indexOf('data-reader-host-menu') > html.lastIndexOf('</section>')
    && html.includes('data-reader-menu-action="fill-empty"')
    && html.includes('data-reader-menu-action="delete"')
    && !html.includes('data-reader-menu-action="organize"')
    && !html.includes('data-reader-menu-action="rebuild"')
    && html.includes('data-reader-view="full"'))
  ok('the cover trigger uses the cover palette and the menu is hidden by default',
    NOTE_READER_THEME_CSS.includes('.pdfdesk-ww-top .pdfdesk-ww-menu-toggle { display: inline-flex;')
    && NOTE_READER_THEME_CSS.includes('.pdfdesk-ww-top .pdfdesk-ww-menu-toggle:hover { background: var(--ww-hover-bg);')
    && NOTE_READER_THEME_CSS.includes('.pdfdesk-ww-menu-toggle[hidden]'))
  ok('the cover trigger and every section index link carry a hover explanation, and the shared menu keeps its data-tips',
    html.includes('data-tip="打开笔记操作菜单：视图、图库、打印和管理" aria-label="笔记操作"')
    && html.includes('<a data-tip="进入本节阅读" class="pdfdesk-ww-sec')
    && (html.match(/data-tip="进入本节阅读"/gu) ?? []).length === full.cover.sections.length
    && html.includes('data-tip="打开本章插图图库，集中查看插图"')
    && html.includes('data-tip="打印当前笔记（按节也会展开全部小节）"')
    && html.includes('data-tip="显示整章笔记，包括被隐藏或删除的卡片"')
    && html.includes('data-tip="删除本章全部导读笔记卡片（答疑、习题等保留），不可撤销"'))
  ok('each section row carries a real count in 张卡片 and a working in-page link',
    full.cover.sections.every(section => html.includes(`href="#${section.anchor}"`)
      && html.includes(`<b>${section.count}</b> 张卡片</span>`))
    && html.includes('aria-label="进入 §1.1 第一节，3 张卡片"'))
  ok('the facts row shows the real short names under 关键词',
    html.includes('class="pdfdesk-ww-keywords"') && html.includes('甲的关键式 / 节卡 / 证明卡 / 第二个短名'))
  ok('a real key formula is rendered through the existing KaTeX pipeline with real provenance',
    html.includes('class="pdfdesk-ww-keyblock"') && html.includes('class="katex')
    && html.includes('关键式') && html.includes('甲的关键式 · 定理 1.1.1 甲定理')
    && !html.includes('class="katex-error"'))
  ok('the cover never invents a summary sentence',
    !html.includes('pdfdesk-ww-note') && !html.includes('本章共'))
  ok('the light palette is the scoped default and the chosen dark 松墨续页 is its override',
    result.css.includes('--ww-bg: #edf0df') && result.css.includes('--ww-bg: #101a15')
    && result.css.includes('html[data-theme="dark"] .pdfdesk-ww')
    && result.css.includes('--ww-wall-a: #587565') && result.css.includes('--ww-accent: #dce9a0')
    && result.css.includes('text-shadow: .016em .02em 0 var(--ww-sh1), .032em .04em 0 var(--ww-sh2);')
    && result.css.includes('--ww-math-shadow: none;') && !result.css.includes('.pdfdesk-doc {'))
  ok('the wall has eight bands, geometric each chapter, and all sections in the index',
    (html.match(/class="pdfdesk-ww-band"/gu) ?? []).length === 8
    && (html.match(/class="pdfdesk-ww-sec(?: |")/gu) ?? []).length === 3
    && html.includes('style="--ww-off:'))
  ok('print hides the whole cover', /@media print \{\s*\.pdfdesk-ww \{ display: none !important; \}/u.test(result.css))
  ok('the first screen is always one locked viewport high: no short-window auto height or visible overflow',
    result.css.includes('height: 100vh; max-height: 100vh; min-height: 0;')
    && !result.css.includes('height: auto; min-height: 100vh; overflow: visible;'))
  ok('the cover stylesheet is scoped to the cover class and never changes the note article',
    NOTE_COVER_CSS.includes('.pdfdesk-ww-title') && NOTE_COVER_CSS.includes('.pdfdesk-ww ~ .pdfdesk-doc h2[id]'))
  ok('a section jump leaves breathing room under the viewport edge', result.css.includes('scroll-margin-top: 16px'))

  const page = await renderMarkdownHtml(full.markdown, {
    title: '数学分析 · 第一章 示例章 · 笔记',
    callouts: full.callouts,
    tocEntries: full.toc,
    sectionActions: full.sections,
    note: true,
    bridge: true,
    coverHtml: result.html,
    coverCss: result.css,
  })
  const coverAt = page.indexOf('<section class="pdfdesk-ww"')
  const articleAt = page.indexOf('<article class="pdfdesk-doc pdfdesk-note"')
  ok('the complete saved page places the cover before the existing article',
    coverAt > 0 && articleAt > coverAt, { coverAt, articleAt })
  ok('the embedded cover formula brings the KaTeX rules scoped to the cover (real KaTeX fonts, not the poster sans)',
    page.includes('class="katex') && page.includes('KaTeX_Main')
    && /\.pdfdesk-ww \.katex\s*\{\s*font:\s*normal 1\.21em KaTeX_Main/u.test(page)
    && result.css.includes('.pdfdesk-ww-math .katex { font-size: 1em; line-height: 1.2; }'))
  ok('the cover stylesheet is appended inside the document style only when passed',
    page.includes(NOTE_COVER_CSS) && !page.slice(articleAt).includes('<section class="pdfdesk-ww"'))

  const plain = await renderMarkdownHtml(full.markdown, { note: true, tocEntries: full.toc })
  ok('a page not handed the cover keeps no cover markup or cover stylesheet',
    !plain.includes('<section class="pdfdesk-ww"') && !plain.includes('--ww-wall-a'))
}

/* ------------------------------------------------------- absent fields -- */
{
  const bareSource = {
    sections: [{ id: 's-1', number: '1', title: '唯一节', page: 1, order: 0 }],
    theorems: [{ id: 'thm-thm-1', kind: 'thm', number: '1.1', title: '定理甲', page: 1, statement: '', proofId: '' }],
    proofs: [], figures: [], tables: [],
  }
  const bareNotebook = {
    format: 1, cards: [card('thm-thm-1', 'theorem', [
      { type: 'guide-card', text: '只有行内式 $x$，没有独立公式，也没有短名。', fields: {} },
    ])],
  }
  const bare = projectNoteDocument(bareNotebook, bareSource, { view: 'full', skeleton: true })
  same('no short names means an empty keyword list; no display formula means no formula',
    [bare.cover.keywords, bare.cover.formula], [[], null])
  const result = await renderNoteCover({ book: '书', code: 'c01', chapterTitle: '第一章 无名', cover: bare.cover })
  ok('the cover still renders its real title and count, but omits both absent blocks',
    result.html.includes('class="pdfdesk-ww-title"') && result.html.includes('<b>1</b> 张卡片')
    && !result.html.includes('pdfdesk-ww-keywords') && !result.html.includes('pdfdesk-ww-keyblock')
    && !result.html.includes('关键式') && !result.html.includes('关键词'))

  const zero = projectNoteDocument({ format: 1, cards: [] }, SOURCE, { view: 'full', skeleton: true })
  const zeroCover = await renderNoteCover({ book: '数学分析', code: 'c01', chapterTitle: '第一章 示例章', cover: zero.cover })
  ok('an unwritten chapter with real sections gets the new first screen, with a real zero-card count',
    zeroCover.html.includes('class="pdfdesk-ww-title"') && zeroCover.html.includes('<b>0</b> 张卡片')
    && zeroCover.html.includes('>示例章<') && zeroCover.html.includes('data-reader-goto=')
    && zeroCover.html.includes('<b>3</b> 个小节') && !zeroCover.html.includes('关键式'))
  const empty = await renderNoteCover({ book: '书', code: 'c01', chapterTitle: '第一章 无名', cover: { totalCards: 0, sections: [], keywords: [], formula: null } })
  same('an empty cover yields nothing for the route to inject', [empty.html, empty.css], ['', ''])
  const missing = await renderNoteCover({ book: '书', code: 'c01', chapterTitle: '第一章 无名', cover: null })
  same('a missing projection yields nothing', [missing.html, missing.css], ['', ''])
}

/* -------------------------------------------------------- pure helpers -- */
{
  same('Chinese chapter marker is split from its title', splitChapterTitle('第十七章 含参变量的积分'),
    { chapterNo: '第十七章', title: '含参变量的积分' })
  same('an already clean title stays as the title', splitChapterTitle('拓扑学'), { chapterNo: '', title: '拓扑学' })
  same('an English chapter marker is split too', splitChapterTitle('Chapter 4: Fields'), { chapterNo: 'Chapter 4', title: 'Fields' })
  ok('title size is a formula of title length and viewport, not a chapter id',
    wallFont('域的扩张').includes('vw') && wallFont('域的扩张').includes('vh')
    && wallFont('含参变量的积分') !== wallFont('域的扩张')
    && wallFont('一二三四五六七八九十一二三四五六七八九十') !== wallFont('含参变量的积分'))
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`NOTE-COVER FAILED (${failures})`)
  process.exit(1)
}
console.log('note-cover ok')
