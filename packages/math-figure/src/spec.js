/**
 * Figure spec v1: validation and normalization.
 *
 * The model writes a spec, never drawing code (DEC-0016). Everything that can be
 * checked without drawing is checked here, and every rejection names the exact
 * field: a figure that fails is better than a figure that silently lies.
 *
 * Five types in v1:
 *   - `geometry`: plane geometry from named coordinates and primitives.
 *   - `diagram`: commutative diagram on an integer grid.
 *   - `plot`: one to four functions of x over a shared range.
 *   - `polar`: one to four curves r = f(t) over a θ range (default 0–2π).
 *   - `parametric`: one to four curves (x(t), y(t)) over a t range (default 0–2π).
 *
 * Coordinates are mathematical (y points up); renderers flip the axis. Lengths
 * are in the spec's own units — only ratios matter, the viewport scales.
 *
 * @module math-figure/spec
 */
import { ExpressionError, MAX_EXPRESSION, compileExpression } from './expr.js'

/**
 * A point in spec coordinates; y points up.
 * @typedef {[number, number]} SpecPoint
 */

/**
 * Stroke style a geometry element or curve may ask for.
 * @typedef {'solid' | 'dashed'} LineStyle
 */

/**
 * One normalized geometry element; `kind` selects the fields in use.
 * @typedef {{ kind: 'point', at: SpecPoint, label: string, labelOffset?: SpecPoint }
 *   | { kind: 'segment', from: SpecPoint, to: SpecPoint, label: string, style: LineStyle, labelAt?: SpecPoint }
 *   | { kind: 'circle', center: SpecPoint, r: number, label: string, style: LineStyle, labelOffset?: SpecPoint }
 *   | { kind: 'polygon', points: SpecPoint[], fill: string, style: LineStyle }
 *   | { kind: 'angle', vertex: SpecPoint, from: SpecPoint, to: SpecPoint, right: boolean, label: string }
 *   | { kind: 'text', at: SpecPoint, text: string, size?: number }} GeometryElement
 */

/**
 * Explicit geometry domain, when the spec gives one.
 * @typedef {{ x: SpecPoint, y: SpecPoint }} GeometryDomain
 */

/**
 * Normalized `geometry` spec.
 * @typedef {object} GeometrySpec
 * @property {number} v
 * @property {'geometry'} type
 * @property {number} width
 * @property {number} height
 * @property {GeometryDomain | null} domain
 * @property {GeometryElement[]} elements
 */

/**
 * Normalized diagram node; `at` is a grid column/row.
 * @typedef {object} DiagramNode
 * @property {string} id
 * @property {SpecPoint} at
 * @property {string} label
 * @property {'none' | 'box'} shape
 */

/**
 * Normalized diagram arrow.
 * @typedef {object} DiagramArrow
 * @property {string} from
 * @property {string} to
 * @property {string} label
 * @property {'solid' | 'dashed' | 'hook' | 'twohead'} style
 * @property {'none' | 'left' | 'right'} bend
 * @property {SpecPoint} [labelOffset]
 */

/**
 * Normalized `diagram` spec.
 * @typedef {object} DiagramSpec
 * @property {number} v
 * @property {'diagram'} type
 * @property {number} width
 * @property {number} height
 * @property {DiagramNode[]} nodes
 * @property {DiagramArrow[]} arrows
 */

/**
 * Normalized curve of a `plot` spec.
 * @typedef {object} PlotFunction
 * @property {string} expr
 * @property {string} label
 * @property {LineStyle} style
 * @property {string} [color]
 */

/**
 * Normalized `plot` spec.
 * @typedef {object} PlotSpec
 * @property {number} v
 * @property {'plot'} type
 * @property {number} width
 * @property {number} height
 * @property {SpecPoint} x
 * @property {SpecPoint | null} y
 * @property {boolean} grid
 * @property {number} samples
 * @property {PlotFunction[]} functions
 */

/**
 * Normalized curve of a `polar` spec.
 * @typedef {object} PolarFunction
 * @property {string} expr
 * @property {string} label
 * @property {LineStyle} style
 * @property {string} [color]
 */

/**
 * Normalized `polar` spec.
 * @typedef {object} PolarSpec
 * @property {number} v
 * @property {'polar'} type
 * @property {number} width
 * @property {number} height
 * @property {SpecPoint} theta
 * @property {SpecPoint | null} x
 * @property {SpecPoint | null} y
 * @property {boolean} grid
 * @property {number} samples
 * @property {PolarFunction[]} functions
 */

/**
 * Normalized curve of a `parametric` spec.
 * @typedef {object} ParametricFunction
 * @property {string} x
 * @property {string} y
 * @property {string} label
 * @property {LineStyle} style
 * @property {string} [color]
 */

/**
 * Normalized `parametric` spec.
 * @typedef {object} ParametricSpec
 * @property {number} v
 * @property {'parametric'} type
 * @property {number} width
 * @property {number} height
 * @property {SpecPoint} t
 * @property {SpecPoint | null} x
 * @property {SpecPoint | null} y
 * @property {boolean} grid
 * @property {number} samples
 * @property {ParametricFunction[]} functions
 */

/** @typedef {GeometrySpec | DiagramSpec | PlotSpec | PolarSpec | ParametricSpec} Spec */

/** Accepted spec version. */
export const SPEC_VERSION = 1

/** Hard limits, kept small enough that a bad answer cannot hang the renderer. */
export const MAX_ELEMENTS = 120
export const MAX_NODES = 40
export const MAX_ARROWS = 80
export const MAX_FUNCTIONS = 4
export const MIN_SAMPLES = 200
export const MAX_SAMPLES = 4000
export const MAX_LABEL = 80
export const MAX_GRID = 12
export const MIN_SIZE = 160
export const MAX_SIZE = 1600

/** Default canvas, in SVG units. */
export const DEFAULT_SIZE = { width: 480, height: 320 }

/**
 * A spec that cannot be rendered; `message` is shown to the model verbatim.
 */
export class FigureSpecError extends Error {
  /**
   * @param {string} message - what is wrong and what the accepted shape is.
   */
  constructor(message) {
    super(message)
    this.name = 'FigureSpecError'
    this.code = 'bad_spec'
  }
}

/**
 * @param {string} message - rejection text.
 * @returns {never} always throws.
 */
function fail(message) {
  throw new FigureSpecError(message)
}

/**
 * @param {unknown} value - candidate object.
 * @returns {value is Record<string, unknown>} true for a plain object.
 */
function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Reject keys the type does not know, so a typo cannot silently do nothing.
 * @param {Record<string, unknown>} value - the object to check.
 * @param {readonly string[]} allowed - its allowed keys.
 * @param {string} where - location for the message.
 * @returns {void}
 */
function onlyKeys(value, allowed, where) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      fail(`${where} 不接受字段 “${key}”；可用字段：${allowed.join('、')}`)
    }
  }
}

/**
 * @param {unknown} value - candidate.
 * @param {string} where - location for the message.
 * @returns {string} the trimmed, non-empty string.
 */
function labelOf(value, where) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') fail(`${where} 必须是字符串`)
  const text = value.trim()
  if (text.length > MAX_LABEL) fail(`${where} 太长（${text.length} > ${MAX_LABEL} 字）`)
  return text
}

/**
 * A finite number inside a sane range.
 * @param {unknown} value - candidate.
 * @param {string} where - location for the message.
 * @returns {number} the number.
 */
function numberAt(value, where) {
  const number = typeof value === 'number' ? value : Number.NaN
  if (!Number.isFinite(number)) fail(`${where} 必须是有限数`)
  if (Math.abs(number) > 1e6) fail(`${where} 的绝对值超过 1e6，请缩小坐标系（例如按 0..10 取点）`)
  return number
}

/**
 * @param {unknown} value - candidate `[x, y]`.
 * @param {string} where - location for the message.
 * @returns {SpecPoint} the point.
 */
function pointAt(value, where) {
  if (!Array.isArray(value) || value.length !== 2) fail(`${where} 必须是 [x, y] 两个数`)
  return [numberAt(value[0], `${where}[0]`), numberAt(value[1], `${where}[1]`)]
}

/**
 * @param {unknown} value - candidate size.
 * @param {string} where - location for the message.
 * @param {number} fallback - value when omitted.
 * @returns {number} a width or height.
 */
function sizeAt(value, where, fallback) {
  if (value === undefined) return fallback
  const number = numberAt(value, where)
  if (number < MIN_SIZE || number > MAX_SIZE) {
    fail(`${where} 必须在 ${MIN_SIZE}–${MAX_SIZE} 之间（像素）`)
  }
  return Math.round(number)
}

/**
 * @template {string} T
 * @param {unknown} value - candidate style.
 * @param {readonly T[]} allowed - accepted values.
 * @param {string} where - location for the message.
 * @param {T} fallback - value when omitted.
 * @returns {T} the style.
 */
function styleAt(value, allowed, where, fallback) {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || !allowed.includes(/** @type {T} */ (value))) {
    fail(`${where} 取值必须是 ${allowed.map(item => `“${item}”`).join(' / ')}`)
  }
  return /** @type {T} */ (value)
}

/**
 * @param {unknown} value - candidate colour.
 * @param {string} where - location for the message.
 * @returns {string} `#rrggbb`.
 */
function colorAt(value, where) {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/u.test(value)) {
    fail(`${where} 只能是 #rrggbb 十六进制颜色`)
  }
  return value
}

/**
 * Parse one geometry element.
 * @param {unknown} raw - model input.
 * @param {number} index - position, for messages.
 * @returns {GeometryElement} normalized element.
 */
function geometryElement(raw, index) {
  const where = `geometry.elements[${index}]`
  if (!isObject(raw)) fail(`${where} 必须是对象`)
  const kind = raw.kind
  switch (kind) {
    case 'point': {
      onlyKeys(raw, ['kind', 'at', 'label', 'labelOffset'], where)
      const element = { kind, at: pointAt(raw.at, `${where}.at`), label: labelOf(raw.label, `${where}.label`) }
      if (raw.labelOffset !== undefined) element.labelOffset = pointAt(raw.labelOffset, `${where}.labelOffset`)
      return element
    }
    case 'segment': {
      onlyKeys(raw, ['kind', 'from', 'to', 'label', 'labelAt', 'style'], where)
      const element = {
        kind,
        from: pointAt(raw.from, `${where}.from`),
        to: pointAt(raw.to, `${where}.to`),
        label: labelOf(raw.label, `${where}.label`),
        style: styleAt(raw.style, ['solid', 'dashed'], `${where}.style`, 'solid'),
      }
      if (raw.labelAt !== undefined) element.labelAt = pointAt(raw.labelAt, `${where}.labelAt`)
      return element
    }
    case 'circle': {
      onlyKeys(raw, ['kind', 'center', 'r', 'label', 'labelOffset', 'style'], where)
      const radius = numberAt(raw.r, `${where}.r`)
      if (radius <= 0) fail(`${where}.r 必须大于 0`)
      const element = {
        kind,
        center: pointAt(raw.center, `${where}.center`),
        r: radius,
        label: labelOf(raw.label, `${where}.label`),
        style: styleAt(raw.style, ['solid', 'dashed'], `${where}.style`, 'solid'),
      }
      if (raw.labelOffset !== undefined) element.labelOffset = pointAt(raw.labelOffset, `${where}.labelOffset`)
      return element
    }
    case 'polygon': {
      onlyKeys(raw, ['kind', 'points', 'fill', 'style'], where)
      if (!Array.isArray(raw.points) || raw.points.length < 3 || raw.points.length > 24) {
        fail(`${where}.points 需要 3–24 个 [x, y] 顶点`)
      }
      const fill = raw.fill === undefined ? 'none' : raw.fill
      if (fill !== 'none' && (typeof fill !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(fill))) {
        fail(`${where}.fill 只能是 “none” 或 #rrggbb 十六进制颜色`)
      }
      return {
        kind,
        points: raw.points.map((point, at) => pointAt(point, `${where}.points[${at}]`)),
        fill,
        style: styleAt(raw.style, ['solid', 'dashed'], `${where}.style`, 'solid'),
      }
    }
    case 'angle': {
      onlyKeys(raw, ['kind', 'vertex', 'from', 'to', 'right', 'label'], where)
      if (raw.right !== undefined && typeof raw.right !== 'boolean') fail(`${where}.right 必须是 true/false`)
      return {
        kind,
        vertex: pointAt(raw.vertex, `${where}.vertex`),
        from: pointAt(raw.from, `${where}.from`),
        to: pointAt(raw.to, `${where}.to`),
        right: raw.right === true,
        label: labelOf(raw.label, `${where}.label`),
      }
    }
    case 'text': {
      onlyKeys(raw, ['kind', 'at', 'text', 'size'], where)
      const element = { kind, at: pointAt(raw.at, `${where}.at`), text: labelOf(raw.text, `${where}.text`) }
      if (element.text === '') fail(`${where}.text 不能为空`)
      if (raw.size !== undefined) {
        const size = numberAt(raw.size, `${where}.size`)
        if (size < 8 || size > 48) fail(`${where}.size 必须在 8–48 之间`)
        element.size = size
      }
      return element
    }
    default:
      fail(`${where}.kind 必须是 point / segment / circle / polygon / angle / text，收到 ${JSON.stringify(kind)}`)
  }
}

/**
 * Parse the optional `domain` of a geometry spec.
 * @param {unknown} raw - model input.
 * @returns {GeometryDomain | null} normalized domain.
 */
function domainOf(raw) {
  if (raw === undefined) return null
  if (!isObject(raw)) fail('geometry.domain 必须是 { x: [min, max], y: [min, max] }')
  onlyKeys(raw, ['x', 'y'], 'geometry.domain')
  /**
   * @param {unknown} value - candidate `[min, max]`.
   * @param {string} name - axis name, for messages.
   * @returns {SpecPoint} the ordered range.
   */
  const axis = (value, name) => {
    if (!Array.isArray(value) || value.length !== 2) fail(`geometry.domain.${name} 必须是 [min, max]`)
    const low = numberAt(value[0], `geometry.domain.${name}[0]`)
    const high = numberAt(value[1], `geometry.domain.${name}[1]`)
    if (!(high > low)) fail(`geometry.domain.${name} 的 max 必须大于 min`)
    return [low, high]
  }
  return { x: axis(raw.x, 'x'), y: axis(raw.y, 'y') }
}

/**
 * Parse a geometry spec.
 * @param {Record<string, unknown>} raw - the spec.
 * @returns {GeometrySpec} normalized spec.
 */
function geometrySpec(raw) {
  onlyKeys(raw, ['v', 'type', 'width', 'height', 'domain', 'elements'], 'geometry')
  if (!Array.isArray(raw.elements) || raw.elements.length === 0) {
    fail('geometry.elements 至少需要一个元素')
  }
  if (raw.elements.length > MAX_ELEMENTS) {
    fail(`geometry.elements 最多 ${MAX_ELEMENTS} 个，收到 ${raw.elements.length}`)
  }
  return {
    v: SPEC_VERSION,
    type: 'geometry',
    width: sizeAt(raw.width, 'geometry.width', DEFAULT_SIZE.width),
    height: sizeAt(raw.height, 'geometry.height', DEFAULT_SIZE.height),
    domain: domainOf(raw.domain),
    elements: raw.elements.map(geometryElement),
  }
}

/**
 * Parse one diagram node.
 * @param {unknown} raw - model input.
 * @param {number} index - position, for messages.
 * @returns {DiagramNode} normalized node.
 */
function diagramNode(raw, index) {
  const where = `diagram.nodes[${index}]`
  if (!isObject(raw)) fail(`${where} 必须是对象`)
  onlyKeys(raw, ['id', 'at', 'label', 'shape'], where)
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (id === '') fail(`${where}.id 必须是非空字符串（箭头用它引用）`)
  if (id.length > 24) fail(`${where}.id 最长 24 个字符`)
  if (!Array.isArray(raw.at) || raw.at.length !== 2) fail(`${where}.at 必须是 [列, 行]`)
  const column = numberAt(raw.at[0], `${where}.at[0]`)
  const row = numberAt(raw.at[1], `${where}.at[1]`)
  if (Math.abs(column) > MAX_GRID || Math.abs(row) > MAX_GRID) {
    fail(`${where}.at 的列/行必须在 ±${MAX_GRID} 之内`)
  }
  return {
    id,
    at: [column, row],
    label: labelOf(raw.label, `${where}.label`) || id,
    shape: styleAt(raw.shape, ['none', 'box'], `${where}.shape`, 'none'),
  }
}

/**
 * Parse one diagram arrow.
 * @param {unknown} raw - model input.
 * @param {number} index - position, for messages.
 * @param {Set<string>} ids - known node ids.
 * @returns {DiagramArrow} normalized arrow.
 */
function diagramArrow(raw, index, ids) {
  const where = `diagram.arrows[${index}]`
  if (!isObject(raw)) fail(`${where} 必须是对象`)
  onlyKeys(raw, ['from', 'to', 'label', 'style', 'bend', 'labelOffset'], where)
  const from = typeof raw.from === 'string' ? raw.from.trim() : ''
  const to = typeof raw.to === 'string' ? raw.to.trim() : ''
  if (!ids.has(from)) fail(`${where}.from 引用了不存在的节点 “${from}”`)
  if (!ids.has(to)) fail(`${where}.to 引用了不存在的节点 “${to}”`)
  if (from === to) fail(`${where} 的 from 和 to 相同（“${from}”）；自环暂不支持`)
  /** @type {'none' | 'left' | 'right'} */
  const bend = raw.bend === 'left' || raw.bend === 'right' ? raw.bend
    : raw.bend === undefined || raw.bend === 0 ? 'none'
      : fail(`${where}.bend 只能是 “left” / “right” / 0`)
  const arrow = {
    from,
    to,
    label: labelOf(raw.label, `${where}.label`),
    style: styleAt(raw.style, ['solid', 'dashed', 'hook', 'twohead'], `${where}.style`, 'solid'),
    bend,
  }
  if (raw.labelOffset !== undefined) arrow.labelOffset = pointAt(raw.labelOffset, `${where}.labelOffset`)
  return arrow
}

/**
 * Parse a diagram spec.
 * @param {Record<string, unknown>} raw - the spec.
 * @returns {DiagramSpec} normalized spec.
 */
function diagramSpec(raw) {
  onlyKeys(raw, ['v', 'type', 'width', 'height', 'nodes', 'arrows'], 'diagram')
  if (!Array.isArray(raw.nodes) || raw.nodes.length === 0) fail('diagram.nodes 至少需要一个节点')
  if (raw.nodes.length > MAX_NODES) fail(`diagram.nodes 最多 ${MAX_NODES} 个，收到 ${raw.nodes.length}`)
  const nodes = raw.nodes.map(diagramNode)
  /** @type {Set<string>} */
  const ids = new Set()
  /** @type {Map<string, string>} */
  const spots = new Map()
  for (const node of nodes) {
    if (ids.has(node.id)) fail(`diagram.nodes 里有重复 id “${node.id}”`)
    ids.add(node.id)
    const spot = `${node.at[0]},${node.at[1]}`
    if (spots.has(spot)) fail(`diagram.nodes 里 “${spots.get(spot)}” 和 “${node.id}” 在同一格 ${spot}`)
    spots.set(spot, node.id)
  }
  const arrows = Array.isArray(raw.arrows) ? raw.arrows : []
  if (arrows.length > MAX_ARROWS) fail(`diagram.arrows 最多 ${MAX_ARROWS} 条，收到 ${arrows.length}`)
  return {
    v: SPEC_VERSION,
    type: 'diagram',
    width: sizeAt(raw.width, 'diagram.width', DEFAULT_SIZE.width),
    height: sizeAt(raw.height, 'diagram.height', DEFAULT_SIZE.height),
    nodes,
    arrows: arrows.map((arrow, index) => diagramArrow(arrow, index, ids)),
  }
}

/**
 * Parse one `[min, max]` range.
 * @param {unknown} raw - candidate.
 * @param {string} where - location for the message.
 * @returns {SpecPoint} the range.
 */
function rangeOf(raw, where) {
  if (!Array.isArray(raw) || raw.length !== 2) fail(`${where} 必须是 [最小, 最大] 两个数`)
  const low = numberAt(raw[0], `${where}[0]`)
  const high = numberAt(raw[1], `${where}[1]`)
  if (!(high > low)) fail(`${where} 的最大值必须大于最小值`)
  if (high - low > 1e6) fail(`${where} 跨度太大（${high - low}），请缩小到 1e6 以内`)
  return [low, high]
}

/**
 * Parse and compile one curve expression.
 * @param {unknown} raw - candidate.
 * @param {string} where - location for messages.
 * @param {readonly string[]} variables - variables this type allows.
 * @param {string} example - shown in the "must be an expression" message.
 * @returns {string} the trimmed expression.
 */
function expressionAt(raw, where, variables, example) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    fail(`${where} 必须是非空字符串（例如 "${example}"）`)
  }
  if (raw.length > MAX_EXPRESSION) {
    fail(`${where} 太长（${raw.length} > ${MAX_EXPRESSION} 字）`)
  }
  try {
    compileExpression(raw, variables)
  } catch (error) {
    if (error instanceof ExpressionError) fail(`${where} 不合法：${error.message}`)
    throw error
  }
  return raw.trim()
}

/**
 * Parse one curve of a plot.
 * @param {unknown} raw - model input.
 * @param {number} index - position, for messages.
 * @returns {PlotFunction} normalized curve.
 */
function plotFunction(raw, index) {
  const where = `plot.functions[${index}]`
  if (!isObject(raw)) fail(`${where} 必须是对象`)
  onlyKeys(raw, ['expr', 'label', 'style', 'color'], where)
  const expr = expressionAt(raw.expr, `${where}.expr`, ['x'], 'sin(x)/x')
  return {
    expr,
    label: labelOf(raw.label, `${where}.label`),
    style: styleAt(raw.style, ['solid', 'dashed'], `${where}.style`, 'solid'),
    ...(raw.color === undefined ? {} : { color: colorAt(raw.color, `${where}.color`) }),
  }
}

/**
 * Samples per curve: the shared default and limits.
 * @param {Record<string, unknown>} raw - the spec.
 * @param {string} where - type name, for the message.
 * @returns {number} sample count.
 */
function samplesAt(raw, where) {
  if (raw.samples === undefined) return 720
  const samples = numberAt(raw.samples, `${where}.samples`)
  if (!Number.isInteger(samples) || samples < MIN_SAMPLES || samples > MAX_SAMPLES) {
    fail(`${where}.samples 必须是 ${MIN_SAMPLES}–${MAX_SAMPLES} 之间的整数`)
  }
  return samples
}

/**
 * Grid flag, defaulting on.
 * @param {Record<string, unknown>} raw - the spec.
 * @param {string} where - type name, for the message.
 * @returns {boolean} whether to draw the grid.
 */
function gridAt(raw, where) {
  if (raw.grid !== undefined && typeof raw.grid !== 'boolean') fail(`${where}.grid 必须是 true/false`)
  return raw.grid !== false
}

/**
 * Parse a plot spec.
 * @param {Record<string, unknown>} raw - the spec.
 * @returns {PlotSpec} normalized spec.
 */
function plotSpec(raw) {
  onlyKeys(raw, ['v', 'type', 'width', 'height', 'x', 'y', 'grid', 'samples', 'functions'], 'plot')
  if (!Array.isArray(raw.functions) || raw.functions.length === 0) {
    fail('plot.functions 至少需要一个函数')
  }
  if (raw.functions.length > MAX_FUNCTIONS) {
    fail(`plot.functions 最多 ${MAX_FUNCTIONS} 条曲线，收到 ${raw.functions.length}`)
  }
  if (raw.x === undefined) fail('plot.x 必须给出 [最小, 最大]（横轴范围）')
  const x = rangeOf(raw.x, 'plot.x')
  const y = raw.y === undefined ? null : rangeOf(raw.y, 'plot.y')
  return {
    v: SPEC_VERSION,
    type: 'plot',
    width: sizeAt(raw.width, 'plot.width', DEFAULT_SIZE.width),
    height: sizeAt(raw.height, 'plot.height', DEFAULT_SIZE.height),
    x,
    y,
    grid: gridAt(raw, 'plot'),
    samples: samplesAt(raw, 'plot'),
    functions: raw.functions.map(plotFunction),
  }
}

/**
 * Parse one polar curve: `r = f(t)`.
 * @param {unknown} raw - model input.
 * @param {number} index - position, for messages.
 * @returns {PolarFunction} normalized curve.
 */
function polarFunction(raw, index) {
  const where = `polar.functions[${index}]`
  if (!isObject(raw)) fail(`${where} 必须是对象`)
  onlyKeys(raw, ['expr', 'label', 'style', 'color'], where)
  return {
    expr: expressionAt(raw.expr, `${where}.expr`, ['t', 'theta'], '1 + cos(t)'),
    label: labelOf(raw.label, `${where}.label`),
    style: styleAt(raw.style, ['solid', 'dashed'], `${where}.style`, 'solid'),
    ...(raw.color === undefined ? {} : { color: colorAt(raw.color, `${where}.color`) }),
  }
}

/**
 * Parse a polar spec.
 * @param {Record<string, unknown>} raw - the spec.
 * @returns {PolarSpec} normalized spec.
 */
function polarSpec(raw) {
  onlyKeys(raw, ['v', 'type', 'width', 'height', 'theta', 'x', 'y', 'grid', 'samples', 'functions'], 'polar')
  if (!Array.isArray(raw.functions) || raw.functions.length === 0) {
    fail('polar.functions 至少需要一个函数（r = f(t)，例如 "1 + cos(t)"）')
  }
  if (raw.functions.length > MAX_FUNCTIONS) {
    fail(`polar.functions 最多 ${MAX_FUNCTIONS} 条曲线，收到 ${raw.functions.length}`)
  }
  return {
    v: SPEC_VERSION,
    type: 'polar',
    width: sizeAt(raw.width, 'polar.width', DEFAULT_SIZE.width),
    height: sizeAt(raw.height, 'polar.height', DEFAULT_SIZE.height),
    theta: raw.theta === undefined ? [0, 2 * Math.PI] : rangeOf(raw.theta, 'polar.theta'),
    x: raw.x === undefined ? null : rangeOf(raw.x, 'polar.x'),
    y: raw.y === undefined ? null : rangeOf(raw.y, 'polar.y'),
    grid: gridAt(raw, 'polar'),
    samples: samplesAt(raw, 'polar'),
    functions: raw.functions.map(polarFunction),
  }
}

/**
 * Parse one parametric curve: `x = f(t), y = g(t)`.
 * @param {unknown} raw - model input.
 * @param {number} index - position, for messages.
 * @returns {ParametricFunction} normalized curve.
 */
function parametricFunction(raw, index) {
  const where = `parametric.functions[${index}]`
  if (!isObject(raw)) fail(`${where} 必须是对象`)
  onlyKeys(raw, ['x', 'y', 'label', 'style', 'color'], where)
  return {
    x: expressionAt(raw.x, `${where}.x`, ['t'], 'cos(t)'),
    y: expressionAt(raw.y, `${where}.y`, ['t'], 'sin(t)'),
    label: labelOf(raw.label, `${where}.label`),
    style: styleAt(raw.style, ['solid', 'dashed'], `${where}.style`, 'solid'),
    ...(raw.color === undefined ? {} : { color: colorAt(raw.color, `${where}.color`) }),
  }
}

/**
 * Parse a parametric spec.
 * @param {Record<string, unknown>} raw - the spec.
 * @returns {ParametricSpec} normalized spec.
 */
function parametricSpec(raw) {
  onlyKeys(raw, ['v', 'type', 'width', 'height', 't', 'x', 'y', 'grid', 'samples', 'functions'], 'parametric')
  if (!Array.isArray(raw.functions) || raw.functions.length === 0) {
    fail('parametric.functions 至少需要一个曲线（x(t) 与 y(t)，例如 { "x": "cos(t)", "y": "sin(t)" }）')
  }
  if (raw.functions.length > MAX_FUNCTIONS) {
    fail(`parametric.functions 最多 ${MAX_FUNCTIONS} 条曲线，收到 ${raw.functions.length}`)
  }
  return {
    v: SPEC_VERSION,
    type: 'parametric',
    width: sizeAt(raw.width, 'parametric.width', DEFAULT_SIZE.width),
    height: sizeAt(raw.height, 'parametric.height', DEFAULT_SIZE.height),
    t: raw.t === undefined ? [0, 2 * Math.PI] : rangeOf(raw.t, 'parametric.t'),
    x: raw.x === undefined ? null : rangeOf(raw.x, 'parametric.x'),
    y: raw.y === undefined ? null : rangeOf(raw.y, 'parametric.y'),
    grid: gridAt(raw, 'parametric'),
    samples: samplesAt(raw, 'parametric'),
    functions: raw.functions.map(parametricFunction),
  }
}

/**
 * Validate and normalize one figure spec.
 * @param {unknown} raw - the model's `spec` argument.
 * @returns {Spec} a normalized spec the renderers can trust.
 */
export function normalizeSpec(raw) {
  if (!isObject(raw)) fail('spec 必须是对象（{ v: 1, type: "geometry", ... }）')
  if (raw.v !== SPEC_VERSION) fail(`spec.v 必须是 ${SPEC_VERSION}（收到 ${JSON.stringify(raw.v)}）`)
  if (raw.type === 'geometry') return geometrySpec(raw)
  if (raw.type === 'diagram') return diagramSpec(raw)
  if (raw.type === 'plot') return plotSpec(raw)
  if (raw.type === 'polar') return polarSpec(raw)
  if (raw.type === 'parametric') return parametricSpec(raw)
  fail(`spec.type 必须是 “geometry”、“diagram”、“plot”、“polar” 或 “parametric”（收到 ${JSON.stringify(raw.type)}）`)
}
