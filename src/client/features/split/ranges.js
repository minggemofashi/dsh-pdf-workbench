/**
 * Page ranges as the split panel edits them: cut points to contiguous ranges,
 * the canonical text of those ranges, and the typed text read back.
 *
 * Pure, so the dialog's range box and the per-page mode can be tested without
 * a PDF: the same function decides what "1-10,11-20" means and what a cut
 * point does to it.
 * @module dsh-pdf-workbench/client/features/split/ranges
 */

    /**
     * Cut points to contiguous ranges covering 1..count.
     * @param {number} count - page count.
     * @param {Iterable<number>} cuts - pages to cut after.
     * @returns {Array<[number, number]>} the ranges.
     */
    function rangesFromCuts(count, cuts) {
      const total = Math.max(0, Math.round(Number(count) || 0))
      const numbers = [...cuts].map(value => Math.round(Number(value)))
      const sorted = [...new Set(numbers.filter(value => Number.isInteger(value) && value >= 1 && value < total))]
        .sort((left, right) => left - right)
      /** @type {Array<[number, number]>} */
      const ranges = []
      let start = 1
      for (const cut of sorted) {
        ranges.push([start, cut])
        start = cut + 1
      }
      if (start <= total) ranges.push([start, total])
      return ranges
    }

    /**
     * Chunk 1..count into ranges of `step` pages each (the last one may be short).
     * @param {number} count - page count.
     * @param {number} step - pages per file, at least 1.
     * @returns {Array<[number, number]>} the ranges.
     */
    function rangesByStep(count, step) {
      const total = Math.max(0, Math.round(Number(count) || 0))
      const size = Math.max(1, Math.min(5000, Math.round(Number(step) || 1)))
      /** @type {Array<[number, number]>} */
      const ranges = []
      for (let start = 1; start <= total; start += size) {
        ranges.push([start, Math.min(total, start + size - 1)])
      }
      return ranges
    }

    /**
     * Ranges to the canonical text: `1-10,11-20` (a one-page range is `7`).
     * @param {Array<[number, number]>} ranges - the ranges.
     * @returns {string} the text.
     */
    function rangesToSpec(ranges) {
      return (Array.isArray(ranges) ? ranges : [])
        .map(([from, to]) => (from === to ? String(from) : `${from}-${to}`))
        .join(',')
    }

    /**
     * Read the typed range box. Chinese commas, ideographic commas, semicolons
     * and spaces separate pieces, like the split tool accepts.
     * @param {unknown} text - typed text.
     * @param {number} count - page count (0 while the thumbnails are loading).
     * @returns {{ ok: true, ranges: Array<[number, number]>, cuts: number[] } | { ok: false, error: 'empty' | 'format' | 'bounds' | 'gap' }} the plan.
     */
    function parseRangeText(text, count) {
      const total = Math.max(0, Math.round(Number(count) || 0))
      const normalized = String(text === undefined || text === null ? '' : text)
        .replace(/[，、;；\s]+/gu, ',')
        .replace(/,+/gu, ',')
        .replace(/^,|,$/gu, '')
      if (normalized === '') return { ok: false, error: 'empty' }
      /** @type {Array<[number, number]>} */
      const ranges = []
      for (const piece of normalized.split(',')) {
        const match = /^(\d+)(?:\s*-\s*(\d+))?$/u.exec(piece)
        if (match === null) return { ok: false, error: 'format' }
        const from = Number(match[1])
        const to = match[2] === undefined ? from : Number(match[2])
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) return { ok: false, error: 'format' }
        ranges.push([from, to])
      }
      // Contiguous coverage of 1..count: a gap would silently drop pages, an
      // overlap would write the same page into two chapters.
      let expected = 1
      for (const [from, to] of ranges) {
        if (from !== expected) return { ok: false, error: 'gap' }
        expected = to + 1
      }
      if (total > 0 && expected - 1 !== total) return { ok: false, error: 'bounds' }
      return { ok: true, ranges, cuts: ranges.slice(0, -1).map(([, to]) => to) }
    }

export {
  parseRangeText,
  rangesByStep,
  rangesFromCuts,
  rangesToSpec,
}
