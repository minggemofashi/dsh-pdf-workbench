/**
 * The figure types `figure_render` accepts, in one table.
 *
 * Adding a type is one row here plus its renderer and its branch in
 * `src/spec.js`; the tool's description, the label it returns and the fallback
 * drawing all come from this table, so they cannot drift apart.
 *
 * @module math-figure/types
 */
import { renderDiagram } from './diagram.js'
import { renderGeometry } from './geometry.js'
import { renderParametric, renderPlot, renderPolar } from './plot.js'

/**
 * Every figure type, in the order the tool describes them.
 * @type {ReadonlyArray<{ type: string, label: string, draw: Function }>}
 */
export const FIGURE_TYPES = Object.freeze([
  Object.freeze({ type: 'geometry', label: '平面几何', draw: renderGeometry }),
  Object.freeze({ type: 'diagram', label: '交换图', draw: renderDiagram }),
  Object.freeze({ type: 'plot', label: '函数图象', draw: renderPlot }),
  Object.freeze({ type: 'polar', label: '极坐标图象', draw: renderPolar }),
  Object.freeze({ type: 'parametric', label: '参数曲线', draw: renderParametric }),
])

/**
 * The drawing used when a type somehow slipped past validation. Validation
 * rejects unknown types first, so this is only a last resort; the plot renderer
 * is the one that still draws something from the loosest shape.
 */
export const FALLBACK_FIGURE_TYPE = FIGURE_TYPES.find(item => item.type === 'plot') ?? FIGURE_TYPES[0]

/**
 * One registered type, or null.
 * @param {unknown} type - the spec's `type`.
 * @returns {{ type: string, label: string, draw: Function } | null} the row.
 */
export function figureType(type) {
  return FIGURE_TYPES.find(item => item.type === type) ?? null
}

/** The labels, as the tool description lists them (`平面几何 / 交换图 / 函数图象`). */
export const FIGURE_TYPE_LABELS = FIGURE_TYPES.map(item => item.label).join(' / ')

/** The type names, as the tool parameters list them (`"geometry" | "diagram" | "plot"`). */
export const FIGURE_TYPE_UNION = FIGURE_TYPES.map(item => JSON.stringify(item.type)).join(' | ')
