/**
 * The OCR line inside the shared-prefix wait dialog: recognition runs alongside
 * the prefix, so its progress belongs in the same modal rather than a second
 * one.
 *
 * Nothing here starts or cancels a job — the decision was already taken before
 * the prefix began; this only reports it.
 * @module dsh-pdf-workbench/client/features/ocr/progress
 */

import React from 'react'
import { format } from '../../shared/locale.js'
import { h } from '../../shared/react.js'
import { ocrStatus } from './client.js'

/** How often the line refreshes while a recognition is live. */
const POLL_MS = 900

/**
 * @param {{ target: { book: string, code: string } | null }} props - the chapter.
 * @returns {import('react').ReactElement | null} the line, or null when no OCR runs.
 */
export function OcrProgressLine(props) {
  const target = props.target
  const [job, setJob] = React.useState(null)
  const startedAt = React.useRef(Date.now())
  const key = target === null || target === undefined ? '' : `${target.book}|${target.code}`

  React.useEffect(() => {
    if (key === '') return undefined
    let alive = true
    const tick = () => {
      ocrStatus(target.book, target.code)
        .then(payload => {
          if (!alive) return
          setJob({
            state: payload.state,
            done: Number(payload.done) || 0,
            total: Number(payload.total) || Number(payload.pages) || 0,
            error: String(payload.error || ''),
          })
        })
        .catch(() => {})
    }
    tick()
    const ocrPollTimer = window.setInterval(tick, POLL_MS)
    return () => {
      alive = false
      window.clearInterval(ocrPollTimer)
    }
  }, [key])

  if (key === '') return null
  if (job === null) return h('p', { className: 'md-settings-note' }, format('ocrProgressUnknown'))
  if (job.state === 'done') {
    return h('p', { className: 'md-settings-note', 'data-tone': 'ok' },
      format('ocrDoneLine', { pages: job.done || job.total }))
  }
  if (job.state === 'error') {
    return h('p', { className: 'md-settings-note', 'data-tone': 'bad' },
      format('ocrFailedLine', { message: job.error === '' ? format('ocrUnknownError') : job.error }))
  }
  if (job.state === 'cancelled') {
    return h('p', { className: 'md-settings-note' }, format('ocrCancelled'))
  }
  return h('p', { className: 'md-settings-note' },
    format('ocrProgress', {
      done: job.done,
      total: job.total,
      seconds: Math.max(0, Math.round((Date.now() - startedAt.current) / 1000)),
    }))
}
