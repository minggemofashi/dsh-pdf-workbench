/**
 * Rendering the marks: freehand strokes, shapes and text notes on one page
 * layer, plus the small colour/roughness helpers they share.
 *
 * Positions are page fractions (0..1), so the same marks draw correctly at any
 * zoom, in the reader and in the right-column preview. Paper inversion resolves
 * the ink colour through `shared/paper.js`.
 * @module dsh-pdf-workbench/client/features/ink/marks
 */

import React from 'react'
import { noteBox, shapeAngle, shapeCenter } from '../../shared/geometry.js'
import { usePaperInvert } from '../../shared/paper.js'
import { h, useMemo } from '../../shared/react.js'
import { translateEntry } from './translate.js'

    /** The font families a note can use, mapped to system stacks for now. */
    const NOTE_FONTS = {
      hand: '"Excalifont", "Xiaolai", "KaiTi", "STKaiti", "Kaiti SC", "Segoe Print", "Comic Sans MS", cursive',
      normal: 'system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif',
      mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      song: '"SimSun", "Songti SC", "Noto Serif SC", serif',
      hei: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif',
    }

    /**
     * The paper's two inks. Black and white are one "mono" choice: what a mark
     * shows depends on the paper mode, so an old black stroke turns white on
     * black paper without migrating what is stored.
     */
    const MONO_DARK = '#1f1f1f'

    const MONO_LIGHT = '#ffffff'

    /**
     * Normalize a colour to `#rrggbb` so two stored values compare the same.
     * Only the short and long hex forms used by the palette and old marks are
     * accepted; named colours and rgb() are left untouched.
     * @param {string | undefined} color - the stored colour.
     * @returns {string | null} lowercase hex, or null when not a hex colour.
     */
    function normalizeHex(color) {
      if (typeof color !== 'string') return null
      const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())
      if (match === null) return null
      const digits = match[1]
      return digits.length === 3
        ? `#${digits[0]}${digits[0]}${digits[1]}${digits[1]}${digits[2]}${digits[2]}`.toLowerCase()
        : `#${digits}`.toLowerCase()
    }

    /**
     * Relative luminance of a hex colour (sRGB, 0 = black, 1 = white).
     * @param {string} hex - `#rgb` or `#rrggbb`.
     * @returns {number} the luminance, or 0.5 when the value is not hex.
     */
    function hexLuminance(hex) {
      const normalized = normalizeHex(hex)
      if (normalized === null) return 0.5
      const channel = offset => {
        const value = Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
    }

    /**
     * The colour one stored mark shows on the current paper. Near-black ink
     * turns white on black paper; near-white ink turns black on white paper (a
     * white value left by a newer version must not vanish); coloured ink keeps
     * its colour in both modes.
     * @param {string} color - the stored colour.
     * @param {boolean} inverted - whether the paper is inverted.
     * @returns {string} the colour to draw.
     */
    function paperInkColor(color, inverted) {
      const hex = normalizeHex(color)
      if (hex === null) return color
      const luminance = hexLuminance(hex)
      if (luminance < 0.12) return inverted ? MONO_LIGHT : color
      if (luminance > 0.9) return inverted ? color : MONO_DARK
      return color
    }

    // rough.js draws the shapes with Excalidraw's wobbly hand. It is bundled
    // under vendor/ and imported lazily: a missing file only loses the sketch.
    const ROUGH_VW = 1000

    const ROUGH_VH = 1414

    let roughLib = null

    /**
     * Park the lazily imported rough.js build; the loader lives above the marks.
     * @param {object | null} lib - the module namespace, or null to clear it.
     * @returns {void}
     */
    function setRoughLib(lib) {
      roughLib = lib
    }

    /**
     * One path rough.js hands back for a shape. Hachure fills stroke the path
     * with the fill colour, so the fill is optional and the hit test below reads
     * it when it is there.
     * @typedef {{ d: string, stroke: string, strokeWidth: number, fill?: string }} SketchPath
     */

    /**
     * `sketchPaths` doubles as its own cache: the Map hangs off the function
     * (`sketchPaths.cache`), so the callable and the cache are one value. This
     * spells that shape out; the function itself stays exactly as it is.
     * @typedef {((entry: object, roughness: number) => Array<SketchPath> | null) & { cache: Map<object, { roughness: number, paths: Array<SketchPath> }> }} SketchPathsFunction
     */

    /**
     * The rough.js paths for one shape, in a fixed virtual pixel space so the
     * wobble has a stable size at any zoom. `null` means "draw clean lines".
     * @param {object} entry - the shape entry.
     * @param {number} roughness - 0..2, the settings value.
     * @returns {Array<SketchPath> | null} the paths.
     */
    function sketchPaths(entry, roughness) {
      if (roughLib === null || roughness <= 0) return null
      // A shape's rough path is deterministic for a given entry object and
      // roughness. The editor creates fresh objects only for the mark it moves,
      // so every other shape reuses its paths instead of regenerating them on
      // each drag frame.
      const cached = (/** @type {SketchPathsFunction} */ (sketchPaths)).cache.get(entry)
      if (cached !== undefined && cached.roughness === roughness) return cached.paths
      const generator = roughLib.generator()
      const width = Number.isFinite(entry.width) ? entry.width : 2
      const options = {
        stroke: entry.color ?? '#e0554a',
        strokeWidth: width,
        roughness: Math.max(0.1, 0.9 * roughness),
        bowing: 0.8 * roughness,
        seed: Number.isFinite(entry.seed) ? entry.seed : 1,
        disableMultiStroke: false,
      }
      if (typeof entry.fill === 'string' && entry.fill !== '' && entry.shape !== 'line' && entry.shape !== 'arrow') {
        options.fill = entry.fill
        options.fillStyle = entry.fillStyle === 'solid' ? 'solid' : 'hachure'
      }
      const px = value => value * ROUGH_VW
      const py = value => value * ROUGH_VH
      let drawable
      if (entry.shape === 'line' || entry.shape === 'arrow') {
        drawable = generator.line(px(entry.x0), py(entry.y0), px(entry.x1), py(entry.y1), options)
      } else if (entry.shape === 'rect') {
        drawable = generator.rectangle(px(entry.x), py(entry.y), px(entry.w), py(entry.h), options)
      } else if (entry.shape === 'diamond') {
        const centerX = entry.x + entry.w / 2
        const centerY = entry.y + entry.h / 2
        drawable = generator.polygon([
          [px(centerX), py(entry.y)],
          [px(entry.x + entry.w), py(centerY)],
          [px(centerX), py(entry.y + entry.h)],
          [px(entry.x), py(centerY)],
        ], options)
      } else {
        drawable = generator.ellipse(px(entry.x + entry.w / 2), py(entry.y + entry.h / 2), px(entry.w), py(entry.h), options)
      }
      const paths = generator.toPaths(drawable)
      if (entry.shape === 'arrow') {
        const angle = Math.atan2(py(entry.y1) - py(entry.y0), px(entry.x1) - px(entry.x0))
        const length = Math.max(10, width * 4)
        for (const side of [-1, 1]) {
          const ex = px(entry.x1) - length * Math.cos(angle + side * 0.5)
          const ey = py(entry.y1) - length * Math.sin(angle + side * 0.5)
          paths.push(...generator.toPaths(generator.line(px(entry.x1), py(entry.y1), ex, ey, options)))
        }
      }
      (/** @type {SketchPathsFunction} */ (sketchPaths)).cache.set(entry, { roughness, paths })
      return paths
    }

    // `sketchPaths` is its own cache container; initialise it once at module
    // load so the first rough shape never reads an undefined map.
    /** @type {SketchPathsFunction} */ (sketchPaths).cache = new Map()

    /**
     * One stored shape. rough.js draws the wobbly hand when it is loaded and the
     * sketch strength is above zero; otherwise the same geometry is drawn clean.
     * @param {{ entry: object, roughness?: number }} props - the shape and the strength.
     * @returns {import('react').ReactElement} the SVG mark.
     */
    function ShapeMark(props) {
      const entry = props.entry
      const inverted = usePaperInvert()
      const width = Number.isFinite(entry.width) ? entry.width : 2
      const paths = sketchPaths(entry, props.roughness ?? 1)
      const opacity = Number.isFinite(entry.opacity) ? entry.opacity : 1
      const dash = entry.strokeStyle === 'dashed' ? '7 5' : entry.strokeStyle === 'dotted' ? '2 4' : undefined
      const angle = shapeAngle(entry)
      const centre = shapeCenter(entry)
      // The mark layer is a 1x1 viewBox stretched with preserveAspectRatio=none,
      // so a plain `rotate(angle)` inside it is a shear, not a rotation: a
      // rotated rectangle came out as a parallelogram. The correction is the
      // page aspect (height / width): rotating by θ in display space means
      // M = S^-1 · R(θ) · S in this unit-square space. A4 is the default for
      // pages whose aspect is not recorded on the mark.
      const ratio = Number.isFinite(entry.ratio) && entry.ratio > 0 ? entry.ratio : 1.4142
      const rotated = node => {
        if (angle === 0) return node
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        const a = cos
        const b = sin / ratio
        const c = -sin * ratio
        const d = cos
        const e = centre.x - a * centre.x - c * centre.y
        const f = centre.y - b * centre.x - d * centre.y
        return h('g', { transform: `matrix(${a} ${b} ${c} ${d} ${e} ${f})` }, node)
      }
      if (paths !== null) {
        return rotated(h('g', { transform: 'scale(0.001 0.0007072)', opacity },
          paths.map((path, index) => {
            // Hachure fill paths are stroked with the fill colour at half the
            // stroke width; solid fills carry `fill` and no stroke. Neither
            // should inherit the outline's dashed style or the paper ink map:
            // a fill is a literal colour.
            const isFill = (path.fill !== undefined && path.fill !== 'none')
              || (typeof entry.fill === 'string' && entry.fill !== '' && path.stroke === entry.fill && (path.strokeWidth ?? 0) < width)
            return h('path', {
              key: index,
              d: path.d,
              fill: path.fill ?? 'none',
              stroke: isFill ? path.stroke : paperInkColor(path.stroke, inverted),
              strokeWidth: path.strokeWidth,
              strokeDasharray: isFill ? undefined : dash,
              vectorEffect: 'non-scaling-stroke',
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            })
          })))
      }
      const color = paperInkColor(entry.color ?? '#e0554a', inverted)
      const common = {
        fill: entry.fill ?? 'none',
        stroke: color,
        strokeWidth: width,
        strokeDasharray: dash,
        opacity,
        vectorEffect: 'non-scaling-stroke',
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }
      if (entry.shape === 'rect') {
        return rotated(h('rect', { x: entry.x, y: entry.y, width: entry.w, height: entry.h, ...common }))
      }
      if (entry.shape === 'diamond') {
        return rotated(h('polygon', {
          points: [
            `${entry.x + entry.w / 2},${entry.y}`,
            `${entry.x + entry.w},${entry.y + entry.h / 2}`,
            `${entry.x + entry.w / 2},${entry.y + entry.h}`,
            `${entry.x},${entry.y + entry.h / 2}`,
          ].join(' '),
          ...common,
        }))
      }
      if (entry.shape === 'ellipse') {
        return rotated(h('ellipse', {
          cx: entry.x + entry.w / 2,
          cy: entry.y + entry.h / 2,
          rx: entry.w / 2,
          ry: entry.h / 2,
          ...common,
        }))
      }
      const head = entry.shape === 'arrow'
        ? (() => {
          const headAngle = Math.atan2(entry.y1 - entry.y0, entry.x1 - entry.x0)
          const length = Math.max(0.012, width * 0.012)
          return [-0.5, 0.5].map((side, index) => h('line', {
            key: `head-${index}`,
            x1: entry.x1,
            y1: entry.y1,
            x2: entry.x1 - length * Math.cos(headAngle + side),
            y2: entry.y1 - length * Math.sin(headAngle + side),
            ...common,
          }))
        })()
        : null
      return rotated(h(React.Fragment, null,
        h('line', { x1: entry.x0, y1: entry.y0, x2: entry.x1, y2: entry.y1, ...common }),
        head
      ))
    }

    /**
     * The one renderer for a page's committed marks: ink (pressure aware),
     * shapes and text boxes. The reader, the right preview and the read-only
     * per-page copies all use it, so a stroke can never look different in one
     * pane than in the other.
     * @param {{ entries: object[], roughness?: number, drag?: object, resize?: object,
     *   resizeEntry?: object, selection?: object, noteTitle?: string,
     *   onNotePointerDown?: Function, onNoteDoubleClick?: Function,
     *   onNoteContextMenu?: Function, drafts?: object[],
     *   dragGroup?: { indices?: number[], dx: number, dy: number },
     *   unit?: { w: number, h: number, u0: number, v0: number },
     *   hiddenNoteIndex?: number, viewBox?: string,
     *   paperInvert?: boolean }} props - the marks and the view's interaction state.
     *   `paperInvert` pins the paper mode: a blank sheet is always white, whatever
     *   the reader's invert-paper preference says.
     * @returns {import('react').ReactElement} the marks.
     */
    function InkMarks(props) {
      const entries = Array.isArray(props.entries) ? props.entries : []
      const paperPreference = usePaperInvert()
      const inverted = props.paperInvert === undefined ? paperPreference : props.paperInvert === true
      const drag = props.drag === undefined ? null : props.drag
      const resize = props.resize === undefined ? null : props.resize
      const resizeEntry = props.resizeEntry === undefined ? null : props.resizeEntry
      const selection = props.selection === undefined ? null : props.selection
      const interactive = typeof props.onNoteDoubleClick === 'function' || typeof props.onNotePointerDown === 'function'
      const adjusted = (entry, index) => {
        if (resize !== null && resize.index === index && resizeEntry !== null) return resizeEntry
        if (drag !== null && drag.index === index) return translateEntry(entry, drag.dx, drag.dy)
        const group = props.dragGroup
        if (group !== null && group !== undefined && Array.isArray(group.indices) && group.indices.includes(index)) {
          return translateEntry(entry, group.dx, group.dy)
        }
        return entry
      }
      const selectedEntry = selection === null || entries[selection.index] === undefined ? null : entries[selection.index]
      const strokeNodes = []
      const shapeNodes = []
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index]
        if (entry.kind === 'text') continue
        const shown = adjusted(entry, index)
        if (entry.kind === 'shape') {
          shapeNodes.push(h(ShapeMark, { key: `shape-${index}`, entry: shown, roughness: props.roughness }))
          continue
        }
        const points = shown.points ?? []
        if (points.length < 2) continue
        if (points.some(point => point.length > 2)) {
          const base = shown.width ?? 2
          // Resolve the ink once per stroke, not once per pressure segment:
          // a long stroke is hundreds of lines and this runs on every drag frame.
          const ink = paperInkColor(shown.color ?? '#e0554a', inverted)
          strokeNodes.push(h('g', { key: index, opacity: shown.opacity ?? 1 },
            points.slice(1).map((point, segment) => {
              const previous = points[segment]
              const pressure = point[2] ?? previous[2] ?? 0.5
              return h('line', {
                key: segment,
                x1: previous[0],
                y1: previous[1],
                x2: point[0],
                y2: point[1],
                stroke: ink,
                strokeWidth: base * (0.35 + pressure * 1.2),
                vectorEffect: 'non-scaling-stroke',
                strokeLinecap: 'round',
              })
            })))
          continue
        }
        strokeNodes.push(h('polyline', {
          key: index,
          points: points.map(point => `${point[0]},${point[1]}`).join(' '),
          fill: 'none',
          stroke: paperInkColor(shown.color ?? '#e0554a', inverted),
          strokeWidth: shown.width ?? 2,
          opacity: shown.opacity ?? 1,
          vectorEffect: 'non-scaling-stroke',
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }))
      }
      // Iterating `entries` (not a filtered list) keeps the note index aligned
      // with the stored list, so editing and selection address the right entry.
      // `unit` switches the note boxes from percentages of the container to
      // pixels of one sheet: the blank canvas lives inside a scaled world layer,
      // where a percentage would be measured against the whole canvas.
      const unit = props.unit !== null && props.unit !== undefined && typeof props.unit === 'object'
        && Number.isFinite(props.unit.w) && Number.isFinite(props.unit.h)
        ? {
          w: props.unit.w,
          h: props.unit.h,
          u0: Number.isFinite(props.unit.u0) ? props.unit.u0 : 0,
          v0: Number.isFinite(props.unit.v0) ? props.unit.v0 : 0,
        }
        : null
      // Read the note callbacks once: the `typeof` guard outside a row's
      // closure narrows a const, not a `props.x` read inside it.
      const onNotePointerDown = props.onNotePointerDown
      const onNoteContextMenu = props.onNoteContextMenu
      const onNoteDoubleClick = props.onNoteDoubleClick
      const noteNodes = entries.map((entry, index) => {
        if (entry.kind !== 'text') return null
        if (typeof props.hiddenNoteIndex === 'number' && props.hiddenNoteIndex === index) return null
        const shown = adjusted(entry, index)
        const bounds = noteBox(shown)
        const hasBox = Number.isFinite(shown.w) && shown.w > 0 && Number.isFinite(shown.h) && shown.h > 0
        return h('div', {
          key: `text-${index}`,
          className: selection !== null && selection.index === index ? 'md-annot-text md-annot-selected' : 'md-annot-text',
          title: props.noteTitle,
          style: {
            left: unit === null ? `${bounds.x * 100}%` : `${(bounds.x - unit.u0) * unit.w}px`,
            top: unit === null ? `${bounds.y * 100}%` : `${(bounds.y - unit.v0) * unit.h}px`,
            ...(hasBox
              ? (unit === null
                ? { width: `${bounds.w * 100}%`, height: `${bounds.h * 100}%` }
                : { width: `${bounds.w * unit.w}px`, height: `${bounds.h * unit.h}px` })
              : { maxWidth: unit === null ? '70%' : `${unit.w * 0.7}px` }),
            color: paperInkColor(entry.color ?? '#e0554a', inverted),
            fontSize: Number.isFinite(entry.fontSize) ? `${entry.fontSize}px` : undefined,
            fontFamily: typeof entry.fontFamily === 'string' ? (NOTE_FONTS[entry.fontFamily] ?? undefined) : undefined,
            opacity: entry.opacity ?? 1,
            textAlign: typeof entry.textAlign === 'string' ? entry.textAlign : 'left',
            fontWeight: entry.fontWeight === 'bold' ? 'bold' : 'normal',
            fontStyle: entry.fontStyle === 'italic' ? 'italic' : undefined,
          },
          onPointerDown: interactive && typeof onNotePointerDown === 'function'
            ? event => onNotePointerDown(index, event)
            : undefined,
          onContextMenu: typeof onNoteContextMenu === 'function'
            ? event => onNoteContextMenu(index, event)
            : undefined,
          onDoubleClick: interactive && typeof onNoteDoubleClick === 'function'
            ? event => onNoteDoubleClick(index, event, entry)
            : undefined,
        }, entry.text)
      })
      return h(React.Fragment, null,
        h('svg', {
          className: 'md-annot-ink',
          viewBox: typeof props.viewBox === 'string' && props.viewBox !== '' ? props.viewBox : '0 0 1 1',
          preserveAspectRatio: 'none',
          'aria-hidden': true,
        },
          selectedEntry !== null && selectedEntry.kind !== 'text' && selectedEntry.kind !== 'shape'
            ? h('polyline', {
              key: 'selection',
              points: (selectedEntry.points ?? []).map(point => `${point[0]},${point[1]}`).join(' '),
              fill: 'none',
              style: { stroke: 'var(--annot-ui-ink, #2f6df6)' },
              strokeWidth: (selectedEntry.width ?? 2) + 8,
              opacity: 0.35,
              vectorEffect: 'non-scaling-stroke',
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            })
            : null,
          // The selection box for shapes is the HTML outline the reader draws
          // (it rotates with the shape). Drawing a second one here put a dashed
          // ghost on top of it, which is what made a selected shape look layered.
          strokeNodes,
          shapeNodes,
          props.drafts === undefined ? null : props.drafts),
        noteNodes)
    }

    /**
     * The marks one page already committed, read synchronously. Continuous mode
     * paints a read-only copy under every page around the reader, so the copy
     * must be available in the same render as the page itself.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {'annots'|'masks'} kind - which list.
     * @param {number} page - 1-based page.
     * @param {string} [document] - a produced/translated document's own key; empty for the chapter.
     * @returns {object[]} the stored list (empty when unreadable).
     */
    function readStoredList(bookId, code, kind, page, document) {
      // Same key rule as `createAnnotationStore`: a produced/translated document
      // reads its own `:doc:<name>` key; the chapter keeps its old key exactly.
      const own = typeof document === 'string' ? document.trim() : ''
      const key = own === '' ? '' : `pdfdesk:${kind}:${bookId}:${code}:${page}:doc:${own}`
      try {
        const raw = key === ''
          ? window.localStorage.getItem(`pdfdesk:${kind}:${bookId}:${code}:${page}`)
          : window.localStorage.getItem(key)
        const parsed = raw === null ? [] : JSON.parse(raw)
        return Array.isArray(parsed) ? parsed : []
      } catch {
        return []
      }
    }

    /**
     * A page's committed marks, drawn read-only. Continuous mode renders one of
     * these under every page around the reader, so a page keeps its ink while the
     * reader turns: only the page being read owns the interactive layer, and the
     * others never lose their strokes for a frame (which is what made the ink
     * flicker when a page turn moved the one shared overlay).
     * @param {{ bookId: string, code: string, page: number, rev: number, document?: string }} props - the page, the reload signal and the document key (empty for the chapter).
     * @returns {import('react').ReactElement | null} the layer, or null when the page has nothing.
     */
    function StaticInk(props) {
      const entries = useMemo(
        () => readStoredList(props.bookId, props.code, 'annots', props.page, props.document),
        [props.bookId, props.code, props.page, props.document, props.rev],
      )
      if (entries.length === 0) return null
      return h('div', { className: 'md-annot md-annot-static', 'data-extended': 'true', 'aria-hidden': true },
        h(InkMarks, { entries }))
    }

export {
  InkMarks,
  StaticInk,
  ShapeMark,
  paperInkColor,
  NOTE_FONTS,
  readStoredList,
  sketchPaths,
  normalizeHex,
  hexLuminance,
  MONO_LIGHT,
  MONO_DARK,
  roughLib,
  setRoughLib,
  ROUGH_VW,
  ROUGH_VH,
}
