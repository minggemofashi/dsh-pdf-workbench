/**
 * Chapter-level textbook-exercise overview (design A) and its old-style
 * per-section homepages.
 *
 * The chapter page is ONLY the galaxy atlas: a galaxy or its ⊛ shortcut is a
 * real link to `?section=<id>`, which serves the same mature
 * `renderExerciseBankHtml` homepage as an old 习题X 解答 product.  The canonical
 * index is the only source for both: no model, no old artifact lookup.
 *
 * @module dsh-pdf-workbench/chapter-exercise-home
 */
import {
  documentHtml,
  escapeAttr,
  escapeHtml,
  katexStylesheet,
  renderMarkdownFragment,
} from './html-render.js'
import {
  buildExerciseMarkdown,
  normalizeSolutionBody,
  PENDING_SOLUTION_TEXT,
} from './exercise-page.js'
import { renderExerciseBankHtml } from './exercise-bank.js'
import { CHAPTER_HOME_CSS, CHAPTER_HOME_SCRIPT } from './chapter-exercise-home-assets.js'

/**
 * Bump when the generated overview or its inline CSS/JS changes.
 * 9 (2026-12-20): the section page's export message carries its canonical
 * section id, so a cached section page is rendered again with the new script.
 * 16 (2026-12-21): narrow empty-state layout and native-text-damaged notice.
 * 17 (2026-12-23): the shared bridge skips generic selected-text quoting on
 * exercise-bank pages (the in-page 问 AI 这道题 entry stays).
 */
export const CHAPTER_BANK_RENDERER_VERSION = 17
export const CHAPTER_EXERCISES_TITLE = '章节习题'
const CHAPTER_HOME_PAGE_SIZE = 5
const CHAPTER_HOME_POSITIONS = Object.freeze({
  1: [[1045, 468]],
  2: [[790, 474], [1280, 408]],
  3: [[792, 492], [1045, 308], [1286, 492]],
  4: [[712, 478], [876, 336], [1222, 334], [1388, 486]],
  5: [[679, 484], [787, 380], [1279, 332], [1396, 480], [1120, 624]],
})

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function trimOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}
function pad2(value) {
  return String(Math.max(0, Math.trunc(Number(value) || 0))).padStart(2, '0')
}

/** A miniature orbital map: orbits grow with the exercise count, one dot per exercise. */
function chapterHomeGlyphSvg(count, ordinal) {
  const rings = Math.max(4, Math.min(12, Math.trunc(Number(count) || 0)))
  const tilts = [-13, -18, -9, -16, -11, -20, -8, -15, -12, -19, -10, -17]
  const phases = [17, 73, 41, 123, 59, 91, 11, 137, 29, 107, 61, 151]
  const tilt = tilts[ordinal % tilts.length]
  const phase = phases[ordinal % phases.length]
  const c = Math.cos(tilt * Math.PI / 180)
  const s = Math.sin(tilt * Math.PI / 180)
  let ellipses = ''
  let dots = ''
  for (let i = 0; i < rings; i += 1) {
    const f = (i + 1) / rings
    const rx = 45 + f * 58
    const ry = rx * (0.58 + 0.03 * Math.sin(phase + i * 0.7))
    const outer = i === rings - 1
    const opacity = (0.44 + f * 0.36).toFixed(2)
    ellipses += `<ellipse class="cx-g-ring${outer ? ' cx-g-ring-outer' : ''}" cx="120" cy="120" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" transform="rotate(${tilt} 120 120)" opacity="${opacity}"/>`
  }
  const visibleDots = Math.max(0, Math.min(48, Math.trunc(Number(count) || 0)))
  for (let i = 0; i < visibleDots; i += 1) {
    const ringIndex = i % rings
    const f = (ringIndex + 1) / rings
    const rx = 45 + f * 58
    const ry = rx * (0.58 + 0.03 * Math.sin(phase + ringIndex * 0.7))
    const slot = Math.floor(i / rings)
    const slotsOnRing = Math.ceil((visibleDots - ringIndex) / rings)
    const angle = (phase + i * 137.508 + slot * (360 / Math.max(1, slotsOnRing))) * Math.PI / 180
    const x0 = rx * Math.cos(angle)
    const y0 = ry * Math.sin(angle)
    const x = 120 + x0 * c - y0 * s
    const y = 120 + x0 * s + y0 * c
    const dr = 2.2 + f * 1.55
    dots += `<circle class="${i % 3 === 0 ? 'cx-g-dot' : 'cx-g-dot-alt'}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${dr.toFixed(1)}"/>`
  }
  return `<svg class="cx-glyph" viewBox="0 0 240 240" aria-hidden="true" focusable="false">${ellipses}${dots}<circle class="cx-g-halo" cx="120" cy="120" r="13"/><circle class="cx-g-core" cx="120" cy="120" r="6.2"/><circle class="cx-g-shine" cx="120" cy="120" r="2.2"/></svg>`
}

/** The one full-page orbital drawing behind the five galaxy buttons. */
function chapterHomeSkySvg() {
  const cx = 1045
  const cy = 442
  const tilt = -9
  const rings = [[408,255],[360,230],[314,205],[270,178],[225,150],[180,122],[135,98]]
  const c = Math.cos(tilt * Math.PI / 180)
  const s = Math.sin(tilt * Math.PI / 180)
  let ellipses = ''
  for (let i = 0; i < rings.length; i += 1) {
    const [rx, ry] = rings[i]
    const outer = i === 0 || i === rings.length - 1
    ellipses += `<ellipse class="cx-ring${i === 0 ? ' cx-ring-outer' : ''}" cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${tilt} ${cx} ${cy})" stroke-width="${i === 0 ? 1.35 : (outer ? 1 : 0.8)}" opacity="${i === 0 ? '.62' : (outer ? '.6' : (.52 - i * .035).toFixed(2))}"/>`
  }
  let ticks = ''
  const tr = rings[0]
  const point = (x, y) => [cx + x * c - y * s, cy + x * s + y * c]
  for (let i = 0; i < 60; i += 1) {
    const a = (i * 6 + 2) * Math.PI / 180
    const x1 = tr[0] * Math.cos(a), y1 = tr[1] * Math.sin(a)
    const x2 = (tr[0] + (i % 5 === 0 ? 9 : 4)) * Math.cos(a), y2 = (tr[1] + (i % 5 === 0 ? 7 : 3)) * Math.sin(a)
    const [ax, ay] = point(x1, y1)
    const [bx, by] = point(x2, y2)
    ticks += `<line class="cx-tick" x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" opacity="${i % 5 === 0 ? '.55' : '.28'}"/>`
  }
  const starX = [614,662,718,1260,1348,1414,1472,604,1236,1300,1390,1458,648,738,1226,1330,1430,648,700,786,1192,1250,1330,1450,1490]
  const starY = [354,122,138,66,88,80,270,530,518,568,530,590,598,550,424,472,450,220,230,94,590,536,608,142,588]
  let stars = ''
  for (let i = 0; i < starX.length; i += 1) stars += `<circle cx="${starX[i]}" cy="${starY[i]}" r="${i % 5 === 0 ? 1.2 : .9}" fill="var(--tb-orbit)" opacity="${i % 3 === 0 ? '.42' : '.27'}"/>`
  return `<svg class="cx-orbit-map" viewBox="0 0 1600 1000" preserveAspectRatio="none" aria-hidden="true" focusable="false"><circle class="cx-map-halo" cx="${cx}" cy="${cy}" r="72"/><line class="cx-axis" x1="568" y1="${cy}" x2="1522" y2="${cy}"/><line class="cx-axis" x1="${cx}" y1="136" x2="${cx}" y2="816"/><g aria-hidden="true">${stars}</g><g aria-hidden="true">${ellipses}</g><g aria-hidden="true">${ticks}</g><circle class="cx-map-core" cx="${cx}" cy="${cy}" r="15" stroke-width="1.3"/><circle class="cx-map-dot" cx="${cx}" cy="${cy}" r="4.3"/></svg>`
}

/** Ordered groups/questions from the canonical index; orphan questions stay visible. */
function chapterHomeModel(index) {
  const record = isRecord(index) ? index : {}
  const rawQuestions = Array.isArray(record.questions) ? record.questions : []
  const questions = []
  for (const item of rawQuestions) {
    if (!isRecord(item)) continue
    const address = trimOf(item.address)
    if (address === '') continue
    const position = Number(item.position)
    const page = Number(item.page)
    questions.push({
      address, sectionId: trimOf(item.sectionId),
      position: Number.isFinite(position) ? position : questions.length,
      number: trimOf(item.number), page: Number.isFinite(page) && page > 0 ? page : 0,
      statement: typeof item.statement === 'string' ? item.statement : '',
    })
  }
  const byAddress = new Map(questions.map(question => [question.address, question]))
  const claimed = new Set()
  const groups = []
  const rawGroups = Array.isArray(record.groups) ? record.groups : []
  for (let order = 0; order < rawGroups.length; order += 1) {
    const item = rawGroups[order]
    if (!isRecord(item)) continue
    let sectionId = trimOf(item.sectionId)
    if (sectionId === '') sectionId = `section-${order + 1}`
    const addresses = Array.isArray(item.addresses) ? item.addresses.filter(address => typeof address === 'string' && address !== '') : []
    const owned = []
    const take = question => {
      if (question === undefined || claimed.has(question.address)) return
      claimed.add(question.address); owned.push(question)
    }
    for (const address of addresses) take(byAddress.get(address))
    for (const question of questions) if (question.sectionId === sectionId) take(question)
    if (owned.length === 0) continue
    for (const question of owned) question.sectionId = sectionId
    groups.push({
      sectionId, label: trimOf(item.label) || '习题', number: trimOf(item.number),
      title: trimOf(item.title), addresses: owned.map(question => question.address), questions: owned,
    })
  }
  const rest = questions.filter(question => !claimed.has(question.address))
  if (rest.length > 0) {
    const sectionId = '__ungrouped__'
    for (const question of rest) question.sectionId = sectionId
    groups.push({ sectionId, label: '习题', number: '', title: '', addresses: rest.map(q => q.address), questions: rest })
  }
  const ordered = []
  for (const group of groups) {
    for (const question of group.questions) {
      question.index = ordered.length
      question.numberText = question.number !== '' ? question.number : String(ordered.length + 1)
      ordered.push(question)
    }
  }
  return { groups, questions: ordered }
}

/** Clean one stored answer before handing it to the mature old-bank markdown builder. */
function answerBodyOf(raw, origin) {
  const source = typeof raw === 'string' ? raw.trim() : ''
  if (source === '') return ''
  const legacy = origin === undefined || origin === null || origin === '' || origin === 'md' || origin === 'solutions'
  let body = legacy ? normalizeSolutionBody(source) : source
  if (body === '') return ''
  const stmt = /^:::\s*stmt[^\n]*\n[\s\S]*?\n:::\s*(?:\n|$)/iu.exec(body)
  if (stmt !== null) body = body.slice(stmt[0].length).trim()
  const plain = body.replace(/^:::\s*[A-Za-z-]*\s*$/gmu, '').replace(PENDING_SOLUTION_TEXT, '').trim()
  if (plain === '' || body.trim() === PENDING_SOLUTION_TEXT) return ''
  return body
}

function sectionFileName(ordinal) {
  return `section-${pad2(ordinal + 1)}.html`
}

/**
 * Keep the book's own line-separated exercise structure readable. The source
 * format uses one newline both for a new sub-question (`a)`, `b)`, …) and for
 * a new prose/math block; CommonMark otherwise joins those lines with spaces.
 * Only this generated old-bank Markdown is normalized: blank line between
 * adjacent prose/math lines, while fenced code, display-math blocks, table
 * rows and list items keep their structural newlines untouched.
 * @param {unknown} raw - one canonical statement or cleaned answer body.
 * @returns {string} Markdown with paragraph separation.
 */
function paragraphizedExerciseMarkdown(raw) {
  const source = typeof raw === 'string' ? raw.replace(/\r\n?/gu, '\n') : ''
  if (!source.includes('\n')) return source
  const lines = source.split('\n')
  const out = []
  let fence = ''
  let closeMath = ''
  const isTableRow = line => /^\s*\|.*\|\s*$/u.test(line)
  const isListLine = line => /^\s*(?:[-+*]|\d+[.)])\s+/u.test(line)
  const openingFence = line => {
    const found = /^\s*(```+|~~~+)/u.exec(line)
    return found === null ? '' : found[1].slice(0, 3)
  }
  const displayDelimiter = line => {
    const trimmed = line.trim()
    if (trimmed.startsWith('$$')) {
      const rest = trimmed.slice(2)
      return rest.includes('$$') ? '' : '$$'
    }
    if (trimmed.startsWith('\\[')) return trimmed.includes('\\]') ? '' : '\\]'
    return ''
  }
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const trimmed = line.trim()
    if (fence !== '') {
      out.push(line)
      if (trimmed.startsWith(fence)) fence = ''
      continue
    }
    if (closeMath !== '') {
      out.push(line)
      if (trimmed.includes(closeMath)) closeMath = ''
      continue
    }
    const fenceStart = openingFence(line)
    if (fenceStart !== '') {
      if (out.length > 0 && out[out.length - 1].trim() !== '') out.push('')
      out.push(line)
      fence = fenceStart
      continue
    }
    const mathStart = displayDelimiter(line)
    if (mathStart !== '') {
      if (out.length > 0 && out[out.length - 1].trim() !== '') out.push('')
      out.push(line)
      closeMath = mathStart
      continue
    }
    const previous = index > 0 ? lines[index - 1] : ''
    const bothTableRows = isTableRow(previous) && isTableRow(line)
    const bothListItems = isListLine(previous) && isListLine(line)
    if (trimmed !== '' && previous.trim() !== '' && !bothTableRows && !bothListItems) out.push('')
    out.push(line)
  }
  return out.join('\n')
}

/** File name + identity of every generated old-bank section page. */
export function chapterExerciseSectionsOf(index) {
  return chapterHomeModel(index).groups.map((group, ordinal) => ({
    sectionId: group.sectionId, label: group.label, ordinal, fileName: sectionFileName(ordinal),
  }))
}

function inlineMarkupOf(body) {
  const trimmed = body.trim()
  const match = /^<p>([\s\S]*)<\/p>$/u.exec(trimmed)
  return match === null ? trimmed : match[1]
}

/**
 * Render the chapter overview. It contains only navigation, counts and the
 * KaTeX-rendered section captions; no statement or answer is put in the DOM.
 */
export async function renderChapterExerciseHtml(index, options = {}) {
  const opts = isRecord(options) ? options : {}
  const record = isRecord(index) ? index : {}
  const theme = opts.theme === 'dark' ? 'dark' : 'light'
  const book = trimOf(opts.book) || trimOf(record.book)
  const code = trimOf(opts.code) || trimOf(record.code)
  const bookTitle = trimOf(opts.bookTitle)
  const chapterTitle = trimOf(opts.chapterTitle)
  const assetDir = typeof opts.assetDir === 'string' ? opts.assetDir : ''
  const inlineFonts = opts.inlineFonts !== false
  const ocrBlocked = isRecord(opts.ocrBlocked) ? opts.ocrBlocked : null
  const ocrReview = ocrBlocked !== null && Array.isArray(ocrBlocked.review)
    ? [...new Set(ocrBlocked.review.map(page => Number(page)).filter(page => Number.isInteger(page) && page > 0))].sort((left, right) => left - right)
    : []
  const ocrCoverage = ocrBlocked !== null && Number.isFinite(Number(ocrBlocked.coverage)) ? Number(ocrBlocked.coverage) : 0
  const { groups, questions } = chapterHomeModel(record)
  for (const group of groups) {
    if (group.title === '') { group.titleHtml = escapeHtml(group.label); continue }
    const rendered = await renderMarkdownFragment(group.title, { assetDir, tocEntries: [], exerciseLeads: false })
    group.titleHtml = inlineMarkupOf(rendered.body)
  }
  const chapterTitleHtml = chapterTitle === '' ? '' : inlineMarkupOf((await renderMarkdownFragment(chapterTitle, { assetDir, tocEntries: [], exerciseLeads: false })).body)
  const homeHref = sectionId => {
    const query = [`book=${encodeURIComponent(book)}`, `code=${encodeURIComponent(code)}`]
    if (sectionId !== '') query.push(`section=${encodeURIComponent(sectionId)}`)
    if (theme === 'dark') query.push('theme=dark')
    return `?${query.join('&')}`
  }
  const homePages = []
  for (let start = 0; start < groups.length; start += CHAPTER_HOME_PAGE_SIZE) {
    homePages.push(groups.slice(start, start + CHAPTER_HOME_PAGE_SIZE).map((group, local) => ({ group, ordinal: start + local })))
  }
  const firstHomePage = homePages.length === 0 ? [] : homePages[0]
  const homeShortcutsHtml = homePages.map((page, pageIndex) => {
    const buttons = page.map(({ group }) => {
      const titleText = group.title === '' ? group.label : `${group.label} · ${group.title}`
      return `<a class="cx-shortcut" href="${escapeAttr(homeHref(group.sectionId))}" data-cx-shortcut="${escapeAttr(group.sectionId)}" aria-label="${escapeAttr(`直达${titleText}`)}" title="${escapeAttr(`直达${titleText}`)}">⊛</a>`
    }).join('')
    return `<div class="cx-shortcuts" data-cx-shortcuts-page="${pageIndex}"${pageIndex === 0 ? '' : ' hidden'}>${buttons}</div>`
  }).join('')
  const homePagesHtml = homePages.map((page, pageIndex) => {
    const positions = CHAPTER_HOME_POSITIONS[page.length] ?? CHAPTER_HOME_POSITIONS[5]
    const nodes = page.map(({ group, ordinal }, local) => {
      const count = group.questions.length
      const titleText = group.title === '' ? '本节习题' : group.title
      const aria = `进入${group.label}的旧版首页：${titleText}，${count} 道习题`
      const [x, y] = positions[local]
      return `<a class="cx-galaxy" href="${escapeAttr(homeHref(group.sectionId))}" data-textbook-section="${escapeAttr(group.sectionId)}" aria-label="${escapeAttr(aria)}" title="${escapeAttr(`进入${group.label} · ${titleText}`)}" style="left:${(x / 16).toFixed(2)}%;top:${(y / 10).toFixed(2)}%">`
        + `<span class="cx-orb" aria-hidden="true">${chapterHomeGlyphSvg(count, ordinal)}</span>`
        + `<span class="cx-caption"><span class="cx-cap-main"><b>${pad2(ordinal + 1)}</b><span>${escapeHtml(group.label)}</span></span>`
        + `<span class="cx-cap-sub">${group.titleHtml}</span></span></a>`
    }).join('')
    return `<div class="cx-page" data-cx-page="${pageIndex}"${pageIndex === 0 ? '' : ' hidden'}>${nodes}</div>`
  }).join('')
  const homeStats = ocrBlocked !== null ? '' : '<div class="cx-stats" aria-label="本章习题统计">'
    + `<span class="cx-stat"><strong>${pad2(groups.length)}</strong><span>GROUPS</span></span>`
    + `<span class="cx-stat"><strong>${pad2(questions.length)}</strong><span>EXERCISES</span></span>`
    + `<span class="cx-stat"><strong>${pad2(homePages.length)}</strong><span>PAGES</span></span></div>`
  const pagerHtml = homePages.length > 1
    ? '<div class="cx-pager" role="group" aria-label="切换星系页">'
      + '<button type="button" class="cx-nav-btn" data-cx-page-prev aria-label="上一页" title="上一页" disabled>←</button>'
      + `<span class="cx-nav-count" data-cx-page-position aria-live="polite">01 / ${pad2(homePages.length)}</span>`
      + '<button type="button" class="cx-nav-btn" data-cx-page-next aria-label="下一页" title="下一页">→</button></div>'
    : ''
  const homeKickerTail = chapterTitle === '' ? CHAPTER_EXERCISES_TITLE : `${CHAPTER_EXERCISES_TITLE} · ${chapterTitleHtml}`
  const homeEdge = `${code === '' ? '' : `${code.toUpperCase()} / `}${chapterTitle}`
  const ocrPageList = ocrReview.length === 0 ? '' : `（第 ${ocrReview.join('、')} 页）`
  const ocrCoverageText = ocrCoverage > 0 ? `，当前覆盖率 ${Math.round(ocrCoverage * 100)}%` : ''
  const nativeTextBroken = ocrBlocked !== null && ocrBlocked.nativeTextBroken === true
  const prepButtonHtml = '<div class="cx-empty-actions"><button type="button" class="cx-open-note-prep" data-cx-open-note-prep>准备笔记：建立前缀与 OCR</button></div>'
  const ocrNoticeHtml = ocrBlocked === null
    ? ''
    : nativeTextBroken
      ? `<div class="cx-empty-state cx-ocr-state"><div class="tb-empty"><p class="tb-empty-title">原生文字层已损坏，本章习题暂时无法提取</p><p>这一章 PDF 自带的文字层读出来是乱码，不是没有习题。请先在笔记页建立前缀并完成 OCR；识别可用后，本页会自动重建。</p>${prepButtonHtml}</div></div>`
      : `<div class="cx-empty-state cx-ocr-state"><div class="tb-empty"><p class="tb-empty-title">OCR 不完整，本章习题尚未完整读取</p>`
      + (ocrReview.length > 0
        ? `<p>OCR 有 ${ocrReview.length} 页返回空文本${escapeHtml(ocrPageList)}${escapeHtml(ocrCoverageText)}，其中可能包含缺失的习题。</p><p>补识别这些页后，本页会自动重建并补齐习题。</p>`
          + `<div class="cx-empty-actions"><button type="button" class="cx-open-note-prep" data-cx-reocr data-pages="${escapeAttr(ocrReview.join(','))}"${opts.ocrBusy === true ? ' disabled data-cx-reocr-busy="true" aria-busy="true"' : ''}>重新识别未识别的 ${ocrReview.length} 页${escapeHtml(ocrPageList)}</button></div>`
        : `<p>当前 OCR 质量未达到可用标准${escapeHtml(ocrCoverageText)}，本章习题还不能可靠提取。请先在笔记页补识别后再打开。</p>${prepButtonHtml}`)
      + '</div></div>'
  const homeFooterHtml = ocrBlocked !== null
    ? `<footer class="cx-home-foot"><div class="cx-foot-note"><b>STUDY SHEET</b> · ${nativeTextBroken ? '原生文字层异常' : 'OCR 待补全'}</div><div class="cx-foot-end"><span class="cx-foot-hint">${nativeTextBroken ? '完成 OCR 后本页自动重建' : '补齐未识别页后本页自动重建'}</span></div></footer>`
    : groups.length === 0
      ? '<footer class="cx-home-foot"><div class="cx-foot-note"><b>STUDY SHEET</b> · ' + pad2(groups.length) + ' 个分节 · ' + pad2(questions.length) + ' 道习题</div><div class="cx-foot-end"><span class="cx-foot-hint">先在笔记页建立前缀并 OCR，再回来查看</span></div></footer>'
      : '<footer class="cx-home-foot"><div class="cx-foot-note"><b>STUDY SHEET</b> · ' + pad2(groups.length) + ' 个分节 · ' + pad2(questions.length) + ' 道习题</div><div class="cx-foot-end"><span class="cx-foot-hint">点击星系进入分节星图 · 点 <b>⊛</b> 直达 <i aria-hidden="true">→</i></span>' + pagerHtml + '</div></footer>'
  const homeHtml = '<section class="cx-home" data-textbook-view="home" aria-label="章节习题星系图">'
    + '<header class="cx-top"><div class="cx-crumb"><b>' + escapeHtml(bookTitle) + '</b><i aria-hidden="true">/</i><span>' + escapeHtml(chapterTitle) + '</span></div>'
    + '<div class="cx-edition"><span class="cx-edition-accent">INTERACTIVE</span><span class="cx-edition-sep">·</span><span>CHAPTER EXERCISES / <span data-cx-edition-page>01</span></span></div></header>'
    + (ocrBlocked !== null ? '' : `<div class="cx-counter" aria-hidden="true"><strong data-cx-page-count>${pad2(firstHomePage.length)}</strong><span>GALAXIES<em>THIS PAGE</em></span></div>`)
    + '<div class="cx-intro">'
    + `<div class="cx-kicker"><span class="cx-kicker-rule" aria-hidden="true"></span><span>CHAPTER EXERCISES</span><span class="cx-kicker-sep">/</span><span>${homeKickerTail}</span></div>`
    + homeShortcutsHtml
    + `<h1 class="cx-title" data-textbook-home-focus tabindex="-1">${escapeHtml(CHAPTER_EXERCISES_TITLE)}</h1>`
    + `<p class="cx-sub">${chapterTitleHtml}</p>` + homeStats + '</div>'
    + '<div class="cx-sky-glow" aria-hidden="true"></div>'
    + (groups.length === 0 || ocrBlocked !== null ? '' : chapterHomeSkySvg() + homePagesHtml)
    + (ocrBlocked !== null
      ? ocrNoticeHtml
      : groups.length === 0
      ? '<div class="cx-empty-state"><div class="tb-empty"><p class="tb-empty-title">本章暂无习题</p><p class="cx-empty-flow">一般流程：打开 PDF → 聊天 → 建立前缀与 OCR → 生成笔记 → 提取原文为卡片。</p><p>当前这份章节源里还没有可提取的卡片；完成上述流程后重新打开本页即可。</p><div class="cx-empty-actions"><button type="button" class="cx-open-note-prep" data-cx-open-note-prep>准备笔记：建立前缀与 OCR</button></div></div></div>'
      : `<div class="cx-field-foot"><span data-cx-field-label>ORBITAL FIELD / 01</span><span data-cx-field-count>${pad2(firstHomePage.length)} GALAXIES · ONE SYSTEM EACH</span></div>`)
    + homeFooterHtml
    + (homeEdge === '' ? '' : `<span class="cx-edge-label" aria-hidden="true">${escapeHtml(homeEdge)}</span>`)
    + '</section>'
  const title = trimOf(opts.title) || [bookTitle, chapterTitle, CHAPTER_EXERCISES_TITLE].filter(part => part !== '').join(' · ') || CHAPTER_EXERCISES_TITLE
  const mathCss = homeHtml.includes('class="katex') ? await katexStylesheet(homeHtml, inlineFonts) : ''
  const html = documentHtml(title, homeHtml, mathCss, {
    bridge: true,
    extraCss: CHAPTER_HOME_CSS,
    extraScript: CHAPTER_HOME_SCRIPT,
    articleClass: 'pdfdesk-bank pdfdesk-textbook',
    articleAttributes: `data-textbook-root data-view="home" data-book="${escapeAttr(book)}" data-code="${escapeAttr(code)}"`,
    bodyClass: 'pdfdesk-bank-body pdfdesk-textbook-body',
  })
  return html.replace('<html lang="zh">', `<html lang="zh" data-theme="${theme}">`)
}

/**
 * Render one section's mature old-bank homepage from the canonical index.
 * It is intentionally the same renderer as an old 习题X 解答 HTML page:
 * clicking a planet, 开始调查, the tabs, printing, asking AI and generating an
 * answer all keep their old behavior. Only the small return-to-atlas link and
 * canonical solve fields are additive.
 */
export async function renderChapterSectionHtml(index, sectionId, options = {}) {
  const opts = isRecord(options) ? options : {}
  const record = isRecord(index) ? index : {}
  const wanted = trimOf(sectionId)
  const { groups } = chapterHomeModel(record)
  const group = groups.find(item => item.sectionId === wanted)
  if (group === undefined) throw new Error(`unknown exercise section: ${wanted}`)
  const answers = isRecord(record.answers) ? record.answers : {}
  const metaMap = isRecord(record.meta) ? record.meta : {}
  const scaffoldMap = isRecord(record.scaffolds) ? record.scaffolds : {}
  const problems = group.questions.map(question => ({
    address: question.address, number: question.number, page: question.page,
    title: '', statement: paragraphizedExerciseMarkdown(question.statement),
  }))
  const solutions = new Map()
  for (const question of group.questions) {
    const raw = answers[question.address]
    if (!isRecord(raw)) continue
    const body = answerBodyOf(raw.body, raw.origin)
    if (body !== '') solutions.set(question.address, paragraphizedExerciseMarkdown(body))
  }
  const markdown = buildExerciseMarkdown({ problems }, solutions)
  const headingAnchors = problems.map((problem, headingIndex) => ({ headingIndex, address: problem.address }))
  const scaffolds = []
  for (let headingIndex = 0; headingIndex < problems.length; headingIndex += 1) {
    const raw = scaffoldMap[problems[headingIndex].address]
    if (!isRecord(raw)) continue
    for (const mode of ['same', 'steps', 'auto']) {
      const entry = raw[mode]
      if (isRecord(entry) && Array.isArray(entry.steps) && entry.steps.length > 0) {
        scaffolds.push({ headingIndex, mode, steps: entry.steps })
      }
    }
  }
  const catalogItems = []
  for (const problem of problems) {
    const raw = metaMap[problem.address]
    if (!isRecord(raw)) continue
    catalogItems.push({
      address: problem.address,
      shortTitle: trimOf(raw.shortTitle), stars: raw.stars, tags: raw.tags,
      summary: trimOf(raw.summary),
    })
  }
  const book = trimOf(opts.book) || trimOf(record.book)
  const code = trimOf(opts.code) || trimOf(record.code)
  const theme = opts.theme === 'dark' ? 'dark' : 'light'
  const printAll = opts.print === 'all'
  const homeQuery = [`book=${encodeURIComponent(book)}`, `code=${encodeURIComponent(code)}`]
  if (theme === 'dark') homeQuery.push('theme=dark')
  return renderExerciseBankHtml(markdown, {
    assetDir: typeof opts.assetDir === 'string' ? opts.assetDir : '',
    inlineFonts: opts.inlineFonts !== false,
    headingAnchors, scaffolds,
    catalog: {
      items: catalogItems,
      galaxy: { seed: `atlas|${book}|${code}|${group.sectionId}` },
    },
    pageStem: '',
    bookTitle: trimOf(opts.bookTitle),
    chapterTitle: trimOf(opts.chapterTitle),
    chapterCode: code,
    groupLabel: group.label,
    canonicalSolve: true,
    backHref: printAll ? '' : `?${homeQuery.join('&')}&reset=1`,
    backLabel: CHAPTER_EXERCISES_TITLE,
    canonicalSectionId: group.sectionId,
    print: printAll ? 'all' : '',
    theme,
  })
}
