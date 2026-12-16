/**
 * Exercise-bank document renderer (2026-12-16).
 *
 * Turns one exercise product's Markdown + sidecars into one self-contained
 * HTML document with:
 *   - a star-map home: one ring per question (inner→outer, ≤10 per galaxy),
 *     numbered planet buttons, hover/serve bounty, `*` direct shortcuts and
 *     the ≤2s arrival overlay;
 *   - single-question pages: persistent table of contents, one question at a
 *     time, statement always visible, solution hidden until requested, and
 *     separate 解答 / 同逻辑 / 按逻辑 / 自动 subpages;
 *   - white-paper print rules: full booklet (all questions + solutions) or the
 *     current question/subpage; the star-map home never prints.
 *
 * It reuses the existing Markdown/KaTeX renderer for every content fragment,
 * and the fixed bridge script for address/focus/scroll compatibility. No new
 * client-side network request or storage access is introduced.
 *
 * @module dsh-pdf-workbench/exercise-bank
 */
import {
  documentHtml,
  escapeAttr,
  escapeHtml,
  katexStylesheet,
  renderMarkdownFragment,
} from './html-render.js'
import { normalizeSolutionBody, PENDING_SOLUTION_TEXT } from './exercise-page.js'
import { galaxyPagesOf, CATALOG_TAGS_MAX } from './exercise-catalog.js'
import { galaxyLayout } from './exercise-galaxy.js'
import { BANK_CSS, BANK_SCRIPT } from './exercise-bank-assets.js'

/** The number shown as a two-digit label (01, 02, …). */
function pad2(value) {
  const number = Math.max(0, Math.trunc(Number(value) || 0))
  return number < 10 ? `0${number}` : String(number)
}

/** Clip a string by code point for an act attribute. */
function clipChars(value, max) {
  const chars = Array.from(String(value ?? ''))
  return chars.length > max ? chars.slice(0, max).join('') : chars.join('')
}

/** FNV-1a hex signature for a scaffold panel (before/after comparison). */
function signatureOf(value) {
  let hash = 0x811c9dc5
  const text = JSON.stringify(value ?? null)
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** Five-slot star label, or the honest legacy placeholder. */
function starsLabel(stars) {
  const number = Number(stars)
  if (!Number.isInteger(number) || number < 1 || number > 5) return '暂无星级'
  return '★'.repeat(number) + '☆'.repeat(5 - number)
}

/** Whether an old heading is only Host's generic ordinal, not a real title. */
function genericHeadingOf(heading, ordinal) {
  const text = String(heading ?? '').trim()
  return text === '' || new RegExp(`^第\\s*${ordinal}\\s*题\\s*$`, 'u').test(text)
    || new RegExp(`^第\\s*[0-9一二三四五六七八九十百零〇两.]+\\s*题\\s*$`, 'u').test(text)
    || /^[0-9]+[.、．]?\s*$/u.test(text)
}

/**
 * Split one page into `##` sections without touching fenced code. All lines
 * stay in their section bodies, including fenced code; only headings outside
 * a code fence start a new section.
 * @param {unknown} markdown - page source.
 * @returns {Array<{ headingIndex: number, heading: string, body: string }>} sections.
 */
function sectionsOf(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/gu, '\n').split('\n')
  const sections = []
  let current = null
  let fence = ''
  for (const line of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)
    if (marker !== null) {
      if (fence === '') fence = marker[1][0]
      else if (marker[1][0] === fence && line.replace(marker[0], '').trim() === '') fence = ''
      if (current !== null) current.lines.push(line)
      continue
    }
    if (fence === '' && /^##\s/u.test(line)) {
      if (current !== null) sections.push(current)
      current = { headingIndex: sections.length, heading: line.slice(2).trim(), lines: [] }
      continue
    }
    if (current !== null) current.lines.push(line)
  }
  if (current !== null) sections.push(current)
  return sections.map(section => ({ headingIndex: section.headingIndex, heading: section.heading, body: section.lines.join('\n') }))
}

/**
 * The body of the first `::: <slug>` box in one section, with nested boxes
 * kept and code fences ignored. Returns '' when that box is absent.
 * @param {string} body - section Markdown.
 * @param {string} slug - box slug (`stmt` / `prf`).
 * @returns {string} inner Markdown, trimmed.
 */
function boxBodyOf(body, slug) {
  const lines = String(body ?? '').replace(/\r\n?/gu, '\n').split('\n')
  let fence = ''
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)
    if (marker !== null) {
      if (fence === '') fence = marker[1][0]
      else if (marker[1][0] === fence && line.replace(marker[0], '').trim() === '') fence = ''
      continue
    }
    if (fence !== '') continue
    const open = /^ {0,3}:::[ \t]*([A-Za-z][A-Za-z0-9_-]*)[ \t]*$/u.exec(line)
    if (open === null || open[1] !== slug) continue
    const collected = []
    let depth = 1
    let innerFence = ''
    for (index += 1; index < lines.length; index += 1) {
      const inner = lines[index]
      const innerMarker = /^ {0,3}(`{3,}|~{3,})/u.exec(inner)
      if (innerMarker !== null) {
        if (innerFence === '') innerFence = innerMarker[1][0]
        else if (innerMarker[1][0] === innerFence && inner.replace(innerMarker[0], '').trim() === '') innerFence = ''
        collected.push(inner)
        continue
      }
      if (innerFence === '') {
        if (/^ {0,3}:::[ \t]*$/u.test(inner)) {
          depth -= 1
          if (depth === 0) return collected.join('\n').trim()
          collected.push(inner)
          continue
        }
        if (/^ {0,3}:::[ \t]*[A-Za-z][A-Za-z0-9_-]*[ \t]*$/u.test(inner)) depth += 1
      }
      collected.push(inner)
    }
    return collected.join('\n').trim()
  }
  return ''
}

/** Remove a legacy leading five-star difficulty label from a statement body. */
function withoutLegacyStars(text) {
  return String(text ?? '').replace(/^\s*[★☆]{5}(?:\s+|$)/u, '').trim()
}

/**
 * Drop a printed page-number line copied out of the textbook, such as
 * `· 454 ·`. It is a running header, not part of the question or its proof.
 * Only a whole line made of the marker and a short page number is removed;
 * a numeric line inside a formula or a proof step is left alone.
 * @param {string} text - statement or proof Markdown.
 * @returns {string} the Markdown without standalone page markers.
 */
function withoutPageMarkers(text) {
  return String(text ?? '').replace(/^[ \t]*[·•∙・][ \t]*\d{1,4}[ \t]*[·•∙・][ \t]*(?:\r?\n|$)/gmu, '')
}

/**
 * Fallback statement body when an older page has no `::: stmt` box: text up to
 * the first box marker. Never guesses an answer from it.
 * @param {string} body - section Markdown.
 * @returns {string} fallback statement Markdown.
 */
function fallbackStatementOf(body) {
  const lines = String(body ?? '').split('\n')
  const out = []
  for (const line of lines) {
    if (/^ {0,3}:::/u.test(line)) break
    out.push(line)
  }
  return withoutLegacyStars(out.join('\n').trim())
}

/**
 * Render one Markdown body with the same renderer used everywhere else.
 * @param {string} markdown - body Markdown.
 * @param {string} assetDir - image base directory.
 * @returns {Promise<string>} fragment HTML.
 */
async function fragmentOf(markdown, assetDir) {
  const fragment = await renderMarkdownFragment(markdown, { assetDir, tocEntries: [] })
  return fragment.body
}

/**
 * Render a step title, unwrapping a single paragraph so it can sit in an h3.
 * @param {string} markdown - title Markdown.
 * @param {string} assetDir - image base directory.
 * @returns {Promise<string>} inline HTML (or a harmless escaped fallback).
 */
async function titleHtmlOf(markdown, assetDir) {
  const body = (await fragmentOf(markdown, assetDir)).trim()
  if (body === '') return ''
  const single = /^<p>([\s\S]*)<\/p>$/u.exec(body)
  return single === null ? body : single[1]
}

/** Build the inline style for a planet button from its layout. */
function planetStyle(ring) {
  return `--bank-x:${ring.x / 10};--bank-y:${ring.y / 6.8};--bank-planet-scale:${ring.scale}`
}

/**
 * The SVG sky for one galaxy page. Rings, stars and ticks are all decorative;
 * the accessible controls are the HTML planet buttons on top.
 * @param {ReturnType<typeof galaxyLayout>} layout - deterministic geometry.
 * @param {number} count - question count on this page.
 * @param {number} pageNumber - one-based galaxy page number for the aria label.
 * @returns {string} SVG HTML.
 */
function skySvg(layout, count, pageNumber) {
  const stars = layout.stars.map(star =>
    `<circle class="bank-star${star.bright ? ' bank-star-bright' : ''}" cx="${star.x}" cy="${star.y}" r="${star.r}" opacity="${star.opacity}"/>`,
  ).join('')
  const maxIndex = layout.rings.length - 1
  const ellipses = layout.rings.map((ring, index) => {
    const t = maxIndex === 0 ? 1 : index / maxIndex
    const outer = index === maxIndex
    const width = outer ? 1.35 : 0.5 + 0.3 * t
    const opacity = outer ? 0.88 : 0.2 + 0.32 * t
    const cls = outer ? 'bank-ring bank-ring-outer' : 'bank-ring'
    return `<ellipse class="${cls}" cx="${layout.centerX}" cy="${layout.centerY}" rx="${ring.rx}" ry="${ring.ry}" transform="rotate(${ring.tiltDeg} ${layout.centerX} ${layout.centerY})" style="stroke-width:${width};opacity:${opacity}"/>`
  }).join('')
  const outer = layout.rings[maxIndex]
  const ticks = []
  const tilt = outer.tiltDeg * Math.PI / 180
  for (let i = 0; i < 36; i += 1) {
    const angle = (i / 36) * Math.PI * 2
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const innerX = layout.centerX + outer.rx * c * Math.cos(tilt) - outer.ry * s * Math.sin(tilt)
    const innerY = layout.centerY + outer.rx * c * Math.sin(tilt) + outer.ry * s * Math.cos(tilt)
    const outerX = layout.centerX + (outer.rx + (i % 3 === 0 ? 8 : 4)) * c * Math.cos(tilt) - (outer.ry + (i % 3 === 0 ? 8 : 4)) * s * Math.sin(tilt)
    const outerY = layout.centerY + (outer.rx + (i % 3 === 0 ? 8 : 4)) * c * Math.sin(tilt) + (outer.ry + (i % 3 === 0 ? 8 : 4)) * s * Math.cos(tilt)
    ticks.push(`<line class="bank-tick" x1="${innerX.toFixed(1)}" y1="${innerY.toFixed(1)}" x2="${outerX.toFixed(1)}" y2="${outerY.toFixed(1)}" opacity="${i % 3 === 0 ? .55 : .28}"/>`)
  }
  return `<svg class="bank-orbit-map" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="第 ${pageNumber} 个星系，${count} 道题，${count} 条星环">`
    + `<g class="bank-starfield" aria-hidden="true">${stars}</g>`
    + `<line class="bank-axis" x1="44" y1="${layout.centerY}" x2="${layout.width - 44}" y2="${layout.centerY}"/>`
    + `<line class="bank-axis" x1="${layout.centerX}" y1="26" x2="${layout.centerX}" y2="${layout.height - 26}"/>`
    + `<circle class="bank-core-halo" cx="${layout.centerX}" cy="${layout.centerY}" r="56"/>`
    + `<g aria-hidden="true">${ellipses}</g>`
    + `<g aria-hidden="true">${ticks.join('')}</g>`
    + `<circle class="bank-core" cx="${layout.centerX}" cy="${layout.centerY}" r="13" style="stroke-width:1"/>`
    + `<circle class="bank-core-dot" cx="${layout.centerX}" cy="${layout.centerY}" r="3.2"/>`
    + '</svg>'
}

/**
 * Render the complete exercise-bank document.
 * @param {string} markdown - exercise product Markdown (source of truth for statements / stored answers).
 * @param {{
 *   title?: string, assetDir?: string, inlineFonts?: boolean,
 *   headingAnchors?: Array<{ headingIndex: number, address: string }>,
 *   scaffolds?: Array<{ headingIndex: number, mode: string, steps: Array<{ title: string, statement: string, proof: string }> }>,
 *   catalog?: { items?: Array<{ address: string, shortTitle?: string, stars?: number, tags?: string[], summary?: string }>, galaxy?: { seed?: string, layoutCount?: number } } | null,
 *   pageStem?: string, bookTitle?: string, chapterTitle?: string, groupLabel?: string
 * }} [options] - rendered fragments' shared options plus bank metadata.
 * @returns {Promise<string>} a complete self-contained HTML document.
 */
export async function renderExerciseBankHtml(markdown, options = {}) {
  const assetDir = typeof options.assetDir === 'string' ? options.assetDir : ''
  const pageStem = typeof options.pageStem === 'string' ? options.pageStem : ''
  const groupLabel = typeof options.groupLabel === 'string' && options.groupLabel.trim() !== ''
    ? options.groupLabel.trim() : '习题'
  const bookTitle = typeof options.bookTitle === 'string' ? options.bookTitle.trim() : ''
  const chapterTitle = typeof options.chapterTitle === 'string' ? options.chapterTitle.trim() : ''
  const chapterCode = typeof options.chapterCode === 'string' ? options.chapterCode.trim() : ''
  const chapterTopic = chapterTitle.replace(/^\s*第\s*[0-9零〇一二三四五六七八九十百]+\s*章\s*/u, '').trim() || chapterTitle || groupLabel
  const anchors = Array.isArray(options.headingAnchors) ? options.headingAnchors : []
  const catalogItems = new Map()
  for (const item of Array.isArray(options.catalog?.items) ? options.catalog.items : []) {
    if (item !== null && typeof item === 'object' && typeof item.address === 'string') catalogItems.set(item.address, item)
  }
  const scaffoldByHeading = new Map()
  for (const entry of Array.isArray(options.scaffolds) ? options.scaffolds : []) {
    if (entry === null || typeof entry !== 'object') continue
    if (!Number.isInteger(entry.headingIndex)) continue
    if (!Array.isArray(entry.steps) || entry.steps.length === 0) continue
    if (entry.mode !== 'same' && entry.mode !== 'steps' && entry.mode !== 'auto') continue
    let byMode = scaffoldByHeading.get(entry.headingIndex)
    if (byMode === undefined) {
      byMode = new Map()
      scaffoldByHeading.set(entry.headingIndex, byMode)
    }
    if (!byMode.has(entry.mode)) byMode.set(entry.mode, entry)
  }
  const sections = sectionsOf(markdown)
  const anchorByIndex = new Map()
  for (const anchor of anchors) {
    if (anchor === null || typeof anchor !== 'object') continue
    if (!Number.isInteger(anchor.headingIndex) || anchor.headingIndex < 0 || anchor.headingIndex >= sections.length) continue
    if (typeof anchor.address !== 'string' || anchor.address === '' || anchorByIndex.has(anchor.headingIndex)) continue
    anchorByIndex.set(anchor.headingIndex, anchor.address)
  }
  const orderedSections = [...anchorByIndex.keys()].sort((a, b) => a - b)
  const questions = []
  for (const headingIndex of orderedSections) {
    const section = sections[headingIndex]
    const address = anchorByIndex.get(headingIndex)
    const index = questions.length
    const ordinal = index + 1
    const stmtRaw = boxBodyOf(section.body, 'stmt')
    const proofRaw = boxBodyOf(section.body, 'prf')
    const statementMarkdown = withoutLegacyStars(withoutPageMarkers(stmtRaw !== '' ? stmtRaw : fallbackStatementOf(section.body)))
    const solutionMarkdown = normalizeSolutionBody(withoutPageMarkers(proofRaw))
    const solved = solutionMarkdown !== '' && solutionMarkdown !== PENDING_SOLUTION_TEXT
    const item = catalogItems.get(address) ?? {}
    const shortTitle = typeof item.shortTitle === 'string' ? item.shortTitle.trim() : ''
    const legacyTitle = genericHeadingOf(section.heading, ordinal) ? '' : section.heading.trim()
    const title = shortTitle !== '' ? shortTitle : (legacyTitle !== '' ? legacyTitle : '题目信息待生成')
    const stars = Number.isInteger(item.stars) && item.stars >= 1 && item.stars <= 5 ? item.stars : 0
    const tags = Array.isArray(item.tags) ? item.tags.slice(0, CATALOG_TAGS_MAX).filter(tag => typeof tag === 'string' && tag.trim() !== '') : []
    const summary = typeof item.summary === 'string' && item.summary.trim() !== '' ? item.summary.trim() : '题目信息待生成'
    const scaffoldMap = scaffoldByHeading.get(headingIndex) ?? new Map()
    const scaffold = {
      same: scaffoldMap.get('same') ?? null,
      steps: scaffoldMap.get('steps') ?? null,
      auto: scaffoldMap.get('auto') ?? null,
    }
    const statusItems = [
      { label: solved ? '已生成解答' : '待生成解答', on: solved },
    ]
    if (scaffold.same !== null) statusItems.push({ label: '有同逻辑拆解', on: true })
    if (scaffold.steps !== null) statusItems.push({ label: '有按逻辑拆解', on: true })
    questions.push({
      headingIndex, address, index, ordinal, title, shortTitle, stars, tags, summary,
      statementMarkdown, solutionMarkdown, solved, scaffold, statusItems,
    })
  }
  if (questions.length === 0) return ''
  const pages = galaxyPagesOf(questions.length)
  const pageOfQuestion = new Map()
  pages.forEach(page => page.indexes.forEach(index => pageOfQuestion.set(index, page.pageIndex)))
  const seed = typeof options.catalog?.galaxy?.seed === 'string' && options.catalog.galaxy.seed !== ''
    ? options.catalog.galaxy.seed : payloadFallbackSeed(bookTitle, chapterTitle, pageStem)
  const solvedTotal = questions.filter(question => question.solved).length
  const breakdownTotal = questions.reduce((sum, question) => sum + (question.scaffold.same ? 1 : 0) + (question.scaffold.steps ? 1 : 0), 0)
  const titleLength = Array.from(groupLabel).length
  const titleSize = titleLength <= 3 ? 'clamp(88px, 11vw, 200px)'
    : titleLength === 4 ? 'clamp(72px, 9.2vw, 168px)' : 'clamp(56px, 7.2vw, 128px)'
  const titleSizeSm = titleLength <= 3 ? 'clamp(54px, 12vw, 88px)'
    : titleLength === 4 ? 'clamp(46px, 10.5vw, 76px)' : 'clamp(38px, 8vw, 60px)'

  /* -------------------------------------------------------------- home -- */
  const firstPage = pages[0]
  const shortcutPages = pages.map(page => {
    const buttons = page.indexes.map(index => {
      const question = questions[index]
      return `<button type="button" class="bank-shortcut" data-bank-shortcut="${index}" aria-label="直接进入第 ${index + 1} 题：${escapeAttr(question.title)}" title="直接进入第 ${index + 1} 题">*</button>`
    }).join('')
    return `<div class="bank-shortcuts" data-bank-shortcuts-page="${page.pageIndex}"${page.pageIndex === 0 ? '' : ' hidden'}>${buttons}</div>`
  }).join('')
  const galaxiesHtml = pages.map(page => {
    const pageSeed = page.pageIndex === 0 ? seed : `${seed}|p${page.pageIndex + 1}`
    const layout = galaxyLayout(pageSeed, page.indexes.length)
    const planets = page.indexes.map((index, localIndex) => {
      const question = questions[index]
      const ring = layout.rings[localIndex]
      const aria = `第 ${index + 1} 题，${question.title}，${starsLabel(question.stars)}，${question.solved ? '已生成解答' : '待生成解答'}`
      return `<button type="button" class="bank-planet" data-bank-planet="${index}" data-solved="${question.solved}" aria-pressed="false" aria-label="${escapeAttr(aria)}" style="${planetStyle(ring)}"><span aria-hidden="true"></span></button>`
    }).join('')
    return `<section class="bank-galaxy" data-bank-galaxy="${page.pageIndex}" aria-label="第 ${page.pageIndex + 1} 个星系"${page.pageIndex === 0 ? '' : ' hidden'}>`
      + `<div class="bank-orbit">${skySvg(layout, page.indexes.length, page.pageIndex + 1)}${planets}</div>`
      + `<div class="bank-galaxy-foot"><span>ORBITAL FIELD / ${pad2(page.pageIndex + 1)}</span><span>${pad2(page.indexes.length)} RINGS · ONE PLANET EACH</span></div>`
      + '</section>'
  }).join('')
  const galaxyNav = pages.length > 1
    ? '<div class="bank-galaxy-nav" role="group" aria-label="切换星系">'
      + '<button type="button" class="bank-galaxy-btn" data-bank-galaxy-prev aria-label="上一个星系" title="上一个星系" disabled>←</button>'
      + `<span class="bank-galaxy-count" data-bank-galaxy-count aria-live="polite">01 / ${pad2(pages.length)}</span>`
      + '<button type="button" class="bank-galaxy-btn" data-bank-galaxy-next aria-label="下一个星系" title="下一个星系">→</button>'
      + '</div>'
    : ''
  const homeHtml = `<section class="bank-home" aria-label="习题题库星图">`
    + `<header class="bank-home-top"><div class="bank-crumb"><b>${escapeHtml(bookTitle)}</b><i>/</i>${escapeHtml(chapterTitle)}</div><div class="bank-edition"><span class="bank-edition-accent">INTERACTIVE</span><span class="bank-edition-sep">·</span><span>EXERCISE / <span data-bank-edition-page>01</span></span></div></header>`
    + '<div class="bank-home-body">'
    + '<div class="bank-intro">'
    + '<div class="bank-kicker"><span class="bank-kicker-rule" aria-hidden="true"></span><span>EXERCISE SET</span><span class="bank-kicker-sep" aria-hidden="true">/</span><span>' + escapeHtml(groupLabel) + ' · ' + escapeHtml(chapterTopic) + '</span></div>'
    + shortcutPages
    + `<h1 class="bank-title" style="--bank-title-size:${titleSize};--bank-title-size-sm:${titleSizeSm}">${escapeHtml(groupLabel)}</h1>`
    + `<p class="bank-chapter"><span>${escapeHtml(chapterTopic)}</span></p>`
    + '<div class="bank-stats" aria-label="本组习题统计">'
    + `<div class="bank-stat"><strong>${pad2(questions.length)}</strong><span>QUESTIONS</span></div>`
    + `<div class="bank-stat"><strong>${pad2(solvedTotal)}</strong><span>SOLVED</span></div>`
    + `<div class="bank-stat"><strong>${pad2(breakdownTotal)}</strong><span>BREAKDOWNS</span></div>`
    + '</div></div>'
    + '<div class="bank-sky">'
    + `<div class="bank-counter" aria-hidden="true"><strong data-bank-counter>${pad2(firstPage.indexes.length)}</strong><span>QUESTIONS<em>THIS ORBIT</em></span></div>`
    + galaxiesHtml
    + '</div></div>'
    + `<footer class="bank-home-foot"><div class="bank-foot-note"><b>STUDY SHEET</b> · ${pad2(questions.length)} QUESTIONS</div><div class="bank-foot-end"><span class="bank-foot-hint">点击星球拾取悬赏单 · 点 <b>*</b> 直达题目 <i aria-hidden="true">→</i></span>${galaxyNav}</div></footer>`
    + `<span class="bank-edge-label" aria-hidden="true">${escapeHtml(`${chapterCode !== '' ? `${chapterCode.toUpperCase()} / ` : ''}${chapterTopic}`)}</span>`
    + '</section>'

  /* ------------------------------------------------------------- bounty -- */
  const bountyHtml = '<aside class="bank-bounty" data-bank-bounty hidden data-bank-pinned="false" role="dialog" aria-label="悬赏单">'
    + '<div class="bank-bounty-top"><span>悬赏单 / WANTED</span><span class="bank-bounty-rule" aria-hidden="true"></span><span class="bank-bounty-no" data-bank-bounty-number>01</span></div>'
    + '<h2 class="bank-bounty-title" data-bank-bounty-title>题目信息待生成</h2>'
    + '<p class="bank-bounty-stars" data-bank-bounty-stars>暂无星级</p>'
    + '<p class="bank-bounty-summary" data-bank-bounty-summary>题目信息待生成</p>'
    + '<p class="bank-bounty-status" data-bank-bounty-status></p>'
    + '<p class="bank-bounty-tags" data-bank-bounty-tags></p>'
    + '<button type="button" class="bank-cta" data-bank-investigate>开始调查 <span aria-hidden="true">→</span></button>'
    + '<p class="bank-bounty-hint">点击星球固定悬赏单</p>'
    + '</aside>'
    + '<div class="bank-arrival" data-bank-arrival hidden aria-hidden="true"><div class="bank-arrival-streaks"></div><div class="bank-arrival-planet" data-bank-arrival-planet></div><div class="bank-arrival-label">APPROACHING</div></div>'

  /* ------------------------------------------------------------- reader -- */
  const tocHtml = '<nav class="bank-toc-list" aria-label="题目目录">' + questions.map(question =>
    `<button type="button" class="bank-toc-item" data-bank-jump="${question.index}" aria-current="false">`
    + `<span class="bank-toc-no">${pad2(question.index + 1)}</span>`
    + `<span class="bank-toc-title">${escapeHtml(question.title)}</span>`
    + `<span class="bank-toc-dot" data-solved="${question.solved}" aria-hidden="true"></span>`
    + `<span class="bank-sr">${question.solved ? '已生成解答' : '待生成解答'}</span>`
    + '</button>',
  ).join('') + '</nav>'
  const toolbarHtml = '<header class="bank-qtoolbar">'
    + '<div class="bank-qtools-left"><button type="button" class="bank-backbtn" data-bank-home title="返回题库星图"><span aria-hidden="true">←</span><span>返回题库</span></button><button type="button" class="bank-toc-toggle" data-bank-toc-open aria-controls="bank-toc" aria-expanded="false">目录</button></div>'
    + '<div class="bank-progress" aria-live="polite"><span class="bank-progress-label">题目进度</span><span>第</span><strong data-bank-progress>01</strong><span aria-hidden="true">/</span><span class="bank-progress-total" data-bank-progress-total>' + pad2(questions.length) + '</span><span>题</span><span class="bank-progress-track" aria-hidden="true"><i data-bank-progress-bar></i></span></div>'
    + '<div class="bank-qtools-right"><div class="bank-stepnav" role="group" aria-label="切换题目"><button type="button" data-bank-prev disabled>← 上一题</button><button type="button" data-bank-next' + (questions.length <= 1 ? ' disabled' : '') + '>下一题 →</button></div>'
    + '<div class="bank-printbtns" role="group" aria-label="打印"><button type="button" data-bank-print-all>打印全部</button><button type="button" data-bank-print-current>打印本页</button></div></div>'
    + '</header>'

  const questionsHtml = []
  for (const question of questions) {
    const statementHtml = question.statementMarkdown === ''
      ? '<p>（题干为空）</p>'
      : await fragmentOf(question.statementMarkdown, assetDir)
    const solutionHtml = question.solved ? await fragmentOf(question.solutionMarkdown, assetDir) : ''
    const tagMarkup = question.tags.map(tag => `<span class="bank-qtag">${escapeHtml(tag)}</span>`).join('')
    const tabsHtml = [
      { tab: 'answer', label: '解答', present: question.solved },
      { tab: 'same', label: '同逻辑', present: question.scaffold.same !== null },
      { tab: 'steps', label: '按逻辑', present: question.scaffold.steps !== null },
      { tab: 'auto', label: '自动', present: question.scaffold.auto !== null },
    ].map(item => `<button type="button" class="bank-tab" role="tab" id="bank-tab-${question.index}-${item.tab}" aria-controls="bank-panel-${question.index}-${item.tab}" aria-selected="false" data-bank-tab="${item.tab}" data-bank-present="${item.present}">${item.label}</button>`).join('')
    const answerEmpty = !question.solved
      ? '<div class="bank-empty"><p class="bank-empty-title">解答待生成</p><p>这道题还没有生成解答。可以沿用原来的「生成解答」链路，在习题会话里选择要解的题。</p><button type="button" class="bank-btn bank-btn-solid" data-bank-generate-answer>生成解答</button></div>'
      : ''
    const answerPanel = `<section class="bank-panel bank-panel-answer" id="bank-panel-${question.index}-answer" role="tabpanel" aria-labelledby="bank-tab-${question.index}-answer" data-bank-panel="answer" data-bank-existing="${question.solved}" hidden>`
      + '<div class="bank-panel-head"><h3>完整解答</h3><span>SOLUTION</span></div>'
      + (question.solved ? `<div class="bank-prose bank-proof-prose">${solutionHtml}</div>` : answerEmpty)
      + '</section>'
    const scaffoldPanels = []
    for (const mode of ['same', 'steps', 'auto']) {
      const label = mode === 'same' ? '同逻辑拆解' : mode === 'steps' ? '按逻辑拆解' : '自动拆解'
      const english = mode === 'same' ? 'SAME-LOGIC BREAKDOWN' : mode === 'steps' ? 'STEP-BY-STEP BREAKDOWN' : 'AUTO-SELECTED BREAKDOWN'
      const idleTitle = mode === 'same' ? '还没有同逻辑拆解' : mode === 'steps' ? '还没有按逻辑拆解' : '还没有自动拆解'
      const idleDescription = mode === 'same'
        ? '同逻辑会先证更简单或更弱的命题，让原题成为它的推论；生成后会在本页直接展开。'
        : mode === 'steps' ? '按逻辑会把解答拆成前后依赖的子目标，一步一步推过去；生成后会在本页直接展开。'
          : '「自动」会先在同逻辑、按逻辑中挑一种；结果写入对应的子页并自动打开，不会另外保存第三份。'
      const requestLabel = mode === 'same' ? '请求同逻辑拆解' : mode === 'steps' ? '请求按逻辑拆解' : '让模型自动选择'
      const entry = question.scaffold[mode]
      let panelBody = ''
      let sig = ''
      if (entry !== null) {
        sig = signatureOf({ mode, steps: entry.steps })
        const stepParts = []
        for (let stepIndex = 0; stepIndex < entry.steps.length; stepIndex += 1) {
          const step = entry.steps[stepIndex]
          const stepTitle = await titleHtmlOf(step.title || `第 ${stepIndex + 1} 步`, assetDir)
          const stepStatement = await fragmentOf(step.statement, assetDir)
          const stepProof = step.proof.trim() === '' ? '' : await fragmentOf(step.proof, assetDir)
          stepParts.push(`<div class="bank-step"><span class="bank-step-no" aria-hidden="true">${pad2(stepIndex + 1)}</span>`
            + `<h3 class="bank-step-title">${stepTitle}</h3>`
            + `<div class="bank-prose bank-step-statement">${stepStatement}</div>`
            // The proof is a disclosure, closed by default: a step first shows
            // its statement, and 「证明 / PROOF」 expands on demand.
            + (stepProof === '' ? '' : `<details class="bank-step-proof"><summary class="bank-step-proof-label">证明 / PROOF</summary><div class="bank-prose">${stepProof}</div></details>`)
            + '</div>')
        }
        panelBody = `<div class="bank-steps">${stepParts.join('')}</div>`
      } else {
        panelBody = `<div class="bank-empty"><p class="bank-empty-title" data-bank-wait-title data-bank-idle-title="${escapeAttr(idleTitle)}">${escapeHtml(idleTitle)}</p><p>${escapeHtml(idleDescription)}</p><p class="bank-empty-note" data-bank-wait-note data-bank-idle-note=""></p><button type="button" class="bank-btn" data-bank-request-scaffold="${mode}" data-bank-idle-label="${escapeAttr(requestLabel)}">${escapeHtml(requestLabel)}</button></div>`
      }
      scaffoldPanels.push(`<section class="bank-panel bank-panel-scaffold" id="bank-panel-${question.index}-${mode}" role="tabpanel" aria-labelledby="bank-tab-${question.index}-${mode}" data-bank-panel="${mode}" data-bank-existing="${entry !== null}" data-bank-sig="${sig}" hidden>`
        + `<div class="bank-panel-head"><h3>${label}</h3><span>${english}</span></div>${panelBody}</section>`)
    }
    questionsHtml.push(`<article class="bank-question" id="addr-${escapeAttr(question.address)}" data-pdfdesk-address="${escapeAttr(question.address)}" data-bank-question="${question.index}" data-bank-address="${escapeAttr(question.address)}" data-solved="${question.solved}" hidden tabindex="-1" aria-labelledby="bank-qtitle-${question.index}">`
      + '<header class="bank-qhead">'
      + `<div class="bank-qno" aria-hidden="true"><span>Q</span><strong>${pad2(question.index + 1)}</strong></div>`
      + '<div class="bank-qheading">'
      + `<p class="bank-qkicker">${escapeHtml(groupLabel)} · 第 ${question.index + 1} 题</p>`
      + `<h2 class="bank-qtitle" id="bank-qtitle-${question.index}" data-bank-qtitle tabindex="-1">${escapeHtml(question.title)}</h2>`
      + `<div class="bank-qmeta"><span class="bank-qstars">${escapeHtml(starsLabel(question.stars))}</span>${tagMarkup}<button type="button" class="bank-linkbtn" data-bank-open-note>在笔记中查看</button></div>`
      + '</div></header>'
      + `<section class="bank-statement" aria-label="题干"><div class="bank-sectionlabel"><span>题干</span><i>PROBLEM STATEMENT</i></div><div class="bank-prose bank-statement-prose">${statementHtml}</div></section>`
      + '<div class="bank-actbar">'
      + `<button type="button" class="bank-cta bank-reveal" data-bank-reveal aria-expanded="false">显示解答</button>`
      + `<div class="bank-tabs" role="tablist" aria-label="题内子页">${tabsHtml}</div>`
      + '</div>'
      + answerPanel + scaffoldPanels.join('')
      + '</article>')
  }

  const readerHtml = '<div class="bank-reader" data-bank-reader data-toc-open="false">'
    + '<button type="button" class="bank-toc-scrim" data-bank-toc-close aria-label="关闭题目目录" tabindex="-1"></button>'
    + '<aside class="bank-toc" id="bank-toc" aria-label="题目目录">'
    + '<div class="bank-toc-head"><div><span class="bank-toc-kicker">CONTENTS</span><h2>题目目录</h2></div><button type="button" class="bank-toc-close" data-bank-toc-close aria-label="关闭题目目录">×</button></div>'
    + `<p class="bank-toc-mention">${escapeHtml(groupLabel)} · 共 ${questions.length} 题</p>`
    + tocHtml
    + `<div class="bank-toc-foot"><span data-bank-toc-progress>01</span> / ${pad2(questions.length)} · ${escapeHtml(chapterTitle)}</div>`
    + '</aside>'
    + '<main class="bank-main">' + toolbarHtml
    + `<div class="bank-question-viewport" data-bank-question-viewport>${questionsHtml.join('')}</div>`
    + '</main></div>'

  const bankData = {
    groupLabel,
    pageStem,
    pages: pages.map(page => ({ index: page.pageIndex, start: page.start, end: page.end, count: page.indexes.length })),
    questions: questions.map(question => ({
      index: question.index,
      page: pageOfQuestion.get(question.index) ?? 0,
      address: question.address,
      number: pad2(question.index + 1),
      title: question.title,
      stars: starsLabel(question.stars),
      summary: question.summary,
      tags: question.tags.map(tag => `#${tag}`).join('  '),
      statusItems: question.statusItems,
      solved: question.solved,
      same: question.scaffold.same !== null,
      steps: question.scaffold.steps !== null,
      auto: question.scaffold.auto !== null,
      actText: clipChars(question.statementMarkdown, 4000),
    })),
  }
  const dataJson = JSON.stringify(bankData).replace(/</gu, '\\u003c').replace(/\u2028/gu, '\\u2028').replace(/\u2029/gu, '\\u2029')
  const body = homeHtml + bountyHtml + readerHtml
    + `<script type="application/json" id="bank-data">${dataJson}</script>`
  const mathCss = body.includes('class="katex') ? await katexStylesheet(body, options.inlineFonts !== false) : ''
  const docTitle = options.title || `${bookTitle} · ${chapterTitle} · ${groupLabel}`
  return documentHtml(docTitle, body, mathCss, {
    bridge: true,
    extraCss: BANK_CSS,
    extraScript: BANK_SCRIPT,
    articleClass: 'pdfdesk-bank',
    articleAttributes: 'data-bank-root data-view="home" data-galaxy-page="0" data-print="" data-print-tab="statement"',
    bodyClass: 'pdfdesk-bank-body',
  })
}

/**
 * A deterministic seed fallback for a caller that has no persisted catalog
 * (normal rendering always passes the catalog with its persisted seed). It
 * exists only so the pure renderer never invents Math.random on each call.
 * @param {string} bookTitle - book title.
 * @param {string} chapterTitle - chapter title.
 * @param {string} pageStem - product stem.
 * @returns {string} a stable hex-like seed.
 */
function payloadFallbackSeed(bookTitle, chapterTitle, pageStem) {
  return `fallback-${signatureOf({ bookTitle, chapterTitle, pageStem })}`
}

export {
  sectionsOf as bankSectionsOf,
  boxBodyOf as bankBoxBodyOf,
  starsLabel as bankStarsLabel,
}
