/**
 * A PDF replacement must not clear the visible canvas before pdf.js finishes
 * painting. The visible bitmap stays on screen while an off-screen canvas
 * renders, then the two are swapped in one task.
 *
 *   node test/paint-buffer.test.mjs
 */
import { paintPageCanvas } from '../src/client/features/reader/page.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const previousWindow = globalThis.window
const previousDocument = globalThis.document
try {
  const state = { created: 0, renderContext: null, drawn: null, cleared: 0, transforms: 0, cancelled: 0, targetClearedAtRender: null }
  const fakeContext = canvas => ({
    canvas,
    setTransform() { state.transforms += 1 },
    clearRect() { state.cleared += 1 },
    drawImage(source) { state.drawn = source },
  })
  globalThis.window = { devicePixelRatio: 1 }
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') throw new Error('unexpected element ' + tag)
      state.created += 1
      const canvas = { width: 0, height: 0, style: {}, getContext: () => fakeContext(canvas) }
      return canvas
    },
  }
  const target = {
    width: 1,
    height: 1,
    style: { width: '1px', height: '1px' },
    getContext: () => fakeContext(target),
  }
  let release
  const page = {
    getViewport: () => ({ width: 600, height: 800 }),
    render(options) {
      state.renderContext = options.canvasContext
      state.targetClearedAtRender = [target.width, target.height, target.style.width, target.style.height]
      return {
        promise: new Promise(resolve => { release = resolve }),
        cancel() { state.cancelled += 1 },
      }
    },
  }
  const task = paintPageCanvas(page, target, 1)
  ok('the replacement paints into an off-screen canvas, not the visible one',
    state.created === 1 && state.renderContext.canvas !== target, state.created)
  ok('the visible canvas keeps its old bitmap and size while pdf.js is rendering',
    target.width === 1 && target.height === 1 && target.style.width === '1px'
    && state.targetClearedAtRender.join('|') === '1|1|1px|1px',
    state.targetClearedAtRender)
  release()
  await task.promise
  ok('the completed buffer replaces the visible canvas in one task',
    target.width === 1200 && target.height === 1600 && target.style.width === '600px' && target.style.height === '800px'
    && state.drawn === state.renderContext.canvas && state.cleared === 1 && state.transforms === 1,
    { target: [target.width, target.height, target.style.width, target.style.height], drawn: state.drawn === state.renderContext.canvas, cleared: state.cleared, transforms: state.transforms })

  let rejected
  const cancelled = paintPageCanvas({
    getViewport: () => ({ width: 100, height: 100 }),
    render() {
      return { promise: Promise.reject(new Error('cancelled')), cancel() { state.cancelled += 1 } }
    },
  }, target, 1)
  try {
    await cancelled.promise
  } catch {
    rejected = true
  }
  cancelled.cancel()
  ok('a cancelled render leaves the visible bitmap untouched and forwards cancel',
    rejected === true && state.cancelled === 1 && target.width === 1200 && target.height === 1600,
    { rejected, cancelled: state.cancelled, target: [target.width, target.height] })
} finally {
  if (previousWindow === undefined) delete globalThis.window
  else globalThis.window = previousWindow
  if (previousDocument === undefined) delete globalThis.document
  else globalThis.document = previousDocument
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`PAINT BUFFER FAILED (${failures})`)
  process.exit(1)
}
console.log('paint buffer ok')
