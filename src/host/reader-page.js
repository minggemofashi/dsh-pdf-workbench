/**
 * Where the reader currently is, per chapter.
 *
 * `pdf_page` defaults to "the page the reader is looking at", and the only
 * place that knows it is the browser. The client posts it on turn of a page;
 * this module keeps the last value for the process lifetime. Nothing here is
 * durable on purpose: a stale page from yesterday is worse than no page.
 *
 * @module dsh-pdf-workbench/reader-page
 */

/** One entry per book + chapter. */
const pages = new Map()

/**
 * Normalize a page number.
 * @param {unknown} value - the posted page.
 * @returns {number} a positive integer, or 0 when unusable.
 */
export function normalizePage(value) {
  const page = Math.round(Number(value))
  return Number.isFinite(page) && page > 0 ? page : 0
}

/**
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {string} the map key.
 */
function keyOf(book, code) {
  return `${String(book)}\u0000${String(code).toLowerCase()}`
}

/**
 * Remember the page the reader is on.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {number} page - 1-based page.
 * @returns {void}
 */
export function setReaderPage(book, code, page) {
  const value = normalizePage(page)
  if (typeof book !== 'string' || book === '' || typeof code !== 'string' || code === '' || value === 0) return
  pages.set(keyOf(book, code), value)
}

/**
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {number} the page the reader is on, or 0 when unknown.
 */
export function getReaderPage(book, code) {
  return pages.get(keyOf(book, code)) ?? 0
}

/** Forget every remembered page (tests, library switch). */
export function clearReaderPages() {
  pages.clear()
}
