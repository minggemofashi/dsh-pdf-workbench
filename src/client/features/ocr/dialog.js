/**
 * The OCR question, asked *before* a chapter's shared prefix is built.
 *
 * Recognition runs alongside the prefix, so the question has to come first —
 * that is also the only moment the user has not paid for anything yet. It is
 * asked every time a chapter has no OCR result or its last attempt failed:
 * skipping it once is not a permanent answer, and a completion made in an older
 * version is picked up by the status check.
 *
 * Three answers: run it, build the prefix only, or call the whole action off.
 * @module dsh-pdf-workbench/client/features/ocr/dialog
 */

import React from 'react'
import { errorText } from '../../shared/api.js'
import { KitButton, KitModal } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h } from '../../shared/react.js'
import { ocrInfo, ocrStatus } from './client.js'

/**
 * @param {{ ask: { book: string, code: string, pages: number,
 *   onResult: (choice: 'ocr' | 'prefix' | 'cancel') => void } }} props - the
 *   chapter and where the answer goes.
 * @returns {import('react').ReactElement} the dialog.
 */
export function OcrDialog(props) {
  const ask = props.ask
  const [status, setStatus] = React.useState(null)
  const [info, setInfo] = React.useState(null)
  const [error, setError] = React.useState('')
  const closed = React.useRef(false)

  // Page count and price come from the Host: a whole-book entry has no page
  // range in its name, and the price table must not be duplicated here.
  React.useEffect(() => {
    let alive = true
    ocrStatus(ask.book, ask.code)
      .then(payload => { if (alive) setStatus(payload) })
      .catch(reason => { if (alive) setError(errorText(reason)) })
    ocrInfo()
      .then(payload => { if (alive) setInfo(payload) })
      .catch(() => {})
    return () => { alive = false }
  }, [ask.book, ask.code])

  const answer = choice => {
    if (closed.current) return
    closed.current = true
    if (typeof ask.onResult === 'function') ask.onResult(choice)
  }

  const pages = Number(status !== null ? status.pages : ask.pages) || 0
  const estimate = status !== null ? Number(status.estimateCny) || 0 : 0
  const cost = estimate > 0 ? estimate.toFixed(4) : ''
  const tooMany = status !== null && status.tooMany === true
  const configured = info === null ? null : info.configured
  // Only a known absence blocks the button: while the probe is still running (or
  // failed) the user may still try, and the Host answers with the real reason.
  const blocked = tooMany || (info !== null && configured === null)
  const maxPages = status !== null ? Number(status.maxPages) : 0

  const lines = [cost === ''
    ? format('ocrAskBodyNoCount')
    : format('ocrAskBody', { pages, cost })]
  if (tooMany) {
    lines.push(format('ocrTooMany', { pages, max: maxPages }))
  } else if (configured === 'api-key') {
    lines.push(format('ocrAskCredentialKey'))
  } else if (configured === 'account') {
    lines.push(format('ocrAskCredentialAccount'))
  } else if (configured === null && info !== null) {
    lines.push(format('ocrAskCredentialMissing'))
  }
  if (error !== '') lines.push(format('ocrFailedLine', { message: error }))

  const buttons = [
    h(KitButton, {
      key: 'ocr',
      variant: 'primary',
      disabled: blocked,
      title: blocked ? (tooMany ? format('ocrAskTooManyHint') : format('ocrAskNoCredentialHint')) : undefined,
      onClick: () => answer('ocr'),
    }, format('ocrAskStart')),
    h(KitButton, { key: 'prefix', variant: 'outline', onClick: () => answer('prefix') }, format('ocrAskSkip')),
    h(KitButton, { key: 'cancel', variant: 'outline', onClick: () => answer('cancel') }, format('ocrAskCancel')),
  ]

  return h(KitModal, {
    title: format('ocrAskTitle'),
    onClose: () => answer('cancel'),
    children: h('div', { className: 'md-prefix-copy' },
      lines.map((line, index) => h('p', {
        key: `line-${index}`,
        className: index === 0 ? 'md-prefix-wait-hint' : 'md-settings-note',
      }, line)),
      h('p', { className: 'md-settings-note' }, format('ocrAskEveryTime'))),
    footer: buttons,
  })
}
