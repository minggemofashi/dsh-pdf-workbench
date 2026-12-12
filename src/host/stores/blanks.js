/**
 * Blank paper: a free A4 sheet that belongs to a chapter but carries no PDF.
 *
 * The blank is a writing surface, not a reading position: it has no page number,
 * it never joins the PDF's page order, and it is deleted by deleting its record.
 * Every blank is one sheet, so there is no page list and no second page state —
 * the reader's page/overlay machinery is deliberately not involved.
 *
 * Stored inside the library so it travels with the books:
 *
 *   <库根>/.pdfdesk/blanks/<书>/<章>.json
 *     { format, book, code, blanks: [{ id, title, createdAt, updatedAt, size, elements }] }
 *
 * One file per chapter keeps the list one read away and the file diffable. The
 * element array reuses the reader's annotation shape (`stroke` / `shape` /
 * `text`) and adds one sheet-only kind, `image`: a pasted picture stored as an
 * inline `data:` URL, because a sheet travels with its library.
 *
Schema: `format: 1`, `{ book, code, blanks: [{ id, title, size, view, elements, placement? … }] }`, book-scoped under `.pdfdesk/blanks/<书>/<章>.json`. `elements` are A4 fractions (1 = one sheet width/height) but not limited to 0..1: a sheet is an endless canvas and the ink keeps its sign. `view` is the canvas viewport `{ x, y, zoom }` (canvas pixels at zoom 1, zoom 0.2..4). `placement` is optional: `{ page, x, y, w, h }` with page fractions, written when the sheet is pinned to a PDF page.
 *
 * @module dsh-pdf-workbench/stores/blanks
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** On-disk schema version. */
export const BLANKS_FORMAT = 1

/** Blank sheets kept per chapter: a writing pad, not a notebook. */
export const MAX_BLANKS = 40

/** Marks kept in one sheet. */
export const MAX_ELEMENTS = 4000

/** Points kept in one freehand stroke. */
export const MAX_POINTS = 6000

/** Longest accepted text box body. */
export const MAX_TEXT = 2000

/** Longest accepted embedded image (its data URL, base64 included). */
export const MAX_IMAGE_CHARS = 4_000_000

/** Longest accepted blank title. */
export const MAX_TITLE = 60

/** A4 at 96 dpi: the sheet's own size, kept with the file for a later export. */
const BLANK_SIZE = { width: 794, height: 1123 }

/** A blank id, generated here. */
const ID = /^b-[a-z0-9-]{4,40}$/

/** A chapter code, canonical form. */
const CODE = /^c\d{2,3}$/

/** One path segment: no separators, no traversal, no drive colon. */
const SEGMENT = /^[^\\/:*?"<>|]{1,200}$/

/** The shapes the reader can draw. */
const SHAPES = new Set(['line', 'arrow', 'rect', 'ellipse', 'diamond'])

/** A stored ink colour. */
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

/** An embedded raster image the sheet can carry (one data URL, no file paths). */
const DATA_IMAGE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u

/** A note font key, as the client names it. */
const FAMILY = /^[a-z-]{1,20}$/

/**
 * A stored viewport before validation: any field may be missing or of the
 * wrong type, and every one of them is re-checked below.
 * @typedef {object} StoredView
 * @property {unknown} [x] - canvas x at zoom 1.
 * @property {unknown} [y] - canvas y at zoom 1.
 * @property {unknown} [zoom] - 0.2..4.
 */

/**
 * One validated viewport.
 * @typedef {{ x: number, y: number, zoom: number }} View
 */

/**
 * A stored placement before validation.
 * @typedef {object} StoredPlacement
 * @property {unknown} [page] - 1-based PDF page.
 * @property {unknown} [x] - page fraction.
 * @property {unknown} [y] - page fraction.
 * @property {unknown} [w] - page-fraction width.
 * @property {unknown} [h] - page-fraction height.
 */

/**
 * One validated placement: the PDF page and the card's box on it.
 * @typedef {{ page: number, x: number, y: number, w: number, h: number }} Placement
 */

/**
 * A stored mark before validation: any field may be missing or of the wrong
 * type, and each kind's sanitizer re-checks the fields it uses.
 * @typedef {object} StoredElement
 * @property {unknown} [kind] - `stroke`, `shape`, `text`, or `image`.
 * @property {unknown} [points] - a stroke's `[x, y, pressure?]` points.
 * @property {unknown} [color] - a stored ink colour.
 * @property {unknown} [width] - stroke/shape line width.
 * @property {unknown} [opacity] - 0..1.
 * @property {unknown} [shape] - `line`, `arrow`, `rect`, `ellipse`, or `diamond`.
 * @property {unknown} [x] - A4 fraction of the sheet width.
 * @property {unknown} [y] - A4 fraction of the sheet height.
 * @property {unknown} [w] - A4 fraction width.
 * @property {unknown} [h] - A4 fraction height.
 * @property {unknown} [x0] - a line's first anchor.
 * @property {unknown} [y0] - a line's first anchor.
 * @property {unknown} [x1] - a line's second anchor.
 * @property {unknown} [y1] - a line's second anchor.
 * @property {unknown} [seed] - the scribble seed of a shape.
 * @property {unknown} [angle] - a shape's rotation.
 * @property {unknown} [text] - a text box's body.
 * @property {unknown} [fontSize] - 8..96.
 * @property {unknown} [fontFamily] - a note font key.
 * @property {unknown} [textAlign] - `left`, `center`, or `right`.
 * @property {unknown} [fontWeight] - `normal` or `bold`.
 * @property {unknown} [fontStyle] - `normal` or `italic`.
 * @property {unknown} [src] - an inline `data:` image URL.
 */

/**
 * One validated freehand stroke.
 * @typedef {{ kind: 'stroke', points: number[][], color: string, width: number, opacity: number }} Stroke
 */

/**
 * One validated shape.
 * @typedef {object} Shape
 * @property {'shape'} kind - the mark's kind.
 * @property {string} shape - `line`, `arrow`, `rect`, `ellipse`, or `diamond`.
 * @property {number} x - A4 fraction of the sheet width.
 * @property {number} y - A4 fraction of the sheet height.
 * @property {number} w - A4 fraction width.
 * @property {number} h - A4 fraction height.
 * @property {string} color - the ink colour.
 * @property {number} width - line width.
 * @property {number} opacity - 0..1.
 * @property {number} [x0] - a line's first anchor.
 * @property {number} [y0] - a line's first anchor.
 * @property {number} [x1] - a line's second anchor.
 * @property {number} [y1] - a line's second anchor.
 * @property {number} [seed] - the scribble seed.
 * @property {number} [angle] - the rotation.
 */

/**
 * One validated text box.
 * @typedef {object} TextBox
 * @property {'text'} kind - the mark's kind.
 * @property {number} x - A4 fraction of the sheet width.
 * @property {number} y - A4 fraction of the sheet height.
 * @property {number} [w] - A4 fraction width.
 * @property {number} [h] - A4 fraction height.
 * @property {string} text - the box's body.
 * @property {string} color - the text colour.
 * @property {number} fontSize - 8..96.
 * @property {string} fontFamily - a note font key.
 * @property {string} textAlign - `left`, `center`, or `right`.
 * @property {string} fontWeight - `normal` or `bold`.
 * @property {string} fontStyle - `normal` or `italic`.
 * @property {number} opacity - 0..1.
 */

/**
 * One validated pasted image.
 * @typedef {{ kind: 'image', x: number, y: number, w: number, h: number, src: string, opacity: number }} PastedImage
 */

/**
 * One validated mark.
 * @typedef {Stroke | Shape | TextBox | PastedImage} Mark
 */

/**
 * A stored blank record before validation.
 * @typedef {object} StoredBlank
 * @property {unknown} [id] - `b-...`, generated here.
 * @property {unknown} [title] - the sheet's title.
 * @property {unknown} [createdAt] - epoch ms.
 * @property {unknown} [updatedAt] - epoch ms.
 * @property {unknown} [size] - kept with the file; always this build's A4.
 * @property {StoredView} [view] - the canvas viewport.
 * @property {unknown} [elements] - the marks.
 * @property {StoredPlacement | null} [placement] - the PDF page pin, or null.
 */

/**
 * One validated blank record.
 * @typedef {object} Blank
 * @property {string} id - `b-...`.
 * @property {string} title - the sheet's title.
 * @property {number} createdAt - epoch ms.
 * @property {number} updatedAt - epoch ms.
 * @property {{ width: number, height: number }} size - A4 at 96 dpi.
 * @property {View} view - the canvas viewport.
 * @property {Mark[]} elements - the marks.
 * @property {Placement | null} placement - the PDF page pin, or null.
 */

/**
 * One sheet as the chapter list shows it: no marks, so the list stays small.
 * @typedef {object} BlankSummary
 * @property {string} id - `b-...`.
 * @property {string} title - the sheet's title.
 * @property {number} createdAt - epoch ms.
 * @property {number} updatedAt - epoch ms.
 * @property {number} count - marks on the sheet.
 * @property {Placement | null} placement - the PDF page pin, or null.
 */

/**
 * The on-disk chapter file.
 * @typedef {object} StoredBlanksFile
 * @property {number} format - on-disk schema version.
 * @property {string} book - book id.
 * @property {string} code - chapter code.
 * @property {StoredBlank[]} blanks - the sheets.
 */

/**
 * Whether a value can be one directory segment.
 * @param {unknown} value - candidate.
 * @returns {boolean} true when safe.
 */
function isSegment(value) {
  return typeof value === 'string' && SEGMENT.test(value) && value !== '.' && value !== '..'
}

/**
 * One chapter's blank-paper file.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {string} absolute path.
 */
export function blanksFile(libraryDir, book, code) {
  return join(libraryDir, '.pdfdesk', 'blanks', book, `${code}.json`)
}

/**
 * Clamp a canvas coordinate. Marks live in A4 fractions (1 = one sheet width /
 * height), but a sheet is now an endless canvas: values outside 0..1 are legal
 * and keep their sign, so ink can sit anywhere the user pans to.
 * @param {unknown} value - proposed value.
 * @returns {number | null} -1000..1000, or null when unreadable.
 */
function coord(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return null
  return Math.min(1000, Math.max(-1000, number))
}

/**
 * Clamp a canvas size: a mark cannot be zero-sized, and the canvas is bounded
 * only by the coordinate limit.
 * @param {unknown} value - proposed value.
 * @returns {number | null} 0.0005..1000, or null when unreadable.
 */
function span(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return null
  return Math.min(1000, Math.max(0.0005, number))
}

/**
 * Clamp a page-fraction coordinate. The card may sit outside the paper (the
 * annotation plane is wider than the page), so this is not the 0..1 used for
 * sizes: it only keeps the value in a sane range around the page.
 * @param {unknown} value - proposed value.
 * @returns {number | null} -1..2, or null when unreadable.
 */
function fraction(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return null
  return Math.min(2, Math.max(-1, number))
}

/**
 * Clamp a page-fraction size.
 * @param {unknown} value - proposed value.
 * @returns {number | null} 0.06..1.6, or null when unreadable.
 */
function share(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return null
  return Math.min(1.6, Math.max(0.06, number))
}

/**
 * Keep the sheet's viewport: where the canvas is scrolled to and how far it is
 * zoomed. `x`/`y` are canvas pixels at zoom 1 (the A4 sheet is 794x1123 of
 * them), so the pair may be negative and the zoom is clamped to 20%..400%.
 * @param {unknown} value - stored view, or a fresh sheet's default.
 * @returns {View} the viewport.
 */
function viewOf(value) {
  const source = /** @type {StoredView} */ (value !== null && typeof value === 'object' ? value : {})
  return {
    x: sizeOf(source.x, -1000000, 1000000, 0),
    y: sizeOf(source.y, -1000000, 1000000, 0),
    zoom: sizeOf(source.zoom, 0.2, 4, 1),
  }
}

/**
 * Keep one card placement: which PDF page and where on it. The card is a
 * page-fraction box, so it follows zoom and both panes. Coordinates outside
 * 0..1 are legal on purpose: a draft sheet may be parked beside the page.
 * @param {unknown} value - stored placement, or null to remove it.
 * @returns {Placement | null} the placement.
 */
function placementOf(value) {
  if (value === null || typeof value !== 'object') return null
  const source = /** @type {StoredPlacement} */ (value)
  const page = Math.floor(Number(source.page))
  if (!Number.isFinite(page) || page < 1) return null
  const x = fraction(source.x)
  const y = fraction(source.y)
  const w = share(source.w)
  const h = share(source.h)
  if (x === null || y === null || w === null || h === null) return null
  return { page, x, y, w, h }
}

/**
 * Clamp a pixel size to a usable range.
 * @param {unknown} value - proposed value.
 * @param {number} min - lower bound.
 * @param {number} max - upper bound.
 * @param {number} fallback - value when unreadable.
 * @returns {number} the clamped number.
 */
function sizeOf(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, number))
}

/**
 * Keep a mark's colour, falling back to the mono ink.
 * @param {unknown} value - proposed colour.
 * @returns {string} the colour to store.
 */
function colorOf(value) {
  return typeof value === 'string' && HEX.test(value.trim()) ? value.trim().toLowerCase() : '#1f1f1f'
}

/**
 * Keep a mark's opacity.
 * @param {unknown} value - proposed opacity.
 * @returns {number} 0..1.
 */
function opacityOf(value) {
  return sizeOf(value, 0, 1, 1)
}

/**
 * Keep one freehand point.
 * @param {unknown} value - stored point.
 * @returns {number[] | null} `[x, y]` or `[x, y, pressure]`.
 */
function sanitizePoint(value) {
  if (!Array.isArray(value) || value.length < 2) return null
  const x = coord(value[0])
  const y = coord(value[1])
  if (x === null || y === null) return null
  if (value.length < 3) return [x, y]
  const pressure = Number(value[2])
  if (!Number.isFinite(pressure)) return [x, y]
  return [x, y, Math.min(1, Math.max(0.05, pressure))]
}

/**
 * Keep one freehand stroke.
 * @param {StoredElement} source - stored entry.
 * @returns {Stroke | null} the stroke, or null when unusable.
 */
function sanitizeStroke(source) {
  const raw = Array.isArray(source.points) ? source.points : []
  const points = []
  for (const value of raw) {
    const point = sanitizePoint(value)
    if (point === null) continue
    points.push(point)
    if (points.length >= MAX_POINTS) break
  }
  if (points.length < 2) return null
  /** @type {Stroke} */
  const stroke = {
    kind: 'stroke',
    points,
    color: colorOf(source.color),
    width: sizeOf(source.width, 1, 24, 2),
    opacity: opacityOf(source.opacity),
  }
  return stroke
}

/**
 * Keep one shape.
 * @param {StoredElement} source - stored entry.
 * @returns {Shape | null} the shape, or null when unusable.
 */
function sanitizeShape(source) {
  const shape = typeof source.shape === 'string' && SHAPES.has(source.shape) ? source.shape : ''
  if (shape === '') return null
  const x = coord(source.x)
  const y = coord(source.y)
  const w = span(source.w)
  const h = span(source.h)
  if (x === null || y === null || w === null || h === null) {
    // Old entries may carry only the two anchors; derive the box from them.
    const x0 = coord(source.x0)
    const y0 = coord(source.y0)
    const x1 = coord(source.x1)
    const y1 = coord(source.y1)
    if (x0 === null || y0 === null || x1 === null || y1 === null) return null
    return sanitizeShape({
      ...source,
      x: Math.min(x0, x1),
      y: Math.min(y0, y1),
      w: Math.abs(x1 - x0),
      h: Math.abs(y1 - y0),
    })
  }
  const entry = /** @type {Shape} */ ({
    kind: 'shape',
    shape,
    x,
    y,
    w,
    h,
    color: colorOf(source.color),
    width: sizeOf(source.width, 1, 24, 2),
    opacity: opacityOf(source.opacity),
  })
  if (shape === 'line' || shape === 'arrow') {
    const x0 = coord(source.x0)
    const y0 = coord(source.y0)
    const x1 = coord(source.x1)
    const y1 = coord(source.y1)
    entry.x0 = x0 === null ? entry.x : x0
    entry.y0 = y0 === null ? entry.y : y0
    entry.x1 = x1 === null ? entry.x + entry.w : x1
    entry.y1 = y1 === null ? entry.y + entry.h : y1
  }
  const seed = Number(source.seed)
  if (Number.isFinite(seed)) entry.seed = Math.round(seed) % 2147483647
  const angle = Number(source.angle)
  if (Number.isFinite(angle)) entry.angle = angle
  return entry
}

/**
 * Keep one text box.
 * @param {StoredElement} source - stored entry.
 * @returns {TextBox | null} the box, or null when unusable.
 */
function sanitizeText(source) {
  const text = typeof source.text === 'string' ? source.text.slice(0, MAX_TEXT) : ''
  const x = coord(source.x)
  const y = coord(source.y)
  if (x === null || y === null) return null
  const w = span(source.w)
  const h = span(source.h)
  return {
    kind: 'text',
    x,
    y,
    ...(w === null ? {} : { w }),
    ...(h === null ? {} : { h }),
    text,
    color: colorOf(source.color),
    fontSize: sizeOf(source.fontSize, 8, 96, 14),
    fontFamily: typeof source.fontFamily === 'string' && FAMILY.test(source.fontFamily) ? source.fontFamily : 'normal',
    textAlign: source.textAlign === 'center' || source.textAlign === 'right' ? source.textAlign : 'left',
    fontWeight: source.fontWeight === 'bold' ? 'bold' : 'normal',
    fontStyle: source.fontStyle === 'italic' ? 'italic' : 'normal',
    opacity: opacityOf(source.opacity),
  }
}

/**
 * Keep one pasted image.
 *
 * An image is stored inline as a `data:` URL: a sheet travels with the library
 * (and the extension backup), so it must not point at a file outside it. The
 * size cap keeps one sheet inside the route's 8 MiB body limit.
 * @param {StoredElement} source - stored entry.
 * @returns {PastedImage | null} the image, or null when unusable.
 */
function sanitizeImage(source) {
  const src = typeof source.src === 'string' ? source.src : ''
  if (!DATA_IMAGE.test(src) || src.length > MAX_IMAGE_CHARS) return null
  const x = coord(source.x)
  const y = coord(source.y)
  // Unlike `span`'s 0.0005 floor, a picture with no area is not a picture.
  if (!(Number(source.w) > 0) || !(Number(source.h) > 0)) return null
  const w = span(source.w)
  const h = span(source.h)
  if (x === null || y === null || w === null || h === null) return null
  return {
    kind: 'image',
    x,
    y,
    w,
    h,
    src,
    opacity: opacityOf(source.opacity),
  }
}

/**
 * Keep one stored mark.
 * @param {unknown} value - stored entry.
 * @returns {Mark | null} the mark, or null when unusable.
 */
function sanitizeElement(value) {
  if (value === null || typeof value !== 'object') return null
  const element = /** @type {StoredElement} */ (value)
  if (element.kind === 'text') return sanitizeText(element)
  if (element.kind === 'shape') return sanitizeShape(element)
  if (element.kind === 'image') return sanitizeImage(element)
  if (element.kind === 'stroke' || Array.isArray(element.points)) return sanitizeStroke(element)
  return null
}

/**
 * Keep a sheet's marks, in order, up to the cap.
 * @param {unknown} value - the stored list.
 * @returns {Mark[]} the marks to keep.
 */
function sanitizeElements(value) {
  const list = Array.isArray(value) ? value : []
  const elements = []
  for (const item of list) {
    const element = sanitizeElement(item)
    if (element === null) continue
    elements.push(element)
    if (elements.length >= MAX_ELEMENTS) break
  }
  return elements
}

/**
 * Keep one blank record; its size is always this build's A4.
 * @param {unknown} value - stored record.
 * @returns {Blank | null} the blank, or null when unusable.
 */
function sanitizeBlank(value) {
  if (value === null || typeof value !== 'object') return null
  const record = /** @type {StoredBlank} */ (value)
  const id = typeof record.id === 'string' && ID.test(record.id) ? record.id : ''
  if (id === '') return null
  const title = typeof record.title === 'string' ? record.title.trim().slice(0, MAX_TITLE) : ''
  const created = Number(record.createdAt)
  const updated = Number(record.updatedAt)
  return {
    id,
    title,
    createdAt: Number.isFinite(created) && created > 0 ? created : Date.now(),
    updatedAt: Number.isFinite(updated) && updated > 0 ? updated : Date.now(),
    size: { ...BLANK_SIZE },
    view: viewOf(record.view),
    elements: sanitizeElements(record.elements),
    placement: placementOf(record.placement),
  }
}

/**
 * Read every blank of one chapter.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<{ format: number, blanks: Blank[] }>} the stored sheets (empty when absent).
 */
export async function readBlanks(libraryDir, book, code) {
  if (!isSegment(book) || !CODE.test(code)) return { format: BLANKS_FORMAT, blanks: [] }
  let parsed = null
  try {
    parsed = JSON.parse(await readFile(blanksFile(libraryDir, book, code), 'utf8'))
  } catch {
    return { format: BLANKS_FORMAT, blanks: [] }
  }
  const raw = parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.blanks) ? parsed.blanks : []
  const blanks = []
  const seen = new Set()
  for (const value of raw) {
    const blank = sanitizeBlank(value)
    if (blank === null || seen.has(blank.id)) continue
    seen.add(blank.id)
    blanks.push(blank)
    if (blanks.length >= MAX_BLANKS) break
  }
  return { format: BLANKS_FORMAT, blanks }
}

/**
 * Read one blank.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {string} id - blank id.
 * @returns {Promise<Blank | null>} the sheet, or null when absent.
 */
export async function readBlank(libraryDir, book, code, id) {
  if (typeof id !== 'string' || !ID.test(id)) return null
  const record = await readBlanks(libraryDir, book, code)
  return record.blanks.find(blank => blank.id === id) ?? null
}

/**
 * Write the chapter's lists atomically; an empty list removes the file.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {Blank[]} blanks - the sheets to keep.
 * @returns {Promise<void>} resolves once the file is in place.
 */
async function persist(libraryDir, book, code, blanks) {
  if (!isSegment(book) || !CODE.test(code)) throw new Error('书或章不合法')
  const target = blanksFile(libraryDir, book, code)
  if (blanks.length === 0) {
    await rm(target, { force: true })
    return
  }
  await mkdir(dirname(target), { recursive: true })
  /** @type {StoredBlanksFile} */
  const payload = { format: BLANKS_FORMAT, book, code, blanks }
  const temporary = `${target}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  await rename(temporary, target)
}

/**
 * The cards listed under a chapter: no marks, so the list stays small.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @returns {Promise<{ items: BlankSummary[] }>} the cards, newest first.
 */
export async function listBlanks(libraryDir, book, code) {
  const record = await readBlanks(libraryDir, book, code)
  const items = record.blanks
    .map(blank => ({
      id: blank.id,
      title: blank.title,
      createdAt: blank.createdAt,
      updatedAt: blank.updatedAt,
      count: blank.elements.length,
      placement: blank.placement,
    }))
    .sort((left, right) => right.createdAt - left.createdAt)
  return { items }
}

/**
 * Create one empty sheet.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {unknown} body - `{ title }` from the browser.
 * @returns {Promise<Blank>} the new blank.
 */
export async function createBlank(libraryDir, book, code, body) {
  if (!isSegment(book) || !CODE.test(code)) throw new Error('书或章不合法')
  const record = await readBlanks(libraryDir, book, code)
  if (record.blanks.length >= MAX_BLANKS) {
    const error = /** @type {Error & { code?: string }} */ (new Error(`每章最多 ${MAX_BLANKS} 张白纸，先删掉几张再新建`))
    error.code = 'blanks-full'
    throw error
  }
  const source = /** @type {Record<string, unknown>} */ (body !== null && typeof body === 'object' ? body : {})
  const title = typeof source.title === 'string' ? source.title.trim().slice(0, MAX_TITLE) : ''
  const now = Date.now()
  const suffix = Math.random().toString(36).slice(2, 8)
  const blank = {
    id: `b-${now.toString(36)}-${suffix}`,
    title,
    createdAt: now,
    updatedAt: now,
    size: { ...BLANK_SIZE },
    view: viewOf(source.view),
    elements: [],
    placement: placementOf(source.placement),
  }
  record.blanks.unshift(blank)
  await persist(libraryDir, book, code, record.blanks)
  return blank
}

/**
 * Replace one sheet's marks.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {unknown} body - `{ id, title?, elements }` from the browser.
 * @returns {Promise<Blank>} what was stored.
 */
export async function saveBlank(libraryDir, book, code, body) {
  if (!isSegment(book) || !CODE.test(code)) throw new Error('书或章不合法')
  const source = /** @type {Record<string, unknown>} */ (body !== null && typeof body === 'object' ? body : {})
  const id = typeof source.id === 'string' ? source.id : ''
  const record = await readBlanks(libraryDir, book, code)
  const index = record.blanks.findIndex(blank => blank.id === id)
  if (index < 0) {
    const error = /** @type {Error & { code?: string }} */ (new Error('这张白纸不存在或已删除'))
    error.code = 'blank-not-found'
    throw error
  }
  const current = record.blanks[index]
  const title = typeof source.title === 'string' ? source.title.trim().slice(0, MAX_TITLE) : current.title
  const stored = {
    ...current,
    title,
    updatedAt: Date.now(),
    elements: Object.prototype.hasOwnProperty.call(source, 'elements')
      ? sanitizeElements(source.elements)
      : current.elements,
    view: Object.prototype.hasOwnProperty.call(source, 'view')
      ? viewOf(source.view)
      : current.view,
    placement: Object.prototype.hasOwnProperty.call(source, 'placement')
      ? placementOf(source.placement)
      : current.placement,
  }
  record.blanks[index] = stored
  await persist(libraryDir, book, code, record.blanks)
  return stored
}

/**
 * Delete one sheet.
 * @param {string} libraryDir - library root.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {string} id - blank id.
 * @returns {Promise<{ deleted: boolean }>} whether a sheet was removed.
 */
export async function deleteBlank(libraryDir, book, code, id) {
  if (!isSegment(book) || !CODE.test(code)) throw new Error('书或章不合法')
  if (typeof id !== 'string' || !ID.test(id)) {
    const error = /** @type {Error & { code?: string }} */ (new Error('白纸 id 不合法'))
    error.code = 'blank-not-found'
    throw error
  }
  const record = await readBlanks(libraryDir, book, code)
  const kept = record.blanks.filter(blank => blank.id !== id)
  if (kept.length === record.blanks.length) {
    const error = /** @type {Error & { code?: string }} */ (new Error('这张白纸不存在或已删除'))
    error.code = 'blank-not-found'
    throw error
  }
  await persist(libraryDir, book, code, kept)
  return { deleted: true }
}
