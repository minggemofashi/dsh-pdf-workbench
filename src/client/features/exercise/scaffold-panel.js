/**
 * The silent scaffold task's process dialog (2026-12-16).
 *
 * It follows the note generation process dialog: a centered scrim with the
 * model's live reasoning, its final reply, and (once the scaffold is written)
 * a question box that asks the same hidden exercise session for feedback.
 * All task state is Host-owned; this component only polls and paints.
 * @module dsh-pdf-workbench/client/features/exercise/scaffold-panel
 */
import { format } from '../../shared/locale.js'
import { KitButton } from '../../shared/kit.js'
import { h, useEffect, useState } from '../../shared/react.js'

function phaseLabel(task) {
  if (task.state === 'starting' || task.state === 'waiting') return format('scaffoldProcessPhasePrepare')
  if (task.feedbackState === 'running') return format('scaffoldProcessPhaseFeedback')
  if (task.state === 'failed') return format('noteProcessPhaseFailed')
  if (task.state === 'done') return format('noteProcessPhaseDone')
  return format('scaffoldProcessPhaseGenerate')
}

/**
 * @param {{ task: object | null, onClose: Function, onFeedback: (question: string) => Promise<void>|void }} props
 * @returns {import('react').ReactElement | null} the dialog.
 */
function ScaffoldProcessDialog(props) {
  const task = props.task
  const taskId = task !== null && task !== undefined ? task.taskId : ''
  const [question, setQuestion] = useState('')
  const opened = task !== null && task !== undefined

  useEffect(() => {
    setQuestion('')
  }, [taskId])

  if (!opened) return null
  const thinking = typeof task.thinking === 'string' ? task.thinking : ''
  const feedbackThinking = typeof task.feedbackThinking === 'string' ? task.feedbackThinking : ''
  const reply = typeof task.reply === 'string' ? task.reply : ''
  const running = task.state === 'starting' || task.state === 'running'
  const canReview = task.state === 'done' && task.feedbackState !== 'running'
  const feedbackText = typeof task.feedbackText === 'string' ? task.feedbackText : ''
  const feedbackError = typeof task.feedbackError === 'string' ? task.feedbackError : ''
  const error = typeof task.error === 'string' ? task.error : ''
  const thinkingBlock = h('section', { className: 'md-note-process-block' },
    h('h4', { className: 'md-note-process-heading' }, format('noteProcessThinking')),
    h('div', { className: 'md-note-process-thinking-box' },
      thinking === ''
        ? h('p', { className: 'md-note-process-empty' }, format('noteProcessThinkingWaiting'))
        : h('pre', { className: 'md-note-process-thinking' }, thinking)),
    feedbackThinking === ''
      ? null
      : h('div', { className: 'md-note-process-thinking-group' },
        h('div', { className: 'md-note-process-label' }, format('scaffoldProcessPhaseFeedback')),
        h('pre', { className: 'md-note-process-thinking' }, feedbackThinking)))
  const replyBlock = reply === '' || running
    ? null
    : h('section', { className: 'md-note-process-block' },
      h('h4', { className: 'md-note-process-heading' }, format('scaffoldProcessReply')),
      h('div', { className: 'md-note-process-events' }, reply))
  const feedbackBlock = feedbackText === ''
    ? null
    : h('section', { className: 'md-note-process-block' },
      h('h4', { className: 'md-note-process-heading' }, format('scaffoldFeedbackReply')),
      h('div', { className: 'md-note-process-events', role: 'status' }, feedbackText))
  const errorBlock = error === ''
    ? null
    : h('p', { className: 'md-alert-text', role: 'alert' }, format('scaffoldProcessFailed', { message: error }))
  const feedbackErrorBlock = feedbackError === ''
    ? null
    : h('p', { className: 'md-alert-text', role: 'alert' }, format('scaffoldFeedbackFailed', { message: feedbackError }))
  const feedbackForm = canReview
    ? h('section', { className: 'md-note-process-review-form' },
      h('h4', { className: 'md-note-process-heading' }, format('scaffoldFeedbackTitle')),
      h('p', { className: 'md-note-process-hint' }, format('scaffoldFeedbackHint')),
      h('textarea', {
        className: 'md-note-process-question',
        value: question,
        rows: 2,
        maxLength: 2000,
        'aria-label': format('scaffoldFeedbackTitle'),
        placeholder: format('scaffoldFeedbackPlaceholder'),
        onChange: event => setQuestion(event.target.value),
      }),
      h('div', { className: 'md-note-process-review-actions' },
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-btn-primary md-note-process-ask',
          disabled: question.trim() === '',
          onClick: () => {
            const asked = question.trim()
            if (asked === '') return
            setQuestion('')
            void props.onFeedback(asked)
          },
        }, format('scaffoldFeedbackSend'))))
    : task.feedbackState === 'running'
      ? h('p', { className: 'md-note-process-hint' }, format('scaffoldFeedbackWaiting'))
      : null
  return h('div', {
    className: 'md-note-process-backdrop',
    role: 'presentation',
    onMouseDown: event => {
      if (event.target === event.currentTarget) props.onClose()
    },
  },
    h('section', {
      className: 'md-note-process-dialog',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': format('scaffoldProcessTitle'),
    },
      h('div', { className: 'md-note-process-dialog-head' },
        h('h3', { className: 'md-note-process-dialog-title' }, format('scaffoldProcessTitle')),
        h('span', { className: 'md-note-process-summary' },
          `${phaseLabel(task)} · ${task.mode === 'same' ? '同逻辑' : task.mode === 'steps' ? '按逻辑' : '拆解'}`),
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-btn-ghost md-note-process-close',
          'aria-label': format('close'),
          title: format('close'),
          onClick: props.onClose,
        }, '×')),
      h('div', { className: 'md-note-process-dialog-body' },
        h('div', { className: 'md-note-process-content' }, thinkingBlock, replyBlock, feedbackBlock, errorBlock, feedbackErrorBlock),
        h('div', { className: 'md-note-process-foot' }, feedbackForm))))
}

export { ScaffoldProcessDialog }
