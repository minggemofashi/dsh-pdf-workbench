/**
 * Isolated in-main-column PDF reader for one general-Session attachment.
 *
 * This deliberately does not reuse the chapter ReaderView or its workspace
 * state: an attachment is a standalone file with no book/chapter identity, so
 * it only borrows pdf.js and the canvas painter. The raw attachment URL stays
 * available as a new-tab fallback.
 *
 * @module dsh-pdf-workbench/client/features/general/pdf-viewer
 */
import { format } from '../../shared/locale.js'
import { loadPdfjs, pdfAssetUrls } from '../../shared/pdfjs.js'
import { h, useEffect, useLayoutEffect, useRef, useState } from '../../shared/react.js'
import { paintPageCanvas } from '../reader/page.js'
import { generalAttachmentUrl } from './attachments.js'

    /** Relative zoom limits on top of the automatic fit-width scale. */
    const GENERAL_PDF_MIN_ZOOM = 0.5
    const GENERAL_PDF_MAX_ZOOM = 3
    const GENERAL_PDF_ZOOM_STEP = 1.25

    /**
     * Clamp one relative zoom multiplier to the viewer's readable range.
     * @param {number} value - wanted multiplier.
     * @returns {number} bounded multiplier, rounded to two decimals.
     */
    function clampGeneralPdfZoom(value) {
      const number = Number(value)
      if (!Number.isFinite(number) || number <= 0) return 1
      return Math.round(Math.max(GENERAL_PDF_MIN_ZOOM, Math.min(GENERAL_PDF_MAX_ZOOM, number)) * 100) / 100
    }

    /**
     * Automatic scale that keeps the widest page inside the scroll viewport.
     * @param {number} viewportWidth - available CSS width.
     * @param {number} maxPageWidth - widest page at scale 1.
     * @returns {number} bounded fit scale; 1 until both values are known.
     */
    function generalPdfFitScale(viewportWidth, maxPageWidth) {
      if (!Number.isFinite(viewportWidth) || viewportWidth <= 0 || !Number.isFinite(maxPageWidth) || maxPageWidth <= 0) return 1
      return Math.round(Math.max(0.5, Math.min(2.2, (viewportWidth - 32) / maxPageWidth)) * 100) / 100
    }

    /**
     * One lazily painted page slot. The placeholder has the final rendered
     * height up front, so scrolling and current-page detection stay stable
     * while pdf.js paints only nearby pages.
     * @param {{ document: object, pageNumber: number, width: number, height: number, scale: number, total: number, onSlot?: (node: any) => void }} props - loaded document, page geometry and outer slot registrar.
     * @returns {import('react').ReactElement} one page slot.
     */
    function GeneralPdfPage(props) {
      const slotRef = useRef(null)
      const canvasRef = useRef(null)
      const [visible, setVisible] = useState(false)
      const [failed, setFailed] = useState(false)
      const pageLabel = format('generalPdfPageLabel', { page: props.pageNumber, total: props.total })

      useEffect(() => {
        if (visible) return undefined
        const node = slotRef.current
        if (node === null) return undefined
        if (typeof IntersectionObserver !== 'function') {
          setVisible(true)
          return undefined
        }
        const observer = new IntersectionObserver(entries => {
          if (entries.some(entry => entry.isIntersecting)) {
            setVisible(true)
            observer.disconnect()
          }
        }, { rootMargin: '600px 0px' })
        observer.observe(node)
        return () => observer.disconnect()
      }, [visible])

      useEffect(() => {
        if (!visible) return undefined
        const canvas = canvasRef.current
        if (canvas === null) return undefined
        let cancelled = false
        let task = null
        setFailed(false)
        void (async () => {
          try {
            const page = await props.document.getPage(props.pageNumber)
            if (cancelled) return
            task = paintPageCanvas(page, canvas, props.scale)
            await task.promise
          } catch (reason) {
            if (cancelled) return
            const name = reason !== null && typeof reason === 'object' ? reason.name : ''
            if (name === 'RenderingCancelledException') return
            setFailed(true)
          }
        })()
        return () => {
          cancelled = true
          if (task !== null) {
            try { task.cancel() } catch {
              // the render may already have settled
            }
          }
        }
      }, [visible, props.document, props.pageNumber, props.scale])

      return h('div', {
        ref: node => {
          slotRef.current = node
          if (typeof props.onSlot === 'function') props.onSlot(node)
        },
        className: 'md-gen-pdf-page',
        'data-general-pdf-page': String(props.pageNumber),
        role: 'region',
        'aria-label': pageLabel,
        style: {
          width: `${Math.floor(props.width * props.scale)}px`,
          height: `${Math.floor(props.height * props.scale)}px`,
        },
      },
        visible
          ? h('canvas', { ref: canvasRef, className: 'md-gen-pdf-canvas', role: 'img', 'aria-label': pageLabel })
          : h('span', { className: 'md-gen-pdf-page-wait' }, format('generalPdfPageLoading', { page: props.pageNumber })),
        failed ? h('div', { className: 'md-gen-pdf-page-error', role: 'alert' }, format('generalPdfPageFailed', { page: props.pageNumber })) : null)
    }

    /**
     * Full-width embedded PDF viewer for a general-chat attachment. It fetches
     * the same session-scoped raw file route the new-tab link uses; no new Host
     * route, storage shape or chapter reader state is involved.
     * @param {{ sessionId: string, name: string }} props - owning Session and safe attachment basename.
     * @returns {import('react').ReactElement} the PDF viewer.
     */
    function GeneralAttachmentPdfViewer(props) {
      const url = generalAttachmentUrl(props.sessionId, props.name)
      const scrollRef = useRef(null)
      const pageNodes = useRef([])
      const [status, setStatus] = useState('loading')
      const [error, setError] = useState('')
      const [reloadKey, setReloadKey] = useState(0)
      const [document, setDocument] = useState(null)
      const [sizes, setSizes] = useState([])
      const [fitWidth, setFitWidth] = useState(1)
      const [zoom, setZoom] = useState(1)
      const [page, setPage] = useState(1)
      const total = sizes.length
      const scale = fitWidth * zoom

      useEffect(() => {
        let alive = true
        let request = null
        setStatus('loading')
        setError('')
        setDocument(null)
        setSizes([])
        setPage(1)
        setZoom(1)
        void (async () => {
          try {
            const lib = await loadPdfjs()
            if (!alive) return
            request = lib.getDocument({ url, isEvalSupported: false, ...pdfAssetUrls() })
            const next = await request.promise
            if (!alive) return
            const geometry = []
            for (let pageNumber = 1; pageNumber <= next.numPages; pageNumber += 1) {
              const pdfPage = await next.getPage(pageNumber)
              if (!alive) return
              const viewport = pdfPage.getViewport({ scale: 1 })
              geometry.push({ width: viewport.width, height: viewport.height })
            }
            if (!alive) return
            setDocument(next)
            setSizes(geometry)
            setStatus('ready')
          } catch (reason) {
            if (!alive) return
            const name = reason !== null && typeof reason === 'object' && typeof reason.name === 'string' ? reason.name : ''
            if (name === 'AbortException' || name === 'RenderingCancelledException') return
            setStatus('error')
            setError(reason !== null && typeof reason === 'object' && typeof reason.message === 'string' ? reason.message : String(reason))
          }
        })()
        return () => {
          alive = false
          if (request !== null) {
            try {
              const pending = request.destroy()
              if (pending !== null && pending !== undefined && typeof pending.catch === 'function') pending.catch(() => {})
            } catch {
              // the loading task may already be settled
            }
          }
        }
      }, [url, reloadKey])

      useLayoutEffect(() => {
        if (status !== 'ready') return undefined
        const node = scrollRef.current
        if (node === null) return undefined
        const widest = sizes.reduce((widestWidth, size) => Math.max(widestWidth, size.width), 0)
        const measure = () => setFitWidth(generalPdfFitScale(node.clientWidth, widest))
        measure()
        let observer = null
        if (typeof ResizeObserver === 'function') {
          observer = new ResizeObserver(measure)
          observer.observe(node)
        }
        window.addEventListener('resize', measure)
        return () => {
          if (observer !== null) observer.disconnect()
          window.removeEventListener('resize', measure)
        }
      }, [status, sizes])

      const trackPage = () => {
        const root = scrollRef.current
        if (root === null) return
        const top = root.getBoundingClientRect().top + 80
        let current = 1
        for (let index = 0; index < pageNodes.current.length; index += 1) {
          const node = pageNodes.current[index]
          if (node === null || node === undefined) continue
          if (node.getBoundingClientRect().top <= top) current = index + 1
          else break
        }
        setPage(previous => previous === current ? previous : current)
      }

      const goToPage = delta => {
        const target = Math.max(1, Math.min(total, page + delta))
        const root = scrollRef.current
        const node = pageNodes.current[target - 1]
        if (root === null || node === null || node === undefined) return
        const top = node.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - 8
        root.scrollTo({ top, behavior: 'auto' })
        setPage(target)
      }

      const zoomBy = factor => {
        setZoom(previous => clampGeneralPdfZoom(previous * factor))
      }

      const toolbar = h('div', { className: 'md-gen-pdfbar', role: 'toolbar', 'aria-label': format('generalPdfToolbar') },
        h('div', { className: 'md-gen-pdfnav' },
          h('button', {
            type: 'button', className: 'md-gen-btn md-gen-pdf-prev',
            disabled: status !== 'ready' || page <= 1,
            title: format('generalPdfPrev'), 'aria-label': format('generalPdfPrev'),
            onClick: () => goToPage(-1),
          }, '‹'),
          h('span', { className: 'md-gen-pdf-status', role: 'status' },
            status === 'ready'
              ? format('generalPdfPageStatus', { page, total })
              : status === 'error' ? format('generalPdfFailedShort') : format('generalPdfLoading')),
          h('button', {
            type: 'button', className: 'md-gen-btn md-gen-pdf-next',
            disabled: status !== 'ready' || page >= total,
            title: format('generalPdfNext'), 'aria-label': format('generalPdfNext'),
            onClick: () => goToPage(1),
          }, '›')),
        status === 'ready'
          ? h('div', { className: 'md-gen-pdfzoom' },
            h('button', {
              type: 'button', className: 'md-gen-btn md-gen-pdf-zoom-out',
              disabled: zoom <= GENERAL_PDF_MIN_ZOOM,
              title: format('generalPdfZoomOut'), 'aria-label': format('generalPdfZoomOut'),
              onClick: () => zoomBy(1 / GENERAL_PDF_ZOOM_STEP),
            }, '−'),
            h('span', { className: 'md-gen-pdf-zoom-value', 'aria-live': 'off' }, `${Math.round(scale * 100)}%`),
            h('button', {
              type: 'button', className: 'md-gen-btn md-gen-pdf-zoom-in',
              disabled: zoom >= GENERAL_PDF_MAX_ZOOM,
              title: format('generalPdfZoomIn'), 'aria-label': format('generalPdfZoomIn'),
              onClick: () => zoomBy(GENERAL_PDF_ZOOM_STEP),
            }, '＋'))
          : null,
        h('a', {
          className: 'md-gen-btn md-gen-pdf-external',
          href: url, target: '_blank', rel: 'noopener noreferrer',
        }, format('generalPdfOpenTab')))

      return h('section', {
        className: 'md-gen-pdfview',
        'aria-label': format('generalPdfViewerLabel', { name: props.name }),
        'data-general-pdf-viewer': props.name,
      },
        h('div', { className: 'md-gen-pdfhead' },
          h('strong', { className: 'md-gen-pdfname', title: props.name }, props.name)),
        toolbar,
        status === 'loading'
          ? h('div', { className: 'md-gen-pdfstate', role: 'status' }, format('generalPdfLoading'))
          : status === 'error'
            ? h('div', { className: 'md-gen-pdfstate is-error', role: 'alert' },
              h('p', { className: 'md-gen-pdf-error-text' }, format('generalPdfLoadFailed', { message: error })),
              h('div', { className: 'md-gen-pdf-error-actions' },
                h('button', {
                  type: 'button', className: 'md-gen-btn md-gen-btn-primary md-gen-pdf-retry',
                  onClick: () => setReloadKey(value => value + 1),
                }, format('generalRetry')),
                h('a', {
                  className: 'md-gen-btn md-gen-pdf-external',
                  href: url, target: '_blank', rel: 'noopener noreferrer',
                }, format('generalPdfOpenTab'))))
            : h('div', {
              ref: scrollRef, className: 'md-gen-pdfscroll', tabIndex: 0,
              onScroll: trackPage,
            }, h('div', { className: 'md-gen-pdfpages' },
              sizes.map((size, index) => h(GeneralPdfPage, {
                key: `${props.name}:${index + 1}:${reloadKey}`,
                document, pageNumber: index + 1, total, width: size.width, height: size.height, scale,
                onSlot: node => { pageNodes.current[index] = node },
              })))))
    }

export {
  GENERAL_PDF_MAX_ZOOM,
  GENERAL_PDF_MIN_ZOOM,
  GENERAL_PDF_ZOOM_STEP,
  GeneralAttachmentPdfViewer,
  clampGeneralPdfZoom,
  generalPdfFitScale,
}
