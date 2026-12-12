/**
 * The sketch-path cache: `sketchPaths` carries its own Map, so the first rough
 * shape must never read an undefined cache. Guards the P1 where the map was
 * declared only in comments and the callable had no `.cache` property.
 *
 * usage: node test/ink-rough-cache.test.mjs
 * exit: 0 = the cache is initialised and reused, 1 = a regression
 */
import { sketchPaths, setRoughLib } from '../src/client/features/ink/marks.js'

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

ok('the cache exists before any shape', sketchPaths.cache instanceof Map)
ok('a zero-roughness shape returns null', sketchPaths({ shape: 'rect' }, 0) === null)
ok('without rough.js every shape stays clean', sketchPaths({ shape: 'rect' }, 0.5) === null)

const paths = [{ d: 'M0 0 L1 1', stroke: '#000', strokeWidth: 2 }]
setRoughLib({
  generator: () => ({
    rectangle: () => ({ drawable: true }),
    toPaths: () => paths,
  }),
})

const entry = { shape: 'rect', x: 0, y: 0, w: 1, h: 1 }
const first = sketchPaths(entry, 0.5)
ok('a rough shape returns the generator paths', first === paths)
ok('the result is cached on the function', sketchPaths.cache.has(entry))
ok('a repeated read with the same roughness reuses the cache', sketchPaths(entry, 0.5) === first)
ok('a different roughness replaces the cached paths', sketchPaths(entry, 1) === paths)

setRoughLib(null)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`INK ROUGH CACHE FAILED (${failures})`)
  process.exit(1)
}
console.log('ink rough cache ok')
