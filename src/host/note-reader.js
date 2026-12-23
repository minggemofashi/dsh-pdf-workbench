/**
 * The saved note page's reading shell (2026-12-17): 一页一节 + 连读 + 目录.
 *
 * The approved structure proposal keeps the existing card stream inside each
 * section and changes only how the saved document is navigated. This module is
 * a pure post-processor for the rendered note body: it wraps each existing
 * `<h2 id="…">` section in a chapter section, builds a directory from the same
 * projection metadata the cover uses, adds previous/next continuation links,
 * and ships one small in-page script for 按节 / 连读 and the narrow drawer.
 *
 * Nothing is regenerated or rewritten: every card, formula, action button,
 * bridge attribute and its generated HTML stays exactly as the renderer made
 * it. Only wrappers and new navigation chrome are added. The default is
 * 「按节」 with the first section visible; 「连读」 shows all sections in the same
 * continuous flow and the directory becomes an anchor list. All sections are
 * restored for print, while the cover and the reading chrome are hidden.
 *
 * @module dsh-pdf-workbench/note-reader
 */
import { NOTE_READER_THEME_CSS } from './note-reader-theme.js'

/** Small HTML escape for labels this module adds (same rule as the renderer). */
function escapeReaderHtml(value) {
  return String(value ?? '').replace(/[&<>"']/gu, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char])
}

/** Decode the handful of entities a heading label can carry. */
function decodeReaderLabel(value) {
  return String(value ?? '')
    .replace(/&nbsp;/gu, ' ')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;/gu, "'")
    .replace(/&amp;/gu, '&')
}

/** Plain text of one heading, dropping its action button and any markup. */
function headingPlainText(inner) {
  return decodeReaderLabel(String(inner ?? '')
    .replace(/<button[\s\S]*?<\/button>/gu, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gu, ' ')
    .replace(/<[^>]+>/gu, ' '))
    .replace(/\s+/gu, ' ')
    .trim()
}

/** A section's visible label for next/previous navigation. */
function sectionTitleOf(entry) {
  return entry.number === '' ? entry.title : `${entry.number} ${entry.title}`
}

/** The P4 address shape the notebook route and the page bridge accept. */
const READER_CARD_ADDRESS = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/u

/**
 * The last visible card address in one section's rendered HTML, or ''.
 *
 * The section-end 「我的感悟」 seam anchors after that card (position `after`) so
 * a press at the foot of the section saves a reflection beside the last card
 * there. Invisible `pdfdesk-co--anchor` callouts are skipped: they paint
 * nothing, so a seam would look like it hung in empty space.
 * @param {string} html - one section's inner HTML.
 * @returns {string} the address, or ''.
 */
function lastCardAddressOf(html) {
  const tags = String(html ?? '').match(/<[a-z][^>]*>/giu) ?? []
  for (let index = tags.length - 1; index >= 0; index -= 1) {
    const tag = tags[index]
    if (!tag.includes('data-pdfdesk-address="')) continue
    if (tag.includes('pdfdesk-co--anchor')) continue
    if (!/class="[^"]*\bpdfdesk-co\b/u.test(tag)) continue
    const match = /data-pdfdesk-address="([^"]+)"/u.exec(tag)
    if (match === null) continue
    const address = decodeReaderLabel(match[1])
    if (READER_CARD_ADDRESS.test(address)) return address
  }
  return ''
}

/**
 * The one seam the reading shell adds itself: at the foot of a section, after
 * the last visible card. Every other seam is emitted by `html-render.js` right
 * before a card that owns an `addr-…` id.
 * @param {string} address - the last card's address.
 * @returns {string} the seam HTML.
 */
function reflectionSeamAfterHtml(address) {
  return `<div class="pdfdesk-reflection-seam pdfdesk-reflection-seam--after" data-pdfdesk-reflection-seam="after">`
    + `<button type="button" class="pdfdesk-reflection-add" data-pdfdesk-reflection-add="after"`
    + ` data-pdfdesk-reflection-anchor="${escapeReaderHtml(address)}" data-tip="在本节末尾写一条我的感悟" aria-label="在本节末尾写一条我的感悟">`
    + '<span class="pdfdesk-reflection-plus" aria-hidden="true">+</span></button></div>'
}

/**
 * Index the projected explicit TOC into its level-1 sections and level-2
 * entries. The projection already balanced levels; a malformed item is skipped.
 * @param {unknown} toc - `projected.toc`.
 * @returns {Map<string, Array<{ label: string, anchor: string }>>} anchor → subentries.
 */
function readerSubtoc(toc) {
  const groups = new Map()
  let current = ''
  if (!Array.isArray(toc)) return groups
  for (const item of toc) {
    if (item === null || typeof item !== 'object') continue
    if (item.level === 1) {
      current = typeof item.anchor === 'string' ? item.anchor : ''
      if (current !== '' && !groups.has(current)) groups.set(current, [])
      continue
    }
    if (item.level !== 2 || current === '') continue
    const label = typeof item.label === 'string' ? item.label.trim() : ''
    const anchor = typeof item.anchor === 'string' ? item.anchor : ''
    if (label === '' || anchor === '') continue
    const list = groups.get(current)
    if (list !== undefined) list.push({ label, anchor })
  }
  return groups
}

/**
 * The host page's overflow menu, shared by the reading bar and the cover.
 *
 * It lives outside both `.pdfdesk-ww` and the reading article (the cover is
 * inserted before the article by `html-render.js`), so the one popover stays
 * reachable on the home first-screen and on the reading view. The page script
 * only toggles its items; every item maps to an existing host action, never a
 * new capability. The HTML is static so the no-script page keeps readable
 * markup and the Node tests can pin the action names.
 * @returns {string} the menu shell; hidden until the host opens it.
 */
function noteHostMenuHtml() {
  return `<div class="pdfdesk-host-menu" data-reader-host-menu role="dialog" aria-label="笔记操作" hidden>
  <div class="pdfdesk-host-menu-head"><span class="pdfdesk-host-menu-title">笔记操作</span><button type="button" data-tip="关闭笔记操作菜单" class="pdfdesk-host-menu-close" data-reader-menu-close aria-label="关闭菜单">×</button></div>
  <div class="pdfdesk-host-menu-group" data-host-menu-view>
    <span class="pdfdesk-host-menu-label">笔记范围</span>
    <div class="pdfdesk-host-menu-seg" role="group" aria-label="笔记范围">
      <button type="button" data-tip="显示整章笔记，包括被隐藏或删除的卡片" data-reader-view="full" aria-pressed="true">全部</button>
      <button type="button" data-tip="只显示保留下来的卡片，不显示被隐藏或删除的内容" data-reader-view="polished" aria-pressed="false">节选</button>
    </div>
  </div>
  <div class="pdfdesk-host-menu-group">
    <span class="pdfdesk-host-menu-label">页面</span>
    <button type="button" data-tip="打开本章插图图库，集中查看插图" data-reader-menu-action="gallery" hidden>本章图库</button>
    <button type="button" data-tip="查看本次生成的阶段、思考与工具记录" data-reader-menu-action="process" hidden disabled>生成过程</button>
    <button type="button" data-tip="打印当前笔记（按节也会展开全部小节）" data-reader-menu-action="print">打印</button>
  </div>
  <div class="pdfdesk-host-menu-group">
    <span class="pdfdesk-host-menu-label">笔记管理</span>
    <button type="button" data-tip="全章扫描：发现段落里的非显式定义，补写漏掉的卡片；不重写已有卡片，不生成习题" data-reader-menu-action="fill-empty" disabled>补齐漏卡</button>
    <button type="button" data-tip="只补本轮生成时遗漏的条目" data-reader-menu-action="fill-coverage" hidden>补齐缺的</button>
    <button type="button" data-tip="删除本章全部导读笔记卡片（答疑、习题等保留），不可撤销" class="is-danger" data-reader-menu-action="delete">删除笔记</button>
  </div>
  <div class="pdfdesk-host-menu-group" data-host-menu-run hidden>
    <span class="pdfdesk-host-menu-label">本次生成</span>
    <p class="pdfdesk-host-menu-note" data-host-warnings hidden></p>
    <div class="pdfdesk-host-menu-usage" data-host-usage hidden></div>
    <p class="pdfdesk-host-menu-error" data-host-error role="alert" hidden></p>
    <p class="pdfdesk-host-menu-busy" data-host-busy role="status" hidden></p>
  </div>
</div>`
}

/**
 * Wrap the existing note body in the reading shell.
 * @param {string} bodyHtml - the rendered body after section actions and page actions were injected.
 * @param {{ cover?: object, toc?: unknown[], sections?: unknown[] }} model - the same projection's cover data, explicit TOC and source section list.
 * @param {(label: string) => string} [labelHtml] - safe plain-title renderer with KaTeX; defaults to HTML escaping.
 * @returns {{ body: string, css: string, script: string } | null} the wrapped body, or null when there is no section to page.
 */
function decorateNoteReader(bodyHtml, model = {}, labelHtml = escapeReaderHtml) {
  const html = typeof bodyHtml === 'string' ? bodyHtml : ''
  if (html === '' || html.includes('data-pdfdesk-reader')) return null
  const renderLabel = typeof labelHtml === 'function' ? labelHtml : escapeReaderHtml
  const cover = model !== null && typeof model === 'object' && model.cover !== null && typeof model.cover === 'object'
    ? model.cover : {}
  const view = model !== null && typeof model === 'object' && model.view === 'polished' ? 'polished' : 'full'
  // A page without the bridge has no clickable seam and no top-bar write entry
  // (the print projection, an old caller): the reflection text still prints.
  const bridge = !(model !== null && typeof model === 'object' && model.bridge === false)
  const rows = Array.isArray(cover.sections) ? cover.sections : []
  const toc = Array.isArray(model.toc) ? model.toc : []
  const sourceSections = Array.isArray(model.sections) ? model.sections : []
  const rowByAnchor = new Map(rows.filter(row => row !== null && typeof row === 'object' && typeof row.anchor === 'string').map(row => [row.anchor, row]))
  const sourceAnchors = new Set(sourceSections.filter(item => item !== null && typeof item === 'object' && typeof item.anchor === 'string').map(item => item.anchor))
  const sourceAnchorAddress = new Map(sourceSections
    .filter(item => item !== null && typeof item === 'object' && typeof item.anchor === 'string')
    .map(item => [item.anchor, typeof item.address === 'string' ? item.address : '']))
  const subtoc = readerSubtoc(toc)

  /** Every top-level h2 heading in the note body, with its exact spans. */
  const headings = []
  const open = /<h2 id="([^"]+)"[^>]*>/gu
  let match
  while ((match = open.exec(html)) !== null) {
    const close = html.indexOf('</h2>', open.lastIndex)
    if (close < 0) continue
    headings.push({
      anchor: decodeReaderLabel(match[1]).replace(/&amp;/gu, '&'),
      start: match.index,
      openEnd: open.lastIndex,
      inner: html.slice(open.lastIndex, close),
      end: close + '</h2>'.length,
    })
  }
  if (headings.length === 0) return null

  const knownRows = rows.reduce((sum, row) => sum + (Number.isFinite(Number(row?.count)) ? Number(row.count) : 0), 0)
  const extraCount = Math.max(0, (Number.isFinite(Number(cover.totalCards)) ? Number(cover.totalCards) : 0) - knownRows)
  let extraAssigned = false

  const entries = headings.map((heading, documentIndex) => {
    const row = rowByAnchor.get(heading.anchor) ?? null
    const address = sourceAnchorAddress.get(heading.anchor) ?? ''
    if (row !== null) {
      return {
        ...heading,
        documentIndex,
        address,
        aux: false,
        number: typeof row.number === 'string' ? row.number.trim() : '',
        title: typeof row.title === 'string' ? row.title.trim() : headingPlainText(heading.inner),
        count: Number.isFinite(Number(row.count)) ? Number(row.count) : 0,
      }
    }
    if (sourceAnchors.has(heading.anchor)) {
      // The parser turns the chapter title itself into an unnumbered first
      // section. With no cards it is not a 小节; it stays in the DOM (so old
      // deep links still exist) but not in the directory or the printed flow.
      return {
        ...heading,
        documentIndex,
        address,
        aux: true,
        number: '',
        title: headingPlainText(heading.inner),
        count: 0,
      }
    }
    const extra = !extraAssigned ? extraCount : 0
    extraAssigned = true
    return {
      ...heading,
      documentIndex,
      address: '',
      aux: false,
      number: '',
      title: headingPlainText(heading.inner) || '未归类',
      count: extra,
    }
  })
  const visible = entries.filter(entry => !entry.aux)
  if (visible.length === 0) return null
  const visibleIndex = new Map(visible.map((entry, index) => [entry, index]))
  const preamble = html.slice(0, headings[0].start)
  const pieces = []
  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index]
    const end = index + 1 < headings.length ? headings[index + 1].start : html.length
    const inner = html.slice(heading.start, end).trimEnd()
    const entry = entries[index]
    if (entry.aux) {
      pieces.push(`<section class="pdfdesk-reading-section is-aux" data-pdfdesk-section="${escapeReaderHtml(entry.anchor)}" aria-hidden="true" inert>\n${inner}\n</section>`)
      continue
    }
    const indexVisible = visibleIndex.get(entry)
    const current = indexVisible === 0
    const next = indexVisible + 1 < visible.length ? visible[indexVisible + 1] : null
    const nextHtml = next === null
      ? `<a class="pdfdesk-reading-next pdfdesk-reading-next--end" href="#pdfdesk-cover" data-reader-action="home"><span class="pdfdesk-reading-next-label">本章读完</span><span class="pdfdesk-reading-next-go">回到卷首</span></a>`
      : `<a class="pdfdesk-reading-next" href="#${escapeReaderHtml(next.anchor)}" data-reader-goto="${escapeReaderHtml(next.anchor)}"><span class="pdfdesk-reading-next-label">下一节 <strong>${renderLabel(sectionTitleOf(next))}</strong></span><span class="pdfdesk-reading-next-go">继续阅读</span></a>`
    const lastAddress = lastCardAddressOf(inner)
    // A section without a visible card still gets its own seam at the foot,
    // anchored to the section address: the projection degrades that anchor to
    // the end of the same section, so every section can hold a reflection.
    const seamAnchor = lastAddress !== '' ? lastAddress : entry.address
    const seamAfter = bridge && seamAnchor !== '' ? reflectionSeamAfterHtml(seamAnchor) : ''
    pieces.push(`<section class="pdfdesk-reading-section${current ? ' is-current' : ' is-off'}" data-pdfdesk-section="${escapeReaderHtml(entry.anchor)}" data-reader-index="${indexVisible}">\n${inner}\n${seamAfter}\n${nextHtml}\n</section>`)
  }

  const items = visible.map((entry, index) => {
    const subs = subtoc.get(entry.anchor) ?? []
    const subHtml = subs.length === 0 ? '' : `<ol class="pdfdesk-reader-nav-sub">${subs.map(sub => `<li><button type="button" data-reader-jump="${escapeReaderHtml(sub.anchor)}">${renderLabel(sub.label)}</button></li>`).join('')}</ol>`
    const no = entry.number === '' ? '' : `<span class="pdfdesk-reader-nav-no">§${escapeReaderHtml(entry.number)}</span>`
    return `<li class="pdfdesk-reader-nav-item${index === 0 ? ' is-current' : ''}" data-reader-nav-index="${index}">
      <a class="pdfdesk-reader-nav-link" href="#${escapeReaderHtml(entry.anchor)}" data-reader-goto="${escapeReaderHtml(entry.anchor)}"${index === 0 ? ' aria-current="location"' : ''}>
        ${no}<span class="pdfdesk-reader-nav-name">${renderLabel(entry.title)}</span><span class="pdfdesk-reader-nav-count">${entry.count} 张卡片</span>
      </a>${subHtml}
    </li>`
  }).join('\n')

  const reading = `<div class="pdfdesk-reader" data-pdfdesk-reader data-reader-mode="section" data-reader-nav="closed" data-note-view="${view}" data-note-host="compact" data-reflection-add="off">
  <div class="pdfdesk-reader-bar" data-reader-bar>
    <div class="pdfdesk-reader-bar-left">
      <button type="button" data-tip="打开或收起本章目录" class="pdfdesk-reader-drawer-toggle" data-reader-action="nav" aria-controls="pdfdesk-reader-nav" aria-expanded="false">目录</button>
      <button type="button" data-tip="卷首页：回到章首封面" class="pdfdesk-reader-home" data-reader-action="home"><span aria-hidden="true">←</span> 卷首页</button>
    </div>
    <span class="pdfdesk-reader-position" data-reader-position aria-live="polite">第 1 / ${visible.length} 节</span>
    <div class="pdfdesk-reader-tools">
      <button type="button" class="pdfdesk-reader-find-toggle" data-reader-find-toggle aria-controls="pdfdesk-reader-find" aria-expanded="false" data-tip="在当前笔记里查找关键词或公式（Ctrl/⌘+F）">搜索</button>
      ${bridge ? '<button type="button" class="pdfdesk-reader-reflection" data-reader-action="reflection-add-mode" aria-pressed="false" data-tip="添加我的感悟卡片：显示可点击的虚线接缝">我的感悟</button>' : ''}
      <div class="pdfdesk-reader-doc" data-reader-doc-controls role="group" aria-label="笔记范围" hidden>
        <button type="button" data-tip="显示整章笔记，包括被隐藏或删除的卡片" data-reader-view="full" aria-pressed="${view === 'full' ? 'true' : 'false'}">全部</button>
        <button type="button" data-tip="只显示保留下来的卡片，不显示被隐藏或删除的内容" data-reader-view="polished" aria-pressed="${view === 'polished' ? 'true' : 'false'}">节选</button>
      </div>
      <div class="pdfdesk-reader-mode" role="group" aria-label="阅读方式">
        <button type="button" data-tip="一次只读一节，目录跟随当前节" data-reader-mode="section" aria-pressed="true">按节</button>
        <button type="button" data-tip="全章各节连成一篇连续滚动" data-reader-mode="flow" aria-pressed="false">连读</button>
      </div>
      <button type="button" class="pdfdesk-reader-menu-toggle" data-reader-menu-toggle aria-haspopup="dialog" aria-expanded="false" data-tip="打开笔记操作菜单：视图、图库、打印和管理" aria-label="笔记操作" title="笔记操作" hidden>⋯</button>
    </div>
    <div class="pdfdesk-reader-find" id="pdfdesk-reader-find" data-reader-find role="search" aria-label="在本章笔记里查找" hidden>
      <input type="search" class="pdfdesk-reader-find-input" data-reader-find-input placeholder="查找关键词或公式，如 可逆元、\\frac" aria-label="查找关键词或公式" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
      <span class="pdfdesk-reader-find-count" data-reader-find-count role="status" aria-live="polite"></span>
      <button type="button" data-reader-find-prev data-tip="上一处（Shift+Enter）" aria-label="上一处" title="上一处">↑</button>
      <button type="button" data-reader-find-next data-tip="下一处（Enter）" aria-label="下一处" title="下一处">↓</button>
      <button type="button" data-reader-find-close data-tip="关闭查找（Esc）" aria-label="关闭查找" title="关闭查找">×</button>
    </div>
  </div>
  <div class="pdfdesk-reader-grid">
    <aside class="pdfdesk-reader-nav" id="pdfdesk-reader-nav" data-reader-nav-panel aria-label="本章目录">
      <div class="pdfdesk-reader-nav-head">
        <span class="pdfdesk-reader-nav-title">本章目录</span><span class="pdfdesk-reader-nav-total">${visible.length} 节</span>
        <button type="button" data-tip="关闭本章目录" class="pdfdesk-reader-nav-close" data-reader-action="close-nav" aria-label="关闭目录">×</button>
      </div>
      <p class="pdfdesk-reader-nav-hint">当前节展开小条目；其他节折叠</p>
      <ol class="pdfdesk-reader-nav-list">
${items}
      </ol>
      <p class="pdfdesk-reader-nav-foot">目录只承担定位，不抢正文注意力</p>
    </aside>
    <div class="pdfdesk-reader-veil" data-reader-action="close-nav" aria-hidden="true"></div>
    <main class="pdfdesk-reader-main">
      <div class="pdfdesk-reader-preamble">${preamble}</div>
${pieces.join('\n')}
    </main>
  </div>
</div>`

  return { body: `${reading}\n`, css: `${NOTE_READER_CSS}\n${NOTE_READER_THEME_CSS}`, script: NOTE_READER_SCRIPT }
}

/**
 * The reading page's styles. All colour comes from the note document's own
 * `--note-*` palette (including its light and dark values); the cover's
 * matrix colours never leak into the reading surface.
 */
const NOTE_READER_CSS = `/* 笔记阅读页 · 一页一节 / 连读（2026-12-17）。 */
.pdfdesk-doc.pdfdesk-has-reader { width: 100%; max-width: none; margin: 0; padding: 0; }
.pdfdesk-has-reader .pdfdesk-reader { max-width: 1280px; margin: 0 auto; padding: 24px clamp(20px, 3.4vw, 48px) 96px; color: var(--note-text); }
.pdfdesk-has-reader .pdfdesk-reader-bar { position: sticky; top: 10px; z-index: 40; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 12px; width: 100%; max-width: 1080px; min-height: 48px; margin: 0 auto 22px; padding: 7px 10px; border: 1px solid var(--note-border); border-radius: 12px; background: var(--note-bg); box-shadow: 0 6px 22px color-mix(in srgb, var(--note-text) 7%, transparent); }
.pdfdesk-has-reader .pdfdesk-reader-bar-left, .pdfdesk-has-reader .pdfdesk-reader-tools { display: flex; align-items: center; gap: 6px; min-width: 0; }
.pdfdesk-has-reader .pdfdesk-reader-tools { justify-content: flex-end; }
.pdfdesk-has-reader .pdfdesk-reader-bar button { appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px; width: auto; height: 32px; margin: 0; padding: 0 11px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--note-text-sub); font: inherit; font-size: 13px; font-weight: 550; line-height: 1.4; white-space: nowrap; cursor: pointer; transition: background-color .16s ease, color .16s ease, border-color .16s ease; }
.pdfdesk-has-reader .pdfdesk-reader-bar button:hover { background: color-mix(in srgb, var(--note-text) 7%, transparent); color: var(--note-text); }
.pdfdesk-has-reader .pdfdesk-reader-home { color: var(--note-text) !important; font-weight: 650 !important; }
.pdfdesk-has-reader .pdfdesk-reader-position { justify-self: center; color: var(--note-text-sub); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; letter-spacing: .02em; }
.pdfdesk-has-reader .pdfdesk-reader-mode { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: 9px; background: color-mix(in srgb, var(--note-text) 5%, transparent); }
.pdfdesk-has-reader .pdfdesk-reader-mode button { height: 28px; padding: 0 10px; }
.pdfdesk-has-reader .pdfdesk-reader-mode button[aria-pressed="true"] { background: color-mix(in srgb, var(--note-link) 13%, transparent); color: var(--note-link); font-weight: 650; }
.pdfdesk-has-reader .pdfdesk-reader-print { border-color: var(--note-border) !important; color: var(--note-text) !important; }
.pdfdesk-has-reader .pdfdesk-reader-bar button:focus-visible, .pdfdesk-has-reader .pdfdesk-reader-nav button:focus-visible, .pdfdesk-has-reader .pdfdesk-reader-nav a:focus-visible, .pdfdesk-has-reader .pdfdesk-reading-next:focus-visible { outline: 2px solid var(--note-link); outline-offset: 2px; }
.pdfdesk-has-reader .pdfdesk-reader-drawer-toggle, .pdfdesk-has-reader .pdfdesk-reader-nav-close { display: none !important; }

/* C (2026-12-19): in-page find for the note page — a top-bar entry, one
   wrapping find row inside the same sticky bar, and hit highlighting. The bar
   is dark in both note themes, so the row uses the same light-on-dark inks as
   its neighbouring controls; the highlight colours are spelled out for both
   themes because variables inside ::highlight are not dependable. */
.pdfdesk-has-reader .pdfdesk-reader-bar button.pdfdesk-reader-find-toggle { color: #f1f4e7; }
.pdfdesk-has-reader .pdfdesk-reader-bar button.pdfdesk-reader-find-toggle[aria-expanded="true"] { background: rgba(223,255,82,.12); color: #f1f4e7; }
.pdfdesk-has-reader .pdfdesk-reader-find { grid-column: 1 / -1; display: flex; align-items: center; gap: 6px; min-width: 0; margin-top: 2px; padding-top: 7px; border-top: 1px solid rgba(241,244,231,.14); }
.pdfdesk-has-reader .pdfdesk-reader-find[hidden] { display: none !important; }
.pdfdesk-has-reader .pdfdesk-reader-find input.pdfdesk-reader-find-input { flex: 1 1 180px; width: auto; min-width: 0; height: 32px; box-sizing: border-box; margin: 0; padding: 0 10px; border: 1px solid rgba(241,244,231,.24); border-radius: 8px; background: rgba(241,244,231,.07); color: #f1f4e7; font: inherit; font-size: 13px; font-weight: 500; line-height: 1.4; }
.pdfdesk-has-reader .pdfdesk-reader-find input.pdfdesk-reader-find-input::placeholder { color: rgba(241,244,231,.46); }
.pdfdesk-has-reader .pdfdesk-reader-find input.pdfdesk-reader-find-input:focus-visible { outline: 2px solid #dce9a0; outline-offset: 1px; border-color: rgba(220,233,160,.6); }
.pdfdesk-has-reader .pdfdesk-reader-find-count { flex: none; min-width: 44px; color: #b9c8b6; font-size: 12px; font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.pdfdesk-has-reader .pdfdesk-reader-find-count:empty { display: none; }
.pdfdesk-has-reader .pdfdesk-reader-find button { flex: none; width: 32px; padding: 0; font-size: 15px; line-height: 1; }
.pdfdesk-has-reader .pdfdesk-reader-find button:disabled { opacity: .38; }
::highlight(pdfdesk-note-find) { background-color: #ffe680; color: #17231e; }
::highlight(pdfdesk-note-find-current) { background-color: #2b4cff; color: #fbfbf3; }
html[data-theme="dark"] ::highlight(pdfdesk-note-find) { background-color: rgba(220,233,160,.36); color: #f1f4e7; }
html[data-theme="dark"] ::highlight(pdfdesk-note-find-current) { background-color: #dce9a0; color: #17231e; }
/* Hidden-Highlight-API fallback: mark the hit block (or formula atom) itself
   instead of wrapping text, so the page DOM is never rewritten. */
.pdfdesk-find-hit { background: #ffe680 !important; color: #17231e !important; border-radius: 2px; }
.pdfdesk-find-current { background: #2b4cff !important; color: #fbfbf3 !important; outline: 2px solid #2b4cff; outline-offset: 1px; }
html[data-theme="dark"] .pdfdesk-find-hit { background: rgba(220,233,160,.36) !important; color: #f1f4e7 !important; }
html[data-theme="dark"] .pdfdesk-find-current { background: #dce9a0 !important; color: #17231e !important; outline-color: #dce9a0; }

.pdfdesk-has-reader .pdfdesk-reader-grid { display: grid; grid-template-columns: minmax(236px, 288px) minmax(0, 760px); justify-content: center; align-items: start; gap: 32px; }
.pdfdesk-has-reader .pdfdesk-reader-nav { position: sticky; top: 86px; align-self: start; max-height: calc(100vh - 110px); overflow-y: auto; padding: 20px 12px 16px; border: 1px solid var(--note-border); border-radius: 16px; background: var(--note-toc-bg); scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--note-text) 20%, transparent) transparent; }
.pdfdesk-has-reader .pdfdesk-reader-nav-head { display: flex; align-items: baseline; gap: 8px; padding: 0 8px; }
.pdfdesk-has-reader .pdfdesk-reader-nav-title { color: var(--note-heading); font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
.pdfdesk-has-reader .pdfdesk-reader-nav-total { margin-left: auto; color: var(--note-text-sub); font-size: 12px; }
.pdfdesk-has-reader .pdfdesk-reader-nav-hint { margin: 4px 8px 14px; color: var(--note-text-sub); font-size: 12px; line-height: 1.55; }
.pdfdesk-has-reader .pdfdesk-reader-nav-list, .pdfdesk-has-reader .pdfdesk-reader-nav-sub { list-style: none; margin: 0; padding: 0; }
.pdfdesk-has-reader .pdfdesk-reader-nav-item { margin: 2px 0; }
.pdfdesk-has-reader .pdfdesk-reader-nav a { color: inherit; text-decoration: none; }
.pdfdesk-has-reader .pdfdesk-reader-nav-link { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: baseline; column-gap: 8px; padding: 9px 8px; border-radius: 9px; color: var(--note-text); font-size: 13px; line-height: 1.45; transition: background-color .16s ease, color .16s ease; }
.pdfdesk-has-reader .pdfdesk-reader-nav-link:hover { background: color-mix(in srgb, var(--note-text) 6%, transparent); }
.pdfdesk-has-reader .pdfdesk-reader-nav-no { color: var(--note-text-sub); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pdfdesk-has-reader .pdfdesk-reader-nav-name { min-width: 0; overflow-wrap: anywhere; font-weight: 550; }
.pdfdesk-has-reader .pdfdesk-reader-nav-count { color: var(--note-text-sub); font-size: 11px; white-space: nowrap; }
.pdfdesk-has-reader .pdfdesk-reader-nav-item.is-current > .pdfdesk-reader-nav-link { background: color-mix(in srgb, var(--note-link) 11%, transparent); color: var(--note-link); box-shadow: none; }
.pdfdesk-has-reader .pdfdesk-reader-nav-item.is-current > .pdfdesk-reader-nav-link .pdfdesk-reader-nav-no, .pdfdesk-has-reader .pdfdesk-reader-nav-item.is-current > .pdfdesk-reader-nav-link .pdfdesk-reader-nav-count { color: color-mix(in srgb, var(--note-link) 78%, var(--note-text)); }
.pdfdesk-has-reader .pdfdesk-reader-nav-item.is-current > .pdfdesk-reader-nav-link .pdfdesk-reader-nav-name { font-weight: 650; }
.pdfdesk-has-reader .pdfdesk-reader-nav-sub { margin: 1px 0 8px 17px; padding: 1px 0 1px 10px; border-left: 1px solid var(--note-border); }
.pdfdesk-has-reader .pdfdesk-reader-nav-item:not(.is-current) .pdfdesk-reader-nav-sub, .pdfdesk-has-reader .pdfdesk-reader[data-reader-mode="flow"] .pdfdesk-reader-nav-sub { display: none; }
.pdfdesk-has-reader .pdfdesk-reader-nav-sub button { appearance: none; display: block; width: 100%; padding: 4px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--note-text-sub); font: inherit; font-size: 12px; line-height: 1.5; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.pdfdesk-has-reader .pdfdesk-reader-nav-sub button:hover { color: var(--note-text); background: color-mix(in srgb, var(--note-text) 6%, transparent); }
.pdfdesk-has-reader .pdfdesk-reader-nav-foot { margin: 18px 8px 0; padding-top: 12px; border-top: 1px solid var(--note-border); color: var(--note-text-sub); font-size: 11px; line-height: 1.55; }
.pdfdesk-has-reader .pdfdesk-reader-veil { display: none; }

.pdfdesk-has-reader .pdfdesk-reader-main { min-width: 0; }
.pdfdesk-has-reader .pdfdesk-reader-preamble > .pdfdesk-toc, .pdfdesk-has-reader .pdfdesk-reader-preamble > h1 { display: none; }
.pdfdesk-has-reader .pdfdesk-reading-section.is-aux { display: none; }
.pdfdesk-has-reader .pdfdesk-reading-section.is-off { display: none; }
.pdfdesk-has-reader .pdfdesk-reading-section { scroll-margin-top: 92px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section > h2[id] { scroll-margin-top: 86px; }
.pdfdesk-has-reader .pdfdesk-reading-section > h2 { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; margin: 4px 0 22px; padding: 0 0 16px; border-bottom: 1.5px solid var(--note-heading); color: var(--note-heading); font-size: clamp(26px, 2.55vw, 36px); font-weight: 750; line-height: 1.25; letter-spacing: -.03em; }
.pdfdesk-has-reader .pdfdesk-reading-section > h2 > .pdfdesk-sec-act { display: inline-flex; align-items: center; justify-content: center; gap: 5px; width: auto; height: 32px; margin-left: auto; padding: 0 11px; border: 1px solid color-mix(in srgb, var(--note-link) 34%, transparent); border-radius: 8px; background: transparent; color: var(--note-link); font: inherit; font-size: 12px; font-weight: 650; letter-spacing: .01em; line-height: 1; white-space: nowrap; opacity: 1; vertical-align: middle; }
.pdfdesk-has-reader .pdfdesk-reading-section > h2 > .pdfdesk-sec-act::after { content: "发现并填充本节卡片"; }
.pdfdesk-has-reader .pdfdesk-reading-section > h2 > .pdfdesk-sec-act > svg { width: 14px; height: 14px; }
.pdfdesk-has-reader .pdfdesk-reading-section > h2 > .pdfdesk-sec-act:hover { background: color-mix(in srgb, var(--note-link) 10%, transparent); color: var(--note-link); opacity: 1; }
.pdfdesk-has-reader .pdfdesk-reading-section > h2 > .pdfdesk-sec-act:focus-visible { outline: 2px solid var(--note-link); outline-offset: 2px; }

.pdfdesk-has-reader .pdfdesk-reading-next { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin: 28px 0 0; padding: 14px 18px; border: 1px solid color-mix(in srgb, var(--note-link) 34%, transparent); border-radius: 12px; background: color-mix(in srgb, var(--note-link) 7%, transparent); color: var(--note-link); text-decoration: none; line-height: 1.45; transition: background-color .16s ease, border-color .16s ease; }
.pdfdesk-has-reader .pdfdesk-reading-next:hover { background: color-mix(in srgb, var(--note-link) 11%, transparent); border-color: color-mix(in srgb, var(--note-link) 48%, transparent); }
.pdfdesk-has-reader .pdfdesk-reading-next-label { color: var(--note-text-sub); font-size: 12px; }
.pdfdesk-has-reader .pdfdesk-reading-next-label strong { margin-left: 4px; color: var(--note-link); font-size: 13px; font-weight: 650; }
.pdfdesk-has-reader .pdfdesk-reading-next-go { display: inline-flex; align-items: center; gap: 8px; color: var(--note-link); font-size: 13px; font-weight: 650; white-space: nowrap; }
.pdfdesk-has-reader .pdfdesk-reading-next-go::after { content: "→"; font-size: 15px; line-height: 1; }
.pdfdesk-has-reader .pdfdesk-reading-next--end .pdfdesk-reading-next-go::after { content: "↑"; }
.pdfdesk-has-reader .pdfdesk-reader[data-reader-mode="flow"] .pdfdesk-reading-next { display: none; }

/* Cards inside the reading page: lighter frames, a clear type mark, prose-first
   spacing, and the card actions become one quiet row at the card's foot instead
   of floating circles over the text. */
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co:not(.pdfdesk-co--anchor) {
  margin: 16px 0; padding: 18px 20px 14px; border: 1px solid color-mix(in srgb, var(--note-text) 10%, transparent); border-radius: 14px; background: color-mix(in srgb, var(--note-co-bg) 82%, var(--note-bg)); box-shadow: 0 1px 2px color-mix(in srgb, var(--note-text) 7%, transparent); --co-pad-y: 18px; --co-pad-x: 20px;
}
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co:not(.pdfdesk-co--anchor):not(.pdfdesk-co--details) { display: flex; flex-wrap: wrap; align-items: center; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > *:not(.pdfdesk-act-group):not(.pdfdesk-act-block):not(.pdfdesk-co-title) { flex: 1 0 100%; min-width: 0; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-co-title { display: flex; flex: 1 0 100%; align-items: center; flex-wrap: wrap; gap: 8px; min-height: 0; margin: 0 0 12px; padding: 0 0 10px; border: 0; border-bottom: 1px solid color-mix(in srgb, var(--co-ink, var(--note-co-edge)) 18%, transparent); border-radius: 0; background: transparent; color: var(--co-ink, var(--note-co-title)); font-size: 13px; font-weight: 650; line-height: 1.45; letter-spacing: .02em; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-co-title::before { content: ""; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--co-ink, var(--note-link)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--co-ink, var(--note-link)) 14%, transparent); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-co-title > .pdfdesk-co-title-text { flex: 1 1 auto; min-width: 0; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > p { margin: 8px 0; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > p:first-of-type { margin-top: 0; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-math-block { margin: 12px 0; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group, .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block { position: static; top: auto; right: auto; order: 20; margin-top: 10px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 2px; margin-left: auto; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block { display: inline-flex; align-items: center; justify-content: center; margin-left: 2px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act, .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block { display: inline-flex; align-items: center; justify-content: center; gap: 5px; width: auto; height: 28px; padding: 0 8px; border: 0; border-radius: 7px; background: transparent; color: var(--note-text-sub); font: inherit; font-size: 12px; font-weight: 550; line-height: 1; white-space: nowrap; opacity: .9; cursor: pointer; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act:hover, .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block:hover { background: color-mix(in srgb, var(--note-text) 7%, transparent); color: var(--note-text); opacity: 1; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act:focus-visible, .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block:focus-visible { outline: 2px solid var(--note-link); outline-offset: 1px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act > svg, .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block > svg { width: 14px; height: 14px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act::after, .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block::after { content: ""; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act[data-pdfdesk-action="walk"]::after, .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block[data-pdfdesk-action="walk"]::after { content: "按例子的证明"; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act[data-pdfdesk-action="check"]::after { content: "生成习题"; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group > .pdfdesk-act[data-pdfdesk-action="reload-card"]::after { content: "重载"; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block[data-pdfdesk-action="hide-block"]::after { content: "隐藏"; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block[data-pdfdesk-action="restore-block"]::after { content: "恢复"; }

/* Examples keep their own green family and consecutive run, with the same
   refined radius and restrained border as the other cards. */
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example { padding: 14px 16px; border: 1px solid color-mix(in srgb, var(--note-co-example-ink) 22%, transparent); border-left: 3px solid var(--note-co-example-ink); border-radius: 12px; background: color-mix(in srgb, var(--note-co-example-ink) 7%, var(--note-co-bg)); --co-pad-y: 14px; --co-pad-x: 16px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example > .pdfdesk-co-title { border-bottom-color: color-mix(in srgb, var(--note-co-example-ink) 20%, transparent); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example > .pdfdesk-co-title::before { background: var(--note-co-example-ink); box-shadow: 0 0 0 3px color-mix(in srgb, var(--note-co-example-ink) 14%, transparent); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co.pdfdesk-example-group--first, .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co.pdfdesk-example-group--mid, .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co.pdfdesk-example-group--last { border-radius: 0; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co.pdfdesk-example-group--first { border-top-left-radius: 12px; border-top-right-radius: 12px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co.pdfdesk-example-group--last { border-bottom-left-radius: 12px; border-bottom-right-radius: 12px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co.pdfdesk-example-group--mid, .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co.pdfdesk-example-group--last { margin-top: 8px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example .pdfdesk-co-grouphead { margin-bottom: 8px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--example .pdfdesk-example-group-toggle { height: 24px; margin-left: 4px; padding: 0 8px; border-radius: 6px; font-size: 11px; line-height: 24px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--skeleton { border-style: dashed; border-color: color-mix(in srgb, var(--note-text) 20%, transparent); background: transparent; box-shadow: none; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--anchor { margin: 0; padding: 0; }

/* T-20261218-37: 我的感悟 — user-written reflections, the hover seam that adds
   one beside a card, and the in-page editor overlay. The reflection card keeps
   the note's frame above and takes the accent colour so it reads as the
   reader's own words; the seam and the edit row never print. */
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--reflection { border-color: color-mix(in srgb, var(--note-link) 26%, transparent); background: color-mix(in srgb, var(--note-link) 5%, var(--note-bg)); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--reflection > .pdfdesk-co-title { --co-ink: color-mix(in srgb, var(--note-link) 62%, var(--note-text)); color: var(--co-ink); border-bottom-color: color-mix(in srgb, var(--co-ink) 24%, transparent); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--reflection > .pdfdesk-co-title::before { background: var(--co-ink); box-shadow: 0 0 0 3px color-mix(in srgb, var(--co-ink) 14%, transparent); }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co--reflection.pdfdesk-reflection--deleted { opacity: .62; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-reflection-actions { display: flex; flex: 1 0 100%; flex-wrap: wrap; justify-content: flex-end; gap: 2px; margin-top: 8px; }
.pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-reflection-source { display: none !important; }
.pdfdesk-has-reader .pdfdesk-reflection-seam { margin: 4px 0; }
.pdfdesk-has-reader .pdfdesk-reflection-add { position: relative; appearance: none; display: flex; align-items: center; justify-content: center; width: 100%; height: 24px; margin: 0; padding: 0; border: 0; border-radius: 0; background: transparent; color: var(--note-text-sub); font: inherit; cursor: pointer; opacity: .55; transition: opacity .15s ease, color .15s ease; }
.pdfdesk-has-reader .pdfdesk-reflection-add::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; border-top: 1px dashed color-mix(in srgb, currentColor 45%, transparent); }
.pdfdesk-has-reader .pdfdesk-reflection-plus { position: relative; z-index: 1; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 50%; background: var(--note-bg); color: inherit; font-size: 16px; font-weight: 400; line-height: 1; }
.pdfdesk-has-reader .pdfdesk-reflection-add:hover, .pdfdesk-has-reader .pdfdesk-reflection-add:focus-visible { opacity: 1; color: var(--note-link); }
.pdfdesk-has-reader .pdfdesk-reflection-add:focus-visible { outline: 2px solid var(--note-link); outline-offset: 2px; }
@media (hover: none) { .pdfdesk-has-reader .pdfdesk-reflection-add { opacity: .75; } }
.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-reflection-seam { display: none; }
.pdfdesk-has-reader .pdfdesk-reader[data-reflection-add="on"] .pdfdesk-reflection-seam { display: block; }
.pdfdesk-has-reader .pdfdesk-reader-bar button.pdfdesk-reader-reflection[aria-pressed="true"] { background: color-mix(in srgb, var(--note-link) 13%, transparent); color: var(--note-link); font-weight: 650; }
.pdfdesk-reflection-editor { position: fixed; inset: 0; z-index: 90; display: flex; align-items: center; justify-content: center; padding: 24px; background: rgba(10,18,14,.48); }
.pdfdesk-reflection-editor[hidden] { display: none; }
.pdfdesk-reflection-editor-card { box-sizing: border-box; width: min(560px, 100%); max-height: calc(100vh - 48px); overflow: auto; padding: 20px; border: 1px solid var(--note-border); border-radius: 12px; background: var(--note-co-bg); color: var(--note-text); box-shadow: 0 18px 50px rgba(5,12,8,.28); }
.pdfdesk-reflection-editor-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--note-border); }
.pdfdesk-reflection-editor-head strong { display: inline-flex; align-items: center; gap: 8px; color: var(--note-link); font-family: "Noto Serif SC", "Songti SC", "SimSun", serif; font-size: 18px; font-weight: 700; line-height: 1.3; }
.pdfdesk-reflection-editor-head strong::before { content: "悟"; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; background: color-mix(in srgb, var(--note-link) 14%, transparent); color: var(--note-link); font-family: "Bahnschrift", "Microsoft YaHei", sans-serif; font-size: 12px; font-weight: 700; line-height: 1; }
.pdfdesk-reflection-editor-head button { appearance: none; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--note-text-sub); font: inherit; font-size: 22px; line-height: 1; cursor: pointer; }
.pdfdesk-reflection-editor-head button:hover { background: color-mix(in srgb, var(--note-text) 7%, transparent); color: var(--note-text); }
.pdfdesk-reflection-editor-hint { margin: 0 0 12px; color: var(--note-text-sub); font-size: 12px; line-height: 1.6; }
.pdfdesk-reflection-input { display: block; box-sizing: border-box; width: 100%; min-height: 200px; padding: 12px; border: 1px solid var(--note-border-strong); border-radius: 10px; background: var(--note-bg); color: var(--note-text); font: inherit; font-size: 14px; line-height: 1.7; resize: vertical; caret-color: var(--note-link); }
.pdfdesk-reflection-input::placeholder { color: color-mix(in srgb, var(--note-text-sub) 78%, transparent); }
.pdfdesk-reflection-input:focus-visible { outline: 2px solid var(--note-link); outline-offset: 1px; border-color: var(--note-link); }
.pdfdesk-reflection-editor-error { margin: 8px 0 0; color: var(--type-remark, #a24545); font-size: 12px; }
.pdfdesk-reflection-editor-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.pdfdesk-reflection-editor-actions button { appearance: none; display: inline-flex; align-items: center; justify-content: center; height: 32px; padding: 0 14px; border: 1px solid var(--note-border-strong); border-radius: 8px; background: transparent; color: var(--note-text); font: inherit; font-size: 13px; font-weight: 550; cursor: pointer; }
.pdfdesk-reflection-editor-actions button:hover { background: color-mix(in srgb, var(--note-text) 7%, transparent); }
.pdfdesk-reflection-editor-actions button[data-reflection-save] { border-color: var(--note-heading); background: var(--note-heading); color: var(--note-bg); font-weight: 650; }
.pdfdesk-reflection-editor-actions button[data-reflection-save]:hover { background: color-mix(in srgb, var(--note-heading) 88%, var(--note-link)); border-color: color-mix(in srgb, var(--note-heading) 88%, var(--note-link)); }
.pdfdesk-reflection-editor-actions button[data-reflection-delete] { margin-right: auto; border-color: transparent; color: var(--type-remark, #a24545); }
.pdfdesk-reflection-editor-actions button[data-reflection-delete]:hover { background: color-mix(in srgb, var(--type-remark, #a24545) 10%, transparent); }
.pdfdesk-reflection-editor-actions button:disabled { opacity: .55; cursor: default; }
.pdfdesk-reflection-editor [hidden] { display: none !important; }

@media (max-width: 1080px) {
  .pdfdesk-has-reader .pdfdesk-reader { padding: 16px 16px 72px; }
  .pdfdesk-has-reader .pdfdesk-reader-bar { top: 8px; grid-template-columns: minmax(0, 1fr) auto auto; gap: 6px; padding: 6px 8px; }
  .pdfdesk-has-reader .pdfdesk-reader-bar { max-width: 760px; }
  .pdfdesk-has-reader .pdfdesk-reader-home, .pdfdesk-has-reader .pdfdesk-reader-print { display: none !important; }
  .pdfdesk-has-reader .pdfdesk-reader-drawer-toggle { display: inline-flex !important; border-color: rgba(223,255,82,.35) !important; background: rgba(241,244,231,.06); color: #f1f4e7 !important; }
  .pdfdesk-has-reader .pdfdesk-reader-grid { grid-template-columns: minmax(0, 760px); gap: 0; }
  .pdfdesk-has-reader .pdfdesk-reader-nav { position: fixed; z-index: 70; top: 0; bottom: 0; left: 0; width: min(88vw, 340px); height: 100vh; height: 100dvh; max-height: 100vh; max-height: 100dvh; padding: 20px 14px 24px; border: 0; border-right: 1px solid var(--note-border); border-radius: 0; background: var(--note-bg); box-shadow: 12px 0 36px color-mix(in srgb, var(--note-text) 16%, transparent); transform: translateX(-104%); visibility: hidden; transition: transform .18s ease, visibility .18s ease; }
  .pdfdesk-has-reader .pdfdesk-reader[data-reader-nav="open"] .pdfdesk-reader-nav { transform: translateX(0); visibility: visible; }
  .pdfdesk-has-reader .pdfdesk-reader-nav-close { display: inline-flex !important; margin-left: 4px; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--note-text-sub); font-size: 22px; line-height: 1; cursor: pointer; }
  .pdfdesk-has-reader .pdfdesk-reader-nav-close:hover { background: color-mix(in srgb, var(--note-text) 7%, transparent); color: var(--note-text); }
  .pdfdesk-has-reader .pdfdesk-reader-veil { display: block; position: fixed; inset: 0; z-index: 60; background: color-mix(in srgb, var(--note-heading) 34%, transparent); opacity: 0; visibility: hidden; transition: opacity .18s ease, visibility .18s ease; }
  .pdfdesk-has-reader .pdfdesk-reader[data-reader-nav="open"] .pdfdesk-reader-veil { opacity: 1; visibility: visible; }
}
@media (max-width: 620px) {
  .pdfdesk-has-reader .pdfdesk-reader { padding: 12px 12px 60px; }
  .pdfdesk-has-reader .pdfdesk-reader-bar { position: sticky; display: flex; flex-wrap: wrap; align-items: center; column-gap: 6px; row-gap: 4px; margin-bottom: 18px; }
  .pdfdesk-has-reader .pdfdesk-reader-position { margin-left: auto; }
  .pdfdesk-has-reader .pdfdesk-reader-tools { flex: 1 1 100%; flex-wrap: wrap; justify-content: flex-start; }
  .pdfdesk-has-reader .pdfdesk-reader-find { flex: 1 1 100%; }
  .pdfdesk-has-reader .pdfdesk-reader-bar button { height: 30px; padding: 0 8px; font-size: 12px; }
  .pdfdesk-has-reader .pdfdesk-reader-mode { padding: 1px; }
  .pdfdesk-has-reader .pdfdesk-reader-mode button { height: 26px; padding: 0 7px; }
  .pdfdesk-has-reader .pdfdesk-reader-position { font-size: 11px; }
  .pdfdesk-has-reader .pdfdesk-reader-find { gap: 4px; }
  .pdfdesk-has-reader .pdfdesk-reader-find input.pdfdesk-reader-find-input { height: 30px; padding: 0 8px; font-size: 12px; }
  .pdfdesk-has-reader .pdfdesk-reader-find button { width: 30px; }
  .pdfdesk-has-reader .pdfdesk-reader-find-count { min-width: 36px; font-size: 11px; }
  .pdfdesk-has-reader .pdfdesk-reading-section > h2 { margin-bottom: 16px; padding-bottom: 12px; font-size: 25px; }
  .pdfdesk-has-reader .pdfdesk-reading-section > h2 > .pdfdesk-sec-act { height: 30px; padding: 0 9px; }
  .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co:not(.pdfdesk-co--anchor) { padding: 16px 15px 12px; border-radius: 12px; }
  .pdfdesk-has-reader .pdfdesk-reading-next { margin-top: 22px; padding: 12px 14px; gap: 8px; }
  .pdfdesk-has-reader .pdfdesk-reading-next-label strong { display: block; margin: 2px 0 0; }
}
@media (prefers-reduced-motion: reduce) {
  .pdfdesk-has-reader .pdfdesk-reader *, .pdfdesk-has-reader .pdfdesk-reading-next { transition-duration: .01ms !important; }
}
@media print {
  .pdfdesk-doc.pdfdesk-has-reader { width: auto !important; max-width: none !important; padding: 0 !important; }
  .pdfdesk-has-reader .pdfdesk-reader { max-width: none !important; margin: 0 !important; padding: 0 !important; }
  .pdfdesk-has-reader .pdfdesk-reader-bar, .pdfdesk-has-reader .pdfdesk-reader-nav, .pdfdesk-has-reader .pdfdesk-reader-veil, .pdfdesk-has-reader .pdfdesk-reading-next, .pdfdesk-has-reader .pdfdesk-reading-next--end { display: none !important; }
  .pdfdesk-has-reader .pdfdesk-reader-grid { display: block !important; }
  .pdfdesk-has-reader .pdfdesk-reading-section.is-off { display: block !important; }
  .pdfdesk-has-reader .pdfdesk-reading-section.is-aux { display: none !important; }
  .pdfdesk-has-reader .pdfdesk-reading-section > h2 > .pdfdesk-sec-act { display: none !important; }
  .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-group, .pdfdesk-doc.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-co > .pdfdesk-act-block { display: none !important; }
  .pdfdesk-has-reader .pdfdesk-reflection-seam, .pdfdesk-has-reader .pdfdesk-reflection-actions, .pdfdesk-reflection-editor { display: none !important; }
  .pdfdesk-has-reader .pdfdesk-reader-find, .pdfdesk-has-reader .pdfdesk-reader-find-toggle { display: none !important; }
  ::highlight(pdfdesk-note-find), ::highlight(pdfdesk-note-find-current) { background-color: transparent !important; color: inherit !important; }
  .pdfdesk-find-hit, .pdfdesk-find-current { background: transparent !important; color: inherit !important; outline: none !important; }
}
`

/**
 * The tiny in-page controller for the reading shell. It only reads/writes this
 * page's own DOM and `window.name` (best effort, to keep the section/mode
 * across the host's 全部/节选 reload); it sends no messages and performs no
 * network access or storage access. Links keep their real hrefs for no-JS use.
 */
const NOTE_READER_SCRIPT = `(function () {
  'use strict';
  var html = document.documentElement;
  /* Hover/focus explanations for the note page's controls. One fixed layer
     attached to <body> so the overflow menu and card frames never clip it;
     every label comes from data-tip and is written with textContent. */
  var TIP_ID = 'pdfdesk-hover-tip';
  var TIP_GAP = 8;
  var ACTION_TIPS = {
    walk: '用例子里的思路一步步写出这个条目的证明',
    check: '就这个条目生成几道新习题检验理解',
    'reload-card': '只重新生成这一张卡，不重跑整节',
    'hide-block': '隐藏这一块，可在“全部”视图恢复',
    'restore-block': '恢复显示这一块',
    'answer-again': '重新生成这张卡的回答',
    'exercise-solve': '选择题目让 AI 生成解答',
      'generate-section': '发现并填充本节卡片（扫描本节定义并补写缺卡）',
    'hide-example-group': '隐藏这一组例子（全部条目），可在“全部”视图恢复',
    'restore-example-group': '恢复显示这一组例子',
    'ext-math-figure-open': '在插图面板中打开这张插图',
    'open-chat': '跳到这条回答在对话里的位置',
    'open-exercise': '打开这道习题的习题页'
  };
  var hoverTip = document.createElement('div');
  hoverTip.className = 'pdfdesk-hover-tip';
  hoverTip.id = TIP_ID;
  hoverTip.setAttribute('role', 'tooltip');
  hoverTip.hidden = true;
  document.body.appendChild(hoverTip);
  var tipTarget = null;
  var tipOldDescribedBy = '';
  function actionTipFor(node) {
    var action = node.getAttribute('data-pdfdesk-action') || '';
    if (action === 'toggle-example-group') {
      return String(node.textContent || '').indexOf('全部展开') !== -1
        ? '展开这一组全部例子' : '收起这一组全部例子';
    }
    return ACTION_TIPS[action] || '';
  }
  function tipTextOf(node) {
    if (node === null || node === undefined || typeof node.getAttribute !== 'function') return '';
    var action = node.getAttribute('data-pdfdesk-action');
    if (action === 'toggle-example-group') return actionTipFor(node);
    var text = node.getAttribute('data-tip');
    return typeof text === 'string' ? text : '';
  }
  function tipNodeAt(target) {
    if (target === null || target === undefined || typeof target.closest !== 'function') return null;
    var node = target.closest('[data-tip]');
    return node !== null && tipTextOf(node) !== '' ? node : null;
  }
  function hideTip() {
    if (tipTarget !== null) {
      if (tipOldDescribedBy === '') tipTarget.removeAttribute('aria-describedby');
      else tipTarget.setAttribute('aria-describedby', tipOldDescribedBy);
      tipTarget = null;
      tipOldDescribedBy = '';
    }
    if (hoverTip.hidden !== true) {
      hoverTip.hidden = true;
      hoverTip.textContent = '';
    }
  }
  function placeTip(node, inMenu) {
    var rect = node.getBoundingClientRect();
    var vw = window.innerWidth || document.documentElement.clientWidth || 0;
    var vh = window.innerHeight || document.documentElement.clientHeight || 0;
    var width = hoverTip.offsetWidth;
    var height = hoverTip.offsetHeight;
    var left = rect.left + ((rect.width - width) / 2);
    var top = rect.top - height - TIP_GAP;
    if (inMenu) {
      var beside = rect.left - width - TIP_GAP;
      if (beside >= TIP_GAP) {
        left = beside;
        top = rect.top + ((rect.height - height) / 2);
      } else {
        left = rect.left + ((rect.width - width) / 2);
      }
    }
    if (top < TIP_GAP) top = rect.bottom + TIP_GAP;
    if (top + height > vh - TIP_GAP) top = vh - height - TIP_GAP;
    if (top < TIP_GAP) top = TIP_GAP;
    if (left < TIP_GAP) left = TIP_GAP;
    if (left + width > vw - TIP_GAP) left = vw - width - TIP_GAP;
    if (left < TIP_GAP) left = TIP_GAP;
    hoverTip.style.left = Math.round(left) + 'px';
    hoverTip.style.top = Math.round(top) + 'px';
  }
  function showTip(node) {
    if (node === null || node === undefined || typeof node.getAttribute !== 'function') return;
    var text = tipTextOf(node);
    if (text === '') { hideTip(); return; }
    if (tipTarget === node && hoverTip.hidden !== true) return;
    if (tipTarget !== null) hideTip();
    tipTarget = node;
    tipOldDescribedBy = node.getAttribute('aria-describedby') || '';
    // A native title would double the explanation late; aria-label keeps the
    // accessible name. The tooltip itself is the description while it shows.
    if (node.getAttribute('title') !== null) node.removeAttribute('title');
    hoverTip.textContent = text;
    hoverTip.hidden = false;
    node.setAttribute('aria-describedby', TIP_ID);
    placeTip(node, typeof node.closest === 'function' && node.closest('.pdfdesk-host-menu') !== null);
  }
  function applyActionTips() {
    var actions = Array.prototype.slice.call(document.querySelectorAll('button[data-pdfdesk-action], a[data-pdfdesk-action]'));
    for (var index = 0; index < actions.length; index += 1) {
      var node = actions[index];
      if (node.getAttribute('data-tip') === null) {
        var text = actionTipFor(node);
        if (text !== '') node.setAttribute('data-tip', text);
      }
      if (node.getAttribute('data-tip') !== null && node.getAttribute('title') !== null) node.removeAttribute('title');
    }
    var tipped = Array.prototype.slice.call(document.querySelectorAll('[data-tip]'));
    for (var t = 0; t < tipped.length; t += 1) {
      if (tipped[t].getAttribute('title') !== null) tipped[t].removeAttribute('title');
    }
  }
  document.addEventListener('pointermove', function (event) {
    if (event.pointerType === 'touch') return;
    var node = tipNodeAt(event.target);
    if (node === null && typeof document.elementFromPoint === 'function'
      && typeof event.clientX === 'number' && typeof event.clientY === 'number') {
      // Disabled buttons swallow pointer events in some engines; the hit test
      // still finds them, so a disabled menu item keeps its explanation.
      node = tipNodeAt(document.elementFromPoint(event.clientX, event.clientY));
    }
    if (node === null) hideTip();
    else showTip(node);
  }, { passive: true });
  document.addEventListener('focusin', function (event) {
    var node = tipNodeAt(event.target);
    if (node === null) hideTip();
    else showTip(node);
  });
  document.addEventListener('focusout', hideTip);
  document.addEventListener('click', hideTip, true);
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') hideTip();
  }, true);
  window.addEventListener('scroll', hideTip, true);
  window.addEventListener('resize', hideTip);
  window.addEventListener('blur', hideTip);
  if (document.documentElement !== null) document.documentElement.addEventListener('pointerleave', hideTip);
  var root = document.querySelector('[data-pdfdesk-reader]');
  if (root === null) return;
  var sections = Array.prototype.slice.call(root.querySelectorAll('.pdfdesk-reading-section:not(.is-aux)'));
  if (sections.length === 0) return;
  var nav = root.querySelector('[data-reader-nav-panel]');
  var navToggle = root.querySelector('[data-reader-action="nav"]');
  var navItems = Array.prototype.slice.call(root.querySelectorAll('.pdfdesk-reader-nav-item'));
  var modeButtons = Array.prototype.slice.call(root.querySelectorAll('[data-reader-mode]'));
  var viewButtons = Array.prototype.slice.call(document.querySelectorAll('[data-reader-view]'));
  var docControls = root.querySelector('[data-reader-doc-controls]');
  var menu = document.querySelector('[data-reader-host-menu]');
  var menuToggles = Array.prototype.slice.call(document.querySelectorAll('[data-reader-menu-toggle]'));
  var position = root.querySelector('[data-reader-position]');
  var bar = root.querySelector('[data-reader-bar]');
  var narrow = null;
  try { narrow = window.matchMedia('(max-width: 1080px)'); } catch (error) {}
  function isNarrow() { return narrow !== null && narrow.matches === true; }
  var view = 'home';
  var current = 0;
  var mode = 'section';
  var positions = {};
  var ticking = false;
  var taskUi = null;
  var taskCard = null;
  var taskParts = null;
  var CARD_ADDRESS = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
  var JUMP_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 17 17 7"></path><path d="M8 7h9v9"></path></svg>';

  /* Copy a selection that contains KaTeX as Markdown/LaTeX while keeping the
     ordinary text around it. Engine copy reads only the visible KaTeX glyphs
     (subscripts and superscripts collapse into a flat string), so when at least
     one formula is selected this listener writes the source carried on
     .katex-html[data-pdfdesk-tex]: inline $…$, display $$…$$. A selection
     with no formula is left entirely to the browser. Only text/plain is
     written; storage and the page DOM are never touched. */
  var COPY_BLOCK_TAGS = { P: 1, DIV: 1, LI: 1, UL: 1, OL: 1, DL: 1, DT: 1, DD: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, DETAILS: 1, SUMMARY: 1, BLOCKQUOTE: 1, PRE: 1, TABLE: 1, THEAD: 1, TBODY: 1, TFOOT: 1, TR: 1, TD: 1, TH: 1, FIGURE: 1, FIGCAPTION: 1, SECTION: 1, ARTICLE: 1, HR: 1 };
  function copyMathOf(node) {
    if (node === null || node === undefined || typeof node.querySelector !== 'function') return '';
    var inner = node.querySelector('.katex-html');
    if (inner === null || inner === undefined || typeof inner.getAttribute !== 'function') return '';
    var tex = inner.getAttribute('data-pdfdesk-tex');
    return typeof tex === 'string' ? tex : '';
  }
  function copyMathIsDisplay(node) {
    return typeof node.closest === 'function'
      && node.closest('.katex-display, .pdfdesk-math-block, .pdfdesk-math-inline-display') !== null;
  }
  function copyMathAtoms(range) {
    var atoms = [];
    var nodes = document.querySelectorAll('.katex');
    for (var index = 0; index < nodes.length; index += 1) {
      var node = nodes[index];
      if (typeof range.intersectsNode !== 'function' || !range.intersectsNode(node)) continue;
      var tex = copyMathOf(node);
      if (tex === '') continue;
      atoms.push({ node: node, tex: tex, display: copyMathIsDisplay(node) });
    }
    return atoms;
  }
  function copyContains(node, container) {
    if (node === container) return true;
    return typeof node.contains === 'function' && node.contains(container);
  }
  function copySerializeNode(node, out, state) {
    if (node === null || node === undefined) return;
    if (node.nodeType === 3) { out.push(node.nodeValue || ''); return; }
    if (node.nodeType !== 1) return;
    var tag = String(node.tagName || '').toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') return;
    if (tag === 'BR') { out.push('\\n'); return; }
    if (typeof node.classList !== 'undefined' && node.classList !== null
      && typeof node.classList.contains === 'function' && node.classList.contains('katex')) {
      var atom = state.index < state.atoms.length ? state.atoms[state.index] : null;
      state.index += 1;
      var tex = atom === null ? copyMathOf(node) : atom.tex;
      if (tex === '') { out.push(String(node.textContent || '')); return; }
      var display = atom === null ? copyMathIsDisplay(node) : atom.display;
      if (display === true) out.push('\\n\\n$$' + tex + '$$\\n\\n');
      else out.push('$' + tex + '$');
      return;
    }
    var block = COPY_BLOCK_TAGS[tag] === 1;
    if (block) out.push('\\n');
    var child = node.firstChild;
    while (child !== null && child !== undefined) {
      copySerializeNode(child, out, state);
      child = child.nextSibling;
    }
    if (block) out.push('\\n');
  }
  function copySelectionAsLatex() {
    if (typeof window.getSelection !== 'function') return '';
    var selection = window.getSelection();
    if (selection === null || selection === undefined || selection.rangeCount === 0 || selection.isCollapsed === true) return '';
    var range = selection.getRangeAt(0);
    var atoms = copyMathAtoms(range);
    if (atoms.length === 0) return '';
    var cut = range.cloneRange();
    if (copyContains(atoms[0].node, range.startContainer)) cut.setStartBefore(atoms[0].node);
    var last = atoms[atoms.length - 1];
    if (copyContains(last.node, range.endContainer)) cut.setEndAfter(last.node);
    var selected = copyMathAtoms(cut);
    var fragment = cut.cloneContents();
    var out = [];
    var state = { atoms: selected, index: 0 };
    var child = fragment.firstChild;
    while (child !== null && child !== undefined) {
      copySerializeNode(child, out, state);
      child = child.nextSibling;
    }
    var text = out.join('').replace(/\\r\\n?/gu, '\\n').replace(/[ \\t]+\\n/gu, '\\n').replace(/\\n{3,}/gu, '\\n\\n');
    return text.replace(/^\\n+|\\n+$/gu, '');
  }
  document.addEventListener('copy', function (event) {
    var text = copySelectionAsLatex();
    if (text === '') return;
    var clipboard = event.clipboardData;
    if (clipboard === null || clipboard === undefined || typeof clipboard.setData !== 'function') return;
    try {
      clipboard.setData('text/plain', text);
      if (typeof event.preventDefault === 'function') event.preventDefault();
    } catch (error) {}
  });

  function anchorOf(section) { return section.getAttribute('data-pdfdesk-section') || ''; }
  function indexOfAnchor(anchor) {
    for (var index = 0; index < sections.length; index += 1) {
      if (anchorOf(sections[index]) === anchor) return index;
    }
    return -1;
  }
  function signature() { return mode + '|' + anchorOf(sections[current]); }
  function recordPosition() {
    var top = Math.max(0, Math.round(window.scrollY || 0));
    positions[signature()] = top;
  }
  function saveState() {
    try {
      var payload = { view: view, current: anchorOf(sections[current]), mode: mode, positions: positions, scroll: Math.max(0, Math.round(window.scrollY || 0)) };
      window.name = 'pdfdesk-reader-v2|' + encodeURIComponent(JSON.stringify(payload));
      notifyPlace(payload);
    } catch (error) {}
  }
  function saveInitialState() {
    try {
      window.name = 'pdfdesk-reader-v2|' + encodeURIComponent(JSON.stringify({ view: view, current: anchorOf(sections[current]), mode: mode, positions: positions, scroll: Math.max(0, Math.round(window.scrollY || 0)) }));
    } catch (error) {}
  }
  function notifyPlace(payload) {
    if (window.parent === window) return;
    try { window.parent.postMessage({ type: 'pdfdesk:note-place', state: payload }, '*'); } catch (error) {}
  }
  function setPositions(raw) {
    if (raw === null || typeof raw !== 'object') return;
    var kept = 0;
    for (var key in raw) {
      if (!Object.prototype.hasOwnProperty.call(raw, key) || kept >= 64) continue;
      var value = raw[key];
      if (typeof value === 'number' && isFinite(value) && value >= 0) {
        positions[key] = value;
        kept += 1;
      }
    }
  }
  function applyRememberedPlace(place) {
    if (place === null || typeof place !== 'object') return false;
    var wantedMode = place.mode === 'flow' ? 'flow' : 'section';
    var index = indexOfAnchor(typeof place.current === 'string' ? place.current : '');
    positions = {};
    setPositions(place.positions);
    mode = wantedMode;
    current = index >= 0 ? index : 0;
    view = place.view === 'read' ? 'read' : 'home';
    html.setAttribute('data-pdfdesk-note-view', view);
    render();
    setNav(false);
    if (view === 'read') {
      var y = Number(place.scroll);
      if (!isFinite(y) || y < 0) y = positions[signature()] || 0;
      window.requestAnimationFrame(function () { window.scrollTo(0, y); });
    } else {
      window.scrollTo(0, 0);
    }
    return true;
  }
  function restoreState() {
    var value = '';
    try { value = String(window.name || ''); } catch (error) {}
    if (value.indexOf('pdfdesk-reader-v2|') !== 0) return false;
    try {
      var parsed = JSON.parse(decodeURIComponent(value.slice('pdfdesk-reader-v2|'.length)));
      if (parsed === null || typeof parsed !== 'object') return false;
      mode = parsed.mode === 'flow' ? 'flow' : 'section';
      var index = indexOfAnchor(typeof parsed.current === 'string' ? parsed.current : '');
      if (index >= 0) current = index;
      if (parsed.positions !== null && typeof parsed.positions === 'object') {
        for (var key in parsed.positions) {
          if (!Object.prototype.hasOwnProperty.call(parsed.positions, key)) continue;
          var valueAtKey = parsed.positions[key];
          if (typeof valueAtKey === 'number' && isFinite(valueAtKey) && valueAtKey >= 0) positions[key] = valueAtKey;
        }
      }
      view = parsed.view === 'read' ? 'read' : 'home';
      return true;
    } catch (error) {
      return false;
    }
  }
  function setNav(open) {
    root.setAttribute('data-reader-nav', open ? 'open' : 'closed');
    if (navToggle !== null) navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (nav !== null) {
      if (isNarrow() && !open) { nav.setAttribute('inert', ''); nav.setAttribute('aria-hidden', 'true'); }
      else { nav.removeAttribute('inert'); nav.removeAttribute('aria-hidden'); }
    }
  }
  function render() {
    for (var index = 0; index < sections.length; index += 1) {
      var off = mode === 'section' && index !== current;
      sections[index].classList.toggle('is-off', off);
      if (off) { sections[index].setAttribute('inert', ''); sections[index].setAttribute('aria-hidden', 'true'); }
      else { sections[index].removeAttribute('inert'); sections[index].removeAttribute('aria-hidden'); }
    }
    root.setAttribute('data-reader-mode', mode);
    for (var m = 0; m < modeButtons.length; m += 1) {
      modeButtons[m].setAttribute('aria-pressed', modeButtons[m].getAttribute('data-reader-mode') === mode ? 'true' : 'false');
    }
    for (var n = 0; n < navItems.length; n += 1) {
      var active = n === current;
      navItems[n].classList.toggle('is-current', active);
      var link = navItems[n].querySelector('.pdfdesk-reader-nav-link');
      if (link !== null) {
        if (active) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      }
    }
    if (position !== null) position.textContent = '第 ' + (current + 1) + ' / ' + sections.length + ' 节';
  }
  function setHidden(node, hidden) {
    if (node === null || node === undefined) return;
    if (hidden) node.setAttribute('hidden', '');
    else node.removeAttribute('hidden');
  }
  function menuItem(action) {
    return document.querySelector('[data-reader-menu-action="' + action + '"]');
  }
  function closeMenus() {
    hideTip();
    if (menu !== null) menu.setAttribute('hidden', '');
    for (var i = 0; i < menuToggles.length; i += 1) menuToggles[i].setAttribute('aria-expanded', 'false');
  }
  function openMenu(trigger) {
    if (menu === null) return;
    menu.removeAttribute('hidden');
    for (var i = 0; i < menuToggles.length; i += 1) menuToggles[i].setAttribute('aria-expanded', 'true');
    if (trigger !== null && trigger !== undefined) trigger.setAttribute('aria-expanded', 'true');
  }
  function toggleMenu(trigger) {
    if (menu === null) return;
    if (menu.hasAttribute('hidden')) openMenu(trigger);
    else closeMenus();
  }
  function setViewPressed(next) {
    for (var index = 0; index < viewButtons.length; index += 1) {
      viewButtons[index].setAttribute('aria-pressed', viewButtons[index].getAttribute('data-reader-view') === next ? 'true' : 'false');
    }
  }
  function renderUsage(usage) {
    var box = document.querySelector('[data-host-usage]');
    if (box === null) return false;
    while (box.firstChild) box.removeChild(box.firstChild);
    if (usage === null || usage === undefined || typeof usage !== 'object' || usage.state === 'idle') {
      setHidden(box, true);
      return false;
    }
    setHidden(box, false);
    if (usage.state === 'ready') {
      var details = document.createElement('details');
      var summary = document.createElement('summary');
      summary.textContent = '使用总结';
      details.appendChild(summary);
      var text = document.createElement('p');
      text.textContent = typeof usage.text === 'string' ? usage.text : '';
      details.appendChild(text);
      box.appendChild(details);
    } else {
      var line = document.createElement('p');
      var code = typeof usage.code === 'string' && usage.code !== '' ? '（' + usage.code + '）' : '';
      line.textContent = usage.state === 'loading' ? '正在读取使用总结…'
        : usage.state === 'empty' ? '本次没有总结'
          : usage.state === 'error' ? '使用总结失败' + code : '使用总结读取失败';
      box.appendChild(line);
      if (usage.state === 'error' || usage.state === 'failed') {
        var retry = document.createElement('button');
        retry.type = 'button';
        retry.setAttribute('data-reader-menu-action', 'summary-retry');
        retry.setAttribute('data-tip', '重新发起上次的生成请求（沿用相同范围）');
        retry.textContent = '重试';
        box.appendChild(retry);
      }
    }
    return true;
  }
  function applyManage(manage) {
    var m = manage !== null && manage !== undefined && typeof manage === 'object' ? manage : {};
    var live = m.live === true;
    var busy = typeof m.busy === 'string' ? m.busy : '';
    var hasCards = m.hasCards !== false;
    var organize = menuItem('organize');
    var deleteButton = menuItem('delete');
    var fillEmpty = menuItem('fill-empty');
    var fillCoverage = menuItem('fill-coverage');
    var rebuild = menuItem('rebuild');
    var error = document.querySelector('[data-host-error]');
    var warnings = document.querySelector('[data-host-warnings]');
    var busyLine = document.querySelector('[data-host-busy]');
    if (organize !== null) organize.disabled = live || busy !== '';
    if (deleteButton !== null) deleteButton.disabled = live || busy !== '';
    if (fillEmpty !== null) fillEmpty.disabled = live || busy !== '' || m.fillEmptyReady !== true;
    if (rebuild !== null) {
      setHidden(rebuild, !hasCards);
      rebuild.disabled = live || busy !== '' || m.canRestart !== true;
    }
    var coverage = m.coverage !== null && m.coverage !== undefined && typeof m.coverage === 'object' && Number(m.coverage.missing) > 0 ? m.coverage : null;
    if (fillCoverage !== null) {
      setHidden(fillCoverage, coverage === null || live);
      fillCoverage.disabled = busy !== '' || live || m.filling === true;
      fillCoverage.textContent = coverage === null ? '补齐缺的' : '补齐缺的（缺 ' + Number(coverage.missing) + ' 个）';
    }
    var warningText = typeof m.warningsText === 'string' ? m.warningsText : '';
    if (warnings !== null) {
      warnings.textContent = warningText;
      setHidden(warnings, warningText === '');
    }
    var hasUsage = renderUsage(m.usage);
    var errorText = typeof m.error === 'string' ? m.error : '';
    if (error !== null) {
      error.textContent = errorText;
      setHidden(error, errorText === '');
    }
    var busyText = '';
    if (busy !== '') {
      busyText = busy === 'organize' ? '正在整理本章笔记…'
        : busy === 'delete' ? '正在删除本章笔记…'
          : busy === 'fill-empty' ? '正在补齐空卡…'
            : busy === 'fill-coverage' ? '正在补齐缺的…'
              : busy === 'rebuild' ? '正在重建…' : '';
    }
    if (busyLine !== null) {
      busyLine.textContent = busyText;
      setHidden(busyLine, busyText === '');
    }
    var runGroup = document.querySelector('[data-host-menu-run]');
    if (runGroup !== null) setHidden(runGroup, warningText === '' && !hasUsage && errorText === '' && busyText === '');
  }
  function applyHostState(data) {
    var full = data.full === true;
    root.setAttribute('data-note-host', full ? 'full' : 'compact');
    if (docControls !== null) {
      if (full) docControls.removeAttribute('hidden');
      else docControls.setAttribute('hidden', '');
    }
    var menuGallery = menuItem('gallery');
    if (menuGallery !== null) {
      if (full && data.figureAddon === true) menuGallery.removeAttribute('hidden');
      else menuGallery.setAttribute('hidden', '');
    }
    var menuProcess = menuItem('process');
    if (menuProcess !== null) {
      if (full) {
        menuProcess.removeAttribute('hidden');
        menuProcess.disabled = data.processReady !== true;
      } else {
        menuProcess.setAttribute('hidden', '');
        menuProcess.disabled = true;
      }
    }
    for (var t = 0; t < menuToggles.length; t += 1) setHidden(menuToggles[t], !full);
    if (!full) closeMenus();
    applyManage(data.manage);
  }
  function revealView() {
    html.setAttribute('data-pdfdesk-note-view', view);
    render();
    setNav(false);
  }
  function showHome() {
    if (view === 'read') recordPosition();
    view = 'home';
    revealView();
    window.scrollTo(0, 0);
    saveState();
  }
  function showRead(index, restore) {
    if (index < 0 || index >= sections.length) return;
    current = index;
    view = 'read';
    revealView();
    var heading = sections[current].querySelector('h2') || sections[current];
    var saved = positions[signature()];
    if (restore && typeof saved === 'number' && isFinite(saved)) window.scrollTo(0, saved);
    else heading.scrollIntoView({ block: 'start' });
    recordPosition();
    saveState();
  }
  function animateArrival(index) {
    if (mode !== 'section') return;
    var section = sections[index];
    if (section === null || section === undefined) return;
    section.classList.remove('is-arriving');
    void section.offsetWidth;
    section.classList.add('is-arriving');
    window.setTimeout(function () { section.classList.remove('is-arriving'); }, 240);
  }
  function go(index, restore) {
    if (index < 0 || index >= sections.length) return;
    var entering = view !== 'read';
    showRead(index, restore === true);
    if (entering || mode === 'section') animateArrival(index);
  }
  function setMode(next) {
    var wanted = next === 'flow' ? 'flow' : 'section';
    if (wanted === mode) return;
    var before = sections[current].getBoundingClientRect().top;
    mode = wanted;
    render();
    var after = sections[current].getBoundingClientRect().top;
    window.scrollBy(0, after - before);
    recordPosition();
    saveState();
  }
  /* ---- In-page search (C, 2026-12-19) ---------------------------------
     The note page lives in an opaque sandbox, so keyword / formula search is
     an inline controller over this document only. It indexes prose blocks and
     KaTeX atoms (the data-pdfdesk-tex source plus the rendered text), counts
     every hit, paints the ranges through the CSS Custom Highlight API (with a
     block-class fallback and a render cap), navigates with wrap-around, opens
     folded ancestors of a hit and scrolls it into view after the fold settles.
     The parent only forwards Ctrl/Cmd+F. No network/storage access. */
  var findToggle = root.querySelector('[data-reader-find-toggle]');
  var findRow = root.querySelector('[data-reader-find]');
  var findInput = findRow === null ? null : findRow.querySelector('[data-reader-find-input]');
  var findCount = findRow === null ? null : findRow.querySelector('[data-reader-find-count]');
  var findPrev = findRow === null ? null : findRow.querySelector('[data-reader-find-prev]');
  var findNext = findRow === null ? null : findRow.querySelector('[data-reader-find-next]');
  var findState = { open: false, query: '', hits: [], current: -1, timer: 0, scrollTimer: 0, seq: 0, composing: false, marked: [] };
  var FIND_ALL = 'pdfdesk-note-find';
  var FIND_CUR = 'pdfdesk-note-find-current';
  var FIND_CAP = 500;
  var FIND_BS = String.fromCharCode(92);
  var FIND_EXCLUDE = '.pdfdesk-reader-bar, .pdfdesk-reader-nav, .pdfdesk-reading-next, .pdfdesk-sec-act, .pdfdesk-card-actions, .pdfdesk-act-group, .pdfdesk-act-block, .pdfdesk-act, .pdfdesk-reflection-seam, .pdfdesk-reflection-actions, button, textarea, select, input, script, style, noscript, template, [hidden]';
  var FIND_BLOCK = { P: 1, LI: 1, UL: 1, OL: 1, DL: 1, DT: 1, DD: 1, DIV: 1, DETAILS: 1, SUMMARY: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, BLOCKQUOTE: 1, PRE: 1, TABLE: 1, THEAD: 1, TBODY: 1, TFOOT: 1, TR: 1, TD: 1, TH: 1, CAPTION: 1, FIGURE: 1, FIGCAPTION: 1, SECTION: 1, ARTICLE: 1, ASIDE: 1, HEADER: 1, FOOTER: 1, NAV: 1, MAIN: 1, BR: 1, HR: 1 };
  var FIND_SPACE = /[\\s\\u200b\\u200c\\u200d\\ufeff]/;
  var FIND_GAP = /[\\s\\u200b\\u200c\\u200d\\ufeff]+/g;
  function findTextOf(value) {
    return String(value === null || value === undefined ? '' : value).toLowerCase().replace(FIND_GAP, ' ').trim();
  }
  function findFormulaText(value) {
    return String(value === null || value === undefined ? '' : value).replace(FIND_GAP, '').toLowerCase();
  }
  /* A query may arrive wrapped in $...$, $$...$$, \\(...\\) or \\[...\\]; strip one
     outer delimiter pair before comparing it with prose and formula sources. */
  function findQueryOf(value) {
    var q = String(value === null || value === undefined ? '' : value).trim();
    if (q.length >= 4 && q.slice(0, 2) === '$$' && q.slice(q.length - 2) === '$$') return q.slice(2, q.length - 2).trim();
    if (q.length >= 2 && q.charAt(0) === '$' && q.charAt(q.length - 1) === '$') return q.slice(1, q.length - 1).trim();
    if (q.length >= 4 && q.slice(0, 2) === FIND_BS + '(' && q.slice(q.length - 2) === FIND_BS + ')') return q.slice(2, q.length - 2).trim();
    if (q.length >= 4 && q.slice(0, 2) === FIND_BS + '[' && q.slice(q.length - 2) === FIND_BS + ']') return q.slice(2, q.length - 2).trim();
    return q;
  }
  function findSkipElement(node) {
    if (node === null || node === undefined || node.nodeType !== 1) return false;
    if (node.classList && node.classList.contains('katex')) return false;
    return typeof node.matches === 'function' && node.matches(FIND_EXCLUDE);
  }
  /* One section -> searchable entries in document order. A prose block is one
     entry (inline tags are joined; a block boundary or a formula atom ends
     it); every .katex atom is one entry holding its TeX source and its
     rendered text with all whitespace removed. */
  function collectFindEntries(section, sectionIndex, entries) {
    var chars = [];
    var map = [];
    function flush() {
      while (chars.length > 0 && chars[chars.length - 1] === ' ') {
        chars.pop();
        map.pop();
      }
      if (chars.length > 0) entries.push({ kind: 'text', section: sectionIndex, hay: chars.join(''), map: map });
      chars = [];
      map = [];
    }
    function addText(node) {
      var raw = node.nodeValue || '';
      for (var i = 0; i < raw.length; i += 1) {
        var ch = raw.charAt(i);
        if (FIND_SPACE.test(ch)) {
          if (chars.length > 0 && chars[chars.length - 1] !== ' ') {
            chars.push(' ');
            map.push({ node: node, offset: i });
          }
          continue;
        }
        var low = ch.toLowerCase();
        for (var k = 0; k < low.length; k += 1) {
          chars.push(low.charAt(k));
          map.push({ node: node, offset: i });
        }
      }
    }
    function addMath(node) {
      var inner = node.querySelector('.katex-html');
      var tex = inner === null || inner === undefined ? '' : String(inner.getAttribute('data-pdfdesk-tex') || '');
      entries.push({ kind: 'math', section: sectionIndex, node: node, tex: findFormulaText(tex), rendered: findFormulaText(String(node.textContent || '')) });
    }
    function walk(node) {
      if (node === null || node === undefined) return;
      if (node.nodeType === 3) { addText(node); return; }
      if (node.nodeType !== 1) return;
      var tag = String(node.tagName || '').toUpperCase();
      if (node.classList && node.classList.contains('katex')) {
        flush();
        addMath(node);
        flush();
        return;
      }
      if (findSkipElement(node)) return;
      var block = FIND_BLOCK[tag] === 1;
      if (block) flush();
      if (tag !== 'BR' && tag !== 'HR' && tag !== 'IMG' && tag !== 'SVG' && tag !== 'CANVAS' && tag !== 'VIDEO' && tag !== 'AUDIO' && tag !== 'IFRAME' && tag !== 'OBJECT') {
        for (var child = node.firstChild; child !== null; child = child.nextSibling) walk(child);
      }
      if (block) flush();
    }
    for (var child = section.firstChild; child !== null; child = child.nextSibling) walk(child);
    flush();
  }
  function buildFindHits(raw) {
    var stripped = findQueryOf(raw);
    var qText = findTextOf(stripped);
    var qFormula = findFormulaText(stripped);
    var hits = [];
    if (qText === '') return hits;
    var entries = [];
    for (var s = 0; s < sections.length; s += 1) collectFindEntries(sections[s], s, entries);
    for (var i = 0; i < entries.length; i += 1) {
      var entry = entries[i];
      if (entry.kind === 'math') {
        if (qFormula !== '' && (entry.tex.indexOf(qFormula) !== -1 || entry.rendered.indexOf(qFormula) !== -1)) {
          try {
            var mathRange = document.createRange();
            mathRange.selectNodeContents(entry.node);
            hits.push({ kind: 'math', section: entry.section, node: entry.node, range: mathRange });
          } catch (error) {}
        }
        continue;
      }
      var at = entry.hay.indexOf(qText, 0);
      while (at !== -1) {
        var start = entry.map[at];
        var end = entry.map[at + qText.length - 1];
        if (start !== undefined && end !== undefined) {
          try {
            var range = document.createRange();
            range.setStart(start.node, start.offset);
            range.setEnd(end.node, end.offset + 1);
            hits.push({ kind: 'text', section: entry.section, node: start.node.parentElement || null, range: range });
          } catch (error) {}
        }
        at = entry.hay.indexOf(qText, at + qText.length);
      }
    }
    return hits;
  }
  function findSupportsHighlight() {
    return typeof CSS !== 'undefined' && CSS !== null && CSS.highlights !== undefined && typeof Highlight === 'function';
  }
  function clearFallbackMarks() {
    var marked = findState.marked;
    for (var i = 0; i < marked.length; i += 1) {
      if (marked[i] !== null && marked[i] !== undefined && marked[i].classList) {
        marked[i].classList.remove('pdfdesk-find-hit');
        marked[i].classList.remove('pdfdesk-find-current');
      }
    }
    findState.marked = [];
  }
  function clearFindHighlight() {
    if (findSupportsHighlight()) {
      try {
        CSS.highlights.delete(FIND_ALL);
        CSS.highlights.delete(FIND_CUR);
      } catch (error) {}
    }
    clearFallbackMarks();
  }
  function findFallbackElement(hit) {
    if (hit.kind === 'math') return hit.node;
    var node = hit.range === null ? hit.node : hit.range.startContainer;
    if (node === null || node === undefined) return null;
    var el = node.nodeType === 1 ? node : node.parentElement;
    if (el === null || el === undefined) return null;
    if (typeof el.closest === 'function') {
      var block = el.closest('p, li, td, th, dt, dd, summary, h1, h2, h3, h4, h5, h6, blockquote, pre, div, section');
      if (block !== null) return block;
    }
    return el;
  }
  function paintFindHighlight() {
    clearFindHighlight();
    var hits = findState.hits;
    if (hits.length === 0) return;
    var cap = hits.length < FIND_CAP ? hits.length : FIND_CAP;
    if (findSupportsHighlight()) {
      try {
        /* Highlight's constructor is variadic (AbstractRange...), not an
           array-taking one: add the ranges to a new Highlight instead of
           passing an array (which throws and would silently drop to the
           block-class fallback). */
        var allHighlights = new Highlight();
        for (var i = 0; i < cap; i += 1) allHighlights.add(hits[i].range);
        CSS.highlights.set(FIND_ALL, allHighlights);
        if (findState.current >= 0 && findState.current < hits.length) {
          var currentHighlights = new Highlight();
          currentHighlights.add(hits[findState.current].range);
          CSS.highlights.set(FIND_CUR, currentHighlights);
        }
        return;
      } catch (error) {
        try {
          CSS.highlights.delete(FIND_ALL);
          CSS.highlights.delete(FIND_CUR);
        } catch (error2) {}
      }
    }
    var marked = [];
    for (var j = 0; j < cap; j += 1) {
      var el = findFallbackElement(hits[j]);
      if (el === null || el === undefined || !el.classList) continue;
      el.classList.add('pdfdesk-find-hit');
      if (marked.indexOf(el) === -1) marked.push(el);
    }
    if (findState.current >= 0 && findState.current < hits.length) {
      var cur = findFallbackElement(hits[findState.current]);
      if (cur !== null && cur !== undefined && cur.classList) {
        cur.classList.add('pdfdesk-find-current');
        if (marked.indexOf(cur) === -1) marked.push(cur);
      }
    }
    findState.marked = marked;
  }
  function updateFindCount() {
    var total = findState.hits.length;
    var hasQuery = findTextOf(findQueryOf(findState.query)) !== '';
    var text = '';
    if (hasQuery) text = total === 0 ? '无匹配' : (findState.current + 1) + ' / ' + total;
    if (findCount !== null) findCount.textContent = text;
    var disabled = total === 0;
    if (findPrev !== null) findPrev.disabled = disabled;
    if (findNext !== null) findNext.disabled = disabled;
  }
  function findHitElement(hit) {
    if (hit.kind === 'math') return hit.node;
    if (hit.range === null || hit.range === undefined) return hit.node || null;
    var node = hit.range.startContainer;
    if (node === null || node === undefined) return hit.node || null;
    return node.nodeType === 1 ? node : (node.parentElement || hit.node || null);
  }
  /* Open every closed ancestor <details> whose summary does not contain the
     hit; a hit already visible in a summary needs no fold to open. */
  function openFindAncestors(hit) {
    var el = findHitElement(hit);
    if (el === null || el === undefined) return false;
    var opened = false;
    var details = typeof el.closest === 'function' ? el.closest('details') : null;
    while (details !== null && details !== undefined && root.contains(details)) {
      var summary = null;
      for (var i = 0; i < details.children.length; i += 1) {
        if (String(details.children[i].tagName || '').toUpperCase() === 'SUMMARY') { summary = details.children[i]; break; }
      }
      if (summary === null || !summary.contains(el)) {
        if (details.open !== true) {
          details.open = true;
          opened = true;
        }
      }
      details = details.parentElement === null || details.parentElement === undefined ? null : details.parentElement.closest('details');
    }
    return opened;
  }
  function findHitRect(hit) {
    var rect = null;
    if (hit.range !== null && hit.range !== undefined) {
      try { rect = hit.range.getBoundingClientRect(); } catch (error) { rect = null; }
    }
    if (rect === null || (rect.width === 0 && rect.height === 0)) {
      var el = findHitElement(hit);
      if (el !== null && el !== undefined && typeof el.getBoundingClientRect === 'function') {
        try { rect = el.getBoundingClientRect(); } catch (error2) { rect = null; }
      }
    }
    return rect;
  }
  /* Centre the hit in the room left below the sticky bar; a hit taller than
     that room aligns its top just under the bar instead. */
  function scrollFindHit(hit) {
    var rect = findHitRect(hit);
    if (rect === null) return;
    var barRect = bar === null ? null : bar.getBoundingClientRect();
    var topInset = barRect === null ? 0 : Math.max(0, barRect.bottom);
    var viewHeight = window.innerHeight || document.documentElement.clientHeight || 800;
    var room = Math.max(120, viewHeight - topInset);
    var y;
    if (rect.height >= room - 16) y = window.scrollY + rect.top - topInset - 12;
    else y = window.scrollY + rect.top + rect.height / 2 - (topInset + room / 2);
    if (!isFinite(y) || y < 0) y = Math.max(0, window.scrollY + rect.top - topInset - 24);
    window.scrollTo(0, Math.round(y));
  }
  function locateFindHit(hit) {
    if (hit === null || hit === undefined) return;
    findState.seq += 1;
    var seq = findState.seq;
    if (findState.scrollTimer !== 0) {
      window.clearTimeout(findState.scrollTimer);
      findState.scrollTimer = 0;
    }
    var sectionIndex = typeof hit.section === 'number' ? hit.section : -1;
    var needGo = view !== 'read' || (mode === 'section' && sectionIndex >= 0 && sectionIndex !== current);
    if (needGo && sectionIndex >= 0 && sectionIndex < sections.length) go(sectionIndex);
    var opened = openFindAncestors(hit);
    window.requestAnimationFrame(function () {
      if (seq !== findState.seq) return;
      scrollFindHit(hit);
      if (opened) {
        /* The fold animates height for 160ms; the first scroll runs while the
           body may still be zero-height, so correct once after it settles. */
        findState.scrollTimer = window.setTimeout(function () {
          findState.scrollTimer = 0;
          if (seq !== findState.seq) return;
          scrollFindHit(hit);
        }, 220);
      }
    });
  }
  function stepFind(delta) {
    var hits = findState.hits;
    if (hits.length === 0) return;
    var next = findState.current + delta;
    if (next < 0) next = hits.length - 1;
    if (next >= hits.length) next = 0;
    findState.current = next;
    updateFindCount();
    paintFindHighlight();
    locateFindHit(hits[next]);
  }
  function runFind(reset) {
    if (findInput === null) return;
    var raw = findInput.value;
    if (findState.timer !== 0) {
      window.clearTimeout(findState.timer);
      findState.timer = 0;
    }
    findState.query = raw;
    findState.hits = buildFindHits(raw);
    findState.current = findState.hits.length === 0 ? -1 : 0;
    paintFindHighlight();
    updateFindCount();
    if (reset !== false && findState.hits.length > 0) locateFindHit(findState.hits[findState.current]);
  }
  function scheduleFind() {
    if (findState.timer !== 0) window.clearTimeout(findState.timer);
    findState.timer = window.setTimeout(function () {
      findState.timer = 0;
      runFind(true);
    }, 120);
  }
  function focusFindInput() {
    if (findInput === null) return;
    try { findInput.focus(); } catch (error) {}
    try { if (typeof findInput.select === 'function') findInput.select(); } catch (error2) {}
  }
  function openFind() {
    if (findRow === null || findInput === null) return;
    if (view !== 'read') showRead(current, false);
    closeMenus();
    if (root.getAttribute('data-reader-nav') === 'open') setNav(false);
    findState.open = true;
    findRow.removeAttribute('hidden');
    if (findToggle !== null) findToggle.setAttribute('aria-expanded', 'true');
    /* Focus synchronously (the click/key handler already ran), again on the
       first frame (after the row has been laid out), and once more just after
       the click's own focus fixup: a real pointer click on 搜索 can leave focus
       on the button after the handler returns, and an iframe that was never
       clicked needs its frame focused before an input inside it can take
       focus (the parent focuses the frame element before its postMessage). */
    focusFindInput();
    window.requestAnimationFrame(function () {
      focusFindInput();
      if (findState.hits.length === 0 && findInput.value !== '') runFind(true);
    });
    window.setTimeout(function () {
      if (findState.open === true && document.activeElement !== findInput) focusFindInput();
    }, 60);
  }
  function closeFind() {
    if (findState.timer !== 0) {
      window.clearTimeout(findState.timer);
      findState.timer = 0;
    }
    if (findState.scrollTimer !== 0) {
      window.clearTimeout(findState.scrollTimer);
      findState.scrollTimer = 0;
    }
    findState.seq += 1;
    findState.open = false;
    findState.query = '';
    findState.hits = [];
    findState.current = -1;
    findState.composing = false;
    /* Closing clears the query too, like the browser's own find bar: an
       <input type="search"> would drop its text on Esc anyway, and clearing it
       here keeps reopen deterministic (open again with Ctrl+F starts empty). */
    if (findInput !== null) {
      try { findInput.value = ''; } catch (error) {}
    }
    if (findRow !== null) findRow.setAttribute('hidden', '');
    if (findToggle !== null) findToggle.setAttribute('aria-expanded', 'false');
    if (findCount !== null) findCount.textContent = '';
    if (findPrev !== null) findPrev.disabled = true;
    if (findNext !== null) findNext.disabled = true;
    clearFindHighlight();
    if (findToggle !== null) {
      try { findToggle.focus(); } catch (error) {}
    }
  }
  function toggleFind() {
    if (findState.open === true) closeFind();
    else openFind();
  }
  function onFindInputKeyDown(event) {
    if (event.key !== 'Enter') return;
    if (event.isComposing === true || findState.composing === true || event.keyCode === 229) return;
    event.preventDefault();
    if (findState.timer !== 0) {
      window.clearTimeout(findState.timer);
      findState.timer = 0;
      runFind(true);
      return;
    }
    if (findState.query !== findInput.value) {
      runFind(true);
      return;
    }
    if (findState.hits.length === 0) return;
    stepFind(event.shiftKey === true ? -1 : 1);
  }
  if (findInput !== null) {
    findInput.addEventListener('input', function (event) {
      if (event !== null && event !== undefined && event.isComposing === true) return;
      if (findState.composing === true) return;
      scheduleFind();
    });
    findInput.addEventListener('compositionstart', function () { findState.composing = true; });
    findInput.addEventListener('compositionend', function () {
      findState.composing = false;
      scheduleFind();
    });
    findInput.addEventListener('keydown', onFindInputKeyDown);
  }
  if (findRow !== null) {
    findRow.addEventListener('click', function (event) {
      var target = event.target;
      if (target === null || target === undefined || typeof target.closest !== 'function') return;
      if (target.closest('[data-reader-find-close]') !== null) { event.preventDefault(); closeFind(); return; }
      if (target.closest('[data-reader-find-prev]') !== null) { event.preventDefault(); stepFind(-1); return; }
      if (target.closest('[data-reader-find-next]') !== null) { event.preventDefault(); stepFind(1); return; }
    });
  }
  if (findToggle !== null) {
    findToggle.addEventListener('click', function (event) {
      event.preventDefault();
      toggleFind();
    });
  }
  window.addEventListener('beforeprint', clearFindHighlight);
  window.addEventListener('afterprint', function () {
    if (findState.open === true) paintFindHighlight();
  });
  function activeFromViewport() {
    var line = (bar === null ? 0 : bar.getBoundingClientRect().bottom) + 28;
    var active = 0;
    for (var index = 0; index < sections.length; index += 1) {
      if (sections[index].getBoundingClientRect().top <= line) active = index;
      else break;
    }
    return active;
  }
  function jumpToAddress(id) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(id)) return;
    var node = document.getElementById(id);
    if (node === null) return;
    setNav(false);
    node.scrollIntoView({ block: 'center' });
  }
  function chooseView(next) {
    if (next !== 'full' && next !== 'polished') return;
    root.setAttribute('data-note-view', next);
    setViewPressed(next);
    if (window.parent !== window) {
      try { window.parent.postMessage({ type: 'pdfdesk:note-view', view: next }, '*'); } catch (error) {}
    }
  }
  function postHostAction(action) {
    if (window.parent === window) return;
    try { window.parent.postMessage({ type: 'pdfdesk:note-host-action', action: action }, '*'); } catch (error) {}
  }
  function ensureTaskCard() {
    if (taskCard !== null) return;
    taskCard = document.createElement('section');
    taskCard.className = 'pdfdesk-generation';
    taskCard.setAttribute('data-reader-generation', '');
    taskCard.setAttribute('role', 'status');
    taskCard.setAttribute('aria-live', 'polite');
    taskCard.hidden = true;
    taskCard.innerHTML = '<div class="pdfdesk-generation-head"><strong data-task-title></strong><span data-task-elapsed></span></div><p class="pdfdesk-generation-progress" data-task-progress></p><p class="pdfdesk-generation-error" data-task-error hidden></p><div class="pdfdesk-generation-actions"><button type="button" data-tip="停止本次生成；已收下的草稿会保留" data-reader-task-action="stop">停止生成笔记</button><button type="button" data-tip="重试本次生成（有草稿时从已有草稿继续）" data-reader-task-action="retry" hidden>重试</button><button type="button" data-tip="查看本次生成的阶段、思考与工具记录" data-reader-task-action="process" hidden>生成过程</button></div>';
    taskParts = {
      title: taskCard.querySelector('[data-task-title]'),
      elapsed: taskCard.querySelector('[data-task-elapsed]'),
      progress: taskCard.querySelector('[data-task-progress]'),
      error: taskCard.querySelector('[data-task-error]'),
      stop: taskCard.querySelector('[data-reader-task-action="stop"]'),
      retry: taskCard.querySelector('[data-reader-task-action="retry"]'),
      process: taskCard.querySelector('[data-reader-task-action="process"]'),
    };
    document.body.appendChild(taskCard);
  }
  function renderTaskUi() {
    ensureTaskCard();
    var task = taskUi;
    for (var s = 0; s < sections.length; s += 1) {
      sections[s].classList.remove('is-generating');
      sections[s].removeAttribute('data-generating-note');
    }
    for (var n = 0; n < navItems.length; n += 1) navItems[n].classList.remove('is-generating');
    if (task === null || task === undefined || typeof task !== 'object'
      || task.state === 'idle' || task.state === 'done') {
      taskCard.hidden = true;
      return;
    }
    var phase = task.state;
    var scope = task.scope === 'section' ? 'section' : 'full';
    var target = -1;
    if (scope === 'section') {
      var wanted = typeof task.sectionTitle === 'string' ? task.sectionTitle : '';
      for (var i = 0; i < sections.length; i += 1) {
        var heading = sections[i].querySelector('h2');
        if (heading !== null && wanted !== '' && heading.textContent.indexOf(wanted) !== -1) { target = i; break; }
      }
      if (target >= 0) {
        sections[target].classList.add('is-generating');
        sections[target].setAttribute('data-generating-note', phase);
        if (navItems[target] !== undefined) navItems[target].classList.add('is-generating');
      }
    }
    var verb = phase === 'waiting' ? '排队等待中…'
      : phase === 'failed' || task.error !== '' && phase === 'failed' ? '生成失败'
        : phase === 'cancelled' ? '已停止生成'
          : phase === 'starting' ? '正在准备生成…' : '正在生成笔记…';
    var title = scope === 'section'
      ? (target >= 0 ? sections[target].querySelector('h2').textContent.trim() : (task.sectionTitle || '这一节')) + ' · ' + verb
      : verb;
    taskParts.title.textContent = title;
    taskParts.elapsed.textContent = Number(task.elapsed) > 0 ? '已用时 ' + Number(task.elapsed) + ' 秒' : '';
    var progress = task.progress !== null && typeof task.progress === 'object' ? task.progress : null;
    taskParts.progress.textContent = progress !== null && Number(progress.chars) > 0
      ? '已接收 ' + Number(progress.chars) + ' 字 / ' + Number(progress.lines || 0) + ' 行' : '';
    taskParts.progress.hidden = taskParts.progress.textContent === '';
    var message = typeof task.error === 'string' && task.error !== '' ? task.error : (typeof task.message === 'string' ? task.message : '');
    taskParts.error.textContent = message;
    taskParts.error.hidden = message === '';
    taskParts.stop.hidden = task.canStop !== true;
    taskParts.retry.hidden = task.canRetry !== true;
    taskParts.retry.textContent = task.resumable === true && Number(task.draftCount) > 0 ? '继续已有草稿' : '重试';
    taskParts.process.hidden = task.processReady !== true;
    taskCard.hidden = false;
  }
  function applyTaskUi(data) {
    taskUi = data !== null && typeof data === 'object' ? data : null;
    renderTaskUi();
  }
  /* --------------------------------------------------------- 我的感悟 --
     T-20261218-37: the page side of a reader-written reflection. The editor
     and its save/delete messages live here; the Host validates and writes the
     notebook through the parent, and the parent re-reads this page afterwards,
     so the stored notebook stays the one truth. */
  var reflectionEditor = null;
  var reflectionParts = null;
  var reflectionEditing = null;
  function ensureReflectionEditor() {
    if (reflectionEditor !== null) return;
    var overlay = document.createElement('div');
    overlay.className = 'pdfdesk-reflection-editor';
    overlay.setAttribute('data-reflection-editor', '');
    overlay.hidden = true;
    overlay.innerHTML = '<div class="pdfdesk-reflection-editor-card" role="dialog" aria-modal="true" aria-label="我的感悟">'
      + '<div class="pdfdesk-reflection-editor-head"><strong>我的感悟</strong>'
      + '<button type="button" data-reflection-cancel aria-label="关闭">×</button></div>'
      + '<p class="pdfdesk-reflection-editor-hint" data-reflection-hint></p>'
      + '<textarea class="pdfdesk-reflection-input" data-reflection-input maxlength="20000" placeholder="写下你的理解、联想或疑问…（单换行保留换行，空行分段；1、2、3、逐项分段；支持 Markdown 与 LaTeX）"></textarea>'
      + '<p class="pdfdesk-reflection-editor-error" data-reflection-error role="alert" hidden></p>'
      + '<div class="pdfdesk-reflection-editor-actions">'
      + '<button type="button" data-reflection-delete hidden>删除</button>'
      + '<button type="button" data-reflection-cancel>取消</button>'
      + '<button type="button" data-reflection-save>保存</button>'
      + '</div></div>';
    // Append inside the reading root so the editor inherits the note page's
    // V3 / dark theme variables (the same paper, ink, lime and blue tokens the
    // card and reader bar use) instead of the generic document defaults.
    root.appendChild(overlay);
    reflectionEditor = overlay;
    reflectionParts = {
      input: overlay.querySelector('[data-reflection-input]'),
      hint: overlay.querySelector('[data-reflection-hint]'),
      error: overlay.querySelector('[data-reflection-error]'),
      save: overlay.querySelector('[data-reflection-save]'),
      remove: overlay.querySelector('[data-reflection-delete]')
    };
  }
  function setReflectionBusy(busy) {
    if (reflectionEditor === null) return;
    var buttons = reflectionEditor.querySelectorAll('button');
    for (var index = 0; index < buttons.length; index += 1) buttons[index].disabled = busy === true;
    reflectionParts.input.disabled = busy === true;
  }
  function openReflectionEditor(options) {
    ensureReflectionEditor();
    reflectionEditing = options === null || options === undefined ? null : options;
    var editing = reflectionEditing !== null && typeof reflectionEditing.id === 'string' && reflectionEditing.id !== '';
    reflectionParts.input.value = editing ? String(reflectionEditing.markdown || '') : '';
    reflectionParts.input.disabled = false;
    reflectionParts.error.textContent = '';
    reflectionParts.error.hidden = true;
    reflectionParts.remove.hidden = !editing;
    reflectionParts.hint.textContent = (editing
      ? '只修改你写的这条感悟，不会改动 AI 笔记。'
      : '写在这一张卡片' + (reflectionEditing !== null && reflectionEditing.position === 'before' ? '上方' : '下方') + '。保存后它会留在卡片旁，不会改动 AI 笔记。')
      + ' 单换行保留换行，空行分段；1、2、3、逐项分段。';
    var buttons = reflectionEditor.querySelectorAll('button');
    for (var index = 0; index < buttons.length; index += 1) buttons[index].disabled = false;
    reflectionEditor.hidden = false;
    try { reflectionParts.input.focus(); } catch (error) {}
  }
  function closeReflectionEditor() {
    if (reflectionEditor !== null) reflectionEditor.hidden = true;
    reflectionEditing = null;
  }
  function reflectionError(text) {
    reflectionParts.error.textContent = text;
    reflectionParts.error.hidden = text === '';
  }
  function postReflectionMessage(payload) {
    if (window.parent === window) return;
    try { window.parent.postMessage(Object.assign({ type: 'pdfdesk:reflection' }, payload), '*'); } catch (error) {}
  }
  function reflectionSourceOf(node) {
    if (node === null || node === undefined) return '';
    var source = node.querySelector('.pdfdesk-reflection-source');
    return source === null ? '' : String(source.textContent || '');
  }
  function saveReflectionFromEditor() {
    if (reflectionEditing === null) return;
    var markdown = String(reflectionParts.input.value || '').trim();
    if (markdown === '') { reflectionError('先写一点内容，再保存。'); return; }
    if (markdown.length > 20000) { reflectionError('内容太长了，最多 20000 字。'); return; }
    var payload = {
      op: 'save',
      anchor: reflectionEditing.anchor || '',
      position: reflectionEditing.position === 'before' ? 'before' : 'after',
      markdown: markdown
    };
    if (typeof reflectionEditing.id === 'string' && reflectionEditing.id !== '') payload.id = reflectionEditing.id;
    setReflectionBusy(true);
    reflectionParts.hint.textContent = '正在保存…';
    postReflectionMessage(payload);
  }
  function setReflectionAddMode(on) {
    root.setAttribute('data-reflection-add', on === true ? 'on' : 'off');
    var buttons = root.querySelectorAll('[data-reader-action="reflection-add-mode"]');
    for (var index = 0; index < buttons.length; index += 1) {
      buttons[index].setAttribute('aria-pressed', on === true ? 'true' : 'false');
    }
  }
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || typeof target.closest !== 'function') return;
    var add = target.closest('[data-pdfdesk-reflection-add]');
    if (add !== null) {
      event.preventDefault();
      event.stopPropagation();
      var addAnchor = add.getAttribute('data-pdfdesk-reflection-anchor') || '';
      if (!CARD_ADDRESS.test(addAnchor)) return;
      openReflectionEditor({
        anchor: addAnchor,
        position: add.getAttribute('data-pdfdesk-reflection-add') === 'before' ? 'before' : 'after'
      });
      return;
    }
    var opButton = target.closest('[data-pdfdesk-reflection-op]');
    if (opButton !== null) {
      event.preventDefault();
      event.stopPropagation();
      if (opButton.disabled === true) return;
      var card = opButton.closest('.pdfdesk-reflection');
      if (card === null) return;
      var id = card.getAttribute('data-pdfdesk-reflection') || '';
      var op = opButton.getAttribute('data-pdfdesk-reflection-op') || '';
      var anchor = card.getAttribute('data-pdfdesk-reflection-anchor') || '';
      var position = card.getAttribute('data-pdfdesk-reflection-position') === 'before' ? 'before' : 'after';
      var source = reflectionSourceOf(card);
      if (op === 'edit') {
        openReflectionEditor({ id: id, anchor: anchor, position: position, markdown: source });
        return;
      }
      if (op === 'delete') {
        opButton.disabled = true;
        postReflectionMessage({ op: 'delete', id: id });
        return;
      }
      if (op === 'restore') {
        opButton.disabled = true;
        postReflectionMessage({ op: 'save', id: id, anchor: anchor, position: position, markdown: source.trim() });
        return;
      }
      return;
    }
    if (reflectionEditor === null || reflectionEditor.hidden) return;
    if (target.closest('[data-reflection-save]') !== null) {
      event.preventDefault();
      saveReflectionFromEditor();
      return;
    }
    if (target.closest('[data-reflection-delete]') !== null) {
      event.preventDefault();
      if (reflectionEditing === null || typeof reflectionEditing.id !== 'string' || reflectionEditing.id === '') return;
      setReflectionBusy(true);
      reflectionParts.hint.textContent = '正在删除…';
      postReflectionMessage({ op: 'delete', id: reflectionEditing.id });
      return;
    }
    if (target.closest('[data-reflection-cancel]') !== null || target === reflectionEditor) {
      event.preventDefault();
      closeReflectionEditor();
    }
  });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (reflectionEditor !== null && !reflectionEditor.hidden) {
      closeReflectionEditor();
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
    }
  }, true);
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || typeof target.closest !== 'function') return;
    var button = target.closest('[data-reader-task-action]');
    if (button === null) return;
    event.preventDefault();
    event.stopPropagation();
    var action = button.getAttribute('data-reader-task-action') || '';
    if (action === 'process') postHostAction('process');
    else if (window.parent !== window) {
      try { window.parent.postMessage({ type: 'pdfdesk:note-task-action', action: action }, '*'); } catch (error) {}
    }
  });
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || typeof target.closest !== 'function') return;
    var toggle = target.closest('[data-reader-menu-toggle]');
    if (toggle !== null) {
      event.preventDefault();
      toggleMenu(toggle);
      return;
    }
    var closeButton = target.closest('[data-reader-menu-close]');
    if (closeButton !== null) {
      event.preventDefault();
      closeMenus();
      return;
    }
    var viewButton = target.closest('[data-reader-view]');
    if (viewButton !== null) {
      event.preventDefault();
      chooseView(viewButton.getAttribute('data-reader-view') || '');
      closeMenus();
      return;
    }
    var menuAction = target.closest('[data-reader-menu-action]');
    if (menuAction !== null) {
      event.preventDefault();
      if (menuAction.disabled === true) return;
      var action = menuAction.getAttribute('data-reader-menu-action') || '';
      if (action === 'print') {
        closeMenus();
        window.print();
        return;
      }
      if (action === 'gallery' || action === 'process') {
        closeMenus();
        postHostAction(action);
        return;
      }
      if (action === 'organize' || action === 'delete') {
        // Keep the menu open so a failed write/delete can show its line here;
        // a success reloads the page and drops the menu with it.
        postHostAction(action);
        return;
      }
      if (action === 'fill-empty' || action === 'fill-coverage' || action === 'rebuild' || action === 'summary-retry') {
        closeMenus();
        postHostAction(action);
        return;
      }
      return;
    }
    if (menu !== null && !menu.hasAttribute('hidden') && target.closest('[data-reader-host-menu]') === null) closeMenus();
  });
  function makeCardFooter(card) {
    var footer = document.createElement('div');
    footer.className = 'pdfdesk-card-actions';
    var nodes = Array.prototype.slice.call(card.querySelectorAll('.pdfdesk-act-group, .pdfdesk-act-block, .pdfdesk-chat-jump'));
    nodes = nodes.filter(function (node) {
      if (node.closest('.pdfdesk-co') !== card) return false;
      for (var index = 0; index < nodes.length; index += 1) {
        if (nodes[index] !== node && nodes[index].contains(node)) return false;
      }
      return true;
    });
    for (var index = 0; index < nodes.length; index += 1) footer.appendChild(nodes[index]);
    var rows = Array.prototype.slice.call(card.querySelectorAll(':scope > .pdfdesk-co-chat-row'));
    for (var rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      if (rows[rowIndex].children.length === 0) rows[rowIndex].parentNode.removeChild(rows[rowIndex]);
    }
    var address = card.getAttribute('data-pdfdesk-address') || '';
    if (CARD_ADDRESS.test(address)) {
      var jump = document.createElement('button');
      jump.type = 'button';
      jump.className = 'pdfdesk-jump-card';
      jump.setAttribute('data-reader-jump-card', '');
      jump.setAttribute('title', '在左侧打开原文 PDF');
      jump.setAttribute('aria-label', '跳转原文');
      jump.setAttribute('data-tip', '跳转到这条笔记对应的 PDF 原文');
      jump.innerHTML = JUMP_ICON + '<span>跳转原文</span>';
      footer.appendChild(jump);
    }
    if (footer.children.length === 0) return;
    function placeFooter() {
      var summary = card.tagName === 'DETAILS' ? card.querySelector(':scope > summary.pdfdesk-co-title') : null;
      if (card.tagName === 'DETAILS' && card.open !== true && summary !== null) summary.appendChild(footer);
      else card.appendChild(footer);
    }
    placeFooter();
    if (card.tagName === 'DETAILS') card.addEventListener('toggle', placeFooter);
  }
  function prepareCards() {
    var cards = Array.prototype.slice.call(document.querySelectorAll('.pdfdesk-co:not(.pdfdesk-co--anchor)'));
    for (var index = 0; index < cards.length; index += 1) {
      if (cards[index].getAttribute('data-reader-actions-ready') === 'true') continue;
      cards[index].setAttribute('data-reader-actions-ready', 'true');
      makeCardFooter(cards[index]);
    }
  }
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || typeof target.closest !== 'function') return;
    var jumpButton = target.closest('[data-reader-jump-card]');
    if (jumpButton !== null) {
      event.preventDefault();
      if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
      else if (typeof event.stopPropagation === 'function') event.stopPropagation();
      var owner = jumpButton.closest('.pdfdesk-co');
      var address = owner === null ? '' : String(owner.getAttribute('data-pdfdesk-address') || '');
      if (!CARD_ADDRESS.test(address)) return;
      jumpButton.classList.remove('is-jumping');
      void jumpButton.offsetWidth;
      jumpButton.classList.add('is-jumping');
      window.setTimeout(function () { jumpButton.classList.remove('is-jumping'); }, 260);
      if (window.parent !== window) {
        try { window.parent.postMessage({ type: 'pdfdesk:open-address', address: address }, '*'); } catch (error) {}
      }
      return;
    }
    var title = target.closest('.pdfdesk-co-title');
    if (title === null || title.closest('.pdfdesk-co') === null) return;
    // A button or link inside the title row does its own job: the bridge
    // handles the action and the 全部展开 pill folds its run. Never fold the
    // card for them.
    if (target.closest('[data-pdfdesk-action], a[href^="#addr-"]') !== null) return;
    var summary = title.tagName === 'SUMMARY' ? title : title.closest('summary');
    var fold = summary === null ? null : summary.parentElement;
    if (summary !== null && fold !== null && fold.tagName === 'DETAILS'
      && fold.classList.contains('pdfdesk-co')) {
      // This capture listener stops the click before it reaches the summary.
      // That keeps the bridge from reporting an original-page jump, but it
      // also cut off the browser's own summary activation (example cards never
      // opened). Toggle the card here instead; the toggle event moves the
      // action rail and ::details-content animates the reveal.
      if (typeof event.preventDefault === 'function') event.preventDefault();
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
      fold.open = fold.open !== true;
      return;
    }
    // A plain (non-details) card title folds nothing; the original-page jump
    // now lives on the explicit SVG+text button, so keep the bridge quiet.
    if (typeof event.stopPropagation === 'function') event.stopPropagation();
  }, true);
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || typeof target.closest !== 'function') return;
    var goto = target.closest('[data-reader-goto]');
    if (goto !== null) {
      event.preventDefault();
      var anchor = goto.getAttribute('data-reader-goto') || '';
      go(indexOfAnchor(anchor), view !== 'read');
      return;
    }
    if (!root.contains(target)) return;
    var jump = target.closest('[data-reader-jump]');
    if (jump !== null) {
      event.preventDefault();
      jumpToAddress(jump.getAttribute('data-reader-jump') || '');
      return;
    }
    var action = target.closest('[data-reader-action]');
    if (action === null) return;
    var name = action.getAttribute('data-reader-action');
    if (name === 'reflection-add-mode') {
      event.preventDefault();
      setReflectionAddMode(root.getAttribute('data-reflection-add') !== 'on');
      return;
    }
    if (name === 'nav') { event.preventDefault(); setNav(root.getAttribute('data-reader-nav') !== 'open'); return; }
    if (name === 'close-nav') { setNav(false); return; }
    if (name === 'home') { event.preventDefault(); showHome(); return; }
    if (name === 'print') { event.preventDefault(); window.print(); return; }
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      /* IME composition keeps Esc for cancelling the candidate, not for
         closing the find row or the menu. An open find row wins over the
         directory / host menu so Esc closes only the topmost layer. */
      if (event.isComposing === true || event.keyCode === 229) return;
      if (findState.open === true) { closeFind(); return; }
      if (menu !== null && !menu.hasAttribute('hidden')) { closeMenus(); return; }
      if (root.getAttribute('data-reader-nav') === 'open') setNav(false);
      return;
    }
    if ((event.ctrlKey === true || event.metaKey === true) && event.altKey !== true && event.shiftKey !== true) {
      if (typeof event.key === 'string' && event.key.toLowerCase() === 'f' && findRow !== null && findInput !== null) {
        event.preventDefault();
        openFind();
      }
    }
  });
  root.addEventListener('click', function (event) {
    var target = event.target;
    if (target === null || typeof target.closest !== 'function') return;
    var hostAction = target.closest('[data-reader-host-action]');
    if (hostAction !== null) {
      event.preventDefault();
      if (hostAction.disabled === true) return;
      postHostAction(hostAction.getAttribute('data-reader-host-action') || '');
      return;
    }
    var button = target.closest('button[data-reader-mode]');
    if (button === null) return;
    event.preventDefault();
    setMode(button.getAttribute('data-reader-mode'));
  });
  window.addEventListener('scroll', function () {
    if (view !== 'read' || ticking) return;
    ticking = true;
    window.requestAnimationFrame(function () {
      ticking = false;
      if (view !== 'read') return;
      if (mode === 'flow') {
        var next = activeFromViewport();
        if (next !== current) { current = next; render(); }
      }
      recordPosition();
      saveState();
    });
  }, { passive: true });
  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (data === null || typeof data !== 'object') return;
    if (data.type === 'pdfdesk:note-host') {
      applyHostState(data);
      return;
    }
    if (data.type === 'pdfdesk:note-task') {
      applyTaskUi(data.task);
      return;
    }
    if (data.type === 'pdfdesk:note-place-restore') {
      applyRememberedPlace(data.state);
      return;
    }
    if (data.type === 'pdfdesk:restore-scroll') {
      window.setTimeout(function () {
        if (view !== 'read') { window.scrollTo(0, 0); return; }
        var saved = positions[signature()];
        if (typeof saved === 'number' && isFinite(saved)) window.scrollTo(0, saved);
      }, 0);
      return;
    }
    if (data.type === 'pdfdesk:note-find') {
      if (data.action === 'open') openFind();
    }
  });
  try {
    if (narrow !== null && typeof narrow.addEventListener === 'function') {
      narrow.addEventListener('change', function () { setNav(false); });
    }
  } catch (error) {}
  prepareCards();
  applyActionTips();
  restoreState();
  var hash = '';
  try { hash = decodeURIComponent((window.location.hash || '').replace(/^#/, '')); } catch (error) {}
  if (hash !== '' && hash !== 'pdfdesk-cover') {
    var hashed = indexOfAnchor(hash);
    if (hashed >= 0) { current = hashed; view = 'read'; }
  }
  html.setAttribute('data-pdfdesk-note-view', view);
  setViewPressed(root.getAttribute('data-note-view') || 'full');
  setNav(false);
  render();
  if (view === 'read') {
    var initial = sections[current].querySelector('h2') || sections[current];
    var initialSaved = positions[signature()];
    window.requestAnimationFrame(function () {
      if (typeof initialSaved === 'number' && isFinite(initialSaved)) window.scrollTo(0, initialSaved);
      else initial.scrollIntoView({ block: 'start' });
    });
  } else {
    window.scrollTo(0, 0);
  }
  // Do not announce the initial home fallback: a fresh iframe that replaced a
  // split pane must wait for the parent's remembered place, not overwrite it.
  saveInitialState();
  root.setAttribute('data-reader-ready', 'true');
})();
`

export { decorateNoteReader, noteHostMenuHtml, NOTE_READER_CSS, NOTE_READER_SCRIPT, readerSubtoc }
