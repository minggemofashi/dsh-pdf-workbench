/**
 * Recover the session that published products which predate the provenance
 * store.
 *
 * Every reader conversation is a stored session log, and a product announcement
 * leaves a trace in it: `article_pdf` names its title, and a shell/typesetting
 * call names the output path. The trace walks the chapter's sessions in time
 * order and maps a file name to the earliest call that mentions it, so old
 * products join the same "grouped by session" list as new ones.
 *
 * Conservative by design: only tool calls/results are searched (chat text is
 * never evidence), a missing log leaves the product unknown, and a recovered
 * row is written through `recordProduct` like a live one.
 *
 * @module dsh-pdf-workbench/trace-products
 */
import { modeOfTitle, safeArticleTitle } from './article-tool.js'
import { recordProduct } from './stores/products.js'

/** How many sessions one chapter is allowed to scan; the oldest are the producers. */
const MAX_SESSIONS = 40

/** Stems shorter than this are too generic to search for; CJK titles are short. */
const MIN_STEM = 2

/**
 * Every file kind the chapter list shows. A tool naming the stem with any of
 * these extensions is evidence; the old rule only knew `.pdf`/`.md`, so images
 * and Office documents copied by a shell call stayed "source unknown".
 */
const PRODUCT_EXTENSIONS = ['pdf', 'md', 'markdown', 'html', 'doc', 'docx', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif']

/**
 * One file mention with a real boundary on both sides: `c18_logic` must not
 * match `c18_logic_v2.png`, and `逻辑图` must not match `总结逻辑图.pdf`.
 * @param {string} stem - the product stem.
 * @returns {RegExp} the matcher.
 */
function fileMention(stem) {
  const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|[\\\\/\\s"'(（])${escaped}\\.(?:${PRODUCT_EXTENSIONS.join('|')})(?![\\w])`, 'i')
}

/**
 * One tool event as searchable text.
 * @param {object} event - a stored session event.
 * @returns {string} the arguments or result payload.
 */
function toolText(event) {
  if (event === null || typeof event !== 'object' || event.data === null || typeof event.data !== 'object') return ''
  const data = event.data
  if (typeof data.arguments === 'string') return data.arguments
  try {
    return JSON.stringify(data)
  } catch {
    return ''
  }
}

/**
 * How strongly one tool event names a product.
 * @param {object} event - the event.
 * @param {string} stem - the product stem.
 * @returns {number} 3 for an `article_pdf` title, 2 for a file name, 0 otherwise.
 */
function scoreOf(event, stem) {
  if (event === null || typeof event !== 'object') return 0
  const text = toolText(event)
  if (text === '') return 0
  if (event.type === 'tool/call' && event.data !== null && typeof event.data === 'object' && event.data.name === 'article_pdf') {
    try {
      const args = JSON.parse(event.data.arguments)
      if (args !== null && typeof args === 'object' && typeof args.title === 'string' && safeArticleTitle(args.title) === stem) return 3
    } catch {
      // A malformed call cannot be evidence.
    }
  }
  if (fileMention(stem).test(text)) return 2
  return 0
}

/**
 * Find the earliest tool event that names each unrecorded product.
 * @param {{ sessionIds: string[], stems: string[], readSession: (id: string) => Promise<object>, titleOf: (id: string) => Promise<string> }} input - candidates and readers.
 * @returns {Promise<Array<{ stem: string, sessionId: string, title: string, mode: string, at: number }>>} recovered rows.
 */
export async function traceProducts(input) {
  const sessionIds = Array.isArray(input.sessionIds) ? input.sessionIds.slice(0, MAX_SESSIONS) : []
  const stems = (Array.isArray(input.stems) ? input.stems : []).filter(stem => typeof stem === 'string' && stem.length >= MIN_STEM)
  if (sessionIds.length === 0 || stems.length === 0) return []
  /** The best (score, time) hit per stem. */
  const best = new Map()
  for (const sessionId of sessionIds) {
    let log = null
    try {
      log = await input.readSession(sessionId)
    } catch {
      continue
    }
    const events = log !== null && typeof log === 'object' && Array.isArray(log.events) ? log.events : []
    for (const event of events) {
      if (event === null || typeof event !== 'object') continue
      if (event.type !== 'tool/call' && event.type !== 'tool/result') continue
      const at = Number(event.time)
      const time = Number.isFinite(at) && at > 0 ? at : Number(event.seq) || 0
      for (const stem of stems) {
        const score = scoreOf(event, stem)
        if (score === 0) continue
        const current = best.get(stem)
        if (current === undefined || score > current.score || (score === current.score && time < current.time)) {
          best.set(stem, { sessionId, score, time })
        }
      }
    }
  }
  const rows = []
  const titles = new Map()
  for (const [stem, hit] of best) {
    if (!titles.has(hit.sessionId)) {
      let title = ''
      try {
        title = typeof input.titleOf === 'function' ? String(await input.titleOf(hit.sessionId) ?? '') : ''
      } catch {
        title = ''
      }
      titles.set(hit.sessionId, title)
    }
    const title = titles.get(hit.sessionId)
    rows.push({ stem, sessionId: hit.sessionId, title, mode: modeOfTitle(title), at: hit.time })
  }
  return rows
}

/**
 * Trace, then persist what was found.
 * @param {{ libraryDir: string, book: string, code: string, sessionIds: string[], files: Array<{ name: string }>, records: Record<string, object>, readSession: (id: string) => Promise<object>, titleOf: (id: string) => Promise<string> }} input - the chapter and its readers.
 * @returns {Promise<{ traced: number, checked: number }>} how many products gained a producer.
 */
export async function traceAndRecord(input) {
  const records = input.records !== null && typeof input.records === 'object' ? input.records : {}
  const files = Array.isArray(input.files) ? input.files : []
  const stems = []
  for (const file of files) {
    if (file === null || typeof file !== 'object' || typeof file.name !== 'string') continue
    const stem = file.name.replace(/\.[^.]+$/u, '')
    if (stem !== '' && records[stem] === undefined && !stems.includes(stem)) stems.push(stem)
  }
  const rows = await traceProducts({ ...input, stems })
  let traced = 0
  for (const row of rows) {
    const saved = await recordProduct(input.libraryDir, input.book, input.code, {
      stem: row.stem,
      sessionId: row.sessionId,
      title: row.title,
      mode: row.mode,
      at: row.at,
    }).catch(() => null)
    if (saved !== null) traced += 1
  }
  return { traced, checked: stems.length }
}
