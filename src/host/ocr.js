/**
 * Chapter OCR: DeepSeek's OCR API as an optional, chapter-level sidecar.
 *
 * A scanned chapter has no usable text layer, so `pdf_text`/`pdf_find` could
 * only point the model at page images. The host can now recognise one chapter
 * through `POST https://api.deepseek.com/v1/tools/ocr` (multipart: `file` +
 * `purpose`), which returns one text per page — formulas come back as LaTeX,
 * so a search for a symbol can still find its page.
 *
 * Everything here is derived data: the result lives next to `text.md` as
 * `ocr.json` + `ocr.md`, keyed by the PDF's size and mtime. Deleting it costs
 * one recognition, never user content; a re-imported PDF invalidates it.
 *
 * The API is charged per successfully recognised page (¥1.5 / 1000 pages) and
 * caps one request at 180 seconds, so a chapter is one request and a very thick
 * chapter is refused with a readable error instead of a half-written cache.
 *
 * @module dsh-pdf-workbench/ocr
 */
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'

import { renewChapterSessionsAfterAppend } from './chapter-sessions.js'
import { chapterCacheDir } from './chapter-text.js'

/** The one OCR endpoint; the client never spells it again. */
export const OCR_API_URL = 'https://api.deepseek.com/v1/tools/ocr'

/** Provider id recorded in the sidecar; a different engine invalidates it. */
export const OCR_ENGINE = 'deepseek-ocr'

/** Plain text per page: what search and quoting need, and the fast mode. */
export const OCR_PURPOSE_TEXT = 'text_recognition'

/** Layout-aware mode: same price, ~4× slower, keeps `<|ref|>`/`<|box|>` spans. */
export const OCR_PURPOSE_RICH = 'rich_layout_recognition'

/** Billing unit (CNY): ¥1.5 per 1000 recognised pages. */
export const OCR_CNY_PER_PAGE = 1.5 / 1000

/**
 * One request is capped at 180 seconds end-to-end. At the measured ~0.56 s per
 * page that is ~300 pages; 260 leaves headroom for a slower day while still
 * refusing a book-sized file before it is uploaded.
 */
export const OCR_MAX_PAGES = 260

/**
 * A whole (unsplit) book is capped lower on purpose: recognition is per chapter
 * of study, and a whole book is the one case where paying for every page at
 * once has no reading behind it. Over this, the answer is "split it first"
 * rather than a batch that runs for minutes without a progress the user asked
 * for.
 */
export const OCR_MAX_WHOLE_PAGES = 100

/** Client-side ceiling; the API's own 180 s budget is the real limit. */
export const OCR_TIMEOUT_MS = 200_000

/**
 * Pages per request. The API answers one call with every page at the end, so a
 * whole chapter in one request shows 0/N until it finishes; ten pages a call
 * gives the dialog real steps, keeps each request far under the 180 s cap and
 * lets a cancel take effect between batches.
 */
export const OCR_BATCH_PAGES = 10

/**
 * The resolution a truncated page is rasterised at for its image retry
 * (2026-12-14). 150 dpi drew c18 p38 (457 pt wide) as 952×1440 px: small
 * enough for one quick image request, sharp enough for the footnotes.
 */
export const OCR_RETRY_DPI = 150

/**
 * One rich-layout block header: `<｜ref｜>kind<｜/ref｜><｜box｜>[[x1,y1,x2,y2]]<｜/box｜>`.
 * Real rich-layout output puts the block *kind* inside `ref` and the block's
 * Markdown after the header; older synthetic samples put a readable label in
 * `ref` instead. `parseOcrPage` understands both shapes.
 */
const OCR_BLOCK_SPAN = /<[｜|]ref[｜|]>([\s\S]*?)<[｜|]\/ref[｜|]>(?:<[｜|]box[｜|]>\[\[([-\d.,\s]+)\]\]<[｜|]\/box[｜|]>)?/gu
/** Real layout kind names are lower-case identifiers; labels like `Lemma 2` are not. */
const OCR_LAYOUT_KIND = /^[a-z][a-z0-9_]*$/u
/** Inline HTML wrappers rich layout uses around captions. */
const OCR_INLINE_TAG = /<\/?[a-z][^>]*>/giu

/**
 * One error the route or the service can show without a stack trace.
 */
export class OcrError extends Error {
  /**
   * @param {string} code - stable machine code (`no-credential`, `too-many-pages`, …).
   * @param {string} message - the text a person reads.
   */
  constructor(code, message) {
    super(message)
    this.name = 'OcrError'
    this.code = code
  }
}

/**
 * The two files one chapter's OCR result lives in.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {{ dir: string, json: string, markdown: string }} absolute paths.
 */
export function ocrPaths(libraryDir, book, code) {
  const dir = chapterCacheDir(libraryDir, book, code)
  return { dir, json: join(dir, 'ocr.json'), markdown: join(dir, 'ocr.md') }
}

/** Version of the reader's explicit OCR allowance file written beside the sidecar. */
export const OCR_ALLOW_FORMAT = 1

/**
 * Where the reader's explicit 「仍然用当前 OCR 生成笔记」 decision lives.
 *
 * It is derived beside the sidecar (`ocr-allow.json`): clearing the chapter
 * cache forgets the decision along with the OCR result it was about. The
 * file's presence is the permission — the quality gate reads it only after
 * its own verdict has already failed.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {string} the absolute `ocr-allow.json` path.
 */
export function ocrAllowPath(libraryDir, book, code) {
  return join(chapterCacheDir(libraryDir, book, code), 'ocr-allow.json')
}

/**
 * Read one chapter's allowance marker.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<{ version: number, at: number, pdf: object | null } | null>} the marker, or null.
 */
export async function readOcrAllow(libraryDir, book, code) {
  const raw = await readFile(ocrAllowPath(libraryDir, book, code), 'utf8').catch(() => null)
  if (raw === null) return null
  try {
    const parsed = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    if (parsed.version !== OCR_ALLOW_FORMAT) return null
    return parsed
  } catch {
    return null
  }
}

/**
 * Record that the reader chose to use this chapter's OCR although the quality
 * gate does not pass it. The PDF identity is carried along so a replaced
 * chapter file asks for a fresh decision.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {object} sidecar - the OCR sidecar the reader is accepting.
 * @returns {Promise<{ version: number, at: number, pdf: object | null }>} the marker written.
 */
export async function writeOcrAllow(libraryDir, book, code, sidecar) {
  const pdf = sidecar !== null && typeof sidecar === 'object' && sidecar.pdf !== null && typeof sidecar.pdf === 'object'
    ? { size: Number(sidecar.pdf.size), mtimeMs: Number(sidecar.pdf.mtimeMs) }
    : null
  const value = { version: OCR_ALLOW_FORMAT, at: Date.now(), pdf }
  await mkdir(chapterCacheDir(libraryDir, book, code), { recursive: true })
  const path = ocrAllowPath(libraryDir, book, code)
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporary, path)
  return value
}

/**
 * Whether an allowance marker still describes this sidecar's PDF.
 * @param {{ pdf?: unknown } | null} allow - the marker read back.
 * @param {object} sidecar - the OCR sidecar being judged.
 * @returns {boolean} true when the allowance applies.
 */
export function ocrAllowFor(allow, sidecar) {
  if (allow === null || allow === undefined || typeof allow !== 'object') return false
  const allowed = /** @type {{ size?: unknown, mtimeMs?: unknown } | null | undefined} */ (allow.pdf)
  if (allowed === null || allowed === undefined) return true
  const current = sidecar !== null && typeof sidecar === 'object'
    ? /** @type {{ size?: unknown, mtimeMs?: unknown } | null | undefined} */ (sidecar.pdf)
    : null
  if (current === null || typeof current !== 'object') return false
  return Number(allowed.size) === Number(current.size)
    && Number(allowed.mtimeMs) === Number(current.mtimeMs)
}

/**
 * Split one page's model output into readable text plus positioned blocks.
 *
 * `text_recognition` usually returns plain markdown, but a page that produced
 * spans still carries the tokens; stripping them keeps the searchable text
 * clean while `blocks` keeps the geometry for a later page model.
 * @param {string} raw - one page's `text`.
 * @returns {{ text: string, blocks: { kind: string, bbox: number[] | null, text: string }[] }} parsed page.
 */
export function parseOcrPage(raw) {
  const source = typeof raw === 'string' ? raw : ''
  const blocks = []
  const parts = []
  let cursor = 0
  const matches = [...source.matchAll(OCR_BLOCK_SPAN)]
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index]
    const before = source.slice(cursor, match.index).trim()
    if (before !== '') parts.push(before)
    const label = match[1].trim()
    const box = match[2] === undefined
      ? null
      : match[2].split(',').map(value => Number(value.trim())).filter(value => Number.isFinite(value))
    const next = index + 1 < matches.length ? matches[index + 1].index : source.length
    const after = source.slice(match.index + match[0].length, next)
    if (OCR_LAYOUT_KIND.test(label)) {
      const body = label === 'image' ? '' : after.replace(OCR_INLINE_TAG, '').trim()
      blocks.push({ kind: label, bbox: box, text: body })
      if (body !== '') parts.push(body)
    } else {
      // Backward compatibility with the old label-in-ref test/fixture shape.
      if (label !== '') {
        blocks.push({ kind: 'text', bbox: box, text: label })
        parts.push(label)
      }
      if (after.trim() !== '') parts.push(after.trim())
    }
    cursor = next
  }
  const tail = source.slice(cursor).trim()
  if (tail !== '') parts.push(tail)
  return {
    text: parts.join('\n').replace(OCR_BLOCK_SPAN, '').replace(/\n{3,}/gu, '\n\n').trim(),
    blocks,
  }
}

/**
 * One page of an OCR answer as the sidecar stores it.
 *
 * `n` is the chapter page number, which the caller knows and the answer does
 * not: a request that covered pages 11–20 answers with indices 0–9, so a
 * partial run must renumber by the slice it asked for (2026-12-13).
 * @param {unknown} entry - one `body.pages[i]`.
 * @param {number} n - the chapter page it belongs to.
 * @returns {{ n: number, text: string, blocks: object[], finish: string, chars: number }} the page.
 */
export function ocrPageEntry(entry, n) {
  const record = /** @type {{ text?: unknown, finish_reason?: unknown }} */ (
    entry !== null && typeof entry === 'object' ? entry : {}
  )
  const parsed = parseOcrPage(typeof record.text === 'string' ? record.text : '')
  const finish = typeof record.finish_reason === 'string' ? record.finish_reason : 'stop'
  return { n, text: parsed.text, blocks: parsed.blocks, finish, chars: parsed.text.length }
}

/**
 * The page entries one answer carries, renumbered into the chapter.
 * @param {object} body - one OCR response.
 * @param {number} from - the chapter page its first page is.
 * @returns {ReturnType<typeof ocrPageEntry>[]} the pages.
 */
function pagesOfBody(body, from) {
  const raw = Array.isArray(body !== null && typeof body === 'object' ? body.pages : null) ? body.pages : []
  return raw.map((entry, index) => {
    const given = entry !== null && typeof entry === 'object' && Number.isInteger(entry.index)
      ? from + Number(entry.index)
      : from + index
    return ocrPageEntry(entry, given)
  })
}

/**
 * Turn the API body into the sidecar this plugin reads back.
 * @param {object} body - the parsed OCR response.
 * @param {{ size: number, mtimeMs: number, pages: number }} pdf - source identity.
 * @param {{ mode: string, expectedPages: number, elapsedMs: number, requests?: number }} meta - request facts.
 * @returns {object} sidecar v1.
 */
export function toOcrSidecar(body, pdf, meta) {
  const pages = pagesOfBody(body, 1).sort((left, right) => left.n - right.n)
  const count = Number.isInteger(body.page_count) && body.page_count > 0 ? body.page_count : pages.length
  const filled = pages.filter(page => page.chars > 0).length
  const requests = meta.requests ?? 0
  return {
    version: 1,
    engine: { id: OCR_ENGINE, mode: meta.mode, api: 'v1/tools/ocr' },
    pdf: { size: pdf.size, mtimeMs: pdf.mtimeMs, pages: pdf.pages },
    job: {
      id: typeof body.id === 'string' ? body.id : '',
      elapsedMs: meta.elapsedMs,
      requests: Number.isInteger(requests) && requests > 0 ? requests : 1,
      pagesPerRequest: count,
      expectedPages: meta.expectedPages,
    },
    quality: {
      text: 'ocr',
      coverage: count === 0 ? 0 : filled / count,
      needsReview: pages.filter(page => page.finish !== 'stop').map(page => page.n),
    },
    pages,
    usage: body.usage !== null && typeof body.usage === 'object' ? body.usage : null,
    cost: { pages: count, cny: Number((count * OCR_CNY_PER_PAGE).toFixed(6)) },
    generatedAt: Date.now(),
  }
}

/**
 * The `text.md`-shaped view: `## 第 N 页` is what `parsePageText` splits on.
 * @param {object} sidecar - the sidecar.
 * @returns {string} markdown.
 */
export function formatOcrMarkdown(sidecar) {
  const pages = Array.isArray(sidecar.pages) ? sidecar.pages : []
  return pages
    .map(page => `## 第 ${page.n} 页\n\n${page.text === '' ? '（本页无文本）' : page.text}`)
    .join('\n\n')
}

/**
 * Fold a partial recognition into the chapter's existing sidecar (2026-12-13).
 *
 * The point of a partial run is that the rest of the recognition is *already
 * paid for*: only the pages that came back truncated are re-recognised and
 * swapped in, in place. Everything the reader already cited stays byte-identical
 * — the page objects and their order come from the old sidecar, except for the
 * replaced numbers. Coverage is measured against the chapter's page count (the
 * partial answer only saw a few pages), `needsReview` is recomputed from the
 * merged finish reasons, and `cost` names only the pages actually recognised by
 * this run.
 * @param {object} existing - the sidecar being patched.
 * @param {object[]} fresh - the pages this run recognised.
 * @param {{ size: number, mtimeMs: number, pages: number }} pdf - source identity.
 * @param {{ elapsedMs: number, requests: number, pages: number }} meta - this run's facts.
 * @returns {object} sidecar v1.
 */
export function mergeOcrPages(existing, fresh, pdf, meta) {
  const previous = cleanLinkedSidecar(existing)
  const byNumber = new Map()
  for (const page of Array.isArray(previous.pages) ? previous.pages : []) {
    if (page === null || typeof page !== 'object') continue
    const n = Number(page.n)
    if (Number.isFinite(n) && n > 0) byNumber.set(n, page)
  }
  for (const page of Array.isArray(fresh) ? fresh : []) {
    if (page !== null && typeof page === 'object') byNumber.set(page.n, page)
  }
  const pages = [...byNumber.keys()].sort((left, right) => left - right).map(n => byNumber.get(n))
  const expected = Number(pdf !== null && typeof pdf === 'object' ? pdf.pages : 0) > 0
    ? Number(pdf.pages)
    : pages.length
  const filled = pages.filter(page => Number(page.chars) > 0).length
  const previousJob = previous.job !== null && typeof previous.job === 'object' ? previous.job : {}
  const flagged = pages.filter(page => page.finish !== 'stop').map(page => page.n)
  const needsReview = [...new Set([...flagged, ...missingOcrPages({ pages }, expected)])]
    .sort((left, right) => left - right)
  return {
    ...previous,
    job: {
      ...previousJob,
      elapsedMs: meta.elapsedMs,
      requests: Number.isInteger(meta.requests) && meta.requests > 0 ? meta.requests : 1,
      pagesPerRequest: meta.requests,
      expectedPages: expected,
    },
    quality: {
      text: 'ocr',
      coverage: expected === 0 ? 0 : filled / expected,
      needsReview,
    },
    pages,
    cost: { pages: meta.pages, cny: Number((meta.pages * OCR_CNY_PER_PAGE).toFixed(6)) },
    generatedAt: Date.now(),
  }
}

/**
 * The page numbers in 1..pages that one sidecar does not answer for yet.
 *
 * A partial result is allowed on disk while its remaining pages are being
 * recognised, but it is not a complete chapter sidecar: callers use this list
 * to resume only the missing pages and to keep a complete cache hit distinct
 * from work that still has to be done.
 * @param {{ pages?: unknown } | null | undefined} sidecar - the OCR sidecar.
 * @param {number} pages - the target PDF's page count.
 * @returns {number[]} ascending missing page numbers.
 */
export function missingOcrPages(sidecar, pages) {
  const total = Number.isFinite(Number(pages)) ? Math.max(0, Math.trunc(Number(pages))) : 0
  const present = new Set()
  for (const page of Array.isArray(sidecar?.pages) ? sidecar.pages : []) {
    const n = Number(page?.n)
    if (Number.isInteger(n) && n >= 1 && n <= total) present.add(n)
  }
  const missing = []
  for (let n = 1; n <= total; n += 1) {
    if (!present.has(n)) missing.push(n)
  }
  return missing
}

/**
 * Write both files atomically; a crash never leaves half a cache to be read.
 * @param {{ dir: string, json: string, markdown: string }} paths - target files.
 * @param {object} sidecar - the sidecar.
 * @param {string} markdown - the text view.
 * @returns {Promise<void>}
 */
export async function writeOcr(paths, sidecar, markdown) {
  await mkdir(paths.dir, { recursive: true })
  const jsonTemp = `${paths.json}.${process.pid}.tmp`
  const markdownTemp = `${paths.markdown}.${process.pid}.tmp`
  await writeFile(jsonTemp, `${JSON.stringify(sidecar, null, 2)}\n`, 'utf8')
  await writeFile(markdownTemp, `${markdown}\n`, 'utf8')
  await rename(jsonTemp, paths.json)
  await rename(markdownTemp, paths.markdown)
}

/**
 * The chapter's OCR result, when it belongs to this exact PDF.
 *
 * A file re-imported, a chapter re-split or a newer engine all make the
 * sidecar stale rather than wrong, so the answer is `null` and the caller
 * falls back to the native text layer.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {{ size: number, mtimeMs: number } | null} [pdf] - the PDF identity to match.
 * @returns {Promise<{ sidecar: object, markdown: string } | null>} the result, or null.
 */
export async function loadOcr(libraryDir, book, code, pdf) {
  const paths = ocrPaths(libraryDir, book, code)
  let sidecar
  try {
    sidecar = JSON.parse(await readFile(paths.json, 'utf8'))
  } catch {
    return null
  }
  if (sidecar === null || typeof sidecar !== 'object') return null
  if (sidecar.version !== 1) return null
  if (sidecar.engine === null || typeof sidecar.engine !== 'object' || sidecar.engine.id !== OCR_ENGINE) return null
  if (!Array.isArray(sidecar.pages) || sidecar.pages.length === 0) return null
  if (pdf !== undefined && pdf !== null) {
    if (sidecar.pdf === null || typeof sidecar.pdf !== 'object') return null
    if (sidecar.pdf.size !== pdf.size || sidecar.pdf.mtimeMs !== pdf.mtimeMs) return null
  }
  const markdown = await readFile(paths.markdown, 'utf8').catch(() => formatOcrMarkdown(sidecar))
  return { sidecar, markdown }
}

/**
 * Derived in-memory cache for the visual check of empty OCR pages. The value
 * is the sorted page list whose PDF page has ink, keyed by the source path,
 * sidecar generation and the empty page identities; a re-recognition changes
 * both `generatedAt` and the page fingerprints, so it is measured again.
 * @type {Map<string, number[]>}
 */
const ocrInkAuditCache = new Map()

/**
 * Flag pages whose OCR text is empty even though the PDF page still has
 * visible content. A silent empty response can otherwise pass the coverage
 * gate (91% coverage with three lost pages is still ≥ 80%) and the missing
 * section never reaches the chapter source, notes or exercise index. This
 * only adds page numbers to `quality.needsReview`; it never changes text,
 * coverage, billing or the stored package. Genuinely blank pages stay below
 * the ink threshold so they are not re-recognised forever.
 * @param {{ pageInk?: Function } | null | undefined} vault - OCR vault bridge.
 * @param {string} source - chapter PDF path.
 * @param {object} sidecar - OCR sidecar.
 * @returns {Promise<object>} the original sidecar, or a copy with empty inked pages flagged.
 */
export async function auditOcrEmptyPages(vault, source, sidecar) {
  const bridge = vault !== null && vault !== undefined ? vault : null
  if (bridge === null || typeof bridge.pageInk !== 'function') return sidecar
  if (typeof source !== 'string' || source === '' || sidecar === null || typeof sidecar !== 'object') return sidecar
  const pages = Array.isArray(sidecar.pages) ? sidecar.pages : []
  const quality = sidecar.quality !== null && typeof sidecar.quality === 'object' ? sidecar.quality : {}
  const review = new Set((Array.isArray(quality.needsReview) ? quality.needsReview : [])
    .map(Number).filter(number => Number.isFinite(number)))
  const candidates = []
  for (const page of pages) {
    if (page === null || typeof page !== 'object') continue
    const n = Number(page.n)
    if (!Number.isInteger(n) || n < 1) continue
    if (typeof page.text === 'string' && page.text.trim() !== '') continue
    if (Number(page.chars) > 0) continue
    if (review.has(n)) continue
    candidates.push(n)
  }
  if (candidates.length === 0) return sidecar
  const marks = pages
    .filter(page => page !== null && typeof page === 'object' && candidates.includes(Number(page.n)))
    .map(page => `${Number(page.n)}:${String(page.fingerprint ?? '')}`)
    .join(',')
  const key = `${source}\u0000${String(sidecar.generatedAt ?? '')}\u0000${marks}`
  let inked = ocrInkAuditCache.get(key)
  if (inked === undefined) {
    let found
    try {
      found = await bridge.pageInk(source, candidates)
    } catch {
      // A measurement failure must not break OCR reads or licensing gates.
      return sidecar
    }
    inked = [...new Set((Array.isArray(found) ? found : [])
      .map(Number).filter(number => candidates.includes(number)))].sort((left, right) => left - right)
    if (ocrInkAuditCache.size >= 256) ocrInkAuditCache.clear()
    ocrInkAuditCache.set(key, inked)
  }
  if (inked.length === 0) return sidecar
  return {
    ...sidecar,
    quality: {
      ...quality,
      needsReview: [...new Set([...review, ...inked])].sort((left, right) => left - right),
    },
  }
}

/**
 * Copy one verified embedded package into the disposable sidecar cache.
 * The package's anchor already proved it belongs to this exact source PDF.
 * @param {{ readVerified: Function }} vault - OCR package bridge.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {string} source - chapter PDF path.
 * @param {{ size: number, mtimeMs: number, pages: number }} pdf - current identity.
 * @returns {Promise<{ sidecar: object, markdown: string } | null>} the hydrated result.
 */
export async function hydrateOcrFromVault(vault, libraryDir, book, code, source, pdf) {
  const found = await vault.readVerified(source, pdf)
  if (found === null) return null
  const sidecar = {
    ...found.sidecar,
    embedded: { format: 1, anchor: { bytes: found.anchor.bytes, sha256: found.anchor.sha256 } },
  }
  const paths = ocrPaths(libraryDir, book, code)
  const markdown = formatOcrMarkdown(sidecar)
  await writeOcr(paths, sidecar, markdown)
  return { sidecar, markdown }
}

/**
 * Append the OCR result to the PDF and refresh the cache identity to the new
 * file stats. The returned sidecar is what every later read should use: its
 * embedded marker prevents another migration write on a normal cache hit.
 * @param {{ embed: Function }} vault - OCR package bridge.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {string} source - PDF path to extend.
 * @param {object} sidecar - OCR result to store.
 * @param {string} markdown - text view to keep in cache.
 * @returns {Promise<object>} the updated sidecar.
 */
export async function embedOcrCopy(vault, libraryDir, book, code, source, sidecar, markdown, embedOptions) {
  const before = await stat(source)
  const written = await vault.embed(source, sidecar, embedOptions)
  const info = await stat(source)
  const layer = written.package?.data?.layer
  const writtenPages = Array.isArray(written.package?.data?.pages) ? written.package.data.pages : sidecar.pages
  const updated = {
    ...sidecar,
    pages: writtenPages,
    pdf: {
      size: info.size,
      mtimeMs: Math.round(info.mtimeMs),
      pages: Number(sidecar.pdf?.pages ?? sidecar.pages.length),
    },
    embedded: { format: 1, anchor: { bytes: written.anchor.bytes, sha256: written.anchor.sha256 } },
    ...(layer !== undefined ? { layer } : {}),
  }
  await writeOcr(ocrPaths(libraryDir, book, code), updated, markdown)
  // Appending our own package never changes the chapter's content. If a
  // shared prefix was recorded for exactly the pre-embed file, carry its
  // identity to the file we just wrote so OCR recognition alone never asks
  // the reader to rebuild that prefix. Any other manifest is left untouched.
  await renewChapterSessionsAfterAppend(
    libraryDir,
    book,
    code,
    { size: before.size, mtimeMs: Math.round(before.mtimeMs) },
    { size: info.size, mtimeMs: Math.round(info.mtimeMs) },
  )
  return updated
}

/**
 * The verified append-only anchor of a PDF's embedded OCR package, or null.
 *
 * The vault's `readVerified` checks the package's SHA-256 against the original
 * byte prefix of this exact PDF before returning. Callers use this only when a
 * prefix's stat identity no longer matches, so an unavailable/damaged vault
 * simply keeps the old stale behaviour.
 * @param {{ readVerified?: Function } | null | undefined} vault - OCR vault bridge.
 * @param {string} source - chapter PDF path.
 * @param {{ size: number, mtimeMs: number, pages?: number }} pdf - current PDF identity.
 * @returns {Promise<{ bytes: number, sha256: string } | null>} the verified anchor, or null.
 */
export async function verifiedOcrAnchor(vault, source, pdf) {
  const bridge = vault !== null && vault !== undefined ? vault : null
  if (bridge === null || typeof bridge.readVerified !== 'function') return null
  try {
    const found = await bridge.readVerified(source, pdf)
    const anchor = found !== null && found !== undefined ? found.anchor : null
    if (anchor === null || anchor === undefined || typeof anchor !== 'object') return null
    const bytes = Number(anchor.bytes)
    const sha256 = typeof anchor.sha256 === 'string' ? anchor.sha256 : ''
    if (!Number.isInteger(bytes) || bytes <= 0 || !/^[a-f0-9]{64}$/u.test(sha256)) return null
    return { bytes, sha256 }
  } catch {
    return null
  }
}

/**
 * OCR read priority for callers that own the PDF path and a vault bridge:
 * fast sidecar → verified embedded package → migrate an older sidecar into
 * the PDF for free. A failed migration never discards the working cache.
 * @param {{ readVerified: Function, embed: Function } | null | undefined} vault - bridge, or null in legacy tests.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {string} source - chapter PDF path.
 * @param {{ size: number, mtimeMs: number, pages: number }} pdf - current identity.
 * @returns {Promise<{ existing: { sidecar: object, markdown: string } | null, warning: string }>} the result and any non-fatal embed warning.
 */
export async function loadOcrDurable(vault, libraryDir, book, code, source, pdf) {
  const bridge = vault !== null && vault !== undefined ? vault : null
  /**
   * Audit one already-read sidecar and persist only the enriched cache copy, so
   * the next raw quality reader sees the same page flags without spawning the
   * tool again. The embedded package itself is not rewritten here.
   */
  async function audited(existing) {
    if (existing === null) return null
    const sidecar = await auditOcrEmptyPages(bridge, source, existing.sidecar)
    if (sidecar === existing.sidecar) return existing
    await writeOcr(ocrPaths(libraryDir, book, code), sidecar, existing.markdown).catch(() => {})
    return { ...existing, sidecar }
  }
  const cached = await loadOcr(libraryDir, book, code, pdf)
  if (cached !== null) {
    const auditedCache = await audited(cached)
    if (bridge === null || auditedCache.sidecar.embedded?.format === 1) return { existing: auditedCache, warning: '' }
    try {
      const updated = await embedOcrCopy(bridge, libraryDir, book, code, source, auditedCache.sidecar, auditedCache.markdown)
      return { existing: { sidecar: updated, markdown: auditedCache.markdown }, warning: '' }
    } catch (error) {
      return { existing: auditedCache, warning: String(error && error.message ? error.message : error) }
    }
  }
  if (bridge === null) return { existing: null, warning: '' }
  try {
    const hydrated = await hydrateOcrFromVault(bridge, libraryDir, book, code, source, pdf)
    return { existing: await audited(hydrated), warning: '' }
  } catch (error) {
    return { existing: null, warning: String(error && error.message ? error.message : error) }
  }
}

/** Normalize one manifest/PDF path for identity comparison (Windows-safe). */
function sameFilePath(left, right) {
  const normal = value => resolve(String(value ?? '')).replace(/\\/gu, '/').toLowerCase()
  return normal(left) === normal(right) && normal(left) !== ''
}

/** Strip storage metadata that belongs to a different PDF file. */
function cleanLinkedSidecar(sidecar) {
  const value = sidecar !== null && typeof sidecar === 'object' ? { ...sidecar } : {}
  delete value.embedded
  delete value.layer
  return value
}

/**
 * Merge one chapter's recognized pages into a whole-book sidecar. Child page
 * n maps to parent page n+offset. The function is pure so page arithmetic is
 * testable without PDFs.
 */
export function mergeLinkedOcrSidecar(base, incoming, offset, pdfPages) {
  const byNumber = new Map()
  const baseValue = cleanLinkedSidecar(base)
  const incomingValue = cleanLinkedSidecar(incoming)
  for (const page of Array.isArray(baseValue.pages) ? baseValue.pages : []) {
    const n = Number(page?.n)
    if (Number.isInteger(n) && n > 0) byNumber.set(n, { ...page, n })
  }
  for (const page of Array.isArray(incomingValue.pages) ? incomingValue.pages : []) {
    const n = Number(page?.n) + offset
    if (Number.isInteger(n) && n > 0) byNumber.set(n, { ...page, n })
  }
  const pages = [...byNumber.values()].sort((left, right) => left.n - right.n)
  const highest = pages.reduce((max, page) => Math.max(max, Number(page.n) || 0), 0)
  const total = Math.max(Number(pdfPages) || 0, highest)
  const filled = pages.filter(page => Number(page.chars) > 0).length
  return {
    ...incomingValue,
    pdf: { pages: total },
    quality: {
      text: 'ocr',
      coverage: total === 0 ? 0 : filled / total,
      needsReview: pages.filter(page => page.finish !== 'stop').map(page => page.n),
    },
    pages,
  }
}

/** Renumber [from,to] pages of one sidecar into the split's 1..N space. */
export function sliceLinkedOcrSidecar(sidecar, from, to) {
  const value = cleanLinkedSidecar(sidecar)
  const pages = (Array.isArray(value.pages) ? value.pages : [])
    .filter(page => Number(page.n) >= from && Number(page.n) <= to)
    .map(page => ({ ...page, n: Number(page.n) - from + 1 }))
    .sort((left, right) => left.n - right.n)
  if (pages.length === 0) return null
  const total = Math.max(1, to - from + 1)
  const filled = pages.filter(page => Number(page.chars) > 0).length
  return {
    ...value,
    pdf: { pages: total },
    quality: {
      text: 'ocr',
      coverage: filled / total,
      needsReview: pages.filter(page => page.finish !== 'stop').map(page => page.n),
    },
    pages,
  }
}

/**
 * Best-effort page-level sync across one split book: a chapter writes its paid
 * pages back to the original whole-book PDF and to sibling parts; a whole-book
 * run pushes its pages into the existing parts. It never calls OCR. Failure is
 * returned as a warning to attach to the job, not allowed to undo the source
 * file's own durable package.
 */
export async function propagateLinkedOcr(vault, libraryDir, book, code, source, sidecar) {
  if (vault === null || vault === undefined || typeof vault.embed !== 'function') return ''
  let manifest
  try {
    manifest = JSON.parse(await readFile(join(libraryDir, '分片', book, '拆分清单.json'), 'utf8'))
  } catch {
    return ''
  }
  const parts = Array.isArray(manifest?.parts) ? manifest.parts.filter(part => part && typeof part.path === 'string' && Number.isInteger(Number(part.from))) : []
  if (parts.length === 0) return ''
  const warnings = []
  const incoming = cleanLinkedSidecar(sidecar)
  const sourcePart = parts.find(part => sameFilePath(part.path, source))
  const isParent = sameFilePath(manifest.input, source)
  if (sourcePart === undefined && !isParent) return ''

  if (sourcePart !== undefined) {
    const parentPath = typeof manifest.input === 'string' ? manifest.input : ''
    if (parentPath !== '' && !sameFilePath(parentPath, source)) {
      try {
        const parentInfo = await stat(parentPath)
        if (parentInfo.isFile()) {
          let base = null
          try {
            base = (await vault.readVerified(parentPath, { size: parentInfo.size, mtimeMs: Math.round(parentInfo.mtimeMs) }))?.sidecar ?? null
          } catch {
            base = null
          }
          const merged = mergeLinkedOcrSidecar(base, incoming, Number(sourcePart.from) - 1, Number(manifest.page_count) || Number(base?.pdf?.pages) || 0)
          await vault.embed(parentPath, merged)
          // A part with the same original pages also gets the fresh subset;
          // parts the parent never recognized simply receive nothing.
          for (const part of parts) {
            if (sameFilePath(part.path, source)) continue
            const subset = sliceLinkedOcrSidecar(merged, Number(part.from), Number(part.to))
            if (subset === null) continue
            try {
              const info = await stat(part.path).catch(() => null)
              if (info !== null && info.isFile()) await vault.embed(part.path, subset)
            } catch (error) {
              warnings.push(String(error && error.message ? error.message : error))
            }
          }
        }
      } catch (error) {
        warnings.push(String(error && error.message ? error.message : error))
      }
    }
  } else if (isParent) {
    for (const part of parts) {
      const subset = sliceLinkedOcrSidecar(incoming, Number(part.from), Number(part.to))
      if (subset === null) continue
      try {
        const info = await stat(part.path).catch(() => null)
        if (info !== null && info.isFile()) await vault.embed(part.path, subset)
      } catch (error) {
        warnings.push(String(error && error.message ? error.message : error))
      }
    }
  }
  return warnings.join('；')
}

/** Candidate PDFs in the same book that may already hold recognized pages. */
export async function peerOcrCandidates(libraryDir, book, source) {
  const dirs = [join(libraryDir, '整本'), join(libraryDir, '分片', book)]
  const files = new Set()
  for (const dir of dirs) {
    let entries = []
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      entries = []
    }
    for (const entry of entries) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.pdf')) files.add(join(dir, entry.name))
    }
  }
  try {
    const manifest = JSON.parse(await readFile(join(libraryDir, '分片', book, '拆分清单.json'), 'utf8'))
    if (typeof manifest?.input === 'string' && manifest.input !== '') files.add(manifest.input)
  } catch {
    // No manifest: same-directory PDFs are still candidates.
  }
  const own = resolve(source).replace(/\\/gu, '/').toLowerCase()
  return [...files].filter(path => resolve(path).replace(/\\/gu, '/').toLowerCase() !== own)
}

/**
 * Build an OCR sidecar from peer pages matched by content.
 *
 * A full cover is adopted as-is with zero OCR cost. A partial cover keeps only
 * the matched pages and reports the missing page numbers for review, so the
 * service can recognise just those pages and the note gate cannot mistake a
 * partial result for a finished chapter. Returns null when nothing matched.
 */
export function matchedOcrSidecar(incoming, matches, pages) {
  const unique = new Map()
  for (const item of Array.isArray(matches) ? matches : []) {
    if (!Number.isInteger(item?.n) || item.n < 1 || item.n > pages) continue
    if (item.page === null || typeof item.page !== 'object') continue
    if (!unique.has(item.n)) unique.set(item.n, { ...item.page, n: item.n })
  }
  if (unique.size === 0) return null
  const ordered = [...unique.values()].sort((left, right) => left.n - right.n)
  const filled = ordered.filter(page => Number(page.chars) > 0).length
  const flagged = ordered.filter(page => page.finish !== 'stop').map(page => page.n)
  const needsReview = [...new Set([...flagged, ...missingOcrPages({ pages: ordered }, pages)])]
    .sort((left, right) => left - right)
  return {
    version: 1,
    engine: { id: OCR_ENGINE, mode: ordered.some(page => Array.isArray(page.blocks) && page.blocks.length > 0) ? OCR_PURPOSE_RICH : OCR_PURPOSE_TEXT, api: 'v1/tools/ocr' },
    pdf: { size: incoming.pdf.size, mtimeMs: incoming.pdf.mtimeMs, pages },
    job: { id: 'peer-content-match', elapsedMs: 0, requests: 0, pagesPerRequest: 0, expectedPages: pages },
    quality: {
      text: 'ocr',
      coverage: pages === 0 ? 0 : filled / pages,
      needsReview,
    },
    pages: ordered,
    usage: null,
    cost: { pages: 0, cny: 0 },
    generatedAt: Date.now(),
  }
}

/**
 * Compose an abort signal that also fires after `ms`, without requiring
 * `AbortSignal.any` (the plugin runs on several Node majors).
 * @param {AbortSignal | undefined} parent - the caller's signal.
 * @param {number} ms - the timeout.
 * @returns {{ signal: AbortSignal, dispose: () => void }} the composed signal.
 */
function withTimeout(parent, ms) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('OCR 请求超时')), ms)
  const forward = () => controller.abort(parent?.reason)
  if (parent !== undefined) {
    if (parent.aborted) forward()
    else parent.addEventListener('abort', forward, { once: true })
  }
  return {
    signal: controller.signal,
    dispose() {
      clearTimeout(timer)
      parent?.removeEventListener('abort', forward)
    },
  }
}

/**
 * Map one failed OCR response to a message a person can act on.
 * @param {number} status - HTTP status.
 * @param {string} detail - the API's own message, when it sent one.
 * @returns {OcrError} the error.
 */
function httpError(status, detail) {
  const suffix = detail === '' ? '' : `（${detail}）`
  if (status === 402) return new OcrError('no-balance', `DeepSeek 余额不足，OCR 不可用${suffix}`)
  if (status === 400) return new OcrError('bad-file', `这个文件无法识别${suffix}`)
  if (status === 408) return new OcrError('upload-timeout', `上传或识别超时，请稍后重试${suffix}`)
  if (status === 413) return new OcrError('too-large', `文件太大，OCR 只收 100 MiB 以内${suffix}`)
  if (status === 429) return new OcrError('busy', `同时在跑的 OCR 太多（上限 15 个），稍后再试${suffix}`)
  if (status === 503) return new OcrError('unavailable', `OCR 服务繁忙，稍后再试${suffix}`)
  if (status === 504) return new OcrError('gateway-timeout', `OCR 没在时限内完成${suffix}`)
  return new OcrError('api-error', `OCR 失败（HTTP ${status}）${suffix}`)
}

/**
 * One recognition request for one chapter.
 * @param {{ source: string, headers: Record<string, string>, mode: string,
 *   signal?: AbortSignal, fetchImpl?: typeof fetch }} options - the request.
 * @returns {Promise<object>} the parsed body.
 */
export async function requestOcr(options) {
  const call = typeof options.fetchImpl === 'function' ? options.fetchImpl : fetch
  const bytes = await readFile(options.source)
  const form = new FormData()
  // The documented order is purpose first, then file.
  form.append('purpose', options.mode)
  form.append('file', new Blob([bytes], { type: ocrUploadType(options.source) }), basename(options.source))
  const response = await call(OCR_API_URL, {
    method: 'POST',
    headers: { ...options.headers },
    body: form,
    signal: options.signal,
  })
  const raw = await response.text()
  let body
  try {
    // The service keeps the connection alive with leading newlines.
    body = JSON.parse(raw)
  } catch {
    throw new OcrError('api-response', `OCR 返回的不是 JSON（HTTP ${response.status}）：${raw.slice(0, 200)}`)
  }
  const detail = body !== null && typeof body === 'object' && body.error !== null && typeof body.error === 'object'
    ? String(body.error.message ?? '')
    : ''
  if (!response.ok || detail !== '') throw httpError(response.status, detail)
  return body
}

/**
 * The content type one OCR upload declares. A truncated page of a patch is
 * resent as a rendered PNG; every other source keeps the PDF type it had.
 * @param {string} source - the file being uploaded.
 * @returns {string} the blob's `type`.
 */
function ocrUploadType(source) {
  const name = basename(source).toLowerCase()
  if (name.endsWith('.png')) return 'image/png'
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg'
  return 'application/pdf'
}

/**
 * Merge several per-batch responses into one body, re-basing each page index.
 * @param {{ from: number, body: object }[]} entries - batches in request order.
 * @returns {{ id: string, page_count: number, pages: object[], usage: object }} the merged body.
 */
export function mergeOcrBodies(entries) {
  const pages = []
  const usage = { input_tokens: 0, output_tokens: 0, total_tokens: 0 }
  let id = ''
  for (const entry of entries) {
    const offset = Math.max(0, Number(entry.from) - 1)
    if (id === '' && entry.body !== null && typeof entry.body === 'object' && typeof entry.body.id === 'string') {
      id = entry.body.id
    }
    const batchPages = entry.body !== null && typeof entry.body === 'object' && Array.isArray(entry.body.pages)
      ? entry.body.pages
      : []
    for (const page of batchPages) {
      const index = Number.isInteger(page.index) ? page.index : 0
      pages.push({ ...page, index: offset + index })
    }
    const counts = entry.body !== null && typeof entry.body === 'object' ? entry.body.usage : null
    if (counts !== null && typeof counts === 'object') {
      usage.input_tokens += Number(counts.input_tokens) || 0
      usage.output_tokens += Number(counts.output_tokens) || 0
      usage.total_tokens += Number(counts.total_tokens) || 0
    }
  }
  pages.sort((left, right) => left.index - right.index)
  return { id, page_count: pages.length, pages, usage }
}

/**
 * The argv one `pdf_range.py` call needs, in the order that script documents
 * (`<in> <out> <from> <to>`). The service hands its `slice` callback
 * `(source, from, to, out)`, so the swap lives here and is pinned by a test:
 * passing the callback's order straight through made the tool parse the output
 * path as a page number.
 * @param {string} source - the chapter PDF.
 * @param {number} from - first page, 1-based.
 * @param {number} to - last page, inclusive.
 * @param {string} out - where the slice goes.
 * @returns {string[]} the tool arguments.
 */
export function ocrSliceArgs(source, from, to, out) {
  return [source, out, String(from), String(to)]
}

/**
 * The batch plan of a whole-chapter run: consecutive runs of at most
 * {@link OCR_BATCH_PAGES} pages.
 * @param {number} pages - the chapter's page count.
 * @returns {Array<[number, number]>} `[from, to]` pairs, inclusive.
 */
function fullRuns(pages) {
  /** @type {Array<[number, number]>} */
  const runs = []
  const total = Number.isFinite(pages) && pages > 0 ? Math.round(pages) : 0
  for (let from = 1; from <= total; from += OCR_BATCH_PAGES) {
    runs.push([from, Math.min(total, from + OCR_BATCH_PAGES - 1)])
  }
  return runs
}

/**
 * The batch plan of a patch: one run per group of consecutive page numbers, cut
 * at {@link OCR_BATCH_PAGES}. Pages 39 and 40 become one request; pages 39 and
 * 45 stay two.
 * @param {number[]} pages - ascending page numbers.
 * @returns {Array<[number, number]>} `[from, to]` pairs, inclusive.
 */
function pageRuns(pages) {
  /** @type {Array<[number, number]>} */
  const runs = []
  for (const page of pages) {
    const last = runs[runs.length - 1]
    if (last !== undefined && page === last[1] + 1 && last[1] - last[0] + 1 < OCR_BATCH_PAGES) {
      last[1] = page
      continue
    }
    runs.push([page, page])
  }
  return runs
}

/**
 * The pages one request asks to re-recognise, or null for a whole-chapter run.
 *
 * Validated here rather than in the route because the service is the thing that
 * spends money: an out-of-range page would be sliced out of the PDF and billed.
 * An empty list is a mistake, not "everything".
 * @param {unknown} value - the request's `onlyPages`.
 * @param {number} pages - the chapter's page count (0 when unknown).
 * @returns {number[] | null} ascending unique page numbers, or null.
 */
function normalizeOnlyPages(value, pages) {
  if (value === undefined || value === null) return null
  if (!Array.isArray(value)) throw new OcrError('bad-pages', 'onlyPages 必须是页码数组')
  const limit = Number.isFinite(pages) && pages > 0 ? Math.round(pages) : 0
  const wanted = new Set()
  for (const item of value) {
    const n = Number(item)
    if (!Number.isInteger(n) || n < 1 || (limit > 0 && n > limit)) {
      throw new OcrError('bad-pages', `页码不合法：${String(item)}（这一章共 ${limit} 页）`)
    }
    wanted.add(n)
  }
  if (wanted.size === 0) throw new OcrError('bad-pages', '没有指定要重新识别的页')
  return [...wanted].sort((left, right) => left - right)
}

/**
 * Build the chapter OCR service: one job per chapter, a status read, a cancel.
 *
 * Jobs live in memory. The sidecar is the durable half: after a Host restart a
 * finished chapter still answers from it, and an interrupted one is simply
 * started again (nothing partial was written).
 * @param {{ authorize: () => Promise<Record<string, string> | null>, fetchImpl?: typeof fetch,
 *   slice?: (source: string, from: number, to: number, out: string) => Promise<unknown>,
 *   raster?: (pdf: string, outDir: string, dpi: number) => Promise<unknown>,
 *   vault?: { readVerified: Function, embed: Function } | null }} deps - credential source and transport.
 *   `slice` is the Host's page-range tool, needed only when a chapter exceeds one batch.
 *   `raster` renders a one-page PDF as `p0001.png` in `outDir`, the image retry
 *   of a page a patch still got back truncated; without it no retry happens.
 * @returns {{ start: Function, status: Function, cancel: Function }} the service.
 */
export function createOcrService(deps) {
  /** @type {Map<string, object>} */
  const jobs = new Map()
  const keyOf = (book, code) => `${book}\u0000${code}`

  /**
   * What the route may return; never the inner controller.
   * @param {object | undefined} job - the job record.
   * @param {{ cached?: boolean, file?: object }} [extra] - extra fields for this read.
   * @returns {object} the snapshot.
   */
  const snapshot = (job, extra = {}) => {
    if (job === undefined) return { state: 'idle', done: 0, total: 0, elapsedMs: 0, cny: 0, error: '', embedError: '', linkedError: '', ...extra }
    return {
      state: job.state,
      done: job.done,
      total: job.total,
      elapsedMs: job.elapsedMs,
      cny: job.cny,
      error: job.error,
      embedError: job.embedError ?? '',
      linkedError: job.linkedError ?? '',
      ...extra,
    }
  }

  /**
   * Record one failure on a job.
   * @param {object} job - the job.
   * @param {unknown} error - the thrown value.
   * @param {AbortSignal} signal - the job's signal.
   * @returns {void}
   */
  function fail(job, error, signal) {
    const failure = /** @type {{ message?: unknown } | null} */ (error)
    const aborted = signal.aborted && job.cancelled === true
    job.state = aborted ? 'cancelled' : 'error'
    job.error = aborted ? '已取消' : String(failure && failure.message ? failure.message : error)
    job.elapsedMs = Date.now() - job.startedAt
    job.controller = null
    if (job.state === 'error') job.done = 0
  }

  /**
   * Start (or report) one chapter's recognition.
   * @param {{ libraryDir: string, book: string, code: string, source: string,
   *   pdf: { size: number, mtimeMs: number, pages: number }, pages: number,
   *   whole?: boolean, mode?: string, force?: boolean, onlyPages?: number[] }} input -
   *   the chapter and its PDF; `onlyPages` re-recognises just those pages of an
   *   existing sidecar instead of the whole chapter (2026-12-13). `onCheckpoint`
   *   receives one durable progress record after every paid batch (and image
   *   retry); it never fails the job.
   * @returns {Promise<object>} the snapshot.
   */
  async function start(input) {
    const key = keyOf(input.book, input.code)
    const running = jobs.get(key)
    if (running !== undefined && running.state === 'running') return snapshot(running)
    const paths = ocrPaths(input.libraryDir, input.book, input.code)
    const vault = deps.vault ?? null
    // A patch always reads the sidecar it is patching, and it is never answered
    // from a cache: the pages it names are exactly the ones that came back
    // truncated. No sidecar means there is nothing to patch — a full run is a
    // different (and much more expensive) request, so this refuses instead of
    // guessing.
    const only = normalizeOnlyPages(input.onlyPages, input.pages)
    /** @type {{ sidecar: object, markdown: string } | null} */
    let base = null
    /** @type {number[] | null} */
    let pending = only
    /** @type {string[]} */
    let stripFrom = []
    if (only !== null) {
      base = (await loadOcrDurable(vault, input.libraryDir, input.book, input.code, input.source, input.pdf)).existing
      if (base === null) {
        throw new OcrError('no-sidecar', '这一章还没有可修补的 OCR 结果：先整章识别一次')
      }
    }
    if (only === null && input.force !== true) {
      const existing = (await loadOcrDurable(vault, input.libraryDir, input.book, input.code, input.source, input.pdf)).existing
      if (existing !== null) {
        const missing = missingOcrPages(existing.sidecar, input.pages)
        if (missing.length === 0) {
          const job = {
            state: 'done',
            done: existing.sidecar.job?.pagesPerRequest ?? existing.sidecar.pages.length,
            total: existing.sidecar.pages.length,
            elapsedMs: existing.sidecar.job?.elapsedMs ?? 0,
            cny: existing.sidecar.cost?.cny ?? 0,
            error: '',
            embedError: '',
            linkedError: '',
            startedAt: Date.now(),
            controller: null,
            cancelled: false,
          }
          jobs.set(key, job)
          return snapshot(job, { cached: true })
        }
        // A partial result left by an earlier matching run or a failed one is
        // a base for its missing pages, never a cache hit for the whole chapter.
        base = existing
        pending = missing
      }
      // No OCR for this file yet. Before spending money, fingerprint its pages
      // against other PDFs of the same book (original/splits, even renamed by
      // another tool). Matched pages are kept for free; only missing pages are
      // bought below.
      if (base === null && vault !== null && typeof vault.match === 'function') {
        let candidate = null
        try {
          const peers = await peerOcrCandidates(input.libraryDir, input.book, input.source)
          if (peers.length > 0) {
            candidate = await vault.match(input.source, peers)
          }
        } catch {
          // A miss in the content index must never block a real OCR request.
        }
        const adopted = matchedOcrSidecar({ pdf: input.pdf }, candidate?.matches, input.pages)
        if (adopted !== null) {
          stripFrom = [...new Set((Array.isArray(candidate?.matches) ? candidate.matches : [])
            .map(item => item?.from).filter(value => typeof value === 'string' && value !== ''))]
          const markdown = formatOcrMarkdown(adopted)
          const missing = missingOcrPages(adopted, input.pages)
          // Cache the matched pages before any network work; a failure below
          // can then resume the missing pages without matching or paying again.
          await writeOcr(paths, adopted, markdown)
          if (missing.length === 0) {
            try {
              const stored = await embedOcrCopy(vault, input.libraryDir, input.book, input.code, input.source, adopted, markdown, { stripFrom })
              const job = {
                state: 'done', done: stored.pages.length, total: stored.pages.length, elapsedMs: 0, cny: 0,
                error: '', embedError: '', linkedError: '', startedAt: Date.now(), controller: null, cancelled: false,
              }
              jobs.set(key, job)
              return snapshot(job, { cached: true, reused: true })
            } catch (error) {
              // The matched pages are already cached; a failed PDF append must
              // not fall through and buy the same pages again.
              const message = String(error && error.message ? error.message : error)
              const job = {
                state: 'error', done: 0, total: input.pages, elapsedMs: 0, cny: 0,
                error: `OCR 结果已保存，但写入 PDF 内嵌存档失败：${message}`, embedError: message,
                linkedError: '', startedAt: Date.now(), controller: null, cancelled: false,
              }
              jobs.set(key, job)
              return snapshot(job, { cached: true, reused: true })
            }
          }
          base = { sidecar: adopted, markdown }
          pending = missing
          try {
            const stored = await embedOcrCopy(vault, input.libraryDir, input.book, input.code, input.source, adopted, markdown, { stripFrom })
            base = { sidecar: stored, markdown }
          } catch {
            // Keep the cached partial result. The final merged write reports
            // any PDF append failure after the missing pages are saved.
          }
        }
      }
    }
    const cap = input.whole === true ? OCR_MAX_WHOLE_PAGES : OCR_MAX_PAGES
    const planned = pending === null ? input.pages : pending.length
    if (planned > cap) {
      throw new OcrError('too-many-pages', input.whole === true
        ? `这是整本、共 ${input.pages} 页，超过整本 OCR 的 ${cap} 页上限；先按章拆分，再对需要的章做 OCR`
        : `这一章有 ${planned} 页，超过单次 OCR 的 ${cap} 页上限；先拆分再用`)
    }
    const controller = new AbortController()
    /** @type {{ state: string, done: number, total: number, elapsedMs: number,
     *   cny: number, error: string, startedAt: number,
     *   controller: AbortController | null, cancelled: boolean }} */
    const job = {
      state: 'running',
      done: 0,
      total: planned,
      elapsedMs: 0,
      cny: 0,
      error: '',
      embedError: '',
      linkedError: '',
      startedAt: Date.now(),
      controller,
      cancelled: false,
    }
    jobs.set(key, job)
    // New runs buy rich layout once: same price, slower, but it carries the
    // block boxes needed to build a real searchable PDF later without paying
    // for the same pages a second time. Plain mode stays for legacy callers.
    const mode = input.mode === OCR_PURPOSE_TEXT ? OCR_PURPOSE_TEXT : OCR_PURPOSE_RICH
    // Ten pages a request: the API answers with all pages at once, so batching
    // is what turns "0/N until the end" into visible progress, and it keeps each
    // request far under the 180 s cap. A one-batch chapter uploads the file as-is.
    // A patch plans runs over the pages it names: consecutive numbers share one
    // slice (up to the batch size) and a gap starts a new one, so re-recognising
    // pages 39 and 40 is one request, not two.
    const batches = pending === null ? fullRuns(input.pages) : pageRuns(pending)
    void (async () => {
      let tempDir = null
      let timedOut = false
      try {
        const headers = await deps.authorize()
        if (headers === null || headers === undefined) {
          throw new OcrError('no-credential', '没有连接 DeepSeek（设置 → 账号），OCR 暂时不可用')
        }
        const startedAt = Date.now()
        const bodies = []
        let billed = 0
        let requests = 0
        const expectedPages = Number(input.pdf?.pages) > 0 ? Number(input.pdf.pages) : input.pages
        /**
         * Persist the pages paid for so far before the next batch. A full run
         * starts without a sidecar, so its partial result is built from the
         * accumulated bodies with coverage measured against the whole chapter
         * and the not-yet-bought pages flagged for review; a patch merges into
         * the sidecar it is patching. A checkpoint failure never fails a paid
         * job — the final write still happens below.
         * @param {object[]} freshPages - page entries accumulated for this run.
         * @returns {Promise<void>}
         */
        const checkpoint = async freshPages => {
          try {
            let partial
            if (base !== null) {
              partial = mergeOcrPages(base.sidecar, freshPages, input.pdf, {
                elapsedMs: Date.now() - startedAt,
                requests: Math.max(1, requests),
                pages: billed,
              })
            } else {
              const merged = mergeOcrBodies(bodies)
              partial = toOcrSidecar(merged, input.pdf, {
                mode,
                expectedPages,
                elapsedMs: Date.now() - startedAt,
                requests: Math.max(1, requests),
              })
              const filled = partial.pages.filter(page => Number(page.chars) > 0).length
              const flagged = partial.pages.filter(page => page.finish !== 'stop').map(page => page.n)
              partial = {
                ...partial,
                pdf: { ...partial.pdf, pages: expectedPages },
                job: { ...partial.job, expectedPages },
                quality: {
                  text: 'ocr',
                  coverage: expectedPages === 0 ? 0 : filled / expectedPages,
                  needsReview: [...new Set([...flagged, ...missingOcrPages(partial, expectedPages)])]
                    .sort((left, right) => left - right),
                },
                cost: { pages: billed, cny: Number((billed * OCR_CNY_PER_PAGE).toFixed(6)) },
              }
            }
            await writeOcr(paths, partial, formatOcrMarkdown(partial))
          } catch {
            // The paid pages still belong to this job; the final write below is
            // the last chance to keep them. A failed checkpoint must not turn a
            // successful batch into an OCR failure.
          }
        }
        /** Report paid progress to the caller after the checkpoint is on disk. */
        const reportProgress = async () => {
          job.cny = Number((billed * OCR_CNY_PER_PAGE).toFixed(6))
          job.elapsedMs = Date.now() - startedAt
          if (typeof input.onCheckpoint !== 'function') return
          try {
            await input.onCheckpoint({
              book: input.book,
              code: input.code,
              done: job.done,
              total: job.total,
              cny: job.cny,
              pages: Math.round(job.cny / OCR_CNY_PER_PAGE),
            })
          } catch {
            // A caller's progress bookkeeping is not allowed to abort OCR.
          }
        }
        for (const [from, to] of batches) {
          if (controller.signal.aborted) throw new OcrError('cancelled', '已取消')
          let source = input.source
          // The file goes up as-is only when this request is the whole chapter;
          // a batch of a long chapter, and every patch, is a page slice.
          if (!(from === 1 && to === input.pages)) {
            if (typeof deps.slice !== 'function') {
              throw new OcrError('slice-unavailable', '这一章需要分批识别，但宿主没有提供分页工具')
            }
            if (tempDir === null) tempDir = await mkdtemp(join(tmpdir(), 'pdfdesk-ocr-'))
            source = join(tempDir, `p${from}-${to}.pdf`)
            try {
              await deps.slice(input.source, from, to, source)
            } catch (error) {
              // A Python traceback in the dialog says nothing to the user: keep
              // the last line, which is the actual reason.
              const detail = String(error && error.message ? error.message : error)
                .trim()
                .split(/\r?\n/u)
                .filter(Boolean)
                .pop() ?? ''
              throw new OcrError('slice-failed', `这一章要分批识别，但按页切分失败${detail === '' ? '' : `：${detail}`}`)
            }
          }
          const clock = withTimeout(controller.signal, OCR_TIMEOUT_MS)
          try {
            const body = await requestOcr({
              source,
              headers,
              mode,
              signal: clock.signal,
              fetchImpl: deps.fetchImpl,
            })
            bodies.push({ from, body })
          } catch (error) {
            if (clock.signal.aborted && !controller.signal.aborted) timedOut = true
            throw error
          } finally {
            clock.dispose()
          }
          job.done = Math.min(job.total, job.done + (to - from + 1))
          billed += to - from + 1
          requests += 1
          await checkpoint(bodies.flatMap(entry => pagesOfBody(entry.body, entry.from)))
          await reportProgress()
        }
        const fresh = bodies.flatMap(entry => pagesOfBody(entry.body, entry.from))
        // 2026-12-14: a page the PDF path returned as `finish_reason: 'length'`
        // is incomplete by the API's own contract, and the note gate refuses
        // it. Sending the same PDF slice again can make the recogniser loop
        // again (c18 p38 repeated a figure's axis labels until the 8192-token
        // cap, twice) so the page never leaves `needsReview`. The same page as
        // a rendered picture came back whole; a patch therefore retries just
        // the pages still flagged, as images. Pages already `stop` cost nothing
        // extra, and without a Host rasteriser the old path stays as it was.
        if (base !== null && typeof deps.raster === 'function') {
          for (let index = 0; index < fresh.length; index += 1) {
            if (fresh[index].finish === 'stop') continue
            if (controller.signal.aborted) throw new OcrError('cancelled', '已取消')
            if (tempDir === null) tempDir = await mkdtemp(join(tmpdir(), 'pdfdesk-ocr-'))
            const retryPage = fresh[index].n
            const pagePdf = join(tempDir, `retry-${retryPage}.pdf`)
            const imageDir = join(tempDir, `retry-${retryPage}`)
            try {
              if (typeof deps.slice !== 'function') {
                throw new OcrError('slice-unavailable', '这一章需要分批识别，但宿主没有提供分页工具')
              }
              await deps.slice(input.source, retryPage, retryPage, pagePdf)
              await deps.raster(pagePdf, imageDir, OCR_RETRY_DPI)
            } catch (error) {
              const detail = String(error && error.message ? error.message : error)
                .trim()
                .split(/\r?\n/u)
                .filter(Boolean)
                .pop() ?? ''
              throw new OcrError('raster-failed', `第 ${retryPage} 页重新识别时需要先渲染成图片，但渲染失败${detail === '' ? '' : `：${detail}`}`)
            }
            const clock = withTimeout(controller.signal, OCR_TIMEOUT_MS)
            try {
              const body = await requestOcr({
                source: join(imageDir, 'p0001.png'),
                headers,
                mode,
                signal: clock.signal,
                fetchImpl: deps.fetchImpl,
              })
              const recognized = pagesOfBody(body, retryPage).find(page => page.n === retryPage)
              if (recognized !== undefined) fresh[index] = recognized
              billed += 1
              requests += 1
              await checkpoint(fresh)
              await reportProgress()
            } catch (error) {
              if (clock.signal.aborted && !controller.signal.aborted) timedOut = true
              throw error
            } finally {
              clock.dispose()
            }
          }
        }
        // A patch keeps every page it did not re-recognise exactly as it was and
        // swaps in the ones it did; a full run rebuilds the sidecar from the
        // whole answer, exactly as before.
        let sidecar = base !== null
          ? mergeOcrPages(
            base.sidecar,
            fresh,
            input.pdf,
            { elapsedMs: Date.now() - startedAt, requests, pages: billed },
          )
          : toOcrSidecar(
            bodies.length === 1 ? bodies[0].body : mergeOcrBodies(bodies),
            input.pdf,
            { mode, expectedPages: input.pages, elapsedMs: Date.now() - startedAt, requests: bodies.length },
          )
        // The recogniser can answer a page with an empty string and a normal
        // `finish: 'stop'` (2026-12-20). Measure those pages locally before
        // persisting: real content with no OCR text becomes needsReview so the
        // note page offers a patch instead of silently missing whole sections.
        sidecar = await auditOcrEmptyPages(vault, input.source, sidecar)
        // A recognition that comes back with no page at all is a failure, not an
        // empty chapter: keep the old text layer and say so.
        if (sidecar.pages.length === 0) throw new OcrError('empty-result', 'OCR 没有返回任何页面')
        const markdown = formatOcrMarkdown(sidecar)
        // Save the paid result to the disposable cache first, so even a failed
        // PDF append cannot make this run charge the pages again. A job is
        // complete only after the same result also lives inside the PDF.
        await writeOcr(paths, sidecar, markdown)
        job.cny = sidecar.cost.cny
        job.done = base === null ? sidecar.pages.length : planned
        job.total = base === null ? sidecar.pages.length : planned
        // Record the final exact run cost before the optional PDF append, so a
        // failed embed still leaves a durable cost for the book runner.
        if (typeof input.onCheckpoint === 'function') {
          try {
            await input.onCheckpoint({
              book: input.book,
              code: input.code,
              done: job.done,
              total: job.total,
              cny: job.cny,
              // The final sidecar's cost is authoritative for a full run (the
              // API may return fewer pages than requested) and includes patch
              // image retries; derive the billed page count from it.
              pages: Math.round(job.cny / OCR_CNY_PER_PAGE),
            })
          } catch {
            // Progress bookkeeping must not mask the paid result.
          }
        }
        let finalSidecar = sidecar
        if (vault !== null) {
          try {
            finalSidecar = await embedOcrCopy(vault, input.libraryDir, input.book, input.code, input.source, sidecar, markdown, { stripFrom })
          } catch (error) {
            job.embedError = String(error && error.message ? error.message : error)
            throw new OcrError('embed-failed', `OCR 结果已保存，但写入 PDF 内嵌存档失败：${job.embedError}`)
          }
          try {
            job.linkedError = await propagateLinkedOcr(vault, input.libraryDir, input.book, input.code, input.source, finalSidecar)
          } catch (error) {
            job.linkedError = String(error && error.message ? error.message : error)
          }
        }
        // 2026-12-14: a patch that still leaves a page flagged (`finish: 'length'`
        // even after the image retry) did not do its job. The merged sidecar is
        // already written (and a scanned chapter can still build notes from it,
        // 2026-12-15); the job is recorded as an error naming the pages so the
        // browser can say the retry did not make the page complete.
        if (base !== null) {
          const stillIncomplete = new Set(fresh.filter(page => page.finish !== 'stop').map(page => page.n))
          for (const n of missingOcrPages(finalSidecar, input.pages)) stillIncomplete.add(n)
          const freshNumbers = new Set(fresh.map(page => page.n))
          for (const n of Array.isArray(finalSidecar.quality?.needsReview) ? finalSidecar.quality.needsReview : []) {
            const number = Number(n)
            if (freshNumbers.has(number)) stillIncomplete.add(number)
          }
          const unresolved = [...stillIncomplete].sort((left, right) => left - right)
          if (unresolved.length > 0) {
            job.cny = finalSidecar.cost.cny
            throw new OcrError('still-incomplete', `重新识别后第 ${unresolved.join('、')} 页仍不完整（输出达到上限或没有返回结果），已保留现有识别结果；这些页的内容可能仍有缺失`)
          }
        }
        job.state = 'done'
        // A patch reports the pages it was asked to redo, not the chapter: the
        // progress a reader watches is this run's, and its bill is this run's.
        job.done = base === null ? finalSidecar.pages.length : planned
        job.total = base === null ? finalSidecar.pages.length : planned
        job.elapsedMs = finalSidecar.job.elapsedMs
        job.cny = finalSidecar.cost.cny
        job.controller = null
      } catch (error) {
        // A timeout aborts only the composed clock, so the job's own signal is
        // still live; saying "timeout" beats undici's English AbortError.
        fail(job, timedOut ? new OcrError('timeout', `OCR 超时（>${Math.round(OCR_TIMEOUT_MS / 1000)} 秒/批）；这一章可能太大，先拆分再试`) : error, controller.signal)
      } finally {
        if (tempDir !== null) await rm(tempDir, { recursive: true, force: true }).catch(() => {})
      }
    })()
    return snapshot(job)
  }

  /**
   * The job's current state.
   * @param {string} book - book id.
   * @param {string} code - chapter code.
   * @returns {object} the snapshot.
   */
  function status(book, code) {
    return snapshot(jobs.get(keyOf(book, code)))
  }

  /**
   * Ask a running job to stop; the API may still finish and bill the pages.
   * @param {string} book - book id.
   * @param {string} code - chapter code.
   * @returns {object} the snapshot after the request.
   */
  function cancel(book, code) {
    const job = jobs.get(keyOf(book, code))
    if (job === undefined || job.state !== 'running' || job.controller === null) return snapshot(job)
    job.cancelled = true
    job.controller.abort(new Error('cancelled'))
    return snapshot(job)
  }

  return { start, status, cancel }
}
