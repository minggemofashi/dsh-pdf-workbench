/**
 * Blank-sheet files: the JSON one sheet is saved as, the reader that turns such
 * a file back into marks, and the placement math for a pasted image.
 *
 * Two shapes are accepted on import, because both are "a blank sheet file" the
 * user may have: the sheet file this module writes (`{ format, kind, elements }`)
 * and the chapter file the Host stores under `.pdfdesk/blanks/` (`{ blanks: [{
 * elements }] }`). Only the marks are taken; a sheet belongs to one chapter, so
 * importing never replaces the current record's id or title.
 *
 * All helpers here are pure: the editor supplies the viewport centre, the file
 * reader supplies the pixels, and the tests can call them without a DOM.
 * @module dsh-pdf-workbench/client/features/blanks/sheet-file
 */

/** What a saved sheet file says it is. */
const SHEET_FILE_KIND = 'pdfdesk-blank'

/** Marks one import may add (the Host caps one sheet at the same number). */
const MAX_IMPORTED = 4000

/** Longest image data URL a sheet file may carry (same cap as the Host store). */
const MAX_IMAGE_CHARS = 4_000_000

/** One embedded raster image; a sheet file never points at a path on disk. */
const DATA_IMAGE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u

/** The A4 reference the fractions use. */
const A4 = { width: 794, height: 1123 }

/** The shapes the renderer knows. */
const SHAPES = new Set(['line', 'arrow', 'rect', 'ellipse', 'diamond'])

/**
 * A finite number inside the canvas bounds the Host accepts.
 * @param {unknown} value - candidate.
 * @returns {number | null} the clamped number, or null.
 */
function finite(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return null
  return Math.min(1000, Math.max(-1000, number))
}

/**
 * A positive size fraction.
 * @param {unknown} value - candidate.
 * @returns {number | null} 0.0001..2000, or null.
 */
function positive(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return null
  return Math.min(2000, Math.max(0.0001, number))
}

/**
 * The JSON text of one sheet file.
 * @param {object} blank - the sheet (`title` and `size` are copied).
 * @param {object[]} elements - its marks.
 * @returns {string} the file text (pretty-printed, newline-terminated).
 */
function sheetFileText(blank, elements) {
  const size = blank !== null && blank !== undefined && blank.size !== null && blank.size !== undefined
    ? blank.size
    : A4
  return `${JSON.stringify({
    version: 1,
    kind: SHEET_FILE_KIND,
    title: typeof blank?.title === 'string' ? blank.title : '',
    size,
    elements: Array.isArray(elements) ? elements : [],
  }, null, 2)}\n`
}

/**
 * The marks inside a parsed sheet file. Accepts this module's file, a chapter
 * file from `.pdfdesk/blanks/`, and a bare element array.
 * @param {unknown} parsed - the parsed JSON.
 * @returns {object[]} the raw candidate marks (not validated yet).
 */
function sheetElementsOf(parsed) {
  if (Array.isArray(parsed)) return parsed
  if (parsed === null || typeof parsed !== 'object') return []
  // Two file shapes are accepted, so both keys are named here and each one
  // stays `unknown` until the `Array.isArray` checks below prove it.
  const source = /** @type {{ elements?: unknown, blanks?: unknown }} */ (parsed)
  if (Array.isArray(source.elements)) return source.elements
  if (Array.isArray(source.blanks)) {
    const sheetEntry = source.blanks.find(blank => blank !== null && typeof blank === 'object'
      && Array.isArray(blank.elements) && blank.elements.length > 0)
    return sheetEntry === undefined ? [] : sheetEntry.elements
  }
  return []
}

/**
 * Keep one text box.
 * @param {object} entry - raw entry.
 * @returns {object | null} the box, or null.
 */
function keepText(entry) {
  const x = finite(entry.x)
  const y = finite(entry.y)
  if (x === null || y === null || typeof entry.text !== 'string') return null
  const w = positive(entry.w)
  const h = positive(entry.h)
  return {
    kind: 'text',
    x,
    y,
    ...(w === null ? {} : { w }),
    ...(h === null ? {} : { h }),
    text: entry.text.slice(0, 2000),
    ...(typeof entry.color === 'string' ? { color: entry.color } : {}),
    ...(Number.isFinite(Number(entry.fontSize)) ? { fontSize: Number(entry.fontSize) } : {}),
    ...(typeof entry.fontFamily === 'string' ? { fontFamily: entry.fontFamily } : {}),
    ...(entry.textAlign === 'center' || entry.textAlign === 'right' ? { textAlign: entry.textAlign } : {}),
    ...(entry.fontWeight === 'bold' ? { fontWeight: 'bold' } : {}),
    ...(entry.fontStyle === 'italic' ? { fontStyle: 'italic' } : {}),
  }
}

/**
 * Keep one shape.
 * @param {object} entry - raw entry.
 * @returns {object | null} the shape, or null.
 */
function keepShape(entry) {
  if (typeof entry.shape !== 'string' || !SHAPES.has(entry.shape)) return null
  const x = finite(entry.x)
  const y = finite(entry.y)
  const w = positive(entry.w)
  const h = positive(entry.h)
  if (x === null || y === null || w === null || h === null) return null
  const out = { kind: 'shape', shape: entry.shape, x, y, w, h }
  for (const key of ['x0', 'y0', 'x1', 'y1']) {
    const coordValue = finite(entry[key])
    if (coordValue !== null) out[key] = coordValue
  }
  if (typeof entry.color === 'string') out.color = entry.color
  if (Number.isFinite(Number(entry.width))) out.width = Number(entry.width)
  if (Number.isFinite(Number(entry.opacity))) out.opacity = Number(entry.opacity)
  if (Number.isFinite(Number(entry.angle))) out.angle = Number(entry.angle)
  if (Number.isFinite(Number(entry.seed))) out.seed = Number(entry.seed)
  return out
}

/**
 * Keep one freehand stroke.
 * @param {object} entry - raw entry.
 * @returns {object | null} the stroke, or null.
 */
function keepStroke(entry) {
  const points = Array.isArray(entry.points) ? entry.points : []
  const kept = []
  for (const point of points) {
    if (!Array.isArray(point) || point.length < 2) continue
    const pointX = finite(point[0])
    const pointY = finite(point[1])
    if (pointX === null || pointY === null) continue
    kept.push(point.length > 2 && Number.isFinite(Number(point[2])) ? [pointX, pointY, Number(point[2])] : [pointX, pointY])
    if (kept.length >= 6000) break
  }
  if (kept.length < 2) return null
  const out = { kind: 'stroke', points: kept }
  if (typeof entry.color === 'string') out.color = entry.color
  if (Number.isFinite(Number(entry.width))) out.width = Number(entry.width)
  if (Number.isFinite(Number(entry.opacity))) out.opacity = Number(entry.opacity)
  return out
}

/**
 * Keep one pasted image.
 * @param {object} entry - raw entry.
 * @returns {object | null} the image, or null.
 */
function keepImage(entry) {
  const src = typeof entry.src === 'string' ? entry.src : ''
  if (!DATA_IMAGE.test(src) || src.length > MAX_IMAGE_CHARS) return null
  const x = finite(entry.x)
  const y = finite(entry.y)
  const w = positive(entry.w)
  const h = positive(entry.h)
  if (x === null || y === null || w === null || h === null) return null
  return { kind: 'image', x, y, w, h, src }
}

/**
 * Validate imported marks before they touch the live sheet: an unknown or
 * malformed entry is dropped, never rendered.
 * @param {unknown} elements - raw candidate marks.
 * @returns {object[]} the marks that can be rendered and stored.
 */
function sanitizeImported(elements) {
  const list = Array.isArray(elements) ? elements : []
  const kept = []
  for (const entry of list) {
    if (kept.length >= MAX_IMPORTED) break
    if (entry === null || typeof entry !== 'object') continue
    const keptEntry = entry.kind === 'image'
      ? keepImage(entry)
      : entry.kind === 'text'
        ? keepText(entry)
        : entry.kind === 'shape'
          ? keepShape(entry)
          : entry.kind === 'stroke' || Array.isArray(entry.points) ? keepStroke(entry) : null
    if (keptEntry !== null) kept.push(keptEntry)
  }
  return kept
}

/**
 * Where a pasted image goes: centred on the given canvas point, at most 60% of
 * one A4 sheet on either axis, with its pixel aspect ratio preserved.
 * @param {number} width - image width in pixels.
 * @param {number} height - image height in pixels.
 * @param {number} centerX - canvas x (A4 fractions).
 * @param {number} centerY - canvas y (A4 fractions).
 * @param {number} [max] - largest fraction of a sheet an axis may take.
 * @returns {{ x: number, y: number, w: number, h: number } | null} the box.
 */
function imageBox(width, height, centerX, centerY, max = 0.6) {
  const iw = Number(width)
  const ih = Number(height)
  if (!Number.isFinite(iw) || !Number.isFinite(ih) || iw <= 0 || ih <= 0) return null
  const limit = Number.isFinite(Number(max)) && Number(max) > 0 ? Math.min(4, Number(max)) : 0.6
  let w = limit
  let h = (w * A4.width * ih) / (A4.height * iw)
  if (h > limit) {
    const shrink = limit / h
    w *= shrink
    h *= shrink
  }
  const cx = Number.isFinite(Number(centerX)) ? Number(centerX) : 0.5
  const cy = Number.isFinite(Number(centerY)) ? Number(centerY) : 0.5
  return { x: cx - w / 2, y: cy - h / 2, w, h }
}

export {
  SHEET_FILE_KIND,
  MAX_IMPORTED,
  MAX_IMAGE_CHARS,
  imageBox,
  sanitizeImported,
  sheetElementsOf,
  sheetFileText,
}
