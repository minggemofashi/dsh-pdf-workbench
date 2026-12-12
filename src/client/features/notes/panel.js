/**
 * The chapter-notes panel (N2c): the reader-bar entry, the running task's
 * status, the throttled live HTML preview and the Host log.
 *
 * It is a small absolute layer inside the reader pane rather than a third modal
 * system: the button opens it under the top bar, it keeps the `--pdf-*` tokens
 * (inline styles, because the stylesheet is not this feature's to change), and
 * it closes on Escape or its own ×. The head and the footer are fixed bands;
 * only the middle scrolls, so the log toggle never leaves the screen (boss
 * 2026-12-11 16:1x).
 *
 * All Host shapes live in `./task.js`; this file only renders state and decides
 * when to refresh the preview.
 * @module dsh-pdf-workbench/client/features/notes/panel
 */
import { KitButton } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { useThemeDark, withDocumentTheme } from '../../shared/theme.js'
import {
  cancelNoteTask,
  forgetNoteTask,
  listNoteTask,
  noteLogText,
  notePreviewBytes,
  notePreviewDecision,
  notePreviewKey,
  noteTaskElapsed,
  noteTaskError,
  noteTaskNextDelay,
  noteTaskStatus,
  postNotePreview,
  startNoteTask,
} from './task.js'
import { startNoteTaskFor } from './task-store.js'

    /**
     * The floating layer's chrome: tokens only, no new stylesheet rules. This is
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
      width: 'min(560px, calc(100% - 24px))',
      maxHeight: 'calc(100% - 72px)',
      // The panel is a flex column: only its body scrolls, so the head and the
      // footer (with the log toggle) stay visible at any content size.
      overflow: 'hidden',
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
     * The side toolbar's notes row anchors the same panel to a full-width zone
     * (`position: relative`), so `100%` is the whole toolbar width instead of a
     * narrow box. Its height is viewport-based: the zone is one row tall, so a
     * percentage max-height would resolve against that row and collapse the
     * panel.
     */
    const ZONE_PANEL_STYLE = {
      ...PANEL_STYLE,
      top: 'calc(100% + 4px)',
      left: '8px',
      right: 'auto',
      width: 'min(760px, calc(100% - 24px))',
      maxHeight: 'min(72vh, calc(100vh - 240px))',
    }

    /** The status line is the one piece of primary text in the panel. */
    const STATUS_STYLE = {
      margin: 0,
      fontSize: '14px',
      lineHeight: '1.6',
      color: 'var(--pdf-text, var(--dsw-alias-label-primary))',
    }

    /** Secondary lines (elapsed time, card count, preview hints). */
    const META_STYLE = {
      margin: 0,
      fontSize: '12px',
      lineHeight: '1.6',
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
    }

    /** The read-only Host log, truncated by `noteLogText`. */
    const LOG_STYLE = {
      margin: 0,
      // The log window below owns the scrolling and the height cap, so the
      // text itself is one uninterrupted block.
      overflow: 'visible',
      padding: '8px 12px',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: '12px',
      lineHeight: '1.5',
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
      background: 'var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1))',
      border: '1px solid var(--pdf-border, var(--dsw-alias-border-l2))',
      borderRadius: '6px',
    }

    /**
     * The panel's scrolling middle. The head and the footer are the fixed
     * bands around it; a long preview scrolls here instead of moving them.
     */
    const BODY_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
      flex: '1 1 auto',
      minHeight: 0,
      overflowY: 'auto',
      overflowX: 'hidden',
    }

    /**
     * The log window opens between the body and the footer (boss 2026-12-11
     * 16:1x): the toggle stays in the footer, and the log scrolls in its own
     * box, so neither a long log nor a long preview can push it out of reach.
     */
    const LOG_REGION_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      gap: '4px',
      flex: '0 1 auto',
      minHeight: 0,
      maxHeight: '240px',
      overflowY: 'auto',
    }

    /** The footer is the panel's one always-visible action row. */
    const FOOTER_STYLE = {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: '8px',
      flex: '0 0 auto',
      paddingTop: '8px',
      borderTop: '1px solid var(--pdf-hairline, var(--dsw-alias-border-l2))',
    }

    /** The error line keeps the danger colour and the retry button on one row. */
    const FAILURE_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      flexWrap: 'wrap',
    }

    /** Danger text without importing anything from the stylesheet. */
    const DANGER_STYLE = {
      margin: 0,
      color: 'var(--pdf-danger, var(--dsw-alias-state-error-primary))',
    }

    /** The iframe keeps the print frame's paper look and only changes height. */
    const FRAME_STYLE = {
      height: 'min(52vh, 520px)',
      minHeight: '200px',
      display: 'block',
    }

    /**
     * The self-contained preview page in its sandboxed frame. Exported so the
     * plain-Node test can render it and pin the sandbox/srcDoc pair.
     * `dark` is the shell's palette: the page is stamped with it before it
     * becomes `srcDoc`, and a caller that does not say gets the light page.
     * @param {{ html: string, title?: string, dark?: boolean }} props - the Host page, its title and the shell palette.
     * @returns {import('react').ReactElement} the frame.
     */
    function NotePreviewFrame(props) {
      return h('iframe', {
        className: 'md-print-frame md-note-task-preview',
        title: typeof props.title === 'string' && props.title !== '' ? props.title : format('notePreviewTitle'),
        srcDoc: withDocumentTheme(typeof props.html === 'string' ? props.html : '', props.dark === true),
        // The Host page may run its own formula renderer and open the print
        // dialog, but it must never share this origin: the same flags the HTML
        // tab uses, minus same-origin.
        sandbox: 'allow-scripts allow-modals',
        style: FRAME_STYLE,
      })
    }

    /** The copy for a paused preview, by reason. */
    function pauseText(reason) {
      if (reason === 'too-large') return format('notePreviewPausedSize')
      if (reason === 'time-limit') return format('notePreviewPausedTime')
      if (reason === 'preview-failed') return format('notePreviewPausedFailed')
      if (reason === 'task-failed') return format('notePreviewPausedTask')
      return format('notePreviewPaused')
    }

    /**
     * The copy for a task failure: known codes get their own sentence.
     * Shared with the notebook tab, which renders the same record's error.
     * @param {{ key: string, detail: string }|null} failure - `noteTaskError` output.
     * @returns {string} the sentence.
     */
    function noteTaskFailureText(failure) {
      if (failure === null || failure === undefined) return ''
      if (failure.key === 'noteErrorGeneric') {
        const detail = failure.detail === '' ? format('noteErrorUnknown') : failure.detail
        return format('noteErrorGeneric', { message: detail })
      }
      return format(failure.key)
    }

    /**
     * 「停止生成笔记」: the one secondary button that stops a live generation.
     *
     * Shared by the N2c panel and the notebook tab (`view.js` imports it), so
     * the two surfaces cannot drift. The button owns only its in-flight look —
     * 「正在停止…」 and `disabled` — because the container owns what stopping
     * means: it hands in `onStop` (the cancel request) and gets `onError` back
     * when that request fails, so it can show the existing error row and keep
     * the task state. Success is not reported here: the Host finishes the turn,
     * a later poll reports `cancelled` and the container leaves the live stage.
     * @param {{ onStop?: Function, onError?: Function, disabled?: boolean }} props - the request, its failure sink and the container's own disable rule.
     * @returns {import('react').ReactElement} the button.
     */
    function NoteTaskStopButton(props) {
      const [stopping, setStopping] = useState(false)
      const asked = useRef(false)
      const stop = () => {
        if (asked.current || typeof props.onStop !== 'function') return
        asked.current = true
        setStopping(true)
        Promise.resolve()
          .then(() => props.onStop())
          .catch(reason => {
            asked.current = false
            setStopping(false)
            if (typeof props.onError === 'function') props.onError(reason)
          })
      }
      return h(KitButton, {
        type: 'button',
        className: 'md-btn md-btn-small md-note-task-stop',
        disabled: stopping || props.disabled === true,
        onClick: stop,
      }, stopping ? format('notesTaskStopping') : format('notesTaskStop'))
    }

    /**
     * The running panel. Mounting it starts (or joins) the chapter's task;
     * unmounting stops its poll and preview timers. The task itself keeps going
     * on the Host — the panel never owns the notebook. `zone` is set by the side
     * toolbar's notes group: the panel then uses the full-width row geometry.
     * @param {{ bookId: string, code: string, onClose: Function, zone?: boolean }} props - the chapter, the close handler and the optional zone anchor.
     * @returns {import('react').ReactElement} the panel.
     */
    function NoteTaskPanel(props) {
      const bookId = typeof props.bookId === 'string' ? props.bookId : ''
      const code = typeof props.code === 'string' ? props.code : ''
      const close = typeof props.onClose === 'function' ? props.onClose : () => {}
      const [attempt, setAttempt] = useState(0)
      const [starting, setStarting] = useState(true)
      const [task, setTask] = useState(null)
      const [taskId, setTaskId] = useState('')
      const [error, setError] = useState(null)
      const [clock, setClock] = useState(0)
      const [preview, setPreview] = useState({ html: '', loading: false, paused: false, reason: '' })
      const [logOpen, setLogOpen] = useState(false)
      const [log, setLog] = useState({ text: '', truncated: false, busy: false, failed: false })
      // The preview's own clock: first request, last request, last cards key,
      // measured bytes and the one-way pause flag.
      const previewClock = useRef({ startedAt: 0, lastAt: 0, lastKey: '', bytes: 0, paused: false, inFlight: false })
      const generation = useRef(0)
      const mounted = useRef(true)
      const root = useRef(null)
      const dark = useThemeDark()

      // Elapsed time and the throttled preview both need a repaint even while
      // the poll is waiting on the Host; one second is the poll cadence too.
      useEffect(() => {
        const timer = setInterval(() => setClock(value => value + 1), 1000)
        return () => clearInterval(timer)
      }, [])

      useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
      }, [])

      useEffect(() => {
        const node = root.current
        if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
      }, [])

      // Start (or join) the task, then poll until it is done or failed. The
      // cleanup is the unmount path: no timer and no state write after close.
      useEffect(() => {
        let cancelled = false
        let timer = null
        let id = ''
        generation.current += 1
        setStarting(true)
        setTask(null)
        setTaskId('')
        setError(null)
        setPreview({ html: '', loading: false, paused: false, reason: '' })
        previewClock.current = { startedAt: 0, lastAt: 0, lastKey: '', bytes: 0, paused: false, inFlight: false }
        setLogOpen(false)
        setLog({ text: '', truncated: false, busy: false, failed: false })

        const poll = async () => {
          if (cancelled || id === '') return
          try {
            const next = await listNoteTask(id)
            if (cancelled) return
            // The user stopped this job: the Host has archived the branch and
            // freed the chapter, so the panel's reason to exist is gone. The
            // adapter forgets the job too, or the next open would rejoin it.
            if (noteTaskStatus(next) === 'cancelled') {
              forgetNoteTask(bookId, code)
              close()
              return
            }
            setStarting(false)
            setTask(next)
            const delay = noteTaskNextDelay(next)
            if (delay > 0) timer = setTimeout(() => { void poll() }, delay)
          } catch (reason) {
            if (cancelled) return
            setStarting(false)
            setError(noteTaskError(reason))
          }
        }

        const run = async () => {
          try {
            id = await startNoteTask(bookId, code)
            if (cancelled) return
            setTaskId(id)
            setStarting(false)
            await poll()
          } catch (reason) {
            if (cancelled) return
            setStarting(false)
            setError(noteTaskError(reason))
          }
        }

        void run()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
        }
      }, [bookId, code, attempt])

      // The preview refresh: only new cards, at most once a second, until the
      // 8 s window or the 200 KB cap says stop. The decision itself is pure and
      // tested in `test/note-task-client.test.mjs`; this effect just performs it.
      useEffect(() => {
        if (task === null) return
        const cards = Array.isArray(task.cards) ? task.cards : []
        const state = previewClock.current
        if (state.paused || state.inFlight) return
        const now = Date.now()
        const key = notePreviewKey(cards)
        const bytes = notePreviewBytes(cards)
        const status = noteTaskStatus(task)
        const decision = notePreviewDecision({
          cards,
          key,
          lastKey: state.lastKey,
          lastAt: state.lastAt,
          startedAt: state.startedAt,
          bytes,
          now,
          failed: status === 'failed',
          finished: status === 'done',
        })
        if (decision.action === 'stop') {
          state.paused = true
          setPreview(previous => ({ ...previous, paused: true, reason: decision.reason }))
          return
        }
        if (decision.action !== 'request') return
        state.inFlight = true
        if (state.startedAt === 0) state.startedAt = now
        setPreview(previous => ({ ...previous, loading: true }))
        const token = generation.current
        postNotePreview(bookId, code, cards).then(html => {
          if (generation.current !== token) return
          state.inFlight = false
          if (!mounted.current) return
          state.lastAt = Date.now()
          state.lastKey = key
          state.bytes = bytes
          setPreview({ html, loading: false, paused: false, reason: '' })
        }, () => {
          if (generation.current !== token) return
          state.inFlight = false
          if (!mounted.current) return
          state.paused = true
          setPreview(previous => ({ ...previous, loading: false, paused: true, reason: 'preview-failed' }))
        })
      }, [task, bookId, code, attempt, clock])

      // The log is read on open and refreshed when the task's state changes, so
      // a log opened while waiting does not stay stale once the task finishes.
      useEffect(() => {
        if (!logOpen || taskId === '') return undefined
        let cancelled = false
        setLog(previous => ({ ...previous, busy: true, failed: false }))
        listNoteTask(taskId, { log: true }).then(full => {
          if (cancelled || !mounted.current) return
          const cut = noteLogText(full !== null && full !== undefined && typeof full === 'object' ? full.log : '')
          setLog({ text: cut.text, truncated: cut.truncated, busy: false, failed: false })
        }, () => {
          if (cancelled || !mounted.current) return
          setLog(previous => ({ ...previous, busy: false, failed: true }))
        })
        return () => { cancelled = true }
      }, [logOpen, taskId, noteTaskStatus(task)])

      const state = noteTaskStatus(task)
      // The stop request and its failure. The button owns 「正在停止…」; a
      // `not-running` refusal only means the job ended between two polls, so
      // the panel leaves it and forgets the adapter's job instead of shouting.
      const canStop = !starting && taskId !== '' && (state === 'waiting' || state === 'running')
      const stop = () => cancelNoteTask(taskId)
      const stopFailed = reason => {
        if (reason !== null && reason !== undefined && reason.code === 'not-running') {
          forgetNoteTask(bookId, code)
          close()
          return
        }
        setError(noteTaskError(reason))
      }
      const cards = task !== null && Array.isArray(task.cards) ? task.cards : []
      const seconds = noteTaskElapsed(task, Date.now())
      const failure = error !== null ? error : (state === 'failed' ? noteTaskError(task.error) : null)
      let statusText = format('noteStarting')
      if (!starting) {
        if (failure !== null || state === 'failed') statusText = format('noteFailed')
        else if (state === 'done') statusText = format('noteDone')
        else if (state === 'running') statusText = format('noteRunning')
        else statusText = format('noteWaiting')
      }
      const showMeta = !starting && failure === null && (state === 'waiting' || state === 'running')

      const retry = () => {
        forgetNoteTask(bookId, code)
        previewClock.current = { startedAt: 0, lastAt: 0, lastKey: '', bytes: 0, paused: false, inFlight: false }
        setTask(null)
        setError(null)
        setStarting(true)
        setPreview({ html: '', loading: false, paused: false, reason: '' })
        setAttempt(value => value + 1)
      }

      const logNodes = () => {
        if (log.busy) return [h('p', { key: 'log-busy', style: META_STYLE }, format('noteLogLoading'))]
        if (log.failed) return [h('p', { key: 'log-failed', style: DANGER_STYLE, role: 'alert' }, format('noteLogFailed'))]
        if (log.text === '') return [h('p', { key: 'log-empty', style: META_STYLE }, format('noteLogEmpty'))]
        const nodes = [h('pre', { key: 'log-text', style: LOG_STYLE }, log.text)]
        if (log.truncated) {
          nodes.push(h('p', { key: 'log-cut', style: META_STYLE }, format('noteLogTruncated', { n: log.text.length })))
        }
        return nodes
      }

      return h('section', {
        className: 'md-note-task-panel',
        'data-note-task': state,
        role: 'dialog',
        'aria-modal': 'false',
        'aria-label': format('notePanelTitle'),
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
          h('h3', { className: 'md-env-title' }, format('notePanelTitle')),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
            title: format('close'), 'aria-label': format('close'),
            onClick: close,
          }, '×')
        ),
        h('div', { className: 'md-note-task-body', style: BODY_STYLE },
          h('p', { style: STATUS_STYLE, role: 'status', 'aria-live': 'polite' }, statusText),
          showMeta
            ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '12px' } },
              seconds > 0 ? h('span', { style: META_STYLE }, format('noteElapsed', { s: seconds })) : null,
              cards.length > 0 ? h('span', { style: META_STYLE }, format('noteCards', { n: cards.length })) : null
            )
            : null,
          state === 'done' ? h('p', { style: META_STYLE }, format('noteDoneHint')) : null,
          failure !== null
            ? h('div', { style: FAILURE_STYLE },
              h('p', { style: { ...META_STYLE, ...DANGER_STYLE }, role: 'alert' }, noteTaskFailureText(failure)),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                onClick: retry,
              }, format('noteRetry'))
            )
            : null,
          cards.length > 0 && preview.html === '' && preview.loading !== true && preview.paused !== true
            ? h('p', { style: META_STYLE }, format('notePreviewLoading'))
            : null,
          preview.html !== ''
            ? h(NotePreviewFrame, { html: preview.html, title: format('notePreviewTitle'), dark })
            : null,
          preview.loading ? h('p', { style: META_STYLE, role: 'status' }, format('notePreviewLoading')) : null,
          preview.paused
            ? h('p', { style: META_STYLE, role: 'status', 'data-note-preview': 'paused' }, pauseText(preview.reason))
            : null
        ),
        logOpen
          ? h('div', {
            className: 'md-note-task-log',
            style: LOG_REGION_STYLE,
            'data-note-log': 'open',
          }, ...logNodes())
          : null,
        h('div', { className: 'md-settings-actions md-note-task-footer', style: FOOTER_STYLE },
          canStop
            ? h(NoteTaskStopButton, { onStop: stop, onError: stopFailed })
            : null,
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
            disabled: taskId === '',
            'aria-expanded': logOpen ? 'true' : 'false',
            onClick: () => setLogOpen(value => !value),
          }, logOpen ? format('noteLogHide') : format('noteLog')),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small',
            onClick: close,
          }, format('close'))
        )
      )
    }

    /**
     * The reader-bar entry: one text button, plus the panel while it is open.
     *
     * B2 (2026-12-11): `onOpen` makes the entry a tab entry — the 100% reader
     * bar and a split pane's notes row pass it. One press opens (or focuses)
     * the chapter's notebook tab and starts the task there; the tab follows the
     * job through `task-store.js` and draws the live generation itself, so no
     * floating panel mounts. A 409/404 is shown beside the button (and kept in
     * the store for the tab) instead of being swallowed.
     *
     * Without `onOpen` the entry keeps its old role: the side column with no
     * tab strip still opens the N2c panel, whose controlled state (`open` +
     * `onToggle`, or its own) is unchanged.
     *
     * The button is not disabled when the chapter has no source: the Host's 409
     * says which prerequisite is missing, and a dead button would hide why.
     * @param {{ bookId: string, code: string, open?: boolean, onToggle?: Function, onClose?: Function, zone?: boolean, onOpen?: Function }} props - the open chapter and the optional controlled/tab state.
     * @returns {import('react').ReactElement} the entry.
     */
    function NoteTaskButton(props) {
      const openTab = typeof props.onOpen === 'function' ? props.onOpen : null
      const onToggle = typeof props.onToggle === 'function' ? props.onToggle : null
      const controlled = onToggle !== null
      const [selfOpen, setSelfOpen] = useState(false)
      const [startError, setStartError] = useState(null)
      const [status, setStatus] = useState('idle')
      const open = controlled ? props.open === true : selfOpen

      // The store is the tab's hand-over, not a second UI state: writing the
      // pending record before the POST resolves is what makes the tab show the
      // generation instead of the saved page.
      const startForTab = () => {
        setStartError(null)
        setStatus('starting')
        void startNoteTaskFor(props.bookId, props.code).then(() => {
          setStatus('started')
        }, reason => {
          setStatus('failed')
          setStartError(noteTaskError(reason))
        })
      }

      const close = () => {
        if (!controlled) {
          setSelfOpen(false)
          return
        }
        if (typeof props.onClose === 'function') props.onClose()
        else if (onToggle !== null) onToggle()
      }
      const toggle = () => {
        if (openTab !== null) {
          // The tab is the surface now: focus it first, then the task. The
          // store notifies the newly mounted stage, so the order matters.
          openTab()
          startForTab()
          return
        }
        if (onToggle !== null) {
          onToggle()
          return
        }
        setSelfOpen(value => !value)
      }

      if (openTab !== null) {
        return h('span', {
          className: 'md-note-task-entry md-note-task-entry-tab',
          style: { display: 'inline-flex', alignItems: 'center', gap: '6px', position: 'relative' },
        },
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-note-task-open',
            title: format('noteGenerateHint'),
            'aria-label': format('noteGenerate'),
            'data-note-task-tab': 'true',
            'data-note-task-start': status,
            onClick: toggle,
          }, format('noteGenerate')),
          startError === null
            ? null
            : h('span', {
              className: 'md-alert-text md-note-task-error',
              role: 'alert',
              style: {
                // The reader bar never wraps, so the reason floats under the
                // entry instead of squeezing the paging/zoom controls aside.
                position: 'absolute',
                top: 'calc(100% + 4px)',
                left: 0,
                zIndex: 70,
                width: 'min(320px, calc(100vw - 48px))',
                padding: '6px 10px',
                border: '1px solid var(--pdf-border, var(--dsw-alias-border-l2))',
                borderRadius: '8px',
                background: 'var(--pdf-surface, var(--dsw-alias-bg-layer-2))',
                boxShadow: 'var(--pdf-shadow, var(--dsw-elevation-soft))',
                fontSize: '12px',
                lineHeight: '1.5',
                whiteSpace: 'normal',
                color: 'var(--pdf-danger, var(--dsw-alias-state-error-primary))',
              },
            }, noteTaskFailureText(startError))
        )
      }

      return h('span', { style: { display: 'inline-flex', alignItems: 'center' } },
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-note-task-open',
          title: format('noteGenerateHint'),
          'aria-label': format('noteGenerate'),
          'aria-haspopup': 'dialog',
          'aria-expanded': open ? 'true' : 'false',
          onClick: toggle,
        }, format('noteGenerate')),
        open
          ? h(NoteTaskPanel, {
            key: `${props.bookId ?? ''}|${props.code ?? ''}`,
            bookId: props.bookId,
            code: props.code,
            zone: props.zone === true,
            onClose: close,
          })
          : null
      )
    }

export {
  NotePreviewFrame,
  NoteTaskButton,
  NoteTaskPanel,
  NoteTaskStopButton,
  noteTaskFailureText,
}
