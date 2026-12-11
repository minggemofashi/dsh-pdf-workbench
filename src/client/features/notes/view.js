/**
 * The saved chapter notes view (N4): 全程 / 精品 as one printable page.
 *
 * The generated notebook is not re-rendered in the browser. The Host projects
 * it (`projectNoteMarkdown`) and hands back one self-contained HTML document,
 * exactly as the print path already works; this module only fetches that page,
 * keeps a small in-memory copy per `book|code|view`, and shows it inside the
 * reader pane. Switching views re-requests the other projection; the two are
 * never merged into a second client-side copy of the notebook.
 *
 * It is a reader-bar entry plus one absolute layer inside the reader pane — the
 * same shape as N2c's task panel, with `--pdf-*` tokens only and no new modal
 * system or stylesheet.
 *
 * No localStorage: the Host notebook is the durable record, and the page cache
 * is deliberately memory-only (one reader visit is enough).
 * @module dsh-pdf-workbench/client/features/notes/view
 */
import { errorText, requestRaw } from '../../shared/api.js'
import { KitButton } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { NotesReviewButton, NotesReviewPanel } from './review.js'

    /** The two projections of one notebook, in display order. */
    const NOTE_VIEWS = Object.freeze(['full', 'polished'])

    /** Rendering KaTeX can walk the whole chapter, so the page gets a wide budget. */
    const NOTE_VIEW_TIMEOUT_MS = 30000

    /** Successful pages, one per `book|code|view`; `forgetNoteHtml` empties a chapter. */
    const noteHtmlCache = new Map()

    /**
     * The floating layer's chrome: the N2c panel's tokens, no new rules. This is
     * the 100% reader bar's geometry (its containing block is the reader pane),
     * kept unchanged.
     */
    const PANEL_STYLE = {
      position: 'absolute',
      top: '56px',
      right: '12px',
      zIndex: 60,
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
      width: 'min(720px, calc(100% - 24px))',
      maxHeight: 'calc(100% - 72px)',
      overflowY: 'auto',
      padding: '12px 16px 16px',
      border: '1px solid var(--pdf-border, var(--dsw-alias-border-l2))',
      borderRadius: '12px',
      background: 'var(--pdf-surface, var(--dsw-alias-bg-layer-2))',
      boxShadow: 'var(--pdf-shadow, var(--dsw-elevation-soft))',
      color: 'var(--pdf-text, var(--dsw-alias-label-primary))',
      fontSize: '13px',
      lineHeight: '1.6',
    }

    /**
     * The side toolbar's notes row anchors the same panel to a full-width zone,
     * so `100%` is the whole toolbar width. The height is viewport-based because
     * the zone is one row tall: a percentage max-height would measure that row,
     * not the reader pane.
     */
    const ZONE_PANEL_STYLE = {
      ...PANEL_STYLE,
      top: 'calc(100% + 4px)',
      left: '8px',
      right: 'auto',
      width: 'min(760px, calc(100% - 24px))',
      maxHeight: 'min(72vh, calc(100vh - 240px))',
    }

    /** The two view buttons share the reader's own segmented control. */
    const TOGGLE_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '2px',
      flexWrap: 'wrap',
      padding: 0,
    }

    /** The print frame: the print dialog's paper look, taller inside the panel. */
    const FRAME_STYLE = {
      height: 'min(60vh, 560px)',
      minHeight: '220px',
      display: 'block',
    }

    /**
     * The same frame as a pane/reader stage: the page takes whatever height the
     * stage has left instead of the panel's fixed look (B1, 2026-12-11).
     */
    const FILL_FRAME_STYLE = {
      ...FRAME_STYLE,
      height: 'auto',
      minHeight: '0',
      flex: '1 1 auto',
    }

    /**
     * The notebook stage: the tab's content in the 100% column and in a split
     * pane. `fill` says which surface it is in — the stage under the pane's tab
     * strip or under the reader's top bar. Only inline `--pdf-*` tokens and no
     * new stylesheet: the theme file stays untouched (B1).
     */
    const STAGE_STYLE = {
      flex: '1 1 auto',
      minWidth: 0,
      minHeight: 0,
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      padding: '12px 24px 24px',
      boxSizing: 'border-box',
      background: 'var(--pdf-bg, var(--dsw-alias-bg-base))',
      color: 'var(--pdf-text, var(--dsw-alias-label-primary))',
    }

    /** A pane is narrower than the reader: tighter padding, no second gutter. */
    const STAGE_FILL_STYLE = {
      ...STAGE_STYLE,
      gap: '6px',
      padding: '6px 8px 8px',
    }

    /** The stage's own row: the two views and the print shortcut. */
    const STAGE_BAR_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      flexWrap: 'wrap',
    }

    /* ------------------------------------------------------------- the data -- */

    /** A trimmed string, or '' for anything else. */
    function textOf(value) {
      return typeof value === 'string' ? value.trim() : ''
    }

    /** One known view; anything else (and a missing value) means `full`. */
    function viewOf(value) {
      return value === 'polished' ? 'polished' : 'full'
    }

    /**
     * The route suffix for one chapter view. Both ids and the view are
     * percent-encoded so a book id with a space or a slash stays one value.
     * @param {string} bookId - catalog book id.
     * @param {string} code - chapter code.
     * @param {'full' | 'polished'} view - which projection.
     * @returns {string} `note-html?book=…&code=…&view=…`.
     */
    function noteHtmlPath(bookId, code, view) {
      return `note-html?book=${encodeURIComponent(textOf(bookId))}&code=${encodeURIComponent(textOf(code))}&view=${viewOf(view)}`
    }

    /** One cache key; reading and forgetting must agree on it. */
    function noteHtmlKey(bookId, code, view) {
      return `${textOf(bookId)}|${textOf(code)}|${viewOf(view)}`
    }

    /**
     * Drop every cached projection of one chapter. Called when the entry opens
     * the panel, so a notebook generated since the last visit is re-read; the
     * views fetched while the panel stays open are still reused.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {void}
     */
    function forgetNoteHtml(bookId, code) {
      const prefix = `${textOf(bookId)}|${textOf(code)}|`
      for (const key of [...noteHtmlCache.keys()]) {
        if (key.startsWith(prefix)) noteHtmlCache.delete(key)
      }
    }

    /**
     * Drop every cached page (tests; a reader-level reset).
     * @returns {void}
     */
    function clearNoteHtmlCache() {
      noteHtmlCache.clear()
    }

    /**
     * Build one Error from a failed raw response. The Host answers a flat
     * `{ code, message }` envelope; the nested `{ error }` form is accepted too
     * so the panel can show the Host sentence instead of "HTTP 404".
     * @param {{ status?: number, ok?: boolean, text?: string } | null} result - `requestRaw` output.
     * @returns {Error} the failure with `code` and optional `status`.
     */
    function failureOf(result) {
      const status = result !== null && result !== undefined && Number.isFinite(result.status) ? result.status : 0
      let payload = null
      if (result !== null && result !== undefined && typeof result.text === 'string' && result.text !== '') {
        try {
          payload = JSON.parse(result.text)
        } catch {
          payload = null
        }
      }
      const record = payload !== null && payload !== undefined && typeof payload === 'object' ? payload : {}
      const nested = record.error !== null && record.error !== undefined && typeof record.error === 'object'
        ? record.error
        : null
      const code = textOf(record.code)
        || (nested === null ? '' : textOf(nested.code))
        || (status > 0 ? `http-${status}` : 'request-failed')
      const message = textOf(record.message)
        || (nested === null ? '' : textOf(nested.message))
        || (status > 0 ? `HTTP ${status}` : 'request failed')
      const failure = new Error(message)
      failure.code = code
      if (status > 0) failure.status = status
      return failure
    }

    /**
     * Fetch one chapter's already-projected HTML page.
     *
     * A successful page is remembered under `book|code|view` until
     * `forgetNoteHtml`/`clearNoteHtmlCache` runs; a failure or an empty body is
     * never cached, so a retry really asks the Host again.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {'full' | 'polished'} view - which projection.
     * @param {{ request?: Function }} [options] - a transport for tests.
     * @returns {Promise<string>} the complete HTML document.
     */
    function fetchNoteHtml(bookId, code, view, options) {
      const book = textOf(bookId)
      const chapter = textOf(code)
      if (book === '' || chapter === '') {
        const failure = new Error('missing chapter')
        failure.code = 'missing-chapter'
        return Promise.reject(failure)
      }
      const wanted = viewOf(view)
      const key = noteHtmlKey(book, chapter, wanted)
      const cached = noteHtmlCache.get(key)
      if (cached !== undefined) return Promise.resolve(cached)
      const transport = options !== null && options !== undefined && typeof options.request === 'function'
        ? options.request
        : requestRaw
      return Promise.resolve()
        .then(() => transport('GET', noteHtmlPath(book, chapter, wanted), undefined, NOTE_VIEW_TIMEOUT_MS))
        .then(result => {
          if (result === null || result === undefined || result.ok !== true) throw failureOf(result)
          const html = typeof result.text === 'string' ? result.text : ''
          if (html.trim() === '') {
            const failure = new Error('empty note page')
            failure.code = 'empty-note'
            throw failure
          }
          noteHtmlCache.set(key, html)
          return html
        })
    }

    /* --------------------------------------------------------- the surface -- */

    /**
     * The self-contained page in its sandboxed frame. Exported so the plain-Node
     * test can render it and pin the sandbox/srcDoc pair.
     * `fill` makes the page take the height the stage leaves it (B1); the
     * panel's own look stays the default.
     * @param {{ html: string, title?: string, frameRef?: object, fill?: boolean }} props - the Host page, its title, the print handle and the height mode.
     * @returns {import('react').ReactElement} the frame.
     */
    function NoteViewFrame(props) {
      const html = typeof props.html === 'string' ? props.html : ''
      const title = typeof props.title === 'string' && props.title !== '' ? props.title : format('noteViewTitle')
      return h('iframe', {
        className: 'md-print-frame md-note-view-frame',
        title,
        srcDoc: html,
        // The Host page may run its own formula renderer and open the print
        // dialog, but it must never share this origin: the same flags the HTML
        // tab uses, minus same-origin.
        sandbox: 'allow-scripts allow-modals',
        ref: props.frameRef,
        style: props.fill === true ? FILL_FRAME_STYLE : FRAME_STYLE,
      })
    }

    /**
     * The copy for one projection.
     * @param {'full' | 'polished'} view - the view.
     * @returns {string} its localized name.
     */
    function noteViewLabel(view) {
      return view === 'polished' ? format('noteViewPolished') : format('noteViewFull')
    }

    /**
     * The floating note reader: view switch, the Host page, print and close.
     * `zone` is set by the side toolbar's notes row: the panel then uses the
     * full-width zone geometry.
     * @param {{ bookId: string, code: string, onClose: Function, zone?: boolean }} props - the chapter, the close handler and the optional zone anchor.
     * @returns {import('react').ReactElement} the panel.
     */
    function NoteViewPanel(props) {
      const bookId = textOf(props.bookId)
      const code = textOf(props.code)
      const close = typeof props.onClose === 'function' ? props.onClose : () => {}
      const [view, setView] = useState('full')
      const [page, setPage] = useState({ state: 'loading', html: '', error: '' })
      const [blocked, setBlocked] = useState('')
      const frame = useRef(null)
      const root = useRef(null)
      const mounted = useRef(true)

      useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
      }, [])

      useEffect(() => {
        const node = root.current
        if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
      }, [])

      // One projection at a time: switching the view asks the Host for the
      // other page. The cleanup means a slow answer for the view the user left
      // cannot replace the one now on screen.
      useEffect(() => {
        let cancelled = false
        setPage({ state: 'loading', html: '', error: '' })
        setBlocked('')
        void fetchNoteHtml(bookId, code, view).then(html => {
          if (cancelled || !mounted.current) return
          setPage({ state: 'ready', html, error: '' })
        }, reason => {
          if (cancelled || !mounted.current) return
          setPage({ state: 'failed', html: '', error: errorText(reason) })
        })
        return () => { cancelled = true }
      }, [bookId, code, view])

      // The same print path the print dialog uses: the Host page is a complete
      // document, so its own window owns the print dialog. `allow-modals` is
      // what lets that dialog open; a refused/absent window is said out loud
      // instead of leaving a dead button.
      const print = () => {
        const node = frame.current
        const win = node === null || node === undefined ? null : node.contentWindow
        if (win === null) {
          setBlocked(format('printBlocked'))
          return
        }
        try {
          win.focus()
          win.print()
        } catch {
          setBlocked(format('printBlocked'))
        }
      }

      let content = null
      if (page.state === 'loading') {
        content = h('p', { className: 'md-shelf-sub', role: 'status' }, format('noteViewLoading'))
      } else if (page.state === 'failed') {
        content = h('p', { className: 'md-alert-text', role: 'alert' }, format('noteViewFailed', { message: page.error }))
      } else {
        content = h(NoteViewFrame, {
          html: page.html,
          title: `${format('noteViewTitle')} · ${noteViewLabel(view)}`,
          frameRef: frame,
        })
      }

      return h('section', {
        className: 'md-note-view-panel',
        'data-note-view': view,
        role: 'dialog',
        'aria-modal': 'false',
        'aria-label': format('noteViewTitle'),
        tabIndex: -1,
        ref: root,
        style: props.zone === true ? ZONE_PANEL_STYLE : PANEL_STYLE,
        onKeyDown: event => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          close()
        },
      },
        h('div', { className: 'md-modal-head' },
          h('h3', { className: 'md-env-title' }, format('noteViewTitle')),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
            title: format('close'), 'aria-label': format('close'),
            onClick: close,
          }, '×')
        ),
        h('div', { className: 'md-reader-modes', role: 'group', 'aria-label': format('noteViewTitle'), style: TOGGLE_STYLE },
          ...NOTE_VIEWS.map(item => h(KitButton, {
            key: item,
            type: 'button',
            className: 'md-btn md-btn-small',
            'aria-pressed': view === item ? 'true' : 'false',
            onClick: () => setView(item),
          }, noteViewLabel(item)))
        ),
        content,
        blocked === '' ? null : h('p', { className: 'md-alert-text', role: 'alert' }, blocked),
        h('div', { className: 'md-settings-actions', style: { justifyContent: 'flex-end', paddingTop: 0 } },
          h(KitButton, {
            type: 'button', className: 'md-btn',
            disabled: page.state !== 'ready',
            onClick: print,
          }, format('printAction')),
          h(KitButton, { type: 'button', className: 'md-btn md-btn-ghost', onClick: close }, format('close'))
        )
      )
    }

    /**
     * The saved notebook as a tab's content (B1, 2026-12-11): the two views,
     * the Host page and its print shortcut — no close button, because the tab
     * strip owns that.
     *
     * Both surfaces render this one component: the 100% reader column passes
     * `fill: false`, a split pane `fill: true`. It only mounts while the tab is
     * lit, so opening the tab fetches the page and the `book|code|view` cache
     * keeps a switch back free; the view buttons ask the Host for the other
     * projection instead of re-rendering a second copy in the browser.
     * @param {{ bookId: string, code: string, fill?: boolean, active?: boolean }} props - the chapter, the surface and whether it is the lit tab.
     * @returns {import('react').ReactElement} the stage.
     */
    function NoteViewStage(props) {
      const bookId = textOf(props.bookId)
      const code = textOf(props.code)
      const fill = props.fill === true
      const active = props.active !== false
      const [view, setView] = useState('full')
      const [page, setPage] = useState({ state: 'loading', html: '', error: '' })
      const [blocked, setBlocked] = useState('')
      const frame = useRef(null)
      const mounted = useRef(true)

      useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
      }, [])

      // One projection at a time, exactly like the floating panel: a slow answer
      // for the view the user left cannot replace the one now on screen.
      useEffect(() => {
        if (!active) return undefined
        let cancelled = false
        setPage({ state: 'loading', html: '', error: '' })
        setBlocked('')
        void fetchNoteHtml(bookId, code, view).then(html => {
          if (cancelled || !mounted.current) return
          setPage({ state: 'ready', html, error: '' })
        }, reason => {
          if (cancelled || !mounted.current) return
          setPage({ state: 'failed', html: '', error: errorText(reason) })
        })
        return () => { cancelled = true }
      }, [bookId, code, view, active])

      // The panel's print path, kept here too: the tab has no other way to the
      // print dialog, and the Host page owns that dialog.
      const print = () => {
        const node = frame.current
        const win = node === null || node === undefined ? null : node.contentWindow
        if (win === null) {
          setBlocked(format('printBlocked'))
          return
        }
        try {
          win.focus()
          win.print()
        } catch {
          setBlocked(format('printBlocked'))
        }
      }

      let content = null
      if (page.state === 'loading') {
        content = h('p', { className: 'md-shelf-sub', role: 'status' }, format('noteViewLoading'))
      } else if (page.state === 'failed') {
        content = h('p', { className: 'md-alert-text', role: 'alert' }, format('noteViewFailed', { message: page.error }))
      } else {
        content = h(NoteViewFrame, {
          html: page.html,
          title: `${format('noteViewTitle')} · ${noteViewLabel(view)}`,
          frameRef: frame,
          fill,
        })
      }

      return h('div', {
        className: 'md-note-stage',
        'data-note-view': view,
        'data-fill': fill ? 'true' : undefined,
        style: fill ? STAGE_FILL_STYLE : STAGE_STYLE,
      },
        h('div', { className: 'md-note-stage-bar', style: STAGE_BAR_STYLE },
          h('div', {
            className: 'md-reader-modes',
            role: 'group',
            'aria-label': format('noteViewTitle'),
            style: TOGGLE_STYLE,
          },
            ...NOTE_VIEWS.map(item => h(KitButton, {
              key: item,
              type: 'button',
              className: 'md-btn md-btn-small md-note-view-tab',
              'aria-pressed': view === item ? 'true' : 'false',
              onClick: () => setView(item),
            }, noteViewLabel(item)))),
          h('span', { style: { flex: '1 1 auto' } }),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-note-stage-print',
            disabled: page.state !== 'ready',
            onClick: print,
          }, format('printAction'))),
        content,
        blocked === '' ? null : h('p', { className: 'md-alert-text', role: 'alert' }, blocked))
    }

    /**
     * The reader-bar entry: one text button plus the panel while it is open.
     *
     * Opening re-reads the chapter's notebook (the cache is dropped first), so
     * notes generated by a finished task are visible without a page reload.
     * N5's 复习 entry sits beside it: only one floating layer is open at a time,
     * and the review layer is the same absolute reader-pane shape, not a third
     * modal system.
     *
     * The open state can be controlled (`open` + `onToggle`) by the side
     * toolbar's notes row, which renders the three note entries separately and
     * keeps one panel up at a time; `review: false` drops the nested review
     * entry there so the row can own it. Without those props the 100% reader
     * bar keeps the component's own state and its nested review entry.
     *
     * B1 (2026-12-11): `onOpen` turns the entry into a tab opener — the 100%
     * reader bar and a split pane's notes row pass it, because the notebook is
     * a tab there. The floating panel (and its print button) then stays out of
     * the way; `active` marks the tab as the one being shown. The right column
     * has no tab strip, so it keeps the panel.
     * @param {{ bookId: string, code: string, open?: boolean, onToggle?: Function, review?: boolean, onToggleReview?: Function, zone?: boolean, onOpen?: Function, active?: boolean }} props - the open chapter and the optional controlled state.
     * @returns {import('react').ReactElement} the entry.
     */
    function NoteViewButton(props) {
      const bookId = textOf(props.bookId)
      const code = textOf(props.code)
      const openTab = typeof props.onOpen === 'function' ? props.onOpen : null
      const controlled = typeof props.onToggle === 'function'
      const withReview = props.review !== false
      const [selfOpen, setSelfOpen] = useState(false)
      const [selfReviewOpen, setSelfReviewOpen] = useState(false)
      const [reviewRevision, setReviewRevision] = useState(0)
      const open = controlled ? props.open === true : selfOpen
      const reviewOpen = controlled ? props.reviewOpen === true : selfReviewOpen
      const closeView = () => {
        if (!controlled) {
          setSelfOpen(false)
          return
        }
        if (typeof props.onClose === 'function') props.onClose()
        else props.onToggle()
      }
      const toggle = () => {
        if (openTab !== null) {
          // The lit tab is already the notebook: only a tab that is about to be
          // shown re-reads the chapter's page.
          if (props.active !== true) forgetNoteHtml(bookId, code)
          openTab()
          return
        }
        if (!open) forgetNoteHtml(bookId, code)
        if (controlled) {
          props.onToggle()
          return
        }
        setSelfReviewOpen(false)
        setSelfOpen(value => !value)
      }
      const toggleReview = () => {
        if (controlled && typeof props.onToggleReview === 'function') {
          props.onToggleReview()
          return
        }
        setSelfOpen(false)
        setSelfReviewOpen(value => !value)
      }
      return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-note-view-open',
          title: format('noteViewHint'),
          'aria-label': format('noteView'),
          'aria-haspopup': openTab === null ? 'dialog' : undefined,
          'aria-expanded': openTab === null ? (open ? 'true' : 'false') : undefined,
          'aria-pressed': openTab === null ? undefined : (props.active === true ? 'true' : 'false'),
          onClick: toggle,
        }, format('noteView')),
        withReview
          ? h(NotesReviewButton, {
            key: `note-review|${bookId}|${code}|${reviewRevision}`,
            bookId,
            code,
            open: reviewOpen,
            onToggle: toggleReview,
          })
          : null,
        openTab === null && open
          ? h(NoteViewPanel, {
            key: `${bookId}|${code}`,
            bookId,
            code,
            zone: props.zone === true,
            onClose: closeView,
          })
          : null,
        withReview && reviewOpen
          ? h(NotesReviewPanel, {
            key: `review|${bookId}|${code}`,
            bookId,
            code,
            zone: props.zone === true,
            onClose: () => setSelfReviewOpen(false),
            onChanged: () => setReviewRevision(value => value + 1),
          })
          : null
      )
    }

export {
  NOTE_VIEW_TIMEOUT_MS,
  NOTE_VIEWS,
  NoteViewButton,
  NoteViewFrame,
  NoteViewPanel,
  NoteViewStage,
  clearNoteHtmlCache,
  fetchNoteHtml,
  forgetNoteHtml,
  noteHtmlKey,
  noteHtmlPath,
}
