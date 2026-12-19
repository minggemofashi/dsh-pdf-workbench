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
const start = source.indexOf('// Scroll mode: the page indicator follows')
const end = source.indexOf('const commitPage', start)
const scrollEffect = start >= 0 && end > start ? source.slice(start, end) : ''

ok('the continuous page-reporting effect reads the stage ref and returns when the stage is not mounted yet',
  scrollEffect.includes("const stage = props.stageRef.current")
  && scrollEffect.includes('if (stage === null || stage === undefined) return undefined'))
ok('the continuous page-reporting effect re-subscribes when reader.phase reaches ready',
  scrollEffect.includes('}, [reader.mode, reader.page, reader.phase, props.stageRef])'),
  scrollEffect.slice(-240))
ok('the scroll report still publishes only a different page',
  scrollEffect.includes('if (chosen !== null && chosen !== reader.page) props.onVisible(chosen)'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`READER CONTINUOUS SCROLL FAILED (${failures})`)
  process.exit(1)
}
console.log('reader continuous scroll ok')
