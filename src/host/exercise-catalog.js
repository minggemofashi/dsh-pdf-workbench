/**
 * Exercise-bank metadata sidecar (`<stem>.catalog.json`).
 *
 * The exercise page's Markdown stays the content source. This additive sidecar
 * only keeps what the Markdown cannot carry: a per-problem short title,
 * difficulty (1–5), 1–3 type tags, the script-rendered mystery sentence, and
 * the group's fixed galaxy seed/layout count. Items are keyed by their P4
 * address, so rebuilding Markdown for an added answer does not reshuffle the
 * metadata that was already generated; a generated field is never overwritten
 * when a later model reply mentions it again.
 *
 * A missing, damaged or unrelated catalog reads as "no metadata": every reader
 * falls back to honest placeholders and never invents a field. Hand-written
 * HTML remains the user's file; loading this module never touches disk.
 *
 * @module dsh-pdf-workbench/exercise-catalog
 */
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'

/** Format written into `<stem>.catalog.json`; another number is not ours. */
export const CATALOG_FORMAT = 1

/** The number of fixed mystery sentence templates (1-based in the data). */
export const MYSTERY_TEMPLATE_COUNT = 20

/** Bounds of one stored metadata item. */
export const CATALOG_TITLE_MAX = 48
export const CATALOG_TAG_MAX = 24
export const CATALOG_TAGS_MAX = 3
export const CATALOG_ADDRESSES_MAX = 500

/** The mobile first page and page size of a galaxy. */
export const GALAXY_PAGE_SIZE = 10

/** Suffix of the additive catalog sidecar. */
const CATALOG_SUFFIX = '.catalog.json'

/** A trusted seed is kept verbatim; generated seeds are 24 lowercase hex chars. */
const SEED_PATTERN = /^[A-Za-z0-9_-]{8,80}$/u

/**
 * The catalog sidecar name for one Markdown product name.
 * @param {string} markdownName - `<stem>.md` or `<stem>.markdown`.
 * @returns {string} `<stem>.catalog.json`, or '' when the name is not Markdown.
 */
export function catalogNameOf(markdownName) {
  if (typeof markdownName !== 'string') return ''
  const match = /\.(?:md|markdown)$/iu.exec(markdownName)
  if (match === null) return ''
  return `${markdownName.slice(0, -match[0].length)}${CATALOG_SUFFIX}`
}

/** A plain object record, never null or an array. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A trimmed string, or '' for anything else. */
function trimmed(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** Cut a string to a maximum of code points without splitting a surrogate pair. */
function clip(value, max) {
  const chars = Array.from(String(value ?? '').replace(/\s+/gu, ' ').trim())
  return chars.length > max ? chars.slice(0, max).join('').trim() : chars.join('')
}

/** A valid P4-shaped address. The renderer validates against the same shape. */
function addressOf(value) {
  const address = trimmed(value)
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/u.test(address) ? address : ''
}

/** FNV-1a over UTF-16 code units, enough to choose one of 20 templates stably. */
function hash32(text) {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * The 20 fixed mystery-summary templates. Only the tags decide the wording;
 * the model never writes this sentence. Templates may name `{a}` (first tag)
 * or `{t}` (all tags concatenated, with one trailing 「题」 removed so the
 * common `证明题` tag does not turn into `证明题题`).
 */
export const MYSTERY_TEMPLATES = Object.freeze([
  '一份危险的{t}题',
  '一份被折去署名的{a}题',
  '某个深夜留下的{a}残卷',
  '一封只写了条件的{a}委托',
  '来自旧手稿的{a}暗号',
  '一道在边角处发亮的{a}题',
  '一份无人认领的{a}卷宗',
  '一道被尘埃盖住结论的{a}题',
  '藏在页缝里的{a}密约',
  '一场只差一步的{a}推理',
  '有人托你核对的{a}证词',
  '一份会反咬一口的{a}草案',
  '档案尽头那页{a}记录',
  '一封用符号写成的{a}来信',
  '深空观测站截获的{a}信号',
  '一张尚未破译的{a}星图',
  '某个消失学派留下的{a}习题',
  '一份需要你签字的{a}冒险',
  '一枚写着“再算一次”的{a}徽章',
  '一段不许出错的{a}航程',
])

/** Remove a trailing 「题」 from a tag so a template can append its own. */
function topicWord(tag) {
  return trimmed(tag).replace(/题$/u, '').trim()
}

/**
 * Fill one of the 20 templates from tags. An unknown template returns ''.
 * @param {number} templateIndex - 1-based template number.
 * @param {unknown} tags - the stored tags.
 * @returns {string} the one-line mystery summary, or '' without usable tags.
 */
export function mysterySummaryOf(templateIndex, tags) {
  const list = Array.isArray(tags) ? tags.map(trimmed).filter(Boolean) : []
  if (list.length === 0 || !Number.isInteger(templateIndex)
    || templateIndex < 1 || templateIndex > MYSTERY_TEMPLATES.length) return ''
  const template = MYSTERY_TEMPLATES[templateIndex - 1]
  const all = topicWord(list.join(''))
  if (all === '') return ''
  return clip(template.replaceAll('{t}', all).replaceAll('{a}', topicWord(list[0])), 96)
}

/**
 * The deterministic template for one problem and its tags. The same address,
 * short title and tags always choose the same template; the full result is
 * then persisted so later changes to generation code cannot reshuffle it.
 * @param {{ address?: unknown, shortTitle?: unknown, tags?: unknown }} input - problem identity.
 * @returns {{ summary: string, summaryTemplate: number }} the summary and 1-based template number.
 */
export function makeMysterySummary(input) {
  const record = isRecord(input) ? input : {}
  const tags = normalizeTags(record.tags)
  if (tags.length === 0) return { summary: '', summaryTemplate: 0 }
  const index = (hash32([addressOf(record.address), trimmed(record.shortTitle), ...tags].join('|'))
    % MYSTERY_TEMPLATES.length) + 1
  return { summary: mysterySummaryOf(index, tags), summaryTemplate: index }
}

/**
 * Trim and de-duplicate 1–3 tags. More than three are cut, not refused; each
 * tag longer than the bound is cut by code point.
 * @param {unknown} value - the candidate tags.
 * @returns {string[]} clean tags in first-seen order.
 */
export function normalizeTags(value) {
  if (!Array.isArray(value)) return []
  const kept = []
  for (const item of value) {
    const tag = clip(typeof item === 'string' ? item : '', CATALOG_TAG_MAX)
    if (tag === '' || kept.includes(tag)) continue
    kept.push(tag)
    if (kept.length >= CATALOG_TAGS_MAX) break
  }
  return kept
}

/**
 * A difficulty value as 1–5, or 0 for missing/invalid.
 * @param {unknown} value - a candidate star count.
 * @returns {number} 1–5, or 0.
 */
function starsOf(value) {
  const number = Number(value)
  return Number.isInteger(number) && number >= 1 && number <= 5 ? number : 0
}

/**
 * One clean metadata item. Existing and fresh input both pass here; fields the
 * model omitted stay empty, which the page shows as a placeholder.
 * @param {unknown} input - candidate item.
 * @returns {{ address: string, shortTitle: string, stars: number, tags: string[], summary: string, summaryTemplate: number } | null} the clean item, or null without an address.
 */
export function normalizeCatalogItem(input) {
  if (!isRecord(input)) return null
  const record = /** @type {Record<string, unknown>} */ (input)
  const address = addressOf(record.address)
  if (address === '') return null
  const shortTitle = clip(trimmed(record.shortTitle), CATALOG_TITLE_MAX)
  const stars = starsOf(record.stars)
  const tags = normalizeTags(record.tags)
  const storedTemplate = Number(record.summaryTemplate)
  const template = Number.isInteger(storedTemplate)
    && storedTemplate >= 1 && storedTemplate <= MYSTERY_TEMPLATES.length
    ? storedTemplate : 0
  let summary = clip(trimmed(record.summary), 120)
  let summaryTemplate = template
  if (summary === '' && tags.length > 0) {
    const made = template > 0 ? {
      summary: mysterySummaryOf(template, tags),
      summaryTemplate: template,
    } : makeMysterySummary({ address, shortTitle, tags })
    summary = made.summary
    summaryTemplate = made.summaryTemplate
  }
  return { address, shortTitle, stars, tags, summary, summaryTemplate }
}

/**
 * Parse the catalog sidecar. A file that names another book/chapter or another
 * format is ignored as a whole; one bad item never discards its neighbours.
 * @param {string} text - file content.
 * @param {{ book: string, code: string }} expected - product identity.
 * @returns {{ format: number, book: string, code: string, items: ReturnType<typeof normalizeCatalogItem>[], galaxy: { seed: string, layoutCount: number } | null } | null} the catalog, or null when wholly unusable.
 */
export function parseCatalog(text, expected) {
  let parsed
  try {
    parsed = JSON.parse(String(text))
  } catch {
    return null
  }
  if (!isRecord(parsed) || parsed.format !== CATALOG_FORMAT) return null
  if (!isRecord(expected) || parsed.book !== expected.book || parsed.code !== expected.code) return null
  const items = []
  const seen = new Set()
  for (const raw of Array.isArray(parsed.items) ? parsed.items : []) {
    const item = normalizeCatalogItem(raw)
    if (item === null || seen.has(item.address)) continue
    seen.add(item.address)
    items.push(item)
    if (items.length >= CATALOG_ADDRESSES_MAX) break
  }
  let galaxy = null
  if (isRecord(parsed.galaxy)) {
    const seed = typeof parsed.galaxy.seed === 'string' && SEED_PATTERN.test(parsed.galaxy.seed)
      ? parsed.galaxy.seed : ''
    const count = Number(parsed.galaxy.layoutCount)
    if (seed !== '' && Number.isInteger(count) && count >= 1) galaxy = { seed, layoutCount: count }
  }
  return { format: CATALOG_FORMAT, book: expected.book, code: expected.code, items, galaxy }
}

/**
 * A fresh catalog object with one generated seed.
 * @param {string} book - catalog book id.
 * @param {string} code - chapter code.
 * @param {string} [seed] - explicit seed for deterministic callers/tests.
 * @returns {{ format: number, book: string, code: string, items: object[], galaxy: { seed: string, layoutCount: number } }} catalog.
 */
export function createCatalog(book, code, seed) {
  const value = typeof seed === 'string' && SEED_PATTERN.test(seed)
    ? seed
    : randomBytes(12).toString('hex')
  return { format: CATALOG_FORMAT, book, code, items: [], galaxy: { seed: value, layoutCount: 0 } }
}

/**
 * Ensure the catalog names a seed and the current ring count.
 *
 * The seed is kept forever. `layoutCount` changes only when the number of
 * exercise sections changes; the renderer derives the actual ring geometry
 * deterministically from `(seed, count)`, so the new layout is computed once
 * and then stays fixed again. A zero count is allowed only for an empty shell.
 * @param {object | null} catalog - existing catalog or null.
 * @param {number} count - questions currently on the page.
 * @param {{ book?: string, code?: string, seed?: string }} [fallback] - identity/seed when no catalog exists.
 * @returns {{ catalog: object, changed: boolean }} the normalized catalog and whether a field changed.
 */
export function ensureCatalogGalaxy(catalog, count, fallback = {}) {
  const n = Number.isFinite(Number(count)) ? Math.max(0, Math.trunc(Number(count))) : 0
  const base = isRecord(catalog) ? catalog : createCatalog(
    trimmed(fallback.book), trimmed(fallback.code), fallback.seed,
  )
  const existing = isRecord(base.galaxy) ? base.galaxy : null
  const seed = existing !== null && typeof existing.seed === 'string' && SEED_PATTERN.test(existing.seed)
    ? existing.seed
    : (typeof fallback.seed === 'string' && SEED_PATTERN.test(fallback.seed)
      ? fallback.seed : randomBytes(12).toString('hex'))
  const layoutCount = existing !== null && Number.isInteger(existing.layoutCount) && existing.layoutCount >= 0
    ? existing.layoutCount : -1
  const changed = existing === null || existing.seed !== seed || existing.layoutCount !== n
  return {
    catalog: {
      format: CATALOG_FORMAT,
      book: typeof base.book === 'string' ? base.book : trimmed(fallback.book),
      code: typeof base.code === 'string' ? base.code : trimmed(fallback.code),
      items: Array.isArray(base.items) ? base.items : [],
      galaxy: { seed, layoutCount: n },
    },
    changed,
  }
}

/**
 * Merge a model's structured metadata into a catalog without changing what is
 * already fixed. Only missing fields are filled; an item is added only when
 * its address is one of `knownAddresses` (when supplied). The mystery sentence
 * is always produced here from the final tags, never copied from the model.
 * @param {object | null} catalog - existing catalog or null.
 * @param {unknown} fresh - metadata entries from the model.
 * @param {{ book: string, code: string, knownAddresses?: string[], seed?: string, count?: number }} options - product identity and optional address whitelist.
 * @returns {{ catalog: object, changed: boolean }} merged catalog.
 */
export function mergeCatalog(catalog, fresh, options) {
  const expected = { book: trimmed(options?.book), code: trimmed(options?.code) }
  let current = catalog !== null && catalog !== undefined
    ? parseCatalog(JSON.stringify(catalog), expected)
    : null
  if (current === null) current = createCatalog(expected.book, expected.code, options?.seed)
  const known = Array.isArray(options?.knownAddresses) ? new Set(options.knownAddresses.map(addressOf).filter(Boolean)) : null
  const existing = new Map(current.items.map(item => [item.address, item]))
  let changed = false
  for (const raw of Array.isArray(fresh) ? fresh : []) {
    const incoming = normalizeCatalogItem(raw)
    if (incoming === null) continue
    if (known !== null && !known.has(incoming.address)) continue
    const before = existing.get(incoming.address)
    const base = before ?? {
      address: incoming.address, shortTitle: '', stars: 0, tags: [], summary: '', summaryTemplate: 0,
    }
    const tags = base.tags.length > 0 ? base.tags : incoming.tags
    const shortTitle = base.shortTitle !== '' ? base.shortTitle : incoming.shortTitle
    const stars = base.stars > 0 ? base.stars : incoming.stars
    let summary = base.summary
    let summaryTemplate = base.summaryTemplate
    if (summary === '' && tags.length > 0) {
      // Preserve a valid template already stored for this problem; otherwise
      // choose one deterministically from its stable identity and final tags.
      const valid = Number.isInteger(base.summaryTemplate)
        && base.summaryTemplate >= 1 && base.summaryTemplate <= MYSTERY_TEMPLATES.length
      const made = valid
        ? { summary: mysterySummaryOf(base.summaryTemplate, tags), summaryTemplate: base.summaryTemplate }
        : makeMysterySummary({ address: base.address, shortTitle, tags })
      summary = made.summary
      summaryTemplate = made.summaryTemplate
    }
    const next = { address: base.address, shortTitle, stars, tags, summary, summaryTemplate }
    if (before === undefined || JSON.stringify(before) !== JSON.stringify(next)) {
      existing.set(base.address, next)
      changed = true
    }
  }
  const items = []
  if (known !== null) {
    for (const address of known) {
      const item = existing.get(address)
      if (item !== undefined) items.push(item)
    }
    for (const [address, item] of existing) {
      if (!known.has(address)) items.push(item)
    }
  } else {
    items.push(...existing.values())
  }
  let nextCatalog = { ...current, items }
  if (options?.count !== undefined) {
    const galaxy = ensureCatalogGalaxy(nextCatalog, options.count, {
      book: expected.book, code: expected.code, seed: options.seed,
    })
    nextCatalog = galaxy.catalog
    if (galaxy.changed) changed = true
  }
  if (!changed && JSON.stringify(current) === JSON.stringify(nextCatalog)) {
    return { catalog: nextCatalog, changed: false }
  }
  return { catalog: nextCatalog, changed: true }
}

/**
 * Read the catalog sidecar. Missing/damaged/wrong-book files read as null.
 * @param {string} path - `<stem>.catalog.json` path.
 * @param {{ book: string, code: string }} expected - product identity.
 * @returns {Promise<object | null>} catalog or null.
 */
export async function readCatalog(path, expected) {
  if (typeof path !== 'string' || path === '') return null
  let text
  try {
    text = await readFile(path, 'utf8')
  } catch {
    return null
  }
  return parseCatalog(text, expected)
}

/**
 * Split a question sequence into galaxy pages of at most 10. Page indexes are
 * zero-based; `indexes` are the original 0-based positions of the questions.
 * @param {number} count - total question count.
 * @returns {Array<{ pageIndex: number, start: number, end: number, indexes: number[] }>} pages.
 */
export function galaxyPagesOf(count) {
  const total = Number.isFinite(Number(count)) ? Math.max(0, Math.trunc(Number(count))) : 0
  const pages = []
  for (let start = 0; start < total; start += GALAXY_PAGE_SIZE) {
    const end = Math.min(total, start + GALAXY_PAGE_SIZE)
    pages.push({
      pageIndex: pages.length,
      start,
      end,
      indexes: Array.from({ length: end - start }, (_, offset) => start + offset),
    })
  }
  return pages
}

export {
  hash32,
  starsOf,
  addressOf,
}
