/**
 * Math in note titles + OCR number stars (2026-12-17).
 *
 *   node test/note-title-math.test.mjs
 *
 * Source/OCR titles keep bare Unicode math (φ_t, φ(t,t0,x0), δ, Orb(x0)); a
 * few already carry TeX. Merely wrapping the bare string in `$…$` is not
 * enough — `x0`/`t0` must become real subscripts, Greek letters must become
 * commands, and multi-letter function names must be upright operators. All
 * title surfaces (card headline, TOC, cover index, reader directory,
 * next-section link) render that TeX with KaTeX, and source records are never
 * rewritten. OCR theorem numbers can also carry a trailing `**` (`5.2**`), which
 * must leave every display layer while a single `*` exercise number and a TeX
 * superscript (`$^{*}$6.3.3`) stay as written.
 */
import { renderMarkdownHtml, renderTocLabel } from '../src/host/html-render.js'
import { renderNoteCover } from '../src/host/note-cover.js'
import { buildNoteIndex, noteCardTitle, stripTitleNumberStars } from '../src/host/note-cards.js'
import { ensureTitleMathDelimiters, projectNoteDocument } from '../src/host/note-projection.js'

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

/* ------------------------------------------ bare math → real TeX ---------- */
{
  const cases = [
    ['解函数φ(t,t0,x0)', '解函数$\\varphi(t,t_0,x_0)$'],
    ['φ(t,x0)', '$\\varphi(t,x_0)$'],
    ['φ_t', '$\\varphi_t$'],
    ['过点x0的轨线Orb(x0)', '过点$x_0$的轨线$\\operatorname{Orb}(x_0)$'],
    ['过点 x0 的轨线 Orb(x0)', '过点 $x_0$ 的轨线 $\\operatorname{Orb}(x_0)$'],
    ['Φ_n(x)', '$\\Phi_n(x)$'],
    ['δ型函数族', '$\\delta$型函数族'],
    ['阶跃函数导数为δ', '阶跃函数导数为$\\delta$'],
    ['δ*', '$\\delta^{*}$'],
    ['δ*型函数族', '$\\delta^{*}$型函数族'],
    ['δ^*', '$\\delta^*$'],
    ['x12', '$x_{12}$'],
    ['t0', '$t_0$'],
    ['φ(t, t0, x0)', '$\\varphi(t, t_0, x_0)$'],
    ['sin(x)', '$\\operatorname{sin}(x)$'],
    ['x_1^2', '$x_1^2$'],
    ['x^{n+1}', '$x^{n+1}$'],
    ['Orb_2(x0)', '$\\operatorname{Orb}_2(x_0)$'],
    ['δφ', '$\\delta\\varphi$'],
    ['动力系统（流）', '动力系统（流）'],
  ]
  for (const [input, wanted] of cases) {
    const got = ensureTitleMathDelimiters(input)
    ok(`bare math becomes TeX: ${input}`, got === wanted, { got, wanted })
    ok(`normalized title is idempotent: ${input}`, ensureTitleMathDelimiters(got) === got, ensureTitleMathDelimiters(got))
  }
  ok('already-delimited math and fullwidth punctuation are not touched',
    ensureTitleMathDelimiters('空间 $\\mathcal{D}$ 和 $\\mathcal{D}\'$') === '空间 $\\mathcal{D}$ 和 $\\mathcal{D}\'$'
    && ensureTitleMathDelimiters('Decomposition of \\( C[G] \\)') === 'Decomposition of \\( C[G] \\)'
    && ensureTitleMathDelimiters('$^{*}$6.3.3 一个例子——摆方程') === '$^{*}$6.3.3 一个例子——摆方程'
    && ensureTitleMathDelimiters('$A^{**}$ 与 $x_0$') === '$A^{**}$ 与 $x_0$')
  ok('strictly-delimited math is not re-normalized even when it contains bare-looking TeX',
    ensureTitleMathDelimiters('显式 $x0 + Orb(x0)$ 保持原样') === '显式 $x0 + Orb(x0)$ 保持原样')
}

/* --------------------------------------------------- number-star cleanup -- */
{
  const cases = [
    ['定理 5.2**', '定理 5.2'],
    ['定理 5.2** Picard 序列有界', '定理 5.2 Picard 序列有界'],
    ['定理 3** 阿贝尔-狄利克雷检验法', '定理 3 阿贝尔-狄利克雷检验法'],
    ['例 1**', '例 1'],
    ['5.2***', '5.2'],
    ['习题 6*', '习题 6*'],
    ['$^{*}$6.3.3 一个例子——摆方程', '$^{*}$6.3.3 一个例子——摆方程'],
    ['$A^{**}$', '$A^{**}$'],
    ['5.2**n', '5.2**n'],
  ]
  for (const [input, wanted] of cases) {
    const got = stripTitleNumberStars(input)
    ok(`number-star cleanup: ${input}`, got === wanted, { got, wanted })
    ok(`number-star cleanup is idempotent: ${input}`, stripTitleNumberStars(got) === got, stripTitleNumberStars(got))
  }
  ok('the title normalizer drops OCR number stars outside math but keeps TeX superscripts',
    ensureTitleMathDelimiters('定理 5.2** Picard 序列有界') === '定理 5.2 Picard 序列有界'
    && ensureTitleMathDelimiters('$^{*}$6.3.3 一个例子——摆方程') === '$^{*}$6.3.3 一个例子——摆方程'
    && ensureTitleMathDelimiters('习题 6*') === '习题 6*')
}

/* --------------------------------------------------- projection titles -- */
const source = {
  format: 1, version: 1, book: '书', code: 'c01', provider: 'text', updatedAt: 1, parserVersion: 1,
  sections: [
    { id: 's-1', number: '1', title: '解函数φ(t,t0,x0)', page: 1, order: 0 },
    { id: 's-2', number: '2', title: '与傅里叶$^{\\text{①}}$级数', page: 2, order: 1 },
    { id: 's-3', number: '3', title: 'Decomposition of \\( C[G] \\)', page: 3, order: 2 },
    { id: 's-4', number: '', title: '$^{*}$6.3.3 一个例子——摆方程', page: 4, order: 3 },
  ],
  theorems: [
    { id: 'thm-def-1', kind: 'def', number: '1', title: 'φ_t', page: 1, pageEnd: 1, statement: '定义正文。', proofId: '' },
    { id: 'thm-def-2', kind: 'def', number: '', title: '过点x0的轨线Orb(x0)', page: 2, pageEnd: 2, statement: '定义正文。', proofId: '' },
    { id: 'thm-def-3', kind: 'def', number: '', title: 'Φ_n(x)', page: 3, pageEnd: 3, statement: '定义正文。', proofId: '' },
    { id: 'thm-def-4', kind: 'def', number: '', title: 'δ型函数族', page: 4, pageEnd: 4, statement: '定义正文。', proofId: '' },
  ],
  proofs: [], figures: [], tables: [],
}
const notebook = {
  format: 1, version: 1, book: '书', code: 'c01', updatedAt: 1, prune: [],
  cards: [
    {
      id: 'card-s-1', address: 's-1', kind: 'guide', hidden: false, deletedAt: null,
      blocks: [{ id: 'blk-1', type: 'guide-card', text: '$φ(t,t0,x0)$ 满足初值条件。', fields: { name: '解函数φ(t,t0,x0)' }, createdAt: 1 }],
    },
    {
      id: 'card-thm-def-1', address: 'thm-def-1', kind: 'definition', hidden: false, deletedAt: null,
      blocks: [{ id: 'blk-2', type: 'guide-card', text: '记 $φ_t$。', fields: { name: '单参数变换族φ_t' }, createdAt: 1 }],
    },
    {
      id: 'card-thm-def-2', address: 'thm-def-2', kind: 'definition', hidden: false, deletedAt: null,
      blocks: [{ id: 'blk-3', type: 'guide-card', text: '轨线定义。', fields: { name: '过定点的轨线' }, createdAt: 1 }],
    },
    {
      id: 'card-thm-def-3', address: 'thm-def-3', kind: 'definition', hidden: false, deletedAt: null,
      blocks: [{ id: 'blk-4', type: 'guide-card', text: '分圆多项式。', fields: { name: 'Φ_n(x)' }, createdAt: 1 }],
    },
    {
      id: 'card-thm-def-4', address: 'thm-def-4', kind: 'definition', hidden: false, deletedAt: null,
      blocks: [{ id: 'blk-5', type: 'guide-card', text: 'δ 型函数族。', fields: { name: 'δ型函数族' }, createdAt: 1 }],
    },
  ],
}
const projected = projectNoteDocument(notebook, source, { view: 'full', skeleton: true })
ok('projection turns bare source titles and card names into TeX without touching the source',
  projected.markdown.includes('## §1 解函数$\\varphi(t,t_0,x_0)$')
  && projected.markdown.includes('单参数变换族$\\varphi_t$')
  && projected.markdown.includes('定义 1 $\\varphi_t$ 单参数变换族$\\varphi_t$ · 第 1 页')
  && projected.markdown.includes('> [!定义] 定义 过点$x_0$的轨线$\\operatorname{Orb}(x_0)$ 过定点的轨线 · 第 2 页')
  && projected.markdown.includes('> [!定义] 定义 $\\Phi_n(x)$ · 第 3 页')
  && projected.markdown.includes('> [!定义] 定义 $\\delta$型函数族 · 第 4 页')
  && source.sections[0].title === '解函数φ(t,t0,x0)'
  && source.theorems[1].title === '过点x0的轨线Orb(x0)',
  projected.markdown.slice(0, 1800))
ok('projection leaves existing TeX titles intact and keeps the legal $^{*}$ section title',
  projected.markdown.includes('## §3 Decomposition of \\( C[G] \\)')
  && projected.markdown.includes('## $^{*}$6.3.3 一个例子——摆方程')
  && projected.markdown.includes('> [!说明] §1 解函数$\\varphi(t,t_0,x_0)$ · 第 1 页'),
  projected.markdown.slice(0, 1800))

/* ----------------------------------------------------- rendered titles -- */
{
  const cover = await renderNoteCover({
    book: '书', code: 'c01', chapterTitle: '第一章 解函数$\\varphi(t,t_0,x_0)$', cover: projected.cover,
  })
  ok('cover title, section index and keywords render math with KaTeX, with no literal delimiters',
    cover.html.includes('class="katex"')
    && /<h1 class="pdfdesk-ww-title"[^>]*>解函数<span class="katex">/u.test(cover.html)
    && cover.html.includes('与傅里叶<span class="katex">')
    && cover.html.includes('Decomposition of <span class="katex">')
    && cover.html.includes('6.3.3 一个例子——摆方程')
    && /<span class="pdfdesk-ww-sec-title">解函数<span class="katex">/u.test(cover.html)
    && /<span class="pdfdesk-ww-keywords">.*?<span class="katex">/u.test(cover.html)
    && !cover.html.includes('\\( C[G] \\)')
    && !cover.html.includes('$^{\\text{①}}$'), cover.html.slice(0, 1400))
  const html = await renderMarkdownHtml(projected.markdown, {
    title: '笔记',
    callouts: projected.callouts,
    tocEntries: projected.toc,
    sectionActions: projected.sections,
    note: true,
    bridge: true,
    coverHtml: cover.html,
    coverCss: cover.css,
    noteReader: { cover: projected.cover, toc: projected.toc, sections: projected.sections },
  })
  ok('the saved page scopes KaTeX into the cover as well as the body, resets title tracking and inlines fonts',
    (() => {
      const css = html.slice(0, html.indexOf('</style>'))
      const coverAt = html.indexOf('id="pdfdesk-cover"')
      const coverPart = coverAt < 0 ? '' : html.slice(coverAt, html.indexOf('</section>', coverAt))
      return css.includes('.pdfdesk-doc .katex { font-size: 1em; line-height: 1.2; letter-spacing: normal; text-shadow: none; }')
        && css.includes('.pdfdesk-ww .katex { letter-spacing: normal; text-shadow: none; }')
        && (css.match(/\.pdfdesk-ww \.katex/gu) ?? []).length >= 10
        && css.includes('.pdfdesk-ww .katex-display')
        && html.includes('@font-face{font-family:"KaTeX_Main"')
        && html.includes('data:font/woff2;base64,')
        && coverPart.includes('class="katex"')
        && coverPart.includes('msupsub')
        && coverPart.includes('<span class="pdfdesk-ww-sec-title">解函数<span class="katex">')
        && !coverPart.includes('$\\varphi')
        && !html.includes('class="katex-error"')
    })(),
    (() => {
      const css = html.slice(0, html.indexOf('</style>'))
      return {
        override: css.includes('.pdfdesk-ww .katex { letter-spacing: normal; text-shadow: none; }'),
        bodyOverride: css.includes('.pdfdesk-doc .katex { font-size: 1em; line-height: 1.2; letter-spacing: normal; text-shadow: none; }'),
        wwRuleCount: (css.match(/\.pdfdesk-ww \.katex/gu) ?? []).length,
        fonts: (html.match(/@font-face\{font-family:"([^"]+)"/gu) ?? []).length,
        hasDataFont: html.includes('data:font/woff2;base64,'),
        hasError: html.includes('class="katex-error"'),
      }
    })())
  ok('explicit TOC labels render their math', html.includes('class="pdfdesk-toc"')
    && !/>§[^<]*\\\(/.test(html) && !/>[^<]*\$\\mathcal/.test(html))
  ok('reader directory, next-section link and card titles contain KaTeX and no raw math delimiters',
    /<span class="pdfdesk-reader-nav-name">解函数<span class="katex">/u.test(html)
    && /<span class="pdfdesk-reader-nav-name">Decomposition of <span class="katex">/u.test(html)
    && /<span class="pdfdesk-reading-next-label">下一节 <strong>2 与傅里叶<span class="katex">/u.test(html)
    && /<p class="pdfdesk-co-title">定义 1 <span class="katex">/u.test(html)
    && html.includes('pdfdesk-reading-next'),
    {
      navA: html.includes('<span class="pdfdesk-reader-nav-name">解函数<span class="katex">'),
      navB: html.includes('<span class="pdfdesk-reader-nav-name">Decomposition of <span class="katex">'),
      next: /<span class="pdfdesk-reading-next-label">下一节 <strong>2 与傅里叶<span class="katex">/u.test(html),
      co: /<p class="pdfdesk-co-title">定义 1 <span class="katex">/u.test(html),
      snippet: (() => { const at = html.indexOf('pdfdesk-reader-nav-name">'); return html.slice(at - 20, at + 700) })(),
    })
  ok('Orb in a rendered title is an upright operator, not italic variables',
    html.includes('<span class="mop"><span class="mord mathrm">Orb</span></span><span class="mopen">(</span>')
    && !html.includes('<span class="mord mathnormal">O</span><span class="mord mathnormal">r</span><span class="mord mathnormal">b</span>'),
    (() => { const at = html.indexOf('mord mathrm">Orb'); return html.slice(Math.max(0, at - 180), at + 320) })())
  ok('the Orb and φ(t,t0,x0) titles have real subscript markup (msupsub), not literal digits',
    (() => {
      const orb = renderTocLabel('过点$x_0$的轨线$\\operatorname{Orb}(x_0)$')
      const phi = renderTocLabel('$\\varphi(t,t_0,x_0)$')
      const orbRun = /<span class="mop"><span class="mord mathrm">Orb<\/span><\/span><span class="mopen">\(<\/span><span class="mord"><span class="mord mathnormal">x<\/span><span class="msupsub">/u.test(orb)
      const phiRun = (phi.match(/msupsub/gu) ?? []).length === 2 && phi.includes('mord mathnormal">φ')
      return orbRun && (orb.match(/msupsub/gu) ?? []).length === 2 && phiRun
    })(),
    {
      orb: renderTocLabel('过点$x_0$的轨线$\\operatorname{Orb}(x_0)$').slice(0, 700),
      phi: renderTocLabel('$\\varphi(t,t_0,x_0)$').slice(0, 700),
    })
  ok('renderTocLabel keeps plain text escaped and only honours paired math',
    renderTocLabel('<img src=x onerror=1> $x$').startsWith('&lt;img src=x onerror=1&gt; <span class="katex">')
    && renderTocLabel('unclosed $x') === 'unclosed $x',
  [renderTocLabel('<img src=x onerror=1> $x$').slice(0, 120), renderTocLabel('unclosed $x')])
}

/* ------------------------------------------ real c05 shape: number stars -- */
{
  const c05Source = {
    format: 1, version: 1, book: '袁荣常微分方程', code: 'c05', provider: 'text', updatedAt: 1, parserVersion: 1,
    sections: [
      { id: 's-5.1', number: '5.1', title: 'Picard存在和唯一性定理', page: 1, order: 0 },
      { id: 's-p36-1', number: '', title: '$^{*}$6.3.3 一个例子——摆方程', page: 3, order: 1 },
    ],
    theorems: [
      { id: 'thm-thm-5.2xx', kind: 'thm', number: '5.2**', title: '', page: 1, pageEnd: 1, statement: 'Picard 迭代序列有界。', proofId: '' },
      { id: 'thm-thm-5.4xx', kind: 'thm', number: '5.4**', title: '', page: 1, pageEnd: 1, statement: '极限是积分方程解。', proofId: '' },
      { id: 'thm-thm-5.10xx', kind: 'thm', number: '5.10**', title: '', page: 2, pageEnd: 2, statement: 'C-判别式。', proofId: '' },
      { id: 'thm-cor-5.5xx', kind: 'cor', number: '5.5**', title: '', page: 2, pageEnd: 2, statement: '对初值连续与拉直。', proofId: '' },
      { id: 'thm-exr-6x', kind: 'exr', number: '6*', title: '', page: 2, pageEnd: 2, statement: '习题。', proofId: '' },
    ],
    proofs: [], figures: [], tables: [],
  }
  const c05Notebook = {
    format: 1, version: 1, book: '袁荣常微分方程', code: 'c05', updatedAt: 1, prune: [],
    cards: [
      {
        id: 'card-thm-thm-5.2xx', address: 'thm-thm-5.2xx', kind: 'theorem', hidden: false, deletedAt: null,
        title: '定理 5.2**',
        blocks: [{ id: 'blk-1', type: 'guide-card', text: 'Picard 迭代序列有界。', fields: { name: 'Picard 序列有界' }, createdAt: 1 }],
      },
      {
        id: 'card-thm-thm-5.4xx', address: 'thm-thm-5.4xx', kind: 'theorem', hidden: false, deletedAt: null,
        title: '定理 5.4** 极限是积分方程解',
        blocks: [{ id: 'blk-2', type: 'guide-card', text: '极限是积分方程解。', fields: { name: '极限是积分方程解' }, createdAt: 1 }],
      },
      {
        id: 'card-thm-thm-5.10xx', address: 'thm-thm-5.10xx', kind: 'theorem', hidden: false, deletedAt: null,
        title: '定理 5.10**',
        blocks: [{ id: 'blk-3', type: 'guide-card', text: 'C-判别式。', fields: { name: 'C-判别式' }, createdAt: 1 }],
      },
      {
        id: 'card-thm-cor-5.5xx', address: 'thm-cor-5.5xx', kind: 'theorem', hidden: false, deletedAt: null,
        title: '推论 5.5**',
        blocks: [{ id: 'blk-4', type: 'guide-card', text: '对初值连续与拉直。', fields: { name: '对初值连续与拉直' }, createdAt: 1 }],
      },
      {
        id: 'card-extra-9', address: 'extra-9', kind: 'guide', hidden: false, deletedAt: null,
        title: '补充 7.1** 说明',
        blocks: [{ id: 'blk-5', type: 'guide-card', text: '未归类说明。', createdAt: 1 }],
      },
    ],
  }
  // The source and the stored notebook keep their raw `**` bytes: only the
  // printed label is cleaned, never disk data.
  const index = buildNoteIndex(c05Source)
  ok('noteCardTitle / buildNoteIndex clean the OCR number stars from source labels',
    noteCardTitle(c05Source, 'thm-thm-5.2xx') === '定理 5.2'
    && noteCardTitle(c05Source, 'thm-thm-5.4xx') === '定理 5.4'
    && noteCardTitle(c05Source, 'thm-thm-5.10xx') === '定理 5.10'
    && noteCardTitle(c05Source, 'thm-cor-5.5xx') === '推论 5.5'
    && index.byAddress.get('thm-thm-5.2xx').title === '定理 5.2',
    {
      t52: noteCardTitle(c05Source, 'thm-thm-5.2xx'),
      t54: noteCardTitle(c05Source, 'thm-thm-5.4xx'),
      t510: noteCardTitle(c05Source, 'thm-thm-5.10xx'),
      cor55: noteCardTitle(c05Source, 'thm-cor-5.5xx'),
    })
  ok('a single `*` exercise number is kept while the double-star theorem numbers are cleaned',
    noteCardTitle(c05Source, 'thm-exr-6x') === '习题 6*'
    && stripTitleNumberStars('习题 6*') === '习题 6*',
    noteCardTitle(c05Source, 'thm-exr-6x'))

  const c05Projected = projectNoteDocument(c05Notebook, c05Source, { view: 'full', skeleton: true })
  const titleLines = c05Projected.markdown.split('\n').filter(line => line.startsWith('> [!') || line.startsWith('## '))
  ok('every c05 card headline loses its trailing `**` and keeps the real title',
    c05Projected.markdown.includes('> [!定理] 定理 5.2 Picard 序列有界 · 第 1 页')
    && c05Projected.markdown.includes('> [!定理] 定理 5.4 极限是积分方程解 · 第 1 页')
    && c05Projected.markdown.includes('> [!定理] 定理 5.10 C-判别式 · 第 2 页')
    && c05Projected.markdown.includes('> [!推论] 推论 5.5 对初值连续与拉直 · 第 2 页'),
    titleLines.slice(0, 20))
  ok('no double-star survives in c05 headings/callout headlines, TOC or reader nav labels',
    !titleLines.some(line => /\*\*/.test(line))
    && !c05Projected.toc.some(item => /\*\*/.test(item.label))
    && c05Projected.toc.some(item => item.label === '定理 5.2 Picard 序列有界')
    && c05Projected.toc.some(item => item.label === '定理 5.4 极限是积分方程解')
    && c05Projected.toc.some(item => item.label === '定理 5.10 C-判别式'),
    c05Projected.toc.map(item => item.label).filter(label => /5\.|5\*\*|推论/.test(label)))
  ok('the legal $^{*}$6.3.3 section title and a single-star exercise number stay intact',
    c05Projected.markdown.includes('## $^{*}$6.3.3 一个例子——摆方程')
    && c05Projected.toc.some(item => item.label === '$^{*}$6.3.3 一个例子——摆方程')
    && c05Source.theorems[0].number === '5.2**'
    && c05Notebook.cards[0].title === '定理 5.2**'
    && c05Notebook.cards[1].title === '定理 5.4** 极限是积分方程解',
    { sections: c05Projected.sections, sourceNumber: c05Source.theorems[0].number, storedTitle: c05Notebook.cards[0].title })

  const c05Html = await renderMarkdownHtml(c05Projected.markdown, {
    title: '笔记',
    callouts: c05Projected.callouts,
    tocEntries: c05Projected.toc,
    sectionActions: c05Projected.sections,
    note: true,
    bridge: true,
    noteReader: { cover: c05Projected.cover, toc: c05Projected.toc, sections: c05Projected.sections },
  })
  ok('the rendered c05 page shows clean card headlines and a clean TOC/subdirectory (no `**`)',
    c05Html.includes('<p class="pdfdesk-co-title">定理 5.2 Picard 序列有界 · 第 1 页</p>')
    && c05Html.includes('<p class="pdfdesk-co-title">定理 5.4 极限是积分方程解 · 第 1 页</p>')
    && c05Html.includes('<p class="pdfdesk-co-title">定理 5.10 C-判别式 · 第 2 页</p>')
    && c05Html.includes('<p class="pdfdesk-co-title">推论 5.5 对初值连续与拉直 · 第 2 页</p>')
    && !c05Html.includes('定理 5.2**') && !c05Html.includes('定理 5.4**')
    && !c05Html.includes('定理 5.10**') && !c05Html.includes('推论 5.5**')
    && c05Html.includes('data-reader-jump="addr-thm-thm-5.2xx">定理 5.2 Picard 序列有界</button>')
    && c05Html.includes('6.3.3 一个例子——摆方程'),
    (() => { const at = c05Html.indexOf('pdfdesk-co-title">定理 5.2'); return c05Html.slice(at - 80, at + 180) })())
  ok('a stored notebook card title with `**` is also cleaned on its fallback display path',
    c05Html.includes('补充 7.1 说明') && !c05Html.includes('补充 7.1** 说明'),
    (() => { const at = c05Html.indexOf('补充 7.1'); return c05Html.slice(Math.max(0, at - 120), at + 200) })())
}

if (failures > 0) {
  console.error(`${failures} of ${checks} checks failed`)
  process.exitCode = 1
} else {
  console.log(`${checks} checks passed\nnote title math ok`)
}
