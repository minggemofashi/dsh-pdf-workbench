/**
 * The book-rename dialog: type a new title, preview what the Host will rename
 * and migrate, then confirm. The Host resolves every path; this dialog only
 * sends `{ bookId, title, dryRun }`.
 * @module dsh-pdf-workbench/client/features/shelf/rename
 */

import { errorText, request } from '../../shared/api.js'
import { KitButton, KitInput, KitModal } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useState } from '../../shared/react.js'

/**
 * @param {{ book: object, onClose: Function, onRenamed: (title: string) => void }} props - the book row, the cancel verb and the success verb.
 * @returns {import('react').ReactElement} the dialog.
 */
export function BookRenameDialog(props) {
  const book = props.book
  const [title, setTitle] = useState(typeof book.title === 'string' ? book.title : '')
  const [plan, setPlan] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  /** Ask for the plan (`dryRun`) or apply it. */
  const submit = async dryRun => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const payload = await request('POST', 'book-rename', { bookId: book.id, title, dryRun })
      if (dryRun) {
        setPlan(payload.plan ?? null)
      } else {
        props.onRenamed(title.trim())
      }
    } catch (reason) {
      setPlan(null)
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  return h(KitModal, {
    title: format('bookRenameTitle'),
    onClose: props.onClose,
    children: h('div', { className: 'md-picker' },
      h('div', { className: 'md-picker-sub' }, format('bookRenameHint')),
      h('div', { className: 'md-settings-row' },
        h(KitInput, {
          className: 'md-settings-input',
          value: title,
          maxLength: 80,
          placeholder: format('bookRenamePlaceholder'),
          onChange: value => {
            setTitle(value)
            setPlan(null)
          },
        })
      ),
      plan === null
        ? null
        : h('div', { className: 'md-picker-sub', role: 'status' },
          format('bookRenamePlan', { files: plan.counts.files, moves: plan.counts.moves })),
      error === '' ? null : h('div', { className: 'md-settings-note', role: 'alert' }, error),
      h('div', { className: 'md-settings-row' },
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-btn-ghost',
          onClick: props.onClose,
        }, format('bookRenameCancel')),
        plan === null
          ? h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small',
            disabled: busy || title.trim() === '',
            onClick: () => submit(true),
          }, busy ? format('bookRenameBusy') : format('bookRenamePreview'))
          : h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small',
            disabled: busy,
            onClick: () => submit(false),
          }, busy ? format('bookRenameBusy') : format('bookRenameConfirm'))
      )
    ),
  })
}
