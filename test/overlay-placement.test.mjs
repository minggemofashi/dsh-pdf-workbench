/**
 * Overlay text placement: a lone formula uses the typesetter's ink box.
 *
 *   node test/overlay-placement.test.mjs
 *
 * Serre page 4 has a formula and its `（g 为 G 的阶）` parenthetical on the same
 * printed line. The formula's line box spans 74 % of the page but its ink is
 * only 23 %; positioning it with the line box covered the parenthetical and
 * pushed the next paragraph around. A text block still needs the line box so it
 * can wrap.
 */
import { overlayBlockPlacement, overlayMathOnly } from '../src/client/features/reader/overlay.js'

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

ok('a lone inline formula is math-only', overlayMathOnly('$p^0 = \\frac{1}{g}\\sum_{t\\in G}\\rho_t p\\rho_t^{-1}$'))
ok('a lone display formula is math-only', overlayMathOnly('$$\\rho_s p^0 \\rho_s^{-1} = p^0$$'))
ok('a formula with prose is not math-only', !overlayMathOnly('$p \\cdot x = x$，且 $p^0 x = x$。'))
ok('a chapter/header line is not math-only', !overlayMathOnly('第 1 章：表示与特征标'))

const formula = {
  id: 'b-0004-06',
  md: '$p^0 = \\frac{1}{g}\\sum_{t\\in G}\\rho_t \\cdot p \\cdot \\rho_t^{-1}$',
  box: [0.244, 0.341, 0.741, 0.041],
  dst: [0.244, 0.329, 0.228, 0.037],
}
const fallback = { left: 24.4, top: 341, width: 74.1 }
const placed = overlayBlockPlacement(formula, fallback)
ok('the formula is placed by its ink box', Math.abs(placed.left - 24.4) < 0.01
  && Math.abs(placed.width - 22.8) < 0.01 && Math.abs(placed.top - 341) < 0.01, placed)

const parenthetical = {
  id: 'b-0004-07',
  md: '（$g$ 为 $G$ 的阶）。',
  box: [0.479, 0.339, 0.506, 0.034],
  dst: [0.467, 0.332, 0.176, 0.027],
}
const parentheticalPlaced = overlayBlockPlacement(parenthetical, { left: 47.9, top: 339, width: 50.6 })
ok('a text parenthetical keeps its line box', parentheticalPlaced.left === 47.9
  && parentheticalPlaced.width === 50.6 && parentheticalPlaced.top === 339, parentheticalPlaced)
ok('the formula no longer spans the parenthetical', placed.left + placed.width <= parentheticalPlaced.left + 0.6,
  { formulaRight: placed.left + placed.width, parentheticalLeft: parentheticalPlaced.left })

const text = {
  id: 'b-0004-08',
  md: '因为 $p$ 将 $V$ 映入 $W$，且 $\\rho_t$ 保持 $W$。',
  box: [0.133, 0.373, 0.852, 0.051],
  dst: [0.133, 0.367, 0.83, 0.046],
}
const textPlaced = overlayBlockPlacement(text, { left: 13.3, top: 373, width: 85.2 }, 1000)
ok('a prose block still wraps in the line box', textPlaced.left === 13.3 && textPlaced.width === 85.2, textPlaced)

const noDst = { ...formula, dst: null }
const noDstPlaced = overlayBlockPlacement(noDst, fallback, 1000)
ok('a missing ink box falls back to the line box', JSON.stringify(noDstPlaced) === JSON.stringify(fallback), noDstPlaced)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`OVERLAY PLACEMENT FAILED (${failures})`)
  process.exit(1)
}
console.log('overlay placement ok')
