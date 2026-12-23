/**
 * The reader's canvas: the single-page PdfViewer and the continuous column,
 * plus the chapter-wide plane (margins, dashed edge, `+` handles) both of them
 * and the right preview share.
 * @module dsh-pdf-workbench/client/features/reader/view
 */

import { readPageCacheLimit } from '../settings/prefs.js'
import { PLANE_MARGINS, clampInkPoint } from '../../shared/geometry.js'
import { KitButton } from '../../shared/kit.js'
import { format, translate } from '../../shared/locale.js'
import { h, useCallback, useEffect, useLayoutEffect, useRef, useState } from '../../shared/react.js'
import { PLANE_MARGINS_KEY } from '../../shared/storage-keys.js'
import { BlockOverlay, ReaderPage, applyPageZoom, pageHeightCache, paintPageCanvas, registerZoomPage } from './page.js'
import { markProgrammaticScroll } from './scroll-intent.js'

    /**
     * The shared plane's dashed edge with one "+" square per side. Used by the
     * reader and the right preview: the plane is chapter-wide, so both panes
     * show the same edge and the same handles.
     * @param {{ margins: object, onExpand: Function, compact?: boolean, fixed?: boolean, anchorRef?: object, hostRef?: object, version?: string }} props - the plane and the action; `compact` insets the box, `fixed` keeps it in the stage host (anchored by `anchorRef` and `hostRef`, re-measured on every `version` change).
     * @returns {import('react').ReactElement} the edge and its handles.
     */
    function PlaneBounds(props) {
      const margins = props.margins === undefined || props.margins === null ? PLANE_MARGINS : props.margins
      const compact = props.compact === true
      // Fixed mode renders the plane in the stage host (outside the scroller):
      // the dashed box stays visible around the page, but the two pages of
      // blank above/below never become scrollable blank space.
      const fixed = props.fixed === true
      const anchorRef = props.anchorRef
      const hostRef = props.hostRef
      // Direct style writes: the fixed box follows every scroll frame, and a
      // state update per frame re-rendered the whole plane subtree. The element
      // keeps its coordinates in its own style instead.
      const boxRef = useRef(null)
      useLayoutEffect(() => {
        if (!fixed) return undefined
        const update = () => {
          const anchor = anchorRef === null || anchorRef === undefined ? null : anchorRef.current
          const host = hostRef === null || hostRef === undefined ? null : hostRef.current
          const node = boxRef.current
          if (anchor === null || host === null || node === null || typeof anchor.getBoundingClientRect !== 'function') return
          const page = anchor.getBoundingClientRect()
          const frame = host.getBoundingClientRect()
          if (page.width <= 0 || page.height <= 0) return
          node.style.display = 'block'
          node.style.left = `${Math.round(page.left - frame.left - margins.left * page.width)}px`
          node.style.top = `${Math.round(page.top - frame.top - margins.top * page.height)}px`
          node.style.width = `${Math.round((1 + margins.left + margins.right) * page.width)}px`
          node.style.height = `${Math.round((1 + margins.top + margins.bottom) * page.height)}px`
        }
        update()
        let frame = 0
        const schedule = () => {
          if (frame !== 0) return
          frame = window.requestAnimationFrame(() => { frame = 0; update() })
        }
        window.addEventListener('scroll', schedule, true)
        window.addEventListener('resize', schedule)
        let observer = null
        const anchor = anchorRef === null || anchorRef === undefined ? null : anchorRef.current
        if (typeof ResizeObserver === 'function' && anchor !== null) {
          observer = new ResizeObserver(schedule)
          observer.observe(anchor)
        }
        return () => {
          window.removeEventListener('scroll', schedule, true)
          window.removeEventListener('resize', schedule)
          if (frame !== 0) window.cancelAnimationFrame(frame)
          if (observer !== null) observer.disconnect()
        }
      }, [fixed, anchorRef, hostRef, margins.left, margins.top, margins.right, margins.bottom, props.version])
      const expand = side => {
        if (typeof props.onExpand === 'function') props.onExpand(side)
        else expandPlaneMargin(side)
      }
      const handle = (side, style) => h(KitButton, {
        key: side,
        type: 'button',
        className: 'md-plane-add md-icon-btn',
        style,
        title: format(side === 'left' ? 'planeLeft' : side === 'right' ? 'planeRight' : side === 'top' ? 'planeUp' : 'planeDown'),
        'aria-label': format(side === 'left' ? 'planeLeft' : side === 'right' ? 'planeRight' : side === 'top' ? 'planeUp' : 'planeDown'),
        onClick: () => expand(side),
        onPointerDown: event => event.stopPropagation(),
      }, '+')
      const style = fixed
        ? { position: 'absolute', display: 'none' }
        : compact ? { inset: 0 } : {
          left: `${-margins.left * 100}%`,
          top: `${-margins.top * 100}%`,
          width: `${(1 + margins.left + margins.right) * 100}%`,
          height: `${(1 + margins.top + margins.bottom) * 100}%`,
        }
      return h('div', {
        className: 'md-plane-bounds',
        'data-fixed': fixed ? 'true' : undefined,
        'data-compact': compact ? 'true' : undefined,
        ref: boxRef,
        title: format('planeBoundsHint'),
        style,
      },
        handle('top', { left: '50%', top: '0%', transform: 'translate(-50%, -50%)' }),
        handle('bottom', { left: '50%', top: '100%', transform: 'translate(-50%, -50%)' }),
        handle('left', { left: '0%', top: '50%', transform: 'translate(-50%, -50%)' }),
        handle('right', { left: '100%', top: '50%', transform: 'translate(-50%, -50%)' }))
    }

    /**
     * The margins of the shared plane, as the user last widened them.
     * @returns {{ left: number, right: number, top: number, bottom: number }} page units.
     */
    function readPlaneMargins() {
      try {
        const raw = window.localStorage.getItem(PLANE_MARGINS_KEY)
        if (raw === null) return { ...PLANE_MARGINS }
        const parsed = JSON.parse(raw)
        const source = parsed !== null && typeof parsed === 'object' ? parsed : {}
        const pick = (value, fallback) => {
          const number = Math.round(Number(value))
          return Number.isFinite(number) ? Math.min(50, Math.max(0, number)) : fallback
        }
        return {
          left: pick(source.left, PLANE_MARGINS.left),
          right: pick(source.right, PLANE_MARGINS.right),
          top: pick(source.top, PLANE_MARGINS.top),
          bottom: pick(source.bottom, PLANE_MARGINS.bottom),
        }
      } catch {
        return { ...PLANE_MARGINS }
      }
    }

    /**
     * Remember the plane's margins.
     * @param {{ left: number, right: number, top: number, bottom: number }} margins - page units.
     * @returns {void}
     */
    function writePlaneMargins(margins) {
      try {
        window.localStorage.setItem(PLANE_MARGINS_KEY, JSON.stringify(margins))
      } catch {
        // storage unavailable: the wider plane lasts this visit
      }
    }

    /** Everything that shows the plane listens here, so a "+" in one pane is
     * immediately true in the other. */
    const planeMarginListeners = new Set()

    /**
     * Add one page to one side of the plane, in every pane at once.
     * @param {'left'|'right'|'top'|'bottom'} side - which edge.
     * @returns {{ left: number, right: number, top: number, bottom: number }} the new margins.
     */
    function expandPlaneMargin(side) {
      const current = readPlaneMargins()
      const next = { ...current, [side]: Math.min(50, current[side] + 1) }
      writePlaneMargins(next)
      for (const listener of [...planeMarginListeners]) {
        try { listener(next) } catch { /* a pane that is closing */ }
      }
      return next
    }

    /**
     * The shared plane as one object: margins plus every geometry question both
     * panes and the viewer ask from them. Kept in one place so the reader and
     * the right preview cannot drift apart again.
     * @param {{ left: number, right: number, top: number, bottom: number } | null} [margins] - the plane; defaults to the stored one.
     * @returns {object} `clampPoint`, `panLimit`, `clampPan`, `pageAtPointer`.
     */
    function createPlane(margins) {
      const plane = margins === undefined || margins === null ? readPlaneMargins() : margins
      return {
        margins: plane,
        /**
         * @param {[number, number]} point - unclamped page coordinates.
         * @returns {[number, number]} the point inside the plane.
         */
        clampPoint(point) {
          return clampInkPoint(point, plane)
        },
        /**
         * How far a page may move, in pixels, at this painted size.
         * @param {{ width: number, height: number }} size - painted page size.
         * @returns {{ minX: number, maxX: number, minY: number, maxY: number }} the range.
         */
        panLimit(size) {
          const width = size.width > 0 ? size.width : 600
          const height = size.height > 0 ? size.height : 800
          return {
            minX: -Math.round(width * plane.left),
            maxX: Math.round(width * plane.right),
            minY: -Math.round(height * plane.top),
            maxY: Math.round(height * plane.bottom + 24),
          }
        },
        /**
         * @param {{ x: number, y: number }} value - the wanted pan.
         * @param {{ width: number, height: number }} size - painted page size.
         * @returns {{ x: number, y: number }} the pan clamped to the plane.
         */
        clampPan(value, size) {
          const limit = this.panLimit(size)
          return {
            x: Math.min(limit.maxX, Math.max(limit.minX, value.x)),
            y: Math.min(limit.maxY, Math.max(limit.minY, value.y)),
          }
        },
        /**
         * The page whose paper is under the pointer, nearest by vertical distance.
         * @param {MouseEvent} event - pointer event.
         * @param {Map<number, HTMLElement>} nodes - mounted page boxes by page number.
         * @returns {number | null} the page number.
         */
        pageAtPointer(event, nodes) {
          let best = null
          let distance = Number.POSITIVE_INFINITY
          for (const [page, node] of nodes) {
            if (node === null || node === undefined || node.isConnected === false) continue
            const rect = node.getBoundingClientRect()
            if (rect.width === 0 || rect.height === 0) continue
            const gap = event.clientY < rect.top
              ? rect.top - event.clientY
              : event.clientY > rect.bottom ? event.clientY - rect.bottom : 0
            if (gap < distance) {
              distance = gap
              best = page
            }
          }
          return best
        },
      }
    }

    /**
     * Continuous mode: a column of lazily rendered pages.
     * @param {{ doc: object, count: number, scale: number, rootRef: object, onVisible: Function, registerSlot: Function, onError: Function, page?: number, margins?: { left: number, right: number } | null, onFollow?: Function, isSettling?: Function, topPad?: number, bottomPad?: number, overlayPage?: number, overlay?: unknown, overlayFor?: Function, showBlocks?: boolean, bookId?: string, code?: string, onPageNode?: Function }} props - the document and callbacks; `page` is the page being read, `onFollow`/`isSettling` gate the coarse page reports, the pads are the blank plane at the two ends, and `overlay` (or `overlayFor(page)`) paints marks on `overlayPage`.
     * @returns {import('react').ReactElement} the column.
     */
    function ContinuousView(props) {
      const total = Math.max(0, Number(props.count) || 0)
      const current = total === 0 ? 1 : Math.max(1, Math.min(total, Number(props.page) || 1))
      // The plane extends to both sides of the column exactly like the single
      // page. Without symmetric padding the right overhang was scrollable but
      // the left one was clipped at scrollLeft=0, which made the page look
      // off-centre and left no paper to move into on the left.
      const columnRef = useRef(null)
      const [pageWidth, setPageWidth] = useState(0)
      // Bumped when a mounted page caches its real height: the ghost slots below
      // need that number, and the WeakMap write itself does not re-render.
      const [, setHeightVersion] = useState(0)
      const noteHeight = useCallback(() => setHeightVersion(value => value + 1), [])
      useEffect(() => {
        const column = columnRef.current
        const canvas = column === null ? null : column.querySelector('.md-reader-canvas')
        if (canvas === null || canvas === undefined) return undefined
        const measure = () => setPageWidth(canvas.getBoundingClientRect().width)
        measure()
        if (typeof ResizeObserver !== 'function') return undefined
        const observer = new ResizeObserver(measure)
        observer.observe(canvas)
        return () => observer.disconnect()
      }, [props.doc, props.scale, props.page, props.count])
      const margins = props.margins === null || props.margins === undefined ? null : props.margins
      const padLeft = margins === null || pageWidth <= 0 ? 0 : Math.round(pageWidth * margins.left)
      const padRight = margins === null || pageWidth <= 0 ? 0 : Math.round(pageWidth * margins.right)
      useEffect(() => {
        if (padLeft === 0 && padRight === 0) return
        const column = columnRef.current
        const stage = column === null ? null : column.closest('.md-reader-stage')
        const canvas = column === null ? null : column.querySelector('.md-reader-canvas')
        if (stage === null || canvas === null || canvas === undefined) return
        const stageRect = stage.getBoundingClientRect()
        const pageRect = canvas.getBoundingClientRect()
        const centre = stage.scrollLeft + (pageRect.left - stageRect.left) + pageRect.width / 2
        const wanted = centre - stage.clientWidth / 2
        stage.scrollLeft = Math.max(0, Math.min(stage.scrollWidth - stage.clientWidth, wanted))
      }, [padLeft, padRight])
      // Only the pages around the one being read are mounted. A 300-page chapter
      // used to create 300 components (and 300 observers) up front; the rest stay
      // cheap ghosts until the reader approaches them.
      const from = Math.max(1, current - 12)
      const to = Math.min(total, current + 12)
      // Height one ghost must reserve. A ghost used to be 240px tall while a real
      // page is ~1000px, so every time the mounted window moved, the pages that
      // left it collapsed and pulled the column thousands of pixels up: a normal
      // scroll landed outside the mounted band, where nothing is mounted to
      // report a new page — the column stayed blank. Reserving a measured page's
      // real height keeps the column's total height stable while the window
      // moves. Cheap enough: a WeakMap lookup, no extra getPage.
      const measuredHeights = pageHeightCache.get(props.doc)
      const measuredBase = measuredHeights === undefined
        ? 0
        : (measuredHeights.get(current) ?? measuredHeights.values().next().value ?? 0)
      const ghostHeight = measuredBase > 0 ? Math.round(measuredBase * props.scale) : 0
      // The mounted window follows page reports, and a report only comes from a
      // mounted page. A scrollbar drag, a wheel fling or Page Down can therefore
      // leave the viewport below (or above) the whole band with no mounted page
      // under it: nothing reports, the window never moves, and the reader looks
      // at blank paper for ever. When the viewport leaves the band, publish the
      // page it is actually on; the window recentres there on the next render.
      // `onFollow` lets a view whose page reports are deliberately coarse (the
      // right preview, which must not publish every 50% crossing) still hand the
      // window a page.
      const follow = typeof props.onFollow === 'function' ? props.onFollow : props.onVisible
      // A programmatic scroll (page jump, mode switch, zoom) crosses the ghost
      // band on purpose; while one is settling its pages must not be published.
      const settling = typeof props.isSettling === 'function' ? props.isSettling : null
      useEffect(() => {
        const root = props.rootRef === null || props.rootRef === undefined ? null : props.rootRef.current
        if (root === null || root === undefined || typeof follow !== 'function') return undefined
        let timer = null
        const onScroll = () => {
          if (timer !== null) clearTimeout(timer)
          timer = setTimeout(() => {
            timer = null
            const column = columnRef.current
            if (column === null) return
            if (settling !== null && settling()) return
            const slots = column.querySelectorAll('.md-reader-slot')
            if (slots.length === 0) return
            const edge = root.getBoundingClientRect().top + 24
            const first = slots[0].getBoundingClientRect()
            const last = slots[slots.length - 1].getBoundingClientRect()
            const step = (ghostHeight > 0 ? ghostHeight : 900) + 18
            let target = 0
            if (last.bottom < edge) {
              // Scrolled past the band: count the ghost pages between its end and
              // the viewport's top edge.
              target = Math.min(total, to + 1 + Math.floor((edge - last.bottom) / step))
            } else if (first.top > edge) {
              // Scrolled above the band: count the ghost pages above it.
              target = Math.max(1, from - 1 - Math.floor((first.top - edge) / step))
            }
            if (target > 0 && target !== current) follow(target)
          }, 140)
        }
        root.addEventListener('scroll', onScroll, { passive: true })
        return () => {
          root.removeEventListener('scroll', onScroll)
          if (timer !== null) clearTimeout(timer)
        }
      }, [props.doc, props.rootRef, follow, settling, current, from, to, ghostHeight, total])
      const pages = []
      // The plane's margins at the ends of the column: blank paper where the
      // reader may write above the first page and below the last one.
      const topPad = Math.max(0, Math.round(Number(props.topPad) || 0))
      const bottomPad = Math.max(0, Math.round(Number(props.bottomPad) || 0))
      if (topPad > 0) pages.push(h('div', { key: 'pad-top', className: 'md-reader-plane-pad', style: { height: `${topPad}px` } }))
      for (let page = 1; page <= total; page += 1) {
        if (page < from || page > to) {
          pages.push(h('div', {
            key: page,
            className: 'md-reader-slot md-reader-ghost',
            style: ghostHeight > 0 ? { minHeight: `${ghostHeight}px` } : undefined,
          },
            h('span', { className: 'md-reader-page-no', 'aria-hidden': true }, String(page))))
          continue
        }
        // The page being read owns the interactive layer; every other painted
        // page carries its committed marks so scrolling never strips a page of
        // its ink (the old single overlay moved page to page as a flash).
        const overlay = page === props.overlayPage
          ? props.overlay
          : (typeof props.overlayFor === 'function' ? props.overlayFor(page) : null)
        pages.push(h(ReaderPage, {
          key: page,
          doc: props.doc,
          pageNumber: page,
          scale: props.scale,
          rootRef: props.rootRef,
          onVisible: props.onVisible,
          registerSlot: props.registerSlot,
          onMeasured: noteHeight,
          showBlocks: props.showBlocks,
          bookId: props.bookId,
          code: props.code,
          onError: props.onError,
          // Every page reports its own box: the plane measures pointers
          // against the page being read, and that page can change while the
          // reader scrolls.
          onPageNode: props.onPageNode,
          overlay,
          overlayPage: page,
          // The page the reader is on, so this page can keep its bitmap warm
          // while it is one of the two neighbours on either side.
          currentPage: props.overlayPage,
        }))
      }
      if (bottomPad > 0) pages.push(h('div', { key: 'pad-bottom', className: 'md-reader-plane-pad', style: { height: `${bottomPad}px` } }))
      return h('div', {
        className: 'md-reader-continuous',
        ref: columnRef,
        style: padLeft === 0 && padRight === 0 ? undefined : { paddingLeft: `${padLeft}px`, paddingRight: `${padRight}px` },
      }, pages)
    }

    /**
     * Content bounds for a wheel over a continuous column. The top/bottom
     * writing pads are scrollable for the hand tool's pointer drag, but the
     * wheel stops at the first/last real page instead of entering blank paper.
     * @param {number} scrollTop - current stage offset.
     * @param {number} deltaY - wheel delta.
     * @param {number} unit - pixels per wheel delta unit.
     * @param {number} min - top of the first real page in scroll coordinates.
     * @param {number} max - bottom of the last real page in scroll coordinates.
     * @returns {number | null} clamped target when the wheel would leave the
     *   content range; null lets the native in-range wheel scroll proceed.
     */
    function clampContinuousWheelScroll(scrollTop, deltaY, unit, min, max) {
      const raw = scrollTop + deltaY * unit
      if (raw >= min && raw <= max) return null
      return Math.max(min, Math.min(max, raw))
    }

    /** The viewport's top reading line, measured from the stage's top edge. */
    const VIEWPORT_ANCHOR_EDGE = 24

    /**
     * Capture the page and the exact point of the document under the viewport's
     * top edge. All zoom/fit paths share this so a scale change keeps the point
     * being read instead of jumping to the page's top.
     * @param {any} stage - the scrolling stage element.
     * @param {{ mode?: string, page?: number }} [options] - current mode and page (the page names a single page).
     * @returns {{ box: any, page: number, fraction: number, reference: number } | null} the anchor, or null when no page is measured.
     */
    function captureViewportAnchor(stage, options) {
      if (stage === null || stage === undefined || typeof stage.querySelectorAll !== 'function'
        || typeof stage.getBoundingClientRect !== 'function') return null
      const settings = options === null || options === undefined ? {} : options
      const single = settings.mode === 'single'
      const boxes = stage.querySelectorAll(single ? '.md-reader-single-page' : '.md-reader-page-wrap')
      const stageRect = stage.getBoundingClientRect()
      const line = stageRect.top + VIEWPORT_ANCHOR_EDGE
      const pageOf = box => {
        if (single) return Number(settings.page) || 0
        const slot = box.closest('.md-reader-slot')
        const label = slot === null ? null : slot.querySelector('.md-reader-page-no')
        return label === null ? 0 : Number.parseInt(label.textContent || '', 10) || 0
      }
      let below = null
      let above = null
      for (const box of boxes) {
        const rect = box.getBoundingClientRect()
        if (!(rect.height > 0)) continue
        if (line >= rect.top && line <= rect.bottom) {
          return {
            box,
            page: pageOf(box),
            fraction: Math.max(0, Math.min(1, (line - rect.top) / rect.height)),
            reference: line - stageRect.top,
          }
        }
        if (rect.top > line) {
          if (below === null || rect.top < below.rect.top) below = { box, rect }
        } else if (above === null || rect.bottom > above.rect.bottom) {
          above = { box, rect }
        }
      }
      // At the top of a page the viewport's top-edge line usually sits in the
      // page-number band above the paper. Anchor to that page's top (or bottom
      // when the line falls in the gap below it) at its current viewport y,
      // rather than returning no anchor and letting the page slide.
      if (below !== null && below.rect.top < stageRect.bottom) {
        return { box: below.box, page: pageOf(below.box), fraction: 0, reference: below.rect.top - stageRect.top }
      }
      if (above !== null) {
        return { box: above.box, page: pageOf(above.box), fraction: 1, reference: above.rect.bottom - stageRect.top }
      }
      return null
    }

    /**
     * Resolve the page box an anchor belongs to, including after React replaced
     * the mounted page nodes with an equivalent one.
     * @param {any} stage - the scrolling stage element.
     * @param {{ box?: any, page?: number }} anchor - a captured anchor.
     * @returns {any} the page box, or null.
     */
    function anchorBoxOf(stage, anchor) {
      if (stage === null || stage === undefined || anchor === null || anchor === undefined) return null
      if (anchor.box !== null && anchor.box !== undefined && anchor.box.isConnected !== false
        && (typeof stage.contains !== 'function' || stage.contains(anchor.box))) return anchor.box
      const page = Number(anchor.page)
      if (!Number.isFinite(page) || page <= 0 || typeof stage.querySelectorAll !== 'function') return null
      if (typeof stage.getAttribute === 'function' && stage.getAttribute('data-mode') === 'single') {
        return stage.querySelector('.md-reader-single-page')
      }
      for (const box of stage.querySelectorAll('.md-reader-page-wrap')) {
        const slot = box.closest('.md-reader-slot')
        const label = slot === null ? null : slot.querySelector('.md-reader-page-no')
        if (label !== null && Number.parseInt(label.textContent || '', 10) === page) return box
      }
      return null
    }

    /**
     * Put the captured point back under the viewport's top edge. The write is
     * marked programmatic so the auto-hiding chrome does not read it as an
     * upward wheel gesture.
     * @param {any} stage - the scrolling stage element.
     * @param {{ box?: any, page?: number, fraction?: number, reference?: number } | null} anchor - the anchor.
     * @returns {boolean} whether a page box was found and the scroll written.
     */
    function restoreViewportAnchor(stage, anchor) {
      if (stage === null || stage === undefined || anchor === null || anchor === undefined) return false
      if (typeof stage.getBoundingClientRect !== 'function') return false
      const box = anchorBoxOf(stage, anchor)
      if (box === null || box === undefined || typeof box.getBoundingClientRect !== 'function') return false
      const boxRect = box.getBoundingClientRect()
      const stageRect = stage.getBoundingClientRect()
      if (!(boxRect.height > 0)) return false
      const fraction = Number.isFinite(Number(anchor.fraction)) ? Number(anchor.fraction) : 0
      const reference = Number.isFinite(Number(anchor.reference)) ? Number(anchor.reference) : VIEWPORT_ANCHOR_EDGE
      const wanted = stage.scrollTop + (boxRect.top - stageRect.top) + fraction * boxRect.height - reference
      markProgrammaticScroll(stage)
      stage.scrollTop = Math.max(0, wanted)
      return true
    }

    /**
     * Ghost slots above the mounted window reserve page heights too. Scale them
     * with the same ratio as the painted pages while a gesture previews, so the
     * anchor does not drift and React's settle does not resize them alone.
     * @param {any} stage - the scrolling stage element.
     * @returns {Array<{ node: any, height: number, original: string }>} captured slots.
     */
    function captureGhostSlots(stage) {
      const list = []
      if (stage === null || stage === undefined || typeof stage.querySelectorAll !== 'function') return list
      for (const node of stage.querySelectorAll('.md-reader-slot.md-reader-ghost')) {
        const height = Number.parseFloat(String(node.style.minHeight))
        if (Number.isFinite(height) && height > 0) list.push({ node, height, original: node.style.minHeight })
      }
      return list
    }

    /**
     * @param {Array<{ node: any, height: number }>} ghosts - slots from {@link captureGhostSlots}.
     * @param {number} ratio - preview scale ratio.
     * @returns {void}
     */
    function scaleGhostSlots(ghosts, ratio) {
      if (!Number.isFinite(Number(ratio)) || ratio <= 0) return
      for (const ghost of ghosts) {
        if (ghost.node.isConnected !== false) ghost.node.style.minHeight = `${Math.round(ghost.height * ratio)}px`
      }
    }

    /**
     * @param {Array<{ node: any, original: string }>} ghosts - slots from {@link captureGhostSlots}.
     * @returns {void}
     */
    function restoreGhostSlots(ghosts) {
      for (const ghost of ghosts) {
        if (ghost.node.isConnected !== false) ghost.node.style.minHeight = ghost.original
      }
    }

    /**
     * A direct scale change that has no interactive gesture (Fit, auto-fit, a
     * followed zoom): stretch the already-painted bitmaps and reserve the new
     * heights synchronously before React commits the new scale, so the page
     * never opens a blank band. The caller restores the anchor and holds it
     * across the React commit.
     * @param {any} stage - the scrolling stage element.
     * @param {number} from - committed scale.
     * @param {number} to - new scale.
     * @param {{ box?: any, page?: number, fraction?: number, reference?: number } | null} anchor - point to keep.
     * @returns {boolean} whether a preview was applied.
     */
    function applyScalePreview(stage, from, to, anchor) {
      if (stage === null || stage === undefined || !(from > 0) || !(to > 0) || Math.abs(to - from) < 0.001) return false
      applyPageZoom(stage, { from, to, phase: 'gesture', preview: true, allPages: true })
      applyPageZoom(stage, { from, to, phase: 'settle', preview: true, allPages: true })
      if (anchor !== null && anchor !== undefined) restoreViewportAnchor(stage, anchor)
      return true
    }

    /**
     * One scrollable PDF view: the stage, the page box, the painting, and the
     * zoom value it reports back. Bilingual columns pass `variant: 'column'`
     * so the caller owns the scroll container. Extra layers (the overlay
     * masks) arrive as children so their geometry is the page box, never the
     * stage: that is what keeps a mask on the right spot at any zoom.
     * @param {{ variant: string, mode: string, doc: object, page: number, count: number, scale: number | null, fitScale: Function, stageRef: object, rootRef: object, onScale: Function, onVisible: Function, onError: Function, registerSlot: Function, showBlocks: boolean, bookId: string, code: string, children: object, onRefit?: Function, onFitStart?: Function, fitMode?: boolean, fitPadAnchor?: boolean, padAnchor?: object | null, pan?: { x: number, y: number } | null, panEnabled?: boolean, margins?: { left: number, right: number, top: number, bottom: number } | null, panNeeds?: { top?: number, bottom?: number } | null, onPan?: Function, scrollGrab?: boolean, onFollow?: Function, isSettling?: Function, onPageNode?: Function, overlay?: unknown, overlayFor?: Function, overlayPage?: number, stableHost?: boolean, onExpandPlane?: Function, captureLayer?: unknown }} props - the document, the position and the callbacks; `onRefit`/`fitMode` re-fit on a stage resize, `onFitStart` marks the start of a fit-width transition, `fitPadAnchor`/`padAnchor` hand the post-settle top-plane shift to exact anchors instead of the raw pad delta, `pan`/`panEnabled`/`panNeeds`/`onPan`/`scrollGrab` move the page or the column, `stableHost`/`onExpandPlane` keep the plane's edge, and `overlay`/`overlayFor`/`overlayPage` are the page's ink with `captureLayer` as the pointer layer.
     * @returns {import('react').ReactElement} the view.
     */
    function PdfViewer(props) {
      const canvas = useRef(null)
      // The page container (canvas plus its ink): what a zoom gesture scales
      // with CSS while the wheel is moving.
      const pageBox = useRef(null)
      const stage = useRef(null)
      const task = useRef(null)
      // Warm bitmaps for the pages around this one, so turning a page shows the
      // page immediately instead of a blank canvas. Cleared whenever the
      // document, the zoom or the stage size changes: a stale bitmap at another
      // scale would be worse than a short wait.
      const pageCache = useRef(new Map())
      const cacheGen = useRef(0)
      const [paintedScale, setPaintedScale] = useState(null)
      // One page's painted height, learned while continuous mode measures page
      // one. It sizes the blank plane margins above the first page and below
      // the last, where the reader may write.
      const [pageHeight, setPageHeight] = useState(0)
      // Page one's intrinsic width, keyed by document. While a settled re-fit is
      // pending, the continuous column can resolve its null "fit" scale from
      // this instead of flashing at scale 1 for one render.
      const baseWidth = useRef({ doc: null, width: 0 })
      const settledFitAnchor = useRef(null)
      // The parent keeps the same ref for keyboard scrolling and fit width, so
      // the viewer hands its stage to that ref instead of hiding it.
      const attachStage = node => {
        stage.current = node
        if (props.stageRef !== null && props.stageRef !== undefined) props.stageRef.current = node
      }
      // The writing margins above page one and below the last page belong to
      // the hand tool. A wheel scroll must not enter them, while the pointer
      // drag (`scrollGrab`) keeps writing offsets directly and can still reach
      // both pads. Measure the pads from the mounted column so zoom and
      // repagination use the current sizes.
      useEffect(() => {
        if (props.mode !== 'continuous' || props.doc === null || props.doc === undefined) return undefined
        const node = stage.current
        if (node === null || node === undefined) return undefined
        const onWheel = event => {
          if (event.defaultPrevented || event.ctrlKey === true || event.metaKey === true || event.shiftKey === true) return
          const deltaY = Number(event.deltaY)
          if (!(deltaY !== 0)) return
          const column = node.querySelector('.md-reader-continuous')
          if (column === null || column === undefined) return
          const first = column.firstElementChild
          const last = column.lastElementChild
          const topPad = first !== null && first !== undefined && first.classList.contains('md-reader-plane-pad')
            ? first.getBoundingClientRect().height : 0
          const bottomPad = last !== null && last !== undefined && last.classList.contains('md-reader-plane-pad')
            ? last.getBoundingClientRect().height : 0
          if (!(topPad > 0) && !(bottomPad > 0)) return
          const min = topPad > 0 ? topPad : 0
          const max = Math.max(min, node.scrollHeight - bottomPad - node.clientHeight)
          const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node.clientHeight : 1
          const target = clampContinuousWheelScroll(node.scrollTop, deltaY, unit, min, max)
          if (target === null) return
          event.preventDefault()
          node.scrollTop = target
        }
        node.addEventListener('wheel', onWheel, { passive: false })
        return () => node.removeEventListener('wheel', onWheel)
      }, [props.mode, props.doc])
      // Coming back from the continuous column, the stage can be scrolled
      // thousands of pixels down; the single view is much shorter, and a stale
      // scroll offset leaves its one page outside the viewport (blank). Enter the
      // single view at the top.
      const lastMode = useRef(props.mode)
      useEffect(() => {
        const previous = lastMode.current
        lastMode.current = props.mode
        if (previous === props.mode || props.mode !== 'single') return
        const node = stage.current
        if (node === null) return
        markProgrammaticScroll(node)
        node.scrollTop = 0
        node.scrollLeft = 0
      }, [props.mode])

      useEffect(() => {
        cacheGen.current += 1
        pageCache.current.clear()
      }, [props.doc, props.mode, paintedScale])

      useEffect(() => {
        if (typeof window === 'undefined') return undefined
        const onResize = () => {
          cacheGen.current += 1
          pageCache.current.clear()
        }
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
      }, [])

      // "Fit the width" is a choice, not a number: when the stage itself gets
      // narrower — the DSH sidebar closes, the blank sheet takes half the
      // reader, the right rail opens, the window is resized — the page must be
      // measured again or it keeps the width it was painted at and runs off the
      // paper. Manual zoom is a stored number and is deliberately left alone, so
      // only the fit reading asks the reader to re-fit.
      //
      // The width often changes over several frames (the native sidebar
      // animation or the split grip). Waiting alone made the page sit at its
      // old size for the whole animation and then snap to the new size. Scale
      // the already-painted pages with transforms during that gesture (the
      // same compositor-only path as the wheel zoom), then commit one real
      // re-fit after the width has been quiet for 120ms. No PDF raster runs per
      // frame, and the existing zoom-anchor guard keeps the top page stable.
      useEffect(() => {
        const stage = props.stageRef === null || props.stageRef === undefined ? null : props.stageRef.current
        const onRefit = props.onRefit
        const onFitStart = props.onFitStart
        if (stage === null || stage === undefined || typeof ResizeObserver !== 'function') return undefined
        if (typeof onRefit !== 'function') return undefined
        let last = stage.clientWidth
        let timer = null
        let preview = false
        let startAvailable = 0
        let lastAvailable = 0
        let scrollAnchor = null
        // The page under the viewport's top edge, plus where inside that page
        // the edge falls. Keeping this exact point fixed while the page grows
        // avoids the previous page-top-only anchor making the text slide and
        // snap back when the reader was part-way down a page.
        const captureScrollAnchor = () => captureViewportAnchor(stage, { mode: props.mode, page: props.page })
        const keepScrollAnchor = anchor => restoreViewportAnchor(stage, anchor)
        // Ghost slots above the mounted window are not part of zoomPages. If
        // they keep their old min-height during the preview, React enlarges or
        // shrinks them all at the settled commit and the anchor page jumps for
        // one painted frame. Scale their reserved heights with the same ratio.
        let ghostSlots = []
        const captureGhosts = () => captureGhostSlots(stage)
        const scaleGhosts = ratio => scaleGhostSlots(ghostSlots, ratio)
        const restoreGhosts = () => restoreGhostSlots(ghostSlots)
        const cancelPreview = () => {
          if (!preview) return
          preview = false
          settledFitAnchor.current = null
          applyPageZoom(stage, { phase: 'cancel' })
          restoreGhosts()
          keepScrollAnchor(scrollAnchor)
          scrollAnchor = null
          ghostSlots = []
          if (typeof onFitStart === 'function') onFitStart(null)
        }
        const finish = () => {
          timer = null
          if (!preview) return
          preview = false
          const ratio = startAvailable > 0 ? lastAvailable / startAvailable : 1
          if (Math.abs(ratio - 1) < 0.001) {
            settledFitAnchor.current = null
            applyPageZoom(stage, { phase: 'cancel' })
            restoreGhosts()
            keepScrollAnchor(scrollAnchor)
            scrollAnchor = null
            ghostSlots = []
            if (typeof onFitStart === 'function') onFitStart(null)
            return
          }
          applyPageZoom(stage, { phase: 'settle', preview: true, from: 1, to: ratio })
          scaleGhosts(ratio)
          keepScrollAnchor(scrollAnchor)
          if (props.fitPadAnchor === true && scrollAnchor !== null && scrollAnchor !== undefined) settledFitAnchor.current = scrollAnchor
          scrollAnchor = null
          ghostSlots = []
          onRefit()
        }
        const observer = new ResizeObserver(() => {
          const width = stage.clientWidth
          if (width === last) return
          const previousWidth = last
          last = width
          if (props.fitMode !== true) return
          if (timer !== null) clearTimeout(timer)
          timer = null
          const available = width - 48
          if (!(available > 48)) {
            cancelPreview()
            return
          }
          if (!preview) {
            const before = previousWidth - 48
            if (!(before > 0)) return
            // A wheel/pinch zoom preview already owns the page snapshots; leave
            // that gesture alone and only keep the ordinary settled re-fit.
            let zooming = false
            const boxes = stage.querySelectorAll('.md-reader-page-wrap')
            for (const box of boxes) {
              if (box.style.transform !== '') { zooming = true; break }
            }
            if (!zooming) {
              startAvailable = before
              lastAvailable = available
              preview = true
              scrollAnchor = captureScrollAnchor()
              settledFitAnchor.current = null
              ghostSlots = captureGhosts()
              if (typeof onFitStart === 'function') {
                onFitStart(scrollAnchor === null ? { anchor: null } : { anchor: { page: scrollAnchor.page, fraction: scrollAnchor.fraction, reference: scrollAnchor.reference } })
              }
              applyPageZoom(stage, { phase: 'gesture', preview: true, from: 1, to: available / startAvailable, allPages: true })
              scaleGhosts(available / startAvailable)
              keepScrollAnchor(scrollAnchor)
            } else {
              timer = setTimeout(() => { timer = null; onRefit() }, 120)
              return
            }
          } else {
            lastAvailable = available
            applyPageZoom(stage, { phase: 'gesture', preview: true, from: 1, to: available / startAvailable, allPages: true })
            scaleGhosts(available / startAvailable)
            keepScrollAnchor(scrollAnchor)
          }
          timer = setTimeout(finish, 120)
        })
        observer.observe(stage)
        return () => {
          observer.disconnect()
          if (timer !== null) clearTimeout(timer)
          cancelPreview()
        }
      }, [props.stageRef, props.onRefit, props.onFitStart, props.fitMode])

      // A cached page at the current zoom: its own width resolves "fit" the same
      // way the paint would, so no getPage round trip is needed to show it.
      const cachedPaint = useCallback(pageNumber => {
        const entry = pageCache.current.get(pageNumber)
        if (entry === undefined) return null
        const used = props.scale === null ? props.fitScale(entry.baseWidth) : props.scale
        if (Math.abs(used - entry.scale) > 0.001) return null
        return { entry, used }
      }, [props.fitScale, props.scale])

      // Let a zoom gesture scale the single page with CSS while the wheel is
      // moving; the registry is filtered by scroll container, so this page is
      // only touched by a gesture inside its own stage.
      useEffect(() => {
        if (props.mode === 'continuous' || props.doc === null || props.doc === undefined) return undefined
        const node = canvas.current
        const box = pageBox.current
        if (node === null || box === null) return undefined
        return registerZoomPage({ canvas: node, box, slot: null })
      }, [props.mode, props.doc])

      // Paint the single page. A page or zoom change cancels the previous
      // render, so a fast zoom never leaves a stale bitmap on top.
      useEffect(() => {
        if (props.mode === 'continuous' || props.doc === null || props.doc === undefined) return undefined
        const node = canvas.current
        if (node === null) return undefined
        const shot = cachedPaint(props.page)
        if (shot !== null) {
          node.width = shot.entry.canvas.width
          node.height = shot.entry.canvas.height
          node.style.width = shot.entry.cssWidth
          node.style.height = shot.entry.cssHeight
          const context = node.getContext('2d')
          if (context !== null) context.drawImage(shot.entry.canvas, 0, 0)
          if (props.scale === null) props.onScale(shot.used)
          return undefined
        }
        let cancelled = false
        void (async () => {
          try {
            const page = await props.doc.getPage(props.page)
            if (cancelled) return
            const base = page.getViewport({ scale: 1 })
            const used = props.scale === null ? props.fitScale(base.width) : props.scale
            if (task.current !== null) {
              try { task.current.cancel() } catch { /* already finished */ }
              task.current = null
            }
            const render = paintPageCanvas(page, node, used)
            task.current = render
            await render.promise
            if (cancelled) return
            setPaintedScale(current => (current === used ? current : used))
            // The document starts at "fit width", which is only known after the
            // first page's size is; record it so later zoom is relative to it.
            if (props.scale === null) props.onScale(used)
          } catch (error) {
            if (cancelled) return
            const name = error !== null && error !== undefined ? String(error.name) : ''
            if (name === 'RenderingCancelledException' || name === 'AbortException') return
            props.onError(error)
          }
        })()
        return () => {
          cancelled = true
          if (task.current !== null) {
            try { task.current.cancel() } catch { /* already finished */ }
            task.current = null
          }
        }
      }, [props.doc, props.page, props.scale, props.mode, props.fitScale, props.onScale, props.onError, cachedPaint])

      // Warm the adjacent pages while the reader is idle. A page that fails to
      // warm is simply painted on demand, as before.
      useEffect(() => {
        if (props.mode === 'continuous' || props.doc === null || props.doc === undefined || paintedScale === null) return undefined
        const generation = cacheGen.current
        const doc = props.doc
        const total = Number(props.count) || 0
        const targets = [props.page - 1, props.page + 1]
          .filter(page => page >= 1 && (total <= 0 || page <= total))
        const idle = typeof requestIdleCallback === 'function'
          ? callback => requestIdleCallback(callback, { timeout: 800 })
          : callback => setTimeout(callback, 120)
        let cancelled = false
        // A fast page flip must not leave the previous warm-up painting: each
        // pending render is cancelled when this effect is torn down.
        const pending = new Map()
        const warm = async pageNumber => {
          if (cancelled || generation !== cacheGen.current || pageCache.current.has(pageNumber)) return
          try {
            const page = await doc.getPage(pageNumber)
            if (cancelled || generation !== cacheGen.current) return
            const base = page.getViewport({ scale: 1 })
            const used = props.scale === null ? props.fitScale(base.width) : props.scale
            if (Math.abs(used - paintedScale) > 0.001) return
            const offscreen = document.createElement('canvas')
            const render = paintPageCanvas(page, offscreen, used)
            pending.set(pageNumber, render)
            await render.promise
            pending.delete(pageNumber)
            if (cancelled || generation !== cacheGen.current) return
            pageCache.current.set(pageNumber, {
              canvas: offscreen,
              baseWidth: base.width,
              scale: used,
              cssWidth: offscreen.style.width,
              cssHeight: offscreen.style.height,
            })
            const keepWarm = readPageCacheLimit()
            while (pageCache.current.size > keepWarm) {
              const oldest = pageCache.current.keys().next().value
              pageCache.current.delete(oldest)
            }
          } catch {
            // A page that fails to warm paints normally when the reader reaches it.
            pending.delete(pageNumber)
          }
        }
        const handles = targets.map(pageNumber => idle(() => { void warm(pageNumber) }))
        return () => {
          cancelled = true
          if (typeof cancelIdleCallback === 'function') handles.forEach(handle => cancelIdleCallback(/** @type {number} */ (handle)))
          else handles.forEach(handle => clearTimeout(handle))
          for (const render of pending.values()) {
            try { render.cancel() } catch { /* already finished */ }
          }
          pending.clear()
        }
      }, [props.doc, props.mode, props.page, props.count, props.scale, props.fitScale, paintedScale])

      // Continuous mode has no single-page paint to learn the page size from,
      // so measure page one instead of leaving the scale unknown.
      useEffect(() => {
        if (props.scale !== null || props.mode !== 'continuous' || props.doc === null || props.doc === undefined) return undefined
        let cancelled = false
        void props.doc.getPage(1).then(page => {
          if (cancelled) return
          const base = page.getViewport({ scale: 1 })
          baseWidth.current = { doc: props.doc, width: base.width }
          const used = props.fitScale(base.width)
          props.onScale(used)
          setPageHeight(Math.round(base.height * used))
        }).catch(() => {})
        return () => { cancelled = true }
      }, [props.doc, props.mode, props.scale, props.fitScale, props.onScale])

      // Continuous mode pans nothing, so its plane margins are real blank space
      // at the ends of the column: one page above the first page and one below
      // the last. Measured pages update the height when the zoom changes.
      useEffect(() => {
        if (props.mode !== 'continuous' || props.doc === null || props.doc === undefined) return undefined
        if (props.scale === null) return undefined
        let cancelled = false
        void props.doc.getPage(1).then(page => {
          if (cancelled) return
          setPageHeight(Math.round(page.getViewport({ scale: props.scale }).height))
        }).catch(() => {})
        return () => { cancelled = true }
      }, [props.doc, props.mode, props.scale])

      // Panning the shared annotation plane. Any mode that has no room of its
      // own (continuous scrolls its own column) pans by dragging the stage; the
      // hand tool and the space bar are the only gestures that move the page, so
      // a drawing tool never fights a drag.
      const pan = props.pan !== null && props.pan !== undefined ? props.pan : null
      const panEnabled = props.panEnabled === true
      const panDrag = useRef(null)
      // The plane is finite: with the page on screen, the hand may move it by
      // the plane's margins (five page widths each side, one page height each
      // way by default). The clamp follows the zoom because it uses the painted
      // canvas size. The geometry lives in `createPlane`, the same object the
      // reader and the preview use.
      const plane = createPlane(props.margins === undefined ? null : props.margins)
      const planeMargins = plane.margins
      // Continuous mode's blank margins at the two ends of the column, in pixels.
      const padTop = Math.round(pageHeight * planeMargins.top)
      const padBottom = Math.round(pageHeight * planeMargins.bottom)
      // The top pad sits above every page, so growing it pushes the whole column
      // down. Compensate the scroll so the page being read stays where it is
      // (without this, opening a chapter scrolled to page N lands on blank paper
      // the moment the pad is measured).
      const lastPadTop = useRef(0)
      useEffect(() => {
        const node = stage.current
        const delta = padTop - lastPadTop.current
        lastPadTop.current = padTop
        if (node === null || delta === 0) return
        // A scale settle (explicit Fit / zoom / fit-width) already put the
        // exact point back under the top edge. When the top-pad height lands in
        // that same commit, adjusting scrollTop by the raw pad delta again would
        // move the page a second time; use the captured point instead. The raw
        // delta stays for the first measurement (no anchor yet) and for a pad
        // change that arrives alone after the anchor has landed.
        const explicit = props.padAnchor === undefined ? null : props.padAnchor
        const anchor = explicit !== null ? explicit : settledFitAnchor.current
        const anchored = explicit !== null || props.fitPadAnchor === true
        if (anchored && anchor !== null && anchor !== undefined) {
          if (explicit === null) settledFitAnchor.current = null
          if (restoreViewportAnchor(node, anchor)) return
        }
        markProgrammaticScroll(node)
        node.scrollTop += delta
      }, [padTop])
      const pageSize = () => {
        const node = canvas.current
        const rect = node === null ? null : node.getBoundingClientRect()
        return {
          width: rect === null ? 0 : rect.width,
          height: rect === null ? 0 : rect.height,
        }
      }
      // How far the page may move vertically. Without off-page notes the page
      // stays put (single mode reads as one page); notes above/below unlock just
      // enough room to bring them into view, plus a small breathing space.
      const verticalNeeds = props.panNeeds === null || props.panNeeds === undefined ? null : props.panNeeds
      const clampPan = value => {
        const size = pageSize()
        if (verticalNeeds === null) return plane.clampPan(value, size)
        const limit = plane.panLimit(size)
        const height = size.height > 0 ? size.height : 800
        const top = Math.max(0, Math.min(plane.margins.top, Number(verticalNeeds.top) || 0))
        const bottom = Math.max(0, Math.min(plane.margins.bottom, Number(verticalNeeds.bottom) || 0))
        const minY = top > 0 ? -(Math.round(height * top) + 24) : 0
        const maxY = bottom > 0 ? Math.round(height * bottom) + 24 : 0
        return {
          x: Math.max(limit.minX, Math.min(limit.maxX, value.x)),
          y: Math.max(minY, Math.min(maxY, value.y)),
        }
      }
      const needsKey = verticalNeeds === null ? '' : `${verticalNeeds.top}|${verticalNeeds.bottom}`
      useEffect(() => {
        if (pan === null || pan === undefined || typeof props.onPan !== 'function' || verticalNeeds === null) return
        const next = clampPan(pan)
        if (next.x !== pan.x || next.y !== pan.y) props.onPan(next)
      }, [needsKey])
      const beginPan = event => {
        if (!panEnabled || event.button !== 0) return
        panDrag.current = { start: [event.clientX, event.clientY], origin: pan ?? { x: 0, y: 0 } }
        try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
      }
      const movePan = event => {
        if (panDrag.current === null) return
        const dx = event.clientX - panDrag.current.start[0]
        const dy = event.clientY - panDrag.current.start[1]
        if (typeof props.onPan === 'function') {
          props.onPan(clampPan({ x: panDrag.current.origin.x + dx, y: panDrag.current.origin.y + dy }))
        }
      }
      const endPan = () => { panDrag.current = null }
      // In continuous mode the page column itself scrolls, so the hand drags the
      // scroller instead of the plane.
      const scrollGrab = props.scrollGrab === true
      const scrollDrag = useRef(null)
      const beginScroll = event => {
        if (!scrollGrab || event.button !== 0) return
        const node = event.currentTarget
        scrollDrag.current = { start: [event.clientX, event.clientY], left: node.scrollLeft, top: node.scrollTop }
        try { node.setPointerCapture(event.pointerId) } catch { /* capture is a nicety */ }
      }
      const moveScroll = event => {
        if (scrollDrag.current === null) return
        const node = event.currentTarget
        node.scrollLeft = scrollDrag.current.left - (event.clientX - scrollDrag.current.start[0])
        node.scrollTop = scrollDrag.current.top - (event.clientY - scrollDrag.current.start[1])
      }
      const endScroll = () => { scrollDrag.current = null }

      // Neighbouring PDF pages stay preloaded for a seamless page turn, but
      // they are not drawn: single mode must read as one page. Off-page notes
      // still paint on this page's annotation plane.
      const fittedWidth = baseWidth.current.doc === props.doc ? baseWidth.current.width : 0
      const content = props.mode === 'continuous'
        ? h(ContinuousView, {
          doc: props.doc,
          page: props.page,
          count: props.count,
          scale: props.scale === null
            ? (fittedWidth > 0 ? props.fitScale(fittedWidth) : 1)
            : props.scale,
          rootRef: props.rootRef === null || props.rootRef === undefined ? stage : props.rootRef,
          showBlocks: props.showBlocks,
          bookId: props.bookId,
          code: props.code,
          onVisible: props.onVisible,
          onFollow: props.onFollow,
          isSettling: props.isSettling,
          registerSlot: props.registerSlot,
          onError: props.onError,
          // The current page reports its box for pointer measurement.
          onPageNode: props.onPageNode,
          // The page being read gets the interactive layer; the others get a
          // read-only copy of their own marks, so a turn never blanks them.
          overlay: props.overlay,
          overlayFor: props.overlayFor,
          overlayPage: props.overlayPage === undefined ? props.page : props.overlayPage,
          margins: props.margins,
          // Blank plane at the two ends of the column, sized like a page.
          topPad: padTop,
          bottomPad: padBottom,
        })
        : h('div', {
          className: 'md-reader-single',
          // Relative offsets, not a transform: a transform creates a stacking
          // context, which would put the plane's "+" handles under the pointer
          // layer as soon as the page is panned (they must stay clickable).
          style: pan !== null ? { left: `${pan.x}px`, top: `${pan.y}px` } : undefined,
        },
          // The plane's outline: a dashed line where the hand and the pen stop,
          // so the edge is visible instead of guessed. It is the page box plus
          // the margins, in page units. Rendered with the page's own layers.
          h('div', {
            className: 'md-reader-single-page',
            ref: node => {
              pageBox.current = node
              if (typeof props.onPageNode === 'function') props.onPageNode(props.page, node)
            },
          },
            h('canvas', { className: 'md-reader-canvas', ref: canvas }),
            props.children
          ))

      if (props.variant === 'column') return content
      const stageHostRef = useRef(null)
      const planeOverlay = props.stableHost !== true || props.mode === 'continuous' || typeof props.onExpandPlane !== 'function'
        ? null
        : h(PlaneBounds, {
          fixed: true,
          anchorRef: canvas,
          hostRef: stageHostRef,
          margins: props.margins,
          onExpand: props.onExpandPlane,
          version: String(pan === null ? 0 : pan.x) + ":" + String(pan === null ? 0 : pan.y) + ":" + String(paintedScale) + ":" + String(props.page) + ":" + String(props.doc === null || props.doc === undefined ? 0 : props.doc.numPages),
        })
      const stageNode = h('div', {
        className: 'md-reader-stage',
        'data-mode': props.mode,
        'data-grab': (panEnabled || scrollGrab) && panDrag.current === null ? 'true' : undefined,
        'data-panning': panDrag.current !== null ? 'true' : undefined,
        'data-panned': pan !== null && (pan.x !== 0 || pan.y !== 0) ? 'true' : undefined,
        ref: attachStage,
        onPointerDown: panEnabled ? beginPan : scrollGrab ? beginScroll : undefined,
        onPointerMove: panEnabled ? movePan : scrollGrab ? moveScroll : undefined,
        onPointerUp: panEnabled ? endPan : scrollGrab ? endScroll : undefined,
        onPointerCancel: panEnabled ? endPan : scrollGrab ? endScroll : undefined,
        onPointerLeave: panEnabled ? endPan : scrollGrab ? endScroll : undefined,
      }, content)
      // The pointer layer must cover the *viewport*, not the scrolled content: an
      // absolutely positioned child of the scroller is laid out at the top of the
      // content, so after scrolling it no longer covers the visible page (which
      // is why continuous mode stopped accepting strokes once it was scrolled).
      // The host frame is not a scroller; the stage inside it still is.
      // Keep the same host wrapper in both modes: swapping the root between the
      // stage and a wrapper unmounts the scroller on every mode switch.
      if (props.stableHost !== true && props.captureLayer === undefined && planeOverlay === null) return stageNode
      return h('div', { className: 'md-reader-stage-host', ref: stageHostRef }, stageNode, props.captureLayer, planeOverlay)
    }

/**
 * The plane's margins, shared by every mounted pane and kept in step when
 * either pane adds a page.
 * @returns {{ left: number, right: number, top: number, bottom: number }} page units.
 */
function usePlaneMargins() {
  const [margins, setMargins] = useState(() => readPlaneMargins())
  useEffect(() => {
    planeMarginListeners.add(setMargins)
    return () => { planeMarginListeners.delete(setMargins) }
  }, [])
  return margins
}

export {
  PlaneBounds,
  expandPlaneMargin,
  usePlaneMargins,
  readPlaneMargins,
  writePlaneMargins,
  planeMarginListeners,
  createPlane,
  ContinuousView,
  PdfViewer,
  clampContinuousWheelScroll,
  captureViewportAnchor,
  restoreViewportAnchor,
  captureGhostSlots,
  scaleGhostSlots,
  restoreGhostSlots,
  applyScalePreview,
}
