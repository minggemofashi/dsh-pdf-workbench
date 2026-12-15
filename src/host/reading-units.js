/**
 * Reading units for chapters that are not shaped like a textbook.
 *
 * The textbook parser wants numbered sections (`1.1`, `§1.1`) and theorem
 * labels. A slide deck writes `18-1 静电场中的导体`; a handout writes `第一讲`;
 * its body is bullet prose rather than definitions and theorems. This module
 * derives a page-based outline from the same OCR text:
 *
 *   - one contiguous "reading unit" per discoverable heading, with a page
 *     window; the page list is a partition so no page is silently left out;
 *   - one small `point` address per group of slides (12 pages by default).
 *     A point is not a theorem: its note card is a free-form "要点" card that
 *     covers the whole page group. Point addresses give the existing note
 *     task a place to write for content that has no 定理/定义 label.
 *
 * The augmentation only happens when the ordinary parser found (almost) no
 * section structure: a normal textbook stays byte-identical. If there is no
 * heading signal at all but the chapter is long, fixed-width reading units
 * keep the note page usable ("第 1–12 页") instead of refusing the whole
 * chapter for having no addressable section.
 *
 * @module dsh-pdf-workbench/reading-units
 */

/** Pages one point address covers. 12 keeps a single guide-card readable. */
export const READING_POINT_PAGES = 12

/** `## 第 12 页` — the page marker `text.md` and `ocr.md` share. */
const PAGE_MARKER = /^##\s*第\s*(\d+)\s*页\s*$/u

/** A slide/chapter style section number: `18-1`, `18 —4`, `18 - 5`. */
const DASH_SECTION = /^(\d+)\s*[-－—–−]\s*(\d+)\s*[.．、:：]?\s*(.+?)\s*$/u

/** A Chinese handout lecture heading: `第一讲 极限`. Its number is display-only. */
const LECTURE_SECTION = /^第\s*[0-9０-９零〇一二三四五六七八九十百]+\s*(?:讲|课|次)\s*[.．:：、]?\s*(.+?)\s*$/u

/** An English lecture heading: `Lecture 3: Limits`. */
const LECTURE_EN = /^(?:Lecture|Lesson|Unit|Week|Session)\s+\d+\s*[.:：-]?\s*(.+?)\s*$/iu

/** Leading Markdown heading marks / list bullet that must not hide a title. */
const DECORATION = /^(?:#{1,6}\s*|[-*+]\s+)/u

/**
 * Split a `## 第 N 页` text into its pages, keeping their body lines.
 * @param {string} text - chapter text / OCR markdown.
 * @returns {{ page: number, lines: string[] }[]} pages in file order.
 */
function splitPages(text) {
  /** @type {{ page: number, lines: string[] }[]} */
  const pages = []
  /** @type {{ page: number, lines: string[] } | null} */
  let current = null
  for (const raw of text.split(/\r?\n/u)) {
    const match = PAGE_MARKER.exec(raw.trim())
    if (match !== null) {
      current = { page: Number(match[1]), lines: [] }
      pages.push(current)
      continue
    }
    if (current !== null) current.lines.push(raw.trim())
  }
  return pages
}

/**
 * One candidate section heading on a slide line, or null.
 *
 * Only the dash form (`18-1 …`) becomes a numbered section. Lecture headings
 * have no stable ASCII number; they keep their printed title as the label and
 * fall back to a page-based id. That is enough for the note page's grouping
 * and keeps every page addressable without inventing a fake `§` number.
 * @param {string} line - one trimmed page line.
 * @returns {{ number: string, title: string } | null} the candidate.
 */
function headingOf(line) {
  const text = line.replace(DECORATION, '').trim()
  if (text === '') return null
  const dashed = DASH_SECTION.exec(text)
  if (dashed !== null) {
    return { number: `${Number(dashed[1])}.${Number(dashed[2])}`, title: dashed[3].trim() }
  }
  const lecture = LECTURE_SECTION.exec(text)
  if (lecture !== null) return { number: '', title: text }
  const english = LECTURE_EN.exec(text)
  if (english !== null) return { number: '', title: text }
  return null
}

/**
 * Whether a page looks like a table of contents: many heading-shaped lines in
 * very little body text. Without this the contents page claims the first
 * occurrence of every section number and anchors the units there (c18's p3
 * listed 18-1 … 18-5 in 84 characters).
 * @param {{ lines: string[] }} page - one page.
 * @param {{ number: string, title: string }[]} hits - heading candidates on it.
 * @returns {boolean} true when the page is only a list of headings.
 */
function contentsLike(page, hits) {
  if (hits.length < 3) return false
  const body = page.lines.join('').replace(/\s+/gu, '')
  return body.length < 800 || /目录|contents?/iu.test(page.lines.join('\n'))
}

/**
 * Find slide / handout section headings and return them as disjoint reading
 * units, or [] when this text has no such structure.
 *
 * Pages are a partition: every page from the first heading to the last belongs
 * to exactly one unit. Pages before the first heading are left to the caller
 * (the ordinary parser usually owns the introduction).
 * @param {{ page: number, lines: string[] }[]} pages - parsed pages.
 * @returns {{ page: number, number: string, title: string }[]} candidates in page order.
 */
function slideUnitsOf(pages) {
  const seen = new Set()
  const units = []
  for (const page of pages) {
    const hits = []
    for (const line of page.lines) {
      const hit = headingOf(line)
      if (hit !== null) hits.push(hit)
    }
    if (hits.length === 0 || contentsLike(page, hits)) continue
    for (const hit of hits) {
      const key = hit.number === '' ? `t:${hit.title}` : `n:${hit.number}`
      if (seen.has(key)) continue
      seen.add(key)
      units.push({ page: page.page, number: hit.number, title: hit.title })
    }
  }
  return units
}

/**
 * Fixed-width reading units for a long chapter with no recognizable heading.
 * They are honest fallbacks: the title is the page range itself, not an
 * invented chapter name.
 * @param {{ page: number, lines: string[] }[]} pages - parsed pages.
 * @returns {{ page: number, number: string, title: string }[]} windows.
 */
function windowUnitsOf(pages) {
  const units = []
  const last = pages.length > 0 ? pages[pages.length - 1].page : 0
  for (let from = 1; from <= last; from += READING_POINT_PAGES) {
    const to = Math.min(last, from + READING_POINT_PAGES - 1)
    units.push({ page: from, number: '', title: `第 ${from}–${to} 页` })
  }
  return units
}

/**
 * Whether one page carries any prose (the scan placeholder does not count).
 * @param {{ lines: string[] }} page - one page.
 * @returns {boolean} true when there is text to note.
 */
function hasPageText(page) {
  const body = page.lines.join('\n')
    .replace(/（本页无文本[^）]*）/gu, '')
    .trim()
  return body !== ''
}

/**
 * Replace OCR pages the recogniser flagged (`finish_reason !== 'stop'`) with a
 * short marker before the text is handed to a note turn. A page that looped at
 * its token cap (c18 p17 was 19k characters of `**+**`) would otherwise eat the
 * whole section budget and teach the model nothing. The page stays named in the
 * text so neither the model nor the reader mistakes the gap for empty content.
 * @param {string} text - chapter text with `## 第 N 页` markers.
 * @param {unknown} pageNumbers - the sidecar's `quality.needsReview`.
 * @returns {string} the text with those pages masked, or the original string.
 */
export function maskIncompletePages(text, pageNumbers) {
  const wanted = new Set((Array.isArray(pageNumbers) ? pageNumbers : [])
    .map(page => Number(page))
    .filter(page => Number.isInteger(page) && page > 0))
  if (wanted.size === 0 || typeof text !== 'string') return text
  const kept = []
  let current = 0
  let masked = false
  for (const line of text.split(/\r?\n/u)) {
    const match = PAGE_MARKER.exec(line.trim())
    if (match !== null) {
      current = Number(match[1])
      masked = wanted.has(current)
      kept.push(line)
      if (masked) kept.push(`（第 ${current} 页 OCR 未完整识别，本页内容未提供）`)
      continue
    }
    if (!masked) kept.push(line)
  }
  return kept.join('\n')
}

/**
 * Add a reading-unit layer to a parsed source record when it is needed.
 *
 * The ordinary parser's sections/theorems are kept. When slide/handout
 * headings were found (or a long chapter had no section at all), disjoint
 * reading units are merged in and every unit gets `point` addresses for its
 * 12-page chunks. A `point` is stored as a theorem-family row with the new
 * kind `point`: same address lifecycle, but the card is a free-form 要点.
 *
 * Pure: returns a new object and never mutates the parsed input. A normal
 * textbook (enough numbered sections) is returned unchanged.
 * @param {object} parsed - `parseChapterSource` output.
 * @param {string} text - the chapter text the source was parsed from.
 * @returns {object} the source input for {@link buildSourceRecord}.
 */
export function applyReadingUnits(parsed, text) {
  const source = parsed !== null && typeof parsed === 'object' ? parsed : {}
  const pages = splitPages(typeof text === 'string' ? text : '')
  if (pages.length === 0) return source
  const current = Array.isArray(source.sections) ? source.sections : []
  const slide = slideUnitsOf(pages)
  const lastPage = pages[pages.length - 1].page

  let added = []
  if (slide.length >= 2) {
    const knownNumbers = new Set(current
      .map(section => typeof section.number === 'string' ? section.number : '')
      .filter(number => number !== ''))
    const knownTitles = new Set(current
      .map(section => typeof section.title === 'string' ? section.title : '')
      .filter(title => title !== ''))
    added = slide.filter(candidate => (candidate.number === '' || !knownNumbers.has(candidate.number))
      && !knownTitles.has(candidate.title))
  }
  if (added.length < 2 && current.length === 0 && pages.length >= 10) {
    added = windowUnitsOf(pages)
  }
  if (added.length === 0) return source

  const usedIds = new Set(current.map(section => String(section.id ?? '')))
  const sections = current.map(section => ({ ...section }))
  for (const candidate of added) {
    let id = candidate.number === '' ? `s-p${candidate.page}` : `s-${candidate.number}`
    let suffix = 1
    while (usedIds.has(id)) {
      suffix += 1
      id = `${candidate.number === '' ? `s-p${candidate.page}` : `s-${candidate.number}`}-${suffix}`
    }
    usedIds.add(id)
    sections.push({ id, number: candidate.number, title: candidate.title, page: candidate.page, order: 0 })
  }

  // The page range from 1 to the last page must remain covered. A leading gap
  // gets one explicit unit rather than quietly becoming nobody's text.
  const sorted = sections
    .filter(section => section !== null && typeof section === 'object' && typeof section.id === 'string')
    .map(section => ({ ...section }))
    .sort((left, right) => (Number(left.page) || 1) - (Number(right.page) || 1))
  if (sorted.length > 0 && (Number(sorted[0].page) || 1) > 1) {
    let id = 's-p1'
    let suffix = 1
    while (usedIds.has(id)) {
      suffix += 1
      id = `s-p1-${suffix}`
    }
    usedIds.add(id)
    sorted.unshift({
      id,
      number: '',
      title: `第 1–${(Number(sorted[0].page) || 1) - 1} 页`,
      page: 1,
      order: 0,
    })
  }
  sorted.forEach((section, index) => { section.order = index })

  const existingIds = new Set((Array.isArray(source.theorems) ? source.theorems : [])
    .map(theorem => String(theorem?.id ?? '')))
  const points = []
  const pageByNumber = new Map(pages.map(page => [page.page, page]))
  for (let index = 0; index < sorted.length; index += 1) {
    const section = sorted[index]
    const from = Number(section.page) || 1
    const nextPage = index + 1 < sorted.length ? Number(sorted[index + 1].page) || 0 : 0
    const to = nextPage > from ? nextPage - 1 : lastPage
    if (to < from) continue
    const stem = String(section.id ?? '').replace(/^s-/u, '') || `p${from}`
    let chunk = 0
    for (let start = from; start <= to; start += READING_POINT_PAGES) {
      const end = Math.min(to, start + READING_POINT_PAGES - 1)
      let hasText = false
      for (let page = start; page <= end; page += 1) {
        const candidate = pageByNumber.get(page)
        if (candidate !== undefined && hasPageText(candidate)) {
          hasText = true
          break
        }
      }
      if (!hasText) continue
      chunk += 1
      let id = `point-${stem}-${chunk}`
      let suffix = 1
      while (existingIds.has(id)) {
        suffix += 1
        id = `point-${stem}-${chunk}-${suffix}`
      }
      existingIds.add(id)
      points.push({
        id,
        kind: 'point',
        number: '',
        title: `第 ${start}–${end} 页`,
        page: start,
        pageEnd: end,
        statement: '',
        proofId: '',
      })
    }
  }
  return { ...source, sections: sorted, theorems: [...(Array.isArray(source.theorems) ? source.theorems : []), ...points] }
}
