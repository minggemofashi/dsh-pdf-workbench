/**
 * One page of the reader: the page canvas painter, the height cache that keeps
 * an unpainted page's box, the continuous-mode page slot and the parsed-block
 * debug overlay.
 * @module dsh-pdf-workbench/client/features/reader/page
 */

import { request } from '../../shared/api.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { createPaintQueue } from './paint-queue.js'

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
      node.width = Math.max(1, Math.floor(viewport.width * dpr))
      node.height = Math.max(1, Math.floor(viewport.height * dpr))
      node.style.width = `${Math.floor(viewport.width)}px`
      node.style.height = `${Math.floor(viewport.height)}px`
      return page.render({
        canvasContext: node.getContext('2d'),
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      })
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
  paintDensity,
  paintPageCanvas,
  pageHeightCache,
  ReaderPage,
  BlockOverlay,
}
