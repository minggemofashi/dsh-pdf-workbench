/**
 * The saved note page's chapter-home poster (2026-12-17).
 *
 * This is the transferable 「字即图」 layout approved from the standalone
 * prototype: a wall of the chapter's own section titles and card short names,
 * the chapter title in large type, real counts, a real key formula when one is
 * stored, and every section as an in-page link. Nothing here writes a word of
 * summary copy: every visible string is a field or a count the projection read
 * from the chapter. The cover is emitted only by `/pdfdesk/note-html`; the live
 * preview, print page and ordinary reading pages never receive it.
 *
 * `renderNoteCover` returns HTML plus the scoped stylesheet rather than
 * mutating the document itself. `html-render.js` inserts the HTML before the
 * note `<article>` and appends the stylesheet only when the cover exists, so
 * every other document keeps its exact existing bytes. The formula is rendered
 * through the existing Markdown/KaTeX pipeline; a formula KaTeX cannot parse
 * drops the whole key block instead of putting an error in display type.
 *
 * @module dsh-pdf-workbench/note-cover
 */
import { escapeHtml, renderMarkdownFragment, renderTocLabel } from './html-render.js'
import { noteHostMenuHtml } from './note-reader.js'

/** One discrete arrow, the same outline as the approved prototype. */
const ARROW = '<span class="pdfdesk-ww-arrow" aria-hidden="true"><svg viewBox="0 0 18 18" focusable="false"><path d="M2.5 9h12M9.5 4l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></span>'

/** Tiny deterministic hash so each chapter gets its own wall offsets. */
function hash32(text) {
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/** Seeded PRNG for wall offsets only; no content is random. */
function rngFor(parts) {
  let state = hash32(parts.join('|')) || 1
  return () => {
    state |= 0
    state = (state + 0x6d2b79f5) | 0
    let next = Math.imul(state ^ (state >>> 15), 1 | state)
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296
  }
}

/** Plain display text for a source title: no inline-math punctuation in a link. */
function plainLabel(value) {
  return String(value ?? '')
    .replace(/\\\(|\\\)|\\\[|\\\]/gu, ' ')
    .replace(/\$\$?/gu, '')
    .replace(/\*\*/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
}

/**
 * Split the catalog's chapter title into its printed chapter marker and the
 * title proper, so 「第四章 域的扩张」 becomes marker 「第四章」 + title 「域的扩张」.
 * @param {unknown} raw - catalog chapter title.
 * @returns {{ chapterNo: string, title: string }} the two display fields.
 */
function splitChapterTitle(raw) {
  const text = String(raw ?? '').trim()
  const chinese = /^(第\s*[0-9零〇一二三四五六七八九十百千两]+\s*章)\s*[·:：\-—.、]?\s*([\s\S]*)$/u.exec(text)
  if (chinese !== null) {
    return { chapterNo: chinese[1].replace(/\s+/gu, ' '), title: chinese[2].trim() || text }
  }
  const english = /^(Chapter\s+[0-9IVXLCDM]+)\s*[:.\-—]?\s*([\s\S]*)$/iu.exec(text)
  if (english !== null) {
    return { chapterNo: english[1].replace(/\s+/gu, ' '), title: english[2].trim() || text }
  }
  return { chapterNo: '', title: text }
}

/**
 * Title font size from the title and the pane, never from the chapter's name.
 * This is the prototype's formula verbatim: short names stay one line, medium
 * names two, long names three; width and height both cap the result.
 * @param {string} title - display title.
 * @returns {string} a CSS min() expression for font-size.
 */
function wallFont(title) {
  const length = Array.from(title).length
  const lines = length <= 4 ? 1 : length <= 12 ? 2 : 3
  const perLine = Math.max(1, Math.ceil(length / lines))
  const vw = (78 / perLine) * 0.91
  const vh = 38 / (0.84 * lines)
  return `min(${vw.toFixed(2)}vw, ${vh.toFixed(2)}vh, 420px)`
}

/**
 * One chapter's cover markup.
 * @param {{ book: string, code: string, chapterTitle: string, cover: object }} input - catalog identity and projection cover.
 * @param {string} formulaHtml - pre-rendered KaTeX HTML, or '' to omit the key block.
 * @returns {string} the cover section.
 */
function coverHtml(input, formulaHtml) {
  const book = plainLabel(input.book)
  const split = splitChapterTitle(input.chapterTitle)
  const displayTitlePlain = plainLabel(split.title) || '本章笔记'
  const displayTitleHtml = renderTocLabel(split.title || '本章笔记')
  const chapterNo = plainLabel(split.chapterNo)
  const cover = input.cover
  const sections = Array.isArray(cover.sections) ? cover.sections : []
  const n = sections.length
  const total = Number.isFinite(cover.totalCards) ? cover.totalCards : 0
  const rawKeywords = Array.isArray(cover.keywords)
    ? cover.keywords.filter(word => plainLabel(word) !== '')
    : []
  const keywords = rawKeywords.map(word => renderTocLabel(String(word)))
  const rawLines = sections
    .map(section => String(section.title ?? ''))
    .filter(title => plainLabel(title) !== '')
  const lines = rawLines.map(title => renderTocLabel(title))
  const wallWords = keywords.length > 0 ? keywords : lines
  const seed = rngFor([book, input.code, input.chapterTitle, 'pdfdesk-ww-v1'])
  const track = words => Array.from({ length: 4 }, () => words
    .map(word => `<span class="pdfdesk-ww-word">${word}</span><span class="pdfdesk-ww-star" aria-hidden="true">✦</span>`)
    .join('')).join('')
  const bands = Array.from({ length: 8 }, (_, index) => {
    const offset = Math.round(-180 + seed() * 260)
    const words = wallWords.length === 0 ? [renderTocLabel('本章笔记')] : wallWords
    return `<div class="pdfdesk-ww-band" aria-hidden="true"><span class="pdfdesk-ww-track" style="--ww-off:${offset}px">${track(index % 2 === 0 ? (lines.length > 0 ? lines : wallWords) : words)}</span></div>`
  }).join('')

  const facts = `<div class="pdfdesk-ww-facts">
    <span><b>${n}</b> 个小节</span><span class="pdfdesk-ww-sep" aria-hidden="true">/</span><span><b>${total}</b> 张卡片</span>
    ${keywords.length > 0 ? `<span class="pdfdesk-ww-sep" aria-hidden="true">/</span><span class="pdfdesk-ww-keywords"><b>关键词</b>${keywords.join(' / ')}</span>` : ''}
  </div>`

  const metaParts = []
  if (cover.formula !== null && typeof cover.formula === 'object' && formulaHtml !== '') {
    const name = plainLabel(cover.formula.name)
    const source = plainLabel(cover.formula.source)
    const label = name !== '' && source !== '' && name !== source
      ? `${name} · ${source}`
      : (name || source)
    metaParts.push(`<div class="pdfdesk-ww-keymeta"><span class="pdfdesk-ww-keytag">关键式</span>${label === '' ? '' : `<span class="pdfdesk-ww-keysrc">${escapeHtml(label)}</span>`}</div>
      <div class="pdfdesk-ww-math">${formulaHtml}</div>`)
  }
  const keyblock = metaParts.length === 0 ? '' : `<div class="pdfdesk-ww-keyblock">${metaParts[0]}</div>`

  const rows = sections.map((section, index) => {
    const number = plainLabel(section.number)
    const title = plainLabel(section.title)
    const titleHtml = renderTocLabel(section.title)
    const count = Number.isFinite(section.count) ? section.count : 0
    const heading = number === '' ? title : `§ ${number}`
    const spoken = number === '' ? `${title}，${count} 张卡片` : `进入 §${number} ${title}，${count} 张卡片`
    return `<a data-tip="进入本节阅读" class="pdfdesk-ww-sec${index === 0 ? ' is-start' : ''}" href="#${escapeHtml(section.anchor)}" data-reader-goto="${escapeHtml(section.anchor)}" aria-label="${escapeHtml(spoken)}">
      <span class="pdfdesk-ww-sec-no">${escapeHtml(heading)}</span>
      <span class="pdfdesk-ww-sec-title">${titleHtml}</span>
      <span class="pdfdesk-ww-sec-meta"><b>${count}</b> 张卡片</span>
      ${ARROW}
    </a>`
  }).join('')

  const label = ['字即图', book, chapterNo, displayTitlePlain].filter(part => part !== '').join(' ')
  return `<section class="pdfdesk-ww" id="pdfdesk-cover" aria-label="${escapeHtml(label)}">
    <div class="pdfdesk-ww-type" aria-hidden="true">${bands}</div>
    <header class="pdfdesk-ww-top">
      <span class="pdfdesk-ww-brand">本章笔记</span><span class="pdfdesk-ww-book">${escapeHtml([book, chapterNo].filter(part => part !== '').join(' · '))}</span>
      <span class="pdfdesk-ww-topline" aria-hidden="true"></span>
      <span class="pdfdesk-ww-count"><b>${n}</b> 个小节<span>·</span><b>${total}</b> 张卡片</span>
      <button type="button" class="pdfdesk-ww-menu-toggle" data-reader-menu-toggle aria-haspopup="dialog" aria-expanded="false" data-tip="打开笔记操作菜单：视图、图库、打印和管理" aria-label="笔记操作" title="笔记操作" hidden>⋯</button>
    </header>
    <div class="pdfdesk-ww-content">
      <div class="pdfdesk-ww-kicker">本章笔记 · 字即图</div>
      <h1 class="pdfdesk-ww-title" style="--pdfdesk-ww-fs:${wallFont(displayTitlePlain)}">${displayTitleHtml}</h1>
      ${facts}
      ${keyblock}
    </div>
    <nav class="pdfdesk-ww-index" aria-label="全部小节">${rows}</nav>
  </section>
${noteHostMenuHtml()}
`
}

/**
 * Render the saved note page's chapter cover, if the projection produced one.
 * A writable empty skeleton still has real sections and comes from the same
 * projection; its zero-card cover is the way into the unwritten chapter, so
 * only a projection with no sections (the fixed empty state) yields nothing.
 * @param {{ book?: unknown, code?: unknown, chapterTitle?: unknown, cover?: unknown }} input - catalog identity and `projected.cover`.
 * @returns {Promise<{ html: string, css: string }>} markup and scoped CSS, both '' when there is no cover yet.
 */
async function renderNoteCover(input = {}) {
  const cover = input !== null && typeof input === 'object' ? input.cover : null
  if (cover === null || typeof cover !== 'object' || !Array.isArray(cover.sections)) return { html: '', css: '' }
  if (cover.sections.length === 0) return { html: '', css: '' }

  let formulaHtml = ''
  if (cover.formula !== null && typeof cover.formula === 'object' && typeof cover.formula.tex === 'string' && cover.formula.tex.trim() !== '') {
    const rendered = await renderMarkdownFragment(`$$\n${cover.formula.tex.trim()}\n$$`)
    if (rendered.body.includes('class="katex') && !rendered.body.includes('katex-error')) formulaHtml = rendered.body
  }
  return {
    html: coverHtml({
      book: String(input.book ?? ''),
      code: String(input.code ?? ''),
      chapterTitle: String(input.chapterTitle ?? ''),
      cover,
    }, formulaHtml),
    css: NOTE_COVER_CSS,
  }
}

/**
 * Screen styles for the chapter cover. The light palette is the base (matching
 * the note document's own default) and DSH's `data-theme="dark"` switches the
 * strong matrix palette; printing hides the whole cover.
 */
const NOTE_COVER_CSS = `/* 笔记章首页 · 字即图 / 矩阵场。 Scoped to .pdfdesk-ww, which exists only on
   saved note pages with at least one card. The surrounding note document keeps
   its existing typography and colours. */
.pdfdesk-ww {
  --ww-bg: #edf0df; --ww-fg: #27342e;
  --ww-wall-a: #2c3832; --ww-wall-b-stroke: #7e8a82; --ww-wall-c: #6679cc; --ww-wall-d: #dce9a0;
  --ww-overlay: linear-gradient(90deg, rgba(237,240,223,.985) 0%, rgba(237,240,223,.88) 46%, rgba(237,240,223,.32) 100%), linear-gradient(0deg, rgba(237,240,223,.985) 0%, rgba(237,240,223,.5) 46%, rgba(237,240,223,0) 100%);
  --ww-title: #1d2924; --ww-sh1: #7386d5; --ww-sh2: #92a2dd; --ww-sh3: #bcc6e8;
  --ww-accent: #5368c4; --ww-kicker: #4e62be; --ww-star-a: #8798dc; --ww-star-b: #4e5a53; --ww-star-c: #a0addc; --ww-star-d: #46524b;
  --ww-top-muted: rgba(36,49,43,.65); --ww-top-line: linear-gradient(90deg, rgba(83,104,196,.42), rgba(36,49,43,.1));
  --ww-facts: #27342e; --ww-facts-num: #4e62be; --ww-facts-muted: rgba(36,49,43,.72);
  --ww-key-tag-bg: #2b3731; --ww-key-tag-fg: #e1eda8; --ww-key-src: rgba(36,49,43,.62); --ww-math: #4159b9; --ww-math-shadow: none;
  --ww-panel-bg: #2a3631; --ww-panel-border: rgba(210,228,156,.38); --ww-panel-fg: #f1f0df; --ww-panel-line: rgba(235,240,214,.15); --ww-panel-muted: rgba(235,240,214,.62);
  --ww-hover-bg: #dce9a0; --ww-hover-fg: #26332d; --ww-hover-muted: rgba(35,49,42,.72); --ww-no: #dce9a0;
  --ww-grain-blend: multiply; --ww-grain-opacity: .05;
  position: relative; isolation: isolate; display: flex; flex-direction: column; overflow: hidden;
  height: 100vh; max-height: 100vh; min-height: 0; padding: clamp(18px, 2.4vh, 26px) clamp(22px, 3vw, 48px) clamp(16px, 2.2vh, 24px);
  background-color: var(--ww-bg); background-image: radial-gradient(52% 62% at 88% 12%, rgba(147,164,232,.22), transparent 70%), radial-gradient(48% 56% at 10% 90%, rgba(202,224,136,.3), transparent 72%);
  color: var(--ww-fg); font-family: "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif;
  -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
}
html[data-theme="dark"] .pdfdesk-ww {
  /* 2026-12-17 chosen A · 松墨续页: the same deep pine, cream and soft lime as
     the dark reading page. The poster stays large but lowers its voice: two
     muted offsets instead of three electric-blue ones, no glow, calmer wall. */
  --ww-bg: #101a15; --ww-fg: #e5ecdf;
  --ww-wall-a: #587565; --ww-wall-b-stroke: #466353; --ww-wall-c: #526894; --ww-wall-d: #718571;
  --ww-overlay: linear-gradient(90deg, rgba(16,26,21,.985) 0%, rgba(16,26,21,.92) 46%, rgba(16,26,21,.52) 100%), linear-gradient(0deg, rgba(16,26,21,.99) 0%, rgba(16,26,21,.6) 44%, rgba(16,26,21,.12) 100%);
  --ww-title: #f1f4e7; --ww-sh1: #2e4a40; --ww-sh2: #223930; --ww-sh3: #192d25;
  --ww-accent: #dce9a0; --ww-kicker: #cbd9a0; --ww-star-a: #6079a4; --ww-star-b: #76917c; --ww-star-c: #6b82ac; --ww-star-d: #7e947f;
  --ww-top-muted: rgba(229,236,223,.62); --ww-top-line: linear-gradient(90deg, rgba(220,233,160,.38), rgba(241,244,231,.07));
  --ww-facts: #e5ecdf; --ww-facts-num: #dce9a0; --ww-facts-muted: rgba(229,236,223,.68);
  --ww-key-tag-bg: #dce9a0; --ww-key-tag-fg: #17231e; --ww-key-src: rgba(220,233,160,.62); --ww-math: #dce9a0; --ww-math-shadow: none;
  --ww-panel-bg: rgba(11,19,15,.83); --ww-panel-border: rgba(220,233,160,.22); --ww-panel-fg: #e5ecdf; --ww-panel-line: rgba(220,233,160,.11); --ww-panel-muted: rgba(229,236,223,.55);
  --ww-hover-bg: #dce9a0; --ww-hover-fg: #17231e; --ww-hover-muted: rgba(23,35,30,.68); --ww-no: #dce9a0;
  --ww-grain-blend: soft-light; --ww-grain-opacity: .05;
  background-color: var(--ww-bg); background-image: none;
}
html[data-theme="dark"] .pdfdesk-ww .pdfdesk-ww-title { text-shadow: .016em .02em 0 var(--ww-sh1), .032em .04em 0 var(--ww-sh2); }
html[data-theme="dark"] .pdfdesk-ww .pdfdesk-ww-brand::before { box-shadow: none; }
html[data-theme="dark"] .pdfdesk-ww .pdfdesk-ww-type { opacity: .86; }
.pdfdesk-ww::after { content: ""; position: absolute; inset: 0; z-index: 25; pointer-events: none; opacity: var(--ww-grain-opacity); mix-blend-mode: var(--ww-grain-blend); background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.55'/%3E%3C/svg%3E"); }
.pdfdesk-ww::before { content: ""; position: absolute; inset: 0; z-index: 1; pointer-events: none; background: var(--ww-overlay); }
.pdfdesk-ww a { color: inherit; text-decoration: none; -webkit-tap-highlight-color: transparent; }
.pdfdesk-ww :focus-visible { outline: 2px solid var(--ww-accent); outline-offset: 2px; }
/* Index links land on the existing section headings; leave the heading's top
   edge a little air instead of pressing its glyphs against the viewport top. */
.pdfdesk-ww ~ .pdfdesk-doc h2[id] { scroll-margin-top: 16px; }

.pdfdesk-ww-top { position: relative; z-index: 4; flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: 6px 16px; color: var(--ww-top-muted); font-size: 12px; line-height: 1.5; letter-spacing: .06em; }
.pdfdesk-ww-brand { display: inline-flex; align-items: center; gap: 9px; color: var(--ww-accent); font-weight: 700; white-space: nowrap; }
.pdfdesk-ww-brand::before { content: ""; width: 8px; height: 8px; background: var(--ww-accent); box-shadow: 0 0 14px var(--ww-accent); }
.pdfdesk-ww-book { color: var(--ww-top-muted); white-space: nowrap; }
.pdfdesk-ww-topline { flex: 1; min-width: 24px; height: 1px; background: var(--ww-top-line); }
.pdfdesk-ww-count { display: inline-flex; align-items: baseline; gap: 5px; white-space: nowrap; color: var(--ww-top-muted); }
.pdfdesk-ww-count b { color: var(--ww-accent); font-family: "Bahnschrift", "Segoe UI", sans-serif; font-size: 20px; font-weight: 700; line-height: 1; }
.pdfdesk-ww-count span { color: var(--ww-top-muted); opacity: .6; margin: 0 2px; }

.pdfdesk-ww-type { position: absolute; inset: -12% -10%; z-index: 0; display: flex; flex-direction: column; justify-content: center; overflow: hidden; pointer-events: none; transform: rotate(-6deg) scale(1.03); }
.pdfdesk-ww-band { flex: none; height: .9em; font-family: "Noto Serif SC", "Songti SC", "SimSun", serif; font-size: clamp(74px, 10.2vw, 168px); font-weight: 900; line-height: .9; letter-spacing: -.055em; white-space: nowrap; }
.pdfdesk-ww-track { display: inline-flex; align-items: center; gap: .25em; padding-left: var(--ww-off, 0); }
.pdfdesk-ww-word { display: inline-block; }
.pdfdesk-ww-star { display: inline-block; font-size: .44em; letter-spacing: 0; transform: translateY(-.08em); }
.pdfdesk-ww-band:nth-child(4n+1) .pdfdesk-ww-word { color: var(--ww-wall-a); }
.pdfdesk-ww-band:nth-child(4n+1) .pdfdesk-ww-star { color: var(--ww-star-a); }
.pdfdesk-ww-band:nth-child(4n+2) .pdfdesk-ww-word { color: transparent; -webkit-text-stroke: 1.6px var(--ww-wall-b-stroke); }
.pdfdesk-ww-band:nth-child(4n+2) .pdfdesk-ww-star { color: var(--ww-star-b); }
.pdfdesk-ww-band:nth-child(4n+3) .pdfdesk-ww-word { color: var(--ww-wall-c); }
.pdfdesk-ww-band:nth-child(4n+3) .pdfdesk-ww-star { color: var(--ww-star-c); }
.pdfdesk-ww-band:nth-child(4n) .pdfdesk-ww-word { color: var(--ww-wall-d); }
.pdfdesk-ww-band:nth-child(4n) .pdfdesk-ww-star { color: var(--ww-star-d); }
html[data-theme="light"] .pdfdesk-ww-band:nth-child(4n) .pdfdesk-ww-word { padding: 0 .055em; margin-right: .03em; background: var(--ww-wall-d); color: #2a3731; -webkit-text-stroke: 0; }
html[data-theme="light"] .pdfdesk-ww-band:nth-child(4n) .pdfdesk-ww-star { color: #3d4b43; }

.pdfdesk-ww-content { position: relative; z-index: 3; flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; padding: clamp(6px, 1.5vh, 14px) 0; }
.pdfdesk-ww-kicker { display: inline-flex; align-items: center; gap: 10px; width: max-content; color: var(--ww-kicker); font-size: 12px; line-height: 1.4; font-weight: 700; letter-spacing: .1em; }
.pdfdesk-ww-kicker::before { content: ""; width: 22px; height: 2px; background: var(--ww-accent); }
.pdfdesk-ww-title { margin: clamp(8px, 1.3vh, 13px) 0 0; max-width: 94%; padding-bottom: .1em; color: var(--ww-title); font-family: "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif; font-size: var(--pdfdesk-ww-fs, 12vw); font-weight: 900; line-height: .94; letter-spacing: -.07em; text-wrap: balance; overflow-wrap: anywhere; text-shadow: .018em .023em 0 var(--ww-sh1), .038em .048em 0 var(--ww-sh2), .058em .073em 0 var(--ww-sh3); }
.pdfdesk-ww-facts { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 12px; margin-top: clamp(10px, 1.5vh, 14px); max-width: min(100%, 900px); color: var(--ww-facts-muted); font-size: 13px; line-height: 1.65; letter-spacing: .01em; }
.pdfdesk-ww-facts > span { white-space: nowrap; }
.pdfdesk-ww-facts b { color: var(--ww-facts-num); font-family: "Bahnschrift", "Segoe UI", sans-serif; font-size: 18px; font-weight: 700; margin-right: 2px; line-height: 1; }
.pdfdesk-ww-facts .pdfdesk-ww-sep { color: var(--ww-facts-muted); opacity: .45; }
.pdfdesk-ww-keywords { white-space: normal !important; color: var(--ww-facts-muted); }
.pdfdesk-ww-keywords b { color: var(--ww-facts); font-family: inherit; font-size: 12px; font-weight: 650; letter-spacing: .06em; margin-right: 6px; }
.pdfdesk-ww-keyblock { display: flex; flex-direction: column; gap: 6px; width: 100%; max-width: min(100%, 820px); margin-top: clamp(11px, 1.7vh, 16px); padding-left: clamp(11px, 1.1vw, 16px); border-left: 2px solid var(--ww-accent); }
.pdfdesk-ww-keymeta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; }
.pdfdesk-ww-keytag { display: inline-flex; align-items: center; padding: 3px 9px; background: var(--ww-key-tag-bg); color: var(--ww-key-tag-fg); font-size: 12px; font-weight: 750; line-height: 1.5; letter-spacing: .06em; white-space: nowrap; }
.pdfdesk-ww-keysrc { color: var(--ww-key-src); font-size: 12px; line-height: 1.5; letter-spacing: .04em; }
.pdfdesk-ww-math { max-width: 100%; overflow-x: auto; scrollbar-width: none; color: var(--ww-math); font-size: clamp(25px, 2.15vw, 37px); line-height: 1.15; white-space: nowrap; text-shadow: var(--ww-math-shadow); }
.pdfdesk-ww-math::-webkit-scrollbar { display: none; }
.pdfdesk-ww-math .katex { font-size: 1em; line-height: 1.2; }
.pdfdesk-ww-math .pdfdesk-math-block { margin: 0; overflow: visible; text-align: left; }
.pdfdesk-ww-math .katex-display { margin: 0; text-align: left; }

.pdfdesk-ww-index { position: relative; z-index: 4; flex: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: clamp(16px, 2vw, 28px); padding: clamp(8px, 1.2vh, 12px) clamp(10px, 1.3vw, 18px); border: 1px solid var(--ww-panel-border); background: var(--ww-panel-bg); color: var(--ww-panel-fg); backdrop-filter: blur(12px); }
.pdfdesk-ww-sec { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto 18px; align-items: center; column-gap: 10px; min-width: 0; padding: clamp(5px, .7vh, 8px) 7px; border-bottom: 1px solid var(--ww-panel-line); color: var(--ww-panel-fg); transition: background-color .16s ease, color .16s ease; }
.pdfdesk-ww-sec:nth-last-child(-n+2) { border-bottom-color: transparent; }
.pdfdesk-ww-sec.is-start { background: var(--ww-hover-bg); color: var(--ww-hover-fg); }
.pdfdesk-ww-sec:hover, .pdfdesk-ww-sec:focus-visible { background: var(--ww-hover-bg); color: var(--ww-hover-fg); }
.pdfdesk-ww-sec:focus-visible { outline: 2px solid var(--ww-accent); outline-offset: 2px; }
.pdfdesk-ww-sec-no { color: var(--ww-no); font-family: "Bahnschrift", "Noto Sans SC", sans-serif; font-size: 13px; font-weight: 700; line-height: 1.3; letter-spacing: .04em; white-space: nowrap; transition: color .16s ease; }
.pdfdesk-ww-sec.is-start .pdfdesk-ww-sec-no, .pdfdesk-ww-sec:hover .pdfdesk-ww-sec-no, .pdfdesk-ww-sec:focus-visible .pdfdesk-ww-sec-no { color: var(--ww-hover-fg); }
.pdfdesk-ww-sec-title { min-width: 0; overflow-wrap: anywhere; color: inherit; font-size: clamp(16px, 1.23vw, 20px); font-weight: 650; line-height: 1.3; letter-spacing: -.01em; }
.pdfdesk-ww-sec-meta { color: var(--ww-panel-muted); font-size: 12px; line-height: 1.4; white-space: nowrap; transition: color .16s ease; }
.pdfdesk-ww-sec-meta b { font-family: "Bahnschrift", "Segoe UI", sans-serif; font-size: 14px; font-weight: 600; }
.pdfdesk-ww-sec.is-start .pdfdesk-ww-sec-meta, .pdfdesk-ww-sec:hover .pdfdesk-ww-sec-meta, .pdfdesk-ww-sec:focus-visible .pdfdesk-ww-sec-meta { color: var(--ww-hover-muted); }
.pdfdesk-ww-arrow { display: inline-flex; flex: none; transition: transform .16s ease; }
.pdfdesk-ww-arrow svg { display: block; width: 1em; height: 1em; }
.pdfdesk-ww-sec:hover .pdfdesk-ww-arrow, .pdfdesk-ww-sec:focus-visible .pdfdesk-ww-arrow { transform: translateX(3px); }

@media (max-width: 900px) {
  .pdfdesk-ww { padding: 18px 18px 16px; }
  .pdfdesk-ww-content { padding: 4px 0; }
  .pdfdesk-ww-title { max-width: 100%; }
  .pdfdesk-ww-facts { gap: 2px 9px; font-size: 12px; }
  .pdfdesk-ww-facts b { font-size: 16px; }
  .pdfdesk-ww-keyblock { margin-top: 10px; gap: 4px; }
  .pdfdesk-ww-math { font-size: clamp(23px, 3.4vw, 30px); }
  .pdfdesk-ww-index { column-gap: 10px; padding: 8px; }
  .pdfdesk-ww-sec { grid-template-columns: auto minmax(0, 1fr) auto 14px; column-gap: 7px; padding: 6px 4px; }
  .pdfdesk-ww-sec-no { font-size: 12px; }
  .pdfdesk-ww-sec-title { font-size: 16px; }
  .pdfdesk-ww-sec-meta { font-size: 11px; }
  .pdfdesk-ww-sec-meta b { font-size: 13px; }
}
@media (max-width: 520px) {
  .pdfdesk-ww-index { grid-template-columns: 1fr; }
  .pdfdesk-ww-sec:nth-last-child(-n+2) { border-bottom-color: var(--ww-panel-line); }
  .pdfdesk-ww-sec:last-child { border-bottom-color: transparent; }
  .pdfdesk-ww-facts { max-width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .pdfdesk-ww *, .pdfdesk-ww *::before, .pdfdesk-ww *::after { transition-duration: .01ms !important; }
}
@media print {
  .pdfdesk-ww { display: none !important; }
}
`

export { renderNoteCover, splitChapterTitle, wallFont, NOTE_COVER_CSS }
