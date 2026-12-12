/**
 * Split planning: the page ranges a request asks for, and the output folder
 * that request should use.
 *
 * Pure helpers, so the rules can be tested without a PDF or a display: what a
 * typed range string means, how a retry picks `<book>-2`, and which files in a
 * folder count as a previous split of the same book.
 * @module dsh-pdf-workbench/split-plan
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Parse the range syntax the panel and the split tool share: `1-10,11-20`.
 * Chinese commas, ideographic commas, semicolons and spaces are accepted as
 * separators because that is what a Chinese keyboard produces.
 * @param {unknown} spec - the typed ranges.
 * @returns {{ ok: true, ranges: Array<[number, number]>, spec: string } | { ok: false, error: string }} the plan.
 */
export function parseSplitRanges(spec) {
  const text = String(spec ?? '').replace(/[，、;；\s]+/gu, ',').trim()
  if (text === '') return { ok: false, error: 'empty-ranges' }
  /** @type {Array<[number, number]>} */
  const ranges = []
  for (const piece of text.split(',')) {
    if (piece === '') continue
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/u.exec(piece)
    if (match === null) return { ok: false, error: `bad-range:${piece}` }
    const start = Number(match[1])
    const end = match[2] === undefined ? start : Number(match[2])
    if (!Number.isInteger(start) || !Number.isInteger(end)) return { ok: false, error: `bad-range:${piece}` }
    if (start < 1 || end < start) return { ok: false, error: `bad-range:${piece}` }
    ranges.push([start, end])
  }
  if (ranges.length === 0) return { ok: false, error: 'empty-ranges' }
  // Ascending and non-overlapping: a range that starts inside the previous one
  // would write the same pages twice into two files with different codes.
  for (let index = 1; index < ranges.length; index += 1) {
    if (ranges[index][0] <= ranges[index - 1][1]) return { ok: false, error: 'overlapping-ranges' }
  }
  return { ok: true, ranges, spec: ranges.map(([from, to]) => (from === to ? String(from) : `${from}-${to}`)).join(',') }
}

/**
 * Turn cut points into contiguous ranges, the way the panel does.
 * @param {number} count - page count.
 * @param {Iterable<number>} cuts - pages to cut after.
 * @returns {Array<[number, number]>} contiguous ranges covering 1..count.
 */
export function rangesFromCuts(count, cuts) {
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
 * The files a previous split left in one folder. A chapter file is
 * `<prefix>_cNN_<title>_pNNN-NNN.pdf`; only those count, so a stray PDF in the
 * folder is never offered for overwrite.
 * @param {string[]} names - folder entries.
 * @returns {string[]} chapter file names, sorted.
 */
export function splitConflicts(names) {
  return (Array.isArray(names) ? names : [])
    .filter(name => typeof name === 'string' && /_c\d+_.*\.pdf$/iu.test(name))
    .sort((left, right) => left.localeCompare(right, 'en'))
}

/**
 * The output folder for this split. A first split uses `<fragmentDir>/<stem>`;
 * a retry that chose "another folder" uses `<stem>-2`, `<stem>-3`, … so the
 * catalog sees a second book instead of silently replacing the first one.
 * @param {string} fragmentDir - the library's `分片` folder.
 * @param {string} stem - the whole PDF's file name without `.pdf`.
 * @param {boolean} suffixed - whether to force a fresh `-N` folder.
 * @returns {string} the absolute output folder.
 */
export function splitOutputDir(fragmentDir, stem, suffixed) {
  const base = String(stem === undefined || stem === null || stem === '' ? 'book' : stem)
  if (suffixed !== true) return join(fragmentDir, base)
  let index = 2
  while (index < 1000 && existsSync(join(fragmentDir, `${base}-${index}`))) index += 1
  return join(fragmentDir, `${base}-${index}`)
}

/**
 * The file-name prefix the Python tool will use, mirrored from its
 * `safe_title`: a path separator, `_` or a control character would break the
 * `<id>_cNN_` rule the catalog parses, so they become spaces and are dropped.
 * Only whitespace and those illegal characters are removed — words such as 上 /
 * 下 / 白皮书 / 第一卷 stay, so two books remain distinguishable — and only a
 * stem longer than 80 characters is shortened (with an ellipsis).
 * @param {string} stem - the whole PDF's file name without `.pdf`.
 * @returns {string} the prefix the written files carry.
 */
export function splitFilePrefix(stem) {
  const cleaned = String(stem ?? '')
    .replace(/[\\/:*?"<>|\r\n\t_]+/gu, ' ')
    .replace(/\s+/gu, '')
  if (cleaned === '') return 'book'
  return cleaned.length > 80 ? `${cleaned.slice(0, 79)}…` : cleaned
}
