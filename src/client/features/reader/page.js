/**
 * One page of the reader: the page canvas painter, the height cache that keeps
 * an unpainted page's box, the continuous-mode page slot and the parsed-block
 * debug overlay.
 * @module dsh-pdf-workbench/client/features/reader/page
 */

import { request } from '../../shared/api.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { createPaintQueue } from './paint-queue.js'
import { markProgrammaticScroll } from './scroll-intent.js'

    /**
     * One painter for every mounted page: see `paint-queue.js`. Rendering nine
     * pages at once on a fast scroll made the visible page wait; the queue runs
     * one render per frame with the current page first.
     */
    const pagePaintQueue = createPaintQueue()

    /**
     * The canvas density (canvas pixels per CSS pixel) for one page paint.
     *
     * Small pages are rendered at 2× whatever the screen asks for: a split pane
     * at fit width rasterises its glyphs at a handful of pixels, which reads as
     * blurry next to DOM text on a 100%-scale display (boss 2026-12-10: the
     * split pane looked soft until zoomed). The browser downscales the denser
     * bitmap, the same way a hidpi screen gets its sharpness for free. The
     * 8000 px cap keeps a huge zoom from allocating a giant canvas.
     * @param {number} scale - the page's zoom.
     * @param {number} native - `window.devicePixelRatio`, already clamped to 1..2.
     * @param {number} width - the page's viewport width in CSS px.
     * @param {number} height - the page's viewport height in CSS px.
     * @returns {number} the density to paint at.
     */
    function paintDensity(scale, native, width, height) {
      const fallback = Math.min(2, Math.max(1, native))
      let dpr = scale < 1.25 ? 2 : fallback
      if (width * dpr > 8000 || height * dpr > 8000) dpr = fallback
      if (width * dpr > 8000 || height * dpr > 8000) dpr = 1
      return dpr
    }

    /**
     * Paint one page into a canvas; shared by single and continuous mode so the
     * DPR/canvas-size rules live in one place during the viewer rewrite.
     * @param {object} page - pdf.js page.
     * @param {HTMLCanvasElement} node - target canvas.
     * @param {number} scale - zoom.
     * @returns {object} the pdf.js render task.
     */
    function paintPageCanvas(page, node, scale) {
      const viewport = page.getViewport({ scale })
      const dpr = paintDensity(scale, window.devicePixelRatio || 1, viewport.width, viewport.height)
      const width = Math.max(1, Math.floor(viewport.width * dpr))
      const height = Math.max(1, Math.floor(viewport.height * dpr))
      const cssWidth = `${Math.floor(viewport.width)}px`
      const cssHeight = `${Math.floor(viewport.height)}px`
      // Resizing a canvas clears it immediately, while pdf.js paints the new
      // bitmap asynchronously. During a fit-width settle (and every wheel zoom)
      // that left the visible canvas blank for one or more frames and made the
      // text flash. Paint the replacement off-screen and swap it in atomically:
      // the old (already CSS-stretched) bitmap stays on screen until the new
      // raster is complete, then size and pixels change in the same task.
      const buffer = document.createElement('canvas')
      buffer.width = width
      buffer.height = height
      buffer.style.width = cssWidth
      buffer.style.height = cssHeight
      const render = page.render({
        canvasContext: buffer.getContext('2d'),
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      })
      const promise = Promise.resolve(render.promise).then(() => {
        node.width = width
        node.height = height
        node.style.width = cssWidth
        node.style.height = cssHeight
        const context = node.getContext('2d')
        if (context !== null && context !== undefined) {
          context.setTransform(1, 0, 0, 1, 0, 0)
          context.clearRect(0, 0, width, height)
          context.drawImage(buffer, 0, 0)
        }
      })
      return {
        promise,
        cancel() { if (typeof render.cancel === 'function') render.cancel() },
      }
    }

    /*
     * Zoom gestures.
     *
     * A wheel notch used to write `reader.scale` on every event. Each write
     * re-viewport'ed and re-rendered every visible page — nine canvases in
     * continuous mode, one per frame through the paint queue — so a pinch was a
     * chain of full PDF rasters. A zoom is now a gesture: while it lasts the
     * page boxes are only scaled with a compositor-friendly CSS transform, and
     * the committed scale (and with it the one real raster) is written once the
     * input has been quiet for `ZOOM_SETTLE_MS`.
     *
     * The page heights must still follow the gesture: `minHeight` is written
     * from the same frame, or the column's scrollbar and `scrollToPage`'s
     * anchors would be wrong the moment the gesture settles.
     */
    /** How long the wheel/button must be quiet before the real raster starts. */
    const ZOOM_SETTLE_MS = 180
    /** The reader's zoom limits, mirrored from the panel's own clamp. */
    const ZOOM_MIN = 0.3
    const ZOOM_MAX = 4

    /**
     * The scale a gesture has accumulated so far: the scale on screen when it
     * began times every factor since, rounded like the reader rounds and
     * clamped to the zoom limits.
     * @param {number} base - the committed scale the gesture started from.
     * @param {number} product - every factor since, multiplied together.
     * @param {number} [minScale] - the smallest allowed zoom.
     * @param {number} [maxScale] - the largest allowed zoom.
     * @returns {number} the target scale.
     */
    function zoomTargetScale(base, product, minScale = ZOOM_MIN, maxScale = ZOOM_MAX) {
      if (!Number.isFinite(base) || base <= 0) return 1
      const wanted = base * product
      if (!Number.isFinite(wanted)) return base
      const clamped = Math.max(minScale, Math.min(maxScale, wanted))
      return Math.round(clamped * 100) / 100
    }

    /**
     * Multiply one more wheel/button factor into a gesture. The product is
     * clamped (not just the scale) so a gesture that reached a limit turns
     * around immediately: one notch back leaves the limit instead of being
     * swallowed by it.
     * @param {number} product - the factor accumulated so far.
     * @param {number} factor - the new factor.
     * @param {number} base - the committed scale the gesture started from.
     * @param {number} [minScale] - the smallest allowed zoom.
     * @param {number} [maxScale] - the largest allowed zoom.
     * @returns {number} the clamped product.
     */
    function zoomFactorProduct(product, factor, base, minScale = ZOOM_MIN, maxScale = ZOOM_MAX) {
      const next = product * factor
      if (!Number.isFinite(next) || next <= 0) return product
      if (!Number.isFinite(base) || base <= 0) return product
      return Math.max(minScale / base, Math.min(maxScale / base, next))
    }

    /**
     * Schedule one callback for the next animation frame.
     * @param {Function} callback - what to run.
     * @returns {any} the frame handle.
     */
    function zoomFrame(callback) {
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        return window.requestAnimationFrame(() => { callback() })
      }
      return setTimeout(callback, 0)
    }

    /**
     * Cancel a frame scheduled by {@link zoomFrame}.
     * @param {any} handle - the handle it returned.
     * @returns {void}
     */
    function zoomCancelFrame(handle) {
      if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(handle)
      else clearTimeout(handle)
    }

    /**
     * One zoom gesture: accumulate wheel/button factors, preview them with CSS
     * for at most one frame of lag, and commit a single scale change once the
     * input goes quiet.
     *
     * The engine knows nothing about the DOM: `paint` is handed
     * `{ from, to, phase, preview }` (`gesture` per frame, `settle` once before
     * the commit, `cancel` when the gesture is abandoned) and `commit` gets the
     * multiplier the reader must apply to its scale. That keeps the ordering
     * rules testable without a browser.
     * @param {{ paint?: Function, commit?: Function, currentScale?: Function, settleMs?: number, minScale?: number, maxScale?: number, requestFrame?: Function, cancelFrame?: Function, setTimer?: Function, clearTimer?: Function }} [options] - the sink, the commit, the quiet threshold and the scheduler (all injectable for tests).
     * @returns {{ step: Function, cancel: Function, dispose: Function, active: Function, target: Function }} the gesture.
     */
    function createZoomGesture(options) {
      const settings = options === null || options === undefined ? {} : options
      const paint = typeof settings.paint === 'function' ? settings.paint : null
      const commit = typeof settings.commit === 'function' ? settings.commit : null
      const currentScale = typeof settings.currentScale === 'function' ? settings.currentScale : null
      const settleMs = Number.isFinite(Number(settings.settleMs)) ? Number(settings.settleMs) : ZOOM_SETTLE_MS
      const minScale = Number.isFinite(Number(settings.minScale)) ? Number(settings.minScale) : ZOOM_MIN
      const maxScale = Number.isFinite(Number(settings.maxScale)) ? Number(settings.maxScale) : ZOOM_MAX
      const requestFrame = typeof settings.requestFrame === 'function' ? settings.requestFrame : zoomFrame
      const cancelFrame = typeof settings.cancelFrame === 'function' ? settings.cancelFrame : zoomCancelFrame
      const setTimer = typeof settings.setTimer === 'function' ? settings.setTimer : (callback, delay) => setTimeout(callback, delay)
      const clearTimer = typeof settings.clearTimer === 'function' ? settings.clearTimer : handle => clearTimeout(handle)
      let open = false
      let base = 1
      let product = 1
      let preview = false
      let frame = null
      let timer = null

      const target = () => (open ? zoomTargetScale(base, product, minScale, maxScale) : base)

      const clearFrame = () => {
        if (frame === null || frame === undefined) return
        cancelFrame(frame)
        frame = null
      }

      const clearQuiet = () => {
        if (timer === null || timer === undefined) return
        clearTimer(timer)
        timer = null
      }

      const emit = phase => {
        if (paint !== null) paint({ from: base, to: target(), phase, preview })
      }

      const onFrame = () => {
        frame = null
        if (!open) return
        emit('gesture')
      }

      const onQuiet = () => {
        timer = null
        if (!open) return
        const shown = base
        const shownPreview = preview
        const settled = target()
        const factor = settled / shown
        const moved = currentScale === null ? NaN : Number(currentScale())
        // Someone else changed the committed scale while the gesture was open
        // (a keyboard zoom, a restore, "fit"): its own raster is on the way and
        // committing this gesture's factor on top of a different base would
        // land somewhere the reader never asked for.
        const interrupted = Number.isFinite(moved) && moved > 0 && Math.abs(moved - shown) > 0.0001
        open = false
        product = 1
        preview = false
        base = 1
        clearFrame()
        if (interrupted || settled === shown) {
          // No scale change to commit (abandoned, or zoomed back to the start):
          // just put the CSS preview back.
          if (paint !== null) paint({ from: shown, to: shown, phase: 'cancel', preview: shownPreview })
          return
        }
        if (paint !== null) paint({ from: shown, to: settled, phase: 'settle', preview: shownPreview })
        if (commit !== null) commit(factor)
      }

      /**
       * Accumulate one input step and (re)arm the quiet timer.
       * @param {number} factor - the zoom multiplier of this step.
       * @param {number} [shownScale] - the scale actually on screen.
       * @returns {void}
       */
      const step = (factor, shownScale) => {
        const value = Number(factor)
        if (!Number.isFinite(value) || value <= 0) return
        const shown = Number(shownScale)
        const known = Number.isFinite(shown) && shown > 0
        if (!open) {
          open = true
          base = known ? shown : 1
          product = 1
          preview = known
        } else if (known && Math.abs(shown - base) > 0.0001) {
          // A committed zoom landed under the gesture: restart from it.
          if (preview && paint !== null) paint({ from: base, to: base, phase: 'cancel', preview })
          base = shown
          product = 1
          preview = true
          clearFrame()
        }
        product = zoomFactorProduct(product, value, base, minScale, maxScale)
        if (frame === null || frame === undefined) frame = requestFrame(onFrame)
        clearQuiet()
        timer = setTimer(onQuiet, settleMs)
      }

      /** Abandon the gesture: drop the preview, commit nothing. */
      const cancel = () => {
        if (!open) return
        const shown = base
        const shownPreview = preview
        open = false
        product = 1
        preview = false
        base = 1
        clearFrame()
        clearQuiet()
        if (paint !== null) paint({ from: shown, to: shown, phase: 'cancel', preview: shownPreview })
      }

      return {
        step,
        cancel,
        /** The viewer is going away. */
        dispose: cancel,
        /** Whether a gesture is still collecting input. */
        active: () => open,
        /** The scale the gesture would settle on. */
        target: () => target(),
      }
    }

    /**
     * Every mounted page box a gesture can scale: `canvas` carries the bitmap,
     * `box` is the page container (canvas plus ink, the transform target) and
     * `slot` is the column slot whose height the next page follows.
     * @type {Set<{ canvas: any, box: any, slot: any, snapshot: any }>}
     */
    const zoomPages = new Set()

    /**
     * Register one mounted page for zoom previews. The registry is global and
     * gestures filter it by scroll container, so the single view, the
     * continuous column and the right column's copy never fight: a gesture only
     * touches the pages inside its own stage.
     * @param {{ canvas?: any, box?: any, slot?: any }} page - the page's nodes.
     * @returns {() => void} unregister (also clears any preview left on it).
     */
    function registerZoomPage(page) {
      const entry = {
        canvas: page === null || page === undefined ? null : page.canvas,
        box: page === null || page === undefined ? null : page.box,
        slot: page === null || page === undefined ? null : (page.slot === undefined ? null : page.slot),
        snapshot: null,
      }
      if (entry.canvas === null || entry.canvas === undefined || entry.box === null || entry.box === undefined) {
        return () => {}
      }
      zoomPages.add(entry)
      return () => {
        clearZoomTransform(entry)
        entry.snapshot = null
        zoomPages.delete(entry)
      }
    }

    /**
     * What a page looked like when the gesture started: the CSS size of its
     * bitmap, the reserved height, the slot's page-number band and where the
     * page sat in the viewport. Read once per gesture (it costs a layout)
     * instead of on every wheel tick.
     * @param {{ canvas: any, box: any, slot: any }} entry - the registered page.
     * @returns {{ width: number, height: number, minHeight: number, boxMin: string, slotMin: string, chrome: number, top: number } | null} the snapshot, or null for an unpainted page.
     */
    function zoomSnapshot(entry) {
      const width = Number.parseFloat(String(entry.canvas.style.width))
      const height = Number.parseFloat(String(entry.canvas.style.height))
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 1 || height <= 1) return null
      const minHeight = Number.parseFloat(String(entry.box.style.minHeight))
      const chrome = entry.slot === null || entry.slot === undefined
        ? 0
        : Math.max(0, Number(entry.slot.offsetHeight) - Number(entry.box.offsetHeight))
      const rect = typeof entry.box.getBoundingClientRect === 'function' ? entry.box.getBoundingClientRect() : null
      return {
        width,
        height,
        minHeight: Number.isFinite(minHeight) ? minHeight : 0,
        boxMin: String(entry.box.style.minHeight ?? ''),
        slotMin: entry.slot === null || entry.slot === undefined ? '' : String(entry.slot.style.minHeight ?? ''),
        chrome: Number.isFinite(chrome) ? chrome : 0,
        top: rect === null ? 0 : Number(rect.top),
      }
    }

    /**
     * The page at the top of each zooming stage, per gesture: its viewport
     * `top`. Pages above it are left alone — growing them would push the page
     * being read hundreds of pixels down while the reader is still pinching.
     * @type {WeakMap<any, number>}
     */
    const zoomAnchors = new WeakMap()

    /**
     * Drop the gesture's inline transform from one page. Only the styles this
     * module wrote are cleared; the page's own size stays whatever the gesture
     * left it at (the settle stretch) and React owns it again.
     * @param {{ box: any }} entry - the registered page.
     * @returns {void}
     */
    function clearZoomTransform(entry) {
      entry.box.style.transform = ''
      entry.box.style.transformOrigin = ''
    }

    /**
     * Apply one phase of a zoom gesture to a stage's pages.
     *
     * `gesture` writes only `transform` on the page box (compositor work) plus
     * the slot's reserved height (layout, but no PDF raster).
     * `settle` stretches the old bitmap to its final CSS size, keeps the new
     * reserved height, and drops the transform: the state update that follows
     * re-rasterises once, and until then the page already occupies its final
     * box instead of flashing back to the old one. `cancel` just puts the
     * inline styles back.
     * @param {any} stage - the scroll container whose pages are zooming.
     * @param {{ from: number, to: number, phase: string, preview: boolean }} event - the gesture event.
     * @returns {void}
     */
    function applyPageZoom(stage, event) {
      if (stage === null || stage === undefined || typeof stage.contains !== 'function') return
      if (event === null || event === undefined) return
      // The preview changes slot heights and the settle changes canvas sizes; any
      // scroll clamp they cause belongs to the code, never to the auto-hiding
      // chrome's user-intent window.
      markProgrammaticScroll(stage)
      const from = Number(event.from)
      const to = Number(event.to)
      const usable = event.preview === true && Number.isFinite(from) && from > 0 && Number.isFinite(to) && to > 0
      const ratio = usable ? to / from : 1
      const pages = []
      for (const entry of zoomPages) {
        if (stage.contains(entry.box)) pages.push(entry)
      }
      if (event.phase === 'gesture') {
        if (!usable) return
        let anchorTop = zoomAnchors.get(stage)
        const needAnchor = anchorTop === undefined
        const viewTop = needAnchor && typeof stage.getBoundingClientRect === 'function'
          ? Number(stage.getBoundingClientRect().top)
          : 0
        for (const entry of pages) {
          if (entry.snapshot === null) entry.snapshot = zoomSnapshot(entry)
        }
        if (needAnchor) {
          let lowest = Infinity
          for (const entry of pages) {
            const snapshot = entry.snapshot
            if (snapshot === null) continue
            if (snapshot.top < lowest) lowest = snapshot.top
            if (snapshot.top <= viewTop + 1 && snapshot.top > (anchorTop ?? -Infinity)) anchorTop = snapshot.top
          }
          if (anchorTop === undefined && Number.isFinite(lowest)) anchorTop = lowest
          // No painted page yet: try again next frame rather than pinning the
          // anchor to a made-up top.
          if (anchorTop !== undefined) zoomAnchors.set(stage, anchorTop)
        }
        for (const entry of pages) {
          const snapshot = entry.snapshot
          if (snapshot === null) continue
          // The page above the reader's viewport stays at its old bitmap: it is
          // (almost) off screen, and growing its slot would shift everything
          // below it — the page being read included — while the finger moves.
          if (event.allPages !== true && anchorTop !== undefined && snapshot.top < anchorTop - 0.5) continue
          entry.box.style.transformOrigin = '50% 0'
          entry.box.style.transform = `scale(${ratio})`
          // A page measured before its height is cached has no inline
          // `minHeight`; its canvas is the layout height then, and the slot has
          // to reserve the same zoomed box or the next page lands on top.
          const layoutHeight = snapshot.minHeight > 0 ? snapshot.minHeight : snapshot.height
          if (entry.slot !== null && layoutHeight > 0) {
            entry.slot.style.minHeight = `${Math.round(layoutHeight * ratio + snapshot.chrome)}px`
          }
        }
        return
      }
      zoomAnchors.delete(stage)
      for (const entry of pages) {
        const snapshot = entry.snapshot
        entry.snapshot = null
        if (snapshot === null) {
          clearZoomTransform(entry)
          continue
        }
        if (event.phase === 'settle' && usable) {
          entry.canvas.style.width = `${Math.max(1, Math.round(snapshot.width * ratio))}px`
          entry.canvas.style.height = `${Math.max(1, Math.round(snapshot.height * ratio))}px`
          entry.box.style.minHeight = snapshot.minHeight > 0
            ? `${Math.round(snapshot.minHeight * ratio)}px`
            : snapshot.boxMin
        } else {
          entry.box.style.minHeight = snapshot.boxMin
        }
        if (entry.slot !== null) entry.slot.style.minHeight = snapshot.slotMin
        clearZoomTransform(entry)
      }
    }

    // Page heights at scale 1, per document. Continuous mode reserves every
    // mounted page's box from this, so a page that has not painted yet already
    // holds its real height instead of the canvas' default 150px.
    const pageHeightCache = new WeakMap()

    /**
     * One page in continuous mode: renders when it comes near the viewport,
     * reports when it becomes the page a reader is looking at.
     * @param {{ doc: object, pageNumber: number, scale: number, rootRef: object, onVisible: Function, registerSlot: Function, onError: Function, onMeasured?: Function, currentPage?: number, onPageNode?: Function, overlayPage?: number, overlay?: unknown, showBlocks?: boolean, bookId?: string, code?: string }} props - the document, page, zoom and callbacks; `onMeasured` says a height was cached, `currentPage` keeps the neighbours' bitmaps warm, `onPageNode` hands the paper box to the plane, and `overlay` is painted when this page is `overlayPage`.
     * @returns {import('react').ReactElement} the page slot.
     */
    function ReaderPage(props) {
      const [visible, setVisible] = useState(false)
      const [rendered, setRendered] = useState(false)
      // Page height at scale 1: reserves the real page's space before it paints.
      // Without it every unpainted page is only `min-height: 240px`, so jumping
      // to page N in continuous mode landed N*760px too high and the column
      // seemed to jump once the pages above painted.
      const [baseHeight, setBaseHeight] = useState(0)
      const holder = useRef(null)
      const canvas = useRef(null)
      // The page container (canvas plus this page's ink): the thing a zoom
      // gesture scales with CSS. The slot is not it — it also carries the page
      // number above the paper.
      const box = useRef(null)
      const task = useRef(null)

      useEffect(() => {
        // Every mounted page reserves its real height up front, cached per
        // document. Measuring only the pages near the viewport made each page
        // grow the first time it was approached, which pushed the column's
        // content around while scrolling (a visible jump, worst when scrolling
        // back up). Only the mounted window is measured, so a 300-page chapter
        // still parses a few dozen pages, not all of them.
        if (props.doc === null || props.doc === undefined) return undefined
        let cache = pageHeightCache.get(props.doc)
        if (cache === undefined) {
          cache = new Map()
          pageHeightCache.set(props.doc, cache)
        }
        const known = cache.get(props.pageNumber)
        if (known !== undefined) {
          setBaseHeight(known)
          return undefined
        }
        let cancelled = false
        void props.doc.getPage(props.pageNumber).then(page => {
          const height = page.getViewport({ scale: 1 }).height
          cache.set(props.pageNumber, height)
          if (cancelled) return
          setBaseHeight(height)
          // The column caches this for its ghost slots; the write alone does not
          // re-render them, so say so.
          if (typeof props.onMeasured === 'function') props.onMeasured()
        }).catch(() => {})
        return () => { cancelled = true }
      }, [props.doc, props.pageNumber])

      // Render lazily: a long chapter must not paint every page up front.
      useEffect(() => {
        const node = holder.current
        if (node === null || typeof IntersectionObserver !== 'function') {
          setVisible(true)
          return undefined
        }
        const observer = new IntersectionObserver(entries => {
          for (const entry of entries) {
            if (entry.isIntersecting) setVisible(true)
            // Leaving the prefetch margin releases the canvas bitmap; scrolling
            // back repaints it. A long chapter therefore keeps only a few pages.
            else setVisible(false)
            if (typeof props.onVisible === 'function' && entry.intersectionRatio >= 0.5) props.onVisible(props.pageNumber)
          }
        }, { root: props.rootRef.current, rootMargin: '900px 0px', threshold: [0, 0.5] })
        observer.observe(node)
        return () => observer.disconnect()
      }, [props.onVisible, props.pageNumber, props.rootRef])

      // Keep the bitmaps of the pages around the one being read. Releasing a
      // page the moment it leaves the prefetch band meant scrolling back showed
      // a blank page until it repainted — the white flash. Four pages each way
      // is bounded (nine canvases) and covers a fast drag plus the bounce back.
      const current = typeof props.currentPage === 'number' ? props.currentPage : NaN
      const near = Number.isFinite(current) && Math.abs(props.pageNumber - current) <= 4
      const painted = visible || near

      useEffect(() => {
        if (painted || canvas.current === null) return
        canvas.current.width = 1
        canvas.current.height = 1
      }, [painted])

      // Let a zoom gesture scale this page with CSS while the wheel is moving:
      // the registry is filtered by scroll container, so the single view and the
      // right column's copy never scale this page by mistake.
      useEffect(() => {
        const node = canvas.current
        const wrap = box.current
        if (node === null || wrap === null) return undefined
        return registerZoomPage({ canvas: node, box: wrap, slot: holder.current })
      }, [])

      useEffect(() => {
        if (!painted) return undefined
        let cancelled = false
        const distance = Number.isFinite(current) ? Math.abs(props.pageNumber - current) : 0
        const job = pagePaintQueue.push({
          priority: distance,
          run: async () => {
            try {
              const page = await props.doc.getPage(props.pageNumber)
              if (cancelled) return
              const node = canvas.current
              if (node === null) return
              const render = paintPageCanvas(page, node, props.scale)
              task.current = render
              await render.promise
              if (!cancelled) setRendered(true)
            } catch (error) {
              if (cancelled) return
              const name = error !== null && error !== undefined ? String(error.name) : ''
              if (name === 'RenderingCancelledException' || name === 'AbortException') return
              props.onError(error)
            }
          },
        })
        return () => {
          cancelled = true
          pagePaintQueue.cancel(job)
          if (task.current !== null) {
            try { task.current.cancel() } catch { /* already finished */ }
            task.current = null
          }
        }
      }, [props.doc, props.pageNumber, props.scale, props.onError, painted])

      return h('div', {
        className: 'md-reader-slot',
        'data-rendered': rendered ? 'true' : undefined,
        ref: node => {
          holder.current = node
          props.registerSlot(props.pageNumber, node)
        },
      },
        h('span', { className: 'md-reader-page-no', 'aria-hidden': true }, String(props.pageNumber)),
        h('div', {
          className: 'md-reader-page-wrap',
          // The plane asks for "this page's box" and measures every pointer
          // against it (and the ink layer is an inset:0 child of this div). The
          // slot is not that box: it also carries the page number above the
          // paper, so a slot-based ruler put every stroke ~20px below the
          // cursor at the top of the page, tapering to zero at the bottom.
          ref: node => {
            box.current = node
            if (typeof props.onPageNode === 'function') props.onPageNode(props.pageNumber, node)
          },
          style: baseHeight > 0 ? { minHeight: `${Math.round(baseHeight * props.scale)}px` } : undefined,
        },
          h('canvas', { className: 'md-reader-canvas', ref: canvas }),
          // Pages painted from the outside (annotation and mask layers) belong to
          // one page, so continuous mode draws them on the current page only.
          props.overlayPage === props.pageNumber && props.overlay !== undefined && props.overlay !== null
            ? props.overlay
            : null,
          h(BlockOverlay, { bookId: props.bookId, code: props.code, pageNumber: props.pageNumber, show: props.showBlocks === true })
        )
      )
    }

    /**
     * Debug overlay: draw parsed blocks over one rendered page.
     * @param {{ doc: object, pageNumber: number, show: boolean, bookId?: string, code?: string }} props - document, page and visibility; `bookId`/`code` select the chapter whose blocks are drawn.
     * @returns {import('react').ReactElement | null} the overlay.
     */
    function BlockOverlay(props) {
      const [blocks, setBlocks] = useState([])
      useEffect(() => {
        if (props.show !== true) {
          setBlocks([])
          return undefined
        }
        let cancelled = false
        request('GET', `blocks?book=${encodeURIComponent(props.bookId ?? '')}&code=${encodeURIComponent(props.code ?? '')}&page=${props.pageNumber}`)
          .then(payload => {
            if (!cancelled) setBlocks(Array.isArray(payload.blocks) ? payload.blocks : [])
          })
          .catch(() => {
            if (!cancelled) setBlocks([])
          })
        return () => {
          cancelled = true
        }
      }, [props.bookId, props.code, props.pageNumber, props.show])
      if (props.show !== true || blocks.length === 0) return null
      return h('div', { className: 'md-blocklayer', 'aria-hidden': true },
        blocks.map(block => h('div', {
          key: block.id,
          className: 'md-blockbox',
          'data-kind': block.kind,
          title: block.text,
          style: {
            left: `${block.bbox[0] * 100}%`,
            top: `${block.bbox[1] * 100}%`,
            width: `${block.bbox[2] * 100}%`,
            height: `${block.bbox[3] * 100}%`,
          },
        }))
      )
    }

export {
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_SETTLE_MS,
  applyPageZoom,
  createZoomGesture,
  paintDensity,
  paintPageCanvas,
  pageHeightCache,
  registerZoomPage,
  zoomFactorProduct,
  zoomTargetScale,
  ReaderPage,
  BlockOverlay,
}
