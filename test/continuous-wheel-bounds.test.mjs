/**
 * Continuous PDF wheel bounds: the wheel stops at real pages; blank writing
 * pads remain reachable only by the hand tool's pointer drag.
 *
 *   node test/continuous-wheel-bounds.test.mjs
 */
import { readFileSync } from 'node:fs'
import { clampContinuousWheelScroll } from '../src/client/features/reader/view.js'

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

const root = new URL('../', import.meta.url)
const source = readFileSync(new URL('src/client/features/reader/view.js', root), 'utf8')
const side = readFileSync(new URL('src/client/features/reader/side.js', root), 'utf8')
const autohide = readFileSync(new URL('src/client/app/chrome-autohide.js', root), 'utf8')

ok('in-range wheel scrolling is left to the browser',
  clampContinuousWheelScroll(500, 80, 1, 200, 900) === null
  && clampContinuousWheelScroll(200, 1, 1, 200, 900) === null
  && clampContinuousWheelScroll(900, -1, 1, 200, 900) === null)
ok('wheel-up stops at the first real page, not the top writing pad',
  clampContinuousWheelScroll(230, -50, 1, 200, 900) === 200
  && clampContinuousWheelScroll(200, -100, 1, 200, 900) === 200)
ok('wheel-down stops at the last real page, not the bottom writing pad',
  clampContinuousWheelScroll(880, 80, 1, 200, 900) === 900
  && clampContinuousWheelScroll(900, 120, 1, 200, 900) === 900)
ok('line and page wheel modes convert through the supplied unit',
  clampContinuousWheelScroll(230, -3, 16, 200, 900) === 200
  && clampContinuousWheelScroll(500, 10, 16, 200, 900) === null
  && clampContinuousWheelScroll(500, 30, 16, 200, 900) === 900)
ok('the continuous wheel listener measures both pads and cancels only an out-of-range wheel',
  source.includes("if (props.mode !== 'continuous'")
  && source.includes("const column = node.querySelector('.md-reader-continuous')")
  && source.includes("first.classList.contains('md-reader-plane-pad')")
  && source.includes("last.classList.contains('md-reader-plane-pad')")
  && source.includes('const min = topPad > 0 ? topPad : 0')
  && source.includes('const max = Math.max(min, node.scrollHeight - bottomPad - node.clientHeight)')
  && source.includes('const target = clampContinuousWheelScroll(node.scrollTop, deltaY, unit, min, max)')
  && source.includes('if (target === null) return')
  && source.includes('event.preventDefault()')
  && source.includes('node.scrollTop = target')
  && source.includes("addEventListener('wheel', onWheel, { passive: false })"))
ok('hand drag keeps writing scrollTop directly so it can enter the blank pads',
  source.includes('node.scrollLeft = scrollDrag.current.left - (event.clientX - scrollDrag.current.start[0])')
  && source.includes('node.scrollTop = scrollDrag.current.top - (event.clientY - scrollDrag.current.start[1])')
  && side.includes('scrollGrab: mode === \'continuous\' && tool === \'hand\''))
ok('chrome top detection uses the same continuous content top rather than raw padded scrollTop',
  autohide.includes('const stageTopInset = region => {')
  && autohide.includes("region.querySelector('.md-reader-continuous')")
  && autohide.includes('scrollTop: Math.max(0, region.scrollTop - stageTopInset(region))')
  && autohide.includes('const top = Math.max(0, rawTop - stageTopInset(region))'))

console.log(`\n${checks} checks`)
if (failures > 0) process.exit(1)
console.log('continuous wheel bounds ok')
