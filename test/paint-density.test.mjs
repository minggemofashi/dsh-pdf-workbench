/**
 * PDF canvas density (P2 2.3 follow-up): a page shown small is painted denser
 * than the screen so a split pane stops looking blurry next to DOM text.
 *
 *   node test/paint-density.test.mjs
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/paint-density
 */
import { paintDensity } from '../src/client/features/reader/page.js'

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

/* ------------------------------------------------------- small pages -- */
ok('a small page on a 100% display is painted at 2x',
  paintDensity(0.9, 1, 600, 850) === 2, paintDensity(0.9, 1, 600, 850))
ok('a small page on a 125% display is painted at 2x',
  paintDensity(1.2, 1.25, 700, 980) === 2, paintDensity(1.2, 1.25, 700, 980))
ok('a hidpi display keeps 2x', paintDensity(0.8, 2, 500, 700) === 2, paintDensity(0.8, 2, 500, 700))
ok('the supersample switch sits at 1.25',
  paintDensity(1.24, 1, 600, 850) === 2 && paintDensity(1.25, 1, 600, 850) === 1, true)

/* ------------------------------------------------------ normal pages -- */
ok('a normal page on a 100% display stays at 1x', paintDensity(2, 1, 1200, 1600) === 1, paintDensity(2, 1, 1200, 1600))
ok('a normal page keeps a 150% display density', paintDensity(2, 1.5, 1200, 1600) === 1.5, paintDensity(2, 1.5, 1200, 1600))
ok('the native density is clamped to 2', paintDensity(2, 3, 1200, 1600) === 2, paintDensity(2, 3, 1200, 1600))

/* ------------------------------------------------------- the 8000 cap -- */
ok('a page that would exceed the cap falls back to the screen density',
  paintDensity(1, 1, 5000, 6000) === 1, paintDensity(1, 1, 5000, 6000))
ok('a page that still exceeds the cap falls back to 1x',
  paintDensity(1, 1.5, 6000, 6000) === 1, paintDensity(1, 1.5, 6000, 6000))
ok('a page inside the cap keeps the supersample',
  paintDensity(1, 1, 3000, 3900) === 2, paintDensity(1, 1, 3000, 3900))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`PAINT DENSITY FAILED (${failures})`)
  process.exit(1)
}
console.log('paint density ok')
