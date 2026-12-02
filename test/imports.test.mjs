/**
 * Import-graph guard: the browser half and the Host half must stay acyclic.
 *
 * A cycle builds fine (esbuild tolerates it) and only fails at run time as
 * `Cannot access 'X' before initialization`, so this is the only gate that can
 * see it before the user does.
 *
 * usage: node test/imports.test.mjs
 * exit: 0 = acyclic and the detector works, 1 = a cycle (or a dead detector)
 * @module dsh-pdf-workbench/test/imports
 */
import { findCycles, findImportCycles } from '../scripts/check-imports.mjs'

const results = []
const check = (name, ok) => results.push([ok, name])

const { files, graph, cycles } = findImportCycles()
check(`scanned ${files.length} modules`, files.length > 100)
check('import graph has edges', [...graph.values()].some(list => list.length > 0))
check('no import cycles', cycles.length === 0)
for (const cycle of cycles.slice(0, 5)) {
  console.log(`  cycle: ${cycle.map(file => file.split(/[\\/]/u).slice(-2).join('/')).join(' → ')}`)
}

// Negative control: a synthetic A → B → A must be reported.
const fake = new Map([
  ['a', ['b']],
  ['b', ['c']],
  ['c', ['a']],
])
const detected = findCycles(fake)
check('detector reports a synthetic cycle', detected.length === 1 && detected[0].length === 3)

// Negative control: a diamond is not a cycle.
const diamond = new Map([
  ['a', ['b', 'c']],
  ['b', ['d']],
  ['c', ['d']],
  ['d', []],
])
check('detector ignores a diamond', findCycles(diamond).length === 0)

const failed = results.filter(([ok]) => !ok)
for (const [ok, name] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`)
if (failed.length > 0) {
  console.log(`${failed.length} failure(s)`)
  process.exitCode = 1
} else {
  console.log('IMPORT GRAPH OK')
}
