/**
 * One chapter's whole text, extracted once and kept beside the library.
 *
 * The hidden base session (stage 7.6) reads this file instead of the PDF, so a
 * chapter is only parsed once and the four mode branches share that prefix.
 * `text.md` is derived data: deleting it costs one extraction, never user
 * content.
 * @module dsh-pdf-workbench/chapter-text
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * One chapter's derived-data folder. `text.md`, its `.meta.json` and the OCR
 * sidecar (`ocr.json` + `ocr.md`) all live here; deleting the folder only costs
 * a re-extraction.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {string} the absolute directory.
 */
export function chapterCacheDir(libraryDir, book, code) {
  return join(libraryDir, '.pdfdesk', 'cache', book, code)
}

/**
 * Where one chapter's extracted text lives.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {string} the absolute `text.md` path.
 */
export function chapterTextPath(libraryDir, book, code) {
  return join(chapterCacheDir(libraryDir, book, code), 'text.md')
}

/**
 * Markdown with one section per page: the page number is what lets the model
 * cite a position back to the reader.
 * @param {{ page: number, text: string }[]} pages - the extracted pages.
 * @returns {string} the markdown.
 */
export function formatChapterText(pages) {
  return pages
    .map(page => {
      const body = typeof page.text === 'string' && page.text !== '' ? page.text : '（本页无文本，可能是扫描页）'
      return `## 第 ${page.page} 页\n\n${body}`
    })
    .join('\n\n')
}

/** Marker `formatChapterText` writes for a page the extractor could not read. */
const SCAN_PAGE_MARKER = '（本页无文本，可能是扫描页）'

/** Private-use glyphs are the signature of a broken font encoding, not prose. */
const PRIVATE_USE = /[\uE000-\uF8FF]/g
/**
 * C0/C1 controls other than tab/newline/CR and replacement characters are
 * never legitimate book prose. Some broken ToUnicode tables map glyphs to
 * these instead of private-use code points, alongside Latin-1 mojibake.
 */
const BROKEN_CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD]/g

/**
 * Whether a native text layer looks like a broken font map rather than prose.
 * Checked before the scan/length rules because such text can be long and pages
 * are not empty; its control/PUA/replacement glyphs exceed 0.5% of visible
 * characters. Normal Chinese/English/math chapters in the libraries are below
 * 0.02% controls and contain no private-use runs.
 * @param {string} text - the formatted `text.md` content.
 * @returns {boolean} true when the native text layer is damaged.
 */
export function textLayerDamagedOf(text) {
  if (typeof text !== 'string' || text === '') return false
  const body = text.replace(/^## 第 \d+ 页$/gm, '').split(SCAN_PAGE_MARKER).join('')
  const chars = [...body].filter(char => char !== '\n' && char !== '\r')
  if (chars.length === 0) return false
  const damaged = (body.match(PRIVATE_USE) ?? []).length + (body.match(BROKEN_CONTROLS) ?? []).length
  return damaged / chars.length > 0.005
}

/**
 * Whether the extracted text is usable as model context.
 *
 * A PDF can have a text layer that is not readable Chinese/English: scanned
 * books often carry an OCR layer with a broken font encoding, so every glyph
 * is a private-use character and the extraction "succeeds" with gibberish.
 * Feeding that to a branch is worse than no prefix at all. The checks are
 * deliberately cheap and conservative:
 *
 * - more than 0.5% private-use / control / replacement characters → the
 *   font's ToUnicode is broken (some maps emit controls instead of PUA);
 * - more than 60% of pages have no text → a scanned chapter with a thin layer;
 * - fewer than 10 characters per page on average → almost no content.
 *
 * The threshold is over the whole chapter, so a handful of symbol glyphs in a
 * normal math text do not trip it.
 * @param {string} text - the formatted `text.md` content.
 * @param {number} pageCount - the number of pages.
 * @returns {'ok' | 'low'} whether the text can be trusted as chapter content.
 */
export function textQualityOf(text, pageCount) {
  if (typeof text !== 'string' || text === '') return 'low'
  const body = text.replace(/^## 第 \d+ 页$/gm, '')
  const total = [...body].filter(char => char !== '\n' && char !== '\r').length
  if (total === 0) return 'low'
  if (textLayerDamagedOf(text)) return 'low'
  const pages = Number.isFinite(pageCount) && pageCount > 0 ? pageCount : (text.match(/^## 第 /gm) ?? []).length
  if (pages === 0) return 'low'
  const scanPages = (text.match(new RegExp(`^${SCAN_PAGE_MARKER}$`, 'gm')) ?? []).length
  if (scanPages / pages > 0.6) return 'low'
  if (total / pages < 10) return 'low'
  return 'ok'
}

/**
 * Extract the chapter's text (or reuse a cached one) and write `text.md`.
 * @param {{ script: string, source: string, libraryDir: string, book: string, code: string,
 *   run: (script: string, args: string[]) => Promise<string>, refresh?: boolean,
 *   allowEmpty?: boolean, pdf?: { size: number, mtimeMs: number } }} options - the PDF, the tool runner and the cache location.
 *   `pdf` is the source file's identity, used to invalidate the cache when the
 *   PDF was replaced; omitted, the cached text is reused as-is.
 *   `allowEmpty` writes the scan markers instead of throwing `no-text`, so the
 *   base session can still read the pages with `pdf_page`.
 * @returns {Promise<{ path: string, chars: number, pageCount: number, cached: boolean, quality: 'ok' | 'low' }>} the file and its size.
 */
export async function prepareChapterText(options) {
  const { script, source, libraryDir, book, code, run } = options
  const path = chapterTextPath(libraryDir, book, code)
  if (options.refresh !== true) {
    const cached = await readFile(path, 'utf8').catch(() => null)
    const meta = await readFile(`${path}.meta.json`, 'utf8').then(raw => JSON.parse(raw)).catch(() => null)
    const samePdf = options.pdf === undefined
      || (meta !== null && meta.size === options.pdf.size && meta.mtimeMs === options.pdf.mtimeMs)
    if (typeof cached === 'string' && cached !== '' && samePdf) {
      const pageCount = (cached.match(/^## 第 /gm) ?? []).length
      return { path, chars: cached.length, pageCount, cached: true, quality: textQualityOf(cached, pageCount) }
    }
  }
  const stdout = await run(script, [source])
  const parsed = JSON.parse(stdout)
  const pages = Array.isArray(parsed.pages) ? parsed.pages : []
  const chars = typeof parsed.chars === 'number' ? parsed.chars : 0
  if (pages.length === 0 || (chars === 0 && options.allowEmpty !== true)) {
    throw Object.assign(new Error('这一章没有可提取的文本（可能是扫描件）'), { code: 'no-text' })
  }
  const text = formatChapterText(pages)
  const quality = textQualityOf(text, pages.length)
  const dir = chapterCacheDir(libraryDir, book, code)
  await mkdir(dir, { recursive: true })
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, `${text}\n`, 'utf8')
  await rename(temporary, path)
  const meta = {
    size: options.pdf === undefined ? null : options.pdf.size,
    mtimeMs: options.pdf === undefined ? null : options.pdf.mtimeMs,
    chars,
    pageCount: pages.length,
    quality,
  }
  await writeFile(`${path}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`, 'utf8')
  return { path, chars, pageCount: pages.length, cached: false, quality }
}

/**
 * The cached text, or null when this chapter has not been extracted yet.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<string | null>} the markdown.
 */
export async function readChapterText(libraryDir, book, code) {
  const text = await readFile(chapterTextPath(libraryDir, book, code), 'utf8').catch(() => null)
  return typeof text === 'string' && text !== '' ? text : null
}
