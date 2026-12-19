/**
 * The saved chapter notes view (N4): 全部 / 节选 as one printable page.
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
import { errorText, request, requestRaw } from '../../shared/api.js'
import { EXTENSION_ACTION_EVENT, NOTEBOOK_CHANGED_EVENT } from '../../shared/events.js'
import { KitButton } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useCallback, useEffect, useRef, useState } from '../../shared/react.js'
import { useThemeDark, withDocumentTheme } from '../../shared/theme.js'
import { readOpenAddress, readScrollMessage, readSelectionMessage, registerAddressFrame, rememberScrollPosition, restoreScrollPosition, scrollMemoryKey, addQuoteToChat } from '../workspace/address-bridge.js'
import { QuotePickButton } from '../chat/attachments.js'
import { NoteCoverageLine, NoteNotebookActions, NoteTaskStopButton, NoteUsageSummary, noteCoverageFill, noteCoverageOf, noteCoverageText, noteTaskFailureText, noteUsageOf } from './panel.js'
import { NoteProcessDialog } from './process.js'
import {
  cancelNoteTask,
  forgetNoteTask,
  listNoteTask,
  noteNotebookHasCards,
  notePreviewBytes,
  notePreviewDecision,
  notePreviewKey,
  noteTaskElapsed,
  noteTaskError,
  noteTaskNextDelay,
  noteTaskStatus,
  postNotePreview,
  readNoteNotebook,
  useNoteFillEmptyReady,
} from './task.js'
import { clearNoteTask, getNoteTask, noteTaskKey, startNoteTaskFor, startNoteTaskIfWritten, subscribeNoteTask } from './task-store.js'
import { NotePreparation, useNotePreparation } from './preparation.js'

    /** The two projections of one notebook, in display order. */
    const NOTE_VIEWS = Object.freeze(['full', 'polished'])

    /** Rendering KaTeX can walk the whole chapter, so the page gets a wide budget. */
    const NOTE_VIEW_TIMEOUT_MS = 30000

    /** How often a finished task is re-read while the Host writes its usage summary. */
    const NOTE_USAGE_RETRY_MS = 1500

    /** Each retry covers the Host's 20 s summary call; the rest is slack. */
    const NOTE_USAGE_RETRIES = 20

    /** The notebook manage verbs (organize / reset-guide) are one read-merge-write. */
    const NOTE_MANAGE_TIMEOUT_MS = 20000

    /** Successful pages, one per `book|code|view`; `forgetNoteHtml` empties a chapter. */
    const noteHtmlCache = new Map()

    /**
     * Each chapter's last saved-note reader place, for the life of this client
     * module. The sandboxed page cannot read storage and a new iframe has a
     * fresh window.name: when leaving the full-column note for the split
     * (jump to PDF) or another conversation and coming back, the page is
     * rebuilt and asks the parent for this place so it resumes the reading
     * view instead of falling back to the first-screen page.
     */
    const noteReaderPlaces = new Map()

    function rememberNoteReaderPlace(bookId, code, state) {
      if (bookId === '' || code === '' || state === null || typeof state !== 'object') return
      const view = state.view === 'read' ? 'read' : 'home'
      const current = typeof state.current === 'string' ? state.current.slice(0, 240) : ''
      const mode = state.mode === 'flow' ? 'flow' : 'section'
      const positions = {}
      let kept = 0
      if (state.positions !== null && typeof state.positions === 'object') {
        for (const key of Object.keys(state.positions)) {
          if (kept >= 64 || key.length > 280) continue
          const value = Number(state.positions[key])
          if (Number.isFinite(value) && value >= 0) {
            positions[key] = Math.round(value)
            kept += 1
          }
        }
      }
      const rawScroll = Number(state.scroll)
      const scroll = Number.isFinite(rawScroll) && rawScroll >= 0 ? Math.round(rawScroll) : 0
      noteReaderPlaces.set(`${bookId}|${code}`, { view, current, mode, positions, scroll })
    }

    function readNoteReaderPlace(bookId, code) {
      const place = noteReaderPlaces.get(`${bookId}|${code}`)
      return place === undefined ? null : place
    }

    /**
     * The reads still in flight, one per cache key: `{ promise }`. Two callers
     * that want the same page — the exercise page's warm-up and the click that
     * lights the notebook — share one Host render instead of asking twice.
     * `forgetNoteHtml` drops the entry, so a page a later read has already
     * replaced is never written back by an older response.
     */
    const noteHtmlPending = new Map()

    /**
     * Whether the cached pages were built while the illustration add-on was
     * available; `null` until a page is read. The Host embeds the companion's
     * note/page buttons in the page, so a page cached under the other add-on
     * state must not be shown (its buttons and this surface's gallery entry
     * would disagree). `syncNoteHtmlFigureAddon` owns this stamp.
     * @type {boolean | null}
     */
    let noteHtmlFigureAddon = null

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
     * The frame's own box: the page fills it, and a live text selection puts one
     *「引用」button in its corner. Always rendered (not only while a selection
     * exists), because adding a wrapper later would remount the iframe and
     * reload the page under the reader.
     */
    const FRAME_BOX_STYLE = {
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      boxSizing: 'border-box',
      width: '100%',
      minWidth: 0,
      minHeight: 0,
    }

    /** The same box in a pane/reader stage, where the frame takes the rest. */
    const FRAME_BOX_FILL_STYLE = {
      ...FRAME_BOX_STYLE,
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

    /** Everything between the bar and the footer scrolls; the bands stay put. */
    const STAGE_BODY_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      flex: '1 1 auto',
      minHeight: 0,
      overflowY: 'auto',
      overflowX: 'hidden',
    }

    /** The task's state line, the one piece of primary text in the stage. */
    const STAGE_STATUS_STYLE = {
      margin: 0,
      fontSize: '14px',
      lineHeight: '1.6',
      color: 'var(--pdf-text, var(--dsw-alias-label-primary))',
    }

    /** Secondary lines (elapsed time, card count, preview hints). */
    const STAGE_META_STYLE = {
      margin: 0,
      fontSize: '12px',
      lineHeight: '1.6',
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
    }

    /**
     * The waiting/running zone shown before any card exists. B2's preview needs
     * a complete card, so a long generation would otherwise leave the middle of
     * the tab blank; this is the "the job is alive, here is how much arrived"
     * surface. Inline tokens only, no new stylesheet or theme rule.
     */
    const STAGE_PROGRESS_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-start',
      gap: '12px',
      padding: '24px 16px',
      border: '1px dashed var(--pdf-border, var(--dsw-alias-border-l2))',
      borderRadius: '10px',
      background: 'var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1))',
    }

    /** The one big state line: this is what the user reads first. */
    const STAGE_PROGRESS_TITLE_STYLE = {
      margin: 0,
      fontSize: '20px',
      fontWeight: 600,
      lineHeight: '1.5',
      color: 'var(--pdf-text, var(--dsw-alias-label-primary))',
    }

    /** Elapsed seconds and received text; tabular digits so the line is stable. */
    const STAGE_PROGRESS_META_STYLE = {
      ...STAGE_META_STYLE,
      fontSize: '13px',
      fontVariantNumeric: 'tabular-nums',
    }

    /**
     * The browser's own indeterminate `<progress>`: a moving bar with no
     * keyframes to add and no theme class. `accent-color` follows the reader's
     * accent token.
     */
    const STAGE_PROGRESS_BAR_STYLE = {
      width: '100%',
      maxWidth: '320px',
      height: '6px',
      border: 0,
      borderRadius: '3px',
      accentColor: 'var(--pdf-accent, var(--dsw-static-blue-600))',
    }

    /** The error line keeps the danger colour and the retry button on one row. */
    const STAGE_FAILURE_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      flexWrap: 'wrap',
    }

    /** Danger text without importing anything from the stylesheet. */
    const STAGE_DANGER_STYLE = {
      margin: 0,
      color: 'var(--pdf-danger, var(--dsw-alias-state-error-primary))',
    }

    /** The stage's footer is the one always-visible action row; it wraps for a failure line. */
    const STAGE_FOOTER_STYLE = {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'flex-end',
      flexWrap: 'wrap',
      gap: '8px',
      flex: '0 0 auto',
      paddingTop: '8px',
      borderTop: '1px solid var(--pdf-hairline, var(--dsw-alias-border-l2))',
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
      // A read still on the wire must not put the page back after it was
      // forgotten: dropping its entry makes the response arrive unowned.
      for (const key of [...noteHtmlPending.keys()]) {
        if (key.startsWith(prefix)) noteHtmlPending.delete(key)
      }
    }

    /**
     * Drop every cached page (tests; a reader-level reset).
     * @returns {void}
     */
    function clearNoteHtmlCache() {
      noteHtmlCache.clear()
      noteHtmlPending.clear()
      noteHtmlFigureAddon = null
    }

    /**
     * Record the add-on state the next page is read under and drop the cached
     * pages when it changed. A mounted note view calls this before its fetch
     * effect and re-reads when it returns true.
     * @param {boolean} available - whether dsh-math-figure is installed and enabled.
     * @returns {boolean} true when cached pages were dropped.
     */
    function syncNoteHtmlFigureAddon(available) {
      const next = available === true
      const changed = noteHtmlFigureAddon !== null && noteHtmlFigureAddon !== next
      if (changed) clearNoteHtmlCache()
      noteHtmlFigureAddon = next
      return changed
    }

    /**
     * Build one Error from a failed raw response. The Host answers a flat
     * `{ code, message }` envelope; the nested `{ error }` form is accepted too
     * so the panel can show the Host sentence instead of "HTTP 404".
     * @param {{ status?: number, ok?: boolean, text?: string } | null} result - `requestRaw` output.
     * @returns {Error} the failure with `code` and optional `status`.
     */
    function failureOf(result) {
      const status = result !== null && result !== undefined && typeof result.status === 'number' && Number.isFinite(result.status) ? result.status : 0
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
      /** @type {Error & { code?: string, status?: number }} */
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
     * never cached, so a retry really asks the Host again. A second caller that
     * arrives while the first read is still on the wire joins it: the Host
     * projects + renders the whole chapter (0.5–2.8 MB, 0.1–0.3 s), and a
     * warm-up racing the click that needed it must not pay for it twice.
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
        /** @type {Error & { code?: string }} */
        const failure = new Error('missing chapter')
        failure.code = 'missing-chapter'
        return Promise.reject(failure)
      }
      const wanted = viewOf(view)
      const key = noteHtmlKey(book, chapter, wanted)
      const cached = noteHtmlCache.get(key)
      if (cached !== undefined) return Promise.resolve(cached)
      const joined = noteHtmlPending.get(key)
      if (joined !== undefined) return joined.promise
      const transport = options !== null && options !== undefined && typeof options.request === 'function'
        ? options.request
        : requestRaw
      /**
       * The entry this read owns; a page forgotten mid-flight is no longer ours.
       * @type {{ promise: Promise<string> | null }}
       */
      const entry = { promise: null }
      const call = Promise.resolve()
        .then(() => transport('GET', noteHtmlPath(book, chapter, wanted), undefined, NOTE_VIEW_TIMEOUT_MS))
        .then(result => {
          if (result === null || result === undefined || result.ok !== true) throw failureOf(result)
          const html = typeof result.text === 'string' ? result.text : ''
          if (html.trim() === '') {
            /** @type {Error & { code?: string }} */
            const failure = new Error('empty note page')
            failure.code = 'empty-note'
            throw failure
          }
          // Only the read that still owns the key may fill the cache: a page
          // forgotten while this response was on the wire stays forgotten.
          if (noteHtmlPending.get(key) === entry) {
            noteHtmlCache.set(key, html)
            noteHtmlPending.delete(key)
          }
          return html
        })
        // One exit for every failure — a refused response, an empty page, a
        // timeout: the read stops owning the key, so a retry asks the Host again
        // instead of joining the promise that just failed.
        .catch(error => {
          if (noteHtmlPending.get(key) === entry) noteHtmlPending.delete(key)
          throw error
        })
      entry.promise = call
      noteHtmlPending.set(key, entry)
      return call
    }

    /* --------------------------------------------------------- the surface -- */

    /**
     * The self-contained page in its sandboxed frame. Exported so the plain-Node
     * test can render it and pin the sandbox/srcDoc pair.
     * `fill` makes the page take the height the stage leaves it (B1); the
     * panel's own look stays the default. `dark` says which palette the shell is
     * showing; the page is stamped with it before it reaches `srcDoc`, and a
     * caller that does not say gets the light page unchanged.
     * @param {{ html: string, title?: string, frameRef?: object|Function, fill?: boolean, onLoad?: Function, dark?: boolean, onQuote?: Function }} props - the Host page, its title, the print handle, the height mode, the load hook, the shell palette and the one「引用」action of a live selection (absent in the print panel, which is read-only output).
     * @returns {import('react').ReactElement} the frame.
     */
    function NoteViewFrame(props) {
      const html = typeof props.html === 'string' ? props.html : ''
      const title = typeof props.title === 'string' && props.title !== '' ? props.title : format('noteViewTitle')
      return h('div', {
        className: 'md-note-frame-box',
        style: props.fill === true ? FRAME_BOX_FILL_STYLE : FRAME_BOX_STYLE,
      },
        h('iframe', {
          className: 'md-print-frame md-note-view-frame',
          title,
          srcDoc: withDocumentTheme(html, props.dark === true),
          // The Host page may run its own formula renderer and open the print
          // dialog, but it must never share this origin: the same flags the HTML
          // tab uses, minus same-origin.
          sandbox: 'allow-scripts allow-modals',
          ref: props.frameRef,
          // The N6b-3 bridge: the frame's own script exists only once the page
          // has loaded, so registration (and a pending focus message) waits for
          // this event instead of the mount.
          onLoad: typeof props.onLoad === 'function' ? props.onLoad : undefined,
          style: props.fill === true ? FILL_FRAME_STYLE : FRAME_STYLE,
        }),
        typeof props.onQuote === 'function' ? h(QuotePickButton, { onPick: props.onQuote }) : null)
    }

    /**
     * The copy for one projection.
     * @param {string} view - the projection: 'full', or 'polished' for the refined page.
     * @returns {string} its localized name.
     */
    function noteViewLabel(view) {
      return view === 'polished' ? format('noteViewPolished') : format('noteViewFull')
    }

    /**
     * The event detail that opens the illustration workbench's chapter gallery.
     * The optional add-on's browser bridge listens for the shared extension
     * event; the same shape the note page's own companion buttons announce.
     * @param {string} bookId - the open book.
     * @param {string} code - the open chapter.
     * @returns {{ action: string, bookId: string, code: string, address: string, text: string }} the detail.
     */
    function figureGalleryDetail(bookId, code) {
      return {
        action: 'ext-math-figure-gallery',
        bookId: textOf(bookId),
        code: textOf(code),
        address: '',
        text: format('figureGallery'),
      }
    }

    /**
     * Ask the optional illustration add-on to open this chapter's gallery. No
     * listener (add-on missing or disabled) leaves this a no-op; the entry is
     * only rendered while the add-on is available.
     * @param {string} bookId - the open book.
     * @param {string} code - the open chapter.
     * @returns {boolean} true when the event was dispatched.
     */
    function openFigureGallery(bookId, code) {
      if (typeof window === 'undefined' || typeof CustomEvent !== 'function') return false
      window.dispatchEvent(new CustomEvent(EXTENSION_ACTION_EVENT, { detail: figureGalleryDetail(bookId, code) }))
      return true
    }

    /**
     * The 本章图库 entry that sits beside the 全部 / 节选 switch while the
     * optional illustration add-on is available. Hook-free so the plain-Node
     * test can press it and inspect the dispatched event.
     * @param {{ bookId: string, code: string }} props - the open chapter.
     * @returns {import('react').ReactElement} the entry.
     */
    function FigureGalleryButton(props) {
      const bookId = textOf(props.bookId)
      const code = textOf(props.code)
      return h(KitButton, {
        type: 'button',
        className: 'md-btn md-btn-small md-note-gallery',
        title: format('figureGalleryHint'),
        onClick: () => { openFigureGallery(bookId, code) },
      }, format('figureGallery'))
    }

    /**
     * Which surface the stage shows: the saved page, or the live generation.
     *
     * A record with a task id means the tab follows that Host job. A record
     * without one is the start still in flight (`task` mode: 「正在提交…」). A
     * start that failed keeps its mapped error but no task id: the tab then
     * shows the saved notes plus the error and a retry, so a chapter that is
     * not ready yet never loses its already-written notes.
     * @param {{ taskId?: string, error?: object|null }|null} record - the task-store record.
     * @returns {'saved' | 'task'} the mode.
     */
    function noteStageMode(record) {
      if (record === null || record === undefined || typeof record !== 'object') return 'saved'
      const taskId = typeof record.taskId === 'string' ? record.taskId.trim() : ''
      const failed = record.error !== null && record.error !== undefined
      if (taskId === '' && failed) return 'saved'
      return 'task'
    }

    /**
     * The status line's state: `starting` until the first poll answers, then
     * the adapter's normalized Host state; `idle` with no task to follow.
     * @param {object|null} record - the task-store record.
     * @param {object|null} task - the last polled task.
     * @returns {'idle' | 'starting' | 'waiting' | 'running' | 'done' | 'failed' | 'cancelled'} the state.
     */
    function noteStageStatus(record, task) {
      if (noteStageMode(record) !== 'task') return 'idle'
      if (task === null || task === undefined) return 'starting'
      return noteTaskStatus(task)
    }

    /**
     * The Host `progress` as display numbers. A malformed or absent value is
     * `null`, which the stage treats as "the model has not streamed text yet"
     * rather than rendering NaN.
     * @param {object|null} task - the last polled task.
     * @returns {{ chars: number, lines: number, cards: number }|null} the progress.
     */
    function noteProgressOf(task) {
      const raw = task !== null && task !== undefined && typeof task === 'object' ? task.progress : null
      if (raw === null || raw === undefined || typeof raw !== 'object') return null
      const chars = Number(raw.chars)
      const lines = Number(raw.lines)
      const cards = Number(raw.cards)
      if (!Number.isFinite(chars) || chars < 0) return null
      return {
        chars: Math.round(chars),
        lines: Number.isFinite(lines) && lines >= 0 ? Math.round(lines) : 0,
        cards: Number.isFinite(cards) && cards > 0 ? Math.round(cards) : 0,
      }
    }

    /**
     * The one progress line of a running task:
     * 「已用时 N 秒 · 已接收 M 字 / L 行」. Before the first chunk only the
     * elapsed part exists, so the line is never blank while a task runs.
     * @param {{ chars: number, lines: number }|null} progress - the received amount.
     * @param {number} seconds - whole seconds since the task started.
     * @returns {string} the line, '' when there is nothing to say yet.
     */
    function noteProgressText(progress, seconds) {
      const parts = []
      if (Number.isFinite(seconds) && seconds > 0) parts.push(format('noteElapsed', { s: seconds }))
      if (progress !== null && progress !== undefined) {
        parts.push(`${format('noteProgressChars', { n: progress.chars })} / ${format('noteProgressLines', { n: progress.lines })}`)
      }
      return parts.join(' · ')
    }

    /**
     * The cards one task skipped because their address was not in the chapter
     * source (N2's tolerant validation, 2026-12-11). Only `{ line, address }`
     * survives; anything malformed is dropped so the line never renders
     * "undefined".
     * @param {object|null} task - the last polled task.
     * @returns {{ line: number, address: string }[]} the skipped cards.
     */
    function noteSkippedOf(task) {
      const raw = task !== null && task !== undefined && typeof task === 'object' ? task.warnings : null
      if (!Array.isArray(raw)) return []
      const skipped = []
      for (const item of raw) {
        if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
        const address = textOf(item.address).slice(0, 200)
        if (address === '') continue
        const line = Math.trunc(Number(item.line))
        skipped.push({ line: Number.isFinite(line) && line > 0 ? line : 0, address })
      }
      return skipped
    }

    /**
     * The finished task's skipped-card line: how many cards the Host left out,
     * plus the first three addresses (the full list is in the task log). Inline
     * tokens only, no new stylesheet or theme rule.
     * @param {{ warnings?: object[] }} props - the polled `task.warnings`.
     * @returns {import('react').ReactElement|null} the line, or null when nothing was skipped.
     */
    function NoteStageWarnings(props) {
      const skipped = noteSkippedOf({ warnings: props.warnings })
      if (skipped.length === 0) return null
      const shown = skipped.slice(0, 3).map(item => item.address)
      return h('p', {
        className: 'md-note-stage-warnings',
        style: STAGE_META_STYLE,
        role: 'status',
        'data-note-warnings': String(skipped.length),
      }, [format('noteSkippedCards', { n: skipped.length }), ...shown].join(' · '))
    }

    /** The copy for a paused live preview, by reason (the N2c panel's keys). */
    function notePreviewPauseText(reason) {
      if (reason === 'too-large') return format('notePreviewPausedSize')
      if (reason === 'time-limit') return format('notePreviewPausedTime')
      if (reason === 'preview-failed') return format('notePreviewPausedFailed')
      if (reason === 'task-failed') return format('notePreviewPausedTask')
      return format('notePreviewPaused')
    }

    /**
     * The generation surface used while no card exists (B2 fix, 2026-12-11): one
     * big state line, the received-text line and an indeterminate bar. Exported
     * so the plain-Node test can render the exact copy without a DOM.
     * `line` is already localized by {@link noteProgressText}; `live` says the
     * Host has streamed text (otherwise the bar just means "still working").
     * @param {{ title?: string, line?: string, live?: boolean }} props - the state, the progress line and whether progress exists.
     * @returns {import('react').ReactElement} the zone.
     */
    function NoteStageProgress(props) {
      const title = typeof props.title === 'string' && props.title !== '' ? props.title : format('noteRunning')
      const line = typeof props.line === 'string' ? props.line : ''
      return h('div', {
        className: 'md-note-stage-progress',
        'data-note-progress': props.live === true ? 'live' : 'waiting',
        style: STAGE_PROGRESS_STYLE,
      },
        h('p', {
          style: STAGE_PROGRESS_TITLE_STYLE,
          role: 'status',
          'aria-live': 'polite',
        }, title),
        line === '' ? null : h('p', {
          style: STAGE_PROGRESS_META_STYLE,
          'data-note-progress-meta': 'true',
        }, line),
        h('progress', {
          className: 'md-note-stage-progress-bar',
          style: STAGE_PROGRESS_BAR_STYLE,
          'aria-label': title,
        }))
    }

    /**
     * The floating note reader: view switch, the Host page, print and close.
     * `zone` is set by the side toolbar's notes row: the panel then uses the
     * full-width zone geometry.
     * @param {{ bookId: string, code: string, onClose: Function, zone?: boolean, figureAddon?: boolean }} props - the chapter, the close handler, the optional zone anchor and whether the illustration add-on is available.
     * @returns {import('react').ReactElement} the panel.
     */
    function NoteViewPanel(props) {
      const bookId = textOf(props.bookId)
      const code = textOf(props.code)
      const close = typeof props.onClose === 'function' ? props.onClose : () => {}
      const figureAddon = props.figureAddon === true
      const [view, setView] = useState('full')
      const [page, setPage] = useState({ state: 'loading', html: '', error: '' })
      const [blocked, setBlocked] = useState('')
      const frame = useRef(null)
      const root = useRef(null)
      const mounted = useRef(true)
      const dark = useThemeDark()

      useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
      }, [])

      useEffect(() => {
        const node = root.current
        if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
      }, [])

      // An add-on state change invalidates the cached projection: its buttons
      // were rendered by the add-on, and the gallery entry above follows the
      // same prop. Drop the page before the fetch effect below runs.
      useEffect(() => {
        syncNoteHtmlFigureAddon(figureAddon)
      }, [figureAddon, bookId, code])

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
      }, [bookId, code, view, figureAddon])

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
          dark,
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
          }, noteViewLabel(item))),
          figureAddon
            ? h(FigureGalleryButton, { bookId, code })
            : null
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
     * The chapter notebook as a tab's content (B1/B2, 2026-12-11): the two
     * views, the Host page and its print shortcut — no close button, because
     * the tab strip owns that.
     *
     * Both surfaces render this one component: the 100% reader column passes
     * `fill: false`, a split pane `fill: true`. It only mounts while the tab is
     * lit.
     *
     * B2 (2026-12-11): the stage also *is* the generation surface. The entry
     * button opens this tab and starts the task; `task-store.js` says which job
     * the chapter owns, so the stage polls it, renders the accumulating cards
     * through the existing throttled `note-preview` page, and finally reads the
     * finished `note-html` projection (全部 / 节选, switchable at any time).
     * Before the first complete card exists the middle shows the Host's live
     * `progress` (elapsed seconds · characters / lines received) with an
     * indeterminate bar, so a 120-second turn is never an empty page.
     * With no task record it behaves exactly like B1 and shows the saved page.
     * The footer (整理本章笔记 / 重建 / 删除笔记) is always on screen; the middle
     * scrolls, so a long preview never pushes the actions away. The old
     * 「查看日志」 toggle and 「生成本章笔记」 button are gone (2026-12-13):
     * generation's only entry is the reader top bar, and the support log is
     * shown as the model's 「使用总结」 above the footer.
     *
     * @param {{ bookId: string, code: string, fill?: boolean, active?: boolean, onOpenAddress?: Function, figureAddon?: boolean }} props - the chapter, the surface, whether it is the lit tab, the bridge's open-address verb and whether the illustration add-on is available.
     * @returns {import('react').ReactElement} the stage.
     */
    function NoteViewStage(props) {
      const bookId = textOf(props.bookId)
      const code = textOf(props.code)
      const fill = props.fill === true
      const fullColumn = props.fullColumn === true
      const active = props.active !== false
      // The lit pane of a split owns Ctrl/Cmd+F; the single-column stage has
      // no `focused` prop and keeps the old default (true).
      const focused = props.focused !== false
      const figureAddon = props.figureAddon === true
      // The no-cards preparation sheet uses the chat pane's one shared-prefix
      // hook/callback: the base it creates is the same chapter prefix and OCR
      // result chat and notes read. It never starts a note model run itself.
      const notePrefix = useNotePreparation({
        bookId,
        code,
        onCreatePrefix: props.onCreateNotePrefix,
      })
      const [view, setView] = useState('full')
      const [record, setRecord] = useState(() => getNoteTask(bookId, code))
      const [task, setTask] = useState(null)
      const [pollFailure, setPollFailure] = useState(null)
      // A 404 `unknown-task`: the Host has neither the task nor a support log,
      // so the run was interrupted. Kept apart from `pollFailure` because the
      // task-id reset clears that one when the dead job is dropped.
      const [interrupted, setInterrupted] = useState(null)
      const [clock, setClock] = useState(0)
      const [page, setPage] = useState({ state: 'loading', html: '', error: '' })
      const [preview, setPreview] = useState({ html: '', loading: false, paused: false, reason: '' })
      const [summary, setSummary] = useState({ text: '', state: 'idle', cards: 0, code: '' })
      // 片 G (2026-12-14): 「补齐缺的」 in flight. The run itself is tracked by
      // the shared note-task adapter, so this flag only disables the button.
      const [filling, setFilling] = useState(false)
      const [processOpen, setProcessOpen] = useState(false)
      const [notebookRevision, setNotebookRevision] = useState(0)
      const [blocked, setBlocked] = useState('')
      // The host-page overflow menu's own manage verbs (organize / delete):
      // one at a time, with the failure sentence shown inside that menu.
      const [actionBusy, setActionBusy] = useState('')
      const [actionError, setActionError] = useState('')
      // Remember that this stage last showed a reader-shell page, so a view
      // switch or a write-triggered re-read can keep the host chrome hidden
      // while its replacement loads instead of flashing the old bars.
      const [hadShell, setHadShell] = useState(false)
      // Whether this chapter's notebook already holds a card. 「重建」 is the
      // only footer action that means "generate again", and an empty chapter has
      // nothing to rebuild: pressing it there re-read the page and did nothing
      // (2026-12-13). Unknown reads as true, so a broken read never hides a
      // control the reader may need.
      const [hasCards, setHasCards] = useState(true)
      // The passage the page last reported a selection for, waiting for the
      // reader's「引用」click. A selection alone adds nothing; see `pickQuote`.
      const [quotePick, setQuotePick] = useState(null)
      const frame = useRef(null)
      const frameOff = useRef(null)
      // The 全部 and 节选 pages are two different documents, so each keeps its
      // own reading place (`note|book|code|view`); switching the view must not
      // drop the reader at the top of the other projection.
      const noteScrollKey = scrollMemoryKey('note', bookId, code, view)
      const mounted = useRef(true)
      // The live preview's own clock: first request, last request, last cards
      // key, measured bytes and the one-way pause flag (the N2c panel's shape).
      const previewClock = useRef({ startedAt: 0, lastAt: 0, lastKey: '', bytes: 0, paused: false, inFlight: false })
      const generation = useRef(0)
      const dark = useThemeDark()

      // A companion can write a block through the validated notebook route
      // (for example an illustration inserted from its own panel). There is no
      // workbench action to bump the page cache for it, so the companion
      // announces the chapter and this open note page re-reads the projection.
      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        const onChanged = event => {
          const detail = event !== null && typeof event === 'object' ? event.detail : null
          if (detail === null || typeof detail !== 'object') return
          if (detail.bookId !== bookId || detail.code !== code) return
          forgetNoteHtml(bookId, code)
          setNotebookRevision(value => value + 1)
        }
        window.addEventListener(NOTEBOOK_CHANGED_EVENT, onChanged)
        return () => window.removeEventListener(NOTEBOOK_CHANGED_EVENT, onChanged)
      }, [bookId, code])

      // The illustration add-on came or went while this page stayed mounted:
      // its buttons are part of the cached Host page, so drop that page and
      // read the current projection again (the toolbar entry uses the same
      // prop). A fresh mount also lands here and drops a page cached under the
      // previous add-on state.
      useEffect(() => {
        if (syncNoteHtmlFigureAddon(figureAddon)) setNotebookRevision(value => value + 1)
      }, [figureAddon, bookId, code])

      /**
       * The frame's ref callback: a stable function, so React does not detach
       * and re-attach the iframe on every repaint (the stage ticks once a
       * second while a task runs). Unmounting the frame unregisters it from the
       * N6b-3 bridge at once, so a message is never posted into a dead window.
       * @param {object|null} node - the iframe, or null when it unmounts.
       * @returns {void}
       */
      const attachFrame = useCallback(node => {
        frame.current = node
        if (node !== null && node !== undefined) return
        if (frameOff.current === null) return
        frameOff.current()
        frameOff.current = null
      }, [])

      /**
       * Tell the saved note page whether it owns the whole column and which
       * host controls are live. The page's own top bar shows 全部/节选, 本章图库
       * and 生成过程 only in that full-column state.
       * @param {*} win - the note iframe's contentWindow.
       * @returns {void}
       */
      const postReaderHost = win => {
        if (win === null || win === undefined || typeof win.postMessage !== 'function') return
        try {
          win.postMessage({
            type: 'pdfdesk:note-host',
            // "full" now means the note page owns its chrome (both the full
            // column and an integrated split pane); compact remains the old
            // host-chrome fallback.
            full: integrated === true,
            layout: fullColumn ? 'column' : 'pane',
            figureAddon,
            processReady: task !== null && task !== undefined
              && task.process !== null && task.process !== undefined && typeof task.process === 'object',
            manage: typeof hostManage === 'object' && hostManage !== null ? hostManage : null,
          }, '*')
        } catch {
          // The frame went away while its state was being posted.
        }
      }

      /**
       * Register the loaded page with the bridge and deliver the focus request
       * that arrived while it was still loading.
       *
       * The remembered scroll position goes first: registering may post a
       * pending `focus-address` for a card the reader just clicked, and the
       * explicit jump has to be the later message so it wins.
       * @returns {void}
       */
      const bindFrame = () => {
        const node = frame.current
        const win = node === null || node === undefined ? null : node.contentWindow
        if (win === null || win === undefined) return
        if (frameOff.current !== null) frameOff.current()
        restoreScrollPosition(win, noteScrollKey)
        frameOff.current = registerAddressFrame(win, { kind: 'note', bookId, code })
        postReaderHost(win)
        postTaskState(win)
        const place = readNoteReaderPlace(bookId, code)
        if (place !== null) {
          try {
            win.postMessage({ type: 'pdfdesk:note-place-restore', state: place }, '*')
          } catch {
            // A frame that went away before its place could be restored.
          }
        }
      }

      // A stage that switches chapter without unmounting (the tab key usually
      // remounts it) must not stay registered under the old chapter.
      useEffect(() => () => {
        if (frameOff.current === null) return
        frameOff.current()
        frameOff.current = null
      }, [bookId, code])

      // A page selection belongs to the document that reported it: switching
      // the projection, the chapter or the loaded page drops it, so an old
      // passage can never be quoted into the next document's chapter.
      useEffect(() => {
        setQuotePick(null)
      }, [bookId, code, view, page.html, preview.html])

      /**
       * The one「引用」action for a selection reported by this note page: now —
       * not when the words were selected — the passage becomes the same generic
       * chip a 疑问 writes, in this chapter's 答疑 draft. Nothing is sent, no
       * conversation is switched and no session is created.
       * @returns {void}
       */
      const pickQuote = () => {
        const pick = quotePick
        setQuotePick(null)
        if (pick === null) return
        addQuoteToChat(bookId, code, pick)
      }

      // N6b-3: the note page reports a clicked card to its own parent. Only
      // this frame's messages count; the address is handed to the workspace,
      // which decides whether an exercise page is open in the other pane.
      useEffect(() => {
        if (typeof window === 'undefined') return undefined
        const onMessage = event => {
          const node = frame.current
          const win = node === null || node === undefined ? null : node.contentWindow
          if (win === null || win === undefined) return
          const message = event.data
          if (message !== null && typeof message === 'object' && event.source === win) {
            if (message.type === 'pdfdesk:note-place') {
              rememberNoteReaderPlace(bookId, code, message.state)
              return
            }
            if (message.type === 'pdfdesk:note-view'
              && (message.view === 'full' || message.view === 'polished')) {
              setView(message.view)
              return
            }
          }
          // The reader's place in this page, reported by the page itself: the
          // sandbox has no same-origin, so this number is the only way the stage
          // can hand it back to a rebuilt frame.
          const top = readScrollMessage(event, win)
          if (top !== null) {
            rememberScrollPosition(noteScrollKey, top)
            return
          }
          // A finished text selection is not a click: it only offers the「引用」
          // button, and the chip is written when that button is pressed.
          const picked = readSelectionMessage(event, win)
          if (picked !== null) {
            setQuotePick(picked)
            return
          }
          const address = readOpenAddress(event, win)
          if (address === '') return
          if (typeof props.onOpenAddress !== 'function') return
          props.onOpenAddress(address, 'note', bookId, code)
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
      }, [bookId, code, noteScrollKey, props.onOpenAddress])

      // C (2026-12-19): the find row lives inside the note page's opaque
      // sandbox, so a focused note stage only hands Ctrl/Cmd+F over to it. The
      // page owns the shortcut from there (it prevents the browser's own find).
      // An editable control here, another pane, an already-handled key and an
      // unfocused pane keep the native shortcut.
      useEffect(() => {
        if (!focused || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined
        const onNoteFind = event => {
          if (event === null || event === undefined || event.defaultPrevented === true) return
          if (!(event.ctrlKey === true || event.metaKey === true) || event.altKey === true || event.shiftKey === true) return
          if (typeof event.key !== 'string' || event.key.toLowerCase() !== 'f') return
          const node = frame.current
          const win = node === null || node === undefined ? null : node.contentWindow
          if (win === null || win === undefined) return
          const target = event.target !== null && event.target !== undefined && typeof event.target.closest === 'function'
            ? event.target
            : null
          if (target !== null && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null) return
          const active = document.activeElement
          const scope = typeof node.closest === 'function' ? node.closest('[data-pane], .md-reader-area') : null
          const bodyHasFocus = active === null || active === undefined || active === document.body || active === document.documentElement
          const paneHasFocus = active === node || (scope !== null && scope !== undefined && scope.contains(active))
          if (!bodyHasFocus && !paneHasFocus) return
          event.preventDefault()
          if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation()
          // Focus the iframe element first: the standard way to hand keyboard
          // focus to a frame from its parent. A sandboxed frame that was never
          // clicked otherwise ignores focus() calls made inside it.
          try { if (typeof node.focus === 'function') node.focus() } catch { /* the frame went away */ }
          try { win.focus() } catch { /* the frame went away */ }
          try { win.postMessage({ type: 'pdfdesk:note-find', action: 'open' }, '*') } catch { /* the frame went away */ }
        }
        document.addEventListener('keydown', onNoteFind, true)
        return () => document.removeEventListener('keydown', onNoteFind, true)
      }, [focused])

      useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
      }, [])

      // Elapsed time and the throttled preview both need a repaint even while
      // the poll is waiting on the Host; one second is the poll cadence too.
      useEffect(() => {
        const timer = setInterval(() => setClock(value => value + 1), 1000)
        return () => clearInterval(timer)
      }, [])

      // The entry starts the task outside this component, so the store is the
      // hand-over. A notification only says "something changed"; the stage
      // re-reads its own chapter and ignores every other key.
      useEffect(() => {
        const key = noteTaskKey(bookId, code)
        const sync = () => setRecord(getNoteTask(bookId, code))
        sync()
        return subscribeNoteTask(changed => {
          if (changed === key) sync()
        })
      }, [bookId, code])

      // The 404 path below keeps the record (the saved notes are the result),
      // so only the surface switches: a run the Host no longer knows is shown
      // as the saved page with an interruption line, never as a lost result.
      const mode = interrupted === null ? noteStageMode(record) : 'saved'
      const taskId = record !== null && record !== undefined && typeof record.taskId === 'string' ? record.taskId : ''
      const status = noteStageStatus(record, task)
      // The saved note page's own reader shell (cover + 按节/连读 + 生成卡) can
      // carry the host controls itself. Only then does the iframe take the
      // whole stage; every other page (live preview, fixed empty page, a read
      // still loading or failed) keeps the existing host bar/footer fallback.
      const readerShell = page.state === 'ready' && typeof page.html === 'string'
        && page.html.includes('data-pdfdesk-reader')
      const integrated = (readerShell || (hadShell && page.state === 'loading'))
        && (mode === 'saved' || mode === 'task')
      useEffect(() => {
        if (readerShell) setHadShell(true)
        else if (page.state === 'failed') setHadShell(false)
      }, [readerShell, page.state])
      useEffect(() => {
        setHadShell(false)
      }, [bookId, code])
      const fillSettled = active
        && (mode === 'saved' || status === 'done' || status === 'failed' || status === 'cancelled')
      const fillEmptyReady = useNoteFillEmptyReady(bookId, code, notebookRevision, fillSettled)

      useEffect(() => {
        setProcessOpen(false)
      }, [bookId, code])

      // Whether there is anything for 「重建」 to replace. Read once per chapter
      // (and again after any notebook change); a failed read leaves the button
      // in place, because a broken read cannot prove the chapter is empty.
      useEffect(() => {
        if (!active || mode !== 'saved') return undefined
        let cancelled = false
        void readNoteNotebook(bookId, code).then(notebook => {
          if (cancelled || !mounted.current) return
          setHasCards(noteNotebookHasCards(notebook))
        }, () => {
          if (cancelled || !mounted.current) return
          setHasCards(true)
        })
        return () => { cancelled = true }
      }, [bookId, code, active, mode, notebookRevision])

      // A different task starts a fresh poll and drops the previous job's cards,
      // preview time limits and log. The generation token makes a late preview
      // answer unable to paint over the new task.
      useEffect(() => {
        generation.current += 1
        setTask(null)
        setPollFailure(null)
        setInterrupted(null)
        setPreview({ html: '', loading: false, paused: false, reason: '' })
        previewClock.current = { startedAt: 0, lastAt: 0, lastKey: '', bytes: 0, paused: false, inFlight: false }
        setSummary({ text: '', state: 'idle', cards: 0, code: '' })
      }, [taskId])

      // Poll the task the store handed over. Done and failed stop the loop; the
      // cleanup is also the unmount path, so no timer or state write outlives
      // the lit tab.
      useEffect(() => {
        if (taskId === '') return undefined
        let cancelled = false
        let timer = null
        const poll = async () => {
          if (cancelled) return
          try {
            const next = await listNoteTask(taskId)
            if (cancelled || !mounted.current) return
            // The user's stop landed: the Host ended the turn, archived the
            // branch and freed the chapter. The tab goes back to idle (the
            // saved page plus an enabled 「生成本章笔记」) and forgets the job so
            // the footer starts a new POST instead of joining the dead one.
            if (noteTaskStatus(next) === 'cancelled') {
              // A stopped run with accepted cards is a resumable draft, not a
              // dead job: keep the record so the process window can offer
              // 「继续已有草稿」. Only an empty stop returns to idle at once.
              if (next.draft?.resumable === true && Number(next.draft.count) > 0) {
                setTask(next)
                setPollFailure(null)
                return
              }
              forgetNoteTask(bookId, code)
              clearNoteTask(bookId, code)
              setTask(null)
              setPollFailure(null)
              return
            }
            setTask(next)
            const delay = noteTaskNextDelay(next)
            if (delay > 0) timer = setTimeout(() => { void poll() }, delay)
          } catch (reason) {
            if (cancelled || !mounted.current) return
            // A 404 means the Host tried its support log and found nothing:
            // this run really was interrupted (a Host restart before it ended).
            // Keep the store record — the saved notes are the durable result —
            // drop only the adapter's dead job so the next start POSTs again,
            // and put the saved page under the interruption line.
            if (reason !== null && reason !== undefined && reason.code === 'unknown-task') {
              setInterrupted(noteTaskError(reason))
              forgetNoteTask(bookId, code)
              setTask(null)
              return
            }
            setPollFailure(noteTaskError(reason))
          }
        }
        void poll()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
        }
      }, [taskId])

      // One projection at a time, exactly like the floating panel: a slow answer
      // for the view the user left cannot replace the one now on screen. A
      // running whole-column task keeps the saved page mounted underneath and
      // only adds its inline state (sent below); a fresh mount mid-task still
      // needs this read. Only the idle saved mode clears to a loading line.
      useEffect(() => {
        if (!active) return undefined
        // Never replace the readable saved page with a mid-run projection:
        // the task's own done handler below re-reads once when it settles.
        if (mode === 'task' && page.state === 'ready') return undefined
        let cancelled = false
        if (mode === 'saved') setPage({ state: 'loading', html: '', error: '' })
        setBlocked('')
        void fetchNoteHtml(bookId, code, view).then(html => {
          if (cancelled || !mounted.current) return
          setPage({ state: 'ready', html, error: '' })
        }, reason => {
          if (cancelled || !mounted.current) return
          setPage({ state: 'failed', html: '', error: errorText(reason) })
        })
        return () => { cancelled = true }
      }, [bookId, code, view, active, mode, notebookRevision])

      const done = mode === 'task' && status === 'done'
      const skipped = done && task !== null ? noteSkippedOf(task) : []

      // The task just wrote the chapter's notebook: drop the page cached before
      // it started and read the official projection again, in whichever view is
      // showing. Switching 全部 / 节选 after done also lands here.
      useEffect(() => {
        if (!active || !done) return undefined
        let cancelled = false
        setPage({ state: 'loading', html: '', error: '' })
        forgetNoteHtml(bookId, code)
        void fetchNoteHtml(bookId, code, view).then(html => {
          if (cancelled || !mounted.current) return
          setPage({ state: 'ready', html, error: '' })
        }, reason => {
          if (cancelled || !mounted.current) return
          setPage({ state: 'failed', html: '', error: errorText(reason) })
        })
        return () => { cancelled = true }
      }, [bookId, code, view, active, done, notebookRevision])

      // The live preview: only new cards, at most once a second, until the 8 s
      // window or the 200 KB cap says stop. The decision itself is pure and
      // tested in `test/note-task-client.test.mjs`; this effect performs it.
      useEffect(() => {
        if (mode !== 'task' || task === null) return
        const state = noteTaskStatus(task)
        if (state !== 'waiting' && state !== 'running') return
        const cards = Array.isArray(task.cards) ? task.cards : []
        const clockState = previewClock.current
        if (clockState.paused || clockState.inFlight) return
        const now = Date.now()
        const key = notePreviewKey(cards)
        const bytes = notePreviewBytes(cards)
        const decision = notePreviewDecision({
          cards,
          key,
          lastKey: clockState.lastKey,
          lastAt: clockState.lastAt,
          startedAt: clockState.startedAt,
          bytes,
          now,
          finished: false,
        })
        if (decision.action === 'stop') {
          clockState.paused = true
          setPreview(previous => ({ ...previous, paused: true, reason: decision.reason }))
          return
        }
        if (decision.action !== 'request') return
        clockState.inFlight = true
        if (clockState.startedAt === 0) clockState.startedAt = now
        setPreview(previous => ({ ...previous, loading: true }))
        const token = generation.current
        postNotePreview(bookId, code, cards).then(html => {
          if (generation.current !== token) return
          clockState.inFlight = false
          if (!mounted.current) return
          clockState.lastAt = Date.now()
          clockState.lastKey = key
          clockState.bytes = bytes
          setPreview({ html, loading: false, paused: false, reason: '' })
        }, () => {
          if (generation.current !== token) return
          clockState.inFlight = false
          if (!mounted.current) return
          clockState.paused = true
          setPreview(previous => ({ ...previous, loading: false, paused: true, reason: 'preview-failed' }))
        })
      }, [task, bookId, code, clock, mode])

      // 「使用总结」: the log's additive `summary` field, read once the task has
      // ended. The Host writes the log after it asks the model for the summary
      // (up to 20 s), so a missing log is retried for a bounded window; an old
      // or summary-less log settles as 「本次没有总结」 at once.
      useEffect(() => {
        if (taskId === '' || (status !== 'done' && status !== 'failed')) return undefined
        let cancelled = false
        let timer = null
        let tries = 0
        const read = () => {
          listNoteTask(taskId, { log: true }).then(full => {
            if (cancelled || !mounted.current) return
            const log = full !== null && full !== undefined && typeof full === 'object' ? full.log : null
            if (log === null || log === undefined) {
              if (tries < NOTE_USAGE_RETRIES) {
                tries += 1
                timer = setTimeout(read, NOTE_USAGE_RETRY_MS)
              } else {
                setSummary({ text: '', state: 'empty', cards: 0, code: '' })
              }
              return
            }
            // `summaryError` is the Host's own record of a failed summary
            // turn: it must read as a failure, not as 「本次没有总结」.
            const usage = noteUsageOf(log)
            // A restored task carries no preview cards (the log stores no card
            // body), so its logged count stands in for the array length.
            const stats = typeof log === 'object' && log.cards !== null && typeof log.cards === 'object'
              ? log.cards
              : null
            const accepted = stats === null ? 0 : Number(stats.accepted)
            const parsed = stats === null ? 0 : Number(stats.parsed)
            const cards = Number.isFinite(accepted) && accepted > 0
              ? Math.round(accepted)
              : (Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0)
            setSummary({
              text: usage.text,
              // 2026-12-14 (片 E): the Host writes a computed summary on every
              // finished generation, so a failed model paragraph must never hide
              // it — the sentence is shown and the code only rides along.
              state: usage.text !== '' ? 'ready' : (usage.error !== null ? 'error' : 'empty'),
              cards,
              code: usage.error !== null ? usage.error.code : '',
            })
          }, () => {
            if (cancelled || !mounted.current) return
            setSummary({ text: '', state: 'failed', cards: 0, code: '' })
          })
        }
        setSummary({ text: '', state: 'loading', cards: 0, code: '' })
        read()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
        }
      }, [taskId, status])

      const cards = task !== null && Array.isArray(task.cards) ? task.cards : []
      // A live task knows its cards; a task restored from its log keeps only
      // the logged count, which the summary read above puts here.
      const cardCount = cards.length > 0 ? cards.length : summary.cards
      const seconds = noteTaskElapsed(task, Date.now())
      const taskFailure = pollFailure !== null
        ? pollFailure
        : (status === 'failed' ? noteTaskError(task === null || task === undefined ? null : task.error) : null)
      const failure = mode === 'task'
        ? taskFailure
        : (record !== null && record !== undefined && record.error !== null && record.error !== undefined
          ? record.error
          : interrupted)
      const showMeta = mode === 'task' && taskFailure === null && (seconds > 0 || cardCount > 0)
      const progress = noteProgressOf(task)
      // No complete card exists yet: the tab would have an empty middle, which
      // is exactly what a 120-second generation must not look like. The zone
      // also covers 「正在提交」, where there is no task record to poll yet.
      const showProgress = mode === 'task' && taskFailure === null && cards.length === 0
        && (status === 'starting' || status === 'waiting' || status === 'running')
      const progressLine = noteProgressText(progress, seconds)
      const printable = page.state === 'ready' && (mode === 'saved' || done)
      // Regeneration is a new POST: only after the current job settled (or when
      // no task exists), never beside a running one.
      const canRestart = mode === 'saved' || status === 'done' || status === 'failed' || status === 'cancelled'
      // The stop entry exists exactly while a job can still be stopped. The
      // shared button owns 「正在停止…」; the tab owns what a failure means, and
      // reads `not-running` as "already over" instead of a stop failure.
      const canStop = mode === 'task' && taskId !== '' && (status === 'waiting' || status === 'running')
      // The same "a job owns this chapter" rule the footer and the page menu use.
      const live = canStop || (mode === 'task' && status === 'starting')
      const stop = () => cancelNoteTask(taskId)
      const stopFailed = reason => {
        if (reason !== null && reason !== undefined && reason.code === 'not-running') {
          forgetNoteTask(bookId, code)
          clearNoteTask(bookId, code)
          setTask(null)
          setPollFailure(null)
          return
        }
        setPollFailure(noteTaskError(reason))
      }

      let statusText = ''
      if (mode === 'task') {
        if (failure !== null || status === 'failed') statusText = format('noteFailed')
        else if (status === 'done') statusText = format('noteDone')
        else if (status === 'cancelled') statusText = format('noteStopped')
        else if (status === 'running') statusText = format('noteRunning')
        else if (status === 'waiting') statusText = format('noteWaiting')
        else statusText = format('noteStarting')
      }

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

      // A failed note-html read is not a failed generation: asking the Host for
      // the projection again is the retry, not starting a model run. The host
      // page's own fallback shows this button; integrated pages never reach it.
      const reloadPage = () => {
        forgetNoteHtml(bookId, code)
        setPage({ state: 'loading', html: '', error: '' })
        setBlocked('')
        setNotebookRevision(value => value + 1)
      }

      // A finished task and the saved mode both show the Host's official page;
      // a running one shows the accumulated cards instead.
      let content = null
      if (mode === 'saved' && hasCards === false && notePrefix.status?.prefix !== 'ready') {
        content = h(NotePreparation, { prefix: notePrefix })
      } else if (mode === 'saved' || done || (mode === 'task' && page.state === 'ready')) {
        if (page.state === 'loading') {
          content = h('p', {
            className: 'md-shelf-sub',
            role: 'status',
            style: integrated ? { margin: 0, padding: '24px', textAlign: 'center' } : undefined,
          }, format('noteViewLoading'))
        } else if (page.state === 'failed') {
          content = h('div', { className: 'md-note-stage-failed', style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h('p', { className: 'md-alert-text', role: 'alert', style: { margin: 0 } }, format('noteViewFailed', { message: page.error })),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-note-view-reload', onClick: reloadPage,
            }, format('noteRetry')))
        } else {
          content = h(NoteViewFrame, {
            html: page.html,
            title: `${format('noteViewTitle')} · ${noteViewLabel(view)}`,
            // The bridge registers the page once it loaded; the ref callback
            // unregisters it the moment the frame leaves the stage (switching
            // to the live preview, closing the tab, changing chapter).
            frameRef: attachFrame,
            onLoad: bindFrame,
            // The page's own「引用」分界: a selection is reported by the page and
            // this stage only turns the click into a chip.
            onQuote: quotePick === null ? undefined : pickQuote,
            fill: fill || fullColumn || integrated,
            dark,
          })
        }
      } else if (showProgress) {
        content = h(NoteStageProgress, {
          title: statusText,
          line: progressLine,
          live: progress !== null,
        })
      } else if (preview.html !== '') {
        content = h(NoteViewFrame, {
          html: preview.html,
          title: format('notePreviewTitle'),
          // The live preview is a note page too: the same registration keeps
          // a card click (and a focus request) working while a task is open.
          frameRef: attachFrame,
          onLoad: bindFrame,
          onQuote: quotePick === null ? undefined : pickQuote,
          fill: fill || fullColumn || integrated,
          dark,
        })
      } else if (preview.paused) {
        content = h('p', {
          style: STAGE_META_STYLE,
          role: 'status',
          'data-note-preview': 'paused',
        }, notePreviewPauseText(preview.reason))
      } else if (preview.loading || cards.length > 0) {
        content = h('p', { style: STAGE_META_STYLE, role: 'status' }, format('notePreviewLoading'))
      }

      const retry = () => {
        setActionError('')
        // A retry must not join the old failed Host job: drop both the store
        // record and the adapter's single-flight entry, then start again.
        // A *start* that failed is retried as the same request (whole chapter or
        // the section it asked for), because that is what the reader tried to
        // do; re-evaluating "does this chapter have cards" there would quietly
        // turn the retry into a no-op and erase the failure line with it
        // (2026-12-13).
        const failedStart = record !== null && record !== undefined
          && record.error !== null && record.error !== undefined
          && (typeof record.taskId !== 'string' || record.taskId === '')
        const startedSection = record !== null && record !== undefined && typeof record.section === 'string'
          ? record.section.trim()
          : ''
        clearNoteTask(bookId, code)
        forgetNoteTask(bookId, code)
        setTask(null)
        setPollFailure(null)
        setInterrupted(null)
        setPreview({ html: '', loading: false, paused: false, reason: '' })
        previewClock.current = { startedAt: 0, lastAt: 0, lastKey: '', bytes: 0, paused: false, inFlight: false }
        // 2026-12-13: two retries re-issue a request instead of re-deciding one.
        // A failed *start* (`taskId === ''` with an error) and a failed *run*
        // (`mode === 'task'`) both mean the reader already asked for this
        // generation, so the same scope — this section, or the whole chapter —
        // is what gets retried. Anything else would drop the failure line and
        // quietly do nothing on an unwritten chapter.
        if (failedStart || mode !== 'saved') {
          void startNoteTaskFor(bookId, code, startedSection === '' ? undefined : { section: startedSection })
            .catch(() => {})
          return
        }
        // The saved stage is the chapter's skeleton. 重建 there must not turn
        // into a whole-chapter model run with nothing to replace, so it reads
        // the notebook first: no card re-reads the page (the skeleton stays) and
        // posts nothing, a card keeps the old regeneration.
        const reread = () => {
          forgetNoteHtml(bookId, code)
          setNotebookRevision(value => value + 1)
        }
        void startNoteTaskIfWritten(bookId, code).then(taskId => {
          if (taskId === '') reread()
        }, () => {
          // A read that failed cannot prove the notebook is empty: the page
          // itself reports the failure, and no model run may start on a guess.
          reread()
        })
      }

      // 片 G (2026-12-14): 「补齐缺的」 re-runs the same section for exactly the
      // addresses the Host's coverage report named. The new start is tracked by
      // the shared note-task adapter like any other, so nothing here polls it.
      const fillCoverage = () => {
        if (filling) return
        setFilling(true)
        setActionError('')
        void noteCoverageFill(bookId, code, task, {})
          .then(id => {
            const next = id === '' ? null : getNoteTask(bookId, code)
            if (next !== null && next !== undefined) setRecord(next)
          }, reason => {
            const text = errorText(reason)
            setBlocked(text)
            setActionError(text)
          })
          .then(() => { setFilling(false) }, () => { setFilling(false) })
      }

      // The two notebook-level manage verbs the HTML menu can ask for. They
      // stay the same `POST notebook` read-merge-write the footer circles use;
      // the menu only moves the trigger inside the page. A success forgets the
      // cached projection and re-reads the official page in the current view.
      const runNotebookAction = (serverAction, busyName) => {
        if (actionBusy !== '' || live) return Promise.resolve()
        setActionBusy(busyName)
        setActionError('')
        return Promise.resolve()
          .then(() => request('POST', 'notebook', { action: serverAction, book: bookId, code }, NOTE_MANAGE_TIMEOUT_MS))
          .then(() => {
            setActionBusy('')
            setActionError('')
            forgetNoteHtml(bookId, code)
            setNotebookRevision(value => value + 1)
          }, reason => {
            setActionBusy('')
            setActionError(errorText(reason))
          })
      }

      // Clear this tab's old poll before starting another range from the same
      // notebook footer (fill-empty or a draft continuation). The new start is
      // tracked by the shared adapter; a start failure keeps the error line.
      const startAnother = options => {
        clearNoteTask(bookId, code)
        forgetNoteTask(bookId, code)
        setTask(null)
        setPollFailure(null)
        setInterrupted(null)
        setFilling(false)
        setPreview({ html: '', loading: false, paused: false, reason: '' })
        previewClock.current = { startedAt: 0, lastAt: 0, lastKey: '', bytes: 0, paused: false, inFlight: false }
        setSummary({ text: '', state: 'idle', cards: 0, code: '' })
        return startNoteTaskFor(bookId, code, options).catch(reason => {
          if (mounted.current) setPollFailure(noteTaskError(reason))
          throw reason
        })
      }
      // A failed/cancelled Host task keeps its accepted cards as a resumable
      // draft. Continue is a new start carrying the same range plus the prior
      // task id; the Host revalidates every draft card before asking the model
      // for what is still missing.
      const resumeDraft = failedTask => {
        const priorId = failedTask !== null && failedTask !== undefined && typeof failedTask.id === 'string'
          ? failedTask.id : ''
        if (priorId === '') return Promise.resolve()
        const options = { resumeFrom: priorId }
        if (failedTask.scope === 'section' && failedTask.section !== null && typeof failedTask.section === 'object'
          && typeof failedTask.section.id === 'string' && failedTask.section.id !== '') {
          options.section = failedTask.section.id
        }
        if (Array.isArray(failedTask.only) && failedTask.only.length > 0) options.only = failedTask.only
        return startAnother(options)
      }
      // Fill only cards with no guide-card yet across the whole chapter
      // (exercises excluded); existing cards, their content and order stay.
      const fillEmpty = () => {
        if (!fillEmptyReady) return Promise.resolve()
        setActionError('')
        setProcessOpen(true)
        return startAnother({ fillEmpty: true }).catch(() => {
          if (mounted.current) setProcessOpen(false)
        })
      }

      // A running task no longer replaces the page: its phase, target section
      // and bounded progress are sent to the HTML's own status surface. The
      // parent keeps the save/cancel/retry verbs; the page only asks for them.
      // A saved mode whose start failed (or whose job was interrupted) also
      // uses the same card: its failure line and retry now live in the page,
      // not in a host bar that integrated mode no longer draws.
      const savedFailure = mode === 'saved' && failure !== null ? failure : null
      const taskUi = mode === 'task'
        ? {
          state: status,
          scope: task !== null && task !== undefined && task.scope === 'section' ? 'section' : 'full',
          sectionId: task !== null && task !== undefined && task.scope === 'section'
            && task.section !== null && task.section !== undefined && typeof task.section.id === 'string'
            ? task.section.id : '',
          sectionTitle: task !== null && task !== undefined && task.scope === 'section'
            && task.section !== null && task.section !== undefined && typeof task.section.title === 'string'
            ? task.section.title : '',
          sectionNumber: task !== null && task !== undefined && task.scope === 'section'
            && task.section !== null && task.section !== undefined && typeof task.section.number === 'string'
            ? task.section.number : '',
          elapsed: seconds,
          progress,
          message: taskFailure === null ? '' : noteTaskFailureText(taskFailure),
          canStop,
          canRetry: status === 'failed' || status === 'cancelled' || pollFailure !== null,
          resumable: task !== null && task !== undefined && task.draft !== null
            && task.draft !== undefined && task.draft.resumable === true,
          draftCount: task !== null && task !== undefined && task.draft !== null
            && task.draft !== undefined && Number.isFinite(Number(task.draft.count)) ? Number(task.draft.count) : 0,
          processReady: task !== null && task !== undefined
            && task.process !== null && task.process !== undefined && typeof task.process === 'object',
        }
        : (savedFailure === null ? null : {
          state: 'failed',
          scope: 'full',
          sectionId: '',
          sectionTitle: '',
          sectionNumber: '',
          elapsed: 0,
          progress: null,
          message: noteTaskFailureText(savedFailure),
          canStop: false,
          canRetry: true,
          resumable: false,
          draftCount: 0,
          processReady: false,
        })
      const taskUiKey = JSON.stringify(taskUi)
      const postTaskState = win => {
        if (win === null || win === undefined || typeof win.postMessage !== 'function') return
        try { win.postMessage({ type: 'pdfdesk:note-task', task: taskUi }, '*') } catch {}
      }
      useEffect(() => {
        const node = frame.current
        postTaskState(node === null || node === undefined ? null : node.contentWindow)
      }, [taskUiKey, page.html, preview.html])

      const coverage = done ? noteCoverageOf(task) : null
      const coverageMissing = coverage !== null && coverage.missing.length > 0 ? coverage : null
      const skippedText = skipped.length === 0
        ? ''
        : [format('noteSkippedCards', { n: skipped.length }), ...skipped.slice(0, 3).map(item => item.address)].join(' · ')
      const processReady = task !== null && task !== undefined
        && task.process !== null && task.process !== undefined && typeof task.process === 'object'
      // Everything the note page's own menu needs to draw disabled states,
      // notices and the usage fold. The same values gate the host fallback
      // footer above, so the two surfaces cannot disagree about what is live.
      const hostManage = {
        hasCards,
        fillEmptyReady,
        canRestart,
        live,
        busy: actionBusy,
        error: actionError,
        filling,
        coverage: coverageMissing === null
          ? null
          : { missing: coverageMissing.missing.length, text: noteCoverageText(coverageMissing) },
        usage: summary.state === 'idle' ? null : { state: summary.state, text: summary.text, code: summary.code },
        warningsText: skippedText,
      }
      const hostUiKey = JSON.stringify({
        full: integrated === true,
        layout: fullColumn ? 'column' : 'pane',
        figureAddon,
        processReady,
        manage: hostManage,
      })
      useEffect(() => {
        const node = frame.current
        postReaderHost(node === null || node === undefined ? null : node.contentWindow)
      }, [hostUiKey, page.html, preview.html])

      useEffect(() => {
        if (typeof window === 'undefined') return undefined
        const onMessage = event => {
          const node = frame.current
          const win = node === null || node === undefined ? null : node.contentWindow
          if (win === null || win === undefined || event.source !== win) return
          const data = event.data
          if (data === null || typeof data !== 'object') return
          if (data.type === 'pdfdesk:note-host-action') {
            const action = typeof data.action === 'string' ? data.action : ''
            if (action === 'gallery') {
              if (figureAddon) openFigureGallery(bookId, code)
              return
            }
            if (action === 'process') {
              if (processReady) setProcessOpen(true)
              return
            }
            if (action === 'organize') {
              void runNotebookAction('organize', 'organize')
              return
            }
            if (action === 'delete') {
              void runNotebookAction('reset-guide', 'delete')
              return
            }
            if (action === 'fill-empty') {
              if (!live && fillEmptyReady) void fillEmpty()
              return
            }
            if (action === 'rebuild') {
              if (!live && canRestart && hasCards !== false) retry()
              return
            }
            if (action === 'fill-coverage') {
              if (done && !filling) fillCoverage()
              return
            }
            if (action === 'summary-retry') {
              retry()
              return
            }
            return
          }
          if (data.type !== 'pdfdesk:note-task-action') return
          if (data.action === 'stop') {
            if (canStop) stop().catch(stopFailed)
            return
          }
          if (data.action === 'retry') {
            if (task !== null && task !== undefined && task.draft !== null && task.draft !== undefined
              && task.draft.resumable === true) {
              void resumeDraft(task).catch(() => {})
            } else {
              retry()
            }
          }
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
      })

      return h('div', {
        className: 'md-note-stage',
        'data-note-view': view,
        'data-note-task': mode === 'task' ? status : undefined,
        'data-fill': fill || fullColumn || integrated ? 'true' : undefined,
        'data-full-column': fullColumn && integrated ? 'true' : undefined,
        'data-integrated': integrated ? 'true' : undefined,
        style: integrated
          ? { ...STAGE_FILL_STYLE, gap: '0px', padding: '0px' }
          : (fill || fullColumn ? STAGE_FILL_STYLE : STAGE_STYLE),
      },
        integrated ? null : h('div', { className: 'md-note-stage-bar', style: STAGE_BAR_STYLE },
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
            }, noteViewLabel(item))),
            figureAddon
              ? h(FigureGalleryButton, { bookId, code })
              : null,
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-note-process-open',
              'aria-haspopup': 'dialog',
              'aria-expanded': processOpen ? 'true' : 'false',
              disabled: !(task !== null && task.process !== null && typeof task.process === 'object'),
              onClick: () => setProcessOpen(true),
            }, format('noteProcessTitle'))),
          h('span', { style: { flex: '1 1 auto' } }),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-note-stage-print',
            disabled: !printable,
            onClick: print,
          }, format('printAction'))),
        h('div', {
          className: 'md-note-stage-body',
          style: integrated ? { ...STAGE_BODY_STYLE, overflowY: 'hidden' } : STAGE_BODY_STYLE,
        },
          // The progress zone carries the big state line itself; a second copy
          // above it would repeat the same sentence twice.
          !integrated && mode === 'task' && !showProgress
            ? h('div', { className: 'md-note-stage-status', style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
              h('p', { style: STAGE_STATUS_STYLE, role: 'status', 'aria-live': 'polite' }, statusText),
              showMeta
                ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '12px' } },
                  seconds > 0 ? h('span', { style: STAGE_META_STYLE }, format('noteElapsed', { s: seconds })) : null,
                  cardCount > 0 ? h('span', { style: STAGE_META_STYLE }, format('noteCards', { n: cardCount })) : null
                )
                : null)
            : null,
          !integrated && skipped.length > 0 ? h(NoteStageWarnings, { warnings: task.warnings }) : null,
          !integrated && failure !== null
            ? h('div', { style: STAGE_FAILURE_STYLE },
              h('p', { style: { ...STAGE_META_STYLE, ...STAGE_DANGER_STYLE }, role: 'alert' },
                noteTaskFailureText(failure)),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-note-stage-retry',
                onClick: retry,
              }, format('noteRetry')))
            : null,
          content,
          integrated || blocked === '' ? null : h('p', { className: 'md-alert-text', role: 'alert' }, blocked)),
        integrated ? null : h(NoteCoverageLine, {
          task: done ? task : null,
          filling,
          onFill: fillCoverage,
        }),
        integrated ? null : h(NoteUsageSummary, {
          state: summary.state,
          text: summary.text,
          code: summary.code,
          onRetry: retry,
        }),
        integrated ? null : h('div', { className: 'md-settings-actions md-note-stage-footer', style: STAGE_FOOTER_STYLE },
          canStop ? h(NoteTaskStopButton, { onStop: stop, onError: stopFailed }) : null,
          h(NoteNotebookActions, {
            bookId,
            code,
            // The only rule this prop carries: a chapter with no card has
            // nothing to rebuild, so the circle is not rendered at all (the
            // page's own 「生成本节」 buttons are how it gets written).
            hasCards,
            fillEmptyReady,
            onFillEmpty: fillEmpty,
            live,
            canRebuild: canRestart,
            onRebuild: retry,
            onChanged: () => {
              // 整理/删除 rewrote the notebook: drop the cached projection and
              // read the official page again in the view that is showing.
              forgetNoteHtml(bookId, code)
              setNotebookRevision(value => value + 1)
            },
          })),
        processOpen && task !== null
          ? h(NoteProcessDialog, {
            task,
            onResume: resumeDraft,
            onClose: () => setProcessOpen(false),
          })
          : null
      )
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
     * @param {{ bookId: string, code: string, open?: boolean, onToggle?: Function, review?: boolean, onToggleReview?: Function, zone?: boolean, onOpen?: Function, active?: boolean, reviewOpen?: boolean, onClose?: Function, figureAddon?: boolean }} props - the open chapter, the optional controlled state and whether the illustration add-on is available.
     * @returns {import('react').ReactElement} the entry.
     */
    function NoteViewButton(props) {
      const bookId = textOf(props.bookId)
      const code = textOf(props.code)
      const openTab = typeof props.onOpen === 'function' ? props.onOpen : null
      const onToggle = typeof props.onToggle === 'function' ? props.onToggle : null
      const controlled = onToggle !== null
      const [selfOpen, setSelfOpen] = useState(false)
      const open = controlled ? props.open === true : selfOpen
      const closeView = () => {
        if (!controlled) {
          setSelfOpen(false)
          return
        }
        if (typeof props.onClose === 'function') props.onClose()
        else if (onToggle !== null) onToggle()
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
        if (onToggle !== null) {
          onToggle()
          return
        }
        setSelfOpen(value => !value)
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
        openTab === null && open
          ? h(NoteViewPanel, {
            key: `${bookId}|${code}`,
            bookId,
            code,
            zone: props.zone === true,
            figureAddon: props.figureAddon === true,
            onClose: closeView,
          })
          : null
      )
    }

export {
  FigureGalleryButton,
  NOTE_VIEW_TIMEOUT_MS,
  NOTE_VIEWS,
  NoteStageProgress,
  NoteStageWarnings,
  NoteViewButton,
  NoteViewFrame,
  NoteViewPanel,
  NoteViewStage,
  clearNoteHtmlCache,
  fetchNoteHtml,
  forgetNoteHtml,
  figureGalleryDetail,
  noteHtmlKey,
  noteHtmlPath,
  notePreviewPauseText,
  noteProgressOf,
  noteProgressText,
  noteStageMode,
  noteStageStatus,
  openFigureGallery,
  syncNoteHtmlFigureAddon,
}
