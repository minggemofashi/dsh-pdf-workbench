/**
 * The split flow's dialogs: the page grid that picks the cut points, the
 * single-page preview a double-click opens, and the result dialog that decides
 * what happens to the source file and where the cut books land.
 * @module dsh-pdf-workbench/client/features/split/dialog
 */

import React from 'react'
import { chapterPdfUrl } from '../../shared/chapter.js'
import { request, errorText } from '../../shared/api.js'
import { KitButton, KitInput, KitModal } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { loadPdfjs, pdfAssetUrls } from '../../shared/pdfjs.js'
import { h, useCallback, useEffect, useRef, useState } from '../../shared/react.js'
import { SPLIT_RESULT_KEY } from '../../shared/storage-keys.js'
import { parseRangeText, rangesByStep, rangesFromCuts, rangesToSpec } from './ranges.js'
import { SPLIT_PREVIEW_WIDTH, SPLIT_THUMB_WIDTH, paintSplitThumb, splitThumbUrl } from './thumbs.js'

    /** Jobs this session already turned into a result dialog (the Host keeps finished jobs for a while). */
    const HANDLED_SPLIT_JOBS = new Set()

    /** How often the panel asks the Host for job progress, in milliseconds. */
    const SPLIT_POLL_MS = 800

    /**
     * One split page at reading size. A chunk of scanned books renders its
     * chapter number below the thumbnail's resolution, so the panel offers the
     * same page large: the Host renders the single page once and caches it like
     * any other thumbnail, while the pdf.js fallback draws its own canvas.
     * @param {{ bookId: string, chapterCode: string, page: number,
     *   mode: string, doc: object | null, onClose: Function }} props - which page and how to render it.
     * @returns {import('react').ReactElement} the overlay.
     */
    function SplitPagePreview(props) {
      const page = props.page
      const [url, setUrl] = useState('')
      const [error, setError] = useState('')
      const canvasRef = useRef(null)
      const host = props.mode === 'host' && typeof props.chapterCode === 'string' && props.chapterCode !== ''
      useEffect(() => {
        if (!host || page < 1) return undefined
        let alive = true
        setUrl('')
        setError('')
        void (async () => {
          try {
            const payload = await request('POST', 'pdf-layout', {
              book: props.bookId,
              code: props.chapterCode,
              from: page,
              to: page,
              w: SPLIT_PREVIEW_WIDTH,
            }, 120000)
            if (!alive) return
            if (payload === null || typeof payload !== 'object' || payload.ok !== true
              || !(Number(payload.pages) > 0)) {
              setError(format('splitPreviewFailed'))
              return
            }
            const version = typeof payload.v === 'string' ? payload.v : ''
            // A Host that still caps the width answers with the width it used;
            // asking for the file it actually wrote keeps the image reachable.
            const width = Number(payload.width)
            setUrl(splitThumbUrl(props.bookId, props.chapterCode, page,
              Number.isFinite(width) && width > 0 ? width : SPLIT_PREVIEW_WIDTH, version))
          } catch (reason) {
            if (alive) {
              setError(`${format('splitPreviewFailed')}：${String(reason && reason.message ? reason.message : reason)}`)
            }
          }
        })()
        return () => { alive = false }
      }, [host, page, props.bookId, props.chapterCode])
      useEffect(() => {
        if (host || props.doc === null || props.doc === undefined || page < 1) return undefined
        let alive = true
        setError('')
        void (async () => {
          try {
            const pdfPage = await props.doc.getPage(page)
            if (!alive) return
            const canvas = canvasRef.current
            if (canvas === null) return
            const base = pdfPage.getViewport({ scale: 1 })
            const ratio = Math.min(2, Math.max(1, Number(window.devicePixelRatio) || 1))
            const target = Math.min(1500, Math.max(720, Math.round((window.innerWidth || 1280) * 0.7)))
            const viewport = pdfPage.getViewport({ scale: (target * ratio) / base.width })
            canvas.width = Math.round(viewport.width)
            canvas.height = Math.round(viewport.height)
            await pdfPage.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
          } catch (reason) {
            if (alive) {
              setError(`${format('splitPreviewFailed')}：${String(reason && reason.message ? reason.message : reason)}`)
            }
          }
        })()
        return () => { alive = false }
      }, [host, page, props.doc])
      return h('div', {
        className: 'md-split-backdrop md-split-lightbox',
        role: 'presentation',
        onMouseDown: event => {
          if (event.target === event.currentTarget) props.onClose()
        },
      },
        h('div', {
          className: 'md-split-lightbox-panel',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': format('splitPreviewTitle', { n: page }),
        },
          h('div', { className: 'md-split-lightbox-head' },
            h('h3', { className: 'md-env-title' }, format('splitPreviewTitle', { n: page })),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
              'aria-label': format('modalClose'), title: format('modalClose'),
              onClick: props.onClose,
            }, '×')),
          h('div', { className: 'md-split-lightbox-body' },
            error !== ''
              ? h('p', { className: 'md-settings-note' }, error)
              : host
                ? (url === ''
                  ? h('p', { className: 'md-shelf-sub' }, format('splitLoading'))
                  : h('img', {
                    className: 'md-split-lightbox-image',
                    src: url,
                    alt: '',
                    draggable: false,
                    decoding: 'async',
                    onError: () => setError(format('splitPreviewFailed')),
                  }))
                : h('canvas', { className: 'md-split-lightbox-canvas', ref: canvasRef })))
      )
    }

    /**
     * 拆分面板（类 WPS）：整本 PDF 的缩略图网格，点页与页之间的剪刀加拆点，
     * 右侧实时给出版本范围与输出预览，一次性拆成多份并写进 `分片/<书id>/`。
     * @param {{ book: object, onClose: Function, onDone?: Function, libraryId?: string,
     *   onOpenEnvSettings?: Function }} props - the whole book to split, the library it
     *   was opened from, and the parent's finish / environment verbs.
     * @returns {import('react').ReactElement} the dialog.
     */
    function SplitDialog(props) {
      const book = props.book
      const chapters = Array.isArray(book.chapters) ? book.chapters : []
      const chapter = chapters.find(item => item.whole === true) ?? chapters[0]
      const bookId = typeof book.id === 'string' ? book.id : ''
      const chapterCode = chapter === undefined || typeof chapter.code !== 'string' ? '' : chapter.code
      const [doc, setDoc] = useState(null)
      const [count, setCount] = useState(0)
      // The Host renders thumbnails with PyMuPDF in milliseconds and caches
      // them, so the panel never has to parse a 90 MB PDF in the browser.
      // `pdfjs` stays as the fallback when Python/PyMuPDF is unavailable.
      const [thumbMode, setThumbMode] = useState('pending')
      const [layout, setLayout] = useState(null)
      const [thumbUrls, setThumbUrls] = useState({})
      const thumbUrlsRef = useRef({})
      thumbUrlsRef.current = thumbUrls
      const [cuts, setCuts] = useState(() => new Set())
      const [busy, setBusy] = useState(false)
      const [note, setNote] = useState('')
      // How the panels cuts: by cut points, or every N pages in one file. The
      // second mode ignores the scissors entirely, so a 500-page book needs no
      // clicks; N defaults to ten (the user asked for ten-page chapters).
      const [mode, setMode] = useState('cuts')
      const [pageStep, setPageStep] = useState(10)
      // The typed range box. Valid text rewrites the cut points; invalid text
      // stays in the box with an inline error and blocks starting.
      const [rangeText, setRangeText] = useState('')
      const [rangeError, setRangeError] = useState('')
      // The Host job, its fixed details, and a conflict answer it asked for.
      const [job, setJob] = useState(null)
      const [jobMeta, setJobMeta] = useState(null)
      const [conflict, setConflict] = useState(null)
      const [elapsed, setElapsed] = useState(0)
      const panelRef = useRef(null)
      // The Esc handler is mounted once, so "is a job running" is read through a
      // ref instead of a stale closure.
      const runningRef = useRef(false)
      runningRef.current = job !== null && job.state === 'running'
      // The page opened by a double-click. The thumbnails are too small to read
      // a scanned chapter number, so this is the "look closer" window.
      const [previewPage, setPreviewPage] = useState(0)
      const previewPageRef = useRef(0)
      previewPageRef.current = previewPage
      // The cut plan is remembered per book: closing the panel by accident (or a
      // crash) must not throw away a plan the user built up page by page.
      const [restored, setRestored] = useState(0)
      const restoredOnce = useRef(false)
      const splitPlanKey = `pdfdesk:split-cuts:${book.id}`
      const readSplitPlan = () => {
        try {
          const parsed = JSON.parse(window.localStorage.getItem(splitPlanKey) ?? '[]')
          return Array.isArray(parsed)
            ? parsed.map(value => Math.round(Number(value))).filter(value => Number.isFinite(value) && value > 0)
            : []
        } catch {
          return []
        }
      }
      const saveSplitCuts = next => {
        try {
          window.localStorage.setItem(splitPlanKey, JSON.stringify([...next].sort((left, right) => left - right)))
        } catch {
          // storage unavailable: the plan just is not remembered
        }
      }
      const restoreSplitCuts = total => {
        const stored = readSplitPlan().filter(number => number < total)
        if (stored.length === 0) return
        setCuts(new Set(stored))
        setRestored(stored.length)
      }
      const forgetSplitPlan = () => {
        try {
          window.localStorage.removeItem(splitPlanKey)
        } catch {
          // storage unavailable
        }
        setCuts(new Set())
        setRestored(0)
      }
      const scroller = useRef(null)
      const attach = useRef(new Map())
      // Host-thumbnail bookkeeping: pages waiting for their first image, and one
      // debounced batch request at a time so scrolling cannot spawn a render
      // per page.
      const hostPending = useRef(new Set())
      const hostTimer = useRef(null)
      const hostBusy = useRef(false)
      const [flashPage, setFlashPage] = useState(0)
      const flashTimer = useRef(null)
      useEffect(() => () => {
        if (flashTimer.current !== null) clearTimeout(flashTimer.current)
        if (hostTimer.current !== null) clearTimeout(hostTimer.current)
      }, [])

      /**
       * Ask the Host for the page geometry and one thumbnail range. The first
       * call also creates the cache; later calls for the same pages return
       * immediately from disk.
       * @param {number} from - first page.
       * @param {number} to - last page.
       * @returns {Promise<number | null>} page count, or null when the Host path is unavailable.
       */
      const prepareHostThumbs = useCallback(async (from, to) => {
        if (bookId === '' || chapterCode === '') return null
        try {
          const payload = await request('POST', 'pdf-layout', {
            book: bookId,
            code: chapterCode,
            from,
            to,
            w: SPLIT_THUMB_WIDTH,
          }, 30000)
          if (payload === null || typeof payload !== 'object' || payload.ok !== true) return null
          const pages = Number(payload.pages)
          if (!Number.isFinite(pages) || pages <= 0) return null
          const version = typeof payload.v === 'string' ? payload.v : ''
          const pageWidth = Number(payload.pageWidth)
          const pageHeight = Number(payload.pageHeight)
          setLayout(current => {
            if (current !== null && current.v === version && current.pages === pages) return current
            return {
              pages,
              v: version,
              pageWidth: Number.isFinite(pageWidth) && pageWidth > 0 ? pageWidth : 0,
              pageHeight: Number.isFinite(pageHeight) && pageHeight > 0 ? pageHeight : 0,
            }
          })
          setCount(pages)
          const rendered = Array.isArray(payload.rendered) ? payload.rendered : []
          if (rendered.length > 0) {
            setThumbUrls(current => {
              let changed = false
              const next = { ...current }
              for (const page of rendered) {
                if (!Number.isInteger(page) || page < 1) continue
                const url = splitThumbUrl(bookId, chapterCode, page, SPLIT_THUMB_WIDTH, version)
                if (next[page] !== url) {
                  next[page] = url
                  changed = true
                }
              }
              return changed ? next : current
            })
          }
          return pages
        } catch {
          return null
        }
      }, [bookId, chapterCode])

      /** Debounce one batch for the pages that just scrolled into range. */
      const scheduleHostThumbs = () => {
        if (hostTimer.current !== null) clearTimeout(hostTimer.current)
        hostTimer.current = window.setTimeout(() => {
          hostTimer.current = null
          void flushHostThumbs()
        }, 120)
      }

      /** Render the pending page window (at most one batch in flight). */
      const flushHostThumbs = async () => {
        if (hostBusy.current) return
        const pages = [...hostPending.current].sort((left, right) => left - right)
        if (pages.length === 0) return
        const from = pages[0]
        const to = Math.min(from + 59, pages[pages.length - 1])
        for (const page of pages) if (page <= to) hostPending.current.delete(page)
        hostBusy.current = true
        try {
          await prepareHostThumbs(from, to)
        } finally {
          hostBusy.current = false
        }
        if (hostPending.current.size > 0) scheduleHostThumbs()
      }

      useEffect(() => {
        if (typeof window === 'undefined') return undefined
        const onKey = event => {
          if (event.key !== 'Escape') return
          // Escape closes one level at a time: the page preview first, so
          // looking closer never throws the cut plan away.
          if (previewPageRef.current > 0) {
            setPreviewPage(0)
            event.stopPropagation()
            return
          }
          requestClose()
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [])

      // Try the Host thumbnails first: page geometry arrives with the first
      // visible images, no PDF parsing in the browser. When Python/PyMuPDF is
      // missing the old in-browser pdf.js path takes over unchanged.
      useEffect(() => {
        if (chapterCode === '') {
          setThumbMode('pdfjs')
          return undefined
        }
        let alive = true
        void (async () => {
          const pages = await prepareHostThumbs(1, 12)
          if (!alive) return
          setThumbMode(pages === null ? 'pdfjs' : 'host')
        })()
        return () => { alive = false }
      }, [chapterCode, prepareHostThumbs])

      useEffect(() => {
        if (thumbMode !== 'pdfjs') return undefined
        let alive = true
        void (async () => {
          try {
            if (chapter === undefined) throw new Error(format('splitNoPdf'))
            const lib = await loadPdfjs()
            const url = chapterPdfUrl(book.id, chapter.code, {})
            const loaded = await lib.getDocument({ url, isEvalSupported: false, ...pdfAssetUrls() }).promise
            if (!alive) return
            setDoc(loaded)
            setCount(loaded.numPages)
          } catch (error) {
            if (alive) setNote(String(error && error.message ? error.message : error))
          }
        })()
        return () => { alive = false }
      }, [thumbMode])

      // One page frame per page. In Host mode the frame is observed so its
      // thumbnail can be requested; in the pdf.js fallback the canvas inside it
      // is painted once when the frame comes near the viewport.
      const refCache = useRef(new Map())
      const observerRef = useRef(null)
      const thumbRef = number => {
        let callback = refCache.current.get(number)
        if (callback === undefined) {
          callback = node => {
            if (node === null) {
              attach.current.delete(number)
              return
            }
            attach.current.set(number, node)
            node.dataset.page = String(number)
            if (observerRef.current !== null) observerRef.current.observe(node)
          }
          refCache.current.set(number, callback)
        }
        return callback
      }
      useEffect(() => {
        if (typeof IntersectionObserver !== 'function') return undefined
        if (thumbMode === 'pending') return undefined
        if (thumbMode === 'pdfjs' && doc === null) return undefined
        const observer = new IntersectionObserver(entries => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue
            const node = /** @type {HTMLElement} */ (entry.target)
            if (thumbMode === 'host') {
              const page = Number(node.dataset.page)
              if (!Number.isInteger(page) || page < 1) continue
              if (thumbUrlsRef.current[page] !== undefined) continue
              hostPending.current.add(page)
              scheduleHostThumbs()
              continue
            }
            if (node.dataset.painted === '1') continue
            const canvas = node.querySelector('canvas')
            if (canvas === null) continue
            node.dataset.painted = '1'
            observer.unobserve(node)
            void doc.getPage(Number(node.dataset.page))
              .then(page => paintSplitThumb(page, canvas))
              .catch(() => { node.dataset.painted = '0' })
          }
        }, { root: scroller.current, rootMargin: '600px' })
        observerRef.current = observer
        for (const node of attach.current.values()) observer.observe(node)
        return () => {
          observer.disconnect()
          observerRef.current = null
        }
      }, [doc, thumbMode])

      // The plan the panel will send. "Every N pages" ignores the cut points:
      // the book is chunked into N-page files (the last one may be shorter).
      const ranges = mode === 'pages'
        ? rangesByStep(count, pageStep)
        : rangesFromCuts(count, cuts)
      const spec = rangesToSpec(ranges)
      const everyPage = mode === 'pages'
      // The file-name prefix the split tool will really write: the whole PDF's
      // file stem, not `book.id` (a catalog id may already carry an `@hash`).
      const stem = typeof chapter === 'undefined' || chapter === null || typeof chapter.file !== 'string' || chapter.file === ''
        ? bookId
        : chapter.file
      const preview = ranges.slice(0, 6).map(([from, to], index) => `${stem}_c${String(index).padStart(2, '0')}_${format('splitUntitled')}_p${String(from).padStart(3, '0')}-${String(to).padStart(3, '0')}.pdf`)
      const previewMore = Math.max(0, ranges.length - preview.length)
      const canStart = !busy && count > 0 && rangeError === ''
        && (everyPage || cuts.size > 0)
        && !(job !== null && job.state === 'running')
      // Reserve each cell's height before its image arrives: a grid that grows
      // as thumbnails load re-lays out the whole book and is the main source of
      // scroll jank on large files.
      const pageAspect = layout !== null && layout.pageWidth > 0 && layout.pageHeight > 0
        ? `${layout.pageWidth} / ${layout.pageHeight}`
        : undefined
      const toggleCut = index => {
        if (everyPage) return
        const next = new Set(cuts)
        if (next.has(index)) next.delete(index)
        else next.add(index)
        saveSplitCuts(next)
        setCuts(next)
        setRestored(0)
      }

      // Keep the typed box in step with the scissors: a programmatic change
      // (a cut, "forget", a restored plan, a mode switch) rewrites the text;
      // typing only changes the cuts once the text is valid and contiguous.
      useEffect(() => {
        setRangeText(spec)
        setRangeError('')
      }, [spec, mode])

      const typeRanges = text => {
        setRangeText(text)
        if (count === 0) return
        const parsed = parseRangeText(text, count)
        if (parsed.ok !== true) {
          setRangeError(format('splitRangeInvalid'))
          return
        }
        setRangeError('')
        const next = new Set(parsed.cuts)
        saveSplitCuts(next)
        setCuts(next)
        setRestored(0)
      }

      /**
       * Scroll the thumbnail grid to one page and outline it for a moment. The
       * range line above the plans is the only place a long book's pages are
       * named, so its numbers are the jump entry. Never touches the cut plan.
       * @param {number} number - 1-based page to land on.
       * @returns {void}
       */
      const jumpToPage = number => {
        const target = Math.max(1, Math.min(count > 0 ? count : 1, Math.round(Number(number) || 1)))
        const panel = scroller.current
        const node = attach.current.get(target)
        if (panel === null || node === undefined) return
        const rect = node.getBoundingClientRect()
        const top = rect.top - panel.getBoundingClientRect().top + panel.scrollTop - 8
        panel.scrollTo({ top: Math.max(0, Math.round(top)), behavior: 'smooth' })
        setFlashPage(target)
        if (flashTimer.current !== null) clearTimeout(flashTimer.current)
        flashTimer.current = window.setTimeout(() => {
          flashTimer.current = null
          setFlashPage(0)
        }, 1200)
      }

      useEffect(() => {
        if (count === 0 || restoredOnce.current) return
        restoredOnce.current = true
        restoreSplitCuts(count)
      }, [count])

      const jobMetaRef = useRef(null)
      jobMetaRef.current = jobMeta

      /** Turn one finished job into the result dialog exactly once per session. */
      const finishJob = useCallback(view => {
        if (view === null || HANDLED_SPLIT_JOBS.has(view.id)) return
        HANDLED_SPLIT_JOBS.add(view.id)
        const meta = jobMetaRef.current ?? {}
        const files = Number(view.total) || Number(view.done) || 0
        setNote(format('splitDoneFiles', { n: files }))
        if (typeof props.onDone === 'function') {
          props.onDone({
            ...view,
            files,
            outDir: typeof meta.outDir === 'string' ? meta.outDir : view.outDir,
            indexed: meta.indexed === true,
            libraryId: typeof meta.libraryId === 'string' ? meta.libraryId : view.libraryId,
          })
        }
      }, [])

      /** Ask the Host for one job's state and react to a finished one. */
      const trackJob = useCallback(async id => {
        try {
          const payload = await request('GET', `split/status?id=${encodeURIComponent(id)}`)
          const view = payload.job ?? null
          setJob(view)
          if (view === null) return
          if (view.state === 'done') finishJob(view)
          else if (view.state === 'cancelled') setNote(format('splitCancelDone'))
        } catch (error) {
          setNote(`${format('splitFailed')}：${errorText(error)}`)
        }
      }, [finishJob])

      // Reopening the panel attaches to a job still running (or finished while
      // the panel was closed), so closing the dialog never loses the task.
      useEffect(() => {
        let alive = true
        const libraryId = typeof props.libraryId === 'string' ? props.libraryId : ''
        void (async () => {
          try {
            const payload = await request('GET', `split/status?book=${encodeURIComponent(bookId)}&libraryId=${encodeURIComponent(libraryId)}`)
            const found = payload.job ?? null
            if (!alive || found === null) return
            setJob(found)
            if (found.state === 'running') setNote(format('splitAttached'))
            else if (found.state === 'done') finishJob(found)
          } catch {
            // a status probe that fails changes nothing the user sees
          }
        })()
        return () => { alive = false }
      }, [bookId, props.libraryId, finishJob])

      // Poll while the job runs; the interval stops as soon as it settles.
      useEffect(() => {
        if (job === null || job.state !== 'running') return undefined
        const id = job.id
        const timer = window.setInterval(() => { void trackJob(id) }, SPLIT_POLL_MS)
        return () => window.clearInterval(timer)
      }, [job === null ? '' : job.id, job === null ? '' : job.state, trackJob])

      // Elapsed seconds for the progress line, from the Host's start timestamp
      // so a reopened panel shows the real duration, not this mount's.
      useEffect(() => {
        if (job === null || job.state !== 'running') return undefined
        const started = Number(job.startedAt) || Date.now()
        const tick = () => setElapsed(Math.max(0, Math.round((Date.now() - started) / 1000)))
        tick()
        const timer = window.setInterval(tick, 1000)
        return () => window.clearInterval(timer)
      }, [job === null ? '' : job.id, job === null ? '' : job.state])

      const startSplit = async conflictChoice => {
        if (busy || !canStart) return
        setBusy(true)
        setNote('')
        setConflict(null)
        try {
          const body = { book: book.id, mode, conflict: typeof conflictChoice === 'string' ? conflictChoice : '' }
          if (everyPage) {
            body.pages = count
            body.step = pageStep
          } else {
            body.ranges = spec
          }
          const payload = await request('POST', 'split', body, 60000)
          if (payload.conflict === true) {
            setConflict({
              outDir: typeof payload.outDir === 'string' ? payload.outDir : '',
              conflicts: Array.isArray(payload.conflicts) ? payload.conflicts : [],
            })
            setJobMeta({
              outDir: payload.outDir,
              libraryId: payload.libraryId,
              indexed: payload.indexed === true,
            })
            return
          }
          setJobMeta({ outDir: payload.outDir, libraryId: payload.libraryId, indexed: payload.indexed === true })
          setJob(payload.job ?? null)
          if (payload.running === true) {
            setNote(format('splitAttached'))
            return
          }
          if (payload.job !== null && payload.job !== undefined && payload.job.state === 'done') finishJob(payload.job)
        } catch (error) {
          setNote(`${format('splitFailed')}：${errorText(error)}`)
        } finally {
          setBusy(false)
        }
      }

      const cancelJob = async () => {
        const id = job === null || typeof job.id !== 'string' ? '' : job.id
        if (id === '') return
        try {
          const payload = await request('POST', 'split/cancel', { id })
          setJob(payload.job ?? null)
          setNote(format('splitCancelDone'))
        } catch (error) {
          setNote(`${format('splitFailed')}：${errorText(error)}`)
        }
      }

      /** Closing mid-split asks first: the job keeps running in the background. */
      const requestClose = () => {
        if (runningRef.current
          && typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(format('splitCloseRunning'))) return
        props.onClose()
      }

      // Modal behaviour: focus starts inside, Tab cannot leave the panel, the
      // page behind is inert, and focus returns where it came from on close.
      useEffect(() => {
        const panel = panelRef.current
        if (panel === null || typeof document === 'undefined') return undefined
        const previous = /** @type {HTMLElement | null} */ (document.activeElement)
        try {
          panel.focus()
        } catch {
          // a non-focusable panel still traps Tab below
        }
        const selector = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
        const onKey = event => {
          if (event.key !== 'Tab') return
          const items = [...panel.querySelectorAll(selector)]
          if (items.length === 0) return
          const first = items[0]
          const last = items[items.length - 1]
          if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
            last.focus()
            event.preventDefault()
          } else if (!event.shiftKey && document.activeElement === last) {
            first.focus()
            event.preventDefault()
          }
        }
        panel.addEventListener('keydown', onKey)
        const inerted = []
        const root = typeof panel.closest === 'function' ? panel.closest('.md-root') : null
        if (root !== null) {
          for (const child of [...root.children]) {
            if (child.contains(panel)) continue
            if (child.tagName === 'STYLE') continue
            if (child.inert !== true) {
              child.inert = true
              inerted.push(child)
            }
          }
        }
        return () => {
          panel.removeEventListener('keydown', onKey)
          for (const node of inerted) node.inert = false
          if (previous !== null && previous !== undefined && typeof previous.focus === 'function') {
            try {
              previous.focus()
            } catch {
              // the element is gone; nothing to restore
            }
          }
        }
      }, [])

      // A dedicated overlay instead of KitModal: the split panel needs the whole
      // window (thumbnail grid + range column), and the host modal's default
      // width left it too small to aim the scissors at.
      return h('div', {
        className: 'md-split-backdrop',
        role: 'presentation',
        onMouseDown: event => {
          if (event.target === event.currentTarget) requestClose()
        },
      },
        h('div', {
          className: 'md-split-panel',
          ref: panelRef,
          tabIndex: -1,
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': `${format('splitTitle')}：${book.title ?? book.id}`,
        },
          h('div', { className: 'md-split-head' },
            h('h3', { className: 'md-env-title' }, `${format('splitTitle')}：${book.title ?? book.id}`),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
              'aria-label': format('modalClose'), title: format('modalClose'),
              onClick: requestClose,
            }, '×')),
          h('div', { className: 'md-split-body' },
            h('div', { className: 'md-split' },
              h('div', { className: 'md-split-pages', ref: scroller },
                count === 0
                  ? h('p', { className: 'md-shelf-sub' }, format('splitLoading'))
                  : Array.from({ length: count }, (_, index) => {
                    const number = index + 1
                    const cut = cuts.has(number)
                    const hostGrid = thumbMode !== 'pdfjs'
                    const thumbUrl = hostGrid ? thumbUrls[number] : undefined
                    const frameClass = hostGrid ? 'md-split-page md-split-page-host' : 'md-split-page'
                    return h('div', { key: number, className: number === flashPage ? 'md-split-item md-split-flash' : 'md-split-item' },
                      h('div', {
                        className: frameClass,
                        ref: thumbRef(number),
                        style: hostGrid && pageAspect !== undefined ? { aspectRatio: pageAspect } : undefined,
                        title: format('splitPreviewHint'),
                        onDoubleClick: () => setPreviewPage(number),
                      },
                        hostGrid
                          ? (thumbUrl === undefined
                            ? h('span', { className: 'md-split-thumb-wait', 'aria-hidden': true })
                            : h('img', {
                              className: 'md-split-thumb',
                              src: thumbUrl,
                              alt: '',
                              loading: 'lazy',
                              decoding: 'async',
                              onError: () => {
                                setThumbUrls(current => {
                                  if (current[number] === undefined) return current
                                  const next = { ...current }
                                  delete next[number]
                                  return next
                                })
                                hostPending.current.add(number)
                                scheduleHostThumbs()
                              },
                            }))
                          : h('canvas', null),
                        h('span', { className: cut ? 'md-split-num md-split-num-on' : 'md-split-num' }, number)),
                      number < count
                        ? h('button', {
                          type: 'button',
                          className: cut ? 'md-split-cut md-split-cut-on' : 'md-split-cut',
                          title: everyPage ? format('splitModePagesHint') : cut ? format('splitUncutHint') : format('splitCutHint'),
                          'aria-pressed': cut ? 'true' : 'false',
                          'aria-label': `${format('splitCutHint')}（${number}）`,
                          disabled: everyPage,
                          onClick: () => toggleCut(number),
                        },
                        h('span', { className: 'md-split-cut-line' }),
                        h('span', { className: 'md-split-cut-btn' }, '✂'))
                        : null)
                  })),
              h('div', { className: 'md-split-side' },
            // Two ways to cut: the scissors, or one file per page. The second
            // mode ignores the cut plan, so a long book needs no clicks.
            h('div', { className: 'md-settings-row md-split-modes', role: 'group', 'aria-label': format('splitMode') },
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small',
                'aria-pressed': everyPage ? 'false' : 'true',
                onClick: () => setMode('cuts'),
              }, format('splitModeCuts')),
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small',
                'aria-pressed': everyPage ? 'true' : 'false',
                onClick: () => setMode('pages'),
              }, format('splitModePages'))),
            h('h4', { className: 'md-settings-heading' }, format('splitRanges')),
            // The typed box is the keyboard path: it accepts `1-10,11-20` and
            // rewrites the scissors when the text is valid and contiguous.
            everyPage
              ? h('div', { className: 'md-split-step' },
                h('span', { className: 'md-shelf-sub' }, format('splitPageStepLabel')),
                h(KitInput, {
                  className: 'md-settings-input md-split-step-input',
                  type: 'number',
                  min: 1,
                  max: 5000,
                  value: String(pageStep),
                  'aria-label': format('splitPageStepLabel'),
                  disabled: busy || (job !== null && job.state === 'running'),
                  onChange: value => {
                    const next = Math.round(Number(value))
                    if (Number.isFinite(next) && next >= 1) setPageStep(Math.min(5000, next))
                  },
                }),
                h('span', { className: 'md-shelf-sub' }, format('splitEveryNPages', { n: ranges.length })))
              : h('div', { className: 'md-split-range-input' },
                h(KitInput, {
                  className: 'md-settings-input',
                  value: rangeText,
                  placeholder: format('splitRangePlaceholder'),
                  'aria-label': format('splitRangeInput'),
                  disabled: count === 0 || busy || (job !== null && job.state === 'running'),
                  onChange: value => typeRanges(value),
                }),
                rangeError === '' ? null : h('p', { className: 'md-settings-note', role: 'status' }, rangeError)),
            // The numbers are the jump entry: clicking one scrolls the grid to
            // that page and outlines it. Long books are only browsable this way.
            h('p', { className: 'md-shelf-sub md-split-range' }, everyPage
              ? null
              : cuts.size === 0
                ? format('splitNeedCut')
                : ranges.map(([from, to], index) => h(React.Fragment, { key: `${from}-${to}-${index}` },
                  index > 0 ? '  ' : null,
                  h('button', {
                    type: 'button',
                    className: 'md-split-jump',
                    title: format('splitJumpTo', { n: from }),
                    onClick: () => jumpToPage(from),
                  }, String(from)),
                  to === from
                    ? null
                    : [
                      h('span', { key: 'dash', className: 'md-split-range-dash', 'aria-hidden': true }, '–'),
                      h('button', {
                        key: 'to',
                        type: 'button',
                        className: 'md-split-jump',
                        title: format('splitJumpTo', { n: to }),
                        onClick: () => jumpToPage(to),
                      }, String(to)),
                    ]))),
            restored > 0
              ? h('p', { className: 'md-settings-note' }, format('splitRestored', { n: restored }))
              : null,
            cuts.size > 0 && !everyPage
              ? h('div', { className: 'md-settings-row' },
                h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small',
                  onClick: forgetSplitPlan,
                }, format('splitForget')))
              : null,
            h('h4', { className: 'md-settings-heading' }, format('splitOutput')),
            h('p', { className: 'md-shelf-sub' }, `${stem} / ${format('splitFragmentDir')}`),
            preview.length === 0
              ? null
              : h('ul', { className: 'md-split-preview' },
                preview.map((name, index) => h('li', { key: index }, name)),
                previewMore > 0 ? h('li', { className: 'md-split-preview-more' }, format('splitPreviewMore', { n: previewMore })) : null),
            // A split writes into a folder a previous split may already own:
            // overwrite and "another folder" are explicit answers, never a
            // silent replacement.
            conflict === null
              ? null
              : h('div', { className: 'md-split-conflict' },
                h('p', { className: 'md-settings-note', role: 'status' },
                  format('splitConflictNote', { dir: conflict.outDir, n: conflict.conflicts.length })),
                conflict.conflicts.length === 0
                  ? null
                  : h('ul', { className: 'md-split-conflict-list' },
                    conflict.conflicts.slice(0, 5).map(name => h('li', { key: name }, name))),
                h('div', { className: 'md-settings-row' },
                  h(KitButton, {
                    type: 'button', className: 'md-btn md-btn-small md-btn-danger',
                    onClick: () => { void startSplit('overwrite') },
                  }, format('splitConflictOverwrite')),
                  h(KitButton, {
                    type: 'button', className: 'md-btn md-btn-small',
                    onClick: () => { void startSplit('suffix') },
                  }, format('splitConflictSuffix')),
                  h(KitButton, {
                    type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
                    onClick: () => setConflict(null),
                  }, format('splitConflictCancel')))),
            job === null
              ? null
              : h('div', { className: 'md-split-progress' },
                h('p', { className: 'md-settings-note', role: 'status' },
                  job.state === 'running'
                    ? format('splitProgress', { done: job.done, total: job.total })
                    : job.state === 'done'
                      ? format('splitDoneFiles', { n: Number(job.total) || Number(job.done) || 0 })
                      : job.state === 'cancelled'
                        ? format('splitCancelDone')
                        : job.code === 'env'
                          // The Host could not start an interpreter at all: an
                          // exit code tells the user nothing here.
                          ? format('splitEnvMissing')
                          : format('splitJobFailed', { reason: job.error === '' ? 'split-failed' : job.error })),
                job.state === 'failed' && job.code === 'env'
                  // The one action that fixes it, instead of a command to copy.
                  ? h(React.Fragment, null,
                    h('p', { className: 'md-shelf-sub' }, format('splitEnvHint')),
                    h('div', { className: 'md-settings-row' },
                      h(KitButton, {
                        type: 'button', className: 'md-btn md-btn-small md-btn-primary',
                        onClick: () => {
                          if (typeof props.onOpenEnvSettings === 'function') props.onOpenEnvSettings()
                        },
                      }, format('splitEnvInstall'))))
                  : null,
                job.state === 'running'
                  ? h('p', { className: 'md-shelf-sub' }, format('splitElapsed', { n: elapsed }))
                  : null,
                job.state === 'running'
                  ? h(KitButton, {
                    type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
                    onClick: () => { void cancelJob() },
                  }, format('splitCancel'))
                  : null),
            note === '' ? null : h('p', { className: 'md-settings-note' }, note),
            h('div', { className: 'md-settings-row' },
              h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: requestClose }, format('close')),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-btn-primary',
                disabled: !canStart,
                onClick: () => { void startSplit('') },
              }, busy ? format('splitBusy') : format('splitStart')))))),
          previewPage > 0
            ? h(SplitPagePreview, {
              bookId,
              chapterCode,
              page: previewPage,
              mode: thumbMode,
              doc,
              onClose: () => setPreviewPage(0),
            })
            : null))
    }

    /**
     * Post-split choices: remove the original whole-book PDF, reveal the
     * "un-named" split books, and/or return to this library's split
     * conversation. Both are real actions: the first moves the PDF to 回收站,
     * the second reopens (or creates) the split assistant.
     *
     * The split chapters are `loose` (titled 未命名) and the main shelf hides
     * them by default, so the dialog says where the result went and offers the
     * switch that shows them; an index library gets its own note because new
     * books stay invisible until the index is rebuilt.
     * @param {{ book: object, result: object, filed?: number, group?: string | null,
     *   showLoose?: boolean, onShowLoose?: Function, onClose: Function,
     *   onOpenConversation: Function, onRemoved: Function }} props - the whole book and the split result.
     * @returns {import('react').ReactElement} the dialog.
     */
    function SplitResultDialog(props) {
      const book = props.book
      const bookId = String(book === null || book === undefined ? '' : book.id ?? '')
      const chapters = Array.isArray(book === null || book === undefined ? undefined : book.chapters) ? book.chapters : []
      const whole = chapters.find(chapter => chapter.whole === true) ?? chapters[0]
      const wholeFile = whole !== undefined && typeof whole.file === 'string' ? whole.file : bookId
      const files = Number(props.result === null || props.result === undefined ? 0 : props.result.files) || 0
      const filed = Number(props.filed) || 0
      const indexed = props.result !== null && props.result !== undefined && props.result.indexed === true
      // The chapters list by name `未命名` until renamed; the main shelf hides
      // that whole class behind the "未命名拆分" switch.
      const looseHidden = props.showLoose !== true
      // The two answers survive a reload; a cancelled "以后再说" never writes.
      const [removeWhole, setRemoveWhole] = useState(() => readSplitResultChoice().removeWhole)
      const [openConversation, setOpenConversation] = useState(() => readSplitResultChoice().openConversation)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const finish = async () => {
        if (busy) return
        setBusy(true)
        setError('')
        try {
          if (removeWhole) {
            await request('POST', 'trash-book', { book: bookId, file: wholeFile, whole: true })
            if (typeof props.onRemoved === 'function') await props.onRemoved()
          }
          if (openConversation) {
            const opened = typeof props.onOpenConversation === 'function'
              ? await props.onOpenConversation()
              : false
            // Cancelled the workspace picker: stay here, and do not remember
            // "opened" — the split result screen is still the user's place.
            if (opened === null) {
              setBusy(false)
              return
            }
            if (opened === false) {
              setError(format('splitResultOpenFailed'))
              setBusy(false)
              return
            }
          }
          writeSplitResultChoice({ removeWhole, openConversation })
          props.onClose()
        } catch (failure) {
          setError(`${format('splitResultFailed')}：${String(failure && failure.message ? failure.message : failure)}`)
          setBusy(false)
        }
      }
      return h(KitModal, {
        title: format('splitResultTitle'),
        onClose: props.onClose,
        children: h(React.Fragment, null,
          h('p', { className: 'md-env-body' }, format('splitResultBody', { files, book: bookId })),
          h('p', { className: 'md-shelf-sub' },
            filed > 0
              ? format('splitResultFiled', { n: filed })
              : format('splitResultUnfiled')),
          indexed
            ? h('p', { className: 'md-settings-note', role: 'status' }, format('splitIndexHint'))
            : null,
          looseHidden
            ? h('div', { className: 'md-settings-row' },
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                onClick: () => {
                  if (typeof props.onShowLoose === 'function') props.onShowLoose()
                },
              }, format('splitShowLoose')),
              h('span', { className: 'md-shelf-sub' }, format('splitLooseHiddenHint')))
            : null,
          h('div', { className: 'md-settings-row' },
            h('label', null,
              h('input', {
                type: 'checkbox',
                checked: removeWhole,
                disabled: busy,
                onChange: event => setRemoveWhole(event.target.checked),
              }),
              ` ${format('splitResultRemoveAsk')}`)),
          h('p', { className: 'md-shelf-sub' }, format('splitResultRemoveHint')),
          h('div', { className: 'md-settings-row' },
            h('label', null,
              h('input', {
                type: 'checkbox',
                checked: openConversation,
                disabled: busy,
                onChange: event => setOpenConversation(event.target.checked),
              }),
              ` ${format('splitResultOpenAsk')}`)),
          h('p', { className: 'md-shelf-sub' }, format('splitResultOpenHint')),
          error === '' ? null : h('p', { className: 'md-settings-note' }, error)),
        footer: [
          h(KitButton, {
            key: 'later', variant: 'ghost', disabled: busy,
            onClick: props.onClose,
          }, format('splitResultLater')),
          h(KitButton, {
            key: 'done', variant: 'primary', disabled: busy,
            onClick: () => { void finish() },
          }, busy ? format('dataWorking') : format('splitResultFinish')),
        ],
      })
    }

    /** Default before the reader has finished a split: keep the whole, open the conversation. */
    const SPLIT_RESULT_DEFAULT = Object.freeze({ removeWhole: false, openConversation: true })

    /**
     * The remembered post-split choices. Missing, malformed or non-boolean
     * storage falls back to the defaults instead of leaking a stale value in.
     * @returns {{ removeWhole: boolean, openConversation: boolean }} the choices.
     */
    function readSplitResultChoice() {
      try {
        const raw = window.localStorage.getItem(SPLIT_RESULT_KEY)
        if (raw === null || raw === '') return { ...SPLIT_RESULT_DEFAULT }
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object') return { ...SPLIT_RESULT_DEFAULT }
        return {
          removeWhole: parsed.removeWhole === true,
          openConversation: parsed.openConversation !== false,
        }
      } catch {
        return { ...SPLIT_RESULT_DEFAULT }
      }
    }

    /**
     * Remember the choices applied by "完成". "以后再说" closes the dialog
     * without writing, so cancelling never overwrites the last applied choice.
     * @param {{ removeWhole: boolean, openConversation: boolean }} choice - applied choices.
     * @returns {{ removeWhole: boolean, openConversation: boolean }} what was stored.
     */
    function writeSplitResultChoice(choice) {
      const next = {
        removeWhole: choice !== null && choice !== undefined && choice.removeWhole === true,
        openConversation: choice === null || choice === undefined || choice.openConversation !== false,
      }
      try {
        window.localStorage.setItem(SPLIT_RESULT_KEY, JSON.stringify(next))
      } catch {
        // storage unavailable: the choice still applies to this dialog
      }
      return next
    }

export {
  SplitPagePreview,
  SplitDialog,
  SplitResultDialog,
  SPLIT_RESULT_DEFAULT,
  readSplitResultChoice,
  writeSplitResultChoice,
}
