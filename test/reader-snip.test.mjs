/**
 * Reader region-copy helper: normalized rectangle and selection-sized crop.
 *
 *   node test/reader-snip.test.mjs
 *
 * The white sheet's paste path trusts this crop's shape: one selection-sized
 * canvas, a white background, WebP/JPEG encoding and a data URL inside the
 * 4,000,000-character image cap. Fake pdf.js/canvas objects keep the checks
 * pure Node; the real pdf.js viewport/render path is a browser hand-test item.
 */
import {
  SNIP_MAX_CHARS,
  SNIP_MAX_SIDE,
  SNIP_MIN_SIDE,
  cropPdfSnip,
  snipRectOf,
} from '../src/client/features/reader/snip.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/** Exact-value comparison (JSON), for rectangles and small records. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/** Approximate rectangle comparison (page fractions carry float noise). */
function sameRect(name, actual, expected, epsilon = 1e-9) {
  ok(name,
    actual !== null && actual !== undefined
    && ['x', 'y', 'w', 'h'].every(key => Math.abs(Number(actual[key]) - Number(expected[key])) <= epsilon),
    { actual, expected })
}

/** Await a promise and return the thrown error, or null when it resolved. */
async function failure(promise) {
  try {
    await promise
    return null
  } catch (error) {
    return error
  }
}

/* -------------------------------------------------- rectangle normalization -- */

sameRect('a drag normalizes into a positive rectangle',
  snipRectOf(0.8, 0.7, 0.2, 0.3), { x: 0.2, y: 0.3, w: 0.6, h: 0.4 })
sameRect('coordinates outside the page clamp to its box',
  snipRectOf(-1, 2, 0.5, 0.5), { x: 0, y: 0.5, w: 0.5, h: 0.5 })
sameRect('a full-page drag keeps the whole page',
  snipRectOf(0, 0, 1, 1), { x: 0, y: 0, w: 1, h: 1 })
ok('a drag below the minimum on either axis is a click, not a copy',
  snipRectOf(0.5, 0.5, 0.51, 0.51) === null
  && snipRectOf(0.5, 0.5, 0.6, 0.51) === null
  && snipRectOf(0.5, 0.5, 0.51, 0.6) === null)
ok('the minimum size itself is accepted',
  snipRectOf(0.1, 0.1, 0.1 + SNIP_MIN_SIDE, 0.1 + SNIP_MIN_SIDE) !== null
  && SNIP_MIN_SIDE === 0.02)
ok('unreadable points produce no rectangle',
  snipRectOf(Number.NaN, 0, 0.5, 0.5) === null
  && snipRectOf(0, 0, Number.POSITIVE_INFINITY, 0.5) === null
  && snipRectOf(undefined, 0, 1, 1) === null)

/* --------------------------------------------------------- fake pdf.js -- */

/** A 2D context that records the white fill and any downscale draw. */
function fakeContext(canvas) {
  return {
    canvas,
    fillStyle: '',
    fillRectCalls: [],
    drawImageCalls: [],
    fillRect(x, y, width, height) {
      this.fillRectCalls.push({ x, y, width, height, fillStyle: this.fillStyle })
    },
    drawImage(source, x, y, width, height) {
      this.drawImageCalls.push({ source, x, y, width, height })
    },
  }
}

/**
 * One fake canvas factory. `toDataURL` can decide the URL from the canvas
 * dimensions/type, which is how the fallback and shrink paths are exercised.
 */
function fakeCanvasFactory(toDataURL) {
  const canvases = []
  const calls = []
  const createCanvas = (width, height) => {
    const canvas = {
      width,
      height,
      context: null,
      getContext(kind) {
        if (kind !== '2d') return null
        if (this.context === null) this.context = fakeContext(this)
        return this.context
      },
      toDataURL(type, quality) {
        calls.push({ type, quality, width: this.width, height: this.height })
        return toDataURL(this, type, quality)
      },
    }
    canvases.push(canvas)
    return canvas
  }
  return { canvases, calls, createCanvas }
}

/** One fake page/doc pair recording the viewport, render args and page calls. */
function fakeDoc(options = {}) {
  const base = options.base ?? { width: 600, height: 800 }
  const calls = { pages: [], viewports: [], renders: [] }
  const page = {
    getViewport(args) {
      calls.viewports.push({ ...args })
      if (options.viewportThrows === true) throw new Error('viewport failed')
      const scale = Number(args.scale) || 1
      return {
        width: base.width * scale,
        height: base.height * scale,
        scale,
        offsetX: args.offsetX ?? 0,
        offsetY: args.offsetY ?? 0,
      }
    },
    render(args) {
      calls.renders.push({
        canvas: args.canvas,
        canvasContext: args.canvasContext,
        viewport: args.viewport,
        background: args.background,
        opsBefore: args.canvasContext !== undefined && Array.isArray(args.canvasContext.fillRectCalls)
          ? args.canvasContext.fillRectCalls.length
          : 0,
      })
      if (options.renderThrows === true) throw new Error('render failed')
      return options.renderRejects === true
        ? { promise: Promise.reject(new Error('render rejected')) }
        : { promise: Promise.resolve() }
    },
  }
  const doc = {
    numPages: options.numPages ?? 10,
    async getPage(number) {
      calls.pages.push(number)
      if (options.getPageThrows === true) throw new Error('cannot open page')
      if (options.missingPage === true) return null
      return page
    },
  }
  return { doc, calls, base }
}

/* ------------------------------------------------------------ normal crop -- */

const DEFAULT_PNG = 'data:image/webp;base64,AAAA'
{
  const fake = fakeDoc()
  const factory = fakeCanvasFactory(() => DEFAULT_PNG)
  const result = await cropPdfSnip(fake.doc, 4, { x: 0.1, y: 0.2, w: 0.3, h: 0.2 }, { createCanvas: factory.createCanvas })
  const scale = SNIP_MAX_SIDE / (0.3 * 600)
  const expectedWidth = Math.round(0.3 * 600 * scale)
  const expectedHeight = Math.round(0.2 * 800 * scale)
  same('a crop returns only src/width/height/page/rect', Object.keys(result).sort(),
    ['height', 'page', 'rect', 'src', 'width'])
  ok('the returned long side targets 1400px', Math.max(result.width, result.height) === SNIP_MAX_SIDE, result)
  ok('the crop keeps the selection aspect ratio', result.width === expectedWidth && result.height === expectedHeight, result)
  same('the returned page is the 1-based PDF page', result.page, 4)
  sameRect('the returned rect is the normalized selection',
    result.rect, { x: 0.1, y: 0.2, w: 0.3, h: 0.2 })
  ok('the returned source is a WebP data URL', result.src === DEFAULT_PNG)
  ok('only a selection-sized canvas is created (not the full page)',
    factory.canvases.length === 1
    && factory.canvases[0].width === result.width
    && factory.canvases[0].height === result.height
    && factory.canvases[0].width < fake.base.width * scale,
    { canvas: factory.canvases[0] && { w: factory.canvases[0].width, h: factory.canvases[0].height }, fullW: fake.base.width * scale })
  same('the base viewport is measured at scale 1', fake.calls.viewports[0], { scale: 1 })
  const scaled = fake.calls.viewports[1]
  ok('the render viewport is scaled and offset onto the clip',
    Math.abs(scaled.scale - scale) < 1e-12
    && Math.abs(scaled.offsetX - (-0.1 * 600 * scale)) < 1e-9
    && Math.abs(scaled.offsetY - (-0.2 * 800 * scale)) < 1e-9,
    scaled)
  const render = fake.calls.renders[0]
  ok('pdf.js renders into the same crop canvas with a white background',
    render.canvas === factory.canvases[0]
    && render.canvasContext === factory.canvases[0].context
    && render.background === '#ffffff'
    && render.opsBefore === 1,
    { canvas: render.canvas !== undefined, background: render.background, opsBefore: render.opsBefore })
  const fill = factory.canvases[0].context.fillRectCalls[0]
  ok('the crop canvas is filled white before drawing',
    fill !== undefined && fill.fillStyle === '#ffffff' && fill.x === 0 && fill.y === 0
    && fill.width === result.width && fill.height === result.height,
    fill)
  ok('WebP is requested with the default quality',
    factory.calls[0].type === 'image/webp' && factory.calls[0].quality === 0.9,
    factory.calls[0])
  ok('the crop data URL stays within the image cap',
    result.src.length <= SNIP_MAX_CHARS && SNIP_MAX_CHARS === 4_000_000)
}

{
  // The smallest accepted drag on a normal page still reaches the 1400px
  // long-side target instead of coming out as a blurry thumbnail.
  const fake = fakeDoc()
  const factory = fakeCanvasFactory(() => 'data:image/webp;base64,AAAA')
  const result = await cropPdfSnip(fake.doc, 1, {
    x: 0.2, y: 0.2, w: SNIP_MIN_SIDE, h: SNIP_MIN_SIDE,
  }, { createCanvas: factory.createCanvas })
  ok('a minimum-sized region still targets the long side',
    Math.max(result.width, result.height) === SNIP_MAX_SIDE, result)
}

/* ---------------------------------------------------------- clamp / offset -- */

{
  const fake = fakeDoc()
  const factory = fakeCanvasFactory(() => 'data:image/jpeg;base64,AAAA')
  const result = await cropPdfSnip(fake.doc, 1, { x: -0.2, y: 0.8, w: 0.4, h: 0.4 }, {
    createCanvas: factory.createCanvas,
    type: 'image/jpeg',
  })
  sameRect('a selection beyond the page is clamped before cropping',
    result.rect, { x: 0, y: 0.8, w: 0.2, h: 0.2 })
  const scale = SNIP_MAX_SIDE / (0.2 * 800)
  ok('the clamped region still targets the long side',
    Math.max(result.width, result.height) === SNIP_MAX_SIDE && result.height === SNIP_MAX_SIDE,
    result)
  const scaled = fake.calls.viewports[1]
  ok('the viewport offsets use the clamped rectangle',
    Math.abs(scaled.offsetX) < 1e-9
    && Math.abs(scaled.offsetY - (-0.8 * 800 * scale)) < 1e-9,
    scaled)
  ok('an explicit JPEG request uses JPEG', factory.calls[0].type === 'image/jpeg', factory.calls[0])
  ok('a custom maxSide is honoured',
    (await (async () => {
      const f = fakeCanvasFactory(() => 'data:image/webp;base64,AAAA')
      const out = await cropPdfSnip(fakeDoc().doc, 1, { x: 0.1, y: 0.2, w: 0.3, h: 0.2 }, { maxSide: 700, createCanvas: f.createCanvas })
      return Math.max(out.width, out.height) === 700
    })()))
}

/* ------------------------------------------------------------ encoding fallback -- */

{
  const fake = fakeDoc()
  const factory = fakeCanvasFactory((canvas, type) => (
    type === 'image/webp'
      ? `data:image/webp;base64,${'A'.repeat(120)}`
      : 'data:image/jpeg;base64,AAAA'
  ))
  const result = await cropPdfSnip(fake.doc, 1, { x: 0.1, y: 0.2, w: 0.3, h: 0.2 }, {
    maxChars: 100,
    createCanvas: factory.createCanvas,
  })
  ok('an oversized WebP falls back to JPEG under the cap',
    result.src === 'data:image/jpeg;base64,AAAA' && result.src.length <= 100, result)
  const types = factory.calls.map(call => call.type)
  ok('the fallback tries WebP first and then JPEG',
    types[0] === 'image/webp' && types.includes('image/jpeg'), types)
  ok('a WebP-unsupported engine returning PNG falls to JPEG',
    (await (async () => {
      const f = fakeCanvasFactory((canvas, type) => (
        type === 'image/webp' ? 'data:image/png;base64,AAAA' : 'data:image/jpeg;base64,AAAA'
      ))
      const out = await cropPdfSnip(fakeDoc().doc, 1, { x: 0.1, y: 0.2, w: 0.3, h: 0.2 }, { createCanvas: f.createCanvas })
      return out.src === 'data:image/jpeg;base64,AAAA'
    })()))
  ok('a PNG-only engine is rejected rather than stored',
    (await (async () => {
      const f = fakeCanvasFactory(() => 'data:image/png;base64,AAAA')
      const error = await failure(cropPdfSnip(fakeDoc().doc, 1, { x: 0.1, y: 0.2, w: 0.3, h: 0.2 }, { createCanvas: f.createCanvas }))
      return error !== null && error.code === 'snip-encode-failed'
    })()))
}

/* --------------------------------------------------------------- shrinking -- */

{
  const fake = fakeDoc()
  const factory = fakeCanvasFactory(canvas => {
    const prefix = 'data:image/jpeg;base64,'
    return `${prefix}${'A'.repeat(canvas.width)}`
  })
  const result = await cropPdfSnip(fake.doc, 1, { x: 0.1, y: 0.2, w: 0.3, h: 0.2 }, {
    maxChars: 650,
    type: 'image/jpeg',
    createCanvas: factory.createCanvas,
  })
  ok('a crop over the cap is shrunk and re-encoded under the cap',
    result.src.length <= 650 && result.width < SNIP_MAX_SIDE && result.width > 0,
    { width: result.width, height: result.height, length: result.src.length })
  ok('shrinking creates a second smaller white canvas and a smaller image',
    factory.canvases.length > 1
    && factory.canvases[1].width < factory.canvases[0].width
    && factory.canvases[1].context.drawImageCalls.length === 1
    && factory.canvases[1].context.fillRectCalls[0].fillStyle === '#ffffff',
    { canvases: factory.canvases.map(canvas => ({ w: canvas.width, h: canvas.height })) })
  ok('shrinking preserves the selection aspect ratio',
    Math.abs((result.width / result.height) - (0.3 * 600) / (0.2 * 800)) < 0.01,
    { width: result.width, height: result.height })
  ok('a crop that cannot fit even after shrinking fails with snip-too-large',
    (await (async () => {
      const f = fakeCanvasFactory(() => `data:image/jpeg;base64,${'A'.repeat(2000)}`)
      const error = await failure(cropPdfSnip(fakeDoc().doc, 1, { x: 0.1, y: 0.2, w: 0.3, h: 0.2 }, {
        maxChars: 500,
        type: 'image/jpeg',
        createCanvas: f.createCanvas,
      }))
      return error !== null && error.code === 'snip-too-large'
    })()))
}

/* ------------------------------------------------------------------ errors -- */

{
  const fake = fakeDoc()
  const errorOf = async (promise) => {
    const error = await failure(promise)
    return error === null ? null : error.code
  }
  ok('an unavailable document is rejected', await errorOf(cropPdfSnip(null, 1, { x: 0, y: 0, w: 0.5, h: 0.5 })) === 'snip-bad-doc')
  ok('a zero/non-integer page is rejected',
    await errorOf(cropPdfSnip(fake.doc, 0, { x: 0, y: 0, w: 0.5, h: 0.5 })) === 'snip-bad-page'
    && await errorOf(cropPdfSnip(fake.doc, 1.5, { x: 0, y: 0, w: 0.5, h: 0.5 })) === 'snip-bad-page')
  ok('a page past the end of the document is rejected',
    await errorOf(cropPdfSnip(fake.doc, 11, { x: 0, y: 0, w: 0.5, h: 0.5 })) === 'snip-bad-page')
  ok('a missing or tiny rect is rejected without asking pdf.js',
    await errorOf(cropPdfSnip(fake.doc, 1, null)) === 'snip-bad-rect'
    && await errorOf(cropPdfSnip(fake.doc, 1, { x: 0.5, y: 0.5, w: 0.005, h: 0.005 })) === 'snip-bad-rect'
    && fake.calls.pages.length === 0)
  ok('a page that cannot be opened fails as a render error',
    await errorOf(cropPdfSnip(fakeDoc({ getPageThrows: true }).doc, 1, { x: 0, y: 0, w: 0.5, h: 0.5 })) === 'snip-render-failed')
  ok('a page without the render API fails as a render error',
    await errorOf(cropPdfSnip(fakeDoc({ missingPage: true }).doc, 1, { x: 0, y: 0, w: 0.5, h: 0.5 })) === 'snip-render-failed')
  ok('an unmeasurable page fails as a render error',
    await errorOf(cropPdfSnip(fakeDoc({ base: { width: 0, height: 800 } }).doc, 1, { x: 0, y: 0, w: 0.5, h: 0.5 })) === 'snip-render-failed')
  ok('a throwing render fails as a render error',
    await errorOf(cropPdfSnip(fakeDoc({ renderThrows: true }).doc, 1, { x: 0, y: 0, w: 0.5, h: 0.5 }, { createCanvas: fakeCanvasFactory(() => 'data:image/webp;base64,AAAA').createCanvas })) === 'snip-render-failed')
  ok('a rejecting render task fails as a render error',
    await errorOf(cropPdfSnip(fakeDoc({ renderRejects: true }).doc, 1, { x: 0, y: 0, w: 0.5, h: 0.5 }, { createCanvas: fakeCanvasFactory(() => 'data:image/webp;base64,AAAA').createCanvas })) === 'snip-render-failed')
  ok('a throwing viewport fails as a render error',
    await errorOf(cropPdfSnip(fakeDoc({ viewportThrows: true }).doc, 1, { x: 0, y: 0, w: 0.5, h: 0.5 }, { createCanvas: fakeCanvasFactory(() => 'data:image/webp;base64,AAAA').createCanvas })) === 'snip-render-failed')
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`READER SNIP FAILED (${failures})`)
  process.exit(1)
}
console.log('reader snip ok')
