/**
 * One page list, however the model wrote it.
 *
 * The reader tools used to take an array of page numbers only. A model that
 * meant "pages 1 and 2" then wrote `{"pages": 1, 2}` — a JSON syntax error the
 * harness cannot repair — or spelled the same thing as `"1,2"`. Both tools now
 * read one spec, so a page list can be an array, a comma/space separated
 * string, `1-3` ranges, a single number, or that array serialized as a string
 * (`"[1, 2]"`) — a model does write the last one.
 *
 * @module dsh-pdf-workbench/page-spec
 */

/** The separators a model uses between page numbers. */
const PAGE_SEPARATORS = /[\s,，、;；]+/u

/** One inclusive range, in the dash spellings people actually type. */
const PAGE_RANGE = /^(\d+)[-–—~至](\d+)$/u

/**
 * Read one page list into ascending page numbers.
 *
 * The cap counts *distinct pages*, not input items: a range `1-3` contributes
 * three pages, and iteration stops as soon as the cap is reached so a
 * `1-9999` typo cannot spin.
 *
 * @param {unknown} value - the model's `pages` argument.
 * @param {number} max - how many pages one call may name.
 * @returns {number[]} valid pages, deduplicated, ascending, capped.
 */
export function readPages(value, max) {
  const seen = new Set()
  const add = raw => {
    // The cap must hold per page, not per token: a comma list used to slip past
    // it, so `"1,2,3,4,5,6,7,8"` rendered eight pages although the call said four.
    if (seen.size >= max) return
    const page = Math.round(Number(raw))
    if (Number.isFinite(page) && page > 0) seen.add(page)
  }
  const feed = item => {
    if (seen.size >= max) return
    if (typeof item !== 'string') {
      add(item)
      return
    }
    // A model sometimes serializes the array it means: `"pages": "[1, 2]"`.
    // `Number("[1")` and `Number("2]")` are both NaN, so the brackets used to
    // eat the first and last page of every such call and the tool rendered a
    // different set than asked, without saying so. Unwrap them first; the
    // separators below handle the rest.
    const text = item.trim().replace(/^\[/u, '').replace(/\]$/u, '')
    // "1 - 3" and "1-3" are the same request; drop the padding before splitting
    // so the dash stays inside its range token.
    for (const token of text.replace(/\s*([-–—~至])\s*/gu, '$1').split(PAGE_SEPARATORS)) {
      if (token === '') continue
      const range = PAGE_RANGE.exec(token)
      if (range === null) {
        add(token)
        continue
      }
      const first = Number(range[1])
      const last = Number(range[2])
      const low = Math.min(first, last)
      const high = Math.max(first, last)
      for (let page = low; page <= high && seen.size < max; page += 1) add(page)
      if (seen.size >= max) return
    }
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      feed(item)
      if (seen.size >= max) break
    }
  } else if (typeof value === 'number' || typeof value === 'string') {
    feed(value)
  }
  return [...seen].sort((left, right) => left - right)
}

/**
 * The schema of one `pages` parameter.
 *
 * `oneOf` is the harness-supported way to say "array or string or number" (a
 * `type` array is rejected by the tool schema subset). The array comes first
 * because that is still what most calls look like; the string form exists so a
 * model that writes `"12,13"` is read instead of failing.
 *
 * @param {{ max: number, what: string, unit: string }} input - the cap, what the pages are for, and the noun ("页").
 * @returns {object} the JSON Schema of the property.
 */
export function pagesSchema(input) {
  return {
    description: `要${input.what}的页码（从 1 开始），最多 ${String(input.max)} ${input.unit}；写成数组 [12, 13]、字符串 "12,13"、"12-14" 或单个整数 12 都可以；省略表示读者此刻所在的那${input.unit}。`,
    oneOf: [
      { type: 'array', items: { type: 'integer' }, description: `页码数组，如 [12, 13]` },
      { type: 'string', description: `页码或区间，如 "12,13"、"12-14"` },
      { type: 'integer', description: `单${input.unit}，如 12` },
    ],
  }
}
