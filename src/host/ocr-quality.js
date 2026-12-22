/**
 * The OCR quality gate shared by the browser routes and the AI exercise-batch
 * prepare action: a recognition that covered less than 80% of the chapter, or
 * that flagged any page for a human look, is not an addressable source by
 * default. The reader can override the gate for one chapter through the note
 * page's explicit allow button; the allowance is read where the gate is
 * applied, not baked into this bar.
 *
 * @module dsh-pdf-workbench/ocr-quality
 */

export const OCR_MIN_COVERAGE = 0.8

/**
 * Whether a sidecar's `needsReview` flags any page. `ocr.js` writes an array of
 * page numbers; older sidecars may carry `false`, `''` or nothing at all.
 * Anything else — `true`, a non-empty array/string/object — fails closed,
 * because a page that asked for a human look must not be cited silently.
 * @param {unknown} value - the sidecar's `quality.needsReview`.
 * @returns {boolean} true when some page needs review.
 */
export function ocrQualityNeedsReview(value) {
  if (value === undefined || value === null || value === false || value === '') return false
  if (Array.isArray(value)) return value.length > 0
  return true
}

/**
 * Whether a finished OCR sidecar passes the quality gate. A sidecar written
 * before `coverage` existed has no score to trust and fails conservatively.
 * The same strict check also keeps the OCR route's durable-truth rule from
 * swallowing a failed page patch.
 * @param {{ text?: unknown, coverage?: unknown, needsReview?: unknown } | null} quality - the sidecar's `quality` block.
 * @returns {boolean} true when the recognition succeeded and passed the gate.
 */
export function ocrQualityUsable(quality) {
  if (quality === null || typeof quality !== 'object' || quality.text !== 'ocr') return false
  const coverage = Number(quality.coverage)
  if (!Number.isFinite(coverage) || coverage < OCR_MIN_COVERAGE) return false
  return !ocrQualityNeedsReview(quality.needsReview)
}

/**
 * Whether a quality block flags any page for review, regardless of coverage.
 * @param {{ needsReview?: unknown } | null} quality - the sidecar's `quality` block.
 * @returns {boolean} true when a page is flagged.
 */
export function ocrQualityFlagsReview(quality) {
  return quality !== null && typeof quality === 'object' && ocrQualityNeedsReview(quality.needsReview)
}
