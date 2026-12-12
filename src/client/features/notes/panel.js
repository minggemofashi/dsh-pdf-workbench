/**
 * The chapter-notes panel (N2c): the reader-bar entry, the running task's
 * status, the throttled live HTML preview and the run's 「使用总结」.
 *
 * It is a small absolute layer inside the reader pane rather than a third modal
 * system: the button opens it under the top bar, it keeps the `--pdf-*` tokens
 * (inline styles, because the stylesheet is not this feature's to change), and
 * it closes on Escape or its own ×. The head and the footer are fixed bands;
 * only the middle scrolls. The footer holds the notebook actions (整理本章笔记 /
 * 重建 / 删除笔记) and, while a job runs, 停止生成笔记; the old 查看日志 toggle
 * and 生成本章笔记 button are gone (2026-12-13): generation's only entry is the
 * reader top bar, and the support log is shown as the model's usage summary.
 *
 * All Host shapes live in `./task.js`; this file only renders state and decides
 * when to refresh the preview.
 * @module dsh-pdf-workbench/client/features/notes/panel
 */
import { errorText, request } from '../../shared/api.js'
import { KitButton } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { useThemeDark, withDocumentTheme } from '../../shared/theme.js'
import {
  cancelNoteTask,
  forgetNoteTask,
  listNoteTask,
  notePreviewBytes,
  notePreviewDecision,
  notePreviewKey,
  noteSourceGateKey,
  noteSourceGateOpen,
  noteTaskElapsed,
  noteTaskError,
  noteTaskNextDelay,
  noteTaskStatus,
  postNotePreview,
  startNoteTask,
  useNoteSourceGate,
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

    /** The read-only 「使用总结」 block: the model's paragraph and its title. */
    const SUMMARY_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      gap: '4px',
      flex: '0 1 auto',
      minHeight: 0,
      maxHeight: '240px',
      overflowY: 'auto',
      padding: '8px 12px',
      border: '1px solid var(--pdf-border, var(--dsw-alias-border-l2))',
      borderRadius: '6px',
      background: 'var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1))',
    }

    /** The block's one label; the paragraph below it is the model's text. */
    const SUMMARY_TITLE_STYLE = {
      margin: 0,
      fontSize: '12px',
      fontWeight: 600,
      lineHeight: '1.5',
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
    }

    /** The 3–6 sentences, kept as one paragraph (the Host joins the lines). */
    const SUMMARY_TEXT_STYLE = {
      margin: 0,
      fontSize: '12px',
      lineHeight: '1.6',
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
      color: 'var(--pdf-text, var(--dsw-alias-label-primary))',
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
     * The footer is the panel's one always-visible action row. It wraps because
     * a failed 整理/删除 prints its reason as a full-width line under the three
     * buttons instead of squeezing them.
     */
    const FOOTER_STYLE = {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'flex-end',
      flexWrap: 'wrap',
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

    /** One notebook action is a small read-merge-write; 20 s is plenty. */
    const NOTEBOOK_ACTION_TIMEOUT_MS = 20000

    /** How often a finished task is re-read while its usage summary is written. */
    const NOTE_USAGE_RETRY_MS = 1500

    /** Each retry covers the Host's 20 s summary call; the rest is slack. */
    const NOTE_USAGE_RETRIES = 20

    /**
     * 整理本章笔记 / 重建 / 删除笔记 — the notebook footer's three actions.
     *
     * 整理 and 删除 are the Host's existing chapter-level notebook verbs
     * (`organize` groups and de-duplicates each card's blocks; `reset-guide`
     * clears every 导读 block and retires the 导读 branch). 重建 is the
     * existing generation entry again — the same `kind: 'generate'` task path,
     * never a new route — and the container owns what starting it means.
     * @param {{ bookId: string, code: string, live?: boolean, canRebuild?: boolean, onRebuild?: Function, onChanged?: Function }} props - the chapter, whether a job owns it, whether 重建 may run, and the two callbacks.
     * @returns {import('react').ReactElement[]} the buttons, plus one reason line on failure.
     */
    function NoteNotebookActions(props) {
      const bookId = typeof props.bookId === 'string' ? props.bookId : ''
      const code = typeof props.code === 'string' ? props.code : ''
      const live = props.live === true
      const canRebuild = props.canRebuild === true && !live
      const [busy, setBusy] = useState('')
      const [error, setError] = useState('')

      const run = action => {
        if (busy !== '' || live) return
        setBusy(action)
        setError('')
        Promise.resolve()
          .then(() => request('POST', 'notebook', { action, book: bookId, code }, NOTEBOOK_ACTION_TIMEOUT_MS))
          .then(payload => {
            setBusy('')
            if (typeof props.onChanged === 'function') props.onChanged(payload)
          }, reason => {
            setBusy('')
            setError(errorText(reason))
          })
      }
      const rebuild = () => {
        if (busy !== '' || !canRebuild) return
        setError('')
        if (typeof props.onRebuild === 'function') props.onRebuild()
      }

      const nodes = [
        h(KitButton, {
          key: 'organize',
          type: 'button',
          className: 'md-btn md-btn-small md-note-organize',
          disabled: busy !== '' || live,
          onClick: () => run('organize'),
        }, format('noteOrganize')),
        h(KitButton, {
          key: 'rebuild',
          type: 'button',
          className: 'md-btn md-btn-small md-note-rebuild',
          disabled: busy !== '' || !canRebuild,
          onClick: rebuild,
        }, format('noteRebuild')),
        h(KitButton, {
          key: 'delete',
          type: 'button',
          className: 'md-btn md-btn-small md-btn-ghost md-note-delete',
          // The footer's "删除" is the chapter's notes, not the chapter: say so
          // on hover, from the two existing keys (no new copy).
          title: `${format('noteViewTitle')} · ${format('insightsDelete')}`,
          disabled: busy !== '' || live,
          onClick: () => run('reset-guide'),
        }, format('insightsDelete')),
      ]
      if (error !== '') {
        nodes.push(h('p', {
          key: 'error',
          role: 'alert',
          style: { ...DANGER_STYLE, flexBasis: '100%', textAlign: 'right' },
        }, error))
      }
      return nodes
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
      const [summary, setSummary] = useState({ text: '', state: 'idle' })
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
        setSummary({ text: '', state: 'idle' })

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

      const state = noteTaskStatus(task)

      // 「使用总结」: the log's additive `summary` field, read once the task has
      // ended. The Host writes the log after it asks the model for the summary
      // (up to 20 s), so a missing log is retried for a bounded window; an old
      // or summary-less log settles as 「本次没有总结」 at once.
      useEffect(() => {
        if (taskId === '' || (state !== 'done' && state !== 'failed')) return undefined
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
                setSummary({ text: '', state: 'empty' })
              }
              return
            }
            const text = typeof log === 'object' && typeof log.summary === 'string' ? log.summary.trim() : ''
            setSummary({ text, state: text === '' ? 'empty' : 'ready' })
          }, () => {
            if (cancelled || !mounted.current) return
            setSummary({ text: '', state: 'failed' })
          })
        }
        setSummary({ text: '', state: 'loading' })
        read()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
        }
      }, [taskId, state])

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
        setSummary({ text: '', state: 'idle' })
        setAttempt(value => value + 1)
      }

      const summaryNodes = () => {
        if (summary.state === 'loading') return [h('p', { key: 'summary-busy', style: META_STYLE }, format('noteLogLoading'))]
        if (summary.state === 'failed') return [h('p', { key: 'summary-failed', style: DANGER_STYLE, role: 'alert' }, format('noteLogFailed'))]
        if (summary.text === '') return [h('p', { key: 'summary-empty', style: SUMMARY_TEXT_STYLE }, format('noteUsageEmpty'))]
        return [h('p', { key: 'summary-text', style: SUMMARY_TEXT_STYLE }, summary.text)]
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
        summary.state === 'idle'
          ? null
          : h('div', {
            className: 'md-note-task-summary',
            style: SUMMARY_STYLE,
            'data-note-summary': summary.state,
          },
            h('p', { style: SUMMARY_TITLE_STYLE }, format('noteUsageSummary')),
            ...summaryNodes()
          ),
        h('div', { className: 'md-settings-actions md-note-task-footer', style: FOOTER_STYLE },
          canStop
            ? h(NoteTaskStopButton, { onStop: stop, onError: stopFailed })
            : null,
          h(NoteNotebookActions, {
            bookId,
            code,
            live: starting || canStop,
            canRebuild: !starting && !canStop,
            onRebuild: retry,
          })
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
     * The entry is pressable only while the Host would accept the job: the
     * chapter needs a ready shared prefix and, on a scan, a finished OCR
     * sidecar. `useNoteSourceGate` reads that from the chat pane's existing
     * `GET chapter-prefix` (read-only, no tokens), the button's `title` reuses
     * the 409 copy that already explains which piece is missing, and a read
     * that fails fails open — the Host's 409 is still the backstop, so a broken
     * status route can never leave the entry dead.
     * @param {{ bookId: string, code: string, open?: boolean, onToggle?: Function, onClose?: Function, zone?: boolean, onOpen?: Function, sourceGate?: string }} props - the open chapter, the optional controlled/tab state and an already-known gate (tests).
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
      const liveGate = useNoteSourceGate(props.bookId, props.code)
      // A caller that already read the status may hand the gate down; the app
      // does not (the hook above is the only reader).
      const gate = typeof props.sourceGate === 'string' && props.sourceGate !== '' ? props.sourceGate : liveGate
      const gateKey = noteSourceGateKey(gate)
      const gateReason = gateKey === '' ? '' : format(gateKey)
      const gateOpen = noteSourceGateOpen(gate)
      const gateTitle = gateReason === '' ? format('noteGenerateHint') : gateReason
      // A blocked button still has to explain itself on hover, and browsers do
      // not always show a disabled control's own tooltip, so the wrapper that
      // holds the button carries the same sentence.
      const gateWrapperTitle = gateReason === '' ? undefined : gateReason
      // `loading` is not a reason to disable: it would flash disabled→enabled
      // on every open, and the Host answers a too-early press with its 409.
      const gateBusy = gate === 'loading' ? 'true' : undefined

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
          title: gateWrapperTitle,
          style: { display: 'inline-flex', alignItems: 'center', gap: '6px', position: 'relative' },
        },
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-note-task-open',
            title: gateTitle,
            'aria-label': format('noteGenerate'),
            'aria-busy': gateBusy,
            'data-note-task-tab': 'true',
            'data-note-task-start': status,
            'data-note-source': gate,
            disabled: !gateOpen,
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

      return h('span', { style: { display: 'inline-flex', alignItems: 'center' }, title: gateWrapperTitle },
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-note-task-open',
          title: gateTitle,
          'aria-label': format('noteGenerate'),
          'aria-busy': gateBusy,
          'data-note-source': gate,
          'aria-haspopup': 'dialog',
          'aria-expanded': open ? 'true' : 'false',
          // An open panel keeps its toggle pressable: this button is also the
          // way back out, and closing must not need a prerequisite.
          disabled: !gateOpen && !open,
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
  NoteNotebookActions,
  NotePreviewFrame,
  NoteTaskButton,
  NoteTaskPanel,
  NoteTaskStopButton,
  noteTaskFailureText,
}
