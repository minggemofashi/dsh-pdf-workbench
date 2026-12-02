/**
 * The figure-type registry (Phase 4 of docs/REFACTOR-PLAN-2026-12.md).
 *
 * Runs with plain Node, no Typst and no rendering:
 *
 *   node test/figure-types.test.mjs
 *
 * `figure_render` accepts five types today. The registry is the one place that
 * says so; this file checks that the validator in `src/spec.js` agrees with it
 * in both directions, so a new type cannot be half-added (renderer without a
 * validation branch, or a validation branch without a tool row).
 */
import { readFileSync } from 'node:fs'

import { normalizeSpec } from '../packages/math-figure/src/spec.js'
import { FIGURE_TYPE_LABELS, FIGURE_TYPE_UNION, FIGURE_TYPES, figureType } from '../packages/math-figure/src/types.js'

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

/** One minimal spec the validator accepts, per registered type. */
const SPECS = {
  geometry: { v: 1, type: 'geometry', elements: [{ kind: 'point', at: [0, 0] }] },
  diagram: { v: 1, type: 'diagram', nodes: [{ id: 'A', at: [0, 0] }] },
  plot: { v: 1, type: 'plot', x: [-1, 1], functions: [{ expr: 'x' }] },
  polar: { v: 1, type: 'polar', functions: [{ expr: '1 + cos(t)' }] },
  parametric: { v: 1, type: 'parametric', functions: [{ x: 'cos(t)', y: 'sin(t)' }] },
}

const types = FIGURE_TYPES.map(item => item.type)
const labels = FIGURE_TYPES.map(item => item.label)

ok('the registry is a frozen, non-empty list',
  Array.isArray(FIGURE_TYPES) && FIGURE_TYPES.length > 0
  && Object.isFrozen(FIGURE_TYPES) && FIGURE_TYPES.every(Object.isFrozen))
ok('types are unique', new Set(types).size === types.length, types)
ok('labels are unique and non-empty', new Set(labels).size === labels.length && labels.every(label => label !== ''), labels)
ok('every row has a drawing function', FIGURE_TYPES.every(item => typeof item.draw === 'function'))
ok('figureType finds each row', types.every(type => figureType(type)?.type === type))
ok('figureType returns null for an unknown type', figureType('chart') === null)
ok('the label list matches the registry', FIGURE_TYPE_LABELS === labels.join(' / '), FIGURE_TYPE_LABELS)
ok('the type union matches the registry',
  FIGURE_TYPE_UNION === types.map(type => JSON.stringify(type)).join(' | '), FIGURE_TYPE_UNION)

// Both directions: what the registry lists is exactly what the validator takes.
for (const type of types) {
  const spec = SPECS[type]
  ok(`spec.js accepts a minimal ${type} spec`, spec !== undefined)
  if (spec === undefined) continue
  let normalized = null
  try {
    normalized = normalizeSpec(spec)
  } catch (error) {
    ok(`spec.js accepts a minimal ${type} spec`, false, String(error.message).slice(0, 120))
    continue
  }
  ok(`spec.js accepts a minimal ${type} spec`, normalized.type === type, normalized.type)
  ok(`the ${type} spec draws with the registered renderer`,
    typeof figureType(normalized.type)?.draw === 'function')
}

const foreign = ['chart', 'heatmap', 'tree', 'graph', '']
for (const type of foreign) {
  let accepted = true
  try {
    normalizeSpec({ v: 1, type })
  } catch {
    accepted = false
  }
  ok(`spec.js refuses the unregistered type "${type}"`, accepted === false)
}

// The tool advertises the registry, so a half-added type would show up as a
// description that no longer names it.
const indexSource = readFileSync(new URL('../packages/math-figure/index.js', import.meta.url), 'utf8')
ok('the tool description is built from the registry',
  indexSource.includes('${FIGURE_TYPE_LABELS}') && indexSource.includes('${FIGURE_TYPE_UNION}'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`FIGURE TYPES FAILED (${failures})`)
  process.exit(1)
}
console.log('figure types ok')
