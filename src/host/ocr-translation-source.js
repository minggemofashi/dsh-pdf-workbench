/**
 * Turn one trusted rich-OCR page into translation blocks.
 *
 * OCR bboxes describe where the original print sits, so they are converted to
 * the overlay's normalized rectangle shape only, never used as a container for
 * the translated text. Header/footer/page-number/image blocks are noise or
 * non-text and are omitted. Text, headings, captions and equations remain
 * separate blocks; the OCR-primary prompt tells the model to return equation
 * LaTeX without translating it (only minimally repairing invalid OCR TeX).
 *
 * @module dsh-pdf-workbench/ocr-translation-source
 */
import { textHash } from './translation-pages.js'

const TRANSLATABLE = new Set([
  'text', 'title', 'section_header', 'image_caption', 'table', 'table_caption',
  'table_footnote', 'code', 'list', 'aside_text', 'footnote', 'page_footnote',
])

/**
 * Convert one parsed OCR page into local translation blocks.
 * @param {{ blocks?: unknown } | null | undefined} page - OCR sidecar page.
 * @param {number} pageNumber - local 1-based page number.
 * @param {string} [fingerprint] - page fingerprint; makes ids stable across copies.
 * @returns {object[]} blocks readable by the translation prompt and overlay builder.
 */
export function ocrTranslationBlocks(page, pageNumber, fingerprint = '') {
  const source = Array.isArray(page?.blocks) ? page.blocks : []
  const pageNo = Math.max(1, Math.trunc(Number(pageNumber) || 1))
  const prefix = /^[a-f0-9]{64}$/iu.test(String(fingerprint ?? ''))
    ? String(fingerprint).slice(0, 16)
    : textHash(String(pageNo)).slice(0, 16)
  const blocks = []
  let ordinal = 0
  for (const raw of source) {
    if (raw === null || typeof raw !== 'object') continue
    const kind = String(raw.kind ?? 'text')
    if (!TRANSLATABLE.has(kind) && kind !== 'equation') continue
    const text = typeof raw.text === 'string' ? raw.text.trim() : ''
    if (text === '') continue
    const box = Array.isArray(raw.bbox) && raw.bbox.length === 4
      ? raw.bbox.map(Number)
      : null
    if (box === null || box.some(value => !Number.isFinite(value))) continue
    const [x0, y0, x1, y1] = box
    if (!(x0 >= 0 && y0 >= 0 && x1 <= 1000 && y1 <= 1000 && x1 > x0 && y1 > y0)) continue
    ordinal += 1
    const bbox = [x0 / 1000, y0 / 1000, (x1 - x0) / 1000, (y1 - y0) / 1000]
    const equation = kind === 'equation'
    const heading = kind === 'title' || kind === 'section_header'
    const centered = kind === 'image_caption'
    /** @type {Record<string, unknown>} */
    const block = {
      id: `ocr-${prefix}-${String(ordinal).padStart(2, '0')}`,
      page: pageNo,
      text,
      bbox,
      kind: equation ? 'formula' : heading ? 'heading' : 'paragraph',
      size: 1.0,
      lines: 1,
      firstBaseline: bbox[1] + Math.min(bbox[3], 0.045) * 0.82,
      leading: 0.0,
      align: centered ? 'center' : 'left',
      font: '',
    }
    blocks.push(block)
  }
  return blocks
}

/**
 * Put a block-wise model answer back into the full OCR reading order. A
 * missing block stays flagged instead of shifting its neighbour's translation
 * into its box.
 * @param {object[]} sourceBlocks - blocks from ocrTranslationBlocks.
 * @param {object[]} translated - answer rows for the non-fixed blocks.
 * @returns {object[]} translated blocks with original order restored.
 */
export function mergeOcrTranslationBlocks(sourceBlocks, translated) {
  const byId = new Map()
  for (const row of Array.isArray(translated) ? translated : []) {
    if (row !== null && typeof row === 'object' && typeof row.id === 'string') byId.set(row.id, row)
  }
  return (Array.isArray(sourceBlocks) ? sourceBlocks : []).map(block => {
    const answer = byId.get(block.id)
    const md = typeof answer?.md === 'string' ? answer.md : ''
    return { ...block, ...(answer ?? {}), md, missing: answer?.missing === true || md === '' }
  })
}
