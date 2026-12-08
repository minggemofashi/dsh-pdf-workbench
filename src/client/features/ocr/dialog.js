/**
 * The one OCR dialog: ask once per chapter, then show the recognition while it
 * runs.
 *
 * Recognition costs money per page and is optional, so the question is asked,
 * never assumed: `做 OCR` starts it, `不用` closes the dialog for this chapter.
 * The page may close the dialog at any time — the Host keeps working, and the
 * chapter's tools pick the result up when it lands.
 * @module dsh-pdf-workbench/client/features/ocr/dialog
 */

import React from 'react'
import { errorText } from '../../shared/api.js'
import { KitButton, KitModal } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h } from '../../shared/react.js'
import { ocrStart, ocrStatus } from './client.js'

/** How often a running recognition is polled, in milliseconds. */
const POLL_MS = 900

/**
 * How long the dialog keeps the user in front of it. The plan's 2 minutes: after
 * that the conversation opens anyway and the Host finishes in the background.
 */
const WAIT_CAP_MS = 120000

/**
 * @param {{ ask: { book: string, code: string, pages: number, estimateCny?: number,
 *   onClose: Function } }} props - the chapter and how to close the dialog.
 * @returns {import('react').ReactElement} the dialog.
 */
export function OcrDialog(props) {
  const ask = props.ask
  const [job, setJob] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const [late, setLate] = React.useState(false)
  // The route knows the page count (a whole-book entry has no range in its
  // file name); the caller's guess is only the first paint.
  const [meta, setMeta] = React.useState({
    pages: Number(ask.pages) || 0,
    estimateCny: Number.isFinite(Number(ask.estimateCny)) ? Number(ask.estimateCny) : 0,
    maxPages: 0,
    tooMany: false,
  })
  const startedAt = React.useRef(0)
  const closed = React.useRef(false)
  const pages = meta.pages
  const estimate = meta.estimateCny > 0
    ? meta.estimateCny
    : Number(((pages || 0) * 1.5 / 1000).toFixed(4))
  const cost = estimate > 0 ? estimate.toFixed(4) : ''

  // Opening the dialog is also the status check: a chapter recognised earlier
  // says so instead of offering to pay twice.
  React.useEffect(() => {
    let alive = true
    ocrStatus(ask.book, ask.code)
      .then(payload => {
        if (!alive) return
        setMeta({
          pages: Number(payload.pages) || Number(ask.pages) || 0,
          estimateCny: Number(payload.estimateCny) || 0,
          maxPages: Number(payload.maxPages) || 0,
          tooMany: payload.tooMany === true,
        })
        if (payload.state === 'done' || payload.cached === true) {
          setJob({ state: 'done', done: Number(payload.done) || Number(payload.pages) || 0, total: Number(payload.total) || Number(payload.pages) || 0 })
        } else if (payload.state === 'running') {
          startedAt.current = Date.now()
          setJob({ state: 'running', done: Number(payload.done) || 0, total: Number(payload.total) || Number(payload.pages) || 0 })
        }
      })
      .catch(() => {
        // No credential, no service: stay on the offer and let `做 OCR` report
        // the reason; a silent close would look like OCR does not exist.
      })
    return () => { alive = false }
  }, [ask.book, ask.code])

  // Poll only while a recognition is live; the cap ends the wait, not the job.
  React.useEffect(() => {
    if (job === null || job.state !== 'running') return undefined
    const pollTimer = window.setInterval(() => {
      if (closed.current) return
      ocrStatus(ask.book, ask.code)
        .then(payload => {
          if (closed.current) return
          if (payload.state === 'done') {
            setJob({ state: 'done', done: Number(payload.done) || 0, total: Number(payload.total) || 0 })
            setLate(false)
          } else if (payload.state === 'error') {
            setJob({ state: 'error' })
            setError(String(payload.error || ''))
          } else if (payload.state === 'cancelled') {
            setJob({ state: 'cancelled' })
          } else {
            setJob(previous => previous === null
              ? null
              : { ...previous, done: Number(payload.done) || 0, total: Number(payload.total) || previous.total })
          }
        })
        .catch(() => {})
    }, POLL_MS)
    const capTimer = window.setTimeout(() => setLate(true), WAIT_CAP_MS)
    return () => {
      window.clearInterval(pollTimer)
      window.clearTimeout(capTimer)
    }
  }, [job === null ? 'none' : job.state, ask.book, ask.code])

  const close = () => {
    closed.current = true
    if (typeof ask.onClose === 'function') ask.onClose()
  }

  const start = async () => {
    // The button is hidden above the limit; a late status update must not slip
    // a request past the Host's own refusal either.
    if (meta.tooMany) return
    setBusy(true)
    setError('')
    startedAt.current = Date.now()
    try {
      const payload = await ocrStart(ask.book, ask.code)
      setJob({
        state: payload.state === 'done' ? 'done' : 'running',
        done: Number(payload.done) || 0,
        total: Number(payload.total) || pages || 0,
      })
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }

  const state = job === null ? 'idle' : job.state
  const lines = []
  if (state === 'idle') {
    if (meta.tooMany) {
      lines.push(format('ocrTooMany', { pages, max: meta.maxPages }))
    } else {
      lines.push(cost === ''
        ? format('ocrAskBodyNoCount')
        : format('ocrAskBody', { pages, cost }))
    }
  } else if (state === 'running') {
    lines.push(format('ocrProgress', {
      done: job.done,
      total: job.total,
      seconds: Math.max(0, Math.round((Date.now() - startedAt.current) / 1000)),
    }))
    lines.push(late ? format('ocrLate') : format('ocrRunningHint'))
  } else if (state === 'done') {
    lines.push(format('ocrDoneLine', { pages: job.done || job.total || pages }))
  } else if (state === 'cancelled') {
    lines.push(format('ocrCancelled'))
  } else if (state === 'error') {
    lines.push(format('ocrFailedLine', { message: error === '' ? format('ocrUnknownError') : error }))
  }

  const buttons = []
  if (state === 'idle') {
    if (meta.tooMany) {
      buttons.push(h(KitButton, { key: 'close', variant: 'primary', onClick: close }, format('ocrClose')))
    } else {
      buttons.push(h(KitButton, {
        key: 'start',
        variant: 'primary',
        disabled: busy,
        onClick: () => { void start() },
      }, cost === '' ? format('ocrAskStartNoCount') : format('ocrAskStart', { cost })))
      buttons.push(h(KitButton, { key: 'skip', variant: 'outline', onClick: close }, format('ocrAskSkip')))
    }
  } else if (state === 'running') {
    buttons.push(h(KitButton, { key: 'close', variant: 'outline', onClick: close }, format('ocrClose')))
  } else if (state === 'error' || state === 'cancelled') {
    buttons.push(h(KitButton, {
      key: 'retry',
      variant: 'outline',
      disabled: busy,
      onClick: () => { void start() },
    }, format('ocrRetry')))
    buttons.push(h(KitButton, { key: 'close', variant: 'primary', onClick: close }, format('ocrClose')))
  } else {
    buttons.push(h(KitButton, { key: 'close', variant: 'primary', onClick: close }, format('ocrClose')))
  }

  return h(KitModal, {
    title: format('ocrAskTitle'),
    onClose: close,
    children: h('div', { className: 'md-prefix-wait', role: 'status', 'aria-live': 'polite' },
      h('span', {
        className: state === 'done' ? 'md-prefix-check' : 'md-prefix-wait-spin',
        'aria-hidden': true,
      }, state === 'done' ? '✓' : ''),
      h('div', { className: 'md-prefix-copy' },
        lines.map((line, index) => h('p', { key: `line-${index}`, className: 'md-prefix-wait-hint' }, line)))),
    footer: buttons,
  })
}
