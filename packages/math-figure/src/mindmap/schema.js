/**
 * Mindmap core data model (`dsh.mindmap/1`).
 *
 * One chapter is a **bundle**: a root atlas map, any number of chain/inner
 * maps keyed by stable `mapId`s, and two optional exercise/example layers.
 * A map's semantic content is a `doc` of shallow zones, short nodes and
 * labelled directed edges. AI output never carries coordinates or HTML.
 *
 * Two doc stages are distinguished:
 *   - `generated` — what the model (or a hand-written JSON patch) returns:
 *     entry nodes point at another map by a stable `mapKey` slug which the
 *     server mints into a canonical `mapId` (`m-` + sha1(`key:<slug>`) first
 *     10 hex chars). Existing maps with that id are reused, never reset.
 *   - `stored` — what lives in `bundle.json`: `mapKey` is gone, every entry
 *     node carries `mapRef` = an existing key of `bundle.maps`.
 *
 * Everything in this module is synchronous, deterministic and side-effect
 * free unless a function name says otherwise. Unknown fields are rejected at
 * every level so a typo cannot silently lose meaning.
 *
 * @module math-figure/mindmap/schema
 */
import { createHash } from 'node:crypto'

/** Value of a bundle's `schema` field. */
export const MINDMAP_SCHEMA_VERSION = 'dsh.mindmap/1'
/** Short alias for {@link MINDMAP_SCHEMA_VERSION}. */
export const MINDMAP_SCHEMA = MINDMAP_SCHEMA_VERSION
/** Value of a bundle's `format` field. */
export const MINDMAP_FORMAT = 1

/** The three map kinds, in reading order. */
export const MINDMAP_KINDS = Object.freeze(['atlas', 'chain', 'inner'])
/** Lifecycle of one map. */
export const MAP_STATUSES = Object.freeze(['none', 'generating', 'done', 'failed'])
/** The two optional layers, in display order. */
export const LAYER_KEYS = Object.freeze(['examples', 'exercises'])
/** Lifecycle of one layer; same vocabulary as a map. */
export const LAYER_STATUSES = MAP_STATUSES
/** Node roles that carry meaning (everything else is `normal`). */
export const NODE_ROLES = Object.freeze(['core', 'key', 'question', 'counterexample', 'warning', 'normal'])
/** Semantic edge kinds, with the reading the prompt asks the model to use. */
export const EDGE_KINDS = Object.freeze(['implies', 'reduces', 'equiv', 'compare', 'counter', 'condition', 'apply'])
/** Fixed id of the chapter atlas map. */
export const ATLAS_MAP_ID = 'm-atlas'
/** Default title of a not-yet-generated atlas. */
export const ATLAS_TITLE = '本章思维导图'

/**
 * Generator identity stored in every bundle. `promptVersion` tracks the
 * wording in `guide.js`, `layoutVersion` the geometry in `layout.js`; a
 * mismatch only flags maps as possibly stale (never regenerates).
 */
export const MINDMAP_GENERATOR = Object.freeze({
  name: 'dsh-math-figure/mindmap',
  version: '1',
  promptVersion: 'mm-p2',
  layoutVersion: 'mm-l1',
})

/** Hard limits, shared by validation, layout and the prompt text. */
export const MINDMAP_LIMITS = Object.freeze({
  atlas: Object.freeze({ nodes: 40, edges: 60, zones: 8 }),
  chain: Object.freeze({ nodes: 24, edges: 36, zones: 6 }),
  inner: Object.freeze({ nodes: 20, edges: 30, zones: 6 }),
  label: 160,
  summary: 360,
  edgeLabel: 60,
  zoneTitle: 40,
  mapTitle: 160,
  mapSummary: 360,
  error: 800,
  layerSummary: 360,
  layerLabel: 80,
  layerNodeRefs: 8,
  layerSectionId: 64,
  mapKeyLength: 48,
  generatorField: 80,
  bookCode: 160,
  address: 200,
})

/** Node / zone / edge id shape (also used by layer `nodeIds`). */
export const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/u
/** Entry-node `mapKey`: lowercase slug, 1–48 chars. */
export const MAP_KEY_PATTERN = /^[a-z][a-z0-9-]{0,47}$/u
/** Any map id that may appear in a bundle or a `mapRef`. */
export const MAP_ID_PATTERN = /^m-(?:atlas|[a-f0-9]{10})$/u
/** A server-minted map id (atlas is the only exception). */
export const MINTED_MAP_ID_PATTERN = /^m-[a-f0-9]{10}$/u
/** Exercise/example address shape, e.g. `thm-exr-1-s2.3`. */
export const ADDRESS_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/u

const DOC_FIELDS = ['zones', 'nodes', 'edges']
const ZONE_FIELDS = ['id', 'title', 'order']
const NODE_FIELDS = ['id', 'label', 'summary', 'zone', 'role', 'entry', 'mapKey', 'mapRef']
const EDGE_FIELDS = ['id', 'from', 'to', 'label', 'kind']
const BUNDLE_FIELDS = ['format', 'schema', 'book', 'code', 'sourceHash', 'generator', 'rev', 'atlas', 'maps', 'layers', 'updatedAt']
const GENERATOR_FIELDS = ['name', 'version', 'promptVersion', 'layoutVersion']
const MAP_FIELDS = ['id', 'kind', 'title', 'summary', 'status', 'error', 'rev', 'sourceHash', 'stale', 'orphan', 'updatedAt', 'doc', 'prev']
const PREV_FIELDS = ['title', 'doc', 'rev']
const LAYER_FIELDS = ['status', 'error', 'items', 'sourceHash', 'updatedAt']
const LAYER_ITEM_FIELDS = ['id', 'address', 'kind', 'number', 'label', 'summary', 'nodeIds', 'sectionId']
const LAYER_ITEM_KINDS = ['ex', 'exr']
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u

/* ------------------------------------------------------------- errors -- */

/** A semantic doc/bundle failed validation; `errors` lists every finding. */
export class MindmapValidationError extends Error {
  /**
   * @param {Array<{path: string, code: string, message: string}>} errors - findings.
   * @param {Array<{path: string, code: string, message: string}>} [warnings] - soft findings.
   */
  constructor(errors, warnings = []) {
    const first = errors[0]
    super(first === undefined
      ? '思维导图数据不合法'
      : `思维导图数据不合法：${first.path === '' ? '' : `${first.path}：`}${first.message}`)
    this.name = 'MindmapValidationError'
    this.errors = errors
    this.warnings = warnings
  }
}

/** A `baseRev`/`baseBundleRev` precondition failed (HTTP layer maps it to 409). */
export class MindmapConflictError extends Error {
  /** @param {{ok: false, code: string, mapId?: string, baseRev?: unknown, currentRev?: unknown}} verdict - from checkRev/checkBundleRev. */
  constructor(verdict) {
    super(verdict.code === 'unknown-map'
      ? `思维导图不存在：${verdict.mapId}`
      : verdict.code === 'invalid-base-rev'
        ? '缺少或非法的 baseRev'
        : `思维导图已被更新（当前 rev ${verdict.currentRev}，提交的 baseRev ${verdict.baseRev}）`)
    this.name = 'MindmapConflictError'
    this.code = verdict.code
    this.mapId = verdict.mapId
    this.baseRev = verdict.baseRev
    this.currentRev = verdict.currentRev
    this.verdict = verdict
  }
}

/* ------------------------------------------------------------- helpers -- */

const own = (record, key) => Object.prototype.hasOwnProperty.call(record, key)

/** @param {unknown} value - candidate. @returns {boolean} plain JSON object? */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Code-point length, so a CJK character counts as one. */
function charLength(text) {
  let count = 0
  for (const _ of text) count += 1
  return count
}

/** Shallow copy without one key. */
function omit(record, key) {
  if (!own(record, key)) return record
  const out = {}
  for (const [name, value] of Object.entries(record)) if (name !== key) out[name] = value
  return out
}

function makeCtx() {
  return { errors: [], warnings: [] }
}

function fail(ctx, path, code, message) {
  // A 512 KiB request can carry tens of thousands of invalid nodes. Keep the
  // response and heap bounded; the first concrete errors are enough to fix.
  if (ctx.errors.length >= 50) return
  ctx.errors.push({ path, code, message })
}

function checkKeys(ctx, path, record, allowed, what) {
  for (const key of Object.keys(record)) {
    if (allowed.includes(key)) continue
    fail(ctx, path === '' ? key : `${path}.${key}`, 'unknown-field', `${what}不允许未知字段 ${key}`)
  }
}

/**
 * Read a text field: trimmed, non-empty when required, bounded in code points.
 * @param {{errors: Array<object>}} ctx - collector.
 * @returns {string | null} trimmed text, or null when absent/invalid (an error is recorded).
 */
function textAt(ctx, path, value, { required = false, max = 360, singleLine = false, what = '文本' } = {}) {
  if (value === undefined) {
    if (required) fail(ctx, path, 'missing-field', `${what}不能为空`)
    return null
  }
  if (typeof value !== 'string') {
    fail(ctx, path, 'invalid-type', `${what}必须是字符串`)
    return null
  }
  const text = value.trim()
  if (required && text === '') {
    fail(ctx, path, 'empty-field', `${what}不能为空`)
    return null
  }
  if (CONTROL_CHARS.test(text)) {
    fail(ctx, path, 'control-character', `${what}不能包含控制字符`)
    return null
  }
  if (singleLine && /[\r\n]/u.test(text)) {
    fail(ctx, path, 'newline-not-allowed', `${what}必须是一行`)
    return null
  }
  if (charLength(text) > max) {
    fail(ctx, path, 'text-too-long', `${what}最多 ${max} 个字符，实际 ${charLength(text)}`)
    return null
  }
  return text
}

/** Read an id exactly (no trimming): must match ID_PATTERN. */
function idAt(ctx, path, value, what) {
  if (value === undefined) {
    fail(ctx, path, 'missing-field', `${what}不能为空`)
    return null
  }
  if (typeof value !== 'string') {
    fail(ctx, path, 'invalid-type', `${what}必须是字符串`)
    return null
  }
  if (!ID_PATTERN.test(value)) {
    fail(ctx, path, 'invalid-id', `${what}必须匹配 ${ID_PATTERN.source}`)
    return null
  }
  return value
}

/** Read an exercise/example address (also the layer item id). */
function addressAt(ctx, path, value, what) {
  if (value === undefined) {
    fail(ctx, path, 'missing-field', `${what}不能为空`)
    return null
  }
  if (typeof value !== 'string') {
    fail(ctx, path, 'invalid-type', `${what}必须是字符串`)
    return null
  }
  if (!ADDRESS_PATTERN.test(value)) {
    fail(ctx, path, 'invalid-address', `${what}必须匹配 ${ADDRESS_PATTERN.source}`)
    return null
  }
  return value
}

/** Read a non-negative integer bound. */
function intAt(ctx, path, value, { required = true, max = Number.MAX_SAFE_INTEGER, what = '整数' } = {}) {
  if (value === undefined) {
    if (required) fail(ctx, path, 'missing-field', `${what}不能为空`)
    return null
  }
  if (!Number.isInteger(value) || value < 0 || value > max) {
    fail(ctx, path, 'invalid-integer', `${what}必须是 0–${max} 的整数`)
    return null
  }
  return value
}

/** Read a finite non-negative number (timestamps). */
function timeAt(ctx, path, value, what = '时间戳') {
  if (value === undefined) return null
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    fail(ctx, path, 'invalid-time', `${what}必须是非负有限数字`)
    return null
  }
  return value
}

/** Read an optional hash-like token (free text, no whitespace/control chars, bounded). */
function sourceHashAt(ctx, path, value, what = 'sourceHash') {
  if (value === undefined) return ''
  if (typeof value !== 'string') {
    fail(ctx, path, 'invalid-type', `${what}必须是字符串`)
    return null
  }
  const text = value.trim()
  if (text === '') return ''
  if (CONTROL_CHARS.test(text) || /\s/u.test(text)) {
    fail(ctx, path, 'invalid-source-hash', `${what}不能包含空白或控制字符`)
    return null
  }
  if (charLength(text) > 200) {
    fail(ctx, path, 'text-too-long', `${what}最长 200 个字符`)
    return null
  }
  return text
}

/** Whether a value is usable as a bundle path segment (no separators, no `..`). */
function pathSegment(value) {
  if (typeof value !== 'string') return false
  const text = value.trim()
  if (text === '' || text === '.' || text === '..') return false
  if (text.length > MINDMAP_LIMITS.bookCode) return false
  if (/[\\/\u0000-\u001F\u007F]/u.test(text)) return false
  return true
}

function generatorAt(ctx, path, raw, required = false) {
  if (raw === undefined) {
    if (required) fail(ctx, path, 'missing-field', 'generator 不能为空')
    return null
  }
  if (!isRecord(raw)) {
    fail(ctx, path, 'invalid-type', 'generator 必须是对象')
    return null
  }
  checkKeys(ctx, path, raw, GENERATOR_FIELDS, 'generator')
  const out = {}
  for (const field of GENERATOR_FIELDS) {
    const value = textAt(ctx, `${path}.${field}`, raw[field], { required: true, max: MINDMAP_LIMITS.generatorField, singleLine: true, what: `generator.${field}` })
    out[field] = value ?? ''
  }
  return out
}

/** A generator object with the current defaults filling any missing field. */
function generatorWithDefaults(raw) {
  const out = {}
  for (const field of GENERATOR_FIELDS) {
    const value = isRecord(raw) && typeof raw[field] === 'string' && raw[field].trim() !== ''
      ? raw[field].trim()
      : MINDMAP_GENERATOR[field]
    out[field] = value
  }
  return out
}

function generatorKey(generator) {
  const g = generatorWithDefaults(generator)
  return GENERATOR_FIELDS.map(field => g[field]).join('|')
}

/** Attach a doc-level error list under a parent path (e.g. `maps.m-x.doc`). */
function mergeErrors(ctx, prefix, parsed) {
  for (const error of parsed.errors) {
    ctx.errors.push({
      path: error.path === '' ? prefix : `${prefix}.${error.path}`,
      code: error.code,
      message: error.message,
    })
  }
}

/** Resolve the `maps` table out of a bundle, a `{maps}` seed or a raw maps table. */
function mapsOf(bundleOrMaps) {
  if (!isRecord(bundleOrMaps)) return {}
  if (isRecord(bundleOrMaps.maps)) return bundleOrMaps.maps
  return bundleOrMaps
}

/** Atlas first, then minted ids ascending — canonical map-table order. */
function compareMapIds(left, right) {
  if (left === ATLAS_MAP_ID) return right === ATLAS_MAP_ID ? 0 : -1
  if (right === ATLAS_MAP_ID) return 1
  return left < right ? -1 : left > right ? 1 : 0
}

function sortMaps(maps) {
  const out = {}
  for (const id of Object.keys(maps).sort(compareMapIds)) out[id] = maps[id]
  return out
}

/* --------------------------------------------------------------- ids -- */

/**
 * Mint the canonical map id for an entry-node `mapKey`.
 *
 * Stable across processes, releases and parent revisions. Never re-hash an
 * already minted id; only pass the AI's slug here.
 * @param {string} mapKey - lowercase slug, e.g. `quotient-field-exists`.
 * @returns {string} `m-` + first 10 hex chars of sha1(`key:<mapKey>`).
 */
export function mintMapId(mapKey) {
  if (typeof mapKey !== 'string' || !MAP_KEY_PATTERN.test(mapKey)) {
    throw new TypeError(`mapKey 必须匹配 ${MAP_KEY_PATTERN.source}`)
  }
  return `m-${createHash('sha1').update(`key:${mapKey}`).digest('hex').slice(0, 10)}`
}

/**
 * Build a not-yet-generated chain/inner map record for an entry card.
 * The atlas stub is created by {@link createEmptyBundle}.
 * @param {string} id - a server-minted map id (`m-` + 10 hex chars).
 * @param {'chain'|'inner'} kind - map kind.
 * @param {string} title - entry node label.
 * @param {string} [summary] - one-line entry summary.
 * @returns {object} `{id, kind, title, summary, status: 'none', rev: 0}` (validated).
 */
export function createStubMap(id, kind, title, summary = '') {
  if (id === ATLAS_MAP_ID || kind === 'atlas') throw new TypeError('atlas stub 由 createEmptyBundle 创建')
  const seed = createEmptyBundle('stub', 'c00', '')
  const parsed = parseBundle({
    ...seed,
    maps: { ...seed.maps, [id]: { id, kind, title, summary, status: 'none', rev: 0 } },
  })
  if (!parsed.ok || parsed.bundle === null) throw new MindmapValidationError(parsed.errors, parsed.warnings)
  return parsed.bundle.maps[id]
}

/**
 * Create the initial bundle for a chapter: one `none` atlas stub, empty layers.
 *
 * Deterministic for the same arguments (`updatedAt` defaults to 0); pass
 * `options.now` when writing a real file.
 * @param {string} book - book id / name, a safe path segment.
 * @param {string} code - chapter code such as `c02`, a safe path segment.
 * @param {string} [sourceHash] - current chapter source hash (may be '').
 * @param {{now?: number, generator?: object, atlasTitle?: string}} [options] - optional clock / generator / scoped atlas title.
 * @returns {object} normalized bundle.
 */
export function createEmptyBundle(book, code, sourceHash = '', options = {}) {
  const parsed = parseBundle({
    format: MINDMAP_FORMAT,
    schema: MINDMAP_SCHEMA_VERSION,
    book,
    code,
    sourceHash,
    generator: options.generator === undefined ? MINDMAP_GENERATOR : options.generator,
    rev: 0,
    atlas: ATLAS_MAP_ID,
    maps: {
      [ATLAS_MAP_ID]: {
        id: ATLAS_MAP_ID,
        kind: 'atlas',
        title: typeof options.atlasTitle === 'string' && options.atlasTitle.trim() !== '' ? options.atlasTitle.trim() : ATLAS_TITLE,
        summary: '',
        status: 'none',
        rev: 0,
      },
    },
    layers: {
      examples: { status: 'none', items: [] },
      exercises: { status: 'none', items: [] },
    },
    updatedAt: options.now === undefined ? 0 : options.now,
  })
  if (!parsed.ok || parsed.bundle === null) throw new MindmapValidationError(parsed.errors, parsed.warnings)
  return parsed.bundle
}

/* --------------------------------------------------------------- doc -- */

const DOC_OPTION_DEFAULTS = Object.freeze({ kind: 'atlas', stage: 'stored' })

/**
 * Validate a semantic doc without throwing.
 *
 * @param {unknown} raw - candidate doc `{zones?, nodes, edges}`.
 * @param {{kind?: 'atlas'|'chain'|'inner', stage?: 'stored'|'generated', maps?: object|null, selfMapId?: string}} [options]
 *   `kind` picks the limits (default `atlas`; always pass the real map kind).
 *   `stage: 'generated'` accepts `mapKey` on entry nodes (and reuses `mapRef`
 *   when it names an existing map); `stage: 'stored'` requires `mapRef`.
 *   `maps` enables existence checks for `mapRef`; `selfMapId` forbids a map
 *   pointing at itself.
 * @returns {{ok: boolean, doc: object|null, errors: Array<{path: string, code: string, message: string}>, warnings: Array<object>, referencedMapIds: string[], kind: string, stage: string}}
 *   normalized doc on success (trimmed text, default `role: 'normal'`,
 *   `zones: []` when omitted), `doc: null` on failure.
 */
export function parseDoc(raw, options = {}) {
  const ctx = makeCtx()
  const kind = options.kind === undefined ? DOC_OPTION_DEFAULTS.kind : options.kind
  const stage = options.stage === undefined ? DOC_OPTION_DEFAULTS.stage : options.stage
  const maps = isRecord(options.maps) ? options.maps : null
  const selfMapId = typeof options.selfMapId === 'string' ? options.selfMapId : ''
  const out = {
    doc: null, ok: false, errors: ctx.errors, warnings: ctx.warnings,
    referencedMapIds: [], kind, stage,
  }
  if (!MINDMAP_KINDS.includes(kind)) {
    fail(ctx, 'kind', 'invalid-kind', `kind 只能是 ${MINDMAP_KINDS.join(' / ')}`)
    return out
  }
  if (stage !== 'stored' && stage !== 'generated') {
    fail(ctx, 'stage', 'invalid-stage', "stage 只能是 'stored' 或 'generated'")
    return out
  }
  if (!isRecord(raw)) {
    fail(ctx, '', 'expected-object', 'doc 必须是 JSON 对象')
    return out
  }
  checkKeys(ctx, '', raw, DOC_FIELDS, 'doc')
  const limits = MINDMAP_LIMITS[kind]
  const referencedMapIds = []

  /* ---- zones ---- */
  const zones = []
  const zoneIds = new Set()
  if (raw.zones !== undefined && !Array.isArray(raw.zones)) {
    fail(ctx, 'zones', 'invalid-type', 'zones 必须是数组')
  }
  const rawZones = Array.isArray(raw.zones) ? raw.zones : []
  if (rawZones.length > limits.zones) {
    fail(ctx, 'zones', 'too-many-zones', `${kind} 图最多 ${limits.zones} 个分区，实际 ${rawZones.length}`)
  }
  rawZones.forEach((rawZone, index) => {
    const path = `zones[${index}]`
    if (!isRecord(rawZone)) {
      fail(ctx, path, 'expected-object', '分区必须是对象')
      return
    }
    checkKeys(ctx, path, rawZone, ZONE_FIELDS, '分区')
    const id = idAt(ctx, `${path}.id`, rawZone.id, '分区 id')
    const title = textAt(ctx, `${path}.title`, rawZone.title, { required: true, max: MINDMAP_LIMITS.zoneTitle, singleLine: true, what: '分区标题' })
    let order = null
    if (rawZone.order === undefined) fail(ctx, `${path}.order`, 'missing-field', '分区 order 不能为空')
    else if (!Number.isInteger(rawZone.order) || rawZone.order < 0 || rawZone.order > 99) fail(ctx, `${path}.order`, 'invalid-order', '分区 order 必须是 0–99 的整数')
    else order = rawZone.order
    if (id !== null) {
      if (zoneIds.has(id)) fail(ctx, `${path}.id`, 'duplicate-zone-id', `分区 id 重复：${id}`)
      else zoneIds.add(id)
    }
    if (id !== null && title !== null && order !== null && !zones.some(zone => zone.id === id)) zones.push({ id, title, order })
  })

  /* ---- nodes ---- */
  const nodes = []
  const nodeIds = new Set()
  if (!Array.isArray(raw.nodes)) fail(ctx, 'nodes', 'invalid-type', 'nodes 必须是数组')
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : []
  if (rawNodes.length > limits.nodes) {
    fail(ctx, 'nodes', 'too-many-nodes', `${kind} 图最多 ${limits.nodes} 个节点，实际 ${rawNodes.length}`)
  }
  if (rawNodes.length === 0) fail(ctx, 'nodes', 'empty-doc', '思维导图至少需要一个节点')
  rawNodes.forEach((rawNode, index) => {
    const path = `nodes[${index}]`
    if (!isRecord(rawNode)) {
      fail(ctx, path, 'expected-object', '节点必须是对象')
      return
    }
    checkKeys(ctx, path, rawNode, NODE_FIELDS, '节点')
    const id = idAt(ctx, `${path}.id`, rawNode.id, '节点 id')
    if (id !== null) {
      if (nodeIds.has(id)) fail(ctx, `${path}.id`, 'duplicate-node-id', `节点 id 重复：${id}`)
      else nodeIds.add(id)
    }
    const label = textAt(ctx, `${path}.label`, rawNode.label, { required: true, max: MINDMAP_LIMITS.label, singleLine: true, what: '节点 label' })

    let summary
    if (rawNode.summary !== undefined) {
      const text = textAt(ctx, `${path}.summary`, rawNode.summary, { required: false, max: MINDMAP_LIMITS.summary, what: '节点 summary' })
      if (text !== null && text !== '') summary = text
    }

    let zone
    if (rawNode.zone !== undefined) {
      if (typeof rawNode.zone !== 'string') fail(ctx, `${path}.zone`, 'invalid-type', '节点 zone 必须是字符串')
      else if (!zoneIds.has(rawNode.zone)) fail(ctx, `${path}.zone`, 'unknown-zone', `节点 zone 指向不存在的分区：${rawNode.zone}`)
      else zone = rawNode.zone
    }

    let role = 'normal'
    if (rawNode.role !== undefined) {
      if (!NODE_ROLES.includes(rawNode.role)) fail(ctx, `${path}.role`, 'invalid-role', `role 只能是 ${NODE_ROLES.join(' / ')}`)
      else role = rawNode.role
    }

    if (rawNode.entry !== undefined && rawNode.entry !== true) {
      fail(ctx, `${path}.entry`, 'entry-invalid', 'entry 只能为 true 或省略（普通节点请省略 entry）')
    }
    const entry = rawNode.entry === true
    const hasKey = rawNode.mapKey !== undefined
    const hasRef = rawNode.mapRef !== undefined
    let targetMapId = null

    if (!entry) {
      if (hasKey) fail(ctx, `${path}.mapKey`, 'mapkey-on-non-entry', '非入口节点不能带 mapKey')
      if (hasRef) fail(ctx, `${path}.mapRef`, 'mapref-on-non-entry', '非入口节点不能带 mapRef')
    } else {
      if (hasKey && hasRef) fail(ctx, path, 'entry-multiple-targets', '入口节点只能带 mapKey 或 mapRef 之一')
      else if (!hasKey && !hasRef) fail(ctx, path, 'entry-missing-target', '入口节点必须带 mapKey 或 mapRef')
      if (hasKey) {
        if (typeof rawNode.mapKey !== 'string' || !MAP_KEY_PATTERN.test(rawNode.mapKey)) {
          fail(ctx, `${path}.mapKey`, 'invalid-mapkey', `mapKey 必须匹配 ${MAP_KEY_PATTERN.source}`)
        } else if (stage === 'stored') {
          fail(ctx, `${path}.mapKey`, 'mapkey-not-allowed', '存储态入口节点使用 mapRef（canonical mapId），不使用 mapKey')
        } else {
          const minted = mintMapId(rawNode.mapKey)
          if (selfMapId !== '' && minted === selfMapId) fail(ctx, `${path}.mapKey`, 'entry-self-reference', '入口节点不能指向当前图自身')
          else targetMapId = minted
        }
      }
      if (hasRef) {
        const ref = typeof rawNode.mapRef === 'string' ? rawNode.mapRef : ''
        if (!MAP_ID_PATTERN.test(ref)) {
          fail(ctx, `${path}.mapRef`, 'invalid-mapref', `mapRef 必须匹配 ${MAP_ID_PATTERN.source}`)
        } else if (ref === ATLAS_MAP_ID) {
          fail(ctx, `${path}.mapRef`, 'entry-target-atlas', '入口节点不能指向章总览 m-atlas')
        } else if (selfMapId !== '' && ref === selfMapId) {
          fail(ctx, `${path}.mapRef`, 'entry-self-reference', '入口节点不能指向当前图自身')
        } else if (maps !== null && !own(maps, ref)) {
          fail(ctx, `${path}.mapRef`, 'unknown-mapref', `mapRef 指向不存在的地图：${ref}`)
        } else {
          targetMapId = ref
        }
      }
    }
    if (targetMapId !== null && !referencedMapIds.includes(targetMapId)) referencedMapIds.push(targetMapId)

    const node = { id: id ?? `invalid-${index}`, label: label ?? '' }
    if (summary !== undefined) node.summary = summary
    if (zone !== undefined) node.zone = zone
    node.role = role
    if (entry) node.entry = true
    if (entry && hasKey && stage === 'generated' && typeof rawNode.mapKey === 'string') node.mapKey = rawNode.mapKey
    if (entry && hasRef && typeof rawNode.mapRef === 'string') node.mapRef = rawNode.mapRef
    nodes.push(node)
  })

  /* ---- edges ---- */
  const edges = []
  const edgeIds = new Set()
  const pairs = new Set()
  if (!Array.isArray(raw.edges)) fail(ctx, 'edges', 'invalid-type', 'edges 必须是数组')
  const rawEdges = Array.isArray(raw.edges) ? raw.edges : []
  if (rawEdges.length > limits.edges) {
    fail(ctx, 'edges', 'too-many-edges', `${kind} 图最多 ${limits.edges} 条边，实际 ${rawEdges.length}`)
  }
  rawEdges.forEach((rawEdge, index) => {
    const path = `edges[${index}]`
    if (!isRecord(rawEdge)) {
      fail(ctx, path, 'expected-object', '边必须是对象')
      return
    }
    checkKeys(ctx, path, rawEdge, EDGE_FIELDS, '边')
    const id = idAt(ctx, `${path}.id`, rawEdge.id, '边 id')
    if (id !== null) {
      if (edgeIds.has(id)) fail(ctx, `${path}.id`, 'duplicate-edge-id', `边 id 重复：${id}`)
      else edgeIds.add(id)
    }
    let from = null
    if (typeof rawEdge.from !== 'string') fail(ctx, `${path}.from`, 'invalid-type', '边 from 必须是字符串')
    else if (!nodeIds.has(rawEdge.from)) fail(ctx, `${path}.from`, 'unknown-from', `边 from 指向不存在的节点：${rawEdge.from}`)
    else from = rawEdge.from
    let to = null
    if (typeof rawEdge.to !== 'string') fail(ctx, `${path}.to`, 'invalid-type', '边 to 必须是字符串')
    else if (!nodeIds.has(rawEdge.to)) fail(ctx, `${path}.to`, 'unknown-to', `边 to 指向不存在的节点：${rawEdge.to}`)
    else to = rawEdge.to
    if (from !== null && to !== null && from === to) fail(ctx, `${path}.to`, 'self-loop', `不允许自环边：${from}`)
    const label = textAt(ctx, `${path}.label`, rawEdge.label, { required: true, max: MINDMAP_LIMITS.edgeLabel, singleLine: true, what: '边 label' })
    let edgeKind = null
    if (!EDGE_KINDS.includes(rawEdge.kind)) fail(ctx, `${path}.kind`, 'invalid-edge-kind', `边 kind 只能是 ${EDGE_KINDS.join(' / ')}`)
    else edgeKind = rawEdge.kind
    if (from !== null && to !== null && from !== to) {
      const pair = `${from}\u0000${to}`
      if (pairs.has(pair)) fail(ctx, path, 'duplicate-edge', `重复边：${from} → ${to}（同一对节点只允许一条有向边）`)
      else pairs.add(pair)
    }
    edges.push({ id: id ?? `invalid-${index}`, from: from ?? '', to: to ?? '', label: label ?? '', kind: edgeKind ?? 'implies' })
  })

  if (ctx.errors.length === 0) {
    out.ok = true
    out.doc = { zones, nodes, edges }
    out.referencedMapIds = referencedMapIds
  }
  return out
}

/**
 * Non-throwing verdict for one doc.
 * @param {unknown} raw - candidate doc.
 * @param {object} [options] - same options as {@link parseDoc}.
 * @returns {{ok: boolean, errors: Array<object>, warnings: Array<object>}} verdict.
 */
export function validateDoc(raw, options = {}) {
  const parsed = parseDoc(raw, options)
  return { ok: parsed.ok, errors: parsed.errors, warnings: parsed.warnings }
}

/**
 * Return the normalized doc, or throw a {@link MindmapValidationError}.
 * @param {unknown} raw - candidate doc.
 * @param {object} [options] - same options as {@link parseDoc}.
 * @returns {object} normalized doc.
 */
export function normalizeDoc(raw, options = {}) {
  const parsed = parseDoc(raw, options)
  if (!parsed.ok || parsed.doc === null) throw new MindmapValidationError(parsed.errors, parsed.warnings)
  return parsed.doc
}

/* ------------------------------------------------------------ bundles -- */

function parseMap(ctx, path, raw, expectedId, maps) {
  if (!isRecord(raw)) {
    fail(ctx, path, 'expected-object', '地图必须是对象')
    return null
  }
  checkKeys(ctx, path, raw, MAP_FIELDS, '地图')
  const id = typeof raw.id === 'string' ? raw.id : ''
  if (raw.id === undefined) fail(ctx, `${path}.id`, 'missing-field', '地图 id 不能为空')
  else if (raw.id !== expectedId) fail(ctx, `${path}.id`, 'map-id-mismatch', `地图 id 必须等于它在 maps 中的键：${expectedId}`)
  if (id !== '' && !MAP_ID_PATTERN.test(id)) {
    fail(ctx, `${path}.id`, 'invalid-map-id', `地图 id 必须是 m-atlas 或 m-<10位十六进制>：${id}`)
  }
  const kind = raw.kind
  const kindOk = MINDMAP_KINDS.includes(kind)
  if (!kindOk) {
    fail(ctx, `${path}.kind`, 'invalid-kind', `地图 kind 只能是 ${MINDMAP_KINDS.join(' / ')}`)
  } else {
    if (kind === 'atlas' && id !== ATLAS_MAP_ID) fail(ctx, `${path}.kind`, 'invalid-atlas-id', '只有 m-atlas 可以是 atlas')
    if (id === ATLAS_MAP_ID && kind !== 'atlas') fail(ctx, `${path}.kind`, 'invalid-atlas-kind', 'm-atlas 必须是 atlas')
  }
  const title = textAt(ctx, `${path}.title`, raw.title, { required: true, max: MINDMAP_LIMITS.mapTitle, singleLine: true, what: '地图标题' })
  let summary = ''
  if (raw.summary !== undefined) {
    summary = textAt(ctx, `${path}.summary`, raw.summary, { required: false, max: MINDMAP_LIMITS.mapSummary, what: '地图 summary' }) ?? ''
  }
  let errorText = null
  if (raw.error !== undefined) {
    const text = textAt(ctx, `${path}.error`, raw.error, { required: false, max: MINDMAP_LIMITS.error, what: '地图 error' })
    if (text !== null && text !== '') errorText = text
  }
  let status = 'none'
  if (raw.status === undefined) fail(ctx, `${path}.status`, 'missing-field', '地图 status 不能为空')
  else if (!MAP_STATUSES.includes(raw.status)) fail(ctx, `${path}.status`, 'invalid-status', `地图 status 只能是 ${MAP_STATUSES.join(' / ')}`)
  else status = raw.status
  let rev = 0
  if (raw.rev !== undefined) {
    const value = intAt(ctx, `${path}.rev`, raw.rev, { what: '地图 rev' })
    if (value !== null) rev = value
  }
  let sourceHash = ''
  if (raw.sourceHash !== undefined) sourceHash = sourceHashAt(ctx, `${path}.sourceHash`, raw.sourceHash, '地图 sourceHash') ?? ''
  let stale = false
  if (raw.stale !== undefined) {
    if (typeof raw.stale !== 'boolean') fail(ctx, `${path}.stale`, 'invalid-type', 'stale 必须是布尔值')
    else stale = raw.stale
  }
  let orphan = false
  if (raw.orphan !== undefined) {
    if (typeof raw.orphan !== 'boolean') fail(ctx, `${path}.orphan`, 'invalid-type', 'orphan 必须是布尔值')
    else orphan = raw.orphan
  }
  let updatedAt = null
  if (raw.updatedAt !== undefined) updatedAt = timeAt(ctx, `${path}.updatedAt`, raw.updatedAt, '地图 updatedAt')

  const docKind = kindOk ? kind : 'atlas'
  let doc = null
  if (raw.doc !== undefined) {
    const parsedDoc = parseDoc(raw.doc, { kind: docKind, stage: 'stored', maps, selfMapId: id || expectedId })
    mergeErrors(ctx, `${path}.doc`, parsedDoc)
    if (parsedDoc.ok && parsedDoc.doc !== null) doc = parsedDoc.doc
  }
  if (status === 'done' && raw.doc === undefined) fail(ctx, `${path}.doc`, 'missing-doc', "status 为 'done' 的地图必须有 doc")
  if (status === 'none' && raw.doc !== undefined) fail(ctx, `${path}.doc`, 'unexpected-doc', "status 为 'none' 的地图不能带 doc")

  let prev
  if (raw.prev !== undefined) {
    const prevPath = `${path}.prev`
    if (!isRecord(raw.prev)) {
      fail(ctx, prevPath, 'expected-object', 'prev 必须是对象')
    } else {
      checkKeys(ctx, prevPath, raw.prev, PREV_FIELDS, 'prev')
      const prevTitle = textAt(ctx, `${prevPath}.title`, raw.prev.title, { required: true, max: MINDMAP_LIMITS.mapTitle, singleLine: true, what: 'prev.title' })
      let prevRev = null
      if (raw.prev.rev === undefined) fail(ctx, `${prevPath}.rev`, 'missing-field', 'prev.rev 不能为空')
      else if (!Number.isInteger(raw.prev.rev) || raw.prev.rev < 0) fail(ctx, `${prevPath}.rev`, 'invalid-integer', 'prev.rev 必须是 0–MAX 的整数')
      else prevRev = raw.prev.rev
      let prevDoc = null
      if (raw.prev.doc === undefined) fail(ctx, `${prevPath}.doc`, 'missing-field', 'prev.doc 不能为空')
      else {
        const parsedPrev = parseDoc(raw.prev.doc, { kind: docKind, stage: 'stored', maps, selfMapId: id || expectedId })
        mergeErrors(ctx, `${prevPath}.doc`, parsedPrev)
        if (parsedPrev.ok && parsedPrev.doc !== null) prevDoc = parsedPrev.doc
      }
      if (prevRev !== null && prevRev >= rev) fail(ctx, `${prevPath}.rev`, 'prev-rev-not-older', `prev.rev (${prevRev}) 必须小于当前 rev (${rev})`)
      if (prevTitle !== null && prevRev !== null && prevDoc !== null) prev = { title: prevTitle, doc: prevDoc, rev: prevRev }
    }
  }

  const map = {
    id: id === '' ? expectedId : id,
    kind: kindOk ? kind : 'atlas',
    title: title ?? '',
    summary,
  }
  if (errorText !== null) map.error = errorText
  map.status = status
  map.rev = rev
  if (sourceHash !== '') map.sourceHash = sourceHash
  if (stale) map.stale = true
  if (orphan) map.orphan = true
  if (updatedAt !== null) map.updatedAt = updatedAt
  if (doc !== null) map.doc = doc
  if (prev !== undefined) map.prev = prev
  return map
}

function parseLayerItem(ctx, path, raw) {
  if (!isRecord(raw)) {
    fail(ctx, path, 'expected-object', 'layer item 必须是对象')
    return null
  }
  checkKeys(ctx, path, raw, LAYER_ITEM_FIELDS, 'layer item')
  const id = addressAt(ctx, `${path}.id`, raw.id, 'layer item id')
  const address = addressAt(ctx, `${path}.address`, raw.address, 'layer item address')
  let kind = null
  if (!LAYER_ITEM_KINDS.includes(raw.kind)) fail(ctx, `${path}.kind`, 'invalid-layer-kind', "layer item kind 只能是 'ex' 或 'exr'")
  else kind = raw.kind
  // The source has a few unnumbered examples/exercises (`number: ''`); keep them representable.
  let number = ''
  let numberOk = true
  if (raw.number !== undefined) {
    const text = textAt(ctx, `${path}.number`, raw.number, { required: false, max: 32, singleLine: true, what: 'item number' })
    if (text === null) numberOk = false
    else number = text
  }
  const label = textAt(ctx, `${path}.label`, raw.label, { required: true, max: MINDMAP_LIMITS.layerLabel, singleLine: true, what: 'item label' })
  const summary = textAt(ctx, `${path}.summary`, raw.summary, { required: true, max: MINDMAP_LIMITS.layerSummary, what: 'item summary' })
  let sectionId = ''
  if (raw.sectionId !== undefined) {
    if (typeof raw.sectionId !== 'string') fail(ctx, `${path}.sectionId`, 'invalid-type', 'sectionId 必须是字符串')
    else {
      const text = raw.sectionId.trim()
      if (CONTROL_CHARS.test(text) || /[\r\n]/u.test(text)) fail(ctx, `${path}.sectionId`, 'invalid-section-id', 'sectionId 不能包含控制字符或换行')
      else if (charLength(text) > MINDMAP_LIMITS.layerSectionId) fail(ctx, `${path}.sectionId`, 'text-too-long', `sectionId 最多 ${MINDMAP_LIMITS.layerSectionId} 个字符`)
      else sectionId = text
    }
  }
  const nodeIds = []
  if (raw.nodeIds !== undefined) {
    if (!Array.isArray(raw.nodeIds)) fail(ctx, `${path}.nodeIds`, 'invalid-type', 'nodeIds 必须是数组')
    else {
      if (raw.nodeIds.length > MINDMAP_LIMITS.layerNodeRefs) {
        fail(ctx, `${path}.nodeIds`, 'too-many-node-refs', `nodeIds 最多 ${MINDMAP_LIMITS.layerNodeRefs} 个`)
      }
      const seen = new Set()
      raw.nodeIds.forEach((value, index) => {
        const refPath = `${path}.nodeIds[${index}]`
        if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
          fail(ctx, refPath, 'invalid-node-ref', `nodeIds 必须是节点 id（${ID_PATTERN.source}）`)
          return
        }
        if (seen.has(value)) {
          fail(ctx, refPath, 'duplicate-node-ref', `nodeIds 重复：${value}`)
          return
        }
        seen.add(value)
        nodeIds.push(value)
      })
    }
  }
  if (id === null || address === null || kind === null || !numberOk || label === null || summary === null) return null
  return { id, address, kind, number, label, summary, nodeIds, sectionId }
}

function parseLayer(ctx, path, raw) {
  let status = 'none'
  let errorText = null
  let sourceHash = ''
  let updatedAt = null
  const items = []
  if (raw === undefined) return { status, items }
  if (!isRecord(raw)) {
    fail(ctx, path, 'expected-object', 'layer 必须是对象')
    return { status, items }
  }
  checkKeys(ctx, path, raw, LAYER_FIELDS, 'layer')
  if (raw.status !== undefined) {
    if (!LAYER_STATUSES.includes(raw.status)) fail(ctx, `${path}.status`, 'invalid-layer-status', `layer status 只能是 ${LAYER_STATUSES.join(' / ')}`)
    else status = raw.status
  }
  if (raw.error !== undefined) {
    const text = textAt(ctx, `${path}.error`, raw.error, { required: false, max: MINDMAP_LIMITS.error, what: 'layer error' })
    if (text !== null && text !== '') errorText = text
  }
  if (raw.sourceHash !== undefined) sourceHash = sourceHashAt(ctx, `${path}.sourceHash`, raw.sourceHash, 'layer sourceHash') ?? ''
  if (raw.updatedAt !== undefined) updatedAt = timeAt(ctx, `${path}.updatedAt`, raw.updatedAt, 'layer updatedAt')
  if (raw.items !== undefined) {
    if (!Array.isArray(raw.items)) fail(ctx, `${path}.items`, 'invalid-type', 'layer items 必须是数组')
    else {
      const seenIds = new Set()
      const seenAddresses = new Set()
      raw.items.forEach((rawItem, index) => {
        const itemPath = `${path}.items[${index}]`
        const item = parseLayerItem(ctx, itemPath, rawItem)
        if (item === null) return
        if (seenIds.has(item.id)) {
          fail(ctx, itemPath, 'duplicate-layer-item', `layer item id 重复：${item.id}`)
          return
        }
        if (seenAddresses.has(item.address)) {
          fail(ctx, itemPath, 'duplicate-layer-address', `layer item address 重复：${item.address}`)
          return
        }
        seenIds.add(item.id)
        seenAddresses.add(item.address)
        items.push(item)
      })
    }
  }
  const layer = { status }
  if (errorText !== null) layer.error = errorText
  layer.items = items
  if (sourceHash !== '') layer.sourceHash = sourceHash
  if (updatedAt !== null) layer.updatedAt = updatedAt
  return layer
}

/** Depth-first cycle search over entry `mapRef`s; returns the cycle ids or null. */
function detectMapCycle(maps) {
  const state = new Map()
  const stack = []
  const visit = (id) => {
    state.set(id, 1)
    stack.push(id)
    const nodes = Array.isArray(maps[id]?.doc?.nodes) ? maps[id].doc.nodes : []
    for (const node of nodes) {
      const target = node?.mapRef
      if (typeof target !== 'string' || !own(maps, target)) continue
      const seen = state.get(target) ?? 0
      if (seen === 1) return [...stack.slice(stack.indexOf(target)), target]
      if (seen === 0) {
        const found = visit(target)
        if (found !== null) return found
      }
    }
    stack.pop()
    state.set(id, 2)
    return null
  }
  for (const id of Object.keys(maps)) {
    if ((state.get(id) ?? 0) === 0) {
      const found = visit(id)
      if (found !== null) return found
    }
  }
  return null
}

/**
 * Validate a bundle without throwing.
 * @param {unknown} raw - candidate bundle.
 * @returns {{ok: boolean, bundle: object|null, errors: Array<{path: string, code: string, message: string}>, warnings: Array<object>}}
 *   normalized bundle on success; unknown fields, bad `mapRef`s, duplicate
 *   edges, dangling `prev` refs and entry cycles are all errors.
 */
export function parseBundle(raw) {
  const ctx = makeCtx()
  const out = { bundle: null, ok: false, errors: ctx.errors, warnings: ctx.warnings }
  if (!isRecord(raw)) {
    fail(ctx, '', 'expected-object', 'bundle 必须是 JSON 对象')
    return out
  }
  checkKeys(ctx, '', raw, BUNDLE_FIELDS, 'bundle')
  if (raw.format !== MINDMAP_FORMAT) fail(ctx, 'format', 'invalid-format', `format 必须为 ${MINDMAP_FORMAT}`)
  if (raw.schema !== MINDMAP_SCHEMA_VERSION) fail(ctx, 'schema', 'invalid-schema', `schema 必须为 ${MINDMAP_SCHEMA_VERSION}`)
  const book = typeof raw.book === 'string' ? raw.book.trim() : ''
  if (!pathSegment(raw.book)) fail(ctx, 'book', 'invalid-book-code', 'book 必须是安全的路径段（非空、不含 / \\ 或 ..）')
  const code = typeof raw.code === 'string' ? raw.code.trim() : ''
  if (!pathSegment(raw.code)) fail(ctx, 'code', 'invalid-book-code', 'code 必须是安全的路径段（例如 c02）')
  let sourceHash = ''
  if (raw.sourceHash !== undefined) sourceHash = sourceHashAt(ctx, 'sourceHash', raw.sourceHash) ?? ''
  let generator = generatorWithDefaults(MINDMAP_GENERATOR)
  if (raw.generator !== undefined) {
    const parsedGenerator = generatorAt(ctx, 'generator', raw.generator, true)
    if (parsedGenerator !== null) generator = parsedGenerator
  }
  let rev = 0
  if (raw.rev !== undefined) {
    const value = intAt(ctx, 'rev', raw.rev, { what: 'bundle rev' })
    if (value !== null) rev = value
  }
  let updatedAt = 0
  if (raw.updatedAt !== undefined) {
    const value = timeAt(ctx, 'updatedAt', raw.updatedAt, 'bundle updatedAt')
    if (value !== null) updatedAt = value
  }
  if (raw.atlas !== undefined && raw.atlas !== ATLAS_MAP_ID) {
    fail(ctx, 'atlas', 'invalid-atlas', `bundle.atlas 必须为 ${ATLAS_MAP_ID}`)
  }

  const maps = {}
  if (!isRecord(raw.maps)) {
    fail(ctx, 'maps', 'invalid-type', 'maps 必须是对象')
  } else {
    const keys = Object.keys(raw.maps)
    if (!keys.includes(ATLAS_MAP_ID)) fail(ctx, 'maps', 'missing-atlas', `maps 必须包含章总览 ${ATLAS_MAP_ID}`)
    for (const key of keys) {
      const path = `maps.${key}`
      if (!MAP_ID_PATTERN.test(key)) {
        fail(ctx, path, 'invalid-map-id', `地图键必须是 m-atlas 或 m-<10位十六进制>：${key}`)
        continue
      }
      const map = parseMap(ctx, path, raw.maps[key], key, raw.maps)
      if (map !== null) maps[key] = map
    }
  }

  let layers
  if (raw.layers === undefined) {
    layers = { examples: { status: 'none', items: [] }, exercises: { status: 'none', items: [] } }
  } else if (!isRecord(raw.layers)) {
    fail(ctx, 'layers', 'invalid-type', 'layers 必须是对象')
    layers = { examples: { status: 'none', items: [] }, exercises: { status: 'none', items: [] } }
  } else {
    checkKeys(ctx, 'layers', raw.layers, [...LAYER_KEYS], 'layers')
    layers = {}
    for (const key of LAYER_KEYS) layers[key] = parseLayer(ctx, `layers.${key}`, raw.layers[key])
  }

  if (ctx.errors.length === 0) {
    const cycle = detectMapCycle(maps)
    if (cycle !== null) fail(ctx, `maps.${cycle[0]}.doc`, 'map-cycle', `入口图引用形成环：${cycle.join(' → ')}`)
  }

  if (ctx.errors.length === 0) {
    out.ok = true
    out.bundle = {
      format: MINDMAP_FORMAT,
      schema: MINDMAP_SCHEMA_VERSION,
      book,
      code,
      sourceHash,
      generator,
      rev,
      atlas: ATLAS_MAP_ID,
      maps: sortMaps(maps),
      layers,
      updatedAt,
    }
  }
  return out
}

/**
 * Non-throwing bundle verdict.
 * @param {unknown} raw - candidate bundle.
 * @returns {{ok: boolean, errors: Array<object>, warnings: Array<object>}} verdict.
 */
export function validateBundle(raw) {
  const parsed = parseBundle(raw)
  return { ok: parsed.ok, errors: parsed.errors, warnings: parsed.warnings }
}

/**
 * Return the normalized bundle, or throw a {@link MindmapValidationError}.
 * Maps are ordered atlas-first then by map id, so equal content serializes to
 * equal bytes.
 * @param {unknown} raw - candidate bundle.
 * @returns {object} normalized bundle (fresh objects, input not mutated).
 */
export function normalizeBundle(raw) {
  const parsed = parseBundle(raw)
  if (!parsed.ok || parsed.bundle === null) throw new MindmapValidationError(parsed.errors, parsed.warnings)
  return parsed.bundle
}

/* ------------------------------------------------------- graph / flags -- */

/**
 * Map ids reachable from the atlas through entry `mapRef`s (BFS order).
 * @param {object} bundleOrMaps - a bundle, `{maps}` or a raw maps table.
 * @param {string} [startMapId] - defaults to the atlas.
 * @returns {string[]} reachable ids, starting with `startMapId`; `[]` when absent.
 */
export function computeReachable(bundleOrMaps, startMapId = ATLAS_MAP_ID) {
  const maps = mapsOf(bundleOrMaps)
  if (!own(maps, startMapId) || !isRecord(maps[startMapId])) return []
  const seen = new Set([startMapId])
  const queue = [startMapId]
  const out = [startMapId]
  while (queue.length > 0) {
    const id = queue.shift()
    const nodes = Array.isArray(maps[id]?.doc?.nodes) ? maps[id].doc.nodes : []
    for (const node of nodes) {
      const ref = node?.mapRef
      if (typeof ref !== 'string' || !own(maps, ref) || seen.has(ref)) continue
      seen.add(ref)
      queue.push(ref)
      out.push(ref)
    }
  }
  return out
}

/**
 * Recompute `orphan` flags: a map is orphan when it is not reachable from the
 * atlas. Orphan maps are kept (never deleted); clearing the flag happens
 * automatically when a parent entry points back at them.
 * @param {object} bundle - valid bundle.
 * @returns {{bundle: object, orphanedMapIds: string[], reachableMapIds: string[], changed: boolean}}
 */
export function markOrphans(bundle) {
  if (!isRecord(bundle) || !isRecord(bundle.maps)) throw new TypeError('markOrphans 需要带 maps 的 bundle')
  const reachableMapIds = computeReachable(bundle)
  const reachable = new Set(reachableMapIds)
  const orphanedMapIds = Object.keys(bundle.maps).filter(id => !reachable.has(id))
  let changed = false
  const nextMaps = {}
  for (const [id, map] of Object.entries(bundle.maps)) {
    const orphan = !reachable.has(id)
    const was = map.orphan === true
    if (orphan !== was) changed = true
    nextMaps[id] = orphan ? { ...map, orphan: true } : omit(map, 'orphan')
  }
  return {
    bundle: changed ? { ...bundle, maps: sortMaps(nextMaps) } : bundle,
    orphanedMapIds,
    reachableMapIds,
    changed,
  }
}

/**
 * Recompute `stale` flags from the current source hash and generator. Pure
 * and read-only in spirit: nothing is regenerated and no content is touched.
 *
 * A map with a `doc` is stale when its own `sourceHash` (fallback: the
 * bundle's) differs from the effective source hash, or when the bundle's
 * generator differs from the effective generator. Maps without a doc are
 * never stale. Pass the real current `sourceHash` (from `sourceHashOf`) and
 * `MINDMAP_GENERATOR` (default) so an upgraded prompt/layout or a changed
 * chapter source only *flags* old maps.
 *
 * @param {object} bundle - bundle with maps.
 * @param {{sourceHash?: string, generator?: object}} [options] - current source hash / generator.
 * @returns {{bundle: object, staleMapIds: string[], byMap: Record<string, {source: boolean, generator: boolean, stale: boolean}>, changed: boolean}}
 */
export function markStale(bundle, options = {}) {
  if (!isRecord(bundle) || !isRecord(bundle.maps)) throw new TypeError('markStale 需要带 maps 的 bundle')
  const effectiveSource = typeof options.sourceHash === 'string'
    ? options.sourceHash.trim()
    : (typeof bundle.sourceHash === 'string' ? bundle.sourceHash : '')
  const effectiveGenerator = generatorWithDefaults(options.generator === undefined ? MINDMAP_GENERATOR : options.generator)
  const generatorStale = generatorKey(bundle.generator) !== generatorKey(effectiveGenerator)
  const byMap = {}
  const staleMapIds = []
  let changed = false
  const nextMaps = {}
  for (const [id, map] of Object.entries(bundle.maps)) {
    const hasContent = isRecord(map.doc)
    const mapHash = typeof map.sourceHash === 'string' && map.sourceHash !== ''
      ? map.sourceHash
      : (typeof bundle.sourceHash === 'string' ? bundle.sourceHash : '')
    const source = hasContent && mapHash !== effectiveSource
    const generator = hasContent && generatorStale
    const stale = source || generator
    const was = map.stale === true
    byMap[id] = { source, generator, stale }
    if (stale) staleMapIds.push(id)
    if (stale !== was) changed = true
    nextMaps[id] = stale ? { ...map, stale: true } : omit(map, 'stale')
  }
  return {
    bundle: changed ? { ...bundle, maps: sortMaps(nextMaps) } : bundle,
    staleMapIds,
    byMap,
    changed,
  }
}

/* --------------------------------------------------------- revisions -- */

/**
 * Compare a submitted `baseRev` with `maps[mapId].rev`.
 * @param {object} bundle - current bundle.
 * @param {string} mapId - map id.
 * @param {unknown} baseRev - the revision the caller edited against.
 * @returns {{ok: true, mapId: string, baseRev: number, currentRev: number} | {ok: false, code: 'unknown-map'|'invalid-base-rev'|'stale-revision', mapId: string, baseRev: unknown, currentRev: number|null}}
 */
export function checkRev(bundle, mapId, baseRev) {
  const maps = isRecord(bundle) && isRecord(bundle.maps) ? bundle.maps : {}
  const map = own(maps, mapId) ? maps[mapId] : null
  const currentRev = map !== null && Number.isInteger(map.rev) ? map.rev : null
  if (map === null) return { ok: false, code: 'unknown-map', mapId, baseRev, currentRev: null }
  if (!Number.isInteger(baseRev) || baseRev < 0) return { ok: false, code: 'invalid-base-rev', mapId, baseRev, currentRev }
  if (baseRev !== currentRev) return { ok: false, code: 'stale-revision', mapId, baseRev, currentRev }
  return { ok: true, mapId, baseRev, currentRev }
}

/**
 * Compare a submitted bundle-level revision with `bundle.rev`.
 * @param {object} bundle - current bundle.
 * @param {unknown} baseRev - the bundle revision the caller read.
 * @returns {{ok: boolean, code?: string, baseRev: unknown, currentRev: number|null}}
 */
export function checkBundleRev(bundle, baseRev) {
  const currentRev = isRecord(bundle) && Number.isInteger(bundle.rev) ? bundle.rev : null
  if (!Number.isInteger(baseRev) || baseRev < 0) return { ok: false, code: 'invalid-base-rev', baseRev, currentRev }
  if (baseRev !== currentRev) return { ok: false, code: 'stale-bundle-rev', baseRev, currentRev }
  return { ok: true, baseRev, currentRev }
}

/**
 * Throw a {@link MindmapConflictError} unless `baseRev` matches the map's rev.
 * @param {object} bundle - current bundle.
 * @param {string} mapId - map id.
 * @param {unknown} baseRev - submitted revision.
 * @returns {{ok: true, mapId: string, baseRev: number, currentRev: number}} verdict when ok.
 */
export function assertRev(bundle, mapId, baseRev) {
  const verdict = checkRev(bundle, mapId, baseRev)
  if (!verdict.ok) throw new MindmapConflictError(verdict)
  return verdict
}

function requireMap(bundle, mapId, what) {
  const map = own(bundle.maps, mapId) ? bundle.maps[mapId] : null
  if (map === null) {
    throw new MindmapValidationError([{ path: 'mapId', code: 'unknown-map', message: `${what}：地图不存在 ${mapId}` }])
  }
  return map
}

/**
 * Pure write: replace one map's doc with a **stored-stage** doc (manual JSON
 * edit), push the old doc into `prev`, bump `map.rev`/`bundle.rev`, clear
 * `error`/`stale`, and refresh orphan flags. Throws on invalid input.
 *
 * @param {object} bundle - current valid bundle (not mutated).
 * @param {string} mapId - map to edit.
 * @param {object} doc - stored-stage doc (entry nodes use `mapRef`; see {@link decodeGeneratedDoc} for AI mapKey docs).
 * @param {{baseRev?: number, now?: number, title?: string, summary?: string, sourceHash?: string}} [options]
 *   `baseRev` conflicts throw {@link MindmapConflictError}; `now` defaults to
 *   the bundle's `updatedAt`; `sourceHash` defaults to `bundle.sourceHash` and
 *   becomes the bundle-level `sourceHash` (maps not rewritten keep theirs).
 * @returns {object} normalized next bundle.
 */
export function applyDocRev(bundle, mapId, doc, options = {}) {
  const current = normalizeBundle(bundle)
  const map = requireMap(current, mapId, 'applyDocRev')
  if (options.baseRev !== undefined) assertRev(current, mapId, options.baseRev)
  const parsed = parseDoc(doc, { kind: map.kind, stage: 'stored', maps: current.maps, selfMapId: mapId })
  if (!parsed.ok || parsed.doc === null) throw new MindmapValidationError(parsed.errors, parsed.warnings)
  const now = options.now === undefined ? current.updatedAt : options.now
  const nextSourceHash = options.sourceHash === undefined ? current.sourceHash : options.sourceHash
  const prev = map.doc !== undefined ? { title: map.title, doc: map.doc, rev: map.rev } : map.prev
  const nextMap = {
    ...map,
    title: options.title === undefined ? map.title : options.title,
    summary: options.summary === undefined ? map.summary : options.summary,
    status: 'done',
    rev: map.rev + 1,
    doc: parsed.doc,
    sourceHash: nextSourceHash,
    updatedAt: now,
  }
  delete nextMap.error
  delete nextMap.stale
  if (prev !== undefined) nextMap.prev = prev
  else delete nextMap.prev
  // The bundle now targets the source hash this write was based on; maps that
  // were not regenerated keep their older hash and `markStale` will flag them.
  const nextBundle = { ...current, maps: { ...current.maps, [mapId]: nextMap }, rev: current.rev + 1, updatedAt: now, sourceHash: nextSourceHash }
  return normalizeBundle(markOrphans(nextBundle).bundle)
}

/**
 * Pure write: apply a successfully generated/revised **generated-stage** doc.
 * Decodes `mapKey`s into stubs, keeps orphan maps, pushes the old doc into
 * `prev`, sets `status: 'done'`, clears `error`/`stale`, bumps revs.
 *
 * @param {object} bundle - current valid bundle (not mutated).
 * @param {object} rawDoc - AI doc (`entry` nodes carry `mapKey`; existing `mapRef`s are reused).
 * @param {{mapId: string, kind?: 'atlas'|'chain'|'inner', baseRev?: number, now?: number, title?: string, summary?: string, sourceHash?: string, generator?: object}} meta
 *   `mapId` is the map being generated; `kind` defaults to the map's kind and
 *   must match it when given. `now` defaults to the bundle's `updatedAt`;
 *   `sourceHash` defaults to `bundle.sourceHash` and becomes the bundle-level
 *   `sourceHash` (maps not rewritten keep theirs and `markStale` flags them).
 * @returns {object} normalized next bundle.
 */
export function applyGeneratedDoc(bundle, rawDoc, meta = {}) {
  const current = normalizeBundle(bundle)
  const mapId = typeof meta.mapId === 'string' ? meta.mapId : ''
  const map = requireMap(current, mapId, 'applyGeneratedDoc')
  if (meta.kind !== undefined && meta.kind !== map.kind) {
    throw new MindmapValidationError([{ path: 'kind', code: 'kind-mismatch', message: `地图 ${mapId} 的 kind 是 ${map.kind}，不是 ${meta.kind}` }])
  }
  if (meta.baseRev !== undefined) assertRev(current, mapId, meta.baseRev)
  const now = meta.now === undefined ? current.updatedAt : meta.now
  if (typeof now !== 'number' || !Number.isFinite(now) || now < 0) {
    throw new MindmapValidationError([{ path: 'now', code: 'invalid-time', message: 'now 必须是非负有限数字' }])
  }
  const decoded = decodeGeneratedDoc(current, rawDoc, { mapId, kind: map.kind, now })
  const nextSourceHash = meta.sourceHash === undefined ? current.sourceHash : meta.sourceHash
  const prev = map.doc !== undefined ? { title: map.title, doc: map.doc, rev: map.rev } : map.prev
  const nextMap = {
    ...decoded.maps[mapId],
    title: meta.title === undefined ? map.title : meta.title,
    summary: meta.summary === undefined ? map.summary : meta.summary,
    status: 'done',
    rev: map.rev + 1,
    doc: decoded.doc,
    sourceHash: nextSourceHash,
    updatedAt: now,
  }
  delete nextMap.error
  delete nextMap.stale
  if (prev !== undefined) nextMap.prev = prev
  else delete nextMap.prev
  const nextBundle = {
    ...current,
    maps: { ...decoded.maps, [mapId]: nextMap },
    rev: current.rev + 1,
    updatedAt: now,
    sourceHash: nextSourceHash,
  }
  if (meta.generator !== undefined) nextBundle.generator = meta.generator
  return normalizeBundle(markOrphans(nextBundle).bundle)
}

/**
 * Pure write: undo the last revision of one map. The previous doc becomes
 * current and the doc being replaced becomes `prev`, so a second undo is a
 * redo. Throws when there is no `prev` (`code: 'no-prev'`).
 * @param {object} bundle - current valid bundle (not mutated).
 * @param {string} mapId - map to undo.
 * @param {{baseRev?: number, now?: number}} [options] - `baseRev` conflicts throw.
 * @returns {object} normalized next bundle.
 */
export function undoMap(bundle, mapId, options = {}) {
  const current = normalizeBundle(bundle)
  const map = requireMap(current, mapId, 'undoMap')
  if (options.baseRev !== undefined) assertRev(current, mapId, options.baseRev)
  if (!isRecord(map.prev) || !isRecord(map.doc)) {
    throw new MindmapValidationError([{ path: `maps.${mapId}.prev`, code: 'no-prev', message: '没有可撤销的上一版' }])
  }
  const now = options.now === undefined ? current.updatedAt : options.now
  const nextMap = {
    ...map,
    title: map.prev.title,
    doc: map.prev.doc,
    prev: { title: map.title, doc: map.doc, rev: map.rev },
    status: 'done',
    rev: map.rev + 1,
    updatedAt: now,
  }
  delete nextMap.error
  const nextBundle = { ...current, maps: { ...current.maps, [mapId]: nextMap }, rev: current.rev + 1, updatedAt: now }
  return normalizeBundle(markOrphans(nextBundle).bundle)
}

/**
 * Pure write: delete one map and detach every entry node pointing at it
 * (in both `doc` and `prev.doc`), turning those nodes into ordinary nodes.
 * Maps that become unreachable are kept and flagged `orphan`. The atlas
 * cannot be removed here (use `store.deleteBundle` for the whole package).
 * @param {object} bundle - current valid bundle (not mutated).
 * @param {string} mapId - map to remove.
 * @param {{now?: number}} [options] - clock.
 * @returns {object} normalized next bundle.
 */
export function removeMap(bundle, mapId, options = {}) {
  const current = normalizeBundle(bundle)
  if (mapId === ATLAS_MAP_ID) {
    throw new MindmapValidationError([{ path: 'mapId', code: 'cannot-remove-atlas', message: '不能删除章总览 m-atlas；整包删除请用 store.deleteBundle' }])
  }
  requireMap(current, mapId, 'removeMap')
  const now = options.now === undefined ? current.updatedAt : options.now
  const detach = (doc) => {
    if (!isRecord(doc) || !Array.isArray(doc.nodes)) return doc
    let touched = false
    const nodes = doc.nodes.map((node) => {
      if (node.entry !== true || node.mapRef !== mapId) return node
      touched = true
      return omit(omit(omit(node, 'entry'), 'mapRef'), 'mapKey')
    })
    return touched ? { ...doc, nodes } : doc
  }
  const nextMaps = {}
  for (const [id, map] of Object.entries(current.maps)) {
    if (id === mapId) continue
    const nextDoc = detach(map.doc)
    const nextPrevDoc = isRecord(map.prev) ? detach(map.prev.doc) : null
    const changed = nextDoc !== map.doc || (isRecord(map.prev) && nextPrevDoc !== map.prev.doc)
    if (!changed) {
      nextMaps[id] = map
      continue
    }
    const nextMap = { ...map, rev: map.rev + 1, updatedAt: now }
    if (nextDoc !== map.doc) nextMap.doc = nextDoc
    if (isRecord(map.prev)) nextMap.prev = { ...map.prev, doc: nextPrevDoc }
    nextMaps[id] = nextMap
  }
  const nextBundle = { ...current, maps: nextMaps, rev: current.rev + 1, updatedAt: now }
  return normalizeBundle(markOrphans(nextBundle).bundle)
}

/* ------------------------------------------------------- AI decoding -- */

/**
 * Validate a **generated-stage** AI doc and turn it into a stored-stage doc.
 *
 * - Validates the raw doc (strict fields, limits, ids, edges, mapKey shape).
 * - Mints `mapId = mintMapId(mapKey)` for each entry node; existing maps with
 *   that id are reused untouched, missing ones become `none` stubs
 *   (`kind: 'chain'` under an atlas, `kind: 'inner'` otherwise; title = node
 *   label, summary = node summary).
 *   A reused map that still has no doc (a `none` stub, or a `failed` map
 *   before its first success) only gets its title/summary refreshed from the
 *   entry node; a map that has a doc is never touched.
 * - Existing `mapRef`s in the raw doc are accepted only when they name an
 *   existing map (so a revise round-trip can keep its entry ids).
 * - `maps` in the result is the complete next map table with `orphan` flags
 *   computed **as if the target already carried the new doc**; the target
 *   record itself is otherwise unchanged (D2 commits doc/status/rev via
 *   {@link applyGeneratedDoc}).
 * - Never deletes an existing map.
 *
 * @param {object} bundleSeed - current bundle or `{maps}` table.
 * @param {object} rawDoc - AI output doc (top-level `zones`/`nodes`/`edges` only).
 * @param {{mapId: string, kind?: 'atlas'|'chain'|'inner', now?: number}} meta - target map being generated.
 * @returns {{doc: object, maps: Record<string, object>, mapId: string, kind: string, entries: Array<{nodeId: string, mapId: string, mapKey?: string, created: boolean}>, referencedMapIds: string[], createdMapIds: string[], orphanedMapIds: string[], reattachedMapIds: string[]}}
 *   `doc` is stored-stage (entry nodes use `mapRef`).
 * @throws {MindmapValidationError} on the first invalid raw doc.
 */
export function decodeGeneratedDoc(bundleSeed, rawDoc, meta = {}) {
  const seedMaps = mapsOf(bundleSeed)
  const mapId = typeof meta.mapId === 'string' ? meta.mapId : ''
  const existing = own(seedMaps, mapId) && isRecord(seedMaps[mapId]) ? seedMaps[mapId] : null
  if (existing === null) {
    throw new MindmapValidationError([{ path: 'mapId', code: 'unknown-map', message: `目标地图不存在：${mapId}（请先 createEmptyBundle / 注册入口 stub）` }])
  }
  const kind = meta.kind === undefined ? existing.kind : meta.kind
  if (!MINDMAP_KINDS.includes(kind)) {
    throw new MindmapValidationError([{ path: 'kind', code: 'invalid-kind', message: `kind 只能是 ${MINDMAP_KINDS.join(' / ')}` }])
  }
  if (kind !== existing.kind) {
    throw new MindmapValidationError([{ path: 'kind', code: 'kind-mismatch', message: `地图 ${mapId} 的 kind 是 ${existing.kind}，不是 ${kind}` }])
  }
  const parsed = parseDoc(rawDoc, { kind, stage: 'generated', maps: seedMaps, selfMapId: mapId })
  if (!parsed.ok || parsed.doc === null) throw new MindmapValidationError(parsed.errors, parsed.warnings)

  const now = typeof meta.now === 'number' && Number.isFinite(meta.now) && meta.now >= 0 ? meta.now : undefined
  const nextMaps = { ...seedMaps }
  const createdMapIds = []
  const entries = []
  const nodes = parsed.doc.nodes.map((node) => {
    if (node.entry !== true) return node
    if (typeof node.mapKey === 'string') {
      const targetId = mintMapId(node.mapKey)
      let created = false
      if (!own(nextMaps, targetId)) {
        const childKind = kind === 'atlas' ? 'chain' : 'inner'
        const stub = {
          id: targetId,
          kind: childKind,
          title: node.label,
          summary: node.summary === undefined ? '' : node.summary,
          status: 'none',
          rev: 0,
        }
        if (now !== undefined) stub.updatedAt = now
        nextMaps[targetId] = stub
        createdMapIds.push(targetId)
        created = true
      } else if (!isRecord(nextMaps[targetId].doc)) {
        // A stub that was never generated follows its latest entry label/summary.
        // Maps that already carry a doc are reused untouched.
        nextMaps[targetId] = {
          ...nextMaps[targetId],
          title: node.label,
          summary: node.summary === undefined ? '' : node.summary,
        }
      }
      entries.push({ nodeId: node.id, mapId: targetId, mapKey: node.mapKey, created })
      const rest = omit(node, 'mapKey')
      return { ...rest, mapRef: targetId }
    }
    entries.push({ nodeId: node.id, mapId: node.mapRef, created: false })
    return node
  })
  const storedRawDoc = { zones: parsed.doc.zones, nodes, edges: parsed.doc.edges }
  const stored = parseDoc(storedRawDoc, { kind, stage: 'stored', maps: nextMaps, selfMapId: mapId })
  if (!stored.ok || stored.doc === null) throw new MindmapValidationError(stored.errors, stored.warnings)

  const previewMaps = { ...nextMaps, [mapId]: { ...nextMaps[mapId], doc: stored.doc } }
  const marked = markOrphans({ maps: previewMaps })
  const reachable = new Set(marked.reachableMapIds)
  const finalMaps = {}
  for (const id of Object.keys(marked.bundle.maps)) {
    if (id !== mapId) {
      finalMaps[id] = marked.bundle.maps[id]
      continue
    }
    const base = seedMaps[mapId]
    finalMaps[id] = reachable.has(id) ? omit(base, 'orphan') : { ...base, orphan: true }
  }
  const orphanedMapIds = Object.keys(finalMaps).filter(id => finalMaps[id].orphan === true)
  const reattachedMapIds = Object.keys(finalMaps).filter(id => finalMaps[id].orphan !== true && seedMaps[id]?.orphan === true)
  return {
    doc: stored.doc,
    maps: finalMaps,
    mapId,
    kind,
    entries,
    referencedMapIds: [...new Set(entries.map(entry => entry.mapId))],
    createdMapIds,
    orphanedMapIds,
    reattachedMapIds,
  }
}

/* -------------------------------------------------------------- layers -- */

/** The section suffix an exercise address may carry (`thm-exr-5-s2.4`). */
const LAYER_SECTION_SUFFIX = /-s[0-9]+(?:\.[0-9]+)?$/u

/**
 * Repair the two address mistakes the real model actually makes on the layer
 * prompt, and only those:
 *   A. a suffix was ADDED to a bare address (`thm-exr-8-s2.3` written for the
 *      material's `thm-exr-8`), accepted only when the bare form is itself a
 *      missing material address (never when it is already used by another
 *      item);
 *   B. a `-s2.x` section suffix was DROPPED and the bare id reused for every
 *      question of that number across sections (`thm-exr-5` written for
 *      `thm-exr-5-s2.4`, `thm-exr-5-s2.5`, …).
 *
 * The repair is deliberately conservative — it is applied only when the
 * mapping is provably lossless: the item count equals the material count,
 * every unknown address is one of the two shapes above, each repeated base's
 * surplus occurrence count equals the number of missing suffixed addresses
 * that share that base, and the re-keyed list is a bijection onto the
 * material. The repeated occurrences (in output order) take the missing
 * addresses of their base in material (section) order. Anything else is left
 * untouched so the normal validator reports `duplicate-address` /
 * `missing-layer-item` / `unknown-address`.
 * @param {string[]} addresses - raw item addresses in output order.
 * @param {object[]} materialItems - the material's items.
 * @returns {{addresses: string[], repaired: number}} the (possibly) repaired list.
 */
function repairLayerAddresses(addresses, materialItems) {
  if (addresses.length !== materialItems.length || materialItems.length === 0) return { addresses, repaired: 0 }
  const materialSet = new Set(materialItems.map(item => item.address))
  const next = addresses.slice()
  const missingSet = new Set(materialSet)
  for (const address of next) if (missingSet.has(address)) missingSet.delete(address)

  // Pass A — a suffix was ADDED to an address that is bare in the material
  // (`thm-exr-8-s2.3` written for `thm-exr-8`). Only accepted when the bare
  // form is itself a missing material address; never when it is already used.
  let repaired = 0
  for (let index = 0; index < next.length; index += 1) {
    const address = next[index]
    if (materialSet.has(address)) continue
    const stripped = address.replace(LAYER_SECTION_SUFFIX, '')
    if (stripped !== address && materialSet.has(stripped) && missingSet.has(stripped)) {
      next[index] = stripped
      missingSet.delete(stripped)
      repaired += 1
      continue
    }
    return { addresses, repaired: 0 }
  }

  // Pass B — a suffix was DROPPED and the bare id reused for every section
  // variant. Counts are computed on the list after Pass A.
  const counts = new Map()
  for (const address of next) counts.set(address, (counts.get(address) ?? 0) + 1)
  const missing = []
  for (const item of materialItems) if (!counts.has(item.address)) missing.push(item.address)
  if (missing.length === 0) {
    if (repaired === 0) return { addresses, repaired: 0 }
    if (new Set(next).size !== materialItems.length) return { addresses, repaired: 0 }
    return { addresses: next, repaired }
  }
  const missingByBase = new Map()
  for (const address of missing) {
    const base = address.replace(LAYER_SECTION_SUFFIX, '')
    if (base === address) return { addresses, repaired: 0 }
    if (!missingByBase.has(base)) missingByBase.set(base, [])
    missingByBase.get(base).push(address)
  }
  let surplus = 0
  for (const [address, count] of counts) {
    if (count <= 1) continue
    const wanted = missingByBase.get(address)
    if (wanted === undefined || wanted.length !== count - 1) return { addresses, repaired: 0 }
    surplus += count - 1
  }
  if (surplus !== missing.length) return { addresses, repaired: 0 }
  const used = new Map()
  const resolved = next.map(address => {
    const nth = used.get(address) ?? 0
    used.set(address, nth + 1)
    if (nth === 0) return address
    return missingByBase.get(address)[nth - 1]
  })
  if (new Set(resolved).size !== materialItems.length) return { addresses, repaired: 0 }
  return { addresses: resolved, repaired: repaired + missing.length }
}

function parseLayerOutput(raw, material) {
  const ctx = makeCtx()
  const out = { ok: false, items: [], examples: [], exercises: [], errors: ctx.errors, warnings: ctx.warnings }
  const materialItems = Array.isArray(material?.items) ? material.items : []
  const materialNodes = Array.isArray(material?.nodes) ? material.nodes : []
  const materialsByAddress = new Map()
  for (const item of materialItems) {
    if (isRecord(item) && typeof item.address === 'string') materialsByAddress.set(item.address, item)
  }
  const nodeIds = new Set(materialNodes.filter(node => isRecord(node) && typeof node.id === 'string').map(node => node.id))

  if (!isRecord(raw)) {
    fail(ctx, '', 'expected-object', 'layer 输出必须是 JSON 对象')
    return out
  }
  checkKeys(ctx, '', raw, ['items'], 'layer 输出')
  if (!Array.isArray(raw.items)) {
    fail(ctx, 'items', 'invalid-type', 'layer 输出必须带 items 数组')
    return out
  }
  const rawAddresses = raw.items.map(rawItem => (isRecord(rawItem) && typeof rawItem.address === 'string' ? rawItem.address : ''))
  const repaired = repairLayerAddresses(rawAddresses, materialItems)
  if (repaired.repaired > 0) {
    ctx.warnings.push({
      path: 'items',
      code: 'repaired-address',
      message: `模型写错了 ${repaired.repaired} 个习题 address 的节后缀（漏写或多写 -s2.x）；已按材料中的同一题号与原地址无损补全。`,
    })
  }
  const seen = new Set()
  raw.items.forEach((rawItem, index) => {
    const path = `items[${index}]`
    if (!isRecord(rawItem)) {
      fail(ctx, path, 'expected-object', 'layer item 必须是对象')
      return
    }
    checkKeys(ctx, path, rawItem, ['address', 'summary', 'nodeIds'], 'layer 输出 item（只返回 address/summary/nodeIds）')
    const address = repaired.addresses[index] ?? ''
    const materialItem = materialsByAddress.get(address) ?? null
    if (materialItem === null) {
      fail(ctx, `${path}.address`, 'unknown-address', `address 不在给定材料中：${address === '' ? '(缺失)' : address}`)
      return
    }
    if (seen.has(address)) {
      fail(ctx, `${path}.address`, 'duplicate-address', `address 重复：${address}`)
      return
    }
    seen.add(address)
    const summary = textAt(ctx, `${path}.summary`, rawItem.summary, { required: true, max: MINDMAP_LIMITS.layerSummary, what: '摘要' })
    const refs = []
    if (rawItem.nodeIds !== undefined) {
      if (!Array.isArray(rawItem.nodeIds)) {
        fail(ctx, `${path}.nodeIds`, 'invalid-type', 'nodeIds 必须是数组')
      } else {
        if (rawItem.nodeIds.length > MINDMAP_LIMITS.layerNodeRefs) {
          fail(ctx, `${path}.nodeIds`, 'too-many-node-refs', `nodeIds 最多 ${MINDMAP_LIMITS.layerNodeRefs} 个`)
        }
        const localSeen = new Set()
        rawItem.nodeIds.forEach((value, refIndex) => {
          const refPath = `${path}.nodeIds[${refIndex}]`
          if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
            fail(ctx, refPath, 'invalid-node-ref', 'nodeIds 必须是知识节点 id')
            return
          }
          if (!nodeIds.has(value)) {
            fail(ctx, refPath, 'unknown-node-id', `nodeIds 指向未提供的知识节点：${value}`)
            return
          }
          if (localSeen.has(value)) {
            fail(ctx, refPath, 'duplicate-node-ref', `nodeIds 重复：${value}`)
            return
          }
          localSeen.add(value)
          refs.push(value)
        })
      }
    }
    if (summary === null) return
    const item = {
      id: address,
      address,
      kind: materialItem.kind,
      number: materialItem.number,
      label: materialItem.label,
      summary,
      nodeIds: refs,
      sectionId: materialItem.sectionId,
    }
    out.items.push(item)
  })
  for (const address of materialsByAddress.keys()) {
    if (!seen.has(address)) fail(ctx, 'items', 'missing-layer-item', `缺少对 ${address} 的概括（必须覆盖全部 ex/exr）`)
  }
  if (ctx.errors.length === 0) {
    out.ok = true
    out.items.sort((left, right) => {
      const a = materialItems.findIndex(item => item.address === left.address)
      const b = materialItems.findIndex(item => item.address === right.address)
      return a - b
    })
    out.examples = out.items.filter(item => item.kind === 'ex')
    out.exercises = out.items.filter(item => item.kind === 'exr')
  }
  return out
}

/**
 * Validate an AI layer reply against the exact material it was given.
 * Non-throwing; see {@link decodeLayerOutput} for the throwing wrapper.
 *
 * @param {unknown} raw - AI JSON `{items: [{address, summary, nodeIds}]}`.
 * @param {{items: object[], nodes: object[]}} material - from `project.buildLayerMaterial`.
 * @returns {{ok: boolean, items: object[], examples: object[], exercises: object[], errors: Array<object>, warnings: Array<object>}}
 */
export function validateLayerOutput(raw, material) {
  const parsed = parseLayerOutput(raw, material)
  return { ok: parsed.ok, items: parsed.items, examples: parsed.examples, exercises: parsed.exercises, errors: parsed.errors, warnings: parsed.warnings }
}

/**
 * Decode an AI layer reply into layer items ready for `bundle.layers`.
 * Every `ex`/`exr` in the material must be covered exactly once; `nodeIds`
 * must name nodes from `material.nodes`; unknown fields are rejected.
 * @param {unknown} raw - AI JSON `{items: [{address, summary, nodeIds}]}`.
 * @param {{items: object[], nodes: object[]}} material - from `project.buildLayerMaterial`.
 * @returns {{items: object[], examples: object[], exercises: object[]}} `examples` = kind `ex`, `exercises` = kind `exr`.
 * @throws {MindmapValidationError} when the reply is incomplete or malformed.
 */
export function decodeLayerOutput(raw, material) {
  const parsed = parseLayerOutput(raw, material)
  if (!parsed.ok) throw new MindmapValidationError(parsed.errors, parsed.warnings)
  return { items: parsed.items, examples: parsed.examples, exercises: parsed.exercises }
}

/* -------------------------------------------------------- search index -- */

function clipText(text, max) {
  const chars = [...text]
  if (chars.length <= max) return text
  return `${chars.slice(0, Math.max(0, max - 1)).join('')}…`
}

/**
 * Deterministic full-chapter search index derived from a bundle. Pure; never
 * triggers generation.
 *
 * Scope: docs of `status: 'done'` maps (title, summary, zone titles, node
 * labels, node summaries, edge labels), the title/summary of every map that
 * is not done (an ungenerated entry card only exposes those), and `done`
 * layers (one entry per item, `kind: 'layer'`). Old docs kept on a `failed`
 * or `generating` map are deliberately not indexed.
 *
 * @param {object} bundle - chapter bundle (tolerates malformed parts: skips them).
 * @returns {Array<{mapId: string, mapTitle: string, kind: 'title'|'node'|'edge'|'zone'|'layer', targetId: string, text: string, excerpt: string}>}
 *   entries in a stable order: reachable maps in atlas-first BFS order (entry
 *   order inside each parent), then orphan maps by id; per map: title, map
 *   summary, zones, nodes (label then summary), edges; layer items last.
 */
export function buildSearchIndex(bundle) {
  const index = []
  if (!isRecord(bundle) || !isRecord(bundle.maps)) return index
  const atlasId = typeof bundle.atlas === 'string' ? bundle.atlas : ATLAS_MAP_ID
  const reachable = computeReachable({ maps: bundle.maps, atlas: atlasId }, atlasId)
  const reachableSet = new Set(reachable)
  const orphans = Object.keys(bundle.maps).filter(id => !reachableSet.has(id)).sort(compareMapIds)
  const mapIds = [...reachable, ...orphans]
  const push = (map, kind, targetId, text, excerpt) => {
    if (typeof text !== 'string') return
    const clean = text.trim()
    if (clean === '') return
    index.push({
      mapId: map.id,
      mapTitle: map.title,
      kind,
      targetId,
      text: clean,
      excerpt: clipText(excerpt === undefined ? clean : excerpt, 220),
    })
  }
  for (const id of mapIds) {
    const map = bundle.maps[id]
    if (!isRecord(map)) continue
    const mapId = typeof map.id === 'string' ? map.id : id
    const mapTitle = typeof map.title === 'string' ? map.title : ''
    const base = { id: mapId, title: mapTitle }
    push(base, 'title', mapId, mapTitle, mapTitle)
    if (typeof map.summary === 'string' && map.summary.trim() !== '') {
      push(base, 'title', mapId, map.summary, map.summary)
    }
    const doc = map.status === 'done' && isRecord(map.doc) ? map.doc : null
    if (doc === null) continue
    const nodes = Array.isArray(doc.nodes) ? doc.nodes : []
    const labels = new Map()
    for (const node of nodes) {
      if (isRecord(node) && typeof node.id === 'string') labels.set(node.id, typeof node.label === 'string' ? node.label : '')
    }
    const zones = Array.isArray(doc.zones) ? doc.zones : []
    for (const zone of zones) {
      if (!isRecord(zone) || typeof zone.id !== 'string') continue
      const title = typeof zone.title === 'string' ? zone.title : ''
      push(base, 'zone', zone.id, title, title)
    }
    for (const node of nodes) {
      if (!isRecord(node) || typeof node.id !== 'string') continue
      const label = typeof node.label === 'string' ? node.label : ''
      const summary = typeof node.summary === 'string' ? node.summary : ''
      push(base, 'node', node.id, label, summary === '' ? label : `${label} — ${clipText(summary, 110)}`)
      if (summary !== '') push(base, 'node', node.id, summary, `${label}：${clipText(summary, 110)}`)
    }
    const edges = Array.isArray(doc.edges) ? doc.edges : []
    for (const edge of edges) {
      if (!isRecord(edge) || typeof edge.id !== 'string') continue
      const label = typeof edge.label === 'string' ? edge.label : ''
      const from = labels.get(edge.from) ?? ''
      const to = labels.get(edge.to) ?? ''
      push(base, 'edge', edge.id, label, `${from} → ${to}：${label}`)
    }
  }

  const atlas = own(bundle.maps, atlasId) && isRecord(bundle.maps[atlasId]) ? bundle.maps[atlasId] : { id: atlasId, title: ATLAS_TITLE }
  const layerBase = { id: atlasId, title: typeof atlas.title === 'string' ? atlas.title : ATLAS_TITLE }
  for (const key of LAYER_KEYS) {
    const layer = isRecord(bundle.layers) ? bundle.layers[key] : null
    if (!isRecord(layer) || layer.status !== 'done' || !Array.isArray(layer.items)) continue
    for (const item of layer.items) {
      if (!isRecord(item) || typeof item.id !== 'string' || typeof item.summary !== 'string') continue
      const label = typeof item.label === 'string' ? item.label : ''
      push(layerBase, 'layer', item.id, item.summary, label === '' ? item.summary : `${label}：${item.summary}`)
    }
  }
  return index
}
