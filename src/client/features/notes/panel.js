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
  useNoteFillEmptyReady,
  useNoteSourceGate,
} from './task.js'
import { startNoteTaskFor, startNoteTaskIfWritten } from './task-store.js'
import { NoteProcessDialog } from './process.js'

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

    /**
     * The 「使用总结」 fold: this panel's one collapsible section. The class is
     * the page's existing `.md-details`; the inline padding only fits it to the
     * panel, and its bottom hairline is dropped because the footer already
     * draws the band below it.
     */
    const USAGE_FOLD_STYLE = {
      flex: '0 0 auto',
      padding: '8px 2px',
      borderBottom: 0,
    }

    /**
     * The non-ready states (reading / empty / failed) are one line each, at the
     * weight of the other secondary text — never a card of their own.
     */
    const USAGE_LINE_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      flexWrap: 'wrap',
      flex: '0 0 auto',
      padding: '8px 2px',
      borderTop: '1px solid var(--pdf-hairline, var(--dsw-alias-border-l2))',
    }

    /** One secondary line inside the row; a failure overrides only the colour. */
    const USAGE_LINE_TEXT_STYLE = {
      margin: 0,
      fontSize: '12px',
      lineHeight: '1.6',
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
    }

    /** The model's paragraph, read only after the fold opens. */
    const USAGE_TEXT_STYLE = {
      margin: '8px 0 0',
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
     * The icon button's own geometry: a 30px square that `border-radius: 50%`
     * turns into a circle. No border — the wash is the whole control, and the
     * cards around it are frameless too.
     */
    const NOTE_ICON_BUTTON_STYLE = {
      boxSizing: 'border-box',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: '30px',
      minWidth: '30px',
      height: '30px',
      minHeight: '30px',
      padding: 0,
      border: '0',
      borderRadius: '50%',
      background: 'color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 6%, transparent)',
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
      lineHeight: 1,
      cursor: 'pointer',
    }

    /** The same wash, doubled: the only thing a hover changes. */
    const NOTE_ICON_HOVER_BACKGROUND =
      'color-mix(in srgb, var(--pdf-text, var(--dsw-alias-label-primary)) 12%, transparent)'

    /**
     * The stroke icons of the notes' icon buttons, as inline SVG path data.
     *
     * One set, shared by the two surfaces that use circles (the notebook
     * actions and the review card), so the same action reads the same
     * everywhere. The shapes are the ones the note page's own action buttons
     * use; the page carries them as strings and these as data, because here
     * they are React elements and there they are document bytes.
     */
    const NOTE_ICONS = Object.freeze({
      organize: { paths: ['M4 6h16M4 12h10M4 18h13'] },
      fillEmpty: { paths: ['M5 4h14v16H5z', 'M12 8v8M8 12h8'] },
      rebuild: { paths: ['M4 12a8 8 0 1 0 3-6.2', 'M4 4v5h5'] },
      delete: { paths: ['M5 7h14M10 7V5h4v2M8 7l1 12h6l1-12'] },
      remember: { paths: ['M4 12.5 9 17.5 20 6.5'] },
      forget: { paths: ['M6 6l12 12M18 6 6 18'] },
      answer: { paths: ['M12 8.2v4.4l2.8 1.7'], circles: [{ cx: 12, cy: 12, r: 8.2 }] },
      restore: { paths: ['M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z'], circles: [{ cx: 12, cy: 12, r: 2.6 }] },
    })

    /**
     * The 15px stroke icon of one icon button: inline SVG with
     * `stroke="currentColor"`, so the dark palette retints it for free.
     * @param {{ name: string }} props - the icon name in `NOTE_ICONS`.
     * @returns {import('react').ReactElement | null} the icon, or nothing for an unknown name.
     */
    function NoteIcon(props) {
      const icon = NOTE_ICONS[props.name]
      if (icon === undefined) return null
      const circles = Array.isArray(icon.circles) ? icon.circles : []
      return h('svg', {
        width: 15,
        height: 15,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
        style: { display: 'block' },
      },
        ...icon.paths.map((d, index) => h('path', { key: `p${index}`, d })),
        ...circles.map((circle, index) => h('circle', {
          key: `c${index}`, cx: circle.cx, cy: circle.cy, r: circle.r,
        }))
      )
    }

    /**
     * The notes' one circular icon button: a 30px circle holding a 15px stroke
     * icon, the same shape the note page's in-page actions use.
     *
     * The wash is a 6% mix of the text colour at rest and 12% while hovered — a
     * stylesheet rule would be this feature's to inherit, not to add, so the two
     * states are the button's own inline style and its one hover bit. `title` and
     * `aria-label` carry the action's name (the icon alone cannot), `disabled`
     * keeps the container's rule, and the focus ring comes from the existing
     * `.md-icon-btn` rule in the shell stylesheet.
     * @param {{ icon: string, label: string, className?: string, disabled?: boolean, expanded?: string, onClick?: Function }} props - the icon, its spoken name and the caller's wiring.
     * @returns {import('react').ReactElement} the button.
     */
    function NoteIconButton(props) {
      const disabled = props.disabled === true
      const [over, setOver] = useState(false)
      const extra = typeof props.className === 'string' && props.className !== ''
        ? ` ${props.className}`
        : ''
      const style = {
        ...NOTE_ICON_BUTTON_STYLE,
        background: over && !disabled ? NOTE_ICON_HOVER_BACKGROUND : NOTE_ICON_BUTTON_STYLE.background,
        ...(disabled ? { opacity: 0.45, cursor: 'default' } : null),
      }
      return h(KitButton, {
        type: 'button',
        className: `md-icon-btn${extra}`,
        title: typeof props.label === 'string' ? props.label : '',
        'aria-label': typeof props.label === 'string' ? props.label : '',
        'aria-expanded': props.expanded,
        disabled,
        style,
        onMouseEnter: () => setOver(true),
        onMouseLeave: () => setOver(false),
        onClick: props.onClick,
      }, h(NoteIcon, { name: props.icon }))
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
      // The real Host error names the elapsed cap and how many draft cards were
      // already secured; do not replace it with a generic “timed out” when we
      // have that sentence.
      if (failure.key === 'noteErrorTimeout' && typeof failure.detail === 'string' && failure.detail !== '') {
        return failure.detail
      }
      return format(failure.key)
    }

    /**
     * What a finished task's support log says about its 「使用总结」.
     *
     * The Host writes the model's paragraph as the additive `summary`, and a
     * failed short turn as `summaryError`. Keeping the two apart is what lets
     * the panel say 「使用总结失败」 instead of 「本次没有总结」 when the summary
     * turn failed; an older log carries neither field and stays 「没有总结」.
     * Shared with the notebook tab, which reads the same log.
     * @param {unknown} log - the task's support log (`listNoteTask(..., { log: true })`).
     * @returns {{ text: string, error: { code: string, message: string } | null }} the summary, or why it is missing.
     */
    function noteUsageOf(log) {
      const record = log !== null && typeof log === 'object' && !Array.isArray(log)
        ? /** @type {{ summary?: unknown, summaryError?: { code?: unknown, message?: unknown } | null }} */ (log)
        : {}
      const text = typeof record.summary === 'string' ? record.summary.trim() : ''
      const failure = record.summaryError
      if (failure === null || failure === undefined || typeof failure !== 'object') {
        return { text, error: null }
      }
      return {
        text,
        error: {
          code: typeof failure.code === 'string' ? failure.code : '',
          message: typeof failure.message === 'string' ? failure.message : '',
        },
      }
    }

    /**
     * The copy of a failed 「使用总结」 turn. A failed summary never failed the
     * generation — the cards are written and the task is done — so the line
     * must not read as 「生成失败」 (`noteFailed`); it names its own failure and
     * the Host code.
     * @param {string} code - the Host's `summaryError.code`.
     * @returns {string} the sentence.
     */
    function noteUsageErrorText(code) {
      const value = typeof code === 'string' ? code : ''
      return value === '' ? format('noteSummaryFailed') : `${format('noteSummaryFailed')}（${value}）`
    }

    /**
     * 「使用总结」: one fold, shared by this panel and the notebook tab.
     *
     * A finished run's paragraph is the only state worth the space, so it lives
     * behind a default-closed `<details>` — the page's existing fold — and the
     * collapsed title row is all a finished stage adds. The three other states
     * are one line at secondary weight: reading and empty say why the fold is
     * absent, a failure adds the same 重试 as the rest of the panel. None of
     * them reads as loudly as the status line above.
     * @param {{ state: string, text?: string, code?: string, onRetry?: Function }} props - the summary record (`text`/`code`) and the retry handler.
     * @returns {import('react').ReactElement | null} the fold, one state line, or nothing while idle.
     */
    function NoteUsageSummary(props) {
      const state = typeof props.state === 'string' ? props.state : 'idle'
      if (state === 'idle') return null
      if (state === 'ready') {
        return h('details', {
          className: 'md-details md-note-task-summary',
          'data-note-summary': state,
          style: USAGE_FOLD_STYLE,
        },
          h('summary', { className: 'md-details-summary' }, format('noteUsageSummary')),
          h('p', { style: USAGE_TEXT_STYLE }, typeof props.text === 'string' ? props.text : '')
        )
      }
      const failed = state === 'failed' || state === 'error'
      const text = state === 'loading'
        ? format('noteLogLoading')
        : state === 'empty'
          ? format('noteUsageEmpty')
          : state === 'error'
            ? noteUsageErrorText(typeof props.code === 'string' ? props.code : '')
            : format('noteLogFailed')
      return h('div', {
        className: 'md-note-task-summary',
        'data-note-summary': state,
        style: USAGE_LINE_STYLE,
      },
        h('p', {
          style: failed ? { ...USAGE_LINE_TEXT_STYLE, ...DANGER_STYLE } : USAGE_LINE_TEXT_STYLE,
          role: failed ? 'alert' : undefined,
        }, text),
        failed && typeof props.onRetry === 'function'
          ? h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-note-summary-retry',
            onClick: props.onRetry,
          }, format('noteRetry'))
          : null
      )
    }

    /** How many missing addresses the coverage line names before 「还有 N 个」. */
    const NOTE_COVERAGE_SHOWN = 3

    /**
     * What a finished run's additive `coverage` says, or null when the Host sent
     * none (an older Host, an absorb/answer run, a task that is not done).
     *
     * The three fields are read defensively: a malformed record reads as "no
     * coverage" instead of an error, because this line is only an observation
     * and must never hide the run's real result.
     * @param {object | null} task - a task record.
     * @returns {{ expected: number, written: number, missing: string[] } | null} the coverage.
     */
    function noteCoverageOf(task) {
      if (task === null || task === undefined || typeof task !== 'object') return null
      const record = /** @type {{ coverage?: unknown }} */ (task)
      const coverage = record.coverage
      if (coverage === null || coverage === undefined || typeof coverage !== 'object') return null
      const fields = /** @type {{ expected?: unknown, written?: unknown, missing?: unknown }} */ (coverage)
      const count = value => {
        const number = Number(value)
        return Number.isFinite(number) && number >= 0 ? Math.floor(number) : 0
      }
      const missing = Array.isArray(fields.missing)
        ? [...new Set(fields.missing
          .map(item => (typeof item === 'string' ? item.trim() : ''))
          .filter(item => item !== ''))]
        : []
      return { expected: count(fields.expected), written: count(fields.written), missing }
    }

    /**
     * The section one task was scoped to (`s-4.1`), '' when it ran the chapter.
     * The Host's public task carries a section descriptor (`{ id, number, … }`);
     * a plain string is accepted too so an older/other shape still works.
     * @param {object | null} task - a task record.
     * @returns {string} the section id, or ''.
     */
    function noteTaskSection(task) {
      if (task === null || task === undefined || typeof task !== 'object') return ''
      const record = /** @type {{ section?: unknown }} */ (task)
      if (typeof record.section === 'string') return record.section.trim()
      if (record.section !== null && record.section !== undefined && typeof record.section === 'object') {
        const section = /** @type {{ id?: unknown }} */ (record.section)
        if (typeof section.id === 'string') return section.id.trim()
      }
      return ''
    }

    /**
     * One secondary sentence saying what the run should have written and did.
     * At most three missing addresses are named; the rest is a count, because
     * this line is an explanation, not an address dump.
     * @param {{ expected: number, written: number, missing: string[] }} coverage - the coverage.
     * @returns {string} the sentence.
     */
    function noteCoverageText(coverage) {
      const shown = coverage.missing.slice(0, NOTE_COVERAGE_SHOWN).join('，')
      const rest = coverage.missing.length - NOTE_COVERAGE_SHOWN
      const tail = rest > 0 ? `（还有 ${rest} 个）` : ''
      return `本次应写 ${coverage.expected} 个地址，写了 ${coverage.written} 个，缺 ${coverage.missing.length} 个：${shown}${tail}`
    }

    /**
     * Send the 「补齐缺的」 request: the same section the finished run was scoped
     * to (when it had one) and only the addresses that run left unwritten.
     *
     * No gap and no coverage mean nothing to send, so the promise resolves to
     * '' without a request. The request goes through the task store
     * (`startNoteTaskFor`) like every other start, so a notebook tab follows it.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {object | null} task - the finished task whose coverage is filled.
     * @param {{ request?: Function }} [options] - a transport for tests.
     * @returns {Promise<string>} the new Host task id, '' when there is nothing to fill.
     */
    function noteCoverageFill(bookId, code, task, options) {
      const coverage = noteCoverageOf(task)
      if (coverage === null || coverage.missing.length === 0) return Promise.resolve('')
      const section = noteTaskSection(task)
      const extra = options !== null && options !== undefined && typeof options === 'object' ? options : {}
      return startNoteTaskFor(bookId, code, {
        ...extra,
        ...(section === '' ? {} : { section }),
        only: coverage.missing,
      })
    }

    /**
     * The coverage line under a finished run.
     *
     * It exists only when the Host reported coverage **and** the run left at
     * least one address unwritten: a complete run adds no row at all, so the
     * panel never grows a 「都写了」 line nobody asked for. One secondary button
     * (the same `md-btn md-btn-small` outline the other panel actions use)
     * re-runs the same section for exactly those addresses.
     * @param {{ task: object | null, onFill?: Function, filling?: boolean }} props - the finished task, the fill handler and its in-flight flag.
     * @returns {import('react').ReactElement | null} the row, or nothing without a gap.
     */
    function NoteCoverageLine(props) {
      const coverage = noteCoverageOf(props.task)
      if (coverage === null || coverage.missing.length === 0) return null
      return h('div', {
        className: 'md-note-coverage',
        'data-note-coverage': String(coverage.missing.length),
        style: USAGE_LINE_STYLE,
      },
        h('p', { style: USAGE_LINE_TEXT_STYLE }, noteCoverageText(coverage)),
        typeof props.onFill === 'function'
          ? h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-note-coverage-fill',
            disabled: props.filling === true,
            onClick: props.onFill,
          }, '补齐缺的')
          : null
      )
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
     * @param {{ onStop: Function, onError?: Function, disabled?: boolean }} props - the request, its failure sink and the container's own disable rule.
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
     * `hasCards: false` drops 重建 entirely: a chapter with no card has nothing
     * to rebuild, and a disabled circle there only invited a press that did
     * nothing (2026-12-13). Callers that do not read the notebook — the floating
     * panel, whose 重建 posts a real run — keep the button.
     * @param {{ bookId: string, code: string, live?: boolean, canRebuild?: boolean, hasCards?: boolean, fillEmptyReady?: boolean, onFillEmpty?: Function, onRebuild?: Function, onChanged?: Function }} props - the chapter, whether a job owns it, whether 重建 may run, whether the notebook has any card, whether a fill run has a gap to fill, and the callbacks.
     * @returns {import('react').ReactElement[]} the buttons, plus one reason line on failure.
     */
    function NoteNotebookActions(props) {
      const bookId = typeof props.bookId === 'string' ? props.bookId : ''
      const code = typeof props.code === 'string' ? props.code : ''
      const live = props.live === true
      const canRebuild = props.canRebuild === true && !live
      const hasCards = props.hasCards !== false
      const canFillEmpty = props.fillEmptyReady === true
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

      // The three actions are circles: the row sits at the foot of a panel whose
      // body already carries the words, so the name goes to the tooltip and the
      // screen reader instead of taking a third line of the footer.
      const nodes = [
        h(NoteIconButton, {
          key: 'organize',
          icon: 'organize',
          className: 'md-note-organize',
          label: format('noteOrganize'),
          disabled: busy !== '' || live,
          onClick: () => run('organize'),
        }),
        typeof props.onFillEmpty === 'function'
          ? h(NoteIconButton, {
            key: 'fillEmpty',
            icon: 'fillEmpty',
            className: 'md-note-fill-empty',
            label: format('noteFillEmpty'),
            disabled: busy !== '' || live || !canFillEmpty,
            onClick: () => {
              if (busy !== '' || live || !canFillEmpty) return
              setError('')
              props.onFillEmpty()
            },
          })
          : null,
        hasCards
          ? h(NoteIconButton, {
            key: 'rebuild',
            icon: 'rebuild',
            className: 'md-note-rebuild',
            label: format('noteRebuild'),
            disabled: busy !== '' || !canRebuild,
            onClick: rebuild,
          })
          : null,
        h(NoteIconButton, {
          key: 'delete',
          icon: 'delete',
          className: 'md-note-delete',
          // The footer's "删除" is the chapter's notes, not the chapter: say so
          // on hover, from the two existing keys (no new copy).
          label: `${format('noteViewTitle')} · ${format('insightsDelete')}`,
          disabled: busy !== '' || live,
          onClick: () => run('reset-guide'),
        }),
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
      const [filling, setFilling] = useState(false)
      const [clock, setClock] = useState(0)
      const [preview, setPreview] = useState({ html: '', loading: false, paused: false, reason: '' })
      const [summary, setSummary] = useState({ text: '', state: 'idle', code: '' })
      const [processOpen, setProcessOpen] = useState(false)
      const [fillRevision, setFillRevision] = useState(0)
      // The preview's own clock: first request, last request, last cards key,
      // measured bytes and the one-way pause flag.
      const previewClock = useRef({ startedAt: 0, lastAt: 0, lastKey: '', bytes: 0, paused: false, inFlight: false })
      const generation = useRef(0)
      const mounted = useRef(true)
      const root = useRef(null)
      // A resume is a new attempt at the same scope; only this ref carries the
      // prior task id into the existing start effect.
      const resumeOptions = useRef(null)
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
        setFilling(false)
        setPreview({ html: '', loading: false, paused: false, reason: '' })
        previewClock.current = { startedAt: 0, lastAt: 0, lastKey: '', bytes: 0, paused: false, inFlight: false }
        setSummary({ text: '', state: 'idle', code: '' })

        const poll = async () => {
          if (cancelled || id === '') return
          try {
            const next = await listNoteTask(id)
            if (cancelled) return
            // The user stopped this job: the Host has archived the branch and
            // freed the chapter, so the panel's reason to exist is gone. The
            // adapter forgets the job too, or the next open would rejoin it.
            if (noteTaskStatus(next) === 'cancelled') {
              if (next.draft?.resumable === true && Number(next.draft.count) > 0) {
                setStarting(false)
                setTask(next)
                return
              }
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
            const options = resumeOptions.current
            resumeOptions.current = null
            id = await startNoteTask(bookId, code, options ?? undefined)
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
      const fillEmptyReady = useNoteFillEmptyReady(
        bookId, code, fillRevision, !starting && state !== 'waiting' && state !== 'running')

      useEffect(() => {
        setProcessOpen(false)
      }, [bookId, code])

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
                setSummary({ text: '', state: 'empty', code: '' })
              }
              return
            }
            // `summaryError` is the Host's own record of a failed summary
            // turn: it must read as a failure, not as 「本次没有总结」.
            const usage = noteUsageOf(log)
            setSummary({
              text: usage.text,
              // 2026-12-14: the Host always writes a computed summary now, so a
              // failed model paragraph must not hide it: the sentence is shown
              // and the failure code only rides along for the log.
              state: usage.text !== '' ? 'ready' : (usage.error !== null ? 'error' : 'empty'),
              code: usage.error !== null ? usage.error.code : '',
            })
          }, () => {
            if (cancelled || !mounted.current) return
            setSummary({ text: '', state: 'failed', code: '' })
          })
        }
        setSummary({ text: '', state: 'loading', code: '' })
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
        else if (state === 'cancelled') statusText = format('noteStopped')
        else if (state === 'running') statusText = format('noteRunning')
        else statusText = format('noteWaiting')
      }
      const showMeta = !starting && failure === null && (state === 'waiting' || state === 'running')

      const retry = () => {
        resumeOptions.current = null
        forgetNoteTask(bookId, code)
        previewClock.current = { startedAt: 0, lastAt: 0, lastKey: '', bytes: 0, paused: false, inFlight: false }
        setTask(null)
        setError(null)
        setFilling(false)
        setStarting(true)
        setPreview({ html: '', loading: false, paused: false, reason: '' })
        setSummary({ text: '', state: 'idle', code: '' })
        setAttempt(value => value + 1)
      }
      const resume = failedTask => {
        const priorId = failedTask !== null && failedTask !== undefined && typeof failedTask.id === 'string'
          ? failedTask.id : ''
        if (priorId === '') return
        const options = { resumeFrom: priorId }
        if (failedTask.scope === 'section' && failedTask.section !== null && typeof failedTask.section === 'object'
          && typeof failedTask.section.id === 'string' && failedTask.section.id !== '') {
          options.section = failedTask.section.id
        }
        if (Array.isArray(failedTask.only) && failedTask.only.length > 0) options.only = failedTask.only
        retry()
        resumeOptions.current = options
      }
      const fillEmpty = () => {
        if (!fillEmptyReady) return
        setProcessOpen(true)
        retry()
        resumeOptions.current = { fillEmpty: true }
      }

      // 「补齐缺的」: one new start for exactly the addresses this run left
      // unwritten, in the section it was scoped to. The press goes through the
      // task store like every other start, so a notebook tab follows the new
      // job; a failure uses the panel's existing error line, and success needs
      // no copy of its own.
      const fill = () => {
        if (filling) return
        setFilling(true)
        noteCoverageFill(bookId, code, task).then(() => {
          if (mounted.current) setFilling(false)
        }, reason => {
          if (!mounted.current) return
          setFilling(false)
          setError(noteTaskError(reason))
        })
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
          task !== null && task.process !== null && typeof task.process === 'object'
            ? h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-ghost md-note-process-open',
              'aria-haspopup': 'dialog', onClick: () => setProcessOpen(true),
            }, format('noteProcessTitle'))
            : null,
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
          state === 'done' ? h(NoteCoverageLine, { task, onFill: fill, filling }) : null,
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
        h(NoteUsageSummary, {
          state: summary.state,
          text: summary.text,
          code: summary.code,
          onRetry: retry,
        }),
        h('div', { className: 'md-settings-actions md-note-task-footer', style: FOOTER_STYLE },
          canStop
            ? h(NoteTaskStopButton, { onStop: stop, onError: stopFailed })
            : null,
          h(NoteNotebookActions, {
            bookId,
            code,
            live: starting || canStop,
            canRebuild: !starting && !canStop,
            fillEmptyReady,
            onFillEmpty: fillEmpty,
            onRebuild: retry,
            onChanged: () => setFillRevision(value => value + 1),
          })
        ),
        processOpen && task !== null
          ? h(NoteProcessDialog, {
            task,
            onResume: resume,
            onClose: () => setProcessOpen(false),
          })
          : null
      )
    }

    /**
     * The reader-bar entry: one text button, plus the panel while it is open.
     *
     * B2 (2026-12-11): `onOpen` makes the entry a tab entry — the 100% reader
     * bar and a split pane's notes row pass it. One press opens (or focuses)
     * the chapter's notebook tab; the tab follows the job through
     * `task-store.js` and draws the live generation itself, so no floating
     * panel mounts. A 409/404 is shown beside the button (and kept in the
     * store for the tab) instead of being swallowed.
     *
     * 2026-12-13: the press no longer starts a whole-chapter model run by
     * default. A chapter whose notebook has no card yet only opens the tab —
     * the Host always projects the complete skeleton there — and posts nothing;
     * only a chapter that already has cards regenerates the whole chapter, the
     * entry's old meaning. The two branches share the existing 生成本章笔记 copy
     * (no new locale key): with no card the button is the way to the skeleton,
     * with cards it is 重新生成整章, and the per-section 「生成本节」 buttons on
     * that page stay the way an unwritten chapter is actually generated.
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
      // generation instead of the saved page. `startNoteTaskIfWritten` reads
      // the notebook first and posts only when the chapter already has a card;
      // a `''` answer means the press only opened the notes page, whose
      // skeleton is the whole first-generation surface (2026-12-13).
      const startForTab = () => {
        setStartError(null)
        setStatus('reading')
        void startNoteTaskIfWritten(props.bookId, props.code).then(taskId => {
          setStatus(taskId === '' ? 'saved' : 'started')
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
  NoteCoverageLine,
  NoteIcon,
  NoteIconButton,
  NoteNotebookActions,
  NotePreviewFrame,
  NoteTaskButton,
  NoteTaskPanel,
  NoteTaskStopButton,
  NoteUsageSummary,
  noteCoverageFill,
  noteCoverageOf,
  noteCoverageText,
  noteTaskSection,
  noteUsageErrorText,
  noteUsageOf,
  noteTaskFailureText,
}
