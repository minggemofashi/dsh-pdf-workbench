/**
 * The bootstrap view decision (T-20261201-T8).
 *
 *   node test/bootstrap-view.test.mjs
 *
 * `viewAfterBootstrap` decides which screen a `/pdfdesk/bootstrap` response
 * opens. The regression it pins: an **empty** library used to force the library
 * list (`books.length === 0 → 'libraries'`), so a freshly added empty library
 * could be selected but never opened — and its import button was unreachable.
 * Only a missing active library may fall back to the list.
 */
const React = {
  createElement: () => null,
  useState: value => [value, () => {}],
  useEffect() {},
  useCallback: fn => fn,
  useMemo: fn => fn(),
  useRef: value => ({ current: value }),
  useLayoutEffect() {},
  useContext: () => false,
  createContext: () => ({ Provider: null, Consumer: null }),
  forwardRef: render => render,
  memo: component => component,
  Fragment: null,
  version: '18.0.0',
}
globalThis.require = name => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
}

const { viewAfterBootstrap } = await import(new URL('../src/client/features/artifacts/panel.js', import.meta.url).href)

let checks = 0
let failures = 0
function ok(name, actual, expected) {
  checks += 1
  if (actual === expected) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
}

ok('an empty library opens the shelf when asked for it',
  viewAfterBootstrap({ hasLibrary: true, forced: 'shelf', stored: 'libraries', work: null }), 'shelf')
ok('an empty library opens the shelf on a fresh entry',
  viewAfterBootstrap({ hasLibrary: true }), 'shelf')
ok('a missing library still opens the library list',
  viewAfterBootstrap({ hasLibrary: false, stored: 'shelf' }), 'libraries')
ok('the memory view wins over the stored one',
  viewAfterBootstrap({ hasLibrary: true, stored: 'shelf', work: { view: 'libraries' } }), 'libraries')
ok('a stored libraries view is kept',
  viewAfterBootstrap({ hasLibrary: true, stored: 'libraries' }), 'libraries')
ok('a forced library-list view wins',
  viewAfterBootstrap({ hasLibrary: true, forced: 'libraries', work: { view: 'shelf' } }), 'libraries')
ok('a known stored book reopens',
  viewAfterBootstrap({ hasLibrary: true, stored: 'book', known: true }), 'book')
ok('a stored book that no longer exists falls back to the shelf',
  viewAfterBootstrap({ hasLibrary: true, stored: 'book', known: false }), 'shelf')
ok('a known book in memory reopens',
  viewAfterBootstrap({ hasLibrary: true, work: { view: 'book' }, known: true }), 'book')
ok('a book in memory that no longer exists falls back to the shelf',
  viewAfterBootstrap({ hasLibrary: true, work: { view: 'book' }, known: false }), 'shelf')

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`BOOTSTRAP VIEW FAILED (${failures})`)
  process.exit(1)
}
console.log('bootstrap view ok')
