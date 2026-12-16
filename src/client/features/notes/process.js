/**
 * The live generation window. The note stage opens it from the top bar next
 * to 本章图库; it is a dialog rather than inline note content, so it never
 * pushes finished cards down the page. All state shown here is Host-owned
 * process metadata; reasoning is rendered as plain escaped text.
 *
 * @module dsh-pdf-workbench/client/features/notes/process
 */
import { request } from '../../shared/api.js'
import { KitButton } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'

const STAGE_ORDER = ['discover', 'prepare', 'generate', 'validate', 'write']
const STAGE_KEYS = {
  discover: 'noteProcessPhaseDiscover',
  prepare: 'noteProcessPhasePrepare',
  generate: 'noteProcessPhaseGenerate',
  validate: 'noteProcessPhaseValidate',
  write: 'noteProcessPhaseWrite',
  done: 'noteProcessPhaseDone',
  failed: 'noteProcessPhaseFailed',
}
const REVIEW_TIMEOUT_MS = 120000

/** Localized phase label, falling back to the raw phase for a newer Host. */
function phaseLabel(phase) {
  const key = STAGE_KEYS[phase]
  return key === undefined ? String(phase ?? '') : format(key)
}

/** Seconds between a stage's start and end (or now while it is running). */
function stageSeconds(stage, now) {
  if (stage === null || stage === undefined || !Number.isFinite(stage.startedAt)) return 0
  const end = Number.isFinite(stage.endedAt) ? stage.endedAt : now
  return Math.max(0, Math.round((end - stage.startedAt) / 1000))
}

/** The state fields shared by the dialog body and footer. */
function processOf(task) {
  return task !== null && task !== undefined && task.process !== null && typeof task.process === 'object'
    ? task.process : null
}

/**
 * The scrollable body: stage times, thinking, tools and events. It has no
 * disclosure of its own; NoteProcessDialog owns opening and closing.
 * @param {{ task: object | null, now?: number }} props - the generation task.
 * @returns {import('react').ReactElement | null} the body, or null without process data.
 */
function NoteProcessPanel(props) {
  const task = props !== null && props !== undefined && props.task !== null ? props.task : null
  const process = processOf(task)
  const thinkingDiscover = process !== null && process.thinking !== null && typeof process.thinking === 'object'
    && typeof process.thinking.discover === 'string' ? process.thinking.discover : ''
  const thinkingGenerate = process !== null && process.thinking !== null && typeof process.thinking === 'object'
    && typeof process.thinking.generate === 'string' ? process.thinking.generate : ''
  const thinkingBox = useRef(null)

  useEffect(() => {
    const node = thinkingBox.current
    if (node !== null && node !== undefined && typeof node.scrollTop === 'number') {
      node.scrollTop = node.scrollHeight
    }
  }, [thinkingDiscover, thinkingGenerate])

  if (task === null || process === null) return null

  const now = typeof props.now === 'number' && Number.isFinite(props.now) ? props.now : Date.now()
  const stages = process.stages !== null && typeof process.stages === 'object' ? process.stages : {}
  const tools = Array.isArray(process.tools) ? process.tools : []
  const notes = Array.isArray(process.notes) ? process.notes : []
  const stageRows = STAGE_ORDER.filter(id => stages[id] !== null && typeof stages[id] === 'object')
  const hasThinking = thinkingDiscover !== '' || thinkingGenerate !== ''

  return h('div', { className: 'md-note-process-content' },
    stageRows.length > 0
      ? h('ol', { className: 'md-note-process-stages', 'aria-label': format('noteProcessStages') },
        ...stageRows.map(id => {
          const stage = stages[id]
          const active = process.phase === id && stage.status === 'running'
          return h('li', {
            key: id,
            className: `md-note-process-stage${active ? ' is-active' : ''}`,
            'data-status': typeof stage.status === 'string' ? stage.status : '',
          },
            h('span', { className: 'md-note-process-stage-name' }, phaseLabel(id)),
            h('span', { className: 'md-note-process-stage-time' },
              format('noteProcessSeconds', { s: stageSeconds(stage, now) })),
            typeof stage.detail === 'string' && stage.detail !== ''
              ? h('span', { className: 'md-note-process-stage-detail' }, stage.detail)
              : null)
        }))
      : null,
    h('section', { className: 'md-note-process-block' },
      h('h4', { className: 'md-note-process-heading' }, format('noteProcessThinking')),
      h('div', { className: 'md-note-process-thinking-box', ref: thinkingBox },
        thinkingDiscover === ''
          ? null
          : h('div', { className: 'md-note-process-thinking-group' },
            h('div', { className: 'md-note-process-label' }, format('noteProcessThinkingDiscover')),
            h('pre', { className: 'md-note-process-thinking', 'data-phase': 'discover' }, thinkingDiscover)),
        thinkingGenerate === ''
          ? null
          : h('div', { className: 'md-note-process-thinking-group' },
            h('div', { className: 'md-note-process-label' }, format('noteProcessThinkingGenerate')),
            h('pre', { className: 'md-note-process-thinking', 'data-phase': 'generate' }, thinkingGenerate)),
        hasThinking
          ? null
          : h('p', { className: 'md-note-process-empty' }, format('noteProcessThinkingWaiting')))),
    tools.length > 0
      ? h('section', { className: 'md-note-process-block' },
        h('h4', { className: 'md-note-process-heading' }, format('noteProcessTools')),
        h('ol', { className: 'md-note-process-tools' },
          ...tools.map((tool, index) => h('li', { key: `${tool.at}|${index}` },
            h('code', null, typeof tool.name === 'string' && tool.name !== '' ? tool.name : 'tool'),
            h('span', { className: 'md-note-process-tool-args' }, typeof tool.args === 'string' ? tool.args : '')))))
      : null,
    notes.length > 0
      ? h('section', { className: 'md-note-process-block' },
        h('h4', { className: 'md-note-process-heading' }, format('noteProcessEvents')),
        h('ul', { className: 'md-note-process-events' },
          ...notes.map((item, index) => h('li', { key: `${item.at}|${index}` }, item.text))))
      : null)
}

/**
 * The always-visible footer: resume a draft when one exists, and the optional
 * retrospective form once the run settled. Asking is user-triggered only.
 * @param {{ task: object, onResume?: (task: object) => void | Promise<void> }} props - task and draft handler.
 * @returns {import('react').ReactElement} the footer.
 */
function NoteProcessReview(props) {
  const task = props.task
  const taskId = typeof task.id === 'string' ? task.id : ''
  const running = task.state === 'waiting' || task.state === 'running'
  const [question, setQuestion] = useState(() => format('noteProcessReviewPlaceholder'))
  const [review, setReview] = useState({ state: 'idle', text: '', error: '' })
  const [resuming, setResuming] = useState(false)
  const canReview = !running && taskId !== ''
  const canResume = task.draft !== null && typeof task.draft === 'object'
    && task.draft.resumable === true && Number(task.draft.count) > 0 && typeof props.onResume === 'function'

  useEffect(() => {
    setReview({ state: 'idle', text: '', error: '' })
    setResuming(false)
  }, [taskId])

  const submitReview = () => {
    if (!canReview || review.state === 'waiting') return
    const asked = question.trim() === '' ? format('noteProcessReviewPlaceholder') : question.trim()
    setReview({ state: 'waiting', text: '', error: '' })
    request('POST', 'note-task', { action: 'review', taskId, question: asked }, REVIEW_TIMEOUT_MS)
      .then(payload => {
        const text = payload !== null && typeof payload.text === 'string' ? payload.text.trim() : ''
        setReview(text === ''
          ? { state: 'error', text: '', error: format('noteProcessReviewEmpty') }
          : { state: 'ready', text, error: '' })
      }, reason => {
        setReview({
          state: 'error', text: '',
          error: reason !== null && reason !== undefined && typeof reason.message === 'string'
            ? reason.message : format('noteProcessReviewFailed'),
        })
      })
  }

  const resume = () => {
    if (!canResume || resuming) return
    setResuming(true)
    Promise.resolve().then(() => props.onResume(task)).catch(() => {}).then(() => { setResuming(false) })
  }

  return h('div', { className: 'md-note-process-foot' },
    canResume
      ? h('div', { className: 'md-note-process-actions' },
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-note-process-resume',
          disabled: resuming,
          onClick: resume,
        }, resuming ? format('noteProcessResuming') : format('noteProcessResume', { n: task.draft.count })))
      : null,
    canReview
      ? h('section', { className: 'md-note-process-review-form' },
        h('h4', { className: 'md-note-process-heading' }, format('noteProcessReviewTitle')),
        h('p', { className: 'md-note-process-hint' }, format('noteProcessReviewHint')),
        h('textarea', {
          className: 'md-note-process-question',
          value: question,
          rows: 2,
          maxLength: 1000,
          'aria-label': format('noteProcessReviewTitle'),
          disabled: review.state === 'waiting',
          onChange: event => setQuestion(event.target.value),
        }),
        h('div', { className: 'md-note-process-review-actions' },
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-primary md-note-process-ask',
            disabled: review.state === 'waiting',
            onClick: submitReview,
          }, review.state === 'waiting' ? format('noteProcessReviewWaiting') : format('noteProcessReviewSend'))),
        review.state === 'error'
          ? h('p', { className: 'md-note-process-review-error', role: 'alert' }, review.error)
          : null,
        review.state === 'ready'
          ? h('div', { className: 'md-note-process-review-answer', role: 'status' }, review.text)
          : null)
      : running
        ? h('p', { className: 'md-note-process-hint' }, format('noteProcessReviewRunning'))
        : null)
}

/**
 * The dialog opened from the notes top bar. Escape and a backdrop click close
 * it; the dialog body scrolls while the footer (resume + question) stays put.
 * @param {{ task: object | null, onResume?: Function, onClose?: Function }} props - task and handlers.
 * @returns {import('react').ReactElement | null} the dialog.
 */
function NoteProcessDialog(props) {
  const task = props !== null && props !== undefined ? props.task : null
  const process = processOf(task)
  const close = typeof props.onClose === 'function' ? props.onClose : () => {}
  // Polling renders this dialog every second. Keep the latest close callback in
  // a ref so the document Escape listener is installed once per open dialog,
  // not torn down and rebound on every task update.
  const closeRef = useRef(close)
  closeRef.current = close
  const opened = process !== null
  useEffect(() => {
    if (!opened) return undefined
    const handleNoteProcessKey = event => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      closeRef.current()
    }
    document.addEventListener('keydown', handleNoteProcessKey, true)
    return () => document.removeEventListener('keydown', handleNoteProcessKey, true)
  }, [opened])

  if (process === null) return null
  const draftCount = Number.isFinite(process.draftCount) ? process.draftCount : 0
  const total = Number.isFinite(process.total) ? process.total : 0
  return h('div', {
    className: 'md-note-process-backdrop',
    role: 'presentation',
    onMouseDown: event => {
      if (event.target === event.currentTarget) close()
    },
  },
    h('section', {
      className: 'md-note-process-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': format('noteProcessTitle'),
    },
      h('div', { className: 'md-note-process-dialog-head' },
        h('h3', { className: 'md-note-process-dialog-title' }, format('noteProcessTitle')),
        h('span', { className: 'md-note-process-summary' },
          `${phaseLabel(process.phase)} · ${format('noteProcessDraftCount', { n: draftCount, total })}`),
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-btn-ghost md-note-process-close',
          'aria-label': format('close'),
          title: format('close'),
          onClick: close,
        }, '×')),
      h('div', { className: 'md-note-process-dialog-body' },
        h(NoteProcessPanel, { task, now: props.now })),
      h(NoteProcessReview, { task, onResume: props.onResume })))
}

export { NoteProcessDialog, NoteProcessPanel, NoteProcessReview, phaseLabel, stageSeconds }
