/**
 * Polar and parametric curves: validation, sampling, clipping and framing.
 *
 *   node test/figure-plot.test.mjs
 *
 * `plot` itself is covered by the shipped samples; this file pins what T7 added
 * (r = f(t) and (x(t), y(t))) — the parts that are easy to get subtly wrong:
 * the allowed variable, the default parameter range, equal aspect for circles,
 * clipping of curves that leave the window, and legend/style plumbing.
 */
import { normalizeSpec } from '../packages/math-figure/src/spec.js'
import { renderParametric, renderPolar } from '../packages/math-figure/src/plot.js'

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

/** `<path d="…">` payloads, in drawing order. */
function paths(svg) {
  return [...svg.matchAll(/<path d="([^"]+)"/gu)].map(match => match[1])
}

/** Every M/L coordinate of a path, in SVG pixels. */
function pointsOf(d) {
  return [...d.matchAll(/[ML] (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/gu)]
    .map(match => ({ x: Number(match[1]), y: Number(match[2]) }))
}

/** Bounding box of points. */
function bbox(points) {
  const xs = points.map(point => point.x)
  const ys = points.map(point => point.y)
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

/** Whether validation rejects the spec with a message containing `fragment`. */
function rejected(spec, fragment) {
  try {
    normalizeSpec(spec)
  } catch (error) {
    return error.message.includes(fragment)
  }
  return false
}

/* --------------------------------------------------------------- validation -- */
const polar = normalizeSpec({ v: 1, type: 'polar', functions: [{ expr: '1 + cos(t)' }] })
ok('polar defaults θ to one full turn', polar.type === 'polar' && Math.abs(polar.theta[0]) < 1e-9 && Math.abs(polar.theta[1] - 2 * Math.PI) < 1e-9, polar.theta)
ok('polar defaults grid on and 720 samples', polar.grid === true && polar.samples === 720)

const parametric = normalizeSpec({ v: 1, type: 'parametric', functions: [{ x: 'cos(t)', y: 'sin(t)' }] })
ok('parametric defaults t to one full turn', parametric.type === 'parametric' && Math.abs(parametric.t[1] - 2 * Math.PI) < 1e-9, parametric.t)

const custom = normalizeSpec({ v: 1, type: 'polar', theta: [0, 3.14], functions: [{ expr: 'theta', label: 'r = θ' }] })
ok('polar keeps an explicit θ range', custom.theta[0] === 0 && custom.theta[1] === 3.14, custom.theta)
ok('a polar curve may use θ or theta', custom.functions[0].expr === 'theta')

ok('polar rejects the plot variable x', rejected({ v: 1, type: 'polar', functions: [{ expr: 'x' }] }, '变量只有 t、theta'))
ok('parametric rejects the plot variable x', rejected({ v: 1, type: 'parametric', functions: [{ x: 'x', y: 'sin(t)' }] }, '变量只有 t'))
ok('polar needs at least one curve', rejected({ v: 1, type: 'polar', functions: [] }, 'polar.functions 至少需要一个函数'))
ok('parametric needs x and y', rejected({ v: 1, type: 'parametric', functions: [{ x: 'cos(t)' }] }, 'parametric.functions[0].y'))
ok('unknown fields are rejected', rejected({ v: 1, type: 'polar', functions: [{ expr: 't' }], kind: 'rose' }, '不接受字段'))
ok('a reversed θ range is rejected', rejected({ v: 1, type: 'polar', theta: [2, 1], functions: [{ expr: 't' }] }, '最大值必须大于最小值'))
ok('samples must stay in range', rejected({ v: 1, type: 'polar', samples: 10, functions: [{ expr: 't' }] }, 'polar.samples 必须是'))
ok('at most four curves', rejected({ v: 1, type: 'parametric', functions: [1, 2, 3, 4, 5].map(() => ({ x: 't', y: 't' })) }, '最多 4 条曲线'))
ok('an invalid colour is rejected', rejected({ v: 1, type: 'polar', functions: [{ expr: 't', color: 'red' }] }, '#rrggbb'))
ok('grid must be boolean', rejected({ v: 1, type: 'polar', grid: 'yes', functions: [{ expr: 't' }] }, 'grid 必须是 true/false'))

/* ---------------------------------------------------------------- rendering -- */
const circle = renderPolar(normalizeSpec({ v: 1, type: 'polar', width: 460, height: 340, functions: [{ expr: '1', label: 'r = 1' }] }))
const circlePaths = paths(circle.svg)
ok('a polar circle draws one path', circlePaths.length === 1, circlePaths.length)
ok('the drawing has no NaN or Infinity', !/NaN|Infinity/u.test(circle.svg))
const circlePoints = pointsOf(circlePaths[0])
const circleBox = bbox(circlePoints)
ok('a circle keeps a 1:1 aspect on an unequal canvas', Math.abs(circleBox.width / circleBox.height - 1) < 0.01, circleBox)
const first = circlePoints[0]
const last = circlePoints[circlePoints.length - 1]
ok('one full turn closes the curve', Math.hypot(first.x - last.x, first.y - last.y) < 0.5, { first, last })
ok('the label becomes the legend', circle.svg.includes('r = 1'))

const pinned = renderPolar(normalizeSpec({ v: 1, type: 'polar', width: 460, height: 340, x: [-2, 2], y: [-2, 2], functions: [{ expr: '1' }] }))
// Explicit ranges are honoured per axis (no equalizing): x uses plotWidth
// 460−48−18 = 394 for 4 units → 98.5 px/unit; y uses 340−18−34 = 288 → 72.
const pinnedBox = bbox(pointsOf(paths(pinned.svg)[0]))
ok('an explicit window pins each axis scale',
  Math.abs(pinnedBox.width - 197) < 1 && Math.abs(pinnedBox.height - 144) < 1, pinnedBox)

const lissajous = renderParametric(normalizeSpec({ v: 1, type: 'parametric', width: 460, height: 340, functions: [{ x: 'sin(3*t)', y: 'sin(2*t)', label: 'Lissajous' }] }))
ok('a parametric curve draws a path', paths(lissajous.svg).length === 1)
ok('a parametric curve has no NaN or Infinity', !/NaN|Infinity/u.test(lissajous.svg))
ok('the parametric legend is drawn', lissajous.svg.includes('Lissajous'))

const styled = renderParametric(normalizeSpec({ v: 1, type: 'parametric', width: 460, height: 340, functions: [{ x: 't', y: 't', style: 'dashed', color: '#b03a48', label: '斜线' }] }))
ok('style and colour reach the SVG', styled.svg.includes('stroke-dasharray="6 4"') && styled.svg.includes('#b03a48'))

const clipped = renderParametric(normalizeSpec({ v: 1, type: 'parametric', width: 460, height: 340, t: [0, 1], x: [0, 1], y: [-1, 1], functions: [{ x: 't', y: '100*t' }] }))
const clippedPoints = pointsOf(paths(clipped.svg)[0] ?? '')
ok('a curve leaving the window is clipped, not dropped', clippedPoints.length > 2, clippedPoints.length)
ok('clipped points stay inside the frame',
  clippedPoints.every(point => point.x >= 47 && point.x <= 443 && point.y >= 17 && point.y <= 307),
  clippedPoints.slice(-3))

const empty = renderPolar(normalizeSpec({ v: 1, type: 'polar', functions: [{ expr: '0' }] }))
ok('a degenerate curve still renders', empty.svg.includes('</svg>') && !/NaN|Infinity/u.test(empty.svg))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`FIGURE PLOT FAILED (${failures})`)
  process.exit(1)
}
console.log('figure plot ok')
