/**
 * Continuous-mode page reporting must survive the loading -> ready transition.
 *
 *   node test/reader-continuous-scroll.test.mjs
 *
 * The reading stage only exists after the PDF has loaded. A chapter that
 * reopens straight into continuous mode (the mode is remembered globally)
 * keeps the same `mode` and `page` while `phase` becomes `ready`. If the
 * scroll-reporting effect does not depend on `phase`, its first run sees no
 * stage, returns without subscribing, and the toolbar page number never moves.
 */
import { readFileSync } from 'node:fs'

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

const source = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
const sideSource = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
const start = source.indexOf('// Scroll mode: the page indicator follows')
const end = source.indexOf('const commitPage', start)
const scrollEffect = start >= 0 && end > start ? source.slice(start, end) : ''
const jump = source.slice(source.indexOf('const scrollToPage = useCallback(page => {'), start)

ok('the continuous page-reporting effect reads the stage ref and returns when the stage is not mounted yet',
  scrollEffect.includes("const stage = props.stageRef.current")
  && scrollEffect.includes('if (stage === null || stage === undefined) return undefined'))
ok('the continuous page-reporting effect re-subscribes when reader.phase reaches ready',
  scrollEffect.includes('}, [reader.mode, reader.page, reader.phase, props.stageRef, takeOverContinuousScroll])'),
  scrollEffect.slice(-240))
ok('the scroll report still publishes only a different page',
  scrollEffect.includes('if (chosen !== null && chosen !== reader.page) props.onVisible(chosen)'))
ok('a report arriving during a jump or mode switch is deferred, not discarded, so a single early wheel is not lost',
  /if \(switchingMode\.current \|\| Date\.now\(\) < jumpingUntil\.current\) \{\s+timer = window\.setTimeout\(readVisible, 80\)\s+return\s+\}/u.test(scrollEffect))
ok('a real wheel/touch/pointer gesture cancels pending jump retries and ends suppression',
  scrollEffect.includes("stage.addEventListener('wheel', takeOverContinuousScroll")
  && /const takeOverContinuousScroll = useCallback\(\(\) => \{[\s\S]{0,500}clearScrollJumpTimers\(\)[\s\S]{0,500}jumpingUntil\.current = 0[\s\S]{0,160}switchingMode\.current = false/u.test(source))
ok('every delayed jump is tracked and cleared before a new jump or on unmount',
  jump.includes('clearScrollJumpTimers()')
  && jump.includes('scrollJumpTimers.current.push(window.setTimeout(jump, delay))')
  && /useEffect\(\(\) => \(\) => \{ clearScrollJumpTimers\(\) \}, \[clearScrollJumpTimers\]\)/u.test(source))
ok('the right preview defers a scroll observation during its jump instead of returning without a retry',
  /if \(jumping\.current\) \{\s+visibleTimer\.current = window\.setTimeout\(readVisible, 80\)\s+return\s+\}/u.test(sideSource))
ok('the right preview also lets wheel/touch/pointer cancel tracked jump timers',
  sideSource.includes("scrollport.addEventListener('wheel', takeOverSideScroll")
  && /const takeOverSideScroll = useCallback\(\(\) => \{[\s\S]{0,160}clearJumpTimers\(\)[\s\S]{0,160}jumping\.current = false/u.test(sideSource)
  && sideSource.includes('jumpTimers.current.push(window.setTimeout(jumpTo, delay))'))
ok('the split-pane scroll subscription re-runs after the deferred scroller mounts (doc/baseWidth), not only on phase',
  sideSource.includes('}, [mode, phase, bookId, code, doc, baseWidth, takeOverSideScroll])')
  && /The stage is rendered only\s*\n\s*\/\/ after `doc` and `baseWidth` exist/u.test(sideSource))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`READER CONTINUOUS SCROLL FAILED (${failures})`)
  process.exit(1)
}
console.log('reader continuous scroll ok')
