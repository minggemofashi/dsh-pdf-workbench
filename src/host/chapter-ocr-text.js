/**
 * The OCR Markdown a scanned chapter's prefix may build its chapter map from,
 * or '' when the page-image path must be kept.
 *
 * `loadOcrDurable` is given the current PDF identity, so a stale sidecar (the
 * chapter was re-imported or re-split) is ignored. The gate is the note page's
 * gate (`ocrQualityUsable`: text === 'ocr', coverage ≥ 0.8, no page to review),
 * plus the reader's explicit 「仍然用当前 OCR 生成笔记」 allowance
 * (`ocr-allow.json`, matched to the sidecar's PDF by `ocrAllowFor`). The text
 * must be non-empty and within `SCAN_OCR_TEXT_LIMIT`: a longer OCR is never
 * truncated into a half map, it simply keeps the page-image path.
 *
 * @module dsh-pdf-workbench/chapter-ocr-text
 */
import { SCAN_OCR_TEXT_LIMIT } from './base-session.js'
import { loadOcrDurable, ocrAllowFor, readOcrAllow } from './ocr.js'
import { ocrQualityUsable } from './ocr-quality.js'

/**
 * The OCR Markdown a scanned chapter's prefix may use, or ''.
 * @param {string} libraryDir - the library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {{ size: number, mtimeMs: number }} pdf - the current PDF identity.
 * @param {object | null} vault - the durable OCR archive, or null.
 * @param {string} source - the chapter PDF path.
 * @returns {Promise<string>} the usable OCR Markdown, or ''.
 */
export async function scanOcrText(libraryDir, book, code, pdf, vault, source) {
  const ocr = (await loadOcrDurable(vault, libraryDir, book, code, source, pdf)).existing
  if (ocr === null) return ''
  const markdown = typeof ocr.markdown === 'string' ? ocr.markdown.trim() : ''
  if (markdown === '' || markdown.length > SCAN_OCR_TEXT_LIMIT) return ''
  const sidecar = ocr.sidecar
  const quality = sidecar !== null && typeof sidecar === 'object' ? sidecar.quality : null
  if (ocrQualityUsable(quality)) return markdown
  const allow = await readOcrAllow(libraryDir, book, code)
  return allow !== null && ocrAllowFor(allow, sidecar) ? markdown : ''
}
