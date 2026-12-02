/**
 * Browser-half module guard (Phase 2.2).
 *
 *   node test/client-modules.test.mjs
 *
 * The split made `src/client` an ESM tree, and that introduced a failure the
 * existing guards cannot see: a module using a name that lives in another
 * module without importing it. ESM turns that into a free variable, esbuild
 * leaves it alone, `node --check` only parses, and nothing fails until the code
 * runs — which is exactly how `SHELF_TOP_PREFIX is not defined` (view.js) and
 * `React is not defined` (kit.js) shipped.
 *
 * Two checks:
 *   1. static — no cross-module free variables (`scripts/check-client-modules.mjs`);
 *   2. runtime — bundle a probe that calls the extracted functions and assert
 *      they run, so a missing import of a *called* function is caught here.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildClient } from '../scripts/build-client.mjs'
import { findUndeclared } from '../scripts/check-client-modules.mjs'
import { clientFiles } from '../scripts/client-source.mjs'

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

/* ---------------------------------------------------------------- static -- */
const files = clientFiles().map(path => ({ path, text: readFileSync(path, 'utf8') }))
const findings = findUndeclared(files)
ok('no module uses a name it did not import', findings.length === 0, findings.slice(0, 5))
ok('the checker sees the split tree', files.length > 5, files.length)
const negative = findUndeclared([
  { path: '/tree/owner.js', text: 'const SHARED_KEY = 1\n' },
  { path: '/tree/user.js', text: 'function go() { return SHARED_KEY + 1 }\n' },
  { path: '/tree/react.js', text: 'const node = React.createElement\n' },
])
ok('the checker catches a missing cross-module import', negative.some(item => item.name === 'SHARED_KEY'), negative)
ok('the checker catches a missing React import', negative.some(item => item.name === 'React'), negative)

/* --------------------------------------------------------------- runtime -- */
// The probe exercises the extracted shelf logic, including its storage keys.
const work = mkdtempSync(join(tmpdir(), 'pdfdesk-modules-'))
try {
  const probe = join(work, 'probe.js')
  const viewModule = fileURLToPath(new URL('../src/client/features/shelf/view.js', import.meta.url))
  writeFileSync(probe, `import { shelfView, readShelfTop, writeShelfTop, wholeBaseId } from ${JSON.stringify(viewModule)}
const rows = [{ id: 'book-1', title: 'A', chapters: [{ pages: '1-3' }] }]
const view = shelfView({ books: rows, groups: { shelves: [] }, group: null, showWhole: true, showLoose: true, wholeAlways: [], hiddenLabel: 'H' })
writeShelfTop('lib-1', null, view.members.map(item => item.id))
window.__probe = {
  memberIds: view.members.map(item => item.id),
  stored: readShelfTop('lib-1', null),
  base: wholeBaseId('book@ab12'),
}
`)
  const result = await buildClient({ entry: probe, out: join(work, 'probe.bundle.js') })
  const code = readFileSync(result.out, 'utf8')
  const registrations = []
  const store = new Map()
  const fakeWindow = {
    __ModuleLoader__: { load(registration) { registrations.push(registration) } },
    localStorage: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: key => store.delete(key),
    },
  }
  new Function('window', code)(fakeWindow)
  ok('the probe registers once', registrations.length === 1, registrations.length)
  registrations[0].factory(() => { throw new Error('the probe must not require a host module') })
  const probeResult = fakeWindow.__probe
  ok('shelfView runs with the storage keys imported', probeResult !== undefined, probeResult)
  ok('shelfView finds the unfiled book', JSON.stringify(probeResult?.memberIds) === JSON.stringify(['book-1']), probeResult?.memberIds)
  ok('writeShelfTop/readShelfTop round-trip', JSON.stringify(probeResult?.stored) === JSON.stringify(['book-1']), probeResult?.stored)
  ok('wholeBaseId strips the hash suffix', probeResult?.base === 'book', probeResult?.base)
} catch (error) {
  failures += 1
  checks += 1
  console.log(`FAIL  module probe  ${String(error?.message ?? error)}`)
} finally {
  rmSync(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CLIENT MODULES FAILED (${failures})`)
  process.exit(1)
}
console.log('client modules ok')
