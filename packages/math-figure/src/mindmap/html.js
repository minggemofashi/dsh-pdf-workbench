/**
 * Deterministic HTML renderer for the new interactive mindmap page (D-page).
 *
 * Node-only, pure, no I/O at render time (the client/style sources are read
 * once at module load). The renderer never invents geometry: it hands each
 * stored-stage `doc` to `layout.js` (`layoutDoc(doc, kind)`) and draws the
 * returned absolute coordinates as selectable HTML text nodes, HTML zones and
 * one SVG layer for the edges (with arrowheads derived from the last path
 * segment). Inline `$…$` in labels is validated + typeset through
 * `illustration/math-text.js`; anything invalid is shown as escaped plain
 * text, never injected.
 *
 * Exports (see `.dsh-scratch/mindmap-view-contract.md`):
 *   renderMindmapPage(view, { mode } = {}) -> full self-contained HTML string
 *   renderMindmapFragment(view, mapId)     -> canvas + in-canvas status bar HTML
 *
 * App mode inlines the interactive client (`html-client.js`) and the
 * stylesheet (`html-style.js` + KaTeX + WOFF2 data URLs). Export mode strips
 * every app-only block of the client and renders no edit / generate / ask /
 * delete / undo controls, so it makes no network request at all.
 *
 * Determinism: no clock, no randomness, no absolute paths. Map ids are sorted
 * (atlas first) so payload and fragments are byte-stable for the same view.
 *
 * @module math-figure/mindmap/html
 */
import { readFileSync } from 'node:fs'
import { layoutDoc, LAYOUT_METRICS, __test as layoutTest } from './layout.js'
import { validateLabelMath, renderMathHtml, splitLabel } from '../illustration/math-text.js'
import { mindmapStyleSheet } from './html-style.js'

// The studio layouts (C focus / A rail) run first and only register a factory;
// the existing core then boots and calls it when the view carries a style.
const STUDIO_CLIENT_SOURCE = readFileSync(new URL('./html-studio-client.js', import.meta.url), 'utf8')
const CLIENT_SOURCE = STUDIO_CLIENT_SOURCE + '\n' + readFileSync(new URL('./html-client.js', import.meta.url), 'utf8')

const ATLAS_FALLBACK = 'm-atlas'
const MAP_KINDS = ['atlas', 'chain', 'inner']
const NODE_ROLES = ['core', 'key', 'question', 'counterexample', 'warning', 'normal']
const EDGE_KINDS = ['implies', 'reduces', 'equiv', 'compare', 'counter', 'condition', 'apply']
const LAYER_KEYS = ['examples', 'exercises']
const LAYER_STATUSES = ['none', 'generating', 'done', 'failed']

const STATUS_LABEL = Object.freeze({ none: '未生成', generating: '生成中…', done: '已生成', failed: '失败' })
const ROLE_LABEL = Object.freeze({
  core: '核心问题', key: '关键结论', question: '疑问', counterexample: '反例', warning: '易错点', normal: '节点',
})
const EDGE_LABEL = Object.freeze({
  implies: '推出', reduces: '化归', equiv: '等价', compare: '比较', counter: '反例', condition: '条件失效', apply: '应用',
})
const LAYER_LABEL = Object.freeze({ examples: '例题', exercises: '习题' })
const KIND_LABEL = Object.freeze({ atlas: '章总览', chain: '链图', inner: '内图' })

const HTML_ESCAPE = Object.freeze({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })

/** Escape text for HTML text and double/single-quoted attribute contexts. */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/gu, ch => HTML_ESCAPE[ch])
}
const esc = escapeHtml

/** JSON for an inline `<script type="application/json">` block: `<` / `>` / `&` are unicode-escaped. */
function jsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</gu, '\\u003c')
    .replace(/>/gu, '\\u003e')
    .replace(/&/gu, '\\u0026')
    .replace(/\u2028/gu, '\\u2028')
    .replace(/\u2029/gu, '\\u2029')
}

function isObj(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function str(value, fallback = '') {
  return typeof value === 'string' ? value : fallback
}
function nonNegInt(value, fallback = 0) {
  return Number.isInteger(value) && value >= 0 ? value : fallback
}
function n2(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0'
  return String(Math.round(n * 100) / 100)
}
function oneLine(value, max = 160) {
  const clean = String(value ?? '').replace(/\s+/gu, ' ').trim()
  return clean.length <= max ? clean : `${clean.slice(0, Math.max(0, max - 1))}…`
}
function escAttr(value) {
  return esc(value)
}

/* ---------------------------------------------------------------- icons -- */

const ICON_PATHS = Object.freeze({
  logo: '<rect x="2" y="2.4" width="5" height="3.6" rx="1"/><rect x="9" y="2.4" width="5" height="3.6" rx="1"/><rect x="5.5" y="10" width="5" height="3.6" rx="1"/><path d="M4.5 6v2.4H8V10M11.5 6v6.4"/>',
  search: '<circle cx="7" cy="7" r="4.1"/><path d="M10.1 10.1 13.8 13.8"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  chevronUp: '<path d="M3.2 10 8 5.2 12.8 10"/>',
  chevronDown: '<path d="M3.2 6 8 10.8 12.8 6"/>',
  chevronRight: '<path d="M6 3.2 10.8 8 6 12.8"/>',
  plus: '<path d="M8 3.2v9.6M3.2 8h9.6"/>',
  minus: '<path d="M3.2 8h9.6"/>',
  fit: '<path d="M2.6 6V2.6H6M10 2.6h3.4V6M13.4 10v3.4H10M6 13.4H2.6V10"/>',
  focus: '<path d="M2.6 6V2.6H6M10 2.6h3.4V6M13.4 10v3.4H10M6 13.4H2.6V10"/><circle cx="8" cy="8" r="1.5" fill="currentColor" stroke="none"/>',
  edit: '<path d="M10.6 2.6l2.8 2.8-7.4 7.4-3.5.7.7-3.5z"/><path d="M9 4.2l2.8 2.8"/>',
  spark: '<path d="M7.2 2.2l1.2 3.2 3.2 1.2-3.2 1.2-1.2 3.2-1.2-3.2L2.8 6.6l3.2-1.2z"/><path d="M12.3 10.2l.65 1.75 1.75.65-1.75.65-.65 1.75-.65-1.75-1.75-.65 1.75-.65z"/>',
  refresh: '<path d="M13.2 8a5.2 5.2 0 1 1-1.55-3.7"/><path d="M13.2 2.6v3.2h-3.2"/>',
  retry: '<path d="M2.8 8a5.2 5.2 0 1 0 1.55-3.7"/><path d="M2.8 2.6v3.2h3.2"/>',
  open: '<path d="M2.8 8h9.4M8.6 4l4 4-4 4"/>',
  download: '<path d="M8 2.2v7.6"/><path d="M5 7.1 8 10.1l3-3"/><path d="M2.8 12.9h10.4"/>',
  ask: '<path d="M2.6 4.1c0-.9.7-1.6 1.6-1.6h7.6c.9 0 1.6.7 1.6 1.6v4.6c0 .9-.7 1.6-1.6 1.6H7.6L4 13.2v-2.9c-.9-.2-1.4-.9-1.4-1.7z"/><path d="M8 4.2l.75 1.75L10.5 6.7l-1.75.75L8 9.2l-.75-1.75L5.5 6.7l1.75-.75z"/>',
  warn: '<path d="M8 2.4l6.2 11.2H1.8z"/><path d="M8 6.3v3.1M8 11.4v.2"/>',
  layers: '<path d="M8 2.4l5.6 2.9L8 8.2 2.4 5.3z"/><path d="M2.4 8.2 8 11.1l5.6-2.9M2.4 11l5.6 2.9 5.6-2.9"/>',
})

/** Inline stroke icon (decorative; callers supply the accessible label). */
function icon(name) {
  const body = ICON_PATHS[name] || ICON_PATHS.spark
  return `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`
}

/* ------------------------------------------------------------ rich text -- */

/** @type {Map<string, string>} */
const RICH_CACHE = new Map()

/**
 * Render a label/summary/edge label: plain text is escaped; valid inline
 * `$…$` / `$$…$$` math is typeset by the vendored KaTeX; any invalid or
 * untrusted math falls back to escaped plain text (never throws).
 */
function richText(text) {
  const key = String(text ?? '')
  const cached = RICH_CACHE.get(key)
  if (cached !== undefined) return cached
  let out
  if (!key.includes('$')) {
    out = esc(key)
  } else {
    out = null
    try {
      const ctx = { errors: [] }
      validateLabelMath(key, 'label', ctx)
      if (ctx.errors.length === 0) {
        const parsed = splitLabel(key)
        if (parsed.error === null) {
          let html = ''
          let ok = true
          for (const segment of parsed.segments) {
            if (segment.type === 'text') {
              html += esc(segment.value)
            } else {
              try {
                html += `<span class="mi-math">${renderMathHtml(segment.tex, segment.display)}</span>`
              } catch {
                ok = false
                break
              }
            }
          }
          out = ok ? html : esc(key)
        }
      }
    } catch {
      out = null
    }
    if (out === null) out = esc(key)
  }
  if (RICH_CACHE.size < 6000) RICH_CACHE.set(key, out)
  return out
}

/** Wrap pre-wrapped layout lines as non-wrapping block spans (math lines may overflow visibly). */
function renderLines(lines, extraClass) {
  const list = Array.isArray(lines) && lines.length > 0 ? lines : ['']
  const cls = extraClass || 'mm-line'
  return list.map(line => {
    const inner = richText(line)
    const hasMath = inner.includes('class="mi-math"')
    return `<span class="${cls}${hasMath ? ' mm-line--math' : ''}">${inner}</span>`
  }).join('')
}

/** True when every `$…$` segment inside these already-wrapped lines is self-contained + valid. */
function linesMathSafe(lines) {
  for (const line of lines) {
    if (typeof line !== 'string' || !line.includes('$')) continue
    try {
      const ctx = { errors: [] }
      validateLabelMath(line, 'label', ctx)
      if (ctx.errors.length > 0) return false
    } catch {
      return false
    }
  }
  return true
}

/**
 * Math-aware re-wrap for a text whose layout lines cut through a `$…$` segment.
 *
 * layout.js wraps raw text by estimated width and knows nothing about math, so
 * a summary like `…反例：$\mathbb{Z}_6$` can end a line with `$\` and start the
 * next with `mathbb{Z}_6$`; validating each layout line separately would then
 * fail and show raw TeX. We greedily re-wrap with the same width estimate,
 * treating each math segment as one atomic unit and keeping the layout's line
 * budget (`maxLines` = number of lines the node/edge height was reserved for).
 * Returns null when the text has no math, its math is invalid, or the result
 * would not fit the reserved line count (callers keep the layout lines).
 */
function wrapMathAware(text, maxWidth, fontSize, maxLines) {
  const full = String(text ?? '').replace(/\r\n?/gu, '\n').trim()
  if (!full.includes('$') || maxLines < 1) return null
  let parsed
  try {
    const ctx = { errors: [] }
    validateLabelMath(full, 'label', ctx)
    if (ctx.errors.length > 0) return null
    parsed = splitLabel(full)
  } catch {
    return null
  }
  if (parsed.error !== null || !parsed.hasMath) return null
  const units = []
  for (const segment of parsed.segments) {
    if (segment.type === 'text') {
      for (const ch of segment.value) {
        units.push({ math: false, text: ch, w: layoutTest.estimateTextWidth(ch, fontSize) })
      }
    } else {
      const raw = segment.display ? `$$${segment.tex}$$` : `$${segment.tex}$`
      // Mirrors layout.js: it measured the raw TeX source (delimiters included).
      units.push({ math: true, text: raw, w: layoutTest.estimateTextWidth(raw, fontSize) })
    }
  }
  const lines = []
  let line = ''
  let width = 0
  for (const unit of units) {
    if (!unit.math && unit.text === '\n') {
      if (line !== '') { lines.push(line.replace(/\s+$/u, '')); line = ''; width = 0 }
      continue
    }
    if (!unit.math && (unit.text === ' ' || unit.text === '\t')) {
      if (line === '') continue
      if (width + unit.w > maxWidth) {
        lines.push(line.replace(/\s+$/u, ''))
        line = ''
        width = 0
        continue
      }
      line += ' '
      width += unit.w
      continue
    }
    if (line !== '' && width + unit.w > maxWidth) {
      lines.push(line.replace(/\s+$/u, ''))
      line = ''
      width = 0
    }
    line += unit.text
    width += unit.w
  }
  if (line !== '' || lines.length === 0) lines.push(line.replace(/\s+$/u, ''))
  if (lines.length > maxLines) return null
  return lines
}

/**
 * Render already-wrapped layout lines, repairing the rare case where layout
 * broke a math segment across lines (see wrapMathAware). Lines stay byte-stable
 * and keep the layout's line count, so node/edge heights do not change.
 */
function renderRichLines(text, lines, maxWidth, fontSize) {
  const base = Array.isArray(lines) && lines.length > 0 ? lines : ['']
  if (!base.some(line => typeof line === 'string' && line.includes('$'))) return renderLines(base)
  if (linesMathSafe(base)) return renderLines(base)
  let chosen = base
  try {
    const wrapped = wrapMathAware(text, maxWidth, fontSize, base.length)
    if (wrapped !== null && wrapped.length > 0 && linesMathSafe(wrapped)) chosen = wrapped
  } catch {
    chosen = base
  }
  return renderLines(chosen)
}

/* ------------------------------------------------------------- view prep -- */

function normalizeStatus(value) {
  return value === 'generating' || value === 'done' || value === 'failed' ? value : 'none'
}

function sanitizeGenerator(value) {
  if (!isObj(value)) return null
  const out = {}
  for (const key of ['name', 'version', 'promptVersion', 'layoutVersion']) {
    if (typeof value[key] === 'string' || typeof value[key] === 'number') out[key] = value[key]
  }
  return out
}

function normalizeLayers(raw) {
  const src = isObj(raw) ? raw : {}
  const out = {}
  for (const key of LAYER_KEYS) {
    const layer = isObj(src[key]) ? src[key] : {}
    const status = LAYER_STATUSES.includes(layer.status) ? layer.status : 'none'
    const items = []
    if (Array.isArray(layer.items)) {
      for (const it of layer.items) {
        if (!isObj(it) || typeof it.id !== 'string' || it.id === '') continue
        const kind = it.kind === 'exr' ? 'exr' : it.kind === 'ex' ? 'ex' : (key === 'examples' ? 'ex' : 'exr')
        items.push({
          id: it.id,
          address: str(it.address),
          kind,
          number: str(it.number),
          label: str(it.label),
          summary: str(it.summary),
          nodeIds: Array.isArray(it.nodeIds) ? it.nodeIds.filter(id => typeof id === 'string') : [],
          sectionId: str(it.sectionId),
        })
      }
    }
    out[key] = { status, error: str(layer.error), items }
  }
  return out
}

const SEARCH_KINDS = ['title', 'node', 'edge', 'zone', 'layer']

function normalizeSearchIndex(raw, maps) {
  if (!Array.isArray(raw)) return []
  const out = []
  for (const entry of raw) {
    if (!isObj(entry)) continue
    const mapId = str(entry.mapId)
    const kind = SEARCH_KINDS.includes(entry.kind) ? entry.kind : null
    const targetId = str(entry.targetId)
    const text = str(entry.text).trim()
    if (!mapId || !kind || !targetId || text === '') continue
    if (!isObj(maps[mapId])) continue
    const excerpt = str(entry.excerpt).trim()
    out.push({
      mapId,
      mapTitle: str(entry.mapTitle) || str(maps[mapId].title) || (maps[mapId].kind === 'atlas' ? '本章思维导图' : '未命名图'),
      kind,
      targetId,
      text,
      excerpt: excerpt || text,
    })
  }
  return out
}

/**
 * Stable key for a pre-rendered search excerpt. D2's map-view poll replaces
 * `searchIndex` wholesale and does not carry `searchRich`; the client keeps
 * the initial dictionary and looks entries up by this content key, so
 * unchanged entries keep their KaTeX excerpts after a poll.
 */
function searchEntryKey(entry) {
  return [entry.mapId, entry.kind, entry.targetId, entry.excerpt || entry.text || ''].join('\u0001')
}

/**
 * Pre-render search excerpts that contain math (KaTeX HTML) so the result list
 * shows typeset formulas rather than raw `$…$`. Only entries whose math
 * actually rendered are included; everything else stays plain text highlighted
 * by the client. Invalid/untrusted math falls back to the normal text path.
 */
function buildSearchRich(searchIndex) {
  const out = {}
  for (const entry of searchIndex) {
    const excerpt = entry.excerpt || entry.text || ''
    if (!excerpt.includes('$')) continue
    const html = richText(excerpt)
    if (html.includes('class="mi-math"')) out[searchEntryKey(entry)] = html
  }
  return out
}

function emptyAtlasMap(id) {
  return { id, kind: 'atlas', title: '本章思维导图', summary: '', status: 'none', rev: 0 }
}

/**
 * Normalize an arbitrary view into the exact shape this module renders from.
 * Defensive: never throws, never mutates the input; only allowlisted fields
 * are copied into the embedded payload (no stray local paths from providers).
 */
function normalizeView(raw, overrideMode) {
  const src = isObj(raw) ? raw : {}
  const mode = overrideMode === 'export' || overrideMode === 'app'
    ? overrideMode
    : (src.mode === 'export' ? 'export' : 'app')

  const srcMaps = isObj(src.maps) ? src.maps : {}
  const mapIds = Object.keys(srcMaps).filter(id => isObj(srcMaps[id])).sort()
  let atlasId = str(src.atlas)
  if (!isObj(srcMaps[atlasId])) atlasId = isObj(srcMaps[ATLAS_FALLBACK]) ? ATLAS_FALLBACK : ATLAS_FALLBACK
  if (!atlasId) atlasId = ATLAS_FALLBACK

  const maps = {}
  maps[atlasId] = isObj(srcMaps[atlasId]) ? srcMaps[atlasId] : emptyAtlasMap(atlasId)
  for (const id of mapIds) {
    if (id === atlasId) continue
    maps[id] = srcMaps[id]
  }

  const initialMapId = typeof src.initialMapId === 'string' && isObj(maps[src.initialMapId])
    ? src.initialMapId
    : atlasId
  const theme = src.theme === 'dark' ? 'dark' : 'light'
  // `legacy` is only for old D2/raw callers and old tests; the live routes
  // always supply `focus` (C, default) or `rail` (A).
  const style = src.style === 'rail' ? 'rail' : src.style === 'focus' ? 'focus' : 'legacy'
  const exerciseUrlBaseRaw = str(src.exerciseUrlBase, '/pdfdesk/chapter-exercises')
  // Only same-origin relative paths are accepted, so an external URL can never
  // leak into the self-contained page (and export stays network-free).
  const exerciseUrlBase = exerciseUrlBaseRaw.startsWith('/') && !exerciseUrlBaseRaw.startsWith('//')
    ? exerciseUrlBaseRaw
    : '/pdfdesk/chapter-exercises'

  return {
    book: str(src.book),
    code: str(src.code),
    bookTitle: str(src.bookTitle),
    chapterTitle: str(src.chapterTitle),
    theme,
    style,
    mode,
    rev: nonNegInt(src.rev, 0),
    atlas: atlasId,
    initialMapId,
    maps,
    layers: normalizeLayers(src.layers),
    searchIndex: normalizeSearchIndex(src.searchIndex, maps),
    generator: sanitizeGenerator(src.generator),
    sourceHash: str(src.sourceHash),
    exerciseUrlBase,
  }
}

/** Ordered map ids: atlas first, then ascending (deterministic). */
function orderedMapIds(norm) {
  return [norm.atlas, ...Object.keys(norm.maps).filter(id => id !== norm.atlas).sort()]
}

/** BFS over entry `mapRef`s from the atlas: returns parent links + reachable set. */
function parentLinks(maps, atlasId) {
  const prev = {}
  const seen = new Set()
  if (!isObj(maps[atlasId])) return { prev, seen }
  seen.add(atlasId)
  const queue = [atlasId]
  while (queue.length > 0) {
    const cur = queue.shift()
    const map = maps[cur]
    const nodes = isObj(map) && isObj(map.doc) && Array.isArray(map.doc.nodes) ? map.doc.nodes : []
    for (const node of nodes) {
      if (!isObj(node) || node.entry !== true || typeof node.mapRef !== 'string') continue
      const ref = node.mapRef
      if (!isObj(maps[ref]) || seen.has(ref)) continue
      seen.add(ref)
      prev[ref] = cur
      queue.push(ref)
    }
  }
  return { prev, seen }
}

/** Atlas → … → current path for breadcrumbs; orphans fall back to atlas + self. */
function crumbInfo(norm, mapId) {
  const atlas = norm.atlas
  if (!isObj(norm.maps[mapId])) return { ids: [atlas], orphan: false, missing: true }
  if (mapId === atlas) return { ids: [atlas], orphan: false, missing: false }
  const { prev, seen } = parentLinks(norm.maps, atlas)
  if (!seen.has(mapId)) return { ids: [atlas, mapId], orphan: true, missing: false }
  const ids = []
  const guard = new Set()
  let cur = mapId
  while (cur && !guard.has(cur)) {
    guard.add(cur)
    ids.unshift(cur)
    cur = prev[cur]
  }
  if (ids[0] !== atlas) ids.unshift(atlas)
  return { ids, orphan: false, missing: false }
}

function mapTitleOf(map, fallback = '未命名图') {
  if (!isObj(map)) return fallback
  const title = str(map.title).trim()
  if (title !== '') return title
  return map.kind === 'atlas' ? '本章思维导图' : fallback
}

function buildState(maps) {
  const state = {}
  for (const id of Object.keys(maps)) {
    const map = maps[id]
    if (!isObj(map)) continue
    state[id] = {
      status: normalizeStatus(map.status),
      rev: nonNegInt(map.rev, 0),
      stale: map.stale === true,
      orphan: map.orphan === true,
      hasPrev: isObj(map.prev) || Array.isArray(map.prev),
      error: str(map.error),
    }
  }
  return state
}

/* --------------------------------------------------------- small pieces -- */

function statusBadge(status, { small = false, target = false, label = '' } = {}) {
  const st = normalizeStatus(status)
  const spin = st === 'generating' ? '<span class="mm-spinner" aria-hidden="true"></span>' : '<span class="mm-badge-dot" aria-hidden="true"></span>'
  const attrs = `class="mm-badge mm-badge--${st}${small ? ' mm-badge--sm' : ''}" data-mm-badge="${target ? 'target' : 'status'}" data-mm-status="${st}"`
  return `<span ${attrs}>${spin}${esc(label || STATUS_LABEL[st])}</span>`
}

function chineseNumeral(n) {
  const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']
  if (!Number.isInteger(n) || n < 0 || n >= 100) return String(n)
  if (n < 10) return digits[n]
  if (n === 10) return '十'
  if (n < 20) return `十${digits[n - 10]}`
  const tens = Math.floor(n / 10)
  const ones = n % 10
  return `${digits[tens]}十${ones === 0 ? '' : digits[ones]}`
}

/**
 * Display number for a layer item.
 *
 * D1 puts the human-readable number in `item.label` (`例 1`, `例`, `习题 2.2·1`,
 * `习题二·3`, …) and the AI one-line summary in `item.summary`. We keep that
 * authoritative label and only normalize its spacing / numeral style so the
 * visible chips read `例 2.1` and `习题二 · 3`; if a caller omits `label` we
 * fall back to deriving the group from `sectionId` + `number`.
 */
function layerNumber(item, layerKey) {
  const raw = String(item.number ?? '').trim()
  const label = String(item.label ?? '').trim()
  const isExample = item.kind === 'ex' || (item.kind !== 'exr' && layerKey === 'examples')
  if (isExample) {
    if (label !== '') return label.replace(/\s+/gu, ' ')
    if (raw === '') return '例'
    return /^例/u.test(raw) ? raw : `例 ${raw}`
  }
  const exr = /^习题\s*(\d+)((?:\.\d+)*)\s*·\s*(.+)$/u.exec(label)
  if (exr !== null) {
    const chapter = exr[1]
    const rest = exr[2]
    const num = exr[3]
    if (rest === '') return `习题${chineseNumeral(Number(chapter))} · ${num}`
    return `习题 ${chapter}${rest} · ${num}`
  }
  const plain = /^习题\s*(\d+)((?:\.\d+)*)$/u.exec(label)
  if (plain !== null && plain[2] === '') return `习题${chineseNumeral(Number(plain[1]))}`
  if (label !== '') return label.replace(/\s*·\s*/gu, ' · ').replace(/\s+/gu, ' ').trim()
  if (/^习\s*题/u.test(raw) || raw.includes('·')) return raw
  const sid = String(item.sectionId ?? '')
  const match = /^s-(.+)$/u.exec(sid)
  let group = match ? match[1] : sid
  let lead = ''
  if (/^\d+$/u.test(group)) {
    const n = Number(group)
    if (Number.isInteger(n) && n > 0 && n < 100) group = chineseNumeral(n)
  } else if (group !== '') {
    group = group.replace(/-/gu, '.')
    lead = ' '
  }
  if (raw === '') return group === '' ? '习题' : `习题${lead}${group}`
  return group === '' ? `习题 · ${raw}` : `习题${lead}${group} · ${raw}`
}

function nodeLabelMap(norm) {
  const map = norm.maps[norm.atlas]
  const out = new Map()
  const nodes = isObj(map) && isObj(map.doc) && Array.isArray(map.doc.nodes) ? map.doc.nodes : []
  for (const node of nodes) {
    if (isObj(node) && typeof node.id === 'string') out.set(node.id, str(node.label) || str(node.summary))
  }
  return out
}

function arrowPath(points) {
  if (!Array.isArray(points) || points.length < 2) return ''
  const end = points[points.length - 1]
  let prev = points[points.length - 2]
  for (let i = points.length - 2; i >= 0; i -= 1) {
    const p = points[i]
    if (Math.hypot(p.x - end.x, p.y - end.y) > 0.5) { prev = p; break }
  }
  let dx = end.x - prev.x
  let dy = end.y - prev.y
  const len = Math.hypot(dx, dy) || 1
  dx /= len
  dy /= len
  const size = 8
  const half = 4.3
  const bx = end.x - dx * size
  const by = end.y - dy * size
  const nx = -dy
  const ny = dx
  return `M ${n2(end.x)} ${n2(end.y)} L ${n2(bx + nx * half)} ${n2(by + ny * half)} L ${n2(bx - nx * half)} ${n2(by - ny * half)} Z`
}

/* ------------------------------------------------------------- fragments -- */

function emptyWorldHtml(kind, title, desc, actions, note, error = false) {
  return `<div class="mm-empty${error ? ' mm-empty--error' : ''}" data-mm-empty="${esc(kind)}" style="width:720px;height:300px" role="group" aria-label="${esc(title)}">`
    + `<div class="mm-empty-icon" aria-hidden="true">${icon(error ? 'warn' : kind === 'missing-map' ? 'layers' : 'logo')}</div>`
    + `<h2 class="mm-empty-title">${esc(title)}</h2>`
    + `<p class="mm-empty-desc">${esc(desc)}</p>`
    + (actions ? `<div class="mm-empty-actions">${actions}</div>` : '')
    + (note ? `<p class="mm-empty-note">${esc(note)}</p>` : '')
    + '</div>'
}

function renderEmptyWorld(norm, map, mapId, mode) {
  const app = mode === 'app'
  const atlas = mapId === norm.atlas
  const status = normalizeStatus(map.status)
  const title = mapTitleOf(map, '这张图')
  if (status === 'generating') {
    const actions = app
      ? `<button type="button" class="mm-btn mm-btn--primary" disabled aria-busy="true" data-mm-generate="${esc(mapId)}" data-mm-mode="new"><span class="mm-spinner" aria-hidden="true"></span>生成中…</button>`
      : ''
    return emptyWorldHtml('generating', atlas ? '章总览正在生成…' : '这张图正在生成…',
      '生成在后台继续，可以先离开或切换页面，稍后回来查看。', actions,
      app ? '完成后会在下一次同步时自动出现，不需要手动刷新。' : '离线导出只包含已生成内容。')
  }
  if (status === 'failed') {
    const reason = str(map.error).trim()
    const actions = app
      ? `<button type="button" class="mm-btn mm-btn--primary" data-mm-generate="${esc(mapId)}" data-mm-mode="retry">${icon('retry')}重试</button>`
      : ''
    return emptyWorldHtml('failed', '生成没有成功',
      reason === '' ? '这次生成失败了，没有可显示的内容。' : `原因：${reason}`,
      actions, app ? '重试会重新发起生成；失败不会影响其它图。' : '离线导出不含生成操作。', true)
  }
  const actions = app
    ? `<button type="button" class="mm-btn mm-btn--primary" data-mm-generate="${esc(mapId)}" data-mm-mode="new">${icon('spark')}${atlas ? '生成本章导图' : '生成这张图'}</button>`
    : ''
  if (atlas) {
    return emptyWorldHtml('none', '本章思维导图还没有生成',
      '生成章总览后，会在这里按逻辑链展开；内图按需生成，不会一次全部调用。',
      actions, app ? '生成需要调用模型；开始后可以离开，后台会继续。' : '这是一份离线导出：只包含已生成的内容。')
  }
  return emptyWorldHtml('none', '这张内图还没有展开',
    `入口卡「${title}」还没有生成内容。它按需创建，不会随章总览一起生成。`,
    actions, app ? '点击“生成”才会发起；打开入口卡本身不会触发生成。' : '未展开的内图：离线导出只包含已生成内容。')
}

function renderBrokenWorld(map, error, mode) {
  const message = error && typeof error.message === 'string' ? error.message : '布局计算失败'
  const note = mode === 'app' ? '可在编辑面板用高级 JSON 修正后应用；旧内容没有被删除。' : '离线导出不包含可修复内容的编辑入口。'
  return emptyWorldHtml('layout-error', '这张图暂时无法渲染',
    `图内容没有通过渲染校验：${oneLine(message, 300)}`, '', note, true)
}

/** Missing mapId fragment: safe empty state, never throws (contract §3). */
function renderMissingFragment(mapId) {
  const title = '这张图不存在'
  const world = emptyWorldHtml('missing-map', title, '它可能已被删除，或链接指向了旧版本。返回章总览继续查看。', '', '')
    .replace('data-mm-empty="missing-map"', `data-mm-empty="missing-map" data-mm-missing="${esc(mapId)}"`)
  return `<div class="mm-canvas" data-mm-canvas data-mm-map-id="${esc(mapId)}" data-mm-map-kind="atlas" data-mm-width="720" data-mm-height="300" data-mm-status="none">`
    + `<div class="mm-world" data-mm-world style="width:720px;height:300px;transform:translate(24px,24px)">${world}</div>`
    + '<div class="mm-mapbar" data-mm-mapbar></div></div>'
}

function renderNode(norm, node, mode) {
  const role = NODE_ROLES.includes(node.role) ? node.role : 'normal'
  const entry = node.entry === true
  const label = str(node.label)
  const summary = str(node.summary)
  const x = Number(node.x) || 0
  const y = Number(node.y) || 0
  const w = Number(node.w) || 236
  const h = Number(node.h) || 72
  const cls = ['mm-node', `mm-role--${role}`, entry ? 'mm-entry' : ''].filter(Boolean).join(' ')
  const titleAttr = [label, summary].filter(Boolean).join('\n')
  const aria = `${entry ? '入口卡' : '节点'}：${oneLine(label, 160)}${ROLE_LABEL[role] && role !== 'normal' ? `。${ROLE_LABEL[role]}` : ''}`
  const contentW = Math.max(40, w - LAYOUT_METRICS.nodePadX * 2)
  const labelLines = Array.isArray(node.labelLines) && node.labelLines.length > 0 ? node.labelLines : [label]
  const summaryHtml = Array.isArray(node.summaryLines) && node.summaryLines.length > 0
    ? `<div class="mm-node-summary">${renderRichLines(summary, node.summaryLines, contentW, LAYOUT_METRICS.summaryFont)}</div>`
    : ''
  const footer = entry ? renderEntryFooter(norm, node, mode) : ''
  return `<div class="${cls}" data-mm-node-id="${esc(node.id)}" data-mm-kind="${entry ? 'entry' : 'node'}" data-mm-role="${role}" data-mm-entry="${entry ? '1' : '0'}" data-mm-x="${n2(x)}" data-mm-y="${n2(y)}" data-mm-w="${n2(w)}" data-mm-h="${n2(h)}"${entry && typeof node.mapRef === 'string' ? ` data-mm-ref="${esc(node.mapRef)}"` : ''} style="left:${n2(x)}px;top:${n2(y)}px;width:${n2(w)}px;height:${n2(h)}px" role="button" tabindex="0" aria-selected="false" aria-label="${esc(aria)}" title="${esc(titleAttr)}">`
    + `<div class="mm-node-label">${renderRichLines(label, labelLines, contentW, LAYOUT_METRICS.labelFont)}</div>`
    + summaryHtml + footer + '</div>'
}

/** Entry-card footer: status badge + independent SVG icon buttons (generation only here). */
function renderEntryFooter(norm, node, mode) {
  const app = mode === 'app'
  const f = isObj(node.footer) ? node.footer : null
  if (f === null) return ''
  const ref = typeof node.mapRef === 'string' ? node.mapRef : ''
  const target = ref !== '' && isObj(norm.maps[ref]) ? norm.maps[ref] : null
  const status = target ? normalizeStatus(target.status) : 'none'
  const canOpen = !!(target && isObj(target.doc))
  const targetTitle = target ? mapTitleOf(target, '内图') : ''
  let badges = statusBadge(status, { small: true, target: true })
  if (target && target.stale === true) badges += '<span class="mm-badge mm-badge--stale mm-badge--sm"><span class="mm-badge-dot" aria-hidden="true"></span>可能过期</span>'
  let actions = ''
  if (canOpen) {
    actions += `<button type="button" class="mm-mini-btn" data-mm-open="${esc(ref)}" aria-label="打开内图：${esc(targetTitle)}" title="打开内图：${esc(targetTitle)}">${icon('open')}</button>`
  }
  if (app) {
    if (!ref || !target) {
      actions += '<span class="mm-mini-note">内图不可用</span>'
    } else if (status === 'generating') {
      actions += `<button type="button" class="mm-mini-btn is-busy" disabled aria-busy="true" aria-label="生成中：${esc(targetTitle)}" title="生成中…"><span class="mm-spinner" aria-hidden="true"></span></button>`
    } else if (status !== 'done') {
      // Done maps open from the primary button above. Rebuilding is a
      // deliberate action in the edit panel, never a refresh-looking icon
      // that starts a paid model call on first click.
      const genMode = status === 'failed' ? 'retry' : 'new'
      const genLabel = status === 'failed' ? '重试生成内图' : '生成内图'
      const genIcon = 'spark'
      actions += `<button type="button" class="mm-mini-btn mm-generate-btn" data-mm-generate="${esc(ref)}" data-mm-mode="${genMode}" aria-label="${genLabel}：${esc(targetTitle)}" title="${genLabel}">${icon(genIcon)}</button>`
    }
  } else if (!canOpen) {
    actions += '<span class="mm-mini-note">未展开</span>'
  }
  const left = n2((Number(f.x) || 0) - (Number(node.x) || 0))
  const top = n2((Number(f.y) || 0) - (Number(node.y) || 0))
  const width = n2(Number(f.w) || 240)
  const height = n2(Number(f.h) || 28)
  return `<div class="mm-entry-foot" data-mm-entry-foot style="left:${left}px;top:${top}px;width:${width}px;height:${height}px">${badges}<span class="mm-foot-actions">${actions}</span></div>`
}

function renderEdge(edge) {
  const kind = EDGE_KINDS.includes(edge.kind) ? edge.kind : 'implies'
  const label = str(edge.label)
  const lines = Array.isArray(edge.labelLines) && edge.labelLines.length > 0 ? edge.labelLines : [label]
  const lx = (Number(edge.labelX) || 0) - (Number(edge.labelW) || 0) / 2
  const ly = (Number(edge.labelY) || 0) - (Number(edge.labelH) || 0) / 2
  const kindLabel = EDGE_LABEL[kind] || '关系'
  const aria = `边：${oneLine(label, 160)}（${kindLabel}）`
  const d = esc(str(edge.path))
  const arrow = arrowPath(edge.points)
  const g = `<g class="mm-edge mm-edge--${kind}" data-mm-edge-id="${esc(edge.id)}" data-mm-kind="edge" tabindex="0" role="button" aria-label="${esc(aria)}">`
    + `<title>${esc(kindLabel)}：${esc(label)}</title>`
    + `<path class="mm-edge-hit" d="${d}"/>`
    + `<path class="mm-edge-line" d="${d}"/>`
    + (arrow ? `<path class="mm-edge-arrow" d="${arrow}"/>` : '')
    + '</g>'
  const labelHtml = `<div class="mm-edge-label mm-edge--${kind}" data-mm-edge-id="${esc(edge.id)}" data-mm-kind="edge" data-mm-cx="${n2(Number(edge.labelX) || 0)}" data-mm-cy="${n2(Number(edge.labelY) || 0)}" style="left:${n2(lx)}px;top:${n2(ly)}px;width:${n2(Number(edge.labelW) || 0)}px;height:${n2(Number(edge.labelH) || 0)}px" aria-hidden="true" title="${esc(label)}"><div class="mm-edge-label-inner">${renderRichLines(label, lines, LAYOUT_METRICS.edgeLabelMaxWidth, LAYOUT_METRICS.edgeLabelFont)}</div></div>`
  return { svg: g, label: labelHtml }
}

function renderWorld(norm, map, geo, mode) {
  const width = Number(geo.width) || 0
  const height = Number(geo.height) || 0
  const zones = Array.isArray(geo.zones) ? geo.zones : []
  const edges = Array.isArray(geo.edges) ? geo.edges : []
  const nodes = Array.isArray(geo.nodes) ? geo.nodes : []

  const zonesHtml = zones.map(zone => {
    const tone = Math.abs(Number(zone.colorIndex) || 0) % 6
    const title = str(zone.title)
    return `<div class="mm-zone mm-zone--tone${tone}" data-mm-zone-id="${esc(zone.id)}" data-mm-kind="zone" data-mm-x="${n2(zone.x)}" data-mm-y="${n2(zone.y)}" data-mm-w="${n2(zone.w)}" data-mm-h="${n2(zone.h)}" style="left:${n2(zone.x)}px;top:${n2(zone.y)}px;width:${n2(zone.w)}px;height:${n2(zone.h)}px" role="button" tabindex="0" aria-label="分区：${esc(title)}" title="分区：${esc(title)}"><div class="mm-zone-title">${renderRichLines(title, zone.titleLines, Math.max(40, (Number(zone.w) || 100) - LAYOUT_METRICS.zonePadX * 2), LAYOUT_METRICS.zoneTitleFont)}</div></div>`
  }).join('')

  const edgeParts = edges.map(renderEdge)
  const svg = edgeParts.length > 0
    ? `<svg class="mm-edges" width="${n2(width)}" height="${n2(height)}" viewBox="0 0 ${n2(width)} ${n2(height)}" role="group" aria-label="关系边（${edgeParts.length} 条）">${edgeParts.map(p => p.svg).join('')}</svg>`
    : ''
  const labelsHtml = edgeParts.map(p => p.label).join('')
  const nodesHtml = nodes.map(node => renderNode(norm, node, mode)).join('')
  return zonesHtml + svg + labelsHtml + nodesHtml
}

function renderLayersRail(norm, mode) {
  const app = mode === 'app'
  const labels = nodeLabelMap(norm)
  const sections = LAYER_KEYS.map(key => {
    const layer = norm.layers[key]
    const status = normalizeStatus(layer.status)
    const items = Array.isArray(layer.items) ? layer.items : []
    const title = LAYER_LABEL[key]
    const markCls = key === 'examples' ? 'ex' : 'exr'
    const mark = key === 'examples' ? '例' : '习'
    const count = status === 'done' ? items.length : 0
    let body = ''
    if (status === 'done' && items.length > 0) {
      body = items.map(item => {
        const layerKind = item.kind === 'exr' || item.kind === 'ex' ? item.kind : markCls
        const num = layerNumber(item, key)
        const summary = item.summary || ''
        const displayText = summary || '（无摘要）'
        const linked = item.nodeIds.map(id => ({ id, label: labels.get(id) })).filter(entry => typeof entry.label === 'string' && entry.label !== '')
        const detail = []
        detail.push(`<p><span class="mm-detail-k">摘要</span>${richText(displayText)}</p>`)
        if (linked.length > 0) {
          detail.push('<p class="mm-layer-linked"><span class="mm-detail-k">关联知识节点</span>'
            + linked.map(entry => `<button type="button" class="mm-layer-link" data-mm-focus-node="${esc(entry.id)}" title="在图中定位节点：${esc(oneLine(entry.label, 60))}">${richText(oneLine(entry.label, 40))}</button>`).join('')
            + '</p>')
        }
        const meta = [`地址 ${item.address || '—'}`]
        if (item.sectionId) meta.push(`节 ${item.sectionId}`)
        if (app && layerKind === 'exr') meta.push('点击打开章课本习题')
        if (!app) meta.push('点击展开/收起摘要')
        detail.push(`<p class="mm-layer-meta">${esc(meta.join(' · '))}</p>`)
        const aria = `${num}：${oneLine(displayText, 120)}`
        return `<div class="mm-layer-item mm-layer-item--${layerKind}" data-mm-layer-item-id="${esc(item.id)}" data-mm-layer-kind="${layerKind}" data-mm-layer-group="${key}" data-mm-address="${esc(item.address)}" data-mm-section-id="${esc(item.sectionId)}" role="button" tabindex="0" aria-expanded="false" aria-label="${esc(aria)}" title="${esc(oneLine(displayText, 200))}">`
          + `<span class="mm-layer-mark mm-layer-mark--${layerKind}" aria-hidden="true">${layerKind === 'ex' ? '例' : '习'}</span>`
          + `<span class="mm-layer-no">${esc(num)}</span>`
          + `<span class="mm-layer-text">${richText(displayText)}</span>`
          + `<span class="mm-layer-chevron" aria-hidden="true">${icon('chevronRight')}</span>`
          + `<div class="mm-layer-detail" hidden>${detail.join('')}</div>`
          + '</div>'
      }).join('')
    } else if (status === 'generating') {
      body = '<p class="mm-layer-empty">图层正在生成…（后台继续，完成后自动出现）</p>'
    } else if (status === 'failed') {
      body = `<p class="mm-layer-empty">图层生成失败${layer.error ? `：${esc(oneLine(layer.error, 160))}` : ''}。知识图本身不受影响。</p>`
    } else {
      body = `<p class="mm-layer-empty">${title}图层尚未生成。它会在章总览生成后按需建立；当前只显示知识图。</p>`
    }
    // App-only rail action: none → 生成, failed → 重试, generating → a
    // disabled spinner button. Export mode never renders any of these.
    let layerAction = ''
    if (app && status === 'none') {
      layerAction = `<button type="button" class="mm-btn mm-layer-generate" data-mm-layer-generate="${key}" aria-label="生成${title}图层" title="生成${title}图层（AI 会读取本章例题/习题并关联知识节点）">${icon('spark')}生成</button>`
    } else if (app && status === 'failed') {
      layerAction = `<button type="button" class="mm-btn mm-layer-generate" data-mm-layer-generate="${key}" aria-label="重试${title}图层" title="重试生成${title}图层">${icon('retry')}重试</button>`
    } else if (app && status === 'generating') {
      layerAction = `<button type="button" class="mm-btn mm-layer-generate is-busy" data-mm-layer-generate="${key}" disabled aria-busy="true" aria-label="${title}图层生成中" title="${title}图层正在生成…"><span class="mm-spinner" aria-hidden="true"></span>生成中…</button>`
    }
    return `<section class="mm-layer-section" data-mm-layer-section="${key}" aria-label="${esc(title)}图层" hidden>`
      + `<div class="mm-layer-head"><span class="mm-mark mm-mark--${markCls}" aria-hidden="true">${mark}</span><span class="mm-layer-head-title">${esc(title)}层</span><span class="mm-count" data-mm-layer-count-rail="${key}">${count}</span>${statusBadge(status, { small: true })}${layerAction}</div>`
      + `<div class="mm-layer-list">${body}</div></section>`
  }).join('')
  return `<div class="mm-layer-rail" data-mm-layer-rail hidden aria-label="例题与习题图层（默认关闭）">${sections}</div>`
}

function renderMapbar(norm, map, mapId, mode) {
  const status = normalizeStatus(map.status)
  const parts = [statusBadge(status)]
  if (map.stale === true) parts.push('<span class="mm-badge mm-badge--stale" data-mm-badge="stale" title="源文或生成器已更新，可重建这张图"><span class="mm-badge-dot" aria-hidden="true"></span>可能过期</span>')
  if (map.orphan === true) parts.push('<span class="mm-badge mm-badge--orphan" data-mm-badge="orphan" title="没有入口能到达这张图，它仍然保留"><span class="mm-badge-dot" aria-hidden="true"></span>未挂接</span>')
  if (isObj(map.doc) && status === 'generating') parts.push('<span class="mm-mapmeta">显示上一版 · 新版本生成中</span>')
  if (isObj(map.doc) && status === 'failed') {
    const reason = oneLine(map.error, 80)
    parts.push(`<span class="mm-mapmeta" data-mm-failure-reason title="${escAttr(str(map.error))}">显示上一版 · ${reason === '' ? '本次生成失败' : `失败原因：${esc(reason)}`}</span>`)
  }
  if (status === 'failed' && !isObj(map.doc) && str(map.error).trim() !== '') {
    parts.push(`<span class="mm-mapmeta" title="${escAttr(map.error)}">${esc(oneLine(map.error, 70))}</span>`)
  }
  const kind = MAP_KINDS.includes(map.kind) ? map.kind : 'atlas'
  parts.push(`<span class="mm-mapmeta" data-mm-map-kind-label>${KIND_LABEL[kind] || ''} · rev ${nonNegInt(map.rev, 0)}</span>`)
  return parts.join('')
}

function renderFragment(norm, mapId, mode, fragments) {
  const id = String(mapId ?? '')
  const map = isObj(norm.maps[id]) ? norm.maps[id] : null
  if (map === null) return renderMissingFragment(id)
  const kind = MAP_KINDS.includes(map.kind) ? map.kind : 'atlas'
  const status = normalizeStatus(map.status)
  let geo = null
  let layoutError = null
  if (isObj(map.doc)) {
    try {
      geo = layoutDoc(map.doc, kind)
    } catch (error) {
      layoutError = error
    }
  }
  let width = 720
  let height = 300
  let world = ''
  if (geo !== null) {
    width = Number(geo.width) || width
    height = Number(geo.height) || height
    world = renderWorld(norm, map, geo, mode)
  } else if (layoutError !== null) {
    world = renderBrokenWorld(map, layoutError, mode)
  } else {
    world = renderEmptyWorld(norm, map, id, mode)
  }
  const mapbar = renderMapbar(norm, map, id, mode)
  const layers = id === norm.atlas ? renderLayersRail(norm, mode) : ''
  const fragmentsAttr = ''
  return `<div class="mm-canvas" data-mm-canvas data-mm-map-id="${esc(id)}" data-mm-map-kind="${esc(kind)}" data-mm-width="${n2(width)}" data-mm-height="${n2(height)}" data-mm-status="${status}"${fragmentsAttr}>`
    + `<div class="mm-world" data-mm-world style="width:${n2(width)}px;height:${n2(height)}px;transform:translate(24px,24px)">${world}</div>`
    + `<div class="mm-mapbar" data-mm-mapbar>${mapbar}</div>${layers}</div>`
}

/* -------------------------------------------------------- page chrome -- */

function renderCrumbs(norm, mapId) {
  const info = crumbInfo(norm, mapId)
  const parts = []
  info.ids.forEach((id, index) => {
    if (index > 0) parts.push('<span class="mm-crumb-sep" aria-hidden="true">›</span>')
    const map = norm.maps[id]
    const kind = isObj(map) && MAP_KINDS.includes(map.kind) ? map.kind : 'atlas'
    const title = mapTitleOf(map, '未命名图')
    const current = id === mapId
    const kindTag = kind === 'chain' ? '<span class="mm-crumb-kind">链图</span>' : kind === 'inner' ? '<span class="mm-crumb-kind">内图</span>' : ''
    const text = kind === 'atlas' ? '章总览' : esc(title)
    const orphanTag = info.orphan && current ? ' <span class="mm-crumb-kind">未挂接</span>' : ''
    if (current) {
      parts.push(`<span class="mm-crumb is-current" aria-current="page" title="${escAttr(title)}">${kindTag}${text}${orphanTag}</span>`)
    } else {
      parts.push(`<button type="button" class="mm-crumb" data-mm-crumb="${esc(id)}" title="返回：${escAttr(title)}">${kindTag}${text}</button>`)
    }
  })
  return parts.join('')
}

function renderTopbar(norm, mode) {
  const app = mode === 'app'
  const exCount = norm.layers.examples.items.length
  const exrCount = norm.layers.exercises.items.length
  const bookLine = [norm.bookTitle, norm.chapterTitle].filter(Boolean).join(' · ')
  const layerToggle = (key, mark, label, count) => `<button type="button" class="mm-layer-toggle" data-mm-layer-toggle="${key}" aria-pressed="false" aria-label="显示或隐藏${label}图层（默认关闭）" title="显示/隐藏${label}图层（默认关闭）"><span class="mm-mark mm-mark--${mark}" aria-hidden="true">${mark === 'ex' ? '例' : '习'}</span><span>${label}</span><span class="mm-count" data-mm-layer-count="${key}">${count}</span></button>`
  // App-only download entry. The query carries the canonical book/code plus
  // the theme currently on screen; html-client keeps it in sync if the host
  // switches the theme after load. `download` with no value lets the browser
  // use the server's Content-Disposition filename (Chinese book/chapter name).
  const styleQuery = norm.style === 'rail' ? '&style=rail' : ''
  const exportHref = `/math-figure/map-export?book=${encodeURIComponent(norm.book)}&code=${encodeURIComponent(norm.code)}&theme=${norm.theme === 'dark' ? 'dark' : 'light'}${styleQuery}`
  const popoutHref = `/math-figure/map?book=${encodeURIComponent(norm.book)}&code=${encodeURIComponent(norm.code)}&theme=${norm.theme === 'dark' ? 'dark' : 'light'}${styleQuery}`
  const exportLink = `<a class="mm-btn mm-btn--ghost mm-export" data-mm-export href="${escAttr(exportHref)}" download aria-label="导出整章（离线自包含 HTML）" title="导出整章为离线自包含 HTML（仅已生成图与入口卡）">${icon('download')}<span class="mm-btn-label">导出整章</span></a>`
  const styleSwitch = norm.style === 'legacy'
    ? ''
    : '<div class="mm-style-switch" role="group" aria-label="思维导图样式">'
      + `<button type="button" class="mm-style-choice" data-mm-style-choice="focus" aria-pressed="${norm.style === 'focus' ? 'true' : 'false'}" title="聚焦图谱：全章目录 + 当前概念的一步邻域">聚焦图谱</button>`
      + `<button type="button" class="mm-style-choice" data-mm-style-choice="rail" aria-pressed="${norm.style === 'rail' ? 'true' : 'false'}" title="轨道图：六条分区主线 + 关系路线">轨道图</button>`
      + '</div>'
  return '<header class="mm-topbar">'
    + '<div class="mm-brand">'
    + `<span class="mm-brand-mark" aria-hidden="true">${icon('logo')}</span>`
    + `<div class="mm-brand-text"><span class="mm-book" data-mm-book>${esc(bookLine || '思维导图')}</span><h1 class="mm-title" data-mm-map-title>${esc(mapTitleOf(norm.maps[norm.initialMapId], '思维导图'))}</h1></div>`
    + '</div>'
    + `<nav class="mm-crumbs" data-mm-breadcrumb aria-label="导图层级">${renderCrumbs(norm, norm.initialMapId)}</nav>`
    + styleSwitch
    + '<div class="mm-tools">'
    + '<div class="mm-searchbox" role="search">'
    + `<span class="mm-search-icon" aria-hidden="true">${icon('search')}</span>`
    + '<input class="mm-search-input" type="search" data-mm-search-input placeholder="搜索本章导图…" aria-label="搜索本章导图（Ctrl+F）" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">'
    + '<span class="mm-search-count" data-mm-search-count hidden></span>'
    + `<button type="button" class="mm-nav-btn" data-mm-action="search-prev" aria-label="上一处搜索结果" title="上一处（Shift+Enter）" disabled>${icon('chevronUp')}</button>`
    + `<button type="button" class="mm-nav-btn" data-mm-action="search-next" aria-label="下一处搜索结果" title="下一处（Enter）" disabled>${icon('chevronDown')}</button>`
    + `<button type="button" class="mm-nav-btn" data-mm-action="search-clear" aria-label="清除搜索（Esc）" title="清除搜索（Esc）">${icon('close')}</button>`
    + '</div>'
    + `<div class="mm-layer-toggles" role="group" aria-label="图层（默认关闭）">${layerToggle('examples', 'ex', '例题', exCount)}${layerToggle('exercises', 'exr', '习题', exrCount)}</div>`
    + `<span class="mm-sep-v" aria-hidden="true"></span>`
    + `<button type="button" class="mm-btn mm-btn--ghost" data-mm-action="fullscreen" aria-pressed="false" aria-label="进入专注模式（页内全屏）" title="专注模式（页内全屏，Esc 退出）">${icon('focus')}<span class="mm-btn-label">专注</span></button>`
    + (app
      ? `<a class="mm-btn mm-btn--ghost mm-popout" data-mm-popout href="${escAttr(popoutHref)}" target="_blank" rel="noopener" aria-label="全屏放大阅读导图" title="全屏放大阅读导图（Esc 退出）">${icon('open')}<span class="mm-btn-label">放大阅读</span></a>`
        + `<button type="button" class="mm-btn mm-btn--ghost" data-mm-action="ask-toggle" data-mm-panel-toggle="ask" aria-pressed="false" aria-label="问 AI 此节点（先选中一个节点）" title="先选中一个节点" disabled>${icon('ask')}<span class="mm-btn-label">问 AI 此节点</span></button>`
        + `<button type="button" class="mm-btn mm-btn--ghost" data-mm-action="edit-toggle" data-mm-panel-toggle="edit" aria-pressed="false" aria-controls="mm-edit-panel" aria-label="打开编辑面板" title="编辑当前图：标题、修改要求、高级 JSON">${icon('edit')}<span class="mm-btn-label">编辑</span></button>`
        + exportLink
      : '')
    + '</div></header>'
}

function renderZoombar() {
  return '<div class="mm-zoombar" role="group" aria-label="缩放与视图">'
    + `<button type="button" class="mm-icon-btn" data-mm-action="zoom-out" aria-label="缩小" title="缩小（−）">${icon('minus')}</button>`
    + '<output class="mm-zoom-label" data-mm-zoom-label aria-label="当前缩放">100%</output>'
    + `<button type="button" class="mm-icon-btn" data-mm-action="zoom-in" aria-label="放大" title="放大（+）">${icon('plus')}</button>`
    + '<span class="mm-zoombar-sep" aria-hidden="true"></span>'
    + '<button type="button" class="mm-btn mm-zoombar-btn mm-zoom-fit-label" data-mm-action="zoom-fit" aria-label="适合窗口" title="适合窗口（F）">适合窗口</button>'
    + '<button type="button" class="mm-btn mm-zoombar-btn" data-mm-action="zoom-reset" aria-label="缩放重置为 100%" title="重置为 100%（0）">100%</button>'
    + '</div>'
}

function renderSearchPanel() {
  return '<section class="mm-panel" id="mm-search-panel" data-mm-panel="search" aria-label="搜索本章导图" hidden>'
    + `<header class="mm-panel-head"><div><h2>搜索本章导图</h2><p class="mm-panel-sub">整包已生成图、入口卡与已完成图层；不会触发生成，也不请求接口。</p></div><button type="button" class="mm-icon-btn" data-mm-action="close-panel" aria-label="收起搜索面板" title="收起">${icon('close')}</button></header>`
    + '<p class="mm-panel-hint" data-mm-search-hint>输入关键词搜索标题、节点、摘要、边标签、分区与图层（例：商域）。Enter 下一处，Shift+Enter 上一处，Esc 清除。</p>'
    + '<div class="mm-search-results" data-mm-search-results role="region" aria-label="搜索结果"></div>'
    + '</section>'
}

function renderEditPanel(norm) {
  const map = norm.maps[norm.initialMapId]
  const title = mapTitleOf(map, '当前图')
  const doc = isObj(map) && isObj(map.doc) ? map.doc : null
  const jsonText = doc ? JSON.stringify(doc, null, 2) : ''
  const jsonPlaceholder = doc ? '' : '当前图还没有生成，暂无可编辑的 JSON。先生成这张图，或让 AI 按修改要求生成。'
  const revisionHint = ''
  return '<section class="mm-panel" id="mm-edit-panel" data-mm-panel="edit" data-mm-edit-panel aria-label="编辑当前图" hidden>'
    + `<header class="mm-panel-head"><div><h2>编辑当前图</h2><p class="mm-panel-sub">只修改「<span data-mm-edit-map-title>${esc(title)}</span>」；其他图与整包不受影响。</p></div><button type="button" class="mm-icon-btn" data-mm-action="close-panel" aria-label="收起编辑面板" title="收起">${icon('close')}</button></header>`
    + '<div class="mm-edit-state" data-mm-edit-state aria-live="polite"></div>'
    + '<div class="mm-edit-msg" data-mm-edit-msg role="alert" data-kind="info" hidden></div>'
    + '<div class="mm-edit-block">'
    + '<div><label class="mm-label" for="mm-edit-title">标题</label><div class="mm-row"><input id="mm-edit-title" class="mm-input" data-mm-edit-title type="text" maxlength="120" autocomplete="off" spellcheck="false" value="' + escAttr(title) + '"><button type="button" class="mm-btn" data-mm-action="save-title">保存标题</button></div></div>'
    + '</div>'
    + '<div class="mm-edit-block">'
    + '<div><label class="mm-label" for="mm-edit-instruction">修改要求（只改当前图）</label><textarea id="mm-edit-instruction" class="mm-textarea" data-mm-edit-instruction rows="3" placeholder="例如：把第三部分拆成两个节点，并补一条反例边；节点文字更短一些。"></textarea></div>'
    + `<button type="button" class="mm-btn mm-btn--primary" data-mm-action="revise">${icon('spark')}让 AI 按这句话改</button>`
    + '<p class="mm-hint">提交后在后台修订，期间可继续看图或离开；成功后保留上一版可“撤销”，失败会保留旧图并显示原因。</p>'
    + '</div>'
    + '<div class="mm-edit-block">'
    + `<div><label class="mm-label" for="mm-edit-json">高级 JSON（当前图的存储态 doc）</label><textarea id="mm-edit-json" class="mm-textarea mm-code" data-mm-edit-json rows="14" spellcheck="false" autocomplete="off" autocapitalize="off" wrap="off" placeholder="${escAttr(jsonPlaceholder)}">${esc(jsonText)}</textarea></div>`
    + `<button type="button" class="mm-btn" data-mm-action="apply-json">${icon('refresh')}应用并重绘</button>`
    + '<p class="mm-hint">直接改 JSON 后应用：服务端整体校验，非法内容（400）会列出错误且旧图不动；版本冲突（409）会提示刷新，不会覆盖别人的修改。入口节点只能通过 mapRef 指向已有内图。</p>'
    + '</div>'
    + '<div class="mm-edit-block mm-edit-danger">'
    + '<div class="mm-edit-actions">'
    + '<button type="button" class="mm-btn" data-mm-action="undo" disabled title="把这张图恢复为上一版（需要存在上一版）">撤销上一版</button>'
    + `<button type="button" class="mm-btn" data-mm-action="rebuild-current">${icon('refresh')}重建当前图</button>`
    + '<button type="button" class="mm-btn" data-mm-action="sync-now">刷新服务端状态</button>'
    + '</div>'
    + '<div class="mm-edit-actions">'
    + `<button type="button" class="mm-btn mm-btn--danger" data-mm-action="delete-map">删除当前图…</button>`
    + `<button type="button" class="mm-btn mm-btn--danger" data-mm-action="delete-bundle">删除整包…</button>`
    + '</div>'
    + '<p class="mm-hint">删除需要确认；删除当前图后，指向它的入口会变成普通节点；删除整包会移除本章所有图、图层与后台任务，不可撤销。</p>'
    + '</div>'
    + revisionHint
    + '</section>'
}

function renderAskPanel() {
  return '<section class="mm-panel" id="mm-ask-panel" data-mm-panel="ask" data-mm-ask-panel aria-label="问 AI 此节点" hidden>'
    + `<header class="mm-panel-head"><div><h2>问 AI 此节点</h2><p class="mm-panel-sub">只读提问：AI 只会看到当前图、选中节点与相邻关系，不会修改图。</p></div><button type="button" class="mm-icon-btn" data-mm-action="close-panel" aria-label="收起问 AI 面板" title="收起">${icon('close')}</button></header>`
    + '<div class="mm-ask-context" data-mm-ask-context></div>'
    + '<div><label class="mm-label" for="mm-ask-question">你的问题</label><textarea id="mm-ask-question" class="mm-textarea" data-mm-ask-question rows="4" placeholder="例如：这一步为什么需要整环条件？"></textarea></div>'
    + `<button type="button" class="mm-btn mm-btn--primary" data-mm-action="ask-submit">${icon('ask')}提问</button>`
    + '<div class="mm-ask-msg" data-mm-ask-msg role="alert" data-kind="error" hidden></div>'
    + '<div class="mm-ask-answer" data-mm-ask-answer hidden><div class="mm-ask-meta" data-mm-ask-meta></div><div class="mm-ask-text" data-mm-ask-text></div></div>'
    + '</section>'
}

function renderFooter(norm, mode) {
  const bookLine = [norm.bookTitle, norm.chapterTitle].filter(Boolean).join(' · ') || '思维导图'
  const right = mode === 'app'
    ? `本地导图包 · rev ${norm.rev}`
    : `离线导图 · 快照 rev ${norm.rev} · 无网络请求`
  return `<footer class="mm-foot"><span class="mm-foot-left" data-mm-foot-left>${esc(bookLine)}${norm.code ? ` · ${esc(norm.code)}` : ''}</span><span class="mm-foot-right" data-mm-conn>${esc(right)}</span></footer>`
}

/** Strip the app-only blocks of the client for export mode (no fetch / generate / ask / write code). */
function exportClientSource() {
  return CLIENT_SOURCE
    .replace(/\n?[ \t]*\/\* mm:app-only:start \*\/[\s\S]*?\/\* mm:app-only:end \*\/\n?/gu, '\n')
    .trim()
}

/* ------------------------------------------------------------- exported -- */

/**
 * Render the full self-contained mindmap page.
 *
 * @param {object} view - `dsh.mindmap/1` view object from D2 (see contract §2).
 * @param {{mode?: 'app' | 'export'}} [opts] - `mode` overrides `view.mode`.
 * @returns {string} `<!doctype html>` … HTML; deterministic bytes for the same input.
 */
export function renderMindmapPage(view, opts = {}) {
  const modeOverride = isObj(opts) && (opts.mode === 'export' || opts.mode === 'app') ? opts.mode : undefined
  const norm = normalizeView(view, modeOverride)
  const app = norm.mode === 'app'
  const fragments = {}
  for (const id of orderedMapIds(norm)) fragments[id] = renderFragment(norm, id, norm.mode, fragments)
  const payload = {
    kind: 'mindmap-view',
    schema: 'dsh.mindmap/1',
    book: norm.book,
    code: norm.code,
    bookTitle: norm.bookTitle,
    chapterTitle: norm.chapterTitle,
    theme: norm.theme,
    style: norm.style,
    mode: norm.mode,
    rev: norm.rev,
    initialMapId: norm.initialMapId,
    atlas: norm.atlas,
    maps: norm.maps,
    layers: norm.layers,
    searchIndex: norm.searchIndex,
    searchRich: buildSearchRich(norm.searchIndex),
    generator: norm.generator,
    sourceHash: norm.sourceHash,
    exerciseUrlBase: norm.exerciseUrlBase,
    fragments,
    state: buildState(norm.maps),
  }
  const pageTitleParts = [norm.chapterTitle, norm.bookTitle].filter(Boolean)
  const pageTitle = `${pageTitleParts.join(' · ')}${pageTitleParts.length ? ' · ' : ''}思维导图`
  const currentMap = norm.maps[norm.initialMapId]
  const currentKind = isObj(currentMap) && MAP_KINDS.includes(currentMap.kind) ? currentMap.kind : 'atlas'
  const css = mindmapStyleSheet()
  const client = app ? CLIENT_SOURCE : exportClientSource()
  const html = [
    '<!doctype html>',
    `<html lang="zh-CN" data-theme="${norm.theme}"${norm.style === 'legacy' ? '' : ` data-mm-style="${norm.style}"`} data-mm-mode="${norm.mode}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    `<title>${esc(pageTitle)}</title>`,
    `<style id="mm-style">${css}</style>`,
    '</head>',
    `<body data-mm-mode="${norm.mode}">`,
    `<div class="mm-app" id="mm-app" data-mm-mode="${norm.mode}" data-mm-map-id="${esc(norm.initialMapId)}" data-mm-map-kind="${esc(currentKind)}" data-mm-zoom="100">`,
    renderTopbar(norm, norm.mode),
    '<div class="mm-body">',
    `<main class="mm-stage" data-mm-viewport tabindex="0" aria-label="思维导图画布：滚轮上下移动，Shift+滚轮左右移动，Ctrl+滚轮缩放，方向键平移">`,
    `<div class="mm-canvas-root" data-mm-canvas-root>${fragments[norm.initialMapId]}</div>`,
    renderZoombar(),
    '<div class="mm-minimap" data-mm-minimap role="img" aria-label="小地图：点击或拖动移动视图" title="小地图：点击或拖动移动视图" hidden></div>',
    '<div class="mm-toast" data-mm-toast role="status" aria-live="polite" aria-atomic="true"></div>',
    '</main>',
    '<aside class="mm-side" data-mm-side aria-label="导图侧栏" hidden>',
    renderSearchPanel(),
    app ? renderEditPanel(norm) : '',
    app ? renderAskPanel() : '',
    '</aside>',
    '</div>',
    renderFooter(norm, norm.mode),
    `<button type="button" class="mm-btn mm-focus-exit" data-mm-action="fullscreen" aria-label="退出专注模式（Esc）" title="退出专注模式（Esc）">${icon('focus')}<span class="mm-btn-label">退出专注</span></button>`,
    '</div>',
    '<noscript><p style="padding:12px 16px;margin:0;font-size:13px">当前为静态视图：启用脚本后可平移缩放、搜索与切换图层。图本身已完整渲染。</p></noscript>',
    `<script type="application/json" id="mm-view-data">${jsonForScript(payload)}</script>`,
    `<script>${client}</script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n')
  return html
}

/**
 * Render only the canvas + in-canvas status bar for one map. Unknown/missing
 * `mapId` returns a safe empty-state fragment (never throws). No `<html>`,
 * `<head>`, CSS or client is included, so D2 can hand it to the page's
 * `[data-mm-canvas-root]` replacement verbatim.
 *
 * @param {object} view - `dsh.mindmap/1` view object.
 * @param {string} mapId - map to render.
 * @returns {string} HTML fragment.
 */
export function renderMindmapFragment(view, mapId) {
  const norm = normalizeView(view, undefined)
  const id = typeof mapId === 'string' ? mapId : ''
  return renderFragment(norm, id, norm.mode, {})
}

/** Exposed for tests/tools: the read-only (export) client source without app blocks. */
export function exportClientForTest() {
  return exportClientSource()
}

/** Exposed for tests/tools: the raw client source that is inlined in app mode. */
export function appClientForTest() {
  return CLIENT_SOURCE
}
