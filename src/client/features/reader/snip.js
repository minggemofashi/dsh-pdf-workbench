/**
 * Copy one normalized region of a rendered PDF page as a compact image.
 *
 * The reader owns the pointer gesture and the clipboard hand-off; this module
 * is the pure bridge between a normalized page rectangle and a `data:` URL the
 * blank sheet can paste. Only the selection-sized canvas is created: pdf.js is
 * asked for a viewport offset onto the clip, so a full page is never rasterized
 * just to crop it. Nothing is written to disk and no annotation/question store
 * is involved.
 *
 * @module dsh-pdf-workbench/client/features/reader/snip
 */

/** Smallest normalized width/height of a copied region; smaller drags are clicks. */
const SNIP_MIN_SIDE = 0.02

/** Comparison slack so a rectangle drawn exactly at the minimum (0.22 - 0.2) is not lost to float noise. */
const SNIP_EPSILON = 1e-9

/** Target long side of the copied image, in pixels. */
const SNIP_MAX_SIDE = 1400

/**
 * Guard against absurd upscales on tiny regions. At the minimum region size a
 * normal page still reaches the 1400px target; this only stops pathological
 * pages from asking pdf.js to rasterize at thousands of times their size.
 */
const SNIP_MAX_SCALE = 256

/** Longest `data:` URL the blank image store accepts (4,000,000 characters). */
const SNIP_MAX_CHARS = 4_000_000

/** Default compression: lossy WebP, then JPEG, then a smaller fallback JPEG. */
const SNIP_WEBP_QUALITY = 0.9
const SNIP_JPEG_QUALITY = 0.82
const SNIP_JPEG_FALLBACK_QUALITY = 0.72

/**
 * One error with a stable code, so the reader can tell a failed render from an
 * encoding failure or a region that was only a click.
 * @param {string} code - machine-readable error code.
 * @param {string} message - human-readable explanation.
 * @returns {Error & { code: string }} the error.
 */
function snipError(code, message) {
  const error = /** @type {Error & { code: string }} */ (new Error(message))
  error.code = code
  return error
}

/**
 * Clamp one number into `min..max`, falling back when unreadable.
 * @param {unknown} value - proposed value.
 * @param {number} min - lower bound.
 * @param {number} max - upper bound.
 * @param {number} fallback - value when unreadable.
 * @returns {number} the clamped number.
 */
function clampNumber(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, number))
}

/**
 * Normalize a pointer drag into a page-fraction rectangle.
 *
 * Both points are clamped into the page, the smaller coordinate comes first, and
 * a drag below {@link SNIP_MIN_SIDE} on either axis is treated as a click: the
 * caller gets `null` and should not create a mark or copy anything.
 *
 * @param {number} x0 - first pointer x as a 0..1 page fraction.
 * @param {number} y0 - first pointer y as a 0..1 page fraction.
 * @param {number} x1 - second pointer x as a 0..1 page fraction.
 * @param {number} y1 - second pointer y as a 0..1 page fraction.
 * @returns {{ x: number, y: number, w: number, h: number } | null} the normalized rectangle, or null for a click/short drag.
 */
function snipRectOf(x0, y0, x1, y1) {
  const points = [Number(x0), Number(y0), Number(x1), Number(y1)]
  if (points.some(value => !Number.isFinite(value))) return null
  const ax = Math.min(1, Math.max(0, points[0]))
  const ay = Math.min(1, Math.max(0, points[1]))
  const bx = Math.min(1, Math.max(0, points[2]))
  const by = Math.min(1, Math.max(0, points[3]))
  const x = Math.min(ax, bx)
  const y = Math.min(ay, by)
  const w = Math.abs(bx - ax)
  const h = Math.abs(by - ay)
  if (w < SNIP_MIN_SIDE - SNIP_EPSILON || h < SNIP_MIN_SIDE - SNIP_EPSILON) return null
  return { x, y, w, h }
}

/**
 * Whether a `toDataURL` answer is a WebP or JPEG data URL (not the PNG fallback
 * some engines return when asked for WebP).
 * @param {unknown} url - the value from `toDataURL`.
 * @returns {boolean} true when the URL is a supported raster data URL.
 */
function isSnipDataUrl(url) {
  return typeof url === 'string' && /^data:image\/(?:webp|jpeg|jpg);base64,/u.test(url)
}

/**
 * Create the default browser canvas.
 * @param {number} width - canvas width in pixels.
 * @param {number} height - canvas height in pixels.
 * @returns {HTMLCanvasElement} the canvas, sized.
 */
function defaultCreateCanvas(width, height) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    throw snipError('snip-canvas-unavailable', 'canvas is not available in this environment')
  }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

/**
 * Create and size one canvas through the injected factory (or the browser).
 * @param {number} width - canvas width in pixels.
 * @param {number} height - canvas height in pixels.
 * @param {Function} createCanvas - factory `(width, height) => canvas`.
 * @returns {HTMLCanvasElement} the sized canvas.
 */
function makeCanvas(width, height, createCanvas) {
  let canvas
  try {
    canvas = createCanvas(width, height)
  } catch (error) {
    if (error !== null && typeof error === 'object' && typeof error.code === 'string' && error.code.startsWith('snip-')) throw error
    throw snipError('snip-canvas-unavailable', String(error && error.message ? error.message : error))
  }
  if (canvas === null || typeof canvas !== 'object') {
    throw snipError('snip-canvas-unavailable', 'canvas factory returned no canvas')
  }
  canvas.width = width
  canvas.height = height
  return canvas
}

/**
 * Read a 2D context from a canvas.
 * @param {HTMLCanvasElement} canvas - the target canvas.
 * @returns {CanvasRenderingContext2D} the context.
 */
function contextOf(canvas) {
  if (typeof canvas.getContext !== 'function') {
    throw snipError('snip-canvas-unavailable', 'canvas has no 2D context')
  }
  let context
  try {
    context = canvas.getContext('2d')
  } catch (error) {
    throw snipError('snip-canvas-unavailable', String(error && error.message ? error.message : error))
  }
  if (context === null || context === undefined || typeof context !== 'object') {
    throw snipError('snip-canvas-unavailable', 'canvas 2D context is unavailable')
  }
  return context
}

/**
 * Paint the white paper every copied region sits on, before pdf.js draws it.
 * @param {CanvasRenderingContext2D} context - the crop's 2D context.
 * @param {number} width - canvas width.
 * @param {number} height - canvas height.
 * @returns {void}
 */
function paintWhite(context, width, height) {
  if (typeof context.fillRect !== 'function') {
    throw snipError('snip-render-failed', 'canvas cannot be filled')
  }
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
}

/**
 * Copy the already-rendered crop onto a smaller white canvas, used only when an
 * encoded data URL is still over the cap.
 * @param {HTMLCanvasElement} source - the rendered crop.
 * @param {number} factor - size multiplier, below 1.
 * @param {Function} createCanvas - canvas factory.
 * @returns {HTMLCanvasElement} the shrunk canvas.
 */
function shrinkCanvas(source, factor, createCanvas) {
  const width = Math.max(1, Math.round(Number(source.width) * factor))
  const height = Math.max(1, Math.round(Number(source.height) * factor))
  const canvas = makeCanvas(width, height, createCanvas)
  const context = contextOf(canvas)
  paintWhite(context, width, height)
  if (typeof context.drawImage !== 'function') {
    throw snipError('snip-canvas-unavailable', 'canvas cannot scale the crop')
  }
  context.drawImage(source, 0, 0, width, height)
  return canvas
}

/**
 * Encode the rendered crop as WebP (preferred) or JPEG, retrying lower
 * qualities and finally a smaller canvas until the data URL fits the cap.
 * @param {HTMLCanvasElement} canvas - the rendered crop (white background).
 * @param {object} options - resolved encoding options.
 * @param {Function} createCanvas - canvas factory for the fallback shrink.
 * @returns {{ src: string, width: number, height: number }} the encoded crop.
 */
function encodeSnip(canvas, options, createCanvas) {
  const maxChars = Math.min(SNIP_MAX_CHARS, clampNumber(options.maxChars, 1, SNIP_MAX_CHARS, SNIP_MAX_CHARS))
  const firstType = options.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp'
  const firstQuality = clampNumber(
    options.quality,
    0,
    1,
    firstType === 'image/webp' ? SNIP_WEBP_QUALITY : SNIP_JPEG_QUALITY,
  )
  const jpegQuality = clampNumber(options.jpegQuality, 0, 1, SNIP_JPEG_QUALITY)
  const formats = firstType === 'image/webp'
    ? [
      { type: 'image/webp', quality: firstQuality },
      { type: 'image/jpeg', quality: jpegQuality },
      { type: 'image/jpeg', quality: SNIP_JPEG_FALLBACK_QUALITY },
    ]
    : [
      { type: 'image/jpeg', quality: firstQuality },
      { type: 'image/jpeg', quality: SNIP_JPEG_FALLBACK_QUALITY },
    ]
  let current = canvas
  let sawDataUrl = false
  for (let round = 0; round < 8; round += 1) {
    for (const format of formats) {
      let url
      try {
        url = typeof current.toDataURL === 'function' ? current.toDataURL(format.type, format.quality) : ''
      } catch {
        url = ''
      }
      if (!isSnipDataUrl(url)) continue
      sawDataUrl = true
      if (url.length <= maxChars) {
        return { src: url, width: Number(current.width) || 0, height: Number(current.height) || 0 }
      }
    }
      const longSide = Math.max(Number(current.width) || 0, Number(current.height) || 0)
      if (longSide <= 240) break
    current = shrinkCanvas(current, 0.75, createCanvas)
  }
  const failure = sawDataUrl
    ? snipError('snip-too-large', `the copied region is larger than ${maxChars} characters`)
    : snipError('snip-encode-failed', 'the copied region could not be encoded as WebP or JPEG')
  throw failure
}

/**
 * Crop one normalized PDF region into a white-backed WebP/JPEG data URL.
 *
 * Only one selection-sized canvas is created and rendered: the page's base
 * viewport gives the page box, the scale targets a ~1400px long side, and the
 * viewport is offset onto the clip so pdf.js never paints a full-page bitmap.
 *
 * @param {object} doc - the loaded pdf.js document (`getPage`).
 * @param {number} pageNumber - 1-based PDF page number.
 * @param {{ x: number, y: number, w: number, h: number }} rect - normalized page fractions.
 * @param {{ maxSide?: number, maxScale?: number, maxChars?: number, type?: 'image/webp' | 'image/jpeg', quality?: number, jpegQuality?: number, createCanvas?: (width: number, height: number) => HTMLCanvasElement }} [options] - optional crop/encode overrides; `createCanvas` is the Node-test injection point.
 * @returns {Promise<{ src: string, width: number, height: number, page: number, rect: { x: number, y: number, w: number, h: number } }>} the copied region.
 */
async function cropPdfSnip(doc, pageNumber, rect, options = {}) {
  const settings = options !== null && typeof options === 'object' ? options : {}
  if (doc === null || typeof doc !== 'object' || typeof doc.getPage !== 'function') {
    throw snipError('snip-bad-doc', 'the PDF document is unavailable')
  }
  const pageNo = Number(pageNumber)
  if (!Number.isInteger(pageNo) || pageNo < 1) {
    throw snipError('snip-bad-page', 'the PDF page number is invalid')
  }
  const totalPages = doc.numPages === null || doc.numPages === undefined ? NaN : Number(doc.numPages)
  if (Number.isFinite(totalPages) && pageNo > totalPages) {
    throw snipError('snip-bad-page', `the PDF has only ${doc.numPages} page(s)`)
  }
  if (rect === null || typeof rect !== 'object') {
    throw snipError('snip-bad-rect', 'the copied rectangle is missing')
  }
  const x = Number(rect.x)
  const y = Number(rect.y)
  const w = Number(rect.w)
  const h = Number(rect.h)
  if (![x, y, w, h].every(Number.isFinite)) {
    throw snipError('snip-bad-rect', 'the copied rectangle is not numeric')
  }
  const normalized = snipRectOf(x, y, x + w, y + h)
  if (normalized === null) {
    throw snipError('snip-bad-rect', 'the copied rectangle is empty or too small')
  }
  let page
  try {
    page = await doc.getPage(pageNo)
  } catch (error) {
    throw snipError('snip-render-failed', `could not open page ${pageNo}: ${String(error && error.message ? error.message : error)}`)
  }
  if (page === null || typeof page !== 'object'
    || typeof page.getViewport !== 'function' || typeof page.render !== 'function') {
    throw snipError('snip-render-failed', 'the PDF page cannot be rendered')
  }
  let base
  try {
    base = page.getViewport({ scale: 1 })
  } catch (error) {
    throw snipError('snip-render-failed', `could not measure page ${pageNo}: ${String(error && error.message ? error.message : error)}`)
  }
  const baseWidth = Number(base !== null && base !== undefined ? base.width : NaN)
  const baseHeight = Number(base !== null && base !== undefined ? base.height : NaN)
  if (!(baseWidth > 0) || !(baseHeight > 0)) {
    throw snipError('snip-render-failed', 'the PDF page has no measurable size')
  }
  const clipWidth = normalized.w * baseWidth
  const clipHeight = normalized.h * baseHeight
  const naturalLong = Math.max(clipWidth, clipHeight)
  if (!(naturalLong > 0)) throw snipError('snip-render-failed', 'the copied rectangle has no area')
  const maxSide = Math.round(clampNumber(settings.maxSide, 64, 4096, SNIP_MAX_SIDE))
  const maxScale = clampNumber(settings.maxScale, 1, 1024, SNIP_MAX_SCALE)
  const scale = Math.min(maxScale, maxSide / naturalLong)
  const width = Math.max(1, Math.round(clipWidth * scale))
  const height = Math.max(1, Math.round(clipHeight * scale))
  const createCanvas = typeof settings.createCanvas === 'function' ? settings.createCanvas : defaultCreateCanvas
  const canvas = makeCanvas(width, height, createCanvas)
  const context = contextOf(canvas)
  // A selection can start slightly outside the page (the annotation plane is
  // wider); the offsets are taken from the clamped rect, so only the clipped
  // pixels land on the canvas.
  const offsetX = -normalized.x * baseWidth * scale
  const offsetY = -normalized.y * baseHeight * scale
  let viewport
  try {
    viewport = page.getViewport({ scale, offsetX, offsetY })
  } catch (error) {
    throw snipError('snip-render-failed', `could not set up the copied viewport: ${String(error && error.message ? error.message : error)}`)
  }
  if (viewport === null || viewport === undefined || typeof viewport !== 'object') {
    throw snipError('snip-render-failed', 'the copied viewport is unavailable')
  }
  paintWhite(context, width, height)
  try {
    const task = page.render({ canvas, canvasContext: context, viewport, background: '#ffffff' })
    if (task !== null && task !== undefined) {
      if (task.promise !== null && task.promise !== undefined) await task.promise
      else if (typeof task.then === 'function') await task
    }
  } catch (error) {
    if (error !== null && typeof error === 'object' && typeof error.code === 'string' && error.code.startsWith('snip-')) throw error
    throw snipError('snip-render-failed', `could not render page ${pageNo}: ${String(error && error.message ? error.message : error)}`)
  }
  const encoded = encodeSnip(canvas, settings, createCanvas)
  return {
    src: encoded.src,
    width: encoded.width,
    height: encoded.height,
    page: pageNo,
    rect: normalized,
  }
}

export {
  SNIP_MIN_SIDE,
  SNIP_MAX_SIDE,
  SNIP_MAX_SCALE,
  SNIP_MAX_CHARS,
  snipRectOf,
  cropPdfSnip,
}
