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
    if (target === null || target === undefined) return undefined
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
  // Its own spinner/check, in the dialog's own row style: the prefix line above
  // keeps the main spinner, so "which one is still running" is legible at a
  // glance. The label says OCR even when both lines are moving.
  const spin = h('span', { className: 'md-prefix-wait-spin', 'aria-hidden': 'true' })
  const check = h('span', { className: 'md-prefix-check', 'aria-hidden': 'true' }, '✓')
  const warn = h('span', { className: 'md-prefix-check', 'aria-hidden': 'true' }, '!')
  const label = format('ocrLineLabel')
  const row = (icon, text, tone) => h('div', { className: 'md-prefix-wait' },
    icon,
    h('div', { className: 'md-prefix-copy' },
      h('p', { className: 'md-prefix-wait-hint', ...(tone === undefined ? {} : { 'data-tone': tone }) }, `${label} · ${text}`)))

  if (job === null) return row(spin, format('ocrProgressUnknown'))
  if (job.state === 'done') {
    return row(check, format('ocrDoneLine', { pages: job.done || job.total }), 'ok')
  }
  if (job.state === 'error') {
    return row(warn, format('ocrFailedLine', { message: job.error === '' ? format('ocrUnknownError') : job.error }), 'bad')
  }
  if (job.state === 'cancelled') return row(warn, format('ocrCancelled'))
  return row(spin, format('ocrProgress', {
    done: job.done,
    total: job.total,
    seconds: Math.max(0, Math.round((Date.now() - startedAt.current) / 1000)),
  }))
}
